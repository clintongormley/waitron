import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  addDish,
  api,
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

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

it("keeps Still to pay at this table counting a bill's unsent dishes after switching to another bill", async () => {
  const stream = liveReadFixture();
  const { el } = await mountApp({
    readLiveEvents: stream.read,
    getTablesState: vi
      .fn()
      .mockResolvedValue([table("t4", "4", party({ billCount: 2, outstanding: "44.00" }))]),
    // The box prices a bill's saved draft in its bills read, unless the asking till names it as
    // the bill on screen: one Steak at 5.00 on wo-4.
    getPartyBills: vi.fn(async (_partyId: string, shownBillId?: string) => [
      server.edit("wo-4").draftId === null || shownBillId === "wo-4"
        ? tabBill
        : { ...tabBill, unsentAmount: "5.00" },
      checkBill,
    ]),
  });
  const order = await openTable(el);
  stream.event("ready");
  await flush(el);
  const stillToPay = () => order.shadowRoot!.querySelector("[data-party-outstanding]")?.textContent;
  expect(stillToPay()).toBe(formatMoney("44.00", "en"));

  await addDish(el);
  expect(stillToPay()).toBe(formatMoney("49.00", "en"));

  await switchToBill(order, "wo-check");
  await flush(el);
  expect(api.saveDraft).toHaveBeenCalled();
  stream.event("change", '[{"type":"order_drafts"}]');
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.getPartyBills).toHaveBeenLastCalledWith(party().id, "wo-check");
  await expect(api.getPartyBills!.mock.results.at(-1)!.value).resolves.toContainEqual({
    ...tabBill,
    unsentAmount: "5.00",
  });
  expect(stillToPay()).toBe(formatMoney("49.00", "en"));
});

it("reads the table's bills again once a bill switch has saved the bill left, live connection down", async () => {
  const { el } = await mountApp({
    readLiveEvents: liveReadFixture().read,
    getTablesState: vi
      .fn()
      .mockResolvedValue([table("t4", "4", party({ billCount: 2, outstanding: "44.00" }))]),
    getPartyBills: vi.fn(async (_partyId: string, shownBillId?: string) => [
      server.edit("wo-4").draftId === null || shownBillId === "wo-4"
        ? tabBill
        : { ...tabBill, unsentAmount: "5.00" },
      checkBill,
    ]),
  });
  const order = await openTable(el);
  const stillToPay = () => order.shadowRoot!.querySelector("[data-party-outstanding]")?.textContent;
  await addDish(el);
  expect(stillToPay()).toBe(formatMoney("49.00", "en"));

  await switchToBill(order, "wo-check");
  await flush(el);

  expect(order.orderId).toBe("wo-check");
  expect(api.saveDraft).toHaveBeenCalled();
  expect(stillToPay()).toBe(formatMoney("49.00", "en"));
});
