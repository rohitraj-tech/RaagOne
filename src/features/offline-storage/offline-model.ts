import {
  validateOnlineSource,
  type AudioVariant,
} from '../audio-sources/online-source';
import type { Track } from '../player/model';

export const mebibyte = 1024 * 1024;
export const maxDownloadBytes = 32 * mebibyte;
export const maxCacheMiB = 1024;

export interface OfflineSettings {
  limitMiB: number;
  allowMetered: boolean;
}

export const defaultOfflineSettings: OfflineSettings = {
  limitMiB: 128,
  allowMetered: false,
};

export interface OfflineEntry {
  trackId: string;
  variant: AudioVariant;
  audio: Blob;
  lastUsedAt: number;
}

export function authorizedCopy(
  track: Track | undefined,
  entry: OfflineEntry,
  appOrigin: string,
): boolean {
  if (
    !track?.online ||
    track.id !== entry.trackId ||
    track.online.offlineAllowed !== true ||
    !(entry.audio instanceof Blob) ||
    !entry.audio.size ||
    entry.audio.size > maxDownloadBytes ||
    entry.audio.type !== entry.variant?.type
  )
    return false;
  try {
    const source = validateOnlineSource(
      track.online.variants,
      track.online.authorization === 'user-confirmed',
      appOrigin,
    );
    return source.variants.some((variant) =>
      matchingVariant(entry.variant, variant),
    );
  } catch {
    return false;
  }
}

export function matchingVariant(
  saved: AudioVariant,
  candidate: AudioVariant,
): boolean {
  return (
    saved.url === candidate.url &&
    saved.type === candidate.type &&
    saved.bitrateKbps === candidate.bitrateKbps
  );
}

export function selectEvictions<
  T extends { trackId: string; size: number; lastUsedAt: number },
>(current: readonly T[], capacity: number): string[] {
  let total = current.reduce((bytes, item) => bytes + item.size, 0);
  const evicted: string[] = [];
  if (total <= capacity) return evicted;
  for (const item of [...current].sort(
    (a, b) => a.lastUsedAt - b.lastUsedAt || a.trackId.localeCompare(b.trackId),
  )) {
    evicted.push(item.trackId);
    total -= item.size;
    if (total <= capacity) break;
  }
  return evicted;
}
