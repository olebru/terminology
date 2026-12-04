#!/bin/bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
version="$(node -p "JSON.parse(require('node:fs').readFileSync('$root/.claude-plugin/plugin.json', 'utf8')).version")"

echo "== claude plugin validate"
claude plugin validate "$root"

echo "== tests"
node --test "$root/tests/"

echo "== edit hook with a warm glossary cache"
node --test --test-reporter=spec --test-name-pattern="warm glossary cache" "$root/tests/hooks.test.mjs"

echo "== version"
tag="$(git -C "$root" describe --exact-match --tags HEAD 2>/dev/null || true)"
if [ -z "$tag" ]; then
  echo "HEAD has no tag; a release tag for this commit is v$version"
elif [ "$tag" != "v$version" ]; then
  echo "The tag $tag of HEAD differs from v$version in .claude-plugin/plugin.json" >&2
  exit 1
else
  echo "HEAD is tagged $tag"
fi
