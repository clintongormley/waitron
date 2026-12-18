import { clockState } from "../test/clock-app.js";
import { hoursView } from "../test/hours-fixtures.js";
import { attendanceInbox } from "../test/attendance-fixtures.js";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, endSlideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import {
  chooseTheme,
  currentHelpMode,
  currentThemeChoice,
  setHelpMode,
  THEME_STORAGE_KEY,
  type WtStepSheet,
} from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { kitchenDeviceStorageKey, PASS_COLUMNS } from "./state/kitchen-columns.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  panelBackButton,
  drawnLines,
  segmentedButton,
  servedMenus,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { KITCHEN_HELP_IDLE_MS } from "./state/help-idle.js";
import { es } from "./i18n/strings.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";
import { passBoard, passCard, passItem } from "../test/pass-board-fixtures.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { TillPassScreen } from "./screens/till-pass-screen.js";
import type { TillPassBoard } from "./widgets/pass-board.js";
import type { TillShell } from "./widgets/till-shell.js";
import type { CapabilityFlag } from "./layout.js";
import { TillApi } from "./api/client.js";
import type { ReadOptions } from "./api/till-request.js";
import type { DevicePassBoard } from "./api/kitchen-api.js";
import type { DeviceEquipmentRead, KitchenScreenKind } from "./api/device-session-api.js";
import type { ZoneOffers } from "./api/menu-api.js";

const previousLocale = currentLocale();
beforeEach(() => setLocale("es-ES"));
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

const till = {
  locale: "es-ES",
  invoiceLocale: "es-ES",
  venueName: "Bar Pepe",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [],
  cardProvider: "none" as const,
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  formFactor: "pos",
  capabilities: ["show-expo"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null,
  nodeId: "n1",
  servers: [],
};

const counterOffers: ZoneOffers = {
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
  menus: servedMenus(
    [{ id: "cat-default", name: "Main menu", isDefault: true, versionId: "v1" }],
    [],
  ),
  offers: [],
};

const fireCard = passCard({
  key: "group:g-1",
  target: { kind: "group", partyId: "p-1", groupId: "g-1" },
  kind: "next_course",
  items: [passItem({ id: "a", phase: "requested", firedAt: null })],
  releaseTicketItemIds: ["r-1"],
  releaseContext: "ctx-1",
});
const deviceBoard = (): DevicePassBoard => ({
  board: passBoard({ toFire: [fireCard] }),
  stations: [],
  zones: null,
  display: { showNonPassStations: true },
});

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getTill: vi.fn().mockResolvedValue(till),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      kitchenScreens: [],
    }),
    reportBattery: vi.fn().mockResolvedValue(undefined),
    listStaff: vi.fn().mockResolvedValue([]),
    getLocales: vi.fn().mockResolvedValue({
      locales: [{ code: "es-ES", label: "Español" }],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
    }),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, [])),
    getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
    getDevicePassBoard: vi.fn().mockResolvedValue(deviceBoard()),
    getDevicePassMonitorBoard: vi.fn().mockResolvedValue(deviceBoard()),
    releaseDevicePass: vi.fn().mockResolvedValue({ releasedTicketItemIds: ["r-1"] }),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(counterOffers),
    listZoneOffers: vi.fn().mockResolvedValue(counterOffers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi;
}

async function flush(el: TillApp): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    await passScreen(el)?.updateComplete;
    await boardOf(el)?.updateComplete;
  }
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const passScreen = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillPassScreen>("till-pass-screen");
const boardOf = (el: TillApp) =>
  passScreen(el)?.shadowRoot?.querySelector<TillPassBoard>("till-pass-board") ?? null;
const fireButton = (el: TillApp) =>
  boardOf(el)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-pass-fire="group:g-1"]');

const deviceHeader = (el: TillApp) => {
  const screen = el.shadowRoot!.querySelector("till-pass-screen, till-station-screen");
  return (
    screen?.shadowRoot?.querySelector("till-kitchen-device-header") ??
    screen?.shadowRoot
      ?.querySelector("till-pass-board, till-station-queue")
      ?.shadowRoot?.querySelector("till-kitchen-device-header")
  );
};

async function mountDisplay(
  kind: KitchenScreenKind,
  capabilities: CapabilityFlag[],
  overrides: Record<string, unknown> = {},
  id: string | null = "kd-1",
) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds", capabilities }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: id ?? undefined,
      name: "Pantalla Pase",
      formFactor: "kds",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  return { el, api: api as TillApi & Record<string, ReturnType<typeof vi.fn>> };
}

describe("A773 pass screen: app", () => {
  it.each([
    ["station", ["show-station", "show-expo"], ["Grill", "Cold"]],
    ["pass", ["show-station", "show-expo"], ["Pase"]],
    ["pass_monitor", ["show-station", "show-expo"], ["Pantalla de pase"]],
    [null, ["show-station", "show-expo"], []],
    ["station", [], []],
    ["pass", [], []],
    ["pass_monitor", [], []],
    ["pass", ["show-station", "show-expo"], [], false],
  ] as const)(
    "offers the narrow floor kitchen rows for %s with %j: %j",
    async (kind, capabilities, rows, screenAvailable: boolean = true) => {
      const viewport = [innerWidth, innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(390, 844);
      const stations = [
        { id: "grill", name: "Grill", displayOrder: 0, isDefault: true, active: true, open: true },
        { id: "cold", name: "Cold", displayOrder: 1, isDefault: false, active: true, open: true },
        {
          id: "closed",
          name: "Closed",
          displayOrder: 2,
          isDefault: false,
          active: true,
          open: true,
        },
      ];
      const slots = stations.map(({ id, name }) => ({ id, name, available: id !== "closed" }));
      const room = {
        id: "room",
        name: "Room",
        displayOrder: 0,
        active: true,
        closed: false,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
        closesAt: null,
      };
      const checkTimeOnPass = kind === "pass" && rows.length > 0;
      const api = stubApi({
        ...(checkTimeOnPass && {
          getDeviceEquipment: vi.fn().mockResolvedValue({
            ...NFC_EQUIPMENT,
            notices: [
              {
                owner: "box-clock",
                key: "clock.check_time",
                code: "clock.check_time",
                severity: "error",
                params: {},
              },
              {
                owner: "fiscal",
                key: "clock.unusable",
                code: "clock.unusable",
                severity: "error",
                params: { clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 },
              },
            ],
          } satisfies DeviceEquipmentRead),
        }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: [...capabilities],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "handheld",
          formFactor: "pos",
          name: "Handheld",
          kitchenScreens:
            kind === null
              ? []
              : [
                  {
                    kind,
                    available: screenAvailable,
                    stations: slots,
                    zones: null,
                    showNonPassStations: true,
                  },
                ],
        }),
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["room", "terrace"])),
        listZones: vi
          .fn()
          .mockResolvedValue([room, { ...room, id: "terrace", name: "Terrace", displayOrder: 1 }]),
        listStations: vi.fn().mockResolvedValue(stations),
        getKitchenEntryCounts: vi
          .fn()
          .mockResolvedValue(kind === "pass" ? { pass: 1000 } : { pass_monitor: 2500 }),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
        personId: "p1",
        displayName: "Staff",
        permissions: [],
      });
      await flush(el);
      const shell = el.shadowRoot!.querySelector("till-shell")!;
      const chooser = () => shell.shadowRoot!.querySelector("[data-floor-zone-chooser]");
      const trigger = () => chooser()?.shadowRoot?.querySelector("button");
      await vi.waitFor(() => expect(trigger()).toBeInstanceOf(HTMLButtonElement));
      const checkTime = page.getByRole("button", { name: "Comprobar la hora" });
      if (checkTimeOnPass) await expect.element(checkTime).toBeVisible();
      const more = shell.shadowRoot!.querySelector("[data-floor-bar] .floor-menu")!;
      if (checkTimeOnPass) {
        await userEvent.click(trigger()!);
        await slidIn(actionSheetPart(chooser()!.shadowRoot!));
        await page.getByRole("menuitemradio", { name: "Terrace" }).click();
        await vi.waitFor(() => expect(chooser()?.getAttribute("label")).toBe("Terrace"));
      }
      await userEvent.click(more.shadowRoot!.querySelector("button")!);
      await slidIn(actionSheetPart(more.shadowRoot!));
      const kitchen = page.getByRole("group", { name: "Pantallas de cocina" });
      expect(
        kitchen
          .elements()
          .flatMap((group) =>
            Array.from(group.querySelectorAll("wt-menu-row"), (row) => row.getAttribute("label")),
          ),
      ).toEqual(rows);
      expect(more.querySelector(".station, .expo")).toBeNull();
      if (rows.length === 0) return;
      let screenTag = "till-pass-screen";
      if (kind === "station") {
        screenTag = "till-station-screen";
        await kitchen.getByRole("button", { name: "Cold", exact: true }).click();
        await vi.waitFor(() => {
          const screen = el.shadowRoot!.querySelector("till-station-screen");
          expect(screen?.shadowRoot!.querySelector("till-station-queue")).toHaveProperty(
            "stationId",
            "cold",
          );
        });
        expect(location.pathname).toMatch(/\/view\/station\/station\/cold$/u);
      } else {
        const row = kitchen.getByRole("button", { name: new RegExp(rows[0]!, "u") });
        const count =
          kind === "pass"
            ? es["floor.kitchen_send_one"]
            : es["floor.kitchen_send"].replace("{n}", "2,5");
        await expect.element(row).toHaveTextContent(count);
        await row.click();
        await vi.waitFor(() =>
          expect(boardOf(el)).toHaveProperty("mode", kind === "pass" ? "pass" : "monitor"),
        );
      }
      expect(shell.shadowRoot!.querySelector(".head")).toBeNull();
      expect(chooser()).toBeNull();
      const drillMore = shell.shadowRoot!.querySelectorAll('[data-test="more-menu"]');
      expect(drillMore).toHaveLength(1);
      expect(drillMore[0]!.closest("[data-drill-controls]")).not.toBeNull();
      await expect.element(page.elementLocator(drillMore[0]!)).toBeVisible();
      expect(drillMore[0]!.hasAttribute("bottom-sheet")).toBe(true);
      if (checkTimeOnPass) await expect.element(checkTime).toBeVisible();
      const boardScreen = el.shadowRoot!.querySelector(screenTag)!;
      const bar = boardScreen.shadowRoot!.querySelector("wt-top-bar")!;
      const content = bar.nextElementSibling!.getBoundingClientRect();
      const header = bar.getBoundingClientRect();
      const screen = boardScreen.getBoundingClientRect();
      expect.soft(header.top - screen.top).toBe(0);
      expect.soft([header.left, header.right]).toEqual([screen.left, screen.right]);
      expect.soft([content.left - screen.left, screen.right - content.right]).toEqual([16, 16]);
      expect
        .soft(bar.shadowRoot!.querySelector('[part="back-label"]')?.textContent)
        .toBe(es["tab.floor"]);
      const back = panelBackButton(bar);
      expect.soft(back).toHaveAttribute("aria-label", es["action.back_to_floor"]);
      await userEvent.click(back);
      await vi.waitFor(() =>
        expect(
          shell
            .shadowRoot!.querySelector(".floor-menu")
            ?.shadowRoot?.querySelector("button")
            ?.matches(":focus"),
        ).toBe(true),
      );
      expect(location.pathname).not.toContain("/view/");
      expect(chooser()?.getAttribute("label")).toBe(checkTimeOnPass ? "Terrace" : "Room");
    },
  );

  it("shows passive kitchen counts in More and keeps refreshes in their own opening", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    let change!: (event: string, data: string) => void;
    let finishInitial!: (counts: Record<string, number>) => void;
    let finishRefresh!: (counts: Record<string, number>) => void;
    let finishClosed!: (counts: Record<string, number>) => void;
    const counts = vi
      .fn<(options: ReadOptions) => Promise<Record<string, number>>>()
      .mockImplementationOnce(() => new Promise((resolve) => (finishInitial = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (finishRefresh = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (finishClosed = resolve)))
      .mockResolvedValue({ grill: 1500 });
    const room = {
      id: "room",
      name: "Room",
      displayOrder: 0,
      active: true,
      closed: false,
      hasPlan: true,
      layoutSetName: null,
      layoutDue: null,
      serviceMode: "table_tab",
      closesAt: null,
    };
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["show-station"] }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "handheld",
        formFactor: "pos",
        name: "Handheld",
        kitchenScreens: [
          {
            kind: "station",
            available: true,
            zones: null,
            stations: [{ id: "grill", name: "Grill", available: true }],
          },
        ],
      }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["room", "terrace"])),
      listZones: vi.fn().mockResolvedValue([room, { ...room, id: "terrace", name: "Terrace" }]),
      getKitchenEntryCounts: counts,
      readLiveEvents: (
        _types: readonly string[],
        onEvent: typeof change,
        { signal }: { signal: AbortSignal },
      ) => {
        change = onEvent;
        return new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
      },
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
      personId: "p1",
      displayName: "Staff",
      locale: "es-ES",
      permissions: [],
    });
    const shell = () => el.shadowRoot!.querySelector("till-shell");
    const trigger = () =>
      shell()
        ?.shadowRoot?.querySelector("[data-floor-bar] .floor-menu")
        ?.shadowRoot?.querySelector("button");
    const grill = () => page.getByRole("button", { name: /Grill/u });
    await vi.waitFor(() => expect(trigger()).toBeInstanceOf(HTMLButtonElement));
    await userEvent.click(trigger()!);
    await expect.element(grill()).toBeVisible();
    await vi.waitFor(() => expect(counts).toHaveBeenCalledTimes(1));
    change("change", '[{"type":"ticket_items"}]');
    await flush(el);
    expect(counts).toHaveBeenCalledTimes(1);
    finishInitial({ grill: 1000 });
    await vi.waitFor(() => expect(counts).toHaveBeenCalledTimes(2));
    const one = es["floor.kitchen_cooking_one"];
    await expect.element(grill()).toHaveTextContent(one);
    finishRefresh({});
    await expect.element(grill()).not.toHaveTextContent(one);

    change("change", '[{"type":"ticket_items"}]');
    await vi.waitFor(() => expect(counts).toHaveBeenCalledTimes(3));
    expect(counts.mock.calls[2]![0].signal?.aborted).toBe(false);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(counts.mock.calls[2]![0].signal?.aborted).toBe(true));
    await userEvent.click(trigger()!);
    const fractional = es["floor.kitchen_cooking"].replace("{n}", "1,5");
    await expect.element(grill()).toHaveTextContent(fractional);
    finishClosed({ grill: 9000 });
    await flush(el);
    await expect.element(grill()).toHaveTextContent(fractional);

    await page.viewport(1280, 844);
    const wideShell = el.shadowRoot!.querySelector<TillShell>("till-shell")!;
    await vi.waitFor(() => expect(wideShell.isNarrowFloor).toBe(false));
    await expect.element(grill().getByText(fractional, { exact: true })).toBeVisible();

    let finishRemoved!: (counts: Record<string, number>) => void;
    counts.mockImplementationOnce(() => new Promise((resolve) => (finishRemoved = resolve)));
    change("change", '[{"type":"ticket_items"}]');
    await vi.waitFor(() => expect(counts).toHaveBeenCalledTimes(5));
    const removedSignal = counts.mock.calls[4]![0].signal;
    expect(removedSignal?.aborted).toBe(false);
    wideShell.floorKitchenOpen = true;
    await vi.waitFor(() => expect(trigger()).toBeUndefined());
    await vi.waitFor(() => expect(removedSignal?.aborted).toBe(true));
    finishRemoved({ grill: 9000 });
    change("change", '[{"type":"ticket_items"}]');
    await flush(el);
    expect(counts).toHaveBeenCalledTimes(5);
  });

  it("a kitchen display mounts its configured Pass with only the Pass controls and Fire releases through the device route", async () => {
    const { el, api } = await mountDisplay("pass", ["prepare-orders", "run-the-pass"]);
    const screen = passScreen(el);
    expect(screen).not.toBeNull();
    expect(screen!.monitor).toBe(false);
    expect(screen!.deviceMode).toBe(true);
    expect(screen!.deviceId).toBe("kd-1");
    expect(screen!.serverOrigin).toBe(location.origin);
    await userEvent.click(fireButton(el)!);
    await flush(el);
    expect(api.releaseDevicePass).toHaveBeenCalledOnce();
    expect(vi.mocked(api.releaseDevicePass).mock.calls[0]![0]).toMatchObject({
      target: { kind: "group", partyId: "p-1", groupId: "g-1" },
      ticketItemIds: ["r-1"],
      expectedContext: "ctx-1",
    });
  });

  it("a kitchen Pass shows the board but hides Fire when it cannot mark orders ready", async () => {
    const { el } = await mountDisplay("pass", ["run-the-pass"]);
    expect(passScreen(el)?.monitor).toBe(false);
    expect(boardOf(el)?.shadowRoot?.querySelector('[data-card="group:g-1"]')).toBeInstanceOf(
      HTMLElement,
    );
    expect(fireButton(el)).toBeNull();
  });

  it("puts the dedicated Pass controls together in one header", async () => {
    const { el } = await mountDisplay("pass", ["prepare-orders", "run-the-pass"], {
      getDevicePassBoard: vi.fn().mockResolvedValue({
        ...deviceBoard(),
        zones: [{ id: "patio", name: "Patio", available: true }],
      }),
    });
    const header = deviceHeader(el);
    expect(header?.shadowRoot?.querySelector("h1")?.textContent?.trim()).toBe(es["expo.title"]);
    expect(header?.shadowRoot?.querySelector("wt-waitron-lockup")).not.toBeNull();
    const root = header!.shadowRoot!;
    expect(root.querySelector("[data-columns-open]")).not.toBeNull();
    expect(passScreen(el)!.shadowRoot!.querySelector("[data-covers]")).toBeNull();
    const menu = root.querySelector("wt-row-actions")!;
    await menu.updateComplete;
    const trigger = menu.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="trigger"]')!;
    const icon = trigger.assignedElements({ flatten: true })[0] as HTMLElementTagNameMap["wt-icon"];
    expect(icon.name).toBe("hamburger");
    await icon.updateComplete;
    const path = icon.shadowRoot!.querySelector("svg path");
    expect(path?.getAttribute("d")).toBeTruthy();
    expect(getComputedStyle(path!).shapeRendering).toBe("crispedges");
    const { width, height } = icon.getBoundingClientRect();
    expect([width, height]).toEqual([22, 22]);
    expect(
      el.shadowRoot!.querySelector("till-shell")!.shadowRoot!.querySelector(".language-corner"),
    ).toBeNull();
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    expect(menu.querySelector("[data-kitchen-language]")).toBeVisible();
    expect(menu.querySelector("[data-kitchen-theme]")).toBeVisible();
    expect(menu.querySelector("[data-kitchen-about]")).toBeVisible();
    expect(menu.querySelector("[data-switch-device]")).toBeNull();
  });

  it("ends an unattended personal visit before PIN entry", async () => {
    const { el } = await mountDisplay("pass", [], {
      listVisitStaff: async () => [{ personId: "p", displayName: "Sam West" }],
    });
    const header = deviceHeader(el)!.shadowRoot!;
    await userEvent.click(
      header.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!,
    );
    await userEvent.click(
      header.querySelector("[data-kitchen-you]")!.shadowRoot!.querySelector("button")!,
    );
    await page.getByRole("button", { name: "Sam West" }).click({ timeout: 2000 });
    const lock = header.querySelector("till-lock-screen")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    lock.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(30000);
    expect(lock.isConnected).toBe(false);
  });

  it.each([
    ["station", false],
    ["pass", false],
    ["pass_monitor", false],
    ["pass", true],
  ] as const)(
    "offers a personal visit only on an interactive board (%s, change PIN %s)",
    async (kind, changePin) => {
      const person = { personId: "p2", displayName: "Ben Cook" };
      const { el } = await mountDisplay(kind, [], {
        getTill: async () => ({ ...till, formFactor: "kds", clockingAvailable: true }),
        listVisitStaff: async () => [person],
        noteVisitActivity: async () => undefined,
        loginVisit: async () => ({ ...person, permissions: [], locale: "en-GB", visit: true }),
        forAccountVisit: () =>
          new TillApi("", async (url) =>
            Response.json(
              String(url).includes("attendance/hours")
                ? hoursView({ personId: person.personId, selection: { kind: "week" } })
                : String(url).includes("clock/state")
                  ? clockState("out", null, person.personId)
                  : String(url).includes("attendance/inbox")
                    ? { ...attendanceInbox([]), personId: person.personId }
                    : [],
            ),
          ),
      });
      const heading = () => deviceHeader(el)!.shadowRoot!.querySelector("h1")!.textContent;
      const original = heading();
      const menu = deviceHeader(el)!.shadowRoot!.querySelector("wt-row-actions")!;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      const language = menu.querySelector("[data-kitchen-language]")!;
      if (kind === "pass_monitor") {
        expect(menu.querySelector("[data-kitchen-you]")).toBeNull();
        return;
      }
      const you = menu.querySelector("[data-kitchen-you]");
      expect(you).toHaveProperty("label", es["floor.menu_you"]);
      expect.soft(you!.nextElementSibling?.localName).toBe("hr");
      expect.soft(you!.nextElementSibling?.nextElementSibling).toBe(language);
      el.parentElement!.setAttribute("data-theme", "dark");
      await userEvent.click(you!.shadowRoot!.querySelector("button")!);
      const click = (name: string) =>
        page.getByRole("button", { name, exact: true }).click({ timeout: 2000 });
      const lock = deviceHeader(el)!.shadowRoot!.querySelector("till-lock-screen")!;
      await vi.waitFor(() =>
        expect(lock.shadowRoot!.querySelector(".visit-roster wt-menu-row")).toBeTruthy(),
      );
      expect.soft(lock.getBoundingClientRect().height).toBeLessThan(400);
      expect.soft(lock.shadowRoot!.querySelector("wt-top-bar")).toBeNull();
      expect
        .soft(lock.shadowRoot!.querySelector("wt-form-actions wt-button")?.textContent?.trim())
        .toBe(es["action.cancel"]);
      const dialog = lock.closest("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      const surface = getComputedStyle(dialog).backgroundColor;
      const picker = lock.shadowRoot!.querySelector(".find-yourself")!;
      expect.soft(getComputedStyle(picker).backgroundColor).toBe(surface);
      const title = picker.querySelector("h1")!;
      expect.soft(parseFloat(getComputedStyle(title).fontSize)).toBeGreaterThanOrEqual(26);
      expect
        .soft(picker.querySelector("wt-button")!.getBoundingClientRect().left)
        .toBeCloseTo(title.getBoundingClientRect().left, 0);
      await click(person.displayName);
      const rect = (selector: string) =>
        lock.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
      expect.soft(rect(".pad-wrap").top - rect(".pin-dots").bottom).toBeGreaterThanOrEqual(24);
      expect.soft(rect(".pad-wrap").top - rect(".pin-dots").bottom).toBeLessThan(48);
      expect
        .soft(
          parseFloat(getComputedStyle(lock.shadowRoot!.querySelector(".pin-heading")!).fontSize),
        )
        .toBeGreaterThanOrEqual(26);
      const pad = lock.shadowRoot!.querySelector("till-numeric-pad")!;
      for (const key of "0123") {
        pad.shadowRoot!.querySelector<HTMLElement>('[data-key="' + key + '"]')!.click();
        await lock.updateComplete;
      }
      lock.shadowRoot!.querySelector<HTMLElement>(".submit")!.click();
      const done = page.getByRole("button", { name: "Done", exact: true });
      await expect.element(done, { timeout: 1000 }).toBeVisible();
      const visit = lock.shadowRoot!.querySelector("till-account-visit")!.shadowRoot!;
      expect(
        visit.querySelector(".visit-clock")?.getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(64);
      expect(
        visit.querySelector("wt-menu-row")?.getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(58);
      expect
        .soft(visit.querySelector("[data-visit-done]")?.getAttribute("variant"))
        .toBe("secondary");
      expect(
        visit.querySelector("[data-visit-done]")!.getBoundingClientRect().top,
      ).toBeGreaterThanOrEqual(visit.querySelector("main")!.getBoundingClientRect().bottom);
      const label = visit.querySelector("wt-menu-row")!.shadowRoot!.querySelector("[part=label]")!;
      expect.soft(parseFloat(getComputedStyle(label).fontSize)).toBeGreaterThanOrEqual(17);
      expect.soft(Number(getComputedStyle(label).fontWeight)).toBeGreaterThanOrEqual(600);
      expect(heading()).toBe(original);
      expect(currentLocale()).toBe("es-ES");
      await click("My hours");
      await vi.waitFor(() =>
        expect(
          visit.querySelector("till-hours-screen")?.shadowRoot?.querySelector("wt-top-bar")
            ?.heading,
        ).toBe("My hours"),
      );
      const hours = visit.querySelector("till-hours-screen")!.shadowRoot!;
      await vi.waitFor(() => expect(hours.querySelector(".content")).toBeTruthy());
      expect.soft(getComputedStyle(hours.querySelector(".content")!).backgroundColor).toBe(surface);
      await click("Back");
      if (changePin) {
        await click("Change PIN");
        for (const [digits, name] of [
          ["0123", "Next"],
          ["5678", "Next"],
          ["5678", "Save"],
        ] as const) {
          await userEvent.keyboard(digits);
          await click(name);
        }
      } else await done.click();
      await vi.waitFor(() => expect(lock.isConnected).toBe(false));
      if (changePin)
        await expect
          .element(page.getByText("PIN changed", { exact: true }), { timeout: 1200 })
          .toBeVisible();
      expect(heading()).toBe(original);
    },
  );

  it("keeps settings reachable on a station display with no stations", async () => {
    const { el } = await mountDisplay("station", ["prepare-orders"]);
    expect(deviceHeader(el)?.shadowRoot?.querySelector("wt-row-actions")).toBeInstanceOf(
      HTMLElement,
    );
    expect(deviceHeader(el)?.shadowRoot?.querySelector("[data-columns-open]")).toBeNull();
  });

  it("a kitchen language picked in the menu is still selected after reopening the display", async () => {
    const key = "waitron.kitchenDisplayLanguage.kd-1";
    onTestFinished(() => localStorage.removeItem(key));
    const options = {
      getLocales: vi.fn().mockResolvedValue({
        locales: [
          { code: "es-ES", label: "Español" },
          { code: "en-GB", label: "English" },
        ],
        venueDefault: "es-ES",
        loginDefault: "es-ES",
      }),
    };
    const { el } = await mountDisplay("pass", [], options);
    const menu = deviceHeader(el)!.shadowRoot!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(
      menu.querySelector("[data-kitchen-language]")!.shadowRoot!.querySelector("button")!,
    );
    const chooser = menu.querySelector("wt-language-chooser")!;
    await vi.waitFor(() =>
      expect(segmentedButton(chooser.shadowRoot!, "wt-segmented-control", "en-GB")).not.toBeNull(),
    );
    await userEvent.click(segmentedButton(chooser.shadowRoot!, "wt-segmented-control", "en-GB")!);
    expect(localStorage.getItem(key)).toBe("en-GB");
    el.remove();
    setLocale("es-ES");
    const reopened = await mountDisplay("pass", [], options);
    expect(deviceHeader(reopened.el)!.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe(
      "Pass",
    );
  });

  async function sizeMenu(el: TillApp) {
    const menu = deviceHeader(el)!.shadowRoot!.querySelector("wt-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    const row = menu.querySelector("[data-kitchen-size]");
    expect(row).toBeVisible();
    return { menu, trigger, row: row! };
  }

  it("chooses board text size from ☰ and remembers it only on this device", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1512, 900);
    const key = "waitron.kitchenTextSize.kd-1";
    onTestFinished(() => localStorage.removeItem(key));
    localStorage.setItem(key, "bad");
    const { el } = await mountDisplay("pass", []);
    const { menu, trigger, row } = await sizeMenu(el);
    expect(row).toHaveProperty("value", es["kitchen.normal"]);
    await userEvent.click(row.shadowRoot!.querySelector("button")!);
    await document.fonts.ready;
    expect(drawnLines(segmentedButton(menu, "wt-segmented-control", "extra")!)).toHaveLength(1);
    segmentedButton(menu, "wt-segmented-control", "normal")!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(menu.querySelector("wt-segmented-control")!.shadowRoot!.activeElement).toBe(
      segmentedButton(menu, "wt-segmented-control", "large"),
    );
    expect(localStorage.getItem(key)).toBe("bad");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(menu.shadowRoot!.activeElement).toBe(trigger));
    expect(row).not.toBeVisible();
    expect(localStorage.getItem(key)).toBe("large");
    el.remove();
    const station = await mountDisplay("station", ["prepare-orders"]);
    expect((await sizeMenu(station.el)).row).toHaveProperty("value", es["kitchen.large"]);
    station.el.remove();
    for (const id of ["other", null]) {
      const other = await mountDisplay("pass", [], {}, id);
      const pick = await sizeMenu(other.el);
      expect(pick.row).toHaveProperty("value", es["kitchen.normal"]);
      if (!id) {
        await userEvent.click(pick.row.shadowRoot!.querySelector("button")!);
        await userEvent.click(segmentedButton(pick.menu, "wt-segmented-control", "large")!);
        expect((await sizeMenu(other.el)).row).toHaveProperty("value", es["kitchen.large"]);
        expect(localStorage.getItem("waitron.kitchenTextSize.undefined")).toBeNull();
      }
      other.el.remove();
    }
  });

  it.each(["pass", "pass_monitor"] as const)("scales only the board on %s", async (kind) => {
    onTestFinished(() => localStorage.removeItem("waitron.kitchenTextSize.kd-1"));
    const { el } = await mountDisplay(kind, []);
    const heading = deviceHeader(el)!.shadowRoot!.querySelector("h1")!;
    const original = getComputedStyle(heading).fontSize;
    const board = boardOf(el)!.shadowRoot!;
    const font = (selector: string) => getComputedStyle(board.querySelector(selector)!).fontSize;
    expect(font(".item-name")).toBe("26px");
    const { menu, row } = await sizeMenu(el);
    await userEvent.click(row.shadowRoot!.querySelector("button")!);
    await userEvent.click(segmentedButton(menu, "wt-segmented-control", "extra")!);
    await flush(el);
    expect(font(".item-name")).toBe("33.8px");
    expect(font(".column-title")).toBe("24.7px");
    expect(getComputedStyle(heading).fontSize).toBe(original);
  });

  it("saves the theme picked from the kitchen menu", async () => {
    const previousTheme = currentThemeChoice();
    onTestFinished(() => chooseTheme(previousTheme));
    chooseTheme("light");
    const { el } = await mountDisplay("pass", []);
    const menu = deviceHeader(el)!.shadowRoot!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(
      menu.querySelector("[data-kitchen-theme]")!.shadowRoot!.querySelector("button")!,
    );
    await userEvent.click(segmentedButton(menu, "[data-test=theme-choices]", "dark")!);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(currentThemeChoice()).toBe("dark");
  });

  it("turns Help off after two idle minutes when it was turned on from the kitchen menu", async () => {
    const { el } = await mountDisplay("pass", []);
    onTestFinished(() => {
      vi.useRealTimers();
      setHelpMode(false);
    });
    const menu = deviceHeader(el)!.shadowRoot!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const helpButton = menu.querySelector<HTMLButtonElement>("[data-kitchen-help]")!;
    expect(helpButton.getAttribute("aria-pressed")).toBe("false");
    helpButton.click();
    expect(currentHelpMode()).toBe(true);
    await deviceHeader(el)!.updateComplete;
    expect(helpButton.getAttribute("aria-pressed")).toBe("true");
    vi.advanceTimersByTime(KITCHEN_HELP_IDLE_MS - 1);
    expect(currentHelpMode()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(currentHelpMode()).toBe(false);
  });

  it("shows the display's work columns despite an older hidden layout", async () => {
    const key = `waitron.kitchenColumns.v1.${JSON.stringify([location.origin, "kd-1", "pass_monitor", ""])}`;
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        order: PASS_COLUMNS.order,
        hidden: PASS_COLUMNS.order,
        collapsed: [],
      }),
    );
    onTestFinished(() => localStorage.removeItem(key));
    const { el } = await mountDisplay("pass_monitor", ["prepare-orders", "run-the-pass"]);
    expect(
      [...boardOf(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-column]")].map(
        (column) => column.dataset.column,
      ),
    ).toEqual(["toFire", "inProgress", "ready"]);
    const header = deviceHeader(el)?.shadowRoot;
    expect(header?.textContent).toContain("Solo lectura");
    expect(header?.querySelector("[data-columns-open]")).toBeNull();
  });

  it("a kitchen display with a monitor choice mounts the pass in monitor mode, with no Fire", async () => {
    const { el, api } = await mountDisplay("pass_monitor", ["prepare-orders", "run-the-pass"]);
    const screen = passScreen(el);
    expect(screen).not.toBeNull();
    expect(screen!.monitor).toBe(true);
    expect(screen!.deviceId).toBe("kd-1");
    expect(screen!.serverOrigin).toBe(location.origin);
    expect(boardOf(el)).not.toBeNull();
    expect(boardOf(el)!.shadowRoot!.querySelector("[data-pass-fire]")).toBeNull();
    const header = deviceHeader(el)!.shadowRoot!;
    await userEvent.click(
      header.querySelector("wt-row-actions")!.shadowRoot!.querySelector("[part=trigger]")!,
    );
    expect(header.querySelector("[data-kitchen-stations]")).toBeNull();
    expect(api.releaseDevicePass).not.toHaveBeenCalled();
  });

  it("checks the device again when the watched station read is refused", async () => {
    const identity = {
      deviceId: "kd-1",
      name: "Kitchen display",
      formFactor: "kds",
    };
    const { el } = await mountDisplay("station", [], {
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValueOnce({
          ...identity,
          kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
        })
        .mockResolvedValue({
          ...identity,
          kitchenScreens: [{ kind: "pass_monitor", available: true, stations: [], zones: null }],
        }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        canControl: false,
        stations: [
          {
            id: "grill",
            name: "Grill",
            available: true,
            queue: [],
            notices: [],
            printersDown: [],
            today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "default" },
          },
        ],
      }),
      getDeviceStationWatchBoard: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await expect.poll(() => passScreen(el)?.monitor).toBe(true);
    expect(el.shadowRoot!.querySelector("till-station-screen")).toBeNull();
  });

  it("returns from Watch to Control while a watched read is in flight", async () => {
    const key = kitchenDeviceStorageKey("stationSettings", {
      venueId: location.origin,
      deviceId: "kd-1",
      screen: "station",
    })!;
    localStorage.removeItem(key);
    onTestFinished(() => localStorage.removeItem(key));
    const stations = [
      {
        id: "grill",
        name: "Grill",
        available: true,
        queue: [],
        notices: [],
        printersDown: [],
        today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "default" },
      },
    ];
    let finish!: (board: DevicePassBoard) => void;
    const watch = vi.fn<(ids: readonly string[], options: ReadOptions) => Promise<DevicePassBoard>>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { el } = await mountDisplay("station", ["prepare-orders"], {
      getDeviceStationScreen: vi.fn().mockResolvedValue({ stations, canControl: true }),
      getDeviceStationWatchBoard: watch,
    });
    const station = el.shadowRoot!.querySelector("till-station-screen")!.shadowRoot!;
    const open = async () => {
      const screen = station.querySelector("till-pass-screen")?.shadowRoot ?? station;
      const board = screen.querySelector("till-pass-board, till-station-queue")?.shadowRoot;
      const header = (board ?? screen).querySelector("till-kitchen-device-header")!.shadowRoot!;
      await userEvent.click(
        header.querySelector("wt-row-actions")!.shadowRoot!.querySelector("[part=trigger]")!,
      );
      await userEvent.click(header.querySelector("[data-kitchen-stations]")!);
    };
    await open();
    await userEvent.click(segmentedButton(station, '[data-station-role="grill"]', "watch")!);
    emit(station.querySelector("wt-step-sheet")!, "wt-step-sheet-dismiss");
    await flush(el);
    expect(watch).toHaveBeenCalledOnce();
    await open();
    await userEvent.click(segmentedButton(station, '[data-station-role="grill"]', "control")!);
    await flush(el);
    expect(watch.mock.calls[0]![1].signal?.aborted).toBe(true);
    finish(deviceBoard());
    await flush(el);
    expect(station.querySelector("till-pass-screen")).toBeNull();
    expect(station.querySelector("till-station-queue")).not.toBeNull();
  });

  it.each(["Escape", "Back"] as const)(
    "closes the Stations sheet at once on %s, and the sheet then slides away",
    async (how) => {
      const { el } = await mountDisplay("station", ["prepare-orders"], {
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              id: "grill",
              name: "Grill",
              available: true,
              queue: [],
              notices: [],
              printersDown: [],
              today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "default" },
            },
          ],
          canControl: true,
        }),
      });
      const station = el.shadowRoot!.querySelector("till-station-screen")!.shadowRoot!;
      const header = station
        .querySelector("till-station-queue")!
        .shadowRoot!.querySelector("till-kitchen-device-header")!.shadowRoot!;
      await userEvent.click(
        header.querySelector("wt-row-actions")!.shadowRoot!.querySelector("[part=trigger]")!,
      );
      await userEvent.click(header.querySelector("[data-kitchen-stations]")!);
      await flush(el);
      const sheet = station.querySelector<WtStepSheet>("wt-step-sheet")!;
      await endSlideOf(sheet);
      el.style.setProperty("--wt-duration-move", "9s");
      if (how === "Escape") await userEvent.keyboard("{Escape}");
      else await userEvent.click(sheet.shadowRoot!.querySelector<HTMLElement>("[part=back]")!);
      await flush(el);
      expect(sheet.open).toBe(false);
      await expectSlidesAway(sheet);
      expect(station.querySelector("wt-step-sheet")).toBeNull();
    },
  );

  it.each([
    [390, true],
    [1280, true],
    [390, false],
  ] as const)(
    "at %i px the till's configured Pass uses its profile board and Back returns to its home (Counter configured: %s)",
    async (width, hasCounter) => {
      const viewport = [innerWidth, innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(width, 844);
      const api = stubApi({
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(hasCounter ? undefined : [])),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
        }),
      }) as TillApi & Record<string, ReturnType<typeof vi.fn>>;
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
        personId: "p1",
        displayName: "Ana",
        permissions: [],
      });
      await flush(el);
      const chooser = el
        .shadowRoot!.querySelector("till-shell")!
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
          "[data-floor-bar] .floor-menu",
        );
      if (!hasCounter)
        expect(
          chooser!.closest("[data-floor-bar]")!.querySelector("[data-floor-zone-chooser]"),
        ).toHaveProperty("disabled", true);
      await chooser!.updateComplete;
      await userEvent.click(chooser!.shadowRoot!.querySelector("button")!);
      await slidIn(actionSheetPart(chooser!.shadowRoot!));
      await page.getByRole("button", { name: "Pase", exact: true }).click();
      await flush(el);
      const screen = passScreen(el);
      expect(screen).not.toBeNull();
      expect(screen!.getAttribute("slot")).toBe("drill");
      expect(screen!.deviceId).toBe("till-dev");
      expect(screen!.serverOrigin).toBe(location.origin);
      expect(api.getDevicePassBoard).toHaveBeenCalled();
      expect(boardOf(el)).not.toBeNull();
      const bar = screen!.shadowRoot!.querySelector("wt-top-bar")!;
      const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      expect(label.textContent).toBe(hasCounter ? es["tab.counter"] : es["action.back"]);
      await expect
        .element(
          page.getByRole("button", { name: hasCounter ? es["expo.back"] : es["action.back"] }),
        )
        .toBeVisible();
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
      await userEvent.click(panelBackButton(bar));
      await flush(el);
      expect(passScreen(el)).toBeNull();
      if (hasCounter) expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
      else expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).not.toBeNull();
      const returned = el
        .shadowRoot!.querySelector("till-shell")!
        .shadowRoot!.querySelector("[data-floor-bar] .floor-menu")!;
      await vi.waitFor(() =>
        expect(returned.shadowRoot!.activeElement).toBe(
          returned.shadowRoot!.querySelector("button"),
        ),
      );
    },
  );
});
