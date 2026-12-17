import { useState } from 'react';
import type { LocalAudioLibrary } from '../audio-sources/local-audio';
import type { AudioController } from '../player/audio-controller';

export function LocalFiles({
  library,
  controller,
}: {
  library: LocalAudioLibrary;
  controller: AudioController;
}) {
  const [importing, setImporting] = useState(false);

  async function importFiles(files: File[]) {
    if (!files.length) return;
    setImporting(true);
    try {
      const { tracks, temporary } = await library.import(files);
      if (temporary) controller.reportStorageWarning();
      controller.enqueue(tracks);
    } finally {
      setImporting(false);
    }
  }

  return (
    <section aria-labelledby="files-heading">
      <h2 id="files-heading" className="mb-3 text-xl font-semibold">
        Local files
      </h2>
      <label className="grid gap-2">
        Select audio files you own or have permission to use. Copies are stored
        on this device.
        <input
          type="file"
          aria-label="Add audio files"
          accept="audio/*,.flac,.opus,.m4a,.aac,.oga"
          multiple
          disabled={importing}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void importFiles(files);
          }}
        />
      </label>
      {importing && <p role="status">Adding files…</p>}
    </section>
  );
}
