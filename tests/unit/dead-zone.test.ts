import { describe, expect, it } from 'vitest';
import {
  deferOfflineFailure,
  initialHandoff,
  summarizeReadiness,
} from '../../src/features/dead-zone/handoff';
import type { Track } from '../../src/features/player/model';

const local: Track = { id: 'local', title: 'Local', durationSeconds: 120 };
const cached: Track = { id: 'cached', title: 'Saved' };
const unknown: Track = { id: 'unknown', title: 'Unknown duration' };
const online: Track = {
  id: 'online',
  title: 'Online',
  durationSeconds: 180,
  online: { authorization: 'user-confirmed', variants: [] },
};

describe('travel preparation', () => {
  it('uses the remaining part of the current track and counts only verified offline audio', () => {
    const result = summarizeReadiness(
      [local, cached, online, unknown],
      5,
      new Set(['local', 'cached', 'unknown']),
      new Map([['cached', 60]]),
      'local',
      30,
    );
    expect(result).toEqual({
      seconds: 150,
      percentage: 50,
      unknown: 1,
      estimated: true,
    });
  });

  it('handles empty, unavailable and fully ready queues', () => {
    expect(
      summarizeReadiness([], 5, new Set(), new Map(), null, 0).percentage,
    ).toBe(0);
    expect(
      summarizeReadiness([local], 1, new Set(), new Map(), null, 0).percentage,
    ).toBe(0);
    expect(
      summarizeReadiness([local], 1, new Set(['local']), new Map(), null, 0)
        .percentage,
    ).toBe(100);
  });

  it('keeps deferred order and latest position without confusing missing local files with online tracks', () => {
    const first = deferOfflineFailure(initialHandoff, online, 18);
    const second = deferOfflineFailure(
      deferOfflineFailure(first, local, 0),
      { ...online, id: 'next' },
      0,
    );
    const updated = deferOfflineFailure(second, online, 19);
    expect(updated.offlineOnly).toBe(true);
    expect(updated.deferred).toEqual([
      { id: 'online', position: 19 },
      { id: 'next', position: 0 },
    ]);
    expect(updated.missingIds).toEqual(['local']);
  });
});
