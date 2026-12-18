# Low-data audio delivery

Use **Music library → Add online audio** to register direct audio-only files you are authorized to play. Enter a format and bitrate for each available variant of the same track. PulseLite stores these descriptors locally. Local files continue through IndexedDB and Blob URLs. The delivery module does not upload local audio.

Online endpoints require HTTPS, an accessible CORS HEAD response, a matching audio content type, and CORS for native media requests. PulseLite rejects URL credentials, query strings, fragments, and redirects during the HEAD check. Local development allows HTTP for loopback to loopback. Use an authorized host that serves the same audio on HEAD and GET. The native media element controls GET and its redirect behavior.

Choose Automatic, Data saver, Standard, or High quality in Settings. PulseLite filters variants through the browser’s codec check. Automatic considers data-saving and connection hints where available and uses a conservative 96 kbps target otherwise. Data saver targets 64 kbps and Standard targets 128 kbps. When the target is below every compatible variant, PulseLite uses the lowest compatible bitrate. High quality uses the highest compatible bitrate. The player displays the selected bitrate. Selection happens before playback or when restarting a paused online source. Playback uses a single progressive representation. [Audio and video delivery](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Audio_and_video_delivery)

Adding, queuing and restoring online tracks is request-free. Playback sends a HEAD for the selected endpoint, then gives the direct URL to the existing HTML audio element. The browser handles HTTP ranges and reports which timestamps are seekable. Audio bytes stream through the browser media pipeline. Other variants and remote artwork are never prefetched. Exact device transfer totals and budget enforcement are outside this delivery phase. [HTTP range requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests)

Each HEAD attempt has a 4.5 second timeout. Connection errors and 5xx responses get one retry. Network failures or a continuous 12 second startup or buffering stall get one native media reload of the same representation. Pausing or switching cancels the pending HEAD and releases an obsolete native media request. Browser autoplay policy still applies. Use Play again if the browser blocks an automatic start.

## Controlled benchmark

Run with an installed test browser using `npm run test:e2e -- --project=desktop --workers=1 -g "measures controlled delivery"` and set `PULSELITE_DELIVERY_BENCH=1`. Set `PULSELITE_TEST_BROWSER_CHANNEL=chrome` to use installed Chrome. The fixture server synthesizes one 42-second tone at two WAV encoding rates, adds a fixed response delay and writes paced 2 KiB chunks. Each trial uses a fresh browser context. Connection hints are fixed inputs so selection is repeatable. The elapsed time is measured from the Play click to the browser’s first `playing` event. Transfer counts are media payload bytes written by the fixture through pause, about two seconds after first playback. They exclude headers and are not billed data. The benchmark also records subsequent `waiting` events.

Measured on Windows with Chrome 159.0.8154.59. Each row reports the median of three trials.

| Profile                   | Fixture delay and rate | Selected bitrate | First playing | Payload written | Media requests |
| ------------------------- | ---------------------- | ---------------- | ------------- | --------------- | -------------- |
| Constrained, Automatic    | 150 ms, 20 KiB/s       | 64 kbps          | 14.014 s      | 294,912 B       | 2              |
| Constrained, High quality | 150 ms, 20 KiB/s       | 256 kbps         | 14.012 s      | 294,912 B       | 2              |
| Fast, Automatic           | 35 ms, 320 KiB/s       | 256 kbps         | 1.449 s       | 542,720 B       | 1              |

Every trial made one HEAD request and recorded zero rebuffer events in the short playback window. On the constrained profile the lower bitrate produced no observable startup or short-window transfer advantage in this fixture. The results cover progressive WAV in Chrome on a paced loopback server. They do not measure mobile-network performance or longer listening sessions.
