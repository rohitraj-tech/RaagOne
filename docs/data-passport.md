# Data Passport

In **Settings**, set the available budget in decimal MB, the listening goal in minutes, and the preferred online quality. Zero MB is valid. Automatic bitrate reduction is off by default. The settings are stored in IndexedDB. The default period is this tab session and survives reload when session storage is available. Daily and monthly periods use local calendar time and share usage across tabs in the same library. The panel shows the next reset. Changing the clock or time zone may select a different period. Returning to an earlier period restores its stored total. Switching to a new period does not erase previous records. Reset local data removes stored totals.

Set **Warn at** from 1 to 100 percent of the budget. The default is 100 percent. This threshold controls prompts and automatic quality adjustment. Remaining budget still shows the full allowance. A download whose host omits a HEAD length always requires a decision. Saving still requires a complete GET with a verified length. Changing the budget updates the allowance while preserving usage already recorded in that session.

## Planning and playback

Before starting a stream or automatically retrying, the player reads saved preferences even if a tab missed a change notification. Returning to the tab also refreshes settings. If a different tab finishes an authorized download while a warning is open, accepting the warning checks for that copy again before opening a network request.

Data Passport estimates online audio as bitrate in kbps × seconds × 125. It subtracts estimated streaming payload and measured download payload from the configured budget. It also subtracts a pending download reservation when deciding what fits. Both local and authorized saved playback reduce the remaining listening goal without adding any audio bytes.

The panel shows estimated consumption, remaining listening time and affordable variants for the current or next online-only track. The forecast assumes the remaining goal will be streamed at the displayed bitrate, so it can overestimate a mixed queue when later tracks are local or saved. After the goal is reached, further online starts are assessed against the next minute. Online play uses a saved copy first when one is available. The **Play offline-ready tracks** option lets users play only the saved tracks while keeping their relative queue order.

If an online variant exceeds the estimate, Data Passport checks for a lower compatible variant. It selects one automatically only with permission. Otherwise, users can choose a lower variant, explicitly override for one playback attempt, or cancel before RaagOne contacts the audio host. RaagOne pauses ordinary online playback near the estimated limit. Quality stays fixed for each playback attempt.

## Lowering the budget during a download

For transfers without an explicit override, the player checks the remaining allowance as it reads each chunk. If the outstanding file no longer fits the warning threshold, the reader stops and discards the incomplete copy. Payload already read stays in measured usage. Retry to review a new estimate or explicitly approve that transfer. An override ends with the transfer.

Each measured byte replaces one reserved byte until the reservation reaches zero. For example, after reading 0.25 MB of a 1 MB file, 0.75 MB remains reserved. The file still accounts for 1 MB. Changes from other tabs can arrive late. During a transfer the reader checks saved preferences on the first chunk after each 500 ms refresh interval and again on the final chunk. Storage latency, buffering and chunks already in transit can delay enforcement.

## Measurements

- **Estimated streaming** uses declared bitrate and observed playback progress. Seeking does not charge the skipped time. Browser read-ahead, retries, and other network overhead can differ from the estimate.
- **Measured download payload** counts audio bytes the app reads, including bytes read before cancellation or a failed download. Every download checks for a reported file size before opening a body and asks for an override when needed.
- **Shared usage** adds increments inside IndexedDB transactions. Concurrent playback, pending writes, abrupt tab closure and browser read-ahead can move actual usage beyond the estimate. Daily and monthly downloads run one at a time per library across tabs. The waiting tab can cancel. Once the previous transfer settles, the next request reads the saved settings and checks its cost against the updated ledger. An open budget prompt holds the download slot until answered, cancelled or closed. Separate tab sessions keep independent budgets. Native playback and its reservations can still overlap downloads.
- **Network transfer total** is marked unknown when online requests occur. Cross-origin timing can withhold transfer sizes, and payload bytes do not include all network traffic. Data Passport is a listening planner with estimated guardrails. Carrier usage can differ. [Resource Timing transfer size](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/transferSize)
