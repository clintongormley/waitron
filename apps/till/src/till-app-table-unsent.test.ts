import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import type { PartyBill } from "./api/floor-api.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  addDish,
  api,
  draft,
  flush,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
  server,
  table,
} from "../test/allergy-app-fixture.js";
import { liveReadFixture } from "../test/live-connection.js";
import { checkBill, tabBill } from "../test/party-app-fixture.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";

const locale = currentLocale();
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
