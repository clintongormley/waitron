import { isUnansweredCopy, reopenedColumn } from "./copied-bill-mark.js";
import type { ClosedZoneConfirmation } from "@waitron/module";
import type { RecipientIdentifierType } from "@waitron/country-packs";
import { storedRecipientIdentifier } from "./invoice-selection.js";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import {
  deferredClosures,
  copiedBillAnswers,
  diningTables,
  invoiceSeries,
  newId,
  nowIso,
  sales,
  serviceCommands,
  partyFamilies,
  partyTables,
  parties,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { StagedInvoiceDelivery, Transaction } from "@waitron/db";
import type { CoreServices, TableRemoval } from "@waitron/module";
import {
  AppError,
  jobOrigin,
  normalisePartyName,
  rawCentsToDecimal,
  type BillSetMenuState,
  type Dining,
  type ServedSetMenuCopy,
  type PendingDiscountView,
} from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import type { Logger } from "./logger.js";
import { enqueuePartyNameChange } from "./kitchen-ticket-corrections.js";
import { floorDeletionFor } from "./floor-delete.js";
import { bookingTableOffLayout } from "./booking-floor-layout.js";
import { floorPlanSetsFor } from "./floor-plan-sets.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { readOrderDinings, type DiningChoice } from "./order-dining.js";
import { createOpenOrder, openTab } from "./working-order-open.js";
import { outstandingOf, overpaidBy } from "./bill-payment-money.js";
import { ZERO } from "./bill-allocation.js";
import { CANCELLED } from "./cancelled-bill.js";
import {
  type HeldMoney,
  noHeldMoney,
  readPaymentsByBill,
  stillOwedOf,
} from "./bill-payment-rows.js";
import { seatMergeMembers } from "./floor-today-merges.js";
import { ensureToday } from "./floor-today-store.js";
import { refuseTakenOff } from "./floor-today-table.js";
import { readCorrectiveNumbers } from "./orders-list.js";
import { itemsStartAsFullInvoice } from "./pay-for-items-invoice.js";
import { readIssuedSales } from "./sale-due.js";
import { readNewestCustomers } from "./newest-customer.js";
import { readBillsSetMenus } from "./set-menu-bill.js";
import {
  heldTotalCents,
  NO_PENDING_OFF,
  readPendingOff,
  type PendingOff,
} from "./bill-discounts-off-sql.js";
import "./errors.js";

/** A staged delivery choice as a bill shows it: who staged it stays on the server, the device it
 * was saved on does not. */
export type BillInvoiceDelivery =
  | { medium: "receipt"; printerId?: string; deviceId?: string }
  | { medium: "a4"; pagePrinterId: string; deviceId?: string }
  | { medium: "email"; recipient: string };

export function billInvoiceDelivery(choice: StagedInvoiceDelivery): BillInvoiceDelivery {
  if (choice.medium === "email") return { medium: "email", recipient: choice.recipient };
  const saving = choice.deviceId === undefined ? {} : { deviceId: choice.deviceId };
  if (choice.medium === "a4")
    return { medium: "a4", pagePrinterId: choice.pagePrinterId, ...saving };
  const printer = choice.printerId === undefined ? {} : { printerId: choice.printerId };
  return { medium: "receipt", ...printer, ...saving };
}

/** The customer a bill's stored choice names; null unless every required column holds a value. */
export function storedBillRecipient(row: {
  taxId: string | null;
  identifierType: string | null;
  identifierCountryCode: string | null;
  legalName: string | null;
  address: string | null;
  countryCode: string | null;
}): PartyBill["recipient"] {
  return row.taxId !== null &&
    row.legalName !== null &&
    row.address !== null &&
    row.countryCode !== null
    ? {
        taxId: row.taxId,
        ...storedRecipientIdentifier(row.identifierType, row.identifierCountryCode),
        legalName: row.legalName,
        address: row.address,
        countryCode: row.countryCode,
      }
    : null;
}

/** One bill of a party, as the table screen lists it. */
export interface PartyBill {
  workingOrderId: string;
  setMenus: BillSetMenuState;
  /** Its pending discounts; none on a settled or abandoned bill. */
  discounts: PendingDiscountView[];
  setMenuCopies: ServedSetMenuCopy[];
  revision: number;
  invoiceType: "F1" | "F2";
  invoiceDelivery?: BillInvoiceDelivery;
  recipient: {
    taxId: string;
    legalName: string;
    address: string;
    countryCode: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  } | null;
  partyId: string;
  label: string | null;
  /** The number the bill holds at its table; null when the bill is abandoned, or when a bill at a
   * table was stored with none, which is a fault in Waitron. */
  billNumber: number | null;
  /** The name staff gave the bill; null when it has none. */
  billName: string | null;
  status: "open" | "placed" | "settled" | "abandoned";
  /** A cancelled bill that has not ended yet. */
  cancelled?: true;
  leftUnpaid?: boolean;
  /** An open or placed bill copied from the old box (an emergency switch or a restore) that can
   * still be answered "Has this table paid?"; absent on every other bill. */
  fromCopy?: true;
  /** An abandoned bill answered, by staff or by the box itself, as paid on the old box. */
  paidOnOldBox?: true;
  total: string;
  /** What is still to pay: the total of an open or placed bill less the money received against it,
   * and nothing on a settled or abandoned one, or on one received more than its total.
   * `readTillPartyBills` puts what a settled bill still owes here. */
  outstanding: string;
  /** What an open or placed bill has received over its total; absent when nothing is over. */
  overpaid?: string;
  /** A payment is pending or received on the bill, one given back in full included. */
  hasPayments: boolean;
  /** A booking's payment waits at one of the party's tables (Pay can take it off). */
  bookingPaymentWaiting?: true;
  /** The bill holds money: a pending payment, or received money not all given back. */
  holdsMoney?: true;
  /** A sale has been filed for the bill, so its receipt can be printed again. */
  receiptAvailable: boolean;
  /** The language the bill's sale was filed in, else the one staff chose for it; absent when
   * neither is set. */
  receiptLanguage?: string;
  /** The number the bill's sale was filed under ("A/1"); absent while no sale is filed. */
  invoiceNumber?: string;
  /** The numbers of the sales correcting the bill's sale, oldest first; absent while no sale is filed. */
  correctives?: string[];
  /** Its sale's total plus its correctives, whether or not the bill has been paid, or 0.00 once the
   * sale is voided; absent while no sale is filed. */
  amountDue?: string;
  /** What an open or placed bill with a filed sale still owes, as the unpaid departure counts it
   * ({@link stillOwedOf}): its amount due less what its own payments kept, below zero when they
   * kept more. On a reopened bill `readTillPartyBills` puts what `reopenedBillMoney` reads it as
   * owing here. Absent on any other bill. */
  stillOwed?: string;
  /** The bill was closed as a deferred payment: the customer pays outside Waitron. */
  deferred?: true;
  /** The customer's legal name on the newest version of the full invoice the bill's sale was
   * moved to, else of its own full invoice once corrected; absent while neither. */
  latestCustomer?: string;
  /** That customer's tax number, beside {@link latestCustomer}. */
  latestCustomerTaxId?: string;
  /** The printed bill this one was reopened from, by Reopen bill or by Pay for items on a printed bill; absent on any other bill. */
  reopenedFrom?: string;
  /** Pay for items gives the items a full invoice to this bill's customer unless asked otherwise,
   * and takes another choice; decided in `pay-for-items-invoice.ts`. */
  itemsStartAsFullInvoice?: true;
  /** The bill's own way of selling, whatever its department now says. */
  dining: Dining;
  diningChoice: DiningChoice;
  /** What the dishes saved unsent on an open bill add to its total, as the box quotes them; only
   * the table's bill list sets it, at a table with two or more unpaid bills. */
  unsentAmount?: string;
}

export type CommandScope =
  { kind: "party"; partyId: string } | { kind: "bill"; workingOrderId: string };

/** What a bill action is sent (D19): the party's revision as the caller last read it, and who acts. */
export interface PartyCommand {
  expectedPartyRevision?: number;
  operatorId: string;
}

/**
 * Seat a party at a free table: one party, its first table, every other table of that table's
 * merge, and its tab, in the caller's transaction. A table that already belongs to a party is
 * refused inside `openTab`.
 */
export async function seatTable(
  tx: Transaction,
  cfg: OriginConfig,
  args: {
    tableId: string;
    guestCount: number | null;
    name?: string | null;
    operatorId: string;
    zoneConfirmation?: ClosedZoneConfirmation;
  },
): Promise<{ partyId: string; tabId: string; revision: number; orderNumber: number }> {
  // The party row comes first because the tab is inserted naming it, and the table joins it only
  // after `openTab` has checked that no party holds the table. A refusal from `openTab` therefore
  // leaves the party row for the caller's transaction to roll back.
  const { partyId, revision } = await insertParty(tx, args);
  const { tabId, orderNumber } = await openTab(tx, cfg, {
    tableId: args.tableId,
    partyId,
    zoneConfirmation: args.zoneConfirmation,
  });
  await tx.insert(partyTables).values({ partyId, tableId: args.tableId });
  await seatMergeMembers(tx, partyId, args.tableId);
  return { partyId, tabId, revision, orderNumber };
}

/** The core verbs a module's routes reach, bound to `cfg`. A module's routes are the dashboard's. */
export function moduleCoreServices(
  cfg: TradingContext,
  removals: readonly TableRemoval[],
  now: () => Date,
): Omit<CoreServices, "bookingAdvances"> {
  const dashboard: OriginConfig = { ...cfg, origin: jobOrigin("dashboard") };
  return {
    seatTable: async (tx, req) => {
      await ensureToday(tx, removals, now());
      const seated = await seatTable(tx, dashboard, req);
      // After the seat, so its own refusals answer first, as on the till's seat route.
      await refuseTakenOff(tx, [req.tableId]);
      return seated;
    },
    bookingTableOffLayout,
    floorDeletion: floorDeletionFor(removals),
    floorPlanSets: floorPlanSetsFor(),
  };
}

/**
 * Make an empty open bill on the party, in its zone, numbered next in the party, sold `keepDining`
 * when given (the way of the bill its dishes come from). The party's revision is left alone: a
 * caller moves it once for its whole command.
 */
export async function insertPartyBill(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  keepDining?: Dining,
): Promise<string> {
  const billId = newId();
  const zoneId = await partyZone(tx, partyId);
  await createOpenOrder(tx, cfg, billId, [], null, {
    zoneId: zoneId ?? undefined,
    partyId,
    existingService: true,
    ...(keepDining === undefined ? {} : { keepDining }),
  });
  return billId;
}

export function notAbandonedInFamily(family: string[]) {
  return and(inArray(workingOrders.partyId, family), ne(workingOrders.status, "abandoned"));
}

/** Makes a bill only for an open party without one; returns whether it did. The caller owns the revision. */
export async function ensureFamilyBill(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
): Promise<boolean> {
  const [any] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(notAbandonedInFamily(await partyFamily(tx, partyId)))
    .limit(1);
  if (any !== undefined || (await readParty(tx, partyId))?.state !== "open") return false;
  await insertPartyBill(tx, cfg, partyId);
  return true;
}

/** A new empty bill at an open party, asked for by staff; a party command guarded by its revision. */
export async function createPartyBill(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  command: { expectedPartyRevision: number },
): Promise<{ billId: string; revision: number }> {
  const revision = await checkAndBumpParty(tx, partyId, command.expectedPartyRevision, "open");
  const billId = await insertPartyBill(tx, cfg, partyId);
  return { billId, revision };
}

/** The service zone of the party's earliest active table; null when it holds none, or no zone. */
export async function partyZone(tx: Transaction, partyId: string): Promise<string | null> {
  return (await partyStateAndZone(tx, partyId))?.zoneId ?? null;
}

/** The party's state and {@link partyZone}'s answer in one read; undefined when there is no such party. */
export async function partyStateAndZone(
  tx: Transaction,
  partyId: string,
): Promise<{ state: (typeof parties.$inferSelect)["state"]; zoneId: string | null } | undefined> {
  const [row] = await tx
    .select({ state: parties.state, zoneId: diningTables.zoneId })
    .from(parties)
    .leftJoin(partyTables, and(eq(partyTables.partyId, parties.id), isNull(partyTables.leftAt)))
    .leftJoin(diningTables, eq(diningTables.id, partyTables.tableId))
    .where(eq(parties.id, partyId))
    .orderBy(partyTables.joinedAt, sql`${partyTables}.rowid`)
    .limit(1);
  return row;
}

/** Name the party, or with an empty name clear it; a party command guarded by its revision. */
export async function setPartyName(
  tx: Transaction,
  args: { partyId: string; name: unknown; expectedPartyRevision: number },
): Promise<{ revision: number; name: string | null }> {
  const revision = await checkAndBumpParty(tx, args.partyId, args.expectedPartyRevision, "open");
  const name = normalisePartyName(args.name);
  const [before] = await tx
    .select({ name: parties.name })
    .from(parties)
    .where(eq(parties.id, args.partyId));
  await tx.update(parties).set({ name }).where(eq(parties.id, args.partyId));
  await enqueuePartyNameChange(tx, args.partyId, { before: before!.name, after: name });
  return { revision, name };
}

export async function setPartyGuestCount(
  tx: Transaction,
  args: { partyId: string; guestCount: number | null; expectedPartyRevision: number },
): Promise<{ revision: number; guestCount: number | null }> {
  const revision = await checkAndBumpParty(tx, args.partyId, args.expectedPartyRevision, "open", {
    guestCount: args.guestCount,
  });
  return { revision, guestCount: args.guestCount };
}

/**
 * Refuse an order sent to a bill that is not an open bill of the party, in this order: a
 * bill of another party (or of none) first, then a paid, an abandoned and a presented one. An id
 * naming no bill is `tab.not_open`, as an absent tab is elsewhere.
 */
export async function requireBillOfParty(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId, status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) throw new AppError("tab.not_open", { tabId: billId });
  if (bill.partyId !== partyId) {
    throw new AppError("bill.other_party", { workingOrderId: billId });
  }
  if (bill.status === "settled") throw new AppError("bill.paid", { workingOrderId: billId });
  if (bill.status === "abandoned") throw new AppError("tab.not_open", { tabId: billId });
  if (bill.status === "placed") throw new AppError("bill.presented", { workingOrderId: billId });
}

async function insertParty(
  tx: Transaction,
  args: { guestCount: number | null; operatorId: string; name?: string | null },
): Promise<{ partyId: string; revision: number }> {
  const [party] = await tx
    .insert(parties)
    .values({ guestCount: args.guestCount, openedBy: args.operatorId, name: args.name })
    .returning({ partyId: parties.id, revision: parties.revision });
  return party!;
}

/** A new open party holding one table. */
export async function openParty(
  tx: Transaction,
  args: { guestCount: number | null; operatorId: string; tableId: string },
): Promise<{ partyId: string; revision: number }> {
  const party = await insertParty(tx, args);
  await tx.insert(partyTables).values({ partyId: party.partyId, tableId: args.tableId });
  return party;
}

/** The party a bill belongs to; null for a counter order, or an order that does not exist. */
export async function partyOfOrder(tx: Transaction, orderId: string): Promise<string | null> {
  const [order] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return order?.partyId ?? null;
}

/** The party a bill belongs to, at its revision now; null for a bill with no party, or an order that
 * does not exist. */
export async function partyRevisionOfOrder(
  tx: Transaction,
  orderId: string,
): Promise<{ id: string; revision: number } | null> {
  const [party] = await tx
    .select({ id: parties.id, revision: parties.revision })
    .from(workingOrders)
    .innerJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(eq(workingOrders.id, orderId));
  return party ?? null;
}

/** The tables the party holds now, in the order they joined it. */
export async function memberTables(tx: Transaction, partyId: string): Promise<string[]> {
  const rows = await tx
    .select({ tableId: partyTables.tableId })
    .from(partyTables)
    .where(and(eq(partyTables.partyId, partyId), isNull(partyTables.leftAt)))
    .orderBy(partyTables.joinedAt, sql`${partyTables}.rowid`);
  return rows.map((row) => row.tableId);
}

/** Those of `partyIds` that hold no table outside `tableIds`. */
export async function partiesHoldingOnly(
  tx: Transaction,
  partyIds: readonly string[],
  tableIds: readonly string[],
): Promise<Set<string>> {
  if (partyIds.length === 0) return new Set();
  const keeping = await tx
    .selectDistinct({ partyId: partyTables.partyId })
    .from(partyTables)
    .where(
      and(
        inArray(partyTables.partyId, [...partyIds]),
        isNull(partyTables.leftAt),
        notInArray(partyTables.tableId, [...tableIds]),
      ),
    );
  const kept = new Set(keeping.map((row) => row.partyId));
  return new Set(partyIds.filter((partyId) => !kept.has(partyId)));
}

/** The table stops belonging to whichever party holds it. */
export async function leaveTables(
  tx: Transaction,
  tableIds: readonly string[],
  at: string = nowIso(),
): Promise<void> {
  await tx
    .update(partyTables)
    .set({ leftAt: at })
    .where(and(inArray(partyTables.tableId, [...tableIds]), isNull(partyTables.leftAt)));
}

/** The party holding each of the tables now, by table id; a free table is absent. */
export async function holdersOf(
  tx: Transaction,
  tableIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx
    .select({ tableId: partyTables.tableId, partyId: partyTables.partyId })
    .from(partyTables)
    .where(and(inArray(partyTables.tableId, [...tableIds]), isNull(partyTables.leftAt)));
  return new Map(rows.map((row) => [row.tableId, row.partyId]));
}

/** The party holding the table now, or null. */
export async function holderOf(tx: Transaction, tableId: string): Promise<string | null> {
  return (await holdersOf(tx, [tableId])).get(tableId) ?? null;
}

/** Whether a party holds the table: an active membership row. */
export async function tableHeld(tx: Transaction, tableId: string): Promise<boolean> {
  return (await holderOf(tx, tableId)) !== null;
}

/**
 * Check and move on the revision of the party a bill action changes, against
 * `expectedPartyRevision`, which it must carry. A party not in `requiredState`, open by default, is
 * refused before its revision moves. `bump: false` checks without moving it.
 */
export async function guardParty(
  tx: Transaction,
  partyId: string,
  command: Omit<PartyCommand, "operatorId">,
  { bump, requiredState = "open" }: { bump?: boolean; requiredState?: "open" | "any" } = {},
): Promise<void> {
  if (command.expectedPartyRevision === undefined) {
    throw new AppError("management.request_invalid", { field: "expectedPartyRevision" });
  }
  const check = bump === false ? checkPartyRevision : checkAndBumpParty;
  await check(tx, partyId, command.expectedPartyRevision, requiredState);
}

/** The party's revision as it stands in the transaction now. */
export async function partyRevision(tx: Transaction, partyId: string): Promise<number> {
  const [party] = await tx
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return party!.revision;
}

/**
 * Compare a command's party revision with the party's and move it on, in the caller's transaction,
 * so a command prepared from a stale copy of the party writes nothing. A party not in
 * `requiredState` (`"any"` takes every party that exists) is `party.not_open` whatever revision was
 * sent. Returns the new revision.
 */
export async function checkAndBumpParty(
  tx: Transaction,
  partyId: string,
  expectedPartyRevision: number,
  requiredState: "open" | "any",
  alsoSet: { guestCount?: number | null } = {},
): Promise<number> {
  const revision =
    (await checkPartyRevision(tx, partyId, expectedPartyRevision, requiredState)) + 1;
  await tx
    .update(parties)
    .set({ ...alsoSet, revision })
    .where(eq(parties.id, partyId));
  return revision;
}

/** {@link checkAndBumpParty} without moving the revision on; returns the revision. */
export async function checkPartyRevision(
  tx: Transaction,
  partyId: string,
  expectedPartyRevision: number,
  requiredState: "open" | "any",
): Promise<number> {
  const [party] = await tx
    .select({ state: parties.state, revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (party === undefined || (requiredState === "open" && party.state !== "open")) {
    throw new AppError("party.not_open", { partyId });
  }
  if (party.revision !== expectedPartyRevision) {
    throw new AppError("party.out_of_date", { partyId, revision: party.revision });
  }
  return party.revision;
}

/**
 * Refuse a command naming a party it read somewhere the party no longer is: `party.out_of_date`
 * with the party's current revision, or `party.not_open` when no party has that id.
 */
export async function refuseMovedParty(tx: Transaction, partyId: string): Promise<never> {
  const [party] = await tx
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (party === undefined) throw new AppError("party.not_open", { partyId });
  throw new AppError("party.out_of_date", { partyId, revision: party.revision });
}

/**
 * Move the party's revision on without comparing it: for a write that is not a party command of its
 * own and carries no revision (D19), such as a line edit or a void, whose bill's revision guards it.
 * Answers the new revision.
 */
export async function bumpPartyRevision(
  tx: Transaction,
  partyId: string,
): Promise<number | undefined> {
  const [bumped] = await tx
    .update(parties)
    .set({ revision: sql`${parties.revision} + 1` })
    .where(eq(parties.id, partyId))
    .returning({ revision: parties.revision });
  return bumped?.revision;
}

/** The party and every party merged into it, directly or through a chain of merges. */
export async function partyFamily(tx: Transaction, partyId: string): Promise<string[]> {
  return (await partyFamilies(tx, [partyId])).get(partyId)!;
}

async function readParty(
  tx: Transaction,
  partyId: string,
): Promise<{ state: "open" | "closed" } | undefined> {
  const [party] = await tx
    .select({ state: parties.state })
    .from(parties)
    .where(eq(parties.id, partyId));
  return party;
}

export async function requireOpenParty(tx: Transaction, partyId: string): Promise<void> {
  if ((await readParty(tx, partyId))?.state !== "open") {
    throw new AppError("party.not_open", { partyId });
  }
}

/** Every bill of the party's family, by bill number (unnumbered last), then id. */
export async function readPartyBills(
  tx: Transaction,
  partyId: string,
  log?: Logger,
): Promise<PartyBill[]> {
  if ((await readParty(tx, partyId)) === undefined) {
    throw new AppError("party.not_open", { partyId });
  }
  const { bills: family, off, money } = await readFamilyBills(tx, [partyId], log);
  const bills = family.get(partyId)!;
  const choices =
    bills.length === 0
      ? []
      : await tx
          .select({
            id: workingOrders.id,
            revision: workingOrders.revision,
            invoiceType: workingOrders.invoiceType,
            invoiceDelivery: workingOrders.invoiceDelivery,
            taxId: workingOrders.recipientTaxId,
            identifierType: workingOrders.recipientIdentifierType,
            identifierCountryCode: workingOrders.recipientIdentifierCountryCode,
            legalName: workingOrders.recipientLegalName,
            address: workingOrders.recipientAddress,
            countryCode: workingOrders.recipientCountryCode,
            receiptLocale: workingOrders.receiptLocale,
            reopenedFrom: workingOrders.reopenedFrom,
          })
          .from(workingOrders)
          .where(
            inArray(
              workingOrders.id,
              bills.map((bill) => bill.workingOrderId),
            ),
          );
  const choiceByBill = new Map(choices.map((choice) => [choice.id, choice]));
  const filedSales = await tx
    .select({
      id: sales.id,
      workingOrderId: sales.workingOrderId,
      locale: sales.locale,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      inArray(
        sales.workingOrderId,
        bills.map((bill) => bill.workingOrderId),
      ),
    );
  const filed = new Map(filedSales.map((sale) => [sale.workingOrderId, sale]));
  const startFull = await itemsStartAsFullInvoice(
    tx,
    bills.map(({ workingOrderId, status }) => {
      const choice = choiceByBill.get(workingOrderId)!;
      return {
        id: workingOrderId,
        status,
        reopenedFrom: choice.reopenedFrom,
        invoiceType: choice.invoiceType,
        saleId: filed.get(workingOrderId)?.id ?? null,
      };
    }),
  );
  const correctives = await readCorrectiveNumbers(
    tx,
    filedSales.map((sale) => sale.id),
  );
  const reissued = await readNewestCustomers(
    tx,
    filedSales.map((sale) => sale.id),
  );
  const issued = await readIssuedSales(
    tx,
    filedSales.flatMap((sale) => (sale.workingOrderId === null ? [] : [sale.workingOrderId])),
  );
  const dinings = await readOrderDinings(
    tx,
    bills.map((bill) => bill.workingOrderId),
  );
  const setMenus = await readBillsSetMenus(
    tx,
    bills.map((bill) => bill.workingOrderId),
    "published",
  );
  return bills.map((bill) => {
    const sale = filed.get(bill.workingOrderId);
    const choice = choiceByBill.get(bill.workingOrderId)!;
    const receiptLanguage = sale?.locale ?? choice.receiptLocale;
    const due = issued.get(bill.workingOrderId)?.amountDue;
    const owing = bill.status === "open" || bill.status === "placed";
    return {
      workingOrderId: bill.workingOrderId,
      ...setMenus.get(bill.workingOrderId)!,
      revision: choice.revision,
      invoiceType: choice.invoiceType,
      ...(choice.invoiceDelivery === null
        ? {}
        : { invoiceDelivery: billInvoiceDelivery(choice.invoiceDelivery) }),
      recipient: storedBillRecipient(choice),
      partyId: bill.partyId,
      label: bill.label,
      billNumber: bill.billNumber,
      billName: bill.billName,
      status: bill.status,
      ...(bill.cancelled === undefined ? {} : { cancelled: bill.cancelled }),
      leftUnpaid: bill.leftUnpaid,
      ...(bill.fromCopy === undefined ? {} : { fromCopy: bill.fromCopy }),
      ...(bill.paidOnOldBox === undefined ? {} : { paidOnOldBox: bill.paidOnOldBox }),
      total: bill.total,
      outstanding: bill.outstanding,
      ...(bill.overpaid === undefined ? {} : { overpaid: bill.overpaid }),
      hasPayments: bill.hasPayments,
      ...(bill.holdsMoney === undefined ? {} : { holdsMoney: bill.holdsMoney }),
      receiptAvailable: sale !== undefined,
      ...(receiptLanguage === null ? {} : { receiptLanguage }),
      ...(sale === undefined
        ? {}
        : {
            invoiceNumber: formatInvoiceNumber(sale.code, sale.number),
            correctives: correctives.get(sale.id) ?? [],
            amountDue: due!,
            ...(owing ? { stillOwed: stillOwedOf(money, bill.workingOrderId, due!) } : {}),
          }),
      ...(bill.deferred === undefined ? {} : { deferred: bill.deferred }),
      ...(sale === undefined ? {} : reissued.get(sale.id)),
      ...(choice.reopenedFrom === null ? {} : { reopenedFrom: choice.reopenedFrom }),
      ...(startFull.has(bill.workingOrderId) ? { itemsStartAsFullInvoice: true as const } : {}),
      ...dinings.get(bill.workingOrderId)!,
      discounts: off.discountsOf(bill.workingOrderId),
    };
  });
}

export async function readDeferredBillIds(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Set<string>> {
  if (billIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: deferredClosures.workingOrderId })
    .from(deferredClosures)
    .where(inArray(deferredClosures.workingOrderId, [...billIds]));
  return new Set(rows.map((row) => row.id));
}

/** A bill as {@link readBillsOfParties} reads it, with how many lines it holds. */
export type FamilyBill = Omit<
  PartyBill,
  | "receiptAvailable"
  | "invoiceNumber"
  | "correctives"
  | "amountDue"
  | "stillOwed"
  | "revision"
  | "invoiceType"
  | "invoiceDelivery"
  | "recipient"
  | "dining"
  | "diningChoice"
  | "setMenus"
  | "setMenuCopies"
  | "reopenedFrom"
  | "discounts"
  | "unsentAmount"
> & {
  lines: number;
};

/**
 * {@link readPartyBills} for several parties at once, keyed by each party asked about, without
 * reading whether each bill's receipt can be printed again. `off` is read for the parties' bills
 * unless the caller has read it already, for them or venue-wide.
 */
export async function readBillsOfParties(
  tx: Transaction,
  partyIds: readonly string[],
  log?: Logger,
  off?: PendingOff,
): Promise<Map<string, FamilyBill[]>> {
  return (await readFamilyBills(tx, partyIds, log, off)).bills;
}

async function readFamilyBills(
  tx: Transaction,
  partyIds: readonly string[],
  log: Logger | undefined,
  read?: PendingOff,
): Promise<{ bills: Map<string, FamilyBill[]>; off: PendingOff; money: HeldMoney }> {
  if (partyIds.length === 0)
    return { bills: new Map(), off: read ?? NO_PENDING_OFF, money: noHeldMoney() };
  const families = await partyFamilies(tx, partyIds);
  const members = [...new Set([...families.values()].flat())];
  const off = read ?? (await readPendingOff(tx, { parties: members }));
  const rows = await tx
    .select({
      workingOrderId: workingOrders.id,
      partyId: workingOrders.partyId,
      label: workingOrders.label,
      status: workingOrders.status,
      leftUnpaid: sql<boolean>`${unpaidDepartures.id} is not null`.mapWith(Boolean),
      beforeRestore: workingOrders.beforeRestore,
      reopened: reopenedColumn,
      paidOnOldBox: sql<boolean>`case when ${workingOrders.status} = 'abandoned' then exists (
          select 1 from ${copiedBillAnswers}
          where ${copiedBillAnswers.workingOrderId} = ${workingOrders.id}
            and ${copiedBillAnswers.answer} in ('paid_on_old_box', 'sold_on_old_box')
        ) else 0 end`.mapWith(Boolean),
      total: heldTotalCents(off),
      waitingCancelled: sql<boolean>`case when ${workingOrders.status} in ('open', 'placed')
        then ${CANCELLED} else 0 end`.mapWith(Boolean),
      lines: sql<number>`count(${workingOrderLines.id})`,
    })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(inArray(workingOrders.partyId, members))
    .groupBy(workingOrders.id)
    .orderBy(workingOrders.openedAt, workingOrders.orderNumber, workingOrders.id);
  const { received, holding, holdingMoney, money } = await readPaymentsByBill(
    tx,
    rows.map((row) => row.workingOrderId),
  );
  const identities = await VENUE_SERVICE.readBillIdentities(
    tx,
    rows.map((row) => row.workingOrderId),
  );
  const deferred = await readDeferredBillIds(
    tx,
    rows.map((row) => row.workingOrderId),
  );
  const bills = rows.map((row): FamilyBill => {
    const total = row.waitingCancelled ? ZERO : rawCentsToDecimal(row.total);
    const owing = row.status === "open" || row.status === "placed";
    const identity = identities.get(row.workingOrderId);
    const abandoned = row.status === "abandoned";
    if (!abandoned && identity?.number == null) {
      // A fault in Waitron: the paths that put a bill on a table number it. The bill is shown
      // unnumbered and the rest of the floor carries on (owner, 2026-10-30; decision in
      // docs/backlog/till.md).
      log?.("error", "bill.number_missing", {
        billId: row.workingOrderId,
        partyId: row.partyId!,
      });
    }
    const outstanding = owing ? outstandingOf(total, received.get(row.workingOrderId)) : ZERO;
    const overpaid = overpaidBy(outstanding);
    return {
      workingOrderId: row.workingOrderId,
      partyId: row.partyId!,
      label: row.label,
      billNumber: abandoned ? null : (identity?.number ?? null),
      billName: identity?.name ?? null,
      status: row.status,
      ...(row.waitingCancelled ? { cancelled: true as const } : {}),
      leftUnpaid: row.leftUnpaid,
      ...(isUnansweredCopy(row) ? { fromCopy: true as const } : {}),
      ...(row.paidOnOldBox ? { paidOnOldBox: true as const } : {}),
      total,
      outstanding: overpaid === undefined ? outstanding : ZERO,
      ...(overpaid === undefined ? {} : { overpaid }),
      hasPayments: holding.has(row.workingOrderId),
      ...(holdingMoney.has(row.workingOrderId) ? { holdsMoney: true as const } : {}),
      ...(deferred.has(row.workingOrderId) ? { deferred: true as const } : {}),
      lines: row.lines,
    };
  });
  bills.sort(
    (a, b) =>
      (a.billNumber ?? Infinity) - (b.billNumber ?? Infinity) ||
      (a.workingOrderId < b.workingOrderId ? -1 : a.workingOrderId > b.workingOrderId ? 1 : 0),
  );
  return {
    bills: new Map(
      [...families].map(([root, family]) => {
        const inFamily = new Set(family);
        return [root, bills.filter((bill) => inFamily.has(bill.partyId))];
      }),
    ),
    off,
    money,
  };
}

/** Keys a retry may change without being another command: the id itself and re-read revisions. */
const NOT_FINGERPRINTED = new Set([
  "submissionId",
  "expectedPartyRevision",
  "draftRevision",
  "expectedRevision",
]);

/** JSON with every object's keys sorted, so two spellings of one value print alike. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * SHA-256 of `args` as canonical JSON, leaving out the keys a retry may change without being
 * another request (the submission id itself, and re-read revisions).
 */
export function fingerprint(args: Record<string, unknown>): string {
  const kept = Object.fromEntries(
    Object.entries(args).filter(([key]) => !NOT_FINGERPRINTED.has(key)),
  );
  return createHash("sha256").update(canonicalJson(kept)).digest("hex");
}

const scopeIdOf = (scope: CommandScope) =>
  scope.kind === "party" ? scope.partyId : scope.workingOrderId;

const recordedCommand = (scope: CommandScope, submissionId: string) =>
  and(
    eq(serviceCommands.scopeKind, scope.kind),
    eq(serviceCommands.scopeId, scopeIdOf(scope)),
    eq(serviceCommands.submissionId, submissionId),
  );

/** Whether {@link runServiceCommand} has recorded a command under `submissionId` in `scope`, of
 * whatever kind and arguments. */
export async function isServiceCommandRecorded(
  tx: Transaction,
  scope: CommandScope,
  submissionId: string,
): Promise<boolean> {
  const [recorded] = await tx
    .select({ kind: serviceCommands.kind })
    .from(serviceCommands)
    .where(recordedCommand(scope, submissionId));
  return recorded !== undefined;
}

/**
 * Run a service command at most once per submission id in its scope, in the caller's transaction.
 * `args` is the command's path ids and body. A repeat of the same kind and arguments returns the
 * recorded result and runs nothing; the same id with another kind or other arguments is
 * `submission.id_reused`. The replay check comes before anything else the command checks, so a
 * retry is answered even once the party has closed. The result is recorded as JSON, so a replay
 * returns what JSON can carry of it. `requireParty` is what a party must pass, open by default.
 */
export async function runServiceCommand<R>(
  tx: Transaction,
  scope: CommandScope,
  submissionId: string,
  kind: string,
  args: Record<string, unknown>,
  run: () => Promise<R>,
  sink?: Set<string>,
  requireParty = requireOpenParty,
): Promise<R> {
  const scopeId = scopeIdOf(scope);
  const print = fingerprint(args);
  const [recorded] = await tx
    .select({
      kind: serviceCommands.kind,
      fingerprint: serviceCommands.fingerprint,
      result: serviceCommands.result,
    })
    .from(serviceCommands)
    .where(recordedCommand(scope, submissionId));
  if (recorded !== undefined) {
    if (recorded.kind !== kind || recorded.fingerprint !== print) {
      throw new AppError("submission.id_reused", { submissionId });
    }
    for (const id of recorded.result.madeHere ?? []) sink?.add(id);
    return recorded.result.value as R;
  }
  if (scope.kind === "party") await requireParty(tx, scope.partyId);
  const before = new Set(sink);
  const result = await run();
  const madeHere = [...(sink ?? [])].filter((id) => !before.has(id));
  await tx.insert(serviceCommands).values({
    scopeKind: scope.kind,
    scopeId,
    submissionId,
    kind,
    fingerprint: print,
    result: madeHere.length === 0 ? { value: result } : { value: result, madeHere },
  });
  return result;
}
