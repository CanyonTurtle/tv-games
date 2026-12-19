#!/usr/bin/env bash
# Builds the deployable site into OUT with cache busting:
#   - this build's code goes under v/BUILD/, so a browser can never mix two
#     builds' files; index.html points there and carries <meta name="build">
#   - version.json names the build, for pages already open (src/update.js)
#   - the last KEEP commits' code stays under v/<their build>/ too, so a page
#     still open (or an index.html a browser kept for a few minutes) finds
#     its own files after a deploy
# BUILD is a commit's short sha (the Pages workflow builds HEAD).
#
#   scripts/build_site.sh OUT [KEEP]     (KEEP: 8; needs the git history)
set -euo pipefail
out="$1"
keep="${2:-8}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
build=$(git rev-parse --short=10 HEAD)
rm -rf "$out"
mkdir -p "$out/v"

# Earlier builds, oldest first (only their code: src and styles.css)
for sha in $(git log -n "$keep" --format=%h --abbrev=10 HEAD -- src styles.css | tail -n +1); do
  [[ "$sha" == "$build" ]] && continue
  mkdir -p "$out/v/$sha"
  git archive "$sha" src styles.css 2>/dev/null | tar -x -C "$out/v/$sha" || rm -rf "$out/v/$sha"
done

# This build, from the working tree
mkdir -p "$out/v/$build"
cp -r src styles.css "$out/v/$build/"
version=$(sed -n 's/^export const VERSION = "\(.*\)";$/\1/p' src/config.js)
[[ -n "$version" ]] || { echo "VERSION not found in src/config.js" >&2; exit 1; }
sed -e "s#href=\"styles.css\"#href=\"v/$build/styles.css\"#" \
    -e "s#src=\"src/app.js\"#src=\"v/$build/src/app.js\"#" \
    -e "s#<meta charset=\"utf-8\" />#<meta charset=\"utf-8\" />\n    <meta name=\"build\" content=\"$build\" />#" \
    index.html > "$out/index.html"
grep -q "v/$build/src/app.js" "$out/index.html" && grep -q "v/$build/styles.css" "$out/index.html" \
  || { echo "index.html wasn't rewritten" >&2; exit 1; }
printf '{"build": "%s", "version": "%s"}\n' "$build" "$version" > "$out/version.json"
echo "built $build ($version) into $out, keeping: $(ls "$out/v" | tr '\n' ' ')"
