import { generateKeyPairSync } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server } from "node:https";
import { rootCertificates } from "node:tls";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import forge from "node-forge";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { LookupFunction } from "node:net";
import { FileState } from "./state.js";
import { createServerTrustingFetch } from "./server-ca.js";

const extraPublicRoots = vi.hoisted((): string[] => []);
vi.mock("node:tls", async (original) => {
  const actual = await original<typeof import("node:tls")>();
  return {
    ...actual,
    get rootCertificates() {
      return [...actual.rootCertificates, ...extraPublicRoots];
    },
  };
});

/** A 2048-bit RSA key pair from Node's native generator; forge's own takes seconds on a busy runner. */
function rsaKeys(): { publicKey: forge.pki.rsa.PublicKey; privateKey: forge.pki.rsa.PrivateKey } {
  const pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    publicKey: forge.pki.publicKeyFromPem(pair.publicKey),
    privateKey: forge.pki.privateKeyFromPem(pair.privateKey),
  };
}

/** A CA + a leaf for `localhost`/`127.0.0.1` (and `dnsName` when given), returned as PEMs and a
 * usable key. */
function mintCa(
  leafCn: string,
  dnsName?: string,
  withIntermediate = false,
  caName = "test-ca",
): { caPem: string; serverKeyPem: string; serverCertPem: string } {
  const caKeys = rsaKeys();
  const ca = forge.pki.createCertificate();
  ca.publicKey = caKeys.publicKey;
  ca.serialNumber = "01";
  ca.validity.notBefore = new Date(2026, 0, 1);
  ca.validity.notAfter = new Date(2030, 0, 1);
  ca.setSubject([{ name: "commonName", value: caName }]);
  ca.setIssuer([{ name: "commonName", value: caName }]);
  ca.setExtensions([
    { name: "basicConstraints", cA: true },
    { name: "keyUsage", keyCertSign: true, digitalSignature: true },
  ]);
  ca.sign(caKeys.privateKey, forge.md.sha256.create());

  const signingKeys = withIntermediate ? rsaKeys() : caKeys;
  const issuerName = withIntermediate ? "test-intermediate" : caName;
  let chain = "";
  if (withIntermediate) {
    const intermediate = forge.pki.certificateFromPem(forge.pki.certificateToPem(ca));
    intermediate.publicKey = signingKeys.publicKey;
    intermediate.serialNumber = "03";
    intermediate.setSubject([{ name: "commonName", value: issuerName }]);
    intermediate.sign(caKeys.privateKey, forge.md.sha256.create());
    chain = forge.pki.certificateToPem(intermediate);
  }

  const serverKeys = rsaKeys();
  const leaf = forge.pki.createCertificate();
  leaf.publicKey = serverKeys.publicKey;
  leaf.serialNumber = "02";
  leaf.validity.notBefore = new Date(2026, 0, 1);
  leaf.validity.notAfter = new Date(2030, 0, 1);
  leaf.setSubject([{ name: "commonName", value: leafCn }]);
  leaf.setIssuer([{ name: "commonName", value: issuerName }]);
  leaf.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "extKeyUsage", serverAuth: true },
    {
      name: "subjectAltName",
      altNames: [
        { type: 2, value: "localhost" },
        ...(dnsName === undefined ? [] : [{ type: 2, value: dnsName }]),
        { type: 7, ip: "127.0.0.1" },
      ],
    },
  ]);
  leaf.sign(signingKeys.privateKey, forge.md.sha256.create());

  return {
    caPem: forge.pki.certificateToPem(ca).replaceAll("\r\n", "\n"),
    serverKeyPem: forge.pki.privateKeyToPem(serverKeys.privateKey),
    serverCertPem: forge.pki.certificateToPem(leaf) + chain,
  };
}

function startHttps(material: {
  serverKeyPem: string;
  serverCertPem: string;
}): Promise<{ server: Server; origin: string }> {
  return new Promise((resolve) => {
    const server = createServer(
      { key: material.serverKeyPem, cert: material.serverCertPem },
      (_req, res) => {
        res.writeHead(200);
        res.end("ok");
      },
    );
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, origin: `https://localhost:${port}` });
    });
  });
}

/** A caEndpointFetch stub. `pem` is a fixed string or a getter (for rotation, where the served CA
 * changes over the test); `status` overrides the 200 for the error-path cases. Records every URL. */
function caResponder(
  pem: string | (() => string),
  opts: { status?: number } = {},
): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const body = typeof pem === "function" ? pem() : pem;
    return new Response(body, { status: opts.status ?? 200 });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const HOUR = 60 * 60 * 1000;
const BOX_NAME = "box-1.waitron.local";

/** Answers every name with this machine, so a test can reach its server by a name off loopback. */
const toThisMachine: LookupFunction = (_host, options, callback) => {
  if (options.all === true) callback(null, [{ address: "127.0.0.1", family: 4 }]);
  else callback(null, "127.0.0.1", 4);
};

describe("createServerTrustingFetch", () => {
  let stateDir: string;
  const servers: Server[] = [];
  const stateDirs: string[] = [];
  const makeStateDir = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), "print-agent-ca-"));
    stateDirs.push(dir);
    return dir;
  };
  const savedAuthorities = async (): Promise<string[]> =>
    (await readFile(join(stateDir, "server-ca.crt"), "utf8"))
      .split(/(?<=-----END CERTIFICATE-----)/)
      .map((pem) => pem.trim())
      .filter((pem) => pem !== "");
  /** A server at `BOX_NAME` presenting that authority's certificate. */
  const serveByName = async (material: ReturnType<typeof mintCa>): Promise<string> => {
    const { server, origin } = await startHttps(material);
    servers.push(server);
    return origin.replace("localhost", BOX_NAME);
  };
  beforeEach(async () => {
    stateDir = await makeStateDir();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const s of servers) s?.close();
    servers.length = 0;
    for (const dir of stateDirs) await rm(dir, { recursive: true, force: true });
    stateDirs.length = 0;
  });

  it("uses the saved box for trust and replaces it immediately when setup changes", async () => {
    const state = new FileState(stateDir);
    const first = mintCa("localhost", BOX_NAME);
    const second = mintCa("localhost", "second.local");
    const firstUrl = await serveByName(first);
    const secondUrl = (await serveByName(second)).replace(BOX_NAME, "second.local");
    let pem = first.caPem;
    const responder = caResponder(() => pem);
    const trusting = await createServerTrustingFetch({
      serverUrl: undefined,
      stateDir,
      lookup: toThisMachine,
      caEndpointFetch: responder.fetch,
    });

    await state.writeConfig({ serverUrl: firstUrl, name: "Kitchen" });
    expect((await trusting(firstUrl.replace(BOX_NAME, "127.0.0.1"))).status).toBe(200);
    const restarted = await createServerTrustingFetch({
      serverUrl: undefined,
      stateDir,
      caEndpointFetch: caResponder("", { status: 503 }).fetch,
    });
    expect((await restarted(firstUrl.replace(BOX_NAME, "127.0.0.1"))).status).toBe(200);
    pem = second.caPem;
    await state.writeConfig({ serverUrl: secondUrl, name: "Kitchen" });
    expect((await trusting(secondUrl)).status).toBe(200);
    await expect(trusting(firstUrl.replace(BOX_NAME, "127.0.0.1"))).rejects.toThrow();
    expect(responder.calls).toEqual([`http://${BOX_NAME}/ca.crt`, "http://second.local/ca.crt"]);
    expect(await savedAuthorities()).toEqual([second.caPem.trim()]);
  });

  it("without the box CA, a request to the self-signed server fails verification (the bug this fixes)", async () => {
    const material = mintCa("localhost");
    const { server, origin } = await startHttps(material);
    servers.push(server);
    // The negative control: the endpoint hands back an unrelated CA, so verification must fail.
    const unrelated = mintCa("localhost").caPem;
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: caResponder(unrelated).fetch,
    });
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
  });

  it("verifies a served chain against the root fetched from /ca.crt", async () => {
    const material = mintCa("localhost", undefined, true);
    const { server, origin } = await startHttps(material);
    servers.push(server);
    const responder = caResponder(material.caPem);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
    });
    const res = await trusting(`${origin}/x`);
    expect(res.status).toBe(200);
    expect(responder.calls).toEqual(["http://localhost/ca.crt"]);
    expect(await readFile(join(stateDir, "server-ca.crt"), "utf8")).toBe(material.caPem);
  });

  it("reaches a .local name through its lookup and still checks the certificate against that name", async () => {
    const lookup = vi.fn<LookupFunction>((_host, options, callback) => {
      if (options.all === true) callback(null, [{ address: "127.0.0.1", family: 4 }]);
      else callback(null, "127.0.0.1", 4);
    });
    const named = mintCa("box-1.waitron.local", "box-1.waitron.local");
    const { server, origin } = await startHttps(named);
    servers.push(server);
    const boxOrigin = origin.replace("localhost", "box-1.waitron.local");
    const trusting = await createServerTrustingFetch({
      serverUrl: boxOrigin,
      stateDir,
      caEndpointFetch: caResponder(named.caPem).fetch,
      lookup,
    });
    const res = await trusting(`${boxOrigin}/x`);
    expect(res.status).toBe(200);
    expect(lookup.mock.calls[0]?.[0]).toBe("box-1.waitron.local");

    // The same address with a certificate for another name: valid for 127.0.0.1, wrong for the name.
    const other = mintCa("other.waitron.local", "other.waitron.local");
    const otherServer = await startHttps(other);
    servers.push(otherServer.server);
    const otherOrigin = otherServer.origin.replace("localhost", "box-1.waitron.local");
    const otherTrusting = await createServerTrustingFetch({
      serverUrl: otherOrigin,
      stateDir: await makeStateDir(),
      caEndpointFetch: caResponder(other.caPem).fetch,
      lookup,
    });
    await expect(otherTrusting(`${otherOrigin}/x`)).rejects.toMatchObject({
      cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" },
    });
  });

  it("rejects a server whose CA was not fetched (verification stays on, not accept-all)", async () => {
    const boxMaterial = mintCa("localhost");
    const otherServer = mintCa("localhost"); // a different CA, not fetched
    const { server, origin } = await startHttps(otherServer);
    servers.push(server);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: caResponder(boxMaterial.caPem).fetch,
    });
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    expect(rootCertificates.length).toBeGreaterThan(0); // guards the spread source exists
  });

  it("on a verification failure, refetches the CA and retries once when it changed (rotation)", async () => {
    // Boot serves the OLD CA, so the new one can only come from the question asked after the refusal.
    const oldMaterial = mintCa("localhost");
    await writeFile(join(stateDir, "server-ca.crt"), oldMaterial.caPem, { mode: 0o644 });
    const newMaterial = mintCa("localhost");
    const { server, origin } = await startHttps(newMaterial);
    servers.push(server);
    let clock = 0;
    let served = oldMaterial.caPem; // the box is not reimaged yet
    const responder = caResponder(() => served);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
      now: () => clock,
    });
    clock = 60 * 60 * 1000 + 1; // the box is reimaged and now serves the new CA
    served = newMaterial.caPem;
    const res = await trusting(`${origin}/x`);
    expect(res.status).toBe(200);
    // boot fetch (old, no change) + one refetch on the verify failure (new).
    expect(responder.calls.length).toBe(2);
  });

  it("trusts a CA that changed seconds after its last look, ten seconds after that look", async () => {
    // A restore gives the box back the venue's old certificate while the agent runs.
    const temporary = mintCa("localhost");
    await writeFile(join(stateDir, "server-ca.crt"), temporary.caPem, { mode: 0o644 });
    const restored = mintCa("localhost");
    const { server, origin } = await startHttps(restored);
    servers.push(server);
    let clock = 0;
    let served = temporary.caPem;
    const responder = caResponder(() => served);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
      now: () => clock,
    });
    served = restored.caPem;
    clock = 9_999;
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    expect(responder.calls.length).toBe(1);
    clock = 10_000;
    expect((await trusting(`${origin}/x`)).status).toBe(200);
    expect(responder.calls.length).toBe(2);
    expect(await savedAuthorities()).toEqual([restored.caPem.trim(), temporary.caPem.trim()]);
  });

  it("recovers ten seconds after a failed fetch at start with an outdated CA pinned", async () => {
    await writeFile(join(stateDir, "server-ca.crt"), mintCa("localhost").caPem, { mode: 0o644 });
    const restored = mintCa("localhost");
    const { server, origin } = await startHttps(restored);
    servers.push(server);
    let clock = 0;
    let fetches = 0;
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: (async () => {
        fetches += 1;
        if (fetches === 1) throw new TypeError("fetch failed"); // the box is still starting
        return new Response(restored.caPem);
      }) as typeof fetch,
      now: () => clock,
    });
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    clock = 10_000;
    expect((await trusting(`${origin}/x`)).status).toBe(200);
    expect(fetches).toBe(2);
  });

  it("keeps refusing a server whose certificate is not from the box's CA, however often it is tried", async () => {
    const box = mintCa("localhost");
    await writeFile(join(stateDir, "server-ca.crt"), box.caPem, { mode: 0o644 });
    const { server, origin } = await startHttps(mintCa("localhost"));
    servers.push(server);
    let clock = 0;
    const responder = caResponder(box.caPem);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
      now: () => clock,
    });
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      clock = attempt * 10_000;
      await expect(trusting(`${origin}/x`)).rejects.toMatchObject({
        cause: { code: expect.stringMatching(/SIGNATURE|CERT/) },
      });
      expect(responder.calls.length).toBe(attempt + 1); // the CA was asked for again each time
      expect(await readFile(join(stateDir, "server-ca.crt"), "utf8")).toBe(box.caPem);
    }
  });

  it("never asks for the CA more than once in ten seconds, polled every two or several at once", async () => {
    const { server, origin } = await startHttps(mintCa("localhost"));
    servers.push(server);
    let clock = 0;
    const askedAt: number[] = [];
    const unrelated = mintCa("localhost").caPem;
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: (async () => {
        askedAt.push(clock);
        return new Response(unrelated);
      }) as typeof fetch,
      now: () => clock,
    });
    for (clock = 2_000; clock <= 30_000; clock += 2_000) {
      const tries = await Promise.allSettled([1, 2, 3].map(() => trusting(`${origin}/x`)));
      expect(tries.map((t) => t.status)).toEqual(["rejected", "rejected", "rejected"]);
    }
    expect(askedAt).toEqual([0, 10_000, 20_000, 30_000]);
  });

  it("throttles the refetch to at most once per hour", async () => {
    const origin = await serveByName(mintCa(BOX_NAME, BOX_NAME));
    // The clock must ADVANCE between boot and the first failure, or boot's own refresh() would
    // throttle the post-failure refetch away too.
    let clock = 0;
    const responder = caResponder(mintCa("localhost").caPem);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
      lookup: toThisMachine,
      now: () => clock,
    });
    clock = 60 * 60 * 1000 + 1; // past the hour, so the next failure is allowed to refetch
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    clock += HOUR - 1;
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    // boot fetch (clock=0) + one refetch on the first failure; the second is inside the hour → no fetch.
    expect(responder.calls.length).toBe(2);
  });

  it("throttles the refetch on elapsed time by default, whatever the wall clock does", async () => {
    const origin = await serveByName(mintCa(BOX_NAME, BOX_NAME));
    const responder = caResponder(mintCa("localhost").caPem);
    const hour = 60 * 60 * 1000;
    let steady = 0;
    let wall = 400 * 86_400_000;
    vi.spyOn(performance, "now").mockImplementation(() => steady);
    vi.spyOn(Date, "now").mockImplementation(() => wall);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: responder.fetch,
      lookup: toThisMachine,
    });
    steady = hour - 1;
    for (const stepped of [0, 800 * 86_400_000]) {
      wall = stepped;
      await expect(trusting(`${origin}/x`)).rejects.toThrow();
      expect(responder.calls.length).toBe(1);
    }
    steady = hour;
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    expect(responder.calls.length).toBe(2);
  });

  describe("how soon it looks again once it holds an authority", () => {
    /** The clock times at which an agent of that server address asks for the CA, when every request
     * fails verification. */
    const looks = async (serverUrl: string, tryAt: number[]): Promise<number[]> => {
      await writeFile(join(stateDir, "server-ca.crt"), mintCa("localhost").caPem);
      let clock = 0;
      const askedAt: number[] = [];
      const trusting = await createServerTrustingFetch({
        serverUrl,
        stateDir,
        fetch: (async () => {
          throw new TypeError("fetch failed", {
            cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" },
          });
        }) as typeof fetch,
        caEndpointFetch: (async () => {
          askedAt.push(clock);
          return new Response("none", { status: 404 });
        }) as typeof fetch,
        now: () => clock,
      });
      for (clock of tryAt) await expect(trusting(`${serverUrl}/x`)).rejects.toThrow();
      return askedAt;
    };

    it.each([
      "https://127.0.0.1",
      "https://127.0.0.1:8443",
      "https://127.8.9.10",
      "https://localhost",
      "https://LOCALHOST:8443",
      "https://[::1]",
      "https://[::1]:8443",
      "https://localhost.",
      "https://[::ffff:127.0.0.1]",
    ])("the box's own agent, at %s, looks after ten seconds", async (serverUrl) => {
      expect(await looks(serverUrl, [9_999, 10_000, 19_999, 20_000])).toEqual([0, 10_000, 20_000]);
    });

    it.each([
      "https://192.168.1.20",
      `https://${BOX_NAME}`,
      "https://127.example.com",
      "https://localhost.example.com",
      "https://[fd00::1]",
    ])("another computer's agent, at %s, looks after an hour", async (serverUrl) => {
      expect(await looks(serverUrl, [10_000, HOUR - 1, HOUR, HOUR + 10_000])).toEqual([0, HOUR]);
    });
  });

  describe("the authority it had, beside a new one", () => {
    const venue = mintCa(BOX_NAME, BOX_NAME);
    const temporary = mintCa(BOX_NAME, BOX_NAME);
    const third = mintCa(BOX_NAME, BOX_NAME);
    let venueUrl: string;
    let temporaryUrl: string;
    let thirdUrl: string;
    let clock: number;
    let served: string;
    let asked: number;
    let tries: number;
    beforeEach(async () => {
      [venueUrl, temporaryUrl, thirdUrl] = [
        `${await serveByName(venue)}/x`,
        `${await serveByName(temporary)}/x`,
        `${await serveByName(third)}/x`,
      ];
      [clock, served, asked, tries] = [0, venue.caPem, 0, 0];
      await writeFile(join(stateDir, "server-ca.crt"), venue.caPem);
    });
    /** An agent on another computer. */
    const start = (caEndpointFetch?: typeof fetch): Promise<typeof fetch> =>
      createServerTrustingFetch({
        serverUrl: `https://${BOX_NAME}`,
        stateDir,
        fetch: ((input, init) => {
          tries += 1;
          return fetch(input, init);
        }) as typeof fetch,
        caEndpointFetch:
          caEndpointFetch ??
          ((async () => {
            asked += 1;
            return new Response(served);
          }) as typeof fetch),
        now: () => clock,
        lookup: toThisMachine,
      });
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const pems = (...materials: { caPem: string }[]): string[] =>
      materials.map((m) => m.caPem.trim());
    /** An agent that has gone over to the temporary authority after an hour. */
    const startThenTemporary = async (): Promise<typeof fetch> => {
      const trusting = await start();
      expect((await trusting(venueUrl)).status).toBe(200);
      served = temporary.caPem;
      clock = HOUR;
      expect((await trusting(temporaryUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      return trusting;
    };

    it("works at once when the venue's certificate comes back, then refuses the temporary one", async () => {
      const trusting = await startThenTemporary();
      expect((await trusting(temporaryUrl)).status).toBe(200);
      served = venue.caPem;
      clock += 1_000;
      expect((await trusting(venueUrl)).status).toBe(200);
      expect(asked).toBe(2); // at start and at the hour
      expect(await savedAuthorities()).toEqual(pems(venue));
      await expect(trusting(temporaryUrl)).rejects.toThrow();
      expect((await trusting(venueUrl)).status).toBe(200);
    });

    it("keeps both over a restart, with the box's CA page down", async () => {
      await startThenTemporary();
      expect((await (await start(down))(temporaryUrl)).status).toBe(200);
      const restarted = await start(down);
      expect((await restarted(venueUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(venue));
      await expect(restarted(temporaryUrl)).rejects.toThrow();
    });

    it("keeps the two that last answered when a third answers", async () => {
      const trusting = await startThenTemporary();
      served = third.caPem;
      clock += HOUR;
      expect((await trusting(thirdUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(third, temporary));
      await expect(trusting(venueUrl)).rejects.toThrow();
      expect((await trusting(temporaryUrl)).status).toBe(200);
    });

    it("forgets neither for an offered authority that does not answer", async () => {
      const trusting = await startThenTemporary();
      served = third.caPem;
      clock += HOUR;
      tries = 0;
      await expect(trusting((await serveByName(mintCa(BOX_NAME))) + "/x")).rejects.toThrow();
      expect(tries).toBe(3); // each of the two, then the offered one
      expect(asked).toBe(3);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      expect((await trusting(venueUrl)).status).toBe(200);
      await expect(trusting(thirdUrl)).rejects.toThrow(); // the venue's answered, so the offer is gone
    });

    it("uses an authority offered at start once the one it had is refused", async () => {
      served = temporary.caPem;
      const trusting = await start();
      expect((await trusting(temporaryUrl)).status).toBe(200);
      expect(asked).toBe(1);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
    });

    it("drops an authority offered at start when the one it had answers", async () => {
      served = temporary.caPem;
      const trusting = await start();
      expect((await trusting(venueUrl)).status).toBe(200);
      await expect(trusting(temporaryUrl)).rejects.toThrow();
      expect(await savedAuthorities()).toEqual(pems(venue));
    });

    it("changes nothing while a server with a public certificate answers", async () => {
      await startThenTemporary();
      const publicRoot = mintCa(BOX_NAME, BOX_NAME, false, "public root");
      extraPublicRoots.push(publicRoot.caPem);
      onTestFinished(() => void extraPublicRoots.pop());
      const publicUrl = `${await serveByName(publicRoot)}/x`;
      const trusting = await start(down);
      tries = 0;
      expect((await trusting(publicUrl)).status).toBe(200);
      expect(tries).toBe(1);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      expect((await trusting(temporaryUrl)).status).toBe(200);
      expect((await trusting(venueUrl)).status).toBe(200);
    });

    it("waits for a look at start that is still out, rather than failing", async () => {
      let answer: (response: Response) => void;
      let looks = 0;
      const trusting = await createServerTrustingFetch({
        serverUrl: `https://${BOX_NAME}`,
        stateDir,
        fetch: (async (input, init) => {
          try {
            return await fetch(input, init);
          } catch (error) {
            // Answers only after the refusal has reached the agent.
            setImmediate(() => answer(new Response(temporary.caPem)));
            throw error;
          }
        }) as typeof fetch,
        caEndpointFetch: (() => {
          looks += 1;
          return new Promise<Response>((resolve) => (answer = resolve));
        }) as typeof fetch,
        now: () => clock,
        lookup: toThisMachine,
      });
      expect((await trusting(temporaryUrl)).status).toBe(200);
      expect(looks).toBe(1);
    });

    it.each(["the temporary one", "the venue's"])(
      "passes on a failure that is not about trust, met with %s, and changes nothing",
      async (which) => {
        await startThenTemporary();
        let tried = 0;
        const trusting = await createServerTrustingFetch({
          serverUrl: `https://${BOX_NAME}`,
          stateDir,
          fetch: (async () => {
            tried += 1;
            const code =
              which === "the venue's" && tried === 1
                ? "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
                : "ECONNRESET";
            throw new TypeError("fetch failed", { cause: { code } });
          }) as typeof fetch,
          caEndpointFetch: down,
          lookup: toThisMachine,
        });
        await expect(trusting(venueUrl)).rejects.toMatchObject({ cause: { code: "ECONNRESET" } });
        expect(tried).toBe(which === "the venue's" ? 2 : 1);
        expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      },
    );

    it("settles on the venue's authority when several requests meet it at once", async () => {
      const trusting = await startThenTemporary();
      const answers = await Promise.all([1, 2, 3].map(() => trusting(venueUrl)));
      expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
      expect(await savedAuthorities()).toEqual(pems(venue));
      expect((await trusting(venueUrl)).status).toBe(200);
    });

    it("answers a request refused before another request moved to a third authority", async () => {
      await startThenTemporary();
      let release = (): void => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      served = third.caPem;
      const trusting = await createServerTrustingFetch({
        serverUrl: `https://${BOX_NAME}`,
        stateDir,
        fetch: (async (input, init) => {
          try {
            return await fetch(input, init);
          } catch (error) {
            if (String(input).endsWith("?slow")) await held;
            throw error;
          }
        }) as typeof fetch,
        caEndpointFetch: (async () => new Response(served)) as typeof fetch,
        now: () => clock,
        lookup: toThisMachine,
      });
      const slow = trusting(`${thirdUrl}?slow`);
      expect((await trusting(thirdUrl)).status).toBe(200);
      release();
      expect((await slow).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(third, temporary));
    });

    it("answers a request that was about to use an authority another request dropped", async () => {
      await startThenTemporary();
      let release = (): void => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const trusting = await createServerTrustingFetch({
        serverUrl: `https://${BOX_NAME}`,
        stateDir,
        fetch: (async (input, init) => {
          if (String(input).endsWith("?slow")) await held;
          return fetch(input, init);
        }) as typeof fetch,
        caEndpointFetch: down,
        lookup: toThisMachine,
      });
      const slow = trusting(`${venueUrl}?slow`);
      expect((await trusting(venueUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(venue));
      release();
      expect((await slow).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(venue));
    });

    it("keeps the newer authority when an answer begun under the older one arrives late", async () => {
      let answerLate = (): void => {};
      const late = new Promise<void>((resolve) => (answerLate = resolve));
      const trusting = await createServerTrustingFetch({
        serverUrl: `https://${BOX_NAME}`,
        stateDir,
        fetch: (async (input, init) => {
          const res = await fetch(input, init);
          if (String(input).endsWith("?late")) await late;
          return res;
        }) as typeof fetch,
        caEndpointFetch: (async () => new Response(served)) as typeof fetch,
        now: () => clock,
        lookup: toThisMachine,
      });
      const slow = trusting(`${venueUrl}?late`);
      served = temporary.caPem;
      clock = HOUR;
      expect((await trusting(temporaryUrl)).status).toBe(200);
      answerLate();
      expect((await slow).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      expect((await trusting(temporaryUrl)).status).toBe(200);
    });

    it("takes only the first certificate of a reply that holds several", async () => {
      served = temporary.caPem + third.caPem;
      const trusting = await start();
      expect((await trusting(temporaryUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(temporary, venue));
      await expect(trusting(thirdUrl)).rejects.toThrow();
    });

    it("reads a saved file that holds no authority as none held", async () => {
      await writeFile(join(stateDir, "server-ca.crt"), "<!doctype html>");
      const trusting = await start();
      expect((await trusting(venueUrl)).status).toBe(200);
      expect(await savedAuthorities()).toEqual(pems(venue));
    });
  });

  it("is a pass-through for an http server URL (no CA to fetch)", async () => {
    const base = (async () => new Response("plain", { status: 200 })) as typeof fetch;
    const responder = caResponder("unused");
    const trusting = await createServerTrustingFetch({
      serverUrl: "http://127.0.0.1:8080",
      stateDir,
      fetch: base,
      caEndpointFetch: responder.fetch,
    });
    const res = await trusting("http://127.0.0.1:8080/x");
    expect(res.status).toBe(200);
    expect(responder.calls).toEqual([]); // never asked for a CA
  });

  it("is a pass-through when serverUrl is undefined (unconfigured agent)", async () => {
    const base = (async () => new Response(null, { status: 204 })) as typeof fetch;
    const trusting = await createServerTrustingFetch({
      serverUrl: undefined,
      stateDir,
      fetch: base,
    });
    expect((await trusting("http://x/y")).status).toBe(204);
  });

  it("ignores a non-200 from /ca.crt and pins nothing (operator-cert box has no CA to serve)", async () => {
    // The self-signed server still failing verification proves nothing was pinned.
    const material = mintCa("localhost");
    const { server, origin } = await startHttps(material);
    servers.push(server);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: caResponder("not found", { status: 404 }).fetch,
    });
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    await expect(readFile(join(stateDir, "server-ca.crt"), "utf8")).rejects.toThrow();
  });

  it("ignores an empty /ca.crt body", async () => {
    const material = mintCa("localhost");
    const { server, origin } = await startHttps(material);
    servers.push(server);
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: caResponder("   ").fetch,
    });
    await expect(trusting(`${origin}/x`)).rejects.toThrow();
    await expect(readFile(join(stateDir, "server-ca.crt"), "utf8")).rejects.toThrow();
  });

  describe("a 200 from /ca.crt that is not an authority's certificate", () => {
    const html = "<!doctype html><title>Sign in to the network</title>";
    const pageAt = (origin: string): typeof fetch =>
      ((_input, init) => fetch(`${origin}/ca.crt`, init)) as typeof fetch;
    const redirectToPage = async (): Promise<typeof fetch> => {
      const landing = createHttpServer((req, res) => {
        if (req.url === "/ca.crt") res.writeHead(302, { location: "/sign-in" }).end();
        else res.writeHead(200, { "content-type": "text/html" }).end(html);
      });
      await new Promise<void>((resolve) => landing.listen(0, "127.0.0.1", resolve));
      onTestFinished(() => {
        landing.closeAllConnections();
        landing.close();
      });
      return pageAt(`http://127.0.0.1:${(landing.address() as AddressInfo).port}`);
    };
    const replies: [string, () => typeof fetch | Promise<typeof fetch>][] = [
      ["a web page", () => caResponder(html).fetch],
      ["a redirect to a web page", redirectToPage],
      [
        "part of a certificate",
        () => {
          const pem = mintCa("localhost").caPem;
          return caResponder(pem.slice(0, pem.length / 2)).fetch;
        },
      ],
      ["a server's own certificate", () => caResponder(mintCa("localhost").serverCertPem).fetch],
      ["nothing", () => caResponder("").fetch],
    ];

    it.each(replies)("keeps the authority it holds after %s", async (_, makeReply) => {
      const box = mintCa("localhost");
      const { server, origin } = await startHttps(box);
      const stranger = await startHttps(mintCa("localhost"));
      servers.push(server, stranger.server);
      const caPath = join(stateDir, "server-ca.crt");
      const badReply = await makeReply();
      let clock = 0;
      let answer = caResponder(box.caPem).fetch;
      const statuses: number[] = [];
      const trusting = await createServerTrustingFetch({
        serverUrl: origin,
        stateDir,
        caEndpointFetch: (async (input, init) => {
          const res = await answer(input, init);
          statuses.push(res.status);
          return res;
        }) as typeof fetch,
        now: () => clock,
      });
      const saved = await readFile(caPath);
      answer = badReply;
      clock = 10_000;
      await expect(trusting(`${stranger.origin}/x`)).rejects.toThrow();
      expect(statuses).toEqual([200, 200]); // the bad reply was read

      expect((await trusting(`${origin}/x`)).status).toBe(200);
      expect((await readFile(caPath)).equals(saved)).toBe(true);
      const restarted = await createServerTrustingFetch({
        serverUrl: origin,
        stateDir,
        caEndpointFetch: badReply,
      });
      expect((await restarted(`${origin}/x`)).status).toBe(200);
    });

    it.each(replies)("pins nothing from %s when it holds none", async (_, makeReply) => {
      const box = mintCa("localhost");
      const { server, origin } = await startHttps(box);
      servers.push(server);
      const caPath = join(stateDir, "server-ca.crt");
      let clock = 0;
      let answer = await makeReply();
      const trusting = await createServerTrustingFetch({
        serverUrl: origin,
        stateDir,
        caEndpointFetch: ((input, init) => answer(input, init)) as typeof fetch,
        now: () => clock,
      });
      await expect(trusting(`${origin}/x`)).rejects.toThrow();
      await expect(readFile(caPath)).rejects.toMatchObject({ code: "ENOENT" });

      answer = caResponder(box.caPem).fetch;
      clock = 10_000;
      expect((await trusting(`${origin}/x`)).status).toBe(200);
      expect(await readFile(caPath, "utf8")).toBe(box.caPem);
    });
  });

  it("a failed first-boot fetch retries after the short interval, not an hour", async () => {
    // Were the interval an hour, the refresh at clock=10s would be throttled away and the request
    // would throw.
    const material = mintCa(BOX_NAME, BOX_NAME);
    const origin = await serveByName(material);
    const calls: string[] = [];
    const landing = createHttpServer((req, res) => {
      calls.push(req.url ?? "");
      if (calls.length === 1) res.writeHead(500).end();
      else res.end(material.caPem);
    });
    await new Promise<void>((resolve) => landing.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => {
      landing.closeAllConnections();
      landing.close();
    });
    const port = (landing.address() as AddressInfo).port;
    let clock = 0;
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: ((input, init) =>
        fetch(String(input).replace(BOX_NAME, `${BOX_NAME}:${port}`), init)) as typeof fetch,
      lookup: toThisMachine,
      now: () => clock,
    });
    expect(calls.length).toBe(1); // boot fetch failed (500), nothing pinned
    clock = 10_000; // SHORT_RETRY_INTERVAL_MS — the short interval, NOT an hour
    const res = await trusting(`${origin}/x`);
    expect(res.status).toBe(200);
    expect(calls.length).toBe(2); // refetched after the short interval and now trusts the box
  });

  it("with a usable cached CA, boot does not block on a hung /ca.crt", async () => {
    const material = mintCa("localhost");
    const { server, origin } = await startHttps(material);
    servers.push(server);
    await writeFile(join(stateDir, "server-ca.crt"), material.caPem, { mode: 0o644 });
    const hung = (() => new Promise<Response>(() => {})) as typeof fetch;
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir,
      caEndpointFetch: hung,
      caFetchTimeoutMs: 50, // the background refresh's abort fires quickly; boot never waits on it
    });
    const res = await trusting(`${origin}/x`);
    expect(res.status).toBe(200); // verified against the cached CA, no wait on the hung endpoint
  });

  it("with no cached CA, boot is bounded and returns a working pass-through when /ca.crt hangs", async () => {
    const base = (async () => new Response("ok", { status: 200 })) as typeof fetch;
    const hung = (() => new Promise<Response>(() => {})) as typeof fetch;
    const trusting = await createServerTrustingFetch({
      serverUrl: "https://127.0.0.1",
      stateDir,
      fetch: base,
      caEndpointFetch: hung,
      caFetchTimeoutMs: 50,
    });
    const res = await trusting("https://127.0.0.1/x");
    expect(res.status).toBe(200); // factory resolved (bounded) and passes requests through
  });

  it("keeps in-memory trust when the CA cannot be persisted (best-effort cache)", async () => {
    // A child of a regular file, so mkdir/write/rename throw.
    const material = mintCa("localhost");
    const { server, origin } = await startHttps(material);
    servers.push(server);
    const parent = await makeStateDir(); // tracked for cleanup
    const notADir = join(parent, "not-a-dir");
    await writeFile(notADir, "x");
    const badStateDir = join(notADir, "sub"); // child of a file — unwritable
    const trusting = await createServerTrustingFetch({
      serverUrl: origin,
      stateDir: badStateDir,
      caEndpointFetch: caResponder(material.caPem).fetch,
    });
    const res = await trusting(`${origin}/x`);
    expect(res.status).toBe(200); // in-memory CA trusts the box despite the failed persist
  });
});
