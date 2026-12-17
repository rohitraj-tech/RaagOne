export interface Track {
  id: string;
  title: string;
}

export type Repeat = 'off' | 'all' | 'one';
export type PlaybackPhase =
  'idle' | 'loading' | 'paused' | 'buffering' | 'playing' | 'ended' | 'error';

export type PlaybackIssue =
  'missing' | 'network' | 'unsupported' | 'autoplay' | 'unavailable';

export interface PlaybackSession {
  queue: readonly Track[];
  order: readonly string[];
  collectionIds?: readonly string[] | null;
  currentId: string | null;
  position: number;
  volume: number;
  shuffle: boolean;
  repeat: Repeat;
}

export interface PlaybackState extends PlaybackSession {
  phase: PlaybackPhase;
  playRequested: boolean;
  issue: PlaybackIssue | null;
  duration: number | null;
  seekable: boolean;
  storageWarning: boolean;
}

export interface AudioSource {
  url: string;
  release(): void;
}

export interface PlaybackStorage {
  restore(): Promise<PlaybackSession | undefined>;
  save(session: PlaybackSession): Promise<void>;
}
