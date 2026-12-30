import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { banner, flush } from "../test/party-app-fixture.js";
import { takenDiscount, takenWine } from "../test/taken-off-fixtures.js";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { TabLine } from "./api/kitchen-api.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import {
  box,
  foot,
  ID,
  inOwn,
  openFromBills,
  own,
  resetBox,
  reopenedRow,
  wine as paid,
} from "./till-app-reopen-own-screen.test-helpers.js";
import type { TillBillDiscountRow } from "./widgets/bill-discount-row.js";
import { chooseApprover, typeApproverPin } from "./widgets/approval-step.test-helpers.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type { TillCancelSheet } from "./widgets/cancel-sheet.js";

beforeEach(() => {
  resetBox();
  box.lines = [soup, wine];
});
afterEach(() => vi.useRealTimers());

const soup: TabLine = { ...paid, id: "soup", name: "Soup", unitPriceGross: "40.00" };
const wine: TabLine = { ...paid, lineNo: 2, unitPriceGross: "20.00" };
const reasons = [
  {
    id: "r-entry",
    name: "Entry error",
    kind: "void",
    actions: ["cancel"],
    noteRequired: false,
    maxPercentBp: null,
    maxAmount: null,
  },
];
const consent = (over: Partial<CancellationRead["context"]["components"][number]> = {}) => ({
  billId: ID,
  revision: 3,
  billRevision: 6,
  context: {
    billStatus: "open",
    stage: "started",
    components: [
      {
        id: null,
        lineId: "wine",
        state: null,
        firedAt: null,
        requestedAt: null,
        stationId: null,
        quantity: "1.000",
        kitchenQuantity: null,
        servedQuantity: "1.000",
        cancelledQuantity: "0.000",
        ...over,
      },
    ],
  },
});
function wineOff() {
  box.lines = [soup, { ...wine, unitPriceGross: "0", cancelledQuantity: "1" }];
  box.bill = { total: "40.00", overpaid: "20.00", takenOff: [takenWine] };
  box.balance = { total: "40.00", outstanding: "-20.00", overpaid: "20.00" };
  box.unchanged = false;
}
function wineBack() {
  box.lines = [soup, wine];
  box.bill = {};
  box.balance = {};
  box.unchanged = true;
}
const cancelApi = (over: Record<string, unknown> = {}) => ({
  listAdjustmentReasons: vi.fn(async () => reasons),
  getCancellation: vi.fn(async () => consent()),
  previewAdjustment: vi.fn(async () => ({
    needsApproval: { permission: "adjustment.approve", why: "served" },
    reduction: "20.00",
  })),
  listApprovers: vi.fn(async () => [{ personId: "m-1", displayName: "Ana" }]),
  cancelItem: vi.fn(async () => {
    wineOff();
    return { revision: 7 };
  }),
  ...over,
});
const sheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
const inSheet = (el: TillApp, selector: string) =>
  sheet(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const steps = (el: TillApp) => sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!;
const markers = (el: TillApp) => [
  ...own(el)!.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
];
const putBack = (el: TillApp) =>
  markers(el)
    .map((row) => row.shadowRoot!.querySelector<HTMLElement>("[data-put-back]"))
    .find(Boolean);
const focused = (el: TillApp) => {
  let at: Element | null | undefined = el.shadowRoot!.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
};
async function askWhy(el: TillApp) {
  inOwn(el, '[data-sent-lines~="wine"] [data-sent-row]')!.click();
  await flush(el);
  inOwn(el, '[data-sent-lines~="wine"] [data-sent-line-void]')!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el);
}

const places = ["table", "Counter", "Counter with ticket"];
it.each(places)("%s restores a dish after approval", async (place) => {
  const counter = place !== "table";
  const ticket = place === "Counter with ticket";
  const read = consent(ticket ? { firedAt: "2026-10-15T11:00:00Z", servedQuantity: "0.000" } : {});
  if (ticket) read.context.stage = "not_started";
  if (counter) box.listed = reopenedRow({ partyId: null, tables: [], orderNumber: 41 });
  const target = counter ? { billId: ID } : "v1";
  const { el, api } = await openFromBills(
    cancelApi({
      getCancellation: vi.fn(async () => read),
      putBack: vi.fn(async () => {
        wineBack();
        return { revision: 8, party: counter ? null : { id: "v1", revision: 21 } };
      }),
    }),
  );
  await askWhy(el);
  expect(api.getCancellation).toHaveBeenCalledExactlyOnceWith(target, "wine", {
    signal: expect.any(AbortSignal) as AbortSignal,
  });
  await expect.poll(() => inSheet(el, '[data-reason="r-entry"]')).not.toBeNull();
  expect(steps(el).getAttribute("back-label")).toBe("Take it off the bill · Red wine");
  expect(steps(el).getAttribute("heading")).toBe("Why?");
  inSheet(el, '[data-reason="r-entry"]')!.click();
  await expect.poll(() => inSheet(el, "till-supervisor-override-dialog")).not.toBeNull();
  expect(inSheet(el, "[data-approval-what]")!.textContent.replace(/\u2060/g, "")).toBe(
    "Take it off the bill · Red wine · −€20.00 · Entry error",
  );
  inSheet(el, "till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-confirm", {
      detail: { personId: "m-1", pin: "1234" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => putBack(el)).toBeTruthy();
  expect(api.cancelItem!.mock.calls[0]).toEqual([
    target,
    "wine",
    expect.objectContaining({
      outcome: "remove_charge",
      quantity: "1",
      reasonId: "r-entry",
      ...(ticket ? { preparationStarted: true } : {}),
      ...(counter ? {} : { expectedPartyRevision: 3 }),
      expectedBillRevision: 6,
      expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
      approver: { personId: "m-1", pin: "1234" },
    }),
    expect.anything(),
  ]);
  if (counter)
    expect(api.cancelItem!.mock.calls[0]![2]).not.toHaveProperty("expectedPartyRevision");
  await expect.poll(() => sheet(el)).toBeNull();
  await expect
    .poll(() =>
      (focused(el)?.getRootNode() as ShadowRoot | undefined)?.host?.getAttribute("data-put-back"),
    )
    .toBe("record-wine");
  expect(foot(el)).toEqual([["Refund €20.00", "primary"]]);
  putBack(el)!.click();
  await expect.poll(() => focused(el)?.getAttribute("data-sent-row")).toBe("wine");
  expect(foot(el)).toEqual([["Close, no changes", expect.any(String)]]);
});

it("Back from why goes to the dish's sheet, and closing it to the dish", async () => {
  const { el } = await openFromBills(cancelApi());
  await askWhy(el);
  const more = inOwn(el, '[data-sent-lines~="wine"] [data-sent-more]')!;
  const open = () => more.shadowRoot!.querySelector(":popover-open") !== null;
  await expect.poll(() => open()).toBe(false);
  steps(el).dispatchEvent(new CustomEvent("wt-step-sheet-back", { bubbles: true }));
  await expect.poll(() => open()).toBe(true);
  await expect.poll(() => sheet(el)).toBeNull();

  inOwn(el, '[data-sent-lines~="wine"] [data-sent-line-void]')!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await flush(el);
  steps(el).dispatchEvent(
    new CustomEvent("wt-step-sheet-dismiss", { detail: { reason: "escape" }, bubbles: true }),
  );
  await expect.poll(() => focused(el)?.getAttribute("data-sent-row")).toBe("wine");
});

it("asks how many of several portions first, and offers nothing but taking them off", async () => {
  const portion = { ...wine, portion: true, unitPrecision: 0 };
  box.lines = [soup, portion, { ...portion, id: "wine-2", lineNo: 3 }];
  const both = consent();
  both.context.components.push({ ...both.context.components[0]!, lineId: "wine-2" });
  const { el, api } = await openFromBills(cancelApi({ getCancellation: vi.fn(async () => both) }));
  await askWhy(el);
  expect(api.getCancellation!.mock.calls[0]![2]).toMatchObject({ lineIds: ["wine", "wine-2"] });
  expect(inSheet(el, "wt-count-row")).not.toBeNull();
  const answers = [...sheet(el)!.shadowRoot!.querySelectorAll("wt-answer-row")];
  expect(answers.map((row) => row.getAttribute("label"))).toEqual(["Take it off the bill"]);
  answers[0]!.click();
  await expect.poll(() => inSheet(el, '[data-reason="r-entry"]')).not.toBeNull();
  steps(el).dispatchEvent(new CustomEvent("wt-step-sheet-back", { bubbles: true }));
  await expect.poll(() => inSheet(el, "wt-count-row")).not.toBeNull();
});

it("× puts the dish back with one request, and the focus goes to it", async () => {
  wineOff();
  const { el, api } = await openFromBills({
    putBack: vi.fn(async () => {
      wineBack();
      return { revision: 8, party: { id: "v1", revision: 21 } };
    }),
  });
  // As a person's press does; the × goes with the focus on it.
  putBack(el)!.focus();
  putBack(el)!.click();
  putBack(el)!.click();
  await expect.poll(() => focused(el)?.getAttribute("data-sent-row")).toBe("wine");
  expect(api.putBack).toHaveBeenCalledExactlyOnceWith(
    ID,
    "record-wine",
    {
      submissionId: expect.any(String) as string,
      expectedRevision: 6,
      expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
    },
    { signal: expect.any(AbortSignal) as AbortSignal },
  );
  expect(markers(el)).toHaveLength(0);
  expect(foot(el)).toEqual([["Close, no changes", expect.any(String)]]);
});

it("puts a removed discount back the same way", async () => {
  box.bill = { takenOff: [takenDiscount({ kind: "line", lineId: "wine" })] };
  const { el, api } = await openFromBills({
    putBack: vi.fn(async () => {
      box.bill = {};
      return { revision: 8, party: null };
    }),
  });
  putBack(el)!.click();
  await expect.poll(() => markers(el)).toHaveLength(0);
  expect(api.putBack!.mock.calls[0]![1]).toBe("record-discount");
});

it("asks for a PIN when a discount put back passes a limit, and sends the press again with it", async () => {
  box.bill = { takenOff: [takenDiscount({ kind: "bill" })] };
  const { el, api } = await openFromBills({
    listApprovers: vi.fn(async () => [{ personId: "m-1", displayName: "Ana" }]),
    putBack: vi
      .fn()
      .mockRejectedValueOnce({ code: "adjustment.approval_required", status: 403 })
      .mockImplementation(async () => {
        box.bill = {};
        return { revision: 8, party: { id: "v1", revision: 21 } };
      }),
  });
  const pin = () =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  putBack(el)!.click();
  await expect.poll(pin).not.toBeNull();
  expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.anything());
  await expect
    .poll(() => pin()!.shadowRoot!.textContent)
    .toContain("This needs the PIN of someone who can approve it.");
  expect(banner(el)).toBeNull();
  expect(markers(el)).toHaveLength(1);

  await chooseApprover(pin()!, "m-1");
  await typeApproverPin(pin()!, "1234");
  pin()!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await expect.poll(() => markers(el)).toHaveLength(0);
  expect(pin()).toBeNull();
  const [first, again, ...more] = api.putBack!.mock.calls;
  expect(more).toEqual([]);
  expect(first![2]).not.toHaveProperty("approver");
  expect(again!.slice(0, 3)).toEqual([
    ID,
    "record-discount",
    expect.objectContaining({
      expectedRevision: 6,
      approver: { personId: "m-1", pin: "1234" },
    }),
  ]);
});

it.each(["working_order.out_of_date", "order.payment_in_flight", "bill.refund_in_progress"])(
  "a refused put-back (%s) reads the bill again and says what failed",
  async (code) => {
    wineOff();
    const { el, api } = await openFromBills({
      putBack: vi.fn(async () => {
        wineBack();
        throw { code, status: 409 };
      }),
    });
    api.getBillReopening!.mockClear();
    putBack(el)!.click();
    await expect.poll(() => markers(el)).toHaveLength(0);
    expect(api.getBillReopening).toHaveBeenCalled();
    await flush(el);
    expect(own(el)!.shadowRoot!.textContent).toContain(codeMessage(code));
  },
);

it.each([
  [
    { code: "sale.total_exceeds_simplified_limit", limit: "400.00" },
    "This would raise the bill above the limit for a simplified invoice.",
  ],
  [
    { code: "bill.below_advances", advances: "15.00", excess: "1.47" },
    "Part of this bill was paid with its own receipt or invoice (€15.00), so it cannot come to less than that.",
  ],
])(
  "a put-back the bill has no room for (%o) says so, and leaves the row and its ×",
  async (refusal, said) => {
    box.bill = { takenOff: [takenDiscount({ kind: "bill" })] };
    const { el } = await openFromBills({
      putBack: vi.fn(async () => {
        throw { ...refusal, status: 409 };
      }),
    });
    putBack(el)!.click();
    await expect
      .poll(() => own(el)!.shadowRoot!.textContent.replace(/\u2060/g, ""))
      .toContain(said);
    expect(putBack(el)).toBeTruthy();
    expect(own(el)!.shadowRoot!.querySelector("[data-totals-said]")!.textContent).toBe("");
  },
);

it("sends an unanswered put-back again under the same submission", async () => {
  wineOff();
  const { el, api } = await openFromBills({
    putBack: vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementation(async () => {
        wineBack();
        return { revision: 8, party: { id: "v1", revision: 21 } };
      }),
  });
  putBack(el)!.click();
  await expect.poll(() => api.putBack!.mock.calls.length, { timeout: 8000 }).toBe(2);
  const [first, again] = api.putBack!.mock.calls;
  expect((again![2] as { submissionId: string }).submissionId).toBe(
    (first![2] as { submissionId: string }).submissionId,
  );
});
