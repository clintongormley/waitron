import { LiveData, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import { dashboardQuery } from "../api/live-queries.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./order-detail-dialog.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const receivedLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(receivedLocale);
});

const OWES = { overpaid: "0.00", outstanding: "2.00", refundDestinations: undefined };
const SETTLED = { ...OWES, outstanding: "0.00" };
const OVERPAID = {};
const refund = {
  id: "r",
  state: "pending",
  appliedAmount: "5.00",
  tipAmount: "0.00",
  createdAt: "2026-09-30T12:00:00Z",
};

interface Answer {
  resolve(): void;
  reject(error: unknown): void;
}

/** A box holding one bill, and the window open on it. `open` starts it reopened. */
async function shown(
  money: object = OWES,
  { open = false, may = ["payment.take", "sale.rectify"] as string[] } = {},
) {
  setLocale("en");
  const box = { open, revision: open ? 8 : 7, money };
  const reads = { order: 0, money: 0, list: 0 };
  const answers: Answer[] = [];
  const sent: [string, string, number][] = [];
  const send = (change: string) => (id: string, revision: number) => {
    sent.push([change, id, revision]);
    return new Promise<void>((resolve, reject) => {
      answers.push({
        resolve: () => {
          box.open = change === "reopen";
          box.revision += 1;
          resolve();
        },
        reject,
      });
    });
  };
  const api = {
    liveData: new LiveData(),
    getOrder: async (id: string) => {
      reads.order += 1;
      const { detail } = paidOrder();
      const status = box.open && id === "bill-1" ? "open" : "paid";
      return { ...detail, row: { ...detail.row, id, status, saleId: "sale-1" } };
    },
    getOrderMoney: async (id: string) => {
      reads.money += 1;
      return {
        ...paidOrder().balance,
        revision: box.revision,
        mayReopen: !box.open || id !== "bill-1",
        ...box.money,
      };
    },
    listOrdersPage: async () => {
      reads.list += 1;
      return {};
    },
    reopenOrder: send("reopen"),
    closeReopenedOrder: send("close"),
  } as unknown as DashboardApi;
  api.liveData.observe(dashboardQuery(api, "listOrdersPage", [{} as never]), () => {});
  let permissions = may;
  let handedOver: unknown;
  const signIn = vi.fn(async (asked: { permission: string; handOver: { value: unknown } }) => {
    permissions = [...permissions, asked.permission];
    handedOver = asked.handOver.value;
    return "signed-in";
  });
  const permissionContinuation = {
    snapshot: () => ({ permissions }),
    signIn,
    takeHandOver: () => {
      const value = handedOver;
      handedOver = undefined;
      return value;
    },
  } as unknown as DashboardPermissionContinuation;
  const mount = async () => {
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: "bill-1",
      permissionContinuation,
    });
    await expect.poll(() => el.shadowRoot!.querySelector(".payments")).not.toBeNull();
    return el;
  };
  const el = await mount();
  const root = el.shadowRoot!;
  const button = (words: string) =>
    [...root.querySelectorAll("wt-button")].find((b) => b.textContent!.trim() === words);
  return {
    el,
    root,
    box,
    reads,
    sent,
    answers,
    signIn,
    mount,
    button,
    /** The words of the buttons under the payments, in order. */
    buttons: () =>
      [...root.querySelectorAll(".payments > wt-button")].map((b) => b.textContent!.trim()),
    line: () => root.querySelector("wt-form-actions")!.error,
    press: async (words: string) => {
      button(words)!.click();
      await el.updateComplete;
    },
  };
}

const answered = (answers: Answer[], count = 1) =>
  expect.poll(() => answers.length, { message: "requests sent" }).toBe(count);

it.each([
  ["owes", OWES],
  ["is paid in full", SETTLED],
])("reopens a paid bill that %s in one press, then offers Close bill", async (_, money) => {
  const page = await shown(money);
  expect(page.buttons()).toEqual(["Reopen bill"]);
  await page.press("Reopen bill");
  expect(page.sent).toEqual([["reopen", "bill-1", 7]]);
  page.answers[0]!.resolve();
  await expect.poll(page.buttons).toEqual(["Close bill"]);
  expect(page.root.querySelector("wt-dialog")!.description).toContain("Reopened");
  expect(page.line()).toBe("");
  await expect.poll(() => page.button("Close bill")!.disabled).toBe(false);
  await page.press("Close bill");
  expect(page.sent[1]).toEqual(["close", "bill-1", 8]);
  page.answers[1]!.resolve();
  await expect.poll(page.buttons).toEqual(["Reopen bill"]);
});

it("offers no Reopen bill on a paid bill the box would not reopen", async () => {
  const page = await shown({ ...OWES, mayReopen: false });
  expect(page.buttons()).toEqual([]);
});

it("draws the buttons in each language's words", async () => {
  const page = await shown();
  setLocale("es");
  page.el.requestUpdate();
  await page.el.updateComplete;
  expect(page.buttons()).toEqual(["Reabrir cuenta"]);
});

it("stands after Refund and Keep as tip on a closed bill, and under Refund once open", async () => {
  const page = await shown(OVERPAID);
  expect(page.buttons()).toEqual(["Refund €5.00", "Keep €5.00 as tip", "Reopen bill"]);
  await page.press("Reopen bill");
  page.answers[0]!.resolve();
  await expect.poll(page.buttons).toEqual(["Refund €5.00", "Close bill"]);
});

it("spins the pressed button and greys the others until the bill is read again", async () => {
  const page = await shown(OVERPAID);
  const state = (words: string) => {
    const { loading, disabled } = page.button(words)!;
    return { loading, disabled };
  };
  await page.press("Reopen bill");
  expect(state("Reopen bill")).toEqual({ loading: true, disabled: false });
  expect(state("Refund €5.00")).toEqual({ loading: false, disabled: true });
  expect(state("Keep €5.00 as tip")).toEqual({ loading: false, disabled: true });
  await page.press("Reopen bill");
  expect(page.sent).toHaveLength(1);
  const { getOrder, getOrderMoney } = page.el.api;
  const held: (() => void)[] = [];
  const hold = () => new Promise<void>((done) => held.push(done));
  Object.assign(page.el.api, {
    getOrder: (id: string) => hold().then(() => getOrder(id)),
    getOrderMoney: (id: string) => hold().then(() => getOrderMoney(id)),
  });
  page.answers[0]!.resolve();
  const reading = (count: number) => expect.poll(() => held.length).toBe(count);
  await reading(2);
  expect(state("Reopen bill")).toEqual({ loading: true, disabled: false });
  held.forEach((read) => read());
  await reading(3);
  await expect.poll(() => page.button("Close bill")?.loading).toBe(true);
  held[2]!();
  await expect.poll(() => state("Close bill")).toEqual({ loading: false, disabled: false });
  await page.press("Close bill");
  expect(page.sent[1]).toEqual(["close", "bill-1", 8]);
});

it("reads the bill and the list again after each change", async () => {
  const page = await shown();
  await expect.poll(() => page.reads.list).toBe(1);
  const before = { ...page.reads };
  await page.press("Reopen bill");
  page.answers[0]!.resolve();
  await expect.poll(page.buttons).toEqual(["Close bill"]);
  await expect.poll(() => page.reads.list).toBe(2);
  expect(page.reads.order).toBeGreaterThan(before.order);
  expect(page.reads.money).toBeGreaterThan(before.money);
});

it("moves the focus to Close bill, and after closing to Reopen bill", async () => {
  const page = await shown();
  const focused = () => page.root.activeElement?.textContent?.trim();
  for (const [index, words, next] of [
    [0, "Reopen bill", "Close bill"],
    [1, "Close bill", "Reopen bill"],
  ] as const) {
    await page.press(words);
    page.button("Close")!.focus();
    expect(focused()).toBe("Close");
    page.answers[index]!.resolve();
    await expect.poll(focused).toBe(next);
  }
});

it.each(["working_order.out_of_date", "bill.reopened", "authorization.not_permitted"])(
  "says Not reopened and why when the box refuses with %s",
  async (code) => {
    const page = await shown();
    await page.press("Reopen bill");
    page.answers[0]!.reject({ code });
    const why = codeMessage(code);
    expect(why).not.toBe(codeMessage("unknown.code"));
    await expect.poll(page.line).toBe(`Not reopened. ${why.replace(/\.$/, "")}.`);
    expect(page.signIn).not.toHaveBeenCalled();
    expect(page.button("Reopen bill")).toMatchObject({ loading: false, disabled: false });
    expect(page.button("Check again")).toBeUndefined();
    await page.press("Reopen bill");
    await answered(page.answers, 2);
    expect(page.line()).toBe("");
  },
);

it("gives the box's reason alone when Close bill is refused", async () => {
  const page = await shown(OWES, { open: true });
  await page.press("Close bill");
  page.answers[0]!.reject({ code: "bill.changed_since_last_close" });
  await expect
    .poll(page.line)
    .toBe("This bill has changed since it was closed. Close it on a till.");
  expect(page.buttons()).toEqual(["Close bill"]);
});

it.each([
  ["reopen", "connection.timed_out", "Close bill"],
  ["reopen", "server.internal", "Close bill"],
  ["close", "connection.timed_out", "Reopen bill"],
])("sends the same %s again after no answer (%s)", async (change, code, next) => {
  const page = await shown(OVERPAID, { open: change === "close" });
  await page.press(change === "close" ? "Close bill" : "Reopen bill");
  page.answers[0]!.reject({ code });
  await expect.poll(page.line).toBe("The box did not answer.");
  expect(page.buttons()).toEqual([]);
  page.box.revision += 5;
  page.el.api.liveData.invalidate([{ type: "working_orders" }]);
  const { money } = page.reads;
  await expect.poll(() => page.reads.money).toBeGreaterThan(money);
  await page.press("Check again");
  expect(page.button("Check again")!.loading).toBe(true);
  expect(page.sent[1]).toEqual(page.sent[0]);
  page.answers[1]!.resolve();
  await expect.poll(page.buttons).toContain(next);
  expect(page.line()).toBe("");
  expect(page.button("Check again")).toBeUndefined();
});

it("moves the focus to the heading with no answer, and leaves it on Check again after that", async () => {
  const page = await shown();
  const dialog = page.root.querySelector("wt-dialog")!;
  const heading = vi.spyOn(dialog, "focusHeading");
  await page.press("Reopen bill");
  page.button("Reopen bill")!.focus();
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(() => heading.mock.calls.length).toBe(1);
  page.button("Check again")!.focus();
  await page.press("Check again");
  page.answers[1]!.reject({ code: "connection.timed_out" });
  await expect.poll(() => page.button("Check again")!.loading).toBe(false);
  expect(page.root.activeElement).toBe(page.button("Check again"));
  expect(heading).toHaveBeenCalledOnce();
});

it.each([
  ["reopen", "Close bill"],
  ["close", "Reopen bill"],
])("drops Check again once the bill shows the %s went through", async (change, next) => {
  const page = await shown(OWES, { open: change === "close" });
  await page.press(change === "close" ? "Close bill" : "Reopen bill");
  page.button("Close")!.focus();
  page.answers[0]!.resolve = () => {};
  page.box.open = change === "reopen";
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(page.buttons).toEqual([next]);
  expect(page.line()).toBe("");
  expect(page.button("Check again")).toBeUndefined();
  await expect.poll(() => page.root.activeElement?.textContent?.trim()).toBe(next);
});

it.each([
  ["reopen", "payment.take", "permission_sign_in.reopen_bill"],
  ["reopen", "sale.rectify", "permission_sign_in.reopen_bill"],
  ["close", "payment.take", "permission_sign_in.close_bill"],
])("signs in for the right the box names and sends the %s again (%s)", async (...asked) => {
  const [change, permission, title] = asked;
  const page = await shown(OWES, { open: change === "close", may: [] });
  await page.press(change === "close" ? "Close bill" : "Reopen bill");
  expect(page.signIn).not.toHaveBeenCalled();
  page.answers[0]!.reject({ code: "authorization.not_permitted", params: { permission } });
  await answered(page.answers, 2);
  expect(page.signIn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ permission, title }),
  );
  expect(page.sent[1]).toEqual(page.sent[0]);
  page.answers[1]!.resolve();
  await expect.poll(page.buttons).toEqual([change === "close" ? "Reopen bill" : "Close bill"]);
});

it("stays as it was when the person does not sign in", async () => {
  const page = await shown(OWES, { may: [] });
  page.signIn.mockResolvedValueOnce("stopped");
  await page.press("Reopen bill");
  const params = { permission: "payment.take" };
  page.answers[0]!.reject({ code: "authorization.not_permitted", params });
  await expect.poll(() => page.button("Reopen bill")!.loading).toBe(false);
  expect(page.signIn).toHaveBeenCalledOnce();
  expect(page.sent).toHaveLength(1);
  expect(page.line()).toBe("");
});

it("gives the reason and the button back when Check again is refused", async () => {
  const page = await shown();
  await page.press("Reopen bill");
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(() => page.button("Check again")).toBeDefined();
  await page.press("Check again");
  page.answers[1]!.reject({ code: "working_order.out_of_date" });
  await expect.poll(page.line).toBe("Not reopened. Someone else changed this order.");
  expect(page.button("Check again")).toBeUndefined();
  expect(page.buttons()).toEqual(["Reopen bill"]);
});

it("keeps Check again when the person does not sign in for it", async () => {
  const page = await shown(OWES);
  await page.press("Reopen bill");
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(() => page.button("Check again")).toBeDefined();
  page.signIn.mockResolvedValueOnce("stopped");
  await page.press("Check again");
  const params = { permission: "sale.rectify" };
  page.answers[1]!.reject({ code: "authorization.not_permitted", params });
  await expect.poll(page.line).toBe("The box did not answer.");
  expect(page.button("Check again")!.loading).toBe(false);
});

it("sends the change from the window drawn again after the sign-in", async () => {
  const page = await shown(OWES, { may: [] });
  await page.press("Reopen bill");
  page.signIn.mockImplementationOnce(async (asked) => {
    page.el.remove();
    await page.signIn(asked);
    return "signed-in";
  });
  const params = { permission: "payment.take" };
  page.answers[0]!.reject({ code: "authorization.not_permitted", params });
  await expect.poll(() => page.signIn.mock.calls.length).toBe(2);
  await new Promise((done) => setTimeout(done));
  expect(page.sent).toHaveLength(1);
  const el = await page.mount();
  await answered(page.answers, 2);
  expect(page.sent[1]).toEqual(page.sent[0]);
  page.answers[1]!.resolve();
  await expect
    .poll(() => el.shadowRoot!.querySelector(".payments > wt-button")?.textContent?.trim())
    .toBe("Close bill");
});

it("hides Close bill while a card payment has no answer, and keeps Refund", async () => {
  const [card] = paidOrder().balance.payments;
  const waiting = { ...card!, id: "w", state: "pending", receivedAt: null };
  const page = await shown({ payments: [card, waiting] }, { open: true });
  expect(page.buttons()).toEqual(["Refund €5.00"]);
  page.box.money = { payments: [card, { ...waiting, state: "declined" }] };
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(page.buttons).toEqual(["Refund €5.00", "Close bill"]);
});

it.each([false, true])("hides the button while a refund has no answer (open %s)", async (open) => {
  const [card] = paidOrder().balance.payments;
  const page = await shown({ payments: [{ ...card!, refunds: [refund] }] }, { open });
  expect(page.buttons()).toEqual([]);
  page.box.money = { ...SETTLED, payments: [card] };
  page.el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect.poll(page.buttons).toEqual([open ? "Close bill" : "Reopen bill"]);
});

it.each([
  ["answers", undefined],
  ["refuses", { code: "bill.reopened" }],
  ["does not answer", { code: "connection.timed_out" }],
])("says nothing on another bill when the box %s the first one's change", async (_, error) => {
  const page = await shown();
  await page.press("Reopen bill");
  page.el.orderId = "bill-2";
  await expect.poll(() => page.button("Reopen bill")?.disabled).toBe(true);
  expect(page.button("Reopen bill")!.loading).toBe(false);
  const close = page.button("Close")!;
  close.focus();
  if (error) page.answers[0]!.reject(error);
  else page.answers[0]!.resolve();
  await expect.poll(() => page.button("Reopen bill")?.disabled).toBe(false);
  expect(page.line()).toBe("");
  expect(page.root.activeElement).toBe(close);
  await page.press("Reopen bill");
  expect(page.sent[1]![1]).toBe("bill-2");
});

it("shows the first bill as it stands when the window closed before the answer", async () => {
  const page = await shown();
  await page.press("Reopen bill");
  page.el.orderId = null;
  await page.el.updateComplete;
  page.answers[0]!.resolve();
  await new Promise((done) => setTimeout(done));
  page.el.orderId = "bill-1";
  await expect.poll(page.buttons).toEqual(["Close bill"]);
  expect(page.button("Close bill")).toMatchObject({ loading: false, disabled: false });
});

it.each([null, "bill-2"])(
  "sends nothing after the sign-in once the window shows %s",
  async (id) => {
    const page = await shown(OWES, { may: [] });
    await page.press("Reopen bill");
    page.signIn.mockImplementationOnce(async (asked) => {
      page.el.orderId = id;
      await page.el.updateComplete;
      return page.signIn(asked);
    });
    const params = { permission: "payment.take" };
    page.answers[0]!.reject({ code: "authorization.not_permitted", params });
    await expect.poll(() => page.signIn.mock.calls.length).toBe(2);
    page.el.orderId = "bill-2";
    await expect.poll(() => page.button("Reopen bill")?.disabled).toBe(false);
    expect(page.sent).toHaveLength(1);
    expect(page.line()).toBe("");
  },
);

it("keeps Reopen bill when a kept tip's answer does not say whether the bill may reopen", async () => {
  const page = await shown(OVERPAID);
  const { balance } = paidOrder();
  const kept = { ...balance, overpaid: "0.00", tips: "5.00", revision: 7 };
  let read!: () => void;
  Object.assign(page.el.api, {
    keepOrderOverpayment: async () => kept,
    getOrderMoney: () =>
      new Promise((done) => {
        read = () => done({ ...kept, mayReopen: false });
      }),
  });
  await page.press("Keep €5.00 as tip");
  await expect.poll(page.buttons).toEqual(["Reopen bill"]);
  await expect.poll(() => read).toBeDefined();
  read();
  await expect.poll(page.buttons).toEqual([]);
});
