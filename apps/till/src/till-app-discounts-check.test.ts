import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatPercent, type PendingDiscountView } from "@waitron/shared";
import { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { userEvent } from "vitest/browser";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { frames } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillDiscountSheet } from "./widgets/discount-sheet.js";
import { approvalIn } from "./widgets/approval-step.test-helpers.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import {
  balanceOf,
  bill120,
  billOf,
  cash,
  choosePayMethod,
  choosePayWay,
  chuleton,
  dialog,
  emit,
  floor,
  flush,
  line,
  lock,
  openDialog,
  openTable,
  skipGuestBill,
  press,
  reviewAmount,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  takenOf,
  type,
  pressPayDish,
} from "../test/bill-pay-app.js";

import {
  menuGone,
  refused,
  heldMenu,
  sheet,
  inSheet,
  sentences,
  bar,
  said,
  expectAcrossScreen,
  expectInOrderColumn,
  expectPinInMiddle,
  expectPinInOrderColumn,
} from "./till-app-discounts.test-helpers.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const tooBig = {
  discountId: "d-eur",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
};
const heldTooBig: PendingDiscountView = {
  ...heldMenu,
  id: "d-eur",
  target: { kind: "bill" },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
  takes: "7.80",
  holds: "cut_down",
};
const heldOnDish: PendingDiscountView = {
  ...heldTooBig,
  id: "d-dish",
  target: { kind: "line", lineId: "line-2" },
  lines: [{ lineId: "line-2", takes: "2.00" }],
  amount: "2.00",
  takes: "2.00",
  holds: "yes",
};
const onDish = {
  ...tooBig,
  discountId: "d-dish",
  on: { kind: "dish", targetName: chuleton.name },
  amount: "2.00",
};

function tableApi(over: Record<string, unknown> = {}) {
  return stubApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ discounts: [heldMenu, heldTooBig, heldOnDish] })]),
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    ...over,
  });
}

/** Presses the bill's Pay. */
async function openPay(el: TillApp): Promise<void> {
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
}

/** `steps` in the Pay window, stopping once it has closed. */
async function inPay(el: TillApp, steps: (() => Promise<void>)[]): Promise<void> {
  for (const step of steps) if (dialog(el) !== null) await step();
  await flush(el);
}

/** Pay's whole €120.00 in cash, up to the box's preview of it. */
async function payCash(el: TillApp): Promise<void> {
  await openPay(el);
  await inPay(el, [
    () => choosePayWay(el, "contribution"),
    () => type(el, "amount", "120"),
    () => choosePayMethod(el, "cash"),
    () => type(el, "tendered", "120"),
    () => press(el, "[data-pay-continue]"),
  ]);
}

const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

/** An open Counter order of one €30.00 Lunch holding `discounts`, its Pay pressed with `over` in
 * the till's API, once Check the discount has opened. */
async function counterPay(discounts: PendingDiscountView[], over: Record<string, unknown>) {
  let id = "";
  const api = stubApi({
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7 };
    }),
    retrieveWorkingOrder: vi.fn(async () => ({
      zoneId: null,
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      discounts,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: lunch,
        },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
    ),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(lunch, "1");
  await flush(el);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  return { api, el, id };
}

describe("the pay paths ask Check the discount when the box refuses because one no longer applies", () => {
  it("the pay window's cash payment: the sheet, each discount's sentence, and Pay closed", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone, tooBig)),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);

    await payCash(el);
    await flush(el);

    expect(sheet(el), "the sheet").not.toBeNull();
    expect(sentences(el)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
      "The €10.00 off the bill is more than its dishes cost (€7.80).",
    ]);
    expect(dialog(el)).toBeNull();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("explains in Galician why the set-menu discount no longer applies", async () => {
    const api = tableApi({ previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    setLocale("gl-ES");

    await payCash(el);

    expect(sentences(el)[0]).toContain(
      `O desconto do ${formatPercent(50, "gl-ES")} sobre Set lunch xa non se aplica`,
    );
  });

  it("a hand-keyed card completing the bill: the preview's refusal opens the sheet before staff are sent to the outside machine", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn(
        async (_billId: string, request: { kind: string; method: string }) => {
          if (request.kind === "contribution" && request.method === "card") throw refused(menuGone);
          return cash("120.00", "0.00");
        },
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);

    await openPay(el);
    await inPay(el, [
      () => choosePayWay(el, "contribution"),
      () => type(el, "amount", "120"),
      () => reviewAmount(el),
    ]);

    await expect.poll(() => sheet(el)).not.toBeNull();
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({ amount: "120", method: "card" }),
      expect.anything(),
    );
    expect(sentences(el)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    ]);
    expect(dialog(el), "the outside-machine step").toBeNull();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("Pay for items: the sheet", async () => {
    const api = tableApi({ previewItemPayment: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 4);
    await flush(el);

    expect(api.previewItemPayment).toHaveBeenCalled();
    expect(sentences(el)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    ]);
    expect(api.payForItems).not.toHaveBeenCalled();
  });

  it("the counter's Pay: the sheet", async () => {
    const { api, el, id } = await counterPay([], {
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone)),
    });

    expect(api.previewBillPayment).toHaveBeenCalledWith(id, expect.anything(), expect.anything());
    expect(dialog(el)).toBeNull();

    expect(sentences(el)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    ]);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  describe("where the sheet opens", () => {
    afterEach(resetPage);

    const needsApprover = {
      listApprovers: vi.fn().mockResolvedValue([{ personId: "p-m", displayName: "Martha" }]),
      removeDiscount: vi.fn().mockRejectedValue({
        code: "adjustment.approval_required",
        approval: "limit",
        discounts: [{ discountId: "d-50", reasonId: "r-complaint", takes: "50.00", over: "20.00" }],
      }),
    };
    const raised = {
      table: async () => {
        const api = tableApi({
          ...needsApprover,
          previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone, tooBig)),
        });
        const { el } = await mountWidget<TillApp>("till-app", { api });
        await openTable(el);
        await payCash(el);
        return el;
      },
      counter: async () => {
        const previewBillPayment = vi.fn().mockRejectedValue(refused(menuGone));
        return (await counterPay([heldMenu], { ...needsApprover, previewBillPayment })).el;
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

    const approver = (el: TillApp) =>
      el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>("[data-discount-approval]")!;

    it.each(surfaces)(
      "with the approver's PIN inside a wide %s's order column too, and follows it",
      async (surface) => {
        await pageAt(1280, 800);
        const el = await raised[surface]();
        inSheet(el, "[data-check-remove]")[0]!.click();
        await flush(el, 6);
        expectPinInOrderColumn(el, approver(el));

        await pageAt(1024, 768);
        await frames(3);
        expectPinInOrderColumn(el, approver(el));
      },
    );

    it("with the approver's PIN back in the middle of the screen once it is not for the order column", async () => {
      await pageAt(1024, 768);
      const el = await raised.table();
      inSheet(el, "[data-check-remove]")[0]!.click();
      await flush(el, 6);
      const pin = approver(el);
      expectPinInOrderColumn(el, pin);

      pin.inOrderColumn = false;
      await pin.updateComplete;
      await pin.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
      expectPinInMiddle(pin);
    });

    it.each(surfaces)(
      "with the approver's PIN still in the %s's order column when a swipe begun before it opened closes the sheet under it",
      async (surface) => {
        await pageAt(1024, 768);
        let answer!: (approvers: object[]) => void;
        needsApprover.listApprovers.mockReturnValueOnce(
          new Promise((resolve) => (answer = resolve)),
        );
        const el = await raised[surface]();
        inSheet(el, "[data-check-remove]")[0]!.click();
        await flush(el, 6);
        expect(approver(el)).toBeNull();

        const grip = inSheet(el, "wt-step-sheet")[0]!.shadowRoot!.querySelector(".handle")!;
        const { left, top } = grip.getBoundingClientRect();
        const pointer = (type: string, target: EventTarget, down: number) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              composed: true,
              pointerId: 7,
              pointerType: "touch",
              clientX: left,
              clientY: top + down,
            }),
          );
        pointer("pointerdown", grip, 0);
        pointer("pointermove", grip, 40);
        answer([{ personId: "p-m", displayName: "Martha" }]);
        await vi.waitFor(() => expect(approver(el)).not.toBeNull());
        await flush(el, 6);
        const pin = approver(el);
        expectPinInOrderColumn(el, pin);

        pointer("pointermove", window, 90);
        pointer("pointerup", window, 90);
        await vi.waitFor(() => expect(sheet(el)).toBeNull());
        await flush(el, 6);
        expect(approver(el)).toBe(pin);
        expectPinInOrderColumn(el, pin);
      },
    );

    it.each(surfaces)(
      "with the approver's PIN in the middle of a phone, upright and sideways, from the %s",
      async (surface) => {
        await pageAt(390, 844);
        const el = await raised[surface]();
        inSheet(el, "[data-check-remove]")[0]!.click();
        await flush(el, 6);
        expectPinInMiddle(approver(el));

        await pageAt(844, 390);
        await frames(3);
        expectPinInMiddle(approver(el));
      },
    );
  });

  it("any other refusal keeps its own words in the pay window", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn().mockRejectedValue({ code: "bill.paid", status: 409 }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);

    await payCash(el);
    await flush(el);

    expect(sheet(el)).toBeNull();
    expect(dialog(el)).not.toBeNull();
  });
});

describe("answering the sheet", () => {
  it("Remove it sends the discount's id with the bill's revision; with none left the sheet closes, the bar says what went, and Pay again goes through", async () => {
    const previewBillPayment = vi
      .fn()
      .mockRejectedValueOnce(refused(menuGone))
      .mockResolvedValue(cash("120.00", "0.00"));
    const api = tableApi({
      previewBillPayment,
      removeDiscount: vi.fn().mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "120.00", tendered: "120.00", change: "0.00" },
            { received: "120.00", outstanding: "0.00" },
          ),
        ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await payCash(el);
    await flush(el);

    inSheet(el, "[data-check-remove]")[0]!.click();
    await flush(el, 6);

    expect(api.removeDiscount).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      "d-50",
      {
        expectedRevision: 0,
        expectedEdit: expect.objectContaining({ billId: "wo-4" }),
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(sheet(el)).toBeNull();
    await bar(el).updateComplete;
    expect(said(bar(el))).toBe("50% off the Set lunch removed");

    await payCash(el);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
  });

  it("a refused Remove it says why inside the sheet, beside that discount, not in the bill's banner behind it; the sheet shows the bill as read again", async () => {
    let refusedOnce = false;
    const api = tableApi({
      getPartyBills: vi.fn(async () => [
        billOf({
          discounts: [heldMenu, refusedOnce ? { ...heldTooBig, takes: "6.00" } : heldTooBig],
        }),
      ]),
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone, tooBig)),
      removeDiscount: vi.fn(async () => {
        refusedOnce = true;
        throw { code: "working_order.out_of_date", status: 409 };
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await payCash(el);
    await flush(el);
    expect(sentences(el)[1]).toBe("The €10.00 off the bill is more than its dishes cost (€7.80).");

    inSheet(el, '[data-discount-check="d-50"] [data-check-remove]')[0]!.click();
    await flush(el, 6);
    await sheet(el)!.updateComplete;

    expect(api.removeDiscount).toHaveBeenCalledOnce();
    const refusals = inSheet(el, "[data-check-refusal]");
    expect(refusals.map((node) => node.textContent!.trim())).toEqual([
      codeMessage("working_order.out_of_date"),
    ]);
    expect(refusals[0]!.closest("[data-discount-check]")!.getAttribute("data-discount-check")).toBe(
      "d-50",
    );
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
    expect(sentences(el)[1]).toBe("The €10.00 off the bill is more than its dishes cost (€6.00).");
  });

  it("signing out closes the sheet, and the next person's bill shows no sheet", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn(),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await payCash(el);
    await flush(el);
    expect(sheet(el)).not.toBeNull();

    emit(tableOrder(el), "logout");
    await flush(el, 6);

    expect(sheet(el), "no sheet over the sign-in").toBeNull();
    await openTable(el, [], "p2");
    expect(sheet(el)).toBeNull();
    expect(api.removeDiscount).not.toHaveBeenCalled();
  });

  it("leaving the bill closes the sheet, and coming back to it shows no sheet", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone)),
      removeDiscount: vi.fn(),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await payCash(el);
    await flush(el);
    expect(sheet(el)).not.toBeNull();

    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el, 6);

    expect(sheet(el), "no sheet over the floor").toBeNull();
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect(sheet(el)).toBeNull();
    expect(api.removeDiscount).not.toHaveBeenCalled();
  });

  it("Back to the bill closes the sheet and sends nothing", async () => {
    const api = tableApi({
      previewBillPayment: vi.fn().mockRejectedValue(refused(menuGone)),
      listAdjustmentReasons: vi.fn(),
      removeDiscount: vi.fn(),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await payCash(el);
    await flush(el);

    inSheet(el, "[data-check-back]")[0]!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await flush(el);

    expect(api.removeDiscount).not.toHaveBeenCalled();
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
  });

  describe("Give a different discount opens the Discount sheet and its save sends replacesDiscountId", () => {
    const reasons = [
      {
        id: "r-1",
        name: "Regular",
        kind: "comp",
        actions: ["comp", "discount_percent", "discount_amount"],
        noteRequired: false,
        maxPercentBp: null,
        maxAmount: null,
      },
    ];

    async function giveDifferent(asked: object, discountId: string) {
      const api = tableApi({
        previewBillPayment: vi.fn().mockRejectedValue(refused(asked)),
        listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
        previewAdjustment: vi.fn().mockResolvedValue({
          reduction: "12.00",
          nominalValue: "12.00",
          billTotal: { before: "120.00", after: "108.00" },
          needsApproval: null,
          lines: [],
        }),
        applyAdjustment: vi.fn().mockResolvedValue({
          adjustmentIds: ["a-1"],
          revision: 1,
          party: { id: "v1", revision: 4 },
        }),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      await payCash(el);
      await flush(el);
      const replace = inSheet(el, `[data-discount-check="${discountId}"] [data-check-replace]`)[0]!;
      replace.focus();
      replace.click();
      await flush(el);
      const comp = el.shadowRoot!.querySelector<TillDiscountSheet>("till-discount-sheet");
      return { api, el, comp };
    }

    async function save(el: TillApp, comp: TillDiscountSheet): Promise<void> {
      emit(comp, "adjust-preview", {
        action: "discount_percent",
        percentBp: 1000,
        reasonId: "r-1",
        note: null,
      });
      await flush(el);
      emit(comp, "adjust-confirm");
      await flush(el, 6);
    }

    /** A second €5.00 off the Counter order's bill, refused with the first. */
    const heldFive: PendingDiscountView = { ...heldTooBig, id: "d-five", amount: "5.00" };
    const tooBigFive = { ...tooBig, discountId: "d-five", amount: "5.00" };

    /** An open Counter order whose Pay is refused over `asked`, held as `held`, and over `others`;
     * then Give a different discount on `asked`. */
    async function counterGiveDifferent(
      others: PendingDiscountView[] = [],
      { asked = tooBig, held = heldTooBig }: { asked?: object; held?: PendingDiscountView } = {},
    ) {
      const { api, el, id } = await counterPay([held, ...others], {
        previewBillPayment: vi
          .fn()
          .mockRejectedValue(
            refused(asked, ...others.map((one) => (one.id === "d-five" ? tooBigFive : one))),
          ),
        listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
        previewAdjustment: vi.fn().mockResolvedValue({
          reduction: "3.00",
          nominalValue: "3.00",
          billTotal: { before: "30.00", after: "27.00" },
          needsApproval: null,
          lines: [],
        }),
        applyAdjustment: vi.fn().mockResolvedValue({
          adjustmentIds: ["a-1"],
          revision: 1,
          party: { id: "v1", revision: 4 },
        }),
      });
      const replace = () =>
        inSheet(el, `[data-discount-check="${held.id}"] [data-check-replace]`)[0]!;
      replace().focus();
      replace().click();
      await flush(el);
      const comp = el.shadowRoot!.querySelector<TillDiscountSheet>("till-discount-sheet");
      return { api, el, comp, id, replace };
    }

    it("on the bill", async () => {
      const { api, el, comp } = await giveDifferent(tooBig, "d-eur");

      expect(comp, "the Discount sheet").not.toBeNull();
      expect(comp!.target).toMatchObject({ lineId: null, total: "120.00" });
      expect(comp!.target!.name, "named as the bill ⋮ names it").toBe("4 · Bill 1");
      expect(comp!.backLabel).toBe("");
      expect(comp!.anchor).toBeNull();
      expect(sheet(el), "the check waits behind the Discount sheet").toBeNull();
      await save(el, comp!);

      expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        expect.objectContaining({ lineId: null, replacesDiscountId: "d-eur" }),
        expect.anything(),
      );
      expect(sheet(el)).toBeNull();
    });

    it.each([
      ["the bill", tooBig, "d-eur", null],
      ["a set menu", menuGone, "d-50", "line-1"],
    ])(
      "previews the discount on %s as replacing the one asked about",
      async (_, asked, id, lineId) => {
        const { api, el, comp } = await giveDifferent(asked, id);
        emit(comp!, "adjust-preview", {
          action: "discount_percent",
          percentBp: 1500,
          reasonId: "r-1",
          note: null,
        });
        await flush(el);

        expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith(
          "wo-4",
          expect.objectContaining({ lineId, replacesDiscountId: id }),
        );
      },
    );

    it("says at the PIN step which held discount it takes past its limit and by how much", async () => {
      const { api, el, comp } = await giveDifferent(tooBig, "d-eur");
      Object.assign(api, {
        listApprovers: vi.fn().mockResolvedValue([{ personId: "p-m", displayName: "Martha" }]),
      });
      vi.mocked(api.previewAdjustment).mockResolvedValue({
        reduction: "1.00",
        nominalValue: "120.00",
        billTotal: { before: "60.00", after: "59.00" },
        needsApproval: {
          by: "limit",
          permission: "adjustment.approve",
          limit: { kind: "reason", amount: null, percentBp: null },
        },
        lines: [],
        pastLimits: {
          discounts: [{ discountId: "d-50", reasonId: "r-1", takes: "49.50", over: "19.50" }],
        },
      });
      const words = "With this discount, Regular discounts take €49.50, €19.50 over its limit.";

      emit(comp!, "adjust-preview", {
        action: "discount_percent",
        percentBp: 100,
        reasonId: "r-1",
        note: null,
      });
      await flush(el);
      emit(comp!, "adjust-confirm");
      await flush(el, 6);
      const step = approvalIn(el);

      expect(step?.reason).toBe(words);
    });

    it("says in the Discount sheet which of the set menu's discounts the new one replaces", async () => {
      const { api, el, comp } = await giveDifferent(menuGone, "d-50");
      vi.mocked(api.previewAdjustment).mockResolvedValue({
        reduction: "12.00",
        nominalValue: "12.00",
        billTotal: { before: "120.00", after: "108.00" },
        needsApproval: null,
        lines: [],
        replaces: { action: "discount_percent", percentBp: 5000, amount: "7.00" },
      });
      await comp!.updateComplete;
      comp!.shadowRoot!.querySelector<HTMLElement>('[data-reason="r-1"]')!.click();
      await flush(el, 6);
      await vi.waitFor(() =>
        expect(
          comp!.shadowRoot!.querySelector("[data-discount-fact]")?.textContent?.trim(),
        ).toContain("This replaces the set menu's 50% (−\u2060€7.00)."),
      );
      expect(api.previewAdjustment).toHaveBeenCalledOnce();
      expect(api.applyAdjustment).not.toHaveBeenCalled();
    });

    it.each([
      [
        "Escape",
        async () => {
          await userEvent.keyboard("{Escape}");
        },
      ],
      [
        "a tap beside it",
        async (comp: TillDiscountSheet) => {
          const step = comp.shadowRoot!.querySelector("wt-step-sheet")!;
          const layer = step.shadowRoot!.querySelector<HTMLElement>('[part="layer"]')!;
          await userEvent.click(layer, { position: { x: 4, y: 4 } });
        },
      ],
    ])(
      "closes on %s, saving nothing, and the check opens again with focus on the Give a different discount used",
      async (_, dismiss) => {
        const { api, el, comp } = await giveDifferent(tooBig, "d-eur");
        await comp!.updateComplete;
        await dismiss(comp!);
        await flush(el, 6);

        expect(el.shadowRoot!.querySelector("till-discount-sheet")).toBeNull();
        expect(api.applyAdjustment).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
        expect(sentences(el)).toHaveLength(1);
        const replace = () => inSheet(el, '[data-discount-check="d-eur"] [data-check-replace]')[0]!;
        await vi.waitFor(() =>
          expect(
            composedContains(replace(), deepActiveElement()),
            "the reopened Give a different discount has focus",
          ).toBe(true),
        );
      },
    );

    it("on a dish", async () => {
      const { api, el, comp } = await giveDifferent(onDish, "d-dish");

      expect(comp!.target).toMatchObject({ lineId: "line-2", name: chuleton.name });
      await save(el, comp!);

      expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        expect.objectContaining({ lineId: "line-2", replacesDiscountId: "d-dish" }),
        expect.anything(),
      );
    });

    it("on a set menu", async () => {
      const { api, el, comp } = await giveDifferent(menuGone, "d-50");

      expect(comp!.target).toMatchObject({ lineId: "line-1", name: "Paella" });
      await save(el, comp!);

      expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        expect.objectContaining({ lineId: "line-1", replacesDiscountId: "d-50" }),
        expect.anything(),
      );
    });

    it("on an open Counter order: the Discount sheet, from the bottom with no Back, with replacesDiscountId in the preview and the save", async () => {
      const { api, el, comp, id } = await counterGiveDifferent();

      expect(comp, "the Discount sheet").not.toBeNull();
      expect(comp!.target).toMatchObject({ lineId: null });
      expect(comp!.anchor).toBeNull();
      expect(comp!.backLabel).toBe("");
      await save(el, comp!);

      expect(api.previewAdjustment).toHaveBeenCalledExactlyOnceWith(
        id,
        expect.objectContaining({ lineId: null, replacesDiscountId: "d-eur" }),
      );
      expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
        id,
        expect.objectContaining({ lineId: null, replacesDiscountId: "d-eur" }),
        expect.anything(),
      );
    });

    it("on an open Counter order's dish: the Discount sheet from the bottom, not beside the dish's basket row", async () => {
      const heldOnLunch: PendingDiscountView = {
        ...heldOnDish,
        target: { kind: "line", lineId: "dish-1" },
        lines: [{ lineId: "dish-1", takes: "2.00" }],
      };
      const onLunch = { ...onDish, on: { kind: "dish", targetName: "Lunch" } };
      const { api, el, comp, id } = await counterGiveDifferent([], {
        asked: onLunch,
        held: heldOnLunch,
      });

      expect(comp, "the Discount sheet").not.toBeNull();
      expect(comp!.target).toMatchObject({ lineId: "dish-1" });
      expect(comp!.anchor).toBeNull();
      expect(comp!.clear).toBeNull();
      await save(el, comp!);

      expect(api.applyAdjustment).toHaveBeenCalledExactlyOnceWith(
        id,
        expect.objectContaining({ lineId: "dish-1", replacesDiscountId: "d-dish" }),
        expect.anything(),
      );
    });

    it("on an open Counter order, a saved Give a different discount leaves the check open on the discount left, with focus in it", async () => {
      const { api, el, comp } = await counterGiveDifferent([heldFive]);
      expect(comp, "the Discount sheet").not.toBeNull();
      let listed!: (rows: unknown[]) => void;
      vi.mocked(api.listWorkingOrders).mockReturnValue(
        new Promise((resolve) => (listed = resolve)) as never,
      );
      await save(el, comp!);
      expect(api.applyAdjustment).toHaveBeenCalledOnce();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-discount-sheet")).toBeNull(),
      );
      await flush(el, 8);
      await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
      expect(inSheet(el, "[data-discount-check]").map((row) => row.dataset.discountCheck)).toEqual([
        "d-five",
      ]);
      await vi.waitFor(() =>
        expect(composedContains(sheet(el)!, deepActiveElement()), "focus in the check").toBe(true),
      );
      listed([]);
      await flush(el, 8);
      expect(composedContains(sheet(el)!, deepActiveElement()), "focus in the check").toBe(true);
    });

    it.each([
      [
        "Escape",
        async () => {
          await userEvent.keyboard("{Escape}");
        },
      ],
      [
        "a tap beside it",
        async (comp: TillDiscountSheet) => {
          const step = comp.shadowRoot!.querySelector("wt-step-sheet")!;
          const layer = step.shadowRoot!.querySelector<HTMLElement>('[part="layer"]')!;
          await userEvent.click(layer, { position: { x: 4, y: 4 } });
        },
      ],
    ])(
      "on an open Counter order, closes on %s, saving nothing, and the check opens again with focus on the Give a different discount used",
      async (_, dismiss) => {
        const { api, el, comp, replace } = await counterGiveDifferent();
        expect(comp, "the Discount sheet").not.toBeNull();
        await comp!.updateComplete;
        await dismiss(comp!);
        await flush(el, 6);

        expect(el.shadowRoot!.querySelector("till-discount-sheet")).toBeNull();
        expect(api.applyAdjustment).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
        expect(sentences(el)).toHaveLength(1);
        await vi.waitFor(() =>
          expect(
            composedContains(replace(), deepActiveElement()),
            "the reopened Give a different discount has focus",
          ).toBe(true),
        );
      },
    );
  });
});
