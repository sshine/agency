#!/usr/bin/env bash
#
# Fallback installer: link every plugin in this checkout into OpenCode's global
# plugin directory.
#
# `agency-manager install` is the primary installer. This script is kept for a
# checkout without the binary and links every directory under plugins/authored/
# and plugins/vendored/ by its basename.
#
# OpenCode discovers each directory under its plugins directory, so a symlink per
# plugin keeps the checkout as the source of truth and /reload picks up edits.
#
#   ./scripts/link-plugins.sh           link every plugin
#   ./scripts/link-plugins.sh --remove  remove those links again
#
# Set OPENCODE_PLUGINS_DIR to target another directory.

set -euo pipefail

root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
target=${OPENCODE_PLUGINS_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins}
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
# plugins/<source>/<name>/: the source is authored or vendored, the basename is
# the plugin name and the link name.
for source in "$root"/plugins/*/*/; do
  [[ -d $source ]] || continue
  source=${source%/}
  name=$(basename "$source")
  [[ $name == .* ]] && continue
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
