import { describe, expect, it, vi } from 'vitest';
import { AudioController } from '../../src/features/player/audio-controller';
import type {
  AudioSource,
  PlaybackSession,
} from '../../src/features/player/model';

class Media extends EventTarget {
  src = '';
  currentSrc = '';
  currentTime = 0;
  duration = 60;
  volume = 1;
  readyState = 0;
  paused = true;
  ended = false;
  seeking = false;
  error: { code: number } | null = null;
  seekable = { length: 1, start: () => 0, end: () => this.duration };

  load = vi.fn(() => {
    this.currentSrc = '';
    this.currentTime = 0;
    this.readyState = 0;
    this.ended = false;
    this.error = null;
  });
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  removeAttribute = vi.fn(() => {
    this.src = '';
  });

  emit(type: string) {
    this.dispatchEvent(new Event(type));
  }

  ready() {
    this.currentSrc = this.src;
    this.readyState = 4;
    this.emit('loadedmetadata');
    this.emit('canplay');
  }

  finish() {
    this.ended = true;
    this.paused = true;
    this.currentTime = this.duration;
    this.emit('ended');
  }
}

const tracks = ['a', 'b', 'c'].map((id) => ({ id, title: id.toUpperCase() }));
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  return { promise, resolve, reject };
}

function setup(
  saved?: PlaybackSession,
  onListening?: ConstructorParameters<typeof AudioController>[1]['onListening'],
  handoffOptions: Pick<
    ConstructorParameters<typeof AudioController>[1],
    'resolveOffline' | 'isOnline'
  > = {},
) {
  const media = new Media();
  let now = 1;
  const source = (id: string) => ({ url: `blob:${id}`, release: vi.fn() });
  const resolveSource = vi.fn(
    async ({ id }: { id: string }): Promise<AudioSource | null> => source(id),
  );
  const storage = {
    restore: vi.fn(async () => saved),
    save: vi
      .fn<(session: PlaybackSession) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  const controller = new AudioController(media as unknown as HTMLAudioElement, {
    storage,
    resolveSource,
    random: () => 0,
    now: () => now,
    ...(onListening && { onListening }),
    ...handoffOptions,
  });
  const state = controller.getSnapshot;

  async function start() {
    controller.enqueue(tracks);
    await settle();
    media.ready();
    controller.play();
    await settle();
  }

  return {
    media,
    controller,
    resolveSource,
    storage,
    state,
    start,
    source,
    advance: () => {
      now += 5_000;
    },
  };
}

describe('audio controller state machine', () => {
  it('keeps history and active sources bounded for two simulated hours of repeat-all', async () => {
    const { controller, media, resolveSource, state, advance } = setup();
    let live = 0;
    let peak = 0;
    resolveSource.mockImplementation(async ({ id }) => {
      live += 1;
      peak = Math.max(peak, live);
      return {
        url: 'blob:' + id,
        release() {
          live--;
        },
      };
    });
    const queue = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      title: 'Fixture ' + i,
    }));
    controller.enqueue(queue);
    await settle();
    controller.setRepeat('all');
    controller.play();
    for (let minute = 0; minute < 120; minute++) {
      await settle();
      media.ready();
      expect(state().currentId).toBe(String(minute % queue.length));
      expect(state().phase).toBe('playing');
      for (let seconds = 5; seconds <= 60; seconds += 5) {
        advance();
        media.currentTime = seconds;
        media.emit('timeupdate');
      }
      media.finish();
    }
    await settle();
    expect(state().currentId).toBe('0');
    expect(state().recentIds).toHaveLength(30);
    expect(state().order).toHaveLength(queue.length);
    expect(peak).toBe(1);
    expect(live).toBe(1);
    controller.dispose();
    expect(live).toBe(0);
  });

  it('uses the current saved copy once, then skips a broken Blob without looping', async () => {
    const copy = { url: 'blob:current', release: vi.fn() };
    const resolveOffline = vi.fn(async ({ id }: { id: string }) =>
      id === 'current' ? copy : { url: 'blob:next', release: vi.fn() },
    );
    const { controller, media, resolveSource, state } = setup(
      undefined,
      undefined,
      { resolveOffline },
    );
    resolveSource.mockResolvedValueOnce({
      url: 'https://audio.example/current',
      bitrateKbps: 64,
      release: vi.fn(),
    });
    controller.enqueue([
      {
        id: 'current',
        title: 'Current',
        online: { authorization: 'user-confirmed', variants: [] },
      },
      { id: 'next', title: 'Next' },
    ]);
    controller.setHandoff(true);
    controller.play();
    await settle();
    media.ready();
    media.currentTime = 16;
    media.error = { code: 2 };
    media.emit('error');
    await settle();
    media.ready();
    expect(media.src).toBe('blob:current');
    expect(media.currentTime).toBe(16);
    expect(state()).toMatchObject({
      phase: 'playing',
      currentId: 'current',
      order: ['current', 'next'],
      handoff: { deferred: [] },
    });
    media.error = { code: 3 };
    media.emit('error');
    await settle();
    media.ready();
    expect(media.src).toBe('blob:next');
    expect(copy.release).toHaveBeenCalledOnce();
    expect(resolveOffline.mock.calls.map(([track]) => track.id)).toEqual([
      'current',
      'next',
    ]);
    expect(resolveSource).toHaveBeenCalledOnce();
    expect(state().handoff.deferred).toEqual([{ id: 'current', position: 16 }]);
    controller.dispose();
  });

  it.each(['switch', 'pause'] as const)(
    'discards delayed Handoff recovery on %s',
    async (action) => {
      const pending = deferred<AudioSource | null>();
      const resolveOffline = vi.fn(() => pending.promise);
      const { controller, media, source, resolveSource, state } = setup(
        undefined,
        undefined,
        { resolveOffline },
      );
      resolveSource.mockResolvedValueOnce({
        url: 'https://audio.example/current',
        bitrateKbps: 64,
        release: vi.fn(),
      });
      controller.enqueue([
        {
          id: 'remote',
          title: 'Remote',
          online: { authorization: 'user-confirmed', variants: [] },
        },
        ...tracks,
      ]);
      controller.setHandoff(true);
      controller.play();
      await settle();
      media.ready();
      media.currentTime = 9;
      media.error = { code: 2 };
      media.emit('error');
      expect(resolveOffline).toHaveBeenCalledOnce();
      if (action === 'pause') controller.pause();
      else controller.select('b');
      const late = source('late');
      pending.resolve(late);
      await settle();
      expect(late.release).toHaveBeenCalledOnce();
      expect(state().handoff.deferred).toEqual([]);
      if (action === 'pause')
        expect(state()).toMatchObject({ phase: 'paused', position: 9 });
      else expect(media.src).toBe('blob:b');
      controller.dispose();
    },
  );

  it('keeps buffered playback after an offline hint and switches only after a media failure', async () => {
    let onlineNow = true;
    const resolveOffline = vi.fn(async ({ id }: { id: string }) =>
      id === 'saved' ? { url: 'blob:saved', release() {} } : null,
    );
    const { controller, media, resolveSource, state, storage } = setup(
      undefined,
      undefined,
      {
        isOnline: () => onlineNow,
        resolveOffline,
      },
    );
    const online = { authorization: 'user-confirmed' as const, variants: [] };
    resolveSource.mockResolvedValueOnce({
      url: 'https://authorized.example/start',
      bitrateKbps: 64,
      release() {},
    });
    controller.enqueue([
      { id: 'stream', title: 'Stream', online },
      { id: 'later', title: 'Later', online },
      { id: 'saved', title: 'Saved' },
    ]);
    controller.setHandoff(true);
    controller.play();
    await settle();
    media.ready();
    onlineNow = false;
    media.currentTime = 12;
    media.emit('timeupdate');
    expect(state()).toMatchObject({ currentId: 'stream', phase: 'playing' });
    expect(resolveOffline).not.toHaveBeenCalled();

    media.error = { code: 2 };
    media.emit('error');
    await settle();
    media.ready();
    expect(state()).toMatchObject({
      currentId: 'saved',
      phase: 'playing',
      handoff: {
        offlineOnly: true,
        deferred: [
          { id: 'stream', position: 12 },
          { id: 'later', position: 0 },
        ],
      },
    });
    expect(resolveSource).toHaveBeenCalledTimes(1);
    expect(storage.save.mock.lastCall?.[0].handoff?.deferred).toEqual(
      state().handoff.deferred,
    );
    controller.recoverDeferred();
    expect(state().handoff.offlineOnly).toBe(true);
    onlineNow = true;
    controller.recoverDeferred();
    expect(state()).toMatchObject({
      currentId: 'saved',
      phase: 'playing',
      order: ['saved', 'stream', 'later'],
    });
    expect(resolveSource).toHaveBeenCalledTimes(1);
  });

  it('counts online listening without counting a seek and pauses near the estimated limit', async () => {
    const report = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const { controller, media, resolveSource, state } = setup(
      undefined,
      report,
    );
    resolveSource.mockResolvedValueOnce({
      url: 'https://audio.example/tone.wav',
      bitrateKbps: 64,
      release() {},
    });
    controller.enqueue([
      {
        id: 'tone',
        title: 'Tone',
        online: { authorization: 'user-confirmed', variants: [] },
      },
    ]);
    controller.play();
    await settle();
    media.ready();
    media.currentTime = 1;
    media.emit('timeupdate');
    controller.seek(30);
    media.emit('timeupdate');
    media.currentTime = 31;
    media.emit('timeupdate');
    expect(report.mock.calls).toEqual([
      [1, 64, undefined],
      [1, 64, undefined],
    ]);
    expect(state()).toMatchObject({
      phase: 'paused',
      issue: 'data-budget',
      position: 31,
    });
  });

  it('allows sustained metadata progress for at most three startup windows', async () => {
    vi.useFakeTimers();
    const { controller, media, resolveSource, state } = setup();
    try {
      resolveSource.mockResolvedValue({
        url: 'https://audio.example/slow.wav',
        bitrateKbps: 64,
        release() {},
      });
      controller.enqueue([
        {
          id: 'slow',
          title: 'Slow',
          online: { authorization: 'user-confirmed', variants: [] },
        },
      ]);
      controller.play();
      await settle();
      media.currentSrc = media.src;
      await vi.advanceTimersByTimeAsync(11750);
      for (let i = 0; i < 8; i++) {
        media.emit('progress');
        await vi.advanceTimersByTimeAsync(3000);
        expect(media.play).toHaveBeenCalledTimes(1);
      }
      media.emit('progress');
      await vi.advanceTimersByTimeAsync(250);
      expect(resolveSource).toHaveBeenCalledTimes(2);
      expect(media.play).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(12000);
      expect(state().issue).toBe('network');
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it('ignores a delayed retry after the user selects a different track', async () => {
    const { controller, media, resolveSource, state, source } = setup();
    const pending = deferred<AudioSource>();
    resolveSource
      .mockResolvedValueOnce({
        url: 'https://audio.example/start',
        bitrateKbps: 64,
        release() {},
      })
      .mockReturnValueOnce(pending.promise);
    controller.enqueue([
      {
        id: 'remote',
        title: 'Remote',
        online: { authorization: 'user-confirmed', variants: [] },
      },
      ...tracks,
    ]);
    controller.play();
    await settle();
    media.ready();
    media.currentTime = 7;
    media.error = { code: 2 };
    media.emit('error');
    expect(resolveSource).toHaveBeenCalledTimes(2);
    expect(state().position).toBe(7);
    controller.select('b');
    const late = source('late');
    pending.resolve(late);
    await settle();
    expect(late.release).toHaveBeenCalledOnce();
    expect(state().currentId).toBe('b');
    expect(media.src).toBe('blob:b');
    controller.dispose();
  });

  it('grants one short extension after metadata and still caps retries', async () => {
    vi.useFakeTimers();
    const { controller, media, resolveSource, state } = setup();
    try {
      resolveSource.mockResolvedValue({
        url: 'https://audio.example/stream.wav',
        bitrateKbps: 64,
        release() {},
      });
      controller.enqueue([
        {
          id: 'remote',
          title: 'Remote',
          online: { authorization: 'user-confirmed', variants: [] },
        },
      ]);
      controller.play();
      await settle();
      media.currentSrc = media.src;
      media.readyState = 1;
      await vi.advanceTimersByTimeAsync(11_750);
      media.emit('progress');
      await vi.advanceTimersByTimeAsync(3_000);
      expect(media.play).toHaveBeenCalledTimes(1);
      media.emit('progress');
      await vi.advanceTimersByTimeAsync(250);
      expect(media.play).toHaveBeenCalledTimes(2);
      media.currentSrc = media.src;
      await vi.advanceTimersByTimeAsync(11_750);
      media.emit('progress');
      await vi.advanceTimersByTimeAsync(250);
      expect(state().issue).toBe('network');
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it('never preloads remote audio and bounds a stalled media startup to one reload', async () => {
    vi.useFakeTimers();
    const { controller, media, resolveSource, state } = setup();
    const remote = {
      id: 'stream',
      title: 'Stream',
      online: {
        authorization: 'user-confirmed' as const,
        variants: [],
      },
    };
    try {
      resolveSource.mockResolvedValue({
        url: 'https://audio.example/stream.wav',
        bitrateKbps: 64,
        release() {},
      });
      controller.enqueue([remote]);
      expect(state().phase).toBe('paused');
      expect(resolveSource).not.toHaveBeenCalled();
      controller.play();
      await settle();
      await vi.advanceTimersByTimeAsync(24_000);
      expect(media.play).toHaveBeenCalledTimes(2);
      expect(resolveSource).toHaveBeenCalledTimes(2);
      expect(state()).toMatchObject({ phase: 'error', issue: 'network' });
      expect(media.src).toBe('');
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it('preserves a collection through shuffle and import, then opens library order for an outside selection', async () => {
    const { controller, state, start, storage } = setup();
    await start();
    controller.playCollection(['c', 'b']);
    controller.enqueue([{ id: 'd', title: 'D' }]);
    controller.setShuffle(true);
    controller.setShuffle(false);
    expect(state().order).toEqual(['c', 'b']);
    expect(storage.save.mock.lastCall?.[0].collectionIds).toEqual(['c', 'b']);
    controller.select('d');
    expect(state()).toMatchObject({
      order: ['a', 'b', 'c', 'd'],
      currentId: 'd',
      collectionIds: null,
    });
  });

  it('transitions from idle through loading, playing, buffering and pause', async () => {
    const { controller, state, media } = setup();
    expect(state().phase).toBe('idle');
    controller.enqueue(tracks);
    expect(state().phase).toBe('loading');
    await settle();
    media.ready();
    expect(state().phase).toBe('paused');
    controller.play();
    await settle();
    expect(state().phase).toBe('playing');
    media.readyState = 2;
    media.emit('waiting');
    expect(state().phase).toBe('buffering');
    media.ready();
    expect(state().phase).toBe('playing');
    controller.pause();
    media.emit('playing');
    expect(state().phase).toBe('paused');
  });

  it('restores position after a seekable range appears and does not autoplay', async () => {
    const { controller, media, state, storage } = setup({
      queue: tracks,
      order: ['a', 'b', 'c'],
      currentId: 'b',
      position: 15,
      volume: 0.4,
      repeat: 'off',
      shuffle: false,
    });
    await controller.restore();
    media.seekable.length = 0;
    media.ready();
    expect(state().position).toBe(15);
    expect(media.currentTime).toBe(0);
    media.seekable.length = 1;
    media.emit('progress');
    expect(media.currentTime).toBe(15);
    expect(media.play).not.toHaveBeenCalled();
    expect(media.volume).toBe(0.4);
    controller.seek(70);
    controller.setVolume(-1);
    expect(storage.save.mock.lastCall?.[0]).toMatchObject({
      position: 60,
      volume: 0,
    });
  });

  it('throttles time updates and flushes a checkpoint when paused', async () => {
    const { media, controller, start, storage, advance } = setup();
    await start();
    storage.save.mockClear();
    media.currentTime = 4;
    media.emit('timeupdate');
    expect(storage.save).not.toHaveBeenCalled();
    advance();
    media.emit('timeupdate');
    expect(storage.save.mock.lastCall?.[0].position).toBe(4);
    media.currentTime = 6;
    controller.pause();
    expect(storage.save.mock.lastCall?.[0].position).toBe(6);
  });

  it('advances on end and stops at the final item with repeat off', async () => {
    const { controller, state, media, start, storage } = setup();
    await start();
    media.finish();
    expect(state().currentId).toBe('b');
    controller.next();
    await settle();
    media.ready();
    await settle();
    media.finish();
    expect(state()).toMatchObject({ currentId: 'c', phase: 'ended' });
    expect(storage.save.mock.lastCall?.[0].position).toBe(0);
  });

  it('shuffles the remaining tracks and supports previous, repeat one and wraparound', async () => {
    const { controller, state, media, start } = setup();
    await start();
    controller.setShuffle(true);
    expect(state().order).toEqual(['a', 'c', 'b']);
    controller.next();
    controller.previous();
    expect(state().currentId).toBe('a');
    await settle();
    media.ready();
    controller.setRepeat('one');
    media.finish();
    expect(state()).toMatchObject({ currentId: 'a', position: 0 });
    await settle();
    media.ready();
    controller.setRepeat('all');
    controller.previous();
    expect(state().currentId).toBe('b');
    await settle();
    media.ready();
    media.finish();
    expect(state().currentId).toBe('a');
  });

  it('reports a missing file and lets the user advance', async () => {
    const { controller, resolveSource, state, media } = setup();
    resolveSource.mockResolvedValueOnce(null);
    controller.enqueue(tracks);
    await settle();
    expect(state()).toMatchObject({ phase: 'error', issue: 'missing' });
    controller.next();
    await settle();
    media.ready();
    expect(state()).toMatchObject({
      currentId: 'b',
      phase: 'paused',
      issue: null,
    });
  });

  it.each([
    [2, 'network'],
    [3, 'unsupported'],
    [4, 'unsupported'],
  ])(
    'maps media error code %s to %s and reloads on retry',
    async (code, issue) => {
      const { controller, start, media, resolveSource, state } = setup();
      await start();
      media.error = { code: Number(code) };
      media.emit('error');
      expect(state()).toMatchObject({ phase: 'error', issue });
      controller.play();
      expect(resolveSource).toHaveBeenCalledTimes(2);
      await settle();
      media.ready();
      expect(state()).toMatchObject({ phase: 'playing', issue: null });
    },
  );

  it('makes an autoplay denial recoverable with another play action', async () => {
    const { controller, media, state } = setup();
    controller.enqueue(tracks);
    await settle();
    media.ready();
    media.play.mockRejectedValueOnce(
      new DOMException('Blocked', 'NotAllowedError'),
    );
    controller.play();
    await settle();
    expect(state()).toMatchObject({
      phase: 'paused',
      issue: 'autoplay',
      playRequested: false,
    });
    controller.play();
    await settle();
    expect(state()).toMatchObject({ phase: 'playing', issue: null });
  });

  it('releases late sources and ignores stale media events and rejected play promises', async () => {
    const { controller, media, resolveSource, state, source } = setup();
    const first = source('a');
    const late = source('b');
    const lookup = deferred<AudioSource>();
    const oldPlay = deferred<void>();
    resolveSource
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(lookup.promise);
    controller.enqueue(tracks);
    await settle();
    media.ready();
    media.play.mockReturnValueOnce(oldPlay.promise);
    controller.play();
    controller.select('b');
    controller.select('c');
    oldPlay.reject(new DOMException('Aborted', 'AbortError'));
    lookup.resolve(late);
    await settle();
    expect(first.release).toHaveBeenCalledTimes(1);
    expect(late.release).toHaveBeenCalledTimes(1);

    media.currentSrc = 'blob:a';
    media.ended = true;
    media.emit('ended');
    media.ended = false;
    media.emit('pause');
    expect(state()).toMatchObject({
      currentId: 'c',
      issue: null,
      playRequested: true,
    });
    media.ready();
    expect(state().phase).toBe('playing');
  });

  it('cancels queued playback on pause and cleans up sources and listeners on disposal', async () => {
    const { controller, media, resolveSource, state, source } = setup();
    const selected = source('a');
    const lookup = deferred<AudioSource>();
    resolveSource.mockReturnValueOnce(lookup.promise);
    controller.enqueue(tracks);
    controller.play();
    controller.pause();
    lookup.resolve(selected);
    await settle();
    media.ready();
    expect(media.play).not.toHaveBeenCalled();

    const notify = vi.fn();
    controller.subscribe(notify);
    controller.dispose();
    controller.dispose();
    media.volume = 0;
    media.emit('volumechange');
    controller.next();
    expect(selected.release).toHaveBeenCalledTimes(1);
    expect(media.src).toBe('');
    expect(state().volume).toBe(1);
    expect(notify).not.toHaveBeenCalled();
  });
});
