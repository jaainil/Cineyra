import { requireOptionalNativeModule } from 'expo';

type TicketOcr = { recognizeText: (uri: string) => Promise<{ text: string }> };
const ocr = requireOptionalNativeModule<TicketOcr>('ExpoOcrKit');

export const ticketOcrAvailable = !!ocr;

export async function readTicketImage(uri: string): Promise<string> {
  if (!ocr) throw new Error('Image scanning requires the Cineyra development build.');
  return (await ocr.recognizeText(uri)).text;
}
