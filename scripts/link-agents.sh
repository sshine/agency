#!/usr/bin/env bash
#
# Fallback installer: link every agent in this checkout into OpenCode's global
# agents directory.
#
# `agency-manager install` is the primary installer. This script is kept for a
# checkout without the binary and links every agent below agents/authored/ and
# agents/vendored/ by its filename.
#
# OpenCode discovers each Markdown file under its agents directory, so a symlink
# per agent keeps the checkout as the source of truth and config reloads pick up
# edits.
#
#   ./scripts/link-agents.sh           link every agent
#   ./scripts/link-agents.sh --remove  remove those links again
#
# Set OPENCODE_AGENTS_DIR to target another directory.

set -euo pipefail

root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
target=${OPENCODE_AGENTS_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/agents}
remove=false

case ${1:-} in
--remove) remove=true ;;
"") ;;
*)
  echo "usage: $(basename "$0") [--remove]" >&2
  exit 2
  ;;
esac

mkdir -p "$target"

status=0
# agents/<source>/<name>.md: the source is authored or vendored.
for source in "$root"/agents/*/*.md; do
  [[ -e $source ]] || continue
  name=$(basename "$source")
  link="$target/$name"

  if $remove; then
    if [[ -L $link && $(readlink "$link") == "$source" ]]; then
      rm "$link"
      echo "removed  $name"
    fi
    continue
  fi

  if [[ -L $link ]]; then
    if [[ $(readlink "$link") == "$source" ]]; then
      echo "ok       $name"
    else
      echo "refusing to replace $link: it points at $(readlink "$link"), not $source" >&2
      status=1
    fi
    continue
  fi

  if [[ -e $link ]]; then
    echo "refusing to replace $link: it is not a symlink" >&2
    status=1
    continue
  fi

  ln -s "$source" "$link"
  echo "linked   $name -> $source"
done

if $remove && [[ -d $target ]] && [[ -z $(ls -A "$target") ]]; then
  rmdir "$target"
fi

exit "$status"
