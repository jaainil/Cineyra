import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

export async function saveAccountExport(json: string) {
  if (!await isAvailableAsync()) throw new Error('File sharing is unavailable on this device.');

  const file = new File(Paths.cache, 'cineyra-export.json');
  file.create({ overwrite: true });
  try {
    await file.write(json);
    await shareAsync(file.uri, {
      dialogTitle: 'Save Cineyra data export',
      mimeType: 'application/json',
      UTI: 'public.json',
    });
  } finally {
    if (file.exists) file.delete();
  }
}
