import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import {
  OPENSSL_SIGNED_FINGERPRINT,
  RC2_SIGNED_CANDIDATE,
} from "@waitron/fiscal-verifactu/test/openssl-certificates.js";

const run = promisify(execFile);
const first = makeAuthority().issue({ policies: ["0.4.0.194112.1.1"] });
let root: string | undefined;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "certificate-open-bundle-"));
  await writeFile(join(root, "package.json"), '{"type":"module"}');
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

it("opens a certificate through the built host and sibling child, with shipped notices", async () => {
  await run(
    "pnpm",
    [
      "exec",
      "node",
      "../../scripts/bundle-node.mjs",
      `../../packages/fiscal-verifactu/src/certificate-open-entry.ts=${join(root!, "certificate-open.js")}`,
      `../../packages/fiscal-verifactu/src/certificate-open.ts=${join(root!, "open-host.js")}`,
    ],
    { cwd: resolve("."), timeout: 180_000, maxBuffer: 2_000_000 },
  );
  const host = (await import(pathToFileURL(join(root!, "open-host.js")).href)) as {
    openCertificate: typeof import("@waitron/fiscal-verifactu/src/certificate-open.js").openCertificate;
  };
  expect(await host.openCertificate(first.pfx, first.passphrase)).toMatchObject({
    ok: true,
    details: { fingerprint: first.fingerprint },
  });
  const rewritten = await host.openCertificate(
    Buffer.from(RC2_SIGNED_CANDIDATE.pfxBase64, "base64"),
    RC2_SIGNED_CANDIDATE.passphrase,
    { rewriteOld: true },
  );
  expect(rewritten).toMatchObject({
    ok: true,
    details: { fingerprint: OPENSSL_SIGNED_FINGERPRINT },
    rewritten: expect.any(Buffer),
  });
  const notices = await readFile(join(root!, "certificate-open.js.NOTICES.txt"), "utf8");
  expect(notices).toContain("Bundled npm package notices");
  expect(notices).toContain("node-forge");
}, 210_000);

it("the declared provisioning build ships the child used by bundled validation", async () => {
  const directory = join(root!, "provisioning");
  await mkdir(directory);
  const cwd = resolve("../../packages/provisioning");
  const manifest = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as {
    scripts: { build: string };
  };
  const [runtime, ...args] = manifest.scripts.build.split(" ");
  await run(
    runtime!,
    args.map((arg) => arg.replace("=dist/", `=${directory}/`)),
    { cwd, timeout: 180_000, maxBuffer: 2_000_000 },
  );
  await run(
    "pnpm",
    [
      "exec",
      "node",
      "../../scripts/bundle-node.mjs",
      `../../packages/fiscal-verifactu/src/certificate-open.ts=${join(directory, "open-host.js")}`,
    ],
    { cwd: resolve("."), timeout: 180_000, maxBuffer: 2_000_000 },
  );
  const host = (await import(pathToFileURL(join(directory, "open-host.js")).href)) as {
    openCertificate: typeof import("@waitron/fiscal-verifactu/src/certificate-open.js").openCertificate;
  };
  expect(await host.openCertificate(first.pfx, first.passphrase)).toMatchObject({
    ok: true,
    details: { fingerprint: first.fingerprint },
  });
  expect(await readFile(join(directory, "certificate-open.js.NOTICES.txt"), "utf8")).toContain(
    "Bundled npm package notices",
  );
}, 380_000);
