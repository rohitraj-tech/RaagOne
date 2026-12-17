import type { Track } from '../player/model';

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function searchTracks(
  tracks: readonly Track[],
  query: string,
): readonly Track[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return tracks;
  return tracks.filter(({ title, artist, album, fileName }) => {
    const fields = normalize([title, artist, album, fileName].join(' '));
    return terms.every((term) => fields.includes(term));
  });
}
