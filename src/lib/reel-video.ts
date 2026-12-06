import type { ImagePickerAsset } from 'expo-image-picker';

import { MAX_AI_MEDIA_BYTES, REEL_TOO_LARGE, reelVideoBitrate, reelVideoMimeType } from '@/constants/uploads';

export const canCompressReelVideo = true;

async function compressRecording(file: Blob): Promise<Blob> {
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat } =
    await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video) throw new Error('Could not find video in that recording.');
    const duration = await input.computeDuration(audio ? [video, audio] : [video]);
    const portrait = await video.getDisplayHeight() > await video.getDisplayWidth();

    // WebM works on browsers without an AAC encoder; MP4 covers browsers with H.264/AAC only.
    for (const format of [new WebMOutputFormat(), new Mp4OutputFormat()]) {
      const target = new BufferTarget();
      const output = new Output({ format, target });
      const conversion = await Conversion.init({
        input,
        output,
        tracks: 'primary',
        tags: {},
        video: {
          ...(portrait
            ? { width: Math.min(await video.getDisplayWidth(), 540) }
            : { height: Math.min(await video.getDisplayHeight(), 540) }),
          frameRate: 18,
          bitrate: reelVideoBitrate(duration, audio ? 80_000 : 0, 0.78),
        },
        audio: { numberOfChannels: 1, bitrate: 80_000 },
      });
      if (!conversion.isValid || !conversion.utilizedTracks.includes(video) ||
          (audio && !conversion.utilizedTracks.includes(audio))) continue;
      await conversion.execute();
      if (target.buffer && target.buffer.byteLength <= MAX_AI_MEDIA_BYTES) {
        return new Blob([target.buffer], { type: format.mimeType });
      }
      throw new Error(REEL_TOO_LARGE);
    }
    throw new Error('This browser can’t compress that recording with its audio. Try a shorter MP4 or use the mobile app.');
  } finally {
    input.dispose();
  }
}

export async function readReelVideo(asset: ImagePickerAsset, onCompress: () => void) {
  const file = asset.file;
  if (!file?.size) throw new Error('Could not open that recording.');
  const mime = reelVideoMimeType(file.type || asset.mimeType, file.name || asset.fileName);
  if (!mime) throw new Error('Choose an MP4, MOV or WebM recording.');

  let source: Blob = file.slice(0, file.size, mime);
  if (source.size > MAX_AI_MEDIA_BYTES) {
    onCompress();
    source = await compressRecording(source);
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result) : reject(new Error('Could not read that recording.'));
    reader.onerror = () => reject(new Error('Could not read that recording.'));
    reader.readAsDataURL(source);
  });
}
