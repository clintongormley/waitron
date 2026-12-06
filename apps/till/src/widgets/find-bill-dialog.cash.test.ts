import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  textRects,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./find-bill-dialog.js";
import type { FindBillPayDetail, TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import {
  chooseCash,
  cashScreen,
  cashField,
  cashFoot,
  cashTiles,
  pressCollect,
  pressCashFoot,
  pressCashKeys,
} from "../../test/cash-pay.js";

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
const cashActionsError = (el: TillFindBillDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("[data-cash-pay] wt-form-actions")!.error;

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("Find a bill: the Cash screen", () => {
  it("Collect with Cash opens the Cash screen for what is still owed, nothing chosen", async () => {
    const { el, paid } = await mount();
    expect(cashScreen(el)).toBeNull();
    await pressCollect(el);

    expect(cashScreen(el)).not.toBeNull();
    const bar = root(el).querySelector<HTMLElement & { backLabel: string }>(
      "[data-cash-pay] wt-top-bar",
    )!;
    expect(bar.backLabel).toBe(t("find_bill.title"));
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("80.52"));
    expect(cashTiles(el).some((tile) => tile.selected)).toBe(false);
    expect(cashFoot(el).disabled).toBe(true);
    expect(paid).toEqual([]);
  });

  it("choosing Cash opens the Cash screen, from Card too", async () => {
    const { el } = await mount();
    root(el).querySelector<HTMLElement>("[data-card]")!.click();
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    root(el).querySelector<HTMLElement>("[data-cash]")!.click();
    await el.updateComplete;
    expect(cashScreen(el)).not.toBeNull();
  });

  it("the €90 tile sends one cash payment of 90.00", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await chooseCash(el, "90");
    expect(text(root(el).querySelector("[data-cash-change]"))).toBe(
      `${t("bill_pay.change")} ${money("9.48")}`,
    );
    await pressCashFoot(el);
    expect(paid).toEqual([cash("90.00")]);
  });

  it("typing 9 and 0 sends 90", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await pressCashKeys(el, ["9", "0"]);
    await pressCashFoot(el);
    expect(paid).toEqual([cash("90")]);
  });

  it("short cash pressed past the disabled foot, or with Enter, sends nothing", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await pressCashKeys(el, ["5", "0"]);
    expect(cashFoot(el).disabled).toBe(true);
    await pressCashFoot(el);
    cashField(el)!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;
    expect(paid).toEqual([]);
    expect(cashField(el)!.error).toBe(t("bill_pay.tendered_short"));
    expect(cashActionsError(el)).toBe("");
    expect(cashScreen(el)).not.toBeNull();
  });

  it("a press that lands before the keypad's change is drawn checks the cash it sends", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await pressCashKeys(el, ["9", "0"]);
    expect(cashFoot(el).disabled).toBe(false);
    const pad = root(el).querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    cashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([]);
  });

  it("stays up while sending, and shows a refusal above the foot", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await chooseCash(el, "90");
    await pressCashFoot(el);
    Object.assign(el, {
      busy: true,
      unconfirmed: true,
      confirmationTender: { method: "cash", amount: "90.00" },
    });
    await el.updateComplete;
    expect(cashScreen(el)).not.toBeNull();
    expect(cashFoot(el).loading).toBe(true);
    await pressCashFoot(el);
    Object.assign(el, { busy: false, unconfirmed: false, error: "sale.error" });
    await el.updateComplete;
    expect(cashScreen(el)).not.toBeNull();
    expect(cashActionsError(el)).toBe(t("sale.error"));
    expect(cashTiles(el).find((tile) => tile.selected)?.label).toContain("90");
    expect(paid).toEqual([cash("90.00")]);
  });

  it("after a lost answer shows what was handed over and the change, and Collect sends it again", async () => {
    const { el, paid } = await mount();
    await pressCollect(el);
    await pressCashKeys(el, ["9", "0"]);
    await pressCashFoot(el);
    Object.assign(el, {
      busy: false,
      unconfirmed: true,
      confirmationTender: { method: "cash", amount: "90" },
      error: "sale.unconfirmed",
    });
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(root(el).querySelector("[name=tendered]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-tendered] dd"))).toBe(money("90"));
    expect(text(root(el).querySelector("[data-pay-change] dd"))).toBe(money("9.48"));
    root(el).querySelector<HTMLElement>("[data-collect]")!.click();
    el.busy = true;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-tendered] dd"))).toBe(money("90"));
    expect(paid).toEqual([cash("90"), cash("90")]);
  });

  describe("when the profile stops taking cash, its only method", () => {
    const deferred = { bill: {}, expectedEdit: null } as unknown as BillLookupRow["deferred"];
    async function cashOnly() {
      const { el, paid } = await mount({ ...owed, deferred });
      el.takesManualCard = false;
      await el.updateComplete;
      await pressCollect(el);
      expect(cashScreen(el)).not.toBeNull();
      return { el, paid };
    }

    it("Cash closes, leaving Close as deferred payment", async () => {
      const { el } = await cashOnly();
      el.takesCash = false;
      await el.updateComplete;
      expect(cashScreen(el)).toBeNull();
      expect(root(el).querySelector("[data-close-deferred]")).not.toBeNull();
      expect(root(el).querySelector("[data-collect]")).toBeNull();
    });

    it("a payment being sent keeps Cash until its answer", async () => {
      const { el, paid } = await cashOnly();
      await chooseCash(el, "90");
      await pressCashFoot(el);
      el.busy = true;
      await el.updateComplete;
      el.takesCash = false;
      await el.updateComplete;
      expect(cashScreen(el)).not.toBeNull();
      expect(cashFoot(el).loading).toBe(true);
      Object.assign(el, { busy: false, error: "sale.error" });
      await el.updateComplete;
      expect(cashScreen(el)).toBeNull();
      expect(paid).toEqual([cash("90.00")]);
    });
  });

  it("at €0.00 there is no Cash screen: Collect takes it at once", async () => {
    const { el, paid } = await mount({ ...owed, stillOwed: "0.00" });
    root(el).querySelector<HTMLElement>("[data-cash]")!.click();
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    await pressCollect(el);
    expect(cashScreen(el)).toBeNull();
    expect(paid).toEqual([cash("0.00")]);
  });
});

describe("Find a bill: where the Cash screen sits", () => {
  const dialogBox = (el: TillFindBillDialog) =>
    root(el)
      .querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!
      .getBoundingClientRect();

  it("at 390 px in Spanish the full Back label fits on one line beside the title", async () => {
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      setLocale("es-ES");
      const { el } = await mount();
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      await pressCollect(el);
      const bar = root(el).querySelector<HTMLElement>("[data-cash-pay] wt-top-bar")!;
      const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      expect(label.textContent).toBe(t("find_bill.title"));
      expect(label.clientWidth).toBeGreaterThanOrEqual(label.scrollWidth);
      expect(textRects(label)).toHaveLength(1);
      const heading = bar.shadowRoot!.querySelector('[part="heading"]')!.getBoundingClientRect();
      expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(heading.left);
      expect(heading.left + heading.width / 2).toBeCloseTo(195, 0);
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  });

  it.each([
    [1024, 768, 420],
    [800, 1024, 400],
  ])("at %i by %i the Cash screen takes the %i px pane on the right", async (w, h, pane) => {
    await pageAt(w, h);
    try {
      const { el } = await mount();
      await pressCollect(el);
      const box = dialogBox(el);
      expect(box.width).toBe(pane);
      expect(box.right).toBe(w);
      const foot = cashFoot(el).getBoundingClientRect();
      expect(foot.left).toBeGreaterThanOrEqual(w - pane);
      expect(foot.right).toBeLessThanOrEqual(w);
    } finally {
      await resetPage();
    }
  });

  it("at 800 by 1024 in Spanish the pane keeps Back on one line beside the short title", async () => {
    await pageAt(800, 1024);
    try {
      setLocale("es-ES");
      const { el } = await mount();
      await pressCollect(el);
      const bar = root(el).querySelector<HTMLElement>("[data-cash-pay] wt-top-bar")!;
      const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      const title = bar.shadowRoot!.querySelector<HTMLElement>('[part="heading"]')!;
      expect(label.textContent).toBe(t("find_bill.title"));
      expect(textRects(label)).toHaveLength(1);
      const header = bar.shadowRoot!.querySelector("header")!.getBoundingClientRect();
      const heading = title.getBoundingClientRect();
      expect(heading.left + heading.width / 2).toBeCloseTo(header.left + header.width / 2, 0);
      expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(heading.left);
    } finally {
      await resetPage();
    }
  });

  it("on a 390 px phone the Cash screen fills the screen", async () => {
    await pageAt(390, 844);
    try {
      const { el } = await mount();
      await pressCollect(el);
      const box = dialogBox(el);
      expect([box.left, box.width]).toEqual([0, 390]);
    } finally {
      await resetPage();
    }
  });
});
