// Bundle de production : code applicatif + packages internes (@pika-tactics/*)
// dans un seul fichier ESM ; les dépendances npm restent externes et sont
// installées dans l'image (npm ci --omit=dev).
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const dbPkg = JSON.parse(
  readFileSync(new URL('../../packages/database/package.json', import.meta.url), 'utf8'),
);
const external = [
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(dbPkg.dependencies ?? {}),
].filter((name) => !name.startsWith('@pika-tactics/'));

await build({
  entryPoints: ['src/server.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: [...external, '@prisma/client/*'],
  banner: {
    js: "import { createRequire as __pikaCreateRequire } from 'node:module'; const require = __pikaCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
});
