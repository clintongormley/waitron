import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { afterAll, expect, it, onTestFinished } from "vitest";

const script = fileURLToPath(new URL("./bootstrap.sh", import.meta.url));
const source = readFileSync(script, "utf8");
const version = /^version=(\S+)$/m.exec(source)?.[1];
const runtime = `node-v${version}`;
const checksumLine = (arch) =>
  source.split("\n").find((line) => line.endsWith(`  ${runtime}-linux-${arch}.tar.xz`));
const root = mkdtempSync(join(tmpdir(), "upgrade-bootstrap-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const bin = join(root, "bin");
mkdirSync(bin);
for (const [name, source] of Object.entries({
  uname: '#!/bin/sh\n[ "$1" = -s ] && echo Linux || echo "${WT_ARCH:-x86_64}"\n',
  flock: '#!/bin/sh\n[ "${WT_BUSY:-0}" = 0 ]\n',
  curl: '#!/bin/sh\nprintf "%s\\n" "$*" >> "$WT_FETCH_LOG"\nwhile [ "$1" != -o ]; do shift; done\ncp "$WT_ARCHIVE" "$2"\n',
  sha256sum:
    '#!/bin/sh\nIFS= read -r expected\nprintf "%s\\n" "$expected" > "$WT_HASH_LOG"\n[ "${WT_BAD_SUM:-0}" = 0 ] && [ "$expected" = "$WT_SUM" ]\n',
  sync: "#!/bin/sh\nexit 0\n",
  tar: '#!/bin/sh\nprintf "%s\\n" "$*" > "$WT_TAR_LOG"\nexec /usr/bin/tar "$@"\n',
})) {
  writeFileSync(join(bin, name), source);
  chmodSync(join(bin, name), 0o755);
}
const archiveRoot = join(root, "archive", `${runtime}-linux-x64`);
mkdirSync(join(archiveRoot, "bin"), { recursive: true });
writeFileSync(join(archiveRoot, "bin", "node"), `#!/bin/sh\necho v${version}\n`, { mode: 0o755 });
writeFileSync(join(archiveRoot, "LICENSE"), "fixture licence notices");
const archive = join(root, "runtime.tar.xz");
execFileSync("tar", ["-cJf", archive, "-C", join(root, "archive"), `${runtime}-linux-x64`]);
function makeAttempts(folder, shape) {
  mkdirSync(join(folder, "one"), { recursive: true });
  if (shape === "file") writeFileSync(join(folder, "one", "attempt.json"), "{}");
  if (shape === "unfinished") writeFileSync(join(folder, "one", "attempt.json.tmp"), "{");
  if (shape === "hidden") writeFileSync(join(folder, "one", ".partial"), "");
  if (shape === "two") mkdirSync(join(folder, "two"));
  if (shape === "unreadable") {
    chmodSync(join(folder, "one"), 0o000);
    onTestFinished(() => chmodSync(join(folder, "one"), 0o700));
  }
}

function install(knobs = {}, attempts = "", prepare = () => {}) {
  const folder = mkdtempSync(join(root, "case-"));
  const host = join(folder, "host");
  const box = join(folder, "box");
  if (attempts) makeAttempts(`${box}.upgrades`, attempts);
  prepare(host);
  const result = spawnSync("bash", [script, host, box], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      WT_ARCHIVE: archive,
      WT_SUM: checksumLine("x64"),
      WT_FETCH_LOG: join(folder, "fetch.log"),
      WT_HASH_LOG: join(folder, "hash.log"),
      WT_TAR_LOG: join(folder, "tar.log"),
      ...knobs,
    },
  });
  return { ...result, folder, host, box };
}

it("installs a checksum-verified pinned host Node with its bundled licence notices", () => {
  const r = install();
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(execFileSync(join(r.host, runtime, "bin", "node"), [], { encoding: "utf8" }).trim()).toBe(
    `v${version}`,
  );
  expect(readFileSync(join(r.folder, "tar.log"), "utf8")).toContain("--no-same-owner");
  expect(readFileSync(join(r.host, runtime, "LICENSE"), "utf8")).toBe("fixture licence notices");
  expect(readFileSync(join(r.folder, "fetch.log"), "utf8")).toContain(
    `https://nodejs.org/dist/v${version}/${runtime}-linux-x64.tar.xz`,
  );
  expect(readlinkSync(join(r.host, "node"))).toBe(runtime);
});

it("checks an ARM64 box's archive against its own published checksum", () => {
  const r = install({ WT_ARCH: "aarch64", WT_SUM: checksumLine("arm64") });
  expect(readFileSync(join(r.folder, "hash.log"), "utf8")).toBe(`${checksumLine("arm64")}\n`);
  expect(readFileSync(join(r.folder, "fetch.log"), "utf8")).toContain(
    `/${runtime}-linux-arm64.tar.xz`,
  );
});

function placeRuntime(host, name, printed) {
  mkdirSync(join(host, name, "bin"), { recursive: true });
  writeFileSync(join(host, name, "LICENSE"), "fixture licence notices");
  writeFileSync(join(host, name, "bin", "node"), `#!/bin/sh\necho ${printed}\n`, { mode: 0o755 });
}

it("switches the tools' link to the new Node and deletes old ones except 26.7.0", () => {
  const r = install({}, "", (host) => {
    placeRuntime(host, "node-v26.7.0", "v26.7.0");
    placeRuntime(host, "node-v26.9.0", "v26.9.0");
    symlinkSync("node-v26.7.0", join(host, "node"));
  });
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  const printed = (name) =>
    execFileSync(join(r.host, name, "bin", "node"), [], { encoding: "utf8" }).trim();
  expect(printed("node")).toBe(`v${version}`);
  expect(printed("node-v26.7.0")).toBe("v26.7.0");
  expect(existsSync(join(r.host, "node-v26.9.0"))).toBe(false);
});

it("finishes a run that stopped before the link, without downloading again", () => {
  const r = install({}, "", (host) => placeRuntime(host, runtime, `v${version}`));
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(readlinkSync(join(r.host, "node"))).toBe(runtime);
  expect(existsSync(join(r.folder, "fetch.log"))).toBe(false);
});

it("leaves the tools on their old Node when the new one does not run", () => {
  const r = install({}, "", (host) => {
    placeRuntime(host, runtime, "broken");
    placeRuntime(host, "node-v26.7.0", "v26.7.0");
    symlinkSync("node-v26.7.0", join(host, "node"));
  });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain("installed runtime is incomplete");
  expect(readlinkSync(join(r.host, "node"))).toBe("node-v26.7.0");
});

it.skipIf(process.getuid?.() === 0)(
  "does not publish a runtime past an attempt folder it cannot read",
  () => {
    const r = install({}, "unreadable");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("resolve the upgrade attempt");
    expect(existsSync(join(r.host, runtime))).toBe(false);
  },
);

it("decides a held attempt exactly as waitron.sh's upgrade_pending does", () => {
  const body = (file, dir) => {
    const text = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
    const found = /^upgrade_pending\(\) \{\n[\s\S]*?\n\}\n/m.exec(text);
    expect(found, file).not.toBeNull();
    return found[0].replaceAll(dir, "DIR");
  };
  expect(body("./bootstrap.sh", "${box_dir}")).toBe(
    body("../../../deploy/waitron.sh", "${WAITRON_DIR}"),
  );
});

it("installs past one empty attempt folder, which holds nothing to resolve", () => {
  const r = install({}, "empty");
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(existsSync(join(r.host, runtime, "bin", "node"))).toBe(true);
});

it("installs past an attempt folder holding only the unfinished record", () => {
  const r = install({}, "unfinished");
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
});

it.each([
  [{ WT_BAD_SUM: "1" }, "", "checksum mismatch"],
  [{ WT_ARCH: "unknown" }, "", "unsupported host architecture"],
  [{ WT_BUSY: "1" }, "", "another host operation"],
  [{}, "file", "resolve the upgrade attempt"],
  [{}, "hidden", "resolve the upgrade attempt"],
  [{}, "two", "resolve the upgrade attempt"],
])("does not publish an unverified runtime for %j with attempts %j", (knobs, attempts, reason) => {
  const r = install(knobs, attempts);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain(reason);
  expect(existsSync(join(r.host, runtime))).toBe(false);
});
