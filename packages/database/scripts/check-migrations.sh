#!/usr/bin/env bash
# Détecte une dérive entre prisma/schema.prisma et prisma/migrations.
#
# `prisma migrate diff --from-migrations` signale à tort les colonnes Json sur
# MariaDB (JSON = alias de LONGTEXT + CHECK json_valid). On s'appuie donc sur
# `migrate dev --create-only`, qui gère ce cas : la migration générée doit
# être vide. À exécuter UNIQUEMENT sur une base jetable (CI, base de test) :
# DATABASE_URL et SHADOW_DATABASE_URL doivent désigner des bases sans données.
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."

: "${DATABASE_URL:?DATABASE_URL requis (base jetable)}"
: "${SHADOW_DATABASE_URL:?SHADOW_DATABASE_URL requis (base fantôme jetable)}"
case $DATABASE_URL in
    *_test|*_test\?*|*_ci|*_ci\?*|*_e2e|*_e2e\?*) ;;
    *) echo 'DATABASE_URL doit désigner une base *_test, *_ci ou *_e2e.' >&2; exit 2 ;;
esac

name="drift_check_$$"
before=$(ls -1 prisma/migrations)
npx prisma migrate dev --create-only --name "$name" >/dev/null
created=$(comm -13 <(printf '%s\n' "$before") <(ls -1 prisma/migrations) | grep "_$name\$" || true)
if [[ -z $created ]]; then
    echo 'Schéma et migrations alignés.'
    exit 0
fi
sql=$(grep -vE '^\s*(--.*)?$' "prisma/migrations/$created/migration.sql" || true)
rm -rf -- "prisma/migrations/$created"
if [[ -n $sql ]]; then
    echo '::error::schema.prisma diverge des migrations. Créer une migration : npm run db:migrate:dev -- --name <nom>' >&2
    printf '%s\n' "$sql" >&2
    exit 1
fi
echo 'Schéma et migrations alignés.'
