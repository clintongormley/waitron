import { balanceOf, cardPaymentOf } from "../../test/bill-pay-app.js";
import { t } from "../i18n/t.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./tender-pay.js";
import type { TillTenderPay } from "./tender-pay.js";
import type { TillProduct } from "../api/menu-api.js";
import { cashScreen } from "../../test/cash-pay.js";

const coffee: TillProduct = {
  id: "coffee",
  name: "Coffee",
  customerName: { es: "Coffee for the customer" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const ham: TillProduct = {
  id: "ham",
  name: "Ham",
  customerName: { es: "Ham for the customer" },
  pricingUnit: "weight",
  unitPrice: "10.00",
  category: "charcuterie",
  allergens: null,
};

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-tender-pay a11y (%s theme)", (theme) => {
  it.each(["cash", "card"] as const)(
    "has no violations while reconciling an unanswered %s payment",
    async (method) => {
      const store = new WorkingOrderStore();
      const { host } = await mountWidget<TillTenderPay>(
        "till-tender-pay",
        {
          store,
          confirmation: {
            tender:
              method === "cash"
                ? { method, amount: "150.00" }
                : { method, amount: "120.00", externalRef: "operation-17" },
            outstanding: "120.00",
          },
        },
        theme,
      );
      await expectNoA11yViolations(host);
    },
  );

  it("keeps unavailable tenders focusable and explains the hold once", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el, host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      {
        store,
        mode: "ticket_then_pay",
        stage: "collect",
        cardProvider: "stripe_terminal",
        counterFoot: { amount: null, sendCount: null, busy: false },
        takesManualCard: true,
        directBalance: balanceOf({
          status: "placed",
          total: "1.50",
          reserved: "1.50",
          outstanding: "0.00",
          payments: [cardPaymentOf({ state: "pending", applied: "1.50" })],
        }),
      },
      theme,
    );
    for (const selector of [".pay", ".pay-manual-card"]) {
      const button = el.shadowRoot!.querySelector(selector)!.shadowRoot!.querySelector("button")!;
      button.focus();
      expect(button.matches(":focus")).toBe(true);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      button.click();
      await el.updateComplete;
      expect(
        el.shadowRoot!.textContent!.split(t("deferred_close.payment_unconfirmed")),
      ).toHaveLength(2);
      expect(cashScreen(el)).toBeNull();
      expect(el.shadowRoot!.querySelector(".ref-input")).toBeNull();
    }
    await expectNoA11yViolations(host);
  });

  it("has no violations in the idle Pay view", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>("till-tender-pay", { store }, theme);
    await expectNoA11yViolations(host);
  });

  it("has no violations on the cash screen", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mountWidget<TillTenderPay>("till-tender-pay", { store }, theme);
    el.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
    await vi.waitFor(() => expect(cashScreen(el)).not.toBeNull());
    await el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-dialog",
    )!.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations in the idle Pay view on a device that does not take cash", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, takesCash: false },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations on the weigh screen", async () => {
    const store = new WorkingOrderStore();
    const { el, host } = await mountWidget<TillTenderPay>("till-tender-pay", { store }, theme);
    store.emit("product-selected", ham);
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations on the card screen (operation-number field has an accessible name)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mountWidget<TillTenderPay>("till-tender-pay", { store }, theme);
    el.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations in the idle Pay view with Place order (Modes I/T, order stage)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, mode: "ticket_then_pay", stage: "order" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations in the idle Collect view (Modes I/T, collect stage)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, mode: "ticket_then_pay", stage: "collect" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations on the collecting screen (integrated card, entered via a real Card tap)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, cardProvider: "stripe_terminal" },
      theme,
    );
    el.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations on the card outcome screen (Retry / Cancel)", async () => {
    const store = new WorkingOrderStore();
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, cardOutcome: { outcome: "declined" } },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it.each([{ outcome: "timeout" }, { outcome: "declined", failureReason: "lost_card" }] as const)(
    "has no violations on $outcome / $failureReason",
    async (cardOutcome) => {
      const { host } = await mountWidget<TillTenderPay>(
        "till-tender-pay",
        { store: new WorkingOrderStore(), cardOutcome },
        theme,
      );
      await expectNoA11yViolations(host);
    },
  );

  it("has no violations on the idle screen with the tip field shown", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, cardProvider: "stripe_on_device", tipsEnabled: true },
      theme,
    );
    await expectNoA11yViolations(host);
  });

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

  it("has no violations on the idle screen with the reader name + change-reader control shown", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, cardProvider: "stripe_terminal", activeReaders: readers, defaultReaderId: "r1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with the reader picker dialog open", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mountWidget<TillTenderPay>(
      "till-tender-pay",
      { store, cardProvider: "stripe_terminal", activeReaders: readers, defaultReaderId: "r1" },
      theme,
    );
    el.shadowRoot!.querySelector<HTMLElement>(".change-reader")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
