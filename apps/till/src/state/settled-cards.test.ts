import { describe, expect, it, onTestFinished, vi } from "vitest";
import { balanceOf, cardPaymentOf } from "../../test/bill-pay-app.js";
import type { TillApi } from "../api/client.js";
import type { BillPaymentView } from "../api/payments-api.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import { clearMissing, markWindow, type CardOutcomeMark } from "./presented-reader.js";
import {
  noteCheckedCard,
  readFoundCards,
  readWindowCards,
  settleFoundCards,
  settleWindowCards,
} from "./settled-cards.js";

const card = (submissionId: string, state: BillPaymentView["state"]) =>
  cardPaymentOf({ submissionId, state });

/** The bill-payment window's cards on one bill, in the order they were sent. */
const windowMark = (...ids: string[]) =>
  ids.reduce<CardOutcomeMark | undefined>((mark, id) => markWindow(mark, id, "reader"), undefined)!;
const marksOf = (...bills: [string, CardOutcomeMark][]) => new Map(bills);

/** The marked cards, by ending each in turn until its bill's mark goes. */
const stillMarked = (marks: Map<string, CardOutcomeMark>, billId: string, ...ids: string[]) =>
  ids.filter((id) => {
    const before = JSON.stringify(marks.get(billId));
    settleWindowCards(marks, [card(id, "failed")]);
    return JSON.stringify(marks.get(billId)) !== before;
  });

describe("settleWindowCards", () => {
  it.each(["received", "declined", "failed"] as const)(
    "drops the mark of a card the box lists as %s",
    (state) => {
      const marks = marksOf(["wo-1", windowMark("sub-1")]);
      expect(settleWindowCards(marks, [card("sub-1", state)])).toBe(true);
      expect(marks.size).toBe(0);
    },
  );

  it.each([
    ["is not in the answer", []],
    ["is still waiting", [card("sub-1", "pending")]],
    [
      "is still waiting beside another that was refused",
      [card("sub-2", "failed"), card("sub-1", "pending")],
    ],
    ["is not in an answer listing another that was received", [card("sub-2", "received")]],
  ])("keeps the mark of a card that %s", (_, payments) => {
    const marks = marksOf(["wo-1", windowMark("sub-1")]);
    expect(settleWindowCards(marks, payments)).toBe(false);
    expect(marks.get("wo-1")).toEqual(windowMark("sub-1"));
  });

  it("drops only the card answered, whichever of three it is", () => {
    for (const answered of ["sub-1", "sub-2", "sub-3"]) {
      const marks = marksOf(["wo-1", windowMark("sub-1", "sub-2", "sub-3")]);
      settleWindowCards(marks, [card(answered, "failed")]);
      const left = ["sub-1", "sub-2", "sub-3"].filter((id) => id !== answered);
      expect(stillMarked(marks, "wo-1", ...left)).toEqual(left);
      expect(marks.size).toBe(0);
    }
  });

  it("drops a card listed on the bill made for its dishes, and leaves another bill's card", () => {
    const marks = marksOf(["wo-table", windowMark("sub-1")], ["wo-2", windowMark("sub-2")]);
    settleWindowCards(marks, [card("sub-1", "failed")]);
    expect([...marks.keys()]).toEqual(["wo-2"]);
  });

  it("leaves Pay's whole-bill card marked, alone or beside the window's card", () => {
    const pay = { submissionId: "sub-pay", cause: "reader" } as const;
    const marks = marksOf(["wo-1", pay], ["wo-2", markWindow(pay, "sub-1")]);
    settleWindowCards(marks, [card("sub-pay", "failed"), card("sub-1", "failed")]);
    expect(marks.get("wo-1")).toEqual(pay);
    expect(marks.get("wo-2")).toEqual(pay);
  });
});

it("a card sent again is marked once, so not_received leaves only the other", () => {
  const marks = marksOf(["wo-1", windowMark("sub-1", "sub-2", "sub-1")]);
  clearMissing(marks, "wo-1", "sub-1");
  expect(stillMarked(marks, "wo-1", "sub-1", "sub-2")).toEqual(["sub-2"]);
});

it("not_received drops the card from every bill holding the same mark, as after dishes paid from a printed bill reopen it", () => {
  const mark = windowMark("sub-1", "sub-2");
  const marks = marksOf(["wo-printed", mark], ["wo-reopened", mark]);
  clearMissing(marks, "wo-reopened", "sub-2");
  for (const billId of ["wo-printed", "wo-reopened"])
    expect(marks.get(billId)).toEqual(windowMark("sub-1"));
});

it("not_received drops a mark's only card from every bill holding that mark, and leaves another bill's", () => {
  const mark = windowMark("sub-1");
  const marks = marksOf(["wo-printed", mark], ["wo-2", windowMark("sub-2")], ["wo-reopened", mark]);
  clearMissing(marks, "wo-reopened", "sub-1");
  expect([...marks]).toEqual([["wo-2", windowMark("sub-2")]]);
});

it("not_received for a card that is not the last one sent drops nothing", () => {
  const marks = marksOf(["wo-1", windowMark("sub-1", "sub-2")]);
  clearMissing(marks, "wo-1", "sub-1");
  expect(marks.get("wo-1")).toEqual(windowMark("sub-1", "sub-2"));
});

describe("noteCheckedCard", () => {
  it("drops the checked card though the balance does not list it, and leaves an earlier one", () => {
    const marks = marksOf(["wo-1", windowMark("sub-1", "sub-2")]);
    const balance = balanceOf({ workingOrderId: "wo-1" });
    noteCheckedCard(marks, "wo-1", { payment: card("sub-2", "failed"), balance });
    expect(stillMarked(marks, "wo-1", "sub-2", "sub-1")).toEqual(["sub-1"]);
  });

  it("keeps the mark, and what it says of the reader, when another card is the one still waiting", () => {
    const marks = marksOf(["wo-1", windowMark("sub-1")]);
    noteCheckedCard(marks, "wo-1", { payment: card("sub-2", "pending"), balance: balanceOf() });
    expect(marks.get("wo-1")).toEqual(windowMark("sub-1"));
  });

  it.each(["unread", "not_checked"])("keeps the card after a check that ended %s", (code) => {
    const marks = marksOf(["wo-1", windowMark("sub-1")]);
    noteCheckedCard(marks, "wo-1", { code });
    expect(marks.get("wo-1")?.windowCards?.[0]?.id).toBe("sub-1");
  });
});

describe("readFoundCards", () => {
  it("answers nothing for a failed read, and asks nothing for an unmarked bill", async () => {
    const getBillBalance = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const marks = marksOf(["wo-1", windowMark("sub-1")]);
    const nothing = { balance: undefined, payments: [] };
    expect(await readFoundCards(marks, { getBillBalance }, "wo-2")).toEqual(nothing);
    expect(getBillBalance).not.toHaveBeenCalled();
    expect(await readFoundCards(marks, { getBillBalance }, "wo-1")).toEqual(nothing);
    expect(getBillBalance).toHaveBeenCalledOnce();
  });

  it("answers the bill's own balance with every bill's payments, and settles nothing itself", async () => {
    const marks = marksOf([
      "wo-1",
      markWindow({ submissionId: "sub-pay" }, "sub-1", "reader", { workingOrderId: "wo-9" }),
    ]);
    const before = structuredClone([...marks]);
    const listed = { "wo-1": card("sub-pay", "failed"), "wo-9": card("sub-1", "failed") };
    const getBillBalance = vi.fn(async (id: string) =>
      balanceOf({ workingOrderId: id, payments: [listed[id as keyof typeof listed]] }),
    );
    const { balance, payments } = await readFoundCards(marks, { getBillBalance }, "wo-1");
    expect(balance?.workingOrderId).toBe("wo-1");
    expect(payments).toEqual([listed["wo-1"], listed["wo-9"]]);
    expect([...marks]).toEqual(before);
  });
});

it.each([
  ["readFoundCards", 3_000, readFoundCards],
  [
    "readWindowCards",
    TABLE_REQUEST_LIMIT_MS,
    (...[marks, api, billId]: Parameters<typeof readFoundCards>) =>
      Promise.all(readWindowCards(marks as Map<string, CardOutcomeMark>, api, billId, [])),
  ],
] as const)("%s gives up a read after %i ms, and the mark stays", async (_, limit, read) => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const marks = marksOf(["wo-1", windowMark("sub-1")]);
  const getBillBalance = vi.fn<TillApi["getBillBalance"]>(() => new Promise(() => {}));
  const ended = vi.fn();
  void read(marks, { getBillBalance }, "wo-1").then(ended);
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ended).toHaveBeenCalledOnce();
  expect(getBillBalance.mock.calls[0]![1]?.signal?.aborted).toBe(true);
  expect(marks.get("wo-1")).toEqual(windowMark("sub-1"));
});

describe("readWindowCards", () => {
  const dishes = { workingOrderId: "wo-9" };
  const apiOf = (state: BillPaymentView["state"]) => ({
    getBillBalance: vi.fn(async (billId: string) =>
      balanceOf({
        workingOrderId: billId,
        payments: billId === "wo-9" ? [card("sub-1", state)] : [],
      }),
    ),
  });

  it("reads the bill last named as holding a card, though a later send got no answer", async () => {
    const named = markWindow(undefined, "sub-1", "reader", dishes);
    const marks = marksOf(["wo-1", markWindow(named, "sub-1")]);
    const api = apiOf("failed");
    expect(await Promise.all(readWindowCards(marks, api, "wo-1", ["wo-1"]))).toEqual([true]);
    expect(marks.size).toBe(0);
    expect(api.getBillBalance.mock.calls.map(([billId]) => billId)).toEqual(["wo-9"]);
  });

  it("keeps a card no bill was named for, when the marked bill does not list it", async () => {
    const marks = marksOf(["wo-1", windowMark("sub-1")]);
    const api = apiOf("failed");
    expect(await Promise.all(readWindowCards(marks, api, "wo-1", []))).toEqual([false]);
    expect(marks.get("wo-1")).toEqual(windowMark("sub-1"));
    expect(api.getBillBalance.mock.calls.map(([billId]) => billId)).toEqual(["wo-1"]);
  });

  it("answers for a settled card while the read of another card's bill hangs", async () => {
    const first = markWindow(undefined, "sub-8", "reader", { workingOrderId: "wo-8" });
    const marks = marksOf(["wo-1", markWindow(first, "sub-1", "reader", dishes)]);
    const { getBillBalance: read } = apiOf("failed");
    const getBillBalance = (billId: string) =>
      billId === "wo-8" ? new Promise<never>(() => {}) : read(billId);
    const reads = readWindowCards(marks, { getBillBalance }, "wo-1", ["wo-1"]);
    expect(reads).toHaveLength(2);
    expect(await Promise.race(reads)).toBe(true);
    expect(marks.get("wo-1")?.windowCards?.map((left) => left.id)).toEqual(["sub-8"]);
  });

  it("reads nothing for Pay's whole-bill card alone", async () => {
    const api = apiOf("failed");
    const marks = marksOf(["wo-1", { submissionId: "sub-1" }]);
    expect(readWindowCards(marks, api, "wo-1", [])).toEqual([]);
    expect(api.getBillBalance).not.toHaveBeenCalled();
  });
});

describe("settleFoundCards", () => {
  const settle = (payments: BillPaymentView[], payOpen = false) => {
    const marks = marksOf(["wo-1", { submissionId: "sub-pay", cause: "reader" }]);
    const dropWholeBill = vi.fn();
    settleFoundCards(marks, { dropWholeBill }, "wo-1", { payments }, payOpen);
    return { marks, dropWholeBill };
  };

  it("drops Pay's ended card with the client's request for it", () => {
    const { marks, dropWholeBill } = settle([card("sub-pay", "failed")]);
    expect(marks.size).toBe(0);
    expect(dropWholeBill).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-pay");
  });

  it.each([
    ["is still waiting", [card("sub-pay", "pending")], false],
    ["is not listed", [card("sub-1", "failed")], false],
    ["ended while Pay is open on it", [card("sub-pay", "failed")], true],
  ] as const)("keeps Pay's card and its request when it %s", (_, payments, payOpen) => {
    const { marks, dropWholeBill } = settle([...payments], payOpen);
    expect(marks.get("wo-1")).toEqual({ submissionId: "sub-pay", cause: "reader" });
    expect(dropWholeBill).not.toHaveBeenCalled();
  });
});
