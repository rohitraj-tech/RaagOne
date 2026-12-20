# RaagOne RC4 verification

All three [RC3 cross-tab findings](independent-audit-rc3.md) passed their local regression checks. The first six new cases reproduced the failures on the unchanged RC3 application in desktop Chrome. Two additional cases cover monthly budget waiting and dismissal of a pending playback prompt.

## R1 · Deleted online tracks

**PASS** for manual start, automatic advance and pending playback approval. [Library reconciliation](../src/app/App.tsx#L111) updates the online queue on notifications and focus. [Playback](../src/main.tsx#L88) checks the current catalog entry, authorization and selected variant before each stream HEAD and again before handing the URL to the audio element.

[Queue tests](../tests/e2e/offline.spec.ts#L49) verified that an unrelated local track finished normally and that a stale tab could not start a removed item. [Budget prompt tests](../tests/e2e/data-passport.spec.ts#L210) covered a stale override and [automatic dismissal](../tests/e2e/data-passport.spec.ts#L344). All four cases required zero requests to the removed source. An [adapter test](../tests/unit/online-source.test.ts) also checks that a retry stops if permission changes.

## R2 · Saved playback across tabs

**PASS** for a tab opened before another tab granted permission and downloaded the track. [Playback lookup](../src/features/offline-storage/offline-cache.ts#L351) now uses the [transactional permission and Blob check](../src/features/offline-storage/playback-store.ts#L415) even when the queue entry is stale.

[Browser tests](../tests/e2e/offline.spec.ts#L111) required one HEAD and one GET in total, including the original download. The second tab played the copy online without notifications and disconnected with Handoff enabled. Revoking permission then paused the [loaded copy](../src/features/player/audio-controller.ts#L351) and removed the indicator. Earlier stale-tab tests disable notifications explicitly to keep testing the storage fallback.

## R3 · Shared budget warnings

**PASS** for two overlapping download requests in one library. [Calendar downloads](../src/features/offline-storage/offline-cache.ts#L161) use a cancellable Web Lock through budget review, transfer and usage settlement. The waiting tab checks the updated ledger before opening a body. This avoids abandoned reservations after a tab closes. An unanswered prompt can delay another download. Separate tab sessions retain independent budgets.

The [daily case](../tests/e2e/data-passport.spec.ts#L243) used two loopback hosts serving 600,044-byte WAVs against 1 MB. The second host received only a HEAD before approval. After explicit override, both copies were available and reload showed 1.2 MB measured. The [monthly case](../tests/e2e/data-passport.spec.ts#L298) used a 30% threshold, cancelled a waiting request, closed the owner and verified the next prompt without opening either body.

## Verification record

Local Windows runs used Node 24.13.1, installed dependencies, headless Chrome, generated audio and loopback previews under `/RaagOne/`. Browser tests ran with one worker on Desktop Chrome and Pixel 7 emulation.

- Strict TypeScript, ESLint and 89 unit tests passed in eight files. The complete browser run passed 88 cases in 5.4 minutes. Two project entries for the [optional delivery benchmark](../tests/e2e/delivery.spec.ts#L128) skipped.
- Actionlint passed. The lockfile check and npm audit reported zero known vulnerabilities. Gitleaks found no matches in 23 commits through the RC3 audit or in the RC4 production output. Scans provide limited evidence.
- Production build and release validation passed. The [bundle script](../tests/performance/bundle.mjs) measured 100,001 gzip bytes of initial JavaScript, 408 bytes more than RC3.
- A disposable profile installed a local build of the RC3 tag and updated through the service worker to RC4. After going offline and reloading, the monthly period and 67% threshold persisted. The saved WAV name, size, favorite and playlist membership matched. The track played offline and the library fit 320 px.

- The [Pages preview](../tests/pages/release.spec.ts#L37) passed all route, asset, worker scope and offline reload checks. Both [cache performance cases](../tests/performance/playback.spec.ts#L129) passed. Each profile downloaded 336,044 bytes once, then restarted playback ten times without additional audio requests. Median starts were 31.9 ms on desktop and 33.1 ms in mobile emulation. The respective p95 values were 300 ms and 85.6 ms.

## Limits

Close earlier app tabs after an update. Older code cannot enforce the new checks. Requests already sent cannot be recalled. A missed notification may leave stale controls until a focus refresh. Downloads require Web Locks. Concurrent streams, browser read-ahead, changes to settings or tab closure before a progress write can still affect actual usage. The budget remains advisory.

Hosted Actions, live Pages, physical devices, assistive technology, extended native memory and the [origin and author privacy review](independent-audit-rc3.md#other-publication-risks) remain open. Follow the [release and recovery procedure](release.md) before publication.
