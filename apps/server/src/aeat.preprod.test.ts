import { describe, expect, it } from "vitest";
import { SOAP_ENDPOINTS, createClient } from "@waitron/verifactu";
import { mtlsFetch } from "@waitron/fiscal-verifactu/src/aeat-transport.js";

// Supplied by the operator at run time, never committed and never defaulted. Absent means the
// suite has nothing to prove, so it skips rather than inventing material.
const pfxBase64 = process.env.WAITRON_CERT_CHECK_PFX_BASE64;
const passphrase = process.env.WAITRON_CERT_CHECK_PASSPHRASE;
const nif = process.env.WAITRON_CERT_CHECK_NIF;
const legalName = process.env.WAITRON_CERT_CHECK_LEGAL_NAME;

const configured =
  pfxBase64 !== undefined &&
  passphrase !== undefined &&
  nif !== undefined &&
  legalName !== undefined;

describe.runIf(configured)("AEAT pre-production, real certificate", () => {
  it("completes an mTLS handshake and answers a query", async () => {
    const transport = mtlsFetch({
      pfx: Buffer.from(pfxBase64!, "base64"),
      passphrase: passphrase!,
      certKind: "representante",
    });
    const client = createClient({
      endpoint: SOAP_ENDPOINTS.preproduction,
      fetch: transport.fetch,
    });

    // `consultar`, never `submit`: a query files nothing. This proves the certificate, the TLS
    // chain, the endpoint, the SOAP envelope and the response parser — everything except the act
    // of filing — and it is safe to run repeatedly.
    const response = await client.consultar(
      { ObligadoEmision: { NombreRazon: legalName!, NIF: nif! } },
      { Ejercicio: "2026", Periodo: "07" },
    );

    // Deliberately weak: ANY parsed response means the whole chain worked. An empty result is a
    // success — this taxpayer has filed nothing yet, which is exactly the expected state.
    expect(response).toBeDefined();
    console.log("AEAT query response:", JSON.stringify(response, null, 2));
  });
});
