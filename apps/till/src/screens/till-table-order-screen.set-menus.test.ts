import type { WtSelectingHeader } from "@waitron/ui";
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
import type { AdjustDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  draftRow,
  mount,
  resized,
  showView,
  tickToSelect,
} from "./till-table-order-screen.test-helpers.js";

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

it("shows an unsent dish in Bill and the same included price in Courses while a quote is unavailable", async () => {
  const draft = new WorkingOrderStore();
  draft.appendLines([seaBass]);
  const { el } = await mount({
    party: switcherParty,
    handheld: true,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
    draftStore: draft,
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const pane = el.shadowRoot!.querySelector("[data-draft-pane]")!;
  expect(pane.querySelector("till-set-menu-counts")).toBeNull();
  expect(pane.querySelector("till-set-menu-bill-view")).toBeNull();
  const order = page.elementLocator(el);
  const views = order.getByRole("radiogroup", { name: "Courses or Bill" });
  const courses = views.getByRole("radio", { name: "Courses", exact: true });
  const billChoice = views.getByRole("radio", { name: "Bill", exact: true });
  await expect.element(courses, { timeout: 3000 }).toHaveAttribute("aria-checked", "true");
  await expect.element(order.getByText("Courses or Bill", { exact: true })).not.toBeInTheDocument();
  const courseChoice = (await courses.element()) as HTMLElement;
  expect(courseChoice.getBoundingClientRect().width).toBeCloseTo(
    (await billChoice.element()).getBoundingClientRect().width,
  );
  const billControls = pane.getBoundingClientRect();
  const viewBar = (await views.element()).getBoundingClientRect();
  const padding = Number.parseFloat(getComputedStyle(pane).paddingInlineStart);
  expect(viewBar.left).toBeCloseTo(billControls.left + padding);
  expect(viewBar.right).toBeCloseTo(billControls.right - padding);
  const row = draftRow(el, 0)!;
  const price = row.querySelector(".row-price")!;
  expect(price.textContent?.trim()).toBe("in menu");
  expect(getComputedStyle(price).fontSize).toBe("15px");

  courseChoice.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(billChoice).toHaveAttribute("aria-checked", "true");
  const listing = order.getByRole("region", { name: "Bill", exact: true });
  await expect.element(listing.getByText(/^Sea bass/)).toBeVisible();
  await expect.element(listing.getByText(/not sent yet/)).toBeVisible();
  await expect.element(listing.getByText("€47.00", { exact: true })).toBeVisible();
  expect(pane.querySelector("[data-round-controls]")?.checkVisibility()).toBe(false);
  const dock = page.elementLocator(el.shadowRoot!.querySelector("[data-order-dock]")!);
  await expect.element(dock.getByText("€47.00", { exact: true })).toBeVisible();
  await expect.element(dock.getByRole("button", { name: "Pay €47.00", exact: true })).toBeVisible();
  await expect.element(dock.getByRole("button", { name: "Send 1", exact: true })).toBeEnabled();
  expect(el.shadowRoot!.querySelectorAll('[data-draft-action="send-all"]')).toHaveLength(1);

  el.orderId = "wo-5";
  el.bills = [...el.bills, partyBill("wo-5", 2, "47.00", { setMenus: bill })];
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  await expect.element(courses).toHaveAttribute("aria-checked", "true");
});

it.each([
  ["en-GB", "light", en],
  ["es-ES", "dark", es],
] as const)(
  "keeps the estimate notice and view switch accessible in %s",
  async (locale, theme, strings) => {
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
        .element(order.getByRole("radiogroup", { name: strings["set_menu.view_switch"] }))
        .toBeVisible();
      await expectNoA11yViolations(host);
    } finally {
      setLocale(previous);
    }
  },
);

it("keeps the bill balance below its total and the table balance above Pay on a till", async () => {
  await resizeTestWindow(1180, 800);
  const { el, host } = await mount({
    party: { ...switcherParty, outstanding: "27.00" },
    bills: [partyBill("wo-4", 1, "27.00", { setMenus: bill, total: "47.00", hasPayments: true })],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  host.style.height = "800px";
  host.style.overflowY = "auto";
  await resized(el);
  expect(el.wide).toBe(true);
  await showView(el, "order", { ifShown: true });
  const order = page.elementLocator(el);
  await userEvent.click(order.getByRole("radio", { name: "Bill", exact: true }));
  const listing = order.getByRole("region", { name: "Bill", exact: true });
  await expect.element(listing.getByText("€47.00", { exact: true })).toBeVisible();
  // One bill owes, so Still to pay is not drawn; the bill's own balance due shows in its pay section.
  expect(el.shadowRoot!.querySelector("[data-party-outstanding]")).toBeNull();
  const amount = el.shadowRoot!.querySelector("[data-bill-payments] .amount")!;
  const itemisation = el.shadowRoot!.querySelector("till-set-menu-bill-view")!;
  expect(amount.textContent?.trim()).toBe("€27.00 to pay");
  expect(amount.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    itemisation.getBoundingClientRect().bottom,
  );
  expect(el.shadowRoot!.querySelector("[data-order-amount]")).toBeNull();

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

it("disables the Bill view's Send while the New order is sending or holds nothing it can send", async () => {
  const draft = new WorkingOrderStore();
  draft.appendLines([seaBass]);
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
    draftStore: draft,
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const order = page.elementLocator(el);
  await userEvent.click(order.getByRole("radio", { name: "Bill", exact: true }));
  // One Send on the Bill view: the order foot's, counting what it sends.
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

it.each([
  ["a till", 1280, false],
  ["a handheld", 390, true],
] as const)(
  "the Bill view ends selecting on %s, leaving the selection foot's bin, Move and Send these off and keeping the foot's one Send",
  async (_, width, handheld) => {
    const draft = new WorkingOrderStore();
    draft.appendLines([seaBass]);
    const { el, host } = await mount({
      party: switcherParty,
      handheld,
      bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
      draftStore: draft,
      setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
    });
    let reported = 0;
    el.addEventListener("order-dock-resized", (event) => {
      reported = (event as CustomEvent<number>).detail;
    });
    await resizeTestWindow(width);
    host.style.width = `${width}px`;
    await resized(el);
    await showView(el, "order", { ifShown: true });
    await tickToSelect(el);
    const root = el.shadowRoot!;
    const order = page.elementLocator(el);
    const dock = () => root.querySelector<HTMLElement>("[data-order-dock]")!;
    const kept = () => dock().parentElement!.style.getPropertyValue("--order-dock-size");
    // Side by side the dock is under the order, so the rows keep no room for it; the app is still
    // told its height.
    const dockSize = () => (el.wide ? `${reported}px` : kept());
    const drawnSize = () => `${Math.ceil(dock().getBoundingClientRect().height)}px`;
    const allBar = [
      "[data-draft-move]",
      "[data-draft-remove]",
      '[data-draft-action="fire-selected"]',
    ];
    const barControls = () => allBar.filter((selector) => root.querySelector(selector) !== null);
    // The dock holds one foot and nothing else, and is exactly as tall as that foot.
    const expectDockHolds = (foot: string) => {
      const held = [...dock().children].flatMap((child) =>
        child instanceof HTMLSlotElement ? child.assignedElements({ flatten: true }) : [child],
      );
      expect(held.map((child) => child.matches(foot))).toEqual([true]);
      const height = dock().getBoundingClientRect().height;
      expect(height).toBeGreaterThan(0);
      expect(Math.abs(height - held[0]!.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
    };
    const sendOne = () => order.getByRole("button", { name: "Send 1", exact: true });
    expect(barControls()).toEqual(allBar);
    await expect.poll(dockSize).toBe(drawnSize());
    expect(kept()).toBe(el.wide ? "0px" : drawnSize());
    const withBar = dockSize();
    expectDockHolds("[data-selection-foot]");

    await userEvent.click(order.getByRole("radio", { name: "Bill", exact: true }));
    await el.updateComplete;
    expect(barControls()).toEqual([]);
    expect(root.querySelector<WtSelectingHeader>("wt-selecting-header")!.open).toBe(false);
    expect(root.querySelectorAll('[data-draft-action="send-all"]')).toHaveLength(1);
    await expect.element(sendOne()).toBeEnabled();
    await expect.poll(dockSize).toBe(drawnSize());
    expect(parseFloat(dockSize())).toBeGreaterThan(0);
    expect(withBar).not.toBe("0px");
    expectDockHolds("[data-order-foot-bar]");

    await userEvent.click(order.getByRole("radio", { name: "Courses", exact: true }));
    await el.updateComplete;
    expect(barControls()).toEqual([]);
    expect(root.querySelectorAll('[data-draft-select][aria-checked="true"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-draft-action="send-all"]')).toHaveLength(1);
    await expect.poll(dockSize).toBe(drawnSize());
    expectDockHolds("[data-order-foot-bar]");
  },
);

it("waits for the Bill rows before showing a newer total", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill })],
  });
  await showView(el, "order", { ifShown: true });
  const order = page.elementLocator(el);
  const openBill = order.getByRole("radio", { name: "Bill", exact: true });
  await userEvent.click(openBill);
  const listing = order.getByRole("region", { name: "Bill", exact: true });
  await expect.element(listing.getByText("€47.00", { exact: true })).toBeVisible();

  const savedView = el.shadowRoot!.querySelector("till-set-menu-bill-view");
  el.bills = [partyBill("wo-4", 1, "67.00", { revision: 1, setMenus: bill })];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-set-menu-bill-view")).toBe(savedView);
  expect(savedView?.shadowRoot?.querySelector("[data-comp-menu]")?.hasAttribute("disabled")).toBe(
    true,
  );
  await expect.element(listing.getByText("€47.00", { exact: true })).toBeVisible();

  el.lines = [
    { ...dailyLine("burger", 4), name: "Burger", productId: "burger", unitPriceGross: "20.00" },
  ];
  el.revision = 1;
  await el.updateComplete;
  await expect.element(listing.getByText("€67.00", { exact: true })).toBeVisible();
  await expect.element(listing.getByText("Burger", { exact: true })).toBeVisible();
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

async function savedMenuRows(status: "open" | "placed", discounts: PendingDiscountView[] = []) {
  const { el } = await mount({
    party: switcherParty,
    bills: [partyBill("wo-4", 1, "47.00", { setMenus: bill, status, discounts })],
    lines: [dailyLine("daily-1", 1), dailyLine("daily-2", 2)],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  await userEvent.click(page.elementLocator(el).getByRole("radio", { name: "Bill", exact: true }));
  const rows = el.shadowRoot!.querySelector("till-set-menu-bill-view")!;
  await rows.updateComplete;
  const seen: AdjustDetail[] = [];
  el.addEventListener("adjust", (event) => seen.push((event as CustomEvent<AdjustDetail>).detail));
  return { el, rows, seen };
}

it("comps one saved set-menu row from Bill", async () => {
  const { rows, seen } = await savedMenuRows("open");
  const menu = rows.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-disclosure"]>(
    "wt-disclosure[data-bill-menu]",
  )[1]!;
  expect(menu.open).toBe(true);
  expect(menu.querySelector("[data-cancel-line], [data-move-station]")).toBeNull();
  const comp = menu.querySelector<HTMLElement>("[data-comp-menu]")!;
  expect(comp.textContent?.trim()).toBe(en["comp.title"]);
  await userEvent.click(comp);
  expect(seen.map(({ kind, target }) => [kind, target.lineId, target.name, target.total])).toEqual([
    ["comp", "daily-2", "Daily menu 2", "14.00"],
  ]);
  expect(seen[0]!.target.setMenu, "named bare, without its count").toBe(true);
});

it("shows the Menu row without Discount… when the bill can no longer be adjusted", async () => {
  const { rows } = await savedMenuRows("placed");
  expect(rows.shadowRoot!.querySelector("wt-disclosure[data-bill-menu]")).not.toBeNull();
  expect(rows.shadowRoot!.querySelector("[data-comp-menu]")).toBeNull();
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

/** Every discount row the screen draws, in its own tree and the Bill view's. */
async function discountRows(el: TillTableOrderScreen) {
  const view = el.shadowRoot!.querySelector("till-set-menu-bill-view");
  const rows = [
    ...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
    ...(view?.shadowRoot?.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row") ?? []),
  ];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows;
}
const labelOf = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();

it("draws a set menu's discount once in Bill, under its set menu, and a gone set menu's at Bill's foot, marked", async () => {
  const { el, rows: view } = await savedMenuRows("open", [
    menuDiscount("d-menu", "daily-2"),
    menuDiscount("d-gone", null, { holds: "set_menu_gone", takes: "0.00" }),
  ]);
  const rows = await discountRows(el);

  expect(rows.map((row) => row.discount.id).sort()).toEqual(["d-gone", "d-menu"]);
  const menu = view.shadowRoot!.querySelectorAll("wt-disclosure[data-bill-menu]")[1]!;
  const under = menu.nextElementSibling as TillBillDiscountRow;
  expect(under.discount.id).toBe("d-menu");
  expect(labelOf(under)).toBe("10%");
  const gone = rows.find((row) => row.discount.id === "d-gone")!;
  expect(gone.closest("[data-bill-discounts]")).not.toBeNull();
  expect(labelOf(gone)).toBe("10% · Set menu");
  expect(gone.shadowRoot!.querySelector("[data-discount-mark]")!.textContent!.trim()).toBe(
    "No longer applies",
  );
});

it("draws a set menu's discount once in Courses, at the bill's foot by its set menu", async () => {
  const { el } = await mount({
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "47.00", {
        setMenus: bill,
        discounts: [menuDiscount("d-menu", "daily-2")],
      }),
    ],
    lines: [dailyLine("daily-1", 1), dailyLine("daily-2", 2)],
    setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
  });
  await showView(el, "order", { ifShown: true });
  const rows = await discountRows(el);

  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(rows[0]!.closest("[data-bill-discounts]")).not.toBeNull();
  expect(labelOf(rows[0]!)).toBe("10% · Daily menu");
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
    ...["till-set-menu-bill-view", "till-sent-orders", "till-basket"].flatMap((tag) =>
      [...el.shadowRoot!.querySelectorAll(tag)].map((host) => host.shadowRoot!),
    ),
  ];
  const rows = roots.flatMap((root) => [
    ...root.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ]);
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows.filter((row) => row.checkVisibility());
}

it("draws a dish's and an extra's discount once in Bill, by the dish they are on, and once in Courses", async () => {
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

  await userEvent.click(page.elementLocator(el).getByRole("radio", { name: "Bill", exact: true }));
  const view = el.shadowRoot!.querySelector("till-set-menu-bill-view")!;
  await view.updateComplete;
  const rows = await visibleDiscountRows(el);
  expect(ids(rows)).toEqual(["d-bacon", "d-burger", "d-sirloin"]);
  expect(rows.every((row) => view.shadowRoot!.contains(row))).toBe(true);
  const byId = (id: string) => rows.find((row) => row.discount.id === id)!;
  const sirloinMenu = [...view.shadowRoot!.querySelectorAll("wt-disclosure[data-bill-menu]")].find(
    (menu) => menu.textContent!.includes("Sirloin"),
  );
  expect(byId("d-sirloin").previousElementSibling).toBe(sirloinMenu);
  expect(labelOf(byId("d-sirloin"))).toBe("Discount €2.00 · Sirloin");
  const burger = [...view.shadowRoot!.querySelectorAll("[data-bill-dish]")].find((row) =>
    row.textContent!.includes("Burger"),
  );
  expect(burger!.nextElementSibling).toBe(byId("d-burger"));
  expect(labelOf(byId("d-burger"))).toBe("Discount €1.00");
  expect(labelOf(byId("d-bacon"))).toBe("Discount €0.50 · Bacon");
});

it("shows in Bill what the box's quote takes off for each discount, and whether it holds, beside the quote's Total", async () => {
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
  await userEvent.click(page.elementLocator(el).getByRole("radio", { name: "Bill", exact: true }));
  const view = el.shadowRoot!.querySelector("till-set-menu-bill-view")!;
  await vi.waitFor(() =>
    expect(view.shadowRoot!.querySelector(".total .amount")!.textContent).toBe("€18.00"),
  );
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
