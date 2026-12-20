import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import {
  correctionReasonFor,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
} from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { advanceOutcomes } from "./advance-outcomes.js";
import { sales } from "./sales.js";
import { invoiceSeries } from "./series.js";

const PERSON = "cccccccc-0000-4000-8000-000000000003";
const AT = "2026-12-14T20:00:00.000Z";

describe("advance_outcomes", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let deviceId: string;
  let nodeId: string;
  let seriesId: string;
  let nextInvoice = 0;
  let advance: string;

  async function sale(total: number, correctsSaleId?: string): Promise<string> {
    nextInvoice += 1;
    const [row] = await db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: nextInvoice,
        issuedAt: AT,
        issuedOffsetMinutes: 0,
        total,
        correctsSaleId,
        correctionReason: correctionReasonFor({ correctsSaleId }),
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning({ id: sales.id });
    return row!.id;
  }

  beforeEach(async () => {
    db = suite.db;
    await seedPerson(db, { id: PERSON, displayName: "Manager" });
    await seedVenue(db, { name: "Outcomes", invoiceLocales: ["es"] });
    nodeId = await seedNode(db);
    ({ deviceId } = await seedDevice(db));
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "S", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    seriesId = series!.id;
    advance = await sale(4000);
  });

  it("a kept row names its corrective", async () => {
    const corrective = await sale(-4000, advance);
    const [row] = await db
      .insert(advanceOutcomes)
      .values({
        advanceSaleId: advance,
        correctiveSaleId: corrective,
        outcome: "kept",
        amount: 4000,
        recordedBy: PERSON,
      })
      .returning();
    expect(row).toMatchObject({
      advanceSaleId: advance,
      correctiveSaleId: corrective,
      outcome: "kept",
      amount: 4000,
      recordedBy: PERSON,
    });
    expect(Number.isNaN(Date.parse(row!.createdAt))).toBe(false);
  });

  it("a vat_given_back row with a corrective, and a kept row without one, are refused", async () => {
    const withCorrective = await captureError(async () =>
      db.insert(advanceOutcomes).values({
        advanceSaleId: advance,
        correctiveSaleId: await sale(-4000, advance),
        outcome: "vat_given_back",
        amount: 364,
        recordedBy: PERSON,
      }),
    );
    expect(checkFailed(withCorrective, "advance_outcomes_corrective_ck")).toBe(true);
    const keptWithout = await captureError(async () =>
      db.insert(advanceOutcomes).values({
        advanceSaleId: advance,
        correctiveSaleId: null,
        outcome: "kept",
        amount: 4000,
        recordedBy: PERSON,
      }),
    );
    expect(checkFailed(keptWithout, "advance_outcomes_corrective_ck")).toBe(true);
    await db.insert(advanceOutcomes).values({
      advanceSaleId: advance,
      correctiveSaleId: null,
      outcome: "vat_given_back",
      amount: 364,
      recordedBy: PERSON,
    });
  });

  it("a second outcome for one corrective, a second vat_given_back for one advance and an amount of 0 are refused", async () => {
    const corrective = await sale(-4000, advance);
    await db.insert(advanceOutcomes).values({
      advanceSaleId: advance,
      correctiveSaleId: corrective,
      outcome: "kept",
      amount: 4000,
      recordedBy: PERSON,
    });
    const sameCorrective = await captureError(async () =>
      db.insert(advanceOutcomes).values({
        advanceSaleId: advance,
        correctiveSaleId: corrective,
        outcome: "given_back",
        amount: 4000,
        recordedBy: PERSON,
      }),
    );
    expect(
      refusalOn(sameCorrective, UNIQUE_VIOLATION, {
        table: "advance_outcomes",
        columns: ["corrective_sale_id"],
      }),
    ).toBe(true);

    const vat = { advanceSaleId: advance, outcome: "vat_given_back", recordedBy: PERSON } as const;
    await db.insert(advanceOutcomes).values({ ...vat, amount: 364 });
    const secondVat = await captureError(async () =>
      db.insert(advanceOutcomes).values({ ...vat, amount: 100 }),
    );
    expect(
      refusalOn(secondVat, UNIQUE_VIOLATION, {
        table: "advance_outcomes",
        columns: ["advance_sale_id"],
      }),
    ).toBe(true);
    // A second advance may still have its own VAT given back.
    await db
      .insert(advanceOutcomes)
      .values({ ...vat, advanceSaleId: await sale(6000), amount: 545 });

    const zero = await captureError(async () =>
      db.insert(advanceOutcomes).values({
        advanceSaleId: advance,
        correctiveSaleId: await sale(-1000, advance),
        outcome: "given_back",
        amount: 0,
        recordedBy: PERSON,
      }),
    );
    expect(checkFailed(zero, "advance_outcomes_amount_ck")).toBe(true);
  });

  it("an update and a delete are refused", async () => {
    const [row] = await db
      .insert(advanceOutcomes)
      .values({
        advanceSaleId: advance,
        correctiveSaleId: await sale(-4000, advance),
        outcome: "kept",
        amount: 4000,
        recordedBy: PERSON,
      })
      .returning({ id: advanceOutcomes.id });
    const changed = await captureError(() =>
      db.update(advanceOutcomes).set({ amount: 1 }).where(eq(advanceOutcomes.id, row!.id)),
    );
    expect(triggerRaised(changed, "advance_outcomes is append-only")).toBe(true);
    const removed = await captureError(() =>
      db.delete(advanceOutcomes).where(eq(advanceOutcomes.id, row!.id)),
    );
    expect(triggerRaised(removed, "advance_outcomes is append-only")).toBe(true);
  });
});
