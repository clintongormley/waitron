import { waitForTableExit } from "../test/open-test-table.js";
import { appRefusal } from "../test/order-refusal.js";
import { balanceOf, invoiceOf, type as typePay } from "../test/bill-pay-app.js";
import { payFoundTableBill } from "../test/cash-pay.js";
import {
  current,
  currentGroup,
  row,
  orderGroup,
} from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { moveSheetShown } from "./screens/draft-move.test-helpers.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { leaveCoordinatorFor, type WtCombobox, type WtInput } from "@waitron/ui";
import type { TillDeadEndsSection } from "./widgets/dead-ends-section.js";
import { actionSheetPart, chooseOption, slidIn } from "@waitron/ui/src/test-helpers.js";
import { commands, page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  panelBackButton,
  draftServer,
  expectNoA11yViolations,
  floorPartyBills,
  lineNoteBox,
  mountWidget,
  notingPersonRefusals,
  partyBillOf,
  pickerCancel,
  type DraftServer,
  pressTick,
} from "./widgets/test-helpers.js";
import { SUBMIT_RETRY_PAUSE_MS, TillApp } from "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import { WorkingOrderStore } from "./state/working-order.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import {
  orderBackButton,
  draftRow,
  draftRowLabel,
  draftRows,
  lastAddedCount,
  lastAddedStep,
  openDraftLine,
  resized,
  cancelSelecting,
  showView,
  shownView,
  viewToggles,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import type { TillProfileDialog } from "./widgets/profile-dialog.js";
import type { FormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { TableState, TableParty } from "./api/floor-api.js";
import type { FreshDraftLineInput } from "./api/drafts-api.js";
import type { OrderGroup, PrintProblem } from "./api/kitchen-api.js";
import type { TillMenuOffer, ZoneOffers } from "./api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";

const unit = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-each",
  name: { es: "unidad", en: "unit" },
  abbreviation: { es: "ud", en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

function offer(id: string, name: string, courseId: string | null = null): TillMenuOffer {
  return {
    id,
    menuId: "lunch",
    productId: `product-${id}`,
    grossPrice: null,
    unitPrice: "5.00",
    available: true,
    image: null,
    description: null,
    menuName: "Lunch",
    placements: [[]],
    name,
    customerName: null,
    kitchenName: null,
    unit,
    category: null,
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId,
    offeredModifiers: [],
    variants: [],
  } satisfies TillMenuOffer;
}

function zoneOffers(version: string, prices: Record<string, string> = {}): ZoneOffers {
  const offers = [
    offer("offer-beer", "Beer", "drinks"),
    offer("offer-steak", "Steak", "mains"),
    offer("offer-flan", "Flan", "desserts"),
  ].map((each) => ({ ...each, unitPrice: prices[each.name] ?? each.unitPrice }));
  return {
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
      zoneId: "z1",
      departmentId: "department-bar",
      serviceMode: "table_tab",
    },
    defaultMenuId: "lunch",
    menus: [
      {
        id: "lunch",
        name: "Lunch",
        isDefault: true,
        orderable: true,
        endedPeriodName: null,
        audience: "customer",
        versionId: version,
        structure: {
          members: offers.map((each) => ({
            kind: "product" as const,
            menuItemId: each.id,
            productId: each.productId,
          })),
        },
        home: {
          shortcuts: [],
          order: DEFAULT_HOME_ORDER,
        },
      },
    ],
    offers,
  };
}

const courses = [
  { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
  { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
  { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
];

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v1",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(id: string, label: string, tableParty: TableParty | null): TableState {
  return {
    id,
    label,
    shortName: label,
    zoneId: "z1",
    state: tableParty === null ? "free" : "open-tab",
    condition: tableParty === null ? "free" : "held",
    hasOpenTab: tableParty !== null,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: tableParty,
  };
}

const table4 = table("t4", "4", party());
const table7 = table(
  "t7",
  "7",
  party({ id: "v7", revision: 9, openingBillId: "wo-7", tableIds: ["t7"] }),
);

const drillFormFactor: FormFactor = "till";

const orderTabFormFactor: FormFactor = "phone-portrait";

function till() {
  return {
    locale: "en",
    invoiceLocale: "es-ES",
    venueName: "Bar Pepe",
    nif: "B12345678",
    orderFlow: "prepay" as const,
    courses,
    cardProvider: "none" as const,
    tipsEnabled: false,
    tipRates: ["5", "10", "15"],
    formFactor: "pos" as const,
    capabilities: ["print-receipt"] as CapabilityFlag[],
    inactivityTimeoutSeconds: null,
    nodeId: "n1",
    servers: [],
  };
}

let server: DraftServer;
let api: Record<string, ReturnType<typeof vi.fn>>;

function stubApi(overrides: Record<string, unknown> = {}) {
  server.bills.add("wo-7");
  server.bills.add("wo-new");
  return notingPersonRefusals({
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Español" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till()),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      ...zoneOffers("v1"),
      context: { ...zoneOffers("v1").context, zoneId: "zc" },
    }),
    listZoneOffers: vi.fn().mockResolvedValue(zoneOffers("v1")),
    menuState: vi.fn(() => new Promise(() => {})),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([table4, table7]),
    listZones: vi
      .fn()
      .mockResolvedValue([
        { id: "z1", name: "Comedor", displayOrder: 0, active: true, serviceMode: "table_tab" },
      ]),
    getBillBalance: vi.fn(async (workingOrderId: string) => ({
      workingOrderId,
      status: "open",
      total: "3.00",
      received: "0.00",
      reserved: "0.00",
      outstanding: "3.00",
      tips: "0.00",
      payments: [],
    })),
    getPartyBills: floorPartyBills(),
    getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      groups: [],
      ungrouped: [],
      reminder: null,
    }),
    submitGroups: vi.fn().mockRejectedValue(new Error("the table no longer sends groups inline")),
    listDrafts: server.listDrafts,
    saveDraft: server.saveDraft,
    submitDraft: server.submitDraft,
    takeOverDraft: server.takeOverDraft,
    printReceipt: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as Record<string, ReturnType<typeof vi.fn>>);
}

/** A bills read in which a new bill, `wo-check`, joins the party once dishes have been sent to a new
 * bill. */
function billsAfterSplit() {
  return floorPartyBills(undefined, (partyId) =>
    (api.moveDishes?.mock.calls ?? []).some(([, , , ask]) => ask?.partyId === partyId)
      ? ["wo-check"]
      : [],
  );
}

async function mountApp(
  overrides: Record<string, unknown> = {},
  sessionActivity?: TillApp["sessionActivity"],
  theme?: "light" | "dark",
) {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  if (overrides.previewPartyAllergy === undefined) {
    api.previewPartyAllergy = vi.fn(async (partyId: string) => {
      const shown = tableOrder(opened)?.party;
      if (shown?.id !== partyId) throw new Error("The answered party fixture is not open");
      return {
        partyId,
        snapshot: {
          answer: "none",
          guests: [],
          ticks: [],
          changedAt: null,
          changedBy: null,
          revision: shown.revision,
        },
        dishes: [],
      };
    });
  }
  const mounted = await mountWidget<TillApp>(
    "till-app",
    {
      api: api as unknown as TillApi,
      smallScreen: smallScreen === true,
      ...(sessionActivity ? { sessionActivity } : {}),
    },
    theme,
  );
  const opened = mounted.el;
  return mounted;
}

async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
    else await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function emit(source: Element, type: string, detail?: unknown): void {
  if (
    type === "change-line" &&
    typeof detail === "object" &&
    detail !== null &&
    !Object.hasOwn(detail, "expectedEdit")
  ) {
    detail = { ...detail, expectedEdit: (source as TillTableOrderScreen).billEdit };
  }
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const lock = (el: TillApp) => el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
const cardGrid = (el: TillApp) => el;
const floor = (el: TillApp) =>
  cardGrid(el)?.shadowRoot?.querySelector<TillFloorScreen>("till-floor-screen") ?? null;
const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  cardGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  null;
const banner = (el: TillApp) => appRefusal(el);
const browser = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser");
const draft = (el: TillApp) => tableOrder(el)!.draftStore!;
const rows = (el: TillApp) =>
  draft(el).lines.map((line) => `${line.product.name} ×${line.quantity}`);
const retainedCandidate = (el: TillApp) => tableOrder(el)!.retainedDraft;

async function signIn(
  el: TillApp,
  personId = "p1",
  displayName = "Ana",
  permissions: string[] = [],
): Promise<void> {
  server.personId = personId;
  server.personName = displayName;
  emit(lock(el), "logged-in", { personId, displayName, permissions });
  await flush(el);
}

async function revealFloorCard(el: TillApp, narrow: boolean): Promise<HTMLButtonElement> {
  const root = () => floor(el)!.shadowRoot!;
  if (narrow) await expect.poll(() => root().querySelector("[data-floor-job-list]")).not.toBeNull();
  const card = root().querySelector<HTMLButtonElement>("[data-table=t4]")!;
  const section = card.closest<HTMLElementTagNameMap["wt-disclosure"]>("wt-disclosure:not([open])");
  if (section) {
    await section.updateComplete;
    await userEvent.click(section.shadowRoot!.querySelector("button")!);
    await section.whenSettled();
  }
  return card;
}

async function openTable(
  el: TillApp,
  tableId = "t4",
  permissions?: string[],
): Promise<TillTableOrderScreen> {
  await flush(el);
  await signIn(el, "p1", "Ana", permissions);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el)!, "open-table", { tableId, seated: true });
  await flush(el);
  return tableOrder(el)!;
}

/** Taps a dish's tile, without waiting. */
function press(el: TillApp, name: string): void {
  [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")]
    .find((button) => button.querySelector(".name")?.textContent === name)!
    .click();
}

async function tap(el: TillApp, name: string): Promise<void> {
  press(el, name);
  await flush(el);
}

/** Ticks a row from the Order view, where its box shows; the tick starts selecting. */
async function toggle(el: TillApp, name: string): Promise<void> {
  await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
  [...tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")]
    .find((button) => button.getAttribute("aria-label")!.includes(name))!
    .click();
  await flush(el);
}

async function act(el: TillApp, kind: string): Promise<void> {
  if (kind === "fire-all") {
    await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
    for (const row of tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>(
      '[data-draft-select][aria-checked="false"]',
    ))
      row.click();
    await flush(el);
    kind = "fire-selected";
  }
  tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!.click();
  await flush(el, 6);
}

async function back(el: TillApp): Promise<void> {
  orderBackButton(tableOrder(el)!).click();
  await waitForTableExit(el);
  await flush(el);
}

const savedLines = () =>
  server.drafts.flatMap((each) =>
    each.lines.map((line) => `${line.menuItemId} ×${Number(line.quantity)}`),
  );

describe("W69 unassigned table draft", () => {
  async function opening(
    overrides: Record<string, unknown> = {},
    activity?: TillApp["sessionActivity"],
    theme?: "light" | "dark",
  ) {
    const mounted = await mountApp(
      {
        getTablesState: vi.fn().mockResolvedValue([table4, table("t9", "9", null)]),
        ...overrides,
      },
      activity,
      theme,
    );
    await openTable(mounted.el, "t9");
    return mounted;
  }
  function unloadCancelled() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  async function question(el: TillApp) {
    await flush(el);
    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await warning.updateComplete;
    return warning;
  }
  async function decide(el: TillApp, decision: "keep" | "discard") {
    emit(await question(el), "wt-unsaved-choice", { decision });
    await flush(el, 6);
  }

  it("retains carried dishes for review when the newly seated bill cannot be read", async () => {
    const { el } = await opening({
      seatTable: vi.fn(async () => {
        api.getTablesState.mockResolvedValue([
          table4,
          table("t9", "9", party({ id: "v-new", openingBillId: "wo-new", tableIds: ["t9"] })),
        ]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await tap(el, "Beer");
    await back(el);
    api.listDrafts.mockRejectedValueOnce(new TypeError("offline after seating"));
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);
    expect(tableOrder(el)!.draftStore).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(
      tableOrder(el)!.shadowRoot!.querySelector("[data-draft-candidate]")?.textContent ?? "",
    ).toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it.each([false, true])("places carried courses on seating (Drinks: %s)", async (withDrinks) => {
    const { el } = await opening({
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        courses: [
          { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
          { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
          { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
        ],
      }),
      seatTable: vi.fn(async () => {
        api.getTablesState!.mockResolvedValue([
          table4,
          table(
            "t9",
            "9",
            party({ id: "v-new", openingBillId: "wo-new", revision: 0, tableIds: ["t9"] }),
          ),
        ]);
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
    });
    await tap(el, "Flan");
    await tap(el, "Steak");
    if (withDrinks) await tap(el, "Beer");
    expect(draft(el).lines.map((line) => line.place)).toEqual(
      withDrinks ? [undefined, undefined, undefined] : [undefined, undefined],
    );
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el, 6);

    expect(draft(el).lines.map((line) => [line.product.name, line.place])).toEqual([
      ["Flan", { kind: "new", slot: withDrinks ? 2 : 1 }],
      ["Steak", withDrinks ? { kind: "new", slot: 1 } : { kind: "fire" }],
      ...(withDrinks ? [["Beer", { kind: "fire" }]] : []),
    ]);
    await back(el);
    expect(server.drafts).toHaveLength(1);
    expect(
      server.drafts[0]!.lines.map(({ menuItemId, slot, joinGroupId, afterGroupId }) => [
        menuItemId,
        slot,
        joinGroupId,
        afterGroupId,
      ]),
    ).toEqual([
      ["offer-flan", withDrinks ? 2 : 1, null, null],
      ["offer-steak", withDrinks ? 1 : 0, null, null],
      ...(withDrinks ? [["offer-beer", 0, null, null]] : []),
    ]);
  });

  it("protects memory-only lines and clears unload protection when the edit is reverted", async () => {
    const { el } = await opening();
    expect(unloadCancelled()).toBe(false);
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(unloadCancelled()).toBe(true);
    draft(el).removeLine(0);
    await flush(el);
    expect(unloadCancelled()).toBe(false);
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("retains its memory-only lines through tabs, but asks before another table replaces them", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    expect((await question(el)).open).toBe(false);
    expect(original.lines.map((line) => line.quantity)).toEqual(["1"]);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    expect((await question(el)).open).toBe(true);
    expect(unloadCancelled()).toBe(true);
    await decide(el, "keep");
    expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(tableOrder(el)).toBeNull();
    expect(server.listDrafts).not.toHaveBeenCalled();
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await decide(el, "discard");
    expect(rows(el)).toEqual([]);
    expect(server.listDrafts).toHaveBeenCalledTimes(1);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });

  it("asks before voluntary signout; Keep retains lines and Discard sends only logout", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    emit(shell(el), "logout");
    expect((await question(el)).open).toBe(true);
    await decide(el, "keep");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.logout).not.toHaveBeenCalled();
    emit(shell(el), "logout");
    await decide(el, "discard");
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
    expect(lock(el)).not.toBeNull();
    expect(original.lines).toEqual([]);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(server.submitDraft).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });

  it.each(["clean", "reverted"])("%s draft opens another table directly", async (state) => {
    const { el } = await opening();
    if (state === "reverted") {
      await tap(el, "Beer");
      draft(el).removeLine(0);
      await flush(el);
    }
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect((await question(el)).open).toBe(false);
    expect(rows(el)).toEqual([]);
    expect(server.listDrafts).toHaveBeenCalledTimes(1);
    expect(unloadCancelled()).toBe(false);
  });

  it("a refused table read after Discard keeps the memory-only draft unload-protected", async () => {
    const { el } = await opening({
      getTablesState: vi
        .fn()
        .mockResolvedValue([{ ...table4, zoneId: "z2" }, table("t9", "9", null)]),
    });
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    api.listZoneOffers!.mockRejectedValueOnce({ code: "connection.failed" });
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await decide(el, "discard");
    expect(tableOrder(el)).toBeNull();
    expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(unloadCancelled()).toBe(true);
    expect(server.listDrafts).not.toHaveBeenCalled();
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("a changed course invalidates an old replacement answer, while a display notification does not", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    const original = draft(el);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    const q = await question(el);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    original.emit("changed");
    await flush(el);
    expect(q.open).toBe(true);
    original.setLineCourse(0, "desserts");
    await flush(el);
    expect(q.open).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(original.lines[0]!.courseId).toBe("desserts");
    expect(server.listDrafts).not.toHaveBeenCalled();
    expect(tableOrder(el)).toBeNull();
    expect(unloadCancelled()).toBe(true);
  });

  it("disconnect cancels a pending table replacement and removes unload protection", async () => {
    const { el } = await opening();
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    el.remove();
    await flush(el);
    expect(q.open).toBe(false);
    expect(unloadCancelled()).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(server.listDrafts).not.toHaveBeenCalled();
  });

  it("inactivity lock clears the unassigned draft and cancels its question without waiting", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el } = await opening({}, activity as never);
    await tap(el, "Beer");
    const original = draft(el);
    emit(shell(el), "logout");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    config.onIdle();
    await flush(el);
    expect(q.open).toBe(false);
    expect(lock(el)).not.toBeNull();
    expect(original.lines).toEqual([]);
    expect(unloadCancelled()).toBe(false);
    oldDiscard.click();
    await flush(el);
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledWith();
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(server.submitDraft).not.toHaveBeenCalled();
  });

  it("party drafts still save automatically and leave without a form warning", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    expect(unloadCancelled()).toBe(false);
    await back(el);
    expect((await question(el)).open).toBe(false);
    await expect.poll(savedLines).toEqual(["offer-beer ×1"]);
    expect(unloadCancelled()).toBe(false);
  });

  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`native table replacement Escape/Keep/Discard, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el } = await opening(
              { getTill: vi.fn().mockResolvedValue({ ...till(), locale }) },
              undefined,
              theme,
            );
            await tap(el, "Beer");
            const original = draft(el);
            await back(el);
            const target = await revealFloorCard(el, width === 390);
            await userEvent.click(target);
            const q = await question(el);
            expect(q.open).toBe(true);
            const keep = q
              .shadowRoot!.querySelector("[data-choice=keep]")!
              .shadowRoot!.querySelector("button")!;
            await expect.poll(() => keep.matches(":focus")).toBe(true);
            expect(q.heading).toBe(
              locale === "en-GB"
                ? "Discard unsaved changes?"
                : "¿Descartar los cambios sin guardar?",
            );
            await commands.parkPointer();
            await expectNoA11yViolations(q);
            await page.screenshot({
              path: `__screenshots__/w69-partyless-look/${locale}-${theme}-${width}-warning.png`,
            });
            await userEvent.keyboard("{Escape}");
            await expect.poll(() => q.open).toBe(false);
            expect(original.lines.map((line) => line.product.name)).toEqual(["Beer"]);
            await expect.poll(() => target.matches(":focus")).toBe(true);
            await userEvent.click(target);
            await expect.poll(() => q.open).toBe(true);
            await userEvent.click(keep);
            await expect.poll(() => q.open).toBe(false);
            expect(server.listDrafts).not.toHaveBeenCalled();
            await page.screenshot({
              path: `__screenshots__/w69-partyless-look/${locale}-${theme}-${width}-kept.png`,
            });
            await userEvent.click(target);
            await expect.poll(() => q.open).toBe(true);
            await userEvent.click(
              q
                .shadowRoot!.querySelector("[data-choice=discard]")!
                .shadowRoot!.querySelector("button")!,
            );
            await expect.poll(() => tableOrder(el)).not.toBeNull();
            expect(rows(el)).toEqual([]);
            expect(server.listDrafts).toHaveBeenCalledTimes(1);
            expect(server.saveDraft).not.toHaveBeenCalled();
            expect(unloadCancelled()).toBe(false);
          } finally {
            cleanupWidgets();
            await page.viewport(size.width, size.height);
          }
        });
});

it("asks where a refused line edit should be made and retries with the chosen station", async () => {
  const updateOrderLine = vi
    .fn()
    .mockRejectedValueOnce({ code: "station.no_replacement" })
    .mockResolvedValueOnce({ revision: 1, party: { id: "v1", revision: 4 } });
  const askSaleDeadEnds = vi.fn().mockResolvedValue({
    sends: true,
    deadEnds: [
      {
        key: "0",
        name: "Beer",
        quantity: "2",
        stationId: "bar",
        stationName: "Upstairs bar",
        why: "switched_off",
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen", open: true }],
  });
  const { el } = await mountApp({ updateOrderLine, askSaleDeadEnds });
  const order = await openTable(el);
  emit(order, "change-line", {
    lineNo: 1,
    lineName: "Beer",
    patch: { quantity: "2" },
    revision: 0,
    saleLine: { menuItemId: "offer-beer", quantity: "2" },
  });
  await flush(el);
  expect(askSaleDeadEnds).toHaveBeenCalledWith(
    [{ menuItemId: "offer-beer", quantity: "2" }],
    "wo-4",
  );
  const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-edit-dead-ends]")!;
  expect(dialog).not.toBeNull();
  const section = dialog.querySelector<HTMLElement>("till-dead-ends-section")!;
  section.dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
  await flush(el);
  dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
  await flush(el);
  expect(updateOrderLine).toHaveBeenLastCalledWith(
    "wo-4",
    1,
    { quantity: "2", makeAt: "kitchen" },
    0,
    tableOrder(el)!.billEdit,
    undefined,
  );
});

it.each(["light", "dark"] as const)(
  "draws the refused edit's Confirm quiet like Cancel until a station is chosen, then blue (%s theme)",
  async (theme) => {
    const { el } = await mountApp(
      {
        updateOrderLine: vi.fn().mockRejectedValueOnce({ code: "station.no_replacement" }),
        askSaleDeadEnds: vi.fn().mockResolvedValue({
          sends: true,
          deadEnds: [
            {
              key: "0",
              name: "Beer",
              quantity: "2",
              stationId: "bar",
              stationName: "Upstairs bar",
              why: "switched_off",
            },
          ],
          stations: [{ id: "kitchen", name: "Kitchen", open: true }],
        }),
      },
      undefined,
      theme,
    );
    const order = await openTable(el);
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Beer",
      patch: { quantity: "2" },
      revision: 0,
      saleLine: { menuItemId: "offer-beer", quantity: "2" },
    });
    await flush(el);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-edit-dead-ends]")!;
    const confirm = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-edit-dead-ends-retry]",
    )!;
    const fill = (host: Element) =>
      getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;
    const cancelFill = fill(dialog.querySelector("[data-edit-dead-ends-cancel]")!);
    await confirm.updateComplete;
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(confirm.getAttribute("variant")).toBe("secondary");
    expect(fill(confirm)).toBe(cancelFill);
    dialog
      .querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await flush(el);
    await confirm.updateComplete;
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(confirm.getAttribute("variant")).toBe("primary");
    expect(fill(confirm)).not.toBe(cancelFill);
  },
);

describe("dead-end questions with no timely answer", () => {
  it("shows the original edit refusal after a stalled station question", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "station.no_replacement" }),
      askSaleDeadEnds: vi.fn(() => new Promise(() => {})),
    });
    const order = await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Beer",
      patch: { quantity: "2" },
      revision: 0,
      saleLine: { menuItemId: "offer-beer", quantity: "2" },
    });
    await flush(el);
    expect(api.askSaleDeadEnds).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_999);
    await flush(el);
    expect(banner(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("keeps direct Send available through a timed-out automatic check and ignores its late answer", async () => {
    let answer!: (value: unknown) => void;
    const askDraftDeadEnds = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mountApp({ askDraftDeadEnds });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    await flush(el);
    await vi.advanceTimersByTimeAsync(400);
    await flush(el);
    expect(askDraftDeadEnds).toHaveBeenCalledOnce();
    const savedId = server.drafts[0]!.lines[0]!.id;
    const screen = tableOrder(el)!;
    const send = () =>
      screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        '[data-draft-action="send-all"]',
      )!;
    expect(send().disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(2_999);
    await flush(el);
    expect(send().disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await flush(el);
    expect(send().disabled).toBe(false);
    answer({
      sends: true,
      deadEnds: [
        {
          key: savedId,
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Upstairs bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    await flush(el);
    expect(screen.shadowRoot!.querySelector("till-dead-ends-section")).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

it("saves an automatic-warning station choice on the matching live draft line", async () => {
  const askDraftDeadEnds = vi.fn(async (_partyId: string, _draftId: string, lineIds: string[]) => ({
    sends: true,
    deadEnds: [
      {
        key: lineIds[0]!,
        name: "Beer",
        quantity: "1",
        stationId: "bar",
        stationName: "Upstairs bar",
        why: "closed" as const,
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen", open: true }],
  }));
  const { el } = await mountApp({ askDraftDeadEnds });
  await openTable(el);
  await tap(el, "Beer");
  await tap(el, "Steak");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  const screen = tableOrder(el)!;
  expect(askDraftDeadEnds).toHaveBeenCalledWith(
    "v1",
    server.drafts[0]!.id,
    server.drafts[0]!.lines.map((line) => line.id),
    expect.any(Object),
  );
  expect(screen.shadowRoot!.querySelector("[data-draft-routing-warning]")).not.toBeNull();
  expect(api.submitDraft).not.toHaveBeenCalled();
  screen
    .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
    .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
  await flush(el);
  await act(el, "send-all");
  expect(api.saveDraft.mock.calls.at(-1)![1].lines[0].makeAt).toBe("kitchen");
  expect(api.submitDraft).toHaveBeenCalledOnce();
});

it("refreshes inline routing and keeps the outbox after a direct Send station refusal", async () => {
  const askDraftDeadEnds = vi
    .fn()
    .mockResolvedValueOnce({ sends: true, deadEnds: [], stations: [] })
    .mockImplementationOnce(async (_partyId: string, _draftId: string, ids: string[]) => ({
      sends: true,
      deadEnds: [
        {
          key: ids[0],
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Upstairs bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    }));
  const submitDraft = vi.fn().mockRejectedValueOnce({ code: "station.no_replacement" });
  const { el } = await mountApp({ askDraftDeadEnds, submitDraft });
  await openTable(el);
  await tap(el, "Beer");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  await act(el, "send-all");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length).toBe(2);
  await flush(el);
  expect(submitDraft).toHaveBeenCalledOnce();
  expect(askDraftDeadEnds).toHaveBeenCalledTimes(2);
  expect(tableOrder(el)!.shadowRoot!.querySelector("till-dead-ends-section")).not.toBeNull();
  expect(
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-draft-action="send-all"]',
    )!.disabled,
  ).toBe(true);
  expect(rows(el)).toEqual(["Beer ×1"]);
  expect(savedLines()).toEqual(["offer-beer ×1"]);
});

it("keeps direct Send available when the automatic station question fails", async () => {
  const askDraftDeadEnds = vi.fn().mockRejectedValue(new TypeError("offline"));
  const { el } = await mountApp({ askDraftDeadEnds });
  await openTable(el);
  await tap(el, "Beer");
  await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
  await flush(el);
  const screen = tableOrder(el)!;
  expect(screen.shadowRoot!.querySelector("till-dead-ends-section")).toBeNull();
  expect(
    screen.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-draft-action="send-all"]',
    )!.disabled,
  ).toBe(false);
  await act(el, "send-all");
  expect(api.submitDraft).toHaveBeenCalledOnce();
});

/**
 * A floor read from what the draft server holds when it is asked, and saves that answer late, so a
 * floor read made before a save lands shows no unsent-order mark.
 */
function lateSaveLiveFloor(table4Changes: Partial<TableState> = {}) {
  const save = server.saveDraft.getMockImplementation()!;
  return {
    getTablesState: vi.fn(async () =>
      [{ ...table4, ...table4Changes }, table7].map((each) => ({
        ...each,
        party: {
          ...each.party!,
          unsentDrafts: server.drafts
            .filter((one) => one.partyId === each.party!.id && one.lines.length > 0)
            .map((one) => ({
              billId: one.billId,
              billNumber: 1,
              ownerId: one.ownerId,
              ownerName: one.ownerName,
              lineCount: one.lines.length,
              savedAt: "2026-10-26T12:00:00.000Z",
            })),
        },
      })),
    ),
    saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_SAVE_MS));
      return save(...args);
    }),
  };
}

const SLOW_SAVE_MS = 30;

async function settle(el: TillApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, SLOW_SAVE_MS * 2));
  await flush(el);
}

/** Holds the next save until the returned function is called; it is then saved as the person who
 * sent it, whoever is signed in by then. */
function holdNextSave(): () => void {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  server.saveDraft.mockImplementationOnce(async (partyId, save) => {
    const sentBy = server.personId;
    await held;
    const now = server.personId;
    server.personId = sentBy;
    const saved = server.save(partyId, save);
    server.personId = now;
    return server.snapshot(saved);
  });
  return answer;
}

/** A submission that records who was signed in when it was sent. */
function submitRecordingWho(sentBy: string[], lostFirst?: (lose: () => void) => void) {
  return vi.fn(async (...args: Parameters<DraftServer["apply"]>) => {
    sentBy.push(server.personId);
    if (lostFirst !== undefined && sentBy.length === 1) {
      await new Promise<void>((resolve) => lostFirst(resolve));
      throw new TypeError("Failed to fetch");
    }
    return structuredClone(server.apply(...args));
  });
}

/** The floor's Not sent job on the table's row, then the unsent orders its details sheet draws. */
async function unsentMark(el: TillApp, tableId: string): Promise<string | undefined> {
  const row = floor(el)!.shadowRoot!.querySelector(
    `[data-job-table="${tableId}"][data-job="not-sent"]`,
  );
  if (row === null) return undefined;
  row
    .querySelector("button")!
    .dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
    );
  const sheet = () => floor(el)!.shadowRoot!.querySelector("till-table-details-sheet")?.shadowRoot;
  await vi.waitFor(() => expect(sheet()?.querySelector("[data-unsent]")).toBeTruthy());
  const unsent = [...sheet()!.querySelectorAll("[data-unsent]")].map((line) =>
    line.textContent!.trim(),
  );
  return `${row.querySelector(".floor-job-words")!.textContent!.trim()}: ${unsent.join(", ")}`;
}

beforeEach(() => {
  setLocale("en");
  server = draftServer();
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

describe("till-app: a table's draft is kept on the server", () => {
  it("keeps each bill's draft separate when switching and returning", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    expect(server.drafts.map((each) => [each.billId, each.lines.length])).toEqual([["wo-4", 1]]);
    expect(rows(el)).toEqual([]);
    await tap(el, "Steak");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);

    expect(server.drafts.map((each) => [each.billId, each.lines[0]!.menuItemId])).toEqual([
      ["wo-4", "offer-beer"],
      ["wo-check", "offer-steak"],
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("waits for the old bill's save before showing the next bill's draft", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual([]);
    expect(server.drafts[0]!.billId).toBe("wo-4");
  });

  it("retains the current bill and edits when its draft save gets no answer", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    api.saveDraft.mockRejectedValue(new TypeError("offline"));

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
    expect(api.submitDraft).not.toHaveBeenCalled();
    api.saveDraft.mockImplementation(async (partyId, save) =>
      server.snapshot(server.save(partyId, save)),
    );
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(server.drafts[0]!.billId).toBe("wo-4");
  });

  it("ignores a late draft response from the bill left behind", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.listDrafts(partyId);
    });

    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(tableOrder(el)!.draftStore).toBeNull();
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.draftStore).not.toBeNull();
    expect(rows(el)).toEqual(["Beer ×1"]);
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(banner(el)).toBeNull();
  });

  it("saves an edit made during the bill switch to the original bill", async () => {
    const { el } = await mountApp();
    const order = await openTable(el);
    await tap(el, "Beer");
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });

    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Steak");
    answer();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual([]);
    expect(
      server.drafts.map((each) => [each.billId, each.lines.map((line) => line.menuItemId)]),
    ).toEqual([["wo-4", ["offer-beer", "offer-steak"]]]);
  });

  it("saves the draft on leaving the table, and sends nothing to the kitchen", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    expect(api.saveDraft).not.toHaveBeenCalled();

    await back(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(api.submitGroups).not.toHaveBeenCalled();
    expect(tableOrder(el)).toBeNull();
  });

  it("shows Table 4 on the floor with an unsent-order mark once the save has landed", async () => {
    const { el } = await mountApp(lateSaveLiveFloor());
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");

    await back(el);
    await settle(el);

    expect(await unsentMark(el, "t4")).toBe("Not sent: Bill 1 · Your unsent order: 2 items");
    expect(await unsentMark(el, "t7")).toBeUndefined();
  });

  it("shows the mark when the Order tab is left for the floor, once the save has landed", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor(),
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    await openTable(el);
    await tap(el, "Flan");

    emit(shell(el), "screen-select", { screen: "floor" });
    await settle(el);

    expect(await unsentMark(el, "t4")).toBe("Not sent: Bill 1 · Your unsent order: 1 item");
  });

  it("reopens the person's unsent dishes on a second bill from the table's Not sent row", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor(),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await settle(el);
    expect(server.drafts.map(({ billId, lines }) => [billId, lines.length])).toEqual([
      ["wo-check", 1],
    ]);

    floor(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-job-table="t4"][data-job="not-sent"] button')!
      .click();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("reopens the person's unsent dishes on a second bill when a late dish leads the table's row", async () => {
    const { el } = await mountApp({
      ...lateSaveLiveFloor({ timingBand: "overdue" }),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await settle(el);
    const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-job-table="t4"]')!;
    expect(row.dataset["job"]).toBe("overdue");
    expect(row.querySelector('.floor-job-marks wt-icon[name="floor-unsent"]')).not.toBeNull();

    row.querySelector<HTMLElement>("button.floor-job-open")!.click();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  /** A 1024 px till whose table 4 holds the signed-in person's Beer, unsent, on a second bill. */
  async function wideFloorWithUnsentSecondBill(placed: boolean, table4: Partial<TableState> = {}) {
    await page.viewport(1024, 768);
    const { el } = await mountApp({
      ...lateSaveLiveFloor({
        ...table4,
        today: {
          placement: placed
            ? { x: 1, y: 1, width: 2, height: 2, shape: "round", rotation: 0 }
            : null,
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      }),
      listZones: vi.fn().mockResolvedValue([
        {
          id: "z1",
          name: "Comedor",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
          hasPlan: true,
        },
      ]),
      getPartyBills: floorPartyBills(undefined, () => ["wo-check"]),
    });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await tap(el, "Beer");
    await back(el);
    await settle(el);
    expect(floor(el)!.wideFloor).toBe(true);
    return el;
  }

  async function openFromDetailsSheet(el: TillApp): Promise<void> {
    await flush(el);
    const sheet = floor(el)!.shadowRoot!.querySelector("till-table-details-sheet")!;
    await sheet.updateComplete;
    sheet.shadowRoot!.querySelector<HTMLElement>("wt-button.table-menu-primary")!.click();
    await flush(el);
  }

  it("reopens the person's unsent dishes on a second bill from a Map tap on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(true);

      emit(floor(el)!.shadowRoot!.querySelector("wt-floor-map")!, "wt-table-tap", {
        tableId: "t4",
      });
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a held table's Open the order on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(true);

      emit(floor(el)!.shadowRoot!.querySelector("wt-floor-map")!, "wt-table-details", {
        tableId: "t4",
      });
      await openFromDetailsSheet(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a tray table's tap on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(false);

      floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-tray-table="t4"]')!.click();
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("reopens the person's unsent dishes on a second bill from a held tray table's Open the order on a 1024 px till", async () => {
    try {
      const el = await wideFloorWithUnsentSecondBill(false);

      floor(el)!
        .shadowRoot!.querySelector('[data-tray-table="t4"]')!
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
      await openFromDetailsSheet(el);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(rows(el)).toEqual(["Beer ×1"]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  const barItems = [{ lineId: "lager", quantity: "1.000" }];
  const readyAtBar: Partial<TableState> = {
    readyToServe: 1,
    signals: [
      {
        kind: "ready",
        byStation: [
          {
            stationId: "bar",
            stationName: "Bar",
            count: 1,
            oldestReadyAt: null,
            readyWarningAfterMinutes: 3,
            collection: {
              dishes: [{ name: "Lager", quantity: "1.000" }],
              items: barItems,
              stationItems: barItems,
            },
          },
        ],
      },
    ],
  };

  it.each(["tap", "hold"] as const)(
    "reopens the person's unsent dishes on a second bill from a %s on the table's To collect row on a 1024 px till",
    async (press) => {
      try {
        const el = await wideFloorWithUnsentSecondBill(true, readyAtBar);

        const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>(
          '[data-job="ready"][data-job-table="t4"] button',
        )!;
        if (press === "tap") {
          row.click();
          await flush(el);
        } else {
          row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
          await openFromDetailsSheet(el);
        }

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(rows(el)).toEqual(["Beer ×1"]);
      } finally {
        await page.viewport(...DEFAULT_FRAME);
      }
    },
  );

  it.each(["tap", "hold"] as const)(
    "reopens the person's unsent dishes on a second bill from a %s on the table's row on its station's To collect screen on a 1024 px till",
    async (press) => {
      try {
        const el = await wideFloorWithUnsentSecondBill(true, readyAtBar);
        const zones = page.getByRole("button", { name: "Comedor", exact: true });
        await zones.click();
        await slidIn(actionSheetPart(zones.element().getRootNode() as ShadowRoot));
        await page.getByRole("menuitemradio", { name: /^Bar Collect/ }).click();
        await flush(el);

        const row = floor(el)!.shadowRoot!.querySelector<HTMLElement>(
          '.station-collection [data-job="ready"][data-job-table="t4"] button',
        )!;
        if (press === "tap") {
          row.click();
          await flush(el);
        } else {
          row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
          await openFromDetailsSheet(el);
        }

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(rows(el)).toEqual(["Beer ×1"]);
      } finally {
        await page.viewport(...DEFAULT_FRAME);
      }
    },
  );

  it("restores the draft from the server on coming back to the table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(api.listDrafts).toHaveBeenLastCalledWith("v1", expect.anything());
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("restores the draft after the till is reloaded", async () => {
    const first = await mountApp();
    await openTable(first.el);
    await tap(first.el, "Beer");
    await tap(first.el, "Flan");
    await back(first.el);
    cleanupWidgets();
    const saves = server.saveDraft.mock.calls.length;

    const { el } = await mountApp();
    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(server.saveDraft.mock.calls.length).toBe(saves);
  });

  it("saves three taps on Beer as one line, Beer ×3, in one save once the taps stop", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×3"]);

    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-beer ×3"]);
    await back(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("saves the draft before opening another table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    await tap(el, "Steak");

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(server.drafts.map((each) => [each.partyId, each.lines.length])).toEqual([
      ["v1", 1],
      ["v7", 1],
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("saves the draft when the Order tab is left for the floor", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    await openTable(el);
    await tap(el, "Flan");

    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    expect(savedLines()).toEqual(["offer-flan ×1"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it.each(["counter", "floor"])("asks before leaving a staged line for %s", async (destination) => {
    const handheld = destination === "floor";
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: handheld,
    });
    const order = await openTable(el);
    await tap(el, "Beer");
    const store = draft(el);
    const picker = await openDraftLine(order, 0);
    await picker.shadowRoot!.querySelector<WtInput>('[data-test="line-note"]')!.updateComplete;
    const note = lineNoteBox(picker);
    await userEvent.fill(note, "No onions");
    await picker.updateComplete;
    const bar = shell(el) as import("./widgets/till-shell.js").TillShell;
    const leave = () => {
      if (handheld) orderBackButton(order).click();
      else emit(bar, "screen-select", { screen: "counter", counterFloor: true });
    };
    leave();
    await flush(el);
    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await warning.updateComplete;
    expect(warning.open).toBe(true);
    expect(bar.activeScreen).not.toBe(destination);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el);
    expect(tableOrder(el)).toBe(order);
    expect(draft(el)).toBe(store);
    expect(note.value).toBe("No onions");
    expect(store.lines.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
      ["Beer", "1", undefined],
    ]);
    leave();
    await flush(el);
    expect(warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await waitForTableExit(el);
    await flush(el, 6);
    expect(bar.activeScreen).toBe(destination);
    expect(tableOrder(el)).toBeNull();
    expect(store.lines.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
      ["Beer", "1", undefined],
    ]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("saves a line’s course override with the draft", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Flan");
    const order = tableOrder(el)!;
    order.draftStore!.setLineCourse(
      0,
      "mains",
      order.courses.find(({ id }) => id === "mains"),
    );
    await flush(el);
    await back(el);

    expect(server.drafts[0]!.lines.map((line) => line.courseId)).toEqual(["mains"]);
  });

  it("keeps unsent dishes on their original bill when a sent dish moves to a new bill", async () => {
    const { el } = await mountApp({
      getPartyBills: billsAfterSplit(),
      moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          {
            id: "line-1",
            groupId: null,
            lineNo: 1,
            productId: "product-offer-beer",
            quantity: "1.000",
            unitPriceGross: "5.00",
            servedAt: null,
            courseId: null,
            sentAt: null,
            firedAt: null,
            state: null,
            note: null,
            listId: null,
            menuItemId: null,
            parentProductId: null,
          },
        ],
        revision: 0,
      }),
    });
    const order = await openTable(el);
    await tap(el, "Beer");
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(browser(el)).not.toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-action]")).not.toBeNull();
    expect(rows(el)).toEqual([]);
    expect(server.drafts.map((each) => [each.billId, each.lines[0]!.menuItemId])).toEqual([
      ["wo-4", "offer-beer"],
    ]);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

/** The bills and drafts reads of a server where table 7's party holds `wo-7` and the bill on screen,
 * `wo-4`, belongs to Ana's party `v1` and, once relocated, to `v9`: each party's drafts read answers
 * the editor state of that party's own bills only. */
function relocatedBillReads() {
  const billsOf = (partyId: string) =>
    partyId === "v7"
      ? [partyBillOf("v7", "wo-7")]
      : partyId === "v1" || partyId === "v9"
        ? [partyBillOf(partyId, "wo-4")]
        : [];
  return {
    getPartyBills: vi.fn(async (partyId: string) => billsOf(partyId)),
    listDrafts: vi.fn(async (...args: Parameters<DraftServer["listDrafts"]>) => {
      const answer = await server.listDrafts(...args);
      const own = new Set(billsOf(args[0]).map((bill) => bill.workingOrderId));
      return { ...answer, billEdits: answer.billEdits.filter((edit) => own.has(edit.billId)) };
    }),
  };
}

describe("till-app: an order that moves to another party", () => {
  it("retains local edits without saving to the old party, then reads the relocated bill", async () => {
    const { el } = await mountApp({
      ...relocatedBillReads(),
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    await openTable(el);
    server.save("v9", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await tap(el, "Beer");
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "v9", revision: 1, tableIds: ["t4", "t7"] })),
      table7,
    ]);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t7" });
    await flush(el, 6);

    expect(server.drafts.map((each) => [each.partyId, each.lines.length])).toEqual([["v9", 1]]);
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.listDrafts).toHaveBeenLastCalledWith("v9", expect.anything());
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(retainedCandidate(el)).toMatchObject({ personId: "p1", partyId: "v1", billId: "wo-4" });
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });
});

describe("till-app: signing out with a draft", () => {
  it("shows the box-update bar instead of reloading while the draft's earlier save is still out", async () => {
    const answer = holdNextSave();
    const reload = vi.fn();
    const { el } = await mountApp();
    el.reload = reload;
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).not.toHaveBeenCalled();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
    answer();
    await flush(el);
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it("shows the box-update bar instead of reloading while a sent order still waits for the server after an idle sign-out", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const reload = vi.fn();
    const submitDraft = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp({ submitDraft }, activity as never);
    el.reload = reload;
    await openTable(el);
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(submitDraft).toHaveBeenCalledOnce();

    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el, 6);
    expect(api.logout).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")).not.toBeNull();
  });

  it("reloads only once the earlier save is answered, when Reload was pressed while it was out", async () => {
    const answer = holdNextSave();
    const reload = vi.fn();
    const { el } = await mountApp();
    el.reload = reload;
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    emit(tableOrder(el)!, "logout");
    await flush(el);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    await userEvent.click(
      el
        .shadowRoot!.querySelector("wt-banner[data-test=update-bar]")!
        .shadowRoot!.querySelector("wt-button")!
        .shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    answer();
    await flush(el);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("ends the session without starting a save and retains its person's local candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");

    emit(tableOrder(el)!, "logout");
    await flush(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.logout).toHaveBeenCalledOnce();
    expect(lock(el)).not.toBeNull();
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("never sends one person's queued save after another has signed in", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const sentBy = server.personId;
      await new Promise<void>((resolve) => (answer = resolve));
      const now = server.personId;
      server.personId = sentBy;
      const saved = server.save(partyId, save);
      server.personId = now;
      return server.snapshot(saved);
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts.map((each) => [each.ownerId, each.lines.length])).toEqual([["p1", 1]]);
    // Sam's session is live now: ending Ana's would end his.
    expect(api.logout).not.toHaveBeenCalled();
  });
});

describe("till-app: switching the device's profile with a table order open", () => {
  const profiles = {
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      profileId: "pr-counter",
      approvedProfiles: [
        { id: "pr-counter", name: "Counter till" },
        { id: "pr-bar", name: "Bar till" },
      ],
    }),
  };
  const profileDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillProfileDialog>("till-profile-dialog");

  async function askToSwitch(el: TillApp): Promise<void> {
    emit(shell(el), "open-profile");
    await flush(el);
    emit(profileDialog(el)!, "profile-switch", { profileId: "pr-bar" });
    await flush(el, 6);
  }

  function switchStub() {
    return vi.fn().mockResolvedValue({
      activeProfileId: "pr-bar",
    });
  }

  it("sends no switch, and keeps the line, when the draft's last change cannot be saved", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("draft_unsaved");
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });

  it("saves a change still waiting to be saved before the switch is sent", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({ ...profiles, switchDeviceProfile });
    await openTable(el);
    press(el, "Beer");

    await askToSwitch(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(switchDeviceProfile).toHaveBeenCalledOnce();
    expect(api.saveDraft.mock.invocationCallOrder[0]!).toBeLessThan(
      switchDeviceProfile.mock.invocationCallOrder[0]!,
    );
    expect(savedLines()).toHaveLength(1);
  });

  it("holds the dialog open over the screen until the order's draft is opened again, so no edit lands in the draft being replaced", async () => {
    let answerTill: (value: unknown) => void = () => {};
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      getTill: vi
        .fn()
        .mockResolvedValueOnce(till())
        .mockImplementationOnce(() => new Promise((resolve) => (answerTill = resolve))),
    });
    await openTable(el);

    await askToSwitch(el);

    expect(switchDeviceProfile).toHaveBeenCalledOnce();
    const dialog = profileDialog(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.busy).toBe(true);
    const native = dialog!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(native.matches(":modal")).toBe(true);

    answerTill(till());
    await flush(el, 6);

    expect(profileDialog(el)).toBeNull();
  });

  it("keeps the dialog open over the screen when Escape is pressed while the switch is out", async () => {
    let answerTill: (value: unknown) => void = () => {};
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile: switchStub(),
      getTill: vi
        .fn()
        .mockResolvedValueOnce(till())
        .mockImplementationOnce(() => new Promise((resolve) => (answerTill = resolve))),
    });
    await openTable(el);
    await askToSwitch(el);
    const dialog = profileDialog(el)!;
    const native = dialog
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(native.matches(":modal")).toBe(true);

    await userEvent.keyboard("{Escape}");
    await flush(el);

    expect(dialog.busy).toBe(true);
    expect(native.matches(":modal")).toBe(true);

    answerTill(till());
    await flush(el, 6);

    expect(profileDialog(el)).toBeNull();
  });

  it("says the order's change was refused and replaced, not that it could not be saved, when the switch's save is refused", async () => {
    const switchDeviceProfile = switchStub();
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
        code: "draft.out_of_date",
        status: 409,
      }),
    });
    await openTable(el);
    press(el, "Beer");

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("draft_replaced");
    expect(rows(el)).toEqual([]);
  });

  describe("with another person holding the bill", () => {
    /** Alex's draft on Table 4, saved straight into the server from another till. */
    function alexHoldsTheBill(): void {
      const [signedIn, name] = [server.personId, server.personName];
      server.personId = "p-alex";
      server.personName = "Alex";
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: [
          {
            slot: 0,
            joinGroupId: null,
            afterGroupId: null,
            menuItemId: "offer-steak",
            variantId: null,
            menuVersionId: "v1",
            options: [],
            extras: [],
            note: null,
            quantity: "1",
            courseId: null,
            noMerge: false,
          },
        ],
      });
      server.personId = signedIn;
      server.personName = name;
    }

    it("switches when the person is only viewing the other person's draft, having nothing of their own to lose", async () => {
      const switchDeviceProfile = switchStub();
      alexHoldsTheBill();
      const { el } = await mountApp({ ...profiles, switchDeviceProfile });
      await openTable(el);

      await askToSwitch(el);

      expect(profileDialog(el)?.notice ?? null).toBeNull();
      expect(switchDeviceProfile).toHaveBeenCalledOnce();
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(profileDialog(el)).toBeNull();
    });

    it("sends no switch, and says so, when the person has an edit of their own waiting and the same refusal comes back", async () => {
      const switchDeviceProfile = switchStub();
      const { el } = await mountApp({
        ...profiles,
        switchDeviceProfile,
        saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
          code: "draft.taken_over",
          status: 409,
          ownerName: "Alex",
        }),
      });
      await openTable(el);
      press(el, "Beer");

      await askToSwitch(el);

      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(switchDeviceProfile).not.toHaveBeenCalled();
      expect(profileDialog(el)!.notice).toBe("draft_replaced");
      expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    });
  });

  it("refuses to switch while an order with no party holds lines, which are never saved", async () => {
    const switchDeviceProfile = switchStub();
    const unseated = table("t9", "9", null);
    const { el } = await mountApp({
      ...profiles,
      switchDeviceProfile,
      getTablesState: vi.fn().mockResolvedValue([table4, table7, unseated]),
    });
    await openTable(el, "t9");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×1"]);

    await askToSwitch(el);

    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("order_open");
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a save the server refuses", () => {
  it("shows the draft another device saved, says so, and does not save over it", async () => {
    const { el } = await mountApp();
    await openTable(el);
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-steak",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "2",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await tap(el, "Beer");

    await back(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(savedLines()).toEqual(["offer-steak ×2"]);
    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Steak ×2"]);
  });

  it("re-reads the drafts after a save refused as taken over, and says who took it and that the change was not saved", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
        code: "draft.taken_over",
        status: 409,
        ownerId: "p2",
        ownerName: "Sam",
      }),
    });
    await openTable(el);
    const reads = api.listDrafts.mock.calls.length;
    await tap(el, "Beer");

    await back(el);

    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(
      "Sam has taken over this order. Your last change was not saved.",
    );
  });

  it("says a closed party in its own words", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("says a full disk in its own words", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(codeMessage("storage.disk_full"));
  });

  it.each(["en-GB", "es-ES"])(
    "says a save refused while the start's time is unconfirmed can't be recorded (%s)",
    async (locale) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), locale }),
        saveDraft: vi.fn().mockRejectedValue({ code: "clock.unconfirmed", status: 409 }),
      });
      expect(currentLocale()).toBe(locale);
      await openTable(el);
      await tap(el, "Beer");

      await back(el);

      expect(banner(el)!.textContent).toContain(codeMessage("clock.unconfirmed", locale));
      expect(banner(el)!.textContent).not.toContain(codeMessage("server.internal", locale));
    },
  );

  it("says nothing when the session had already ended", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.required", status: 401 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)).toBeNull();
  });
});

describe("till-app: sending the draft", () => {
  describe("per-group draft destinations", () => {
    const held = (id: string, position: number): OrderGroup => ({
      id,
      position,
      displayNumber: position,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      courseIds: [],
      lineIds: [],
      summary: "1 × Fish",
    });
    const destinations = [held("g-mains", 1), held("g-desserts", 2)];

    async function arranged(overrides: Record<string, unknown> = {}) {
      const { el } = await mountApp({
        listGroups: vi
          .fn()
          .mockResolvedValue({ revision: 3, groups: destinations, printProblems: [] }),
        ...overrides,
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Steak");
      await tap(el, "Flan");
      const store = draft(el);
      store.setLinePlaces([0], { kind: "join", groupId: "g-mains" });
      store.setLinePlaces([1], { kind: "new", slot: 2, afterGroupId: "g-mains" });
      store.setLinePlaces([2], { kind: "join", groupId: "g-desserts" });
      const detail = {
        groups: [
          { release: "hold", lineIndexes: [2], joinGroupId: "g-desserts" },
          { release: "hold", lineIndexes: [0], joinGroupId: "g-mains" },
          { release: "hold", lineIndexes: [1], afterGroupId: "g-mains" },
        ],
        store,
        sent: [...store.lines],
        draft: { laterAddition: true },
      };
      return { el, store, detail };
    }

    it("sends each join and anchor with the saved ids of its own lines", async () => {
      const { el, detail } = await arranged();
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(api.submitDraft).toHaveBeenCalledOnce());
      await flush(el, 6);

      expect(api.submitDraft.mock.calls[0]![2]).toEqual({
        dining: "eat_in",
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        draftRevision: 1,
        expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        groups: [
          { release: "hold", lineIds: ["line-4"], joinGroupId: "g-desserts" },
          { release: "hold", lineIds: ["line-2"], joinGroupId: "g-mains" },
          { release: "hold", lineIds: ["line-3"], afterGroupId: "g-mains" },
        ],
      });
      expect(server.drafts).toEqual([]);
    });

    it("starts only one per-group send when the event is delivered twice before either save", async () => {
      const { el, detail } = await arranged();
      const screen = tableOrder(el)!;
      emit(screen, "submit-draft", detail);
      emit(screen, "submit-draft", detail);
      await vi.waitFor(() => expect(server.drafts).toEqual([]));
      await flush(el, 6);

      expect(api.submitDraft).toHaveBeenCalledOnce();
    });

    it("allows a Fire request with no group target when group reads failed", async () => {
      const { el, store, detail } = await arranged({
        listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      emit(tableOrder(el)!, "submit-draft", {
        ...detail,
        groups: [{ release: "fire", lineIndexes: [0] }],
        sent: [store.lines[1]!],
      });
      await vi.waitFor(() => expect(store.lineCount).toBe(2));

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "fire", lineIds: ["line-3"] },
      ]);
      expect(savedLines()).toEqual(["offer-beer ×1", "offer-flan ×1"]);
    });

    it("retains unselected rows and their manual placement after a partial send", async () => {
      const { el, store, detail } = await arranged();
      const beer = store.lines[0]!;
      const flan = store.lines[2]!;
      emit(tableOrder(el)!, "submit-draft", {
        ...detail,
        groups: [{ release: "hold", lineIndexes: [0], afterGroupId: "g-desserts" }],
        sent: [store.lines[1]!],
      });
      await vi.waitFor(() => expect(store.lineCount).toBe(2));

      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "hold", lineIds: ["line-3"], afterGroupId: "g-desserts" },
      ]);
      expect(store.lines).toEqual([beer, flan]);
      expect(store.lines[0]).toBe(beer);
      expect(store.lines[1]).toBe(flan);
      expect(server.drafts[0]!.lines.map((line) => line.joinGroupId)).toEqual([
        "g-mains",
        "g-desserts",
      ]);
    });

    it("keeps the entire arrangement on a non-target refusal", async () => {
      const { el, store, detail } = await arranged({
        submitDraft: vi.fn().mockRejectedValue({ code: "station.not_found", status: 404 }),
      });
      const before = [...store.lines];
      const places = structuredClone(before.map((line) => line.place));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent).toContain(codeMessage("station.not_found")),
      );

      expect(store.lines).toEqual(before);
      expect(store.lines.map((line) => line.place)).toEqual(places);
      expect(savedLines()).toEqual(["offer-beer ×1", "offer-steak ×1", "offer-flan ×1"]);
      expect(api.submitDraft).toHaveBeenCalledOnce();
    });

    it.each(["joinGroupId", "afterGroupId"] as const)(
      "sends nothing when a per-group %s names unread groups",
      async (target) => {
        const { el, store, detail } = await arranged({
          listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        });
        emit(tableOrder(el)!, "submit-draft", {
          ...detail,
          groups: [{ release: "hold", lineIndexes: [0], [target]: "g-mains" }],
          sent: [store.lines[0]!],
        });
        await flush(el, 6);
        expect(api.submitDraft).not.toHaveBeenCalled();
        expect(banner(el)?.textContent ?? "").toContain(t("table.error"));
        expect(store.lineCount).toBe(3);
      },
    );
  });

  describe("A773 raced draft targets", () => {
    const MAINS_CHANGED = "Mains changed. The affected dishes have been re-arranged.";
    const mains: OrderGroup = {
      id: "held-mains",
      position: 1,
      displayNumber: 7,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      courseIds: ["mains"],
      lineIds: [],
      summary: "1 × Fish",
    };
    const desserts: OrderGroup = {
      ...mains,
      id: "held-desserts",
      position: 2,
      displayNumber: 9,
      courseIds: ["desserts"],
      summary: "1 × Flan",
    };
    const current = {
      revision: 4,
      nextDisplayNumber: 10,
      groups: [],
      ungrouped: [],
      retainedCourses: [],
      hasGroups: true,
      reminder: null,
    };

    async function raced(
      when: "save" | "submit" | "party",
      overrides: Record<string, unknown> = {},
      gone: readonly OrderGroup[] = [mains],
    ) {
      const listGroups = vi
        .fn()
        .mockResolvedValue({ revision: 3, groups: [...gone, desserts], printProblems: [] });
      const { el } = await mountApp({
        listGroups,
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        getTill: vi.fn().mockResolvedValue({
          ...till(),
          courses: [
            { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
            { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
            { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
          ],
        }),
        ...overrides,
      });
      await openTable(el);
      await tap(el, "Steak");
      await tap(el, "Beer");
      await tap(el, "Flan");
      const store = draft(el);
      store.setLinePlaces([0], { kind: "join", groupId: mains.id });
      store.setLinePlaces([1], { kind: "new", slot: 4, afterGroupId: mains.id });
      store.setLinePlaces([2], { kind: "new", slot: 8, afterGroupId: desserts.id });
      const before = [...store.lines];
      const refuse = () => {
        listGroups.mockResolvedValue({
          revision: 4,
          groups: [
            ...gone.map((group) => ({
              ...group,
              state: "fired",
              firedAt: "2026-10-17T12:00:00.000Z",
            })),
            desserts,
          ],
          printProblems: [],
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw {
          code: when === "party" ? "party.out_of_date" : "group.not_held",
          status: 409,
          groupId: mains.id,
          partyId: "v1",
        };
      };
      if (when === "save") api.saveDraft!.mockImplementationOnce(refuse);
      else api.submitDraft!.mockImplementationOnce(refuse);
      const detail = {
        groups: [
          { release: "hold", lineIndexes: [0], joinGroupId: mains.id },
          { release: "hold", lineIndexes: [1], afterGroupId: mains.id },
          { release: "hold", lineIndexes: [2], afterGroupId: desserts.id },
        ],
        store,
        sent: [...store.lines],
      };
      return { el, store, before, detail, listGroups };
    }

    it.each(["save", "submit", "party"] as const)(
      "re-places only invalid joins and anchors after a %s refusal and waits for another press",
      async (when) => {
        const { el, store, before, detail } = await raced(when);
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() =>
          expect(store.lines.map((line) => line.place)).toEqual([
            { kind: "fire" },
            { kind: "fire" },
            { kind: "new", slot: 8, afterGroupId: "held-desserts" },
          ]),
        );
        await vi.waitFor(() =>
          expect(
            server.drafts[0]!.lines.map((line) => [line.slot, line.joinGroupId, line.afterGroupId]),
          ).toEqual([
            [0, null, null],
            [0, null, null],
            [8, null, "held-desserts"],
          ]),
        );
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(api.submitDraft).toHaveBeenCalledTimes(when === "save" ? 0 : 1);
        expect(tableOrder(el)!.orderId).toBe("wo-4");
        expect(tableOrder(el)!.party!.revision).toBe(4);
        expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED);
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledTimes(when === "save" ? 0 : 1);
      },
    );

    const second: OrderGroup = { ...mains, id: "held-second", displayNumber: 8 };
    it.each([
      ["one course for two groups of it", "en", [mains, second], "Mains changed."],
      [
        "a course no longer on the menu",
        "en",
        [{ ...mains, courseIds: ["mains", "old-starters"] }],
        "Old starters, Mains changed.",
      ],
      ["a number when no course is known", "en", [{ ...mains, courseIds: [] }], "Group 7 changed."],
      ["the courses in Spanish", "es", [mains, second], "Cambios en Mains."],
    ])("names %s in the notice after a refused Send", async (_case, locale, gone, says) => {
      const read = vi.fn().mockResolvedValue({
        ...current,
        retainedCourses: [
          { id: "old-starters", name: "Old starters", displayOrder: 0, fireNowZoneIds: [] },
        ],
      });
      const { el, store, detail } = await raced("submit", { readCurrentOrders: read }, gone);
      store.setLinePlaces([1], { kind: "new", slot: 4, afterGroupId: gone.at(-1)!.id });
      read.mockResolvedValue(current);
      setLocale(locale);
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent?.trim()).toBe(
          `${says} ${t("table.draft_replaced_groups").split(". ")[1]}`,
        ),
      );
    });

    it("names no course for a group this till never read", async () => {
      const { el, store, detail } = await raced("submit");
      store.setLinePlaces([0, 1], { kind: "join", groupId: "held-unread" });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() =>
        expect(banner(el)?.textContent?.trim()).toBe(
          "Held changed. The affected dishes have been re-arranged.",
        ),
      );
    });

    it("a course-place repair saved after a newer party read keeps that party and its orders", async () => {
      const { el, store, detail } = await raced("submit");
      let release!: () => void;
      let repairing = false;
      const saved = new Promise<void>((resolve) => (release = resolve));
      const save = server.saveDraft.getMockImplementation()!;
      api
        .saveDraft!.mockImplementationOnce(save)
        .mockImplementationOnce(async (...args: Parameters<TillApi["saveDraft"]>) => {
          repairing = true;
          await saved;
          return save(args[0], args[1]);
        });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(repairing).toBe(true));
      api.setPartyName = vi.fn().mockResolvedValue({ revision: 5 });
      api.getTablesState!.mockResolvedValue([
        { ...table4, party: { ...table4.party!, revision: 5, name: "Lunch" } },
        table7,
      ]);
      api.listGroups!.mockResolvedValue({ revision: 5, groups: [], printProblems: [] });
      api.readCurrentOrders!.mockResolvedValue({ ...current, revision: 5, nextDisplayNumber: 12 });
      emit(tableOrder(el)!, "name-party", { name: "Lunch" });
      await vi.waitFor(() => expect(tableOrder(el)!.party?.revision).toBe(5));
      await vi.waitFor(() => expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12));
      release();
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(tableOrder(el)!.party?.revision).toBe(5);
      expect(tableOrder(el)!.party?.name).toBe("Lunch");
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
      expect(tableOrder(el)!.groups).toEqual([]);
    });

    it("shows the printing problems the recovery read with the groups", async () => {
      const problems: PrintProblem[] = [
        {
          workingOrderId: "wo-4",
          stationId: "st-1",
          stationName: "Cocina",
          printerIds: ["p-kitchen"],
          lineIds: [],
          since: "2026-09-27T10:00:00Z",
        },
      ];
      const { el, store, detail, listGroups } = await raced("submit");
      expect(tableOrder(el)!.printProblems).toEqual([]);
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        listGroups.mockResolvedValue({
          revision: 4,
          groups: [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts],
          printProblems: problems,
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(tableOrder(el)!.printProblems).toEqual(problems);
    });

    it("keeps a printing problem a newer read found when the recovery's groups read answers later", async () => {
      const problems: PrintProblem[] = [
        {
          workingOrderId: "wo-4",
          stationId: "st-1",
          stationName: "Cocina",
          printerIds: ["p-kitchen"],
          lineIds: [],
          since: "2026-09-27T10:00:00Z",
        },
      ];
      const reprintOrder = vi.fn().mockResolvedValue(undefined);
      const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
      const groups = [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts];
      let finishOlder!: () => void;
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        listGroups
          .mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                finishOlder = () => resolve({ revision: 4, groups, printProblems: [] });
              }),
          )
          .mockResolvedValue({ revision: 4, groups, printProblems: problems });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
      emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
      await vi.waitFor(() => expect(tableOrder(el)!.printProblems).toEqual(problems));
      finishOlder();
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      await flush(el, 6);
      expect(reprintOrder).toHaveBeenCalledOnce();
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 2);
      expect(tableOrder(el)!.printProblems).toEqual(problems);
    });

    it("keeps the groups and current orders the recovery read when an older read answers later", async () => {
      const reprintOrder = vi.fn().mockResolvedValue(undefined);
      const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
      let finishOlder!: () => void;
      listGroups.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOlder = () =>
              resolve({ revision: 3, groups: [mains, desserts], printProblems: [] });
          }),
      );
      api.readCurrentOrders!.mockResolvedValueOnce({ ...current, nextDisplayNumber: 3 });
      const groupReads = listGroups.mock.calls.length;
      emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
      await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
      api.readCurrentOrders!.mockResolvedValue({ ...current, nextDisplayNumber: 12 });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      const recovered = [
        { ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" },
        desserts,
      ];
      expect(tableOrder(el)!.groups).toEqual(recovered);
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
      finishOlder();
      await flush(el, 6);
      expect(reprintOrder).toHaveBeenCalledOnce();
      expect(listGroups).toHaveBeenCalledTimes(groupReads + 2);
      expect(tableOrder(el)!.groups).toEqual(recovered);
      expect(tableOrder(el)!.currentOrders?.nextDisplayNumber).toBe(12);
    });

    it.each([
      ["whose groups read fails", "submit"],
      ["that finds every target still held", "save"],
    ] as const)(
      "shows a printing problem an older read answers after a recovery %s",
      async (_ending, refused) => {
        const problems: PrintProblem[] = [
          {
            workingOrderId: "wo-4",
            stationId: "st-1",
            stationName: "Cocina",
            printerIds: ["p-kitchen"],
            lineIds: [],
            since: "2026-09-27T10:00:00Z",
          },
        ];
        const reprintOrder = vi.fn().mockResolvedValue(undefined);
        const { el, store, detail, listGroups } = await raced("submit", { reprintOrder });
        let finishOlder!: () => void;
        listGroups.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishOlder = () =>
                resolve({ revision: 3, groups: [mains, desserts], printProblems: problems });
            }),
        );
        emit(tableOrder(el)!, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
        await vi.waitFor(() => expect(finishOlder).toBeTypeOf("function"));
        const groupReads = listGroups.mock.calls.length;
        const refusal = { code: "group.not_held", status: 409, groupId: mains.id };
        if (refused === "submit") {
          listGroups.mockRejectedValueOnce(new Error("offline"));
          api.submitDraft!.mockReset().mockImplementationOnce(() => {
            throw refusal;
          });
        } else {
          store.setLinePlaces([1], { kind: "new", slot: 5, afterGroupId: mains.id });
          api.saveDraft!.mockImplementationOnce(() => {
            throw refusal;
          });
        }
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await vi.waitFor(() => expect(listGroups).toHaveBeenCalledTimes(groupReads + 1));
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledTimes(refused === "submit" ? 1 : 0);
        expect(tableOrder(el)!.printProblems).toEqual([]);
        finishOlder();
        await vi.waitFor(() => expect(tableOrder(el)!.printProblems).toEqual(problems));
      },
    );

    it("keeps the Floor on the repair's newer floor when a floor read started before it answers last", async () => {
      const { el, detail, store } = await raced("submit");
      let answerOlder!: (tables: TableState[]) => void;
      api.getTablesState!.mockImplementationOnce(
        () => new Promise((resolve) => (answerOlder = resolve)),
      );
      const reads = api.getTablesState!.mock.calls.length;
      emit(floor(el)!, "floor-refresh", { poll: true });
      await flush(el);
      expect(api.getTablesState!.mock.calls.length).toBe(reads + 1);

      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await vi.waitFor(() => expect(banner(el)?.textContent?.trim()).toBe(MAINS_CHANGED));
      expect(api.getTablesState!.mock.calls.length).toBe(reads + 2);
      const t4Revision = () =>
        floor(el)!.tables.find((each) => each.id === "t4")?.party?.revision ?? null;
      expect(t4Revision()).toBe(4);

      answerOlder([table4, table7]);
      await flush(el, 6);
      expect(t4Revision()).toBe(4);
    });

    it.each(["getTablesState", "listGroups", "readCurrentOrders", "listDrafts"] as const)(
      "retains the candidate without another save or send when recovery %s fails",
      async (read) => {
        const { el, store, before, detail } = await raced("submit");
        const places = structuredClone(before.map((line) => line.place));
        api[read]!.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await flush(el, 6);
        expect(api.submitDraft).toHaveBeenCalledOnce();
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(store.lines.map((line) => line.place)).toEqual(places);
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(banner(el)?.textContent).toContain(
          "Could not refresh the order. Your dishes are unchanged.",
        );
      },
    );

    it("keeps the dishes ready to send when the group recovery read never answers", async () => {
      const { el, store, before, detail } = await raced("submit");
      const places = structuredClone(before.map((line) => line.place));
      let reading = false;
      api.readCurrentOrders!.mockImplementationOnce(() => {
        reading = true;
        return new Promise(() => {});
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        emit(tableOrder(el)!, "submit-draft", detail);
        await flush(el, 6);
        expect(reading).toBe(true);
        expect(store.sending).toBe(true);

        await vi.advanceTimersByTimeAsync(150_000);
        await flush(el, 6);
        expect(store.sending).toBe(false);
        expect(store.lines.map((line) => line.place)).toEqual(places);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(banner(el)?.textContent).toContain(
          "Could not refresh the order. Your dishes are unchanged.",
        );
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api.submitDraft).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(["missing-party", "older-party", "older-groups", "older-orders"] as const)(
      "keeps the saved candidate and waits when recovery returns %s",
      async (snapshot) => {
        const { el, store, before, detail } = await raced("submit");
        api.submitDraft!.mockReset().mockImplementationOnce(() => {
          api.getTablesState!.mockResolvedValue([
            {
              ...table4,
              party:
                snapshot === "missing-party"
                  ? null
                  : {
                      ...table4.party!,
                      revision: snapshot === "older-party" ? 2 : 4,
                    },
            },
            table7,
          ]);
          api.listGroups!.mockResolvedValue({
            revision: snapshot === "older-groups" ? 2 : 4,
            groups: [desserts],
            printProblems: [],
          });
          api.readCurrentOrders!.mockResolvedValue({
            ...current,
            revision: snapshot === "older-orders" ? 2 : 4,
          });
          throw { code: "group.not_held", status: 409, groupId: mains.id };
        });
        emit(tableOrder(el)!, "submit-draft", detail);
        await vi.waitFor(() => expect(store.sending).toBe(false));
        await flush(el, 6);
        expect(store.lines.map((line) => line.place)).toEqual([
          { kind: "join", groupId: "held-mains" },
          { kind: "new", slot: 4, afterGroupId: "held-mains" },
          { kind: "new", slot: 8, afterGroupId: "held-desserts" },
        ]);
        expect(store.lines.every((line, index) => line === before[index])).toBe(true);
        expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api.submitDraft).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage("party.out_of_date"));
      },
    );

    it("keeps restored held targets after a delayed group refusal", async () => {
      const { el, store, before, detail } = await raced("submit");
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        api.listGroups!.mockResolvedValue({
          revision: 4,
          groups: [mains, desserts],
          printProblems: [],
        });
        api.getTablesState!.mockResolvedValue([
          { ...table4, party: { ...table4.party!, revision: 4 } },
          table7,
        ]);
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(store.lines.map((line) => line.place)).toEqual([
        { kind: "join", groupId: "held-mains" },
        { kind: "new", slot: 4, afterGroupId: "held-mains" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(store.lines.every((line, index) => line === before[index])).toBe(true);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)).not.toBeNull();
    });

    it("sends no second save of the refused lines when a read lands while the send repairs their places", async () => {
      const { el, store, detail, listGroups } = await raced("save");
      const saves = api.saveDraft!.mock.calls.length;
      let answerGroups!: (groups: unknown) => void;
      listGroups.mockImplementationOnce(() => new Promise((resolve) => (answerGroups = resolve)));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(answerGroups).toBeDefined());
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 1);

      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));

      expect(store.sending).toBe(true);
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 1);
      answerGroups({
        revision: 4,
        groups: [{ ...mains, state: "fired", firedAt: "2026-10-17T12:00:00.000Z" }, desserts],
        printProblems: [],
      });
      await vi.waitFor(() => expect(store.sending).toBe(false));
      expect(api.saveDraft).toHaveBeenCalledTimes(saves + 2);
      expect(
        server.drafts[0]!.lines.map((line) => [line.slot, line.joinGroupId, line.afterGroupId]),
      ).toEqual([
        [0, null, null],
        [0, null, null],
        [8, null, "held-desserts"],
      ]);
    });

    it("keeps corrected dishes locally when their recovery save goes offline", async () => {
      const { el, store, detail } = await raced("submit");
      api
        .saveDraft!.mockImplementationOnce(async (partyId, save) =>
          server.snapshot(server.save(partyId, save)),
        )
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([
        { kind: "fire" },
        { kind: "fire" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(server.drafts[0]!.lines[0]!.joinGroupId).toBe("held-mains");
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(t("table.draft_recovery_failed"));
    });

    it("retains corrected local lines separately when their save loses a revision race", async () => {
      const { el, store, before, detail } = await raced("submit");
      api
        .saveDraft!.mockImplementationOnce(async (partyId, save) =>
          server.snapshot(server.save(partyId, save)),
        )
        .mockImplementationOnce(() => {
          const own = server.drafts[0]!;
          own.revision++;
          own.lines = own.lines.map((line) => ({ ...line, quantity: "9" }));
          throw { code: "draft.out_of_date", status: 409 };
        });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(rows(el)).toEqual(["Steak ×9", "Beer ×9", "Flan ×9"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(
        retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity]),
      ).toEqual([
        ["Steak", "1"],
        ["Beer", "1"],
        ["Flan", "1"],
      ]);
      expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([
        { kind: "fire" },
        { kind: "fire" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(retainedCandidate(el)?.lines.map((line) => line.draftLineId)).toEqual(
        before.map((line) => line.draftLineId),
      );
      expect(server.drafts[0]!.lines.map((line) => line.quantity)).toEqual(["9", "9", "9"]);
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    });

    it("ignores a target recovery after another table replaced its draft", async () => {
      const { el, store, detail } = await raced("submit");
      let answer!: (value: unknown) => void;
      api.readCurrentOrders!.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
      emit(tableOrder(el)!, "back", {});
      await flush(el, 6);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el, 6);
      answer(current);
      await flush(el, 6);
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(rows(el)).toEqual([]);
      expect(store.lines.map((line) => line.place)).toEqual([
        { kind: "join", groupId: "held-mains" },
        { kind: "new", slot: 4, afterGroupId: "held-mains" },
        { kind: "new", slot: 8, afterGroupId: "held-desserts" },
      ]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(banner(el)).toBeNull();
    });

    it("retains the local candidate when the authoritative draft revision moved", async () => {
      const { el, store, before, detail } = await raced("submit");
      api.submitDraft!.mockReset().mockImplementationOnce(() => {
        api.listGroups!.mockResolvedValue({ revision: 4, groups: [desserts], printProblems: [] });
        const own = server.drafts[0]!;
        server.drafts = [
          {
            ...own,
            revision: own.revision + 1,
            lines: own.lines.map((line) => ({ ...line, quantity: "9" })),
          },
        ];
        throw { code: "group.not_held", status: 409, groupId: mains.id };
      });
      emit(tableOrder(el)!, "submit-draft", detail);
      await vi.waitFor(() => expect(store.sending).toBe(false));
      await flush(el, 6);
      expect(rows(el)).toEqual(["Steak ×1", "Beer ×1", "Flan ×1"]);
      expect(store.lines.every((line, index) => line === before[index])).toBe(true);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(server.drafts[0]!.revision).toBe(2);
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    });
  });

  it("sends Drinks and holds Mains under the ids the save answered", async () => {
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        groups: [],
        ungrouped: [],
        reminder: null,
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");

    await act(el, "send-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    const [partyId, draftId, submission] = api.submitDraft.mock.calls[0]!;
    expect([partyId, draftId]).toEqual(["v1", "draft-1"]);
    expect(submission).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [
        { release: "fire", lineIds: ["line-2"] },
        { release: "hold", lineIds: ["line-3"] },
      ],
    });
    expect(
      server
        .sentGroups(api.submitDraft.mock.calls[0]![2])
        .map((group) => group.lines.map((line) => line.menuItemId)),
    ).toEqual([["offer-beer"], ["offer-steak"]]);
    expect(server.drafts).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-submitted-toast]")
        ?.open ?? false,
    ).toBe(false);
  });

  it("keeps the unsent lines in the draft, on the server too, after Fire selected now", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    const kept = draft(el).lines[1];

    await toggle(el, "Beer");
    await act(el, "fire-selected");

    expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])).toEqual([
      {
        release: "fire",
        lines: [{ menuItemId: "offer-beer", menuVersionId: "v1", quantity: "1" }],
      },
    ]);
    expect(rows(el)).toEqual(["Steak ×1"]);
    expect(draft(el).lines[0]).toBe(kept);
    expect(savedLines()).toEqual(["offer-steak ×1"]);
    await back(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("moves a later addition into a held group and submits that saved per-group join", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-mains",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-9"],
      summary: "1 × Steak",
    };
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [held], printProblems: [] }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          revision: 3,
          nextDisplayNumber: 2,
          reminder: null,
          groups: [
            currentGroup("g-mains", 1, "held", [
              row("l-9", "Steak", "1.000", {
                workingOrderId: "wo-4",
                released: false,
                kitchen: null,
                netAmount: "5.00",
              }),
            ]),
          ],
          ungrouped: [],
        }),
      ),
    });
    await openTable(el);
    await tap(el, "Flan");
    await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
    await toggle(el, "Flan");
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    await flush(el);
    const dialog = screen.querySelector<HTMLElement>("[data-draft-move-sheet]")!;
    await moveSheetShown(screen);
    await userEvent.click(
      dialog.querySelector<HTMLElement>('[data-draft-move-to="join:g-mains"]')!,
    );
    await moveSheetShown(screen, false);
    await flush(el);
    expect(draft(el).lines[0]!.place).toEqual({ kind: "join", groupId: "g-mains" });
    await act(el, "send-all");

    expect(api.submitDraft.mock.calls[0]![2]).toEqual(
      expect.objectContaining({
        groups: [{ release: "hold", lineIds: ["line-2"], joinGroupId: "g-mains" }],
      }),
    );
  });

  it("sends the same request again when no answer comes, and takes the answer it then gets", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn(server.submitDraft)
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");
    await vi.waitFor(() => expect(tableOrder(el)).toBeNull(), { timeout: 4000, interval: 50 });
    await flush(el);

    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(tableOrder(el)).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("gives up after two more tries, reads the draft again and says to check the tab", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    const reads = api.listDrafts.mock.calls.length;

    await act(el, "fire-all");
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toEqual(calls[0]);
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(rows(el)).toEqual(["Beer ×1", "Steak ×1"]);
  });

  it("retries a lost Pay and send reply, reads the saved bill, and closes Pay at the same seat", async () => {
    const submitDraft = vi
      .fn(async (...args: Parameters<DraftServer["apply"]>) => ({
        ...server.apply(...args),
        groups: [],
      }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      listZones: vi.fn().mockResolvedValue([
        {
          id: "z1",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          serviceMode: "table_tab",
          tablePayFirst: true,
        },
      ]),
      submitDraft,
    });
    const order = await openTable(el, "t4", ["payment.take"]);
    await tap(el, "Beer");
    await showView(order, "order", { ifShown: true });
    await flush(el);
    const pay = order.shadowRoot!.querySelector<HTMLElement>(
      '[data-order-foot-bar] [data-foot="pay"]',
    )!;
    expect(pay.textContent).toContain("Pay and send");
    api.getTabLines.mockClear();
    await userEvent.click(pay);
    const sheet = () => el.shadowRoot!.querySelector("till-bill-pay-dialog");
    await expect.poll(sheet, { timeout: 5000 }).not.toBeNull();
    expect(submitDraft).toHaveBeenCalledTimes(2);
    expect(submitDraft.mock.calls[0]![2]).toMatchObject({ intent: "pay-and-send" });
    expect(submitDraft.mock.calls[1]).toEqual(submitDraft.mock.calls[0]);
    expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
    expect(api.getTabLines.mock.invocationCallOrder[0]).toBeGreaterThan(
      submitDraft.mock.invocationCallOrder[1]!,
    );
    emit(sheet()!, "bill-pay-close");
    await expect.poll(sheet).toBeNull();
    expect(tableOrder(el)!.activeTableId).toBe("t4");
    expect(rows(el)).toEqual([]);
  });

  it("shows the draft as the server holds it after a reply that never came", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(async (...args: Parameters<DraftServer["apply"]>) => {
        server.apply(...args);
        throw new TypeError("Failed to fetch");
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await toggle(el, "Beer");

    await act(el, "fire-selected");
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(rows(el)).toEqual(["Steak ×1"]);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });

  it("saves the lines under the new menu version, then sends them once under a new id", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(server.submitDraft).mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2"));

    await act(el, "fire-all");

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1]![1].lines).toEqual([
      expect.objectContaining({ menuItemId: "offer-beer", menuVersionId: "v2" }),
    ]);
    const calls = api.submitDraft.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]![2].submissionId).not.toBe(calls[0]![2].submissionId);
    expect(server.sentGroups(api.submitDraft.mock.calls[1]![2])[0]!.lines).toEqual([
      { menuItemId: "offer-beer", menuVersionId: "v2", quantity: "1" },
    ]);
    expect(tableOrder(el)).toBeNull();
  });

  it("sends nothing more when the new version changed a price, and saves what is confirmed", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));

    await act(el, "fire-all");
    const dialog = el.shadowRoot!.querySelector("till-basket-refresh-dialog")!;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el);
    await cancelSelecting(tableOrder(el)!);
    await back(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(server.drafts[0]!.lines[0]!.menuVersionId).toBe("v2");
  });

  it("reads the draft again when another device changed it, and sends nothing", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "draft.out_of_date", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const reads = api.listDrafts.mock.calls.length;

    await act(el, "fire-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("reads the draft again when someone took it over, and says so", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "draft.taken_over",
        status: 409,
        ownerId: "p2",
        ownerName: "Sam",
      }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    server.drafts[0]!.ownerId = "p2";

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(
      t("table.draft_taken_over_unsent").replace("{name}", "Sam"),
    );
    expect(banner(el)!.textContent).not.toContain(codeMessage("draft.taken_over"));
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(api.submitDraft).toHaveBeenCalledOnce();
  });

  it("says someone else took it over when the refusal names no one", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "draft.taken_over", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(t("table.draft_taken_over_unsent_unnamed"));
  });

  it("reloads the draft, sends nothing and says so when the saved draft no longer lines up", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    draft(el).setLineExtras(0, { note: "cold" });
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    draft(el).setLineExtras(1, { note: "cold" });

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.draft_recount"));
    expect(rows(el)).toEqual(["Beer ×2"]);
  });

  it("sends nothing for lines that are not in the party's draft", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    const elsewhere = new WorkingOrderStore();

    emit(tableOrder(el)!, "submit-draft", {
      lines: [{ menuItemId: "offer-beer", quantity: "1" }],
      groups: [{ release: "fire", lineIndexes: [0] }],
      store: elsewhere,
      sent: elsewhere.lines,
    });
    await flush(el);

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("says a failed save and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)?.textContent ?? "").toContain(t("table.error"));
    expect(rows(el)).toEqual([]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(draft(el).editsLocked).toBe(true);
  });

  it("says a refused save and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("says a save refused on a full disk and sends nothing", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("storage.disk_full"));
  });

  it.each(["en-GB", "es-ES"])(
    "says a save refused while the start's time is unconfirmed can't be recorded, and sends nothing (%s)",
    async (locale) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), locale }),
        saveDraft: vi.fn().mockRejectedValue({ code: "clock.unconfirmed", status: 409 }),
      });
      expect(currentLocale()).toBe(locale);
      await openTable(el);
      await tap(el, "Beer");

      await act(el, "fire-all");

      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(banner(el)!.textContent).toContain(codeMessage("clock.unconfirmed", locale));
      expect(banner(el)!.textContent).not.toContain(codeMessage("server.internal", locale));
    },
  );
});

/** A request that gets no answer: it rejects only when the signal among its arguments is aborted. */
const noAnswer = (...args: unknown[]) =>
  new Promise<never>((_resolve, reject) => {
    const { signal } = args.at(-1) as { signal: AbortSignal };
    signal.addEventListener("abort", () =>
      reject(new DOMException("The operation was aborted.", "AbortError")),
    );
  });

const sending = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector("[data-round-sending]") !== null;
/** The round takes no edits while a Send is under way, before its status line shows too. */
const roundLocked = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector("[data-round-controls]")!.hasAttribute("inert");

describe("till-app: a refused save when the draft is sent", () => {
  it("sends the refused edits again at Send, and says the refusal", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();

    await act(el, "fire-all");

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(tableOrder(el)).not.toBeNull();
  });

  it("says an ended session at Send", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.required", status: 401 }),
    });
    await openTable(el);
    await tap(el, "Beer");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(codeMessage("session.required"));
  });

  it("says a closed party in its own words when the submission is refused, and stays on the table", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    const floorReads = api.getTablesState.mock.calls.length;

    await act(el, "fire-all");

    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(tableOrder(el)).not.toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a draft that cannot be saved or read", () => {
  it("says a change that could not be saved when the table is left", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await tap(el, "Beer");

    await back(el);

    expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
  });

  it("shows no draft over the saved one when it cannot be read, and says so", async () => {
    const { el } = await mountApp({
      listDrafts: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);

    expect(tableOrder(el)).not.toBeNull();
    expect(browser(el)).toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-action]")).toBeNull();
    expect(banner(el)!.textContent).toContain(t("table.draft_read_failed"));
  });
});

describe("till-app: signing out while a save is out", () => {
  it("starts no save after sign-out begins", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    // The second save is queued behind the first, which is still out.
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    answer();
    await flush(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it("sends the sign-out only once the save answers, with the next person's sign-in under way", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      listStaff: vi.fn().mockResolvedValue([
        { personId: "p1", displayName: "Ana" },
        { personId: "p2", displayName: "Sam" },
      ]),
      login: vi.fn(() => new Promise<never>(() => {})),
    });
    await openTable(el);
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

    localStorage.removeItem("waitron.lastOperator.till-dev");
    emit(tableOrder(el)!, "logout");
    await flush(el);
    const signingIn = lock(el);
    const nextPerson = () => signingIn.shadowRoot!.querySelector<HTMLElement>('[data-person="p2"]');
    await vi.waitFor(() => expect(nextPerson()).not.toBeNull());
    nextPerson()!.click();
    await signingIn.updateComplete;
    emit(signingIn.shadowRoot!.querySelector("till-numeric-pad")!, "wt-change", { value: "5555" });
    await signingIn.updateComplete;
    signingIn.shadowRoot!.querySelector<HTMLElement>(".submit")!.click();
    await flush(el);
    expect(api.login).toHaveBeenCalledWith("p2", "5555");
    expect(api.logout).not.toHaveBeenCalled();

    answer();
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
  });

  it("sends one sign-out after a second sign-in on a tab with no sign-out between them", async () => {
    const { el } = await mountApp();
    await openTable(el);
    emit(shell(el), "device-unauthorized");
    await flush(el);
    await signIn(el, "p2", "Sam");

    emit(shell(el), "logout");
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(api.logout).toHaveBeenCalledWith(undefined, { signOutDashboard: true });
  });

  it("leaves the next person in when the save is refused for its person after sign-out", async () => {
    let refuse!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    server.saveDraft.mockImplementationOnce(
      () =>
        new Promise<never>((_resolve, reject) => {
          refuse = () => reject({ code: "session.person_not_signed_in", status: 409 });
        }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");

    refuse();
    await flush(el, 6);

    expect(lock(el)).toBeNull();
    expect(shell(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
  });

  describe("and the save gets no answer", () => {
    async function settleTimers(el: TillApp, ms: number): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
      }
    }

    async function signOutWithSaveUnanswered(el: TillApp): Promise<void> {
      await openTable(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      press(el, "Beer");
      await settleTimers(el, DRAFT_SAVE_DELAY_MS);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      emit(tableOrder(el)!, "logout");
      await settleTimers(el, 0);
      expect(lock(el)).not.toBeNull();
    }

    it("locks at once and tells the server only when the save's 150-second limit has passed", async () => {
      const { el } = await mountApp({ saveDraft: vi.fn(noAnswer) });
      await signOutWithSaveUnanswered(el);

      await settleTimers(el, 150_000 - DRAFT_SAVE_DELAY_MS - 1);
      expect(api.logout).not.toHaveBeenCalled();
      await settleTimers(el, DRAFT_SAVE_DELAY_MS + 1);

      expect(api.logout).toHaveBeenCalledOnce();
    });

    // The same person is the case that matters: the old sign-out names them, so it would end their
    // new session.
    it.each([
      ["the next person", "p2", "Sam"],
      ["the same person", "p1", "Ana"],
    ])("lets %s in at once, and never sends the old sign-out", async (_who, id, name) => {
      const { el } = await mountApp({ saveDraft: vi.fn(noAnswer) });
      await signOutWithSaveUnanswered(el);

      await settleTimers(el, 1_000);
      server.personId = id;
      server.personName = name;
      emit(lock(el), "logged-in", { personId: id, displayName: name, permissions: [] });
      await settleTimers(el, 0);
      expect(lock(el)).toBeNull();
      expect(shell(el)).not.toBeNull();

      await settleTimers(el, 150_000);

      expect(api.logout).not.toHaveBeenCalled();
      expect(lock(el)).toBeNull();
    });
  });
});

describe("till-app: a Send the session outlives", () => {
  it("sends nothing as the next person when Send was waiting on a save at sign-out", async () => {
    const sentBy: string[] = [];
    const { el } = await mountApp({ submitDraft: submitRecordingWho(sentBy) });
    await openTable(el);
    const answer = holdNextSave();
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.saveDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 8);

    expect(sentBy).toEqual([]);
    expect(server.drafts.map((each) => [each.ownerId, each.lines.length])).toEqual([["p1", 1]]);
    expect(banner(el)).toBeNull();
  });

  it("does not send again as the next person a Send whose reply was lost after sign-out", async () => {
    let lose!: () => void;
    const sentBy: string[] = [];
    const { el } = await mountApp({
      submitDraft: submitRecordingWho(sentBy, (resolve) => (lose = resolve)),
    });
    await openTable(el);
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(sentBy).toEqual(["p1"]);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    const reads = api.listDrafts.mock.calls.length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    lose();
    await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
    vi.useRealTimers();
    await flush(el);

    expect(sentBy).toEqual(["p1"]);
    expect(api.listDrafts.mock.calls.length).toBe(reads);
    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when the read after a lost reply answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    const read = server.listDrafts.getMockImplementation()!;
    server.listDrafts.mockImplementationOnce(async (partyId: string) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return read(partyId);
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    // Two pauses between the three tries run on real time; wait for the read they end in.
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"), { timeout: 4000, interval: 50 });
    await flush(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when the floor read after a party changed elsewhere answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    await openTable(el);
    api.getTablesState.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return [table4, table7];
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("asks the next person nothing when the offers read after a newer menu version answers after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    api.listZoneOffers.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return zoneOffers("v2", { Beer: "6.00" });
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(el.shadowRoot!.querySelector("till-basket-refresh-dialog")).toBeNull();
    expect(banner(el)).toBeNull();
    expect(api.submitDraft).toHaveBeenCalledOnce();
  });

  it("leaves the next person where they are when the reads after a Send answer after sign-out", async () => {
    let answer!: () => void;
    const { el } = await mountApp();
    await openTable(el);
    api.getTabLines.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { lines: [], revision: 0 };
    });
    await tap(el, "Beer");
    await act(el, "fire-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();

    emit(tableOrder(el)!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    answer();
    await flush(el, 6);

    expect(floor(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { message: string }>(
        "wt-toast[data-submitted-toast]",
      )?.message ?? "",
    ).toBe("");
  });
});

describe("till-app: leaving a draft while a save is out, then signing out", () => {
  const table9 = table("t9", "9", null);

  /** Beer's save is held, and Steak is an edit waiting behind it, so the next save queues. */
  async function editBehindHeldSave(el: TillApp): Promise<() => void> {
    const answer = holdNextSave();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await tap(el, "Steak");
    expect(api.saveDraft).toHaveBeenCalledOnce();
    return answer;
  }

  /** Resolves to how many floor reads there had been when the held save answered. */
  async function signOutAndInAsSam(el: TillApp, answer: () => void): Promise<number> {
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    const floorReads = api.getTablesState.mock.calls.length;
    answer();
    await flush(el, 8);
    return floorReads;
  }

  /** Every list, seat and read call so far, with who was signed in when it was sent. */
  function recordingWho() {
    const calls: string[] = [];
    const wrap =
      <A extends unknown[], R>(name: string, call: (...args: A) => R) =>
      (...args: A): R => {
        calls.push(`${name}(${String(args[0])}) as ${server.personId}`);
        return call(...args);
      };
    return { calls, wrap };
  }

  it("seats a free table for the first waiter at once while the left draft saves, and nothing for the next person", async () => {
    const who = recordingWho();
    const { el } = await mountApp({
      listDrafts: vi.fn(who.wrap("listDrafts", server.listDrafts)),
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi.fn().mockResolvedValue({
        partyId: "v-new",
        tabId: "wo-new",
        revision: 0,
        orderNumber: 12,
      }),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const answer = await editBehindHeldSave(el);
    const offerReads = api.listZoneOffers.mock.calls.length;
    const tabReads = api.getTabLines.mock.calls.length;
    who.calls.length = 0;
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    expect(api.seatTable.mock.calls).toEqual([["t9", 2]]);
    expect(api.getTabLines.mock.calls.slice(tabReads)).toEqual([["wo-new"]]);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual(["listDrafts(v-new) as p1"]);
    who.calls.length = 0;
    const seatCalls = api.seatTable.mock.calls.length;
    const tabCalls = api.getTabLines.mock.calls.length;

    await signOutAndInAsSam(el, answer);

    expect(api.seatTable.mock.calls.length).toBe(seatCalls);
    expect(api.getTabLines.mock.calls.length).toBe(tabCalls);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("opens a seated table for the first waiter at once while the left draft saves, and nothing for the next person", async () => {
    const who = recordingWho();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listDrafts: vi.fn(who.wrap("listDrafts", server.listDrafts)),
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const answer = await editBehindHeldSave(el);
    const tabReads = api.getTabLines.mock.calls.length;
    const offerReads = api.listZoneOffers.mock.calls.length;
    who.calls.length = 0;
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    expect(api.getTabLines.mock.calls.slice(tabReads)).toEqual([["wo-7"]]);
    expect(who.calls).toEqual(["listDrafts(v7) as p1"]);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    const tabCalls = api.getTabLines.mock.calls.length;
    who.calls.length = 0;

    await signOutAndInAsSam(el, answer);

    expect(api.getTabLines.mock.calls.length).toBe(tabCalls);
    expect(api.listZoneOffers.mock.calls.length).toBe(offerReads);
    expect(who.calls).toEqual(["listDrafts(v7) as p2"]);
    expect(tableOrder(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("says nothing to the next person when Back to floor waited on a save at sign-out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = await editBehindHeldSave(el);
    await back(el);

    const floorReads = await signOutAndInAsSam(el, answer);

    expect(banner(el)).toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  it("says nothing to the next person when choosing another tab waited on a save at sign-out", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = await editBehindHeldSave(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);

    const floorReads = await signOutAndInAsSam(el, answer);

    expect(banner(el)).toBeNull();
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  describe("when the next person has split a bill off before the save answers", () => {
    const splitting = () => ({
      moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
      mergeBills: vi.fn().mockResolvedValue(undefined),
      getPartyBills: billsAfterSplit(),
    });

    async function samSplitsBeforeTheSaveAnswers(
      el: TillApp,
      answer: () => void,
      floorTab: string,
    ): Promise<void> {
      emit(shell(el), "logout");
      await flush(el);
      await signIn(el, "p2", "Sam");
      emit(shell(el), "screen-select", { screen: floorTab });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: null });
      await flush(el);
      expect(api.moveDishes).toHaveBeenCalledOnce();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
      answer();
      await flush(el, 8);
    }

    it("keeps Sam on the split-off bill when Back to floor waited on the save and merges nothing back", async () => {
      const { el } = await mountApp(splitting());
      await openTable(el);
      const answer = await editBehindHeldSave(el);
      await back(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });

    it("keeps Sam on the split-off bill when choosing another tab waited on the save and merges nothing back", async () => {
      const { el } = await mountApp(splitting());
      await openTable(el);
      const answer = await editBehindHeldSave(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });

    it("keeps Sam on the split-off bill when opening another table waited on the save and merges nothing back", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(till()),
        ...splitting(),
      });
      await flush(el);
      await signIn(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const answer = await editBehindHeldSave(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);

      await samSplitsBeforeTheSaveAnswers(el, answer, "floor");

      expect(api.mergeBills).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    });
  });
});

describe("till-app: how long a send may take", () => {
  /** Settles answers and renders under fake timers. */
  async function settle(el: TillApp): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
    }
  }

  async function confirmFireAll(el: TillApp): Promise<void> {
    await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
    for (const row of tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>(
      '[data-draft-select][aria-checked="false"]',
    ))
      row.click();
    await settle(el);
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>('[data-draft-action="fire-selected"]')!
      .click();
    await settle(el);
  }

  it("cuts a send with no answer off at 150 seconds, not before, and does not send it again", async () => {
    const { el } = await mountApp({ submitDraft: vi.fn(noAnswer) });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    const [, , , options] = api.submitDraft.mock.calls[0] as [
      string,
      string,
      unknown,
      { signal: AbortSignal },
    ];

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(options.signal.aborted).toBe(false);
    expect(sending(el)).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    await settle(el);
    expect(options.signal.aborted).toBe(true);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("waits a moment before sending again after a quick failure", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn(server.submitDraft)
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    expect(api.submitDraft).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS - 1);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(2);
  });

  it("unlocks the draft at the limit when the save before the send gets no answer", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    await settle(el);
    api.saveDraft.mockImplementation(noAnswer);
    draft(el).setLineCourse(0, "mains");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(roundLocked(el)).toBe(true);
    expect(sending(el)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);

    expect(roundLocked(el)).toBe(false);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("unlocks the draft 150 seconds after Send even when a save was already out", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const saveDraft = vi.fn(server.saveDraft).mockImplementationOnce(async (...args) => {
      await held;
      return server.saveDraft(...args);
    });
    const { el } = await mountApp({ saveDraft });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(100_000);
    press(el, "Steak");
    await settle(el);
    release();
    await settle(el);
    api.saveDraft.mockImplementation(noAnswer);
    draft(el).setLineCourse(0, "mains");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(149_999);
    await settle(el);
    expect(roundLocked(el)).toBe(true);
    expect(sending(el)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settle(el);

    expect(roundLocked(el)).toBe(false);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("does not send again when the limit ends a pause between tries", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn(
        () =>
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new TypeError("Failed to fetch")), 149_800),
          ),
      ),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);

    await vi.advanceTimersByTimeAsync(150_000);
    await settle(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });

  it("unlocks the draft at the limit when the read after a lost reply gets no answer", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    api.listDrafts.mockImplementation(noAnswer);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    press(el, "Beer");
    await settle(el);
    await confirmFireAll(el);
    await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
    await settle(el);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(sending(el)).toBe(true);

    await vi.advanceTimersByTimeAsync(150_000);
    await settle(el);

    expect(sending(el)).toBe(false);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
  });
});

describe("till-app: course placement follows what the table has ordered", () => {
  const placementCourses = [
    { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["z1"] },
    { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
    { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
  ];
  const placementGroup = (id: string, position: number, courseIds: string[]): OrderGroup => ({
    id,
    position,
    displayNumber: position,
    numberPartyId: "v1",
    courseIds,
    state: "held",
    firedAt: null,
    remindAt: null,
    lineIds: [],
    summary: id,
  });
  async function placementApp(
    hasGroups: boolean,
    groups: OrderGroup[] = [],
    retainedCourses = placementCourses,
    ungrouped: ReturnType<typeof row>[] = [],
  ) {
    const mounted = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups,
        nextDisplayNumber: Math.max(0, ...groups.map((g) => g.displayNumber)) + 1,
        retainedCourses,
        groups: groups.map((group) =>
          currentGroup(
            group.id,
            group.position,
            group.state,
            group.courseIds.map((courseId) =>
              row(`${group.id}-${courseId}`, courseId, "1", { courseId }),
            ),
          ),
        ),
        ungrouped,
        reminder: null,
      }),
    });
    await openTable(mounted.el);
    return mounted;
  }

  it.each([
    { story: "first drinks", hasGroups: false, groups: [], dish: "Beer", place: { kind: "fire" } },
    {
      story: "first main",
      hasGroups: false,
      groups: [],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "removed groups",
      hasGroups: true,
      groups: [],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "matching Mains with earlier Drinks unserved",
      earlier: "drinks",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Steak",
      place: { kind: "join", groupId: "g-main" },
    },
    {
      story: "a drink beside held Mains",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Beer",
      place: { kind: "fire" },
    },
    {
      story: "Desserts after Mains",
      hasGroups: true,
      groups: [placementGroup("g-main", 2, ["mains"])],
      dish: "Flan",
      place: { kind: "new", slot: 1 },
    },
    {
      story: "late main beside Desserts",
      hasGroups: true,
      groups: [placementGroup("g-dessert", 3, ["desserts"])],
      dish: "Steak",
      place: { kind: "fire" },
    },
    {
      story: "matching Desserts with earlier Mains unserved",
      earlier: "mains",
      hasGroups: true,
      groups: [placementGroup("g-dessert", 3, ["desserts"])],
      dish: "Flan",
      place: { kind: "join", groupId: "g-dessert" },
    },
  ])(
    "places a tapped dish using the server's table history: $story",
    async ({ hasGroups, groups, dish, place, earlier }) => {
      const ungrouped =
        earlier === undefined ? [] : [row("earlier", earlier, "1", { courseId: earlier })];
      const { el } = await placementApp(hasGroups, groups, undefined, ungrouped);
      await tap(el, dish);
      expect(draft(el).lines.map((line) => line.place)).toEqual([place]);
    },
  );

  it.each([
    ["Beer", "Steak"],
    ["Steak", "Beer"],
  ] as const)(
    "sends the earlier course and holds Mains in a later round when tapping %s then %s",
    async (first, second) => {
      const earlier = currentGroup("g-previous", 1, "fired", [
        row("served-beer", "Beer", "1", { courseId: "drinks", servedQuantity: "1" }),
      ]);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
        readCurrentOrders: vi.fn().mockResolvedValue({
          ...current({ groups: [earlier], revision: 3, hasGroups: true }),
        }),
      });
      await openTable(el);
      await tap(el, first);
      await tap(el, second);
      await act(el, "send-all");
      expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
        { release: "fire", lineIds: [first === "Beer" ? "line-2" : "line-3"] },
        { release: "hold", lineIds: [first === "Steak" ? "line-2" : "line-3"] },
      ]);
    },
  );

  it("sends the saved draft arrangement with its acquired bill observation", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Flan");
    await tap(el, "Beer");
    await tap(el, "Steak");
    const sentStore = draft(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [
        { release: "fire", lineIds: ["line-3"] },
        { release: "hold", lineIds: ["line-4"] },
        { release: "hold", lineIds: ["line-2"] },
      ],
    });
    expect(sentStore.lines).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(server.drafts).toEqual([]);
  });

  it("keeps an inactive course in Fire now through the rendered Send and saved-line request", async () => {
    const inactive = zoneOffers("v1");
    inactive.offers[0]!.courseId = "retired";
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      listZoneOffers: vi.fn().mockResolvedValue(inactive),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(inactive),
    });
    await openTable(el);
    await tap(el, "Beer");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "fire" });
    const sentStore = draft(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      draftRevision: 1,
      expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      groups: [{ release: "fire", lineIds: ["line-2"] }],
    });
    expect(sentStore.lines).toEqual([]);
    expect(tableOrder(el)).toBeNull();
    expect(server.drafts).toEqual([]);
  });

  it("sends only Desserts on hold when tapped before Mains", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Flan");
    await tap(el, "Steak");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3"] },
      { release: "hold", lineIds: ["line-2"] },
    ]);
  });

  it("keeps Mains held after removing the only earlier dish", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Beer");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 1 });
    draft(el).removeLine(1);
    await flush(el);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "hold", lineIds: ["line-2"] },
    ]);
  });

  it("keeps a manual Fire now after saving, reopening and adding another dish", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Beer");
    draft(el).setLinePlaces([0], { kind: "fire" });
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    await tap(el, "Flan");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3", "line-2"] },
      { release: "hold", lineIds: ["line-4"] },
    ]);
  });

  it("holds Mains when the till cannot read the table's current orders", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till(), courses: placementCourses }),
      readCurrentOrders: vi.fn().mockRejectedValue(new TypeError("offline")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-2"] },
      { release: "hold", lineIds: ["line-3"] },
    ]);
  });

  it("uses retained course ordering when a held course is absent from the active course list", async () => {
    const { el } = await placementApp(
      true,
      [placementGroup("g-retained", 2, ["retained-starter"])],
      [{ id: "retained-starter", name: "Old starter", displayOrder: 0, fireNowZoneIds: [] }],
    );
    await tap(el, "Flan");
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 1 });
  });

  it("replaces only a changed line's destination and keeps manual placement across a table refresh", async () => {
    const { el } = await placementApp(false);
    await tap(el, "Steak");
    await tap(el, "Flan");
    await tap(el, "Beer");
    draft(el).setLinePlaces([1], { kind: "new", slot: 4 });
    draft(el).setLinePlaces([0], { kind: "fire" });
    draft(el).setLineCourse(0, "desserts");
    expect(draft(el).lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 4 },
      { kind: "new", slot: 4 },
      { kind: "fire" },
    ]);
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(draft(el).lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 4 },
      { kind: "new", slot: 4 },
      undefined,
    ]);
  });

  it("treats a restored draft as a first order when the table it opens has no group", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-7",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-1"],
      summary: "1 × Steak",
    };

    let answerGroups!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listGroups: vi.fn(async (partyId: string) => {
        if (partyId === "v7") return { revision: 9, groups: [held], printProblems: [] };
        await new Promise<void>((resolve) => (answerGroups = resolve));
        return { revision: 3, groups: [], printProblems: [] };
      }),
    });
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-beer",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    answerGroups();
    await flush(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(
      tableOrder(el)!.shadowRoot!.querySelector('[data-draft-action="send-all"]'),
    ).not.toBeNull();
  });
});

describe("till-app: a table open that another overtakes", () => {
  const beerLine = {
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: "offer-beer",
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
  };

  it("keeps the next table's draft on screen when an earlier table's read answers late", async () => {
    let answerTable7!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      listDrafts: vi.fn(async (partyId: string) => {
        if (partyId === "v7") await new Promise<void>((resolve) => (answerTable7 = resolve));
        return server.listDrafts(partyId);
      }),
    });
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [beerLine] });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1"]);

    answerTable7();
    await flush(el);

    expect(browser(el)).not.toBeNull();
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(banner(el)).toBeNull();
  });

  it("gives no one the draft of a table opened by someone who has since signed out", async () => {
    let answerOffers!: () => void;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getTill: vi.fn().mockResolvedValue(till()),
      listZoneOffers: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerOffers = resolve));
        return zoneOffers("v1");
      }),
      smallScreen: true,
    });
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [beerLine] });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    answerOffers();
    await flush(el);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.listDrafts).not.toHaveBeenCalled();
  });
});

describe("till-app: an order that moves to a party whose groups answer late", () => {
  it("decides a later addition from the new party's groups, not the old party's", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-9",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l-9"],
      summary: "1 × Steak",
    };
    let answerGroups!: () => void;
    const { el } = await mountApp({
      ...relocatedBillReads(),
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
      listGroups: vi.fn(async (partyId: string) => {
        if (partyId !== "v9") return { revision: 3, groups: [], printProblems: [] };
        await new Promise<void>((resolve) => (answerGroups = resolve));
        return { revision: 1, groups: [held], printProblems: [] };
      }),
    });
    await openTable(el);
    server.save("v9", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "v9", revision: 1, tableIds: ["t4", "t7"] })),
      table7,
    ]);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t7" });
    await flush(el, 6);
    answerGroups();
    await flush(el, 6);

    expect(rows(el)).toEqual(["Flan ×1"]);
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    const root = order.shadowRoot!;
    const actions = () =>
      [...root.querySelectorAll("[data-draft-action]")].map((action) =>
        action.getAttribute("data-draft-action"),
      );
    expect(actions()).toEqual(["send-all"]);
    await pressTick(root.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    expect(actions()).toEqual(["fire-selected"]);
    expect(
      tableOrder(el)!
        .shadowRoot!.querySelector("[data-draft-group]")!
        .getAttribute("data-draft-group"),
    ).toBe("fire");
    await cancelSelecting(order);
    expect(actions()).toEqual(["send-all"]);
    await act(el, "send-all");
    expect(api.submitDraft.mock.calls[0]![0]).toBe("v9");
    expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])).toEqual([
      {
        release: "fire",
        lines: [{ menuItemId: "offer-flan", menuVersionId: "v1", quantity: "1" }],
      },
    ]);
  });
});

describe("till-app: a table open that the session outlives", () => {
  it("leaves the next person on no table when the open answers after a sign-out", async () => {
    let answerOffers!: () => void;
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getTill: vi.fn().mockResolvedValue(till()),
      listZoneOffers: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerOffers = resolve));
        return zoneOffers("v1");
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    answerOffers();
    await flush(el);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalledWith("wo-4");
  });
});

describe("till-app: seating a free table while something else happens", () => {
  const table9 = table("t9", "9", null);

  function seatingLater() {
    let answer!: () => void;
    const seatTable = vi.fn(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
    });
    return { seatTable, answer: () => answer() };
  }

  it("stays on the table opened after it when the seat answers late", async () => {
    const seat = seatingLater();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: seat.seatTable,
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(seat.seatTable).toHaveBeenCalledTimes(1);
    // The order tab replaces the floor at once, so the waiter goes back to it to open the next.
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    seat.answer();
    await flush(el, 6);

    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(api.listDrafts).toHaveBeenLastCalledWith("v7", expect.anything());
  });

  it("leaves the next person on no table when the seat answers after a sign-out", async () => {
    const seat = seatingLater();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: seat.seatTable,
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    seat.answer();
    await flush(el, 6);
    await signIn(el, "p2", "Sam");

    expect(tableOrder(el)).toBeNull();
    expect(api.getTabLines).not.toHaveBeenCalledWith("wo-new");
  });
});

describe("till-app: Split quantity on a draft line", () => {
  it("saves the rows kept apart, and a later tap of the same dish as a line of its own", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>('[data-split-draft-line="0"]')!.click();
    await flush(el);
    await tap(el, "Beer");

    await back(el);

    expect(
      server.drafts[0]!.lines.map((line) => [line.menuItemId, Number(line.quantity), line.noMerge]),
    ).toEqual([
      ["offer-beer", 1, true],
      ["offer-beer", 1, true],
      ["offer-beer", 1, true],
      ["offer-beer", 1, false],
    ]);
  });
});

// Vitest's own default frame, which every other case in this file runs in.
const DEFAULT_FRAME = [414, 896] as const;

describe("till-app: the draft beside browsing, or on its own Order view", () => {
  const visible = (el: TillApp, selector: string) =>
    tableOrder(el)!.shadowRoot!.querySelector(selector)?.checkVisibility() ?? false;

  it("on a 390 px phone, goes from Order to Menu, where the menu was scrolled", async () => {
    await page.viewport(390, 844);
    try {
      const long = zoneOffers("v1");
      const tapas = Array.from({ length: 40 }, (_, n) => offer(`offer-tapa-${n}`, `Tapa ${n}`));
      long.offers = [...long.offers, ...tapas];
      long.menus[0]!.structure.members.push(
        ...tapas.map((each) => ({
          kind: "product" as const,
          menuItemId: each.id,
          productId: each.productId,
        })),
      );
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(long),
        getTill: vi.fn().mockResolvedValue(till()),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "phone-1",
          name: "Phone",
          formFactor: "pos",
        }),
        smallScreen: true,
      });
      await openTable(el);
      await tap(el, "Beer");
      const tile = () =>
        [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
          (button) => button.querySelector(".name")?.textContent === "Tapa 30",
        )!;
      const sheet = tableOrder(el)!.shadowRoot!.querySelector("[data-menu-sheet]")!;
      await Promise.all(sheet.getAnimations({ subtree: true }).map((rise) => rise.finished));
      tile().scrollIntoView({ block: "center" });
      await flush(el);
      const where = tile().getBoundingClientRect().top;
      const menuTop = browser(el)!.getBoundingClientRect().top;
      expect(where - menuTop).toBeGreaterThan(844);

      await showView(tableOrder(el)!, "order", { scripted: true });
      await flush(el);
      await showView(tableOrder(el)!, "menu", { scripted: true });
      await flush(el);
      await Promise.all(sheet.getAnimations({ subtree: true }).map((rise) => rise.finished));

      expect(Math.round(tile().getBoundingClientRect().top)).toBe(Math.round(where));
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });

  it("on a 1280 px till, shows browsing and the draft together, with no Order", async () => {
    await page.viewport(1280, 720);
    try {
      const { el } = await mountApp();
      await resized(await openTable(el));
      await tap(el, "Beer");

      expect(visible(el, "[data-browsing]")).toBe(true);
      expect(visible(el, "[data-draft-pane]")).toBe(true);
      expect(viewToggles()).toEqual([]);
    } finally {
      await page.viewport(...DEFAULT_FRAME);
    }
  });
});

describe("till-app: the next person after an ordinary sign-out", () => {
  it("finds the table left open with its menu and their own draft on it", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    server.personId = "p2";
    server.personName = "Sam";
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    await openTable(el);
    await tap(el, "Beer");
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);

    await signIn(el, "p2", "Sam");
    shell(el).shadowRoot!.querySelector<HTMLElement>('[data-bar-table="t4"]')!.click();
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(browser(el)).not.toBeNull();
    expect(rows(el)).toEqual(["Flan ×1"]);
  });
});

describe("till-app: the last-added bar across a save", () => {
  const bar = (el: TillApp) =>
    tableOrder(el)!
      .shadowRoot!.querySelector("till-last-added")
      ?.shadowRoot!.querySelector<HTMLElement>("[data-last-added]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim();

  it("still shows the line after the save answers, and + on it is saved", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(bar(el)).toContain("Beer");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");

    (await lastAddedStep(tableOrder(el)!.shadowRoot!, 1)).click();
    await back(el);

    expect(savedLines()).toEqual(["offer-beer ×3"]);
  });

  it("follows its line when the save's answer replaces the lines", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    draft(el).setLineExtras(0, { note: "no ice" });
    await tap(el, "Beer");
    draft(el).setLineExtras(1, { note: "no ice" });
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);
    expect(rows(el)).toEqual(["Beer ×2"]);
    expect(bar(el)).toContain("Beer");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");

    (await lastAddedStep(tableOrder(el)!.shadowRoot!, 1)).click();
    await back(el);

    expect(savedLines()).toEqual(["offer-beer ×3"]);
  });
});

describe("till-app: two table opens overlapping", () => {
  const table9 = table("t9", "9", null);
  const state = (el: TillApp) => {
    const own = el as unknown as { activeTableId?: string; activeTabId?: string };
    return {
      orderId: tableOrder(el)!.orderId,
      tableId: own.activeTableId,
      tabId: own.activeTabId,
      party: tableOrder(el)!.party?.id,
    };
  };

  it("ends on the newest table alone when a seat answers while the newer open reads its lines", async () => {
    let answerSeat!: () => void;
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerSeat = resolve));
        return { partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 };
      }),
      getTabLines: vi.fn(async (tabId: string) => {
        if (tabId === "wo-7") await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(api.seatTable).toHaveBeenCalledTimes(1);
    // The order tab replaces the floor at once, so the waiter goes back to it to open the next.
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    answerSeat();
    await flush(el, 6);
    answerLines();
    await flush(el, 6);

    expect(state(el)).toEqual({ orderId: "wo-7", tableId: "t7", tabId: "wo-7", party: "v7" });
    expect(api.listDrafts).toHaveBeenLastCalledWith("v7", expect.anything());
  });
});

describe("till-app: a table open whose last wait outlives the session", () => {
  const table9 = table("t9", "9", null);

  it("leaves the next person on their floor when the table's lines answer after a sign-out", async () => {
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTabLines: vi.fn(async () => {
        await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    answerLines();
    await flush(el, 6);

    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
  });

  it("leaves the next person on their floor when a seated table's read answers after a sign-out", async () => {
    let answerLines!: () => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9]),
      seatTable: vi
        .fn()
        .mockResolvedValue({ partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 }),
      getTabLines: vi.fn(async (tabId: string) => {
        if (tabId === "wo-new") await new Promise<void>((resolve) => (answerLines = resolve));
        return { lines: [], revision: 0 };
      }),
      smallScreen: true,
    });
    await flush(el);
    await signIn(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await signIn(el, "p2", "Sam");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    answerLines();
    await flush(el, 6);

    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
  });
});

describe("till-app: another device's save arriving while the draft is shown", () => {
  // Pre-save reads keep their opening snapshot so the conflict is answered by Save.
  async function mountBeforeSave() {
    const read = server.listDrafts.getMockImplementation()!;
    const save = server.saveDraft.getMockImplementation()!;
    const opening = await read("v1");
    let saving = false;
    return mountApp({
      listDrafts: vi.fn((...args: Parameters<typeof read>) =>
        saving ? read(...args) : Promise.resolve(structuredClone(opening)),
      ),
      saveDraft: vi.fn((...args: Parameters<typeof save>) => {
        saving = true;
        return save(...args);
      }),
    });
  }

  const steakLine = {
    slot: 1,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: "offer-steak",
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity: "2",
    courseId: null,
    noMerge: false,
  };
  const visible = (el: TillApp, selector: string) =>
    tableOrder(el)!.shadowRoot!.querySelector(selector)?.checkVisibility() ?? false;
  const bar = (el: TillApp) =>
    tableOrder(el)!
      .shadowRoot!.querySelector("till-last-added")
      ?.shadowRoot!.querySelector<HTMLElement>("[data-last-added]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim();
  const displayedLines = (el: TillApp) => draftRows(tableOrder(el)!.shadowRoot!).map(draftRowLabel);
  const saveWait = () => vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);

  it("on Order, shows the server's draft there, says so, and sends nothing again", async () => {
    const { el } = await mountBeforeSave();
    await openTable(el);
    server.save("v1", { billId: "wo-4", draftId: null, revision: 0, lines: [steakLine] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);

    await saveWait();
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(visible(el, "[data-draft-pane]")).toBe(true);
    expect(displayedLines(el)).toEqual(["Steak ×2"]);
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    expect(bar(el)).toBeUndefined();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("keeps the bar on the dish tapped when the server's draft still orders it", async () => {
    const { el } = await mountBeforeSave();
    await openTable(el);
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [{ ...steakLine, slot: 0 }],
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Steak");
    expect(bar(el)).toContain("Steak");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("1");

    await saveWait();
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(t("table.draft_changed_elsewhere"));
    expect(rows(el)).toEqual(["Steak ×2"]);
    expect(bar(el)).toContain("Steak");
    expect(await lastAddedCount(tableOrder(el)!.shadowRoot!)).toBe("2");
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });
});

describe("till-app: other people's drafts and taking one over", () => {
  const ALEX = "p-alex";
  const SAM = "p-sam";

  const line = (menuItemId: string, quantity = "1") => ({
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId,
    variantId: null,
    menuVersionId: "v1",
    options: [],
    extras: [],
    note: null,
    quantity,
    courseId: null,
    noMerge: false,
  });

  /** Saves a draft on Table 4's party straight into the server, as `personId` on another till. */
  function savedBy(personId: string, personName: string, ...menuItemIds: string[]) {
    const [signedIn, name] = [server.personId, server.personName];
    server.personId = personId;
    server.personName = personName;
    const saved = structuredClone(
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: menuItemIds.map((id) => line(id)),
      }),
    );
    server.personId = signedIn;
    server.personName = name;
    return saved;
  }

  async function openAs(el: TillApp, personId: string, name: string): Promise<void> {
    await flush(el);
    await signIn(el, personId, name);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
  }

  const screen = (el: TillApp) => tableOrder(el)!.shadowRoot!;
  const panels = (el: TillApp) => [
    ...screen(el).querySelectorAll<HTMLElement>("[data-other-draft]"),
  ];
  /** At the default frame the draft pane is on the Order view, so Order is opened to read a panel. */
  async function onOrder(el: TillApp): Promise<void> {
    if (screen(el).querySelector("[data-draft-pane]")!.checkVisibility()) return;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
  }

  /** Back from Order to Menu, where the dishes are tapped. */
  async function browsing(el: TillApp): Promise<void> {
    if (screen(el).querySelector("[data-browsing]")!.checkVisibility()) return;
    await showView(tableOrder(el)!, "menu", { scripted: true });
    await flush(el);
  }

  const panelOf = (el: TillApp) => {
    const [panel] = panels(el);
    if (!panel!.checkVisibility()) throw new Error("the panel read must be on screen");
    return {
      heading: panel!.querySelector(".other-draft-title")!.textContent!.trim(),
      lines: [...panel!.querySelectorAll("[data-other-draft-line]")].map((one) =>
        one.textContent!.replace(/\s+/g, " ").trim(),
      ),
      sends: panel!.querySelector("[data-draft-action]") !== null,
      takeOver: panel!.querySelector<HTMLElement>("[data-take-over]"),
    };
  };
  const dialogOpen = (el: TillApp) =>
    screen(el).querySelector<HTMLElement & { open: boolean }>("[data-take-over-dialog]")!.open;

  async function takeOver(el: TillApp): Promise<void> {
    await onOrder(el);
    panelOf(el).takeOver!.click();
    await flush(el);
    screen(el).querySelector<HTMLElement>("[data-take-over-confirm]")!.click();
    await flush(el, 6);
  }

  it("A773 Pay requires takeover before paying a colleague's bill", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "bill.unsent_dishes",
        billId: "wo-4",
        owners: [{ personId: ALEX, name: "Alex", quantity: "2.000" }],
      }),
    });
    savedBy(ALEX, "Alex", "offer-beer", "offer-flan");
    await openAs(el, SAM, "Sam");
    emit(tableOrder(el)!, "pay-tab", { method: "cash", tendered: "3.00" });
    await flush(el, 6);
    expect(banner(el)?.textContent ?? "").toContain(
      t("table.draft_taken_over_unsaved").replace("{name}", "Alex"),
    );
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    await takeOver(el);
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(panels(el)).toEqual([]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(server.drafts.map((draft) => [draft.billId, draft.ownerId])).toEqual([["wo-4", SAM]]);
  });

  it("shows no read-only panel when only the person's own draft is on the party", async () => {
    const { el } = await mountApp();
    savedBy(SAM, "Sam", "offer-flan");
    await openAs(el, SAM, "Sam");

    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(panels(el)).toEqual([]);
  });

  it("two operators: Sam sees Alex's draft read-only, takes it over after confirming, and Alex then sees it taken over by Sam", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({
      heading: "Alex has an unsent order",
      lines: ["Beer ×1"],
      sends: false,
    });

    await onOrder(el);
    panelOf(el).takeOver!.click();
    await flush(el);
    expect(dialogOpen(el)).toBe(true);
    screen(el).querySelector<HTMLElement>("[data-take-over-cancel]")!.click();
    await flush(el);
    expect(dialogOpen(el)).toBe(false);
    expect(api.takeOverDraft).not.toHaveBeenCalled();

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      alexs.id,
      {
        revision: alexs.revision,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: alexs.id,
          draftRevision: alexs.revision,
        },
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(dialogOpen(el)).toBe(false);
    expect(panels(el)).toEqual([]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    await browsing(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: alexs.id, revision: alexs.revision + 1 }),
      expect.anything(),
    );
    expect(server.drafts.map(({ ownerId, lines }) => ({ ownerId, lines: lines.length }))).toEqual([
      { ownerId: SAM, lines: 2 },
    ]);

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);
    await openAs(el, ALEX, "Alex");

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({
      heading: "Taken over by Sam",
      lines: ["Beer ×1", "Flan ×1"],
      sends: false,
    });
    await onOrder(el);
    expect(panelOf(el).takeOver).not.toBeNull();
  });

  it("takes over this bill in place without absorbing the taker's other bill", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer", "offer-flan");
    const sams = savedBy(SAM, "Sam", "offer-flan", "offer-steak");
    sams.billId = "wo-check";
    server.drafts.find((draft) => draft.id === sams.id)!.billId = "wo-check";
    const before = structuredClone(sams);
    await openAs(el, SAM, "Sam");
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      alexs.id,
      {
        revision: alexs.revision,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: alexs.id,
          draftRevision: alexs.revision,
        },
        submissionId: expect.any(String),
      },
      expect.anything(),
    );
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(server.drafts.find((draft) => draft.id === sams.id)).toEqual(before);
    expect(panels(el)).toEqual([]);
    await browsing(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Steak");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: alexs.id, revision: alexs.revision + 1 }),
      expect.anything(),
    );
    expect(server.drafts.find((draft) => draft.id === sams.id)).toEqual(before);
  });

  it("retains Alex's refused save separately and shows Sam's saved bill read-only", async () => {
    const { el } = await mountApp();
    await openAs(el, ALEX, "Alex");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    const alexs = structuredClone(server.drafts[0]!);
    server.personId = SAM;
    server.personName = "Sam";
    server.takeOver("v1", alexs.id, alexs.revision);
    server.personId = ALEX;
    server.personName = "Alex";

    await browsing(el);

    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    await flush(el);

    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(banner(el)!.textContent).toBe(
      "Sam has taken over this order. Your last change was not saved.",
    );
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer", "Flan"]);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({ heading: "Taken over by Sam", lines: ["Beer ×1"] });
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);

    await browsing(el);

    await tap(el, "Steak");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer", "Flan"]);
    expect(server.drafts).toHaveLength(1);
  });

  it("takes over only the saved bill without retrying Sam's retained failed save", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce(new TypeError("Failed to fetch")),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);

    await takeOver(el);

    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(dialogOpen(el)).toBe(false);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(server.drafts.find((draft) => draft.id === alex.id)?.ownerId).toBe(SAM);
    expect(server.drafts).toHaveLength(1);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("still says the change was not saved when the waiter leaves a bill taken over from under an edit", async () => {
    const { el } = await mountApp();
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);

    await back(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toBe(
      "Alex has taken over this order. Your last change was not saved.",
    );
  });

  it("shows a known takeover refusal without saving or merging the retained candidate", async () => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    const before = structuredClone(alex);
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);

    await takeOver(el);

    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(server.drafts).toEqual([before]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("says a take-over that got no answer, having read the drafts again", async () => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    const reads = api.listDrafts.mock.calls.length;

    await takeOver(el);

    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(dialogOpen(el)).toBe(false);
  });

  it.each([
    ["draft.not_found", t("table.take_over_gone")],
    ["draft.already_submitted", t("table.take_over_sent")],
    ["draft.taken_over", t("table.take_over_changed")],
    ["party.not_open", codeMessage("party.not_open")],
  ])("says a take-over refused %s in words for what changed", async (code, words) => {
    const { el } = await mountApp({
      takeOverDraft: vi.fn().mockRejectedValue({ code, status: 409 }),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");

    await takeOver(el);

    expect(banner(el)!.textContent).toContain(words);
  });

  it("says nothing of a take-over that answers after Sam has signed out", async () => {
    let refuse!: (error: unknown) => void;
    const { el } = await mountApp({
      takeOverDraft: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    await takeOver(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);
    await signIn(el, ALEX, "Alex");

    refuse(new TypeError("Failed to fetch"));
    await flush(el, 6);

    expect(banner(el)).toBeNull();
  });

  it("locks the screen, ends no server session, and keeps Sam's lines for Sam, when a take-over is refused for Sam", async () => {
    let refuse!: (error: unknown) => void;
    const { el } = await mountApp({
      takeOverDraft: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await openAs(el, SAM, "Sam");
    await tap(el, "Flan");
    savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    await takeOver(el);
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    const reads = api.listDrafts.mock.calls.length;

    refuse({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);

    expect(lock(el)).not.toBeNull();
    expect(shell(el)).toBeNull();
    expect(banner(el)).toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    expect(api.listDrafts.mock.calls.length).toBe(reads);

    await openAs(el, "p-kim", "Kim");
    expect(retainedCandidate(el)).toBeNull();
    expect(banner(el)).toBeNull();
    emit(shell(el), "logout");
    await flush(el, 6);
    await openAs(el, SAM, "Sam");
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
  });

  it("sends no takeover as the next person when it was waiting on Sam's already-sent save at sign-out", async () => {
    const { el } = await mountApp();
    await openAs(el, SAM, "Sam");
    const answer = holdNextSave();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Flan");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    const alex = savedBy(ALEX, "Alex", "offer-beer");
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    emit(shell(el), "take-over-draft", { draftId: alex.id, revision: alex.revision });
    await flush(el, 6);
    expect(api.takeOverDraft).not.toHaveBeenCalled();

    emit(shell(el), "logout");
    await flush(el);
    await signIn(el, "p-kim", "Kim");
    answer();
    await flush(el, 8);

    expect(api.takeOverDraft).not.toHaveBeenCalled();
    expect(server.drafts.find((each) => each.id === alex.id)!.ownerId).toBe(ALEX);
    expect(banner(el)).toBeNull();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("answers a take-over asked for with no table's draft open, sending nothing", async () => {
    const { el } = await mountApp();
    await flush(el);
    await signIn(el, SAM, "Sam");

    emit(shell(el), "take-over-draft", { draftId: "draft-1", revision: 0 });
    await flush(el);

    expect(api.takeOverDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it.each([
    ["no name", { ownerName: "" }],
    ["nothing about who", {}],
  ])(
    "says someone else took it over, and the change was not saved, when the refusal carries %s",
    async (_case, carries) => {
      const { el } = await mountApp({
        saveDraft: vi.fn(server.saveDraft).mockRejectedValueOnce({
          code: "draft.taken_over",
          status: 409,
          ...carries,
        }),
      });
      await openAs(el, ALEX, "Alex");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await tap(el, "Beer");
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
      await flush(el);

      expect(banner(el)!.textContent).toBe(
        "Someone else has taken over this order. Your last change was not saved.",
      );
    },
  );

  it("says the change was not saved when Alex's Send finds the draft taken over by Sam", async () => {
    const { el } = await mountApp();
    await openAs(el, ALEX, "Alex");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await tap(el, "Beer");
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
    const alexs = structuredClone(server.drafts[0]!);
    server.personId = SAM;
    server.personName = "Sam";
    server.takeOver("v1", alexs.id, alexs.revision);
    server.personId = ALEX;
    server.personName = "Alex";
    await browsing(el);
    press(el, "Flan");

    await act(el, "fire-all");

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toBe(
      "Sam has taken over this order. Your last change was not saved.",
    );
    await onOrder(el);
    expect(panelOf(el).heading).toBe("Taken over by Sam");
  });

  it("shows other people's drafts on a tablet's Order screen, and takes one over there", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      smallScreen: true,
    });
    savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    await flush(el);

    await onOrder(el);

    expect(panelOf(el).heading).toBe("Alex has an unsent order");
    await takeOver(el);

    expect(dialogOpen(el)).toBe(false);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(panels(el)).toEqual([]);
  });

  it("names the other drafts' dishes again when the table's menu is published anew", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const state = (versionId: string) => ({
        service: {
          open: true,
          zoneOpen: true,
          periodName: null,
          periodOccurrenceKey: null,
          keepOpen: null,
          closedZoneName: null,
        },
        menus: [{ menuId: "lunch", versionId, orderable: true, endedPeriodName: null }],
        unavailable: { products: [], optionLabels: [] },
      });
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
      savedBy(ALEX, "Alex", "offer-beer");
      await openAs(el, SAM, "Sam");
      await onOrder(el);
      expect(panelOf(el).lines).toEqual(["Beer ×1"]);
      const v2 = zoneOffers("v2");
      api.listZoneOffers.mockResolvedValue({
        ...v2,
        offers: v2.offers.map((each) =>
          each.id === "offer-beer" ? { ...each, name: "Caña" } : each,
        ),
      });
      api.menuState.mockResolvedValue(state("v2"));

      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      await onOrder(el);

      expect(panelOf(el).lines).toEqual(["Caña ×1"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the drafts again and says so, sending nothing more, when Alex changed the draft before Sam's take-over", async () => {
    const { el } = await mountApp();
    const alexs = savedBy(ALEX, "Alex", "offer-beer");
    await openAs(el, SAM, "Sam");
    server.personId = ALEX;
    server.save("v1", {
      billId: "wo-4",
      draftId: alexs.id,
      revision: alexs.revision,
      lines: [line("offer-beer", "2")],
    });
    server.personId = SAM;
    const reads = api.listDrafts.mock.calls.length;

    await takeOver(el);

    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("table.take_over_changed"));
    expect(dialogOpen(el)).toBe(false);
    await onOrder(el);
    expect(panelOf(el)).toMatchObject({ heading: "Alex has an unsent order", lines: ["Beer ×2"] });
    expect(rows(el)).toEqual(["Beer ×2"]);
    expect(draft(el).editsLocked).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    expect(api.takeOverDraft).toHaveBeenCalledOnce();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });
});

describe("till-app: a menu published while a table's draft is open (D9)", () => {
  const state = (versionId: string, soldOut: string[] = []) => ({
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    menus: [{ menuId: "lunch", versionId, orderable: true, endedPeriodName: null }],
    unavailable: { products: soldOut, optionLabels: [] },
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el, 6);
  }

  /** Lets a debounced save go out and answer. */
  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");
  const refreshText = (el: TillApp) => refresh(el)!.shadowRoot!.textContent!.replace(/\s+/g, " ");
  const versions = () =>
    server.drafts.flatMap((each) =>
      each.lines.map((line) => `${line.menuItemId} ${line.menuVersionId}`),
    );

  async function publish(el: TillApp, prices: Record<string, string> = {}): Promise<void> {
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", prices));
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);
  }

  async function answerRefresh(el: TillApp, button: "confirm" | "cancel"): Promise<void> {
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${button}]`)!.click();
    await flush(el);
  }

  it("shows a price the publish changed in the draft and waits; Confirm saves the lines under the new version", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    await publish(el, { Beer: "6.00" });

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    expect(refreshText(el)).not.toContain("Flan");
    expect(versions()).toEqual(["offer-beer v1", "offer-flan v1"]);
    await answerRefresh(el, "confirm");
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v2", "offer-flan v2"]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("takes the new version without asking, and saves it, when nothing in the draft changed", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);

    await publish(el, { Steak: "12.00" });
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v2"]);
  });

  it("keeps the draft as it was on Cancel, and a later poll does not ask again", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    await publish(el, { Beer: "6.00" });

    await answerRefresh(el, "cancel");
    await saved(el);
    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });

  it("asks nothing while a send is out, and asks at the next poll once it has answered", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    let answer!: () => void;
    const take = server.submitDraft.getMockImplementation()!;
    server.submitDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return take(...args);
    });
    await toggle(el, "Flan");
    await act(el, "fire-selected");

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while a save is out, and asks at the next poll once it has answered", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answer!: () => void;
    const keep = server.saveDraft.getMockImplementation()!;
    server.saveDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return keep(...args);
    });
    await tap(el, "Beer");
    await saved(el);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €10.00 → €12.00");
  });

  it("asks nothing while Move to is open, and asks at the next poll once it is closed", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await userEvent.click(
      [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.querySelector(".name")?.textContent === "Beer",
      )!,
    );
    await flush(el);
    await saved(el);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(refresh(el)).toBeNull();
    const screen = tableOrder(el)!.shadowRoot!;
    await toggle(el, "Beer");
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    await flush(el);
    expect(
      screen.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!.open,
    ).toBe(true);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    const dialog = screen.querySelector<HTMLElement>("[data-draft-move-sheet]")!;
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-step-sheet-dismiss", resolve, { once: true }),
    );
    await moveSheetShown(screen);
    await userEvent.keyboard("{Escape}");
    await closed;
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("offers no repricing of another editor's saved bill before or after cancelling takeover", async () => {
    server.personId = "p-alex";
    server.personName = "Alex";
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over]")!.click();
    await flush(el);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    screen.querySelector<HTMLElement>("[data-take-over-cancel]")!.click();
    await flush(el);
    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("asks nothing while a dish's choices are open in the table's menu, and asks at the next poll once they are closed", async () => {
    const withChoices = (each: ZoneOffers): ZoneOffers => ({
      ...each,
      offers: each.offers.map((dish) =>
        dish.name !== "Steak"
          ? dish
          : {
              ...dish,
              offeredModifiers: [
                {
                  kind: "options" as const,
                  id: "list-cooked",
                  name: "Cooked",
                  customerName: null,
                  kitchenName: null,
                  defaultLabelId: null,
                  publishedDefaultLabelId: null,
                  labels: [
                    {
                      id: "rare",
                      name: "Rare",
                      customerName: null,
                      kitchenName: null,
                      available: true,
                    },
                  ],
                },
              ],
            },
      ),
    });
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi.fn().mockResolvedValue(withChoices(zoneOffers("v1"))),
    });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    await tap(el, "Steak");
    const picker = () => browser(el)!.shadowRoot!.querySelector("till-modifier-picker");
    expect(picker()).not.toBeNull();

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    pickerCancel(picker()!).click();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while another card on the order's tab has a dialog open, and asks at the next poll once it is closed", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        capabilities: [...till().capabilities, "take-orders"],
      }),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table("t9", "9", null)]),
      menuState: vi.fn().mockResolvedValue(state("v1")),
    });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    floor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    await flush(el);
    const seat = floor(el)!.shadowRoot!.querySelector("till-seat-dialog");
    expect(seat).not.toBeNull();

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    panelBackButton(seat!.renderRoot.querySelector("wt-top-bar")!).click();
    await flush(el);
    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  it("asks nothing while a take-over is out, and asks at the next poll once it has answered", async () => {
    server.personId = "p-alex";
    server.personName = "Alex";
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answer!: () => void;
    const take = server.takeOverDraft.getMockImplementation()!;
    server.takeOverDraft.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return take(...args);
    });
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order", { scripted: true });
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over]")!.click();
    await flush(el);
    screen.querySelector<HTMLElement>("[data-take-over-confirm]")!.click();
    await flush(el, 6);

    await publish(el, { Beer: "6.00" });
    expect(refresh(el)).toBeNull();
    answer();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(refreshText(el)).not.toContain("Beer");
    expect(refreshText(el)).toContain("Flan €5.00");
  });

  it("still asks at the next poll when the publish's own offers read was overtaken by another read", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    let answerPollRead!: (offers: ZoneOffers) => void;
    api.listZoneOffers.mockImplementationOnce(
      () => new Promise<ZoneOffers>((resolve) => (answerPollRead = resolve)),
    );
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));
    api.submitDraft.mockRejectedValueOnce({
      code: "product.unavailable",
      status: 409,
      productId: "product-offer-flan",
    });
    await act(el, "fire-all");
    answerPollRead(zoneOffers("v2", { Beer: "6.00" }));
    await flush(el);

    await poll(el);

    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
  });

  /** Beer saved on Table 4 under v0, a version this till never read. */
  function savedUnderV0(): void {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-beer",
          variantId: null,
          menuVersionId: "v0",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
  }

  it("asks nothing about a line saved under another version while the offers cannot be read again, and asks at the next poll", async () => {
    savedUnderV0();
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockRejectedValueOnce({ code: "server.internal", status: 500 })
        .mockResolvedValue(zoneOffers("v1")),
    });

    await openTable(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(2);
    expect(refresh(el)).toBeNull();

    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(3);
    expect(refreshText(el)).toContain("Beer €5.00");
  });

  it("reads the offers once when a poll comes while the read for a line saved under another version is out", async () => {
    savedUnderV0();
    let answer!: (offers: ZoneOffers) => void;
    const { el } = await mountApp({
      menuState: vi.fn().mockResolvedValue(state("v1")),
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve))),
    });
    await openTable(el);

    await poll(el);
    expect(api.listZoneOffers).toHaveBeenCalledTimes(2);
    answer(zoneOffers("v1"));
    await flush(el);

    expect(refreshText(el)).toContain("Beer €5.00");
  });

  it("does not ask again at the next poll about a price Send found changed and the person put aside", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.listZoneOffers.mockResolvedValue(zoneOffers("v2", { Beer: "6.00" }));
    api.submitDraft.mockRejectedValueOnce({
      code: "menu.version_changed",
      status: 409,
      menus: [{ menuId: "lunch", liveVersionId: "v2" }],
    });
    await act(el, "fire-all");
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    await answerRefresh(el, "cancel");
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
  });

  it("says a send adding too many of one dish is refused in its own words, not the generic table error", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.submitDraft.mockRejectedValueOnce({ code: "tab.portions_too_many", status: 400 });

    await act(el, "fire-all");
    await flush(el);

    expect(banner(el)?.textContent).toContain(codeMessage("tab.portions_too_many"));
    expect(banner(el)?.textContent).not.toContain(t("table.error"));
  });

  it("says a saved draft adding too many of one dish is refused in its own words, not the generic table error", async () => {
    const { el } = await mountApp();
    await openTable(el);
    api.saveDraft.mockRejectedValueOnce({ code: "tab.portions_too_many", status: 400 });

    await tap(el, "Beer");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
    await flush(el, 6);

    expect(banner(el)?.textContent).toContain(codeMessage("tab.portions_too_many"));
    expect(banner(el)?.textContent).not.toContain(t("table.error"));
  });

  it("adopts nothing onto another line when the server's draft replaced the lines while it asked", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    await publish(el, { Beer: "6.00" });
    expect(refreshText(el)).toContain("Beer €5.00 → €6.00");
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      const answer = server.flagged(structuredClone(server.save(partyId, save)));
      answer.lines.reverse();
      return server.snapshot(answer);
    });
    draft(el).setLineQuantity(1, "2");
    await saved(el);
    expect(rows(el)).toEqual(["Flan ×2", "Beer ×1"]);

    await answerRefresh(el, "confirm");

    expect(rows(el)).toEqual(["Flan ×2", "Beer ×1"]);
    expect(draft(el).lines.map((line) => line.product.menuVersionId)).toEqual(["v1", "v1"]);
  });

  it("asks nothing, and keeps the draft as it was, when the new offers cannot be read", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await saved(el);
    api.listZoneOffers.mockRejectedValue({ code: "server.internal", status: 500 });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v1"]);
  });

  it("does not ask again about a line put aside when a publish's offers cannot be read", async () => {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-beer",
          variantId: null,
          menuVersionId: "v0",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await answerRefresh(el, "cancel");
    api.listZoneOffers.mockRejectedValue({ code: "server.internal", status: 500 });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refresh(el)).toBeNull();
    expect(versions()).toEqual(["offer-beer v0"]);
  });

  it("heads a line the publish took off the menu as staying unsent", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Flan");
    await saved(el);
    const v2 = zoneOffers("v2");
    api.listZoneOffers.mockResolvedValue({
      ...v2,
      offers: v2.offers.filter((each) => each.id !== "offer-flan"),
    });
    api.menuState.mockResolvedValue(state("v2"));

    await poll(el);

    expect(refreshText(el)).toContain(t("basket_refresh.blocked_send"));
    expect(refreshText(el)).toContain("Flan is no longer on this menu");
  });

  it("flags a line the publish took off the menu once its offers are read, even with the question put aside", async () => {
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);
    const v2 = zoneOffers("v2");
    api.listZoneOffers.mockResolvedValue({
      ...v2,
      offers: v2.offers.filter((each) => each.id !== "offer-flan"),
    });
    api.menuState.mockResolvedValue(state("v2"));
    await poll(el);

    await answerRefresh(el, "cancel");

    expect(draft(el).lines.map((line) => line.blocked)).toEqual([undefined, "removed"]);
  });

  it("never re-prices another person's draft", async () => {
    server.personId = "p-alex";
    server.personName = "Alex";
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-beer",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state("v1")) });
    await openTable(el);

    await publish(el, { Beer: "6.00" });
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(versions()).toEqual(["offer-beer v1"]);
  });
});

describe("till-app: a draft read from the server with a line on an earlier menu version", () => {
  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  function savedAt(version: string, ...menuItemIds: string[]): void {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: menuItemIds.map((menuItemId) => ({
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        menuItemId,
        variantId: null,
        menuVersionId: version,
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        noMerge: false,
      })),
    });
  }

  const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");
  const changedLines = (el: TillApp) =>
    [...refresh(el)!.shadowRoot!.querySelectorAll("[data-changed] li")].map((line) =>
      line.textContent!.replace(/\s+/g, " ").trim(),
    );

  it("asks to confirm the line at its new price alone, and saves it under the live version on Confirm", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(zoneOffers("v2", { Beer: "6.00" })),
    });

    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(changedLines(el)).toEqual(["Beer €6.00"]);
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el);
    await saved(el);
    expect(server.drafts[0]!.lines.map((line) => line.menuVersionId)).toEqual(["v2"]);
  });

  it("reads the offers again, and asks nothing, when a line names a version newer than the one this till read", async () => {
    savedAt("v2", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi
        .fn()
        .mockResolvedValueOnce(zoneOffers("v1"))
        .mockResolvedValue(zoneOffers("v2", { Beer: "6.00" })),
    });

    await openTable(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(server.drafts[0]!.lines.map((line) => line.menuVersionId)).toEqual(["v2"]);
    expect(
      draft(el).lines.map((line) => [
        line.product.menuVersionId,
        line.product.unitPrice,
        line.earlierPriceUnknown,
      ]),
    ).toEqual([["v2", "6.00", undefined]]);
  });

  it("asks nothing, and saves nothing, when every line is on the live version", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp();

    await openTable(el);
    await saved(el);

    expect(refresh(el)).toBeNull();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("asks again at Send, rather than sending, when the question was put aside", async () => {
    savedAt("v1", "offer-beer");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue(zoneOffers("v2")),
      submitDraft: vi.fn(server.submitDraft).mockRejectedValueOnce({
        code: "menu.version_changed",
        status: 409,
        menus: [{ menuId: "lunch", liveVersionId: "v2" }],
      }),
    });
    await openTable(el);
    refresh(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!.click();
    await flush(el);

    await act(el, "fire-all");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(changedLines(el)).toEqual(["Beer €5.00"]);
    expect(rows(el)).toEqual(["Beer ×1"]);
  });
});

describe("till-app: a draft line that cannot be sold now", () => {
  const state = (soldOut: string[]) => ({
    service: {
      open: true,
      zoneOpen: true,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
    menus: [{ menuId: "lunch", versionId: "v1", orderable: true, endedPeriodName: null }],
    unavailable: { products: soldOut, optionLabels: [] },
  });

  async function saved(el: TillApp): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  const screen = (el: TillApp) => tableOrder(el)!.shadowRoot!;
  const flagText = (el: TillApp) =>
    [...screen(el).querySelectorAll("till-basket")]
      .flatMap((basket) => [
        ...basket.shadowRoot!.querySelectorAll("[data-draft-row] .row-name .not-offered"),
      ])
      .map((marker) => marker.textContent!.trim());
  const sentNames = (call = 0) =>
    server
      .sentGroups(api.submitDraft.mock.calls[call]![2])
      .flatMap((group) => group.lines.map((line) => line.menuItemId));

  it("shows the server refusal on the line and the foot's Send leaves it out, sending the rest", async () => {
    server.unavailable.add("offer-flan");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    expect(flagText(el)).toEqual([t("basket.blocked.server")]);
    expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
    await act(el, "send-all");

    expect(sentNames()).toEqual(["offer-beer"]);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-flan"]);
  });

  it("shows a line the till's own poll flags, and selected Fire leaves it out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { el } = await mountApp({
        menuState: vi.fn().mockResolvedValue(state(["product-offer-flan"])),
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
      expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
      await act(el, "fire-all");

      expect(sentNames()).toEqual(["offer-beer"]);
      expect(rows(el)).toEqual(["Flan ×1"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flags a line of a draft read from the server that the table's offers say is sold out", async () => {
    server.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: ["offer-beer", "offer-flan"].map((menuItemId) => ({
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        menuItemId,
        variantId: null,
        menuVersionId: "v1",
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        noMerge: false,
      })),
    });
    const offers = zoneOffers("v1");
    const { el } = await mountApp({
      listZoneOffers: vi.fn().mockResolvedValue({
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, available: false } : each,
        ),
      }),
    });

    await openTable(el);

    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
  });

  describe("a draft line with an extra, read from the server", () => {
    function savedBeerWithLemon(): void {
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: [
          {
            slot: 0,
            joinGroupId: null,
            afterGroupId: null,
            menuItemId: "offer-beer",
            variantId: null,
            menuVersionId: "v1",
            options: [],
            extras: [{ listId: "beer-extras", picks: [{ productId: "p-lemon", quantity: 1 }] }],
            note: null,
            quantity: "1",
            courseId: null,
            noMerge: false,
          },
        ],
      });
    }

    /** Beer offers a lemon extra, and is sold in a measure when `measured`. */
    function beerWithLemon(measured: boolean): ZoneOffers {
      const offers = zoneOffers("v1");
      return {
        ...offers,
        offers: offers.offers.map((each) =>
          each.id !== "offer-beer"
            ? each
            : {
                ...each,
                unit: measured ? { ...unit, measure: true as const } : unit,
                offeredModifiers: [
                  {
                    kind: "extras" as const,
                    id: "beer-extras",
                    name: "Extras",
                    customerName: null,
                    kitchenName: null,
                    minPicks: 0,
                    maxPicks: null,
                    items: [
                      {
                        portion: "1",
                        unit,
                        presentation: {
                          name: "Lemon",
                          customerName: null,
                          kitchenName: null,
                          variantName: null,
                          variantCustomerName: null,
                          variantKitchenName: null,
                        },
                        productId: "p-lemon",
                        name: "Lemon",
                        customerName: null,
                        kitchenName: null,
                        price: "0.50",
                        maxQuantity: 1,
                        preselected: false,
                        addAllergens: null,
                        suitableFor: [],
                        image: null,
                        available: true,
                      },
                    ],
                  },
                ],
              },
        ),
      };
    }

    it("is flagged, and not sent, once its dish is sold in a measure", async () => {
      savedBeerWithLemon();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(beerWithLemon(true)),
      });

      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      await act(el, "send-all");
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      expect(api.submitDraft).not.toHaveBeenCalled();
    });

    it("is not flagged while its dish is not sold in a measure", async () => {
      savedBeerWithLemon();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(beerWithLemon(false)),
      });

      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([]);
    });
  });

  describe("a line whose dish is now sold only as an extra", () => {
    const onlyFlanAsExtra = (): ZoneOffers => {
      const offers = zoneOffers("v1");
      return {
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, ordering: "not_sold_separately" as const } : each,
        ),
      };
    };

    function savedBeerAndFlan(): void {
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: ["offer-beer", "offer-flan"].map((menuItemId) => ({
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId,
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        })),
      });
    }

    it("is shown flagged in words for why, and Remove takes it out and saves that", async () => {
      savedBeerAndFlan();
      const { el } = await mountApp({
        listZoneOffers: vi.fn().mockResolvedValue(onlyFlanAsExtra()),
      });
      await openTable(el);

      expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);

      screen(el).querySelector<HTMLElement>('[data-flag-remove="1"]')!.click();
      await saved(el);

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-beer"]);
    });

    it("keeps its flag when a later poll finds nothing sold out", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        savedBeerAndFlan();
        server.unavailable.add("offer-flan");
        const { el } = await mountApp({
          listZoneOffers: vi.fn().mockResolvedValue(onlyFlanAsExtra()),
          menuState: vi.fn().mockResolvedValue(state([])),
        });
        await openTable(el);
        vi.advanceTimersByTime(15_000);
        await flush(el, 6);

        expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
        await act(el, "send-all");
        expect(sentNames()).toEqual(["offer-beer"]);
        expect(rows(el)).toEqual(["Flan ×1"]);
        expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("says a save refused for it in the refusal's own words", async () => {
      const { el } = await mountApp({
        saveDraft: vi
          .fn()
          .mockRejectedValue({ code: "product.not_sold_separately", status: 409, productId: "x" }),
      });
      await openTable(el);
      await tap(el, "Beer");
      await saved(el);

      expect(banner(el)!.textContent).toContain(codeMessage("product.not_sold_separately"));
    });

    it("reads the table's offers again after such a refused save, and flags the line", async () => {
      const { el } = await mountApp({
        saveDraft: vi
          .fn(server.saveDraft)
          .mockRejectedValueOnce({ code: "product.not_sold_separately", status: 409 }),
      });
      await openTable(el);
      api.listZoneOffers.mockResolvedValue(onlyFlanAsExtra());
      await tap(el, "Flan");
      await saved(el);

      expect(flagText(el)).toEqual([t("basket.blocked.not_sold_separately")]);
    });
  });

  it("takes a flagged line out on Remove, and saves that", async () => {
    server.unavailable.add("offer-flan");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    screen(el).querySelector<HTMLElement>('[data-flag-remove="1"]')!.click();
    await saved(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-beer"]);
  });

  it("keeps a flagged line on Keep, still flagged and not sent, and sends it once it can be sold again", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { el } = await mountApp({
        menuState: vi.fn().mockResolvedValue(state(["product-offer-flan"])),
      });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      screen(el).querySelector<HTMLElement>('[data-flag-keep="1"]')!.click();
      await flush(el);
      await act(el, "fire-all");
      expect(sentNames(0)).toEqual(["offer-beer"]);
      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);

      api.menuState.mockResolvedValue(state([]));
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      expect(flagText(el)).toEqual([]);
      await act(el, "fire-all");

      expect(sentNames(1)).toEqual(["offer-flan"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a flag only the server gave once a later poll finds the dish can be sold", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      server.unavailable.add("offer-flan");
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state([])) });
      await openTable(el);
      await tap(el, "Flan");
      await saved(el);
      expect(flagText(el)).toEqual([t("basket.blocked.server")]);

      server.unavailable.clear();
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);

      expect(flagText(el)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flags the line again, and sends nothing, when a poll dropped the server's flag and the send is then refused as sold out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      server.unavailable.add("offer-flan");
      const { el } = await mountApp({ menuState: vi.fn().mockResolvedValue(state([])) });
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Flan");
      await saved(el);
      vi.advanceTimersByTime(15_000);
      await flush(el, 6);
      expect(flagText(el)).toEqual([]);
      const offers = zoneOffers("v1");
      api.listZoneOffers.mockResolvedValue({
        ...offers,
        offers: offers.offers.map((each) =>
          each.id === "offer-flan" ? { ...each, available: false } : each,
        ),
      });
      api.submitDraft.mockRejectedValueOnce({
        code: "product.unavailable",
        status: 409,
        productId: "product-offer-flan",
      });

      await act(el, "fire-all");

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
      expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual([
        "offer-beer",
        "offer-flan",
      ]);
      expect(flagText(el)).toEqual([t("basket.blocked.unavailable")]);
      expect(screen(el).querySelector('[data-flag-remove="0"]')).toBeNull();
      expect(screen(el).querySelector('[data-flag-remove="1"]')).not.toBeNull();
      expect(screen(el).querySelector('[data-flag-keep="1"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends nothing, and says why, when every line is flagged", async () => {
    server.unavailable.add("offer-flan");
    server.unavailable.add("offer-beer");
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Flan");
    await saved(el);

    expect(flagText(el)).toEqual([t("basket.blocked.server"), t("basket.blocked.server")]);
    expect(
      screen(el).querySelector<HTMLElement & { disabled: boolean }>(
        '[data-draft-action="send-all"]',
      )!.disabled,
    ).toBe(true);
    await act(el, "send-all");
    expect(rows(el)).toEqual(["Beer ×1", "Flan ×1"]);
    expect(screen(el).querySelector("[data-draft-preview]")).toBeNull();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  describe("a line kept while its menu was off the zone", () => {
    const menuOff = (): ZoneOffers => ({
      ...zoneOffers("v1"),
      menus: [],
      offers: [],
      defaultMenuId: null,
    });
    const at = (versionId: string) => ({
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      menus: [{ menuId: "lunch", versionId, orderable: true, endedPeriodName: null }],
      unavailable: { products: [], optionLabels: [] },
    });
    const refresh = (el: TillApp) => el.shadowRoot!.querySelector("till-basket-refresh-dialog");

    function savedBeer(over: Partial<FreshDraftLineInput> = {}): void {
      server.save("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        lines: [
          {
            slot: 0,
            joinGroupId: null,
            afterGroupId: null,
            menuItemId: "offer-beer",
            variantId: null,
            menuVersionId: "v1",
            options: [],
            extras: [],
            note: null,
            quantity: "1",
            courseId: null,
            noMerge: false,
            ...over,
          },
        ],
      });
    }

    async function answerRefresh(el: TillApp, button: "confirm" | "cancel"): Promise<void> {
      refresh(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${button}]`)!.click();
      await flush(el);
    }

    /** Opens Table 4 while the zone offers no menu; the question that raises is still open. */
    async function openWithMenuOff(): Promise<TillApp> {
      const { el } = await mountApp({ listZoneOffers: vi.fn().mockResolvedValue(menuOff()) });
      await openTable(el);
      expect(draft(el).lines.map((line) => line.notOffered)).toEqual([true]);
      expect(refresh(el)).not.toBeNull();
      return el;
    }

    async function poll(el: TillApp, offers: ZoneOffers, version: string): Promise<void> {
      api.listZoneOffers.mockResolvedValue(offers);
      api.menuState.mockResolvedValue(at(version));
      vi.advanceTimersByTime(15_000);
      await flush(el, 8);
    }

    /** Opens Table 4 while the zone offers no menu, puts that question aside, and then lets a poll
     * find `back` offered. */
    async function menuComesBack(back: ZoneOffers, version: string): Promise<TillApp> {
      const el = await openWithMenuOff();
      await answerRefresh(el, "cancel");
      await poll(el, back, version);
      expect(tableOrder(el)!.products.map((product) => product.name)).toContain("Beer");
      return el;
    }

    const changedLines = (el: TillApp) =>
      [...refresh(el)!.shadowRoot!.querySelectorAll("[data-changed] li")].map((line) =>
        line.textContent!.replace(/\s+/g, " ").trim(),
      );

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });
    it("names it and sends it as saved, asking nothing, when the menu is back under the version it was saved at", async () => {
      savedBeer({ quantity: "2", note: "no ice", courseId: "mains" });
      const el = await menuComesBack(zoneOffers("v1"), "v1");

      expect(rows(el)).toEqual(["Beer ×2"]);
      expect(flagText(el)).toEqual([]);
      expect(refresh(el)).toBeNull();
      await act(el, "fire-all");

      expect(
        server.sentGroups(api.submitDraft.mock.calls[0]![2]).flatMap((group) => group.lines),
      ).toEqual([
        {
          menuItemId: "offer-beer",
          quantity: "2",
          menuVersionId: "v1",
          note: "no ice",
          courseId: "mains",
        },
      ]);
    });

    it("asks its price when the menu is back under a newer version, and sends it under that version once confirmed", async () => {
      savedBeer();
      const el = await menuComesBack(zoneOffers("v2", { Beer: "6.00" }), "v2");

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(changedLines(el)).toEqual(["Beer €6.00"]);
      await answerRefresh(el, "confirm");
      await saved(el);
      await act(el, "fire-all");

      expect(sentNames()).toEqual(["offer-beer"]);
      expect(server.sentGroups(api.submitDraft.mock.calls[0]![2])[0]!.lines[0]!.menuVersionId).toBe(
        "v2",
      );
    });

    it("asks its price at the next poll when the menu came back under a newer version while the question raised at opening was still open", async () => {
      savedBeer();
      const el = await openWithMenuOff();
      await poll(el, zoneOffers("v2", { Beer: "6.00" }), "v2");
      expect(rows(el)).toEqual(["Beer ×1"]);

      await answerRefresh(el, "cancel");
      await poll(el, zoneOffers("v2", { Beer: "6.00" }), "v2");

      expect(changedLines(el)).toEqual(["Beer €6.00"]);
    });

    it("stays flagged, and is not sent, when an extra it was saved with is no longer offered with the dish", async () => {
      savedBeer({
        extras: [{ listId: "toppings", picks: [{ productId: "p-olives", quantity: 1 }] }],
      });
      const el = await menuComesBack(zoneOffers("v1"), "v1");

      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      await toggle(el, "Beer");
      expect(
        screen(el).querySelector<HTMLElement & { disabled: boolean }>(
          '[data-draft-action="fire-selected"]',
        )!.disabled,
      ).toBe(true);
      await act(el, "fire-selected");
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(flagText(el)).toEqual([t("basket.blocked.extra")]);
      expect(api.submitDraft).not.toHaveBeenCalled();
    });
  });
});

describe("line-edit unsaved station choice", () => {
  async function opening(sessionActivity?: TillApp["sessionActivity"]) {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Beer",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const mounted = await mountApp({ updateOrderLine, askSaleDeadEnds }, sessionActivity);
    const { el } = mounted;
    const order = await openTable(el);
    const change = () =>
      emit(order, "change-line", {
        lineNo: 1,
        lineName: "Beer",
        patch: { quantity: "2" },
        revision: 0,
        saleLine: { menuItemId: "offer-beer", quantity: "2" },
      });
    change();
    await flush(el);
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-edit-dead-ends]")!;
    const section = dialog.querySelector<TillDeadEndsSection>("till-dead-ends-section")!;
    const choose = async (value = "kitchen") => {
      await section.updateComplete;
      const field = section.shadowRoot!.querySelector<WtCombobox>("wt-combobox")!;
      await chooseOption(field, value);
      await flush(el);
      return field;
    };
    const cancel = () => dialog.querySelector<HTMLElement>("[data-edit-dead-ends-cancel]")!.click();
    return { ...mounted, dialog, section, choose, cancel, change, updateOrderLine };
  }
  function unload() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  async function question(el: TillApp) {
    await flush(el);
    const q =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await q.updateComplete;
    return q;
  }
  for (const route of ["Escape"]) {
    it(`${route} retains station choice until explicit discard without retrying`, async () => {
      const { el, dialog, section, choose, updateOrderLine } = await opening();
      const field = await choose();
      field.focus();
      await userEvent.keyboard("{Escape}");
      const q = await question(el);
      expect(q.open).toBe(true);
      expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
      expect(section.choices.get("0")).toBe("kitchen");
      expect(updateOrderLine).toHaveBeenCalledTimes(1);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect.poll(() => q.open).toBe(false);
      expect(section.choices.get("0")).toBe("kitchen");
      expect(unload()).toBe(true);
      await userEvent.keyboard("{Escape}");
      await question(el);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
      expect(updateOrderLine).toHaveBeenCalledTimes(1);
      expect(unload()).toBe(false);
    });
  }
  it("untouched and reverted choices close directly without retrying", async () => {
    const { el, choose, cancel, updateOrderLine } = await opening();
    await choose();
    expect(unload()).toBe(true);
    await choose("");
    expect(unload()).toBe(false);
    cancel();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect((await question(el)).open).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("untouched choice closes directly", async () => {
    const { el, cancel, updateOrderLine } = await opening();
    expect(unload()).toBe(false);
    cancel();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect((await question(el)).open).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it.each(["own", "other"])(
    "keeps the original line-edit observation after %s bill metadata changes",
    async (which) => {
      const { el, dialog, choose, updateOrderLine } = await opening();
      const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
      const original = { billId, editorVersion, draftId, draftRevision };
      const refreshed = await server.listDrafts("v1");
      const target = which === "own" ? "wo-4" : "wo-7";
      api.listDrafts.mockResolvedValue({
        ...refreshed,
        billEdits: refreshed.billEdits.map((edit) =>
          edit.billId === target ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
        ),
      });
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      await choose();
      dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
      await flush(el, 6);
      if (which === "own") {
        expect(updateOrderLine).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
      } else {
        expect(updateOrderLine).toHaveBeenCalledTimes(2);
        expect(updateOrderLine).toHaveBeenLastCalledWith(
          "wo-4",
          1,
          { quantity: "2", makeAt: "kitchen" },
          0,
          original,
          undefined,
        );
      }
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("retires the selected routing retry when its API is replaced", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    const retry = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    el.api = { ...api } as unknown as TillApi;
    await flush(el, 6);
    retry.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
  });

  it("Confirm accepts the existing exact retry and invalidates pending discard", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!.click();
    await flush(el);
    expect(q.open).toBe(false);
    expect(unload()).toBe(false);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
    expect(updateOrderLine).toHaveBeenLastCalledWith(
      "wo-4",
      1,
      { quantity: "2", makeAt: "kitchen" },
      0,
      tableOrder(el)!.billEdit,
      undefined,
    );
    oldDiscard.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
  });
  it("a child close report cannot clear the selected station", async () => {
    const { el, dialog, section, choose, updateOrderLine } = await opening();
    await choose();
    section.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBe(dialog);
    expect(section.choices.get("0")).toBe("kitchen");
    expect(unload()).toBe(true);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("disconnect invalidates a pending answer and unregisters unload", async () => {
    const { el, dialog, choose, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    el.remove();
    await expect.poll(() => q.open).toBe(false);
    expect(unload()).toBe(false);
    oldDiscard.click();
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("ancestor leave includes the choice but Keep does not run the continuation", async () => {
    const { el, section, choose, updateOrderLine } = await opening();
    await choose();
    const proceed = vi.fn();
    const result = leaveCoordinatorFor(el)!.request({
      scopes: [el],
      reason: "navigation",
      proceed,
    });
    const q = await question(el);
    expect(q.open).toBe(true);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    expect(await result).toBe("kept");
    expect(proceed).not.toHaveBeenCalled();
    expect(section.choices.get("0")).toBe("kitchen");
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("replacement entry rejects departed choices, close reports and Confirm", async () => {
    const { el, dialog, section, choose, change, updateOrderLine } = await opening();
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const oldCancel = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-cancel]")!;
    const oldConfirm = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    updateOrderLine.mockRejectedValueOnce({ code: "station.no_replacement" });
    change();
    await flush(el);
    const replacement =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-edit-dead-ends]")!;
    expect(replacement).not.toBe(dialog);
    expect(q.open).toBe(false);
    expect(unload()).toBe(false);
    oldDiscard.click();
    oldCancel.click();
    oldConfirm.click();
    section.dispatchEvent(
      new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }),
    );
    dialog.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBe(replacement);
    expect(
      replacement.querySelector<TillDeadEndsSection>("till-dead-ends-section")!.choices.size,
    ).toBe(0);
    expect(updateOrderLine).toHaveBeenCalledTimes(2);
    expect(unload()).toBe(false);
  });
  it("reconnect retires the choice when history restores a route outside its order", async () => {
    const { el, host, dialog, section, choose, updateOrderLine } = await opening();
    await choose();
    const oldConfirm = dialog.querySelector<HTMLElement>("[data-edit-dead-ends-retry]")!;
    el.remove();
    expect(unload()).toBe(false);
    history.replaceState(null, "", "/app/tabs/floor");
    host.append(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    expect(unload()).toBe(false);
    section.dispatchEvent(
      new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }),
    );
    oldConfirm.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
  });
  it("operator lock cancels the warning and immediately discards only the local station choice", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el, dialog, choose, updateOrderLine } = await opening(activity as never);
    await choose();
    void dialog.requestClose("escape");
    const q = await question(el);
    expect(q.open).toBe(true);
    const oldDiscard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    config.onIdle();
    await flush(el);
    expect(q.open).toBe(false);
    expect(lock(el)).not.toBeNull();
    expect(unload()).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-edit-dead-ends]")).toBeNull();
    oldDiscard.click();
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledTimes(1);
    expect(api.logout).toHaveBeenCalledOnce();
  });
});

// The split response carries a party revision; the new draft references arrive on the following read.
describe("fresh draft commands", () => {
  it("saves an empty draft and presents the invoice when removing its last unsent dish settles the bill", async () => {
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(), applyAdjustment: vi.fn() });
    const order = await openTable(el);
    await tap(el, "Beer");
    await showView(order, "order", { ifShown: true });
    await vi.waitFor(() => expect(server.drafts[0]?.lines).toHaveLength(1));
    const save = server.saveDraft.getMockImplementation()!;
    server.saveDraft.mockImplementationOnce(async (partyId, ask) => ({
      ...(await save(partyId, ask)),
      invoice: invoiceOf("8.00"),
    }));

    const root = order.shadowRoot!;
    await pressTick(root.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    await userEvent.click(root.querySelector<HTMLElement>("[data-draft-remove]")!);

    expect(rows(el)).toEqual([]);
    expect(root.querySelector("[data-undo]")).not.toBeNull();
    await vi.waitFor(() => expect(server.drafts.flatMap(({ lines }) => lines)).toEqual([]), {
      timeout: 8_000,
    });
    await expect
      .poll(
        () => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
      )
      .toBe("F-0007");
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("keeps fresh-line splitting local without calling the recorded-family command", async () => {
    const split = vi.fn();
    const { el } = await mountApp({ splitHeldLineIntoUnits: split });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>("[data-split-draft-line='0']")!,
    );
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    expect(draft(el).lines.every((line) => line.workingOrderLineId === undefined)).toBe(true);
    expect(split).not.toHaveBeenCalled();
  });
});

describe("A773 Pay saves the bill's New order before payment", () => {
  function saveGate() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const bills = () => [
    {
      workingOrderId: "wo-4",
      revision: 0,
      invoiceType: "F2",
      recipient: null,
      partyId: "v1",
      label: null,
      status: "open",
      total: "3.00",
      outstanding: "3.00",
      hasPayments: false,
      receiptAvailable: false,
      billNumber: 1,
      billName: null,
    },
  ];
  const unsent = {
    code: "bill.unsent_dishes",
    status: 409,
    billId: "wo-4",
    owners: [
      { personId: "p1", name: "Ana", quantity: "1.000" },
      { personId: "p2", name: "Alex", quantity: "2.500" },
    ],
  };

  it.each([
    { status: "open", tender: { method: "cash", tendered: "3.00" }, method: "recordSale" },
    { status: "open", tender: { method: "card", externalRef: "manual-1" }, method: "recordSale" },
    { status: "placed", tender: { method: "cash", tendered: "3.00" }, method: "collectOrder" },
    {
      status: "placed",
      tender: { method: "card", externalRef: "manual-1" },
      method: "collectOrder",
    },
  ])(
    "flushes before $status $tender.method Pay and retains the bill and dishes on refusal",
    async ({ status, tender, method }) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const getPartyBills = vi.fn().mockResolvedValue(bills());
      const { el } = await mountApp({
        getPartyBills,
        mergeBills: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
        recordSale: vi.fn().mockRejectedValue(unsent),
        collectOrder: vi.fn().mockRejectedValue(unsent),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      if (status === "placed") {
        await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
        getPartyBills.mockResolvedValue(bills().map((bill) => ({ ...bill, status })));
        emit(order, "merge-bills", { fromBillId: "wo-check" });
        await flush(el);
      }
      emit(order, "pay-tab", tender);
      await flush(el);
      try {
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api[method]).not.toHaveBeenCalled();
      } finally {
        pending.resolve();
      }
      await flush(el, 8);
      expect(savedLines()).toEqual(["offer-beer ×1"]);
      expect(api[method]).toHaveBeenCalledOnce();
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(el.shadowRoot!.querySelector("till-ticket-screen")).toBeNull();
      expect(banner(el)!.textContent?.trim()).toBe(
        "This bill cannot be paid while it has unsent dishes.",
      );
      expect(api.submitDraft).not.toHaveBeenCalled();
    },
  );

  it.each(["items", "contribution", "share", "rest"])(
    "flushes before opening %s payment",
    async (way) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(order, "bill-pay", { way, lines: [], amount: "3.00" });
      await flush(el);
      try {
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      } finally {
        pending.resolve();
      }
      await flush(el, 8);
      expect(savedLines()).toEqual(["offer-beer ×1"]);
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-4");
    },
  );

  it.each(["pay-tab", "bill-pay"])(
    "sends no %s when the local draft cannot be saved",
    async (kind) => {
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        saveDraft: vi.fn().mockRejectedValue(new TypeError("offline")),
        recordSale: vi.fn().mockRejectedValue(unsent),
        collectOrder: vi.fn().mockRejectedValue(unsent),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el, 8);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(rows(el)).toEqual([]);
      expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
    },
  );
  it.each(["pay-tab", "bill-pay"])(
    "abandons %s when the API changes while saving",
    async (kind) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const recordSale = vi.fn().mockRejectedValue(unsent);
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        recordSale,
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el);
      const replacement = {
        ...api,
        recordSale: vi.fn().mockRejectedValue(unsent),
        getBillBalance: vi.fn(api.getBillBalance),
      };
      el.api = replacement as unknown as TillApi;
      await flush(el);
      pending.resolve();
      await flush(el, 8);
      expect(recordSale).not.toHaveBeenCalled();
      expect(replacement.recordSale).not.toHaveBeenCalled();
      expect(replacement.getBillBalance).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(rows(el)).toEqual([]);
      expect(
        tableOrder(el)!.shadowRoot!.querySelector("[data-draft-candidate]")?.textContent ?? "",
      ).toContain("Beer");
      expect(draft(el).editsLocked).toBe(true);
    },
  );

  it.each(["pay-tab", "bill-pay"])(
    "abandons %s after leaving the table during its save",
    async (kind) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        recordSale: vi.fn().mockRejectedValue(unsent),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el);
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el);
      pending.resolve();
      await flush(el, 8);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(savedLines()).toEqual(["offer-beer ×1"]);
    },
  );
  it("flushes local dishes before Find a bill collects, without sending them", async () => {
    const pending = saveGate();
    const save = server.saveDraft.getMockImplementation()!;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
      }),
      collectOrder: vi.fn().mockRejectedValue(unsent),
      saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
        await pending.promise;
        return save(...args);
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await payFoundTableBill(el, api, { invoiceNumber: null, total: "3.00", stillOwed: "3.00" });
    try {
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.collectOrder).not.toHaveBeenCalled();
    } finally {
      pending.resolve();
    }
    await flush(el, 8);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("keeps an actionable Pay refusal if owner details are unavailable", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills()),
      recordSale: vi
        .fn()
        .mockRejectedValue({ code: "bill.unsent_dishes", billId: "wo-4", owners: [] }),
    });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", tendered: "3.00" });
    await flush(el, 6);
    expect(banner(el)!.textContent).toContain(
      "This bill cannot be paid while it has unsent dishes.",
    );
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("opens a bill payment without saving the draft while a part payment on the bill is out", async () => {
    const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills()),
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "3.00",
        tip: "0.00",
        change: null,
        charged: "3.00",
      }),
      takeBillPayment,
    });
    const order = await openTable(el);
    const payDialog = () => el.shadowRoot!.querySelector<HTMLElement>("till-bill-pay-dialog");
    const inPay = (selector: string) =>
      payDialog()!.shadowRoot!.querySelector<HTMLElement>(selector);
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "3.00" });
    await flush(el, 8);
    await typePay(el, "externalRef", "manual-1");
    await expect.poll(() => inPay("[data-pay-continue]")?.hasAttribute("disabled")).toBe(false);
    inPay("[data-pay-continue]")!.click();
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
    emit(payDialog()!, "bill-pay-close");
    await expect.poll(payDialog).toBeNull();
    await tap(el, "Beer");
    const saves = api.saveDraft.mock.calls.length;

    emit(tableOrder(el)!, "bill-pay", { way: "contribution", lines: [], amount: "3.00" });
    await flush(el, 8);

    expect(api.saveDraft).toHaveBeenCalledTimes(saves);
    expect(payDialog()).not.toBeNull();
    expect((payDialog() as HTMLElement & { busy: boolean }).busy).toBe(true);
    expect(takeBillPayment).toHaveBeenCalledOnce();
  });
});

describe("A773 non-open bill draft restrictions", () => {
  const bill = (status: "open" | "placed" | "settled" | "abandoned") => ({
    workingOrderId: "wo-4",
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    status,
    total: "3.00",
    outstanding: "3.00",
    hasPayments: false,
    receiptAvailable: status !== "open",
    billNumber: status === "abandoned" ? null : 1,
    billName: null,
  });

  it.each(["placed", "settled"] as const)(
    "opening a %s bill keeps its Sent reads but accepts no fresh dishes",
    async (status) => {
      const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue([bill(status)]) });
      const order = await openTable(el);
      await tap(el, "Beer");
      expect(rows(el)).toEqual([]);
      expect(browser(el)!.inert).toBe(false);
      expect(
        browser(el)!.shadowRoot!.querySelector("[data-region=search]")?.hasAttribute("inert"),
      ).toBe(true);
      expect(
        browser(el)!.shadowRoot!.querySelector("[data-menu-content]")?.hasAttribute("inert"),
      ).toBe(true);
      expect(order.orderId).toBe("wo-4");
      expect(order.bills[0]!.status).toBe(status);
      expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
      expect(server.saveDraft).not.toHaveBeenCalled();
    },
  );

  it("opening a table whose floor names an abandoned bill leaves it and accepts no fresh dishes", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill("abandoned")]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          {
            id: "line-1",
            groupId: null,
            lineNo: 1,
            productId: "product-offer-beer",
            quantity: "1.000",
            unitPriceGross: "5.00",
            servedAt: null,
            courseId: null,
            sentAt: "2026-07-01T10:00:00.000Z",
            firedAt: null,
            state: null,
            note: null,
            listId: null,
            menuItemId: null,
            parentProductId: null,
          },
        ],
        revision: 0,
      }),
    });
    const order = await openTable(el);
    expect(browser(el)).toBeNull();
    expect(order.orderId).toBeUndefined();
    expect(order.lines).toEqual([]);
    expect(order.draftStore).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
    expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("a refreshed presented bill freezes unsaved dishes and a failed later read cannot unlock it", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([bill("open")]);
    const { el } = await mountApp({
      getPartyBills,
      mergeBills: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
      markServed: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    getPartyBills.mockResolvedValue([bill("placed")]);
    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.bills[0]!.status).toBe("placed");
    await tap(el, "Steak");
    expect(rows(el)).toEqual(["Beer ×1"]);
    const count = server.saveDraft.mock.calls.length;
    getPartyBills.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.bills).toEqual([]);
    emit(tableOrder(el)!, "serve-lines", { items: [{ lineId: "sent-line", quantity: "1" }] });
    await flush(el);
    expect(api.markServed).toHaveBeenCalledOnce();
    await tap(el, "Flan");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.saveDraft).toHaveBeenCalledTimes(count);
    expect(draft(el).editsLocked).toBe(true);
  });
});

describe("A773 known bill draft switch restrictions", () => {
  it("switching to a known paid bill cannot open an editable draft", async () => {
    const bills = ["wo-4", "wo-check"].map((id, index) => ({
      workingOrderId: id,
      revision: 0,
      invoiceType: "F2",
      recipient: null,
      partyId: "v1",
      label: null,
      status: id === "wo-4" ? "open" : "settled",
      total: "3.00",
      outstanding: id === "wo-4" ? "3.00" : "0.00",
      hasPayments: false,
      receiptAvailable: id !== "wo-4",
      billNumber: index + 1,
      billName: null,
    }));
    const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue(bills) });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    await tap(el, "Beer");
    expect(rows(el)).toEqual([]);
    expect(browser(el)!.inert).toBe(false);
    expect(
      browser(el)!.shadowRoot!.querySelector("[data-region=search]")?.hasAttribute("inert"),
    ).toBe(true);
    expect(
      browser(el)!.shadowRoot!.querySelector("[data-menu-content]")?.hasAttribute("inert"),
    ).toBe(true);
    expect(server.saveDraft).not.toHaveBeenCalled();
  });
});

describe("A773 retained bill candidates in the app", () => {
  const candidate = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-draft-candidate]");
  async function loseSave(el: TillApp, dish = "Beer"): Promise<void> {
    await tap(el, dish);
    api.saveDraft.mockRejectedValueOnce(new TypeError("lost save reply"));
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
  }
  async function reopen(el: TillApp, personId: string, name: string): Promise<void> {
    await signIn(el, personId, name);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
  }

  it("keeps a failed save separate from the saved order without an automatic retry", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(candidate(el)!.querySelector("[data-draft-select]")).toBeNull();
    expect(draft(el).editsLocked).toBe(true);
    await tap(el, "Steak");
    expect(rows(el)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("retains the same person's candidate across sign-out and hides it from another person", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p2", "Luis");
    expect(candidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("signs the order's person out on this screen, keeps their lines, and leaves the device's session alone, when a live order's save is refused for them", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.person_not_signed_in", status: 409 }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const settleTimers = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        for (let i = 0; i < 3; i++) {
          await vi.advanceTimersByTimeAsync(0);
          await el.updateComplete;
        }
      };
      // Replacing the API re-arms the 15 s bill refresh under the fake clock.
      el.api = { ...api } as unknown as TillApi;
      await settleTimers(0);
      press(el, "Beer");
      await settleTimers(DRAFT_SAVE_DELAY_MS);
      expect(lock(el)).not.toBeNull();
      expect(banner(el)).toBeNull();
      expect(api.logout).not.toHaveBeenCalled();
      expect(api.saveDraft).toHaveBeenCalledOnce();
      await settleTimers(20_000);
      expect(api.saveDraft).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
    await reopen(el, "p2", "Luis");
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("still signs the order's person out on this screen when their save is refused and the bill's other change has not reached this till", async () => {
    let reject!: (error: unknown) => void;
    const { el } = await mountApp({
      saveDraft: vi.fn(() => new Promise<never>((_resolve, fail) => (reject = fail))),
    });
    await openTable(el);
    await tap(el, "Beer");
    await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
    server.personId = "p2";
    server.personName = "Luis";
    const sent = api.saveDraft.mock.calls[0]![1];
    server.save("v1", {
      ...sent,
      draftId: null,
      revision: 0,
      lines: [{ ...sent.lines[0], menuItemId: "offer-steak" }],
    });

    reject({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);

    expect(lock(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    await reopen(el, "p2", "Luis");
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual(["Steak ×1"]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it.each([
    "idle callback",
    "expired-session save refusal",
    "save refused for another signed-in person",
  ] as const)(
    "retains the complete local candidate after %s without exposing it to the next person",
    async (ending) => {
      const activity = {
        configure: vi.fn(),
        noteInteraction: vi.fn(),
        reacquire: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      const { el } = await mountApp({}, activity as never);
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Steak");
      draft(el).setLineExtras(1, { note: "No salt" });
      const local = structuredClone([...draft(el).lines]);
      if (ending === "expired-session save refusal") {
        api.saveDraft.mockRejectedValueOnce({ code: "session.required", status: 401 });
        await back(el);
        expect(api.saveDraft).toHaveBeenCalledOnce();
      }
      if (ending === "save refused for another signed-in person") {
        api.saveDraft.mockRejectedValueOnce({ code: "session.person_not_signed_in", status: 409 });
        await back(el);
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(lock(el)).not.toBeNull();
        expect(api.logout).not.toHaveBeenCalled();
      }
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el, 6);
      expect(lock(el)).not.toBeNull();
      expect(server.drafts).toEqual([]);
      const saves = api.saveDraft.mock.calls.length;
      await reopen(el, "p2", "Luis");
      expect(retainedCandidate(el)).toBeNull();
      expect(rows(el)).toEqual([]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      await reopen(el, "p1", "Ana");
      expect(retainedCandidate(el)).toMatchObject({
        personId: "p1",
        partyId: "v1",
        billId: "wo-4",
        base: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      });
      expect(retainedCandidate(el)?.lines).toEqual(local);
      expect(
        retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity, line.note]),
      ).toEqual([
        ["Beer", "1", undefined],
        ["Steak", "1", "No salt"],
      ]);
      expect(rows(el)).toEqual([]);
      expect(draft(el).editsLocked).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(api.saveDraft.mock.calls.length).toBe(saves);
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(server.drafts).toEqual([]);
    },
  );

  it("retains edits made after an unanswered save and keeps its late answer out of the candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = holdNextSave();
    try {
      await tap(el, "Beer");
      await expect.poll(() => api.saveDraft.mock.calls.length).toBe(1);
      await tap(el, "Beer");
      await tap(el, "Steak");
      draft(el).setLineExtras(1, { note: "No salt" });
      const local = structuredClone([...draft(el).lines]);
      expect(local.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
        ["Beer", "2", undefined],
        ["Steak", "1", "No salt"],
      ]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      expect(lock(el)).not.toBeNull();
      await signIn(el, "p2", "Luis");
      answer();
      await flush(el, 8);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el, 6);
      expect(retainedCandidate(el)).toBeNull();
      expect(rows(el)).toEqual(["Beer ×1"]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      await reopen(el, "p1", "Ana");
      expect(retainedCandidate(el)?.lines).toEqual(local);
      expect(retainedCandidate(el)).toMatchObject({
        personId: "p1",
        partyId: "v1",
        billId: "wo-4",
        base: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      });
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(draft(el).editsLocked).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(
        server.drafts.map((saved) => [
          saved.ownerId,
          saved.lines.map((line) => [line.menuItemId, line.quantity]),
        ]),
      ).toEqual([["p1", [["offer-beer", "1"]]]]);
    } finally {
      answer();
    }
  });

  it.each([
    {
      story: "holds a carried Mains that joins another bill's first order with Drinks",
      destinationDish: "Beer",
      manual: false,
      placements: [
        ["Beer", { kind: "fire" }],
        ["Steak", { kind: "new", slot: 1 }],
      ],
    },
    {
      story: "keeps a carried manual Hold when Mains becomes the first course",
      destinationDish: "Flan",
      manual: true,
      placements: [
        ["Flan", { kind: "new", slot: 2 }],
        ["Steak", { kind: "new", slot: 1 }],
      ],
    },
  ])("$story", async ({ destinationDish, manual, placements }) => {
    const destination = partyBillOf("v1", "wo-4", 1);
    const source = partyBillOf("v1", "wo-check", 2);
    const getPartyBills = vi.fn().mockResolvedValue([destination, source]);
    const { el } = await mountApp({ getPartyBills });
    await openTable(el);
    await loseSave(el, destinationDish);
    expect(retainedCandidate(el)?.billId).toBe("wo-4");

    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ openingBillId: "wo-check", billCount: 2 })),
      table7,
    ]);
    await reopen(el, "p1", "Ana");
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    await tap(el, "Steak");
    const sourcePlace = manual ? ({ kind: "new", slot: 1 } as const) : ({ kind: "fire" } as const);
    if (manual) draft(el).setLinePlaces([0], sourcePlace);
    api.saveDraft.mockRejectedValueOnce(new TypeError("lost save reply"));
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([sourcePlace]);

    getPartyBills.mockResolvedValue([destination]);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(tableOrder(el)!.orderId).toBe("wo-4"));
    expect(retainedCandidate(el)?.lines.map((line) => [line.product.name, line.place])).toEqual(
      placements,
    );
  });

  it("finds the bill's candidate after relocation without applying its old party or expectation", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "joined", openingBillId: "wo-4" })),
      table7,
    ]);
    await reopen(el, "p1", "Ana");
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    const saves = api.saveDraft.mock.calls.length;
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(candidate(el)).toBeNull();
    expect(api.saveDraft.mock.calls.length).toBe(saves);
    await back(el);
    expect(api.saveDraft.mock.calls.at(-1)![0]).toBe("joined");
    expect(api.saveDraft.mock.calls.at(-1)![1].expectedEdit).toEqual({
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    });
  });

  it("requires an authoritative read before applying a reviewed candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    api.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("keeps writes frozen after discarding a candidate whose recovery read failed", async () => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 900);
    try {
      const { el } = await mountApp();
      await openTable(el);
      await tap(el, "Beer");
      api.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
      const readDrafts = api.listDrafts.getMockImplementation()!;
      api.listDrafts.mockRejectedValue(new TypeError("Offline"));
      emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
      await flush(el, 6);
      expect(candidate(el)?.textContent ?? "").toContain("Beer");
      await resized(tableOrder(el)!);
      await userEvent.click(candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!);
      await flush(el, 6);
      expect(candidate(el)).toBeNull();
      expect(draft(el).editsLocked).toBe(true);
      expect(rows(el)).toEqual([]);
      await tap(el, "Steak");
      expect(rows(el)).toEqual([]);
      expect(api.saveDraft).toHaveBeenCalledOnce();

      api.listDrafts.mockImplementation(readDrafts);
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      expect(draft(el).editsLocked).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(rows(el)).toEqual([]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(server.drafts).toEqual([]);
      await tap(el, "Steak");
      expect(rows(el)).toEqual(["Steak ×1"]);
    } finally {
      await page.viewport(size.width, size.height);
    }
  });

  it("discards only the local candidate without writing or sending the saved order", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!.click();
    await flush(el, 6);
    expect(candidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    expect(draft(el).editsLocked).toBe(false);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
    await tap(el, "Steak");
    expect(rows(el)).toEqual(["Steak ×1"]);
  });
  it("refreshes the visible bill on focus and separates a rival takeover from local edits", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    await tap(el, "Steak");
    const saved = server.drafts[0]!;
    server.personId = "p2";
    server.personName = "Luis";
    server.takeOver("v1", saved.id, saved.revision);
    server.personId = "p1";
    server.personName = "Ana";
    const reads = api.listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(candidate(el)?.textContent ?? "").toContain("Steak");
    expect(banner(el)?.textContent ?? "").toContain("Luis");
    expect(candidate(el)!.querySelector("[data-candidate-apply]")!.hasAttribute("disabled")).toBe(
      true,
    );
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    await flush(el);
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("refreshes every fifteen seconds and keeps confirmed authority after a failed periodic read", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.api = { ...api } as unknown as TillApi;
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const reads = api.listDrafts.mock.calls.length;
      api.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
      await vi.advanceTimersByTimeAsync(15_000);
      await el.updateComplete;
      expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
      expect(draft(el).editsLocked).toBe(false);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(api.listDrafts.mock.calls.length).toBe(reads + 2);
      expect(api.saveDraft).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
    await back(el);
    const reads = api.listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    expect(api.listDrafts.mock.calls.length).toBe(reads);
  });

  it("retains unsaved work when the API is replaced and ignores the old save reply", async () => {
    const { el } = await mountApp();
    await openTable(el);
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    await tap(el, "Beer");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    const read = vi.fn(server.listDrafts.getMockImplementation()!);
    el.api = { ...api, listDrafts: read } as unknown as TillApi;
    await flush(el, 6);
    expect(read).toHaveBeenCalled();
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    answer();
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
  });

  it("protects retained candidates from browser unload until they are explicitly resolved", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!.click();
    await flush(el);
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("keeps the candidate when the saved bill changes during explicit review", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const originalRead = server.listDrafts.getMockImplementation()!;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      server.personId = "p1";
      server.personName = "Ana";
      server.save(partyId, {
        ...api.saveDraft.mock.calls[0]![1],
        lines: [{ ...api.saveDraft.mock.calls[0]![1].lines[0], menuItemId: "offer-flan" }],
      });
      server.personId = "p1";
      server.personName = "Ana";
      return originalRead(partyId);
    });
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`retained candidate native review and discard ${locale} ${theme} ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el, host } = await mountApp({}, undefined, theme);
            await openTable(el);
            await loseSave(el);
            setLocale(locale);
            await flush(el, 6);
            const screen = tableOrder(el)!;
            await resized(screen);
            if (width === 390) {
              await showView(screen, "order");
              await flush(el);
            }
            const panel = candidate(el)!;
            expect(panel.getBoundingClientRect().width).toBeGreaterThan(0);
            expect(panel.textContent).toContain(t("unsaved.message"));
            expect(panel.textContent).toContain("Beer");
            await commands.parkPointer();
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-candidate-look/${locale}-${theme}-${width}.png`,
            });
            await userEvent.click(panel.querySelector<HTMLElement>("[data-candidate-discard]")!);
            await flush(el, 6);
            expect(candidate(el)).toBeNull();
            expect(rows(el)).toEqual([]);
            expect(api.saveDraft).toHaveBeenCalledOnce();
          } finally {
            setLocale("en");
            await page.viewport(size.width, size.height);
          }
        });
  it("keeps a pending reviewed candidate after leaving its table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const read = server.listDrafts.getMockImplementation()!;
    let answer!: () => void;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      const observed = await read(partyId);
      await new Promise<void>((resolve) => (answer = resolve));
      return observed;
    });
    expect(candidate(el)).not.toBeNull();
    const apply = candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!;
    expect(apply.hasAttribute("disabled")).toBe(false);
    apply.click();
    await flush(el);
    const applyDisabledWhileReading = apply.hasAttribute("disabled");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    answer();
    await flush(el, 6);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(applyDisabledWhileReading).toBe(true);
  });
  it("starts another bill's candidate review while an old bill's read is still pending", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el, 6);
    await tap(el, "Steak");
    api.saveDraft.mockRejectedValueOnce(new TypeError("lost second save"));
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    const read = server.listDrafts.getMockImplementation()!;
    let answer!: () => void;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      const observed = await read(partyId);
      await new Promise<void>((resolve) => (answer = resolve));
      return observed;
    });
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el);
    try {
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el, 6);
      const apply = candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!;
      expect(apply.hasAttribute("disabled")).toBe(false);
      apply.click();
      await flush(el, 6);
      expect(rows(el)).toEqual(["Steak ×1"]);
      expect(candidate(el)).toBeNull();
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
    } finally {
      answer();
      await flush(el, 6);
    }
  });
});

describe("direct line editing authority", () => {
  const observation = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const change = () => ({
    lineNo: 1,
    lineName: "Beer",
    patch: { quantity: "2" },
    revision: 0,
    expectedEdit: observation(),
  });

  it("carries the shown observation in the line change", async () => {
    const updateOrderLine = vi
      .fn()
      .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } });
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    const ask = change();
    emit(order, "change-line", ask);
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      1,
      { quantity: "2" },
      0,
      ask.expectedEdit,
      undefined,
    );
  });

  it("refreshes committed line facts after its own autosave without restoring the older bill observation", async () => {
    let answer!: (value: unknown) => void;
    const updateOrderLine = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    emit(order, "change-line", change());
    await flush(el);
    await tap(el, "Beer");
    await vi.waitFor(() => expect(tableOrder(el)!.billEdit?.editorVersion).toBe(1));
    const saved = tableOrder(el)!.billEdit;
    const reads = api.getTabLines.mock.calls.length;
    api.getTabLines.mockResolvedValue({ lines: [], revision: 5 });
    answer({ revision: 2, party: { id: "v1", revision: 4 } });
    await flush(el, 6);
    expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
    expect(tableOrder(el)!.revision).toBe(5);
    expect(tableOrder(el)!.billEdit).toEqual(saved);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  it.each(["missing", "wrong bill", "old version", "old draft", "old draft revision"])(
    "sends nothing for a %s editing observation",
    async (kind) => {
      const updateOrderLine = vi.fn().mockResolvedValue({ revision: 1, party: null });
      const { el } = await mountApp({ updateOrderLine });
      const order = await openTable(el);
      const ask = change();
      const expectedEdit =
        kind === "missing"
          ? undefined
          : {
              ...ask.expectedEdit,
              ...(kind === "wrong bill" ? { billId: "wo-7" } : {}),
              ...(kind === "old version" ? { editorVersion: 7 } : {}),
              ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
              ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
            };
      emit(order, "change-line", { ...ask, expectedEdit });
      await flush(el);
      expect(updateOrderLine).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it.each(["success", "refusal"])(
    "keeps a newer editor observation after a late line-edit %s",
    async (outcome) => {
      let answer!: (value: unknown) => void;
      let refuse!: (error: unknown) => void;
      const updateOrderLine = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el } = await mountApp({ updateOrderLine });
      const order = await openTable(el);
      emit(order, "change-line", change());
      await flush(el);
      const refreshed = await server.listDrafts("v1");
      api.listDrafts.mockResolvedValue({
        ...refreshed,
        billEdits: refreshed.billEdits.map((edit) =>
          edit.billId === "wo-4" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
        ),
      });
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      const reads = api.getTabLines.mock.calls.length;
      if (outcome === "success") answer({ revision: 23, party: { id: "v1", revision: 23 } });
      else refuse({ code: "ticket.already_started" });
      await flush(el, 6);
      expect(updateOrderLine).toHaveBeenCalledOnce();
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
      expect(tableOrder(el)!.revision).not.toBe(23);
      expect(tableOrder(el)!.billEdit?.editorVersion).toBe(2);
      expect(tableOrder(el)!.changeRefusal).toBeNull();
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
    },
  );

  it.each(["success", "refusal"])("ignores an old API's late line-edit %s", async (outcome) => {
    let answer!: (value: { revision: number; party: { id: string; revision: number } }) => void;
    let refuse!: (error: unknown) => void;
    const updateOrderLine = vi.fn(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    );
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    emit(order, "change-line", change());
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledOnce();
    el.api = { ...api } as unknown as TillApi;
    await flush(el, 6);
    const calls = api.getTabLines.mock.calls.length;
    if (outcome === "success") answer({ revision: 23, party: { id: "v1", revision: 23 } });
    else refuse({ code: "ticket.already_started" });
    await flush(el, 6);
    expect(api.getTabLines).toHaveBeenCalledTimes(calls);
    expect(tableOrder(el)!.revision).not.toBe(23);
    expect(tableOrder(el)!.changeRefusal).toBeNull();
    expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
  });
});

describe("direct course and send editing authority", () => {
  const observation = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const actions = [
    {
      type: "set-line-course",
      method: "setLineCourse",
      detail: { lineNo: 1, courseId: null },
      args: ["wo-4", 1, null],
    },
    { type: "send-lines", method: "sendLines", detail: { lineNos: [1] }, args: ["wo-4", [1]] },
  ] as const;

  describe.each(actions)("$type", ({ type, method, detail, args }) => {
    it("carries the shown editing observation and reloads after the command", async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({ [method]: write });
      const order = await openTable(el);
      const expectedEdit = observation();
      const reads = api.getTabLines.mock.calls.length;
      emit(order, type, { ...detail, expectedEdit });
      await flush(el, 6);
      expect(write).toHaveBeenCalledExactlyOnceWith(
        ...args,
        expectedEdit,
        ...(type === "send-lines"
          ? [
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
              { signal: expect.any(AbortSignal) },
            ]
          : []),
      );
      expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    });

    it.each(["missing", "wrong bill", "old version", "old draft", "old draft revision"])(
      "sends nothing for a %s observation",
      async (kind) => {
        const write = vi.fn().mockResolvedValue(undefined);
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        const expectedEdit =
          kind === "missing"
            ? undefined
            : {
                ...observation(),
                ...(kind === "wrong bill" ? { billId: "wo-7" } : {}),
                ...(kind === "old version" ? { editorVersion: 7 } : {}),
                ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
                ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
              };
        emit(order, type, { ...detail, expectedEdit });
        await flush(el, 6);
        expect(write).not.toHaveBeenCalled();
        expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
        expect(api.saveDraft).not.toHaveBeenCalled();
        expect(api.takeOverDraft).not.toHaveBeenCalled();
      },
    );

    it.each(["success", "refusal"])(
      "ignores a late %s after an API replacement",
      async (outcome) => {
        let answer!: () => void;
        let refuse!: (error: unknown) => void;
        const write = vi.fn(
          () =>
            new Promise<void>((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        );
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        emit(order, type, { ...detail, expectedEdit: observation() });
        await flush(el);
        expect(write).toHaveBeenCalledOnce();
        el.api = { ...api } as unknown as TillApi;
        await flush(el, 6);
        const reads = api.getTabLines.mock.calls.length;
        if (outcome === "success") answer();
        else refuse({ code: "ticket.already_started" });
        await flush(el, 6);
        expect(api.getTabLines).toHaveBeenCalledTimes(reads);
        expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
      },
    );

    it.each(["success", "refusal"])(
      "keeps a newer editor observation after a late %s",
      async (outcome) => {
        let answer!: () => void;
        let refuse!: (error: unknown) => void;
        const write = vi.fn(
          () =>
            new Promise<void>((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        );
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        emit(order, type, { ...detail, expectedEdit: observation() });
        await flush(el);
        expect(write).toHaveBeenCalledOnce();
        const refreshed = await server.listDrafts("v1");
        api.listDrafts.mockResolvedValue({
          ...refreshed,
          billEdits: refreshed.billEdits.map((edit) =>
            edit.billId === "wo-4" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
          ),
        });
        window.dispatchEvent(new Event("focus"));
        await flush(el, 6);
        const reads = api.getTabLines.mock.calls.length;
        if (outcome === "success") answer();
        else refuse({ code: "ticket.already_started" });
        await flush(el, 6);
        expect(api.getTabLines).toHaveBeenCalledTimes(reads);
        expect(tableOrder(el)!.billEdit?.editorVersion).toBe(2);
        expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
      },
    );
  });
});

describe("held-line move editing authority", () => {
  const source = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-7");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const detail = () => ({
    lineId: "other-line",
    quantity: "2.000",
    target: { groupId: "g4" },
    expectedEdits: [source()],
  });
  async function chooseSourceBill(el: TillApp, order: TillTableOrderScreen) {
    expect(order.shadowRoot!.querySelector('[data-move-line="other-line"]')).toBeNull();
    await switchToBill(order, "wo-7");
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
  }
  async function opening(
    write: ReturnType<typeof vi.fn>,
    formFactor: FormFactor = drillFormFactor,
  ) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      moveLinesToGroup: write,
      listGroups: vi.fn().mockResolvedValue({
        revision: 3,
        groups: [orderGroup("g3", 3, "held"), orderGroup("g4", 4, "held")],
        printProblems: [],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          revision: 3,
          groups: [
            currentGroup("g3", 3, "held", [
              row("other-line", "Other bill dish", "2.000", {
                workingOrderId: "wo-7",
                released: false,
              }),
            ]),
          ],
          ungrouped: [],
          reminder: null,
        }),
      ),
      getPartyBills: vi.fn().mockResolvedValue(
        ["wo-4", "wo-7"].map((workingOrderId, index) => ({
          workingOrderId,
          revision: 0,
          invoiceType: "F2",
          recipient: null,
          partyId: "v1",
          label: null,
          status: "open",
          total: "4.00",
          outstanding: "4.00",
          hasPayments: false,
          receiptAvailable: false,
          billNumber: index + 1,
          billName: null,
        })),
      ),
      smallScreen: formFactor !== "till",
    });
    return { el, order: await openTable(el) };
  }

  it.each([drillFormFactor, orderTabFormFactor])(
    "the retained move command carries only the source bill on the %s screen",
    async (formFactor) => {
      const write = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, order } = await opening(write, formFactor);
      await chooseSourceBill(el, order);
      expect(order.shadowRoot!.querySelector('[data-move-line="other-line"]')).toBeNull();
      emit(order, "move-group-line", detail());
      await flush(el, 6);
      expect(write).toHaveBeenCalledExactlyOnceWith(
        "v1",
        [{ lineId: "other-line", quantity: "2.000" }],
        { groupId: "g4" },
        {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        },
      );
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it.each([
    "missing",
    "empty",
    "wrong bill",
    "old version",
    "old draft",
    "old draft revision",
    "extra bill",
    "duplicate bill",
    "unknown line",
  ])("sends no move for a %s observation", async (kind) => {
    const write = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, order } = await opening(write);
    const expectedEdits =
      kind === "missing"
        ? undefined
        : kind === "empty"
          ? []
          : [
              {
                ...source(),
                ...(kind === "wrong bill" ? { billId: "wo-4" } : {}),
                ...(kind === "old version" ? { editorVersion: 7 } : {}),
                ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
                ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
              },
              ...(kind === "extra bill"
                ? [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }]
                : kind === "duplicate bill"
                  ? [source()]
                  : []),
            ];
    emit(order, "move-group-line", {
      ...detail(),
      ...(kind === "unknown line" ? { lineId: "unknown" } : {}),
      expectedEdits,
    });
    await flush(el, 6);
    expect(write).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  it("refuses a retained move command whose captured source observation changed", async () => {
    const write = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, order } = await opening(write);
    await chooseSourceBill(el, order);
    const opened = detail();
    const refreshed = await server.listDrafts("v1");
    api.listDrafts.mockResolvedValue({
      ...refreshed,
      billEdits: refreshed.billEdits.map((edit) =>
        edit.billId === "wo-7" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
      ),
    });
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    emit(order, "move-group-line", opened);
    await flush(el, 6);
    expect(write).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(["success", "refusal"])(
    "ignores a late move %s after an API replacement",
    async (outcome) => {
      let answer!: (value: { revision: number }) => void;
      let refuse!: (error: unknown) => void;
      const write = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el, order } = await opening(write);
      emit(order, "move-group-line", detail());
      await flush(el);
      expect(write).toHaveBeenCalledOnce();
      el.api = { ...api } as unknown as TillApi;
      await flush(el, 6);
      const reads = api.getTabLines.mock.calls.length;
      if (outcome === "success") answer({ revision: 25 });
      else refuse({ code: "group.not_held" });
      await flush(el, 6);
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
      expect(tableOrder(el)!.party?.revision).not.toBe(25);
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("group.not_held"));
    },
  );
});

describe("automatic saved-draft routing", () => {
  it.each(["till", "phone-portrait"] as const)(
    "checks the %s's saved lines and shows routing warnings before Send",
    async (formFactor) => {
      const askDraftDeadEnds = vi.fn(async (_partyId: string, _draftId: string, ids: string[]) => ({
        sends: true,
        deadEnds: [
          {
            key: ids[0]!,
            name: "Beer",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      }));
      const { el } = await mountApp({
        askDraftDeadEnds,
        getTill: vi.fn().mockResolvedValue(till()),
        smallScreen: formFactor !== "till",
      });
      await openTable(el);
      await tap(el, "Beer");
      await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
      const saved = server.drafts[0]!;
      expect(askDraftDeadEnds).toHaveBeenCalledWith(
        "v1",
        saved.id,
        [saved.lines[0]!.id],
        expect.any(Object),
      );
      await expect
        .poll(() => tableOrder(el)!.shadowRoot!.querySelector("[data-draft-routing-warning]"))
        .not.toBeNull();
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
    },
  );
});

describe("direct New order actions", () => {
  it.each(["send-all", "fire-selected"] as const)(
    "keeps %s locked through native repeated presses until the submit answers",
    async (kind) => {
      let answer!: () => void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      let started!: () => void;
      const entered = new Promise<void>((resolve) => (started = resolve));
      const submitDraft = vi.fn(async (...args: Parameters<TillApi["submitDraft"]>) => {
        started();
        await waiting;
        return server.submitDraft(args[0], args[1], args[2]);
      });
      const { el } = await mountApp({ submitDraft });
      try {
        await openTable(el);
        await tap(el, "Beer");
        await tap(el, "Steak");
        draft(el).setLinePlaces([0], { kind: "new", slot: 1 }, { from: 1 });
        await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
        const order = tableOrder(el)!;
        const outbox = draft(el);
        const before = [...outbox.lines];
        const saved = structuredClone(server.drafts);
        const root = order.shadowRoot!;
        await showView(order, "order");
        if (kind === "fire-selected")
          await pressTick(
            [...root.querySelectorAll<HTMLElement>("[data-draft-select]")].find((row) =>
              row.getAttribute("aria-label")!.includes("Steak"),
            )!,
          );
        const action = root.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!;
        await userEvent.dblClick(action);
        await entered;
        await flush(el);

        expect(submitDraft).toHaveBeenCalledOnce();
        expect(outbox.sending).toBe(true);
        expect(outbox.lines).toEqual(before);
        expect(outbox.lines.every((line, index) => line === before[index])).toBe(true);
        expect(server.drafts).toEqual(saved);
        const native = (selector: string) =>
          root
            .querySelector<HTMLElement>(selector)!
            .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
        const shown =
          kind === "send-all"
            ? ['[data-draft-action="send-all"]']
            : ['[data-draft-action="fire-selected"]', "[data-draft-move]", "[data-selected-bin]"];
        for (const selector of shown) expect(native(selector).disabled).toBe(true);
        await userEvent.click(native(`[data-draft-action="${kind}"]`), { force: true });
        await flush(el);
        expect(submitDraft).toHaveBeenCalledOnce();
        expect(outbox.lines).toEqual(before);
        expect(server.drafts).toEqual(saved);

        answer();
        await expect.poll(() => outbox.sending).toBe(false);
        await flush(el);
        expect(submitDraft).toHaveBeenCalledOnce();
        expect(banner(el)).toBeNull();
        expect(outbox.lines.map((line) => `${line.product.name} ×${line.quantity}`)).toEqual(
          kind === "send-all" ? [] : ["Beer ×1"],
        );
        expect(savedLines()).toEqual(kind === "send-all" ? [] : ["offer-beer ×1"]);
        expect(submitDraft.mock.calls[0]![2].groups).toEqual(
          kind === "send-all"
            ? [
                { release: "hold", lineIds: ["line-2"] },
                { release: "hold", lineIds: ["line-3"] },
              ]
            : [{ release: "fire", lineIds: ["line-3"] }],
        );
        if (kind === "fire-selected") {
          await expect.poll(() => root.querySelector("[data-selection-foot]")).toBeNull();
          expect(native('[data-draft-action="send-all"]').disabled).toBe(false);
          await userEvent.click(root.querySelector<HTMLElement>('[data-draft-action="send-all"]')!);
          await expect.poll(() => outbox.lineCount).toBe(0);
          expect(submitDraft).toHaveBeenCalledTimes(2);
          expect(submitDraft.mock.calls[1]![2].groups).toEqual([
            { release: "hold", lineIds: ["line-2"] },
          ]);
          expect(server.drafts).toEqual([]);
        }
      } finally {
        answer();
        await flush(el);
      }
    },
  );

  it("keeps a saved selection and its Move window through an unchanged focus refresh", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await userEvent.click(
      [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.querySelector(".name")?.textContent === "Beer",
      )!,
    );
    draft(el).setLinePlaces([0], { kind: "new", slot: 1 });
    await expect.poll(() => api.saveDraft.mock.calls.length).toBe(1);
    await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
    const [selected] = draft(el).lines;
    expect(selected!.place).toEqual({ kind: "new", slot: 1 });
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order");
    const tick = screen.querySelector<HTMLElement>("[data-draft-select]")!;
    await pressTick(tick);
    expect(tick.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    const move = screen.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!;
    expect(move.open).toBe(true);
    const reads = api.listDrafts.mock.calls.length;

    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => api.listDrafts.mock.calls.length).toBe(reads + 1);
    await flush(el, 6);

    expect(draft(el).lines[0]).toBe(selected);
    expect(screen.querySelector("[data-draft-select]")!.getAttribute("aria-checked")).toBe("true");
    expect(move.open).toBe(true);
    await moveSheetShown(screen);
    await userEvent.click(move.querySelector<HTMLElement>('[data-draft-move-to="new"]')!);
    await moveSheetShown(screen, false);
    await flush(el);
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 2 });
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  async function direct(el: TillApp, kind: "send-all" | "fire-selected") {
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!
      .click();
    await flush(el, 6);
  }
  it("sends without a preview and empties the saved outbox only after the accepted response", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    draft(el).setLinePlaces([0], { kind: "new", slot: 1 }, { from: 1 });
    const outbox = draft(el);
    await direct(el, "send-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "hold", lineIds: ["line-2"] },
      { release: "hold", lineIds: ["line-3"] },
    ]);
    expect(outbox.lineCount).toBe(0);
    expect(server.drafts).toEqual([]);
  });
  it("fires only the ticked saved row and retains the unticked dish and its bill", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await toggle(el, "Steak");
    await direct(el, "fire-selected");
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3"] },
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.drafts[0]!.billId).toBe("wo-4");
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });
  it("a direct send refused station.no_default says no station can make the dish", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "station.no_default", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await direct(el, "send-all");
    await expect
      .poll(() => banner(el)?.textContent ?? "")
      .toContain(codeMessage("station.no_default"));
  });

  it("refreshes routing warnings after a refused direct send, without preview or automatic resubmission", async () => {
    let refused = false;
    const submitDraft = vi.fn(async () => {
      refused = true;
      throw { code: "station.no_replacement" };
    });
    const askDraftDeadEnds = vi.fn(async (_party: string, _draft: string, ids: string[]) => ({
      sends: true,
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      deadEnds: refused
        ? [
            {
              key: ids[0]!,
              name: "Beer",
              quantity: "1",
              stationId: "bar",
              stationName: "Bar",
              why: "closed",
            },
          ]
        : [],
    }));
    const { el } = await mountApp({ submitDraft, askDraftDeadEnds });
    await openTable(el);
    await tap(el, "Beer");
    await expect.poll(() => askDraftDeadEnds.mock.calls.length).toBe(1);
    await direct(el, "send-all");
    await expect
      .poll(() => tableOrder(el)!.shadowRoot!.querySelector("[data-draft-routing-warning]"))
      .not.toBeNull();
    expect(submitDraft).toHaveBeenCalledOnce();
    expect(askDraftDeadEnds).toHaveBeenCalledTimes(2);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
  });
  it("retains the whole outbox and sends nothing when its save is refused", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "draft.out_of_date", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await direct(el, "send-all");
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Beer", "1"],
    ]);
    expect(banner(el)).not.toBeNull();
  });
});

describe("native app phone order view with mixed dish families", () => {
  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [360, 390]) {
        it(`${locale}, ${theme}, ${width}px retains saved fresh lines and placement across Menu, and a tick through a focus refresh`, async () => {
          const oldWidth = innerWidth,
            oldHeight = innerHeight;
          await page.viewport(width, 900);
          const menu = zoneOffers("v1");
          menu.offers[0]!.courseId = null;
          menu.offers[1]!.unit = {
            ...unit,
            id: "unit-weight",
            name: { en: "Kilogram", es: "Kilogramo" },
            abbreviation: { en: "kg", es: "kg" },
            precision: 3,
          };
          menu.offers[2]!.offeredModifiers = [
            {
              kind: "extras",
              id: "sauces",
              name: "Sauces",
              customerName: null,
              kitchenName: null,
              minPicks: 0,
              maxPicks: null,
              items: [
                {
                  presentation: {
                    name: "Sauce",
                    customerName: null,
                    kitchenName: null,
                    variantName: null,
                    variantCustomerName: null,
                    variantKitchenName: null,
                  },
                  productId: "sauce",
                  name: "Sauce",
                  image: null,
                  available: true,
                  customerName: null,
                  kitchenName: null,
                  price: "0.25",
                  portion: "1",
                  unit,
                  maxQuantity: 3,
                  preselected: false,
                  addAllergens: null,
                  suitableFor: [],
                },
              ],
            },
          ];
          const fresh = (
            id: string,
            menuItemId: string,
            quantity: string,
            slot: number,
          ): import("./api/drafts-api.js").FreshDraftLine => ({
            id,
            menuItemId,
            quantity,
            sourceLineId: null,
            source: null,
            variantId: null,
            menuVersionId: "v1",
            options: [],
            extras: [],
            note: null,
            courseId: null,
            makeAt: null,
            noMerge: false,
            unavailable: false,
            slot,
            joinGroupId: null,
            afterGroupId: null,
          });
          const source: import("./api/kitchen-api.js").TabLine = {
            customerName: "Customer name",
            changesAfterSending: null,
            id: "review-source",
            name: "Recorded dish",
            lineNo: 1,
            productId: "retired-product",
            menuItemId: null,
            parentProductId: null,
            quantity: "2.000",
            unitPrecision: 0,
            unitPriceGross: "3.25",
            groupId: null,
            stationId: null,
            movable: true,
            servedAt: null,
            courseId: null,
            sentAt: null,
            firedAt: null,
            state: null,
            note: "Recorded note",
            listId: null,
          };
          const extra: import("./api/kitchen-api.js").TabLine = {
            ...source,
            id: "review-source-extra",
            lineNo: 2,
            parentLineNo: 1,
            name: "Recorded cheese",
            productId: "retired-cheese",
            unitPriceGross: "0.75",
            note: null,
            listId: "toppings",
          };
          server.drafts.push({
            id: "review-draft",
            partyId: "v1",
            billId: "wo-4",
            ownerId: "p1",
            ownerName: "Ana",
            revision: 2,
            takenOverFrom: null,
            lines: [
              fresh("review-beer", "offer-beer", "2", 0),
              {
                ...fresh("review-flan", "offer-flan", "1", 1),
                extras: [{ listId: "sauces", picks: [{ productId: "sauce", quantity: 3 }] }],
              },
              fresh("review-weight", "offer-steak", "0.375", 1),
            ],
          });
          const savedBefore = structuredClone(server.drafts);
          try {
            const { el, host } = await mountApp(
              {
                smallScreen: true,
                listZoneOffers: vi.fn().mockResolvedValue(menu),
                getTabLines: vi.fn().mockResolvedValue({
                  lines: [source, extra],
                  revision: 0,
                }),
              },
              undefined,
              theme,
            );
            await flush(el);
            await signIn(el);
            setLocale(locale);
            emit(shell(el), "screen-select", { screen: "floor" });
            await flush(el);
            await userEvent.click(await revealFloorCard(el, true));
            await expect.poll(() => tableOrder(el)?.draftStore?.lines.length).toBe(3);
            const order = tableOrder(el)!;
            const q = (selector: string) => order.shadowRoot!.querySelector<HTMLElement>(selector)!;
            await expect.poll(() => shownView(order)).toBe("order");
            const originalRows = [...draft(el).lines];
            const before = structuredClone(draft(el).lines);
            expect(innerWidth).toBe(width);
            expect(rows(el)).toEqual(["Beer ×2", "Flan ×1", "Steak ×0.375"]);
            const shownRows = rows(el);
            expect(q("[data-browsing]").checkVisibility()).toBe(false);
            expect(q("[data-draft-pane]").checkVisibility()).toBe(true);
            await showView(order, "order");
            await expect.poll(() => q("[data-draft-pane]").checkVisibility()).toBe(true);
            expect(
              [...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-group]")].map(
                (group) => group.dataset.draftGroup,
              ),
            ).toEqual(["fire", "new:1"]);
            expect(draftRow(order, 2)!.querySelector(".row-qty")!.textContent).toContain(
              locale === "es" ? "0,375" : "0.375",
            );
            expect(draft(el).lines[1]!.extras).toEqual([
              expect.objectContaining({ productId: "sauce", quantity: 3 }),
            ]);
            expect(order.lines).toEqual([source, extra]);
            await pressTick(q('[data-draft-select="0"]'));
            await flush(el);
            const reads = api.listDrafts!.mock.calls.length;
            window.dispatchEvent(new Event("focus"));
            await expect.poll(() => api.listDrafts!.mock.calls.length).toBeGreaterThan(reads);
            await flush(el);
            expect(q('[data-draft-select="0"]').getAttribute("aria-checked")).toBe("true");
            for (let index = 0; index < originalRows.length; index++)
              expect(draft(el).lines[index]).toBe(originalRows[index]);
            expect(draft(el).lines).toEqual(before);
            // While selecting nothing on the order offers Menu; Cancel brings it back.
            const menuButtons = () =>
              page
                .elementLocator(order)
                .getByRole("button", { name: t("table.view_menu"), exact: true })
                .elements();
            expect(order.shadowRoot!.querySelector('[data-foot="menu"]')).toBeNull();
            expect(menuButtons()).toHaveLength(0);
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-app-order-view-${locale}-${theme}-${width}.png`,
            });
            await cancelSelecting(order);
            expect(menuButtons()).toHaveLength(1);
            await showView(order, "menu");
            await expect.poll(() => q("[data-browsing]").checkVisibility()).toBe(true);
            expect(q("[data-draft-pane]").checkVisibility()).toBe(false);
            expect(draft(el).lines).toEqual(before);
            expect(server.drafts).toEqual(savedBefore);
            expect(api.saveDraft).not.toHaveBeenCalled();
            expect(api.submitDraft).not.toHaveBeenCalled();
            expect(api.takeOverDraft).not.toHaveBeenCalled();
            expect(banner(el)).toBeNull();
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-app-back-${locale}-${theme}-${width}.png`,
            });
            await showView(order, "order");
            await expect.poll(() => q("[data-draft-pane]").checkVisibility()).toBe(true);
            expect(q('[data-draft-select="0"]').getAttribute("aria-checked")).toBe("false");
            expect(draft(el).lines).toEqual(before);
            for (let index = 0; index < originalRows.length; index++)
              expect(draft(el).lines[index]).toBe(originalRows[index]);
            expect(draft(el).lines).toHaveLength(originalRows.length);
            expect(rows(el)).toEqual(shownRows);
            expect(api.submitDraft).not.toHaveBeenCalled();
          } finally {
            cleanupWidgets();
            setLocale("en");
            await page.viewport(oldWidth, oldHeight);
          }
        });
      }
});

it.each(["reducing", "adding"])(
  "locks the recovered invoice draft after a %s save and keeps its paid notice after Done",
  async (kind) => {
    const previousLocale = currentLocale();
    try {
      const { el } = await mountApp({
        getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      });
      await openTable(el);
      press(el, "Beer");
      press(el, "Beer");
      await vi.waitFor(() => expect(server.drafts[0]?.lines[0]?.quantity).toBe("2"));
      api.saveDraft.mockRejectedValue({ code: "bill.paid", status: 409 });
      api.getBillBalance.mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", received: "120.00" }),
      );
      api.getPartyBills.mockResolvedValue([
        partyBillOf("v1", "wo-4", 1, {
          status: "settled",
          total: "120.00",
          outstanding: "0.00",
          hasPayments: true,
        }),
      ]);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      if (kind === "reducing") draft(el).setLineQuantity(0, "1");
      else press(el, "Beer");
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
      expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
      expect(
        el.shadowRoot!.querySelector("till-settlement-document-dialog")!.result.invoiceNumber,
      ).toBe("F-0007");
      expect(banner(el)?.textContent).toContain(codeMessage("bill.paid"));
      expect(draft(el).editsLocked).toBe(true);
      el.shadowRoot!.querySelector("till-settlement-document-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!
        .click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("bill.paid"));
      expect(draft(el).lines.map((line) => line.quantity)).toEqual(
        kind === "reducing" ? ["1"] : ["3"],
      );
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(api.getFiledTicket).toHaveBeenCalledOnce();
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      setLocale(previousLocale);
    }
  },
);

it("an unsent dish's save refused because a discount on the bill no longer applies asks Check the discount", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce({
    code: "adjustment.no_longer_applies",
    status: 409,
    workingOrderId: "wo-4",
    discounts: [
      {
        discountId: "d-50",
        why: "set_menu_gone",
        on: { kind: "set_menu", targetName: "Set lunch" },
        action: "discount_percent",
        percentBp: 5000,
        amount: null,
      },
    ],
  });
  const { el } = await mountApp({ saveDraft });
  await openTable(el);
  const sheet = () => el.shadowRoot!.querySelector("till-discounts-check-dialog");

  press(el, "Beer");

  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  await sheet()!.updateComplete;
  expect(sheet()!.shadowRoot!.querySelector("[data-check-sentence]")!.textContent).toContain(
    "Set lunch",
  );
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
});

it("Send refused at its save because a discount on the bill no longer applies asks Check the discount alone", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce(setLunchGone("wo-4"));
  const { el } = await mountApp({ saveDraft });
  await openTable(el);

  press(el, "Beer");
  await act(el, "send-all");

  await vi.waitFor(() => expect(checkSheet(el)).not.toBeNull());
  expect(saveDraft).toHaveBeenCalledOnce();
  expect(api.submitDraft).not.toHaveBeenCalled();
  await flush(el, 6);
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
});

it("Send refused because a discount on the bill no longer applies asks Check the discount, and the dish stays unsent", async () => {
  const submitDraft = vi.fn(server.submitDraft).mockRejectedValueOnce(setLunchGone("wo-4"));
  const { el } = await mountApp({ submitDraft });
  await openTable(el);
  await tap(el, "Beer");
  await vi.waitFor(() => expect(server.drafts[0]?.lines).toHaveLength(1));

  await act(el, "send-all");

  await vi.waitFor(() => expect(checkSheet(el)).not.toBeNull());
  await checkSheet(el)!.updateComplete;
  const inSheet = (selector: string) =>
    checkSheet(el)!.shadowRoot!.querySelector(selector)!.textContent!.trim();
  expect(submitDraft).toHaveBeenCalledOnce();
  expect(inSheet("[data-check-heading]")).toBe("Check the discount");
  expect(inSheet("[data-check-sentence]")).toBe(
    "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
  );
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
  expect(rows(el)).toEqual(["Beer ×1"]);
});

it("an unsent dish's save refused for a bill other than the one shown says the code's words, with no sheet", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce(setLunchGone("wo-elsewhere"));
  const { el } = await mountApp({ saveDraft });
  await openTable(el);

  press(el, "Beer");

  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
  await vi.waitFor(() =>
    expect(banner(el)?.textContent).toContain(codeMessage("adjustment.no_longer_applies")),
  );
  expect(checkSheet(el)).toBeNull();
});

const checkSheet = (el: TillApp) => el.shadowRoot!.querySelector("till-discounts-check-dialog");
const setLunchGone = (workingOrderId: string) => ({
  code: "adjustment.no_longer_applies",
  status: 409,
  workingOrderId,
  discounts: [
    {
      discountId: "d-50",
      why: "set_menu_gone",
      on: { kind: "set_menu", targetName: "Set lunch" },
      action: "discount_percent",
      percentBp: 5000,
      amount: null,
    },
  ],
});
