import { useSyncExternalStore } from 'react';
import type { AudioController } from './audio-controller';

export function PlaybackQueue({ controller }: { controller: AudioController }) {
  const { queue, currentId, order } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const tracks = new Map(queue.map((track) => [track.id, track]));

  return (
    <section aria-labelledby="queue-heading">
      <h2 id="queue-heading" className="mb-3 text-xl font-semibold">
        Playback queue
      </h2>
      {queue.length === 0 ? (
        <p>Add local audio files to build a queue.</p>
      ) : (
        <ol className="grid gap-2">
          {order.map((id) => {
            const track = tracks.get(id);
            return (
              track && (
                <li key={id}>
                  <button
                    type="button"
                    className="w-full text-left break-words"
                    aria-current={id === currentId ? 'true' : undefined}
                    onClick={() => controller.select(id)}
                  >
                    {track.title}
                  </button>
                </li>
              )
            );
          })}
        </ol>
      )}
    </section>
  );
}
