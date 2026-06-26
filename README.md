# ask — personal knowledge search

Instead of `grep`, run `ask`:

```
ask "How did we solve that HubSpot island hydration bug?"
```

`ask` runs the **Claude Agent SDK** read-only over your code — riding your
**Claude subscription** (no API key needed), the same auth the `claude` CLI
uses. It searches agentically and prints a concise answer with `file:line` and
commit citations — rendered as clean terminal markdown (headings, bullets,
tables, colored code spans). A smooth live status line shows what it's
searching. No index, nothing to keep fresh — it reads the live working tree
every time. Output is raw markdown when piped; set `NO_COLOR` to disable styling.

**Sources searched:** source code, git history, repo docs/READMEs, **and your
Claude Code conversation transcripts** (`~/.claude/projects/…/*.jsonl`). The
transcripts are the key bit: they hold the reasoning, dead-ends, and decisions
that get discussed but never committed — so questions like *"what did we
conclude about X"* or *"what issues did we run into"* actually get answered.
Use `--code-only` to skip transcripts when you just want the code.

**Read-only by construction.** A `canUseTool` guard permits only `Read`,
`Grep`, `Glob`, and read-only `git`/`rg` Bash; everything else (Write, Edit,
network, arbitrary shell) is denied. It cannot modify your repos.

## Install

```sh
cd ~/Sites/ask && npm install            # pulls @anthropic-ai/claude-agent-sdk
ln -s ~/Sites/ask/ask.mjs ~/.local/bin/ask   # already on PATH
```

Requires: Node ≥ 18, a logged-in `claude` (subscription), and — for handoff —
`muxy`. No `ANTHROPIC_API_KEY`.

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

**Continue.** After an answer (in an interactive terminal) a menu offers: `[1]`
continue here — resumes the exact Agent-SDK session via `claude --resume`;
`[2]` send to a running Claude; `[3]` done. Same actions as `--chat` / `--send`
(menu is suppressed when output is piped).

**Handoff.** `--send` finds panes whose title starts with `✳` (Claude Code
sessions) via `muxy list-panes`, then pastes *"Earlier I asked … ask answered …
Follow-up …"* into the chosen pane with `muxy send` + `send-keys Enter`. One
match auto-targets; several show a picker; none falls back to the clipboard.

## Config

| Env | Default | Meaning |
|-----|---------|---------|
| `KNOWLEDGE_ROOT` | `~/Sites` | default search root |
| `ASK_MODEL` | `sonnet` | model alias for queries (e.g. `opus` for deeper reasoning) |

## Layout

- `ask.mjs` — the CLI (Node ESM, no build step).
- `lib.mjs` — pure logic (scope, transcript glob, pane detection, read-only
  Bash allowlist, status line, prompt builder).
- `test/lib.test.mjs` — `node --test` unit tests for all of `lib.mjs`.

```sh
npm test    # node --test
```

## Design

See [`docs/superpowers/specs/2026-06-26-ask-knowledge-search-design.md`](docs/superpowers/specs/2026-06-26-ask-knowledge-search-design.md).
