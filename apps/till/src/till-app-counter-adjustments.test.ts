import { chooseCounterDining } from "../test/bill-pay-app.js";
import { navigate } from "../test/floor-navigation.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { sheetRefusal } from "./widgets/test-helpers.js";
import { appRefusal, appText } from "../test/order-refusal.js";
import { invoiceDeliveryShown, invoiceScreen } from "../test/invoice-screen.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { pressBack, reopenSentOrder } from "../test/window-back.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { WtStepSheet } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { tabbables } from "@waitron/ui/src/tabbable.js";
import { endSlideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { offer as menuOffer, unit } from "../test/allergy-app-fixture.js";
import { bill as setMenuBill } from "../test/set-menu-widgets.js";
import { productUnit } from "./widgets/product-name.js";
import {
  floorPartyBills,
  chooseCounterInvoice,
  cleanupWidgets,
  counterInvoiceAction,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  servedMenus,
  tokenColour,
  tokenLength,
  discountKindRadio,
  discountSheet as sheet,
  tapDiscountKind,
} from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import {
  addDecimal,
  decimal,
  formatMoney,
  multiplyDecimal,
  toScale,
  type PendingDiscountView,
} from "@waitron/shared";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { es } from "./i18n/strings.js";
import { galicianKitchen } from "./i18n/strings/kitchen.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillBasket } from "./widgets/basket.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import type { TillExtraCancelSheet } from "./widgets/extra-cancel-sheet.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { HeldOrder, HeldOrderSummary } from "./api/orders-api.js";
import type { AdjustmentPreview, AdjustmentReason, TillSaleResult } from "./api/payments-api.js";
import type { TabLine, TabLines } from "./api/kitchen-api.js";
import type { TillProduct, ZoneOffers } from "./api/menu-api.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import {
  approvalIn,
  chooseApprover,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";

// Discount…, Discount the bill and Cancel on a stored counter order, through the app: the dialog is the
// table's, and after an answer the basket is loaded again from the server (B11c).

const formFactor = "pos" as const;

const till = {
  locale: "en",
  invoiceLocale: "es-ES",
  venueName: "Bar Pepe",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [] as { id: string; name: string; displayOrder: number }[],
  cardProvider: "none" as const,
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  formFactor: formFactor,
  capabilities: ["print-receipt", "take-orders"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [],
};

const offers: ZoneOffers = {
  service: {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    keepOpen: null,
    closedZoneName: null,
  },
  context: {
    dining: null,
    departmentName: "Restaurant",
    zoneId: "zone-counter",
    departmentId: "department-default",
    serviceMode: "prepay",
  },
  defaultMenuId: null,
  menus: servedMenus([{ id: "cat-default", name: "Menu", isDefault: true, versionId: "v1" }], []),
  offers: [],
};

const product = (id: string, name: string, unitPrice: string): TillProduct => ({
  id,
  menuItemId: `mi-${id}`,
  menuId: "cat-default",
  name,
  pricingUnit: "each",
  unitPrice,
  category: null,
  allergens: null,
});

const tabLine = (over: Partial<TabLine> & Pick<TabLine, "id" | "lineNo">): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  productId: null,
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "1.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

function heldOrder(
  revision: number,
  draughtBeerPrice = "2.50",
  draughtBeerQuantity = "1.000",
): HeldOrder {
  return {
    zoneId: null,
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    kitchenNote: {
      scope: { workingOrderId: "wo-9" },
      note: null,
      revision: 0,
      ownerRevision: revision,
    },
    id: "wo-9",
    expectedEdit: null,
    orderNumber: 12,
    invoiceType: "F2",
    label: "Table 4",
    revision,
    total: toScale(
      addDecimal(
        decimal("6.00"),
        multiplyDecimal(decimal(draughtBeerPrice), decimal(draughtBeerQuantity)),
      ),
      2,
    ),
    lines: [
      {
        workingOrderLineId: "l-1",
        productId: "croquetas",
        quantity: "1.000",
        product: product("croquetas", "Croquettes", "6.00"),
      },
      {
        workingOrderLineId: "l-2",
        productId: "cana",
        quantity: draughtBeerQuantity,
        product: product("cana", "Beer", draughtBeerPrice),
      },
    ],
  };
}

function listing(
  revision: number,
  draughtBeerPrice = "2.50",
  draughtBeerQuantity = "1.000",
): TabLines {
  return {
    receiptTradingName: null,
    revision,
    lines: [
      tabLine({
        id: "l-1",
        lineNo: 1,
        name: "Croquettes",
        productId: "croquetas",
        unitPriceGross: "6.00",
        sentAt: "2026-09-30T09:00:00.000Z",
        firedAt: "2026-09-30T09:00:00.000Z",
        state: "queued",
      }),
      tabLine({
        id: "l-2",
        lineNo: 2,
        name: "Beer",
        productId: "cana",
        quantity: draughtBeerQuantity,
        unitPriceGross: draughtBeerPrice,
        ...(draughtBeerPrice === "2.50" ? {} : { listUnitPriceGross: "2.50" }),
      }),
    ],
  };
}

/** Sends wo-9's Croquettes (l-1) to the kitchen with a €1.00 Cheese extra, line l-extra. */
function withCheese(held: HeldOrder, listed: TabLines): void {
  held.lines[0]!.product!.offeredModifiers = [
    {
      kind: "extras",
      id: "extras",
      name: "Extras",
      customerName: { en: "Customer extras" },
      kitchenName: "Kitchen extras",
      minPicks: 0,
      maxPicks: null,
      items: [
        {
          productId: "cheese",
          name: "Cheese",
          customerName: { en: "Customer cheese" },
          kitchenName: "Kitchen cheese",
          presentation: {
            name: "Cheese",
            customerName: { en: "Customer cheese" },
            kitchenName: "Kitchen cheese",
            variantName: null,
            variantCustomerName: null,
            variantKitchenName: null,
          },
          portion: "1",
          unit,
          price: "1.00",
          maxQuantity: null,
          preselected: false,
          addAllergens: null,
          suitableFor: [],
        },
      ],
    },
  ];
  held.lines[0]!.extras = [
    {
      productId: "cheese",
      name: "Cheese",
      descriptions: { en: "Customer cheese" },
      kitchenName: "Kitchen cheese",
      price: "1.00",
      quantity: 1,
      listId: "extras",
    },
  ];
  listed.lines[0]!.sentAt = "2026-11-07T12:00:00.000Z";
  listed.lines[0]!.state = "queued";
  listed.lines.push(
    tabLine({
      id: "l-extra",
      lineNo: 3,
      parentLineNo: 1,
      listId: "extras",
      name: "Cheese",
      productId: "cheese",
    }),
  );
}

const complaint: AdjustmentReason = {
  id: "r-complaint",
  name: "Complaint",
  kind: "comp",
  actions: ["comp", "discount_percent"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
};
const mistake: AdjustmentReason = {
  id: "r-mistake",
  name: "Mistake",
  kind: "void",
  actions: ["cancel"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
};

const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
  reduction: "2.50",
  nominalValue: "2.50",
  billTotal: { before: over.reduction ?? "2.50", after: "0.00" },
  needsApproval: null,
  lines: [],
  ...over,
});

let api: TillApi;

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, [])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
    listZoneOffers: vi.fn().mockResolvedValue(offers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    logout: vi.fn().mockResolvedValue(undefined),
    retrieveWorkingOrder: vi
      .fn()
      .mockResolvedValueOnce(heldOrder(4))
      .mockResolvedValue(heldOrder(5, "0.00")),
    getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(listing(5, "0.00")),
    listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
    listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    previewAdjustment: vi.fn().mockResolvedValue(preview()),
    applyAdjustment: vi
      .fn()
      .mockResolvedValue({ adjustmentIds: ["a-1"], revision: 5, party: null }),
    ...overrides,
  } as unknown as TillApi;
}

async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen");
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const basket = (el: TillApp) => counter(el).shadowRoot!.querySelector<TillBasket>("till-basket")!;
const inBasket = (el: TillApp, selector: string) =>
  basket(el).shadowRoot!.querySelector<HTMLElement>(selector);
const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
const banner = (el: TillApp) => appRefusal(el);
const approval = (el: TillApp) => approvalIn(el);

async function press(el: TillApp, target: HTMLElement): Promise<void> {
  target.click();
  await flush(el);
}

async function openedDiscount(el: TillApp, index: number): Promise<HTMLElement | null> {
  const row = inBasket(el, `[data-draft-row="${index}"]`);
  if (row !== null && row.getAttribute("aria-expanded") !== "true") await press(el, row);
  return (
    basket(el).querySelector<HTMLElement>(`[data-comp-line="${index}"]`) ??
    inBasket(el, `[data-comp-line="${index}"]`)
  );
}

async function pressIncrease(el: TillApp, index = 0): Promise<void> {
  const row = inBasket(el, `[data-draft-row="${index}"]`);
  if (row === null) {
    const entry = basket(el).shadowRoot!.querySelectorAll(".entry")[index]!;
    await press(el, entry.querySelector<HTMLElement>(".step-inc")!);
    return;
  }
  if (row.getAttribute("aria-expanded") !== "true") await press(el, row);
  const stepper = basket(el).querySelector(`wt-stepper`);
  if (stepper) {
    await stepper.updateComplete;
    await press(el, stepper.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="1"]')!);
  } else expect((row as HTMLButtonElement).disabled).toBe(true);
}

async function counterMoveAction(el: TillApp): Promise<HTMLElement | null> {
  basket(el).openLineDetails(counter(el).store.lines[0]!);
  await flush(el);
  return inBasket(el, '[data-move-station="0"]');
}

async function openCounterMove(el: TillApp): Promise<void> {
  (await counterMoveAction(el))!.click();
  await flush(el);
}

function counterCancellationRead(revision = 4) {
  const context = {
    billStatus: "open",
    stage: "not_started",
    components: [
      {
        id: "ticket-1",
        lineId: "l-1",
        state: "queued",
        firedAt: "2026-09-30T09:00:00.000Z",
        requestedAt: null,
        stationId: "kitchen",
        quantity: "2.000",
        kitchenQuantity: "2.000",
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  };
  return { billId: "wo-9", billRevision: 4, revision, context };
}

/** A device with tables as well as counters that starts on the Floor. */
const floorFirstZones = {
  ...deviceZonesFixture(["zone-counter"], ["zone-room"]),
  startingZoneId: "zone-room",
};

/** Signs in and retrieves the stored order wo-9 into the counter's basket. `automaticZone` selects
 * the counter zone without the counter floor first, as the till's automatic zone choice does; with
 * the floor shown, the floor reads the parked list itself and would hide whether the till's own
 * refresh ran. `fromFloor`: on a device with tables that starts on the Floor, the counter zone is
 * chosen from the zone menu once the Floor shows. */
async function retrieved(
  overrides: Record<string, unknown> = {},
  { automaticZone = false, fromFloor = false } = {},
): Promise<TillApp> {
  api = stubApi(
    fromFloor
      ? { getDeviceZones: vi.fn().mockResolvedValue(floorFirstZones), ...overrides }
      : overrides,
  );
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  if (fromFloor) expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
  if (automaticZone || fromFloor) {
    emit(shell(el), "counter-zone-selected", { zoneId: "zone-counter" });
    await flush(el);
  }
  emit(counter(el), "retrieve-order", { id: "wo-9" });
  await flush(el);
  return el;
}

async function placeCounter(overrides: Record<string, unknown> = {}): Promise<TillApp> {
  const available = heldOrder(4).lines.map((line) => {
    const item = line.product!;
    return {
      ...menuOffer(item.menuItemId!, item.name),
      menuId: item.menuId!,
      productId: item.id,
      unitPrice: item.unitPrice,
      grossPrice: item.unitPrice,
      unit: productUnit(item),
    };
  });
  const menu: ZoneOffers = {
    ...offers,
    context: { ...offers.context, serviceMode: "ticket_then_pay" },
    menus: servedMenus(
      [{ id: "cat-default", name: "Menu", isDefault: true, versionId: "v1" }],
      available,
    ),
    offers: available,
  };
  return retrieved({
    getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
    listZoneOffers: vi.fn().mockResolvedValue(menu),
    ...overrides,
  });
}

const parkedCounterRow = {
  zoneId: null,
  id: "wo-9",
  orderNumber: 12,
  items: [],
  label: "Table 4",
  counter: true,
  counts: { ordered: 0, unsent: 0, held: 0, waiting: 0, ready: 0 },
  total: "8.50",
  outstanding: "8.50",
  hasPayments: false,
  partyId: null,
  billNumber: null,
  billName: null,
  openedAt: "2026-11-07T12:00:00.000Z",
  signals: [],
};

/** What the box answers when a cancel closes Counter order wo-9, part-paid in cash. */
const partPaidReceipt: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  issuer: { venueName: "Filed venue", nif: "B12345678" },
  orderLabel: "Table 4",
  orderNumber: 12,
  invoiceType: "F2",
  invoiceNumber: "F/12",
  issuedAt: "2026-10-17T11:00:00.000Z",
  total: "2.50",
  vatBreakdown: [],
  lines: [{ descriptions: { en: "Beer" }, quantity: "1", gross: "2.50" }],
  tender: { method: "cash", change: "0.00" },
  qr: "",
};

const documents = (el: TillApp) =>
  el.shadowRoot!.querySelectorAll("till-settlement-document-dialog");
const inDocument = (el: TillApp, selector: string) =>
  documents(el)[0]!.shadowRoot!.querySelector<HTMLElement>(selector);

const inSheet = (el: TillApp, selector: string) =>
  sheet(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
async function tapSheet(el: TillApp, selector: string): Promise<void> {
  await expect.poll(() => inSheet(el, selector), { message: selector }).not.toBeNull();
  pastEarlyPress();
  await userEvent.click(inSheet(el, selector)!);
  await flush(el);
  await sheet(el)?.updateComplete;
}
/** Steps the Discount sheet's How many to `count` with its − and + buttons. */
async function sheetCount(el: TillApp, count: number): Promise<void> {
  await expect.poll(() => inSheet(el, "wt-count-row")).not.toBeNull();
  const row = inSheet(el, "wt-count-row") as HTMLElement & { value: number };
  const stepper = row.shadowRoot!.querySelector("wt-stepper")!;
  await stepper.updateComplete;
  while (row.value !== count) {
    const step = row.value > count ? "-1" : "1";
    await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>(`[data-step="${step}"]`)!);
    await flush(el);
  }
}
/** The Discount sheet's button, once the box's preview has answered. */
async function confirmSheet(el: TillApp): Promise<HTMLElement> {
  await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
  await expect.poll(() => sheet(el)!.busy).toBe(false);
  pastEarlyPress();
  return inSheet(el, "[data-discount-confirm]")!;
}

/** Chooses the reason named `name` in the Discount sheet. */
async function chooseReason(el: TillApp, name: string): Promise<void> {
  await sheet(el)!.updateComplete;
  const row = [...sheet(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-reason]")].find(
    (candidate) => candidate.getAttribute("label") === name,
  )!;
  await press(el, row);
  await sheet(el)?.updateComplete;
}

/** Opens the Discount sheet on the beer and chooses Complaint, which previews Free. */
async function previewComp(el: TillApp): Promise<void> {
  await press(el, (await openedDiscount(el, 1))!);
  await expect.poll(() => sheet(el)).not.toBeNull();
  await chooseReason(el, "Complaint");
}

const ask = {
  expectedEdit: null,
  expectedRevision: 4,
  lineId: "l-2",
  reasonId: "r-complaint",
  action: "comp",
  note: null,
};

const applied = () =>
  vi.mocked(api.applyAdjustment).mock.calls.map(([orderId, command]) => ({ orderId, command }));

async function pinPad(el: TillApp, digits: string): Promise<void> {
  const override = approval(el)!;
  await chooseApprover(override, "m-1");
  await typeApproverPin(override, digits);
  await press(el, override.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const focused = () => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
};
const holds = (host: Node, node: Node | null) => {
  for (let at = node; at; at = at.parentNode ?? (at instanceof ShadowRoot ? at.host : null))
    if (at === host) return true;
  return false;
};
const frames = async () => {
  for (let i = 0; i < 2; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const offered = (el: TillApp) =>
  basket(el).shadowRoot!.querySelectorAll(
    "[data-cancel-line], [data-comp-line], [data-discount-bill]",
  ).length;

const stations = [
  {
    id: "bar",
    name: "Bar",
    displayOrder: 1,
    isDefault: false,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "open" as const,
  },
  {
    id: "grill",
    name: "Grill",
    displayOrder: 2,
    isDefault: true,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "default" as const,
  },
];

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

function emitMakeAt(el: TillApp, index: number): void {
  expect(inBasket(el, "[data-make-at]")).toBeNull();
  emit(basket(el), "open-make-at", index);
}

describe("till-app: counter station choice", () => {
  it("lets a new basket choose Make at while the held basket's station read still hangs", async () => {
    const oldRead = deferred<typeof stations>();
    const el = await retrieved({ listStations: vi.fn().mockResolvedValue(stations) });
    vi.mocked(api.listStations).mockImplementationOnce(() => oldRead.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(counter(el), "park-order", {});
    await flush(el);
    expect(counter(el).store.lineCount).toBe(0);
    counter(el).store.addProduct(product("new-cana", "New beer", "2.50"), "1");
    await flush(el);
    emitMakeAt(el, 0);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog");
    expect(chooser?.getAttribute("mode")).toBe("make-at");
    oldRead.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    emit(chooser!, "station-chosen", { stationId: "bar" });
    await flush(el);
    expect(counter(el).store.lines[0]!.makeAt).toBe("bar");
  });

  it("does not show a delayed Make at dialog after switching to the Floor tab", async () => {
    const read = deferred<typeof stations>();
    const floorFormFactor = "pos" as const;
    const el = await retrieved({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: floorFormFactor }),
      listStations: vi.fn().mockResolvedValue(stations),
    });
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    read.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
  });

  it("does not show a delayed counter Move dialog after switching to the Floor tab", async () => {
    const read = deferred<typeof stations>();
    const floorFormFactor = "pos" as const;
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: floorFormFactor }),
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
    });
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    await openCounterMove(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "screen-select", { screen: "floor" });
    read.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
  });

  it("does not show a delayed Make at dialog after opening Schedule", async () => {
    const read = deferred<typeof stations>();
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["show-schedule"] }),
    });
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(counter(el), "show-schedule");
    read.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
  });

  it("lets the next operator open Make at while the previous session's read still hangs", async () => {
    const oldRead = deferred<typeof stations>();
    const el = await retrieved({ listStations: vi.fn().mockResolvedValue(stations) });
    vi.mocked(api.listStations).mockImplementationOnce(() => oldRead.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(counter(el), "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", {
      personId: "p2",
      displayName: "Diego",
      permissions: [],
      canConfigureTill: false,
    });
    await flush(el);
    emitMakeAt(el, 1);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog");
    expect(chooser?.getAttribute("mode")).toBe("make-at");
    oldRead.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    emit(chooser!, "station-chosen", { stationId: "bar" });
    await flush(el);
    expect(counter(el).store.lines[1]!.makeAt).toBe("bar");
  });

  it("drops Make at when table navigation overtakes its station read", async () => {
    const read = deferred<typeof stations>();
    const seating = deferred<{ tabId: string; partyId: string; revision: number }>();
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      seatTable: vi.fn(() => seating.promise),
    });
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(counter(el), "open-table", { tableId: "t-1", seated: false, guestCount: 2 });
    read.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
  });

  it("allows a table Move after table navigation overtakes a pending Make at", async () => {
    const read = deferred<typeof stations>();
    const seating = deferred<{ tabId: string; partyId: string; revision: number }>();
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      seatTable: vi.fn(() => seating.promise),
      listDrafts: vi.fn().mockResolvedValue({
        drafts: [],
        billEdits: [
          {
            billId: "table-order",
            editorId: null,
            editorName: null,
            editorVersion: 0,
            draftId: null,
            draftRevision: null,
          },
        ],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 1,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      getPartyBills: floorPartyBills(),
    });
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    emitMakeAt(el, 1);
    await flush(el);
    emit(counter(el), "open-table", { tableId: "t-1", seated: false, guestCount: 2 });
    seating.resolve({ tabId: "table-order", partyId: "party-1", revision: 1 });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-table-order-screen")!, "move-station", {
      workingOrderId: "table-order",
      lineId: "table-line",
      name: "Spicy potatoes",
      stationId: "bar",
    });
    read.resolve(stations);
    await flush(el);
    // A table's sent dish moves station in its step sheet, not the station choice window.
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
    const sheets = el.shadowRoot!.querySelectorAll<WtStepSheet>(
      "wt-step-sheet[data-move-station-sheet]",
    );
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.open).toBe(true);
  });

  it("does not open a counter move after the basket changes during the station read", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      moveDishStation: vi.fn(),
    });
    const read = deferred<typeof stations>();
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    await openCounterMove(el);
    await flush(el);
    counter(el).store.setLineQuantity(1, "2");
    read.resolve(stations);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
    expect(api.moveDishStation).not.toHaveBeenCalled();
  });

  it("refuses to submit a counter move after the basket changed with the dialog open", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      moveDishStation: vi.fn(),
    });
    await openCounterMove(el);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    counter(el).store.setLineQuantity(1, "2");
    emit(chooser, "station-chosen", { stationId: "grill" });
    await flush(el);
    expect(api.moveDishStation).not.toHaveBeenCalled();
    expect(counter(el).store.lines[1]!.quantity).toBe("2");
  });

  it("holds counter edits after Move is submitted and canceled until the server reread completes", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const after = heldOrder(6);
    after.lines[0]!.makeAt = "grill";
    const answer = deferred<{ revision: number }>();
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(lines)
        .mockResolvedValue({ ...lines, revision: 6 }),
      retrieveWorkingOrder: vi.fn().mockResolvedValueOnce(heldOrder(4)).mockResolvedValue(after),
      moveDishStation: vi.fn(() => answer.promise),
    });
    await openCounterMove(el);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    emit(chooser, "station-chosen", { stationId: "grill" });
    await flush(el);
    emit(chooser, "close");
    await flush(el);
    await pressIncrease(el);
    expect(counter(el).store.lines[0]!.quantity).toBe("1");
    expect(counter(el).store.dirty).toBe(false);
    answer.resolve({ revision: 6 });
    await flush(el);
    expect(counter(el).store.lines[0]!.makeAt).toBe("grill");
    expect(counter(el).store.revision).toBe(6);
    await pressIncrease(el);
    expect(counter(el).store.lines[0]!.quantity).toBe("2");
  });

  it("lets a retrieved order choose Make at after a canceled Move on another order", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const answer = deferred<{ revision: number }>();
    const other = { ...heldOrder(5), id: "wo-10" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi
        .fn()
        .mockImplementation((id: string) => Promise.resolve(id === "wo-10" ? listing(5) : lines)),
      retrieveWorkingOrder: vi
        .fn()
        .mockImplementation((id: string) => Promise.resolve(id === "wo-10" ? other : heldOrder(4))),
      moveDishStation: vi.fn(() => answer.promise),
    });
    await openCounterMove(el);
    await flush(el);
    const old = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    emit(old, "station-chosen", { stationId: "grill" });
    await flush(el);
    emit(old, "close");
    emit(counter(el), "retrieve-order", { id: "wo-10" });
    await flush(el);
    expect(counter(el).store.id).toBe("wo-10");
    emitMakeAt(el, 1);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog");
    expect(chooser?.getAttribute("mode")).toBe("make-at");
    answer.reject({ code: "ticket.already_started" });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    expect(chooser?.getAttribute("mode")).toBe("make-at");
    emit(chooser!, "station-chosen", { stationId: "bar" });
    await flush(el);
    expect(counter(el).store.lines[1]!.makeAt).toBe("bar");
  });

  it("does not replace an edit made after another read overtakes a submitted move", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const answer = deferred<{ revision: number }>();
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder(4)),
      moveDishStation: vi.fn(() => answer.promise),
    });
    await openCounterMove(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-station-choice-dialog")!, "station-chosen", {
      stationId: "grill",
    });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    await pressIncrease(el);
    expect(counter(el).store.lines[0]!.quantity).toBe("2");
    answer.resolve({ revision: 6 });
    await flush(el);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.lines[0]!.quantity).toBe("2");
    expect(counter(el).store.dirty).toBe(true);
  });

  it("keeps Make at and Move openings exclusive while station reads finish out of order", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      moveDishStation: vi.fn(),
    });
    const read = deferred<typeof stations>();
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    emitMakeAt(el, 1);
    await flush(el);
    await openCounterMove(el);
    await flush(el);
    read.resolve(stations);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    expect(chooser.getAttribute("mode")).toBe("make-at");
    emit(chooser, "station-chosen", { stationId: "grill" });
    await flush(el);
    expect(counter(el).store.lines[1]!.makeAt).toBe("grill");
    expect(api.moveDishStation).not.toHaveBeenCalled();
  });

  it("keeps a pending Move opening ahead of a later Make at request", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
    });
    const read = deferred<typeof stations>();
    vi.mocked(api.listStations).mockImplementationOnce(() => read.promise);
    await openCounterMove(el);
    await flush(el);
    emitMakeAt(el, 1);
    await flush(el);
    read.resolve(stations);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    expect(el.shadowRoot!.querySelectorAll("till-station-choice-dialog")).toHaveLength(1);
    expect(chooser.getAttribute("mode")).toBe("move");
  });

  it("does not let a closed Make at dialog submit to a later Move dialog", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      moveDishStation: vi.fn(),
    });
    emitMakeAt(el, 1);
    await flush(el);
    const old = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    emit(old, "close");
    await flush(el);
    await openCounterMove(el);
    await flush(el);
    emit(old, "station-chosen", { stationId: "grill" });
    await flush(el);
    expect(api.moveDishStation).not.toHaveBeenCalled();
    expect(counter(el).store.lines[1]!.makeAt).toBeUndefined();
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")!.getAttribute("mode")).toBe(
      "move",
    );
  });

  it("clears a station absent from the arriving list and sends null on save", async () => {
    const old = heldOrder(4);
    old.lines[1]!.makeAt = "switched-off";
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(old),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 5 }),
    });
    expect(counter(el).store.lines[1]!.makeAt).toBeUndefined();
    emit(counter(el), "park-order", {});
    await flush(el);
    expect(vi.mocked(api.updateWorkingOrder).mock.calls[0]![1].lines[1]!.makeAt).toBeNull();
  });

  it("keeps a move refusal at the bottom of the choice dialog", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, movable: true, stationId: "bar" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      getTabLines: vi.fn().mockResolvedValue(lines),
      moveDishStation: vi.fn().mockRejectedValue({ code: "ticket.already_started" }),
    });
    await openCounterMove(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-station-choice-dialog")!, "station-chosen", {
      stationId: "grill",
    });
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    const line = await formMessageOf(chooser.shadowRoot!.querySelector("wt-form-actions")!);
    expect(line?.getAttribute("role")).toBe("alert");
    expect(line?.textContent).toContain("started");
  });
  it("saves Make at on an unsent line with the next pay request", async () => {
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 5 }),
      recordSale: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    emitMakeAt(el, 1);
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-station-choice-dialog")!;
    expect(chooser.getAttribute("mode")).toBe("make-at");
    emit(chooser, "station-chosen", { stationId: "bar" });
    await flush(el);
    expect(counter(el).store.lines[1]!.makeAt).toBe("bar");
    emit(counter(el), "confirm-payment", { method: "cash", amount: "10" });
    await flush(el);
    expect(api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(vi.mocked(api.recordSale).mock.calls[0]![0][1]!.makeAt).toBe("bar");
  });

  it("rereads a moved counter dish and another till's line before the next save", async () => {
    const before = heldOrder(4);
    before.lines[0]!.makeAt = "bar";
    const after = heldOrder(6);
    after.lines[0]!.makeAt = "grill";
    after.lines.push({
      workingOrderLineId: "l-3",
      productId: "toast",
      quantity: "1.000",
      product: product("toast", "Toast", "3.00"),
    });
    const moved = listing(6);
    moved.lines[0] = { ...moved.lines[0]!, movable: true, stationId: "grill" };
    const el = await retrieved({
      listStations: vi.fn().mockResolvedValue(stations),
      retrieveWorkingOrder: vi.fn().mockResolvedValueOnce(before).mockResolvedValue(after),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce({
          ...listing(4),
          lines: [
            { ...listing(4).lines[0]!, movable: true, stationId: "bar" },
            ...listing(4).lines.slice(1),
          ],
        })
        .mockResolvedValue(moved),
      moveDishStation: vi.fn().mockResolvedValue({ revision: 6 }),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 7 }),
    });
    await openCounterMove(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-station-choice-dialog")!, "station-chosen", {
      stationId: "grill",
    });
    await flush(el);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.lines.map((line) => line.makeAt)).toEqual([
      "grill",
      undefined,
      undefined,
    ]);
    expect(counter(el).store.lines).toHaveLength(3);
    expect(inBasket(el, '[data-cancel-line="0"]')).not.toBeNull();
    expect(await counterMoveAction(el)).not.toBeNull();
    emit(inBasket(el, "till-modifier-picker")!, "wt-modifier-cancel");
    await flush(el);
    await pressIncrease(el);
    emit(counter(el), "park-order", {});
    await flush(el);
    const sent = vi.mocked(api.updateWorkingOrder).mock.calls[0]![1];
    expect(sent.revision).toBe(6);
    expect(sent.lines.map((line) => [line.workingOrderLineId, line.makeAt])).toEqual([
      ["l-1", "grill"],
      ["l-2", null],
      ["l-3", null],
    ]);
  });
});

describe("till-app: discarding a parked table bill", () => {
  async function parked(overrides: Record<string, unknown> = {}) {
    const expectedEdit = { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null };
    const held = { ...heldOrder(4), expectedEdit };
    api = stubApi({
      listWorkingOrders: vi.fn().mockResolvedValue([
        {
          zoneId: null,
          id: "wo-9",
          orderNumber: 12,
          items: [],
          label: "Table 4",
          tableLabel: "4",
          counts: { ordered: 0, unsent: 0, held: 0, waiting: 0, ready: 0 },
          total: "0.00",
          outstanding: "0.00",
          hasPayments: false,
          partyId: "party-4",
          billNumber: 1,
          billName: null,
          openedAt: "2026-11-07T12:00:00.000Z",
          signals: [],
        },
      ]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
      abandonWorkingOrder: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Staff", permissions: [] });
    await flush(el);
    const discard = () => emit(counter(el), "discard-order", { id: "wo-9" });
    return { el, discard };
  }

  it.each([
    {
      code: "draft.taken_over",
      locale: "en",
      message: "Someone else is editing this bill.",
    },
    {
      code: "draft.taken_over",
      locale: "es",
      message: es["held.discard_editing"],
    },
    {
      code: "draft.out_of_date",
      locale: "en",
      message: "This order has changed since you opened it.",
    },
    {
      code: "draft.out_of_date",
      locale: "es",
      message: codeMessage("draft.out_of_date", "es"),
    },
    {
      code: "bill.unsent_dishes",
      locale: "en",
      message: "This bill has unsent changes. The order was not cancelled.",
    },
    {
      code: "bill.unsent_dishes",
      locale: "es",
      message: es["held.discard_unsent"],
    },
  ])("explains $code for a still-listed bill in $locale", async ({ code, locale, message }) => {
    const { el, discard } = await parked({
      abandonWorkingOrder: vi.fn().mockRejectedValue({ code, status: 409 }),
    });
    setLocale(locale);
    await flush(el);
    discard();
    await flush(el);
    expect(banner(el)!.textContent).toBe(message);
    expect(counter(el).heldOrders.map((row) => row.id)).toEqual(["wo-9"]);
  });

  it("opens a held order when Forget requires its sent dishes to go through the Cancel sheet", async () => {
    const { el, discard } = await parked({
      abandonWorkingOrder: vi.fn().mockRejectedValue({ code: "ticket.already_fired", status: 409 }),
    });
    discard();
    await flush(el, 8);
    expect(counter(el).store.id).toBe("wo-9");
    expect(counter(el).store.persisted).toBe(true);
    expect(inBasket(el, '[data-cancel-line="0"]')).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("sends the table bill's current editor expectation from Discard", async () => {
    const { el, discard } = await parked();
    discard();
    await flush(el);
    expect(api.abandonWorkingOrder).toHaveBeenCalledWith("wo-9", {
      billId: "wo-9",
      editorVersion: 7,
      draftId: null,
      draftRevision: null,
    });
    expect(counter(el).store.lineCount).toBe(0);
  });

  it.each(["sign-out", "server change"])(
    "does not discard after its editor read outlives %s",
    async (change) => {
      const read = deferred<HeldOrder>();
      const { el, discard } = await parked({ retrieveWorkingOrder: vi.fn(() => read.promise) });
      discard();
      await flush(el);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
      if (change === "sign-out") emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
      else el.api = stubApi();
      await flush(el);
      read.resolve({
        ...heldOrder(4),
        expectedEdit: {
          billId: "wo-9",
          editorVersion: 7,
          draftId: null,
          draftRevision: null,
        },
      });
      await flush(el);
      expect(api.abandonWorkingOrder).not.toHaveBeenCalled();
    },
  );
});

describe("till-app: comping a stored counter order", () => {
  it.each([
    ["rename", "draft.taken_over", "This order belongs to someone else."],
    ["rename", "draft.out_of_date", "This order has changed since you opened it."],
    ["language", "draft.taken_over", "This order belongs to someone else."],
    ["language", "draft.out_of_date", "This order has changed since you opened it."],
  ])("explains %s refused by %s on the retrieved table bill", async (action, code, message) => {
    const refused = vi.fn().mockRejectedValue({ code, status: 409 });
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        ...heldOrder(4),
        expectedEdit: {
          billId: "wo-9",
          editorVersion: 7,
          draftId: null,
          draftRevision: null,
        },
      }),
      setWorkingOrderLabel: refused,
      setOrderReceiptLanguage: refused,
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["en", "es-ES"] }),
    });
    if (action === "rename") emit(counter(el), "park-order", { label: "Dinner bill" });
    else {
      emit(counter(el), "choose-receipt-language");
      await flush(el);
      const picker = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
      await userEvent.click(picker.shadowRoot!.querySelector('input[value="es-ES"]')!);
      await userEvent.click(picker.shadowRoot!.querySelector("[data-reprint-confirm]")!);
    }
    await flush(el);
    expect(refused).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toBe(message);
  });

  it.each([false, true])(
    "keeps the table bill's editor expectation when Park changes dishes=%s",
    async (changed) => {
      const expectedEdit = { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null };
      const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 5 });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
      const el = await retrieved({
        retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), expectedEdit }),
        setWorkingOrderLabel,
        updateWorkingOrder,
      });
      if (changed) counter(el).store.addProduct(product("cana", "Draught beer", "2.50"), "1");
      emit(counter(el), "park-order", { label: "Dinner bill" });
      await flush(el);
      expect(changed ? updateWorkingOrder : setWorkingOrderLabel).toHaveBeenCalledWith(
        "wo-9",
        expect.objectContaining({
          expectedEdit: { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null },
        }),
      );
    },
  );

  it("keeps the table bill's editor expectation when saving its receipt language", async () => {
    const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 5 });
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        ...heldOrder(4),
        expectedEdit: {
          billId: "wo-9",
          editorVersion: 7,
          draftId: null,
          draftRevision: null,
        },
      }),
      setOrderReceiptLanguage,
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["en", "es-ES"] }),
    });
    emit(counter(el), "choose-receipt-language");
    await flush(el);
    const picker = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    await userEvent.click(picker.shadowRoot!.querySelector('input[value="es-ES"]')!);
    await userEvent.click(picker.shadowRoot!.querySelector("[data-reprint-confirm]")!);
    await flush(el);
    expect(setOrderReceiptLanguage).toHaveBeenCalledWith("wo-9", {
      revision: 4,
      language: "es-ES",
      expectedEdit: { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null },
    });
    expect(counter(el).store.revision).toBe(5);
  });

  /** Retrieves wo-9 with its Croquettes free and their €1.00 Cheese extra charged; giving the
   * Cheese away in the Croquettes' Discount sheet makes the whole dish free. */
  async function freeDishWithCheese() {
    const held = heldOrder(4);
    const listed = listing(4);
    withCheese(held, listed);
    held.lines[0]!.product!.unitPrice = "0.00";
    held.total = "3.50";
    listed.lines[0]!.unitPriceGross = "0.00";
    const free: PendingDiscountView = {
      id: "d-extra-free",
      lines: [{ lineId: "l-extra", takes: "1.00" }],
      target: { kind: "line", lineId: "l-extra" },
      action: "comp",
      percentBp: null,
      amount: null,
      takes: "1.00",
      holds: "yes",
      origin: "given",
      reasonName: "Complaint",
    };
    let saved = false;
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn(async () =>
        saved ? { ...held, revision: 5, total: "2.50", discounts: [free] } : held,
      ),
      getTabLines: vi.fn(async () => (saved ? { ...listed, revision: 5 } : listed)),
      previewAdjustment: vi.fn(async () =>
        preview({
          reduction: "1.00",
          nominalValue: "1.00",
          billTotal: { before: "3.50", after: "2.50" },
        }),
      ),
      applyAdjustment: vi.fn(async () => {
        saved = true;
        return { adjustmentIds: [], revision: 5, party: null };
      }),
    });
    const remove = () =>
      [...basket(el).shadowRoot!.querySelectorAll("till-bill-discount-row")]
        .map((row) => row.shadowRoot!.querySelector('[data-discount-remove="d-extra-free"]'))
        .find((control) => control !== null) ?? null;
    const giveCheeseAway = async () => {
      await userEvent.click(page.elementLocator(inBasket(el, '[data-comp-line="0"]')!));
      await expect.poll(() => sheet(el)).not.toBeNull();
      await chooseReason(el, "Complaint");
      await tapSheet(el, '[data-discount-target="l-extra"]');
      await press(el, await confirmSheet(el));
      await flush(el, 8);
      expect(saved).toBe(true);
      expect(sheet(el)).toBeNull();
      expect(inBasket(el, '[data-comp-dish~="l-1"]')).toBeNull();
    };
    return { el, remove, giveCheeseAway };
  }

  it("puts focus on the Remove under a free dish's extra the dish's Discount… made free, the Discount… gone", async () => {
    const { remove, giveCheeseAway } = await freeDishWithCheese();
    await giveCheeseAway();
    await expect.poll(remove).not.toBeNull();
    await expect.poll(() => holds(remove()!, focused())).toBe(true);
  });

  it("leaves focus on a control the person moved to while the basket looked for that Remove", async () => {
    const { el, remove, giveCheeseAway } = await freeDishWithCheese();
    const menuTrigger = () =>
      inBasket(el, ".bill-menu")!.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!;
    const looked = basket(el).discountedControl.bind(basket(el));
    const looking = vi
      .spyOn(basket(el), "discountedControl")
      .mockImplementation(async (given, row) => {
        const control = await looked(given, row);
        menuTrigger().focus();
        return control;
      });
    await giveCheeseAway();
    await expect.poll(() => looking.mock.settledResults.at(-1)?.type).toBe("fulfilled");
    await expect.poll(remove).not.toBeNull();
    await flush(el);
    await frames();
    expect(holds(menuTrigger(), focused())).toBe(true);
  });

  it("tells two Cheese extras of a dish apart in its Discount sheet by their prices, and sends each one's line", async () => {
    const held = heldOrder(4);
    const listed = listing(4);
    withCheese(held, listed);
    const modifiers = held.lines[0]!.product!.offeredModifiers!;
    const cheeses = modifiers[0]!;
    if (cheeses.kind !== "extras") throw new Error("Expected extras");
    modifiers.push({
      ...cheeses,
      id: "another-list",
      name: "Another list",
      items: cheeses.items.map((item) => ({ ...item, price: "2.00" })),
    });
    const extras = held.lines[0]!.extras!;
    extras.push({ ...extras[0]!, listId: "another-list", price: "2.00" });
    listed.lines.push(
      tabLine({
        ...listed.lines.at(-1)!,
        id: "l-other-extra",
        lineNo: 4,
        listId: "another-list",
        unitPriceGross: "2.00",
      }),
    );
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
      getTabLines: vi.fn().mockResolvedValue(listed),
      previewAdjustment: vi.fn(async () => preview({ reduction: "0.50", nominalValue: "1.00" })),
    });
    await press(el, inBasket(el, '[data-comp-line="0"]')!);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await chooseReason(el, "Complaint");
    const extraTiles = () =>
      [...sheet(el)!.shadowRoot!.querySelectorAll("[data-discount-target]")].slice(1);

    expect(
      extraTiles().map((tile) => [
        tile.getAttribute("data-discount-target"),
        tile.shadowRoot!.querySelector('[part="hint"]')?.textContent,
      ]),
    ).toEqual([
      ["l-extra", "€1.00"],
      ["l-other-extra", "€2.00"],
    ]);
    await tapSheet(el, '[data-discount-target="l-extra"]');
    await tapDiscountKind(el, "percent", flush);
    await tapSheet(el, '[data-quick="50"]');
    expect(vi.mocked(api.previewAdjustment).mock.calls.at(-1)?.[1].lineId).toBe("l-extra");
    await tapSheet(el, '[data-discount-target="l-other-extra"]');
    expect(vi.mocked(api.previewAdjustment).mock.calls.at(-1)?.[1].lineId).toBe("l-other-extra");
  });

  it("carries a retrieved table bill's editor expectation when a discount adjusts an extra", async () => {
    const expectedEdit = {
      billId: "wo-9",
      editorVersion: 7,
      draftId: null,
      draftRevision: null,
    };
    const held = heldOrder(4);
    held.expectedEdit = expectedEdit;
    const listed = listing(4);
    withCheese(held, listed);
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
      getTabLines: vi.fn().mockResolvedValue(listed),
      // A new answer each time: the sheet sets aside the answer it had before the choice changed.
      previewAdjustment: vi.fn(async () => preview({ reduction: "0.50", nominalValue: "1.00" })),
    });

    const discounts = basket(el).shadowRoot!.querySelectorAll(
      '[data-comp-dish~="l-1"], [data-comp-dish~="l-extra"]',
    );
    expect(discounts).toHaveLength(1);
    await press(el, inBasket(el, '[data-comp-dish~="l-1"]')!);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await chooseReason(el, "Complaint");
    expect(
      [...sheet(el)!.shadowRoot!.querySelectorAll("[data-discount-target]")].map((tile) =>
        tile.getAttribute("data-discount-target"),
      ),
    ).toEqual(["l-1", "l-extra"]);
    await tapSheet(el, '[data-discount-target="l-extra"]');
    await tapDiscountKind(el, "percent", flush);
    await tapSheet(el, '[data-quick="50"]');
    expect(api.previewAdjustment).toHaveBeenCalledWith(
      "wo-9",
      expect.objectContaining({
        expectedEdit: { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null },
        lineId: "l-extra",
        action: "discount_percent",
        percentBp: 5000,
      }),
    );
    await press(el, await confirmSheet(el));
    expect(api.applyAdjustment).toHaveBeenCalledWith(
      "wo-9",
      expect.objectContaining({
        expectedEdit: { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null },
        lineId: "l-extra",
        action: "discount_percent",
        percentBp: 5000,
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each([false, true])(
    "identifies a counter Hold as having no table editor, changed lines=%s",
    async (changed) => {
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
      const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 5 });
      const el = await retrieved({ updateWorkingOrder, setWorkingOrderLabel });
      if (changed) counter(el).store.addProduct(product("cana", "Beer", "2.50"), "1");
      emit(counter(el), "park-order", { label: "Ana" });
      await flush(el);
      const sent = changed ? updateWorkingOrder : setWorkingOrderLabel;
      expect(sent).toHaveBeenCalledOnce();
      expect(sent.mock.calls[0]![1]).toHaveProperty("expectedEdit", null);
    },
  );

  it("identifies a counter adjustment as having no table editor in preview and apply", async () => {
    const el = await retrieved();
    await previewComp(el);
    expect(vi.mocked(api.previewAdjustment).mock.calls[0]![1]).toHaveProperty("expectedEdit", null);
    await press(el, await confirmSheet(el));
    expect(vi.mocked(api.applyAdjustment).mock.calls[0]![1]).toHaveProperty("expectedEdit", null);
  });

  it("opens the Discount sheet on a stored dish and sends one of two beers", async () => {
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder(4, "2.50", "2.000")),
      getTabLines: vi.fn().mockResolvedValue(listing(4, "2.50", "2.000")),
    });

    await press(el, (await openedDiscount(el, 1))!);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheetCount(el, 1);
    await chooseReason(el, "Complaint");

    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-9", { ...ask, quantity: "1" });
  });

  it("comps the whole stored order free", async () => {
    const el = await retrieved();
    expect(inBasket(el, ".bill-adjust")).toBeNull();
    await press(
      el,
      inBasket(el, ".bill-menu")!.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!,
    );
    await press(el, inBasket(el, ".bill-menu [data-discount-bill]")!);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await chooseReason(el, "Complaint");
    expect(discountKindRadio(sheet(el)!, "free").getAttribute("aria-checked")).toBe("true");

    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-9", {
      expectedEdit: null,
      expectedRevision: 4,
      lineId: null,
      reasonId: "r-complaint",
      note: null,
      action: "discount_percent",
      percentBp: 10000,
    });
  });

  it("offers the adjustments once the order's lines are read, Cancel only on what the kitchen has", async () => {
    const el = await retrieved();

    expect(api.getTabLines).toHaveBeenCalledWith("wo-9", { signal: undefined });
    expect(inBasket(el, '[data-cancel-line="0"]')).not.toBeNull();
    expect(inBasket(el, '[data-cancel-line="1"]')).toBeNull();
    expect(inBasket(el, '[data-comp-line="1"]')).toBeNull();
    const heading = inBasket(el, "[data-counter-sent] ~ .draft-title");
    expect(heading?.textContent?.trim()).toBe(t("table.draft_title"));
    expect(inBasket(el, '.draft-title ~ .entry [data-draft-row="1"]')).toBeVisible();
    expect(await openedDiscount(el, 1)).not.toBeNull();
    expect(inBasket(el, "[data-discount-bill]")).not.toBeNull();
  });

  it("offers Discount in the saved dish sheet between Note and Remove", async () => {
    const el = await retrieved();
    await press(el, inBasket(el, '[data-draft-row="1"]')!);
    const dish = inBasket(el, '[data-draft-dish-sheet="1"]')!;
    expect(dish.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    expect(dish.getAttribute("sheet-label")).toBe("Beer");
    const controls = basket(el).querySelector('[data-draft-open="1"]')!;
    const facts = controls.querySelector("wt-dish-facts")!;
    expect(facts.heading).toBe("Beer");
    expect(facts.shadowRoot!.textContent).toContain(t("floor.job_not_sent"));
    const discount = controls.querySelector<HTMLElement>('[data-comp-line="1"]')!;
    expect(discount.querySelector("wt-menu-row")!.getAttribute("label")).toBe("Discount");
    expect(discount.previousElementSibling).toHaveAttribute("data-draft-open-note");
    expect(discount.nextElementSibling).toHaveAttribute("data-draft-open-remove");
    await press(el, discount);
    await expect.poll(() => sheet(el)).not.toBeNull();
    expect(sheet(el)!.target!.name).toBe("Beer");
  });

  for (const width of [390, 700, 1024])
    for (const language of ["en", "es"] as const)
      it(`keeps the saved row height with and without Discount, and lines up the sheet choices, at ${width} px in ${language}`, async () => {
        const previous = currentLocale();
        await page.viewport(width, 900);
        const face = await loadPhoneFont();
        try {
          // Signing in sets the till's own language, so the case's is set after it.
          const opened = async (el: TillApp) => {
            setLocale(language);
            el.style.setProperty("--wt-font-family", PHONE_FONT);
            el.requestUpdate();
            await flush(el);
            const priceEnd = () =>
              inBasket(el, '[data-draft-row="1"]')!
                .closest(".entry")!
                .querySelector(".row-price")!
                .getBoundingClientRect().right;
            const closedPrice = priceEnd();
            await press(el, inBasket(el, '[data-draft-row="1"]')!);
            expect(priceEnd()).toBeCloseTo(closedPrice, 0);
            const note = counter(el).shadowRoot!.querySelector(
              '[data-draft-open="1"] [data-draft-open-note]',
            );
            expect(note!.querySelector("wt-menu-row")!.label).toBe(t("line.note.button", language));
            expect(getComputedStyle(note!).fontFamily).toBe(PHONE_FONT);
            return inBasket(el, '[data-draft-row="1"]')!.closest<HTMLElement>(".entry")!;
          };
          const offering = await retrieved();
          const entry = await opened(offering);
          const controls = basket(offering).querySelector('[data-draft-open="1"]')!;
          const box = (selector: string) =>
            controls.querySelector(selector)!.getBoundingClientRect();
          const note = box("[data-draft-open-note]");
          expect(box("wt-stepper").bottom).toBeLessThanOrEqual(
            box("[data-draft-open-options]").top + 1,
          );
          for (const selector of [
            "[data-draft-open-options]",
            "[data-comp-line]",
            "[data-draft-open-remove]",
          ]) {
            expect(box(selector).left, selector).toBeCloseTo(note.left, 0);
            expect(box(selector).right, selector).toBeCloseTo(note.right, 0);
          }
          const withDiscount = entry.getBoundingClientRect().height;
          offering.remove();

          const none = await retrieved({
            getTabLines: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
          });
          const plain = await opened(none);
          expect(basket(none).querySelector("[data-comp-line]")).toBeNull();
          expect(withDiscount).toBe(plain.getBoundingClientRect().height);
        } finally {
          document.fonts.delete(face);
          setLocale(previous);
          await page.viewport(1280, 900);
        }
      });

  for (const [width, height] of [
    [1024, 800],
    [1280, 800],
    [1024, 600],
    [1280, 600],
  ] as const)
    it(`opens a saved dish sheet in the order column at ${width}x${height}`, async () => {
      await page.viewport(width, height);
      try {
        const el = await retrieved();
        await press(el, inBasket(el, '[data-draft-row="1"]')!);
        const entry = inBasket(el, '[data-draft-row="1"]')!.closest<HTMLElement>(".entry")!;
        const more = entry.querySelector("wt-row-actions")!;
        const pay = counter(el).shadowRoot!.querySelector(".payment-cell")!;
        const sheet = () =>
          more
            .shadowRoot!.querySelector("wt-step-sheet")!
            .shadowRoot!.querySelector(".sheet")!
            .getBoundingClientRect();
        await slidIn(
          more.shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!.querySelector(".sheet")!,
        );
        const area = counter(el).shadowRoot!.querySelector(".basket-cell")!.getBoundingClientRect();
        expect(sheet().left).toBeGreaterThanOrEqual(area.left);
        expect(sheet().right).toBeLessThanOrEqual(area.right);
        expect(sheet().bottom).toBeCloseTo(height, 0);
        // The frost keeps to the order column: past its own line, down to the foot.
        const frost = getComputedStyle(more.shadowRoot!.querySelector("[popover]")!, "::before");
        const column = counter(el).shadowRoot!.querySelector(".basket-cell")!;
        const inside = column.getBoundingClientRect().left + column.clientLeft;
        expect(column.clientLeft).toBe(1);
        expect(parseFloat(frost.left) + parseFloat(frost.marginLeft)).toBeCloseTo(inside, 0);
        expect(parseFloat(frost.width)).toBeCloseTo(width - inside, 0);
        const foot = pay.getBoundingClientRect().bottom;
        const bar = shell(el)
          .shadowRoot!.querySelector("[data-floor-bar]")!
          .getBoundingClientRect();
        expect(foot).toBeCloseTo(bar.top, 0);
        expect(bar.bottom).toBeCloseTo(height, 0);
        expect(parseFloat(frost.height)).toBeCloseTo(height, 0);
      } finally {
        await page.viewport(1280, 900);
      }
    });

  it("offers none, and keeps remove on every line, when the order's lines cannot be read", async () => {
    const el = await retrieved({
      getTabLines: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
    });

    expect(counter(el).store.lines).toHaveLength(2);
    expect(offered(el)).toBe(0);
    for (const index of [1, 0]) {
      await press(el, inBasket(el, `[data-draft-row="${index}"]`)!);
      const stepper = basket(el).querySelector("wt-stepper")!;
      await stepper.updateComplete;
      expect(basket(el).querySelector("[data-draft-open-remove]")).toBeVisible();
    }
    expect(banner(el)).toBeNull();
  });

  it("offers none once the order is placed", async () => {
    const el = await retrieved({
      placeOrder: vi.fn().mockResolvedValue(undefined),
      retrievePlacedOrder: vi
        .fn()
        .mockResolvedValue({ ...heldOrder(4), serviceMode: "ticket_then_pay" }),
    });
    expect(offered(el)).toBeGreaterThan(0);

    emit(counter(el), "place-order");
    await flush(el);

    expect(api.placeOrder).toHaveBeenCalledWith("wo-9", null);
    await reopenSentOrder(el, "wo-9");
    expect(counter(el).stage).toBe("collect");
    expect(offered(el)).toBe(0);
  });

  it.each([
    ["Cancel item", "cancel", "l-1"],
    ["bill discount", "discount", null],
  ] as const)(
    "opens no %s on a placed order paid from the waiting list",
    async (_name, kind, lineId) => {
      const getCancellation = vi.fn().mockResolvedValue(counterCancellationRead());
      api = stubApi({
        listCounterWaiting: vi.fn().mockResolvedValue([
          {
            id: "wo-9",
            items: [],
            zoneId: null,
            orderNumber: 12,
            label: "Table 4",
            status: "placed",
            total: "8.50",
            openedAt: "2026-11-07T12:00:00.000Z",
            settledAt: null,
            collectedAt: null,
            serviceMode: "ticket_then_pay",
            counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
            canHandOver: false,
            movableDishes: [],
          },
        ]),
        retrievePlacedOrder: vi
          .fn()
          .mockResolvedValue({ ...heldOrder(4), serviceMode: "ticket_then_pay" }),
        getCancellation,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(counter(el), "pay-waiting-order", { id: "wo-9" });
      await flush(el);
      expect(counter(el).stage).toBe("collect");
      expect(counter(el).store.id).toBe("wo-9");
      expect(counter(el).store.lines).toHaveLength(2);
      expect(offered(el)).toBe(0);

      const target = { lineId, name: "Croquettes", quantity: null, total: "6.00", unitTotal: null };
      emit(basket(el), "adjust", { kind, target, counter: true });
      await flush(el);

      expect(getCancellation).not.toHaveBeenCalled();
      expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-cancel-sheet")).toBeNull();
      expect(el.shadowRoot!.querySelector("till-extra-cancel-sheet")).toBeNull();
      expect(sheet(el)).toBeNull();
    },
  );

  it.each([
    [
      "en",
      "The box did not answer. The station may already have the order. Sending the same request again does not send the order twice.",
    ],
    [
      "es",
      "El servidor no respondió. Es posible que la estación ya tenga el pedido. Repetir la misma solicitud no envía el pedido dos veces.",
    ],
  ] as const)("a lost Send reply says to send again, in %s", async (language, sentence) => {
    const el = await placeCounter({
      placeOrder: vi.fn().mockRejectedValue(new TypeError("Network reply lost")),
    });
    const previous = currentLocale();
    setLocale(language);
    try {
      emit(counter(el), "place-order");
      await flush(el);
      expect(banner(el)!.textContent!.trim()).toBe(sentence);
    } finally {
      setLocale(previous);
    }
  });

  it("moves on as placed when an unchanged retry answers the original placement", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const el = await placeCounter({ placeOrder });
    emit(counter(el), "place-order");
    await flush(el);
    expect(counter(el).stage).toBe("order");
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    expect(counter(el).store.editsLocked).toBe(true);

    emit(counter(el), "place-order");
    await flush(el);

    expect(placeOrder.mock.calls).toEqual([
      ["wo-9", null],
      ["wo-9", null],
    ]);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
    expect(counter(el).store.editsLocked).toBe(false);
  });

  it("keeps an edited second attempt when its save says the order was already placed", async () => {
    const placeOrder = vi.fn().mockResolvedValue({ id: "wo-9", status: "placed" });
    const updateWorkingOrder = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
    const el = await placeCounter({ placeOrder, updateWorkingOrder });
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");
    const quantity = store.lines[1]!.quantity.toString();

    emit(counter(el), "place-order");
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(placeOrder).not.toHaveBeenCalled();
    expect(counter(el).stage).toBe("order");
    expect(banner(el)?.textContent).toContain(t("place.error"));
    expect(store.lines[1]!.quantity.toString()).toBe(quantity);
  });

  it("names the counter order in the options read behind Full invoice", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
    const el = await placeCounter({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
      getInvoiceDeliveryOptions,
    });
    emit(counter(el), "choose-invoice");
    await flush(el);

    expect(invoiceScreen(el)).not.toBeNull();
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledWith(counter(el).store.id, expect.anything());
  });

  it("reopens a staged counter invoice with no saved delivery on the receipt printer", async () => {
    const options = {
      printers: [],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    const el = await placeCounter({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValueOnce(options)
        .mockResolvedValue({
          ...options,
          printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
        }),
    });
    const form = () => invoiceScreen(el)!;
    emit(counter(el), "choose-invoice");
    await flush(el);
    emit(form(), "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street",
        countryCode: "ES",
      },
    });
    await flush(el);
    emit(counter(el), "choose-invoice");
    await flush(el);
    expect(invoiceDeliveryShown(form())).toBe("receipt");
  });

  it("opens a retrieved counter full invoice on the receipt printer", async () => {
    const el = await placeCounter({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), invoiceType: "F1" }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
    });
    expect(counterInvoiceAction(counter(el))?.disabled).toBe(false);
    await chooseCounterInvoice(counter(el));
    await flush(el);
    const form = invoiceScreen(el)!;
    expect(invoiceDeliveryShown(form)).toBe("receipt");
  });

  it("replays a lost placing reply without saving the confirmed recipient again", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockResolvedValueOnce({ revision: 5 })
      .mockRejectedValue({ code: "working_order.not_open" });
    const el = await placeCounter({
      placeOrder,
      setOrderInvoiceChoice,
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
    });
    emit(counter(el), "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street",
        countryCode: "ES",
      },
      delivery: { medium: "receipt" },
    });
    await flush(el);
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    expect(setOrderInvoiceChoice).toHaveBeenCalledOnce();

    emit(counter(el), "place-order");
    await flush(el);

    expect(setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(placeOrder.mock.calls).toEqual([
      ["wo-9", null],
      ["wo-9", null],
    ]);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
  });

  it("keeps a lost-Send basket unchanged when a dish is added", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const updateWorkingOrder = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
    const el = await placeCounter({ placeOrder, updateWorkingOrder });
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");
    expect(store.lines.map((line) => [line.product.id, line.quantity.toString()])).toEqual([
      ["croquetas", "1"],
      ["cana", "1"],
    ]);

    emit(counter(el), "place-order");
    await flush(el);

    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(placeOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
  });

  it("keeps a lost-Send basket unchanged when a sent dish is raised", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const el = await placeCounter({ placeOrder });
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    const button = inBasket(el, "[data-draft-row]")! as HTMLButtonElement;
    button.click();
    await flush(el);

    expect(counter(el).store.lines[0]!.quantity.toString()).toBe("1");
    expect(button.disabled).toBe(true);
    emit(counter(el), "place-order");
    await flush(el);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
  });

  it("Park after a lost Send clears only the unchanged basket", async () => {
    const updateWorkingOrder = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
    const el = await placeCounter({
      placeOrder: vi.fn().mockRejectedValue(new TypeError("Network reply lost")),
      updateWorkingOrder,
      retrievePlacedOrder: vi.fn().mockRejectedValue(new TypeError("Read reply lost")),
    });
    emit(counter(el), "place-order");
    await flush(el);
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");
    expect(store.lines).toHaveLength(2);

    emit(counter(el), "park-order", {});
    await flush(el);

    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(store.lines).toHaveLength(0);
    expect(store.editsLocked).toBe(false);
    expect(banner(el)).toBeNull();
    emit(counter(el), "pay-waiting-order", { id: "wo-other" });
    await flush(el);

    expect(banner(el)?.textContent).toContain(t("waiting.pay_error"));
    expect(store.editsLocked).toBe(false);
    store.addProduct(product("coffee", "Coffee", "1.00"), "1");
    expect(store.lines).toHaveLength(1);
  });

  it("keeps the lost-Send basket locked after a dining reread fails", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const el = await placeCounter({
      placeOrder,
      switchDining: vi.fn().mockRejectedValue({ code: "order.dining_locked", reason: "sent" }),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce({ ...heldOrder(4), diningChoice: "open" })
        .mockRejectedValue(new TypeError("Read reply lost")),
    });
    emit(counter(el), "place-order");
    await flush(el);
    el.shadowRoot!.querySelector("till-late-send-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!
      .click();
    await flush(el);
    expect(placeOrder).toHaveBeenCalledOnce();
    await chooseCounterDining(el);
    await flush(el);

    expect(banner(el)?.textContent).toContain(t("held.reread_failed"));
    const store = counter(el).store;
    expect(store.editsLocked).toBe(true);
    store.setLineQuantity(0, "2");
    expect(store.lines[0]!.quantity).toBe("1");
    emit(counter(el), "place-order");
    await flush(el);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(store.editsLocked).toBe(false);
  });

  it.each(["the same session", "the next session"] as const)(
    "keeps the lost-Send basket locked after opening a waiting order fails in %s",
    async (session) => {
      const placeOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Network reply lost"))
        .mockResolvedValue({ id: "wo-9", status: "placed" });
      const el = await placeCounter({
        placeOrder,
        retrievePlacedOrder: vi.fn().mockRejectedValue(new TypeError("Read reply lost")),
      });
      emit(counter(el), "place-order");
      await flush(el);
      expect(counter(el).store.editsLocked).toBe(true);
      if (session === "the next session") {
        emit(counter(el), "logout");
        await flush(el);
        emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Ben", permissions: [] });
        await flush(el);
      }
      expect.soft(banner(el)?.textContent).toContain(t("place.unconfirmed"));

      emit(counter(el), "pay-waiting-order", { id: "wo-other" });
      await flush(el);

      expect(banner(el)?.textContent).toContain(t("waiting.pay_error"));
      const store = counter(el).store;
      store.addProduct(store.lines[1]!.product, "1");
      expect(store.lines).toHaveLength(2);
      expect(store.editsLocked).toBe(true);
      emit(counter(el), "place-order");
      await flush(el);
      expect(counter(el).store.lines).toHaveLength(0);
      expect(store.editsLocked).toBe(false);
    },
  );

  it.each(["a menu poll", "the next sign-in"] as const)(
    "postpones a menu version refresh from %s while a lost Send still needs its answer",
    async (source) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const placeOrder = vi
          .fn()
          .mockRejectedValueOnce(new TypeError("Network reply lost"))
          .mockResolvedValue({ id: "wo-9", status: "placed" });
        const menuState = vi.fn().mockResolvedValue({
          service: offers.service,
          menus: [
            { menuId: "cat-default", versionId: "v2", orderable: true, endedPeriodName: null },
          ],
          unavailable: { products: [], optionLabels: [] },
          defaultMenuId: "cat-default",
          liveFields: "v2",
        });
        const el = await placeCounter({
          placeOrder,
          menuState,
          parkOrder: vi.fn().mockResolvedValue(undefined),
          getKitchenNote: vi.fn(async (scope: { workingOrderId: string }) => ({
            scope,
            note: null,
            revision: 0,
            ownerRevision: 0,
          })),
        });
        const store = counter(el).store;
        const item = { ...store.lines[1]!.product, menuVersionId: "v1" };
        store.clear();
        store.addProduct(item, "1");
        emit(counter(el), "place-order");
        await flush(el);
        expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
        const menu = await api.listZoneOffers("zone-counter");
        const nextMenu = {
          ...menu,
          menus: menu.menus.map((entry) => ({ ...entry, versionId: "v2" })),
        };
        vi.mocked(api.listZoneOffers).mockResolvedValue(nextMenu);
        vi.mocked(api.listDefaultZoneOffers).mockResolvedValue(nextMenu);

        if (source === "a menu poll") await vi.advanceTimersByTimeAsync(15_000);
        else {
          emit(counter(el), "logout");
          await flush(el);
          emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Ben", permissions: [] });
        }
        await flush(el);

        if (source === "a menu poll") expect(menuState).toHaveBeenCalled();
        expect(
          store.lines.map((line) => [line.product.id, line.product.menuVersionId, line.quantity]),
        ).toEqual([["cana", "v1", "1"]]);
        expect(store.dirty).toBe(false);
        const send = counter(el)
          .shadowRoot!.querySelector("till-tender-pay")!
          .shadowRoot!.querySelector('wt-button[data-foot="send"]')!
          .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
        expect(send.disabled).toBe(false);
        await userEvent.click(send);
        await vi.waitFor(() => expect(counter(el).store.lines).toHaveLength(0));
        expect(banner(el)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(["same values", "new recipient", "new delivery"] as const)(
    "checks %s after a lost placing reply",
    async (change) => {
      const placeOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Network reply lost"))
        .mockResolvedValue({ id: "wo-9", status: "placed" });
      const setOrderInvoiceChoice = vi
        .fn()
        .mockResolvedValueOnce({ revision: 5 })
        .mockRejectedValue({ code: "working_order.not_open" });
      const el = await placeCounter({
        placeOrder,
        setOrderInvoiceChoice,
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
        getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
          printers: [],
          emailAvailable: true,
          emailNeedsReceiptContact: false,
        }),
      });
      async function confirm(changed = false) {
        emit(counter(el), "choose-invoice");
        await flush(el);
        emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
          delivery:
            changed && change === "new delivery"
              ? { medium: "email", recipient: "guest@example.test" }
              : { medium: "receipt" },
          recipient: {
            countryCode: "ES",
            address: "1 Main Street",
            legalName: changed && change === "new recipient" ? "Another Guest" : "Example Guest",
            taxId: "12345678Z",
          },
          invoiceType: "F1",
        });
        await flush(el);
      }
      await confirm();
      emit(counter(el), "place-order");
      await flush(el);
      expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
      await confirm(true);

      emit(counter(el), "place-order");
      await flush(el);

      if (change === "same values") {
        expect(setOrderInvoiceChoice).toHaveBeenCalledOnce();
        expect(placeOrder).toHaveBeenCalledTimes(2);
        expect(counter(el).store.lines).toHaveLength(0);
        expect(banner(el)).toBeNull();
      } else {
        expect(setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
        expect(placeOrder).toHaveBeenCalledOnce();
        expect(counter(el).stage).toBe("order");
        expect(banner(el)?.textContent).toContain(t("place.error"));
        expect(counter(el).store.editsLocked).toBe(true);
      }
    },
  );

  it("prepares a fresh attempt after an uncertain placement receives a definite refusal", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockRejectedValueOnce({ code: "working_order.not_open" })
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const updateWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce({ revision: 5 })
      .mockRejectedValue({ code: "working_order.not_open" });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({ sends: true, deadEnds: [], stations: [] });
    const el = await placeCounter({ placeOrder, updateWorkingOrder, askSaleDeadEnds });
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.error"));
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(store.editsLocked).toBe(false);

    emit(counter(el), "place-order");
    await flush(el);

    // The first save's read-back left the basket as stored, so there is nothing to save again; the
    // dead-end check, which a replay skips, shows the third Place is a fresh attempt.
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(askSaleDeadEnds).toHaveBeenCalledTimes(2);
    expect(placeOrder).toHaveBeenCalledTimes(3);
    expect(counter(el).store.lines).toHaveLength(0);
  });

  it("saves a new receipt language before retrying an uncertain placement", async () => {
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network reply lost"))
      .mockResolvedValue({ id: "wo-9", status: "placed" });
    const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 5 });
    const el = await placeCounter({
      placeOrder,
      setOrderReceiptLanguage,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        orderFlow: "ticket_then_pay",
        receiptLanguages: ["en", "es-ES"],
      }),
    });
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    emit(counter(el), "choose-receipt-language");
    await flush(el);
    emit(
      el.shadowRoot!.querySelector("till-reprint-language-dialog")!,
      "reprint-language-confirm",
      {
        language: "es-ES",
      },
    );
    await flush(el);
    expect(setOrderReceiptLanguage).toHaveBeenCalledWith("wo-9", {
      revision: 4,
      expectedEdit: null,
      language: "es-ES",
    });

    emit(counter(el), "place-order");
    await flush(el);

    expect(setOrderReceiptLanguage).toHaveBeenCalledOnce();
    expect(placeOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.lines).toHaveLength(0);
  });

  it("prepares the unchanged lost-Send basket afresh on a replacement server", async () => {
    const placeOrder = vi.fn().mockRejectedValue(new TypeError("Network reply lost"));
    const el = await placeCounter({ placeOrder });
    emit(counter(el), "place-order");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    const replacement = {
      ...api,
      askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: true, deadEnds: [], stations: [] }),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 5 }),
      placeOrder: vi.fn().mockResolvedValue({ id: "wo-9", status: "placed" }),
    };
    el.api = replacement as unknown as TillApi;
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");
    expect(store.lines).toHaveLength(2);
    await flush(el);

    emit(counter(el), "place-order");
    await flush(el);

    expect(replacement.updateWorkingOrder).not.toHaveBeenCalled();
    expect(replacement.askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(replacement.placeOrder).toHaveBeenCalledWith("wo-9", null);
    expect(placeOrder).toHaveBeenCalledOnce();
    expect(counter(el).store.lines).toHaveLength(0);
  });

  it("places edited lines after their save succeeds", async () => {
    const placeOrder = vi.fn().mockResolvedValue({ id: "wo-9", status: "placed" });
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
    const el = await placeCounter({ placeOrder, updateWorkingOrder });
    const store = counter(el).store;
    store.addProduct(store.lines[1]!.product, "1");

    emit(counter(el), "place-order");
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(placeOrder).toHaveBeenCalledWith("wo-9", null);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
  });

  const regionalLostReply = {
    "ca-ES": "El servidor no ha respost. Pot ser que l’estació ja tingui la comanda.",
    "ca-ES-valencia": "El servidor no ha respost. Pot ser que l’estació ja tinga la comanda.",
    "gl-ES": galicianKitchen["place.unconfirmed"],
  } as const;
  for (const language of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`shows the lost-reply retry and placed result in ${language}/${theme}/${width}`, async () => {
          const previous = currentLocale();
          await page.viewport(width, 900);
          const placeOrder = vi
            .fn()
            .mockRejectedValueOnce(new TypeError("Network reply lost"))
            .mockResolvedValue({ id: "wo-9", status: "placed" });
          const el = await placeCounter({
            placeOrder,
            getTill: vi
              .fn()
              .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", locale: language }),
          });
          const host = el.parentElement!;
          host.setAttribute("data-theme", theme);
          try {
            setLocale(language);
            el.requestUpdate();
            await flush(el);
            const send = () =>
              counter(el)
                .shadowRoot!.querySelector("till-tender-pay")!
                .shadowRoot!.querySelector('wt-button[data-foot="send"]')!
                .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
            expect(send().disabled).toBe(false);
            await userEvent.click(send());
            const lostReply =
              language === "en" || language === "es"
                ? t("place.unconfirmed", language)
                : regionalLostReply[language];
            await vi.waitFor(() => expect(banner(el)?.textContent).toContain(lostReply));
            await flush(el);
            expect(appText(el)).toContain(lostReply);
            expect(send().disabled).toBe(false);
            await page.screenshot({
              path: `__screenshots__/a983-place-replay/lost-${language}-${theme}-${width}.png`,
            });

            await userEvent.click(send());
            await vi.waitFor(() => expect(counter(el).store.lines).toHaveLength(0));
            await flush(el);
            expect(banner(el)).toBeNull();
            expect(appText(el)).not.toContain(t("place.error", language));
            await page.screenshot({
              path: `__screenshots__/a983-place-replay/placed-${language}-${theme}-${width}.png`,
            });
          } finally {
            setLocale(previous);
            await page.viewport(1280, 900);
          }
        });

  it("applies it to the counter order at the basket's revision, then loads the order again", async () => {
    const el = await retrieved();

    await previewComp(el);
    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-9", ask);
    await press(el, await confirmSheet(el));

    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...ask, submissionId: expect.any(String) } },
    ]);
    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.revision).toBe(5);
    const draughtBeer = inBasket(el, '[data-draft-row="1"]')!;
    expect(draughtBeer.querySelector(".row-price s")?.textContent).toBe(
      formatMoney("2.50", currentLocale()),
    );
    expect(draughtBeer.querySelector(".row-price")!.textContent).toContain(
      formatMoney("0.00", currentLocale()),
    );
    expect(banner(el)).toBeNull();
    // Acting again starts from the order as it is now.
    await previewComp(el);
    expect(api.previewAdjustment).toHaveBeenLastCalledWith("wo-9", {
      ...ask,
      expectedRevision: 5,
      expectedEdit: null,
    });
  });

  describe("a Free discount that closes the order at 0.00", () => {
    const receipt: TillSaleResult = {
      receiptTrim: {},
      venueAddress: [],
      receiptSettings: { printAddress: false },
      issuer: { venueName: "Filed venue", nif: "B12345678" },
      orderLabel: "Table 4",
      orderNumber: 12,
      invoiceType: "F2",
      invoiceNumber: "F/12",
      issuedAt: "2026-10-17T11:00:00.000Z",
      total: "0.00",
      vatBreakdown: [],
      lines: [
        { descriptions: { en: "Croquettes" }, quantity: "1", gross: "0.00" },
        { descriptions: { en: "Beer" }, quantity: "1", gross: "0.00" },
      ],
      tender: { method: "unpaid" },
      qr: "",
    };
    async function closedByFree(getReceiptPrintStatus: ReturnType<typeof vi.fn>) {
      const el = await retrieved(
        {
          listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValueOnce(heldOrder(4))
            .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
          previewAdjustment: vi
            .fn()
            .mockResolvedValue(
              preview({ reduction: "8.50", billTotal: { before: "8.50", after: "0.00" } }),
            ),
          applyAdjustment: vi
            .fn()
            .mockResolvedValue({ adjustmentIds: [], revision: 5, party: null, invoice: receipt }),
          getReceiptPrintStatus,
        },
        { automaticZone: true },
      );
      await press(el, inBasket(el, "[data-discount-bill]")!);
      await expect.poll(() => sheet(el)).not.toBeNull();
      await chooseReason(el, "Complaint");
      expect(discountKindRadio(sheet(el)!, "free").getAttribute("aria-checked")).toBe("true");
      expect(counter(el).heldOrders.map((row) => row.id)).toEqual(["wo-9"]);
      const confirm = await confirmSheet(el);
      expect(api.applyAdjustment).not.toHaveBeenCalled();
      expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
        t("adjust.bill_goes")
          .replace("{before}", formatMoney("8.50", "en"))
          .replace("{after}", formatMoney("0.00", "en")),
      );
      vi.mocked(api.listWorkingOrders).mockResolvedValue([]);
      await press(el, confirm);
      expect(counter(el).shadowRoot!.querySelector("till-counter-floor")).toBeNull();
      return el;
    }

    it("opens the receipt once and lets the order go", async () => {
      const getReceiptPrintStatus = vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false });
      const el = await closedByFree(getReceiptPrintStatus);

      expect(applied()).toEqual([
        {
          orderId: "wo-9",
          command: {
            expectedEdit: null,
            expectedRevision: 4,
            lineId: null,
            reasonId: "r-complaint",
            note: null,
            action: "discount_percent",
            percentBp: 10000,
            submissionId: expect.any(String),
          },
        },
      ]);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
      expect(documents(el)).toHaveLength(1);
      expect(documents(el)[0]!.result).toEqual(receipt);
      expect(getReceiptPrintStatus).toHaveBeenCalledTimes(1);
      expect(getReceiptPrintStatus).toHaveBeenCalledWith("wo-9");
      expect(banner(el)).toBeNull();
      expect(counter(el).store.lines).toHaveLength(0);
      expect(counter(el).heldOrders).toEqual([]);
    });

    it("keeps the receipt open with its own warning when its print status cannot be read", async () => {
      const getReceiptPrintStatus = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const el = await closedByFree(getReceiptPrintStatus);

      await vi.waitFor(() => expect(documents(el)[0]!.originalReceiptReadFailed).toBe(true));
      expect(documents(el)).toHaveLength(1);
      expect(inDocument(el, '[data-test="original-delivery"]')!.textContent).toContain(
        t("invoice.print_status_failed"),
      );
      expect(getReceiptPrintStatus).toHaveBeenCalledTimes(1);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
      expect(banner(el)).toBeNull();
      expect(appText(el)).not.toContain(t("held.stale"));
      expect(counter(el).store.lines).toHaveLength(0);
    });
  });

  it("still offers Cancel on a dish the kitchen has started", async () => {
    const lines = listing(4);
    lines.lines[0] = { ...lines.lines[0]!, state: "preparing" };
    const el = await retrieved({ getTabLines: vi.fn().mockResolvedValue(lines) });

    expect(inBasket(el, '[data-cancel-line="0"]')).not.toBeNull();
  });

  describe("a dish the kitchen has started since the till read it", () => {
    const startedListing = (revision = 5) => {
      const lines = listing(revision);
      lines.lines[0] = { ...lines.lines[0]!, state: "preparing" };
      return lines;
    };
    const startsMeanwhile = () => ({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockResolvedValue(heldOrder(5)),
      getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(startedListing()),
    });
    const raise = (el: TillApp) => pressIncrease(el);

    const extraStarted = (lines: TabLines): TabLines => {
      const dish = { ...lines.lines[0]!, sentAt: null, firedAt: null, state: null };
      const extra = tabLine({
        id: "l-1x",
        lineNo: 9,
        parentLineNo: 1,
        name: "Garlic sauce",
        productId: "alioli",
        unitPriceGross: "0.00",
        sentAt: "2026-09-30T09:00:00.000Z",
        firedAt: "2026-09-30T09:00:00.000Z",
        state: "preparing",
      });
      return { ...lines, lines: [dish, ...lines.lines.slice(1), extra] };
    };
    it.each([
      ["a started dish", (lines: TabLines) => lines],
      ["a dish whose extra is started", extraStarted],
    ])(
      "reads %s back after a raise as the two lines the server keeps, so a later save does not raise it again",
      async (_, shape) => {
        const raisedOrder = (): HeldOrder => {
          const order = heldOrder(5);
          return {
            ...order,
            lines: [
              ...order.lines,
              { ...order.lines[0]!, workingOrderLineId: "l-3", quantity: "1.000" },
            ],
          } as HeldOrder;
        };
        const raisedListing = (): TabLines => {
          const lines = startedListing(5);
          lines.lines.push({ ...lines.lines[0]!, id: "l-3", lineNo: 3, state: "queued" });
          return lines;
        };
        const updateWorkingOrder = vi
          .fn()
          .mockResolvedValueOnce({ revision: 5 })
          .mockResolvedValue({ revision: 6 });
        const el = await retrieved({
          listWorkingOrders: vi.fn().mockResolvedValue([
            {
              zoneId: null,
              items: [],
              id: "wo-9",
              orderNumber: 12,
              label: "Table 4",
              counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
              total: "8.50",
              outstanding: "4.50",
              hasPayments: true,
              partyId: null,
              billNumber: null,
              billName: null,
              openedAt: "2026-09-30T09:00:00.000Z",
              signals: [],
            },
          ]),
          getBillBalance: vi.fn().mockResolvedValue({
            workingOrderId: "wo-9",
            status: "open",
            total: "8.50",
            received: "4.00",
            reserved: "0.00",
            outstanding: "4.50",
            tips: "0.00",
            payments: [],
          }),
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValueOnce(heldOrder(4))
            .mockResolvedValue(raisedOrder()),
          getTabLines: vi
            .fn()
            .mockResolvedValueOnce(shape(startedListing(4)))
            .mockResolvedValue(raisedListing()),
          updateWorkingOrder,
        });
        await raise(el);
        emit(counter(el), "counter-bill-pay", {});
        await flush(el);

        const first = vi.mocked(updateWorkingOrder).mock.calls[0]![1] as {
          lines: { workingOrderLineId?: string; quantity: string }[];
        };
        expect(first.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
          ["l-1", "2"],
          ["l-2", "1"],
        ]);
        expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
        expect(api.getTabLines).toHaveBeenCalledTimes(2);
        const store = counter(el).store;
        expect(store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
          ["l-1", "1"],
          ["l-2", "1"],
          ["l-3", "1"],
        ]);
        expect(inBasket(el, '[data-cancel-line="0"]')).not.toBeNull();
        expect(inBasket(el, '[data-cancel-line="2"]')).not.toBeNull();

        emit(el.shadowRoot!.querySelector("till-bill-pay-dialog")!, "bill-pay-close");
        await flush(el);
        store.addProduct(store.lines[1]!.product, "1");
        emit(counter(el), "park-order", {});
        await flush(el);

        expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
        const later = vi.mocked(updateWorkingOrder).mock.calls[1]![1] as {
          lines: { workingOrderLineId?: string; quantity: string }[];
          revision: number;
        };
        expect(later.revision).toBe(5);
        expect(later.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
          ["l-1", "1"],
          ["l-2", "1"],
          ["l-3", "1"],
          [undefined, "1"],
        ]);
      },
    );

    it("reads nothing back when a started dish of two is saved as it was beside an unsent dish raised in place", async () => {
      const ofTwo = (order: HeldOrder): HeldOrder =>
        ({
          ...order,
          lines: [{ ...order.lines[0]!, quantity: "2.000" }, order.lines[1]!],
        }) as HeldOrder;
      const listedOfTwo = (lines: TabLines): TabLines => ({
        ...lines,
        lines: [{ ...lines.lines[0]!, quantity: "2.000" }, lines.lines[1]!],
      });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
      const el = await retrieved({
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(ofTwo(heldOrder(4)))
          .mockResolvedValue(ofTwo(heldOrder(5))),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce(listedOfTwo(startedListing(4)))
          .mockResolvedValue(listedOfTwo(startedListing(5))),
        updateWorkingOrder,
      });
      const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
      counter(el).store.setLineQuantity(1, "2");

      emit(counter(el), "park-order", {});
      await flush(el);

      const saved = vi.mocked(updateWorkingOrder).mock.calls[0]![1] as {
        lines: { workingOrderLineId?: string; quantity: string }[];
      };
      expect(saved.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
        ["l-1", "2"],
        ["l-2", "2"],
      ]);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(reads);
    });

    it("reads a started weighed dish back after a raise to exactly one, as the two lines the server keeps", async () => {
      const ham: TillProduct = { ...product("jamon", "Ham", "10.00"), pricingUnit: "weight" };
      const weighed = (revision: number, extra: HeldOrder["lines"] = []): HeldOrder => {
        const order = heldOrder(revision);
        const dish = { ...order.lines[0]!, productId: "jamon", quantity: "0.500", product: ham };
        return { ...order, lines: [dish, order.lines[1]!, ...extra] } as HeldOrder;
      };
      const weighedListing = (revision: number): TabLines => {
        const lines = startedListing(revision);
        lines.lines[0] = {
          ...lines.lines[0]!,
          name: "Ham",
          productId: "jamon",
          quantity: "0.500",
          unitPrecision: 3,
          unitPriceGross: "10.00",
        };
        return lines;
      };
      const raisedListing = (): TabLines => {
        const lines = weighedListing(5);
        lines.lines.push({ ...lines.lines[0]!, id: "l-3", lineNo: 3, state: "queued" });
        return lines;
      };
      const raisedOrder = weighed(5, [
        { ...weighed(5).lines[0]!, workingOrderLineId: "l-3", quantity: "0.500" },
      ]);
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
      const el = await retrieved({
        listWorkingOrders: vi.fn().mockResolvedValue([
          {
            zoneId: null,
            items: [],
            id: "wo-9",
            orderNumber: 12,
            label: "Table 4",
            counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
            total: "7.50",
            outstanding: "3.50",
            hasPayments: true,
            partyId: null,
            billNumber: null,
            billName: null,
            openedAt: "2026-09-30T09:00:00.000Z",
            signals: [],
          },
        ]),
        getBillBalance: vi.fn().mockResolvedValue({
          workingOrderId: "wo-9",
          status: "open",
          total: "7.50",
          received: "4.00",
          reserved: "0.00",
          outstanding: "3.50",
          tips: "0.00",
          payments: [],
        }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(weighed(4))
          .mockResolvedValue(raisedOrder),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce(weighedListing(4))
          .mockResolvedValue(raisedListing()),
        updateWorkingOrder,
      });
      const store = counter(el).store;
      expect(store.lines[0]!.quantity).toBe("0.500");
      store.setLineQuantity(0, "1.000");
      emit(counter(el), "counter-bill-pay", {});
      await flush(el);

      const saved = vi.mocked(updateWorkingOrder).mock.calls[0]![1] as {
        lines: { workingOrderLineId?: string; quantity: string }[];
      };
      expect(saved.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
        ["l-1", "1.000"],
        ["l-2", "1"],
      ]);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      expect(api.getTabLines).toHaveBeenCalledTimes(2);
      expect(store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
        ["l-1", "0.500"],
        ["l-2", "1"],
        ["l-3", "0.500"],
      ]);
    });

    it.each([["working_order.out_of_date", "held.changed_elsewhere"]] as const)(
      "keeps the sentence for %s when the held list cannot be read after the reload",
      async (code, key) => {
        const el = await retrieved({
          ...startsMeanwhile(),
          updateWorkingOrder: vi.fn().mockRejectedValue({ code, status: 409 }),
        });
        await raise(el);
        const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
        vi.mocked(api.listWorkingOrders).mockRejectedValue(new TypeError("Failed to fetch"));

        emit(counter(el), "park-order", {});
        await flush(el);

        expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(heldReads);
        expect(counter(el).store.revision).toBe(5);
        expect(banner(el)!.textContent!.trim()).toBe(t(key));
      },
    );

    describe.each(["working_order.out_of_date"])("when the reload after %s fails", (code) => {
      it.each([
        ["a network error", new TypeError("Failed to fetch"), "held.reread_failed"],
        ["a server fault", { code: "server.internal", status: 500 }, "held.reread_failed"],
        ["the order gone", { code: "working_order.not_found", status: 404 }, "held.stale"],
      ] as const)("%s keeps the basket and shows its own sentence", async (_, failure, key) => {
        const el = await retrieved({
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValueOnce(heldOrder(4))
            .mockRejectedValue(failure),
          updateWorkingOrder: vi.fn().mockRejectedValue({ code, status: 409 }),
        });
        await raise(el);

        emit(counter(el), "park-order", {});
        await flush(el);

        expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
        expect(counter(el).store.revision).toBe(4);
        expect(counter(el).store.dirty).toBe(true);
        expect(banner(el)!.textContent!.trim()).toBe(t(key));
      });
    });
  });

  it("opens the Cancel sheet for a sent Counter dish, sends nothing when it is closed, then refreshes after a cancel", async () => {
    const consent = counterCancellationRead();
    const { context } = consent;
    const getCancellation = vi.fn().mockResolvedValue(consent);
    const cancelItem = vi.fn().mockResolvedValue({ revision: 5 });
    const el = await retrieved({ getCancellation, cancelItem });
    const open = () => el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])");
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    expect(open()).not.toBeNull();
    expect(getCancellation).toHaveBeenCalledWith({ billId: "wo-9" }, "l-1", expect.anything());
    expect(counter(el).store.lines).toHaveLength(2);
    emit(open()!, "cancel-item-close");
    await flush(el);
    expect(cancelItem).not.toHaveBeenCalled();
    expect(open()).toBeNull();
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    emit(open()!, "cancel-item-choice", {
      lineId: "l-1",
      quantity: "2",
      outcome: "remove_charge",
      consent,
    });
    await flush(el, 8);
    expect(cancelItem).toHaveBeenCalledWith(
      { billId: "wo-9" },
      "l-1",
      expect.objectContaining({
        expectedEdit: null,
        quantity: "2",
        outcome: "remove_charge",
        expectedBillRevision: 4,
        expectedContext: context,
      }),
      expect.anything(),
    );
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.revision).toBe(5);
    expect(open()).toBeNull();
  });

  describe("the Counter's Cancel sheet", () => {
    const cancelSheet = (el: TillApp) =>
      el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
    async function opened(
      overrides: Record<string, unknown> = {},
      options?: Parameters<typeof retrieved>[1],
    ) {
      const el = await retrieved(
        {
          getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
          cancelItem: vi.fn().mockResolvedValue({ revision: 5 }),
          ...overrides,
        },
        options,
      );
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      const sheet = cancelSheet(el)!;
      expect(sheet).not.toBeNull();
      await sheet.updateComplete;
      const step = sheet.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
      await step.updateComplete;
      return { el, sheet, step };
    }
    const amountOf = (sheet: TillCancelSheet, words: string) =>
      sheet.shadowRoot!.querySelector(`[data-answer="${words}"]`)!.getAttribute("amount");

    it("is headed for the dish, with no Back, and omits the price", async () => {
      const { sheet, step } = await opened();
      expect(step.heading).toBe("Cancel Croquettes");
      expect(step.shadowRoot!.querySelector(".back")).toBeNull();
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
    });

    it("offers the full measure on the Counter's Cancel sheet", async () => {
      const listed = listing(4);
      Object.assign(listed.lines[0]!, {
        quantity: "250.000",
        countsWholePortions: false,
        unitName: { en: "ml" },
        unitPriceGross: "0.02",
      });
      const order = heldOrder(4);
      order.lines[0]!.quantity = "250.000";
      const read = counterCancellationRead();
      Object.assign(read.context.components[0]!, {
        quantity: "250.000",
        kitchenQuantity: "250.000",
      });
      const { sheet } = await opened({
        getTabLines: vi.fn().mockResolvedValue(listed),
        retrieveWorkingOrder: vi.fn().mockResolvedValue(order),
        getCancellation: vi.fn().mockResolvedValue(read),
      });
      expect(sheet.shadowRoot!.querySelector("wt-count-row")).toBeNull();
      expect(sheet.shadowRoot!.querySelector("[data-whole-quantity]")?.textContent).toContain(
        "250 ml",
      );
    });

    it.each([
      ["says why when the dish's cancellation cannot be read", "refused"],
      ["stays closed and says the dish changed when it is read on another bill", "moved"],
    ])("%s", async (_, answer) => {
      const el = await retrieved({
        getCancellation:
          answer === "refused"
            ? vi.fn().mockRejectedValue({ code: "bill.other_party", status: 409 })
            : vi.fn().mockResolvedValue({ ...counterCancellationRead(), billId: "wo-8" }),
      });
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      await flush(el);
      expect(api.getCancellation).toHaveBeenCalledOnce();
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent?.trim()).toBe(
        codeMessage(answer === "refused" ? "bill.other_party" : "tab.cancel_context_changed"),
      );
    });

    it("closes on Escape, sending nothing", async () => {
      const cancelItem = vi.fn();
      const { el } = await opened({ cancelItem });
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      expect(cancelItem).not.toHaveBeenCalled();
    });

    const croquetasRow = (el: TillApp) =>
      inBasket(el, '[data-cancel-line="0"]')!.closest(".entry")!;

    it("opens every step beside the dish's basket row at 1280 × 800, at one left edge, above Pay, as wide as a table's", async () => {
      await page.viewport(1280, 800);
      try {
        const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
          (name, i) => ({ ...mistake, id: `reason-${i}`, name }),
        );
        const { el, sheet, step } = await opened({
          listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
        });
        const pay = counter(el).shadowRoot!.querySelector(".payment-cell")!;
        const panel = step.shadowRoot!.querySelector(".sheet")!;
        const placed = async (name: string) => {
          await slidIn(panel);
          expect(step.hasAttribute("data-sheet-panel"), name).toBe(true);
          const box = panel.getBoundingClientRect();
          const row = croquetasRow(el).getBoundingClientRect();
          const where = `${name}: ${JSON.stringify({ box, row })}`;
          expect(box.right, where).toBeLessThanOrEqual(row.left);
          expect(box.bottom, where).toBeLessThanOrEqual(pay.getBoundingClientRect().top);
          expect(box.width, where).toBe(412);
          return box.left;
        };
        const lefts = [await placed("answers")];
        await userEvent.click(
          sheet.shadowRoot!.querySelector<HTMLElement>('[data-answer="cancel.started_charge"]')!,
        );
        await expect.poll(() => sheet.shadowRoot!.querySelectorAll("[data-reason]").length).toBe(5);
        lefts.push(await placed("why"));
        expect(new Set(lefts).size, JSON.stringify(lefts)).toBe(1);
      } finally {
        await page.viewport(1280, 900);
      }
    });

    it("opens level with the dish's basket row again after an earlier sheet on it moved up for Why?", async () => {
      await page.viewport(1280, 600);
      try {
        const reasons = ["Entry error", "Sold out", "Guest changed", "Not served", "Other"].map(
          (name, i) => ({ ...mistake, id: `reason-${i}`, name }),
        );
        const { el, sheet, step } = await opened({
          listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
        });
        const top = (panel: WtStepSheet) =>
          panel.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect().top;
        const rowTop = () => croquetasRow(el).getBoundingClientRect().top;
        await expect.poll(() => top(step) - rowTop()).toBeCloseTo(0, 0);
        const first = top(step);
        await userEvent.click(
          sheet.shadowRoot!.querySelector<HTMLElement>('[data-answer="cancel.started_charge"]')!,
        );
        await expect.poll(() => sheet.shadowRoot!.querySelectorAll("[data-reason]").length).toBe(5);
        await expect.poll(() => top(step)).toBeLessThan(first);
        const back = () => step.shadowRoot!.querySelector<HTMLElement>("[part='back']");
        await expect.poll(back).not.toBeNull();
        await userEvent.click(back()!);
        await expect.poll(() => sheet.shadowRoot!.querySelector("[data-answer]")).not.toBeNull();
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => cancelSheet(el)).toBeNull();

        await press(el, inBasket(el, '[data-cancel-line="0"]')!);
        await expect.poll(() => cancelSheet(el)).not.toBeNull();
        const again = cancelSheet(el)!;
        await again.updateComplete;
        const reopened = again.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
        await reopened.updateComplete;
        await expect.poll(() => top(reopened)).toBeCloseTo(first, 0);
      } finally {
        await page.viewport(1280, 900);
      }
    });

    it("rises from the bottom across a phone", async () => {
      await page.viewport(390, 800);
      try {
        const { step } = await opened();
        await frames();
        expect(step.hasAttribute("data-sheet-panel")).toBe(false);
        const box = step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
        expect([box.left, box.right]).toEqual([0, 390]);
      } finally {
        await page.viewport(1280, 900);
      }
    });

    // Twelve reasons make Why? taller than the room below the row.
    it("keeps the dish's basket row whole above every step on a 390 × 844 phone", async () => {
      await page.viewport(390, 844);
      try {
        const reasons = [
          "Entry error",
          "Sold out",
          "Guest changed",
          "Not served",
          "Too slow",
          "Wrong table",
          "Spilt",
          "Cold",
          "Duplicate",
          "Allergy",
          "Late",
          "Other",
        ].map((name, i) => ({ ...mistake, id: `reason-${i}`, name }));
        const { el, sheet, step } = await opened({
          listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
        });
        const panel = step.shadowRoot!.querySelector(".sheet")!;
        const seen = async () => {
          await Promise.all(panel.getAnimations().map((animation) => animation.finished));
          return {
            box: panel.getBoundingClientRect(),
            row: croquetasRow(el).getBoundingClientRect(),
          };
        };
        const rowAbove = async (name: string) => {
          await expect
            .poll(async () => {
              const { box, row } = await seen();
              return row.bottom <= box.top;
            })
            .toBe(true)
            .catch(async (error) => {
              throw new Error(`${name}: ${JSON.stringify(await seen())}`, { cause: error });
            });
          const { box, row } = await seen();
          expect(row.top, name).toBeGreaterThanOrEqual(0);
          expect(Math.round(box.bottom), name).toBe(844);
        };
        await rowAbove("answers");
        await userEvent.click(
          sheet.shadowRoot!.querySelector<HTMLElement>('[data-answer="cancel.started_charge"]')!,
        );
        await expect
          .poll(() => sheet.shadowRoot!.querySelectorAll("[data-reason]").length)
          .toBe(12);
        await rowAbove("why");
      } finally {
        await page.viewport(1280, 900);
      }
    });

    /** Where a boxed row's content should sit, worked out from the space tokens and its box's border:
     * the box's margin plus border, the name's place inside that border, and how far the end content
     * moves in (the box's margin and border and a focus ring's room). */
    const boxedInsets = (row: HTMLElement) => {
      const space = (token: string) => tokenLength(row.getRootNode() as ShadowRoot, token);
      const box = getComputedStyle(row, "::before");
      expect(parseFloat(box.marginLeft)).toBe(space("--wt-space-2"));
      expect(parseFloat(box.marginRight)).toBe(space("--wt-space-2"));
      const margin = space("--wt-space-2") + parseFloat(box.borderLeftWidth);
      return { margin, inside: space("--wt-space-3"), shift: margin + space("--wt-space-1") };
    };

    it.each([390, 1280])(
      "starts a sent row's name where an unsent row's name starts, and moves its price and × inside the box while the row is boxed, its name staying where it was, clear of the box, at %i px",
      async (width) => {
        await page.viewport(width, 800);
        try {
          const el = await retrieved({
            getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
          });
          const lefts = () =>
            [".entry:not(.draft-row) .product-name", ".entry.draft-row .product-name"].map(
              (selector) => inBasket(el, selector)!.getBoundingClientRect().left,
            );
          const ends = () =>
            [".line-total", ".line > wt-button:last-child"].map(
              (selector) =>
                inBasket(el, `.entry:not(.draft-row) ${selector}`)!.getBoundingClientRect().right,
            );
          const [name, quantity] = lefts();
          expect(name).toBe(quantity);
          const [price, remove] = ends();
          await press(el, inBasket(el, '[data-cancel-line="0"]')!);
          await basket(el).updateComplete;
          const row = inBasket(el, ".entry[data-cancelling]")!;
          expect(row).not.toBeNull();
          const { margin, inside, shift } = boxedInsets(row);
          const [boxedName, boxedQuantity] = lefts();
          expect(boxedQuantity).toBe(quantity);
          expect(Math.abs(boxedName! - name!)).toBeLessThanOrEqual(0.5);
          expect(boxedName!).toBeGreaterThanOrEqual(
            row.getBoundingClientRect().left + margin + inside - 0.5,
          );
          const [boxedPrice, boxedRemove] = ends();
          expect(Math.abs(boxedPrice! - (price! - shift))).toBeLessThanOrEqual(0.5);
          expect(Math.abs(boxedRemove! - (remove! - shift))).toBeLessThanOrEqual(0.5);
          for (const end of [boxedPrice!, boxedRemove!])
            expect(end).toBeLessThanOrEqual(row.getBoundingClientRect().right - shift + 0.5);
        } finally {
          await page.viewport(1280, 900);
        }
      },
    );

    it.each([390, 1280])(
      "boxes the basket row it cancels, as an opened row is, its controls a gap clear of the border, and not an identical row, until it closes, at %i px",
      async (width) => {
        await page.viewport(width, 800);
        try {
          const twice = heldOrder(4);
          twice.lines = [...twice.lines, { ...twice.lines[0]!, workingOrderLineId: "l-3" }];
          const lines = listing(4);
          lines.lines = [...lines.lines, { ...lines.lines[0]!, id: "l-3", lineNo: 3 }];
          const el = await retrieved({
            getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
            retrieveWorkingOrder: vi.fn().mockResolvedValue(twice),
            getTabLines: vi.fn().mockResolvedValue(lines),
          });
          const rows = () =>
            [...basket(el).shadowRoot!.querySelectorAll<HTMLElement>(".entry")].filter(
              (row) => row.querySelector("[data-cancel-dish]") !== null,
            );
          const primary = tokenColour(basket(el).shadowRoot!, "--wt-color-primary");
          const gap = tokenLength(basket(el).shadowRoot!, "--wt-space-1");
          const boxed = () =>
            rows().map((row) => {
              const style = getComputedStyle(row, "::before");
              return style.borderTopStyle === "solid"
                ? [style.borderTopWidth, style.borderTopColor]
                : null;
            });
          expect(boxed()).toEqual([null, null]);
          const ends = () =>
            rows().map((row) =>
              [".line-total", ".line > wt-button:last-child"].map(
                (selector) => row.querySelector(selector)!.getBoundingClientRect().right,
              ),
            );
          const closed = ends();
          expect(closed[1]).toEqual(closed[0]);

          await press(el, rows()[1]!.querySelector<HTMLElement>("[data-cancel-dish]")!);
          expect(cancelSheet(el)).not.toBeNull();
          await basket(el).updateComplete;
          expect(boxed()).toEqual([null, ["2px", primary]]);
          const { shift } = boxedInsets(rows()[1]!);
          const open = ends();
          expect(open[0]).toEqual(closed[0]);
          for (const [i, end] of open[1]!.entries())
            expect(Math.abs(end - (closed[1]![i]! - shift))).toBeLessThanOrEqual(0.5);

          const row = rows()[1]!;
          const frame = row.getBoundingClientRect();
          const box = getComputedStyle(row, "::before");
          const borderInnerEnd =
            frame.right - parseFloat(box.marginRight) - parseFloat(box.borderRightWidth);
          const controls = [
            ...row.querySelectorAll<HTMLElement>(
              ".line > wt-button:last-child, .line-actions wt-button",
            ),
          ].map((control) => control.getBoundingClientRect().right);
          expect(row.querySelector("[data-cancel-line]")?.textContent?.trim()).toBe("×");
          expect(row.querySelector("[data-comp-line]")).not.toBeNull();
          const where = JSON.stringify({ frame, margin: box.marginRight, controls });
          expect(Math.max(...controls), where).toBeLessThanOrEqual(borderInnerEnd - gap);

          await userEvent.keyboard("{Escape}");
          await flush(el);
          expect(cancelSheet(el)).toBeNull();
          expect(boxed()).toEqual([null, null]);
        } finally {
          await page.viewport(1280, 900);
        }
      },
    );

    it("shows no amount while the Counter's order holds a whole-bill percentage discount", async () => {
      const discount: PendingDiscountView = {
        id: "d-1",
        lines: [],
        target: { kind: "bill" },
        action: "discount_percent",
        percentBp: 1000,
        amount: null,
        takes: "0.85",
        holds: "yes",
        origin: "given",
        reasonName: "Complaint",
      };
      const { sheet } = await opened({
        retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), discounts: [discount] }),
      });
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
    });

    it("after a refusal for a changed dish, reads the order again and still omits the price", async () => {
      const changed = listing(5);
      changed.lines = changed.lines.map((line) =>
        line.id === "l-1" ? { ...line, unitPriceGross: "5.00" } : line,
      );
      const getCancellation = vi
        .fn()
        .mockResolvedValueOnce(counterCancellationRead())
        .mockResolvedValue({ ...counterCancellationRead(5), billRevision: 5 });
      const { el, sheet } = await opened({
        getCancellation,
        cancelItem: vi.fn().mockRejectedValue({ code: "tab.cancel_context_changed", status: 409 }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockResolvedValue(heldOrder(5)),
        getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(changed),
      });
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await flush(el, 8);
      const message = () =>
        cancelSheet(el)?.shadowRoot!.querySelector("wt-step-sheet .form-message[role=alert]")
          ?.textContent;
      await expect.poll(message).toBe(codeMessage("tab.cancel_context_changed"));
      await cancelSheet(el)!.updateComplete;
      expect(getCancellation).toHaveBeenCalledTimes(2);
      expect(cancelSheet(el)!.consent!.billRevision).toBe(5);
      expect(amountOf(cancelSheet(el)!, "cancel.started_no_charge")).toBeNull();
    });

    it("shows no amount when the cancellation was read at a later revision than the Counter's lines and discounts", async () => {
      const { sheet } = await opened({
        getCancellation: vi
          .fn()
          .mockResolvedValue({ ...counterCancellationRead(5), billRevision: 5 }),
      });
      expect(sheet.consent!.billRevision).toBe(5);
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
    });

    it("omits the amount when the lines, the discounts and the cancellation were all read at one revision", async () => {
      const { sheet } = await opened({
        retrieveWorkingOrder: vi.fn().mockResolvedValue(heldOrder(5)),
        getTabLines: vi.fn().mockResolvedValue(listing(5)),
        getCancellation: vi
          .fn()
          .mockResolvedValue({ ...counterCancellationRead(5), billRevision: 5 }),
      });
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
    });

    it("shows no amount for a dish in a set menu", async () => {
      const setMenus = {
        copies: [
          {
            id: "copy-1",
            setMenuId: "set-menu-1",
            versionId: "v1",
            name: "Set menu",
            priceCents: 1200,
            dishes: [],
          },
        ],
        recorded: {},
        setMenus: [{ lineId: "sm-1", copyId: "copy-1", lineNo: 3 }],
        dishes: [
          {
            lineId: "l-1",
            setMenuLineId: "sm-1",
            place: 0,
            productId: "croquetas",
            variantId: null,
            priceCents: 600,
            countsAsCourseId: "starters",
            movable: false,
          },
        ],
        exact: true,
      } as unknown as HeldOrder["setMenus"];
      const { sheet } = await opened({
        retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), setMenus }),
      });
      expect(sheet.consent).not.toBeNull();
      expect(amountOf(sheet, "cancel.started_no_charge")).toBeNull();
    });

    /** Opens the sheet on Croquettes, then has the box refuse the cancel with `refusal` and answer
     * the reads that follow with `after`. */
    async function refusedThen(
      refusal: Record<string, unknown>,
      after: {
        consent: ReturnType<typeof counterCancellationRead>;
        order?: HeldOrder;
        lines?: TabLines;
      },
      options?: Parameters<typeof retrieved>[1],
    ) {
      const getCancellation = vi
        .fn()
        .mockResolvedValueOnce(counterCancellationRead())
        .mockResolvedValue(after.consent);
      const opening = await opened(
        {
          getCancellation,
          cancelItem: vi.fn().mockRejectedValue(refusal),
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValueOnce(heldOrder(4))
            .mockResolvedValue(after.order ?? heldOrder(5)),
          getTabLines: vi
            .fn()
            .mockResolvedValueOnce(listing(4))
            .mockResolvedValue(after.lines ?? listing(5)),
        },
        options,
      );
      emit(opening.sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: opening.sheet.consent,
      });
      await flush(opening.el, 8);
      return { ...opening, getCancellation };
    }

    const sheetSays = (el: TillApp) => {
      const sheet = cancelSheet(el)?.shadowRoot!.querySelector("wt-step-sheet");
      return sheet == null ? null : sheetRefusal(sheet);
    };
    const waitsElsewhere = {
      code: "order.payment_in_flight",
      status: 409,
      workingOrderId: "wo-elsewhere",
    };

    it("keeps the sheet open naming the other bill a cancel waits for, once the order is read again", async () => {
      const { el, getCancellation } = await refusedThen(waitsElsewhere, {
        consent: counterCancellationRead(),
        order: heldOrder(4),
        lines: listing(4),
      });
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el, 8);
      expect(sheetSays(el)).toBe(
        "Another bill: This order already has a card payment in progress.",
      );
    });

    it("leaves the sheet saying what a cancel waits for when the order cannot be read again", async () => {
      const { el, sheet } = await opened({
        cancelItem: vi.fn().mockRejectedValue(waitsElsewhere),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockRejectedValue(new TypeError("Failed to fetch")),
      });
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await expect.poll(() => banner(el)?.textContent).toContain(t("held.reread_failed"));
      await flush(el, 8);
      expect(sheetSays(el)).toBe(
        "Another bill: This order already has a card payment in progress.",
      );
    });

    it("closes the sheet, saying the order is gone, when another till has paid it", async () => {
      const { el, sheet } = await opened({
        cancelItem: vi.fn().mockRejectedValue({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: "wo-9",
        }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
      });
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await expect.poll(() => banner(el)?.textContent).toContain(t("held.stale"));
      await flush(el, 8);
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent?.trim()).toBe("That order is no longer available.");
    });

    it("after a refusal for a changed dish, shows no amount when the cancellation is read at a later revision than the order", async () => {
      const { el } = await refusedThen(
        { code: "tab.cancel_context_changed", status: 409 },
        { consent: { ...counterCancellationRead(6), billRevision: 6 } },
      );
      await expect.poll(() => cancelSheet(el)?.consent?.billRevision).toBe(6);
      await cancelSheet(el)!.updateComplete;
      expect(amountOf(cancelSheet(el)!, "cancel.started_no_charge")).toBeNull();
    });

    it("closes, saying the dish changed, when the dish read again has nothing left to cancel", async () => {
      const done = counterCancellationRead(5);
      done.context.components = done.context.components.map((component) => ({
        ...component,
        cancelledQuantity: component.quantity,
      }));
      const { el, getCancellation } = await refusedThen(
        { code: "tab.cancel_context_changed", status: 409 },
        { consent: { ...done, billRevision: 5 } },
      );
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    });

    it("closes, saying the dish changed, when the dish read again is on another bill", async () => {
      const { el, getCancellation } = await refusedThen(
        { code: "tab.cancel_context_changed", status: 409 },
        { consent: { ...counterCancellationRead(5), billRevision: 5, billId: "wo-other" } },
      );
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.cancel_context_changed"));
    });

    it("reads the order and the cancellation again when someone else changed the order, keeping the sheet", async () => {
      const { el, getCancellation } = await refusedThen(
        { code: "working_order.out_of_date", status: 409 },
        { consent: { ...counterCancellationRead(5), billRevision: 5 } },
      );
      await expect.poll(() => getCancellation.mock.calls.length).toBe(2);
      await flush(el);
      const sheet = cancelSheet(el)!;
      await sheet.updateComplete;
      expect(counter(el).store.revision).toBe(5);
      expect(sheet.consent!.billRevision).toBe(5);
      expect(sheetRefusal(sheet.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!)).toBe(
        codeMessage("working_order.out_of_date"),
      );
      expect(
        sheet.shadowRoot!.querySelector('[data-answer="cancel.started_no_charge"]'),
      ).not.toBeNull();
    });

    it("reads the order again and closes, saying the dish changed, when the box no longer finds the dish", async () => {
      const gone = heldOrder(5);
      gone.lines = gone.lines.filter((line) => line.workingOrderLineId !== "l-1");
      const lines = listing(5);
      lines.lines = lines.lines.filter((line) => line.id !== "l-1");
      const { el } = await refusedThen(
        { code: "tab.line_not_found", status: 404 },
        { consent: { ...counterCancellationRead(5), billRevision: 5 }, order: gone, lines },
      );
      await expect.poll(() => cancelSheet(el)).toBeNull();
      await flush(el);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      expect(counter(el).store.lines.map((line) => line.workingOrderLineId)).toEqual(["l-2"]);
      expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.cancel_context_changed"));
    });

    it("closes, leaving the order's own sentence, when someone else changed the order and it cannot be read again", async () => {
      const getCancellation = vi.fn().mockResolvedValue(counterCancellationRead());
      const { el, sheet } = await opened({
        getCancellation,
        cancelItem: vi.fn().mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockRejectedValue(new TypeError("Failed to fetch")),
      });
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await expect.poll(() => cancelSheet(el)).toBeNull();
      await flush(el);
      expect(getCancellation).toHaveBeenCalledTimes(1);
      expect(banner(el)!.textContent!.trim()).toBe(t("held.reread_failed"));
    });

    it("keeps a sheet opened again open when the sheet closed before it asks to close", async () => {
      const { el, sheet: first } = await opened();
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      const second = cancelSheet(el)!;
      expect(second).not.toBe(first);
      first.dispatchEvent(new CustomEvent("cancel-item-close", { bubbles: true, composed: true }));
      await flush(el);
      expect(cancelSheet(el)).toBe(second);
    });

    it.each([
      ["someone else changed the order", { code: "working_order.out_of_date", status: 409 }],
      [
        "a free dish comes back with it",
        { code: "tab.free_item_with_dish", reason: "not_listed", status: 409 },
      ],
    ])(
      "closes, saying the dish changed, when %s and the order no longer lists the dish",
      async (_, refusal) => {
        const order = heldOrder(5);
        order.lines = order.lines.filter((line) => line.workingOrderLineId !== "l-1");
        const lines = listing(5);
        lines.lines = lines.lines.filter((line) => line.id !== "l-1");
        const { el, getCancellation } = await refusedThen(refusal, {
          consent: { ...counterCancellationRead(5), billRevision: 5 },
          order,
          lines,
        });
        await expect.poll(() => cancelSheet(el)).toBeNull();
        await flush(el);
        expect(getCancellation).toHaveBeenCalledTimes(1);
        expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
      },
    );

    it("opens no sheet when the read answers after the person opened Find bill over the Counter", async () => {
      const read = deferred<ReturnType<typeof counterCancellationRead>>();
      const el = await retrieved({ getCancellation: vi.fn().mockReturnValue(read.promise) });
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      emit(shell(el), "find-bill");
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
      read.resolve(counterCancellationRead());
      await flush(el);
      expect(cancelSheet(el)).toBeNull();
    });

    describe("on a device with tables as well as counters, starting on Floor", () => {
      const fromFloor = { fromFloor: true };
      const leaveForFloor = (el: TillApp) => emit(shell(el), "screen-select", { screen: "floor" });

      it("opens the sheet for a sent dish on the Counter chosen from the zone menu, and cancels it", async () => {
        const cancelItem = vi.fn().mockResolvedValue({ revision: 5 });
        const { el, sheet } = await opened({ cancelItem }, fromFloor);
        expect(api.getCancellation).toHaveBeenCalledOnce();
        emit(sheet, "cancel-item-choice", {
          lineId: "l-1",
          quantity: "2",
          outcome: "remove_charge",
          consent: sheet.consent,
        });
        await flush(el, 8);
        expect(cancelItem).toHaveBeenCalledWith(
          { billId: "wo-9" },
          "l-1",
          expect.objectContaining({ quantity: "2", outcome: "remove_charge" }),
          expect.anything(),
        );
        expect(counter(el).store.revision).toBe(5);
        expect(cancelSheet(el)).toBeNull();
      });

      it("after a refusal, reads the order again and opens the sheet afresh, saying what failed", async () => {
        const { el, getCancellation } = await refusedThen(
          { code: "tab.cancel_context_changed", status: 409 },
          { consent: { ...counterCancellationRead(5), billRevision: 5 } },
          fromFloor,
        );
        const message = () =>
          cancelSheet(el)?.shadowRoot!.querySelector("wt-step-sheet .form-message[role=alert]")
            ?.textContent;
        await expect.poll(message).toBe(codeMessage("tab.cancel_context_changed"));
        expect(getCancellation).toHaveBeenCalledTimes(2);
        expect(counter(el).store.revision).toBe(5);
      });

      it("opens no sheet when the read answers after the person went to the Floor", async () => {
        const read = deferred<ReturnType<typeof counterCancellationRead>>();
        const el = await retrieved(
          { getCancellation: vi.fn().mockReturnValue(read.promise) },
          fromFloor,
        );
        await press(el, inBasket(el, '[data-cancel-line="0"]')!);
        leaveForFloor(el);
        await flush(el);
        expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
        read.resolve(counterCancellationRead());
        await flush(el);
        expect(cancelSheet(el)).toBeNull();
        expect(banner(el)).toBeNull();
      });

      it("closes the sheet when the person goes to the Floor", async () => {
        const { el } = await opened({}, fromFloor);
        leaveForFloor(el);
        await flush(el);
        expect(cancelSheet(el)).toBeNull();
      });
    });
  });

  describe("focus once the Counter's Cancel sheet closes", () => {
    const cancelSheet = (el: TillApp) =>
      el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
    async function openedByTap(overrides: Record<string, unknown> = {}) {
      const el = await retrieved({
        getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
        cancelItem: vi.fn().mockResolvedValue({ revision: 5 }),
        ...overrides,
      });
      const opener = inBasket(el, '[data-cancel-line="0"]')!;
      await userEvent.click(page.elementLocator(opener));
      await flush(el);
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      return { el, opener };
    }
    const send = (el: TillApp) =>
      emit(cancelSheet(el)!, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: cancelSheet(el)!.consent,
      });

    it("goes back to the Cancel that opened it when Escape closes the sheet", async () => {
      const { el, opener } = await openedByTap();
      await userEvent.keyboard("{Escape}");
      await flush(el, 4);
      expect(cancelSheet(el)).toBeNull();
      await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(opener);
    });

    it("goes back to the Cancel that opened it, drawn again, after a cancel that leaves the dish listed", async () => {
      const { el, opener } = await openedByTap();
      send(el);
      await flush(el, 8);
      expect(cancelSheet(el)).toBeNull();
      expect(counter(el).store.revision).toBe(5);
      const drawnAgain = inBasket(el, '[data-cancel-line="0"]')!;
      expect(drawnAgain.getAttribute("aria-label")).toBe(opener.getAttribute("aria-label"));
      await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(drawnAgain);
    });

    it("goes, as a closed window's does, to the first control the page offers once the dish is gone", async () => {
      const gone = listing(5);
      gone.lines = gone.lines.filter((line) => line.id !== "l-1");
      const order = heldOrder(5);
      const { el } = await openedByTap({
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockResolvedValue({
            ...order,
            lines: order.lines.filter((line) => line.workingOrderLineId !== "l-1"),
          }),
        getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(gone),
      });
      send(el);
      await flush(el, 8);
      expect(cancelSheet(el)).toBeNull();
      expect(inBasket(el, '[data-cancel-line="1"]')).toBeNull();
      const first = [...tabbables(el.shadowRoot!)][0]!;
      expect(first).toBeDefined();
      await expect.poll(() => holds(first, focused())).toBe(true);
    });

    it("goes back to the same dish's Cancel when a row above it is gone after the cancel", async () => {
      const bread = {
        workingOrderLineId: "l-0",
        productId: "pan",
        quantity: "1.000",
        product: product("pan", "Bread", "1.50"),
      };
      const sentBread = tabLine({
        id: "l-0",
        lineNo: 0,
        name: "Bread",
        productId: "pan",
        unitPriceGross: "1.50",
        sentAt: "2026-09-30T09:00:00.000Z",
        firedAt: "2026-09-30T09:00:00.000Z",
        state: "queued",
      });
      const withBread = (order: HeldOrder): HeldOrder => ({
        ...order,
        lines: [bread, ...order.lines],
      });
      const el = await retrieved({
        getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
        cancelItem: vi.fn().mockResolvedValue({ revision: 5 }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(withBread(heldOrder(4)))
          .mockResolvedValue(heldOrder(5)),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce({ ...listing(4), lines: [sentBread, ...listing(4).lines] })
          .mockResolvedValue(listing(5)),
      });
      const opener = inBasket(el, '[data-cancel-line="1"]')!;
      expect(opener.getAttribute("aria-label")).toContain("Croquettes");
      await userEvent.click(page.elementLocator(opener));
      await flush(el);
      await expect.poll(() => cancelSheet(el)).not.toBeNull();
      send(el);
      await flush(el, 8);
      expect(cancelSheet(el)).toBeNull();
      const drawnAgain = inBasket(el, '[data-cancel-line="0"]')!;
      expect(drawnAgain.getAttribute("aria-label")).toContain("Croquettes");
      await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(drawnAgain);
    });
  });

  it("opens the receipt once and lets the order go when a cancel closes a part-paid Counter order", async () => {
    const consent = counterCancellationRead();
    const cancelItem = vi.fn().mockResolvedValue({ revision: 5, invoice: partPaidReceipt });
    const getReceiptPrintStatus = vi
      .fn()
      .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false });
    const el = await retrieved(
      {
        listWorkingOrders: vi
          .fn()
          .mockResolvedValue([{ ...parkedCounterRow, outstanding: "6.00", hasPayments: true }]),
        getBillBalance: vi.fn().mockResolvedValue({
          workingOrderId: "wo-9",
          status: "open",
          total: "8.50",
          received: "2.50",
          reserved: "0.00",
          outstanding: "6.00",
          tips: "0.00",
          payments: [],
        }),
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
        getCancellation: vi.fn().mockResolvedValue(consent),
        cancelItem,
        getReceiptPrintStatus,
        printReceipt: vi.fn().mockResolvedValue(undefined),
      },
      { automaticZone: true },
    );
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    expect(counter(el).heldOrders.map((row) => row.id)).toEqual(["wo-9"]);
    vi.mocked(api.listWorkingOrders).mockResolvedValue([]);
    emit(el.shadowRoot!.querySelector("till-cancel-sheet")!, "cancel-item-choice", {
      lineId: "l-1",
      quantity: "2",
      outcome: "remove_charge",
      consent,
    });
    await flush(el, 8);

    expect(cancelItem).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])")).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    expect(documents(el)).toHaveLength(1);
    expect(documents(el)[0]!.result).toEqual(partPaidReceipt);
    expect(api.printReceipt).not.toHaveBeenCalled();
    expect(getReceiptPrintStatus).toHaveBeenCalledTimes(1);
    expect(getReceiptPrintStatus).toHaveBeenCalledWith("wo-9");
    expect(banner(el)).toBeNull();
    expect(appText(el)).not.toContain(t("held.stale"));
    expect(counter(el).store.lines).toHaveLength(0);
    expect(counter(el).shadowRoot!.querySelector("till-counter-floor")).toBeNull();
    expect(counter(el).heldOrders).toEqual([]);
  });

  describe("a cancel the box confirms after the person went to the Floor", () => {
    /** On a till with tables as well as counters, sends a cancel of Croquettes on Counter order wo-9,
     * goes to the Floor by its tab before the box gives `answer`, then returns to the Counter.
     * `unansweredFirst`: the first try gets no answer, and `answer` is the retry's. */
    async function answeredAfterLeaving(
      answer: { revision: number; invoice?: TillSaleResult },
      overrides: Record<string, unknown>,
      { unansweredFirst = false, refused = false } = {},
    ): Promise<TillApp> {
      const response = deferred<typeof answer>();
      const cancelItem = vi.fn().mockReturnValue(response.promise);
      if (unansweredFirst) cancelItem.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const el = await retrieved(
        {
          getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
          cancelItem,
          ...overrides,
        },
        { fromFloor: true },
      );
      expect(counter(el).store.revision).toBe(4);
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      const sheet = el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
      expect(sheet).not.toBeNull();
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
      emit(shell(el), "screen-select", { screen: "floor" });
      await expect.poll(() => el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      await expect.poll(() => cancelItem.mock.calls.length).toBe(unansweredFirst ? 2 : 1);
      if (refused) response.reject({ code: "adjustment.action_not_allowed" });
      else response.resolve(answer);
      await flush(el, 8);
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el, 8);
      return el;
    }

    /** The order and its lines read at revision 4, then at 5 without Croquettes. */
    function readsWithoutCroquettes() {
      const after = heldOrder(5);
      const afterLines = listing(5);
      return {
        retrieveWorkingOrder: vi
          .fn()
          .mockResolvedValueOnce(heldOrder(4))
          .mockResolvedValue({ ...after, lines: after.lines.slice(1), total: "2.50" }),
        getTabLines: vi
          .fn()
          .mockResolvedValueOnce(listing(4))
          .mockResolvedValue({ ...afterLines, lines: afterLines.lines.slice(1) }),
      };
    }
    const basketRead = (el: TillApp) => ({
      revision: counter(el).store.revision,
      lineIds: counter(el).store.lines.map((line) => line.workingOrderLineId),
    });

    it("shows the cancelled dish gone from the basket", async () => {
      const el = await answeredAfterLeaving({ revision: 5 }, readsWithoutCroquettes());
      expect(basketRead(el)).toEqual({ revision: 5, lineIds: ["l-2"] });
    });

    it("keeps trying a cancel the box did not answer, and shows the dish gone once it does", async () => {
      const el = await answeredAfterLeaving({ revision: 5 }, readsWithoutCroquettes(), {
        unansweredFirst: true,
      });
      expect(basketRead(el)).toEqual({ revision: 5, lineIds: ["l-2"] });
    });

    it.each([true, false])(
      "returns the order to Parked on the next Floor exit after Cancel answers (refused %s)",
      async (refused) => {
        const el = await answeredAfterLeaving({ revision: 5 }, readsWithoutCroquettes(), {
          refused,
        });
        const store = counter(el).store;
        expect(store.id).toBe("wo-9");
        expect(store.revision).toBe(refused ? 4 : 5);
        emit(shell(el), "screen-select", { screen: "floor" });
        await expect.poll(() => el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
        expect(store.lines).toHaveLength(0);
      },
    );

    it("lets the order go when the cancel closed it, asking the box to print the receipt without opening its window", async () => {
      const el = await answeredAfterLeaving(
        { revision: 5, invoice: partPaidReceipt },
        {
          printReceipt: vi.fn().mockResolvedValue(undefined),
          listWorkingOrders: vi.fn(async () =>
            vi.mocked(api.cancelItem).mock.calls.length > 0
              ? []
              : [{ ...parkedCounterRow, outstanding: "6.00", hasPayments: true }],
          ),
          getBillBalance: vi.fn().mockResolvedValue({
            workingOrderId: "wo-9",
            status: "open",
            total: "8.50",
            received: "2.50",
            reserved: "0.00",
            outstanding: "6.00",
            tips: "0.00",
            payments: [],
          }),
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValueOnce(heldOrder(4))
            .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
        },
      );
      expect(documents(el)).toHaveLength(0);
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-9", {
        ifOwed: true,
        signal: expect.any(AbortSignal),
      });
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
      expect(counter(el).store.lines).toHaveLength(0);
      expect(counter(el).heldOrders).toEqual([]);
      expect(banner(el)).toBeNull();
    });

    it("keeps the cancel sheet open over the Counter when Back is pressed while the cancel is being sent, and closes it once the box answers", async () => {
      const response = deferred<{ revision: number }>();
      const cancelItem = vi.fn().mockReturnValue(response.promise);
      const el = await retrieved(
        {
          getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
          cancelItem,
          ...readsWithoutCroquettes(),
        },
        { fromFloor: true },
      );
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      const sheet = el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
      emit(sheet, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
      const address = location.href;

      await pressBack(el);
      await flush(el, 8);
      expect(el.shadowRoot!.querySelector("till-cancel-sheet")).toBe(sheet);
      expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
      await expect.poll(() => location.href).toBe(address);

      response.resolve({ revision: 5 });
      await expect.poll(() => el.shadowRoot!.querySelector("till-cancel-sheet")).toBeNull();
      expect(cancelItem).toHaveBeenCalledTimes(1);
      await expect.poll(() => basketRead(el)).toEqual({ revision: 5, lineIds: ["l-2"] });
    });
  });

  it("rereads the Counter bill after an invoice refusal while keeping its cancellation refusal", async () => {
    const consent = counterCancellationRead();
    const el = await retrieved({
      getCancellation: vi.fn().mockResolvedValue(consent),
      cancelItem: vi.fn().mockRejectedValue({ code: "product.unavailable", status: 409 }),
    });
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    const dialog = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    emit(dialog, "cancel-item-choice", {
      lineId: "l-1",
      quantity: "2",
      outcome: "remove_charge",
      consent,
    });
    await flush(el, 8);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.revision).toBe(5);
    await dialog.updateComplete;
    expect(sheetRefusal(dialog.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!)).toBe(
      codeMessage("product.unavailable"),
    );
  });

  it("carries the party revision when a table bill is cancelled from Counter", async () => {
    const expectedEdit = { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null };
    const consent = counterCancellationRead(9);
    const getCancellation = vi.fn().mockResolvedValue(consent);
    const cancelItem = vi.fn().mockResolvedValue({ revision: 10 });
    const el = await retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), expectedEdit }),
      listWorkingOrders: vi.fn().mockResolvedValue([
        {
          zoneId: null,
          id: "wo-9",
          partyId: "party-4",
          billNumber: 1,
          billName: null,
          orderNumber: 12,
          label: null,
          items: [],
          counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
          total: "8.50",
          outstanding: "8.50",
          hasPayments: false,
          openedAt: "2026-11-11T10:00:00Z",
          signals: [],
        },
      ]),
      getCancellation,
      cancelItem,
    });
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    const dialog = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    expect(dialog).not.toBeNull();
    emit(dialog, "cancel-item-choice", {
      lineId: "l-1",
      quantity: "1",
      outcome: "remove_charge",
      consent,
    });
    await flush(el, 8);
    expect(getCancellation).toHaveBeenCalledWith("party-4", "l-1", expect.anything());
    expect(cancelItem).toHaveBeenCalledWith(
      "party-4",
      "l-1",
      expect.objectContaining({ expectedEdit, expectedPartyRevision: 9 }),
      expect.anything(),
    );
  });

  it.each([
    ["read", undefined, "adjust.unconfirmed", 5],
    ["failed", new TypeError("Reload failed"), "adjust.unconfirmed_unread", 4],
    ["gone", { code: "working_order.not_found", status: 404 }, "held.stale", 4],
  ] as const)(
    "reports the %s result after an unconfirmed Counter cancellation",
    async (_read, failure, message, revision) => {
      const consent = counterCancellationRead();
      const cancelItem = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const el = await retrieved({
        getCancellation: vi.fn().mockResolvedValue(consent),
        cancelItem,
        ...(failure === undefined
          ? {}
          : {
              retrieveWorkingOrder: vi
                .fn()
                .mockResolvedValueOnce(heldOrder(4))
                .mockRejectedValue(failure),
            }),
      });
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      emit(el.shadowRoot!.querySelector("till-cancel-sheet")!, "cancel-item-choice", {
        lineId: "l-1",
        quantity: "1",
        outcome: "remove_charge",
        consent,
      });
      await vi.waitFor(() => expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2), {
        timeout: 5000,
      });
      await flush(el);
      expect(cancelItem).toHaveBeenCalledTimes(3);
      expect(el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])")).toBeNull();
      expect(counter(el).store.revision).toBe(revision);
      expect(banner(el)?.textContent).toBe(t(message));
    },
  );

  it("asks the approver's PIN inside the Counter's Discount sheet, with no window under the app", async () => {
    const el = await retrieved({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      ),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(sheet(el)!.shadowRoot!.querySelectorAll("till-supervisor-override-dialog")).toHaveLength(
      1,
    );
    await pinPad(el, "7777");
    expect(applied()).toEqual([
      {
        orderId: "wo-9",
        command: {
          ...ask,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
  });

  it("asks an approver for their PIN when the reason needs one", async () => {
    const el = await retrieved({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      ),
    });

    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    await pinPad(el, "7777");

    expect(applied()).toEqual([
      {
        orderId: "wo-9",
        command: {
          ...ask,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
  });
});

describe("till-app: a counter save refused for a dish already sent", () => {
  // The till read the Beer as not sent; by the time the basket is saved, it has been.
  const sentListing = (revision: number): TabLines => {
    const lines = listing(revision);
    lines.lines[1] = { ...lines.lines[1]!, sentAt: "2026-09-30T09:05:00.000Z" };
    return lines;
  };
  const sentMeanwhile = () => ({
    retrieveWorkingOrder: vi
      .fn()
      .mockResolvedValueOnce(heldOrder(4))
      .mockResolvedValue(heldOrder(5)),
    getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(sentListing(5)),
  });
  const words = {
    "ticket.already_served": "held.sent_dish_served",
    "ticket.already_started": "held.sent_dish_started",
    "ticket.already_fired": "held.sent_dish_fired",
    "ticket.already_sent": "held.sent_dish_sent",
  } as const;
  const codes = Object.keys(words) as (keyof typeof words)[];
  const removeBeerAddPotatoes = async (el: TillApp) => {
    const store = counter(el).store;
    store.removeLine(1);
    store.addProduct(product("bravas", "Spicy potatoes", "5.00"), "1");
    await flush(el);
  };
  const inLanguage = async (language: "en" | "es", body: () => Promise<void>) => {
    const previous = currentLocale();
    setLocale(language);
    try {
      await body();
    } finally {
      setLocale(previous);
    }
  };

  it.each(
    codes.flatMap((code) =>
      (["en", "es"] as const).map((language) => [language, code] as [typeof language, typeof code]),
    ),
  )(
    "in %s, a Park refused %s loads the order again, says what happened and offers Cancel",
    async (language, code) => {
      const stationName =
        code === "ticket.already_started" && language === "en" ? "Grill" : undefined;
      const updateWorkingOrder = vi.fn().mockRejectedValue({ code, status: 409, stationName });
      const el = await retrieved({ ...sentMeanwhile(), updateWorkingOrder });
      await inLanguage(language, async () => {
        expect(inBasket(el, '[data-cancel-line="1"]')).toBeNull();
        await removeBeerAddPotatoes(el);

        emit(counter(el), "park-order", {});
        await flush(el);

        expect(updateWorkingOrder).toHaveBeenCalledOnce();
        expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
        expect(banner(el)!.textContent!.trim()).toBe(
          stationName === undefined
            ? t(words[code])
            : t("held.sent_dish_started_named").replace("{name}", stationName),
        );
        const store = counter(el).store;
        expect(store.dirty).toBe(false);
        expect(store.revision).toBe(5);
        expect(store.lines.map((line) => [line.workingOrderLineId, line.product.id])).toEqual([
          ["l-1", "croquetas"],
          ["l-2", "cana"],
        ]);
        const cancel = inBasket(el, '[data-cancel-line="1"]')!;
        expect(cancel.textContent!.trim()).toBe("×");
        expect(cancel.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe(
          language === "en" ? "Cancel · Beer" : "Cancelar · Beer",
        );
      });
    },
  );

  it.each([
    ["Send", "place-order", {}, "placeOrder"],
    ["Pay in cash", "confirm-payment", { method: "cash", amount: "10" }, "recordSale"],
    [
      "Pay in cash (work already sent to Grill)",
      "confirm-payment",
      { method: "cash", amount: "10" },
      "recordSale",
      "Grill",
    ],
    ["Pay by card", "collect-card", {}, "pay"],
    ["Pay the rest", "counter-bill-pay", {}, "getBillBalance"],
  ] as const)(
    "a refused %s loads the order again and explains why it cannot go further",
    async (_, event, detail, next, stationName?: string) => {
      const combined = next === "recordSale" || next === "pay";
      const code = stationName === undefined ? "ticket.already_served" : "ticket.already_fired";
      const refuse = vi.fn().mockRejectedValue({ code, status: 409, stationName });
      const onward = vi.fn();
      const el = await (event === "place-order" ? placeCounter : retrieved)({
        ...sentMeanwhile(),
        updateWorkingOrder: combined ? onward : refuse,
        [next]: combined ? refuse : onward,
      });
      await removeBeerAddPotatoes(el);

      emit(counter(el), event, detail);
      await flush(el, 6);

      expect(refuse).toHaveBeenCalledOnce();
      expect(onward).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      expect(banner(el)!.textContent!.trim()).toBe(
        stationName === undefined
          ? t(words[code])
          : t("held.sent_dish_fired_named").replace("{name}", stationName),
      );
      expect(counter(el).store.dirty).toBe(false);
      expect(inBasket(el, '[data-cancel-line="1"]')).not.toBeNull();
    },
  );

  it("says the order could not be read again and offers no Cancel when its lines cannot be read", async () => {
    const el = await retrieved({
      ...sentMeanwhile(),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listing(4))
        .mockRejectedValue(new TypeError("Failed to fetch")),
      updateWorkingOrder: vi.fn().mockRejectedValue({ code: "ticket.already_sent", status: 409 }),
    });
    await removeBeerAddPotatoes(el);

    emit(counter(el), "park-order", {});
    await flush(el);

    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(inBasket(el, '[data-cancel-line="1"]')).toBeNull();
    expect(banner(el)!.textContent!.trim()).toBe(t("held.reread_failed"));
  });
});

describe("till-app: a stored counter order changed elsewhere", () => {
  it("loads the order again after an out-of-date refusal, says what changed, and sends nothing again", async () => {
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockResolvedValue(heldOrder(6, "2.50", "2.000")),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listing(4))
        .mockResolvedValue(listing(6, "2.50", "2.000")),
      applyAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });

    await previewComp(el);
    await press(el, await confirmSheet(el));

    expect(api.applyAdjustment).toHaveBeenCalledOnce();
    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(counter(el).store.revision).toBe(6);
    expect(counter(el).store.lines[1]!.quantity).toBe("2");
    expect(banner(el)!.textContent).toBe(t("adjust.changed_line").replace("{line}", "Beer"));
  });

  it("says the order could not be read again, rather than what changed, when its lines cannot be", async () => {
    const el = await retrieved({
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listing(4))
        .mockRejectedValue(new TypeError("Failed to fetch")),
      applyAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });

    await previewComp(el);
    await press(el, await confirmSheet(el));

    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(offered(el)).toBe(0);
    expect(banner(el)!.textContent).toBe(t("held.reread_failed"));
  });

  it("says the order is no longer available when it has gone by the time it is loaded again", async () => {
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
    });

    await previewComp(el);
    await press(el, await confirmSheet(el));

    expect(api.applyAdjustment).toHaveBeenCalledOnce();
    expect(sheet(el)).toBeNull();
    expect(counter(el).store.revision).toBe(4);
    expect(banner(el)!.textContent).toBe(t("held.stale"));
  });

  it("loads the order again and says the change may have been made when no answer ever comes", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({ applyAdjustment });
    await previewComp(el);

    (await confirmSheet(el)).click();
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(() => expect(banner(el)?.textContent).toBe(t("adjust.unconfirmed")), {
      timeout: 4000,
      interval: 50,
    });

    expect(applyAdjustment).toHaveBeenCalledTimes(3);
    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(banner(el)!.textContent).toBe(t("adjust.unconfirmed"));
  });

  it("says the change may have been made and to check the order, when no answer comes and the read fails", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({
      applyAdjustment,
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await previewComp(el);

    (await confirmSheet(el)).click();
    await vi.waitFor(() => expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2), {
      timeout: 4000,
      interval: 50,
    });
    await flush(el, 6);

    expect(applyAdjustment).toHaveBeenCalledTimes(3);
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("adjust.unconfirmed_unread"));
  });

  it("says the order is no longer available when no answer comes and it has gone by the time it is read again", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({
      applyAdjustment,
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
    });
    await previewComp(el);

    (await confirmSheet(el)).click();
    await vi.waitFor(() => expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2), {
      timeout: 4000,
      interval: 50,
    });
    await flush(el, 6);

    expect(applyAdjustment).toHaveBeenCalledTimes(3);
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("held.stale"));
  });

  it("still says the change may have been made when another order, which has gone, is retrieved while it is read again", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      applyAdjustment,
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementationOnce(() => reload.promise)
        .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
    });
    await previewComp(el);

    (await confirmSheet(el)).click();
    await vi.waitFor(() => expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2), {
      timeout: 4000,
      interval: 50,
    });
    emit(counter(el), "retrieve-order", { id: "wo-gone" });
    await flush(el);
    expect(banner(el)!.textContent).toBe(t("held.stale"));
    reload.resolve(heldOrder(5, "0.00"));
    await flush(el, 6);

    expect(counter(el).store.revision).toBe(5);
    expect(banner(el)!.textContent).toBe(t("adjust.unconfirmed"));
  });

  it("says the change may have been made when no answer comes and the same order is retrieved while it is read again", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      applyAdjustment,
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementationOnce(() => reload.promise)
        .mockResolvedValue(heldOrder(5, "0.00")),
    });
    await previewComp(el);

    (await confirmSheet(el)).click();
    await vi.waitFor(() => expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2), {
      timeout: 4000,
      interval: 50,
    });
    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    expect(counter(el).store.revision).toBe(5);
    reload.resolve(heldOrder(5, "0.00"));
    await flush(el, 6);

    expect(applyAdjustment).toHaveBeenCalledTimes(3);
    expect(banner(el)!.textContent).toBe(t("adjust.unconfirmed_unread"));
  });
});

describe("till-app: an answer after the basket moved on", () => {
  it("leaves a cleared basket alone when the answer comes", async () => {
    const answer = deferred<{ adjustmentIds: string[]; revision: number; party: null }>();
    const el = await retrieved({ applyAdjustment: vi.fn(() => answer.promise) });
    await previewComp(el);
    (await confirmSheet(el)).click();
    await flush(el);

    counter(el).store.clear();
    await flush(el);
    answer.resolve({ adjustmentIds: ["a-1"], revision: 5, party: null });
    await flush(el);

    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
  });

  it("says nothing of a refusal that comes after the basket was cleared", async () => {
    const answer = deferred<never>();
    const el = await retrieved({ applyAdjustment: vi.fn(() => answer.promise) });
    await previewComp(el);
    (await confirmSheet(el)).click();
    await flush(el);

    counter(el).store.clear();
    await flush(el);
    answer.reject({ code: "adjustment.action_not_allowed" });
    await flush(el);

    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });

  it("does not load the order again for an answer that comes after the till locked", async () => {
    const answer = deferred<{ adjustmentIds: string[]; revision: number; party: null }>();
    const el = await retrieved({ applyAdjustment: vi.fn(() => answer.promise) });
    await previewComp(el);
    (await confirmSheet(el)).click();
    await flush(el);

    emit(counter(el), "logout");
    await flush(el);
    answer.resolve({ adjustmentIds: ["a-1"], revision: 5, party: null });
    await flush(el);

    expect(sheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
  });

  it("does not put the order back into a basket cleared while it was being loaded again", async () => {
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation(() => reload.promise),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);

    counter(el).store.clear();
    reload.resolve(heldOrder(5, "0.00"));
    await flush(el);

    expect(counter(el).store.lines).toHaveLength(0);
    expect(counter(el).store.persisted).toBe(false);
  });

  it("closes the sheet when another order is retrieved into the basket", async () => {
    const el = await retrieved();
    await previewComp(el);

    vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({ ...heldOrder(2), id: "wo-10" });
    emit(counter(el), "retrieve-order", { id: "wo-10" });
    await flush(el);

    expect(sheet(el)).toBeNull();
  });
});

describe("till-app: no adjustment while the order is being paid, placed or held", () => {
  const adjustByHand = (el: TillApp) =>
    emit(basket(el), "adjust", {
      kind: "comp",
      counter: true,
      target: { lineId: "l-2", name: "Beer", quantity: "1", total: "2.50", unitTotal: null },
    });

  /** Presses Discount on the beer and holds the reasons' answer until `reasons` resolves. */
  async function pressedWhileReasonsLoad(
    overrides: Record<string, unknown>,
  ): Promise<{ el: TillApp; reasons: ReturnType<typeof deferred<AdjustmentReason[]>> }> {
    const reasons = deferred<AdjustmentReason[]>();
    const el = await retrieved({
      listAdjustmentReasons: vi.fn(() => reasons.promise),
      ...overrides,
    });
    await press(el, (await openedDiscount(el, 1))!);
    expect(api.listAdjustmentReasons).toHaveBeenCalledOnce();
    return { el, reasons };
  }

  it("opens nothing when a card payment of the order starts while the reasons are read", async () => {
    const payment = deferred<{ outcome: "declined" }>();
    const { el, reasons } = await pressedWhileReasonsLoad({ pay: vi.fn(() => payment.promise) });

    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();
    reasons.resolve([complaint]);
    await flush(el);

    expect(sheet(el)).toBeNull();
    payment.resolve({ outcome: "declined" });
    await flush(el);
  });

  it("opens nothing when the order is placed while the reasons are read", async () => {
    const placing = deferred<void>();
    const { el, reasons } = await pressedWhileReasonsLoad({
      placeOrder: vi.fn(() => placing.promise),
    });

    emit(counter(el), "place-order");
    await flush(el);
    expect(api.placeOrder).toHaveBeenCalledOnce();
    reasons.resolve([complaint]);
    await flush(el);

    expect(sheet(el)).toBeNull();
    placing.resolve();
    await flush(el);
  });

  it("opens nothing when the basket is changed while the reasons are read", async () => {
    const { el, reasons } = await pressedWhileReasonsLoad({});

    counter(el).store.setLineQuantity(1, "2");
    await flush(el);
    reasons.resolve([complaint]);
    await flush(el);

    expect(sheet(el)).toBeNull();
    expect(counter(el).store.lines[1]!.quantity).toBe("2");
  });

  it("opens nothing when the same order is retrieved at a new revision while the reasons are read", async () => {
    const { el, reasons } = await pressedWhileReasonsLoad({});

    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    expect(counter(el).store.revision).toBe(5);
    reasons.resolve([complaint]);
    await flush(el);

    expect(sheet(el)).toBeNull();
  });

  it("sends nothing, and says so, when the same order lands at a new revision while the sheet is open", async () => {
    const retrieving = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementationOnce(() => retrieving.promise),
    });

    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    await previewComp(el);
    retrieving.resolve(heldOrder(5, "0.00"));
    await flush(el);
    expect(counter(el).store.revision).toBe(5);
    await press(el, await confirmSheet(el));

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("adjust.basket_changed"));
  });

  it("sends nothing, and says so, when the basket changed while the sheet was open", async () => {
    const el = await retrieved();
    await previewComp(el);
    const store = counter(el).store;

    // A menu check adopts a dish's new version into the basket without asking, sheet or not.
    store.adoptLines(new Map([[1, { ...store.lines[1]! }]]));
    await flush(el);
    await press(el, await confirmSheet(el));

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(sheet(el)).toBeNull();
    expect(store.dirty).toBe(true);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toBe(t("adjust.basket_changed"));
  });

  it("still sends when the same order, at the same revision, is loaded again while the sheet is open", async () => {
    const retrieving = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementationOnce(() => retrieving.promise)
        .mockResolvedValue(heldOrder(5, "0.00")),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listing(4))
        .mockResolvedValueOnce(listing(4))
        .mockResolvedValue(listing(5, "0.00")),
    });

    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    await previewComp(el);
    retrieving.resolve(heldOrder(4));
    await flush(el);
    expect(sheet(el)).not.toBeNull();
    await press(el, await confirmSheet(el));

    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...ask, submissionId: expect.any(String) } },
    ]);
    expect(banner(el)).toBeNull();
    expect(counter(el).store.revision).toBe(5);
  });

  it("offers none, and opens nothing, while a card payment of the order is out", async () => {
    const payment = deferred<{ outcome: "declined" }>();
    const el = await retrieved({ pay: vi.fn(() => payment.promise) });

    emit(counter(el), "collect-card", {});
    await flush(el);

    expect(api.pay).toHaveBeenCalledOnce();
    expect(offered(el)).toBe(0);
    expect(inBasket(el, '[data-cancel-line="0"]')).toBeNull();
    expect(
      basket(el).shadowRoot!.querySelectorAll(".line")[0]!.querySelector(".remove"),
    ).toBeNull();
    adjustByHand(el);
    await flush(el);
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();

    payment.resolve({ outcome: "declined" });
    await flush(el);
    expect(offered(el)).toBeGreaterThan(0);
  });

  it("offers none, and opens nothing, while the order is being placed", async () => {
    const placing = deferred<void>();
    const el = await retrieved({ placeOrder: vi.fn(() => placing.promise) });

    emit(counter(el), "place-order");
    await flush(el);

    expect(api.placeOrder).toHaveBeenCalledOnce();
    expect(offered(el)).toBe(0);
    adjustByHand(el);
    await flush(el);
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    placing.resolve();
    await flush(el);
  });

  it("opens nothing while a changed order is being saved to be held", async () => {
    const saving = deferred<{ revision: number }>();
    const el = await retrieved({ updateWorkingOrder: vi.fn(() => saving.promise) });
    counter(el).store.setLineQuantity(1, "2");
    await flush(el);

    emit(counter(el), "park-order", {});
    await flush(el);

    expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
    adjustByHand(el);
    await flush(el);
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    saving.resolve({ revision: 5 });
    await flush(el);
  });

  it("does not reload a changed counter order after its operator signs out", async () => {
    const saving = deferred<{ revision: number }>();
    const el = await retrieved({ updateWorkingOrder: vi.fn(() => saving.promise) });
    counter(el).store.setLineQuantity(1, "2");
    emit(counter(el), "park-order", {});
    await flush(el);
    expect(api.updateWorkingOrder).toHaveBeenCalledOnce();

    emit(counter(el), "logout");
    await flush(el);
    const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    saving.reject({ code: "working_order.out_of_date" });
    await flush(el);

    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(orderReads);
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("does not pay a changed order after its note save answers for a signed-out operator", async () => {
    const saving = deferred<{
      scope: { workingOrderId: string };
      note: string;
      revision: number;
      ownerRevision: number;
    }>();
    const recordSale = vi.fn();
    const el = await retrieved({
      setKitchenNote: vi.fn(() => saving.promise),
      recordSale,
    });
    const store = counter(el).store;
    store.setLineQuantity(1, "2");
    store.kitchenNote = "Together";
    emit(counter(el), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    expect(api.setKitchenNote).toHaveBeenCalledOnce();

    emit(counter(el), "logout");
    await flush(el);
    saving.resolve({
      scope: { workingOrderId: "wo-9" },
      note: "Together",
      revision: 1,
      ownerRevision: 4,
    });
    await flush(el);

    expect(recordSale).not.toHaveBeenCalled();
  });

  it("does not refresh held orders when a changed-order reread outlives sign-out", async () => {
    const reread = deferred<HeldOrder>();
    const el = await retrieved({
      updateWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation(() => reread.promise),
    });
    counter(el).store.setLineQuantity(1, "2");
    emit(counter(el), "park-order", {});
    await flush(el);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);

    emit(counter(el), "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    reread.resolve(heldOrder(5));
    await flush(el);

    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });
});

describe("till-app: the basket while the order is loaded again", () => {
  it("takes no edit until the order given away is loaded again, and takes edits after", async () => {
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation(() => reload.promise),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(sheet(el)).toBeNull();

    await pressIncrease(el, 1);
    expect(counter(el).store.lines[1]!.quantity).toBe("1");
    expect(counter(el).store.dirty).toBe(false);
    expect(offered(el)).toBe(0);

    reload.resolve(heldOrder(5, "0.00"));
    await flush(el);
    expect(counter(el).store.revision).toBe(5);
    await pressIncrease(el, 1);
    expect(counter(el).store.lines[1]!.quantity).toBe("2");
  });

  it("takes no edit until the order is loaded again after an out-of-date refusal", async () => {
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation(() => reload.promise),
      applyAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(sheet(el)).toBeNull();

    await pressIncrease(el, 1);
    expect(counter(el).store.dirty).toBe(false);

    reload.resolve(heldOrder(6));
    await flush(el);
    expect(counter(el).store.revision).toBe(6);
    await pressIncrease(el, 1);
    expect(counter(el).store.dirty).toBe(true);
  });

  it("keeps an edit made after the same order was retrieved again while it was being read again", async () => {
    const reload = deferred<HeldOrder>();
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementationOnce(() => reload.promise)
        .mockResolvedValue(heldOrder(5, "0.00")),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);

    emit(counter(el), "retrieve-order", { id: "wo-9" });
    await flush(el);
    expect(counter(el).store.revision).toBe(5);
    await pressIncrease(el, 1);
    expect(counter(el).store.lines[1]!.quantity).toBe("2");

    reload.resolve(heldOrder(5, "0.00"));
    await flush(el);
    expect(counter(el).store.lines[1]!.quantity).toBe("2");
    expect(counter(el).store.dirty).toBe(true);
  });
});

describe("till-app: the basket's lock while the order is loaded again", () => {
  const coffee = product("cafe", "Coffee", "1.50");

  async function givenAway(reload: Promise<HeldOrder>): Promise<TillApp> {
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation(() => reload),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    expect(sheet(el)).toBeNull();
    return el;
  }

  it("ends when the order is held, so the next basket takes products", async () => {
    const reload = deferred<HeldOrder>();
    const el = await givenAway(reload.promise);

    emit(counter(el), "park-order", {});
    await flush(el);
    expect(counter(el).store.lineCount).toBe(0);
    counter(el).store.addProduct(coffee, "1");

    expect(counter(el).store.lineCount).toBe(1);
    reload.resolve(heldOrder(5, "0.00"));
    await flush(el);
    expect(counter(el).store.lines.map((line) => line.product.id)).toEqual(["cafe"]);
  });

  it("ends on New sale, so the next basket takes products", async () => {
    const reload = deferred<HeldOrder>();
    const el = await givenAway(reload.promise);

    emit(counter(el), "new-sale");
    await flush(el);
    counter(el).store.addProduct(coffee, "1");

    expect(counter(el).store.lineCount).toBe(1);
  });

  it("ends when the till locks, so the next operator can edit the basket", async () => {
    const reload = deferred<HeldOrder>();
    const el = await givenAway(reload.promise);
    const store = counter(el).store;

    emit(counter(el), "logout");
    await flush(el);
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    store.addProduct(coffee, "1");

    expect(store.lineCount).toBe(3);
    reload.resolve(heldOrder(5, "0.00"));
    await flush(el);
    expect(store.lineCount).toBe(3);
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
  });

  it("says the order could not be read again when the reload gets no answer", async () => {
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    await previewComp(el);
    await press(el, await confirmSheet(el));

    expect(banner(el)!.textContent).toBe(t("held.reread_failed"));
    counter(el).store.addProduct(coffee, "1");
    expect(counter(el).store.lineCount).toBe(3);
  });

  it("ends at the request limit when the reload never answers, and a late answer changes nothing", async () => {
    const reload = deferred<HeldOrder>();
    let signal: AbortSignal | undefined;
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockImplementation((_id: string, options?: { signal?: AbortSignal }) => {
          signal = options?.signal;
          return reload.promise;
        }),
    });
    await previewComp(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      const settle = async () => {
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
      };
      (await confirmSheet(el)).click();
      await settle();
      await settle();
      counter(el).store.addProduct(coffee, "1");
      expect(counter(el).store.lineCount).toBe(2);

      await vi.advanceTimersByTimeAsync(150_000);
      await settle();
      expect(signal?.aborted).toBe(true);
      counter(el).store.addProduct(coffee, "1");
      expect(counter(el).store.lineCount).toBe(3);

      reload.resolve(heldOrder(5, "0.00"));
      await settle();
      await settle();
      expect(counter(el).store.lineCount).toBe(3);
      expect(counter(el).store.revision).toBe(4);
      expect(banner(el)!.textContent).toBe(t("held.reread_failed"));
    } finally {
      vi.useRealTimers();
    }
  });
});

it("station-choice Keep and Discard leave the counter basket and server writes alone", async () => {
  const moveDishStation = vi.fn();
  const el = await retrieved({
    listStations: vi.fn().mockResolvedValue(stations),
    moveDishStation,
  });
  const store = counter(el).store;
  const before = store.lines.map((line) => ({ ...line }));
  const movesBefore = moveDishStation.mock.calls.length;
  emitMakeAt(el, 1);
  await flush(el);
  const form = el.shadowRoot!.querySelector<HTMLElement>("till-station-choice-dialog")!;
  const field =
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const option = Array.from(field.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")).find(
    (o) => o.textContent?.trim() === "Bar",
  )!;
  option.click();
  await flush(el);
  await userEvent.keyboard("{Escape}");
  await flush(el);
  const q = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBe(form);
  expect(field.value).toBe("bar");
  expect(store.lines).toEqual(before);
  await userEvent.keyboard("{Escape}");
  await flush(el);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
  expect(store.lines).toEqual(before);
  expect(moveDishStation.mock.calls.length).toBe(movesBefore);
});

describe("till-app: unsaved adjustment inputs", () => {
  it("cancelling the approver's PIN in the Discount sheet applies nothing and keeps the choice", async () => {
    const el = await retrieved({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      ),
    });
    await previewComp(el);
    await press(el, await confirmSheet(el));
    const proof = approval(el)!;
    await chooseApprover(proof, "m-1");
    await typeApproverPin(proof, "0");
    proof.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => question.open).toBe(false);
    await expect.poll(() => approval(el)).toBeNull();
    expect(sheet(el)).not.toBeNull();
    expect(discountKindRadio(sheet(el)!, "free").getAttribute("aria-checked")).toBe("true");
    expect(inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });
});

describe("A1208 actions on a retrieved row of identical portions", () => {
  const portionsHeld = (): HeldOrder =>
    ({
      ...heldOrder(4),
      lines: ["b-1", "b-2", "b-3"].map((id) => ({
        workingOrderLineId: id,
        productId: "cana",
        quantity: "1.000",
        product: product("cana", "Beer", "2.50"),
      })),
    }) as HeldOrder;
  const portionsListed = (): TabLines => ({
    receiptTradingName: null,
    revision: 4,
    lines: ["b-1", "b-2", "b-3"].map((id, i) =>
      tabLine({
        id,
        lineNo: i + 1,
        name: "Beer",
        productId: "cana",
        unitPriceGross: "2.50",
        portion: true,
        movable: true,
        stationId: "bar",
        sentAt: "2026-10-29T09:00:00.000Z",
        firedAt: "2026-10-29T09:00:00.000Z",
        state: "queued",
      }),
    ),
  });
  const rowOfThree = (overrides: Record<string, unknown> = {}) =>
    retrieved({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(portionsHeld()),
      getTabLines: vi.fn().mockResolvedValue(portionsListed()),
      ...overrides,
    });

  it("shows the three beers as one row of three", async () => {
    const el = await rowOfThree();
    expect(counter(el).store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Beer", "3"],
    ]);
  });

  /** Each beer named, in the set menu beside it. */
  const inMenus = (menus: Record<string, string>) => ({
    ...setMenuBill,
    dishes: Object.entries(menus).map(([lineId, setMenuLineId]) => ({
      ...setMenuBill.dishes[0]!,
      lineId,
      setMenuLineId,
    })),
  });

  it("opens Cancel over both sent beers of one row in two set menus of one kind", async () => {
    const el = await rowOfThree({
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        ...portionsHeld(),
        setMenus: inMenus({ "b-1": "daily-1", "b-3": "daily-2" }),
      }),
      getCancellation: vi.fn().mockResolvedValue(counterCancellationRead()),
    });
    expect(counter(el).store.lines.map((line) => line.quantity)).toEqual(["2", "1"]);
    await userEvent.click(page.elementLocator(inBasket(el, '[data-cancel-line="0"]')!));
    await flush(el);
    expect(api.getCancellation).toHaveBeenCalledWith(
      expect.anything(),
      "b-1",
      expect.objectContaining({ lineIds: ["b-1", "b-3"] }),
    );
  });

  it("keeps sent beers in two kinds of set menu, and a loose one, on their own rows, when the order is opened and once it is saved", async () => {
    const setMenus = inMenus({ "b-1": "daily-1", "b-3": "special-1" });
    const reads = {
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...portionsHeld(), setMenus }),
      getTabLines: vi.fn().mockResolvedValue(portionsListed()),
    };
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
    const placeOrder = vi.fn().mockRejectedValue({ code: "place.refused" });
    const el = await placeCounter({ ...reads, updateWorkingOrder, placeOrder });
    const ids = () => counter(el).store.lines.map((line) => line.workingOrderLineId);
    expect(ids()).toEqual(["b-1", "b-2", "b-3"]);
    counter(el).store.addProduct(product("cana", "Beer", "2.50"), "1");
    emit(counter(el), "place-order", {});
    await flush(el, 8);
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(reads.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["b-1", "b-2", "b-3"]);
  });

  it.each([["data-comp-line", "Complaint", "comp"]] as const)(
    "asks about every beer in the row from %s",
    async (attribute, reason, action) => {
      const el = await rowOfThree();

      await openedDiscount(el, 0);
      await press(el, inBasket(el, `[${attribute}="0"]`)!);
      await expect.poll(() => sheet(el)).not.toBeNull();
      await chooseReason(el, reason);

      expect(api.previewAdjustment).toHaveBeenCalledWith(
        "wo-9",
        expect.objectContaining({ action, lineId: "b-1", lineIds: ["b-1", "b-2", "b-3"] }),
      );
    },
  );

  it("discounts the cheese under every beer in the row when the Discount sheet's What picks it", async () => {
    const cheesed = heldOrder(4);
    withCheese(cheesed, listing(4));
    const { product: cheesedProduct, extras } = cheesed.lines[0]!;
    const held = {
      ...portionsHeld(),
      total: "10.50",
      lines: portionsHeld().lines.map((line) => ({
        ...line,
        product: { ...line.product!, offeredModifiers: cheesedProduct!.offeredModifiers },
        extras,
      })),
    } as HeldOrder;
    const listed = portionsListed();
    listed.lines.push(
      ...["c-1", "c-2", "c-3"].map((id, i) =>
        tabLine({
          id,
          lineNo: i + 4,
          parentLineNo: i + 1,
          listId: "extras",
          name: "Cheese",
          productId: "cheese",
        }),
      ),
    );
    const el = await rowOfThree({
      retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
      getTabLines: vi.fn().mockResolvedValue(listed),
      previewAdjustment: vi.fn(async () => preview({ reduction: "3.00", nominalValue: "3.00" })),
    });

    await press(el, inBasket(el, '[data-comp-line="0"]')!);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await chooseReason(el, "Complaint");
    await tapSheet(el, '[data-discount-target="c-1"]');

    const command = {
      expectedEdit: null,
      expectedRevision: 4,
      lineId: "c-1",
      lineIds: ["c-1", "c-2", "c-3"],
      reasonId: "r-complaint",
      action: "comp",
      note: null,
    };
    expect(vi.mocked(api.previewAdjustment).mock.calls.at(-1)).toEqual(["wo-9", command]);
    await press(el, await confirmSheet(el));
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...command, submissionId: expect.any(String) } },
    ]);
  });

  it("opens the Cancel sheet over every portion in the Counter row", async () => {
    const getCancellation = vi.fn().mockResolvedValue({
      billId: "wo-9",
      billRevision: 4,
      revision: 4,
      context: { billStatus: "open", stage: "not_started", components: [] },
    });
    const el = await rowOfThree({ getCancellation });
    await press(el, inBasket(el, '[data-cancel-line="0"]')!);
    expect(getCancellation).toHaveBeenCalledWith(
      { billId: "wo-9" },
      "b-1",
      expect.objectContaining({ lineIds: ["b-1", "b-2", "b-3"] }),
    );
    const sheet = el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
    expect(sheet.lineIds).toEqual(["b-1", "b-2", "b-3"]);
  });

  describe("a refusal of the Counter row's lines", () => {
    const rowRead = (ids: readonly string[], revision: number) => ({
      billId: "wo-9",
      billRevision: revision,
      revision,
      context: {
        billStatus: "open",
        stage: "not_started",
        components: ids.map((id) => ({
          id: `ticket-${id}`,
          lineId: id,
          state: "queued",
          firedAt: "2026-10-29T09:00:00.000Z",
          requestedAt: null,
          stationId: "bar",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        })),
      },
    });
    /** The row of three opened, then the cancel refused on its lines, after which the box lists
     * `left` of the beers. */
    async function refusedRow(left: readonly string[]) {
      let refused = false;
      const now = () => (refused ? left : ["b-1", "b-2", "b-3"]);
      const getCancellation = vi.fn(
        async (_bill: unknown, lineId: string, options: { lineIds?: string[] }) =>
          rowRead(options.lineIds ?? [lineId], refused ? 5 : 4),
      );
      const el = await rowOfThree({
        getCancellation,
        cancelItem: vi.fn(async () => {
          refused = true;
          throw { code: "management.request_invalid", field: "lineIds" };
        }),
        retrieveWorkingOrder: vi.fn(async () => ({
          ...portionsHeld(),
          revision: refused ? 5 : 4,
          lines: portionsHeld().lines.filter((line) => now().includes(line.workingOrderLineId!)),
        })),
        getTabLines: vi.fn(async () => ({
          ...portionsListed(),
          revision: refused ? 5 : 4,
          lines: portionsListed().lines.filter((line) => now().includes(line.id)),
        })),
      });
      await press(el, inBasket(el, '[data-cancel-line="0"]')!);
      const sheet = el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
      emit(sheet, "cancel-item-choice", {
        lineId: "b-1",
        quantity: "1",
        outcome: "remove_charge",
        consent: sheet.consent,
      });
      await flush(el, 8);
      return { el, getCancellation };
    }
    const sheetOf = (el: TillApp) =>
      el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
    const messageOf = (el: TillApp) =>
      sheetOf(el)?.shadowRoot!.querySelector("wt-step-sheet .form-message[role=alert]")
        ?.textContent;

    it("opens the sheet afresh on the beers left when the order now lists fewer of them, saying the dish changed", async () => {
      const { el, getCancellation } = await refusedRow(["b-2", "b-3"]);
      await expect.poll(() => messageOf(el)).toBe(codeMessage("tab.cancel_context_changed"));
      expect(getCancellation).toHaveBeenLastCalledWith({ billId: "wo-9" }, "b-2", {
        signal: expect.any(AbortSignal),
        lineIds: ["b-2", "b-3"],
      });
      expect(sheetOf(el)!.lineIds).toEqual(["b-2", "b-3"]);
    });

    it("closes, saying the dish changed, when the order lists none of them", async () => {
      const { el } = await refusedRow([]);
      await expect.poll(() => sheetOf(el)).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    });

    it("keeps the whole row, saying only that the request failed, when the order still lists every beer", async () => {
      const { el } = await refusedRow(["b-1", "b-2", "b-3"]);
      await expect.poll(() => messageOf(el)).toBe(codeMessage("server.internal"));
      const sheet = sheetOf(el)!;
      await sheet.updateComplete;
      expect(sheet.lineIds).toEqual(["b-1", "b-2", "b-3"]);
      expect(sheet.consent!.billRevision).toBe(5);
      expect(sheet.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!.busy).toBe(false);
    });
  });

  it("moves every beer in the row to the chosen station", async () => {
    const el = await rowOfThree({
      listStations: vi.fn().mockResolvedValue(stations),
      moveDishStation: vi.fn().mockResolvedValue({ revision: 5 }),
    });
    await openCounterMove(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-station-choice-dialog")!, "station-chosen", {
      stationId: "grill",
    });
    await flush(el);

    expect(api.moveDishStation).toHaveBeenCalledWith(
      "wo-9",
      expect.objectContaining({ lineIds: ["b-1", "b-2", "b-3"], stationId: "grill" }),
      expect.anything(),
    );
  });
});

describe("till-app: the Counter's discounts open the Discount sheet", () => {
  const onTheHouse: AdjustmentReason = {
    ...complaint,
    id: "r-house",
    name: "On the house",
    actions: ["comp"],
  };
  const houseAsk = { ...ask, reasonId: "r-house" };

  /** Retrieves wo-9, with the held list read, and taps the basket's Discount… at `selector`: the
   * saved dish opens from its row. */
  async function opened(selector: string, overrides: Record<string, unknown> = {}) {
    const el = await retrieved(
      { listAdjustmentReasons: vi.fn().mockResolvedValue([onTheHouse, complaint]), ...overrides },
      { automaticZone: true },
    );
    if (selector === "[data-discount-bill]") await userEvent.click(inBasket(el, ".bill-menu")!);
    const choice =
      selector === '[data-comp-line="1"]' ? await openedDiscount(el, 1) : inBasket(el, selector);
    const opener =
      selector === '[data-comp-line="1"]'
        ? (inBasket(el, '[data-draft-row="1"]') ?? choice!)
        : choice!;

    const dish = inBasket(el, "[data-draft-dish-sheet][data-open]");
    if (dish) await endSlideOf(dish);
    await userEvent.click(page.elementLocator(choice!));
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheet(el)!.updateComplete;
    return { el, opener };
  }

  it("names the Counter dish once after an unanswered How much preview", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      previewAdjustment: vi.fn().mockRejectedValue(new TypeError()),
    });
    await tapSheet(el, '[data-reason="r-complaint"]');
    expect(inSheet(el, "[data-first-read-retry]")).not.toBeNull();
    expect(inSheet(el, "[data-discount-title]")).toBeNull();
  });

  it("keeps the Counter dish above the inset retry while no box takes sales", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      previewAdjustment: vi.fn().mockRejectedValue({ code: "server.waiting_sales" }),
    });
    const name = inSheet(el, "[data-discount-title]")!.textContent;
    await tapSheet(el, '[data-reason="r-house"]');
    expect.soft(inSheet(el, "[data-discount-title]")?.textContent).toBe(name);
    expect(inSheet(el, "[data-sheet-message] [data-first-read-retry]")).not.toBeNull();
  });

  it("opens a dish's Discount… as a panel beside its basket row at 1280 × 800, with no Back, and Escape gives focus back", async () => {
    await page.viewport(1280, 800);
    try {
      const { el, opener } = await opened('[data-comp-line="0"]');
      expect(sheet(el)!.anchor).toBe(opener);
      expect(sheet(el)!.clear).toBe(opener.closest(".entry"));
      expect(sheet(el)!.backLabel).toBe("");
      const step = sheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
      await expect
        .poll(() => sheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
        .toBe(2);
      await slidIn(step.shadowRoot!.querySelector(".sheet")!);
      expect(step.hasAttribute("data-sheet-panel")).toBe(true);
      const box = step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
      const row = opener.closest(".entry")!.getBoundingClientRect();
      const pay = counter(el).shadowRoot!.querySelector(".payment-cell")!.getBoundingClientRect();
      const where = JSON.stringify({ box, row, pay });
      expect(box.right, where).toBeLessThanOrEqual(row.left);
      expect(box.bottom, where).toBeLessThanOrEqual(pay.top);
      expect(box.width, where).toBe(412);
      await userEvent.keyboard("{Escape}");
      await flush(el, 4);
      expect(sheet(el)).toBeNull();
      await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(opener);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("keeps a dish's Discount… panel inside the demo sale at 1280 × 800, however many reasons it lists", async () => {
    await page.viewport(1280, 800);
    try {
      const reasons = Array.from({ length: 12 }, (_, i) => ({
        ...complaint,
        id: `r-${i}`,
        name: `Reason ${i}`,
      }));
      const { el } = await opened('[data-comp-line="0"]', {
        getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: "demo" }),
        listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
      });
      expect(el.shadowRoot!.querySelector("[data-test=mode-indicator]")).toBeNull();
      const step = sheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
      await expect
        .poll(() => sheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
        .toBe(12);
      await frames();
      expect(step.hasAttribute("data-sheet-panel")).toBe(true);
      const box = step.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
      const column = counter(el).shadowRoot!.querySelector(".basket-cell")!.getBoundingClientRect();
      const where = JSON.stringify({ box, column });
      expect(column.top, where).toBeGreaterThanOrEqual(0);
      expect(box.top, where).toBeGreaterThanOrEqual(column.top);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("anchors on the row holding the Discount… of a saved dish not yet sent, which has no Cancel", async () => {
    const { el, opener } = await opened('[data-comp-line="1"]');
    expect(inBasket(el, '[data-cancel-line="1"]')).toBeNull();
    expect(opener.getAttribute("data-draft-row")).toBe("1");
    expect(sheet(el)!.anchor).toBe(opener);
    expect(sheet(el)!.clear).toBe(opener.closest(".entry"));
    await userEvent.keyboard("{Escape}");
    await flush(el, 4);
    expect(sheet(el)).toBeNull();
    await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(opener);
  });

  it("raises Discount the bill from the bottom, with no anchor and no Back", async () => {
    const { el } = await opened("[data-discount-bill]");
    expect(sheet(el)!.anchor).toBeNull();
    expect(sheet(el)!.backLabel).toBe("");
  });

  /** What the box answers, read fresh, for wo-9 having taken `received` of its €8.50. */
  const taken = (received: string, outstanding: string) => ({
    workingOrderId: "wo-9",
    revision: 4,
    status: "open",
    total: "8.50",
    received,
    reserved: "0.00",
    outstanding,
    tips: "0.00",
    payments: [],
  });

  it("applies a one-tap Free at once on an order the held list, and the box read again, say has taken nothing", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(taken("0.00", "8.50"));
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance,
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "8.50", after: "6.00" } })),
    });
    expect(counter(el).heldOrders.map((row) => row.id)).toEqual(["wo-9"]);
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    expect(getBillBalance).toHaveBeenCalledWith("wo-9", expect.anything());
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...houseAsk, submissionId: expect.any(String) } },
    ]);
  });

  it("stops a one-tap Free on How much when the box, read again, has taken a payment the held list missed that the Free reaches, and its button applies", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(taken("2.50", "6.00"));
    const { el } = await opened('[data-comp-line="0"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance,
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
    });
    expect(counter(el).heldOrders[0]!.outstanding).toBe("8.50");
    await tapSheet(el, '[data-reason="r-house"]');
    await flush(el, 6);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(getBillBalance).toHaveBeenCalledWith("wo-9", expect.anything());
    const confirm = await confirmSheet(el);
    expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
      t("adjust.bill_goes")
        .replace("{before}", formatMoney("8.50", "en"))
        .replace("{after}", formatMoney("2.50", "en")),
    );
    await userEvent.click(confirm);
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 4);
    expect(api.applyAdjustment).toHaveBeenCalledOnce();
  });

  it("weighs the sheet against the held list once it has refreshed above what the box last said the order had taken", async () => {
    const { el } = await opened('[data-comp-line="0"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("2.50", "6.00")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await confirmSheet(el);
    expect(sheet(el)!.received).toBe("2.50");
    // The held list as a later read lists it. "10.00" sorts below "2.50" as text, so only a
    // comparison of amounts picks it.
    (el as unknown as { heldOrders: HeldOrderSummary[] }).heldOrders = [
      { ...parkedCounterRow, counter: true, total: "12.50", outstanding: "2.50" },
    ];
    await flush(el);
    expect(sheet(el)!.received).toBe("10.00");
  });

  it("stops a one-tap Free on How much when the box cannot be read again for what the order has taken", async () => {
    const getBillBalance = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance,
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "8.50", after: "6.00" } })),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await flush(el, 6);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(getBillBalance).toHaveBeenCalledOnce();
    await confirmSheet(el);
    expect(sheet(el)!.refusal).toBeNull();
  });

  it("applies nothing when the till locks, closing the sheet, while the box is read again for what the order has taken", async () => {
    let answer!: (value: ReturnType<typeof taken>) => void;
    const getBillBalance = vi.fn(
      () => new Promise<ReturnType<typeof taken>>((resolve) => (answer = resolve)),
    );
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance,
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "8.50", after: "6.00" } })),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => getBillBalance.mock.calls.length).toBe(1);
    emit(counter(el), "logout");
    await expect.poll(() => sheet(el)).toBeNull();
    answer(taken("0.00", "8.50"));
    await flush(el, 6);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(sheet(el)).toBeNull();
  });

  it("stops a one-tap Free on How much when the held list does not hold the order, and its button applies", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "8.50", after: "6.00" } })),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    await tapSheet(el, "[data-discount-confirm]");
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...houseAsk, submissionId: expect.any(String) } },
    ]);
  });

  it.each([
    { opens: "a dish", selector: '[data-comp-line="1"]', lineId: ask.lineId, held: true },
    { opens: "the whole bill", selector: "[data-discount-bill]", lineId: null, held: true },
    {
      opens: "a dish of an order the held list does not hold",
      selector: '[data-comp-line="1"]',
      lineId: ask.lineId,
      held: false,
    },
  ])(
    "takes an exact typed amount off $opens with one press",
    async ({ selector, lineId, held }) => {
      const { el } = await opened(selector, {
        listAdjustmentReasons: vi
          .fn()
          .mockResolvedValue([{ ...complaint, actions: ["discount_amount"] }]),
        listWorkingOrders: vi.fn().mockResolvedValue(held ? [parkedCounterRow] : []),
        getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
        previewAdjustment: vi.fn().mockResolvedValue(
          preview({
            reduction: "1.00",
            nominalValue: "1.00",
            billTotal: { before: "8.50", after: "7.50" },
          }),
        ),
      });
      await tapSheet(el, '[data-reason="r-complaint"]');
      emit(inSheet(el, 'wt-price-input[name="amount"]')!, "wt-change", { value: "1" });
      await flush(el);
      await tapSheet(el, "[data-discount-confirm]");
      await expect.poll(() => sheet(el)).toBeNull();
      expect(applied()).toEqual([
        {
          orderId: "wo-9",
          command: {
            ...ask,
            lineId,
            action: "discount_amount",
            amount: "1",
            submissionId: expect.any(String),
          },
        },
      ]);
    },
  );

  it("waits for a second press on an amount that takes an order the held list does not hold to what the box says it has taken", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      listAdjustmentReasons: vi
        .fn()
        .mockResolvedValue([{ ...complaint, actions: ["discount_amount"] }]),
      getBillBalance: vi.fn().mockResolvedValue(taken("7.50", "1.00")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "1.00",
          nominalValue: "1.00",
          billTotal: { before: "8.50", after: "7.50" },
        }),
      ),
    });
    await tapSheet(el, '[data-reason="r-complaint"]');
    emit(inSheet(el, 'wt-price-input[name="amount"]')!, "wt-change", { value: "1" });
    await flush(el);
    await tapSheet(el, "[data-discount-confirm]");
    await flush(el, 6);
    expect(inSheet(el, "[data-discount-fact]")).not.toBeNull();
    expect(applied()).toEqual([]);
  });

  it("stops a one-tap Free that takes a part-paid order to what it has taken", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([{ ...parkedCounterRow, outstanding: "4.50", hasPayments: true }]),
      getBillBalance: vi.fn().mockResolvedValue({
        workingOrderId: "wo-9",
        status: "open",
        total: "8.50",
        received: "4.00",
        reserved: "0.00",
        outstanding: "4.50",
        tips: "0.00",
        payments: [],
      }),
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(
          preview({ reduction: "4.50", billTotal: { before: "8.50", after: "4.00" } }),
        ),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
      t("adjust.bill_goes")
        .replace("{before}", formatMoney("8.50", "en"))
        .replace("{after}", formatMoney("4.00", "en")),
    );
  });

  it("names, in the approval step, the Counter order's held discount it takes past its limit", async () => {
    const held: PendingDiscountView = {
      id: "d-50",
      lines: [],
      target: { kind: "bill" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      takes: "0.85",
      holds: "yes",
      origin: "given",
      reasonName: "Regular",
    };
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...heldOrder(4), discounts: [held] }),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          billTotal: { before: "8.50", after: "6.00" },
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: null, percentBp: null },
          },
          pastLimits: {
            discounts: [{ discountId: "d-50", reasonId: "r-1", takes: "4.00", over: "1.00" }],
          },
        }),
      ),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(sheet(el)).not.toBeNull();
    expect(approval(el)!.reason).toBe(
      "With this discount, Regular discounts take €4.00, €1.00 over its limit.",
    );
  });

  it("puts focus on the dish's Discount…, drawn again, after a discount that leaves it listed", async () => {
    const { el, opener } = await opened('[data-comp-line="0"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 8);
    expect(sheet(el)).toBeNull();
    expect(counter(el).store.revision).toBe(5);
    const drawnAgain = inBasket(el, '[data-comp-line="0"]')!;
    expect(drawnAgain.getAttribute("aria-label")).toBe(opener.getAttribute("aria-label"));
    await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(drawnAgain);
  });

  it("puts focus on a saved dish's row, closed when the order is read again, after a discount from its sheet that leaves it listed", async () => {
    const { el } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "2.50",
          nominalValue: "2.50",
          billTotal: { before: "8.50", after: "6.00" },
        }),
      ),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 8);
    expect(sheet(el)).toBeNull();
    expect(counter(el).store.revision).toBe(5);
    const row = inBasket(el, '[data-draft-row="1"]')!;
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(row);
  });

  it("puts focus on the Remove of the Free a one-tap Free added under the dish, whose Discount… is gone", async () => {
    const free: PendingDiscountView = {
      id: "d-free",
      lines: [{ lineId: "l-1", takes: "6.00" }],
      target: { kind: "line", lineId: "l-1" },
      action: "comp",
      percentBp: null,
      amount: null,
      takes: "6.00",
      holds: "yes",
      origin: "given",
      reasonName: "On the house",
    };
    const { el } = await opened('[data-comp-line="0"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockResolvedValue({ ...heldOrder(5), discounts: [free] }),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 8);
    expect(sheet(el)).toBeNull();
    expect(inBasket(el, '[data-comp-dish~="l-1"]')).toBeNull();
    const remove = () =>
      [...basket(el).shadowRoot!.querySelectorAll("till-bill-discount-row")]
        .map((row) => row.shadowRoot!.querySelector('[data-discount-remove="d-free"]'))
        .find((control) => control !== null) ?? null;
    await expect.poll(remove).not.toBeNull();
    await expect.poll(() => holds(remove()!, focused())).toBe(true);
  });

  it("puts focus on the same dish's Discount… when a row above it is gone after the discount", async () => {
    const bread = {
      workingOrderLineId: "l-0",
      productId: "pan",
      quantity: "1.000",
      product: product("pan", "Bread", "1.50"),
    };
    const sentBread = tabLine({
      id: "l-0",
      lineNo: 0,
      name: "Bread",
      productId: "pan",
      unitPriceGross: "1.50",
      sentAt: "2026-09-30T09:00:00.000Z",
      firedAt: "2026-09-30T09:00:00.000Z",
      state: "queued",
    });
    const { el, opener } = await opened('[data-comp-line="1"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce({ ...heldOrder(4), lines: [bread, ...heldOrder(4).lines] })
        .mockResolvedValue(heldOrder(5)),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce({ ...listing(4), lines: [sentBread, ...listing(4).lines] })
        .mockResolvedValue(listing(5)),
    });
    expect(opener.getAttribute("aria-label")).toContain("Croquettes");
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 8);
    expect(sheet(el)).toBeNull();
    const drawnAgain = inBasket(el, '[data-comp-line="0"]')!;
    expect(drawnAgain.getAttribute("aria-label")).toContain("Croquettes");
    await expect.poll(() => basket(el).shadowRoot!.activeElement).toBe(drawnAgain);
  });

  it("leaves focus on Find bill's search, opened and focused while the order was read again after a bill discount", async () => {
    const held = deferred<(typeof parkedCounterRow)[]>();
    const { el } = await opened("[data-discount-bill]", {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([parkedCounterRow])
        .mockReturnValue(held.promise),
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "8.50", after: "6.00" } })),
    });
    await tapSheet(el, '[data-reason="r-complaint"]');
    await userEvent.click(await confirmSheet(el));
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await expect.poll(() => sheet(el)).toBeNull();
    emit(shell(el), "find-bill");
    await flush(el);
    const screen = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-find-bill-screen",
    )!;
    await screen.updateComplete;
    const search = screen
      .shadowRoot!.querySelector('wt-input[name="search"]')!
      .shadowRoot!.querySelector("input")!;
    search.focus();
    expect(focused()).toBe(search);
    held.resolve([parkedCounterRow]);
    await flush(el, 8);
    await frames();
    expect(focused()).toBe(search);
  });

  it("puts focus on the first control the page offers once the discounted dish is gone", async () => {
    const gone = listing(5);
    gone.lines = gone.lines.filter((line) => line.id !== "l-1");
    const order = heldOrder(5);
    const { el } = await opened('[data-comp-line="0"]', {
      listWorkingOrders: vi.fn().mockResolvedValue([parkedCounterRow]),
      getBillBalance: vi.fn().mockResolvedValue(taken("0.00", "8.50")),
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "6.00",
          nominalValue: "6.00",
          billTotal: { before: "8.50", after: "2.50" },
        }),
      ),
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(heldOrder(4))
        .mockResolvedValue({
          ...order,
          lines: order.lines.filter((line) => line.workingOrderLineId !== "l-1"),
        }),
      getTabLines: vi.fn().mockResolvedValueOnce(listing(4)).mockResolvedValue(gone),
    });
    await tapSheet(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 8);
    expect(sheet(el)).toBeNull();
    expect(inBasket(el, '[data-comp-dish~="l-1"]')).toBeNull();
    const first = [...tabbables(el.shadowRoot!)][0]!;
    expect(first).toBeDefined();
    await expect.poll(() => holds(first, focused())).toBe(true);
  });
});

describe("till-app: an extra's Cancel on the Counter", () => {
  const extraSheet = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillExtraCancelSheet>("till-extra-cancel-sheet:not([inert])");
  const inExtra = (el: TillApp, selector: string) =>
    extraSheet(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
  async function tapExtra(el: TillApp, selector: string): Promise<void> {
    await expect.poll(() => inExtra(el, selector), { message: selector }).not.toBeNull();
    pastEarlyPress();
    await userEvent.click(page.elementLocator(inExtra(el, selector)!));
    await flush(el);
    await extraSheet(el)?.updateComplete;
  }
  const expectedEdit = { billId: "wo-9", editorVersion: 7, draftId: null, draftRevision: null };
  const cancelAsk = {
    expectedEdit,
    expectedRevision: 4,
    lineId: "l-extra",
    reasonId: "r-mistake",
    action: "cancel",
    note: null,
  };
  const other: AdjustmentReason = { ...mistake, id: "r-other", name: "Other", noteRequired: true };
  const byServed = { by: "served", permission: "adjustment.approve" } as const;
  /** wo-9 as the held list and the box both give it: €9.50, of which `received` is taken. */
  const listedOrder = (received: string, outstanding: string) => ({
    ...parkedCounterRow,
    total: "9.50",
    outstanding,
    hasPayments: received !== "0.00",
  });
  const balance = (received: string, outstanding: string) => ({
    workingOrderId: "wo-9",
    revision: 4,
    status: "open",
    total: "9.50",
    received,
    reserved: "0.00",
    outstanding,
    tips: "0.00",
    payments: [],
  });
  const leaves = (after: string) =>
    preview({ reduction: "1.00", nominalValue: "1.00", billTotal: { before: "9.50", after } });
  /** The box's cancellation read of the Croquettes (l-1) with its Cheese, the dish's ticket in
   * `state`. */
  const dishRead = (state: TabLine["state"]) => {
    const read = counterCancellationRead();
    const dish = { ...read.context.components[0]!, quantity: "1.000", kitchenQuantity: "1.000" };
    return {
      ...read,
      context: {
        ...read.context,
        stage: state === "preparing" || state === "ready" ? "started" : "not_started",
        components: [
          { ...dish, state },
          {
            ...dish,
            id: null,
            lineId: "l-extra",
            state: null,
            firedAt: null,
            stationId: null,
            kitchenQuantity: null,
          },
        ],
      },
    };
  };

  /** Retrieves wo-9 with a sent Croquettes and its €1.00 Cheese (l-extra), nothing paid, and opens
   * the Cheese's Cancel. The box's cancellation read gives the dish's kitchen state as the basket
   * loaded it, unless `overrides` replaces `getCancellation`. */
  async function opened(
    overrides: Record<string, unknown> = {},
    dish: (listed: TabLines) => void = () => {},
  ) {
    const held = heldOrder(4);
    held.expectedEdit = expectedEdit;
    const listed = listing(4);
    withCheese(held, listed);
    dish(listed);
    const el = await retrieved(
      {
        retrieveWorkingOrder: vi.fn().mockResolvedValueOnce(held).mockResolvedValue(heldOrder(5)),
        getTabLines: vi.fn().mockResolvedValueOnce(listed).mockResolvedValue(listing(5)),
        listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
        getBillBalance: vi.fn().mockResolvedValue(balance("0.00", "9.50")),
        listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake, other]),
        previewAdjustment: vi.fn().mockResolvedValue(leaves("8.50")),
        getCancellation: vi.fn(async () => dishRead(listed.lines[0]!.state)),
        ...overrides,
      },
      { automaticZone: true },
    );
    const opener = inBasket(el, "[data-cancel-extra]")!;
    expect(opener).not.toBeNull();
    await userEvent.click(page.elementLocator(opener));
    await flush(el);
    await expect.poll(() => extraSheet(el)).not.toBeNull();
    await extraSheet(el)!.updateComplete;
    return { el, opener };
  }

  it("retries only the lost extra preview even when the bill still has money due", async () => {
    const wait = deferred<AdjustmentPreview>();
    const previewAdjustment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockReturnValueOnce(wait.promise);
    const { el } = await opened({ previewAdjustment });
    await tapExtra(el, '[data-reason="r-mistake"]');
    expect(inExtra(el, "[data-first-read-retry]")).not.toBeNull();
    await tapExtra(el, "[data-first-read-retry]");
    expect(inExtra(el, "[data-first-read-retry][loading]")).not.toBeNull();
    wait.resolve(leaves("8.50"));
    await flush(el);
    expect(previewAdjustment.mock.calls).toEqual([
      ["wo-9", cancelAsk],
      ["wo-9", cancelAsk],
    ]);
    expect(inExtra(el, "[data-cancel-confirm]")).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("opens the extra's Cancel sheet beside its basket row at 1280 × 800, boxing the row, with no Back, and Escape sends nothing and gives focus back", async () => {
    await page.viewport(1280, 800);
    try {
      const { el, opener } = await opened();
      expect(sheet(el)).toBeNull();
      expect(extraSheet(el)!.anchor).toBe(opener);
      expect(extraSheet(el)!.clear).toBe(opener.closest(".entry"));
      expect(opener.closest(".entry")!.hasAttribute("data-cancelling")).toBe(true);
      const step = extraSheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
      await step.updateComplete;
      expect(step.heading).toBe("Cancel Cheese (with Croquettes)");
      expect(step.shadowRoot!.querySelector(".back")).toBeNull();
      expect(
        [...extraSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
          row.getAttribute("data-reason"),
        ),
      ).toEqual(["r-mistake", "r-other"]);

      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(extraSheet(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      expect(api.previewAdjustment).not.toHaveBeenCalled();
      expect(api.applyAdjustment).not.toHaveBeenCalled();
      expect(
        inBasket(el, "[data-cancel-extra]")!.closest(".entry")!.hasAttribute("data-cancelling"),
      ).toBe(false);
      await expect.poll(() => holds(inBasket(el, "[data-cancel-extra]")!, focused())).toBe(true);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each([
    [
      "the station has started its dish",
      "preparing",
      "The station has started this — cancel and bin it?",
    ],
    [
      "its dish has reached the station but is not started",
      "queued",
      "It comes off the bill, and the station is told.",
    ],
  ] as const)(
    "leads the extra's Cancel sheet with the dish's kitchen state when %s",
    async (_, state, lead) => {
      const { el } = await opened({}, (listed) => {
        listed.lines[0]!.state = state;
      });
      expect(inExtra(el, "[data-cancel-lead]")!.textContent!.trim()).toBe(lead);
    },
  );

  it.each([
    [
      "the station started the dish after the basket loaded",
      "queued",
      "preparing",
      "The station has started this — cancel and bin it?",
    ],
    [
      "the basket loaded the dish started but the box says it is not",
      "preparing",
      "queued",
      "It comes off the bill, and the station is told.",
    ],
  ] as const)(
    "leads the extra's Cancel sheet with the dish's kitchen state the box gives as it opens, when %s",
    async (_, loaded, now, lead) => {
      const getCancellation = vi.fn().mockResolvedValue(dishRead(now));
      const { el } = await opened({ getCancellation }, (listed) => {
        listed.lines[0]!.state = loaded;
      });
      expect(getCancellation).toHaveBeenCalledOnce();
      expect(getCancellation).toHaveBeenCalledWith({ billId: "wo-9" }, "l-1");
      expect(inExtra(el, "[data-cancel-lead]")!.textContent!.trim()).toBe(lead);
    },
  );

  it("opens no sheet while the box's kitchen state is out, and none when the box refuses it, saying why", async () => {
    const read = deferred<ReturnType<typeof dishRead>>();
    const held = heldOrder(4);
    held.expectedEdit = expectedEdit;
    const listed = listing(4);
    withCheese(held, listed);
    const el = await retrieved(
      {
        retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
        getTabLines: vi.fn().mockResolvedValue(listed),
        listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
        listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
        getCancellation: vi.fn().mockReturnValue(read.promise),
      },
      { automaticZone: true },
    );
    await userEvent.click(page.elementLocator(inBasket(el, "[data-cancel-extra]")!));
    await flush(el);
    expect(extraSheet(el)).toBeNull();
    read.reject({ code: "tab.line_not_found" });
    await flush(el);
    expect(extraSheet(el)).toBeNull();
    expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.line_not_found"));
  });

  describe("when the box's kitchen state answers after the person moved on", () => {
    const cheeseOrder = () => {
      const held = heldOrder(4);
      held.expectedEdit = expectedEdit;
      const listed = listing(4);
      withCheese(held, listed);
      return { held, listed };
    };

    /** Retrieves wo-9 with its Cheese and presses the Cheese's Cancel, the box's read held. */
    async function pressedWhileRead(options: { automaticZone?: boolean; fromFloor?: boolean }) {
      const read = deferred<ReturnType<typeof dishRead>>();
      const getCancellation = vi.fn().mockReturnValue(read.promise);
      const el = await retrieved(
        {
          retrieveWorkingOrder: vi.fn(async () => cheeseOrder().held),
          getTabLines: vi.fn(async () => cheeseOrder().listed),
          listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
          listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
          getCancellation,
        },
        options,
      );
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      expect(getCancellation).toHaveBeenCalledOnce();
      return { el, read, getCancellation };
    }

    const movedOn: [
      string,
      { automaticZone?: boolean; fromFloor?: boolean },
      (el: TillApp) => Promise<void>,
    ][] = [
      [
        "went to the Floor",
        { fromFloor: true },
        async (el) => {
          emit(shell(el), "screen-select", { screen: "floor" });
          await flush(el);
          expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
        },
      ],
      [
        "opened Find bill",
        { automaticZone: true },
        async (el) => {
          emit(shell(el), "find-bill");
          await flush(el);
          expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
        },
      ],
      [
        "loaded the same order again at the same revision",
        { automaticZone: true },
        async (el) => {
          emit(counter(el), "retrieve-order", { id: "wo-9" });
          await flush(el);
          expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
          expect(counter(el).store.revision).toBe(4);
        },
      ],
    ];

    it.each(movedOn)(
      "opens no sheet when it answers after the person %s",
      async (_, options, move) => {
        const { el, read } = await pressedWhileRead(options);
        await move(el);
        read.resolve(dishRead("queued"));
        await flush(el);
        expect(extraSheet(el)).toBeNull();
        expect(banner(el)).toBeNull();
      },
    );

    it.each(movedOn)(
      "says nothing of a refusal that comes after the person %s",
      async (_, options, move) => {
        const { el, read } = await pressedWhileRead(options);
        await move(el);
        read.reject({ code: "tab.line_not_found" });
        await flush(el);
        expect(extraSheet(el)).toBeNull();
        expect(banner(el)).toBeNull();
      },
    );

    it("says nothing of a failed reasons read that comes after the person opened Find bill", async () => {
      const reasons = deferred<AdjustmentReason[]>();
      const { held, listed } = cheeseOrder();
      const el = await retrieved(
        {
          retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
          getTabLines: vi.fn().mockResolvedValue(listed),
          listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
          listAdjustmentReasons: vi.fn(() => reasons.promise),
          getCancellation: vi.fn(async () => dishRead(listed.lines[0]!.state)),
        },
        { automaticZone: true },
      );
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      emit(shell(el), "find-bill");
      await flush(el);
      reasons.reject(new Error("offline"));
      await flush(el);
      expect(banner(el)).toBeNull();
    });

    async function toFloorAndBack(el: TillApp): Promise<void> {
      const load = counter(el).store.loadGeneration;
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el);
      expect(counter(el).store.lines).toHaveLength(0);
      emit(counter(el), "retrieve-order", { id: "wo-9" });
      await flush(el);
      expect(counter(el).store.id).toBe("wo-9");
      expect(counter(el).store.loadGeneration).toBeGreaterThan(load);
      expect(inBasket(el, "[data-cancel-extra]")).not.toBeNull();
    }

    it("opens no sheet when it answers after the person went to the Floor and came back to the Counter", async () => {
      const { el, read } = await pressedWhileRead({ fromFloor: true });
      await toFloorAndBack(el);
      read.resolve(dishRead("queued"));
      await flush(el);
      expect(extraSheet(el)).toBeNull();
      expect(banner(el)).toBeNull();
    });

    it("says nothing of a failed reasons read that comes after the person went to the Floor and came back to the Counter", async () => {
      const reasons = deferred<AdjustmentReason[]>();
      const { held, listed } = cheeseOrder();
      const el = await retrieved(
        {
          retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
          getTabLines: vi.fn().mockResolvedValue(listed),
          listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
          listAdjustmentReasons: vi.fn(() => reasons.promise),
          getCancellation: vi.fn(async () => dishRead(listed.lines[0]!.state)),
        },
        { fromFloor: true },
      );
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      await toFloorAndBack(el);
      reasons.reject(new Error("offline"));
      await flush(el);
      expect(banner(el)).toBeNull();
    });

    it("takes one tap on the same basket while the read is out, then opens a Discount on the order loaded again, and the earlier answer opens nothing", async () => {
      const { el, read } = await pressedWhileRead({ automaticZone: true });
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      expect(api.getCancellation).toHaveBeenCalledOnce();
      emit(counter(el), "retrieve-order", { id: "wo-9" });
      await flush(el);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      await press(el, (await openedDiscount(el, 1))!);
      await expect.poll(() => sheet(el)).not.toBeNull();
      read.resolve(dishRead("queued"));
      await flush(el);
      expect(extraSheet(el)).toBeNull();
      expect(sheet(el)).not.toBeNull();
    });

    it("keeps taking one tap on the order loaded again when the earlier read answers while the later one is out", async () => {
      const { el, read, getCancellation } = await pressedWhileRead({ automaticZone: true });
      emit(counter(el), "retrieve-order", { id: "wo-9" });
      await flush(el);
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      const later = deferred<ReturnType<typeof dishRead>>();
      getCancellation.mockReturnValue(later.promise);
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      expect(api.getCancellation).toHaveBeenCalledTimes(2);
      read.resolve(dishRead("queued"));
      await flush(el);
      await press(el, inBasket(el, "[data-cancel-extra]")!);
      expect(api.getCancellation).toHaveBeenCalledTimes(2);
      later.resolve(dishRead("queued"));
      await expect.poll(() => extraSheet(el)).not.toBeNull();
    });
  });

  it("opens no sheet, saying the line is no longer on the bill, when the box's read no longer lists the extra", async () => {
    const held = heldOrder(4);
    held.expectedEdit = expectedEdit;
    const listed = listing(4);
    withCheese(held, listed);
    const gone = dishRead(listed.lines[0]!.state);
    gone.context.components = gone.context.components.filter((row) => row.lineId !== "l-extra");
    const el = await retrieved(
      {
        retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
        getTabLines: vi.fn().mockResolvedValue(listed),
        listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
        listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
        getCancellation: vi.fn().mockResolvedValue(gone),
      },
      { automaticZone: true },
    );
    await press(el, inBasket(el, "[data-cancel-extra]")!);
    await flush(el);
    expect(api.getCancellation).toHaveBeenCalledOnce();
    expect(extraSheet(el)).toBeNull();
    expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.line_not_found"));
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
  });

  it("opens no sheet, saying the dish changed, when the box's read is of another bill", async () => {
    const held = heldOrder(4);
    held.expectedEdit = expectedEdit;
    const listed = listing(4);
    withCheese(held, listed);
    const el = await retrieved(
      {
        retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
        getTabLines: vi.fn().mockResolvedValue(listed),
        listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("0.00", "9.50")]),
        listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
        getCancellation: vi.fn(async () => ({
          ...dishRead(listed.lines[0]!.state),
          billId: "wo-other",
        })),
      },
      { automaticZone: true },
    );
    await press(el, inBasket(el, "[data-cancel-extra]")!);
    await flush(el);
    expect(api.getCancellation).toHaveBeenCalledOnce();
    expect(extraSheet(el)).toBeNull();
    expect(banner(el)?.textContent?.trim()).toBe(codeMessage("tab.cancel_context_changed"));
  });

  it("cancels the extra on one tap of a reason with no note, then reads the order again and puts focus on its dish's Cancel", async () => {
    const { el } = await opened();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 6);

    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-9", cancelAsk]]);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(extraSheet(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(inBasket(el, "[data-cancel-extra]")).toBeNull();
    const dishCancel = inBasket(el, '[data-cancel-dish~="l-1"]')!;
    expect(dishCancel).not.toBeNull();
    await expect.poll(() => holds(dishCancel, focused())).toBe(true);
  });

  it("puts focus on the first control in the basket once the extra and its dish are both gone", async () => {
    const gone = listing(5);
    gone.lines = gone.lines.filter((line) => line.id !== "l-1");
    const order = heldOrder(5);
    const { el } = await opened({
      retrieveWorkingOrder: vi
        .fn()
        .mockImplementationOnce(() => {
          const held = heldOrder(4);
          held.expectedEdit = expectedEdit;
          withCheese(held, listing(4));
          return Promise.resolve(held);
        })
        .mockResolvedValue({
          ...order,
          lines: order.lines.filter((line) => line.workingOrderLineId !== "l-1"),
        }),
      getTabLines: vi
        .fn()
        .mockImplementationOnce(() => {
          const listed = listing(4);
          withCheese(heldOrder(4), listed);
          return Promise.resolve(listed);
        })
        .mockResolvedValue(gone),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 6);
    expect(extraSheet(el)).toBeNull();
    expect(inBasket(el, '[data-cancel-dish~="l-1"]')).toBeNull();
    const first = [...tabbables(basket(el).shadowRoot!)][0]!;
    expect(first).toBeDefined();
    await expect.poll(() => holds(first, focused())).toBe(true);
  });

  it("cancels with a reason shaped like the provisioned default: one tap, no note, and no PIN", async () => {
    // Shaped as apps/server/src/default-cancel-reason.test.ts pins the provisioned default.
    const defaultReason: AdjustmentReason = {
      id: "r-default",
      name: "Entry error",
      kind: "void",
      actions: ["cancel"],
      noteRequired: false,
      maxPercentBp: null,
      maxAmount: null,
    };
    const { el } = await opened({
      listAdjustmentReasons: vi.fn().mockResolvedValue([defaultReason]),
    });
    expect(
      [...extraSheet(el)!.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
        row.getAttribute("label"),
      ),
    ).toEqual(["Entry error"]);
    await tapExtra(el, '[data-reason="r-default"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 4);

    const defaultAsk = { ...cancelAsk, reasonId: "r-default", note: null };
    expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith("wo-9", defaultAsk);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...defaultAsk, submissionId: expect.any(String) } },
    ]);
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(extraSheet(el)).toBeNull();
  });

  it("steps to a few words for a reason that needs a note, and sends the note trimmed", async () => {
    const { el } = await opened();
    await tapExtra(el, '[data-reason="r-other"]');
    expect(api.previewAdjustment).not.toHaveBeenCalled();
    expect(inExtra(el, "[data-few-words-confirm]")).not.toBeNull();
    inExtra(el, "wt-input")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "  wrong table  " },
        bubbles: true,
        composed: true,
      }),
    );
    await extraSheet(el)!.updateComplete;
    await tapExtra(el, "[data-few-words-confirm]");
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);

    const notedAsk = { ...cancelAsk, reasonId: "r-other", note: "wrong table" };
    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-9", notedAsk]]);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...notedAsk, submissionId: expect.any(String) } },
    ]);
  });

  it("asks for the discount approvers for a cancel, and cancels under one's PIN", async () => {
    const { el } = await opened({
      previewAdjustment: vi.fn().mockResolvedValue({ ...leaves("8.50"), needsApproval: byServed }),
      listApprovers: vi
        .fn()
        .mockResolvedValue([{ personId: "m-1", displayName: "Marta, who approves" }]),
      listRefundAuthorizers: vi.fn().mockResolvedValue([]),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => approval(el)).not.toBeNull();

    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(approval(el)!.reason).toBe("This needs the PIN of someone who can approve discounts.");
    expect(approval(el)!.authorizers).toEqual([
      { personId: "m-1", displayName: "Marta, who approves" },
    ]);
    await pinPad(el, "7777");
    await flush(el, 4);

    expect(applied()).toEqual([
      {
        orderId: "wo-9",
        command: {
          ...cancelAsk,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
    expect(extraSheet(el)).toBeNull();
  });

  it("asks the approver's PIN inside the extra's Cancel sheet, with no window under the app", async () => {
    const { el } = await opened({
      previewAdjustment: vi.fn().mockResolvedValue({ ...leaves("8.50"), needsApproval: byServed }),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(
      extraSheet(el)!.shadowRoot!.querySelectorAll("till-supervisor-override-dialog"),
    ).toHaveLength(1);
    await pinPad(el, "7777");
    await flush(el, 4);
    expect(applied()).toEqual([
      {
        orderId: "wo-9",
        command: {
          ...cancelAsk,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
  });

  it("applies nothing when the approval step is cancelled, and leaves the reasons ready for another tap", async () => {
    const { el } = await opened({
      previewAdjustment: vi.fn().mockResolvedValue({ ...leaves("8.50"), needsApproval: byServed }),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
    await expect.poll(() => approval(el)).toBeNull();
    await flush(el, 4);

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(extraSheet(el)).not.toBeNull();
    expect(extraSheet(el)!.busy).toBe(false);
    expect(inExtra(el, "[data-cancel-confirm]")).toBeNull();
    expect(inExtra(el, '[data-reason="r-mistake"]')!.hasAttribute("busy")).toBe(false);
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.previewAdjustment).mock.calls.length).toBe(2);
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("stops with the bill's before and after when the cancel brings a part-paid order down to what it has taken, and its button applies", async () => {
    const { el } = await opened({
      listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("8.50", "1.00")]),
      getBillBalance: vi.fn().mockResolvedValue(balance("8.50", "1.00")),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => inExtra(el, "[data-cancel-confirm]")).not.toBeNull();
    await flush(el, 4);

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(inExtra(el, "[data-cancel-fact]")!.textContent).toContain(
      t("adjust.bill_goes")
        .replace("{before}", formatMoney("9.50", "en"))
        .replace("{after}", formatMoney("8.50", "en")),
    );
    await expect.poll(() => extraSheet(el)!.busy).toBe(false);
    await tapExtra(el, "[data-cancel-confirm]");
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
  });

  const billGoes = (before: string, after: string) =>
    t("adjust.bill_goes")
      .replace("{before}", formatMoney(before, "en"))
      .replace("{after}", formatMoney(after, "en"));

  it("cancels on one tap when a 10% discount held on the dish makes the bill fall by less than the extra, nothing paid", async () => {
    const { el } = await opened({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "1.50",
          nominalValue: "1.50",
          billTotal: { before: "9.45", after: "8.10" },
        }),
      ),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 4);

    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-9", cancelAsk]]);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
    expect(extraSheet(el)).toBeNull();
  });

  it("names another bill when that is the one an extra's cancel waits for", async () => {
    const { el } = await opened({
      applyAdjustment: vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: "wo-elsewhere",
      }),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect
      .poll(() => sheetRefusal(extraSheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!))
      .toBe("Another bill: This order already has a card payment in progress.");
  });

  it("cancels on one tap when the held list does not hold the order and the box says nothing is taken", async () => {
    const { el } = await opened({ listWorkingOrders: vi.fn().mockResolvedValue([]) });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    await flush(el, 4);

    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-9", cancelAsk]]);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
  });

  it("stops with the bill's before and after when the held list does not hold the order and the box says the cancel reaches what it has taken", async () => {
    const { el } = await opened({
      listWorkingOrders: vi.fn().mockResolvedValue([]),
      getBillBalance: vi.fn().mockResolvedValue(balance("8.50", "1.00")),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => inExtra(el, "[data-cancel-confirm]")).not.toBeNull();
    await flush(el, 4);

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(inExtra(el, "[data-cancel-fact]")?.textContent).toContain(billGoes("9.50", "8.50"));
  });

  it("stops with the bill's before and after when what the bill has taken cannot be read, and its button applies", async () => {
    const { el } = await opened({
      getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => inExtra(el, "[data-cancel-confirm]")).not.toBeNull();
    await flush(el, 4);

    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(inExtra(el, "[data-cancel-fact]")?.textContent).toContain(billGoes("9.50", "8.50"));
    await expect.poll(() => extraSheet(el)!.busy).toBe(false);
    await tapExtra(el, "[data-cancel-confirm]");
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
  });

  it("reads what the bill has taken while the cancel's preview is still out", async () => {
    let answer!: (value: AdjustmentPreview) => void;
    const { el } = await opened({
      previewAdjustment: vi.fn(
        () => new Promise<AdjustmentPreview>((resolve) => (answer = resolve)),
      ),
    });
    const readsBefore = vi.mocked(api.getBillBalance).mock.calls.length;
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.previewAdjustment).mock.calls.length).toBe(1);
    await expect.poll(() => vi.mocked(api.getBillBalance).mock.calls.length).toBe(readsBefore + 1);
    answer(leaves("8.50"));
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBe(readsBefore + 1);
  });

  it("lets neither the cancel's preview nor its read of what the bill has taken reach the sheet opened again after it closed", async () => {
    const answer = deferred<AdjustmentPreview>();
    const read = deferred<Awaited<ReturnType<TillApi["getBillBalance"]>>>();
    const { el } = await opened({ previewAdjustment: vi.fn(() => answer.promise) });
    const readsBefore = vi.mocked(api.getBillBalance).mock.calls.length;
    vi.mocked(api.getBillBalance).mockImplementationOnce(() => read.promise);
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => vi.mocked(api.previewAdjustment).mock.calls.length).toBe(1);
    await expect.poll(() => vi.mocked(api.getBillBalance).mock.calls.length).toBe(readsBefore + 1);

    emit(extraSheet(el)!, "adjust-close");
    await flush(el);
    expect(extraSheet(el)).toBeNull();
    await userEvent.click(page.elementLocator(inBasket(el, "[data-cancel-extra]")!));
    await flush(el);
    await expect.poll(() => extraSheet(el)).not.toBeNull();
    await extraSheet(el)!.updateComplete;

    answer.resolve(leaves("8.50"));
    read.resolve({ ...balance("0.00", "9.50"), status: "open" });
    await flush(el, 6);
    await extraSheet(el)?.updateComplete;

    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(extraSheet(el)).not.toBeNull();
    expect(extraSheet(el)!.busy).toBe(false);
    expect(extraSheet(el)!.preview).toBeNull();
    expect(extraSheet(el)!.stop).toBe(false);
    expect(inExtra(el, "[data-cancel-confirm]")).toBeNull();
    expect(inExtra(el, '[data-reason="r-mistake"]')).not.toBeNull();
    expect(inExtra(el, '[data-reason="r-mistake"]')!.hasAttribute("busy")).toBe(false);
  });

  it("opens the receipt and lets the order go when the cancel's answer carries an invoice", async () => {
    const { el } = await opened({
      listWorkingOrders: vi.fn().mockResolvedValue([listedOrder("8.50", "1.00")]),
      getBillBalance: vi.fn().mockResolvedValue(balance("8.50", "1.00")),
      applyAdjustment: vi.fn().mockResolvedValue({
        adjustmentIds: [],
        revision: 5,
        party: null,
        invoice: partPaidReceipt,
      }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false }),
    });
    await tapExtra(el, '[data-reason="r-mistake"]');
    await expect.poll(() => extraSheet(el)!.busy).toBe(false);
    vi.mocked(api.listWorkingOrders).mockResolvedValue([]);
    await tapExtra(el, "[data-cancel-confirm]");
    await flush(el, 6);

    expect(applied()).toEqual([
      { orderId: "wo-9", command: { ...cancelAsk, submissionId: expect.any(String) } },
    ]);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    expect(documents(el)).toHaveLength(1);
    expect(documents(el)[0]!.result).toEqual(partPaidReceipt);
    expect(extraSheet(el)).toBeNull();
    expect(counter(el).store.lines).toHaveLength(0);
    expect(counter(el).heldOrders).toEqual([]);
  });
});

describe("till-app: a dish tapped on a locked Counter order", () => {
  const kilogram = { ...unit, id: "unit-kg", precision: 3, hardwareUnit: null };
  const tortilla = {
    ...menuOffer("mi-tortilla", "Tortilla"),
    menuId: "cat-default",
    productId: "tortilla",
    variants: [
      {
        ...menuOffer("mi-tortilla", "Large"),
        id: "tortilla-large",
        menuPrice: null,
        pricingUnit: "each" as const,
        available: true,
      },
    ],
  };
  const offered = [
    ...heldOrder(4).lines.map((line) => ({
      ...menuOffer(line.product!.menuItemId!, line.product!.name),
      menuId: "cat-default",
      productId: line.product!.id,
      unit: productUnit(line.product!),
    })),
    {
      ...menuOffer("mi-jamon", "Ham"),
      menuId: "cat-default",
      productId: "jamon",
      unit: kilogram,
    },
    tortilla,
  ];
  const menu: ZoneOffers = {
    ...offers,
    context: { ...offers.context, serviceMode: "ticket_then_pay" },
    defaultMenuId: "cat-default",
    menus: servedMenus(
      [{ id: "cat-default", name: "Menu", isDefault: true, versionId: "v1" }],
      offered,
    ),
    offers: offered,
  };

  const browser = (el: TillApp) =>
    counter(el).shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;
  const tile = (el: TillApp, name: string) =>
    [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"]')].find(
      (found) => found.textContent!.includes(name),
    )!;
  const weighing = (el: TillApp) =>
    browser(el)
      .shadowRoot!.querySelector("till-tender-pay.weigh")
      ?.shadowRoot!.querySelector("till-numeric-pad") != null;

  /** The phone's Counter with wo-9 loaded and its menu opened over the order. */
  async function phoneCounter(overrides: Record<string, unknown> = {}): Promise<TillApp> {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(1280, 900));
    const el = await placeCounter({
      listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
      listZoneOffers: vi.fn().mockResolvedValue(menu),
      ...overrides,
    });
    await navigate(el, "Menu");
    await flush(el);
    expect(tile(el, "Croquettes")).toBeDefined();
    return el;
  }

  async function tap(el: TillApp, name: string): Promise<void> {
    await userEvent.click(tile(el, name));
    await flush(el);
  }

  async function addFromInfo(el: TillApp, name: string): Promise<void> {
    tile(el, name).dispatchEvent(
      new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }),
    );
    await flush(el);
    const info = browser(el).shadowRoot!.querySelector("till-product-info")!;
    await userEvent.click(info.shadowRoot!.querySelector<HTMLElement>("[data-add]")!);
    await flush(el);
    expect(browser(el).shadowRoot!.querySelector("till-product-info")).toBeNull();
  }

  const weighPay = (el: TillApp) =>
    browser(el).shadowRoot!.querySelector<HTMLElement>("till-tender-pay.weigh")!;

  /** Ham, weighed, with Tortilla's sizes as its options. */
  function weighedOptionsMenu(): Record<string, unknown> {
    const sized = {
      ...menu,
      offers: menu.offers.map((offer) =>
        offer.productId === "jamon"
          ? {
              ...offer,
              variants: tortilla.variants.map((variant) => ({
                ...variant,
                unit: kilogram,
                pricingUnit: "weight" as const,
              })),
            }
          : offer,
      ),
    };
    return {
      listDefaultZoneOffers: vi.fn().mockResolvedValue(sized),
      listZoneOffers: vi.fn().mockResolvedValue(sized),
    };
  }

  /** Weighs 0.25 of Ham and presses the pad's Add, which opens its options. */
  async function weighedOptions(el: TillApp): Promise<HTMLElement> {
    await tap(el, "Ham");
    const pad = weighPay(el).shadowRoot!.querySelector("till-numeric-pad")!;
    for (const key of "0.25") {
      pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await flush(el);
    }
    await userEvent.click(weighPay(el).shadowRoot!.querySelector<HTMLElement>(".add")!);
    await flush(el);
    return weighPay(el).shadowRoot!.querySelector<HTMLElement>("till-modifier-picker")!;
  }

  async function confirmLarge(el: TillApp, picker: HTMLElement): Promise<void> {
    await userEvent.click(
      picker.shadowRoot!.querySelector<HTMLElement>("#variant-tortilla-large")!,
    );
    await flush(el);
    await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    await flush(el);
  }

  async function addLarge(el: TillApp): Promise<void> {
    await tap(el, "Tortilla");
    const picker = browser(el).shadowRoot!.querySelector<HTMLElement>("till-modifier-picker")!;
    expect(banner(el)).toBeNull();
    picker.shadowRoot!.querySelector<HTMLElement>("#variant-tortilla-large")!.click();
    await flush(el);
    picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await flush(el);
  }

  it("adds a dish and a dish's options while the order takes edits, with no refusal", async () => {
    const el = await phoneCounter();
    await tap(el, "Croquettes");
    await addLarge(el);
    expect(counter(el).store.lines).toHaveLength(4);
    expect(banner(el)).toBeNull();
    await tap(el, "Ham");
    expect(weighing(el)).toBe(true);
  });

  it("says the order can't be changed when a plain dish is tapped", async () => {
    const el = await phoneCounter();
    counter(el).store.lockEdits();
    await tap(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(2);
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("says the order can't be changed when a weighed dish is tapped", async () => {
    const el = await phoneCounter();
    counter(el).store.lockEdits();
    await tap(el, "Ham");
    expect(weighing(el)).toBe(false);
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("says the order can't be changed when a dish's options are added", async () => {
    const el = await phoneCounter();
    counter(el).store.lockEdits();
    await addLarge(el);
    expect(counter(el).store.lines).toHaveLength(2);
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("says why a held basket takes no dish", async () => {
    const el = await phoneCounter();
    counter(el).store.holdEditsUntilLoad();
    await tap(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(2);
    expect(banner(el)?.textContent).toContain(t("held.reread_failed"));
  });

  it("keeps the lost Send's own words over a refused dish, until the next press", async () => {
    const el = await phoneCounter({
      placeOrder: vi.fn().mockRejectedValue(new TypeError("Network reply lost")),
    });
    emit(counter(el), "place-order");
    await flush(el);
    expect(counter(el).store.editsLocked).toBe(true);
    emit(counter(el), "order-edit-refused");
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("place.unconfirmed"));
    await tap(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(2);
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("raises no refusal for a dish refused only while the order is sending", async () => {
    const el = await phoneCounter();
    const refused = vi.fn();
    counter(el).addEventListener("order-edit-refused", refused);
    const store = counter(el).store;
    store.sending = true;
    expect(store.editsLocked).toBe(false);
    await tap(el, "Croquettes");
    expect(store.lines).toHaveLength(2);
    expect(refused).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
    store.sending = false;
    await tap(el, "Croquettes");
    expect(store.lines).toHaveLength(3);
  });

  it("says the order can't be changed when Add is pressed in a dish's information", async () => {
    const el = await phoneCounter();
    const refused = vi.fn();
    counter(el).addEventListener("order-edit-refused", refused);
    counter(el).store.lockEdits();
    await addFromInfo(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(2);
    expect(refused).toHaveBeenCalledOnce();
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("opens a dish's options from its information while the order is locked", async () => {
    const el = await phoneCounter();
    counter(el).store.lockEdits();
    await addFromInfo(el, "Tortilla");
    expect(browser(el).shadowRoot!.querySelector("till-modifier-picker")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("adds a dish from its information while the order takes edits", async () => {
    const el = await phoneCounter();
    await addFromInfo(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(3);
    expect(banner(el)).toBeNull();
  });

  it("says the order can't be changed, once, when a weighed dish's options are added after it locks", async () => {
    const el = await phoneCounter(weighedOptionsMenu());
    const refused = vi.fn();
    counter(el).addEventListener("order-edit-refused", refused);
    const picker = await weighedOptions(el);
    counter(el).store.lockEdits();
    await flush(el);
    await confirmLarge(el, picker);
    expect(weighPay(el).shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
    expect(counter(el).store.lines).toHaveLength(2);
    expect(refused).toHaveBeenCalledOnce();
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
  });

  it("adds a weighed dish's options while the order takes edits", async () => {
    const el = await phoneCounter(weighedOptionsMenu());
    const refused = vi.fn();
    counter(el).addEventListener("order-edit-refused", refused);
    await confirmLarge(el, await weighedOptions(el));
    expect(counter(el).store.lines).toHaveLength(3);
    expect(refused).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
  });

  it("takes the refusal down when the lock ends, and the next dish adds", async () => {
    const el = await phoneCounter();
    const unlock = counter(el).store.lockEdits();
    await tap(el, "Croquettes");
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
    unlock();
    await flush(el);
    expect(banner(el)).toBeNull();
    await tap(el, "Croquettes");
    expect(counter(el).store.lines).toHaveLength(3);
    expect(banner(el)).toBeNull();
  });

  it("takes a held basket's refusal down when the hold ends", async () => {
    const el = await phoneCounter();
    counter(el).store.holdEditsUntilLoad("card_unanswered");
    await tap(el, "Croquettes");
    expect(banner(el)?.textContent).toContain(t("held.card_unanswered"));
    counter(el).store.endEditsHold();
    await flush(el);
    expect(banner(el)).toBeNull();
  });

  it("takes the refusal down when the Counter reads the order again", async () => {
    const reload = deferred<ReturnType<typeof heldOrder>>();
    const reread = vi
      .fn()
      .mockResolvedValueOnce({ ...heldOrder(4), diningChoice: "open" })
      .mockReturnValueOnce(reload.promise);
    const el = await phoneCounter({
      retrieveWorkingOrder: reread,
      switchDining: vi.fn().mockResolvedValue({ revision: 5 }),
    });
    counter(el).store.holdEditsUntilLoad();
    await chooseCounterDining(el);
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(2));
    await tap(el, "Croquettes");
    expect(banner(el)?.textContent).toContain(t("held.reread_failed"));
    reload.resolve(heldOrder(5));
    await flush(el);
    expect(counter(el).store.editsLocked).toBe(false);
    expect(banner(el)).toBeNull();
  });

  it("leaves a banner that replaced the refusal when the lock ends", async () => {
    const el = await phoneCounter();
    const unlock = counter(el).store.lockEdits();
    await tap(el, "Croquettes");
    Object.assign(el, { errorKey: "custom_item.order_sending" });
    await flush(el);
    unlock();
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("custom_item.order_sending"));
  });

  it("leaves the same words when another path said them again before the hold ended", async () => {
    const el = await phoneCounter();
    counter(el).store.holdEditsUntilLoad();
    await tap(el, "Croquettes");
    expect(banner(el)?.textContent).toContain(t("held.reread_failed"));
    Object.assign(el, { errorKey: "held.reread_failed" });
    counter(el).store.endEditsHold();
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("held.reread_failed"));
  });

  it("keeps the refusal when a lock is released and another taken at once", async () => {
    const el = await phoneCounter();
    const unlock = counter(el).store.lockEdits();
    await tap(el, "Croquettes");
    unlock();
    const relock = counter(el).store.lockEdits();
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("basket.edits_paused"));
    relock();
    await flush(el);
    expect(banner(el)).toBeNull();
  });

  it("leaves a banner already showing when the lock ends", async () => {
    const el = await phoneCounter();
    Object.assign(el, { errorKey: "custom_item.order_sending" });
    await flush(el);
    const unlock = counter(el).store.lockEdits();
    emit(counter(el), "order-edit-refused");
    await flush(el);
    unlock();
    await flush(el);
    expect(banner(el)?.textContent).toContain(t("custom_item.order_sending"));
  });
});

describe("cancelling the last dishes of a Counter order", () => {
  const gone = { code: "working_order.not_found", status: 404 };
  const beers = (ids: readonly string[]) => ({
    lines: ids.map((id) => ({
      workingOrderLineId: id,
      productId: "cana",
      quantity: "1.000",
      product: product("cana", "Beer", "2.50"),
    })),
    listed: ids.map((id, index) =>
      tabLine({
        id,
        lineNo: index + 1,
        name: "Beer",
        productId: "cana",
        unitPriceGross: "2.50",
        portion: true,
        stationId: "bar",
        sentAt: "2026-12-30T09:00:00.000Z",
        firedAt: "2026-12-30T09:00:00.000Z",
        state: "queued",
      }),
    ),
  });
  const water = {
    line: {
      workingOrderLineId: "w-1",
      productId: "water",
      quantity: "1.000",
      product: product("water", "Water", "2.00"),
    },
    listed: tabLine({ id: "w-1", lineNo: 9, name: "Water", productId: "water" }),
  };

  /** Cancels `quantity` of the row of `ids` on order wo-9, which also holds a Water when `beside`.
   * The box then answers a read of the order with `after`, or that it is gone. `leaving`: the
   * person is on the Floor when the box answers, or, when `adding`, back with a Coffee added. */
  async function cancelled({
    ids = ["b-1"],
    beside = false,
    setMenus,
    quantity = String(ids.length),
    outcome = "remove_charge",
    after,
    leaving = false,
    adding = false,
    overrides = {},
  }: {
    ids?: string[];
    beside?: boolean;
    setMenus?: HeldOrder["setMenus"];
    quantity?: string;
    outcome?: "remove_charge" | "keep_charge";
    after?: { held: HeldOrder; listed: TabLines };
    leaving?: boolean;
    adding?: boolean;
    overrides?: Record<string, unknown>;
  }): Promise<TillApp> {
    const row = beers(ids);
    const held = {
      ...heldOrder(4),
      ...(setMenus && { setMenus }),
      lines: [...row.lines, ...(beside ? [water.line] : [])],
    };
    const listed = {
      ...listing(4),
      lines: [
        ...row.listed,
        ...(beside ? [water.listed] : []),
        ...(setMenus?.setMenus ?? []).map(({ lineId }) =>
          tabLine({ id: lineId, lineNo: 10, name: "Daily menu" }),
        ),
      ],
    };
    const component = counterCancellationRead().context.components[0]!;
    const consent = {
      ...counterCancellationRead(),
      context: {
        billStatus: "open",
        stage: "not_started",
        components: ids.map((id) => ({
          ...component,
          id: `ticket-${id}`,
          lineId: id,
          quantity: "1.000",
          kitchenQuantity: "1.000",
        })),
      },
    };
    const answer = deferred<{ revision: number }>();
    const cancelItem = vi.fn().mockReturnValue(answer.promise);
    const reread = <T>(first: T, then: T | undefined) => {
      const read = vi.fn().mockResolvedValueOnce(first);
      return then === undefined ? read.mockRejectedValue(gone) : read.mockResolvedValue(then);
    };
    const el = await retrieved(
      {
        getCancellation: vi.fn().mockResolvedValue(consent),
        cancelItem,
        retrieveWorkingOrder: reread<HeldOrder>(held, after?.held),
        getTabLines: reread<TabLines>(listed, after?.listed),
        ...overrides,
      },
      { fromFloor: leaving },
    );
    expect(counter(el).store.lines.map((line) => line.quantity)).toEqual([
      String(ids.length),
      ...(beside ? ["1"] : []),
    ]);
    await userEvent.click(page.elementLocator(inBasket(el, '[data-cancel-line="0"]')!));
    await flush(el);
    const sheet = el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
    emit(sheet, "cancel-item-choice", { lineId: ids[0], quantity, outcome, consent });
    await expect.poll(() => cancelItem.mock.calls.length).toBe(1);
    if (leaving) {
      emit(shell(el), "screen-select", { screen: "floor" });
      await expect.poll(() => el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
    }
    if (adding) {
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el, 8);
      counter(el).store.addProduct(product("coffee", "Coffee", "1.50"), "1");
    }
    answer.resolve({ revision: 5 });
    await flush(el, 8);
    return el;
  }
  const saysGone = (el: TillApp) => appText(el).includes(t("held.stale"));

  it.each([
    ["a single dish", ["b-1"]],
    ["the last two portions of one row", ["b-1", "b-2"]],
  ])("ends the order with no red line: %s", async (_name, ids) => {
    const el = await cancelled({ ids });
    expect(counter(el).store.lines).toHaveLength(0);
    expect(counter(el).store.persisted).toBe(false);
    expect(banner(el)).toBeNull();
    expect(saysGone(el)).toBe(false);
    expect(el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])")).toBeNull();
    const first = [...tabbables(el.shadowRoot!)][0]!;
    await expect.poll(() => holds(first, focused())).toBe(true);
  });

  it.each([
    ["dish was in a set menu", ["b-1"]],
    ["row was two dishes in two set menus", ["b-1", "b-2"]],
  ])("ends the order when its last %s, whose own rows the box lists too", async (_name, ids) => {
    const setMenus = setMenuBill.setMenus.slice(0, ids.length);
    const el = await cancelled({
      ids,
      setMenus: {
        ...setMenuBill,
        setMenus,
        dishes: ids.map((lineId, index) => ({
          ...setMenuBill.dishes[0]!,
          lineId,
          setMenuLineId: setMenus[index]!.lineId,
        })),
      },
    });
    expect(counter(el).store.lines).toHaveLength(0);
    expect(saysGone(el)).toBe(false);
  });

  it("ends the order before the parked orders are read again, and keeps a dish added meanwhile", async () => {
    const list = deferred<HeldOrderSummary[]>();
    const listWorkingOrders = vi.fn(async (): Promise<HeldOrderSummary[]> =>
      vi.mocked(api.cancelItem).mock.calls.length > 0 ? await list.promise : [],
    );
    const el = await cancelled({ overrides: { listWorkingOrders } });
    expect(vi.mocked(api.retrieveWorkingOrder)).toHaveBeenCalledTimes(2);
    expect(saysGone(el)).toBe(false);
    counter(el).store.addProduct(product("coffee", "Coffee", "1.50"), "1");
    list.resolve([]);
    await flush(el, 8);
    expect(counter(el).store.lines.map((line) => line.product.name)).toEqual(["Coffee"]);
    expect(counter(el).store.id).not.toBe("wo-9");
    expect(counter(el).store.persisted).toBe(false);
    expect(saysGone(el)).toBe(false);
  });

  it("says the order is gone when a payment sent meanwhile keeps its dishes on screen", async () => {
    const reread = deferred<HeldOrder>();
    const order = { ...heldOrder(4), lines: beers(["b-1"]).lines };
    const el = await cancelled({
      overrides: {
        retrieveWorkingOrder: vi.fn().mockResolvedValueOnce(order).mockReturnValue(reread.promise),
        recordSale: vi.fn().mockReturnValue(deferred<never>().promise),
      },
    });
    emit(counter(el), "confirm-payment", { method: "cash", amount: "10" });
    await expect.poll(() => vi.mocked(api.recordSale).mock.calls.length).toBe(1);
    reread.reject(gone);
    await flush(el, 8);
    expect(counter(el).store.lines).toHaveLength(1);
    expect(saysGone(el)).toBe(true);
  });

  it("ends the order when the box answers after the person went to the Floor", async () => {
    const el = await cancelled({ leaving: true });
    expect(saysGone(el)).toBe(false);
    emit(shell(el), "screen-select", { screen: "counter" });
    await flush(el, 8);
    expect(counter(el).store.lines).toHaveLength(0);
    expect(banner(el)).toBeNull();
    expect(saysGone(el)).toBe(false);
  });

  it("keeps a dish added before the box answers, with the red line", async () => {
    const el = await cancelled({ leaving: true, adding: true });
    expect(counter(el).store.lines.map((line) => line.product.name)).toEqual(["Beer", "Coffee"]);
    expect(saysGone(el)).toBe(true);
  });

  it.each([
    ["another dish was on it", { beside: true }],
    ["another portion of the row was on it", { ids: ["b-1", "b-2"], quantity: "1" }],
    ["the dish kept its charge", { outcome: "keep_charge" as const }],
  ])("keeps the red line for an order gone though %s", async (_name, given) => {
    const el = await cancelled(given);
    expect(saysGone(el)).toBe(true);
  });

  it("keeps the dishes of an order gone from under the person on the Floor when another dish was on it", async () => {
    const el = await cancelled({ beside: true, leaving: true });
    emit(shell(el), "screen-select", { screen: "counter" });
    await flush(el, 8);
    expect(counter(el).store.lines).toHaveLength(2);
  });

  it("keeps an emptied order open while it holds a payment", async () => {
    const el = await cancelled({
      after: {
        held: { ...heldOrder(5), total: "0.00", lines: [] },
        listed: { ...listing(5), lines: [] },
      },
      overrides: {
        listWorkingOrders: vi
          .fn()
          .mockResolvedValue([{ ...parkedCounterRow, outstanding: "0.00", hasPayments: true }]),
        getBillBalance: vi.fn().mockResolvedValue({
          workingOrderId: "wo-9",
          status: "open",
          total: "0.00",
          received: "2.50",
          reserved: "0.00",
          outstanding: "0.00",
          tips: "0.00",
          payments: [],
        }),
      },
    });
    expect(counter(el).store.id).toBe("wo-9");
    expect(counter(el).store.revision).toBe(5);
    expect(counter(el).store.persisted).toBe(true);
    expect(saysGone(el)).toBe(false);
  });
});
