# 0004 — Sessions serveur, cookie `__Host-`, défense CSRF

Date : 2026-12-17 · Statut : acceptée

## Contexte

Steam OpenID 2.0 n'émet aucun jeton réutilisable : l'application doit gérer ses propres sessions.

## Décision

- Sessions **en base** (révocables, listables), pas de JWT. Jeton aléatoire 256 bits dans un cookie
  HttpOnly, `SameSite=Lax`, `__Host-` en HTTPS ; seul `HMAC-SHA256(SESSION_SECRET, jeton)` est
  stocké (une fuite de la base ne permet pas d'usurper une session).
- Durée absolue 30 jours, inactivité 7 jours, `lastSeenAt` écrit au plus toutes les 5 minutes.
- CSRF en profondeur : `SameSite=Lax` + en-tête personnalisé `x-pika-csrf` (impossible en
  cross-origin sans pré-vol CORS, refusé) + `Origin` = `PUBLIC_URL` + `Sec-Fetch-Site`.
- Login CSRF : état OpenID à usage unique (cookie + Redis).

## Conséquences

Rotation de `SESSION_SECRET` = déconnexion générale. L'interface doit utiliser le client
`apiFetch` (ajout automatique de l'en-tête).
