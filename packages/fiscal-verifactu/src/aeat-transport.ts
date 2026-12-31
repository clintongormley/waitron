import { Agent, fetch as undiciFetch } from "undici";
import { AppError, isAppError } from "@waitron/shared";
import { withTransaction } from "@waitron/db";
import type { Database, DeploymentEnvironment } from "@waitron/db";
import { credentialRevision, getCredential } from "@waitron/credentials";
import type { KeyRing } from "@waitron/credentials";
import {
  SOAP_ENDPOINTS,
  SOAP_ENDPOINTS_SELLO,
  VerifactuTransportError,
  createClient,
} from "@waitron/verifactu";
import type { ClientOptions, VerifactuClient } from "@waitron/verifactu";
import type { FiscalDutyDeps, FiscalDutyLog } from "@waitron/fiscal";
import { watchedClient } from "./unreadable-reply.js";
import { openCertificate } from "./certificate-open.js";
import type { CertificateDetails } from "./certificate-file.js";
import type { Identity } from "./certificate-open-answer.js";
import { AGENCY_SENDING_FAULT_CODES } from "./sent-again.js";
import { createSecureContext, getCACertificates, type SecureContext } from "node:tls";
import "./errors.js";

/** The two FNMT certificate kinds this host routes on. `CertKind` is derived from this array, so
 * the type and the runtime membership check cannot drift apart. */
const CERT_KINDS = ["sello", "representante"] as const;

/** Which FNMT certificate the venue submits with. It selects the AEAT HOST, not merely a header. */
export type CertKind = (typeof CERT_KINDS)[number];

export function isCertKind(value: string): value is CertKind {
  return (CERT_KINDS as readonly string[]).includes(value);
}

export interface CertMaterial {
  /** DER-encoded PKCS#12, as `node:tls`' `pfx` option wants it. */
  pfx: Buffer;
  passphrase: string;
  certKind: CertKind;
}

/**
 * The vault does not revalidate fields on read. Check the certificate kind here so an absent
 * or unrecognised kind cannot select the wrong AEAT host.
 */
export function certMaterialFrom(
  payload: Record<string, string | undefined>,
  ref: { purpose: string },
): CertMaterial {
  const certKind = payload.certKind;
  if (certKind === undefined || !isCertKind(certKind)) {
    throw new AppError("credentials.unusable", { ...ref, field: "certKind" });
  }
  const pfxBase64 = payload.pfxBase64;
  if (pfxBase64 === undefined) {
    throw new AppError("credentials.unusable", { ...ref, field: "pfxBase64" });
  }
  // Checked after decoding: `Buffer.from("!!!!", "base64")` is zero bytes despite a non-empty
  // input, which would otherwise surface much later as an unexplained TLS error.
  const pfx = Buffer.from(pfxBase64, "base64");
  if (pfx.length === 0) {
    throw new AppError("credentials.unusable", { ...ref, field: "pfxBase64" });
  }
  const passphrase = payload.passphrase;
  if (passphrase === undefined) {
    throw new AppError("credentials.unusable", { ...ref, field: "passphrase" });
  }
  return { pfx, passphrase, certKind };
}

interface Prepared {
  identity: Identity;
  details: CertificateDetails;
  context?: SecureContext;
}

// Keep the unlocked key out of the enumerable credential payload.
const connections = new WeakMap<CertMaterial, Prepared | null>();
const current = new WeakMap<Database, { revision: string; opening: Promise<Prepared | null> }>();

function unusable() {
  return new AppError("credentials.unusable", { purpose: "fiscal.aeat", field: "pfxBase64" });
}

async function prepare(material: CertMaterial): Promise<Prepared | null> {
  const opened = await openCertificate(material.pfx, material.passphrase, { prepare: true });
  if (!opened.ok || !opened.identity) return null;
  return { identity: opened.identity, details: opened.details };
}

export function prepareCandidate(
  material: CertMaterial,
  identity: Identity,
  details: CertificateDetails,
) {
  connections.set(material, { identity, details });
}

export function rememberInstalled(db: Database, revision: string, material: CertMaterial) {
  current.set(db, { revision, opening: Promise.resolve(connections.get(material) ?? null) });
}

/** Opens the stored certificate once per revision; a failure is not remembered. */
async function openOnce(db: Database, revision: string, material: CertMaterial) {
  let entry = current.get(db);
  if (entry?.revision !== revision) {
    entry = { revision, opening: prepare(material) };
    current.set(db, entry);
  }
  const prepared = await entry.opening;
  if (!prepared && current.get(db) === entry) current.delete(db);
  return prepared;
}

/** What the stored certificate says, or null when its file does not open. */
export async function installedDetails(db: Database, revision: string, material: CertMaterial) {
  return (await openOnce(db, revision, material))?.details ?? null;
}

export async function readCertMaterial(db: Database, ring: KeyRing): Promise<CertMaterial> {
  const ref = { purpose: "fiscal.aeat" } as const;
  const { material, revision } = await withTransaction(db, async (tx) => {
    const revision = await credentialRevision(tx, ref);
    if (revision === null) {
      current.delete(db);
      throw new AppError("credentials.missing", ref);
    }
    return { revision, material: certMaterialFrom(await getCredential(tx, ring, ref), ref) };
  });
  connections.set(material, await openOnce(db, revision, material));
  return material;
}

function contextFor(prepared: Prepared, ca?: string) {
  if (ca === undefined && prepared.context) return prepared.context;
  const { key, chain } = prepared.identity;
  const context = createSecureContext({
    key,
    cert: chain.join("\n"),
    ca: [...(ca === undefined ? getCACertificates("default") : [ca]), ...chain.slice(1)],
  });
  if (ca === undefined) prepared.context = context;
  return context;
}

/** A drain's client. `certificateFingerprint` names the certificate it sends with, as an install
 * record's `fingerprint` names it, or null when the file does not open; it is read only after AEAT
 * refuses the certificate. */
export type DrainClient = VerifactuClient & {
  readonly certificateFingerprint?: () => string | null;
};

/** A sello de entidad certificate submits to a DIFFERENT HOST — `www10`/`prewww10` rather than
 * `www1`/`prewww1`. */
export function aeatEndpointFor(
  environment: DeploymentEnvironment,
): (certKind: CertKind) => string {
  return (certKind) =>
    certKind === "sello" ? SOAP_ENDPOINTS_SELLO[environment] : SOAP_ENDPOINTS[environment];
}

/** The venue's mTLS `fetch` and the handle that releases the connection pool behind it. */
export interface AeatTransport {
  fetch: typeof globalThis.fetch;
  /** Graceful: `Agent.close()`, not `.destroy()` — nothing is in flight once the sweep has
   * returned, and `destroy()` would tear down a socket mid-response if that stopped holding. */
  close: () => Promise<void>;
}

/**
 * A `fetch` carrying the venue's client certificate, and the `Agent` it is bound to. Client
 * certificates are an `Agent`-level setting, so one `Agent` per call, released by the returned
 * `close`.
 *
 * `ca` is for a private trust root. Omitted, Node's default store applies, and the certificates
 * bundled in `material.pfx` also act as trust anchors (the "ca omitted" case in
 * `aeat-transport.test.ts`).
 */
export function mtlsFetch(material: CertMaterial, ca?: string): AeatTransport {
  const prepared = connections.get(material);
  if (prepared === null) throw unusable();
  const opening = prepared ?? prepare(material);
  let dispatcher: Agent | undefined;
  let closed = false;
  return {
    fetch: (async (input, init) => {
      const connection = await opening;
      if (!connection) throw unusable();
      if (closed && !dispatcher) throw new Error("Transport closed");
      dispatcher ??= new Agent({ connect: { secureContext: contextFor(connection, ca) } });
      const response = await undiciFetch(
        input as string,
        {
          ...init,
          dispatcher,
          redirect: "manual",
        } as Parameters<typeof undiciFetch>[1],
      );
      const page = refusalPage(response);
      if (page !== null) {
        await response.body?.cancel();
        throw new AppError("fiscal.certificate_not_accepted", { page });
      }
      return response as unknown as Response;
    }) as typeof globalThis.fetch,
    close: async () => {
      closed = true;
      await dispatcher?.close();
    },
  };
}

const REFUSAL_PAGES = new Set(["erro4011.html", "erro4033.html"]);

function refusalPage(response: {
  status: number;
  url: string;
  headers: { get(name: string): string | null };
}): string | null {
  if (response.status < 300 || response.status > 399) return null;
  const location = response.headers.get("location");
  if (location === null) return null;
  let target: URL;
  try {
    target = new URL(location, response.url);
  } catch {
    return null;
  }
  const page = target.pathname.split("/").pop() ?? "";
  return REFUSAL_PAGES.has(page) ? page : null;
}

export interface TransportDeps {
  db: Database;
  ring: KeyRing;
  endpointFor: (certKind: CertKind) => string;
  fetchFor: (material: CertMaterial) => AeatTransport;
  observeTestReply?: FiscalDutyDeps["observeTestReply"];
  /** Once aborted, a request still waiting for its answer is given up. */
  signal?: AbortSignal;
  reportUnreadableReply?: FiscalDutyDeps["reportUnreadableReply"];
}

export interface ClientResolver {
  /** `DrainDeps.resolveClient`: `@waitron/fiscal` knows nothing about mTLS. */
  resolve: () => Promise<DrainClient>;
  /** Releases every transport this resolver built, and NEVER throws — neither for a transport whose
   * own `close()` rejects, nor for a logger that throws while reporting one. */
  closeAll: () => Promise<void>;
}

/**
 * `DrainDeps.resolveClient`, wired to the vault, plus the handle that releases what it built.
 * Built per pass by the drain seat (`./slot.ts`), so one pass's `closeAll` can never reach
 * another's transports. The certificate is read only when the sweep actually has work.
 */
export function aeatClientResolver(deps: TransportDeps, log?: FiscalDutyLog): ClientResolver {
  const open: AeatTransport[] = [];
  return {
    resolve: async () => {
      const material = await readCertMaterial(deps.db, deps.ring);
      const transport = deps.fetchFor(material);
      open.push(transport);
      const { signal } = deps;
      const send: typeof globalThis.fetch = signal
        ? (input, init) => transport.fetch(input, { ...init, signal })
        : transport.fetch;
      const options: ClientOptions = {
        endpoint: deps.endpointFor(material.certKind),
        fetch:
          deps.observeTestReply === undefined
            ? send
            : async (input, init) => {
                const response = await send(input, init);
                const receivedAt = new Date().toISOString();
                try {
                  const body = await response.clone().text();
                  deps.observeTestReply?.({ status: response.status, receivedAt, body });
                } catch {
                  // A failed preview must leave the original response for the submission client.
                }
                return response;
              },
      };
      const report = deps.reportUnreadableReply;
      const client = report ? watchedClient(options, report) : createClient(options);
      const certificateFingerprint = () => connections.get(material)?.details.fingerprint ?? null;
      return { ...client, certificateFingerprint };
    },
    closeAll: async () => {
      // Concurrently: this runs in the drain seat's `finally`, on the critical path of every pass.
      await Promise.allSettled(
        open.splice(0).map((transport) =>
          // Deferred into `.then` so a `close()` that throws synchronously becomes a rejection the
          // `.catch` handles, instead of escaping `.map` and abandoning the transports after it.
          Promise.resolve()
            .then(() => transport.close())
            .catch((error: unknown) => {
              try {
                // An `Agent` close failure is a socket-layer error with no secret in it, so its raw
                // `message` is safe to log.
                log?.("warn", "transport.close_failed", {
                  errorCode: isAppError(error) ? error.code : "unknown",
                  message: error instanceof Error ? error.message : String(error),
                });
              } catch {
                // Nothing left to report with.
              }
            }),
        ),
      );
    },
  };
}

const CODED_FAULT = /^Codigo\[(\d+)\]\.(.*)$/s;
const isServerFault = (faultCode: string) => /(?:^|:)(Server|Receiver)(?:[.]|$)/.test(faultCode);

export interface SendingRefusal {
  codigoError: number;
  mensajeError: string;
}

/** AEAT's code and words when it refused a whole sending for anything but a fault of its own. */
export function refusedSending(error: unknown): SendingRefusal | null {
  if (!(error instanceof VerifactuTransportError) || error.kind !== "soap" || error.cause)
    return null;
  if (!error.faultCode || isServerFault(error.faultCode)) return null;
  const [, codigo, mensaje] = CODED_FAULT.exec(error.faultReason ?? "") ?? [];
  if (codigo === undefined || AGENCY_SENDING_FAULT_CODES.includes(String(Number(codigo))))
    return null;
  return { codigoError: Number(codigo), mensajeError: mensaje!.trim() };
}

export function reportSampleFault(
  sample: NonNullable<FiscalDutyDeps["setupSample"]>,
  error: unknown,
) {
  if (!(error instanceof VerifactuTransportError) || error.kind !== "soap" || error.cause) return;
  const reason = error.faultReason;
  if (!reason || !error.faultCode) return;
  if (isServerFault(error.faultCode)) return sample.unavailable();
  const match = CODED_FAULT.exec(reason);
  sample.refused(match?.[1] ?? error.faultCode, match?.[2] ?? reason);
}
