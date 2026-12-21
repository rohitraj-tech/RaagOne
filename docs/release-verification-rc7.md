# RaagOne RC7 verification

RC7 addresses the [two offline recovery blockers and one metadata retry finding](independent-audit-rc6.md). The nine new desktop browser cases ran against the RC6 application first. Seven failed and the two controls passed. All nine passed after the fixes. The observations below apply to local Chrome with generated WAVs and a local server. They do not authorize publication.

## 1 · Playback metadata failure

**PASS.** The [adapter](../src/features/audio-sources/online-source.ts#L217) invokes the [authorized copy lookup](../src/main.tsx#L124) after each playback HEAD, including network failures and unsuccessful responses. A valid saved result prevents further host requests. A cancelled lookup releases its Blob URL.

[Browser tests](../tests/e2e/offline.spec.ts#L51) hold the first HEAD while another tab downloads the file and then return 503 or 404. [Unit tests](../tests/unit/online-source.test.ts#L157) include rejected requests, timeouts, unsupported responses and cancellation.

A separate loopback server returned real HTTP responses for the original two-tab audit scenarios. With 200, 503, 503 during Handoff and 404 during Handoff, playback started without a second user action and continued after disconnecting. Each case recorded one playback HEAD, one download HEAD and one 96,044-byte GET. When offline consent was withdrawn, the saved copy was unavailable. The still-authorized online player made its bounded metadata retry and reported the connection failure. No additional audio body opened.

## 2 · Handoff during active playback

**PASS.** The [controller](../src/features/player/audio-controller.ts#L939) preserves the position and starts a cancellable [local-only lookup](../src/features/player/audio-controller.ts#L529) for the current stream before deferring it. A missing result or a failed local Blob cannot re-enter the remote stream branch. [Unit coverage](../tests/unit/audio-controller.test.ts#L171) verifies exact position restoration, queue order, a broken copy, a later track, pause and track switching.

The [same-tab browser test](../tests/e2e/handoff.spec.ts#L46) stalls the native range response, allows a full download and interrupts the stream after disconnecting. It checks that the original item resumes from a Blob, retains its position and makes no further request.

The additional two-tab check streamed a 100-second WAV at 256 kbps. The server wrote 393,216 bytes of the range and held the connection while a second tab saved the complete 3,200,044-byte file. After disconnecting and closing the range, playback continued automatically from a Blob. The positions observed after the native buffer ran out were 12.76 seconds with Handoff and 12.73 seconds without. These are playback positions, not recovery latency. Both cases recorded two HEADs, a partial GET and the original download GET. There was no recovery request to the server.

## 3 · Download metadata retries

**PASS.** [Request checks](../src/features/offline-storage/offline-cache.ts#L236) read the current catalog and cache settings before each HEAD and before the GET. They require matching authorization, offline permission, URL, format and bitrate. A rejected policy check stops the [attempt](../src/features/audio-sources/online-source.ts#L194) without a network retry.

[Browser tests](../tests/e2e/offline.spec.ts#L117) suppress change notifications, then delete the entry, revoke permission or switch to a metered connection while the first response waits. A fourth case retains permission.

In a separate server-side check, deletion with and without notifications, revoked offline permission with missed notifications, and a switch to a simulated 3G hint each produced only the original HEAD returning 503. A successful but stale HEAD after deletion also opened no body. A removed playback source did not retry. The authorized download control sent HEAD 503, HEAD 200 and a single GET 200.

## Verification record

- Windows, Node 24.13.1, Chrome 159.0.8154.108, generated audio, disposable browser contexts and loopback previews. Production output uses `/RaagOne/` and `0.1.0-rc.7`. No live Pages requests were needed.
- Strict TypeScript, ESLint, Prettier and `git diff --check` passed. `npm test -- --maxWorkers=1` passed 103 cases in eight files. An initial type check rejected a test-only cast. The corrected test checks the browser property at runtime.
- `npm run test:e2e -- --workers=1 --reporter=dot` passed 138 cases in 9.2 minutes across Desktop Chrome and Pixel 7 emulation. Zero failed. Two opt-in desktop delivery benchmark entries were skipped. This focused verification did not repeat the broader delivery benchmarks or long-session tests.
- The [cached restart check](../tests/performance/playback.spec.ts#L129) passed on both profiles twice. Each run saved a 336,044-byte file once per profile. All 40 starts together produced zero additional audio requests. For ten starts per run, desktop medians were 32.6 and 31.2 ms, with p95 of 262.0 and 246.6 ms. Emulation medians were 32.8 and 29.2 ms with p95 of 84.2 and 79.4 ms. The desktop p95 was higher than the [RC6 audit](independent-audit-rc6.md#local-performance) result of 37.5 ms. At ten samples p95 is the maximum. These observations warrant monitoring but cannot identify a cause. The initial saved-copy path still returns before the changed remote checks.
- `npm run build`, `npm run check:release` and `npm run test:pages` passed. [Production preview](../tests/pages/release.spec.ts#L37) verified 11 asset hashes, all nine routes, manifest, service worker scope and offline reload. [Initial JavaScript](../tests/performance/bundle.mjs) measured 100,387 gzip bytes, 69 bytes above RC6.
- Actionlint, the lockfile policy and npm audit including development dependencies passed. npm reported zero known vulnerabilities. Gitleaks reported no matches in Git history, staged changes or production output. These checks cannot establish complete security.

## Limits and next checks

A saved copy must still be present, playable, authorized and readable. A missing or damaged copy can require another queue item or a user decision. Resume precision depends on the saved variant's seekable ranges. Storage and network operations cannot be atomic. A request already sent cannot be recalled.

The original RC6 audit cases were retested locally. An independent RC7 release decision remains separate. Physical device behavior, long-term native memory, full accessibility, external source rights, live hosting and hosted rollback remain unverified. The [RC5 observations](independent-audit-rc5.md#additional-observations) about replay and an already loaded copy without notifications are outside these fixes. Keep RC7 local pending review. [Rollback guidance](release.md#rollback) excludes RC1 through RC6.
