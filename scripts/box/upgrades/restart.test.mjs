import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 20_000 });

const root = mkdtempSync(join(tmpdir(), "upgrade-restart-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const bin = join(root, "bin");
mkdirSync(bin);
// A real lock on the open file `$1`: macOS has no flock command.
const lock = `perl -MFcntl=:flock -e 'open(my $f, ">&=", $ARGV[0]) or die; exit !flock($f, LOCK_EX|LOCK_NB)'`;
for (const [name, body] of Object.entries({
  flock: 'printf "flock %s\\n" "$*" >> "$CALLS"; [ "${BUSY:-0}" = 0 ] && ' + lock + ' "$2"',
  systemctl: `exec 8>"$WAITRON_DIR.upgrade.lock"
${lock} 8 && state=free || state=held
printf 'systemctl %s, lock %s\\n' "$*" "$state" >> "$CALLS"`,
  "aa-enabled": '[ "${AA_ENABLED:-1}" = 1 ]',
  apparmor_parser: 'echo apparmor >> "$CALLS"; exit "${APPARMOR_EXIT:-0}"',
  docker: `printf 'docker %s\\n' "$*" >> "$CALLS"
case "$*" in *'up -d'*) printf 'profile:%s\\n' "$WAITRON_PRINT_AGENT_APPARMOR" >> "$CALLS" ;; esac
case "$*" in
 'compose up '*) exit "\${UP_EXIT:-0}" ;;
esac`,
}))
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });

function invoke(mode, { held = false, runtime = true, files = {}, locked, ...knobs } = {}) {
  const folder = mkdtempSync(join(root, "case-"));
  const box = join(folder, "box");
  const host = join(folder, "host");
  mkdirSync(box);
  if (held) {
    mkdirSync(`${box}.upgrades/interrupted`, { recursive: true });
    writeFileSync(`${box}.upgrades/interrupted/attempt.json`, "retained");
  }
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(`${box}.upgrades/attempt`, { recursive: true });
    if (name) writeFileSync(`${box}.upgrades/attempt/${name}`, text);
  }
  if (runtime) {
    mkdirSync(join(host, "node/bin"), { recursive: true });
    mkdirSync(join(host, "box/upgrades"), { recursive: true });
    writeFileSync(
      join(host, "box/upgrades/host.mjs"),
      `import fs from 'node:fs/promises'; export async function restoreRestartPolicies(box) { await fs.writeFile(box+'/policies',box); }`,
    );
    writeFileSync(
      join(host, "node/bin/node"),
      `#!/bin/bash\nprintf 'node %s\\n' "$*" >> "$CALLS"\nif [ "$1" = --input-type=module ]; then exec '${process.execPath}' "$@"; fi\n`,
      { mode: 0o700 },
    );
  }
  const calls = join(folder, "calls");
  writeFileSync(calls, "");
  const hold = locked ? `exec 7>"$WAITRON_DIR.upgrade.lock"; ${lock} 7 || exit 99; ` : "";
  const script = resolve("deploy/box/upgrade-restart.sh");
  const result = spawnSync("bash", ["-c", `${hold}bash "$@"`, "bash", script, mode], {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      WAITRON_DIR: box,
      WAITRON_HOST_DIR: host,
      CALLS: calls,
      ...knobs,
    },
    encoding: "utf8",
    timeout: 5000,
  });
  return { ...result, calls: readFileSync(calls, "utf8"), box, host };
}

it("holds an unresolved manual attempt before starting any container", () => {
  const result = invoke("run", { held: true });
  expect(result.status).toBe(78);
  expect(result.stderr).toContain("upgrade pending");
  expect(result.calls).toContain(`cli.mjs recover ${result.box}`);
  expect(result.calls).not.toContain("docker ");
  expect(readFileSync(`${result.box}.upgrades/interrupted/attempt.json`, "utf8")).toBe("retained");
});

it("recovers before Docker using only the retained runtime", () => {
  const result = invoke("offline", { held: true });
  expect(result.status).toBe(0);
  expect(result.calls).toContain(`cli.mjs offline-recovery ${result.box}`);
  expect(result.calls).not.toContain("docker ");
});

it("refuses missing retained runtime or a busy host before Docker", () => {
  for (const [knobs, code, reason] of [
    [{ held: true, runtime: false }, 78, "retained runtime"],
    [{ runtime: false }, 78, "retained runtime"],
    [{ BUSY: "1" }, 75, "another host operation"],
  ]) {
    const result = invoke("run", knobs);
    expect(result.status).toBe(code);
    expect(result.stderr).toContain(reason);
    expect(result.calls).not.toContain("docker ");
  }
});

it("opens under the lock and returns without a persistent monitor or stopping other services", () => {
  const result = invoke("run");
  expect(result.status).toBe(0);
  expect(result.calls).toContain("docker compose up -d --pull never\n");
  expect(result.calls).toContain("profile:waitron-print-agent\n");
  expect(result.calls).not.toContain("restart.mjs");
  expect(result.calls).not.toContain("docker wait");
  expect(result.calls).not.toContain("--profile staff-tunnel");
  expect(result.calls).not.toContain(" stop ");
  expect(existsSync(join(result.box, "policies"))).toBe(true);
  expect(readFileSync(join(result.box, "policies"), "utf8")).toBe(result.box);
});

it("uses Docker's default profile if the custom profile cannot load", () => {
  const result = invoke("run", { APPARMOR_EXIT: "7" });
  expect(result.status).toBe(0);
  expect(result.calls).toContain("docker compose up -d --pull never\n");
  expect(result.calls).toContain("profile:docker-default\n");
});

it("starts with Docker's default profile when AppArmor is disabled on the host", () => {
  const result = invoke("run", { AA_ENABLED: "0" });
  expect(result.status).toBe(0);
  expect(result.calls).toContain("docker compose up -d --pull never\n");
  expect(result.calls).not.toContain("apparmor\n");
});

const cutOff = { "attempt.json": '{"mode":"automatic","phase":"copying"}\n' };

it("an interrupted attempt restarts Waitron after releasing the lock", () => {
  const result = invoke("interrupted", { files: cutOff });
  expect(result.status, result.stderr).toBe(0);
  expect(result.calls).toBe("flock -n 9\nsystemctl restart waitron-app.service, lock free\n");
});

const early = "an attempt cut before Waitron closed restarts nothing";
it.each([
  [`${early} (no attempt)`, {}],
  [`${early} (an empty folder)`, { "": "" }],
  [`${early} (an unfinished record)`, { "attempt.json.tmp": cutOff["attempt.json"] }],
  ["an upgrade by hand that waits is left alone", { "attempt.json": '{"mode":"manual"}\n' }],
  ["a busy lock restarts nothing and leaves with 0", cutOff, true],
])("%s", (_name, files, locked = false) => {
  const result = invoke("interrupted", { files, locked });
  expect(result.status, result.stderr).toBe(0);
  expect(result.calls).toBe("flock -n 9\n");
});
