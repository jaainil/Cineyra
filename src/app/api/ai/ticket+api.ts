import { getUserId, unauthorized } from '@/server/auth';
import { openRouterJson } from '@/server/openrouter';
import { enforceAiQuota, enforceRateLimit } from '@/server/rate-limit';
import { parseTicket, ticketFields } from '@/lib/ticket';

type Transcript = { text?: string };

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'ai-ticket',
    limit: 20,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;
  const quota = await enforceAiQuota(userId, 'ticket', 10);
  if (quota) return quota;

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > 13_000_000) {
    return Response.json({ error: 'Choose a ticket image under 8 MB.' }, { status: 413 });
  }

  const body = await request.json().catch(() => null);
  const image = body && typeof body.image === 'string' ? body.image : '';
  if (!image.startsWith('data:image/') || image.length > 12_000_000) {
    return Response.json({ error: 'Choose a ticket image under 8 MB.' }, { status: 400 });
  }

  const result = await openRouterJson<Transcript>(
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
    { temperature: 0, maxTokens: 1200, retries: 2 }
  );

  const text = result?.data.text?.trim() ?? '';
  if (text.length < 10) {
    return Response.json(
      { error: 'Could not read this ticket right now. Try a clearer screenshot or enter it manually.' },
      { status: 502 }
    );
  }

  const parsed = parseTicket(text);
  if (!parsed.title && !parsed.cinema && !parsed.date && !parsed.time) {
    return Response.json(
      { error: 'No ticket details were found in that image.' },
      { status: 422 }
    );
  }

  const ticket = Object.fromEntries(
    ticketFields.map(([field]) => [field, parsed[field]])
  ) as Record<(typeof ticketFields)[number][0], string>;

  return Response.json({ ticket: { ...ticket, title: parsed.title }, source: 'ai' });
}
