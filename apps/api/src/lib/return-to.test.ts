import { describe, expect, it } from 'vitest';
import { localeFromPath, sanitizeReturnTo } from './return-to';

describe('sanitizeReturnTo', () => {
  it('conserve un chemin local avec sa requête', () => {
    expect(sanitizeReturnTo('/en/teams?tab=members')).toBe('/en/teams?tab=members');
  });

  it.each([
    'https://evil.example/',
    '//evil.example/path',
    '/\\evil.example',
    'javascript:alert(1)',
    '/api/v1/users/me',
    '/collab/doc',
    '',
    '/a\nb',
    `/${'a'.repeat(600)}`,
  ])('rejette %s', (value) => {
    expect(sanitizeReturnTo(value, '/fallback')).toBe('/fallback');
  });

  it('rejette les valeurs non textuelles', () => {
    expect(sanitizeReturnTo(['/a'], '/f')).toBe('/f');
    expect(sanitizeReturnTo(undefined, '/f')).toBe('/f');
  });
});

describe('localeFromPath', () => {
  it('détecte la langue en tête de chemin', () => {
    expect(localeFromPath('/en/dashboard')).toBe('en');
    expect(localeFromPath('/fr')).toBe('fr');
    expect(localeFromPath('/de/x')).toBeUndefined();
  });
});
