import { expect, it, vi } from "vitest";
import { ungroupedItemsBill } from "../../test/bill-pay-fixtures.js";
import { billRow } from "../../test/find-bill-fixtures.js";
import { TillApi } from "../api/client.js";
import {
  readCashQuote,
  readTablePayQuote,
  replaceAllocation,
  sameAllocation,
  unreadQuote,
  type TablePayQuoteRequest,
} from "./table-pay-quote.js";

const billId = "counter-bill";
const whole: TablePayQuoteRequest = {
  context: "open",
  asked: { choice: { kind: "whole" }, pay: { method: "card" } },
  card: true,
  cash: true,
};
const items: TablePayQuoteRequest = {
  ...whole,
  asked: {
    choice: { kind: "items", picks: [{ lineNo: 1, lineId: "dish" }] },
    pay: { method: "card", addedTip: "2.00" },
  },
};
const allocated = {
  kind: "allocated",
  applied: "12.00",
  tip: "0.00",
  change: null,
  charged: "12.00",
} as const;

it("checks an ordinary Counter order without a bill edit", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "previewBillPayment").mockResolvedValue(allocated);
  const quote = await readTablePayQuote(api, billId, whole, null, {}, "counter");

  expect(quote).toMatchObject({ preview: allocated, cash: allocated, refusal: null });
  expect(read).toHaveBeenCalledWith(
    billId,
    { kind: "share", shareOf: 1, method: "card", expectedEdit: null },
    { signal: expect.any(AbortSignal) },
  );
});

it("refuses a Table quote with no bill edit before checking either tender", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "previewBillPayment").mockResolvedValue(allocated);
  const quote = await readTablePayQuote(api, billId, whole, null, {}, "table");

  expect(quote).toMatchObject({
    preview: null,
    cash: null,
    refusal: { code: "draft.out_of_date" },
  });
  expect(read).not.toHaveBeenCalled();
});

it("looks up the Counter Items bill edit once even when Cash needs its own preview", async () => {
  const api = new TillApi();
  const lookup = vi.spyOn(api, "getFindBill").mockResolvedValue({
    ...billRow({ workingOrderId: billId }),
    edit: {
      billId,
      editorId: null,
      editorName: null,
      editorVersion: 2,
      draftId: null,
      draftRevision: null,
    },
    close: null,
  });
  const read = vi
    .spyOn(api, "previewItemPayment")
    .mockRejectedValueOnce({ code: "bill.tip_not_allowed" })
    .mockResolvedValue({
      total: "12.00",
      applied: "12.00",
      tip: "0.00",
      change: null,
      bill: ungroupedItemsBill,
    });
  const rememberedTable = { partyId: "table-party", expectedPartyRevision: 3 };
  const quote = await readTablePayQuote(api, billId, items, null, rememberedTable, "counter");

  expect(lookup.mock.calls.map(([id]) => id)).toEqual([billId]);
  expect(read.mock.calls.map(([id, ask]) => [id, ask])).toEqual([
    [billId, { method: "card", picks: [{ lineId: "dish" }], addedTip: "2.00" }],
    [billId, { method: "card", picks: [{ lineId: "dish" }] }],
  ]);
  expect(quote).toMatchObject({ preview: null, cash: { total: "12.00" } });
  expect(quote.revisions).toEqual({});
});

it("shows a failed Counter Items edit lookup as unread without making a tender preview", async () => {
  const api = new TillApi();
  vi.spyOn(api, "getFindBill").mockRejectedValue(new TypeError("Fetch failed"));
  const read = vi.spyOn(api, "previewItemPayment");
  const quote = await readTablePayQuote(api, billId, items, null, {}, "counter");

  expect(quote).toMatchObject({ preview: null, cash: null, refusal: { code: "unread" } });
  expect(read).not.toHaveBeenCalled();
});

const readerItems: TablePayQuoteRequest = {
  ...whole,
  asked: { ...items.asked, card: { entry: "reader" } },
};
const edit = {
  billId,
  editorId: null,
  editorName: null,
  editorVersion: 2,
  draftId: null,
  draftRevision: null,
};
const priced = {
  total: "8.00",
  applied: "8.00",
  tip: "0.00",
  change: null,
  bill: ungroupedItemsBill,
};

it("keeps Cash quoted for Items when only the card reader's payment is refused", async () => {
  const api = new TillApi();
  const read = vi
    .spyOn(api, "previewItemPayment")
    .mockImplementation(async (_, ask) =>
      ask.entry === "reader" ? Promise.reject({ code: "adjustment.no_longer_applies" }) : priced,
    );
  const quote = await readTablePayQuote(api, billId, readerItems, edit, {}, "table");

  expect(read.mock.calls.map(([, ask]) => ask)).toEqual([
    { method: "card", picks: [{ lineId: "dish" }], addedTip: "2.00", entry: "reader" },
    { method: "card", picks: [{ lineId: "dish" }] },
  ]);
  expect(quote).toMatchObject({
    preview: null,
    cash: { applied: "8.00", total: "8.00" },
    refusal: { code: "adjustment.no_longer_applies" },
  });
});

it("asks once for a reader's Counter Items quote it accepts, Cash taking the reader's figure", async () => {
  const api = new TillApi();
  const lookup = vi
    .spyOn(api, "getFindBill")
    .mockResolvedValue({ ...billRow({ workingOrderId: billId }), edit, close: null });
  const read = vi.spyOn(api, "previewItemPayment").mockResolvedValue(priced);
  const quote = await readTablePayQuote(api, billId, readerItems, null, {}, "counter");

  expect(lookup).toHaveBeenCalledOnce();
  expect(read.mock.calls.map(([, ask]) => ask)).toEqual([
    { method: "card", picks: [{ lineId: "dish" }], addedTip: "2.00", entry: "reader" },
  ]);
  expect(quote).toMatchObject({
    preview: { applied: "8.00" },
    cash: { applied: "8.00" },
    refusal: null,
  });
});

it("asks once for a reader's Items quote on a till that takes no cash", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "previewItemPayment").mockResolvedValue(priced);
  const quote = await readTablePayQuote(
    api,
    billId,
    { ...readerItems, cash: false },
    edit,
    {},
    "table",
  );

  expect(read).toHaveBeenCalledTimes(1);
  expect(quote).toMatchObject({ preview: { applied: "8.00" }, cash: null, refusal: null });
});

it("asks once for a reader's quote of the whole bill, Cash taking the card's figure", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "previewBillPayment").mockResolvedValue(allocated);
  const quote = await readTablePayQuote(
    api,
    billId,
    { ...whole, asked: { ...whole.asked, card: { entry: "reader" } } },
    edit,
    {},
    "table",
  );

  expect(read).toHaveBeenCalledTimes(1);
  expect(quote).toMatchObject({ preview: allocated, cash: allocated, refusal: null });
});

it("asks only Cash's Items quote on a till whose card is keyed on its own machine", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "previewItemPayment").mockResolvedValue(priced);
  const quote = await readTablePayQuote(
    api,
    billId,
    { ...readerItems, card: false, asked: { ...items.asked, card: { entry: "manual" } } },
    edit,
    {},
    "table",
  );

  expect(read.mock.calls.map(([, ask]) => ask)).toEqual([
    { method: "card", picks: [{ lineId: "dish" }] },
  ]);
  expect(quote).toMatchObject({ preview: null, cash: { applied: "8.00" }, refusal: null });
});

const cashFor90: TablePayQuoteRequest = {
  context: "open",
  asked: { choice: { kind: "whole" }, pay: { method: "cash", tendered: "90.00" } },
  card: false,
  cash: true,
};

it("asks Cash's quote with the cash handed over, and no card", async () => {
  const api = new TillApi();
  const answer = { ...allocated, applied: "80.52", change: "9.48", charged: null };
  const read = vi.spyOn(api, "previewBillPayment").mockResolvedValue(answer);
  const { quote, error } = await readCashQuote(api, billId, cashFor90, null, {}, "counter");

  expect(read.mock.calls.map(([, ask]) => ask)).toEqual([
    { kind: "share", shareOf: 1, method: "cash", tendered: "90.00", expectedEdit: null },
  ]);
  expect(quote).toMatchObject({ preview: answer, cash: answer, refusal: null });
  expect(error).toBeUndefined();
});

it("reads the amount again without the cash when the box finds the cash short", async () => {
  const api = new TillApi();
  const grown = { ...allocated, applied: "95.00", charged: "95.00" };
  const read = vi
    .spyOn(api, "previewBillPayment")
    .mockRejectedValueOnce({ code: "management.request_invalid", field: "tendered" })
    .mockResolvedValue(grown);
  const { quote, error } = await readCashQuote(api, billId, cashFor90, null, {}, "counter");

  expect(read.mock.calls.map(([, ask]) => ask.method)).toEqual(["cash", "card"]);
  expect(quote).toMatchObject({
    preview: null,
    cash: grown,
    refusal: { code: "management.request_invalid", field: "tendered" },
  });
  expect(error).toBeUndefined();
});

it("hands on the newer refusal when the read without the short cash is itself refused", async () => {
  const api = new TillApi();
  const settled = { code: "bill.nothing_outstanding", status: 409 };
  vi.spyOn(api, "previewBillPayment")
    .mockRejectedValueOnce({ code: "management.request_invalid", field: "tendered" })
    .mockRejectedValueOnce(settled);
  const { quote, error } = await readCashQuote(api, billId, cashFor90, null, {}, "counter");

  expect(quote).toMatchObject({ preview: null, cash: null, refusal: null });
  expect(error).toBe(settled);
});

it("hands on any refusal of the cash other than short, with nothing in the quote", async () => {
  const api = new TillApi();
  const lost = new TypeError("Failed to fetch");
  const read = vi.spyOn(api, "previewBillPayment").mockRejectedValue(lost);
  const { quote, error } = await readCashQuote(api, billId, cashFor90, null, {}, "counter");

  expect(read).toHaveBeenCalledOnce();
  expect(quote).toMatchObject({ preview: null, cash: null, refusal: null });
  expect(error).toBe(lost);
});

it("compares a cash quote's cash figure with the check, its change included", () => {
  const cash: TablePayQuoteRequest = {
    ...whole,
    asked: { choice: { kind: "whole" }, pay: { method: "cash", tendered: "90.00" } },
    card: false,
  };
  const shown = { ...allocated, applied: "80.52", change: "9.48", charged: null };
  const quote = { ...unreadQuote(cash), preview: allocated, cash: shown };

  expect(sameAllocation(quote, { ...shown })).toBe(true);
  expect(sameAllocation(quote, { ...shown, change: "4.48" })).toBe(false);
  expect(sameAllocation(quote, { ...shown, applied: "85.52", change: "4.48" })).toBe(false);
  expect(sameAllocation(quote, { ...shown, tip: "1.00", change: "8.48" })).toBe(false);
  expect(sameAllocation({ ...quote, cash: null }, shown)).toBe(false);
  const moved = { ...shown, applied: "85.52", change: "4.48" };
  expect(replaceAllocation(quote, moved)).toEqual({ ...quote, preview: moved, cash: moved });
});

it("compares a card quote's card figure with the check", () => {
  const quote = { ...unreadQuote(whole), preview: allocated, cash: { ...allocated, tip: "5.00" } };

  expect(sameAllocation(quote, { ...allocated })).toBe(true);
  expect(sameAllocation(quote, { ...allocated, charged: "13.00", tip: "1.00" })).toBe(false);
  expect(replaceAllocation({ ...quote, cash: null }, allocated)).toMatchObject({ cash: null });
});
