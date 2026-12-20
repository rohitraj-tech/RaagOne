# RaagOne RC5 verification

This record covers the three blockers from the [independent RC4 audit](independent-audit-rc4.md) and slow startup. All six new desktop browser cases reproduced a failure on the unchanged RC4 application. The focused run after the fixes passed all nine cases, including three adjacent checks. Publication still requires approval.

## A · Saved copy during budget approval

**PASS.** With a zero daily allowance, one tab left a playback warning open while another explicitly downloaded the same track. [Source selection](../src/main.tsx#L98) checks for a permitted saved copy again after the decision. The [online and disconnected tests](../tests/e2e/data-passport.spec.ts#L210) required playback on the first approval. The fixture received one HEAD and one GET in total, both for the download. RC4 made a redundant transfer online and failed the disconnected start.

## B · Missed budget change

**PASS.** The [daily and monthly tests](../tests/e2e/data-passport.spec.ts#L253) disabled BroadcastChannel in the second tab and lowered the budget from 50 MB to zero in the first. Both warned before any host request and displayed zero in Settings. The daily case dispatched focus and the monthly case omitted that step. [Focus refresh](../src/app/App.tsx#L138) updates the UI. [Stream selection](../src/main.tsx#L67) also reads the current catalog and preferences directly from storage. RC4 started both streams without a warning.

## C · Automatic retry after source removal

**PASS.** The [retry tests](../tests/e2e/offline.spec.ts#L49) removed an active track in another tab while the playing tab had notifications suppressed. One case injected a native network error. The other used a real startup deadline at 1,000 bytes/s. Both reported that the track was unavailable and left the fixture at its original HEAD and GET. RC4 started a second GET.

[Recovery](../src/features/player/audio-controller.ts#L682) preserves the pending position and goes through cancellable selection once. A new lookup can find a saved copy, reassess the budget or reject a removed source. A [late result](../tests/unit/audio-controller.test.ts#L311) cannot replace the next selected track. The player cannot undo bytes already transferred or control every browser-managed range request on an active URL.

## Slow startup

The [deadline](../src/features/player/audio-controller.ts#L639) starts at 12 seconds. Recent progress can defer a restart in three-second steps up to 36 seconds while waiting for metadata. A stalled transfer, a retry and Dead-Zone Handoff get no extra time. [Timer tests](../tests/unit/audio-controller.test.ts#L274) check the upper bound and the shorter post-metadata window. The trade-off is a longer wait when progress continues but decoding never starts.

A desktop probe used a fresh browser context per click, a single 42-second 64 kbps WAV from the [loopback fixture](../tests/e2e/audio-fixture.ts), 150 ms latency and native preload set to none. Times run from the track click to the first playing event. Each RC4 entry is one observation. The first RC5 observation used the fixed application before the version bump.

| Rate     | RC4 first playing (ms) | RC4 GETs | RC5 first playing (ms)   | RC5 GETs per trial |
| -------- | ---------------------- | -------: | ------------------------ | -----------------: |
| 20 KiB/s | 12,627                 |        1 | 12,605                   |                  1 |
| 14 KiB/s | 17,725                 |        2 | 17,570 / 17,655 / 17,490 |                  1 |
| 8 KiB/s  | Failed                 |        2 | 29,166 / 29,133 / 29,206 |                  1 |

On RC4 at 14 KiB/s the second GET started at byte 196,608 after the server had written 200,704 bytes. At 8 KiB/s it restarted at byte 98,304 after writing 118,784 bytes. On RC5 the first 8 KiB/s run emitted metadata at 29,005 ms and started playing 161 ms later. Waiting for progress avoided starting over. These small samples do not predict startup on other browsers, codecs or real mobile networks.

## Controlled delivery benchmark

The [opt-in desktop benchmark](../tests/e2e/delivery.spec.ts#L128) passed separately with `RAAGONE_DELIVERY_BENCH=1` and `--project=desktop --grep "measures controlled delivery"`. It used fresh contexts, blocked service workers and offered two variants. The mobile entry is excluded by the harness.

| Rate and latency | Preset | Selected | First playing observations (ms) | Median (ms) | Server payload per trial (bytes) |
| ---------------- | ------ | -------- | ------------------------------- | ----------: | -------------------------------- |
| 20 KiB/s, 150 ms | Auto   | 64 kbps  | 12,680 / 12,588 / 12,688        |      12,680 | 270,336–272,384                  |
| 20 KiB/s, 150 ms | High   | 256 kbps | 12,611 / 12,669 / 12,598        |      12,611 | 270,336                          |
| 320 KiB/s, 35 ms | Auto   | 256 kbps | 1,740 / 1,737 / 1,741           |       1,740 | 518,144–530,432                  |

Each trial made one HEAD and one GET. No rebuffer occurred in the two seconds observed after startup. Server writes exclude protocol overhead and cannot measure carrier usage. The short window cannot establish sustained playback at 256 kbps on a 20 KiB/s link. Compared with the [RC4 auto median](independent-audit-rc4.md#controlled-audio-delivery) of 12,636 ms, startup at 20 KiB/s remains slow. The observed benefit on slower links was avoiding restarts.

## Local playback and library

[Playback](../tests/performance/playback.spec.ts) and [catalog](../tests/performance/catalog.spec.ts) measurements below are p95 milliseconds. Each profile had 30 trials per operation except cached starts, which had ten. Search and queue used 1,000 library entries.

| Profile           | Local start | Offline reload | Cached start | Search | Queue move |
| ----------------- | ----------: | -------------: | -----------: | -----: | ---------: |
| Desktop           |       199.2 |           81.4 |         68.0 |   20.9 |       14.3 |
| Pixel 7 emulation |        83.7 |          102.3 |         67.5 |   21.5 |       19.6 |

Each profile downloaded 336,044 bytes once. All 20 cached starts completed with zero additional fixture requests. With navigation and automatic track changes over 60 seconds, desktop recorded 59.74 seconds of playback and emulation recorded 59.77 seconds. Each had three natural endings, no recorded waits or errors and one live object URL at each sample. JavaScript heap samples at 0, 30 and 60 seconds were 3.27, 3.68 and 3.80 MiB on desktop and 3.30, 3.71 and 3.83 MiB in emulation. Samples cover different views and cannot establish a memory trend or verify the [physical phone targets](raagone-design.md#performance-targets-and-measurement).

## Verification environment and limits

Windows, Node 24.13.1 and Chrome 159.0.8154.108 in headless mode. Playwright used one worker, desktop and Pixel 7 emulation, local previews under `/RaagOne/` and generated audio. Production output was built separately with the project path and RC5 tag environment.

- `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm test -- --maxWorkers=1` passed. Vitest ran 91 cases in eight files.
- `npm run test:e2e -- --workers=1 --reporter=dot` passed 100 tests in 5.8 minutes with zero failures. The two skips were entries for the opt-in desktop benchmark.
- `npm run build` and `npm run check:release` passed. The [bundle check](../tests/performance/bundle.mjs) measured 100,059 gzip bytes for initial JavaScript.
- `npm run test:pages` passed the [production preview check](../tests/pages/release.spec.ts#L37) for 11 asset hashes, nine routes, manifest, service worker scope and offline reload.
- `npm run test:perf -- --workers=1 --reporter=dot` with `RAAGONE_SOAK_SECONDS=60` passed all eight cases.
- Lockfile policy, npm audit including development dependencies and actionlint 1.7.12 passed. npm reported zero known vulnerabilities. Gitleaks 8.30.1 reported no findings in the prior history, staged changes or production output. Scans provide limited evidence and cannot establish full security.

The [outstanding RC4 checks](independent-audit-rc4.md#device-checks) still require real devices, manual accessibility review, OS media controls, external source verification and hosted release checks. Native decoder memory, long sessions, eviction under real storage pressure and live rollback remain unverified for RC5. No push or deployment was performed.
