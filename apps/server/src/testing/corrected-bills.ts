import { seedUnserved } from "./kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect } from "vitest";
import { listAdjustmentReasons, readPendingDiscounts } from "@waitron/adjustments";
import { recordCustomerReissue, recordReissue } from "@waitron/core";
import {
  persons,
  readLiveSeriesIdTx,
  taxpayer,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { readBillBalance } from "../bill-balance.js";
import { readBillEditState } from "../bill-editing.js";
import { closeReopenedBill } from "../bill-reopen-close.js";
import type { GiveBackLine } from "../give-back-read.js";
import { payForItems, previewPayForItems, type ItemPick } from "../pay-for-items.js";
import { mountTillApi } from "../till-api.js";
import type { TillSaleResult } from "../till-sale.js";
import { readTransactionReceipt } from "../transaction-receipt.js";
import { readOrderRevision } from "../working-order-context.js";
import { takeBillPayment } from "./bill-payment-fixture.js";
import { send, type BillVenue } from "./bill-venue.js";
import { cancelItemForTest } from "./cancel-line.js";
import { correctCustomer, replaceRefused } from "./customer-fix.js";
import { ask, giveBackBody } from "./full-invoice-give-back.js";
import { placeGroups } from "./group-submit-fixture.js";
import { LIGHTHOUSE } from "./moved-deferred-invoice.js";
import { setOrderInvoiceChoice } from "./order-writer-fixture.js";
import { inTx, seatWithNoAllergies, type PartyVenue } from "./party-venue.js";
import { reopenBillForStaff } from "../bill-reopen-actions.js";
import { sessionCookieForTest } from "./session-device.js";
import {
  addSpecDish,
  addSpecDishesToFullMenu,
  addSpecLunch,
  offerOnFullMenu,
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specPayRequest,
  specRows,
  type SpecVenue,
} from "./set-menu-spec-fixture.js";

export interface CorrectedBillVenue {
  spec: SpecVenue;
  venue: PartyVenue;
  app: Hono;
  ownerId: string;
  /** The owner, signed in on the venue's till. */
  cookie: string;
  card: SimulatorPaymentProvider;
  /** The full menu's offer of each dish made for these bills, by name. */
  offers: Record<string, string>;
  reasonId: string;
  /** `ahead`: how far ahead of the right time the box's clock is, in ms. */
  clock: { ahead: number };
  /** The events logged, oldest first. */
  logged: string[];
}

export type Bill = { partyId: string; tabId: string };
export type OrderedDish = { name: string; quantity: string; bread?: boolean };

const HARBOUR = { taxId: "B12345674", legalName: "Harbour Foods", countryCode: "ES" };
const HARBOUR_ADDRESS = "2 Main Street, 28013 Madrid, Madrid";

/** The set-menu spec venue with its dishes, a Ham the Daily menu lists at 3.00 more, the Lunch menu's
 * Lemonade, four oddly priced dishes and a free one on the full menu, and a clock a test can put wrong. */
export async function setupCorrectedBills(db: Database): Promise<CorrectedBillVenue> {
  const spec = await setupSetMenuSpecVenue(db);
  const { venue } = spec;
  const right = venue.clock;
  const clock = { ahead: 0 };
  venue.clock = {
    ...right,
    now: () => {
      const reading = right.now();
      return { ...reading, instant: new Date(reading.instant.getTime() + clock.ahead) };
    },
  };
  const offers: Record<string, string> = {
    ...(await addSpecDishesToFullMenu(spec)),
    Ham: await addSpecDish(spec, "Ham", "12.00", 300),
    Olives: await addSpecDish(spec, "Olives", "3.35"),
    Figs: await addSpecDish(spec, "Figs", "3.35"),
    Coffee: await addSpecDish(spec, "Coffee", "1.45"),
    Cake: await addSpecDish(spec, "Cake", "4.95"),
    "Tap water": await addSpecDish(spec, "Tap water", "0.00"),
  };
  offers.Lemonade = await offerOnFullMenu(spec, (await addSpecLunch(spec)).lemonadeId);
  await db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const [owner] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  const ownerId = owner!.id;
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId: ownerId, pin: "1234" }),
  );
  const card = new SimulatorPaymentProvider(db);
  const app = new Hono();
  mountTillApi(
    app,
    {
      ...specDeps(spec),
      cardProvider: card,
      cfg: venue.cfg,
      venueLocale: "es-ES",
      secureCookies: false,
    },
    () => {},
  );
  const cookie = await sessionCookieForTest(db, token);
  return {
    spec,
    venue,
    app,
    ownerId,
    cookie,
    card,
    offers,
    reasonId: reason!.id,
    clock,
    logged: [],
  };
}

/** Steps on a bill of {@link setupCorrectedBills}' venue, all by its owner on its till. */
export function correctedBills(current: () => CorrectedBillVenue) {
  const deps = () => {
    const { spec, card, logged } = current();
    return {
      ...specDeps(spec),
      provider: card,
      log: (_level: string, event: string) => void logged.push(event),
    };
  };

  /** What core's filing calls need, filing in the live series of `purpose`. */
  async function filing(tx: Transaction, purpose: "full" | "full_corrective") {
    const { cfg, clock, operator } = current().venue;
    const { origin, nodeId, locale } = cfg;
    return {
      base: { origin, nodeId, clock, operationDescription: "Restaurante" },
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, nodeId, purpose)),
      operatorId: operator.personId,
      authz: { sessionId: operator.sessionId },
      invoice: { locale, invoiceLocales: [locale] },
    };
  }

  const fixVenue = () => {
    const { venue, ownerId } = current();
    return { ...venue, deviceId: venue.cfg.origin.deviceId, adminId: ownerId };
  };

  const steps = {
    /** A bill at a fresh table, its dishes served; one to take away sells some at another rate. */
    async bill(dishes: readonly OrderedDish[], dining?: "takeaway"): Promise<Bill> {
      const { spec, venue } = current();
      const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
      if (dining !== undefined)
        await venue.db
          .update(workingOrders)
          .set({ dining })
          .where(eq(workingOrders.id, bill.tabId));
      await steps.order(bill, dishes);
      await serveSpecBill(spec, bill.partyId, bill.tabId);
      return bill;
    },

    order(bill: Bill, dishes: readonly OrderedDish[]) {
      const { spec, venue, offers } = current();
      return inTx(venue, (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          operatorId: venue.operator.personId,
          billId: bill.tabId,
          groups: [
            {
              lines: dishes.map(({ name, quantity, bread }) => ({
                menuItemId: offers[name] ?? venue.item(name),
                quantity,
                ...(bread === true ? { extras: [spec.bread] } : {}),
              })),
              release: "fire",
            },
          ],
        }),
      );
    },

    /** Prints the bill; its receipt or invoice. */
    async print(bill: Bill): Promise<string> {
      return (await printSpecBill(current().spec, bill.partyId, bill.tabId)).saleId!;
    },

    async chooseFullInvoice(bill: Bill) {
      const { db, backend, cfg } = current().venue;
      await setOrderInvoiceChoice(db, backend, cfg, bill.tabId, {
        revision: await inTx({ db }, (tx) => readOrderRevision(tx, bill.tabId)),
        invoiceType: "F1",
        recipient: { ...HARBOUR, address: HARBOUR_ADDRESS },
      });
    },

    /** Pay for items of `picks`, for what its preview says; that amount. */
    async payForItems(
      bill: Bill,
      picks: ItemPick[],
      how: "cash" | "reader" | "declined" = "cash",
    ): Promise<string> {
      const { spec, venue } = current();
      const cash = how === "cash";
      const { total } = await previewPayForItems(
        deps(),
        venue.cfg,
        bill.tabId,
        cash
          ? { picks, method: "cash", tendered: "500.00" }
          : { picks, method: "card", entry: "reader" },
        venue.operator,
        null,
      );
      const request = await specPayRequest(spec, bill, picks, {
        applied: total,
        ...(cash ? { method: "cash", tendered: total } : { method: "card", entry: "reader" }),
        ...(how === "declined" ? { simulationOutcome: "declined" } : {}),
      });
      await payForItems(deps(), venue.cfg, bill.tabId, request, venue.operator, null);
      return total;
    },

    async removeDiscounts({ tabId }: Bill): Promise<void> {
      const { app, cookie, venue } = current();
      for (;;) {
        const [held] = await inTx(venue, (tx) => readPendingDiscounts(tx, [tabId]));
        if (held === undefined) return;
        const path = `/api/working-orders/${tabId}/discounts/${held.id}`;
        const removed = await send(app, cookie, "DELETE", path, {
          submissionId: randomUUID(),
          expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
        });
        expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      }
    },

    /** Pays what the bill still owes, in cash; that amount. */
    async payRest(bill: Bill): Promise<string> {
      const { venue } = current();
      const { outstanding } = await inTx(venue, (tx) =>
        readBillBalance(tx, bill.tabId, { now: null }),
      );
      await takeBillPayment(
        deps(),
        venue.cfg,
        bill.tabId,
        {
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: outstanding,
          applied: outstanding,
          tip: "0.00",
        },
        venue.operator,
      );
      return outstanding;
    },

    /** Pays `amount` of the bill on account, in cash, on a receipt of its own. */
    async payOnAccount(bill: Bill, amount: string) {
      const { venue } = current();
      await takeBillPayment(
        deps(),
        venue.cfg,
        bill.tabId,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          method: "cash",
          tendered: amount,
          amount,
          applied: amount,
          tip: "0.00",
          ownReceipt: true,
        },
        venue.operator,
      );
    },

    reopen(bill: Bill) {
      const { venue } = current();
      return inTx(venue, async (tx) =>
        reopenBillForStaff(
          tx,
          deps(),
          venue.cfg,
          bill.tabId,
          await readOrderRevision(tx, bill.tabId),
          venue.operator,
        ),
      );
    },

    /** Cancels the reopened bill's dish `lineId` whole, its charge taken off. */
    cancel(bill: Bill, lineId: string) {
      const { spec, venue } = current();
      return inTx(venue, async (tx) => {
        const line = (await specRows(spec, bill.tabId)).find(({ id }) => id === lineId)!;
        seedUnserved(venue, bill.tabId, line.lineNo);
        const by = venue.operator.personId;
        await cancelItemForTest(tx, venue.cfg, bill.tabId, line.lineNo, undefined, by);
      });
    },

    /** Closes the reopened bill, taking no money. */
    close({ tabId }: Bill) {
      const { venue } = current();
      return inTx(venue, (tx) =>
        closeReopenedBill(tx, deps(), venue.cfg, tabId, "printed", {
          personId: venue.operator.personId,
        }),
      );
    },

    /** The dishes of the sale `saleId` whose money can still be given back. */
    async dishesToGiveBack(saleId: string): Promise<GiveBackLine[]> {
      const { app, cookie } = current();
      const read = await send(app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
      expect(read.status, JSON.stringify(read.json)).toBe(200);
      return (read.json.lines as GiveBackLine[]).filter(({ left }) => Number(left) > 0);
    },

    /** Gives back `amount` of the sale `saleId` in cash, for the dish `lineId` or, with none, as
     * goodwill. */
    async giveBack(saleId: string, amount: string, lineId?: string) {
      const { venue, app, cookie, reasonId } = current();
      const giving = { ...venue, app } as unknown as BillVenue;
      const request =
        lineId === undefined
          ? ask("goodwill", amount)
          : ask("dishes", amount, { lineIds: [lineId] });
      const body = await giveBackBody(giving, cookie, saleId, request, reasonId);
      const path = `/api/transactions/${saleId}/give-back`;
      const answer = await send(app, cookie, "POST", path, { ...body, drawer: "none" });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    },

    /** Makes the receipt a full invoice; that invoice. */
    makeFullInvoice(receipt: string): Promise<string> {
      const { venue } = current();
      return inTx(venue, async (tx) => {
        const { base, seriesId, operatorId, invoice } = await filing(tx, "full");
        const standard = await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "standard");
        const made = await recordReissue(tx, venue.backend, {
          ...base,
          ...invoice,
          fullSeriesId: seriesId,
          receiptSaleId: brandSaleId(receipt),
          receiptSeriesId: brandSeriesId(standard),
          counterparty: HARBOUR,
          recipientAddress: HARBOUR_ADDRESS,
          operatorId,
        });
        return made.invoiceSaleId;
      });
    },

    /** Changes the invoice's customer; the invoice issued to the new one. */
    changeCustomer(invoiceId: string): Promise<string> {
      const { venue } = current();
      return inTx(venue, async (tx) => {
        const { base, seriesId, operatorId, authz, invoice } = await filing(tx, "full");
        const made = await recordCustomerReissue(tx, venue.backend, {
          ...base,
          ...invoice,
          fullSeriesId: seriesId,
          correctiveSeriesId: (await filing(tx, "full_corrective")).seriesId,
          originalSaleId: brandSaleId(invoiceId),
          counterparty: LIGHTHOUSE,
          recipientAddress: HARBOUR_ADDRESS,
          operatorId,
          authz,
        });
        return made.invoiceSaleId;
      });
    },

    /** Replaces the invoice, refused by AEAT; the replacement. A receipt's is in `corrective`. */
    replace: (invoiceId: string, series?: "corrective"): Promise<string> =>
      replaceRefused(fixVenue(), invoiceId, series),

    /** Puts the name of the invoice's customer right; the correction. */
    fixCustomer: (invoiceId: string): Promise<string> =>
      correctCustomer(
        fixVenue(),
        invoiceId,
        { ...HARBOUR, legalName: "Harbour Foods Limited" },
        HARBOUR_ADDRESS,
      ),

    ticketOf(saleId: string): Promise<TillSaleResult> {
      const { venue } = current();
      return inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, saleId));
    },

    /** Whether the bill is settled, and whether it is reopened. */
    stateOf(bill: Bill): { settled: boolean; reopened: boolean } {
      const [state] = current().venue.db.all<{ settled: number; reopened: number }>(
        sql`select status = 'settled' as settled, exists (select 1 from bill_reopenings
            where working_order_id = ${bill.tabId} and closed_at is null) as reopened
          from working_orders where id = ${bill.tabId}`,
      );
      return { settled: state!.settled === 1, reopened: state!.reopened === 1 };
    },
  };
  return steps;
}
