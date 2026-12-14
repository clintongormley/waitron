import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import type { WtChoiceTile } from "@waitron/ui/src/components/wt-choice-tile.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { TableState } from "../api/floor-api.js";

const left: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: null,
  partyName: null,
  tables: ["Table 2"],
  invoiceNumber: "S/101",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: "2026-10-01T21:30:00.000Z",
  status: "left_without_paying",
  stillOwed: "52.00",
  reopenElsewhere: { customer: null },
};

const tableRow = (id: string, label: string, over: Partial<TableState> = {}): TableState => ({
  id,
  label,
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
  shortName: label,
  ...over,
});
const floor = [tableRow("t2", "Table 2"), tableRow("t1", "Table 1")];

async function mount(over: Partial<TillFindBillDialog> = {}) {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: left,
    takesCash: true,
    reopen: { tables: floor, zones: [], refusal: null },
    ...over,
  });
  return el;
}
const root = (el: TillFindBillDialog) => el.shadowRoot!;
const tile = (el: TillFindBillDialog) => root(el).querySelector<WtChoiceTile>("[data-reopen-bill]");
const dialog = (el: TillFindBillDialog) =>
  root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!;
async function press(el: TillFindBillDialog, selector: string) {
  root(el).querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}
function heard(el: TillFindBillDialog, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail ?? null));
  return seen;
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("Find a bill's Reopen bill", () => {
  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
    "draws the reopen action and closed-bill refusal in %s",
    async (locale) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const el = await mount({ reopen: { tables: floor, zones: [], refusal: "bill.paid" } });
        const action = tile(el)?.label;
        const refusal = el.shadowRoot!.querySelector("wt-form-actions")?.error;
        expect(action).toBe(t("split.action", locale));
        expect(action).not.toBe(t("split.action", "en-GB"));
        if (locale === "ca-ES-valencia") expect(action).not.toBe(t("split.action", "ca-ES"));
        expect(refusal).toBe(codeMessage("bill.paid", locale));
        expect(refusal).not.toBe(codeMessage("bill.paid", "en-GB"));
      } finally {
        setLocale(previous);
      }
    },
  );

  it("is offered for a left-unpaid table bill whose party closed, with the folded map, no hint and a ›", async () => {
    const el = await mount();
    expect(tile(el)!.label).toBe("Reopen bill");
    expect(tile(el)!.hint).toBe("");
    expect(tile(el)!.querySelector("wt-icon")!.getAttribute("name")).toBe("menu-map");
    expect(tile(el)!.chevron).toBe(true);
  });

  it.each([
    [390, 844, false],
    [740, 360, false],
    [390, 844, true],
    [740, 360, true],
  ] as const)(
    "at %i×%i draws the refusal as the red line under Reopen bill and above the buttons (takes cash: %s)",
    async (width, height, takesCash) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({
        takesCash,
        reopen: { tables: floor, zones: [], refusal: "party.out_of_date" },
      });
      const actions = root(el).querySelector<WtFormActions>("wt-form-actions")!;
      await expect.poll(() => formMessageOf(actions)).not.toBeNull();
      const line = (await formMessageOf(actions))!;
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent!.trim()).toBe(codeMessage("party.out_of_date"));
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        tile(el)!.getBoundingClientRect().bottom,
      );
      for (const button of actions.querySelectorAll("wt-button"))
        expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          button.getBoundingClientRect().top,
        );
    },
  );

  it("is not offered for a bill the read does not mark, a Counter bill among them", async () => {
    const el = await mount({ bill: { ...left, tables: [], reopenElsewhere: undefined } });
    expect(tile(el)).toBeNull();
  });

  it("asks for the floor and shows Reopen at with the tables and Back in place of the body; Back brings it back", async () => {
    const el = await mount();
    const asked = heard(el, "find-bill-reopen");

    await press(el, "[data-reopen-bill]");

    expect(asked).toHaveLength(1);
    expect(dialog(el).heading).toBe("Reopen at");
    expect(
      [...root(el).querySelectorAll<WtChoiceTile>("[data-target]")].map((row) => row.label),
    ).toEqual(["Table 1", "Table 2"]);
    expect(root(el).querySelector("[data-pay]")).toBeNull();
    expect(root(el).textContent).not.toContain("S/101");

    await press(el, "[data-reopen-back]");

    expect(dialog(el).heading).toBe(t("find_bill.title"));
    expect(root(el).querySelector("[data-target]")).toBeNull();
    expect(root(el).querySelector("[data-pay]")).not.toBeNull();
  });

  it("sends the table tapped, and says so centred when there is no table", async () => {
    const el = await mount();
    const picked = heard(el, "find-bill-reopen");
    await press(el, "[data-reopen-bill]");
    await press(el, '[data-target="t2"]');
    expect(picked).toEqual([null, { table: floor[0] }]);

    el.reopen = { tables: [], zones: [], refusal: null };
    await el.updateComplete;
    const empty = root(el).querySelectorAll(".empty-read-message");
    expect(empty).toHaveLength(1);
    expect(empty[0]!.textContent!.trim()).toBe("No tables to choose from.");
  });

  it("lists The counter first, above the tables, when the till has a counter, and sends it", async () => {
    const el = await mount({
      reopen: { tables: floor, zones: [], refusal: null, counter: { closed: false } },
    });
    const picked = heard(el, "find-bill-reopen");
    await press(el, "[data-reopen-bill]");

    const rows = [...root(el).querySelectorAll<WtChoiceTile>("[data-target]")];
    expect(rows.map((row) => [row.label, row.hint])).toEqual([
      ["The counter", ""],
      ["Table 1", "Free"],
      ["Table 2", "Free"],
    ]);
    await press(el, '[data-target="counter"]');
    expect(picked).toEqual([null, { counter: true }]);
  });

  it("marks a closed counter Closed, and lists no counter on a till without one", async () => {
    const closed = await mount({
      reopen: { tables: floor, zones: [], refusal: null, counter: { closed: true } },
    });
    await press(closed, "[data-reopen-bill]");
    expect(root(closed).querySelector<WtChoiceTile>('[data-target="counter"]')!.hint).toBe(
      "Closed",
    );
    cleanupWidgets();

    const none = await mount();
    await press(none, "[data-reopen-bill]");
    expect(root(none).querySelector('[data-target="counter"]')).toBeNull();
  });

  it("on a refused reopen shows the window's body again with the red line, which the next press clears", async () => {
    const el = await mount();
    await press(el, "[data-reopen-bill]");

    el.reopen = { tables: floor, zones: [], refusal: "party.out_of_date" };
    await el.updateComplete;

    expect(dialog(el).heading).toBe(t("find_bill.title"));
    const actions = root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
    expect(actions.error).toBe(codeMessage("party.out_of_date"));

    const asked = heard(el, "find-bill-reopen");
    await press(el, "[data-reopen-bill]");
    expect(asked).toHaveLength(1);
    expect(dialog(el).heading).toBe("Reopen at");
    await press(el, "[data-reopen-back]");
    expect(root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error).toBe(
      "",
    );
  });

  it("drops a refused reopen's red line once Pay is pressed, so the payment's own line shows", async () => {
    const el = await mount();
    const line = () =>
      root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
    el.reopen = { tables: floor, zones: [], refusal: "party.out_of_date" };
    await el.updateComplete;
    expect(line()).toBe(codeMessage("party.out_of_date"));

    await press(el, "[data-pay]");
    el.error = "find_bill.reader_unanswered";
    el.cardUnanswered = true;
    await el.updateComplete;

    expect(line()).toBe(t("find_bill.reader_unanswered"));
  });

  const hintUnder = async (el: TillFindBillDialog) => {
    const tiles = [...root(el).querySelectorAll<WtChoiceTile>(".actions wt-choice-tile")].filter(
      (each) => each.hint !== "",
    );
    await Promise.all(tiles.map((each) => each.updateComplete));
    return tiles.map((each) => {
      const label = each.shadowRoot!.querySelector('[part="label"]')!.getBoundingClientRect();
      const hint = each.shadowRoot!.querySelector('[part="hint"]')!.getBoundingClientRect();
      return [each.label, hint.top >= label.bottom - 1];
    });
  };

  it("puts a tile's hint under its label at phone width, and beside it above", async () => {
    const bill = { ...left, receiptSaleId: "s-1" };
    await page.viewport(390, 844);
    try {
      expect(await hintUnder(await mount({ bill }))).toEqual([["Full invoice instead", true]]);
    } finally {
      await page.viewport(1280, 720);
    }
    cleanupWidgets();
    expect(await hintUnder(await mount({ bill }))).toEqual([["Full invoice instead", false]]);
  });
});
