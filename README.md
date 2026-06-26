# ask — personal knowledge search

Instead of `grep`, run `ask`:

```
ask "How did we solve that HubSpot island hydration bug?"
```

`ask` launches Claude Code in headless, read-only mode over your code, searches
it agentically, and prints a concise answer with `file:line` and commit
citations. A live status line shows what it's searching so you're never left
staring at a blank screen. No index, nothing to keep fresh — it reads the live
working tree every time.

**Sources searched:** source code, git history, repo docs/READMEs, **and your
Claude Code conversation transcripts** (`~/.claude/projects/…/*.jsonl`). The
transcripts are the key bit: they hold the reasoning, dead-ends, and decisions
that get discussed but never committed — so questions like *"what did we
conclude about X"* or *"what issues did we run into"* actually get answered.
Use `--code-only` to skip transcripts when you just want the code.

## Install

```sh
ln -s ~/Sites/ask/ask ~/.local/bin/ask   # already on PATH
```

Requires: `claude`, `jq`, `git`, and (for handoff) `muxy`.

## Usage

```
ask "your question"        # answer + sources (code + git + docs + transcripts)
ask --code-only "question" # skip conversation transcripts
ask -a "question"          # force-search all of ~/Sites
ask --here "question"      # force-search the current repo
ask --chat                 # continue the last answer in an interactive session
ask --send [follow-up]     # hand the last answer to a Claude running in another muxy pane
```

**Scope.** Inside a git repo, `ask` searches just that repo. Anywhere else it
searches all of `$KNOWLEDGE_ROOT` (default `~/Sites`). Override with `-a/--all`
or `--here`.

**Continue.** After an answer, a menu offers: `[1]` continue here (resumes the
exact session), `[2]` send to a running Claude, `[3]` done. The same actions
are available directly as `--chat` / `--send` (and the menu is suppressed when
output is piped).

**Handoff.** `--send` finds panes whose title starts with `✳` (Claude Code
sessions) via `muxy list-panes`, then pastes *"Earlier I asked … ask answered …
Follow-up …"* into the chosen pane with `muxy send` + `send-keys Enter`. One
match auto-targets; several show a picker; none falls back to the clipboard.

## Config

| Env | Default | Meaning |
|-----|---------|---------|
| `KNOWLEDGE_ROOT` | `~/Sites` | default search root |
| `ASK_MODEL` | `sonnet` | model for queries (e.g. `opus` for deeper reasoning) |

## Tests

```sh
bash test/ask.test.sh
```

Dependency-free shell tests covering scope resolution, pane detection, and the
handoff-message builder.

## Design

See [`docs/superpowers/specs/2026-06-26-ask-knowledge-search-design.md`](docs/superpowers/specs/2026-06-26-ask-knowledge-search-design.md).
