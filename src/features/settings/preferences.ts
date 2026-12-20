import type { BudgetPeriod } from '../data-budget/budget';
import type { QualityPreset } from '../audio-sources/online-source';

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}

export interface Preferences {
  favorites: string[];
  playlists: Playlist[];
  budgetMb: number;
  budgetPeriod?: BudgetPeriod;
  warningPercent?: number;
  qualityPreset?: QualityPreset;
  listeningMinutes?: number;
  allowQualityAdjustment?: boolean;
  travelMinutes?: number;
}

export const defaultPreferences: Preferences = {
  favorites: [],
  playlists: [],
  budgetMb: 100,
};
