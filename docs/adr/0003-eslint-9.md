# 0003 — ESLint 9 maintenu temporairement

Date : 2026-12-17 · Statut : acceptée

ESLint 10 est disponible mais `eslint-plugin-react` (via `eslint-config-next`) ne le supporte pas
encore. ESLint 9.39.5 est conservé ; npm l'annonce « no longer supported ». Risque : outil de
développement uniquement (jamais dans les images de production). Les plugins de la configuration
interne sont en `devDependencies` pour rester hors des images. Action : passer à ESLint 10 dès
que `eslint-config-next` le permet.
