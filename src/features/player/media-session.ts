import type { AudioController } from './audio-controller';

export function connectMediaSession(
  controller: AudioController,
  session: MediaSession | undefined,
): () => void {
  if (!session) return () => {};

  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => controller.play()],
    ['pause', () => controller.pause()],
    ['previoustrack', () => controller.previous()],
    ['nexttrack', () => controller.next()],
    [
      'seekto',
      ({ seekTime }) => {
        if (seekTime !== undefined) controller.seek(seekTime);
      },
    ],
    [
      'seekbackward',
      ({ seekOffset }) =>
        controller.seek(controller.getSnapshot().position - (seekOffset ?? 10)),
    ],
    [
      'seekforward',
      ({ seekOffset }) =>
        controller.seek(controller.getSnapshot().position + (seekOffset ?? 10)),
    ],
  ];
  const registered = handlers.flatMap(([action, handler]) => {
    try {
      session.setActionHandler(action, handler);
      return [action];
    } catch {
      // Individual Media Session actions vary by browser.
      return [];
    }
  });

  let activeId: string | null | undefined;
  const sync = () => {
    const { currentId, queue, phase, duration, position } =
      controller.getSnapshot();
    if (currentId !== activeId && typeof MediaMetadata !== 'undefined') {
      const track = queue.find(({ id }) => id === currentId);
      session.metadata = track
        ? new MediaMetadata({ title: track.title })
        : null;
      activeId = currentId;
    }
    const playbackState =
      phase === 'playing' || phase === 'buffering'
        ? 'playing'
        : currentId
          ? 'paused'
          : 'none';
    if (session.playbackState !== playbackState)
      session.playbackState = playbackState;
    if (typeof session.setPositionState === 'function') {
      if (duration !== null && duration > 0) {
        session.setPositionState({
          duration,
          position: Math.max(0, Math.min(position, duration)),
          playbackRate: 1,
        });
      } else {
        session.setPositionState();
      }
    }
  };
  sync();
  const unsubscribe = controller.subscribe(sync);

  return () => {
    unsubscribe();
    for (const action of registered) session.setActionHandler(action, null);
    if (typeof session.setPositionState === 'function')
      session.setPositionState();
    session.metadata = null;
    session.playbackState = 'none';
  };
}
