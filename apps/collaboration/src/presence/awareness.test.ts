import { describe, expect, it } from 'vitest';
import { colorFor, sanitizePresence, type PresenceContext } from './awareness';

const editor: PresenceContext = {
  user: { id: 'u1', name: 'Pika', color: colorFor('u1') },
  mode: 'edit',
  canPresent: true,
};

describe('sanitizePresence', () => {
  it('impose l’identité de la connexion (jamais celle déclarée par le client)', () => {
    const state = sanitizePresence(
      { user: { id: 'admin', name: 'Admin', color: '#fff' }, mode: 'briefing', view: { phase: 2 } },
      editor,
    );
    expect(state).toMatchObject({ user: editor.user, mode: 'edit' });
  });

  it('ne garde que des champs connus et bornés', () => {
    const state = sanitizePresence(
      {
        cursor: { x: 512.345, y: 10, level: 'lower', extra: 'x' },
        selection: ['a', 'b', '<script>', ...Array.from({ length: 200 }, (_, i) => `e${i}`)],
        view: { phase: 3, branch: 'br-1', level: 'main' },
        avatar: 'https://evil.example/track.png',
      },
      editor,
    );
    expect(state).toEqual({
      user: editor.user,
      mode: 'edit',
      view: { phase: 3, branch: 'br-1', level: 'main' },
      cursor: { x: 512.3, y: 10, level: 'lower' },
      selection: expect.any(Array),
    });
    expect((state?.selection as string[]).length).toBeLessThanOrEqual(100);
    expect(state?.selection).not.toContain('<script>');
  });

  it('refuse un curseur hors du plateau et une phase invalide', () => {
    const state = sanitizePresence({ cursor: { x: -1, y: 5000 }, view: { phase: -2 } }, editor);
    expect(state).not.toHaveProperty('cursor');
    expect(state).not.toHaveProperty('view');
  });

  it('réserve la présentation aux éditeurs', () => {
    const presenting = {
      phase: 1,
      branch: null,
      level: 'main',
      since: 1700000000000,
      playing: true,
    };
    expect(sanitizePresence({ presenting }, editor)?.presenting).toEqual(presenting);
    expect(
      sanitizePresence({ presenting }, { ...editor, canPresent: false, mode: 'briefing' }),
    ).not.toHaveProperty('presenting');
  });

  it('état vide : client qui se retire', () => {
    expect(sanitizePresence({}, editor)).toBeNull();
    expect(sanitizePresence(null, editor)).toBeNull();
  });

  it('couleur stable par utilisateur', () => {
    expect(colorFor('abc')).toBe(colorFor('abc'));
    expect(colorFor('abc')).toMatch(/^#[0-9a-f]{6}$/);
  });
});
