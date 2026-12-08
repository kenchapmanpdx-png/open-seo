#!/usr/bin/env bash
# Weekly ops summary without a session (WO-B31-007, MAINTENANCE M5). No LLM.
# Writes $OPS_EXCHANGE_DIR/ops-weekly-<date>.md (default /mnt/c/Users/$USER/seo-app-exchange/from-code/):
# `ops status`, 7-day watchdog level changes and restart counts, self-test,
# backup age, disk and database size; appends one M5 row to the MAINTENANCE loop log.
# Run by openseo-weekly.timer (Sunday 08:00, after the 05:10 self-test).
# Prints no secrets: `ops status` output is already redacted.
set -uo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 1

OPS_DIR=fork/runs/_ops
# Ken's exchange folder lives on the Windows side; $HOME is the fallback.
EXCHANGE=/mnt/c/Users/$USER/seo-app-exchange
[ -d "$EXCHANGE" ] || EXCHANGE=$HOME/seo-app-exchange
OUT_DIR="${OPS_EXCHANGE_DIR:-$EXCHANGE/from-code}"
DATE=$(date +%F)
OUT="$OUT_DIR/ops-weekly-$DATE.md"
SINCE=$(date -u -d '7 days ago' +%FT%TZ)
mkdir -p "$OUT_DIR"

status=$(bash fork/scripts/run-local.sh ops status 2>&1)
value() {
  local v
  v=$(printf '%s\n' "$status" | sed -nE "s/(^|.* )$1=([^ ]*).*/\2/p" | head -n 1)
  printf '%s' "${v:-?}"
}

# Watchdog passes of the last 7 days (ISO timestamps sort as text).
week=$(awk -v s="$SINCE" '$1 >= s' "$OPS_DIR/watchdog.log" 2>/dev/null)
changes=$(printf '%s\n' "$week" | awk '/ pass level=/ {
  match($0, /level=[a-z]+/); lvl = substr($0, RSTART + 6, RLENGTH - 6)
  if (lvl != prev) { note = $0; sub(/.* note=/, "", note); print "- " $1 " → " lvl " (" note ")"; prev = lvl }
}')
app_restarts=$(printf '%s\n' "$week" | grep -c 'restart-app' || true)
sidecar_restarts=$(printf '%s\n' "$week" | grep -cE 'sidecar-heal|restart-sidecar' || true)
passes=$(printf '%s\n' "$week" | grep -c ' pass level=' || true)

selftest="none"
if [ -f "$OPS_DIR/selftest.json" ]; then
  selftest=$(node -e 'const s=require(process.argv[1]);console.log(`ok=${s.ok} at=${s.at} badgeo=${s.badgeo?.missing ?? "?"}/${s.badgeo?.unexpected ?? "?"} grade=${s.e2e?.grade ?? "?"}`)' "$PWD/$OPS_DIR/selftest.json" 2>/dev/null || echo unreadable)
fi

{
  echo "# OpenSEO weekly ops summary · $DATE"
  echo
  echo "- Watchdog: $passes passes since $SINCE; level now $(value watchdog_level)"
  echo "- Restarts (7 days): app $app_restarts, sidecar $sidecar_restarts"
  echo "- Self-test: $selftest"
  echo "- Backup age: $(value backup_age_h) h; backup unit $(value backup_unit)"
  echo "- Disk free: $(value disk_free_gb) GB; database $(value db_size_mb) MB of $(value limit_mb) MB"
  echo
  echo "## Watchdog level changes (7 days)"
  echo
  if [ -n "$changes" ]; then printf '%s\n' "$changes"; else echo "- none"; fi
  echo
  echo "## ops status"
  echo
  echo '```'
  printf '%s\n' "$status"
  echo '```'
} >"$OUT"

row="| $DATE | M5   | script    | weekly summary (no session): level $(value watchdog_level), restarts app $app_restarts / sidecar $sidecar_restarts, self-test ${selftest%% *}, backup $(value backup_age_h) h, db $(value db_size_mb) MB → \`$OUT_DIR/ops-weekly-$DATE.md\` |"
printf '%s\n' "$row" >>fork/MAINTENANCE.md
echo "weekly: wrote $OUT"
