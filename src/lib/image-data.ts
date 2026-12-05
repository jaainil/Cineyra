import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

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
    const manipulated = await manipulateAsync(
      uri,
      [{ resize: { width: 1000 } }],
      { compress: 0.78, format: saveFormat, base64: true }
    );
    if (manipulated.base64) return `data:image/${format};base64,${manipulated.base64}`;
  } catch {
    // Fall through to the raw file below.
  }

  try {
    if (Platform.OS === 'web') {
      const response = await fetch(uri);
      const blob = await response.blob();
      if (blob.size > 8 * 1024 ** 2) return null;
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }

    const file = new File(uri);
    if (file.size > 8 * 1024 ** 2) return null;
    const base64 = await file.base64();
    const extension = file.extension.replace('.', '').toLowerCase();
    const type = extension === 'jpg' ? 'jpeg' : extension || 'jpeg';
    return `data:image/${type};base64,${base64}`;
  } catch {
    return null;
  }
}
