# RaagOne performance and reliability

## Method

The comparison starts at `07f4b0d`. Both runs use the same opt-in Playwright harness, a built Vite preview on loopback under the project path used before the rename and synthesized WAV files. The test build permits loopback audio. The release bundle is measured separately. No public Pages site, external recording or personal library is involved.

The host runs Windows 10.0.26300 on a Ryzen 7 4800H with 7.42 GiB usable RAM, Node 24.13.1 and Chrome 159.0.8154.59. One headless worker ran the Desktop Chrome and Pixel 7 profiles sequentially. Mobile results reflect touch and viewport emulation on the same PC. They cannot establish performance on a mid-range phone.

An earlier delivery run stopped after a renderer crash during Windows memory pressure. It was excluded. The benchmark was restarted with tracing disabled. The host was shared with other programs, so repeat on dedicated hardware before treating these observations as release gates.

## Proposed release targets versus observations

The [design targets](raagone-design.md#performance-targets-and-measurement) require physical-device testing for the latency gates. Only the bundle check can be signed off independently of the reference phone.

| Proposed target                         | Observation                                                                   | Assessment                      |
| --------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------- |
| Initial JS ≤ 200 KB compressed          | 97,095 bytes at gzip level 9                                                  | Within budget                   |
| Local start p95 ≤ 500 ms                | 121.3 ms on mobile profile                                                    | Within target in emulation      |
| Offline warm navigation p95 ≤ 2 s       | 167.5 ms on mobile profile                                                    | Within target in emulation      |
| Queue move p95 < 100 ms at 1,000 tracks | 27.8 ms on mobile profile                                                     | Within target in emulation      |
| Zero automatic audio requests           | Zero requests on registering and restoring the test online source before Play | Observed for the tested fixture |

The release build measured before the rename contained one JS entry (314,833 bytes raw), CSS (16,925 bytes) and HTML (1,017 bytes). Their separately gzipped sizes total 102,479 bytes. The home artwork adds a 67,158-byte WebP. This artifact calculation excludes service worker installation, icons, manifest, headers and audio. Actual wire compression depends on hosting.

The baseline JS entry measured 96,787 gzip bytes. The additional 308 bytes leave substantial budget headroom. Route splitting would introduce extra requests and the offline worker would still precache those chunks. No new lazy-loading layer or search cache was justified by the measurements. The existing audio cache retains its configured size limit and eviction policy.

## Rendering bottleneck

The library, search and queue rendered every row. With 1,000 tracks the queue alone produced 20,118 document elements. The slowest search operations restored the broad result set. The change limits the shared track list to 50 rows per page while retaining the full catalog for matching, playback and ordering. Queue actions receive the absolute index. A new search starts on page one.

| Measurement               | Desktop before | Desktop after | Mobile before | Mobile after |
| ------------------------- | -------------: | ------------: | ------------: | -----------: |
| Library document elements |         17,151 |         1,025 |        17,151 |        1,025 |
| Search document elements  |         13,126 |           800 |        13,126 |          800 |
| Queue document elements   |         20,118 |         1,142 |        20,118 |        1,142 |
| Library JS heap, MiB      |          11.46 |          3.50 |         12.19 |         4.43 |
| Search JS heap, MiB       |           6.13 |          3.26 |          6.38 |         3.28 |
| Queue JS heap, MiB        |           8.03 |          3.53 |          8.26 |         3.55 |
| Search median, ms         |           34.2 |          13.9 |          33.5 |         14.0 |
| Search p95, ms            |          243.7 |          21.1 |         227.0 |         27.9 |
| Queue move p95, ms        |           74.9 |          15.5 |          88.2 |         27.8 |

The harness seeded 1,000 local records and two-second audio Blobs directly into IndexedDB, then reloaded the app. This measures use of a populated library. It excludes duplicate detection and import throughput. The Chrome DevTools Protocol sampled live JS heap after forced collection once per view. These readings exclude native audio buffers, disk storage and full process memory.

Each profile used 30 input changes cycling through one title match, 50 accent-insensitive artist matches and all 1,000 titles. Another 30 operations swapped the first two queue items. Both timers span DOM event dispatch through two animation frames and verify the result. Frame timing approximates UI latency. Percentiles use nearest rank. The single route samples varied with host load, so the comparison emphasizes repeated interactions and element counts.

## Playback and offline use

| Measured metric                            |      Desktop | Mobile profile |
| ------------------------------------------ | -----------: | -------------: |
| Local start median / p95, ms               | 53.0 / 236.8 |   79.1 / 121.3 |
| Offline navigation median / p95, ms        |  60.2 / 87.3 |  107.4 / 167.5 |
| Cached start median / max, ms              |  33.9 / 51.5 |    30.9 / 76.2 |
| Warm cache hits                            |        10/10 |          10/10 |
| Additional audio requests across warm hits |            0 |              0 |

Local starts alternate between two imported 5,000,044-byte WAVs in a warm library over 30 selections per profile. Timing runs from pointer-down to the media element's first `playing` event. It excludes speaker and Bluetooth output latency. Each profile also ran 30 offline reloads from navigation start to an enabled library track button with those two files.

For cache testing, the online fixture remained reachable. Each profile first verified zero audio requests before download, downloaded 336,044 payload bytes once with consent, then reloaded and played the saved track ten times. Each play resolved to a Blob URL. Cache hit rate here applies to a retained, eligible file. Eviction, permission changes and cold starts differ.

## Progressive playback

The desktop delivery harness uses a fresh context per trial with service workers blocked, a 42-second synthesized WAV, fixed browser connection hints, paced 2 KiB writes and one HEAD before playback. The constrained profile adds 150 ms per response at a nominal 20 KiB/s. The fast profile uses 35 ms and 320 KiB/s. Timing begins on click. Payload is the sum of server body bytes written through pause, approximately two seconds after the first `playing` event. This excludes headers and can include buffered or repeated data. Carrier totals remain unknown.

All six constrained baseline trials emitted at least 32 progress events before a second media load at about 12.2 s. The second GET started at byte 196,608 even though the fixture had written at least 223,232 bytes. The retry was re-requesting part of the same range.

The player now checks for recent progress at the first 12-second deadline. It grants at most three extra seconds if the current source reported progress in the preceding second. A silent stall, a retry and Dead-Zone Handoff keep the original deadline. A server delivering unusable data could now delay recovery by three seconds. The one-reload cap remains.

Each value below is the median of three trials before and three after the deadline change. The two constrained presets used different encodings of the same tone.

| Profile               | Selected kbps | First playing before → after, ms | Payload before → after, bytes | GETs before → after |
| --------------------- | ------------: | -------------------------------: | ----------------------------: | ------------------: |
| Constrained Automatic |            64 |                  14,013 → 12,458 |             294,912 → 268,288 |               2 → 1 |
| Constrained High      |           256 |                  14,012 → 12,485 |             294,912 → 268,288 |               2 → 1 |
| Fast Automatic        |           256 |                    1,846 → 1,842 |             518,144 → 507,904 |               1 → 1 |

Constrained Automatic saved 26,624 bytes (9.0%) in this window. Startup remained slow. The fast-profile difference is too small to attribute to the change. All 18 trials recorded zero post-start waiting episodes and zero milliseconds of rebuffering during the short observation window. Startup delay is reported separately. Neither bitrate selection nor these short samples establish uninterrupted full-track streaming on a constrained network.

## Continuous playback

One real-time desktop run repeated two local WAVs of 19 and 21 seconds for 600.01 seconds. The test started its clock after the first playing event, rotated through Queue, Library, Settings and Home every 30 seconds, and collected 21 heap samples including the initial sample.

| Wall seconds | Completed tracks | Media seconds | JS heap after GC, MiB |
| -----------: | ---------------: | ------------: | --------------------: |
|         0.01 |                0 |             0 |                  3.46 |
|       120.01 |                5 |        119.24 |                  3.88 |
|       240.01 |               11 |        238.76 |                  4.11 |
|       300.02 |               14 |        298.53 |                  4.13 |
|       480.01 |               23 |        477.72 |                  4.18 |
|       600.01 |               29 |        597.07 |                  4.20 |

The player was still playing at the end. Completed durations plus the current media position accounted for 99.5% of wall time, above the test's 95% floor. No media or page errors occurred. There were zero recorded mid-track waiting intervals (0 ms) and one live object URL at each sample. The 2.94-second difference includes transitions and clock effects. This test cannot establish gapless playback or detect every audible glitch.

Post-GC heap peaked at 4.22 MiB. It grew 0.74 MiB overall and 0.07 MiB in the last five minutes. Sampling forces collection and can affect timing. Local verification also ran during the first minute. A single ten-minute run cannot rule out slower leaks. Follow up with a longer physical-phone run covering screen lock, backgrounding, real codecs and memory pressure.

## Reliability checks

The functional Chrome suite passed 52 cases on its first run. Two new pagination checks had an incorrect expected count. The substring search matched 19 titles including Song 93, while the test expected 11. Both corrected cases passed on a targeted rerun. The two opt-in delivery entries were skipped in the ordinary suite. The paired desktop measurements above ran separately.

- Desktop and mobile scenarios cover layout width, keyboard navigation, favorites, result pagination, moving an item across a page boundary and deleting the last row on a page. Forty rapid queue changes followed by navigation left the requested track playing and advancing.
- Paced loopback playback, interrupted media, cancelled downloads, offline fallback, deferred queue recovery and reconnect were exercised with synthetic audio.
- Quota failures were injected at storage operations. Tests cover avoiding partial library records, preserving temporary playback, rejecting incomplete downloads and evicting saved audio. These tests did not fill the host disk.
- Metadata tests include an invalid ID3 frame length, controls in tags, malformed playlist JSON, and an invalid audio header. A truncated WAV with a recognized header exercises decoder failure and recovery.
- A valid worker update preserved a playlist and downloaded audio through an offline reload. A mismatched shell was rejected and the previous shell remained usable.
- The 78 passing unit tests include two simulated hours of controller time. Forty fake one-minute sources cycled three times with five-second timeline updates. The test checked the 30-item history limit, one live source at peak and zero after disposal. This simulation does not exercise a browser decoder or measure elapsed battery life.

## Reproduction

Run in a clean local checkout with Node 24, locked dependencies and the selected browser installed. Use a single worker and avoid running unrelated workloads during measurement. The timing tests are separate from routine correctness checks.

```powershell
$env:RAAGONE_TEST_BROWSER_CHANNEL = 'chrome'
$env:RAAGONE_BASE_PATH = '/RaagOne/'
npm run build
node tests/performance/bundle.mjs
npm run test:perf -- --grep-invert continuous
$env:RAAGONE_DELIVERY_BENCH = '1'
npm run test:e2e -- --project=desktop --workers=1 --trace=off -g "measures controlled delivery"
Remove-Item Env:RAAGONE_DELIVERY_BENCH
npm run test:perf -- --project=desktop -g continuous
npm run test:e2e -- --workers=1
```

For comparison, use a separate checkout at the baseline revision with the same benchmark files, performance configuration, npm script and delivery instrumentation. Keep the baseline application code intact. The optional `RAAGONE_SOAK_SECONDS` setting accepts 60 to 7,200 seconds.
