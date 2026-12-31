import { getEventListeners } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import {
  makeAuthority,
  SIN_DATOS_BODY,
  SOAP_FAULT_BODY,
  startAnsweringServer,
  UNREAD_RECORD_BODY,
  type AnsweringServer,
  type Candidate,
} from "../test/certificate-fixtures.js";
import { mtlsFetch, type CertMaterial, type AeatTransport } from "./aeat-transport.js";
import { AppError } from "@waitron/shared";
import { parseRespuestaConsulta } from "@waitron/verifactu";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";

const authority = makeAuthority();
const candidate = authority.issue();
const stranger = authority.issue({ signedBy: "stranger" });
const taxpayer = { legalName: "WAITRON SL", taxId: "89890001K" };
const NOW = new Date("2026-10-18T10:00:00Z");

function materialOf(issued: Candidate): CertMaterial {
  return { pfx: issued.pfx, passphrase: issued.passphrase, certKind: "sello" };
}

const servers: AnsweringServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s?.close()));
});

async function serve(answer: Parameters<typeof startAnsweringServer>[1]): Promise<AnsweringServer> {
  const server = await startAnsweringServer(authority, answer);
  servers.push(server);
  return server;
}

function transportTo(
  origin: string,
  sentBodies: string[] = [],
  signals: AbortSignal[] = [],
): CheckTransport {
  return {
    endpointFor: () => origin,
    fetchFor: (material) => {
      const real = mtlsFetch(material, authority.caPem);
      return {
        fetch: ((input, init) => {
          if (typeof init?.body === "string") sentBodies.push(init.body);
          if (init?.signal) signals.push(init.signal);
          return real.fetch(input, init);
        }) as typeof globalThis.fetch,
        close: real.close,
      };
    },
  };
}

function noCertificateTransportTo(origin: string): CheckTransport {
  return {
    endpointFor: () => origin,
    fetchFor: () => {
      const dispatcher = new Agent({ connect: { ca: authority.caPem } });
      return {
        fetch: ((input: string, init?: RequestInit) =>
          undiciFetch(input, {
            ...init,
            dispatcher,
          } as Parameters<typeof undiciFetch>[1])) as unknown as typeof globalThis.fetch,
        close: () => dispatcher.close(),
      };
    },
  };
}

function check(transport: CheckTransport, extra: { now?: Date; signal?: AbortSignal } = {}) {
  return checkWithAuthority({
    material: materialOf(candidate),
    taxpayer,
    timeZone: "Europe/Madrid",
    now: extra.now ?? NOW,
    transport,
    ...(extra.signal === undefined ? {} : { signal: extra.signal }),
  });
}

describe("checkWithAuthority", () => {
  it("passes on a SinDatos answer and names the endpoint it asked", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: true,
      endpoint: server.origin,
    });
    expect(server.requests()).toBe(1);
  });

  it("passes when the only record in the answer cannot be read", async () => {
    expect(parseRespuestaConsulta(UNREAD_RECORD_BODY)).toMatchObject({
      registros: [],
      registrosNoLeidos: [
        { NumSerieFactura: "S1/1", motivo: "Unexpected consulta record state: Raro" },
      ],
    });
    const server = await serve({ status: 200, body: UNREAD_RECORD_BODY });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: true,
      endpoint: server.origin,
    });
  });

  it("asks for the taxpayer and the current month in the venue's zone", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY });
    const bodies: string[] = [];
    await check(transportTo(server.origin, bodies), { now: new Date("2026-10-31T23:30:00Z") });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatch(/Ejercicio>2026</);
    expect(bodies[0]).toMatch(/Periodo>11</);
    expect(bodies[0]).toMatch(/NIF>89890001K</);
  });

  it("pads a month below ten", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY });
    const bodies: string[] = [];
    await check(transportTo(server.origin, bodies), { now: new Date("2026-03-10T10:00:00Z") });
    expect(bodies[0]).toMatch(/Periodo>03</);
  });

  it("reports closed when the server refuses the certificate over TLS 1.3", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY, maxVersion: "TLSv1.3" });
    const result = await checkWithAuthority({
      material: materialOf(stranger),
      taxpayer,
      timeZone: "Europe/Madrid",
      now: NOW,
      transport: transportTo(server.origin),
    });
    expect(result).toEqual({ ok: false, reason: "closed" });
    expect(server.requests()).toBe(0);
  });

  it("reports closed when the server refuses the certificate over TLS 1.2", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY, maxVersion: "TLSv1.2" });
    const result = await checkWithAuthority({
      material: materialOf(stranger),
      taxpayer,
      timeZone: "Europe/Madrid",
      now: NOW,
      transport: transportTo(server.origin),
    });
    expect(result).toEqual({ ok: false, reason: "closed" });
    expect(server.requests()).toBe(0);
  });

  it("reports closed when no client certificate is presented over TLS 1.3", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY, maxVersion: "TLSv1.3" });
    await expect(check(noCertificateTransportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "closed",
    });
    expect(server.requests()).toBe(0);
  });

  it("reports unreachable for a refused connection", async () => {
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const { port } = listener.address() as AddressInfo;
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    await expect(check(transportTo(`https://127.0.0.1:${port}`))).resolves.toEqual({
      ok: false,
      reason: "unreachable",
    });
  });

  const LOST = ["ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"];
  it.each(LOST)("reports unreachable on %s", async (code) => {
    const transport: CheckTransport = {
      endpointFor: () => "https://nowhere.invalid",
      fetchFor: () => ({
        fetch: (() =>
          Promise.reject(
            new TypeError("fetch failed", {
              cause: Object.assign(new Error("no connection"), { code }),
            }),
          )) as typeof globalThis.fetch,
        close: () => Promise.resolve(),
      }),
    };
    await expect(check(transport)).resolves.toEqual({ ok: false, reason: "unreachable" });
  });

  it("reports unreachable when AEAT does not answer within 30 seconds", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrived!: () => void;
    const request = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const server = await serve({ status: 200, body: SIN_DATOS_BODY, hold, onRequest: arrived });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const signals: AbortSignal[] = [];
      const answer = check(transportTo(server.origin, [], signals));
      await Promise.race([request, answer]);
      vi.advanceTimersByTime(29_999);
      expect(signals.map((signal) => signal.aborted)).toEqual([false]);
      vi.advanceTimersByTime(1);
      expect(signals.map((signal) => signal.aborted)).toEqual([true]);
      await expect(answer).resolves.toEqual({ ok: false, reason: "unreachable" });
    } finally {
      vi.useRealTimers();
      release();
    }
  });

  it("reports aeat_fault with the fault code and reason", async () => {
    const server = await serve({ status: 500, body: SOAP_FAULT_BODY });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "aeat_fault",
      details: { faultCode: "env:Client", faultReason: "Test fault" },
    });
  });

  const faultBody = (faultstring: string) =>
    `<?xml version="1.0"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault><faultcode>env:Client</faultcode><faultstring>${faultstring}</faultstring></env:Fault></env:Body></env:Envelope>`;

  it("reports aeat_refused for a 4112 fault", async () => {
    const server = await serve({
      status: 200,
      body: faultBody("Codigo[4112].El titular del certificado debe ser Obligado Emisión."),
    });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "aeat_refused",
    });
  });

  it.each(["Codigo[4102].El XML no cumple el esquema.", "Codigo[4112]", "x Codigo[4112]."])(
    "keeps the raw fault for a fault AEAT numbered otherwise (%s)",
    async (faultstring) => {
      const server = await serve({ status: 200, body: faultBody(faultstring) });
      await expect(check(transportTo(server.origin))).resolves.toEqual({
        ok: false,
        reason: "aeat_fault",
        details: { faultCode: "env:Client", faultReason: faultstring },
      });
    },
  );

  it("reports aeat_fault with empty details for a fault that names neither", async () => {
    const emptyFault =
      '<?xml version="1.0"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault></env:Fault></env:Body></env:Envelope>';
    const server = await serve({ status: 500, body: emptyFault });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "aeat_fault",
      details: { faultCode: "", faultReason: "" },
    });
  });

  it("reports check_failed for a network failure it does not recognise", async () => {
    const transport: CheckTransport = {
      endpointFor: () => "https://127.0.0.1:1",
      fetchFor: () => ({
        fetch: (() =>
          Promise.reject(
            new TypeError("fetch failed", {
              cause: Object.assign(new Error("odd"), { code: "EPROTO" }),
            }),
          )) as typeof globalThis.fetch,
        close: () => Promise.resolve(),
      }),
    };
    await expect(check(transport)).resolves.toEqual({ ok: false, reason: "check_failed" });
  });

  it("reports aeat_http with the status", async () => {
    const server = await serve({ status: 403, body: "<html>forbidden</html>" });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "aeat_http",
      details: { status: 403 },
    });
  });

  it.each([
    "/static_files/erro4011.html",
    "https://www1.agenciatributaria.gob.es/x/erro4033.html?a=1",
  ])("reports not_accepted when AEAT redirects to its refusal page %s", async (location) => {
    const server = await serve({ status: 302, body: "", headers: { Location: location } });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "not_accepted",
    });
  });

  it("reports not_accepted from the code in the cause chain, ahead of a timeout", async () => {
    const transport: CheckTransport = {
      endpointFor: () => "https://127.0.0.1:1",
      fetchFor: () => ({
        fetch: (() =>
          new Promise((_, reject) =>
            setTimeout(
              () =>
                reject(
                  new TypeError("wrapped", {
                    cause: new AppError("fiscal.certificate_not_accepted", {
                      page: "erro4011.html",
                    }),
                  }),
                ),
              30_001,
            ),
          )) as typeof globalThis.fetch,
        close: () => Promise.resolve(),
      }),
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const answer = check(transport);
      await vi.advanceTimersByTimeAsync(30_001);
      await expect(answer).resolves.toEqual({ ok: false, reason: "not_accepted" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports aeat_http with the status for a redirect to any other page", async () => {
    const server = await serve({ status: 302, body: "", headers: { Location: "/other.html" } });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "aeat_http",
      details: { status: 302 },
    });
  });

  it("reports check_failed for an answer it cannot parse", async () => {
    const server = await serve({ status: 200, body: "<not-soap/>" });
    await expect(check(transportTo(server.origin))).resolves.toEqual({
      ok: false,
      reason: "check_failed",
    });
  });

  it("closes the transport it opened, whatever the outcome", async () => {
    const pass = await serve({ status: 200, body: SIN_DATOS_BODY });
    const fail = await serve({ status: 403, body: "<html>forbidden</html>" });
    for (const origin of [pass.origin, fail.origin]) {
      const opened: AeatTransport[] = [];
      const inner = transportTo(origin);
      const transport: CheckTransport = {
        endpointFor: inner.endpointFor,
        fetchFor: (material) => {
          const made = inner.fetchFor(material);
          const spied = { fetch: made.fetch, close: vi.fn(made.close) };
          opened.push(spied);
          return spied;
        },
      };
      await check(transport);
      expect(opened).toHaveLength(1);
      expect(opened[0]!.close).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps its answer when closing the transport fails", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY });
    const inner = transportTo(server.origin);
    const transport: CheckTransport = {
      endpointFor: inner.endpointFor,
      fetchFor: (material) => {
        const made = inner.fetchFor(material);
        return {
          fetch: made.fetch,
          close: async () => {
            await made.close();
            throw new Error("close failed");
          },
        };
      },
    };
    await expect(check(transport)).resolves.toEqual({ ok: true, endpoint: server.origin });
  });

  it("keeps its answer when closing the transport throws before returning a promise", async () => {
    const server = await serve({ status: 200, body: SIN_DATOS_BODY });
    const inner = transportTo(server.origin);
    const transport: CheckTransport = {
      endpointFor: inner.endpointFor,
      fetchFor: (material) => {
        const made = inner.fetchFor(material);
        return {
          fetch: made.fetch,
          close: () => {
            void made.close();
            throw new Error("close failed");
          },
        };
      },
    };
    await expect(check(transport)).resolves.toEqual({ ok: true, endpoint: server.origin });
  });

  it("ends a question already asked when it is stopped, and leaves no listener behind", async () => {
    const controller = new AbortController();
    const server = await serve({
      status: 200,
      body: SIN_DATOS_BODY,
      hold: new Promise(() => {}),
      onRequest: () => controller.abort(),
    });
    await expect(
      check(transportTo(server.origin), { signal: controller.signal }),
    ).resolves.toMatchObject({ ok: false });
    const answered = await serve({ status: 200, body: SIN_DATOS_BODY });
    const { signal } = new AbortController();
    await expect(check(transportTo(answered.origin), { signal })).resolves.toMatchObject({
      ok: true,
    });
    expect(getEventListeners(signal, "abort")).toEqual([]);
  }, 10_000);
});
