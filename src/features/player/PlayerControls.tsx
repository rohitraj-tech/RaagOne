import { useSyncExternalStore } from 'react';
import type { AudioController } from './audio-controller';
import type { PlaybackIssue, Repeat } from './model';

const descriptions: Record<PlaybackIssue, string> = {
  missing: 'Audio file missing. Add the original file again to play it.',
  network: 'The audio connection failed. Try playback again.',
  unsupported: 'This audio could not be decoded. Try a supported format.',
  autoplay: 'Your browser blocked playback. Press Play to try again.',
  unavailable:
    'This audio could not be opened. Try again or choose another file.',
};

const statuses = {
  idle: '',
  loading: 'Loading',
  paused: 'Paused',
  buffering: 'Buffering',
  playing: 'Playing',
  ended: 'Queue finished',
  error: 'Playback failed',
};

function formatTime(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function PlayerControls({
  controller,
}: {
  controller: AudioController;
}) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const track = state.queue.find(({ id }) => id === state.currentId);
  const orderIndex =
    state.currentId === null ? -1 : state.order.indexOf(state.currentId);
  const canWrap = orderIndex >= 0 && state.repeat === 'all';

  return (
    <section
      aria-label="Playback controls"
      className="mt-8 grid gap-4 rounded-2xl border border-emerald-900 bg-emerald-950 p-5"
    >
      <div>
        <h2 className="text-lg font-semibold break-words">
          {track?.title ?? 'No track selected'}
        </h2>
        <p role="status" className="mt-1 text-sm text-emerald-100">
          {state.issue ? descriptions[state.issue] : statuses[state.phase]}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!canWrap && orderIndex <= 0}
          onClick={() => controller.previous()}
        >
          Previous
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={() =>
            state.playRequested ? controller.pause() : controller.play()
          }
        >
          {state.playRequested ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          disabled={
            !canWrap && (orderIndex < 0 || orderIndex >= state.order.length - 1)
          }
          onClick={() => controller.next()}
        >
          Next
        </button>
        <button
          type="button"
          aria-pressed={state.shuffle}
          onClick={() => controller.setShuffle(!state.shuffle)}
        >
          Shuffle
        </button>
        <label className="flex items-center gap-2">
          Repeat
          <select
            value={state.repeat}
            onChange={(event) =>
              controller.setRepeat(event.currentTarget.value as Repeat)
            }
          >
            <option value="off">Off</option>
            <option value="all">All tracks</option>
            <option value="one">Current track</option>
          </select>
        </label>
      </div>
      <label className="grid gap-1">
        <span>
          Position{' '}
          <span className="ml-2 text-sm text-emerald-100">
            {formatTime(state.position)} /{' '}
            {state.duration === null ? '–' : formatTime(state.duration)}
          </span>
        </span>
        <input
          type="range"
          aria-label="Playback position"
          min={0}
          max={state.duration ?? 0}
          step={0.1}
          value={Math.min(state.position, state.duration ?? 0)}
          disabled={!state.seekable || state.duration === null}
          onChange={(event) =>
            controller.seek(event.currentTarget.valueAsNumber)
          }
        />
      </label>
      <label className="flex flex-wrap items-center gap-3">
        Volume
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={state.volume}
          onChange={(event) =>
            controller.setVolume(event.currentTarget.valueAsNumber)
          }
        />
      </label>
      {state.storageWarning && (
        <p role="alert">
          Playback storage is unavailable or full. Some files or settings may
          only be available in this tab.
        </p>
      )}
    </section>
  );
}
