// Read only RIFF chunk headers. Audio samples are never loaded into JavaScript.
export async function wavDuration(file: Blob): Promise<number | undefined> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = (bytes: Uint8Array, start = 0) =>
    String.fromCharCode(...bytes.subarray(start, start + 4));
  if (tag(header) !== 'RIFF' || tag(header, 8) !== 'WAVE') return undefined;
  let bytesPerSecond = 0;
  let offset = 12;
  // Limit work on malformed files or files made up of many tiny chunks.
  for (let count = 0; count < 64 && offset + 8 <= file.size; count++) {
    const bytes = new Uint8Array(
      await file.slice(offset, offset + 8).arrayBuffer(),
    );
    const size = new DataView(bytes.buffer).getUint32(4, true);
    const start = offset + 8;
    if (start + size > file.size) return undefined;
    if (tag(bytes) === 'fmt ' && size >= 16) {
      const format = new DataView(
        await file.slice(start, start + 16).arrayBuffer(),
      );
      const encoding = format.getUint16(0, true);
      if (encoding !== 1 && encoding !== 3) return undefined;
      bytesPerSecond = format.getUint32(8, true);
    }
    if (tag(bytes) === 'data' && bytesPerSecond && size)
      return size / bytesPerSecond;
    offset = start + size + (size % 2);
  }
  return undefined;
}
