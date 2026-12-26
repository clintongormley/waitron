import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { stage } from "./box-sources.mjs";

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
