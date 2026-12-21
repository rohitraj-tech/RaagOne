# Changelog

Release tags use `vMAJOR.MINOR.PATCH`. Candidates add `-rc.N`. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

No changes recorded.

## 0.1.0-rc.8 — 2026-12-21

- Search for embeddable YouTube music by song or artist with a website-restricted YouTube Data API key.
- Play a search result or pasted YouTube link in the visible YouTube player. Pasted links require no key.

## 0.1.0-rc.7 — 2026-12-21

- Use an authorized copy saved during a playback metadata check, including when the host fails.
- Resume the current track from its saved copy after an interruption in Dead-Zone Handoff. If the copy is missing or fails, continue to the next offline option.
- Check offline permission, source identity, network policy and cache settings before each download metadata attempt.

## 0.1.0-rc.6 — 2026-12-21

- Stop an unapproved download if its remaining payload no longer fits the budget. Retain the measured partial usage and discard the partial file.
- Recheck the cellular preference, network hints and cache limit after budget approval.
- Prefer an authorized copy saved during a metadata request. Reassess the streaming allowance before playback and validate any newly selected lower bitrate.

## 0.1.0-rc.5 — 2026-12-20

- Prefer an authorized copy saved while the playback budget prompt was open.
- Read current budget and quality settings from the library before streaming, including in tabs that missed a notification.
- Recheck the catalog, cached copy and budget before a playback retry. Retain the pending seek position and cancel obsolete attempts.
- Allow slow, progressing transfers more time to supply metadata without restarting the request.

## 0.1.0-rc.4 — 2026-12-20

- Recheck the catalog before remote playback so a deleted item cannot start from an outdated queue or a pending budget warning.
- Prefer newly saved copies across tabs and retire a loaded copy when its offline permission is revoked.
- Coordinate daily and monthly downloads within each library. Waiting requests can be cancelled and must pass a fresh budget check.

## 0.1.0-rc.3 — 2026-12-20

- Restored access to both library names and made confirmed reset cover both. Excluded RC1 and RC2 as recovery targets.
- Added per-track deletion, cross-tab download ownership, permission rechecks and explicit review when a host omits the preflight size.
- Added optional daily and monthly budgets shared across tabs in the same library and a configurable warning percentage. The default remains per tab.

## 0.1.0-rc.2 — 2026-12-18

- Renamed the application, package, configuration, documentation and screenshots to RaagOne.
- Kept existing browser libraries in place, restored earlier session budgets and retained compatibility with earlier playlist exports.
- Updated release verification for the renamed candidate. The earlier candidate tag remains unchanged.

## 0.1.0-rc.1 — 2026-12-18

First release candidate for the noncommercial Pages demo. Publication requires approval.

- Added persistent playback, queue controls, local audio import, search, playlists, favorites and playlist metadata transfer.
- Added authorized progressive playback, Data Passport, offline downloads with explicit consent and Dead-Zone Handoff.
- Added an installable offline shell, worker update checks, a local data reset and cache integrity checks.
- Limited track lists to 50 rows per page and reduced overlapping range requests during active slow downloads. See the [performance report](docs/performance-report.md).
- Added tagged release checks, a manual Pages deployment gate, static file verification, licensing and rollback instructions.

Known limitations include browser-dependent codec support, possible site storage eviction, slow startup on constrained links and no per-user isolation within a shared browser profile. Physical-device validation remains open.
