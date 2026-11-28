# The set of plugins is the checkout itself: every directory under
# plugins/authored/ and plugins/vendored/ is one plugin, named by its path
# relative to plugins/ (for example `authored/turn-timer`). Discovery happens
# once here so packages and checks cannot disagree about what exists.
#
# Plugins must be git-tracked, because flakes only see tracked files. That makes
# `git add plugins/<source>/<name>` the only registration step for a new plugin.
{ lib, ... }:
let
  sources = [
    "authored"
    "vendored"
  ];

  scan =
    source:
    let
      dir = ../plugins + "/${source}";
    in
    if builtins.pathExists dir then
      map (name: "${source}/${name}") (
        lib.attrNames (lib.filterAttrs (_: type: type == "directory") (builtins.readDir dir))
      )
    else
      [ ];
in
{
  options.opencode-plugins.names = lib.mkOption {
    type = lib.types.listOf lib.types.str;
    default = lib.concatMap scan sources;
    defaultText = lib.literalExpression ''[ "authored/<name>" "vendored/<name>" ]'';
    description = ''
      Plugin paths below plugins/, in the order the flake exposes them. Each is
      `<source>/<name>`, where <source> is `authored` or `vendored`. Override to
      build or check only a subset.
    '';
  };
}
