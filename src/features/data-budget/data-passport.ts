import {
  chooseVariant,
  type AudioVariant,
} from '../audio-sources/online-source';
import {
  affordableVariants,
  bytesPerMb,
  combineUsage,
  periodWindow,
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
  | { kind: 'download'; title: string; bytes: number | undefined };
type Decision = AudioVariant | 'override';
const sessionKey = 'raagone-data-passport-v1';

function settingsFrom(
  preferences: Pick<
    Preferences,
    | 'budgetMb'
    | 'listeningMinutes'
    | 'qualityPreset'
    | 'allowQualityAdjustment'
    | 'budgetPeriod'
    | 'warningPercent'
  >,
): PassportSettings {
  return {
    budgetMb: preferences.budgetMb,
    budgetPeriod: preferences.budgetPeriod ?? 'session',
    warningPercent: preferences.warningPercent ?? 100,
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
  private key = 'session';
  private revision = 0;
  private unsent = emptyLedger;
  private disposed = false;
  private state: {
    resetAt: number | null;
    syncFailed: boolean;
    settings: PassportSettings;
    ledger: Ledger;
    warning: Warning | null;
    reservedBytes: number;
  };

  constructor(
    preferences: Preferences,
    readonly canPlay: (type: string) => string,
    private storage: Storage | undefined = undefined,
    private readonly usage?: (key: string, delta?: Ledger) => Promise<Ledger>,
    private readonly notify?: () => void,
  ) {
    this.ledger = restore(storage);
    this.state = {
      settings: settingsFrom(preferences),
      resetAt: null,
      syncFailed: false,
      ledger: this.ledger,
      warning: null,
      reservedBytes: 0,
    };
    this.checkPeriod();
  }

  getSnapshot = () => this.state;

  clearSession(): void {
    // An aborted download can still call flush from its finally block.
    this.disposed = true;
    this.revision++;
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
    this.checkPeriod();
  }

  checkPeriod = () => {
    if (this.disposed) return;
    const { key, resetAt } = periodWindow(
      this.state.settings.budgetPeriod ?? 'session',
    );
    if (key === this.key) {
      if (resetAt !== this.state.resetAt) this.update({ resetAt });
      return;
    }
    this.flush();
    this.revision++;
    this.key = key;
    this.unsent = emptyLedger;
    this.ledger = key === 'session' ? restore(this.storage) : emptyLedger;
    this.update({ ledger: this.ledger, resetAt, syncFailed: false });
    if (key !== 'session') void this.refreshUsage();
  };

  // Outstanding reads may finish after a period switch or a newer write.
  // Keep any additional samples recorded while the transaction was pending.
  refreshUsage = async () => {
    if (this.disposed || this.key === 'session' || !this.usage) return;
    const key = this.key;
    const revision = ++this.revision;
    const delta = this.unsent;
    this.unsent = emptyLedger;
    try {
      const total = await this.usage(
        key,
        delta === emptyLedger ? undefined : delta,
      );
      if (this.disposed) return;
      if (delta !== emptyLedger) this.notify?.();
      if (revision !== this.revision) return;
      this.ledger = combineUsage(total, this.unsent);
      this.update({ ledger: this.ledger, syncFailed: false });
    } catch {
      if (this.disposed || key !== this.key) return;
      if (delta !== emptyLedger) this.unsent = combineUsage(delta, this.unsent);
      this.update({ syncFailed: true });
    }
  };

  private addUsage(delta: Ledger) {
    this.ledger = combineUsage(this.ledger, delta);
    if (this.key !== 'session') this.unsent = combineUsage(this.unsent, delta);
  }

  private warningAllowance() {
    const { budgetMb, warningPercent = 100 } = this.state.settings;
    return (
      this.availableBytes() -
      (budgetMb * bytesPerMb * (100 - warningPercent)) / 100
    );
  }

  private async beforeNetwork(signal: AbortSignal) {
    this.checkPeriod();
    await this.refreshUsage();
    signal.throwIfAborted();
    if (this.state.syncFailed)
      throw new Error('Could not verify the shared budget. Try again.');
  }

  markNetwork = (): void => {
    if (this.ledger.networkUnknown) return;
    this.addUsage({ ...emptyLedger, networkUnknown: true });
    this.flush();
  };

  recordMeasured = (bytes: number): void => {
    if (bytes <= 0) return;
    this.checkPeriod();
    this.addUsage({
      ...emptyLedger,
      networkUnknown: true,
      measuredBytes: bytes,
    });
    this.reserved = Math.max(0, this.reserved - bytes);
    this.publishProgress();
  };

  recordListening = (
    seconds: number,
    bitrateKbps?: number,
    override?: boolean,
  ): boolean => {
    this.checkPeriod();
    if (seconds > 0) {
      this.addUsage({
        ...emptyLedger,
        listenedSeconds: seconds,
        estimatedBytes: estimateBytes(bitrateKbps ?? 0, seconds),
        networkUnknown: !!bitrateKbps,
      });
      this.publishProgress();
    }
    // Allow for the next media time update before pausing. Network read-ahead
    // cannot be measured or limited by an HTMLAudioElement.
    return (
      !bitrateKbps ||
      override === true ||
      this.warningAllowance() > estimateBytes(bitrateKbps, 1)
    );
  };

  flush = (): void => {
    if (this.disposed) return;
    if (this.state.ledger === this.ledger && this.unsent === emptyLedger)
      return;
    this.lastPublished = Date.now();
    if (this.key !== 'session') {
      this.update({ ledger: this.ledger, reservedBytes: this.reserved });
      void this.refreshUsage();
      return;
    }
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
    if (this.state.settings.budgetPeriod !== 'session')
      await this.beforeNetwork(signal);
    const { settings } = this.state;
    const horizon = planningSeconds(settings, this.ledger);
    const budget = this.warningAllowance();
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
    bytes: number | undefined,
    signal: AbortSignal,
  ): Promise<boolean> {
    signal.throwIfAborted();
    if (this.state.settings.budgetPeriod !== 'session')
      await this.beforeNetwork(signal);
    if (bytes === undefined || bytes > this.warningAllowance()) {
      this.flush();
      await this.ask({ kind: 'download', title, bytes }, signal);
      return true;
    }
    return false;
  }

  // Measured bytes replace the reservation as the reader advances. The
  // remaining allowance already includes the unfinished part of this file.
  checkDownloadBudget(): void {
    if (this.state.syncFailed || this.warningAllowance() < 0)
      throw new Error(
        'Download stopped. Review your data budget before trying again.',
      );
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
