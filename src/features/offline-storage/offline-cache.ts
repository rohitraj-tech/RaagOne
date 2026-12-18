import {
  chooseVariant,
  isMetered,
  networkHints,
  prepareOnlineAudio,
  validateOnlineSource,
} from '../audio-sources/online-source';
import type { DataPassport } from '../data-budget/data-passport';
import { SourceLoadError, type AudioSource, type Track } from '../player/model';
import { downloadAudio } from './download-audio';
import {
  authorizedCopy,
  defaultOfflineSettings,
  maxDownloadBytes,
  mebibyte,
  type OfflineSettings,
} from './offline-model';
import type { IndexedDbPlaybackStore } from './playback-store';

interface Transfer {
  id: string;
  title: string;
  received: number;
  total: number;
}

export class OfflineCache {
  private readonly listeners = new Set<() => void>();
  private active: AbortController | undefined;
  private refreshVersion = 0;
  private state = {
    ready: false,
    savedIds: new Set<string>(),
    cachedIds: new Set<string>(),
    estimatedDurations: new Map<string, number>(),
    bytes: 0,
    settings: defaultOfflineSettings,
    transfer: null as Transfer | null,
    notice: '',
    error: false,
  };

  constructor(
    private readonly store: IndexedDbPlaybackStore,
    private readonly canPlay: (type: string) => string,
    private readonly passport: DataPassport,
  ) {}

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  refresh = async (): Promise<void> => {
    const version = ++this.refreshVersion;
    try {
      const snapshot = await this.store.offlineSnapshot();
      if (version === this.refreshVersion)
        this.update({ ...snapshot, ready: true });
    } catch {
      if (version === this.refreshVersion)
        this.update({
          ready: false,
          notice: 'Offline storage is unavailable.',
          error: true,
        });
    }
  };

  async start(track: Track): Promise<void> {
    if (this.active || !track.online || track.online.offlineAllowed !== true)
      return;
    const operation = new AbortController();
    this.active = operation;
    const transfer = {
      id: track.id,
      title: track.title,
      received: 0,
      total: 0,
    };
    this.update({ transfer, notice: '', error: false });
    try {
      const settings =
        (await this.store.readOfflineSettings()) ?? defaultOfflineSettings;
      if (isMetered(networkHints(navigator)) && !settings.allowMetered) {
        throw new Error(
          'Downloads are paused on cellular or data-saving connections. You can allow them in Settings.',
        );
      }
      if (!navigator.onLine)
        throw new Error('Connect to the internet to download this track.');
      if (settings.limitMiB <= 0)
        throw new Error('Set a positive offline cache limit in Settings.');
      const saved = await this.store.readTrack(track.id);
      operation.signal.throwIfAborted();
      if (saved?.online?.offlineAllowed !== true)
        throw new Error(
          'Permission to save this track is no longer available.',
        );
      const source = validateOnlineSource(
        saved.online.variants,
        saved.online.authorization === 'user-confirmed',
        window.location.origin,
      );
      const variant = chooseVariant(source.variants, 'saver', this.canPlay);
      if (!variant)
        throw new Error(
          'No downloadable variant is supported by this browser.',
        );
      let lastProgress = -Infinity;
      const limit = Math.min(settings.limitMiB * mebibyte, maxDownloadBytes);
      let expectedLength: number | undefined;
      this.passport.markNetwork();
      // Skip the HEAD when even the largest allowed response fits. Otherwise
      // ask before opening a media body, which the browser could read ahead.
      if (this.passport.availableBytes() < limit) {
        const verified = await prepareOnlineAudio(
          { ...source, variants: [variant] },
          {
            preset: 'saver',
            connection: undefined,
            canPlay: this.canPlay,
            signal: operation.signal,
            appOrigin: window.location.origin,
          },
        );
        expectedLength = verified.byteLength;
        if (expectedLength === undefined)
          throw new Error(
            'This host does not report a size that Data Passport can review before downloading.',
          );
        if (expectedLength > limit)
          throw new Error(
            'This file exceeds the offline cache or per-file limit.',
          );
        await this.passport.reviewDownload(
          track.title,
          expectedLength,
          operation.signal,
        );
      }
      this.passport.reserveDownload(expectedLength ?? limit);
      const audio = await downloadAudio(variant, {
        signal: operation.signal,
        limit,
        ...(expectedLength === undefined ? {} : { expectedLength }),
        onBytes: this.passport.recordMeasured,
        progress: (received, total) => {
          if (!received) this.passport.reserveDownload(total);
          const now = performance.now();
          if (received === total || now - lastProgress >= 100) {
            lastProgress = now;
            this.update({ transfer: { ...transfer, received, total } });
          }
        },
      });
      await this.store.saveDownload(
        { trackId: track.id, audio, variant, lastUsedAt: Date.now() },
        operation.signal,
      );
      this.update({ notice: 'Saved for offline playback.' });
    } catch (error) {
      if (operation.signal.aborted) {
        this.update({ notice: 'Download cancelled.' });
      } else {
        const message =
          error instanceof Error && error.name === 'QuotaExceededError'
            ? 'Device storage is full. Remove an offline download and try again.'
            : error instanceof DOMException ||
                error instanceof TypeError ||
                error instanceof SourceLoadError
              ? 'The download could not finish. Check your connection or available storage and try again.'
              : error instanceof Error
                ? error.message
                : 'The download could not finish.';
        this.update({ notice: message, error: true });
      }
    } finally {
      this.passport.reserveDownload(0);
      this.passport.flush();
      await this.refresh();
      this.active = undefined;
      this.update({ transfer: null });
    }
  }

  cancel = (): void => {
    this.active?.abort();
  };

  async applySettings(settings: OfflineSettings): Promise<void> {
    try {
      await this.store.saveOfflineSettings(settings);
      this.update({ notice: 'Offline storage settings saved.', error: false });
      await this.refresh();
    } catch {
      this.update({
        notice: 'Could not update offline storage settings.',
        error: true,
      });
    }
  }

  async remove(id?: string): Promise<void> {
    if (id === undefined || id === this.state.transfer?.id) this.cancel();
    try {
      await this.store.removeDownload(id);
      this.update({
        notice: id ? 'Offline copy removed.' : 'Offline downloads cleared.',
        error: false,
      });
      await this.refresh();
    } catch {
      this.update({
        notice: 'Could not remove offline downloads.',
        error: true,
      });
    }
  }

  async setPermission(
    id: string,
    allowed: boolean,
  ): Promise<Track | undefined> {
    if (!allowed && this.state.transfer?.id === id) this.cancel();
    try {
      const track = await this.store.setOfflinePermission(id, allowed);
      await this.refresh();
      return track;
    } catch {
      this.update({
        notice: 'Could not change offline permission.',
        error: true,
      });
      return undefined;
    }
  }

  async resolve(
    track: Track,
    signal: AbortSignal,
  ): Promise<AudioSource | null> {
    if (
      track.online?.offlineAllowed !== true ||
      track.online.authorization !== 'user-confirmed'
    )
      return null;
    const entry = await this.store
      .readDownload(track.id)
      .catch(() => undefined);
    signal.throwIfAborted();
    if (
      !entry ||
      !authorizedCopy(track, entry, window.location.origin) ||
      !this.canPlay(entry.variant.type)
    )
      return null;
    const url = URL.createObjectURL(entry.audio);
    return { url, release: () => URL.revokeObjectURL(url) };
  }

  private update(patch: Partial<OfflineCache['state']>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
