# RaagOne independent RC4 audit

**HOLD publication.** The 30 checks below include 22 PASS, 3 FAIL and 5 NOT VERIFIED. The release blockers affect cached playback during an open prompt, a missed change to a shared budget and automatic retry after deletion.

This review covers annotated tag `v0.1.0-rc.4` at `cc4f0a4c5c2c51697f876fd1456f4edc8efe5a9d`. The checkout was clean and the report is outside the tag. No application changes or publication were made.

The [RC4 regression record](release-verification-rc4.md) addresses the specific [RC3 reproductions](independent-audit-rc3.md). The independent checks below vary the order of events and tab communication. PASS refers to the stated scenario. FAIL indicates a reproduced mismatch. NOT VERIFIED means the evidence is insufficient.

## Findings by priority

### A · High · A newly saved copy is missed during budget approval

**FAIL.** This occurs with normal cross-tab communication. A user can spend data twice or fail to start an available track while travelling.

1. In A, set a shared daily budget of zero and add an authorized 42-second WAV with offline permission. In B, request playback and leave the stream warning open.
2. In A, download the track with explicit override. Wait for B to show **Available offline**. That far the host received one HEAD and a complete 336,044-byte GET.
3. In B, select **Play anyway**. A second HEAD and a 206 GET wrote another 336,044 bytes. The player used an HTTP source. Both user actions were authorized, but a verified local copy was available.
4. Repeat in a fresh profile and disconnect immediately before step 3. The player reported an audio connection failure. Pressing Play again without reloading succeeded with a Blob URL.

[Source resolution](../src/main.tsx#L63) checks the copy before awaiting the budget decision. The [later authorization check](../src/main.tsx#L88) only verifies the online selection. Recheck for a playable, still-authorized copy after a pending decision and before starting the stream. Retest online and disconnected. The first play should succeed and the original download should be the only body.

### B · High · A missed settings change allows playback at zero budget

**FAIL.** A tab can refresh usage while keeping the previous allowance. The test models unavailable tab messaging by disabling BroadcastChannel in B only. The normal daily control passed.

1. In A, set a shared 50 MB budget and add a stream. Open B. In A, save zero MB, reload and confirm zero. Bring B to the front and dispatch focus.
2. With a daily budget B still displayed 50 MB and started playing without a prompt. The fixture recorded one HEAD and a 206 GET with 301,056 bytes written by teardown. The monthly case also reached Playing without warning and wrote 290,816 body bytes.
3. Reload B in the daily case. It now prompts. With messaging enabled throughout, B displayed zero immediately after the change and prompted with no host requests.

[Focus](../src/main.tsx#L116) refreshes the ledger. [Preferences](../src/app/App.tsx#L132) rely on a delivered notification. [Stream review](../src/features/data-budget/data-passport.ts#L272) uses the in-memory settings. Refresh saved settings before a new stream decision, including the period, threshold and quality permission. Retest with notifications suppressed. A shared zero allowance should prompt before any contact with the audio host.

### C · High · Startup and media retries reuse a removed source

**FAIL.** With BroadcastChannel disabled only in B, start a 180-second WAV at 1,000 bytes/s in B. While B is buffering, remove the online track in A and wait for A to show zero tracks. At deletion the fixture had written 4,096 bytes. After 16.5 seconds, B recorded two HTTP load starts and the fixture logged two 206 GETs, both starting at byte zero. The first wrote 12,288 bytes and the second wrote 8,192 bytes. No further user action or error injection was necessary. [Startup expiry](../src/features/player/audio-controller.ts#L629) goes directly to the retry path.

**Control with a simulated media error.** With notifications suppressed in B, play an authorized stream and confirm its deletion in A while it is active. Inject one media error with code 2 into B's HTMLAudioElement. The player recorded a second HTTP load start and returned to Playing. A second 206 GET requested bytes from offset 458,752 and wrote 212,992 bytes. With normal notifications, deletion cleared the player and the same event caused no second load or GET.

A separate real connection interruption after deletion produced a resumed GET from offset 389,120 with only one media load start. That observation alone cannot distinguish app recovery from browser buffering. The injected event isolates the application code path. This is a same-profile stale-source issue, with no evidence of access to third-party restricted content.

[Media errors](../src/features/player/audio-controller.ts#L887) reach [the bounded retry](../src/features/player/audio-controller.ts#L660), which reinstalls the previous URL directly. Revalidate catalog membership and authorization before restarting a source. Keep the retry bound and cancel if the selected track changes. Test deletion, a legitimate temporary outage and manual skipping. A deleted item must cause no new app-initiated load.

## Other release risks

- **Medium · Privacy.** One distinct historical author or committer address lacks the GitHub noreply suffix. Review publication of that history privately. The [threat model](threat-model.md) records unencrypted local records and a shared-origin risk. Review the intended host before publishing.
- **Medium · Recovery.** The [release instructions](release.md#rollback) exclude RC1–RC3 because of known defects. No approved deployed rollback target was demonstrated. Retain forward recovery and separate push and deployment approvals.
- **Medium · Devices.** Physical installation, native media controls, accessibility with assistive technologies, storage pressure and sustained native memory remain unverified. Do not treat the emulated Pixel profile as a handset result.

## Requirement review

| Requirement                                                                                                                     | Result       | Evidence                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persistent audio, transport, seek, volume, repeat, shuffle, queue, position and navigation                                      | PASS         | [Controller tests](../tests/unit/audio-controller.test.ts) and [route continuity](../tests/e2e/playback.spec.ts#L40).                                                                                                        |
| Buffering, missing files, unsupported audio, rapid switches, autoplay, event cleanup and normal retry bound                     | PASS         | [State transitions](../tests/unit/audio-controller.test.ts) and [cancellation](../tests/e2e/delivery.spec.ts#L90). See C for source validity on retry.                                                                       |
| OS Media Session, background and lock-screen controls                                                                           | NOT VERIFIED | [Handlers](../src/features/player/media-session.ts) and browser metadata do not exercise OS controls.                                                                                                                        |
| Imports, metadata, deduplication, search, favorites, history and queue editing                                                  | PASS         | [Data tests](../tests/unit/library-data.test.ts) and [browser flows](../tests/e2e/playback.spec.ts#L188).                                                                                                                    |
| Playlist operations, membership, corrupt imports and export integrity                                                           | PASS         | [Transfer flow](../tests/e2e/playback.spec.ts#L275) and [export allowlist](../tests/unit/security.test.ts#L120).                                                                                                             |
| IndexedDB migration, storage failure, quota and individual file removal                                                         | PASS         | [Migration and quota](../tests/e2e/playback.spec.ts#L398) and [deletion](../tests/e2e/security.spec.ts#L101).                                                                                                                |
| RC3 R1 · Manual start, auto advance and pending override after deletion                                                         | PASS         | [Queue regression](../tests/e2e/offline.spec.ts#L49) and [stale warning](../tests/e2e/data-passport.spec.ts#L210).                                                                                                           |
| Reauthorization after a startup timeout or media error                                                                          | FAIL         | C. A previously loaded URL was reinstalled.                                                                                                                                                                                  |
| Nine responsive views and persistent player                                                                                     | PASS         | [Viewport checks](../tests/e2e/playback.spec.ts#L150) and the layout sweep below.                                                                                                                                            |
| Quality selection, codec and connection hints, audio-only progressive delivery, range seeking and no prefetch                   | PASS         | [Adapter tests](../tests/unit/online-source.test.ts), [range response and obsolete request](../tests/e2e/delivery.spec.ts#L32). Fixed variant per start.                                                                     |
| Source permissions, URL checks, inert imports and no rights granted by playlist metadata                                        | PASS         | [Validation](../src/features/audio-sources/online-source.ts#L42) and [security cases](../tests/unit/security.test.ts).                                                                                                       |
| Actual external host behavior and rights ownership                                                                              | NOT VERIFIED | Tests used only generated audio.                                                                                                                                                                                             |
| Offline shell, copy integrity, cancellation, quota, eviction, updates, revoked permission and same-track locking                | PASS         | [Download tests](../tests/e2e/offline.spec.ts) and [budget revocation](../tests/e2e/data-passport.spec.ts).                                                                                                                  |
| RC3 R2 · Copy saved before the other tab starts playback                                                                        | PASS         | [Online and disconnected handoff](../tests/e2e/offline.spec.ts#L111), one HEAD and one GET in total.                                                                                                                         |
| Copy saved during a pending playback decision                                                                                   | FAIL         | A. Unnecessary transfer online and failure on the first offline attempt.                                                                                                                                                     |
| Data Passport goal, estimates, measured bytes, unknown totals, zero, quality choice, lower rate, override and calendar rollover | PASS         | [Units](../tests/unit/data-passport.test.ts) and [budget flows](../tests/e2e/data-passport.spec.ts).                                                                                                                         |
| RC3 R3 · Shared download warning before a predictable overrun                                                                   | PASS         | [Daily 1 MB case](../tests/e2e/data-passport.spec.ts#L243) and [monthly threshold, cancellation and owner exit](../tests/e2e/data-passport.spec.ts#L298).                                                                    |
| Shared streaming settings after a missed update                                                                                 | FAIL         | B. Usage refreshed without the new allowance.                                                                                                                                                                                |
| Dead-Zone Handoff, readiness, preparation, alternatives, deferred queue, no music and reconnect                                 | PASS         | [Readiness logic](../tests/unit/dead-zone.test.ts) and [interrupted playback](../tests/e2e/handoff.spec.ts).                                                                                                                 |
| Reset isolation, blocked deletion, failed partial reset and mismatched worker                                                   | PASS         | [Reset and integrity regressions](../tests/e2e/security.spec.ts).                                                                                                                                                            |
| Keyboard entry, focus and automated accessibility checks                                                                        | PASS         | [Keyboard regression](../tests/e2e/playback.spec.ts#L150) and axe results below.                                                                                                                                             |
| All control states, contrast, screen readers and physical touch                                                                 | NOT VERIFIED | Contrast required manual review.                                                                                                                                                                                             |
| Initial JS under proposed 200 KB compressed                                                                                     | PASS         | [Bundle script](../tests/performance/bundle.mjs) measured 100,001 gzip bytes.                                                                                                                                                |
| Reference-phone performance, extended native memory and browser eviction                                                        | NOT VERIFIED | See [device targets](raagone-design.md#performance-targets-and-measurement).                                                                                                                                                 |
| Workflow structure, dependency policy, secrets, version and release artifact                                                    | PASS         | [Permissions and manual tag guard](../.github/workflows/ci.yml), [artifact allowlist](../config/check-release.mjs) and scans below.                                                                                          |
| Project path, manifest, assets, routes and worker scope                                                                         | PASS         | [Production preview](../tests/pages/release.spec.ts#L37) passed all 11 artifact hashes, route and worker checks and offline reload under `/RaagOne/`.                                                                        |
| Live Actions, Pages hosting, repository protections and deployed recovery                                                       | NOT VERIFIED | No Git remote or authorized deployment.                                                                                                                                                                                      |
| Documentation, screenshots, license, notices, contributing and incident guidance                                                | PASS         | [README](../README.md), [license](../LICENSE), [notices](../THIRD_PARTY_NOTICES.txt), [contributing](../CONTRIBUTING.md) and [incident playbook](incident-response.md). Local existence and link checks.                     |
| Offline recovery and version upgrade                                                                                            | PASS         | [Worker update](../tests/e2e/offline.spec.ts), [both database names](../tests/e2e/security.spec.ts#L7) and prior [RC3 to RC4 rehearsal](release-verification-rc4.md). Historical tag transition was not rerun in this audit. |
| Existing regression suite                                                                                                       | PASS         | 89 unit and 88 functional browser cases. The three failures above came from separate probes.                                                                                                                                 |

## Verification record

- Windows, Node 24.13.1 and headless Chrome 159.0.8154.108. Installed dependencies and one Playwright worker. Test builds permit loopback fixtures. Production checks used a separate build under `/RaagOne/`. No audio was sent to an external host.
- `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test -- --maxWorkers=1` passed. Eight unit files, 89 cases. `npm run test:e2e -- --workers=1 --reporter=dot` passed 88 cases in 6.4 minutes across desktop and Pixel 7 emulation. Two entries for the optional desktop delivery benchmark were skipped in that run.
- `npm run build`, `npm run check:release`, the [lockfile policy](../config/check-lockfile.mjs) and actionlint passed. npm audit including development dependencies reported zero known vulnerabilities. Gitleaks found no matches in 25 commits or the production output. These results cannot establish full security or ASVS compliance.
- For A–C, open two pages in a disposable browser profile. Use the [generated WAV fixture](../tests/e2e/audio-fixture.ts), unmetered hints, 15 ms latency and `/economy.wav` at 64 kbps. A and B used 42 seconds at 650,000 bytes/s. Suppress the channel only where specified, before loading the second page. Observe media load starts, the player status and the fixture log. Byte figures are audio writes at the local server and exclude headers and carrier effects.
- axe-core 4.11.1 scanned the empty home and all nine routes with a generated local track on both profiles. No violations were reported for the selected WCAG 2.0/2.1/2.2 A and AA tags, and no document-level horizontal overflow was measured in these 20 states. Color contrast returned incomplete results in both profiles. No permanent dependency was added.

## Device checks

The Android SDK returned zero devices, including zero unauthorized entries. Windows reported no connected portable phone candidates. No iOS test bridge was available. No handset was used. Pixel 7 results below use the same Windows host as Desktop Chrome.

For a handset retest, install the candidate on a secure origin, import only generated audio, run playback through backgrounding and lock/unlock, then launch offline with a mixed queue. Record the OS, browser, installation mode, playback errors and memory readings. Repeat the [reference-phone trials](raagone-design.md#performance-targets-and-measurement) and test storage eviction and screen-reader announcements. Use a disposable profile for deletion checks.

## Local performance

The [catalog harness](../tests/performance/catalog.spec.ts) seeded 1,000 entries. The [playback harness](../tests/performance/playback.spec.ts) used generated local WAVs and measured from pointer action to the browser playing event. Each p95 below uses 30 trials, in milliseconds. Search timing begins inside an already open Search view.

| Profile           | Local start | Offline ready | Search | Queue move |
| ----------------- | ----------: | ------------: | -----: | ---------: |
| Desktop           |       152.4 |         102.7 |   27.0 |       23.0 |
| Pixel 7 emulation |        78.4 |          95.6 |   20.8 |       14.3 |

The proposed 500 ms start, 2,000 ms offline and 100 ms queue targets apply to a reference phone. The table cannot certify them.

All eight performance cases passed with `RAAGONE_SOAK_SECONDS=60`. Each profile saved 336,044 bytes once and made zero additional fixture requests over ten cached starts. Desktop and mobile emulation cache p95 values were 44.9 and 52.3 ms respectively. The copy existed before starting playback, unlike finding A.

The desktop and mobile runs recorded 59.47 and 59.81 seconds of playback over 60 seconds, three natural track endings each, zero audio errors and zero recorded buffering waits. Each sample showed one live object URL. Post-GC JavaScript heap at 0, 30 and 60 seconds measured 3.27, 3.68 and 3.81 MiB on desktop and 3.30, 3.71 and 3.83 MiB in emulation. These samples span different UI routes. They cannot establish a long-term trend or measure native decoder memory.

### Controlled audio delivery

The [optional delivery benchmark](../tests/e2e/delivery.spec.ts#L128) passed separately with `RAAGONE_DELIVERY_BENCH=1` and the desktop project. The mobile entry is intentionally excluded by the harness. Each profile used three generated WAV trials with service workers blocked. Startup is measured from click to the first playing event.

| Loopback rate and latency | Preset    | Selected | Startup observations (ms) | Median (ms) | Server payload per trial (bytes) |
| ------------------------- | --------- | -------- | ------------------------- | ----------: | -------------------------------- |
| 20 KiB/s, 150 ms          | Automatic | 64 kbps  | 12,636 / 12,713 / 12,598  |      12,636 | 270,336–272,384                  |
| 20 KiB/s, 150 ms          | High      | 256 kbps | 12,586 / 12,559 / 12,602  |      12,586 | 270,336                          |
| 320 KiB/s, 35 ms          | Automatic | 256 kbps | 1,723 / 1,800 / 1,744     |       1,744 | 514,048–522,240                  |

Each trial observed one HEAD, one GET and zero rebuffers in the two seconds after playback started. **Medium risk.** Startup on the constrained profile took over 12 seconds even at 64 kbps. There was no agreed remote startup threshold. The brief observations cannot show sustained playback at 256 kbps on the constrained link, savings for a full song or seamless adaptive switching.

## Release decision

Keep RC4 immutable. In the next approved phase add regressions for A, B and C before changing the player. Check fresh permissions and the preferred source after waiting, refresh shared settings before deciding to spend data, and apply the same guards on recovery. Repeat original and new cases with and without messages. Reassess the device and publication gates separately before any release.
