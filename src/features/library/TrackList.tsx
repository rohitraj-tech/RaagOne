import { useState, type ReactNode } from 'react';
import type { Track } from '../player/model';
import { Icon } from '../../shared/components/Icon';

const pageSize = 50;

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
  const [requestedPage, setPage] = useState(0);
  const pages = Math.ceil(tracks.length / pageSize);
  // Removing the last item on a page must leave a reachable, non-empty list.
  const page = Math.max(0, Math.min(requestedPage, pages - 1));
  const offset = page * pageSize;
  return (
    <>
      {pages > 1 && (
        <div className="row-actions" role="group" aria-label="Track pages">
          <button
            type="button"
            className="secondary-button"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            Previous page
          </button>
          <select
            className="track-page"
            aria-label="Track page"
            value={page}
            onChange={(event) => setPage(Number(event.currentTarget.value))}
          >
            {Array.from({ length: pages }, (_, index) => (
              <option key={index} value={index}>
                {index * pageSize + 1}–
                {Math.min((index + 1) * pageSize, tracks.length)} of{' '}
                {tracks.length}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="secondary-button"
            disabled={page === pages - 1}
            onClick={() => setPage(page + 1)}
          >
            Next page
          </button>
        </div>
      )}
      <List className="track-list">
        {tracks.slice(offset, offset + pageSize).map((track, index) => (
          <li
            className="track-row"
            key={track.id}
            aria-posinset={offset + index + 1}
            aria-setsize={tracks.length}
          >
            {ordered && (
              <span className="queue-index" aria-hidden="true">
                {String(offset + index + 1).padStart(2, '0')}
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
            {actions?.(track, offset + index)}
          </li>
        ))}
      </List>
    </>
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
