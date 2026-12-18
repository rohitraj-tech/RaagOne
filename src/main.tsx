import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { LocalAudioLibrary } from './features/audio-sources/local-audio';
import {
  networkHints,
  prepareOnlineAudio,
  type QualityPreset,
} from './features/audio-sources/online-source';
import { IndexedDbPlaybackStore } from './features/offline-storage/playback-store';
import { OfflineCache } from './features/offline-storage/offline-cache';
import { AudioController } from './features/player/audio-controller';
import { connectMediaSession } from './features/player/media-session';
import { defaultPreferences } from './features/settings/preferences';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('PulseLite could not find its app root.');

const storage = new IndexedDbPlaybackStore(window.indexedDB);
const library = new LocalAudioLibrary(storage);
const audio = new Audio();
const offline = new OfflineCache(storage, (type) => audio.canPlayType(type));
let qualityPreset: QualityPreset = 'auto';
const controller = new AudioController(audio, {
  storage,
  resolveSource: async (track, signal) =>
    track.online
      ? ((await offline.resolve(track, signal)) ??
        prepareOnlineAudio(track.online, {
          preset: qualityPreset,
          connection: networkHints(navigator),
          canPlay: (type) => audio.canPlayType(type),
          signal,
          appOrigin: window.location.origin,
        }))
      : library.resolve(track, signal),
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
    qualityPreset = savedPreferences?.qualityPreset ?? 'auto';
    root.render(
      <StrictMode>
        <App
          controller={controller}
          library={library}
          store={storage}
          offline={offline}
          initialPreferences={savedPreferences ?? defaultPreferences}
          setQualityPreset={(preset) => {
            qualityPreset = preset;
          }}
        />
      </StrictMode>,
    );
  },
);

import.meta.hot?.dispose(() => {
  lifecycle.abort();
  offline.cancel();
  disconnectMediaSession();
  controller.dispose();
  root.unmount();
});
