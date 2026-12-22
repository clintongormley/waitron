import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { userEvent } from "vitest/browser";
import { frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import {
  expectAcrossScreen,
  expectInOrderColumn,
  expectPinInMiddle,
  expectPinInOrderColumn,
} from "./till-app-discounts.test-helpers.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import { chooseApprover } from "./widgets/approval-step.test-helpers.js";
import { setLocale } from "./i18n/t.js";
import type { HeldOrder } from "./api/orders-api.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillChangedDishDialog } from "./widgets/changed-dish-dialog.js";
import { TillApi } from "./api/client.js";
import {
  emit,
  flush,
  invoiceOf,
  lock,
  openTable,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
} from "../test/bill-pay-app.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));

const changed = {
  code: "adjustment.amount_on_changed_dish",
  status: 409,
  workingOrderId: "wo-9",
  discounts: [
    {
      discountId: "d-burger",
      amount: "2.00",
      from: { name: "Burger", variantName: null },
      to: { name: "Burger", variantName: "Large" },
    },
  ],
};
const said =
  "The Burger had €2.00 off. It is now the Burger (Large): keep the €2.00 off, change it or remove it?";

const held: HeldOrder = {
  zoneId: null,
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  kitchenNote: { scope: { workingOrderId: "wo-9" }, note: null, revision: 0, ownerRevision: 4 },
  id: "wo-9",
  expectedEdit: null,
  orderNumber: 12,
  invoiceType: "F2",
  label: "Table 4",
  revision: 4,
  total: "12.00",
  lines: [
    {
      workingOrderLineId: "l-1",
      productId: "burger",
      quantity: "1.000",
      product: {
        id: "burger",
        menuItemId: "mi-burger",
        menuId: "cat-default",
        name: "Burger",
        pricingUnit: "each",
        unitPrice: "12.00",
        category: null,
        allergens: null,
      },
    },
  ],
};

const smallTreat = {
  id: "d-half",
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
  takes: "7.00",
  holds: "yes",
  origin: "given",
  reasonName: "Small treat",
} as const;

const sheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillChangedDishDialog>("till-changed-dish-dialog");
const inSheet = (el: TillApp, selector: string) => [
  ...(sheet(el)?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
];
const shown = (el: TillApp) => ({
  heading: inSheet(el, "[data-check-heading]")[0]?.textContent?.trim(),
  sentences: inSheet(el, "[data-check-sentence]").map((node) => node.textContent!.trim()),
});
const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;

async function choose(el: TillApp, choice: "keep" | "edit" | "remove"): Promise<void> {
  inSheet(el, `[data-changed-choice="${choice}"]`)[0]!.click();
  await flush(el, 6);
}

async function typeAmount(el: TillApp, value: string): Promise<string> {
  const field = inSheet(el, "wt-price-input")[0]!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await flush(el);
  return (inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"]).error;
}

async function refuseZero(el: TillApp): Promise<string> {
  expect(await typeAmount(el, "0")).toBe("");
  expect(confirmButton(el).disabled).toBe(false);
  confirmButton(el).click();
  await flush(el);
  return (inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"]).error;
}

const confirmButton = (el: TillApp) =>
  inSheet(el, "[data-changed-confirm]")[0] as HTMLElementTagNameMap["wt-button"];

// The sheet goes on the native dialog's close report, a separate task that Chromium ran after six
// zero-delay timer turns in some runs, so this waits for the sheet's own close event.
async function back(el: TillApp): Promise<void> {
  const closed = new Promise<void>((resolve) =>
    el.addEventListener("changed-dish-close", () => resolve(), { once: true }),
  );
  inSheet(el, "[data-check-back]")[0]!.click();
  await closed;
  await flush(el);
}

const martha = { personId: "p-m", displayName: "Martha" };

/** Presses the sheet's Ask for approval and answers the PIN step as Martha with `pin`. */
async function approveAs(el: TillApp, pin: string): Promise<void> {
  inSheet(el, "[data-changed-approve]")[0]!.click();
  await flush(el, 6);
  const step = inSheet(el, "till-supervisor-override-dialog")[0] as
    HTMLElementTagNameMap["till-supervisor-override-dialog"] | undefined;
  expect(step?.authorizers).toEqual([martha]);
  step!.dispatchEvent(
    new CustomEvent("override-confirm", {
      detail: { personId: "p-m", pin },
      bubbles: true,
      composed: true,
    }),
  );
  await flush(el, 6);
}

/** Signs in, retrieves the stored order wo-9 into the counter's basket and edits it. */
async function editedCounter(overrides: Record<string, unknown>) {
  const api = stubApi({
    retrieveWorkingOrder: vi.fn().mockResolvedValue(held),
    getTabLines: vi.fn().mockResolvedValue({ revision: 4, lines: [] }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  emit(counter(el), "retrieve-order", { id: "wo-9" });
  await flush(el, 6);
  counter(el).store.setLineQuantity(0, "2");
  await flush(el);
  return el;
}

describe("the counter's save, refused because it changes the price of a dish holding an amount off", () => {
  const save = (el: TillApp) => emit(counter(el), "park-order", { label: undefined });
  const answersSent = (updateWorkingOrder: ReturnType<typeof vi.fn>) =>
    updateWorkingOrder.mock.calls.map(([, request]) => request.changedDishDiscounts);

  it("asks, saying nothing was saved, with the dish before and after", async () => {
    const updateWorkingOrder = vi.fn().mockRejectedValue(changed);
    const el = await editedCounter({ updateWorkingOrder });

    save(el);
    await flush(el, 6);

    expect(shown(el)).toEqual({ heading: "Save blocked by a discount", sentences: [said] });
  });

  it.each([
    ["keep", { discountId: "d-burger", choice: "keep" }],
    ["remove", { discountId: "d-burger", choice: "remove" }],
  ] as const)("%s saves again at once with that answer", async (choice, answer) => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue({ revision: 5 });
    const el = await editedCounter({ updateWorkingOrder, parkOrder: vi.fn() });
    save(el);
    await flush(el, 6);

    await choose(el, choice);

    expect(answersSent(updateWorkingOrder)).toEqual([undefined, [answer]]);
    expect(sheet(el)).toBeNull();
  });

  it("Send asks the same question, and Keep saves the dish and sends the order", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue({ revision: 5 });
    const placeOrder = vi.fn().mockResolvedValue(undefined);
    const el = await editedCounter({ updateWorkingOrder, placeOrder });
    emit(counter(el), "place-order");
    await flush(el, 6);
    expect(shown(el)).toEqual({ heading: "Save blocked by a discount", sentences: [said] });
    expect(placeOrder).not.toHaveBeenCalled();

    await choose(el, "keep");

    await vi.waitFor(() => expect(placeOrder).toHaveBeenCalledOnce());
    expect(answersSent(updateWorkingOrder)[1]).toEqual([
      { discountId: "d-burger", choice: "keep" },
    ]);
  });

  it("Change amount refuses 0 and more than the discount beside the field, then saves the new total", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue({ revision: 5 });
    const el = await editedCounter({ updateWorkingOrder });
    save(el);
    await flush(el, 6);
    await choose(el, "edit");

    const tooBig = "Enter an amount above zero and no more than €2.00";
    expect(await refuseZero(el)).toBe(tooBig);
    expect(confirmButton(el).disabled).toBe(true);
    expect(await typeAmount(el, "2.50")).toBe(tooBig);
    expect(confirmButton(el).disabled).toBe(true);
    expect(await typeAmount(el, "1.50")).toBe("");
    confirmButton(el).click();
    await flush(el, 6);

    expect(answersSent(updateWorkingOrder)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "edit", amount: "1.50" }],
    ]);
  });

  it("Change amount is typed on the till keypad: a fraction saves, more than the discount waits", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue({ revision: 5 });
    const el = await editedCounter({ updateWorkingOrder });
    save(el);
    await flush(el, 6);
    await choose(el, "edit");
    const field = inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"];
    await field.updateComplete;
    expect(field.shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    const press = async (...keys: string[]) => {
      for (const key of keys) {
        inSheet(el, "till-numeric-pad")[0]!
          .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
          .click();
        await flush(el);
      }
    };

    await press("2", ".", "5");
    const error = () =>
      (inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"]).error;
    expect(error()).toBe("");
    confirmButton(el).click();
    await flush(el);
    expect(error()).toBe("Enter an amount above zero and no more than €2.00");
    expect(confirmButton(el).disabled).toBe(true);
    confirmButton(el).click();
    await flush(el, 6);
    expect(answersSent(updateWorkingOrder)).toEqual([undefined]);

    await press("backspace", "backspace", "backspace", "1", ".", "5");
    expect(error()).toBe("");
    confirmButton(el).click();
    await flush(el, 6);
    expect(answersSent(updateWorkingOrder)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "edit", amount: "1.50" }],
    ]);
  });

  it("Back sends nothing more and keeps the unsaved change", async () => {
    const updateWorkingOrder = vi.fn().mockRejectedValue(changed);
    const el = await editedCounter({ updateWorkingOrder });
    save(el);
    await flush(el, 6);

    await back(el);

    expect(sheet(el)).toBeNull();
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(counter(el).store.dirty).toBe(true);
    expect(counter(el).store.lines[0]!.quantity).toBe("2");
  });

  it("asks again, saying Keep is still possible, when the person may not remove discounts", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "adjustment.apply",
        status: 403,
      })
      .mockResolvedValue({ revision: 5 });
    const el = await editedCounter({ updateWorkingOrder });
    save(el);
    await flush(el, 6);
    await choose(el, "remove");

    expect(
      inSheet(el, ".form-message[role=alert]").map((node) => node.textContent!.trim()),
    ).toEqual(["You may not change or remove discounts."]);
    await choose(el, "keep");

    expect(answersSent(updateWorkingOrder)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "remove" }],
      [{ discountId: "d-burger", choice: "keep" }],
    ]);
  });

  it("offers an approver's PIN when the person may not remove discounts, and saves again with the answers and the approver", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "adjustment.apply",
        status: 403,
      })
      .mockResolvedValue({ revision: 5 });
    const listApprovers = vi.fn().mockResolvedValue([martha]);
    const el = await editedCounter({ updateWorkingOrder, listApprovers });
    save(el);
    await flush(el, 6);
    await choose(el, "remove");

    await approveAs(el, "7777");

    expect(listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.anything());
    expect(updateWorkingOrder).toHaveBeenCalledTimes(3);
    expect(updateWorkingOrder.mock.calls[2]![1]).toMatchObject({
      changedDishDiscounts: [{ discountId: "d-burger", choice: "remove" }],
      discountApprover: { personId: "p-m", pin: "7777" },
    });
    expect(sheet(el)).toBeNull();
  });

  it("shows a refused PIN on the approver's step and sends nothing more", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "adjustment.approval_required",
        status: 403,
        approval: "limit",
        billLimit: "6.00",
      })
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "adjustment.approve",
        status: 403,
      });
    const el = await editedCounter({
      updateWorkingOrder,
      listApprovers: vi.fn().mockResolvedValue([martha]),
    });
    save(el);
    await flush(el, 6);
    await choose(el, "remove");

    await approveAs(el, "0000");

    const step = inSheet(el, "till-supervisor-override-dialog")[0] as
      HTMLElementTagNameMap["till-supervisor-override-dialog"] | undefined;
    expect(step?.error).toEqual({
      code: "authorization.not_permitted",
      personId: "p-m",
      message: "That PIN was not accepted, or this person may not approve discounts.",
    });
    await flush(el, 6);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(3);
  });

  it("does not show another PIN's refusal, such as a late dish's, on the discount approver's step", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "adjustment.apply",
        status: 403,
      })
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
    const el = await editedCounter({
      updateWorkingOrder,
      listApprovers: vi.fn().mockResolvedValue([martha]),
    });
    save(el);
    await flush(el, 6);
    await choose(el, "remove");

    await approveAs(el, "7777");
    await flush(el, 6);

    expect(sheet(el)).toBeNull();
    expect(updateWorkingOrder).toHaveBeenCalledTimes(3);
  });

  it.each([
    [
      "another discount's reason",
      "en",
      { discounts: [{ discountId: "d-half", reasonId: "r-small", takes: "7.00", over: "1.00" }] },
      "Removing or changing it makes Small treat discounts take €7.00, €1.00 over its limit.",
    ],
    [
      "the bill",
      "en",
      { billLimit: "6.00" },
      "Removing or changing it takes the bill's discounts past their €6.00 limit.",
    ],
  ] as const)(
    "keeps asking, saying why, when the box refuses Remove as taking %s past its limit, and saves Keep (%s)",
    async (_, locale, past, words) => {
      const updateWorkingOrder = vi
        .fn()
        .mockRejectedValueOnce(changed)
        .mockRejectedValueOnce({
          code: "adjustment.approval_required",
          status: 403,
          approval: "limit",
          ...past,
        })
        .mockResolvedValue({ revision: 5 });
      const el = await editedCounter({
        updateWorkingOrder,
        retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...held, discounts: [smallTreat] }),
      });
      setLocale(locale);
      save(el);
      await flush(el, 6);
      await choose(el, "remove");

      expect(
        inSheet(el, ".form-message[role=alert]").map((node) => node.textContent!.trim()),
      ).toEqual([words]);
      setLocale("en");
      await flush(el);
      expect(shown(el)).toEqual({ heading: "Save blocked by a discount", sentences: [said] });
      await choose(el, "keep");

      expect(answersSent(updateWorkingOrder)).toEqual([
        undefined,
        [{ discountId: "d-burger", choice: "remove" }],
        [{ discountId: "d-burger", choice: "keep" }],
      ]);
      expect(sheet(el)).toBeNull();
    },
  );

  it("a re-tap after the answered save's response was lost reloads the order the box saved", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({ code: "working_order.out_of_date", status: 409 });
    const retrieveWorkingOrder = vi.fn().mockResolvedValue(held);
    const el = await editedCounter({ updateWorkingOrder, retrieveWorkingOrder });
    save(el);
    await flush(el, 6);
    await choose(el, "keep");
    expect(retrieveWorkingOrder).toHaveBeenCalledOnce();

    save(el);
    await flush(el, 6);

    expect(updateWorkingOrder.mock.calls.map(([, request]) => request.revision)).toEqual([4, 4, 4]);
    expect(retrieveWorkingOrder).toHaveBeenCalledTimes(2);
    expect(sheet(el)).toBeNull();
  });

  it("closes when the person signs out", async () => {
    const el = await editedCounter({ updateWorkingOrder: vi.fn().mockRejectedValue(changed) });
    save(el);
    await flush(el, 6);
    expect(sheet(el)).not.toBeNull();

    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el, 6);

    expect(sheet(el)).toBeNull();
  });
});

describe("the counter's payment, refused because it changes the price of a dish holding an amount off", () => {
  const pay = (el: TillApp) =>
    emit(counter(el), "confirm-payment", { method: "cash", amount: "20" });
  const answersSent = (recordSale: ReturnType<typeof vi.fn>) =>
    recordSale.mock.calls.map((call) => call[11]?.changedDishDiscounts);

  it("asks, saying nothing was paid", async () => {
    const el = await editedCounter({ recordSale: vi.fn().mockRejectedValue(changed) });

    pay(el);
    await flush(el, 6);

    expect(shown(el)).toEqual({ heading: "Payment blocked by a discount", sentences: [said] });
  });

  it.each([
    ["keep", { discountId: "d-burger", choice: "keep" }],
    ["remove", { discountId: "d-burger", choice: "remove" }],
  ] as const)("%s pays again at once with that answer", async (choice, answer) => {
    const recordSale = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(invoiceOf("24.00"));
    const el = await editedCounter({ recordSale });
    pay(el);
    await flush(el, 6);

    await choose(el, choice);

    expect(answersSent(recordSale)).toEqual([undefined, [answer]]);
  });

  it("Change amount refuses 0 and more than the discount beside the field, then pays with the new total", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(invoiceOf("24.00"));
    const el = await editedCounter({ recordSale });
    pay(el);
    await flush(el, 6);
    await choose(el, "edit");

    expect(await refuseZero(el)).not.toBe("");
    expect(await typeAmount(el, "2.01")).not.toBe("");
    expect(confirmButton(el).disabled).toBe(true);
    expect(await typeAmount(el, "1.50")).toBe("");
    confirmButton(el).click();
    await flush(el, 6);

    expect(answersSent(recordSale)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "edit", amount: "1.50" }],
    ]);
  });

  it("Back sends nothing more", async () => {
    const recordSale = vi.fn().mockRejectedValue(changed);
    const el = await editedCounter({ recordSale });
    pay(el);
    await flush(el, 6);

    await back(el);

    expect(sheet(el)).toBeNull();
    expect(recordSale).toHaveBeenCalledOnce();
  });

  it("a refusal of the amount sent shows beside the amount, and Confirm stays off until it is within the box's limit", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "adjustment.exceeds_amount",
        status: 409,
        requested: "1.50",
        available: "1.00",
      })
      .mockResolvedValue(invoiceOf("24.00"));
    const el = await editedCounter({ recordSale });
    pay(el);
    await flush(el, 6);
    await choose(el, "edit");
    await typeAmount(el, "1.50");
    confirmButton(el).click();
    await flush(el, 6);

    expect(
      (inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"]).error,
    ).toBe("Enter an amount above zero and no more than €1.00");
    expect(confirmButton(el).disabled).toBe(true);
    confirmButton(el).click();
    await flush(el, 6);
    expect(recordSale).toHaveBeenCalledTimes(2);

    expect(await typeAmount(el, "1.20")).toBe("Enter an amount above zero and no more than €1.00");
    expect(confirmButton(el).disabled).toBe(true);
    expect(await typeAmount(el, "1.00")).toBe("");
    expect(confirmButton(el).disabled).toBe(false);
    confirmButton(el).click();
    await flush(el, 6);
    expect(answersSent(recordSale).at(-1)).toEqual([
      { discountId: "d-burger", choice: "edit", amount: "1.00" },
    ]);
  });

  it("a refusal of a new total the sheet did not send is said once, marking no field", async () => {
    const recordSale = vi.fn().mockRejectedValueOnce(changed).mockRejectedValueOnce({
      code: "adjustment.exceeds_amount",
      status: 409,
      requested: "1.80",
      available: "1.00",
    });
    const el = await editedCounter({ recordSale });
    pay(el);
    await flush(el, 6);
    await choose(el, "edit");
    await typeAmount(el, "1.50");
    confirmButton(el).click();
    await flush(el, 6);

    expect(
      inSheet(el, ".form-message[role=alert]").map((node) => node.textContent!.trim()),
    ).toEqual(["The new amount is more than the discount now takes off."]);
    expect(
      (inSheet(el, "wt-price-input")[0] as HTMLElementTagNameMap["wt-price-input"]).error,
    ).toBe("");
    expect(confirmButton(el).disabled).toBe(false);
  });
});

describe("an answered counter payment whose response was lost", () => {
  const refusalOf = (status: number, code: string, params: Record<string, unknown>) =>
    Response.json({ error: { code, params } }, { status });
  const changedRefusal = () =>
    refusalOf(409, changed.code, { workingOrderId: "wo-9", discounts: changed.discounts });
  const paid = () =>
    Response.json({
      outcome: "received",
      balance: { status: "settled" },
      invoice: invoiceOf("24.00"),
    });
  const bodies = (fetch: ReturnType<typeof vi.fn>) =>
    fetch.mock.calls.map(([, init]) => init.body && JSON.parse(init.body as string));
  const taps = {
    cash: ["confirm-payment", { method: "cash", amount: "30" }],
    "hand-keyed card": ["confirm-payment", { method: "card", amount: "24.00" }],
    reader: ["collect-card", {}],
  } as const;

  it.each(Object.keys(taps) as (keyof typeof taps)[])(
    "a %s re-tap checks the reader submission or repeats the original non-reader request",
    async (method) => {
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(changedRefusal())
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(paid());
      const real = new TillApi("", fetch);
      const el = await editedCounter({
        recordSale: real.recordSale.bind(real),
        pay: real.pay.bind(real),
      });
      const [event, detail] = taps[method];
      emit(counter(el), event, detail);
      await flush(el, 6);
      await choose(el, "keep");

      emit(counter(el), event, detail);
      await flush(el, 6);

      const [refused, answered, again] = bodies(fetch);
      expect(refused.basket).not.toHaveProperty("changedDishDiscounts");
      expect(answered.basket.changedDishDiscounts).toEqual([
        { discountId: "d-burger", choice: "keep" },
      ]);
      if (method === "reader") {
        expect(fetch.mock.calls[2]![0]).toBe(
          `${fetch.mock.calls[1]![0]}/${answered.submissionId}/check`,
        );
        expect(again).toBeUndefined();
      } else expect(again).toEqual(answered);
    },
  );
});

describe("a sent dish's change, refused because it changes the price of a dish holding an amount off", () => {
  const changeLine = (el: TillApp) =>
    emit(tableOrder(el), "change-line", {
      lineNo: 1,
      lineName: "Paella",
      patch: { variantId: "v-large" },
      revision: 0,
    });
  const answersSent = (updateOrderLine: ReturnType<typeof vi.fn>) =>
    updateOrderLine.mock.calls.map((call) => call[7]?.changedDishDiscounts);
  const saved = { revision: 1, party: { id: "v1", revision: 4 } };

  async function opened(updateOrderLine: ReturnType<typeof vi.fn>) {
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi({ updateOrderLine }) });
    await openTable(el);
    changeLine(el);
    await flush(el, 6);
    return el;
  }

  it("asks, saying the dish was not changed", async () => {
    const el = await opened(vi.fn().mockRejectedValue(changed));

    expect(shown(el)).toEqual({ heading: "Change blocked by a discount", sentences: [said] });
  });

  it.each([
    ["keep", { discountId: "d-burger", choice: "keep" }],
    ["remove", { discountId: "d-burger", choice: "remove" }],
  ] as const)("%s sends the change again at once with that answer", async (choice, answer) => {
    const updateOrderLine = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(saved);
    const el = await opened(updateOrderLine);

    await choose(el, choice);

    expect(answersSent(updateOrderLine)).toEqual([undefined, [answer]]);
    expect(updateOrderLine.mock.calls[1]!.slice(0, 3)).toEqual(
      updateOrderLine.mock.calls[0]!.slice(0, 3),
    );
  });

  it("Change amount refuses 0 and more than the discount beside the field, then sends the new total", async () => {
    const updateOrderLine = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(saved);
    const el = await opened(updateOrderLine);
    await choose(el, "edit");

    expect(await refuseZero(el)).not.toBe("");
    expect(await typeAmount(el, "3")).not.toBe("");
    expect(confirmButton(el).disabled).toBe(true);
    expect(await typeAmount(el, "1.50")).toBe("");
    confirmButton(el).click();
    await flush(el, 6);

    expect(answersSent(updateOrderLine)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "edit", amount: "1.50" }],
    ]);
  });

  it("Back sends nothing more", async () => {
    const updateOrderLine = vi.fn().mockRejectedValue(changed);
    const el = await opened(updateOrderLine);

    await back(el);

    expect(sheet(el)).toBeNull();
    expect(updateOrderLine).toHaveBeenCalledOnce();
  });
  it("offers an approver's PIN when the person may not remove discounts, and sends the change again with the answers and the approver", async () => {
    const updateOrderLine = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "adjustment.apply",
        status: 403,
      })
      .mockResolvedValue(saved);
    const { el } = await mountWidget<TillApp>("till-app", {
      api: stubApi({ updateOrderLine, listApprovers: vi.fn().mockResolvedValue([martha]) }),
    });
    await openTable(el);
    changeLine(el);
    await flush(el, 6);
    await choose(el, "remove");

    await approveAs(el, "7777");

    expect(answersSent(updateOrderLine)).toEqual([
      undefined,
      [{ discountId: "d-burger", choice: "remove" }],
      [{ discountId: "d-burger", choice: "remove" }],
    ]);
    expect(updateOrderLine.mock.calls.map((call) => call[7]?.discountApprover)).toEqual([
      undefined,
      undefined,
      { personId: "p-m", pin: "7777" },
    ]);
  });
});

describe("where the sheet opens", () => {
  afterEach(resetPage);

  const notPermitted = {
    code: "authorization.not_permitted",
    permission: "adjustment.apply",
    status: 403,
  };
  /** The sheet, up on the table's or the counter's order after its change was refused. */
  const raised = {
    table: async () => {
      const updateOrderLine = vi
        .fn()
        .mockRejectedValueOnce(changed)
        .mockRejectedValue(notPermitted);
      const api = stubApi({ updateOrderLine, listApprovers: vi.fn().mockResolvedValue([martha]) });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      emit(tableOrder(el), "change-line", {
        lineNo: 1,
        lineName: "Paella",
        patch: { variantId: "v-large" },
        revision: 0,
      });
      await flush(el, 6);
      return el;
    },
    counter: async () => {
      const updateWorkingOrder = vi
        .fn()
        .mockRejectedValueOnce(changed)
        .mockRejectedValue(notPermitted);
      const listApprovers = vi.fn().mockResolvedValue([martha]);
      const el = await editedCounter({ updateWorkingOrder, listApprovers });
      emit(counter(el), "park-order", { label: undefined });
      await flush(el, 6);
      return el;
    },
  };
  const surfaces = ["table", "counter"] as const;

  it.each(surfaces)("inside a wide %s's order column, and follows it", async (surface) => {
    await pageAt(1280, 800);
    const el = await raised[surface]();
    await expectInOrderColumn(el, sheet(el)!);

    await pageAt(1024, 768);
    await frames(3);
    await expectInOrderColumn(el, sheet(el)!);
  });

  it.each(surfaces)("across a phone, upright and sideways, from the %s", async (surface) => {
    await pageAt(390, 844);
    const el = await raised[surface]();
    await expectAcrossScreen(sheet(el)!);

    await pageAt(844, 390);
    await frames(3);
    await expectAcrossScreen(sheet(el)!);
  });

  /** The approver's window, asked for over the question. */
  async function askedForPin(el: TillApp) {
    await choose(el, "remove");
    await slidIn(
      sheet(el)!
        .shadowRoot!.querySelector("wt-step-sheet")!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!,
    );
    await userEvent.click(inSheet(el, "[data-changed-approve]")[0]!);
    await flush(el, 6);
    return inSheet(el, "till-supervisor-override-dialog")[0] as TillSupervisorOverrideDialog;
  }

  it.each(surfaces)(
    "with the approver's PIN inside a wide %s's order column too, and follows it",
    async (surface) => {
      await pageAt(1280, 800);
      const el = await raised[surface]();
      const pin = await askedForPin(el);
      expectPinInOrderColumn(el, pin);

      await pageAt(1024, 768);
      await frames(3);
      expectPinInOrderColumn(el, pin);
      await chooseApprover(pin, pin.authorizers[0]!.personId);
      expect(pin.shadowRoot!.querySelector(".pad-wrap")!.matches("[inert]")).toBe(false);
      expectPinInOrderColumn(el, pin);
    },
  );

  it.each(surfaces)(
    "with the approver's PIN in the middle of a phone, upright and sideways, from the %s",
    async (surface) => {
      await pageAt(390, 844);
      const el = await raised[surface]();
      const pin = await askedForPin(el);
      expectPinInMiddle(pin);

      await pageAt(844, 390);
      await frames(3);
      expectPinInMiddle(pin);
    },
  );
});
