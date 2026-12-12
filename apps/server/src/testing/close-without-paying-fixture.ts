import { and, eq, ne, sql } from "drizzle-orm";
import { kitchenStations, orderDrafts, taxpayer, workingOrders, type Database } from "@waitron/db";
import { setTakeawayVatRate } from "@waitron/menu";
import { createPrinter } from "@waitron/printing";
import { saleId as brandSaleId, thousandthsToDecimal, type SaleId } from "@waitron/shared";
import { attachPrinterToStation } from "../station-printers.js";
import { markServed } from "../working-order-serving.js";
import { takeBillPayment } from "./bill-payment-fixture.js";
import { saveDraftForTest } from "./draft-command-fixture.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./party-venue.js";
import { saveSetMenuDraft } from "./set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  addSpecLunch,
  printSpecBill,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
  type SpecExtra,
  type SpecLunch,
  type SpecVenue,
} from "./set-menu-spec-fixture.js";

export type CloseBill = { partyId: string; tabId: string };

export interface CloseVenue {
  spec: SpecVenue;
  lunch: SpecLunch;
  /** The full menu's own offers of the spec's dishes. */
  offers: Partial<Record<string, string>>;
}

/** The set-menu spec venue, its dishes and the Lunch menu on its full menu. Taken away, the Burger
 * is at 10% and the wine at 21%. */
export async function setupCloseVenue(db: Database): Promise<CloseVenue> {
  const spec = await setupSetMenuSpecVenue(db);
  const offers = await addSpecDishesToFullMenu(spec);
  const lunch = await addSpecLunch(spec);
  await inTx(spec.venue, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    await setTakeawayVatRate(tx, spec.venue.productId("Burger"), "10.00");
    await setTakeawayVatRate(tx, spec.venue.productId("Red wine bottle"), "21.00");
  });
  return { spec, lunch, offers };
}

/** Gives every kitchen station one new printer; answers its id. */
export const attachKitchenPrinter = (venue: PartyVenue): Promise<string> =>
  inTx(venue, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: "Kitchen",
      transport: "cloud_poll",
      pollId: crypto.randomUUID(),
    });
    for (const station of await tx.select().from(kitchenStations))
      await attachPrinterToStation(tx, { stationId: station.id, printerId: id });
    return id;
  });

/** What a suite does to the bills of the venue `at` answers. */
export function closeBillHelpers(at: () => CloseVenue) {
  const rowNamed = async (bill: CloseBill, name: string, nth = 0) =>
    (await specRows(at().spec, bill.tabId)).filter((row) => row.name === name)[nth]!;

  /** Every row of every table, by table. */
  function everyRow() {
    const { db } = at().spec.venue;
    const tables = db.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`,
    );
    return Object.fromEntries(
      tables.map(({ name }) => [name, db.all(sql`select * from ${sql.identifier(name)}`)]),
    );
  }

  return {
    rowNamed,
    everyRow,

    /** Every row but the sign-in's own and the device's last-seen time, which each request may
     * stamp. */
    bookRows() {
      const rows = everyRow();
      const devices = rows.devices!.map((device) => ({
        ...(device as object),
        last_seen_at: null,
      }));
      return { ...rows, till_sessions: [], devices };
    },

    /** A dish `personId` has added to the bill and not sent. */
    leaveUnsent(bill: CloseBill, name: string, personId: string) {
      const { spec, offers } = at();
      const line = {
        menuItemId: offers[name] ?? spec.venue.item(name),
        menuVersionId: spec.daily.versionId,
        quantity: "1",
      };
      return inTx(spec.venue, (tx) =>
        saveDraftForTest(tx, bill.partyId, personId, {
          billId: bill.tabId,
          draftId: null,
          revision: 0,
          lines: [line],
        }),
      );
    },

    /** The states of the bill's drafts, those sent aside. */
    async draftStates(bill: CloseBill) {
      const unsent = and(eq(orderDrafts.billId, bill.tabId), ne(orderDrafts.state, "submitted"));
      const rows = await at().spec.venue.db.select().from(orderDrafts).where(unsent);
      return rows.map(({ state }) => state);
    },

    async seated(dining: "eat_in" | "takeaway" = "eat_in"): Promise<CloseBill> {
      const { venue } = at().spec;
      const bill = await seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));
      await inTx(venue, (tx) =>
        tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, bill.tabId)),
      );
      return bill;
    },

    /** Sends full-menu dishes to the bill, fired unless told. */
    async sendDishes(
      bill: CloseBill,
      dishes: { name: string; quantity?: string; extras?: SpecExtra[] }[],
      release: "fire" | "hold" = "fire",
    ) {
      const { spec, offers } = at();
      const draft = await saveSetMenuDraft(
        spec.venue,
        bill,
        ...dishes.map(({ name, quantity = "1", extras }) => ({
          menuItemId: offers[name] ?? spec.venue.item(name),
          menuVersionId: spec.daily.versionId,
          quantity,
          ...(extras === undefined ? {} : { extras }),
        })),
      );
      await sendSpecDraft(spec, bill.partyId, draft.id, release);
    },

    async serve(bill: CloseBill, name: string, nth = 0, portions?: string) {
      const { venue } = at().spec;
      const { id, quantity } = await rowNamed(bill, name, nth);
      const command = await commandFor(venue, bill.partyId);
      await inTx(venue, (tx) =>
        markServed(
          tx,
          venue.cfg,
          bill.partyId,
          [{ lineId: id, quantity: portions ?? thousandthsToDecimal(quantity) }],
          { ...command, submissionId: crypto.randomUUID() },
        ),
      );
    },

    payCash: (bill: CloseBill, amount: string, ownReceipt = false) =>
      takeBillPayment(
        specDeps(at().spec),
        at().spec.venue.cfg,
        bill.tabId,
        {
          submissionId: crypto.randomUUID(),
          kind: "contribution",
          amount,
          method: "cash",
          tendered: amount,
          applied: amount,
          tip: "0.00",
          ...(ownReceipt ? { ownReceipt } : {}),
        },
        at().spec.venue.operator,
      ),

    print: async (bill: CloseBill): Promise<SaleId> =>
      brandSaleId((await printSpecBill(at().spec, bill.partyId, bill.tabId)).saleId!),
  };
}
