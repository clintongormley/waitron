import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "lit";
import type { BillMoneyBalance } from "./balance.js";
import {
  recentRefundTime,
  refundAvailableAt,
  refundLookupNote,
  refundOutcome,
  staffBillBalance,
} from "./refund-outcome.js";

const zone = "Europe/Madrid";
const sent = {
  provider: "sumup",
  state: "pending",
  createdAt: "2026-10-01T09:59:00Z",
  sentAt: "2026-10-01T10:00:00Z",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-01T10:05:00Z"));
});
afterEach(() => void vi.useRealTimers());

it("dates a refund by the venue's day, not by the day in UTC", () => {
  vi.setSystemTime(new Date("2026-10-01T00:30:00Z"));
  expect(recentRefundTime("2026-09-30T22:30:00Z", "en-GB", zone)).toBe("00:30");
  expect(recentRefundTime("2026-09-30T21:30:00Z", "en-GB", zone)).toBe("Yesterday\u00a023:30");
});

it("names SumUp only on the refunds sent to it and adds the rest up as in progress", () => {
  const money = { state: "pending", tipAmount: "0.00" };
  const refunds = [
    { ...money, ...sent, appliedAmount: "3.00", tipAmount: "0.50" },
    { ...money, ...sent, appliedAmount: "1.00", sentAt: undefined },
    { ...money, ...sent, appliedAmount: "4.00", provider: "stripe" },
    { ...money, ...sent, appliedAmount: "7.00", state: "failed" },
  ];
  const balance: BillMoneyBalance = {
    total: "20.00",
    received: "20.00",
    reserved: "0.00",
    tips: "0.00",
    outstanding: "0.00",
    payments: [
      { state: "received", applied: "20.00", tip: "0.50", refunds },
      { state: "received", applied: "0.00", tip: "0.00" },
    ],
  };
  const root = document.createElement("section");
  render(staffBillBalance(balance, "en-GB"), root);
  const rows = [...root.querySelectorAll("[data-waiting-refund]")];
  expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
    ["Refund waiting for SumUp", "−\u2060€3.50"],
  ]);
  expect(root.querySelector("[data-pay-refunding] dd")?.textContent).toBe("−\u2060€5.00");
});

it.each([
  ["pending", "SumUp is still making the refund.", "Last checked"],
  ["ambiguous", "SumUp did not say whether the refund was made.", "Last checked"],
  ["none", "SumUp still does not show the refund.", "Last checked"],
  ["unreachable", "SumUp cannot be reached.", "Last tried"],
] as const)("says what SumUp answered (%s) and when", (answer, said, when) => {
  const refund = { ...sent, lastLookupAt: "2026-10-01T10:02:00Z", lastLookupAnswer: answer };
  expect(refundLookupNote(refund, "en-GB", zone)).toBe(`${said}\n${when}\u00a012:02.`);
  expect(refundLookupNote({ ...refund, state: "completed" }, "en-GB", zone)).toBe("");
});

it("counts the first minute by the box's clock, or by this device's when the box gave none", () => {
  const early = {
    ...sent,
    lastLookupAt: "2026-10-01T10:00:59Z",
    lastLookupAnswer: "none",
  } as const;
  const minute = Date.parse("2026-10-01T10:01:00Z");
  expect(refundAvailableAt(early)).toBe(minute);
  expect(refundAvailableAt({ ...early, lastLookupAt: "2026-10-01T10:01:00Z" })).toBe(0);
  expect(refundLookupNote(early, "en-GB", zone)).toContain("still does not show");
  expect(refundLookupNote({ ...early, boxTime: "2026-10-01T10:00:59Z" }, "en-GB", zone)).toBe("");
  vi.setSystemTime(minute - 1);
  expect(refundLookupNote(early, "en-GB", zone)).toBe("");
});

it("keeps the reason beside the warning, and never says a returned refund was not made", () => {
  const counted = { ...sent, countedBy: "Jo", countedAt: "2026-10-01T10:03:00Z" };
  expect(refundOutcome(counted, "en-GB", zone, "Broken")).toEqual({
    at: sent.createdAt,
    counted: true,
    message: "Counted as not refunded by Jo\u00a0·\u00a012:03",
    note: "It may still go through.\nBroken",
  });
  const failed = { ...sent, state: "failed" };
  expect(refundOutcome(failed, "en-GB", zone).message).toBe("Not refunded, confirmed by SumUp");
  expect(refundOutcome({ ...failed, returned: "3.00" }, "en-GB", zone, "Broken")).toEqual({
    note: "Broken",
  });
});

it("distinguishes a staff record from a provider confirmation and keeps the original note", () => {
  const recorded = { ...sent, recordedBy: "Pat", recordedAt: "2026-10-01T10:02:00Z" };
  expect(refundOutcome({ ...recorded, state: "completed" }, "en-GB", zone).note).toBe(
    "Recorded by Pat\u00a0·\u00a012:02",
  );
  expect(refundOutcome({ ...sent, state: "completed" }, "en-GB", zone).note).toBe(
    "Confirmed by SumUp",
  );
  expect(refundOutcome({ ...recorded, state: "completed" }, "en-GB", zone, "Returned")).toEqual({
    at: sent.createdAt,
    note: "Recorded by Pat\u00a0·\u00a012:02\nReturned",
  });
  expect(refundOutcome({ ...recorded, state: "failed" }, "en-GB", zone, "Declined")).toEqual({
    at: sent.createdAt,
    message: "Not refunded, recorded by Pat\u00a0·\u00a012:02",
    note: "Declined",
  });
  expect(refundOutcome({ ...sent, state: "completed" }, "en-GB", zone, "Returned")).toEqual({
    at: sent.createdAt,
    note: "Confirmed by SumUp\nReturned",
  });
});

it("only names SumUp in the history once the refund has gone to it", () => {
  expect(refundOutcome(sent, "en-GB", zone)).toEqual({ message: "Waiting for SumUp", note: "" });
  expect(refundOutcome({ ...sent, sentAt: undefined }, "en-GB", zone)).toEqual({ note: "" });
  expect(refundOutcome({ ...sent, provider: "stripe" }, "en-GB", zone)).toEqual({ note: "" });
});

it("stops warning of a late refund exactly seven days after sending it", () => {
  const counted = { ...sent, countedBy: "Jo", countedAt: "2026-10-01T10:03:00Z" };
  vi.setSystemTime(new Date("2026-10-08T09:59:59Z"));
  expect(refundOutcome(counted, "en-GB", zone).note).toBe("It may still go through.");
  vi.setSystemTime(new Date("2026-10-08T10:00:00Z"));
  expect(refundOutcome(counted, "en-GB", zone).note).toBe("");
});
