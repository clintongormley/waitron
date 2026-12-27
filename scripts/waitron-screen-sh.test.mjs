import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let home;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "waitron-screen-"));
  writeFileSync(join(home, "events"), "");
  function stub(name, script) {
    writeFileSync(join(home, name), '#!/bin/sh\necho "$0 $*" >> "$HOME/events"\n' + script, {
      mode: 0o755,
    });
  }
  stub(
    "curl",
    `case "$*" in
    *http://127.0.0.1/ca.crt) [ "$FAIL" != fetch ] || exit 22; echo "$CERT" ;;
    *https://waitron.local/) [ "$FAIL" != verify ] || exit 60 ;;
    *) exit 99 ;;
  esac`,
  );
  stub(
    "certutil",
    `case "$1" in
    -N) touch "$HOME/.pki/nssdb/cert9.db" ;;
    -L) test -f "$HOME/trusted" ;;
    -D) unlink "$HOME/trusted" ;;
    -A) [ "$FAIL" != import ] || exit 1; cat > "$HOME/trusted" ;;
    *) exit 99 ;;
  esac`,
  );
  stub("labwc", 'case "$1" in -s) sh -c "$2" ;; --exit) exit 0 ;; *) exit 99 ;; esac');
  stub("chromium", 'cat "$HOME/trusted"; [ "$FAIL" != crash ]');
});
afterEach(() => rmSync(home, { recursive: true }));

function launch(fail = "", certificate = "current") {
  const result = spawnSync("sh", ["deploy/box/waitron-screen.sh"], {
    env: { HOME: home, PATH: home + ":/usr/bin:/bin", FAIL: fail, CERT: certificate },
    encoding: "utf8",
    timeout: 5000,
  });
  return { ...result, events: readFileSync(join(home, "events"), "utf8") };
}

it("starts the sandboxed kiosk only after verifying the local server with the downloaded CA", () => {
  const result = launch();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.trim()).toBe("current");
  const calls = result.events.trim().split("\n");
  expect(calls[0]).toContain("http://127.0.0.1/ca.crt");
  expect(calls[1]).toContain("--resolve waitron.local:443:127.0.0.1");
  expect(calls[1]).toContain("--cacert ");
  expect(calls[1]).toContain("https://waitron.local/");
  expect(calls.at(-2)).toContain("chromium --ozone-platform=wayland --kiosk");
  expect(calls.at(-2)).toContain("--hide-crash-restore-bubble");
  expect(calls.at(-2)).toContain(
    "--host-resolver-rules=MAP waitron.local 127.0.0.1 https://waitron.local/",
  );
  expect(result.events).not.toMatch(/--no-sandbox|--ignore-certificate-errors|--insecure/);
});

it.each(["fetch", "verify", "import"])("leaves the display alone on %s failure", (failure) => {
  const result = launch(failure);
  expect(result.status).toBe({ fetch: 22, verify: 60, import: 1 }[failure]);
  expect(result.events).not.toMatch(/\/(cage|labwc|chromium) /);
});

it.each(["", "crash"])("ends the desktop when the browser exits (%s)", (failure) => {
  expect(launch(failure).events).toMatch(/chromium .*\n.*labwc --exit\n$/);
});

it("removes the old authority before trusting the replacement on restart", () => {
  expect(launch().status).toBe(0);
  const next = launch("", "replacement");
  expect(next.status, next.stderr).toBe(0);
  expect(next.stdout.trim()).toBe("replacement");
  expect(next.events).toMatch(/certutil -D .*\n.*certutil -A /);
});

it("restarts the unprivileged screen on a normal close as well as a crash", () => {
  const unit = readFileSync("deploy/box/waitron-screen.service", "utf8").split("\n");
  expect(unit).toEqual(
    expect.arrayContaining([
      "User=waitron-screen",
      "ExecStart=/usr/local/lib/waitron/waitron-screen.sh",
      "Restart=always",
      "RestartSec=3s",
      "StartLimitIntervalSec=0",
      "InaccessiblePaths=-/run/docker.sock -/run/waitron-box",
    ]),
  );
});

it("disables personal browser features and developer tools on the shared display", () => {
  const policy = JSON.parse(readFileSync("deploy/box/waitron-screen.json", "utf8"));
  expect(policy).toMatchObject({
    PasswordManagerEnabled: false,
    AutofillAddressEnabled: false,
    AutofillCreditCardEnabled: false,
    BrowserSignin: 0,
    SyncDisabled: true,
    DeveloperToolsAvailability: 2,
    URLBlocklist: ["*"],
  });
});

it("blocks browser printing, downloads and file pickers on the box", () => {
  const policy = JSON.parse(readFileSync("deploy/box/waitron-screen.json", "utf8"));
  expect(policy).toMatchObject({
    PrintingEnabled: false,
    DownloadRestrictions: 3,
    AllowFileSelectionDialogs: false,
  });
});
