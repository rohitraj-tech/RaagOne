import { useSyncExternalStore } from 'react';
import { Icon } from '../../shared/components/Icon';
import type { OfflineCache } from './offline-cache';
import type { Track } from '../player/model';

export function OfflinePanel({
  cache,
  tracks,
}: {
  cache: OfflineCache;
  tracks: readonly Track[];
}) {
  const savedIds = useSyncExternalStore(
    cache.subscribe,
    () => cache.getSnapshot().savedIds,
  );
  const available = useSyncExternalStore(
    cache.subscribe,
    () => cache.getSnapshot().ready,
  );
  const ready =
    available || !tracks.length
      ? tracks.filter(({ id }) => savedIds.has(id)).length
      : null;
  return (
    <section className="utility-card">
      <div className="utility-heading">
        <span className="utility-icon">
          <Icon name="download" size={19} />
        </span>
        <h2>Offline readiness</h2>
      </div>
      <div className="metric">
        <strong>{typeof ready === 'number' ? ready : '—'}</strong>
        <span>/ {tracks.length} tracks saved</span>
      </div>
      {typeof ready === 'number' && (
        <progress
          aria-label="Offline tracks saved"
          max={tracks.length || 1}
          value={ready}
        />
      )}
      <p>
        {ready === null
          ? 'Device storage could not be checked.'
          : ready
            ? 'Saved audio is available without an internet connection.'
            : 'Add local audio or download an authorized online track.'}
      </p>
      <a className="text-link" href="#library">
        Open library <Icon name="arrow" size={16} />
      </a>
    </section>
  );
}
