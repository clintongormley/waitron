import { TORTE } from "./venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  parties,
  sales,
  taxpayer,
  workingOrders,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { readBillEditState, readPartyBillIds } from "../bill-editing.js";
import { partyFamily } from "../parties.js";
import { systemClock } from "../till-backend.js";
import { closeBillDeferredTx, type DeferredCloseDeps } from "../deferred-close.js";
import type { CloseDeferredRequest } from "../deferred-close-types.js";
import { parkOrder } from "../working-order-open.js";
import { readOrderRevision } from "../working-order-context.js";
import { inTx, provisionBillVenue, seatedWith, type BillVenue } from "./bill-venue.js";
import { issueOrderInvoice } from "./issue-order.js";
import { placeOrder, setOrderInvoiceChoice } from "./order-writer-fixture.js";
import { testTradingAdmission } from "./trading-admission.js";
import { tableSnapshot } from "./table-snapshot.js";
import { offerProducts } from "./zone-offers.js";

/** The fiscal records and their outbox rows, by id: a refused close adds to neither. */
export function fiscalWrites(db: Database) {
  return {
    records: db.all(sql`select id from verifactu_records order by id`),
    outbox: db.all(sql`select registro_id from verifactu_submissions order by registro_id`),
  };
}

export const RECIPIENT = {
  taxId: "B12345674",
  legalName: "Customer SL",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A Veri*Factu bill venue with a Counter zone and a taxpayer domicile, for full invoices. */
export async function deferredCloseVenue(db: Database) {
  const venue = await provisionBillVenue(db);
  const counterZone = (
    await inTx(venue, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
  ).zoneId;
  await inTx(venue, (tx) =>
    tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
  );
  return deferredCloseKit(venue, counterZone);
}

export type DeferredCloseKit = ReturnType<typeof deferredCloseKit>;

export function deferredCloseKit(venue: BillVenue, counterZone: string) {
  function depsWith(over: Partial<DeferredCloseDeps> = {}): DeferredCloseDeps {
    return {
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      admitPartyRelease: () => Promise.resolve("allowed"),
      ...over,
    };
  }

  function close(
    request: CloseDeferredRequest,
    deps = depsWith(),
    as: { actorId?: string; cfg?: BillVenue["cfg"] } = {},
  ) {
    return withTransaction(venue.db, (tx) =>
      closeBillDeferredTx(tx, deps, as.cfg ?? venue.cfg, request, as.actorId ?? venue.operatorId),
    );
  }

  async function partyEdits(tx: Transaction, partyId: string) {
    const edits = [];
    for (const billId of (await readPartyBillIds(tx, await partyFamily(tx, partyId))).sort())
      edits.push(await readBillEditState(tx, billId));
    return edits;
  }

  /** The request staff would send for the bill as it stands now. */
  async function requestFor(
    billId: string,
    expectedTotal: string,
    partyId: string | null,
    over: Partial<CloseDeferredRequest> = {},
  ): Promise<CloseDeferredRequest> {
    return inTx(venue, async (tx) => {
      const [order] = await tx
        .select({ revision: workingOrders.revision, invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId));
      const [party] =
        partyId === null ? [] : await tx.select().from(parties).where(eq(parties.id, partyId));
      return {
        id: billId,
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        expectedEdit: partyId === null ? null : await readBillEditState(tx, billId),
        expectedTotal,
        invoiceType: order!.invoiceType,
        recipient: order!.invoiceType === "F1" ? RECIPIENT : null,
        receiptLanguage: venue.cfg.locale,
        delivery: null,
        partyFinish:
          party === undefined
            ? null
            : {
                partyId: party.id,
                expectedPartyRevision: party.revision,
                expectedEdits: await partyEdits(tx, party.id),
              },
        ...over,
      };
    });
  }

  /** A counter order of one Torte (18.00), parked and, unless `open`, placed. */
  async function counterOrder(state: "open" | "placed", issued = false): Promise<string> {
    const id = randomUUID();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(deps, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      zoneId: counterZone,
      operatorId: venue.operatorId,
    });
    if (issued)
      await issueOrderInvoice(
        { ...deps, admission: testTradingAdmission() },
        venue.cfg,
        id,
        venue.operatorId,
      );
    if (state === "placed")
      await placeOrder(
        { ...deps, admission: testTradingAdmission() },
        venue.cfg,
        id,
        venue.operatorId,
      );
    return id;
  }

  /** A €12.00 full invoice to `RECIPIENT`, issued for a seated party, and its sale. */
  async function issuedFullInvoice() {
    const party = await seatedWith(venue, "House salad");
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, party.tabId, {
      revision: await inTx(venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await issueOrderInvoice(
      {
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, party.tabId)),
    );
    return { party, saleId: sale!.id };
  }

  /** Every row of the venue, which a refused, replayed or rolled-back close leaves as it was. */
  function ledger() {
    return tableSnapshot(venue.db);
  }

  function latestRecordMs(): number {
    const [row] = venue.db.all<{ at: string }>(sql`
      select fecha_hora_huso_gen_registro as at from verifactu_records
      order by fecha_hora_huso_gen_registro desc, id desc limit 1
    `);
    return new Date(row!.at).getTime();
  }

  return {
    venue,
    counterZone,
    depsWith,
    close,
    requestFor,
    counterOrder,
    issuedFullInvoice,
    ledger,
    latestRecordMs,
  };
}

/** A clock whose every reading is `ms`. */
export function clockAt(ms: number): TrustedClock {
  const base = systemClock();
  const reading = { ...base.now(), instant: new Date(ms), offsetMinutes: 60 };
  return { ...base, now: () => reading };
}

export async function refusal(run: Promise<unknown>): Promise<AppError> {
  const error = await run.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof AppError)) throw new Error(`expected a refusal, got ${String(error)}`);
  return error;
}
