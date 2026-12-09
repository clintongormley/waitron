import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { PendingDiscountView } from "@waitron/shared";
import { cancelBelowPaidView } from "../state/cancel-below-paid.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { TillCancelSheet } from "./cancel-sheet.js";
import "./cancel-sheet.js";

beforeEach(() => setLocale("es-ES"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (id: string, name: string, noteRequired = false): AdjustmentReason => ({
  id,
  name,
  actions: ["cancel"],
  noteRequired,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
});
const reasons = [reason("house", "Casa"), reason("other", "Otro", true)];

const consent = (
  status: "open" | "settled",
  stage: "not_started" | "started",
  over: Partial<CancellationRead> = {},
): CancellationRead => ({
  billId: "b",
  ...(status === "settled"
    ? { saleId: "sale", refundValue: { quantity: "3.000", gross: "10.00" } }
    : {}),
  revision: 1,
  billRevision: 1,
  context: {
    billStatus: status,
    stage,
    components: [
      {
        id: "ticket",
        lineId: "dish",
        state: stage === "started" ? "preparing" : "queued",
        firedAt: "2026-10-19T10:00:00Z",
        requestedAt: null,
        stationId: "station-1",
        quantity: "3.000",
        kitchenQuantity: "3.000",
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  },
  ...over,
});

describe.each(["light", "dark"] as const)("Cancel sheet accessibility (%s)", (theme) => {
  const mount = (over: Partial<TillCancelSheet> = {}) =>
    mountWidget<TillCancelSheet>(
      "till-cancel-sheet",
      {
        name: "Solomillo con patatas y salsa de pimienta",
        lineId: "dish",
        reasons,
        backLabel: "Solomillo con patatas y salsa de pimienta",
        consent: consent("open", "not_started"),
        amounts: {
          price: { totals: { dish: "30.00" }, quantity: "3.000" },
          discounts: [],
          setMenuDishes: new Map(),
        },
        ...over,
      },
      theme,
    );
  const root = (el: TillCancelSheet) => el.shadowRoot!;
  async function tap(el: TillCancelSheet, selector: string) {
    await el.updateComplete;
    const control = root(el).querySelector<HTMLElement>(selector);
    expect(control, selector).not.toBeNull();
    await userEvent.click(page.elementLocator(control!));
    await el.updateComplete;
  }

  it("has no violations on an unpaid dish's answers", async () => {
    const { el } = await mount();
    await el.updateComplete;
    await expectNoA11yViolations(el);
  });

  it("has no violations while asking a paid dish whether the kitchen started it", async () => {
    const { el } = await mount({
      consent: consent("settled", "not_started"),
      refundAvailable: true,
    });
    const question = root(el).querySelector("[data-sheet-question]")!;
    const group = root(el).querySelector('[role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe(question.textContent!.trim());
    expect(group.querySelectorAll("wt-answer-row[data-started]")).toHaveLength(2);
    await expectNoA11yViolations(el);
  });

  it("has no violations on a paid refund with free items, refunded at a till", async () => {
    const { el } = await mount({
      consent: consent("settled", "started", {
        withFree: [{ lineId: "w", name: "Agua", quantity: "1.000", refundAmount: "1.67" }],
      }),
      refundAvailable: true,
      refundAtTill: true,
    });
    expect(root(el).querySelector("[data-refund-at-till]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on the reasons step", async () => {
    const { el } = await mount();
    await tap(el, '[data-answer="cancel.started_charge"]');
    expect(root(el).querySelector("[data-no-reason]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on the few-words step", async () => {
    const { el } = await mount();
    await tap(el, '[data-answer="cancel.started_no_charge"]');
    await tap(el, '[data-reason="other"]');
    expect(root(el).querySelector("wt-input")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on the stop, and while it is busy", async () => {
    const { el } = await mount();
    await tap(el, '[data-answer="table.sent_not_started"]');
    el.stop = { before: "30.00", after: "20.00" };
    await el.updateComplete;
    expect(root(el).querySelector("[data-cancel-confirm]")).not.toBeNull();
    await expectNoA11yViolations(el);
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(el);
  });

  it("has no violations while busy and with a refusal", async () => {
    const { el } = await mount();
    await tap(el, '[data-answer="table.sent_not_started"]');
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(el);
    el.busy = false;
    el.refusal = "Ese motivo ya no existe.";
    await el.updateComplete;
    await expectNoA11yViolations(el);
  });

  it("has no violations with the below-paid statement", async () => {
    const { el } = await mount({
      belowPaid: cancelBelowPaidView(
        [
          {
            discountId: "d-5",
            on: { kind: "bill", targetName: null },
            action: "discount_amount",
            percentBp: null,
            amount: "5.00",
          },
        ],
        [{ id: "d-5" }] as unknown as PendingDiscountView[],
        "5.00",
        null,
      ),
    });
    await expectNoA11yViolations(el);
  });
});
