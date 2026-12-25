import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { bill, daily, seaBass, special } from "../../test/set-menu-widgets.js";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DraftPreview } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { setMenuProduct } from "../widgets/product-pick.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { draftRow, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

it("keeps the held set-menu tile available after the regular menu ends", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
    menus: [],
    setMenuCopies: [{ copy: daily, versionId: "lunch" }],
  });
  await showView(el, "menu", { ifShown: true });
  const order = page.elementLocator(el);
  const folders = order.getByRole("button", { name: "Set menus", exact: true });
  await expect.element(folders, { timeout: 3000 }).toBeVisible();
  expect(el.shadowRoot!.querySelector('till-menu-switcher[slot="menu-picker"]')).toBeNull();
  await userEvent.click(folders);
  await expect.element(order.getByRole("button", { name: /Daily menu/ })).toBeVisible();
});

it.each([
  ["phone", 390, true],
  ["wide till", 1280, false],
] as const)(
  "keeps set-menu dishes and Pay on Order at %s without a view chooser",
  async (_, width, handheld) => {
    await resizeTestWindow(width);
    const draft = new WorkingOrderStore();
    draft.appendLines([seaBass]);
    const { el, host } = await mount({
      party: switcherParty,
      handheld,
      bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
      draftStore: draft,
      setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
    });
    host.style.width = `${width}px`;
    await resized(el);
    await showView(el, "order", { ifShown: true });
    const order = page.elementLocator(el);
    await expect.element(order.getByText(/^Sea bass$/)).toBeVisible();
    await expect
      .element(order.getByRole("button", { name: "Pay €47.00", exact: true }))
      .toBeVisible();
    const price = draftRow(el, 0)!.querySelector(".row-price")!;
    expect(price.textContent?.trim()).toBe("in Special menu");
    expect(getComputedStyle(price).fontSize).toBe("14px");
    await expect.element(order.getByRole("button", { name: "Send 1", exact: true })).toBeEnabled();
    expect(order.getByRole("radiogroup", { name: "Courses or Bill" }).elements()).toHaveLength(0);
    await userEvent.click(draftRow(el, 0)!);
    const facts = el.shadowRoot!.querySelector("[data-draft-open] wt-dish-facts")!;
    expect(facts.shadowRoot!.querySelector("[part=subtitle]")?.textContent).toContain(
      "in Special menu",
    );
  },
);

it.each([
  ["en-GB", "light", en],
  ["es-ES", "dark", es],
] as const)("keeps the estimate notice accessible in %s", async (locale, theme, strings) => {
  const previous = currentLocale();
  try {
    setLocale(locale);
    const { el, host } = await mountWidget<TillTableOrderScreen>(
      "till-table-order-screen",
      {
        party: switcherParty,
        orderId: "wo-4",
        bills: [
          partyBill("wo-4", 1, "0.00", {
            setMenus: { ...bill, setMenus: [], dishes: [], exact: false },
          }),
        ],
        draftStore: new WorkingOrderStore(),
      },
      theme,
    );
    await showView(el, "order", { ifShown: true });
    const order = page.elementLocator(el);
    await expect
      .element(order.getByText(strings["set_menu.none_maybe_cheaper"], { exact: true }))
      .toBeVisible();
    await expectNoA11yViolations(host);

    el.bills = [partyBill("wo-4", 1, "47.00", { setMenus: bill })];
    await el.updateComplete;
    await expect
      .element(order.getByText(strings["set_menu.none_maybe_cheaper"], { exact: true }))
      .not.toBeInTheDocument();
    await expectNoA11yViolations(host);
  } finally {
    setLocale(previous);
  }
});

it("keeps the bill balance separate from the table balance above Pay on a till", async () => {
  await resizeTestWindow(1180, 800);
  const { el, host } = await mount({
    party: { ...switcherParty, outstanding: "27.00" },
    lines: Array.from({ length: 16 }, (_, index) =>
      savedDish(`sent-${index}`, index + 10, `Dish ${index}`),
    ),
    bills: [partyBill("wo-4", 1, "27.00", { setMenus: bill, total: "47.00", hasPayments: true })],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  host.style.height = "800px";
  host.style.overflowY = "auto";
  await resized(el);
  expect(el.wide).toBe(true);
  await showView(el, "order", { ifShown: true });
  // One bill owes, so Still to pay is not drawn; the bill's own balance due shows in its pay section.
  expect(el.shadowRoot!.querySelector("[data-party-outstanding]")).toBeNull();
  const amount = el.shadowRoot!.querySelector("[data-bill-payments] .amount")!;
  expect(amount.textContent?.trim()).toBe("€27.00 to pay");

  el.party = { ...switcherParty, outstanding: "32.00" };
  el.bills = [...el.bills, partyBill("wo-5", 2, "5.00")];
  await el.updateComplete;
  const still = el.shadowRoot!.querySelector("[data-party-outstanding]")!;
  expect(still.textContent?.trim()).toBe("€32.00");
  const pay = el.shadowRoot!.querySelector("[data-order-dock] [data-pay-sheet]")!;
  const beforeScroll = still.getBoundingClientRect();
  expect(beforeScroll.top).toBeGreaterThanOrEqual(0);
  expect(beforeScroll.bottom).toBeLessThanOrEqual(pay.getBoundingClientRect().top);

  const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  const previousScroll = pane.scrollTop;
  pane.scrollTop = pane.scrollHeight;
  await resized(el);
  expect(pane.scrollTop).toBeGreaterThan(previousScroll);
  expect(still.getBoundingClientRect().top).toBeCloseTo(beforeScroll.top);
});

it("disables the set-menu order’s Send while the New order is sending or holds nothing it can send", async () => {
  const draft = new WorkingOrderStore();
  draft.appendLines([seaBass]);
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
    draftStore: draft,
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const sends = () =>
    el.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>(
      '[data-draft-action="send-all"]',
    );
  const send = () =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-order-foot-bar] [data-foot="send"]',
    )!;
  expect(sends()).toHaveLength(1);
  expect(send().textContent!.trim()).toBe("Send 1");
  expect(page.getByRole("button", { name: "Send 1", exact: true }).elements()).toEqual([
    send().shadowRoot!.querySelector("button"),
  ]);
  await expect.poll(() => send().disabled).toBe(false);

  draft.sending = true;
  await expect.poll(() => send().disabled).toBe(true);
  draft.sending = false;
  await expect.poll(() => send().disabled).toBe(false);

  draft.removeLine(0);
  draft.appendLines([{ ...seaBass, unavailableOnServer: true }]);
  await expect.poll(() => send().disabled).toBe(true);
});

it.each([false, true])("returns focus from a stale menu picker (all gone: %s)", async (allGone) => {
  const lines = [dailyLine("daily-1", 1), dailyLine("daily-2", 2)];
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
    lines,
  });
  await showView(el, "order", { ifShown: true });
  const picker = () => el.shadowRoot!.querySelector("[data-set-menu-discount-picker]");
  const order = page.elementLocator(el);
  const billMenu = el.shadowRoot!.querySelector("wt-row-actions[data-table-menu]");
  await userEvent.click(order.getByRole("button", { name: "Bill actions", exact: true }));
  await userEvent.click(order.getByRole("button", { name: "Discount a set menu…", exact: true }));
  (order.getByRole("button", { name: /Daily menu 2/ }).element() as HTMLElement).focus();

  const setMenus = allGone ? bill : { ...bill, setMenus: bill.setMenus.slice(0, 1) };
  el.bills = [partyBill("wo-4", 1, "67.00", { revision: 1, setMenus })];
  if (!allGone) el.revision = 1;
  await el.updateComplete;
  expect(picker() === null).toBe(allGone);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(billMenu);

  el.lines = [...lines, savedDish("burger", 4, "Burger", { unitPriceGross: "20.00" })];
  el.revision = 1;
  await el.updateComplete;
  expect(picker()).not.toBeNull();
});

it("shows an unplaced dish's own price and its extra in the row and on Pay", async () => {
  const draft = new WorkingOrderStore();
  const offer = daily.offers[1]!;
  draft.appendLines([
    {
      product: setMenuProduct({
        offer: {
          ...offer,
          aLaCartePrices: {
            dinner: { [offer.productId]: "21.00" },
            lunch: { [offer.productId]: "18.00" },
          },
        },
        setMenuId: daily.menuId,
        versionId: "lunch",
      }),
      setMenuId: daily.menuId,
      quantity: "1",
      extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "2.00" }],
    },
  ]);
  // A handheld, where a zero bill's Pay is in the foot rather than the till's zero tender.
  const { el } = await mount({
    handheld: true,
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "0.00")],
    draftStore: draft,
    setMenuCopies: [{ copy: daily, versionId: "lunch" }],
  });
  await showView(el, "order", { ifShown: true });
  await vi.waitFor(() => {
    const row = draftRow(el, 0)!;
    expect(row.querySelector(".row-price")?.textContent?.trim()).toBe("€20.00");
    expect(row.querySelector(".set-menu-tag")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")?.textContent?.trim()).toBe(
      "€20.00",
    );
  });
});

const dailyLine = (id: string, lineNo: number): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id,
  groupId: null,
  lineNo,
  productId: null,
  name: "Daily menu",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "14.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-11-19T10:00:00.000Z",
  firedAt: null,
  state: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
});

it("hides set-menu discounts when the bill can no longer be adjusted", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill, status: "placed" })],
    lines: [dailyLine("daily-1", 1), dailyLine("daily-2", 2)],
  });
  await showView(el, "order", { ifShown: true });
  expect(el.shadowRoot!.querySelector("[data-set-menu-discount-picker]")).toBeNull();
});

const menuDiscount = (
  id: string,
  lineId: string | null,
  over: Partial<PendingDiscountView> = {},
): PendingDiscountView => ({
  id,
  lines: [],
  target: { kind: "set_menu", lineId },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "1.40",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
  ...over,
});

async function discountRows(el: TillTableOrderScreen) {
  const rows = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows;
}
const labelOf = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();

it("draws a set menu's discount once and marks the one that no longer applies", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "47.00", {
        setMenus: bill,
        discounts: [
          menuDiscount("d-menu", "daily-2"),
          menuDiscount("d-gone", null, { holds: "set_menu_gone", takes: "0.00" }),
        ],
      }),
    ],
    lines: [dailyLine("daily-1", 1), dailyLine("daily-2", 2)],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const rows = await discountRows(el);

  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu", "d-gone"]);
  expect(rows.every((row) => row.closest("[data-bill-discounts]") !== null)).toBe(true);
  expect(labelOf(rows[0]!)).toBe("Discount · Daily menu 2");
  expect(labelOf(rows[1]!)).toBe("Discount · Set menu");
  expect(rows[1]!.shadowRoot!.querySelector("[data-discount-mark]")!.textContent!.trim()).toBe(
    "No longer applies",
  );
});

const dishDiscount = (id: string, lineId: string, takes: string): PendingDiscountView => ({
  ...menuDiscount(id, null),
  target: { kind: "line", lineId },
  lines: [{ lineId, takes }],
  action: "discount_amount",
  percentBp: null,
  amount: takes,
  takes,
});
const savedDish = (id: string, lineNo: number, name: string, over: Partial<TabLine> = {}) => ({
  ...dailyLine(id, lineNo),
  name,
  productId: id,
  unitPriceGross: "5.00",
  ...over,
});

/** The discount rows a person can see, wherever the screen draws them. */
async function visibleDiscountRows(el: TillTableOrderScreen) {
  const roots = [
    el.shadowRoot!,
    ...["till-sent-orders", "till-basket"].flatMap((tag) =>
      [...el.shadowRoot!.querySelectorAll(tag)].map((host) => host.shadowRoot!),
    ),
  ];
  const rows = roots.flatMap((root) => [
    ...root.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ]);
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows.filter((row) => row.checkVisibility());
}

it("draws a dish's and an extra's discount once in Order", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "47.00", {
        setMenus: bill,
        discounts: [
          dishDiscount("d-sirloin", "sent-sirloin", "2.00"),
          dishDiscount("d-burger", "burger", "1.00"),
          dishDiscount("d-bacon", "bacon", "0.50"),
        ],
      }),
    ],
    lines: [
      dailyLine("daily-1", 1),
      dailyLine("daily-2", 2),
      savedDish("sent-sirloin", 4, "Sirloin"),
      savedDish("burger", 5, "Burger", { unitPriceGross: "12.00" }),
      savedDish("bacon", 6, "Bacon", { parentLineNo: 5, listId: "extras", unitPriceGross: "1.50" }),
    ],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const ids = (rows: TillBillDiscountRow[]) => rows.map((row) => row.discount.id).sort();

  expect(ids(await visibleDiscountRows(el))).toEqual(["d-bacon", "d-burger", "d-sirloin"]);
});

it("shows the box's quoted total on Pay and what each discount takes off", async () => {
  const draft = new WorkingOrderStore();
  draft.appendLines([seaBass]);
  const quote: DraftPreview = {
    billId: "wo-4",
    billRevision: 4,
    draftId: "draft-1",
    draftRevision: 2,
    exact: true,
    total: "18.00",
    discounts: [
      { id: "d-menu", deduction: "2.00", holds: "yes" },
      { id: "d-bill", deduction: "0.60", holds: "cut_down" },
    ],
    menus: [{ key: "daily-2", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" }],
    copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
    lines: [
      {
        draftLineId: "fresh-sea-bass",
        portion: 0,
        quantity: "1",
        charge: "6.60",
        setMenu: null,
        extras: [],
      },
    ],
  };
  const getDraftPreview = vi.fn(async () => quote);
  const previewDraftLines = vi.fn(async () => {
    throw new Error("no held removal to price");
  });
  const { el } = await mount({
    party: { ...switcherParty, openingBillId: "wo-4" },
    revision: 4,
    bills: [
      partyBill("wo-4", 1, "47.00", {
        revision: 4,
        setMenus: bill,
        discounts: [
          menuDiscount("d-menu", "daily-2"),
          { ...menuDiscount("d-bill", null), target: { kind: "bill" }, takes: "1.00" },
        ],
      }),
    ],
    lines: [dailyLine("daily-1", 1), dailyLine("daily-2", 2)],
    draftStore: draft,
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
    api: { getDraftPreview, previewDraftLines } as unknown as TillApi,
    billEdit: { billId: "wo-4", editorVersion: 0, draftId: "draft-1", draftRevision: 2 },
    routingRevision: 2,
  });
  await showView(el, "order", { ifShown: true });
  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalled());
  await expect
    .element(page.elementLocator(el).getByRole("button", { name: "Pay €18.00", exact: true }))
    .toBeVisible();
  const rows = await visibleDiscountRows(el);
  const amountOf = (id: string) =>
    rows
      .find((row) => row.discount.id === id)!
      .shadowRoot!.querySelector("[data-discount-amount]")!
      .textContent!.trim();

  expect(amountOf("d-menu")).toBe("−\u2060€2.00");
  expect(amountOf("d-bill")).toBe("−\u2060€0.60");
  expect(rows.find((row) => row.discount.id === "d-bill")!.hasAttribute("marked")).toBe(true);
});

async function quotedPair(included: boolean) {
  const draft = new WorkingOrderStore();
  const product = { ...seaBass.product, menuItemId: "steak", name: "Sirloin", unitPrice: "21.50" };
  draft.appendLines(
    ["one", "two"].map((draftLineId) => ({ product, draftLineId, quantity: "1", noMerge: true })),
  );
  const keys = included ? ["daily-1", "daily-2"] : ["daily-1"];
  const menu = { setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" };
  const quote: DraftPreview = {
    billId: "wo-4",
    billRevision: 4,
    draftId: "draft-1",
    draftRevision: 2,
    exact: true,
    total: included ? "28.00" : "43.50",
    discounts: [],
    menus: keys.map((key) => ({ key, ...menu })),
    copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
    lines: ["one", "two"].map((draftLineId, index) => ({
      draftLineId,
      portion: 0,
      quantity: "1",
      charge: included ? "0.00" : index === 0 ? "21.50" : "8.00",
      setMenu:
        included || index === 1 ? { key: index === 0 ? "daily-2" : "daily-1", place: 1 } : null,
      extras: [],
    })),
  };
  const setMenus = { ...bill, setMenus: [bill.setMenus[0]!], dishes: [] };
  const { el } = await mount({
    party: { ...switcherParty, openingBillId: "wo-4" },
    revision: 4,
    bills: [partyBill("wo-4", 1, "14.00", { revision: 4, setMenus })],
    lines: [dailyLine("daily-1", 1)],
    draftStore: draft,
    setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    api: { getDraftPreview: async () => quote } as unknown as TillApi,
    billEdit: { billId: "wo-4", editorVersion: 0, draftId: "draft-1", draftRevision: 2 },
    routingRevision: 2,
  });
  await showView(el, "order", { ifShown: true });
  const name = included ? "Pay €28.00" : "Pay €43.50";
  const pay = page.elementLocator(el).getByRole("button", { name, exact: true });
  await expect.element(pay, { timeout: 2000 }).toBeVisible();
  return el;
}

it("names the menu on the folded pair’s dish sheet", async () => {
  const el = await quotedPair(true);
  const label = el.shadowRoot!.querySelector("[data-draft-family] .row-price")!;
  expect(getComputedStyle(label).maxInlineSize).not.toBe("none");
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-draft-family]")!);
  const facts = el.shadowRoot!.querySelector("[data-draft-open] wt-dish-facts")!;
  expect(facts.shadowRoot!.querySelector("[part=subtitle]")?.textContent).toContain(
    "in Daily menu",
  );
});

it("adds quoted Sirloin portions in the folded heading and on Pay", async () => {
  const el = await quotedPair(false);
  const heading = () => el.shadowRoot!.querySelector("[data-draft-family] .row-price")?.textContent;
  const toggle = () => el.shadowRoot!.querySelector<HTMLElement>("[data-fold-draft-family]")!;
  expect(heading()).toBe("€29.50");
  await userEvent.click(toggle());
  expect(toggle().getAttribute("aria-expanded")).toBe("true");
  expect(
    [0, 1].map((index) => draftRow(el, index)?.querySelector(".row-price")?.textContent),
  ).toEqual(["€21.50", "+€8.00"]);
  await userEvent.click(toggle());
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect(heading()).toBe("€29.50");
});

it("repeats the quoted supplement on the unsent dish sheet", async () => {
  const el = await quotedPair(false);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-fold-draft-family]")!);
  await userEvent.click(draftRow(el, 1)!);
  const facts = el.shadowRoot!.querySelector("[data-draft-open] wt-dish-facts")!;
  expect(facts.shadowRoot!.querySelector("[part=subtitle]")?.textContent).toContain("+€8.00");
});
