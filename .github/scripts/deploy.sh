#!/usr/bin/env bash
# Exécuté sur le runner GitHub : transport SSH vers une destination FIXE par
# environnement, clé d'hôte vérifiée (jamais accept-new), données sur stdin.
set +x
set -euo pipefail
export LC_ALL=C
umask 077

fail() { printf '%s\n' "$1" >&2; exit 1; }
case ${TARGET_ENV:-} in
    preprod) deploy_host=utilla.cloug.fr ;;
    production) deploy_host=allitu.cloug.fr ;;
    *) fail 'Environnement invalide : preprod ou production attendu.' ;;
esac
deploy_user=${DEPLOY_USER:-deploy}
[[ $deploy_user =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || fail 'Utilisateur SSH de déploiement invalide.'
[[ ${IMAGE_TAG:-} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || fail 'Tag OCI invalide.'
for name in WEB API COLLABORATION MIGRATE; do
    var="DIGEST_$name"
    [[ ${!var:-} =~ ^sha256:[a-f0-9]{64}$ ]] || fail "Digest GHCR invalide : $var."
done
[[ ${REGISTRY_USER:-} =~ ^[A-Za-z0-9][A-Za-z0-9-]*$ ]] || fail 'Utilisateur GHCR invalide.'
[[ ${REGISTRY_TOKEN:-} =~ ^[A-Za-z0-9_.=-]+$ ]] || fail 'Token GHCR absent ou invalide.'
[[ -n ${SSH_DEPLOY_PRIVATE_KEY:-} ]] || fail 'Secret SSH_DEPLOY_PRIVATE_KEY requis dans cet environnement GitHub.'
[[ -s .github/known_hosts ]] || fail 'Fichier .github/known_hosts absent ou vide.'
prune_images=${PRUNE_IMAGES:-false}
[[ $prune_images == true || $prune_images == false ]] || fail 'Option de nettoyage invalide.'

ssh_dir=$(mktemp -d)
cleanup() { rm -rf -- "$ssh_dir"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf '%s\n' "$SSH_DEPLOY_PRIVATE_KEY" | tr -d '\r' > "$ssh_dir/key"
grep -v '^#' .github/known_hosts > "$ssh_dir/known_hosts"
chmod 600 "$ssh_dir/key" "$ssh_dir/known_hosts"
registry_token=$REGISTRY_TOKEN
unset SSH_DEPLOY_PRIVATE_KEY REGISTRY_TOKEN
ssh-keygen -y -P '' -f "$ssh_dir/key" >/dev/null 2>&1 || fail 'Clé privée SSH invalide ou protégée par une passphrase.'
# Sans empreinte vérifiée pour cet hôte, le déploiement s'arrête ici.
ssh-keygen -F "$deploy_host" -f "$ssh_dir/known_hosts" >/dev/null || fail "Hôte $deploy_host absent de .github/known_hosts : déploiement bloqué."
ssh_options=(
    -i "$ssh_dir/key"
    -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes
    -o "UserKnownHostsFile=$ssh_dir/known_hosts" -o GlobalKnownHostsFile=/dev/null
    -o ConnectTimeout=30 -o ServerAliveInterval=15
)
remote="$deploy_user@$deploy_host"
ssh "${ssh_options[@]}" "$remote" 'command -v rsync >/dev/null || { echo "Prérequis absent sur la VM : rsync." >&2; exit 1; }; umask 077; mkdir -p /opt/pika-tactics/.deploy'
rsync_ssh="ssh ${ssh_options[*]}"
# Seuls le Compose et le modèle .env.dist sont synchronisés : le .env serveur
# n'est jamais transféré ni écrasé.
rsync -e "$rsync_ssh" docker-compose.yml "$remote:/opt/pika-tactics/docker-compose.yml"
rsync -e "$rsync_ssh" infra/deploy/.env.dist "$remote:/opt/pika-tactics/.env.dist"
rsync -e "$rsync_ssh" .github/scripts/remote_deploy.sh "$remote:/opt/pika-tactics/.deploy/remote_deploy.sh"
# Script distant fixe ; les paramètres (dont le token) transitent par stdin.
printf '%s\n' "$TARGET_ENV" "$IMAGE_TAG" "$DIGEST_WEB" "$DIGEST_API" "$DIGEST_COLLABORATION" "$DIGEST_MIGRATE" \
    "$REGISTRY_USER" "$prune_images" "$registry_token" |
    ssh "${ssh_options[@]}" "$remote" 'bash /opt/pika-tactics/.deploy/remote_deploy.sh'
unset registry_token
