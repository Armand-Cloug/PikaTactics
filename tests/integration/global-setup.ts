import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TEST_DATABASE_URL } from './env';

/** Applique les migrations sur la base de test (exactement comme en production). */
export default function setup(): void {
  const cwd = fileURLToPath(new URL('../../packages/database/', import.meta.url));
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'inherit',
  });
}
