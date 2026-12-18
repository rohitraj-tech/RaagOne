import type { PlaybackSession, PlaybackStorage, Track } from '../player/model';
import { defaultPreferences, type Preferences } from '../settings/preferences';

const schemaVersion = 2;
const catalogStore = 'tracks';

export interface LibraryImport {
  track: Track & { fingerprint: string };
  file: File;
}

export class IndexedDbPlaybackStore implements PlaybackStorage {
  private database: Promise<IDBDatabase> | undefined;

  constructor(
    private readonly factory: IDBFactory,
    private readonly name = 'pulselite-playback',
  ) {}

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
    };
  }

  async save(session: PlaybackSession): Promise<void> {
    // The catalog is authoritative. Playback checkpoints never rewrite library records.
    await this.request('session', 'readwrite', (store) =>
      store.put({ ...session, queue: [] }, 'current'),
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

  async savedFileIds(): Promise<string[]> {
    const keys = await this.request('files', 'readonly', (store) =>
      store.getAllKeys(),
    );
    return keys.filter((key): key is string => typeof key === 'string');
  }

  async saveOnlineTrack(track: Track): Promise<void> {
    await this.request(catalogStore, 'readwrite', (store) => store.add(track));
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
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.factory.open(this.name, schemaVersion);
      let blocked = false;
      request.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion === 0) {
          request.result.createObjectStore('files');
          request.result.createObjectStore('session');
        }
        const catalog = request.result.createObjectStore(catalogStore, {
          keyPath: 'id',
        });
        catalog.createIndex('fingerprint', 'fingerprint', { unique: true });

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
                  ...(blob instanceof Blob ? { byteLength: blob.size } : {}),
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
        database.onversionchange = database.onclose = () => {
          database.close();
          this.database = undefined;
        };
        resolve(database);
      };
    }).catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
    return this.database;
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
  ): Promise<T> {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(names, mode);
      tx.onabort = () =>
        reject(tx.error ?? new Error('Playback storage transaction aborted.'));
      const abort = (error: unknown) => {
        reject(error);
        tx.abort();
      };
      try {
        const result = run(tx, abort);
        tx.oncomplete = () => resolve(result());
      } catch (error) {
        abort(error);
      }
    });
  }
}
