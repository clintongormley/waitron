import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { blurAll, cleanupWidgets, mountWidget, textFieldsIn } from "./test-helpers.js";
import { TillTenderPay, type CardOutcome } from "./tender-pay.js";
import type { OrderFlow } from "../api/orders-api.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import { page, userEvent } from "vitest/browser";
import { dialogOpenUnder } from "./track-dialog.js";
import { cashFoot, cashScreen, pressCashFoot, pressCashKeys } from "../../test/cash-pay.js";

const coffee: TillProduct = {
  id: "cafe",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-each",
    name: { en: "unit", es: "unidad" },
    abbreviation: { en: "ea", es: "ud" },
    precision: 0,
    hardwareUnit: null,
  },
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const ham: TillProduct = {
  id: "jamon",
  name: "Jamón",
  customerName: { es: "Jamón para el cliente" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-kg",
    name: { en: "kg", es: "kg" },
    abbreviation: { en: "kg", es: "kg" },
    precision: 3,
    hardwareUnit: "kg",
  },
  unitPrice: "10.00",
  category: "charcutería",
  allergens: null,
};

const portion: TillProduct = {
  ...coffee,
  id: "portion",
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-portion",
    name: { en: "portion" },
    abbreviation: { en: "pt" },
    precision: 2,
    hardwareUnit: null,
  },
};

async function press(el: TillTenderPay, key: string): Promise<void> {
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
  await el.updateComplete;
}

async function type(el: TillTenderPay, keys: string): Promise<void> {
  for (const key of keys) await press(el, key);
}

async function typeInput(el: TillTenderPay, selector: string, text: string): Promise<void> {
  const input = el.shadowRoot!.querySelector(selector) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await input.updateComplete;
  const inner = input.shadowRoot!.querySelector("input")!;
  inner.value = text;
  inner.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

const typeLabel = (el: TillTenderPay, text: string) => typeInput(el, ".label-input", text);
const typeRef = (el: TillTenderPay, text: string) => typeInput(el, ".ref-input", text);
const typeTip = (el: TillTenderPay, text: string) => typeInput(el, ".tip-input", text);

/** Types `keys` on the Cash screen that Cash opened, and presses its foot. */
async function payCash(el: TillTenderPay, keys: string): Promise<void> {
  await pressCashKeys(el, [...keys]);
  await pressCashFoot(el);
}

/** A real `click()` toggles `checked` before `change` fires, unlike a synthetic `change` event on an
 * unchanged checkbox. */

const query = (el: TillTenderPay, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillTenderPay, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

afterEach(cleanupWidgets);

describe("A738 Park name dialog", () => {
  async function open() {
    const store = new WorkingOrderStore();
    store.addProduct({ ...coffee, name: "Staff coffee" }, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".hold");
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-dialog");
    expect(dialog, "Park must open a modal name window").not.toBeNull();
    await dialog!.updateComplete;
    expect(dialog!.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    expect(dialogOpenUnder(el)).toBe(true);
    return { el, store, dialog: dialog! };
  }

  it.each([
    { label: "  Guest 07  ", expected: "Guest 07" },
    { label: "", expected: undefined },
    { label: "   ", expected: undefined },
  ])(
    "keeps the optional-name payload for $label across a minute change and sends Enter once",
    async ({ label, expected }) => {
      const { el, dialog } = await open();
      const parks: unknown[] = [];
      el.addEventListener("park-order", (event) => parks.push((event as CustomEvent).detail));
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.setSystemTime(new Date("2026-10-20T10:59:59Z"));
      await typeLabel(el, label);
      vi.setSystemTime(new Date("2026-10-20T11:00:01Z"));
      const input = el.shadowRoot!.querySelector("wt-input")!;
      await input.updateComplete;
      const native = input.shadowRoot!.querySelector("input")!;
      const closed = new Promise((resolve) =>
        dialog.addEventListener("wt-close", resolve, { once: true }),
      );
      for (let i = 0; i < 2; i++)
        native.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
      expect(parks).toEqual([{ label: expected }]);
      await closed;
      await el.updateComplete;
      expect(el.shadowRoot!.activeElement).toBe(query(el, ".hold"));
      expect(query(el, ".label-input")).toBeNull();
      expect(dialogOpenUnder(el)).toBe(false);
    },
  );

  it.each(["cancel", "escape"] as const)(
    "%s closes without parking and returns focus",
    async (way) => {
      const { el, store, dialog } = await open();
      const parks: unknown[] = [];
      el.addEventListener("park-order", (event) => parks.push((event as CustomEvent).detail));
      const closed = new Promise((resolve) =>
        dialog.addEventListener("wt-close", resolve, { once: true }),
      );
      if (way === "cancel") click(el, ".cancel");
      else await userEvent.keyboard("{Escape}");
      await closed;
      await el.updateComplete;
      expect(parks).toEqual([]);
      expect(store.lines.map((line) => line.quantity)).toEqual(["1"]);
      expect(el.shadowRoot!.activeElement).toBe(query(el, ".hold"));
    },
  );

  it.each(["empty", "busy"] as const)(
    "refuses a stale Park control after the basket becomes %s",
    async (kind) => {
      const { el, store, dialog } = await open();
      const parks: unknown[] = [];
      el.addEventListener("park-order", (event) => parks.push((event as CustomEvent).detail));
      const confirm = query(el, ".park") as HTMLElement;
      if (kind === "busy") el.busy = true;
      else store.removeLine(0);
      confirm.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      await el.updateComplete;
      expect(parks).toEqual([]);
      expect(dialog.open).toBe(true);
      expect(query(el, ".park")!.hasAttribute("disabled")).toBe(true);
    },
  );
});

describe("till-tender-pay", () => {
  it("fences an unanswered confirmation's busy and superseded buttons", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      confirmation: {
        tender: { method: "card", amount: "120.00", externalRef: "old" },
        outstanding: "120.00",
      },
    });
    const confirm = vi.fn();
    el.addEventListener("confirm-payment", (event) => confirm((event as CustomEvent).detail));
    const old = query(el, ".confirm") as HTMLElement;
    el.busy = true;
    old.click();
    await el.updateComplete;
    expect(old.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    expect((old as HTMLElementTagNameMap["wt-button"]).loading).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    el.held = true;
    await el.updateComplete;
    expect((old as HTMLElementTagNameMap["wt-button"]).loading).toBe(false);
    expect(old.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    el.held = false;
    el.busy = false;
    el.confirmation = {
      tender: { method: "cash", amount: "25.00" },
      outstanding: "20.00",
    };
    old.click();
    expect(confirm).not.toHaveBeenCalled();
    await el.updateComplete;
    click(el, ".confirm");
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      method: "cash",
      amount: "25.00",
    });
  });

  it("waits for a counter cash question before opening amount entry and stays idle on cancel", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    let answer: ((proceed: boolean) => void) | undefined;
    el.addEventListener("check-before-tender", (event) => {
      event.preventDefault();
      answer = (event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve;
    });
    click(el, ".pay");
    await el.updateComplete;
    expect(answer).toBeTypeOf("function");
    expect(query(el, ".paying")).toBeNull();
    answer!(false);
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull();
    click(el, ".pay");
    answer!(true);
    await vi.waitFor(() => expect(query(el, "till-numeric-pad")).not.toBeNull());
  });

  it("does not give a new basket the late agreement from the previous basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    el.addEventListener("check-before-tender", (event) => {
      event.preventDefault();
      (
        event as CustomEvent<{ resolve(proceed: boolean, agreement: { menuIds: string[] }): void }>
      ).detail.resolve(true, { menuIds: ["lunch"] });
    });
    click(el, ".pay");
    store.clear();
    store.addProduct(coffee, "1");
    expect(el.takeAgreement()).toBeUndefined();
  });

  it("waits for the question before integrated card collection", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider: "simulator",
    });
    const order: string[] = [];
    let answer: ((proceed: boolean) => void) | undefined;
    el.addEventListener("check-before-tender", (event) => {
      event.preventDefault();
      order.push("question");
      answer = (event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve;
    });
    el.addEventListener("collect-card", () => order.push("collect"));
    click(el, ".pay-card");
    expect(order).toEqual(["question"]);
    answer!(true);
    await page
      .elementLocator(el)
      .getByRole("button", { name: t("card.simulation_captured") })
      .click();
    await vi.waitFor(() => expect(order).toEqual(["question", "collect"]));
  });
  it("registers as a custom element", () => {
    expect(customElements.get("till-tender-pay")).toBe(TillTenderPay);
  });

  it("disables Cash when the basket is empty", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    expect(query(el, ".pay")!.hasAttribute("disabled")).toBe(true);
    expect(el.shadowRoot!.textContent).toContain(t("tender.cash"));
  });

  it("enables Cash once a line is rung up, reacting to store changes", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.addProduct(coffee, "2");
    await el.updateComplete;
    expect(query(el, ".pay")!.hasAttribute("disabled")).toBe(false);
  });

  describe("receipt language", () => {
    const languageButton = (el: TillTenderPay) =>
      query(el, "[data-receipt-language]") as HTMLElement | null;
    afterEach(() => setLocale("en-GB"));

    it("offers no language button when one receipt language is offered", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        receiptLanguages: ["es-ES"],
        receiptLanguage: "es-ES",
      });

      expect(languageButton(el)).toBeNull();
    });

    it("names the chosen language and asks for another without starting a tender", async () => {
      setLocale("es-ES");
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "ca-ES",
      });
      const chosen = vi.fn();
      const payment = vi.fn();
      el.addEventListener("choose-receipt-language", chosen);
      el.addEventListener("confirm-payment", payment);

      const button = languageButton(el)!;
      expect(button.textContent?.trim()).toBe("Ticket: Catalán");
      expect(button.hasAttribute("aria-label")).toBe(false);
      expect(button.getAttribute("variant")).toBe("secondary");
      button.click();

      expect(chosen).toHaveBeenCalledOnce();
      expect(payment).not.toHaveBeenCalled();
    });

    it("offers the language button when collecting a placed order", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        mode: "ticket_then_pay",
        stage: "collect",
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "es-ES",
      });

      expect(languageButton(el)!.textContent?.trim()).toBe("Receipt: Spanish");
    });

    it("can choose a receipt language and pay a placed set-menu order", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        mode: "ticket_then_pay",
        stage: "collect",
        hasSetMenus: true,
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "es-ES",
      });
      const paid = vi.fn();
      el.addEventListener("counter-bill-pay", paid);
      expect(query(el, ".pay")).toBeNull();
      expect(languageButton(el)!.hasAttribute("disabled")).toBe(false);
      await userEvent.click(query(el, "[data-counter-pay]") as HTMLElement);
      expect(paid).toHaveBeenCalledOnce();
    });

    it("disables the language button while the basket is empty", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "es-ES",
      });

      expect(languageButton(el)!.hasAttribute("disabled")).toBe(true);
    });
  });

  it.each([true, false])(
    "a set-menu order pays in the payment window even when its basket totals nothing (paymentWindow %s)",
    async (paymentWindow) => {
      const store = new WorkingOrderStore();
      store.addProduct({ ...coffee, unitPrice: "0.00" }, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        paymentWindow,
        hasSetMenus: true,
      });
      const paid = vi.fn();
      el.addEventListener("counter-bill-pay", paid);

      const pay = query(el, "[data-counter-pay]") as HTMLElementTagNameMap["wt-button"];
      expect(pay.disabled).toBe(false);
      expect(pay.variant).toBe("primary");
      expect(query(el, ".pay, .pay-card")).toBeNull();
      await userEvent.click(pay);
      expect(paid).toHaveBeenCalledOnce();
    },
  );

  it.each(["order", "collect"] as const)(
    "offers no payment for a set menu with no dish at the %s stage",
    async (stage) => {
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store: new WorkingOrderStore(),
        mode: "ticket_then_pay",
        stage,
        paymentWindow: true,
        hasSetMenus: true,
      });

      expect(query(el, "[data-counter-pay]")!.hasAttribute("disabled")).toBe(true);
      expect(query(el, "[data-counter-pay]")!.getAttribute("variant")).toBe("secondary");
    },
  );

  it("Cash opens the Cash screen at the order's total when no owed amount is read", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    expect(cashScreen(el)!.querySelector("[data-quiet-pay-amount]")!.textContent).toBe(
      formatMoney("3.00", currentLocale()),
    );
  });

  it("gates the cash tender against the extras-aware total, not the dish-only price", async () => {
    // A café ×2 (3.00) with a +0.50/dish oat-milk pick → extras-aware total (1.50 + 0.50) × 2 = 4.00.
    // The Cash screen is given `store.total`, so it must demand 4.00, not the dish-only 3.00 —
    // otherwise a short 3.00 tender would settle a 4.00 order.
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2", {
      extras: [
        {
          listId: "list-milk",
          productId: "p-oat",
          name: "Leche de avena",
          price: "0.50",
          quantity: 1,
        },
      ],
    });
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay");
    await el.updateComplete;
    expect(cashScreen(el)!.querySelector("[data-quiet-pay-amount]")!.textContent).toBe(
      formatMoney("4.00", currentLocale()),
    );
    await payCash(el, "3"); // 3.00 covers the dish-only price but is SHORT of the 4.00 total
    expect(spy).not.toHaveBeenCalled();
    await pressCashKeys(el, ["backspace"]);
    await payCash(el, "4"); // exactly the extras-aware total
    expect(spy).toHaveBeenCalledExactlyOnceWith({ method: "cash", amount: "4" });
  });

  it("emits confirm-payment with the full operator-entered tendered amount", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay");
    await el.updateComplete;
    await payCash(el, "5"); // tendered 5, not the 3.00 total
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5" });
  });

  it("confirms a total of 0.00 by card", async () => {
    const store = new WorkingOrderStore();
    store.addProduct({ ...coffee, id: "agua", name: "Agua", unitPrice: "0.00" }, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));

    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");

    expect(spy.mock.calls).toEqual([
      [{ method: "card", amount: "0.00", externalProvider: "other" }],
    ]);
  });

  it("disables Cash while busy (a sale is in flight), even with a rung-up basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // Cash would otherwise be enabled
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, busy: true });
    expect(query(el, ".pay")!.hasAttribute("disabled")).toBe(true);
  });

  it("disables the Cash screen's foot while busy even when the tender covers the total", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await pressCashKeys(el, ["5"]); // tender ≥ total → the foot normally enabled
    expect(cashFoot(el).disabled).toBe(false);
    el.busy = true;
    await el.updateComplete;
    expect(cashFoot(el).disabled).toBe(true);
  });

  it("guards a double Add: two rapid clicks before re-render ring the weighed line ONCE", async () => {
    const store = new WorkingOrderStore();
    const addSpy = vi.spyOn(store, "addProduct");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await type(el, "0.320");
    click(el, ".add");
    click(el, ".add");
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(store.lines).toHaveLength(1);
  });

  it("returns to idle from the weigh screen when Cancel is tapped, adding no line", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await type(el, "0.320");
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, "wt-price-input")).toBeNull();
    expect(store.lines).toHaveLength(0); // the weighed product was not rung up
  });

  it.each([false, true])("keeps Cancel with Add blocked (sending %s)", async (sending) => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await type(el, "0.320");
    if (sending) store.sending = true;
    else store.lockEdits();
    await el.updateComplete;
    expect(query(el, ".add")!.hasAttribute("disabled")).toBe(true);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(store.lines).toHaveLength(0);
  });

  it.each([true, false])("allows Cancel during a payment hold only (held %s)", async (held) => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    el.busy = true;
    el.held = held;
    await el.updateComplete;

    expect(query(el, ".cancel")!.hasAttribute("disabled")).toBe(!held);
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, "till-numeric-pad") === null).toBe(held);
    expect(store.lines).toHaveLength(0);
  });

  it("keeps a declined card's Retry when staff tap a measured product", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardOutcome: { outcome: "declined" },
      cardProvider: "simulator",
    });
    expect(query(el, ".retry")).not.toBeNull();
    store.emit("product-selected", {
      ...portion,
      unit: { ...portion.unit!, precision: 0, measure: true },
    } satisfies TillProduct);
    await el.updateComplete;
    expect(query(el, ".retry")).not.toBeNull();
    expect(query(el, "till-numeric-pad")).toBeNull();
  });

  it("prompts for kg when a weight product is selected", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    expect(query(el, 'wt-price-input[unit="kg"]')).not.toBeNull();
    expect(query(el, ".prompt")).toBeNull();
    expect(query(el, "till-numeric-pad")).not.toBeNull();
    expect(query(el, "[data-quantity-step]")).toBeNull();
  });

  it("ignores a non-weight product selection", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", coffee); // an `each` product never weighs
    await el.updateComplete;
    expect(query(el, "wt-price-input")).toBeNull();
    expect(query(el, ".pay")).not.toBeNull(); // still idle
  });

  it("adds a weight line via the store and returns to idle", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await type(el, "0.320");
    click(el, ".add");
    await el.updateComplete;
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toBe(ham);
    expect(store.lines[0]!.quantity).toBe("0.320");
    expect(query(el, ".pay")).not.toBeNull();
  });

  it("accepts a fractional custom unit without a hardware mapping", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", portion);
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).not.toContain("kg");
    await type(el, "0.25");
    click(el, ".add");
    expect(store.lines).toEqual([{ product: portion, quantity: "0.25" }]);
  });

  it("disables Add and refuses a zero or empty weight", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    expect(query(el, ".add")!.hasAttribute("disabled")).toBe(true); // empty
    click(el, ".add"); // force-click the disabled Add: the guard must no-op
    await el.updateComplete;
    expect(store.lines).toHaveLength(0);
    await type(el, "0"); // an explicit zero is still non-positive
    expect(query(el, ".add")!.hasAttribute("disabled")).toBe(true);
    click(el, ".add");
    expect(store.lines).toHaveLength(0);
  });

  it("disables Add when the quantity exceeds the selected unit's precision", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await type(el, "0.1234");
    expect(query(el, ".add")!.hasAttribute("disabled")).toBe(true);
    click(el, ".add");
    expect(store.lines).toHaveLength(0);
  });

  it("shows a Hold button in the idle view, disabled on an empty basket", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    expect(query(el, ".hold")!.hasAttribute("disabled")).toBe(true);
    expect(el.shadowRoot!.textContent).toContain(t("action.hold"));
  });

  it("enables Hold once a line is rung up, reacting to store changes", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.addProduct(coffee, "2");
    await el.updateComplete;
    expect(query(el, ".hold")!.hasAttribute("disabled")).toBe(false);
  });

  it("disables Hold while busy (a sale is in flight), even with a rung-up basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // Hold would otherwise be enabled
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, busy: true });
    expect(query(el, ".hold")!.hasAttribute("disabled")).toBe(true);
  });

  it("opens the label prompt when Hold is tapped", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".hold");
    await el.updateComplete;
    expect(query(el, ".label-input")).not.toBeNull();
    expect(query(el, ".park")).not.toBeNull();
    expect(query(el, ".pay")).toBeNull(); // the idle Cash button is replaced by the prompt view
  });

  it("emits park-order with the entered label", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("park-order", (e) => spy((e as CustomEvent).detail));
    click(el, ".hold");
    await el.updateComplete;
    await typeLabel(el, "Table 4");
    click(el, ".park");
    expect(spy).toHaveBeenCalledWith({ label: "Table 4" });
  });

  it("emits park-order with no label when the field is left empty", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("park-order", (e) => spy((e as CustomEvent).detail));
    click(el, ".hold");
    await el.updateComplete;
    click(el, ".park"); // no label typed — the label is optional
    expect(spy).toHaveBeenCalledWith({ label: undefined });
  });

  it("shows an inline error for a long Park name and accepts a corrected name", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const parked = vi.fn();
    el.addEventListener("park-order", (event) => parked((event as CustomEvent).detail));
    click(el, ".hold");
    await el.updateComplete;
    await typeLabel(el, "A".repeat(41));
    click(el, ".park");
    await el.updateComplete;
    expect(parked).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-input.label-input")?.getAttribute("name")).toBe(
      "label",
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(".label-input")?.error,
    ).toBe(t("table.name_too_long"));
    await typeLabel(el, "Riley");
    await el.updateComplete;
    click(el, ".park");
    expect(parked).toHaveBeenCalledWith({ label: "Riley" });
  });

  it("returns to idle after Hold is confirmed", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".hold");
    await el.updateComplete;
    click(el, ".park");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull(); // back to the idle view (the app clears the basket)
    expect(query(el, ".label-input")).toBeNull();
  });

  it("returns to idle from the label prompt when Cancel is tapped, emitting nothing", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("park-order", () => spy());
    click(el, ".hold");
    await el.updateComplete;
    await typeLabel(el, "Table 4"); // a label is part-entered
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull(); // back to the idle Cash button
    expect(query(el, ".label-input")).toBeNull();
    expect(spy).not.toHaveBeenCalled(); // Cancel parks nothing
    expect(store.lines).toHaveLength(1); // basket untouched
  });

  it("shows a Card button in the idle view, disabled on an empty basket", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    expect(query(el, ".pay-card")!.hasAttribute("disabled")).toBe(true);
    expect(el.shadowRoot!.textContent).toContain(t("tender.card"));
  });

  it("enables Card once a line is rung up, reacting to store changes", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.addProduct(coffee, "2");
    await el.updateComplete;
    expect(query(el, ".pay-card")!.hasAttribute("disabled")).toBe(false);
  });

  it("disables Card while busy (a sale is in flight), even with a rung-up basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // Card would otherwise be enabled
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, busy: true });
    expect(query(el, ".pay-card")!.hasAttribute("disabled")).toBe(true);
  });

  it("opens the card screen showing the total, with no keypad, when Card is tapped", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay-card");
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain(t("tender.card"));
    expect(el.shadowRoot!.textContent).toContain(t("label.total"));
    expect(el.shadowRoot!.textContent).toContain(formatMoney("3.00", currentLocale()));
    expect(query(el, "till-numeric-pad")).toBeNull(); // a card charges the exact total — no keypad
    expect(query(el, ".ref-input")).not.toBeNull(); // the optional operation-number field
  });

  it("charges a saved order the box's total, not its lines added up", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 3); // lines 3.00
    store.holdBoxTotal("2.70");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain(formatMoney("2.70", currentLocale()));
    click(el, ".confirm");
    expect(spy).toHaveBeenCalledWith({ method: "card", amount: "2.70", externalProvider: "other" });
  });

  it("emits confirm-payment method:card with amount == total, no change entry", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // total 1.50
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");
    expect(spy).toHaveBeenCalledWith({ method: "card", amount: "1.50", externalProvider: "other" });
  });

  it("rides an entered externalRef along with the card tender", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // total 1.50
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    await typeRef(el, "OP-12345");
    click(el, ".confirm");
    expect(spy).toHaveBeenCalledWith({
      method: "card",
      amount: "1.50",
      externalProvider: "other",
      externalRef: "OP-12345",
    });
  });

  it("returns to idle after a confirmed card payment", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");
    await el.updateComplete;
    expect(query(el, ".pay-card")).not.toBeNull(); // back to the idle view
    expect(query(el, ".ref-input")).toBeNull();
  });

  it("returns to idle from the card screen when Cancel is tapped, emitting nothing", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", () => spy());
    click(el, ".pay-card");
    await el.updateComplete;
    await typeRef(el, "OP-12345"); // a ref is part-entered
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, ".pay-card")).not.toBeNull(); // back to the idle view
    expect(query(el, ".ref-input")).toBeNull();
    expect(spy).not.toHaveBeenCalled(); // Cancel never settles the sale
    expect(store.lines).toHaveLength(1); // basket untouched
  });

  it.each(["order", "collect"] as const)(
    "offers no cash at the %s stage on a device that does not take cash, and says the device takes no cash",
    async (stage) => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "2");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        mode: "ticket_then_pay",
        stage,
        takesCash: false,
      });
      expect(query(el, ".pay")).toBeNull();
      expect(query(el, ".pay-card")).not.toBeNull();
      expect(query(el, ".cash-at-till")?.textContent).toBe(t("tender.cash_at_till"));
    },
  );

  it("offers cash by default, with no line saying the device takes no cash", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, ".cash-at-till")).toBeNull();
  });

  it("both idle views (pay + collect) render the Card button by default", async () => {
    const payStore = new WorkingOrderStore();
    payStore.addProduct(coffee, "2");
    const pay = await mountWidget<TillTenderPay>("till-tender-pay", { store: payStore });
    expect(query(pay.el, ".pay-card")).not.toBeNull(); // Mode P (prepay) pay view

    const collectStore = new WorkingOrderStore();
    collectStore.addProduct(coffee, "2");
    const collect = await mountWidget<TillTenderPay>("till-tender-pay", {
      store: collectStore,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    expect(query(collect.el, ".pay-card")).not.toBeNull(); // Modes I/T collect view
  });

  it("defaults to mode prepay / stage order, unaffected by stage when mode is prepay", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, stage: "collect" });
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, ".hold")).not.toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("tender.cash"));
  });

  it("Modes I/T at the order stage show Cash + Card beside Place + Hold", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "order",
    });
    expect(query(el, ".place")).not.toBeNull();
    expect(query(el, ".hold")).not.toBeNull();
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, ".pay-card")).not.toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("action.place"));
  });

  it("Mode T (ticket_then_pay) at the order stage also shows Place + Hold", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "order",
    });
    expect(query(el, ".place")).not.toBeNull();
    expect(query(el, ".hold")).not.toBeNull();
  });

  describe.each(["ticket_then_pay", "ticket_then_pay"] as const)(
    "a %s zone at the order stage, which sends to the kitchen without payment",
    (mode) => {
      async function mountOrderStage() {
        const store = new WorkingOrderStore();
        store.addProduct(coffee, "2"); // total 3.00
        return mountWidget<TillTenderPay>("till-tender-pay", { store, mode, stage: "order" });
      }

      it("makes Cash the main action, with Card beside it and Place order and Hold as secondary", async () => {
        const { el } = await mountOrderStage();
        expect(query(el, ".pay")!.getAttribute("variant")).toBe("primary");
        expect(query(el, ".pay")!.textContent).toContain(t("tender.cash"));
        expect(query(el, ".pay-card")).not.toBeNull();
        expect(query(el, ".place")!.getAttribute("variant")).toBe("secondary");
        expect(query(el, ".place")!.textContent).toContain(t("action.place"));
        expect(query(el, ".hold")!.getAttribute("variant")).toBe("secondary");
      });

      it("pays the open order by cash with confirm-payment, not collect-order", async () => {
        const { el } = await mountOrderStage();
        const confirmSpy = vi.fn();
        const collectSpy = vi.fn();
        el.addEventListener("confirm-payment", (e) => confirmSpy((e as CustomEvent).detail));
        el.addEventListener("collect-order", collectSpy);
        click(el, ".pay");
        await el.updateComplete;
        await payCash(el, "5");
        expect(confirmSpy).toHaveBeenCalledWith({ method: "cash", amount: "5" });
        expect(collectSpy).not.toHaveBeenCalled();
      });

      it("pays the open order by manual card with confirm-payment, not collect-order", async () => {
        const { el } = await mountOrderStage();
        const confirmSpy = vi.fn();
        const collectSpy = vi.fn();
        el.addEventListener("confirm-payment", (e) => confirmSpy((e as CustomEvent).detail));
        el.addEventListener("collect-order", collectSpy);
        click(el, ".pay-card");
        await el.updateComplete;
        click(el, ".confirm");
        expect(confirmSpy).toHaveBeenCalledWith({
          method: "card",
          amount: "3.00",
          externalProvider: "other",
        });
        expect(collectSpy).not.toHaveBeenCalled();
      });

      it("still places the order from the secondary Place order button", async () => {
        const { el } = await mountOrderStage();
        const placed = vi.fn();
        el.addEventListener("place-order", placed);
        click(el, ".place");
        expect(placed).toHaveBeenCalledOnce();
      });
    },
  );

  it("disables Place on an empty basket and while busy", async () => {
    const store = new WorkingOrderStore();
    const { el: empty } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
    });
    expect(query(empty, ".place")!.hasAttribute("disabled")).toBe(true);

    const busyStore = new WorkingOrderStore();
    busyStore.addProduct(coffee, "2");
    const { el: busy } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store: busyStore,
      mode: "ticket_then_pay",
      busy: true,
    });
    expect(query(busy, ".place")!.hasAttribute("disabled")).toBe(true);
  });

  it("Place emits a composed, bubbling place-order with no detail", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
    });
    let captured: CustomEvent | undefined;
    el.addEventListener("place-order", (e) => (captured = e as CustomEvent));
    click(el, ".place");
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
    expect(captured!.detail).toBeNull();
  });

  it("Modes I/T at the collect stage show Cash + Card, not Place/Hold", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, ".pay-card")).not.toBeNull();
    expect(query(el, ".place")).toBeNull();
    expect(query(el, ".hold")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("tender.cash"));
    expect(el.shadowRoot!.textContent).toContain(t("tender.card"));
  });

  it("Mode T at the collect stage also shows Cash + Card", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, ".pay-card")).not.toBeNull();
  });

  describe.each([
    { locale: "en-GB", cash: "Cash", card: "Card" },
    { locale: "es-ES", cash: "Efectivo", card: "Tarjeta" },
  ])("in $locale, the cash and card buttons", ({ locale, cash, card }) => {
    afterEach(() => setLocale("en-GB"));

    const zones = [
      { mode: "prepay", stage: "order" },
      { mode: "ticket_then_pay", stage: "order" },
      { mode: "ticket_then_pay", stage: "order" },
      { mode: "ticket_then_pay", stage: "collect" },
      { mode: "ticket_then_pay", stage: "collect" },
    ] as const;

    async function mountAt(mode: OrderFlow, stage: "order" | "collect", width?: string) {
      setLocale(locale);
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "2");
      const mounted = await mountWidget<TillTenderPay>("till-tender-pay", { store, mode, stage });
      if (width !== undefined) {
        mounted.host.style.width = width;
        await mounted.el.updateComplete;
      }
      return mounted;
    }

    it.each(zones)(
      `read ${cash} then ${card}, both primary, in a $mode zone at the $stage stage`,
      async ({ mode, stage }) => {
        const { el } = await mountAt(mode, stage);
        const cashButton = query(el, ".pay")!;
        const cardButton = query(el, ".pay-card")!;
        expect(cashButton.textContent!.trim()).toBe(cash);
        expect(cardButton.textContent!.trim()).toBe(card);
        expect(cashButton.getAttribute("variant")).toBe("primary");
        expect(cardButton.getAttribute("variant")).toBe("primary");
        expect(cashButton.nextElementSibling).toBe(cardButton);
      },
    );

    it.each(zones)(
      `share one row in a 400px widget, ${cash} on the left, each half the width, in a $mode zone at the $stage stage`,
      async ({ mode, stage }) => {
        const { el } = await mountAt(mode, stage, "400px");
        const widget = el.getBoundingClientRect();
        const cashBox = query(el, ".pay")!.getBoundingClientRect();
        const cardBox = query(el, ".pay-card")!.getBoundingClientRect();
        expect(cardBox.top).toBe(cashBox.top);
        expect(cardBox.left).toBeGreaterThan(cashBox.right);
        expect(cashBox.left).toBeCloseTo(widget.left, 0);
        expect(cardBox.right).toBeCloseTo(widget.right, 0);
        expect(cardBox.width).toBeCloseTo(cashBox.width, 0);
      },
    );

    it.each(zones)(
      `stay inside a 106px widget in a $mode zone at the $stage stage`,
      async ({ mode, stage }) => {
        const { el } = await mountAt(mode, stage, "106px");
        const widget = el.getBoundingClientRect();
        for (const selector of [".pay", ".pay-card"]) {
          const box = query(el, selector)!.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(widget.left);
          expect(box.right).toBeLessThanOrEqual(widget.right);
        }
      },
    );
  });

  it("at the collect stage, the Cash screen's foot emits collect-order (not confirm-payment)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    const confirmSpy = vi.fn();
    const collectSpy = vi.fn();
    el.addEventListener("confirm-payment", confirmSpy);
    el.addEventListener("collect-order", (e) => collectSpy((e as CustomEvent).detail));
    expect(el.shadowRoot!.textContent).toContain(t("tender.cash")); // the idle button's own label
    click(el, ".pay");
    await el.updateComplete;
    await payCash(el, "5");
    expect(collectSpy).toHaveBeenCalledWith({ method: "cash", amount: "5" });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("at the collect stage, the card screen's Confirm emits collect-order, keeping the ref field", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // total 1.50
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    const confirmSpy = vi.fn();
    const collectSpy = vi.fn();
    el.addEventListener("confirm-payment", confirmSpy);
    el.addEventListener("collect-order", (e) => collectSpy((e as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    expect(query(el, ".ref-input")).not.toBeNull(); // the manual-card ref field is kept
    await typeRef(el, "OP-999");
    click(el, ".confirm");
    expect(collectSpy).toHaveBeenCalledWith({
      method: "card",
      amount: "1.50",
      externalProvider: "other",
      externalRef: "OP-999",
    });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("stops reacting to the store after disconnect", async () => {
    const store = new WorkingOrderStore();
    const { el, host } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    host.remove(); // disconnectedCallback → both subscriptions disposed
    store.addProduct(coffee, "1");
    store.emit("product-selected", ham);
    await el.updateComplete;
    expect(query(el, ".pay")!.hasAttribute("disabled")).toBe(true); // never heard the add
    expect(query(el, "wt-price-input")).toBeNull(); // never heard the pick
  });

  describe("integrated card terminal", () => {
    it("shows local simulator outcomes and sends the selected decline scenario", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "simulator",
      });
      const collect = vi.fn();
      el.addEventListener("collect-card", (event) => collect((event as CustomEvent).detail));

      click(el, ".pay-card");
      await el.updateComplete;
      expect(collect).not.toHaveBeenCalled();
      const screen = page.elementLocator(el);
      await screen.getByRole("button", { name: t("bill_pay.cancel_reader") }).click();
      expect(collect).not.toHaveBeenCalled();
      click(el, ".pay-card");
      await el.updateComplete;
      await screen.getByRole("button", { name: t("card.simulation_declined") }).click();
      expect(collect).toHaveBeenCalledWith({ simulationOutcome: "declined" });
    });

    it("sends a no-answer practice result when staff choose it at the reader", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "simulator",
      });
      const collect = vi.fn();
      el.addEventListener("collect-card", (event) => collect((event as CustomEvent).detail));
      click(el, ".pay-card");
      await page
        .elementLocator(el)
        .getByRole("button", { name: t("card.simulation_attempting") })
        .click();
      expect(collect).toHaveBeenCalledWith({ simulationOutcome: "attempting" });
      await el.updateComplete;
      expect(query(el, ".collecting .prompt")!.textContent).toBe(t("bill_pay.sending_title"));
    });

    it("does not label a real reader as the instant simulator when no default is set", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: [
          {
            printsOwnSlipAutomatically: false,
            id: "reader-1",
            name: "Front counter",
            provider: "stripe_terminal",
          },
        ],
      });

      expect(el.shadowRoot!.textContent).not.toContain(t("card.instant_simulator"));
    });

    it("with cardProvider 'none' (default), Card stays the #62 manual path — no collecting state", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1"); // total 1.50
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
      const collectSpy = vi.fn();
      const confirmSpy = vi.fn();
      el.addEventListener("collect-card", collectSpy);
      el.addEventListener("confirm-payment", (e) => confirmSpy((e as CustomEvent).detail));
      click(el, ".pay-card");
      await el.updateComplete;
      expect(query(el, ".collecting")).toBeNull();
      expect(query(el, ".ref-input")).not.toBeNull();
      click(el, ".confirm");
      expect(confirmSpy).toHaveBeenCalledWith({
        method: "card",
        amount: "1.50",
        externalProvider: "other",
      });
      expect(collectSpy).not.toHaveBeenCalled();
    });

    it("integrated Card (stripe_terminal) enters the collecting state and emits collect-card", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".pay-card");
      await el.updateComplete;
      expect(query(el, ".collecting")).not.toBeNull();
      expect(query(el, ".cancel")).not.toBeNull();
      expect(spy).toHaveBeenCalledWith({});
    });

    it("Cancel on collecting returns to idle (client-side abort, no event)", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".pay-card");
      await el.updateComplete;
      spy.mockClear(); // only re-firing on Cancel would count from here
      click(el, ".cancel");
      await el.updateComplete;
      expect(query(el, ".pay-card")).not.toBeNull(); // back to the idle view
      expect(query(el, ".collecting")).toBeNull();
      expect(spy).not.toHaveBeenCalled(); // a client-side abort emits nothing
    });

    it("a declined cardOutcome (driven purely by the prop) shows Retry and Cancel", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardOutcome: { outcome: "declined" },
      });
      expect(query(el, ".retry")).not.toBeNull();
      expect(query(el, ".switch-tender")).not.toBeNull();
      expect(query(el, ".wait")).toBeNull();
      expect(el.shadowRoot!.textContent).toContain(t("card.declined"));
    });

    it("Retry re-emits collect-card with the SAME detail and returns to collecting", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        tipsEnabled: true,
      });
      await typeTip(el, "0.50");
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined" };
      await el.updateComplete;
      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".retry");
      await el.updateComplete;
      expect(spy).toHaveBeenCalledWith({ tip: "0.50" }); // replayed, not re-read (idle field is gone)
      expect(query(el, ".collecting")).not.toBeNull(); // back to the spinner, not idle
    });

    it("Retry after a decline asks before collecting again, and collects nothing when told no", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined", failureReason: "insufficient_funds" };
      await el.updateComplete;
      const asked: Array<(proceed: boolean) => void> = [];
      el.addEventListener("check-before-tender", (event) => {
        event.preventDefault();
        asked.push((event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve);
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".retry");
      expect(asked).toHaveLength(1);
      asked[0]!(false);
      await el.updateComplete;
      expect(spy).not.toHaveBeenCalled();
      expect(query(el, ".retry")).not.toBeNull();
      click(el, ".retry");
      asked[1]!(true);
      await el.updateComplete;
      expect(spy).toHaveBeenCalledOnce();
      expect(query(el, ".collecting")).not.toBeNull();
    });

    it.each([
      [{ outcome: "timeout" }, false],
      [{ outcome: "network_unavailable" }, true],
      [{ outcome: "declined", failureReason: "reader_unavailable" }, true],
    ] as const)("Retry after %j asks before collecting again: %s", async (outcome, asks) => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { ...outcome } as CardOutcome;
      await el.updateComplete;
      const question = vi.fn((event: Event) => event.preventDefault());
      el.addEventListener("check-before-tender", question);
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".retry");
      expect(question).toHaveBeenCalledTimes(asks ? 1 : 0);
      expect(spy).toHaveBeenCalledTimes(asks ? 0 : 1);
    });

    it("Retry collects nothing when the answer comes after the pay card moved to another declined order", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined", failureReason: "insufficient_funds" };
      await el.updateComplete;
      let answer: ((proceed: boolean) => void) | undefined;
      el.addEventListener("check-before-tender", (event) => {
        event.preventDefault();
        answer = (event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve;
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".retry");
      const other = new WorkingOrderStore();
      other.addProduct(coffee, "1");
      el.store = other;
      el.cardOutcome = { outcome: "declined", failureReason: "insufficient_funds" };
      await el.updateComplete;
      expect(query(el, ".retry")).not.toBeNull();
      answer!(true);
      await el.updateComplete;
      expect(spy).not.toHaveBeenCalled();
    });

    it("Retry cancelled while its question is out collects nothing when the answer is yes", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined", failureReason: "insufficient_funds" };
      await el.updateComplete;
      let answer: ((proceed: boolean) => void) | undefined;
      el.addEventListener("check-before-tender", (event) => {
        event.preventDefault();
        answer = (event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve;
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".retry");
      click(el, ".switch-tender");
      await el.updateComplete;
      expect(query(el, ".pay-card")).not.toBeNull();
      answer!(true);
      await el.updateComplete;
      expect(spy).not.toHaveBeenCalled();
      expect(query(el, ".collecting")).toBeNull();
    });

    it("Switch tender returns to idle, leaving cash/manual card one tap away (CLAUDE.md §5)", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardOutcome: { outcome: "declined" },
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".switch-tender");
      await el.updateComplete;
      expect(query(el, ".pay")).not.toBeNull();
      expect(query(el, ".pay-card")).not.toBeNull();
      expect(query(el, ".retry")).toBeNull(); // the SAME still-"declined" prop does not bounce back
      expect(spy).not.toHaveBeenCalled();
    });

    it("a completed decline stays on its outcome panel through an unrelated update", async () => {
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store: new WorkingOrderStore(),
        cardOutcome: { outcome: "declined" },
      });
      el.requestUpdate();
      await el.updateComplete;
      expect(query(el, ".wait")).toBeNull();
      expect(query(el, ".collecting")).toBeNull();
      expect(query(el, ".retry")).not.toBeNull();
      expect(query(el, ".switch-tender")).not.toBeNull();
    });

    it("a finished attempt with no card outcome takes the spinner back to the choices", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      expect(query(el, ".collecting")).not.toBeNull();
      el.cardAttemptsOver = 1;
      await el.updateComplete;
      expect(query(el, ".collecting")).toBeNull();
      expect(query(el, ".pay")).not.toBeNull();
      expect(query(el, ".pay-card")).not.toBeNull();
    });

    it("a finished attempt leaves cash entry alone when the operator has moved on to it", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      click(el, ".cancel");
      await el.updateComplete;
      click(el, ".pay");
      await el.updateComplete;
      expect(query(el, "till-numeric-pad")).not.toBeNull();
      el.cardAttemptsOver = 1;
      await el.updateComplete;
      expect(query(el, "till-numeric-pad")).not.toBeNull();
      expect(query(el, ".pay")).toBeNull();
    });

    it("a finished attempt leaves the card outcome on screen", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined" };
      await el.updateComplete;
      el.cardAttemptsOver = 1;
      await el.updateComplete;
      expect(query(el, ".retry")).not.toBeNull();
      expect(query(el, ".pay")).toBeNull();
    });

    it("a card outcome arriving with the finished attempt shows the outcome, not the choices", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
      });
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "timeout" };
      el.cardAttemptsOver = 1;
      await el.updateComplete;
      expect(query(el, ".retry")).not.toBeNull();
      expect(query(el, ".pay")).toBeNull();
    });

    it("shows an idle tip entry only for connected readers with tips enabled", async () => {
      const store = new WorkingOrderStore();
      const { el: withTip } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        tipsEnabled: true,
      });
      expect(query(withTip, ".tip-input")).not.toBeNull();

      const { el: noTip } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        tipsEnabled: false,
      });
      expect(query(noTip, ".tip-input")).toBeNull();

      const { el: manual } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        tipsEnabled: true,
      });
      expect(query(manual, ".tip-input")).toBeNull();
    });

    it("reads the entered tip onto the emitted collect-card detail", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_on_device",
        tipsEnabled: true,
      });
      await typeTip(el, "0.30");
      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".pay-card");
      expect(spy).toHaveBeenCalledWith({ tip: "0.30" });
    });

    it("omits tip from the emitted detail when none is entered", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_on_device",
        tipsEnabled: true,
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".pay-card"); // no tip typed
      expect(spy).toHaveBeenCalledWith({});
    });

    it("Modes I/T at the collect stage also route the integrated Card tap through collect-card", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        mode: "ticket_then_pay",
        stage: "collect",
        cardProvider: "stripe_terminal",
      });
      const spy = vi.fn();
      el.addEventListener("collect-card", spy);
      click(el, ".pay-card");
      await el.updateComplete;
      expect(query(el, ".collecting")).not.toBeNull();
      expect(spy).toHaveBeenCalledOnce();
    });
  });

  describe("payment-time reader picker", () => {
    const readers = [
      {
        printsOwnSlipAutomatically: false,
        id: "r1",
        name: "Front counter",
        provider: "stripe_terminal" as const,
      },
      {
        printsOwnSlipAutomatically: false,
        id: "r2",
        name: "Bar",
        provider: "stripe_terminal" as const,
      },
    ];

    it("shows the default reader's name on the idle screen", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "r2",
      });
      expect(el.shadowRoot!.textContent).toContain("Bar");
      expect(query(el, ".change-reader")).not.toBeNull();
    });

    it("names nothing when neither a default nor a chosen reader is set", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers, // no defaultReaderId supplied
      });
      expect(query(el, ".reader-name")).toBeNull();
      expect(query(el, ".change-reader")).not.toBeNull();
    });

    it("names nothing when the default reader id does not resolve in the active list", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "stale-id",
      });
      expect(query(el, ".reader-name")).toBeNull();
      // The control still shows, so a stale id can be fixed by picking a real reader.
      expect(query(el, ".change-reader")).not.toBeNull();
    });

    it("hides the control under the manual path, even with active readers configured", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        activeReaders: readers, // cardProvider left at its "none" default
      });
      expect(query(el, ".change-reader")).toBeNull();
    });

    it("hides the control under practice mode's local simulator", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "simulator",
        activeReaders: readers,
      });
      expect(query(el, ".change-reader")).toBeNull();
    });

    it("hides the control when there are no active readers to pick from", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: [],
      });
      expect(query(el, ".change-reader")).toBeNull();
    });

    it("opens the picker showing the active readers, pre-selecting the current default", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "r1",
      });
      click(el, ".change-reader");
      await el.updateComplete;
      const picker = el.shadowRoot!.querySelector("till-reader-picker") as HTMLElement & {
        readers: unknown;
        selectedReaderId: unknown;
      };
      expect(picker).not.toBeNull();
      expect(picker.readers).toEqual(readers);
      expect(picker.selectedReaderId).toBe("r1");
    });

    it("choosing a reader updates the displayed name, closes the picker, and rides the next collect-card", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "r1",
      });
      click(el, ".change-reader");
      await el.updateComplete;
      const picker = el.shadowRoot!.querySelector("till-reader-picker")!;
      picker.dispatchEvent(
        new CustomEvent("reader-chosen", {
          detail: { readerId: "r2" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-reader-picker")).toBeNull(); // dialog closed
      expect(el.shadowRoot!.textContent).toContain("Bar"); // now shows the CHOSEN reader's name

      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".pay-card");
      expect(spy).toHaveBeenCalledWith({ readerId: "r2" });
    });

    it("cancelling the picker leaves the prior selection untouched", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "r1",
      });
      click(el, ".change-reader");
      await el.updateComplete;
      const picker = el.shadowRoot!.querySelector("till-reader-picker")!;
      picker.dispatchEvent(
        new CustomEvent("reader-picker-cancel", { bubbles: true, composed: true }),
      );
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-reader-picker")).toBeNull();
      expect(el.shadowRoot!.textContent).toContain("Front counter"); // still the default

      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".pay-card");
      expect(spy).toHaveBeenCalledWith({}); // no explicit pick was ever made — no readerId sent
    });

    it("Retry replays the SAME chosen readerId, not a re-read of the (long gone) idle control", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: "r1",
      });
      click(el, ".change-reader");
      await el.updateComplete;
      el.shadowRoot!.querySelector("till-reader-picker")!.dispatchEvent(
        new CustomEvent("reader-chosen", {
          detail: { readerId: "r2" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      click(el, ".pay-card");
      await el.updateComplete;
      el.cardOutcome = { outcome: "declined" };
      await el.updateComplete;
      const spy = vi.fn();
      el.addEventListener("collect-card", (e) => spy((e as CustomEvent).detail));
      click(el, ".retry");
      expect(spy).toHaveBeenCalledWith({ readerId: "r2" });
    });
  });
});

describe("a dish not sold by the unit offers its options but no extras", () => {
  // The server refuses `extras.unsupported_product` on a dish whose unit has a scale or any decimal
  // places, because an extra is billed at the dish's quantity times its picks.
  const cheese = {
    presentation: {
      name: "Queso",
      customerName: { es: "Queso carta" },
      kitchenName: "Queso KDS",
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
      hardwareUnit: null,
      id: "00000000-0000-0000-0000-000000000001",
      abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
      precision: 0,
    },
    productId: "p-cheese",
    name: "Queso",
    customerName: { es: "Queso carta" },
    kitchenName: "Queso KDS",
    price: "1.00",
    maxQuantity: 3,
    preselected: true,
    addAllergens: null,
    suitableFor: [],
  };
  const extrasList = {
    kind: "extras" as const,
    id: "list-extras",
    name: "Extras",
    customerName: { es: "Extras carta" },
    kitchenName: "Extras KDS",
    minPicks: 1,
    maxPicks: null,
    items: [cheese],
  };
  const cookedList = {
    kind: "options" as const,
    id: "list-cooked",
    name: "Punto",
    customerName: { es: "Punto carta" },
    kitchenName: "Punto KDS",
    defaultLabelId: "label-rare",
    labels: [
      {
        id: "label-rare",
        name: "Poco hecha",
        customerName: { es: "Poco hecha carta" },
        kitchenName: "Poco hecha KDS",
        available: true,
      },
    ],
  };

  it.each([
    ["weighed on a scale", ham],
    ["in a unit with decimal places and no scale", portion],
  ])("adds a dish %s with only extras lists straight to the basket", async (_, dish) => {
    const store = new WorkingOrderStore();
    const product: TillProduct = { ...dish, offeredModifiers: [extrasList] };
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", product);
    await el.updateComplete;
    await type(el, "0.12");
    click(el, ".add");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]?.quantity).toBe("0.12");
    expect(store.lines[0]?.extras).toBeUndefined();
  });

  it.each([
    ["weighed on a scale", ham],
    ["in a unit with decimal places and no scale", portion],
  ])("asks a dish %s its options list and offers no extras list", async (_, dish) => {
    const store = new WorkingOrderStore();
    const product: TillProduct = { ...dish, offeredModifiers: [extrasList, cookedList] };
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", product);
    await el.updateComplete;
    await type(el, "0.12");
    click(el, ".add");
    await el.updateComplete;
    const picker =
      el.shadowRoot!.querySelector<import("./modifier-picker.js").TillModifierPicker>(
        "till-modifier-picker",
      )!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector('[id^="label-list-cooked-"]')).not.toBeNull();
    expect(picker.shadowRoot!.querySelector('[id^="pick-list-extras-"]')).toBeNull();
    expect(picker.shadowRoot!.querySelector("#pick-list-extras-p-cheese")).toBeNull();
    picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    expect(store.lines[0]?.quantity).toBe("0.12");
    expect(store.lines[0]?.extras).toBeUndefined();
    expect(store.lines[0]?.options).toEqual([{ listId: "list-cooked", labelId: "label-rare" }]);
  });
});

it("asks for the variant of a weighed dish whose only question is one", async () => {
  // The picker's `detail.product` is the variant-resolved one, and this path hands it straight to
  // `addProduct`, so ringing the dish up without asking would file it at the base product's price.
  const store = new WorkingOrderStore();
  const product: TillProduct = {
    ...ham,
    variants: [
      {
        ...sellingValuesOf(ham),
        id: "v-iberico",
        name: "Ibérico",
        unitPrice: "30.00",
        available: true,
      },
      {
        ...sellingValuesOf(ham),
        id: "v-serrano",
        name: "Serrano",
        unitPrice: "10.00",
        available: true,
      },
    ],
  };
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", product);
  await el.updateComplete;
  await type(el, "0.250");
  click(el, ".add");
  await el.updateComplete;
  const picker =
    el.shadowRoot!.querySelector<import("./modifier-picker.js").TillModifierPicker>(
      "till-modifier-picker",
    );
  expect(picker).not.toBeNull();
  expect(store.lines).toHaveLength(0); // nothing rung up until the variant is chosen
  await picker!.updateComplete;
  picker!.shadowRoot!.querySelector<HTMLElement>("#variant-v-iberico")!.click();
  await picker!.updateComplete;
  picker!.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  expect(store.lines[0]?.product.variantId).toBe("v-iberico");
  expect(store.lines[0]?.product.unitPrice).toBe("30.00");
  expect(store.lines[0]?.quantity).toBe("0.250");
});

it("rings a weighed dish up unasked when it offers neither a variant nor a list", async () => {
  // The control for the case above: nothing to ask, so the keypad's Add is still one tap.
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ham);
  await el.updateComplete;
  await type(el, "0.250");
  click(el, ".add");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
  expect(store.lines).toHaveLength(1);
});

for (const locale of ["en", "es"]) {
  it(`decimal input card tip accepts both marks and displays ${locale}`, async () => {
    setLocale(locale);
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider: "stripe_on_device",
      tipsEnabled: true,
    });
    const sent: unknown[] = [];
    el.addEventListener("collect-card", (event) => sent.push((event as CustomEvent).detail));
    for (const separator of [".", ","]) {
      await typeTip(el, `2${separator}80`);
      const native = query(el, ".tip-input")!.shadowRoot!.querySelector("input")!;
      await (query(el, ".tip-input") as HTMLElement & { updateComplete: Promise<unknown> })
        .updateComplete;
      expect(native.value).toBe(locale === "es" ? "2,80" : "2.80");
    }
    click(el, ".pay-card");
    expect(sent).toEqual([{ tip: "2.80" }]);
  });
}

it("decimal input refuses a grouped card tip beside its field until corrected", async () => {
  setLocale("es");
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    cardProvider: "stripe_on_device",
    tipsEnabled: true,
  });
  const sent: unknown[] = [];
  el.addEventListener("collect-card", (event) => sent.push((event as CustomEvent).detail));
  await typeTip(el, "1.234,56");
  click(el, ".pay-card");
  await el.updateComplete;
  expect(sent).toEqual([]);
  expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
    t("bill_pay.tip_invalid"),
  );
  expect((query(el, ".pay-card") as HTMLElement & { disabled: boolean }).disabled).toBe(true);
  await typeTip(el, "2,80");
  expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe("");
  click(el, ".pay-card");
  expect(sent).toEqual([{ tip: "2.80" }]);
});

describe("Cash and Card are drawn quiet while they wait for a basket", () => {
  const variants = (el: TillTenderPay) => [
    query(el, ".pay")!.getAttribute("variant"),
    query(el, ".pay-card")!.getAttribute("variant"),
  ];

  async function mountPay(
    lines: number,
    props: Partial<TillTenderPay> = {},
    theme?: "light" | "dark",
  ) {
    const store = new WorkingOrderStore();
    if (lines > 0) store.addProduct(coffee, String(lines));
    const mounted = await mountWidget<TillTenderPay>("till-tender-pay", { store, ...props }, theme);
    return { ...mounted, store };
  }

  it("draws both grey on an empty basket", async () => {
    const { el } = await mountPay(0);
    expect(variants(el)).toEqual(["secondary", "secondary"]);
  });

  it("draws both blue once a line is rung up", async () => {
    const { el } = await mountPay(1);
    expect(variants(el)).toEqual(["primary", "primary"]);
  });

  it.each([
    { method: "cash", free: false },
    { method: "card", free: false },
    { method: "cash", free: true },
    { method: "card", free: true },
  ] as const)(
    "keeps only the sent $method action primary and loading (zero total: $free)",
    async ({ method, free }) => {
      const { el, store } = await mountPay(free ? 0 : 1, { paymentWindow: free });
      if (free) {
        store.addProduct({ ...coffee, unitPrice: "0.00" }, "1");
        await el.updateComplete;
      }
      el.addEventListener("confirm-payment", () => {
        el.busy = true;
        el.sendingTender = method;
      });
      click(el, method === "cash" ? ".pay" : ".pay-card");
      await el.updateComplete;
      if (method === "cash" && !free) await payCash(el, "2");
      else click(el, ".confirm");
      await el.updateComplete;
      const active = query(
        el,
        method === "cash" ? ".pay" : ".pay-card",
      ) as HTMLElementTagNameMap["wt-button"];
      const other = query(
        el,
        method === "cash" ? ".pay-card" : ".pay",
      ) as HTMLElementTagNameMap["wt-button"];
      expect(active.loading).toBe(true);
      expect(active.variant).toBe("primary");
      expect(other.loading).toBe(false);
      expect(other.variant).toBe("secondary");
      expect(other.disabled).toBe(true);
      store.clear();
      await el.updateComplete;
      expect(active.loading).toBe(true);
      expect(active.variant).toBe("primary");
      el.busy = false;
      el.sendingTender = null;
      await el.updateComplete;
      expect(active.loading).toBe(false);
      expect(variants(el)).toEqual(["secondary", "secondary"]);
    },
  );

  it.each(["cash", "card", "pay"] as const)(
    "does not spin %s during later work when its press sent nothing",
    async (method) => {
      const { el } = await mountPay(1, { paymentWindow: method === "pay" });
      click(el, method === "pay" ? "[data-counter-pay]" : method === "cash" ? ".pay" : ".pay-card");
      await el.updateComplete;
      if (method === "cash") await payCash(el, "2");
      else if (method === "card") {
        click(el, ".confirm");
        await el.updateComplete;
      }
      await Promise.resolve();
      el.busy = true;
      await el.updateComplete;
      const buttons = el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
        ".pay, .pay-card, [data-counter-pay]",
      );
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        expect(button.loading).toBe(false);
        expect(button.variant).toBe("secondary");
      }
    },
  );

  it("keeps Counter Pay primary and loading while the order is saved", async () => {
    const { el } = await mountPay(1, { paymentWindow: true });
    el.addEventListener("counter-bill-pay", () => {
      el.busy = true;
      el.sendingTender = "pay";
    });
    click(el, "[data-counter-pay]");
    await el.updateComplete;
    const pay = query(el, "[data-counter-pay]") as HTMLElementTagNameMap["wt-button"];
    expect(pay.loading).toBe(true);
    expect(pay.variant).toBe("primary");
    el.busy = false;
    el.sendingTender = null;
    await el.updateComplete;
    expect(pay.loading).toBe(false);
  });

  it("draws both grey while the pay controls are held, when the screen holds its pay controls", async () => {
    const { el } = await mountPay(1, { busy: true, held: true });
    expect(variants(el)).toEqual(["secondary", "secondary"]);
  });

  it("keeps Card blue when only an invalid tip after a press disables it", async () => {
    const { el } = await mountPay(1, { cardProvider: "stripe_on_device", tipsEnabled: true });
    await typeTip(el, "1,234.56");
    click(el, ".pay-card");
    await el.updateComplete;
    const card = query(el, ".pay-card") as HTMLElement & { disabled: boolean };
    expect(card.disabled).toBe(true);
    expect(card.getAttribute("variant")).toBe("primary");
  });

  const buttonFill = (host: Element) =>
    getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;

  it.each(["light", "dark"] as const)(
    "paints grey Cash and Card like Hold until a line is rung up, then blue (%s theme)",
    async (theme) => {
      const { el, store } = await mountPay(0, {}, theme);
      const button = (selector: string) =>
        query(el, selector) as HTMLElementTagNameMap["wt-button"];
      const hold = button(".hold");
      const cash = button(".pay");
      const card = button(".pay-card");
      await cash.updateComplete;
      expect(buttonFill(cash)).toBe(buttonFill(hold));
      expect(buttonFill(card)).toBe(buttonFill(hold));
      store.addProduct(coffee, "1");
      await el.updateComplete;
      await cash.updateComplete;
      await card.updateComplete;
      await hold.updateComplete;
      expect(buttonFill(cash)).not.toBe(buttonFill(hold));
      expect(buttonFill(card)).not.toBe(buttonFill(hold));
    },
  );
});

describe("a tip checked again after the check before payment", () => {
  /** The screen answers `check-before-tender` later, as the app does while it reads the kitchen
   * routes; the returned function answers the latest press. */
  function holdTenderCheck(el: TillTenderPay): (proceed: boolean) => void {
    let answer: (proceed: boolean) => void = () => undefined;
    el.addEventListener("check-before-tender", (event) => {
      event.preventDefault();
      answer = (event as CustomEvent<{ resolve: (proceed: boolean) => void }>).detail.resolve;
    });
    return (proceed) => answer(proceed);
  }

  it("a tip made bad while Card waits on the check before payment starts no collection until it is fixed", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider: "stripe_terminal",
      tipsEnabled: true,
    });
    const answer = holdTenderCheck(el);
    const spy = vi.fn();
    el.addEventListener("collect-card", (event) => spy((event as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    await typeTip(el, "abc");
    answer(true);
    await el.updateComplete;
    expect(spy).not.toHaveBeenCalled();
    const tip = query(el, ".tip-input") as (HTMLElement & { error: string }) | null;
    expect(tip).not.toBeNull();
    expect(tip!.error).toBe(t("bill_pay.tip_invalid"));
    expect(el.shadowRoot!.activeElement).toBe(tip);
    await typeTip(el, "0.50");
    click(el, ".pay-card");
    await el.updateComplete;
    answer(true);
    await el.updateComplete;
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith({ tip: "0.50" });
  });
});

describe("A803 counter unchanged", () => {
  it("draws Hold and primary Cash and Card with the default properties", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
    });

    expect(el.parks).toBe(true);
    expect(el.payQuiet).toBe(false);
    expect(query(el, ".hold")).not.toBeNull();
    expect(query(el, ".pay")!.getAttribute("variant")).toBe("primary");
    expect(query(el, ".pay-card")!.getAttribute("variant")).toBe("primary");
  });
});

describe("A803 table pay", () => {
  async function mountTable(over: Partial<TillTenderPay> = {}) {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    return (
      await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "simulator",
        ...over,
      })
    ).el;
  }

  it("draws no Hold when it does not park", async () => {
    const el = await mountTable({ parks: false });
    expect(query(el, ".hold")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("action.hold"));
  });

  it.each([".pay", ".pay-card"])(
    "while quiet draws %s greyed out but enabled, and a tap on it says so and starts nothing",
    async (selector) => {
      const el = await mountTable({ payQuiet: true });
      const quiet = vi.fn();
      const started = vi.fn();
      el.addEventListener("pay-quiet-tap", quiet);
      for (const name of ["collect-card", "confirm-payment", "place-order", "park-order"])
        el.addEventListener(name, started);
      const button = query(el, selector)!;
      expect(button.getAttribute("variant")).toBe("primary");
      expect(button.hasAttribute("unavailable")).toBe(true);
      expect(button.hasAttribute("disabled")).toBe(false);

      await userEvent.click(button);
      await el.updateComplete;

      expect(quiet).toHaveBeenCalledOnce();
      const event = quiet.mock.calls[0]![0] as CustomEvent;
      expect(event.detail).toEqual({});
      expect(event.bubbles && event.composed).toBe(true);
      expect(started).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
          'wt-price-input[name="tendered"]',
        ),
      ).toBeNull();
      expect(query(el, ".pay")).not.toBeNull();
      expect(query(el, ".pay-card")).not.toBeNull();
    },
  );

  it("while quiet draws Other card machine greyed out but enabled beside the reader's Card, and a tap on it says so and opens nothing", async () => {
    const el = await mountTable({
      payQuiet: true,
      cardProvider: "sumup_cloud",
      sumUpConnected: true,
      takesManualCard: true,
    });
    const quiet = vi.fn();
    const started = vi.fn();
    el.addEventListener("pay-quiet-tap", quiet);
    for (const name of ["collect-card", "confirm-payment", "check-before-tender"])
      el.addEventListener(name, started);
    const other = query(el, ".pay-manual-card")!;
    expect(other.getAttribute("variant")).toBe("secondary");
    expect(other.hasAttribute("unavailable")).toBe(true);
    expect(other.hasAttribute("disabled")).toBe(false);
    expect(query(el, ".pay-card")!.hasAttribute("unavailable")).toBe(true);

    await userEvent.click(other);
    await el.updateComplete;

    expect(quiet).toHaveBeenCalledOnce();
    expect(started).not.toHaveBeenCalled();
    expect(query(el, 'wt-input[name="externalMachine"]')).toBeNull();
    expect(query(el, ".pay-manual-card")).not.toBeNull();

    el.payQuiet = false;
    await el.updateComplete;
    expect(query(el, ".pay-manual-card")!.hasAttribute("unavailable")).toBe(false);
  });

  describe("on a new bill whose only dishes are unsent", () => {
    const tenders = [".pay", ".pay-card", ".pay-manual-card"];
    const mountEmpty = (over: Partial<TillTenderPay> = {}) =>
      mountTable({
        store: new WorkingOrderStore(),
        cardProvider: "sumup_cloud",
        sumUpConnected: true,
        takesManualCard: true,
        ...over,
      });

    it.each(tenders)(
      "while quiet draws %s greyed out but enabled, and a tap on it says so and starts nothing",
      async (selector) => {
        const el = await mountEmpty({ payQuiet: true });
        const quiet = vi.fn();
        const started = vi.fn();
        el.addEventListener("pay-quiet-tap", quiet);
        for (const name of ["collect-card", "confirm-payment", "check-before-tender"])
          el.addEventListener(name, started);
        const button = query(el, selector)!;
        expect(button.getAttribute("variant")).toBe("secondary");
        expect(button.hasAttribute("unavailable")).toBe(true);
        expect(button.hasAttribute("disabled")).toBe(false);

        await userEvent.click(button);
        await el.updateComplete;

        expect(quiet).toHaveBeenCalledOnce();
        expect(started).not.toHaveBeenCalled();
        expect(query(el, selector)).not.toBeNull();
        expect(query(el, 'wt-price-input[name="tendered"]')).toBeNull();
        expect(query(el, 'wt-input[name="externalMachine"]')).toBeNull();
      },
    );

    it.each(tenders)("while quiet and busy keeps %s disabled", async (selector) => {
      const el = await mountEmpty({ payQuiet: true, busy: true });
      expect(query(el, selector)!.hasAttribute("disabled")).toBe(true);
    });

    it.each(tenders)("when not quiet keeps %s disabled", async (selector) => {
      const el = await mountEmpty();
      const button = query(el, selector)!;
      expect(button.hasAttribute("disabled")).toBe(true);
      expect(button.hasAttribute("unavailable")).toBe(false);
    });
  });

  it("turned quiet with the card reference open, Confirm payment is quiet, says so and sends nothing, keeping what was typed", async () => {
    const el = await mountTable({ cardProvider: "none" });
    const quiet = vi.fn();
    const confirmed = vi.fn();
    el.addEventListener("pay-quiet-tap", quiet);
    el.addEventListener("confirm-payment", confirmed);
    click(el, ".pay-card");
    await el.updateComplete;
    await typeRef(el, "OP-1");
    el.payQuiet = true;
    await el.updateComplete;

    const confirm = query(el, ".confirm")!;
    expect(confirm.getAttribute("variant")).toBe("primary");
    expect(confirm.hasAttribute("unavailable")).toBe(true);
    expect(confirm.hasAttribute("disabled")).toBe(false);
    await userEvent.click(confirm);
    await el.updateComplete;

    expect(quiet).toHaveBeenCalledOnce();
    expect(confirmed).not.toHaveBeenCalled();
    expect(query(el, ".confirm")).not.toBeNull();
    expect((query(el, ".ref-input") as HTMLElement & { value: string }).value).toBe("OP-1");

    el.payQuiet = false;
    await el.updateComplete;
    expect(query(el, ".confirm")!.getAttribute("variant")).toBe("primary");
    expect(query(el, ".confirm")!.hasAttribute("unavailable")).toBe(false);
    await userEvent.click(query(el, ".confirm")!);
    expect(confirmed).toHaveBeenCalledOnce();
    expect((confirmed.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({
      method: "card",
      externalRef: "OP-1",
    });
    expect(quiet).toHaveBeenCalledOnce();
  });

  it("turned quiet on the Cash screen, its take-cash button is greyed out, says so and takes nothing", async () => {
    const el = await mountTable();
    const quiet = vi.fn();
    const confirmed = vi.fn();
    el.addEventListener("pay-quiet-tap", quiet);
    el.addEventListener("confirm-payment", confirmed);
    click(el, ".pay");
    await el.updateComplete;
    await pressCashKeys(el, ["5"]);
    expect(cashFoot(el).getAttribute("variant")).toBe("primary");
    el.payQuiet = true;
    await el.updateComplete;

    const foot = cashFoot(el);
    expect(foot.getAttribute("variant")).toBe("primary");
    expect(foot.hasAttribute("unavailable")).toBe(true);
    expect(foot.hasAttribute("disabled")).toBe(false);
    await userEvent.click(foot);
    await el.updateComplete;

    expect(quiet).toHaveBeenCalledOnce();
    expect(confirmed).not.toHaveBeenCalled();
    expect(cashScreen(el)).not.toBeNull();

    el.payQuiet = false;
    await el.updateComplete;
    expect(cashFoot(el).hasAttribute("unavailable")).toBe(false);
    await userEvent.click(cashFoot(el));
    expect(confirmed).toHaveBeenCalledOnce();
    expect((confirmed.mock.calls[0]![0] as CustomEvent).detail).toEqual({
      method: "cash",
      amount: "5",
    });
  });

  it("turned quiet on a declined card, its Retry is greyed out, says so and starts no card payment", async () => {
    const el = await mountTable();
    const quiet = vi.fn();
    const started = vi.fn();
    el.addEventListener("pay-quiet-tap", quiet);
    click(el, ".pay-card");
    await el.updateComplete;
    el.cardOutcome = { outcome: "declined" };
    await el.updateComplete;
    for (const name of ["collect-card", "check-before-tender"]) el.addEventListener(name, started);
    expect(query(el, ".retry")!.getAttribute("variant")).toBe("primary");
    el.payQuiet = true;
    await el.updateComplete;

    const retry = query(el, ".retry")!;
    expect(retry.getAttribute("variant")).toBe("primary");
    expect(retry.hasAttribute("unavailable")).toBe(true);
    expect(retry.hasAttribute("disabled")).toBe(false);
    await userEvent.click(retry);
    await el.updateComplete;

    expect(quiet).toHaveBeenCalledOnce();
    expect(started).not.toHaveBeenCalled();
    expect(query(el, ".retry")).not.toBeNull();
    expect(query(el, ".collecting")).toBeNull();

    el.payQuiet = false;
    await el.updateComplete;
    expect(query(el, ".retry")!.hasAttribute("unavailable")).toBe(false);
    const collected = vi.fn();
    el.addEventListener("collect-card", collected);
    await userEvent.click(query(el, ".retry")!);
    await el.updateComplete;
    expect(collected).not.toHaveBeenCalled();
    await page
      .elementLocator(el)
      .getByRole("button", { name: t("card.simulation_captured") })
      .click();
    expect(collected).toHaveBeenCalledOnce();
    expect(query(el, ".collecting")).not.toBeNull();
    expect(quiet).toHaveBeenCalledOnce();
  });
});

it("waits for the Counter routing check before opening its payment window", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    paymentWindow: true,
  });
  let proceed!: (allowed: boolean) => void;
  el.addEventListener("check-before-tender", (event) => {
    event.preventDefault();
    proceed = (event as CustomEvent<{ resolve: (allowed: boolean) => void }>).detail.resolve;
  });
  const opened = vi.fn();
  el.addEventListener("counter-bill-pay", opened);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!);
  expect(opened).not.toHaveBeenCalled();
  proceed(true);
  expect(opened).toHaveBeenCalledOnce();
});

it("records a separate-machine card with its details while an integrated reader is configured", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    cardProvider: "sumup_cloud",
    sumUpConnected: true,
    takesManualCard: true,
  });
  const sent: unknown[] = [];
  el.addEventListener("confirm-payment", (e) => sent.push((e as CustomEvent).detail));
  const other = query(el, ".pay-manual-card") as HTMLElement | null;
  expect(other).not.toBeNull();
  other!.click();
  await el.updateComplete;
  const sources = page
    .elementLocator(el)
    .getByRole("radiogroup", { name: t("tender.outside_source") });
  const connected = sources.getByRole("radio", { name: t("tender.outside_sumup") });
  const outside = sources.getByRole("radio", { name: t("tender.outside_other") });
  const group = sources.element().getBoundingClientRect();
  const field = query(el, 'wt-input[name="externalMachine"]')!.getBoundingClientRect();
  expect([group.left, group.right]).toEqual([field.left, field.right]);
  expect(connected.element().getBoundingClientRect().width).toBeCloseTo(
    outside.element().getBoundingClientRect().width,
    0,
  );
  await expect.element(connected).toBeChecked();
  expect(getComputedStyle(connected.element()).backgroundColor).toBe(
    getComputedStyle(outside.element()).color,
  );
  await outside.click();
  await el.updateComplete;
  await typeInput(el, 'wt-input[name="externalMachine"]', "Bank counter");
  await typeRef(el, " OP-73 ");
  click(el, ".confirm");
  expect(sent).toEqual([
    {
      method: "card",
      amount: "1.50",
      externalRef: "OP-73",
      externalProvider: "other",
      externalMachine: "Bank counter",
    },
  ]);
});

it.each(["2.00", "bad"])(
  "does not silently discard reader tip %s when choosing another machine",
  async (tip) => {
    const previous = currentLocale();
    setLocale("en");
    onTestFinished(() => setLocale(previous));
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider: "sumup_cloud",
      takesManualCard: true,
      tipsEnabled: true,
    });
    await typeTip(el, tip);
    click(el, ".pay-manual-card");
    await el.updateComplete;
    if (tip === "bad") {
      expect(query(el, ".ref-input")).toBeNull();
      expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).not.toBe("");
    } else {
      expect((query(el, ".tip-input") as HTMLElement & { value: string }).value).toBe("2.00");
      click(el, ".cancel");
      await el.updateComplete;
      expect((query(el, ".tip-input") as HTMLElement & { value: string }).value).toBe("2.00");
    }
  },
);

it.each(["sumup_cloud", "none"] as const)(
  "manual card retains tip with %s",
  async (cardProvider) => {
    const previous = currentLocale();
    setLocale("en");
    onTestFinished(() => setLocale(previous));
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider,
      takesManualCard: true,
      tipsEnabled: true,
    });
    const sent: unknown[] = [];
    el.addEventListener("confirm-payment", (e) => sent.push((e as CustomEvent).detail));
    if (cardProvider === "none") {
      click(el, ".pay-card");
      await el.updateComplete;
    }
    await typeTip(el, "0.30");
    if (cardProvider !== "none") click(el, ".pay-manual-card");
    await el.updateComplete;
    expect((query(el, ".tip-input") as HTMLElement & { value: string }).value).toBe("0.30");
    expect(query(el, ".total")?.textContent).toBe("€1.80");
    await typeTip(el, "bad");
    click(el, ".confirm");
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect((query(el, ".confirm") as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
      t("bill_pay.tip_invalid"),
    );
    await typeTip(el, "0.30");
    await typeRef(el, "OP-TIP");
    click(el, ".confirm");
    click(el, ".confirm");
    expect(sent).toEqual([
      {
        method: "card",
        amount: "1.50",
        addedTip: "0.30",
        externalProvider: "other",
        externalRef: "OP-TIP",
      },
    ]);
    await el.updateComplete;
    el.confirmation = {
      tender: sent[0] as import("./tender-pay.js").RetainedTender["tender"],
      outstanding: "1.50",
    };
    await el.updateComplete;
    expect(query(el, ".total")?.textContent).toBe("€1.80");
  },
);

it.each(["cash", "new order"])("does not carry a card tip after %s", async (change) => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    cardProvider: "sumup_cloud",
    takesManualCard: true,
    tipsEnabled: true,
  });
  await typeTip(el, "2.00");
  if (change === "cash") {
    click(el, ".pay");
    await el.updateComplete;
    await payCash(el, "2");
    await el.updateComplete;
  } else {
    store.clear();
    store.addProduct(coffee, "1");
    await el.updateComplete;
  }
  click(el, ".pay-manual-card");
  await el.updateComplete;
  expect((query(el, ".tip-input") as HTMLElementTagNameMap["wt-input"]).value).toBe("");
  expect(query(el, ".total")?.textContent).toMatch(/1[.,]50/);
  const sent = vi.fn();
  el.addEventListener("confirm-payment", (event) => sent((event as CustomEvent).detail));
  click(el, ".confirm");
  expect(sent).toHaveBeenCalledWith({ method: "card", amount: "1.50", externalProvider: "other" });
});

describe("typing cash and weights with a keyboard", () => {
  async function paying() {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const confirmed = vi.fn();
    el.addEventListener("confirm-payment", (e) => confirmed((e as CustomEvent).detail));
    click(el, ".pay");
    await el.updateComplete;
    await blurAll();
    return { el, confirmed };
  }

  async function weighing() {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    store.emit("product-selected", ham);
    await el.updateComplete;
    await blurAll();
    return { el, store };
  }

  it("Enter with a weight adds that much of the product", async () => {
    const { el, store } = await weighing();
    await userEvent.keyboard("0.25");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(store.lines).toEqual([{ product: ham, quantity: "0.25" }]);
  });

  it("Enter with a zero weight adds nothing", async () => {
    const { el, store } = await weighing();
    await userEvent.keyboard("0");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(store.lines).toEqual([]);
    expect(query(el, ".add")).not.toBeNull();
  });

  it("Escape on the weight returns to the payment buttons, adding nothing", async () => {
    const { el, store } = await weighing();
    await userEvent.keyboard("0.3{Escape}");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull();
    expect(store.lines).toEqual([]);
  });

  it("Escape from the focused weight field cancels amount entry", async () => {
    const { el, store } = await weighing();
    const field = el.shadowRoot!.querySelector("wt-price-input")!;
    await field.updateComplete;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "0.3");
    await userEvent.keyboard("{Escape}");
    expect(query(el, ".pay")).not.toBeNull();
    expect(store.lines).toEqual([]);
  });

  it("draws one editable amount above each cash and weight pad", async () => {
    const cash = await paying();
    expect(query(cash.el, "till-numeric-pad")).not.toBeNull();
    const cashInputs = textFieldsIn(cash.el.shadowRoot!);
    expect(cashInputs).toHaveLength(1);
    expect(cashInputs[0]).toMatchObject({ name: "tendered", readOnly: false });
    const weight = await weighing();
    expect(query(weight.el, "till-numeric-pad")).not.toBeNull();
    const inputs = textFieldsIn(weight.el.shadowRoot!);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ name: "quantity", readOnly: false });
  });
});

describe("Counter card tip on the till keypad", () => {
  async function mountTip(cardProvider: "stripe_on_device" | "none") {
    setLocale("en");
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      cardProvider,
      takesManualCard: true,
      tipsEnabled: true,
    });
    return el;
  }

  it("types the tip on the keypad under the field, with the device keyboard shut", async () => {
    const el = await mountTip("stripe_on_device");
    const sent: unknown[] = [];
    el.addEventListener("collect-card", (event) => sent.push((event as CustomEvent).detail));
    const tip = query(el, ".tip-input") as HTMLElement & {
      value: string;
      updateComplete: Promise<unknown>;
    };
    await tip.updateComplete;
    expect(tip.shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    const pad = query(el, "till-numeric-pad")!;
    expect(tip.compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await type(el, "2.5");
    expect(tip.value).toBe("2.5");
    click(el, ".pay-card");
    expect(sent).toEqual([{ tip: "2.5" }]);
  });

  it("marks a tip it cannot use on press, with Card disabled and nothing collected", async () => {
    const el = await mountTip("stripe_on_device");
    const sent: unknown[] = [];
    el.addEventListener("collect-card", (event) => sent.push((event as CustomEvent).detail));
    await type(el, "1.234");
    expect(query(el, ".pay-card")).toHaveProperty("disabled", false);
    expect(query(el, ".tip-input")).toHaveProperty("error", "");
    click(el, ".pay-card");
    await el.updateComplete;
    expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
      t("bill_pay.tip_invalid"),
    );
    expect((query(el, ".pay-card") as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(sent).toEqual([]);
  });

  it("says a tip it cannot use under the tip alone, with no line at the bottom", async () => {
    const el = await mountTip("stripe_on_device");
    const bottom = () => query(el, ".form-message")?.textContent?.trim() ?? "";
    expect(bottom()).toBe("");
    await type(el, "1.234");
    click(el, ".pay-card");
    await el.updateComplete;
    expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
      t("bill_pay.tip_invalid"),
    );
    expect(bottom()).toBe("");
    for (let at = 0; at < 5; at++) await press(el, "backspace");
    expect((query(el, ".tip-input") as HTMLElement & { value: string }).value).toBe("");
    expect(bottom()).toBe("");
  });

  it("starts a refused tip's error at the label's inset, not at the field's edge", async () => {
    const el = await mountTip("stripe_on_device");
    await type(el, "1.234");
    click(el, ".pay-card");
    await el.updateComplete;
    const tip = query(el, ".tip-input") as HTMLElement & { updateComplete: Promise<unknown> };
    await tip.updateComplete;
    const label = tip.shadowRoot!.querySelector(".field-label")!.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(tip.shadowRoot!.querySelector("[data-error]")!);
    const error = words.getBoundingClientRect();
    expect(error.left - tip.getBoundingClientRect().left).toBeGreaterThan(0);
    expect(Math.abs(error.left - label.left)).toBeLessThan(1);
  });

  it("shuts the tip's field and keypad while a payment is being sent", async () => {
    const el = await mountTip("stripe_on_device");
    el.busy = true;
    await el.updateComplete;
    const tip = query(el, ".tip-input") as HTMLElement & { disabled: boolean };
    const pad = query(el, "till-numeric-pad") as HTMLElement & { disabled: boolean };
    expect(tip.disabled).toBe(true);
    expect(pad.disabled).toBe(true);
    expect(pad.inert).toBe(true);
  });

  it("does not start the card collection on the keypad's Enter", async () => {
    const el = await mountTip("stripe_on_device");
    const sent: unknown[] = [];
    el.addEventListener("collect-card", (event) => sent.push((event as CustomEvent).detail));
    await type(el, "1");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(sent).toEqual([]);
  });

  it("records no card payment on a page Enter before the tip is typed on", async () => {
    const el = await mountTip("none");
    const sent: unknown[] = [];
    el.addEventListener("confirm-payment", (event) => sent.push((event as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    expect(query(el, ".confirm")).not.toBeNull();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(sent).toEqual([]);
  });

  it("drops an unusable tip on Cancel, so the Counter is not left asking to fix a field it hides", async () => {
    const el = await mountTip("none");
    click(el, ".pay-card");
    await el.updateComplete;
    await type(el, "1.234");
    expect(query(el, ".confirm")).toHaveProperty("disabled", false);
    expect(query(el, ".tip-input")).toHaveProperty("error", "");
    click(el, ".confirm");
    await el.updateComplete;
    expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
      t("bill_pay.tip_invalid"),
    );
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, ".tip-input")).toBeNull();
    expect(query(el, ".form-message")).toBeNull();
    expect((query(el, ".pay-card") as HTMLElement & { disabled: boolean }).disabled).toBe(false);
  });

  it("does not ask to fix the tip once the payment window hides it", async () => {
    const el = await mountTip("stripe_on_device");
    await type(el, "1.234");
    click(el, ".pay-card");
    await el.updateComplete;
    expect((query(el, ".tip-input") as HTMLElement & { error: string }).error).toBe(
      t("bill_pay.tip_invalid"),
    );
    el.hasSetMenus = true;
    await el.updateComplete;
    expect(query(el, ".tip-input")).toBeNull();
    expect(query(el, "[data-counter-pay]")).not.toBeNull();
    expect(query(el, ".form-message")).toBeNull();
  });

  it("confirms the card terminal's payment on the keypad's Enter", async () => {
    const el = await mountTip("none");
    const sent: unknown[] = [];
    el.addEventListener("confirm-payment", (event) => sent.push((event as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    await typeRef(el, "OP-1");
    await type(el, "0.5");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ addedTip: "0.5" });
  });

  it("types the tip on the keypad on the card terminal's confirmation and sends it", async () => {
    const el = await mountTip("none");
    const sent: unknown[] = [];
    el.addEventListener("confirm-payment", (event) => sent.push((event as CustomEvent).detail));
    click(el, ".pay-card");
    await el.updateComplete;
    const pads = el.shadowRoot!.querySelectorAll("till-numeric-pad");
    expect(pads).toHaveLength(1);
    await type(el, "0.5");
    expect(query(el, ".total")?.textContent).toBe("€2.00");
    await typeRef(el, "OP-1");
    click(el, ".confirm");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ addedTip: "0.5" });
  });
});
