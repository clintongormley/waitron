import { ensureOperator } from "./cancel-line.js";
import { testTradingAdmission } from "./trading-admission.js";
import { addTabRound } from "./order-writer-fixture.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  addProductToMenu,
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  listAvailableProducts,
} from "@waitron/menu";
import {
  billPayments,
  diningTables,
  floorZones,
  parties,
  partyTables,
  persons,
  personStaffRoles,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { ensureFixtureJobRole } from "@waitron/db/testing/seed.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { planVenue } from "@waitron/provisioning";
import { serviceSteps, saveServiceSteps } from "@waitron/venue-service";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import type { VenueResult } from "@waitron/provisioning";
import { nodeId as brandNodeId } from "@waitron/shared";
import { splitBill } from "./bill-action-fixture.js";
import { paySavedBillInCash, takeBillPayment } from "./bill-payment-fixture.js";
import { deploymentEnvironment } from "../config.js";
import { ALL_MODULES, VENUE_SERVICE } from "../modules.js";

import { placeGroups } from "./group-submit-fixture.js";
import { memberTables, seatTable, setPartyName } from "../parties.js";
import { joinTables } from "./table-action-fixture.js";
import { createTable } from "./live-table.js";
import type { DeviceRequestConfig } from "../trading-context.js";
import { systemClock } from "../till-backend.js";
import { listTablesWithState } from "../working-order-table-state.js";
import { parkOrder } from "../working-order-open.js";
import { publishWorkingMenu } from "./publish-menu.js";
import { offerProducts, type ZoneOffers } from "./zone-offers.js";
import { deviceRequestCfg, openTillSession } from "./session-device.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";

/**
 * A provisioned venue for the party suites: real Veri*Factu filing that never contacts AEAT, one
 * menu sold in the "tables" zone, and helpers that seat, order and pay as the till does.
 */
const LOCALE = "es-ES";

export const OPERATOR = "cccccccc-0000-4000-8000-000000000001";

/** The staff name of the venue's 3.00 beer. */
export const BEER = "Caña";

// Each product's staff, customer-facing and kitchen names differ (docs/developers/products.md).
const MENU: { name: string; customer: string; kitchen: string; price: string }[] = [
  { name: "Burger", customer: "Hamburguesa de la casa", kitchen: "BURG", price: "12.00" },
  { name: "Red wine bottle", customer: "Rioja crianza", kitchen: "TINTO", price: "30.00" },
  { name: "Water", customer: "Agua mineral", kitchen: "AGUA", price: "2.00" },
  { name: "Flan", customer: "Flan de huevo", kitchen: "FLAN", price: "5.00" },
  { name: "Paella", customer: "Paella valenciana", kitchen: "PAELLA", price: "20.00" },
  { name: "Tarta", customer: "Tarta de queso", kitchen: "TARTA", price: "15.00" },
  { name: BEER, customer: "Caña de cerveza", kitchen: "CANA", price: "3.00" },
];

export interface PartyVenue {
  db: Database;
  backend: FiscalBackend;
  clock: TrustedClock;
  cfg: DeviceRequestConfig;
  /** {@link OPERATOR}'s open session on the venue's device, which a bill payment is taken under. */
  operator: { personId: string; sessionId: string };
  /** The "tables" zone. */
  tables: ZoneOffers;
  /** The venue's counter-default zone, selling the same offers as the tables zone. */
  counter: ZoneOffers;
  /** The offer selling the product named `name` in the tables zone. */
  item(name: string): string;
  /** The offer selling the product named `name` in the counter zone. */
  counterItem(name: string): string;
  productId(name: string): string;
  /** A fresh dining table, in the tables zone unless another is named. */
  table(label: string, zoneId?: string, options?: { today?: boolean }): Promise<string>;
}

/** What the database-only helpers need: a suite's `useVenueDb` handle passes too. */
type HasDb = Pick<PartyVenue, "db">;

export async function setupPartyVenue(db: Database): Promise<PartyVenue> {
  const clock = systemClock();
  const backend = new VerifactuBackend({
    clock,
    db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
  const venue: VenueResult = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "60000001Q",
        legalName: "Visitas SL",
        name: "Sala",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db, modules: ALL_MODULES },
  );
  const cfg = await deviceRequestCfg(db, {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  });
  await withTransaction(db, (tx) => ensureOperator(tx, OPERATOR));
  const operator = {
    personId: OPERATOR,
    sessionId: await openTillSession(db, { deviceId: cfg.origin.deviceId, personId: OPERATOR }),
  };
  const { tables, counter, productIds } = await withTransaction(db, async (tx) => {
    await tx.execute(
      sql`update departments set operation_description = ${"Restaurante"} where is_default = 1`,
    );
    const [admin] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    await tx
      .insert(personStaffRoles)
      .values({ personId: admin!.id, staffRoleId: await ensureFixtureJobRole(tx) });
    const cat = await createMenu(tx, { name: `Party menu ${venue.nodeId}` });
    const category = await createCategory(tx, { name: "Platos" });
    for (const product of MENU) {
      await createProduct(tx, {
        categoryId: category.id,
        name: product.name,
        customerName: { es: product.customer },
        kitchenName: product.kitchen,
        pricingUnit: "each",
        unitPrice: product.price,
      });
    }
    await assignMenuToVenue(tx, cat.id);
    const available = (await listAvailableProducts(tx)).products;
    const offers = {
      tables: await offerProducts(tx, { zone: "tables" }),
      counter: await offerProducts(tx, { zone: "counter" }),
      productIds: new Map(available.map((p) => [p.name, p.id])),
    };
    const stepDepartments = new Set(
      (await tx.select({ departmentId: serviceSteps.departmentId }).from(serviceSteps)).map(
        (row) => row.departmentId,
      ),
    );
    for (const departmentId of stepDepartments) await saveServiceSteps(tx, departmentId, []);
    return offers;
  });
  return {
    db,
    backend,
    clock,
    cfg,
    operator,
    tables,
    counter,
    item: (name) => tables.offerFor(productIds.get(name)!),
    counterItem: (name) => counter.offerFor(productIds.get(name)!),
    productId: (name) => productIds.get(name)!,
    table: (label, zoneId = tables.zoneId, options) =>
      withTransaction(db, async (tx) => {
        const { id } = await createTable(tx, { label, zoneId }, options);
        return id;
      }),
  };
}

/** A dining table in the tables zone at a chosen id, for a test whose answer must not follow id order. */
export async function tableAt(v: PartyVenue, id: string, label: string): Promise<string> {
  await inTx(v, async (tx) => {
    await tx.insert(diningTables).values({ id, label, zoneId: v.tables.zoneId });
    await tx.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, id));
  });
  return id;
}

export function inTx<T>(v: HasDb, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(v.db, fn);
}

export async function seat(
  v: PartyVenue,
  tableId: string,
  guestCount: number | null = null,
): Promise<{ partyId: string; tabId: string; revision: number }> {
  return inTx(v, async (tx) => {
    await ensureOperator(tx, OPERATOR);
    return seatTable(tx, v.cfg, { tableId, guestCount, operatorId: OPERATOR });
  });
}

export async function seatWithNoAllergies(
  v: PartyVenue,
  tableId: string,
  guestCount: number | null = null,
): Promise<{ partyId: string; tabId: string; revision: number }> {
  const seated = await seat(v, tableId, guestCount);
  await inTx(v, (tx) =>
    VENUE_SERVICE.writePartyAllergy(tx, seated.partyId, { answer: "none", guests: [] }, OPERATOR),
  );
  return seated;
}

/** One of each dish named, added to that bill as a round. */
export async function order(v: PartyVenue, billId: string, ...names: string[]): Promise<void> {
  await inTx(v, async (tx) => {
    const [bill] = await tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    if (
      bill?.partyId != null &&
      (await VENUE_SERVICE.readPartyAllergy(tx, bill.partyId)).answer === null
    )
      await VENUE_SERVICE.writePartyAllergy(
        tx,
        bill.partyId,
        { answer: "none", guests: [] },
        OPERATOR,
      );
    await addTabRound(
      tx,
      v.cfg,
      billId,
      names.map((name) => ({ menuItemId: v.item(name), quantity: "1" })),
    );
  });
}

/** One of each dish named, sent as one fired group by {@link OPERATOR}, to `billId` when given. */
export async function orderForParty(
  v: PartyVenue,
  partyId: string,
  names: string[],
  billId?: string,
): Promise<{ tabId: string; revision: number }> {
  const { tabId, revision } = await inTx(v, async (tx) => {
    if ((await VENUE_SERVICE.readPartyAllergy(tx, partyId)).answer === null)
      await VENUE_SERVICE.writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, OPERATOR);
    return placeGroups(tx, v.cfg, partyId, {
      groups: [
        {
          lines: names.map((name) => ({ menuItemId: v.item(name), quantity: "1" })),
          release: "fire",
        },
      ],
      operatorId: OPERATOR,
      ...(billId === undefined ? {} : { billId }),
    });
  });
  return { tabId, revision };
}

/** What a bill or table action is sent on a party: the revision the caller read, and who acts. */
export async function commandFor(
  v: HasDb,
  partyId: string,
): Promise<{ expectedPartyRevision: number; operatorId: string }> {
  return { expectedPartyRevision: await revisionOf(v, partyId), operatorId: OPERATOR };
}

/** Splits the named lines off the bill onto a new bill of the party, as the till's split does. */
export async function split(
  v: PartyVenue,
  partyId: string,
  billId: string,
  lineNos: number[],
): Promise<string> {
  const sent = await commandFor(v, partyId);
  const split = await inTx(v, (tx) =>
    splitBill(
      tx,
      v.cfg,
      billId,
      lineNos.map((lineNo) => ({ lineNo })),
      sent,
    ),
  );
  return split.billId;
}

export function partyTestHelpers(suite: HasDb) {
  /** The party a table belongs to, while it belongs to one. */
  async function partyForTable(
    tx: Transaction,
    tableId: string,
  ): Promise<{ partyId: string; revision: number } | null> {
    const [row] = await tx
      .select({ partyId: parties.id, revision: parties.revision })
      .from(partyTables)
      .innerJoin(parties, eq(parties.id, partyTables.partyId))
      .where(and(eq(partyTables.tableId, tableId), isNull(partyTables.leftAt)));
    return row ?? null;
  }

  async function membershipsOf(partyId: string) {
    return inTx(suite, (tx) =>
      tx.select().from(partyTables).where(eq(partyTables.partyId, partyId)),
    );
  }

  /** Joins a free table to the party, as the till's join does. */
  async function join(cfg: DeviceRequestConfig, partyId: string, tableId: string): Promise<void> {
    const command = await commandFor(suite, partyId);
    await inTx(suite, (tx) =>
      joinTables(tx, cfg, partyId, tableId, { ...command, otherPartyId: null }),
    );
  }

  return { partyForTable, membershipsOf, join };
}

export async function nextMillisecond(): Promise<void> {
  const start = Date.now();
  while (Date.now() <= start) await new Promise((resolve) => setTimeout(resolve, 1));
}

/** Joins a free table to the party, as the till's join does, a millisecond after the last. */
export async function join(v: PartyVenue, partyId: string, tableId: string): Promise<void> {
  await nextMillisecond();
  const sent = await commandFor(v, partyId);
  await inTx(v, (tx) => joinTables(tx, v.cfg, partyId, tableId, { ...sent, otherPartyId: null }));
}

/** Names the party, as the till's rename does. */
export async function nameParty(v: HasDb, partyId: string, name: string): Promise<void> {
  const expectedPartyRevision = await revisionOf(v, partyId);
  await inTx(v, (tx) => setPartyName(tx, { partyId, name, expectedPartyRevision }));
}

/** The table as the till's floor lists it. */
export async function floorRow(v: HasDb, tableId: string) {
  const rows = await inTx(v, (tx) => listTablesWithState(tx));
  return rows.find((row) => row.id === tableId)!;
}

/** The bill the floor opens the party's tables on (`TableParty.openingBillId`). */
export async function openingBillOfParty(v: HasDb, partyId: string): Promise<string | null> {
  const rows = await inTx(v, (tx) => listTablesWithState(tx));
  const row = rows.find((candidate) => candidate.party?.id === partyId);
  if (row === undefined) throw new Error(`no table on the floor holds party ${partyId}`);
  return row.party!.openingBillId;
}

/** Pays the bill in cash in one go, sending `guestCount` when one is given. */
export async function pay(
  v: PartyVenue,
  billId: string,
  tendered: string,
  ...guestCount: [] | [number | null]
): Promise<void> {
  await paySavedBillInCash(
    { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
    v.cfg,
    v.operator,
    billId,
    tendered,
    ...guestCount,
  );
}

/**
 * A bill that is placed but unpaid. By direct write: no product path places a bill that belongs to a
 * table's party — a split bill takes its source's `table_tab` mode, which files nothing at placing.
 */
export async function placeByHand(v: HasDb, billId: string): Promise<void> {
  await inTx(v, (tx) =>
    tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, billId)),
  );
}

export async function revisionOf(v: HasDb, partyId: string): Promise<number> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.revision;
}

export async function departmentOf(v: HasDb, zoneId: string): Promise<string> {
  const [row] = await withTransaction(v.db, (tx) =>
    tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId)),
  );
  return row!.departmentId;
}

export async function setOpenedAt(v: HasDb, partyId: string, iso: string): Promise<void> {
  await withTransaction(v.db, (tx) =>
    tx.update(parties).set({ openedAt: iso }).where(eq(parties.id, partyId)),
  );
}

export async function partyRow(v: HasDb, partyId: string): Promise<typeof parties.$inferSelect> {
  const [row] = await inTx(v, (tx) => tx.select().from(parties).where(eq(parties.id, partyId)));
  return row!;
}

/** The tables the party holds, in the order they joined it. */
export async function activeTablesOf(v: HasDb, partyId: string): Promise<string[]> {
  return inTx(v, (tx) => memberTables(tx, partyId));
}

export async function tableRow(
  v: HasDb,
  tableId: string,
): Promise<typeof diningTables.$inferSelect> {
  const [row] = await inTx(v, (tx) =>
    tx.select().from(diningTables).where(eq(diningTables.id, tableId)),
  );
  return row!;
}

export async function billRow(
  v: HasDb,
  billId: string,
): Promise<typeof workingOrders.$inferSelect> {
  const [row] = await inTx(v, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return row!;
}

export async function statusOf(v: HasDb, billId: string): Promise<string> {
  return (await billRow(v, billId)).status;
}

/** The party's own bills, in the order they were opened. */
export async function billsOfParty(v: HasDb, partyId: string): Promise<string[]> {
  const rows = await inTx(v, (tx) =>
    tx
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId))
      .orderBy(asc(workingOrders.openedAt), asc(workingOrders.orderNumber)),
  );
  return rows.map((row) => row.id);
}

/** The bill's lines in line order, as stored: quantity in thousandths, price in cents. */
export async function linesOf(
  v: HasDb,
  billId: string,
): Promise<
  {
    lineNo: number;
    name: string;
    quantity: number;
    unitPriceGross: number;
    groupId: string | null;
  }[]
> {
  return inTx(v, (tx) =>
    tx
      .select({
        lineNo: workingOrderLines.lineNo,
        name: workingOrderLines.name,
        quantity: workingOrderLines.quantity,
        unitPriceGross: workingOrderLines.unitPriceGross,
        groupId: workingOrderLines.groupId,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
}

/** An open counter order of no party in the counter zone, one of each dish named. */
export async function counterOrder(v: PartyVenue, ...names: string[]): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: v.db }, v.cfg, {
    id,
    zoneId: v.counter.zoneId,
    lines: names.map((name) => ({ menuItemId: v.counterItem(name), quantity: "1" })),
    operatorId: OPERATOR,
  });
  return id;
}

/**
 * A menu of its own offering the product at `price`, added to the zone's department list and made
 * the zone's all-day menu, and published; answers the offer. Every zone of that department serves
 * the menu too.
 */
export async function pricedInZone(
  v: PartyVenue,
  zoneId: string,
  productName: string,
  price: string,
): Promise<string> {
  return inTx(v, async (tx) => {
    const menu = await createMenu(tx, { name: `Precios ${randomUUID().slice(0, 8)}` });
    const offer = await addProductToMenu(tx, {
      menuId: menu.id,
      productId: v.productId(productName),
      grossPrice: price,
    });
    await offerMenuThroughZone(tx, zoneId, menu.id, { makeDefault: true });
    await publishWorkingMenu(tx, menu.id);
    return offer.id;
  });
}

/** The party holding the table now, or null. */
export async function partyAt(v: HasDb, tableId: string): Promise<string | null> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ partyId: partyTables.partyId })
      .from(partyTables)
      .where(and(eq(partyTables.tableId, tableId), isNull(partyTables.leftAt))),
  );
  return row?.partyId ?? null;
}

/** A cash contribution of `amount` towards the bill; answers the payment's id. */
export async function cashContribution(
  v: PartyVenue,
  billId: string,
  amount: string,
): Promise<string> {
  const result = await takeBillPayment(
    { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
    v.cfg,
    billId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    v.operator,
  );
  return result.payment.id;
}

/** The bill's payments, oldest first. */
export async function paymentsOf(v: HasDb, billId: string) {
  return inTx(v, (tx) =>
    tx
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, billId))
      .orderBy(asc(billPayments.createdAt)),
  );
}

/** The service zone the bill's context names, or null when it has none. */
export async function zoneOf(v: HasDb, billId: string) {
  const context = await inTx(v, (tx) => VENUE_SERVICE.findOrderContext(tx, billId));
  return context?.zoneId ?? null;
}
