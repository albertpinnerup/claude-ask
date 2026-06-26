# `ask` — Personal Knowledge Search — Design

Date: 2026-06-26
Status: Approved for planning

## Purpose

Replace "grep + dig through repos and git log" with a single shell command:

```
ask "How did we solve that HubSpot island hydration bug?"
```

`ask` launches Claude Code in headless mode, scoped read-only to the user's
code, searches it agentically (code + git history + repo docs), and prints a
concise answer with citations. Optionally the user can continue the
conversation interactively, or hand the answer + a follow-up to a Claude
session already running in another muxy pane.

## Non-goals

- No semantic/vector index or embedding pipeline (live agentic search only;
  can be added later if grep-based recall proves insufficient).
- No separate notes vault (the user keeps prose in repo READMEs/docs, not a
  dedicated notes folder).
- No daemon, no background process. Each `ask` is a fresh, stateless run.

## Form factor

- A single bash script lives at `~/Sites/ask/ask`, inside its own git repo
  (`~/Sites/ask/`), which also holds this spec and a README.
- Symlinked onto PATH: `~/.local/bin/ask -> ~/Sites/ask/ask` (`~/.local/bin`
  is already on PATH).

## Sources searched

- **Code** across all repos under `~/Sites`.
- **Git history** — commit messages, `git log`, diffs (`git log -S`, `git
  log --grep`) within those repos.
- **Repo docs / READMEs** — markdown and `docs/` folders inside the repos.

The `Documents/` (OneDrive) folder is intentionally excluded — it's assets, not
notes.

## Search engine

Live agentic search via headless Claude Code (`claude -p`). Claude uses
`Grep`, `Glob`, `Read`, and read-only `Bash` (git / rg) to locate evidence and
answer. No index to build or keep fresh; always reflects the current working
tree and git state.

### Read-only invocation

`claude -p` is invoked with a restricted tool allowlist so it can search but
never mutate, never prompt, never hit the network:

- Allowed: `Read`, `Grep`, `Glob`, `Bash(git:*)`, `Bash(rg:*)`.
- Output captured as JSON (`--output-format json`) so the script can read both
  the answer text and the `session_id` (needed for "continue here").
- Model: **Sonnet** by default (snappy lookups), overridable via `ASK_MODEL`.

## Scope resolution (smart)

1. If the current directory is inside a git repo (`git rev-parse
   --show-toplevel` succeeds) → search root = that repo.
2. Otherwise → search root = `$KNOWLEDGE_ROOT` (default `~/Sites`).
3. Flags override: `--all`/`-a` forces all of `~/Sites`; `--here` forces the
   current directory's repo even from a subshell.

The chosen root is passed as the working directory for the `claude -p` run, and
named explicitly in the prompt.

## Output format

Answer + citations:

- A short, direct prose answer.
- A `Sources:` section listing `file:line` references and relevant commit
  hashes, so the user can jump to the evidence (clickable in muxy/ghostty).

`ask`'s stdout is Claude's final text, passed through unchanged.

## Continuation: chat about the answer

After printing the answer, `ask` stashes state in `~/.cache/ask/last.json`:
`{ question, answer, session_id, root, timestamp }`.

Two ways to continue, exposed both as an interactive menu (default) and as
flags (to skip the menu):

### A. Continue here — `ask --chat` / menu option [1]

Runs `claude --resume <session_id>`, dropping the user into a normal
interactive REPL that continues the exact headless conversation (the answer is
already in history, full context preserved).

### B. Hand off to a running Claude — `ask --send [pane]` / menu option [2]

The user runs `ask` in one pane; another muxy pane is already running an
interactive Claude. `ask` feeds that running session the answer plus a
follow-up, as if typed.

muxy makes this first-class (no tmux, no buffer juggling). Mechanism:

1. `muxy list-panes` → tab-separated `id \t title \t cwd \t active`.
   **Claude Code panes are those whose title starts with `✳`** (Claude sets
   the pane title to the task description with that prefix). Plain shells show
   `user@host:~/path` or a command name.
2. Filter to `✳` panes = candidate live Claude sessions.
   - Exactly one → target it.
   - Several → list them (title + cwd) and let the user pick; `--send <pane>`
     targets a specific id directly.
   - None → fall back to `--chat`, or copy the handoff text to the clipboard
     via `pbcopy` and tell the user.
3. Compose a **single-line** handoff message (newlines flattened to avoid
   premature submission):
   `Earlier I asked: «Q». ask answered: «A». Follow-up: «new prompt».`
4. `muxy send --pane <id> "<message>"` then
   `muxy send-keys --pane <id> Enter`.
5. Optional: `muxy read-screen --pane <id>` to verify the pane is at a Claude
   prompt before sending (nice-to-have; not required for v1).

The follow-up prompt: in the interactive menu, `ask` prompts for it; via flag,
`ask --send "follow-up text"` takes it as an argument (empty = just hand over
the answer).

### Menu vs flags

Both are supported. Plain `ask "Q"` prints the answer, then shows:

```
[1] continue here   [2] send to running claude (<pane title>)   [3] done
```

Ignoring it (or `[3]`) exits cleanly — so `ask "Q"` stays grep-like and
scriptable. Flags (`--chat`, `--send`) jump straight to an action and skip the
menu. If stdout is not a TTY (piped), the menu is suppressed entirely.

## Configuration

- `KNOWLEDGE_ROOT` — default search root (default `~/Sites`).
- `ASK_MODEL` — model for the headless run (default `sonnet`).
- `ask --help` — documents usage and flags.

## Error handling

- `claude` not on PATH → clear message, exit non-zero.
- Empty question and no actionable flag → print usage.
- Not inside a repo and `$KNOWLEDGE_ROOT` missing → clear error.
- `--send` with no `✳` pane found → fall back to clipboard + message (don't
  silently fail).
- `--chat`/`--send` with no prior `last.json` → tell the user to run a query
  first.

## Testing

- `ask --help` prints usage.
- Scope resolution unit tests: cwd inside a repo → repo root; cwd outside →
  `$KNOWLEDGE_ROOT`; `--all` and `--here` overrides. (Shell assertions with a
  temp git repo.)
- Pane detection unit test: feed sample `muxy list-panes` output, assert only
  `✳` rows are selected as targets.
- Handoff message builder: multi-line Q/A flattens to a single line.
- One real end-to-end smoke query against the actual `~/Sites` repos.

## Open questions

None blocking. `read-screen`-based verification and reading the running
session's reply back are deferred as future enhancements.

## Revision 2026-06-26 — status bar + transcripts as a source

Two changes after first use:

1. **Live status bar.** Queries now run with `--output-format stream-json
   --verbose` instead of `json`. `run_query` reads the event stream and renders
   a single self-updating status line on stderr (`⠹  ask · 7s · grep
   render-block`) showing the spinner, elapsed time, and current tool activity
   (`stream_status_label` maps each `tool_use` event to a short label). The
   final `result` event yields the answer text and `session_id`. Rendering is
   gated on `[ -t 2 ]`, so piped/redirected runs stay clean.

2. **Conversation transcripts as a knowledge source.** Code + git + docs miss
   reasoning that was discussed but never committed (e.g. "we concluded the
   webfont fix should be deferred"). That knowledge lives in Claude Code
   transcripts at `~/.claude/projects/<encoded-cwd>/*.jsonl`.
   `transcript_glob` maps the search root to its encoded-prefix glob (catching
   the repo's subdir and worktree sessions; the all-scope root maps to the
   whole `projects/` dir), and the prompt instructs Claude to ripgrep those
   JSONL files for rationale and distinguish discussed-vs-committed. `--code-only`
   opts out.

Trade-off accepted: transcripts can contain secrets, but this is the user's own
machine searching their own data, read-only. Default-on because the missing
reasoning was the whole point of the tool.

## Revision 2026-06-26 — port to Claude Agent SDK (TypeScript/Node)

Re-implemented from bash to a Node ESM CLI on the **Claude Agent SDK**
(`@anthropic-ai/claude-agent-sdk`). Motivation: the bash version shelled out to
`claude -p` and parsed `stream-json` by spawning `jq` per event — fragile, and
running on the 2007-era system bash 3.2. The SDK gives native typed streaming.

Key facts established by empirical verification (the deciding ones were *not*
obvious and one research source was wrong):

- **Auth:** the Agent SDK rides the user's **Claude subscription OAuth** — the
  same login the `claude` CLI uses. Verified `query()` runs with **no
  `ANTHROPIC_API_KEY`** (`apiKeySource=none`). The Anthropic *API* SDK
  (`@anthropic-ai/sdk`) is the wrong tool — it requires an API key the user
  doesn't have. This is the load-bearing distinction.
- **Same engine:** the SDK drives the same claude-code runtime as `claude -p`,
  so billing/behavior are unchanged from the bash version — the port is a
  code-quality upgrade (typed streaming, no jq, modern runtime), not a
  foundational one.

Architecture:

- `lib.mjs` — pure logic (scope resolution, `transcriptGlob`, `claudePanes`,
  `statusLabelFromMessage`/`statusLine`, `bashReadOnly`, `queryPrompt`),
  unit-tested with `node --test` (`test/lib.test.mjs`).
- `ask.mjs` — drives `query({ prompt, options })`. Reads `system/init` for the
  `session_id`, streams `assistant` messages for the live status bar (tool name
  + key input), and takes the final `result.result` as the answer.
- **Read-only enforcement** via a `canUseTool` callback: allow `Read`/`Grep`/
  `Glob` and Bash only when `bashReadOnly(cmd)` passes (positive allowlist of
  read-only `git`/`rg`, metachar/`rm`/`sudo` block); `disallowedTools` strips
  `Write`/`Edit`/`Task`/`WebFetch`/etc. from context. Verified: it refuses to
  create a file or `touch` a marker.
- **Transcripts** outside cwd are reachable via `additionalDirectories:
  [~/.claude/projects]`.
- `--chat` shells to `claude --resume <session_id>` (same session store); the
  muxy handoff (`--send`) is unchanged shell-outs.

No build step (plain `.mjs`); the one new cost is an `npm install`
(`node_modules`, gitignored).
