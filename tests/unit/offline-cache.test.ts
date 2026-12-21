import { describe, expect, it, vi } from 'vitest';
import { downloadAudio } from '../../src/features/offline-storage/download-audio';
import { selectEvictions } from '../../src/features/offline-storage/offline-model';
import {
  isMetered,
  type AudioVariant,
} from '../../src/features/audio-sources/online-source';

const variant: AudioVariant = {
  url: 'https://audio.example/fixture.wav',
  type: 'audio/wav',
  bitrateKbps: 64,
};

function read(response: Response, limit = 10) {
  const progress = vi.fn();
  const audio = downloadAudio(variant, {
    limit,
    progress,
    signal: new AbortController().signal,
    request: vi.fn<typeof fetch>().mockResolvedValue(response),
  });
  return { audio, progress };
}

describe('offline download assembly', () => {
  it('returns one complete Blob and reports progress for a length-verified response', async () => {
    const { audio, progress } = read(
      new Response('abcd', {
        headers: { 'Content-Type': 'audio/wav', 'Content-Length': '4' },
      }),
    );
    const body = await audio;
    expect(body.size).toBe(4);
    expect(await body.text()).toBe('abcd');
    expect(progress.mock.calls).toEqual([
      [0, 4],
      [4, 4],
    ]);
  });

  it.each([
    [206, '4', 10, 'complete audio response'],
    [200, '8', 10, 'before the complete file'],
    [200, '2', 10, 'exceeded the announced'],
    [200, '', 10, 'file size'],
    [200, '4', 3, 'per-file limit'],
  ])(
    'rejects invalid responses and files outside the budget (%i/%s)',
    async (status, length, limit, message) => {
      const response = new Response('abcd', {
        status,
        headers: { 'Content-Type': 'audio/wav', 'Content-Length': length },
      });
      await expect(read(response, limit).audio).rejects.toThrow(message);
    },
  );

  it('cancels the reader if the budget check rejects the last chunk', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4]));
      },
      cancel,
    });
    const response = new Response(stream, {
      headers: { 'Content-Type': 'audio/wav', 'Content-Length': '4' },
    });
    const onBytes = vi.fn(async (_bytes: number, complete: boolean) => {
      if (complete) throw new Error('Budget changed');
    });
    await expect(
      downloadAudio(variant, {
        limit: 4,
        signal: new AbortController().signal,
        request: vi.fn<typeof fetch>().mockResolvedValue(response),
        progress: vi.fn(),
        onBytes,
      }),
    ).rejects.toThrow('Budget changed');
    expect(onBytes.mock.calls).toEqual([
      [2, false],
      [2, true],
    ]);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('returns no Blob when cancellation arrives after partial progress', async () => {
    const operation = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
      },
    });
    const response = new Response(stream, {
      headers: { 'Content-Type': 'audio/wav', 'Content-Length': '4' },
    });
    await expect(
      downloadAudio(variant, {
        limit: 10,
        signal: operation.signal,
        request: vi.fn<typeof fetch>().mockResolvedValue(response),
        progress: (received) => {
          if (received) operation.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('offline policies', () => {
  it('evicts older downloads first with stable ties', () => {
    const items = [
      { trackId: 'new', size: 48, lastUsedAt: 9 },
      { trackId: 'b', size: 40, lastUsedAt: 4 },
      { trackId: 'a', size: 6, lastUsedAt: 4 },
    ];
    expect(selectEvictions(items, 52)).toEqual(['a', 'b']);
    expect(selectEvictions(items, 94)).toEqual([]);
  });

  it('treats cellular, slow networks and data-saving mode as metered hints', () => {
    expect(isMetered({ type: 'cellular' })).toBe(true);
    expect(isMetered({ effectiveType: '3g' })).toBe(true);
    expect(isMetered({ saveData: true })).toBe(true);
    expect(isMetered({ type: 'wifi', effectiveType: '4g' })).toBe(false);
  });
});
