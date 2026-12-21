import { describe, expect, it, vi } from 'vitest';
import {
  chooseVariant,
  prepareOnlineAudio,
  validateOnlineSource,
  type AudioVariant,
} from '../../src/features/audio-sources/online-source';

const appOrigin = 'https://raagone.example';
const variants: AudioVariant[] = [
  {
    bitrateKbps: 48,
    url: 'https://audio.example/small.ogg',
    type: 'audio/ogg; codecs="opus"',
  },
  {
    bitrateKbps: 64,
    url: 'https://audio.example/economy.mp3',
    type: 'audio/mpeg',
  },
  {
    bitrateKbps: 128,
    url: 'https://audio.example/standard.mp3',
    type: 'audio/mpeg',
  },
  {
    bitrateKbps: 256,
    url: 'https://audio.example/full.mp3',
    type: 'audio/mpeg',
  },
];

function options(fetcher: typeof fetch, signal = new AbortController().signal) {
  return {
    appOrigin,
    fetcher,
    signal,
    connection: undefined,
    preset: 'saver' as const,
    canPlay: (type: string) => (type === 'audio/mpeg' ? 'probably' : ''),
  };
}

describe('online source authorization and selection', () => {
  it('times out both attempts when the selected host does not respond', async () => {
    const source = validateOnlineSource(variants, true, appOrigin);
    const blocked = vi.fn<typeof fetch>(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    await expect(
      prepareOnlineAudio(source, { ...options(blocked), timeoutMs: 15 }),
    ).rejects.toMatchObject({ issue: 'network' });
    expect(blocked).toHaveBeenCalledTimes(2);
    expect(blocked.mock.calls.every(([, init]) => init?.signal?.aborted)).toBe(
      true,
    );
  });

  it.each([
    'http://audio.example/x',
    'javascript:alert(1)',
    'https://user:pass@audio.example/a',
    'https://audio.example/a?token=abc',
    'https://audio.example/a#frag',
    'https:audio.example/a',
    'https://audio.example\\elsewhere',
    'https://audio.example/\u202eclip',
    'https://audio.example/a?',
    'https://audio.example/a#',
    'https://audio.example/\0a',
    'http://127.0.0.1/a',
  ])('rejects %s', (url) => {
    expect(() =>
      validateOnlineSource([{ ...variants[0]!, url }], true, appOrigin),
    ).toThrow();
  });

  it('requires explicit authorization and rejects video declarations and duplicate URLs', () => {
    expect(() => validateOnlineSource(variants, false, appOrigin)).toThrow(
      'permission',
    );
    expect(() =>
      validateOnlineSource([variants[0]!, variants[0]!], true, appOrigin),
    ).toThrow('different URL');
    expect(() =>
      validateOnlineSource(
        [{ ...variants[0]!, type: 'video/mp4' as AudioVariant['type'] }],
        true,
        appOrigin,
      ),
    ).toThrow('audio format');
  });

  it('filters by browser codec support and respects network hints only in Automatic', () => {
    const mp3 = options(fetch).canPlay;
    expect(
      chooseVariant(variants, 'auto', mp3, { saveData: true })?.bitrateKbps,
    ).toBe(64);
    expect(
      chooseVariant(variants, 'auto', mp3, { downlink: 4 })?.bitrateKbps,
    ).toBe(256);
    expect(
      chooseVariant(variants, 'standard', mp3, { effectiveType: '2g' })
        ?.bitrateKbps,
    ).toBe(128);
    expect(chooseVariant(variants, 'auto', mp3)?.bitrateKbps).toBe(64);
    expect(chooseVariant(variants.slice(2), 'saver', mp3)?.bitrateKbps).toBe(
      128,
    );
    expect(chooseVariant(variants, 'auto', () => '')).toBeUndefined();
  });

  it('uses a single HEAD on the selected variant and retries at most once on temporary errors', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        new Response(null, { headers: { 'Content-Type': 'audio/mpeg' } }),
      );
    const source = validateOnlineSource(variants, true, appOrigin);
    await expect(
      prepareOnlineAudio(source, options(request)),
    ).resolves.toMatchObject({
      url: variants[1]?.url,
      bitrateKbps: 64,
    });
    expect(request).toHaveBeenCalledTimes(2);
    for (const [url, init] of request.mock.calls) {
      expect(url).toBe(variants[1]?.url);
      expect(init).toMatchObject({
        method: 'HEAD',
        credentials: 'omit',
        redirect: 'error',
      });
    }
    request.mockClear().mockResolvedValue(new Response(null, { status: 503 }));
    await expect(
      prepareOnlineAudio(source, options(request)),
    ).rejects.toMatchObject({ issue: 'network' });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    'network',
    'timeout',
    'not found',
    'unavailable',
    'unsupported',
    'success',
  ])('prefers a saved copy when HEAD finishes with %s', async (outcome) => {
    const request = vi.fn<typeof fetch>();
    if (outcome === 'network' || outcome === 'timeout')
      request.mockRejectedValue(
        new DOMException(
          'Request failed',
          outcome === 'timeout' ? 'TimeoutError' : 'NetworkError',
        ),
      );
    else
      request.mockResolvedValue(
        new Response(null, {
          status:
            outcome === 'unavailable'
              ? 503
              : outcome === 'not found'
                ? 404
                : 200,
          headers: {
            'Content-Type':
              outcome === 'unsupported' ? 'text/plain' : 'audio/mpeg',
          },
        }),
      );
    const copy = { url: 'blob:saved', release: vi.fn() };
    const saved = vi.fn(async () => copy);
    await expect(
      prepareOnlineAudio(validateOnlineSource(variants, true, appOrigin), {
        ...options(request),
        resolveSaved: saved,
      }),
    ).resolves.toBe(copy);
    expect(saved).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
  });

  it('releases a saved source if the track changes during the lookup', async () => {
    const operation = new AbortController();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    const copy = { url: 'blob:obsolete', release: vi.fn() };
    await expect(
      prepareOnlineAudio(validateOnlineSource(variants, true, appOrigin), {
        ...options(request, operation.signal),
        resolveSaved: async () => {
          operation.abort();
          return copy;
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(copy.release).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
  });

  it('checks permission again before retrying a transient response', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    const beforeRequest = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Track removed'));
    await expect(
      prepareOnlineAudio(validateOnlineSource(variants, true, appOrigin), {
        ...options(request),
        beforeRequest,
      }),
    ).rejects.toThrow('Track removed');
    expect(beforeRequest).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rejects non-audio responses without retry and aborts an obsolete check', async () => {
    const source = validateOnlineSource(variants, true, appOrigin);
    const wrong = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(null, { headers: { 'Content-Type': 'video/mp4' } }),
      );
    await expect(
      prepareOnlineAudio(source, options(wrong)),
    ).rejects.toMatchObject({ issue: 'unsupported' });
    expect(wrong).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    const blocked = vi.fn<typeof fetch>(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    const pending = prepareOnlineAudio(
      source,
      options(blocked, controller.signal),
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(blocked).toHaveBeenCalledTimes(1);
  });
});
