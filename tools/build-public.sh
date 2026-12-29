#!/bin/sh
# Builds what Cloudflare publishes:
#   ./public                  the website files, and nothing else
#   ./build/asset-paths.json  every published address, lower case -> real,
#                             read by src/worker.js so capitals never matter
#
# A file is public only if it is BOTH saved in git AND matches a line below.
# So docs/, uniform-mockup/, .claude/, .md notes, settings files and any stray
# file sitting in the folder are never copied.
set -eu
cd "$(dirname "$0")/.."

rm -rf public build
mkdir public build

# ---- 1. Copy: root files by type, plus the two public folders. Tracked files only.
git -c core.quotepath=off ls-files -- \
  ':(glob)*.html' ':(glob)*.css' ':(glob)*.js' ':(glob)*.ico' ':(glob)*.txt' \
  ':(glob)*.xml' ':(glob)*.pdf' ':(glob)*.webmanifest' 'Images' 'blog' > build/files.txt

while IFS= read -r f; do
  mkdir -p "public/$(dirname "$f")"
  cp "$f" "public/$f"
done < build/files.txt

count=$(wc -l < build/files.txt | tr -d ' ')
if [ "$count" -lt 10 ]; then
  echo "only $count files to publish: something is wrong, stopping" >&2
  exit 1
fi

# ---- 2. Two files whose names differ only by capitals cannot both be served.
clash=$(tr '[:upper:]' '[:lower:]' < build/files.txt | sort | uniq -d)
if [ -n "$clash" ]; then
  echo "file names differ only by capitals, stopping: $clash" >&2
  exit 1
fi

# ---- 3. The address list for the Worker: one "lower": "real" line for each file.
# A quote or backslash in a file name would break the list, so refuse it.
if grep -q '["\\]' build/files.txt; then
  echo 'a file name holds a " or \ character, stopping' >&2
  exit 1
fi
{
  echo "{"
  sep=""
  while IFS= read -r f; do
    lower=$(printf '%s' "$f" | tr '[:upper:]' '[:lower:]')
    printf '%s  "/%s": "/%s"' "$sep" "$lower" "$f"
    sep=",
"
  done < build/files.txt
  echo ""
  echo "}"
} > build/asset-paths.json

echo "public/ built: $count files"
