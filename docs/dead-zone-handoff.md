# Dead-Zone Handoff

Open **Travel** to set a target in minutes, review your current queue and enable Handoff. Readiness compares saved listening time from your current position with the target. It counts the remaining part of the current saved track and each subsequent saved track once. The percentage is rounded down and capped at 100%.

RaagOne reads duration from PCM and float WAV headers at import where available and remembers durations reported by the player. A saved online copy without a known duration uses a size-and-bitrate estimate. Saved tracks with unknown duration are listed but contribute no minutes to the estimate. If storage cannot be inspected, readiness is shown as unknown. The planner identifies unavailable items and lets you queue saved alternatives outside the current queue.

Downloads are explicit. Online sources need separate permission for offline copies. Travel uses the same cache, progress, cancellation, metered-network settings, and Data Passport checks as the library.

## Playback and recovery

A browser offline event alone leaves the current track playing. Handoff reacts when a source fails, a local file is missing, or the native buffering deadline expires. If the active stream fails, Handoff first checks whether the current track was saved during playback. It tries that authorized copy once at the last known position. A user pause or track change cancels the lookup. If the copy is missing or fails to play, Handoff tries the remaining queue in order using only actual local files and authorized saved copies. Unavailable online items are deferred with their last playback positions. Missing local items are skipped. When the remaining queue contains no playable offline audio, the player stops and shows a status. [Browser connectivity hints](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine) [Media error codes](https://developer.mozilla.org/en-US/docs/Web/API/MediaError/code)

The deferred list and active Handoff policy are saved with the playback checkpoint. Once the browser reports a connection, **Restore deferred tracks to queue** appends them after the remaining queue without replacing the current track. If playback has stopped, **Resume deferred tracks** starts the first deferred item. Network problems on the next attempt return the player to the offline path. Handoff uses media, storage and browser connectivity signals, without location tracking or background recovery requests.
