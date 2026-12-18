import {
  chooseVariant,
  type AudioVariant,
} from '../audio-sources/online-source';
import {
  affordableVariants,
  defaultMinutes,
  emptyLedger,
  estimateBytes,
  planningSeconds,
  remainingBudget,
  type Ledger,
  type PassportSettings,
} from './budget';
import type { Preferences } from '../settings/preferences';
import { legacyPassportKey } from '../../shared/legacy-identifiers';

type Warning =
  | {
      kind: 'stream';
      title: string;
      bytes: number;
      lower: AudioVariant[];
      lowerOverride: AudioVariant | null;
    }
  | { kind: 'download'; title: string; bytes: number };
type Decision = AudioVariant | 'override';
const sessionKey = 'raagone-data-passport-v1';

function settingsFrom(
  preferences: Pick<
    Preferences,
    'budgetMb' | 'listeningMinutes' | 'qualityPreset' | 'allowQualityAdjustment'
  >,
): PassportSettings {
  return {
    budgetMb: preferences.budgetMb,
    listeningMinutes: preferences.listeningMinutes ?? defaultMinutes,
    qualityPreset: preferences.qualityPreset ?? 'auto',
    allowQualityAdjustment: preferences.allowQualityAdjustment ?? false,
  };
}

function restore(storage?: Storage): Ledger {
  try {
    const value = JSON.parse(
      storage?.getItem(sessionKey) ??
        storage?.getItem(legacyPassportKey) ??
        'null',
    ) as Partial<Ledger> | null;
    const safe = (number: number | undefined) =>
      typeof number === 'number' && Number.isFinite(number) && number >= 0
        ? number
        : 0;
    return value
      ? {
          estimatedBytes: safe(value.estimatedBytes),
          measuredBytes: safe(value.measuredBytes),
          listenedSeconds: safe(value.listenedSeconds),
          networkUnknown: value.networkUnknown === true,
        }
      : emptyLedger;
  } catch {
    return emptyLedger;
  }
}

export class DataPassport {
  private readonly listeners = new Set<() => void>();
  private ledger: Ledger;
  private lastPublished = -Infinity;
  private reserved = 0;
  private reply: ((decision: Decision) => void) | undefined;
  private state: {
    settings: PassportSettings;
    ledger: Ledger;
    warning: Warning | null;
    reservedBytes: number;
  };

  constructor(
    preferences: Preferences,
    readonly canPlay: (type: string) => string,
    private storage: Storage | undefined = undefined,
  ) {
    this.ledger = restore(storage);
    this.state = {
      settings: settingsFrom(preferences),
      ledger: this.ledger,
      warning: null,
      reservedBytes: 0,
    };
  }

  getSnapshot = () => this.state;

  clearSession(): void {
    // An aborted download can still call flush from its finally block.
    const storage = this.storage;
    this.storage = undefined;
    storage?.removeItem(sessionKey);
    storage?.removeItem(legacyPassportKey);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  configure(preferences: Preferences): void {
    this.update({ settings: settingsFrom(preferences) });
  }

  markNetwork = (): void => {
    if (this.ledger.networkUnknown) return;
    this.ledger = { ...this.ledger, networkUnknown: true };
    this.flush();
  };

  recordMeasured = (bytes: number): void => {
    if (bytes <= 0) return;
    this.ledger = {
      ...this.ledger,
      measuredBytes: this.ledger.measuredBytes + bytes,
    };
    this.reserved = Math.max(0, this.reserved - bytes);
    this.publishProgress();
  };

  recordListening = (
    seconds: number,
    bitrateKbps?: number,
    override?: boolean,
  ): boolean => {
    if (seconds > 0) {
      this.ledger = {
        ...this.ledger,
        listenedSeconds: this.ledger.listenedSeconds + seconds,
        estimatedBytes:
          this.ledger.estimatedBytes + estimateBytes(bitrateKbps ?? 0, seconds),
      };
      this.publishProgress();
    }
    // Allow for the next media time update before pausing. Network read-ahead
    // cannot be measured or limited by an HTMLAudioElement.
    return (
      !bitrateKbps ||
      override === true ||
      this.availableBytes() > estimateBytes(bitrateKbps, 1)
    );
  };

  flush = (): void => {
    if (this.state.ledger === this.ledger) return;
    this.lastPublished = Date.now();
    try {
      this.storage?.setItem(sessionKey, JSON.stringify(this.ledger));
      this.storage?.removeItem(legacyPassportKey);
    } catch {
      /* The current tab still has its in-memory ledger. */
    }
    this.update({ ledger: this.ledger, reservedBytes: this.reserved });
  };

  availableBytes(): number {
    return remainingBudget(this.state.settings, this.ledger) - this.reserved;
  }

  reserveDownload(bytes: number): void {
    this.reserved = bytes;
    this.update({ reservedBytes: bytes });
  }

  async chooseStream(
    title: string,
    preferred: AudioVariant,
    compatible: readonly AudioVariant[],
    signal: AbortSignal,
  ): Promise<{ variant: AudioVariant; override: boolean }> {
    signal.throwIfAborted();
    const { settings } = this.state;
    const horizon = planningSeconds(settings, this.ledger);
    const budget = this.availableBytes();
    const bytes = estimateBytes(preferred.bitrateKbps, horizon);
    if (bytes <= budget) return { variant: preferred, override: false };
    const lower = affordableVariants(compatible, budget, horizon).filter(
      ({ bitrateKbps }) => bitrateKbps < preferred.bitrateKbps,
    );
    if (settings.allowQualityAdjustment && lower[0])
      return { variant: lower[0], override: false };
    const lowerOverride = lower.length
      ? null
      : (compatible
          .filter(({ bitrateKbps }) => bitrateKbps < preferred.bitrateKbps)
          .sort((a, b) => a.bitrateKbps - b.bitrateKbps)[0] ?? null);
    this.flush();
    const choice = await this.ask(
      { kind: 'stream', title, bytes, lower, lowerOverride },
      signal,
    );
    return choice === 'override'
      ? { variant: preferred, override: true }
      : { variant: choice, override: !lower.includes(choice) };
  }

  async reviewDownload(
    title: string,
    bytes: number,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted();
    if (bytes > this.availableBytes()) {
      this.flush();
      await this.ask({ kind: 'download', title, bytes }, signal);
    }
  }

  choosePreferred(
    variants: readonly AudioVariant[],
    connection?: Parameters<typeof chooseVariant>[3],
  ): AudioVariant | undefined {
    return chooseVariant(
      variants,
      this.state.settings.qualityPreset,
      this.canPlay,
      connection,
    );
  }

  respond = (decision: Decision): void => {
    const { warning } = this.state;
    if (
      decision === 'override' ||
      (warning?.kind === 'stream' &&
        (warning.lower.includes(decision) ||
          warning.lowerOverride === decision))
    ) {
      this.reply?.(decision);
    }
  };

  private ask(warning: Warning, signal: AbortSignal): Promise<Decision> {
    if (this.reply)
      return Promise.reject(
        new Error('Review the existing Data Passport warning first.'),
      );
    return new Promise((resolve, reject) => {
      function cleanup(passport: DataPassport) {
        signal.removeEventListener('abort', cancel);
        passport.reply = undefined;
        passport.update({ warning: null });
      }
      const cancel = () => {
        cleanup(this);
        reject(signal.reason);
      };
      this.reply = (decision) => {
        cleanup(this);
        resolve(decision);
      };
      signal.addEventListener('abort', cancel, { once: true });
      this.update({ warning });
    });
  }

  private publishProgress(): void {
    if (Date.now() - this.lastPublished >= 200) this.flush();
  }

  private update(patch: Partial<DataPassport['state']>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
