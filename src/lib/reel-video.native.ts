import { File } from 'expo-file-system';
import type { ImagePickerAsset } from 'expo-image-picker';
import { TurboModuleRegistry } from 'react-native';

import { MAX_AI_MEDIA_BYTES, REEL_TOO_LARGE, reelVideoBitrate, reelVideoMimeType } from '@/constants/uploads';

export const canCompressReelVideo = !!TurboModuleRegistry.get('Compressor');

export async function readReelVideo(asset: ImagePickerAsset, onCompress: () => void) {
  const file = new File(asset.uri);
  const size = file.size || asset.fileSize;
  const mime = reelVideoMimeType(asset.mimeType || file.type, asset.fileName || file.name)
    ?? reelVideoMimeType(null, asset.uri);
  if (!mime) throw new Error('Choose an MP4, MOV or WebM recording.');
  if (!size) throw new Error('Could not open that recording.');
  if (size <= MAX_AI_MEDIA_BYTES) return `data:${mime};base64,${await file.base64()}`;

  if (!canCompressReelVideo) {
    throw new Error('This preview can’t compress large videos. Open the installed Cineyra app and try again.');
  }
  onCompress();
  const { Video, getVideoMetaData } = await import('react-native-compressor');
  const duration = asset.duration ? asset.duration / 1000 : (await getVideoMetaData(file.uri)).duration;
  // Keep the whole clip and its original audio; budget extra space for the audio track.
  // Android software encoders overshoot low bitrate targets at high resolution,
  // so longer clips start at 540p, where a 34-second reel lands around 2.3 MB.
  const attempts: [number, number][] = duration <= 20
    ? [[0.88, 960], [0.72, 720], [0.56, 540], [0.4, 360]]
    : [[0.56, 540], [0.4, 360]];
  for (const [sizeMargin, maxSize] of attempts) {
    const uri = await Video.compress(file.uri, {
      bitrate: reelVideoBitrate(duration, 160_000, sizeMargin),
      compressionMethod: 'manual',
      maxSize,
      stripAudio: false,
    });
    const compressed = new File(uri);
    try {
      const base64 = await compressed.base64();
      if (Math.floor(base64.length * 0.75) <= MAX_AI_MEDIA_BYTES) {
        return `data:video/mp4;base64,${base64}`;
      }
    } finally {
      if (compressed.uri !== file.uri) {
        try { compressed.delete(); } catch { /* A temporary cache file can be evicted later. */ }
      }
    }
  }
  throw new Error(REEL_TOO_LARGE);
}
