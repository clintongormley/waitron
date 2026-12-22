import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Agent, fetch as undiciFetch } from "undici";
import { CORE_MIGRATIONS, captureError, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { isAppError } from "@waitron/shared";
import type { Cabecera, EnvioRegistro } from "@waitron/verifactu";
import {
  aeatClientResolver,
  aeatEndpointFor,
  certMaterialFrom,
  mtlsFetch,
  reportSampleFault,
  readCertMaterial,
} from "./aeat-transport.js";
import type { CertKind, CertMaterial } from "./aeat-transport.js";
import { makeAuthority } from "../test/certificate-fixtures.js";
import { openCertificate } from "./certificate-open.js";
import {
  mintMtlsMaterial,
  startMtlsServer,
  type MtlsMaterial,
  type MtlsServer,
} from "@waitron/server-kit/testing/mtls.js";

const KEY_ENV = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};

// A minimal SOAP-shaped body — well-formed, not a fault. This suite is about the HANDSHAKE, not
// about parsing — `createClient` parses, and its own suite covers that.
const MINIMAL_SOAP_BODY = '<?xml version="1.0"?><Envelope><Body/></Envelope>';

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 120_000,
});
const ring = loadKeyRing(KEY_ENV);
const material: MtlsMaterial = mintMtlsMaterial();

// The teardown is guarded because a `startMtlsServer` that threw would otherwise be reported
// twice (see `scripts/guarded-teardowns.test.ts`).
let server: MtlsServer;

beforeAll(async () => {
  server = await startMtlsServer(material, MINIMAL_SOAP_BODY);
}, 120_000);

afterAll(async () => {
  if (server !== undefined) await server.close();
});

async function provision(certKind: string): Promise<void> {
  await withTransaction(suite.db, (tx) =>
    putCredential(tx, ring, {
      personId: null,
      purpose: "fiscal.aeat",
      value: {
        pfxBase64: material.clientPfx.toString("base64"),
        passphrase: material.clientPassphrase,
        certKind,
      },
    }),
  );
}

describe("aeatEndpointFor", () => {
  it("sends a sello certificate to the sello host, which is a different host entirely", () => {
    const preprod = aeatEndpointFor("preproduction");
    expect(preprod("sello")).toContain("prewww10");
    expect(preprod("representante")).toContain("prewww1.");
    const prod = aeatEndpointFor("production");
    expect(prod("sello")).toContain("www10");
    expect(prod("representante")).toContain("www1.");
  });
});

describe("readCertMaterial", () => {
  it("decodes the PFX and the kind", async () => {
    await provision("sello");
    const read = await readCertMaterial(suite.db, ring);
    expect(read.certKind).toBe("sello");
    expect(read.passphrase).toBe(material.clientPassphrase);
    expect(read.pfx.equals(material.clientPfx)).toBe(true);
  });

  it("rejects a certKind that is not one of the two kinds", async () => {
    await provision("wildcard");
    const error = await captureError(() => readCertMaterial(suite.db, ring));
    expect(isAppError(error) && error.code).toBe("credentials.unusable");
    expect(isAppError(error) && error.params).toMatchObject({ field: "certKind" });
  });

  it("fails with credentials.missing when the venue has no fiscal credential at all", async () => {
    const error = await captureError(() => readCertMaterial(suite.db, ring));
    // The vault's own code, not ours: absence is the vault's fact to report, and drain's
    // containment records whichever code arrives.
    expect(isAppError(error) && error.code).toBe("credentials.missing");
  });
});

describe("certMaterialFrom", () => {
  const REF = { purpose: "fiscal.aeat" };

  // Driven directly: `putCredential` validates, so a two-field payload cannot be written through
  // the vault's own API.
  it("fails loudly on a payload sealed before certKind existed, rather than guessing a host", () => {
    expect(() => certMaterialFrom({ pfxBase64: "AAA=", passphrase: "p" }, REF)).toThrow(
      /credentials\.unusable/,
    );
  });

  it.each(["pfxBase64", "passphrase"])("fails loudly when %s is absent", async (field) => {
    const full: Record<string, string> = {
      pfxBase64: "AAA=",
      passphrase: "p",
      certKind: "sello",
    };
    delete full[field];
    const error = await captureError(() => Promise.resolve(certMaterialFrom(full, REF)));
    expect(isAppError(error) && error.code).toBe("credentials.unusable");
    expect(isAppError(error) && error.params).toMatchObject({ field });
  });

  it("fails loudly when pfxBase64 decodes to no usable bytes (not real base64)", async () => {
    // "!!!!" has no base64-alphabet characters, so it decodes to zero bytes: PRESENT and non-empty,
    // but unusable.
    const error = await captureError(() =>
      Promise.resolve(
        certMaterialFrom({ pfxBase64: "!!!!", passphrase: "p", certKind: "sello" }, REF),
      ),
    );
    expect(isAppError(error) && error.code).toBe("credentials.unusable");
    expect(isAppError(error) && error.params).toMatchObject({ field: "pfxBase64" });
  });

  it("decodes base64 to the exact DER bytes", () => {
    const decoded = certMaterialFrom(
      { pfxBase64: Buffer.from([1, 2, 3]).toString("base64"), passphrase: "p", certKind: "sello" },
      REF,
    );
    expect([...decoded.pfx]).toEqual([1, 2, 3]);
  });
});

describe("the resolved client over a real client-certificate handshake", () => {
  it("fails locally when the opener is unavailable and retries on the next pass", async () => {
    await provision("representante");
    const opener = await import("./certificate-open.js");
    const spy = vi
      .spyOn(opener, "openCertificate")
      .mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => server.origin,
      fetchFor: mtlsFetch,
    });
    const before = server.requests();
    try {
      await expect(resolver.resolve()).rejects.toMatchObject({ code: "credentials.unusable" });
      expect(server.requests()).toBe(before);
      const client = await resolver.resolve();
      await captureError(() => client.submit(anyCabecera(), [anyRegistro()]));
      expect(server.requests()).toBe(before + 1);
    } finally {
      spy.mockRestore();
      await resolver.closeAll();
    }
  });

  it("presents the vaulted certificate to a server that requires one", async () => {
    await provision("representante");
    // Captured: the kind handed to `endpointFor` decides which AEAT host every submission reaches.
    let seenCertKind: CertKind | undefined;
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: (certKind) => {
        seenCertKind = certKind;
        return server.origin;
      },
      fetchFor: (m) => mtlsFetch(m, material.caPem),
    });
    const client = await resolver.resolve();

    // The assertion is the HANDSHAKE: the server answers only if the client presented a
    // certificate its CA signed. `[anyRegistro()]`, not `[]`: `serializeEnvio` refuses an empty
    // array before any request is sent.
    await captureError(() => client.submit(anyCabecera(), [anyRegistro()]));
    expect(server.sawClientCn()).toBe(material.clientCn);
    expect(seenCertKind).toBe("representante");
  });

  it("still reaches the server when ca is omitted, because the vaulted PFX bundles its own issuing CA", async () => {
    // Production (`./slot.ts`) passes no `ca`. `mintMtlsMaterial`'s PKCS#12 bundles the CA beside
    // the leaf, as a real FNMT export commonly does, and Node treats a bundled certificate as a
    // trust anchor for the PEER; a leaf-only PFX fails this handshake with
    // `SELF_SIGNED_CERT_IN_CHAIN`.
    await provision("representante");
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => server.origin,
      fetchFor: (m) => mtlsFetch(m),
    });
    const client = await resolver.resolve();
    await captureError(() => client.submit(anyCabecera(), [anyRegistro()]));
    expect(server.sawClientCn()).toBe(material.clientCn);
  });

  it("trusts a server issuer found only in Node's default store", async () => {
    const other = makeAuthority();
    const peer = await startMtlsServer(
      { ...material, serverKeyPem: other.serverKeyPem, serverCertPem: other.serverCertPem },
      MINIMAL_SOAP_BODY,
    );
    const defaults = getCACertificates("default");
    try {
      setDefaultCACertificates([other.caPem]);
      await provision("representante");
      const transport = mtlsFetch(await readCertMaterial(suite.db, ring));
      try {
        expect(await (await transport.fetch(peer.origin)).text()).toBe(MINIMAL_SOAP_BODY);
      } finally {
        await transport.close();
      }
    } finally {
      setDefaultCACertificates(defaults);
      await peer.close();
    }
  });

  it("is refused when no client certificate is presented", async () => {
    // A bare Agent with the CA but no client certificate, NOT an empty `pfx`: an empty PKCS#12
    // fails locally before any socket opens, which would not test the server refusing anything.
    const requestsBefore = server.requests();
    const dispatcher = new Agent({ connect: { ca: material.caPem } });
    const error = await captureError(() =>
      undiciFetch(`${server.origin}/`, { method: "POST", body: "x", dispatcher }),
    ).finally(() => dispatcher.close());
    expect(error).toBeInstanceOf(Error);
    // The specific failure is on `.cause`: the server's TLS 1.3 "certificate required" alert, which
    // only a handshake without a client certificate draws; a wrong CA or a bad origin do not.
    expect((error as Error).cause).toMatchObject({
      code: "ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED",
    });
    // Server-side: the request handler never ran. This alone does not tell "no certificate" from a
    // wrong CA or a bad origin, so it complements the alert check rather than replacing it.
    expect(server.requests()).toBe(requestsBefore);
  });
});

describe("aeatClientResolver names the certificate it sends with", () => {
  it.each([false, true])(
    "as the install opener fingerprints it, observing authority time=%s",
    async (observing) => {
      await provision("sello");
      const resolver = aeatClientResolver({
        db: suite.db,
        ring,
        endpointFor: () => "https://example.test/soap",
        fetchFor: () => ({
          fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
          close: () => Promise.resolve(),
        }),
        ...(observing ? { observeAuthorityTime: () => {} } : {}),
      });
      const client = await resolver.resolve();
      const opened = await openCertificate(material.clientPfx, material.clientPassphrase);
      if (!opened.ok) throw new Error(`the fixture did not open: ${opened.reason}`);
      expect(client.certificateFingerprint?.()).toBe(opened.details.fingerprint);
    },
  );

  it("names none when the vault's file does not open", async () => {
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "fiscal.aeat",
        value: {
          pfxBase64: material.clientPfx.toString("base64"),
          passphrase: "not-the-passphrase",
          certKind: "sello",
        },
      }),
    );
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => "https://example.test/soap",
      fetchFor: () => ({
        fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
        close: () => Promise.resolve(),
      }),
    });
    expect((await resolver.resolve()).certificateFingerprint?.()).toBeNull();
  });
});

describe("aeatClientResolver lifetime", () => {
  // `resolve` appends a transport on EVERY call, so the transports to release track resolve calls.
  it("closes one transport per client it resolved", async () => {
    await provision("sello");
    const closed: string[] = [];
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => "https://example.test/soap",
      fetchFor: (m) => ({
        fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
        close: () => {
          closed.push(m.certKind);
          return Promise.resolve();
        },
      }),
    });

    await resolver.resolve();
    await resolver.resolve();
    await resolver.closeAll();

    expect(closed).toHaveLength(2);
  });

  // Every transport is still attempted, and a close failure is logged rather than dropped.
  // `closeAll` runs in the drain seat's `finally` (`./slot.ts`), where a throw would replace the
  // pass's own result or error.
  it("does not throw when a transport's close fails, and still closes the rest", async () => {
    // Two transports, built by resolving twice (see the count test above).
    await provision("sello");
    const closed: string[] = [];
    const logged: Array<[string, string, Record<string, unknown> | undefined]> = [];
    let n = 0;
    const resolver = aeatClientResolver(
      {
        db: suite.db,
        ring,
        endpointFor: () => "https://example.test/soap",
        fetchFor: () => ({
          fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
          close: () => {
            n += 1;
            if (n === 1) return Promise.reject(new Error("socket already gone"));
            closed.push("ok");
            return Promise.resolve();
          },
        }),
      },
      (level, event, fields) => logged.push([level, event, fields]),
    );

    await resolver.resolve();
    await resolver.resolve();

    await expect(resolver.closeAll()).resolves.toBeUndefined();
    expect(closed).toEqual(["ok"]);
    // One call, for the failing transport, with a message that survives `codeOf`'s "unknown".
    expect(logged).toEqual([
      ["warn", "transport.close_failed", { errorCode: "unknown", message: "socket already gone" }],
    ]);
  });

  // A promise can reject with any value, not only an `Error`.
  it("stringifies a close failure that rejects with something other than an Error", async () => {
    await provision("sello");
    const logged: Array<[string, string, Record<string, unknown> | undefined]> = [];
    const resolver = aeatClientResolver(
      {
        db: suite.db,
        ring,
        endpointFor: () => "https://example.test/soap",
        fetchFor: () => ({
          fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
          close: () => Promise.reject("socket gone, no Error wrapper"),
        }),
      },
      (level, event, fields) => logged.push([level, event, fields]),
    );

    await resolver.resolve();

    await expect(resolver.closeAll()).resolves.toBeUndefined();
    expect(logged).toEqual([
      [
        "warn",
        "transport.close_failed",
        { errorCode: "unknown", message: "socket gone, no Error wrapper" },
      ],
    ]);
  });

  // `close` is typed to return a promise, but an injected `fetchFor` can throw synchronously
  // instead; the deferral in `closeAll` turns that into a rejection like any other.
  it("does not throw when a transport's close throws SYNCHRONOUSLY, and still closes the one after it", async () => {
    // Two transports, built by resolving twice (see the count test above).
    await provision("sello");
    const closed: string[] = [];
    const logged: Array<[string, string, Record<string, unknown> | undefined]> = [];
    let n = 0;
    const resolver = aeatClientResolver(
      {
        db: suite.db,
        ring,
        endpointFor: () => "https://example.test/soap",
        fetchFor: () => ({
          fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
          close: () => {
            n += 1;
            if (n === 1) {
              // Thrown, not returned as a rejected Promise — the case `.catch` alone cannot reach.
              throw new Error("socket exploded synchronously");
            }
            closed.push("ok");
            return Promise.resolve();
          },
        }),
      },
      (level, event, fields) => logged.push([level, event, fields]),
    );

    await resolver.resolve();
    await resolver.resolve();

    await expect(resolver.closeAll()).resolves.toBeUndefined();
    // The transport queued after the throwing one still closed.
    expect(closed).toEqual(["ok"]);
    expect(logged).toEqual([
      [
        "warn",
        "transport.close_failed",
        { errorCode: "unknown", message: "socket exploded synchronously" },
      ],
    ]);
  });

  // A logger that throws while reporting a close failure must not make `closeAll` throw.
  it("does not throw when the LOGGER fails while reporting a close failure", async () => {
    // Two transports, built by resolving twice (see the count test above).
    await provision("sello");
    const closed: string[] = [];
    let n = 0;
    const resolver = aeatClientResolver(
      {
        db: suite.db,
        ring,
        endpointFor: () => "https://example.test/soap",
        fetchFor: () => ({
          fetch: (() => Promise.reject(new Error("not this test's subject"))) as typeof fetch,
          close: () => {
            n += 1;
            if (n === 1) return Promise.reject(new Error("socket already gone"));
            closed.push("ok");
            return Promise.resolve();
          },
        }),
      },
      () => {
        throw new Error("logger is down");
      },
    );

    await resolver.resolve();
    await resolver.resolve();

    await expect(resolver.closeAll()).resolves.toBeUndefined();
    // The transport AFTER the failing one still got released — the loop was not abandoned.
    expect(closed).toEqual(["ok"]);
  });

  it("opens a directly supplied file through the same bounded opener before connecting", async () => {
    const opener = await import("./certificate-open.js");
    const spy = vi
      .spyOn(opener, "openCertificate")
      .mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    const transport = mtlsFetch(
      { pfx: material.clientPfx, passphrase: material.clientPassphrase, certKind: "representante" },
      material.caPem,
    );
    const before = server.requests();
    try {
      await expect(transport.fetch(server.origin)).rejects.toMatchObject({
        code: "credentials.unusable",
      });
      expect(server.requests()).toBe(before);
    } finally {
      spy.mockRestore();
      await transport.close();
    }
  });

  it("mtlsFetch's close closes the Agent it built", async () => {
    const certMaterial: CertMaterial = {
      pfx: material.clientPfx,
      passphrase: material.clientPassphrase,
      certKind: "representante",
    };
    const transport = mtlsFetch(certMaterial, material.caPem);
    await transport.fetch(server.origin);
    await transport.close();
    const afterClose = transport.fetch(server.origin);
    await expect(afterClose).rejects.toThrow();
    await expect(afterClose).rejects.toMatchObject({ cause: { code: "UND_ERR_DESTROYED" } });
  });
});

describe("mtlsFetch and AEAT's redirects", () => {
  // AEAT's two certificate error pages: erro4011 (certificate not verified), erro4033 (none arrived).
  // Receipt: docs/compliance/first-aeat-contact.md (2026-11-25).
  let redirector: { origin: string; close: () => Promise<void> } | undefined;

  beforeAll(async () => {
    const httpsServer = createHttpsServer(
      {
        key: material.serverKeyPem,
        cert: material.serverCertPem,
        ca: material.caPem,
        requestCert: true,
        rejectUnauthorized: true,
      },
      (req, res) => {
        const url = new URL(req.url ?? "/", "https://127.0.0.1");
        const to = url.searchParams.get("to");
        if (url.pathname === "/redirect" && to !== null) {
          res.writeHead(302, { Location: to, "Content-Type": "text/html" });
          res.end("<html>moved</html>");
          return;
        }
        if (url.pathname === "/big") {
          res.writeHead(302, {
            Location: "/static_files/erro4011.html",
            "Content-Type": "text/html",
          });
          res.end(Buffer.alloc(5 * 1024 * 1024, "x"));
          return;
        }
        if (url.pathname === "/bare/erro4011.html") {
          res.writeHead(307);
          res.end();
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<html>page ${url.pathname}</html>`);
      },
    );
    await new Promise<void>((resolve) => httpsServer.listen(0, "127.0.0.1", resolve));
    const { port } = httpsServer.address() as AddressInfo;
    redirector = {
      origin: `https://127.0.0.1:${port}`,
      close: () =>
        new Promise<void>((resolve, reject) => {
          httpsServer.closeAllConnections();
          httpsServer.close((error) => (error ? reject(error) : resolve()));
        }),
    };
  });

  afterAll(async () => {
    if (redirector !== undefined) await redirector.close();
  });

  const certMaterial = (): CertMaterial => ({
    pfx: material.clientPfx,
    passphrase: material.clientPassphrase,
    certKind: "representante",
  });

  const redirectTo = (location: string) =>
    `${redirector!.origin}/redirect?to=${encodeURIComponent(location)}`;

  it.each([
    ["/static_files/common/internet/dep/aplicaciones/es/aeat/erro4011.html", "erro4011.html"],
    ["/static_files/common/internet/dep/aplicaciones/es/aeat/erro4033.html", "erro4033.html"],
    ["https://www1.agenciatributaria.gob.es/static_files/erro4011.html", "erro4011.html"],
    ["/static_files/erro4033.html?lang=es&code=1", "erro4033.html"],
    ["erro4011.html", "erro4011.html"],
  ])("throws fiscal.certificate_not_accepted for a redirect to %s", async (location, page) => {
    const transport = mtlsFetch(certMaterial(), material.caPem);
    try {
      const error = await captureError(() =>
        transport.fetch(redirectTo(location), { method: "POST", body: "x" }),
      );
      expect(isAppError(error) && error.code).toBe("fiscal.certificate_not_accepted");
      expect(isAppError(error) && error.params).toEqual({ page });
    } finally {
      await transport.close();
    }
  });

  it("releases the connection after refusing a redirect with a large body", async () => {
    const transport = mtlsFetch(certMaterial(), material.caPem);
    const error = await captureError(() => transport.fetch(`${redirector!.origin}/big`));
    expect(isAppError(error) && error.code).toBe("fiscal.certificate_not_accepted");
    let timer: NodeJS.Timeout | undefined;
    const closed = await Promise.race([
      transport.close().then(() => "closed"),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve("hung"), 3_000);
      }),
    ]);
    clearTimeout(timer);
    expect(closed).toBe("closed");
  });

  it("refuses the error page even when the caller asks to follow redirects", async () => {
    const transport = mtlsFetch(certMaterial(), material.caPem);
    try {
      const error = await captureError(() =>
        transport.fetch(redirectTo("/static_files/erro4011.html"), { redirect: "follow" }),
      );
      expect(isAppError(error) && error.code).toBe("fiscal.certificate_not_accepted");
    } finally {
      await transport.close();
    }
  });

  it.each(["/static_files/erro4011.html.bak", "https://[erro4011.html"])(
    "hands any other redirect back as the redirect's own answer (%s)",
    async (location) => {
      const transport = mtlsFetch(certMaterial(), material.caPem);
      try {
        const response = await transport.fetch(redirectTo(location));
        expect(response.status).toBe(302);
        expect(response.headers.get("location")).toBe(location);
      } finally {
        await transport.close();
      }
    },
  );

  it("hands back a redirect status that names no Location, even from a refusal page's address", async () => {
    const transport = mtlsFetch(certMaterial(), material.caPem);
    try {
      const response = await transport.fetch(`${redirector!.origin}/bare/erro4011.html`);
      expect(response.status).toBe(307);
    } finally {
      await transport.close();
    }
  });

  it("control: without manual redirects, undici follows to the error page and answers 200", async () => {
    const dispatcher = new Agent({
      connect: {
        pfx: material.clientPfx,
        passphrase: material.clientPassphrase,
        ca: material.caPem,
      },
    });
    try {
      const response = await undiciFetch(redirectTo("/static_files/erro4011.html"), { dispatcher });
      expect(response.status).toBe(200);
      expect(response.url).toBe(`${redirector!.origin}/static_files/erro4011.html`);
      expect(await response.text()).toContain("erro4011.html");
    } finally {
      await dispatcher.close();
    }
  });
});

/**
 * A minimal `Cabecera`. `submit` serialises it and POSTs; this suite never inspects the XML, and the
 * local server answers a body `parseRespuestaSuministro` will reject. The subject is the HANDSHAKE.
 */
function anyCabecera(): Cabecera {
  return { ObligadoEmision: { NombreRazon: "Test SL", NIF: "12345678Z" } };
}

/**
 * A minimal, well-typed `RegistroAnulacion`, present only so `serializeEnvio` has a non-empty
 * array to serialise. Its CONTENT is not the subject.
 */
function anyRegistro(): EnvioRegistro {
  return {
    RegistroAnulacion: {
      IDVersion: "1.0",
      IDFactura: {
        IDEmisorFacturaAnulada: "12345678Z",
        NumSerieFacturaAnulada: "1",
        FechaExpedicionFacturaAnulada: "01-01-2026",
      },
      Encadenamiento: { PrimerRegistro: "S" },
      SistemaInformatico: {
        NombreRazon: "Test SL",
        NIF: "12345678Z",
        NombreSistemaInformatico: "Waitron",
        IdSistemaInformatico: "W1",
        Version: "1.0",
        NumeroInstalacion: "1",
        TipoUsoPosibleSoloVerifactu: "S",
        TipoUsoPosibleMultiOT: "N",
        IndicadorMultiplesOT: "N",
      },
      FechaHoraHusoGenRegistro: "2026-01-01T00:00:00+01:00",
      TipoHuella: "01",
      Huella: "0000000000000000000000000000000000000000000000000000000000000000",
    },
  };
}

it("reports the parsed authority timestamp and preserves submission when its observer throws", async () => {
  await provision("sello");
  const observations: { authorityTimestamp: string | null; sentAt: Date; receivedAt: Date }[] = [];
  const resolver = aeatClientResolver({
    db: suite.db,
    ring,
    endpointFor: () => "https://example.test/soap",
    fetchFor: () => ({
      fetch: async () =>
        new Response(`<Envelope><Body><RespuestaRegFactuSistemaFacturacion>
        <DatosPresentacion><NIFPresentador>89890001K</NIFPresentador><TimestampPresentacion>2026-10-05T12:00:00+02:00</TimestampPresentacion></DatosPresentacion>
        <EstadoEnvio>Correcto</EstadoEnvio><CSV>saved-csv</CSV>
      </RespuestaRegFactuSistemaFacturacion></Body></Envelope>`),
      close: async () => {},
    }),
    observeAuthorityTime: (sample) => {
      observations.push(sample);
      throw new Error("diagnostic unavailable");
    },
  });
  try {
    const client = await resolver.resolve();
    const before = Date.now();
    const result = await client.submit(anyCabecera(), [anyRegistro()]);
    const after = Date.now();
    expect(result.CSV).toBe("saved-csv");
    expect(observations).toHaveLength(1);
    expect(observations[0]!.authorityTimestamp).toBe("2026-10-05T12:00:00+02:00");
    expect(observations[0]!.sentAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(observations[0]!.receivedAt.getTime()).toBeLessThanOrEqual(after);
  } finally {
    await resolver.closeAll();
  }
});

it("preserves a failed submission when its diagnostic observer throws", async () => {
  await provision("sello");
  const observations: (string | null)[] = [];
  const resolver = aeatClientResolver({
    db: suite.db,
    ring,
    endpointFor: () => "https://example.test/soap",
    fetchFor: () => ({
      fetch: async () => new Response("authority unavailable", { status: 502 }),
      close: async () => {},
    }),
    observeAuthorityTime: ({ authorityTimestamp }) => {
      observations.push(authorityTimestamp);
      throw new Error("diagnostic unavailable");
    },
  });
  try {
    const client = await resolver.resolve();
    await expect(client.submit(anyCabecera(), [anyRegistro()])).rejects.toMatchObject({
      status: 502,
    });
    expect(observations).toEqual([null]);
  } finally {
    await resolver.closeAll();
  }
});

it.each([
  ["Client", false],
  ["Server", false],
  ["Receiver", false],
  ["Client", true],
] as const)(
  "reports a SOAP %s fault during setup (preview throws: %s)",
  async (kind, previewThrows) => {
    await provision("sello");
    const body = `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/">
    <env:Body><env:Fault><faultcode>env:${kind}</faultcode>
    <faultstring>Codigo[4112].Certificate refused.</faultstring></env:Fault></env:Body></env:Envelope>`;
    const sample = { refused: vi.fn(), unavailable: vi.fn(), nextSend: vi.fn() };
    const observeTestReply = vi.fn(() => {
      if (previewThrows) throw new Error("preview failed");
    });
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => "https://example.test/soap",
      fetchFor: () => ({
        fetch: async () => new Response(body, { status: 500 }),
        close: async () => {},
      }),
      observeTestReply,
    });
    try {
      const client = await resolver.resolve();
      const error = await captureError(() => client.submit(anyCabecera(), [anyRegistro()]));
      reportSampleFault(sample, error);
      expect(observeTestReply).toHaveBeenCalledWith({
        status: 500,
        body,
        receivedAt: expect.any(String),
      });
      if (kind === "Client") {
        expect(sample.refused).toHaveBeenCalledWith("4112", "Certificate refused.");
        expect(sample.unavailable).not.toHaveBeenCalled();
      } else {
        expect(sample.unavailable).toHaveBeenCalledOnce();
        expect(sample.refused).not.toHaveBeenCalled();
      }
    } finally {
      await resolver.closeAll();
    }
  },
);
