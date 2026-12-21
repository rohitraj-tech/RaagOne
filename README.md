# RaagOne

RaagOne is a low-data music player for your own files and explicitly authorized audio. This noncommercial demo runs in the browser with React, TypeScript, Vite and IndexedDB. No account or application backend is required.

**Release candidate [v0.1.0-rc.7](CHANGELOG.md)** · [RC7 verification](docs/release-verification-rc7.md) · [Deployment and rollback](docs/release.md) · [Contributing](CONTRIBUTING.md)

![Desktop dashboard playing a synthetic track, with the library, Data Passport and offline readiness](docs/screenshots/home.png)

## Try the player

<img src="docs/screenshots/now-playing.png" width="247" align="right" alt="Now Playing on a phone-width screen with a persistent playback bar">

1. Choose **Add music** to import audio you own. Search by song, artist or album and build a playlist. Playback continues as you move between views.
2. Set a listening budget, desired duration and quality in **Settings**. Data Passport reports estimates and measured download payload separately. The budget cannot guarantee a carrier-level limit.
3. Use **Music library → Add online audio** only for authorized direct HTTPS files whose host permits cross-origin playback. Keep tokens out of URLs. Download only with separate permission.
4. Open **Travel** to check offline readiness and enable Dead-Zone Handoff. It defers unavailable streams and offers recovery after reconnecting.
5. After a successful online visit, use your browser's install option where available. Confirm that your tracks are saved before disconnecting.

Both screenshots use synthetic audio and fictional tags. No music catalog is bundled. Please keep recordings, exported playlists and personal data out of this repository.

Open **Search → Search on YouTube** to find music with a restricted YouTube Data API key or play a pasted YouTube link inside the app. See the [key setup and privacy notice](docs/youtube-search.md).

<br clear="right">

## Security

See [private vulnerability reporting and scanning](SECURITY.md), the [ASVS threat model and findings](docs/threat-model.md) and the [incident response playbook](docs/incident-response.md). Use a dedicated HTTPS origin and a personal browser profile. Reset RaagOne's local library in Settings before handing a device to another user.

## Local development

Use Node.js 24 and npm. From the repository root, install the locked dependencies and launch the development server.

```sh
npm ci --ignore-scripts
npm run dev
```

Open the localhost URL printed by Vite. Development mode omits service worker registration. For a local base path override, copy `.env.example` to `.env.local`. Client environment variables are public. Keep credentials outside the project.

## Verification

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run security:dependencies
npm run security:secrets
npm run build
npm run check:release
npx --no-install playwright install chromium
npm run test:pages
npm run test:e2e
```

The history scan requires [Gitleaks](SECURITY.md) on PATH. The dependency audit requires registry access. The Pages test serves the production `dist/` locally. Functional tests build into `dist-e2e/` under `/RaagOne/` with a loopback exception for synthetic audio fixtures. Keep that test build private.
Set `RAAGONE_TEST_BROWSER_CHANNEL=chrome` in your shell to use an installed Google Chrome instead of Playwright's bundled Chromium.

## Performance testing

The [performance and reliability report](docs/performance-report.md) lists measured results, open risks and reproduction steps. Use `npm run test:perf -- --grep-invert continuous` for the short local benchmarks. Long playback runs are opt-in and use one browser worker.

## GitHub Pages

The target URL is `https://<owner>.github.io/RaagOne/`. Routes use fragments such as `#library` and `#travel`, so a reload requests the same static entry point. Local production builds and previews default to `/RaagOne/`. In Actions, the build derives the base path, manifest and worker scope from `GITHUB_REPOSITORY`. Leave `RAAGONE_BASE_PATH` blank to use these defaults.

Pull requests, main pushes and version tags run CI. Publishing requires approval and a separate manual workflow run on the chosen tag. Only the verified static application in `dist/` goes to Pages. Never use the repository or Pages as an audio CDN. See [release instructions](docs/release.md) and [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## License

RaagOne is offered under the [MIT license](LICENSE). The hosted demo is noncommercial. The license permits commercial reuse of the code and grants no rights to users' recordings. See [third-party notices](THIRD_PARTY_NOTICES.txt).

## Project documentation

[Foundation and module boundaries](docs/foundation.md) · [Playback engine](docs/playback.md) · [Audio delivery](docs/audio-delivery.md) · [Data Passport](docs/data-passport.md) · [Dead-Zone Handoff](docs/dead-zone-handoff.md) · [Installation and offline playback](docs/offline-pwa.md) · [Local library and playlists](docs/library.md) · [Interface and artwork](docs/interface.md) · [Product and architecture design](docs/raagone-design.md)
