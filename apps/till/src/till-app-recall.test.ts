// Layer: till-app's wiring of the screen's `recall-line` event to the recall command.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { openSentDetails } from "../test/open-sent-row.js";
import { fired, row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  api,
  emit,
  flush,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
} from "../test/allergy-app-fixture.js";
import type { RecallLineDetail } from "./state/recall-command.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const line: RecallLineDetail["line"] = {
  menuItemId: "item-steak",
  variantId: null,
  options: [],
  extras: [],
  note: null,
};

async function recall(recallLine: ReturnType<typeof vi.fn>) {
  const { el } = await mountApp({ recallLine });
  const order = await openTable(el);
  const settled = vi.fn();
  const reads = api.getTabLines!.mock.calls.length;
  emit(order, "recall-line", { lineIds: ["sent-1"], line, dish: "Steak", settled });
  await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
  await flush(el);
  return { settled, reads };
}

it("sends a recall-line event's row to the box, then reads the bill's dishes again", async () => {
  const { settled, reads } = await recall(
    vi.fn().mockResolvedValue({
      draft: null,
      edit: {
        billId: "wo-4",
        editorId: null,
        editorName: null,
        editorVersion: 1,
        draftId: null,
        draftRevision: null,
      },
      revision: 9,
      partyRevision: 4,
      recalledLineId: "fresh-1",
    }),
  );
  expect(api.recallLine).toHaveBeenCalledExactlyOnceWith(
    party().id,
    "wo-4",
    expect.objectContaining({ lineIds: ["sent-1"], line }),
    { signal: expect.any(AbortSignal) },
  );
  expect(api.getTabLines!.mock.calls.length).toBeGreaterThan(reads);
  expect(Math.min(...api.getTabLines!.mock.invocationCallOrder.slice(reads))).toBeGreaterThan(
    api.recallLine!.mock.invocationCallOrder[0]!,
  );
  expect(settled).toHaveBeenCalledWith({ recalledLineId: "fresh-1" });
});

it("words a refusal from a bill that has taken a payment", async () => {
  const { settled } = await recall(vi.fn().mockRejectedValue({ code: "bill.payments_received" }));
  expect(settled).toHaveBeenCalledWith({
    refused: "bill.payments_received",
    text: "This bill has taken a payment, so Steak can't go back to New order.",
    cancelOnly: true,
  });
});

it("says the order was changed elsewhere, and not that it was read again, when the re-read fails", async () => {
  const { el } = await mountApp({
    recallLine: vi.fn().mockRejectedValue({ code: "working_order.out_of_date" }),
  });
  const order = await openTable(el);
  api.getTabLines!.mockRejectedValue(new TypeError("Failed to fetch"));
  const reads = api.getTabLines!.mock.calls.length;
  const settled = vi.fn();
  emit(order, "recall-line", { lineIds: ["sent-1"], line, dish: "Steak", settled });
  await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
  await flush(el);
  expect(api.getTabLines!.mock.calls.length).toBeGreaterThan(reads);
  expect(settled).toHaveBeenCalledWith({
    refused: "working_order.out_of_date",
    text: "This order was changed on another device, so Steak didn't go back to New order.",
  });
});

it("keeps the answer's revisions when the re-read fails, so the next recall sends them", async () => {
  const { el } = await mountApp({
    recallLine: vi.fn().mockResolvedValue({
      draft: null,
      edit: {
        billId: "wo-4",
        editorId: null,
        editorName: null,
        editorVersion: 1,
        draftId: null,
        draftRevision: null,
      },
      revision: 9,
      partyRevision: 4,
      recalledLineId: "fresh-1",
    }),
  });
  const order = await openTable(el);
  api.getTabLines!.mockRejectedValue(new TypeError("Failed to fetch"));
  for (const lineId of ["sent-1", "sent-2"]) {
    const settled = vi.fn();
    emit(order, "recall-line", { lineIds: [lineId], line, dish: "Steak", settled });
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
    await flush(el);
  }
  expect(api.recallLine!.mock.calls[0]![2]).toMatchObject({
    expectedBillRevision: 0,
    expectedPartyRevision: 3,
  });
  expect(api.recallLine!.mock.calls[1]![2]).toMatchObject({
    expectedBillRevision: 9,
    expectedPartyRevision: 4,
  });
});

/** A fired Steak the kitchen has not started, as the bill and its current orders read it. */
const steakLine = {
  changesAfterSending: null,
  stationId: null,
  movable: false,
  id: "sent-1",
  groupId: null,
  lineNo: 1,
  productId: "product-offer-steak",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "5.00",
  servedAt: null,
  courseId: null,
  sentAt: fired,
  firedAt: fired,
  state: "queued" as const,
  note: null,
  listId: null,
  menuItemId: "offer-steak",
  parentProductId: null,
};

/** A stored answer of the sent Steak's; the menu's Steak offers no choices any more. */
const doneness = (labelName: string) => ({
  listId: `list-${labelName}`,
  listName: { en: `Doneness ${labelName}` },
  listCustomerName: null,
  listKitchenName: null,
  labelName: { en: labelName },
  labelCustomerName: null,
  labelKitchenName: null,
});
const choicesRefused = { code: "management.request_invalid", field: "line.options" };

it.each([
  [
    choicesRefused,
    "Rare is no longer offered for Steak.",
    { ...steakLine, optionSnapshots: [doneness("Rare")] },
  ],
  [
    choicesRefused,
    "Rare and Well done are no longer offered for Steak.",
    { ...steakLine, optionSnapshots: [doneness("Rare"), doneness("Well done")] },
  ],
  [choicesRefused, "A choice for Steak is no longer offered.", steakLine],
  [
    { code: "working_order.out_of_date" },
    "This order was changed on another device, so Steak didn't go back to New order.",
    steakLine,
  ],
])(
  "keeps the ⋮ sheet open through the re-read after a refusal (%o), saying why: %s",
  async (refusal, words, sent) => {
    const { el } = await mountApp({
      getTabLines: vi.fn().mockResolvedValue({ lines: [sent], revision: 0 }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        groups: [],
        ungrouped: [row("sent-1", "Steak", "1.000")],
        reminder: null,
      }),
      recallLine: vi.fn().mockRejectedValue(refusal),
    });
    const order = await openTable(el);
    await flush(el);
    const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await openSentDetails(panel, "sent-1");
    const inSheet = (selector: string) =>
      panel.shadowRoot!.querySelector<HTMLElement>(`li[data-open] ${selector}`);
    await userEvent.click(inSheet("[data-sent-line-change]")!);
    await flush(el);
    const reads = api.getTabLines!.mock.calls.length;
    await userEvent.click(inSheet('[data-sent-change-answer="not-started"]')!);
    await vi.waitFor(() => expect(api.getTabLines!.mock.calls.length).toBeGreaterThan(reads));
    // A closing sheet reports it a task later.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flush(el);
    expect(inSheet("[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
    expect(inSheet('[role="alert"]')?.textContent?.trim()).toBe(words);
  },
);
