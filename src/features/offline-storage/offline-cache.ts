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
  matchingVariant,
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

  refresh = async () => {
    const version = ++this.refreshVersion;
    try {
      const { catalog, ...snapshot } = await this.store.offlineSnapshot();
      if (version !== this.refreshVersion) return;
      this.update({ ...snapshot, ready: true });
      return catalog;
    } catch {
      if (version === this.refreshVersion)
        this.update({
          ready: false,
          notice: 'Offline storage is unavailable.',
          error: true,
        });
    }
  };

  // A notification is just a hint. Read the catalog and availability from
  // the same transaction, even if multiple messages arrive out of order.
  watchLibrary(refresh: () => void) {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('raagone-library');
    channel.onmessage = refresh;
    return () => channel.close();
  }

  private libraryChanged() {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('raagone-library');
    channel.postMessage('changed');
    channel.close();
  }

  // No URLs or titles cross the channel. The catalog is authoritative even
  // when a suspended tab misses a notification.
  revoke(id: string) {
    this.libraryChanged();
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('raagone-downloads');
    channel.postMessage({ id, revoked: true });
    channel.close();
  }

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
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel('raagone-downloads');
    let revoked = false;
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data?.id === track.id && data.revoked === true) {
          revoked = true;
          operation.abort();
        }
      };
    try {
      // A browser-managed lock is released on completion, abort or tab exit.
      // Do not enqueue a second download that might run after the user leaves.
      if (!navigator.locks)
        throw new Error(
          'This browser cannot coordinate safe offline downloads. Use a browser with Web Locks.',
        );
      await navigator.locks.request(
        'raagone-download-' + track.id,
        { ifAvailable: true },
        async (lock) => {
          if (!lock)
            throw new Error('Another tab is already downloading this track.');
          if (await this.store.readDownload(track.id)) {
            this.update({ notice: 'Already saved for offline playback.' });
            return;
          }
          await this.withBudget(track, operation, transfer);
        },
      );
    } catch (error) {
      if (operation.signal.aborted) {
        this.update({
          notice: revoked
            ? 'Offline permission was revoked.'
            : 'Download cancelled.',
        });
      } else this.reportFailure(error);
    } finally {
      channel?.close();
      this.passport.reserveDownload(0);
      this.passport.flush();
      await this.refresh();
      this.active = undefined;
      this.update({ transfer: null });
    }
  }

  private async withBudget(
    track: Track,
    operation: AbortController,
    transfer: Transfer,
  ) {
    const preferences = await this.store.readPreferences();
    operation.signal.throwIfAborted();
    if (preferences) this.passport.configure(preferences);
    if (this.passport.getSnapshot().settings.budgetPeriod === 'session') {
      await this.transfer(track, operation, transfer);
      return;
    }

    // Different tracks can individually fit but jointly exceed the
    // allowance. Keep ownership through settlement, including partial
    // transfers. The browser releases the lock if its owner exits.
    this.update({ notice: 'Waiting for the shared download budget…' });
    await navigator.locks.request(
      'raagone-budget-' +
        (this.store.usingEarlierLibrary ? 'earlier' : 'current'),
      { signal: operation.signal },
      async () => {
        this.update({ notice: '' });
        const latest = await this.store.readPreferences();
        operation.signal.throwIfAborted();
        if (latest) this.passport.configure(latest);
        try {
          await this.transfer(track, operation, transfer);
        } finally {
          // An awaited ledger transaction also waits for any earlier
          // progress writes on the same IndexedDB store.
          await this.passport.refreshUsage();
        }
      },
    );
  }

  private downloadLimit(
    settings = defaultOfflineSettings,
    expectedLength?: number,
  ) {
    if (isMetered(networkHints(navigator)) && !settings.allowMetered) {
      throw new Error(
        'Downloads are paused on cellular or data-saving connections. You can allow them in Settings.',
      );
    }
    if (!navigator.onLine)
      throw new Error('Connect to the internet to download this track.');
    if (settings.limitMiB <= 0)
      throw new Error('Set a positive offline cache limit in Settings.');
    const limit = Math.min(settings.limitMiB * mebibyte, maxDownloadBytes);
    if (expectedLength !== undefined && expectedLength > limit)
      throw new Error('This file exceeds the offline cache or per-file limit.');
    return limit;
  }

  private async transfer(
    track: Track,
    operation: AbortController,
    transfer: Transfer,
  ) {
    const saved = await this.store.readTrack(track.id);
    operation.signal.throwIfAborted();
    if (saved?.online?.offlineAllowed !== true)
      throw new Error('Permission to save this track is no longer available.');
    const source = validateOnlineSource(
      saved.online.variants,
      saved.online.authorization === 'user-confirmed',
      window.location.origin,
    );
    const variant = chooseVariant(source.variants, 'saver', this.canPlay);
    if (!variant)
      throw new Error('No downloadable variant is supported by this browser.');
    // Notifications can be missed while a HEAD or a consent prompt is open.
    // Every attempt must still match the authorized URL, MIME type and rate.
    const checkRequest = async (expectedLength?: number) => {
      const [latest, settings] = await Promise.all([
        this.store.readTrack(track.id),
        this.store.readOfflineSettings(),
      ]);
      operation.signal.throwIfAborted();
      if (
        latest?.id !== track.id ||
        latest.online?.authorization !== 'user-confirmed' ||
        latest.online.offlineAllowed !== true ||
        !latest.online.variants.some((item) => matchingVariant(item, variant))
      )
        throw new Error(
          'Offline permission was revoked or the source changed.',
        );
      return this.downloadLimit(settings, expectedLength);
    };
    let lastProgress = -Infinity;
    // A HEAD distinguishes unknown costs before the browser opens a body.
    const verified = await prepareOnlineAudio(
      { ...source, variants: [variant] },
      {
        preset: 'saver',
        connection: undefined,
        canPlay: this.canPlay,
        signal: operation.signal,
        appOrigin: window.location.origin,
        beforeRequest: async () => {
          await checkRequest();
          this.passport.markNetwork();
        },
      },
    );
    const expectedLength = verified.byteLength;
    await checkRequest(expectedLength);
    const preferences = await this.store.readPreferences();
    operation.signal.throwIfAborted();
    if (preferences) this.passport.configure(preferences);
    const budgetOverride = await this.passport.reviewDownload(
      track.title,
      expectedLength,
      operation.signal,
    );
    // Approval overrides only the budget, never the source or network policy.
    const limit = await checkRequest(expectedLength);
    this.passport.reserveDownload(expectedLength ?? limit);
    if (!budgetOverride) this.passport.checkDownloadBudget();
    let nextRefresh = performance.now() + 500;
    const audio = await downloadAudio(variant, {
      signal: operation.signal,
      limit,
      ...(expectedLength === undefined ? {} : { expectedLength }),
      onBytes: async (bytes, complete) => {
        this.passport.recordMeasured(bytes);
        if (budgetOverride) return;
        // Check notifications on every chunk. Bound storage reads when a
        // tab misses messages and check once more before publishing a copy.
        if (complete || performance.now() >= nextRefresh) {
          const saved = await this.store.readPreferences();
          operation.signal.throwIfAborted();
          if (saved) this.passport.configure(saved);
          await this.passport.refreshUsage();
          nextRefresh = performance.now() + 500;
        }
        this.passport.checkDownloadBudget();
      },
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
    this.libraryChanged();
    this.update({ notice: 'Saved for offline playback.' });
  }

  private reportFailure(error: unknown) {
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
      this.libraryChanged();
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
      if (!allowed) this.revoke(id);
      else this.libraryChanged();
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
    // readDownload validates both permissions and the variant against
    // the current catalog in the same transaction as the Blob. The queue
    // can predate permission changes made in another tab.
    const entry = await this.store.readDownload(track.id);
    signal.throwIfAborted();
    if (!entry || !this.canPlay(entry.variant.type)) return null;
    const url = URL.createObjectURL(entry.audio);
    return { url, release: () => URL.revokeObjectURL(url) };
  }

  private update(patch: Partial<OfflineCache['state']>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
