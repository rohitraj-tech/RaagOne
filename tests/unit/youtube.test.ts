import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  searchYouTube,
  youtubeEmbedUrl,
  youtubeVideoId,
} from '../../src/features/search/youtube';

const id = 'abcdefghijk';

afterEach(() => vi.unstubAllGlobals());

describe('YouTube search and playback URLs', () => {
  it('accepts official HTTPS links and rejects lookalikes or malformed IDs', () => {
    expect(
      youtubeVideoId('https://www.youtube.com/watch?v=' + id + '&t=2'),
    ).toBe(id);
    expect(youtubeVideoId('https://youtu.be/' + id)).toBe(id);
    for (const value of [
      'https://youtube.com.example.test/watch?v=' + id,
      'http://youtu.be/' + id,
      'https://example.test@youtu.be/' + id,
      'https://youtu.be/' + id + '/unexpected',
      'https://youtube.com:7070/watch?v=' + id,
      'javascript:alert(1)',
    ])
      expect(youtubeVideoId(value)).toBeNull();
    expect(() => youtubeEmbedUrl('../example/')).toThrow(
      'Invalid YouTube video ID',
    );
    expect(youtubeEmbedUrl(id)).toBe(
      'https://www.youtube-nocookie.com/embed/' +
        id +
        '?autoplay=1&playsinline=1',
    );
  });

  it('requests only embeddable music results and keeps the key out of the URL', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        items: [
          {
            id: { videoId: id },
            snippet: { title: 'Test song', channelTitle: 'Test artist' },
          },
          { id: { videoId: id }, snippet: { title: 'Duplicate' } },
          { id: { videoId: '../../bad' }, snippet: { title: 'Invalid' } },
          { id: { videoId: 'lmnopqrstuv' }, snippet: { title: null } },
        ],
      }),
    );
    vi.stubGlobal('fetch', request);
    const signal = new AbortController().signal;
    await expect(
      searchYouTube('Raag & artist', 'fixture-key', signal),
    ).resolves.toEqual([{ id, title: 'Test song', channel: 'Test artist' }]);
    const [input, init] = request.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe(
      'https://www.googleapis.com/youtube/v3/search',
    );
    expect(url.searchParams.get('q')).toBe('Raag & artist');
    expect(url.searchParams.get('videoEmbeddable')).toBe('true');
    expect(url.searchParams.get('videoSyndicated')).toBe('true');
    expect(url.searchParams.get('videoCategoryId')).toBe('10');
    expect(url.href).not.toContain('fixture-key');
    expect(init).toMatchObject({
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: { 'X-Goog-Api-Key': 'fixture-key' },
      referrerPolicy: 'strict-origin-when-cross-origin',
    });
  });

  it.each([403, 429, 503])(
    'reports HTTP %d without displaying Google response details',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            Response.json({ error: 'Raw provider message' }, { status }),
          ),
      );
      await expect(
        searchYouTube('song', 'fixture-key', new AbortController().signal),
      ).rejects.toThrow(
        status === 503
          ? 'YouTube search is unavailable'
          : 'YouTube rejected this search',
      );
    },
  );

  it('rejects a malformed success response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({ items: {} })),
    );
    await expect(
      searchYouTube('song', 'fixture-key', new AbortController().signal),
    ).rejects.toThrow('unexpected search response');
  });
});
