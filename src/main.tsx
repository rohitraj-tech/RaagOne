import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { LocalAudioLibrary } from './features/audio-sources/local-audio';
import { IndexedDbPlaybackStore } from './features/offline-storage/playback-store';
import { AudioController } from './features/player/audio-controller';
import { connectMediaSession } from './features/player/media-session';
import { defaultPreferences } from './features/settings/preferences';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('PulseLite could not find its app root.');

const storage = new IndexedDbPlaybackStore(window.indexedDB);
const library = new LocalAudioLibrary(storage);
const controller = new AudioController(new Audio(), {
  storage,
  resolveSource: (track) => library.resolve(track),
});
const lifecycle = new AbortController();
const disconnectMediaSession = connectMediaSession(
  controller,
  navigator.mediaSession,
);
const root = createRoot(container);

document.addEventListener(
  'visibilitychange',
  () => {
    if (document.visibilityState === 'hidden') controller.flush();
  },
  { signal: lifecycle.signal },
);
window.addEventListener('pagehide', controller.flush, {
  signal: lifecycle.signal,
});

const preferences = storage.readPreferences().catch(() => {
  controller.reportStorageWarning();
  return undefined;
});

void Promise.all([controller.restore(), preferences]).then(
  ([, savedPreferences]) => {
    if (lifecycle.signal.aborted) return;
    root.render(
      <StrictMode>
        <App
          controller={controller}
          library={library}
          store={storage}
          initialPreferences={savedPreferences ?? defaultPreferences}
        />
      </StrictMode>,
    );
  },
);

import.meta.hot?.dispose(() => {
  lifecycle.abort();
  disconnectMediaSession();
  controller.dispose();
  root.unmount();
});
