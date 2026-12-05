import { afterEach, describe, expect, it, vi } from "vitest";
import { decimal, formatMoney } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TillTenderPay } from "./tender-pay.js";
import type { TillProduct } from "../api/menu-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { balanceOf } from "../../test/bill-pay-app.js";

const dish = (unitPrice: string): TillProduct => ({
  id: "lunch",
  menuItemId: "offer-lunch",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each",
  unitPrice,
  category: null,
  allergens: null,
});

const money = (amount: string) => formatMoney(decimal(amount), currentLocale());
const query = (el: TillTenderPay, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillTenderPay, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

async function type(el: TillTenderPay, keys: string): Promise<void> {
  for (const key of keys) {
    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
    await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await el.updateComplete;
  }
}

async function collectAt(
  unitPrice: string,
  readOwed: (orderId: string) => Promise<BillBalance>,
): Promise<{ el: TillTenderPay; collected: ReturnType<typeof vi.fn> }> {
  const store = new WorkingOrderStore();
  store.addProduct(dish(unitPrice), "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    mode: "ticket_then_pay",
    stage: "collect",
    readOwed,
  });
  const collected = vi.fn();
  el.addEventListener("collect-order", (e) => collected((e as CustomEvent).detail));
  return { el, collected };
}

const partPaid = () =>
  balanceOf({ status: "placed", total: "80.52", received: "20.00", outstanding: "60.52" });

afterEach(cleanupWidgets);

describe("collecting a part-paid placed order on the Counter's form", () => {
  it("Cash shows what is still owed and works out the change from it", async () => {
    const readOwed = vi.fn(async () => partPaid());
    const { el } = await collectAt("80.52", readOwed);
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    expect(readOwed).toHaveBeenCalledOnce();
    expect(query(el, ".amount.total")!.textContent).toBe(money("60.52"));
    expect(query(el, ".summary .row .label")!.textContent).toBe(t("bill_pay.outstanding"));
    await type(el, "90");
    expect(query(el, ".row.change .amount")!.textContent).toBe(money("29.48"));
  });

  it("Cash takes 70 against 60.52 owed", async () => {
    const { el, collected } = await collectAt("80.52", async () => partPaid());
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    await type(el, "70");
    expect(query(el, ".row.change .amount")!.textContent).toBe(money("9.48"));
    click(el, ".confirm");
    expect(collected).toHaveBeenCalledWith({ method: "cash", amount: "70", owed: "60.52" });
  });

  it("Cash of 50 against 60.52 owed is short, and a forced Confirm sends nothing", async () => {
    const { el, collected } = await collectAt("80.52", async () => partPaid());
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    await type(el, "50");
    expect(query(el, ".row.change")).toBeNull();
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(true);
    click(el, ".confirm");
    expect(collected).not.toHaveBeenCalled();
  });

  it("the hand-keyed card shows and sends what is still owed", async () => {
    const { el, collected } = await collectAt("80.52", async () => partPaid());
    click(el, ".pay-card");
    await vi.waitFor(() => expect(query(el, ".ref-input")).not.toBeNull());
    expect(query(el, ".amount.total")!.textContent).toBe(money("60.52"));
    click(el, ".confirm");
    expect(collected).toHaveBeenCalledWith({
      method: "card",
      amount: "60.52",
      owed: "60.52",
      externalProvider: "other",
    });
  });

  it("reads once while the read is unanswered, however often Cash is pressed", async () => {
    let answer!: (balance: BillBalance) => void;
    const readOwed = vi.fn(() => new Promise<BillBalance>((resolve) => (answer = resolve)));
    const { el } = await collectAt("80.52", readOwed);
    click(el, ".pay");
    await el.updateComplete;
    click(el, ".pay");
    click(el, ".pay-card");
    await el.updateComplete;
    expect(readOwed).toHaveBeenCalledOnce();
    expect(query(el, ".confirm")).toBeNull();
    answer(partPaid());
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    expect(query(el, ".ref-input")).toBeNull();
  });

  it("a failed read opens nothing and says so, and Cash pressed again reads again", async () => {
    const readOwed = vi
      .fn<(orderId: string) => Promise<BillBalance>>()
      .mockRejectedValueOnce({ code: "network.unavailable" })
      .mockResolvedValueOnce(partPaid());
    const { el } = await collectAt("80.52", readOwed);
    click(el, ".pay");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).toContain(t("tender.owed_read_failed")),
    );
    expect(query(el, ".confirm")).toBeNull();
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    expect(readOwed).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.textContent).not.toContain(t("tender.owed_read_failed"));
    expect(query(el, ".amount.total")!.textContent).toBe(money("60.52"));
  });

  it("an order of 0.00 reads nothing and sends a zero tender", async () => {
    const readOwed = vi.fn(async () => partPaid());
    const { el, collected } = await collectAt("0.00", readOwed);
    click(el, ".pay");
    await el.updateComplete;
    click(el, ".confirm");
    expect(readOwed).not.toHaveBeenCalled();
    expect(collected).toHaveBeenCalledWith({ method: "cash", amount: "0" });
  });

  it("an unpaid bill shows its total as before", async () => {
    const unpaid = balanceOf({ status: "placed", total: "80.52", outstanding: "80.52" });
    const { el } = await collectAt("80.52", async () => unpaid);
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    expect(query(el, ".summary .row .label")!.textContent).toBe(t("label.total"));
    expect(query(el, ".amount.total")!.textContent).toBe(money("80.52"));
    await type(el, "90");
    expect(query(el, ".row.change .amount")!.textContent).toBe(money("9.48"));
  });
  it.each([
    [
      "settled",
      balanceOf({ status: "settled", total: "80.52", received: "80.52", outstanding: "0.00" }),
    ],
    ["open", balanceOf({ status: "open", total: "80.52", outstanding: "80.52" })],
    [
      "owing 0.00",
      balanceOf({ status: "placed", total: "80.52", received: "80.52", outstanding: "0.00" }),
    ],
  ])("a %s bill opens neither Cash nor the card at the order's total", async (_name, balance) => {
    const readOwed = vi.fn(async () => balance);
    const { el } = await collectAt("80.52", readOwed);
    for (const [presses, button] of [".pay", ".pay-card"].entries()) {
      click(el, button);
      await vi.waitFor(() => expect(readOwed).toHaveBeenCalledTimes(presses + 1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect(el.shadowRoot!.textContent).toContain(t("tender.nothing_owed"));
      expect(query(el, ".confirm")).toBeNull();
      expect(query(el, ".ref-input")).toBeNull();
    }
  });

  it("a bill with a card payment in progress opens no hand-keyed card and says why", async () => {
    const inFlight = balanceOf({
      status: "placed",
      total: "80.52",
      received: "20.00",
      reserved: "60.52",
      outstanding: "0.00",
    });
    const { el } = await collectAt("80.52", async () => inFlight);
    click(el, ".pay-card");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).toContain(t("sale.payment_in_flight")),
    );
    expect(query(el, ".ref-input")).toBeNull();
  });

  it("an answer the till cannot read counts as a failed read, and Cash pressed again reads again", async () => {
    const readOwed = vi
      .fn<(orderId: string) => Promise<BillBalance>>()
      .mockResolvedValueOnce({ ...partPaid(), outstanding: "" })
      .mockResolvedValueOnce(partPaid());
    const { el } = await collectAt("80.52", readOwed);
    click(el, ".pay");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).toContain(t("tender.owed_read_failed")),
    );
    expect((query(el, ".pay") as HTMLElement & { loading: boolean }).loading).toBe(false);
    click(el, ".pay");
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    expect(readOwed).toHaveBeenCalledTimes(2);
  });

  it("a read still unanswered for one order neither blocks Cash on the next nor opens it", async () => {
    const answers = new Map<string, (balance: BillBalance) => void>();
    const readOwed = vi.fn(
      (orderId: string) => new Promise<BillBalance>((resolve) => answers.set(orderId, resolve)),
    );
    const { el } = await collectAt("80.52", readOwed);
    const lines = [...el.store.lines];
    const first = el.store.id;
    click(el, ".pay");
    await el.updateComplete;
    el.store.loadFrom("order-b", lines);
    await el.updateComplete;
    click(el, ".pay");
    await el.updateComplete;
    expect(readOwed.mock.calls.map(([id]) => id)).toEqual([first, "order-b"]);
    answers.get("order-b")!(balanceOf({ status: "placed", total: "80.52", outstanding: "40.52" }));
    await vi.waitFor(() => expect(query(el, ".confirm")).not.toBeNull());
    answers.get(first)!(partPaid());
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(query(el, ".amount.total")!.textContent).toBe(money("40.52"));
  });

  it("an answer arriving after the order was left and opened again opens nothing", async () => {
    let answer!: (balance: BillBalance) => void;
    const readOwed = vi.fn(() => new Promise<BillBalance>((resolve) => (answer = resolve)));
    const { el } = await collectAt("80.52", readOwed);
    const lines = [...el.store.lines];
    const first = el.store.id;
    click(el, ".pay");
    await el.updateComplete;
    el.store.loadFrom("order-b", lines);
    await el.updateComplete;
    el.store.loadFrom(first, lines);
    await el.updateComplete;
    answer(partPaid());
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(query(el, ".confirm")).toBeNull();
    expect((query(el, ".pay") as HTMLElement & { loading: boolean }).loading).toBe(false);
  });

  it.each([
    ["moves to the Pay window", { paymentWindow: true }],
    ["goes back to the order stage", { stage: "order" as const }],
    ["is taken as a prepay order", { mode: "prepay" as const }],
  ])("a late answer opens nothing once the order %s", async (_name, change) => {
    let answer!: (balance: BillBalance) => void;
    const readOwed = vi.fn(() => new Promise<BillBalance>((resolve) => (answer = resolve)));
    const { el } = await collectAt("80.52", readOwed);
    click(el, ".pay");
    await el.updateComplete;
    Object.assign(el, change);
    await el.updateComplete;
    answer(partPaid());
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(query(el, ".confirm")).toBeNull();
  });

  it("the hand-keyed card labels what is owed apart from the tip added to it", async () => {
    const { el } = await collectAt("80.52", async () => partPaid());
    el.tipsEnabled = true;
    click(el, ".pay-card");
    await vi.waitFor(() => expect(query(el, ".ref-input")).not.toBeNull());
    expect(query(el, ".summary .row .label")!.textContent).toBe(t("bill_pay.outstanding"));
    const tip = query(el, ".tip-input") as HTMLElement & { updateComplete: Promise<unknown> };
    await tip.updateComplete;
    const inner = tip.shadowRoot!.querySelector("input")!;
    inner.value = "5";
    inner.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(query(el, ".amount.total")!.textContent).toBe(money("65.52"));
    expect(query(el, ".summary .row .label")!.textContent).toBe(t("bill_pay.quiet_amount"));
  });
});
