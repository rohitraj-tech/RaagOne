import type {
  AudioVariant,
  QualityPreset,
} from '../audio-sources/online-source';

export const bytesPerMb = 1_000_000;
export const defaultMinutes = 30;

export type BudgetPeriod = 'session' | 'daily' | 'monthly';

// Local calendar boundaries follow device time, including DST and month length.
export function periodWindow(period: BudgetPeriod, now = new Date()) {
  if (period === 'session') return { key: 'session', resetAt: null };
  const year = now.getFullYear(),
    month = now.getMonth(),
    day = now.getDate();
  return period === 'daily'
    ? {
        key: 'day-' + year + '-' + (month + 1) + '-' + day,
        resetAt: new Date(year, month, day + 1).getTime(),
      }
    : {
        key: 'month-' + year + '-' + (month + 1),
        resetAt: new Date(year, month + 1, 1).getTime(),
      };
}

export interface PassportSettings {
  budgetPeriod?: BudgetPeriod;
  warningPercent?: number;
  budgetMb: number;
  listeningMinutes: number;
  qualityPreset: QualityPreset;
  allowQualityAdjustment: boolean;
}

export interface Ledger {
  estimatedBytes: number;
  measuredBytes: number;
  listenedSeconds: number;
  networkUnknown: boolean;
}

export const emptyLedger: Ledger = {
  estimatedBytes: 0,
  measuredBytes: 0,
  listenedSeconds: 0,
  networkUnknown: false,
};

export function combineUsage(a: Ledger, b: Ledger): Ledger {
  return {
    estimatedBytes: a.estimatedBytes + b.estimatedBytes,
    measuredBytes: a.measuredBytes + b.measuredBytes,
    listenedSeconds: a.listenedSeconds + b.listenedSeconds,
    networkUnknown: a.networkUnknown || b.networkUnknown,
  };
}

export function estimateBytes(bitrateKbps: number, seconds: number): number {
  return Math.max(0, bitrateKbps) * 125 * Math.max(0, seconds);
}

export function remainingBudget(
  settings: PassportSettings,
  ledger: Ledger,
): number {
  return (
    settings.budgetMb * bytesPerMb -
    ledger.estimatedBytes -
    ledger.measuredBytes
  );
}

export function remainingGoal(
  settings: PassportSettings,
  ledger: Ledger,
): number {
  return Math.max(0, settings.listeningMinutes * 60 - ledger.listenedSeconds);
}

export function planningSeconds(
  settings: PassportSettings,
  ledger: Ledger,
): number {
  // After reaching the listening goal, assess the next minute of online playback.
  return remainingGoal(settings, ledger) || 60;
}

export function affordableVariants(
  variants: readonly AudioVariant[],
  bytes: number,
  seconds: number,
): AudioVariant[] {
  return variants
    .filter(({ bitrateKbps }) => estimateBytes(bitrateKbps, seconds) <= bytes)
    .sort((a, b) => b.bitrateKbps - a.bitrateKbps);
}

export function listeningSeconds(bytes: number, bitrateKbps: number): number {
  return bitrateKbps > 0
    ? Math.max(0, bytes) / estimateBytes(bitrateKbps, 1)
    : 0;
}
