import { describe, expect, it } from 'vitest';

import { indianShowTimestamp, parseTicket, ticketSearchTitle } from '@/lib/ticket';

describe('ticket parsing', () => {
  it('reads labelled fields and a cinema name', () => {
    const ticket = parseTicket([
      'PVR: Phoenix',
      'Film: Dune: Part Two (English)',
      'Screen: 4',
      'Seats: F12, F13',
      'Show date: 2024-03-01',
      'Show time: 7:30 PM',
    ].join('\n'));

    expect(ticket.title).toBe('Dune: Part Two');
    expect(ticket.cinema).toContain('PVR');
    expect(ticket.screen).toBe('4');
    expect(ticket.seats).toBe('F12, F13');
    expect(ticket.date).toBe('2024-03-01');
    expect(ticket.time).toBe('7:30 PM');
  });

  it('normalises part numbers for search', () => {
    expect(ticketSearchTitle('PUSHPA PART 02')).toBe('PUSHPA Part 2');
    expect(ticketSearchTitle('KGF: Chapter 2')).toBe('KGF: Chapter 2');
  });

  it('converts Indian show times to UTC', () => {
    expect(indianShowTimestamp('2024-03-01', '7:30 PM')).toBe('2024-03-01T14:00:00.000Z');
    expect(indianShowTimestamp('01-03-2024', '09:00')).toBe('2024-03-01T03:30:00.000Z');
  });

  it('rejects impossible dates and times', () => {
    expect(indianShowTimestamp('2024-02-30', '7:30 PM')).toBeNull();
    expect(indianShowTimestamp('2024-03-01', '25:00')).toBeNull();
    expect(indianShowTimestamp('not a date', '7:30 PM')).toBeNull();
  });
});
