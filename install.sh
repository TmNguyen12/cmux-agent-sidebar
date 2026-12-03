#!/bin/bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dest_dir="$HOME/.config/cmux/sidebars"
hook_dest="$HOME/.config/cmux/hooks/questions-stop.mjs"
names=(agents questions)

hook=false
case "${1:-}" in
  "") ;;
  --hook) hook=true ;;
  *) echo "usage: ./install.sh [--hook]" >&2; exit 1 ;;
esac

command -v cmux >/dev/null 2>&1 || { echo "cmux is not on PATH; install cmux first" >&2; exit 1; }

refuse_symlinked_destinations_before_writing_any() {
  dests=()
  for name in "${names[@]}"; do dests+=("$dest_dir/$name.js"); done
  if $hook; then dests+=("$hook_dest"); fi
  for dest in "${dests[@]}"; do
    if [ -L "$dest" ]; then
      echo "$dest is a symlink to $(readlink "$dest"); update that file, or remove the link and rerun" >&2
      exit 1
    fi
  done
}

install_with_backup() {
  src="$1"
  dest="$2"
  if [ -e "$dest" ] && ! cmp -s "$src" "$dest"; then
    cp "$dest" "$dest.bak.$(date +%s)"
    echo "backed up your existing $dest"
  fi
  install -m 0644 "$src" "$dest"
  echo "installed $dest"
}

mkdir -p "$dest_dir"
refuse_symlinked_destinations_before_writing_any
for name in "${names[@]}"; do
  install_with_backup "$here/sidebars/$name.js" "$dest_dir/$name.js"
done
if $hook; then
  mkdir -p "$(dirname "$hook_dest")"
  install_with_backup "$here/hooks/questions-stop.mjs" "$hook_dest"
fi

for name in "${names[@]}"; do
  cmux sidebar validate "$name"
done
echo
echo "Show agents in the left sidebar:    cmux sidebar select agents"
echo "Or open it as a pane:               cmux sidebar open agents"
echo "Show questions in the right panel:  cmux right-sidebar set custom questions"
if $hook; then
  echo
  echo "To turn on the hook, add this Stop entry to \"hooks\" in ~/.claude/settings.json:"
  cat <<'JSON'
"Stop": [
  { "hooks": [{ "type": "command", "command": "node ~/.config/cmux/hooks/questions-stop.mjs", "timeout": 10 }] }
]
JSON
fi
