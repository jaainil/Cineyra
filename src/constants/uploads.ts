// A 3 MiB file is 4 MiB after base64 encoding, leaving room for JSON below
// Vercel's default 4.5 MB request limit.
export const MAX_AI_MEDIA_BYTES = 3 * 1024 * 1024;
export const MAX_AI_MEDIA_BASE64 = 4 * Math.ceil(MAX_AI_MEDIA_BYTES / 3);
export const AI_MEDIA_LIMIT_LABEL = '3 MB';
