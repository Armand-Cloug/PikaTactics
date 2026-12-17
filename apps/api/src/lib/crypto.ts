import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Jeton aléatoire opaque (256 bits), encodé base64url. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Empreinte HMAC-SHA256 hexadécimale : seule forme stockée des jetons. */
export function hmacSha256(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

/** Comparaison à temps constant de deux chaînes (longueurs différentes → false). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
