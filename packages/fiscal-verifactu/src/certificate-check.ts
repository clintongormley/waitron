import { createClient, VerifactuTransportError } from "@waitron/verifactu";
import { firstCodeInCauseChain } from "@waitron/shared";
import type { CertKind, CertMaterial, AeatTransport } from "./aeat-transport.js";
import { localDate } from "./certificate-dates.js";
import { normaliseTaxId } from "./certificate-file.js";
import { certificateNotAccepted } from "./certificate-refusal.js";
import { CLOSED_CONNECTION_CODES } from "./certificate-closed-codes.js";

export type CheckRefusal =
  | { reason: "unreachable" }
  | { reason: "closed" }
  | { reason: "not_accepted" }
  | { reason: "aeat_refused"; details: { codigo: string; taxpayerNif: string } }
  | { reason: "aeat_fault"; details: { faultCode: string; faultReason: string } }
  | { reason: "aeat_http"; details: { status: number } }
  | { reason: "check_failed" };

export interface CheckTransport {
  endpointFor(kind: CertKind): string;
  fetchFor(material: CertMaterial): AeatTransport;
}

export type CheckResult = { ok: true; endpoint: string } | ({ ok: false } & CheckRefusal);

// Only 4112 has been measured (A1571): HTTP 200, faultcode `env:Client`.
const REFUSED_FAULT = /^Codigo\[4112\]\./;
const UNREACHABLE_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function classify(error: unknown, timedOut: boolean, taxId: string): CheckRefusal {
  if (!(error instanceof VerifactuTransportError)) return { reason: "check_failed" };
  if (error.kind === "soap") {
    if (REFUSED_FAULT.test(error.faultReason ?? "")) {
      return {
        reason: "aeat_refused",
        details: { codigo: "4112", taxpayerNif: normaliseTaxId(taxId) },
      };
    }
    return {
      reason: "aeat_fault",
      details: { faultCode: error.faultCode ?? "", faultReason: error.faultReason ?? "" },
    };
  }
  if (error.kind === "http") return { reason: "aeat_http", details: { status: error.status! } };
  if (certificateNotAccepted(error)) return { reason: "not_accepted" };
  if (timedOut) return { reason: "unreachable" };
  const code = firstCodeInCauseChain(
    error,
    (candidate) => UNREACHABLE_CODES.has(candidate) || CLOSED_CONNECTION_CODES.has(candidate),
  );
  if (code !== null && UNREACHABLE_CODES.has(code)) return { reason: "unreachable" };
  if (code !== null) return { reason: "closed" };
  return { reason: "check_failed" };
}

/** A read-only question to AEAT. Rejects, asking nothing, when `signal` has already aborted. */
export async function checkWithAuthority(input: {
  material: CertMaterial;
  taxpayer: { legalName: string; taxId: string };
  timeZone: string;
  now: Date;
  transport: CheckTransport;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<CheckResult> {
  input.signal?.throwIfAborted();
  const endpoint = input.transport.endpointFor(input.material.certKind);
  const transport = input.transport.fetchFor(input.material);
  const controller = new AbortController();
  const stop = () => controller.abort();
  input.signal?.addEventListener("abort", stop);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, input.timeoutMs ?? 30_000);
  const fetch = ((request, init) =>
    transport.fetch(request, { ...init, signal: controller.signal })) as typeof globalThis.fetch;
  const [year, month] = localDate(input.now, input.timeZone).split("-");
  try {
    await createClient({ endpoint, fetch }).consultar(
      { ObligadoEmision: { NombreRazon: input.taxpayer.legalName, NIF: input.taxpayer.taxId } },
      { Ejercicio: year!, Periodo: month! },
    );
    return { ok: true, endpoint };
  } catch (error) {
    return { ok: false, ...classify(error, timedOut, input.taxpayer.taxId) };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", stop);
    await Promise.resolve()
      .then(() => transport.close())
      .catch(() => undefined);
  }
}
