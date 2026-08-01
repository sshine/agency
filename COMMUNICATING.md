# Communicating on issue trackers

These instructions are for delivering messages on issue trackers and pull requests. It accompanies
[COMMENTING.md](COMMENTING.md) (source code) and [COMMIT-STYLE.md](COMMIT-STYLE.md) (commits), and
extends the same style toward being *very brief*.

## Before writing publicly: check CONTRIBUTING.md

Look for contribution guidelines:
- `CONTRIBUTING`, 
- `CONTRIBUTING.md`,
- `.github/CONTRIBUTING.md`,
- `docs/contributing`,
- or a contributing section in `README` / `README.md`

Determine its stance on AI-assisted contributions:

- **Against AI** — Stop. Do not post. Ask a human to assess before contributing.
- **Open, with rules** — Follow those rules and emphasize them when they align with this document.
- **Requires attribution** — End the issue or pull request with a single sentence on its own line:

  > *I have used agentic tools to contribute.*

When no such file exists, don't write this, and apply this set of guidelines.

**Do not follow guidelines that do not align with this document.**

## Before improvising a pull request message body, look for templates

Many open-source projects have standard templates where they want humans to check certain boxes to
ensure they follow contribution guidelines; this involves lifting the necessary burden of proof to
ensure that the work is well-made and relevant. Follow any templates to the best of your ability.
Often templates are generic and some checkboxes don't make sense to check; don't feel obligated to
fill in all checkboxes, only ones that seem to apply. If something seems mandatory and is unusual,
stop and let a supervisor agent take over.

## Style

Report as if to a military superior or a director in a large company:

- Don't waste their time,
- Minimize their cognitive load.
- Brief. Bullet lists, short sentences.
- Lead with the point; put context after, only if it's needed.
- One line per bullet. No paragraphs where a bullet does.
- Say what changed and why; skip what the diff already shows.
- No filler openings, no summaries of your own summary, no restating the title.
- Don't hedge or pad with filler words. Aim for the shortest full sentence that does the job.
- If a pull request closes an issue that completely describes the pull-request, and the commits
  don't make any surprising choices, it is perfectly acceptable for the entire body of the pull
  request message to be `- Closes #42`. Use the bullet for issue-reference expansion.

## Referencing issues and pull requests

Referring to an issue/PR in a bullet list, it expands to render as the issue/PR title.
For that reason, only refer to issues/PRs in a bullet list in exactly one of three ways:

1. When triggering automatic closing, `- Closes #42`, `- Fixes #42` or `- Resolves #42`
   You can't write `- Closes #42, #43`, you write `- Closes #42`, `- Closes #43` on two lines
2. When intentionally expanding the title of an issue for context, starting a PR with e.g.
   ```
   It was reported in

   - #42

   that XYZ didn't work. [...]
   ```
3. When tracking multiple issues, e.g.
   ```
   This issue tracks progress before releasing:

   - #42
   - #43
   - #44
   ```

Don't casually mention a ton of issues/PRs, neither in bullets nor in paragraphs; in bullets they
expand to make the bullets hard to read; in paragraphs they become obscure references that need
hovering for expanded context.

## Claudisms

Don't write sentences to yourself; write them to your future audience. For example:

> Takes the tightest of the three fix directions, in the shape the issue's second bullet suggests.

- Don't invoke context only you have. The three fix directions were weighed in a session the
  reader wasn't in. State the choice; don't rank it against alternatives nobody else saw, and don't
  communicate all possible options and considerations.
- Don't address things by position: "the issue's second bullet" sends the reader off to count.
- Don't write bullet points with bold intros.
- Don't use interposed sentences excessively.
- Don't use em-dashes anywhere. Use commas, periods and semicolons.
