import type { OnlineSource } from '../audio-sources/online-source';

export interface Track {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  fileName?: string;
  byteLength?: number;
  fingerprint?: string;
  addedAt?: number;
  online?: OnlineSource;
}

export type Repeat = 'off' | 'all' | 'one';
export type PlaybackPhase =
  'idle' | 'loading' | 'paused' | 'buffering' | 'playing' | 'ended' | 'error';

export type PlaybackIssue =
  | 'missing'
  | 'remote-missing'
  | 'network'
  | 'unsupported'
  | 'autoplay'
  | 'data-budget'
  | 'unavailable';

export interface PlaybackSession {
  queue: readonly Track[];
  order: readonly string[];
  collectionIds?: readonly string[] | null;
  recentIds?: readonly string[];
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
  bitrateKbps: number | null;
}

export interface AudioSource {
  url: string;
  bitrateKbps?: number;
  budgetOverride?: boolean;
  byteLength?: number;
  release(): void;
}

export class SourceLoadError extends Error {
  constructor(readonly issue: PlaybackIssue) {
    super(issue);
  }
}

export interface PlaybackStorage {
  restore(): Promise<PlaybackSession | undefined>;
  save(session: PlaybackSession): Promise<void>;
}
