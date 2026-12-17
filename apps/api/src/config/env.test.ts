import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const base = {
  PUBLIC_URL: 'http://localhost:3000/',
  DATABASE_URL: 'mysql://u:p@127.0.0.1:3307/db',
  REDIS_URL: 'redis://127.0.0.1:6380',
  SESSION_SECRET: 's'.repeat(32),
  INTERNAL_API_TOKEN: 't'.repeat(32),
};

describe('loadEnv', () => {
  it('normalise PUBLIC_URL en origine et déduit COOKIE_SECURE', () => {
    const env = loadEnv(base);
    expect(env.PUBLIC_URL).toBe('http://localhost:3000');
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.API_DOCS_ENABLED).toBe(true);
  });

  it('refuse un secret trop court sans afficher sa valeur', () => {
    expect(() => loadEnv({ ...base, SESSION_SECRET: 'short-secret-value' })).toThrow(
      /SESSION_SECRET/,
    );
    try {
      loadEnv({ ...base, SESSION_SECRET: 'short-secret-value' });
    } catch (error) {
      expect(String(error)).not.toContain('short-secret-value');
    }
  });

  it('exige HTTPS en production et désactive la doc par défaut', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/https/);
    const env = loadEnv({ ...base, NODE_ENV: 'production', PUBLIC_URL: 'https://pika.example' });
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.API_DOCS_ENABLED).toBe(false);
  });

  it('refuse un METRICS_TOKEN trop court mais accepte son absence', () => {
    expect(() => loadEnv({ ...base, METRICS_TOKEN: 'abc' })).toThrow(/METRICS_TOKEN/);
    expect(loadEnv({ ...base, METRICS_TOKEN: '' }).METRICS_TOKEN).toBeUndefined();
  });

  it('MAP_EXTRACTOR_TOKEN : facultatif, 32 caractères minimum, distinct du jeton interne', () => {
    expect(loadEnv({ ...base, MAP_EXTRACTOR_TOKEN: '' }).MAP_EXTRACTOR_TOKEN).toBeUndefined();
    expect(() => loadEnv({ ...base, MAP_EXTRACTOR_TOKEN: 'abc' })).toThrow(/MAP_EXTRACTOR_TOKEN/);
    expect(() => loadEnv({ ...base, MAP_EXTRACTOR_TOKEN: base.INTERNAL_API_TOKEN })).toThrow(
      /différent/,
    );
    expect(loadEnv({ ...base, MAP_EXTRACTOR_TOKEN: 'm'.repeat(32) }).MAP_EXTRACTOR_TOKEN).toBe(
      'm'.repeat(32),
    );
  });
});
