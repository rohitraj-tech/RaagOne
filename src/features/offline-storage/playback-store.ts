import type { PlaybackSession, PlaybackStorage, Track } from '../player/model';
import { combineUsage, emptyLedger, type Ledger } from '../data-budget/budget';
import { legacyDatabaseName } from '../../shared/legacy-identifiers';
import { defaultPreferences, type Preferences } from '../settings/preferences';
import {
  authorizedCopy,
  defaultOfflineSettings,
  maxCacheMiB,
  maxDownloadBytes,
  mebibyte,
  selectEvictions,
  type OfflineEntry,
  type OfflineSettings,
} from './offline-model';

const currentDatabaseName = 'raagone-playback';
const libraryChoice = 'raagone-library-choice';
const schemaVersion = 3;
const catalogStore = 'tracks';
const downloadsStore = 'offline-audio';
const settingsKey = 'offline-settings';

export interface LibraryImport {
  track: Track & { fingerprint: string };
  file: File;
}

export class IndexedDbPlaybackStore implements PlaybackStorage {
  private database: Promise<IDBDatabase> | undefined;
  private closedForReset = false;

  constructor(
    private readonly factory: IDBFactory,
    private name = currentDatabaseName,
    private readonly onExternalReset?: () => void,
  ) {}

  async deleteLocalData(onBlocked: () => void): Promise<void> {
    // Stop pending imports and playback checkpoints from reopening a fresh
    // database after deletion. The other tabs receive a versionchange event.
    this.closedForReset = true;
    const db = await this.database?.catch(() => undefined);
    db?.close();
    const names = this.appDatabase
      ? [currentDatabaseName, legacyDatabaseName]
      : [this.name];
    // Attempt both even if one deletion fails. Do not report success until
    // every open tab has released its connection and both deletions finish.
    const results = await Promise.allSettled(
      names.map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const request = this.factory.deleteDatabase(name);
            request.onblocked = onBlocked;
            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve();
          }),
      ),
    );
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Incomplete library reset.');
    if (this.appDatabase) {
      try {
        sessionStorage.removeItem(libraryChoice);
      } catch {
        /* The library selector is optional. */
      }
    }
  }

  private get appDatabase() {
    return (
      this.name === currentDatabaseName || this.name === legacyDatabaseName
    );
  }

  hasAlternateLibrary = false;
  get usingEarlierLibrary() {
    return this.name === legacyDatabaseName;
  }
  switchLibrary() {
    if (!this.hasAlternateLibrary) return;
    sessionStorage.setItem(
      libraryChoice,
      this.usingEarlierLibrary ? currentDatabaseName : legacyDatabaseName,
    );
    window.location.reload();
  }

  async restore(): Promise<PlaybackSession | undefined> {
    const { checkpoint, tracks } = await this.transaction(
      ['session', catalogStore],
      'readonly',
      (tx) => {
        const session = tx.objectStore('session').get('current') as IDBRequest<
          PlaybackSession | undefined
        >;
        const catalog = tx.objectStore(catalogStore).getAll() as IDBRequest<
          Track[]
        >;
        return () => ({ checkpoint: session.result, tracks: catalog.result });
      },
    );

    const queue = tracks.sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0));
    if (!checkpoint && !queue.length) return undefined;
    const ids = new Set(queue.map(({ id }) => id));
    const valid = (values: readonly string[]) => [
      ...new Set(values.filter((id) => ids.has(id))),
    ];
    const collectionIds = checkpoint?.collectionIds
      ? valid(checkpoint.collectionIds)
      : null;
    const effective = new Set(collectionIds ?? ids);
    const saved = valid(checkpoint?.order ?? []).filter((id) =>
      effective.has(id),
    );
    const order = [...new Set([...saved, ...effective])];
    const currentId =
      checkpoint?.currentId && effective.has(checkpoint.currentId)
        ? checkpoint.currentId
        : (order[0] ?? null);

    return {
      shuffle: false,
      repeat: 'off',
      volume: 1,
      ...checkpoint,
      queue,
      order,
      currentId,
      collectionIds,
      position:
        currentId && currentId === checkpoint?.currentId
          ? checkpoint.position
          : 0,
      recentIds: valid(checkpoint?.recentIds ?? []),
      ...(checkpoint?.handoff && {
        handoff: {
          ...checkpoint.handoff,
          deferred: checkpoint.handoff.deferred.filter(({ id }) => ids.has(id)),
          missingIds: valid(checkpoint.handoff.missingIds),
        },
      }),
    };
  }

  async save(session: PlaybackSession): Promise<void> {
    // The catalog is authoritative. Playback checkpoints never rewrite library records.
    await this.request('session', 'readwrite', (store) =>
      store.put({ ...session, queue: [] }, 'current'),
    );
  }

  // Add only this tab's delta inside the transaction. Competing tabs cannot
  // overwrite one another with snapshots taken before the last write.
  periodUsage(key: string, delta?: Ledger): Promise<Ledger> {
    return this.transaction(
      ['session'],
      delta ? 'readwrite' : 'readonly',
      (tx) => {
        const store = tx.objectStore('session');
        const id = 'usage-' + key;
        const request = store.get(id) as IDBRequest<Ledger | undefined>;
        let total = emptyLedger;
        request.onsuccess = () => {
          total = request.result ?? emptyLedger;
          if (delta) {
            total = combineUsage(total, delta);
            store.put(total, id);
          }
        };
        return () => total;
      },
    );
  }

  readPreferences(): Promise<Preferences | undefined> {
    return this.request('session', 'readonly', (store) =>
      store.get('preferences'),
    );
  }

  updatePreferences(
    change: (previous: Preferences) => Preferences,
  ): Promise<Preferences> {
    return this.transaction(['session'], 'readwrite', (tx, abort) => {
      const store = tx.objectStore('session');
      const request = store.get('preferences') as IDBRequest<
        Preferences | undefined
      >;
      let next = defaultPreferences;
      request.onsuccess = () => {
        try {
          next = change(request.result ?? defaultPreferences);
          store.put(next, 'preferences');
        } catch (error) {
          abort(error);
        }
      };
      return () => next;
    });
  }

  async saveOnlineTrack(track: Track): Promise<void> {
    await this.request(catalogStore, 'readwrite', (store) => store.add(track));
  }

  deleteTrack(id: string): Promise<Preferences> {
    return this.transaction(
      ['session', catalogStore, 'files', downloadsStore],
      'readwrite',
      (tx) => {
        tx.objectStore(catalogStore).delete(id);
        tx.objectStore('files').delete(id);
        tx.objectStore(downloadsStore).delete(id);
        const session = tx.objectStore('session');
        const request = session.get('preferences') as IDBRequest<
          Preferences | undefined
        >;
        let updated: Preferences;
        request.onsuccess = () => {
          const prefs = request.result ?? defaultPreferences;
          updated = {
            ...prefs,
            favorites: prefs.favorites.filter((key) => key !== id),
            playlists: prefs.playlists.map((list) => ({
              ...list,
              trackIds: list.trackIds.filter((key) => key !== id),
            })),
          };
          session.put(updated, 'preferences');
        };
        // Restore already filters checkpoint IDs against the authoritative catalog.
        return () => updated;
      },
    );
  }

  saveTrackDuration(id: string, durationSeconds: number): Promise<void> {
    return this.transaction([catalogStore], 'readwrite', (tx) => {
      const catalog = tx.objectStore(catalogStore);
      const record = catalog.get(id) as IDBRequest<Track | undefined>;
      record.onsuccess = () => {
        if (record.result) catalog.put({ ...record.result, durationSeconds });
      };
      return () => {};
    });
  }

  readOfflineSettings(): Promise<OfflineSettings | undefined> {
    return this.request('session', 'readonly', (store) =>
      store.get(settingsKey),
    );
  }

  offlineSnapshot(): Promise<{
    catalog: Map<string, Track>;
    savedIds: Set<string>;
    cachedIds: Set<string>;
    estimatedDurations: Map<string, number>;
    bytes: number;
    settings: OfflineSettings;
  }> {
    return this.transaction(
      ['files', downloadsStore, 'session', catalogStore],
      'readonly',
      (tx) => {
        const locals = tx.objectStore('files').getAllKeys();
        const tracks = tx.objectStore(catalogStore).getAll() as IDBRequest<
          Track[]
        >;
        const cached = tx.objectStore(downloadsStore).getAll() as IDBRequest<
          OfflineEntry[]
        >;
        const settings = tx
          .objectStore('session')
          .get(settingsKey) as IDBRequest<OfflineSettings | undefined>;
        return () => {
          const catalog = new Map(
            tracks.result.map((track) => [track.id, track]),
          );
          const entries = cached.result.filter((entry) =>
            authorizedCopy(
              catalog.get(entry.trackId),
              entry,
              window.location.origin,
            ),
          );
          return {
            catalog,
            savedIds: new Set([
              ...locals.result.filter(
                (key): key is string => typeof key === 'string',
              ),
              ...entries.map(({ trackId }) => trackId),
            ]),
            cachedIds: new Set(entries.map(({ trackId }) => trackId)),
            estimatedDurations: new Map(
              entries.map(({ trackId, audio, variant }) => [
                trackId,
                audio.size / (variant.bitrateKbps * 125),
              ]),
            ),
            bytes: entries.reduce((total, { audio }) => total + audio.size, 0),
            settings: settings.result ?? defaultOfflineSettings,
          };
        };
      },
    );
  }

  saveOfflineSettings(settings: OfflineSettings): Promise<void> {
    if (
      !Number.isInteger(settings.limitMiB) ||
      settings.limitMiB < 0 ||
      settings.limitMiB > maxCacheMiB
    ) {
      return Promise.reject(new Error('Enter a valid offline cache limit.'));
    }
    return this.transaction(['session', downloadsStore], 'readwrite', (tx) => {
      const offline = tx.objectStore(downloadsStore);
      const cached = offline.getAll() as IDBRequest<OfflineEntry[]>;
      cached.onsuccess = () =>
        this.trimDownloads(
          offline,
          cached.result,
          settings.limitMiB * mebibyte,
        );
      tx.objectStore('session').put(settings, settingsKey);
      return () => {};
    });
  }

  setOfflinePermission(id: string, allowed: boolean): Promise<Track> {
    return this.transaction(
      [catalogStore, downloadsStore],
      'readwrite',
      (tx, abort) => {
        const catalog = tx.objectStore(catalogStore);
        const request = catalog.get(id) as IDBRequest<Track | undefined>;
        let updated: Track;
        request.onsuccess = () => {
          const track = request.result;
          if (
            !track?.online ||
            track.online.authorization !== 'user-confirmed'
          ) {
            abort(
              new Error(
                'This track does not have an authorized online source.',
              ),
            );
            return;
          }
          updated = {
            ...track,
            online: { ...track.online, offlineAllowed: allowed },
          };
          catalog.put(updated);
          if (!allowed) tx.objectStore(downloadsStore).delete(id);
        };
        return () => updated;
      },
    );
  }

  saveDownload(entry: OfflineEntry, signal: AbortSignal): Promise<void> {
    return this.transaction(
      ['session', catalogStore, downloadsStore],
      'readwrite',
      (tx, abort) => {
        const offline = tx.objectStore(downloadsStore);
        const settings = tx
          .objectStore('session')
          .get(settingsKey) as IDBRequest<OfflineSettings | undefined>;
        const track = tx
          .objectStore(catalogStore)
          .get(entry.trackId) as IDBRequest<Track | undefined>;
        const cached = offline.getAll() as IDBRequest<OfflineEntry[]>;
        cached.onsuccess = () => {
          try {
            signal.throwIfAborted();
            if (!authorizedCopy(track.result, entry, window.location.origin)) {
              throw new Error(
                'Permission for this offline copy is no longer available.',
              );
            }
            const capacity =
              (settings.result ?? defaultOfflineSettings).limitMiB * mebibyte;
            if (
              entry.audio.size <= 0 ||
              entry.audio.size > Math.min(capacity, maxDownloadBytes)
            ) {
              throw new Error('This file exceeds the offline cache limit.');
            }
            // Commit the complete copy and any evictions together. If quota or
            // cancellation aborts this transaction, existing copies survive.
            this.trimDownloads(
              offline,
              cached.result.filter(({ trackId }) => trackId !== entry.trackId),
              capacity - entry.audio.size,
            );
            offline.put(entry);
          } catch (error) {
            abort(error);
          }
        };
        return () => {};
      },
      signal,
    );
  }

  readDownload(id: string): Promise<OfflineEntry | undefined> {
    // Other tabs can revoke consent. Check the catalog in the same transaction
    // as the Blob, even if the best-effort LRU update fails.
    const read = (mode: IDBTransactionMode) =>
      this.transaction([downloadsStore, catalogStore], mode, (tx) => {
        const store = tx.objectStore(downloadsStore);
        const track = tx.objectStore(catalogStore).get(id) as IDBRequest<
          Track | undefined
        >;
        const request = store.get(id) as IDBRequest<OfflineEntry | undefined>;
        let result: OfflineEntry | undefined;
        request.onsuccess = () => {
          if (
            !request.result ||
            !authorizedCopy(
              track.result,
              request.result,
              window.location.origin,
            )
          )
            return;
          result = request.result;
          if (mode === 'readwrite')
            store.put({ ...result, lastUsedAt: Date.now() });
        };
        return () => result;
      });
    return read('readwrite').catch(() => read('readonly'));
  }

  readTrack(id: string): Promise<Track | undefined> {
    return this.request(catalogStore, 'readonly', (store) => store.get(id));
  }

  async removeDownload(id?: string): Promise<void> {
    await this.request(downloadsStore, 'readwrite', (store) =>
      id === undefined ? store.clear() : store.delete(id),
    );
  }

  private trimDownloads(
    store: IDBObjectStore,
    entries: OfflineEntry[],
    remaining: number,
  ): void {
    const valid = entries.filter(
      ({ audio }) => audio instanceof Blob && audio.size > 0,
    );
    for (const entry of entries) {
      if (!(entry.audio instanceof Blob) || entry.audio.size <= 0)
        store.delete(entry.trackId);
    }
    for (const id of selectEvictions(
      valid.map(({ trackId, audio, lastUsedAt }) => ({
        trackId,
        size: audio.size,
        lastUsedAt,
      })),
      remaining,
    )) {
      store.delete(id);
    }
  }

  importFiles(
    entries: readonly LibraryImport[],
  ): Promise<{ tracks: Track[]; duplicates: number }> {
    return this.transaction(
      [catalogStore, 'files'],
      'readwrite',
      (tx, abort) => {
        const catalog = tx.objectStore(catalogStore);
        const files = tx.objectStore('files');
        const index = catalog.index('fingerprint');
        const tracks: Track[] = [];
        let duplicates = 0;

        // Schedule each next lookup inside its predecessor's success handler so the
        // transaction stays active and duplicate records in this batch see earlier puts.
        const saveNext = (offset: number) => {
          const entry = entries[offset];
          if (!entry) return;
          const match = index.get(entry.track.fingerprint) as IDBRequest<
            Track | undefined
          >;
          match.onsuccess = () => {
            const existing = match.result;
            const track = existing ?? entry.track;
            const fileKey = files.getKey(track.id);
            fileKey.onsuccess = () => {
              try {
                if (!existing || fileKey.result === undefined) {
                  catalog.put(track);
                  files.put(entry.file, track.id);
                } else {
                  duplicates += 1;
                }
                tracks.push(track);
                saveNext(offset + 1);
              } catch (error) {
                abort(error);
              }
            };
          };
        };

        saveNext(0);
        return () => ({ tracks, duplicates });
      },
    );
  }

  async readFile(id: string): Promise<Blob | null> {
    const result: unknown = await this.request('files', 'readonly', (store) =>
      store.get(id),
    );
    return result instanceof Blob ? result : null;
  }

  private open(): Promise<IDBDatabase> {
    if (this.closedForReset)
      return Promise.reject(new Error('Storage reset in progress.'));
    this.database ??= this.resolveDatabaseName()
      .then(
        () =>
          new Promise<IDBDatabase>((resolve, reject) => {
            if (this.closedForReset) {
              reject(new Error('Storage reset in progress.'));
              return;
            }
            const request = this.factory.open(this.name, schemaVersion);
            let blocked = false;
            request.onupgradeneeded = ({ oldVersion }) => {
              if (oldVersion === 0) {
                request.result.createObjectStore('files');
                request.result.createObjectStore('session');
              }
              request.result.createObjectStore(downloadsStore, {
                keyPath: 'trackId',
              });
              if (oldVersion > 1) return;
              const catalog = request.result.createObjectStore(catalogStore, {
                keyPath: 'id',
              });
              catalog.createIndex('fingerprint', 'fingerprint', {
                unique: true,
              });

              if (oldVersion === 1) {
                const upgrade = request.transaction;
                if (!upgrade)
                  throw new Error('Missing database upgrade transaction.');
                const files = upgrade.objectStore('files');
                const checkpoint = upgrade
                  .objectStore('session')
                  .get('current') as IDBRequest<PlaybackSession | undefined>;
                checkpoint.onsuccess = () => {
                  const tracks = checkpoint.result?.queue ?? [];
                  const migrateTrack = (index: number) => {
                    const track = tracks[index];
                    if (!track) return;
                    // Only inspect Blob size in the upgrade. Hashing is deferred until
                    // reimport so the transaction never waits on a file read or digest.
                    const file = files.get(track.id);
                    file.onsuccess = () => {
                      const blob: unknown = file.result;
                      catalog.put({
                        ...track,
                        fileName: track.title,
                        addedAt: index,
                        ...(blob instanceof Blob
                          ? { byteLength: blob.size }
                          : {}),
                      });
                      migrateTrack(index + 1);
                    };
                  };
                  migrateTrack(0);
                };
              }
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => {
              blocked = true;
              reject(new Error('Playback storage is blocked by another tab.'));
            };
            request.onsuccess = () => {
              const database = request.result;
              if (blocked) {
                database.close();
                return;
              }
              database.onclose = () => {
                database.close();
                this.database = undefined;
              };
              database.onversionchange = (event) => {
                database.close();
                this.database = undefined;
                if (event.newVersion === null) {
                  this.closedForReset = true;
                  this.onExternalReset?.();
                }
              };
              resolve(database);
            };
          }),
      )
      .catch((error: unknown) => {
        this.database = undefined;
        throw error;
      });
    return this.database;
  }

  private async resolveDatabaseName(): Promise<void> {
    if (!this.appDatabase) return;
    // A rollback can create an empty earlier database. Prefer the current
    // library when both exist and expose both without duplicating audio or
    // silently combining incompatible playlists and permissions.
    if (!this.factory.databases) {
      this.name = legacyDatabaseName;
      return;
    }
    const names = (await this.factory.databases()).map((db) => db.name);
    this.hasAlternateLibrary =
      names.includes(currentDatabaseName) && names.includes(legacyDatabaseName);
    if (this.hasAlternateLibrary) {
      this.name = currentDatabaseName;
      try {
        if (sessionStorage.getItem(libraryChoice) === legacyDatabaseName)
          this.name = legacyDatabaseName;
      } catch {
        /* The current library remains usable with session storage blocked. */
      }
    } else
      this.name = names.includes(legacyDatabaseName)
        ? legacyDatabaseName
        : currentDatabaseName;
  }

  private request<T>(
    name: string,
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    return this.transaction([name], mode, (tx) => {
      const request = action(tx.objectStore(name));
      return () => request.result;
    });
  }

  private async transaction<T>(
    names: string[],
    mode: IDBTransactionMode,
    run: (
      transaction: IDBTransaction,
      abort: (error: unknown) => void,
    ) => () => T,
    signal?: AbortSignal,
  ): Promise<T> {
    const database = await this.open();
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(names, mode);
      const cancel = () => abort(signal?.reason);
      const cleanup = () => signal?.removeEventListener('abort', cancel);
      tx.onabort = () => {
        cleanup();
        reject(tx.error ?? new Error('Playback storage transaction aborted.'));
      };
      const abort = (error: unknown) => {
        try {
          tx.abort();
        } catch (failure) {
          // A late cancel can race a completed commit. Its completion event
          // remains authoritative when IndexedDB can no longer roll it back.
          if (
            failure instanceof DOMException &&
            failure.name === 'InvalidStateError'
          )
            return;
        }
        cleanup();
        reject(error);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const result = run(tx, abort);
        tx.oncomplete = () => {
          cleanup();
          resolve(result());
        };
      } catch (error) {
        abort(error);
      }
    });
  }
}
