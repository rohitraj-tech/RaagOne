import type { IndexedDbPlaybackStore } from '../offline-storage/playback-store';
import type { AudioSource, Track } from '../player/model';

export class LocalAudioLibrary {
  private readonly temporaryFiles = new Map<string, File>();

  constructor(private readonly store: IndexedDbPlaybackStore) {}

  async import(
    files: readonly File[],
  ): Promise<{ tracks: Track[]; temporary: boolean }> {
    const entries = files.map((file) => ({
      track: { id: crypto.randomUUID(), title: file.name },
      file,
    }));

    let temporary = false;
    try {
      await this.store.saveFiles(entries);
    } catch {
      // Keep the user-selected files playable in this tab when the disk copy fails.
      temporary = true;
      for (const { track, file } of entries) {
        this.temporaryFiles.set(track.id, file);
      }
    }

    return { tracks: entries.map(({ track }) => track), temporary };
  }

  async resolve(track: Track): Promise<AudioSource | null> {
    const file =
      this.temporaryFiles.get(track.id) ??
      (await this.store.readFile(track.id));
    if (!file) return null;

    const url = URL.createObjectURL(file);
    return { url, release: () => URL.revokeObjectURL(url) };
  }
}
