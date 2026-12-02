#!/usr/bin/env bash
# File Purpose: Build and deploy a reviewed Universal Chat revision to a configured SSH target.
# Primary Functions: Build one commit, install its full lockfile, externalize uploads, and atomically activate it.
# Inputs/Outputs: Accepts a Git ref; updates immutable release/current/previous links and validates public routes.

set -euo pipefail

remote="${UNIVERSAL_CHAT_REMOTE:?Set UNIVERSAL_CHAT_REMOTE to an SSH deployment target}"
ref="${1:-main}"
release_root="${UNIVERSAL_CHAT_RELEASE_ROOT:-/srv/universal-chat}"
uploads_root="${UNIVERSAL_CHAT_UPLOADS_ROOT:-/var/lib/universal-chat/uploads}"
env_file="${UNIVERSAL_CHAT_ENV_FILE:-/etc/universal-chat/universal-chat.env}"
health_url="${UNIVERSAL_CHAT_HEALTH_URL:-http://127.0.0.1:3000/api/providers}"
sha="$(git rev-parse --verify "${ref}^{commit}")"
build_root="$(mktemp -d "${TMPDIR:-/tmp}/ux-universal-deploy.XXXXXX")"

cleanup() {
  rm -rf "$build_root"
}
trap cleanup EXIT

git archive "$sha" | tar -x -C "$build_root"
(
  cd "$build_root"
  pnpm install --frozen-lockfile
  pnpm check
  pnpm test
  pnpm build
)

release_dir="$release_root/releases/$sha"
ssh "$remote" "install -d -m 755 '$release_root/releases' '$release_dir' '$uploads_root'"
rsync -a --delete \
  "$build_root/dist" \
  "$build_root/deploy" \
  "$build_root/drizzle" \
  "$build_root/patches" \
  "$build_root/package.json" \
  "$build_root/pnpm-lock.yaml" \
  "$remote:$release_dir/"

ssh "$remote" bash -s -- "$release_root" "$release_dir" "$uploads_root" "$env_file" "$health_url" <<'REMOTE_SCRIPT'
set -euo pipefail
release_root="$1"
release_dir="$2"
uploads_root="$3"
env_file="$4"
health_url="$5"

test -f "$env_file"
test -f "$release_dir/deploy/ux-llm-universal.service"
node --check "$release_dir/dist/index.js"

cd "$release_dir"
# The bundled server imports Vite's static helper, so the full lockfile is
# required at runtime even though most dev tooling is build-only.
pnpm install --frozen-lockfile
ln -sfn "$uploads_root" "$release_dir/uploads"

find "$release_dir" -type f -exec chmod a-w {} +
find "$release_dir" -type d -exec chmod a-w {} +

previous=""
if [[ -L "$release_root/current" ]]; then
  previous="$(readlink -f "$release_root/current")"
fi

next_current="$release_root/.current.next.$$"
ln -s "$release_dir" "$next_current"
mv -Tf "$next_current" "$release_root/current"

if [[ -n "$previous" && "$previous" != "$release_dir" ]]; then
  next_previous="$release_root/.previous.next.$$"
  ln -s "$previous" "$next_previous"
  mv -Tf "$next_previous" "$release_root/previous"
fi

restore_previous() {
  trap - ERR
  if [[ -z "$previous" || ! -d "$previous" ]]; then
    echo "Deployment failed and no previous release is available." >&2
    return
  fi
  next_restore="$release_root/.current.restore.$$"
  ln -s "$previous" "$next_restore"
  mv -Tf "$next_restore" "$release_root/current"
  sudo systemctl restart ux-llm-universal.service
  echo "Deployment failed; restored $previous" >&2
}
trap restore_previous ERR

sudo install -o root -g root -m 644 \
  "$release_dir/deploy/ux-llm-universal.service" \
  /etc/systemd/system/ux-llm-universal.service
sudo systemctl daemon-reload
sudo systemctl restart ux-llm-universal.service
curl --fail --silent --show-error "$health_url" >/dev/null
trap - ERR

echo "Activated Universal Chat release: $(basename "$release_dir")"
if [[ -n "$previous" && "$previous" != "$release_dir" ]]; then
  echo "Previous release: $previous"
fi
REMOTE_SCRIPT

for route_path in / /create /research /evaluate /gallery /presets; do
  test "$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "https://dr.eamer.dev/io/chat${route_path}")" = "200"
done

echo "Universal Chat public health checks passed."
