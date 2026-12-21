import { afterEach, onTestFinished, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { StationThresholds } from "@waitron/shared";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  resetPage,
  segmentedButton,
} from "../widgets/test-helpers.js";
import "./till-station-screen.js";
import type { TillStationScreen } from "./till-station-screen.js";
import type { KitchenNotice, StationQueueGroup, TillApi } from "../api/client.js";
import type { Station } from "../api/kitchen-api.js";
import { chooseApprover } from "../widgets/approval-step.test-helpers.js";

const stations: Station[] = [
  {
    id: "st-1",
    name: "Kitchen",
    isDefault: true,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "default" as const,
  },
  {
    id: "st-2",
    name: "Bar",
    isDefault: false,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "open" as const,
  },
];

// No fixture below injects `now`, so every ticket ages off the real wall clock against a `queuedAt` far
// in the past and the queue always sweeps in its `forgotten` (flashing) state.
const DEFAULT_THRESHOLDS: StationThresholds = {
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
};

const groups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-1",
    orderNumber: 5,
    label: "Table 4",
    queuedAt: "2026-08-17T10:00:00.000Z",
    status: "settled", // collectable — surfaces the card's collect button for the a11y sweep
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    items: [
      {
        allergy: null,
        id: "ti-1",
        workingOrderLineId: "wol-1",
        state: "queued",
        name: "Paella",
        quantity: "2.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "ti-2",
        workingOrderLineId: "wol-2",
        state: "preparing",
        name: "Water",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "preparing",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "ti-3",
        workingOrderLineId: "wol-3",
        state: "ready",
        name: "Coffee",
        quantity: "3.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "ready",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: "2026-08-17T10:00:00.000Z",
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
    ],
  },
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-2",
    orderNumber: 6,
    label: null,
    queuedAt: "2026-08-17T10:05:00.000Z",
    status: "placed",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    items: [
      {
        allergy: null,
        id: "ti-4",
        workingOrderLineId: "wol-4",
        state: "queued",
        name: "Wine",
        quantity: "1.000",
        // A HELD later course (fired_at null) — greyed + non-advanceable.
        course: { id: "co-2", name: "Desserts", displayOrder: 2 },
        firedAt: null,
        phase: "held",
        requestedAt: null,
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:05:00.000Z",
      },
    ],
  },
];

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getFindBill: vi.fn(async (workingOrderId: string) => ({
      workingOrderId,
      partyId: null,
      edit: null,
    })),
    previewPartyAllergy: vi.fn(async (partyId: string) => ({
      partyId,
      snapshot: {
        answer: "none",
        guests: [],
        ticks: [],
        changedAt: null,
        changedBy: null,
        revision: 12,
      },
      dishes: [],
    })),
    listStations: vi.fn().mockResolvedValue(stations),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "dev-1",
      formFactor: "pos",
      name: "Till",
      kitchenScreens: [
        {
          kind: "station",
          available: true,
          stations: stations.map(({ id, name }) => ({ id, name, available: true })),
          zones: null,
          showNonPassStations: true,
        },
      ],
    }),
    getStationQueue: vi.fn().mockResolvedValue({ items: groups, notices: [] }),
    advanceTicketItem: vi.fn().mockResolvedValue(undefined),
    reprintOrder: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi;
}

async function flush(el: TillStationScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const baseNotice: KitchenNotice = {
  id: "kn-void",
  stationId: "st-1",
  workingOrderId: "wo-1",
  orderLabel: "#5 · Table 4",
  kind: "void",
  lineName: "Burger",
  unitName: null,
  soldInEach: false,
  quantity: "1.000",
  note: null,
  wasStarted: true,
  movedTo: null,
  reroutedTo: null,
  direction: null,
  cancelledExtra: null,
  createdAt: "2026-08-17T10:10:00.000Z",
};
const notices: KitchenNotice[] = [
  baseNotice,
  { ...baseNotice, id: "kn-recalled", kind: "recalled", wasStarted: false },
  { ...baseNotice, id: "kn-changed", kind: "changed", wasStarted: false, note: "no onions" },
  { ...baseNotice, id: "kn-moved", kind: "moved", wasStarted: false, movedTo: "Terrace 2" },
  // Moved to the counter, onto an order with another number.
  {
    ...baseNotice,
    id: "kn-moved-counter",
    kind: "moved",
    wasStarted: false,
    movedTo: null,
    orderLabel: "#28 → #27",
  },
];

beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-station-screen a11y (%s theme)", (theme) => {
  it("has no violations on the board (picker + three columns of cards)", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations on the board with held food and no station Fire button", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      { api: stubApi(), ...{} },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations with a notice of each kind above the queue", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      { api: stubApi({ getStationQueue: vi.fn().mockResolvedValue({ items: groups, notices }) }) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations while an Acknowledge failure is shown", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({
          getStationQueue: vi.fn().mockResolvedValue({ items: groups, notices }),
          acknowledgeKitchenNotice: vi.fn().mockRejectedValue({ code: "server.internal" }),
        }),
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("till-station-queue")!
      .shadowRoot!.querySelector<HTMLElement>("[data-acknowledge]")!
      .click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations while the out-of-date banner shows above the list", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({
          getStationQueue: vi
            .fn()
            .mockResolvedValueOnce({ items: groups, notices })
            .mockRejectedValue({ code: "server.internal" }),
        }),
      },
      theme,
    );
    await flush(el);
    // A bump reloads the queue, and that reload fails.
    el.shadowRoot!.querySelector("till-station-queue")!.dispatchEvent(
      new CustomEvent("advance-ticket-item", {
        detail: { itemId: "ti-1", to: "preparing" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-stale]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations or firing refusal after an obsolete group event", async () => {
    const fireGroup = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({ fireGroup }),
        ...{},
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("till-station-queue")!.dispatchEvent(
      new CustomEvent("fire-kitchen-group", {
        detail: { partyId: "v-4", groupId: "g-3", expectedPartyRevision: 12 },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(fireGroup).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("[data-table-changed], [role=alert]")).toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations with no stations configured", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      { api: stubApi({ listStations: vi.fn().mockResolvedValue([]) }) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it.each([
    [
      "its chosen stations",
      { available: true, stations: [{ id: "st-1", name: "Kitchen", available: false }] },
    ],
    ["the station screen itself", { available: false, stations: [] }],
  ])("has no violations at a till whose %s a narrowing took", async (_case, screen) => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({
          getDeviceIdentity: vi.fn().mockResolvedValue({
            deviceId: "dev-1",
            formFactor: "pos",
            name: "Till 1",
            kitchenScreens: [{ kind: "station", zones: null, ...screen }],
          }),
        }),
      },
      theme,
    );
    await flush(el);
    expect(
      el.shadowRoot!.querySelector("[data-unavailable], [data-station-unavailable]"),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

function deviceStubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    getDeviceStationScreen: vi.fn().mockResolvedValue({
      stations: [
        {
          name: "Kitchen",
          available: true,
          today: {
            open: true,
            isDefault: false,
            byHand: null,
            sendsTo: null,
            why: "open" as const,
          },
          id: "st-dev",
          queue: groups,
          notices: [],
        },
      ],
    }),
    deviceAdvance: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi;
}

describe.each(["light", "dark"] as const)(
  "till-station-screen device mode a11y (%s theme)",
  (theme) => {
    it("has no violations on the enrolled device queue (no picker)", async () => {
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api: deviceStubApi(), deviceMode: true },
        theme,
      );
      await flush(el);
      await expectNoA11yViolations(host);
    });
    it("has no violations with its station's notices above its queue", async () => {
      const api = deviceStubApi({
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              name: "Kitchen",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              id: "st-dev",
              queue: groups,
              notices,
            },
          ],
        }),
      });
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api, deviceMode: true },
        theme,
      );
      await flush(el);
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)(
  "till-station-screen device mode station tabs a11y (%s theme)",
  (theme) => {
    it("has no violations with two station tabs and an unavailable station warning", async () => {
      const api = deviceStubApi({
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              id: "st-1",
              name: "Kitchen",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              queue: groups,
              notices,
              printersDown: [
                { printerId: "p-1", printerName: "Epson", since: "2026-08-17T18:14:00Z" },
              ],
            },
            { id: "st-deli", name: "Deli", available: false },
            {
              id: "st-2",
              name: "Bar",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              queue: groups,
              notices: [],
              printersDown: [],
            },
          ],
        }),
      });
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api, deviceMode: true },
        theme,
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-tabs")?.items.map(({ key }) => key)).toEqual([
        "st-1",
        "st-2",
      ]);
      expect(
        el.shadowRoot!.querySelector("[data-station-unavailable]")?.textContent?.trim(),
      ).toContain("Deli");
      await expectNoA11yViolations(host);
    });

    it("has no violations with a station switched off on its own page still holding its dishes", async () => {
      const today = (why: "open" | "switched_off") => ({
        open: why === "open",
        isDefault: false,
        byHand: null,
        sendsTo: null,
        why,
      });
      const api = deviceStubApi({
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              id: "st-1",
              name: "Kitchen",
              available: true,
              today: today("open"),
              queue: groups,
              notices: [],
              printersDown: [],
            },
            {
              id: "st-deli",
              name: "Deli",
              available: false,
              switchedOff: true,
              today: today("switched_off"),
              queue: groups,
              notices,
              printersDown: [],
            },
          ],
        }),
      });
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api, deviceMode: true },
        theme,
      );
      await flush(el);
      el.shadowRoot!.querySelector("wt-tabs")!
        .shadowRoot!.querySelector<HTMLButtonElement>('[role="tab"][data-key="st-deli"]')!
        .click();
      await flush(el);
      expect(
        el.shadowRoot!.querySelector("[data-station-unavailable]")?.textContent?.trim(),
      ).toContain("Deli");
      expect(el.shadowRoot!.querySelector("till-station-queue")?.stationId).toBe("st-deli");
      await expectNoA11yViolations(host);
    });

    it("has no violations with no station left available", async () => {
      const api = deviceStubApi({
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            { id: "st-deli", name: "Deli", available: false },
            { id: "st-2", name: "Bar", available: false },
          ],
        }),
      });
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api, deviceMode: true },
        theme,
      );
      await flush(el);
      expect(el.shadowRoot!.querySelectorAll("[data-station-unavailable]")).toHaveLength(2);
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)(
  "till-station-screen device mode merged a11y (%s theme)",
  (theme) => {
    const threeStations = () =>
      deviceStubApi({
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              id: "st-1",
              name: "Kitchen",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              queue: groups,
              notices,
              printersDown: [
                { printerId: "p-1", printerName: "Epson", since: "2026-08-17T18:14:00Z" },
              ],
            },
            { id: "st-deli", name: "Deli", available: false },
            {
              id: "st-2",
              name: "Bar",
              colour: "grey",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              queue: groups.map((group) => ({ ...group, orderId: `${group.orderId}-barra` })),
              notices: [{ ...baseNotice, id: "kn-barra", stationId: "st-2" }],
              printersDown: [],
            },
          ],
        }),
      });

    it("has no violations on the merged board with its station labels and the lines above it", async () => {
      const key = "waitron.stationScreenView.station-merged-a11y";
      localStorage.setItem(key, "merged");
      onTestFinished(() => localStorage.removeItem(key));
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api: threeStations(), deviceMode: true, deviceId: "station-merged-a11y" },
        theme,
      );
      await flush(el);
      const queue = el.shadowRoot!.querySelector("till-station-queue")!;
      await queue.updateComplete;
      expect(el.shadowRoot!.querySelectorAll("till-station-queue")).toHaveLength(1);
      const tags = [...queue.shadowRoot!.querySelectorAll<HTMLElement>(".station-tag")];
      const kitchen = tags.find((tag) => tag.textContent?.trim() === "Kitchen")!;
      const bar = tags.find((tag) => tag.textContent?.trim() === "Bar")!;
      expect(bar.dataset.stationColour).toBe("grey");
      expect(getComputedStyle(bar).getPropertyValue("--station-fill")).toContain("color-mix");
      expect(kitchen.hasAttribute("data-station-colour")).toBe(false);
      expect(getComputedStyle(kitchen).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(queue.shadowRoot!.querySelector("[data-notice-station]")).not.toBeNull();
      await expectNoA11yViolations(host);
      const menu = el
        .shadowRoot!.querySelector("till-station-today")!
        .shadowRoot!.querySelector("wt-row-actions");
      expect(menu).toBeTruthy();
      const trigger = menu!.shadowRoot!.querySelector("button")!;
      trigger.focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => menu!.querySelector("button")!.matches(":focus")).toBe(true);
      await expectNoA11yViolations(host);
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => trigger.matches(":focus")).toBe(true);
    });
  },
);

describe.each(["light", "dark"] as const)("printer warning a11y (%s theme)", (theme) => {
  it.each([false, true])(
    "has no violations with two printer statuses (device mode: %s)",
    async (deviceMode) => {
      const printersDown = [
        { printerId: "p-1", printerName: "Epson", since: "2026-08-17T18:14:00Z" },
        { printerId: "p-2", printerName: "Star", since: "2026-08-17T18:18:00Z" },
      ];
      const api = deviceMode
        ? deviceStubApi({
            getDeviceStationScreen: vi.fn().mockResolvedValue({
              stations: [
                {
                  name: "Kitchen",
                  available: true,
                  today: {
                    open: true,
                    isDefault: false,
                    byHand: null,
                    sendsTo: null,
                    why: "open" as const,
                  },
                  id: "st-dev",
                  queue: groups,
                  notices: [],
                  printersDown,
                },
              ],
            }),
          })
        : stubApi({
            getStationQueue: vi
              .fn()
              .mockResolvedValue({ items: groups, notices: [], printersDown }),
          });
      const { el, host } = await mountWidget<TillStationScreen>(
        "till-station-screen",
        { api, deviceMode },
        theme,
      );
      await flush(el);
      expect(el.shadowRoot!.querySelectorAll("[data-printer-down][role=status]")).toHaveLength(2);
      await expectNoA11yViolations(host);
    },
  );
});

describe.each(["light", "dark"] as const)("operator station-today a11y (%s)", (theme) => {
  it.each([false, true])("shows the picked station control (closed: %s)", async (closed) => {
    const rows: Station[] = stations.map((row) =>
      row.id !== "st-2"
        ? row
        : {
            ...row,
            open: !closed,
            byHand: closed ? "closed" : null,
            sendsTo: closed ? "st-1" : null,
            why: closed ? "closed_by_hand" : "open",
          },
    );
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({ listStations: vi.fn().mockResolvedValue(rows) }),
      },
      theme,
    );
    await flush(el);
    segmentedButton(el.shadowRoot!, ".picker", "st-2")!.click();
    await flush(el);
    const control = el.shadowRoot!.querySelector("till-station-today")!;
    await control.updateComplete;
    expect(control.shadowRoot!.querySelector("[data-action]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
  it("shows the close dialog above the queue", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({
          stationToday: vi.fn().mockResolvedValue({
            destinations: [{ id: "st-1", name: "Kitchen", isDefault: true }],
            openDishCount: 0,
          }),
        }),
      },
      theme,
    );
    await flush(el);
    segmentedButton(el.shadowRoot!, ".picker", "st-2")!.click();
    await flush(el);
    const control = el.shadowRoot!.querySelector("till-station-today")!;
    await control.updateComplete;
    control.shadowRoot!.querySelector<HTMLElement>("[data-action]")!.click();
    await expect
      .poll(() => control.shadowRoot!.querySelector("till-station-today-dialog"))
      .not.toBeNull();
    const dialog = control.shadowRoot!.querySelector("till-station-today-dialog")!;
    await dialog.updateComplete;
    await expectNoA11yViolations(host);
  });
  it("shows the manager PIN step above the queue", async () => {
    const { el, host } = await mountWidget<TillStationScreen>(
      "till-station-screen",
      {
        api: stubApi({
          listStations: vi.fn().mockResolvedValue(
            stations.map((row) =>
              row.id !== "st-2"
                ? row
                : {
                    ...row,
                    open: false,
                    byHand: "closed",
                    sendsTo: "st-1",
                    why: "closed_by_hand",
                  },
            ),
          ),
          setStationToday: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
          serviceDayAuthorizers: vi
            .fn()
            .mockResolvedValue([{ personId: "manager", displayName: "Ana" }]),
        }),
      },
      theme,
    );
    await flush(el);
    segmentedButton(el.shadowRoot!, ".picker", "st-2")!.click();
    await flush(el);
    const control = el.shadowRoot!.querySelector("till-station-today")!;
    await control.updateComplete;
    control.shadowRoot!.querySelector<HTMLElement>("[data-action]")!.click();
    await expect
      .poll(() => control.shadowRoot!.querySelector("till-supervisor-override-dialog"))
      .not.toBeNull();
    const dialog = control.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
    await dialog.updateComplete;
    await chooseApprover(dialog, dialog.authorizers[0]!.personId);
    await expectNoA11yViolations(host);
  });
});
