#!/bin/sh
# Builds ./public, the only folder Cloudflare publishes.
# A file is public only if it is BOTH saved in git AND matches a line below.
# So docs/, uniform-mockup/, .claude/, notes, settings files and any stray
# file sitting in the folder are never copied.
set -eu
cd "$(dirname "$0")/.."

rm -rf public
mkdir public

# Root files by type, plus the two public folders. Tracked files only.
git -c core.quotepath=off ls-files -- \
  ':(glob)*.html' ':(glob)*.css' ':(glob)*.js' ':(glob)*.ico' ':(glob)*.txt' \
  ':(glob)*.xml' ':(glob)*.pdf' ':(glob)*.webmanifest' 'Images' 'blog' |
while IFS= read -r f; do
  mkdir -p "public/$(dirname "$f")"
  cp "$f" "public/$f"
done

count=$(find public -type f | wc -l | tr -d ' ')
if [ "$count" -lt 10 ]; then
  echo "public/ has only $count files: something is wrong, stopping" >&2
  exit 1
fi
echo "public/ built: $count files"
