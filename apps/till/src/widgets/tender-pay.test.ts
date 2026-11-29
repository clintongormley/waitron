import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { blurAll, cleanupWidgets, mountWidget, textFieldsIn } from "./test-helpers.js";
import { TillTenderPay, type CardOutcome } from "./tender-pay.js";
import type { OrderFlow } from "../api/orders-api.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import { userEvent } from "vitest/browser";
import { dialogOpenUnder } from "./track-dialog.js";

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
  it.each([undefined, null, 4])(
    "keeps an unanswered payment's guests %s while the receipt default changes",
    async (guests) => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        asksGuests: true,
        receiptGuests: 9,
        confirmation: {
          tender: { method: "cash", amount: "150.00" },
          outstanding: "120.00",
          ...(guests === undefined ? {} : { guestCount: guests }),
        },
      });
      const confirm = vi.fn();
      el.addEventListener("confirm-payment", (event) => confirm((event as CustomEvent).detail));
      const field =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="guests"]');
      if (guests === undefined) expect(field).toBeNull();
      else {
        await field!.updateComplete;
        expect(field!.shadowRoot!.querySelector("input")!.value).toBe(guests === null ? "" : "4");
        expect(field!.shadowRoot!.querySelector("input")!.disabled).toBe(true);
      }
      el.receiptGuests = 12;
      await el.updateComplete;
      click(el, ".confirm");
      expect(confirm).toHaveBeenCalledWith({
        method: "cash",
        amount: "150.00",
        ...(guests === undefined ? {} : { guestCount: guests }),
      });
    },
  );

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
      guestCount: null,
    };
    old.click();
    expect(confirm).not.toHaveBeenCalled();
    await el.updateComplete;
    click(el, ".confirm");
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      method: "cash",
      amount: "25.00",
      guestCount: null,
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

  it("offers no Full invoice while full invoices are off", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });

    expect(query(el, ".hold")).not.toBeNull();
    expect(query(el, "[data-full-invoice]")).toBeNull();
  });

  it("offers Full invoice before payment and requests the choice without starting a tender", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      fullInvoices: true,
    });
    const chosen = vi.fn();
    const payment = vi.fn();
    el.addEventListener("choose-invoice", chosen);
    el.addEventListener("confirm-payment", payment);

    const link = query(el, "[data-full-invoice]")!.shadowRoot!.querySelector<HTMLElement>(
      "[data-full-invoice-instead]",
    )!;
    expect(link.textContent?.trim()).toBe("Full invoice instead");
    link.click();

    expect(chosen).toHaveBeenCalledOnce();
    expect(payment).not.toHaveBeenCalled();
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
        fullInvoices: true,
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "es-ES",
      });

      expect(languageButton(el)!.textContent?.trim()).toBe("Receipt: Spanish");
      expect(query(el, "[data-full-invoice]")).toBeNull();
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

    it("disables the language button and hides Full invoice while the basket is empty", async () => {
      const store = new WorkingOrderStore();
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        fullInvoices: true,
        receiptLanguages: ["es-ES", "ca-ES"],
        receiptLanguage: "es-ES",
      });

      expect(languageButton(el)!.hasAttribute("disabled")).toBe(true);
      expect(query(el, "[data-full-invoice]")!.hasAttribute("hidden")).toBe(true);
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
        fullInvoices: true,
      });
      const paid = vi.fn();
      el.addEventListener("counter-bill-pay", paid);

      const pay = query(el, "[data-counter-pay]") as HTMLElementTagNameMap["wt-button"];
      expect(pay.disabled).toBe(false);
      expect(pay.variant).toBe("primary");
      expect(query(el, ".pay, .pay-card")).toBeNull();
      expect(query(el, "[data-full-invoice]")!.hasAttribute("hidden")).toBe(false);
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
        fullInvoices: true,
      });

      expect(query(el, "[data-counter-pay]")!.hasAttribute("disabled")).toBe(true);
      expect(query(el, "[data-counter-pay]")!.getAttribute("variant")).toBe("secondary");
    },
  );

  it("opens the cash screen showing the total when Cash is tapped", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain(t("label.total"));
    expect(el.shadowRoot!.textContent).toContain(formatMoney("3.00", currentLocale()));
    expect(el.shadowRoot!.textContent).toContain(t("tender.cash"));
    expect(query(el, "till-numeric-pad")).not.toBeNull();
  });

  it("shows the change once the tendered amount reaches the total", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5"); // tendered 5 → change 2.00
    expect(el.shadowRoot!.textContent).toContain(t("label.change"));
    expect(query(el, ".change")!.textContent).toContain(formatMoney("2.00", currentLocale()));
  });

  it("hides the change while the tender is short", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "2"); // 2 < 3.00
    expect(query(el, ".change")).toBeNull();
  });

  it("disables Confirm while the tender is short and enables it at/above the total", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "2");
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(true);
    await press(el, "backspace"); // entry back to ""
    await type(el, "3"); // exactly the total
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(false);
  });

  it("gates the cash tender against the extras-aware total, not the dish-only price", async () => {
    // A café ×2 (3.00) with a +0.50/dish oat-milk pick → extras-aware total (1.50 + 0.50) × 2 = 4.00.
    // The Confirm gate reads `store.total`, so it must demand 4.00, not the dish-only 3.00 —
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
    click(el, ".pay");
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain(formatMoney("4.00", currentLocale())); // the cash screen shows the full total
    await type(el, "3"); // 3.00 covers the dish-only price but is SHORT of the 4.00 total
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(true);
    await press(el, "backspace");
    await type(el, "4"); // exactly the extras-aware total
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(false);
  });

  it("emits confirm-payment with the full operator-entered tendered amount", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5"); // tendered 5, not the 3.00 total
    click(el, ".confirm");
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5" });
  });

  it("confirms a total of 0.00 in cash with nothing typed, and by card", async () => {
    const store = new WorkingOrderStore();
    store.addProduct({ ...coffee, id: "agua", name: "Agua", unitPrice: "0.00" }, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", (e) => spy((e as CustomEvent).detail));

    click(el, ".pay");
    await el.updateComplete;
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(false);
    click(el, ".confirm");
    await el.updateComplete;
    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");

    expect(spy.mock.calls).toEqual([
      [{ method: "cash", amount: "0" }],
      [{ method: "card", amount: "0.00", externalProvider: "other" }],
    ]);
  });

  it("does not emit confirm-payment for a short tender even if Confirm is force-clicked", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", () => spy());
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "2"); // short
    click(el, ".confirm"); // disabled visually; host.click() bypasses that, the guard must not emit
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns to idle after a confirmed payment", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5");
    click(el, ".confirm");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull();
    expect(query(el, "till-numeric-pad")).toBeNull();
  });

  it("disables Cash while busy (a sale is in flight), even with a rung-up basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // Cash would otherwise be enabled
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, busy: true });
    expect(query(el, ".pay")!.hasAttribute("disabled")).toBe(true);
  });

  it("disables Confirm while busy even when the tender covers the total", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2"); // total 3.00
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5"); // tender ≥ total → Confirm normally enabled
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(false);
    el.busy = true;
    await el.updateComplete;
    expect(query(el, ".confirm")!.hasAttribute("disabled")).toBe(true);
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

  it("returns to idle from the cash screen when Cancel is tapped, emitting nothing", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
    const spy = vi.fn();
    el.addEventListener("confirm-payment", () => spy());
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5"); // a tender is part-entered
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull(); // back to the idle Cash button
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(spy).not.toHaveBeenCalled(); // Cancel never settles the sale
    expect(store.lines).toHaveLength(1); // basket untouched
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
    "offers no cash at the %s stage on a device that does not take cash, and says to take it at a till",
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

  it("offers cash by default, with no line about taking it at a till", async () => {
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
        await type(el, "5");
        click(el, ".confirm");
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

  it("at the collect stage, the cash screen's Confirm emits collect-order (not confirm-payment)", async () => {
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
    await type(el, "5");
    click(el, ".confirm");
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

  it("returns to idle (Collect view) after a collect-order is confirmed", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      mode: "ticket_then_pay",
      stage: "collect",
    });
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5");
    click(el, ".confirm");
    await el.updateComplete;
    expect(query(el, ".pay")).not.toBeNull(); // back to the idle Collect view
    expect(query(el, "till-numeric-pad")).toBeNull();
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

      expect(el.shadowRoot!.textContent).toContain("No card will be charged");
      click(el, "[data-test=simulation-declined]");
      await el.updateComplete;
      click(el, ".pay-card");
      expect(collect).toHaveBeenCalledWith({ simulationOutcome: "declined" });
    });

    it("sends a no-answer practice result when Card is pressed", async () => {
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
        store,
        cardProvider: "simulator",
      });
      const collect = vi.fn();
      el.addEventListener("collect-card", (event) => collect((event as CustomEvent).detail));
      const choice = el.shadowRoot!.querySelector<HTMLElement>("[data-test=simulation-attempting]");
      expect(choice).not.toBeNull();
      choice!.click();
      await el.updateComplete;
      click(el, ".pay-card");
      expect(collect).toHaveBeenCalledWith({ simulationOutcome: "attempting" });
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
    expect(picker.shadowRoot!.querySelector('input[name="options-list-cooked"]')).not.toBeNull();
    expect(picker.shadowRoot!.querySelector('[name="extras-list-extras"]')).toBeNull();
    expect(
      picker.shadowRoot!.querySelector('[data-test="pick-list-extras-p-cheese-inc"]'),
    ).toBeNull();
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
  picker!.shadowRoot!.querySelector<HTMLInputElement>('input[value="v-iberico"]')!.click();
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
      if (method === "cash") await type(el, "2");
      click(el, ".confirm");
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
      if (method !== "pay") {
        if (method === "cash") await type(el, "2");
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

describe("the receipt's guests field", () => {
  type Stepper = HTMLElementTagNameMap["wt-number-stepper"];
  const guests = (el: TillTenderPay) => query(el, '[name="guests"]') as Stepper | null;
  const typeGuests = (el: TillTenderPay, text: string) => typeInput(el, '[name="guests"]', text);
  async function step(el: TillTenderPay, delta: "1" | "-1"): Promise<void> {
    const stepper = guests(el)!;
    await stepper.updateComplete;
    stepper.shadowRoot!.querySelector<HTMLElement>(`button[data-step="${delta}"]`)!.click();
    await el.updateComplete;
  }
  const disabled = (el: TillTenderPay, selector: string) =>
    (query(el, selector) as HTMLElement & { disabled: boolean }).disabled;

  async function mount(props: Record<string, unknown> = {}) {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // total 1.50
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      asksGuests: true,
      receiptGuests: 4,
      ...props,
    });
    return { el, store };
  }

  function listen(el: TillTenderPay, name: string) {
    const spy = vi.fn();
    el.addEventListener(name, (e) => spy((e as CustomEvent).detail));
    return spy;
  }

  async function payCash(el: TillTenderPay): Promise<void> {
    click(el, ".pay");
    await el.updateComplete;
    await type(el, "5");
    click(el, ".confirm");
    await el.updateComplete;
  }

  it("shows the party's count in a stepper above Cash and carries it on the cash payment", async () => {
    const { el } = await mount();
    const stepper = guests(el)!;
    expect(stepper.tagName).toBe("WT-NUMBER-STEPPER");
    expect(stepper.value).toBe("4");
    expect(stepper.label).toBe(t("seat.guest_count"));
    expect(
      stepper.compareDocumentPosition(query(el, ".pay")!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const spy = listen(el, "confirm-payment");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: 4 });
  });

  it("carries a stepped-up count, then starts again on the default for the next order", async () => {
    const { el, store } = await mount();
    await step(el, "1");
    expect(guests(el)!.value).toBe("5");
    const spy = listen(el, "confirm-payment");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: 5 });
    store.clear();
    store.addProduct(coffee, "1");
    await el.updateComplete;
    expect(guests(el)!.value).toBe("4");
  });

  it("keeps the waiter's count after a payment while the order stays the same", async () => {
    const { el } = await mount();
    await step(el, "1");
    await payCash(el);
    expect(guests(el)!.value).toBe("5");
    const spy = listen(el, "confirm-payment");
    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");
    await el.updateComplete;
    expect(spy).toHaveBeenCalledWith({
      method: "card",
      amount: "1.50",
      guestCount: 5,
      externalProvider: "other",
    });
    expect(guests(el)!.value).toBe("5");
  });

  it("ignores a change while a payment is being sent", async () => {
    const { el } = await mount();
    el.busy = true;
    await el.updateComplete;
    guests(el)!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "9" }, bubbles: true, composed: true }),
    );
    el.busy = false;
    await el.updateComplete;
    expect(guests(el)!.value).toBe("4");
    const spy = listen(el, "confirm-payment");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: 4 });
  });

  it.each([
    ["en-GB", "No line"],
    ["es-ES", "Sin línea"],
  ])("the empty field in %s has room for «%s»", async (locale, placeholder) => {
    const previous = currentLocale();
    setLocale(locale);
    onTestFinished(() => setLocale(previous));
    const { el } = await mount({ receiptGuests: null });
    const stepper = guests(el)!;
    await stepper.updateComplete;
    const input = stepper.shadowRoot!.querySelector("input")!;
    expect(input.placeholder).toBe(placeholder);
    const style = getComputedStyle(input);
    const probe = document.createElement("span");
    probe.textContent = placeholder;
    probe.style.font = style.font;
    probe.style.position = "absolute";
    probe.style.whiteSpace = "pre";
    document.body.append(probe);
    onTestFinished(() => probe.remove());
    const room =
      input.getBoundingClientRect().width -
      parseFloat(style.borderLeftWidth) -
      parseFloat(style.borderRightWidth) -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    expect(probe.getBoundingClientRect().width).toBeLessThanOrEqual(room);
  });

  it.each([
    ["en-GB", "No line"],
    ["es-ES", "Sin línea"],
  ])("emptied by − at 1 in %s, it reads «%s» and carries null", async (locale, placeholder) => {
    const previous = currentLocale();
    setLocale(locale);
    onTestFinished(() => setLocale(previous));
    const { el } = await mount({ receiptGuests: 1 });
    await step(el, "-1");
    const stepper = guests(el)!;
    expect(stepper.value).toBe("");
    await stepper.updateComplete;
    expect(stepper.shadowRoot!.querySelector("input")!.placeholder).toBe(placeholder);
    const spy = listen(el, "confirm-payment");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: null });
  });

  it("opens empty when there is no default and carries null", async () => {
    const { el } = await mount({ receiptGuests: null });
    expect(guests(el)!.value).toBe("");
    const spy = listen(el, "confirm-payment");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: null });
  });

  it("follows a new default until the waiter changes it", async () => {
    const { el } = await mount();
    el.receiptGuests = 6;
    await el.updateComplete;
    expect(guests(el)!.value).toBe("6");
    await step(el, "1");
    el.receiptGuests = 2;
    await el.updateComplete;
    expect(guests(el)!.value).toBe("7");
  });

  it("carries the count on a manual card payment", async () => {
    const { el } = await mount();
    const spy = listen(el, "confirm-payment");
    click(el, ".pay-card");
    await el.updateComplete;
    click(el, ".confirm");
    expect(spy).toHaveBeenCalledWith({
      method: "card",
      amount: "1.50",
      guestCount: 4,
      externalProvider: "other",
    });
  });

  it("carries the count on a reader's collect, and again on a retry after a decline", async () => {
    const { el } = await mount({ cardProvider: "stripe_terminal" });
    await step(el, "1");
    const spy = listen(el, "collect-card");
    click(el, ".pay-card");
    await el.updateComplete;
    expect(spy).toHaveBeenLastCalledWith({ guestCount: 5 });
    el.cardOutcome = { outcome: "declined" };
    await el.updateComplete;
    click(el, ".retry");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith({ guestCount: 5 });
  });

  it("carries the count on collect-order at the collect stage", async () => {
    const { el } = await mount({ mode: "ticket_then_pay", stage: "collect" });
    const spy = listen(el, "collect-order");
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: 4 });
  });

  it("says nothing about a bad count until Cash or Card is pressed", async () => {
    const { el } = await mount();
    await typeGuests(el, "0");
    expect(guests(el)!.error).toBe("");
    expect(el.shadowRoot!.textContent).not.toContain(t("form.fix_fields"));
    expect(disabled(el, ".pay")).toBe(false);
    expect(disabled(el, ".pay-card")).toBe(false);
  });

  it("a bad count stops Cash, marks the field and holds both tenders until it is fixed", async () => {
    const { el } = await mount();
    const spy = listen(el, "confirm-payment");
    await typeGuests(el, "0");
    click(el, ".pay");
    await el.updateComplete;
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(guests(el)!.error).toBe(t("seat.guest_count_invalid"));
    expect(el.shadowRoot!.textContent).toContain(t("form.fix_fields"));
    expect(el.shadowRoot!.activeElement).toBe(guests(el));
    expect(disabled(el, ".pay")).toBe(true);
    expect(disabled(el, ".pay-card")).toBe(true);
    await typeGuests(el, "3");
    expect(guests(el)!.error).toBe("");
    expect(el.shadowRoot!.textContent).not.toContain(t("form.fix_fields"));
    expect(disabled(el, ".pay")).toBe(false);
    expect(disabled(el, ".pay-card")).toBe(false);
    await payCash(el);
    expect(spy).toHaveBeenCalledWith({ method: "cash", amount: "5", guestCount: 3 });
  });

  it.each(["1000", "2.5", "abc"])("a Card press with %s opens nothing", async (value) => {
    const { el } = await mount({ cardProvider: "stripe_terminal" });
    const spy = listen(el, "collect-card");
    await typeGuests(el, value);
    click(el, ".pay-card");
    await el.updateComplete;
    expect(spy).not.toHaveBeenCalled();
    expect(guests(el)!.error).toBe(t("seat.guest_count_invalid"));
    expect(el.shadowRoot!.activeElement).toBe(guests(el));
  });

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

  it.each([
    ["Cash", ".pay", {}, "confirm-payment", { method: "cash", amount: "5", guestCount: 3 }],
    [
      "Card typed by hand",
      ".pay-card",
      {},
      "confirm-payment",
      { method: "card", amount: "1.50", guestCount: 3, externalProvider: "other" },
    ],
    [
      "Cash at the collect stage",
      ".pay",
      { mode: "ticket_then_pay", stage: "collect" },
      "collect-order",
      { method: "cash", amount: "5", guestCount: 3 },
    ],
    [
      "Card on a reader",
      ".pay-card",
      { cardProvider: "stripe_terminal" },
      "collect-card",
      { guestCount: 3 },
    ],
  ])(
    "a count made bad while %s waits on the check before payment starts nothing until it is fixed",
    async (_, button, props, eventName, sent) => {
      const { el } = await mount(props);
      const answer = holdTenderCheck(el);
      const spy = listen(el, eventName);
      click(el, button);
      await el.updateComplete;
      await typeGuests(el, "0");
      answer(true);
      await el.updateComplete;
      expect(guests(el)).not.toBeNull();
      expect(query(el, "till-numeric-pad")).toBeNull();
      expect(query(el, ".ref-input")).toBeNull();
      expect(guests(el)!.error).toBe(t("seat.guest_count_invalid"));
      expect(el.shadowRoot!.activeElement).toBe(guests(el));
      await typeGuests(el, "3");
      click(el, button);
      await el.updateComplete;
      answer(true);
      await el.updateComplete;
      if (eventName !== "collect-card") {
        if (button === ".pay") await type(el, "5");
        click(el, ".confirm");
      }
      expect(spy).toHaveBeenCalledOnce();
      expect(spy).toHaveBeenCalledWith(sent);
    },
  );

  it("a tip made bad while Card waits on the check before payment starts no collection until it is fixed", async () => {
    const { el } = await mount({ cardProvider: "stripe_terminal", tipsEnabled: true });
    const answer = holdTenderCheck(el);
    const spy = listen(el, "collect-card");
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
    expect(spy).toHaveBeenCalledWith({ tip: "0.50", guestCount: 4 });
  });

  it("a new order puts the field back on the default and clears the messages", async () => {
    const { el, store } = await mount();
    await typeGuests(el, "0");
    click(el, ".pay");
    await el.updateComplete;
    store.clear();
    store.addProduct(coffee, "1");
    await el.updateComplete;
    expect(guests(el)!.value).toBe("4");
    expect(guests(el)!.error).toBe("");
    expect(el.shadowRoot!.textContent).not.toContain(t("form.fix_fields"));
    expect(disabled(el, ".pay")).toBe(false);
  });

  it("draws no field and sends no guestCount key when the screen does not ask", async () => {
    const { el } = await mount({ asksGuests: false, cardProvider: "stripe_terminal" });
    expect(guests(el)).toBeNull();
    const cash = listen(el, "confirm-payment");
    await payCash(el);
    expect(cash.mock.calls[0]![0]).not.toHaveProperty("guestCount");
    const card = listen(el, "collect-card");
    click(el, ".pay-card");
    await el.updateComplete;
    expect(card.mock.calls[0]![0]).not.toHaveProperty("guestCount");
  });
});

describe("A803 counter unchanged", () => {
  it("draws Hold and Full invoice, and Cash and Card primary, with the new properties left at their defaults", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store,
      fullInvoices: true,
    });

    expect(el.parks).toBe(true);
    expect(el.invoices).toBe(true);
    expect(el.payQuiet).toBe(false);
    expect(query(el, ".hold")).not.toBeNull();
    expect(query(el, "[data-full-invoice]")).not.toBeNull();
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
        fullInvoices: true,
        cardProvider: "simulator",
        ...over,
      })
    ).el;
  }

  it("draws no Hold when it does not park", async () => {
    const el = await mountTable({ parks: false });
    expect(query(el, ".hold")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("action.hold"));
    expect(query(el, "[data-full-invoice]")).not.toBeNull();
  });

  it("draws no Full invoice of its own when it does not take invoices", async () => {
    const el = await mountTable({ invoices: false });
    expect(query(el, "[data-full-invoice]")).toBeNull();
    expect(query(el, ".hold")).not.toBeNull();
  });

  it.each([".pay", ".pay-card"])(
    "while quiet draws %s secondary and enabled, and a tap on it says so and starts nothing",
    async (selector) => {
      const el = await mountTable({ payQuiet: true });
      const quiet = vi.fn();
      const started = vi.fn();
      el.addEventListener("pay-quiet-tap", quiet);
      for (const name of ["collect-card", "confirm-payment", "place-order", "park-order"])
        el.addEventListener(name, started);
      const button = query(el, selector)!;
      expect(button.getAttribute("variant")).toBe("secondary");
      expect(button.hasAttribute("disabled")).toBe(false);

      await userEvent.click(button);
      await el.updateComplete;

      expect(quiet).toHaveBeenCalledOnce();
      const event = quiet.mock.calls[0]![0] as CustomEvent;
      expect(event.detail).toEqual({});
      expect(event.bubbles && event.composed).toBe(true);
      expect(started).not.toHaveBeenCalled();
      expect(query(el, ".tendered")).toBeNull();
      expect(query(el, ".pay")).not.toBeNull();
      expect(query(el, ".pay-card")).not.toBeNull();
    },
  );

  it.each([
    ["cash keypad", "none", ".pay"],
    ["card reference", "none", ".pay-card"],
  ] as const)(
    "turned quiet with the %s open, Confirm payment is quiet, says so and sends nothing, keeping what was typed",
    async (_step, cardProvider, opener) => {
      const el = await mountTable({ cardProvider });
      const quiet = vi.fn();
      const confirmed = vi.fn();
      el.addEventListener("pay-quiet-tap", quiet);
      el.addEventListener("confirm-payment", confirmed);
      click(el, opener);
      await el.updateComplete;
      if (opener === ".pay") await type(el, "5");
      else await typeRef(el, "OP-1");
      el.payQuiet = true;
      await el.updateComplete;

      const confirm = query(el, ".confirm")!;
      expect(confirm.getAttribute("variant")).toBe("secondary");
      expect(confirm.hasAttribute("disabled")).toBe(false);
      await userEvent.click(confirm);
      await el.updateComplete;

      expect(quiet).toHaveBeenCalledOnce();
      expect(confirmed).not.toHaveBeenCalled();
      expect(query(el, ".confirm")).not.toBeNull();
      if (opener === ".pay") expect(query(el, ".tendered")!.textContent).toContain("5");
      else expect((query(el, ".ref-input") as HTMLElement & { value: string }).value).toBe("OP-1");

      el.payQuiet = false;
      await el.updateComplete;
      expect(query(el, ".confirm")!.getAttribute("variant")).toBe("primary");
      await userEvent.click(query(el, ".confirm")!);
      expect(confirmed).toHaveBeenCalledOnce();
      expect((confirmed.mock.calls[0]![0] as CustomEvent).detail).toMatchObject(
        opener === ".pay" ? { method: "cash" } : { method: "card", externalRef: "OP-1" },
      );
      expect(quiet).toHaveBeenCalledOnce();
    },
  );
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
  const source = query(el, 'input[name="external-provider"][value="other"]') as HTMLInputElement;
  expect(source).not.toBeNull();
  source.click();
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
    await type(el, "2");
    click(el, ".confirm");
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

  it("in Spanish, 20,5 shows as 20,5 and Enter pays only once the total is covered", async () => {
    setLocale("es-ES");
    onTestFinished(() => setLocale("en"));
    const { el, confirmed } = await paying();
    await userEvent.keyboard("2");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirmed).not.toHaveBeenCalled();
    await userEvent.keyboard("0,5");
    await el.updateComplete;
    expect(query(el, ".tendered")!.textContent!.trim()).toBe("20,5");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirmed).toHaveBeenCalledExactlyOnceWith({ method: "cash", amount: "20.5" });
  });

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

  it("draws one editable amount for weight and keeps the cash pad field-free", async () => {
    const cash = await paying();
    expect(query(cash.el, "till-numeric-pad")).not.toBeNull();
    expect(textFieldsIn(cash.el.shadowRoot!)).toEqual([]);
    const weight = await weighing();
    expect(query(weight.el, "till-numeric-pad")).not.toBeNull();
    const inputs = textFieldsIn(weight.el.shadowRoot!);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ name: "quantity", readOnly: false });
  });
});

describe("O5b Pay's invoice choice on the Counter", () => {
  const office = {
    name: "Garcia López SL",
    delivery: { by: "print" as const, printer: "Office" },
    receiptAllowed: true,
  };

  async function mountCounter(over: Partial<TillTenderPay> = {}) {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    return (
      await mountWidget<TillTenderPay>("till-tender-pay", { store, fullInvoices: true, ...over })
    ).el;
  }

  const choice = (el: TillTenderPay) =>
    query(el, "till-pay-invoice-line[data-full-invoice]") as
      HTMLElementTagNameMap["till-pay-invoice-line"] | null;

  it("draws Full invoice instead under the ways to pay with no full invoice set", async () => {
    const el = await mountCounter();
    const line = choice(el)!;
    expect(line.hidden).toBe(false);
    expect(line.invoice).toBeNull();
    expect(line.shadowRoot!.querySelector("[data-full-invoice-instead]")).not.toBeNull();
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      query(el, ".tenders")!.getBoundingClientRect().bottom,
    );
  });

  it("draws the saved full invoice's line in the link's place, and passes its events on", async () => {
    const el = await mountCounter({ invoice: office });
    const line = choice(el)!;
    expect(line.invoice).toEqual(office);
    expect(line.shadowRoot!.querySelector("[data-full-invoice-instead]")).toBeNull();
    const receipt = vi.fn();
    const chosen = vi.fn();
    el.addEventListener("receipt-instead", receipt);
    el.addEventListener("choose-invoice", chosen);
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!);
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!);
    expect(receipt).toHaveBeenCalledOnce();
    expect(chosen).toHaveBeenCalledOnce();
  });

  it("hides the choice while busy", async () => {
    const el = await mountCounter({ busy: true, invoice: office });
    expect(choice(el)!.hidden).toBe(true);
  });

  it("hides the choice with no lines", async () => {
    const { el } = await mountWidget<TillTenderPay>("till-tender-pay", {
      store: new WorkingOrderStore(),
      fullInvoices: true,
      invoice: office,
    });
    expect(choice(el)!.hidden).toBe(true);
  });

  it("draws neither with full invoices off", async () => {
    const el = await mountCounter({ fullInvoices: false, invoice: office });
    expect(choice(el)).toBeNull();
  });
});
