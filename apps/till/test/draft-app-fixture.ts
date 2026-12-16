import { waitForTableExit } from "./open-test-table.js";
import { appRefusal } from "./order-refusal.js";
import { deviceZonesFixture } from "./device-zones.js";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  draftServer,
  floorPartyBills,
  mountWidget,
  notingPersonRefusals,
  partyBillOf,
  type DraftServer,
} from "../src/widgets/test-helpers.js";
import { TillApp } from "../src/till-app.js";
import { setLocale } from "../src/i18n/t.js";
import type { TillLockScreen } from "../src/screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "../src/screens/till-table-order-screen.js";
import { orderBackButton, showView } from "../src/screens/till-table-order-screen.test-helpers.js";
import type { TillFloorScreen } from "../src/screens/till-floor-screen.js";
import type { TillMenuBrowser } from "../src/widgets/menu-browser.js";
import type { FormFactor, CapabilityFlag } from "../src/layout.js";
import type { TillApi } from "../src/api/client.js";
import type { TableState, TableParty } from "../src/api/floor-api.js";
import type { TillMenuOffer, ZoneOffers } from "../src/api/menu-api.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";
import { spanishLocaleLabel, spanishUnit, spanishUnitAbbreviation } from "./i18n/till-app-text.js";

export const unit = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-each",
  name: { es: spanishUnit, en: "unit" },
  abbreviation: { es: spanishUnitAbbreviation, en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

export function offer(id: string, name: string, courseId: string | null = null): TillMenuOffer {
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

export function zoneOffers(version: string, prices: Record<string, string> = {}): ZoneOffers {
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

export function party(over: Partial<TableParty> = {}): TableParty {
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

export function table(id: string, label: string, tableParty: TableParty | null): TableState {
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

export const table4 = table("t4", "4", party());
export const table7 = table(
  "t7",
  "7",
  party({ id: "v7", revision: 9, openingBillId: "wo-7", tableIds: ["t7"] }),
);

export const drillFormFactor: FormFactor = "till";

export const orderTabFormFactor: FormFactor = "phone-portrait";

export function till() {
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

export let server: DraftServer;
export let api: Record<string, ReturnType<typeof vi.fn>>;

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
        { code: "es-ES", label: spanishLocaleLabel },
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
export function billsAfterSplit() {
  return floorPartyBills(undefined, (partyId) =>
    (api.moveDishes?.mock.calls ?? []).some(([, , , ask]) => ask?.partyId === partyId)
      ? ["wo-check"]
      : [],
  );
}

export async function mountApp(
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

export async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
    else await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

export function emit(source: Element, type: string, detail?: unknown): void {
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

export const lock = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
export const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
const cardGrid = (el: TillApp) => el;
export const floor = (el: TillApp) =>
  cardGrid(el)?.shadowRoot?.querySelector<TillFloorScreen>("till-floor-screen") ?? null;
export const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  cardGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
  null;
export const banner = (el: TillApp) => appRefusal(el);
export const browser = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser");
export const draft = (el: TillApp) => tableOrder(el)!.draftStore!;
export const rows = (el: TillApp) =>
  draft(el).lines.map((line) => `${line.product.name} ×${line.quantity}`);
export const retainedCandidate = (el: TillApp) => tableOrder(el)!.retainedDraft;

export async function signIn(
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

export async function revealFloorCard(el: TillApp, narrow: boolean): Promise<HTMLButtonElement> {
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

export async function openTable(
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
export function press(el: TillApp, name: string): void {
  [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")]
    .find((button) => button.querySelector(".name")?.textContent === name)!
    .click();
}

export async function tap(el: TillApp, name: string): Promise<void> {
  press(el, name);
  await flush(el);
}

/** Ticks a row from the Order view, where its box shows; the tick starts selecting. */
export async function toggle(el: TillApp, name: string): Promise<void> {
  await showView(tableOrder(el)!, "order", { ifShown: true, scripted: true });
  [...tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")]
    .find((button) => button.getAttribute("aria-label")!.includes(name))!
    .click();
  await flush(el);
}

export async function act(el: TillApp, kind: string): Promise<void> {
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

export async function back(el: TillApp): Promise<void> {
  orderBackButton(tableOrder(el)!).click();
  await waitForTableExit(el);
  await flush(el);
}

export const savedLines = () =>
  server.drafts.flatMap((each) =>
    each.lines.map((line) => `${line.menuItemId} ×${Number(line.quantity)}`),
  );

/**
 * A floor read from what the draft server holds when it is asked, and saves that answer late, so a
 * floor read made before a save lands shows no unsent-order mark.
 */
export function lateSaveLiveFloor(table4Changes: Partial<TableState> = {}) {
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

export async function settle(el: TillApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, SLOW_SAVE_MS * 2));
  await flush(el);
}

/** Holds the next save until the returned function is called; it is then saved as the person who
 * sent it, whoever is signed in by then. */
export function holdNextSave(): () => void {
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
export function submitRecordingWho(sentBy: string[], lostFirst?: (lose: () => void) => void) {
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
export async function unsentMark(el: TillApp, tableId: string): Promise<string | undefined> {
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

/** The bills and drafts reads of a server where table 7's party holds `wo-7` and the bill on screen,
 * `wo-4`, belongs to Ana's party `v1` and, once relocated, to `v9`: each party's drafts read answers
 * the editor state of that party's own bills only. */
export function relocatedBillReads() {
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

export const DEFAULT_FRAME = [414, 896] as const;
