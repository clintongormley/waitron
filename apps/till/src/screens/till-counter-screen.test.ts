import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNDECLARED_DIET } from "@waitron/shared";
import type { WtStepper } from "@waitron/ui";
import { commands, page, userEvent } from "vitest/browser";
import { TillShell } from "../widgets/till-shell.js";
import {
  cleanupWidgets,
  mountWidget,
  measured,
  pageAt,
  resetPage,
  servedMenus,
  showCounterMenu,
} from "../widgets/test-helpers.js";
import { lastAddedStep } from "./till-table-order-screen.test-helpers.js";
import { TillCounterScreen } from "./till-counter-screen.js";
import {
  expectCoverUnderBox,
  expectTouchOverCover,
  hitAt,
  hitAtPoint,
  inTillShell,
  isShown,
  menuClearOf,
  menuClearOutsideOf,
  menuCoverOf,
  menuSwitcherOf,
  parkTouch,
  standInDrill,
  wheelAt,
} from "../widgets/menu-cover.test-helpers.js";
import {
  menuBox,
  menuBoxIsOpen,
  menuBoxName,
  menuBoxRows,
  menuBoxTrigger,
  openMenuBox,
} from "../widgets/menu-switcher.test-helpers.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { ServiceZoneSummary, TillProduct, TillZoneMenu } from "../api/menu-api.js";
import { pendingTransfer } from "../../test/department-transfer.js";
import { line as tabLine } from "../../test/bill-pay-app.js";

const coffee: TillProduct = {
  id: "p1",
  menuId: "cat-default",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const products: TillProduct[] = [coffee];

/** Two counter zones, with Deli counter listed second. */
const deliSecond: ServiceZoneSummary[] = [
  {
    id: "downstairs",
    name: "Downstairs bar",
    departmentId: "bar",
    departmentName: "Bar",
    serviceMode: "prepay",
  },
  {
    id: "deli",
    name: "Deli counter",
    departmentId: "deli",
    departmentName: "Deli",
    serviceMode: "prepay",
  },
];

const mount = (over: Partial<TillCounterScreen> = {}) =>
  mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    products,
    menus: servedMenus(
      [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
      [],
    ),
    ...over,
  });

const body = (el: TillCounterScreen) => el;
const tender = (el: TillCounterScreen) => el.shadowRoot!.querySelector("till-tender-pay")!;
const menuBrowser = (el: TillCounterScreen) => el.shadowRoot!.querySelector("till-menu-browser")!;
const floor = (el: TillCounterScreen) =>
  el.shadowRoot!.querySelector("till-counter-floor")!.shadowRoot!;
const waitingList = (el: TillCounterScreen) => floor(el).querySelector("till-counter-waiting")!;
const heldList = (el: TillCounterScreen) => floor(el).querySelector("till-held-orders")!;
const heldOrder = {
  zoneId: "zone-counter",
  items: [],
  id: "held",
  orderNumber: 1,
  label: "Ana",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  total: "1.50",
  outstanding: "1.50",
  hasPayments: false,
  partyId: null,
  billNumber: null,
  billName: null,
  openedAt: "2026-10-16T10:00:00.000Z",
  signals: [],
};
const waitingOrder = {
  items: [],
  id: "waiting",
  orderNumber: 2,
  label: "Luis",
  status: "settled" as const,
  openedAt: "2026-10-16T10:00:00.000Z",
  settledAt: "2026-10-16T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "1.50",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};

it("dims an incoming transfer and ignores its taps until the box answers", async () => {
  const { el } = await mount({
    counterFloor: true,
    selectedServiceZoneId: "zone-counter",
    ordersUnreachable: true,
    incomingTransfers: [pendingTransfer],
  });
  const root = floor(el);
  const transfers = root.querySelector(".transfer-jobs")!;
  const button = transfers.querySelector("button")!;
  const opened: unknown[] = [];
  el.addEventListener("open-transfers", (event) => opened.push((event as CustomEvent).detail));
  expect.soft(getComputedStyle(transfers).opacity).toBe("0.55");
  expect.soft(button.getAttribute("aria-disabled")).toBe("true");
  button.click();
  expect.soft(opened).toEqual([]);

  el.ordersUnreachable = false;
  await el.updateComplete;
  await el.shadowRoot!.querySelector("till-counter-floor")!.updateComplete;
  button.click();
  expect(opened).toEqual([{ requestId: pendingTransfer.id, zoneId: "zone-counter" }]);
});

it.each([
  ["Lunch", undefined, "Lunch"],
  [null, undefined, "Tab 12"],
  ["Alex", "Patio today", "Patio today · Alex"],
])(
  "shows the incoming bill (%s) above the list and the New order foot",
  async (tabLabel, tableLabel, bill) => {
    const { el, host } = await mount({
      counterFloor: true,
      selectedServiceZoneId: "zone-counter",
      counterWaiting: [waitingOrder],
      incomingTransfers: [
        {
          ...pendingTransfer,
          createdAt: new Date(Date.now() - 150_000).toISOString(),
          summary: {
            orderNumber: 12,
            tabLabel,
            ...(tableLabel === undefined ? { counter: true as const } : { tableLabel }),
            sourceDepartmentName: "Terrace bar by the side entrance",
            destinationDepartmentName: "Restaurant",
          },
        },
      ],
    });
    host.style.inlineSize = "390px";
    const job = page.getByRole("button", { name: /from Terrace bar.* 2 min/ });
    await expect.element(job, { timeout: 2000 }).toBeVisible();
    const title = job.element().querySelector(".floor-job-title")!;
    const heading = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
    const text = document.createRange();
    text.selectNodeContents(heading);
    const firstLine = text.getClientRects()[0]!;
    expect(title.getBoundingClientRect().height).toBeGreaterThan(firstLine.height * 1.5);
    const chevron = job.element().querySelector("wt-icon")!.getBoundingClientRect();
    expect
      .soft(Math.abs(chevron.top + chevron.height / 2 - (firstLine.top + firstLine.height / 2)))
      .toBeLessThan(1.5);
    expect(job.element().querySelector("strong")?.textContent).toBe(bill);
    expect(job.element().compareDocumentPosition(waitingList(el))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(job.element().compareDocumentPosition(floor(el).querySelector(".new-order")!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  },
);

async function mountZones(serviceZones: ServiceZoneSummary[], selectedCounterZoneId: string) {
  return mountWidget<TillShell>("till-shell", {
    activeScreen: "counter",
    showCounter: true,
    counterZones: serviceZones,
    selectedCounterZoneId,
  });
}
const zoneMenu = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "[data-floor-zone-chooser]",
  )!;
const zoneTrigger = (el: TillShell) =>
  zoneMenu(el).shadowRoot!.querySelector("button[part=trigger]")!;
const zoneMenuIsOpen = (el: TillShell) =>
  zoneMenu(el).shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
async function pickZone(el: TillShell, id: string) {
  const menu = zoneMenu(el);
  await menu.updateComplete;
  await userEvent.click(zoneTrigger(el));
  await userEvent.click(menu.querySelector<HTMLElement>(`[data-floor-counter-zone="${id}"]`)!);
}
const selectedZone = (el: TillShell) =>
  zoneMenu(el).querySelector('[aria-checked="true"] wt-menu-row')?.getAttribute("label");

afterEach(cleanupWidgets);

it.each(["en", "es"] as const)(
  "an empty counter order explains disabled Pay and Send (%s)",
  async (locale) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mount({ orderFlow: "ticket_then_pay" });
      const basket = el.shadowRoot!.querySelector("till-basket")!;
      const pay = tender(el);
      await Promise.all([basket.updateComplete, pay.updateComplete]);
      expect(basket.shadowRoot!.querySelector('[role="status"]')?.textContent).toBe(
        locale === "en" ? "Basket is empty" : "La cesta está vacía",
      );
      expect(
        pay.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-foot="pay"]')!
          .disabled,
      ).toBe(true);
      expect(
        pay.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-foot="send"]')!
          .disabled,
      ).toBe(true);
    } finally {
      setLocale(previous);
    }
  },
);

it("draws the box for one counter menu on that is not chosen yet, so staff can choose it", async () => {
  const previous = currentLocale();
  try {
    setLocale("en-GB");
    const { el } = await mount({
      menuSelectionRequired: true,
      selectedMenuId: "",
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: "lunch",
        keepOpen: null,
        closedZoneName: null,
      },
    });
    await showCounterMenu(el);
    expect(menuBrowser(el)).not.toBeNull();
    expect(menuBrowser(el).menu).toBeUndefined();
    const switcher = menuBrowser(el).querySelector("till-menu-switcher")!;
    await switcher.updateComplete;
    expect(menuBoxName(switcher)).toBe("Menu");
    expect(menuBoxTrigger(switcher).getBoundingClientRect().height).toBeGreaterThan(0);
  } finally {
    setLocale(previous);
  }
});

it("keeps the first counter menu choice focused, on its own line above Search with Filter beside Search, on a handheld", async () => {
  await pageAt(390, 844);
  try {
    const menus = servedMenus(
      [
        { id: "lunch", name: "Lunch", isDefault: false, versionId: "v1" },
        { id: "drinks", name: "Drinks", isDefault: false, versionId: "v2" },
      ],
      [],
    );
    const { el } = await mount({
      menus,
      menuSelectionRequired: true,
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: "lunch",
        keepOpen: null,
        closedZoneName: null,
      },
    });
    const browser = menuBrowser(el);
    expect(browser).not.toBeNull();
    const switcher = el.shadowRoot!.querySelector("till-menu-switcher")!;
    const field = menuBox(switcher);
    const trigger = menuBoxTrigger(switcher);
    await showCounterMenu(el);
    el.addEventListener("menu-selected", (event) => {
      el.selectedMenuId = (event as CustomEvent<{ id: string }>).detail.id;
    });
    await openMenuBox(switcher);
    await userEvent.click(menuBoxRows(switcher)[0]!);
    await el.updateComplete;
    await browser.updateComplete;

    expect(field.shadowRoot!.activeElement).toBe(trigger);
    expect(browser.menu?.id).toBe("lunch");
    const search = browser.shadowRoot!.querySelector("wt-input")!;
    const filter = browser.querySelector("till-diet-filter")!;
    const pickerBox = field.getBoundingClientRect();
    const searchBox = browser
      .shadowRoot!.querySelector("[data-region=search]")!
      .getBoundingClientRect();
    expect(pickerBox.bottom).toBeLessThanOrEqual(searchBox.top);
    expect(Math.abs(pickerBox.left - searchBox.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(pickerBox.right - searchBox.right)).toBeLessThanOrEqual(1);
    const input = search.getBoundingClientRect();
    const button = filter.shadowRoot!.querySelector("[data-filter-open]")!.getBoundingClientRect();
    expect(button.width).toBe(44);
    expect(button.height).toBe(44);
    expect(Math.abs(button.top - input.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(button.bottom - input.bottom)).toBeLessThanOrEqual(1);
    expect(button.left).toBeGreaterThanOrEqual(input.right);
    expect(button.right).toBeLessThanOrEqual(searchBox.right + 1);

    el.menus = [menus[0]!];
    await el.updateComplete;
    await browser.updateComplete;
    await switcher.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("till-menu-switcher")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("till-menu-switcher")).toBe(switcher);
    expect(menuBoxName(switcher)).toBe("Lunch");
    expect(search.getBoundingClientRect().left).toBe(browser.getBoundingClientRect().left);
  } finally {
    await resetPage();
  }
});

describe("the Counter's heading", () => {
  const openService = {
    open: true,
    zoneOpen: true,
    periodName: "Lunch",
    periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
    keepOpen: null,
    closedZoneName: null,
  };
  const heading = (el: TillCounterScreen) => {
    const title = el.shadowRoot!.querySelector("#counter-title")!;
    return {
      title: title.querySelector(".order-title")?.textContent?.trim() ?? null,
      line:
        title
          .querySelector("p:not([data-service-open])")
          ?.textContent?.replace(/\s+/g, " ")
          .trim() ?? null,
      status: title.querySelector("[data-service-open]"),
    };
  };

  it.each([
    ["a name", { heldOrderNumber: 428, heldOrderName: "Lucía" }, "No. 428 · Lucía"],
    ["an empty name", { heldOrderNumber: 428, heldOrderName: "" }, "No. 428"],
    ["no name", { heldOrderNumber: 428 }, "No. 428"],
    ["a round", { heldOrderNumber: 41, heldOrderName: "Lucía", roundNumber: 41 }, "No. 41 · Lucía"],
    ["only a round number", { roundNumber: 41 }, "No. 41"],
  ])(
    "names the held order it has open, with %s",
    async (_case, over: Partial<TillCounterScreen>, title) => {
      const previous = currentLocale();
      try {
        setLocale("en-GB");
        const { el } = await mount({
          zoneName: "Downstairs bar",
          service: openService,
          ...over,
        });
        expect(heading(el)).toEqual({ title, line: "Counter · Downstairs bar", status: null });
      } finally {
        setLocale(previous);
      }
    },
  );

  it("keeps the service line for a new order", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await mount({ zoneName: "Downstairs bar", service: openService });
      const { title, line, status } = heading(el);
      expect([title, line]).toEqual([null, null]);
      expect(el.shadowRoot!.querySelector("#counter-title")?.textContent).toContain(
        "Counter · Downstairs bar",
      );
      expect(status?.textContent?.trim()).toMatch(/^Open/);
    } finally {
      setLocale(previous);
    }
  });
});

describe("closed zone ordering", () => {
  it("shows the closed area beside the menu and retained Counter basket", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "2");
      const { el } = await mount({
        store,
        zoneName: "Terrace",
        service: {
          open: true,
          zoneOpen: false,
          periodName: "Lunch",
          periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
          keepOpen: null,
          closedZoneName: null,
        },
      });
      expect(el.shadowRoot!.querySelector("[data-zone-closed]")?.textContent?.trim()).toBe(
        "Terrace is closed.",
      );
      const cards = body(el)!;
      await cards.updateComplete;
      expect(cards.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
      const switchers = el.shadowRoot!.querySelectorAll("till-menu-switcher");
      expect(switchers).toHaveLength(1);
      await switchers[0]!.updateComplete;
      expect(menuBoxName(switchers[0]!)).toBe("Carta");
      expect(cards.shadowRoot!.querySelector("till-basket")).not.toBeNull();
      expect(store.lines.map((line) => [line.product.id, line.quantity])).toEqual([["p1", "2"]]);
      el.service = {
        open: true,
        zoneOpen: true,
        periodName: "Lunch",
        periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      };
      await el.updateComplete;
      await cards.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-zone-closed]")).toBeNull();
      expect(cards.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
    } finally {
      setLocale(previous);
    }
  });
});

describe("the Counter's menu box", () => {
  it("reads No menu on above Last orders when nothing can be ordered, and is not drawn before the read", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await mount({
        menus: servedMenus(
          [{ id: "cat-default", name: "Breakfast", isDefault: true, versionId: "v1" }],
          [],
        ).map((menu) => ({ ...menu, orderable: false })),
        service: {
          open: true,
          zoneOpen: true,
          periodName: "Lunch",
          periodOccurrenceKey: "lunch",
          keepOpen: null,
          closedZoneName: null,
        },
      });
      const switchers = el.shadowRoot!.querySelectorAll("till-menu-switcher");
      expect(switchers).toHaveLength(1);
      await switchers[0]!.updateComplete;
      expect(menuBoxName(switchers[0]!)).toBe("No menu on");
      const ended = el.shadowRoot!.querySelector("[data-last-orders-ended]")!;
      expect(
        switchers[0]!.compareDocumentPosition(ended) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      el.service = {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      };
      await el.updateComplete;
      expect(el.shadowRoot!.querySelectorAll("till-menu-switcher")).toHaveLength(1);
      expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();

      el.service = null;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-menu-switcher")).toBeNull();
    } finally {
      setLocale(previous);
    }
  });
});

describe("the Counter's menu cover", () => {
  const service = {
    open: true,
    zoneOpen: true,
    periodName: "Lunch",
    periodOccurrenceKey: "lunch",
    keepOpen: null,
    closedZoneName: null,
  };

  /** The bottom of `host`'s padding box: where what a scrolling box shows ends. */
  const shownBottom = (host: HTMLElement) =>
    host.getBoundingClientRect().top + host.clientTop + host.clientHeight;

  async function opened(place: (host: HTMLElement) => void = standInDrill) {
    await pageAt(1280, 800);
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mount({ store, takesCash: true, service });
    place(host);
    await el.updateComplete;
    const pay = tender(el);
    await pay.updateComplete;
    const button = pay.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!;
    button.scrollIntoView({ block: "nearest" });
    const switcher = menuSwitcherOf(el);
    expect(isShown(menuCoverOf(el))).toBe(false);
    await openMenuBox(switcher);
    await el.updateComplete;
    return { el, switcher, button };
  }

  afterEach(async () => {
    await parkTouch();
    await resetPage();
  });

  /** Eighty dishes on the one menu, so the menu runs past what the screen shows of it. */
  function longMenu() {
    const tapas = Array.from({ length: 80 }, (_, n) => ({
      ...coffee,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    return {
      products: tapas,
      menus: servedMenus(
        [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
        tapas.map((tapa) => ({ id: tapa.menuItemId, menuId: "cat-default", productId: tapa.id })),
      ),
    };
  }

  it("dims the menu column from 6 under the box to the foot of what the window shows of it, and nothing beside it", async () => {
    const { el, button } = await opened();
    const column = el.shadowRoot!.querySelector("[data-menu-area]")!;
    const cell = el.shadowRoot!.querySelector<HTMLElement>(".menu-cell")!;
    expect(menuCoverOf(el)!.parentElement).toBe(column.parentElement);
    expect(column.getBoundingClientRect().bottom).toBeLessThan(shownBottom(cell));
    expectCoverUnderBox(el, column, Math.min(shownBottom(cell), window.innerHeight));
    expect(hitAt(button)).toBe(menuClearOf(el));
    expect(getComputedStyle(menuClearOf(el)!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("stops at the window's foot when the screen runs on past it", async () => {
    const { el } = await opened((host) => {
      host.style.height = "1200px";
    });
    const column = el.shadowRoot!.querySelector("[data-menu-area]")!;
    const cell = el.shadowRoot!.querySelector(".menu-cell")!;
    expect(cell.getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight);
    expectCoverUnderBox(el, column, document.documentElement.clientHeight);
  });

  it("on a phone, removing the last added counter item offers Undo in the menu", async () => {
    await pageAt(390, 844);
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mount({ store, service });
    await showCounterMenu(el);
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("[data-menu-sheet]")!;
    await userEvent.click(await lastAddedStep(sheet, -1));
    expect(store.lineCount).toBe(0);
    const offer = sheet.querySelector("[data-undo-bar]");
    expect(offer?.getAttribute("message")).toBe("Café removed");
    await userEvent.click(offer!.querySelector<HTMLButtonElement>("[data-undo]")!);
    expect(store.lines.map(({ product, quantity }) => [product.id, quantity])).toEqual([
      ["p1", "1"],
    ]);
    expect(sheet.querySelector("[data-undo-bar]")).toBeNull();
  });

  it("closing the counter menu ends its Undo offer before the menu is reopened", async () => {
    await pageAt(390, 844);
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mount({ store, service });
    await showCounterMenu(el);
    const sheet = el.shadowRoot!.querySelector("[data-menu-sheet]")!;
    await userEvent.click(await lastAddedStep(sheet, -1));
    expect(sheet.querySelector("[data-undo-bar]")).not.toBeNull();
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-menu-foot]")!);
    await showCounterMenu(el);
    expect(sheet.checkVisibility()).toBe(true);
    expect(sheet.querySelector("[data-undo-bar]")).toBeNull();
  });

  it("at phone width, where the menu rises as a sheet over the basket, dims the sheet only", async () => {
    await pageAt(390, 844);
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mount({ store, takesCash: true, service });
    const pay = tender(el);
    await pay.updateComplete;
    await userEvent.click(pay.shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!);
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet]")!;
    expect(sheet.matches("[data-menu-area]")).toBe(true);
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".basket-cell")!.closest("[inert]")).not.toBeNull();
    expectCoverUnderBox(el, sheet, sheet.getBoundingClientRect().bottom);
  });

  it("in the till's shell, dims the menu column to the foot of what the shell shows of the screen", async () => {
    await pageAt(1280, 800);
    const el = document.createElement("till-counter-screen") as TillCounterScreen;
    Object.assign(el, {
      store: new WorkingOrderStore(),
      products,
      menus: servedMenus(
        [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
        [],
      ),
      service,
    });
    const { shell } = await inTillShell(el);
    await el.updateComplete;
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    const body = el.assignedSlot!.parentElement!;
    const column = el.shadowRoot!.querySelector("[data-menu-area]")!;
    expect(shell.shadowRoot!.contains(body)).toBe(true);
    expectCoverUnderBox(el, column, Math.min(shownBottom(body), window.innerHeight));
  });

  it("a tap on Pay while the panel is open only closes the panel", async () => {
    const { el, switcher, button } = await opened();
    const asked: string[] = [];
    for (const type of ["counter-bill-pay", "check-before-tender"])
      el.addEventListener(type, () => asked.push(type));
    await userEvent.click(button, { force: true });
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOf(el))).toBe(false));
    expect(isShown(menuCoverOf(el))).toBe(false);
    await el.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(asked).toEqual([]);
    // With the panel closed, the same tap reaches Pay.
    await userEvent.click(button);
    await vi.waitFor(() => expect(asked).not.toEqual([]));
  });

  it("in the till's shell, a tap on the bottom zone button while the panel is open only closes the panel", async () => {
    await pageAt(1280, 800);
    const el = document.createElement("till-counter-screen") as TillCounterScreen;
    Object.assign(el, {
      store: new WorkingOrderStore(),
      products,
      menus: servedMenus(
        [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
        [],
      ),
      service,
    });
    // As the app's page holds the shell: in the page's flow, inside its 24 px padding at both ends
    // of this 800 px viewport, clipping nothing the shell raises over that padding.
    const { shell, notice, host } = await inTillShell(el, "", { height: 752 });
    Object.assign(host.style, { position: "static", overflowY: "visible" });
    const trigger = zoneTrigger(shell);
    await el.updateComplete;
    expect(hitAt(notice), "the notice, before the panel opens").toBe(notice);
    const switcher = menuSwitcherOf(el);
    await openMenuBox(switcher);
    await el.updateComplete;
    expect(hitAt(notice)).toBe(menuClearOutsideOf(el));
    expect(hitAt(trigger)).toBe(menuClearOutsideOf(el));
    await commands.mouseDownOn("[data-floor-zone-chooser] button[part=trigger]");
    await commands.mouseUp();
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOutsideOf(el))).toBe(false));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(zoneMenuIsOpen(shell)).toBe(false);
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(zoneMenuIsOpen(shell)).toBe(true));
  });

  it("a wheel turned over the cover closes the panel and scrolls the menu", async () => {
    await pageAt(1280, 800);
    const { el, host } = await mount({ ...longMenu(), service });
    standInDrill(host);
    await el.updateComplete;
    const cell = el.shadowRoot!.querySelector<HTMLElement>(".menu-cell")!;
    await vi.waitFor(() => expect(cell.scrollHeight).toBeGreaterThan(cell.clientHeight));
    const switcher = menuSwitcherOf(el);
    await openMenuBox(switcher);
    await el.updateComplete;
    const cover = menuCoverOf(el)!;
    expect(hitAt(cover)).toBe(cover);
    const before = cell.scrollTop;
    await userEvent.wheel(cover, { delta: { y: 200 } });
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(cover)).toBe(false));
    await vi.waitFor(() => expect(cell.scrollTop).toBeGreaterThan(before));
  });

  it("a touch on the cover closes the panel, and a swipe over it scrolls the menu column too", async () => {
    await pageAt(1280, 800);
    const { el, host } = await mount({ ...longMenu(), service });
    standInDrill(host);
    await el.updateComplete;
    const cell = el.shadowRoot!.querySelector<HTMLElement>(".menu-cell")!;
    await vi.waitFor(() => expect(cell.scrollHeight).toBeGreaterThan(cell.clientHeight));
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    await expectTouchOverCover(el, cell);
  });

  it("at phone width, a touch on the cover closes the panel, and a swipe over it scrolls the sheet too", async () => {
    await pageAt(390, 844);
    const menu = longMenu();
    const store = new WorkingOrderStore();
    store.addProduct(menu.products[0]!, "1");
    const { el } = await mount({ ...menu, store, takesCash: true, service });
    const pay = tender(el);
    await pay.updateComplete;
    await userEvent.click(pay.shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!);
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet]")!;
    await Promise.all(sheet.getAnimations().map((rise) => rise.finished));
    const body = sheet.shadowRoot!.querySelector<HTMLElement>(".body")!;
    await vi.waitFor(() => expect(body.scrollHeight).toBeGreaterThan(body.clientHeight));
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    await expectTouchOverCover(el, body);
  });

  /** A basket longer than its cell, with the menu box's panel open, and a spot at the middle of
   * the basket's cell. */
  async function longBasketOpened() {
    await pageAt(1280, 800);
    const menu = longMenu();
    const store = new WorkingOrderStore();
    for (const product of menu.products.slice(0, 30)) store.addProduct(product, "1");
    const { el, host } = await mount({ ...menu, store, takesCash: true, service });
    standInDrill(host);
    await el.updateComplete;
    const basket = el.shadowRoot!.querySelector<HTMLElement>(".basket-cell")!;
    await vi.waitFor(() => expect(basket.scrollHeight).toBeGreaterThan(basket.clientHeight));
    // The basket brings its last row into view by itself; let that finish, then go back to the top.
    for (let still = 0, last = -1; still < 10; last = basket.scrollTop) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = basket.scrollTop === last ? still + 1 : 0;
    }
    basket.scrollTop = 0;
    const switcher = menuSwitcherOf(el);
    await openMenuBox(switcher);
    await el.updateComplete;
    const at = basket.getBoundingClientRect();
    // Near the start edge: over a dish's name a swipe does not scroll the basket even with the
    // panel closed.
    const spot = new DOMRect(at.left + at.width / 10 - 10, at.top + at.height / 2 - 10, 20, 20);
    expect(hitAtPoint(spot.x + 10, spot.y + 10)).toBe(menuClearOf(el));
    const cell = el.shadowRoot!.querySelector<HTMLElement>(".menu-cell")!;
    expect(cell.scrollHeight).toBeGreaterThan(cell.clientHeight);
    return { el, basket, cell, switcher, spot };
  }

  it("a wheel turned over the basket while the panel is open closes the panel and scrolls the basket", async () => {
    const { el, basket, cell, switcher, spot } = await longBasketOpened();
    const [before, cellAt] = [basket.scrollTop, cell.scrollTop];
    await wheelAt(spot, 200);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(menuClearOf(el))).toBe(false));
    expect(basket.scrollTop).toBeGreaterThan(before);
    expect(cell.scrollTop).toBe(cellAt);
  });

  it("a wheel turned over Pay while the panel is open closes the panel and scrolls nothing", async () => {
    const { el, basket, cell, switcher } = await longBasketOpened();
    const pay = tender(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!;
    expect(hitAt(pay)).toBe(menuClearOf(el));
    const [basketAt, cellAt] = [basket.scrollTop, cell.scrollTop];
    await wheelAt(pay.getBoundingClientRect(), 200);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    expect([basket.scrollTop, cell.scrollTop]).toEqual([basketAt, cellAt]);
  });

  it("a touch on the basket while the panel is open only closes the panel, and a swipe there scrolls the basket", async () => {
    const { el, basket, cell, spot } = await longBasketOpened();
    const cellAt = cell.scrollTop;
    await expectTouchOverCover(el, basket, { layer: menuClearOf(el)!, spot });
    expect(cell.scrollTop).toBe(cellAt);
  });

  it("a wheel turned over the cover of a menu that fits closes the panel", async () => {
    const { el, switcher } = await opened();
    const cell = el.shadowRoot!.querySelector<HTMLElement>(".menu-cell")!;
    expect(cell.scrollHeight).toBeLessThanOrEqual(cell.clientHeight);
    const cover = menuCoverOf(el)!;
    expect(hitAt(cover)).toBe(cover);
    await userEvent.wheel(cover, { delta: { y: 200 } });
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await vi.waitFor(() => expect(isShown(cover)).toBe(false));
  });

  it("in the till's shell, showing and leaving the floor while the panel is open takes the cover and clear layers away", async () => {
    await pageAt(1280, 800);
    const el = document.createElement("till-counter-screen") as TillCounterScreen;
    Object.assign(el, {
      store: new WorkingOrderStore(),
      products,
      menus: servedMenus(
        [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
        [],
      ),
      service,
      selectedServiceZoneId: "zone-counter",
    });
    const { shell } = await inTillShell(el);
    const trigger = zoneTrigger(shell);
    await el.updateComplete;
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(isShown(menuClearOutsideOf(el))).toBe(true);
    el.counterFloor = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-counter-floor")).not.toBeNull();
    el.counterFloor = false;
    await el.updateComplete;
    expect(isShown(menuCoverOf(el))).toBe(false);
    expect(isShown(menuClearOf(el))).toBe(false);
    expect(isShown(menuClearOutsideOf(el))).toBe(false);
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(zoneMenuIsOpen(shell)).toBe(true));
  });
});

describe("till-counter-screen", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-counter-screen")).toBe(TillCounterScreen);
  });

  it("the bottom bar shows the effective zone and emits explicit list selections", async () => {
    const { el } = await mountZones(deliSecond, "deli");
    const seen: string[] = [];
    el.addEventListener("counter-zone-selected", (event) =>
      seen.push((event as CustomEvent<{ zoneId: string }>).detail.zoneId),
    );
    expect(zoneMenu(el).textContent).toContain("Deli counter");
    expect(selectedZone(el)).toBe("Deli counter");
    await pickZone(el, "downstairs");
    await pickZone(el, "deli");
    expect(seen).toEqual(["downstairs", "deli"]);
  });

  it("the zone chooser lists the profile's counter choices in order and emits one pick", async () => {
    const { el } = await mountZones(deliSecond, "deli");
    const seen: string[] = [];
    el.addEventListener("counter-zone-selected", (event) =>
      seen.push((event as CustomEvent<{ zoneId: string }>).detail.zoneId),
    );
    expect(
      [...zoneMenu(el).querySelectorAll("[data-floor-counter-zone]")].map((row) => [
        row.getAttribute("data-floor-counter-zone"),
        row.querySelector("wt-menu-row")?.getAttribute("label"),
      ]),
    ).toEqual([
      ["downstairs", "Downstairs bar"],
      ["deli", "Deli counter"],
    ]);
    await pickZone(el, "downstairs");
    expect(seen).toEqual(["downstairs"]);
  });

  it("shows the chosen zone on first render when it is not the first listed", async () => {
    const { el } = await mountZones(deliSecond, "deli");
    expect(zoneMenu(el).querySelector('[slot="trigger"]')!.textContent).toContain("Deli counter");
    expect(selectedZone(el)).toBe("Deli counter");
  });

  it("follows the chosen zone when the app switches it after a pick", async () => {
    const { el } = await mountZones(deliSecond, "deli");
    await pickZone(el, "downstairs");
    el.selectedCounterZoneId = "downstairs";
    await el.updateComplete;
    expect(selectedZone(el)).toBe("Downstairs bar");
    el.selectedCounterZoneId = "deli";
    await el.updateComplete;
    expect(selectedZone(el)).toBe("Deli counter");
  });

  it("shows the zone the app kept on the next render after a refused pick", async () => {
    const { el } = await mountZones(deliSecond, "deli");
    await pickZone(el, "downstairs");
    el.operatorName = "Luis";
    await el.updateComplete;
    expect(selectedZone(el)).toBe("Deli counter");
  });

  it("leaves zone changes to the bottom bar while the basket has lines", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mount({ store, serviceZones: deliSecond, selectedServiceZoneId: "deli" });
    expect(el.shadowRoot!.querySelector('wt-combobox[name="service-zone"]')).toBeNull();
    expect(el.shadowRoot!.querySelector(".service-zone-refresh")).toBeNull();
    expect(el.selectedServiceZoneId).toBe("deli");
    expect(store.lines.map((line) => [line.product.id, line.quantity])).toEqual([["p1", "1"]]);
  });

  it("adds repeated menu taps to one basket row", async () => {
    const dish = { ...coffee, productId: coffee.id, menuItemId: "mi-coffee", menuVersionId: "v1" };
    const { el } = await mount({
      products: [dish],
      menus: servedMenus(
        [{ id: "cat-default", name: "Drinks", isDefault: true, versionId: "v1" }],
        [{ id: dish.menuItemId, menuId: "cat-default", productId: dish.id }],
        { shortcuts: true },
      ),
    });
    await showCounterMenu(el);
    const browser = menuBrowser(el);
    await browser.updateComplete;
    const tile = browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!;
    await userEvent.click(tile);
    await userEvent.click(tile);
    expect(el.store.lines.map((line) => line.quantity)).toEqual(["2"]);
  });

  it("raises only matching unsent portions on a reopened Counter order", async () => {
    const product = {
      ...coffee,
      productId: coffee.id,
      menuItemId: "mi-coffee",
      menuVersionId: "v1",
    };
    const store = new WorkingOrderStore();
    const cup = { product, quantity: "1" };
    store.loadFrom("parked", [
      { ...cup, workingOrderLineId: "sent" },
      { ...cup, workingOrderLineId: "unread" },
      { ...cup, product: { ...product, menuVersionId: "older" }, workingOrderLineId: "old" },
      { ...cup, workingOrderLineId: "oat", options: [{ listId: "milk", labelId: "oat" }] },
      { ...cup, workingOrderLineId: "noted", note: "Cold" },
      { product, quantity: "2", workingOrderLineId: "first", portionLineIds: ["first", "second"] },
    ]);
    const { el } = await mount({
      store,
      products: [product],
      menus: servedMenus(
        [{ id: "cat-default", name: "Drinks", isDefault: true, versionId: "v1" }],
        [{ id: product.menuItemId, menuId: "cat-default", productId: product.id }],
        { shortcuts: true },
      ),
      storedLines: {
        orderId: "parked",
        revision: 0,
        lines: [
          tabLine({ id: "sent" }),
          ...["old", "oat", "noted", "first", "second"].map((id, i) =>
            tabLine({ id, lineNo: i + 2, sentAt: null, firedAt: null, state: null }),
          ),
        ],
      },
    });
    await showCounterMenu(el);
    const browser = menuBrowser(el);
    await browser.updateComplete;
    await userEvent.click(browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!);
    expect(store.lines.map((line) => line.quantity)).toEqual(["1", "1", "1", "1", "1", "3"]);
    expect(store.lines[5]!.portionLineIds).toEqual(["first", "second"]);

    el.roundNumber = 7;
    await el.updateComplete;
    await browser.updateComplete;
    await userEvent.click(browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!);
    expect(store.lines).toHaveLength(7);
    expect(store.lines[6]!.workingOrderLineId).toBeUndefined();
  });

  it("opens a dish for quantity, Options and Note and removes it with the bin", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mount({ store });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const row = basket.shadowRoot!.querySelector<HTMLButtonElement>("[data-draft-row]");
    expect(row).toBeVisible();
    await userEvent.click(row!);
    const controls = basket.querySelector("[data-draft-open]")!;
    const stepper = controls.querySelector("wt-stepper")!;
    expect(stepper.value).toBe(2);
    expect(controls.querySelector("[data-draft-open-options]")).toBeVisible();
    expect(controls.querySelector("[data-draft-open-note]")).toBeVisible();

    await stepper.updateComplete;
    await userEvent.click(stepper.shadowRoot!.querySelector("button")!);
    expect(el.store.lines[0]!.quantity).toBe("1");
    await userEvent.click(
      controls.querySelector("wt-stepper")!.shadowRoot!.querySelector("button")!,
    );
    expect(el.store.lines).toHaveLength(0);
  });

  it.each([false, true])(
    "unfolds and folds an editable Counter row (parked %s)",
    async (parked) => {
      const product = { ...coffee, menuItemId: "offer-coffee" };
      const store = new WorkingOrderStore();
      const savedIds = parked ? ["cup-one", "cup-two"] : undefined;
      if (savedIds === undefined) store.addProduct(product, "2");
      else
        store.loadFrom("parked", [
          { product, quantity: "2", workingOrderLineId: savedIds[0], portionLineIds: savedIds },
        ]);
      const { el } = await mount({ store });
      const basket = el.shadowRoot!.querySelector("till-basket")!;
      const split = basket.querySelector<HTMLElement>("[data-split-draft-line]");
      expect(split).toBeVisible();
      await userEvent.click(split!);
      expect(
        store.lines.map((line) => [line.quantity, line.workingOrderLineId, line.portionLineIds]),
      ).toEqual([
        ["1", savedIds?.[0], undefined],
        ["1", savedIds?.[1], undefined],
      ]);
      expect(store.total).toBe("3.00");
      await basket.updateComplete;
      expect(basket.shadowRoot!.querySelectorAll("[data-draft-row]")).toHaveLength(2);
      const fold = basket.querySelector<HTMLElement>("[data-fold-draft-family]");
      expect(fold).toBeVisible();
      await userEvent.click(fold!);
      expect(
        store.lines.map((line) => [line.quantity, line.workingOrderLineId, line.portionLineIds]),
      ).toEqual([["2", savedIds?.[0], savedIds]]);
      expect(store.total).toBe("3.00");
      if (parked) {
        await userEvent.click(basket.querySelector<HTMLElement>("[data-split-draft-line]")!);
        store.setLineQuantity(0, "2");
        await el.updateComplete;
        expect(basket.querySelector("[data-fold-draft-family]")).toBeNull();
        store.foldSplitFamily(store.lines[0]!);
        expect(store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
          ["cup-one", "2"],
          ["cup-two", "1"],
        ]);
      }
    },
  );

  it("folds two matching Counter portions and keeps the edited cup separate", async () => {
    const product = { ...coffee, menuItemId: "offer-coffee" };
    const store = new WorkingOrderStore();
    store.addProduct(product, "3");
    const { el } = await mount({ store });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await userEvent.click(basket.querySelector<HTMLElement>("[data-split-draft-line]")!);
    store.lines[1]!.note = "With milk";
    el.requestUpdate();
    await el.updateComplete;
    const fold = basket.querySelector<HTMLElement>("[data-fold-draft-family]");
    expect(fold).toBeVisible();
    expect(fold?.dataset.draftFamilyMembers).toBe("0,2");
    await basket.updateComplete;
    expect(
      [...basket.shadowRoot!.querySelectorAll("[data-draft-row]")].map((row) =>
        row.getAttribute("data-draft-row"),
      ),
    ).toEqual(["0", "2", "1"]);
    await userEvent.click(fold!);
    expect(store.lines.map(({ quantity, note }) => [quantity, note])).toEqual([
      ["2", undefined],
      ["1", "With milk"],
    ]);
    expect(store.setLineDetails(1, { quantity: "1", note: "", selection: {} })).toBe(true);
    await el.updateComplete;
    expect(basket.querySelector("[data-fold-draft-family]")).toBeNull();
    expect(store.lines.map(({ quantity, note }) => [quantity, note])).toEqual([
      ["2", undefined],
      ["1", undefined],
    ]);
  });

  it.each([
    [390, undefined],
    [1280, undefined],
    [390, 41],
  ])(
    "keeps a Counter fold's details and alignment at %i px (round %s)",
    async (width, roundNumber) => {
      await pageAt(width, 844);
      const product = { ...coffee, menuItemId: "offer-coffee" };
      const store = new WorkingOrderStore();
      store.addProduct(product, "2");
      store.setLineDetails(0, {
        quantity: "2",
        note: "No sugar",
        selection: {
          extras: [
            { listId: "extras", productId: "shot", name: "Shot", price: "0.50", quantity: 2 },
          ],
          optionSnapshots: [
            {
              listName: { en: "Milk" },
              listCustomerName: null,
              listKitchenName: "Milk",
              labelName: {},
              labelCustomerName: null,
              labelKitchenName: "Standard",
            },
          ],
        },
      });
      const { el } = await mount({ store, roundNumber });
      const basket = el.shadowRoot!.querySelector("till-basket")!;
      const row = basket.shadowRoot!.querySelector("[data-draft-row]")!;
      const starts = (header: Element) =>
        [".row-qty", ".row-name"].map(
          (selector) => header.querySelector(selector)!.getBoundingClientRect().left,
        );
      const details = (header: Element) => {
        const detail = header.querySelector(".row-more")!.cloneNode(true) as Element;
        detail.querySelector(".visually-hidden")?.remove();
        return detail.textContent!.trim();
      };
      const closedPosition = starts(row);
      expect.soft(details(row)).toBe("2 × Shot · No sugar");
      expect.soft(row).toHaveAccessibleName(/Note for the kitchen: No sugar/);
      expect(row.querySelector(".row-note")).toBeNull();

      await userEvent.click(basket.querySelector<HTMLElement>("[data-split-draft-line]")!);
      const heading = basket.querySelector("[data-fold-draft-family]")!;
      expect(details(heading)).toBe("2 × Shot · No sugar");
      expect(starts(heading)).toEqual(closedPosition);
      const portions = basket.shadowRoot!.querySelectorAll("[data-draft-portion]");
      expect(portions).toHaveLength(2);
      for (const portion of portions) {
        expect(starts(portion)).toEqual(closedPosition.map((start) => start + 24));
      }
      expect(portions[0]!.querySelector(".row-note")).toHaveTextContent("No sugar");
    },
  );

  it("keeps a saved group with just one id together", async () => {
    const product = { ...coffee, menuItemId: "offer-coffee" };
    const store = new WorkingOrderStore();
    store.loadFrom("parked", [{ product, quantity: "3", workingOrderLineId: "cup-one" }]);
    const { el } = await mount({ store });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    expect(basket.querySelector("[data-split-draft-line]")).toBeNull();
    store.splitLine(0);
    expect(store.lines.map((line) => [line.workingOrderLineId, line.quantity])).toEqual([
      ["cup-one", "3"],
    ]);
  });

  it("marks a placed collect dish sent without offering dish edits or Send", async () => {
    const store = new WorkingOrderStore();
    const tea = { ...coffee, id: "tea", name: "Tea" };
    store.loadFrom("placed", [
      { product: coffee, quantity: "1", workingOrderLineId: "coffee" },
      { product: tea, quantity: "1", workingOrderLineId: "tea" },
    ]);
    const { el } = await mount({
      store,
      stage: "collect",
      orderFlow: "ticket_then_pay",
      paymentWindow: true,
      nutritionLines: {
        orderId: "placed",
        revision: 0,
        lines: [
          tabLine({ id: "coffee", name: coffee.name }),
          tabLine({ id: "tea", name: tea.name }),
        ],
      },
    });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const sent = basket.shadowRoot!.querySelectorAll("[data-counter-sent]");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.textContent).toContain("Sent");
    expect(basket.shadowRoot!.querySelectorAll("[data-draft-row]")).toHaveLength(2);
    expect(basket.shadowRoot!.querySelector("wt-stepper, .remove")).toBeNull();
    const pay = tender(el);
    await pay.updateComplete;
    expect(pay.shadowRoot!.querySelector('[data-foot="send"]')).toBeNull();
  });

  it("renders the fixed menu, basket and tender controls", async () => {
    const { el } = await mount();
    const grid = body(el)!;
    expect(grid).not.toBeNull();
    await grid.updateComplete;
    expect(grid.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
    expect(grid.shadowRoot!.querySelector("till-basket")).not.toBeNull();
    expect(grid.shadowRoot!.querySelector("till-tender-pay")).not.toBeNull();
  });

  it("renders its fixed sale body without an authored layout", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("till-card-grid")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-basket")).not.toBeNull();
  });

  it("renders the fixed sale body without legacy region containers", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector(".sale-grid")).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".region-main")).toBeNull();
    expect(el.shadowRoot!.querySelector(".region-aside")).toBeNull();
    expect(el.shadowRoot!.querySelector(".grid-body")).not.toBeNull();
  });

  it("passes held orders to the rendered list", async () => {
    const heldOrders = [
      {
        items: [],
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
        total: "3.00",
        outstanding: "3.00",
        hasPayments: false,
        partyId: null,
        billNumber: null,
        billName: null,
        openedAt: "2026-08-05T10:00:00.000Z",
        signals: [],
        zoneId: "zone-counter",
      },
    ];
    const { el } = await mount({
      heldOrders,
      counterFloor: true,
      selectedServiceZoneId: "zone-counter",
    });
    expect(heldList(el).orders).toEqual(heldOrders);
  });

  it("passes the floor tables to held orders for Move to table", async () => {
    const tables = [{ id: "t9", label: "Table 9", today: null, zoneId: null, party: null }];
    const { el } = await mount({
      tables,
      heldOrders: [heldOrder],
      counterFloor: true,
      selectedServiceZoneId: "zone-counter",
    } as never);
    expect(heldList(el).tables).toBe(tables);
  });

  it("coordinates menu, basket and payment through the same store", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mount({ store });
    for (const tag of ["till-menu-browser", "till-basket", "till-tender-pay"])
      expect(
        (el.shadowRoot!.querySelector(tag) as HTMLElement & { store: WorkingOrderStore }).store,
      ).toBe(store);
  });

  it("passes provider, tips and card outcome to payment controls", async () => {
    const { el } = await mount({
      cardProvider: "stripe_on_device",
      tipsEnabled: true,
      cardOutcome: { outcome: "declined" },
    });
    const grid = tender(el);
    expect(grid.cardProvider).toBe("stripe_on_device");
    expect(grid.tipsEnabled).toBe(true);
    expect(grid.cardOutcome).toEqual({ outcome: "declined" });
  });

  it("passes the attempt count to payment controls", async () => {
    const { el } = await mount({ cardAttemptsOver: 3 });
    expect(tender(el).cardAttemptsOver).toBe(3);
  });

  it("passes canMoveStation to Waiting, off by default", async () => {
    expect(
      waitingList(
        (
          await mount({
            canMoveStation: true,
            counterWaiting: [waitingOrder],
            counterFloor: true,
            selectedServiceZoneId: "zone-counter",
          })
        ).el,
      ).canMoveStation,
    ).toBe(true);
    expect(
      waitingList(
        (
          await mount({
            counterWaiting: [waitingOrder],
            counterFloor: true,
            selectedServiceZoneId: "zone-counter",
          })
        ).el,
      ).canMoveStation,
    ).toBe(false);
  });

  it("defaults cardProvider 'none'/tipsEnabled false, reproducing the #62 manual path unchanged", async () => {
    const { el } = await mount();
    const grid = tender(el);
    expect(grid.cardProvider).toBe("none");
    expect(grid.tipsEnabled).toBe(false);
    expect(grid.cardOutcome).toBeUndefined();
  });

  it("passes the shown products to the menu browser", async () => {
    const { el } = await mount();
    expect(menuBrowser(el).products).toEqual(products);
  });

  const veganDish: TillProduct = {
    ...coffee,
    id: "vegan",
    name: "Ensalada",
    customerName: { es: "Ensalada para el cliente" },
    diet: UNDECLARED_DIET,
    dietaryDeclarations: ["vegan"],
  };
  const meatDish: TillProduct = {
    ...coffee,
    id: "meat",
    name: "Chuleta",
    customerName: { es: "Chuleta para el cliente" },
    diet: UNDECLARED_DIET,
    dietaryDeclarations: ["no_fish"],
  };

  it("offers Filter without a published diet so allergen exclusions stay reachable", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("till-diet-filter")).not.toBeNull();
  });

  it("shows the diet filter when some product carries a diet, and narrows the grid to the picked lens", async () => {
    const { el } = await mount({ products: [veganDish, meatDish] });
    await showCounterMenu(el);
    const filter = el.shadowRoot!.querySelector("till-diet-filter")!;
    expect(filter).not.toBeNull();
    // Both dishes are shown before a lens is selected.
    expect(
      menuBrowser(el)
        .products.map((p) => p.id)
        .sort(),
    ).toEqual(["meat", "vegan"]);
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>("[data-filter-open]")!);
    await filter.updateComplete;
    await userEvent.click(
      filter.shadowRoot!.querySelector<HTMLElement>('[data-test="diet-filter-vegan"]')!,
    );
    await el.updateComplete;
    await body(el)!.updateComplete;
    const browser = body(el)!.shadowRoot!.querySelector<HTMLElement & { products: TillProduct[] }>(
      "till-menu-browser",
    )!;
    expect(browser.products.map((p) => p.id)).toEqual(["vegan"]);
  });

  it("passes menus, selected menu and diet lens to their rendered controls", async () => {
    const menus: TillZoneMenu[] = servedMenus(
      [{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }],
      [],
    );
    const { el } = await mount({
      menus,
      selectedMenuId: "lunch",
      selectedFilters: { diets: ["vegan"], exclude: {} },
    });
    expect(menuBrowser(el).menus).toBe(menus);
    expect(menuBrowser(el).menu!.id).toBe("lunch");
    expect(el.shadowRoot!.querySelector("till-diet-filter")!.selected).toEqual({
      diets: ["vegan"],
      exclude: {},
    });
    expect(menuBrowser(el).products).toEqual([]);
  });

  it("keeps the sale body without a retired Allergens control", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("wt-button.allergens")).toBeNull();
    expect(el.shadowRoot!.querySelector(".body")).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".sale-grid")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-allergen-screen")).toBeNull();
  });
});

it("lets a held-order retrieve event reach the fixed Counter host", async () => {
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    heldOrders: [{ ...heldOrder, id: "wo-2" }],
    counterFloor: true,
    selectedServiceZoneId: "zone-counter",
  });
  let captured: CustomEvent<{ id: string }> | undefined;
  el.addEventListener(
    "retrieve-order",
    (event) => (captured = event as CustomEvent<{ id: string }>),
  );
  await userEvent.click(heldList(el).shadowRoot!.querySelector("button.summary")!);
  expect(captured?.composed).toBe(true);
  expect(captured?.bubbles).toBe(true);
  expect(captured?.detail).toEqual({ id: "wo-2" });
});

const retirementLooks = (["en-GB", "es-ES"] as const).flatMap((locale) =>
  (["light", "dark"] as const).flatMap((theme) =>
    [390, 1280].map((width) => ({ locale, theme, width })),
  ),
);
it.each(retirementLooks)(
  "A182 LOOK fixed Counter actions $locale $theme $width",
  async ({ locale, theme, width }) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      await page.viewport(width, 900);
      for (const state of ["cash", "card", "collect", "pay-rest", "busy"] as const) {
        const store = new WorkingOrderStore();
        store.addProduct(coffee, "2");
        const { el, host } = await mountWidget<TillCounterScreen>(
          "till-counter-screen",
          {
            store,
            products,
            menus: servedMenus(
              [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
              [],
            ),
            service: {
              open: true,
              zoneOpen: true,
              periodName: null,
              periodOccurrenceKey: null,
              keepOpen: null,
              closedZoneName: null,
            },
            takesCash: true,
            stage: state === "collect" ? "collect" : "order",
            payRest: state === "pay-rest" ? "1.50" : null,
            busy: state === "busy",
          },
          theme,
        );
        const pay = tender(el);
        await pay.updateComplete;
        if (state === "cash" || state === "card") {
          const button = pay.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!;
          expect(button).not.toBeNull();
          await userEvent.click(button);
          await pay.updateComplete;
          expect(pay.shadowRoot!.querySelector(".pay-card")).toBeNull();
        }
        if (state === "busy") expect(pay.busy).toBe(true);
        if (state === "pay-rest")
          expect(el.shadowRoot!.querySelector("[data-counter-bill-payments]")).not.toBeNull();
        expect(window.innerWidth).toBe(width);
        expect(getComputedStyle(host).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
        pay.scrollIntoView();
        await page.screenshot({
          path: `__screenshots__/a182-actions/${state}-${locale}-${theme}-${width}.png`,
        });
        cleanupWidgets();
      }
    } finally {
      setLocale(previous);
      await page.viewport(1280, 768);
    }
  },
);

describe("eaten here or taken away", () => {
  let previous = currentLocale();
  beforeEach(() => {
    previous = currentLocale();
    setLocale("en-GB");
  });
  afterEach(() => setLocale(previous));

  const segmented = (el: TillCounterScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name='dining']",
    );
  const label = (el: TillCounterScreen) =>
    el.shadowRoot!.querySelector("[data-dining-label]")?.textContent?.trim();
  const saved = (dining: "eat_in" | "takeaway", policy: "eat_in" | "takeaway" | "till_choice") => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy, startsAs: policy === "takeaway" ? "takeaway" : "eat_in" });
    store.loadFrom("saved", [], undefined, 1, undefined, dining);
    return store;
  };

  it("offers the switch for a draft in a department that leaves the way to the till", async () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    const { el } = await mount({ store });
    const control = segmented(el)!;
    expect(control).not.toBeNull();
    expect(control.value).toBe("eat_in");
    expect(control.options.map((option) => option.label)).toEqual(["Eat here", "Take away"]);
    expect(label(el)).toBeUndefined();
  });

  it("offers the switch for a saved order the server still lets switch", async () => {
    const { el } = await mount({ store: saved("takeaway", "takeaway"), diningChoice: "open" });
    expect(segmented(el)?.value).toBe("takeaway");
  });

  it("labels a saved order whose way is locked", async () => {
    const { el } = await mount({ store: saved("takeaway", "till_choice"), diningChoice: "locked" });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBe("Take away");
  });

  it("labels a takeaway order in a takeaway department", async () => {
    const { el } = await mount({ store: saved("takeaway", "takeaway"), diningChoice: "none" });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBe("Take away");
  });

  it("shows nothing for an eat-in order in an eat-in department", async () => {
    const { el } = await mount({ store: saved("eat_in", "eat_in"), diningChoice: "none" });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBeUndefined();
  });

  it("shows nothing for an eat-in draft where the region has no distinction", async () => {
    const { el } = await mount({ store: new WorkingOrderStore() });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBeUndefined();
  });

  it("labels a takeaway order whose department now sells eaten here as Take away", async () => {
    const { el } = await mount({ store: saved("takeaway", "eat_in"), diningChoice: "none" });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBe("Take away");
  });

  it("labels an eat-in order whose department now sells taken away as Eat here", async () => {
    const { el } = await mount({ store: saved("eat_in", "takeaway"), diningChoice: "none" });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBe("Eat here");
  });

  it("words the switch in Spanish", async () => {
    const previous = currentLocale();
    try {
      setLocale("es");
      const store = new WorkingOrderStore();
      store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
      const { el } = await mount({ store });
      expect(segmented(el)!.options.map((option) => option.label)).toEqual([
        "Para tomar aquí",
        "Para llevar",
      ]);
    } finally {
      setLocale(previous);
    }
  });

  it.each([
    ["collecting", { stage: "collect" as const }],
    ["busy", { busy: true }],
    ["sending the order", { orderInFlight: true }],
  ])("disables the switch while %s", async (_case, over) => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    const { el } = await mount({ store });
    expect(segmented(el)!.disabled).toBe(false);
    Object.assign(el, over);
    await el.updateComplete;
    expect(segmented(el)!.disabled).toBe(true);
  });

  it("labels Eat here as a plain chip", async () => {
    const { el } = await mount({ store: saved("eat_in", "takeaway"), diningChoice: "none" });
    const chip = el.shadowRoot!.querySelector("[data-dining-label]")!;
    expect([...chip.classList]).toEqual(["chip"]);
  });

  it("asks for Take away with the screen's dining-change event", async () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    const { el } = await mount({ store });
    const changes: unknown[] = [];
    const outer: unknown[] = [];
    el.parentElement!.addEventListener("dining-change", (event) =>
      changes.push((event as CustomEvent<{ dining: string }>).detail),
    );
    el.parentElement!.addEventListener("wt-change", (event) => outer.push(event));
    const control = segmented(el)!;
    await control.updateComplete;
    await userEvent.click(
      [...control.shadowRoot!.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Take away",
      )!,
    );
    expect(changes).toEqual([{ dining: "takeaway" }]);
    expect(outer).toEqual([]);
    expect(store.dining).toBe("eat_in");
  });
});

it("Counter gives names at 1280 at least the room they get at 1024", async () => {
  try {
    await pageAt(1024, 768);
    const store = new WorkingOrderStore();
    store.addProduct(
      { ...coffee, name: "Roasted pumpkin soup with seasonal garden vegetables" },
      "2",
    );
    const { el } = await mount({ store });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    await measured();
    const name = basket.shadowRoot!.querySelector<HTMLElement>(".row-text")!;
    const narrow = name.getBoundingClientRect().width;
    await pageAt(1280, 768);
    await measured();
    expect(name.getBoundingClientRect().width).toBeGreaterThanOrEqual(narrow);
  } finally {
    await resetPage();
  }
});

describe("Undo after removing an unsent dish from the Counter's basket", () => {
  afterEach(resetPage);

  async function removedFromBasket(
    width: number,
    height: number,
    over: Partial<TillCounterScreen> = {},
    store = new WorkingOrderStore(),
  ) {
    await pageAt(width, height);
    store.addProduct(coffee, "1");
    const { el, host } = await mount({ store, ...over });
    host.style.height = "100%";
    expect(el.wide).toBe(width >= 800);
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const rows = [...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]")];
    const before = new Map(rows.map((row) => [row, row.getBoundingClientRect().top]));
    await userEvent.click(rows.find((row) => row.textContent?.includes("Café"))!);
    const stepper = basket.querySelector<WtStepper>("[data-draft-open] wt-stepper")!;
    await stepper.updateComplete;
    const bin = stepper.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    expect(bin.getAttribute("aria-label")).toBe("Remove Café");
    await userEvent.click(bin);
    await el.updateComplete;
    return { el, store, basket, before, foot: el.shadowRoot!.querySelector(".payment-cell")! };
  }

  /** The bar sits in the order's foot, directly above Park and Pay, and never over the rows. */
  function expectInFoot(el: TillCounterScreen, offer: HTMLElement) {
    expect(offer.closest(".basket-cell")).toBeNull();
    expect(offer.parentElement?.classList.contains("payment-cell")).toBe(true);
    const bar = offer.getBoundingClientRect();
    const pay = tender(el).getBoundingClientRect();
    expect(bar.bottom).toBeLessThanOrEqual(pay.top);
    expect(bar.bottom).toBeGreaterThan(pay.top - 24);
    const rows = el.shadowRoot!.querySelector(".basket-cell")!.getBoundingClientRect();
    expect(bar.top).toBeGreaterThanOrEqual(rows.bottom);
  }

  it.each([
    [390, 844],
    [1024, 768],
  ])("at %i px, takes the dish off at once and puts it back with Undo", async (width, height) => {
    const { el, store, foot } = await removedFromBasket(width, height);
    expect(store.lineCount).toBe(0);
    const offer = foot.querySelector<HTMLElement>("[data-undo-bar]");
    expect(offer?.getAttribute("message")).toBe("Café removed");
    expect(offer).toBeVisible();
    expectInFoot(el, offer!);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.id).toBe("counter-title"));
    await userEvent.click(offer!.querySelector<HTMLButtonElement>("[data-undo]")!);
    await el.updateComplete;
    expect(store.lines.map(({ product, quantity }) => [product.id, quantity])).toEqual([
      ["p1", "1"],
    ]);
    expect(el.shadowRoot!.querySelector("[data-undo-bar]")).toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.id).toBe("counter-title"));
  });

  it.each([
    [390, 844],
    [1024, 768],
  ])(
    "at %i px, a part-paid order's total stays under its rows while Undo shows",
    async (width, height) => {
      const store = new WorkingOrderStore();
      const beer = { ...coffee, id: "beer", name: "Jarra de cerveza", unitPrice: "5.00" };
      store.loadFrom("order-41", [{ product: beer, quantity: "1", workingOrderLineId: "beer" }]);
      store.addProduct({ ...coffee, id: "bravas", name: "Patatas bravas", unitPrice: "6.50" }, "1");
      const { el, basket, before } = await removedFromBasket(
        width,
        height,
        {
          roundNumber: 41,
          nutritionLines: {
            orderId: "order-41",
            revision: 0,
            lines: [tabLine({ id: "beer", name: beer.name, unitPriceGross: "5.00" })],
          },
        },
        store,
      );
      const offer = el.shadowRoot!.querySelector<HTMLElement>("[data-undo-bar]");
      expect(offer?.getAttribute("message")).toBe("Café removed");
      const rows = [...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]")];
      expect(rows.map((row) => row.textContent?.includes("Café"))).not.toContain(true);
      expect(rows.map((row) => row.getBoundingClientRect().top)).toEqual(
        rows.map((row) => before.get(row)),
      );
      const total = el.shadowRoot!.querySelector(".basket-cell till-total")!;
      expect(total.shadowRoot!.textContent).toContain("No. 41");
      const gap = total.getBoundingClientRect().top - rows.at(-1)!.getBoundingClientRect().bottom;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(24);
      expectInFoot(el, offer!);
    },
  );

  it.each([
    [390, 844],
    [1024, 768],
  ])("at %i px, a custom item's × offers Undo too", async (width, height) => {
    await pageAt(width, height);
    const store = new WorkingOrderStore();
    store.addCustomItem({ name: "Cake", unitPriceGross: "12.50", takeawayRateBp: null }, null);
    const { el } = await mount({ store });
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const remove = basket.shadowRoot!.querySelector<HTMLElement>("wt-button.remove");
    expect(remove).toBeVisible();
    await userEvent.click(remove!);
    await el.updateComplete;
    expect(store.lineCount).toBe(0);
    const offer = el.shadowRoot!.querySelector(".payment-cell [data-undo-bar]");
    expect(offer?.getAttribute("message")).toBe("Cake removed");
    await userEvent.click(offer!.querySelector<HTMLButtonElement>("[data-undo]")!);
    expect(store.lines.map(({ product }) => product.name)).toEqual(["Cake"]);
  });

  it("ends the offer when another dish is added, leaving the removal in place", async () => {
    const { el, store, foot } = await removedFromBasket(390, 844);
    expect(foot.querySelector("[data-undo-bar]")).not.toBeNull();
    store.addProduct({ ...coffee, id: "p2", name: "Té" }, "1");
    await el.updateComplete;
    expect(foot.querySelector("[data-undo-bar]")).toBeNull();
    expect(store.lines.map(({ product }) => product.id)).toEqual(["p2"]);
  });

  it.each([
    ["the Counter moves to another zone", { selectedServiceZoneId: "deli" }],
    ["the Counter shows its floor", { counterFloor: true }],
  ] as const)("ends the offer when %s, leaving the removal in place", async (_, change) => {
    const { el, store } = await removedFromBasket(1024, 768, {
      serviceZones: deliSecond,
      selectedServiceZoneId: "downstairs",
    });
    expect(el.shadowRoot!.querySelector("[data-undo-bar]")).not.toBeNull();
    Object.assign(el, change);
    await el.updateComplete;
    Object.assign(el, { counterFloor: false });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".basket-cell")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-undo-bar]")).toBeNull();
    expect(store.lineCount).toBe(0);
  });
});
