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
const views = (el: TillTableOrderScreen) => root(el).querySelector(".set-menu-views");

async function showBill(el: TillTableOrderScreen) {
  await showView(el, "order", { ifShown: true });
  await userEvent.click(page.elementLocator(el).getByRole("radio", { name: "Bill", exact: true }));
  await el.updateComplete;
  const view = root(el).querySelector("till-set-menu-bill-view")!;
  await view.updateComplete;
  return view.shadowRoot!;
}

it("drops the set menus when a failed read leaves the till without a newer bill's lines", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [saved(1)],
    lines,
    revision: 1,
    linesRead: { billId: "wo-4" },
  });
  const listing = await showBill(el);
  expect(listing.textContent).toContain("Sirloin");

  el.lines = [];
  el.linesRead = { billId: "wo-4", failed: true };
  await el.updateComplete;
  expect(listing.textContent).toContain("Sirloin");
  expect(
    listing.querySelector("[data-comp-menu]")!.hasAttribute("disabled"),
    "Discount needs the menu's line",
  ).toBe(true);

  el.bills = [saved(2)];
  await el.updateComplete;
  expect(views(el)).toBeNull();
  el.revision = 2;
  await el.updateComplete;
  expect(views(el)).toBeNull();
});

it("never draws a bill's set menus from another bill's lines", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [saved(1)],
    lines: [burgerLine("other-dish", 1)],
    revision: 1,
    linesRead: { billId: "wo-5" },
  });
  await showView(el, "order", { ifShown: true });
  expect(views(el)).toBeNull();

  el.lines = lines;
  el.linesRead = { billId: "wo-4" };
  await el.updateComplete;
  expect((await showBill(el)).textContent).toContain("Sirloin");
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
  expect(views(el)).toBeNull();
  expect(root(el).querySelector("[data-pay-sheet] .foot-amount")!.textContent!.trim()).toBe(
    "€55.00",
  );
});
