import { useState } from 'react';
import { Icon } from '../../shared/components/Icon';
import type { Track } from '../player/model';
import type { Playlist } from '../settings/preferences';

export function PlaylistsView({
  playlists,
  tracks,
  change,
  play,
}: {
  playlists: Playlist[];
  tracks: readonly Track[];
  change: (playlists: Playlist[]) => void;
  play: (ids: string[]) => void;
}) {
  const [activeId, setActiveId] = useState<string>();
  const [name, setName] = useState('');
  const active = playlists.find(({ id }) => id === activeId);

  return (
    <div className="content-panel stack">
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const title = name.trim();
          if (!title) return;
          const id = crypto.randomUUID();
          change([...playlists, { id, name: title, trackIds: [] }]);
          setActiveId(id);
          setName('');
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
                className="icon-button"
                aria-label={`Delete playlist ${active.name}`}
                onClick={() => {
                  change(playlists.filter(({ id }) => id !== active.id));
                  setActiveId(undefined);
                }}
              >
                <Icon name="trash" size={18} />
              </button>
            </div>
          </div>
          {tracks.length ? (
            <fieldset className="stack playlist-tracks">
              <legend>Tracks in playlist</legend>
              {tracks.map((track) => (
                <label key={track.id}>
                  <input
                    type="checkbox"
                    checked={active.trackIds.includes(track.id)}
                    onChange={(event) => {
                      const trackIds = event.currentTarget.checked
                        ? [...active.trackIds, track.id]
                        : active.trackIds.filter((id) => id !== track.id);
                      change(
                        playlists.map((item) =>
                          item.id === active.id ? { ...item, trackIds } : item,
                        ),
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
