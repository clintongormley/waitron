import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { TillApp } from "./till-app.js";
import {
  adjustmentStubs,
  cancelReason,
  cleanupWidgets,
  mountWidget,
} from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CapabilityFlag } from "./layout.js";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { CurrentOrders } from "./api/kitchen-api.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { menu } from "../test/allergy-app-fixture.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";
import type { TillDeferredCloseDialog } from "./widgets/deferred-close-dialog.js";
import type { TillUnpaidDepartureDialog } from "./widgets/unpaid-departure-dialog.js";
import {
  balanceOf,
  bill120,
  billOf,
  emit,
  flush,
  line,
  lock,
  openDialog,
  openTable,
  press,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  till,
} from "../test/bill-pay-app.js";

import {
  menuGone,
  refused,
  heldMenu,
  sheet,
  inSheet,
  sentences,
  bar,
} from "./till-app-discounts.test-helpers.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const menuGoneSaid =
  "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.";
const noOrders: CurrentOrders = {
  revision: 3,
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  reminder: null,
  groups: [],
  ungrouped: [],
};

const heading = (el: TillApp) => inSheet(el, "[data-check-heading]")[0]?.textContent?.trim();
const back = (el: TillApp) => inSheet(el, "[data-check-back]")[0]?.textContent?.trim();
const banner = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>(".error");

function api(over: Record<string, unknown> = {}) {
  return stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    getPartyBills: vi.fn().mockResolvedValue([billOf({ discounts: [heldMenu] })]),
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    readCurrentOrders: vi.fn().mockResolvedValue(noOrders),
    ...over,
  });
}

describe("Print the bill, unpaid departure and the deferred close ask Check the discount", () => {
  it("Print the bill: the sheet with each discount's sentence, not the refusal's words", async () => {
    const stub = api({ endMeal: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el, ["payment.take"]);

    emit(tableOrder(el), "end-meal", { workingOrderId: "wo-4" });
    await flush(el, 6);

    expect(stub.endMeal).toHaveBeenCalledOnce();
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(heading(el)).toBe("Check the discount");
    expect(back(el)).toBe("Back to the bill");
    expect(banner(el)?.textContent ?? "").not.toContain(t("meal_end.refused"));
  });

  it("unpaid departure: the window closes for the sheet", async () => {
    const stub = api({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      recordUnpaidDeparture: vi.fn().mockRejectedValue(refused(menuGone)),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    emit(tableOrder(el), "finish-table", {});
    await flush(el);
    emit(tableOrder(el), "record-unpaid-departure", { workingOrderId: "wo-4" });
    await flush(el);
    const departure = () =>
      el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>("till-unpaid-departure-dialog");
    const input = departure()!
      .shadowRoot!.querySelector('wt-input[name="reason"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = "Ran off";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);

    departure()!.shadowRoot!.querySelector<HTMLElement>("[data-departure-confirm]")!.click();
    await flush(el, 6);

    expect(stub.recordUnpaidDeparture).toHaveBeenCalledOnce();
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(departure()).toBeNull();
  });

  it("the deferred close: the window closes for the sheet", async () => {
    const stub = api({ closeDeferred: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, "[data-pay-deferred]");
    const closing = () =>
      el.shadowRoot!.querySelector<TillDeferredCloseDialog>("till-deferred-close-dialog");
    expect(closing()?.open).toBe(true);

    closing()!.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-confirm]")!.click();
    await flush(el, 8);

    expect(stub.closeDeferred).toHaveBeenCalledOnce();
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(closing()).toBeNull();
  });
});

describe("other requests refused because a discount no longer applies say what was not done", () => {
  it("a blocked move names the discount and offers Back to Move dishes", async () => {
    const stub = api({ moveDishes: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);

    const review = vi.fn();
    emit(tableOrder(el), "move-dishes", { lineIds: ["line-1"], toBillId: null, review });
    await flush(el, 6);

    expect(stub.moveDishes).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Move blocked by a discount");
    expect(back(el)).toBe("Back to Move dishes");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
    expect(review, "the form stays closed while the sheet asks").not.toHaveBeenCalled();
    const reads = vi.mocked(stub.getPartyBills).mock.calls.length;

    inSheet(el, "[data-check-back]")[0]!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await flush(el, 6);

    expect(vi.mocked(stub.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
    expect(review, "Back to Move dishes brings the form back").toHaveBeenCalledOnce();
  });

  it("a blocked cancellation counts the discounts, closes the Cancel sheet and offers Back to the bill", async () => {
    const stub = api({
      getCancellation: vi.fn().mockResolvedValue(consent()),
      cancelItem: vi.fn().mockRejectedValue(refused(menuGone, { ...menuGone, discountId: "d-2" })),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);

    emit(cancelWindow(el)!, "cancel-item-choice", offBill());
    await flush(el, 6);

    expect(stub.cancelItem).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Cancellation blocked by 2 discounts");
    expect(back(el)).toBe("Back to the bill");
    expect(cancelWindow(el)).toBeNull();
  });
});

describe("a sent dish's change refused because a discount no longer applies", () => {
  const changeLine = (el: TillApp) =>
    emit(tableOrder(el), "change-line", {
      lineNo: 1,
      lineName: "Paella",
      patch: { quantity: "1" },
      revision: 0,
    });

  it("asks Check the discount, saying the dish was not changed, and goes Back to the bill", async () => {
    const stub = api({ updateOrderLine: vi.fn().mockRejectedValue(refused(menuGone)) });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);

    changeLine(el);
    await flush(el, 6);

    expect(stub.updateOrderLine).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Change blocked by a discount");
    expect(back(el)).toBe("Back to the bill");
    expect(sentences(el)).toEqual([menuGoneSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(
      codeMessage("adjustment.no_longer_applies"),
    );
  });

  it("a refusal about a bill other than the one shown says the code's own words, with no sheet", async () => {
    const stub = api({
      updateOrderLine: vi
        .fn()
        .mockRejectedValue({ ...refused(menuGone), workingOrderId: "wo-elsewhere" }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);

    changeLine(el);
    await flush(el, 6);

    expect(sheet(el)).toBeNull();
    expect(banner(el)?.textContent ?? "").toContain(codeMessage("adjustment.no_longer_applies"));
  });
});

function consent(): CancellationRead {
  return {
    billId: "wo-4",
    revision: 3,
    billRevision: 6,
    context: {
      billStatus: "open",
      stage: "started",
      components: [
        {
          id: "kitchen-1",
          lineId: "line-1",
          state: "preparing",
          firedAt: "2026-10-17T10:00:00Z",
          requestedAt: null,
          stationId: "station-1",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };
}
const offBill = () => ({
  lineId: "line-1",
  quantity: "1",
  outcome: "remove_charge",
  consent: consent(),
  reasonId: "r-mistake",
  note: "Wrong dish",
});
const cancelWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet");
async function openCancel(el: TillApp): Promise<void> {
  emit(tableOrder(el), "cancel-item", { lineId: "line-1" });
  await flush(el);
}

describe("dt-e 1: a cancel that would leave the bill below what has been paid offers Remove in place", () => {
  const fiveOff: PendingDiscountView = {
    ...heldMenu,
    id: "d-5",
    target: { kind: "bill" },
    action: "discount_amount",
    percentBp: null,
    amount: "5.00",
    takes: "5.00",
    holds: "yes",
  };
  const belowPaid = (discounts?: object[]) => ({
    code: "bill.received_exceeds_total",
    status: 409,
    workingOrderId: "wo-4",
    excess: "2.00",
    ...(discounts === undefined ? {} : { discounts }),
  });
  const listed = {
    discountId: "d-5",
    on: { kind: "bill", targetName: null },
    action: "discount_amount",
    percentBp: null,
    amount: "5.00",
  };
  const removals = (el: TillApp) => [
    ...cancelWindow(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
      "[data-cancel-discount-remove]",
    ),
  ];
  const problem = (el: TillApp) =>
    cancelWindow(el)!.shadowRoot!.querySelector("[data-cancel-below-paid]")?.textContent?.trim();
  const formError = (el: TillApp) =>
    cancelWindow(el)!.shadowRoot!.querySelector("wt-step-sheet")!.message;

  function partPaidApi(over: Record<string, unknown> = {}) {
    let removed = false;
    return stubApi({
      getPartyBills: vi.fn(async () => [
        billOf({
          total: removed ? "20.00" : "15.00",
          outstanding: removed ? "15.00" : "10.00",
          hasPayments: true,
          discounts: removed ? [] : [fiveOff],
        }),
      ]),
      getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
      getCancellation: vi.fn(async () =>
        removed ? { ...consent(), revision: 4, billRevision: 7 } : consent(),
      ),
      removeDiscount: vi.fn(async () => {
        removed = true;
        return { revision: 7, party: { id: "v1", revision: 4 } };
      }),
      ...over,
    });
  }

  it("states the problem with what has been paid, and Remove the €5.00 off sends the discount's id and the bill's revision, then goes; the next press cancels at the bill's and table's new revisions", async () => {
    const cancelItem = vi
      .fn()
      .mockRejectedValueOnce(belowPaid([listed]))
      .mockResolvedValue({ revision: 2 });
    const stub = partPaidApi({ cancelItem });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);
    emit(cancelWindow(el)!, "cancel-item-choice", offBill());
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    expect(problem(el)).toBe("Cancelling this leaves the bill below the €5.00 already paid.");
    expect(formError(el)).toBe("");
    const [remove] = removals(el);
    expect(remove!.textContent!.trim()).toBe("Remove the €5.00 off");
    expect(remove!.getAttribute("aria-label")).toBe("Remove the €5.00 off the bill");

    remove!.click();
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    expect(stub.removeDiscount).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      "d-5",
      {
        expectedRevision: 0,
        expectedEdit: expect.objectContaining({ billId: "wo-4" }),
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(removals(el)).toEqual([]);
    expect(problem(el)).toBeUndefined();
    expect(bar(el).open).toBe(true);
    expect(bar(el).message).toBe("€5.00 off the bill removed");

    await cancelWindow(el)!.updateComplete;
    emit(cancelWindow(el)!, "cancel-item-choice", {
      ...offBill(),
      consent: structuredClone(cancelWindow(el)!.consent!),
    });
    await flush(el, 6);
    expect(cancelItem).toHaveBeenCalledTimes(2);
    const sent = cancelItem.mock.calls.map(([, , body]) => [
      body.expectedBillRevision,
      body.expectedPartyRevision,
    ]);
    expect(sent).toEqual([
      [6, 3],
      [7, 4],
    ]);
  });

  it("a refused Remove says why inside the Cancel sheet, not in the bill's banner behind it", async () => {
    const stub = partPaidApi({
      cancelItem: vi.fn().mockRejectedValue(belowPaid([listed])),
      removeDiscount: vi.fn().mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);
    emit(cancelWindow(el)!, "cancel-item-choice", offBill());
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    removals(el)[0]!.click();
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    expect(stub.removeDiscount).toHaveBeenCalledOnce();
    expect(formError(el)).toBe(codeMessage("working_order.out_of_date"));
    expect(banner(el)).toBeNull();
  });

  it("a Remove that goes through after a refused one takes the refusal away, even when the cancellation cannot be read again", async () => {
    let readsFail = false;
    const stub = partPaidApi({
      cancelItem: vi.fn().mockRejectedValue(belowPaid([listed])),
      removeDiscount: vi
        .fn()
        .mockRejectedValueOnce({ code: "working_order.out_of_date", status: 409 })
        .mockResolvedValue({ revision: 7, party: { id: "v1", revision: 4 } }),
      getCancellation: vi.fn(async () => {
        if (readsFail) throw new TypeError("Failed to fetch");
        return consent();
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);
    emit(cancelWindow(el)!, "cancel-item-choice", offBill());
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;
    removals(el)[0]!.click();
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;
    expect(formError(el)).toBe(codeMessage("working_order.out_of_date"));

    readsFail = true;
    removals(el)[0]!.click();
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    expect(stub.removeDiscount).toHaveBeenCalledTimes(2);
    expect(bar(el).message).toBe("€5.00 off the bill removed");
    expect(formError(el), "the earlier refusal is gone").toBe("");
  });

  it("without a list of discounts, today's words stay", async () => {
    const stub = partPaidApi({ cancelItem: vi.fn().mockRejectedValue(belowPaid()) });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);
    emit(cancelWindow(el)!, "cancel-item-choice", offBill());
    await flush(el, 6);
    await cancelWindow(el)!.updateComplete;

    expect(formError(el)).toBe(codeMessage("bill.received_exceeds_total"));
    expect(removals(el)).toEqual([]);
    expect(problem(el)).toBeUndefined();
  });

  it("Started, don't charge refused from Why? states the problem and offers Remove on Why?", async () => {
    const stub = partPaidApi({
      ...adjustmentStubs(),
      previewAdjustment: vi.fn().mockRejectedValue(belowPaid([listed])),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api: stub });
    await openTable(el);
    await openCancel(el);
    const tap = async (selector: string) => {
      await cancelWindow(el)!.updateComplete;
      cancelWindow(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
      await flush(el, 6);
      await cancelWindow(el)!.updateComplete;
    };
    await tap('[data-answer="cancel.started_no_charge"]');
    await tap(`[data-reason="${cancelReason.id}"]`);

    expect(stub.previewAdjustment).toHaveBeenCalledOnce();
    expect(cancelWindow(el)!.shadowRoot!.querySelector("wt-step-sheet")!.heading).toBe(
      t("cancel.why"),
    );
    expect(problem(el)).toBe("Cancelling this leaves the bill below the €5.00 already paid.");
    expect(removals(el).map((remove) => remove.textContent!.trim())).toEqual([
      "Remove the €5.00 off",
    ]);
  });
});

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

it("a blocked comp names the existing discount and closes the Discount sheet", async () => {
  const stub = api({
    listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    previewAdjustment: vi.fn().mockRejectedValue(refused(menuGone)),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api: stub });
  await openTable(el);
  emit(tableOrder(el), "adjust", {
    kind: "comp",
    target: { lineId: "line-1", name: "Paella", quantity: "1", total: "40.00", unitTotal: "40.00" },
  });
  await flush(el);
  const comp = () => el.shadowRoot!.querySelector("till-discount-sheet");
  expect(el.shadowRoot!.querySelector("till-adjustment-dialog")).toBeNull();
  expect(comp()).not.toBeNull();

  emit(comp()!, "adjust-preview", { action: "comp", reasonId: "r-1", note: null });
  await flush(el, 6);

  expect(stub.previewAdjustment).toHaveBeenCalledOnce();
  expect(heading(el)).toBe("Discount blocked by an existing discount");
  expect(back(el)).toBe("Back to the bill");
  expect(sentences(el)).toEqual([menuGoneSaid]);
  expect(comp()).toBeNull();
});

const tenCut = {
  discountId: "d-10",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
};

/** A placed Counter order holding 10% off, at the counter's collect stage. */
async function placedCounter(over: Record<string, unknown> = {}) {
  const heldTen: PendingDiscountView = {
    ...heldMenu,
    id: "d-10",
    target: { kind: "bill" },
    percentBp: 1000,
    takes: "1.20",
    holds: "cut_down",
  };
  const placed = {
    zoneId: null,
    kitchenNote: { scope: { workingOrderId: "wo-42" }, note: null, revision: 0, ownerRevision: 2 },
    id: "wo-42",
    orderNumber: 42,
    label: null,
    revision: 2,
    expectedEdit: null,
    total: "10.80",
    discounts: [heldTen],
    lines: [
      {
        workingOrderLineId: "l-beer",
        menuItemId: "offer-beer",
        productId: "product-offer-beer",
        quantity: "1.000",
      },
    ],
  };
  const sentAt = "2026-11-29T21:38:00.000Z";
  const offered = menu("v1", { Beer: "12.00" });
  const stub = stubApi({
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offered),
    listZoneOffers: vi.fn().mockResolvedValue(offered),
    retrievePlacedOrder: vi.fn().mockResolvedValue(placed),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 2,
      lines: [
        line({
          id: "l-beer",
          lineNo: 1,
          name: "Beer",
          unitPriceGross: "12.00",
          sentAt,
          firedAt: sentAt,
        }),
      ],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: "wo-42", total: "10.80", outstanding: "10.80" }),
      ),
    previewBillPayment: vi.fn().mockRejectedValue(refused(tenCut)),
    listAdjustmentReasons: vi.fn().mockResolvedValue(reasons),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api: stub });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "pay-waiting-order", { id: "wo-42" });
  await flush(el, 6);
  expect(counter.stage).toBe("collect");
  return { el, stub, counter };
}

const tenCutSaid = "The 10% off the bill is more than its dishes cost (€1.20).";

it("dt-d: on a placed Counter order waiting for payment, Pay refused opens the sheet with Remove it only: the Discount sheet cannot open there", async () => {
  const { el, counter } = await placedCounter();
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await flush(el);

  expect(sentences(el)).toEqual(["The 10% off the bill is more than its dishes cost (€1.20)."]);
  expect(inSheet(el, "[data-check-remove]")).toHaveLength(1);
  expect(inSheet(el, "[data-check-replace]"), "a Discount sheet that cannot open here").toEqual([]);
});

it("on a placed Counter order the sheet says in one line why only Remove it is offered and what to do", async () => {
  const { el, counter } = await placedCounter();
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await flush(el);

  expect(inSheet(el, "[data-check-remove-only]").map((node) => node.textContent?.trim())).toEqual([
    t("discount_check.placed_remove_only"),
  ]);
});

it("a table's sheet, where Give a different discount is offered, has no such line", async () => {
  const stub = api({ endMeal: vi.fn().mockRejectedValue(refused(menuGone)) });
  const { el } = await mountWidget<TillApp>("till-app", { api: stub });
  await openTable(el, ["payment.take"]);
  emit(tableOrder(el), "end-meal", { workingOrderId: "wo-4" });
  await flush(el, 6);

  expect(inSheet(el, "[data-check-replace]")).toHaveLength(1);
  expect(inSheet(el, "[data-check-remove-only]")).toEqual([]);
});

describe("the Counter's Keep as tip, refused because a discount no longer applies", () => {
  const removed = { revision: 3, party: null };
  const tipRefused = () => ({ ...refused(tenCut), workingOrderId: "wo-42" });
  const kept = () => balanceOf({ workingOrderId: "wo-42", total: "10.80", outstanding: "0.00" });
  async function keep(over: Record<string, unknown>) {
    const placed = await placedCounter(over);
    emit(placed.counter, "counter-keep-as-tip", { overpaid: "1.20", tip: "1.20" });
    await flush(placed.el, 6);
    return placed;
  }

  it("asks Check the discount, saying the tip was not kept, not the sale's general words", async () => {
    const { el, stub } = await keep({
      keepOverpaidAsTip: vi.fn().mockRejectedValue(tipRefused()),
    });

    expect(stub.keepOverpaidAsTip).toHaveBeenCalledOnce();
    expect(heading(el)).toBe("Tip not kept because of a discount");
    expect(sentences(el)).toEqual([tenCutSaid]);
    expect(banner(el)?.textContent ?? "").not.toContain(t("sale.error"));
  });

  it("Remove it, then Keep as tip again, sends it; Back sends nothing", async () => {
    const keepOverpaidAsTip = vi
      .fn()
      .mockRejectedValueOnce(tipRefused())
      .mockRejectedValueOnce(tipRefused())
      .mockResolvedValue(kept());
    const { el, stub, counter } = await keep({
      keepOverpaidAsTip,
      removeDiscount: vi.fn().mockResolvedValue(removed),
    });

    inSheet(el, "[data-check-back]")[0]!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(stub.removeDiscount).not.toHaveBeenCalled();

    emit(counter, "counter-keep-as-tip", { overpaid: "1.20", tip: "1.20" });
    await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
    inSheet(el, "[data-check-remove]")[0]!.click();
    await flush(el, 6);
    expect(vi.mocked(stub.removeDiscount).mock.calls[0]!.slice(0, 2)).toEqual(["wo-42", "d-10"]);
    expect(sheet(el)).toBeNull();
    emit(counter, "counter-keep-as-tip", { overpaid: "1.20", tip: "1.20" });
    await flush(el, 6);

    expect(keepOverpaidAsTip).toHaveBeenCalledTimes(3);
  });
});
