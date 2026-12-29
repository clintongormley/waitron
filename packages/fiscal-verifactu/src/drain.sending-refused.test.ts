import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, nodeId } from "@waitron/shared";
import { createClient } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { makeAuthority } from "../test/certificate-fixtures.js";
import { appendPendingAlta, seedPendingEnvios } from "../test/drain-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { currentCertificateRefusedAt } from "./certificate-refusal.js";
import { latestInstall } from "./certificate-record.js";
import { drain, DEFAULT_SKIP_RETRY_MS } from "./drain.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { fiscalSubmissionDelayedSource, needsAttention } from "./submission-alerts.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
// `seedPendingEnvios` generates its records on 2026-07-20 at 19:20:30 +01:00.
const at = (minute: number) => new Date(Date.UTC(2026, 6, 20, 18, 21 + minute));

const fault = (code: string, side: string) =>
  `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault><faultcode>env:${side}</faultcode><faultstring>Codigo[${code}].Words of ${code}.</faultstring></env:Fault></env:Body></env:Envelope>`;

/** A box with one record waiting, and an AEAT that gives `answer` to each sending. */
async function box() {
  const seeded = await seedPendingEnvios(suite.db, { count: 1 });
  const aeat = createFakeAeat({ serverNow: at(0) });
  const state: {
    answer: { code: string; side?: string } | "line down" | "certificate refused" | "accepts";
    fingerprint?: string;
    toldWhileSending?: unknown;
  } = { answer: "accepts" };
  const client = createClient({
    endpoint: "https://example.test/soap",
    fetch: async (input, init) => {
      const { answer } = state;
      state.toldWhileSending = await told(0);
      if (answer === "line down") throw new Error("network down");
      if (answer === "certificate refused")
        throw new AppError("fiscal.certificate_not_accepted", { page: "erro4011.html" });
      if (answer === "accepts") return aeat.fetch(input, init);
      return new Response(fault(answer.code, answer.side ?? "Client"), { status: 200 });
    },
  });
  const send = (minute: number) =>
    drain(
      {
        db: suite.db,
        resolveClient: staticResolver({
          ...client,
          certificateFingerprint: () => state.fingerprint ?? null,
        }),
        environment: "production",
        skipRetryMs: DEFAULT_SKIP_RETRY_MS,
      },
      at(minute),
    );
  const told = (minute: number) =>
    withTransaction(suite.db, async (tx) => ({
      alerts: (await fiscalSubmissionDelayedSource.read({ tx, now: at(minute) })).map(
        ({ code, severity, params }) => ({ code, severity, params }),
      ),
      email: await needsAttention(tx, nodeId(seeded.nodeId)),
    }));
  return { seeded, state, send, told };
}

const DELAYED = "fiscal.submission_delayed";
const refusedBy = (codigo: string, count = 1) => ({
  alerts: [
    {
      code: DELAYED,
      severity: "error",
      params: { count, hours: 0, refused: true, codigo, mensaje: `Words of ${codigo}.` },
    },
  ],
  email: true,
});

// 1215 is a code for one record that refuses the whole sending when the heading carries the error.
it.each(["4107", "4112", "1215", "4102"])(
  "a sending refused with %s raises the alert, with AEAT's code and words, and the email on the first refusal, and the next sale is still recorded",
  async (code) => {
    const { seeded, state, send, told } = await box();
    state.answer = { code };
    expect(await told(0)).toEqual({ alerts: [], email: false });
    await send(1);
    expect(await told(1)).toEqual(refusedBy(code));
    await appendPendingAlta(suite.db, seeded, 2);
    expect(await told(2)).toEqual(refusedBy(code, 2));
  },
);

it.each([
  ...["3500", "3501", "4108", "4110", "4111", "4128", "4134", "1243"].map((code) => ({
    code,
    side: "Client",
  })),
  { code: "4107", side: "Server" },
])(
  "AEAT's own fault $code ($side) waits for the 4-hour warning and sends no email",
  async (answer) => {
    const { state, send, told } = await box();
    state.answer = answer;
    await send(1);
    expect(await told(1)).toEqual({ alerts: [], email: false });
    expect(await told(5 * 60)).toEqual({
      alerts: [{ code: DELAYED, severity: "warning", params: { count: 1, hours: 5 } }],
      email: false,
    });
  },
);

it("the alert stays when the line drops at the next try, and ends when AEAT accepts", async () => {
  const { state, send, told } = await box();
  state.answer = { code: "4107" };
  await send(1);
  state.answer = "line down";
  await send(10);
  expect(state.toldWhileSending).toEqual(refusedBy("4107"));
  expect(await told(10)).toEqual(refusedBy("4107"));

  state.answer = "accepts";
  expect((await send(30)).recordsAccepted).toBe(1);
  expect(await told(30)).toEqual({ alerts: [], email: false });
  const { rows } = await suite.db.execute<{ codigo: number }>(sql`
    select data ->> '$.codigoError' as codigo from verifactu_history
    where kind = 'aeat.answer_cleared'
  `);
  expect(rows).toEqual([{ codigo: 4107 }]);
});

it("only AEAT's newer answer shows when it refuses the certificate and the sending in turn, and another certificate ends the email", async () => {
  const { seeded, state, send, told } = await box();
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 1).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const install = async (minute: number) => {
    const file = makeAuthority().issue({ notAfter: new Date("2028-01-01T00:00:00Z") });
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: seeded.nodeId, now: () => at(minute) },
      { pfxBase64: file.pfx.toString("base64"), passphrase: file.passphrase, certKind: "sello" },
    );
    const installed = await withTransaction(suite.db, (tx) => latestInstall(tx, seeded.nodeId));
    state.fingerprint = installed!.fingerprint;
  };
  const refusedAt = () =>
    withTransaction(suite.db, (tx) => currentCertificateRefusedAt(tx, seeded.nodeId));
  await install(0);
  state.answer = "certificate refused";
  await send(1);
  expect(await told(1)).toEqual({ alerts: [], email: true });
  state.answer = { code: "4107" };
  await send(5);
  expect(await refusedAt()).toBeNull();
  expect(await told(5)).toEqual(refusedBy("4107"));
  state.answer = "certificate refused";
  await send(10);
  expect(await told(10)).toEqual({ alerts: [], email: true });
  await install(11);
  expect(await told(11)).toEqual({ alerts: [], email: false });
});

it.each([
  ["pendiente", "1243"],
  ["rechazado", "1239"],
])("one record left %s by code %s raises neither the alert nor the email", async (estado, code) => {
  const { told } = await box();
  await suite.db.execute(sql`
    update verifactu_submissions set estado = ${estado}, codigo_error = ${code}
  `);
  expect(await told(1)).toEqual({ alerts: [], email: false });
});
