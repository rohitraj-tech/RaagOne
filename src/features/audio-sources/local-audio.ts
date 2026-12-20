import type {
  IndexedDbPlaybackStore,
  LibraryImport,
} from '../offline-storage/playback-store';
import type { AudioSource, Track } from '../player/model';
import { cleanText, readAudioMetadata } from './audio-metadata';
import { fingerprint } from './fingerprint';
import { hasAudioHeader, maxImportBytes, maxImportFiles } from './local-format';
import { wavDuration } from './wav-duration';

export class LocalAudioLibrary {
  private readonly temporaryFiles = new Map<string, File>();

  constructor(private readonly store: IndexedDbPlaybackStore) {}

  async import(files: readonly File[], currentTracks: readonly Track[]) {
    const entries: LibraryImport[] = [];
    const legacy = currentTracks.filter((track) => !track.fingerprint);
    const known = new Map(
      currentTracks.flatMap((track) =>
        track.fingerprint ? [[track.fingerprint, track] as const] : [],
      ),
    );
    const seen = new Set<string>();
    let duplicates = 0;
    let skipped = Math.max(0, files.length - maxImportFiles);
    let remaining = maxImportBytes;

    for (const file of files.slice(0, maxImportFiles)) {
      if (file.size > remaining || !(await hasAudioHeader(file))) {
        skipped += 1;
        continue;
      }
      remaining -= file.size;
      const identity = await fingerprint(file);
      if (seen.has(identity)) {
        duplicates += 1;
        continue;
      }
      seen.add(identity);
      const fileName = cleanText(file.name) || 'Local audio';
      let match = known.get(identity);
      if (!match) {
        const candidates = legacy.filter(
          (track) =>
            track.byteLength === file.size ||
            (track.byteLength === undefined &&
              (track.fileName ?? track.title) === fileName),
        );
        for (const candidate of candidates) {
          const previous = await this.store
            .readFile(candidate.id)
            .catch(() => null);
          if (
            previous?.size === file.size &&
            (await fingerprint(previous)) === identity
          ) {
            match = candidate;
            break;
          }
        }
      }

      const { title, ...tags } = await readAudioMetadata(file);
      const durationSeconds = await wavDuration(file);
      const track = {
        id: match?.id ?? crypto.randomUUID(),
        title: title ?? match?.title ?? fileName,
        ...tags,
        fileName,
        byteLength: file.size,
        ...(durationSeconds === undefined ? {} : { durationSeconds }),
        fingerprint: identity,
        addedAt: match?.addedAt ?? Date.now() + entries.length,
      };
      entries.push({ track, file });
    }

    if (!entries.length)
      return { tracks: [], temporary: false, duplicates, skipped };
    try {
      const saved = await this.store.importFiles(entries);
      for (const track of saved.tracks) this.temporaryFiles.delete(track.id);
      return {
        ...saved,
        duplicates: duplicates + saved.duplicates,
        skipped,
        temporary: false,
      };
    } catch {
      // A failed transaction commits neither file bytes nor catalog metadata.
      for (const { track, file } of entries)
        this.temporaryFiles.set(track.id, file);
      return {
        tracks: entries.map(({ track }) => track),
        temporary: true,
        duplicates,
        skipped,
      };
    }
  }

  forget(id: string) {
    this.temporaryFiles.delete(id);
  }

  async resolve(
    track: Track,
    signal?: AbortSignal,
  ): Promise<AudioSource | null> {
    signal?.throwIfAborted();
    const file =
      this.temporaryFiles.get(track.id) ??
      (await this.store.readFile(track.id));
    if (!file) return null;
    signal?.throwIfAborted();
    // Keep even legacy files with an untrusted MIME type inert as Blob URLs.
    const type = file.type.startsWith('audio/')
      ? file.type
      : 'application/octet-stream';
    const url = URL.createObjectURL(file.slice(0, file.size, type));
    return { url, release: () => URL.revokeObjectURL(url) };
  }
}
