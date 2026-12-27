import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 90_000 });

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
    *https://waitron.local/public/availability)
      case "$FAIL" in
        offline) exit 60 ;;
        setup) echo '{"available":false}' ;;
        malformed) echo '{}' ;;
        redirect) echo '{"available":true}'; echo 302; exit 0 ;;
        *) echo '{"available":true}' ;;
      esac
      echo 200 ;;
    *http://127.0.0.1/ca.crt)
      if [ -f "$HOME/poll" ]; then
        case "$(cat "$HOME/poll")" in
          1) echo "$CERT" ;;
          2) exit 22 ;;
          3) echo malformed ;;
          4) echo mismatch ;;
          5) echo replacement ;;
        esac
        exit
      fi
      [ "$FAIL" != fetch ] || exit 22; echo "$CERT" ;;
    *https://waitron.local/box-screen)
      if [ -f "$HOME/poll" ]; then
        for opt do
          if [ "$opt" = --cacert ]; then
            case "$(cat "$2")" in
              malformed) exit 77 ;;
              mismatch) exit 60 ;;
              replacement) echo 503; exit 0 ;;
              *) exit 99 ;;
            esac
          fi
          shift
        done
        exit 99
      fi
      [ "$FAIL" != verify ] || exit 60
      if [ "$FAIL" = waiting ]; then
        for opt do
          case "$opt" in -[a-zA-Z]*f*|-f*|--fail) exit 22 ;; esac
        done
      fi
      case "$*" in *"-w %{http_code}"*) ;; *) exit 99 ;; esac
      case "$FAIL" in waiting) echo 503 ;; error) echo 500 ;; *) echo 200 ;; esac ;;
    *) exit 99 ;;
  esac`,
  );
  stub(
    "certutil",
    `case "$1" in
    -N) for file in cert9.db key4.db pkcs11.txt; do
          [ ! -f "$HOME/.pki/nssdb/$file" ] || exit 255
        done
        touch "$HOME/.pki/nssdb/cert9.db" ;;
    -A) [ "$FAIL" != import ] || exit 1
        [ "$(cat "$HOME/.pki/nssdb/cert9.db")" != damaged ] || exit 255
        cat > "$HOME/.pki/nssdb/cert9.db" ;;
    *) exit 99 ;;
  esac`,
  );
  writeFileSync(
    join(home, "swayidle"),
    `#!/bin/sh
echo "$@" > "$HOME/idle"
if [ "$FAIL" = touched ]; then sh -c "$5"; fi
case "$FAIL" in touched|untouched) sh -c "$8" ;; esac`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(home, "sleep"),
    `#!/bin/sh
if [ "$1" = 1 ]; then echo "sleep 1" >> "$HOME/events"; exit 0; fi
[ "$1" = 10 ] && [ "$FAIL" = rotate ] || exit 1
for i in $(seq 1 500); do
  [ ! -f "$HOME/running" ] || break
  /bin/sleep 0.02
done
[ -f "$HOME/running" ] || exit 1
n=0
[ ! -f "$HOME/poll" ] || n=$(cat "$HOME/poll")
[ "$n" -lt 5 ] || exit 1
echo "$((n+1))" > "$HOME/poll"`,
    { mode: 0o755 },
  );
  stub("labwc", 'case "$1" in -s) sh -c "$2" ;; --exit) exit 0 ;; *) exit 99 ;; esac');
  stub(
    "chromium",
    `cat "$HOME/.pki/nssdb/cert9.db"
if [ "$FAIL" = rotate ]; then
  touch "$HOME/running"
  for i in $(seq 1 500); do
    if grep -q 'labwc --exit' "$HOME/events"; then
      echo released >> "$HOME/events"
      exit 0
    fi
    /bin/sleep 0.02
  done
  exit 1
fi
[ "$FAIL" != crash ]`,
  );
});
afterEach(() => rmSync(home, { recursive: true }));

function launch(fail = "", certificate = "current", address = "", action = "") {
  const result = spawnSync("sh", ["deploy/box/waitron-screen.sh", action], {
    env: {
      HOME: home,
      TMPDIR: home,
      SCREEN_URL: address,
      PATH: home + ":/usr/bin:/bin",
      FAIL: fail,
      CERT: certificate,
    },
    encoding: "utf8",
    timeout: 30_000,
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
  expect(calls[1]).toContain("https://waitron.local/box-screen");
  expect(calls[1]).toContain("Accept: text/html");
  expect(calls.at(-3)).toContain("sleep 1");
  expect(calls.at(-2)).toContain("chromium --ozone-platform=wayland --kiosk");
  expect(calls.at(-2)).toContain("--hide-crash-restore-bubble");
  expect(calls.at(-2)).toContain(
    "--host-resolver-rules=MAP waitron.local 127.0.0.1 https://waitron.local/box-screen",
  );
  expect(result.events).not.toMatch(/--no-sandbox|--ignore-certificate-errors|--insecure/);
});

it("starts a private profile and checks availability only after ten idle minutes", () => {
  const { events } = launch();
  expect(events).not.toContain("/public/availability");
  const profile = events.match(/--user-data-dir=(\S+)/)?.[1];
  expect(profile).toBeDefined();
  expect(statSync(profile).mode & 0o777).toBe(0o700);
  expect(events).toContain("--disk-cache-size=33554432");
  expect(events).toContain("--user-agent=WaitronBox");
  expect(launch().events.slice(events.length)).not.toContain(profile);
  expect(readFileSync(join(home, "idle"), "utf8").trim()).toBe(
    'timeout 1 true resume touch "$used" timeout 600 [ -f "$used" ] && deploy/box/waitron-screen.sh idle',
  );
});

it("checks only a session that received input, forgetting it at the next start", () => {
  const first = launch("untouched");
  expect(first.events).not.toContain("/public/availability");
  const used = launch("touched");
  expect(used.events.slice(first.events.length)).toContain("/public/availability");
  expect(launch("untouched").events.slice(used.events.length)).not.toContain(
    "/public/availability",
  );
});

it.each(["", "setup", "offline", "malformed", "redirect"])(
  "checks the idle session (%s)",
  (fail) => {
    launch(fail, "current", "", "idle");
    const calls = readFileSync(join(home, "events"), "utf8");
    expect(calls).toContain("--resolve waitron.local:443:127.0.0.1");
    expect(calls).toContain("--cacert " + home + "/box-ca.pem");
    expect(calls).toContain("https://waitron.local/public/availability");
    expect(calls.includes("labwc --exit")).toBe(fail === "");
  },
);

it("a verified replacement ends the untouched session", () => {
  const result = launch("rotate");
  expect(result.events).toContain("released");
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(join(home, "box-ca.pem"), "utf8").trim()).toBe("current");
  expect(result.events).toMatch(/labwc --exit\nreleased\n.*labwc --exit\n$/);
  const beforeExit = result.events.split("labwc --exit")[0];
  expect(beforeExit.match(/ca\.crt/g)).toHaveLength(6);
  expect(beforeExit.match(/curl .*https:\/\/waitron\.local\/box-screen/g)).toHaveLength(4);
});

it("opens the restore clock page when verified HTTPS answers 503", () => {
  const result = launch("waiting");
  expect(result.status, result.stderr).toBe(0);
  expect(result.events).toContain("chromium --ozone-platform=wayland --kiosk");
});

it("keeps the startup display on a server error instead of opening a stuck page", () => {
  const result = launch("error");
  expect(result.status).toBe(22);
  expect(result.events).not.toContain("labwc");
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
  expect(next.events).toMatch(/certutil -N .*\n.*certutil -A /);
});

it("starts with a fresh certificate store after damage", () => {
  expect(launch().status).toBe(0);
  for (const file of ["cert9.db", "key4.db", "pkcs11.txt"]) {
    writeFileSync(join(home, ".pki/nssdb", file), "damaged");
  }
  const next = launch("", "replacement");
  expect(next.status, next.stderr).toBe(0);
  expect(next.stdout.trim()).toBe("replacement");
});

it("restarts the unprivileged screen on a normal close as well as a crash", () => {
  const unit = readFileSync("deploy/box/waitron-screen.service", "utf8").split("\n");
  expect(unit).toEqual(
    expect.arrayContaining([
      "User=waitron-screen",
      "PAMName=login",
      "TTYPath=/dev/tty1",
      "Environment=XKB_DEFAULT_LAYOUT=es",
      "ExecStartPre=+/usr/local/lib/waitron/waitron-screen-policy.sh /usr/local/lib/waitron/waitron-screen.json /etc/chromium/policies/managed/waitron-screen.json /opt/waitron/.env",
      "ExecStart=/usr/local/lib/waitron/waitron-screen.sh",
      "TemporaryFileSystem=/tmp:mode=1777,size=256M",
      "Restart=always",
      "RestartSec=3s",
      "StartLimitIntervalSec=0",
      "InaccessiblePaths=-/run/docker.sock -/run/waitron-box",
    ]),
  );
});

it("blocks the browser shortcuts in labwc", () => {
  const bindings = readFileSync("deploy/box/waitron-screen.xml", "utf8");
  expect(bindings).toMatch(
    /<context name="Frame">\s*<mousebind button="S-Left" action="Press">\s*<action name="Execute" command="\/usr\/bin\/true"\/>/,
  );
  for (const key of [
    "C-n",
    "C-t",
    "C-S-n",
    "C-S-t",
    "C-o",
    "C-s",
    "S-Escape",
    "S-Return",
    "S-KP_Enter",
    "F11",
  ]) {
    expect(bindings).toContain(
      `<keybind key="${key}"><action name="Execute" command="/usr/bin/true"/></keybind>`,
    );
  }
});

it("disables personal browser features and developer tools on the shared display", () => {
  const policy = JSON.parse(readFileSync("deploy/box/waitron-screen.json", "utf8"));
  expect(policy).toMatchObject({
    BrowserGuestModeEnabled: false,
    BrowserAddPersonEnabled: false,
    IncognitoModeAvailability: 1,
    ExtensionInstallBlocklist: ["*"],
    PasswordManagerEnabled: false,
    TranslateEnabled: false,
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

it("starts the installer at its local address without fetching the box certificate", () => {
  const result = launch("", "", "http://127.0.0.1:8080/");
  expect(result.events).not.toMatch(/--user-data-dir|--user-agent|\/(curl|certutil) /);
  expect(result.events).toMatch(/chromium .*--kiosk .* http:\/\/127\.0\.0\.1:8080\/\n/);
});

function policy(template, ...args) {
  const target = join(home, "managed.json");
  const result = spawnSync(
    "sh",
    ["deploy/box/waitron-screen-policy.sh", template, target, ...args],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(statSync(target).mode & 0o777).toBe(0o644);
  return JSON.parse(readFileSync(target, "utf8"));
}

it("allows peer boxes and replaces the exact Cloud destination on restart", () => {
  const template = "deploy/box/waitron-screen.json";
  const env = join(home, ".env");
  const allowed = ["https://waitron.local:443"];
  expect(policy(template, env).URLAllowlist).toEqual(allowed);
  writeFileSync(env, "WAITRON_CLOUD_ORIGIN=https://cloud.example:8443\n");
  expect(policy(template, env).URLAllowlist).toEqual([...allowed, "https://.cloud.example:8443"]);
  writeFileSync(env, 'WAITRON_CLOUD_ORIGIN="https://login.example"\n');
  expect(policy(template, env).URLAllowlist).toEqual([...allowed, "https://.login.example:443"]);
  writeFileSync(env, "export WAITRON_CLOUD_ORIGIN=https://cloud.example\n");
  expect(policy(template, env).URLAllowlist).toEqual([...allowed, "https://.cloud.example:443"]);
  const desk = 'WAITRON_MANAGEMENT_ORIGIN="https://desk.example:9443"';
  writeFileSync(env, `WAITRON_CLOUD_ORIGIN=https://cloud.example\n${desk}\n`);
  const both = [...allowed, "https://.cloud.example:443", "https://.desk.example:9443"];
  expect(policy(template, env).URLAllowlist).toEqual(both);
  for (const value of ["", "https://*", "http://example.org", "https://host@other.example"]) {
    writeFileSync(env, `WAITRON_CLOUD_ORIGIN=${value}\nWAITRON_MANAGEMENT_ORIGIN=${value}\n`);
    expect(policy(template, env).URLAllowlist).toEqual(allowed);
  }
});

it("uses only the installer policy when given its template", () => {
  const template = join(home, "stick.json");
  const stick = { URLBlocklist: ["*"], URLAllowlist: ["http://127.0.0.1:8080"] };
  writeFileSync(template, JSON.stringify(stick));
  expect(policy(template)).toEqual(stick);
});
