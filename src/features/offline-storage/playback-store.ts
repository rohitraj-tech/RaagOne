import type { PlaybackSession, PlaybackStorage, Track } from '../player/model';
import type { Preferences } from '../settings/preferences';

export class IndexedDbPlaybackStore implements PlaybackStorage {
  private database: Promise<IDBDatabase> | undefined;

  constructor(
    private readonly factory: IDBFactory,
    private readonly name = 'pulselite-playback',
  ) {}

  async restore(): Promise<PlaybackSession | undefined> {
    const result: unknown = await this.transact(
      'session',
      'readonly',
      (store) => store.get('current'),
    );
    return result as PlaybackSession | undefined;
  }

  async save(session: PlaybackSession): Promise<void> {
    await this.transact('session', 'readwrite', (store) =>
      store.put(session, 'current'),
    );
  }

  async readPreferences(): Promise<Preferences | undefined> {
    return (await this.transact('session', 'readonly', (store) =>
      store.get('preferences'),
    )) as Preferences | undefined;
  }

  async savePreferences(preferences: Preferences): Promise<void> {
    await this.transact('session', 'readwrite', (store) =>
      store.put(preferences, 'preferences'),
    );
  }

  async savedFileIds(): Promise<string[]> {
    const keys = (await this.transact('files', 'readonly', (store) =>
      store.getAllKeys(),
    )) as IDBValidKey[];
    return keys.filter((key): key is string => typeof key === 'string');
  }

  async saveFiles(
    files: readonly { track: Track; file: File }[],
  ): Promise<void> {
    await this.transact('files', 'readwrite', (store) => {
      for (const { track, file } of files) {
        store.put(file, track.id);
      }
    });
  }

  async readFile(id: string): Promise<Blob | null> {
    const result: unknown = await this.transact('files', 'readonly', (store) =>
      store.get(id),
    );
    return result instanceof Blob ? result : null;
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.factory.open(this.name, 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore('files');
        request.result.createObjectStore('session');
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

  private async transact(
    name: string,
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest | void,
  ): Promise<unknown> {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(name, mode);
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new Error('Playback storage transaction aborted.'),
        );
      let request: IDBRequest | void;
      try {
        request = action(transaction.objectStore(name));
      } catch (error) {
        transaction.abort();
        reject(error);
      }
      transaction.oncomplete = () => resolve(request?.result);
    });
  }
}
