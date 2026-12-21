import { Agent, fetch as undiciFetch } from "undici";
import { AppError, isAppError } from "@waitron/shared";
import { withTransaction } from "@waitron/db";
import type { Database, DeploymentEnvironment } from "@waitron/db";
import { getCredential } from "@waitron/credentials";
import type { KeyRing } from "@waitron/credentials";
import {
  SOAP_ENDPOINTS,
  SOAP_ENDPOINTS_SELLO,
  VerifactuTransportError,
  createClient,
} from "@waitron/verifactu";
import type { VerifactuClient } from "@waitron/verifactu";
import type { FiscalDutyDeps, FiscalDutyLog } from "@waitron/fiscal";
import { openCertificateFile } from "./certificate-file.js";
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

export async function readCertMaterial(db: Database, ring: KeyRing): Promise<CertMaterial> {
  const payload = await withTransaction(db, (tx) =>
    getCredential(tx, ring, { purpose: "fiscal.aeat" }),
  );
  return certMaterialFrom(payload, { purpose: "fiscal.aeat" });
}

/** A drain's client. `certificateFingerprint` names the certificate it sends with, as an install
 * record's `fingerprint` names it, or null when the file does not open; it is read only after AEAT
 * refuses the certificate. */
export type DrainClient = VerifactuClient & {
  readonly certificateFingerprint?: () => string | null;
};

function fingerprintOf(material: CertMaterial): string | null {
  const opened = openCertificateFile(material.pfx, material.passphrase);
  return opened.ok ? opened.details.fingerprint : null;
}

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
  const dispatcher = new Agent({
    connect: {
      pfx: material.pfx,
      passphrase: material.passphrase,
      ...(ca === undefined ? {} : { ca }),
    },
  });
  return {
    fetch: (async (input, init) => {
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
    close: () => dispatcher.close(),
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
  observeAuthorityTime?: FiscalDutyDeps["observeAuthorityTime"];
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
      const client = createClient({
        endpoint: deps.endpointFor(material.certKind),
        fetch:
          deps.observeTestReply === undefined
            ? transport.fetch
            : async (input, init) => {
                const response = await transport.fetch(input, init);
                const receivedAt = new Date().toISOString();
                try {
                  const body = await response.clone().text();
                  deps.observeTestReply?.({ status: response.status, receivedAt, body });
                } catch {
                  // A failed preview must leave the original response for the submission client.
                }
                return response;
              },
      });
      const certificateFingerprint = () => fingerprintOf(material);
      if (deps.observeAuthorityTime === undefined) return { ...client, certificateFingerprint };
      return {
        certificateFingerprint,
        consultar: (header, filter) => client.consultar(header, filter),
        submit: async (header, records) => {
          const sentAt = new Date();
          let authorityTimestamp: string | null = null;
          try {
            const response = await client.submit(header, records);
            authorityTimestamp = response.DatosPresentacion?.TimestampPresentacion ?? null;
            return response;
          } finally {
            // Diagnostics must not discard a reply or replace the transport's own failure.
            try {
              deps.observeAuthorityTime!({ authorityTimestamp, sentAt, receivedAt: new Date() });
            } catch {
              /* The diagnostic observer has no authority over submission. */
            }
          }
        },
      };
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

export function reportSampleFault(
  sample: NonNullable<FiscalDutyDeps["setupSample"]>,
  error: unknown,
) {
  if (!(error instanceof VerifactuTransportError) || error.kind !== "soap" || error.cause) return;
  const reason = error.faultReason;
  if (!reason || !error.faultCode) return;
  if (/(?:^|:)(Server|Receiver)(?:[.]|$)/.test(error.faultCode)) return sample.unavailable();
  const match = /^Codigo\[(\d+)\]\.(.*)$/s.exec(reason);
  sample.refused(match?.[1] ?? error.faultCode, match?.[2] ?? reason);
}
