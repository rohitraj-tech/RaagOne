// Bound work before hashing or opening a transaction. Signatures identify a
// container only. The browser decoder still has to validate the entire stream.
export const maxImportBytes = 1024 ** 3;
export const maxImportFiles = 500;

export async function hasAudioHeader(file: File): Promise<boolean> {
  const extension = file.name.toLowerCase().split('.').pop();
  const type = file.type.split(';')[0];
  if (
    !file.name.includes('.') ||
    !file.size ||
    file.size > maxImportBytes ||
    (type &&
      !type.startsWith('audio/') &&
      ![
        'application/octet-stream',
        'application/ogg',
        'video/webm',
        'video/mp4',
      ].includes(type))
  )
    return false;

  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  const frame = bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0;
  switch (extension) {
    case 'wav':
    case 'wave':
      return /^(RIFF|RF64|RIFX)/.test(header) && header.slice(8, 12) === 'WAVE';
    case 'mp3':
    case 'mp2':
    case 'aac':
      return header.startsWith('ID3') || header.startsWith('ADIF') || frame;
    case 'flac':
      return header.startsWith('fLaC') || header.startsWith('ID3');
    case 'oga':
    case 'ogg':
    case 'opus':
      return header.startsWith('OggS');
    case 'm4a':
    case 'm4b':
    case 'mp4':
      return header.slice(4, 8) === 'ftyp';
    case 'webm':
    case 'weba':
      return header.startsWith('\x1a\x45\xdf\xa3');
    case 'aif':
    case 'aiff':
      return header.startsWith('FORM') && /^AIF[FC]/.test(header.slice(8));
    default:
      return false;
  }
}
