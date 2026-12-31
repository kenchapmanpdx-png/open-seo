#!/usr/bin/env bash
# Start or resume the unattended build. Safe to run again at any time.
#   cd ~/open-seo && git pull --ff-only && bash fork/scripts/start-build.sh
# Steps: production sidecar through fork/scripts/ops/sidecar-up.sh --build (Docker, token in
#        .env.local, rebuild, health, contracts version, token check) -> BadGEO test sidecar on
#        4778 -> app restart -> clear a "restart sidecar" needs-ken in fork/STATE.md -> autopilot.
# Never prints the token and never exports it to the build. `--check` = do everything except
# launch the autopilot.
set -u
cd "$(git rev-parse --show-toplevel)" || exit 1

say() { printf 'START-BUILD: %s\n' "$*"; }
die() { say "STOPPED. $*"; exit 1; }

LAUNCH=1
[ "${1:-}" = "--check" ] && LAUNCH=0
WAIT_DOCKER="${WAIT_DOCKER:-180}"   # seconds
WAIT_HEALTH="${WAIT_HEALTH:-120}"   # seconds
ENV_FILE=.env.local
TMP_ENV=.env.sidecar                # gitignored (.env.*); deleted right after use
COMPOSE=fork/sidecar/compose.yaml
COMPOSE_BADGEO=fork/sidecar/compose.badgeo.yaml   # test-only sidecar on 4778 (WO-B12-004)
BASE="${SIDECAR_URL:-http://127.0.0.1:4777}"

# A token exported in the calling shell would win over .env.local, both for Compose and for
# every CLI run the build makes. The build must only ever see the .env.local value.
unset HANDBOOK_SIDECAR_TOKEN HANDBOOK_SIDECAR_ALLOW_PRIVATE
# When Docker Desktop's Ubuntu integration is off, `docker` is the Windows CLI, which only
# receives the variables named in WSLENV. Naming these two lets the build's own
# `HANDBOOK_SIDECAR_TOKEN=... docker compose ...` commands work there. No effect on the Linux CLI.
export WSLENV="HANDBOOK_SIDECAR_TOKEN:HANDBOOK_SIDECAR_ALLOW_PRIVATE${WSLENV:+:$WSLENV}"

trap 'rm -f "$TMP_ENV"' EXIT

[ -f "$ENV_FILE" ] || die "$ENV_FILE not found in $(pwd)."
[ -f "$COMPOSE" ] || die "$COMPOSE not found."

# 0. Claude sign-in (B33 WO-004): the app is updated either way, the build needs it.
build_open() { ! grep -m1 '^status:' fork/STATE.md | grep -qE '^status:[[:space:]]*(done|needs-ken)'; }
signed_in=0
if [ "$LAUNCH" -eq 1 ] && build_open; then
  say "checking the Claude sign-in"
  bash fork/scripts/claude-signin.sh
  signed_in=$?
  [ "$signed_in" -eq 1 ] &&
    say "Claude is NOT signed in on this PC. The app is updated now; the build waits. In another window run: claude auth login"
fi

# 1-5. Production sidecar (4777): Docker, token, build, health + contracts, token check.
# One start path for the build, `ops sidecar start` and the watchdog (WO-B31-006 a).
say "building and starting the sidecar"
WAIT_DOCKER="$WAIT_DOCKER" WAIT_HEALTH="$WAIT_HEALTH" SIDECAR_URL="$BASE" \
  bash fork/scripts/ops/sidecar-up.sh --build || die "The sidecar did not start. The reason is on the line above."
hash -r
case "$(command -v docker)" in
  /mnt/*) say "docker = Windows CLI (Ubuntu integration is off in Docker Desktop; that is fine)" ;;
  *) say "docker = $(command -v docker)" ;;
esac

# BadGEO test sidecar (4778), same image and .env.local token.
(umask 077 && grep -m1 '^HANDBOOK_SIDECAR_TOKEN=' "$ENV_FILE" | tr -d '\r' >"$TMP_ENV")
docker compose --env-file "$TMP_ENV" -f "$COMPOSE" -f "$COMPOSE_BADGEO" up -d sidecar-badgeo >/dev/null 2>&1 ||
  say "warning: BadGEO test sidecar (4778) did not start; BadGEO --sidecar runs will fail"
rm -f "$TMP_ENV"
# The BadGEO test sidecar only warns: real audits do not need it.
waited=0
until curl -s --max-time 5 http://127.0.0.1:4778/health | grep -q '"ok":true'; do
  waited=$((waited + 3))
  if [ "$waited" -ge 30 ]; then say "warning: BadGEO test sidecar (4778) not healthy; BadGEO --sidecar runs will fail"; break; fi
  sleep 3
done
docker rm -f hb-sidecar-badgeo >/dev/null 2>&1 || true   # ad-hoc container from B9/B10

# 6. The app reads the token when it starts: restart it so it always holds the .env.local value
if systemctl --user restart openseo-app.service 2>/dev/null; then
  say "app restarted (http://localhost:3001)"
else
  say "note: could not restart openseo-app.service; in-app audits may not reach the sidecar until the app is restarted"
fi

# 7. Build state
status=$(grep -m1 '^status:' fork/STATE.md | sed -E 's/^status:[[:space:]]*//; s/[[:space:]].*//')
case "$status" in
  done)
    say "the build is complete (fork/STATE.md)."
    exit 0
    ;;
  needs-ken)
    if grep -m1 '^needs_ken:' fork/STATE.md | grep -qi 'restart sidecar'; then
      sed -i -E '0,/^status:[[:space:]]*needs-ken/s//status: in-progress/' fork/STATE.md
      sed -i -E "0,/^needs_ken:.*/s//needs_ken: (none; sidecar restarted by start-build.sh $(date +%F))/" fork/STATE.md
      git add fork/STATE.md && git commit -q -m "ken: sidecar restarted (start-build.sh); resume build" ||
        die "Could not record the sidecar restart in fork/STATE.md."
      say "sidecar restart recorded; the build resumes"
    else
      say "the build is waiting on you:"
      grep -m1 '^needs_ken:' fork/STATE.md
      exit 2
    fi
    ;;
esac

[ "$LAUNCH" -eq 1 ] || { say "all checks passed (--check: autopilot not started)"; exit 0; }

# 8. Autopilot
if [ "$signed_in" -eq 1 ]; then
  bash fork/scripts/claude-signin.sh
  [ $? -eq 1 ] && die "The app is updated and running, but the build did not start: Claude is not signed in on this PC. Run: claude auth login   then this script again."
fi
say "starting the build. Watch: tail -f fork/runs/autopilot.log   Stop: Ctrl+C"
bash fork/scripts/autopilot.sh
rc=$?
case "$rc" in
  0) say "build complete." ;;
  2) say "the build stopped for you: see needs_ken in fork/STATE.md. If it says 'restart sidecar', run this script again." ;;
  3) say "three runs made no progress: see fork/runs/autopilot.log." ;;
  4) say "usage limit reached: run this script again after the reset." ;;
  5) say "run cap reached: run this script again to continue." ;;
  6) say "STOPPED. Claude is not signed in on this PC. Run: claude auth login   then this script again." ;;
  *) say "autopilot exited with code $rc: see fork/runs/autopilot.log." ;;
esac
exit "$rc"
