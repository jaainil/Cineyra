import { AI_MEDIA_LIMIT_LABEL } from '@/constants/uploads';
import { aiError, aiRoute, readAiMedia } from '@/server/ai-request';
import { openRouterConfigured, openRouterJson } from '@/server/openrouter';
import { parseTicket, ticketFields } from '@/lib/ticket';

export const POST = aiRoute('ticket', { hourly: 20, daily: 10, media: true }, async ({ body, signal, deadlineAt, charge }) => {
  const image = readAiMedia(body.image, 'image');
  if (!image) return aiError(400, 'invalid_input', `Choose a supported ticket image no larger than ${AI_MEDIA_LIMIT_LABEL}.`);
  if (!openRouterConfigured()) return aiError(503, 'ai_unavailable', 'Ticket scanning is temporarily unavailable.');
  const quota = await charge();
  if (quota) return quota;

  const result = await openRouterJson<{ text?: unknown }>(
    [
      {
        role: 'system',
        content: [
          'You transcribe cinema ticket screenshots exactly.',
          'Return JSON only: {"text":"the ticket text, line by line, with \\n between lines"}.',
          'Preserve the cinema name, film title, language/rating tags, date, time, audi/screen and seat codes exactly as written.',
          'Do not translate, summarise, explain, or invent anything.',
          'If you cannot read the image, return {"text":""}.',
        ].join(' '),
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Transcribe every visible line of this ticket.' },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
    { temperature: 0, maxTokens: 1200, signal, retryTransient: true, deadlineAt }
  );

  if (typeof result?.data.text !== 'string') {
    return aiError(503, 'ai_unavailable', 'Ticket scanning is temporarily unavailable. You can enter details manually.');
  }
  const text = result.data.text.trim().slice(0, 12_000);
  if (text.length < 10) {
    return aiError(422, 'no_match', 'Could not read the image. Try a clearer screenshot or enter it manually.');
  }

  const parsed = parseTicket(text);
  if (!parsed.title && !parsed.cinema && !parsed.date && !parsed.time) {
    return aiError(422, 'no_match', 'No ticket details were found in that image.');
  }

  const ticket = Object.fromEntries(
    ticketFields.map(([field]) => [field, parsed[field]])
  ) as Record<(typeof ticketFields)[number][0], string>;

  return Response.json({ ticket: { ...ticket, title: parsed.title }, source: 'ai' });
});
