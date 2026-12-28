import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { recordSale } from "@waitron/core";
import { invoiceSeries, sales, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { SaleForFiscalRecord } from "@waitron/fiscal";
import { decimal, jobOrigin, saleId as brandSaleId, seriesId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { collideAtAeat } from "../test/drain-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { recordTakeover } from "../test/takeover-fixture.js";
import { fixedVersionOf, saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { drain } from "./drain.js";
import { openFilingCase, recordCaseEvent } from "./filing-cases.js";
import type { FilingCaseCause } from "./filing-cases.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
let backend: VerifactuBackend;
let venue: Awaited<ReturnType<typeof seedTaxpayerWithSif>>;
let original: Awaited<ReturnType<typeof recordSale>>;

beforeEach(async () => {
  venue = await seedTaxpayerWithSif(suite.db);
  backend = new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    deploymentEnvironment: "production",
  });
  original = await withTransaction(suite.db, (tx) => recordSale(tx, backend, saleInput(venue)));
});

async function conflict(cause: FilingCaseCause, resolved = false) {
  await withTransaction(suite.db, async (tx) => {
    const opened = await openFilingCase(tx, {
      registroId: original.fiscal.recordId,
      cause,
      evidence: { codigo: 3000, mensaje: "Conflicting invoice identity", csv: null },
      now: steadyClock.now().instant,
    });
    if (resolved)
      await recordCaseEvent(tx, {
        caseRegistroId: opened.registroId,
        actionKey: randomUUID(),
        kind: "resolved",
        personId: await seedPerson(tx),
        action: "Recorded an administrator note",
        now: steadyClock.now().instant,
      });
  });
}

async function candidate(
  links: Partial<typeof sales.$inferInsert> = {},
): Promise<SaleForFiscalRecord> {
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, original.saleId));
  const [series] = await suite.db
    .select()
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, venue.seriesId));
  const id = brandSaleId(randomUUID());
  await suite.db.insert(sales).values({ ...row!, id, invoiceNumber: 2, ...links });
  return {
    origin: jobOrigin("readiness_test"),
    nodeId: venue.nodeId,
    saleId: id,
    seriesId: venue.seriesId,
    seriesCode: series!.code,
    invoiceNumber: 2,
    issuedAt: steadyClock.now().instant,
    offsetMinutes: 60,
    descriptionOfOperation: "Restaurant sale",
    total: decimal("14.41"),
    vatBreakdown: [
      { rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") },
      { rate: decimal("10.00"), base: decimal("2.10"), tax: decimal("0.21") },
    ],
    counterparty: null,
  };
}

const builders = ["sale", "void", "correction"] as const;
async function build(kind: (typeof builders)[number]) {
  const sale = await candidate(
    kind === "correction"
      ? { correctsSaleId: original.saleId, correctionReason: "article_80" }
      : {},
  );
  return withTransaction(suite.db, (tx) => {
    if (kind === "void")
      return backend.recordVoid(tx, original.saleId, "Incorrect invoice", venue.nodeId);
    if (kind === "correction")
      return backend.recordCorrection(
        tx,
        {
          ...sale,
          total: decimal("-14.41"),
          vatBreakdown: [
            { rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") },
            { rate: decimal("10.00"), base: decimal("-2.10"), tax: decimal("-0.21") },
          ],
        },
        { correctsSaleId: original.saleId, reason: "article_80" },
      );
    return backend.recordSale(tx, sale);
  });
}

describe("final fiscal builder conflict check", () => {
  it("does not stop an unrelated node's new sale", async () => {
    await conflict("fiscal.huella_divergente");
    const other = await seedTaxpayerWithSif(suite.db);
    await expect(
      withTransaction(suite.db, (tx) => recordSale(tx, backend, saleInput(other))),
    ).resolves.toMatchObject({ fiscal: { backend: "verifactu", state: "pending" } });
  });

  const openNewIdentity = () =>
    withTransaction(suite.db, async (tx) => {
      await tx.execute(
        sql`update verifactu_identities set revocado_en = ${steadyClock.now().instant.toISOString()} where node_id = ${venue.nodeId}`,
      );
      await tx.execute(sql`insert into verifactu_identities (id, node_id, nif, id_sistema_informatico, numero_instalacion, registrado_en)
        select ${randomUUID()}, node_id, nif, id_sistema_informatico, '2', registrado_en from verifactu_identities where node_id = ${venue.nodeId}`);
    });

  it.each([
    ["stops sales when this box's identity issued it", "same"],
    ["does not stop sales after a restore", "restore"],
    ["stops sales when this box numbered it after a restore", "new"],
    ["does not stop sales on the box that took over", "switch"],
  ])("another box's 57.00 held under the number of an invoice sent again %s", async (_, by) => {
    const now = steadyClock.now().instant;
    const { nif } = (await suite.db.select().from(verifactuIdentities))[0]!;
    let box = venue;
    if (by === "restore" || by === "new") await openNewIdentity();
    if (by === "new")
      original = await withTransaction(suite.db, (tx) => recordSale(tx, backend, saleInput(venue)));
    const { recordId } = original.fiscal;
    if (by === "switch") {
      box = await seedTaxpayerWithSif(suite.db, { nif });
      await recordTakeover(suite.db, venue.nodeId, box.nodeId);
      const ownSeries = { nodeId: box.nodeId, code: "B" };
      const [series] = await suite.db.insert(invoiceSeries).values(ownSeries).returning();
      box.seriesId = seriesId(series!.id);
    }
    await fixedVersionOf(suite.db, box.nodeId, original.saleId, "rechazado", "1239");
    await suite.db.execute(sql`update verifactu_submissions set
      proximo_intento_en = ${now.toISOString()}, estado = iif(registro_id = ${recordId}, 'rechazado', 'pendiente')`);
    const aeat = createFakeAeat({ serverNow: now });
    const issuer = { legalName: "Waitron SL", nif };
    await collideAtAeat(suite.db, aeat, issuer, recordId, { ImporteTotal: "57.00" });
    const resolveClient = async () => aeat.client();
    await drain({ db: suite.db, resolveClient, environment: "production", skipRetryMs: 1 }, now);
    const resend = (await suite.db.select().from(verifactuSubmissions)).at(-1);
    expect(resend).toMatchObject({ estado: "rechazado", codigoError: "3000" });
    const sale = withTransaction(suite.db, (tx) => recordSale(tx, backend, saleInput(box)));
    if (by === "same" || by === "new")
      await expect(sale).rejects.toMatchObject({ code: "sif.allocation_invalid" });
    else await expect(sale).resolves.toMatchObject({ fiscal: { state: "pending" } });
  });

  it("does not stop the current identity for a retired identity's conflict", async () => {
    await conflict("fiscal.duplicado_anulado");
    await openNewIdentity();
    await expect(
      withTransaction(suite.db, (tx) => recordSale(tx, backend, saleInput(venue))),
    ).resolves.toMatchObject({ fiscal: { backend: "verifactu", state: "pending" } });
    expect(
      (
        await suite.db.execute(
          sql`select registro_id from verifactu_submissions where case_opened_at is not null`,
        )
      ).rows,
    ).toHaveLength(1);
  });

  for (const kind of builders) {
    it.each(["fiscal.huella_divergente", "fiscal.duplicado_anulado"] as const)(
      `${kind} refuses the first active %s without appending a record`,
      async (cause) => {
        await conflict(cause, true);
        const before = await suite.db.execute(sql`select * from verifactu_records`);
        await expect(build(kind)).rejects.toMatchObject({
          code: "sif.allocation_invalid",
          params: { reason: "conflict_requires_administrator" },
        });
        expect(await suite.db.execute(sql`select * from verifactu_records`)).toEqual(before);
      },
    );
    it(`${kind} still builds beside an unrelated filing refusal`, async () => {
      await conflict("fiscal.registro_rechazado");
      await expect(build(kind)).resolves.toMatchObject({ backend: "verifactu", state: "pending" });
      expect((await suite.db.execute(sql`select id from verifactu_records`)).rows).toHaveLength(2);
    });
  }
});
