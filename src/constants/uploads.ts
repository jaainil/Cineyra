// A 3 MiB file is 4 MiB after base64 encoding, leaving room for JSON below
// Vercel's default 4.5 MB request limit.
export const MAX_AI_MEDIA_BYTES = 3 * 1024 * 1024;
export const MAX_AI_MEDIA_BASE64 = 4 * Math.ceil(MAX_AI_MEDIA_BYTES / 3);
export const AI_MEDIA_LIMIT_LABEL = '3 MB';
export const AI_MEDIA_REQUEST_TIMEOUT_MS = 55_000;
export const REEL_TOO_LARGE = 'This recording is too large to prepare. Trim it to the part with the films, then try again.';

export const videoContentTypes = {
  mp4: 'video/mp4',
  mov: 'video/mov',
  webm: 'video/webm',
} as const;

export function reelVideoMimeType(mimeType?: string | null, fileName?: string | null) {
  const mime = mimeType?.split(';')[0].trim().toLowerCase();
  if (mime === 'video/quicktime') return videoContentTypes.mov;
  const supported = Object.values(videoContentTypes).find((value) => value === mime);
  if (supported) return supported;
  // Android providers and browsers may omit the MIME type.
  const extension = fileName?.split(/[?#]/)[0].match(/\.(mp4|mov|webm)$/i)?.[1].toLowerCase();
  return extension ? videoContentTypes[extension as keyof typeof videoContentTypes] : undefined;
}

export function reelVideoBitrate(seconds: number, audioBitrate: number, sizeMargin: number) {
  const bitrate = Math.floor((MAX_AI_MEDIA_BYTES * 8 * sizeMargin) / seconds - audioBitrate);
  if (!Number.isFinite(bitrate) || seconds <= 0 || bitrate < 95_000) throw new Error(REEL_TOO_LARGE);
  return bitrate;
}
