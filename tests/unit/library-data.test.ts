import { describe, expect, it } from 'vitest';
import { legacyPlaylistFormat } from '../../src/shared/legacy-identifiers';
import { readAudioMetadata } from '../../src/features/audio-sources/audio-metadata';
import { fingerprint } from '../../src/features/audio-sources/fingerprint';
import { searchTracks } from '../../src/features/library/search-tracks';
import type { Track } from '../../src/features/player/model';
import {
  exportPlaylist,
  importPlaylist,
} from '../../src/features/playlists/playlist-transfer';

function id3(frameId: string, value: string, frameSize?: number) {
  const payload = Buffer.from('\x03' + value);
  const frame = Buffer.alloc(10);
  frame.write(frameId);
  frame.writeUInt32BE(frameSize ?? payload.length, 4);
  const tag = Buffer.from([
    73,
    68,
    51,
    3,
    0,
    0,
    0,
    0,
    0,
    frame.length + payload.length,
  ]);
  return new Blob([Buffer.concat([tag, frame, payload])]);
}

const identity = 'sha256-chain-v1:' + 'a'.repeat(64);
const tracks: Track[] = [
  {
    id: '1',
    title: 'Moonrise',
    artist: 'Nóva',
    album: 'Late Sets',
    fingerprint: identity,
  },
  { id: '2', title: 'Ocean', artist: 'Nova', album: 'Tides' },
  { id: '3', title: 'Late Night', artist: 'Helix', album: 'Ocean Floor' },
];

describe('local library metadata and identity', () => {
  it('parses bounded text frames and drops control characters', async () => {
    await expect(
      readAudioMetadata(id3('TPE1', ' Nóva\u202e ')),
    ).resolves.toEqual({ artist: 'Nóva' });
    await expect(readAudioMetadata(id3('TIT2', 'x', 9999))).resolves.toEqual(
      {},
    );
    await expect(
      readAudioMetadata(new Blob(['invalid audio'])),
    ).resolves.toEqual({});
  });

  it('identifies bytes independent of the local filename and checks later chunks', async () => {
    const prefix = new Uint8Array(1024 * 1024);
    const first = new File([prefix, 'ending'], 'One.wav');
    const renamed = new File([prefix, 'ending'], 'Two.wav');
    const different = new File([prefix, 'Ending'], 'One.wav');
    const digest = await fingerprint(first);
    expect(await fingerprint(renamed)).toBe(digest);
    expect(await fingerprint(different)).not.toBe(digest);
  });

  it('matches tokens across title, artist and album without case or accent sensitivity', () => {
    expect(searchTracks(tracks, '  NOVA late  ').map(({ id }) => id)).toEqual([
      '1',
    ]);
    expect(searchTracks(tracks, 'helix ocean').map(({ id }) => id)).toEqual([
      '3',
    ]);
    expect(searchTracks(tracks, 'moonrise')).toEqual([tracks[0]]);
    expect(searchTracks(tracks, '   ')).toBe(tracks);
  });
});

describe('playlist metadata transfer', () => {
  const playlist = {
    id: 'private-id',
    name: 'Late music',
    trackIds: ['2', '1'],
  };
  const exported = exportPlaylist(playlist, tracks);

  it('round trips order without sending local track IDs or file data', () => {
    expect(exported).not.toContain('private-id');
    expect(JSON.parse(exported)).toMatchObject({
      version: 1,
      tracks: [{ title: 'Ocean' }, { fingerprint: identity }],
    });
    expect(importPlaylist(exported, tracks)).toEqual({
      name: 'Late music',
      trackIds: ['2', '1'],
      unmatched: 0,
    });
  });

  it('imports legacy exports but writes the RaagOne format', () => {
    const legacy = JSON.parse(exported);
    expect(legacy.format).toBe('raagone-playlist');
    legacy.format = legacyPlaylistFormat;
    expect(importPlaylist(JSON.stringify(legacy), tracks)).toEqual(
      importPlaylist(exported, tracks),
    );
  });

  it('skips ambiguous tags and never substitutes a different known fingerprint', () => {
    const alternatives = [
      { ...tracks[1]!, id: 'alt-ocean' },
      { ...tracks[1]!, id: 'alt-ocean-2' },
      {
        ...tracks[0]!,
        id: 'alt-moon',
        fingerprint: 'sha256-chain-v1:' + 'b'.repeat(64),
      },
    ];
    expect(importPlaylist(exported, alternatives)).toEqual({
      name: 'Late music',
      trackIds: [],
      unmatched: 2,
    });
  });

  it.each([
    '{broken',
    '[]',
    '{"format":"raagone-playlist","version":12,"name":"Mix","tracks":[]}',
    '{"format":"raagone-playlist","version":1,"name":"Mix","tracks":[{"title":"ok"},{"title":null}]}',
  ])('rejects invalid data in its entirety', (payload) => {
    expect(() => importPlaylist(payload, tracks)).toThrow();
  });
});
