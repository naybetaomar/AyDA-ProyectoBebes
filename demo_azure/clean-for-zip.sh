#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY_RUN=false

if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
elif [[ "$#" -gt 0 ]]; then
  echo "Uso: bash clean-for-zip.sh [--dry-run]"
  exit 2
fi

remove_path() {
  local target="$1"
  if [[ -e "$target" || -L "$target" ]]; then
    printf '%s %s\n' "$([[ "$DRY_RUN" == true ]] && printf 'Would remove:' || printf 'Removing:')" "${target#"$ROOT"/}"
    if [[ "$DRY_RUN" == false ]]; then
      rm -rf -- "$target"
    fi
  fi
}

while IFS= read -r -d '' directory; do
  remove_path "$directory"
done < <(find "$ROOT" -type d -name node_modules -prune -print0)

for relative in \
  .cache \
  .tmp \
  coverage \
  .nyc_output \
  build \
  frontend/.cache \
  frontend/.tmp \
  frontend/coverage \
  frontend/.nyc_output \
  frontend/build \
  database/.cache \
  database/.tmp \
  gateway/.cache \
  gateway/.tmp; do
  remove_path "$ROOT/$relative"
done

while IFS= read -r -d '' file; do
  remove_path "$file"
done < <(find "$ROOT" -type f \( -name '*.tsbuildinfo' -o -name 'npm-debug.log*' -o -name 'yarn-debug.log*' -o -name 'yarn-error.log*' -o -name 'pnpm-debug.log*' \) -print0)

remove_path "$ROOT/frontend/output.css"

if [[ "$DRY_RUN" == true ]]; then
  echo "Dry run finalizado; no se borró ningún archivo."
else
  echo "Limpieza completada. Se conservaron frontend/dist y los datos/configuración del proyecto."
fi
