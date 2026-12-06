import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { MAX_AI_MEDIA_BASE64 } from '@/constants/uploads';

type ImageFormat = 'jpeg' | 'png';

/**
 * Reads a picked image as a data URL. We resize it first so vision requests stay
 * small; callers can try the other format if a provider misreads one.
 */
export async function imageToDataUrl(
  uri: string,
  format: ImageFormat = 'jpeg'
): Promise<string | null> {
  const saveFormat = format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG;
  try {
    // Always re-encode instead of sending the original with its metadata.
    const context = ImageManipulator.manipulate(uri, { maxWidth: 1200, maxHeight: 1800 });
    try {
      const rendered = await context.renderAsync();
      try {
        const image = await rendered.saveAsync({ compress: 0.78, format: saveFormat, base64: true });
        if (Platform.OS !== 'web') {
          try { await new File(image.uri).delete(); } catch { /* Cache eviction is best-effort. */ }
        }
        return image.base64 && image.base64.length <= MAX_AI_MEDIA_BASE64
          ? `data:image/${format};base64,${image.base64}`
          : null;
      } finally {
        rendered.release();
      }
    } finally {
      context.release();
    }
  } catch {
    return null;
  }
}
