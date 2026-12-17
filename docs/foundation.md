# Engineering foundation

The foundation includes a responsive shell and a production service worker. Its precache covers built app assets only. Vite development mode uses the development server without installing the service worker.

| Directory                      | Responsibility                                 |
| ------------------------------ | ---------------------------------------------- |
| `src/app`                      | Application composition and shell              |
| `src/features/player`          | Playback and queue coordination                |
| `src/features/library`         | Local track library and metadata               |
| `src/features/search`          | Search over the available library              |
| `src/features/playlists`       | Playlist membership and order                  |
| `src/features/audio-sources`   | Authorized source adapters and validation      |
| `src/features/data-budget`     | Data Passport limits, estimates and accounting |
| `src/features/offline-storage` | IndexedDB and offline audio availability       |
| `src/features/settings`        | User preferences                               |
| `src/shared/components`        | Reusable UI independent of music features      |

The feature directories are reserved for approved implementation phases. Keep domain rules independent of React and browser storage. The shell and service worker share the Vite base path so the manifest, hashed assets and offline navigation resolve under the Pages repository path.

GitHub CI runs the same checks as the local workflow. Physical-device installation and non-Chromium coverage remain release validation tasks.

Local verification passed for lint, formatting, strict type checking, 10 unit tests and 2 Playwright tests. The Playwright tests used installed Chrome with desktop and mobile profiles and confirmed offline reload under the Pages repository path. The dependency lockfile includes a patched `glob` override for Workbox. Remove the override when Workbox resolves a patched version on its own.
