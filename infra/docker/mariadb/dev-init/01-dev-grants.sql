-- DÉVELOPPEMENT UNIQUEMENT (monté par docker-compose.dev.yml).
-- `prisma migrate dev` crée une base fantôme temporaire : l'utilisateur de dev
-- doit pouvoir créer des bases. Jamais appliqué en préproduction/production.
-- Bases annexes : tests d'intégration, E2E, base fantôme (détection de dérive).
CREATE DATABASE IF NOT EXISTS pika_tactics_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS pika_tactics_e2e CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS pika_tactics_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON *.* TO 'pika'@'%';
FLUSH PRIVILEGES;
