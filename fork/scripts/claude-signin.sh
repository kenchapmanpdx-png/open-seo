#!/usr/bin/env bash
# Is Claude Code on this PC signed in? (B33 WO-004)
# Asks it for one word: a stored login can have ended, only a request shows it.
# On 2026-12-30 the build tried three times in a minute and stopped without a word.
# Exit 0 = signed in · 1 = not signed in (run: claude auth login) · 2 = could not tell.
set -u
out=$(timeout "${SIGNIN_TIMEOUT:-120}" claude -p "Reply with the word OK." \
  --model "${SIGNIN_MODEL:-haiku}" </dev/null 2>&1)
rc=$?
[ "$rc" -eq 0 ] && exit 0
# Only on a failed request: a working login that ends soon prints a hint with the same command.
if grep -qiE 'failed to authenticate|not logged in|invalid api key|please run /login|authentication_error' <<<"$out"; then
  exit 1
fi
exit 2
