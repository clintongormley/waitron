import { collectionCancellation } from "./partial-corrective.js";
import { seedCashWithTip } from "./testing/bill-payment-fixture.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  adjustments,
  createAdjustmentReason,
  listAdjustmentReasons,
  updateAdjustmentReason,
} from "@waitron/adjustments";
import {
  collectionSchedule,
  deviceProfiles,
  devices,
  floorZones,
  incidents,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  parties,
  refunds,
  readLiveSeriesIdTx,
  saleLines,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import {
  acceptedByAeat,
  refusedByAeat,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import {
  createCategory,
  createExtraList,
  createProduct,
  writeProductModifiers,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { authorityForRoles, loginWithPin, type PersonAuthority } from "@waitron/identity";
import type { ProfileAction } from "@waitron/layouts";
import { readBillBalance } from "./bill-balance.js";
import { leaveOwing } from "./day-close-finish.js";
import { closeOfDayConfig } from "./close-of-day.js";
import { raiseExcessRefunds } from "./bill-refund-alerts.js";
import { capturesFor } from "./tender-refunds.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { listOpenIncidents, recordReplacement } from "@waitron/core";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { applyAdjustment } from "./adjustments-apply.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { refundProvidersOf, type RefundProviderFor } from "./bill-refunds.js";
import { readBillEditState } from "./bill-editing.js";
import {
  deviceBindingColumns,
  deviceProfileJoin,
  toDeviceBinding,
  type DeviceBinding,
} from "./device-session.js";
import { planGiveBack, type GiveBackPlan, type GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackOutcome } from "./give-back-press.js";
import { readGiveBack, type GiveBackView } from "./give-back-read.js";
import { cancelItem, type CancelItemCommand } from "./line-cancel.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { REASONS, takeawayRates } from "./testing/adjustment-venue.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { guestBillBalance } from "./guest-table.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import {
  inTx,
  provisionBillVenue,
  send,
  refundAsManager,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { takeOver } from "./testing/taken-over.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
  onOpenChainOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { letTheTillPrintReceipts, refuseSalePrints } from "./testing/receipt-printing-till.js";
import { markDelivered, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { confineTo, personHolding } from "./testing/session-holding.js";
import { TradingAdmission } from "./trading-admission.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

/** Armed, the next corrective `recordCorrection` files is refused, as AEAT's seat refusing it. */
const filingFault = vi.hoisted(() => ({ armed: false }));
vi.mock("@waitron/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/core")>();
  return {
    ...real,
    recordCorrection: (...args: Parameters<typeof real.recordCorrection>) => {
      if (filingFault.armed) {
        filingFault.armed = false;
        return Promise.reject(new Error("filing refused"));
      }
      return real.recordCorrection(...args);
    },
  };
});

/** The credentials `withPinCheckAhead` was handed, in order. */
const pinChecks = vi.hoisted(() => ({ credentials: [] as unknown[] }));
vi.mock("./pin-check-ahead.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./pin-check-ahead.js")>();
  return {
    ...real,
    withPinCheckAhead: (...args: Parameters<typeof real.withPinCheckAhead>) => {
      pinChecks.credentials.push(args[1]);
      return real.withPinCheckAhead(...args);
    },
  };
});

/** The corrections `fileCorrectionAutomatically` was asked to file; with `refuse`, it throws; with
 * `chainBroken`, the real one runs while the seat's chain check reports an issue, as
 * `invoice-correction-alerts.test.ts`'s `standIn` makes it; `beforePerson` runs once, before the
 * next filing a person's request asks for. */
const automaticFiling = vi.hoisted(() => ({
  refuse: false,
  chainBroken: false,
  asked: [] as string[],
  beforePerson: null as (() => Promise<void>) | null,
}));
vi.mock("./invoice-correction-alerts.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-correction-alerts.js")>();
  return {
    ...real,
    fileCorrectionAutomatically: async (
      ...args: Parameters<typeof real.fileCorrectionAutomatically>
    ) => {
      automaticFiling.asked.push(args[1]);
      const before = automaticFiling.beforePerson;
      if (args[2] && before !== null) {
        automaticFiling.beforePerson = null;
        await before();
      }
      if (automaticFiling.refuse) return Promise.reject(new Error("automatic filing refused"));
      if (!automaticFiling.chainBroken) return real.fileCorrectionAutomatically(...args);
      const backend = args[0].backend;
      const check = backend.checkIntegrity;
      backend.checkIntegrity = () =>
        Promise.resolve({
          ok: false,
          checked: 1,
          issues: [{ code: "predecessor-hash-mismatch", params: {} }],
        } as Awaited<ReturnType<typeof check>>);
      return real.fileCorrectionAutomatically(...args).finally(() => {
        backend.checkIntegrity = check;
      });
    },
  };
});

/** Run once, after the next reader press is planned and before its first part. */
const beforeReader = vi.hoisted(() => ({ run: undefined as (() => Promise<void>) | undefined }));
vi.mock("./give-back-reader.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./give-back-reader.js")>();
  return {
    ...real,
    giveBackOnReader: async (...args: Parameters<typeof real.giveBackOnReader>) => {
      const run = beforeReader.run;
      beforeReader.run = undefined;
      await run?.();
      return real.giveBackOnReader(...args);
    },
  };
});

/** Armed, the next `closeInvoiceCorrection` is refused, as a stepdown refusing the write. */
const discardFault = vi.hoisted(() => ({ armed: false }));
vi.mock("./invoice-corrections.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-corrections.js")>();
  return {
    ...real,
    closeInvoiceCorrection: (...args: Parameters<typeof real.closeInvoiceCorrection>) => {
      if (discardFault.armed) {
        discardFault.armed = false;
        return Promise.reject(
          new AppError("venue.time_zone_not_ready", { reason: "stepping down" } as never),
        );
      }
      return real.closeInvoiceCorrection(...args);
    },
  };
});

// Each product's staff, customer-facing and kitchen names differ (docs/developers/products.md).
const DISHES = [
  { name: "Paella", customer: "Seafood paella", kitchen: "PAELLA", price: "18.50" },
  { name: "Fritters", customer: "Ham fritters", kitchen: "FRIT", price: "4.00" },
  { name: "Cheesecake", customer: "Baked cheesecake", kitchen: "CAKE", price: "6.50" },
  { name: "Bread", customer: "Country bread", kitchen: "LOAF", price: "2.00" },
  { name: "Water", customer: "Still water", kitchen: "WATER", price: "3.00" },
  { name: "Burger", customer: "Beef burger", kitchen: "BURGER", price: "14.50" },
] as const;
type Dish = (typeof DISHES)[number]["name"];
const customerOf = (name: Dish) => DISHES.find((dish) => dish.name === name)!.customer;

let venue: BillVenue;
let offers: ZoneOffers;
let productIds: Map<string, string>;
let voidReasonId: string;
let compReasonId: string;
/** The reason a correction is opened with. */
let correctionReasonId: string;
/** The first till's device, whose profile takes cash, hand-keyed and reader cards. */
let till: DeviceBinding;
/** The extras list offered with the Paella, holding the Aioli at €3.00. */
let sauces: string;
let aioliId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      correctionReasonId = (await listAdjustmentReasons(tx))[0]!.id;
      const category = await createCategory(tx, { name: "Give back dishes" });
      productIds = new Map();
      for (const dish of DISHES) {
        const product = await createProduct(tx, {
          categoryId: category.id,
          name: dish.name,
          customerName: { es: dish.customer },
          kitchenName: dish.kitchen,
          pricingUnit: "each",
          unitPrice: dish.price,
        });
        productIds.set(dish.name, product.id);
      }
      aioliId = (
        await createProduct(tx, {
          categoryId: category.id,
          name: "Aioli",
          customerName: { es: "Garlic mayonnaise" },
          kitchenName: "AIOLI",
          pricingUnit: "each",
          unitPrice: "3.00",
        })
      ).id;
      sauces = (
        await createExtraList(
          tx,
          {
            name: "Sauces",
            customerName: null,
            kitchenName: null,
            minPicks: 0,
            maxPicks: 1,
            active: true,
            items: [{ productId: aioliId, maxQuantity: 1, preselected: false, price: "3.00" }],
          },
          "es-ES",
        )
      ).id;
      await writeProductModifiers(tx, productIds.get("Paella")!, [{ kind: "extras", id: sauces }]);
      offers = await offerProducts(tx, { zone: "tables" });
      voidReasonId = (await createAdjustmentReason(tx, REASONS.houseVoid)).id;
      compReasonId = (await createAdjustmentReason(tx, REASONS.house)).id;
      const [row] = await tx
        .select(deviceBindingColumns)
        .from(devices)
        .innerJoin(deviceProfiles, deviceProfileJoin)
        .where(eq(devices.id, venue.deviceId));
      till = toDeviceBinding(venue.deviceId, row!);
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      adminCookie = `${SESSION_COOKIE}=${session.token}; ${deviceProofOf(venue.cookie)}`;
    });
  },
});

interface Tab {
  partyId: string;
  billId: string;
  /** Each top-level line's id, by its dish. */
  line: (name: Dish) => string;
}

async function tab(
  lines: readonly (Dish | [Dish, string])[],
  { withAioli = false, dining }: { withAioli?: boolean; dining?: "takeaway" } = {},
): Promise<Tab> {
  const { partyId, tabId } = await inTx(venue, async (tx) => {
    const table = await createTable(tx, {
      label: `G-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const orderLines = lines.map((line) => {
      const [name, quantity] = typeof line === "string" ? [line, "1"] : line;
      return { menuItemId: offers.offerFor(productIds.get(name)!), quantity };
    });
    if (!withAioli && dining === undefined)
      return openPartyTab(tx, venue.cfg, { tableId: table.id, lines: orderLines });
    const opened = await openPartyTab(tx, venue.cfg, { tableId: table.id });
    if (dining !== undefined)
      await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, opened.tabId));
    await placeGroups(tx, venue.cfg, opened.partyId, {
      groups: [
        {
          lines: orderLines.map((line) => ({
            ...line,
            ...(withAioli && line.menuItemId === offers.offerFor(productIds.get("Paella")!)
              ? { extras: [{ listId: sauces, picks: [{ productId: aioliId, quantity: 1 }] }] }
              : {}),
          })),
          release: "hold",
        },
      ],
      operatorId: venue.operatorId,
      billId: opened.tabId,
    });
    return opened;
  });
  const rows = await venue.db
    .select({
      id: workingOrderLines.id,
      productId: workingOrderLines.productId,
      parent: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, tabId))
    .orderBy(asc(workingOrderLines.lineNo));
  return {
    partyId,
    billId: tabId,
    line: (name) =>
      rows.find((row) => row.parent === null && row.productId === productIds.get(name))!.id,
  };
}

/** A card's `tip`, when given, is its own extra in place of the first card part's `tip`; a cash part carries none. */
type Part = { cash: string } | (({ card: string } | { reader: string }) & { tip?: string });

/** Pays the bill in `parts`, the first card part carrying `tip`; answers the sale. */
async function pay(b: Tab, parts: readonly Part[], tip = "0.00") {
  const firstCard = parts.findIndex((part) => !("cash" in part));
  if (tip !== "0.00" && firstCard === -1) throw new Error("Only a card part can carry a tip");
  for (const [index, part] of parts.entries()) {
    const partTip = "cash" in part ? "0.00" : (part.tip ?? (index === firstCard ? tip : "0.00"));
    const amount = "cash" in part ? part.cash : "card" in part ? part.card : part.reader;
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${b.billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        ...("cash" in part
          ? { method: "cash", tendered: amount }
          : { method: "card", entry: "card" in part ? "manual" : "reader" }),
        applied: amount,
        tip: partTip,
        ...(partTip === "0.00" ? {} : { addedTip: partTip }),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, b.billId)),
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  }
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, b.billId));
  return brandSaleId(sale!.id);
}

async function cancel(b: Tab, name: Dish, quantity: string) {
  const lineId = b.line(name);
  await inTx(venue, async (tx) => {
    const [party] = await tx.select().from(parties).where(eq(parties.id, b.partyId));
    const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, b.billId));
    const ask: Omit<CancelItemCommand, "admission"> = {
      quantity,
      expectedEdit: await readBillEditState(tx, b.billId),
      outcome: "keep_charge",
      reasonId: voidReasonId,
      expectedPartyRevision: party!.revision,
      expectedBillRevision: order!.revision,
      expectedContext: await readCancellationContext(tx, b.partyId, lineId),
      submissionId: randomUUID(),
    };
    return cancelItem(
      tx,
      venue.cfg,
      b.partyId,
      lineId,
      { ...ask, admission: testTradingAdmission() },
      venue.adminId,
    );
  });
  const rows = await venue.db.select().from(adjustments).where(eq(adjustments.lineId, lineId));
  return rows.filter((row) => row.action === "cancel").at(-1)!.id;
}

/** Gives the dish free before the bill is paid. */
async function comp(b: Tab, name: Dish) {
  await inTx(venue, async (tx) => {
    const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, b.billId));
    await applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: b.billId,
        expectedEdit: await readBillEditState(tx, b.billId),
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        lineId: b.line(name),
        action: "comp",
        reasonId: compReasonId,
        note: null,
        operatorId: venue.operatorId,
      },
      "es-ES",
    );
  });
}

const supervisor = () => ({ personId: venue.adminId, pin: "1234" });

async function tenderOf(saleId: string, method: "cash" | "card", index = 0) {
  return (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).filter(
    (row) => row.method === method,
  )[index]!.tenderId;
}

async function plainRefund(
  saleId: string,
  tenderId: string,
  amounts: { applied?: string; tip?: string },
) {
  return send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/refunds`, {
    submissionId: randomUUID(),
    tenderId,
    appliedAmount: amounts.applied ?? "0.00",
    tipAmount: amounts.tip ?? "0.00",
    reason: "Dish never served",
    override: supervisor(),
  });
}

interface ReadOptions {
  device?: DeviceBinding | null;
  backend?: BillVenue["backend"];
  admission?: TradingAdmission;
  refundProviderFor?: RefundProviderFor;
}

const depsOf = (options: ReadOptions) => ({
  backend: options.backend ?? venue.backend,
  admission: options.admission ?? testTradingAdmission(),
  refundProviderFor:
    "refundProviderFor" in options
      ? options.refundProviderFor
      : refundProvidersOf({ pool: venue.pool }),
});

function guestBill({ billId }: Tab) {
  return inTx(venue, (tx) =>
    guestBillBalance(tx, { billId, number: 1, name: null }, new Date(), venue.zoneId),
  );
}

function read(saleId: string, options: ReadOptions = {}): Promise<GiveBackView> {
  return inTx(venue, (tx) =>
    readGiveBack(
      tx,
      depsOf(options),
      venue.cfg,
      venue.clock.now(),
      brandSaleId(saleId),
      options.device === undefined ? till : options.device,
    ),
  );
}

/** Every right, as the administrator holds them. */
const everyRight = () =>
  authorityForRoles(venue.adminId, [{ id: "admin", builtInKey: "admin", permissions: [] }]);
const holding = (...permissions: string[]) =>
  authorityForRoles(venue.operatorId, [{ id: "custom", builtInKey: null, permissions }]);

/** Rows a give-back could write: refunds, corrections and sales. */
async function rowCount(): Promise<number> {
  return inTx(venue, async (tx) => {
    const refundRows = await tx.select({ id: refunds.id }).from(refunds);
    const correctionRows = await tx.select({ id: invoiceCorrections.id }).from(invoiceCorrections);
    const saleRows = await tx.select({ id: sales.id }).from(sales);
    return refundRows.length + correctionRows.length + saleRows.length;
  });
}

type Previewed =
  | { plan: GiveBackPlan; written: number }
  | { refusal: { code: string; params: unknown }; written: number };

function recordsNeedChecking() {
  const unsound = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
    ok: false,
    checked: 1,
    issues: [{ code: "predecessor-hash-mismatch", params: {} }],
  } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
  onTestFinished(() => unsound.mockRestore());
  return unsound;
}

/** `planGiveBack`'s answer or refusal for `request`, and how many rows it wrote. */
async function preview(
  saleId: string,
  request: GiveBackRequest,
  options: ReadOptions & { authority?: PersonAuthority; at?: number } = {},
): Promise<Previewed> {
  const before = await rowCount();
  const answer = await inTx(venue, (tx) =>
    planGiveBack(
      tx,
      depsOf(options),
      venue.cfg,
      options.at === undefined ? venue.clock.now() : clockAt(options.at).now(),
      brandSaleId(saleId),
      {
        device: options.device === undefined ? till : options.device,
        authority: options.authority ?? everyRight(),
      },
      request,
    ),
  ).then(
    (plan) => ({ plan }),
    (error: unknown) => {
      if (!(error instanceof AppError)) throw error;
      return { refusal: { code: error.code, params: { ...error.params } } };
    },
  );
  return { ...answer, written: (await rowCount()) - before };
}

const planned = (
  parts: GiveBackPlan["parts"],
  more: Partial<Omit<GiveBackPlan, "parts">> = {},
) => ({
  plan: { parts, leftUnderWay: "0.00", needs: [], manual: false, ...more },
  written: 0,
});
const refused = (code: string, params: unknown) => ({ refusal: { code, params }, written: 0 });
const invalidField = (field: string) => refused("management.request_invalid", { field });

const lineOf = (view: GiveBackView, name: Dish) =>
  view.lines.find((line) => Object.values(line.descriptions).includes(customerOf(name)))!;

/** Answers every admission check as `reason` for the rest of the test. */
function admittingNot(reason: string) {
  const spy = vi
    .spyOn(venue.backend, "correctionAdmissionFor")
    .mockResolvedValue({ eligible: false, reason } as never);
  onTestFinished(() => spy.mockRestore());
}

const FIVE: Dish[] = ["Paella", "Fritters", "Cheesecake", "Bread", "Water"];

describe("readGiveBack: the lines", () => {
  it("offers exact filed shares in last-portion-first order, with the remainder cent last", async () => {
    await takeawayRates(venue, { Water: "21.00" });
    const b = await tab([["Fritters", "3"], "Bread", "Water"], { dining: "takeaway" });
    await comp(b, "Water");
    const saleId = await pay(b, [{ cash: "14.00" }]);
    const view = await read(saleId);
    expect(lineOf(view, "Fritters")).toMatchObject({
      quantity: "3.000",
      gross: "9.88",
      left: "9.88",
      portionAmounts: ["3.29", "3.29", "3.30"],
    });
    expect(lineOf(view, "Water").portionAmounts).toBeUndefined();
    await gaveCash(saleId, ask("goodwill", "4.00"));
    const water = lineOf(await read(saleId), "Water");
    expect(water.givenFree).toBe(true);
    expect(water).not.toHaveProperty("credited");
  });

  it("gives a weighed dish's unit and code, and neither for one sold in Each", async () => {
    const b = await tab(["Paella", "Bread"]);
    await inTx(venue, async (tx) => {
      const set = (name: Dish, unit: Partial<typeof workingOrderLines.$inferInsert>) =>
        tx
          .update(workingOrderLines)
          .set(unit)
          .where(eq(workingOrderLines.id, b.line(name)));
      await set("Paella", {
        unitName: { es: "kg" },
        hardwareUnit: "kg",
        soldInEach: false,
        countAsPortions: false,
      });
      await set("Bread", { unitName: { es: "ud" }, soldInEach: true });
    });
    const view = await read(await pay(b, [{ cash: "20.50" }]));
    expect(lineOf(view, "Paella")).toMatchObject({ unitName: { es: "kg" }, hardwareUnit: "kg" });
    expect(lineOf(view, "Bread")).not.toHaveProperty("unitName");
    expect(lineOf(view, "Bread")).not.toHaveProperty("hardwareUnit");
  });

  it("keeps the grouped count and limits a previous money-only refund to the balance", async () => {
    const b = await tab([
      ["Fritters", "3"],
      ["Bread", "2"],
    ]);
    const saleId = await pay(b, [{ cash: "16.00" }]);
    const dish = lineOf(await read(saleId), "Fritters");
    expect(dish.portionAmounts).toEqual(["4.00", "4.00", "4.00"]);
    await gaveCash(saleId, ask("dishes", "4.00", { lineIds: [dish.id] }));
    const view = await read(saleId);
    expect(lineOf(view, "Fritters")).toMatchObject({
      available: true,
      left: "8.00",
      credited: "4.00",
    });
    expect(lineOf(view, "Fritters").portionAmounts).toEqual(["4.00", "4.00", "4.00"]);
    expect(lineOf(view, "Bread").portionAmounts).toEqual(["2.00", "2.00"]);
    expect(lineOf(view, "Bread")).not.toHaveProperty("credited");

    await gaveCash(saleId, ask("dishes", "8.00", { lineIds: [dish.id] }));
    expect(lineOf(await read(saleId), "Fritters")).toMatchObject({
      available: false,
      left: "0.00",
      credited: "12.00",
    });
  });

  it("keeps the charged paella available at its receipt price", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const view = await read(saleId);
    expect(lineOf(view, "Paella")).not.toHaveProperty("cancelIds");
    expect(lineOf(view, "Paella")).toMatchObject({
      quantity: "1.000",
      gross: "18.50",
      left: "18.50",
      givenFree: false,
    });
    for (const line of view.lines) {
      expect(line).not.toHaveProperty("cancelled");
      expect(line).not.toHaveProperty("partOf");
    }
    expect(view.lines).toHaveLength(5);
  });

  it("takes each correction off the still-charged dish once", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const lineIds = [lineOf(await read(saleId), "Paella").id];
    await gaveCash(saleId, ask("dishes", "8.50", { lineIds }));
    expect(lineOf(await read(saleId), "Paella")).toMatchObject({ left: "10.00", credited: "8.50" });
    await gaveCash(saleId, ask("dishes", "10.00", { lineIds }));
    expect(lineOf(await read(saleId), "Paella")).toMatchObject({
      left: "0.00",
      credited: "18.50",
      available: false,
    });
  });

  it("blocks a second payout while the €18.50 card correction waits", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }]);
    await cancel(b, "Paella", "1");
    const card = await tenderOf(saleId, "card");
    const request = ask("dishes", "18.50", {
      way: card,
      lineIds: [lineOf(await read(saleId), "Paella").id],
    });
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    expect(await give(saleId, await giveBody(saleId, request))).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "correction", amount: "18.50", state: "pending" }] },
    });
    expect(lineOf(await read(saleId), "Paella").available).toBe(false);
  });

  it("still offers both €4 portions when one fritter stays charged", async () => {
    const b = await tab([["Fritters", "2"], "Bread"]);
    const saleId = await pay(b, [{ cash: "10.00" }]);
    await cancel(b, "Fritters", "1");
    expect(lineOf(await read(saleId), "Fritters").portionAmounts).toEqual(["4.00", "4.00"]);
  });

  it("lets the grouped dish use a count while its priced extra stays an amount", async () => {
    const b = await tab([["Paella", "2"]], { withAioli: true });
    const saleId = await pay(b, [{ cash: "43.00" }]);
    const view = await read(saleId);
    expect(lineOf(view, "Paella").portionAmounts).toEqual(["18.50", "18.50"]);
    expect(aioliOf(view)).toMatchObject({ available: true, left: "6.00" });
    expect(aioliOf(view).portionAmounts).toBeUndefined();
  });

  it("marks a dish given free", async () => {
    const b = await tab(["Paella", "Water"]);
    await comp(b, "Water");
    const saleId = await pay(b, [{ cash: "18.50" }]);
    const view = await read(saleId);
    expect(lineOf(view, "Water").givenFree).toBe(true);
    expect(lineOf(view, "Paella").givenFree).toBe(false);
  });

  it("lists a receipt another box filed with each line's left at its gross and goodwill offered", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    await acceptedByAeat(venue.db, saleId);
    await takeOver(venue);
    const view = await read(saleId);
    expect(lineOf(view, "Paella")).toMatchObject({ gross: "18.50", left: "18.50" });
    expect(lineOf(view, "Cheesecake")).toMatchObject({ gross: "6.50", left: "6.50" });
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
  });

  it("lists a receipt AEAT refused with each line's left at its gross", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const view = await read(saleId);
    expect(lineOf(view, "Paella")).toMatchObject({ gross: "18.50", left: "18.50" });
    expect(lineOf(view, "Cheesecake")).toMatchObject({ gross: "6.50", left: "6.50" });
  });
});

describe("readGiveBack: the ways", () => {
  it("puts every cash payment in one way, each card in its own, with the extra paid on top", async () => {
    const b = await tab(["Paella", "Cheesecake", "Bread"]);
    const saleId = await pay(b, [
      { cash: "10.00" },
      { cash: "7.00" },
      { reader: "10.00", tip: "3.00" },
    ]);
    const view = await read(saleId);
    const card = (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).find(
      (row) => row.method === "card",
    )!;
    expect(view.ways).toEqual([
      {
        way: "cash",
        last4: null,
        manual: false,
        moneyLeft: "17.00",
        extraLeft: "0.00",
        pending: false,
        allowedHere: true,
        reason: null,
      },
      {
        way: card.tenderId,
        last4: card.last4,
        manual: false,
        moneyLeft: "10.00",
        extraLeft: "3.00",
        tipLeft: "3.00",
        pending: false,
        allowedHere: true,
        reason: null,
        cashInstead: { available: true, reason: null },
      },
    ]);
    expect((await plainRefund(saleId, card.tenderId, { tip: "1.00" })).status).toBe(200);
    expect((await read(saleId)).ways[1]).toMatchObject({
      way: card.tenderId,
      extraLeft: "2.00",
      tipLeft: "2.00",
    });
  });

  it("marks a hand-keyed card, and a card this device's profile does not take", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ card: "15.00" }, { reader: "10.00" }]);
    const manual = await tenderOf(saleId, "card", 0);
    const reader = await tenderOf(saleId, "card", 1);
    const here = await read(saleId);
    expect(here.ways.find((way) => way.way === manual)).toMatchObject({
      manual: true,
      allowedHere: true,
    });
    expect(here.ways.find((way) => way.way === reader)).toMatchObject({
      manual: false,
      allowedHere: true,
    });
    const cashOnly = await read(saleId, {
      device: {
        ...till,
        capabilities: till.capabilities.filter((c) => !c.endsWith("card-payment")),
      },
    });
    expect(cashOnly.ways.map((way) => way.allowedHere)).toEqual([false, false]);
  });
});

/** The id of a €5.00 correction opened on `saleId` for the till's person, no money given back. */
function openCorrectionOn(saleId: string) {
  return openedCorrection(
    venue,
    saleId,
    {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: correctionReasonId,
      note: "Cold",
      expectedSplit: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
      override: supervisor(),
    },
    venue.cookie,
  );
}

describe("readGiveBack: what can be used now (O1)", () => {
  it("shows the open correction under way, and every choice unavailable", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    const correctionId = await openCorrectionOn(saleId);
    const view = await read(saleId);
    expect(view.underWay).toMatchObject({ id: correctionId, state: "open", gross: "5.00" });
    const reason = {
      code: "invoice_correction.already_open",
      params: { saleId, correctionId },
    };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason },
    });
  });

  it("offers every choice on an ordinary receipt, and nothing under way", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "2.00");
    const view = await read(saleId);
    expect(view.underWay).toBeNull();
    expect(view.choices).toEqual({
      dishes: { available: true, reason: null },
      goodwill: { available: true, reason: null },
      extra: { available: true, reason: null },
    });
    expect(lineOf(view, "Cheesecake")).toMatchObject({ available: true, reason: null });
  });

  it("on a receipt AEAT refused: every choice is offered, as on an ordinary receipt", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "2.00");
    await cancel(b, "Paella", "1");
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const view = await read(saleId);
    expect(view.choices).toEqual({
      dishes: { available: true, reason: null },
      goodwill: { available: true, reason: null },
      extra: { available: true, reason: null },
    });
    expect(lineOf(view, "Paella")).toMatchObject({
      available: true,
      reason: null,
      left: "18.50",
    });
    expect(lineOf(view, "Cheesecake")).toMatchObject({ available: true, reason: null });
  });

  it("while another payment's refund is pending: goodwill waits, and that way says why", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [
      { reader: "12.50", tip: "1.00" },
      { reader: "12.50", tip: "2.00" },
    ]);
    const card = await tenderOf(saleId, "card");
    const other = await tenderOf(saleId, "card", 1);
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    expect(await plainRefund(saleId, card, { tip: "1.00" })).toMatchObject({
      status: 200,
      json: { state: "pending" },
    });
    const view = await read(saleId);
    expect(view.choices.goodwill).toEqual({
      available: false,
      reason: {
        code: "invoice_correction.refund_pending",
        params: { saleId, refundId: expect.any(String) },
      },
    });
    expect(view.ways.find((way) => way.way === card)).toMatchObject({
      pending: true,
      reason: { code: "tender.refund_in_progress", params: { tenderId: card } },
      cashInstead: {
        available: false,
        reason: { code: "tender.refund_in_progress", params: { tenderId: card } },
      },
    });
    expect(view.ways.find((way) => way.way === other)).toMatchObject({
      pending: false,
      reason: null,
    });
    const before = effects();
    expect(await routePreview(saleId, ask("extra", "0.50", { way: card }))).toEqual({
      status: 409,
      json: { code: "tender.refund_in_progress", params: { tenderId: card } },
    });
    expect(
      await routePreview(saleId, ask("extra", "0.50", { way: card, cashInstead: true })),
    ).toEqual({
      status: 409,
      json: { code: "tender.refund_in_progress", params: { tenderId: card } },
    });
    expect((await routePreview(saleId, ask("extra", "0.50", { way: other }))).json).toMatchObject({
      parts: [{ kind: "extra", amount: "0.50", way: other }],
    });
    expect(effects()).toEqual(before);
  });

  it("while the box's time is unconfirmed, every choice waits", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "2.00");
    const view = await read(saleId, {
      backend: gateSeatOnStartClock(venue.backend, () => true),
    });
    const reason = { code: "clock.unconfirmed", params: {} };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason },
    });
  });

  it("with no extra paid, the extra is unavailable with no reason", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    expect((await read(saleId)).choices.extra).toEqual({ available: false, reason: null });
  });
});

const aioliOf = (view: GiveBackView) =>
  view.lines.find((line) => Object.values(line.descriptions).includes("Garlic mayonnaise"))!;

describe("readGiveBack: a cancelled dish with a priced extra", () => {
  it("keeps the €18.50 dish and €3 extra separate across €20 and €1.50 corrections", async () => {
    const b = await tab(["Paella", "Cheesecake"], { withAioli: true });
    const saleId = await pay(b, [{ cash: "28.00" }]);
    await cancel(b, "Paella", "1");
    const before = await read(saleId);
    const dish = lineOf(before, "Paella");
    const extra = aioliOf(before);
    expect(dish).toMatchObject({ gross: "18.50", left: "18.50", available: true });
    expect(extra).toMatchObject({ gross: "3.00", left: "3.00", available: true });
    const lineIds = [dish.id, extra.id];
    expect(await preview(saleId, ask("dishes", "21.50", { lineIds }))).toEqual(
      planned([{ kind: "correction", amount: "21.50", way: "cash", lineIds }]),
    );
    expect(await preview(saleId, ask("dishes", "3.00", { lineIds: [extra.id] }))).toEqual(
      planned([{ kind: "correction", amount: "3.00", way: "cash", lineIds: [extra.id] }]),
    );
    await gaveCash(saleId, ask("dishes", "20.00", { lineIds }));
    const partly = await read(saleId);
    const pair = [lineOf(partly, "Paella"), aioliOf(partly)];
    expect(pair.reduce((sum, line) => sum + decimalToCents(decimal(line.left)), 0)).toBe(150);
    expect(pair.reduce((sum, line) => sum + decimalToCents(decimal(line.credited!)), 0)).toBe(2000);
    await gaveCash(saleId, ask("dishes", "1.50", { lineIds }));
    const all = await read(saleId);
    expect(lineOf(all, "Paella")).toMatchObject({
      left: "0.00",
      available: false,
      credited: "18.50",
    });
    expect(aioliOf(all)).toMatchObject({ left: "0.00", available: false, credited: "3.00" });
    expect(lineOf(all, "Cheesecake")).toMatchObject({ left: "6.50", available: true });
  });

  it("the guest sees the cancelled portion with its extra at zero and the other at full price", async () => {
    const b = await tab([["Paella", "2"], "Cheesecake"], { withAioli: true });
    await pay(b, [{ cash: "49.50" }]);
    const answer = await cancelItemHttp(venue.db, venue.app, adminCookie, b.billId, 1, "1", {
      reasonId: voidReasonId,
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await guestBill(b)).toMatchObject({
      courses: [{ dishes: [{ quantity: 1, price: "21.50" }, { price: "6.50" }] }],
      cancelledDishes: [{ quantity: 1, price: "0.00" }],
    });
  });

  it("corrects one still-charged portion with its extra, then discounts the other", async () => {
    const b = await tab([["Paella", "2"], "Cheesecake"], { withAioli: true });
    const saleId = await pay(b, [{ cash: "49.50" }]);
    await cancel(b, "Paella", "1");
    const view = await read(saleId);
    const paella = lineOf(view, "Paella").id;
    const lineIds = [paella, aioliOf(view).id];
    expect(lineOf(view, "Paella").portionAmounts).toEqual(["18.50", "18.50"]);
    expect(aioliOf(view).left).toBe("6.00");
    expect(
      await preview(saleId, ask("dishes", "31.50", { lineIds, portionCounts: { [paella]: 1 } })),
    ).toEqual(invalidField("amount"));
    const body = await giveBody(saleId, ask("dishes", "21.50", { lineIds }));
    expect(body.expected).toEqual([{ kind: "correction", amount: "21.50", way: "cash", lineIds }]);
    const given = await give(saleId, body);
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      parts: [{ kind: "correction", amount: "21.50", state: "completed" }],
    });
    expect(await preview(saleId, ask("dishes", "10.00", { lineIds }))).toEqual(
      planned([{ kind: "correction", amount: "10.00", way: "cash", lineIds }]),
    );
    const discount = await give(
      saleId,
      await giveBody(saleId, ask("dishes", "10.00", { lineIds })),
    );
    expect(discount.status, JSON.stringify(discount.json)).toBe(200);
    expect(discount.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "completed" }],
    });
  });
});

describe("readGiveBack: more waits", () => {
  it("shows a reader card whose company cannot send refunds as waiting (case 8)", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "15.00" }, { card: "10.00" }]);
    const reader = await tenderOf(saleId, "card", 0);
    const manual = await tenderOf(saleId, "card", 1);
    const way = (view: GiveBackView, id: string) => view.ways.find((row) => row.way === id)!;
    const served = await read(saleId);
    expect(way(served, reader).reason).toBeNull();
    const unserved = await read(saleId, { refundProviderFor: async () => undefined });
    expect(way(unserved, reader).reason).toEqual({
      code: "tender.refund_unavailable",
      params: { tenderId: reader },
    });
    expect(way(unserved, manual).reason).toBeNull();
    const noSend = await read(saleId, {
      refundProviderFor: async () =>
        Object.assign(Object.create(venue.card) as typeof venue.card, { sendRefund: undefined }),
    });
    expect(way(noSend, reader).reason).toMatchObject({ code: "tender.refund_unavailable" });
  });

  it("offers no dishes and no goodwill once every payment's money is back", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    admittingNot("not_simplified");
    const cash = await tenderOf(saleId, "cash");
    expect((await plainRefund(saleId, cash, { applied: "25.00" })).status).toBe(200);
    const view = await read(saleId);
    expect(lineOf(view, "Paella")).toMatchObject({ left: "18.50", available: false, reason: null });
    expect(view.choices).toEqual({
      dishes: { available: false, reason: null },
      goodwill: { available: false, reason: null },
      extra: { available: false, reason: null },
    });
  });

  it("while the box cannot trade, every choice waits (case 7)", async () => {
    const b = await tab(["Paella"]);
    const saleId = await pay(b, [{ reader: "18.50" }], "1.00");
    const view = await read(saleId, { admission: new TradingAdmission() });
    const reason = { code: "venue.time_zone_not_ready", params: { reason: "unchecked" } };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason },
    });
  });

  it("while the box is in a fiscal conflict, every choice waits (case 6)", async () => {
    const b = await tab(["Paella"]);
    const saleId = await pay(b, [{ reader: "18.50" }], "1.00");
    const conflict = new AppError("sif.allocation_invalid", {} as never);
    const spy = vi.spyOn(venue.backend, "refuseNewRefund").mockRejectedValue(conflict);
    onTestFinished(() => spy.mockRestore());
    const view = await read(saleId);
    const reason = { code: "sif.allocation_invalid", params: { ...conflict.params } };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason },
    });
  });
});

/** Replaces the receipt as the administrator would once AEAT has refused it. */
function replace(saleId: SaleId): Promise<SaleId> {
  return inTx(venue, async (tx) => {
    await refusedByAeat(tx, saleId);
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const replaced = await recordReplacement(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: saleId,
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return replaced.saleId;
  });
}

describe("readGiveBack: a receipt replaced after AEAT refused it", () => {
  it("opened on the receipt the payments are on, lists the replacement's lines, which Correct invoice corrects", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({
          optionSnapshots: [
            {
              listName: { en: "Toppings" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { en: "No onion" },
              labelCustomerName: null,
              labelKitchenName: null,
            },
          ],
        })
        .where(eq(workingOrderLines.id, b.line("Paella")));
    });
    const saleId = await pay(b, [{ cash: "25.00" }]);
    await cancel(b, "Paella", "1");
    const replacement = await replace(saleId);
    const replacementLines = await venue.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, replacement));
    const view = await read(saleId);
    expect(view.lines.map((line) => line.id).sort()).toEqual(
      replacementLines.map((line) => line.id).sort(),
    );
    expect(lineOf(view, "Paella")).toMatchObject({
      optionLabels: ["No onion"],
      left: "18.50",
      available: true,
    });
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
  });
});

describe("readGiveBack and planGiveBack: a receipt given money back in part, then replaced after AEAT refused it", () => {
  it("offers what is left of the receipt after the earlier refund, and refuses a cent more", async () => {
    const b = await tab([
      ["Paella", "2"],
      ["Cheesecake", "2"],
    ]);
    const saleId = await pay(b, [{ cash: "50.00" }]);
    await gaveCash(saleId, ask("goodwill", "5.00"));
    const replacement = await replace(saleId);

    const view = await read(saleId);
    const left = view.lines.reduce((sum, line) => sum + decimalToCents(decimal(line.left)), 0);
    expect(centsToDecimal(left).toString()).toBe("45.00");
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    expect(await preview(saleId, ask("goodwill", "45.01"))).toEqual(invalidField("amount"));
    expect(await preview(saleId, ask("goodwill", "45.00"))).toEqual(
      planned([{ kind: "correction", amount: "45.00", way: "cash", lineIds: [] }]),
    );
    await gaveCash(saleId, ask("goodwill", "45.00"));
    expect(correctiveRecordsOf(venue.db, saleId).map(({ by, total }) => ({ by, total }))).toEqual([
      { by: "replacement", total: -500 },
      { by: "replacement", total: 5000 },
    ]);
    expect(
      correctiveRecordsOf(venue.db, replacement).map(({ by, total }) => ({ by, total })),
    ).toEqual([{ by: "differences", total: -4500 }]);
  });
});

const ask = (
  purpose: GiveBackRequest["purpose"],
  amount: string,
  more: Partial<GiveBackRequest> = {},
): GiveBackRequest => ({ purpose, amount, extra: "0.00", way: "cash", ...more });

describe("planGiveBack: counted dishes", () => {
  it("files the approved row amounts and replays only the same counts", async () => {
    const saleId = await pay(await tab([["Burger", "3"], "Fritters"]), [{ cash: "47.50" }]);
    const view = await read(saleId);
    const burger = lineOf(view, "Burger").id;
    const snack = lineOf(view, "Fritters").id;
    const body = await giveBody(
      saleId,
      ask("dishes", "15.00", {
        lineIds: [burger, snack],
        portionCounts: { [burger]: 1, [snack]: 1 },
      }),
    );
    const filed = await give(saleId, body);
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    const credited = await venue.db
      .select({ id: saleLines.correctsLineId, gross: saleLines.lineGross })
      .from(saleLines)
      .where(sql`${saleLines.correctsLineId} in (${burger}, ${snack})`);
    expect(credited).toHaveLength(2);
    expect(credited).toEqual(
      expect.arrayContaining([
        { id: burger, gross: -1176 },
        { id: snack, gross: -324 },
      ]),
    );
    expect(lineOf(await read(saleId), "Fritters")).toMatchObject({
      quantity: "1.000",
      left: "0.76",
      credited: "3.24",
      available: true,
    });
    const before = effects();
    expectRepeated(
      await give(saleId, {
        ...body,
        lineIds: [snack, burger],
        portionCounts: { [snack]: 1, [burger]: 1 },
      }),
      filed,
    );
    expectRefusedUnwritten(
      await give(saleId, { ...body, portionCounts: { [burger]: 2, [snack]: 1 } }),
      "submission.id_reused",
      before,
    );
  });

  it("files a short payment in proportion to the approved cents and keeps both billed quantities", async () => {
    const saleId = await pay(await tab([["Burger", "3"], "Fritters"]), [
      { cash: "5.00" },
      { reader: "42.50" },
    ]);
    const view = await read(saleId);
    const burger = lineOf(view, "Burger").id;
    const snack = lineOf(view, "Fritters").id;
    const body = await giveBody(
      saleId,
      ask("dishes", "15.00", {
        lineIds: [burger, snack],
        portionCounts: { [burger]: 1, [snack]: 1 },
      }),
    );
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { underWay } = await read(saleId);
    expect(underWay).toMatchObject({
      moneyBack: "5.00",
      left: "10.00",
      fileNow: { gross: "5.00" },
    });
    const file = underWay!.fileNow!;
    if (!("vatBreakdown" in file)) throw new Error("Expected an available corrective");
    const finished = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${underWay!.id}/file`,
      {
        expectedSplit: file.vatBreakdown,
      },
    );
    expect(finished.json, JSON.stringify(finished.json)).toMatchObject({
      state: "filed",
      moneyBack: "5.00",
    });
    const credited = await venue.db
      .select({ id: saleLines.correctsLineId, gross: saleLines.lineGross })
      .from(saleLines)
      .where(sql`${saleLines.correctsLineId} in (${burger}, ${snack})`);
    expect(credited).toEqual(
      expect.arrayContaining([
        { id: burger, gross: -392 },
        { id: snack, gross: -108 },
      ]),
    );
    const after = await read(saleId);
    expect(after.lines.map(({ id, quantity, credited }) => ({ id, quantity, credited }))).toEqual([
      { id: burger, quantity: "3.000", credited: "3.92" },
      { id: snack, quantity: "1.000", credited: "1.08" },
    ]);
  });

  it("refuses a counted quote after another refund lowers the available balance", async () => {
    const saleId = await pay(await tab([["Burger", "3"]]), [{ cash: "43.50" }]);
    const burger = lineOf(await read(saleId), "Burger").id;
    const old = await giveBody(
      saleId,
      ask("dishes", "43.50", {
        lineIds: [burger],
        portionCounts: { [burger]: 3 },
      }),
    );
    await gaveCash(
      saleId,
      ask("dishes", "10.00", { lineIds: [burger], portionCounts: { [burger]: 1 } }),
    );
    const before = effects();
    expectRefusedUnwritten(await give(saleId, old), "give_back.changed", before);
  });

  it("keeps all three billed burgers and allows the exact balance to be discounted", async () => {
    const saleId = await pay(await tab([["Burger", "3"]]), [{ cash: "43.50" }]);
    const burger = lineOf(await read(saleId), "Burger").id;
    const selected = (count: number) => ({ lineIds: [burger], portionCounts: { [burger]: count } });
    await gaveCash(saleId, ask("dishes", "14.50", selected(1)));
    expect(lineOf(await read(saleId), "Burger")).toMatchObject({
      quantity: "3.000",
      left: "29.00",
      credited: "14.50",
      portionAmounts: ["14.50", "14.50", "14.50"],
    });
    expect(await preview(saleId, ask("dishes", "29.01", selected(3)))).toEqual(
      invalidField("amount"),
    );
    await gaveCash(saleId, ask("dishes", "29.00", selected(3)));
    expect(lineOf(await read(saleId), "Burger")).toMatchObject({
      quantity: "3.000",
      left: "0.00",
      credited: "43.50",
      available: false,
    });
  });

  it("can refund one of three burgers after goodwill takes the price of one", async () => {
    const saleId = await pay(await tab([["Burger", "3"]]), [{ cash: "43.50" }]);
    await gaveCash(saleId, ask("goodwill", "14.50"));
    const burger = lineOf(await read(saleId), "Burger");
    expect(burger).toMatchObject({
      quantity: "3.000",
      left: "29.00",
      credited: "14.50",
      portionAmounts: ["14.50", "14.50", "14.50"],
    });
    await gaveCash(
      saleId,
      ask("dishes", "14.50", {
        lineIds: [burger.id],
        portionCounts: { [burger.id]: 1 },
      }),
    );
    expect(lineOf(await read(saleId), "Burger")).toMatchObject({
      quantity: "3.000",
      left: "14.50",
      credited: "29.00",
    });
    await gaveCash(
      saleId,
      ask("dishes", "14.50", {
        lineIds: [burger.id],
        portionCounts: { [burger.id]: 1 },
      }),
    );
    expect(lineOf(await read(saleId), "Burger")).toMatchObject({
      available: false,
      left: "0.00",
      credited: "43.50",
    });
  });

  it("shares the correction with the counted dish and refuses a zero share", async () => {
    const bill = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(bill, [{ cash: "25.00" }]);
    await cancel(bill, "Paella", "1");
    const view = await read(saleId);
    const cake = lineOf(view, "Cheesecake").id;
    const paella = lineOf(view, "Paella").id;
    const before = effects();
    const picks = { lineIds: [paella, cake], portionCounts: { [cake]: 1 } };
    expect(await preview(saleId, ask("dishes", "18.50", picks))).toEqual(
      planned([
        {
          kind: "correction",
          amount: "18.50",
          way: "cash",
          lineIds: [paella, cake],
          allocation: { [paella]: { count: 0, cents: 1369 }, [cake]: { count: 1, cents: 481 } },
        },
      ]),
    );
    expect(await preview(saleId, ask("dishes", "0.01", picks))).toEqual(invalidField("amount"));
    expect(
      await preview(
        saleId,
        ask("dishes", "1.00", { lineIds: [paella, cake], portionCounts: { [paella]: 2 } }),
      ),
    ).toEqual(invalidField("portionCounts"));
    expect(effects()).toEqual(before);
  });

  it("refuses a reader press when another refund lowers its balance before opening", async () => {
    const bill = await tab([["Burger", "3"]]);
    const saleId = await pay(bill, [{ cash: "14.50" }, { reader: "29.00" }]);
    const burger = lineOf(await read(saleId), "Burger").id;
    const old = await giveBody(
      saleId,
      ask("dishes", "31.00", {
        lineIds: [burger],
        portionCounts: { [burger]: 3 },
        way: await tenderOf(saleId, "card"),
      }),
    );
    let afterCash: ReturnType<typeof effects> | undefined;
    beforeReader.run = async () => {
      await gaveCash(
        saleId,
        ask("dishes", "14.50", { lineIds: [burger], portionCounts: { [burger]: 1 } }),
      );
      afterCash = effects();
    };
    onTestFinished(() => {
      beforeReader.run = undefined;
    });
    const calls = cardCallsNow();
    const answer = await give(saleId, old);
    expect(afterCash).toBeDefined();
    expectRefusedUnwritten(answer, "give_back.changed", afterCash!);
    expect(cardCallsSince(calls).refunds).toEqual([]);
  });

  it("shows each dish’s agreed share during a pending card return", async () => {
    const b = await tab([["Burger", "3"], "Fritters"]);
    const saleId = await pay(b, [{ reader: "47.50" }]);
    const view = await read(saleId);
    const lineIds = [lineOf(view, "Burger").id, lineOf(view, "Fritters").id];
    const portionCounts = Object.fromEntries(lineIds.map((id) => [id, 1]));
    const request = ask("dishes", "15.00", {
      lineIds,
      portionCounts,
      way: await tenderOf(saleId, "card"),
    });
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const result = await give(saleId, await giveBody(saleId, request));
    expect(result.json).toMatchObject({ parts: [{ state: "pending" }] });
    const [course] = (await guestBill(b)).courses;
    const prices = course!.dishes.map((dish) => dish.price);
    expect(prices).toEqual(["2.74", "14.50", "14.50", "0.76"]);
  });

  it("quotes a portion alongside another dish at their selected value or a lower amount", async () => {
    const saleId = await pay(await tab([["Burger", "3"], "Fritters"]), [{ cash: "47.50" }]);
    const view = await read(saleId);
    const burger = lineOf(view, "Burger").id;
    const snack = lineOf(view, "Fritters").id;
    const picks = { lineIds: [burger, snack], portionCounts: { [burger]: 1, [snack]: 1 } };
    for (const [amount, burgerCents, snackCents] of [
      ["18.50", 1450, 400],
      ["15.00", 1176, 324],
    ] as const) {
      expect(await preview(saleId, ask("dishes", amount, picks))).toEqual(
        planned([
          {
            kind: "correction",
            amount,
            way: "cash",
            lineIds: [burger, snack],
            allocation: {
              [burger]: { count: 1, cents: burgerCents },
              [snack]: { count: 1, cents: snackCents },
            },
          },
        ]),
      );
    }
    expect(await preview(saleId, ask("dishes", "18.51", picks))).toEqual(invalidField("amount"));
    // One cent cannot give both counted dishes a positive share.
    expect(await preview(saleId, ask("dishes", "0.01", picks))).toEqual(invalidField("amount"));
  });
});

describe("planGiveBack: cancelled and served dishes", () => {
  it("corrects both dishes and names neither when the amount exceeds their combined price", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const view = await read(saleId);
    const ticked = [lineOf(view, "Paella").id, lineOf(view, "Cheesecake").id];
    expect(await preview(saleId, ask("dishes", "24.50", { lineIds: ticked }))).toEqual(
      planned([{ kind: "correction", amount: "24.50", way: "cash", lineIds: ticked }]),
    );
    expect(await preview(saleId, ask("dishes", "30.00", { lineIds: ticked }))).toEqual(
      planned([{ kind: "correction", amount: "30.00", way: "cash", lineIds: [] }]),
    );
  });

  it("corrects part or all of the still-charged paella, then refuses the exhausted line", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const paella = [lineOf(await read(saleId), "Paella").id];
    expect(await preview(saleId, ask("dishes", "18.50", { lineIds: paella }))).toEqual(
      planned([{ kind: "correction", amount: "18.50", way: "cash", lineIds: paella }]),
    );
    expect(await preview(saleId, ask("dishes", "10.00", { lineIds: paella }))).toEqual(
      planned([{ kind: "correction", amount: "10.00", way: "cash", lineIds: paella }]),
    );
    const body = await giveBody(saleId, ask("dishes", "18.50", { lineIds: paella }));
    expect((await give(saleId, body)).status).toBe(200);
    expect(await preview(saleId, ask("dishes", "5.00", { lineIds: paella }))).toEqual(
      invalidField("lineIds"),
    );
  });
});

describe("planGiveBack: goodwill and the extra", () => {
  it("corrects the whole goodwill after a cancellation and returns the tip separately", async () => {
    const plain = await tab(FIVE);
    const plainSale = await pay(plain, [{ cash: "34.00" }]);
    expect(await preview(plainSale, ask("goodwill", "10.00"))).toEqual(
      planned([{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }]),
    );

    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    await cancel(b, "Paella", "1");
    expect(await preview(saleId, ask("goodwill", "25.00", { way: card }))).toEqual(
      planned([{ kind: "correction", amount: "25.00", way: card, lineIds: [] }]),
    );
    expect(await preview(saleId, ask("goodwill", "25.00", { extra: "3.00", way: card }))).toEqual(
      planned([
        { kind: "extra", amount: "3.00", way: card },
        { kind: "correction", amount: "25.00", way: card, lineIds: [] },
      ]),
    );
  });

  it("gives the extra alone back, never more than was paid on top", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    expect(await preview(saleId, ask("extra", "2.00", { way: card }))).toEqual(
      planned([{ kind: "extra", amount: "2.00", way: card }]),
    );
    expect(await preview(saleId, ask("extra", "4.00", { way: card }))).toEqual(
      refused("tender.refund_exceeds_payment", {
        tenderId: card,
        applied: "34.00",
        tip: "3.00",
      }),
    );
  });

  it("gives goodwill back as a plain refund where Correct invoice can never act (not_simplified)", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    admittingNot("not_simplified");
    expect(await preview(saleId, ask("goodwill", "10.00"))).toEqual(
      planned([{ kind: "refund", amount: "10.00", way: "cash" }]),
    );
  });

  it("gives goodwill back as a correction on a receipt another box filed", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await acceptedByAeat(venue.db, saleId);
    await takeOver(venue);
    expect(await preview(saleId, ask("goodwill", "10.00"))).toEqual(
      planned([{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }]),
    );
  });

  it("gives goodwill back as a plain refund while the records need checking", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    recordsNeedChecking();
    expect(await preview(saleId, ask("goodwill", "10.00"))).toEqual(
      planned([{ kind: "refund", amount: "10.00", way: "cash" }]),
    );
  });
});

describe("planGiveBack: waits answer what the read shows", () => {
  it("on a receipt AEAT refused: goodwill, the extra and the still-charged paella go back", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "33.00" }, { reader: "1.00", tip: "2.00" }]);
    const card = await tenderOf(saleId, "card");
    await cancel(b, "Paella", "1");
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const view = await read(saleId);
    expect(await preview(saleId, ask("goodwill", "20.00"))).toEqual(
      planned([{ kind: "correction", amount: "20.00", way: "cash", lineIds: [] }]),
    );
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    expect(await preview(saleId, ask("extra", "2.00", { way: card }))).toEqual(
      planned([{ kind: "extra", amount: "2.00", way: card }]),
    );
    const paella = [lineOf(view, "Paella").id];
    expect(await preview(saleId, ask("dishes", "18.50", { lineIds: paella }))).toEqual(
      planned([{ kind: "correction", amount: "18.50", way: "cash", lineIds: paella }]),
    );
    expect(await preview(saleId, ask("dishes", "19.00", { lineIds: paella }))).toEqual(
      planned([{ kind: "correction", amount: "19.00", way: "cash", lineIds: [] }]),
    );
    const bread = [lineOf(view, "Bread").id];
    expect(await preview(saleId, ask("dishes", "1.00", { lineIds: bread }))).toEqual(
      planned([{ kind: "correction", amount: "1.00", way: "cash", lineIds: bread }]),
    );
  });

  it("on a receipt another box filed that AEAT has not answered: goodwill, the extra, the still-charged paella and a dish go back at once", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "33.00" }, { reader: "1.00", tip: "2.00" }]);
    const card = await tenderOf(saleId, "card");
    await cancel(b, "Paella", "1");
    await takeOver(venue);
    const view = await read(saleId);
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    expect(await preview(saleId, ask("goodwill", "20.00"))).toEqual(
      planned([{ kind: "correction", amount: "20.00", way: "cash", lineIds: [] }]),
    );
    expect(await preview(saleId, ask("extra", "2.00", { way: card }))).toEqual(
      planned([{ kind: "extra", amount: "2.00", way: card }]),
    );
    const paella = [lineOf(view, "Paella").id];
    expect(await preview(saleId, ask("dishes", "18.50", { lineIds: paella }))).toEqual(
      planned([{ kind: "correction", amount: "18.50", way: "cash", lineIds: paella }]),
    );

    const cheesecake = lineOf(view, "Cheesecake").id;
    expect(await preview(saleId, ask("dishes", "6.50", { lineIds: [cheesecake] }))).toEqual(
      planned([{ kind: "correction", amount: "6.50", way: "cash", lineIds: [cheesecake] }]),
    );
  });

  it("goodwill waits while another payment's refund is pending", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "12.50" }, { cash: "12.50" }], "1.00");
    const card = await tenderOf(saleId, "card");
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    expect((await plainRefund(saleId, card, { tip: "1.00" })).status).toBe(200);
    const reason = (await read(saleId)).choices.goodwill.reason!;
    expect(reason.code).toBe("invoice_correction.refund_pending");
    expect(await preview(saleId, ask("goodwill", "5.00"))).toEqual(
      refused(reason.code, reason.params),
    );
  });

  it("every choice waits while a correction is open", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "2.00");
    const card = await tenderOf(saleId, "card");
    await openCorrectionOn(saleId);
    const view = await read(saleId);
    const reason = view.choices.dishes.reason!;
    expect(reason.code).toBe("invoice_correction.already_open");
    const lineIds = [lineOf(view, "Cheesecake").id];
    for (const request of [
      ask("goodwill", "5.00", { way: card }),
      ask("dishes", "5.00", { lineIds, way: card }),
      ask("extra", "1.00", { way: card }),
    ])
      expect(await preview(saleId, request)).toEqual(refused(reason.code, reason.params));
  });

  it("every choice waits while the box's time is unconfirmed", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "2.00");
    const card = await tenderOf(saleId, "card");
    const backend = gateSeatOnStartClock(venue.backend, () => true);
    const reason = (await read(saleId, { backend })).choices.goodwill.reason!;
    expect(reason.code).toBe("clock.unconfirmed");
    expect(await preview(saleId, ask("extra", "1.00", { way: card }), { backend })).toEqual(
      refused(reason.code, reason.params),
    );
  });

  it("dishes, goodwill and the extra wait with the reason of the only way holding money (a card that cannot refund on a device with no cash)", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ reader: "25.00" }], "1.00");
    const card = await tenderOf(saleId, "card");
    const options = {
      refundProviderFor: async () => undefined,
      device: { ...till, capabilities: till.capabilities.filter((c) => c !== "take-cash") },
    };
    const view = await read(saleId, options);
    const reason = { code: "tender.refund_unavailable", params: { tenderId: card } };
    expect(view.choices.dishes).toEqual({ available: false, reason });
    expect(view.choices.goodwill).toEqual({ available: false, reason });
    expect(lineOf(view, "Paella")).toMatchObject({ available: false, reason });
    expect(await preview(saleId, ask("goodwill", "5.00", { way: card }), options)).toEqual(
      refused(reason.code, reason.params),
    );
    expect(view.choices.extra).toEqual({ available: false, reason });
    expect(await preview(saleId, ask("extra", "1.00", { way: card }), options)).toEqual(
      refused(reason.code, reason.params),
    );
  });
});

describe("planGiveBack: more than one payment (D10)", () => {
  it("opens one correction for the whole goodwill, leaving on it what the chosen way cannot hold, and refuses a refund the way cannot hold", async () => {
    const b = await tab(["Paella", "Cheesecake", ["Fritters", "4"], ["Bread", "3"]]);
    const saleId = await pay(b, [{ cash: "30.00" }, { card: "17.00" }]);
    expect(await preview(saleId, ask("goodwill", "45.00"))).toEqual(
      planned([{ kind: "correction", amount: "45.00", way: "cash", lineIds: [] }], {
        leftUnderWay: "15.00",
      }),
    );
    expect(await preview(saleId, ask("goodwill", "47.01"))).toEqual(invalidField("amount"));
    const card = await tenderOf(saleId, "card");
    const paella = [lineOf(await read(saleId), "Paella").id];
    recordsNeedChecking();
    expect(await preview(saleId, ask("dishes", "17.00", { lineIds: paella, way: card }))).toEqual(
      planned([{ kind: "refund", amount: "17.00", way: card }], { manual: true }),
    );
    expect(await preview(saleId, ask("dishes", "18.50", { lineIds: paella, way: card }))).toEqual(
      invalidField("amount"),
    );
  });

  it("by a hand-keyed card holding less than the goodwill, leaves the rest under way and records only the card's money left as given back on the terminal", async () => {
    const b = await tab(["Paella", "Cheesecake", ["Fritters", "4"], ["Bread", "3"]]);
    const saleId = await pay(b, [{ cash: "30.00" }, { card: "17.00" }]);
    const card = await tenderOf(saleId, "card");
    const request = ask("goodwill", "45.00", { way: card });
    expect(await preview(saleId, request)).toEqual(
      planned([{ kind: "correction", amount: "45.00", way: card, lineIds: [] }], {
        leftUnderWay: "28.00",
        manual: true,
      }),
    );
    const body = await giveBody(saleId, request);
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      underWay: { state: "open", gross: "45.00", moneyBack: "17.00", left: "28.00" },
    });
    const legs = await refundRowsOf(saleId);
    expect(legs.map((leg) => [leg.tenderId, leg.manual, leg.appliedAmount, leg.state])).toEqual([
      [card, true, 1700, "completed"],
    ]);
  });
});

describe("readGiveBack and planGiveBack: payments this device's profile does not take", () => {
  it("on a till taking neither cards nor cash, a receipt paid on a separate terminal offers nothing, with the code the preview answers", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ card: "25.00" }], "1.00");
    await cancel(b, "Paella", "1");
    const card = await tenderOf(saleId, "card");
    const device = {
      ...till,
      capabilities: till.capabilities.filter(
        (c) => !c.endsWith("card-payment") && c !== "take-cash",
      ),
    };
    const view = await read(saleId, { device });
    const reason = {
      code: "device.forbidden_action",
      params: { action: "hand-keyed-card-payment" },
    };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason },
    });
    expect(lineOf(view, "Paella")).toMatchObject({ available: false, reason });
    expect(lineOf(view, "Cheesecake")).toMatchObject({ available: false, reason });
    const paella = [lineOf(view, "Paella").id];
    for (const request of [
      ask("goodwill", "5.00", { way: card }),
      ask("dishes", "18.50", { lineIds: paella, way: card }),
      ask("extra", "1.00", { way: card }),
    ])
      expect(await preview(saleId, request, { device })).toEqual(
        refused(reason.code, reason.params),
      );
  });

  it("on a till taking no cash, a cash receipt answers device.cash_not_allowed in the read and the preview", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "25.00" }]);
    const device = {
      ...till,
      capabilities: till.capabilities.filter((c) => c !== "take-cash"),
    };
    const view = await read(saleId, { device });
    const reason = { code: "device.cash_not_allowed", params: {} };
    expect(view.choices).toEqual({
      dishes: { available: false, reason },
      goodwill: { available: false, reason },
      extra: { available: false, reason: null },
    });
    expect(view.ways).toMatchObject([{ way: "cash", allowedHere: false, reason: null }]);
    expect(await preview(saleId, ask("goodwill", "5.00"), { device })).toEqual(
      refused(reason.code, reason.params),
    );
  });

  it("still offers what another payment holds, and refuses only the way this device cannot use", async () => {
    const b = await tab(["Paella", "Cheesecake"]);
    const saleId = await pay(b, [{ cash: "15.00" }, { card: "10.00" }]);
    const card = await tenderOf(saleId, "card");
    const device = {
      ...till,
      capabilities: till.capabilities.filter((c) => !c.endsWith("card-payment")),
    };
    const view = await read(saleId, { device });
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    expect(await preview(saleId, ask("goodwill", "5.00", { way: card }), { device })).toEqual(
      refused("device.forbidden_action", { action: "hand-keyed-card-payment" }),
    );
  });
});

describe("planGiveBack: the rights it needs (D9)", () => {
  it("names the rights missing for a correction and an earlier day's cash refund", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    expect(
      await preview(saleId, ask("goodwill", "10.00"), { authority: holding("sale.refund") }),
    ).toEqual(
      planned([{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }], {
        needs: ["payment.take", "sale.rectify"],
      }),
    );
    recordsNeedChecking();
    const later = { authority: holding("payment.take"), at: Date.now() + 3 * 86_400_000 };
    expect(await preview(saleId, ask("goodwill", "18.50"), later)).toEqual(
      planned([{ kind: "refund", amount: "18.50", way: "cash" }], { needs: ["sale.refund"] }),
    );
  });
});

/** The `waitron_device=…` part of a till's cookie. */
function deviceProofOf(cookie: string): string {
  return cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`))!;
}

/** What a give-back may write, read straight from the tables. */
function effects() {
  return venue.db.all<{
    refunds: number;
    corrections: number;
    sales: number;
    drawerJobs: number;
    drawerOpens: number;
    drawerCents: number;
  }>(sql`
    select (select count(*) from refunds) as refunds,
           (select count(*) from invoice_corrections) as corrections,
           (select count(*) from sales) as sales,
           (select count(*) from print_jobs where kind = 'drawer') as drawerJobs,
           (select count(*) from drawer_opens) as drawerOpens,
           (select coalesce(sum(amount), 0) from drawer_entries) as drawerCents`)[0]!;
}

const routePreview = (saleId: string, request: GiveBackRequest, app = venue.app) =>
  send(app, adminCookie, "POST", `/api/transactions/${saleId}/give-back/preview`, request);

/** The write's body for `request`: fresh ids, and `expected` as the preview answers it now. */
async function giveBody(saleId: string, request: GiveBackRequest) {
  const previewed = await routePreview(saleId, request);
  expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
  return {
    ...request,
    reasonId: correctionReasonId,
    note: "Cold",
    submissionIds: {
      refund: randomUUID(),
      extra: randomUUID(),
      correction: randomUUID(),
      leg: randomUUID(),
    },
    leftUnderWay: (previewed.json as unknown as GiveBackPlan).leftUnderWay,
    expected: (previewed.json as unknown as GiveBackPlan).parts,
    refundsSeen: (await read(saleId)).refundIds,
  };
}

async function plainRefundBody(payment: "reader" | "cash", cashInstead = false) {
  const b = await tab(FIVE);
  const saleId = await pay(b, [payment === "reader" ? { reader: "34.00" } : { cash: "34.00" }]);
  return plainRefundForSale(saleId, payment, cashInstead);
}

async function plainRefundForSale(saleId: string, payment: "reader" | "cash", cashInstead = false) {
  recordsNeedChecking();
  const way = payment === "reader" ? await tenderOf(saleId, "card") : "cash";
  const request = ask("goodwill", "18.50", {
    way,
    ...(cashInstead ? { cashInstead: true as const } : {}),
  });
  const body = await giveBody(saleId, request);
  expect(body.expected).toEqual([{ kind: "refund", way, amount: "18.50" }]);
  return { saleId, request, body };
}

const give = (saleId: string, body: unknown, cookie = adminCookie, app = venue.app) =>
  send(app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body);

/** Presses `request` on `saleId` in cash, which must go through. */
async function gaveCash(saleId: string, request: GiveBackRequest): Promise<void> {
  const answer = await give(saleId, await giveBody(saleId, request));
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** Expects `answer` to be the refusal `code`, with nothing written since `before`. */
function expectRefusedUnwritten(
  answer: Awaited<ReturnType<typeof give>>,
  code: string,
  before: ReturnType<typeof effects>,
) {
  expect((answer.json as { code?: string }).code, JSON.stringify(answer.json)).toBe(code);
  expect(answer.status).toBeGreaterThanOrEqual(400);
  expect(effects()).toEqual(before);
}

describe("POST …/item-payments/preview for a bill with a dish extra", () => {
  it("refuses to price a dish's extra on its own for an items payment", async () => {
    const { billId } = await tab(["Paella", "Cheesecake"], { withAioli: true });
    const [extra] = await venue.db
      .select()
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.productId, aioliId)),
      );
    const billLines = () =>
      venue.db
        .select({ id: workingOrderLines.id, total: workingOrderLines.lineTotal })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(asc(workingOrderLines.lineNo));
    const before = await billLines();

    expect(
      await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/item-payments/preview`,
        {
          method: "card",
          picks: [{ lineId: extra!.id }],
        },
      ),
    ).toEqual({
      status: 400,
      json: {
        code: "tab.transfer_modifier_line",
        params: { tabId: billId, lineNo: extra!.lineNo },
      },
    });
    expect(await billLines()).toEqual(before);
  });
});

describe("POST …/give-back in cash", () => {
  it("files one correction for the still-charged paella and cheesecake, opening the drawer once", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const view = await read(saleId);
    const ticked = [lineOf(view, "Paella").id, lineOf(view, "Cheesecake").id];
    const before = effects();
    const answer = await give(
      saleId,
      await giveBody(saleId, ask("dishes", "24.50", { lineIds: ticked })),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "24.50", state: "completed" }],
      refusal: null,
      underWay: null,
      rest: null,
    });
    const [correctionPart] = (answer.json as { parts: { correctionId: string }[] }).parts;
    const [correction] = await venue.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionPart!.correctionId));
    expect(correction).toMatchObject({ state: "filed", gross: 2450 });
    expect(correction!.correctiveSaleId).not.toBeNull();
    expect(effects()).toEqual({
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 2450,
    });
  });

  it("files goodwill on a receipt AEAT refused (1161) as one R5 naming it", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await refusedByAeat(venue.db, saleId, "1161");

    await gaveCash(saleId, ask("goodwill", "10.00"));

    expect(correctiveRecordsOf(venue.db, saleId)).toEqual([
      { type: "R5", by: "replacement", purpose: "corrective", customer: null, total: -1000 },
    ]);
    const [corrective] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId));
    const original = filedInvoiceOf(venue.db, saleId);
    expect(filedInvoiceOf(venue.db, corrective!.id).corrects).toEqual([
      { issuerTaxId: original.issuerTaxId, number: original.number, issuedOn: original.issuedOn },
    ]);
  });

  it("files goodwill on a receipt another box filed on this box's chain naming the original", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await acceptedByAeat(venue.db, saleId);
    const box = await takeOver(venue);
    const app = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    const previewed = await routePreview(saleId, ask("goodwill", "10.00"), app);
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    const answer = await give(
      saleId,
      {
        ...ask("goodwill", "10.00"),
        reasonId: correctionReasonId,
        note: "Cold",
        submissionIds: {
          refund: randomUUID(),
          extra: randomUUID(),
          correction: randomUUID(),
          leg: randomUUID(),
        },
        expected: (previewed.json as unknown as GiveBackPlan).parts,
        refundsSeen: [],
      },
      adminCookie,
      app,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [part] = (answer.json as { parts: { correctionId?: string }[] }).parts;
    const [correction] = await venue.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, part!.correctionId!));
    expect(correction).toMatchObject({ state: "filed", gross: 1000 });
    expect(onOpenChainOf(venue.db, correction!.correctiveSaleId!, box)).toBe(true);
    const original = filedInvoiceOf(venue.db, saleId);
    const corrective = filedInvoiceOf(venue.db, correction!.correctiveSaleId!);
    expect(corrective.issuedOn).not.toBe(original.issuedOn);
    expect(corrective.corrects).toEqual([
      { issuerTaxId: original.issuerTaxId, number: original.number, issuedOn: original.issuedOn },
    ]);
  });

  it("files goodwill after a cancellation as one correction naming no dish", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    await cancel(b, "Paella", "1");
    const answer = await give(saleId, await giveBody(saleId, ask("goodwill", "25.00")));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "25.00", state: "completed" }],
    });
    const [correctionPart] = (answer.json as { parts: { correctionId: string }[] }).parts;
    const [correction] = await venue.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionPart!.correctionId));
    expect(correction).toMatchObject({ state: "filed", gross: 2500, lineIds: null });
  });

  it("shows a refund of the extra on its own row on the guest bill", async () => {
    const b = await tab(["Paella"], { withAioli: true });
    const saleId = await pay(b, [{ cash: "21.50" }]);
    const lineIds = [aioliOf(await read(saleId)).id];
    const reply = await give(saleId, await giveBody(saleId, ask("dishes", "2.00", { lineIds })));
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const bill = await guestBill(b);
    expect(bill).toMatchObject({
      courses: [
        { dishes: [{ price: "19.50", breakdown: { dish: "18.50", extras: [{ price: "1.00" }] } }] },
      ],
      history: { total: "19.50" },
    });
  });

  it("credits the priced extra and dish separately, never twice", async () => {
    const b = await tab(["Paella", "Cheesecake"], { withAioli: true });
    const saleId = await pay(b, [{ cash: "28.00" }]);
    const view = await read(saleId);
    const paella = lineOf(view, "Paella").id;
    const aioli = aioliOf(view).id;
    const first = await give(
      saleId,
      await giveBody(saleId, ask("dishes", "3.00", { lineIds: [aioli] })),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = await read(saleId);
    expect(lineOf(after, "Paella").left).toBe("18.50");
    expect(aioliOf(after)).toMatchObject({ available: false, credited: "3.00", left: "0.00" });
    const rest = await give(
      saleId,
      await giveBody(saleId, ask("dishes", "18.50", { lineIds: [paella] })),
    );
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(rest.json).toMatchObject({ parts: [{ kind: "correction", amount: "18.50" }] });
    const rows = await refundRowsOf(saleId);
    expect(rows.reduce((total, row) => total + row.appliedAmount, 0)).toBe(2150);
    const final = await read(saleId);
    expect(lineOf(final, "Paella")).toMatchObject({
      left: "0.00",
      available: false,
      credited: "18.50",
    });
    expect(aioliOf(final)).toMatchObject({ available: false, credited: "3.00", left: "0.00" });
  });

  it("gives the extra back alone, then files the goodwill's correction, opening the drawer once", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    const before = effects();
    const body = await giveBody(saleId, {
      ...ask("goodwill", "10.00", { extra: "3.00", way: card }),
      cashInstead: true,
    });
    const answer = await give(saleId, { ...body, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "10.00", state: "completed" },
      ],
      refusal: null,
      underWay: null,
      rest: null,
    });
    const extraId = (answer.json as { parts: { refundId: string }[] }).parts[0]!.refundId;
    const [extra] = await venue.db.select().from(refunds).where(eq(refunds.id, extraId));
    expect(extra).toMatchObject({ appliedAmount: 0, tipAmount: 300, state: "completed" });
    expect(effects()).toEqual({
      refunds: before.refunds + 2,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 1300,
    });
  });

  it.each(["cash", "mixed", "pending"])(
    "combined Cash waits for a pending card refund before paying out (%s)",
    async (kind) => {
      const b = await tab(FIVE);
      const saleId = await pay(
        b,
        kind === "cash"
          ? [{ cash: "34.00" }]
          : [{ cash: "20.00" }, { reader: "14.00", tip: "1.00" }],
      );
      const request = ask("dishes", "18.50", {
        cashInstead: true,
        lineIds: [lineOf(await read(saleId), "Paella").id],
      });
      const pendingBody = kind === "pending" ? await giveBody(saleId, request) : null;
      if (kind === "pending") {
        venue.card.scriptNextRefund({
          made: false,
          answer: { kind: "uncertain", reason: "network" },
        });
        expect(
          await plainRefund(saleId, await tenderOf(saleId, "card"), { tip: "1.00" }),
        ).toMatchObject({ json: { state: "pending" } });
      } else {
        const device = eq(devices.id, venue.deviceId);
        const [row] = await venue.db.select().from(devices).where(device);
        await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
        onTestFinished(async () => {
          await venue.db
            .update(devices)
            .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
            .where(device);
        });
      }
      const response = await send(
        venue.app,
        adminCookie,
        "GET",
        `/api/transactions/${saleId}/give-back`,
      );
      const view = response.json as unknown as GiveBackView;
      expect(view.refundDestinations.dishes[0]).toMatchObject({
        way: "cash",
        maximum: kind === "pending" ? "20.00" : "34.00",
        available: kind !== "pending",
      });
      if (pendingBody) {
        const before = effects();
        expectRefusedUnwritten(
          await give(saleId, { ...pendingBody, refundsSeen: view.refundIds }),
          "invoice_correction.refund_pending",
          before,
        );
        const [refund] = await refundRowsOf(saleId);
        const retry = await send(
          venue.app,
          adminCookie,
          "POST",
          `/api/tender-refunds/${refund!.id}/retry`,
          {},
        );
        expect(retry.json).toMatchObject({ state: "completed" });
        const after = await give(saleId, await giveBody(saleId, request));
        expect(after.status, JSON.stringify(after.json)).toBe(200);
        expect(effects().drawerCents).toBe(before.drawerCents - 1850);
        expect((await read(saleId)).refundDestinations.dishes[0]).toMatchObject({
          way: "cash",
          maximum: "15.50",
        });
        return;
      }
      const answer = await give(saleId, { ...(await giveBody(saleId, request)), drawer: "none" });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    },
  );

  it("combined Cash pays a single correction from cash first and then card only once", async () => {
    const b = await tab(["Paella", "Cheesecake", ["Fritters", "4"], ["Bread", "3"]]);
    const saleId = await pay(b, [{ cash: "30.00" }, { card: "17.00" }]);
    const cash = await tenderOf(saleId, "cash");
    const card = await tenderOf(saleId, "card");
    const destinations = (await read(saleId)).refundDestinations;
    expect(destinations.goodwill).toEqual([
      { way: "cash", maximum: "47.00", available: true, reason: null },
      { way: card, maximum: "17.00", available: true, reason: null },
    ]);
    expect(destinations.dishes).toEqual(destinations.goodwill);
    expect(destinations.extra).toEqual([]);
    const request = ask("goodwill", "45.00", { cashInstead: true });
    const body = { ...(await giveBody(saleId, request)), override: supervisor() };
    const before = effects();
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      underWay: null,
      parts: [{ kind: "correction", amount: "45.00", state: "completed" }],
    });
    expectRepeated(await give(saleId, body), answer);
    expect(await refundRowsOf(saleId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tenderId: cash,
          method: "cash",
          appliedAmount: 3000,
        }),
        expect.objectContaining({
          tenderId: card,
          method: "cash",
          appliedAmount: 1500,
        }),
      ]),
    );
    expect(effects()).toEqual({
      refunds: before.refunds + 2,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 4500,
    });
  });

  it("combined Cash requires refund approval for card money", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "5.00" }, { card: "29.00" }]);
    const { body } = await plainRefundForSale(saleId, "cash", true);
    const before = effects();
    const denied = await give(saleId, body, venue.cookie);
    expectRefusedUnwritten(denied, "authorization.not_permitted", before);
    expect(denied.json).toMatchObject({ params: { permission: "sale.refund" } });
    const approved = { ...body, override: supervisor() };
    const result = await give(saleId, approved, venue.cookie);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expectRepeated(await give(saleId, approved, venue.cookie), result);
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 2,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 1850,
    });
  });

  it("gives the cash back and leaves the correction open for the card's share, filing nothing yet", async () => {
    const b = await tab(["Paella", "Cheesecake", ["Fritters", "4"], ["Bread", "3"]]);
    const saleId = await pay(b, [{ cash: "30.00" }, { card: "17.00" }]);
    const before = effects();
    const answer = await give(saleId, await giveBody(saleId, ask("goodwill", "45.00")));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "45.00", state: "pending" }],
      refusal: null,
      underWay: { state: "open", gross: "45.00", moneyBack: "30.00", left: "15.00" },
      rest: null,
    });
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 3000,
    });
  });

  it("undoes the whole give-back, the extra included, when filing the corrective is refused", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, {
        ...ask("goodwill", "10.00", { extra: "3.00", way: card }),
        cashInstead: true,
      })),
      override: supervisor(),
    };
    const before = effects();
    filingFault.armed = true;
    onTestFinished(() => {
      filingFault.armed = false;
    });
    const logged: unknown[][] = [];
    const answer = await give(
      saleId,
      body,
      adminCookie,
      venue.appWith({ log: (...line: unknown[]) => void logged.push(line) }),
    );
    expect(filingFault.armed).toBe(false);
    // The boundary answers an error that is not a refusal as `server.internal` and logs it under
    // the route's tag.
    expect(answer).toEqual({ status: 500, json: { code: "server.internal" } });
    expect(logged).toContainEqual(["error", "give_back.failed", expect.anything()]);
    expect(effects()).toEqual(before);
  });

  it("names the malformed write field without giving money back", async () => {
    const saleId = await pay(await tab(FIVE), [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const before = effects();
    const [part] = body.expected;
    for (const [change, field] of [
      [{ note: 1 }, "note"],
      [{ reasonId: undefined }, "reasonId"],
      [{ override: null }, "override"],
      [{ submissionIds: { ...body.submissionIds, correction: 1 } }, "submissionIds"],
      [{ submissionIds: null }, "submissionIds"],
      [
        { submissionIds: { ...body.submissionIds, extra: body.submissionIds.refund } },
        "submissionIds",
      ],
      [{ manualConfirmed: "true" }, "manualConfirmed"],
      [{ expected: [] }, "expected"],
      [{ expected: [null] }, "expected"],
      [{ expected: [{ ...part, kind: 1 }] }, "expected"],
      [{ expected: [{ ...part, lineIds: ["not an id"] }] }, "expected"],
    ] as const) {
      expect(await give(saleId, { ...body, ...change })).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(effects()).toEqual(before);
  });

  it("refuses give_back.changed when the parts are no longer what the preview showed", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, {
        ...body,
        expected: [{ kind: "refund", amount: "10.00", way: "cash" }],
      }),
      "give_back.changed",
      before,
    );
    const changed = await give(saleId, {
      ...body,
      expected: [{ kind: "correction", amount: "9.00", way: "cash", lineIds: [] }],
    });
    expect(changed.status).toBe(409);
    expectRefusedUnwritten(changed, "give_back.changed", before);
  });

  it("answers a resend with its first result, writing nothing and opening no drawer, and refuses the same ids with another amount", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    await cancel(b, "Paella", "1");
    const body = {
      ...(await giveBody(saleId, {
        ...ask("goodwill", "25.00", { extra: "3.00", way: card }),
        cashInstead: true,
      })),
      override: supervisor(),
    };
    const first = await give(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "25.00", state: "completed" },
      ],
    });
    const after = effects();
    expectRepeated(await give(saleId, body), first);
    expect(effects()).toEqual(after);
    expectRefusedUnwritten(
      await give(saleId, { ...body, amount: "20.00" }),
      "submission.id_reused",
      after,
    );
    expectRefusedUnwritten(
      await give(saleId, {
        ...body,
        expected: body.expected.map((part) =>
          part.kind === "extra" ? { ...part, amount: "2.00" } : part,
        ),
        extra: "2.00",
      }),
      "submission.id_reused",
      after,
    );
  });

  it.each([
    ["cash", { cash: "34.00" }],
    ["terminal", { card: "34.00" }],
    ["reader", { reader: "34.00" }],
  ] as const)(
    "says it paid on the first press and only repeated it on the second, by %s, writing nothing more",
    async (by, paidBy) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [paidBy]);
      const way = by === "cash" ? "cash" : await tenderOf(saleId, "card");
      const body = {
        ...(await giveBody(saleId, ask("goodwill", "4.00", { way }))),
        ...(by === "terminal" ? { manualConfirmed: true } : {}),
      };
      const before = effects();
      const calls = cardCallsNow();
      expect((await give(saleId, body)).json).toMatchObject({
        parts: [{ amount: "4.00", state: "completed" }],
        replayed: false,
      });
      const after = effects();
      const drawer = by === "cash" ? 1 : 0;
      expect(after).toEqual({
        ...before,
        refunds: before.refunds + 1,
        corrections: before.corrections + 1,
        sales: before.sales + 1,
        drawerJobs: before.drawerJobs + drawer,
        drawerOpens: before.drawerOpens + drawer,
        drawerCents: before.drawerCents - 400 * drawer,
      });
      expect((await give(saleId, body)).json).toMatchObject({
        parts: [{ amount: "4.00", state: "completed" }],
        replayed: true,
      });
      expect(effects()).toEqual(after);
      expect(cardCallsSince(calls).refunds).toEqual(by === "reader" ? ["4.00"] : []);
    },
  );

  it("refuses clock.unconfirmed on a plain refund alone, writing nothing", async () => {
    const { saleId, body } = await plainRefundBody("cash");
    const gated = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, body, adminCookie, gated),
      "clock.unconfirmed",
      before,
    );
  });

  it("refuses a press and a preview whose device is not the session's, as assertRequestDevice refuses", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const otherDevice = `${adminCookie.split("; ")[0]}; ${deviceProofOf(venue.cookie2)}`;
    const before = effects();
    const answer = await give(saleId, body, otherDevice);
    expect(answer).toEqual({ status: 401, json: { code: "device.unauthorized", params: {} } });
    const previewed = await send(
      venue.app,
      otherDevice,
      "POST",
      `/api/transactions/${saleId}/give-back/preview`,
      ask("goodwill", "10.00"),
    );
    expect(previewed).toEqual({ status: 401, json: { code: "device.unauthorized", params: {} } });
    expect(effects()).toEqual(before);
  });

  it("splits a plain refund over two cash payments, oldest first, opening the drawer once, and a resend writes nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "10.00" }, { cash: "24.00" }]);
    const [firstCash, secondCash] = [
      await tenderOf(saleId, "cash"),
      await tenderOf(saleId, "cash", 1),
    ];
    const before = effects();
    const { body } = await plainRefundForSale(saleId, "cash");
    const first = await give(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      parts: [{ kind: "refund", amount: "18.50", state: "completed" }],
      refusal: null,
      underWay: null,
      rest: null,
    });
    const written = await venue.db
      .select()
      .from(refunds)
      .where(eq(refunds.saleId, saleId))
      .orderBy(asc(refunds.appliedAmount), asc(refunds.tipAmount));
    const moved = written.map((row) => ({
      tenderId: row.tenderId,
      applied: row.appliedAmount,
      tip: row.tipAmount,
      state: row.state,
    }));
    expect(moved).toEqual(
      expect.arrayContaining([
        { tenderId: firstCash, applied: 1000, tip: 0, state: "completed" },
        { tenderId: secondCash, applied: 850, tip: 0, state: "completed" },
      ]),
    );
    expect(moved).toHaveLength(2);
    const parts = (first.json as { parts: { refundId: string }[] }).parts;
    const tenderOfRefund = (id: string) => written.find((row) => row.id === id)!.tenderId;
    expect(parts.map((part) => tenderOfRefund(part.refundId))).toEqual([firstCash]);
    const after = effects();
    expect(after).toEqual({
      ...before,
      refunds: before.refunds + 2,
      drawerJobs: before.drawerJobs + 1,
      drawerOpens: before.drawerOpens + 1,
      drawerCents: before.drawerCents - 1850,
    });
    expectRepeated(await give(saleId, body), first);
    expect(effects()).toEqual(after);
  });
});

/** A till cookie for `personId` on the first till. */
async function tillCookieFor(personId: string, pin: string): Promise<string> {
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId, pin }),
  );
  return `${SESSION_COOKIE}=${session.token}; ${deviceProofOf(venue.cookie)}`;
}

/** A new person holding only `permissions`, PIN `pin`, and their cookie on the first till. */
async function signedInHolding(permissions: string[], pin: string) {
  const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash(pin) });
  return { personId, cookie: await tillCookieFor(personId, pin) };
}

/** The ids `withPinCheckAhead` was handed a PIN for while `run` ran. */
async function pinsCheckedDuring<T>(run: () => Promise<T>): Promise<{ answer: T; pins: string[] }> {
  pinChecks.credentials.length = 0;
  const answer = await run();
  const pins = pinChecks.credentials
    .filter((credential) => credential !== undefined)
    .map((credential) => (credential as { personId: string }).personId);
  return { answer, pins };
}

/** The print jobs of the corrective sale `correctiveSaleId`: kind, printer and whether a copy. */
function correctiveJobsOf(correctiveSaleId: string) {
  return venue.db.all(
    sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${correctiveSaleId}`,
  );
}

/** The background check's pass over every correction, on a box that can email. */
function sweep() {
  return sweepInvoiceCorrections(
    {
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      cfg: venue.cfg,
      refundProviderFor: refundProvidersOf({ pool: venue.pool }),
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    venue.clock.now().instant,
  );
}

/** Emails `saleId` to a guest on a box that can email, and has the background check run, able to
 * email, before the next filing a person's request asks for; whether it ran. */
async function sweepBeforePersonFiling(saleId: string) {
  await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
  onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
  await markDelivered(venue, saleId, { medium: "email", recipient: "guest@example.test" });
  const ran = { swept: false };
  automaticFiling.beforePerson = async () => {
    await sweep();
    ran.swept = true;
  };
  onTestFinished(() => {
    automaticFiling.beforePerson = null;
  });
  return ran;
}

/** The invoice deliveries of the corrective sale `correctiveSaleId`. */
function correctiveDeliveriesOf(correctiveSaleId: string) {
  return venue.db.all(
    sql`select medium from invoice_deliveries where sale_id = ${correctiveSaleId}`,
  );
}

async function refundRowsOf(saleId: string) {
  return venue.db
    .select()
    .from(refunds)
    .where(eq(refunds.saleId, saleId))
    .orderBy(asc(refunds.createdAt), asc(refunds.appliedAmount));
}

describe("POST …/give-back on a separate terminal", () => {
  it("records the goodwill refunded on the terminal, then files the corrective after commit (5.3)", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    expect(body.expected).toEqual([
      { kind: "correction", amount: "10.00", way: card, lineIds: [] },
    ]);
    const before = effects();
    automaticFiling.asked.length = 0;
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "completed" }],
      refusal: null,
      underWay: null,
      rest: null,
    });
    const correctionId = (answer.json as { parts: { correctionId: string }[] }).parts[0]!
      .correctionId;
    expect(automaticFiling.asked).toEqual([correctionId]);
    const [correction] = await venue.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionId));
    expect(correction).toMatchObject({ state: "filed", gross: 1000 });
    expect(correction!.correctiveSaleId).not.toBeNull();
    const [leg] = await refundRowsOf(saleId);
    expect(leg).toMatchObject({
      tenderId: card,
      appliedAmount: 1000,
      tipAmount: 0,
      manual: true,
      state: "completed",
      authorizedBy: venue.adminId,
    });
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
    });
  });

  it("prints the corrective receipt of a terminal give-back once, as an original, opening no drawer", async () => {
    const printer = await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    const sent = { ...body, manualConfirmed: true, override: supervisor() };
    const answer = await give(saleId, sent);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correction!.correctiveSaleId).not.toBeNull();
    const jobsOfCorrective = () => correctiveJobsOf(correction!.correctiveSaleId!);
    expect(jobsOfCorrective()).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", receiptPrint: { status: "queued", thisDevice: true } }],
    });
    expectRepeated(await give(saleId, sent), answer);
    expect(jobsOfCorrective()).toHaveLength(1);
    expect(effects().drawerJobs).toBe(before.drawerJobs);
    expect(effects().drawerOpens).toBe(before.drawerOpens);
  });

  it("prints the corrective receipt of a terminal give-back of an emailed sale, emailing nothing, though the background check runs before its filing", async () => {
    const printer = await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const sweep = await sweepBeforePersonFiling(saleId);
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(sweep.swept).toBe(true);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correctiveDeliveriesOf(correction!.correctiveSaleId!)).toEqual([]);
    expect(correctiveJobsOf(correction!.correctiveSaleId!)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("files the corrective of a terminal give-back but prints nothing on a till that cannot print receipts", async () => {
    await letTheTillPrintReceipts(venue);
    const [till] = await venue.db
      .select({ profileId: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
      .from(devices)
      .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
      .where(eq(devices.id, venue.deviceId));
    await venue.db
      .update(deviceProfiles)
      .set({
        capabilities: (till!.capabilities as string[]).filter((name) => name !== "print-receipt"),
      })
      .where(eq(deviceProfiles.id, till!.profileId));
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correction!.correctiveSaleId).not.toBeNull();
    expect(correctiveJobsOf(correction!.correctiveSaleId!)).toEqual([]);
    expect(effects()).toMatchObject({ sales: before.sales + 1, drawerJobs: before.drawerJobs });
    expect((answer.json as { parts: { receiptPrint?: unknown }[] }).parts[0]!.receiptPrint).toEqual(
      { status: "not_queued", thisDevice: true },
    );
  });

  it("answers not_queued when the box cannot write a terminal give-back's corrective print job", async () => {
    await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    venue.db.run(
      sql.raw(`create trigger test_no_document before insert on print_jobs
               when new.kind = 'document' begin select raise(abort, 'refused'); end`),
    );
    try {
      const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [correction] = await correctionsOn(saleId);
      expect(correction).toMatchObject({ state: "filed" });
      expect(correctiveJobsOf(correction!.correctiveSaleId!)).toEqual([]);
      expect(answer.json).toMatchObject({
        parts: [{ kind: "correction", receiptPrint: { status: "not_queued", thisDevice: true } }],
      });
    } finally {
      venue.db.run(sql`drop trigger test_no_document`);
    }
  });

  it("leaves it out when a background pass emailed the corrective", async () => {
    await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, ask("goodwill", "10.00", { way: card }))),
      manualConfirmed: true,
      override: supervisor(),
    };
    await sweepBeforePersonFiling(saleId);
    automaticFiling.refuse = true;
    onTestFinished(() => {
      automaticFiling.refuse = false;
    });
    expect((await give(saleId, body)).json).toMatchObject({
      parts: [{ kind: "correction", state: "pending" }],
    });
    automaticFiling.refuse = false;
    await sweep();
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correctiveDeliveriesOf(correction!.correctiveSaleId!)).toEqual([{ medium: "email" }]);
    const again = await give(saleId, body);
    expect(again.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
    expect((again.json as { parts: object[] }).parts[0]).not.toHaveProperty("receiptPrint");
  });

  it("still answers not_queued once an email of the unprinted corrective has failed, and leaves it out once one is sent", async () => {
    await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, ask("goodwill", "10.00", { way: card }))),
      manualConfirmed: true,
      override: supervisor(),
    };
    venue.db.run(
      sql.raw(`create trigger test_no_document before insert on print_jobs
               when new.kind = 'document' begin select raise(abort, 'refused'); end`),
    );
    try {
      expect((await give(saleId, body)).status).toBe(200);
    } finally {
      venue.db.run(sql`drop trigger test_no_document`);
    }
    const [correction] = await correctionsOn(saleId);
    const correctiveSaleId = correction!.correctiveSaleId!;
    expect(correctiveJobsOf(correctiveSaleId)).toEqual([]);
    const recipient = { medium: "email", recipient: "guest@example.test" } as const;

    await markDelivered(venue, correctiveSaleId, recipient, "failed");
    expect((await give(saleId, body)).json).toMatchObject({
      parts: [{ kind: "correction", receiptPrint: { status: "not_queued", thisDevice: true } }],
    });

    await markDelivered(venue, correctiveSaleId, recipient);
    expect(((await give(saleId, body)).json as { parts: object[] }).parts[0]).not.toHaveProperty(
      "receiptPrint",
    );
  });

  it("keeps the terminal's refund completed and the correction under way when filing it after commit is refused (case 11), and the background check files it after", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    automaticFiling.refuse = true;
    onTestFinished(() => {
      automaticFiling.refuse = false;
    });
    const logged: unknown[][] = [];
    const answer = await give(
      saleId,
      { ...body, manualConfirmed: true, override: supervisor() },
      adminCookie,
      venue.appWith({ log: (...line: unknown[]) => void logged.push(line) }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "pending" }],
      refusal: null,
      underWay: { state: "open", gross: "10.00", moneyBack: "10.00", left: "0.00" },
      rest: null,
    });
    expect(logged).toContainEqual([
      "error",
      "invoice_correction.automatic_filing_failed",
      expect.objectContaining({
        correctionId: (answer.json as { parts: { correctionId: string }[] }).parts[0]!.correctionId,
      }),
    ]);
    const [leg] = await refundRowsOf(saleId);
    expect(leg).toMatchObject({ appliedAmount: 1000, manual: true, state: "completed" });
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
    });
    expect((await read(saleId)).underWay).toMatchObject({ state: "open", moneyBack: "10.00" });

    await sweep();
    expect(await correctionsOn(saleId)).toMatchObject([{ state: "filed" }]);
  });

  it("files the corrective left open on an identical resend, writing no refund or correction, as Correct invoice's separate-terminal leg does on its resend", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, ask("goodwill", "10.00", { way: card }))),
      manualConfirmed: true,
      override: supervisor(),
    };
    automaticFiling.refuse = true;
    onTestFinished(() => {
      automaticFiling.refuse = false;
    });
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "correction", state: "pending" }] });
    automaticFiling.refuse = false;
    automaticFiling.asked.length = 0;
    const before = effects();
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toMatchObject({
      parts: [{ kind: "correction", state: "completed" }],
      underWay: null,
      rest: null,
      replayed: true,
    });
    expect(automaticFiling.asked).toHaveLength(1);
    expect(effects()).toEqual({ ...before, sales: before.sales + 1 });
  });

  it("raises invoice_correction.filing_refused and keeps the terminal's refund completed when the filing after commit is refused (case 11)", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    automaticFiling.chainBroken = true;
    onTestFinished(() => {
      automaticFiling.chainBroken = false;
    });
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "pending" }],
      underWay: { state: "open", gross: "10.00", moneyBack: "10.00", left: "0.00" },
    });
    const correctionId = (answer.json as { parts: { correctionId: string }[] }).parts[0]!
      .correctionId;
    const raised = await venue.db
      .select({ params: incidents.params, severity: incidents.severity })
      .from(incidents)
      .where(
        and(eq(incidents.code, "invoice_correction.filing_refused"), eq(incidents.saleId, saleId)),
      );
    expect(raised).toEqual([
      {
        params: {
          correctionId,
          saleId,
          moneyBack: "10.00",
          refusal: "invoice_correction.chain_unsound",
        },
        severity: "error",
      },
    ]);
    const [leg] = await refundRowsOf(saleId);
    expect(leg).toMatchObject({ appliedAmount: 1000, manual: true, state: "completed" });
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
    });
  });

  it("completes a plain refund and a later dish correction on the same terminal payment", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const before = effects();
    const check = recordsNeedChecking();
    const body = await giveBody(saleId, ask("goodwill", "18.50", { way: card }));
    expect(body.expected).toEqual([{ kind: "refund", way: card, amount: "18.50" }]);
    const first = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      parts: [{ kind: "refund", amount: "18.50", state: "completed" }],
      refusal: null,
      underWay: null,
    });
    check.mockRestore();

    const lineIds = [lineOf(await read(saleId), "Cheesecake").id];
    const correction = await giveBody(saleId, ask("dishes", "6.00", { lineIds, way: card }));
    const answer = await give(saleId, {
      ...correction,
      manualConfirmed: true,
      override: supervisor(),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "6.00", state: "completed" }],
      refusal: null,
      underWay: null,
    });
    const written = await refundRowsOf(saleId);
    expect(written.map((row) => row.appliedAmount).sort((a, b) => a - b)).toEqual([600, 1850]);
    for (const row of written)
      expect(row).toMatchObject({ tenderId: card, manual: true, state: "completed" });
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 2,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
    });
  });

  it("refuses a give-back the terminal's refund was not confirmed for, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    const answer = await give(saleId, { ...body, override: supervisor() });
    expectRefusedUnwritten(answer, "management.request_invalid", before);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "manualConfirmed" },
    });
  });

  it("refuses a resend of a terminal's give-back without its confirmation, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const given = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const before = effects();
    const answer = await give(saleId, { ...body, override: supervisor() });
    expectRefusedUnwritten(answer, "management.request_invalid", before);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "manualConfirmed" },
    });
  });

  it("refuses a profile that may not take hand-keyed cards, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const cashOnly = await ownTill(["take-orders", "open-cash-drawer", "take-cash"]);
    const before = effects();
    const answer = await give(
      saleId,
      { ...body, manualConfirmed: true, override: supervisor() },
      cashOnly.cookie,
    );
    expectRefusedUnwritten(answer, "device.forbidden_action", before);
    expect(answer.status).toBe(403);
  });

  it("refuses a person who only takes payments, naming sale.refund, and asks no PIN of a person holding both rights", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const before = effects();
    const refused = await give(saleId, { ...body, manualConfirmed: true }, venue.cookie);
    expectRefusedUnwritten(refused, "authorization.not_permitted", before);
    expect(refused.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    const { answer, pins } = await pinsCheckedDuring(() =>
      give(saleId, { ...body, manualConfirmed: true }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([]);
  });
});

describe("POST …/give-back: one PIN for the rights it needs (5.4)", () => {
  it("refuses a person holding only refund rights, naming sale.rectify; a supervisor holding both lets it through, the PIN checked once", async () => {
    const refunder = await signedInHolding(["payment.take", "sale.refund"], "2468");
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const before = effects();
    const refusedAnswer = await give(saleId, body, refunder.cookie);
    expectRefusedUnwritten(refusedAnswer, "authorization.not_permitted", before);
    expect(refusedAnswer.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.rectify" },
    });
    const { answer, pins } = await pinsCheckedDuring(() =>
      give(saleId, { ...body, override: supervisor() }, refunder.cookie),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([venue.adminId]);
    const correctionId = (answer.json as { parts: { correctionId: string }[] }).parts[0]!
      .correctionId;
    const [correction] = await venue.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionId));
    expect(correction).toMatchObject({
      state: "filed",
      authorizedBy: venue.adminId,
      viaOverride: true,
    });
    const [leg] = await refundRowsOf(saleId);
    expect(leg).toMatchObject({ state: "completed", authorizedBy: refunder.personId });
  });

  it("refuses a supervisor whose PIN holds only sale.refund, writing nothing", async () => {
    const refunder = await signedInHolding(["payment.take", "sale.refund"], "1357");
    const approver = await personHolding(venue.db, ["sale.refund"], {
      pinHash: fixturePinHash("9753"),
    });
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const before = effects();
    const answer = await give(
      saleId,
      { ...body, override: { personId: approver, pin: "9753" } },
      refunder.cookie,
    );
    expectRefusedUnwritten(answer, "authorization.not_permitted", before);
    expect(answer.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.rectify" },
    });
  });
});

describe("POST …/give-back: who may give money back (one refund rule)", () => {
  it("requires approval to return a cash tip from today's receipt and checks another person's replay", async () => {
    const b = await tab(FIVE);
    await seedCashWithTip(venue.db, b.billId, venue.operatorId);
    const saleId = await pay(b, [{ cash: "24.00" }]);
    const request = ask("extra", "1.00");
    expect(await preview(saleId, request, { authority: holding("payment.take") })).toMatchObject({
      plan: { needs: ["sale.refund"] },
    });
    const body = await giveBody(saleId, request);
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, body, venue.cookie),
      "authorization.not_permitted",
      before,
    );
    const first = await give(saleId, { ...body, override: supervisor() }, venue.cookie);
    expect(first.json).toMatchObject({ parts: [{ kind: "extra", state: "completed" }] });
    const other = await signedInHolding(["payment.take"], "8642");
    const after = effects();
    expectRepeated(await give(saleId, body, venue.cookie), first);
    expectRefusedUnwritten(
      await give(saleId, body, other.cookie),
      "authorization.not_permitted",
      after,
    );
  });

  it("gives a card payment back to the card for a person who only takes payments, with no PIN", async () => {
    const { saleId, request, body } = await plainRefundBody("reader");
    expect(await preview(saleId, request, { authority: holding("payment.take") })).toMatchObject({
      plan: { needs: [] },
    });
    const { answer, pins } = await pinsCheckedDuring(() => give(saleId, body, venue.cookie));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([]);
    expect(await refundRowsOf(saleId)).toMatchObject([
      { appliedAmount: 1850, state: "completed", authorizedBy: venue.operatorId },
    ]);
  });

  it("names payment.take as what a person lacking it needs to give a card payment back to the card", async () => {
    const { saleId, request } = await plainRefundBody("reader");
    expect(await preview(saleId, request, { authority: holding("sale.refund") })).toMatchObject({
      plan: { needs: ["payment.take"] },
    });
  });

  it("refuses cash back for a card payment to a person who only takes payments, naming sale.refund, writing nothing", async () => {
    const { saleId, request, body } = await plainRefundBody("reader", true);
    expect(await preview(saleId, request, { authority: holding("payment.take") })).toMatchObject({
      plan: { needs: ["sale.refund"] },
    });
    const before = effects();
    const answer = await give(saleId, body, venue.cookie);
    expectRefusedUnwritten(answer, "authorization.not_permitted", before);
    expect(answer.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
  });

  it("gives cash back for a card payment on a holder's PIN, recording the holder", async () => {
    const { saleId, body } = await plainRefundBody("reader", true);
    const { answer, pins } = await pinsCheckedDuring(() =>
      give(saleId, { ...body, override: supervisor() }, venue.cookie),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([venue.adminId]);
    expect(await refundRowsOf(saleId)).toMatchObject([
      { appliedAmount: 1850, state: "completed", authorizedBy: venue.adminId },
    ]);
  });

  it("answers the person's own repeat of cash back given on a holder's PIN without the PIN, and refuses it to another person lacking sale.refund", async () => {
    const { saleId, body } = await plainRefundBody("reader", true);
    const first = await give(saleId, { ...body, override: supervisor() }, venue.cookie);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = effects();

    expectRepeated(await give(saleId, body, venue.cookie), first);
    const other = await signedInHolding(["payment.take"], "9753");
    expect(await give(saleId, body, other.cookie)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(effects()).toEqual(after);
  });

  it("asks a person who holds neither right for a holder's PIN again when they repeat cash back given on one", async () => {
    const { saleId, body } = await plainRefundBody("reader", true);
    const nobody = await signedInHolding([], "9753");
    const first = await give(saleId, { ...body, override: supervisor() }, nobody.cookie);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = effects();

    expect(await give(saleId, body, nobody.cookie)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expectRepeated(await give(saleId, { ...body, override: supervisor() }, nobody.cookie), first);
    expect(effects()).toEqual(after);
  });

  it("gives cash back for a card payment to a holder of sale.refund with no PIN, recording them", async () => {
    const holder = await signedInHolding(["payment.take", "sale.refund"], "8531");
    const { saleId, request, body } = await plainRefundBody("reader", true);
    expect(
      await preview(saleId, request, { authority: holding("payment.take", "sale.refund") }),
    ).toMatchObject({ plan: { needs: [] } });
    const { answer, pins } = await pinsCheckedDuring(() => give(saleId, body, holder.cookie));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([]);
    expect(await refundRowsOf(saleId)).toMatchObject([
      { appliedAmount: 1850, state: "completed", authorizedBy: holder.personId },
    ]);
    expect(
      venue.db.all(
        sql`select person_id, authorized_by, via_override from drawer_opens where sale_id = ${saleId}`,
      ),
    ).toEqual([{ person_id: holder.personId, authorized_by: holder.personId, via_override: 0 }]);
  });

  it("records a refund holder's own approval of an earlier day's cash and takes only the first of two cash payments", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "20.00" }, { cash: "14.00" }]);
    const firstCash = await tenderOf(saleId, "cash");
    const { body } = await plainRefundForSale(saleId, "cash");
    const holder = await signedInHolding(["payment.take", "sale.refund"], "8643");
    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });

    const answer = await give(saleId, body, holder.cookie, later);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ parts: [{ kind: "refund", state: "completed" }] });
    expect(await refundRowsOf(saleId)).toMatchObject([
      {
        tenderId: firstCash,
        appliedAmount: 1850,
        state: "completed",
        authorizedBy: holder.personId,
      },
    ]);
    const after = effects();

    expect(await give(saleId, body, venue.cookie, later)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expectRepeated(await give(saleId, body, holder.cookie, later), answer);
    expect(effects()).toEqual(after);
  });

  it("asks sale.refund for cash given back from a cash payment received on an earlier trading day by the box's trusted clock", async () => {
    const { saleId, body } = await plainRefundBody("cash");
    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    const before = effects();
    const answer = await give(saleId, body, venue.cookie, later);
    expectRefusedUnwritten(answer, "authorization.not_permitted", before);
    expect(answer.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    const today = await give(saleId, body, venue.cookie);
    expect(today.status, JSON.stringify(today.json)).toBe(200);
  });

  it("answers a repeat of a same-day cash give-back after the trading day changes, as of the first press, and refuses it to a person holding neither right", async () => {
    const { saleId, body } = await plainRefundBody("cash");
    const first = await give(saleId, body, venue.cookie);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = effects();

    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    expectRepeated(await give(saleId, body, venue.cookie, later), first);
    const neither = await signedInHolding([], "9753");
    expect(await give(saleId, body, neither.cookie, later)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    expect(effects()).toEqual(after);
  });
});

describe("POST …/give-back: refund approval", () => {
  it("checks refund rights again for another portion on a later day", async () => {
    const b = await tab([["Fritters", "3"], "Paella"]);
    const saleId = await pay(b, [{ cash: "30.50" }]);
    const id = lineOf(await read(saleId), "Fritters").id;
    const one = ask("dishes", "4.00", { lineIds: [id], portionCounts: { [id]: 1 } });
    await gaveCash(saleId, one);
    const body = await giveBody(saleId, one);
    const before = effects();
    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    const refused = await give(saleId, body, venue.cookie, later);
    expectRefusedUnwritten(refused, "authorization.not_permitted", before);
    expect(refused.json).toMatchObject({ params: { permission: "sale.refund" } });
    const { answer, pins } = await pinsCheckedDuring(() => give(saleId, body));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(pins).toEqual([]);
    expect((await refundRowsOf(saleId)).map((row) => row.appliedAmount)).toEqual([400, 400]);
  });

  it("requires refund rights for the cash share of a correction and leaves the rest open", async () => {
    const corrector = await signedInHolding(["sale.rectify"], "8642");
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "18.50" }, { card: "15.50" }]);
    await cancel(b, "Paella", "1");
    const view = await read(saleId);
    const lineIds = [lineOf(view, "Paella").id, lineOf(view, "Cheesecake").id];
    const request = ask("dishes", "25.00", { lineIds });
    const previewed = await send(
      venue.app,
      corrector.cookie,
      "POST",
      `/api/transactions/${saleId}/give-back/preview`,
      request,
    );
    expect(previewed.json).toMatchObject({ needs: ["payment.take"], leftUnderWay: "6.50" });
    const body = await giveBody(saleId, request);
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, body, corrector.cookie),
      "authorization.not_permitted",
      before,
    );
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "25.00", state: "pending" }],
      underWay: { state: "open", gross: "25.00", moneyBack: "18.50", left: "6.50" },
    });
    expect(effects()).toMatchObject({
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
    });
    expectRepeated(await give(saleId, body), answer);
  });

  it("rejects a stale cancellation approval before giving back earlier cash, including combined Cash", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "20.00" }, { card: "14.00" }]);
    const cancelId = await cancel(b, "Paella", "1");
    const { body } = await plainRefundForSale(saleId, "cash", true);
    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    const before = effects();
    const stale = await give(saleId, { ...body, fromCancel: [cancelId] }, venue.cookie, later);
    expectRefusedUnwritten(stale, "management.request_invalid", before);
    expect(stale.json).toMatchObject({ params: { field: "fromCancel" } });
    const refused = await give(saleId, body, venue.cookie, later);
    expectRefusedUnwritten(refused, "authorization.not_permitted", before);
    expect(refused.json).toMatchObject({ params: { permission: "sale.refund" } });
    const holder = await signedInHolding(["sale.refund"], "8642");
    const answer = await give(saleId, body, holder.cookie, later);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await refundRowsOf(saleId)).toMatchObject([
      { appliedAmount: 1850, state: "completed", authorizedBy: holder.personId },
    ]);
    expectRepeated(await give(saleId, body, holder.cookie, later), answer);
  });
});

/** A till of its own whose profile allows `capabilities`, the administrator signed in on it;
 * `zoned`, it serves only a zone where no test sells. */
async function ownTill(capabilities: ProfileAction[], { zoned = false } = {}) {
  const profileId = await inTx(venue, async (tx) => {
    const [profile] = await seedDeviceProfiles(tx, {
      name: `Own till ${randomUUID()}`,
      formFactor: "pos",
      capabilities,
    });
    if (zoned) {
      const department = await createDepartment(tx, {
        name: `Interior ${randomUUID()}`,
      });
      const zone = await createServiceZone(tx, {
        name: `Interior ${randomUUID()}`,
        departmentId: department.id,
      });
      const [policy] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, zone.id));
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId: policy!.departmentId,
        allowedZoneIds: [zone.id],
        startingZoneId: zone.id,
      });
    }
    return profile!.id;
  });
  const device = await enrolDeviceForTest(venue.db, venue.cfg, {
    name: `Own till ${randomUUID().slice(0, 8)}`,
    profileId,
  });
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: device.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  return {
    deviceId: device.deviceId,
    cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
  };
}

describe("POST …/give-back: the devices Refund a payment refuses", () => {
  const cashTill: ProfileAction[] = ["take-orders", "open-cash-drawer", "take-cash"];

  it("refuses a preview of cash on a profile that takes no cash, writing nothing, and previews it on one that does", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const noCash = await ownTill(["take-orders", "hand-keyed-card-payment"]);
    const cash = await ownTill(cashTill);
    const path = `/api/transactions/${saleId}/give-back/preview`;
    const before = effects();
    const refusedPreview = await send(
      venue.app,
      noCash.cookie,
      "POST",
      path,
      ask("goodwill", "10.00"),
    );
    expect(refusedPreview).toMatchObject({
      status: 403,
      json: { code: "device.cash_not_allowed" },
    });
    expect(effects()).toEqual(before);
    const allowed = await send(venue.app, cash.cookie, "POST", path, ask("goodwill", "10.00"));
    expect(allowed.status, JSON.stringify(allowed.json)).toBe(200);
    expect(effects()).toEqual(before);
  });

  it("refuses a profile that takes no cash, a till outside the receipt's zone and a kitchen screen, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const noCash = await ownTill(["take-orders", "hand-keyed-card-payment"]);
    const zoned = await ownTill(cashTill, { zoned: true });
    const kitchen = await ownTill(cashTill);
    const [screen] = await seedDeviceProfiles(venue.db, {
      name: `Kitchen ${randomUUID()}`,
      formFactor: "kds",
      capabilities: cashTill,
    });
    await venue.db
      .update(devices)
      .set({ deviceProfileId: screen!.id })
      .where(eq(devices.id, kitchen.deviceId));
    const before = effects();
    const answers = [
      await give(saleId, body, noCash.cookie),
      await give(saleId, body, zoned.cookie),
      await give(saleId, body, kitchen.cookie),
    ];
    expect(
      answers.map((answer) => [answer.status, (answer.json as { code: string }).code]),
    ).toEqual([
      [403, "device.cash_not_allowed"],
      [403, "service_zone.not_allowed"],
      [401, "session.required"],
    ]);
    expect(effects()).toEqual(before);
    const chosen = { ...body, drawer: "none" };
    const restricted = await ownTill(["take-orders", "take-cash"]);
    expect(await give(saleId, chosen, restricted.cookie)).toMatchObject({
      json: { code: "drawer.assignment_changed" },
    });
    expect(effects()).toEqual(before);
    expect((await give(saleId, chosen, (await ownTill(cashTill)).cookie)).status).toBe(200);
  });
});

/** The card company's refund calls and lookups since `start`, as amounts and refund ids. */
function cardCallsSince(start: { refunds: number; lookups: number }) {
  return {
    refunds: venue.card.refundCalls.slice(start.refunds).map((call) => String(call.amount)),
    lookups: venue.card.lookupCalls.length - start.lookups,
  };
}
const cardCallsNow = () => ({
  refunds: venue.card.refundCalls.length,
  lookups: venue.card.lookupCalls.length,
});

async function correctionsOn(saleId: string) {
  return venue.db
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, saleId));
}

describe("Give money back in cash for a card", () => {
  it("keeps card refund refusals while offering a cash preview on the same payment", async () => {
    const saleId = await pay(await tab(["Paella", "Cheesecake"]), [{ reader: "25.00" }], "1.00");
    const card = await tenderOf(saleId, "card");
    const options = { refundProviderFor: async () => undefined };
    const view = await read(saleId, options);
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    expect(view.refundDestinations.extra).toEqual([
      { way: "cash", maximum: "1.00", tipLeft: "1.00", available: true, reason: null },
      {
        way: card,
        maximum: "1.00",
        tipLeft: "1.00",
        available: false,
        reason: { code: "tender.refund_unavailable", params: { tenderId: card } },
      },
    ]);
    expect(lineOf(view, "Paella")).toMatchObject({ available: true, reason: null });
    expect(view.ways.find((way) => way.way === card)).toMatchObject({
      moneyLeft: "25.00",
      reason: { code: "tender.refund_unavailable", params: { tenderId: card } },
      cashInstead: { available: true, reason: null },
    });
    expect(await preview(saleId, ask("goodwill", "5.00", { way: card }), options)).toEqual({
      refusal: { code: "tender.refund_unavailable", params: { tenderId: card } },
      written: 0,
    });
    expect(
      await preview(
        saleId,
        { ...ask("goodwill", "5.00", { way: card }), cashInstead: true },
        options,
      ),
    ).toEqual(planned([{ kind: "correction", amount: "5.00", way: card, lineIds: [] }]));
  });

  it("refuses goodwill paid in cash from a card that only has its extra left", async () => {
    const saleId = await pay(await tab(["Paella", "Cheesecake"]), [
      { reader: "5.00", tip: "1.00" },
      { cash: "20.00" },
    ]);
    const card = await tenderOf(saleId, "card");
    const request = { ...ask("goodwill", "5.00", { way: card }), cashInstead: true as const };
    const body = await giveBody(saleId, request);
    expect(await give(saleId, { ...body, override: supervisor() })).toMatchObject({ status: 200 });
    expect((await read(saleId)).ways.find((way) => way.way === card)).toMatchObject({
      moneyLeft: "0.00",
      extraLeft: "1.00",
    });
    expect(await preview(saleId, request)).toEqual(invalidField("amount"));
  });

  it("requires correction authority when the selected card covers only part of the correction", async () => {
    const operator = await signedInHolding(["sale.refund"], "2468");
    const saleId = await pay(await tab(["Paella", "Cheesecake"]), [
      { reader: "5.00" },
      { cash: "20.00" },
    ]);
    const card = await tenderOf(saleId, "card");
    const request = ask("goodwill", "10.00", { way: card, cashInstead: true });
    const body = await giveBody(saleId, request);
    const before = effects();
    const answer = await give(
      saleId,
      {
        ...body,
        override: { personId: operator.personId, pin: "2468" },
      },
      operator.cookie,
    );
    expectRefusedUnwritten(answer, "authorization.not_permitted", before);
    expect(answer.json).toMatchObject({ params: { permission: "sale.rectify" } });
  });

  it("uses the same extra balance for cash and card payouts", async () => {
    const saleId = await pay(await tab(["Paella", "Cheesecake"]), [{ reader: "25.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    const request = ask("extra", "2.00", { way: card });
    const body = await giveBody(saleId, { ...request, cashInstead: true });
    expect(await give(saleId, { ...body, override: supervisor() }, venue.cookie)).toMatchObject({
      status: 200,
    });
    expect(
      venue.db.all(
        sql`select person_id, authorized_by, via_override from drawer_opens where sale_id = ${saleId}`,
      ),
    ).toEqual([{ person_id: venue.operatorId, authorized_by: venue.adminId, via_override: 1 }]);
    const before = effects();
    expect(await routePreview(saleId, request)).toMatchObject({
      status: 409,
      json: { code: "tender.refund_exceeds_payment", params: { tip: "1.00" } },
    });
    expect(effects()).toEqual(before);
  });

  it.each([{ reader: "34.00" }, { card: "34.00" }])(
    "gives the extra and a corrective leg in cash against %j with one PIN and drawer job",
    async (payment) => {
      const saleId = await pay(await tab(FIVE), [payment], "3.00");
      const card = await tenderOf(saleId, "card");
      const request = {
        ...ask("goodwill", "10.00", { extra: "3.00", way: card }),
        cashInstead: true as const,
      };
      const body = await giveBody(saleId, request);
      const before = effects();
      const calls = cardCallsNow();
      expectRefusedUnwritten(
        await give(saleId, body, venue.cookie),
        "authorization.not_permitted",
        before,
      );
      const approved = { ...body, override: supervisor() };
      const { answer, pins } = await pinsCheckedDuring(() => give(saleId, approved, venue.cookie));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(pins).toEqual([venue.adminId]);
      expect(await refundRowsOf(saleId)).toMatchObject([
        { tenderId: card, method: "cash", manual: false, state: "completed", tipAmount: 300 },
        { tenderId: card, method: "cash", manual: false, state: "completed", appliedAmount: 1000 },
      ]);
      expect(await correctionsOn(saleId)).toMatchObject([{ state: "filed" }]);
      expect(effects()).toEqual({
        refunds: before.refunds + 2,
        corrections: before.corrections + 1,
        sales: before.sales + 1,
        drawerJobs: before.drawerJobs + 1,
        drawerOpens: before.drawerOpens + 1,
        drawerCents: before.drawerCents - 1300,
      });
      const after = effects();
      expectRepeated(await give(saleId, approved, venue.cookie), answer);
      expectRefusedUnwritten(
        await give(saleId, { ...approved, cashInstead: false }, venue.cookie),
        "submission.id_reused",
        after,
      );
      expect(effects()).toEqual(after);
      expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });
    },
  );
});

describe("POST …/give-back on a card reader", () => {
  it("refuses a profile that may not take reader cards, writing nothing, and sends once it may", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }]);
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    const noReader = await ownTill(["take-orders", "open-cash-drawer", "take-cash"]);
    const calls = cardCallsNow();
    const before = effects();
    const answer = await give(saleId, body, noReader.cookie);
    expectRefusedUnwritten(answer, "device.forbidden_action", before);
    expect([answer.status, answer.json]).toEqual([
      403,
      { code: "device.forbidden_action", params: { action: "pay" } },
    ]);
    expect(cardCallsSince(calls).refunds).toEqual([]);
    const allowed = await ownTill(["take-orders", "integrated-card-payment"]);
    expect((await give(saleId, body, allowed.cookie)).status).toBe(200);
  });

  it("refuses a missing required note before giving any of the reader's money back, and takes one", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    const name = `Reason with note ${randomUUID().slice(0, 8)}`;
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        ...REASONS.house,
        name,
        names: { en: name },
        noteRequired: true,
      }),
    );
    const before = effects();
    const calls = cardCallsNow();

    const answer = await give(saleId, { ...body, reasonId: reason.id, note: " " });

    expectRefusedUnwritten(answer, "adjustment.note_required", before);
    expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });

    const noted = await give(saleId, { ...body, reasonId: reason.id, note: "Wrong table" });
    expect(noted.status, JSON.stringify(noted.json)).toBe(200);
  });

  it.each<[string, (saleId: string) => Promise<void>]>([
    [
      "invoice_correction.money_short",
      async (saleId) => {
        const check = recordsNeedChecking();
        await gaveCash(saleId, ask("goodwill", "18.50")).finally(() => check.mockRestore());
      },
    ],
    [
      "sale.correction_amount_invalid",
      async (saleId) => {
        const lineIds = [lineOf(await read(saleId), "Cheesecake").id];
        await gaveCash(saleId, ask("dishes", "6.50", { lineIds }));
      },
    ],
    [
      "invoice_correction.chain_unsound",
      async () => {
        recordsNeedChecking();
      },
    ],
  ])(
    "answers %s with 409 when that became so after the reader's press was planned",
    async (code, meanwhile) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [{ reader: "15.50" }, { cash: "18.50" }]);
      const reader = await tenderOf(saleId, "card");
      const view = await read(saleId);
      const body = await giveBody(
        saleId,
        code === "sale.correction_amount_invalid"
          ? ask("dishes", "6.50", { way: reader, lineIds: [lineOf(view, "Cheesecake").id] })
          : ask("goodwill", "30.00", { way: reader }),
      );
      const calls = cardCallsNow();
      let before = effects();
      beforeReader.run = async () => {
        await meanwhile(saleId);
        before = effects();
      };
      onTestFinished(() => {
        beforeReader.run = undefined;
      });

      const answer = await give(saleId, body);

      expect(beforeReader.run).toBeUndefined();
      if (code === "invoice_correction.money_short") {
        expect(await refundRowsOf(saleId)).toMatchObject([
          { method: "cash", appliedAmount: 1850, state: "completed" },
        ]);
        expect(lineOf(await read(saleId), "Paella")).not.toHaveProperty("cancelled");
      }
      expectRefusedUnwritten(answer, code, before);
      expect(answer.status).toBe(409);
      expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });
    },
  );

  it("refuses the first reader part if the clock becomes unconfirmed after the plan is read", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("extra", "3.00", { way: reader }));
    const before = effects();
    const calls = cardCallsNow();
    let confirmed = true;
    const backend = gateSeatOnStartClock(venue.backend, () => !confirmed);
    const refuseNewRefund = venue.backend.refuseNewRefund.bind(venue.backend);
    const afterPlanning = vi
      .spyOn(venue.backend, "refuseNewRefund")
      .mockImplementationOnce(async (tx, nodeId) => {
        await refuseNewRefund(tx, nodeId);
        confirmed = false;
      });

    const answer = await give(saleId, body, adminCookie, venue.appWith({ backend })).finally(() =>
      afterPlanning.mockRestore(),
    );

    expectRefusedUnwritten(answer, "clock.unconfirmed", before);
    expect(answer).toEqual({ status: 409, json: { code: "clock.unconfirmed", params: {} } });
    expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });
  });

  async function readerWithOnlyTipLeft() {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "18.50" }, { cash: "15.50" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const emptied = await give(
      saleId,
      await giveBody(saleId, ask("goodwill", "18.50", { way: reader })),
    );
    expect(emptied.json).toMatchObject({
      parts: [{ kind: "correction", amount: "18.50", state: "completed" }],
    });
    return { saleId, reader };
  }

  it("keeps the reader refund and leaves the correction open when that card is empty", async () => {
    const { saleId, reader } = await readerWithOnlyTipLeft();
    const body = await giveBody(
      saleId,
      ask("dishes", "6.50", {
        way: reader,
        lineIds: [lineOf(await read(saleId), "Cheesecake").id],
        extra: "3.00",
      }),
    );
    const calls = cardCallsNow();

    const answer = await give(saleId, body);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "6.50", state: "pending" },
      ],
      underWay: { state: "open", moneyBack: "0.00", left: "6.50" },
      refusal: null,
      rest: null,
      replayed: false,
    });
    expect(cardCallsSince(calls).refunds).toEqual(["3.00"]);
    expect(await refundRowsOf(saleId)).toMatchObject([
      { tenderId: reader, appliedAmount: 1850, state: "completed" },
      { tenderId: reader, appliedAmount: 0, tipAmount: 300, state: "completed" },
    ]);
    const correction = (await correctionsOn(saleId)).find((row) => row.state === "open");
    expect(correction).toMatchObject({ gross: 650, state: "open", correctiveSaleId: null });
    expect(
      await venue.db
        .select()
        .from(invoiceCorrectionRefunds)
        .where(eq(invoiceCorrectionRefunds.invoiceCorrectionId, correction!.id)),
    ).toEqual([]);
  });

  it("says a first press only opened the correction when that card is empty, and its resend only repeated it", async () => {
    const { saleId, reader } = await readerWithOnlyTipLeft();
    const body = await giveBody(saleId, ask("goodwill", "5.00", { way: reader }));
    const calls = cardCallsNow();
    const before = effects();

    const first = await give(saleId, body);

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      parts: [{ kind: "correction", amount: "5.00", state: "pending" }],
      underWay: { state: "open", moneyBack: "0.00", left: "5.00" },
      refusal: null,
      rest: null,
      replayed: false,
    });
    const after = effects();
    expect(after).toEqual({ ...before, corrections: before.corrections + 1 });
    expectRepeated(await give(saleId, body), first);
    expect(effects()).toEqual(after);
    expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });
  });

  it("reports a completed reader refund and an open correction when automatic filing fails", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }]);
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    const logged: unknown[][] = [];
    automaticFiling.refuse = true;
    onTestFinished(() => {
      automaticFiling.refuse = false;
    });

    const answer = await give(
      saleId,
      body,
      adminCookie,
      venue.appWith({ log: (...line) => void logged.push(line) }),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "pending" }],
      underWay: { state: "open", moneyBack: "10.00", left: "0.00" },
      refusal: null,
    });
    const [correction] = await correctionsOn(saleId);
    const [refund] = await refundRowsOf(saleId);
    expect(refund).toMatchObject({ state: "completed", appliedAmount: 1000, tenderId: reader });
    expect(
      await venue.db
        .select()
        .from(invoiceCorrectionRefunds)
        .where(eq(invoiceCorrectionRefunds.invoiceCorrectionId, correction!.id)),
    ).toMatchObject([{ tenderRefundId: refund!.id }]);
    expect(correction).toMatchObject({ state: "open", correctiveSaleId: null });
    expect(logged).toContainEqual([
      "error",
      "invoice_correction.automatic_filing_failed",
      expect.objectContaining({ correctionId: correction!.id, refundId: refund!.id }),
    ]);
  });

  it("sends the extra, then the goodwill's leg, each completing before the next, and files the corrective", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    expect(body.expected).toEqual([
      { kind: "extra", amount: "3.00", way: reader },
      { kind: "correction", amount: "10.00", way: reader, lineIds: [] },
    ]);
    const calls = cardCallsNow();
    const before = effects();
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "10.00", state: "completed" },
      ],
      refusal: null,
      underWay: null,
      rest: null,
    });
    expect(cardCallsSince(calls).refunds).toEqual(["3.00", "10.00"]);
    const [extra, leg] = await refundRowsOf(saleId);
    expect(extra).toMatchObject({ tenderId: reader, appliedAmount: 0, tipAmount: 300 });
    expect(leg).toMatchObject({ tenderId: reader, appliedAmount: 1000, tipAmount: 0 });
    expect([extra!.state, leg!.state]).toEqual(["completed", "completed"]);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed", gross: 1000 });
    expect(correction!.correctiveSaleId).not.toBeNull();
    expect(effects()).toEqual({
      ...before,
      refunds: before.refunds + 2,
      corrections: before.corrections + 1,
      sales: before.sales + 1,
    });
  });

  it.each(["email", "no contact", "offline", "offline without printer"])(
    "records the cancelled collection receipt after repayment (%s)",
    async (route) => {
      await letTheTillPrintReceipts(venue);
      const order = await tab(FIVE, { dining: "takeaway" });
      const saleId = await pay(order, [{ reader: "34.00" }]);
      const at = venue.clock.now().instant.toISOString();
      const recipient = "guest@example.test";
      await venue.db.insert(collectionSchedule).values({
        orderId: order.billId,
        wantedAt: at,
        countedAt: at,
        prepareAt: at,
        cancelledAt: at,
        name: "Sam",
        email: recipient,
        language: "en",
      });
      await markDelivered(venue, saleId, { medium: "email", recipient });
      if (route === "email")
        await markDelivered(venue, saleId, { medium: "email", recipient: "copy@example.test" });
      if (route !== "no contact")
        await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
      onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
      const body = await giveBody(
        saleId,
        ask("goodwill", "34.00", { way: await tenderOf(saleId, "card") }),
      );
      let online = true;
      automaticFiling.beforePerson = async () => {
        expect(await refundRowsOf(saleId)).toMatchObject([
          { state: "completed", appliedAmount: 3400 },
        ]);
        online = !route.startsWith("offline");
        if (route === "offline without printer") refuseSalePrints(venue);
      };
      onTestFinished(() => {
        automaticFiling.beforePerson = null;
      });
      const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(online) });
      const answer = await give(saleId, body, adminCookie, app);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [correction] = await correctionsOn(saleId);
      expect(correction).toMatchObject({ state: "filed", gross: 3400 });
      const id = correction!.correctiveSaleId!;
      expect(await inTx(venue, (tx) => collectionCancellation(tx, id, recipient))).toBeUndefined();
      const attempts = venue.db.all(sql`select recipient, status from invoice_deliveries
        where sale_id=${id} and medium='email'`);
      expect(attempts).toEqual([{ recipient, status: online ? "queued" : "failed" }]);
      expect(correctiveJobsOf(id)).toHaveLength(0);
      expect(await alertsOf(venue, id)).toEqual(online ? [] : ["failed"]);
    },
  );

  it("prints the corrective receipt of a reader give-back once on the till's receipt printer, opening no drawer", async () => {
    const printer = await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "0.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    const before = effects();
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correction!.correctiveSaleId).not.toBeNull();
    const jobsOfCorrective = () => correctiveJobsOf(correction!.correctiveSaleId!);
    expect(jobsOfCorrective()).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", receiptPrint: { status: "queued", thisDevice: true } }],
    });
    expectRepeated(await give(saleId, body), answer);
    expect(jobsOfCorrective()).toHaveLength(1);
    expect(effects().drawerJobs).toBe(before.drawerJobs);
    expect(effects().drawerOpens).toBe(before.drawerOpens);
  });

  it("prints the corrective receipt of a reader give-back of an emailed sale, emailing nothing, though the background check runs before its filing", async () => {
    const printer = await letTheTillPrintReceipts(venue);
    const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "0.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    const sweep = await sweepBeforePersonFiling(saleId);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(sweep.swept).toBe(true);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed" });
    expect(correctiveDeliveriesOf(correction!.correctiveSaleId!)).toEqual([]);
    expect(correctiveJobsOf(correction!.correctiveSaleId!)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("stops at an extra the card company leaves pending, opens no correction, and the rest sent with fresh ids once it completes finishes", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const calls = cardCallsNow();
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "pending" },
        { kind: "correction", amount: "10.00", state: "not_started" },
      ],
      refusal: null,
      underWay: null,
      rest: { purpose: "goodwill", amount: "10.00", extra: "0.00", way: reader },
    });
    expect(cardCallsSince(calls).refunds).toEqual(["3.00"]);
    expect(await correctionsOn(saleId)).toEqual([]);

    const extraId = (answer.json as { parts: { refundId: string }[] }).parts[0]!.refundId;
    const retried = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/tender-refunds/${extraId}/retry`,
      {},
    );
    expect(retried.json, JSON.stringify(retried.json)).toMatchObject({ state: "completed" });

    const rest = (answer.json as { rest: GiveBackRequest }).rest;
    const finished = await give(saleId, await giveBody(saleId, rest));
    expect(finished.status, JSON.stringify(finished.json)).toBe(200);
    expect(finished.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "completed" }],
      refusal: null,
      rest: null,
    });
    expect(await correctionsOn(saleId)).toEqual([
      expect.objectContaining({ state: "filed", gross: 1000 }),
    ]);
  });

  it.each(["pending", "failed"] as const)(
    "the guest sees the reduced bill when the ordinary card refund is %s",
    async (state) => {
      const b = await tab(FIVE);
      const payment = await takeContribution(venue, b.billId, "34.00", { method: "card" });
      const answer = await cancelItemHttp(venue.db, venue.app, adminCookie, b.billId, 1, "1", {
        reasonId: voidReasonId,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      venue.card.scriptNextRefund(
        state === "pending"
          ? { made: false, answer: { kind: "uncertain", reason: "network" } }
          : { made: "failed", answer: "made" },
      );
      const result = await refundAsManager(venue, b.billId, payment, "18.50", { overpaid: true });
      expect(result.json).toMatchObject({ refund: { state } });
      const check = async (current: string) => {
        const guest = await guestBill(b);
        expect(guest.history?.total ?? guest.total).toBe("15.50");
        expect(guest.history?.payments).toMatchObject([
          {
            applied: "34.00",
            refunds: current === "failed" ? [] : [{ state: current, appliedAmount: "18.50" }],
          },
        ]);
      };
      await check(state);
      if (state === "pending") {
        const { id } = result.json.refund as { id: string };
        const retried = await send(
          venue.app,
          adminCookie,
          "POST",
          `/api/tender-refunds/${id}/retry`,
          {},
        );
        expect(retried.json).toMatchObject({ state: "completed" });
        await check("completed");
      }
    },
  );

  it.each(["pending", "failed"] as const)(
    "leaves only the extra to give back when the plain refund is %s",
    async (state) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
      const reader = await tenderOf(saleId, "card");
      recordsNeedChecking();
      const body = await giveBody(saleId, ask("goodwill", "18.50", { way: reader, extra: "3.00" }));
      expect(body.expected).toEqual([
        { kind: "refund", way: reader, amount: "18.50" },
        { kind: "extra", way: reader, amount: "3.00" },
      ]);
      venue.card.scriptNextRefund(
        state === "pending"
          ? { made: false, answer: { kind: "uncertain", reason: "network" } }
          : { made: "failed", answer: "made" },
      );
      const calls = cardCallsNow();

      const answer = await give(saleId, body);

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [refund] = await refundRowsOf(saleId);
      expect(refund).toMatchObject({ appliedAmount: 1850, tipAmount: 0, state });
      expect(answer.json).toMatchObject({
        parts: [
          { kind: "refund", state },
          { kind: "extra", state: "not_started" },
        ],
        refusal:
          state === "pending"
            ? null
            : {
                code: "give_back.refund_failed",
                params: { refundId: refund!.id, tenderId: reader },
              },
        rest: { purpose: "extra", amount: "3.00", extra: "0.00", way: reader },
        underWay: null,
      });
      expect(cardCallsSince(calls).refunds).toEqual(["18.50"]);
    },
  );

  it("leaves the goodwill to try again when the reader declines the extra", async () => {
    const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader, extra: "3.00" }));
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    const calls = cardCallsNow();

    const answer = await give(saleId, body);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [refund] = await refundRowsOf(saleId);
    expect(refund).toMatchObject({ appliedAmount: 0, tipAmount: 300, state: "failed" });
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", state: "failed" },
        { kind: "correction", state: "not_started" },
      ],
      refusal: {
        code: "give_back.refund_failed",
        params: { refundId: refund!.id, tenderId: reader },
      },
      underWay: null,
      rest: { purpose: "goodwill", amount: "10.00", extra: "0.00", way: reader },
    });
    expect(await correctionsOn(saleId)).toEqual([]);
    expect(cardCallsSince(calls).refunds).toEqual(["3.00"]);
  });

  it("discards the correction when the card company declines its leg, leaving nothing open, and says why", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }]);
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [leg] = await refundRowsOf(saleId);
    expect(leg).toMatchObject({ tenderId: reader, appliedAmount: 1000, state: "failed" });
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "0.00", left: "10.00", state: "failed" }],
      refusal: {
        code: "give_back.refund_failed",
        params: { refundId: leg!.id, tenderId: reader },
      },
      underWay: null,
      rest: null,
    });
    expect(await correctionsOn(saleId)).toEqual([
      expect.objectContaining({ state: "discarded", correctiveSaleId: null }),
    ]);
    const view = await read(saleId);
    expect(view.underWay).toBeNull();
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
  });

  it.each([
    ["a plain refund", true],
    ["a correction's leg", false],
  ])(
    "shows the card company's unavailable balance for %s only on the first answer",
    async (_part, plain) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [{ reader: "34.00" }]);
      const body = plain
        ? (await plainRefundForSale(saleId, "reader")).body
        : await giveBody(saleId, ask("goodwill", "10.00", { way: await tenderOf(saleId, "card") }));
      venue.card.scriptNextRefund({
        made: false,
        answer: {
          kind: "refused",
          documented: true,
          httpStatus: 409,
          reason: "provider_balance_unavailable",
        },
      });

      const first = await give(saleId, body);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(first.json).toMatchObject({
        parts: [{ state: "failed" }],
        refusal: { code: "give_back.refund_failed" },
        refusalReason: "provider_balance_unavailable",
      });
      const again = await give(saleId, body);
      expect(again.json).toMatchObject({ refusal: { code: "give_back.refund_failed" } });
      expect(again.json).not.toHaveProperty("refusalReason");
    },
  );

  it("keeps the extra given back when the box's time stops being confirmed before the leg, and refuses the rest with clock.unconfirmed", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    // As clock-unconfirmed-gate.test.ts stages it: the wait begins once the card company has
    // answered; here it begins only once that answer is recorded, before the next part.
    const extraDone = () =>
      venue.db.all<{ n: number }>(
        sql`select count(*) as n from refunds where submission_id = ${body.submissionIds.extra} and state = 'completed'`,
      )[0]!.n > 0;
    const holds = () => extraDone();
    const gated = venue.appWith({
      backend: gateSeatOnStartClock(venue.backend, holds),
      clockUnconfirmed: holds,
    });
    const calls = cardCallsNow();
    const answer = await give(saleId, body, adminCookie, gated);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "10.00", state: "not_started" },
      ],
      refusal: { code: "clock.unconfirmed", params: {} },
      underWay: null,
      rest: { purpose: "goodwill", amount: "10.00", extra: "0.00", way: reader },
    });
    expect(cardCallsSince(calls).refunds).toEqual(["3.00"]);
    expect(await correctionsOn(saleId)).toEqual([]);
    expect((await refundRowsOf(saleId)).map((row) => row.state)).toEqual(["completed"]);
  });

  it("answers a resend while the first part is pending with its state, sending and looking up nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const first = await give(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({ parts: [{ state: "pending" }, { state: "not_started" }] });
    const calls = cardCallsNow();
    const after = effects();
    expectRepeated(await give(saleId, body), first);
    expect(cardCallsSince(calls)).toEqual({ refunds: [], lookups: 0 });
    expect(effects()).toEqual(after);
    expect(await correctionsOn(saleId)).toEqual([]);
    expect((await refundRowsOf(saleId)).map((row) => row.state)).toEqual(["pending"]);
  });
});

describe("POST …/give-back on a card reader: fix round 1", () => {
  it("answers a resend while the first send is still running with no rest, so nothing goes back twice", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    const calls = cardCallsNow();
    const release = venue.card.holdNextRefund();
    const first = give(saleId, body);
    await vi.waitFor(() => expect(venue.card.refundCalls.length).toBe(calls.refunds + 1));
    const resent = await give(saleId, body);
    expect(resent.status, JSON.stringify(resent.json)).toBe(200);
    expect(resent.json).toMatchObject({
      parts: [{ state: "pending" }, { state: "not_started" }],
      rest: null,
      replayed: true,
    });
    release();
    expect((await first).json).toMatchObject({
      parts: [{ state: "completed" }, { state: "completed" }],
      rest: null,
    });
    const rest = (resent.json as { rest: GiveBackRequest | null }).rest;
    if (rest !== null) await give(saleId, await giveBody(saleId, rest));
    expect(cardCallsSince(calls).refunds).toEqual(["3.00", "10.00"]);
    expect((await correctionsOn(saleId)).map((row) => [row.state, row.gross])).toEqual([
      ["filed", 1000],
    ]);
  });

  it("answers a send planned before the same press started, and reached while it runs, as repeated", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }]);
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    const calls = cardCallsNow();
    const release = venue.card.holdNextRefund();
    let running: ReturnType<typeof give> | undefined;
    beforeReader.run = async () => {
      running = give(saleId, body);
      await vi.waitFor(() => expect(venue.card.refundCalls.length).toBe(calls.refunds + 1));
    };
    onTestFinished(() => {
      beforeReader.run = undefined;
    });

    const overtaken = await give(saleId, body).finally(release);

    expect(overtaken.status, JSON.stringify(overtaken.json)).toBe(200);
    expect(overtaken.json).toMatchObject({
      parts: [{ state: "pending" }],
      rest: null,
      replayed: true,
    });
    expect((await running!).json).toMatchObject({
      parts: [{ state: "completed" }],
      replayed: false,
    });
    expect(cardCallsSince(calls).refunds).toEqual(["10.00"]);
  });

  it("refuses submission.id_reused when another request reuses a reader press's ids, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("extra", "3.00", { way: reader }));
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "extra", state: "completed" }] });
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, {
        ...body,
        purpose: "goodwill",
        amount: "10.00",
        extra: "3.00",
        expected: [
          { kind: "extra", amount: "3.00", way: reader },
          { kind: "correction", amount: "10.00", way: reader, lineIds: [] },
        ],
      }),
      "submission.id_reused",
      before,
    );
  });

  it("checks the person's rights again for each part: removed after the extra, the leg is refused and the extra stays back", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const refunder = await signedInHolding(["payment.take", "sale.refund", "sale.rectify"], "9753");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    const answerOf = venue.card.sendRefund.bind(venue.card);
    const spy = vi.spyOn(venue.card, "sendRefund").mockImplementationOnce(async (query) => {
      const answered = await answerOf(query);
      await confineTo(venue.db, refunder.personId, []);
      return answered;
    });
    onTestFinished(() => spy.mockRestore());
    const answer = await give(saleId, body, refunder.cookie);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", state: "completed" },
        { kind: "correction", state: "not_started" },
      ],
      refusal: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(await correctionsOn(saleId)).toEqual([]);
    expect((await refundRowsOf(saleId)).map((row) => row.state)).toEqual(["completed"]);
  });

  it("answers the outcome, the correction under way, when discarding it after a declined leg is refused", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    discardFault.armed = true;
    onTestFinished(() => {
      discardFault.armed = false;
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", state: "completed" },
        { kind: "correction", state: "pending" },
      ],
      refusal: { code: "give_back.refund_failed" },
      underWay: { state: "open", gross: "10.00" },
      rest: null,
    });
    expect(discardFault.armed).toBe(false);
  });

  it.each([{ counted: false }, { counted: true }])(
    "keeps the correction as rest while the extra is pending (counted: $counted)",
    async ({ counted }) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
      const reader = await tenderOf(saleId, "card");
      const view = await read(saleId);
      const dish = lineOf(view, "Cheesecake").id;
      const portionCounts = counted ? { [dish]: 1 } : undefined;
      const allocation = counted ? { [dish]: { count: 1, cents: 600 } } : undefined;
      const body = await giveBody(
        saleId,
        ask("dishes", "6.00", { extra: "3.00", lineIds: [dish], way: reader, portionCounts }),
      );
      expect(body.expected).toEqual([
        { kind: "extra", amount: "3.00", way: reader },
        {
          kind: "correction",
          amount: "6.00",
          way: reader,
          lineIds: [dish],
          ...(allocation === undefined ? {} : { allocation }),
        },
      ]);
      venue.card.scriptNextRefund({
        made: false,
        answer: { kind: "uncertain", reason: "network" },
      });
      const calls = cardCallsNow();
      const answer = await give(saleId, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(answer.json).toMatchObject({
        parts: [
          { kind: "extra", amount: "3.00", state: "pending" },
          { kind: "correction", amount: "6.00", state: "not_started" },
        ],
        refusal: null,
        rest: {
          purpose: "dishes",
          lineIds: [dish],
          amount: "6.00",
          extra: "0.00",
          way: reader,
          ...(allocation === undefined ? {} : { allocation, portionCounts }),
        },
      });
      expect(cardCallsSince(calls).refunds).toEqual(["3.00"]);
      const refundId = (answer.json as { parts: { refundId: string }[] }).parts[0]!.refundId;
      const retried = await send(
        venue.app,
        adminCookie,
        "POST",
        `/api/tender-refunds/${refundId}/retry`,
        {},
      );
      expect(retried.json).toMatchObject({ state: "completed" });
      const rest = (answer.json as { rest: GiveBackRequest }).rest;
      if (counted) {
        const changed = await routePreview(saleId, {
          ...rest,
          allocation: { [dish]: { count: 1, cents: 599 } },
        });
        expect(changed).toMatchObject({ status: 409, json: { code: "give_back.changed" } });
      }
      const finished = await give(saleId, await giveBody(saleId, rest));
      expect(finished.json).toMatchObject({
        parts: [{ kind: "correction", amount: "6.00", state: "completed" }],
        rest: null,
      });
      expect(cardCallsSince(calls).refunds).toEqual(["3.00", "3.00", "6.00"]);
    },
  );
});

describe("POST …/give-back on a card reader: fix round 2", () => {
  it("refuses submission.id_reused when a reader press holding only a correction is resent as a cash press, writing nothing (P3)", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "20.00" }, { cash: "14.00" }]);
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    expect(body.expected).toEqual([
      { kind: "correction", amount: "10.00", way: reader, lineIds: [] },
    ]);
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, {
        ...body,
        way: "cash",
        expected: [{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }],
      }),
      "submission.id_reused",
      before,
    );
  });

  it("gives each part back once when the same press is sent twice at once (P5)", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { extra: "3.00", way: reader }));
    const calls = cardCallsNow();
    const release = venue.card.holdNextRefund();
    const both = Promise.all([give(saleId, body), give(saleId, body)]);
    await vi.waitFor(() => expect(venue.card.refundCalls.length).toBe(calls.refunds + 1));
    release();
    const answers = await both;
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    for (const answer of answers) {
      const rest = (answer.json as { rest: GiveBackRequest | null }).rest;
      if (rest !== null) await give(saleId, await giveBody(saleId, rest));
    }
    expect(cardCallsSince(calls).refunds).toEqual(["3.00", "10.00"]);
    expect((await correctionsOn(saleId)).map((row) => [row.state, row.gross])).toEqual([
      ["filed", 1000],
    ]);
  });

  it("requires payment.take for a plain reader refund on its retry (P6)", async () => {
    const { saleId, body } = await plainRefundBody("reader");
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const answer = await give(saleId, body);
    expect(answer.json).toMatchObject({ parts: [{ kind: "refund", state: "pending" }] });
    const refundId = (answer.json as { parts: { refundId: string }[] }).parts[0]!.refundId;
    const clerk = await signedInHolding([], "4826");
    const retried = await send(
      venue.app,
      clerk.cookie,
      "POST",
      `/api/tender-refunds/${refundId}/retry`,
      {},
    );
    expect(retried).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });
});

describe("POST …/give-back: resends checked against the press's own fields", () => {
  it("refuses a stale cancellation approval on a resend, writing nothing", async () => {
    const { saleId, body } = await plainRefundBody("cash");
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "refund", state: "completed" }] });
    const before = effects();
    expectRefusedUnwritten(
      await give(saleId, { ...body, fromCancel: [randomUUID()] }),
      "management.request_invalid",
      before,
    );
  });

  it("answers an extra-only resend in cash as its first send, writing nothing, and refuses its ids reused for goodwill plus the extra", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ reader: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, { ...ask("extra", "3.00", { way: card }), cashInstead: true })),
      override: supervisor(),
    };
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "extra", state: "completed" }] });
    const after = effects();
    expectRepeated(await give(saleId, body), first);
    expect(effects()).toEqual(after);
    expectRefusedUnwritten(
      await give(saleId, {
        ...body,
        purpose: "goodwill",
        amount: "10.00",
        extra: "3.00",
        expected: [
          { kind: "extra", amount: "3.00", way: card },
          { kind: "correction", amount: "10.00", way: card, lineIds: [] },
        ],
      }),
      "submission.id_reused",
      after,
    );
  });

  it("refuses a resend that changes both the correction amount and its expected part", async () => {
    const saleId = await pay(await tab(FIVE), [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    expect((await give(saleId, body)).status).toBe(200);
    const after = effects();

    const answer = await give(saleId, {
      ...body,
      amount: "9.00",
      expected: [{ ...body.expected[0], amount: "9.00" }],
    });

    expect(answer).toEqual({
      status: 409,
      json: {
        code: "submission.id_reused",
        params: { submissionId: body.submissionIds.correction },
      },
    });
    const insertedPart = await give(saleId, {
      ...body,
      extra: "1.00",
      expected: [{ kind: "extra", amount: "1.00", way: "cash" }, ...body.expected],
    });
    expect(insertedPart).toMatchObject({ status: 409, json: { code: "submission.id_reused" } });
    expect(effects()).toEqual(after);
  });

  it("answers an extra-only resend on a separate terminal as its first send, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }], "3.00");
    const card = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, ask("extra", "3.00", { way: card }))),
      manualConfirmed: true,
      override: supervisor(),
    };
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ parts: [{ kind: "extra", state: "completed" }] });
    const after = effects();
    expectRepeated(await give(saleId, body), first);
    expect(effects()).toEqual(after);
  });
});

describe("POST …/give-back: a resend after the reason is renamed", () => {
  /** A reason of its own, named once, so renaming it touches no other test. */
  async function ownReason(): Promise<{ id: string; name: string }> {
    const name = `Goodwill ${randomUUID().slice(0, 8)}`;
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, { ...REASONS.house, name, names: { en: name } }),
    );
    return { id: reason.id, name };
  }
  const rename = (id: string, name: string) =>
    inTx(venue, (tx) =>
      updateAdjustmentReason(tx, id, { ...REASONS.house, name, names: { en: name } }),
    );

  for (const [label, request, parts] of [
    ["the extra alone", ask("extra", "3.00"), [{ reader: "34.00", tip: "3.00" }]],
    ["a goodwill correction", ask("goodwill", "3.00"), [{ cash: "34.00" }]],
  ] as const)
    it(`answers an identical resend of ${label} in cash as its first send once the reason is renamed; refuses another reason while the first keeps its name, and another note after`, async () => {
      const b = await tab(FIVE);
      const saleId = await pay(b, parts);
      const reason = await ownReason();
      const other = await ownReason();
      const asked: GiveBackRequest =
        request.purpose === "extra"
          ? { ...request, way: await tenderOf(saleId, "card"), cashInstead: true }
          : request;
      const body = {
        ...(await giveBody(saleId, asked)),
        reasonId: reason.id,
        ...(request.purpose === "extra" ? { override: supervisor() } : {}),
      };
      const first = await give(saleId, body);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expectRepeated(await give(saleId, body), first);
      const after = effects();
      expectRefusedUnwritten(
        await give(saleId, { ...body, reasonId: other.id }),
        "submission.id_reused",
        after,
      );
      await rename(reason.id, `${reason.name} renamed`);
      expectRepeated(await give(saleId, body), first);
      expect(effects()).toEqual(after);
      expectRefusedUnwritten(
        await give(saleId, { ...body, note: "Too salty" }),
        "submission.id_reused",
        after,
      );
      expectRefusedUnwritten(
        await give(saleId, { ...body, note: null }),
        "submission.id_reused",
        after,
      );
    });
});

describe("the give-back answer: a cancellation", () => {
  const correctionPart = (answer: Awaited<ReturnType<typeof give>>) =>
    (answer.json as { parts: Record<string, unknown>[] }).parts.find(
      (part) => part.kind === "correction",
    );

  it("marks a correction that takes the receipt to zero, by what was written up to it, and not one that leaves money owing", async () => {
    const saleId = await pay(await tab(["Water"]), [{ cash: "3.00" }]);
    const part = await give(saleId, await giveBody(saleId, ask("goodwill", "1.00")));
    expect(part.status, JSON.stringify(part.json)).toBe(200);
    expect(correctionPart(part)).toMatchObject({ amount: "1.00", state: "completed" });
    expect(correctionPart(part)).not.toHaveProperty("cancellation");

    const rest = await give(saleId, await giveBody(saleId, ask("goodwill", "2.00")));
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(correctionPart(rest)).toMatchObject({
      amount: "2.00",
      state: "completed",
      cancellation: true,
    });
  });

  it("marks a whole receipt given back on a card", async () => {
    const saleId = await pay(await tab(["Water"]), [{ reader: "3.00" }]);
    const card = await tenderOf(saleId, "card");
    const whole = await give(
      saleId,
      await giveBody(saleId, ask("goodwill", "3.00", { way: card })),
    );
    expect(whole.status, JSON.stringify(whole.json)).toBe(200);
    expect(correctionPart(whole)).toMatchObject({ state: "completed", cancellation: true });
  });
});

describe("POST …/give-back on a bill reopened in place", () => {
  it("refuses, writing nothing", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ cash: "34.00" }]);
    const body = await giveBody(saleId, ask("goodwill", "5.00"));
    const reopened = await reopenInPlace(venue, b.billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const before = effects();

    const answer = await give(saleId, body);

    expectRefusedUnwritten(answer, "bill.reopened", before);
    expect(answer.status).toBe(409);
  });

  it("is not reached while money already back on a separate terminal waits to be filed: Reopen refuses, writing nothing, until the resend files the corrective, then starts from it", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "34.00" }]);
    const way = await tenderOf(saleId, "card");
    const body = {
      ...(await giveBody(saleId, ask("goodwill", "10.00", { way }))),
      manualConfirmed: true,
      override: supervisor(),
    };
    automaticFiling.refuse = true;
    onTestFinished(() => {
      automaticFiling.refuse = false;
    });
    const first = await give(saleId, body);
    expect(first.json).toMatchObject({ underWay: { state: "open", moneyBack: "10.00" } });
    automaticFiling.refuse = false;
    const billState = () =>
      venue.db.all<{ status: string; revision: number; reopenings: number }>(sql`
        select status, revision,
          (select count(*) from bill_reopenings where working_order_id = ${b.billId}) as reopenings
        from working_orders where id = ${b.billId}`)[0]!;
    const closed = billState();

    const refused = await reopenInPlace(venue, b.billId);

    expect(refused).toMatchObject({
      status: 409,
      json: { code: "invoice_correction.already_open", params: { saleId } },
    });
    expect(billState()).toEqual(closed);

    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const [correction] = await correctionsOn(saleId);
    expect(correction).toMatchObject({ state: "filed", correctiveSaleId: expect.any(String) });
    const reopened = await reopenInPlace(venue, b.billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(
      venue.db.all(sql`select reopened_version_id as version from bill_reopenings
        where working_order_id = ${b.billId}`),
    ).toEqual([{ version: correction!.correctiveSaleId }]);
  });
});

describe("POST …/give-back from two windows on one receipt (A2349)", () => {
  const paidWith = async (method: "cash" | "reader") => {
    const saleId = await pay(await tab(FIVE), [{ [method]: "34.00" } as Part]);
    return { saleId, way: method === "cash" ? "cash" : await tenderOf(saleId, "card") };
  };
  /** The refunds not declined on `saleId`, in cents. */
  const givenOn = async (saleId: string) =>
    (await refundRowsOf(saleId))
      .filter((row) => row.state !== "failed")
      .map((row) => row.appliedAmount + row.tipAmount);
  const changed = (saleId: string) => ({
    status: 409,
    json: { code: "give_back.changed", params: { saleId } },
  });
  const beforeNextReader = (run: () => Promise<void>) => {
    beforeReader.run = run;
    onTestFinished(() => {
      beforeReader.run = undefined;
    });
  };

  it.each([
    ["cash", "in turn"],
    ["cash", "at once"],
    ["reader", "in turn"],
  ] as const)(
    "gives 5.00 back once by %s, pressed %s, then again from a fresh window",
    async (method, when) => {
      const { saleId, way } = await paidWith(method);
      const request = ask("goodwill", "5.00", { way });
      const bodies = [await giveBody(saleId, request), await giveBody(saleId, request)];
      const before = effects();
      const calls = cardCallsNow();
      const answers =
        when === "at once"
          ? await Promise.all(bodies.map((body) => give(saleId, body)))
          : [await give(saleId, bodies[0]), await give(saleId, bodies[1])];
      const won = answers.findIndex((answer) => answer.status === 200);
      expect(answers[1 - won]).toEqual(changed(saleId));
      expect(await givenOn(saleId)).toEqual([500]);
      expect(effects().drawerJobs - before.drawerJobs).toBe(method === "cash" ? 1 : 0);
      expect(cardCallsSince(calls).refunds).toEqual(method === "cash" ? [] : ["5.00"]);

      expect((await give(saleId, await giveBody(saleId, request))).status).toBe(200);
      expect(await givenOn(saleId)).toEqual([500, 500]);
      expect((await give(saleId, bodies[won])).json).toMatchObject({
        parts: [{ kind: "correction", amount: "5.00", state: "completed" }],
      });
      expect(await givenOn(saleId)).toEqual([500, 500]);
    },
  );

  it("gives 5.00 of a dish back once", async () => {
    const { saleId } = await paidWith("cash");
    const request = ask("dishes", "5.00", {
      lineIds: [lineOf(await read(saleId), "Paella").id],
    });
    const bodies = [await giveBody(saleId, request), await giveBody(saleId, request)];
    expect((await give(saleId, bodies[0])).status).toBe(200);
    const before = effects();
    expect(await give(saleId, bodies[1])).toEqual(changed(saleId));
    expect(effects()).toEqual(before);
  });

  it("refuses a window opened before another's refund though its amount was previewed after", async () => {
    const { saleId } = await paidWith("cash");
    const refundsSeen = (await read(saleId)).refundIds;
    await gaveCash(saleId, ask("goodwill", "5.00"));
    const before = effects();
    const late = { ...(await giveBody(saleId, ask("goodwill", "5.00"))), refundsSeen };
    expect(await give(saleId, late)).toEqual(changed(saleId));
    expect(await give(saleId, { ...late, manualConfirmed: true })).toEqual(changed(saleId));
    expect(effects()).toEqual(before);
  });

  it.each(["goodwill", "extra"] as const)(
    "never asks the card for %s once another press finished after this one was planned",
    async (purpose) => {
      const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "4.00");
      const request = ask(purpose, "2.00", { way: await tenderOf(saleId, "card") });
      const [outer, inner] = [await giveBody(saleId, request), await giveBody(saleId, request)];
      const calls = cardCallsNow();
      beforeNextReader(async () => {
        expect((await give(saleId, inner)).status).toBe(200);
      });
      expect(await give(saleId, outer)).toEqual(changed(saleId));
      expect(await givenOn(saleId)).toEqual([200]);
      expect(cardCallsSince(calls).refunds).toEqual(["2.00"]);
    },
  );

  it("answers the same press when its other send and another person's refund finished after this one was planned", async () => {
    const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "4.00");
    const request = ask("extra", "2.00", { way: await tenderOf(saleId, "card") });
    const body = await giveBody(saleId, request);
    const calls = cardCallsNow();
    beforeNextReader(async () => {
      expect((await give(saleId, body)).status).toBe(200);
      expect((await give(saleId, await giveBody(saleId, request))).status).toBe(200);
    });
    expect(await give(saleId, body)).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "extra", state: "completed" }], refusal: null },
    });
    expect(cardCallsSince(calls).refunds).toEqual(["2.00", "2.00"]);
  });

  it.each(["its correction is open", "the clock is unconfirmed"])(
    "answers the same press when its other send finished after this one was planned and %s",
    async (since) => {
      const { saleId, way } = await paidWith("reader");
      const body = await giveBody(saleId, ask("goodwill", "5.00", { way }));
      const calls = cardCallsNow();
      let confirmed = true;
      const backend = gateSeatOnStartClock(venue.backend, () => !confirmed);
      beforeNextReader(async () => {
        venue.card.scriptNextRefund({
          made: false,
          answer: { kind: "uncertain", reason: "network" },
        });
        expect((await give(saleId, body)).status).toBe(200);
        confirmed = since !== "the clock is unconfirmed";
      });
      expect(await give(saleId, body, adminCookie, venue.appWith({ backend }))).toMatchObject({
        status: 200,
        json: { parts: [{ kind: "correction", state: "pending" }], refusal: null },
      });
      expect(cardCallsSince(calls).refunds).toEqual(["5.00"]);
    },
  );

  it.each(["another note", "another card"])(
    "refuses a press planned before another press finished under the same ids: %s",
    async (changed) => {
      const saleId = await pay(await tab(FIVE), [{ reader: "20.00" }, { reader: "14.00" }]);
      const [way, otherCard] = (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).map(
        (row) => row.tenderId,
      );
      const body = await giveBody(saleId, ask("goodwill", "5.00", { way: way! }));
      const other =
        changed === "another note"
          ? { note: "Too salty" }
          : { way: otherCard, expected: [{ ...body.expected[0], way: otherCard }] };
      const calls = cardCallsNow();
      beforeNextReader(async () => {
        expect((await give(saleId, body)).status).toBe(200);
      });
      expect(await give(saleId, { ...body, ...other })).toEqual({
        status: 409,
        json: { code: "submission.id_reused", params: { submissionId: body.submissionIds.refund } },
      });
      expect(cardCallsSince(calls).refunds).toEqual(["5.00"]);
    },
  );

  it("gives the rest of a stopped press with fresh ids and a list read after its first part completed", async () => {
    const saleId = await pay(await tab(FIVE), [{ reader: "34.00" }], "3.00");
    const way = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "5.00", { extra: "3.00", way }));
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const stopped = (await give(saleId, body)).json as unknown as GiveBackOutcome;
    expect(stopped.parts).toMatchObject([{ state: "pending" }, { state: "not_started" }]);
    const retry = `/api/tender-refunds/${stopped.parts[0]!.refundId}/retry`;
    expect((await send(venue.app, adminCookie, "POST", retry, {})).status).toBe(200);
    const calls = cardCallsNow();

    const rest = await giveBody(saleId, stopped.rest!);
    expect(await give(saleId, { ...rest, refundsSeen: body.refundsSeen })).toEqual(changed(saleId));
    expect(cardCallsSince(calls).refunds).toEqual([]);
    expect((await give(saleId, rest)).status).toBe(200);
    expect(cardCallsSince(calls).refunds).toEqual(["5.00"]);
    expect(await givenOn(saleId)).toEqual([300, 500]);
  });

  it("starts no later part of a press once another person refunded while its first part was at the card company", async () => {
    const saleId = await pay(
      await tab(FIVE),
      [{ reader: "20.00" }, { cash: "8.00" }, { reader: "6.00", tip: "1.00" }],
      "3.00",
    );
    const [way, otherCard] = (await inTx(venue, (tx) => readRefundableTenders(tx, saleId)))
      .filter((row) => row.method === "card")
      .map((row) => row.tenderId);
    const body = await giveBody(saleId, ask("goodwill", "5.00", { extra: "3.00", way: way! }));
    const calls = cardCallsNow();
    const release = venue.card.holdNextRefund();
    const first = give(saleId, body);
    await vi.waitFor(() => expect(cardCallsSince(calls).refunds).toEqual(["3.00"]));
    const other = await giveBody(saleId, ask("extra", "1.00", { way: otherCard! }));
    expect((await give(saleId, other)).status).toBe(200);
    release();
    const stopped = (await first).json as unknown as GiveBackOutcome;
    expect(stopped).toMatchObject({
      parts: [
        { kind: "extra", state: "completed" },
        { kind: "correction", state: "not_started" },
      ],
      refusal: changed(saleId).json,
    });
    expect(await givenOn(saleId)).toEqual([300, 100]);
    expect((await give(saleId, await giveBody(saleId, stopped.rest!))).status).toBe(200);
    expect(cardCallsSince(calls).refunds).toEqual(["3.00", "1.00", "5.00"]);
  });

  it("goes through when the other press was declined by the card company", async () => {
    const { saleId, way } = await paidWith("reader");
    const request = ask("goodwill", "5.00", { way });
    const bodies = [await giveBody(saleId, request), await giveBody(saleId, request)];
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    expect((await give(saleId, bodies[0])).json).toMatchObject({ parts: [{ state: "failed" }] });
    expect((await read(saleId)).refundIds).toEqual([]);
    expect((await give(saleId, bodies[1])).status).toBe(200);
    expect(await givenOn(saleId)).toEqual([500]);
  });

  it("records a second terminal payout, already made, after an emergency switch", async () => {
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const way = await tenderOf(saleId, "card");
    const prepare = async () => ({
      ...(await giveBody(saleId, ask("goodwill", "20.00", { way }))),
      manualConfirmed: true,
    });
    const first = await prepare();
    const second = await prepare();
    // The emergency source must not be the box shared with other tests.
    await takeOver(venue);
    expect((await give(saleId, first, adminCookie, venue.appWith({}))).status).toBe(200);
    await takeOver(venue, { scenario: "emergency" });
    const before = effects();
    const answer = await give(saleId, second, adminCookie, venue.appWith({}));
    expect(answer).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "refund", state: "completed", amount: "20.00" }], rest: null },
    });
    expect(await givenOn(saleId)).toEqual([2000, 2000]);
    expect(effects()).toEqual({ ...before, refunds: before.refunds + 1 });
  });

  it.each([
    ["20.00", "20.00", false],
    ["34.00", "20.00", false],
    ["4.00", "4.00", true],
  ] as const)(
    "records %s then %s on a separate terminal without a second correction (dish %s)",
    async (first, amount, dish) => {
      const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
      const way = await tenderOf(saleId, "card");
      const request = async (value: string) => ({
        ...(await giveBody(
          saleId,
          dish
            ? ask("dishes", value, { way, lineIds: [lineOf(await read(saleId), "Fritters").id] })
            : ask("goodwill", value, { way }),
        )),
        manualConfirmed: true,
      });
      const one = await request(first);
      const two = await request(amount);
      expect((await give(saleId, one)).status).toBe(200);
      const before = effects();
      expect(await give(saleId, { ...two, leftUnderWay: undefined })).toMatchObject({
        status: 400,
        json: { params: { field: "leftUnderWay" } },
      });
      const seen = (await read(saleId)).refundIds;
      const rejected = await give(saleId, { ...two, refundsSeen: seen });
      expect(rejected, JSON.stringify(rejected)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid" },
      });
      for (const invalid of ["34.01", "0.01"]) {
        expect(
          await give(saleId, {
            ...two,
            amount: invalid,
            expected: two.expected.map((part) => ({
              ...part,
              amount: invalid === "0.01" ? "1.00" : invalid,
            })),
          }),
        ).toMatchObject({ status: 400, json: { params: { field: "expected" } } });
      }
      expect(effects()).toEqual(before);
      const recorded = await give(saleId, two);
      expect(recorded).toMatchObject({
        status: 200,
        json: {
          parts: [{ kind: "refund", state: "completed", amount }],
          rest: null,
          replayed: false,
        },
      });
      expect(await givenOn(saleId)).toEqual([Number(first) * 100, Number(amount) * 100]);
      expect(await give(saleId, two)).toMatchObject({
        status: 200,
        json: { replayed: true, rest: null },
      });
      expect(await give(saleId, two, venue.cookie)).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted" },
      });
      for (const change of [
        { reasonId: randomUUID() },
        { amount: "1.00" },
        { way: randomUUID() },
        ...(dish ? [{ lineIds: [randomUUID()] }] : []),
        { note: "Different" },
        { returned: "1.00" },
        { leftUnderWay: "1.00" },
        { extra: "1.00" },
        { expected: [{ kind: "refund", amount, way }] },
      ])
        expect((await give(saleId, { ...two, ...change })).json).toMatchObject({
          code: "submission.id_reused",
        });
      expect(effects()).toEqual({ ...before, refunds: before.refunds + 1 });
    },
  );

  it.each([
    ["card", "14.00", "-6.00", "20.00", 2000, 0],
    ["close", "14.00", "-6.00", "20.00", 2000, 0],
    ["settle", "14.00", "-6.00", "20.00", 2000, 0],
    ["mixed", "30.00", "10.00", "20.00", 2000, 0],
    ["tip", "10.00", "-6.00", "16.00", 1600, 400],
    ["payment", "34.00", "-6.00", "40.00", 2000, 0],
  ] as const)(
    "keeps the money and the receipt separate after two terminal payouts (%s)",
    async (kind, total, received, outstanding, appliedAmount, tipAmount) => {
      const b = await tab(
        kind === "tip"
          ? FIVE.filter((name) => name !== "Fritters")
          : kind === "mixed"
            ? [...FIVE, ["Fritters", "4"]]
            : FIVE,
      );
      const saleId = await pay(
        b,
        kind === "mixed"
          ? [{ card: "34.00" }, { cash: "16.00" }]
          : kind === "tip"
            ? [{ card: "30.00", tip: "4.00" }]
            : [{ card: "34.00" }],
      );
      const way = await tenderOf(saleId, "card");
      const prepare = async () => ({
        ...(await giveBody(saleId, ask("goodwill", "20.00", { way }))),
        manualConfirmed: true,
      });
      const two = await prepare();
      const check = kind === "payment" ? recordsNeedChecking() : undefined;
      expect((await give(saleId, await prepare())).status).toBe(200);
      check?.mockRestore();
      const before = effects();
      expect(await give(saleId, two)).toMatchObject({ status: 200, json: { paymentOnly: true } });
      expect(effects()).toEqual({ ...before, refunds: before.refunds + 1 });
      expect(await refundRowsOf(saleId)).toContainEqual(
        expect.objectContaining({ appliedAmount, tipAmount, state: "completed" }),
      );
      const balance = () => inTx(venue, (tx) => readBillBalance(tx, b.billId, { now: null }));
      expect(await balance()).toMatchObject({ total, received, outstanding });
      await raiseExcessRefunds(venue.db, new Date());
      expect(await inTx(venue, listOpenIncidents)).toContainEqual(
        expect.objectContaining({
          code: "bill.excess_refund",
          params: expect.objectContaining({ orderId: b.billId, amount: "6.00" }),
        }),
      );
      if (kind === "card") {
        expect(await reopenInPlace(venue, b.billId, { cookie: adminCookie })).toMatchObject({
          status: 200,
        });
        expect(await balance()).toMatchObject({ total: "34.00", received: "14.00", outstanding });
      }
      if (kind === "close") {
        await inTx(venue, (tx) =>
          leaveOwing(tx, { clock: venue.clock }, closeOfDayConfig(venue.cfg), b.billId, []),
        );
        expect(
          venue.db.all(
            sql`select amount from unpaid_departures where working_order_id = ${b.billId}`,
          ),
        ).toEqual([{ amount: 2000 }]);
      }
      if (kind === "settle") {
        expect(await reopenInPlace(venue, b.billId, { cookie: adminCookie })).toMatchObject({
          status: 200,
        });
        await pay(b, [{ cash: "20.00" }]);
        expect(await balance()).toMatchObject({ total, received: "14.00", outstanding: "0.00" });
        expect(effects().sales).toBe(before.sales);
      }
    },
  );

  it.each([true, false])(
    "honours the tip paid back on the terminal (with dish %s)",
    async (dish) => {
      const b = await tab(FIVE);
      const saleId = await pay(b, [{ card: "34.00" }], "4.00");
      const way = await tenderOf(saleId, "card");
      const lineIds = [lineOf(await read(saleId), "Fritters").id];
      const first = await giveBody(
        saleId,
        dish ? ask("dishes", "4.00", { way, lineIds }) : ask("extra", "1.00", { way }),
      );
      const second = await giveBody(
        saleId,
        dish
          ? ask("dishes", "4.00", { way, lineIds, extra: "4.00" })
          : ask("extra", "4.00", { way }),
      );
      expect(
        (await give(saleId, { ...first, manualConfirmed: true, override: supervisor() })).status,
      ).toBe(200);
      expect(
        await give(saleId, { ...second, manualConfirmed: true, override: supervisor() }),
      ).toMatchObject({ status: 200, json: { paymentOnly: true } });
      expect(await refundRowsOf(saleId)).toContainEqual(
        expect.objectContaining({ appliedAmount: dish ? 400 : 100, tipAmount: dish ? 400 : 300 }),
      );
      expect(await inTx(venue, (tx) => readBillBalance(tx, b.billId, { now: null }))).toMatchObject(
        { outstanding: dish ? "4.00" : "1.00" },
      );
    },
  );

  it.each([false, true])(
    "records the terminal payout when a return changes the correction (used %s)",
    async (used) => {
      const saleId = await pay(await tab(FIVE), [{ card: "20.00" }, { reader: "14.00" }]);
      const cards = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
      const way = cards.find((row) => row.manual)!.tenderId;
      const reader = cards.find((row) => !row.manual)!.tenderId;
      const body = await giveBody(saleId, ask("goodwill", "10.00", { way }));
      await inTx(venue, async (tx) => {
        const payment = (await capturesFor(tx, saleId, [reader])).get(reader)!;
        const now = new Date();
        await storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment.id, [
          { amount: decimal("10.00"), at: now, providerRefundRef: "other" },
        ]);
      });
      if (used) {
        const prepared = await giveBody(saleId, ask("goodwill", "25.00", { way }));
        expect(await routePreview(saleId, ask("goodwill", "25.00", { way }))).toMatchObject({
          json: { returned: "10.00", leftUnderWay: "0.00" },
        });
        const correction = await giveBody(saleId, ask("goodwill", "10.00", { way }));
        expect((await give(saleId, { ...correction, returned: "10.00" })).status).toBe(200);
        expect(
          await give(saleId, {
            ...prepared,
            returned: "10.00",
            leftUnderWay: "10.00",
            manualConfirmed: true,
          }),
        ).toMatchObject({ status: 200, json: { paymentOnly: true } });
        expect(await givenOn(saleId)).toEqual([1000, 1500]);
        return;
      }
      expect(await give(saleId, { ...body, manualConfirmed: true })).toMatchObject({
        status: 200,
        json: { paymentOnly: true },
      });
      expect(await givenOn(saleId)).toEqual([1000, 1000]);
    },
  );

  it("requires the amount left under way even when the whole terminal payout fits", async () => {
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const way = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "5.00", { way }));
    expect(
      await give(saleId, { ...body, manualConfirmed: true, leftUnderWay: undefined }),
    ).toMatchObject({
      status: 400,
      json: { params: { field: "leftUnderWay" } },
    });
  });

  it("never sends a confirmed terminal payout to a connected reader", async () => {
    const { saleId, way } = await paidWith("reader");
    const body = await giveBody(saleId, ask("goodwill", "5.00", { way }));
    const calls = cardCallsNow();
    const result = await give(saleId, { ...body, manualConfirmed: true });
    expect(cardCallsSince(calls).refunds).toEqual([]);
    expect(result.status).toBe(400);
  });

  it("records a confirmed payout while a different card is waiting", async () => {
    const saleId = await pay(await tab(FIVE), [{ card: "20.00" }, { reader: "14.00" }]);
    const cards = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const way = cards.find((row) => row.manual)!.tenderId;
    const reader = cards.find((row) => !row.manual)!.tenderId;
    const body = await giveBody(saleId, ask("goodwill", "20.00", { way }));
    const other = await giveBody(saleId, ask("goodwill", "14.00", { way: reader }));
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    expect((await give(saleId, other)).json).toMatchObject({ parts: [{ state: "pending" }] });
    const before = effects();
    const confirmed = { ...body, manualConfirmed: true };
    expect((await give(saleId, confirmed, venue.cookie)).status).toBe(403);
    expect(effects()).toEqual(before);
    expect(
      await give(saleId, { ...confirmed, override: supervisor() }, venue.cookie),
    ).toMatchObject({ status: 200, json: { paymentOnly: true } });
    expect(await givenOn(saleId)).toEqual([1400, 2000]);
  });

  it("keeps the open correction at its own payout when a different terminal records the rest", async () => {
    const b = await tab(FIVE);
    const saleId = await pay(b, [{ card: "20.00" }, { card: "14.00" }]);
    const cards = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const prepare = async (room: string, amount: string) => ({
      ...(await giveBody(
        saleId,
        ask("goodwill", amount, { way: cards.find((c) => c.appliedRemaining === room)!.tenderId }),
      )),
      manualConfirmed: true,
    });
    const first = await prepare("20.00", "30.00");
    const second = await prepare("14.00", "14.00");
    expect((await give(saleId, first)).status).toBe(200);
    expect(await give(saleId, second)).toMatchObject({ status: 200, json: { paymentOnly: true } });
    const { underWay } = await read(saleId);
    expect(underWay).toMatchObject({
      moneyBack: "20.00",
      left: "10.00",
      fileNow: { gross: "20.00" },
    });
    const file = underWay!.fileNow!;
    if (!("vatBreakdown" in file)) throw new Error("Expected an available corrective");
    const filed = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${underWay!.id}/file`,
      { expectedSplit: file.vatBreakdown },
    );
    expect(filed.json).toMatchObject({ state: "filed", moneyBack: "20.00" });
    expect(await inTx(venue, (tx) => readBillBalance(tx, b.billId, { now: null }))).toMatchObject({
      total: "14.00",
      outstanding: "14.00",
    });
  });

  it("keeps a dish payout when a payment-only refund left enough on the card", async () => {
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const way = await tenderOf(saleId, "card");
    const dish = await giveBody(
      saleId,
      ask("dishes", "4.00", { way, lineIds: [lineOf(await read(saleId), "Fritters").id] }),
    );
    const check = recordsNeedChecking();
    expect(
      (
        await give(saleId, {
          ...(await giveBody(saleId, ask("goodwill", "4.00", { way }))),
          manualConfirmed: true,
        })
      ).status,
    ).toBe(200);
    check.mockRestore();
    expect((await give(saleId, { ...dish, manualConfirmed: true })).json).toMatchObject({
      parts: [{ kind: "correction", state: "completed" }],
    });
    expect(await givenOn(saleId)).toEqual([400, 400]);
  });

  it("records both refunds already made on a separate terminal", async () => {
    const saleId = await pay(await tab(FIVE), [{ card: "34.00" }]);
    const request = ask("goodwill", "5.00", { way: await tenderOf(saleId, "card") });
    const bodies = [await giveBody(saleId, request), await giveBody(saleId, request)];
    for (const body of bodies)
      expect((await give(saleId, { ...body, manualConfirmed: true })).status).toBe(200);
    expect(await givenOn(saleId)).toEqual([500, 500]);
  });

  it("refuses a press whose refundsSeen is missing or not a list of ids", async () => {
    const { saleId } = await paidWith("cash");
    const body = await giveBody(saleId, ask("goodwill", "5.00"));
    const before = effects();
    for (const refundsSeen of [undefined, null, randomUUID(), [1], ["not an id"]])
      expect(await give(saleId, { ...body, refundsSeen })).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "refundsSeen" } },
      });
    expect(effects()).toEqual(before);
  });
});
