import { useState, type ReactNode } from 'react';
import { Icon } from '../../shared/components/Icon';
import { EmptyTracks, TrackList } from '../library/TrackList';
import type { Track } from '../player/model';
import { searchTracks } from '../library/search-tracks';

export function LibrarySearch({
  tracks,
  favorites,
  play,
  toggleFavorite,
  children,
}: {
  tracks: readonly Track[];
  favorites: readonly string[];
  play: (id: string) => void;
  toggleFavorite: (id: string) => void;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const matching = searchTracks(tracks, query);

  return (
    <div className="content-panel stack">
      <label className="stack">
        Search your music
        <span className="search-box">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search songs, artists, or albums"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </span>
      </label>
      {children}
      <p className="muted" role="status">
        {matching.length} {matching.length === 1 ? 'track' : 'tracks'}
      </p>
      {matching.length ? (
        <TrackList
          key={term}
          tracks={matching}
          favorites={favorites}
          play={play}
          toggleFavorite={toggleFavorite}
        />
      ) : (
        <EmptyTracks
          message={
            term
              ? 'No tracks match your search.'
              : 'Add local audio to search your library.'
          }
        />
      )}
    </div>
  );
}
