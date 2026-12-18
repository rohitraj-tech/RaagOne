import type { Track } from '../player/model';

export interface DeferredTrack {
  id: string;
  position: number;
}

export interface HandoffState {
  enabled: boolean;
  offlineOnly: boolean;
  deferred: readonly DeferredTrack[];
  missingIds: readonly string[];
}

export const initialHandoff: HandoffState = {
  enabled: false,
  offlineOnly: false,
  deferred: [],
  missingIds: [],
};

export function deferOfflineFailure(
  handoff: HandoffState,
  track: Track,
  position: number,
): HandoffState {
  if (!track.online) {
    return {
      ...handoff,
      offlineOnly: true,
      missingIds: [...new Set([...handoff.missingIds, track.id])],
    };
  }
  const deferred = handoff.deferred.find(({ id }) => id === track.id);
  return {
    ...handoff,
    offlineOnly: true,
    deferred: deferred
      ? handoff.deferred.map((item) =>
          item.id === track.id ? { ...item, position } : item,
        )
      : [...handoff.deferred, { id: track.id, position }],
  };
}

export function summarizeReadiness(
  queue: readonly Track[],
  targetMinutes: number,
  saved: ReadonlySet<string>,
  estimatedDurations: ReadonlyMap<string, number>,
  currentId: string | null,
  position: number,
) {
  let seconds = 0;
  let unknown = 0;
  let estimated = false;
  for (const track of queue) {
    if (!saved.has(track.id)) continue;
    const duration = track.durationSeconds ?? estimatedDurations.get(track.id);
    if (duration === undefined || !Number.isFinite(duration) || duration <= 0) {
      unknown++;
      continue;
    }
    estimated ||= track.durationSeconds === undefined;
    seconds += Math.max(0, duration - (track.id === currentId ? position : 0));
  }
  return {
    seconds,
    unknown,
    estimated,
    percentage: Math.min(
      100,
      Math.floor((seconds / (targetMinutes * 60)) * 100),
    ),
  };
}
