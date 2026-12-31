// Sign-in check before and during an unattended build (B33 WO-004).
// Run: node --test fork/scripts/ops/claude-signin.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scripts = join(dirname(fileURLToPath(import.meta.url)), "..");
// The two lines `claude -p` printed on Ken's PC on 2026-12-30.
const HINT =
  "Warning: this sign-in may have ended between 2026-12-10 and 2026-12-13. If requests are refused, run claude auth login.";
const REFUSED =
  "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again";

/** A repo with the real scripts and a fake `claude` that prints and exits as told. */
function repo(claude) {
  const dir = mkdtempSync(join(tmpdir(), "signin-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "fork/scripts"), { recursive: true });
  mkdirSync(join(dir, "fork/runs"));
  const put = (path, text) => {
    writeFileSync(join(dir, path), text);
    chmodSync(join(dir, path), 0o755);
  };
  put("bin/claude", `#!/usr/bin/env bash\necho run >>"$CALLS"\n${claude}\n`);
  put("fork/scripts/preflight.sh", "exit 0\n");
  put("fork/scripts/run-local.sh", 'echo "$*" >>"$TOLD"\n');
  put("fork/STATE.md", "status: not-started\ncurrent_batch: B33\n");
  for (const f of ["autopilot.sh", "claude-signin.sh"])
    copyFileSync(join(scripts, f), join(dir, "fork/scripts", f));
  const env = {
    ...process.env,
    PATH: `${join(dir, "bin")}:${process.env.PATH}`,
    CALLS: join(dir, "calls"),
    TOLD: join(dir, "told"),
  };
  const sh = (cmd) =>
    spawnSync("bash", ["-c", cmd], { cwd: dir, env, encoding: "utf8" });
  sh(
    "git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -qm t",
  );
  const read = (f) => {
    try {
      return readFileSync(join(dir, f), "utf8");
    } catch {
      return "";
    }
  };
  return { sh, read, done: () => rmSync(dir, { recursive: true }) };
}

test("tells a refused sign-in from a working one that ends soon", () => {
  for (const [claude, code] of [
    [`echo "${HINT}"; echo OK`, 0],
    [`echo "${HINT}"; echo '${REFUSED}'; exit 1`, 1],
    ["echo 'API Error: Connection error.'; exit 1", 2],
  ]) {
    const r = repo(claude);
    assert.equal(r.sh("bash fork/scripts/claude-signin.sh").status, code);
    r.done();
  }
});

test("the build stops after one refused run and tells Ken what to do", () => {
  const r = repo(`echo '${REFUSED}'; exit 1`);
  const out = r.sh("bash fork/scripts/autopilot.sh");
  assert.equal(out.status, 6);
  assert.match(out.stdout, /not signed in.*claude auth login/);
  assert.equal(r.read("calls"), "run\n");
  assert.match(r.read("told"), /^ops notify Claude is not signed in/);
  r.done();
});

test("an old sign-in message in the log does not stop a new build", () => {
  // Signed in again: this run works, commits, and finishes the build.
  const r = repo(
    "sed -i 's/not-started/done/' fork/STATE.md; git -c user.name=t -c user.email=t@t commit -qam x; exit 1",
  );
  r.sh(`echo '${REFUSED}' >fork/runs/autopilot.log`);
  const out = r.sh(
    "sed -i 's/sleep 20/sleep 0/' fork/scripts/autopilot.sh; bash fork/scripts/autopilot.sh",
  );
  assert.equal(out.status, 0, out.stdout);
  r.done();
});
