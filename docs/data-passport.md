# Data Passport

In **Settings**, set the available budget in decimal MB, the listening goal in minutes, and the preferred online quality. Zero MB is valid. Automatic bitrate reduction is off by default. The settings are stored in IndexedDB. The usage ledger belongs to the browser tab session and survives a reload when session storage is available. Changing the budget updates the allowance while preserving usage already recorded in that session.

## Planning and playback

Data Passport estimates online audio as bitrate in kbps × seconds × 125. It subtracts estimated streaming payload and measured download payload from the configured budget. It also subtracts a pending download reservation when deciding what fits. Both local and authorized saved playback reduce the remaining listening goal without adding any audio bytes.

The panel shows estimated consumption, remaining listening time and affordable variants for the current or next online-only track. The forecast assumes the remaining goal will be streamed at the displayed bitrate, so it can overestimate a mixed queue when later tracks are local or saved. After the goal is reached, further online starts are assessed against the next minute. Online play uses a saved copy first when one is available. The **Play offline-ready tracks** option lets users play only the saved tracks while keeping their relative queue order.

If an online variant exceeds the estimate, Data Passport checks for a lower compatible variant. It selects one automatically only with permission. Otherwise, users can choose a lower variant, explicitly override for one playback attempt, or cancel before PulseLite contacts the audio host. PulseLite pauses ordinary online playback near the estimated limit. Quality stays fixed for each playback attempt.

## Measurements

- **Estimated streaming** uses declared bitrate and observed playback progress. Seeking does not charge the skipped time. Browser read-ahead, retries, and other network overhead can differ from the estimate.
- **Measured download payload** counts audio bytes the app reads, including bytes read before cancellation or a failed download. A download that might exceed the budget checks for a reported file size before opening a body and asks for an override when needed.
- **Network transfer total** is marked unknown when online requests occur. Cross-origin timing can withhold transfer sizes, and payload bytes do not include all network traffic. Data Passport is a listening planner with estimated guardrails. Carrier usage can differ. [Resource Timing transfer size](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/transferSize)
