import { SourceLoadError, type AudioSource } from '../player/model';

export const audioTypes = {
  'audio/mpeg': 'MP3',
  'audio/aac': 'AAC',
  'audio/flac': 'FLAC',
  'audio/wav': 'WAV',
  'audio/ogg; codecs="opus"': 'Opus (Ogg)',
  'audio/ogg; codecs="vorbis"': 'Vorbis (Ogg)',
  'audio/mp4; codecs="mp4a.40.2"': 'AAC (M4A)',
  'audio/webm; codecs="opus"': 'Opus (WebM)',
} as const;
export type AudioType = keyof typeof audioTypes;

export interface AudioVariant {
  url: string;
  type: AudioType;
  bitrateKbps: number;
}

export interface OnlineSource {
  authorization: 'user-confirmed';
  variants: readonly AudioVariant[];
  offlineAllowed?: boolean;
}

export const presets = {
  auto: 'Automatic',
  saver: 'Data saver',
  standard: 'Standard',
  high: 'High quality',
} as const;
export type QualityPreset = keyof typeof presets;
type ConnectionHints = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  type?: string;
};

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

export function validateOnlineSource(
  variants: readonly AudioVariant[],
  authorized: boolean,
  appOrigin: string,
): OnlineSource {
  if (!authorized)
    throw new Error('Confirm you have permission to play these audio files.');
  if (!variants.length || variants.length > 8)
    throw new Error('Add between one and eight bitrate variants.');
  const urls = new Set<string>();
  const clean = variants.map((variant) => {
    const value = variant.url.trim();
    // URL() tolerates missing slashes, backslashes and invisible characters.
    // Reject ambiguous input before it can be normalized to a different target.
    if (
      !/^https?:\/\/[^/\\]/i.test(value) ||
      /[\s\p{Cc}\p{Cf}\\?#]/u.test(value) ||
      value.length > 2048
    )
      throw new Error('Use a valid direct audio URL.');
    const url = new URL(value);
    const localDevelopment =
      url.protocol === 'http:' &&
      loopback.has(url.hostname) &&
      loopback.has(new URL(appOrigin).hostname);
    if (
      (url.protocol !== 'https:' && !localDevelopment) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        'Use direct HTTPS URLs without credentials, query strings, or fragments.',
      );
    }
    if (
      !Object.hasOwn(audioTypes, variant.type) ||
      !Number.isInteger(variant.bitrateKbps) ||
      variant.bitrateKbps < 8 ||
      variant.bitrateKbps > 10000
    ) {
      throw new Error(
        'Choose an audio format and a bitrate from 8 to 10,000 kbps.',
      );
    }
    if (urls.has(url.href))
      throw new Error('Each bitrate variant needs a different URL.');
    urls.add(url.href);
    return {
      type: variant.type,
      bitrateKbps: variant.bitrateKbps,
      url: url.href,
    };
  });
  return { authorization: 'user-confirmed', variants: clean };
}

function maximumBitrate(
  preset: QualityPreset,
  connection?: ConnectionHints,
): number {
  if (preset === 'saver') return 64;
  if (preset === 'standard') return 128;
  if (preset === 'high') return Infinity;
  if (connection?.saveData || connection?.effectiveType?.endsWith('2g'))
    return 64;
  if (connection?.effectiveType === '3g') return 96;
  // Reserve bandwidth for browser buffering and other traffic.
  const downlink = connection?.downlink;
  return downlink && downlink > 0
    ? Math.min(256, Math.max(64, downlink * 250))
    : 96;
}

export function chooseVariant(
  variants: readonly AudioVariant[],
  preset: QualityPreset,
  canPlay: (type: string) => string,
  connection?: ConnectionHints,
): AudioVariant | undefined {
  const compatible = variants
    .filter(({ type }) => Boolean(canPlay(type)))
    .sort((a, b) => a.bitrateKbps - b.bitrateKbps);
  const limit = maximumBitrate(preset, connection);
  return (
    compatible.filter(({ bitrateKbps }) => bitrateKbps <= limit).at(-1) ??
    compatible[0]
  );
}

export function networkHints(network: Navigator): ConnectionHints | undefined {
  return (network as Navigator & { connection?: ConnectionHints }).connection;
}

export function isMetered(connection?: ConnectionHints): boolean {
  return Boolean(
    connection?.saveData ||
    connection?.type === 'cellular' ||
    connection?.effectiveType?.endsWith('2g') ||
    connection?.effectiveType === '3g',
  );
}

function mime(type: string): string {
  const base = type.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return base === 'audio/x-wav'
    ? 'audio/wav'
    : base === 'audio/x-flac'
      ? 'audio/flac'
      : base;
}

export function matchingAudioResponse(
  variant: AudioVariant,
  actual: string,
): boolean {
  return mime(actual) === mime(variant.type);
}

export async function prepareOnlineAudio(
  source: OnlineSource,
  options: {
    preset: QualityPreset;
    canPlay: (type: string) => string;
    connection: ConnectionHints | undefined;
    signal: AbortSignal;
    appOrigin: string;
    beforeRequest?: () => Promise<void>;
    resolveSaved?: () => Promise<AudioSource | null>;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<AudioSource> {
  const validated = validateOnlineSource(
    source.variants,
    source.authorization === 'user-confirmed',
    options.appOrigin,
  );
  const variant = chooseVariant(
    validated.variants,
    options.preset,
    options.canPlay,
    options.connection,
  );
  if (!variant) throw new SourceLoadError('unsupported');

  const request = options.fetcher ?? fetch;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    options.signal.throwIfAborted();
    // Authorization can change between attempts. A refusal must not be
    // treated as a transient network error and retried.
    if (options.beforeRequest) {
      await options.beforeRequest();
      options.signal.throwIfAborted();
    }
    let response: Response | undefined;
    try {
      response = await request(variant.url, {
        method: 'HEAD',
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([
          options.signal,
          AbortSignal.timeout(options.timeoutMs ?? 4500),
        ]),
      });
    } catch {
      // A network failure can race a successful save. Check for that copy
      // before retrying. Cancellation still takes priority below.
    }
    options.signal.throwIfAborted();
    if (options.resolveSaved) {
      const saved = await options.resolveSaved();
      if (options.signal.aborted) saved?.release();
      options.signal.throwIfAborted();
      if (saved) return saved;
    }
    if (!response) continue;
    if (response.ok) {
      const actual = response.headers.get('content-type') ?? '';
      if (
        !matchingAudioResponse(variant, actual) ||
        (/;\s*codecs\s*=/i.test(actual) && !options.canPlay(actual))
      )
        throw new SourceLoadError('unsupported');
      const byteLength = audioContentLength(response.headers);
      return {
        url: variant.url,
        bitrateKbps: variant.bitrateKbps,
        ...(byteLength === null ? {} : { byteLength }),
        release() {},
      };
    }
    if (response.status < 500 || attempt > 0)
      throw new SourceLoadError(
        response.status === 404 || response.status === 410
          ? 'remote-missing'
          : 'network',
      );
  }
  throw new SourceLoadError('network');
}

export function audioContentLength(headers: Headers): number | null {
  const value = headers.get('content-length') ?? '';
  const bytes = /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(bytes) ? bytes : null;
}
