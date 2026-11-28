# One package per plugin, named after its path below plugins/:
# `nix build .#"authored/turn-timer"`. Derivation names replace the slash with a
# dash.
#
# The package is the plugin directory copied into the store, package.json and
# all, so it can be symlinked into ~/.config/opencode/plugins exactly like a
# checkout directory. OpenCode resolves the entry point through package.json's
# exports map.
{ config, ... }:
let
  names = config.opencode-plugins.names;

  source = name: ../plugins + "/${name}";

  derivationName = name: builtins.replaceStrings [ "/" ] [ "-" ] name;
in
{
  perSystem =
    { pkgs, lib, ... }:
    {
      packages = lib.genAttrs names (
        name:
        pkgs.runCommandLocal "opencode-plugin-${derivationName name}" { } ''
          mkdir -p $out
          cp -R ${source name}/. $out/
        ''
      );
    };
}
