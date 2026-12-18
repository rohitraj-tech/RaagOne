import type { ReactNode } from 'react';
import type { Track } from '../player/model';
import { Icon } from '../../shared/components/Icon';

export function TrackList({
  tracks,
  favorites,
  play,
  toggleFavorite,
  currentId,
  ordered = false,
  actions,
  offlineIds,
}: {
  tracks: readonly Track[];
  favorites: readonly string[];
  play: (id: string) => void;
  toggleFavorite: (id: string) => void;
  currentId?: string | null;
  ordered?: boolean;
  actions?: (track: Track, index: number) => ReactNode;
  offlineIds?: ReadonlySet<string>;
}) {
  const List = ordered ? 'ol' : 'ul';
  const liked = new Set(favorites);
  return (
    <List className="track-list">
      {tracks.map((track, index) => (
        <li className="track-row" key={track.id}>
          {ordered && (
            <span className="queue-index" aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
          )}
          <button
            className="track-button"
            type="button"
            aria-label={track.title}
            aria-current={track.id === currentId ? 'true' : undefined}
            onClick={() => play(track.id)}
          >
            <span className="track-art">
              <Icon
                name={track.id === currentId ? 'pulse' : 'music'}
                size={19}
              />
            </span>
            <span className="track-description">
              <span>{track.title}</span>
              <small>
                {[track.artist, track.album].filter(Boolean).join(' · ') ||
                  (track.online ? 'Online audio' : 'Local audio')}
              </small>
              {offlineIds?.has(track.id) && <small>Available offline</small>}
            </span>
          </button>
          <button
            className="icon-button favorite-button"
            type="button"
            aria-label={`Favorite ${track.title}`}
            aria-pressed={liked.has(track.id)}
            onClick={() => toggleFavorite(track.id)}
          >
            <Icon name="heart" size={19} />
          </button>
          {actions?.(track, index)}
        </li>
      ))}
    </List>
  );
}

export function EmptyTracks({ message }: { message: string }) {
  return (
    <div className="empty-tracks">
      <span className="track-art">
        <Icon name="music" />
      </span>
      <p>{message}</p>
    </div>
  );
}
