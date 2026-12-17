# PulseLite interface

The midnight navy and teal interface has a responsive navigation rail, dashboard and a persistent playback bar. Home, Search, Music library, Playlists, Favorites, Now Playing, Queue and Settings share the existing audio controller.

Favorites, playlist membership and the user’s budget are stored in IndexedDB. Playing a playlist or favorites scopes the active order while preserving the full library. A track chosen outside that order returns playback to the library order. The data panel shows zero network audio transfer for local playback. Budget enforcement for remote audio belongs to the remote source phase. Offline readiness counts saved library copies by their IndexedDB keys. Temporary imports are excluded from that count.

The UI uses system fonts, inline interface icons and one locally hosted WebP for the Home and Now Playing artwork. The rest of the app subscribes to targeted playback values so that position updates stay in the player. The service worker includes the artwork in the production precache. The production build emits about 79 kB of gzip-compressed entry JavaScript and 4.5 kB of gzip-compressed CSS.

## Artwork

[Artwork source in the app](../src/assets/tidal-grooves.webp) was generated using the built-in ImageGen tool, then resized to 1,120 pixels wide and encoded to a 67,158-byte WebP.

> A camera-real premium editorial artwork for an original music player dashboard. Wide 3:2 image. One dramatic sculptural spiral resembling concentric vinyl grooves bent into an ocean wave, crafted from dark midnight navy brushed glass with luminous mint-teal edges and soft light beams, detailed tactile surfaces, fine specks, black-blue studio environment, minimal chic music editorial art direction. Main shape occupies the right 65 percent, left side falls naturally into near-black navy negative space. No letters, logos, graphic interface, people, or watermark. High-end object photography.
