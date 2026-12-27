import { Buffer } from "node:buffer";
import { isMainScript } from "../is-main-script.mjs";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const deploy = join(import.meta.dirname, "../../deploy");
const docker = JSON.parse(readFileSync(join(deploy, "box/docker-notices.json"), "utf8"));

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
    if (!paragraph.trim() || / (config-files|not-installed)$/.test(fields.Status)) continue;
    if (!fields.Status?.endsWith(" ok installed"))
      throw new Error(`Unfinished installation: ${fields.Package}`);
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

export function stage(root, output, folder) {
  if (existsSync(output) && readdirSync(output).length)
    throw new Error("Expected empty output folder");
  const sources = new Set();
  const packages = [];
  for (const pkg of installedPackages(root)) {
    const name = pkg.Package;
    const notice = join(root, "usr/share/doc", name, "copyright");
    let text = existsSync(notice) ? readFileSync(notice) : Buffer.alloc(0);
    if (Object.hasOwn(docker, name)) {
      const [version, project, url] = docker[name];
      if (version !== pkg.Version) throw new Error(`No pinned notice for ${name}=${pkg.Version}`);
      if (!folder || pkg.Architecture !== "amd64")
        throw new Error(`Missing amd64 notices for ${name}`);
      const set = JSON.parse(readFileSync(join(folder, `${name}.json`), "utf8"));
      if (JSON.stringify(set.pin) !== JSON.stringify(docker[name]) || !set.text?.trim())
        throw new Error(`Invalid notices for ${name}`);
      text = Buffer.concat([
        Buffer.from(`${project} (${name}=${version})\n${url}\n`),
        text,
        Buffer.from(`\n${set.text}\n`),
        readFileSync(join(deploy, "third-party/licenses/Apache-2.0.txt")),
      ]);
    } else {
      addSources(sources, pkg);
      if (!text.toString().trim()) throw new Error(`${name} has no copyright notice`);
    }
    const destination = join(output, "doc", name);
    mkdirSync(destination, { recursive: true });
    writeFileSync(join(destination, "copyright"), text);
    packages.push([name, pkg.Architecture, pkg.Version].join("\t"));
  }
  cpSync(join(root, "usr/share/common-licenses"), join(output, "common-licenses"), {
    recursive: true,
    dereference: true,
  });
  for (const [binary, licence, file] of [
    ["opt/waitron-host/node", "app/third-party/node-host-LICENSE", "node-host-LICENSE"],
    ["usr/local/bin/node", "usr/local/LICENSE", "node-LICENSE"],
  ]) {
    const notice = join(root, licence);
    if (!existsSync(join(root, binary)) && !(file === "node-host-LICENSE" && existsSync(notice)))
      continue;
    if (!existsSync(notice) || !readFileSync(notice, "utf8").trim())
      throw new Error(`Missing ${file}`);
    cpSync(notice, join(output, file), { dereference: true });
  }
  cpSync(join(deploy, "box/source-offer.md"), join(output, "source-offer.md"));
  writeFileSync(join(output, "packages.tsv"), packages.sort().join("\n") + "\n");
  writeFileSync(join(output, "sources.txt"), [...sources].sort().join("\n") + "\n");
}

if (isMainScript(import.meta.url)) stage(process.argv[2], process.argv[3], process.argv[4]);
