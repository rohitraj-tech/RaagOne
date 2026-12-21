import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { LocalAudioLibrary } from './features/audio-sources/local-audio';
import {
  type AudioVariant,
  networkHints,
  prepareOnlineAudio,
  validateOnlineSource,
} from './features/audio-sources/online-source';
import { DataPassport } from './features/data-budget/data-passport';
import { IndexedDbPlaybackStore } from './features/offline-storage/playback-store';
import { OfflineCache } from './features/offline-storage/offline-cache';
import { matchingVariant } from './features/offline-storage/offline-model';
import { AudioController } from './features/player/audio-controller';
import type { Track } from './features/player/model';
import { SourceLoadError } from './features/player/model';
import { connectMediaSession } from './features/player/media-session';
import { defaultPreferences } from './features/settings/preferences';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('RaagOne could not find its app root.');

const storage = new IndexedDbPlaybackStore(window.indexedDB, undefined, () => {
  stopForReset('RaagOne data is being reset in another tab. Close this tab.');
});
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
const budgetChannel =
  typeof BroadcastChannel === 'undefined'
    ? null
    : new BroadcastChannel('raagone-budget');
const passport = new DataPassport(
  defaultPreferences,
  canPlay,
  currentSessionStorage(),
  (key, delta) => storage.periodUsage(key, delta),
  () => budgetChannel?.postMessage('usage'),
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
    // A background tab can miss both preference and catalog notifications.
    // Never make a new spending decision from its old queue or form state.
    const [current, saved] = await Promise.all([
      storage.readTrack(track.id),
      storage.readPreferences(),
    ]);
    signal.throwIfAborted();
    if (current?.id !== track.id || !current.online)
      throw new SourceLoadError('remote-missing');
    passport.configure(saved ?? defaultPreferences);
    const appOrigin = window.location.origin;
    const source = validateOnlineSource(
      current.online.variants,
      current.online.authorization === 'user-confirmed',
      appOrigin,
    );
    const compatible = source.variants.filter(({ type }) =>
      Boolean(canPlay(type)),
    );
    const connection = networkHints(navigator);
    const preferred = passport.choosePreferred(compatible, connection);
    if (!preferred) throw new SourceLoadError('unsupported');
    let selection = await passport.chooseStream(
      track.title,
      preferred,
      compatible,
      signal,
    );
    // Revalidate the selected variant at each network boundary.
    async function verifySelection(variant: AudioVariant) {
      const latest = await storage.readTrack(track.id);
      signal.throwIfAborted();
      if (
        latest?.id !== track.id ||
        latest.online?.authorization !== 'user-confirmed' ||
        !latest.online.variants.some((item) => matchingVariant(item, variant))
      )
        throw new SourceLoadError('remote-missing');
    }
    // A changed budget can only lower the bitrate. Each new URL needs
    // its own HEAD, but approving the same URL must not repeat the request.
    for (let attempt = 0; attempt < compatible.length; attempt++) {
      signal.throwIfAborted();
      const { variant } = selection;
      const newlySaved = await offline.resolve(track, signal);
      if (newlySaved) return newlySaved;
      const playable = await prepareOnlineAudio(
        { ...source, variants: [variant] },
        {
          preset: 'auto',
          connection,
          canPlay,
          signal,
          appOrigin,
          // A download can finish while the host is unavailable. Check before
          // retrying a HEAD, reporting its failure or opening a media body.
          resolveSaved: () => offline.resolve(track, signal),
          beforeRequest: async () => {
            await verifySelection(variant);
            passport.markNetwork();
          },
        },
      );
      if (playable.bitrateKbps === undefined) return playable;
      if (!selection.override) {
        const latest = await storage.readPreferences();
        signal.throwIfAborted();
        passport.configure(latest ?? defaultPreferences);
        selection = await passport.chooseStream(
          track.title,
          variant,
          compatible,
          signal,
        );
        if (selection.variant !== variant) continue;
        if (selection.override) {
          const approvedCopy = await offline.resolve(track, signal);
          if (approvedCopy) return approvedCopy;
        }
      }
      await verifySelection(variant);
      return { ...playable, budgetOverride: selection.override };
    }
    throw new SourceLoadError('data-budget');
  },
});
const lifecycle = new AbortController();
const rolloverTimer = window.setInterval(passport.checkPeriod, 15000);
function refreshBudget() {
  passport.checkPeriod();
  void passport.refreshUsage();
}
budgetChannel?.addEventListener('message', refreshBudget);
window.addEventListener('focus', refreshBudget, { signal: lifecycle.signal });
lifecycle.signal.addEventListener('abort', () => {
  clearInterval(rolloverTimer);
  budgetChannel?.close();
});
const disconnectMediaSession = connectMediaSession(
  controller,
  navigator.mediaSession,
);
const root = createRoot(container);

function stopForReset(message: string) {
  lifecycle.abort();
  offline.cancel();
  disconnectMediaSession();
  controller.dispose();
  root.render(<p role="status">{message}</p>);
  passport.clearSession();
}

async function resetLocalData() {
  if (
    !window.confirm(
      'Permanently delete RaagOne library copies, downloads, playlists, listening history and settings from this browser? This stops playback in open RaagOne tabs.',
    )
  )
    return;
  try {
    stopForReset('Resetting RaagOne data…');
    await storage.deleteLocalData(() => {
      root.render(
        <p role="status">Close other RaagOne tabs to finish the reset.</p>,
      );
    });
    window.location.reload();
  } catch {
    root.render(
      <p role="alert">
        Reset could not finish. Close RaagOne tabs and clear this site’s data in
        browser settings. That may also affect other apps on this origin.
      </p>,
    );
  }
}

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
          resetLocalData={resetLocalData}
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
