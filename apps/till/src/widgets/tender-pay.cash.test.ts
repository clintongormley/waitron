import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { EMPTY_REQUIRED, LeaveController } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./tender-pay.js";
import type { ConfirmPaymentDetail, TillTenderPay } from "./tender-pay.js";
import type { TillProduct } from "../api/menu-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { balanceOf } from "../../test/bill-pay-app.js";
import {
  backFromCash,
  cashField,
  cashFoot,
  cashScreen,
  chooseCash,
  pressCashFoot,
  pressCashKeys,
} from "../../test/cash-pay.js";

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

const money = (amount: string) => formatMoney(amount, currentLocale());
const owing = (outstanding: string) => balanceOf({ status: "placed", total: "80.52", outstanding });

/** A Counter order collected after its receipt was issued: no Pay window, the owed amount read at
 * Cash, and a leave guard that would ask about typed cash. */
class CounterCashApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly store = new WorkingOrderStore();
  readOwed: (orderId: string) => Promise<BillBalance> = async () => owing("80.52");
  collected: ConfirmPaymentDetail[] = [];
  quietTaps = 0;
  override render() {
    return html`<till-tender-pay
        .store=${this.store}
        mode="ticket_then_pay"
        stage="collect"
        .readOwed=${this.readOwed}
        @collect-order=${(e: CustomEvent<ConfirmPaymentDetail>) => this.collected.push(e.detail)}
        @pay-quiet-tap=${() => this.quietTaps++}
      ></till-tender-pay>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("counter-cash-test-app", CounterCashApp);

async function mount(unitPrice = "80.52", props: Partial<Pick<CounterCashApp, "readOwed">> = {}) {
  const { el: app } = await mountWidget<CounterCashApp>("counter-cash-test-app", props);
  app.store.addProduct(dish(unitPrice), "1");
  await app.updateComplete;
  const form = app.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
  await form.updateComplete;
  return { app, form };
}

async function pressCash(form: TillTenderPay): Promise<void> {
  form.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
  await vi.waitFor(() => expect(cashScreen(form)).not.toBeNull());
  await form.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "wt-dialog",
  )!.updateComplete;
}

async function questionOpen(app: CounterCashApp): Promise<boolean> {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q.open;
}

function unload(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("the Counter's form, collecting an issued order: Cash", () => {
  it("checks blank cash before collecting the order", async () => {
    const { app, form } = await mount();
    await pressCash(form);
    expect(cashFoot(form).disabled).toBe(false);
    await pressCashFoot(form);
    expect(cashField(form)!.error).toBe(EMPTY_REQUIRED);
    expect(app.collected).toEqual([]);
  });

  it("opens the Cash screen for what the box says is owed, with Back to the Counter", async () => {
    const { form } = await mount();
    await pressCash(form);
    expect(text(cashScreen(form)!.querySelector("[data-quiet-pay-amount]"))).toBe(money("80.52"));
    const bar = cashScreen(form)!.querySelector<HTMLElement & { backLabel: string }>("wt-top-bar")!;
    expect(bar.backLabel).toBe(t("tab.counter"));
    expect(form.shadowRoot!.querySelector(".confirm")).toBeNull();
  });

  it("names the order in the top bar: its label, else the name the order panel gives it", async () => {
    const { app, form } = await mount();
    const subtitle = () =>
      cashScreen(form)!.querySelector<HTMLElement & { subtitle: string }>("wt-top-bar")!.subtitle;
    await pressCash(form);
    expect(subtitle()).toBe(t("floor.unsent_bill_unnumbered"));
    await backFromCash(form);
    app.store.label = "Riley";
    await form.updateComplete;
    await pressCash(form);
    expect(subtitle()).toBe("Riley");
  });

  it("a card's answer arriving over Cash leaves Cash, dropping its cash and its guard", async () => {
    const { form } = await mount();
    await pressCash(form);
    await pressCashKeys(form, ["5", "0"]);
    expect(unload()).toBe(true);
    form.cardOutcome = { outcome: "declined" };
    await form.updateComplete;
    expect(cashScreen(form)).toBeNull();
    expect(unload()).toBe(false);
  });

  it("sits beside the order column, as Pay's window does", async () => {
    const { form } = await mount();
    form.readOrderSheetInsets = () => ({ start: 320, end: 0 });
    await pressCash(form);
    const dialog = form.shadowRoot!.querySelector<HTMLElement & { panelInset?: number }>(
      "wt-dialog",
    )!;
    expect(dialog.panelInset).toBe(320);
    expect(dialog.hasAttribute("data-pay-docked")).toBe(true);
  });

  it("takes the whole screen on a phone held sideways", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(844, 390);
    try {
      const { form } = await mount();
      form.readOrderSheetInsets = () => ({ start: 320, end: 0 });
      await pressCash(form);
      const dialog = form.shadowRoot!.querySelector<HTMLElement & { panelInset?: number }>(
        "wt-dialog",
      )!;
      expect(dialog.panelInset).toBe(0);
      expect(dialog.hasAttribute("data-pay-docked")).toBe(false);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it("the cash field has no bottom margin, so the keypad sits where Find a bill's does", async () => {
    const { form } = await mount();
    await pressCash(form);
    expect(getComputedStyle(cashField(form)!).marginBlockEnd).toBe("0px");
  });

  it("a part-paid bill shows what is still owed, and €70 is not short", async () => {
    const { app, form } = await mount("80.52", { readOwed: async () => owing("60.52") });
    await pressCash(form);
    expect(text(cashScreen(form)!.querySelector("[data-quiet-pay-amount]"))).toBe(money("60.52"));
    await pressCashKeys(form, ["7", "0"]);
    expect(cashFoot(form).disabled).toBe(false);
    await pressCashFoot(form);
    expect(app.collected).toEqual([{ method: "cash", amount: "70", owed: "60.52" }]);
  });

  it("the €90 tile sends 90.00 and the Counter's screen closes at the press", async () => {
    const { app, form } = await mount();
    await pressCash(form);
    await chooseCash(form, "90");
    await pressCashFoot(form);
    expect(app.collected).toEqual([{ method: "cash", amount: "90.00", owed: "80.52" }]);
    expect(cashScreen(form)).toBeNull();
  });

  it("typing 9 and 0 sends 90", async () => {
    const { app, form } = await mount();
    await pressCash(form);
    await pressCashKeys(form, ["9", "0"]);
    await pressCashFoot(form);
    expect(app.collected).toEqual([{ method: "cash", amount: "90", owed: "80.52" }]);
  });

  it("a press that lands before the keypad's change is drawn checks the cash it sends", async () => {
    const { app, form } = await mount();
    await pressCash(form);
    await pressCashKeys(form, ["9", "0"]);
    expect(cashFoot(form).disabled).toBe(false);
    const pad = form.shadowRoot!.querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    cashFoot(form).click();
    await form.updateComplete;
    expect(app.collected).toEqual([]);
  });

  it("a quiet Pay's press sends nothing, tells the screen and keeps the cash chosen", async () => {
    const { app, form } = await mount();
    await pressCash(form);
    await chooseCash(form, "90");
    form.payQuiet = true;
    await form.updateComplete;
    await pressCashFoot(form);
    expect(app.collected).toEqual([]);
    expect(app.quietTaps).toBe(1);
    expect(cashScreen(form)).not.toBeNull();
    form.payQuiet = false;
    await form.updateComplete;
    await pressCashFoot(form);
    expect(app.collected).toEqual([{ method: "cash", amount: "90.00", owed: "80.52" }]);
    expect(app.quietTaps).toBe(1);
  });

  for (const route of ["Back", "Escape"] as const) {
    it(`${route} after typing leaves to the Counter without asking and sends nothing`, async () => {
      const { app, form } = await mount();
      await pressCash(form);
      await pressCashKeys(form, ["5", "0"]);
      if (route === "Back") await backFromCash(form);
      else {
        const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
        const closed = new Promise<Event>((resolve) => {
          dialog.addEventListener("wt-close", resolve, { once: true });
        });
        await userEvent.keyboard("{Escape}");
        await closed;
      }
      await form.updateComplete;
      expect(await questionOpen(app)).toBe(false);
      expect(cashScreen(form)).toBeNull();
      expect(form.shadowRoot!.querySelector(".pay")).not.toBeNull();
      expect(app.collected).toEqual([]);
      expect(app.store.lines).toHaveLength(1);
    });
  }

  it("at €0.00 there is no Cash screen: Confirm sends a zero tender with no cash box or keypad", async () => {
    const readOwed = vi.fn(async () => owing("0.00"));
    const { app, form } = await mount("0.00", { readOwed });
    form.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
    await form.updateComplete;
    expect(cashScreen(form)).toBeNull();
    expect(cashField(form)).toBeNull();
    expect(form.shadowRoot!.querySelector("[name=tendered]")).toBeNull();
    expect(form.shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
    expect(form.shadowRoot!.querySelector(".row.change")).toBeNull();
    expect(text(form.shadowRoot!.querySelector(".amount.total"))).toBe(money("0.00"));
    expect(form.shadowRoot!.querySelector(".confirm")!.hasAttribute("disabled")).toBe(false);
    form.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    expect(readOwed).not.toHaveBeenCalled();
    expect(app.collected).toEqual([{ method: "cash", amount: "0" }]);
  });

  it("at €0.00, after Cash the text is inset as the order's Total row is, and the buttons keep Cash and Card's width", async () => {
    const { form } = await mount("0.00");
    const root = form.shadowRoot!;
    const span = (selectors: string) => {
      const boxes = [...root.querySelectorAll(selectors)].map((node) =>
        node.getBoundingClientRect(),
      );
      expect(boxes.length).toBeGreaterThan(0);
      return [Math.min(...boxes.map((b) => b.left)), Math.max(...boxes.map((b) => b.right))];
    };
    const tenders = span(".pay, .pay-card");
    root.querySelector<HTMLElement>(".pay")!.click();
    await form.updateComplete;
    const edges = form.getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.width = getComputedStyle(form).getPropertyValue("--wt-space-4").trim();
    root.append(probe);
    const space4 = probe.getBoundingClientRect().width;
    probe.remove();
    expect(space4).toBeGreaterThan(0);
    for (const selector of [".tender-kind", ".row"]) {
      const box = root.querySelector(selector)!.getBoundingClientRect();
      expect([selector, box.left - edges.left, edges.right - box.right]).toEqual([
        selector,
        space4,
        space4,
      ]);
    }
    for (const selector of [".confirm", ".cancel"]) {
      expect([selector, ...span(selector)]).toEqual([selector, ...tenders]);
    }
  });

  it("at €0.00, Escape after pressing Cash does what Cancel does: back to the Counter, nothing sent", async () => {
    const { app, form } = await mount("0.00");
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>(".pay")!);
    await form.updateComplete;
    await userEvent.keyboard("{Escape}");
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector(".confirm")).toBeNull();
    expect(form.shadowRoot!.querySelector(".pay")).not.toBeNull();
    expect(app.collected).toEqual([]);
  });
});
