import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { generate, noticeFiles } from "../go-binary-notices.mjs";
import { Buffer } from "node:buffer";
import { isMainScript } from "../is-main-script.mjs";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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

export function sourceNotices({ url, sha256 }, input) {
  verify(input, sha256, url);
  if (!url.includes("/tar.gz/")) return input.toString("utf8");
  const tar = (...args) =>
    execFileSync("tar", args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const files = noticeFiles(tar("-tzf", "-").split("\n"), "");
  if (!files.length) throw new Error(`No notices in ${url}`);
  const dir = mkdtempSync(join(tmpdir(), "project-notices-"));
  try {
    tar("-xzf", "-", "-C", dir);
    const decoder = new globalThis.TextDecoder("utf8", { fatal: true });
    return [
      url,
      ...files.map((file) => {
        const text = decoder.decode(readFileSync(join(dir, file)));
        if (!text.trim()) throw new Error(`Empty notice: ${file}`);
        return file + "\n" + text;
      }),
    ].join("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function verify(input, sha256, url) {
  if (createHash("sha256").update(input).digest("hex") !== sha256)
    throw new Error(`Wrong checksum for ${url}`);
}

const programs = {
  "docker-ce": ["bin/dockerd", "bin/docker-proxy"],
  "containerd.io": ["bin/containerd", "bin/containerd-shim-runc-v2", "bin/ctr", "bin/runc"],
  "docker-compose-plugin": ["libexec/docker/cli-plugins/docker-compose"],
  "docker-buildx-plugin": ["libexec/docker/cli-plugins/docker-buildx"],
  "docker-ce-cli": [],
};

function download(url) {
  return execFileSync("curl", ["-fsSL", url], { maxBuffer: 256 * 1024 * 1024 });
}

async function collect(folder, name, pin) {
  const { deb, sha256, sources } = pin[3];
  const texts = sources.map((source) => sourceNotices(source, download(source.url)));
  const archive = download(deb);
  verify(archive, sha256, deb);
  if (programs[name].length) {
    const dir = mkdtempSync(join(tmpdir(), "box-notices-"));
    try {
      execFileSync("dpkg-deb", ["-x", "-", dir], { input: archive });
      for (const program of programs[name]) {
        const info = execFileSync("go", ["version", "-m", join(dir, "usr", program)], {
          encoding: "utf8",
        });
        texts.push(
          program,
          await generate({
            name,
            command: "box-sources",
            buildinfos: [info],
            dependenciesOnly: true,
          }),
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  writeFileSync(join(folder, `${name}.json`), JSON.stringify({ pin, text: texts.join("\n") }));
}

export async function main([root, output, folder], pins = docker) {
  if (root === "--docker") {
    mkdirSync(output, { recursive: true });
    for (const name of folder ? [folder] : Object.keys(pins))
      await collect(output, name, pins[name]);
  } else stage(root, output, folder);
}

if (isMainScript(import.meta.url)) await main(process.argv.slice(2));
