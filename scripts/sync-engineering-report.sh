#!/usr/bin/env bash
# Synchronize living engineering reports (docs/engineering/*.md) into the
# founder's Obsidian vault. The repository copies are authoritative; this
# script only mirrors them. Safe to re-run: files are overwritten in place,
# unrelated vault content is never touched.
#
# Usage:
#   scripts/sync-engineering-report.sh <vault-engineering-dir>
#   OBSIDIAN_ENGINEERING_DIR=<dir> scripts/sync-engineering-report.sh
set -euo pipefail

dest="${OBSIDIAN_ENGINEERING_DIR:-${1:-}}"
if [[ -z "$dest" ]]; then
  echo "usage: $0 <vault-engineering-dir> (or set OBSIDIAN_ENGINEERING_DIR)" >&2
  exit 2
fi
case "$dest" in
  /|/home|/home/*/.config|/mnt|/mnt/data|/mnt/data/real_estate_portal)
    echo "refusing unsafe destination: $dest" >&2
    exit 2
    ;;
esac

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src_dir="$repo_root/docs/engineering"
if [[ ! -d "$src_dir" ]]; then
  echo "no engineering reports directory: $src_dir" >&2
  exit 1
fi

# Never synchronize into the repository itself (avoids loops/duplicates).
case "$dest" in
  "$repo_root"|"$repo_root"/*)
    echo "refusing destination inside the repository: $dest" >&2
    exit 2
    ;;
esac

mkdir -p "$dest"
shopt -s nullglob
reports=("$src_dir"/*.md)
if [[ ${#reports[@]} -eq 0 ]]; then
  echo "no reports found in $src_dir" >&2
  exit 1
fi
for f in "${reports[@]}"; do
  cp "$f" "$dest/$(basename "$f")"
  echo "synced: $(basename "$f") -> $dest/$(basename "$f")"
done
