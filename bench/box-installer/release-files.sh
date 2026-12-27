#!/bin/bash
# bash release-files.sh <copy of the source> <inputs folder>: builds the app as release 0.0.2, as the
# publish job does, and writes <inputs folder>/release-0.0.2.tar. The producer's three
# variables below must be set, and this checkout's packages installed.
set -euo pipefail
source="$(cd "$1" && pwd)" inputs="$2" version=0.0.2
repo="$(cd "$(dirname "$0")/../.." && pwd)"
commit="$(cat "$inputs/source-commit.txt")"
declaration="packages/fiscal-verifactu/declarations/v$version.md"
[ ! -e "$source/.git" ] || { echo "Use a copy of the source that is not a git checkout." >&2; exit 1; }
[ ! -e "$repo/$declaration" ] || { echo "$declaration exists: use a version never released." >&2; exit 1; }
(cd "$repo/packages/fiscal-verifactu" && pnpm exec tsx --input-type=module -e 'import { nodeIo, runDeclarationCommand } from "./src/declaration/command.js";
  process.exitCode = await runDeclarationCommand(process.argv.slice(2), { ...nodeIo(), root: process.argv[1] });' \
  -- "$source/packages/fiscal-verifactu" write --version "$version" --place Nowhere --date "$(date -u +%F)")
docker build --platform linux/amd64 --target runtime \
  --build-arg WAITRON_BUILD_ID="$commit" \
  --build-arg WAITRON_SOURCE_METADATA="$commit:$(git -C "$repo" show -s --format=%ct "$commit")" \
  --build-arg WAITRON_RELEASE_VERSION="$version" \
  --build-arg WAITRON_PRODUCER_NAME="$WAITRON_PRODUCER_NAME" \
  --build-arg WAITRON_PRODUCER_TAX_ID="$WAITRON_PRODUCER_TAX_ID" \
  --build-arg WAITRON_PRODUCER_ADDRESS="$WAITRON_PRODUCER_ADDRESS" \
  -f "$source/deploy/Dockerfile" -t waitron-b3-release:rehearsal "$source"
docker run --rm --platform linux/amd64 --entrypoint sh waitron-b3-release:rehearsal -c \
  'cd /app && tar -cf - *.js declaration' > "$inputs/release-$version.tar"
tar -tf "$inputs/release-$version.tar" | grep -x declaration/release.json
