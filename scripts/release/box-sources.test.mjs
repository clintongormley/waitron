import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { main, sourceNotices, stage } from "./box-sources.mjs";

let root, output;
function put(file, content) {
  const name = join(root, file);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, content);
}
const read = (file) => readFileSync(join(output, file), "utf8");
const inventory = "var/lib/dpkg/status";
const installed = `Status: install ok installed
Architecture: amd64
Version: 1:6.1-2+b1`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "box-sources-"));
  output = join(root, "offer");
  put("usr/share/common-licenses/GPL-2", "common text");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("keeps the signed kernel, underlying kernel and linked sources at their exact versions", () => {
  put(
    inventory,
    `Package: linux-image
${installed}
Source: linux-signed (1:6.1-2)
Built-Using: linux (= 6.1-3),
 firmware (= 3.2)
Static-Built-Using: tool (= 2), linux (= 6.1-3)

Package: linux-tools
${installed}
Source: utilities

Package: local
${installed}

Package: old
Status: deinstall ok config-files
`,
  );
  put("usr/share/doc/linux-image/copyright", "kernel notice");
  symlinkSync("linux-image", join(root, "usr/share/doc/linux-tools"));
  put("usr/share/doc/local/copyright", "local notice");
  stage(root, output);
  expect(read("sources.txt").trim().split("\n")).toEqual([
    "firmware=3.2",
    "linux-signed=1:6.1-2",
    "linux=6.1-3",
    "local=1:6.1-2+b1",
    "tool=2",
    "utilities=1:6.1-2+b1",
  ]);
  expect(read("packages.tsv")).toContain("linux-image\tamd64\t1:6.1-2+b1");
  expect(read("packages.tsv")).not.toContain("old");
  expect(read("doc/linux-tools/copyright")).toBe("kernel notice");
  expect(read("common-licenses/GPL-2")).toBe("common text");
});

it.each([undefined, "  "])("refuses a missing or blank notice (%s)", (text) => {
  put(inventory, `Package: local\n${installed}`);
  if (text !== undefined) put("usr/share/doc/local/copyright", text);
  expect(() => stage(root, output)).toThrow(/local.*copyright/);
});

it("refuses a root without installed packages", () => {
  put(inventory, "");
  expect(() => stage(root, output)).toThrow(/no installed packages/);
});

it("refuses to omit an unparsed kernel dependency", () => {
  put(inventory, `Package: kernel\n${installed}\nBuilt-Using: linux`);
  put("usr/share/doc/kernel/copyright", "kernel notice");
  expect(() => stage(root, output)).toThrow(/Built-Using.*linux/);
});

it("stages the written offer and host Node licence from the command line", () => {
  put(inventory, `Package: local\n${installed}`);
  put("usr/share/doc/local/copyright", "local notice");
  put("app/third-party/node-host-LICENSE", "host Node notice");
  execFileSync(process.execPath, [join(import.meta.dirname, "box-sources.mjs"), root, output]);
  expect(read("node-host-LICENSE")).toBe("host Node notice");
  const offer = read("source-offer.md");
  for (const term of [
    "three years",
    "spare parts or customer support",
    "any third party",
    "by post",
    "info@waitron.io",
  ])
    expect(offer).toContain(term);
});

it("refuses to stage the host without its Node notice", () => {
  put(inventory, `Package: local\n${installed}`);
  put("usr/share/doc/local/copyright", "local notice");
  put("opt/waitron-host/node/bin/node", "node");
  expect(() => stage(root, output)).toThrow(/node-host-LICENSE/);
});

it("supplies notices for the box recipe's Docker packages without requesting Debian sources", async () => {
  const recipe = readFileSync(join(import.meta.dirname, "../../deploy/box/build.sh"), "utf8");
  const pins = Array.from(recipe.matchAll(/--package='((?:docker-|containerd\.)[^=]+)=([^']+)'/g));
  expect(pins.length).toBeGreaterThan(0);
  put(
    inventory,
    [
      ...pins.map(
        ([, name, version]) =>
          `Package: ${name}\nStatus: install ok installed\nArchitecture: amd64\nVersion: ${version}`,
      ),
      `Package: libc6\n${installed}\nSource: glibc (2.41-1)`,
    ].join("\n\n"),
  );
  put("usr/share/doc/libc6/copyright", "library notice");
  const folder = join(root, "docker");
  const list = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../deploy/box/docker-notices.json")),
  );
  const save = (name, pin, text) => put(`docker/${name}.json`, JSON.stringify({ pin, text }));
  const first = pins[0][1];
  const pin = list[first];
  await expect(main([root, output])).rejects.toThrow(/Missing amd64 notices/);
  expect(() => stage(root, output, folder)).toThrow(/ENOENT/);
  save(first, pin, " ");
  expect(() => stage(root, output, folder)).toThrow(/Invalid notices/);
  save(first, ["older", ...pin.slice(1)], "old");
  expect(() => stage(root, output, folder)).toThrow(/Invalid notices/);
  const changed = globalThis.structuredClone(pin);
  changed[3].sources[0].sha256 = "wrong";
  save(first, changed, "wrong archive");
  expect(() => stage(root, output, folder)).toThrow(/Invalid notices/);
  for (const [, name] of pins) save(name, list[name], `dependency notices for ${name}`);
  put("usr/share/doc/containerd.io/copyright", "package copyright");
  await main([root, output, folder]);
  expect(read("doc/containerd.io/copyright")).toContain("package copyright");
  expect(read("sources.txt")).toBe("glibc=2.41-1\n");
  for (const [, name, version] of pins) {
    const notice = read(`doc/${name}/copyright`);
    expect(notice).toContain(name);
    expect(notice).toContain(`dependency notices for ${name}`);
    expect(notice).toContain(version);
    expect(notice).toContain("Apache License");
    expect(notice).toContain("END OF TERMS AND CONDITIONS");
  }
});

it("refuses a new Docker version even when it ships a copyright file", () => {
  put(inventory, `Package: docker-ce\n${installed}`);
  put("usr/share/doc/docker-ce/copyright", "other notice");
  expect(() => stage(root, output)).toThrow(/docker-ce.*1:6.1-2/);
});

it("keeps installed packages on hold and preserves their notice bytes", () => {
  put(inventory, `Package: local\n${installed.replace("install ok", "hold ok")}`);
  const original = Buffer.from([0x61, 0xe9]);
  put("usr/share/doc/local/copyright", original);
  stage(root, output);
  expect(readFileSync(join(output, "doc/local/copyright"))).toEqual(original);
});

it.each([
  ["Status: install ok installed", /Incomplete installed/],
  [installed + "\nSource: broken (version", /Invalid Source/],
  [installed.replace("ok installed", "ok triggers-pending"), /unfinished.*local/i],
])("refuses to omit a package with %s", (record, error) => {
  put(inventory, `Package: other\n${installed}\n\nPackage: local\n${record}`);
  put("usr/share/doc/other/copyright", "other notice");
  put("usr/share/doc/local/copyright", "local notice");
  expect(() => stage(root, output)).toThrow(error);
});

it("keeps both architectures and makes linked licences independent of the input", () => {
  const pkg = `Package: local\n${installed}`;
  put(inventory, pkg + "\n\n" + pkg.replace("amd64", "arm64"));
  put("usr/share/doc/local/copyright", "local notice");
  symlinkSync("GPL-2", join(root, "usr/share/common-licenses/GPL"));
  put("usr/local/bin/node", "node");
  put("usr/local/LICENSE", "container Node notice");
  stage(root, output);
  expect(read("packages.tsv")).toBe("local\tamd64\t1:6.1-2+b1\nlocal\tarm64\t1:6.1-2+b1\n");
  rmSync(join(root, "usr/share/common-licenses/GPL-2"));
  expect(read("common-licenses/GPL")).toBe("common text");
  expect(read("node-LICENSE")).toBe("container Node notice");
});

it("refuses to mix releases or ship a blank host licence", () => {
  put(inventory, `Package: local\n${installed}`);
  put("usr/share/doc/local/copyright", "local notice");
  put("app/third-party/node-host-LICENSE", " ");
  expect(() => stage(root, output)).toThrow(/node-host-LICENSE/);
  put("app/third-party/node-host-LICENSE", "valid");
  put("offer/doc/old/copyright", "obsolete");
  expect(() => stage(root, output)).toThrow(/empty output/);
});

it("collects vendored Docker CLI notices and rejects a different source archive", () => {
  put("cli/source.go", "program");
  put("cli/LICENSE", "project");
  put("cli/vendor/example/NOTICE", "dependency");
  const archive = execFileSync("tar", ["-czf", "-", "-C", root, "cli"]);
  const pin = {
    url: "https://example.org/tar.gz/cli",
    sha256: createHash("sha256").update(archive).digest("hex"),
  };
  const notices = sourceNotices(pin, archive);
  expect(notices).toContain("cli/LICENSE\nproject\ncli/vendor/example/NOTICE\ndependency");
  expect(notices).not.toContain("program");
  expect(() => sourceNotices(pin, Buffer.from("changed"))).toThrow(/checksum/);
});

it("checks the package digest and collects notices for all four containerd programs", async () => {
  const { vi } = await import("vitest");
  const go = await import("../go-binary-notices.mjs");
  const { pathToFileURL } = await import("node:url");
  const local = (file) => pathToFileURL(join(root, file)).href;
  const digest = (data) => createHash("sha256").update(data).digest("hex");
  put("project/LICENSE", "project text");
  const archive = execFileSync("tar", ["-czf", "-", "-C", root, "project"]);
  put("tar.gz/project", archive);
  put("package.deb", "package bytes");
  const inputs = {
    deb: local("package.deb"),
    sha256: digest("different package"),
    sources: [{ url: local("tar.gz/project"), sha256: digest(archive) }],
  };
  const pin = ["1", "containerd", "local", inputs];
  const licence = { url: local("project/LICENSE"), sha256: digest("project text") };
  const pins = {
    "docker-ce-cli": [
      "1",
      "cli",
      "local",
      { ...inputs, sources: [licence], sha256: digest("package bytes") },
    ],
    "containerd.io": pin,
  };
  const run = () => main(["--docker", output, "containerd.io"], pins);
  await expect(run()).rejects.toThrow(/checksum.*package.deb/);
  inputs.sha256 = digest("package bytes");
  const tool = (name, body) =>
    writeFileSync(join(root, name), "#!/bin/sh\n" + body, { mode: 0o755 });
  tool("dpkg-deb", 'test "$(cat)" = "package bytes"');
  tool("go", 'basename "$3"');
  vi.stubEnv("PATH", root + ":" + process.env.PATH);
  const dependency = vi
    .spyOn(go, "generate")
    .mockImplementation(async ({ buildinfos }) => "modules for " + buildinfos[0].trim());
  try {
    await run();
    expect(() => read("docker-ce-cli.json")).toThrow(/ENOENT/);
    const result = JSON.parse(read("containerd.io.json"));
    expect(result.pin).toEqual(pin);
    expect(result.text).toContain("project text");
    for (const program of ["containerd", "containerd-shim-runc-v2", "ctr", "runc"])
      expect(result.text.split("\n")).toContain("modules for " + program);
    await main(["--docker", output], pins);
    expect(JSON.parse(read("docker-ce-cli.json")).text).toBe("project text");
  } finally {
    dependency.mockRestore();
    vi.unstubAllEnvs();
  }
});
