# YouTube search and playback

Open **Search → Search on YouTube**. Read the privacy notice and agree to the YouTube terms to enable the panel. Search by song or artist with a website-restricted YouTube Data API key. An HTTPS YouTube watch link or `youtu.be` share link can open a video without a key. The embedded player only plays videos YouTube makes available for embedding in your region and browser.

## Configure a browser key

1. In your [Google Cloud project](https://console.cloud.google.com/apis/dashboard), enable **YouTube Data API v3**.
2. In **Credentials**, create a key with **Websites** application restrictions and **YouTube Data API v3** as its only API restriction. Allow the Pages origin `https://rohitraj-tech.github.io/*` for the hosted app. For local testing, allow your local development or preview origin separately. Browsers usually send only the origin as the referrer on cross-origin requests.
3. Enter the restricted key in the YouTube Search panel. Keep it out of Git, build-time variables and messages. RaagOne does not ship a shared key. YouTube applies quota to the key's Google Cloud project.

See [Google's key restriction guide](https://cloud.google.com/docs/authentication/api-keys#restricting-api-keys) and [YouTube search filters](https://developers.google.com/youtube/v3/docs/search/list).

## Playback and privacy

RaagOne uses YouTube API Services for this feature. Search requests send the submitted query and key directly to Google. Opening a player sends the selected video ID and website origin to YouTube. Google receives network and player information when you use these services. Use of this feature is subject to the [YouTube Terms of Service](https://www.youtube.com/t/terms) and the [Google Privacy Policy](https://policies.google.com/privacy).

RaagOne keeps the key, query and results in memory while the panel is open. Close the panel, leave Search or withdraw agreement to clear them. Your library and audio files stay separate. The app fetches metadata on submission and loads the official privacy-enhanced player only when you select a result. YouTube controls stream quality and consumption. The Data Passport estimate does not include YouTube traffic.

The YouTube player pauses RaagOne library audio when opened. Starting library playback closes the embed. The YouTube player unloads when you leave Search or hide the tab. YouTube items cannot be added to the local queue, cached or downloaded in RaagOne. File playback and the offline library continue to work with the search panel closed.

If YouTube declines playback, use **Watch on YouTube** to try the video on its source site. A missing key, a referrer restriction, exhausted quota or an offline connection can prevent a search.
