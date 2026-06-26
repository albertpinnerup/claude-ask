#!/usr/bin/env bash
# Dependency-free tests for the pure logic in `ask`.
# Run: bash test/ask.test.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ASK="$HERE/../ask"

# Source ask without running main (ASK_LIB=1 guard).
ASK_LIB=1 source "$ASK"

pass=0
fail=0
assert_eq() { # desc expected actual
  if [ "$2" = "$3" ]; then
    pass=$((pass+1))
  else
    fail=$((fail+1))
    printf 'FAIL: %s\n  expected: %q\n  actual:   %q\n' "$1" "$2" "$3"
  fi
}
assert_rc() { # desc expected_rc actual_rc
  if [ "$2" = "$3" ]; then pass=$((pass+1)); else
    fail=$((fail+1)); printf 'FAIL: %s\n  expected rc %s, got %s\n' "$1" "$2" "$3"
  fi
}

# ---- build_handoff ---------------------------------------------------------
assert_eq "handoff with follow-up" \
  'Earlier I asked: «Q». ask answered: «A». Follow-up: «F».' \
  "$(build_handoff 'Q' 'A' 'F')"

assert_eq "handoff without follow-up omits Follow-up clause" \
  'Earlier I asked: «Q». ask answered: «A».' \
  "$(build_handoff 'Q' 'A' '')"

assert_eq "handoff flattens newlines to single line" \
  'Earlier I asked: «multi line q». ask answered: «line one line two».' \
  "$(build_handoff $'multi\nline q' $'line one\nline two' '')"

# ---- claude_panes ----------------------------------------------------------
SAMPLE=$'AAA\t✳ contact search mobile bug\t/Users/apa/sites/danbred-theme\ttrue
BBB\tapa@host:~/Sites/bhd\t/Users/apa/Sites/bhd\ttrue
CCC\t✳ Write commit message\t/Users/apa/Sites/plugins/raffle_search\tfalse
DDD\tnpm start\t/Users/apa/sites/danbred-theme\tfalse'

assert_eq "claude_panes keeps only ✳ rows, emits id<TAB>title" \
  $'AAA\t✳ contact search mobile bug\nCCC\t✳ Write commit message' \
  "$(printf '%s\n' "$SAMPLE" | claude_panes)"

assert_eq "claude_panes empty when no ✳ rows" \
  '' \
  "$(printf '%s\n' $'BBB\tapa@host\t/x\ttrue' | claude_panes)"

# ---- resolve_scope ---------------------------------------------------------
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/repo" "$TMP/plain"
( cd "$TMP/repo" && git init -q && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init )

REPO_REAL="$(cd "$TMP/repo" && pwd -P)"

assert_eq "auto inside a repo -> repo root" \
  "$REPO_REAL" \
  "$(cd "$TMP/repo" && KNOWLEDGE_ROOT="$TMP/sites" resolve_scope auto)"

assert_eq "auto outside a repo -> KNOWLEDGE_ROOT" \
  "$TMP/sites" \
  "$(cd "$TMP/plain" && KNOWLEDGE_ROOT="$TMP/sites" resolve_scope auto)"

assert_eq "all inside a repo -> KNOWLEDGE_ROOT (not the repo)" \
  "$TMP/sites" \
  "$(cd "$TMP/repo" && KNOWLEDGE_ROOT="$TMP/sites" resolve_scope all)"

assert_eq "here inside a repo -> repo root" \
  "$REPO_REAL" \
  "$(cd "$TMP/repo" && KNOWLEDGE_ROOT="$TMP/sites" resolve_scope here)"

( cd "$TMP/plain" && resolve_scope here >/dev/null 2>&1 )
assert_rc "here outside a repo -> non-zero exit" 1 "$?"

# ---- stream_status_label ---------------------------------------------------
bash_evt='{"type":"assistant","message":{"content":[{"type":"thinking"},{"type":"tool_use","name":"Bash","input":{"command":"git log -S globals.css --oneline","description":"x"}}]}}'
grep_evt='{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Grep","input":{"pattern":"render-block"}}]}}'
read_evt='{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/Users/apa/Sites/x/globals.css"}}]}}'
text_evt='{"type":"assistant","message":{"content":[{"type":"text","text":"hello"}]}}'
result_evt='{"type":"result","subtype":"success","result":"done","session_id":"abc"}'

assert_eq "status: Bash -> run + command (truncated)" \
  "run git log -S globals.css --oneline" \
  "$(printf '%s' "$bash_evt" | stream_status_label)"
assert_eq "status: Grep -> grep + pattern" \
  "grep render-block" \
  "$(printf '%s' "$grep_evt" | stream_status_label)"
assert_eq "status: Read -> read + basename" \
  "read globals.css" \
  "$(printf '%s' "$read_evt" | stream_status_label)"
assert_eq "status: text-only event -> empty" \
  "" \
  "$(printf '%s' "$text_evt" | stream_status_label)"
assert_eq "status: non-assistant event -> empty" \
  "" \
  "$(printf '%s' "$result_evt" | stream_status_label)"

# ---- _status_line ----------------------------------------------------------
assert_eq "status line: frame + elapsed + label" \
  '  ⠹  ask · 3s · grep render-block' \
  "$(_status_line '⠹' 3 'grep render-block')"
assert_eq "status line: empty label falls back to searching…" \
  '  ⠋  ask · 0s · searching…' \
  "$(_status_line '⠋' 0 '')"

# ---- transcript_glob -------------------------------------------------------
assert_eq "transcripts: repo root -> encoded prefix glob" \
  "$HOME/.claude/projects/-Users-apa-Sites-danbred-theme*" \
  "$(KNOWLEDGE_ROOT=/Users/apa/Sites transcript_glob /Users/apa/Sites/danbred-theme)"
assert_eq "transcripts: dots in path become dashes" \
  "$HOME/.claude/projects/-Users-apa-Sites-projects-kogp*" \
  "$(KNOWLEDGE_ROOT=/Users/apa/Sites transcript_glob /Users/apa/Sites/projects.kogp)"
assert_eq "transcripts: all-scope root -> whole projects dir" \
  "$HOME/.claude/projects" \
  "$(KNOWLEDGE_ROOT=/Users/apa/Sites transcript_glob /Users/apa/Sites)"

# ---- summary ---------------------------------------------------------------
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
