import { describe, expect, it, vi } from 'vitest';
import type { AudioVariant } from '../../src/features/audio-sources/online-source';
import {
  affordableVariants,
  combineUsage,
  type Ledger,
  emptyLedger,
  estimateBytes,
  listeningSeconds,
  planningSeconds,
  periodWindow,
  remainingBudget,
  remainingGoal,
} from '../../src/features/data-budget/budget';
import { DataPassport } from '../../src/features/data-budget/data-passport';
import { legacyPassportKey } from '../../src/shared/legacy-identifiers';

it('retains the legacy session budget and writes the new key before removing the old one', () => {
  const values = new Map([
    [
      legacyPassportKey,
      JSON.stringify({ measuredBytes: 200, estimatedBytes: 50 }),
    ],
  ]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  } as Storage;
  const passport = new DataPassport(preferences, () => 'probably', storage);
  expect(passport.getSnapshot().ledger.measuredBytes).toBe(200);
  passport.recordMeasured(10);
  passport.flush();
  expect(
    JSON.parse(values.get('raagone-data-passport-v1')!).measuredBytes,
  ).toBe(210);
  expect(values.has(legacyPassportKey)).toBe(false);
  passport.clearSession();
  expect(values.size).toBe(0);
});

const low: AudioVariant = {
  url: 'https://audio.example/low.wav',
  type: 'audio/wav',
  bitrateKbps: 64,
};
const high: AudioVariant = {
  url: 'https://audio.example/high.wav',
  type: 'audio/wav',
  bitrateKbps: 256,
};
const settings = {
  budgetMb: 1,
  listeningMinutes: 1,
  qualityPreset: 'high' as const,
  allowQualityAdjustment: false,
};
const preferences = { ...settings, favorites: [], playlists: [] };
const signal = () => new AbortController().signal;
const makePassport = (options = {}) =>
  new DataPassport({ ...preferences, ...options }, () => 'probably');

describe('Data Passport estimates', () => {
  it('rolls over at local midnight and the following month, including leap years', () => {
    const start = new Date(2024, 1, 28, 23, 59);
    expect(periodWindow('daily', start).resetAt).toBe(
      new Date(2024, 1, 29).getTime(),
    );
    expect(periodWindow('monthly', start).resetAt).toBe(
      new Date(2024, 2, 1).getTime(),
    );
    expect(periodWindow('monthly', new Date(2025, 11, 31)).resetAt).toBe(
      new Date(2026, 0, 1).getTime(),
    );
  });
  it('separates local days and restores the prior total after a clock change', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
      const periods = new Map<string, Ledger>();
      const passport = new DataPassport(
        { ...preferences, budgetPeriod: 'daily' },
        () => 'probably',
        undefined,
        async (key, delta) => {
          const total = combineUsage(
            periods.get(key) ?? emptyLedger,
            delta ?? emptyLedger,
          );
          periods.set(key, total);
          return total;
        },
      );
      passport.recordMeasured(123);
      await passport.refreshUsage();
      vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
      passport.checkPeriod();
      await passport.refreshUsage();
      expect(passport.getSnapshot().ledger.measuredBytes).toBe(0);
      passport.recordMeasured(42);
      await passport.refreshUsage();
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
      passport.checkPeriod();
      await passport.refreshUsage();
      expect(passport.getSnapshot().ledger.measuredBytes).toBe(123);
      expect(periods.size).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks calendar spending when shared storage cannot be read', async () => {
    const passport = new DataPassport(
      { ...preferences, budgetPeriod: 'monthly' },
      () => 'probably',
      undefined,
      async () => {
        throw new Error('Storage unavailable');
      },
    );
    await expect(passport.reviewDownload('Tone', 1, signal())).rejects.toThrow(
      'shared budget',
    );
    expect(passport.getSnapshot().syncFailed).toBe(true);
  });

  it('warns at a custom threshold before the full budget is spent', async () => {
    const passport = makePassport({ warningPercent: 50 });
    const review = passport.reviewDownload('Example', 550000, signal());
    expect(passport.getSnapshot().warning?.kind).toBe('download');
    passport.respond('override');
    await review;
  });
  it('calculates decimal MB, remaining budget, affordable variants and equivalent minutes', () => {
    expect(estimateBytes(64, 3600)).toBe(28_800_000);
    expect(estimateBytes(256, 60)).toBe(1_920_000);
    expect(listeningSeconds(480_000, 64)).toBe(60);
    expect(
      remainingBudget(settings, {
        ...emptyLedger,
        estimatedBytes: 240_000,
        measuredBytes: 40_000,
      }),
    ).toBe(720_000);
    expect(affordableVariants([low, high], 720_000, 60)).toEqual([low]);
    expect(affordableVariants([low], 0, 60)).toEqual([]);
  });

  it('uses offline listening time toward the goal without charging audio bytes', () => {
    const passport = makePassport();
    expect(passport.recordListening(20)).toBe(true);
    passport.recordListening(10, 64);
    passport.recordMeasured(100_000);
    passport.markNetwork();
    passport.flush();
    const { ledger } = passport.getSnapshot();
    expect(ledger).toMatchObject({
      listenedSeconds: 30,
      measuredBytes: 100_000,
      estimatedBytes: 80_000,
      networkUnknown: true,
    });
    expect(remainingGoal(settings, ledger)).toBe(30);
    expect(planningSeconds(settings, { ...ledger, listenedSeconds: 61 })).toBe(
      60,
    );
  });

  it('keeps download reservations separate from measured bytes', () => {
    const passport = makePassport();
    passport.reserveDownload(800_000);
    expect(passport.availableBytes()).toBe(200_000);
    passport.recordMeasured(200_000);
    passport.flush();
    expect(passport.getSnapshot().ledger.measuredBytes).toBe(200_000);
    expect(passport.getSnapshot().reservedBytes).toBe(600_000);
    expect(passport.availableBytes()).toBe(200_000);
    passport.reserveDownload(0);
    expect(passport.availableBytes()).toBe(800_000);
  });
});

describe('Data Passport playback decisions', () => {
  it('asks before using an unaffordable preferred variant and accepts an affordable manual choice', async () => {
    const passport = makePassport();
    const play = passport.chooseStream('Example', high, [low, high], signal());
    expect(passport.getSnapshot().warning).toMatchObject({
      kind: 'stream',
      title: 'Example',
      lower: [low],
    });
    passport.respond(low);
    await expect(play).resolves.toEqual({ variant: low, override: false });
    expect(passport.getSnapshot().warning).toBeNull();
  });

  it('auto-adjusts only with permission and preserves an affordable preference', async () => {
    const passport = makePassport({ allowQualityAdjustment: true });
    await expect(
      passport.chooseStream('Example', high, [low, high], signal()),
    ).resolves.toEqual({ variant: low, override: false });
    await expect(
      passport.chooseStream('Example', low, [low, high], signal()),
    ).resolves.toEqual({ variant: low, override: false });
    expect(passport.getSnapshot().warning).toBeNull();
  });

  it('warns at zero budget and limits an override to the current attempt', async () => {
    const passport = makePassport({
      budgetMb: 0,
      allowQualityAdjustment: true,
    });
    expect(passport.recordListening(25)).toBe(true);
    const first = passport.chooseStream('Example', low, [low], signal());
    expect(passport.getSnapshot().warning).toMatchObject({
      kind: 'stream',
      lower: [],
    });
    passport.respond('override');
    await expect(first).resolves.toEqual({ variant: low, override: true });
    const operation = new AbortController();
    const next = passport.chooseStream('Next', low, [low], operation.signal);
    expect(passport.getSnapshot().warning).toMatchObject({ title: 'Next' });
    operation.abort();
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    expect(passport.getSnapshot().warning).toBeNull();
  });

  it('signals an estimated budget pause before the next second of online playback', () => {
    const passport = makePassport();
    passport.recordMeasured(990_000);
    expect(passport.recordListening(0.5, 64)).toBe(false);
    expect(passport.recordListening(0.1, 64, true)).toBe(true);
    expect(passport.recordListening(1)).toBe(true);
  });

  it('asks before a known download that exceeds the remaining budget', async () => {
    const passport = makePassport();
    passport.recordMeasured(900_000);
    const download = passport.reviewDownload('Example', 200_000, signal());
    expect(passport.getSnapshot().warning).toEqual({
      kind: 'download',
      title: 'Example',
      bytes: 200_000,
    });
    passport.respond('override');
    await expect(download).resolves.toBe(true);
    await expect(passport.reviewDownload('Next', 10, signal())).resolves.toBe(
      false,
    );
  });

  it('counts each download byte once and keeps partial usage after a cut', () => {
    const passport = makePassport();
    passport.reserveDownload(1_000_000);
    passport.recordMeasured(250_000);
    expect(() => passport.checkDownloadBudget()).not.toThrow();
    passport.configure({ ...preferences, budgetMb: 0 });
    expect(() => passport.checkDownloadBudget()).toThrow('Download stopped');
    passport.reserveDownload(0);
    passport.flush();
    expect(passport.getSnapshot().ledger.measuredBytes).toBe(250_000);
    expect(passport.getSnapshot().reservedBytes).toBe(0);
  });
});
