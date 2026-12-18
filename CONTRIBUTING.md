# Contributing to PulseLite

1. Follow [AGENTS.md](AGENTS.md) and the [setup instructions](README.md#local-development). Start from current main and keep each change focused.
2. Describe the user-visible outcome, acceptance criteria and affected contracts. Discuss major architecture or storage changes first.
3. Use strict TypeScript and existing modules. Keep playback independent of navigation. Explain important behavior, migration and error handling decisions. Document new dependencies and update the lockfile and relevant notices.
4. Add focused unit tests and browser regressions. Use generated fixtures like [the WAV helper](tests/e2e/audio-fixture.ts). Exercise offline and update paths for changes that touch storage, workers or routing.
5. Run the [verification commands](README.md#verification). Include actual results, skipped checks, risks and rollback steps in the pull request. Update the changelog under Unreleased. Use synthetic data for screenshots.

## Privacy and audio rights

Keep recordings, credentials, personal metadata, browser profiles, exported playlists, reports and Playwright traces out of Git. Review staged paths and diffs before committing. A scan can miss private data. Never bypass DRM, extract restricted streams, copy protected assets or mirror music through Pages.

Report vulnerabilities through [SECURITY.md](SECURITY.md). Keep reports private. Contributions must be yours or authorized for distribution under the project license, with third-party notices preserved.

## Release changes

Do not push or deploy without explicit maintainer approval. Versioning, environment protection, tag selection and recovery are documented in the [release runbook](docs/release.md). CI runs on pull requests without deployment privileges.
