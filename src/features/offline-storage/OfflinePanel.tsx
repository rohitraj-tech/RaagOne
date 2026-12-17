import { useEffect, useState } from 'react';
import { Icon } from '../../shared/components/Icon';
import type { IndexedDbPlaybackStore } from './playback-store';
import type { Track } from '../player/model';

export function OfflinePanel({
  store,
  tracks,
}: {
  store: IndexedDbPlaybackStore;
  tracks: readonly Track[];
}) {
  const [result, setResult] = useState<{
    tracks: readonly Track[];
    ready: number | null;
  }>();

  useEffect(() => {
    let obsolete = false;
    let request = 0;
    function refresh() {
      const current = ++request;
      const finish = (ready: number | null) => {
        if (!obsolete && current === request) setResult({ tracks, ready });
      };
      void store.savedFileIds().then(
        (keys) => {
          const saved = new Set(keys);
          finish(tracks.filter(({ id }) => saved.has(id)).length);
        },
        () => finish(null),
      );
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      obsolete = true;
      window.removeEventListener('focus', refresh);
    };
  }, [store, tracks]);

  const ready =
    tracks.length === 0
      ? 0
      : result?.tracks === tracks
        ? result.ready
        : undefined;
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
          : ready === undefined
            ? 'Checking device storage…'
            : ready
              ? 'Saved audio is available without an internet connection.'
              : 'Add local audio to listen offline.'}
      </p>
      <a className="text-link" href="#library">
        Open library <Icon name="arrow" size={16} />
      </a>
    </section>
  );
}
