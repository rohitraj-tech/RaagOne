export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}

export interface Preferences {
  favorites: string[];
  playlists: Playlist[];
  budgetMb: number;
}

export const defaultPreferences: Preferences = {
  favorites: [],
  playlists: [],
  budgetMb: 100,
};
