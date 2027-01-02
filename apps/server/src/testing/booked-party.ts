import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { bookingAdvances } from "@waitron/bookings";
import {
  advancePlaces,
  allocateOrderNumber,
  billPayments,
  deviceProfiles,
  drawerEntries,
  sales,
  taxpayer,
  tenders,
  workingOrders,
  type Database,
} from "@waitron/db";
import { validateCapabilities } from "@waitron/layouts";
import { createCategory, createProduct } from "@waitron/menu";
import { addDay, decimal, localCalendarDate, timeZoneOffsetMinutes } from "@waitron/shared";
import { linkBookingAdvance } from "../bill-advances.js";
import { bookingAdvanceServices } from "../booking-advance.js";
import { carryReceivedPayments } from "../split-after-print-money.js";
import { readVenuePrinters } from "../venue-printers.js";
import type { AdvanceVenue } from "./advance-bills.js";
import { inTx, provisionBillVenue, send, type Answer, type BillVenue } from "./bill-venue.js";
import { CUSTOMER_TAX_ID } from "./full-invoice-give-back.js";
import { createTable } from "./live-table.js";
import { fireAll, openPartyTab } from "./serve-line.js";
import { testTradingAdmission } from "./trading-admission.js";
import { offerProducts } from "./zone-offers.js";

export const ACME = {
  taxId: CUSTOMER_TAX_ID,
  legalName: "Acme SL",
  address: "Calle Mayor 2, 28013 Madrid, Madrid",
  countryCode: "ES",
};

export type GroupDinner = "Set dinner" | "Group menu";

/** A bill venue that prints receipts, selling the worked examples' Set dinner (€35.00) and Group
 * menu (€25.00) at its zone's tables. */
export async function provisionBookingVenue(db: Database): Promise<AdvanceVenue> {
  const venue = await provisionBillVenue(db);
  const ids = new Map<string, string>();
  const offers = await inTx(venue, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    for (const profile of await tx.select().from(deviceProfiles))
      await tx
        .update(deviceProfiles)
        .set({ capabilities: [...validateCapabilities(profile.capabilities), "print-receipt"] })
        .where(eq(deviceProfiles.id, profile.id));
    const category = await createCategory(tx, { name: "Group menus" });
    for (const [name, price] of [
      ["Set dinner", "35.00"],
      ["Group menu", "25.00"],
    ] as const) {
      const product = await createProduct(tx, {
        categoryId: category.id,
        name,
        customerName: { es: `${name} (customer)` },
        kitchenName: name.toUpperCase(),
        pricingUnit: "each",
        unitPrice: price,
      });
      ids.set(name, product.id);
    }
    return offerProducts(tx, { zone: { zoneId: venue.zoneId }, orderStart: "table" });
  });
  return { venue, offerFor: (name) => offers.offerFor(ids.get(name)!) };
}

export function venueToday(): string {
  const now = new Date();
  return localCalendarDate(now, timeZoneOffsetMinutes("Europe/Madrid", now));
}

export interface BookedParty {
  billId: string;
  tableId: string;
  bookingId: string;
  advanceSaleId: string;
}

/** A party of 40 at a fresh table booked for `daysAgo` days before the venue's day, `dinner` ×
 * `quantity` (or one of each of `dishes`) sent, and the booking's payment of `amount` (€1,000.00
 * unless given) issued as a full invoice to Acme SL (or a ticket) and linked to it, as the bookings
 * module's `recordBookingAdvance` does. */
export async function bookedParty(
  at: AdvanceVenue,
  dinner: GroupDinner,
  opts: {
    place?: string;
    note?: string;
    quantity?: string;
    dishes?: readonly string[];
    dining?: "takeaway";
    daysAgo?: number;
    invoice?: "full" | "ticket";
    contactName?: string;
    company?: typeof ACME;
    amount?: string;
    oneRecord?: boolean;
  } = {},
): Promise<BookedParty> {
  const { venue } = at;
  const day = addDay(venueToday(), -(opts.daysAgo ?? 0));
  const { tableId, bookingId, billId } = await inTx(venue, async (tx) => {
    const table = await createTable(tx, {
      label: `B-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const id = await seedBooking(tx, {
      ...(await bookingSlot(tx, day, "21:00")),
      partySize: 40,
      contactName: opts.contactName ?? "Acme SL",
      tableId: table.id,
      createdBy: venue.adminId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: opts.dishes?.map((dish) => ({ menuItemId: at.offerFor(dish), quantity: "1" })) ?? [
        { menuItemId: at.offerFor(dinner), quantity: opts.quantity ?? "40" },
      ],
    });
    if (opts.dining !== undefined)
      await tx
        .update(workingOrders)
        .set({ dining: opts.dining })
        .where(eq(workingOrders.id, tabId));
    await fireAll(tx, venue.cfg, tabId);
    return { tableId: table.id, bookingId: id, billId: tabId };
  });
  const saleId = await issueBookingPayment(at, { bookingId, tableId, day }, opts);
  return { billId, tableId, bookingId, advanceSaleId: saleId };
}

/** Another payment of `amount` (€1,000.00 unless given) on the booking, issued and linked as
 * {@link bookedParty} issues its first, printed on the venue's printer for it when one is set; the
 * payment's sale id. */
export async function issueBookingPayment(
  at: { venue: Pick<AdvanceVenue["venue"], "cfg" | "db" | "backend" | "clock" | "adminId"> },
  booking: { bookingId: string; tableId: string; day: string },
  opts: {
    company?: typeof ACME;
    place?: string;
    note?: string;
    invoice?: "full" | "ticket";
    amount?: string;
    /** Stored as {@link storeAsOnePayment} stores it. */
    oneRecord?: boolean;
  } = {},
): Promise<string> {
  const { venue } = at;
  const { bookingId, tableId, day } = booking;
  const services = bookingAdvanceServices(venue.cfg, {
    admission: testTradingAdmission(),
    backend: venue.backend,
    clock: venue.clock,
  });
  const { saleId } = await services.withIssuance(venue.db, async (tx) => {
    const { receipt, invoice } = await readVenuePrinters(tx);
    const printer = opts.invoice === "ticket" ? receipt : invoice;
    const issued = await services.issueBookingAdvance(tx, {
      bookingId,
      tableId,
      amount: decimal(opts.amount ?? "1000.00"),
      note: opts.note,
      place: opts.place ?? "outside_waitron",
      receivedOn: day,
      bookingDate: day,
      partySize: 40,
      invoice:
        (opts.invoice ?? "full") === "full"
          ? { kind: "full", recipient: opts.company ?? ACME }
          : { kind: "ticket" },
      delivery: printer === undefined ? null : { medium: "print", printerId: printer.id },
      operatorId: venue.adminId,
    });
    await tx.insert(bookingAdvances).values({
      bookingId,
      advanceSaleId: issued.saleId,
      recordedBy: venue.adminId,
      submissionId: randomUUID(),
      fingerprint: "seeded",
    });
    return issued;
  });
  if (opts.oneRecord === true) await storeAsOnePayment(at, bookingId, saleId);
  return saleId;
}

/** Stores the booking's payment just recorded as `saleId` as one ordinary payment, on a settled bill
 * of its own with no party, dishes or receipt: its receipt's tender and its drawer entry name it. Both
 * tables refuse an update, so their triggers are set aside for it. */
async function storeAsOnePayment(
  { venue }: Parameters<typeof issueBookingPayment>[0],
  bookingId: string,
  saleId: string,
): Promise<void> {
  await inTx(venue, async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const [tender] = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
    const [entry] = await tx
      .select()
      .from(drawerEntries)
      .where(eq(drawerEntries.advanceSaleId, saleId));
    const [place] = await tx
      .select()
      .from(advancePlaces)
      .where(eq(advancePlaces.advanceSaleId, saleId));
    const inCash = place!.printerId !== null;
    const { source, deviceId } = venue.cfg.origin;
    const [bill] = await tx
      .insert(workingOrders)
      .values({
        source,
        deviceId,
        nodeId: venue.cfg.nodeId,
        orderNumber: await allocateOrderNumber(tx),
        status: "settled",
        dining: "eat_in",
        openedAt: tender!.settledAt,
        trustedOpenedAt: tender!.settledAt,
        settledAt: tender!.settledAt,
      })
      .returning({ id: workingOrders.id });
    const [payment] = await tx
      .insert(billPayments)
      .values({
        workingOrderId: bill!.id,
        bookingId,
        submissionId: randomUUID(),
        fingerprint: `booking:${bookingId}`,
        kind: "contribution",
        method: inCash ? "cash" : "outside_waitron",
        applied: tender!.amount,
        tendered: inCash ? tender!.amount : null,
        state: "received",
        requestedBy: venue.adminId,
        source,
        deviceId,
        createdAt: tender!.settledAt,
        receivedAt: tender!.settledAt,
        ownReceipt: true,
        invoiceType: sale!.counterpartyTaxId === null ? "F2" : "F1",
        recipientTaxId: sale!.counterpartyTaxId,
        recipientLegalName: sale!.counterpartyLegalName,
        recipientAddress: sale!.counterpartyAddress,
        recipientCountryCode: sale!.counterpartyCountryCode,
      })
      .returning({ id: billPayments.id });
    const guards = tx.all<{ name: string; sql: string }>(sql`select name, sql from sqlite_master
      where type = 'trigger' and tbl_name in ('tenders', 'drawer_entries') and sql like '%update%'`);
    for (const guard of guards) tx.run(sql.raw(`drop trigger "${guard.name}"`));
    await tx
      .update(tenders)
      .set({
        billPaymentId: payment!.id,
        ...(inCash && { method: "cash" as const, cashTendered: tender!.amount }),
      })
      .where(eq(tenders.id, tender!.id));
    if (entry !== undefined)
      await tx
        .update(drawerEntries)
        .set({ advanceSaleId: null, billPaymentId: payment!.id })
        .where(eq(drawerEntries.id, entry.id));
    for (const guard of guards) tx.run(sql.raw(guard.sql));
  });
}

/** Puts the booking's payment `advanceSaleId` on the bill as Pay does, moving it when it is stored as
 * one payment; answers the bill's balance. */
export async function applyBookingPayment(
  venue: BillVenue,
  billId: string,
  advanceSaleId: string,
): Promise<Answer> {
  const [stored] = await venue.db
    .select({ id: billPayments.id, billId: billPayments.workingOrderId })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(eq(tenders.saleId, advanceSaleId));
  const path = `/api/working-orders/${billId}`;
  if (stored === undefined)
    return send(venue.app, venue.cookie, "POST", `${path}/booking-payments`, {
      submissionId: randomUUID(),
      advanceSaleId,
    });
  await inTx(venue, async (tx) => {
    const link = { workingOrderId: billId, billPaymentId: stored.id };
    await linkBookingAdvance(tx, link, advanceSaleId, venue.clock.now().instant);
    await carryReceivedPayments(tx, stored.billId, billId);
  });
  return send(venue.app, venue.cookie, "GET", `${path}/payments`);
}

export function linkSeatedBooking(
  venue: Pick<BillVenue, "db" | "operatorId">,
  { tabId, tableId }: { tabId: string; tableId: string },
) {
  return inTx(venue, async (tx) =>
    seedBooking(tx, {
      ...(await bookingSlot(tx, venueToday(), "21:00")),
      status: "seated",
      tableId,
      tabId,
      partySize: 2,
      contactName: "Taylor",
      createdBy: venue.operatorId,
    }),
  );
}
