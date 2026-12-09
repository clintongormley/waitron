import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./adjustment-dialog.js";
import type { AdjustmentChoice, AdjustTarget } from "../state/adjust-target.js";
import type { TillAdjustmentDialog } from "./adjustment-dialog.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es-ES"));

const reasons: AdjustmentReason[] = [
  {
    id: "queja",
    name: "Queja",
    kind: "comp",
    actions: ["comp", "discount_percent", "discount_amount"],
    noteRequired: false,
    maxPercentBp: null,
    maxAmount: "30.00",
  },
  {
    id: "error",
    name: "Error",
    kind: "void",
    actions: ["cancel"],
    noteRequired: true,
    maxPercentBp: null,
    maxAmount: null,
  },
];

const steaks: AdjustTarget = {
  lineId: "line-2",
  name: "Chuletón",
  quantity: "2",
  total: "50.00",
  unitTotal: "25.00",
};
const wholeBill: AdjustTarget = {
  lineId: null,
  name: "Whole bill",
  quantity: null,
  total: "50.00",
  unitTotal: null,
};

/** Continue, answered as the app answers it: the choice previewed, and the preview. */
async function previewed(el: TillAdjustmentDialog, preview: AdjustmentPreview): Promise<void> {
  let asked: AdjustmentChoice | undefined;
  el.addEventListener("adjust-preview", (event) => {
    asked = (event as CustomEvent<AdjustmentChoice>).detail;
  });
  await pressed(el, "[data-adjust-continue]");
  el.choice = asked!;
  el.preview = preview;
  await el.updateComplete;
}

const pressed = async (el: TillAdjustmentDialog, selector: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
};

describe.each(["light", "dark"] as const)("till-adjustment-dialog a11y (%s theme)", (theme) => {
  const mount = (over: Partial<TillAdjustmentDialog>) =>
    mountWidget<TillAdjustmentDialog>(
      "till-adjustment-dialog",
      { kind: "comp", target: steaks, reasons, ...over },
      theme,
    );

  it("has no violations when the Discount window opens", async () => {
    const { host } = await mount({});
    await expectNoA11yViolations(host);
  });

  it("has no violations with every field of a discount marked after an empty submission", async () => {
    const { el, host } = await mount({ kind: "discount", target: wholeBill });
    await pressed(el, "[data-adjust-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations with a cancel's required note marked", async () => {
    const { el, host } = await mount({ kind: "cancel", target: { ...steaks, started: true } });
    await pressed(el, 'input[name="reason"]');
    await pressed(el, "[data-adjust-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations comping the whole bill with Free chosen", async () => {
    const { el, host } = await mount({
      kind: "discount",
      target: {
        lineId: null,
        name: t("adjust.whole_bill"),
        quantity: null,
        total: "40.00",
        unitTotal: null,
      },
    });
    await pressed(el, 'input[name="discountKind"][value="free"]');
    await pressed(el, 'input[name="reason"][value="queja"]');
    await expectNoA11yViolations(host);
  });

  it("has no violations when no reason allows the action", async () => {
    const { host } = await mount({ kind: "cancel", reasons: [reasons[0]!] });
    await expectNoA11yViolations(host);
  });

  it("has no violations with a refusal above the action", async () => {
    const { host } = await mount({ refusal: "bill.received_exceeds_total" });
    await expectNoA11yViolations(host);
  });

  it("has no violations asking for approval of one of two units before confirming", async () => {
    const { el, host } = await mount({});
    await pressed(el, 'input[name="reason"]');
    const quantity = el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >('wt-number-stepper[name="adjustQuantity"]')!;
    await quantity.updateComplete;
    const count = quantity.shadowRoot!.querySelector("input")!;
    count.value = "1";
    count.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    await previewed(el, {
      reduction: "50.00",
      nominalValue: "50.00",
      billTotal: { before: "50.00", after: "0.00" },
      needsApproval: {
        by: "limit",
        permission: "adjustment.approve",
        limit: { kind: "reason", amount: "30.00", percentBp: null },
      },
      lines: [],
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations saying a discount takes the bill past its limit", async () => {
    const { el, host } = await mount({ kind: "discount", target: wholeBill });
    await pressed(el, 'input[name="reason"]');
    const input = el
      .shadowRoot!.querySelector('wt-price-input[name="percent"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = "30";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    await previewed(el, {
      reduction: "15.00",
      nominalValue: "50.00",
      billTotal: { before: "15.00", after: "0.00" },
      needsApproval: {
        by: "limit",
        permission: "adjustment.approve",
        limit: { kind: "bill", amount: "40.00", percentBp: null },
      },
      lines: [],
    });
    expect(el.shadowRoot!.querySelector("[data-needs-approval]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations saying a cancel needs someone who can approve discounts", async () => {
    const { el, host } = await mount({ kind: "cancel", target: { ...steaks, started: true } });
    await pressed(el, 'input[name="reason"]');
    const note = el
      .shadowRoot!.querySelector('wt-input[name="note"]')!
      .shadowRoot!.querySelector("input")!;
    note.value = "Mal marcado";
    note.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    await previewed(el, {
      reduction: "50.00",
      nominalValue: "50.00",
      billTotal: { before: "50.00", after: "0.00" },
      needsApproval: { by: "served", permission: "adjustment.approve" },
      lines: [],
    });
    expect(el.shadowRoot!.querySelector("[data-needs-approval]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations saying which of a set menu's discounts it replaces", async () => {
    const menu: AdjustTarget = {
      lineId: "menu-1",
      name: "Menú del día",
      quantity: null,
      total: "14.00",
      unitTotal: null,
    };
    const { el, host } = await mount({ target: menu });
    await pressed(el, 'input[name="reason"]');
    await previewed(el, {
      reduction: "14.00",
      nominalValue: "14.00",
      billTotal: { before: "14.00", after: "1.40" },
      needsApproval: null,
      lines: [],
      replaces: { action: "discount_percent", percentBp: 1000, amount: "1.40" },
    });
    expect(el.shadowRoot!.querySelector("[data-replaces]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations showing the nearest amount and a refusal before confirming", async () => {
    const { el, host } = await mount({ kind: "discount", target: wholeBill });
    await pressed(el, 'input[name="discountKind"][value="amount"]');
    await pressed(el, 'input[name="reason"]');
    const input = el
      .shadowRoot!.querySelector('wt-price-input[name="amount"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = "3,27";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    await previewed(el, {
      reduction: "3.28",
      nominalValue: "50.00",
      billTotal: { before: "3.28", after: "0.00" },
      needsApproval: null,
      lines: [],
    });
    el.refusal = "order.payment_in_flight";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
