export const ticketFields = [
  ['cinema', 'Cinema'],
  ['location', 'Location'],
  ['screen', 'Screen'],
  ['seats', 'Seats'],
  ['date', 'Show date'],
  ['time', 'Show time'],
] as const;

export type TicketField = (typeof ticketFields)[number][0];
export type Ticket = Record<TicketField, string>;
export type ScannedTicket = Ticket & { title: string };

const ticketTag = '(?:Hindi|English|Tamil|Telugu|Malayalam|Kannada|Marathi|Bengali|Punjabi|2D|3D|IMAX|4DX|U/?A\\s*\\d+\\+?|U|A|PG|PG-13|R)';
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthPattern = `(?:${months.join('|')})[a-z]*\\.?`;
const ticketDatePattern = new RegExp(
  `\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{4}|\\d{1,2}[- ]${monthPattern}[- ]\\d{4}|${monthPattern} \\d{1,2},? \\d{4})\\b`,
  'i',
);

export function parseTicket(text: string): ScannedTicket {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const field = (label: string) => {
    const pattern = new RegExp(`^(?:${label})\\s*[:–-]\\s*(.+)$`, 'i');
    const labelOnly = new RegExp(`^(?:${label})\\s*:?$`, 'i');
    for (const [index, line] of lines.entries()) {
      const match = line.match(pattern);
      if (match) return match[1].trim();
      if (labelOnly.test(line) && lines[index + 1]) return lines[index + 1];
    }
    return '';
  };
  const cinemaBrand = /^(?:PVR|INOX|Cinepolis|Cinépolis|Miraj|Carnival|Mukta)\b/i;
  const cinemaLine = lines.find((line) => cinemaBrand.test(line) &&
    /\p{L}/u.test(line.replace(cinemaBrand, '').replace(/^\s*:?\s*cinemas?\b/i, '')))
    ?? lines.find((line) => cinemaBrand.test(line) && /^\p{L}+$/u.test(line))
    ?? '';
  const ratingTag = new RegExp(`\\(${ticketTag}\\)`, 'i');
  const titleLine =
    lines.find(
      (line) =>
        ratingTag.test(line) &&
        line.length > 1 &&
        !cinemaBrand.test(line)
    ) ?? '';
  const dateMatch = text.match(ticketDatePattern);
  const seatsMatch = text.match(/\bseats?\s+([A-Z]{1,3}\s*\d{1,3}(?:\s*[,/]\s*[A-Z]{1,3}\s*\d{1,3})*)\b/i)
    ?? text.match(/\b([A-Z]{1,3}\s*\d{1,3}(?:\s*[,/]\s*[A-Z]{1,3}\s*\d{1,3})+)\b/i);

  return {
    title: cleanTicketTitle(field('film|movie(?: name)?|title') || titleLine),
    cinema: field('cinema|venue|theatre|theater') || cinemaLine
      || lines.find((line) => /\b(?:cinemas?|cineplex|theatres?|theaters?)$/i.test(line)) || '',
    location: field('location|address|city'),
    screen: field('screen|audi(?:torium)?') || text.match(/\b(?:screen|audi(?:torium)?)\s*(\d+[A-Z]?)\b/i)?.[1] || '',
    seats: field('seats?(?: no\\.)?') || seatsMatch?.[1] || '',
    date: field('show date|date') || dateMatch?.[0] || '',
    time:
      field('show time|showtime|time') ||
      text.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[AP]M)?\b/i)?.[0] ||
      '',
  };
}

export function cleanTicketTitle(title: string) {
  return title
    .replace(new RegExp(`\\s*\\(${ticketTag}\\)\\s*`, 'gi'), ' ')
    .replace(/\s+(?:2D|3D|IMAX|4DX|Dolby(?:\s+Cinema)?|U\/?A\s*\d+\+|PG-13)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function ticketSearchTitle(title: string) {
  return cleanTicketTitle(title)
    .replace(/[()]/g, ' ')
    .replace(/\bPART[\s-]*0*(\d+)\b/gi, 'Part $1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function indianShowTimestamp(date: string, time: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const numeric = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(date);
  const named = /^(\d{1,2})[- ]([a-z]+)\.?[- ](\d{4})$/i.exec(date);
  const monthFirst = /^([a-z]+)\.? (\d{1,2}),? (\d{4})$/i.exec(date);
  if (!iso && !numeric && !named && !monthFirst) return null;
  const year = Number(iso?.[1] ?? numeric?.[3] ?? named?.[3] ?? monthFirst?.[3]);
  const monthName = named?.[2] ?? monthFirst?.[1];
  const month = monthName
    ? months.indexOf(monthName.slice(0, 3).toLowerCase()) + 1
    : Number(iso?.[2] ?? numeric?.[2]);
  const day = Number(iso?.[3] ?? numeric?.[1] ?? named?.[1] ?? monthFirst?.[2]);
  const clock = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)?$/i.exec(time);
  if (time && !clock) return null;
  let hours = Number(clock?.[1] ?? 12);
  const meridiem = clock?.[3]?.toUpperCase();
  if (hours > 23 || (meridiem && (hours < 1 || hours > 12))) return null;
  if (meridiem) hours = (hours % 12) + (meridiem === 'PM' ? 12 : 0);
  const check = new Date(Date.UTC(year, month - 1, day, hours, Number(clock?.[2] ?? 0)));
  if (check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return new Date(check.getTime() - 330 * 60_000).toISOString();
}
