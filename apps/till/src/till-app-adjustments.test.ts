import { sheetRefusal } from "./widgets/test-helpers.js";
import { appRefusal } from "../test/order-refusal.js";
import { accessibleDialogs, actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import type { TillBillDiscountRow } from "./widgets/bill-discount-row.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  cleanupWidgets,
  draftServer,
  expectSlidesAway,
  mountWidget,
  expectNoA11yViolations,
  type DraftServer,
  resizeTestWindow,
  discountKindRadio,
  discountSheet as sheet,
  tapDiscountKind,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { DraftStore, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { lineAdjustTarget } from "./state/adjust-target.js";
import {
  sentAction,
  sentFallbackFor,
} from "./screens/till-table-order-screen.sent.test-helpers.js";
import { current, row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import {
  closeTableMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { formatMoney } from "@waitron/shared";
import { UNDER_WAY, VIEW } from "./widgets/give-back-dialog.test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { WtStepSheet } from "@waitron/ui";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { FloorZone, PartyBill, TableParty, TableState } from "./api/floor-api.js";
import type {
  AdjustmentApproval,
  AdjustmentCommand,
  AdjustmentPreview,
  AdjustmentReason,
  TillSaleResult,
} from "./api/payments-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { ZoneOffers } from "./api/menu-api.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import { openSentDetails, sentFacts } from "../test/open-sent-row.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import {
  approvalIn,
  chooseApprover,
  shownRefusal,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";

const zone: FloorZone = {
  id: "z1",
  name: "Comedor",
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

const party: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 3 },
  id: "v1",
  revision: 3,
  guestCount: 3,
  state: "open",
  name: null,
  displayName: "4",
  openingBillId: "wo-4",
  outstanding: "30.00",
  billCount: 1,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};

const table4: TableState = {
  id: "t4",
  label: "4",
  shortName: "4",
  zoneId: "z1",
  state: "open-tab",
  condition: "held",
  hasOpenTab: true,
  tabLineCount: 1,
  tabTotal: "30.00",
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party,
};

const bill: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "30.00",
  outstanding: "30.00",
  hasPayments: false,
  receiptAvailable: false,
};

const wine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id: "line-1",
  name: "Wine",
  groupId: null,
  lineNo: 1,
  productId: "vino",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "30.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-09-30T09:00:00.000Z",
  firedAt: "2026-09-30T09:00:00.000Z",
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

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
  ...complaint,
  id: "r-mistake",
  name: "Mistake",
  kind: "void",
  actions: ["cancel"],
  noteRequired: true,
};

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
  capabilities: ["print-receipt"] as CapabilityFlag[],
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
    zoneId: zone.id,
    departmentId: "department-default",
    serviceMode: "prepay",
  },
  defaultMenuId: null,
  menus: [],
  offers: [],
};

const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
  reduction: "30.00",
  nominalValue: "30.00",
  billTotal: { before: over.reduction ?? "30.00", after: "0.00" },
  needsApproval: null,
  lines: [],
  ...over,
});
const byReason: AdjustmentApproval = {
  by: "limit",
  permission: "adjustment.approve",
  limit: { kind: "reason", amount: "30.00", percentBp: null },
};
const byServed: AdjustmentApproval = { by: "served", permission: "adjustment.approve" };

let drafts: DraftServer;
let api: TillApi;

/** What the box answers, read fresh, for wo-4 having taken `received` of its €30.00. */
const takenBy = (received: string, outstanding: string) => ({
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "30.00",
  received,
  reserved: "0.00",
  outstanding,
  tips: "0.00",
  payments: [],
});

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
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
    getTablesState: vi.fn().mockResolvedValue([table4]),
    listZones: vi.fn().mockResolvedValue([zone]),
    getPartyBills: vi.fn().mockResolvedValue([bill]),
    getBillBalance: vi.fn().mockResolvedValue(takenBy("0.00", "30.00")),
    getTabLines: vi.fn().mockResolvedValue({ lines: [wine], revision: 6 }),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    logout: vi.fn().mockResolvedValue(undefined),
    openDrawer: vi.fn().mockResolvedValue(undefined),
    refundDrawers: vi.fn().mockResolvedValue(null),
    listDrafts: drafts.listDrafts,
    saveDraft: drafts.saveDraft,
    submitDraft: drafts.submitDraft,
    listAdjustmentReasons: vi.fn().mockResolvedValue([complaint, mistake]),
    listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    listRefundAuthorizers: vi.fn().mockResolvedValue([{ personId: "r-1", displayName: "Rosa" }]),
    previewAdjustment: vi.fn().mockResolvedValue(preview()),
    applyAdjustment: vi
      .fn()
      .mockResolvedValue({ adjustmentIds: ["a-1"], revision: 7, party: { id: "v1", revision: 4 } }),
    ...overrides,
  } as unknown as TillApi;
}

function sessionActivityStub() {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}
async function mountApp(
  overrides: Record<string, unknown> = {},
  activity?: ReturnType<typeof sessionActivityStub>,
) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", {
    api,
    ...(activity ? { sessionActivity: activity as never } : {}),
  });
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
const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
const floor = (el: TillApp) => el.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen")!;
const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
const banner = (el: TillApp) => appRefusal(el);
const adjustmentSheet = (el: TillApp) =>
  el.shadowRoot!.querySelector(":is(till-discount-sheet, till-extra-cancel-sheet):not([inert])");
const approval = (el: TillApp) => approvalIn(el);
const inSheet = (el: TillApp, selector: string) =>
  sheet(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
async function tapSheet(el: TillApp, selector: string): Promise<void> {
  await expect.poll(() => inSheet(el, selector), { message: selector }).not.toBeNull();
  pastEarlyPress();
  await userEvent.click(inSheet(el, selector)!);
  await flush(el);
  await sheet(el)?.updateComplete;
}
const sheetMessage = (el: TillApp) =>
  sheetRefusal(sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!);
const confirmSheet = (el: TillApp) => inSheet(el, "[data-discount-confirm]")!;

async function openTable4(el: TillApp, locale?: string): Promise<TillTableOrderScreen> {
  await flush(el);
  emit(lock(el)!, "logged-in", {
    personId: "p1",
    displayName: "Ana",
    permissions: [],
    ...(locale === undefined ? {} : { locale }),
  });
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t4", seated: true });
  await flush(el);
  return tableOrder(el);
}

async function press(el: TillApp, target: HTMLElement): Promise<void> {
  target.click();
  await flush(el);
}

/** Chooses the reason named `name` in a table's Discount sheet. */
async function chooseReason(el: TillApp, name: string): Promise<void> {
  await sheet(el)!.updateComplete;
  const row = [...sheet(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-reason]")].find(
    (candidate) => candidate.getAttribute("label") === name,
  )!;
  await press(el, row);
  await sheet(el)?.updateComplete;
}

/** Steps the Discount sheet's How many to `count` with its − and + buttons. */
async function sheetCount(el: TillApp, count: number): Promise<void> {
  const row = inSheet(el, "wt-count-row") as HTMLElement & { value: number };
  const stepper = row.shadowRoot!.querySelector("wt-stepper")!;
  await stepper.updateComplete;
  while (row.value !== count) {
    const step = row.value > count ? "-1" : "1";
    await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>(`[data-step="${step}"]`)!);
    await flush(el);
  }
}

/** Types `value` into the Discount sheet's percentage or amount field. */
async function typeSheet(el: TillApp, name: "percent" | "amount", value: string): Promise<void> {
  const field = inSheet(el, `wt-price-input[name="${name}"]`) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector<HTMLInputElement>("input")!),
    value,
  );
  await flush(el);
}

/** What the Discount sheet's button says. */
const confirmText = (el: TillApp) => confirmSheet(el).textContent!.trim();

async function requestAdjustment(
  el: TillApp,
  order: TillTableOrderScreen,
  kind: "comp" | "cancel",
  lineNo: number,
) {
  const line = order.lines.find((line) => line.lineNo === lineNo)!;
  const parent = order.lines.find((dish) => dish.lineNo === line.parentLineNo);
  const name =
    parent === undefined
      ? line.name!
      : t("table.extra_of")
          .replace("{extra}", () => line.name!)
          .replace("{dish}", () => parent.name!);
  emit(order, "adjust", { kind, target: lineAdjustTarget(line, order.lines, name) });
  await flush(el);
}

const requestComp = (el: TillApp, order: TillTableOrderScreen, lineNo = 1) =>
  requestAdjustment(el, order, "comp", lineNo);

/** Opens the Discount sheet on the wine and chooses Complaint, which previews Free. */
async function previewComp(el: TillApp, order: TillTableOrderScreen): Promise<void> {
  await requestComp(el, order, 1);
  await chooseReason(el, "Complaint");
}

const billEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };

const ask = {
  expectedEdit: billEdit,
  expectedRevision: 6,
  lineId: "line-1",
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

usePressClock();
beforeEach(() => {
  setLocale("en");
  drafts = draftServer();
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe("till-app: giving away a dish", () => {
  it("offers only the reasons that allow it, shows what comes off, then applies it and reads the bill again", async () => {
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [wine], revision: 6 })
      .mockResolvedValue({
        lines: [{ ...wine, unitPriceGross: "0.00", listUnitPriceGross: "30.00" }],
        revision: 7,
      });
    const { el } = await mountApp({ getTabLines });
    const order = await openTable4(el);

    await requestComp(el, order, 1);
    expect(sheet(el)!.backLabel).toBe("");
    expect(api.listAdjustmentReasons).toHaveBeenCalledOnce();
    const names = [...sheet(el)!.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
      row.getAttribute("label"),
    );
    expect(names).toEqual(["Complaint"]);
    await chooseReason(el, "Complaint");

    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-4", ask);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    await expect
      .poll(() => confirmSheet(el).textContent)
      .toContain(formatMoney("30.00", currentLocale()));

    await press(el, confirmSheet(el));

    expect(applied()).toEqual([
      { orderId: "wo-4", command: { ...ask, submissionId: expect.any(String) } },
    ]);
    expect(sheet(el)).toBeNull();
    expect(order.revision).toBe(7);
    const fallback = await sentFallbackFor(order);
    expect(fallback.querySelector('[data-sent-fallback-line="line-1"] s')!.textContent).toBe(
      formatMoney("30.00", currentLocale()),
    );
    expect(banner(el)).toBeNull();
  });

  it.each(["confirmed", "confirmed with a manager's PIN", "dismissed"])(
    "a discount %s closes its sheet at once, and the sheet then slides away",
    async (how) => {
      const { el } = await mountApp(
        how.endsWith("PIN")
          ? { previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })) }
          : {},
      );
      const order = await openTable4(el);
      await previewComp(el, order);
      const closing = sheet(el)!;
      await slidIn(actionSheetPart(closing.shadowRoot!));
      el.style.setProperty("--wt-duration-move", "9s");
      if (how === "dismissed") await userEvent.keyboard("{Escape}");
      else await press(el, confirmSheet(el));
      if (how.endsWith("PIN")) {
        await expect.poll(() => approval(el)).not.toBeNull();
        const step = approval(el)!;
        await pinPad(el, "5678");
        expect(step.isConnected).toBe(true);
      }
      await flush(el);
      expect(closing.shadowRoot!.querySelector("wt-step-sheet")!.open).toBe(false);
      expect(api.applyAdjustment).toHaveBeenCalledTimes(how === "dismissed" ? 0 : 1);
      await expectSlidesAway(closing);
    },
  );

  it("sends nothing when closed", async () => {
    const { el } = await mountApp();
    const order = await openTable4(el);
    await previewComp(el, order);
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet(el)).toBeNull();
    await flush(el);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("says a manager must add a reason when none allows the action", async () => {
    const { el } = await mountApp({
      listAdjustmentReasons: vi.fn().mockResolvedValue([mistake]),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    expect(inSheet(el, "[data-no-reasons]")!.textContent!.trim()).toBe(t("adjust.no_reasons"));
  });

  it("says so when the reasons cannot be read, and opens nothing", async () => {
    const { el } = await mountApp({
      listAdjustmentReasons: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("adjust.reasons_error"));
  });

  it("reviews and applies a whole-bill discount from the Discount sheet, not a panel", async () => {
    const { el, host } = await mountApp({
      previewAdjustment: vi.fn(async () => preview({ reduction: "3.00" })),
    });
    const order = await openTable4(el);
    await openTableMenu(order);
    await press(
      el,
      order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-discount-bill]")!,
    );
    await expect.poll(() => sheet(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-full-screen-panel")).toBeNull();
    expect(sheet(el)!.target).toMatchObject({ lineId: null, total: "30.00" });
    await sheet(el)!.updateComplete;
    await expectNoA11yViolations(host);
    await tapSheet(el, '[data-reason="r-complaint"]');
    await tapDiscountKind(el, "percent", flush);
    await tapSheet(el, '[data-quick="10"]');

    const discount = {
      expectedEdit: billEdit,
      expectedRevision: 6,
      lineId: null,
      reasonId: "r-complaint",
      action: "discount_percent",
      percentBp: 1000,
      note: null,
    };
    await expect
      .poll(() => vi.mocked(api.previewAdjustment).mock.calls.at(-1))
      .toEqual(["wo-4", discount]);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    await expect.poll(() => sheet(el)!.busy).toBe(false);
    await tapSheet(el, "[data-discount-confirm]");
    await expect.poll(() => sheet(el)).toBeNull();
    expect(applied()).toEqual([
      { orderId: "wo-4", command: { ...discount, submissionId: expect.any(String) } },
    ]);
  });

  it("can choose Free for the whole bill from the Discount sheet with the keyboard", async () => {
    const { el } = await mountApp({
      listAdjustmentReasons: vi
        .fn()
        .mockResolvedValue([
          complaint,
          { ...complaint, id: "r-regular", name: "Regular guest", actions: ["discount_percent"] },
        ]),
    });
    const order = await openTable4(el);
    await openTableMenu(order);
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-discount-bill]")!,
    );
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheet(el)!.updateComplete;
    inSheet(el, '[data-reason="r-complaint"]')!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    await expect
      .poll(() => vi.mocked(api.previewAdjustment).mock.calls)
      .toEqual([
        [
          "wo-4",
          {
            expectedEdit: billEdit,
            expectedRevision: 6,
            lineId: null,
            reasonId: "r-complaint",
            action: "discount_percent",
            percentBp: 10000,
            note: null,
          },
        ],
      ]);
    expect(discountKindRadio(sheet(el)!, "free").getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    { width: 1180, height: 820, locale: "en-GB" },
    { width: 820, height: 1180, locale: "es-ES" },
  ])(
    "draws whole-bill Discount under the order column in $locale with no Back, follows a resize, and Escape gives focus back to the bill ⋮",
    async ({ width, height, locale }) => {
      const oldWidth = innerWidth;
      const oldHeight = innerHeight;
      await page.viewport(width, height);
      try {
        const { el } = await mountApp();
        const order = await openTable4(el, locale);
        await openTableMenu(order);
        const menu = order.shadowRoot!.querySelector("[data-table-menu]")!;
        await userEvent.click(menu.querySelector<HTMLElement>("[data-discount-bill]")!);
        await flush(el);
        await expect.poll(() => sheet(el)).not.toBeNull();
        const editor = sheet(el)!;
        await editor.updateComplete;
        const step = editor.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
        await step.updateComplete;
        expect(editor.backLabel).toBe("");
        expect(editor.anchor).toBeNull();
        expect(step.shadowRoot!.querySelector("[part='back']")).toBeNull();
        expect(step.getAttribute("heading")).toBe(t("table.discount_line"));
        expect(
          editor.shadowRoot!.querySelector("[data-discount-title]")?.textContent?.trim(),
          "the title names the bill as the bill ⋮ does",
        ).toBe(locale === "es-ES" ? "4 · Cuenta 1" : "4 · Bill 1");
        const inset = () =>
          editor.style.getPropertyValue("--wt-row-actions-sheet-inline-inset").trim();
        const orderLeft = Math.round(
          order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left,
        );
        expect(orderLeft).toBeGreaterThan(0);
        expect(inset()).toMatch(new RegExp(`^${orderLeft}(\\.\\d+)?px 0px$`));

        await page.viewport(390, 844);
        await expect.poll(inset).toBe("0px 0px");

        await userEvent.keyboard("{Escape}");
        await expect.poll(() => sheet(el)).toBeNull();
        await el.updateComplete;
        await expect
          .poll(() => menu.shadowRoot!.activeElement)
          .toBe(menu.shadowRoot!.querySelector("button"));
        expect(api.previewAdjustment).not.toHaveBeenCalled();
      } finally {
        await page.viewport(oldWidth, oldHeight);
      }
    },
  );

  it("brings Tab from the bill ⋮'s Discount sheet's last control back to its first, not the page behind, and names the bill in its dialog's name", async () => {
    const { el } = await mountApp();
    const order = await openTable4(el, "en-GB");
    await openTableMenu(order);
    const menu = order.shadowRoot!.querySelector("[data-table-menu]")!;
    await userEvent.click(menu.querySelector<HTMLElement>("[data-discount-bill]")!);
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    const editor = sheet(el)!;
    await editor.updateComplete;
    const step = editor.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
    const reasons = [...editor.shadowRoot!.querySelectorAll<HTMLElement>("[data-reason]")];
    expect(reasons.length).toBeGreaterThan(0);
    const button = (row: HTMLElement) => row.shadowRoot!.querySelector("button")!;
    button(reasons.at(-1)!).focus();
    expect(deepActiveElement()).toBe(button(reasons.at(-1)!));
    await userEvent.keyboard("{Tab}");
    expect(composedContains(step, deepActiveElement()), "focus stays in the sheet").toBe(true);
    expect(deepActiveElement()).toBe(button(reasons[0]!));
    await expect.poll(accessibleDialogs).toEqual(["DISCOUNT 4 · Bill 1"]);
  });
});

describe("till-app: an adjustment someone must approve", () => {
  it("asks the approver for their PIN and applies it under the waiter, who stays signed in", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(approval(el)!.reason).toBe("Complaint needs an approver's PIN.");
    expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(approval(el)!.authorizers).toEqual([{ personId: "m-1", displayName: "Marta" }]);

    await pinPad(el, "7777");

    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: {
          ...ask,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(sheet(el)).toBeNull();
    // Still the waiter's session: not locked, not signed out, and the drawer override untouched.
    expect(lock(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    expect(api.openDrawer).not.toHaveBeenCalled();
  });

  it("asks the approver's PIN inside the Discount sheet, with no window under the app", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(sheet(el)!.shadowRoot!.querySelectorAll("till-supervisor-override-dialog")).toHaveLength(
      1,
    );
    await pinPad(el, "7777");
    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: {
          ...ask,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
  });

  it("takes no other preview or confirm from the Discount sheet while it asks for the PIN", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    expect(api.listApprovers).toHaveBeenCalledOnce();
    emit(sheet(el)!, "adjust-confirm", {});
    emit(sheet(el)!, "adjust-preview", { action: "comp", reasonId: "r-complaint", note: null });
    await flush(el);
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    expect(api.listApprovers).toHaveBeenCalledOnce();
    expect(approval(el)).not.toBeNull();
  });

  it("closes the whole-bill Discount sheet on Escape from the PIN step, applying nothing, and gives focus back to the bill ⋮", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await openTableMenu(order);
    const menu = order.shadowRoot!.querySelector("[data-table-menu]")!;
    await userEvent.click(menu.querySelector<HTMLElement>("[data-discount-bill]")!);
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await chooseReason(el, "Complaint");
    await press(el, confirmSheet(el));
    await expect.poll(() => approval(el)).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet(el)).toBeNull();
    await el.updateComplete;
    await expect
      .poll(() => menu.shadowRoot!.activeElement)
      .toBe(menu.shadowRoot!.querySelector("button"));
    expect(approval(el)).toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("takes the approver's PIN and Enter from a keyboard, in the Discount sheet", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    const override = approval(el)!;
    await chooseApprover(override, "m-1");

    await userEvent.keyboard("7777{Enter}");
    await flush(el);

    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: {
          ...ask,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
  });

  it("keeps the PIN prompt open after a wrong PIN, saying so", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      applyAdjustment: vi.fn().mockRejectedValue({ code: "pin.invalid", status: 401 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    await pinPad(el, "0000");

    expect(approval(el)).not.toBeNull();
    expect(approval(el)!.error?.code).toBe("pin.invalid");
    expect(shownRefusal(approval(el)!)).toBe("Wrong PIN.");
    expect(sheet(el)).not.toBeNull();
  });

  it("keeps the PIN prompt open after too many wrong PINs, saying so when the refusal carries no seconds", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      applyAdjustment: vi.fn().mockRejectedValue({ code: "pin.throttled", status: 429 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    await pinPad(el, "7777");

    expect(approval(el)).not.toBeNull();
    expect(approval(el)!.error?.code).toBe("pin.throttled");
    expect(shownRefusal(approval(el)!)).toBe("Too many wrong PINs.");
    expect(sheet(el)).not.toBeNull();
  });

  it("counts the approver's wait down in the PIN prompt after too many wrong PINs", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      applyAdjustment: vi
        .fn()
        .mockRejectedValue({ code: "pin.throttled", retryAfterSeconds: 5, status: 429 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    await pinPad(el, "7777");

    expect(shownRefusal(approval(el)!)).toBe("Too many wrong PINs. 5 s");
    expect(sheet(el)).not.toBeNull();
  });

  it("goes back to the confirm step when the approver prompt is cancelled", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    await press(el, approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
    await expect.poll(() => approval(el)).toBeNull();
    expect(confirmSheet(el)).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("asks the server for people holding comp approval", async () => {
    const { el } = await mountApp({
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
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(approval(el)!.authorizers).toEqual([{ personId: "m-1", displayName: "Marta" }]);
  });

  it("asks for comp approvers when the bill limit is exceeded", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "bill", amount: "50.00", percentBp: null },
          },
        }),
      ),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
  });
});

describe("till-app: a bill changed on another device", () => {
  it("reads the bill again after a refused apply, says what changed, and sends nothing again", async () => {
    // A window-focus read before the refusal must still see the unchanged bill.
    let refused = false;
    const getTabLines = vi
      .fn()
      .mockImplementation(async () =>
        refused
          ? { lines: [{ ...wine, quantity: "2.000" }], revision: 8 }
          : { lines: [wine], revision: 6 },
      );
    const { el } = await mountApp({
      getTabLines,
      applyAdjustment: vi.fn().mockImplementation(async () => {
        refused = true;
        throw {
          code: "working_order.out_of_date",
          workingOrderId: "wo-4",
          revision: 8,
          status: 409,
        };
      }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    const reads = getTabLines.mock.calls.length;

    await press(el, confirmSheet(el));

    expect(api.applyAdjustment).toHaveBeenCalledOnce();
    expect(getTabLines.mock.calls.length).toBeGreaterThan(reads);
    expect(sheet(el)).toBeNull();
    expect(order.revision).toBe(8);
    expect(banner(el)!.textContent).toBe(t("adjust.changed_line").replace("{line}", "Wine"));

    // Acting again starts from the bill as it is now.
    await requestComp(el, order, 1);
    await sheetCount(el, 2);
    await chooseReason(el, "Complaint");
    expect(api.previewAdjustment).toHaveBeenLastCalledWith("wo-4", { ...ask, expectedRevision: 8 });
    expect(api.applyAdjustment).toHaveBeenCalledOnce();
  });

  it("says a dish is gone when the bill read again no longer has it, after a refused preview", async () => {
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [wine], revision: 6 })
      .mockResolvedValue({ lines: [], revision: 8 });
    const { el } = await mountApp({
      getTabLines,
      previewAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("adjust.changed_line_gone").replace("{line}", "Wine"));
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("says the bill changed when a whole-bill discount is refused as out of date", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    const order = await openTable4(el);
    await openTableMenu(order);
    await press(
      el,
      order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-discount-bill]")!,
    );
    await tapSheet(el, '[data-reason="r-complaint"]');
    await expect.poll(() => banner(el)?.textContent).toBe(t("adjust.changed_bill"));
    expect(sheet(el)).toBeNull();
  });
});

describe("till-app: an adjustment with no answer", () => {
  it("sends a request that got no answer again under the same submission id, and a new confirmation under a new one", async () => {
    const applyAdjustment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ adjustmentIds: ["a-1"], revision: 7, party: null });
    const { el } = await mountApp({ applyAdjustment });
    const order = await openTable4(el);
    await previewComp(el, order);

    confirmSheet(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull(), { timeout: 4000, interval: 50 });
    await flush(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    const ids = applyAdjustment.mock.calls.map(
      ([, command]) => (command as AdjustmentCommand).submissionId,
    );
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("reads the bill again and says the change may have been made when no answer ever comes", async () => {
    const applyAdjustment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ applyAdjustment });
    const order = await openTable4(el);
    await previewComp(el, order);
    const reads = vi.mocked(api.getTabLines).mock.calls.length;

    confirmSheet(el).click();
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(() => expect(banner(el)?.textContent).toBe(t("adjust.unconfirmed")), {
      timeout: 4000,
      interval: 50,
    });
    await flush(el);

    expect(applyAdjustment).toHaveBeenCalledTimes(3);
    expect(sheet(el)).toBeNull();
    expect(banner(el)!.textContent).toBe(t("adjust.unconfirmed"));
    expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(reads);
  });
});

describe("till-app: a refused adjustment", () => {
  it("shows a refusal that names no field above the action, and the action stays usable", async () => {
    const { el } = await mountApp({
      applyAdjustment: vi
        .fn()
        .mockRejectedValue({ code: "bill.received_exceeds_total", status: 409 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    expect(sheetMessage(el)).toBe(codeMessage("bill.received_exceeds_total"));
    expect((confirmSheet(el) as HTMLElement & { disabled: boolean }).disabled).toBe(false);
  });

  it("says a discount refused for raising the bill over the simplified-invoice limit can take more off, and asks again", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi
        .fn()
        .mockResolvedValueOnce(preview())
        .mockRejectedValueOnce({
          code: "sale.total_exceeds_simplified_limit",
          status: 409,
          total: "20.40",
          limit: "20.00",
        })
        .mockResolvedValue(preview()),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    await chooseReason(el, "Complaint");
    await tapDiscountKind(el, "percent", flush);
    await tapSheet(el, "[data-quick-more]");
    await typeSheet(el, "percent", "10");
    await press(el, confirmSheet(el));

    const percent = (percentBp: number) => [
      "wo-4",
      { ...ask, action: "discount_percent", percentBp },
    ];
    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-4", ask], percent(1000)]);
    await expect
      .poll(() => sheetMessage(el))
      .toBe("This would raise the bill above the limit for a simplified invoice.");
    expect(confirmText(el)).toBe("Take 10% off 1 Wine");
    expect((confirmSheet(el) as HTMLElement & { disabled: boolean }).disabled).toBe(false);

    await typeSheet(el, "percent", "50");
    await press(el, confirmSheet(el));
    expect(api.previewAdjustment).toHaveBeenLastCalledWith(...percent(5000));
    await expect.poll(() => confirmText(el)).toBe("Take 50% off 1 Wine ·\u00a0−\u2060€30.00");
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("goes back to the form with a refusal naming a field under that field", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi
        .fn()
        .mockRejectedValue({ code: "adjustment.action_not_allowed", status: 409 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);

    await expect.poll(() => sheetMessage(el)).toBe(codeMessage("adjustment.action_not_allowed"));
    expect(inSheet(el, '[data-reason="r-complaint"]')).not.toBeNull();
    expect(inSheet(el, "[data-discount-confirm]")).toBeNull();
  });

  it("reads the reasons again when the one chosen is no longer in use", async () => {
    const listAdjustmentReasons = vi
      .fn()
      .mockResolvedValueOnce([complaint, mistake])
      .mockResolvedValue([{ ...complaint, id: "r-other", name: "Guest recovery" }]);
    const { el } = await mountApp({
      listAdjustmentReasons,
      applyAdjustment: vi.fn().mockRejectedValue({ code: "adjustment_reason.not_found" }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));

    expect(listAdjustmentReasons).toHaveBeenCalledTimes(2);
    await expect
      .poll(() =>
        [...sheet(el)!.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
          row.getAttribute("label"),
        ),
      )
      .toEqual(["Guest recovery"]);
    expect(sheetMessage(el)).toBe(codeMessage("adjustment_reason.not_found"));
  });

  it("offers Try again when the box does not answer a preview", async () => {
    const refused = new TypeError("Failed to fetch");
    const { el } = await mountApp({ previewAdjustment: vi.fn().mockRejectedValue(refused) });
    const order = await openTable4(el);
    await previewComp(el, order);
    expect(inSheet(el, "[data-first-read-failed]")?.textContent).toContain("Can't reach the box.");
    expect(inSheet(el, "[data-first-read-retry]")?.textContent).toContain("Try again");
  });

  it("gives up reading the approvers at the time limit, and offers Try again", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      listApprovers: vi.fn(
        (_permission: string, options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      confirmSheet(el).click();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(sheet(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      await sheet(el)!.updateComplete;

      expect(sheet(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(inSheet(el, "[data-first-read-failed]")?.textContent).toContain(
        "Can't reach the box.",
      );
      expect(inSheet(el, "[data-first-read-retry]")?.textContent).toContain("Try again");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries only the missing approvers before asking for a PIN", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      listApprovers: vi
        .fn()
        .mockRejectedValueOnce(new TypeError())
        .mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(approval(el)).toBeNull();
    expect(inSheet(el, "[data-first-read-retry]")).not.toBeNull();
    await tapSheet(el, "[data-first-read-retry]");
    expect(approval(el)?.authorizers[0]?.displayName).toBe("Marta");
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    expect(applied()).toEqual([]);
  });

  it.each([
    [
      { code: "authorization.not_permitted", permission: "adjustment.apply" },
      "You don't have permission to do that.",
    ],
    [
      { code: "adjustment.approval_required", approval: "reason" },
      codeMessage("adjustment.approval_required", "en"),
    ],
  ] as const)("closes approval and shows %j above the action", async (error, words) => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      applyAdjustment: vi.fn().mockRejectedValue(error),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    await pinPad(el, "7777");
    expect(approval(el)).toBeNull();
    expect(sheetMessage(el)).toBe(words);
  });

  it.each([
    ["wo-5", "Bill 2: This order already has a card payment in progress."],
    ["wo-unlisted", "Another bill: This order already has a card payment in progress."],
    ["wo-4", "This order already has a card payment in progress."],
  ])("names the bill a discount waits for when it is another one: %s", async (named, said) => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([bill, { ...bill, workingOrderId: "wo-5", billNumber: 2 }]),
      applyAdjustment: vi
        .fn()
        .mockRejectedValueOnce({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: named,
        })
        .mockRejectedValue({ code: "device.unauthorized", status: 403 }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    await expect.poll(() => sheetMessage(el)).toBe(said);

    await press(el, confirmSheet(el));
    await expect.poll(() => sheetMessage(el)).toBe(codeMessage("device.unauthorized"));
  });

  it("drops the other bill's name when the bill on screen has since been changed elsewhere", async () => {
    const { el } = await mountApp({
      applyAdjustment: vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: "wo-unlisted",
      }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    await expect.poll(() => sheetMessage(el)).toMatch(/^Another bill: /);
    vi.mocked(api.listDrafts).mockResolvedValue({
      drafts: [],
      billEdits: [{ ...billEdit, editorVersion: 2, editorId: null, editorName: null }],
    });
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);

    await press(el, confirmSheet(el));

    await expect.poll(() => sheetMessage(el)).toBe(codeMessage("draft.out_of_date"));
  });

  // An approver's PIN check answers only `pin.invalid` or `pin.throttled`; the apply route's own
  // `person.not_found` names the operator (`apps/server/src/adjustments-apply.ts`), not the approver.
  it.each(["person.not_found", "person.suspended"])(
    "closes the approver prompt on %s and shows the generic refusal above the action",
    async (code) => {
      const { el } = await mountApp({
        previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
        applyAdjustment: vi.fn().mockRejectedValue({ code, personId: "w-1", status: 404 }),
      });
      const order = await openTable4(el);
      await previewComp(el, order);
      await press(el, confirmSheet(el));
      await pinPad(el, "7777");
      expect(approval(el)).toBeNull();
      expect(sheetMessage(el)).toBe(codeMessage("server.internal"));
    },
  );
});

describe("till-app: the adjustment flow and the operator's session", () => {
  it("closes the sheet when the till locks", async () => {
    const activity = sessionActivityStub();
    const { el } = await mountApp({}, activity);
    const order = await openTable4(el);
    await previewComp(el, order);
    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(sheet(el)).toBeNull();
  });
});

describe("till-app: answers that arrive after the flow moved on", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it("reads the reasons once however often Discount is pressed while they load", async () => {
    const reasons = deferred<AdjustmentReason[]>();
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(() => reasons.promise) });
    const order = await openTable4(el);
    await requestComp(el, order);
    await requestComp(el, order);
    reasons.resolve([complaint]);
    await flush(el);
    expect(api.listAdjustmentReasons).toHaveBeenCalledOnce();
    expect(sheet(el)).not.toBeNull();
  });

  it("opens nothing when the till locks while the reasons load", async () => {
    const reasons = deferred<AdjustmentReason[]>();
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(() => reasons.promise) });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    emit(tableOrder(el), "logout");
    await flush(el);
    reasons.resolve([complaint]);
    await flush(el);
    expect(sheet(el)).toBeNull();
  });

  it("sends one preview while one is out, and none of its answer reaches a closed sheet", async () => {
    const answer = deferred<AdjustmentPreview>();
    const { el } = await mountApp({ previewAdjustment: vi.fn(() => answer.promise) });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    await chooseReason(el, "Complaint");
    const choice = { action: "comp", reasonId: "r-complaint", note: null };
    emit(sheet(el)!, "adjust-preview", choice);
    emit(sheet(el)!, "adjust-preview", choice);
    await flush(el);
    expect(api.previewAdjustment).toHaveBeenCalledOnce();

    emit(sheet(el)!, "adjust-close");
    await flush(el);
    answer.resolve(preview());
    await flush(el);
    expect(sheet(el)).toBeNull();
  });

  it("says nothing of a refused preview once the sheet is closed", async () => {
    const answer = deferred<AdjustmentPreview>();
    const { el } = await mountApp({ previewAdjustment: vi.fn(() => answer.promise) });
    const order = await openTable4(el);
    await previewComp(el, order);
    emit(sheet(el)!, "adjust-close");
    await flush(el);
    answer.reject({ code: "working_order.out_of_date" });
    await flush(el);
    expect(sheet(el)).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("opens no PIN prompt when the approvers arrive after the sheet closed", async () => {
    const approvers = deferred<{ personId: string; displayName: string }[]>();
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      listApprovers: vi.fn(() => approvers.promise),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    emit(sheet(el)!, "adjust-close");
    await flush(el);
    approvers.resolve([{ personId: "m-1", displayName: "Marta" }]);
    await flush(el);
    expect(approval(el)).toBeNull();
  });

  it("sends one apply however often the approver authorizes while it is out", async () => {
    const answer = deferred<unknown>();
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
      applyAdjustment: vi.fn(() => answer.promise),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "7777" });
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "7777" });
    await flush(el);
    expect(api.applyAdjustment).toHaveBeenCalledOnce();
    answer.resolve({ adjustmentIds: ["a-1"], revision: 7, party: null });
    await flush(el);
    expect(sheet(el)).toBeNull();
  });

  it("changes nothing on screen when an apply is answered after the till locked", async () => {
    for (const outcome of ["applied", "refused"] as const) {
      const answer = deferred<unknown>();
      const activity = sessionActivityStub();
      const { el } = await mountApp({ applyAdjustment: vi.fn(() => answer.promise) }, activity);
      const order = await openTable4(el);
      await previewComp(el, order);
      await press(el, confirmSheet(el));
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      const reads = vi.mocked(api.getTabLines).mock.calls.length;
      if (outcome === "applied")
        answer.resolve({ adjustmentIds: ["a-1"], revision: 7, party: null });
      else answer.reject({ code: "bill.received_exceeds_total" });
      await flush(el);
      expect(sheet(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(vi.mocked(api.getTabLines).mock.calls.length).toBe(reads);
      cleanupWidgets();
    }
  });

  it("closes the Discount sheet when a finish pressed before it answers and the till leaves the table", async () => {
    const finished = deferred<void>();
    const { el } = await mountApp({ finishTable: vi.fn(() => finished.promise) });
    const order = await openTable4(el);
    emit(order, "finish-table");
    await flush(el);
    await requestComp(el, order, 1);
    expect(sheet(el)!.target!.lineId).toBe("line-1");

    finished.resolve();
    await flush(el);

    expect(tableOrder(el)).toBeNull();
    expect(sheet(el)).toBeNull();
  });

  it("closes a sheet whose apply is out when the till leaves the table, and that apply's answer closes no sheet opened after", async () => {
    const finished = deferred<void>();
    const answer = deferred<unknown>();
    const { el } = await mountApp({
      finishTable: vi.fn(() => finished.promise),
      applyAdjustment: vi.fn(() => answer.promise),
    });
    const order = await openTable4(el);
    emit(order, "finish-table");
    await flush(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    finished.resolve();
    await flush(el);
    expect(sheet(el)).toBeNull();

    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const reopened = tableOrder(el);
    await requestComp(el, reopened, 1);
    answer.resolve({ adjustmentIds: ["a-1"], revision: 7, party: null });
    await flush(el);

    expect(api.applyAdjustment).toHaveBeenCalledOnce();
    expect(sheet(el)!.target!.lineId).toBe("line-1");
  });

  it(
    "reads the floor again when an apply out as the till leaves the table never gets an answer",
    { timeout: 10_000 },
    async () => {
      const answer = deferred<unknown>();
      const landed: TableState = {
        ...table4,
        tabTotal: "0.00",
        party: { ...party, revision: 5, outstanding: "0.00" },
      };
      const applyAdjustment = vi
        .fn()
        .mockImplementationOnce(() => answer.promise)
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockImplementationOnce(async () => {
          vi.mocked(api.getTablesState).mockResolvedValue([landed]);
          throw new TypeError("Failed to fetch");
        });
      const { el } = await mountApp({ applyAdjustment });
      const order = await openTable4(el);
      await previewComp(el, order);
      await press(el, confirmSheet(el));
      emit(order, "back-to-floor");
      await expect.poll(() => tableOrder(el)).toBeNull();
      expect(sheet(el)).toBeNull();

      answer.reject(new TypeError("Failed to fetch"));
      // The resends wait real time; the poll returns once the floor is read after the last one.
      await vi.waitFor(() => expect(floor(el).tables).toEqual([landed]), { timeout: 5_000 });

      expect(applyAdjustment).toHaveBeenCalledTimes(3);
      expect(banner(el)).toBeNull();
    },
  );

  it("says the bill changed when the dish it named is as it was", async () => {
    const { el } = await mountApp({
      applyAdjustment: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(banner(el)!.textContent).toBe(t("adjust.changed_bill"));
  });
});

describe("till-app: what is confirmed is what was previewed (review fix I1)", () => {
  it("applies and shows the choice the preview was asked for, even after a field is pressed while it was out", async () => {
    let answer!: (value: AdjustmentPreview) => void;
    const steaks: TabLine = { ...wine, name: "Steak", quantity: "2.000", unitPriceGross: "25.00" };
    const { el } = await mountApp({
      getTabLines: vi.fn().mockResolvedValue({ lines: [steaks], revision: 6 }),
      previewAdjustment: vi.fn(
        () => new Promise<AdjustmentPreview>((resolve) => (answer = resolve)),
      ),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    await sheetCount(el, 1);
    await chooseReason(el, "Complaint");
    expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith("wo-4", {
      ...ask,
      quantity: "1",
    });

    // Pressed while the preview is out: it must change nothing that is confirmed.
    await press(el, discountKindRadio(sheet(el)!, "percent"));
    answer(preview({ reduction: "25.00" }));
    await flush(el);
    await sheet(el)!.updateComplete;

    expect(discountKindRadio(sheet(el)!, "free").getAttribute("aria-checked")).toBe("true");
    expect(confirmText(el)).toBe("Make 1 Steak free ·\u00a0−\u2060€25.00");
    await press(el, confirmSheet(el));
    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: { ...ask, quantity: "1", submissionId: expect.any(String) },
      },
    ]);
  });

  it("titles the PIN prompt by approval, naming no role", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byReason })),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!.heading).toBe("Approval needed");
    expect(
      approval(el)!.shadowRoot!.querySelector("wt-combobox")!.getAttribute("placeholder"),
    ).toBe("Choose who approves");
  });
});

describe("till-app: giving away part of a dish of two, with an extra on each", () => {
  const pair: TabLine = { ...wine, quantity: "2.000", unitPriceGross: "15.00" };
  const extra: TabLine = {
    ...wine,
    id: "line-2",
    lineNo: 2,
    name: "Cheese",
    parentLineNo: 1,
    quantity: "2.000",
    unitPrecision: null,
    unitPriceGross: "1.00",
    state: null,
  };
  const mountPair = () =>
    mountApp({
      getTabLines: vi.fn().mockResolvedValue({ lines: [pair, extra], revision: 6 }),
    });

  it("gives away one of them, then shows the one given away with its own extra under it", async () => {
    const getTabLines = vi
      .fn()
      .mockResolvedValueOnce({ lines: [pair, extra], revision: 6 })
      .mockResolvedValue({
        // As the server lists it once split: the part given away and its extra numbered last.
        lines: [
          { ...pair, quantity: "1.000" },
          { ...extra, quantity: "1.000" },
          {
            ...pair,
            id: "line-3",
            lineNo: 3,
            quantity: "1.000",
            unitPriceGross: "0.00",
            listUnitPriceGross: "15.00",
          },
          {
            ...extra,
            id: "line-4",
            lineNo: 4,
            parentLineNo: 3,
            quantity: "1.000",
            unitPriceGross: "0.00",
            listUnitPriceGross: "1.00",
          },
        ],
        revision: 7,
      });
    const { el } = await mountApp({ getTabLines });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    await sheetCount(el, 1);
    await chooseReason(el, "Complaint");
    await press(el, confirmSheet(el));

    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: { ...ask, quantity: "1", submissionId: expect.any(String) },
      },
    ]);
    const fallback = await sentFallbackFor(order);
    const rows = [...fallback.querySelectorAll(".sent-fallback-row")];
    expect(
      [...fallback.querySelectorAll<HTMLElement>("[data-sent-fallback-line]")].map((dish) => [
        dish.dataset.sentFallbackLine,
        [...dish.querySelectorAll<HTMLElement>("[data-sent-fallback-extra]")].map(
          (extra) => extra.dataset.sentFallbackExtra,
        ),
      ]),
    ).toEqual([
      ["line-1", ["line-2"]],
      ["line-3", ["line-4"]],
    ]);
    expect(rows.map((row) => row.parentElement!.hasAttribute("data-sent-fallback-extra"))).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(rows[3]!.querySelector(".sent-fallback-name")!.textContent).toContain("Cheese");
    expect(rows[3]!.querySelector(".line-total s")!.textContent).toBe(
      formatMoney("1.00", currentLocale()),
    );
    expect(rows[1]!.querySelector(".line-total s")).toBeNull();
    await requestComp(el, order, 4);
    expect(sheet(el)!.target!.name).toBe("Cheese (with Wine)");
  });

  it("gives away an extra on its own, sending no quantity", async () => {
    const { el } = await mountPair();
    const order = await openTable4(el);
    await requestComp(el, order, 2);
    expect(sheet(el)!.shadowRoot!.querySelector("[data-quantity]")).toBeNull();
    await chooseReason(el, "Complaint");
    await press(el, confirmSheet(el));

    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: { ...ask, lineId: "line-2", submissionId: expect.any(String) },
      },
    ]);
  });
});

describe("till-app: a box update while an adjustment still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out", async () => {
    const applyAdjustment = vi.fn(() => new Promise(() => {}));
    const activity = sessionActivityStub();
    const { el } = await mountApp({ applyAdjustment }, activity);
    const reload = vi.fn();
    el.reload = reload;
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    expect(applyAdjustment).toHaveBeenCalledOnce();

    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });
});

describe("till-app: service cancellation consent", () => {
  const consent = (
    status: CancellationRead["context"]["billStatus"] = "open",
    stage: CancellationRead["context"]["stage"] = "started",
  ): CancellationRead => ({
    billId: "wo-4",
    ...(status === "settled" ? { refundValue: { quantity: "1.000", gross: "30.00" } } : {}),
    revision: 3,
    billRevision: 6,
    context: {
      billStatus: status,
      stage,
      components: [
        {
          id: "kitchen-1",
          lineId: "line-1",
          state: stage === "started" ? "preparing" : "queued",
          firedAt: "2026-10-17T10:00:00Z",
          requestedAt: null,
          stationId: "station-1",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  });
  const cancelDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
  async function openCancel(el: TillApp) {
    emit(tableOrder(el), "cancel-item", { lineId: "line-1" });
    await flush(el);
  }
  async function clickChoice(el: TillApp, selector: string) {
    const widget = cancelDialog(el)!;
    await widget.updateComplete;
    await userEvent.click(
      page.elementLocator(widget.shadowRoot!.querySelector<HTMLElement>(selector)!),
    );
    await flush(el);
  }
  async function chooseChargedReason(el: TillApp) {
    const widget = cancelDialog(el)!;
    await clickChoice(el, '[data-reason="r-mistake"]');
    const note = widget.shadowRoot!.querySelector('wt-input[name="note"]');
    expect(note).not.toBeNull();
    emit(note!, "wt-change", { value: "Wrong dish" });
    await flush(el);
  }
  const apiFor = (read: CancellationRead = consent(), more: Record<string, unknown> = {}) => ({
    getCancellation: vi.fn().mockResolvedValue(read),
    cancelItem: vi.fn().mockResolvedValue({ revision: 4 }),
    ...more,
  });

  function offBillChoice(read: CancellationRead = consent()) {
    return {
      lineId: "line-1",
      quantity: "1",
      outcome: "remove_charge",
      consent: read,
      reasonId: "r-mistake",
      note: "Wrong dish",
    };
  }
  async function submitOffBill(el: TillApp) {
    emit(cancelDialog(el)!, "cancel-item-choice", offBillChoice());
    await flush(el);
  }
  it("asks the approver's PIN inside the Cancel sheet, sends the same cancel, and opens no drawer", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    // The shell's own approval listener opens the drawer.
    const reachedShell = vi.fn();
    el.addEventListener("override-confirm", reachedShell);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(
      cancelDialog(el)!.shadowRoot!.querySelectorAll("till-supervisor-override-dialog"),
    ).toHaveLength(1);
    await pinPad(el, "5678");
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    expect(methods.cancelItem.mock.calls[0]![2]).toEqual({
      quantity: "1",
      outcome: "remove_charge",
      expectedPartyRevision: 3,
      expectedBillRevision: 6,
      expectedEdit: billEdit,
      expectedContext: consent().context,
      submissionId: expect.any(String),
      reasonId: "r-mistake",
      note: "Wrong dish",
      approver: { personId: "m-1", pin: "5678" },
    });
    expect(api.openDrawer).not.toHaveBeenCalled();
    expect(reachedShell).not.toHaveBeenCalled();
  });

  it("sends nothing and leaves no question open when the till locks with a PIN half typed", async () => {
    const activity = sessionActivityStub();
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods, activity);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    const step = approval(el)!;
    await chooseApprover(step, "m-1");
    await typeApproverPin(step, "12");
    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(cancelDialog(el)).toBeNull();
    expect(approval(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(methods.cancelItem).not.toHaveBeenCalled();
  });

  it.each(["en-GB", "es-ES"])(
    "keeps a fingerprint refusal and its cancellation choice retryable in %s",
    async (locale) => {
      const cancelItem = vi
        .fn()
        .mockRejectedValue({ code: "fiscal.fingerprint_mismatch", status: 409 });
      const { el } = await mountApp(apiFor(consent(), { cancelItem }));
      await openTable4(el);
      setLocale(locale);
      await openCancel(el);
      await submitOffBill(el);
      const editor = cancelDialog(el)!;
      await editor.updateComplete;
      expect(sheetRefusal(editor.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
        codeMessage("fiscal.fingerprint_mismatch"),
      );
      expect(editor.busy).toBe(false);
      expect(cancelItem).toHaveBeenCalledOnce();
      await submitOffBill(el);
      expect(cancelItem).toHaveBeenCalledTimes(2);
      expect(cancelDialog(el)).toBe(editor);
      expect(tableOrder(el)).not.toBeNull();
      setLocale("en-GB");
    },
  );

  it("A803 portion grouping: Cancel on a grouped row reads the cancellation for the three and sends them", async () => {
    const lineIds = ["line-1", "line-2", "line-3"];
    const base = consent();
    const read: CancellationRead = {
      ...base,
      context: {
        ...base.context,
        components: lineIds.map((lineId, i) => ({
          ...base.context.components[0]!,
          id: `kitchen-${i + 1}`,
          lineId,
        })),
      },
    };
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    await openTable4(el);
    emit(tableOrder(el), "cancel-item", { lineId: "line-1", lineIds });
    await flush(el);
    expect(methods.getCancellation).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      signal: expect.any(AbortSignal),
      lineIds,
    });
    expect(cancelDialog(el)!.lineIds).toEqual(lineIds);
    emit(cancelDialog(el)!, "cancel-item-choice", { ...offBillChoice(read), quantity: "2" });
    await flush(el);
    expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      expect.objectContaining({ lineId: "line-1", lineIds, quantity: "2", action: "cancel" }),
    );
    expect(methods.cancelItem).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "line-1",
      expect.objectContaining({ lineIds, quantity: "2" }),
      expect.any(Object),
    );
  });

  it("passes on to the Cancel sheet that staff said the kitchen has started the dish", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    emit(tableOrder(el), "cancel-item", { lineId: "line-1", preparationStarted: true });
    await flush(el);
    expect(cancelDialog(el)!.preparationStarted).toBe(true);
  });

  it("A803 portion grouping: Cancel on a single line reads and sends that line alone", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(methods.getCancellation).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      signal: expect.any(AbortSignal),
    });
    await submitOffBill(el);
    expect(Object.keys(vi.mocked(api.previewAdjustment).mock.calls[0]![1])).not.toContain(
      "lineIds",
    );
    expect(Object.keys(methods.cancelItem.mock.calls[0]![2] as object)).not.toContain("lineIds");
  });

  it("previews and applies off-bill cancellation from its main dialog without a second editor", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith("wo-4", {
      expectedRevision: 6,
      expectedEdit: billEdit,
      lineId: "line-1",
      action: "cancel",
      reasonId: "r-mistake",
      note: "Wrong dish",
      quantity: "1",
    });
    expect(methods.cancelItem).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "line-1",
      {
        quantity: "1",
        outcome: "remove_charge",
        expectedPartyRevision: 3,
        expectedBillRevision: 6,
        expectedEdit: billEdit,
        expectedContext: consent().context,
        submissionId: expect.any(String),
        reasonId: "r-mistake",
        note: "Wrong dish",
      },
      expect.any(Object),
    );
    expect(adjustmentSheet(el)).toBeNull();
    expect(cancelDialog(el)).toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });
  it("opens approval from the cancellation action and retains its reason through a PIN retry", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "pin.invalid" })
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(approval(el)?.authorizers).toEqual([{ personId: "m-1", displayName: "Marta" }]);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(adjustmentSheet(el)).toBeNull();
    await pinPad(el, "1234");
    expect(approval(el)?.error).toEqual({ code: "pin.invalid", personId: "m-1" });
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "5678" });
    await flush(el);
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({
      reasonId: "r-mistake",
      note: "Wrong dish",
      expectedContext: consent().context,
      expectedEdit: billEdit,
      approver: { personId: "m-1", pin: "5678" },
    });
    expect(cancelDialog(el)).toBeNull();
    expect(approval(el)).toBeNull();
  });
  it("keeps an off-bill preview refusal in the main editor and allows retry", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi
        .fn()
        .mockRejectedValueOnce({ code: "adjustment.note_required" })
        .mockResolvedValue(preview()),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(cancelDialog(el)?.refusal).toBe(codeMessage("adjustment.note_required"));
    expect(cancelDialog(el)?.refusalField).toBe("note");
    expect(adjustmentSheet(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await submitOffBill(el);
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });
  it("ignores an off-bill preview returned after the API is replaced", async () => {
    let answer!: (value: AdjustmentPreview) => void;
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockImplementation(
        () =>
          new Promise<AdjustmentPreview>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    el.api = stubApi();
    await flush(el);
    answer(preview());
    await flush(el);
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(cancelDialog(el)).toBeNull();
    expect(approval(el)).toBeNull();
  });
  it("returning from cancellation approval keeps the inline draft and does not cancel food", async () => {
    const previewAdjustment = vi.fn().mockResolvedValue(preview({ needsApproval: byServed }));
    const methods = apiFor(consent(), {
      previewAdjustment,
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_no_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(approval(el)).not.toBeNull();
    emit(approval(el)!, "override-cancel");
    await flush(el);
    expect(
      cancelDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="note"]',
      )!.value,
    ).toBe("Wrong dish");
    expect(cancelDialog(el)!.busy).toBe(false);
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await clickChoice(el, "[data-few-words-confirm]");
    expect(approval(el)).not.toBeNull();
    expect(previewAdjustment).toHaveBeenCalledTimes(2);
    expect(previewAdjustment.mock.calls[1]![1]).toMatchObject({
      reasonId: "r-mistake",
      note: "Wrong dish",
    });
  });

  it("keeps a failed off-bill preview retryable without claiming an uncertain cancellation", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(preview()),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(cancelDialog(el)).not.toBeNull();
    expect(cancelDialog(el)?.busy).toBe(false);
    expect(
      cancelDialog(el)!.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent,
    ).toContain("Can't reach the box.");
    await clickChoice(el, "[data-first-read-retry]");
    expect(api.previewAdjustment).toHaveBeenCalledTimes(2);
    expect(banner(el)?.textContent ?? "").not.toContain(t("adjust.unconfirmed"));
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await submitOffBill(el);
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });
  it("gives up reading who can approve a cancellation at the time limit, and keeps it retryable", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn(
        (_permission: unknown, options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(cancelDialog(el)!, "cancel-item-choice", offBillChoice());
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
        signal: expect.any(AbortSignal),
      });
      expect(cancelDialog(el)?.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;

      expect(cancelDialog(el)?.busy).toBe(false);
      const root = cancelDialog(el)!.shadowRoot!;
      expect(root.querySelector("[data-first-read-failed]")?.textContent).toContain(
        "Can't reach the box.",
      );
      expect(root.querySelector("[data-first-read-retry]")?.textContent).toContain("Try again");
      expect(approval(el)).toBeNull();
      expect(methods.cancelItem).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("does not open old cancellation approval after its authorizer read completes for a new dialog", async () => {
    let answer!: (rows: { personId: string; displayName: string }[]) => void;
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    emit(cancelDialog(el)!, "cancel-item-close");
    await flush(el);
    await openCancel(el);
    const current = cancelDialog(el);
    answer([{ personId: "m-1", displayName: "Marta" }]);
    await flush(el);
    expect(cancelDialog(el)).toBe(current);
    expect(cancelDialog(el)?.busy).toBe(false);
    expect(approval(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
  });

  it("after the PIN step is cancelled, a new choice asks again and sends its own note", async () => {
    const methods = apiFor(consent(), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await submitOffBill(el);
    const old = approval(el)!;
    emit(old, "override-cancel");
    await flush(el);
    emit(cancelDialog(el)!, "cancel-item-choice", { ...offBillChoice(), note: "New confirmation" });
    await flush(el);
    expect(approval(el)).not.toBe(old);
    expect(approval(el)).not.toBeNull();
    await pinPad(el, "5678");
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
      note: "New confirmation",
      approver: { personId: "m-1", pin: "5678" },
    });
  });
  it("carries a charged cancellation's chosen reason and note without asking for approval", async () => {
    const read = consent();
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    emit(cancelDialog(el)!, "cancel-item-choice", {
      lineId: "line-1",
      quantity: "1",
      outcome: "keep_charge",
      consent: read,
      reasonId: "r-mistake",
      note: "Dropped before serving",
    });
    await flush(el);
    expect(methods.cancelItem.mock.calls[0]?.[2]).toMatchObject({
      outcome: "keep_charge",
      reasonId: "r-mistake",
      note: "Dropped before serving",
      expectedContext: read.context,
      expectedEdit: billEdit,
    });
    expect(api.previewAdjustment).not.toHaveBeenCalled();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(cancelDialog(el)).toBeNull();
  });

  it("loads the inline cancel reasons after the charged choice and sends only after the reason is selected", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    expect(api.listAdjustmentReasons).toHaveBeenCalledOnce();
    expect(
      [...cancelDialog(el)!.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
        row.getAttribute("data-reason"),
      ),
    ).toEqual(["r-mistake"]);
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await clickChoice(el, '[data-reason="r-mistake"]');
    const note = cancelDialog(el)!.shadowRoot!.querySelector('wt-input[name="note"]')!;
    emit(note, "wt-change", { value: "Wrong dish" });
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem.mock.calls[0]?.[2]).toMatchObject({
      outcome: "keep_charge",
      reasonId: "r-mistake",
      note: "Wrong dish",
    });
    expect(cancelDialog(el)).toBeNull();
  });

  it("retries a failed reasons read without sending a cancellation or losing its choice", async () => {
    const methods = apiFor();
    let reply!: (value: AdjustmentReason[]) => void;
    const retry = new Promise<AdjustmentReason[]>((resolve) => {
      reply = resolve;
    });
    const reasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(retry);
    const { el } = await mountApp({ ...methods, listAdjustmentReasons: reasons });
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    const root = cancelDialog(el)!.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(root.querySelector("[data-first-read-failed]")!.textContent).toContain(
      "Can't reach the box.",
    );
    expect(cancelDialog(el)!.refusal).toBe("");
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(cancelDialog(el)!.shadowRoot!.querySelector("[data-no-reason]")).not.toBeNull();
    expect(cancelDialog(el)!.shadowRoot!.querySelector("wt-step-sheet")!.backLabel).toContain(
      t("cancel.started_charge"),
    );
    await clickChoice(el, "[data-first-read-retry]");
    expect(reasons).toHaveBeenCalledTimes(2);
    expect(root.querySelector("[data-first-read-retry]")?.hasAttribute("loading")).toBe(true);
    reply([mistake]);
    await flush(el);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem.mock.calls[0]?.[2]).toMatchObject({
      outcome: "keep_charge",
      reasonId: "r-mistake",
      note: "Wrong dish",
    });
    expect(cancelDialog(el)).toBeNull();
  });

  it("does not publish an old reason answer into a reopened cancellation", async () => {
    let resolveOld!: (value: AdjustmentReason[]) => void;
    const oldReply = new Promise<AdjustmentReason[]>((resolve) => {
      resolveOld = resolve;
    });
    const methods = apiFor();
    const reasons = vi.fn().mockReturnValueOnce(oldReply).mockResolvedValue([mistake]);
    const { el } = await mountApp({ ...methods, listAdjustmentReasons: reasons });
    await openTable4(el);
    await openCancel(el);
    const original = cancelDialog(el)!;
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    expect(original.reasonsLoading).toBe(true);
    emit(original, "cancel-item-close");
    await flush(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    const current = cancelDialog(el)!;
    expect(current).not.toBe(original);
    expect(current.reasons).toEqual([mistake]);
    resolveOld([{ ...mistake, id: "old", name: "Old read" }]);
    await flush(el);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await flush(el);
    expect(cancelDialog(el)).toBe(current);
    expect(current.reasons).toEqual([mistake]);
    expect(methods.cancelItem).not.toHaveBeenCalled();
  });

  it("shows a charged cancellation's server reason refusal on the few-words step it was sent from, its confirm still usable", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue({ code: "adjustment_reason.not_found" }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    const widget = cancelDialog(el)!;
    expect(sheetRefusal(widget.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
      codeMessage("adjustment_reason.not_found"),
    );
    expect(
      widget.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-few-words-confirm]",
      )!.disabled,
    ).toBe(false);
  });

  it("offers the reasons read again after the server refuses a charged cancellation's reason as deleted", async () => {
    const replacement: AdjustmentReason = { ...mistake, id: "r-new", name: "Replacement" };
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue({ code: "adjustment_reason.not_found" }),
    });
    const reasons = vi.fn().mockResolvedValueOnce([mistake]).mockResolvedValue([replacement]);
    const { el } = await mountApp({ ...methods, listAdjustmentReasons: reasons });
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(reasons).toHaveBeenCalledTimes(2);
    const widget = cancelDialog(el)!;
    await widget.updateComplete;
    const sheet = widget.shadowRoot!.querySelector("wt-step-sheet")!;
    expect(sheetRefusal(sheet)).toBe(codeMessage("adjustment_reason.not_found"));
    await userEvent.click(sheet.shadowRoot!.querySelector<HTMLElement>(".back")!);
    await flush(el);
    expect(
      [
        ...widget.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>(
          "[data-reason]",
        ),
      ].map((row) => [row.getAttribute("data-reason"), row.label]),
    ).toEqual([["r-new", "Replacement"]]);
  });

  it("keeps the reasons shown and the refusal when they cannot be read again after a reason refusal", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue({ code: "adjustment.action_not_allowed" }),
    });
    const reasons = vi
      .fn()
      .mockResolvedValueOnce([mistake])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ ...methods, listAdjustmentReasons: reasons });
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(reasons).toHaveBeenCalledTimes(2);
    const widget = cancelDialog(el)!;
    await widget.updateComplete;
    expect(widget.reasons).toEqual([mistake]);
    expect(widget.reasonsLoading).toBe(false);
    expect(widget.refusal).toBe(codeMessage("adjustment.action_not_allowed"));
  });

  it("keeps a reasons read answering after its refused cancellation closed out of a reopened one", async () => {
    let answer!: (value: AdjustmentReason[]) => void;
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue({ code: "adjustment_reason.not_found" }),
    });
    const reasons = vi
      .fn()
      .mockResolvedValueOnce([mistake])
      .mockReturnValueOnce(new Promise<AdjustmentReason[]>((resolve) => (answer = resolve)))
      .mockResolvedValue([mistake]);
    const { el } = await mountApp({ ...methods, listAdjustmentReasons: reasons });
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(reasons).toHaveBeenCalledTimes(2);
    const refused = cancelDialog(el)!;
    emit(refused, "cancel-item-close");
    await flush(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    const current = cancelDialog(el)!;
    expect(current).not.toBe(refused);
    expect(current.reasons).toEqual([mistake]);
    answer([{ ...mistake, id: "r-new", name: "Replacement" }]);
    await flush(el);
    expect(cancelDialog(el)).toBe(current);
    expect(current.reasons).toEqual([mistake]);
    expect(current.refusal).toBe("");
  });

  it("reveals a newly required cancel note after the server refuses the stale reason definition", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "adjustment.note_required" })
        .mockResolvedValue({ revision: 4 }),
      listAdjustmentReasons: vi.fn().mockResolvedValue([{ ...mistake, noteRequired: false }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await clickChoice(el, '[data-reason="r-mistake"]');
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    const widget = cancelDialog(el)!;
    const field =
      widget.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="note"]');
    expect(field).not.toBeNull();
    expect(field!.required).toBe(true);
    expect(field!.error).toBe(codeMessage("adjustment.note_required"));
    expect(sheetRefusal(widget.shadowRoot!.querySelector("wt-step-sheet")!)).toBe("");
    expect(
      widget.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-few-words-confirm]",
      )!.disabled,
    ).toBe(true);
    emit(field!, "wt-change", { value: "Dropped before serving" });
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({
      reasonId: "r-mistake",
      note: "Dropped before serving",
    });
    expect(cancelDialog(el)).toBeNull();
  });

  it("No reason removes unstarted fired food and preserves the original kitchen read", async () => {
    const read = consent("open", "not_started");
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="table.sent_not_started"]');
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await clickChoice(el, "[data-no-reason]");
    expect(methods.cancelItem).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "line-1",
      {
        quantity: "1",
        outcome: "remove_charge",
        preparationStarted: false,
        expectedPartyRevision: 3,
        expectedBillRevision: 6,
        expectedEdit: billEdit,
        expectedContext: read.context,
        submissionId: expect.any(String),
      },
      expect.any(Object),
    );
    expect(api.listAdjustmentReasons).toHaveBeenCalledTimes(1);
    expect(api.previewAdjustment).not.toHaveBeenCalled();
    expect(adjustmentSheet(el)).toBeNull();
    expect(cancelDialog(el)).toBeNull();
  });

  it("Yes reaches the started cancellation path with its original context", async () => {
    const read = consent("open", "not_started");
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_no_charge"]');
    await removeCharge(el);
    expect(methods.cancelItem.mock.calls[0]?.[2]).toMatchObject({
      outcome: "remove_charge",
      preparationStarted: true,
      expectedContext: read.context,
      reasonId: "r-mistake",
      note: "Wrong dish",
    });
    expect(read.context.stage).toBe("not_started");
  });

  it.each([
    [
      "open",
      "not_started",
      ["table.sent_not_started", "cancel.started_charge", "cancel.started_no_charge"],
    ],
    ["open", "started", ["cancel.started_charge", "cancel.started_no_charge"]],
    ["settled", "started", ["cancel.started_charge", "cancel.started_no_charge"]],
  ] as const)(
    "native Sent Cancel reads %s/%s consent before offering a money choice",
    async (status, stage, choices) => {
      const read = consent(status, stage);
      const readCurrentOrders = vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [
          {
            billStatus: status,
            netAmount: "30.00",
            readyAt: null,
            firedAt: wine.firedAt,
            lineId: "line-1",
            workingOrderId: "wo-4",
            lineNo: 1,
            courseId: null,
            name: "Wine",
            quantity: "1.000",
            unitPrecision: 0,
            servedQuantity: "0.000",
            servedAt: null,
            released: true,
            kitchen: null,
            note: null,
            extras: [],
          },
        ],
      });
      const methods = apiFor(read, {
        readCurrentOrders,
        getPartyBills: vi.fn().mockResolvedValue([
          {
            ...bill,
            status,
            outstanding: status === "settled" ? "0.00" : "30.00",
            hasPayments: status === "settled",
            receiptAvailable: status === "settled",
          },
        ]),
      });
      const { el } = await mountApp(methods);
      const order = await openTable4(el);
      await resizeTestWindow(1280);
      order.style.width = "1280px";
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await order.updateComplete;
      await showView(order, "order", { ifShown: true });
      const sent = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await sent.updateComplete;
      await openSentDetails(sent, "line-1");
      await order.updateComplete;
      await userEvent.click(sentAction(order, "void")!);
      await flush(el);
      const widget = cancelDialog(el)!;
      await widget.updateComplete;
      expect(methods.getCancellation).toHaveBeenCalledExactlyOnceWith(
        "v1",
        "line-1",
        expect.any(Object),
      );
      expect(widget.consent).toEqual(read);
      expect(widget.shadowRoot!.querySelector("[data-started]")).toBeNull();
      expect(
        [...widget.shadowRoot!.querySelectorAll("[data-answer]")].map((row) =>
          row.getAttribute("data-answer"),
        ),
      ).toEqual(choices);
      expect(sent.shadowRoot!.querySelector("[data-sent-more][data-open]")).toBeNull();
      expect(methods.cancelItem).not.toHaveBeenCalled();
      expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
      expect(api.applyAdjustment).not.toHaveBeenCalled();
    },
  );

  it("keeps the shown editor observation in the explicit cancellation command", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({ expectedEdit: billEdit });
    expect(cancelDialog(el)).toBeNull();
  });

  it("does not read cancellation choices without authoritative bill metadata", async () => {
    const methods = apiFor(consent(), {
      listDrafts: vi.fn().mockResolvedValue({ drafts: [], billEdits: [] }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(methods.getCancellation).not.toHaveBeenCalled();
    expect(cancelDialog(el)).toBeNull();
    expect(banner(el)?.textContent).toBe(codeMessage("draft.out_of_date"));
  });

  it("keeps the cancellation observation through the reason preview and manager approval", async () => {
    const methods = apiFor(consent("open", "not_started"), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-4", {
      expectedRevision: 6,
      expectedEdit: billEdit,
      lineId: "line-1",
      action: "cancel",
      reasonId: "r-mistake",
      note: "Wrong dish",
      quantity: "1",
    });
    await pinPad(el, "1234");
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
      expectedEdit: billEdit,
      approver: { personId: "m-1", pin: "1234" },
    });
    expect(adjustmentSheet(el)).toBeNull();
  });

  it.each(["wo-4", "wo-check"])(
    "a refreshed %s cannot silently replace the cancellation observation",
    async (changedBill) => {
      let version = 0;
      const listDrafts = vi.fn(async (partyId: string) => {
        const snapshot = await drafts.listDrafts(partyId);
        return {
          ...snapshot,
          billEdits: snapshot.billEdits.map((edit) =>
            edit.billId === changedBill ? { ...edit, editorVersion: version } : edit,
          ),
        };
      });
      const methods = apiFor(consent(), { listDrafts });
      const { el } = await mountApp(methods);
      await openTable4(el);
      await openCancel(el);
      await clickChoice(el, '[data-answer="cancel.started_charge"]');
      await chooseChargedReason(el);
      const before = listDrafts.mock.calls.length;
      version = 1;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(before);
      await flush(el);
      await clickChoice(el, "[data-few-words-confirm]");
      if (changedBill === "wo-4") {
        expect(methods.cancelItem).not.toHaveBeenCalled();
        expect(cancelDialog(el)?.refusal).toBe(codeMessage("draft.out_of_date"));
      } else {
        expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({ expectedEdit: billEdit });
        expect(cancelDialog(el)).toBeNull();
      }
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("refreshes editing metadata after cancellation ownership refusal without acquiring it", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue({ code: "draft.taken_over" }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    drafts.listDrafts.mockClear();
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)?.refusal).toBe(codeMessage("draft.taken_over"));
    expect(drafts.listDrafts).toHaveBeenCalledWith("v1", expect.any(Object));
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("a pending kitchen read cannot open choices against a newer bill observation", async () => {
    let version = 0;
    let resolve!: (value: CancellationRead) => void;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      return {
        ...snapshot,
        billEdits: snapshot.billEdits.map((edit) =>
          edit.billId === "wo-4" ? { ...edit, editorVersion: version } : edit,
        ),
      };
    });
    const methods = apiFor(consent(), {
      listDrafts,
      getCancellation: vi.fn(
        () =>
          new Promise<CancellationRead>((answer) => {
            resolve = answer;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    const calls = listDrafts.mock.calls.length;
    version = 1;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(calls);
    await flush(el);
    resolve(consent());
    await flush(el);
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toBe(codeMessage("draft.out_of_date"));
  });

  it("a cancellation manager prompt cannot approve an older bill observation", async () => {
    let version = 0;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      return {
        ...snapshot,
        billEdits: snapshot.billEdits.map((edit) =>
          edit.billId === "wo-4" ? { ...edit, editorVersion: version } : edit,
        ),
      };
    });
    const methods = apiFor(consent("open", "not_started"), {
      listDrafts,
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(approval(el)).not.toBeNull();
    const calls = listDrafts.mock.calls.length;
    version = 1;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(calls);
    await flush(el);
    await pinPad(el, "1234");
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(cancelDialog(el)?.refusal).toBe(codeMessage("draft.out_of_date"));
  });

  it("a lost cancellation reply retries the original observation after an ownership refresh", async () => {
    let version = 0;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      return {
        ...snapshot,
        billEdits: snapshot.billEdits.map((edit) =>
          edit.billId === "wo-4" ? { ...edit, editorVersion: version } : edit,
        ),
      };
    });
    let reject!: (error: unknown) => void;
    const methods = apiFor(consent(), {
      listDrafts,
      cancelItem: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, refuse) => {
              reject = refuse;
            }),
        )
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    const calls = listDrafts.mock.calls.length;
    version = 1;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(calls);
    await flush(el);
    reject(new TypeError("Failed to fetch"));
    await expect.poll(() => methods.cancelItem.mock.calls.length, { timeout: 4000 }).toBe(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toEqual(methods.cancelItem.mock.calls[0]![2]);
    expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({ expectedEdit: billEdit });
    await expect.poll(() => cancelDialog(el)).toBeNull();
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("reads the kitchen facts before opening and sends the exact explicit keep-charge consent", async () => {
    const read = consent();
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    const order = await openTable4(el);
    await openCancel(el);
    expect(methods.getCancellation).toHaveBeenCalledWith("v1", "line-1", expect.any(Object));
    expect(cancelDialog(el)?.name).toBe("Wine");
    expect(cancelDialog(el)?.consent).toEqual(read);
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem).toHaveBeenCalledWith(
      "v1",
      "line-1",
      {
        quantity: "1",
        outcome: "keep_charge",
        reasonId: "r-mistake",
        note: "Wrong dish",
        expectedPartyRevision: 3,
        expectedBillRevision: 6,
        expectedEdit: billEdit,
        expectedContext: read.context,
        submissionId: expect.any(String),
      },
      expect.any(Object),
    );
    expect(cancelDialog(el)).toBeNull();
    expect(api.listAdjustmentReasons).toHaveBeenCalledOnce();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(api.getTabLines).toHaveBeenCalledTimes(2);
    expect(order.lines[0]!.unitPriceGross).toBe("30.00");
  });

  it("refreshes a raced kitchen context and requires a new explicit choice", async () => {
    const fresh = consent("settled");
    const methods = apiFor(consent(), {
      getCancellation: vi.fn().mockResolvedValueOnce(consent()).mockResolvedValue(fresh),
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "tab.cancel_context_changed" })
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)?.consent).toEqual(fresh);
    expect(methods.cancelItem).toHaveBeenCalledTimes(1);
    const widget = cancelDialog(el)!;
    expect(widget.shadowRoot!.querySelector("[data-few-words-confirm]")).toBeNull();
    expect(widget.shadowRoot!.querySelector("[data-reason]")).toBeNull();
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({ expectedContext: fresh.context });
  });

  it("drops a context read after leaving the bill and allows a later opening", async () => {
    let answer!: (value: CancellationRead) => void;
    const methods = apiFor(consent(), {
      getCancellation: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<CancellationRead>((resolve) => {
              answer = resolve;
            }),
        )
        .mockResolvedValue(consent()),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    answer(consent());
    await flush(el);
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await openCancel(el);
    expect(cancelDialog(el)?.name).toBe("Wine");
  });

  it("retains a refusal beside an enabled retry and makes no financial adjustment", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "permission.denied" })
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)?.refusal).toBe(codeMessage("permission.denied"));
    expect(
      cancelDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-few-words-confirm]",
      )!.disabled,
    ).toBe(false);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(cancelDialog(el)).toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  async function removeCharge(el: TillApp) {
    const widget = cancelDialog(el)!;
    for (const row of ['[data-started="yes"]', '[data-answer="cancel.started_no_charge"]'])
      if (widget.shadowRoot!.querySelector(row) !== null) await clickChoice(el, row);
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(adjustmentSheet(el)).toBeNull();
  }

  it("removes the charge through the existing reason and note preview but confirms against the kitchen facts", async () => {
    const read = consent("open", "not_started");
    const methods = apiFor(read);
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(cancelDialog(el)).toBeNull();
    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-4", {
      expectedRevision: 6,
      expectedEdit: billEdit,
      lineId: "line-1",
      action: "cancel",
      reasonId: "r-mistake",
      note: "Wrong dish",
      quantity: "1",
    });
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    expect(methods.cancelItem).toHaveBeenCalledWith(
      "v1",
      "line-1",
      {
        quantity: "1",
        outcome: "remove_charge",
        preparationStarted: true,
        expectedPartyRevision: 3,
        expectedBillRevision: 6,
        expectedEdit: billEdit,
        expectedContext: read.context,
        submissionId: expect.any(String),
        reasonId: "r-mistake",
        note: "Wrong dish",
      },
      expect.any(Object),
    );
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(adjustmentSheet(el)).toBeNull();
  });

  it("keeps the existing manager PIN retry when off-bill cancellation needs approval", async () => {
    const methods = apiFor(consent("open", "not_started"), {
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "pin.invalid" })
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(approval(el)?.authorizers).toEqual([{ personId: "m-1", displayName: "Marta" }]);
    await pinPad(el, "1234");
    expect(approval(el)?.error).toEqual({ code: "pin.invalid", personId: "m-1" });
    expect(cancelDialog(el)).not.toBeNull();
    const retry = approval(el)!;
    for (const digit of "5678") {
      await userEvent.click(
        page.elementLocator(
          retry
            .shadowRoot!.querySelector("till-numeric-pad")!
            .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!,
        ),
      );
      await retry.updateComplete;
    }
    await press(el, retry.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({
      approver: { personId: "m-1", pin: "5678" },
    });
    expect(approval(el)).toBeNull();
    expect(adjustmentSheet(el)).toBeNull();
    expect(lock(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("returns a raced pre-start remove confirmation to the refreshed explicit money choices", async () => {
    const fresh = consent();
    const methods = apiFor(consent("open", "not_started"), {
      getCancellation: vi
        .fn()
        .mockResolvedValueOnce(consent("open", "not_started"))
        .mockResolvedValue(fresh),
      cancelItem: vi.fn().mockRejectedValue({ code: "tab.cancel_context_changed" }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(adjustmentSheet(el)).toBeNull();
    expect(cancelDialog(el)?.consent).toEqual(fresh);
    expect(cancelDialog(el)!.shadowRoot!.querySelector("[data-few-words-confirm]")).toBeNull();
    expect(cancelDialog(el)!.shadowRoot!.querySelector("[data-answer]")).not.toBeNull();
    expect(methods.cancelItem).toHaveBeenCalledTimes(1);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("reads a paid bill's dish from Current orders when the bill's lines cannot be read", async () => {
    const methods = apiFor(consent("settled"), {
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          { ...bill, status: "settled", outstanding: "0.00", hasPayments: true },
        ]),
      getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [
          {
            lineId: "line-1",
            workingOrderId: "wo-4",
            lineNo: 1,
            name: "Recorded wine",
            billStatus: "settled",
            netAmount: "30.00",
            readyAt: null,
            firedAt: wine.firedAt,
            quantity: "1.000",
            unitPrecision: 0,
            courseId: null,
            servedQuantity: "0.000",
            servedAt: null,
            released: true,
            kitchen: null,
            note: null,
            extras: [],
          },
        ],
      }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(cancelDialog(el)?.name).toBe("Recorded wine");
    expect(cancelDialog(el)?.consent?.context.billStatus).toBe("settled");
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
      outcome: "keep_charge",
      expectedContext: { billStatus: "settled" },
    });
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("a successful keep closes before a failed refresh and never offers another confirmation", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    vi.mocked(api.getPartyBills).mockRejectedValue({ code: "server.internal" });
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)).toBeNull();
    expect(banner(el)?.textContent).toContain(t("table.reread_failed"));
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });

  it("never revives the old confirmation after disconnect and reconnect", async () => {
    const methods = apiFor();
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    const parent = el.parentElement!;
    el.remove();
    history.replaceState(null, "", "/app/tabs/floor");
    parent.append(el);
    await flush(el);
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
  });

  it("does not open an adjustment behind the active cancellation chooser", async () => {
    const { el } = await mountApp(apiFor());
    await openTable4(el);
    await openCancel(el);
    emit(tableOrder(el), "adjust", {
      kind: "discount",
      target: {
        lineId: "line-1",
        name: "Wine",
        quantity: "1",
        total: "30.00",
        unitTotal: null,
      },
    });
    await flush(el);
    expect(sheet(el)).toBeNull();
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    expect(cancelDialog(el)?.name).toBe("Wine");
  });

  it("keeps duplicate clicks inert while the service request waits", async () => {
    let answer!: (value: { revision: number }) => void;
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockImplementation(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    const widget = cancelDialog(el)!;
    expect(widget.busy).toBe(true);
    widget.shadowRoot!.querySelector<HTMLElement>("[data-few-words-confirm]")!.click();
    emit(widget, "cancel-item-choice", {
      lineId: "line-1",
      quantity: "1",
      outcome: "keep_charge",
      consent: consent(),
    });
    await flush(el);
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    answer({ revision: 4 });
    await flush(el);
    expect(cancelDialog(el)).toBeNull();
  });

  it("resends a lost answer with exactly the same kitchen consent and submission identity", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    await expect.poll(() => cancelDialog(el), { timeout: 4000 }).toBeNull();
    expect(methods.cancelItem).toHaveBeenCalledTimes(2);
    expect(methods.cancelItem.mock.calls[1]![2]).toEqual(methods.cancelItem.mock.calls[0]![2]);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("closes an unanswered service cancellation and asks the operator to check the reread bill", async () => {
    const methods = apiFor(consent(), {
      cancelItem: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    await expect
      .poll(() => banner(el)?.textContent, { timeout: 4000 })
      .toBe(t("adjust.unconfirmed"));
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).toHaveBeenCalledTimes(3);
    const commands = methods.cancelItem.mock.calls.map((call) => call[2]);
    expect(commands[1]).toEqual(commands[0]);
    expect(commands[2]).toEqual(commands[0]);
    expect(api.getTabLines).toHaveBeenCalledTimes(2);
  });

  it("a context-refresh failure closes the stale choices and reports the changed dish", async () => {
    const methods = apiFor(consent(), {
      getCancellation: vi
        .fn()
        .mockResolvedValueOnce(consent())
        .mockRejectedValue({ code: "server.internal" }),
      cancelItem: vi.fn().mockRejectedValue({ code: "tab.cancel_context_changed" }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    expect(cancelDialog(el)).toBeNull();
    expect(banner(el)?.textContent).toBe("The dish changed before it could be cancelled.");
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });

  it("never applies a pending read to a replacement API, and can read again", async () => {
    let answer!: (value: CancellationRead) => void;
    const oldRead = vi.fn().mockImplementation(
      () =>
        new Promise<CancellationRead>((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp(apiFor(consent(), { getCancellation: oldRead }));
    await openTable4(el);
    await openCancel(el);
    const replacement = stubApi(apiFor());
    el.api = replacement;
    await flush(el);
    answer(consent());
    await flush(el);
    expect(cancelDialog(el)).toBeNull();
    await openCancel(el);
    expect(cancelDialog(el)?.name).toBe("Wine");
  });

  it("drops a successful old request after leaving and reopening the same bill", async () => {
    let answer!: (value: { revision: number }) => void;
    const methods = apiFor(consent(), {
      cancelItem: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<{ revision: number }>((resolve) => {
              answer = resolve;
            }),
        )
        .mockResolvedValue({ revision: 5 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_charge"]');
    await chooseChargedReason(el);
    await clickChoice(el, "[data-few-words-confirm]");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await openCancel(el);
    const later = cancelDialog(el);
    expect(later).not.toBeNull();
    answer({ revision: 4 });
    await flush(el);
    expect(cancelDialog(el)).toBe(later);
    expect(cancelDialog(el)?.busy).toBe(false);
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });

  it("does not admit a second opening while its context read waits", async () => {
    let answer!: (value: CancellationRead) => void;
    const methods = apiFor(consent(), {
      getCancellation: vi.fn().mockImplementation(
        () =>
          new Promise<CancellationRead>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await openCancel(el);
    expect(methods.getCancellation).toHaveBeenCalledOnce();
    expect(cancelDialog(el)).toBeNull();
    answer(consent());
    await flush(el);
    expect(cancelDialog(el)?.name).toBe("Wine");
  });

  it("reports a refused context read and lets the next press read again", async () => {
    const methods = apiFor(consent(), {
      getCancellation: vi
        .fn()
        .mockRejectedValueOnce({ code: "permission.denied" })
        .mockResolvedValue(consent()),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(cancelDialog(el)).toBeNull();
    expect(banner(el)?.textContent).toBe(codeMessage("permission.denied"));
    await openCancel(el);
    expect(cancelDialog(el)?.name).toBe("Wine");
    expect(banner(el)).toBeNull();
  });

  it("never confirms a dish whose context now belongs to another bill", async () => {
    const methods = apiFor({ ...consent(), billId: "other-bill" });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
  });

  it("preserves the chosen partial quantity through the reason preview and service command", async () => {
    const read = consent("open", "not_started");
    read.context.components[0]!.quantity = "3.000";
    read.context.components[0]!.kitchenQuantity = "3.000";
    const methods = apiFor(read, {
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...wine, quantity: "3.000" }],
        revision: 6,
      }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await cancelDialog(el)!.updateComplete;
    const stepper = cancelDialog(el)!
      .shadowRoot!.querySelector("wt-count-row")!
      .shadowRoot!.querySelector("wt-stepper")!;
    await stepper.updateComplete;
    await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>('[data-step="1"]')!);
    await flush(el);
    await removeCharge(el);
    expect(tableOrder(el).lines).toMatchObject([{ quantity: "3.000", unitPriceGross: "30.00" }]);
    expect(api.previewAdjustment).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({ quantity: "2" }),
    );
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
      quantity: "2",
      outcome: "remove_charge",
    });
    expect(adjustmentSheet(el)).toBeNull();
  });

  it("lets a failed reasons read retry without retaining a busy chooser", async () => {
    const methods = apiFor(consent("open", "not_started"), {
      listAdjustmentReasons: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue([mistake]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await clickChoice(el, '[data-answer="cancel.started_no_charge"]');
    const root = cancelDialog(el)!.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(root.querySelector("[data-first-read-failed]")!.textContent).toContain(
      t("adjust.reasons_error"),
    );
    expect(cancelDialog(el)?.refusal).toBe("");
    expect(cancelDialog(el)?.busy).toBe(false);
    expect(methods.cancelItem).not.toHaveBeenCalled();
    await clickChoice(el, "[data-first-read-retry]");
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    await removeCharge(el);
    expect(methods.cancelItem).toHaveBeenCalledOnce();
    expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
      reasonId: "r-mistake",
      note: "Wrong dish",
    });
  });

  it("keeps a reason refusal under its field and returns to the editable form", async () => {
    const methods = apiFor(consent("open", "not_started"), {
      cancelItem: vi
        .fn()
        .mockRejectedValueOnce({ code: "adjustment.note_required" })
        .mockResolvedValue({ revision: 4 }),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    expect(cancelDialog(el)?.refusal).toBe(codeMessage("adjustment.note_required"));
    expect(cancelDialog(el)?.refusalField).toBe("note");
    const note =
      cancelDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="note"]',
      )!;
    expect(note.getAttribute("name")).toBe("note");
    expect(note.error).toBe(codeMessage("adjustment.note_required"));
    expect(sheetRefusal(cancelDialog(el)!.shadowRoot!.querySelector("wt-step-sheet")!)).toBe("");
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("closes off-bill consent when the API is replaced before confirmation", async () => {
    let resolve!: (value: AdjustmentPreview) => void;
    const methods = apiFor(consent("open", "not_started"), {
      previewAdjustment: vi.fn().mockImplementation(
        () =>
          new Promise<AdjustmentPreview>((answer) => {
            resolve = answer;
          }),
      ),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    await removeCharge(el);
    const replacement = stubApi(apiFor());
    el.api = replacement;
    await flush(el);
    resolve(preview());
    await flush(el);
    expect(adjustmentSheet(el)).toBeNull();
    expect(cancelDialog(el)).toBeNull();
    expect(methods.cancelItem).not.toHaveBeenCalled();
    expect(replacement.cancelItem).not.toHaveBeenCalled();
  });

  it("retries the manager list without repeating the refused cancellation", async () => {
    const read = consent("settled");
    const methods = apiFor(read, {
      cancelItem: vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted", permission: "sale.rectify" }),
      listApprovers: vi
        .fn()
        .mockRejectedValueOnce(new TypeError())
        .mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const { el } = await mountApp(methods);
    await openTable4(el);
    await openCancel(el);
    emit(cancelDialog(el)!, "cancel-item-choice", offBillChoice(read));
    await flush(el);
    expect(cancelDialog(el)!.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    await clickChoice(el, "[data-first-read-retry]");
    expect(approval(el)?.authorizers[0]?.displayName).toBe("Marta");
    expect(methods.cancelItem).toHaveBeenCalledOnce();
  });

  it.each(["payment.take", "sale.rectify"])(
    "asks for %s to reopen a paid bill without requesting a refund",
    async (permission) => {
      const read = consent("settled");
      const cancelItem = vi
        .fn()
        .mockRejectedValueOnce({ code: "authorization.not_permitted", permission })
        .mockResolvedValue({ revision: 4 });
      const { el } = await mountApp(
        apiFor(read, {
          cancelItem,
          getTransactionReceipt: vi.fn(),
          listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
        }),
      );
      await openTable4(el);
      await openCancel(el);
      emit(cancelDialog(el)!, "cancel-item-choice", offBillChoice(read));
      await flush(el);
      expect(api.previewAdjustment).not.toHaveBeenCalled();
      expect(api.listApprovers).toHaveBeenCalledWith(permission, expect.anything());
      expect(cancelItem.mock.calls[0]![2]).not.toHaveProperty("approver");
      await pinPad(el, "7777");
      await expect.poll(() => cancelDialog(el)).toBeNull();
      expect(cancelItem).toHaveBeenCalledTimes(2);
      expect(cancelItem.mock.calls[1]![2]).toMatchObject({
        expectedContext: read.context,
        outcome: "remove_charge",
        reasonId: "r-mistake",
        note: "Wrong dish",
        approver: { personId: "m-1", pin: "7777" },
      });
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    },
  );

  describe("paid cancellation and receipt lookup", () => {
    const paidReceipt: TillSaleResult = {
      receiptTrim: {},
      venueAddress: [],
      receiptSettings: { printAddress: false },
      issuer: { venueName: "Filed venue", nif: "B12345678" },
      orderLabel: "Table 4",
      orderNumber: 42,
      invoiceType: "F2",
      invoiceNumber: "F/42",
      issuedAt: "2026-10-17T11:00:00.000Z",
      total: "30.00",
      vatBreakdown: [{ rate: "10", base: "27.27", tax: "2.73" }],
      lines: [{ descriptions: { en: "Filed wine" }, quantity: "1", gross: "30.00" }],
      tender: { method: "cash", change: "0.00" },
      qr: "",
    };
    const ticket = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
    const paidMethods = (more: Record<string, unknown> = {}) =>
      apiFor(
        { ...consent("settled"), saleId: "own-sale" },
        {
          getTransactionReceipt: vi.fn().mockResolvedValue(paidReceipt),
          getRefundableTenders: vi
            .fn()
            .mockRejectedValue(new Error("No payout lookup during cancellation")),
          refundTransaction: vi.fn(),
          ...more,
        },
      );
    async function removeStarted(el: TillApp) {
      await openCancel(el);
      await clickChoice(el, '[data-answer="cancel.started_no_charge"]');
      await chooseChargedReason(el);
      await clickChoice(el, "[data-few-words-confirm]");
    }
    it("removes a started paid dish with its reason without reading payment methods", async () => {
      const methods = paidMethods();
      const { el } = await mountApp(methods);
      await openTable4(el);
      await removeStarted(el);
      await expect.poll(() => cancelDialog(el)).toBeNull();
      expect(methods.cancelItem).toHaveBeenCalledOnce();
      expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({
        outcome: "remove_charge",
        reasonId: "r-mistake",
        note: "Wrong dish",
        expectedContext: consent("settled").context,
      });
      expect(methods.cancelItem.mock.calls[0]![2]).not.toHaveProperty("refundHandoff");
      expect(api.getRefundableTenders).not.toHaveBeenCalled();
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
      expect(api.refundTransaction).not.toHaveBeenCalled();
    });

    it("rereads raced paid kitchen consent and requires another choice before removing the charge", async () => {
      const fresh = { ...consent("settled", "not_started"), saleId: "own-sale" };
      const methods = paidMethods({
        getCancellation: vi
          .fn()
          .mockResolvedValueOnce({ ...consent("settled"), saleId: "own-sale" })
          .mockResolvedValue(fresh),
        cancelItem: vi
          .fn()
          .mockRejectedValueOnce({ code: "tab.cancel_context_changed" })
          .mockResolvedValue({ revision: 4 }),
      });
      const { el } = await mountApp(methods);
      await openTable4(el);
      await removeStarted(el);
      expect(cancelDialog(el)?.consent).toEqual(fresh);
      expect(cancelDialog(el)!.shadowRoot!.querySelectorAll("[data-answer]")).toHaveLength(3);
      expect(methods.cancelItem).toHaveBeenCalledOnce();
      await clickChoice(el, '[data-answer="table.sent_not_started"]');
      await clickChoice(el, "[data-no-reason]");
      await expect.poll(() => cancelDialog(el)).toBeNull();
      expect(methods.cancelItem.mock.calls[1]![2]).toMatchObject({
        expectedContext: fresh.context,
        outcome: "remove_charge",
        preparationStarted: false,
      });
      expect(methods.cancelItem.mock.calls[1]![2]).not.toHaveProperty("refundHandoff");
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
      expect(api.refundTransaction).not.toHaveBeenCalled();
    });

    it("replays the same uncertain kitchen command without refunding", async () => {
      const methods = paidMethods({
        cancelItem: vi
          .fn()
          .mockRejectedValueOnce(new TypeError("Failed to fetch"))
          .mockResolvedValue({ revision: 4 }),
      });
      const { el } = await mountApp(methods);
      await openTable4(el);
      await removeStarted(el);
      await expect.poll(() => cancelDialog(el), { timeout: 4000 }).toBeNull();
      expect(methods.cancelItem).toHaveBeenCalledTimes(2);
      expect(methods.cancelItem.mock.calls[1]![2]).toEqual(methods.cancelItem.mock.calls[0]![2]);
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
      expect(api.refundTransaction).not.toHaveBeenCalled();
    });

    it("opens a money back under way chosen in Find bill on its receipt, even with nothing left to refund", async () => {
      const underWay = { ...UNDER_WAY, saleId: "own-sale" };
      const readGiveBack = vi.fn().mockResolvedValue({ ...VIEW, underWay });
      const methods = paidMethods({
        getRefundableTenders: vi.fn().mockResolvedValue([]),
        readGiveBack,
      });
      const { el } = await mountApp(methods);
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el), "find-bill");
      const findBill = () => el.shadowRoot!.querySelector("till-find-bill-screen");
      await expect.poll(findBill).not.toBeNull();
      emit(findBill()!, "find-refund-open", { saleId: "own-sale" });
      await flush(el);
      const giving = () => el.shadowRoot!.querySelector("till-give-back-dialog");
      await expect.poll(() => giving()).not.toBeNull();
      expect(api.getTransactionReceipt).toHaveBeenCalledWith("own-sale", expect.anything());
      expect(ticket(el)).not.toBeNull();
      expect(giving()!.saleId).toBe("own-sale");
      expect(readGiveBack).toHaveBeenCalledWith("own-sale", {});
      await expect
        .poll(() => giving()!.shadowRoot!.querySelector("till-give-back-under-way")?.correction.id)
        .toBe("correction-1");
    });

    it.each([
      ["F2", false],
      ["F1", true],
    ] as const)(
      "tells Give money back whether the receipt is a full invoice (%s)",
      async (invoiceType, full) => {
        const methods = paidMethods({
          getRefundableTenders: vi.fn().mockResolvedValue([]),
          getTransactionReceipt: vi.fn().mockResolvedValue({ ...paidReceipt, invoiceType }),
          readGiveBack: vi
            .fn()
            .mockResolvedValue({ ...VIEW, underWay: { ...UNDER_WAY, saleId: "own-sale" } }),
        });
        const { el } = await mountApp(methods);
        await flush(el);
        emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
        await flush(el);
        emit(shell(el), "find-bill");
        const findBill = () => el.shadowRoot!.querySelector("till-find-bill-screen");
        await expect.poll(findBill).not.toBeNull();
        emit(findBill()!, "find-refund-open", { saleId: "own-sale" });
        await flush(el);
        const giving = () => el.shadowRoot!.querySelector("till-give-back-dialog");
        await expect.poll(() => giving()).not.toBeNull();
        expect(giving()!.fullInvoice).toBe(full);
      },
    );

    it("keeps the payment choice available without inventing a sale for an unfiled paid bill", async () => {
      const methods = apiFor(consent("settled"));
      const { el } = await mountApp(methods);
      await openTable4(el);
      await openCancel(el);
      expect(
        cancelDialog(el)!.shadowRoot!.querySelector('[data-answer="cancel_item.refund"]'),
      ).toBeNull();
      await clickChoice(el, '[data-answer="cancel.started_charge"]');
      await chooseChargedReason(el);
      await clickChoice(el, "[data-few-words-confirm]");
      expect(methods.cancelItem).toHaveBeenCalledOnce();
      expect(methods.cancelItem.mock.calls[0]![2]).toMatchObject({ outcome: "keep_charge" });
    });
  });
});

describe("table adjustments retain bill editing authority", () => {
  const expectedEdit = {
    billId: "wo-4",
    editorVersion: 0,
    draftId: null,
    draftRevision: null,
  };

  it("sends the shown bill observation with both the comp preview and apply", async () => {
    const { el } = await mountApp();
    const order = await openTable4(el);
    await previewComp(el, order);
    expect(api.previewAdjustment).toHaveBeenCalledWith("wo-4", { ...ask, expectedEdit });
    await press(el, confirmSheet(el));
    expect(api.applyAdjustment).toHaveBeenCalledWith(
      "wo-4",
      { ...ask, expectedEdit, submissionId: expect.any(String) },
      expect.any(Object),
    );
    expect(sheet(el)).toBeNull();
  });

  it("refuses to open an adjustment without authoritative bill metadata", async () => {
    const { el } = await mountApp({
      listDrafts: vi.fn().mockResolvedValue({ drafts: [], billEdits: [] }),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    expect(sheet(el)).toBeNull();
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    expect(api.previewAdjustment).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toBe(codeMessage("draft.out_of_date"));
  });

  it("does not open old reasons after the API changes", async () => {
    let resolve!: (value: AdjustmentReason[]) => void;
    const promise = new Promise<AdjustmentReason[]>((answer) => {
      resolve = answer;
    });
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(() => promise) });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    el.api = stubApi();
    await flush(el);
    resolve([complaint]);
    await flush(el);
    expect(sheet(el)).toBeNull();
    expect(el.api.previewAdjustment).not.toHaveBeenCalled();
  });

  it("does not submit an old confirmation through a replacement API", async () => {
    const { el } = await mountApp();
    const order = await openTable4(el);
    await previewComp(el, order);
    const original = api;
    const replacement = stubApi();
    el.api = replacement;
    await flush(el);
    if (sheet(el) !== null) await press(el, confirmSheet(el));
    expect(original.applyAdjustment).not.toHaveBeenCalled();
    expect(replacement.applyAdjustment).not.toHaveBeenCalled();
  });
});

describe("table adjustment editing recovery", () => {
  it("refreshes bill authority after a refused preview without saving or taking over", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockRejectedValue({ code: "draft.taken_over" }),
    });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    drafts.listDrafts.mockClear();
    await chooseReason(el, "Complaint");
    expect(api.previewAdjustment).toHaveBeenCalledOnce();
    expect(sheetMessage(el)).toBe(codeMessage("draft.taken_over"));
    expect(drafts.listDrafts).toHaveBeenCalledWith("v1", expect.any(Object));
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("retains the shown observation through manager approval", async () => {
    const { el } = await mountApp({
      previewAdjustment: vi.fn().mockResolvedValue(preview({ needsApproval: byServed })),
      listApprovers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    await pinPad(el, "1234");
    expect(api.applyAdjustment).toHaveBeenCalledWith(
      "wo-4",
      {
        ...ask,
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        submissionId: expect.any(String),
        approver: { personId: "m-1", pin: "1234" },
      },
      expect.any(Object),
    );
    expect(lock(el)).toBeNull();
  });

  it("ignores an apply answer after the API is replaced", async () => {
    let resolve!: (value: {
      adjustmentIds: string[];
      revision: number;
      party: { id: string; revision: number };
    }) => void;
    const promise = new Promise<{
      adjustmentIds: string[];
      revision: number;
      party: { id: string; revision: number };
    }>((answer) => {
      resolve = answer;
    });
    const { el } = await mountApp({ applyAdjustment: vi.fn(() => promise) });
    const order = await openTable4(el);
    await previewComp(el, order);
    await press(el, confirmSheet(el));
    const replacement = stubApi();
    el.api = replacement;
    await flush(el);
    const before = tableOrder(el)!.party!.revision;
    resolve({ adjustmentIds: ["old-adjustment"], revision: 99, party: { id: "v1", revision: 99 } });
    await flush(el);
    expect(tableOrder(el)!.party!.revision).toBe(before);
    expect(replacement.getTabLines).not.toHaveBeenCalled();
    expect(replacement.applyAdjustment).not.toHaveBeenCalled();
  });
});

describe("table adjustment confirmation observations", () => {
  it.each(["wo-4", "wo-check"])(
    "refreshing %s does not replace the previewed bill observation",
    async (changedBill) => {
      let version = 0;
      const listDrafts = vi.fn(async (partyId: string) => {
        const snapshot = await drafts.listDrafts(partyId);
        return {
          ...snapshot,
          billEdits: snapshot.billEdits.map((edit) =>
            edit.billId === changedBill ? { ...edit, editorVersion: version } : edit,
          ),
        };
      });
      const { el } = await mountApp({ listDrafts });
      const order = await openTable4(el);
      await previewComp(el, order);
      const calls = listDrafts.mock.calls.length;
      version = 1;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(calls);
      await flush(el);
      await press(el, confirmSheet(el));
      if (changedBill === "wo-4") {
        expect(api.applyAdjustment).not.toHaveBeenCalled();
        expect(sheetMessage(el)).toBe(codeMessage("draft.out_of_date"));
        expect(drafts.saveDraft).not.toHaveBeenCalled();
      } else {
        expect(api.applyAdjustment).toHaveBeenCalledWith(
          "wo-4",
          { ...ask, submissionId: expect.any(String) },
          expect.any(Object),
        );
        expect(sheet(el)).toBeNull();
      }
    },
  );
});

describe("table adjustment reason-read identity", () => {
  it("drops a failed reasons read after the API is replaced", async () => {
    let reject!: (error: unknown) => void;
    const promise = new Promise<AdjustmentReason[]>((_resolve, refuse) => {
      reject = refuse;
    });
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(() => promise) });
    const order = await openTable4(el);
    await requestComp(el, order, 1);
    const replacement = stubApi();
    el.api = replacement;
    await flush(el);
    expect(banner(el)).toBeNull();
    reject(new TypeError("Old server offline"));
    await flush(el);
    expect(banner(el)).toBeNull();
    expect(sheet(el)).toBeNull();
    expect(replacement.listAdjustmentReasons).not.toHaveBeenCalled();
  });
});

it.each([
  ["en", "light", 390],
  ["en", "light", 1280],
  ["en", "dark", 390],
  ["en", "dark", 1280],
  ["es", "light", 390],
  ["es", "light", 1280],
  ["es", "dark", 390],
  ["es", "dark", 1280],
] as const)(
  "Discount previews and applies one whole extra through the existing financial seam (%s, %s, %i)",
  async (locale, theme, width) => {
    await page.viewport(width, 1100);
    setLocale(locale);
    const extra: TabLine = {
      ...wine,
      id: "extra",
      lineNo: 2,
      parentLineNo: 1,
      name: "Cheese",
      quantity: "3.000",
      unitPriceGross: "2.00",
      state: null,
    };
    const { el, host } = await mountApp({
      listStations: vi.fn().mockResolvedValue([]),
      // A new answer for each ask, as the box gives: the sheet tells answers apart by identity.
      previewAdjustment: vi.fn().mockImplementation(async () => preview()),
      getPartyBills: vi.fn().mockResolvedValue([{ ...bill, total: "36.00", outstanding: "36.00" }]),
      getTablesState: vi
        .fn()
        .mockResolvedValue([
          { ...table4, tabTotal: "36.00", party: { ...party, outstanding: "36.00" } },
        ]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...wine, quantity: "3.000", unitPriceGross: "10.00" }, extra],
        revision: 6,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          groups: [],
          reminder: null,
          ungrouped: [
            row("line-1", "Wine", "3.000", {
              netAmount: "30.00",
              extras: [
                {
                  lineId: "extra",
                  name: "Cheese",
                  quantity: "3.000",
                  unitPriceGross: "2.00",
                  priceQuantity: "1.000",
                  netAmount: "6.00",
                },
              ],
            }),
          ],
        }),
      ),
    });
    host.dataset.theme = theme;
    host.style.width = "100%";
    const order = await openTable4(el, locale === "es" ? "es-ES" : "en-GB");
    expect(currentLocale().startsWith(locale)).toBe(true);
    await openTableMenu(order);
    const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
    expect(order.shadowRoot!.querySelector("[data-comp-line], [data-discount-line]")).toBeNull();
    expect(window.innerWidth).toBe(width);
    await page.screenshot({
      element: menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!,
      path: `__screenshots__/a773-comp-table-menu-${locale}-${theme}-${width}.png`,
    });
    await closeTableMenu(order);
    if (width < 1280) await showView(order, "order");
    const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await panel.updateComplete;
    const title = document.createRange();
    title.selectNodeContents(panel.shadowRoot!.querySelector("[data-section-title]")!);
    const boxes = [...title.getClientRects()].filter((box) => box.width > 0);
    const firstTop = Math.min(...boxes.map((box) => box.top));
    const firstBottom = Math.max(
      ...boxes.filter((box) => box.top - firstTop < 2).map((box) => box.bottom),
    );
    const end = panel
      .shadowRoot!.querySelector("wt-course-heading")!
      .shadowRoot!.querySelector(".end")!
      .getBoundingClientRect();
    expect(end.top, "the sent heading's actions stay on its title's first line").toBeLessThan(
      firstBottom,
    );
    expect(end.bottom, "the sent heading's actions stay on its title's first line").toBeGreaterThan(
      firstTop,
    );
    expect(
      Math.max(...boxes.map((box) => box.right)),
      "the sent heading's title stays left of its actions",
    ).toBeLessThanOrEqual(end.left + 0.5);
    await openSentDetails(panel, "line-1");
    await order.updateComplete;
    await userEvent.click(sentAction(order, "comp")!);
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheet(el)!.updateComplete;
    await userEvent.click(inSheet(el, '[data-reason="r-complaint"]')!);
    await flush(el);
    await userEvent.click(inSheet(el, '[data-discount-target="extra"]')!);
    await flush(el);
    expect(sheet(el)!.target!.total).toBe("36.00");
    expect(sheet(el)!.target!.extras).toEqual([
      {
        lineId: "extra",
        name: locale === "es" ? "Cheese (con Wine)" : "Cheese (with Wine)",
        ownName: "Cheese",
        quantity: "3",
        total: "6.00",
        unitTotal: null,
        started: false,
        extra: true,
        kitchenTold: true,
      },
    ]);
    expect(inSheet(el, '[data-discount-target="extra"]')).toHaveProperty("selected", true);
    expect(inSheet(el, "[data-discount-words]")!.textContent).toBe(
      locale === "es" ? "Dejar Cheese gratis" : "Make Cheese free",
    );
    await expectNoA11yViolations(host);
    await page.screenshot({
      path: `__screenshots__/a773-comp-native-${locale}-${theme}-${width}.png`,
    });
    expect(api.previewAdjustment).toHaveBeenLastCalledWith(
      "wo-4",
      expect.objectContaining({
        lineId: "extra",
        action: "comp",
        reasonId: "r-complaint",
        expectedRevision: 6,
      }),
    );
    expect(vi.mocked(api.previewAdjustment).mock.calls.at(-1)![1]).not.toHaveProperty("quantity");
    await expect.poll(() => sheet(el)!.busy).toBe(false);
    pastEarlyPress();
    await userEvent.click(inSheet(el, "[data-discount-confirm]")!);
    await flush(el);
    expect(api.applyAdjustment).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({
        lineId: "extra",
        action: "comp",
        reasonId: "r-complaint",
        expectedRevision: 6,
      }),
      expect.any(Object),
    );
    expect(sheet(el)).toBeNull();
  },
);

it("a Discount amount refusal returns to its amount field and permits correction", async () => {
  const { el } = await mountApp({
    listAdjustmentReasons: vi
      .fn()
      .mockResolvedValue([{ ...complaint, actions: ["discount_amount"] }]),
    applyAdjustment: vi.fn().mockRejectedValue({ code: "adjustment.exceeds_amount" }),
  });
  const order = await openTable4(el);
  emit(order, "adjust", {
    kind: "comp",
    target: { lineId: "line-1", name: "Wine", quantity: "1", total: "30.00", unitTotal: null },
  });
  await flush(el);
  await chooseReason(el, "Complaint");
  await typeSheet(el, "amount", "5");
  await press(el, confirmSheet(el));
  await expect.poll(() => sheet(el)!.busy).toBe(false);
  await press(el, confirmSheet(el));
  expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    expect.objectContaining({ lineId: "line-1", action: "discount_amount", amount: "5" }),
    expect.any(Object),
  );
  await expect.poll(() => sheetMessage(el)).toBe(codeMessage("adjustment.exceeds_amount"));
  const corrected = inSheet(el, 'wt-price-input[name="amount"]') as HTMLElement & {
    value: string;
  };
  expect(corrected).not.toBeNull();
  expect(corrected.value).toBe("5");
  expect(inSheet(el, "[data-how-much]"), "an amount-only reason draws no kinds row").toBeNull();
  expect((confirmSheet(el) as HTMLElement & { disabled: boolean }).disabled).toBe(false);
});

it("a Discount preview cannot become a write after its bill is paid", async () => {
  const { el } = await mountApp();
  const order = await openTable4(el);
  emit(order, "adjust", {
    kind: "comp",
    target: { lineId: "line-1", name: "Wine", quantity: "1", total: "30.00", unitTotal: null },
  });
  await flush(el);
  await chooseReason(el, "Complaint");
  expect(api.previewAdjustment).toHaveBeenCalledOnce();
  await expect.poll(() => sheet(el)!.busy).toBe(false);
  const confirm = confirmSheet(el);
  expect(confirmText(el)).toBe("Make 1 Wine free ·\u00a0−\u2060€30.00");
  const store = order.draftStore;
  expect(store).toBeInstanceOf(DraftStore);
  if (!(store instanceof DraftStore)) throw new Error("Expected bill draft");
  store.billStatus = "settled";
  await press(el, confirm);
  expect(api.applyAdjustment).not.toHaveBeenCalled();
  expect(sheet(el)).toBeNull();
  expect(banner(el)!.textContent).toContain(codeMessage("bill.paid"));
});

it.each(["en-GB", "es-ES"])(
  "keeps a fingerprint-refused comp and permits an explicit retry in %s",
  async (locale) => {
    const applyAdjustment = vi
      .fn()
      .mockRejectedValue({ code: "fiscal.fingerprint_mismatch", status: 409 });
    const { el } = await mountApp({ applyAdjustment });
    const order = await openTable4(el);
    setLocale(locale);
    try {
      await previewComp(el, order);
      await press(el, confirmSheet(el));
      await expect.poll(() => sheetMessage(el)).toBe(codeMessage("fiscal.fingerprint_mismatch"));
      expect(sheet(el)!.busy).toBe(false);
      expect(applyAdjustment).toHaveBeenCalledOnce();
      await press(el, confirmSheet(el));
      expect(applyAdjustment).toHaveBeenCalledTimes(2);
      expect(applyAdjustment.mock.calls[1]![1]).toEqual({
        ...applyAdjustment.mock.calls[0]![1],
        submissionId: expect.any(String),
      });
      expect(tableOrder(el).orderId).toBe(order.orderId);
      expect(tableOrder(el).lines).toEqual(order.lines);
    } finally {
      setLocale("en-GB");
    }
  },
);

describe("A803 portion grouping: Discount on a grouped row", () => {
  const row = {
    lineId: "line-1",
    lineIds: ["line-1", "line-2", "line-3"],
    name: "Wine",
    quantity: "3",
    total: "90.00",
    unitTotal: "30.00",
  };
  async function compRow(count?: number) {
    const { el } = await mountApp();
    const order = await openTable4(el);
    emit(order, "adjust", { kind: "comp", target: row });
    await flush(el);
    if (count !== undefined) await sheetCount(el, count);
    await chooseReason(el, "Complaint");
    await expect.poll(() => sheet(el)!.busy).toBe(false);
    await press(el, confirmSheet(el));
    return vi.mocked(api.applyAdjustment).mock.calls.map(([, command]) => command);
  }

  it("Discount on a grouped row of three sends the three line ids and no quantity", async () => {
    const sent = await compRow(3);
    expect(sent).toEqual([expect.objectContaining({ lineId: "line-1", lineIds: row.lineIds })]);
    expect(sent[0]).not.toHaveProperty("quantity");
  });

  it("Discount of 2 of the row sends the three ids and quantity 2", async () => {
    expect(await compRow(2)).toEqual([
      expect.objectContaining({ lineId: "line-1", lineIds: row.lineIds, quantity: "2" }),
    ]);
  });
});

describe("a sent dish's Discount… opens the Discount sheet", () => {
  const onTheHouse: AdjustmentReason = {
    ...complaint,
    id: "r-house",
    name: "On the house",
    actions: ["comp"],
  };
  const sentPanel = (el: TillApp) =>
    tableOrder(el).shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const dishSheetOpen = (el: TillApp) =>
    sentPanel(el)
      .shadowRoot!.querySelector("li[data-open] [data-sent-more]")
      ?.shadowRoot!.querySelector("[popover]")
      ?.matches(":popover-open") === true;
  const sentOrders = () =>
    vi.fn().mockResolvedValue(
      current({
        groups: [],
        reminder: null,
        ungrouped: [row("line-1", "Wine", "1.000", { netAmount: "30.00" })],
      }),
    );

  async function openSentDiscount(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      listStations: vi.fn().mockResolvedValue([]),
      readCurrentOrders: sentOrders(),
      listAdjustmentReasons: vi.fn().mockResolvedValue([onTheHouse, complaint]),
      ...overrides,
    });
    const order = await openTable4(el);
    await showView(order, "order", { ifShown: true });
    await sentPanel(el).updateComplete;
    await openSentDetails(sentPanel(el), "line-1");
    await order.updateComplete;
    await userEvent.click(sentAction(order, "comp")!);
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheet(el)!.updateComplete;
    return el;
  }
  async function tap(el: TillApp, selector: string) {
    await sheet(el)!.updateComplete;
    const control = inSheet(el, selector);
    expect(control, selector).not.toBeNull();
    pastEarlyPress();
    await userEvent.click(control!);
    await flush(el);
  }
  const houseAsk = { ...ask, reasonId: "r-house" };

  // line-1 sits high in the order, line-9 low; twelve reasons make the sheet taller than the room.
  it.each(["line-1", "line-9"])(
    "keeps %s whole above the reasons and How much on a 390 × 844 phone, the reasons scrolling inside",
    async (opened) => {
      await page.viewport(390, 844);
      const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `line-${n}`);
      const many = Array.from({ length: 12 }, (_, i) => ({
        ...complaint,
        id: `r-${i}`,
        name: `Reason ${i + 1}`,
      }));
      const { el } = await mountApp({
        listStations: vi.fn().mockResolvedValue([]),
        getTabLines: vi.fn().mockResolvedValue({
          lines: ids.map((id, i) => ({ ...wine, id, lineNo: i + 1 })),
          revision: 6,
        }),
        readCurrentOrders: vi.fn().mockResolvedValue(
          current({
            groups: [],
            reminder: null,
            ungrouped: ids.map((id, i) =>
              row(id, "Wine", "1.000", { lineNo: i + 1, netAmount: "30.00" }),
            ),
          }),
        ),
        listAdjustmentReasons: vi.fn().mockResolvedValue(many),
      });
      const order = await openTable4(el);
      await showView(order, "order", { ifShown: true });
      await sentPanel(el).updateComplete;
      await openSentDetails(sentPanel(el), opened);
      await order.updateComplete;
      await userEvent.click(sentAction(order, "comp")!);
      await flush(el);
      await expect.poll(() => sheet(el)).not.toBeNull();
      const panel = sheet(el)!
        .shadowRoot!.querySelector("wt-step-sheet")!
        .shadowRoot!.querySelector(".sheet")!;
      const seen = async () => {
        await Promise.all(panel.getAnimations().map((animation) => animation.finished));
        const dish = sentPanel(el)
          .shadowRoot!.querySelector("li[data-open]")!
          .getBoundingClientRect();
        return { box: panel.getBoundingClientRect(), dish };
      };
      const expectRowAbove = async (step: string) => {
        await expect
          .poll(async () => {
            const { box, dish } = await seen();
            return dish.bottom <= box.top;
          })
          .toBe(true)
          .catch(async (error) => {
            throw new Error(`${step}: ${JSON.stringify(await seen())}`, { cause: error });
          });
        const { box, dish } = await seen();
        expect(dish.top, step).toBeGreaterThanOrEqual(0);
        expect(Math.round(box.bottom), step).toBe(844);
      };
      await expect
        .poll(() => sheet(el)!.shadowRoot!.querySelectorAll("[data-reason]").length)
        .toBe(12);
      await expectRowAbove("reasons");
      const rows = sheet(el)!
        .shadowRoot!.querySelector("wt-step-sheet")!
        .shadowRoot!.querySelector<HTMLElement>(".rows")!;
      expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
      await tap(el, '[data-reason="r-0"]');
      await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
      await expectRowAbove("how much");
    },
  );

  // The panel lists rows by id. Nine end the order with line-09, so the order needs the sheet's
  // room at its end to lift it above the keypad's sheet; twenty-four do not.
  it.each([
    { opened: "line-09", count: 9 },
    { opened: "line-09", count: 24 },
    { opened: "line-01", count: 9 },
  ])(
    "on a 390 × 844 phone, How much's keypad and button stay whole on the screen below the dish, the sheet scrolling nothing, with $opened of $count",
    async ({ opened, count }) => {
      await page.viewport(390, 844);
      const ids = Array.from({ length: count }, (_, i) => `line-${String(i + 1).padStart(2, "0")}`);
      const amounts = { ...complaint, actions: ["comp", "discount_percent", "discount_amount"] };
      const { el } = await mountApp({
        listStations: vi.fn().mockResolvedValue([]),
        getTabLines: vi.fn().mockResolvedValue({
          lines: ids.map((id, i) => ({ ...wine, id, lineNo: i + 1 })),
          revision: 6,
        }),
        readCurrentOrders: vi.fn().mockResolvedValue(
          current({
            groups: [],
            reminder: null,
            ungrouped: ids.map((id, i) =>
              row(id, "Wine", "1.000", { lineNo: i + 1, netAmount: "30.00" }),
            ),
          }),
        ),
        listAdjustmentReasons: vi.fn().mockResolvedValue([amounts]),
      });
      const order = await openTable4(el);
      await showView(order, "order", { ifShown: true });
      await sentPanel(el).updateComplete;
      await openSentDetails(sentPanel(el), opened);
      await order.updateComplete;
      await userEvent.click(sentAction(order, "comp")!);
      await flush(el);
      await expect.poll(() => sheet(el)).not.toBeNull();
      await tap(el, '[data-reason="r-complaint"]');
      await tapDiscountKind(el, "amount", flush);
      await expect.poll(() => inSheet(el, "till-numeric-pad")).not.toBeNull();
      const step = sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!;
      const panel = step.querySelector(".sheet")!;
      const rows = step.querySelector<HTMLElement>(".rows")!;
      const box = (element: Element) => element.getBoundingClientRect();
      const read = () => ({
        sheetTop: box(panel).top,
        rowsBottom: box(rows).bottom,
        rowsScroll: rows.scrollHeight - rows.clientHeight,
        pad: box(inSheet(el, "till-numeric-pad")!).bottom,
        button: box(inSheet(el, "[data-discount-confirm]")!).bottom,
        dish: box(sentPanel(el).shadowRoot!.querySelector("li[data-open]")!),
      });
      // The sheet is placed a frame after it changes size, so a reading counts once it holds.
      const expectWhole = async (stage: string) => {
        let last = "";
        await expect
          .poll(async () => {
            await Promise.all(panel.getAnimations().map((animation) => animation.finished));
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const now = JSON.stringify(read());
            const held = now === last;
            last = now;
            return held;
          })
          .toBe(true);
        const at = read();
        const seen = `${stage}: ${JSON.stringify(at)}`;
        expect(at.button, seen).toBeLessThanOrEqual(844);
        expect(at.button, seen).toBeLessThanOrEqual(at.rowsBottom);
        expect(at.pad, seen).toBeLessThanOrEqual(at.rowsBottom);
        expect(at.rowsScroll, seen).toBeLessThanOrEqual(0);
        expect(at.dish.top, seen).toBeGreaterThanOrEqual(0);
        expect(at.dish.bottom, seen).toBeLessThanOrEqual(at.sheetTop);
      };
      await expectWhole("keypad");
      inSheet(el, 'wt-price-input[name="amount"]')!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "99" }, bubbles: true, composed: true }),
      );
      await tap(el, "[data-discount-confirm]");
      await expect
        .poll(() => inSheet(el, 'wt-price-input[name="amount"]') as unknown as { error: string })
        .toHaveProperty("error", t("adjust.amount_too_large").replace("{total}", "€30.00"));
      await expectWhole("refused");
    },
  );

  it("is named for the dish, and Back reopens the dish's ⋮ sheet", async () => {
    const el = await openSentDiscount();
    expect(sheet(el)!.backLabel).toBe("Wine");
    expect(sheet(el)!.anchor).toBe(
      sentPanel(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]"),
    );
    const step = sheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!;
    await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await flush(el);
    expect(sheet(el)).toBeNull();
    await expect.poll(() => dishSheetOpen(el)).toBe(true);
    const facts = sentFacts(sentPanel(el));
    expect(facts.getAttribute("heading")).toBe("Wine");
    expect(facts.querySelector("wt-stepper")!.value).toBe(1);
  });

  it("names a weighed dish's Back bare", async () => {
    const el = await openSentDiscount({
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...wine, quantity: "2.000", unitPrecision: 3 }],
        revision: 6,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          groups: [],
          reminder: null,
          ungrouped: [row("line-1", "Wine", "2.000", { netAmount: "30.00" })],
        }),
      ),
    });
    expect(sheet(el)!.backLabel).toBe("Wine");
  });

  it("replaces a lost preview with the changed bill refusal", async () => {
    const previewAdjustment = vi.fn().mockRejectedValue(new TypeError());
    const el = await openSentDiscount({ previewAdjustment });
    await tap(el, '[data-reason="r-house"]');
    vi.mocked(api.listDrafts).mockResolvedValue({
      drafts: [],
      billEdits: [{ ...billEdit, editorVersion: 2, editorId: null, editorName: null }],
    });
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    await tap(el, "[data-first-read-retry]");
    expect(inSheet(el, "[data-first-read-retry]")).toBeNull();
    expect(sheetMessage(el)).toBe(codeMessage("draft.out_of_date"));
    expect(previewAdjustment).toHaveBeenCalledTimes(1);
  });

  it("retries only the lost Free preview and leaves the choice ready to confirm", async () => {
    let answer!: (value: AdjustmentPreview) => void;
    const previewAdjustment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockReturnValueOnce(new Promise<AdjustmentPreview>((resolve) => (answer = resolve)));
    const el = await openSentDiscount({ previewAdjustment });
    await tap(el, '[data-reason="r-house"]');
    expect(sheet(el)!.busy).toBe(false);
    await tap(el, "[data-first-read-retry]");
    expect(inSheet(el, "[data-first-read-retry][loading]")).not.toBeNull();
    answer(preview({ billTotal: { before: "40.00", after: "10.00" } }));
    await flush(el);
    expect(previewAdjustment.mock.calls).toEqual([
      ["wo-4", houseAsk],
      ["wo-4", houseAsk],
    ]);
    expect(inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("applies a one-tap Free on the preview's return when the preview adds no fact, sending no oneTap", async () => {
    const el = await openSentDiscount({
      previewAdjustment: vi
        .fn()
        .mockResolvedValue(preview({ billTotal: { before: "40.00", after: "10.00" } })),
    });
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    expect(vi.mocked(api.previewAdjustment).mock.calls).toEqual([["wo-4", houseAsk]]);
    expect(applied()).toEqual([
      { orderId: "wo-4", command: { ...houseAsk, submissionId: expect.any(String) } },
    ]);
    expect(vi.mocked(api.previewAdjustment).mock.calls[0]![1]).not.toHaveProperty("oneTap");
    expect(applied()[0]!.command).not.toHaveProperty("oneTap");
    await expect.poll(() => sheet(el)).toBeNull();
  });

  it("stops a one-tap Free that takes the bill to zero on How much, and its button applies", async () => {
    const el = await openSentDiscount();
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    expect(api.previewAdjustment).toHaveBeenCalledTimes(1);
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
      t("adjust.bill_goes")
        .replace("{before}", formatMoney("30.00", "en"))
        .replace("{after}", formatMoney("0.00", "en")),
    );
    await tap(el, "[data-discount-confirm]");
    expect(applied()).toEqual([
      { orderId: "wo-4", command: { ...houseAsk, submissionId: expect.any(String) } },
    ]);
  });

  describe("weighed against what the table's bill has already taken", () => {
    const toPaid = () =>
      vi
        .fn()
        .mockResolvedValue(
          preview({ reduction: "7.80", billTotal: { before: "30.00", after: "22.20" } }),
        );

    it("stops a one-tap Free that takes the bill to what it has taken on How much, and its button applies", async () => {
      const el = await openSentDiscount({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([{ ...bill, outstanding: "7.80", hasPayments: true }]),
        previewAdjustment: toPaid(),
      });
      await tap(el, '[data-reason="r-house"]');
      await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
      expect(api.previewAdjustment).toHaveBeenCalledTimes(1);
      expect(api.applyAdjustment).not.toHaveBeenCalled();
      expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
        t("adjust.bill_goes")
          .replace("{before}", formatMoney("30.00", "en"))
          .replace("{after}", formatMoney("22.20", "en")),
      );
      await tap(el, "[data-discount-confirm]");
      expect(applied()).toEqual([
        { orderId: "wo-4", command: { ...houseAsk, submissionId: expect.any(String) } },
      ]);
    });

    it("stops a one-tap Free on How much when the box, read again, has taken a payment the party's bills missed that the Free reaches", async () => {
      const getBillBalance = vi.fn().mockResolvedValue(takenBy("22.20", "7.80"));
      const el = await openSentDiscount({ getBillBalance, previewAdjustment: toPaid() });
      await tap(el, '[data-reason="r-house"]');
      await flush(el, 6);
      expect(api.applyAdjustment).not.toHaveBeenCalled();
      expect(getBillBalance).toHaveBeenCalledWith("wo-4", expect.anything());
      await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
      expect(inSheet(el, "[data-discount-fact]")!.textContent).toContain(
        t("adjust.bill_goes")
          .replace("{before}", formatMoney("30.00", "en"))
          .replace("{after}", formatMoney("22.20", "en")),
      );
      await tap(el, "[data-discount-confirm]");
      expect(applied()).toEqual([
        { orderId: "wo-4", command: { ...houseAsk, submissionId: expect.any(String) } },
      ]);
    });

    it("applies nothing when the till locks, closing the sheet, while the box is read again for what the bill has taken", async () => {
      let answer!: (value: ReturnType<typeof takenBy>) => void;
      const getBillBalance = vi.fn(
        () => new Promise<ReturnType<typeof takenBy>>((resolve) => (answer = resolve)),
      );
      const el = await openSentDiscount({ getBillBalance, previewAdjustment: toPaid() });
      await tap(el, '[data-reason="r-house"]');
      await expect.poll(() => getBillBalance.mock.calls.length).toBe(1);
      emit(tableOrder(el), "logout");
      await expect.poll(() => sheet(el)).toBeNull();
      answer(takenBy("0.00", "30.00"));
      await flush(el, 6);
      expect(api.applyAdjustment).not.toHaveBeenCalled();
      expect(sheet(el)).toBeNull();
    });

    it("applies the same one-tap Free at once on a bill that has taken nothing", async () => {
      const el = await openSentDiscount({ previewAdjustment: toPaid() });
      await tap(el, '[data-reason="r-house"]');
      await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
      expect(applied()).toEqual([
        { orderId: "wo-4", command: { ...houseAsk, submissionId: expect.any(String) } },
      ]);
      await expect.poll(() => sheet(el)).toBeNull();
    });
  });

  describe("a discount typed as an amount", () => {
    const amounts = { ...complaint, actions: ["discount_percent", "discount_amount"] };
    const five = { reduction: "5.00", nominalValue: "5.00" };
    const exact = preview({ ...five, billTotal: { before: "30.00", after: "25.00" } });
    async function typed(kind: "amount" | "percent", overrides: Record<string, unknown> = {}) {
      const el = await openSentDiscount({
        listAdjustmentReasons: vi.fn().mockResolvedValue([amounts]),
        previewAdjustment: vi.fn().mockResolvedValue(exact),
        ...overrides,
      });
      await tap(el, '[data-reason="r-complaint"]');
      if (kind === "amount") await tapDiscountKind(el, "amount", flush);
      else await tap(el, "[data-quick-more]");
      await typeSheet(el, kind, "5");
      return el;
    }

    it("comes off with one press when the box takes off exactly that and says nothing more", async () => {
      const el = await typed("amount");
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => sheet(el)).toBeNull();
      expect(applied()).toEqual([
        {
          orderId: "wo-4",
          command: {
            ...ask,
            action: "discount_amount",
            amount: "5",
            submissionId: expect.any(String),
          },
        },
      ]);
    });

    it("comes off the whole bill with one press", async () => {
      const { el } = await mountApp({
        listAdjustmentReasons: vi.fn().mockResolvedValue([amounts]),
        previewAdjustment: vi.fn().mockResolvedValue(exact),
      });
      emit(await openTable4(el), "adjust", {
        kind: "comp",
        target: { lineId: null, name: "Table 4", quantity: null, total: "30.00", unitTotal: null },
      });
      await flush(el);
      await tap(el, '[data-reason="r-complaint"]');
      await tapDiscountKind(el, "amount", flush);
      await typeSheet(el, "amount", "5");
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => sheet(el)).toBeNull();
      expect(applied()).toEqual([
        {
          orderId: "wo-4",
          command: {
            ...ask,
            lineId: null,
            action: "discount_amount",
            amount: "5",
            submissionId: expect.any(String),
          },
        },
      ]);
    });

    it.each([
      {
        says: "a nearest amount that is not the one typed",
        read: { reduction: "4.99", billTotal: { before: "30.00", after: "25.01" } },
      },
      {
        says: "a set menu's discount it replaces",
        read: {
          ...five,
          replaces: { action: "discount_percent", percentBp: 1000, amount: "2.00" },
        },
      },
      {
        says: "a bill that does not fall by the amount",
        read: { ...five, billTotal: { before: "30.00", after: "26.00" } },
      },
      {
        says: "a bill left with nothing to pay",
        read: { ...five, billTotal: { before: "5.00", after: "0.00" } },
      },
    ])("waits for a second press to be read when the box answers $says", async ({ read }) => {
      const answer = preview({
        billTotal: exact.billTotal,
        ...(read as Partial<AdjustmentPreview>),
      });
      const el = await typed("amount", {
        previewAdjustment: vi.fn().mockResolvedValue(answer),
      });
      await tap(el, "[data-discount-confirm]");
      await flush(el, 6);
      expect(inSheet(el, "[data-discount-fact]")).not.toBeNull();
      expect(applied()).toEqual([]);
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => applied().length).toBe(1);
    });

    it("waits for a second press when what the bill has taken cannot be read", async () => {
      const el = await typed("amount", {
        getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      await tap(el, "[data-discount-confirm]");
      await flush(el, 6);
      expect(sheet(el)!.busy).toBe(false);
      expect(applied()).toEqual([]);
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => applied().length).toBe(1);
    });

    it("comes off with one press at a table whose bills could not be read, by what the box says is taken", async () => {
      const el = await typed("amount", {
        getPartyBills: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      vi.mocked(api.getBillBalance).mockClear();
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => sheet(el)).toBeNull();
      expect(applied()).toHaveLength(1);
      expect(vi.mocked(api.getBillBalance).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(api.applyAdjustment).mock.invocationCallOrder[0]!,
      );
    });

    it("as a percentage, still shows what comes off and waits for a second press", async () => {
      const el = await typed("percent");
      await tap(el, "[data-discount-confirm]");
      await flush(el, 6);
      expect(inSheet(el, "[data-discount-off]")!.textContent).toBe("−\u2060€5.00");
      expect(applied()).toEqual([]);
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => applied().length).toBe(1);
    });

    it("is applied once however fast the button is pressed again, before or while the box answers", async () => {
      let asked!: (value: typeof exact) => void;
      let sent!: (value: unknown) => void;
      const el = await typed("amount", {
        previewAdjustment: vi.fn(() => new Promise((resolve) => (asked = resolve))),
        applyAdjustment: vi.fn(() => new Promise((resolve) => (sent = resolve))),
      });
      const confirm = confirmSheet(el);
      pastEarlyPress();
      confirm.click();
      confirm.click();
      await flush(el);
      confirm.click();
      expect(api.previewAdjustment).toHaveBeenCalledOnce();
      asked(exact);
      await expect.poll(() => applied().length).toBe(1);
      confirm.click();
      await flush(el);
      confirm.click();
      sent({ adjustmentIds: ["a-1"], revision: 7, party: { id: "v1", revision: 4 } });
      await expect.poll(() => sheet(el)).toBeNull();
      confirm.click();
      await flush(el, 6);
      expect(applied()).toHaveLength(1);
      expect(api.previewAdjustment).toHaveBeenCalledOnce();
    });

    it("comes off once with Enter when the box takes off exactly that and says nothing more", async () => {
      const el = await typed("amount");
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => sheet(el)).toBeNull();
      expect(applied()).toEqual([
        {
          orderId: "wo-4",
          command: {
            ...ask,
            action: "discount_amount",
            amount: "5",
            submissionId: expect.any(String),
          },
        },
      ]);
    });

    it.each([
      {
        kind: "amount" as const,
        read: { reduction: "4.99", billTotal: { before: "30.00", after: "25.01" } },
        off: "−\u2060€4.99",
      },
      { kind: "percent" as const, read: {}, off: "−\u2060€5.00" },
    ])("with Enter, waits on $kind showing $off, then a second Enter takes it off", async (row) => {
      const el = await typed(row.kind, {
        previewAdjustment: vi.fn().mockResolvedValue({ ...exact, ...row.read }),
      });
      await userEvent.keyboard("{Enter}");
      await flush(el, 6);
      expect(inSheet(el, "[data-discount-off]")!.textContent).toBe(row.off);
      expect(applied()).toEqual([]);
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => applied().length).toBe(1);
    });

    it("is applied once when Enter is held or pressed again, or the button follows it at once", async () => {
      let asked!: (value: typeof exact) => void;
      let sent!: (value: unknown) => void;
      const el = await typed("amount", {
        previewAdjustment: vi.fn(() => new Promise((resolve) => (asked = resolve))),
        applyAdjustment: vi.fn(() => new Promise((resolve) => (sent = resolve))),
      });
      const confirm = confirmSheet(el);
      const input = inSheet(el, 'wt-price-input[name="amount"]')!.shadowRoot!.querySelector(
        "input",
      )!;
      const enter = (repeat = false) =>
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            repeat,
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
      const again = async () => {
        enter(true);
        enter();
        confirm.click();
        await flush(el);
        enter(true);
        enter();
        confirm.click();
      };
      pastEarlyPress();
      enter();
      await again();
      expect(api.previewAdjustment).toHaveBeenCalledOnce();
      asked(exact);
      await expect.poll(() => applied().length).toBe(1);
      await again();
      sent({ adjustmentIds: ["a-1"], revision: 7, party: { id: "v1", revision: 4 } });
      await expect.poll(() => sheet(el)).toBeNull();
      await again();
      await flush(el, 6);
      expect(applied()).toHaveLength(1);
      expect(api.previewAdjustment).toHaveBeenCalledOnce();
    });

    it("sends the same submission again when its answer is lost, never a second discount", async () => {
      const applyAdjustment = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue({
          adjustmentIds: ["a-1"],
          revision: 7,
          party: { id: "v1", revision: 4 },
        });
      const el = await typed("amount", { applyAdjustment });
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => sheet(el), { timeout: 10_000 }).toBeNull();
      expect(applied()).toHaveLength(2);
      expect(new Set(applied().map(({ command }) => command.submissionId)).size).toBe(1);
    }, 20_000);

    it.each(["previewAdjustment", "applyAdjustment"])(
      "a refusal of %s after the one press shows on How much",
      async (call) => {
        const el = await typed("amount", {
          [call]: vi.fn().mockRejectedValue({ code: "adjustment.exceeds_amount" }),
        });
        await tap(el, "[data-discount-confirm]");
        await expect.poll(() => sheetMessage(el)).toBe(codeMessage("adjustment.exceeds_amount"));
        expect(inSheet(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "5");
        expect(applied()).toHaveLength(call === "applyAdjustment" ? 1 : 0);
      },
    );

    it("asks for an approver's PIN on the one press when the box needs one, applying nothing", async () => {
      const el = await typed("amount", {
        previewAdjustment: vi.fn().mockResolvedValue({ ...exact, needsApproval: byReason }),
      });
      await tap(el, "[data-discount-confirm]");
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(applied()).toEqual([]);
    });
  });

  it("issues the invoice when a discount closes the table's bill, and reads the bill again", async () => {
    const receipt: TillSaleResult = {
      receiptTrim: {},
      venueAddress: [],
      receiptSettings: { printAddress: false },
      issuer: { venueName: "Bar Pepe", nif: "B12345678" },
      orderLabel: "Table 4",
      orderNumber: 4,
      invoiceType: "F2",
      invoiceNumber: "F/4",
      issuedAt: "2026-10-17T11:00:00.000Z",
      total: "0.00",
      vatBreakdown: [],
      lines: [{ descriptions: { en: "Wine" }, quantity: "1", gross: "0.00" }],
      tender: { method: "unpaid" },
      qr: "",
    };
    const el = await openSentDiscount({
      applyAdjustment: vi.fn().mockResolvedValue({
        adjustmentIds: ["a-1"],
        revision: 7,
        party: { id: "v1", revision: 4 },
        invoice: receipt,
      }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false }),
    });
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => inSheet(el, "[data-discount-confirm]")).not.toBeNull();
    const reads = vi.mocked(api.getTabLines).mock.calls.length;
    await tap(el, "[data-discount-confirm]");
    await expect
      .poll(() => el.shadowRoot!.querySelectorAll("till-settlement-document-dialog").length)
      .toBe(1);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
        "till-settlement-document-dialog",
      )!.result,
    ).toEqual(receipt);
    expect(sheet(el)).toBeNull();
    await expect.poll(() => vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(reads);
  });

  it("opens the approval step on the tap when the preview needs approval and adds no fact", async () => {
    const el = await openSentDiscount({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          billTotal: { before: "40.00", after: "10.00" },
          needsApproval: byReason,
        }),
      ),
    });
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.any(Object));
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    expect(approval(el)!.reason).toBe(
      t("adjust.approval_reason").replace("{reason}", "On the house"),
    );
    expect(t("adjust.approval_reason")).toBe("{reason} needs an approver's PIN.");
  });

  it("lets an approver be chosen and a PIN typed and sent in the dish's Discount sheet on a sideways phone", async () => {
    const oldWidth = innerWidth;
    const oldHeight = innerHeight;
    await page.viewport(844, 390);
    try {
      const el = await openSentDiscount({
        previewAdjustment: vi.fn().mockResolvedValue(
          preview({
            billTotal: { before: "40.00", after: "10.00" },
            needsApproval: byReason,
          }),
        ),
      });
      await tap(el, '[data-reason="r-house"]');
      await expect.poll(() => approval(el)).not.toBeNull();
      const step = approval(el)!;
      const stepSheet = sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!;
      await expect.poll(() => stepSheet.hasAttribute("data-sheet-panel")).toBe(false);
      await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
      await userEvent.click(page.getByRole("option", { name: "Marta", exact: true }));
      for (const digit of "7777")
        await userEvent.click(
          step
            .shadowRoot!.querySelector("till-numeric-pad")!
            .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!,
        );
      await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
      await expect.poll(() => applied().length).toBe(1);
      expect(applied()[0]!.command).toMatchObject({ approver: { personId: "m-1", pin: "7777" } });
    } finally {
      await page.viewport(oldWidth, oldHeight);
    }
  });

  it("takes the approver's PIN and Enter from a keyboard, in the dish's Discount sheet, never reaching the shell's drawer approval", async () => {
    const el = await openSentDiscount({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          billTotal: { before: "40.00", after: "10.00" },
          needsApproval: byReason,
        }),
      ),
    });
    // The shell's own approval listener opens the drawer.
    const reachedShell = vi.fn();
    el.addEventListener("override-confirm", reachedShell);
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => approval(el)).not.toBeNull();
    const override = approval(el)!;
    await chooseApprover(override, "m-1");

    await userEvent.keyboard("7777{Enter}");
    await flush(el);

    expect(applied()).toEqual([
      {
        orderId: "wo-4",
        command: {
          ...houseAsk,
          submissionId: expect.any(String),
          approver: { personId: "m-1", pin: "7777" },
        },
      },
    ]);
    expect(reachedShell).not.toHaveBeenCalled();
  });

  it("drops the approval step on Cancel and leaves the dish's Discount sheet open, applying nothing", async () => {
    const el = await openSentDiscount({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          billTotal: { before: "40.00", after: "10.00" },
          needsApproval: byReason,
        }),
      ),
    });
    await tap(el, '[data-reason="r-house"]');
    await expect.poll(() => approval(el)).not.toBeNull();

    await press(el, approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!);

    await expect.poll(() => approval(el)).toBeNull();
    expect(sheet(el)).not.toBeNull();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });
});

describe("A1762 two sent Croquettes, one made free", () => {
  const croquettes = (id: string, lineNo: number): TabLine => ({
    ...wine,
    id,
    lineNo,
    name: "Croquettes",
    unitPriceGross: "3.33",
    priceQuantity: "1.000",
    portion: true,
  });
  const free: PartyBill["discounts"][number] = {
    id: "d-free",
    lines: [{ lineId: "line-1", takes: "3.33" }],
    target: { kind: "line", lineId: "line-1" },
    action: "comp",
    percentBp: null,
    amount: null,
    takes: "3.33",
    holds: "yes",
    origin: "given",
    reasonName: "On the house",
  };
  const halfFree: PartyBill = { ...bill, discounts: [free], total: "3.33", outstanding: "3.33" };
  const onTheHouse: AdjustmentReason = {
    ...complaint,
    id: "r-house",
    name: "On the house",
    actions: ["comp"],
  };
  const sentPanel = (el: TillApp) =>
    tableOrder(el).shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const drawnRows = (el: TillApp) =>
    [
      ...sentPanel(el).shadowRoot!.querySelectorAll(
        "li:not(.sent-portion) > [data-sent-dish-sheet] > [data-sent-row]",
      ),
    ].map((row) => row.getAttribute("data-sent-row"));

  async function openPair(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      listStations: vi.fn().mockResolvedValue([]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [croquettes("line-1", 1), croquettes("line-2", 2)],
        revision: 6,
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          groups: [],
          reminder: null,
          ungrouped: [
            row("line-1", "Croquettes", "1.000", { netAmount: "3.33" }),
            row("line-2", "Croquettes", "1.000", { lineNo: 2, netAmount: "3.33" }),
          ],
        }),
      ),
      getPartyBills: vi.fn().mockResolvedValue([halfFree]),
      listAdjustmentReasons: vi.fn().mockResolvedValue([onTheHouse]),
      ...overrides,
    });
    const order = await openTable4(el);
    await showView(order, "order", { ifShown: true });
    await sentPanel(el).updateComplete;
    return { el, order };
  }
  async function discountRow(el: TillApp, order: TillTableOrderScreen, lineId: string) {
    await openSentDetails(sentPanel(el), lineId);
    await order.updateComplete;
    await userEvent.click(sentAction(order, "comp")!);
    await flush(el);
    await expect.poll(() => sheet(el)).not.toBeNull();
    await sheet(el)!.updateComplete;
    await userEvent.click(inSheet(el, '[data-reason="r-house"]')!);
    await flush(el);
  }

  it("offers no Discount… on the free row, which has nothing left to take off, and offers it on the other", async () => {
    const offers = async (lineId: string) => {
      const { el, order } = await openPair();
      await openSentDetails(sentPanel(el), lineId);
      await order.updateComplete;
      const offered = [sentAction(order, "void") !== null, sentAction(order, "comp") !== null];
      cleanupWidgets();
      return offered;
    };

    expect(await offers("line-1")).toEqual([true, false]);
    expect(await offers("line-2")).toEqual([true, true]);
  });

  it("draws two rows, and Discount… on the other sends its one line, which the box applies", async () => {
    const { el, order } = await openPair({
      previewAdjustment: vi.fn().mockResolvedValue(
        preview({
          reduction: "3.33",
          nominalValue: "3.33",
          billTotal: { before: "6.66", after: "3.33" },
        }),
      ),
    });
    expect(drawnRows(el)).toEqual(["line-1", "line-2"]);
    await discountRow(el, order, "line-2");
    await expect.poll(() => vi.mocked(api.applyAdjustment).mock.calls.length).toBe(1);
    const [[, asked]] = vi.mocked(api.previewAdjustment).mock.calls;
    expect(asked).toEqual({ ...ask, lineId: "line-2", reasonId: "r-house" });
    expect(applied()[0]!.command).toEqual({
      ...ask,
      lineId: "line-2",
      reasonId: "r-house",
      submissionId: expect.any(String),
    });
    await expect.poll(() => sheet(el)).toBeNull();
  });

  it("draws a 10% given to both portions as each row's own share once one is made free", async () => {
    const tenPercent: PartyBill["discounts"][number] = {
      ...free,
      id: "d-ten",
      lines: [
        { lineId: "line-1", takes: "0.33" },
        { lineId: "line-2", takes: "0.34" },
      ],
      action: "discount_percent",
      percentBp: 1000,
      takes: "0.67",
      reasonName: "Regular",
    };
    const { el } = await openPair({
      getPartyBills: vi.fn().mockResolvedValue([{ ...halfFree, discounts: [tenPercent, free] }]),
    });
    const shares = (lineId: string) =>
      [
        ...sentPanel(el)
          .shadowRoot!.querySelector(`[data-sent-row="${lineId}"]`)!
          .closest("li")!
          .querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
      ]
        .filter((row) => row.discount.id === "d-ten")
        .map((row) => row.discount.takes);

    expect(drawnRows(el)).toEqual(["line-1", "line-2"]);
    expect(shares("line-1")).toEqual(["0.33"]);
    expect(shares("line-2")).toEqual(["0.34"]);
  });

  it("Cancel… on the other row asks the box what cancelling that one portion takes", async () => {
    const getCancellation = vi.fn(() => new Promise(() => {}));
    const { el, order } = await openPair({ getCancellation });
    await openSentDetails(sentPanel(el), "line-2");
    await order.updateComplete;
    await userEvent.click(sentAction(order, "void")!);
    await flush(el);
    expect(getCancellation).toHaveBeenCalledExactlyOnceWith("v1", "line-2", {
      signal: expect.any(AbortSignal),
    });
  });

  it("closes a grouped row's open sheet once a bills read brings the Free, since it no longer speaks for one row", async () => {
    const { el, order } = await openPair({
      getPartyBills: vi.fn().mockResolvedValueOnce([bill]).mockResolvedValue([halfFree]),
    });
    expect(drawnRows(el)).toEqual(["line-1"]);
    await openSentDetails(sentPanel(el), "line-1");
    await order.updateComplete;
    expect(sentAction(order, "comp")).not.toBeNull();
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    await expect.poll(() => drawnRows(el)).toEqual(["line-1", "line-2"]);
    await order.updateComplete;
    expect(sentAction(order, "comp")).toBeNull();
  });

  it("draws one row until a bills read brings the Free, a Discount… on it refused as an unknown failure, then two", async () => {
    const { el, order } = await openPair({
      getPartyBills: vi.fn().mockResolvedValueOnce([bill]).mockResolvedValue([halfFree]),
      previewAdjustment: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", status: 400 }),
    });
    expect(drawnRows(el)).toEqual(["line-1"]);
    await discountRow(el, order, "line-1");
    await expect
      .poll(() => sheetRefusal(sheet(el)!.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet")!))
      .toBe("Request unsuccessful, please try again.");
    expect(api.applyAdjustment).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    await expect.poll(() => drawnRows(el)).toEqual(["line-1", "line-2"]);
  });
});
