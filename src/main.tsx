import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { LocalAudioLibrary } from './features/audio-sources/local-audio';
import {
  networkHints,
  prepareOnlineAudio,
  validateOnlineSource,
} from './features/audio-sources/online-source';
import { DataPassport } from './features/data-budget/data-passport';
import { IndexedDbPlaybackStore } from './features/offline-storage/playback-store';
import { OfflineCache } from './features/offline-storage/offline-cache';
import { AudioController } from './features/player/audio-controller';
import type { Track } from './features/player/model';
import { SourceLoadError } from './features/player/model';
import { connectMediaSession } from './features/player/media-session';
import { defaultPreferences } from './features/settings/preferences';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('PulseLite could not find its app root.');

const storage = new IndexedDbPlaybackStore(window.indexedDB);
const library = new LocalAudioLibrary(storage);
const audio = new Audio();
function currentSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}
const canPlay = (type: string) => audio.canPlayType(type);
const passport = new DataPassport(
  defaultPreferences,
  canPlay,
  currentSessionStorage(),
);
const offline = new OfflineCache(storage, canPlay, passport);
const resolveOffline = (track: Track, signal: AbortSignal) =>
  track.online
    ? offline.resolve(track, signal)
    : library.resolve(track, signal);
const controller = new AudioController(audio, {
  storage,
  resolveOffline,
  isOnline: () => navigator.onLine,
  onDuration: (id, seconds) => {
    void storage
      .saveTrackDuration(id, seconds)
      .catch(() => controller.reportStorageWarning());
  },
  onListening: passport.recordListening,
  resolveSource: async (track, signal) => {
    if (!track.online) return library.resolve(track, signal);
    const local = await offline.resolve(track, signal);
    if (local) return local;
    const appOrigin = window.location.origin;
    const source = validateOnlineSource(
      track.online.variants,
      track.online.authorization === 'user-confirmed',
      appOrigin,
    );
    const compatible = source.variants.filter(({ type }) =>
      Boolean(canPlay(type)),
    );
    const connection = networkHints(navigator);
    const preferred = passport.choosePreferred(compatible, connection);
    if (!preferred) throw new SourceLoadError('unsupported');
    const { variant, override } = await passport.chooseStream(
      track.title,
      preferred,
      compatible,
      signal,
    );
    signal.throwIfAborted();
    passport.markNetwork();
    const playable = await prepareOnlineAudio(
      { ...source, variants: [variant] },
      {
        preset: 'auto',
        connection,
        canPlay,
        signal,
        appOrigin,
      },
    );
    return { ...playable, budgetOverride: override };
  },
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
    if (document.visibilityState === 'hidden') {
      controller.flush();
      passport.flush();
    }
  },
  { signal: lifecycle.signal },
);
window.addEventListener('pagehide', controller.flush, {
  signal: lifecycle.signal,
});
window.addEventListener('pagehide', passport.flush, {
  signal: lifecycle.signal,
});

const preferences = storage.readPreferences().catch(() => {
  controller.reportStorageWarning();
  return undefined;
});

void Promise.all([controller.restore(), preferences]).then(
  ([, savedPreferences]) => {
    if (lifecycle.signal.aborted) return;
    passport.configure(savedPreferences ?? defaultPreferences);
    root.render(
      <StrictMode>
        <App
          controller={controller}
          library={library}
          store={storage}
          offline={offline}
          initialPreferences={savedPreferences ?? defaultPreferences}
          passport={passport}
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
