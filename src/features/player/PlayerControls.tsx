import { useSyncExternalStore } from 'react';
import { Icon } from '../../shared/components/Icon';
import type { AudioController } from './audio-controller';
import type { PlaybackIssue, Repeat } from './model';

const descriptions: Record<PlaybackIssue, string> = {
  'handoff-empty': 'No offline tracks remain in this queue.',
  missing: 'Audio file missing. Add the original file again to play it.',
  'remote-missing': 'The online audio file is no longer available.',
  'data-budget':
    'Estimated budget is nearly used. Press Play to review your options.',
  network: 'The audio connection failed. Try playback again.',
  unsupported: 'This audio could not be decoded. Try a supported format.',
  autoplay: 'Your browser blocked playback. Press Play to try again.',
  unavailable:
    'This audio could not be opened. Try again or choose another file.',
};

const statuses = {
  idle: 'Add local audio to start listening',
  loading: 'Loading',
  paused: 'Paused',
  buffering: 'Buffering',
  playing: 'Playing',
  ended: 'Queue finished',
  error: 'Playback failed',
};
const nextRepeat: Record<Repeat, Repeat> = {
  off: 'all',
  all: 'one',
  one: 'off',
};
const repeatLabel: Record<Repeat, string> = {
  off: 'off',
  all: 'all tracks',
  one: 'current track',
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
  const playLabel = state.playRequested ? 'Pause' : 'Play';
  const repeat = `Repeat: ${repeatLabel[state.repeat]}`;

  return (
    <footer className="player">
      <section aria-label="Playback controls" className="player-inner">
        <div className="player-track">
          <a
            className="track-art player-art"
            href="#now-playing"
            aria-label="Open Now Playing"
          >
            <Icon name="music" size={20} />
          </a>
          <div className="player-detail">
            <h2 title={track?.title}>{track?.title ?? 'No track selected'}</h2>
            <p role="status">
              {state.issue ? descriptions[state.issue] : statuses[state.phase]}
            </p>
            {state.bitrateKbps !== null && (
              <span className="muted">{state.bitrateKbps} kbps</span>
            )}
          </div>
        </div>
        <div className="player-center">
          <div className="transport">
            <button
              className="icon-button"
              title="Shuffle"
              aria-label="Shuffle"
              type="button"
              aria-pressed={state.shuffle}
              onClick={() => controller.setShuffle(!state.shuffle)}
            >
              <Icon name="shuffle" size={18} />
            </button>
            <button
              className="icon-button"
              title="Previous"
              aria-label="Previous"
              type="button"
              disabled={!canWrap && orderIndex <= 0}
              onClick={() => controller.previous()}
            >
              <Icon name="previous" size={20} />
            </button>
            <button
              className="play-button"
              title={playLabel}
              aria-label={playLabel}
              type="button"
              disabled={!track}
              onClick={() =>
                state.playRequested ? controller.pause() : controller.play()
              }
            >
              <Icon name={state.playRequested ? 'pause' : 'play'} size={23} />
            </button>
            <button
              className="icon-button"
              title="Next"
              aria-label="Next"
              type="button"
              disabled={
                !canWrap &&
                (orderIndex < 0 || orderIndex >= state.order.length - 1)
              }
              onClick={() => controller.next()}
            >
              <Icon name="next" size={20} />
            </button>
            <button
              className="icon-button repeat-button"
              title={repeat}
              aria-label={repeat}
              type="button"
              aria-pressed={state.repeat !== 'off'}
              onClick={() => controller.setRepeat(nextRepeat[state.repeat])}
            >
              <Icon name="repeat" size={18} />
              {state.repeat === 'one' && <span aria-hidden="true">1</span>}
            </button>
          </div>
          <div className="timeline">
            <span>{formatTime(state.position)}</span>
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
            <span>
              {state.duration === null ? '–:––' : formatTime(state.duration)}
            </span>
          </div>
        </div>
        <div className="player-actions">
          <label className="volume" title="Volume">
            <Icon name="volume" size={19} />
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.01}
              value={state.volume}
              onChange={(event) =>
                controller.setVolume(event.currentTarget.valueAsNumber)
              }
            />
          </label>
          <a
            className="icon-button"
            href="#queue"
            title="Open playback queue"
            aria-label="Open playback queue"
          >
            <Icon name="queue" size={19} />
          </a>
        </div>
        {state.storageWarning && (
          <p role="alert" className="player-warning">
            Storage is unavailable or full. Some files or settings may only be
            available in this tab.
          </p>
        )}
      </section>
    </footer>
  );
}
