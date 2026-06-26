// Pure, dependency-free logic for `ask`. No SDK import here so it stays unit-testable.

export const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// Collapse newlines/tabs/runs of spaces into single spaces; trim ends.
export function oneline(s) {
  return String(s ?? "").replace(/[\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
}

// buildHandoff(question, answer, followup) -> single-line handoff message.
export function buildHandoff(q, a, f) {
  const Q = oneline(q), A = oneline(a), F = oneline(f);
  return F
    ? `Earlier I asked: «${Q}». ask answered: «${A}». Follow-up: «${F}».`
    : `Earlier I asked: «${Q}». ask answered: «${A}».`;
}

// claudePanes(listPanesOutput) -> [{id, title}] for panes whose title marks a
// Claude Code session (title starts with ✳). Input is `muxy list-panes` output:
// id \t title \t cwd \t active, one pane per line.
export function claudePanes(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cols) => cols.length >= 2 && cols[1].startsWith("✳"))
    .map((cols) => ({ id: cols[0], title: cols[1] }));
}

// resolveScope(mode, repoRoot, knowledgeRoot)
//   mode: "auto" | "all" | "here"; repoRoot: "" when not in a repo.
// Returns the search root, or null when --here is used outside a repo.
export function resolveScope(mode, repoRoot, knowledgeRoot) {
  if (mode === "all") return knowledgeRoot;
  if (mode === "here") return repoRoot || null;
  return repoRoot || knowledgeRoot; // auto
}

// transcriptGlob(root, knowledgeRoot, home) -> the Claude Code transcript path(s)
// to search. A specific repo -> that project's encoded-prefix glob (catches its
// subdir and worktree sessions too). The all-scope root -> the whole projects dir.
export function transcriptGlob(root, knowledgeRoot, home) {
  if (root === knowledgeRoot) return `${home}/.claude/projects`;
  const enc = String(root).replace(/[/.]/g, "-");
  return `${home}/.claude/projects/${enc}*`;
}

// toolLabel(name, input) -> short status label for a tool_use, or "" to skip.
export function toolLabel(name, input = {}) {
  switch (name) {
    case "Grep": return "grep " + (input.pattern ?? "");
    case "Glob": return "glob " + (input.pattern ?? "");
    case "Read": return "read " + String(input.file_path ?? "").split("/").pop();
    case "Bash": return "run " + String(input.command ?? "").slice(0, 48);
    default: return name ?? "";
  }
}

// statusLabelFromMessage(msg) -> label for the first tool_use in an SDK assistant
// message, or "" for anything else.
export function statusLabelFromMessage(msg) {
  if (msg?.type !== "assistant") return "";
  const blocks = msg.message?.content ?? [];
  const t = blocks.find((b) => b.type === "tool_use");
  return t ? toolLabel(t.name, t.input ?? {}) : "";
}

// statusLine(frame, elapsedSeconds, label) -> the visible status text (no CR/clear).
export function statusLine(frame, elapsed, label) {
  return `  ${frame}  ask · ${elapsed}s · ${label || "searching…"}`;
}

// bashReadOnly(command) -> true only for read-only `git` (incl. `git -C <path>`)
// read subcommands and `rg`. Security-critical: positive allowlist + metachar block.
const GIT_READ = new Set([
  "log", "show", "diff", "grep", "blame", "shortlog", "describe", "cat-file",
  "rev-parse", "rev-list", "ls-files", "ls-tree", "reflog", "whatchanged", "annotate",
]);
export function bashReadOnly(command) {
  const c = String(command ?? "").trim();
  if (!c) return false;
  if (/[;&|`$()<>]|>>?|\brm\b|\bsudo\b/.test(c)) return false; // no chaining/redirection/destructive
  if (/^rg(\s|$)/.test(c)) return true;
  const m = c.match(/^git\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)\s+)?(?:--\S+\s+)*([a-z-]+)/);
  return m ? GIT_READ.has(m[1]) : false;
}

// queryPrompt(root, question, transcripts) -> the full prompt sent to the model.
export function queryPrompt(root, question, transcripts) {
  let p = `You are a personal knowledge-search assistant. Search the code, git history, and documentation under: ${root}

Use grep/glob/read and read-only git commands (git log, git grep, git show, git diff) to locate evidence. Do not modify anything.`;
  if (transcripts) {
    p += `

ALSO search the user's Claude Code conversation transcripts (JSONL) at:
  ${transcripts}
These record past problem-solving sessions — design decisions, dead-ends, bugs hit, and the rationale behind them, which frequently never reached code or commit messages. For questions like "what did we conclude", "what issues did we run into", or "why did we do X", ripgrep these *.jsonl files for the discussion and fold that context into your answer. Make clear what was discussed versus what was actually committed.`;
  }
  p += `

Answer this question concisely and directly:

${question}

Then add a "Sources:" section listing specific file:line references, commit hashes, and — if you used them — the transcript filename with a short quote, so the reader can jump to the evidence. If the answer is not present in these sources, say so plainly.`;
  return p;
}
