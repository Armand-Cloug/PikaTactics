import { timingSafeEqual } from 'node:crypto';

/** Comparaison à temps constant (longueurs différentes → false). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
