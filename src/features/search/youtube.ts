export interface YouTubeVideo {
  id: string;
  title: string;
  channel?: string;
}

const videoId = /^[\w-]{11}$/;
const searchEndpoint = 'https://www.googleapis.com/youtube/v3/search';

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>;
}

export function youtubeVideoId(link: string): string | null {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.username || url.password || url.port)
      return null;
    const id =
      url.hostname === 'youtu.be'
        ? url.pathname.slice(1)
        : ['youtube.com', 'www.youtube.com'].includes(url.hostname) &&
            url.pathname === '/watch'
          ? url.searchParams.get('v')
          : null;
    return id && videoId.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function youtubeEmbedUrl(id: string): string {
  if (!videoId.test(id)) throw new Error('Invalid YouTube video ID.');
  return (
    'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1'
  );
}

export async function searchYouTube(
  query: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<YouTubeVideo[]> {
  const url = new URL(searchEndpoint);
  url.search = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    maxResults: '10',
    fields: 'items(id/videoId,snippet/title,snippet/channelTitle)',
    q: query,
  }).toString();
  const response = await fetch(url, {
    headers: { 'X-Goog-Api-Key': apiKey },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'strict-origin-when-cross-origin',
    signal,
  });
  if ([400, 401, 403, 429].includes(response.status)) {
    throw new Error(
      'YouTube rejected this search. Check the API key, website restriction and available quota.',
    );
  }
  if (!response.ok)
    throw new Error('YouTube search is unavailable. Try again.');
  const payload = asRecord((await response.json()) as unknown);
  if (!payload || !Array.isArray(payload.items))
    throw new Error('YouTube returned an unexpected search response.');

  const results = new Map<string, YouTubeVideo>();
  for (const item of payload.items as unknown[]) {
    const row = asRecord(item);
    const id = asRecord(row?.id)?.videoId;
    const snippet = asRecord(row?.snippet);
    if (
      typeof id !== 'string' ||
      !videoId.test(id) ||
      typeof snippet?.title !== 'string' ||
      !snippet.title.trim() ||
      results.has(id)
    )
      continue;

    const channel = snippet.channelTitle;
    results.set(id, {
      id,
      title: snippet.title.slice(0, 200),
      ...(typeof channel === 'string' && { channel: channel.slice(0, 120) }),
    });
    if (results.size === 10) break;
  }
  return [...results.values()];
}
