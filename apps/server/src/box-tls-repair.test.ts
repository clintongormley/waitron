import { dirname, join } from "node:path";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createSecureContext } from "node:tls";
import { TLS_PREVIOUS_CERTIFICATE_FILE } from "@waitron/store";
import forge from "node-forge";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { mintSelfSignedServerCert, type SelfSignedMaterial } from "./self-signed-cert.js";
import { certChain, leafExpiresAt, tlsSetMatches } from "./testing/box-tls.js";
import { syncsAndRenames } from "./testing/durable-writes.js";
import * as tlsRepair from "./box-tls-repair.js";
import { inspectBoxTls, repairBoxTls } from "./box-tls-repair.js";
import { ensureBoxSecrets, reissueBoxLeaf } from "./box-secrets.js";

const faults = vi.hoisted(() => ({ rename: vi.fn(), open: vi.fn(), mkdir: vi.fn() }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  faults.rename.mockImplementation(real.rename);
  faults.open.mockImplementation(real.open);
  faults.mkdir.mockImplementation(real.mkdir);
  return { ...real, rename: faults.rename, open: faults.open, mkdir: faults.mkdir };
});
const now = new Date("2026-10-21T00:00:00Z");
const names = ["waitron.local", "localhost"];
const pemNames = ["ca.crt", "ca.key", "server.pem"] as const;
const dirs: string[] = [];
let keys: forge.pki.rsa.KeyPair;
let otherKeys: forge.pki.rsa.KeyPair;
let leafKeys: forge.pki.rsa.KeyPair;
let material: SelfSignedMaterial;
beforeAll(() => {
  keys = forge.pki.rsa.generateKeyPair(2048);
  otherKeys = forge.pki.rsa.generateKeyPair(2048);
  leafKeys = forge.pki.rsa.generateKeyPair(2048);
  const generated = [keys, otherKeys, leafKeys].values();
  material = mintSelfSignedServerCert({
    hostnames: names,
    ipAddresses: ["127.0.0.1", "192.168.1.50"],
    now,
    keypair: () => generated.next().value!,
  });
});
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(initial: SelfSignedMaterial | null = material) {
  const stateDir = await mkdtemp(join(tmpdir(), "tls-repair-"));
  dirs.push(stateDir);
  await mkdir(join(stateDir, "tls"));
  if (initial) {
    const values = [
      initial.caCertPem,
      initial.caKeyPem,
      initial.serverCertPem + initial.serverKeyPem,
    ];
    for (const [i, name] of pemNames.entries())
      await writeFile(join(stateDir, "tls", name), values[i]!);
  }
  await writeFile(join(stateDir, "secrets.env"), "retained-vault-key\n");
  await mkdir(join(stateDir, "flows/setup"), { recursive: true });
  await mkdir(dirname(join(stateDir, "flows/setup/record.json")), { recursive: true });
  await writeFile(join(stateDir, "flows/setup/record.json"), "retained-attempt\n");
  return {
    stateDir,
    hostnames: names,
    listIpv4: () => ["192.168.1.50", "100.64.1.2"],
    now: () => now,
  };
}
async function contents(stateDir: string) {
  return Object.fromEntries(
    await Promise.all(
      pemNames.map(async (name) => [name, await readFile(join(stateDir, "tls", name))]),
    ),
  );
}
async function archive(stateDir: string) {
  const folder = join(stateDir, "tls", "repair");
  return { folder, manifest: JSON.parse(await readFile(join(folder, "manifest.json"), "utf8")) };
}
async function validInstalled(stateDir: string, ca = material.caCertPem) {
  const leafPem = await readFile(join(stateDir, "tls", "server.pem"));
  const keyPem = await readFile(join(stateDir, "tls", "server.pem"));
  const leaf = new X509Certificate(leafPem);
  const issuer = new X509Certificate(certChain(leafPem.toString("utf8"))[1]!);
  expect(issuer.verify(new X509Certificate(ca).publicKey)).toBe(true);
  expect(leaf.checkIssued(issuer)).toBe(true);
  expect(leaf.verify(issuer.publicKey)).toBe(true);
  expect(leaf.checkPrivateKey(createPrivateKey(keyPem))).toBe(true);
  expect(leaf.checkHost("waitron.local")).toBe("waitron.local");
  expect(leaf.checkHost("localhost")).toBe("localhost");
  expect(leaf.checkIP("192.168.1.50")).toBe("192.168.1.50");
  expect(leaf.checkIP("100.64.1.2")).toBeUndefined();
  expect(Date.parse(leaf.validFrom)).toBeLessThanOrEqual(now.getTime());
  expect(Date.parse(leaf.validTo)).toBeGreaterThan(now.getTime());
  expect(() => createSecureContext({ key: keyPem, cert: leafPem })).not.toThrow();
}

it("preserves a usable CA when the leaf is lost", async () => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls", "server.pem"));
  expect(await inspectBoxTls(f)).toMatchObject({
    state: "repair-required",
    trust: "retained",
    caAvailable: true,
  });
  expect(await repairBoxTls(f)).toMatchObject({
    state: "healthy",
    trust: "retained",
    caAvailable: true,
  });
  expect(await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8")).toBe(material.caCertPem);
  expect(await readFile(join(f.stateDir, "tls", "ca.key"), "utf8")).toBe(material.caKeyPem);
  const saved = await archive(f.stateDir);

  expect(saved.manifest.absent).toContain("server.pem");
  await validInstalled(f.stateDir);
  expect(await readFile(join(f.stateDir, "secrets.env"), "utf8")).toBe("retained-vault-key\n");
  expect(await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8")).toBe(
    "retained-attempt\n",
  );
});

it.each(["missing-cert", "malformed", "expired", "mismatched", "wrong-host", "wrong-ip"])(
  "repairs a %s leaf under its retained CA",
  async (damage) => {
    const f = await fixture();
    if (damage === "missing-cert") await rm(join(f.stateDir, "tls", "server.pem"));
    if (damage === "malformed")
      await writeFile(join(f.stateDir, "tls", "server.pem"), "broken leaf");
    if (damage === "mismatched")
      await writeFile(
        join(f.stateDir, "tls", "server.pem"),
        material.serverCertPem + forge.pki.privateKeyToPem(keys.privateKey),
      );
    if (["expired", "wrong-host", "wrong-ip"].includes(damage)) {
      const { reissueServerLeaf } = await import("./self-signed-cert.js");
      const leaf = reissueServerLeaf({
        ...material,
        hostnames: damage === "wrong-host" ? ["localhost"] : names,
        ipAddresses: damage === "wrong-ip" ? [] : ["127.0.0.1", "192.168.1.50"],
        now,
        keypair: () => leafKeys,
      });
      if (damage === "expired") {
        leaf.serverCertPem = leafExpiresAt(
          leaf.serverCertPem,
          material.caKeyPem,
          new Date(now.getTime() - 1000),
        );
      }
      await writeFile(
        join(f.stateDir, "tls", "server.pem"),
        leaf.serverCertPem + leaf.serverKeyPem,
      );
    }
    expect(await inspectBoxTls(f)).toMatchObject({ state: "repair-required", trust: "retained" });
    expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "retained" });
    await validInstalled(f.stateDir);
  },
);

it.each([
  "missing-cert",
  "missing-key",
  "malformed",
  "malformed-key",
  "expired",
  "future",
  "mismatched",
  "not-ca",
  "bad-signature",
])("requires new trust when the retained authority is %s", async (damage) => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls", "server.pem"));
  if (damage === "missing-cert") await rm(join(f.stateDir, "tls", "ca.crt"));
  if (damage === "missing-key") await rm(join(f.stateDir, "tls", "ca.key"));
  if (damage === "malformed") await writeFile(join(f.stateDir, "tls", "ca.crt"), "broken CA");
  if (damage === "malformed-key")
    await writeFile(join(f.stateDir, "tls", "ca.key"), "broken private key");
  if (damage === "mismatched")
    await writeFile(
      join(f.stateDir, "tls", "ca.key"),
      certChain(material.caKeyPem)[0]! + forge.pki.privateKeyToPem(keys.privateKey),
    );
  if (damage === "not-ca")
    await writeFile(join(f.stateDir, "tls", "ca.crt"), material.serverCertPem);
  if (damage === "expired") {
    const old = mintSelfSignedServerCert({
      hostnames: names,
      ipAddresses: [],
      now: new Date("2010-01-01T00:00:00Z"),
      keypair: () => keys,
    });
    await writeFile(join(f.stateDir, "tls", "ca.crt"), old.caCertPem);
  }
  if (damage === "future" || damage === "bad-signature") {
    const changed = forge.pki.certificateFromPem(material.caCertPem);
    if (damage === "future") changed.validity.notBefore = new Date("2030-01-01T00:00:00Z");
    changed.sign(
      damage === "bad-signature" ? otherKeys.privateKey : keys.privateKey,
      forge.md.sha256.create(),
    );
    await writeFile(join(f.stateDir, "tls", "ca.crt"), forge.pki.certificateToPem(changed));
  }
  expect(await inspectBoxTls(f)).toMatchObject({
    state: "repair-required",
    trust: "new-required",
    caAvailable: false,
  });
  expect(await repairBoxTls(f)).toMatchObject({
    state: "healthy",
    trust: "new-required",
    caAvailable: true,
  });
  const ca = await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8");
  expect(ca).not.toBe(material.caCertPem);
  const newLeaf = await readFile(join(f.stateDir, "tls", "server.pem"), "utf8");
  const newSigner = new X509Certificate(certChain(newLeaf)[1]!);
  expect(newSigner.verify(new X509Certificate(material.caCertPem).publicKey)).toBe(false);
  await validInstalled(f.stateDir, ca);
  expect((await archive(f.stateDir)).manifest.absent).toContain("server.pem");
});

it("replaces the old certificate set and retains no key for the new root", async () => {
  const root = forge.pki.certificateFromPem(material.caCertPem);
  const signer = forge.pki.certificateFromPem(material.caKeyPem);
  root.setSubject([{ name: "commonName", value: "waitron-setup-ca" }]);
  root.setIssuer(root.subject.attributes);
  root.setExtensions(signer.extensions);
  root.sign(keys.privateKey, forge.md.sha256.create());
  const leaf = forge.pki.certificateFromPem(material.serverCertPem);
  leaf.setIssuer(root.subject.attributes);
  leaf.sign(keys.privateKey, forge.md.sha256.create());
  const f = await fixture({
    caCertPem: forge.pki.certificateToPem(root),
    caKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
    serverCertPem: forge.pki.certificateToPem(leaf),
    serverKeyPem: material.serverKeyPem,
  });
  expect(await inspectBoxTls(f)).toMatchObject({ state: "repair-required", trust: "new-required" });
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "new-required" });
  expect(await tlsSetMatches(f.stateDir)).toBe(true);
  const candidate = JSON.parse(
    await readFile(join(f.stateDir, "flows/tls-repair/candidate.json"), "utf8"),
  ) as SelfSignedMaterial;
  const newRoot = new X509Certificate(candidate.caCertPem);
  expect(newRoot.checkPrivateKey(createPrivateKey(candidate.caKeyPem))).toBe(false);
  expect(newRoot.checkPrivateKey(createPrivateKey(candidate.serverKeyPem))).toBe(false);
  expect(
    newRoot.checkPrivateKey(createPrivateKey(forge.pki.privateKeyToPem(keys.privateKey))),
  ).toBe(false);

  const previous = new X509Certificate(forge.pki.certificateToPem(root));
  const previousCertificate = {
    name: "waitron-setup-ca",
    fingerprint: previous.fingerprint256,
    thumbprint: previous.fingerprint.replaceAll(":", ""),
  };
  await tlsRepair.endFinishedTlsRepair(f.stateDir);
  await expect(stat(join(f.stateDir, "tls/repair"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await inspectBoxTls(f)).toMatchObject({
    state: "healthy",
    fingerprint: newRoot.fingerprint256,
    previousCertificate,
  });
  await rm(join(f.stateDir, "tls/server.pem"));
  expect(await repairBoxTls(f)).toMatchObject({ trust: "retained", previousCertificate });
  expect(await tlsRepair.readBoxCertificateDetails(f.stateDir)).toMatchObject({
    fingerprint: newRoot.fingerprint256,
    previousCertificate,
  });
  await writeFile(join(f.stateDir, "tls/ca.crt"), material.caCertPem);
  expect(await tlsRepair.readBoxCertificateDetails(f.stateDir)).toMatchObject({
    fingerprint: new X509Certificate(material.caCertPem).fingerprint256,
    previousCertificate: undefined,
  });
});

it("keeps healthy TLS byte-identical even without the CA signing key", async () => {
  const f = await fixture();
  const before = await contents(f.stateDir);
  await rm(join(f.stateDir, "tls", "ca.key"));
  expect(await repairBoxTls(f)).toMatchObject({
    state: "healthy",
    trust: "retained",
    caAvailable: true,
  });
  for (const name of ["ca.crt", "server.pem"])
    expect(await readFile(join(f.stateDir, "tls", name))).toEqual(before[name]);
  await expect(stat(join(f.stateDir, "tls", "repair"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("does not name the current certificate for removal when a saved record repeats it", async () => {
  const f = await fixture();
  const ca = new X509Certificate(material.caCertPem);
  const previous = {
    name: ca.subject.slice(3),
    fingerprint: ca.fingerprint256,
    thumbprint: ca.fingerprint.replaceAll(":", ""),
  };
  await writeFile(
    join(f.stateDir, TLS_PREVIOUS_CERTIFICATE_FILE),
    JSON.stringify({
      replacement: ca.fingerprint256,
      previous,
    }),
  );
  expect(await tlsRepair.readBoxCertificateDetails(f.stateDir)).toMatchObject({
    fingerprint: ca.fingerprint256,
    previousCertificate: undefined,
  });
});

it("serializes two repairs and makes a healthy repeat a no-op", async () => {
  const f = await fixture(null);
  const settled = await Promise.allSettled([repairBoxTls(f), repairBoxTls({ ...f })]);
  expect(settled.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
  const results = settled.map((result) =>
    result.status === "fulfilled" ? result.value : undefined,
  );
  expect(results).toEqual([results[0], results[0]]);
  expect(results[0]).toMatchObject({ state: "healthy", trust: "new-required" });
  const before = await contents(f.stateDir);
  expect(await repairBoxTls(f)).toEqual(results[0]);
  expect(await contents(f.stateDir)).toEqual(before);
  const { folder } = await archive(f.stateDir);
  expect((await stat(folder)).mode & 0o777).toBe(0o700);
  expect((await stat(join(folder, "manifest.json"))).mode & 0o777).toBe(0o600);
  expect((await stat(join(f.stateDir, "tls", "server.pem"))).mode & 0o777).toBe(0o600);
});

it.each(pemNames)(
  "resumes the same candidate after the %s replacement is interrupted",
  async (name) => {
    const f = await fixture(null);
    const original = faults.rename.getMockImplementation()!;
    let rejected = false;
    faults.rename.mockImplementation(async (from, to) => {
      if (!rejected && to === join(f.stateDir, "tls", name)) {
        rejected = true;
        throw Object.assign(new Error("injected rename"), { code: "EIO" });
      }
      return original(from, to);
    });
    try {
      await expect(repairBoxTls(f)).rejects.toBeDefined();
    } finally {
      faults.rename.mockImplementation(original);
    }
    expect(rejected).toBe(true);
    await archive(f.stateDir);
    const candidate = JSON.parse(
      await readFile(join(f.stateDir, "flows/tls-repair/candidate.json"), "utf8"),
    );
    expect(await inspectBoxTls(f)).toMatchObject({
      state: "repair-required",
      trust: "new-required",
    });
    expect(await repairBoxTls({ ...f })).toMatchObject({ state: "healthy", trust: "new-required" });
    expect(await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8")).toBe(candidate.caCertPem);
    expect(await readFile(join(f.stateDir, "tls", "server.pem"), "utf8")).toBe(
      candidate.serverCertPem + candidate.serverKeyPem,
    );
    await archive(f.stateDir);
  },
);

it("refuses an archive failure before changing any active bytes", async () => {
  const f = await fixture();
  await writeFile(join(f.stateDir, "tls", "server.pem"), "damaged");
  const before = await contents(f.stateDir);
  const original = faults.open.getMockImplementation()!;
  faults.open.mockImplementation(async (path, ...args) => {
    if (String(path).includes("tls/repair"))
      throw Object.assign(new Error("archive refused"), { code: "EACCES" });
    return original(path, ...args);
  });
  try {
    await expect(repairBoxTls(f)).rejects.toBeDefined();
  } finally {
    faults.open.mockImplementation(original);
  }
  expect(await contents(f.stateDir)).toEqual(before);
});

it("reuses a candidate saved just before an interruption, without minting another authority", async () => {
  const f = await fixture(null);
  const original = faults.rename.getMockImplementation()!;
  faults.rename.mockImplementation(async (from, to) => {
    await original(from, to);
    if (String(to).endsWith("/candidate.json"))
      throw Object.assign(new Error("interrupted after candidate rename"), { code: "EIO" });
  });
  try {
    await expect(repairBoxTls(f)).rejects.toBeDefined();
  } finally {
    faults.rename.mockImplementation(original);
  }
  await archive(f.stateDir);
  const candidate = JSON.parse(
    await readFile(join(f.stateDir, "flows/tls-repair/candidate.json"), "utf8"),
  );
  expect(await repairBoxTls({ ...f })).toMatchObject({ state: "healthy", trust: "new-required" });
  expect(await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8")).toBe(candidate.caCertPem);
  await archive(f.stateDir);
});

it("a complete TLS pair waits for the interrupted completion marker before being served", async () => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls", "ca.key"));
  await rm(join(f.stateDir, "tls", "server.pem"));
  const original = faults.rename.getMockImplementation()!;
  let markers = 0;
  faults.rename.mockImplementation(async (from, to) => {
    if (to === join(f.stateDir, "flows/tls-repair/record.json") && ++markers === 2)
      throw Object.assign(new Error("completion marker interrupted"), { code: "EIO" });
    return original(from, to);
  });
  try {
    await expect(repairBoxTls(f)).rejects.toBeDefined();
  } finally {
    faults.rename.mockImplementation(original);
  }
  const before = await contents(f.stateDir);
  expect(await inspectBoxTls(f)).toMatchObject({ state: "repair-required", trust: "new-required" });
  expect(
    (await tlsRepair.readBoxCertificateDetails(f.stateDir)).previousCertificate,
  ).toBeUndefined();
  expect(await repairBoxTls({ ...f })).toMatchObject({ state: "healthy", trust: "new-required" });
  expect(await contents(f.stateDir)).toEqual(before);
  expect((await tlsRepair.readBoxCertificateDetails(f.stateDir)).previousCertificate).toMatchObject(
    {
      fingerprint: new X509Certificate(material.caCertPem).fingerprint256,
    },
  );
});

it("refuses linked TLS material without reading or changing its target", async () => {
  const f = await fixture();
  const target = join(f.stateDir, "outside-key");
  await writeFile(target, material.serverKeyPem);
  await rm(join(f.stateDir, "tls", "server.pem"));
  await symlink(target, join(f.stateDir, "tls", "server.pem"));
  expect(await inspectBoxTls(f)).toMatchObject({ state: "refused" });
  await expect(repairBoxTls(f)).rejects.toMatchObject({ code: "setup.not_ready" });
  expect(await readFile(target, "utf8")).toBe(material.serverKeyPem);
});

it.each([
  ["flows/tls-repair/candidate.json", { caKeyPem: null }],
  ["flows/tls-repair/candidate.json", { serverCertPem: "x" }],
  ["tls/repair/manifest.json", '{"absent":["other"]}'],
  ["tls/repair/server.pem", "changed"],
  ["tls/repair", "a file"],
  ["tls/ca.crt", "changed"],
])("refuses to finish an interrupted repair once %s reads %s", async (file, damage) => {
  const f = await fixture();
  await writeFile(join(f.stateDir, "tls/server.pem"), "damaged");
  const original = faults.rename.getMockImplementation()!;
  const candidate = join(f.stateDir, "flows/tls-repair/candidate.json");
  faults.rename.mockImplementation(async (from, to) => {
    await original(from, to);
    if (to === candidate) throw new Error("interrupted");
  });
  const interrupted = repairBoxTls(f).finally(() => faults.rename.mockImplementation(original));
  await expect(interrupted).rejects.toBeDefined();
  const saved = JSON.parse(await readFile(candidate, "utf8"));
  if (file.startsWith("tls/repair")) await rm(candidate);
  await rm(join(f.stateDir, file), { recursive: true });
  const written = typeof damage === "string" ? damage : JSON.stringify({ ...saved, ...damage });
  await writeFile(join(f.stateDir, file), written);
  const before = await contents(f.stateDir);
  await expect(repairBoxTls(f)).rejects.toMatchObject({ code: "setup.not_ready" });
  expect(await contents(f.stateDir)).toEqual(before);
});

it.each([
  ["signer", "nameConstraints", "2.5.29.30"],
  ["signer", "keyUsage", "2.5.29.15"],
  ["root", "keyUsage", "2.5.29.15"],
])("requires new trust when the %s lacks %s", async (role, extension, oid) => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls", "server.pem"));
  const ca = forge.pki.certificateFromPem(role === "root" ? material.caCertPem : material.caKeyPem);
  ca.setExtensions(ca.extensions.filter((entry) => entry.name !== extension && entry.id !== oid));
  ca.sign(keys.privateKey, forge.md.sha256.create());
  const pem = forge.pki.certificateToPem(ca);
  if (role === "root") await writeFile(join(f.stateDir, "tls", "ca.crt"), pem);
  else
    await writeFile(
      join(f.stateDir, "tls", "ca.key"),
      pem + forge.pki.privateKeyToPem(otherKeys.privateKey),
    );
  expect(await inspectBoxTls(f)).toMatchObject({
    state: "repair-required",
    trust: "new-required",
    caAvailable: false,
  });
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "new-required" });
});

it("requires new trust when the retained CA cannot be the issuer used by the box signer", async () => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls", "server.pem"));
  const ca = forge.pki.certificateFromPem(material.caCertPem);
  ca.setSubject([{ name: "commonName", value: "different-authority" }]);
  ca.setIssuer([{ name: "commonName", value: "different-authority" }]);
  ca.sign(keys.privateKey, forge.md.sha256.create());
  await writeFile(join(f.stateDir, "tls", "ca.crt"), forge.pki.certificateToPem(ca));
  expect(await inspectBoxTls(f)).toMatchObject({ state: "repair-required", trust: "new-required" });
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "new-required" });
  await validInstalled(f.stateDir, await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8"));
});

it.each(["ca.crt", "ca.key", "secrets.env", "repair"])(
  "initialization preserves retained %s instead of treating a lost server key as a new box",
  async (retained) => {
    const f = await fixture(null);
    await rm(join(f.stateDir, "secrets.env"));
    const path =
      retained === "secrets.env" ? join(f.stateDir, retained) : join(f.stateDir, "tls", retained);
    if (retained === "repair") await mkdir(path);
    const saved = retained === "repair" ? join(path, "ca.key") : path;
    await writeFile(saved, "original retained bytes");
    await expect(ensureBoxSecrets(f)).rejects.toMatchObject({ code: "setup.not_ready" });
    expect(await readFile(saved, "utf8")).toBe("original retained bytes");
    for (const name of pemNames.filter((name) => name !== retained))
      await expect(stat(join(f.stateDir, "tls", name))).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("an ordinary leaf reissue refuses to overtake an interrupted guided replacement", async () => {
  const f = await fixture();
  await writeFile(join(f.stateDir, "tls/server.pem"), "damaged leaf");
  const original = faults.rename.getMockImplementation()!;
  faults.rename.mockImplementation(async (from, to) => {
    if (to === join(f.stateDir, "tls", "server.pem"))
      throw Object.assign(new Error("interrupted key rename"), { code: "EIO" });
    return original(from, to);
  });
  try {
    await expect(repairBoxTls(f)).rejects.toBeDefined();
  } finally {
    faults.rename.mockImplementation(original);
  }
  const before = await readFile(join(f.stateDir, "tls", "server.pem"));
  await expect(reissueBoxLeaf(f)).rejects.toMatchObject({ code: "setup.not_ready" });
  expect(await readFile(join(f.stateDir, "tls", "server.pem"))).toEqual(before);
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy" });
});

it("serializes simultaneous first initialization without mixed secrets or TLS files", async () => {
  const f = await fixture(null);
  await rm(join(f.stateDir, "secrets.env"));
  const mint = vi.fn((options: Parameters<typeof mintSelfSignedServerCert>[0]) => {
    const generated = [keys, otherKeys, leafKeys].values();
    return mintSelfSignedServerCert({ ...options, keypair: () => generated.next().value! });
  });
  const makeKeyRing = vi.fn(() => ({ key: "A".repeat(43) + "=", version: 1 }));
  const results = await Promise.allSettled([
    ensureBoxSecrets({ ...f, mint, makeKeyRing }),
    ensureBoxSecrets({ ...f, mint, makeKeyRing }),
  ]);
  expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(results[0]).toEqual(results[1]);
  expect(mint).toHaveBeenCalledTimes(1);
  expect(makeKeyRing).toHaveBeenCalledTimes(1);
  await validInstalled(f.stateDir, await readFile(join(f.stateDir, "tls", "ca.crt"), "utf8"));
});

it.each(["oversize", "directory", "unreadable"])(
  "refuses %s TLS material instead of treating it as missing",
  async (damage) => {
    const f = await fixture();
    const path = join(f.stateDir, "tls", "server.pem");
    if (damage === "oversize") await writeFile(path, Buffer.alloc(131073, 65));
    if (damage === "directory") {
      await rm(path);
      await mkdir(path);
    }
    const original = faults.open.getMockImplementation()!;
    if (damage === "unreadable")
      faults.open.mockImplementation(async (file, ...args) => {
        if (file === path) throw Object.assign(new Error("not readable"), { code: "EACCES" });
        return original(file, ...args);
      });
    try {
      expect(await inspectBoxTls(f)).toEqual({
        state: "refused",
        trust: "new-required",
        caAvailable: false,
      });
      await expect(repairBoxTls(f)).rejects.toBeDefined();
    } finally {
      faults.open.mockImplementation(original);
    }
    await expect(stat(join(f.stateDir, "tls", "repair"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  },
);

it.each([
  {},
  { operation: "../../outside", complete: false, trust: "retained" },
  { operation: "a".repeat(36), complete: "yes", trust: "retained" },
  { operation: "a".repeat(36), complete: false, trust: "other" },
])("refuses an invalid pending repair reference %#", async (record) => {
  const f = await fixture();
  const before = await contents(f.stateDir);
  await mkdir(join(f.stateDir, "flows/tls-repair"), { recursive: true });
  await writeFile(join(f.stateDir, "flows/tls-repair/record.json"), JSON.stringify(record));
  expect(await inspectBoxTls(f)).toEqual({
    state: "refused",
    trust: "new-required",
    caAvailable: false,
  });
  await expect(repairBoxTls(f)).rejects.toMatchObject({ code: "setup.not_ready" });
  expect(await contents(f.stateDir)).toEqual(before);
});

it("returns only connection facts and the public CA identity", async () => {
  const f = await fixture();
  const certificate = new X509Certificate(material.caCertPem);
  expect(await inspectBoxTls(f)).toEqual({
    state: "healthy",
    trust: "retained",
    caAvailable: true,
    fingerprint: certificate.fingerprint256,
    certificateName: certificate.subject.slice(3),
  });
});

it.each(["address", "leaf-expiry"])(
  "resumes its reserved authority after a %s change",
  async (change) => {
    const f = await fixture(null);
    const original = faults.rename.getMockImplementation()!;
    let markers = 0;
    faults.rename.mockImplementation(async (from, to) => {
      if (to === join(f.stateDir, "flows/tls-repair/record.json") && ++markers === 2)
        throw Object.assign(new Error("completion interrupted"), { code: "EIO" });
      return original(from, to);
    });
    try {
      await expect(repairBoxTls(f)).rejects.toBeDefined();
    } finally {
      faults.rename.mockImplementation(original);
    }
    await archive(f.stateDir);
    const saved = JSON.parse(
      await readFile(join(f.stateDir, "flows/tls-repair/candidate.json"), "utf8"),
    );
    if (change === "leaf-expiry") {
      saved.serverCertPem = leafExpiresAt(
        saved.serverCertPem,
        saved.caKeyPem,
        new Date(now.getTime() + 86400000),
      );
      await writeFile(join(f.stateDir, "flows/tls-repair/candidate.json"), JSON.stringify(saved));
    }
    const resumed = {
      ...f,
      listIpv4: () => (change === "address" ? ["192.168.1.99"] : f.listIpv4()),
      now: () => (change === "leaf-expiry" ? new Date(now.getTime() + 2 * 86400000) : now),
    };
    expect(await repairBoxTls(resumed)).toMatchObject({ state: "healthy", trust: "new-required" });
    expect(await readFile(join(f.stateDir, "tls/ca.crt"), "utf8")).toBe(saved.caCertPem);
    expect(await readFile(join(f.stateDir, "tls/ca.key"), "utf8")).toBe(saved.caKeyPem);
    const leaf = new X509Certificate(await readFile(join(f.stateDir, "tls/server.pem")));
    expect(await tlsSetMatches(f.stateDir)).toBe(true);
    if (change === "address") expect(leaf.checkIP("192.168.1.99")).toBe("192.168.1.99");
    else expect(Date.parse(leaf.validTo)).toBeGreaterThan(resumed.now().getTime());
    expect(await readdir(join(f.stateDir, "tls/repair"))).toEqual(["manifest.json"]);
    await expect(ensureBoxSecrets(resumed)).resolves.toMatchObject({
      certFile: join(f.stateDir, "tls/server.pem"),
    });
  },
);

it("keeps its record and private candidate in the repair flow", async () => {
  const f = await fixture(null);
  await repairBoxTls(f);
  const flow = join(f.stateDir, "flows/tls-repair");
  const record = JSON.parse(await readFile(join(flow, "record.json"), "utf8"));
  expect(record).toMatchObject({ complete: true, trust: "new-required" });
  const candidate = JSON.parse(await readFile(join(flow, "candidate.json"), "utf8"));
  expect(candidate.caCertPem).toBe(await readFile(join(f.stateDir, "tls/ca.crt"), "utf8"));
  expect((await stat(flow)).mode & 0o777).toBe(0o700);
  expect((await stat(join(flow, "candidate.json"))).mode & 0o777).toBe(0o600);
});

it("a second repair keeps only its own old files in the fixed archive", async () => {
  const f = await fixture(null);
  await repairBoxTls(f);
  const first = await contents(f.stateDir);
  await writeFile(join(f.stateDir, "tls/server.pem"), "second repair's damaged leaf");
  await rm(join(f.stateDir, "tls/ca.key"));
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "new-required" });
  expect(await readFile(join(f.stateDir, "tls/ca.crt"))).not.toEqual(first["ca.crt"]);
  const saved = join(f.stateDir, "tls/repair");
  expect(await readFile(join(saved, "ca.crt"))).toEqual(first["ca.crt"]);
  expect(await readFile(join(saved, "server.pem"), "utf8")).toBe("second repair's damaged leaf");
  expect(await readdir(saved)).not.toContain("candidate.json");
  expect(await readdir(join(f.stateDir, "tls"))).toEqual([
    "ca.crt",
    "ca.key",
    "previous-certificate.json",
    "repair",
    "server.pem",
  ]);
});

it("a repair after a reset replaces the kept archive without its old record", async () => {
  const f = await fixture(null);
  await repairBoxTls(f);
  await rm(join(f.stateDir, "flows"), { recursive: true, force: true });
  await writeFile(join(f.stateDir, "tls/server.pem"), "damaged after reset");
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "retained" });
  expect(await readFile(join(f.stateDir, "tls/repair/server.pem"), "utf8")).toBe(
    "damaged after reset",
  );
});

it("ends a finished healthy repair and keeps an unfinished or unhealthy repair", async () => {
  const f = await fixture(null);
  await repairBoxTls(f);
  const path = join(f.stateDir, "flows/tls-repair/record.json");
  const record = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...record, complete: false }));
  await tlsRepair.endFinishedTlsRepair(f.stateDir);
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ ...record, complete: false });
  await stat(join(f.stateDir, "tls/repair"));
  await writeFile(path, JSON.stringify(record));
  const leaf = join(f.stateDir, "tls/server.pem");
  const saved = await readFile(leaf);
  await writeFile(leaf, "unhealthy");
  await tlsRepair.endFinishedTlsRepair(f.stateDir);
  await stat(path);
  await writeFile(leaf, saved);
  await tlsRepair.endFinishedTlsRepair(f.stateDir);
  await expect(stat(join(f.stateDir, "tls/repair"))).rejects.toMatchObject({ code: "ENOENT" });
  await expect(stat(join(f.stateDir, "flows/tls-repair"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await readdir(join(f.stateDir, "scratch"))).toEqual([]);
});

it("ends the kept archive after a reset removed a healthy repair's record", async () => {
  const f = await fixture(null);
  await repairBoxTls(f);
  await rm(join(f.stateDir, "flows"), { recursive: true, force: true });
  await tlsRepair.endFinishedTlsRepair(f.stateDir);
  await expect(stat(join(f.stateDir, "tls/repair"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await inspectBoxTls(f)).toMatchObject({ state: "healthy" });
});

it("the first repair deletes every retired certificate file and older repair key", async () => {
  const f = await fixture();
  await rm(join(f.stateDir, "tls/server.pem"));
  const retired = [
    "server.crt",
    "server.key",
    "server.crt.previous",
    "repair-pending.json",
    "repair-archive",
  ];
  for (const name of retired.slice(0, 4))
    await writeFile(join(f.stateDir, "tls", name), "old private material");
  await mkdir(join(f.stateDir, "tls/repair-archive/old-operation"), { recursive: true });
  await writeFile(
    join(f.stateDir, "tls/repair-archive/old-operation/ca.key"),
    "older authority key",
  );
  expect(await repairBoxTls(f)).toMatchObject({ state: "healthy", trust: "retained" });
  for (const name of retired)
    await expect(stat(join(f.stateDir, "tls", name))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(f.stateDir, "tls/ca.crt"), "utf8")).toBe(material.caCertPem);
});

it("flushes newly created flow parents before publishing its first record", async () => {
  const f = await fixture(null);
  await rm(join(f.stateDir, "flows"), { recursive: true });
  const events = await syncsAndRenames(faults, () => repairBoxTls(f));
  const created = events.indexOf(`mkdir ${join(f.stateDir, "flows/tls-repair")}`);
  const published = events.findIndex(
    (event) => event.startsWith("rename ") && event.endsWith("/record.json"),
  );
  expect(created).toBeGreaterThanOrEqual(0);
  for (const parent of [f.stateDir, join(f.stateDir, "flows")]) {
    const synced = events.indexOf(`sync ${parent}`, created);
    expect(synced).toBeGreaterThan(created);
    expect(synced).toBeLessThan(published);
  }
});
