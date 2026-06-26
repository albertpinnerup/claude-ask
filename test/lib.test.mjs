import { test } from "node:test";
import assert from "node:assert/strict";
import {
  oneline, buildHandoff, claudePanes, resolveScope, transcriptGlob,
  toolLabel, statusLabelFromMessage, statusLine, bashReadOnly, queryPrompt,
} from "../lib.mjs";

test("buildHandoff with follow-up", () => {
  assert.equal(buildHandoff("Q", "A", "F"),
    "Earlier I asked: «Q». ask answered: «A». Follow-up: «F».");
});
test("buildHandoff without follow-up omits the clause", () => {
  assert.equal(buildHandoff("Q", "A", ""),
    "Earlier I asked: «Q». ask answered: «A».");
});
test("buildHandoff flattens newlines", () => {
  assert.equal(buildHandoff("multi\nline q", "line one\nline two", ""),
    "Earlier I asked: «multi line q». ask answered: «line one line two».");
});

test("claudePanes keeps only ✳ panes, emits id+title", () => {
  const sample = [
    "AAA\t✳ contact search mobile bug\t/x\ttrue",
    "BBB\tapa@host:~/Sites/bhd\t/x\ttrue",
    "CCC\t✳ Write commit message\t/y\tfalse",
    "DDD\tnpm start\t/y\tfalse",
  ].join("\n");
  assert.deepEqual(claudePanes(sample), [
    { id: "AAA", title: "✳ contact search mobile bug" },
    { id: "CCC", title: "✳ Write commit message" },
  ]);
});
test("claudePanes empty when none match", () => {
  assert.deepEqual(claudePanes("BBB\tapa@host\t/x\ttrue"), []);
});

test("resolveScope auto inside a repo -> repo", () => {
  assert.equal(resolveScope("auto", "/repo", "/sites"), "/repo");
});
test("resolveScope auto outside a repo -> knowledge root", () => {
  assert.equal(resolveScope("auto", "", "/sites"), "/sites");
});
test("resolveScope all inside a repo -> knowledge root", () => {
  assert.equal(resolveScope("all", "/repo", "/sites"), "/sites");
});
test("resolveScope here outside a repo -> null", () => {
  assert.equal(resolveScope("here", "", "/sites"), null);
});

test("transcriptGlob repo -> encoded prefix glob", () => {
  assert.equal(transcriptGlob("/Users/apa/Sites/danbred-theme", "/Users/apa/Sites", "/Users/apa"),
    "/Users/apa/.claude/projects/-Users-apa-Sites-danbred-theme*");
});
test("transcriptGlob dots become dashes", () => {
  assert.equal(transcriptGlob("/Users/apa/Sites/projects.kogp", "/Users/apa/Sites", "/Users/apa"),
    "/Users/apa/.claude/projects/-Users-apa-Sites-projects-kogp*");
});
test("transcriptGlob all-scope -> whole projects dir", () => {
  assert.equal(transcriptGlob("/Users/apa/Sites", "/Users/apa/Sites", "/Users/apa"),
    "/Users/apa/.claude/projects");
});

test("toolLabel maps tools to short labels", () => {
  assert.equal(toolLabel("Grep", { pattern: "render-block" }), "grep render-block");
  assert.equal(toolLabel("Read", { file_path: "/a/b/globals.css" }), "read globals.css");
  assert.equal(toolLabel("Bash", { command: "git log -S globals.css --oneline" }), "run git log -S globals.css --oneline");
});
test("statusLabelFromMessage extracts the first tool_use", () => {
  const msg = { type: "assistant", message: { content: [
    { type: "thinking" }, { type: "tool_use", name: "Grep", input: { pattern: "x" } },
  ] } };
  assert.equal(statusLabelFromMessage(msg), "grep x");
});
test("statusLabelFromMessage empty for non-tool messages", () => {
  assert.equal(statusLabelFromMessage({ type: "result" }), "");
  assert.equal(statusLabelFromMessage({ type: "assistant", message: { content: [{ type: "text", text: "hi" }] } }), "");
});
test("statusLine format", () => {
  assert.equal(statusLine("⠹", 3, "grep x"), "  ⠹  ask · 3s · grep x");
  assert.equal(statusLine("⠋", 0, ""), "  ⠋  ask · 0s · searching…");
});

test("bashReadOnly allows read-only git and rg", () => {
  for (const c of [
    "git log -S globals.css --oneline",
    "git log --grep=hydration",
    "git -C /Users/apa/Sites/bhd log --oneline",
    "git show 56ca337",
    "git diff HEAD~1",
    "git grep -n island",
    "rg -n 'render-block' src",
    "rg --json pattern",
  ]) assert.equal(bashReadOnly(c), true, c);
});
test("bashReadOnly denies writes, chaining, and non-allowlisted programs", () => {
  for (const c of [
    "find . -name '*.css'",
    "cat /etc/passwd",
    "rm -rf /",
    "git push origin main",
    "git commit -m x",
    "git checkout -b foo",
    "git log; rm x",
    "rg x && curl evil",
    "git log > /tmp/out",
    "sudo git log",
    "git config user.name hacker",
    "",
  ]) assert.equal(bashReadOnly(c), false, c);
});

test("queryPrompt includes root, question, and transcript guidance when given", () => {
  const p = queryPrompt("/repo", "why X?", "/h/.claude/projects/-repo*");
  assert.match(p, /under: \/repo/);
  assert.match(p, /why X\?/);
  assert.match(p, /transcripts/);
  assert.match(p, /Sources:/);
});
test("queryPrompt omits transcript guidance when none", () => {
  const p = queryPrompt("/repo", "why X?", "");
  assert.doesNotMatch(p, /conversation transcripts/);
});
