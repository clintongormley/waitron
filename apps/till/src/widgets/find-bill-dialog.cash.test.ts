import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./find-bill-dialog.js";
import type { FindBillPayDetail, TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import {
  chooseFindBillCash,
  findBillCash,
  findBillCashField,
  findBillCashFoot,
  findBillCashTiles,
  openFindBillCash,
  pressFindBillCashFoot,
  pressFindBillCashKeys,
} from "../../test/find-bill-cash.js";

const owed: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Birthday",
  partyName: "Familia Ruiz",
  tables: ["Table 4"],
  invoiceNumber: "A/12",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: "2026-10-01T21:30:00.000Z",
  status: "left_without_paying",
  stillOwed: "80.52",
};

async function mount(bill: BillLookupRow = owed) {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill,
    takesCash: true,
    takesManualCard: true,
  });
  const paid: FindBillPayDetail[] = [];
  el.addEventListener("find-bill-pay", (event) =>
    paid.push((event as CustomEvent<FindBillPayDetail>).detail),
  );
  return { el, paid };
}

const root = (el: TillFindBillDialog) => el.shadowRoot!;
const money = (amount: string) => formatMoney(amount, currentLocale());
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const cash = (amount: string): FindBillPayDetail => ({
  workingOrderId: "wo-1",
  tender: { method: "cash", amount },
  invoiced: true,
});
async function cashActionsError(el: TillFindBillDialog): Promise<string> {
  const actions = root(el).querySelector<HTMLElement & { error: string }>(
    "[data-cash-pay] wt-form-actions",
  )!;
  return actions.error;
}
async function ninety(el: TillFindBillDialog): Promise<void> {
  await chooseFindBillCash(
    el,
    findBillCashTiles(el).findIndex((tile) => tile.label.includes("90")),
  );
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("Find a bill: the Cash screen", () => {
  it("Collect with Cash opens the Cash screen for what is still owed, nothing chosen", async () => {
    const { el, paid } = await mount();
    expect(findBillCash(el)).toBeNull();
    await openFindBillCash(el);

    expect(findBillCash(el)).not.toBeNull();
    const bar = root(el).querySelector<HTMLElement & { backLabel: string }>(
      "[data-cash-pay] wt-top-bar",
    )!;
    expect(bar.backLabel).toBe(t("find_bill.title"));
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("80.52"));
    expect(findBillCashTiles(el).some((tile) => tile.selected)).toBe(false);
    expect(findBillCashFoot(el).disabled).toBe(true);
    expect(paid).toEqual([]);
  });

  it("choosing Cash opens the Cash screen, from Card too", async () => {
    const { el } = await mount();
    root(el).querySelector<HTMLElement>("[data-card]")!.click();
    await el.updateComplete;
    expect(findBillCash(el)).toBeNull();
    root(el).querySelector<HTMLElement>("[data-cash]")!.click();
    await el.updateComplete;
    expect(findBillCash(el)).not.toBeNull();
  });

  it("the €90 tile sends one cash payment of 90.00", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await ninety(el);
    expect(text(findBillCashFoot(el))).toBe(
      t("bill_pay.cash_took")
        .replace("{tendered}", money("90.00"))
        .replace("{change}", money("9.48")),
    );
    await pressFindBillCashFoot(el);
    expect(paid).toEqual([cash("90.00")]);
  });

  it("typing 9 and 0 sends 90", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await pressFindBillCashKeys(el, ["9", "0"]);
    await pressFindBillCashFoot(el);
    expect(paid).toEqual([cash("90")]);
  });

  it("short cash pressed past the disabled foot, or with Enter, sends nothing", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await pressFindBillCashKeys(el, ["5", "0"]);
    expect(findBillCashFoot(el).disabled).toBe(true);
    await pressFindBillCashFoot(el);
    findBillCashField(el)!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;
    expect(paid).toEqual([]);
    expect(findBillCashField(el)!.error).toBe(t("bill_pay.tendered_short"));
    expect(await cashActionsError(el)).toBe("");
    expect(findBillCash(el)).not.toBeNull();
  });

  it("a press that lands before the keypad's change is drawn checks the cash it sends", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await pressFindBillCashKeys(el, ["9", "0"]);
    expect(findBillCashFoot(el).disabled).toBe(false);
    const pad = root(el).querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    findBillCashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([]);
  });

  it("stays up while sending, and shows a refusal above the foot", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await ninety(el);
    await pressFindBillCashFoot(el);
    el.busy = true;
    await el.updateComplete;
    expect(findBillCash(el)).not.toBeNull();
    expect(findBillCashFoot(el).loading).toBe(true);
    await pressFindBillCashFoot(el);
    el.busy = false;
    el.error = "sale.error";
    await el.updateComplete;
    expect(findBillCash(el)).not.toBeNull();
    expect(await cashActionsError(el)).toBe(t("sale.error"));
    expect(findBillCashTiles(el).find((tile) => tile.selected)?.label).toContain("90");
    expect(paid).toEqual([cash("90.00")]);
  });

  it("after a lost answer shows what was handed over and the change, and Collect sends it again", async () => {
    const { el, paid } = await mount();
    await openFindBillCash(el);
    await pressFindBillCashKeys(el, ["9", "0"]);
    await pressFindBillCashFoot(el);
    Object.assign(el, {
      busy: false,
      unconfirmed: true,
      confirmationTender: { method: "cash", amount: "90" },
      error: "sale.unconfirmed",
    });
    await el.updateComplete;
    expect(findBillCash(el)).toBeNull();
    expect(root(el).querySelector("[name=tendered]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-tendered] dd"))).toBe(money("90"));
    expect(text(root(el).querySelector("[data-pay-change] dd"))).toBe(money("9.48"));
    root(el).querySelector<HTMLElement>("[data-collect]")!.click();
    await el.updateComplete;
    expect(findBillCash(el)).toBeNull();
    expect(paid).toEqual([cash("90"), cash("90")]);
  });

  it("at €0.00 there is no Cash screen: Collect takes it at once", async () => {
    const { el, paid } = await mount({ ...owed, stillOwed: "0.00" });
    root(el).querySelector<HTMLElement>("[data-cash]")!.click();
    await el.updateComplete;
    expect(findBillCash(el)).toBeNull();
    await openFindBillCash(el);
    expect(findBillCash(el)).toBeNull();
    expect(paid).toEqual([cash("0.00")]);
  });
});
