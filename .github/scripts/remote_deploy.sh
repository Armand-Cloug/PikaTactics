#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Exécuté sur la VM (/opt/pika-tactics). Script fixe, paramètres sur stdin.
#
# Séquence : verrou → contrôles du .env (jamais écrasé) → pull des 5 images
# → vérification des digests validés en CI → sauvegarde MariaDB → migrations
# (image migrate) → recréation des seuls services applicatifs avec attente des
# healthchecks → restauration automatique d'IMAGE_TAG en cas d'échec.
#
# Interdits respectés : aucun `docker compose down`, aucun `system prune`,
# aucun volume supprimé, MariaDB/Redis jamais recréés sans changement de leur
# configuration, aucune valeur du .env affichée.
# ─────────────────────────────────────────────────────────────────────────────
set +x
set -euo pipefail
export LC_ALL=C
umask 077

fail() { printf '%s\n' "$1" >&2; exit 1; }
IFS= read -r target_env || fail 'Environnement requis.'
IFS= read -r image_tag || fail 'Tag requis.'
IFS= read -r digest_web || fail 'Digest web requis.'
IFS= read -r digest_api || fail 'Digest api requis.'
IFS= read -r digest_collaboration || fail 'Digest collaboration requis.'
IFS= read -r digest_migrate || fail 'Digest migrate requis.'
IFS= read -r digest_map_extractor || fail 'Digest map-extractor requis.'
IFS= read -r registry_user || fail 'Utilisateur GHCR requis.'
IFS= read -r prune_images || fail 'Option de nettoyage requise.'
IFS= read -r registry_token || fail 'Token GHCR requis.'
case $target_env in preprod|production) ;; *) fail 'Environnement de déploiement invalide.' ;; esac
[[ $image_tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || fail 'Tag OCI invalide.'
for digest in "$digest_web" "$digest_api" "$digest_collaboration" "$digest_migrate" "$digest_map_extractor"; do
    [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]] || fail 'Digest GHCR invalide.'
done
[[ $registry_user =~ ^[A-Za-z0-9][A-Za-z0-9-]*$ ]] || fail 'Utilisateur GHCR invalide.'
[[ $registry_token =~ ^[A-Za-z0-9_.=-]+$ ]] || fail 'Token GHCR invalide.'
[[ $prune_images == true || $prune_images == false ]] || fail 'Option de nettoyage invalide.'
for command in docker flock gzip; do
    command -v "$command" >/dev/null || fail "Prérequis absent sur la VM : $command."
done
docker compose version >/dev/null 2>&1 || fail 'Plugin Docker Compose absent. Installer Compose >= 2.24.'
compose_help=$(docker compose config --help 2>/dev/null) || fail 'docker compose config indisponible.'
[[ $compose_help == *--environment* ]] || fail 'Docker Compose trop ancien : config --environment requis (>= 2.24).'
unset compose_help

base=/opt/pika-tactics
cd "$base"
exec 9> .deploy.lock
flock -n 9 || fail 'Un autre déploiement Pika Tactics est en cours.'
[[ ! -L .env ]] || fail '.env ne doit pas être un lien symbolique.'
if [[ ! -e .env ]]; then
    cp .env.dist .env
    chmod 600 .env
    fail "Modèle .env créé dans $base. Le propriétaire doit le remplir sur la VM (voir commentaires), puis relancer le déploiement."
fi
[[ -f .env ]] || fail '.env doit être un fichier régulier.'
mode=$(stat -c '%a' .env)
(( (8#$mode & 8#77) == 0 )) || fail "Restreindre les permissions : chmod 600 $base/.env"

# Seul le .env du serveur fait foi : aucune variable héritée de la session SSH.
unset DOMAIN IMAGE_TAG DB_PASSWORD DB_ROOT_PASSWORD SESSION_SECRET INTERNAL_API_TOKEN MAP_EXTRACTOR_TOKEN METRICS_TOKEN \
    STEAM_WEB_API_KEY COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME DOCKER_HOST
export IMAGE_TAG=$image_tag
compose=(docker compose --project-name pika-tactics --env-file .env -f docker-compose.yml)

# Diagnostic brut jamais affiché (stderr peut contenir une valeur) : messages fixes.
if ! compose_error=$("${compose[@]}" --profile migrate config --quiet 2>&1 >/dev/null); then
    case $compose_error in
        *'DOMAIN requis'*) fail 'DOMAIN absent ou vide dans .env.' ;;
        *'DB_ROOT_PASSWORD requis'*) fail 'DB_ROOT_PASSWORD absent ou vide dans .env.' ;;
        *'DB_PASSWORD requis'*) fail 'DB_PASSWORD absent ou vide dans .env.' ;;
        *'SESSION_SECRET requis'*) fail 'SESSION_SECRET absent ou vide dans .env.' ;;
        *'INTERNAL_API_TOKEN requis'*) fail 'INTERNAL_API_TOKEN absent ou vide dans .env.' ;;
        *'MAP_EXTRACTOR_TOKEN requis'*) fail 'MAP_EXTRACTOR_TOKEN absent ou vide dans .env (nouveau en 0.2.1) : ajouter MAP_EXTRACTOR_TOKEN=<openssl rand -hex 32>.' ;;
        *) fail "Configuration Compose/.env invalide. Diagnostic local (sans publier la sortie) : cd $base && docker compose --env-file .env config --quiet" ;;
    esac
fi
unset compose_error

# Contrôle de forme des valeurs critiques, en mémoire uniquement.
resolved=$("${compose[@]}" config --environment 2>/dev/null) || fail 'Variables Compose illisibles.'
declare -A seen=()
while IFS= read -r line; do
    key=${line%%=*}
    value=${line#*=}
    case $key in
        DOMAIN)
            [[ $value =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || fail "DOMAIN invalide (nom d'hôte sans schéma attendu)." ;;
        DB_PASSWORD|DB_ROOT_PASSWORD)
            [[ $value =~ ^[A-Za-z0-9_-]{24,128}$ ]] || fail "$key : 24 à 128 caractères [A-Za-z0-9_-] attendus (openssl rand -hex 32)." ;;
        SESSION_SECRET|INTERNAL_API_TOKEN|MAP_EXTRACTOR_TOKEN)
            [[ ${#value} -ge 32 && ${#value} -le 256 && $value != *[[:space:][:cntrl:]]* ]] || fail "$key : 32 à 256 caractères sans espace attendus." ;;
        *) continue ;;
    esac
    [[ -z ${seen[$key]:-} ]] || fail "$key défini plusieurs fois ou sur plusieurs lignes."
    seen[$key]=1
done <<< "$resolved"
for key in DOMAIN DB_PASSWORD DB_ROOT_PASSWORD SESSION_SECRET INTERNAL_API_TOKEN MAP_EXTRACTOR_TOKEN; do
    [[ -n ${seen[$key]:-} ]] || fail "$key requis dans le .env serveur."
done
# Jeton de l'extracteur distinct du jeton interne (droits séparés, ADR 0012).
internal_token=$(printf '%s\n' "$resolved" | sed -n 's/^INTERNAL_API_TOKEN=//p')
extractor_token=$(printf '%s\n' "$resolved" | sed -n 's/^MAP_EXTRACTOR_TOKEN=//p')
[[ $internal_token != "$extractor_token" ]] || fail 'MAP_EXTRACTOR_TOKEN doit être différent de INTERNAL_API_TOKEN.'
unset resolved line key value seen internal_token extractor_token

docker network inspect traefik_proxy >/dev/null 2>&1 || fail 'Réseau externe traefik_proxy introuvable (Traefik partagé requis).'

registry_dir=
new_env=
backup_env=
restore_env=false
app_services=(api collaboration web map-extractor)
cleanup() {
    local status=$?
    trap - EXIT
    if [[ $restore_env == true ]]; then
        if mv -f -- "$backup_env" .env; then
            backup_env=
            printf '%s\n' 'Déploiement non validé : ancien IMAGE_TAG restauré, relance des services précédents.' >&2
            unset IMAGE_TAG
            if grep -Eq '^IMAGE_TAG=.+' .env; then
                # Une version antérieure à map-extractor (< 0.2.1) n'a pas cette
                # image : le service est alors arrêté (conteneur conservé).
                previous_tag=$(sed -n 's/^IMAGE_TAG=//p' .env | tr -d '\r' | head -n 1)
                rollback_services=(api collaboration web)
                if docker image inspect "ghcr.io/armand-cloug/pika-tactics/map-extractor:$previous_tag" >/dev/null 2>&1; then
                    rollback_services+=(map-extractor)
                else
                    "${compose[@]}" stop map-extractor >/dev/null 2>&1 || true
                fi
                "${compose[@]}" up -d --no-deps --pull never --wait --wait-timeout 180 "${rollback_services[@]}" >/dev/null 2>&1 ||
                    printf '%s\n' 'Relance de la version précédente échouée : intervention manuelle requise (docker compose ps / logs).' >&2
            fi
        else
            printf 'Restauration du .env impossible ; copie conservée : %s\n' "$backup_env" >&2
            backup_env=
            status=1
        fi
    fi
    [[ -z $new_env ]] || rm -f -- "$new_env"
    [[ -z $backup_env ]] || rm -f -- "$backup_env"
    [[ -z $registry_dir ]] || rm -rf -- "$registry_dir"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Nouveau .env : seule la ligne IMAGE_TAG change, le reste est recopié octet
# pour octet (CRLF, espaces, guillemets, dernière ligne sans saut).
new_env=$(mktemp .env-next.XXXXXX)
count=0
ending=
while true; do
    line=
    if IFS= read -r line; then
        ending=$'\n'
    elif [[ -n $line ]]; then
        ending=
    else
        break
    fi
    if [[ $line =~ ^[[:blank:]]*(export[[:blank:]]+)?IMAGE_TAG[[:blank:]]*= ]]; then
        count=$((count + 1))
        [[ $count -eq 1 ]] || fail 'IMAGE_TAG doit apparaître une seule fois dans .env.'
        suffix=
        [[ $line != *$'\r' ]] || suffix=$'\r'
        line="IMAGE_TAG=$image_tag$suffix"
    fi
    printf '%s%s' "$line" "$ending"
done < .env > "$new_env"
if [[ $count -eq 0 ]]; then
    if [[ -s .env && -z $ending ]]; then printf '\n' >> "$new_env"; fi
    printf 'IMAGE_TAG=%s\n' "$image_tag" >> "$new_env"
fi
unset line

# Identifiants GHCR dans un répertoire temporaire, supprimé en sortie.
registry_dir=$(mktemp -d)
export DOCKER_CONFIG=$registry_dir
printf '%s\n' "$registry_token" |
    docker login ghcr.io --username "$registry_user" --password-stdin >/dev/null 2>&1 || fail 'Login GHCR échoué.'
unset registry_token

printf '[Deploy] Pull des images %s\n' "$image_tag"
"${compose[@]}" --profile migrate pull --quiet api collaboration web map-extractor migrate >/dev/null 2>&1 || fail 'Pull GHCR échoué.'
check_digest() {
    local image=$1 expected=$2 refs ref
    refs=$(docker image inspect "$image:$image_tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' 2>/dev/null) ||
        fail "Inspection impossible : $image."
    while IFS= read -r ref; do
        [[ $ref != "$image@$expected" ]] || return 0
    done <<< "$refs"
    fail "Digest inattendu pour $image:$image_tag : tag modifié depuis sa validation. Aucun conteneur recréé."
}
registry=ghcr.io/armand-cloug/pika-tactics
check_digest "$registry/web" "$digest_web"
check_digest "$registry/api" "$digest_api"
check_digest "$registry/collaboration" "$digest_collaboration"
check_digest "$registry/migrate" "$digest_migrate"
check_digest "$registry/map-extractor" "$digest_map_extractor"

# MariaDB et Redis : démarrés s'ils ne tournent pas ; jamais recréés si leur
# configuration est inchangée ; image tirée seulement si absente.
printf '%s\n' '[Deploy] Vérification de MariaDB et Redis'
"${compose[@]}" up -d --pull missing --wait --wait-timeout 240 db redis >/dev/null 2>&1 ||
    fail 'MariaDB ou Redis non sain ; aucune migration ni recréation effectuée.'

# Sauvegarde logique avant migration (rétention : 10 dernières).
mkdir -p backups
chmod 700 backups
backup_file="backups/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ)-$image_tag.sql.gz"
printf '[Deploy] Sauvegarde MariaDB → %s\n' "$backup_file"
if ! "${compose[@]}" exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb-dump -uroot --single-transaction --routines --triggers --events --databases pika_tactics' 2>/dev/null |
    gzip -9 > "$backup_file.partial"; then
    rm -f -- "$backup_file.partial"
    fail 'Sauvegarde MariaDB échouée ; migration annulée.'
fi
mv -- "$backup_file.partial" "$backup_file"
ls -1t backups/pre-deploy-*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f --

printf '%s\n' '[Deploy] Migrations (prisma migrate deploy)'
if ! migrate_output=$("${compose[@]}" --profile migrate run --rm --no-deps migrate 2>&1); then
    printf '%s\n' "$migrate_output" | tail -n 20 >&2
    fail "Migration échouée ; services applicatifs inchangés. Sauvegarde : $backup_file"
fi
printf '%s\n' "$migrate_output" | grep -E 'migration|Migration|applied|No pending' | tail -n 10 || true
unset migrate_output

# Bascule atomique d'IMAGE_TAG ; restauration automatique si l'attente échoue.
backup_env=$(mktemp .env-previous.XXXXXX)
cp -p .env "$backup_env"
restore_env=true
mv -f -- "$new_env" .env
new_env=
printf '%s\n' '[Deploy] Recréation de api, collaboration, web, map-extractor et attente des healthchecks'
"${compose[@]}" up -d --no-deps --pull never --wait --wait-timeout 180 "${app_services[@]}" >/dev/null 2>&1 ||
    fail "Un service applicatif n'a pas démarré correctement ; consulter docker compose logs sur la VM."
restore_env=false
rm -f -- "$backup_env"
backup_env=

if [[ $prune_images == true ]]; then
    # Uniquement les images de ce projet, inutilisées depuis plus de 7 jours.
    docker image prune --all --force --filter label=fr.cloug.project=pika-tactics --filter until=168h >/dev/null 2>&1 ||
        printf '%s\n' 'Avertissement : nettoyage des anciennes images échoué.' >&2
fi
printf 'Déploiement validé : %s — %s\n' "$target_env" "$image_tag"
printf '  web           %s\n  api           %s\n  collaboration %s\n  migrate       %s\n  map-extractor %s\n' \
    "$digest_web" "$digest_api" "$digest_collaboration" "$digest_migrate" "$digest_map_extractor"
