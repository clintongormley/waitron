import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { resumeTenderRefund } from "./tender-refund-sends.js";
import { refundAsManager, statusOf } from "./testing/bill-venue.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

// One refund window (plan Task 2c.2): a card refund through a tender that completes after its
// request has answered runs the settle check, at the till that asked for it.
let v: ReopenedSettleVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
  },
});

const venue = () => v.venue;
const { settledCardBill, reopenedWithDiscount, tenderRefundsOf } = settledBillSteps(venue);
const { ownSale, correctivesOf, reopeningsOf, printersOf } = reopenedSettleSteps(() => v);

describe("a card refund through a tender completing in the background", () => {
  it("closes the reopened bill it settles and prints the correction at the till that asked", async () => {
    const { tabId, cardId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await reopenedWithDiscount(tabId);
    venue().card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    const asked = await refundAsManager(
      { ...venue(), cookie: venue().cookie2 },
      tabId,
      cardId,
      "9.50",
      { overpaid: true },
    );
    expect(asked).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
    const [pending] = tenderRefundsOf(tabId);

    const resolved = await resumeTenderRefund(
      {
        db: venue().db,
        backend: venue().backend,
        admission: testTradingAdmission(),
        cfg: venue().cfg,
        clock: venue().clock,
        refundProviderFor: () => Promise.resolve(venue().card),
      },
      pending!.id,
      "loop",
    );

    expect(resolved.state).toBe("completed");
    const [corrective] = correctivesOf(saleId);
    expect(corrective).toMatchObject({ restatesSaleId: saleId, restated: 2050 });
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective!.id },
    ]);
    expect(printersOf(corrective!.id)).toEqual([{ printerId: v.printer2 }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(venue().db.all(sql`select state from refunds where id = ${pending!.id}`)).toEqual([
      { state: "completed" },
    ]);
  });
});
