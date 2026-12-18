import { useSyncExternalStore } from 'react';
import type { Track } from '../player/model';
import type { OfflineCache } from './offline-cache';
import { maxCacheMiB, mebibyte } from './offline-model';

export function OfflineTrackActions({
  track,
  cache,
  update,
}: {
  track: Track;
  cache: OfflineCache;
  update: (track: Track) => void;
}) {
  const { cachedIds, transfer, ready } = useSyncExternalStore(
    cache.subscribe,
    cache.getSnapshot,
  );
  if (!track.online) return null;
  const allowed = track.online.offlineAllowed === true;

  return (
    <div className="row-actions offline-track-actions">
      {allowed &&
        (cachedIds.has(track.id) ? (
          <button
            type="button"
            className="secondary-button"
            aria-label={`Remove offline copy of ${track.title}`}
            onClick={() => void cache.remove(track.id)}
          >
            Remove copy
          </button>
        ) : (
          <button
            type="button"
            className="secondary-button"
            aria-label={`Download ${track.title}`}
            disabled={Boolean(transfer) || !ready}
            onClick={() => void cache.start(track)}
          >
            Download
          </button>
        ))}
      <label className="online-consent">
        <input
          type="checkbox"
          checked={allowed}
          disabled={!ready}
          aria-label={`Permission to save ${track.title} offline`}
          onChange={(event) => {
            void cache
              .setPermission(track.id, event.currentTarget.checked)
              .then((next) => {
                if (next) update(next);
              });
          }}
        />
        Offline permission
      </label>
    </div>
  );
}

export function DownloadStatus({ cache }: { cache: OfflineCache }) {
  const { transfer, notice, error } = useSyncExternalStore(
    cache.subscribe,
    cache.getSnapshot,
  );
  if (!transfer && !notice) return null;
  return (
    <section aria-label="Offline downloads" className="notice stack">
      {transfer && (
        <div className="row-actions">
          <span>{transfer.title}</span>
          <progress
            aria-label={`Downloading ${transfer.title}`}
            {...(transfer.total > 0
              ? { value: transfer.received, max: transfer.total }
              : {})}
          />
          <button
            className="secondary-button"
            type="button"
            onClick={cache.cancel}
          >
            Cancel download
          </button>
        </div>
      )}
      {notice && <p role={error ? 'alert' : 'status'}>{notice}</p>}
    </section>
  );
}

export function OfflineSettingsPanel({ cache }: { cache: OfflineCache }) {
  const { settings, cachedIds, bytes, ready } = useSyncExternalStore(
    cache.subscribe,
    cache.getSnapshot,
  );
  return (
    <section className="content-panel stack">
      <h2>Offline audio cache</h2>
      <p>
        {(bytes / mebibyte).toLocaleString(undefined, {
          maximumFractionDigits: 2,
        })}{' '}
        MiB in {cachedIds.size} downloaded tracks. Imported local files use
        separate storage.
      </p>
      <form
        className="online-form stack"
        key={`${settings.limitMiB}-${settings.allowMetered}`}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void cache.applySettings({
            limitMiB: Number(data.get('limit')),
            allowMetered: data.has('metered'),
          });
        }}
      >
        <label>
          Cache size limit (MiB)
          <input
            name="limit"
            type="number"
            min={0}
            max={maxCacheMiB}
            step={1}
            required
            defaultValue={settings.limitMiB}
          />
        </label>
        <label className="online-consent">
          <input
            type="checkbox"
            name="metered"
            defaultChecked={settings.allowMetered}
          />
          Allow downloads over cellular or data-saving connections
        </label>
        <div className="row-actions">
          <button type="submit" className="accent-button" disabled={!ready}>
            Save cache settings
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!cachedIds.size}
            onClick={() => void cache.remove()}
          >
            Clear downloaded audio
          </button>
        </div>
      </form>
      <p>
        PulseLite removes the least recently used downloads when it needs space.
        Each download is limited to 32 MiB.
      </p>
    </section>
  );
}
