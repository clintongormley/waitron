import { isMainScript } from "../is-main-script.mjs";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function installedPackages(root) {
  const database = readFileSync(join(root, "var/lib/dpkg/status"), "utf8");
  const packages = [];
  for (const paragraph of database.split(/\n\n+/)) {
    const fields = Object.fromEntries(
      Array.from(paragraph.replace(/\n[ \t]+/g, " ").matchAll(/^([\w-]+): *(.*)$/gm), (match) => [
        match[1],
        match[2].trim(),
      ]),
    );
    if (fields.Status !== "install ok installed") continue;
    if (
      !/^[a-z0-9][a-z0-9+.-]*$/.test(fields.Package ?? "") ||
      !fields.Architecture ||
      !fields.Version
    )
      throw new Error("Incomplete installed package record");
    packages.push(fields);
  }
  if (!packages.length) throw new Error("Found no installed packages");
  return packages;
}

function addSources(sources, pkg) {
  const source = /^([a-z0-9][a-z0-9+.-]*)(?: \(([^()\s]+)\))?$/.exec(pkg.Source ?? pkg.Package);
  if (!source) throw new Error(`Invalid Source: ${pkg.Source}`);
  sources.add(`${source[1]}=${source[2] ?? pkg.Version}`);
  for (const field of ["Built-Using", "Static-Built-Using"]) {
    if (!pkg[field]) continue;
    for (const item of pkg[field].split(",")) {
      const match = /^([a-z0-9][a-z0-9+.-]*)\s*\(=\s*([^()\s]+)\)$/.exec(item.trim());
      if (!match) throw new Error(`Invalid ${field}: ${item}`);
      sources.add(`${match[1]}=${match[2]}`);
    }
  }
}

export function stage(root, output) {
  const sources = new Set();
  const packages = [];
  for (const pkg of installedPackages(root)) {
    addSources(sources, pkg);
    const name = pkg.Package;
    const notice = join(root, "usr/share/doc", name, "copyright");
    if (!existsSync(notice) || !readFileSync(notice, "utf8").trim())
      throw new Error(`${name} has no copyright notice`);
    const destination = join(output, "doc", name);
    mkdirSync(destination, { recursive: true });
    cpSync(notice, join(destination, "copyright"), { dereference: true });
    packages.push([name, pkg.Architecture, pkg.Version].join("\t"));
  }
  cpSync(join(root, "usr/share/common-licenses"), join(output, "common-licenses"), {
    recursive: true,
    dereference: true,
  });
  const nodeNotice = join(root, "app/third-party/node-host-LICENSE");
  if (existsSync(nodeNotice) || existsSync(join(root, "opt/waitron-host/node"))) {
    if (!existsSync(nodeNotice) || !readFileSync(nodeNotice, "utf8").trim())
      throw new Error("Missing node-host-LICENSE");
    cpSync(nodeNotice, join(output, "node-host-LICENSE"), { dereference: true });
  }
  cpSync(
    join(import.meta.dirname, "../../deploy/box/source-offer.md"),
    join(output, "source-offer.md"),
  );
  writeFileSync(join(output, "packages.tsv"), packages.sort().join("\n") + "\n");
  writeFileSync(join(output, "sources.txt"), [...sources].sort().join("\n") + "\n");
}

if (isMainScript(import.meta.url)) stage(process.argv[2], process.argv[3]);
