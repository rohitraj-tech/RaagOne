import type {
  AudioSource,
  PlaybackIssue,
  PlaybackState,
  PlaybackStorage,
  Repeat,
  Track,
} from './model';
import { shuffleOrder } from './playback-order';
import { SourceLoadError } from './model';
import { deferOfflineFailure, initialHandoff } from '../dead-zone/handoff';

const HAVE_METADATA = 1;
const HAVE_FUTURE_DATA = 3;
const SAVE_INTERVAL_MS = 5_000;

interface ControllerOptions {
  resolveSource(track: Track, signal: AbortSignal): Promise<AudioSource | null>;
  resolveOffline?(
    track: Track,
    signal: AbortSignal,
  ): Promise<AudioSource | null>;
  isOnline?(): boolean;
  onDuration?(id: string, seconds: number): void;
  storage: PlaybackStorage;
  random?: () => number;
  now?: () => number;
  bufferTimeoutMs?: number;
  onListening?(
    seconds: number,
    bitrateKbps?: number,
    budgetOverride?: boolean,
  ): boolean;
}

export class AudioController {
  private state: PlaybackState;
  private readonly listeners = new Set<() => void>();
  private readonly events = new AbortController();
  private source: AudioSource | null = null;
  private sourceRequest: AbortController | undefined;
  private mediaDeadline: ReturnType<typeof setTimeout> | undefined;
  private lastMediaProgress = -Infinity;
  private retriedMedia = false;
  private sourceVersion = 0;
  private playVersion = 0;
  private wantsPlayback = false;
  private pendingPlay = false;
  private pendingSeek: number | null = null;
  private lastListeningPosition: number | null = null;
  private lastSave = 0;
  private disposed = false;

  constructor(
    private readonly audio: HTMLAudioElement,
    private readonly options: ControllerOptions,
  ) {
    audio.preload = 'metadata';
    this.state = {
      queue: [],
      order: [],
      collectionIds: null,
      recentIds: [],
      handoff: initialHandoff,
      currentId: null,
      position: 0,
      volume: audio.volume,
      shuffle: false,
      repeat: 'off',
      phase: 'idle',
      issue: null,
      duration: null,
      seekable: false,
      storageWarning: false,
      playRequested: false,
      bitrateKbps: null,
    };

    const { signal } = this.events;
    for (const event of [
      'loadedmetadata',
      'durationchange',
      'progress',
      'seeked',
      'timeupdate',
    ]) {
      audio.addEventListener(event, this.onTimeline, { signal });
    }
    for (const event of [
      'canplay',
      'playing',
      'waiting',
      'stalled',
      'pause',
      'seeking',
      'seeked',
    ]) {
      audio.addEventListener(event, this.onTransport, { signal });
    }
    audio.addEventListener('ended', this.onEnded, { signal });
    audio.addEventListener('error', this.onError, { signal });
    audio.addEventListener('volumechange', this.onVolumeChange, { signal });
  }

  getSnapshot = (): PlaybackState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async restore(): Promise<void> {
    const version = this.sourceVersion;
    try {
      const session = await this.options.storage.restore();
      if (this.disposed || version !== this.sourceVersion || !session) return;

      this.audio.volume = session.volume;
      const track = session.queue.find(({ id }) => id === session.currentId);
      this.update(session);
      if (track) await this.loadTrack(track, false, session.position);
    } catch {
      this.reportStorageWarning();
    }
  }

  enqueue(tracks: readonly Track[]): void {
    if (this.disposed || tracks.length === 0) return;

    const seen = new Set(this.state.queue.map(({ id }) => id));
    const additions = tracks.filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const first = additions[0];
    const byId = new Map(tracks.map((track) => [track.id, track]));
    let metadataChanged = false;
    const library = this.state.queue.map((track) => {
      const incoming = byId.get(track.id);
      if (!incoming || incoming.fingerprint === track.fingerprint) return track;
      metadataChanged = true;
      return incoming;
    });
    if (!first && !metadataChanged) {
      // A previously missing or temporary file can now have a durable local copy.
      this.update({ queue: library });
      if (
        this.state.issue === 'missing' &&
        tracks.some(({ id }) => id === this.state.currentId)
      ) {
        const restored = tracks.find(({ id }) => id === this.state.currentId);
        if (restored) void this.loadTrack(restored, false, this.state.position);
      }
      return;
    }

    const ids = additions.map(({ id }) => id);
    const emptyCollection =
      this.state.collectionIds && this.state.order.length === 0;
    this.update({
      queue: [...library, ...additions],
      collectionIds: emptyCollection ? ids : (this.state.collectionIds ?? null),
      order:
        this.state.collectionIds && !emptyCollection
          ? this.state.order
          : [
              ...this.state.order,
              ...(this.state.shuffle ? this.shuffled(ids) : ids),
            ],
    });

    if (this.state.currentId === null && first) {
      void this.loadTrack(first, false);
    } else {
      this.flush();
    }
  }

  addToQueue(id: string): void {
    if (this.disposed || this.state.order.includes(id)) return;
    const track = this.state.queue.find((item) => item.id === id);
    if (!track) return;
    const order = [...this.state.order, id];
    this.update({ order, collectionIds: order });
    if (this.state.currentId === null) void this.loadTrack(track, false);
    else this.flush();
  }

  moveInQueue(id: string, direction: -1 | 1): void {
    if (this.disposed) return;
    const order = [...this.state.order];
    const source = order.indexOf(id);
    const target = order[source + direction];
    if (source < 0 || target === undefined) return;
    order[source] = target;
    order[source + direction] = id;
    this.update({ order, collectionIds: order });
    this.flush();
  }

  forgetTrack(id: string): void {
    if (this.disposed) return;
    if (this.state.currentId === id) this.pause();
    this.removeFromQueue(id);
    const { queue, recentIds, handoff } = this.state;
    this.update({
      queue: queue.filter((track) => track.id !== id),
      recentIds: (recentIds ?? []).filter((key) => key !== id),
      handoff: {
        ...handoff,
        missingIds: handoff.missingIds.filter((key) => key !== id),
        deferred: handoff.deferred.filter((entry) => entry.id !== id),
      },
    });
    this.flush();
  }

  removeFromQueue(id: string): void {
    if (this.disposed) return;
    const index = this.state.order.indexOf(id);
    if (index < 0) return;
    const order = this.state.order.filter((entry) => entry !== id);
    const { handoff } = this.state;
    this.update({
      order,
      collectionIds: order,
      handoff: {
        ...handoff,
        deferred: handoff.deferred.filter((item) => item.id !== id),
      },
    });
    if (id === this.state.currentId) {
      const next = order[index] ?? order[index - 1];
      const track = this.state.queue.find((item) => item.id === next);
      if (track) {
        void this.loadTrack(track, this.wantsPlayback);
        return;
      }
      this.sourceVersion += 1;
      this.cancelPlay();
      this.releaseSource();
      this.pendingSeek = null;
      this.update({
        currentId: null,
        phase: 'idle',
        issue: null,
        position: 0,
        duration: null,
        seekable: false,
        bitrateKbps: null,
      });
    }
    this.flush();
  }

  select(id: string): void {
    if (this.disposed) return;
    const track = this.state.queue.find((entry) => entry.id === id);
    if (!track) return;

    if (!this.state.order.includes(id)) {
      this.update({
        collectionIds: null,
        order: this.buildOrder(
          this.state.queue.map((entry) => entry.id),
          id,
          this.state.shuffle,
        ),
      });
    }

    if (id === this.state.currentId) {
      this.play();
    } else {
      void this.loadTrack(track, true);
    }
  }

  playCollection(ids: readonly string[]): void {
    if (this.disposed) return;
    const tracks = new Map(this.state.queue.map((track) => [track.id, track]));
    const collectionIds = [...new Set(ids)].filter((id) => tracks.has(id));
    const order = this.buildOrder(collectionIds, null, this.state.shuffle);
    const first = order[0];
    const track = first === undefined ? undefined : tracks.get(first);
    if (!track) return;

    this.update({ collectionIds, order });
    if (track.id === this.state.currentId && this.state.playRequested)
      this.flush();
    else if (track.id === this.state.currentId) this.play();
    else void this.loadTrack(track, true);
  }

  play(): void {
    if (this.disposed || this.state.currentId === null) return;
    this.wantsPlayback = true;

    if (!this.source) {
      if (this.state.phase === 'loading') {
        this.update({});
        return;
      }
      const track = this.state.queue.find(
        ({ id }) => id === this.state.currentId,
      );
      if (track) void this.loadTrack(track, true, this.state.position);
      return;
    }
    if (this.audio.error || this.state.phase === 'error') {
      const track = this.state.queue.find(
        ({ id }) => id === this.state.currentId,
      );
      if (track) void this.loadTrack(track, true, this.state.position);
      return;
    }
    this.startPlayback();
  }

  pause(): void {
    if (this.disposed || this.state.currentId === null) return;
    const { phase, currentId, queue } = this.state;
    if (
      (this.source?.bitrateKbps !== undefined ||
        (!this.source &&
          queue.some((track) => track.id === currentId && track.online))) &&
      phase !== 'error' &&
      phase !== 'ended'
    ) {
      const position = this.readPosition();
      this.sourceVersion += 1;
      this.cancelPlay();
      this.releaseSource();
      this.pendingSeek = null;
      this.update({ phase: 'paused', position, seekable: false });
      this.flush();
      return;
    }
    this.cancelPlay();
    this.audio.pause();
    const keepPhase =
      phase === 'error' ||
      phase === 'ended' ||
      (phase === 'loading' && !this.source);
    this.update({ phase: keepPhase ? phase : 'paused' });
    this.flush();
  }

  updateTrack(track: Track): void {
    // Revoking an offline copy also retires its already loaded Blob URL.
    // Do not silently replace it with a network stream.
    if (
      track.id === this.state.currentId &&
      track.online &&
      !track.online.offlineAllowed &&
      this.source?.url.startsWith('blob:') &&
      this.state.queue.some(
        (item) => item.id === track.id && item.online?.offlineAllowed,
      )
    )
      void this.loadTrack(track, false, this.readPosition());
    this.update({
      queue: this.state.queue.map((item) =>
        item.id === track.id ? { ...item, ...track } : item,
      ),
    });
  }

  setHandoff(enabled: boolean): void {
    if (this.disposed) return;
    this.update({
      handoff: {
        ...this.state.handoff,
        enabled,
        offlineOnly: false,
        missingIds: [],
      },
    });
    this.flush();
  }

  recoverDeferred(): void {
    if (this.disposed || this.options.isOnline?.() === false) return;
    const { handoff, order, queue, playRequested } = this.state;
    const ids = handoff.deferred.map(({ id }) => id);
    const first = queue.find(({ id }) => id === ids[0]);
    if (!first) return;
    const deferredIds = new Set(ids);
    const nextOrder = [...order.filter((id) => !deferredIds.has(id)), ...ids];
    this.update({
      order: nextOrder,
      collectionIds: nextOrder,
      handoff: { ...handoff, offlineOnly: false },
    });
    if (playRequested) this.flush();
    else void this.loadTrack(first, true);
  }

  next(): void {
    this.skip(1);
  }

  previous(): void {
    this.skip(-1);
  }

  seek(seconds: number): void {
    if (this.disposed || !Number.isFinite(seconds) || !this.matchesSource())
      return;
    if (!this.seekTo(seconds)) return;

    this.pendingSeek = null;
    const phase = this.state.phase === 'ended' ? 'paused' : this.state.phase;
    this.update({ position: this.audio.currentTime, phase });
    this.flush();
  }

  setVolume(volume: number): void {
    if (this.disposed || !Number.isFinite(volume)) return;
    this.audio.volume = Math.max(0, Math.min(1, volume));
    this.onVolumeChange();
  }

  setRepeat(repeat: Repeat): void {
    if (this.disposed) return;
    this.update({ repeat });
    this.flush();
  }

  setShuffle(shuffle: boolean): void {
    if (this.disposed || shuffle === this.state.shuffle) return;
    const ids =
      this.state.collectionIds ?? this.state.queue.map(({ id }) => id);
    const current = this.state.currentId;
    const order = this.buildOrder(ids, current, shuffle);

    this.update({ shuffle, order });
    this.flush();
  }

  private buildOrder(
    ids: readonly string[],
    current: string | null,
    shuffle: boolean,
  ): readonly string[] {
    if (!shuffle) return ids;
    return current === null
      ? this.shuffled(ids)
      : [current, ...this.shuffled(ids.filter((id) => id !== current))];
  }

  reportStorageWarning(): void {
    if (!this.disposed && !this.state.storageWarning)
      this.update({ storageWarning: true });
  }

  flush = (): void => {
    if (this.disposed || this.state.queue.length === 0) return;
    const {
      queue,
      order,
      collectionIds = null,
      recentIds = [],
      handoff,
      currentId,
      volume,
      shuffle,
      repeat,
    } = this.state;
    const position = this.readPosition();
    this.lastSave = (this.options.now ?? Date.now)();
    void this.options.storage
      .save({
        queue,
        order,
        collectionIds,
        recentIds,
        handoff,
        currentId,
        position,
        volume,
        shuffle,
        repeat,
      })
      .catch(() => this.reportStorageWarning());
  };

  dispose(): void {
    if (this.disposed) return;
    this.flush();
    this.disposed = true;
    this.sourceVersion += 1;
    this.cancelPlay();
    this.events.abort();
    this.releaseSource();
    this.listeners.clear();
  }

  private async loadTrack(
    track: Track,
    play: boolean,
    position = this.state.handoff.deferred.find(({ id }) => id === track.id)
      ?.position ?? 0,
    recovery?: 'retry' | 'offline',
  ): Promise<void> {
    const version = ++this.sourceVersion;
    this.cancelPlay();
    this.releaseSource();
    this.wantsPlayback = play;
    this.pendingSeek = position > 0 ? position : null;
    this.update({
      currentId: track.id,
      phase: track.online && !play ? 'paused' : 'loading',
      issue: null,
      position,
      duration: null,
      seekable: false,
      bitrateKbps: null,
    });
    this.flush();
    if (track.online && !play) return;

    const request = new AbortController();
    this.sourceRequest = request;
    try {
      const offlineOnly =
        recovery === 'offline' ||
        (this.state.handoff.enabled &&
          (this.state.handoff.offlineOnly ||
            this.options.isOnline?.() === false));
      const resolve = offlineOnly
        ? this.options.resolveOffline
        : this.options.resolveSource;
      const source = (await resolve?.(track, request.signal)) ?? null;
      // Source lookups can finish after a newer selection or disposal.
      if (version !== this.sourceVersion) {
        source?.release();
        return;
      }
      if (!source) {
        this.fail(offlineOnly && track.online ? 'network' : 'missing');
        return;
      }

      this.source = source;
      this.retriedMedia = recovery === 'retry';
      this.update({ bitrateKbps: source.bitrateKbps ?? null });
      this.installSource(source);
      if (this.wantsPlayback) this.startPlayback();
    } catch (error) {
      if (version === this.sourceVersion)
        this.fail(
          error instanceof SourceLoadError ? error.issue : 'unavailable',
        );
    } finally {
      if (this.sourceRequest === request) this.sourceRequest = undefined;
    }
  }

  private installSource(source: AudioSource): void {
    const online = source.bitrateKbps !== undefined;
    this.audio.crossOrigin = online ? 'anonymous' : null;
    this.audio.preload = online ? 'none' : 'metadata';
    this.audio.src = source.url;
    this.audio.load();
  }

  private releaseSource(): void {
    this.sourceRequest?.abort();
    this.sourceRequest = undefined;
    const source = this.source;
    this.source = null;
    this.resetElement();
    source?.release();
  }

  private resetElement(): void {
    this.audio.pause();
    // Reset pending media tasks and play promises before revoking the old URL.
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  private startPlayback(): void {
    if (this.pendingPlay || !this.wantsPlayback) return;
    const attempt = ++this.playVersion;
    this.pendingPlay = true;
    this.startMediaDeadline();
    this.update({
      phase:
        this.audio.readyState >= HAVE_FUTURE_DATA ? 'loading' : 'buffering',
      issue: null,
    });
    // Call play synchronously for an already selected source to preserve user activation.
    void this.audio
      .play()
      .then(() => {
        if (attempt !== this.playVersion) return;
        this.pendingPlay = false;
        this.onTransport();
      })
      .catch((error: unknown) => {
        if (attempt !== this.playVersion) return;
        this.pendingPlay = false;
        const name = error instanceof Error ? error.name : '';
        if (name === 'NotAllowedError') {
          this.cancelPlay();
          this.update({ phase: 'paused', issue: 'autoplay' });
        } else if (name === 'AbortError') {
          this.cancelPlay();
          this.update({ phase: 'paused' });
        } else if (this.audio.error) {
          this.onError();
        } else {
          this.fail(
            name === 'NotSupportedError' ? 'unsupported' : 'unavailable',
          );
        }
      });
  }

  private cancelPlay(): void {
    this.clearMediaDeadline();
    this.lastListeningPosition = null;
    this.playVersion += 1;
    this.wantsPlayback = false;
    this.pendingPlay = false;
  }

  private startMediaDeadline(): void {
    if (
      this.source?.bitrateKbps === undefined ||
      !this.wantsPlayback ||
      this.mediaDeadline !== undefined
    )
      return;
    const timeout = this.options.bufferTimeoutMs ?? 12_000;
    this.lastMediaProgress = -Infinity;
    const started = performance.now();
    const checkProgress = () => {
      const now = performance.now();
      // Some progressive decoders read a substantial prefix before exposing
      // metadata. Restarting a healthy download can discard that progress.
      // Reassess every quarter timeout. Keep the original bound for stalls,
      // retries and Handoff, and allow just one extension after metadata.
      const limit =
        this.audio.readyState < HAVE_METADATA ? 3 * timeout : 1.25 * timeout;
      const remaining = limit - (now - started);
      if (
        !this.retriedMedia &&
        !this.state.handoff.enabled &&
        remaining > 0 &&
        now - this.lastMediaProgress < Math.min(1000, timeout)
      ) {
        this.mediaDeadline = setTimeout(
          checkProgress,
          Math.min(remaining, timeout / 4),
        );
        return;
      }
      this.mediaDeadline = undefined;
      this.recoverMedia();
    };
    this.mediaDeadline = setTimeout(checkProgress, timeout);
  }

  private clearMediaDeadline(): void {
    clearTimeout(this.mediaDeadline);
    this.mediaDeadline = undefined;
  }

  private recoverMedia(): void {
    if (
      !this.source ||
      !this.wantsPlayback ||
      this.retriedMedia ||
      this.state.handoff.enabled
    ) {
      this.fail('network');
      return;
    }
    const track = this.state.queue.find(
      ({ id }) => id === this.state.currentId,
    );
    if (!track) {
      this.fail('missing');
      return;
    }
    // A retry is a new request. Reuse the cancellable load path to check
    // deletion, offline availability and budget again before any transfer.
    void this.loadTrack(track, true, this.readPosition(), 'retry');
  }

  private skip(direction: 1 | -1, automatic = false): void {
    if (this.disposed) return;
    const { currentId, repeat, queue, handoff } = this.state;
    if (currentId === null) return;

    const blocked = new Set(handoff.enabled ? handoff.missingIds : []);
    if (handoff.enabled && handoff.offlineOnly) {
      for (const { id } of handoff.deferred) blocked.add(id);
    }
    const order = this.state.order.filter(
      (id) => id === currentId || !blocked.has(id),
    );
    const currentIndex = order.indexOf(currentId);
    const index = currentIndex + direction;
    const target =
      order[index] ??
      (repeat === 'all'
        ? order[direction === 1 ? 0 : order.length - 1]
        : undefined);
    const track = queue.find(({ id }) => id === target);
    if (track) {
      if (
        track.id === currentId &&
        this.state.phase !== 'error' &&
        this.state.phase !== 'loading' &&
        this.matchesSource()
      ) {
        this.seek(0);
        if (automatic || this.wantsPlayback) this.play();
      } else {
        void this.loadTrack(track, automatic || this.wantsPlayback);
      }
    } else if (automatic) {
      this.cancelPlay();
      this.update({ phase: 'ended', position: this.audio.currentTime });
      this.flush();
    }
  }

  private onEnded = (): void => {
    if (
      !this.matchesSource() ||
      !this.audio.ended ||
      !this.wantsPlayback ||
      this.state.phase === 'error'
    )
      return;
    if (this.state.repeat === 'one') {
      const track = this.state.queue.find(
        ({ id }) => id === this.state.currentId,
      );
      if (track) void this.loadTrack(track, true);
    } else {
      this.skip(1, true);
    }
  };

  private onTransport = (): void => {
    // Reused elements do not identify which resource emitted an event. Read the
    // current source and media properties instead of assuming the event is current.
    if (
      !this.matchesSource() ||
      this.state.phase === 'error' ||
      this.audio.ended
    )
      return;
    if (this.audio.readyState >= HAVE_METADATA) this.onTimeline();

    if (this.wantsPlayback && !this.audio.paused) {
      const phase =
        this.audio.readyState >= HAVE_FUTURE_DATA && !this.audio.seeking
          ? 'playing'
          : 'buffering';
      if (phase === 'playing') this.clearMediaDeadline();
      else this.startMediaDeadline();
      if (phase !== 'playing' || this.state.phase !== 'playing') {
        this.lastListeningPosition =
          phase === 'playing' ? this.audio.currentTime : null;
      }
      const { currentId, recentIds = [], handoff } = this.state;
      if (
        phase === 'playing' &&
        currentId &&
        (handoff.missingIds.includes(currentId) ||
          handoff.deferred.some(({ id }) => id === currentId))
      ) {
        this.update({
          handoff: {
            ...handoff,
            missingIds: handoff.missingIds.filter((id) => id !== currentId),
            deferred: handoff.deferred.filter(({ id }) => id !== currentId),
          },
        });
        this.flush();
      }
      if (phase === 'playing' && currentId && recentIds[0] !== currentId) {
        this.update({
          phase,
          recentIds: [
            currentId,
            ...recentIds.filter((id) => id !== currentId),
          ].slice(0, 30),
        });
        this.flush();
      } else {
        this.update({ phase });
      }
    } else if (this.wantsPlayback && this.pendingPlay) {
      this.startMediaDeadline();
      this.update({ phase: 'buffering' });
    } else if (
      this.audio.readyState >= HAVE_METADATA ||
      this.state.phase === 'playing'
    ) {
      const wasPlaying = this.wantsPlayback;
      if (wasPlaying && this.state.handoff.enabled && this.audio.error) {
        this.onError();
        return;
      }
      if (wasPlaying && this.source?.bitrateKbps !== undefined) {
        this.pause();
        return;
      }
      this.cancelPlay();
      this.update({ phase: 'paused' });
      if (wasPlaying) this.flush();
    }
  };

  private onTimeline = (event?: Event): void => {
    if (
      event?.type === 'progress' &&
      this.mediaDeadline !== undefined &&
      this.matchesSource()
    ) {
      this.lastMediaProgress = performance.now();
    }
    if (
      !this.matchesSource() ||
      this.audio.readyState < HAVE_METADATA ||
      this.state.phase === 'error'
    )
      return;
    if (this.pendingSeek !== null && this.seekTo(this.pendingSeek))
      this.pendingSeek = null;

    if (
      (event?.type === 'durationchange' || event?.type === 'loadedmetadata') &&
      Number.isFinite(this.audio.duration) &&
      this.audio.duration > 0
    ) {
      const track = this.state.queue.find(
        ({ id }) => id === this.state.currentId,
      );
      if (
        track &&
        (track.durationSeconds === undefined ||
          Math.abs(track.durationSeconds - this.audio.duration) >= 0.5)
      ) {
        this.updateTrack({ ...track, durationSeconds: this.audio.duration });
        this.options.onDuration?.(track.id, this.audio.duration);
      }
    }

    if (
      event?.type === 'timeupdate' &&
      !this.audio.seeking &&
      !this.audio.paused &&
      this.state.phase === 'playing'
    ) {
      const position = this.audio.currentTime;
      const previous = this.lastListeningPosition;
      this.lastListeningPosition = position;
      if (
        previous !== null &&
        position > previous &&
        this.options.onListening?.(
          position - previous,
          this.source?.bitrateKbps,
          this.source?.budgetOverride,
        ) === false
      ) {
        this.pause();
        this.update({ issue: 'data-budget' });
        return;
      }
    }

    this.update({
      duration: Number.isFinite(this.audio.duration)
        ? this.audio.duration
        : null,
      seekable: this.audio.seekable.length > 0,
      position: this.readPosition(),
    });

    if (
      this.state.phase === 'playing' &&
      (this.options.now ?? Date.now)() - this.lastSave >= SAVE_INTERVAL_MS
    ) {
      this.flush();
    }
  };

  private onError = (): void => {
    // A source can fail before currentSrc has been set. load() clears the old error.
    if (!this.source || this.audio.src !== this.source.url || !this.audio.error)
      return;
    const { code } = this.audio.error;
    if (code === 2 && this.source.bitrateKbps !== undefined) {
      this.recoverMedia();
      return;
    }
    this.fail(
      code === 2
        ? 'network'
        : code === 3 || code === 4
          ? 'unsupported'
          : 'unavailable',
    );
  };

  private onVolumeChange = (): void => {
    if (this.state.volume !== this.audio.volume) {
      this.update({ volume: this.audio.volume });
      this.flush();
    }
  };

  private fail(issue: PlaybackIssue): void {
    const position = this.readPosition();
    const { handoff, currentId, order, queue } = this.state;
    const failed = queue.find(({ id }) => id === currentId);
    if (
      handoff.enabled &&
      this.wantsPlayback &&
      failed &&
      (issue === 'network' ||
        issue === 'missing' ||
        issue === 'remote-missing' ||
        issue === 'unsupported' ||
        issue === 'unavailable')
    ) {
      // A stream can become available offline while it plays. Retain its
      // position and try only the local resolver before deferring the track.
      // A missing result clears the source and a Blob has no bitrate, so
      // neither failure can recursively reopen the same copy.
      if (this.source?.bitrateKbps !== undefined) {
        void this.loadTrack(failed, true, position, 'offline');
        return;
      }
      const nextHandoff = deferOfflineFailure(handoff, failed, position);
      this.update({ handoff: nextHandoff });
      const blocked = new Set([
        ...nextHandoff.missingIds,
        ...nextHandoff.deferred.map(({ id }) => id),
      ]);
      // The remaining lookups are offline-only. A run of unavailable items
      // cannot turn into retries against their network sources.
      const nextId = order
        .slice(order.indexOf(failed.id) + 1)
        .find((id) => !blocked.has(id));
      const next = queue.find(({ id }) => id === nextId);
      if (next) {
        void this.loadTrack(next, true);
        return;
      }
      issue = 'handoff-empty';
    }
    this.cancelPlay();
    if (this.source?.bitrateKbps !== undefined || issue === 'handoff-empty')
      this.releaseSource();
    else this.audio.pause();
    this.update({ phase: 'error', issue, position, seekable: false });
    this.flush();
  }

  private matchesSource(): boolean {
    return this.source !== null && this.audio.currentSrc === this.source.url;
  }

  private readPosition(): number {
    if (this.state.phase === 'ended') return 0;
    return (
      this.pendingSeek ??
      (this.matchesSource() && this.audio.readyState >= HAVE_METADATA
        ? this.audio.currentTime
        : this.state.position)
    );
  }

  private seekTo(seconds: number): boolean {
    const ranges = this.audio.seekable;
    let nearest: number | undefined;
    for (let index = 0; index < ranges.length; index += 1) {
      const candidate = Math.max(
        ranges.start(index),
        Math.min(seconds, ranges.end(index)),
      );
      if (
        nearest === undefined ||
        Math.abs(seconds - candidate) < Math.abs(seconds - nearest)
      )
        nearest = candidate;
    }
    if (nearest === undefined) return false;
    this.lastListeningPosition = null;
    this.audio.currentTime = nearest;
    return true;
  }

  private shuffled(ids: readonly string[]): string[] {
    return shuffleOrder(ids, this.options.random ?? Math.random);
  }

  private update(changes: Partial<PlaybackState>): void {
    const next = {
      ...this.state,
      ...changes,
      playRequested: this.wantsPlayback,
    };
    if (
      !Object.entries(next).some(
        ([key, value]) => this.state[key as keyof PlaybackState] !== value,
      )
    )
      return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}
