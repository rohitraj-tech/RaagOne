# PulseLite product and architecture design

Status: proposed design for review. Performance numbers and phase gates are targets, not measured results. Each implementation phase requires separate approval.

## Product and MVP

PulseLite is an original, privacy-focused music player for people who want responsive playback with limited connectivity and a configurable data budget. It is a responsive, installable web app built with React, strict TypeScript and Vite. GitHub hosts source and automation, and GitHub Pages serves the static application. The MVP has no application backend or user accounts.

Core journeys:

1. Add user-owned audio files or an explicitly authorized direct HTTPS audio URL, view the library, and play, pause, seek and navigate tracks.
2. Build and reorder a queue containing local tracks, downloaded authorized tracks and online-only tracks. View which items are ready offline.
3. Configure Data Passport with a budget, reset period and warning threshold. See estimated usage, choose whether to continue over budget, and download deliberately.
4. Prepare a queue for travel, disconnect, reopen the installed app and play available items. When an item is unavailable, show why and offer skip or retry without silently consuming data.
5. Remove tracks and local downloads, inspect storage usage and clear locally stored data.

MVP requirements:

- Provide keyboard-accessible controls, clear loading and error states, and layouts usable at phone and desktop widths. Use an original visual identity and licensed or original assets.
- Persist library metadata, queue order, preferences, budget ledger and offline audio on the device. Audio added from a file must be copied into local storage to survive a restart. A failed copy must be visible.
- Accept direct HTTPS audio only when the user confirms authorization. Playback and downloads depend on source permissions, browser format support and CORS where fetch access is required. Reject unsupported schemes and credential-bearing URLs.
- A download becomes offline-ready only after the complete response is successfully stored and verified for expected size when provided. Interrupted or failed downloads never appear ready. Cancellation and deletion release partial data.
- Warn before a download whose known size would exceed the remaining budget. For an unknown size, show that cost is unknown and require an explicit choice. Playback over budget requires an explicit per-session override, with offline items still available.
- No automatic download, background prefetch, tracking, account creation or analytics. Remote sources can observe the user's network request and IP address.

Outside MVP are catalog search, recommendations, social features, DRM, restricted stream extraction, transcoding, cross-device sync and a hosted audio service.

## Data Passport semantics

The budget is a user-selected number of bytes per local calendar day or month, with reset based on the device's local time. The UI displays the period, reset date, estimated usage and remaining budget. A change of time zone or device clock affects the local period. Previous periods remain distinguishable by their period key.

Count bytes actually read by application-managed download fetches, including retries and failed or cancelled transfers. Commit incremental ledger updates so a restart does not discard completed accounting. For browser-managed streaming, transferred byte counts are not reliably available, and range retries, buffering, cache and source behavior can change actual usage. Show an estimate only when a trustworthy source size and duration support one, identify its uncertainty, and otherwise show usage as unknown. Network overhead and requests outside the app's control are excluded. This is an advisory budget, not a guaranteed network cap. Do not claim total usage is exact. Offline local playback adds zero app-requested network audio bytes.

Downloads check the budget during transfer and stop at the limit unless the user has explicitly overridden it. For online playback, check before starting each track. Browser buffering can cross the threshold after playback begins. Persist override choice only for the current session, and never treat connectivity detection alone as proof that a request will succeed.

## Dead-Zone Handoff

Queue entries retain their order and reference a track independently of its current availability. Before travel, show ready, online-only, downloading or failed per item and an overall ready count. A local original or completed download is eligible for offline playback. For a remote track with a completed local copy, always choose the local copy first. When offline or an online request fails, keep the queue intact, mark the item unavailable and let the user retry or skip. When connectivity returns, retry only on user action. During an active remote track, a network loss may interrupt playback after buffered audio ends. Offer a local copy if one exists and resume at the prior position where supported, otherwise show retry and skip.

## Architecture and boundaries

```mermaid
flowchart TD
 UI[React UI and accessible controls] --> App[Application services]
 App --> Queue[Queue and handoff]
 App --> Budget[Data Passport]
 App --> Library[Library and downloads]
 Queue --> Player[Playback controller]
 Player --> Audio[HTML audio element]
 Library --> Store[IndexedDB repositories]
 Budget --> Store
 Queue --> Store
 Library --> Remote[Authorized HTTPS source]
 Player --> Remote
 Player --> Store
 SW[Service worker] --> Shell[Versioned app shell cache]
```

Domain models and pure queue, budget and availability rules have no React or browser dependencies. Application services coordinate use cases and expose typed results. Infrastructure adapters own IndexedDB transactions, fetch, storage estimates and audio element events. React renders state and invokes services. The service worker caches the versioned app shell for offline startup and does not cache arbitrary audio requests. Keeping audio downloads in IndexedDB gives one explicit owner for download state and deletion, at the cost of browser quota and potentially large local reads. Store a completed Blob and play it using an object URL, revoking the URL after the player releases it. Validate large-file memory behavior on target devices before committing to file size limits.

Playback pipeline: user action selects queue entry → resolve completed local copy first → otherwise check budget and authorization → set the audio source and call play → translate audio events into loading, playing, paused, ended and error states → persist position periodically and on meaningful transitions → on ended, advance in queue order. A rejected play promise, unsupported codec, network failure or deleted local Blob becomes a recoverable visible error. Seek only when the media exposes a seekable range. Browser autoplay restrictions and background playback vary by platform.

The downloader uses CORS-readable fetch responses and counts streamed chunks as received. It validates response status and handles abort, storage quota and missing content length. Persist temporary chunks and download state under a unique attempt ID, then atomically mark the completed asset ready only after validation. Clean abandoned attempts on startup. Retrying creates a fresh attempt and counts all new bytes. Multiple tabs must use an IndexedDB lease with expiry for each download and budget ledger updates must use read-write transactions. Playback state is per tab in MVP, with a visible indication if another tab is active where feasible.

## Local data model

All IDs are opaque locally generated identifiers. IndexedDB schema versions and migrations are explicit. Foreign references are validated by application services.

| Store | Fields and invariants |
| --- | --- |
| tracks | id, title, artist optional, duration optional, source type, authorized URL optional, createdAt. URLs are private local data. |
| assets | id, trackId, origin local-file or download, Blob, byteLength, status. Only complete records qualify for offline playback. |
| downloadAttempts | id, trackId, state, receivedBytes, chunk references, startedAt, lease owner and expiry. Incomplete attempts are never playable. |
| chunks | attemptId, sequence, Blob. Deleted after successful assembly or cleanup. |
| queue | singleton revision, ordered entries with stable entryId and trackId, current entry and playback position. Duplicate tracks are allowed. |
| settings | budget bytes, daily or monthly period, warning threshold, preferences and schema version. |
| budgetLedger | period key, measured download bytes, estimated streaming bytes and unknown-usage flag. Store measured and estimated values separately. |

Deletion of a track removes its queue references and local assets in a transaction where possible. Storage quota failures preserve prior committed library data and prompt the user to free space. Detect missing assets after browser eviction and update availability. Request persistent storage only when the user opts to save offline audio, and handle denial. IndexedDB storage is best-effort unless persistence is granted, and users can still clear it. [MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

## Threat model

Assets are local audio, listening history, queue, source URLs and settings. Trust boundaries include untrusted files and metadata, remote audio hosts, browser storage, dependencies and the GitHub build pipeline.

| Threat | MVP control |
| --- | --- |
| Malicious metadata or URL causes script injection | Render metadata as text, validate HTTPS URLs, avoid HTML injection and test hostile strings. |
| Private URLs or usage leak | Keep data local, avoid analytics and sensitive logs, never embed secrets. Warn that remote hosts receive requests. |
| Host changes content, sends huge responses or denies CORS | Validate response status and type where available, cap user-configurable download size, stop on quota or budget, surface errors. CORS cannot be bypassed. |
| Offline storage exhaustion or eviction | Estimate storage, confirm large downloads, handle quota errors and clean partial attempts. |
| Compromised dependency or workflow | Review lockfile changes, minimize dependencies, pin actions to full commit SHAs, use least-privilege workflow permissions and review dependency alerts. |
| Service worker serves stale or compromised assets | Version shell caches, test update and rollback, serve over HTTPS and review build artifacts. |
| Concurrent tabs corrupt state | IndexedDB transactions, revision checks and expiring download leases. |

Static hosting limits response-header control. Assess an appropriate Content Security Policy deliverable through a meta tag and its limitations during implementation, including allowed audio hosts and Blob playback. Do not place credentials in URLs, client code or repository files.

## Performance targets and measurement

Proposed release gates, subject to device and source validation:

- Local track start within 500 ms at p95 from play action to audio playing on a mid-range reference phone, warm app and a 5 MB supported file, over 30 trials.
- Offline warm app usable within 2 seconds at p95 on the same device over 30 trials. Measure from navigation start to interactive library controls.
- Initial production JavaScript at most 200 KB compressed, excluding audio. Measure the built artifacts with the chosen compression documented.
- No automatic audio transfer on launch. Measure network requests in a clean browser session and after offline restart.
- Queue operations stay under 100 ms at p95 for 1,000 entries on the reference device, measured over 30 operations.

Record device, OS, browser, network conditions, sample size, cache state and tooling with each result. Remote playback startup depends on source and network, so report it separately without a universal release guarantee. Define reference hardware and representative formats before measuring.

## Scaling and trade-offs

IndexedDB and static hosting minimize operational complexity and support local-first privacy, but storage capacity, codec support and background execution vary by browser. Use indexes and paginated or virtualized library views when measurements justify them. Keep storage and source adapters behind typed interfaces to permit future providers or optional sync without changing domain rules. A future backend requires a separately approved design for identity, authorization, privacy, cost and operations. GitHub Pages serves the app shell, while authorized audio remains with its source or on-device. Reassess hosting capacity and Pages limits as traffic grows. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## Testing and deployment

- Unit test budget periods, threshold and overrides, queue resolution, duplicate entries, URL validation and state transitions including clock changes.
- Integration test IndexedDB migrations, transactional cleanup, quota and interrupted downloads, concurrent leases and byte accounting with controlled responses. Test player adapters with media events and failures.
- E2E test import, playback, queue reorder, offline reload, mixed-source handoff, download failure, budget warning, skip and recovery. Run desktop and mobile browser profiles, and manually validate installation, background playback, eviction and offline behavior on supported physical devices.
- Pull requests run install from lockfile, lint, strict type checking, unit and integration tests, production build and browser E2E tests. Audit dependencies and review security alerts. Document any unavailable checks accurately.
- A GitHub Actions Pages workflow builds a versioned static artifact with the correct Vite base path, deploys through the Pages environment after explicit approval, and smoke-tests the published base path, service worker scope and offline shell. Keep prior artifacts or commits available for rollback and test service worker updates. Deployment requires approval. [GitHub custom Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Phases and acceptance criteria

Each phase begins only after explicit approval and ends with a reviewable change, relevant checks and a progress update.

1. **Foundation** — Vite, React, strict TypeScript, accessible responsive shell, lint and test tooling, app manifest and offline shell. CI builds under the intended Pages base path. Acceptance: checks pass, shell reloads offline after initial visit, and install behavior is documented for tested browsers.
2. **Local library and playback** — import authorized files, persist metadata and audio, controls, queue and recovery. Acceptance: a local track plays and seeks after reload and offline, queue order persists, and quota and unsupported formats produce actionable errors.
3. **Authorized remote sources and Data Passport** — direct URL playback, budget settings, estimates and ledger. Acceptance: authorization and scheme checks work, period resets and warning/override behavior pass tests, and unknown usage is clearly disclosed.
4. **Offline downloads and Dead-Zone Handoff** — explicit downloads, storage management and mixed queue. Acceptance: only complete copies show ready, interrupted and concurrent downloads remain consistent, and offline reload plays ready items with retry or skip for unavailable items.
5. **Release readiness** — physical-device validation, security review, performance measurement, CI and approved Pages deployment. Acceptance: documented test results meet agreed targets or record accepted exceptions, rollback works, and deployment receives explicit approval.

## Unresolved assumptions and decisions

- Target browsers, OS versions, reference devices and supported audio formats need agreement and device testing.
- Default budget, warning threshold, maximum download size and period reset behavior need product approval. The proposed daily/monthly local-time behavior is a starting point.
- Confirm whether unknown streaming cost should be permitted with explicit consent and whether an estimate based on duration and file size is sufficiently useful.
- Decide source authorization wording and whether direct URL query strings may contain private tokens. Current proposal rejects URL credentials but cannot reliably identify tokens embedded in query strings.
- Confirm licensing and provenance of any bundled sample audio. The default design ships none.
- Confirm repository name, Pages base path, release branch, environment approval owner and open-source license before deployment.
- Validate large Blob assembly and memory limits across supported browsers, as well as storage eviction and mobile background audio. Adapt storage strategy if device tests require it.
- Define intended behavior for removing currently playing audio and for multiple tabs competing for playback before implementation.
