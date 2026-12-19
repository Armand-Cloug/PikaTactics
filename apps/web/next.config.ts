import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * Développement : Next ne lit que apps/web/.env*. On reprend du .env racine
 * uniquement les clés utiles au web (jamais les secrets de l'API).
 */
const rootEnvFile = path.join(import.meta.dirname, '../../.env');
if (process.env.NODE_ENV === 'development' && existsSync(rootEnvFile)) {
  const rootEnv = parseEnv(readFileSync(rootEnvFile, 'utf8'));
  for (const key of ['API_INTERNAL_URL', 'COLLAB_PUBLIC_URL', 'PUBLIC_URL'] as const) {
    const value = rootEnv[key];
    if (value && !process.env[key]) process.env[key] = value;
  }
}

/**
 * En production, Traefik route /api et /collab directement vers leurs
 * services. La réécriture ci-dessous ne sert qu'au développement (et de
 * repli) : API_INTERNAL_URL est lue au démarrage de `next dev` / au build.
 */
const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://api:4000';

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: [
    '@pika-tactics/ui',
    '@pika-tactics/types',
    '@pika-tactics/validation',
    '@pika-tactics/cs2-data',
    '@pika-tactics/tactical-engine',
    '@pika-tactics/economy-engine',
  ],
  typedRoutes: false,
  // Les consignes agents du dépôt sont dans /AGENTS.md (racine), pas générées.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
        ],
      },
    ];
  },
};

export default withNextIntl(config);
