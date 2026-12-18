# PulseLite

PulseLite is a lightweight, privacy-focused music player for local files and explicitly authorized online audio. It includes a persistent player, search, playlists, favorites and offline access to saved local files.

## Security

See [private vulnerability reporting and scanning](SECURITY.md), the [ASVS threat model and findings](docs/threat-model.md) and the [incident response playbook](docs/incident-response.md). Use a dedicated HTTPS origin and a personal browser profile. Reset PulseLite's local library in Settings before handing a device to another user.

## Local development

Use Node.js 24 and npm.

```sh
npm ci --ignore-scripts
npm run dev
```

For a local configuration override, copy `.env.example` to `.env.local`. Keep secrets out of client-side environment variables and Git.

## Verification

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright builds into `dist-e2e/` under `/PulseLite/` with a loopback exception for synthetic audio fixtures and checks the offline shell in desktop and mobile Chromium profiles. Only `dist/` is intended for release.
Set `PULSELITE_TEST_BROWSER_CHANNEL=chrome` in your shell to use an installed Google Chrome instead of Playwright's bundled Chromium.

## Performance testing

The [performance and reliability report](docs/performance-report.md) lists measured results, open risks and reproduction steps. Use `npm run test:perf -- --grep-invert continuous` for the short local benchmarks. Long playback runs are opt-in and use one browser worker.

## GitHub Pages

GitHub Actions uses `GITHUB_REPOSITORY` to build a project site at `/<repository-name>/` or a user or organization site at `/`. For a custom domain or local build, set `PULSELITE_BASE_PATH` explicitly. Publish the contents of `dist/` after deployment approval. The CI workflow runs verification and has read-only repository permissions.

[Foundation and module boundaries](docs/foundation.md) · [Playback engine](docs/playback.md) · [Audio delivery](docs/audio-delivery.md) · [Data Passport](docs/data-passport.md) · [Dead-Zone Handoff](docs/dead-zone-handoff.md) · [Installation and offline playback](docs/offline-pwa.md) · [Local library and playlists](docs/library.md) · [Interface and artwork](docs/interface.md) · [Product and architecture design](docs/pulselite-design.md)
