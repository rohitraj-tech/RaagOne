import { cleanText } from '../audio-sources/audio-metadata';
import { legacyPlaylistFormat } from '../../shared/legacy-identifiers';
import type { Track } from '../player/model';
import type { Playlist } from '../settings/preferences';

const format = 'raagone-playlist';
export const maxPlaylistBytes = 1024 * 1024;
const maxTracks = 1000;

interface TrackReference {
  title: string;
  artist?: string;
  album?: string;
  fingerprint?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid playlist structure.');
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit)
    throw new Error('Invalid playlist text.');
  const cleaned = cleanText(value);
  if (!cleaned) throw new Error('Playlist text is empty.');
  return cleaned;
}

export function exportPlaylist(
  playlist: Playlist,
  library: readonly Track[],
): string {
  const byId = new Map(library.map((track) => [track.id, track]));
  const tracks = playlist.trackIds.flatMap((id): TrackReference[] => {
    const track = byId.get(id);
    if (!track) return [];
    const { title, artist, album, fingerprint } = track;
    return [
      {
        title: cleanText(title) || 'Local audio',
        ...(artist && { artist }),
        ...(album && { album }),
        ...(fingerprint && { fingerprint }),
      },
    ];
  });
  if (tracks.length > maxTracks)
    throw new Error('Playlist has too many entries to export.');
  return JSON.stringify(
    { format, version: 1, name: playlist.name, tracks },
    null,
    2,
  );
}

function matchKey({ title, artist, album }: TrackReference): string {
  return JSON.stringify(
    [title, artist ?? '', album ?? ''].map((part) =>
      part.normalize('NFC').toLowerCase(),
    ),
  );
}

export function importPlaylist(
  json: string,
  library: readonly Track[],
): { name: string; trackIds: string[]; unmatched: number } {
  if (json.length > maxPlaylistBytes)
    throw new Error('Playlist file is too large.');
  const data = asRecord(JSON.parse(json) as unknown);
  if (
    (data.format !== format && data.format !== legacyPlaylistFormat) ||
    data.version !== 1 ||
    !Array.isArray(data.tracks) ||
    data.tracks.length > maxTracks
  ) {
    throw new Error('Unsupported playlist format.');
  }
  const name = text(data.name, 64);
  const fingerprints = new Map<string, string>();
  const tags = new Map<string, Track[]>();
  for (const track of library) {
    if (track.fingerprint) fingerprints.set(track.fingerprint, track.id);
    const key = matchKey(track);
    const matches = tags.get(key) ?? [];
    matches.push(track);
    tags.set(key, matches);
  }

  const trackIds = new Set<string>();
  let unmatched = 0;
  for (const entry of data.tracks) {
    const ref = asRecord(entry);
    const title = text(ref.title, 256);
    const artist = ref.artist === undefined ? undefined : text(ref.artist, 256);
    const album = ref.album === undefined ? undefined : text(ref.album, 256);
    const fingerprint =
      ref.fingerprint === undefined ? undefined : text(ref.fingerprint, 80);
    if (fingerprint && !/^sha256-chain-v1:[0-9a-f]{64}$/.test(fingerprint))
      throw new Error('Invalid track fingerprint.');
    const key = matchKey({
      title,
      ...(artist && { artist }),
      ...(album && { album }),
    });
    // Metadata alone cannot distinguish files with identical tags. Never bind an
    // exported fingerprint to a different known fingerprint, even when tags match.
    const candidates =
      tags.get(key)?.filter((track) => !fingerprint || !track.fingerprint) ??
      [];
    const id =
      (fingerprint && fingerprints.get(fingerprint)) ||
      (candidates.length === 1 ? candidates[0]?.id : undefined);
    if (id) trackIds.add(id);
    else unmatched += 1;
  }
  return { name, trackIds: [...trackIds], unmatched };
}
