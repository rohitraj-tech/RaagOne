# RaagOne independent RC6 audit

**Hold publication.** Across 37 checks, 29 passed, three failed and five remain unverified. The four [RC5 failures](independent-audit-rc5.md) passed their regression scenarios. Two failures in offline recovery remain release blockers. A playable, permitted copy existed in both cases. The player stopped, and the first manual replay worked without connectivity.

The audit covered annotated tag `v0.1.0-rc.6` at `b750e1b81e351232348217902485f8ee6c5896ff` on 21 December 2026. The working tree started clean. This report is outside the tag. No application code, release tags or hosted environments were changed.

## Release blockers

### 1 · High · Metadata failure hides a newly saved track

**FAIL.** Two tabs shared a fresh library, a 50 MB daily budget and a single authorized 12-second 64 kbps WAV. The loopback host held the first playback HEAD in tab B. Tab A saved the same file. Both tabs showed **Available offline** before the server released B's response.

| Response for B | Handoff | Observed result                                                                  |
| -------------- | ------- | -------------------------------------------------------------------------------- |
| 200            | Off     | Played immediately. Only the download opened a GET.                              |
| 503 twice      | Off     | Connection failure. Pressing Play after disconnecting succeeded.                 |
| 503 twice      | On      | Reported no offline tracks. Manual offline playback succeeded. Reproduced twice. |
| 404            | On      | Same failure and manual recovery. No HEAD retry.                                 |

In each case A received one HEAD and one 96,044-byte GET. The 503 cases sent a second playback HEAD even though the copy was already saved. In the revocation control, turning offline permission off before returning 503 removed the indicator and the player did not use that copy.

[Source resolution](../src/main.tsx#L113) checks the saved copy after [metadata preparation](../src/features/audio-sources/online-source.ts#L188) resolves. An error skips the [later lookup](../src/main.tsx#L130). Recheck local availability before retrying a failed HEAD or reporting a terminal error. Reuse the [current permission and Blob check](../src/features/offline-storage/offline-cache.ts#L383). Preserve cancellation, source changes and revocation. Verify the successful, failed, disconnected and revoked cases with request counts.

### 2 · High · Handoff skips the current track's offline copy after interruption

**FAIL.** In a new context, use one authorized 100-second 256 kbps WAV and a 200 MB allowance. Serve a native range response, send 393,216 bytes and keep it open. While it plays in B, save a full 3,200,044-byte copy in A. Wait until B displays **Available offline**, disconnect the context and close the active stream. Allow buffered audio to finish.

- With Handoff on, the stream was playing at 1.71 seconds at disconnection. Playback subsequently stopped with **No offline tracks remain in this queue** despite the local indicator. Pressing Play while disconnected resumed a Blob at approximately 13.06 seconds.
- With Handoff off, playback was at 1.90 seconds at disconnection. It recovered automatically to the saved Blob, observed playing at approximately 12.77 seconds. The observations include time spent playing from the native buffer.
- The issue also reproduced with one open tab doing both playback and saving. After the false empty-queue message, manual offline replay reached 13.13 seconds on a Blob.
- All three runs recorded two HEADs, the partial range GET and the complete download GET. There was no extra host request during recovery.

[Media recovery](../src/features/player/audio-controller.ts#L672) sends Handoff directly to the [failure path](../src/features/player/audio-controller.ts#L923). It defers the current item and [searches only later entries](../src/features/player/audio-controller.ts#L945). Try a single cancellable offline lookup for the current remote track at its last good position before deferring it. Guard against repeatedly reopening a failed Blob. Preserve queue order, respect a user switch and avoid network retries. Test a single-item queue, an alternate, a missing copy and revoked consent.

## Additional finding

### 3 · Medium · A download retries metadata after a missed revocation

**FAIL.** Hold the first HEAD for an authorized offline download. Disable BroadcastChannel in the downloading tab before opening the library. In the other tab remove the source or withdraw offline permission. Confirm the change, then return HTTP 503 for the pending HEAD. Both cases sent a second HEAD to the host before reporting revocation. There was no media GET or saved copy. A simulated switch from Wi-Fi 4G to a 3G hint also allowed the metadata retry and blocked the body.

With normal deletion notifications the download sent only the original HEAD. With a missed message and a successful original HEAD, the body was blocked. A streaming request after missed deletion sent only one HEAD even on 503. The still-authorized download control got 503, retried once, then fetched and saved one file.

[Offline metadata preparation](../src/features/offline-storage/offline-cache.ts#L241) omits the [per-attempt check](../src/features/audio-sources/online-source.ts#L194) used by [streaming](../src/main.tsx#L122). The [download body guard](../src/features/offline-storage/offline-cache.ts#L262) still worked. Check the catalog, selected URL, offline permission and metered policy before each metadata attempt. This is a privacy concern because the second request discloses another contact with the original host. No unauthorized audio transfer was observed. Fix it alongside the two blockers.

## Scope and controls

- Windows, Node 24.13.1, Chrome 159.0.8154.108, disposable browser contexts and local `/RaagOne/` previews. The test build allows loopback fixtures. Production artifacts were checked separately. No public site or personal audio was used.
- Independent functional probes used Playwright and synthetic mono WAVs from the [test generator](../tests/e2e/audio-fixture.ts). A local HTTP server held the response, returned the listed status codes or closed a deliberately incomplete range. Request counts refer to host observations. They do not measure carrier usage. These supplemental reproductions are documented here and are outside the committed test suite.
- An early revocation-control attempt failed on the checkbox before the host replied. A rerun waited for the checkbox to clear and the other tab to remove its offline indicator. The initial 256 kbps setup used a 50 MB allowance and never reached the host. The comparison used 200 MB to cover the 30-minute estimate. Only completed controls are reported above.
- Physical device, OS media controls, manual accessibility, external audio rights and hosting checks remain open. The [RC5 observations](independent-audit-rc5.md#additional-observations) about replay and a loaded copy without notifications remain limitations of the evidence. No independent assertion of full security or production readiness is made.

## Requirement review

PASS applies to the named scenarios. FAIL identifies an observed mismatch. NOT VERIFIED means evidence is insufficient. The four RC5 cases are separate from the new failure paths.

| Requirement                                                                                                  | Result       | Evidence                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Persistent player, transport, position, volume, queue, seeking, repeat and shuffle                           | PASS         | [State machine](../tests/unit/audio-controller.test.ts) and [navigation with reload](../tests/e2e/playback.spec.ts#L40).                                                                         |
| Error states, rapid switches, autoplay, cancellation and listener cleanup                                    | PASS         | [Controller tests](../tests/unit/audio-controller.test.ts) and [obsolete requests](../tests/e2e/delivery.spec.ts#L90).                                                                           |
| Background playback, OS Media Session and lock-screen actions                                                | NOT VERIFIED | [Media integration](../src/features/player/media-session.ts) still requires device tests.                                                                                                        |
| Import, metadata, deduplication, favorites, recents, search and queue editing                                | PASS         | [Library data](../tests/unit/library-data.test.ts), [user flows](../tests/e2e/playback.spec.ts#L188) and [large library](../tests/e2e/large-library.spec.ts).                                    |
| Playlist management, import validation, export integrity and track removal                                   | PASS         | [Playlist flows](../tests/e2e/playback.spec.ts#L275) and [export allowlist](../tests/unit/security.test.ts#L120).                                                                                |
| IndexedDB persistence, migrations, quota fallback and missing files                                          | PASS         | [Migration](../tests/e2e/playback.spec.ts#L398), [quota](../tests/e2e/playback.spec.ts#L505) and [file deletion](../tests/e2e/security.spec.ts#L101).                                            |
| Deleted stream blocked on manual start, advance and pending approval                                         | PASS         | [Queue scenarios](../tests/e2e/offline.spec.ts#L113) and [pending warning](../tests/e2e/data-passport.spec.ts#L503).                                                                             |
| Retry after stream deletion, stale lookups and bounded progress                                              | PASS         | [Retry regressions](../tests/e2e/offline.spec.ts#L50), [startup bound](../tests/unit/audio-controller.test.ts#L274) and the stream control in finding 3.                                         |
| Responsive views and persistent controls                                                                     | PASS         | [Viewport regression](../tests/e2e/playback.spec.ts#L150) and the 20-state sweep below.                                                                                                          |
| Codec and quality selection, progressive audio, seeking, request bounds and no prefetch                      | PASS         | [Adapter](../tests/unit/online-source.test.ts) and [HTTP range observations](../tests/e2e/delivery.spec.ts#L32). Fixed quality per playback attempt.                                             |
| Source authorization, URL checks, inert imports, privacy and metadata-only export                            | PASS         | [Security units](../tests/unit/security.test.ts) and [browser regressions](../tests/e2e/security.spec.ts). See finding 3 for a metadata retry.                                                   |
| External host behavior and rights ownership                                                                  | NOT VERIFIED | Synthetic audio only.                                                                                                                                                                            |
| Offline shell, complete-copy checks, cancellation, quota, eviction and locks                                 | PASS         | [Cache tests](../tests/unit/offline-cache.test.ts), [offline flows](../tests/e2e/offline.spec.ts) and [app shell](../tests/e2e/shell.spec.ts).                                                   |
| Previously saved playback including disconnected Handoff                                                     | PASS         | [Cross-tab playback](../tests/e2e/offline.spec.ts#L176) and cached starts below.                                                                                                                 |
| Save during a pending budget warning                                                                         | PASS         | [Online and offline cases](../tests/e2e/data-passport.spec.ts#L416) allow only the original download body.                                                                                       |
| Data Passport estimates, measured bytes, unknown total, zero, quality, override and rollover                 | PASS         | [Budget units](../tests/unit/data-passport.test.ts) and [browser decisions](../tests/e2e/data-passport.spec.ts).                                                                                 |
| Shared download budget and lock recovery                                                                     | PASS         | [Daily and monthly cases](../tests/e2e/data-passport.spec.ts#L536) include waiting, cancellation and owner exit.                                                                                 |
| Missed shared allowance update before selecting a stream                                                     | PASS         | [Daily and monthly cases](../tests/e2e/data-passport.spec.ts#L459) required no host request before review.                                                                                       |
| Travel readiness, alternatives, consent, empty queue, missing files, later saved items and deferred recovery | PASS         | [Readiness](../tests/unit/dead-zone.test.ts) and [interruption with an alternate](../tests/e2e/handoff.spec.ts). See findings 1 and 2 for the current item.                                      |
| Reset isolation, blocked or partial deletion and mismatched worker                                           | PASS         | [Security and reset scenarios](../tests/e2e/security.spec.ts).                                                                                                                                   |
| Keyboard, focus and automated accessibility                                                                  | PASS         | [Navigation checks](../tests/e2e/playback.spec.ts#L150) and the selected axe rules.                                                                                                              |
| Full contrast, physical touch and assistive technology                                                       | NOT VERIFIED | Contrast analysis was incomplete.                                                                                                                                                                |
| Compressed initial JavaScript under 200 KB                                                                   | PASS         | [Bundle measurement](../tests/performance/bundle.mjs) returned 100,318 gzip bytes.                                                                                                               |
| Reference phone, native decoder memory and real storage eviction                                             | NOT VERIFIED | [Performance targets](raagone-design.md#performance-targets-and-measurement) need hardware and longer observation.                                                                               |
| Workflow permissions, version, dependencies, secret checks and build output                                  | PASS         | [Pinned actions and manual tag gate](../.github/workflows/ci.yml#L66), [release checks](../config/check-release.mjs) and scans below.                                                            |
| Local Pages project path, assets, manifest, routes and service worker                                        | PASS         | [Production preview](../tests/pages/release.spec.ts#L37) checked 11 hashes, nine routes, scope and offline reload.                                                                               |
| Live CI, branch protections, hosting and deployed recovery                                                   | NOT VERIFIED | No configured remote. No push or deployment.                                                                                                                                                     |
| Documentation, screenshots, setup, licensing, notices and security process                                   | PASS         | [README](../README.md), [MIT](../LICENSE), [notices](../THIRD_PARTY_NOTICES.txt), [contributing](../CONTRIBUTING.md), [reporting](../SECURITY.md) and [incident playbook](incident-response.md). |
| Local update and rollback safeguards                                                                         | PASS         | [Worker replacement](../tests/e2e/offline.spec.ts), [both database names](../tests/e2e/security.spec.ts) and [rollback guidance](release.md#rollback). No verified downgrade target.             |
| Committed regression suite                                                                                   | PASS         | 93 unit tests and 120 functional browser cases passed.                                                                                                                                           |
| RC5 A, lower a budget during download                                                                        | PASS         | [Same-tab and missed-message tests](../tests/e2e/data-passport.spec.ts#L362) plus independent monthly checks below.                                                                              |
| RC5 B, lower allowance during a successful metadata check                                                    | PASS         | [Held HEAD cases](../tests/e2e/data-passport.spec.ts#L214) cover zero, missed notifications and a newly affordable lower rate.                                                                   |
| RC5 C, cellular or Save-Data restriction before body                                                         | PASS         | [Policy tests](../tests/e2e/data-passport.spec.ts#L298) and independent 3G control. No GET.                                                                                                      |
| RC5 D, save during a successful metadata check                                                               | PASS         | [Held response](../tests/e2e/data-passport.spec.ts#L214) and independent HTTP 200 control. Only one GET.                                                                                         |
| Prefer a completed copy after failed playback metadata                                                       | FAIL         | Finding 1. The first attempt stopped with a playable offline copy.                                                                                                                               |
| Recover the current saved track during active Handoff                                                        | FAIL         | Finding 2. Manual offline play was needed in both one-tab and two-tab runs.                                                                                                                      |
| Revalidate offline permission before each download HEAD retry                                                | FAIL         | Finding 3. Second HEAD after deletion or revocation. No GET.                                                                                                                                     |

## Verification results

- `npm run format:check`, `npm run typecheck`, `npm run lint` and `npm test -- --maxWorkers=1` passed. Vitest ran 93 cases in eight files.
- `npm run test:e2e -- --workers=1 --reporter=dot` passed 120 cases in 9.0 minutes on desktop and emulated mobile Chrome. The two skipped entries are for the optional desktop delivery benchmark. The [existing RC6 measurements](release-verification-rc6.md#delivery-observations) recorded median automatic startup of 12,517 ms at 20 KiB/s and 1,687 ms at 320 KiB/s. These are historical results for the reviewed code. This audit used separate failure and recovery probes.
- `npm run build`, `npm run check:release` and `npm run test:pages` passed. Production preview used the project path and a separate output directory. The [bundle check](../tests/performance/bundle.mjs) measured 100,318 bytes of gzipped initial JavaScript.
- Actionlint 1.7.12 and the lockfile policy passed. npm audit including development dependencies reported zero known advisories. Gitleaks 8.30.1 reported no findings in 31 commits or the production output. No remote service was stress-tested.
- axe-core 4.11.1 ran against the empty dashboard and the nine views during synthetic playback on desktop and Pixel 7 emulation. No violations were reported for selected WCAG 2.0, 2.1 and 2.2 A and AA tags across those 20 states. No document-level horizontal overflow was detected. Both profiles ended the sweep playing. Color contrast was incomplete.
- For an additional monthly budget check, start a 336,044-byte WAV at 36,000 bytes/s, wait for at least 8,192 bytes, lower the allowance from 50 MB to zero and reload after the reader stops. In the same tab the server stopped at 20,480 bytes and the ledger retained 20,480. With messages disabled in the downloading tab, the server had written 51,200 bytes at save confirmation and stopped at 53,248. IndexedDB retained 53,248. The extra 2,048 bytes are consistent with the [chunk-based checks](../src/features/offline-storage/offline-cache.ts#L278). No carrier-level limit is inferred.

## Local performance

The [catalog](../tests/performance/catalog.spec.ts) and [playback](../tests/performance/playback.spec.ts) tests used `npm run test:perf -- --workers=1 --reporter=dot` with `RAAGONE_SOAK_SECONDS=60`. The table shows p95 milliseconds over 30 operations per profile except ten cached starts. Search and queue measurements used 1,000 entries.

| Profile           | Warm local start | Offline reload | Cached start | Search | Queue move |
| ----------------- | ---------------: | -------------: | -----------: | -----: | ---------: |
| Desktop           |             68.6 |          108.9 |         37.5 |   28.3 |       21.9 |
| Pixel 7 emulation |             87.0 |           79.5 |         64.7 |   22.5 |       27.4 |

Each profile saved a 336,044-byte WAV once. The 20 cached restarts made no additional audio requests. These copies were already available before the playback attempt. That order differs from findings 1 and 2.

All eight performance cases passed. During the 60-second local playback tests with navigation and automatic track changes, desktop recorded 59.73 seconds and mobile emulation 59.70 seconds. Each showed three natural endings, no recorded waits or errors and one live object URL at every sample. Post-GC JavaScript heap at 0, 30 and 60 seconds was 3.27, 3.68 and 3.80 MiB on desktop and 3.30, 3.71 and 3.84 MiB on mobile emulation. These observations cover different views. They cannot establish a long-term trend or measure native decoder memory.

## Release decision

Keep RC6 local and immutable. Prioritize both offline recovery failures and include the metadata retry guard in the next approved fix. Add the reproductions as permanent tests before changing the player. An offline-only recovery must preserve position, avoid contacting the host and leave user-initiated navigation or cancellation in control. Repeat the existing alternate-track, stale-source and revocation cases.

The [rollback procedure](release.md#rollback) excludes RC1 through RC5. No verified downgrade target exists. Use a reviewed forward fix and retain the separate device and publication checks.
