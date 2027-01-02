import { appRefusal } from "../test/order-refusal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { deviceZonesFixture } from "../test/device-zones.js";
import { deferred } from "../test/clock-app.js";
import { noOrderWarning } from "../test/table-warning.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { FloorZone, TableState } from "./api/floor-api.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillFloorScreen } from "./screens/till-floor-screen.js";
import type { TillApp } from "./till-app.js";
import type { TableWarningAnswer } from "./state/warning-replies.js";
import "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import {
  flush,
  mountApp,
  openTable,
  resetAllergyFixture,
  table4,
  till,
} from "../test/allergy-app-fixture.js";

const locale = currentLocale();
afterEach(async () => {
  cleanupWidgets();
  setLocale(locale);
  await resetPage();
});

const room: FloorZone = {
  id: "z1",
  name: "Room",
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

function seated(signals: TableState["signals"]): TableState {
  return {
    id: "t9",
    label: "T9",
    shortName: "T9",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 2,
    tabTotal: "20.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals,
    party: {
      id: "p9",
      kitchenNote: { scope: { partyId: "p9" }, note: null, revision: 0, ownerRevision: 1 },
      revision: 1,
      guestCount: 2,
      state: "open",
      name: null,
      displayName: "T9",
      openingBillId: null,
      outstanding: "0.00",
      billCount: 1,
      tableIds: ["t9"],
      unsentDrafts: [],
      reminder: null,
    },
  };
}

function floorUntilSnoozed(
  answers: ReturnType<typeof vi.fn>[],
  readFailsAfterSnooze: boolean,
  kind: "no_order_yet" | "quiet_table",
) {
  return vi.fn(async () => {
    if (answers.every((answer) => answer.mock.calls.length === 0))
      return [seated([{ ...noOrderWarning(), kind }])];
    if (readFailsAfterSnooze) throw { code: "server.internal" };
    return [seated([])];
  });
}

async function mount(
  snoozeTableWarning: ReturnType<typeof vi.fn>,
  options: {
    capabilities?: string[];
    readFailsAfterSnooze?: boolean;
    kind?: "no_order_yet" | "quiet_table";
    checkQuietTable?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const checkQuietTable = options.checkQuietTable ?? vi.fn();
  setLocale("en-GB");
  await pageAt(390, 844);
  const api = {
    getLocales: vi
      .fn()
      .mockResolvedValue({ locales: [{ code: "en-GB", label: "English" }], venueDefault: "en-GB" }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
    getTill: vi.fn().mockResolvedValue({
      locale: "en-GB",
      invoiceLocale: "en-GB",
      venueName: "Restaurant",
      nif: "B12345678",
      orderFlow: "prepay",
      courses: [],
      cardProvider: "none",
      tipsEnabled: false,
      tipRates: ["5", "10", "15"],
      formFactor: "pos",
      capabilities: options.capabilities ?? ["take-orders"],
      inactivityTimeoutSeconds: null,
      nodeId: "node",
      servers: [],
    }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "device",
      name: "Till",
      formFactor: "pos",
      profileId: "profile",
    }),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
    listDefaultZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    listZoneOffers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    setServiceZone: vi.fn(),
    listStaff: vi.fn().mockResolvedValue([]),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    listZones: vi.fn().mockResolvedValue([room]),
    getTablesState: floorUntilSnoozed(
      [snoozeTableWarning, checkQuietTable],
      options.readFailsAfterSnooze ?? false,
      options.kind ?? "no_order_yet",
    ),
    snoozeTableWarning,
    checkQuietTable,
    logout: vi.fn().mockResolvedValue(undefined),
    putLocale: vi.fn().mockResolvedValue(undefined),
  };
  const { el } = await mountWidget<TillApp>("till-app", { api: api as unknown as TillApi });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  el.shadowRoot!.querySelector("till-lock-screen")!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { personId: "person", displayName: "Ana", permissions: [], locale: "en-GB" },
      bubbles: true,
      composed: true,
    }),
  );
  const floor = () => el.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen");
  await vi.waitFor(() =>
    expect(
      options.capabilities === undefined ? snoozeButton(floor()) : warningRow(floor()),
    ).toBeTruthy(),
  );
  return { el, floor: floor()!, api };
}

const warningRow = (floor: TillFloorScreen | null) =>
  floor?.shadowRoot?.querySelector('[data-job-table="t9"][data-job="table-warning"]') ?? null;
const snoozeButton = (floor: TillFloorScreen | null) =>
  warningRow(floor)?.querySelector("wt-button") ?? null;

/** Sends an answer as a pressed button would, whether or not one is on screen and enabled. */
function answerDirectly(floor: TillFloorScreen, answer: "snooze" | "checked", tableId = "t9") {
  floor.dispatchEvent(
    new CustomEvent<TableWarningAnswer>("table-warning-answer", {
      detail: {
        tableId,
        partyId: "p9",
        dueAt: "2000-01-01T00:00:00.000Z",
        kind: "quiet_table",
        answer,
      },
      bubbles: true,
      composed: true,
    }),
  );
}

async function press(floor: TillFloorScreen, answer: "snooze" | "checked"): Promise<void> {
  if (answer === "snooze") return userEvent.click(snoozeButton(floor)!);
  const checked = [...warningRow(floor)!.querySelectorAll("wt-button")].find(
    (button) => button.textContent!.trim() === t("floor.checked_warning"),
  );
  return userEvent.click(checked!);
}

it.each(["no_order_yet", "quiet_table"] as const)(
  "sends Snooze on %s to the server, then reads the floor without it",
  async (kind) => {
    const snoozeTableWarning = vi.fn().mockResolvedValue(undefined);
    const { floor, api } = await mount(snoozeTableWarning, { kind });
    const reads = api.getTablesState.mock.calls.length;

    await userEvent.click(snoozeButton(floor)!);

    expect(snoozeTableWarning).toHaveBeenCalledExactlyOnceWith(
      "t9",
      kind,
      "p9",
      "2000-01-01T00:00:00.000Z",
    );
    await vi.waitFor(() => expect(api.getTablesState.mock.calls.length).toBe(reads + 1));
    await vi.waitFor(() => expect(snoozeButton(floor)).toBeNull());
    expect(warningRow(floor)).toBeNull();
  },
);

it("sends Checked on a quiet table to the server, then reads the floor without it", async () => {
  const snoozeTableWarning = vi.fn();
  const checkQuietTable = vi.fn().mockResolvedValue(undefined);
  const { floor, api } = await mount(snoozeTableWarning, {
    kind: "quiet_table",
    checkQuietTable,
  });
  const reads = api.getTablesState.mock.calls.length;

  await press(floor, "checked");

  expect(checkQuietTable).toHaveBeenCalledExactlyOnceWith("t9", "p9", "2000-01-01T00:00:00.000Z");
  expect(snoozeTableWarning).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(api.getTablesState.mock.calls.length).toBe(reads + 1));
  await vi.waitFor(() => expect(warningRow(floor)).toBeNull());
});

it("sends no second answer to a warning until the first answer's floor refresh has finished", async () => {
  const snoozed = deferred<undefined>();
  const snoozeTableWarning = vi.fn(() => snoozed.promise);
  const checkQuietTable = vi.fn().mockResolvedValue(undefined);
  const { floor, api } = await mount(snoozeTableWarning, { kind: "quiet_table", checkQuietTable });
  const answers = () => [...warningRow(floor)!.querySelectorAll("wt-button")];
  const checkedAgain = () => answerDirectly(floor, "checked");

  await press(floor, "snooze");
  await vi.waitFor(() => expect(answers().map((button) => button.disabled)).toEqual([true, true]));
  checkedAgain();
  expect(checkQuietTable).not.toHaveBeenCalled();

  const read = deferred<undefined>();
  api.getTablesState.mockImplementation(async () => {
    await read.promise;
    return [seated([])];
  });
  const reads = api.getTablesState.mock.calls.length;
  snoozed.resolve(undefined);
  await vi.waitFor(() => expect(api.getTablesState.mock.calls.length).toBe(reads + 1));
  checkedAgain();
  expect(checkQuietTable).not.toHaveBeenCalled();

  read.resolve(undefined);
  await vi.waitFor(() => expect(warningRow(floor)).toBeNull());
  await new Promise((resolve) => setTimeout(resolve));
  checkedAgain();
  expect(checkQuietTable).toHaveBeenCalledExactlyOnceWith("t9", "p9", "2000-01-01T00:00:00.000Z");
  expect(snoozeTableWarning).toHaveBeenCalledOnce();
});

it("sends no second answer from another table of the same party while the first is pending", async () => {
  const snoozed = deferred<undefined>();
  const snoozeTableWarning = vi.fn(() => snoozed.promise);
  const checkQuietTable = vi.fn().mockResolvedValue(undefined);
  const { floor } = await mount(snoozeTableWarning, { kind: "quiet_table", checkQuietTable });

  await press(floor, "snooze");
  expect(snoozeTableWarning).toHaveBeenCalledOnce();
  answerDirectly(floor, "checked", "t10");

  expect(checkQuietTable).not.toHaveBeenCalled();
  snoozed.resolve(undefined);
  await vi.waitFor(() => expect(warningRow(floor)).toBeNull());
});

describe.each(["snooze", "checked"] as const)("%s", (answer) => {
  it.each([
    [
      "a zone the device does not serve",
      { code: "service_zone.not_allowed" },
      () => codeMessage("service_zone.not_allowed"),
    ],
    [
      "a device whose profile does not allow it",
      { code: "device.forbidden_action" },
      () => codeMessage("device.forbidden_action"),
    ],
    ["a failure with no code", new Error("offline"), () => t("table.error")],
  ])(
    "says why the answer was refused for %s, still reads the floor, and takes another answer",
    async (_name, refusal, said) => {
      const refused = vi.fn().mockRejectedValue(refusal);
      const { el, floor, api } =
        answer === "snooze"
          ? await mount(refused)
          : await mount(vi.fn(), { kind: "quiet_table", checkQuietTable: refused });
      const reads = api.getTablesState.mock.calls.length;

      await press(floor, answer);

      expect(refused).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(api.getTablesState.mock.calls.length).toBe(reads + 1));
      await vi.waitFor(() => expect(appRefusal(el)?.textContent).toContain(said()));
      await api.getTablesState.mock.results[reads]!.value;
      await new Promise((resolve) => setTimeout(resolve));

      answerDirectly(floor, answer);
      expect(refused).toHaveBeenCalledTimes(2);
    },
  );
});

it("shows no error when Snooze succeeds and the floor read after it fails", async () => {
  const snoozeTableWarning = vi.fn().mockResolvedValue(undefined);
  const { el, floor, api } = await mount(snoozeTableWarning, { readFailsAfterSnooze: true });
  const reads = api.getTablesState.mock.calls.length;

  await userEvent.click(snoozeButton(floor)!);

  expect(snoozeTableWarning).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(api.getTablesState.mock.calls.length).toBe(reads + 1));
  await expect(api.getTablesState.mock.results[reads]!.value).rejects.toEqual({
    code: "server.internal",
  });
  // A task turn runs every microtask the failed read set off; then the render they asked for.
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
  expect(appRefusal(el)).toBeNull();
});

it("shows the warning and hides Snooze on a device that cannot take orders", async () => {
  const { floor } = await mount(vi.fn(), { capabilities: [] });
  expect(warningRow(floor)?.textContent).toContain("Take the order");
  expect(snoozeButton(floor)).toBeNull();
});

it.each(["snooze", "checked"])(
  "answers %s from the order and removes its warning after the Floor refresh",
  async (answer) => {
    resetAllergyFixture();
    await pageAt(390, 844);
    const warning = { ...noOrderWarning(), kind: "quiet_table" as const };
    const reply = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till("pos"), capabilities: ["take-orders"] }),
      [answer === "checked" ? "checkQuietTable" : "snoozeTableWarning"]: reply,
      getTablesState: vi.fn(async () => [
        { ...table4, signals: reply.mock.calls.length === 0 ? [warning] : [] },
      ]),
    });
    const order = await openTable(el);
    await showView(order, "order");
    const band = () => order.shadowRoot?.querySelector("till-table-warning-band")?.shadowRoot;
    const button = () => band()?.querySelector<HTMLButtonElement>(`[data-warning-${answer}]`);
    await expect
      .poll(() => button()?.textContent?.trim())
      .toBe(answer === "checked" ? "Checked" : "Snooze 5 min");
    await userEvent.click(button()!);
    if (answer === "checked")
      expect(reply).toHaveBeenCalledExactlyOnceWith("t4", "v1", warning.dueAt);
    else expect(reply).toHaveBeenCalledExactlyOnceWith("t4", "quiet_table", "v1", warning.dueAt);
    await expect.poll(() => band()?.querySelector("[data-table-warning-band]")).toBeNull();
  },
);

it("shows the order's warning answers disabled while its Snooze is pending", async () => {
  resetAllergyFixture();
  await pageAt(390, 844);
  const warning = { ...noOrderWarning(), kind: "quiet_table" as const };
  const snoozed = deferred<undefined>();
  const snooze = vi.fn(() => snoozed.promise);
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({ ...till("pos"), capabilities: ["take-orders"] }),
    snoozeTableWarning: snooze,
    getTablesState: vi.fn(async () => [
      { ...table4, signals: snooze.mock.calls.length === 0 ? [warning] : [] },
    ]),
  });
  const order = await openTable(el);
  await showView(order, "order");
  const band = () => order.shadowRoot?.querySelector("till-table-warning-band")?.shadowRoot;
  const answers = () => [...(band()?.querySelectorAll<HTMLButtonElement>("wt-button") ?? [])];
  await expect.poll(() => answers().map((button) => button.disabled)).toEqual([false, false]);
  await userEvent.click(answers()[0]!);
  await expect.poll(() => answers().map((button) => button.disabled)).toEqual([true, true]);
  snoozed.resolve(undefined);
  await expect.poll(() => band()?.querySelector("[data-table-warning-band]")).toBeNull();
});

it.each([
  ["till", false],
  ["handheld", true],
] as const)(
  "disables the order's warning answers on a %s while the box is unreachable, and enables them before the tables are read again",
  async (_device, smallScreen) => {
    resetAllergyFixture();
    await pageAt(390, 844);
    const warning = { ...noOrderWarning(), kind: "quiet_table" as const };
    const checkQuietTable = vi.fn().mockResolvedValue(undefined);
    let reachable = true;
    const read = vi.fn<() => Promise<TableState[]>>(async () => [
      { ...table4, signals: [warning] },
    ]);
    const { el } = await mountApp(
      {
        getTill: vi.fn().mockResolvedValue({ ...till("pos"), capabilities: ["take-orders"] }),
        checkQuietTable,
        getTablesState: read,
      },
      undefined,
      undefined,
      smallScreen,
    );
    const router = new ServerRouter({
      origin: location.origin,
      fetchImpl: async () => {
        if (!reachable) throw new TypeError("Failed to fetch");
        return Response.json({ acceptingSales: true, term: 1 });
      },
    });
    el.router = router;
    const order = await openTable(el);
    expect(order.embedded).toBe(smallScreen);
    await showView(order, "order");
    const heard = vi.fn();
    el.addEventListener("table-warning-answer", heard, { capture: true });
    const answers = () => [
      ...(order.shadowRoot
        ?.querySelector("till-table-warning-band")
        ?.shadowRoot?.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button") ?? []),
    ];
    const disabled = () => answers().map((button) => button.disabled);
    await expect.poll(disabled).toEqual([false, false]);

    reachable = false;
    await router.probeNow();
    await expect.poll(() => el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull();
    expect(disabled()).toEqual([true, true]);
    await userEvent.click(answers()[1]!, { force: true });
    expect(heard).not.toHaveBeenCalled();
    expect(checkQuietTable).not.toHaveBeenCalled();

    read.mockRejectedValue(new TypeError("Failed to fetch"));
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    const unanswered = deferred<TableState[]>();
    read.mockReturnValue(unanswered.promise);
    reachable = true;
    await router.probeNow();
    await expect.poll(() => el.shadowRoot!.querySelector("wt-banner[data-no-box]")).toBeNull();
    expect(disabled()).toEqual([false, false]);
    await userEvent.click(answers()[1]!);
    expect(heard).toHaveBeenCalledOnce();
    expect(checkQuietTable).toHaveBeenCalledExactlyOnceWith("t4", "v1", warning.dueAt);
  },
);
