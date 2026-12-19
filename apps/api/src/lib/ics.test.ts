import { describe, expect, it } from 'vitest';
import { buildIcs, foldLine } from './ics';

describe('iCalendar', () => {
  it('produit un VEVENT en UTC avec texte échappé', () => {
    const ics = buildIcs(
      {
        uid: 'training-abc@pika-tactics',
        start: new Date('2026-12-20T19:00:00.000Z'),
        end: new Date('2026-12-20T21:00:00.000Z'),
        summary: 'Séance; exécutions, B\\retakes',
        description: 'Ligne 1\nLigne 2',
        location: 'Serveur 1',
        url: 'https://pika.example/fr/training/sessions/abc',
      },
      new Date('2026-12-19T10:00:00.000Z'),
    );
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART:20261220T190000Z\r\n');
    expect(ics).toContain('DTEND:20261220T210000Z\r\n');
    expect(ics).toContain('DTSTAMP:20261219T100000Z\r\n');
    expect(ics).toContain('SUMMARY:Séance\\; exécutions\\, B\\\\retakes\r\n');
    expect(ics).toContain('DESCRIPTION:Ligne 1\\nLigne 2\r\n');
    expect(ics).toContain('STATUS:CONFIRMED\r\n');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('signale une annulation et omet les champs vides', () => {
    const ics = buildIcs({
      uid: 'match-1@pika-tactics',
      start: new Date('2026-12-20T19:00:00Z'),
      end: new Date('2026-12-20T20:30:00Z'),
      summary: 'Match',
      description: null,
      status: 'CANCELLED',
    });
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).not.toContain('DESCRIPTION');
    expect(ics).not.toContain('LOCATION');
  });

  it('replie les lignes longues à 75 octets sans couper un caractère', () => {
    const line = `SUMMARY:${'é'.repeat(60)}`;
    const folded = foldLine(line);
    for (const part of folded.split('\r\n')) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    }
    expect(
      folded
        .split('\r\n')
        .map((part, index) => (index ? part.slice(1) : part))
        .join(''),
    ).toBe(line);
  });
});
