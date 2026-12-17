# Modèle de menaces (v0.1.0)

Périmètre : web, API, collaboration, MariaDB, Redis, pipeline CI/CD, serveurs Utilla (préprod) et
Allitu (production) partagés avec d'autres projets derrière un Traefik commun.

## Actifs

Comptes et sessions ; rôles de plateforme et d'équipe ; contenus d'équipe (stratégies privées à
partir de v0.2) ; secrets serveur ; clé SSH de déploiement ; images GHCR ; disponibilité.

## Menaces et contre-mesures

| Menace                                                                        | Contre-mesures                                                                                                                                                                                | Vérification                                                                  |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Usurpation d'identité Steam (assertion forgée, rejouée, `claimed_id` modifié) | Contrôle strict des champs signés, `return_to` exact, `op_endpoint`, `claimed_id = identity`, âge du nonce ≤ 5 min, anti-rejeu Redis, **vérification directe** `check_authentication`         | Tests unitaires `steam-openid.test.ts`, intégration (rejeu, `is_valid:false`) |
| Login CSRF (session imposée)                                                  | État aléatoire usage unique : cookie + Redis (GETDEL)                                                                                                                                         | Intégration (état absent/différent/rejoué)                                    |
| Redirection ouverte via `returnTo`                                            | Chemin local uniquement (`sanitizeReturnTo`), préfixe de langue                                                                                                                               | Tests unitaires + intégration                                                 |
| Vol de session                                                                | Jeton 256 bits, seul son HMAC stocké, cookie `__Host-` HttpOnly Secure SameSite=Lax, expiration absolue + inactivité, révocation, purge                                                       | Intégration (expiration, révocation)                                          |
| CSRF sur mutations                                                            | En-tête `x-pika-csrf`, `Origin` = `PUBLIC_URL`, refus `Sec-Fetch-Site: cross-site`, CORS limité                                                                                               | Intégration (403)                                                             |
| Accès inter-équipes (IDOR)                                                    | Permission vérifiée côté API à chaque route ; non-membre → 404                                                                                                                                | Intégration (isolation des équipes)                                           |
| Élévation de privilèges                                                       | Pas d'admin implicite ; attribution par CLI ; pas d'auto-modification du rôle ; un admin ne peut pas bannir un admin ; schémas `.strict()` (rejet de `platformRole` dans le profil)           | Intégration (403, 400)                                                        |
| XSS                                                                           | Rendu React (échappement), aucune insertion HTML (`react/no-danger`), CSP : scripts uniquement par nonce + `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` | E2E (en-tête CSP)                                                             |
| Clickjacking                                                                  | `frame-ancestors 'none'` + `X-Frame-Options: DENY`                                                                                                                                            | E2E                                                                           |
| Cross-site WebSocket hijacking                                                | `Origin` = `PUBLIC_URL` vérifié lors de l'upgrade ; authentification par cookie, jamais par jeton client                                                                                      | Test réel (403 / 101)                                                         |
| Exposition d'API interne                                                      | `/internal/*` hors de `/api` (non routé par Traefik) + Bearer `INTERNAL_API_TOKEN` (404 sinon)                                                                                                | Intégration                                                                   |
| Fuite de secrets dans les logs                                                | Masquage pino (cookies, `authorization`, jetons), query string retirée des URL journalisées, erreurs internes jamais renvoyées                                                                | Revue + intégration (404/500 uniformes)                                       |
| Abus / déni de service applicatif                                             | Rate limit global (Redis) et par route (login, export, suppression, création d'équipe), corps limité à 256 Ko, limites de connexions WebSocket et de taille de message, timeouts sortants     | Intégration (413)                                                             |
| SSRF                                                                          | Aucune URL arbitraire appelée ; hôtes sortants fixes (Steam) ; avatars limités à `*.steamstatic.com`                                                                                          | Tests unitaires                                                               |
| Compromission d'une autre application du serveur                              | Réseaux Docker `backend`/`app` internes ; alias préfixés ; aucun port publié ; conteneurs non root, lecture seule, `cap_drop: ALL`                                                            | Revue Compose (CI)                                                            |
| Chaîne d'approvisionnement                                                    | Versions exactes, `--ignore-scripts`, actions par SHA, images par digest, Trivy, SBOM, provenance, Dependabot, gitleaks                                                                       | CI                                                                            |
| Déploiement détourné (MITM SSH, tag modifié)                                  | Hôtes fixes, `StrictHostKeyChecking=yes` + `known_hosts` versionné, digest vérifié sur la VM avant recréation, tags immuables, confirmation et environnement protégé pour la production       | Revue (non exécuté : aucun déploiement autorisé à ce jour)                    |
| Perte de données                                                              | Sauvegarde logique avant chaque migration, procédure de restauration documentée                                                                                                               | Non testé sur serveur                                                         |

## Risques acceptés / points ouverts

- **`style-src 'unsafe-inline'`** : Radix (verrou de défilement des dialogues) et le runtime Next
  injectent des balises `<style>` sans nonce. Les scripts restent strictement contrôlés ; le risque
  résiduel (injection CSS) est limité par l'absence de rendu HTML utilisateur. À réévaluer si un
  mécanisme de nonce de style devient disponible.
- **Pas de chiffrement au repos géré par l'application** : dépend du chiffrement disque des VM.
- **Redis sans mot de passe** : accessible uniquement depuis le réseau interne `backend`
  (API seule). Ajouter `requirepass` si d'autres services y accèdent un jour.
- **Clé d'hôte Allitu non revérifiée** pour ce dépôt (Utilla vérifiée le 2026-12-17) : le
  propriétaire doit la contrôler avant le premier déploiement en production.
- **Page de confidentialité** : brouillon technique, non validé juridiquement.
- **ESLint 9** signalé « no longer supported » par npm : la migration vers ESLint 10 attend la
  compatibilité de `eslint-plugin-react` (voir ADR 0003).
