import { describe, expect, it, vi } from 'vitest';
import {
  hasAudioHeader,
  maxImportBytes,
} from '../../src/features/audio-sources/local-format';
import {
  authorizedCopy,
  type OfflineEntry,
} from '../../src/features/offline-storage/offline-model';
import type { Track } from '../../src/features/player/model';
import {
  exportPlaylist,
  importPlaylist,
} from '../../src/features/playlists/playlist-transfer';

const origin = 'https://app.example';
const entry: OfflineEntry = {
  trackId: 'internal-id',
  variant: {
    url: 'https://audio.example/tone.wav',
    type: 'audio/wav',
    bitrateKbps: 64,
  },
  audio: new Blob(['test'], { type: 'audio/wav' }),
  lastUsedAt: 1,
};
const online = {
  authorization: 'user-confirmed' as const,
  offlineAllowed: true,
  variants: [entry.variant],
};
const track: Track = {
  id: entry.trackId,
  title: 'Tone',
  online,
  fileName: 'private-name.wav',
};

describe('offline copy authorization', () => {
  it('requires both permissions, the correct identity, and an allowed source', () => {
    expect(authorizedCopy(track, entry, origin)).toBe(true);
    expect(authorizedCopy(undefined, entry, origin)).toBe(false);
    expect(authorizedCopy({ ...track, id: 'other' }, entry, origin)).toBe(
      false,
    );
    expect(
      authorizedCopy(
        { ...track, online: { ...online, offlineAllowed: false } },
        entry,
        origin,
      ),
    ).toBe(false);
    expect(
      authorizedCopy(
        {
          ...track,
          online: { ...online, authorization: 'unknown' },
        } as unknown as Track,
        entry,
        origin,
      ),
    ).toBe(false);
    const variant = { ...entry.variant, url: 'http://audio.example/other.wav' };
    expect(
      authorizedCopy(
        { ...track, online: { ...online, variants: [variant] } },
        { ...entry, variant },
        origin,
      ),
    ).toBe(false);
  });

  it('rejects a mismatched Blob type, empty bytes or stale variant', () => {
    expect(
      authorizedCopy(
        track,
        { ...entry, audio: new Blob(['text'], { type: 'text/html' }) },
        origin,
      ),
    ).toBe(false);
    expect(
      authorizedCopy(
        track,
        { ...entry, audio: new Blob([], { type: 'audio/wav' }) },
        origin,
      ),
    ).toBe(false);
    expect(
      authorizedCopy(
        track,
        { ...entry, variant: { ...entry.variant, bitrateKbps: 128 } },
        origin,
      ),
    ).toBe(false);
  });
});

describe('local content boundaries', () => {
  it('checks the container, extension and MIME before processing local bytes', async () => {
    const header = 'RIFF1234WAVE';
    expect(await hasAudioHeader(new File([header], 'tone.WAV'))).toBe(true);
    expect(await hasAudioHeader(new File([header], 'tone.mp3'))).toBe(false);
    expect(
      await hasAudioHeader(
        new File([header], 'tone.wav', { type: 'text/html' }),
      ),
    ).toBe(false);
    expect(
      await hasAudioHeader(
        new File(['not audio'], 'tone.wav', { type: 'audio/wav' }),
      ),
    ).toBe(false);
    const big = new File([header], 'large.wav');
    Object.defineProperty(big, 'size', { value: maxImportBytes + 1 });
    const read = vi.spyOn(big, 'slice');
    expect(await hasAudioHeader(big)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('exports only expected metadata and never grants rights from JSON', () => {
    const json = exportPlaylist(
      { id: 'mix', name: 'Set', trackIds: [track.id] },
      [track],
    );
    expect(JSON.parse(json)).toEqual({
      name: 'Set',
      version: 1,
      format: 'pulselite-playlist',
      tracks: [{ title: 'Tone' }],
    });
    const untrusted = JSON.stringify({
      name: 'Set',
      version: 1,
      format: 'pulselite-playlist',
      tracks: [track],
    });
    expect(importPlaylist(untrusted, [])).toEqual({
      name: 'Set',
      trackIds: [],
      unmatched: 1,
    });
  });
});
