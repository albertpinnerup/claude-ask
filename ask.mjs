#!/usr/bin/env node
// ask — personal knowledge search (Claude Agent SDK; rides your Claude subscription).
// Searches code + git history + repo docs + Claude Code transcripts, read-only,
// with a live status bar. Continue here (--chat) or hand off to a running Claude
// pane (--send).

import { query } from "@anthropic-ai/claude-agent-sdk";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  FRAMES, buildHandoff, claudePanes, resolveScope, transcriptGlob,
  statusLabelFromMessage, statusLine, bashReadOnly, queryPrompt, renderMarkdown,
} from "./lib.mjs";

const HOME = homedir();
const KNOWLEDGE_ROOT = process.env.KNOWLEDGE_ROOT || join(HOME, "Sites");
const ASK_MODEL = process.env.ASK_MODEL || "sonnet";
const STATE_DIR = join(process.env.XDG_CACHE_HOME || join(HOME, ".cache"), "ask");
const STATE_FILE = join(STATE_DIR, "last.json");
const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);

const repoRoot = () => {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"],
      { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch { return ""; }
};

// Read-only guard: allow Read/Grep/Glob and read-only git/rg Bash; deny the rest.
async function canUseTool(name, input) {
  if (READ_TOOLS.has(name)) return { behavior: "allow", updatedInput: input };
  if (name === "Bash" && bashReadOnly(input.command)) return { behavior: "allow", updatedInput: input };
  return { behavior: "deny", message: "ask is read-only: only Read/Grep/Glob and read-only git/rg are permitted." };
}

function loadState() {
  try { return JSON.parse(readFileSync(STATE_FILE, "utf8")); } catch { return null; }
}
function saveState(s) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

async function runQuery(root, question, transcripts) {
  const prompt = queryPrompt(root, question, transcripts);
  const opts = {
    model: ASK_MODEL,
    cwd: root,
    permissionMode: "default",
    canUseTool,
    allowedTools: ["Read", "Grep", "Glob", "Bash"],
    disallowedTools: ["Write", "Edit", "NotebookEdit", "WebFetch", "WebSearch", "TodoWrite", "Task"],
    ...(transcripts ? { additionalDirectories: [join(HOME, ".claude", "projects")] } : {}),
  };

  const show = process.stderr.isTTY;
  const start = Date.now();
  let fi = 0, label = "", sessionId = "", answer = "";

  // Animate the status line on a timer, decoupled from the (bursty) message
  // stream, so the spinner stays smooth during multi-second tool runs.
  let ticker;
  if (show) {
    ticker = setInterval(() => {
      fi = (fi + 1) % FRAMES.length;
      const el = Math.floor((Date.now() - start) / 1000);
      const spin = `\x1b[36m${FRAMES[fi]}\x1b[0m`;
      process.stderr.write("\r\x1b[2K" + statusLine(spin, el, label));
    }, 80);
  }
  try {
    for await (const msg of query({ prompt, options: opts })) {
      if (msg.type === "system" && msg.subtype === "init") sessionId = msg.session_id;
      if (msg.type === "assistant") {
        for (const b of msg.message.content) if (b.type === "text" && b.text.trim()) answer = b.text;
        const lbl = statusLabelFromMessage(msg);
        if (lbl) label = lbl;
      }
      if (msg.type === "result" && typeof msg.result === "string" && msg.result.trim()) answer = msg.result;
    }
  } finally {
    if (show) { clearInterval(ticker); process.stderr.write("\r\x1b[2K"); }
  }

  if (!answer) { console.error("ask: no answer (query failed or returned nothing)"); process.exitCode = 1; return; }
  if (process.stdout.isTTY) {
    const width = process.stdout.columns || 80;
    process.stdout.write("\n" + renderMarkdown(answer, { width, color: !process.env.NO_COLOR }));
  } else {
    process.stdout.write(answer + "\n"); // raw markdown when piped
  }
  saveState({ question, answer, session_id: sessionId, root, model: ASK_MODEL });
}

function doChat() {
  const s = loadState();
  if (!s?.session_id) { console.error("ask: nothing to continue — run a query first"); process.exitCode = 1; return; }
  const r = spawnSync("claude", ["--resume", s.session_id], { stdio: "inherit", cwd: s.root || process.cwd() });
  process.exitCode = r.status ?? 0;
}

function listClaudePanes() {
  try {
    const out = execFileSync("muxy", ["list-panes"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
    return claudePanes(out);
  } catch { return []; }
}

async function pickPane(panes) {
  panes.forEach((p, i) => process.stderr.write(`  [${i + 1}] ${p.title}\n`));
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const n = await rl.question("Pane > ");
  rl.close();
  const i = Number(n) - 1;
  return Number.isInteger(i) && panes[i] ? panes[i].id : null;
}

async function doSend(followup, explicitPane) {
  const s = loadState();
  if (!s) { console.error("ask: nothing to send — run a query first"); process.exitCode = 1; return; }
  const msg = buildHandoff(s.question, s.answer, followup);

  let id = explicitPane;
  if (!id) {
    const panes = listClaudePanes();
    if (panes.length === 0) {
      try { execFileSync("pbcopy", { input: msg }); console.error("ask: no running Claude pane found — handoff copied to clipboard."); }
      catch { console.error("ask: no running Claude pane found."); }
      return;
    }
    id = panes.length === 1 ? panes[0].id : await pickPane(panes);
    if (!id) { console.error("ask: no pane chosen"); process.exitCode = 1; return; }
  }
  execFileSync("muxy", ["send", "--pane", id, msg]);
  execFileSync("muxy", ["send-keys", "--pane", id, "Enter"]);
  console.error(`ask: handed off to pane ${id}`);
}

async function postMenu() {
  const panes = listClaudePanes();
  const label = panes.length ? "[2] send to running Claude" : "[2] send (clipboard)";
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const choice = await rl.question(`\n[1] continue here   ${label}   [3] done > `);
  if (choice.trim() === "1") { rl.close(); doChat(); return; }
  if (choice.trim() === "2") { const f = await rl.question("Follow-up (optional): "); rl.close(); await doSend(f, ""); return; }
  rl.close();
}

function usage() {
  process.stdout.write(`ask — personal knowledge search (Claude Agent SDK, your subscription)

USAGE
  ask [scope] "your question"   Search code + git history + docs + transcripts
  ask --chat                    Continue the last answer here (resumes the session)
  ask --send [follow-up]        Hand the last answer to a running Claude pane (muxy)

Searches code, git history, repo docs, AND your Claude Code conversation
transcripts. Read-only (Read/Grep/Glob + read-only git/rg only). A live status
line shows what it's searching.

SCOPE
  (default)   in a repo -> that repo; otherwise all of $KNOWLEDGE_ROOT
  -a, --all   force all of $KNOWLEDGE_ROOT
  --here      force the current repo

OPTIONS
  --code-only skip conversation transcripts (code + git + docs only)
  --pane <id> target a specific muxy pane for --send
  -h, --help  this help

ENV
  KNOWLEDGE_ROOT  default search root (default: ~/Sites)
  ASK_MODEL       model alias for queries (default: sonnet; e.g. opus)
`);
}

async function main(argv) {
  let mode = "auto", action = "query", codeOnly = false, pane = "";
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-a" || a === "--all") mode = "all";
    else if (a === "--here") mode = "here";
    else if (a === "--code-only") codeOnly = true;
    else if (a === "--chat" || a === "-i") action = "chat";
    else if (a === "--send") action = "send";
    else if (a === "--pane") pane = argv[++i] ?? "";
    else if (a === "-h" || a === "--help") { usage(); return; }
    else if (a === "--") { pos.push(...argv.slice(i + 1)); break; }
    else if (a.startsWith("-")) { console.error(`ask: unknown option: ${a}`); usage(); process.exitCode = 2; return; }
    else pos.push(a);
  }

  if (action === "chat") return doChat();
  if (action === "send") return doSend(pos.join(" "), pane);

  const question = pos.join(" ").trim();
  if (!question) { usage(); process.exitCode = 2; return; }
  const root = resolveScope(mode, repoRoot(), KNOWLEDGE_ROOT);
  if (!root) { console.error("ask: --here used outside a git repo"); process.exitCode = 1; return; }
  const transcripts = codeOnly ? "" : transcriptGlob(root, KNOWLEDGE_ROOT, HOME);
  await runQuery(root, question, transcripts);
  if (process.stdin.isTTY && process.stdout.isTTY && process.exitCode !== 1) await postMenu();
}

main(process.argv.slice(2)).catch((e) => { console.error("ask:", e?.message || e); process.exitCode = 1; });
