#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Installs and looks after a HiTechCloud Mail push relay on a plain Linux server with systemd,
# without Docker. Run it from an unpacked release:
#
#   sudo ./selfhost/install.sh --domain push.example.com --with-node
#
# Running it again is safe: it keeps the settings, the keys and the data. It never prints a
# secret. Added by HiTechCloud (see CHANGES-HITECHCLOUD.md). Guide: docs/vi/TRIEN-KHAI.md.
set -euo pipefail
umask 077

NAME=hitechcloud-mail-push
ACCOUNT=$NAME
PREFIX=/opt/$NAME
ETC=/etc/$NAME
STATE=/var/lib/$NAME
BACKUPS=/var/backups/$NAME
UNITS=/etc/systemd/system
CTL=/usr/local/sbin/$NAME
SOCKET=/run/$NAME/redis.sock
NODE_MAJOR=24

usage() {
  cat <<TEXT
Usage: install.sh [command] [options]        (after the install: $NAME <command>)

  install     Install, or upgrade to, the release this script is in (the default command)
                --domain NAME          public name of the relay, such as push.example.com
                --proxy nginx|caddy    also set up that reverse proxy (needs --domain)
                --with-node            put Node.js $NODE_MAJOR from nodejs.org in $PREFIX
                --no-packages          install no system package
  check       Say whether the settings, the store and the service are right
  rollback    Go back to the release before this one, or: rollback VERSION
  backup      Save settings, keys and data in $BACKUPS, or: backup FILE
  restore     Put a backup back: restore FILE
  uninstall   Remove the program and keep settings and data; --purge removes those too

Settings: $ETC/relay.env
TEXT
}

say() { printf '%s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
misuse() { printf 'error: %s\n\n' "$*" >&2; usage >&2; exit 2; }

has() { command -v "$1" >/dev/null 2>&1; }
# Whether systemd runs this machine (not so in most containers).
booted() { [ -d /run/systemd/system ] && has systemctl; }

readonly NAME ACCOUNT PREFIX ETC STATE BACKUPS UNITS CTL SOCKET NODE_MAJOR

# The only way this script deletes a folder: one of its own fixed folders, or something directly
# inside releases/ or node/, by a plain name. Anything else stops the script.
remove_tree() {
  local path=$1 name=${1##*/}
  case "$path" in
    /opt/hitechcloud-mail-push | /etc/hitechcloud-mail-push | /var/lib/hitechcloud-mail-push) ;;
    "/opt/hitechcloud-mail-push/releases/$name" | "/opt/hitechcloud-mail-push/node/$name")
      [[ "$name" =~ ^\.?[0-9A-Za-z][0-9A-Za-z.+-]*$ ]] || die "will not delete $path"
      ;;
    *) die "will not delete $path" ;;
  esac
  [ ! -L "$path" ] || die "$path is a link: will not delete it"
  if [ -e "$path" ]; then rm -rf --one-file-system -- "$path"; fi
}

TMP=
cleanup() { case "$TMP" in /tmp/hitechcloud-mail-push.????????) rm -rf --one-file-system -- "${TMP:?}" ;; esac; }
trap cleanup EXIT
temp() { [ -n "$TMP" ] || TMP=$(mktemp -d /tmp/hitechcloud-mail-push.XXXXXXXX); }

need_root() {
  [ "$(id -u)" -eq 0 ] || die "run this as root (sudo)"
  exec 9>"/run/$NAME.lock"
  flock -n 9 || die "another $NAME command is running"
}

# A setting that is not a secret, from relay.env.
setting() { sed -n "s/^$1=//p" "$ETC/relay.env" 2>/dev/null | tail -n 1; }

version_of() { sed -n 's/^ *"version": *"\([0-9A-Za-z][0-9A-Za-z.+-]*\)".*/\1/p' "$1/package.json" | head -n 1; }

link_version() { [ -L "$PREFIX/$1" ] && basename "$(readlink "$PREFIX/$1")" || true; }

point() { # point LINK TARGET: switched in one step
  ln -sfn "$2" "$PREFIX/.$1.new"
  mv -Tf "$PREFIX/.$1.new" "$PREFIX/$1"
}

node_ok() { [ -x "$1" ] && [ "$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null)" = "$NODE_MAJOR" ]; }

store_binary() {
  local name
  for name in redis-server valkey-server; do
    if has "$name"; then command -v "$name"; return; fi
  done
  return 1
}

store_cli() {
  local name
  for name in redis-cli valkey-cli; do
    if has "$name"; then command -v "$name"; return; fi
  done
  return 1
}

# ---- install ---------------------------------------------------------------------------

packages() { # packages NAME...
  if has apt-get; then
    DEBIAN_FRONTEND=noninteractive apt-get update -q >/dev/null
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends "$@" >/dev/null
  elif has dnf; then
    dnf install -y -q "$@" >/dev/null
  else
    die "neither apt-get nor dnf is here: install $* yourself, then run this again with --no-packages"
  fi
}

install_store() {
  store_binary >/dev/null && return 0
  [ "$NO_PACKAGES" = 0 ] || die "redis-server or valkey-server is missing"
  say "Installing Redis or Valkey from the system's packages"
  if has apt-get; then
    packages redis-server
    # The package starts a server of its own on port 6379. The relay does not use it.
    if booted; then systemctl disable --now redis-server.service >/dev/null 2>&1 || true; fi
  else
    packages valkey || packages redis
  fi
  store_binary >/dev/null || die "the package has no redis-server or valkey-server"
}

download_node() {
  local arch dist sums file version
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) die "nodejs.org has no build for $(uname -m): install Node.js $NODE_MAJOR yourself" ;;
  esac
  has curl || packages curl ca-certificates
  dist=https://nodejs.org/dist/latest-v$NODE_MAJOR.x
  temp
  sums=$TMP/SHASUMS256.txt
  curl -fsS --proto '=https' -o "$sums" "$dist/SHASUMS256.txt"
  file=$(sed -n "s/^[0-9a-f]\{64\}  \(node-v$NODE_MAJOR\.[0-9.]*-linux-$arch\.tar\.gz\)$/\1/p" "$sums" | head -n 1)
  [ -n "$file" ] || die "nodejs.org lists no Node.js $NODE_MAJOR for $arch"
  version=${file#node-}
  version=${version%-linux-*}
  if ! node_ok "$PREFIX/node/$version/bin/node"; then
    say "Downloading Node.js $version from nodejs.org"
    curl -fsS --proto '=https' -o "$TMP/$file" "$dist/$file"
    (cd "$TMP" && grep -F "  $file" "$sums" | sha256sum --check --status) || die "the Node.js download does not match its SHA-256"
    remove_tree "$PREFIX/node/.new"
    mkdir -p "$PREFIX/node/.new"
    tar -xzf "$TMP/$file" -C "$PREFIX/node/.new" --strip-components=1 --no-same-owner
    chmod -R u=rwX,go=rX "$PREFIX/node/.new"
    remove_tree "$PREFIX/node/$version"
    mv "$PREFIX/node/.new" "$PREFIX/node/$version"
  fi
  point_node "$PREFIX/node/$version/bin/node"
}

point_node() {
  node_ok "$1" || die "$1 does not run here"
  ln -sfn "$1" "$PREFIX/bin/.node.new"
  mv -Tf "$PREFIX/bin/.node.new" "$PREFIX/bin/node"
}

install_node() {
  if [ "$WITH_NODE" = 1 ]; then download_node; return; fi
  # Keep what an earlier run chose, as long as it works.
  if [ -L "$PREFIX/bin/node" ] && node_ok "$PREFIX/bin/node"; then return; fi
  local found
  for found in "$(command -v node || true)" /usr/bin/node /usr/local/bin/node; do
    if [ -n "$found" ] && node_ok "$found"; then point_node "$(readlink -f "$found")"; return; fi
  done
  die "Node.js $NODE_MAJOR is not installed. Run this again with --with-node, or install the package from NodeSource"
}

make_account() {
  getent passwd "$ACCOUNT" >/dev/null && return 0
  useradd --system --user-group --home-dir "$STATE" --no-create-home --shell "$(command -v nologin || echo /usr/sbin/nologin)" "$ACCOUNT"
  say "Created the system user $ACCOUNT"
}

copy_release() { # copy_release FROM VERSION
  local to=$PREFIX/releases/$2
  [ "$(readlink -f "$1")" != "$(readlink -f "$to")" ] || return 0
  remove_tree "$to.new"
  remove_tree "$to.old"
  mkdir -p "$to.new"
  cp -R "$1/." "$to.new/"
  chown -R root:root "$to.new"
  chmod -R u=rwX,go=rX "$to.new"
  if [ -e "$to" ]; then mv "$to" "$to.old"; fi
  mv "$to.new" "$to"
  remove_tree "$to.old"
}

fix_settings_rights() {
  chown -R "root:$ACCOUNT" "$ETC"
  chmod 0750 "$ETC"
  find "$ETC" -type f -exec chmod 0640 {} +
}

fill() { # fill NAME VALUE: only when the setting is still empty
  if [ -z "$(setting "$1")" ]; then
    sed -i "s|^$1=\$|$1=$2|" "$ETC/relay.env"
  elif [ "$(setting "$1")" != "$2" ]; then
    warn "$1 in $ETC/relay.env differs from --domain and was left as it is"
  fi
}

write_settings() { # write_settings RELEASE
  if [ ! -e "$ETC/relay.env" ]; then
    cp "$1/selfhost/relay.env.example" "$ETC/relay.env"
    say "Created $ETC/relay.env"
  fi
  if grep -q '^ADDRESS_HMAC_KEY=$' "$ETC/relay.env"; then
    # printf is part of the shell: the key is never in a process's arguments.
    { grep -v '^ADDRESS_HMAC_KEY=$' "$ETC/relay.env"; printf 'ADDRESS_HMAC_KEY=%s\n' "$(head -c 48 /dev/urandom | base64 -w 0)"; } >"$ETC/relay.env.new"
    mv "$ETC/relay.env.new" "$ETC/relay.env"
    say "Made a new ADDRESS_HMAC_KEY (not shown; it is in relay.env)"
  fi
  if [ -n "$DOMAIN" ]; then
    fill PUBLIC_BASE_URL "https://$DOMAIN"
    fill PUBSUB_AUDIENCE "https://$DOMAIN/v1/gmail"
  fi
  [ -e "$ETC/redis.conf" ] || cp "$1/selfhost/redis.conf" "$ETC/redis.conf"
  fix_settings_rights
}

STORE_CHANGED=0
write_units() { # write_units RELEASE
  local store
  store=$(store_binary) || die "redis-server or valkey-server is missing"
  temp
  sed "s|^ExecStart=/usr/bin/redis-server |ExecStart=$store |" "$1/selfhost/$NAME-redis.service" >"$TMP/$NAME-redis.service"
  cp "$1/selfhost/$NAME.service" "$TMP/$NAME.service"
  mkdir -p "$UNITS"
  cmp -s "$TMP/$NAME-redis.service" "$UNITS/$NAME-redis.service" || STORE_CHANGED=1
  install -m 0644 "$TMP/$NAME-redis.service" "$TMP/$NAME.service" "$UNITS/"
  if booted; then systemctl daemon-reload; fi
}

render() { # render FILE: with the domain and the port; without the IPv6 line where the kernel has no IPv6
  local six=()
  [ -e /proc/net/if_inet6 ] || six=(-e '/listen \[::\]:80;/d')
  sed -e "s/push\.example\.com/$DOMAIN/g" -e "s/127\.0\.0\.1:8080/127.0.0.1:$(setting PORT)/" "${six[@]}" "$1"
}

set_up_proxy() { # set_up_proxy RELEASE
  local file
  case "$PROXY" in
    nginx)
      has nginx || { [ "$NO_PACKAGES" = 0 ] && packages nginx; } || die "nginx is not installed"
      file=/etc/nginx/conf.d/$NAME.conf
      if [ -e "$file" ]; then
        say "$file exists and was left as it is"
      else
        render "$1/selfhost/nginx.conf" >"$file"
        chmod 0644 "$file"
        if ! nginx -t >/dev/null 2>&1; then
          mv "$file" "$file.refused"
          die "nginx refused the new site, kept as $file.refused; see: nginx -t"
        fi
        say "Created $file"
      fi
      if booted; then systemctl enable nginx >/dev/null 2>&1; systemctl reload-or-restart nginx; fi
      grep -q ssl_certificate "$file" || say "HTTPS is still missing: install certbot, then run: certbot --nginx -d $DOMAIN --redirect"
      ;;
    caddy)
      has caddy || { [ "$NO_PACKAGES" = 0 ] && packages caddy; } || die "caddy is not installed"
      file=/etc/caddy/$NAME.caddy
      if [ -e "$file" ]; then
        say "$file exists and was left as it is"
      else
        render "$1/selfhost/Caddyfile" >"$file"
        chmod 0644 "$file"
        say "Created $file"
      fi
      if ! grep -q "^import $file\$" /etc/caddy/Caddyfile 2>/dev/null; then
        if [ -e /etc/caddy/Caddyfile ]; then cp -p /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-$NAME"; fi
        printf '\nimport %s\n' "$file" >>/etc/caddy/Caddyfile
        chmod 0644 /etc/caddy/Caddyfile
      fi
      caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1 || die "Caddy refused /etc/caddy/Caddyfile; see: caddy validate --config /etc/caddy/Caddyfile"
      if booted; then systemctl enable caddy >/dev/null 2>&1; systemctl reload-or-restart caddy; fi
      ;;
  esac
}

settings_ok() { # settings_ok [--offline]: runs as the relay's user with nothing else in its environment
  runuser -u "$ACCOUNT" -- env -i "$PREFIX/bin/node" "--env-file=$ETC/relay.env" "$PREFIX/current/dist/selfhost/check.js" "$@"
}

answers() { # answers PATH: the HTTP status, 000 when nothing answers
  "$PREFIX/bin/node" -e '
    fetch(process.argv[1], { signal: AbortSignal.timeout(5000) }).then((r) => console.log(r.status), () => console.log("000"))
  ' "http://127.0.0.1:$(setting PORT)$1"
}

wait_ready() {
  for _ in $(seq 1 20); do
    if [ "$(answers /readyz)" = 204 ]; then return 0; fi
    sleep 1
  done
  return 1
}

start_store() {
  systemctl enable "$NAME-redis.service" >/dev/null 2>&1
  if [ "$STORE_CHANGED" = 1 ]; then systemctl restart "$NAME-redis.service"; else systemctl start "$NAME-redis.service"; fi
}

restart_relay() {
  systemctl enable "$NAME.service" >/dev/null 2>&1
  systemctl reset-failed "$NAME.service" 2>/dev/null || true
  systemctl restart "$NAME.service" && wait_ready
}

prune_releases() { # keeps the current release and the one before it
  local older
  for older in "$PREFIX"/releases/*; do
    case "$(basename "$older")" in
      "$(link_version current)" | "$(link_version previous)") ;;
      *) remove_tree "$older" ;;
    esac
  done
}

do_install() {
  local from version before earlier
  from=$(readlink -f "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/..")
  [ -f "$from/dist/selfhost/server.js" ] && [ -d "$from/node_modules" ] \
    || die "this folder is not a built release. Download hitechcloud-mail-push-<version>.tar.gz, or run scripts/package.sh"
  version=$(version_of "$from")
  [ -n "$version" ] || die "package.json has no version"

  mkdir -p "$PREFIX/releases" "$PREFIX/bin" "$PREFIX/node" "$ETC"
  chmod 0755 "$PREFIX" "$PREFIX/releases" "$PREFIX/bin" "$PREFIX/node"
  install_store
  install_node
  make_account
  install -d -m 0700 -o "$ACCOUNT" -g "$ACCOUNT" "$STATE"
  write_settings "$from"

  before=$(link_version current)
  earlier=$(link_version previous)
  copy_release "$from" "$version"
  point current "releases/$version"
  if [ -n "$before" ] && [ "$before" != "$version" ]; then point previous "releases/$before"; fi
  ln -sfn "$PREFIX/current/selfhost/install.sh" "$CTL"
  write_units "$PREFIX/current"
  say "Release $version is in $PREFIX/current"
  [ -z "$PROXY" ] || set_up_proxy "$PREFIX/current"

  if ! settings_ok --offline; then
    say ""
    say "Not started yet. Fill in $ETC/relay.env, then run this again: $NAME install"
    if booted; then start_store; fi
    return 0
  fi
  if ! booted; then
    warn "systemd does not run this machine: nothing was started. The units are in $UNITS"
    return 0
  fi
  start_store
  if restart_relay; then
    prune_releases
    say "The relay $version is running and ready on 127.0.0.1:$(setting PORT)"
    return 0
  fi
  if [ -n "$before" ] && [ "$before" != "$version" ]; then
    warn "release $version did not become ready; going back to $before"
    switch_to "$before"
    # Forget the broken release, so that a later rollback cannot pick it.
    if [ -n "$earlier" ] && [ "$earlier" != "$version" ]; then point previous "releases/$earlier"; else rm -f /opt/hitechcloud-mail-push/previous; fi
    remove_tree "$PREFIX/releases/$version"
    exit 1
  fi
  die "the relay did not become ready; see: journalctl -u $NAME -n 50"
}

# ---- after the install -----------------------------------------------------------------

installed() { [ -L "$PREFIX/current" ] || die "the relay is not installed in $PREFIX"; }

switch_to() { # switch_to VERSION
  local now
  now=$(link_version current)
  point current "releases/$1"
  [ "$now" = "$1" ] || point previous "releases/$now"
  write_units "$PREFIX/current"
  if booted; then
    start_store
    restart_relay || die "release $1 did not become ready; see: journalctl -u $NAME -n 50"
    say "The relay $1 is running and ready"
  else
    say "Release $1 is in $PREFIX/current"
  fi
}

do_rollback() {
  installed
  local to=${1:-$(link_version previous)}
  [ -n "$to" ] || die "there is no earlier release"
  [[ "$to" =~ ^[0-9A-Za-z][0-9A-Za-z.+-]*$ ]] && [ -d "$PREFIX/releases/$to" ] || die "release $to is not in $PREFIX/releases"
  switch_to "$to"
}

do_check() {
  installed
  local bad=0 unit status
  say "release: $(link_version current)"
  settings_ok || bad=1
  if booted; then
    for unit in "$NAME-redis" "$NAME"; do
      status=$(systemctl is-active "$unit.service" || true)
      say "$unit: $status"
      [ "$status" = active ] || bad=1
    done
  fi
  for unit in /healthz /readyz; do
    status=$(answers "$unit")
    say "$unit: $status"
    [ "$status" = 204 ] || bad=1
  done
  return "$bad"
}

do_backup() {
  installed
  local file=${1:-$BACKUPS/$NAME-$(date -u +%Y%m%dT%H%M%SZ).tar.gz} cli
  [ ! -e "$file" ] || die "$file exists"
  install -d -m 0700 "$BACKUPS"
  temp
  mkdir -p "$TMP/backup/etc" "$TMP/backup/data"
  cp -R "$ETC/." "$TMP/backup/etc/"
  link_version current >"$TMP/backup/VERSION"
  if [ -S "$SOCKET" ]; then
    cli=$(store_cli) || die "redis-cli or valkey-cli is missing"
    [ "$("$cli" -s "$SOCKET" SAVE)" = OK ] || die "the store could not save its data"
  fi
  if [ -e "$STATE/dump.rdb" ]; then cp "$STATE/dump.rdb" "$TMP/backup/data/"; fi
  tar -czf "$file.part" -C "$TMP/backup" .
  mv "$file.part" "$file"
  say "Saved $file"
  say "It holds the keys: keep it as private as the server itself"
}

do_restore() {
  installed
  [ -n "${1:-}" ] && [ -f "$1" ] || misuse "restore needs a backup file"
  temp
  mkdir -p "$TMP/restore"
  tar -xzf "$1" -C "$TMP/restore" --no-same-owner
  [ -f "$TMP/restore/etc/relay.env" ] || die "$1 is not a backup of this relay"
  [ -z "$(find "$TMP/restore" -type l)" ] || die "$1 holds links: not a backup this script made"
  if booted; then systemctl stop "$NAME.service" "$NAME-redis.service"; fi
  cp -R "$TMP/restore/etc/." "$ETC/"
  fix_settings_rights
  if [ -f "$TMP/restore/data/dump.rdb" ]; then
    install -m 0600 -o "$ACCOUNT" -g "$ACCOUNT" "$TMP/restore/data/dump.rdb" "$STATE/dump.rdb"
  fi
  if booted; then
    start_store
    restart_relay || die "the relay did not become ready; see: $NAME check"
    say "Restored, running and ready"
  else
    say "Restored"
  fi
}

do_uninstall() {
  local purge=0 file
  case "${1:-}" in '') ;; --purge) purge=1 ;; *) misuse "unknown option $1" ;; esac
  if booted; then systemctl disable --now "$NAME.service" "$NAME-redis.service" >/dev/null 2>&1 || true; fi
  rm -f /etc/systemd/system/hitechcloud-mail-push.service /etc/systemd/system/hitechcloud-mail-push-redis.service /usr/local/sbin/hitechcloud-mail-push
  if booted; then systemctl daemon-reload; fi
  remove_tree /opt/hitechcloud-mail-push
  say "Removed the program and its services"
  if [ "$purge" = 1 ]; then
    remove_tree /etc/hitechcloud-mail-push
    remove_tree /var/lib/hitechcloud-mail-push
    if getent passwd "$ACCOUNT" >/dev/null; then userdel "$ACCOUNT"; fi
    say "Removed settings, keys, data and the user $ACCOUNT"
  else
    say "Kept: $ETC (settings, keys) and $STATE (data). To remove them: delete both folders and the user $ACCOUNT"
  fi
  if [ -d "$BACKUPS" ]; then say "Backups are still in $BACKUPS"; fi
  for file in "/etc/nginx/conf.d/$NAME.conf" "/etc/caddy/$NAME.caddy"; do
    if [ -e "$file" ]; then say "The reverse proxy still has $file: remove it, and its import line for Caddy, yourself"; fi
  done
}

# ---- arguments -------------------------------------------------------------------------

DOMAIN='' PROXY='' WITH_NODE=0 NO_PACKAGES=0
command=install
case "${1:-}" in
  '' | --domain | --proxy | --with-node | --no-packages) ;;
  -h | --help | help) usage; exit 0 ;;
  *) command=$1; shift ;;
esac

case "$command" in
  install | upgrade)
    while [ $# -gt 0 ]; do
      case "$1" in
        --domain) DOMAIN=${2:-}; shift ;;
        --proxy) PROXY=${2:-}; shift ;;
        --with-node) WITH_NODE=1 ;;
        --no-packages) NO_PACKAGES=1 ;;
        -h | --help) usage; exit 0 ;;
        *) misuse "unknown option $1" ;;
      esac
      shift || misuse "a value is missing"
    done
    if [ -n "$DOMAIN" ]; then
      [[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$ ]] || misuse "--domain takes a name such as push.example.com"
    fi
    case "$PROXY" in '' | nginx | caddy) ;; *) misuse "--proxy takes nginx or caddy" ;; esac
    if [ -n "$PROXY" ] && [ -z "$DOMAIN" ]; then misuse "--proxy needs --domain"; fi
    need_root
    do_install
    ;;
  check) need_root; do_check ;;
  rollback) need_root; do_rollback "$@" ;;
  backup) need_root; do_backup "$@" ;;
  restore) need_root; do_restore "$@" ;;
  uninstall) need_root; do_uninstall "$@" ;;
  *) misuse "unknown command $command" ;;
esac
