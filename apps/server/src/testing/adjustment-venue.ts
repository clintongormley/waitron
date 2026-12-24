import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./trading-admission.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { setRoutingCell, writePartyAllergy } from "@waitron/venue-service";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { onTestFinished } from "vitest";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createExtraList,
  createProduct,
  setProductVariants,
  setTakeawayVatRate,
  writeProductModifiers,
} from "@waitron/menu";
import {
  ADJUSTMENTS_PERMISSIONS,
  createAdjustmentReason,
  type AdjustmentReasonInput,
} from "@waitron/adjustments";
import {
  kitchenStations,
  orderEvents,
  products,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { createPinThrottle, loginWithPin, registerModulePermissions } from "@waitron/identity";
import { createPrinter } from "@waitron/printing";
import { planVenue } from "@waitron/provisioning";
import {
  decimal,
  nodeId as brandNodeId,
  seriesId as brandSeriesId,
  type ExtraSelection,
} from "@waitron/shared";
import { deploymentEnvironment } from "../config.js";
import { DEVICE_COOKIE } from "../device-session.js";
import type { Logger } from "../logger.js";
import { ALL_MODULES } from "../modules.js";

import { placeGroups } from "./group-submit-fixture.js";
import { printHoldTickets } from "../order-group-hold-paper.js";
import { recordGroupEvent, startGroup } from "../order-group-records.js";
import { bumpRevision } from "../working-order-edit-state.js";
import { insertTabRound, priceTabRound, type TabRoundLine } from "../working-order-open.js";
import { fireLines } from "../working-order-kitchen-fire.js";
import { seatTable } from "../parties.js";
import { attachPrinterToStation } from "../station-printers.js";
import { createTable } from "./live-table.js";
import { mountTillApi } from "../till-api.js";
import { overridePinAttempts } from "../till-request-fields.js";
import type { CheckedApprover } from "../adjustments-apply.js";
import { systemClock } from "../till-backend.js";
import type { DeviceRequestConfig } from "../trading-context.js";
import { SESSION_COOKIE } from "../till-session.js";
import { enrolDeviceForTest } from "./enrol.js";
import { offerProducts, type ZoneOffers } from "./zone-offers.js";
import { BASIC_ACTIONS, deviceRequestCfg } from "./session-device.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";

/**
 * A provisioned venue for the adjustment suites: real Veri*Factu filing that never contacts AEAT, a
 * kitchen printer on the default station, people at every role, and the reasons the cases apply.
 */
const LOCALE = "es-ES";

// Each product's staff, customer-facing and kitchen names differ (docs/developers/products.md).
const MENU: {
  name: string;
  customer: string;
  kitchen: string;
  price: string;
  unit: "each" | "weight";
  vat: "general" | "reduced";
}[] = [
  {
    name: "Burger",
    customer: "Beef burger",
    kitchen: "BURG",
    price: "12.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Steak",
    customer: "Chargrilled rib steak",
    kitchen: "RIBEYE",
    price: "25.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Bottle",
    customer: "Bottle of Rioja",
    kitchen: "RED",
    price: "30.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Croquettes",
    customer: "Ham croquettes",
    kitchen: "CROQ",
    price: "3.33",
    unit: "each",
    vat: "general",
  },
  {
    name: "Ham",
    customer: "Iberian ham",
    kitchen: "CURED",
    price: "24.00",
    unit: "weight",
    vat: "reduced",
  },
  {
    name: "Fish",
    customer: "Grilled hake",
    kitchen: "HAKE",
    price: "12.99",
    unit: "weight",
    vat: "reduced",
  },
  {
    name: "Bread",
    customer: "Country bread",
    kitchen: "LOAF",
    price: "2.50",
    unit: "each",
    vat: "reduced",
  },
  {
    name: "Water",
    customer: "Mineral water",
    kitchen: "STILL",
    price: "2.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Salad",
    customer: "House salad",
    kitchen: "GREENS",
    price: "10.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Tortilla",
    customer: "Tortilla tapa",
    kitchen: "TORT",
    price: "3.33",
    unit: "each",
    vat: "reduced",
  },
  {
    name: "Peppers",
    customer: "Pepper tapa",
    kitchen: "PEPS",
    price: "3.33",
    unit: "each",
    vat: "reduced",
  },
  {
    name: "Draught beer",
    customer: "Small draught beer",
    kitchen: "BEER",
    price: "3.34",
    unit: "each",
    vat: "general",
  },
  {
    name: "Pizza",
    customer: "Margherita pizza",
    kitchen: "PIZZA",
    price: "9.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Olives",
    customer: "Marinated olives",
    kitchen: "OLIV",
    price: "1.50",
    unit: "each",
    vat: "general",
  },
  // Sold only as its variant, the Wine glass (below).
  {
    name: "Wine",
    customer: "House wine",
    kitchen: "CARAFE",
    price: "18.00",
    unit: "each",
    vat: "general",
  },
  // Poured at the bar: routed to no preparation, so it is stamped sent and gets no kitchen item.
  {
    name: "Coffee",
    customer: "Espresso",
    kitchen: "SHOT",
    price: "1.50",
    unit: "each",
    vat: "general",
  },
  {
    name: "Soup",
    customer: "Soup of the day",
    kitchen: "SOUP",
    price: "6.00",
    unit: "each",
    vat: "general",
  },
  {
    name: "Flan",
    customer: "Caramel custard",
    kitchen: "FLAN",
    price: "5.00",
    unit: "each",
    vat: "reduced",
  },
];

/** The reasons every suite shares; a case that edits a reason makes its own. */
export const REASONS = {
  complaint: {
    name: "Guest complaint",
    names: { en: "Guest complaint", es: "Queja" },
    kind: "comp",
    actions: ["comp", "discount_percent", "discount_amount"],
    maxPercentBp: null,
    maxAmount: decimal("30.00"),

    noteRequired: false,
  },
  staffMeal: {
    name: "Crew meal",
    names: { en: "Crew meal", es: "Comida de personal" },
    kind: "comp",
    actions: ["discount_percent", "discount_amount"],
    maxPercentBp: 5000,
    maxAmount: null,

    noteRequired: false,
  },
  /** Free and every discount, no limits, anyone. */
  house: {
    name: "House",
    names: { en: "House", es: "Casa" },
    kind: "comp",
    actions: ["comp", "discount_percent", "discount_amount"],
    maxPercentBp: null,
    maxAmount: null,

    noteRequired: false,
  },
  /** A cancel, with no note. */
  houseVoid: {
    name: "House void",
    names: { en: "House void", es: "Casa anulación" },
    kind: "void",
    actions: ["cancel"],
    maxPercentBp: null,
    maxAmount: null,

    noteRequired: false,
  },
  /** A cancel, with a note. */
  mistake: {
    name: "Mistake",
    names: { en: "Mistake", es: "Error" },
    kind: "void",
    actions: ["cancel"],
    maxPercentBp: null,
    maxAmount: null,

    noteRequired: true,
  },
} satisfies Record<string, AdjustmentReasonInput>;

export interface AdjustmentVenue {
  seriesId: ReturnType<typeof brandSeriesId>;
  db: Database;
  backend: FiscalBackend;
  clock: TrustedClock;
  cfg: DeviceRequestConfig;
  /** The display language the till routes are mounted with; the same code as `cfg.locale`. */
  venueLocale: string;
  tables: ZoneOffers;
  /** The offer selling the product named `name` in the tables zone. */
  item(name: string): string;
  productId(name: string): string;
  /** The extras list offered with the Pizza, holding the Olives at €1.50. */
  pizzaExtras: string;
  /** The Wine's one variant, whose staff, customer-facing and kitchen names all differ from the Wine's. */
  wineGlassId: string;
  olivesId: string;
  stationId: string;
  printerId: string;
  reasonId: Record<keyof typeof REASONS, string>;
  /** People by role; each one's PIN is in {@link PINS}. */
  staffId: string;
  supervisorId: string;
  managerId: string;
  app: Hono;
  /** A till device and the session of each person, by role. */
  cookie: { staff: string; supervisor: string; manager: string };
  /** The till device each `cookie` session is on. */
  deviceId: string;
}

export const PINS = { staff: "5555", supervisor: "6666", manager: "7777" } as const;

/** `personId`'s `pin` as the write path takes an approver, under a wrong-PIN limit of its own. */
export function approverPin(personId: string, pin: string): CheckedApprover {
  return { personId, pin, attempts: overridePinAttempts(createPinThrottle(), "test-device") };
}

const quiet: Logger = () => {};

export async function provisionAdjustmentVenue(
  db: Database,
  options: { clock?: TrustedClock } = {},
): Promise<AdjustmentVenue> {
  registerModulePermissions(ADJUSTMENTS_PERMISSIONS);
  const clock = options.clock ?? systemClock();
  const backend = new VerifactuBackend({
    clock,
    db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
  const provisioned = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "62000003F",
        legalName: "Ajustes SL",
        name: "Dining room",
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
    nodeId: brandNodeId(provisioned.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  });
  const seeded = await withTransaction(db, async (tx) => {
    await tx.execute(
      sql`update departments set operation_description = ${"Restaurante"} where is_default = 1`,
    );
    const [station] = await tx
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    const printer = await createPrinter(tx, {
      name: "Kitchen printer",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    await attachPrinterToStation(tx, {
      stationId: station!.id,
      printerId: printer.id,
    });
    const cat = await createMenu(tx, { name: `Adjustment menu ${cfg.nodeId}` });
    const category = await createCategory(tx, { name: "Dishes" });
    const productIds = new Map<string, string>();
    for (const item of MENU) {
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: item.name,
        customerName: { es: item.customer },
        kitchenName: item.kitchen,
        pricingUnit: item.unit,
        unitPrice: item.price,
      });
      productIds.set(item.name, product.id);
    }
    const [wineGlass] = await setProductVariants(
      tx,
      productIds.get("Wine")!,
      [
        {
          name: "Wine glass",
          customerName: { es: "Glass of red" },
          kitchenName: "GLASS",
          image: null,
          unitPrice: "4.00",
          available: true,
        },
      ],
      LOCALE,
    );
    const extras = await createExtraList(
      tx,
      {
        name: "Toppings",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 2,
        active: true,
        items: [
          {
            productId: productIds.get("Olives")!,
            maxQuantity: 2,
            preselected: false,
            price: "1.50",
          },
        ],
      },
      LOCALE,
    );
    await writeProductModifiers(tx, productIds.get("Pizza")!, [{ kind: "extras", id: extras.id }]);
    await assignMenuToVenue(tx, cat.id);
    const tables = await offerProducts(tx, { zone: "tables" });
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: productIds.get("Coffee")! }, zoneId: null },
      { kind: "no_preparation" },
    );
    const people = await seedPersons(tx, [
      { displayName: "Anna", pinHash: fixturePinHash(PINS.staff), role: "staff" },
      { displayName: "Sara", pinHash: fixturePinHash(PINS.supervisor), role: "supervisor" },
      { displayName: "Martha", pinHash: fixturePinHash(PINS.manager), role: "manager" },
    ]);
    const [profile] = await seedDeviceProfiles(tx, {
      name: "Counter till",
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS, "take-cash"],
    });
    const reasonId = {} as Record<keyof typeof REASONS, string>;
    for (const [key, input] of Object.entries(REASONS)) {
      reasonId[key as keyof typeof REASONS] = (await createAdjustmentReason(tx, input)).id;
    }
    return {
      productIds,
      tables,
      stationId: station!.id,
      printerId: printer.id,
      pizzaExtras: extras.id,
      wineGlassId: wineGlass!.id,
      people: people.map((person) => person.id),
      profileId: profile!.id,
      reasonId,
    };
  });
  const [staffId, supervisorId, managerId] = seeded.people as [string, string, string];
  const device = await enrolDeviceForTest(db, cfg, {
    name: "Bar till",
    profileId: seeded.profileId,
  });
  const cookieOf = async (personId: string, pin: string) => {
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId, pin }),
    );
    return `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
  };
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db,
      backend,
      clock,
      cfg,
      secureCookies: false,
      venueLocale: LOCALE,
    },
    quiet,
  );
  return {
    db,
    backend,
    clock,
    cfg,
    seriesId: brandSeriesId(provisioned.seriesIds[0]!),
    venueLocale: LOCALE,
    tables: seeded.tables,
    item: (name) => seeded.tables.offerFor(seeded.productIds.get(name)!),
    productId: (name) => seeded.productIds.get(name)!,
    pizzaExtras: seeded.pizzaExtras,
    wineGlassId: seeded.wineGlassId,
    olivesId: seeded.productIds.get("Olives")!,
    stationId: seeded.stationId,
    printerId: seeded.printerId,
    reasonId: seeded.reasonId,
    staffId,
    supervisorId,
    managerId,
    app,
    deviceId: device.deviceId,
    cookie: {
      staff: await cookieOf(staffId, PINS.staff),
      supervisor: await cookieOf(supervisorId, PINS.supervisor),
      manager: await cookieOf(managerId, PINS.manager),
    },
  };
}

export function inTx<T>(venue: Pick<AdjustmentVenue, "db">, fn: (tx: Transaction) => Promise<T>) {
  return withTransaction(venue.db, fn);
}

/** Sets each named product's takeaway rate for this test, putting the venue default 10.00 back after. */
export async function takeawayRates(
  venue: Pick<AdjustmentVenue, "db">,
  rates: Record<string, string>,
) {
  for (const [name, rate] of Object.entries(rates)) {
    const [product] = await inTx(venue, (tx) =>
      tx.select({ id: products.id }).from(products).where(eq(products.name, name)),
    );
    await inTx(venue, (tx) => setTakeawayVatRate(tx, product!.id, rate));
    onTestFinished(() => inTx(venue, (tx) => setTakeawayVatRate(tx, product!.id, "10.00")));
  }
}

/** One round line: a product by name, a quantity, the variant it is sold as, and extras picks for
 * the Pizza: of its Olives, or `extras` as the till sends them. */
export interface RoundLine {
  name: string;
  quantity?: string;
  variantId?: string;
  olives?: number;
  extras?: ExtraSelection[];
}

/** The round `lines` ask for, as a placed group's lines. */
function roundLines(venue: AdjustmentVenue, lines: RoundLine[]): TabRoundLine[] {
  return lines.map((line) => ({
    menuItemId: venue.item(line.name),
    quantity: line.quantity ?? "1",
    ...(line.variantId === undefined ? {} : { variantId: line.variantId }),
    ...(line.olives === undefined && line.extras === undefined
      ? {}
      : {
          extras: [
            ...(line.olives === undefined
              ? []
              : [
                  {
                    listId: venue.pizzaExtras,
                    picks: [{ productId: venue.olivesId, quantity: line.olives }],
                  },
                ]),
            ...(line.extras ?? []),
          ],
        }),
  }));
}

/**
 * A party seated at a fresh table by `operatorId`, with `lines` placed on its bill as one group,
 * fired or held. Answers the party, its bill and the bill's revision. With `shape: "grouped"` each
 * line is one stored line of its count, as an order stored before portions is.
 */
export async function billWith(
  venue: AdjustmentVenue,
  lines: RoundLine[],
  opts: {
    release?: "fire" | "hold";
    operatorId?: string;
    shape?: "grouped";
    dining?: "takeaway";
  } = {},
): Promise<{ partyId: string; billId: string; revision: number }> {
  const operatorId = opts.operatorId ?? venue.staffId;
  const release = opts.release ?? "fire";
  return inTx(venue, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.tables.zoneId,
    });
    const seated = await seatTable(tx, venue.cfg, {
      tableId: table.id,
      guestCount: null,
      operatorId,
    });
    await writePartyAllergy(tx, seated.partyId, { answer: "none", guests: [] }, operatorId);
    if (opts.dining !== undefined) {
      await tx
        .update(workingOrders)
        .set({ dining: opts.dining })
        .where(eq(workingOrders.id, seated.tabId));
    }
    if (lines.length > 0 && opts.shape === "grouped") {
      await placeGrouped(tx, venue.cfg, seated, roundLines(venue, lines), release, operatorId);
    } else if (lines.length > 0) {
      await placeGroups(tx, venue.cfg, seated.partyId, {
        groups: [{ lines: roundLines(venue, lines), release }],
        operatorId,
        billId: seated.tabId,
      });
    }
    const [order] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, seated.tabId));
    return { partyId: seated.partyId, billId: seated.tabId, revision: order!.revision };
  });
}

/** One group placed as `placeGroups` placed it before portions, each line stored once; answers its id. */
export async function placeGrouped(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  seated: { partyId: string; tabId: string },
  lines: TabRoundLine[],
  release: "fire" | "hold",
  operatorId: string,
): Promise<string> {
  const fire = release === "fire";
  const round = await priceTabRound(
    tx,
    cfg,
    seated.tabId,
    lines.map((line) => ({ ...line, hold: !fire, release: fire })),
    "checked",
  );
  const groupId = await startGroup(
    tx,
    seated.partyId,
    release,
    operatorId,
    release === "fire" ? "new_order" : "next_course",
  );
  const inserted = await insertTabRound(
    tx,
    cfg,
    round,
    round.rows.map((row) => ({ ...row, groupId, creditedTo: operatorId })),
  );
  await fireLines(
    tx,
    cfg,
    seated.tabId,
    inserted.map((row) => ({ ...row, hold: !fire, release: fire })),
  );
  if (!fire) await printHoldTickets(tx, cfg, [groupId]);
  await bumpRevision(tx, [seated.tabId]);
  await recordGroupEvent(tx, {
    partyId: seated.partyId,
    groupId,
    kind: "group.submitted",
    actorId: operatorId,
    detail: { workingOrderId: seated.tabId, release },
  });
  return groupId;
}

/** A bill's rows in line order, as the cases read them: prices and totals as decimal strings. */
export async function rowsOf(venue: Pick<AdjustmentVenue, "db">, billId: string) {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({
        id: workingOrderLines.id,
        lineNo: workingOrderLines.lineNo,
        name: workingOrderLines.name,
        parentLineId: workingOrderLines.parentLineId,
        quantity: workingOrderLines.quantity,
        unitPriceGross: workingOrderLines.unitPriceGross,
        listUnitPriceGross: workingOrderLines.listUnitPriceGross,
        lineTotal: workingOrderLines.lineTotal,
        groupId: workingOrderLines.groupId,
        creditedTo: workingOrderLines.creditedTo,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.map((row) => ({
    ...row,
    quantity: (row.quantity / 1000).toFixed(3),
    unitPriceGross: (row.unitPriceGross / 100).toFixed(2),
    listUnitPriceGross:
      row.listUnitPriceGross === null ? null : (row.listUnitPriceGross / 100).toFixed(2),
    lineTotal: (row.lineTotal / 100).toFixed(2),
  }));
}

/** Line `lineNo`'s id on the bill. */
export async function lineIdOf(
  venue: Pick<AdjustmentVenue, "db">,
  billId: string,
  lineNo: number,
): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
      ),
  );
  if (row === undefined) throw new Error(`no line ${lineNo} on bill ${billId}`);
  return row.id;
}

/**
 * What a request names for line `lineNo` as today's writer would have numbered the bill: on
 * grouped lines, that line; on portions, each cohort's dishes as one line, then its extras one line
 * per extra product in order of first appearance, answered as the portions standing for it. A
 * cohort's portions an action set apart (another price, group or served state) stand for the line
 * today's split appends after the bill's other lines; dishes that left the bill leave today's
 * numbers as they were. Covers one split action at a time, and refuses a bill a whole row of
 * several dishes left, whose extras it cannot count.
 */
export async function todayLine(
  venue: Pick<AdjustmentVenue, "db">,
  billId: string,
  lineNo: number,
): Promise<{ lineId: string; lineIds?: string[] }> {
  const { rows, left } = await inTx(venue, async (tx) => ({
    rows: await tx
      .select({
        id: workingOrderLines.id,
        lineNo: workingOrderLines.lineNo,
        parentLineId: workingOrderLines.parentLineId,
        productId: workingOrderLines.productId,
        unitPriceGross: workingOrderLines.unitPriceGross,
        listUnitPriceGross: workingOrderLines.listUnitPriceGross,
        groupId: workingOrderLines.groupId,
        servedAt: workingOrderLines.servedAt,
        cohortId: workingOrderLines.cohortId,
        ordinal: workingOrderLines.cohortOrdinal,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
    left: await tx
      .select({
        id: orderEvents.lineId,
        detail: orderEvents.detail,
      })
      .from(orderEvents)
      .where(and(eq(orderEvents.fromOrderId, billId), sql`${orderEvents.kind} like 'dish.%'`)),
  }));
  const byId = new Map(rows.map((row) => [row.id, row]));
  // Every dish of each cohort that was on this bill, still here or since gone: its ordinal.
  const placed = new Map<string, Map<string, number>>();
  for (const { id, cohortId, ordinal } of [
    ...rows,
    ...left.map(({ id, detail: { cohortId, ordinal } }) => ({ id, cohortId, ordinal })),
  ]) {
    if (id === null || typeof cohortId !== "string" || typeof ordinal !== "number") continue;
    const dishes = placed.get(cohortId) ?? new Map<string, number>();
    dishes.set(id, ordinal);
    placed.set(cohortId, dishes);
  }
  const present = new Set(rows.map((row) => row.cohortId));
  for (const [cohort, dishes] of placed) {
    if (!present.has(cohort) && dishes.size > 1)
      throw new Error(`todayLine: a row of several dishes left bill ${billId}`);
  }
  const productsOf = new Map<string, string[]>();
  for (const row of rows) {
    const cohort = row.parentLineId === null ? null : byId.get(row.parentLineId)!.cohortId;
    if (cohort === null) continue;
    const products = productsOf.get(cohort) ?? [];
    if (!products.includes(row.productId!)) products.push(row.productId!);
    productsOf.set(cohort, products);
  }
  // The grouped line each dish row folds into: its cohort and the facts a split sets apart.
  const setOf = (dish: (typeof rows)[number]) =>
    JSON.stringify([
      dish.cohortId,
      dish.unitPriceGross,
      dish.listUnitPriceGross,
      dish.groupId,
      dish.servedAt !== null,
    ]);
  const firstSet = new Map<string, string>();
  const opened = new Map<string, Map<string | null, string[]>>();
  const inPlace = new Map<number, string[]>();
  const appended: string[][] = [];
  // Rows a cohort placed beyond one grouped line per dish and per extra product.
  let folded = 0;
  for (const row of rows) {
    const dish = byId.get(row.parentLineId ?? row.id)!;
    if (dish.cohortId === null) {
      inPlace.set(row.lineNo - folded, [row.id]);
      continue;
    }
    const products = productsOf.get(dish.cohortId) ?? [];
    const width = 1 + products.length;
    const set = setOf(dish);
    if (!firstSet.has(dish.cohortId)) {
      firstSet.set(dish.cohortId, set);
      const ordinals = [...placed.get(dish.cohortId)!.values()].sort((a, b) => a - b);
      const start = dish.lineNo - ordinals.indexOf(dish.ordinal!) * width - folded;
      const lines = new Map<string | null, string[]>([[null, []]]);
      products.forEach((product) => lines.set(product, []));
      [...lines.values()].forEach((ids, i) => inPlace.set(start + i, ids));
      opened.set(set, lines);
      folded += (ordinals.length - 1) * width;
    }
    const lines = opened.get(set) ?? new Map<string | null, string[]>();
    opened.set(set, lines);
    const key = row.parentLineId === null ? null : row.productId;
    const line = lines.get(key);
    if (line !== undefined) line.push(row.id);
    else {
      lines.set(key, [row.id]);
      appended.push(lines.get(key)!);
    }
  }
  const last = Math.max(0, ...inPlace.keys());
  const ids = inPlace.get(lineNo) ?? appended[lineNo - last - 1];
  if (ids === undefined || ids.length === 0) throw new Error(`no line ${lineNo} on bill ${billId}`);
  return ids.length === 1 ? { lineId: ids[0]! } : { lineId: ids[0]!, lineIds: ids };
}

/** The stored line numbers of the lines {@link todayLine} answers, in line order. */
export async function todayLineNos(
  venue: Pick<AdjustmentVenue, "db">,
  billId: string,
  lineNo: number,
): Promise<number[]> {
  const today = await todayLine(venue, billId, lineNo);
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(inArray(workingOrderLines.id, today.lineIds ?? [today.lineId]))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.map((row) => row.lineNo);
}

/** The ticket item of line `lineNo`. */
export async function ticketOf(venue: Pick<AdjustmentVenue, "db">, billId: string, lineNo: number) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ id: ticketItems.id, stationId: ticketItems.stationId, state: ticketItems.state })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
      ),
  );
  if (row === undefined) throw new Error(`no ticket item for line ${lineNo}`);
  return row;
}
