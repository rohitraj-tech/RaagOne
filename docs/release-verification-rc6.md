# RaagOne RC6 verification

The [independent RC5 audit](independent-audit-rc5.md) identified four data usage blockers. All ten new desktop cases reproduced failures on the RC5 application. The first fixed build passed those ten cases and four related controls. The final candidate also checks the reservation before opening an unapproved body and tests rejection of a final chunk. This record covers the specified scenarios and does not authorize publication.

## A · Budget reduced during download

**PASS.** [Download approval](../src/features/data-budget/data-passport.ts#L306) is scoped to one transfer. A file without an override must continue to fit the allowance including its outstanding reservation. [Each chunk](../src/features/offline-storage/offline-cache.ts#L278) replaces reserved bytes with measured bytes. The reader checks the latest in-memory budget on every chunk, reads preferences and shared usage on the next chunk after 500 ms and repeats that refresh on the final chunk. A failure cancels the reader. Partial usage remains in the ledger and the incomplete Blob cannot reach storage.

[Browser cases](../tests/e2e/data-passport.spec.ts#L362) start a 336,044-byte file at 48,000 bytes/s against a 50 MB daily allowance and then save zero. Same-tab, second-tab and suppressed BroadcastChannel cases all require an early close, retained measured usage after reload and no saved copy. [Accounting tests](../tests/unit/data-passport.test.ts#L257) cover the exact boundary. [Reader tests](../tests/unit/offline-cache.test.ts#L59) reject a final chunk before commit.

In two additional desktop runs the server stopped at 28,672 bytes in the same tab and 22,528 with notifications suppressed. Both explicit retries then completed a fresh 336,044-byte transfer. One early read after reload displayed zero during initialization. Two repeat trials checked the daily ledger in disposable IndexedDB after the display settled. The same-tab case stored 18,432 bytes and displayed 0.018 MB. With notifications suppressed the server had written 43,008 bytes at save confirmation and stopped at 45,056. The ledger stored 45,056 and displayed 0.045 MB. The extra 2,048 bytes illustrate why this is an advisory budget.

## B · New allowance while a stream HEAD is pending

**PASS.** [Playback selection](../src/main.tsx#L109) checks saved preferences and affordability again after the metadata response unless the user explicitly overrode the estimate. The [held-response tests](../tests/e2e/data-passport.spec.ts#L214) changed 50 MB to zero, with and without tab notifications. The only request before approval was the original HEAD. Approving the same variant added one GET. With an allowance of 1 MB for one minute and automatic adjustment enabled, the high variant received a HEAD only. The 64 kbps variant received a HEAD and the sole GET. Each change goes to a strictly lower bitrate, bounded by the number of compatible variants.

## C · Metered policy while a warning is open

**PASS.** [Download policy](../src/features/offline-storage/offline-cache.ts#L275) checks the current connection, cache setting and file limit before the body. [Three tests](../tests/e2e/data-passport.spec.ts#L298) independently changed the browser hint to cellular, enabled Save-Data or disabled the saved cellular preference in another tab. Each accepted the budget warning and observed a blocked status with one HEAD and zero GETs.

## D · A saved copy becomes available during the HEAD

**PASS.** [Source resolution](../src/main.tsx#L130) prefers the authorized saved file before sending a URL to the media element. While the first tab's metadata response was held, another tab saved the track. Playback reached Playing with two HEADs and one GET in total. The equivalent RC5 audit recorded two GETs.

Additional desktop probes used generated audio. A real 2,300 ms loopback delay with no response interception left only the HEAD after the allowance fell to zero and the user cancelled the prompt. Setting the cache limit to zero before budget approval also left only a HEAD. Saving a copy during a second warning after the delayed HEAD produced two HEADs and just the original download body. These one-off checks supplement the permanent browser cases.

## Verification record

Windows, Node 24.13.1, headless Chrome and generated WAVs served on loopback. Browser tests use Desktop Chrome and Pixel 7 emulation with one worker. The production preview uses the `/RaagOne/` base path and candidate version `0.1.0-rc.6`.

- ESLint, strict TypeScript, Prettier and `git diff --check` passed. `npm test -- --maxWorkers=1` passed 93 cases across eight files.
- `npm run test:e2e -- --workers=1 --reporter=dot` passed 120 cases in 8.7 minutes with zero failures. The new cases passed on both profiles. The two skips cover the optional desktop-only delivery benchmark.
- `npm run build` and `npm run check:release` passed. The [bundle script](../tests/performance/bundle.mjs) measured 100,318 gzip bytes of initial JavaScript, 259 bytes above RC5.
- `npm run test:pages` passed the [local production check](../tests/pages/release.spec.ts#L37) for all nine routes, 11 file hashes, manifest, service worker scope and offline reload.
- Four [targeted performance cases](../tests/performance/playback.spec.ts) passed. Desktop and emulated mobile p95 were 92.3 and 96.5 ms for 30 warm local starts each, 159.6 and 120.7 ms for 30 offline reloads each and 77.3 and 76.0 ms for ten cached starts each. Each profile saved 336,044 bytes once. The 20 cached starts made zero additional fixture requests.
- Actionlint 1.7.12, lockfile policy and npm audit including development dependencies passed. npm reported zero known vulnerabilities. Gitleaks 8.30.1 reported no matches in the pre-release history, staged changes or production output. These scans have limited coverage.

### Delivery observations

The [opt-in desktop benchmark](../tests/e2e/delivery.spec.ts#L128) passed separately with `RAAGONE_DELIVERY_BENCH=1`. Startup is measured from click to the first playing event. Payload is the number of bytes written by the fixture, excluding network overhead.

| Loopback profile            | Selected | Startup samples (ms)     | Median (ms) | Payload (bytes) |
| --------------------------- | -------- | ------------------------ | ----------: | --------------- |
| 20 KiB/s, 150 ms, automatic | 64 kbps  | 12,559 / 12,517 / 12,474 |      12,517 | 268,288         |
| 20 KiB/s, 150 ms, high      | 256 kbps | 12,471 / 12,514 / 12,691 |      12,514 | 268,288–270,336 |
| 320 KiB/s, 35 ms, automatic | 256 kbps | 1,687 / 1,674 / 1,800    |       1,687 | 528,384–536,576 |

Each trial made one HEAD and one GET. No rebuffer events occurred during the two seconds after startup. The constrained link remains slow. Three trials per profile cannot establish a speed improvement over [RC5](release-verification-rc5.md#controlled-delivery-benchmark) or demonstrate sustained playback at the higher bitrate.

## Limits and publication

Network hints may be absent or stale. A transfer can receive additional bytes while a settings write, storage read or chunk is pending. Browser-managed buffering, native range requests and reads already in flight are outside the app's exact control. The saved state check and network request cannot be atomic. No carrier-level cap is guaranteed.

Physical device performance, background audio, full accessibility, long-term memory, real host rights and behavior, live GitHub Pages and a hosted rollback remain unverified. The [other RC5 observations](independent-audit-rc5.md#additional-observations) about already loaded audio and replay were outside these four fixes. Keep the candidate local for independent review. [Rollback guidance](release.md#rollback) excludes RC1–RC5.
