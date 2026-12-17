#!/usr/bin/env bash
# Installe Source2Viewer-CLI pour le développement local (hors Docker) dans
# apps/map-extractor/.tools/ (ignoré par Git). Version et empreintes : tools/source2viewer.env.
# Le binaire est vérifié (SHA-256) avant d'être décompressé.
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."

# shellcheck source=../tools/source2viewer.env
source tools/source2viewer.env
[[ $S2V_VERSION =~ ^[0-9]+(\.[0-9]+)*$ ]] || { echo 'S2V_VERSION invalide' >&2; exit 1; }

case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) asset=cli-linux-x64.zip ;;
    *) echo "Plateforme non prise en charge par ce script : utiliser la pile Docker (profil stack)." >&2; exit 1 ;;
esac

target=.tools/source2viewer
if [[ -x $target/Source2Viewer-CLI && -f $target/VERSION && $(cat "$target/VERSION") == "$S2V_VERSION" ]]; then
    echo "Source2Viewer-CLI $S2V_VERSION déjà installé ($target)."
    exit 0
fi

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
base="https://github.com/ValveResourceFormat/ValveResourceFormat"
curl -fsSL --proto '=https' -o "$work/cli.zip" "$base/releases/download/$S2V_VERSION/$asset"
curl -fsSL --proto '=https' -o "$work/LICENSE" "https://raw.githubusercontent.com/ValveResourceFormat/ValveResourceFormat/$S2V_VERSION/LICENSE"
echo "$S2V_ZIP_SHA256  $work/cli.zip" | sha256sum -c --quiet -
echo "$S2V_LICENSE_SHA256  $work/LICENSE" | sha256sum -c --quiet -

rm -rf -- "$target"
mkdir -p "$target"
python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$work/cli.zip" "$target"
chmod 755 "$target/Source2Viewer-CLI"
cp "$work/LICENSE" "$target/LICENSE"
printf '%s\n' "$S2V_VERSION" > "$target/VERSION"
echo "Source2Viewer-CLI $S2V_VERSION installé dans $target (S2V_CLI_PATH=$(pwd)/$target/Source2Viewer-CLI)."
