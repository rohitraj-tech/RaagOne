import { useState, useSyncExternalStore } from 'react';
import { OfflineTrackActions } from '../offline-storage/OfflineControls';
import type { OfflineCache } from '../offline-storage/offline-cache';
import type { AudioController } from '../player/audio-controller';
import { summarizeReadiness } from './handoff';

function subscribeNetwork(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

const isOnline = () => navigator.onLine;

export function HandoffStatus({ controller }: { controller: AudioController }) {
  const handoff = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().handoff,
  );
  const playing = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().playRequested,
  );
  const online = useSyncExternalStore(subscribeNetwork, isOnline);
  if (!handoff.offlineOnly && !handoff.deferred.length) return null;

  const count = handoff.deferred.length;
  return (
    <section className="content-panel stack mb-4" aria-label="Handoff status">
      <p role="status">
        {handoff.offlineOnly ? 'Handoff is using offline audio only. ' : ''}
        {count > 0
          ? `${count} online ${count === 1 ? 'track deferred' : 'tracks deferred'}.`
          : 'Some files could not be played.'}
        {!online && count > 0 && ' Reconnect to restore them.'}
      </p>
      <div className="row-actions">
        {online && count > 0 && (
          <button
            type="button"
            className="accent-button"
            onClick={() => controller.recoverDeferred()}
          >
            {playing
              ? 'Restore deferred tracks to queue'
              : 'Resume deferred tracks'}
          </button>
        )}
        <a href="#travel" className="text-link">
          Open travel plan
        </a>
      </div>
    </section>
  );
}

export function TravelPlanner({
  controller,
  offline,
  minutes,
  save,
}: {
  controller: AudioController;
  offline: OfflineCache;
  minutes: number;
  save: (minutes: number) => Promise<boolean>;
}) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const storage = useSyncExternalStore(offline.subscribe, offline.getSnapshot);
  const [saved, setSaved] = useState(false);
  const tracks = new Map(state.queue.map((track) => [track.id, track]));
  const currentIndex =
    state.currentId === null ? -1 : state.order.indexOf(state.currentId);
  const upcoming = state.order
    .slice(Math.max(0, currentIndex))
    .flatMap((id) => {
      const track = tracks.get(id);
      return track ? [track] : [];
    });
  const missingIds = new Set(state.handoff.missingIds);
  const readyIds = new Set(
    [...storage.savedIds].filter((id) => !missingIds.has(id)),
  );
  const readiness = summarizeReadiness(
    upcoming,
    minutes,
    readyIds,
    storage.estimatedDurations,
    state.currentId,
    state.position,
  );
  const unavailable = upcoming.filter(({ id }) => !readyIds.has(id));
  const queued = new Set(state.order);
  const alternatives = state.queue.filter(
    ({ id }) => readyIds.has(id) && !queued.has(id),
  );
  const hasOffline =
    storage.ready && upcoming.some(({ id }) => readyIds.has(id));

  return (
    <div className="stack">
      <section className="content-panel stack">
        <h2>Prepare for unreliable internet</h2>
        <form
          className="inline-form"
          onChange={() => setSaved(false)}
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(
              new FormData(event.currentTarget).get('minutes'),
            );
            if (Number.isInteger(value) && value >= 1 && value <= 1440)
              void save(value).then(setSaved);
          }}
        >
          <label>
            Target offline listening (minutes)
            <input
              name="minutes"
              required
              type="number"
              min={1}
              max={1440}
              step={1}
              defaultValue={minutes}
            />
          </label>
          <button type="submit" className="accent-button">
            Save travel target
          </button>
        </form>
        {saved && <p role="status">Travel target saved.</p>}
        <div className="stack">
          <strong>
            Offline readiness:{' '}
            {storage.ready ? `${readiness.percentage}%` : 'unknown'}
          </strong>
          {storage.ready && (
            <progress
              aria-label="Travel offline readiness"
              max={100}
              value={readiness.percentage}
            />
          )}
          {!storage.ready ? (
            <p>Saved audio could not be verified.</p>
          ) : upcoming.length ? (
            <>
              <p>
                {(readiness.seconds / 60).toLocaleString(undefined, {
                  maximumFractionDigits: 1,
                })}{' '}
                of {minutes} minutes ready from the current position.
                {readiness.estimated &&
                  ' Download duration estimates are included.'}
              </p>
              {!!readiness.unknown && (
                <p>
                  {readiness.unknown} saved{' '}
                  {readiness.unknown === 1 ? 'track has' : 'tracks have'}{' '}
                  unknown duration and do not count toward the percentage.
                </p>
              )}
              {!hasOffline && (
                <p>
                  No offline music is ready in this queue. Add local audio or
                  save an authorized copy before you travel.
                </p>
              )}
            </>
          ) : (
            <p>
              Your queue is empty. Add tracks from the library to prepare a
              session.
            </p>
          )}
        </div>
        <button
          type="button"
          className="secondary-button justify-self-start"
          aria-pressed={state.handoff.enabled}
          onClick={() => controller.setHandoff(!state.handoff.enabled)}
        >
          {state.handoff.enabled ? 'Turn off handoff' : 'Enable handoff'}
        </button>
        <p>
          Handoff keeps the current track playing while it can. If playback
          fails, it tries the remaining offline tracks in queue order.
        </p>
      </section>
      {storage.ready && unavailable.length > 0 && (
        <section className="content-panel stack">
          <h2>Unavailable offline</h2>
          <ul className="stack">
            {unavailable.map((track) => (
              <li key={track.id} className="stack">
                <strong>{track.title}</strong>
                <p>
                  {track.online
                    ? 'An authorized download is needed for offline playback.'
                    : 'This local file could not be verified on the device.'}
                </p>
                {track.online && (
                  <OfflineTrackActions
                    track={track}
                    cache={offline}
                    update={(updated) => controller.updateTrack(updated)}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {storage.ready && alternatives.length > 0 && (
        <section className="content-panel stack">
          <h2>Offline alternatives</h2>
          <ul className="stack">
            {alternatives.map((track) => (
              <li key={track.id} className="row-actions">
                <span>{track.title}</span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => controller.addToQueue(track.id)}
                >
                  Queue {track.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state.handoff.deferred.length > 0 && (
        <section className="content-panel stack">
          <h2>Deferred online tracks</h2>
          <ol className="list-decimal pl-5">
            {state.handoff.deferred.map(({ id }) => (
              <li key={id}>{tracks.get(id)?.title}</li>
            ))}
          </ol>
          <p>Use the recovery action when your connection is back.</p>
        </section>
      )}
    </div>
  );
}
