import { table4 } from "../../test/party-app-fixture.js";
import { toCorrect } from "../../test/table-warning.js";
import { sentCurrent } from "../../test/sent-row-fixtures.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import {
  cleanupWidgets,
  menuOpen,
  mountWidget,
  pageAt,
  resetPage,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import {
  billChoiceText,
  openBillSwitcher,
  partyBill,
  switcherParty,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { beer, leaveMenuSheet, menuOf } from "./till-table-order-screen.test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";

const one = [partyBill("wo-1", 1, "38.50")];
const three = [
  partyBill("wo-3", 3, "0.00", { status: "settled", total: "12.00" }),
  partyBill("wo-1", 1, "67.00"),
  partyBill("wo-2", 2, "54.00", { billName: "Clint" }),
];

async function mountScreen(
  bills: PartyBill[],
  orderId: string | undefined,
  party: TableParty | null = switcherParty,
) {
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products: [],
    lines: [],
    orderId,
    party,
    bills,
  });
  await leaveMenuSheet(el);
  return el;
}

const switcher = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-bill-switcher]");
const closedLabel = (el: TillTableOrderScreen) => switcher(el)!.getAttribute("label");
const billMenu = (el: TillTableOrderScreen) => el.shadowRoot!.querySelector("[data-table-menu]")!;
const billHeading = (el: TillTableOrderScreen) => billMenu(el).getAttribute("sheet-heading");
/** The open list's items in order: each bill's row text, then "New bill". */
const items = (el: TillTableOrderScreen) =>
  [...switcher(el)!.querySelectorAll("[data-switch-bill], [data-new-bill]")].map((item) =>
    [
      billChoiceText(item, "label"),
      billChoiceText(item, "value"),
      ...[...item.querySelectorAll(".bill-row-unsent, [data-bill-row-unsent-mark]")].map(
        (note) => note.textContent,
      ),
    ]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
  );

function capture(el: TillTableOrderScreen, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe("A803 switcher: the table screen's bill switcher", () => {
  it("frames the table menu just like the bill menu before the first bill", async () => {
    const frame = (menu: Element) =>
      getComputedStyle(menu.shadowRoot!.querySelector('[part="trigger"]')!).border;
    const dots = (menu: Element) =>
      menu.shadowRoot!.querySelector("wt-icon")!.getBoundingClientRect().width;
    const table = await mountScreen([], undefined);
    const menu = table.shadowRoot!.querySelector("[data-party-menu]")!;
    const bill = billMenu(await mountScreen(one, "wo-1"));
    expect(frame(bill)).toContain("solid");
    expect(frame(menu)).toBe(frame(bill));
    expect(dots(menu)).toBe(dots(bill));
  });

  it("one bill has no picker and its menu shows what it owes and New bill", async () => {
    const el = await mountScreen(one, "wo-1");
    expect(switcher(el)).toBeNull();
    expect(billHeading(el)).toBe("Bill 1 · €38.50");
    expect(billMenu(el).querySelectorAll('[data-action="new-bill"]')).toHaveLength(1);
  });

  it("lines up the selected tick, the empty check column and the New bill icon", async () => {
    const el = await mountScreen(three, "wo-2");
    const menu = switcher(el)!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const state = (selector: string) =>
      menu.querySelector(selector)!.querySelector<HTMLElementTagNameMap["wt-icon"]>("wt-icon");
    const unselected = state('[data-switch-bill="wo-1"]')!;
    const selected = state('[data-switch-bill="wo-2"]')!;
    const add = state("[data-new-bill]")!;
    expect(selected?.getAttribute("name")).toBe("check");
    expect(add?.getAttribute("name")).toBe("plus");
    expect(getComputedStyle(unselected).visibility).toBe("hidden");
    expect(unselected.getBoundingClientRect().width).toBe(selected.getBoundingClientRect().width);
    expect(selected.getBoundingClientRect().left).toBe(add.getBoundingClientRect().left);
  });

  it("three bills: rows in number order with what each owes, Paid, a name, and who has unsent dishes", async () => {
    const party: TableParty = {
      ...switcherParty,
      unsentDrafts: [
        {
          billId: "wo-2",
          billNumber: 2,
          ownerId: "p-ana",
          ownerName: "Ana",
          lineCount: 1,
          dishCount: 3,
          savedAt: "2026-10-31T10:00:00.000Z",
        },
      ],
    };
    const el = await mountScreen(three, "wo-1", party);

    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(items(el)).toEqual([
      "Bill 1 €67.00",
      "Bill 2 · Clint €54.00 Ana has an unsent order: 3 items",
      "Bill 3 Paid",
      "New bill",
    ]);
    const current = switcher(el)!.querySelector('[data-switch-bill="wo-1"]')!;
    expect(current.getAttribute("aria-checked")).toBe("true");
    expect(
      switcher(el)!.querySelector('[data-switch-bill="wo-2"]')!.getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("counts the unsent dishes on the bill on screen, as Pay does, and leaves another bill at what the box says it owes", async () => {
    const draftStore = new DraftStore();
    draftStore.appendLines([{ product: beer, quantity: "2" }]);
    const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: [beer],
      menus: menuOf([beer]),
      lines: [],
      orderId: "wo-1",
      party: switcherParty,
      bills: [partyBill("wo-1", 1, "7.60"), partyBill("wo-2", 2, "54.00")],
      draftStore,
    });
    await leaveMenuSheet(el);
    const pay = el.shadowRoot!.querySelector(
      "[data-order-foot-bar] [data-foot='pay'] .foot-amount",
    );

    expect(pay?.textContent?.trim()).toBe("€13.60");
    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(billHeading(el)).toBe("Bill 1 · €13.60");
    expect(items(el)).toEqual(["Bill 1 €13.60", "Bill 2 €54.00", "New bill"]);
  });

  it("uses the bill name on the title and in the naming row, with the bill number and amount in the menu heading", async () => {
    const el = await mountScreen(three, "wo-2");

    expect(closedLabel(el)).toBe("4 · Clint");
    expect(billHeading(el)).toBe("Bill 2 · €54.00");
    const nameRow = billMenu(el).querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      '[data-action="name-bill"] wt-menu-row',
    );
    expect(nameRow?.value).toBe("Clint");
    const title = switcher(el)!.querySelector(".bill-switcher-trigger")!;
    const table = title.querySelector(".bill-switcher-table")!;
    const name = title.querySelector(".bill-switcher-name")!;
    expect(Number(getComputedStyle(table).fontWeight)).toBeGreaterThan(
      Number(getComputedStyle(name).fontWeight),
    );
  });

  it("says Deferred payment, with no ✓, for a bill closed as a deferred payment", async () => {
    const bills = [
      partyBill("wo-3", 3, "0.00", { status: "settled", total: "12.00", deferred: true }),
      partyBill("wo-1", 1, "67.00"),
    ];
    const el = await mountScreen(bills, "wo-3");

    const trigger = switcher(el)!.querySelector<HTMLElement>('[slot="trigger"]')!;
    expect(trigger.textContent!.replace(/\s+/g, " ").trim()).toBe("4 · Bill 3");
    expect(billHeading(el)).toBe("Bill 3 · Deferred payment");
    expect(items(el)).toEqual(["Bill 1 €67.00", "Bill 3 Deferred payment", "New bill"]);
    const deferred = switcher(el)!.querySelector('[data-switch-bill="wo-3"] wt-menu-row')!;
    expect(deferred.shadowRoot!.querySelector('wt-icon[name="check"]')).toBeNull();
  });

  it("the switcher shows an overpaid bill's excess, not an amount owed", async () => {
    const bills = [
      partyBill("wo-1", 1, "0.00", { total: "10.00", overpaid: "5.00", hasPayments: true }),
      partyBill("wo-2", 2, "30.00"),
    ];
    const el = await mountScreen(bills, "wo-1");

    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(billHeading(el)).toBe("Bill 1 · €5.00 overpaid");
    expect(items(el)).toEqual(["Bill 1 €5.00 overpaid", "Bill 2 €30.00", "New bill"]);
  });

  it("another bill's row reads what the box says it still owes: a printed €72.00 bill with a €20.00 deposit off its receipt and a €22.00 credit reads €30.00, as its own chip does", async () => {
    const corrected = partyBill("wo-4", 4, "52.00", {
      status: "placed",
      total: "72.00",
      hasPayments: true,
      receiptAvailable: true,
      invoiceNumber: "A/2",
      correctives: ["R/1"],
      amountDue: "30.00",
      stillOwed: "30.00",
    });
    const el = await mountScreen([partyBill("wo-1", 1, "67.00"), corrected], "wo-1");

    expect(items(el)).toEqual(["Bill 1 €67.00", "Bill 4 €30.00", "New bill"]);
    const shown = await mountScreen([partyBill("wo-1", 1, "67.00"), corrected], "wo-4");
    expect(closedLabel(shown)).toBe("4 · Bill 4");
    expect(billHeading(shown)).toBe("Bill 4 · €30.00");
  });

  it("another bill's row reads €0.00, never below zero, when the box counts it as overpaid but sends no excess", async () => {
    const overpaid = partyBill("wo-4", 4, "12.00", {
      status: "placed",
      total: "72.00",
      hasPayments: true,
      receiptAvailable: true,
      invoiceNumber: "A/2",
      correctives: ["R/1", "R/2"],
      amountDue: "32.20",
      stillOwed: "-7.80",
    });
    const el = await mountScreen([partyBill("wo-1", 1, "67.00"), overpaid], "wo-1");

    expect(items(el)).toEqual(["Bill 1 €67.00", "Bill 4 €0.00", "New bill"]);
  });

  it("the switcher shows a bill closed again paid over its total by its excess, and one a refund left owing by what it owes, neither as Paid", async () => {
    const bills = [
      partyBill("wo-3", 3, "0.00", {
        status: "settled",
        total: "20.50",
        overpaid: "9.50",
        hasPayments: true,
      }),
      partyBill("wo-1", 1, "67.00"),
      partyBill("wo-2", 2, "3.00", { status: "settled", total: "20.00", hasPayments: true }),
    ];
    const el = await mountScreen(bills, "wo-1");

    expect(items(el)).toEqual([
      "Bill 1 €67.00",
      "Bill 2 €3.00",
      "Bill 3 €9.50 overpaid",
      "New bill",
    ]);
    for (const id of ["wo-2", "wo-3"]) {
      const row = switcher(el)!.querySelector(`[data-switch-bill="${id}"] wt-menu-row`)!;
      expect(row.shadowRoot!.querySelector('wt-icon[name="check"]')).toBeNull();
    }
  });

  it("heads a closed bill a refund left owing, on screen, with what it owes, not Paid", async () => {
    const owing = partyBill("wo-2", 2, "3.00", {
      status: "settled",
      total: "20.00",
      hasPayments: true,
    });
    const el = await mountScreen([partyBill("wo-1", 1, "67.00"), owing], "wo-2");

    expect(billHeading(el)).toBe("Bill 2 · €3.00");
  });

  it("says Paid for a paid bill on screen", async () => {
    const el = await mountScreen(three, "wo-3");

    expect(closedLabel(el)).toBe("4 · Bill 3");
    expect(billHeading(el)).toBe("Bill 3 · Paid");
    expect(items(el)).toContain("Bill 3 Paid");
    const row = switcher(el)!.querySelector('[data-switch-bill="wo-3"] wt-menu-row')!.shadowRoot!;
    const tick = row.querySelector('wt-icon[name="check"]');
    expect(tick?.shadowRoot?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(tick!).color).toBe(
      getComputedStyle(row.querySelector(".value")!).color,
    );
  });

  it("New bill is the last picker item with several bills", async () => {
    const el = await mountScreen(three, "wo-1");
    const all = [...switcher(el)!.querySelectorAll<HTMLElement>("button")];
    expect(all.at(-1)!.hasAttribute("data-new-bill")).toBe(true);
    expect(all.filter((item) => item.hasAttribute("data-new-bill"))).toHaveLength(1);
  });

  it("after Bill 2 is merged away the list shows Bill 1 and Bill 3, and the title stays on Bill 1", async () => {
    const merged = three.map((bill) =>
      bill.workingOrderId === "wo-2"
        ? { ...bill, status: "abandoned" as const, billNumber: null, outstanding: "0.00" }
        : bill,
    );
    const el = await mountScreen(merged, "wo-1");

    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(billHeading(el)).toBe("Bill 1 · €67.00");
    expect(items(el)).toEqual(["Bill 1 €67.00", "Bill 3 Paid", "New bill"]);
  });

  it("a table holding Bills 1 and 4 names the selected Bill 4", async () => {
    const el = await mountScreen(
      [partyBill("wo-1", 1, "67.00"), partyBill("wo-4", 4, "21.00")],
      "wo-4",
    );

    expect(closedLabel(el)).toBe("4 · Bill 4");
    expect(billHeading(el)).toBe("Bill 4 · €21.00");
  });

  it("choosing the bill on screen dispatches nothing", async () => {
    const el = await mountScreen(three, "wo-1");
    const seen = capture(el, "switch-bill");

    switcher(el)!.querySelector<HTMLElement>('[data-switch-bill="wo-1"]')!.click();

    expect(seen).toEqual([]);
  });

  it("New bill is drawn quiet and marked aria-disabled while one is out, and a tap on it then sends nothing", async () => {
    const el = await mountScreen(three, "wo-1");
    const seen = capture(el, "new-bill");
    const newBill = () => switcher(el)!.querySelector<HTMLElement>("[data-new-bill]")!;
    expect(newBill().hasAttribute("aria-disabled")).toBe(false);
    const paintedLabel = () =>
      getComputedStyle(newBill().querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!)
        .color;
    const idle = getComputedStyle(newBill()).color;
    expect(paintedLabel()).toBe(idle);

    el.newBillBusy = true;
    await el.updateComplete;
    newBill().click();

    expect(newBill().getAttribute("aria-disabled")).toBe("true");
    expect(paintedLabel()).toBe(getComputedStyle(newBill()).color);
    expect(paintedLabel()).not.toBe(idle);
    expect(seen).toEqual([]);
  });

  it("keeps the wide bill panel in the order pane and the amount clear of a long name", async () => {
    await pageAt(820, 1180, 130);
    try {
      const billName = "W".repeat(40);
      const el = await mountScreen([...one, partyBill("wo-2", 2, "54.00", { billName })], "wo-1");
      const picker = switcher(el)!;
      const trigger = picker.shadowRoot!.querySelector("button")!;
      await userEvent.click(trigger);
      const popup = picker.shadowRoot!.querySelector("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      const row = picker.querySelector('[data-switch-bill="wo-2"] wt-menu-row')!.shadowRoot!;
      const label = row.querySelector(".label")!;
      const owes = row.querySelector(".value")!;
      expect(getComputedStyle(label).fontSize).toBe("18px");
      expect(getComputedStyle(owes).fontSize).toBe("18px");
      const bounds = actionSheetPart(popup, "sheet").getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(el.orderPaneInset);
      expect(bounds.width).toBeLessThanOrEqual(420);
      expect(
        owes.getBoundingClientRect().left - label.getBoundingClientRect().right,
      ).toBeGreaterThanOrEqual(16);
      expect(owes.getBoundingClientRect().right).toBeLessThan(bounds.right);
    } finally {
      await resetPage();
    }
  });

  it("keeps the short table name and arrow readable beside a long bill name on a phone", async () => {
    await pageAt(390, 844);
    try {
      const billName = "Birthday party by the window ".repeat(4).trim();
      const el = await mountScreen([...one, partyBill("wo-2", 2, "54.00", { billName })], "wo-2");
      const picker = switcher(el)!;
      const trigger = picker.shadowRoot!.querySelector("button")!;
      const label = picker.querySelector<HTMLElement>(".bill-switcher-name")!;
      const table = picker.querySelector<HTMLElement>(".bill-switcher-table")!;
      const arrow = picker.querySelector('[slot="trigger"] wt-icon[name="dropdown-chevron"]')!;
      expect(label.textContent).toBe(billName);
      expect(table.textContent).toBe("4 ·");
      expect(billHeading(el)).toBe("Bill 2 · €54.00");
      expect(
        billMenu(el).querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
          '[data-action="name-bill"] wt-menu-row',
        )?.value,
      ).toBe(billName);
      expect(getComputedStyle(label).fontWeight).toBe("400");
      expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
      expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
      expect(table.scrollWidth).toBe(table.clientWidth);
      expect(table.getBoundingClientRect().right).toBeLessThan(label.getBoundingClientRect().left);
      expect(label.getBoundingClientRect().right).toBeLessThan(arrow.getBoundingClientRect().left);
      expect(arrow.getBoundingClientRect().right).toBeLessThan(
        trigger.getBoundingClientRect().right,
      );
      expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      const square = arrow.getBoundingClientRect();
      expect([square.width, square.height]).toEqual([14, 14]);
      const drawn = arrow.shadowRoot!.querySelector("path")!.getBBox();
      expect((drawn.width * square.width) / 16).toBeCloseTo(8.3, 0);
    } finally {
      await resetPage();
    }
  });

  it.each([
    ["en", "€1,234.56"],
    ["es", "1234,56\u00a0€"],
    ["gl-ES", "1\u00a0234,56\u00a0€"],
  ])(
    "in %s, keeps the amount on one line beside a long name in the phone sheet",
    async (locale, said) => {
      await pageAt(390, 844, 130);
      try {
        setLocale(locale);
        const billName = "W".repeat(40);
        const el = await mountScreen(
          [...one, partyBill("wo-2", 2, "1234.56", { billName })],
          "wo-1",
        );
        const picker = switcher(el)!;
        await userEvent.click(picker.shadowRoot!.querySelector("button")!);
        const row = picker.querySelector('[data-switch-bill="wo-2"] wt-menu-row')!.shadowRoot!;
        const amount = row.querySelector(".value")!;
        expect(amount.textContent).toBe(said);
        expect(getComputedStyle(amount).fontSize).toBe("18px");
        const text = document.createRange();
        text.selectNodeContents(amount);
        expect(text.getClientRects()).toHaveLength(1);
      } finally {
        await resetPage();
      }
    },
  );

  it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "in %s, keeps the bill's name clear and whole beside a card payment in progress on a phone",
    async (locale) => {
      await pageAt(390, 844, 130);
      try {
        setLocale(locale);
        const waiting = { hasPayments: true, reserved: "54.00" };
        const billName = "Birthday party by the window";
        const el = await mountScreen(
          [
            ...one,
            partyBill("wo-2", 2, "54.00", waiting),
            partyBill("wo-3", 3, "54.00", { ...waiting, billName }),
          ],
          "wo-1",
        );
        const picker = switcher(el)!;
        await userEvent.click(picker.shadowRoot!.querySelector("button")!);
        const sheet = actionSheetPart(picker.shadowRoot!, "sheet");
        await slidIn(sheet);
        const textBox = (node: Element) => {
          const text = document.createRange();
          text.selectNodeContents(node);
          return text.getBoundingClientRect();
        };
        for (const id of ["wo-2", "wo-3"]) {
          const choice = picker.querySelector(`[data-switch-bill="${id}"]`)!;
          const row = choice.querySelector("wt-menu-row")!.shadowRoot!;
          const name = textBox(row.querySelector(".label")!);
          const said = textBox(row.querySelector(".value")!);
          expect.soft(billChoiceText(choice, "value")).toBe(t("bill_pay.reserved"));
          expect.soft(said.left - name.right).toBeGreaterThanOrEqual(8);
          expect.soft(name.left).toBeGreaterThanOrEqual(choice.getBoundingClientRect().left);
          expect.soft(said.right).toBeLessThanOrEqual(sheet.getBoundingClientRect().right);
          expect.soft(said.bottom).toBeLessThanOrEqual(choice.getBoundingClientRect().bottom);
          expect
            .soft(page.getByRole("menuitemradio", { name: t("bill_pay.reserved") }).elements())
            .toContain(choice);
        }
      } finally {
        await resetPage();
      }
    },
  );

  it("paints a named, divided sheet with roomy rows on a phone", async () => {
    await pageAt(390, 844);
    try {
      const el = await mountScreen(three, "wo-2");
      el.style.setProperty("--wt-menu-row-label-size", "var(--wt-font-size-md)");
      const picker = switcher(el)!;
      await userEvent.click(picker.shadowRoot!.querySelector("button")!);
      const sheet = actionSheetPart(picker.shadowRoot!, "sheet");
      await slidIn(sheet);
      const heading = (sheet.getRootNode() as ShadowRoot).getElementById(
        sheet.getAttribute("aria-labelledby")!,
      );
      const rows = [...picker.querySelectorAll<HTMLElement>("[data-switch-bill]")];
      expect(heading?.textContent).toBe("Bills · 4");
      expect(getComputedStyle(heading!).textTransform).toBe("none");
      expect(getComputedStyle(actionSheetPart(picker.shadowRoot!, "handle")).width).toBe("40px");
      expect(rows.map((row) => row.getBoundingClientRect().height)).toEqual([52, 52, 52]);
      expect(getComputedStyle(rows[0]!).borderBlockEndWidth).toBe("1px");
      const current = rows[1]!;
      const icon = current.querySelector("wt-icon")!;
      const row = current.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".row")!;
      expect(getComputedStyle(row).fontSize).toBe("16px");
      expect(icon.getAttribute("name")).toBe("check");
      const tick = icon.getBoundingClientRect();
      expect(tick.width).toBe(22);
      const { left, right } = current.getBoundingClientRect();
      const labelStart = row.querySelector(".label")!.getBoundingClientRect().left;
      expect(labelStart - left).toBe(56);
      expect(labelStart - tick.right).toBe(14);
      const value = row.querySelector(".value")!;
      expect(value.textContent).toBe("€54.00");
      expect(right - value.getBoundingClientRect().right).toBe(20);
      const newBill = picker.querySelector("[data-new-bill]")!;
      expect(newBill.getBoundingClientRect().height).toBe(52);
      expect(sheet.getBoundingClientRect().bottom - newBill.getBoundingClientRect().bottom).toBe(
        20,
      );
    } finally {
      await resetPage();
    }
  });

  it("the title picker has no secondary button border", async () => {
    const el = await mountScreen(three, "wo-1");
    const trigger = switcher(el)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
    const style = getComputedStyle(trigger);
    expect([style.borderTopStyle, style.borderTopWidth]).toEqual(["none", "0px"]);
  });

  it("an unnumbered bill reads Bill", async () => {
    const el = await mountScreen([partyBill("wo-1", null, "38.50")], "wo-1");
    expect(switcher(el)).toBeNull();
    expect(billHeading(el)).toBe("Bill · €38.50");
    expect(billMenu(el).querySelectorAll('[data-action="new-bill"]')).toHaveLength(1);
  });

  it("a party with no shown bill can still start a new one from its menu", async () => {
    const el = await mountScreen(
      [partyBill("wo-1", null, "0.00", { status: "abandoned" })],
      undefined,
    );
    const created = capture(el, "new-bill");
    expect(switcher(el)).toBeNull();
    const menu = el.shadowRoot!.querySelector("[data-party-menu]")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button[part=trigger]")!);
    const start = menu.querySelector<HTMLElement>('[data-action="new-bill"]')!;
    expect(start?.checkVisibility()).toBe(true);
    await userEvent.click(start);
    expect(created).toEqual([{}]);
  });

  it("no party: no switcher", async () => {
    const el = await mountScreen([], "wo-1", null);

    expect(switcher(el)).toBeNull();
  });

  it.each([390, 760])("picks or adds a bill from a named menu sheet at %i px", async (width) => {
    await pageAt(width + 48, 740);
    try {
      const el = await mountScreen(three, "wo-1");
      el.style.width = `${width}px`;
      const host = switcher(el)!;
      const trigger = host.shadowRoot!.querySelector("button")!;
      const switched = capture(el, "switch-bill");
      const created = capture(el, "new-bill");
      await userEvent.click(trigger);
      expect(actionSheetPart(host.shadowRoot!).querySelector("h2")?.textContent).toBe("Bills · 4");
      const dialog = page.getByRole("dialog", { name: "Bills · 4" });
      await expect.element(dialog).toBeVisible();
      expect(host.hasAttribute("data-sheet-panel")).toBe(false);
      await slidIn(actionSheetPart(host.shadowRoot!));
      const sheet = actionSheetPart(host.shadowRoot!, "sheet").getBoundingClientRect();
      expect(sheet.bottom).toBeCloseTo(innerHeight, 0);
      if (width === 390) expect(sheet.width).toBe(innerWidth);
      else expect(sheet.width).toBeLessThanOrEqual(width);
      await userEvent.click(host.querySelector<HTMLElement>('[data-switch-bill="wo-3"]')!);
      expect(switched).toEqual([{ workingOrderId: "wo-3", keepOrder: true }]);
      await userEvent.click(trigger);
      await slidIn(actionSheetPart(host.shadowRoot!));
      await userEvent.click(host.querySelector<HTMLElement>("[data-new-bill]")!);
      expect(created).toEqual([{}]);
      expect(switched).toEqual([{ workingOrderId: "wo-3", keepOrder: true }]);
    } finally {
      await resetPage();
    }
  });

  it.each([
    ["en", "4", "Bills · 4"],
    ["en", "12A", "Bills · 12A"],
    ["en", "4, 5", "Bills · 4, 5"],
    ["es", "4, 5", "Cuentas · 4, 5"],
    ["en", "Table 4", "Bills · Table 4"],
    ["en", "Ventana", "Bills · Ventana"],
    ["es", "Table 4", "Cuentas · Table 4"],
  ] as const)("names the sheet in %s for %s", async (locale, displayName, heading) => {
    setLocale(locale);
    const el = await mountScreen(three, "wo-1", { ...switcherParty, displayName });
    const picker = switcher(el)!;
    await userEvent.click(picker.shadowRoot!.querySelector("button")!);
    const menu = picker.querySelector('[role="menu"]')!;
    const sheet = actionSheetPart(picker.shadowRoot!);
    const title = (sheet.getRootNode() as ShadowRoot).getElementById(
      sheet.getAttribute("aria-labelledby")!,
    );
    expect(title?.textContent?.trim()).toBe(heading);
    expect(menu.getAttribute("aria-label")).toBe(heading);
  });

  it.each([
    ["en", null, "Bills · 4 and 5"],
    ["es", null, "Cuentas · 4 y 5"],
    ["en", "Ana", "Bills · 4 and 5"],
  ] as const)(
    "names the sheet in %s for a party named %s by its tables as one list",
    async (locale, name, heading) => {
      setLocale(locale);
      const party = { ...switcherParty, name, displayName: name ?? "4, 5", tableIds: ["t4", "t5"] };
      const seatedAt = (id: string, label: string): TableState => ({
        id,
        label,
        shortName: label,
        zoneId: "z1",
        state: "open-tab",
        condition: "held",
        hasOpenTab: false,
        pendingDeliveries: 0,
        pendingToServe: 0,
        readyToServe: 0,
        timingBand: "fresh",
        nextReservation: null,
        today: null,
        signals: [],
        party,
      });
      const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
        products: [],
        lines: [],
        orderId: "wo-1",
        party,
        bills: three,
        tables: [seatedAt("t4", "4"), seatedAt("t5", "5")],
      });
      await leaveMenuSheet(el);
      const picker = switcher(el)!;
      await userEvent.click(picker.shadowRoot!.querySelector("button")!);
      expect(picker.querySelector('[role="menu"]')!.getAttribute("aria-label")).toBe(heading);
    },
  );

  it("shows on a handheld too", async () => {
    const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: [],
      lines: [],
      orderId: "wo-1",
      party: switcherParty,
      bills: three,
      handheld: true,
    });

    expect(switcher(el)!.checkVisibility()).toBe(true);
    expect(closedLabel(el)).toBe("4 · Bill 1");
  });
});

describe.each(["light", "dark"] as const)(
  "A803 switcher: the bill on screen in the %s theme",
  (theme) => {
    it("marks the current bill with a check and gives its row the same fill as other bills", async () => {
      const { el } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { products: [], lines: [], orderId: "wo-2", party: switcherParty, bills: three },
        theme,
      );
      await leaveMenuSheet(el);
      const host = switcher(el) as HTMLElement & { show(): void; updateComplete: Promise<boolean> };
      host.show();
      await host.updateComplete;
      const popup = host.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const background = (selector: string) =>
        getComputedStyle(host.querySelector<HTMLElement>(selector)!).backgroundColor;

      expect(popup.matches(":popover-open")).toBe(true);
      const checked = host.querySelector<HTMLElement>('[data-switch-bill="wo-2"]')!;
      const other = '[data-switch-bill="wo-1"]';
      await slidIn(actionSheetPart(host.shadowRoot!));
      await commands.parkPointer();
      await expect.poll(() => host.querySelector("[data-switch-bill]:hover")).toBeNull();
      const resting = background(other);
      expect(getComputedStyle(checked).backgroundColor).toBe(background(other));
      const hoverFilled = async (row: HTMLElement) => {
        await expect.poll(() => row.matches(":hover")).toBe(true);
        await expect.poll(() => getComputedStyle(row).backgroundColor).not.toBe(resting);
      };
      await userEvent.hover(host.querySelector<HTMLElement>(other)!);
      await hoverFilled(host.querySelector<HTMLElement>(other)!);
      const hover = background(other);
      await userEvent.hover(checked);
      await hoverFilled(checked);
      expect(checked.matches(":hover")).toBe(true);
      expect(getComputedStyle(checked).backgroundColor).toBe(hover);
    });
  },
);

it("switches the mounted bill by keyboard, updates its label and returns focus to the title", async () => {
  const el = await mountScreen(three, "wo-1");
  const host = switcher(el)!;
  const trigger = host.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
  const picked = capture(el, "switch-bill");
  el.addEventListener("switch-bill", (event) => {
    const { workingOrderId, keepOrder } = (
      event as CustomEvent<{ workingOrderId: string; keepOrder: boolean }>
    ).detail;
    if (keepOrder) el.keepOrderForBill(workingOrderId);
    el.orderId = workingOrderId;
  });
  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
  expect(el.shadowRoot!.activeElement).toBe(host.querySelector('[data-switch-bill="wo-1"]'));
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await el.updateComplete;
  expect(picked).toEqual([{ workingOrderId: "wo-2", keepOrder: true }]);
  expect(closedLabel(el)).toBe("4 · Clint");
  expect(billHeading(el)).toBe("Bill 2 · €54.00");
  expect(host.querySelector('[data-switch-bill="wo-2"]')!.getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(menuOpen(host)).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(host);
  await leaveMenuSheet(el);
  trigger.focus();
  await userEvent.keyboard("{Enter}{End}{ArrowDown}");
  expect(el.shadowRoot!.activeElement).toBe(host.querySelector('[data-switch-bill="wo-1"]'));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
});

describe("A797 slice 11: the switcher marks another bill holding this person's unsent dishes", () => {
  const draft = (billId: string, billNumber: number, ownerId: string, lineCount = 2) => ({
    billId,
    billNumber,
    ownerId,
    ownerName: ownerId === "p-ana" ? "Ana" : "Clint",
    lineCount,
    savedAt: "2026-10-31T10:00:00.000Z",
  });

  async function mountFor(unsentDrafts: TableParty["unsentDrafts"], orderId = "wo-1") {
    const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: [],
      lines: [],
      orderId,
      party: { ...switcherParty, unsentDrafts },
      bills: three,
      personId: "p-ana",
    });
    return el;
  }

  const trigger = (el: TillTableOrderScreen) =>
    switcher(el)!.querySelector<HTMLElement>('[slot="trigger"]')!;
  const triggerText = (el: TillTableOrderScreen) =>
    trigger(el).textContent!.replace(/\s+/g, " ").trim();
  /** The ids of the rows carrying the Unsent mark. */
  const markedRows = (el: TillTableOrderScreen) =>
    [...switcher(el)!.querySelectorAll<HTMLElement>("[data-switch-bill]")]
      .filter((row) => row.querySelector("[data-bill-row-unsent-mark]") !== null)
      .map((row) => row.dataset.switchBill);

  it("only other bills show saved unsent counts and names", async () => {
    const el = await mountFor([draft("wo-1", 1, "p-clint", 3), draft("wo-2", 2, "p-ana")]);
    expect(items(el)[0]).toBe("Bill 1 €67.00");
    expect(items(el)[1]).toBe("Bill 2 · Clint €54.00 Unsent Your unsent order: 2 items");
    expect(markedRows(el)).toEqual(["wo-2"]);

    el.orderId = "wo-2";
    await el.updateComplete;
    expect(items(el)[0]).toBe("Bill 1 €67.00 Clint has an unsent order: 3 items");
    expect(items(el)[1]).toBe("Bill 2 · Clint €54.00");
    expect(markedRows(el)).toEqual([]);
  });

  it("another bill: only Bill 2’s row says Unsent and carries its decorative icon", async () => {
    const el = await mountFor([draft("wo-2", 2, "p-ana")]);

    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(triggerText(el)).toBe("4 · Bill 1");
    expect(trigger(el).querySelector("[data-unsent-mark]")).toBeNull();
    expect(markedRows(el)).toEqual(["wo-2"]);
    const rowMark = switcher(el)!.querySelector(
      '[data-switch-bill="wo-2"] [data-bill-row-unsent-mark]',
    )!;
    expect(rowMark.textContent!.trim()).toBe("Unsent");
    expect(rowMark.querySelector("wt-icon")!.getAttribute("aria-hidden")).toBe("true");
    expect(items(el)[1]).toBe("Bill 2 · Clint €54.00 Unsent Your unsent order: 2 items");
  });

  it("another person's draft on Bill 2 draws no mark", async () => {
    const el = await mountFor([draft("wo-2", 2, "p-clint")]);

    expect(triggerText(el)).toBe("4 · Bill 1");
    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(markedRows(el)).toEqual([]);
  });

  it("this person's draft on the bill on screen only draws no mark", async () => {
    const el = await mountFor([draft("wo-1", 1, "p-ana")]);

    expect(triggerText(el)).toBe("4 · Bill 1");
    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(markedRows(el)).toEqual([]);
  });

  it("a draft of this person's with no lines draws no mark", async () => {
    const el = await mountFor([draft("wo-2", 2, "p-ana", 0)]);

    expect(triggerText(el)).toBe("4 · Bill 1");
    expect(markedRows(el)).toEqual([]);
  });

  it("two other bills: both rows are marked and the title stays on Bill 1", async () => {
    const el = await mountFor([draft("wo-3", 3, "p-ana"), draft("wo-2", 2, "p-ana")], "wo-1");

    expect(triggerText(el)).toBe("4 · Bill 1");
    expect(closedLabel(el)).toBe("4 · Bill 1");
    expect(markedRows(el)).toEqual(["wo-2", "wo-3"]);
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    const one = await mountFor([draft("wo-2", 2, "p-ana")]);

    expect(triggerText(one)).toBe("4 · Cuenta 1");
    expect(
      switcher(one)!
        .querySelector('[data-switch-bill="wo-2"] [data-bill-row-unsent-mark]')!
        .textContent!.trim(),
    ).toBe("Sin enviar");
    cleanupWidgets();

    const two = await mountFor([draft("wo-2", 2, "p-ana"), draft("wo-3", 3, "p-ana")]);
    expect(triggerText(two)).toBe("4 · Cuenta 1");
    expect(markedRows(two)).toEqual(["wo-2", "wo-3"]);
    expect(
      items(two)
        .slice(1, 3)
        .every((row) => row.includes("Sin enviar")),
    ).toBe(true);
  });

  describe("on a phone, embedded in the till", () => {
    // The ⋮ icon is registered by till-app.ts; without it the ⋮ is drawn empty.
    registerIcons({
      kebab:
        "M6.7 3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 13a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0",
    });

    afterEach(() => resetPage());

    async function mountPhone(width: number) {
      await pageAt(width, 740);
      const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
        products: [],
        lines: [],
        orderId: "wo-1",
        party: { ...switcherParty, unsentDrafts: [draft("wo-2", 2, "p-ana")] },
        bills: three,
        personId: "p-ana",
        embedded: true,
        handheld: true,
      });
      await document.fonts.ready;
      return el;
    }
    const box = (node: Element) => node.getBoundingClientRect();
    const middle = (rect: DOMRect) => rect.top + rect.height / 2;

    it("360 wide, the Spanish title and ⋮ stay on the same row and inside the screen", async () => {
      setLocale("es");
      const el = await mountPhone(360);
      const sw = box(switcher(el)!);
      const menu = box(el.shadowRoot!.querySelector("[data-table-menu]")!);

      expect(triggerText(el)).toBe("4 · Cuenta 1");
      expect(Math.abs(middle(menu) - middle(sw))).toBeLessThanOrEqual(1);
      expect(menu.right).toBeLessThanOrEqual(window.innerWidth);
    });

    it("480 wide, the unsent hint stays inside its bill row and ⋮ stays beside the title", async () => {
      const el = await mountPhone(480);
      await leaveMenuSheet(el);
      const picker = switcher(el)!;
      const menu = box(el.shadowRoot!.querySelector("[data-table-menu]")!);
      expect(Math.abs(middle(menu) - middle(box(picker)))).toBeLessThanOrEqual(1);
      expect(menu.right).toBeLessThanOrEqual(window.innerWidth);
      await userEvent.click(picker.shadowRoot!.querySelector("button")!);
      const bill = picker.querySelector('[data-switch-bill="wo-2"]')!;
      const mark = box(bill.querySelector("[data-bill-row-unsent-mark]")!);
      const label = box(bill.querySelector("wt-menu-row")!);
      expect(mark.top).toBeGreaterThanOrEqual(label.bottom);
      expect(mark.left).toBeGreaterThanOrEqual(label.left);
      expect(mark.right).toBeLessThanOrEqual(box(bill).right);
    });
  });
});

describe("the title picker shares one line with the bill menu", () => {
  registerIcons({
    kebab:
      "M6.7 3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 13a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0",
  });
  afterEach(() => resetPage());

  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ] as const) {
    it(`${width} × ${height}: title and ⋮ fit across one row`, async () => {
      await pageAt(width, height);
      const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
        products: [],
        lines: [],
        orderId: "wo-1",
        party: switcherParty,
        bills: [partyBill("wo-1", 1, "73.20"), partyBill("wo-2", 2, "12.00")],
        embedded: true,
        handheld: width < 600,
      });
      await leaveMenuSheet(el);
      await document.fonts.ready;
      const root = el.shadowRoot!;
      const box = (node: Element) => node.getBoundingClientRect();
      const picker = switcher(el)!;
      const chip = box(picker.shadowRoot!.querySelector('[part="trigger"]')!);
      const menu = box(root.querySelector("[data-table-menu]")!);
      const bar = root.querySelector("[data-order-top-bar]")!;
      const back = box(bar.shadowRoot!.querySelector('[part="back"] wt-button')!);
      expect(back.right).toBeLessThanOrEqual(chip.left);
      const row = box(bar.shadowRoot!.querySelector("header")!);
      const chevron = box(picker.querySelector('[slot="trigger"] .dropdown-box-chevron')!);
      const centre = (bounds: DOMRect) => bounds.top + bounds.height / 2;
      expect(chip.left).toBeGreaterThanOrEqual(row.left);
      expect(chip.right).toBeLessThanOrEqual(menu.left);
      expect(menu.right).toBeLessThanOrEqual(row.right);
      expect(centre(menu)).toBeCloseTo(centre(chip), 0);
      expect(chevron.right).toBeLessThan(chip.right);
      expect(picker.querySelector(".bill-switcher-name")!.textContent).toBe("Bill 1");
    });
  }

  it("with one bill the table name stays in the title with no arrow", async () => {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
      products: [],
      lines: [],
      orderId: "wo-1",
      party: switcherParty,
      bills: one,
      embedded: true,
      handheld: true,
    });
    await leaveMenuSheet(el);
    const title = el.shadowRoot!.querySelector('[data-order-top-bar] [slot="title"]')!;
    expect(title.textContent).toBe("4");
    await pageAt(360, 844);
    el.party = { ...switcherParty, displayName: "Terrace 4 + Terrace 7", tableIds: ["t4", "t7"] };
    await el.updateComplete;
    await document.fonts.ready;
    expect(title.textContent).toBe("Terrace 4 + Terrace 7");
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(switcher(el)).toBeNull();
    expect(title.querySelector("wt-icon")).toBeNull();
  });
});

async function mountLateBills() {
  const el = await mountScreen(three, "wo-1");
  const wait = {
    groupId: null,
    courseId: null,
    waitingSince: new Date(Date.now() - 16 * 60_000).toISOString(),
  };
  el.currentOrders = {
    ...sentCurrent(),
    retainedCourses: [{ id: "tea", name: "Drinks", displayOrder: 1, fireNowZoneIds: [] }],
    courseLateness: [
      { ...wait, courseId: "tea", workingOrderId: "wo-2", band: "overdue" },
      { ...wait, workingOrderId: "wo-3", band: "forgotten" },
    ],
  };
  await el.updateComplete;
  return el;
}

it("Tick, timer and New bill plus scale together", async () => {
  const el = await mountLateBills();
  const picker = switcher(el)!;
  await userEvent.click(picker.shadowRoot!.querySelector("button")!);
  await slidIn(actionSheetPart(picker.shadowRoot!, "sheet"));
  const root = document.documentElement;
  const previous = root.style.fontSize;
  try {
    for (const scale of [1, 2]) {
      root.style.fontSize = `${16 * scale}px`;
      for (const name of ["check", "floor-timer", "plus"]) {
        const icon = picker.querySelector(`[data-row-choice] > wt-icon[name="${name}"]`)!;
        const { width, height } = icon.getBoundingClientRect();
        expect([width, height]).toEqual([22 * scale, 22 * scale]);
      }
    }
  } finally {
    root.style.fontSize = previous;
  }
});

it("opens the most urgent other bill, including a paid one, and marks each affected picker row", async () => {
  const el = await mountLateBills();
  const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
  await band.updateComplete;
  const links = band.shadowRoot!.querySelectorAll("button");
  expect(links).toHaveLength(1);
  expect(links[0]!.textContent!.trim()).toBe("Bill 3 · Forgotten 16 min");
  expect(links[0]!.getAttribute("aria-description")).toBe("Opens this bill");
  const strip = links[0]!.closest("[data-table-warning-band]")!;
  expect(links[0]!.getBoundingClientRect().toJSON()).toEqual(
    strip.getBoundingClientRect().toJSON(),
  );
  expect.soft(links[0]!.querySelector('wt-icon[name="floor-timer"]')).toBeTruthy();
  const picker = switcher(el)!;
  const late = picker.querySelector('[data-switch-bill="wo-2"]')!;
  expect.soft(late.querySelector('wt-icon[name="floor-timer"]')).toBeTruthy();
  expect(late.textContent).toContain("Drinks · Late 16 min");
  expect(picker.querySelector('[data-switch-bill="wo-3"]')!.textContent).toContain(
    "Forgotten 16 min",
  );
  const switches = capture(el, "switch-bill");
  await userEvent.click(links[0]!);
  expect(switches).toEqual([{ workingOrderId: "wo-3", keepOrder: true }]);
});

it("falls back to the table wait while orders or bills are unavailable", async () => {
  const el = await mountScreen(one, "wo-1");
  el.tables = [{ ...table4, party: switcherParty, timingBand: "forgotten" }];
  el.currentOrdersUnread = true;
  const warnings = async () => {
    await el.updateComplete;
    const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
    await band.updateComplete;
    return band.shadowRoot!.textContent;
  };
  expect(await warnings()).toContain("Forgotten");
  el.currentOrders = sentCurrent();
  expect(await warnings()).toContain("Forgotten");
  el.currentOrdersUnread = false;
  expect(await warnings()).not.toContain("Forgotten");
  el.bills = [];
  el.currentOrders = {
    ...sentCurrent(),
    courseLateness: [
      {
        workingOrderId: "wo-2",
        groupId: null,
        courseId: null,
        band: "forgotten",
        waitingSince: new Date().toISOString(),
      },
    ],
  };
  expect(await warnings()).toContain("Forgotten");
});

describe("a reopened bill in the picker", () => {
  const bills = [
    partyBill("wo-1", 1, "50.00"),
    partyBill("wo-2", 2, "0.00", { reopened: true, hasPayments: true }),
    partyBill("wo-3", 3, "6.50", { reopened: true, hasPayments: true }),
  ];
  const mountReopened = async (reopenedAt?: string) => {
    const el = await mountScreen(bills, "wo-1");
    el.personId = "p-ana";
    el.tables = [
      {
        ...table4,
        party: switcherParty,
        signals: [
          toCorrect({ ...(reopenedAt && { reopenedAt }) }),
          toCorrect({
            billId: "wo-3",
            document: "invoice",
            reopenedBy: "p-ana",
            reopenedAt: new Date().toISOString(),
          }),
        ],
      },
    ];
    await el.updateComplete;
    return el;
  };
  const row = (el: TillTableOrderScreen, id: string) =>
    switcher(el)!.querySelector(`[data-switch-bill="${id}"]`)!;
  const mark = (el: TillTableOrderScreen, id: string) => [
    row(el, id).querySelector(":scope > wt-icon")!.getAttribute("name"),
    row(el, id).querySelector("span[data-to-correct]")?.textContent,
  ];

  it("names each bill's own document under it, and says Reopened where nothing is left to pay", async () => {
    const el = await mountReopened();
    expect(items(el).slice(0, 3)).toEqual(["Bill 1 €50.00", "Bill 2 Reopened", "Bill 3 €6.50"]);
    expect(mark(el, "wo-1")).toEqual(["check", undefined]);
    expect(mark(el, "wo-2")).toEqual(["floor-bill", "Receipt to correct"]);
    expect(mark(el, "wo-3")).toEqual(["floor-bill", "Invoice to correct"]);
  });

  const title = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-order-top-bar] > [slot='title']")!;
  const shownTitle = (el: TillTableOrderScreen) =>
    (title(el).querySelector("[slot='trigger']") ?? title(el))
      .textContent!.replace(/\s+/g, " ")
      .trim();

  it.each([
    ["the table's only bill", [bills[1]!], "wo-2", "4 · Reopened", "Bill 2 · Reopened"],
    ["one of several", bills, "wo-2", "4 · Bill 2 · Reopened", "Bill 2 · Reopened"],
    ["one that owes", bills, "wo-3", "4 · Bill 3 · Reopened", "Bill 3 · €6.50"],
    [
      "one overpaid",
      [{ ...bills[1]!, overpaid: "5.00" }],
      "wo-2",
      "4 · Reopened",
      "Bill 2 · €5.00 overpaid",
    ],
    ["not the bill on screen", bills, "wo-1", "4 · Bill 1", "Bill 1 · €50.00"],
  ])("says Reopened in the title: %s", async (_, shown, id, words, heading) => {
    const el = await mountScreen(shown, id);
    expect(shownTitle(el)).toBe(words);
    if (shown.length > 1) expect(closedLabel(el)).toBe(words);
    expect(billHeading(el)).toBe(heading);
  });

  const joined = "TER-3 + TER-4 + TER-5";
  it.each([
    ["not reopened, only the bill's name", 390, false, "TER-3 + TER-4", 2, false, "cut"],
    ["reopened, the bill's name first", 390, true, "TER-3", 2, false, "cut"],
    ["reopened, the bill's name goes, dot and all", 320, true, "TER-3", 2, false, "gone"],
    ["reopened, only then the table's name", 390, true, joined, 2, true, "gone"],
    ["reopened, the only bill", 390, true, `${joined} + TER-6`, 1, true, "gone"],
  ])("cuts: %s, at %i px", async (_, width, reopened, table, count, tableCut, billIs) => {
    await page.viewport(width, 844);
    const named = { ...bills[1]!, reopened, billName: "Marketing department" } as PartyBill;
    const party = { ...switcherParty, displayName: table };
    const el = await mountScreen([named, bills[0]!].slice(0, count), "wo-2", party);
    const find = (part: string) => title(el).querySelector<HTMLElement>(part);
    const name = find(".bill-switcher-table, [data-title-name]")!;
    const bill = find(".bill-switcher-name");
    if (reopened && bill)
      expect([name.textContent, bill.textContent]).toEqual([table, "· Marketing department"]);
    const isCut = (part: HTMLElement) => part.scrollWidth > part.clientWidth;
    const { left = 0, top = 0 } = bill?.getBoundingClientRect() ?? {};
    const gone = !bill || !el.shadowRoot!.elementsFromPoint(left + 5, top + 5).includes(bill);
    expect([isCut(name), gone ? "gone" : isCut(bill) && "cut"]).toEqual([tableCut, billIs]);
    const whole = [gone ? null : bill, find("[data-title-reopened]"), find("wt-icon")];
    const parts = [name, ...whole, billMenu(el)].filter((part) => part !== null);
    const boxes = parts.map((part) => part.getBoundingClientRect());
    for (const [i, box] of boxes.slice(1).entries()) {
      expect(box.width).toBeGreaterThan(3);
      expect(box.left - boxes[i]!.right).toBeGreaterThanOrEqual(3.9);
    }
  });

  it.each([
    ["new", "Invoice to issue"],
    ["corrected", "Invoice to correct"],
  ] as const)("says what a waiting customer's close files (%s)", async (files, words) => {
    const el = await mountReopened();
    const document = files === "new" ? "receipt" : "invoice";
    el.tables = [{ ...el.tables[0]!, signals: [toCorrect({ document, files })] }];
    await el.updateComplete;
    expect(mark(el, "wo-2")).toEqual(["floor-bill", words]);
  });

  it("keeps the check on the bill on screen, with its job under it", async () => {
    const el = await mountReopened();
    el.orderId = "wo-2";
    await el.updateComplete;
    expect(mark(el, "wo-2")).toEqual(["check", "Receipt to correct"]);
    expect(billChoiceText(row(el, "wo-2"), "value")).toBe("Reopened");
  });

  it("keeps what a reopened bill was paid over", async () => {
    const el = await mountReopened();
    el.bills = [bills[0]!, { ...bills[1]!, overpaid: "5.00" }, bills[2]!];
    await el.updateComplete;
    expect(billChoiceText(row(el, "wo-2"), "value")).toBe("€5.00 overpaid");
  });

  it("keeps the amount of a reopened bill with saved dishes the box could not price", async () => {
    const el = await mountReopened();
    const saved = { ownerId: "p-alex", ownerName: "Alex", lineCount: 1, savedAt: "2026-10-31" };
    const unsentDrafts = [{ billId: "wo-2", billNumber: 2, ...saved }];
    el.party = { ...switcherParty, unsentDrafts };
    await el.updateComplete;
    expect(billChoiceText(row(el, "wo-2"), "value")).toBe("€0.00");
  });

  it("draws a late course and the job each in its own row, level with the bill's name", async () => {
    const el = await mountReopened();
    const late = { groupId: null, courseId: null, waitingSince: "2026-10-31T10:00:00.000Z" };
    el.currentOrders = {
      ...sentCurrent(),
      courseLateness: [{ ...late, workingOrderId: "wo-2", band: "overdue" }],
    };
    await el.updateComplete;
    await openBillSwitcher(el);
    const under = (id: string, line: string) => {
      const box = row(el, id).querySelector(line)!.getBoundingClientRect();
      const name = row(el, id).querySelector("wt-menu-row")!;
      const label = name.shadowRoot!.querySelector(".label")!.getBoundingClientRect();
      return [box.left - label.left, box.top - name.getBoundingClientRect().bottom, box.height];
    };
    const course = under("wo-2", "[data-course-alert]");
    under("wo-3", "span[data-to-correct]").forEach((at, i) => expect(course[i]).toBeCloseTo(at, 0));
    expect(course[0]).toBeCloseTo(0, 0);
  });

  it("draws the job in amber, level with the bill's name", async () => {
    const el = await mountReopened();
    await openBillSwitcher(el);
    const job = row(el, "wo-2").querySelector("span[data-to-correct]")!;
    const name = row(el, "wo-2").querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!;
    expect(job.getBoundingClientRect().left).toBeCloseTo(name.getBoundingClientRect().left, 0);
    const probe = el.parentElement!.appendChild(document.createElement("span"));
    probe.style.color = "var(--wt-color-warning)";
    const amber = getComputedStyle(probe).color;
    expect(getComputedStyle(job).color).toBe(amber);
    expect(getComputedStyle(row(el, "wo-2").querySelector(":scope > wt-icon")!).color).toBe(amber);
  });

  it("waits a minute before marking a bill a colleague has just reopened", async () => {
    const el = await mountReopened(new Date().toISOString());
    expect(mark(el, "wo-2")).toEqual(["check", undefined]);
    expect(mark(el, "wo-3")).toEqual(["floor-bill", "Invoice to correct"]);
  });

  it("marks a bill a colleague reopened over a minute ago when the picker opens", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const el = await mountReopened(new Date().toISOString());
      vi.setSystemTime(Date.now() + 120_000);
      expect(mark(el, "wo-2")).toEqual(["check", undefined]);
      await openBillSwitcher(el);
      await el.updateComplete;
      expect(mark(el, "wo-2")).toEqual(["floor-bill", "Receipt to correct"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
