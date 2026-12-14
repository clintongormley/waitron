import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setMenuCopyOf } from "@waitron/shared";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import { bill, daily, seaBass, special } from "../../test/set-menu-widgets.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mount, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

afterEach(cleanupWidgets);

const sirloin = { ...burgerLine("sent-sirloin", 4), name: "Sirloin", unitPriceGross: "5.00" };
const menuRows = bill.setMenus.map(({ lineId, lineNo }) => ({
  ...burgerLine(lineId, lineNo),
  unitPriceGross: lineId === "special-1" ? "19.00" : "14.00",
}));
const lines = [...menuRows, sirloin];
const saved = (revision: number) =>
  partyBill("wo-4", 1, "52.00", { revision, setMenus: bill, outstanding: "52.00" });

const root = (el: TillTableOrderScreen) => el.shadowRoot!;
const picker = (el: TillTableOrderScreen) =>
  root(el).querySelector("[data-set-menu-discount-picker]");

it("withdraws set-menu discounts when a failed read leaves the till without the bill's lines", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [saved(1)],
    lines,
    revision: 1,
    linesRead: { billId: "wo-4" },
  });
  await showView(el, "order", { ifShown: true });
  expect(picker(el)).not.toBeNull();

  el.lines = [];
  el.linesRead = { billId: "wo-4", failed: true };
  await el.updateComplete;
  expect(picker(el)).toBeNull();

  el.bills = [saved(2)];
  await el.updateComplete;
  expect(picker(el)).toBeNull();
  el.revision = 2;
  await el.updateComplete;
  expect(picker(el)).toBeNull();
});

it("never offers a set-menu discount using another bill's lines", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [saved(1)],
    lines: [burgerLine("other-dish", 1)],
    revision: 1,
    linesRead: { billId: "wo-5" },
  });
  await showView(el, "order", { ifShown: true });
  expect(picker(el)).toBeNull();

  el.lines = lines;
  el.linesRead = { billId: "wo-4" };
  await el.updateComplete;
  expect(picker(el)).not.toBeNull();
  const order = page.elementLocator(el);
  await userEvent.click(order.getByRole("button", { name: "Bill actions", exact: true }));
  await userEvent.click(order.getByRole("button", { name: "Discount a set menu…", exact: true }));
  await expect.element(order.getByRole("button", { name: /Daily menu 2/ })).toBeVisible();
});

it("still prices an unsent dish of the set menu on Pay while the bill's lines are unread", async () => {
  const draft = new WorkingOrderStore();
  draft.appendLines([{ ...seaBass, product: { ...seaBass.product, unitPrice: "21.00" } }]);
  const dearer = {
    ...special,
    offers: special.offers.map((offer) =>
      offer.productId === seaBass.product.id ? { ...offer, unitPrice: "3.00" } : offer,
    ),
  };
  const recorded = {
    ...saved(1),
    setMenus: { ...bill, copies: [daily, dearer].map((copy) => setMenuCopyOf(copy, "lunch")) },
  };
  const { el } = await mount({
    party: switcherParty,
    bills: [recorded],
    lines: [],
    revision: 1,
    linesRead: { billId: "wo-4", failed: true },
    draftStore: draft,
    setMenuCopies: [daily, dearer].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  expect(picker(el)).toBeNull();
  expect(root(el).querySelector("[data-pay-sheet] .foot-amount")!.textContent!.trim()).toBe(
    "€55.00",
  );
});
