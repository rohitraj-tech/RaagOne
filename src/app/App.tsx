import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { LocalAudioLibrary } from '../features/audio-sources/local-audio';
import { OnlineSourceForm } from '../features/audio-sources/OnlineSourceForm';
import {
  BudgetWarning,
  DataUsagePanel,
} from '../features/data-budget/DataUsagePanel';
import type { DataPassport } from '../features/data-budget/data-passport';
import { defaultMinutes } from '../features/data-budget/budget';
import {
  HandoffStatus,
  TravelPlanner,
} from '../features/dead-zone/TravelPlanner';
import { EmptyTracks, TrackList } from '../features/library/TrackList';
import { OfflinePanel } from '../features/offline-storage/OfflinePanel';
import type { OfflineCache } from '../features/offline-storage/offline-cache';
import {
  DownloadStatus,
  OfflineSettingsPanel,
  OfflineTrackActions,
} from '../features/offline-storage/OfflineControls';
import { PwaControls } from '../features/offline-storage/PwaControls';
import type { IndexedDbPlaybackStore } from '../features/offline-storage/playback-store';
import type { AudioController } from '../features/player/audio-controller';
import { PlayerControls } from '../features/player/PlayerControls';
import type { Track } from '../features/player/model';
import { PlaylistsView } from '../features/playlists/PlaylistsView';
import { LibrarySearch } from '../features/search/LibrarySearch';
import { YouTubeSearch } from '../features/search/YouTubeSearch';
import { SettingsView } from '../features/settings/SettingsView';
import type { Preferences } from '../features/settings/preferences';
import { Icon, type IconName } from '../shared/components/Icon';

const pages = [
  { id: 'home', title: 'Home', icon: 'home' },
  { id: 'search', title: 'Search', icon: 'search' },
  { id: 'library', title: 'Music library', icon: 'library' },
  { id: 'playlists', title: 'Playlists', icon: 'playlist' },
  { id: 'favorites', title: 'Favorites', icon: 'heart' },
  { id: 'now-playing', title: 'Now Playing', icon: 'music' },
  { id: 'queue', title: 'Queue', icon: 'queue' },
  { id: 'travel', title: 'Travel', icon: 'download' },
  { id: 'settings', title: 'Settings', icon: 'settings' },
] as const satisfies readonly { id: string; title: string; icon: IconName }[];

function subscribeToPage(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function readPage() {
  const id = window.location.hash.slice(1);
  return (
    (id === 'files' ? pages[2] : pages.find((page) => page.id === id)) ??
    pages[0]
  );
}

export function App({
  controller,
  library,
  store,
  offline,
  initialPreferences,
  passport,
  resetLocalData,
}: {
  controller: AudioController;
  library: LocalAudioLibrary;
  store: IndexedDbPlaybackStore;
  offline: OfflineCache;
  initialPreferences: Preferences;
  passport: DataPassport;
  resetLocalData: () => Promise<void>;
}) {
  const page = useSyncExternalStore(subscribeToPage, readPage);
  const tracks = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().queue,
  );
  const [preferences, setPreferences] = useState(initialPreferences);
  const budgetSettings = useSyncExternalStore(
    passport.subscribe,
    () => passport.getSnapshot().settings,
  );
  const committedPreferences = useRef(initialPreferences);
  const latestPreferences = useRef(initialPreferences);
  const preferenceEdit = useRef(0);
  const [importing, setImporting] = useState(false);
  const downloading = useSyncExternalStore(offline.subscribe, () =>
    Boolean(offline.getSnapshot().transfer),
  );
  const [importError, setImportError] = useState(false);
  const [importNotice, setImportNotice] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const previousPage = useRef(page);

  useLayoutEffect(() => {
    if (previousPage.current === page) return;
    previousPage.current = page;
    main.current?.focus();
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    document.title = page.id === 'home' ? 'RaagOne' : `${page.title} · RaagOne`;
  }, [page]);

  useEffect(() => {
    async function refresh() {
      const catalog = await offline.refresh();
      // A later queue change schedules its own refresh. Never drop temporary
      // local files, which intentionally have no durable catalog record.
      if (!catalog || controller.getSnapshot().queue !== tracks) return;
      for (const track of tracks) {
        if (!track.online) continue;
        const current = catalog.get(track.id);
        if (!current) controller.forgetTrack(track.id);
        else if (current.online?.offlineAllowed !== track.online.offlineAllowed)
          controller.updateTrack(current);
      }
    }
    void refresh();
    const disconnect = offline.watchLibrary(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      disconnect?.();
      window.removeEventListener('focus', refresh);
    };
  }, [controller, offline, tracks]);

  useEffect(() => {
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel('raagone-preferences');
    async function refreshPreferences() {
      const generation = preferenceEdit.current;
      try {
        const saved = await store.readPreferences();
        if (!saved || generation !== preferenceEdit.current) return;
        latestPreferences.current = committedPreferences.current = saved;
        setPreferences(saved);
        passport.configure(saved);
      } catch {
        controller.reportStorageWarning();
      }
    }
    if (channel) channel.onmessage = refreshPreferences;
    window.addEventListener('focus', refreshPreferences);
    return () => {
      channel?.close();
      window.removeEventListener('focus', refreshPreferences);
    };
  }, [controller, store, passport]);

  function notifyPreferences() {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('raagone-preferences');
    channel.postMessage('changed');
    channel.close();
  }

  async function savePreferences(
    change: (previous: Preferences) => Preferences,
  ): Promise<boolean> {
    const edit = ++preferenceEdit.current;
    latestPreferences.current = change(latestPreferences.current);
    setPreferences(latestPreferences.current);
    try {
      committedPreferences.current = await store.updatePreferences(change);
      passport.configure(committedPreferences.current);
      notifyPreferences();
      if (preferenceEdit.current === edit) {
        latestPreferences.current = committedPreferences.current;
        setPreferences(committedPreferences.current);
      }
      return true;
    } catch {
      if (preferenceEdit.current === edit) {
        latestPreferences.current = committedPreferences.current;
        setPreferences(committedPreferences.current);
      }
      controller.reportStorageWarning();
      return false;
    }
  }

  async function deleteTrack(track: Track) {
    if (
      !window.confirm(
        'Remove “' +
          track.title +
          '” from this library, playlists and offline storage? The original file stays on your device.',
      )
    )
      return;
    try {
      if (offline.getSnapshot().transfer?.id === track.id) offline.cancel();
      const saved = await store.deleteTrack(track.id);
      if (track.online) offline.revoke(track.id);
      library.forget(track.id);
      controller.forgetTrack(track.id);
      committedPreferences.current = latestPreferences.current = saved;
      setPreferences(saved);
      notifyPreferences();
      setImportNotice('Removed from this library.');
    } catch {
      controller.reportStorageWarning();
    }
  }

  async function addOnlineTrack(track: Track) {
    try {
      await store.saveOnlineTrack(track);
    } catch {
      throw new Error('Online audio could not be saved on this device.');
    }
    controller.enqueue([track]);
  }

  async function addMusic(files: File[]) {
    if (!files.length) return;
    setImporting(true);
    setImportError(false);
    setImportNotice('');
    try {
      const {
        tracks: imported,
        temporary,
        duplicates,
        skipped,
      } = await library.import(files, controller.getSnapshot().queue);
      if (temporary) controller.reportStorageWarning();
      controller.enqueue(imported);
      setImportNotice(
        [
          duplicates
            ? `${duplicates} duplicate ${duplicates === 1 ? 'file' : 'files'} skipped.`
            : '',
          skipped
            ? `${skipped} ${skipped === 1 ? 'file' : 'files'} skipped. Check audio format and batch limits (500 files, 1 GiB).`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch {
      setImportError(true);
    } finally {
      setImporting(false);
    }
  }

  const listProps = {
    favorites: preferences.favorites,
    play: (id: string) => controller.select(id),
    toggleFavorite: (id: string) => {
      void savePreferences((previous) => ({
        ...previous,
        favorites: previous.favorites.includes(id)
          ? previous.favorites.filter((favorite) => favorite !== id)
          : [...previous.favorites, id],
      }));
    },
  };
  const favoriteTracks =
    page.id === 'favorites'
      ? tracks.filter(({ id }) => preferences.favorites.includes(id))
      : [];
  const openImport = () => fileInput.current?.click();
  const importButton = (
    <button
      type="button"
      className="accent-button"
      onClick={openImport}
      disabled={importing}
    >
      <Icon name="plus" size={18} />
      {importing ? 'Adding music…' : 'Add music'}
    </button>
  );
  const storagePanels = (
    <aside className="utility-column" aria-label="Listening information">
      <DataUsagePanel
        passport={passport}
        offline={offline}
        controller={controller}
      />
      <OfflinePanel cache={offline} tracks={tracks} />
    </aside>
  );

  return (
    <>
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="sidebar">
        <a href="#home" className="brand" aria-label="RaagOne home">
          <span>
            <Icon name="pulse" size={23} />
          </span>
          RaagOne
        </a>
        <nav className="app-nav" aria-label="Application">
          {pages.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={item.id === page.id ? 'page' : undefined}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.title}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="status-dot" /> Local playback
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <h1>
            {page.id === 'home' ? (
              <>
                <span className="sr-only">RaagOne</span>
                <span aria-hidden="true">Home</span>
              </>
            ) : (
              page.title
            )}
          </h1>
          {importButton}
          <input
            ref={fileInput}
            hidden
            type="file"
            aria-label="Add audio files"
            accept="audio/*,.flac,.opus,.m4a,.aac,.oga"
            multiple
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void addMusic(files);
            }}
          />
        </header>
        <main
          id="main-content"
          ref={main}
          tabIndex={-1}
          className="main-content"
        >
          <PwaControls
            showSettings={page.id === 'settings'}
            busy={downloading || importing}
          />
          <DownloadStatus cache={offline} />
          <HandoffStatus controller={controller} />
          <BudgetWarning
            passport={passport}
            cancel={(kind) =>
              kind === 'stream' ? controller.pause() : offline.cancel()
            }
          />
          {importNotice && (
            <p role="status" className="notice">
              {importNotice}
            </p>
          )}
          {importError && (
            <p role="alert" className="notice">
              The selected files could not be added. Try selecting them again.
            </p>
          )}
          {page.id === 'home' && (
            <div className="dashboard">
              <div className="stack dashboard-main">
                <section className="hero">
                  <div className="hero-content">
                    <span className="hero-label">
                      <Icon name="pulse" size={17} /> YOUR LOCAL MUSIC PLAYER
                    </span>
                    <h2>
                      Your music.
                      <br />
                      Your space.
                    </h2>
                    <p>
                      Play your own audio, save your favorites, and build
                      playlists that stay on this device.
                    </p>
                    <a className="accent-button" href="#library">
                      Open library <Icon name="arrow" size={17} />
                    </a>
                  </div>
                </section>
                <section className="stack">
                  <div className="section-heading">
                    <h2>Music library</h2>
                    <a className="text-link" href="#library">
                      View library <Icon name="arrow" size={15} />
                    </a>
                  </div>
                  {tracks.length ? (
                    <TrackList
                      tracks={tracks.slice(-4).reverse()}
                      {...listProps}
                    />
                  ) : (
                    <div className="empty-tracks">
                      <span className="track-art">
                        <Icon name="music" />
                      </span>
                      <div>
                        <strong>No tracks yet</strong>
                        <p>Add files you own or have permission to play.</p>
                      </div>
                    </div>
                  )}
                </section>
              </div>
              {storagePanels}
            </div>
          )}
          {store.hasAlternateLibrary &&
            (page.id === 'library' || page.id === 'settings') && (
              <section className="content-panel stack">
                <h2>Two libraries on this device</h2>
                <p>
                  You are using the{' '}
                  {store.usingEarlierLibrary ? 'earlier' : 'current'} library.
                  Switching reloads this tab and stops playback. Reset clears
                  both libraries.
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={importing || downloading}
                  onClick={() => {
                    try {
                      store.switchLibrary();
                    } catch {
                      setImportNotice(
                        'Allow session storage to switch libraries.',
                      );
                    }
                  }}
                >
                  Open {store.usingEarlierLibrary ? 'current' : 'earlier'}{' '}
                  library
                </button>
              </section>
            )}
          {page.id === 'search' && (
            <LibrarySearch tracks={tracks} {...listProps}>
              <YouTubeSearch controller={controller} />
            </LibrarySearch>
          )}
          {page.id === 'library' && (
            <section className="content-panel stack">
              <div className="section-heading">
                <h2>Library tracks</h2>
                <span className="muted">
                  {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                </span>
              </div>
              {tracks.length ? (
                <LibraryTracks
                  tracks={tracks}
                  controller={controller}
                  offline={offline}
                  remove={deleteTrack}
                  {...listProps}
                />
              ) : (
                <EmptyTracks message="Use Add music to choose local audio files." />
              )}
              <RecentlyPlayed
                controller={controller}
                tracks={tracks}
                {...listProps}
              />
              <OnlineSourceForm add={addOnlineTrack} />
            </section>
          )}
          {page.id === 'favorites' && (
            <section className="content-panel stack">
              <div className="section-heading">
                <h2>Saved tracks</h2>
                {!!favoriteTracks.length && (
                  <button
                    type="button"
                    className="accent-button"
                    onClick={() =>
                      controller.playCollection(
                        favoriteTracks.map(({ id }) => id),
                      )
                    }
                  >
                    <Icon name="play" size={18} /> Play favorites
                  </button>
                )}
              </div>
              {favoriteTracks.length ? (
                <TrackList tracks={favoriteTracks} {...listProps} />
              ) : (
                <EmptyTracks message="Use the heart beside any track to add it to your favorites." />
              )}
            </section>
          )}
          {page.id === 'playlists' && (
            <PlaylistsView
              playlists={preferences.playlists}
              tracks={tracks}
              change={(update) =>
                savePreferences((previous) => ({
                  ...previous,
                  playlists: update(previous.playlists),
                }))
              }
              play={(ids) => controller.playCollection(ids)}
            />
          )}
          {page.id === 'queue' && (
            <QueueView
              controller={controller}
              offline={offline}
              {...listProps}
            />
          )}
          {page.id === 'now-playing' && <NowPlaying controller={controller} />}
          {page.id === 'travel' && (
            <TravelPlanner
              controller={controller}
              offline={offline}
              minutes={
                preferences.travelMinutes ??
                preferences.listeningMinutes ??
                defaultMinutes
              }
              save={(travelMinutes) =>
                savePreferences((previous) => ({ ...previous, travelMinutes }))
              }
            />
          )}
          {page.id === 'settings' && (
            <div className="dashboard">
              <div className="stack">
                <SettingsView
                  {...budgetSettings}
                  saveQuality={(qualityPreset) =>
                    savePreferences((previous) => ({
                      ...previous,
                      qualityPreset,
                    }))
                  }
                  save={(settings) =>
                    savePreferences((previous) => ({
                      ...previous,
                      ...settings,
                    }))
                  }
                />
                <OfflineSettingsPanel cache={offline} />
                <section className="content-panel stack">
                  <h2>Privacy on this device</h2>
                  <p>
                    Anyone using this browser profile can open your library.
                    Reset removes RaagOne’s stored audio, playlists, history,
                    data usage and settings. Original files, exported JSON and
                    the installed app stay on your device.
                  </p>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void resetLocalData()}
                  >
                    Reset local data
                  </button>
                </section>
              </div>
              {storagePanels}
            </div>
          )}
        </main>
      </div>
      <PlayerControls controller={controller} />
    </>
  );
}

type TrackActions = Pick<
  Parameters<typeof TrackList>[0],
  'favorites' | 'play' | 'toggleFavorite'
>;
type LibraryTrackProps = TrackActions &
  Pick<Parameters<typeof TrackList>[0], 'tracks'> & {
    controller: AudioController;
  };
const emptyIds: readonly string[] = [];

function LibraryTracks({
  controller,
  tracks,
  offline,
  remove,
  ...props
}: LibraryTrackProps & {
  offline: OfflineCache;
  remove: (track: Track) => Promise<void>;
}) {
  const order = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().order,
  );
  const queued = new Set(order);
  const saved = useSyncExternalStore(
    offline.subscribe,
    () => offline.getSnapshot().savedIds,
  );
  return (
    <TrackList
      tracks={tracks}
      offlineIds={saved}
      {...props}
      actions={(track) => (
        <>
          <button
            type="button"
            className="icon-button"
            disabled={queued.has(track.id)}
            aria-label={`Add ${track.title} to queue`}
            onClick={() => controller.addToQueue(track.id)}
          >
            <Icon name="plus" size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={'Remove ' + track.title + ' from library'}
            title="Remove from library"
            onClick={() => void remove(track)}
          >
            ×
          </button>
          <OfflineTrackActions
            track={track}
            cache={offline}
            update={(updated) => controller.updateTrack(updated)}
          />
        </>
      )}
    />
  );
}

function RecentlyPlayed({ controller, tracks, ...props }: LibraryTrackProps) {
  const history = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().recentIds ?? emptyIds,
  );
  if (!history.length) return null;
  const library = new Map(tracks.map((track) => [track.id, track]));
  const recent = history.flatMap((id) => {
    const track = library.get(id);
    return track ? [track] : [];
  });
  return (
    <section className="stack" aria-labelledby="recent-heading">
      <h2 id="recent-heading">Recently played</h2>
      <TrackList tracks={recent} {...props} />
    </section>
  );
}

function QueueView({
  controller,
  offline,
  ...props
}: TrackActions & { controller: AudioController; offline: OfflineCache }) {
  const order = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().order,
  );
  const currentId = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().currentId,
  );
  const tracks = new Map(
    controller.getSnapshot().queue.map((track) => [track.id, track]),
  );
  const orderedTracks = order.flatMap((id) => {
    const track = tracks.get(id);
    return track ? [track] : [];
  });
  const saved = useSyncExternalStore(
    offline.subscribe,
    () => offline.getSnapshot().savedIds,
  );
  const offlineOrder = order.filter((id) => saved.has(id));
  return (
    <section className="content-panel stack">
      <h2>Playback queue</h2>
      {offlineOrder.length > 0 && offlineOrder.length < order.length && (
        <button
          type="button"
          className="secondary-button justify-self-start"
          onClick={() => controller.playCollection(offlineOrder)}
        >
          Play offline-ready tracks
        </button>
      )}
      {orderedTracks.length ? (
        <TrackList
          tracks={orderedTracks}
          ordered
          currentId={currentId}
          actions={(track, index) => (
            <div className="queue-actions">
              <button
                type="button"
                className="icon-button"
                disabled={index === 0}
                aria-label={`Move ${track.title} up`}
                onClick={() => controller.moveInQueue(track.id, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={index === orderedTracks.length - 1}
                aria-label={`Move ${track.title} down`}
                onClick={() => controller.moveInQueue(track.id, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${track.title} from queue`}
                onClick={() => controller.removeFromQueue(track.id)}
              >
                <Icon name="trash" size={17} />
              </button>
            </div>
          )}
          {...props}
        />
      ) : (
        <EmptyTracks message="Add music to build your playback queue." />
      )}
    </section>
  );
}

function NowPlaying({ controller }: { controller: AudioController }) {
  const track = useSyncExternalStore(controller.subscribe, () => {
    const { currentId, queue } = controller.getSnapshot();
    return queue.find(({ id }) => id === currentId);
  });
  return (
    <section className="now-playing">
      <div className="now-art" aria-hidden="true">
        <Icon name="pulse" size={56} />
      </div>
      <div className="stack">
        <h2>{track?.title ?? 'No track selected'}</h2>
        {track && <p>{track.online ? 'Online audio' : 'Local audio'}</p>}
        <a className="text-link" href="#queue">
          Open playback queue <Icon name="arrow" size={18} />
        </a>
      </div>
    </section>
  );
}
