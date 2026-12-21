import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';

// Browser network estimates can classify even a loopback fixture as metered.
// Fix only the hint. Offline transitions still use the real browser context.
export async function useUnmeteredConnection(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { type: 'wifi', effectiveType: '4g', saveData: false },
    });
  });
}

// Synthesize both audio-only variants locally. They contain the same 220 Hz tone.
export function wav(
  rate: number,
  bits: 8 | 16,
  durationSeconds: number,
): Buffer {
  const bytesPerSample = bits / 8;
  const samples = rate * durationSeconds;
  const result = Buffer.alloc(44 + samples * bytesPerSample);
  result.write('RIFF', 0);
  result.writeUInt32LE(result.length - 8, 4);
  result.write('WAVEfmt ', 8);
  result.writeUInt32LE(16, 16);
  result.writeUInt16LE(1, 20);
  result.writeUInt16LE(1, 22);
  result.writeUInt32LE(rate, 24);
  result.writeUInt32LE(rate * bytesPerSample, 28);
  result.writeUInt16LE(bytesPerSample, 32);
  result.writeUInt16LE(bits, 34);
  result.write('data', 36);
  result.writeUInt32LE(samples * bytesPerSample, 40);
  for (let sample = 0; sample < samples; sample++) {
    const wave = Math.sin((2 * Math.PI * 220 * sample) / rate);
    if (bits === 8) result.writeUInt8(128 + Math.round(wave * 12), 44 + sample);
    else result.writeInt16LE(Math.round(wave * 3000), 44 + sample * 2);
  }
  return result;
}

export function withTags(
  audio: Buffer,
  title: string,
  artist: string,
  album: string,
) {
  const fields = [
    ['INAM', title],
    ['IART', artist],
    ['IPRD', album],
  ] as const;
  const info = fields.map(([id, value]) => {
    const text = Buffer.from(value + '\0');
    const chunk = Buffer.alloc(8 + text.length + (text.length % 2));
    chunk.write(id);
    chunk.writeUInt32LE(text.length, 4);
    text.copy(chunk, 8);
    return chunk;
  });
  const header = Buffer.from('LIST    INFO');
  header.writeUInt32LE(
    4 + info.reduce((size, chunk) => size + chunk.length, 0),
    4,
  );
  // Both generated PCM fixtures have a 16-byte fmt chunk. Keep INFO before
  // the sample data so long tones fit the library's bounded metadata read.
  const buffer = Buffer.concat([
    audio.subarray(0, 36),
    header,
    ...info,
    audio.subarray(36),
  ]);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  return buffer;
}

export interface FixtureRequest {
  path: string;
  method: string | undefined;
  range: string | undefined;
  bytesWritten: number;
  closed: boolean;
  status: number | undefined;
}

export async function audioFixture({
  latencyMs,
  bytesPerSecond,
  durationSeconds = 42,
  unknownHead = false,
  interruptAfterBytes,
  stallRangeAfterBytes,
}: {
  latencyMs: number;
  bytesPerSecond: number;
  durationSeconds?: number;
  unknownHead?: boolean;
  interruptAfterBytes?: number;
  stallRangeAfterBytes?: number;
}) {
  const sounds = new Map([
    ['/economy.wav', wav(8000, 8, durationSeconds)],
    ['/high.wav', wav(16000, 16, durationSeconds)],
  ]);
  const requests: FixtureRequest[] = [];
  const activeMedia = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    const range = request.headers.range;
    const entry = {
      path,
      method: request.method,
      range,
      bytesWritten: 0,
      closed: false,
      status: undefined,
    } as FixtureRequest;
    requests.push(entry);
    if (request.method === 'GET') activeMedia.add(response);
    let timer: ReturnType<typeof setTimeout>;
    response.on('close', () => {
      activeMedia.delete(response);
      entry.closed = true;
      clearTimeout(timer);
    });
    timer = setTimeout(() => {
      const data = sounds.get(path);
      if (!data) {
        entry.status = 404;
        response.writeHead(404, { 'Access-Control-Allow-Origin': '*' }).end();
        return;
      }
      const start = range ? Number(/^bytes=(\d+)-/.exec(range)?.[1] ?? 0) : 0;
      const end = Math.min(
        data.length - 1,
        Number(/-(\d+)$/.exec(range ?? '')?.[1] ?? data.length - 1),
      );
      const headers: Record<string, string | number> = {
        'Content-Type': 'audio/wav',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      };
      if (unknownHead && request.method === 'HEAD')
        delete headers['Content-Length'];
      if (range)
        headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
      entry.status = range ? 206 : 200;
      response.writeHead(entry.status, headers);
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      function send(offset: number, target: ServerResponse) {
        if (target.destroyed || !data) return;
        // Leave native playback open while an explicit full-file save completes.
        if (
          range &&
          stallRangeAfterBytes !== undefined &&
          entry.bytesWritten >= stallRangeAfterBytes
        )
          return;
        if (
          interruptAfterBytes !== undefined &&
          entry.bytesWritten >= interruptAfterBytes
        ) {
          target.destroy();
          return;
        }
        const next = Math.min(offset + 2048, end + 1);
        const bytes = data.subarray(offset, next);
        entry.bytesWritten += bytes.length;
        if (next > end) target.end(bytes);
        else {
          target.write(bytes);
          timer = setTimeout(
            () => send(next, target),
            (1000 * bytes.length) / bytesPerSecond,
          );
        }
      }
      send(start, response);
    }, latencyMs);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    interruptMedia: () => {
      for (const response of activeMedia) response.destroy();
    },
    async close() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
