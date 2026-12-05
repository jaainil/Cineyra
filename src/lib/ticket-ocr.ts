export const ticketOcrAvailable: boolean = false;

export async function readTicketImage(_uri: string): Promise<string> {
  throw new Error('Image scanning requires the iOS or Android development build.');
}
