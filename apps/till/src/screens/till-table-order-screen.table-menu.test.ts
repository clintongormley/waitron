import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { inInertTree } from "@waitron/ui";
import { actionSheetPart, endSlide, slidIn, transitionsOf } from "@waitron/ui/src/test-helpers.js";
import { PARTY_NAME_MAX } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  menuOpen,
  mountWidget,
  pageAt,
  panelBackButton,
  resetPage,
  tokenColour,
} from "../widgets/test-helpers.js";
import { es } from "../i18n/strings.js";
import { clockTime, setLocale } from "../i18n/t.js";
import { noOrderWarning, quietWarning } from "../../test/table-warning.js";
import { warningAnswerKey } from "../state/warning-replies.js";
import "./till-table-order-screen.js";
import "../widgets/table-details-sheet.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { pendingCard } from "../../test/bill-pay-fixtures.js";
import { footerBalance } from "./till-table-order-screen.panel-footer.test-helpers.js";
import type { BillPaymentView } from "../api/payments-api.js";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import {
  closePartyMenu,
  openPartyMenu,
  partyBill,
  switcherParty,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import {
  beer,
  inWideShell,
  leaveMenuSheet,
  menuOf,
  resized,
  shownView,
} from "./till-table-order-screen.test-helpers.js";
import { current, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";

const line: TabLine = {
  customerName: "Customer name",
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
  sentAt: null,
  firedAt: null,
  state: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

const twoTables: TableParty = { ...switcherParty, tableIds: ["t4", "t5"] };
const openedAt = "2026-10-10T18:24:00.000Z";
const namedParty = { ...twoTables, name: "Ana", billCount: 2, openedAt };

function table(id: string, party: TableParty | null, requested = false): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id,
    party,
    signals: requested ? [{ kind: "bill_requested", requestedAt: "2026-10-31T20:00:00.000Z" }] : [],
    zoneId: null,
    state: party === null ? "free" : "open-tab",
    hasOpenTab: party !== null,
    condition: party === null ? "free" : "held",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
  } as TableState;
}

const bills = [
  partyBill("wo-1", 1, "10.00"),
  partyBill("wo-2", 2, "54.00", { billName: "Clint", revision: 6 }),
];

async function mountScreen(
  over: {
    bills?: PartyBill[];
    orderId?: string | undefined;
    party?: TableParty | null;
    fullInvoices?: boolean;
    takesOrders?: boolean;
    requested?: boolean;
    busy?: boolean;
    billPrintPending?: boolean;
    groupCommandBusy?: boolean;
    lines?: TabLine[];
    takesPayment?: boolean;
    activeTableId?: string;
    draftStore?: DraftStore;
    /** In the real till shell at 1280 × 900, under its header as a till opens a table. */
    inShell?: boolean;
  } = {},
) {
  const party = over.party === undefined ? twoTables : over.party;
  const orderId = "orderId" in over ? over.orderId : "wo-2";
  const shownBills = over.bills ?? bills;
  const props = {
    products: [],
    lines: over.lines ?? [line],
    revision: shownBills.find((bill) => bill.workingOrderId === orderId)?.revision ?? 0,
    orderId,
    activeTableId: over.activeTableId,
    party,
    bills: shownBills,
    fullInvoices: over.fullInvoices ?? true,
    takesOrders: over.takesOrders ?? true,
    tables:
      party === null ? [] : party.tableIds.map((id) => table(id, party, over.requested ?? false)),
    busy: over.busy ?? false,
    billPrintPending: over.billPrintPending ?? false,
    groupCommandBusy: over.groupCommandBusy ?? false,
    ...(over.takesPayment === undefined ? {} : { takesPayment: over.takesPayment }),
    ...(over.draftStore === undefined ? {} : { draftStore: over.draftStore }),
  };
  if (over.inShell === true) return (await inWideShell(1280, 900, props)).el;
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", props, "light");
  return el;
}

const menu = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
const partyMenu = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
async function openTableActions(el: TillTableOrderScreen) {
  await openPartyMenu(el);
  return partyMenu(el);
}

async function clickEditorBack(editor: Element): Promise<void> {
  const bar = editor.shadowRoot!.querySelector("wt-top-bar")!;
  await bar.updateComplete;
  const button = bar.shadowRoot!.querySelector("wt-button")!;
  await button.updateComplete;
  await userEvent.click(button.shadowRoot!.querySelector("button")!);
}
const textOf = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
function billActionsOf(el: TillTableOrderScreen) {
  const sheet = menu(el);
  return {
    name: sheet.getAttribute("sheet-heading"),
    items: [...sheet.querySelectorAll("[data-table-menu-bill] wt-menu-row")].map((row) =>
      row.getAttribute("label"),
    ),
  };
}
const item = (el: TillTableOrderScreen, selector: string) =>
  menu(el)?.querySelector<HTMLElement>(selector) ??
  partyMenu(el).querySelector<HTMLElement>(selector);

function capture(el: TillTableOrderScreen, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

/** Focus is on the menu’s own trigger button. */
function focusOnMenu(el: TillTableOrderScreen, host = menu(el)): boolean {
  const opener = host.querySelector(":scope > [data-open-table-menu]");
  if (opener?.checkVisibility() && !inInertTree(opener))
    return el.shadowRoot!.activeElement === opener;
  if (opener !== null) return focusOnMenu(el);
  return (
    el.shadowRoot!.activeElement === host &&
    host.shadowRoot!.activeElement === host.shadowRoot!.querySelector("button")
  );
}

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it.each([false, true])("opens the table menu from the bill menu (wide: %s)", async (wide) => {
  const el = await mountScreen({
    party: { ...switcherParty, tableIds: ["t4"], billCount: 1 },
    bills: [bills[0]!],
    orderId: "wo-1",
    inShell: wide,
  });
  await leaveMenuSheet(el);

  const bar = el.shadowRoot!.querySelector("[data-order-top-bar]")!;
  expect(bar.querySelector("[data-bill-switcher]")).toBeNull();
  expect(textOf(bar.querySelector('[slot="title"]')!)).toBe("4");
  expect(
    bar.shadowRoot!.querySelector('wt-button[aria-label="Tables"], wt-icon[name="home"]'),
  ).toBeNull();
  const bill = bar.querySelector<HTMLElement>("[data-table-menu]")!;
  await userEvent.click(bill.shadowRoot!.querySelector("button")!);
  const billHeading = actionSheetPart(bill.shadowRoot!, "sheet").querySelector("h2")!;
  expect(getComputedStyle(billHeading).textTransform).toBe("none");
  const tableLink = bill.querySelector<HTMLElement>("[data-open-table-menu]")!;
  const row = tableLink.querySelector("wt-menu-row")!.shadowRoot!;
  const arrow = row.querySelector('[part="chevron"]')!.getBoundingClientRect();
  expect(arrow.right).toBeCloseTo(
    row.querySelector('[part="trailing"]')!.getBoundingClientRect().right,
  );
  const tableIcon = tableLink.querySelector('wt-icon[slot="leading"]')!;
  expect.soft(tableIcon.getAttribute("name")).toBe("menu-guests");
  expect(tableIcon.shadowRoot!.querySelector("path")?.getAttribute("d")).toBeTruthy();
  expect.soft(tableIcon.getBoundingClientRect().width).toBe(22);
  expect(getComputedStyle(tableLink).backgroundColor).toBe(
    tokenColour(el.shadowRoot!, "--wt-color-bg"),
  );
  await userEvent.click(tableLink);

  const table = partyMenu(el);
  expect(table.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  expect(getComputedStyle(actionSheetPart(bill.shadowRoot!)).opacity).toBe("0");
  expect(table.querySelector('[data-action="guests"]')?.checkVisibility()).toBe(true);
  expect(table.querySelector("[data-table-summary]")?.textContent?.trim() ?? "").toBe("");
  const rows = [
    ...table.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
      "[data-table-menu-table] wt-menu-row",
    ),
  ];
  expect(rows.length).toBeGreaterThan(5);
  expect(rows[0]!.value).toBe("Not reviewed");
  expect(table.querySelector("[data-finish-table]")?.getAttribute("icon")).toBe("table-finish");
  const rowIconSizes = () =>
    rows.map((row) => {
      const { width, height } = row
        .querySelector('wt-icon[slot="leading"]')!
        .getBoundingClientRect();
      return `${width} x ${height}`;
    });
  expect(new Set(rowIconSizes())).toEqual(new Set(["22 x 22"]));
  const rootStyle = document.documentElement.style;
  const originalFontSize = rootStyle.fontSize;
  try {
    rootStyle.fontSize = "32px";
    expect(new Set(rowIconSizes())).toEqual(new Set(["44 x 44"]));
  } finally {
    rootStyle.fontSize = originalFontSize;
  }
  expect(
    rows.map((row) => row.querySelector('wt-icon[slot="leading"]')?.getAttribute("name")),
  ).toEqual([
    "allergies",
    "pencil",
    "menu-guests",
    "table-tag",
    "menu-bill",
    "menu-open",
    "table-join",
  ]);
  expect(
    table.querySelector('[data-action="kitchen-note"] wt-menu-row')?.getAttribute("label"),
  ).toBe("Kitchen note");

  await userEvent.click(table.querySelector<HTMLElement>("[data-back-to-bill-menu]")!);
  expect(table.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(bill.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  expect(bill.hasAttribute("data-open")).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(bill.querySelector("[data-open-table-menu]"));
});

it.each([false, true])(
  "keeps one veil, over the order alone, as the table menu opens over the bill menu (wide: %s)",
  async (wide) => {
    const before = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    if (!wide) await page.viewport(390, 844);
    const el = await mountScreen({
      party: { ...switcherParty, tableIds: ["t4"], billCount: 1 },
      bills: [bills[0]!],
      orderId: "wo-1",
      inShell: wide,
    });
    await leaveMenuSheet(el);
    const bill = el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
    const veils = () =>
      [bill, partyMenu(el)]
        .map((menu) => menu.shadowRoot!.querySelector("[popover]")!)
        .filter((layer) => layer.matches(":popover-open"))
        .map((layer) => getComputedStyle(layer, "::before"))
        .filter(({ visibility }) => visibility === "visible")
        .map(({ left, marginLeft, right }) => [left, marginLeft, right].map(parseFloat));
    await userEvent.click(bill.shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(bill.shadowRoot!));
    const column = el.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect();
    const start = wide ? column.left : 0;
    if (wide) expect(start).toBeGreaterThan(0);
    const alone = [[start, wide ? 1 : 0, wide ? innerWidth - column.right : 0]];
    expect(veils()).toEqual(alone);

    await userEvent.click(bill.querySelector<HTMLElement>("[data-open-table-menu]")!);
    const table = partyMenu(el).shadowRoot!;
    await slidIn(actionSheetPart(table));
    expect(table.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    expect(veils()).toEqual(alone);
    expect(getComputedStyle(actionSheetPart(table)).borderTopWidth).toBe("1px");
    expect(getComputedStyle(actionSheetPart(table)).backgroundColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-surface"),
    );

    await userEvent.click(partyMenu(el).querySelector<HTMLElement>("[data-back-to-bill-menu]")!);
    expect(veils()).toEqual(alone);
  },
);

it.each([390, 1280])(
  "at %i wide, Finish table slides the table menu away under the bill menu's one veil",
  async (width) => {
    const before = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(width, 844);
    const el = await mountScreen({
      party: { ...switcherParty, tableIds: ["t4"], billCount: 1 },
      bills: [bills[0]!],
      orderId: "wo-1",
      inShell: true,
    });
    await openPartyMenu(el);
    const menus = [
      el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!,
      partyMenu(el),
    ] as const;
    const [bill, table] = menus.map((menu) =>
      menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!,
    ) as [HTMLElement, HTMLElement];
    el.style.setProperty("--wt-duration-move", "9s");
    const finished = capture(el, "finish-table");
    await userEvent.click(partyMenu(el).querySelector<HTMLElement>("[data-finish-table]")!);
    expect(finished).toEqual([{}]);
    expect(menus.map(menuOpen)).toEqual([false, false]);
    expect(transitionsOf(actionSheetPart(table)).map(({ property }) => property)).toContain(
      "translate",
    );
    expect(getComputedStyle(actionSheetPart(bill)).opacity).toBe("0");
    expect(transitionsOf(bill, "::before")).toMatchObject([{ path: ["1", "0"] }]);
    expect(getComputedStyle(table, "::before").visibility).toBe("hidden");
    for (const layer of [table, bill]) await endSlide(layer, actionSheetPart(layer));
    for (const layer of [table, bill]) expect(layer.matches(":popover-open")).toBe(false);
  },
);

it("shows the same one-line Kitchen note preview on Floor and Order", async () => {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  try {
    const note = "Please serve the first two dishes together and bring the third dish later";
    const party = { ...switcherParty, kitchenNote: { ...switcherParty.kitchenNote, note } };
    const el = await mountScreen({ party });
    el.kitchenNote = note;
    const orderSheet = await openTableActions(el);
    const noteRow = (root: ParentNode) =>
      root.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
        '[data-action="kitchen-note"] wt-menu-row',
      )!;
    const preview = (row: HTMLElementTagNameMap["wt-menu-row"]) => {
      const value = row.querySelector("span span") ?? row.shadowRoot!.querySelector(".value")!;
      expect(value.textContent).toBe(note);
      expect(getComputedStyle(value).textOverflow).toBe("ellipsis");
      expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
      return value.getBoundingClientRect().height;
    };
    const orderHeight = preview(noteRow(orderSheet));
    await closePartyMenu(el);

    const { el: floor } = await mountWidget<HTMLElementTagNameMap["till-table-details-sheet"]>(
      "till-table-details-sheet",
      {
        table: table(party.tableIds[0]!, party),
        actions: true,
        primary: { label: "floor.menu_open", run: () => undefined },
      },
    );
    const floorRow = noteRow(floor.shadowRoot!);
    await expect.poll(() => floorRow.checkVisibility()).toBe(true);
    expect(preview(floorRow)).toBeCloseTo(orderHeight);
  } finally {
    await page.viewport(...before);
  }
});

it("keeps the bill picker on the title and switches to the chosen order", async () => {
  const el = await mountScreen({
    party: { ...switcherParty, tableIds: ["t4"], billCount: 2 },
  });
  await leaveMenuSheet(el);
  const picked = capture(el, "switch-bill");
  const picker = el.shadowRoot!.querySelector<HTMLElement>(
    "[data-order-top-bar] [data-bill-switcher]",
  )!;
  const trigger = picker.shadowRoot!.querySelector("button")!;
  expect(trigger.getAttribute("aria-label")).toBe("t4 · Clint");
  await userEvent.click(trigger);
  await slidIn(actionSheetPart(picker.shadowRoot!));
  await userEvent.click(picker.querySelector<HTMLElement>('[data-switch-bill="wo-1"]')!);

  expect(picked).toEqual([{ workingOrderId: "wo-1", keepOrder: true }]);
  expect(menu(el).shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
});

it("an unconfirmed title pick does not change how a later empty bill opens", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  try {
    const el = await mountScreen({
      bills: [partyBill("wo-1", 1, "0.00"), partyBill("wo-2", 2, "3.00")],
      draftStore: new DraftStore(),
    });
    await resized(el);
    expect(shownView(el)).toBe("order");
    const picker = el.shadowRoot!.querySelector("[data-bill-switcher]")!;
    await userEvent.click(picker.shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(picker.shadowRoot!));
    await userEvent.click(picker.querySelector<HTMLElement>('[data-switch-bill="wo-1"]')!);
    expect(el.orderId).toBe("wo-2");

    el.orderId = "wo-1";
    el.lines = [];
    await resized(el);
    expect(shownView(el)).toBe("menu");
  } finally {
    await page.viewport(...viewport);
  }
});

it("offers a new bill from the first bill's menu", async () => {
  const el = await mountScreen({ bills: [bills[0]!], orderId: "wo-1" });
  await leaveMenuSheet(el);
  const created = capture(el, "new-bill");
  const bill = menu(el);
  await userEvent.click(bill.shadowRoot!.querySelector("button")!);
  await slidIn(actionSheetPart(bill.shadowRoot!));
  const add = bill.querySelector<HTMLElement>('[data-action="new-bill"]');
  expect(add?.checkVisibility()).toBe(true);
  await userEvent.click(add!);

  expect(created).toEqual([{}]);
});

describe("Table and bill actions", () => {
  it.each([false, true])(
    "keeps the order warning and its Snooze out of the table sheet (wide %s)",
    async (wide) => {
      const before = [innerWidth, innerHeight] as const;
      await page.viewport(390, 844);
      try {
        const el = await mountScreen({ party: namedParty, activeTableId: "t5", inShell: wide });
        el.tables = el.tables.map((row) =>
          row.id === "t5" ? { ...row, signals: [noOrderWarning(openedAt)] } : row,
        );
        await resized(el);
        expect(el.wide).toBe(wide);
        const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
        await band.updateComplete;
        const warning = band.shadowRoot!.querySelector("[data-table-warning-band]")!;
        expect(warning.checkVisibility()).toBe(true);
        expect(warning.textContent).toContain("Take the order");
        expect(warning.querySelector("[data-warning-snooze]")).toBeNull();
        const sheet = await openTableActions(el);
        const popup = sheet.shadowRoot!.querySelector("[popover]")!;
        expect(sheet.querySelector("h2")?.textContent).toBe("5");
        expect(sheet.querySelector("[data-table-summary]")?.textContent).toBe(
          `seated ${clockTime(new Date(openedAt))}`,
        );
        expect(sheet.querySelector("[data-table-warning-band], [data-warning-snooze]")).toBeNull();
        expect(getComputedStyle(actionSheetPart(popup, "sheet")).backgroundColor).toBe(
          tokenColour(el.shadowRoot!, "--wt-color-surface"),
        );
        const card = sheet.querySelector("[data-table-menu-table]")!;
        expect(getComputedStyle(card).backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(
          page.getByRole("button", { name: "Open the order", exact: true }).query(),
        ).toBeNull();
        expect(sheet.querySelector('[data-action="allergy"]')?.checkVisibility()).toBe(true);
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => focusOnMenu(el, sheet)).toBe(true);
        await openTableActions(el);
        await userEvent.click(sheet.querySelector('[data-action="allergy"]')!);
        await expect.poll(() => sheet.hasAttribute("data-open")).toBe(false);
        expect(focusOnMenu(el, sheet)).toBe(true);
        await userEvent.keyboard("{Escape}");

        el.canAnswerWarnings = true;
        await el.updateComplete;
        await band.updateComplete;
        const withSnoozeRights = await openTableActions(el);
        const back = withSnoozeRights.querySelector("[data-back-to-bill-menu]")!;
        await expect.poll(() => back.matches(":focus")).toBe(true);
        await userEvent.keyboard("{Escape}");
        await userEvent.keyboard("{Escape}");
        const snoozes = capture(el, "table-warning-answer");
        await userEvent.click(band.shadowRoot!.querySelector("[data-warning-snooze]")!);
        expect(snoozes).toEqual([
          {
            tableId: "t5",
            partyId: namedParty.id,
            kind: "no_order_yet",
            dueAt: openedAt,
            answer: "snooze",
          },
        ]);
        expect(warning.checkVisibility()).toBe(true);
      } finally {
        await page.viewport(...before);
      }
    },
  );

  it.each([false, true])(
    "puts Snooze 5 min and Checked under a quiet table's words on the screen (wide %s)",
    async (wide) => {
      const before = [innerWidth, innerHeight] as const;
      await page.viewport(390, 844);
      try {
        const el = await mountScreen({ party: namedParty, activeTableId: "t5", inShell: wide });
        el.canAnswerWarnings = true;
        el.tables = el.tables.map((row) => ({ ...row, signals: [quietWarning(openedAt)] }));
        await resized(el);
        const heard = capture(el, "table-warning-answer");
        const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
        await band.updateComplete;
        const strip = band.shadowRoot!.querySelector("[data-table-warning-band]")!;
        const words = strip.querySelector(":scope > span")!;
        const text = document.createRange();
        text.setStartAfter(words.querySelector("wt-icon")!);
        text.setEndAfter(words.lastChild!);
        const answers = [...strip.querySelectorAll<HTMLElement>("wt-button")];
        expect(answers.map(textOf)).toEqual(["Snooze 5 min", "Checked"]);
        expect(answers.map((each) => each.getAttribute("variant"))).toEqual([
          "secondary",
          "secondary",
        ]);
        const [snooze, checked] = answers.map((each) => each.getBoundingClientRect());
        expect(snooze!.top).toBeGreaterThanOrEqual(words.getBoundingClientRect().bottom);
        expect(checked!.top).toBeCloseTo(snooze!.top, 0);
        expect(snooze!.left).toBeCloseTo(text.getBoundingClientRect().left, 0);
        expect(checked!.left).toBeGreaterThan(snooze!.right);
        expect(answers[1]!.getAttribute("aria-label")).toBe("Checked · Check the table");
        await userEvent.click(answers[1]!);
        expect(heard).toEqual([
          {
            tableId: "t4",
            partyId: namedParty.id,
            kind: "quiet_table",
            dueAt: openedAt,
            answer: "checked",
          },
        ]);

        el.tables = el.tables.map((row) => ({ ...row, signals: [noOrderWarning(openedAt)] }));
        await el.updateComplete;
        await band.updateComplete;
        expect(
          [...band.shadowRoot!.querySelectorAll("[data-table-warning-band] wt-button")].map(textOf),
        ).toEqual(["Snooze 5 min"]);
      } finally {
        await page.viewport(...before);
      }
    },
  );

  it("disables a quiet table's answers on the screen while one is pending", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const el = await mountScreen({ party: namedParty, activeTableId: "t5" });
      el.canAnswerWarnings = true;
      el.tables = el.tables.map((row) => ({ ...row, signals: [quietWarning(openedAt)] }));
      el.answeringWarnings = new Set([warningAnswerKey({ partyId: namedParty.id, dueAt: "x" })]);
      await resized(el);
      const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
      await band.updateComplete;
      const disabled = () =>
        [
          ...band.shadowRoot!.querySelectorAll<HTMLButtonElement>(
            "[data-table-warning-band] wt-button",
          ),
        ].map((each) => each.disabled);
      expect(disabled()).toEqual([false, false]);
      el.answeringWarnings = new Set([
        warningAnswerKey({ partyId: namedParty.id, dueAt: openedAt }),
      ]);
      await el.updateComplete;
      await band.updateComplete;
      expect(disabled()).toEqual([true, true]);
    } finally {
      await page.viewport(...before);
    }
  });

  it("opens table choices from the table row in a sheet at the bottom of a phone", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mountScreen();
      const sheet = await openTableActions(el);
      expect(sheet.querySelector("[data-open-table-menu] wt-menu-row")!.getAttribute("label")).toBe(
        "4",
      );

      const popup = sheet!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      await expect
        .poll(() => Math.round(actionSheetPart(popup).getBoundingClientRect().bottom))
        .toBe(innerHeight);
      const panel = actionSheetPart(popup);
      const handle = getComputedStyle(actionSheetPart(popup, "handle"));
      const firstRow = sheet!.querySelector('[data-action="allergy"]')!;
      const header = sheet!.querySelector("header")!.getBoundingClientRect();
      const handleBottom =
        panel.getBoundingClientRect().top +
        parseFloat(handle.marginTop) +
        parseFloat(handle.height);
      expect(header.top).toBeGreaterThanOrEqual(handleBottom);
      expect(firstRow.getBoundingClientRect().top).toBeGreaterThanOrEqual(header.bottom);
      expect(el.shadowRoot!.activeElement).toBe(sheet.querySelector("[data-back-to-bill-menu]"));
      await userEvent.keyboard("{Tab}");
      expect(el.shadowRoot!.activeElement).toBe(firstRow);
      const finish = sheet!.querySelector<HTMLElement>("[data-finish-table]")!;
      expect(sheet!.lastElementChild).toBe(finish);
      expect(finish.previousElementSibling?.tagName).not.toBe("HR");
      const lastRow = finish.previousElementSibling!.lastElementChild!;
      expect(getComputedStyle(lastRow).borderBlockEndWidth).toBe("0px");
      expect(getComputedStyle(lastRow.previousElementSibling!).borderBlockEndWidth).toBe("1px");
      const finished = capture(el, "finish-table");
      await userEvent.click(finish);
      expect(finished).toEqual([{}]);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("keeps the short table name and chevron when the bill name is too long", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      setLocale("es");
      const longName = "Long bill name ".repeat(8).trim();
      const el = await mountScreen({ bills: [bills[0]!, { ...bills[1]!, billName: longName }] });
      const picker = el.shadowRoot!.querySelector("[data-bill-switcher]")!;
      const trigger = picker.shadowRoot!.querySelector("button")!;
      const icon = picker.querySelector('[slot="trigger"] wt-icon')!.getBoundingClientRect();
      const bar = el.shadowRoot!.querySelector("wt-top-bar")!;
      const bounds = bar.shadowRoot!.querySelector(".title")!.getBoundingClientRect();
      const table = picker.querySelector(".bill-switcher-table")!;
      const name = picker.querySelector<HTMLElement>(".bill-switcher-name")!;
      expect(trigger.getAttribute("aria-label")).toBe(`t4 · ${longName}`);
      expect(trigger.getBoundingClientRect().height).toBeLessThan(56);
      expect(icon.right).toBeLessThanOrEqual(bounds.right);
      expect(table.textContent).toBe("t4 ·");
      expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
      expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
      const middle = (box: DOMRect) => box.left + box.width / 2;
      expect(middle(bounds)).toBeCloseTo(middle(bar.getBoundingClientRect()), 0);
    } finally {
      await page.viewport(...before);
    }
  });

  /** Every row's label in `root` takes one line; a long value beside it wraps in its own space. */
  function expectOneLineLabels(root: ParentNode): void {
    const rows = [...root.querySelectorAll("wt-menu-row")];
    expect(rows.find((row) => row.closest('[data-action="name"]'))).toBeDefined();
    for (const row of rows) {
      expect(row.checkVisibility(), row.getAttribute("label")!).toBe(true);
      const label = row.shadowRoot!.querySelector<HTMLElement>(".label")!;
      const style = getComputedStyle(label);
      const height =
        label.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom);
      expect
        .soft(height, row.getAttribute("label")!)
        .toBeLessThan(parseFloat(style.fontSize) * 1.6);
      const value = row.shadowRoot!.querySelector(".value")?.getBoundingClientRect();
      if (!value) continue;
      expect.soft(value.right, row.getAttribute("label")!).toBeLessThanOrEqual(innerWidth);
      expect
        .soft(value.left, row.getAttribute("label")!)
        .toBeGreaterThanOrEqual(label.getBoundingClientRect().right);
    }
  }

  /** Every line of a sheet inside the viewport, and none of its scrollers scrolling sideways. */
  function expectFits(lines: ParentNode, popup: ParentNode): void {
    for (const each of lines.querySelectorAll<HTMLElement>("h2, p, li, wt-menu-row")) {
      const box = each.getBoundingClientRect();
      expect.soft(box.left, each.outerHTML.slice(0, 60)).toBeGreaterThanOrEqual(0);
      expect.soft(box.right, each.outerHTML.slice(0, 60)).toBeLessThanOrEqual(innerWidth);
    }
    for (const part of ["sheet", "rows"] as const) {
      const scroller = actionSheetPart(popup, part);
      expect.soft(scroller.scrollWidth, part).toBeLessThanOrEqual(scroller.clientWidth);
    }
  }

  it.each([
    ["words", "Bartholomew Montgomery-Fitzgerald and the whole birthday party"],
    ["one word as long as a name can be", "M".repeat(PARTY_NAME_MAX)],
  ])(
    "wraps a long party name (%s) and unsent line inside a phone's sheet, with the floor sheet's margins",
    async (_, long) => {
      const before = [innerWidth, innerHeight] as const;
      await page.viewport(390, 844);
      try {
        const party: TableParty = {
          ...switcherParty,
          name: long,
          unsentDrafts: [
            {
              billId: "wo-1",
              billNumber: 1,
              ownerId: "clerk",
              ownerName: "Alexandra Elizabeth Montgomery Featherstonewood",
              lineCount: 3,
              savedAt: openedAt,
            },
          ],
        };
        const el = await mountScreen({ party });
        const sheet = await openTableActions(el);
        const popup = sheet.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
        const name = sheet.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
          '[data-action="name"] wt-menu-row',
        )!;
        expect(name.value).toBe(long);
        const value = name.shadowRoot!.querySelector(".value")!;
        expect(value.getBoundingClientRect().height).toBeGreaterThan(
          parseFloat(getComputedStyle(value).fontSize) * 1.8,
        );
        expect(sheet.querySelector("[data-unsent]")).toBeNull();
        expectFits(sheet, popup);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
        expectOneLineLabels(sheet);
        await closePartyMenu(el);

        const { el: floorSheet } = await mountWidget<
          HTMLElementTagNameMap["till-table-details-sheet"]
        >("till-table-details-sheet", {
          table: table("t4", party),
          heading: "4",
          actions: true,
          primary: { label: "floor.menu_open", run: () => undefined },
        });
        await expect
          .poll(() =>
            floorSheet.shadowRoot!.querySelector('[data-action="name"]')?.checkVisibility(),
          )
          .toBe(true);
        const unsent = floorSheet.shadowRoot!.querySelector<HTMLElement>("[data-unsent]")!;
        expect(unsent.textContent).toContain("Alexandra");
        expect(unsent.getBoundingClientRect().height).toBeGreaterThan(
          parseFloat(getComputedStyle(unsent).fontSize) * 1.8,
        );
        expectOneLineLabels(floorSheet.shadowRoot!);
        const floorPopup = floorSheet.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!;
        expectFits(floorSheet.shadowRoot!, floorPopup.querySelector("[popover]")!);
        const padding = (rows: HTMLElement) => {
          const style = getComputedStyle(rows);
          return [style.paddingInlineStart, style.paddingInlineEnd];
        };
        expect(padding(actionSheetPart(popup, "rows"))).toEqual(
          padding(actionSheetPart(floorPopup.querySelector("[popover]"), "rows")),
        );
        expect(padding(actionSheetPart(popup, "rows"))).toEqual(["0px", "0px"]);
      } finally {
        await page.viewport(...before);
      }
    },
  );

  it("keeps the Spanish naming labels on one line beside a short name at 390 px", async () => {
    setLocale("es");
    await page.viewport(390, 844);
    try {
      const el = await mountScreen({ party: { ...switcherParty, name: "Ana" } });
      const table = await openTableActions(el);
      for (const row of [
        item(el, '[data-action="name-bill"]'),
        table.querySelector('[data-action="name"]'),
      ]) {
        const label = row!.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!;
        const text = document.createRange();
        text.selectNodeContents(label);
        expect(text.getClientRects()).toHaveLength(1);
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each([320, 390])(
    "keeps a third of a %i px phone's Name row for a long name beside the Spanish label",
    async (width) => {
      const before = [innerWidth, innerHeight] as const;
      setLocale("es");
      await page.viewport(width, 844);
      try {
        const party: TableParty = { ...switcherParty, name: "M".repeat(PARTY_NAME_MAX) };
        const expectRoom = (root: ParentNode) => {
          const row = root.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
            '[data-action="name"] wt-menu-row',
          )!;
          expect(row.getAttribute("label")).toBe(es["table.action_name"]);
          const drawn = row.shadowRoot!.querySelector<HTMLElement>(".row")!;
          const style = getComputedStyle(drawn);
          const content =
            drawn.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const label = row.shadowRoot!.querySelector(".label")!.getBoundingClientRect();
          const trailing = row.shadowRoot!.querySelector(".trailing")!.getBoundingClientRect();
          expect(trailing.width).toBeGreaterThanOrEqual(content / 3 - 1);
          const value = row.shadowRoot!.querySelector(".value")!.getBoundingClientRect();
          expect(label.right).toBeLessThanOrEqual(Math.min(trailing.left, value.left));
          expect(trailing.right).toBeLessThanOrEqual(innerWidth);
        };

        const sheet = await openTableActions(await mountScreen({ party }));
        await expect
          .poll(() => sheet.querySelector('[data-action="name"]')?.checkVisibility())
          .toBe(true);
        expectRoom(sheet);

        const { el: floorSheet } = await mountWidget<
          HTMLElementTagNameMap["till-table-details-sheet"]
        >("till-table-details-sheet", {
          table: table("t4", party),
          heading: "4",
          actions: true,
          primary: { label: "floor.menu_open", run: () => undefined },
        });
        await expect
          .poll(() =>
            floorSheet.shadowRoot!.querySelector('[data-action="name"]')?.checkVisibility(),
          )
          .toBe(true);
        expectRoom(floorSheet.shadowRoot!);
      } finally {
        await page.viewport(...before);
      }
    },
  );

  it("measures the order edge only for a panel that needs it", async () => {
    await page.viewport(1280, 900);
    const el = await mountScreen();
    const pane = el.shadowRoot!.querySelector("[data-draft-pane]")!;
    await expect.poll(() => pane.getBoundingClientRect().left).toBeGreaterThan(0);
    const measure = vi.spyOn(pane, "getBoundingClientRect");
    try {
      el.requestUpdate();
      await el.updateComplete;
      expect(measure).not.toHaveBeenCalled();

      await openTableActions(el);
      expect(measure).toHaveBeenCalled();
    } finally {
      measure.mockRestore();
    }
  });

  it.each([
    ["name", "till-party-name-dialog", "Name the party"],
    ["guests", "till-party-guests-dialog", "Guests"],
  ])(
    "opens the %s editor over the order, keeping the active bill",
    async (action, editor, title) => {
      await page.viewport(390, 844);
      try {
        const el = await mountScreen({ activeTableId: "t5" });
        const sheet = await openTableActions(el);
        await userEvent.click(item(el, `[data-action="${action}"]`)!);
        await expect.element(page.getByRole("dialog", { name: new RegExp(title) })).toBeVisible();
        const panel = el.shadowRoot!.querySelector(editor)!.shadowRoot!.querySelector("wt-dialog")!;
        const dialog = panel.shadowRoot!.querySelector("dialog")!;
        const edges = () => {
          const { left, right, top, bottom } = dialog.getBoundingClientRect();
          return [Math.round(left), Math.round(right), Math.round(top), Math.round(bottom)];
        };
        expect(edges()).toEqual([0, 390, 0, 844]);

        await page.viewport(844, 390);
        const paneLeft = () =>
          Math.round(
            el.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left,
          );
        await expect.poll(paneLeft).toBeGreaterThan(0);
        await vi.waitFor(() => expect(edges()).toEqual([paneLeft(), 844, 0, 390]));
        const bar = el
          .shadowRoot!.querySelector(editor)!
          .shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!;
        expect(bar.querySelector(".back-label")?.textContent).toBe("5");
        expect(bar.querySelector(".subtitle")).toBeNull();
        await clickEditorBack(el.shadowRoot!.querySelector(editor)!);
        await expect.poll(() => el.shadowRoot!.querySelector(editor)).toBeNull();
        expect(el.orderId).toBe("wo-2");
        expect(focusOnMenu(el, sheet)).toBe(true);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("keeps the table in the title and puts the guest count and party name on their rows", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mountScreen({
        party: { ...twoTables, displayName: "Garcia", name: "Garcia" },
        activeTableId: "t5",
      });
      const bar = el.shadowRoot!.querySelector("[data-order-top-bar]")!;
      const picker = bar.querySelector("[data-bill-switcher]")!;
      const trigger = picker.shadowRoot!.querySelector("button")!;
      expect(trigger.getAttribute("aria-label")).toBe("t5 · Clint");
      expect(bar.shadowRoot!.querySelector("[part=subtitle]")).toBeNull();
      expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(getComputedStyle(trigger).fontSize).toBe("18px");

      const sheet = await openTableActions(el);
      await expect.element(page.getByRole("dialog", { name: "5", exact: true })).toBeVisible();
      expect(
        sheet.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
          '[data-action="guests"] wt-menu-row',
        )!.value,
      ).toBe(3);
      expect(
        sheet.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
          '[data-action="name"] wt-menu-row',
        )!.value,
      ).toBe("Garcia");
      await closePartyMenu(el);
      await userEvent.click(trigger);
      await commands.parkPointer();
      const title = picker.querySelector('[slot="trigger"]')!;
      const icon = title.querySelector("wt-icon")!;
      expect(getComputedStyle(icon).color).toBe(
        tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
      );
      expect(icon.getBoundingClientRect()).toMatchObject({ width: 14, height: 14 });
      expect(title.getBoundingClientRect().left).toBeGreaterThan(0);
      await userEvent.keyboard("{Escape}");
      expect(focusOnMenu(el, picker as HTMLElement)).toBe(true);
      expect(trigger.matches(":focus-visible")).toBe(true);
      const clip = bar.shadowRoot!.querySelector(".title")!.getBoundingClientRect();
      const button = trigger.getBoundingClientRect();
      const { outlineWidth, outlineOffset } = getComputedStyle(trigger);
      expect(parseFloat(outlineWidth)).toBeGreaterThan(0);
      const extension = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      expect(button.top - extension).toBeGreaterThanOrEqual(clip.top);
      expect(button.bottom + extension).toBeLessThanOrEqual(clip.bottom);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("keeps a wide sheet, and the frost behind it, on the order side", async () => {
    await pageAt(390, 844);
    try {
      const el = await mountScreen();
      const sheet = await openTableActions(el);
      const backdrop = sheet.shadowRoot!.querySelector("[popover]")!;
      const popup = actionSheetPart(backdrop);
      const order = () => el.shadowRoot!.querySelector("[data-draft-pane]")!;
      const edges = (element: Element) => {
        const { left, right } = element.getBoundingClientRect();
        return [Math.round(left), Math.round(right)];
      };
      const frost = () => {
        const { left, marginLeft, width } = getComputedStyle(backdrop, "::before");
        const start =
          backdrop.getBoundingClientRect().left + parseFloat(left) + parseFloat(marginLeft);
        return [start, start + parseFloat(width)].map(Math.round);
      };
      expect(edges(popup)).toEqual([0, 390]);
      expect(edges(backdrop)).toEqual([0, 390]);
      expect(frost()).toEqual([0, 390]);
      for (const [width, height] of [
        [844, 390],
        [1920, 1080],
      ] as const) {
        await page.viewport(width, height);
        await expect.poll(() => edges(order())[0]).toBeGreaterThan(0);
        await vi.waitFor(() => expect(edges(popup)).toEqual(edges(order())));
        expect(edges(backdrop)).toEqual([0, width]);
        const [start, end] = edges(order());
        expect(frost(), "past the line the column opens with").toEqual([start! + 1, end]);
      }
      await page.viewport(390, 844);
      await expect.poll(() => edges(popup)).toEqual([0, 390]);
    } finally {
      await resetPage();
      await page.viewport(1280, 900);
    }
  });

  async function joinForToday(el: TillTableOrderScreen, joinName: string | null) {
    el.tables = el.tables.map((row, index) => ({
      ...row,
      today: {
        placement: { x: 2 * index, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
        seats: null,
        fixed: false,
        takenOff: false,
        joinId: "joined",
        joinName,
        joinSeats: null,
        zoneRevision: 1,
      },
    }));
    await el.updateComplete;
  }

  it("uses the map separator for long and short joined Order titles", async () => {
    const el = await mountScreen();
    await joinForToday(el, null);
    const bar = el.shadowRoot!.querySelector("[data-order-top-bar]")!;
    expect(bar.querySelector("[data-bill-switcher]")!.getAttribute("label")).toBe(
      "t4 + t5 · Clint",
    );
    el.bills = [bills[1]!];
    await el.updateComplete;
    expect(textOf(bar.querySelector('[slot="title"]')!)).toBe("4 + 5");
  });

  it("opens table actions under the saved name of a joined table group", async () => {
    const el = await mountScreen({
      party: { ...twoTables, name: "Terrace long", displayName: "Terrace long" },
    });
    await joinForToday(el, "Terrace long");
    const sheet = await openTableActions(el);
    expect(sheet.querySelector("[data-open-table-menu] wt-menu-row")!.getAttribute("label")).toBe(
      "Terrace long",
    );
    await expect.element(page.getByRole("dialog", { name: "Terrace long" })).toBeVisible();
    expect(sheet.querySelector("[data-saved-name]")).toBeNull();
    expect(
      sheet.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
        '[data-action="guests"] wt-menu-row',
      )!.value,
    ).toBe(3);
  });

  it.each([
    ["en", "Join tables", "Split the table"],
    ["es", es["table.action_join"], es["table.action_split_table"]],
  ] as const)("shows the joined-table action labels in %s", async (locale, join, split) => {
    setLocale(locale);
    const el = await mountScreen();
    const sheet = await openTableActions(el);
    const joinButton = sheet.querySelector('[data-action="join"]')!;
    const splitButton = sheet.querySelector('[data-action="split-table"]')!;
    expect(joinButton.querySelector("wt-menu-row")!.getAttribute("label")).toBe(join);
    expect(splitButton.querySelector("wt-menu-row")!.getAttribute("label")).toBe(split);
    expect(splitButton.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  });

  it("reopens at the saved bill-request state when a toggle was refused", async () => {
    const el = await mountScreen({ requested: true, inShell: true });
    const events = capture(el, "request-bill");
    const sheet = await openTableActions(el);
    const trigger = sheet.querySelector<HTMLElement>("[data-open-table-menu]")!;
    const control = sheet.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!;

    expect(control.checked).toBe(true);
    await userEvent.click(control);
    expect(focusOnMenu(el, sheet)).toBe(true);
    expect(events).toEqual([{ requested: false }]);
    expect(menuOpen(sheet)).toBe(false);

    await userEvent.click(trigger);
    expect(menuOpen(sheet)).toBe(true);
    expect(control.checked).toBe(true);
  });

  it("keeps the bill controls and recorded allergy visible on a phone after a bill request", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(390, 844);
    try {
      const el = await mountScreen({ requested: true });
      el.allergyView = {
        partyId: twoTables.id,
        snapshot: {
          answer: "allergies",
          revision: 1,
          changedAt: null,
          changedBy: null,
          guests: [{ id: "guest", position: 0, who: "Ana", allergens: { milk: {} }, note: null }],
          ticks: [],
        },
        dishes: [],
      };
      await resized(el);
      expect(el.wide).toBe(false);
      expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
      const controls = el.shadowRoot!.querySelector("[data-order-top-bar]")!;
      const allergy = el.shadowRoot!.querySelector("[data-allergy-heading]")!;
      const change = allergy.querySelector("[data-allergy-change]")!;
      expect(change.checkVisibility()).toBe(true);
      expect(controls.checkVisibility()).toBe(true);
    } finally {
      await page.viewport(...before);
    }
  });

  it.each([false, true])(
    "toggles saved state %s when the Bill requested label is tapped",
    async (requested) => {
      const el = await mountScreen({ requested, inShell: true });
      const events = capture(el, "request-bill");
      const sheet = await openTableActions(el);
      const label = sheet
        .querySelector("wt-menu-row:has(wt-switch)")!
        .shadowRoot!.querySelector(".label")!;
      expect(getComputedStyle(label).cursor).toBe("pointer");
      await userEvent.click(label);
      expect(events).toEqual([{ requested: !requested }]);
      expect(menuOpen(sheet)).toBe(false);
      expect(focusOnMenu(el, sheet)).toBe(true);
    },
  );

  it("offers the table sheet and bill picker without an empty bill actions button", async () => {
    const el = await mountScreen({ orderId: undefined });
    expect(el.shadowRoot!.querySelector("[data-party-menu]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-bill-switcher] [data-new-bill]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-table-menu]")).toBeNull();
  });

  it.each([
    partyBill("wo-2", 2, "0.00"),
    partyBill("wo-2", 2, "18.00", { status: "placed", amountDue: "0.00", stillOwed: "0.00" }),
    partyBill("wo-2", 2, "10.00", {
      status: "placed",
      total: "30.00",
      hasPayments: true,
      holdsMoney: true,
      invoiceNumber: "A/1",
      correctives: ["R/1"],
      amountDue: "17.90",
      stillOwed: "-2.10",
    }),
  ])("leaves Pay available on a zero-due bill", async (zero) => {
    const el = await mountScreen({ bills: [zero] });
    expect(el.shadowRoot!.querySelector("[data-pay-sheet], till-tender-pay")).not.toBeNull();
  });

  it("names the bill ellipsis and keeps table actions one row inside it", async () => {
    const el = await mountScreen();

    expect(el.shadowRoot!.querySelectorAll("[data-table-menu]")).toHaveLength(1);
    expect(menu(el).tagName).toBe("WT-ROW-ACTIONS");
    expect(menu(el).getAttribute("label")).toBe("Bill actions");
    expect(menu(el).querySelector("[data-table-menu-bill] [data-table-menu-table]")).toBeNull();
    expect(menu(el).querySelectorAll("[data-open-table-menu]")).toHaveLength(1);
    const buttons = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")];
    expect(buttons.filter((button) => textOf(button) === "Table actions")).toEqual([]);
  });

  it("keeps the current bill's menu inside the order pane on a wide till", async () => {
    await page.viewport(1920, 1080);
    try {
      const el = await mountScreen();
      const sheet = menu(el);
      const trigger = sheet.shadowRoot!.querySelector("button")!;
      const icon = trigger.querySelector("wt-icon")!;
      expect([trigger.offsetWidth, trigger.offsetHeight]).toEqual([44, 44]);
      expect(icon.getBoundingClientRect().width).toBe(18);
      const orderLeft = () =>
        Math.round(el.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left);
      await expect.poll(orderLeft).toBeGreaterThan(0);
      await userEvent.click(trigger);
      const panel = actionSheetPart(sheet.shadowRoot!);
      const bounds = () => {
        const { left, right, bottom } = panel.getBoundingClientRect();
        return [left, right, bottom].map(Math.round);
      };
      const insideOrder = () => {
        const [left, right, bottom] = bounds();
        expect(left).toBeGreaterThanOrEqual(orderLeft());
        expect(right).toBeLessThanOrEqual(innerWidth);
        expect(bottom).toBe(innerHeight);
      };
      await vi.waitFor(insideOrder);
      await expect.element(page.getByRole("dialog", { name: "Bill 2 · €54.00" })).toBeVisible();

      await page.viewport(390, 844);
      await expect.poll(bounds).toEqual([0, 390, 844]);
      await page.viewport(1920, 1080);
      await expect.poll(orderLeft).toBeGreaterThan(0);
      await vi.waitFor(insideOrder);

      const table = await openTableActions(el);
      const tableBounds = () => actionSheetPart(table.shadowRoot!).getBoundingClientRect();
      await expect.poll(() => Math.round(tableBounds().left)).toBe(orderLeft());
      expect(Math.round(tableBounds().bottom)).toBe(innerHeight);
      await page.viewport(1180, 900);
      await resized(el);
      await expect.poll(() => Math.round(tableBounds().left)).toBe(orderLeft());
      expect(Math.round(tableBounds().bottom)).toBe(innerHeight);
      await userEvent.click(table.querySelector<HTMLElement>("[data-back-to-bill-menu]")!);
      await vi.waitFor(insideOrder);

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => sheet.hasAttribute("data-open")).toBe(false);
      await page.viewport(390, 844);
      await resized(el);
      await expect.poll(() => el.orderPaneInset).toBe(0);
      pastEarlyPress();
      await leaveMenuSheet(el);
      await userEvent.click(trigger);
      expect(bounds()[0]).toBe(0);
      await expect.poll(bounds).toEqual([0, 390, 844]);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("keeps the bill heading visible when the last action scrolls into view on a sideways phone", async () => {
    await page.viewport(844, 390);
    try {
      const el = await mountScreen();
      const sheet = menu(el);
      await userEvent.click(sheet.shadowRoot!.querySelector("button")!);
      const panel = actionSheetPart(sheet.shadowRoot!, "sheet");
      const heading = panel.querySelector("h2")!;
      const last = sheet.querySelector<HTMLElement>('[data-action="close-without-paying"]')!;
      const headingOffset = () =>
        heading.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      const initialOffset = headingOffset();
      expect(initialOffset).toBeGreaterThanOrEqual(0);
      expect(last.getBoundingClientRect().bottom).toBeGreaterThan(
        panel.getBoundingClientRect().bottom,
      );

      last.scrollIntoView({ block: "end" });

      await expect
        .poll(() => last.getBoundingClientRect().bottom)
        .toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
      expect(headingOffset()).toBeCloseTo(initialOffset);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("on a short window the shared sheet scrolls whole rows under a heading that stays in view", async () => {
    const rowsOf = (el: TillTableOrderScreen) => [
      ...menu(el).querySelectorAll<HTMLElement>("[data-table-menu-bill] > button"),
    ];
    try {
      const { el } = await inWideShell(1024, 768, {
        lines: [line],
        orderId: "wo-2",
        party: twoTables,
        bills,
        tables: twoTables.tableIds.map((id) => table(id, twoTables)),
      });
      const sheet = menu(el);
      await userEvent.click(sheet.shadowRoot!.querySelector("button")!);
      const rows = rowsOf(el);
      expect(rows.length).toBeGreaterThanOrEqual(6);
      const tall = Math.round(rows[0]!.getBoundingClientRect().height);

      await page.viewport(1024, 300);
      await resized(el);
      const panel = actionSheetPart(sheet.shadowRoot!, "sheet");
      const heading = panel.querySelector("h2")!;
      const last = rows.at(-1)!;
      await Promise.all(sheet.shadowRoot!.getAnimations().map((running) => running.finished));
      await expect
        .poll(() => last.getBoundingClientRect().bottom)
        .toBeGreaterThan(panel.getBoundingClientRect().bottom);
      expect(rows.map((row) => Math.round(row.getBoundingClientRect().height))).toEqual(
        rows.map(() => tall),
      );
      const headingTop = heading.getBoundingClientRect().top;

      last.scrollIntoView({ block: "end" });

      await expect.poll(() => last.getBoundingClientRect().bottom).toBeLessThanOrEqual(300);
      expect(last.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        heading.getBoundingClientRect().bottom,
      );
      expect(heading.getBoundingClientRect().top).toBeCloseTo(headingTop);
      expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("heads the bill's actions with Pay's figure, its unsent dishes counted", async () => {
    const draftStore = new DraftStore();
    draftStore.appendLines([{ product: beer, quantity: "2" }]);
    const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: [beer],
      menus: menuOf([beer]),
      lines: [],
      orderId: "wo-1",
      party: twoTables,
      bills: [partyBill("wo-1", 1, "7.60"), partyBill("wo-2", 2, "54.00")],
      draftStore,
    });
    await leaveMenuSheet(el);
    const pay = el.shadowRoot!.querySelector(
      "[data-order-foot-bar] [data-foot='pay'] .foot-amount",
    );

    expect(pay?.textContent?.trim()).toBe("€13.60");
    expect(billActionsOf(el).name).toBe("Bill 1 · €13.60");
  });

  it("keeps an owing bill's actions under its label", async () => {
    const el = await mountScreen();

    expect(billActionsOf(el)).toEqual({
      name: "Bill 2 · €54.00",
      items: [
        "Print the bill",
        "Full invoice",
        "New bill",
        "Move dishes",
        "Merge bills",
        "Move this bill",
        "Name this bill",
        "Discount the bill",
        "Close without paying",
      ],
    });
  });

  it("offers Split a table only at two or more tables", async () => {
    const el = await mountScreen({ party: switcherParty });

    expect(partyMenu(el).querySelector('[data-action="split-table"]')).toBeNull();
    expect(partyMenu(el).querySelector('[data-action="join"]')).not.toBeNull();
  });

  it("a paid bill with a receipt offers Full invoice before Print the receipt", async () => {
    const paid = partyBill("wo-2", 2, "0.00", {
      status: "settled",
      total: "54.00",
      receiptAvailable: true,
      hasPayments: true,
    });
    const el = await mountScreen({ bills: [paid] });

    const bill = billActionsOf(el);
    expect(bill.name).toBe("Bill 2 · Paid");
    expect(bill.items).toContain("Name this bill");
    expect(bill.items).toContain("Print the receipt");
    expect(bill.items).toContain("Full invoice");
    expect(bill.items.indexOf("Full invoice")).toBeLessThan(
      bill.items.indexOf("Print the receipt"),
    );
    const opened = capture(el, "paid-order-receipt");
    item(el, "[data-choose-bill-invoice]")!.click();
    expect(opened).toEqual([expect.objectContaining({ id: "wo-2" })]);
    expect(item(el, "[data-bill-receipt]")).not.toBeNull();
  });

  it.each([
    { outstanding: "0.00", overpaid: "5.00", shown: "€5.00 overpaid" },
    { outstanding: "0.00", overpaid: "5.00", whole: "9.00", shown: "€9.00 overpaid" },
    { outstanding: "0.00", overpaid: undefined, whole: "17.00", shown: "€17.00 overpaid" },
    { outstanding: "3.00", overpaid: undefined, shown: "€3.00" },
  ])(
    "a closed bill paid over its total, or one a refund left owing ($shown), offers Full invoice but is not shown as Paid",
    async ({ outstanding, overpaid, whole, shown }) => {
      const paid = partyBill("wo-2", 2, outstanding, {
        status: "settled",
        total: "54.00",
        receiptAvailable: true,
        hasPayments: true,
        ...(overpaid === undefined ? {} : { overpaid }),
        ...(whole === undefined ? {} : { wholeOverpaid: whole }),
      });
      const el = await mountScreen({ bills: [partyBill("wo-1", 1, "10.00"), paid] });

      const bill = billActionsOf(el);
      expect(bill.name).toBe(`Bill 2 · ${shown}`);
      expect(bill.items).toContain("Full invoice");
      const opened = capture(el, "paid-order-receipt");
      item(el, "[data-choose-bill-invoice]")!.click();
      expect(opened).toEqual([expect.objectContaining({ id: "wo-2" })]);
      const row = el.shadowRoot!.querySelector<HTMLElement & { value: unknown }>(
        '[data-bill-switcher] [data-switch-bill="wo-2"] wt-menu-row',
      )!;
      expect(row.value).toBe(shown);
      expect(row.shadowRoot!.querySelector('wt-icon[name="check"]')).toBeNull();
    },
  );

  it.each([
    { deferred: true as const },
    { cancelled: true as const },
    { invoiceType: "F1" as const },
    { latestCustomer: "Guest" },
    { receiptAvailable: false },
  ])("excludes a paid receipt with %o", async (over) => {
    const paid = partyBill("wo-2", 2, "0.00", {
      status: "settled",
      total: "54.00",
      receiptAvailable: true,
      ...over,
    });
    const el = await mountScreen({ bills: [paid] });
    expect(billActionsOf(el).items).not.toContain("Full invoice");
  });

  it.each<[string, Parameters<typeof mountScreen>[0], Partial<PartyBill>, boolean]>([
    ["a receipt with nobody waiting", {}, {}, true],
    ["a full invoice, or a customer waiting", {}, { invoiceType: "F1" }, true],
    ["no receipt", {}, { receiptAvailable: false }, false],
    ["no right to take orders", { takesOrders: false }, {}, false],
    ["full invoices off", { fullInvoices: false }, {}, false],
  ])(
    "offers Full invoice on a reopened bill whatever its document is: %s",
    async (_, till, over, is) => {
      const issued = { invoiceNumber: "A-1", receiptAvailable: true, reopened: true };
      const reopened = partyBill("wo-2", 2, "0.00", { ...issued, ...over });
      const el = await mountScreen({ bills: [reopened], ...till });
      expect(billActionsOf(el).items.includes("Full invoice")).toBe(is);
    },
  );

  it("a presented bill with a receipt and no payments offers Close without paying", async () => {
    const presented = partyBill("wo-2", 2, "54.00", { status: "placed", receiptAvailable: true });
    const el = await mountScreen({ bills: [presented] });

    expect(billActionsOf(el).items).toContain("Close without paying");
    expect(item(el, '[data-action="close-without-paying"]')).not.toBeNull();
    expect(billActionsOf(el).items).toContain("Full invoice");
  });

  it("a presented full invoice naming a customer offers Close without paying and Reopen bill, each asking for that bill", async () => {
    const named = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      receiptAvailable: true,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345678",
        legalName: "Acme SL",
        address: "High Street 1",
        countryCode: "ES",
      },
    });
    const el = await mountScreen({ bills: [named] });

    expect(item(el, "[data-bill-receipt]")).not.toBeNull();
    const closing = capture(el, "close-without-paying");
    item(el, '[data-action="close-without-paying"]')!.click();
    expect(closing).toEqual([{ workingOrderId: "wo-2" }]);
    const split = capture(el, "split-after-print-bill");
    item(el, "[data-split-after-print]")!.click();
    expect(split).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it("a presented full invoice naming no customer still offers Close without paying", async () => {
    const unnamed = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      receiptAvailable: true,
      invoiceType: "F1",
      recipient: null,
    });
    const el = await mountScreen({ bills: [unnamed] });

    expect(item(el, '[data-action="close-without-paying"]')).not.toBeNull();
  });

  it("a presented bill with a receipt and no payments offers Reopen bill, which asks to reopen that bill", async () => {
    const presented = partyBill("wo-2", 2, "54.00", { status: "placed", receiptAvailable: true });
    const el = await mountScreen({ bills: [presented] });

    expect(billActionsOf(el).items).toContain("Reopen bill");
    const split = capture(el, "split-after-print-bill");
    item(el, "[data-split-after-print]")!.click();
    expect(split).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it("a presented bill its guests left unpaid offers Reopen bill", async () => {
    const left = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      receiptAvailable: true,
      leftUnpaid: true,
    });
    const el = await mountScreen({ bills: [left] });

    expect(item(el, "[data-split-after-print]")).not.toBeNull();
  });

  it("offers a person who may not take payment no Reopen bill, and still Close without paying", async () => {
    const presented = partyBill("wo-2", 2, "54.00", { status: "placed", receiptAvailable: true });
    const el = await mountScreen({ bills: [presented], takesPayment: false });

    expect(item(el, '[data-action="close-without-paying"]')).not.toBeNull();
    expect(item(el, "[data-split-after-print]")).toBeNull();
  });

  it("offers Reopen bill on a printed bill with payments", async () => {
    const part = partyBill("wo-3", 3, "20.00", {
      status: "placed",
      total: "54.00",
      receiptAvailable: true,
      hasPayments: true,
    });
    const el = await mountScreen({ bills: [part], orderId: "wo-3" });

    const split = capture(el, "split-after-print-bill");
    item(el, "[data-split-after-print]")!.click();
    expect(split).toEqual([{ workingOrderId: "wo-3" }]);
  });

  it("offers no Reopen bill on an unprinted bill, and on a printed full invoice holding a payment offers Reopen bill alone", async () => {
    const named = partyBill("wo-2", 2, "20.00", {
      status: "placed",
      total: "54.00",
      receiptAvailable: true,
      hasPayments: true,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345678",
        legalName: "Acme SL",
        address: "High Street 1",
        countryCode: "ES",
      },
    });
    const unprinted = partyBill("wo-4", 4, "54.00", { status: "placed", receiptAvailable: false });
    const unprintedEl = await mountScreen({ bills: [unprinted], orderId: "wo-4" });
    expect(item(unprintedEl, "[data-split-after-print]")).toBeNull();

    const el = await mountScreen({ bills: [named], orderId: "wo-2" });
    const split = capture(el, "split-after-print-bill");
    item(el, "[data-split-after-print]")!.click();
    expect(split).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it("a presented bill with an invoice number offers no Full invoice", async () => {
    const issued = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      receiptAvailable: true,
      invoiceNumber: "F-0007",
    });
    const el = await mountScreen({ bills: [issued] });

    expect(billActionsOf(el).items).not.toContain("Full invoice");
    expect(item(el, "[data-choose-bill-invoice]")).toBeNull();
  });

  it("offers no Full invoice while full invoices are off", async () => {
    const el = await mountScreen({ fullInvoices: false });

    expect(billActionsOf(el).items).not.toContain("Full invoice");
    expect(item(el, "[data-choose-bill-invoice]")).toBeNull();
  });

  it.each([
    [1, "desde la\u00a001:17"],
    [15, "desde las\u00a015:17"],
  ] as const)("uses the Spanish article for local seating hour %i", async (hour, expected) => {
    setLocale("es");
    const openedAt = new Date(2026, 9, 10, hour, 17).toISOString();
    try {
      const el = await mountScreen({ party: { ...namedParty, openedAt }, activeTableId: "t5" });
      const sheet = await openTableActions(el);
      expect(sheet.querySelector("[data-table-summary]")?.textContent).toContain(expected);
    } finally {
      setLocale("en");
    }
  });

  it("offers a kitchen note alongside Move and Join before a party is seated", async () => {
    const el = await mountScreen({ party: null, bills: [], orderId: "wo-9" });
    expect(menu(el)).toBeNull();
    expect(
      [...partyMenu(el).querySelectorAll("[data-action]")].map((row) =>
        row.getAttribute("data-action"),
      ),
    ).toEqual(["kitchen-note", "move", "join"]);
  });

  it("names the bill menu in Spanish", async () => {
    setLocale("es");
    const el = await mountScreen();
    expect(billActionsOf(el).name).toBe("Cuenta 2 · 54,00 €");
    expect(menu(el).getAttribute("label")).toBe("Acciones de cuenta");
  });

  it("each copy sends its own event", async () => {
    const el = await mountScreen();
    const adjust = capture(el, "adjust");
    const invoice = capture(el, "choose-bill-invoice");

    item(el, "[data-discount-bill]")!.click();
    item(el, "[data-choose-bill-invoice]")!.click();

    expect(adjust).toEqual([
      {
        kind: "discount",
        target: {
          lineId: null,
          name: "4 and 5 · Bill 2 · Clint",
          quantity: null,
          total: expect.anything(),
          unitTotal: null,
        },
        refocus: expect.any(Function),
      },
    ]);
    expect(invoice).toEqual([{ workingOrderId: "wo-2", revision: 6 }]);
  });

  it("Print the receipt and Close without paying send their events for the bill on screen", async () => {
    const paid = partyBill("wo-1", 1, "0.00", { status: "settled", receiptAvailable: true });
    const presented = partyBill("wo-2", 2, "54.00", { status: "placed", receiptAvailable: true });
    const el = await mountScreen({ bills: [paid, presented], orderId: "wo-1" });
    const reprint = capture(el, "reprint-bill");
    item(el, "[data-bill-receipt]")!.click();
    expect(reprint).toEqual([{ workingOrderId: "wo-1" }]);

    el.orderId = "wo-2";
    await el.updateComplete;
    const closing = capture(el, "close-without-paying");
    item(el, '[data-action="close-without-paying"]')!.click();
    expect(closing).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it("Print the bill sends end-meal for the bill on screen", async () => {
    const el = await mountScreen();
    const printed = capture(el, "end-meal");

    await userEvent.click(menu(el).shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(menu(el).shadowRoot!));
    await userEvent.click(item(el, '[data-action="print-bill"]')!);

    expect(printed).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it("Print the bill sends nothing while the screen is busy", async () => {
    const el = await mountScreen({ busy: true });
    const printed = capture(el, "end-meal");

    item(el, '[data-action="print-bill"]')!.click();

    expect(printed).toEqual([]);
  });

  it("shows Print the bill unavailable while another bill's print has no answer yet", async () => {
    const el = await mountScreen({ billPrintPending: true });

    const print = item(el, '[data-action="print-bill"]') as HTMLElement & { disabled: boolean };

    expect(print.disabled).toBe(true);
    expect((item(el, '[data-action="name-bill"]') as typeof print).disabled).toBe(false);
  });

  it("offers no Print the bill while a payment's answer is unknown", async () => {
    const el = await mountScreen();
    el.paymentConfirmation = {
      tender: { method: "cash", amount: "12.00" },
      outstanding: "10.00",
    };
    await el.updateComplete;

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it("offers no Print the bill while a part payment on the bill is held", async () => {
    const el = await mountScreen();
    el.billPaymentHeld = true;
    await el.updateComplete;

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it("offers no Print the bill on a new bill with no dishes, which the server says owes nothing", async () => {
    const empty = partyBill("wo-2", 2, "0.00");
    const el = await mountScreen({ bills: [empty], lines: [] });

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it("offers Print the bill on a bill whose dishes were all given away, which prints at 0.00", async () => {
    const given = partyBill("wo-2", 2, "0.00");
    const el = await mountScreen({ bills: [given] });

    expect(item(el, '[data-action="print-bill"]')).not.toBeNull();
  });

  it("offers no Print the bill to a person who may not take payment", async () => {
    const el = await mountScreen({ takesPayment: false });

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it("offers no Print the bill for a bill that needs paper where receipts may not print", async () => {
    const el = await mountScreen();
    el.canPrintReceipt = false;
    await el.updateComplete;

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it.each([
    ["A4", { medium: "a4", pagePrinterId: "printer-1" }],
    ["email", { medium: "email", recipient: "guest@example.test" }],
  ] as const)(
    "offers Print the bill for a full invoice going to %s where receipts may not print",
    async (_medium, invoiceDelivery) => {
      const el = await mountScreen({
        bills: [partyBill("wo-2", 2, "54.00", { invoiceType: "F1", invoiceDelivery })],
      });
      el.canPrintReceipt = false;
      await el.updateComplete;

      expect(item(el, '[data-action="print-bill"]')).not.toBeNull();
    },
  );

  it("offers Print the bill on a presented bill with no invoice number", async () => {
    const presented = partyBill("wo-2", 2, "54.00", { status: "placed" });
    const el = await mountScreen({ bills: [presented] });

    expect(billActionsOf(el).items).toContain("Print the bill");
  });

  it("names Print the bill in Spanish", async () => {
    setLocale("es");
    const el = await mountScreen();

    expect(billActionsOf(el).items).toContain("Imprimir la cuenta");
  });

  it.each([
    [
      "a printed bill",
      partyBill("wo-2", 2, "54.00", {
        status: "placed",
        invoiceNumber: "F-0007",
        receiptAvailable: true,
      }),
    ],
    ["a bill left unpaid", partyBill("wo-2", 2, "54.00", { status: "placed", leftUnpaid: true })],
    [
      "a paid bill",
      partyBill("wo-2", 2, "0.00", { status: "settled", total: "54.00", receiptAvailable: true }),
    ],
    ["an abandoned bill", partyBill("wo-2", 2, "0.00", { status: "abandoned" })],
  ])("offers no Print the bill on %s", async (_name, bill) => {
    const el = await mountScreen({ bills: [bill] });

    expect(item(el, '[data-action="print-bill"]')).toBeNull();
  });

  it("a printed bill not yet paid offers Print the receipt, sent for the bill on screen", async () => {
    const printed = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      invoiceNumber: "F-0007",
      receiptAvailable: true,
    });
    const el = await mountScreen({ bills: [printed] });
    const reprint = capture(el, "reprint-bill");

    expect(billActionsOf(el).items).toContain("Print the receipt");
    item(el, "[data-bill-receipt]")!.click();

    expect(reprint).toEqual([{ workingOrderId: "wo-2" }]);
  });

  it.each([
    [
      "printed and not yet paid",
      partyBill("wo-2", 2, "54.00", {
        status: "placed",
        invoiceNumber: "F-0007",
        receiptAvailable: true,
      }),
    ],
    [
      "paid",
      partyBill("wo-2", 2, "0.00", { status: "settled", total: "54.00", receiptAvailable: true }),
    ],
  ])("offers no Print the receipt of a bill %s where none may print", async (_name, bill) => {
    const el = await mountScreen({ bills: [bill] });
    expect(item(el, "[data-bill-receipt]")).not.toBeNull();

    el.canPrintReceipt = false;
    await el.updateComplete;

    expect(item(el, "[data-bill-receipt]")).toBeNull();
  });

  it("an open bill with no receipt offers no Print the receipt", async () => {
    const el = await mountScreen();

    expect(item(el, "[data-bill-receipt]")).toBeNull();
  });

  async function closeBillPanel(panel: HTMLElement, via: "back" | "escape") {
    const closed = new Promise((resolve) =>
      panel.addEventListener("wt-close", resolve, { once: true }),
    );
    if (via === "back") {
      await userEvent.click(
        panelBackButton(panel.querySelector<HTMLElement>("[data-action-back]")!),
      );
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await closed;
  }

  it("choosing Merge bills opens its picker, and Back closes it", async () => {
    const el = await mountScreen();
    await userEvent.click(menu(el));
    await userEvent.click(item(el, '[data-action="merge"]')!);
    await el.updateComplete;

    const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-action-panel]")!;
    expect(panel.querySelector("[data-target-picker]")!.checkVisibility()).toBe(true);
    expect(panel.querySelector('[data-target="wo-1"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-drawer]")).toBeNull();

    await closeBillPanel(panel, "back");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
  });

  describe("A803 LOOK F5: the bill's items are those the server takes in the bill's state", () => {
    const paid = partyBill("wo-2", 2, "0.00", {
      status: "settled",
      total: "54.00",
      receiptAvailable: true,
      hasPayments: true,
    });
    const presented = partyBill("wo-2", 2, "54.00", {
      status: "placed",
      receiptAvailable: true,
      invoiceNumber: "F-0007",
    });
    const billItem = (el: TillTableOrderScreen, selector: string) =>
      menu(el).querySelector<HTMLElement>(`[data-table-menu-bill] ${selector}`);

    // moveDishes and mergeBills refuse a `bill.paid` or `bill.presented` bill on screen
    // (apps/server/src/bill-actions.ts, refuseClosedBill).
    it.each([
      ["a paid bill", paid],
      ["a presented bill", presented],
    ])("%s offers no Move dishes or Merge bills", async (_, bill) => {
      const el = await mountScreen({ bills: [bill] });

      expect(billItem(el, '[data-action="move-dishes"]')).toBeNull();
      expect(billItem(el, '[data-action="merge"]')).toBeNull();
      expect(billActionsOf(el).items).not.toContain("Move dishes");
      expect(billActionsOf(el).items).not.toContain("Merge bills");
    });

    it("a paid bill keeps Name this bill, Print the receipt and Reopen bill", async () => {
      const el = await mountScreen({ bills: [paid] });

      expect(billActionsOf(el).items).toEqual([
        "Full invoice",
        "Print the receipt",
        "New bill",
        "Name this bill",
        "Reopen bill",
      ]);
    });

    // A refund leaves the bill's own total and `holdsMoney` as they were.
    it.each<[string, boolean, Partial<PartyBill>, Partial<BillPaymentView>[] | null]>([
      ["refunded to 0.00", false, {}, [{}]],
      ["refunded to 0.00, its payments not read yet", true, {}, null],
      ["corrected to 0.00 with no payment", false, { hasPayments: false }, null],
      ["corrected to 0.00 with no dish left to charge", false, { total: "0.00" }, null],
      ["with a payment on account left", true, {}, [{ hasTicket: true, left: "18.90" }]],
      ["with its payment on account given back", false, {}, [{ hasTicket: true, left: "0.00" }]],
      ["corrected in part", true, { amountDue: "8.00" }, [{}]],
      ["that came to 0.00 uncorrected", true, { correctives: [], total: "0.00" }, null],
    ])("a paid bill %s offers Reopen bill: %s", async (_, offered, over, payments) => {
      const zero = { correctives: ["R/1"], amountDue: "0.00", holdsMoney: true as const };
      const bill = { ...paid, ...zero, ...over };
      const el = await mountScreen({ bills: [bill] });
      el.billBalance = payments && {
        ...footerBalance,
        workingOrderId: "wo-2",
        payments: payments.map((over) => ({ ...pendingCard, state: "received", ...over })),
      };
      await el.updateComplete;

      expect(billActionsOf(el).items.includes("Reopen bill")).toBe(offered);
    });

    it.each([
      ["a paid bill of someone who takes no payments", paid, false],
      ["a bill closed as a deferred payment", { ...paid, deferred: true as const }, true],
      ["a paid bill with no receipt", { ...paid, receiptAvailable: false }, true],
      ["a paid bill once recorded as left unpaid", { ...paid, leftUnpaid: true }, true],
      ["an open bill", partyBill("wo-2", 2, "54.00"), true],
    ])("offers no Reopen bill on %s", async (_, bill, takesPayment) => {
      const el = await mountScreen({ bills: [bill], takesPayment });

      expect(billActionsOf(el).items).toContain("Name this bill");
      expect(billActionsOf(el).items).not.toContain("Reopen bill");
    });

    it.each([
      ["paid bill with food to come offers", {}, true],
      ["bill overpaid only by its advance never offers", { wholeOverpaid: "17.00" }, false],
    ])("a %s Move this bill", async (_, over, offered) => {
      const el = await mountScreen({ bills: [{ ...paid, ...over }] });
      const ungrouped = [row("line-1", "Beer", "1.000", { workingOrderId: "wo-2" })];
      el.currentOrders = current({ groups: [], ungrouped });
      await el.updateComplete;

      expect(billActionsOf(el).items.includes("Move this bill")).toBe(offered);
    });

    it("a presented bill keeps Name this bill, Move this bill, Print the receipt, Reopen bill and Close without paying", async () => {
      const el = await mountScreen({ bills: [presented] });

      expect(billActionsOf(el).items).toEqual([
        "Print the receipt",
        "New bill",
        "Move this bill",
        "Name this bill",
        "Reopen bill",
        "Close without paying",
      ]);
    });

    it("a presented bill with no invoice number still offers Full invoice", async () => {
      const unnumbered = partyBill("wo-2", 2, "54.00", {
        status: "placed",
        receiptAvailable: true,
      });
      const el = await mountScreen({ bills: [unnumbered] });

      expect(billActionsOf(el).items).toEqual([
        "Print the bill",
        "Full invoice",
        "Print the receipt",
        "New bill",
        "Move this bill",
        "Name this bill",
        "Reopen bill",
        "Close without paying",
      ]);
    });

    it("an open bill holding a payment keeps Move dishes", async () => {
      const el = await mountScreen({
        bills: [partyBill("wo-2", 2, "40.00", { total: "54.00", hasPayments: true })],
      });

      expect(billItem(el, '[data-action="move-dishes"]')).not.toBeNull();
    });

    it("an open bill holding a payment offers Merge bills and Move dishes", async () => {
      const el = await mountScreen({
        bills: [
          partyBill("wo-2", 2, "40.00", { total: "54.00", hasPayments: true }),
          partyBill("wo-3", 3, "20.00", { total: "20.00" }),
        ],
      });

      expect(billItem(el, '[data-action="merge"]')).not.toBeNull();
      expect(billItem(el, '[data-action="move-dishes"]')).not.toBeNull();
      expect(
        ["merge", "move-dishes", "name-bill"].map((action) =>
          billItem(el, `[data-action="${action}"]`)?.querySelector("wt-icon")?.getAttribute("name"),
        ),
      ).toEqual(["table-join", "menu-open", "table-tag"]);
    });

    it.each([
      ["open", [], {}],
      ["placed", [line], { receiptAvailable: true }],
    ] as const)(
      "a cancelled %s bill waiting for its refunds offers no Full invoice, Move dishes, Merge bills or Move this bill",
      async (status, lines, over) => {
        const waiting = partyBill("wo-2", 2, "0.00", {
          total: "0.00",
          overpaid: "6.00",
          hasPayments: true,
          status,
          cancelled: true,
          ...over,
        });
        const el = await mountScreen({
          bills: [waiting, partyBill("wo-3", 3, "20.00")],
          lines: [...lines],
        });

        const { items } = billActionsOf(el);
        expect(items).toEqual(expect.arrayContaining(["New bill", "Name this bill"]));
        for (const row of [
          "Full invoice",
          "Move dishes",
          "Merge bills",
          "Move this bill",
          "Reopen bill",
          "Close without paying",
        ])
          expect(items).not.toContain(row);
        expect(partyMenu(el).querySelector("[data-open-table-menu]")).not.toBeNull();
      },
    );

    it("an open bill holding no payment, beside one that does, still offers Move dishes but no Merge bills", async () => {
      const el = await mountScreen({
        bills: [
          partyBill("wo-2", 2, "54.00", { total: "54.00" }),
          partyBill("wo-3", 3, "10.00", { total: "20.00", hasPayments: true }),
        ],
      });

      expect(billItem(el, '[data-action="move-dishes"]')).not.toBeNull();
      expect(billItem(el, '[data-action="merge"]')).toBeNull();
    });
  });

  describe("the ⋮'s copies keep the guards of the controls they copy", () => {
    it("a paid bill without a receipt offers no Print the receipt", async () => {
      const paid = partyBill("wo-2", 2, "0.00", {
        status: "settled",
        total: "54.00",
        receiptAvailable: false,
        hasPayments: true,
      });
      const el = await mountScreen({ bills: [paid] });

      expect(billActionsOf(el).items).toContain("Name this bill");
      expect(item(el, "[data-bill-receipt]")).toBeNull();
    });

    it("holds the bill-request switch during a party command and Full invoice while busy", async () => {
      const commanding = await mountScreen({ groupCommandBusy: true });
      const busy = await mountScreen({ busy: true });

      expect(
        commanding.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "[data-bill-request]",
        )!.disabled,
      ).toBe(true);
      expect(
        commanding.shadowRoot!.querySelector<HTMLButtonElement>("[data-choose-bill-invoice]")!
          .disabled,
      ).toBe(false);
      expect(
        busy.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>("[data-bill-request]")!
          .disabled,
      ).toBe(false);
      expect(
        busy.shadowRoot!.querySelector<HTMLButtonElement>("[data-choose-bill-invoice]")!.disabled,
      ).toBe(true);
    });

    it("a step or window item does nothing while the screen is busy", async () => {
      const el = await mountScreen({ busy: true });
      await userEvent.click(menu(el));
      await userEvent.click(item(el, '[data-action="merge"]')!);
      await openTableActions(el);
      await userEvent.click(item(el, '[data-action="name"]')!);
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
    });
  });

  describe("a step chosen from the ⋮ is shown and takes focus; leaving it returns focus to the ⋮", () => {
    const sent = (lineNo: number): TabLine => ({
      ...line,
      id: `line-${lineNo}`,
      lineNo,
      name: `Dish ${lineNo}`,
      sentAt: "2026-10-31T20:00:00.000Z",
    });
    const three = [
      partyBill("wo-1", 1, "10.00"),
      partyBill("wo-2", 2, "54.00", { billName: "Ana" }),
      partyBill("wo-3", 3, "0.00", { status: "settled", total: "8.00", hasPayments: true }),
    ];
    /** The panel's step heading has focus. */
    const focusOnStep = (el: TillTableOrderScreen) =>
      el.shadowRoot!.activeElement ===
      el.shadowRoot!.querySelector("[data-action-panel] :is(h2, [data-action-heading])");

    it("in Spanish at 1024x768: Merge bills opens with its heading focused; Back and Escape return to the ⋮", async () => {
      setLocale("es");
      await page.viewport(1024, 768);
      try {
        const el = await mountScreen({ bills: three });
        el.lines = [1, 2, 3, 4].map(sent);
        await el.updateComplete;
        await userEvent.click(menu(el));
        await userEvent.click(item(el, '[data-action="merge"]')!);
        await el.updateComplete;

        const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-action-panel]")!;
        const dialog = panel.shadowRoot!.querySelector("dialog")!;
        expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight + 1);
        expect(dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        await expect.poll(() => focusOnStep(el)).toBe(true);
        await userEvent.keyboard("{Tab}");
        expect(el.shadowRoot!.activeElement).toBe(panel.querySelector('[data-target="wo-1"]'));

        await closeBillPanel(panel, "back");
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
        expect(focusOnMenu(el)).toBe(true);

        await userEvent.click(menu(el));
        await userEvent.click(item(el, '[data-action="merge"]')!);
        await el.updateComplete;
        await expect.poll(() => focusOnStep(el)).toBe(true);
        await closeBillPanel(
          el.shadowRoot!.querySelector<HTMLElement>("[data-action-panel]")!,
          "escape",
        );
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
        expect(focusOnMenu(el)).toBe(true);
      } finally {
        await page.viewport(1280, 900);
      }
    });

    it("a second step replacing the first takes focus too, and Back from it returns to the first", async () => {
      const el = await mountScreen({ bills: three });
      el.personId = "me";
      el.splitRead = { partyRevision: 3, bills: [] };
      await openTableActions(el);
      await userEvent.click(item(el, '[data-action="split-table"]')!);
      await el.updateComplete;
      expect(focusOnStep(el)).toBe(true);
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-target="t5"]')!);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-split-picker")).not.toBeNull();
      expect(focusOnStep(el)).toBe(true);
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('[data-target="t5"]')).not.toBeNull();
      expect(focusOnStep(el)).toBe(true);
      await userEvent.keyboard("{Escape}");
      expect(focusOnMenu(el, partyMenu(el))).toBe(true);
    });

    it("a redraw with no step or window closing leaves focus where it is", async () => {
      const el = await mountScreen();
      const switcher = el.shadowRoot!.querySelector<HTMLElement>("[data-bill-switcher]")!;
      switcher.focus();
      expect(el.shadowRoot!.activeElement).toBe(switcher);

      el.bills = bills.map((bill) => ({ ...bill }));
      await el.updateComplete;
      el.groupCommandBusy = true;
      await el.updateComplete;
      el.lines = [{ ...line, quantity: "2.000" }];
      await el.updateComplete;
      expect(el.shadowRoot!.activeElement).toBe(switcher);
    });

    it("Move dishes keeps focus out of the bill switcher and returns it to the opener on a bill change", async () => {
      const el = await mountScreen();
      await userEvent.click(menu(el));
      await userEvent.click(item(el, '[data-action="move-dishes"]')!);
      await expect.poll(() => focusOnStep(el)).toBe(true);
      el.shadowRoot!.querySelector<HTMLElement>("[data-bill-switcher]")!.focus();
      expect(focusOnStep(el)).toBe(true);
      el.orderId = "wo-1";
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
      expect(focusOnMenu(el)).toBe(true);
    });
  });

  describe("A1234: focus returns to the menu that opened a window", () => {
    it.each([
      {
        control: "[data-bill-switcher]",
        remaining: [partyBill("wo-1", 1, "10.00"), partyBill("wo-3", 3, "0.00")],
      },
      { control: "[data-party-menu]", remaining: [] },
    ])(
      "focuses $control when the open naming window loses its bill",
      async ({ control, remaining }) => {
        const el = await mountScreen();
        await userEvent.click(menu(el).shadowRoot!.querySelector("button")!);
        await slidIn(actionSheetPart(menu(el).shadowRoot!));
        await userEvent.click(item(el, '[data-action="name-bill"]')!);
        expect(el.shadowRoot!.querySelector("till-bill-name-dialog")).not.toBeNull();

        el.orderId = undefined;
        el.bills = remaining;
        await el.updateComplete;

        expect(el.shadowRoot!.querySelector("till-bill-name-dialog")).toBeNull();
        expect(menu(el)).toBeNull();
        await expect.poll(() => focusOnMenu(el, el.shadowRoot!.querySelector(control)!)).toBe(true);
      },
    );

    it("Name the party: Back, Escape and Save", async () => {
      const el = await mountScreen();
      const dialog = () => el.shadowRoot!.querySelector("till-party-name-dialog")!;

      await userEvent.click(
        (await openTableActions(el)).querySelector<HTMLElement>('[data-action="name"]')!,
      );
      await el.updateComplete;
      await dialog().updateComplete;
      const closed = new Promise<void>((resolve) =>
        dialog().addEventListener("party-name-cancel", () => resolve(), { once: true }),
      );
      await clickEditorBack(dialog());
      await closed;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
      expect(focusOnMenu(el, partyMenu(el))).toBe(true);

      await userEvent.click(
        (await openTableActions(el)).querySelector<HTMLElement>('[data-action="name"]')!,
      );
      await el.updateComplete;
      await dialog().updateComplete;
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
      await el.updateComplete;
      expect(focusOnMenu(el, partyMenu(el))).toBe(true);

      await userEvent.click(
        (await openTableActions(el)).querySelector<HTMLElement>('[data-action="name"]')!,
      );
      await el.updateComplete;
      await dialog().updateComplete;
      dialog().dispatchEvent(
        new CustomEvent("party-name-confirm", {
          detail: { name: "Ana" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      expect(focusOnMenu(el, partyMenu(el))).toBe(true);
    });

    it("Name this bill and Guests", async () => {
      const el = await mountScreen();

      item(el, '[data-action="name-bill"]')!.click();
      await el.updateComplete;
      const naming = el.shadowRoot!.querySelector("till-bill-name-dialog")!;
      await naming.updateComplete;
      const named = new Promise<void>((resolve) =>
        naming.addEventListener("bill-name-cancel", () => resolve(), { once: true }),
      );
      await clickEditorBack(naming);
      await named;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-bill-name-dialog")).toBeNull();
      expect(focusOnMenu(el)).toBe(true);

      (document.activeElement as HTMLElement | null)?.blur();
      const table = await openTableActions(el);
      await userEvent.click(table.querySelector<HTMLElement>('[data-action="guests"]')!);
      await el.updateComplete;
      const counting = el.shadowRoot!.querySelector("till-party-guests-dialog")!;
      await counting.updateComplete;
      const closed = new Promise<void>((resolve) =>
        counting.addEventListener("party-guests-cancel", () => resolve(), { once: true }),
      );
      await clickEditorBack(counting);
      await closed;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
      expect(focusOnMenu(el, partyMenu(el))).toBe(true);
    });
  });
});

describe("A1760-2: Merge bills is offered only when its picker lists a bill", () => {
  const dishes = partyBill("wo-2", 2, "4.50");

  it("is not offered on the party's only bill with dishes, but is beside a second open bill with nothing paid", async () => {
    const alone = await mountScreen({ bills: [dishes] });
    expect(billActionsOf(alone).items).not.toContain("Merge bills");

    const paired = await mountScreen({ bills: [partyBill("wo-1", 1, "10.00"), dishes] });
    expect(billActionsOf(paired).items).toContain("Merge bills");
  });

  it.each([
    ["a paid bill", partyBill("wo-1", 1, "10.00", { status: "settled", outstanding: "0.00" })],
    ["a presented bill", partyBill("wo-1", 1, "10.00", { status: "placed" })],
  ])(
    "is not offered on an open bill beside only %s, which its picker cannot list",
    async (_, beside) => {
      const el = await mountScreen({ bills: [beside, dishes] });

      expect(billActionsOf(el).items).not.toContain("Merge bills");
    },
  );

  it("is offered on an open bill beside another open bill with nothing paid", async () => {
    const el = await mountScreen({
      bills: [
        partyBill("wo-1", 1, "10.00", { status: "settled", outstanding: "0.00" }),
        dishes,
        partyBill("wo-3", 3, "6.00"),
      ],
    });

    expect(billActionsOf(el).items).toContain("Merge bills");
  });
});

describe("a reopened bill and Merge bills", () => {
  const reopened = partyBill("wo-1", 1, "10.00", { reopened: true, receiptAvailable: true });
  const dishes = partyBill("wo-2", 2, "4.50");

  it("offers no Merge on a reopened bill, nor a reopened bill as the partner", async () => {
    const bills = [reopened, dishes];
    const own = await mountScreen({ bills, orderId: "wo-1" });
    expect(billActionsOf(own).items).toContain("Move dishes");
    expect(billActionsOf(own).items).not.toContain("Merge bills");

    const beside = await mountScreen({ bills });
    expect(billActionsOf(beside).items).not.toContain("Merge bills");

    const third = await mountScreen({ bills: [...bills, partyBill("wo-3", 3, "6.00")] });
    await userEvent.click(menu(third));
    await userEvent.click(item(third, '[data-action="merge"]')!);
    await third.updateComplete;
    const panel = third.shadowRoot!.querySelector<HTMLElement>("[data-action-panel]")!;
    expect(panel.querySelector('[data-target="wo-3"]')).not.toBeNull();
    expect(panel.querySelector('[data-target="wo-1"]')).toBeNull();
  });

  it("still offers a reopened bill to Move dishes", async () => {
    const el = await mountScreen({ bills: [reopened, dishes] });
    await userEvent.click(menu(el));
    await userEvent.click(item(el, '[data-action="move-dishes"]')!);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[data-move-dishes-to="wo-1"]')).not.toBeNull();
  });
});

describe("Email in the menu, and Print the bill, Send or Close, no changes at the foot, on a reopened bill", () => {
  const owes = { reopened: true, receiptAvailable: true, invoiceNumber: "A/1", hasPayments: true };
  const reopened = partyBill("wo-1", 1, "10.00", owes);
  const overpaid = partyBill("wo-1", 1, "-9.50", { ...owes, total: "54.00", overpaid: "9.50" });
  const settled = partyBill("wo-1", 1, "0.00", { ...owes, total: "54.00" });
  const ways = { print: true, email: true, waiting: false };
  type Shown = Partial<TillTableOrderScreen>;
  const oneBeer = () => {
    const store = new DraftStore();
    store.appendLines([{ product: beer, quantity: "1" }]);
    return store;
  };

  async function rows(bill: PartyBill, { emails = {}, ...over }: Shown & { emails?: object } = {}) {
    const press = vi.fn();
    const paidBill = {
      buttons: () => ({ ...ways, ...emails }),
      closes: () => ({ ...ways, invoice: null }),
      press,
      emailStep: () => null,
      leave: () => {},
      changing: () => false,
    } as never;
    const el = await mountScreen({ bills: [bill], orderId: "wo-1" });
    Object.assign(el, { paidBill, ...over });
    await el.updateComplete;
    pastEarlyPress();
    const row = (action: string) => item(el, `[data-action="${action}"]`) as HTMLButtonElement;
    const offered = billActionsOf(el).items.filter((label) =>
      ["Print the bill", "Email", "Close, no changes"].includes(label!),
    );
    const feet = [
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
        "[data-order-foot-bar] [data-foot]",
      ),
    ];
    const foot = feet.map((button) => button.textContent!.replace(/\s+/g, " ").trim());
    const right = feet.find((button) => button.dataset.foot !== "pay");
    return { el, press, offered, foot, right, email: row("email-bill") };
  }
  const PAY = "Pay €10.00";

  it.each([
    ["that owes", reopened, [PAY]],
    ["that is overpaid", overpaid, []],
  ])(
    "offers Print the bill at the foot of a changed bill %s, and asks for it once pressed",
    async (_, bill, pay) => {
      const { el, press, foot, right } = await rows(bill);
      expect(foot).toEqual([...pay, "Print the bill"]);
      expect(right!.variant).toBe(pay.length ? "secondary" : "primary");
      const asked = vi.fn();
      el.addEventListener("end-meal", (event) => asked((event as CustomEvent).detail));
      right!.click();
      expect(asked.mock.calls).toEqual([[{ workingOrderId: "wo-1" }]]);
      expect(press).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["that owes", reopened, [PAY]],
    ["that is overpaid", overpaid, []],
  ])(
    "offers Close, no changes at the foot while nothing on a bill %s has changed",
    async (_, bill, pay) => {
      const { press, foot, right } = await rows(bill, { emails: { unchanged: true } });
      expect(foot).toEqual([...pay, "Close, no changes"]);
      right!.click();
      expect(press.mock.calls).toEqual([["wo-1", "close"]]);
    },
  );

  it.each([
    ["that owes", reopened],
    ["that is overpaid", overpaid],
  ])(
    "offers Email first in the menu of a bill %s, with an arrow, and it opens the email window",
    async (_, bill) => {
      const { el, press, email } = await rows(bill);
      expect(billActionsOf(el).items[0]).toBe("Email");
      expect(email.querySelector("wt-menu-row")!.hasAttribute("chevron")).toBe(true);
      email.click();
      expect(press.mock.calls).toEqual([["wo-1", "email"]]);
    },
  );

  it.each<[string, PartyBill, Parameters<typeof rows>[1], string[], string[]]>([
    ["not reopened", partyBill("wo-1", 1, "10.00"), {}, ["Print the bill"], [PAY, "Send"]],
    ["without Take payments", reopened, { takesPayment: false, canSettle: false }, [], ["Send"]],
    ["while a payment has no answer", reopened, { billPaymentHeld: true }, [], [PAY, "Send"]],
    [
      "where the box cannot email",
      reopened,
      { emails: { email: false } },
      [],
      [PAY, "Print the bill"],
    ],
    ["where receipts may not print", reopened, { canPrintReceipt: false }, ["Email"], [PAY]],
    ["overpaid where receipts may not print", overpaid, { canPrintReceipt: false }, ["Email"], []],
    [
      "unchanged where receipts may not print",
      reopened,
      { canPrintReceipt: false, emails: { unchanged: true } },
      ["Email"],
      [PAY, "Close, no changes"],
    ],
    [
      "holding a dish not sent",
      reopened,
      { draftStore: oneBeer() },
      ["Email"],
      ["Pay €13.00", "Send 1"],
    ],
    [
      "unchanged holding a dish not sent",
      reopened,
      { emails: { unchanged: true }, draftStore: oneBeer() },
      ["Email"],
      ["Pay €13.00", "Send 1"],
    ],
    [
      "holding a dish not sent, where receipts may not print",
      reopened,
      { canPrintReceipt: false, draftStore: oneBeer() },
      ["Email"],
      ["Pay €13.00", "Send 1"],
    ],
    [
      "just sent, its dishes still to be read",
      reopened,
      { emails: { unchanged: true }, ordersBeforeLastSend: true },
      ["Email"],
      [PAY, "Send"],
    ],
    [
      "whose unsent dishes are not read",
      reopened,
      { emails: { unchanged: true }, billDraftReady: false },
      ["Email"],
      [PAY, "Send"],
    ],
    [
      "with a New order kept to look at",
      reopened,
      { emails: { unchanged: true }, retainedDraft: { lines: [] } as never },
      ["Email"],
      [PAY, "Send"],
    ],
    [
      "whose dishes are newer than its total",
      reopened,
      { emails: { unchanged: true }, linesRead: { billId: "wo-1", settled: false }, revision: 99 },
      ["Email"],
      [PAY, "Send"],
    ],
    [
      "for a person who takes no orders",
      reopened,
      { draftStore: null },
      ["Email"],
      [PAY, "Print the bill"],
    ],
    [
      "overpaid for a person who takes no orders",
      overpaid,
      { draftStore: null },
      ["Email"],
      ["Print the bill"],
    ],
  ])("offers only what it may on a bill %s", async (_, bill, till, menu, expected) => {
    const { offered, foot } = await rows(bill, till);
    expect(offered).toEqual(menu);
    expect(foot).toEqual(expected);
  });

  it("leaves a bill with nothing to pay or give back to its closing button", async () => {
    const { offered, foot } = await rows(settled, { emails: { unchanged: true } });
    expect(offered).toEqual([]);
    expect(foot).toEqual(["Print receipt", "Email receipt"]);
  });

  it.each<[string, Parameters<typeof rows>[1]]>([
    ["the address is read or another change is out", { emails: { waiting: true } }],
    ["the screen is busy", { busy: true }],
    ["a print waits for its answer", { billPrintPending: true }],
  ])("greys Email and the foot's button while %s", async (_, till) => {
    for (const unchanged of [{}, { unchanged: true }]) {
      const { email, right } = await rows(reopened, {
        ...till,
        emails: { ...unchanged, ...till?.emails },
      });
      expect([email.disabled, right!.disabled]).toEqual([true, true]);
      cleanupWidgets();
    }
  });
});

describe("A1760: Close this bill on an empty bill", () => {
  const empty = partyBill("wo-2", 2, "0.00");
  const other = partyBill("wo-1", 1, "10.00");

  it("ends an open bill with no dishes, no draft and no payment, in place of Move dishes", async () => {
    const el = await mountScreen({ bills: [other, empty], lines: [] });

    const { items } = billActionsOf(el);
    expect(items.at(-1)).toBe("Close this bill");
    expect(items).not.toContain("Move dishes");
    expect(items).toContain("Merge bills");
  });

  it.each([
    ["the party's only bill", [empty]],
    [
      "the party's only bill beside a closed one",
      [partyBill("wo-1", 1, "0.00", { status: "abandoned" }), empty],
    ],
  ])("is not offered on %s, and neither are Move dishes or Merge bills", async (_, bills) => {
    const el = await mountScreen({ bills, lines: [] });

    const { items } = billActionsOf(el);
    expect(items).not.toContain("Close this bill");
    expect(items).not.toContain("Move dishes");
    expect(items).not.toContain("Merge bills");
  });

  it.each([
    ["a paid bill", partyBill("wo-1", 1, "10.00", { status: "settled", outstanding: "0.00" })],
    ["a bill its guests left unpaid", partyBill("wo-1", 1, "10.00", { leftUnpaid: true })],
  ])("is offered beside %s", async (_, beside) => {
    const el = await mountScreen({ bills: [beside, empty], lines: [] });

    expect(billActionsOf(el).items.at(-1)).toBe("Close this bill");
  });

  it.each([
    ["a sent dish", { lines: [line] }],
    ["a payment", { bills: [other, partyBill("wo-2", 2, "0.00", { hasPayments: true })] }],
    ["a presented bill", { bills: [other, partyBill("wo-2", 2, "0.00", { status: "placed" })] }],
  ])("is not offered on a bill with %s", async (_, over) => {
    const el = await mountScreen({ bills: [other, empty], lines: [], ...over });

    expect(billActionsOf(el).items).not.toContain("Close this bill");
  });

  it("is not offered while a bill with a total is still loading its dishes, and Move dishes stays", async () => {
    const el = await mountScreen({ bills: [other, partyBill("wo-2", 2, "7.50")], lines: [] });

    expect(billActionsOf(el).items).not.toContain("Close this bill");
    expect(billActionsOf(el).items).toContain("Move dishes");
  });

  it("is not offered while the bill's draft holds a dish, and Move dishes stays", async () => {
    const draftStore = new DraftStore();
    draftStore.appendLines([{ product: beer, quantity: "1" }]);
    const el = await mountScreen({ bills: [other, empty], lines: [], draftStore });

    expect(billActionsOf(el).items).not.toContain("Close this bill");
    expect(billActionsOf(el).items).toContain("Move dishes");
  });

  it("asks to close the bill on screen with no confirming step, and reads Cerrar esta cuenta in Spanish", async () => {
    await page.viewport(1280, 900);
    const el = await mountScreen({ bills: [other, empty], lines: [] });
    const closes = capture(el, "close-bill");

    await userEvent.click(menu(el).shadowRoot!.querySelector("button")!);
    await slidIn(actionSheetPart(menu(el).shadowRoot!));
    await userEvent.click(item(el, '[data-action="close-bill"]')!);

    expect(closes).toEqual([{ workingOrderId: "wo-2" }]);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(billActionsOf(el).items.at(-1)).toBe("Cerrar esta cuenta");
  });

  it("Close this bill sends nothing while the screen is busy", async () => {
    const el = await mountScreen({ bills: [other, empty], lines: [], busy: true });
    const closes = capture(el, "close-bill");

    item(el, '[data-action="close-bill"]')!.click();

    expect(closes).toEqual([]);
  });
});
