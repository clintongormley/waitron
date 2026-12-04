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
    expect(collected).toHaveBeenCalledWith({ method: "cash", amount: "70" });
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
});
