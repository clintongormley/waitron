import { usePressClock } from "./widgets/early-press.test-helpers.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatMoney, type PendingDiscountView } from "@waitron/shared";
import type { PartyBill } from "./api/floor-api.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  addDish,
  api,
  draft,
  emit,
  flush,
  floor,
  menu,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
  server,
  table,
} from "../test/allergy-app-fixture.js";
import { liveReadFixture } from "../test/live-connection.js";
import { checkBill, tabBill, tabLine, zone } from "../test/party-app-fixture.js";
import {
  closePartyMenu,
  openPartyMenu,
  switchToBill,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";

const locale = currentLocale();
usePressClock();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const newBill: PartyBill = {
  ...tabBill,
  workingOrderId: "wo-new",
  billNumber: 3,
  total: "0.00",
  outstanding: "0.00",
};

/** The box's bill list, pricing wo-4's saved draft: one Steak at 5.00. */
function boxBills(...more: PartyBill[]): PartyBill[] {
  const saved = server.drafts.some(({ billId, lines }) => billId === "wo-4" && lines.length > 0);
  return [saved ? { ...tabBill, unsentAmount: "5.00" } : tabBill, checkBill, ...more];
}

const tables = () =>
  vi.fn().mockResolvedValue([table("t4", "4", party({ billCount: 2, outstanding: "44.00" }))]);

const stillToPay = (order: TillTableOrderScreen) =>
  order.shadowRoot!.querySelector("[data-party-outstanding]")?.textContent;

it("keeps Still to pay at this table counting a bill's unsent dishes after switching to another bill", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTablesState: tables(),
    getPartyBills: vi.fn(async () => boxBills()),
  });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("44.00", "en"));

  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));

  await switchToBill(order, "wo-check");
  await flush(el);
  expect(api.saveDraft).toHaveBeenCalled();
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.getPartyBills).toHaveBeenLastCalledWith(party().id);
  await expect(api.getPartyBills!.mock.results.at(-1)!.value).resolves.toContainEqual({
    ...tabBill,
    unsentAmount: "5.00",
  });
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("reads the table's bills again once a bill switch has saved the bill left, live connection down", async () => {
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    getPartyBills: vi.fn(async () => boxBills()),
  });
  const order = await openTable(el);
  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  const reads = api.getPartyBills!.mock.calls.length;

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.saveDraft).toHaveBeenCalled();
  expect(api.getPartyBills!.mock.calls.length).toBeGreaterThan(reads);
  await expect(api.getPartyBills!.mock.results.at(-1)!.value).resolves.toContainEqual({
    ...tabBill,
    unsentAmount: "5.00",
  });
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("keeps counting the bill left's unsent dishes while the bills read after a switch is on its way", async () => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding = false;
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    getPartyBills: vi.fn(async () => {
      const bills = boxBills();
      if (holding) await released;
      return bills;
    }),
  });
  const order = await openTable(el);
  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  holding = true;

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.saveDraft).toHaveBeenCalled();
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  release();
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("keeps counting a bill's unsent dishes when + New bill opens another bill", async () => {
  const created = vi.fn().mockResolvedValue({ billId: "wo-new", revision: 5 });
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    createPartyBill: created,
    getPartyBills: vi.fn(async () => boxBills(...(created.mock.calls.length > 0 ? [newBill] : []))),
  });
  const order = await openTable(el);
  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));

  order.shadowRoot!.querySelector<HTMLElement>("[data-new-bill]")!.click();
  await flush(el);
  await flush(el);

  expect(order.orderId).toBe("wo-new");
  expect(api.saveDraft).toHaveBeenCalled();
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("stops counting a dish removed from a bill once staff switch away from it", async () => {
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    getPartyBills: vi.fn(async () => boxBills()),
  });
  const order = await openTable(el);
  await addDish(el);
  await switchToBill(order, "wo-check");
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  await switchToBill(order, "wo-4");
  await flush(el);
  expect(order.orderId).toBe("wo-4");

  draft(el).removeLine(0);
  await vi.waitFor(() => expect(server.drafts.some(({ billId }) => billId === "wo-4")).toBe(false));
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("44.00", "en"));

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(stillToPay(order)).toBe(formatMoney("44.00", "en"));
});

it("keeps counting the bill left's unsent dishes when Refund moves the screen to another bill", async () => {
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    getPartyBills: vi.fn(async () => boxBills()),
  });
  const order = await openTable(el);
  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));

  emit(order, "refund-excess", { excess: "5.00", billId: "wo-check", bill: "Bill 2" });
  await flush(el);
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.saveDraft).toHaveBeenCalled();
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

/** A bills read that waits for `release` when `hold` is set as it is asked. */
function heldReads(bills: () => PartyBill[]) {
  const held = { hold: false, release: () => {} };
  const read = vi.fn(async () => {
    const answer = bills();
    if (held.hold) {
      held.hold = false;
      await new Promise<void>((resolve) => (held.release = resolve));
    }
    return answer;
  });
  return { held, read };
}

it("keeps the box's discounted figure for the bill left while its own price is still to come", async () => {
  const tenPercent: PendingDiscountView = {
    id: "d-10",
    lines: [],
    target: { kind: "bill" },
    action: "discount_percent",
    percentBp: 1000,
    amount: null,
    takes: "1.40",
    holds: "yes",
    origin: "given",
    reasonName: "Regular",
  };
  const discounted = { ...tabBill, discounts: [tenPercent] };
  const stream = liveReadFixture();
  const { held, read } = heldReads(() => {
    const saved = server.drafts.some(({ billId, lines }) => billId === "wo-4" && lines.length > 0);
    return [saved ? { ...discounted, unsentAmount: "4.50" } : discounted, checkBill];
  });
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTablesState: tables(),
    getPartyBills: read,
    getDraftPreview: vi.fn(() => new Promise(() => {})),
    previewDraftLines: vi.fn(() => new Promise(() => {})),
  });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  await addDish(el);
  await vi.waitFor(() => expect(server.drafts.some(({ billId }) => billId === "wo-4")).toBe(true));
  await openPartyMenu(order);
  expect(
    order.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      '[data-party-menu] [data-action="guests"] wt-menu-row',
    )?.value,
  ).toBe(2);
  expect(order.shadowRoot!.querySelectorAll("[data-switch-bill]")).toHaveLength(2);
  await closePartyMenu(order);
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);
  await expect(read.mock.results.at(-1)!.value).resolves.toContainEqual({
    ...discounted,
    unsentAmount: "4.50",
  });
  held.hold = true;

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(stillToPay(order)).toBe(formatMoney("48.50", "en"));
  held.release();
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("48.50", "en"));
});

it("keeps the box's figure for a bill left before its unsent dishes were read", async () => {
  const { held, read } = heldReads(() => [{ ...tabBill, unsentAmount: "5.00" }, checkBill]);
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: tables(),
    getPartyBills: read,
    listDrafts: vi.fn().mockRejectedValue(new Error("offline")),
  });
  const order = await openTable(el);
  expect(order.orderId).toBe("wo-4");
  held.hold = true;

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  held.release();
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("reads the bills again after leaving a bill whose dishes changed to the same price, setting aside an older read", async () => {
  const stream = liveReadFixture();
  const { held, read } = heldReads(() => boxBills());
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTablesState: tables(),
    getPartyBills: read,
  });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  await addDish(el);
  await vi.waitFor(() => expect(server.drafts.some(({ billId }) => billId === "wo-4")).toBe(true));
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);
  await expect(read.mock.results.at(-1)!.value).resolves.toContainEqual({
    ...tabBill,
    unsentAmount: "5.00",
  });

  draft(el).removeLine(0);
  await vi.waitFor(() => expect(server.drafts.some(({ billId }) => billId === "wo-4")).toBe(false));
  held.hold = true;
  const reads = read.mock.calls.length;
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);
  expect(read.mock.calls.length).toBe(reads + 1);
  await showView(order, "menu", { ifShown: true });
  await addDish(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));

  await switchToBill(order, "wo-check");
  await flush(el);
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
  held.release();
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(stillToPay(order)).toBe(formatMoney("49.00", "en"));
});

it("reads the bills again after leaving a bill emptied by an edit not yet saved", async () => {
  const stream = liveReadFixture();
  const { held, read } = heldReads(() => boxBills());
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTablesState: tables(),
    getPartyBills: read,
  });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  await addDish(el);
  await vi.waitFor(() => expect(server.drafts.some(({ billId }) => billId === "wo-4")).toBe(true));
  held.hold = true;
  const reads = read.mock.calls.length;
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);
  expect(read.mock.calls.length).toBe(reads + 1);
  draft(el).removeLine(0);
  expect(draft(el).lines.length).toBe(0);

  emit(order, "switch-bill", { workingOrderId: "wo-check" });
  await flush(el);
  held.release();
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(stillToPay(order)).toBe(formatMoney("44.00", "en"));
});

it.each([1, 2])(
  "shows the same €44.00 on Floor and in the order with %i unpaid bills",
  async (count) => {
    let bill: PartyBill = {
      ...tabBill,
      total: count === 1 ? "38.50" : "8.50",
      outstanding: count === 1 ? "38.50" : "8.50",
    };
    const seated = {
      ...table("t4", "4", party({ billCount: count, outstanding: "38.50" })),
      today: {
        placement: { x: 1, y: 1, width: 2, height: 2, shape: "round" as const, rotation: 0 },
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 0,
      },
    };
    const saved = () =>
      server.drafts.find(({ billId, lines }) => billId === bill.workingOrderId && lines.length > 0);
    const getDraftPreview = vi.fn(async () => ({
      billId: bill.workingOrderId,
      billRevision: bill.revision,
      draftId: saved()?.id ?? null,
      draftRevision: saved()?.revision ?? null,
      exact: true,
      total: saved() ? (bill.total === "40.00" ? "45.50" : "44.00") : bill.total,
      discounts: [],
      menus: [],
      copies: [],
      lines: [],
    }));
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    const saveDraft = server.saveDraft.getMockImplementation()!;
    server.saveDraft.mockImplementation(async (partyId, save) => {
      if (save.lines.length > 0) await saving;
      return saveDraft(partyId, save);
    });
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([seated]),
      listZones: vi.fn().mockResolvedValue([{ ...zone, hasPlan: true }]),
      getPartyBills: vi.fn(async () =>
        count === 1
          ? [bill]
          : bill.status === "settled"
            ? [bill, { ...checkBill, status: "settled", outstanding: "0.00" }]
            : [{ ...bill, unsentAmount: saved() ? "5.50" : undefined }, checkBill],
      ),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...tabLine, unitPriceGross: bill.total }],
        revision: bill.revision,
      }),
      listZoneOffers: vi.fn().mockResolvedValue(menu("v1", { Steak: "5.50" })),
      ...(count === 1 ? { getDraftPreview } : {}),
    });
    const order = await openTable(el);
    await showView(order, "menu");
    await addDish(el);
    await openPartyMenu(order);
    const orderAmount =
      count === 1
        ? order.shadowRoot!.querySelector('[data-foot="pay"] .foot-amount')?.textContent?.trim()
        : stillToPay(order);
    expect(orderAmount).toBe("€44.00");
    await closePartyMenu(order);
    emit(order, "back-to-floor");
    await waitForTableExit(el);
    await vi.waitFor(() =>
      expect(floor(el)?.shadowRoot?.querySelector("wt-floor-map")).toBeTruthy(),
    );
    const root = floor(el)!.shadowRoot!;
    emit(root.querySelector("wt-floor-map")!, "wt-table-details", { tableId: "t4" });
    const floorAmount = () =>
      root
        .querySelector("till-table-details-sheet")
        ?.shadowRoot?.querySelector("[data-table-summary]")?.textContent;
    try {
      await expect.poll(floorAmount).toContain("€38.50");
      expect(api.getPartyBills?.mock.calls.some(([, options]) => options?.signal)).toBe(false);
    } finally {
      finishSave();
    }
    await expect.poll(floorAmount).toContain("€44.00");

    bill = {
      ...bill,
      total: count === 1 ? "40.00" : "10.00",
      outstanding: count === 1 ? "40.00" : "10.00",
      revision: bill.revision + 1,
    };
    api.getTablesState!.mockResolvedValue([
      {
        ...seated,
        party: {
          ...seated.party!,
          outstanding: "40.00",
          unsentDrafts: [
            {
              billId: bill.workingOrderId,
              billNumber: 1,
              ownerId: "clerk",
              ownerName: "Cashier",
              lineCount: 1,
              savedAt: "2026-10-10T18:24:00.000Z",
            },
          ],
        },
      },
    ]);
    emit(floor(el)!, "floor-refresh");
    await expect.poll(floorAmount).toContain("€45.50");

    bill = { ...bill, status: "settled", outstanding: "0.00" };
    api.getTablesState!.mockResolvedValue([
      { ...seated, party: { ...seated.party!, outstanding: "0.00" } },
    ]);
    emit(floor(el)!, "floor-refresh");
    await expect.poll(floorAmount).toContain("€0.00");
  },
);
