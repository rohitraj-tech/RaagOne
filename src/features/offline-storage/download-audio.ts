import {
  audioContentLength,
  matchingAudioResponse,
  type AudioVariant,
} from '../audio-sources/online-source';

export async function downloadAudio(
  variant: AudioVariant,
  {
    limit,
    signal,
    progress,
    expectedLength,
    onBytes,
    request = fetch,
  }: {
    limit: number;
    signal: AbortSignal;
    progress: (received: number, total: number) => void;
    expectedLength?: number;
    onBytes?: (bytes: number, complete: boolean) => void | Promise<void>;
    request?: typeof fetch;
  },
): Promise<Blob> {
  const idle = new AbortController();
  const combined = AbortSignal.any([idle.signal, signal]);
  let timeout: ReturnType<typeof setTimeout>;
  function renewDeadline() {
    clearTimeout(timeout);
    timeout = setTimeout(() => idle.abort(), 20_000);
  }
  renewDeadline();
  try {
    const response = await request(variant.url, {
      signal: combined,
      cache: 'no-store',
      credentials: 'omit',
      mode: 'cors',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (
      response.status !== 200 ||
      response.headers.has('content-range') ||
      !response.body ||
      !matchingAudioResponse(
        variant,
        response.headers.get('content-type') ?? '',
      )
    ) {
      throw new Error('The host did not provide a complete audio response.');
    }
    const total = audioContentLength(response.headers);
    if (total === null)
      throw new Error('The host must provide the complete audio file size.');
    if (expectedLength !== undefined && total !== expectedLength)
      throw new Error(
        'The audio size changed after Data Passport checked it. Try again.',
      );
    if (total > limit)
      throw new Error('This file exceeds the offline cache or per-file limit.');

    const reader = response.body.getReader();
    let complete = false;
    let received = 0;
    const parts: ArrayBuffer[] = [];
    try {
      progress(0, total);
      for (;;) {
        combined.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        renewDeadline();
        received += value.byteLength;
        await onBytes?.(value.byteLength, received === total);
        combined.throwIfAborted();
        if (received > total)
          throw new Error('The download exceeded the announced file size.');
        // Retain only bounded file bytes and never publish a Blob before EOF.
        parts.push(value.slice().buffer);
        progress(received, total);
      }
      combined.throwIfAborted();
      if (received !== total)
        throw new Error('The download ended before the complete file arrived.');
      complete = true;
      return new Blob(parts, { type: variant.type });
    } finally {
      if (!complete) void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } finally {
    clearTimeout(timeout!);
    idle.abort();
  }
}
