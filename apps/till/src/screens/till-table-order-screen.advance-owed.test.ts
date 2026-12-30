import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mount, showView } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

/** A printed €72.00 bill whose receipt took a €50.00 deposit off, which the box sends as owing 22.00. */
const printed = (over: Partial<PartyBill> = {}) =>
  partyBill("wo-4", 1, "22.00", {
    status: "placed",
    total: "72.00",
    hasPayments: true,
    receiptAvailable: true,
    invoiceNumber: "A/2",
    correctives: [],
    amountDue: "22.00",
    stillOwed: "22.00",
    ...over,
  });

/** A dish sent to the kitchen, which Close without paying needs on the bill. */
const sent: TabLine = {
  customerName: "Beer",
  changesAfterSending: null,
  id: "line-1",
  name: "Beer",
  lineNo: 1,
  productId: "beer",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "3.00",
  stationId: null,
  movable: false,
  groupId: null,
  servedAt: null,
  courseId: null,
  sentAt: "2026-12-13T20:00:00.000Z",
  firedAt: null,
  state: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

async function shown(bill: PartyBill) {
  const { el } = await mount({
    party: switcherParty,
    handheld: true,
    bills: [bill],
    orderId: "wo-4",
    lines: [sent],
  });
  await showView(el, "order", { ifShown: true });
  const dock = page.elementLocator(el.shadowRoot!.querySelector("[data-order-dock]")!);
  const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
  return { dock, menu };
}

it("on a printed €72.00 bill whose receipt took a €50.00 deposit off, Pay reads €22.00 and Close without paying is offered", async () => {
  const { dock, menu } = await shown(printed());

  await expect.element(dock.getByRole("button", { name: "Pay €22.00", exact: true })).toBeVisible();
  expect(menu.querySelector('[data-action="close-without-paying"]')).not.toBeNull();
});

it("Pay reads the box's still-owed figure as sent, not one worked out from the bill's other figures", async () => {
  const { dock } = await shown(printed({ stillOwed: "30.00" }));

  await expect.element(dock.getByRole("button", { name: "Pay €30.00", exact: true })).toBeVisible();
});

it.each([
  ["still owes", { outstanding: "10.00" }, true],
  ["owes nothing", { outstanding: "0.00" }, false],
  ["was left unpaid", { outstanding: "10.00", leftUnpaid: true }, false],
])(
  "offers Close without paying on a closed bill only while it owes: it %s",
  async (...[, over, is]) => {
    const { menu } = await shown(printed({ status: "settled", stillOwed: undefined, ...over }));
    expect(menu.querySelector('[data-action="close-without-paying"]') !== null).toBe(is);
  },
);
