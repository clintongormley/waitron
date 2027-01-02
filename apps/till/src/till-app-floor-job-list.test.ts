import { mapLook } from "./state/floor-look.js";
import { usePressClock, pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { PartyAllergyRead } from "@waitron/module";
import type { TableSignal } from "@waitron/shared";
import { balanceOf } from "../test/bill-pay-app.js";
import { deferred } from "../test/clock-app.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { asPage } from "../test/page-layout.js";
import {
  api,
  checkBill,
  emit,
  flush,
  floor,
  held,
  mountApp,
  seated,
  shell,
  tabBill,
  table7,
  table9,
  tableOrder,
  till,
  toFloor,
  zone,
} from "../test/party-app-fixture.js";
import { TillApi } from "./api/client.js";
import type { FloorBookingMoveRead, TableState } from "./api/floor-api.js";
import type { OrderGroup } from "./api/kitchen-api.js";
import type { CapabilityFlag } from "./layout.js";
import {
  mountWidget,
  openAllZones,
  pageAt,
  panelBackButton,
  resetPage,
} from "./widgets/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";

const items = [{ lineId: "lager", quantity: "1.500" }];
const ready: TableSignal = {
  kind: "ready",
  byStation: [
    {
      stationId: "bar",
      stationName: "Bar",
      count: 1,
      oldestReadyAt: null,
      readyWarningAfterMinutes: 3,
      collection: { dishes: [{ name: "Lager", quantity: "1.500" }], items, stationItems: items },
    },
  ],
};

afterEach(async () => {
  await commands.parkTouch();
  await resetPage();
});

async function phone(
  overrides: Record<string, unknown>,
  capabilities: CapabilityFlag[] = ["take-orders", "hand-over-orders"],
  permissions = ["payment.take"],
) {
  await pageAt(390, 844);
  const formFactor = "pos";
  const { el } = await mountApp(
    {
      getTill: vi.fn(async () => ({ ...till, formFactor, capabilities })),
      getDeviceIdentity: vi.fn(async () => ({ deviceId: "phone", formFactor })),
      getTablesState: vi.fn(async () => [seated({ signals: [ready] })]),
      ...overrides,
    },
    { smallScreen: true },
  );
  await toFloor(el, permissions);
  return el;
}

async function openFloorMenu(el: Awaited<ReturnType<typeof phone>>, draft = false) {
  const row = () =>
    floor(el)?.shadowRoot?.querySelector(
      draft ? ".floor-job-table[data-floor-draft]" : '.floor-job-open[data-floor-table="t4"]',
    );
  await vi.waitFor(() => expect(row()).toBeTruthy());
  row()!.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
  );
  await expect.element(page.getByRole("button", { name: "Open the order" })).toBeVisible();
}

it("an open Floor menu counts saved dishes after a quantity-only refresh", async () => {
  let dishCount = 1;
  const el = await phone(
    {
      getTablesState: vi.fn(async () => [
        seated(
          { signals: [ready] },
          {
            unsentDrafts: [
              {
                billId: "wo-check",
                billNumber: 2,
                ownerId: "p1",
                ownerName: "Ana",
                lineCount: 1,
                dishCount,
                savedAt: "2026-11-01T12:00:00Z",
              },
            ],
          },
        ),
        table9,
      ]),
    },
    ["take-orders"],
    [],
  );
  await openFloorMenu(el, true);
  const one = page.getByText("Bill 2 · Your unsent order: 1 item", { exact: true });
  await expect.element(one).toBeVisible();
  dishCount = 3;
  emit(floor(el)!, "floor-refresh", { poll: true });
  await expect
    .element(page.getByText("Bill 2 · Your unsent order: 3 items", { exact: true }))
    .toBeVisible();
  dishCount = 1;
  emit(floor(el)!, "floor-refresh", { poll: true });
  await expect.element(one).toBeVisible();
});

const allergyView: PartyAllergyRead = {
  partyId: "v1",
  snapshot: {
    revision: 3,
    answer: "allergies",
    guests: [{ id: "g1", position: 0, who: "", allergens: { nuts: {} }, note: "" }],
    ticks: [],
    changedAt: null,
    changedBy: null,
  },
  dishes: [],
};

it.each([
  ["Allergies", "till-party-allergy-dialog", "Allergies Not reviewed"],
  ["Guests", "till-party-guests-dialog", "Guests 3"],
  ["Name the party", "till-party-name-dialog", "Name the party"],
  ["Move to another table", "[data-target-picker]", "Move to another table"],
])("opens %s from Floor using the Order action", async (name, panel, accessibleName) => {
  const draft = name === "Guests";
  const unsentDrafts = draft
    ? [
        {
          billId: "wo-check",
          billNumber: 2,
          ownerId: "p1",
          ownerName: "Ana",
          lineCount: 2,
          savedAt: "2026-11-01T12:00:00Z",
        },
      ]
    : [];
  const el = await phone(
    {
      getTablesState: vi.fn(async () => [seated({ signals: [ready] }, { unsentDrafts }), table9]),
    },
    ["take-orders"],
    [],
  );
  await openFloorMenu(el, draft);
  if (draft)
    await expect
      .element(page.getByText("Bill 2 · Your unsent order: 2 items", { exact: true }))
      .toBeVisible();
  await page.getByRole("button", { name: accessibleName, exact: true }).click();
  await vi.waitFor(() => expect(tableOrder(el)?.party?.id).toBe("v1"));
  const root = name === "Allergies" ? el.shadowRoot! : tableOrder(el)!.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector(panel)).not.toBeNull());
  if (draft) {
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    const editor = root.querySelector(panel)!;
    const sheet = editor.shadowRoot!.querySelector("wt-step-sheet");
    await userEvent.click(
      sheet
        ? sheet.shadowRoot!.querySelector<HTMLElement>(".heading-back")!
        : panelBackButton(editor.shadowRoot!.querySelector("wt-top-bar")!),
    );
    await vi.waitFor(() => {
      expect(root.querySelector(panel)).toBeNull();
      const menu = root.querySelector("[data-table-menu]")!;
      expect(root.activeElement).toBe(menu);
      expect(menu.shadowRoot!.activeElement).toBe(
        menu.shadowRoot!.querySelector("button[part=trigger]"),
      );
    });
  }
});

it("leaves the next order alone if the chosen Floor action's order read was overtaken", async () => {
  const read = held();
  const el = await phone({
    getTablesState: vi.fn(async () => [seated({ signals: [ready] }), table7]),
    getPartyBills: vi.fn((id: string) =>
      id === "v1"
        ? read.call()
        : Promise.resolve([{ ...tabBill, partyId: "v7", workingOrderId: "wo-7" }]),
    ),
  });
  await openFloorMenu(el);
  await page.getByRole("button", { name: "Guests 3" }).click();
  await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
  emit(shell(el), "screen-select", { screen: "floor" });
  await vi.waitFor(() => expect(floor(el)).not.toBeNull());
  emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
  await vi.waitFor(() => {
    expect(tableOrder(el)?.party?.id).toBe("v7");
    expect(tableOrder(el)?.loading).toBe(false);
  });
  read.answer.settle([tabBill]);
  await flush(el);
  expect(tableOrder(el)!.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
});

it.each(["v1", "v7"])(
  "keeps or replaces Floor's allergy flag for an answer from %s",
  async (partyId) => {
    const read = held();
    const el = await phone({
      getTablesState: vi.fn(async () => [seated({ signals: [ready], hasAllergy: true })]),
    });
    api.readPartyAllergy = vi.fn<TillApi["readPartyAllergy"]>(
      () => read.call() as Promise<PartyAllergyRead>,
    );
    await openFloorMenu(el);
    const row = floor(el)!
      .shadowRoot!.querySelector("till-table-details-sheet")!
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
        '[data-action="allergy"] wt-menu-row',
      )!;
    expect(row.value).toBe("Allergy");
    await vi.waitFor(() => expect(read.call).toHaveBeenCalledOnce());
    read.answer.settle({ ...allergyView, partyId });
    await read.call.mock.results[0]!.value;
    await flush(el);
    expect(row.value).toBe(partyId === "v1" ? "Nuts" : "Allergy");
  },
);

it.each([undefined, "party.not_open", "party.out_of_date"])(
  "changes Bill requested directly on Floor and reports any refusal (%s)",
  async (code) => {
    let saved = false;
    const write = deferred<void>();
    const requestBill = vi.fn<TillApi["requestBill"]>(async (_id, command) => {
      if (code !== undefined) throw { code };
      await write.promise;
      saved = command.requested;
      return { revision: 4, billRequestedAt: saved ? "2026-11-01T12:00:00Z" : null };
    });
    const tables = () => [
      seated(
        {
          signals: saved
            ? [ready, { kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }]
            : [ready],
        },
        { revision: saved ? 4 : 3 },
      ),
    ];
    const refresh = deferred<TableState[]>();
    const getTablesState = vi.fn(async () =>
      code === "party.out_of_date" && requestBill.mock.calls.length ? refresh.promise : tables(),
    );
    const el = await phone({ getTablesState, requestBill });
    await openFloorMenu(el);
    const control = page.getByRole("switch", { name: "Bill requested" });
    await expect.element(control).not.toBeChecked();
    await control.click();
    expect(requestBill).toHaveBeenCalledExactlyOnceWith(
      "v1",
      { expectedPartyRevision: 3, requested: true, submissionId: expect.any(String) },
      { signal: expect.any(AbortSignal) },
    );
    try {
      if (code === undefined) {
        await expect.element(control).toBeDisabled();
        expect.soft(control.element()).toBeChecked();
        const move = page.getByRole("button", { name: "Move to another table" });
        expect.soft(move.element()).toBeDisabled();
        expect.soft(page.getByRole("button", { name: "Finish table" }).element()).toBeDisabled();
        const switchHost = (control.element().getRootNode() as ShadowRoot).host;
        switchHost.closest<HTMLElement>(".bill-request-row")!.click();
        expect(requestBill).toHaveBeenCalledOnce();
        write.resolve();
        await expect.element(control).toBeChecked();
        await vi.waitFor(() => expect(floor(el)?.tables[0]?.party?.revision).toBe(4));
      } else {
        await expect
          .element(page.getByText(codeMessage(code), { exact: true }), { timeout: 1_000 })
          .toBeVisible();
      }
    } finally {
      write.resolve();
      refresh.resolve(tables());
    }
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
  },
);

it("finishes an occupied table from Floor and returns to Floor", async () => {
  const el = await phone({});
  const title = await vi.waitFor(() => {
    const name = floor(el)?.shadowRoot?.querySelector(".floor-job-title");
    expect(name).toBeTruthy();
    return name!;
  });
  expect.soft(getComputedStyle(title).fontSize).toBe("16px");
  await openFloorMenu(el);
  const primary = page.getByRole("button", { name: "Open the order" }).element();
  expect(getComputedStyle(primary).fontSize).toBe("16px");
  await page.getByRole("button", { name: "Finish table", exact: true }).click();
  await vi.waitFor(() => expect(api.finishTable).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(floor(el)).not.toBeNull());
  expect(tableOrder(el)).toBeNull();
});

const collect = () => page.getByRole("button", { name: "Collected · 4", exact: true });
const undo = () => page.getByRole("button", { name: "Undo · 4", exact: true });

const reminder = { groupId: "mains", dueAt: "2026-11-01T12:00:00Z", courseName: "Mains" };
const mains: OrderGroup = {
  id: "mains",
  position: 2,
  displayNumber: 2,
  numberPartyId: "v1",
  state: "held",
  firedAt: null,
  remindAt: reminder.dueAt,
  lineIds: ["line-1"],
  courseIds: ["main"],
  summary: "Vino ×1",
};

it.each([true, false])(
  "Fire sends only the due course if it is still held (%s)",
  async (heldMains) => {
    let fired = false;
    const getTablesState = vi.fn(async () => [seated({}, { reminder: fired ? null : reminder })]);
    const listGroups = vi.fn(async () => ({
      revision: 3,
      groups: [{ ...mains, id: "desserts" }, ...(heldMains ? [mains] : [])],
      printProblems: [],
    }));
    const fireGroup = vi.fn<TillApi["fireGroup"]>(async () => {
      fired = true;
      return { revision: 4 };
    });
    const el = await phone({ getTablesState, listGroups, fireGroup });
    const fire = page.getByRole("button", { name: "Fire · 4", exact: true });
    await expect.element(fire).toBeVisible();
    (fire.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    if (heldMains) {
      await vi.waitFor(() =>
        expect(fireGroup).toHaveBeenCalledExactlyOnceWith(
          "v1",
          "mains",
          expect.objectContaining({ expectedPartyRevision: 3 }),
          { signal: expect.any(AbortSignal) },
        ),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull(),
      );
      await expect.element(fire).not.toBeInTheDocument();
      await expect
        .element(page.getByRole("heading", { name: "Comedor", exact: true }))
        .toBeVisible();
    } else {
      await vi.waitFor(() => expect(listGroups).toHaveBeenCalled());
      await flush(el);
      expect(fireGroup).not.toHaveBeenCalled();
      expect(tableOrder(el)?.loading).toBe(false);
    }
  },
);

it.each(["owing", "missing", "merged"])(
  "Pay opens Bill 2 only while it owes (%s)",
  async (state) => {
    const el = await phone(
      {
        getTablesState: vi.fn(async () => [
          seated(
            {
              signals: [{ kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }],
            },
            { openingBillId: "wo-check", billCount: 2 },
          ),
        ]),
        getPartyBills: vi.fn(async () => {
          if (state === "owing")
            return [{ ...tabBill, status: "settled", outstanding: "0.00" }, checkBill];
          if (state === "merged")
            return [tabBill, { ...checkBill, status: "abandoned", billNumber: null }];
          return [tabBill];
        }),
        getBillBalance: vi.fn(async (workingOrderId: string) =>
          balanceOf({ workingOrderId, total: "30.00", outstanding: "30.00" }),
        ),
      },
      ["take-orders", "take-cash"],
    );
    await page.getByRole("button", { name: "Pay · 4", exact: true }).click();
    const pay = () => el.shadowRoot!.querySelector("till-bill-pay-dialog");
    if (state === "owing") {
      await vi.waitFor(() => expect(pay()?.balance?.workingOrderId).toBe("wo-check"));
      expect(tableOrder(el)?.orderId).toBe("wo-check");
    } else {
      await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-4"));
      await flush(el);
      expect(pay()).toBeNull();
    }
  },
);

it("shows the Fire and Pay jobs without offering unavailable actions", async () => {
  const requested = { kind: "bill_requested", requestedAt: reminder.dueAt } as const;
  await phone(
    {
      getTablesState: vi.fn(async () => [
        seated({}, { reminder }),
        { ...table7, signals: [requested] },
      ]),
    },
    ["hand-over-orders", "take-cash"],
    [],
  );
  await expect.element(page.getByRole("button", { name: /fire the mains/i })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /wants to pay/i })).toBeVisible();
  expect(page.getByRole("button", { name: "Fire · 4", exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: "Pay · 7", exact: true }).query()).toBeNull();
});

it("shows the chosen collection station across the device’s zones until staff leave it", async () => {
  const terrace = { ...zone, id: "terrace", name: "Terrace", displayOrder: 1 };
  const bar = ready.byStation[0]!;
  const kitchenItems = [{ lineId: "bravas", quantity: "1.000" }];
  const tableItems = [...items, ...kitchenItems];
  const barRow = {
    ...bar,
    oldestReadyAt: new Date(Date.now() - 9 * 60_000).toISOString(),
    collection: {
      dishes: [
        { ...bar.collection!.dishes[0]!, unitName: { en: "l" } },
        { name: "Soda", quantity: "2.000" },
      ],
      items: tableItems,
      stationItems: items,
    },
  };
  const kitchen: TableSignal = {
    kind: "ready",
    byStation: [
      {
        ...bar,
        stationId: "kitchen",
        stationName: "Kitchen",
        collection: {
          dishes: [{ name: "Bravas", quantity: "1.000" }],
          items: tableItems,
          stationItems: kitchenItems,
        },
      },
    ],
  };
  const diningRoom = seated({
    signals: [{ kind: "ready", byStation: [barRow, ...kitchen.byStation] }],
  });
  const otherZone = {
    ...table7,
    zoneId: terrace.id,
    signals: [{ kind: "ready" as const, byStation: [barRow] }],
  };
  let tables = [
    diningRoom,
    otherZone,
    seated(
      { id: "t8", label: "8", signals: [kitchen] },
      {
        id: "v8",
        tableIds: ["t8"],
      },
    ),
  ];
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: 4 }));
  const el = await phone({
    getDeviceZones: vi.fn(async () => deviceZonesFixture([], [zone.id, terrace.id])),
    listZones: vi.fn(async () => [zone, terrace]),
    getTablesState: vi.fn(async () => tables),
    markServed,
  });

  await openAllZones(shell(el));
  await page.getByRole("button", { name: /Bar.*Collect.*min ago/ }).click();
  const heading = page.getByRole("heading", { name: "Bar", exact: true });
  const table4 = page.getByRole("button", { name: "Collected · 4", exact: true });
  const table7Row = page.getByRole("button", { name: /7.*Terrace.*Lager/ });
  await expect.element(heading).toBeVisible();
  await expect.element(page.getByText("To collect · 2 tables", { exact: true })).toBeVisible();
  await expect.element(table4).toBeVisible();
  await expect.element(table7Row).toBeVisible();
  const dishes = table7Row.element().querySelector(".floor-job-detail")!;
  expect(dishes.textContent).toBe("Lager\u00a01.5\u00a0l · Soda\u00a0×\u00a02");
  expect(dishes.querySelector("strong")).toBeNull();
  expect(page.getByRole("button", { name: "Collected · 8", exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: "Map", exact: true }).query()).toBeNull();

  floor(el)!.offlineAt = Date.now();
  await expect.element(table4).toBeDisabled();
  floor(el)!.offlineAt = undefined;
  await expect.element(table4).toBeEnabled();
  (table4.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  await vi.waitFor(() => expect(markServed.mock.calls[0]?.[1]).toEqual(items));

  tables = tables.map((table) => ({ ...table, signals: [] }));
  emit(floor(el)!, "floor-refresh", { poll: true });
  await expect.element(page.getByText("Nothing to collect", { exact: true })).toBeVisible();
  await expect.element(page.getByText("To collect", { exact: true })).toBeVisible();
  await expect.element(heading).toBeVisible();
  emit(shell(el), "screen-select", { screen: "floor", allZones: true });
  await vi.waitFor(() =>
    expect(floor(el)!.shadowRoot!.querySelector("[data-floor-overview-zone]")).not.toBeNull(),
  );
  await userEvent.click(
    floor(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-floor-overview-zone="${zone.id}"]`)!,
  );
  await expect.element(page.getByRole("heading", { name: "Comedor", exact: true })).toBeVisible();
  await expect.element(heading).not.toBeInTheDocument();
});

it("lists a dish to collect in Waitron's kilograms in grams", async () => {
  const bar = ready.byStation[0]!;
  const ham = {
    name: "Ham",
    quantity: "0.200",
    unitName: { en: "kg" },
    hardwareUnit: "kg" as const,
  };
  const station = { ...bar, collection: { dishes: [ham], items, stationItems: items } };
  const el = await phone({
    getDeviceZones: vi.fn(async () => deviceZonesFixture([], [zone.id])),
    listZones: vi.fn(async () => [zone]),
    getTablesState: vi.fn(async () => [
      seated({ signals: [{ kind: "ready", byStation: [station] }] }),
    ]),
  });
  await openAllZones(shell(el));
  await page.getByRole("button", { name: /Bar.*Collect/ }).click();
  await expect.element(page.getByText("Ham 200 g")).toBeVisible();
});

it("keeps the station collection Undo bar one row gap above the remaining dishes", async () => {
  const el = await phone({
    getTablesState: vi.fn(async () => [
      seated({ signals: [ready] }),
      { ...table7, signals: [ready] },
    ]),
  });
  await openAllZones(shell(el));
  await page.getByRole("button", { name: "Bar Collect", exact: true }).click();
  await collect().click();
  await expect.element(undo()).toBeVisible();
  const list = floor(el)!.shadowRoot!.querySelector(".station-collection")!;
  const bar = list.querySelector("wt-toast")!.getBoundingClientRect();
  const row = list.querySelector("[data-job=ready]")!.getBoundingClientRect();
  expect(row.top - bar.bottom).toBeCloseTo(8);
});

it("offers the shared Undo bar on Tables, naming its table and waiting while the box is offline", async () => {
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: 5 }));
  const el = await phone({ unmarkServed });
  await collect().first().click();
  await expect.element(undo()).toBeEnabled();
  const button = undo().element() as HTMLButtonElement;
  expect(button).toBe(floor(el)!.shadowRoot!.querySelector("[data-undo-bar] > [data-undo]"));
  expect(button.textContent!.trim()).toBe("Undo");

  floor(el)!.offlineAt = Date.now();
  await expect.element(undo()).toBeDisabled();
  button.click();
  expect(unmarkServed).not.toHaveBeenCalled();

  floor(el)!.offlineAt = undefined;
  await expect.element(undo()).toBeEnabled();
  await undo().click();
  expect(unmarkServed).toHaveBeenCalledOnce();
});

it("shows an overdue station’s badge without an outline", async () => {
  const overdue = {
    ...ready.byStation[0]!,
    oldestReadyAt: new Date(Date.now() - 9 * 60_000).toISOString(),
  };
  const el = await phone({
    getTablesState: vi.fn(async () => [
      seated({ signals: [{ kind: "ready", byStation: [overdue] }] }),
    ]),
  });
  await openAllZones(shell(el));
  const choice = page.getByRole("button", { name: /Bar.*Collect.*min ago/ });
  await expect.element(choice).toBeVisible();
  const badge = floor(el)!.shadowRoot!.querySelector(
    '[data-floor-kitchen-row][data-mark="ready"]',
  )!;
  const paint = getComputedStyle(badge.shadowRoot!.querySelector('[part="hint"]')!);
  expect(paint.outlineStyle).toBe("none");
  expect(paint.borderTopStyle).toBe("none");
});

it("fits three station rows above the footer on a sideways 844 × 390 demo till", async () => {
  await pageAt(844, 390);
  const { el, host } = await mountApp({
    getTill: vi.fn(async () => ({ ...till, formFactor: "pos", onboardingIntent: "demo" })),
    getTablesState: vi.fn(async () => [
      seated({ signals: [ready] }),
      { ...table7, signals: [ready] },
      seated({ id: "t9", label: "9", signals: [ready] }, { id: "v9", tableIds: ["t9"] }),
    ]),
  });
  asPage(host, el);
  await toFloor(el);
  await openAllZones(shell(el));
  await page.getByRole("button", { name: "Bar Collect", exact: true }).click();
  await expect.element(page.getByText("To collect · 3 tables", { exact: true })).toBeVisible();
  const rows = floor(el)!.shadowRoot!.querySelectorAll(".station-collection [data-job=ready]");
  const footer = shell(el).shadowRoot!.querySelector("[data-floor-bar]")!;
  expect(rows).toHaveLength(3);
  expect(rows[2]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    footer.getBoundingClientRect().top - 12,
  );
});

it("collects the table across stations and restores both rows with one Undo", async () => {
  let revision = 3;
  const kitchenItems = [{ lineId: "bravas", quantity: "1.000" }];
  const tableItems = [...items, ...kitchenItems];
  const bar = ready.byStation[0]!;
  const rows: TableSignal = {
    kind: "ready",
    byStation: [
      { ...bar, collection: { ...bar.collection!, items: tableItems } },
      {
        ...bar,
        stationId: "kitchen",
        stationName: "Kitchen",
        collection: {
          dishes: [{ name: "Bravas", quantity: "1.000" }],
          items: tableItems,
          stationItems: kitchenItems,
        },
      },
    ],
  };
  const otherJobs = Array.from({ length: 16 }, (_, index) => {
    const id = `t-${index}`;
    return seated(
      { id, label: String(index + 10), timingBand: "forgotten" },
      { id, tableIds: [id] },
    );
  });
  const getTablesState = vi.fn(async () => [
    seated({ signals: revision === 4 ? [] : [rows] }, { revision }),
    ...otherJobs,
  ]);
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: ++revision }));
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: ++revision }));
  const el = await phone({ getTablesState, markServed, unmarkServed });

  await expect.element(collect().nth(0)).toBeVisible();
  await collect().nth(1).click();
  expect(markServed.mock.calls).toEqual([
    ["v1", tableItems, { expectedPartyRevision: 3, submissionId: expect.any(String) }],
  ]);
  await expect
    .element(page.getByText("Lager\u00a0×\u00a01.5", { exact: true }))
    .not.toBeInTheDocument();
  await expect.element(page.getByText("Bravas", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText("Collected for 4", { exact: true })).toBeVisible();
  expect(floor(el)!.shadowRoot!.querySelector('wt-toast[variant="bar"]')).toBeVisible();
  const scroller = shell(el).shadowRoot!.querySelector("main")!;
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(undo().element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    scroller.getBoundingClientRect().top,
  );
  await undo().click();
  expect(unmarkServed.mock.calls).toEqual([
    ["v1", tableItems, { expectedPartyRevision: 4, submissionId: expect.any(String) }],
  ]);
  expect(unmarkServed.mock.calls[0]![2].submissionId).not.toBe(
    markServed.mock.calls[0]![2].submissionId,
  );
  await expect.element(collect().nth(0)).toBeVisible();
  await expect.element(collect().nth(1)).toBeVisible();
  await expect.element(undo()).not.toBeInTheDocument();
});

it("offers Undo while the completed collection’s Floor read is still waiting", async () => {
  const read = held();
  let waiting = false;
  const getTablesState = vi.fn(async () =>
    waiting ? read.call() : [seated({ signals: [ready] })],
  );
  const markServed = vi.fn(async () => {
    waiting = true;
    return { revision: 4 };
  });
  const unmarkServed = vi.fn(async () => {
    waiting = false;
    return { revision: 5 };
  });
  await phone({ getTablesState, markServed, unmarkServed });

  try {
    await collect().click();
    await vi.waitFor(() => expect(read.call).toHaveBeenCalledOnce());
    expect(undo().element()).not.toBeDisabled();
    await undo().click();
    expect(unmarkServed).toHaveBeenCalledOnce();
  } finally {
    read.answer.settle([seated({}, { revision: 4 })]);
  }
});

it("applies a completed Floor collection to the order opened while it was sending", async () => {
  const serve = held();
  const el = await phone({ markServed: serve.call });
  await collect().click();
  await page.getByRole("button", { name: /4.*Lager/ }).click();
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(3));
  expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
  const orderReads = vi.mocked(api.getTabLines).mock.calls.length;
  serve.answer.settle({ revision: 4 });
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(4));
  await vi.waitFor(() =>
    expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(orderReads),
  );
});

it.each(["Floor", "station"])(
  "shows a collection refusal in the %s alert and refreshes",
  async (view) => {
    const markServed = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
    const getTablesState = vi.fn().mockResolvedValue([seated({ signals: [ready] })]);
    const el = await phone({ markServed, getTablesState });
    if (view === "station") {
      await openAllZones(shell(el));
      await page.getByRole("button", { name: "Bar Collect", exact: true }).click();
    }
    const before = getTablesState.mock.calls.length;

    await collect().click();
    const sentence = codeMessage("party.out_of_date");
    const words = page.getByText(sentence, { exact: true });
    await expect.element(words).toBeVisible();
    const alert = page.getByRole("alert").filter({ has: words });
    await expect.element(alert).toBeVisible();
    expect(alert.element().textContent!.trim()).toBe(sentence);
    expect(getTablesState.mock.calls.length).toBeGreaterThan(before);
    expect(undo().query()).toBeNull();
  },
);

it("leaves collection rows openable on a profile that cannot hand over orders", async () => {
  await phone({}, ["take-orders"]);
  await expect.element(page.getByRole("button", { name: /4.*Lager × 1\.5/ })).toBeVisible();
  expect(collect().query()).toBeNull();
});

const mappedToday = {
  placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
  seats: 4,
  fixed: false,
  takenOff: false,
  joinId: null,
  joinSeats: null,
  zoneRevision: 0,
} as const;

async function mappedTable(el: Awaited<ReturnType<typeof phone>>) {
  return vi.waitFor(() => {
    const button = floor(el)
      ?.shadowRoot?.querySelector("wt-floor-map")
      ?.shadowRoot?.querySelector<HTMLElement>('[data-table-id="t4"]');
    expect(button).toBeVisible();
    return button!;
  });
}

const joinedToday = { ...mappedToday, joinId: "joined", joinSeats: 8 };
it.each(["t4", "t9"])("opens the due booking picker for %s from the map", async (id) => {
  const due = { time: "13:45", due: true } as const;
  const source = seated({
    nextReservation: id === "t4" ? due : null,
    today: id === "t4" ? mappedToday : joinedToday,
  });
  const getMoveBooking = vi.fn(async () => ({
    booking: { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 },
    authorizers: [],
  }));
  const el = await phone({
    listZones: vi.fn(async () => [{ ...zone, hasPlan: true }]),
    getTablesState: vi.fn(async () => [
      source,
      id === "t4" ? table9 : { ...table9, today: joinedToday, nextReservation: due },
    ]),
    getMoveBooking,
  });
  (await mappedTable(el)).dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
  );
  await expect
    .element(page.getByRole("button", { name: "Open the order", exact: true }))
    .toBeVisible();
  await page
    .getByRole("button", { name: "Move the booking", exact: true })
    .click({ timeout: 1500 });
  await expect.element(page.getByRole("dialog", { name: "Choose a table" })).toBeVisible();
  await expect.element(page.getByText("Garcia · 4 guests")).toBeVisible();
  expect(getMoveBooking).toHaveBeenCalledWith(id, "13:45", undefined);
  expect(tableOrder(el)).toBeNull();
});

it("moves a due booking from Jobs without opening the order", async () => {
  const source = seated({ nextReservation: { time: "13:45", due: true } });
  const booking = { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 };
  const destinationBookings = [{ tableId: "t9", time: "18:30", name: "Miller", partySize: 2 }];
  const refusal = { code: "tab.already_open" };
  const checked: FloorBookingMoveRead = { booking, authorizers: [] };
  const check = deferred<typeof checked>();
  const getMoveBooking = vi
    .fn(async () => checked)
    .mockResolvedValueOnce({ ...checked, destinationBookings })
    .mockReturnValueOnce(check.promise);
  let tables: TableState[] = [
    source,
    { ...table9, nextReservation: { time: "18:30" } },
    { ...table9, id: "t8", label: "8", shortName: "8" },
    ...Array.from({ length: 12 }, (_, i) => ({ ...table9, id: `free-${i}`, label: `Free ${i}` })),
  ];
  const moveBooking = vi
    .fn()
    .mockRejectedValueOnce(refusal)
    .mockImplementation(async () => {
      tables = [
        { ...source, nextReservation: null },
        { ...table9, nextReservation: { time: "13:45" } },
      ];
    });
  const el = await phone({
    getTablesState: vi.fn(async () => tables),
    getMoveBooking,
    moveBooking,
  });
  const row = page.getByRole("button", { name: /^4\s+Booking due at 13:45$/ });
  await expect.element(row, { timeout: 2000 }).toBeVisible();
  expect(getMoveBooking).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose a table" });
  await expect.element(picker, { timeout: 2000 }).toBeVisible();
  await expect.element(page.getByText("Garcia · 4 guests"), { timeout: 2000 }).toBeVisible();
  const target = page.getByRole("button", {
    name: "9 Booked for 18:30 · Miller · 2 guests",
    exact: true,
  });
  await expect.element(target, { timeout: 2000 }).toBeVisible();
  expect(target.element().querySelector('[part="hint"]')?.textContent).toContain("2\u00a0guests");
  expect(
    target.element().getBoundingClientRect().top -
      page.getByText("Garcia · 4 guests").element().getBoundingClientRect().bottom,
    "a gap between the heading's line and the first table",
  ).toBeCloseTo(8, 0);
  await expect.element(page.getByRole("button", { name: "8 Free", exact: true })).toBeVisible();
  const choice = target.element();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    (choice as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(4_999);
    const sheet = floor(el)!.shadowRoot!.querySelector("[data-booking-move]")!;
    expect(target.query()).toBe(choice);
    expect(sheet.shadowRoot!.querySelector("[aria-busy=true]")).not.toBeNull();
    expect(sheet.textContent).not.toContain("Still waiting for the box…");
    await vi.advanceTimersByTimeAsync(1);
    expect.soft(sheet.textContent).toContain("Still waiting for the box…");
    const waiting = sheet.querySelector('[data-stage="waiting"]');
    const rows = sheet.shadowRoot!.querySelector("[part=rows]")!;
    expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
    expect
      .soft(waiting?.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(rows.getBoundingClientRect().bottom + 1);
    expect(target.query()).toBe(choice);
  } finally {
    vi.useRealTimers();
    check.resolve(checked);
  }
  const confirm = page.getByRole("dialog", { name: "Move to another table" });
  await expect.element(confirm, { timeout: 2000 }).toBeVisible();
  await expect.element(page.getByText("Garcia · 4 guests · From 4 to 9")).toBeVisible();
  expect(confirm.getByText(/Miller/).query()).toBeNull();
  await page.getByRole("button", { name: "Move the booking", exact: true }).click();
  await expect
    .element(page.getByText(codeMessage("tab.already_open")), { timeout: 2000 })
    .toBeVisible();
  await page.getByRole("button", { name: "Choose a table" }).click();
  await target.click();
  await page.getByRole("button", { name: "Move the booking", exact: true }).click();
  await expect.element(row, { timeout: 2000 }).not.toBeInTheDocument();
  expect(moveBooking).toHaveBeenLastCalledWith("t4", "booking-4", "13:45", "t9", undefined);
  expect(tableOrder(el)).toBeNull();
});

it("keeps a booked table name readable and leaves other choices available on refusal", async () => {
  const booked = {
    tableId: "t9",
    time: "13:45",
    name: "Miller Van Den Berg de la Vega",
    partySize: 1,
  };
  const getMoveBooking = vi
    .fn()
    .mockResolvedValueOnce({
      booking: { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 },
      authorizers: [],
      destinationBookings: [booked],
    })
    .mockRejectedValueOnce({ code: "table.booked" });
  const moveBooking = vi.fn();
  await phone({
    getTablesState: vi.fn(async () => [
      seated({ nextReservation: { time: "13:45", due: true } }),
      { ...table9, label: "T1", shortName: "T1", nextReservation: { time: "13:45", due: true } },
      { ...table9, id: "t8", label: "T2", shortName: "T2" },
    ]),
    getMoveBooking,
    moveBooking,
  });
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  const choice = page.getByRole("button", {
    name: "T1 Booked for 13:45 · Miller Van Den Berg de la Vega · 1 guest",
    exact: true,
  });
  await expect.element(choice).toBeVisible();
  expect(choice.element().querySelector('[part="hint"]')?.textContent).toContain("1\u00a0guest");
  const label = choice.element().querySelector('[part="label"]')!;
  const text = document.createRange();
  text.selectNodeContents(label);
  expect(new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size).toBe(1);
  await choice.click();
  await expect.element(page.getByText(codeMessage("table.booked"), { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "T2 Free", exact: true })).toBeVisible();
  expect(page.getByRole("dialog", { name: "Move to another table" }).query()).toBeNull();
  expect(moveBooking).not.toHaveBeenCalled();
});

it("shows the moving booking's own free table without its reservation marker", async () => {
  await phone({
    getTablesState: vi.fn(async () => [
      seated({ nextReservation: { time: "13:45", due: true } }),
      { ...table9, nextReservation: { time: "13:45" } },
    ]),
    getMoveBooking: vi.fn(async () => ({
      booking: { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 },
      authorizers: [],
      destinationBookings: [],
      movingTableIds: [table9.id],
    })),
  });
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "9 Free", exact: true })).toBeVisible();
});

it("marks a booked table that becomes free while choosing a destination", async () => {
  const source = seated({ nextReservation: { time: "13:45", due: true } });
  const target = { ...table9, label: "T1", shortName: "T1", nextReservation: { time: "14:00" } };
  const spare = { ...table9, id: "t8", label: "T2", shortName: "T2" };
  const heldTarget = seated(
    {
      id: target.id,
      label: target.label,
      shortName: target.shortName,
      nextReservation: target.nextReservation,
    },
    { id: "party-9", tableIds: [target.id] },
  );
  let tables = [source, heldTarget, spare];
  const getMoveBooking = vi.fn(async () => ({
    booking: { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 },
    authorizers: [],
    destinationBookings: [],
  }));
  const el = await phone({
    getTablesState: vi.fn(async () => tables),
    getMoveBooking,
  });
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "T2 Free", exact: true })).toBeVisible();
  expect(page.getByRole("button", { name: /^T1 (?!Reserved)/ }).query()).toBeNull();
  tables = [source, target, spare];
  emit(floor(el)!, "floor-refresh", { poll: true });
  await expect
    .element(page.getByRole("button", { name: "T1 Booked for 14:00", exact: true }))
    .toBeVisible();
  expect(getMoveBooking).toHaveBeenCalledTimes(1);
});

it.each(["Escape", "a tap outside", "a swipe down from the grip"])(
  "lets %s close a booking destination check before its reply",
  async (dismissal) => {
    const booking = { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 };
    const details = { booking, authorizers: [] };
    const check = deferred<typeof details>();
    const el = await phone({
      getTablesState: vi.fn(async () => [
        seated({ nextReservation: { time: booking.time, due: true } }),
        table9,
      ]),
      getMoveBooking: vi.fn((_id: string, _time: string, target?: string) =>
        target === undefined ? Promise.resolve(details) : check.promise,
      ),
    });
    await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
    await page.getByRole("button", { name: "9 Free", exact: true }).click();
    const screen = floor(el)!;
    const sheet = () => screen.shadowRoot!.querySelector("[data-booking-move]");
    expect(sheet()!.shadowRoot!.querySelector("[aria-busy=true]")).not.toBeNull();
    try {
      if (dismissal === "Escape") {
        await userEvent.keyboard("{Escape}");
      } else if (dismissal === "a tap outside") {
        await userEvent.click(screen, { force: true, position: { x: 4, y: 4 } });
      } else {
        await commands.touchGesture({
          at: "wt-step-sheet[data-booking-move] [part=handle]",
          moveBy: { x: 0, y: 85 },
        });
      }
      await vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 1_000 });
    } finally {
      check.resolve(details);
    }
    await check.promise;
    await flush(el);
    expect(sheet()).toBeNull();
  },
);

it.each([true, false])("stages the Move booking read (free table: %s)", async (hasFreeTable) => {
  const source = seated({ nextReservation: { time: "13:45", due: true } });
  const read = held();
  const el = await phone({
    getTablesState: vi.fn(async () => (hasFreeTable ? [source, table9] : [source])),
    getMoveBooking: read.call,
  });
  const move = page.getByRole("button", { name: "Move the booking · 4", exact: true });
  await expect.element(move).toBeVisible();
  const screen = floor(el)!;
  const sheet = () => screen.shadowRoot!.querySelector("[data-booking-move]")!;

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    (move.element() as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(299);
    expect(sheet().textContent?.trim()).toBe("");
    expect(sheet().querySelector("wt-placeholder")).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(sheet().querySelector("wt-placeholder")).not.toBeNull();
    expect(sheet().textContent?.trim()).toBe("");
    await vi.advanceTimersByTimeAsync(4_700);
    expect(sheet().textContent?.trim()).toBe("Still waiting for the box…");
  } finally {
    vi.useRealTimers();
    read.answer.settle({
      booking: { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 },
      authorizers: [],
      destinationBookings: [],
    });
  }
  if (hasFreeTable)
    await expect.element(page.getByRole("button", { name: "9 Free" })).toBeVisible();
  else
    await expect
      .element(page.getByRole("status").filter({ hasText: "There are no free tables." }))
      .toBeVisible();
  expect(sheet().querySelector("wt-placeholder")).toBeNull();
  expect(sheet().textContent).not.toContain("Still waiting for the box…");
});

it("names the move when a due booking has already gone", async () => {
  await phone({
    getTablesState: vi.fn(async () => [seated({ nextReservation: { time: "13:45", due: true } })]),
    getMoveBooking: vi.fn(async () => null),
  });
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "Move the booking" })).toBeVisible();
  await expect.element(page.getByText(codeMessage("booking.invalid_transition"))).toBeVisible();
  expect(
    page.getByText(codeMessage("booking.invalid_transition")).element().closest(".form-message"),
  ).not.toBeNull();
});

it("asks a manager's PIN when moving a booking is not permitted, keeps a wrong PIN in the prompt and moves with the approval", async () => {
  const booking = { id: "booking-4", time: "13:45", name: "Garcia", partySize: 4 };
  const authorizers = [{ personId: "m1", displayName: "Ana" }];
  const moveBooking = vi
    .fn()
    .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
    .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
    .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
    .mockResolvedValue(undefined);
  const el = await phone({
    getTablesState: vi.fn(async () => [
      seated({ nextReservation: { time: "13:45", due: true } }),
      table9,
    ]),
    getMoveBooking: vi.fn(async () => ({ booking, authorizers, destinationBookings: [] })),
    moveBooking,
  });
  const approval = () =>
    floor(el)!.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog",
    );
  await page.getByRole("button", { name: "Move the booking · 4", exact: true }).click();
  await page.getByRole("button", { name: "9 Free", exact: true }).click();
  await page.getByRole("button", { name: "Move the booking", exact: true }).click();
  await vi.waitFor(() => expect(approval()?.authorizers).toEqual(authorizers));

  emit(approval()!, "override-cancel");
  await flush(el);
  expect(approval()).toBeNull();
  await expect.element(page.getByRole("dialog", { name: "Move to another table" })).toBeVisible();

  await page.getByRole("button", { name: "Move the booking", exact: true }).click();
  await vi.waitFor(() => expect(approval()).not.toBeNull());
  emit(approval()!, "override-confirm", { personId: "m1", pin: "0000" });
  await vi.waitFor(() =>
    expect(approval()?.error).toEqual({ code: "pin.invalid", personId: "m1" }),
  );
  expect(approval()!.reason).toBe("Move the booking");

  emit(approval()!, "override-confirm", { personId: "m1", pin: "1234" });
  await vi.waitFor(() => expect(approval()).toBeNull());
  expect(floor(el)!.shadowRoot!.querySelector("[data-booking-move]")).toBeNull();
  expect(moveBooking.mock.calls).toEqual([
    ["t4", "booking-4", "13:45", "t9", undefined],
    ["t4", "booking-4", "13:45", "t9", undefined],
    ["t4", "booking-4", "13:45", "t9", { personId: "m1", pin: "0000" }],
    ["t4", "booking-4", "13:45", "t9", { personId: "m1", pin: "1234" }],
  ]);
});

it("answers a free table call and clears seating and allergy jobs separately", async () => {
  const dueAt = "2026-12-23T12:00:00.000Z";
  let signals: TableSignal[] = [
    { kind: "sat_down", dueAt },
    { kind: "allergy", dueAt },
  ];
  let calling = true;
  const send = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { kind } = JSON.parse(String(init?.body)) as { kind: string };
    if (kind === "calling") calling = false;
    else signals = signals.filter((s) => s.kind !== kind);
    return new Response(null, { status: 204 });
  });
  const client = new TillApi("", send);
  const el = await phone({
    getTablesState: async () => [
      seated({ signals: [...signals] }),
      { ...table9, signals: calling ? [{ kind: "calling", dueAt }] : [] },
    ],
    answerGuestJob: (...args: Parameters<TillApi["answerGuestJob"]>) =>
      client.answerGuestJob(...args),
  });
  await expect.element(page.getByRole("button", { name: /^OK · Allergy/ })).toBeVisible();
  const row = floor(el)!.shadowRoot!.querySelector('[data-job="allergy"]')!;
  row.querySelector<HTMLElement>(".floor-job-name")!.style.lineHeight = "2";
  const gaps = Array.from(row.querySelectorAll(".floor-job-words"), (words) => {
    const button =
      words.closest(".floor-job-guest")?.querySelector("wt-button") ??
      row.querySelector("wt-button")!;
    return button.getBoundingClientRect().top - words.getBoundingClientRect().bottom;
  });
  expect(gaps).toEqual([8, 8]);
  let sent = 0;
  for (const [name, id, body] of [
    [/^On my way · .*9$/, "t9", { kind: "calling", dueAt }],
    [/^OK · Sat down .*4$/, "t4", { kind: "sat_down", dueAt, partyId: "v1" }],
    [/^OK · Allergy alert .*4$/, "t4", { kind: "allergy", dueAt, partyId: "v1" }],
  ] as const) {
    const button = page.getByRole("button", { name });
    await expect.element(button, { timeout: 2000 }).toBeVisible();
    await button.click();
    sent++;
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(sent));
    expect(send).toHaveBeenLastCalledWith(
      `/api/tables/${id}/guest-job/answer`,
      expect.objectContaining({ method: "POST", body: expect.any(String) }),
    );
    expect(JSON.parse(String(send.mock.calls.at(-1)![1]?.body))).toEqual(body);
  }
  await expect
    .element(page.getByRole("button", { name: /^(On my way|OK) ·/ }))
    .not.toBeInTheDocument();
});

describe("phone orders", () => {
  usePressClock();
  const phoneOrder = () => ({
    tableId: "t4",
    submissionId: "phone-4",
    room: "Garden",
    table: "Table 4",
    alert: false,
    reasons: ["first"],
    previous: { dishes: 0, cents: 0 },
    lines: [],
    arrivedAt: new Date(Date.now() - 125000).toISOString(),
    cents: 1200,
    dishes: 1,
  });

  async function waitingTable(id = "t4") {
    const el = await phone({
      listZones: async () => [{ ...zone, hasPlan: true }],
      getTablesState: async () => [
        {
          ...table9,
          id: "t4",
          label: "4",
          shortName: "4",
          today: id === "t4" ? mappedToday : joinedToday,
        },
        ...(id === "t9" ? [{ ...table9, today: joinedToday }] : []),
      ],
      getGuestOrders: async () => [
        {
          ...phoneOrder(),
          tableId: id,
          table: "Table " + id.slice(1),
          arrivedAt: new Date().toISOString(),
        },
      ],
    });
    await vi.waitFor(() =>
      expect(mapLook(floor(el)!.tables, Date.now()).kinds).toContain("phone-order"),
    );
    return mappedTable(el);
  }

  it("keeps seating on tap while a first phone order waits", async () => {
    await userEvent.click(await waitingTable());
    await expect.element(page.getByRole("dialog", { name: "Seat at 4" })).toBeVisible();
  });

  it.each(["t4", "t9"])("offers Review first for %s before the alert", async (id) => {
    (await waitingTable(id)).dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
    );
    const review = page.getByRole("button", { name: "Review", exact: true });
    await expect.element(review, { timeout: 1500 }).toBeVisible();
    expect(
      review.element().parentElement!.querySelector(".table-menu-primary, [data-row-choice]"),
    ).toBe(review.element());
    const primary = review.element().parentElement!.querySelector(".table-menu-primary")!;
    expect(
      primary.getBoundingClientRect().top - review.element().getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    await review.click();
    await expect.element(page.getByRole("button", { name: "Decline" })).toBeVisible();
  });

  it("marks the room and map while a free table waits for its first order", async () => {
    const el = await phone({
      getTablesState: async () => [table9],
      getGuestOrders: async () => [{ ...phoneOrder(), tableId: table9.id }],
    });
    await expect.element(page.getByRole("button", { name: /^Review ·/ })).toBeVisible();
    const screen = floor(el)!;
    expect(mapLook(screen.tables, Date.now())).toMatchObject({
      fill: "warning",
      kinds: ["phone-order"],
      job: { text: "Order waiting" },
    });
    await openAllZones(shell(el));
    await expect.element(page.getByText("Order waiting", { exact: true })).toBeVisible();
  });

  it("allows orders from a neighbouring table at the same party", async () => {
    const party = { tableIds: ["t4", "t7"] };
    const answerGuestJob = vi.fn(async () => {});
    const el = await phone({
      getTablesState: async () => [seated({}, party), seated({ id: "t7", label: "7" }, party)],
      getGuestOrders: async () => [
        { tableId: "t4", submissionId: "phone-4", reason: "declined", zoneId: table7.zoneId },
      ],
      answerGuestJob,
    });
    const root = floor(el)!.shadowRoot!;
    await userEvent.click(
      root.querySelector(".floor-job-tables")!.shadowRoot!.querySelector("button")!,
    );
    root
      .querySelector('[data-floor-table="t7"]')!
      .dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
      );
    await page.getByRole("button", { name: "Allow online orders" }).click({ timeout: 1500 });
    expect(answerGuestJob).toHaveBeenCalledWith("t4", { kind: "allow", submissionId: "phone-4" });
  });

  it("keeps Calling and Review in one table row", async () => {
    const order = phoneOrder();
    const el = await phone({
      getTablesState: async () => [
        seated({ signals: [{ kind: "calling", dueAt: order.arrivedAt }] }),
      ],
      getGuestOrders: async () => [order],
    });
    const review = page.getByRole("button", { name: /^Review · .*4$/ });
    await expect.element(review).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^On my way · .*4$/ })).toBeVisible();
    const rows = floor(el)!.shadowRoot!.querySelectorAll('[data-job-table="t4"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Order waiting · 2 min");
    await review.click();
    await expect.element(page.getByRole("dialog", { name: "Table 4" })).toBeVisible();
  });

  it.each([
    [seated({ signals: [] }), "1 table seated, nothing needed"],
    [{ ...table9, id: "t4", label: "4", shortName: "4" }, "1 table free"],
  ] as const)(
    "reviews a quiet phone order and restores the count after declining (%#)",
    async (row, heading) => {
      const answerGuestJob = vi.fn(async () => {});
      const order = phoneOrder();
      const el = await phone({
        getTablesState: async () => [row],
        getGuestOrders: async () => [order],
        answerGuestJob,
      });
      const review = page.getByRole("button", { name: /^Review · .*4$/ });
      await expect.element(review, { timeout: 2000 }).toBeVisible();
      expect(floor(el)!.shadowRoot!.textContent).toContain("Order waiting · 2 min");
      expect(floor(el)!.shadowRoot!.querySelector(".floor-job-tables")).toBeNull();
      await review.click();
      await expect.element(page.getByRole("dialog", { name: "Table 4" })).toBeVisible();
      expect(el.shadowRoot!.querySelector("wt-dialog")!.description).toBe("Garden");
      pastEarlyPress();
      pastEarlyPress();
      await page.getByRole("button", { name: "Decline" }).click();
      await vi.waitFor(() =>
        expect(answerGuestJob).toHaveBeenCalledWith("t4", {
          kind: "decline",
          submissionId: "phone-4",
        }),
      );
      const root = floor(el)!.shadowRoot!;
      const allow = page.getByRole("button", { name: "Allow online orders" });
      await vi.waitFor(() =>
        expect(root.querySelector(".floor-job-tables")?.getAttribute("heading")).toBe(heading),
      );
      expect(root.querySelector('[data-job-table="t4"]')).toBeNull();
      await expect.element(allow).not.toBeInTheDocument();
      await userEvent.click(
        root.querySelector(".floor-job-tables")!.shadowRoot!.querySelector("button")!,
      );
      root
        .querySelector('[data-floor-table="t4"]')!
        .dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
        );
      await expect.element(allow).toBeVisible();
      const icon = allow.element().querySelector('wt-icon[slot="leading"]');
      if (row.party === null) expect(icon).toBeNull();
      else {
        expect(icon).toBeVisible();
        expect(icon).toHaveAttribute("name", "menu-undo");
      }
      expect(allow.element()).toHaveAttribute("data-row-choice");
      await allow.click();
      await vi.waitFor(() =>
        expect(answerGuestJob).toHaveBeenCalledWith("t4", {
          kind: "allow",
          submissionId: "phone-4",
        }),
      );
      await expect.element(allow).not.toBeInTheDocument();
      expect(
        floor(el)!.shadowRoot!.querySelector(".floor-job-tables")?.getAttribute("heading"),
      ).toBe(heading);
    },
  );
});

it("shows a quiet payment row and keeps a call alongside online payment", async () => {
  const el = await phone({
    getTablesState: async () => [
      seated({ guestPayment: "waiting", tabLineCount: 0 }, { tableIds: ["t4", "t5"] }),
      seated({ id: "t5", label: "5", guestPayment: "waiting" }, { tableIds: ["t4", "t5"] }),
      seated(
        {
          id: "t8",
          label: "8",
          guestPayment: "online",
          nextReservation: { time: "13:45", due: true },
        },
        { id: "v8", tableIds: ["t8"] },
      ),
      {
        ...table7,
        party: { ...table7.party!, tableIds: ["t7", "t9"] },
        guestPayment: "online",
        signals: [{ kind: "calling", dueAt: new Date().toISOString() }],
      },
      seated(
        { id: "t9", label: "9", guestPayment: "online" },
        { id: "v7", tableIds: ["t7", "t9"] },
      ),
    ],
  });
  const list = floor(el)!.shadowRoot!;
  await expect.element(page.getByText("Waiting for payment")).toBeVisible();
  expect(list.querySelectorAll("[data-job-table]")).toHaveLength(3);
  const waiting = list.querySelector('[data-job-table="t4"]')!;
  expect(waiting.getAttribute("data-job")).toBe("nothing-needed");
  expect(waiting.textContent).toContain("4 and 5");
  const style = getComputedStyle(waiting);
  expect(style.getPropertyValue("--job-color").trim()).toBe(
    style.getPropertyValue("--wt-color-text-muted").trim(),
  );
  expect(waiting.querySelectorAll("button")).toHaveLength(1);
  expect(list.querySelector('[data-job="calling"]')?.textContent).toContain("Being paid online");
  expect(list.querySelector('[data-job="calling"]')?.textContent).toContain("7 and 9");
  expect(list.querySelector('[data-job="reserved"]')?.textContent).toContain("Being paid online");
  expect(list.querySelector(".floor-job-tables")).toBeNull();
});

it("keeps calls and payment states together in the wide jobs list", async () => {
  await pageAt(1100, 800);
  const { el } = await mountWidget<HTMLElementTagNameMap["till-floor-screen"]>(
    "till-floor-screen",
    {
      zones: [zone],
      tablesAnswered: true,
      wideFloor: true,
      tables: [
        seated({ guestPayment: "waiting", tabLineCount: 0 }, { outstanding: "0.00" }),
        {
          ...table7,
          guestPayment: "online",
          signals: [{ kind: "calling", dueAt: new Date().toISOString() }],
        },
      ],
    },
  );
  const list = el.shadowRoot!.querySelector("[data-floor-job-list]")!;
  expect(list).not.toBeNull();
  const waiting = list.querySelector('[data-job-table="t4"]')!;
  expect(waiting.textContent).toContain("Waiting for payment");
  expect(waiting.querySelector(".lines, [data-nothing-needed]")).toBeNull();
  expect(list.querySelector('[data-job="calling"]')?.textContent).toMatch(
    /Calling[\s\S]*Being paid online/,
  );
});
