import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { routing } from './i18n/routing';

const handleI18nRouting = createMiddleware(routing);

/**
 * CSP par nonce (rendu dynamique) : seuls les scripts portant le nonce de la
 * requête (et ceux qu'ils chargent, strict-dynamic) s'exécutent. Les avatars proviennent du CDN Steam.
 */
function contentSecurityPolicy(nonce: string, isDev: boolean): string {
  const collab = process.env.COLLAB_PUBLIC_URL
    ? ` ${new URL(process.env.COLLAB_PUBLIC_URL).origin.replace(/^http/, 'ws')}`
    : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // Styles : 'unsafe-inline' assumé (voir docs/security/threat-model.md).
    // Radix (verrou de défilement) et le runtime Next injectent des <style>
    // à l'exécution, sans nonce. Les scripts restent strictement nonce-only.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://avatars.steamstatic.com https://*.steamstatic.com",
    "font-src 'self'",
    `connect-src 'self'${collab}${isDev ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const i18nResponse = handleI18nRouting(request);
  // Redirection de langue (ex. « / » → « /fr ») : aucun rendu, renvoi direct.
  if (i18nResponse.status >= 300 && i18nResponse.status < 400) return i18nResponse;

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  // Reprend les en-têtes publics posés par next-intl (cookie de langue, liens alternates).
  i18nResponse.headers.forEach((value, key) => {
    if (key === 'set-cookie' || key.startsWith('x-middleware-')) return;
    response.headers.set(key, value);
  });
  for (const cookie of i18nResponse.headers.getSetCookie())
    response.headers.append('set-cookie', cookie);
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|collab|healthz|_next|.*\\..*).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
