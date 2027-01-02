#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Packs the self-hosted relay as the release workflow does: the built server with its production
# node_modules, the installer, the documents and a SHA-256 file. Needs Node.js 24 and pnpm.
#
#   scripts/package.sh [VERSION]      # the version of package.json unless given, into out/
set -euo pipefail
cd "$(dirname "$0")/.."
version=${1:-$(node -p 'require("./package.json").version')}
name=hitechcloud-mail-push-$version
stage=out/$name
if [ -e "$stage" ]; then
  echo "error: $stage exists: move it away first" >&2
  exit 1
fi

pnpm install --frozen-lockfile
pnpm build
mkdir -p "$stage/docs/vi"
cp -R dist selfhost package.json pnpm-lock.yaml pnpm-workspace.yaml .env.example LICENSE NOTICE \
  CHANGES-HITECHCLOUD.md CHANGELOG.md README.md README.vi.md "$stage/"
cp docs/REFERENCE.md "$stage/docs/"
cp docs/vi/*.md "$stage/docs/vi/"
# A flat node_modules without links into pnpm's store, so it can be copied anywhere.
(cd "$stage" && pnpm install --prod --frozen-lockfile --config.node-linker=hoisted)
chmod -R u=rwX,go=rX "$stage"
tar -C out --owner=0 --group=0 --numeric-owner --sort=name -czf "out/$name.tar.gz" "$name"
(cd out && sha256sum "$name.tar.gz" >"$name.tar.gz.sha256")
echo "out/$name.tar.gz"
