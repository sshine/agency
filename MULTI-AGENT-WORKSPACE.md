# Multi-agent workspace

While git worktrees may be in use, multiple agents may still work within the same worktree.

When staging and committing files, don't use `git add -A`, `git add .`, or `git commit -a`.

Stage exactly what you intend to commit. Prior to committing, check what's staged.

Things may be staged by others because they seem relevant to bundle; just make that assessment.

Avoid competing to commit. Single worktrees should be low traffic on commit activity, but may have
many unstaged artifacts.

Avoid committing random unstaged notes (typically .md files).

Nix-heavy projects may have many things staged because flakes require staged or committed to include
changes in a store derivation. In that case, ask if things that are staged should be committed in
logical units and present a brief suggestion for commit titles (not entire bodies unless confirmed).
