// Layer: till-app's wiring of the screen's `recall-line` event to the recall command.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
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
    text: "This bill has taken a payment, so Steak can't go back to New order. Use Cancel… and order it again.",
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
