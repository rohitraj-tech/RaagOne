type Tags = { title?: string; artist?: string; album?: string };

const limit = 512 * 1024;
const maxTextBytes = 4096;
const id3Keys: Record<string, keyof Tags> = {
  TIT2: 'title',
  TPE1: 'artist',
  TALB: 'album',
};
const waveKeys: Record<string, keyof Tags> = {
  INAM: 'title',
  IART: 'artist',
  IPRD: 'album',
};

export function cleanText(value: string): string {
  // Strip control and bidi override characters while preserving normal Unicode text.
  return value
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim()
    .slice(0, 256);
}

function ascii(view: DataView, offset: number, size: number): string {
  let result = '';
  for (let i = 0; i < size; i += 1)
    result += String.fromCharCode(view.getUint8(offset + i));
  return result;
}

function synchsafe(view: DataView, offset: number): number {
  let result = 0;
  for (let i = 0; i < 4; i += 1) {
    const byte = view.getUint8(offset + i);
    if (byte > 127) return -1;
    result = (result << 7) | byte;
  }
  return result;
}

function decode(bytes: Uint8Array, encoding: string): string {
  try {
    return cleanText(
      new TextDecoder(encoding, { fatal: true })
        .decode(bytes)
        .split('\0', 1)[0] ?? '',
    );
  } catch {
    return '';
  }
}

function id3(view: DataView): Tags {
  const tags: Tags = {};
  const version = view.getUint8(3);
  // Skip extended headers and tag-wide unsynchronization. Metadata is optional.
  if ((version !== 3 && version !== 4) || view.getUint8(5) & 0xc0) return tags;
  const size = synchsafe(view, 6);
  if (size < 0 || size + 10 > view.byteLength) return tags;

  for (let offset = 10; offset + 10 <= size + 10;) {
    const key = id3Keys[ascii(view, offset, 4)];
    const length =
      version === 4 ? synchsafe(view, offset + 4) : view.getUint32(offset + 4);
    const body = offset + 10;
    if (length < 1 || body + length > size + 10) break;
    if (key && view.getUint8(offset + 9) === 0 && length <= maxTextBytes) {
      const mark = view.getUint8(body);
      const data = new Uint8Array(view.buffer, body + 1, length - 1);
      const encoding =
        mark === 1
          ? data[0] === 0xfe && data[1] === 0xff
            ? 'utf-16be'
            : data[0] === 0xff && data[1] === 0xfe
              ? 'utf-16le'
              : undefined
          : ['windows-1252', undefined, 'utf-16be', 'utf-8'][mark];
      const value = encoding ? decode(data, encoding) : '';
      if (value && !tags[key]) tags[key] = value;
    }
    offset = body + length;
  }
  return tags;
}

function wave(view: DataView): Tags {
  const tags: Tags = {};
  const end = Math.min(view.byteLength, view.getUint32(4, true) + 8);
  for (let chunk = 12; chunk + 8 <= end;) {
    const size = view.getUint32(chunk + 4, true);
    const body = chunk + 8;
    if (body + size > end) break;
    if (
      size >= 4 &&
      ascii(view, chunk, 4) === 'LIST' &&
      ascii(view, body, 4) === 'INFO'
    ) {
      for (let item = body + 4; item + 8 <= body + size;) {
        const length = view.getUint32(item + 4, true);
        const start = item + 8;
        if (start + length > body + size) break;
        const key = waveKeys[ascii(view, item, 4)];
        if (key && length <= maxTextBytes) {
          const bytes = new Uint8Array(view.buffer, start, length);
          const value = decode(bytes, 'utf-8') || decode(bytes, 'windows-1252');
          if (value && !tags[key]) tags[key] = value;
        }
        item = start + length + (length % 2);
      }
    }
    chunk = body + size + (size % 2);
  }
  return tags;
}

export async function readAudioMetadata(file: Blob): Promise<Tags> {
  const view = new DataView(await file.slice(0, limit).arrayBuffer());
  if (view.byteLength >= 10 && ascii(view, 0, 3) === 'ID3') return id3(view);
  if (
    view.byteLength >= 12 &&
    ascii(view, 0, 4) === 'RIFF' &&
    ascii(view, 8, 4) === 'WAVE'
  )
    return wave(view);
  return {};
}
