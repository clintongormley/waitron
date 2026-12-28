import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TabLine } from "../api/kitchen-api.js";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  openTableMenu,
  partyBill,
  switcherParty,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { beer, burger, mount, resized } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => cleanupWidgets());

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

async function screen(over: Partial<TillTableOrderScreen> = {}): Promise<TillTableOrderScreen> {
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "3.00")],
    orderId: "wo-4",
    lines: [sent],
    ...over,
  });
  await resized(el);
  return el;
}

const menuRows = (el: TillTableOrderScreen) =>
  [...el.shadowRoot!.querySelectorAll("[data-table-menu] [data-table-menu-bill] wt-menu-row")].map(
    (row) => row.getAttribute("label"),
  );
const closeRow = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>(
    '[data-table-menu] [data-action="close-without-paying"]',
  );

function capture(el: TillTableOrderScreen, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

it("offers Close without paying as the last row, after Reopen, with the door icon, and opens the screen for the shown bill", async () => {
  const el = await screen({
    bills: [
      partyBill("wo-4", 1, "3.00", { status: "placed", receiptAvailable: true, hasPayments: true }),
    ],
    takesPayment: true,
  });
  const opened = capture(el, "close-without-paying");
  await openTableMenu(el);
  const rows = menuRows(el);
  expect(rows).toContain("Close without paying");
  expect(rows).not.toContain("Record unpaid departure");
  expect(rows).not.toContain("Nothing was served");
  expect(rows).toContain("Reopen bill");
  expect(rows.at(-1)).toBe("Close without paying");
  expect(closeRow(el)!.querySelector("wt-icon[slot=leading]")!.getAttribute("name")).toBe(
    "menu-logout",
  );
  await userEvent.click(closeRow(el)!);
  expect(opened).toEqual([{ workingOrderId: "wo-4" }]);
});

it("reads Cerrar sin cobrar in Spanish", async () => {
  setLocale("es");
  const el = await screen();
  await openTableMenu(el);
  expect(menuRows(el)).toContain("Cerrar sin cobrar");
});

it("leaves the row out for a bill already left unpaid, a paid bill, a reopened bill, and a bill with nothing on it", async () => {
  const unpaid = await screen({ bills: [partyBill("wo-4", 1, "3.00", { leftUnpaid: true })] });
  await openTableMenu(unpaid);
  expect(closeRow(unpaid)).toBeNull();
  cleanupWidgets();

  const paid = await screen({ bills: [partyBill("wo-4", 1, "0.00", { status: "settled" })] });
  await openTableMenu(paid);
  expect(closeRow(paid)).toBeNull();
  cleanupWidgets();

  const reopened = await screen({ bills: [partyBill("wo-4", 1, "3.00", { reopened: true })] });
  await openTableMenu(reopened);
  expect(closeRow(reopened)).toBeNull();
  cleanupWidgets();

  const empty = await screen({ lines: [], draftStore: new DraftStore() });
  await openTableMenu(empty);
  expect(closeRow(empty)).toBeNull();
});

it("with no dish sent, removes every unsent dish at once and offers Undo, opening no screen", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: burger, quantity: "1", place: { kind: "fire" } },
  ]);
  const before = draft.lines;
  const el = await screen({ lines: [], draftStore: draft, bills: [partyBill("wo-4", 1, "0.00")] });
  const opened = capture(el, "close-without-paying");
  await openTableMenu(el);
  await userEvent.click(closeRow(el)!);
  await el.updateComplete;
  expect(opened).toEqual([]);
  expect(draft.lines).toEqual([]);
  const bar = el.shadowRoot!.querySelector<HTMLElement>("[data-undo-bar]")!;
  expect(bar.getAttribute("message")).toBe("3 dishes removed");
  await userEvent.click(bar.querySelector<HTMLElement>("[data-undo]")!);
  await el.updateComplete;
  expect(draft.lines.every((line, at) => line === before[at])).toBe(true);
});
