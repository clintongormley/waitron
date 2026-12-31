import {
  makeAuthority,
  personalSubject,
} from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import type { FiscalContribution } from "@waitron/fiscal";
import { createFakeAeat, type FakeAeat } from "@waitron/verifactu/testing";
import { expect, vi, type MockInstance } from "vitest";
import type { StartedServer } from "../boot.js";

const TEST_SERVICE = "https://prewww10.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP";
const SUBMISSION = "RegFactuSistemaFacturacion";
const DAY_MS = 86_400_000;
export const CERTIFICATE_CARD = "/management-api/fiscal-certificate";

/** Every request made through `undici`'s `fetch`, and the stand-in answering at AEAT's test address. */
export const aeatNetwork = {
  asked: [] as { address: string; body: string }[],
  aeat: undefined as typeof globalThis.fetch | undefined,
};

/** The factory of a test's `vi.mock("undici")`: its `fetch` reaches no network. The global `fetch`,
 * undici's other calls and child processes are not caught. */
export async function undiciWithoutNetwork(original: () => Promise<typeof import("undici")>) {
  const actual = await original();
  return {
    ...actual,
    fetch: async (input: string | URL, init: RequestInit = {}) => {
      const address = String(input);
      aeatNetwork.asked.push({ address, body: String(init.body) });
      if (aeatNetwork.aeat === undefined || address !== TEST_SERVICE)
        throw new Error("no network here");
      const { method, headers, body, signal } = init;
      const reply = await aeatNetwork.aeat(address, { method, headers, body, signal });
      // `undici`'s own class, as the real transport returns: Hono replaces the global one with a
      // class whose `text` the filing client cannot wrap.
      return new actual.Response(await reply.text(), { status: reply.status });
    },
  };
}

/** Forgets what was asked, and answers as AEAT from now on. */
export function standInForAeat(): FakeAeat {
  aeatNetwork.asked = [];
  // An hour ahead, so a sale made during the test is never later than AEAT's clock.
  const aeat = createFakeAeat({
    serverNow: new Date(Date.now() + 3_600_000),
    tiempoEsperaInicial: 1,
  });
  aeatNetwork.aeat = aeat.fetch;
  return aeat;
}

export function expectOnlyTheCertificateCheck(): void {
  expect(aeatNetwork.asked).toEqual([{ address: TEST_SERVICE, body: expect.any(String) }]);
  expect(aeatNetwork.asked[0]!.body).toContain("ConsultaFactuSistemaFacturacion");
  expect(aeatNetwork.asked[0]!.body).not.toContain(SUBMISSION);
}

/** A check in Preparation asks with a sample invoice, whose own series begins with T. */
export function expectOnlyTheSampleInvoice(): void {
  expect(aeatNetwork.asked).toEqual([{ address: TEST_SERVICE, body: expect.any(String) }]);
  expect(aeatNetwork.asked[0]!.body).toContain(SUBMISSION);
  expect(aeatNetwork.asked[0]!.body).toMatch(/>T[0-9a-f]{12}-[^<]+</i);
}

/** The check's sample invoice is sent by the module's own `drain`: the only call so far. */
export function expectOnlyTheSamplesDrain(drain: MockInstance<FiscalContribution["drain"]>): void {
  expect(drain.mock.calls).toEqual([
    [expect.objectContaining({ setupSample: expect.anything() }), expect.any(Date)],
  ]);
  drain.mockClear();
}

/** What a save sends to install a first certificate, issued to `taxId`, or to a person when null. */
export function firstCertificate(taxId: string | null) {
  const file = makeAuthority().issue({
    ...(taxId === null
      ? personalSubject
      : { organizationIdentifier: `VATES-${taxId}`, organisation: "Cards SL" }),
    policies: ["0.4.0.194112.1.1"],
    notBefore: new Date(Date.now() - 30 * DAY_MS),
    notAfter: new Date(Date.now() + 300 * DAY_MS),
  });
  return {
    pfxBase64: file.pfx.toString("base64"),
    passphrase: file.passphrase,
    expectedRevision: null,
  };
}

export const SENDING_RUN_MS = 20_000;

/** Waits for a finished run of the sending job other than the one begun at `after`, and answers
 * when it began. */
export function sendingRun(server: StartedServer, after: string | null = null): Promise<string> {
  return vi.waitFor(
    () => {
      const job = server.health.readJobs!()["fiscal.drain"]!;
      expect(job.state).toBe("waiting");
      expect(job.lastRunAt).not.toBe(after);
      return job.lastRunAt!;
    },
    { timeout: SENDING_RUN_MS, interval: 50 },
  );
}
