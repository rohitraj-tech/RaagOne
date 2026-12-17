import { useSyncExternalStore } from 'react';
import type { LocalAudioLibrary } from '../features/audio-sources/local-audio';
import { LocalFiles } from '../features/library/LocalFiles';
import type { AudioController } from '../features/player/audio-controller';
import { PlaybackQueue } from '../features/player/PlaybackQueue';
import { PlayerControls } from '../features/player/PlayerControls';

function subscribeToPage(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function readPage() {
  return window.location.hash === '#queue' ? 'queue' : 'files';
}

export function App({
  controller,
  library,
}: {
  controller: AudioController;
  library: LocalAudioLibrary;
}) {
  const page = useSyncExternalStore(subscribeToPage, readPage);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-6 py-10 sm:px-12">
      <header className="border-l-4 border-emerald-300 pl-5">
        <h1 className="text-5xl font-semibold tracking-tight">PulseLite</h1>
      </header>
      <nav aria-label="Application" className="my-8 flex gap-5">
        <a href="#files" aria-current={page === 'files' ? 'page' : undefined}>
          Local files
        </a>
        <a href="#queue" aria-current={page === 'queue' ? 'page' : undefined}>
          Queue
        </a>
      </nav>
      {page === 'queue' ? (
        <PlaybackQueue controller={controller} />
      ) : (
        <LocalFiles controller={controller} library={library} />
      )}
      <PlayerControls controller={controller} />
    </main>
  );
}
