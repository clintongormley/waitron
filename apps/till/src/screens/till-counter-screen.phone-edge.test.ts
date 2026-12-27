import "./till-floor-screen.js";
import "../widgets/notice-strip.js";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { render, type nothing, type TemplateResult } from "lit";
import { applyTokens } from "@waitron/ui";
import { WorkingOrderStore } from "../state/working-order.js";
import type { MadeHereItem } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import { tillAppSheets } from "../till-app-styles.js";
import {
  clockedOutNotice,
  makeNowNotice,
  menuChangedNotice,
  pendingZonesNotice,
  updateBanner,
} from "../widgets/page-notices.js";
import { renderShellServerNotice } from "../widgets/main-server-notice.js";
import { serverConnectionNotice } from "../widgets/server-connection-notice.js";
import { zoneReadNotice } from "./till-device-settings.js";
import { renderRefreshNotice } from "./counter-refresh-notice.js";
import {
  cleanupWidgets,
  pageAt,
  resetPage,
  staffNoticeIn,
  tokenLength,
} from "../widgets/test-helpers.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import { mount as mountTableOrder, showView } from "./till-table-order-screen.test-helpers.js";
import { footerBill, footerParty } from "./till-table-order-screen.panel-footer.test-helpers.js";
import type { TillShell } from "../widgets/till-shell.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "./till-counter-screen.js";
import "./till-table-order-screen.js";
import "../widgets/till-shell.js";

beforeEach(() => {
  // The page's padding reads the tokens from the document, as the till's own page does.
  applyTokens(document.documentElement);
  onTestFinished(() => document.documentElement.removeAttribute("data-wt-theme-root"));
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const coffee: TillProduct = {
  id: "p-coffee",
  productId: "p-coffee",
  menuItemId: "mi-cafe",
  menuId: "drinks",
  available: true,
  name: "Black coffee",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

/** A shell as the till draws it, holding `screen`, inside the app's own layout and styles with
 * `notices` above it. */
async function inTill(screen: HTMLElement, notices: HTMLElement[] = []): Promise<TillShell> {
  const host = document.createElement("div");
  host.style.height = "100%";
  document.body.append(host);
  onTestFinished(() => host.remove());
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = tillAppSheets.flat().map((styles) => styles.styleSheet!);
  const app = document.createElement("div");
  app.className = "app";
  root.append(app);
  app.append(...notices);
  const shell = Object.assign(document.createElement("till-shell"), {
    formFactor: "till",
    activeScreen: screen.localName === "till-counter-screen" ? "counter" : "floor",
    operatorName: "Alex",
    counterZones: [{ id: "bar", name: "Bar" }],
    selectedCounterZoneId: "bar",
  } satisfies Partial<TillShell>);
  app.append(shell);
  shell.append(screen);
  await shell.updateComplete;
  await frame();
  await frame();
  return shell;
}

/** Takes the till drawn by {@link inTill} off the page. */
const leave = (shell: TillShell) => (shell.getRootNode() as ShadowRoot).host.remove();

async function counterAt(width: number, notices?: HTMLElement[]) {
  await pageAt(width, 844);
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  store.addProduct({ ...coffee, id: "p-tea", productId: "p-tea", name: "Tea" }, "2");
  const screen = document.createElement("till-counter-screen");
  Object.assign(screen, { store, products: [coffee] });
  const shell = await inTill(screen, notices);
  const basket = screen.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  return { screen, shell, basket };
}

async function tableOrderAt(
  width: number,
  notices?: HTMLElement[],
  over: Partial<TillTableOrderScreen> = {},
) {
  await pageAt(width, 844);
  const { el, host } = await mountTableOrder({ currentOrders: current(), groups, now, ...over });
  host.remove();
  const shell = await inTill(el, notices);
  await showView(el, "order", { ifShown: true });
  await frame();
  return { screen: el, shell };
}

/** The left edge of each sent row's name on the table screen at `width`. */
async function tableSentNames(width: number): Promise<number[]> {
  const { screen, shell } = await tableOrderAt(width);
  const panel = screen.shadowRoot!.querySelector("till-sent-orders")!;
  await panel.updateComplete;
  const starts = [...panel.shadowRoot!.querySelectorAll(".sent-row .row-name")].map(
    (quantity) => quantity.getBoundingClientRect().left,
  );
  leave(shell);
  return starts;
}

const counterBar = (basket: Element) =>
  basket.shadowRoot!.querySelector("wt-top-bar")!.getBoundingClientRect();
const tableBar = (screen: TillTableOrderScreen) =>
  screen.shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!.getBoundingClientRect();
/** How far `element` stops from the window's left and right edges. */
const sides = (element: Element) => {
  const box = element.getBoundingClientRect();
  return [box.left, document.documentElement.clientWidth - box.right];
};

it.each([390, 700])(
  "starts a Counter row's name where the table screen's sent row starts its name at %i px",
  async (width) => {
    const sent = await tableSentNames(width);
    expect(sent.length, "the table screen's sent rows").toBeGreaterThan(1);
    expect(new Set(sent).size, "one start for every sent row").toBe(1);
    expect(sent[0], "inside the page's padding").toBeGreaterThan(
      tokenLength(document.body, "--wt-page-padding"),
    );
    const { screen, basket } = await counterAt(width);
    expect(screen.hasAttribute("wide")).toBe(false);
    const quantities = [...basket.shadowRoot!.querySelectorAll(".row-name")].map(
      (quantity) => quantity.getBoundingClientRect().left,
    );
    expect(quantities).toEqual([sent[0], sent[0]]);
  },
);

it.each([390, 700])(
  "keeps the after-sale receipt padded and the Counter list flush with the window at %i px",
  async (width) => {
    const { screen, basket } = await counterAt(width);
    const pagePadding = parseFloat(getComputedStyle(document.body).paddingTop);
    expect(pagePadding, "the page's padding").toBeGreaterThan(0);
    expect(counterBar(basket).top, "the ticket").toBe(0);

    const receipt = document.createElement("div");
    receipt.slot = "counter-paid";
    receipt.textContent = "Receipt";
    screen.append(receipt);
    screen.paidPane = true;
    await screen.updateComplete;
    await frame();
    expect
      .soft(receipt.getBoundingClientRect().top, "the after-sale receipt")
      .toBe(pagePadding + tokenLength(document.body, "--wt-space-4"));
    expect.soft(sides(receipt), "the after-sale receipt's sides").toEqual([0, 0]);

    screen.paidPane = false;
    receipt.remove();
    screen.store.clear();
    screen.counterFloor = true;
    await screen.updateComplete;
    await frame();
    const queue = screen.shadowRoot!.querySelector("till-counter-floor")!;
    expect.soft(queue.getBoundingClientRect().top, "the queue").toBe(0);
    expect.soft(sides(queue), "the queue's sides").toEqual([0, 0]);
  },
);

/** `template`'s one element, as the app draws it. */
function drawn(template: TemplateResult | typeof nothing): HTMLElement {
  const holder = document.createElement("div");
  render(template, holder);
  return holder.firstElementChild as HTMLElement;
}

const lager: MadeHereItem = {
  lineId: "lager",
  name: "Lager",
  quantity: "1.000",
  unitName: null,
  soldInEach: true,
  optionSnapshots: [],
  extras: [],
  note: null,
};

/** Each notice the app draws in the page's column above the shell, and where it shows its foot:
 * its own box unless `shown` names the box inside it that a person sees. */
const pageNotices: [string, () => HTMLElement, ((notice: HTMLElement) => Element)?][] = [
  ["the update bar", () => drawn(updateBanner(() => {}))],
  ["the zones line", () => drawn(pendingZonesNotice("Park, send or cancel this order"))],
  ["the zone read notice", () => drawn(zoneReadNotice("Zones could not be read", () => {}, false))],
  [
    "a list's refresh notice",
    () =>
      drawn(
        renderRefreshNotice(
          "held",
          { messageKey: "refresh.held", failures: 1, secondsLeft: 5, inFlight: false },
          async () => {},
        ),
      ),
  ],
  ["the menu change notice", () => drawn(menuChangedNotice(() => {}))],
  ["the clock-out notice", () => drawn(clockedOutNotice("Clocked out · Could not log out"))],
  ["the box connection notice", () => drawn(serverConnectionNotice(false))],
  [
    "the main box's strip",
    () =>
      drawn(
        renderShellServerNotice(
          undefined,
          { spareAnswering: false },
          {
            fullScreen: false,
            switchBusy: false,
            refused: false,
            showCloud: false,
            cloudBusy: false,
            cloudRefused: false,
            switchToSpare: () => {},
            startInCloud: () => {},
            retryLists: async () => {},
            floorSaysUnreachable: false,
          },
        ),
      ),
  ],
  [
    "the make-now card",
    () => drawn(makeNowNotice([lager], () => {})),
    (notice) => notice.shadowRoot!.querySelector("section")!,
  ],
];

const pageNoticeCases = [390, 700, 1024].flatMap((width) =>
  pageNotices.map(([name, notice, shown]) => [name, width, notice, shown] as const),
);

it.each(pageNoticeCases)(
  "leaves 12 px under %s above the table order's and the Counter's top bars at %i px",
  async (_, width, notice, shown = (drawnNotice: HTMLElement) => drawnNotice) => {
    const room = tokenLength(document.body, "--wt-space-3");
    const foot = (drawnNotice: HTMLElement) => shown(drawnNotice).getBoundingClientRect().bottom;
    const tableNotice = notice();
    const table = await tableOrderAt(width, [tableNotice]);
    const tableGap = tableBar(table.screen).top - foot(tableNotice);
    leave(table.shell);
    const counterNotice = notice();
    const { basket } = await counterAt(width, [counterNotice]);
    const counterGap = counterBar(basket).top - foot(counterNotice);
    expect({ table: tableGap, counter: counterGap }).toEqual({ table: room, counter: room });
  },
);

it.each([390, 700, 1024])(
  "leaves 12 px only under the last notice above the Counter's top bar, including an update bar, at %i px",
  async (width) => {
    const room = tokenLength(document.body, "--wt-space-3");
    const error = drawn(menuChangedNotice(() => {}));
    const zones = drawn(pendingZonesNotice("Park, send or cancel this order"));
    const first = await counterAt(width, [error, zones]);
    const bottom = (element: Element) => element.getBoundingClientRect().bottom;
    expect(getComputedStyle(error).marginBlockEnd, "the first notice's own margin").toBe(
      `${room}px`,
    );
    expect(counterBar(first.basket).top - bottom(zones), "under the last").toBe(room);
    leave(first.shell);

    const banner = drawn(updateBanner(() => {}));
    const { basket } = await counterAt(width, [banner]);
    expect(counterBar(basket).top - bottom(banner)).toBe(room);
  },
);

it.each([390, 700, 1024])(
  "draws the Counter's live ticket from the window's top and left edges, as the table order, at %i px",
  async (width) => {
    const table = await tableOrderAt(width);
    expect(tableBar(table.screen).top, "the table order's bar").toBe(0);
    if (width > 800) {
      const columns = table.screen.shadowRoot!.querySelector(".screen.columns")!;
      expect(columns.getBoundingClientRect().left, "the table order's left").toBe(0);
    }
    leave(table.shell);

    const { screen, basket } = await counterAt(width);
    expect(screen.hasAttribute("wide")).toBe(width > 800);
    expect(counterBar(basket).top, "the Counter's bar").toBe(0);
    const grid = screen.shadowRoot!.querySelector(".sale-grid")!;
    expect(sides(grid), "the Counter's sides").toEqual([0, 0]);
    if (width > 800) {
      const menu = screen.shadowRoot!.querySelector(".menu-cell")!;
      expect(menu.getBoundingClientRect().left, "the menu's left").toBe(0);
    }
  },
);

it("starts a wide Counter row's name as far into the order column as the wide table screen's sent row", async () => {
  const width = 1024;
  const table = await tableOrderAt(width);
  const panel = table.screen.shadowRoot!.querySelector("till-sent-orders")!;
  await panel.updateComplete;
  const tableColumn = tableBar(table.screen).left;
  const sent = [...panel.shadowRoot!.querySelectorAll(".sent-row .row-name")].map(
    (quantity) => quantity.getBoundingClientRect().left - tableColumn,
  );
  leave(table.shell);
  expect(sent.length, "the table screen's sent rows").toBeGreaterThan(1);
  expect(new Set(sent).size, "one start for every sent row").toBe(1);

  const { screen, basket } = await counterAt(width);
  expect(screen.hasAttribute("wide")).toBe(true);
  const column = screen.shadowRoot!.querySelector(".basket-cell")!.getBoundingClientRect().left;
  const quantities = [...basket.shadowRoot!.querySelectorAll(".row-name")].map(
    (quantity) => quantity.getBoundingClientRect().left - column,
  );
  expect(quantities).toEqual([sent[0], sent[0]]);

  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="0"]')!);
  const sheet = basket.shadowRoot!.querySelector('[data-draft-dish-sheet="0"]')!;
  expect(sheet).toHaveAttribute("data-open");
  const opened = sheet.closest(".order-lines > .draft-row")!;
  const frameInside =
    opened.getBoundingClientRect().left + parseFloat(getComputedStyle(opened).borderLeftWidth);
  const quantity = opened.querySelector(".row-name")!.getBoundingClientRect().left;
  expect(quantity - column, "an opened row's name").toBe(sent[0]);
  expect(quantity - frameInside, "clear of its frame").toBeGreaterThan(
    tokenLength(document.body, "--wt-space-6"),
  );
});

it.each([390, 700, 1024])(
  "ends the Counter's ⋮ as far from the window's right edge as the table order's at %i px",
  async (width) => {
    const fromRight = (menu: Element) =>
      document.documentElement.clientWidth -
      menu.shadowRoot!.querySelector('[part~="trigger"]')!.getBoundingClientRect().right;
    const table = await tableOrderAt(width, undefined, {
      party: footerParty,
      bills: [footerBill],
    });
    const tableGap = fromRight(table.screen.shadowRoot!.querySelector("[data-table-menu]")!);
    leave(table.shell);
    expect(tableGap, "the table order's").toBeGreaterThan(
      tokenLength(document.body, "--wt-space-2"),
    );

    const { basket } = await counterAt(width);
    const more = basket.shadowRoot!.querySelector("wt-top-bar .bill-menu")!;
    expect(fromRight(more)).toBe(tableGap);
  },
);

it.each([
  { width: 390, sent: false },
  { width: 390, sent: true },
  { width: 1024, sent: false },
  { width: 1024, sent: true },
])(
  "draws the Counter's top bar to its column's right edge at $width px (sent order: $sent)",
  async ({ width, sent }) => {
    const { screen, basket } = await counterAt(width);
    const more = () => basket.shadowRoot!.querySelector("wt-top-bar .bill-menu")!;
    const unsentMore = more().getBoundingClientRect().right;
    if (sent) screen.roundNumber = 428;
    await screen.updateComplete;
    await basket.updateComplete;
    await frame();
    expect(basket.counterRound, "drawn as a sent order").toBe(sent);

    const cell = screen.shadowRoot!.querySelector(".basket-cell")!;
    const bar = basket
      .shadowRoot!.querySelector("wt-top-bar")!
      .shadowRoot!.querySelector("header")!;
    expect(bar.getBoundingClientRect().right, "the bar's right edge").toBe(
      cell.getBoundingClientRect().left + cell.clientLeft + cell.clientWidth,
    );
    expect(more().getBoundingClientRect().right, "the ⋮, as on an unsent order").toBe(unsentMore);
  },
);

it("keeps a held order's long name to the heading's one line at 390 px, cut at its end", async () => {
  const { screen } = await counterAt(390);
  const title = () => screen.shadowRoot!.querySelector<HTMLElement>("#counter-title .order-title")!;
  Object.assign(screen, { heldOrderNumber: 428, heldOrderName: "Lucy" });
  await screen.updateComplete;
  await frame();
  const short = title().getBoundingClientRect().height;
  expect(title().scrollWidth, "a short name is not cut").toBeLessThanOrEqual(title().clientWidth);

  const name = "Birthday table for Mary Josephine Fernandes";
  screen.heldOrderName = name;
  await screen.updateComplete;
  await frame();
  expect(title().getBoundingClientRect().height, "one line, as a short name").toBe(short);
  expect(title().scrollWidth, "the name is cut").toBeGreaterThan(title().clientWidth);
  expect(title().textContent?.trim(), "the whole heading is still read").toBe(`No. 428 · ${name}`);
});

it.each([390, 1024])(
  "keeps the update bar above the staff warning on Bills at %i px",
  async (width) => {
    await pageAt(width, 844);
    const banner = drawn(updateBanner(() => {}));
    const screen = Object.assign(document.createElement("till-floor-screen"), {
      useFloorFooter: true,
      tablesAnswered: true,
      allZones: true,
      bills: true,
      wideFloor: width === 1024,
    });
    const shell = await inTill(screen, [banner]);
    const strip = await staffNoticeIn(shell);
    expect(shell.shadowRoot!.querySelector(".floor-controls[data-room-title]")).not.toBeNull();
    await frame();
    expect(strip.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(strip.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      banner.getBoundingClientRect().bottom,
    );
  },
);
