import { expect, it, vi } from "vitest";
import { codeMessage } from "../i18n/codes.js";
import type { FoundBillOpeningHost } from "./found-bill-opening-host.js";
import { ReceiptReopen } from "./receipt-reopen.js";
import type { HistoricalReceipt } from "./till-document-delivery.js";

it("keeps what the receipt already says failed, and its buttons, when the box refuses Reopen bill", async () => {
  const receipt = { returnTo: "find-bill" } as HistoricalReceipt;
  const api = {
    getBillReopening: vi.fn(async () => ({ reopened: false, revision: 7, mayReopen: true })),
    reopenBill: vi.fn().mockRejectedValue({ code: "bill.closed_at_zero", status: 409 }),
  };
  const reopen = new ReceiptReopen({
    api: () => api,
    historicalReceipt: receipt,
    live: () => undefined,
    update() {},
    rendered: async () => {},
    renderRoot: () => document.createElement("div"),
  } as unknown as FoundBillOpeningHost);
  const sending = { numbers: ["R/1"], failure: "R/1 could not be emailed.", controls: "Print" };
  reopen.read(receipt, "bill-1");
  await expect.poll(() => reopen.row()).toBeDefined();
  expect(reopen.parts(sending)).toBe(sending);

  reopen.row()!();

  const refused = `Not reopened. ${codeMessage("bill.closed_at_zero")}.`;
  await expect
    .poll(() => reopen.parts(sending))
    .toEqual({ ...sending, failure: `R/1 could not be emailed. ${refused}` });
  expect(reopen.parts({ numbers: [] })).toEqual({ numbers: [], failure: refused });
});
