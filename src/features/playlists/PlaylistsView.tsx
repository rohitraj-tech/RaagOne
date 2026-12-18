import { useState } from 'react';
import { Icon } from '../../shared/components/Icon';
import type { Track } from '../player/model';
import type { Playlist } from '../settings/preferences';
import {
  exportPlaylist,
  importPlaylist,
  maxPlaylistBytes,
} from './playlist-transfer';

export function PlaylistsView({
  playlists,
  tracks,
  change,
  play,
}: {
  playlists: Playlist[];
  tracks: readonly Track[];
  change: (update: (previous: Playlist[]) => Playlist[]) => Promise<boolean>;
  play: (ids: string[]) => void;
}) {
  const [activeId, setActiveId] = useState<string>();
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const active = playlists.find(({ id }) => id === activeId);

  async function create(
    title: string,
    trackIds: string[] = [],
  ): Promise<boolean> {
    const id = crypto.randomUUID();
    const saved = await change((previous) => [
      ...previous,
      { id, name: title, trackIds },
    ]);
    if (saved) setActiveId(id);
    return saved;
  }

  async function importFile(file: File) {
    setImporting(true);
    setNotice('');
    setError('');
    try {
      if (file.size > maxPlaylistBytes)
        throw new Error('Playlist file is too large.');
      const imported = importPlaylist(await file.text(), tracks);
      if (await create(imported.name, imported.trackIds)) {
        const missing = imported.unmatched
          ? ` ${imported.unmatched} had no unique match in this library.`
          : '';
        const count = imported.trackIds.length;
        setNotice(
          `Imported ${count} ${count === 1 ? 'track' : 'tracks'}.${missing}`,
        );
      }
    } catch {
      setError(
        'Could not import this file. Choose a valid PulseLite playlist JSON export.',
      );
    } finally {
      setImporting(false);
    }
  }

  function download(playlist: Playlist) {
    setError('');
    try {
      const body = exportPlaylist(playlist, tracks);
      const blob = new Blob([body], { type: 'application/json' });
      if (blob.size > maxPlaylistBytes)
        throw new Error('Playlist file is too large.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pulselite-playlist.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('This playlist is too large to export as one file.');
    }
  }

  return (
    <div className="content-panel stack">
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const title = name.trim();
          if (title)
            void create(title).then((saved) => {
              if (saved) setName('');
            });
        }}
      >
        <label>
          Playlist name
          <input
            required
            maxLength={64}
            value={name}
            placeholder="Name a new playlist"
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <button type="submit" className="accent-button">
          <Icon name="plus" size={18} /> Create playlist
        </button>
      </form>
      <label>
        Import playlist metadata
        <input
          className="ml-2 max-w-full"
          type="file"
          accept=".json,application/json"
          disabled={importing}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importFile(file);
          }}
        />
      </label>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!!playlists.length && (
        <ul className="playlist-selector" aria-label="Saved playlists">
          {playlists.map((playlist) => (
            <li key={playlist.id}>
              <button
                type="button"
                className="secondary-button"
                aria-pressed={activeId === playlist.id}
                onClick={() => setActiveId(playlist.id)}
              >
                <Icon name="playlist" size={17} />
                {playlist.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {active && (
        <section className="stack">
          <div className="section-heading">
            <h2>{active.name}</h2>
            <div className="row-actions">
              <button
                type="button"
                className="accent-button"
                disabled={
                  !tracks.some(({ id }) => active.trackIds.includes(id))
                }
                onClick={() => play(active.trackIds)}
              >
                <Icon name="play" size={17} /> Play playlist
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => download(active)}
              >
                <Icon name="download" size={17} /> Export metadata
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Delete playlist ${active.name}`}
                onClick={() =>
                  void change((previous) =>
                    previous.filter(({ id }) => id !== active.id),
                  )
                }
              >
                <Icon name="trash" size={18} />
              </button>
            </div>
          </div>
          <p>
            Exports include names, tags and file fingerprints. Titles may
            contain filenames. Review the JSON before sharing it.
          </p>
          <form
            key={active.id + active.name}
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const newName = String(
                new FormData(event.currentTarget).get('title') ?? '',
              ).trim();
              if (newName && newName !== active.name) {
                void change((previous) =>
                  previous.map((item) =>
                    item.id === active.id ? { ...item, name: newName } : item,
                  ),
                );
              }
            }}
          >
            <label>
              New playlist name
              <input
                name="title"
                required
                maxLength={64}
                defaultValue={active.name}
              />
            </label>
            <button type="submit" className="secondary-button">
              Rename playlist
            </button>
          </form>
          {tracks.length ? (
            <fieldset className="stack playlist-tracks">
              <legend>Tracks in playlist</legend>
              {tracks.map((track) => (
                <label key={track.id}>
                  <input
                    type="checkbox"
                    checked={active.trackIds.includes(track.id)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      void change((previous) =>
                        previous.map((item) => {
                          if (item.id !== active.id) return item;
                          const trackIds = checked
                            ? [...new Set([...item.trackIds, track.id])]
                            : item.trackIds.filter((id) => id !== track.id);
                          return { ...item, trackIds };
                        }),
                      );
                    }}
                  />
                  {track.title}
                </label>
              ))}
            </fieldset>
          ) : (
            <p>Add local audio to put tracks in this playlist.</p>
          )}
        </section>
      )}
      {!playlists.length && (
        <p>Create a playlist to group tracks from your library.</p>
      )}
    </div>
  );
}
