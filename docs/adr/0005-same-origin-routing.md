# 0005 — Routage même origine via Traefik

Date : 2026-12-17 · Statut : acceptée

Un seul domaine par environnement (configurable, `DOMAIN`). Traefik (existant, partagé) route
`/api` → API (priorité 100), `/collab` → collaboration (priorité 100), le reste → web. Avantages :
cookies `__Host-` sans `Domain`, pas de CORS ouvert, CSP `connect-src 'self'`. `/internal/*` n'est
pas sous `/api` et n'est donc jamais exposé. Le web réécrit aussi `/api/*` vers l'API (développement
et repli). Les noms de services sur `traefik_proxy` (partagé) sont préfixés `pika-tactics-` pour
éviter toute collision DNS avec d'autres projets.
