import { page } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import "./order-detail-dialog.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function openCardRefund(entry = "reader", split = false, kept = false, cash = false) {
  setLocale("en");
  const { detail, balance } = paidOrder(entry);
  if (entry === "booked") {
    const guest = { ...balance.payments[0]!, applied: "5.00" };
    const payments = [guest, { ...guest, id: "q", method: "booking_advance", payer: "Acme" }];
    const part = (paymentId: string, amount: string) => ({ paymentId, amount });
    const shares = [part("p", "5.00"), part("q", "3.00")];
    const offer = { method: "cash", available: true, maximum: "8.00", shares };
    const outside = { ...offer, method: "outside_waitron", shares: [...shares].reverse() };
    Object.assign(balance, { overpaid: "8.00", overpaidInAdvances: "3.00", payments });
    Object.assign(balance.refundDestinations, { overpaid: [offer, outside] });
  }
  if (entry === "reader-booking") {
    const own = { paymentId: "p", available: true, maximum: "5.00" };
    const ways = ["cash", "card", "outside_waitron"].map((method) => ({ ...own, method }));
    const paid = { method: "booking_advance", entry: "reader", cardLast4: "4242" };
    Object.assign(balance.payments[0]!, paid);
    Object.assign(balance.refundDestinations, { overpaid: ways });
  }
  if (kept) {
    balance.overpaid = "0.00";
    balance.tips = "7.00";
    Object.assign(balance.payments[0]!, { applied: "30.00", tip: "7.00", keptTip: "5.00" });
    Object.assign(balance.refundDestinations, {
      overpaid: [],
      keptTip: ["cash", "card"].map((method) => ({
        method,
        paymentId: "p",
        available: true,
        maximum: "5.00",
      })),
    });
  }
  if (split) {
    const payment = balance.payments[0]!;
    payment.applied = "3.00";
    balance.payments.push({ ...payment, id: "q", applied: "32.00" });
    const first = balance.refundDestinations.overpaid[0]!;
    first.maximum = "3.00";
    balance.refundDestinations.overpaid.push({ ...first, paymentId: "q", maximum: "2.00" });
  }
  if (cash) {
    Object.assign(balance, {
      drawers: [
        { id: "bar", name: "Bar" },
        { id: "side", name: "Side" },
      ],
    });
    if (!split && !kept) {
      balance.payments[0]!.method = "cash";
      balance.refundDestinations.overpaid[0]!.method = "cash";
    }
    if (split) {
      balance.payments[1]!.method = "cash";
      balance.refundDestinations.overpaid.splice(1);
      Object.assign(balance.refundDestinations, {
        overpaid: [
          {
            method: "cash",
            available: true,
            maximum: "5.00",
            shares: [
              { paymentId: "p", amount: "3.00" },
              { paymentId: "q", amount: "2.00" },
            ],
          },
          ...balance.refundDestinations.overpaid,
        ],
      });
    }
  }
  const refundOrderOverpayment = vi.fn(async () => ({
    refund: { state: "completed", refusalReason: "" },
    balance: { ...balance, overpaid: "0.00" },
  }));
  let saved: unknown;
  const signIn = vi.fn(async ({ handOver }: { handOver: { value: unknown } }) => {
    saved = handOver.value;
    return "signed-in";
  });
  const terminalRefund = vi.fn(async () => ({ notice: { name: "Ana", amount: "3.00" } }));
  const api = {
    terminalRefund,
    refundOrderOverpayment,
    liveData: new LiveData(),
    getOrder: async () => detail,
    getOrderMoney: async () => ({ ...balance }),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api,
    mayReprint: () => true,
    orderId: "bill-1",
    permissionContinuation: {
      snapshot: () => ({ permissions: saved ? ["sale.refund"] : ["payment.take"] }),
      signIn,
      takeHandOver: () => {
        const value = saved;
        saved = undefined;
        return value;
      },
    } as unknown as import("@waitron/dashboard-kit").DashboardPermissionContinuation,
  });
  const root = el.shadowRoot!;
  if (kept) {
    await expect.poll(() => root.querySelector(".payments")).toBeTruthy();
    expect(root.querySelector("[data-keep-tip]")).toBeNull();
  } else await expect.poll(() => root.querySelector("[data-keep-tip]")).toBeTruthy();
  const refund = root.querySelector<HTMLElement>("[data-refund-card]");
  expect(refund?.textContent?.trim()).toBe(entry === "booked" ? "Refund €8.00" : "Refund €5.00");
  refund!.click();
  await el.updateComplete;
  if (kept && !cash) {
    root.querySelector<HTMLElement>('[data-way="p"]')!.click();
    await el.updateComplete;
  }
  return { el, root, refundOrderOverpayment, balance, signIn, terminalRefund };
}

async function noteOutside(el: OrderDetailDialog, value: string) {
  const find = (what: string) => el.shadowRoot!.querySelector<HTMLElement>(what)!;
  el.requestUpdate();
  await el.updateComplete;
  find("[data-way=outside_waitron]").click();
  await el.updateComplete;
  find("[name=outside-note]").dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}

it("treats a drawer change alone, or a note alone, as unsaved", async () => {
  const { createLeaveCoordinator } = await import("@waitron/ui-core/unsaved-changes");

  const coordinator = createLeaveCoordinator(async () => "keep", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const { el, root, balance } = await openCardRefund("cash", false, false, true);
    expect(coordinator.isDirty()).toBe(false);
    outside(balance.refundDestinations.overpaid);
    for (const note of ["TX1", " "]) {
      await noteOutside(el, note);
      root.querySelector<HTMLElement>("[data-way=cash]")!.click();
      await el.updateComplete;
      expect(coordinator.isDirty()).toBe(note === "TX1");
    }
    root
      .querySelector("wt-combobox")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    await el.updateComplete;
    expect(coordinator.isDirty()).toBe(true);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it("lets staff stay with a changed refund amount or discard it and return to the bill", async () => {
  const { createLeaveCoordinator } = await import("@waitron/ui-core/unsaved-changes");

  const coordinator = createLeaveCoordinator(async () => "keep", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const { el, root } = await openCardRefund();
    expect(coordinator.isDirty()).toBe(false);
    const field = root.querySelector("wt-price-input")!;
    expect(field.value).toBe("5.00");
    expect.soft(field.required).toBe(true);
    expect.soft(field.label).toBe("Amount to refund");
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
    await el.updateComplete;
    expect(root.querySelector('[slot="above"]')?.textContent).toContain("€3.00 left to refund.");
    expect(coordinator.isDirty()).toBe(true);
    const dialog = field.closest("wt-dialog")!;
    expect(root.querySelector("[data-keep-tip]")).toBeTruthy();
    expect(await dialog.requestClose("escape")).toBe(false);
    expect(root.querySelector("wt-price-input")?.value).toBe("2.00");
    dialog.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
    await expect.poll(() => root.querySelector("wt-price-input")).toBeNull();
    expect(root.querySelector("[data-keep-tip]")).toBeTruthy();
    expect(root.activeElement?.hasAttribute("data-refund-card")).toBe(true);
    expect(coordinator.isDirty()).toBe(false);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it.each([false, true])(
  "retries the same card refund after a lost reply (kept tip: %s)",
  async (kept) => {
    const { root, el, refundOrderOverpayment } = await openCardRefund("reader", false, kept);
    let loseReply!: () => void;
    const reply = new Promise<never>((_, reject) => {
      loseReply = () => reject({ code: "connection.failed" });
    });
    refundOrderOverpayment.mockReturnValueOnce(reply);
    root
      .querySelector("wt-price-input")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
    await el.updateComplete;
    const send = root.querySelector<HTMLElement>("[data-send-card]");
    expect(send?.textContent?.trim()).toBe("Refund €2.00");
    send!.click();
    await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(1);
    el.orderId = null;
    await el.updateComplete;
    el.orderId = "bill-1";
    await expect.poll(() => root.querySelector(".payments")).toBeTruthy();
    expect(root.querySelector("[data-refund-card], [data-keep-tip], [data-send-card]")).toBeNull();
    root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!.click();
    await el.updateComplete;
    expect(refundOrderOverpayment).toHaveBeenCalledTimes(1);
    loseReply();
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe("The box did not answer.");
    expect(root.querySelector("wt-price-input, [data-refund-card], [data-keep-tip]")).toBeNull();
    el.orderId = null;
    await el.updateComplete;
    el.orderId = "bill-1";
    await expect.poll(() => root.querySelector(".payments")).toBeTruthy();
    expect(root.querySelector("[data-refund-card], [data-keep-tip]")).toBeNull();
    const check = root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!;
    expect(check.textContent?.trim()).toBe("Check again");
    check.click();
    await expect.poll(() => root.querySelector("wt-form-actions")?.error).toBe("");
    expect(refundOrderOverpayment).toHaveBeenCalledTimes(2);
    expect(refundOrderOverpayment).toHaveBeenCalledWith("bill-1", "p", {
      submissionId: expect.any(String),
      ...(kept
        ? { keptTip: true, tipAmount: "2.00", reason: "Tip" }
        : { appliedAmount: "2.00", reason: "Overpaid" }),
    });
    expect(refundOrderOverpayment.mock.calls[1]).toEqual(refundOrderOverpayment.mock.calls[0]);
  },
);

it("requires confirmation on the separate terminal before recording the refund", async () => {
  const { root, el, refundOrderOverpayment, signIn, terminalRefund } =
    await openCardRefund("manual");
  await expect
    .poll(() => root.textContent)
    .toContain("Ana is already refunding €3.00 on the separate terminal.");
  expect(root.textContent).not.toContain("On the separate card terminal");
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  await new Promise(requestAnimationFrame);
  expect(terminalRefund).toHaveBeenCalledWith("bill-1", "5.00", false);
  expect.soft(root.activeElement?.localName).toBe("wt-switch");
  root.querySelector<HTMLElement>("[data-terminal-back]")!.click();
  await expect.poll(() => terminalRefund.mock.calls).toContainEqual(["bill-1", null, false]);
  await new Promise(requestAnimationFrame);
  expect.soft(root.activeElement?.localName).toBe("wt-price-input");
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  const record = root.querySelector<HTMLElement>("[data-record]")!;
  record.click();
  await el.updateComplete;
  expect(root.querySelector("wt-switch[name=terminal-done][invalid]")).toBeTruthy();
  expect(getComputedStyle(root.querySelector("[data-terminal] .total")!).fontWeight).toBe("600");
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  record.click();
  await expect.poll(() => root.querySelector("[data-record]")).toBeNull();
  expect.soft(root.querySelector(".details")?.shadowRoot?.activeElement?.localName).toBe("h2");
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "sale.refund" }));
  expect(refundOrderOverpayment).toHaveBeenCalledExactlyOnceWith("bill-1", "p", {
    submissionId: expect.any(String),
    appliedAmount: "5.00",
    reason: "Overpaid",
    manualConfirmed: true,
  });
});

it.each([false, true])(
  "follows a completed refund from another till in Orders (typed %s)",
  async (typed) => {
    const { root, el, balance } = await openCardRefund();
    const field = () => root.querySelector("wt-price-input");
    if (typed) field()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "4.00" } }));
    balance.overpaid = "3.00";
    const paid = balance.payments[0]!;
    balance.payments = typed
      ? [
          { ...paid, applied: "20.00" },
          { ...paid, id: "second", applied: "15.00" },
        ]
      : [{ ...paid }];
    Object.assign(balance.payments[0]!, {
      refunds: [
        {
          id: "other",
          state: "completed",
          appliedAmount: "2.00",
          tipAmount: "0.00",
          createdAt: paid.createdAt,
        },
      ],
    });
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect
      .poll(() => root.querySelector("[data-refunded]")?.textContent)
      .toContain("€2.00 refunded");
    expect
      .soft(root.querySelector("[data-refund-payment]")?.textContent?.replace(/\s+/g, " ").trim())
      .toBe("Total €30.00 Paid €35.00");
    expect(root.querySelector("[data-refund-limit][role=status]")?.textContent).toBe(
      typed ? "The amount must be over 0 and up to €3.00." : "up to €3.00",
    );
    expect(field()?.value).toBe(typed ? "4.00" : "3.00");
    expect(field()?.error).toBe(typed ? "The amount must be over 0 and up to €3.00." : "");
  },
);

it("leaves only Close when the excess changes under an open card refund", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  balance.overpaid = "6.00";
  el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("has changed");
  expect(root.querySelector("[data-send-card]")).toBeNull();
  expect(root.querySelector("[data-keep-tip]")).toBeNull();
  const notice = root.querySelectorAll("wt-dialog")[1]!;
  expect.soft(root.querySelector(".details wt-form-actions")?.textContent).toContain("Print");
  expect(notice.heading).toBe("Refund a payment");
  expect(notice.querySelectorAll("wt-button")).toHaveLength(1);
  const close = notice.querySelector("wt-button")!;
  expect(close.textContent?.trim()).toBe("Close");
  close.click();
  await expect.poll(() => root.querySelectorAll("wt-dialog").length).toBe(1);
  expect(root.querySelector(".payments")?.textContent).toContain("€6.00");
  expect(root.querySelector("wt-form-actions")?.error).toBe("");
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
});

it("stops a card refund when the excess changes during sign-in", async () => {
  const { root, el, balance, refundOrderOverpayment, signIn } = await openCardRefund("manual");
  const complete = signIn.getMockImplementation()!;
  signIn.mockImplementationOnce(async (input) => {
    balance.overpaid = "6.00";
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€6.00");
    return complete(input);
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-record]")!.click();
  await expect.poll(() => root.querySelector("[data-record]")).toBeNull();
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
  expect(root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error).toContain(
    "has changed",
  );
});

it("refreshes the amount after the bill changes during a card refund", async () => {
  const { root, balance, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockImplementationOnce(async () => {
    balance.overpaid = "3.00";
    throw { code: "bill.changed" };
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("has changed");
  await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€3.00");
  expect(root.querySelector("[data-send-card]")).toBeNull();
});

it("names the confirmed refund even if the new balance arrived first", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockImplementationOnce(async () => {
    balance.overpaid = "3.00";
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€3.00");
    throw { code: "bill.refund_confirmed", params: { provider: "sumup", money: "2.00" } };
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("SumUp confirmed the refund of €2.00.");
  expect(root.querySelector("[data-send-card]")).toBeNull();
});

it("says that the refund was not sent when SumUp was silent", async () => {
  const { root, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockRejectedValueOnce({
    code: "bill.refund_not_sent",
    params: { provider: "sumup" },
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("SumUp did not answer, so the card refund was not sent.");
});

it("retires the draft if a live balance change arrives before a failed refund reply", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockImplementationOnce(async () => {
    expect(await root.querySelectorAll("wt-dialog")[1]!.requestClose("escape")).toBe(false);
    balance.overpaid = "3.00";
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector(".payments")?.textContent).toContain("€3.00");
    throw new Error();
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toContain("has changed");
  expect(root.querySelector("[data-send-card]")).toBeNull();
  expect(root.querySelector("[data-keep-tip]")).toBeNull();
});

it("stacks both settlement buttons across the bill and sizes the refund separately", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1280, 844);
    const { root } = await openCardRefund("reader", true);
    const widths = () =>
      Array.from(
        root.querySelectorAll("wt-dialog"),
        (d) => d.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().width,
      );
    await expect.poll(widths).toEqual([576, 480]);
    expect(root.querySelector("wt-dialog")!.description).toContain("Table 5 · Bill 2 · ");
    expect(root.querySelectorAll("wt-dialog")[1]!.heading).toBe("Refund €5.00 overpaid on Bill 2");
    const choices = root.querySelector("[data-how]")!;
    expect(getComputedStyle(choices).borderTopWidth).toBe("0px");
    const paymentWidth = root.querySelector(".payments")!.getBoundingClientRect().width;
    for (const selector of ["[data-refund-card]", "[data-keep-tip]"])
      expect(root.querySelector(selector)!.getBoundingClientRect().width).toBe(paymentWidth);
  } finally {
    await page.viewport(...size);
  }
});

it("shows a provider refusal on the bill instead of silently closing", async () => {
  const { root, balance, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockResolvedValueOnce({
    balance,
    refund: { state: "failed", refusalReason: "provider_balance_unavailable" },
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect.poll(() => root.querySelector("wt-price-input")).toBeNull();
  expect(root.querySelector("wt-form-actions")?.error).toContain(
    "The refund failed. No money was refunded by this attempt. The card provider cannot refund this yet.",
  );
});
it("keeps a request error only on the draft until Cancel", async () => {
  const { root, refundOrderOverpayment } = await openCardRefund();
  refundOrderOverpayment.mockRejectedValueOnce({ code: "bill.refund_unsupported" });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const actions = root.querySelectorAll("wt-form-actions");
  await expect.poll(() => actions[1]?.error).toBeTruthy();
  expect(actions[0]?.error).toBe("");
  actions[1]!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
  await expect.poll(() => root.querySelector("wt-price-input")).toBeNull();
  expect(actions[0]?.error).toBe("");
});

it.each([true, false])(
  "leaves only Check again after a lost refund reply (live update: %s)",
  async (live) => {
    const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
    let loseReply!: () => void;
    refundOrderOverpayment.mockReturnValueOnce(
      new Promise<never>((_, reject) => {
        loseReply = () => reject(new Error());
      }),
    );
    root.querySelector<HTMLElement>("[data-send-card]")!.click();
    await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(1);
    pendingCard(balance);
    if (live) {
      el.api.liveData.invalidate([{ type: "refunds" }]);
      await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
    }
    const check = () =>
      root.querySelector<HTMLElement & { loading: boolean }>(
        "wt-form-actions wt-button:last-child",
      );
    if (live) expect(check()?.loading).toBe(true);
    loseReply();
    await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
    await expect.poll(() => check()?.loading).toBe(false);
    await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
    expect(root.querySelector("[data-refund-card], [data-keep-tip]")).toBeNull();
    expect(root.querySelector("wt-form-actions")?.textContent).toContain("Check again");
  },
);

function pendingCard(balance: ReturnType<typeof paidOrder>["balance"]) {
  const payment = balance.payments[0]!;
  balance.payments = [{ ...payment, refunds: [] }];
  Object.assign(balance.payments[0]!, {
    refunds: [
      {
        id: "refund-1",
        dashboard: true,
        state: "pending",
        appliedAmount: "5.00",
        tipAmount: "0.00",
        createdAt: payment.createdAt,
        completedAt: null,
      },
    ],
  });
}

it("retires an open draft when another device starts a refund and keeps it closed on reopening", async () => {
  const { root, el, balance } = await openCardRefund();
  pendingCard(balance);
  el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
  expect(root.querySelector("[data-send-card]")).toBeNull();
  el.orderId = null;
  await el.updateComplete;
  el.orderId = "bill-1";
  await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
  expect(root.querySelector("[data-refund-card], [data-keep-tip]")).toBeNull();
});

it("does not submit after sign-in when a refund is now waiting", async () => {
  const { root, el, balance, signIn, refundOrderOverpayment } = await openCardRefund("manual");
  const complete = signIn.getMockImplementation()!;
  signIn.mockImplementationOnce(async (input) => {
    pendingCard(balance);
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.textContent).toContain("Waiting for the card provider");
    return complete(input);
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-record]")!.click();
  await expect
    .poll(() => root.querySelector("wt-form-actions wt-button:last-child")?.textContent?.trim())
    .toBe("Check again");
  await expect
    .poll(
      () =>
        root.querySelector<HTMLElement & { loading: boolean }>(
          "wt-form-actions wt-button:last-child",
        )?.loading,
    )
    .toBe(false);
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
});

it("validates on press and keeps the requested amount while sending only the card share", async () => {
  const { root, el, refundOrderOverpayment } = await openCardRefund("reader", true);
  const field = root.querySelector("wt-price-input")!;
  const send = root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-send-card]")!;
  const type = (value: string) => {
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    return el.updateComplete;
  };
  await type("6.00");
  expect.soft(send.textContent?.trim()).toBe("Refund");
  await type("");
  expect.soft(send.textContent?.trim()).toBe("Refund");
  expect.soft(field.error).toBe("");
  expect.soft(send.disabled).toBe(false);
  send.click();
  await el.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.required).toBe(true);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(field.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect.soft(root.activeElement === field).toBe(true);
  expect(send.disabled).toBe(true);
  await type("6.00");
  expect.soft(field.error).toBe("The amount must be over 0 and up to €5.00.");
  expect(send.disabled).toBe(true);
  await type("4.00");
  root.querySelectorAll("wt-choice-tile")[1]!.click();
  await el.updateComplete;
  expect(field.value).toBe("4.00");
  expect(send.textContent?.trim()).toBe("Refund €2.00");
  expect(root.querySelector("[data-left]")?.textContent).toBe("€3.00 left to refund.");
  send.click();
  await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(1);
  expect(refundOrderOverpayment).toHaveBeenCalledWith(
    "bill-1",
    "q",
    expect.objectContaining({ appliedAmount: "2.00" }),
  );
});

it("returns only the kept part of a card tip, leaving the ordinary tip alone", async () => {
  const { root, refundOrderOverpayment } = await openCardRefund("reader", false, true);
  expect(root.querySelectorAll("wt-dialog")[1]?.heading).toBe("Refund €5.00 tip on Bill 2");
  expect(root.textContent).not.toContain("Reason");
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => refundOrderOverpayment.mock.calls)
    .toEqual([
      [
        "bill-1",
        "p",
        {
          submissionId: expect.any(String),
          keptTip: true,
          tipAmount: "5.00",
          reason: "Tip",
        },
      ],
    ]);
});

it("shows the remaining tip after a partial refund without repeating the saved reason", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund("reader", false, true);
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
  await el.updateComplete;
  const payment = balance.payments[0]!;
  const complete = refundOrderOverpayment.getMockImplementation()!;
  refundOrderOverpayment.mockImplementationOnce(async () => {
    Object.assign(payment, {
      tip: "5.00",
      refunds: [
        {
          state: "completed",
          reason: "Tip",
          appliedAmount: "0.00",
          tipAmount: "2.00",
          keptTipAmount: "2.00",
          createdAt: payment.createdAt,
          completedAt: payment.createdAt,
        },
      ],
    });
    balance.tips = "3.00";
    Object.assign(balance.refundDestinations, {
      keptTip: ["cash", "card"].map((method) => ({
        method,
        paymentId: "p",
        available: true,
        maximum: "3.00",
      })),
    });
    return complete();
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => root.querySelector("[data-refund-card]")?.textContent?.trim())
    .toBe("Refund €3.00");
  expect(refundOrderOverpayment).toHaveBeenCalledWith(
    "bill-1",
    "p",
    expect.objectContaining({ tipAmount: "2.00" }),
  );
  const history = root.querySelector(".payments")!.textContent!.replace(/\s+/g, " ");
  const row = [...root.querySelectorAll("wt-menu-row")].find(
    (item) => item.label === "Tip refunded to the card",
  );
  expect(row?.value).toBe("−€2.00");
  expect(history).toMatch(/Tip\s*€3.00/);
  expect(row?.description).not.toContain("Reason:");
});

it("stops a tip refund if sign-in reveals an equal overpayment instead", async () => {
  const { root, el, balance, refundOrderOverpayment, signIn } = await openCardRefund(
    "manual",
    false,
    true,
  );
  const complete = signIn.getMockImplementation()!;
  signIn.mockImplementationOnce(async (input) => {
    Object.assign(balance, paidOrder("manual").balance);
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector("[data-keep-tip]")).toBeTruthy();
    return complete(input);
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await el.updateComplete;
  root
    .querySelector("wt-switch")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-record]")!.click();
  await expect
    .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
    .toBe("The refundable tip has changed.");
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
});

it("keeps the meal refund reason when the refund also includes a kept tip", async () => {
  const { root, el, balance } = await openCardRefund("reader", false, true);
  const payment = balance.payments[0]!;
  Object.assign(payment, {
    refunds: [
      {
        state: "completed",
        reason: "Cold food",
        appliedAmount: "10.00",
        tipAmount: "5.00",
        keptTipAmount: "5.00",
        createdAt: payment.createdAt,
        completedAt: payment.createdAt,
      },
    ],
  });
  Object.assign(balance.refundDestinations, { keptTip: [] });
  el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect
    .poll(
      () =>
        [...root.querySelectorAll("wt-menu-row")].find((row) => row.value === "−€15.00")
          ?.description,
    )
    .toContain("Reason: Cold food");
});

it.each(["bill.refund_exceeds_payment", "bill.overpaid_changed"])(
  "retires the tip offer when another refund wins before the live update (%s)",
  async (code) => {
    const cash = code === "bill.overpaid_changed";
    const { root, el, refundOrderOverpayment } = await openCardRefund("reader", false, true, cash);
    if (cash) {
      root
        .querySelector("wt-combobox")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
      await el.updateComplete;
    }
    refundOrderOverpayment.mockRejectedValueOnce({ code });
    root.querySelector<HTMLElement>("[data-send-card]")!.click();
    await expect
      .poll(() => root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error)
      .toBe("The refundable tip has changed.");
    expect(root.querySelector("[data-send-card]")).toBeNull();
  },
);

it("keeps the remembered drawer for a refund immediately after Keep as tip", async ({
  onTestFinished,
}) => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.setItem(key, "bar");
  onTestFinished(() => localStorage.removeItem(key));
  const { root, el, balance } = await openCardRefund("cash", false, false, true);
  root
    .querySelector("wt-price-input")!
    .closest("wt-dialog")!
    .querySelector<HTMLElement>('wt-button[slot="cancel"]')!
    .click();
  await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
  vi.spyOn(el.api, "getOrderMoney").mockImplementation(() => new Promise(() => {}));
  const kept = {
    ...balance,
    overpaid: "0.00",
    tips: "5.00",
    refundDestinations: { overpaid: [], keptTip: balance.refundDestinations.overpaid },
  };
  Reflect.deleteProperty(kept, "drawers");
  Object.assign(el.api, { keepOrderOverpayment: async () => kept });
  root.querySelector<HTMLElement>("[data-keep-tip]")!.click();
  await expect.poll(() => root.querySelector("[data-keep-tip]")).toBeNull();
  root.querySelector<HTMLElement>("[data-refund-card]")!.click();
  await el.updateComplete;
  expect(root.querySelector("wt-combobox")).toMatchObject({ value: "bar" });
});

it("keeps the card until it answers and starts the remaining refund on Cash", async ({
  onTestFinished,
}) => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.setItem(key, "bar");
  onTestFinished(() => localStorage.removeItem(key));
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund(
    "reader",
    true,
    false,
    true,
  );
  root.querySelector<HTMLElement>('[data-way="p"]')!.click();
  await el.updateComplete;
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
  await el.updateComplete;
  vi.spyOn(el.api, "getOrderMoney").mockImplementation(() => new Promise(() => {}));
  let complete!: () => void;
  const reply = new Promise<void>((resolve) => {
    complete = resolve;
  });
  refundOrderOverpayment.mockImplementationOnce(async () => {
    await reply;
    balance.overpaid = "3.00";
    balance.received = "33.00";
    const [cash, card] = balance.refundDestinations.overpaid;
    Object.assign(cash!, {
      maximum: "3.00",
      shares: [
        { paymentId: "p", amount: "1.00" },
        { paymentId: "q", amount: "2.00" },
      ],
    });
    card!.maximum = "1.00";
    const replyBalance = { ...balance };
    Reflect.deleteProperty(replyBalance, "drawers");
    return { balance: replyBalance, refund: { state: "completed", refusalReason: "" } };
  });
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => refundOrderOverpayment.mock.calls)
    .toEqual([["bill-1", "p", expect.objectContaining({ appliedAmount: "2.00" })]]);
  expect(root.querySelector('[data-way="p"]')).toMatchObject({ selected: true });
  complete();
  const refund = () => root.querySelector<HTMLElement>("[data-refund-card]");
  await expect.poll(() => refund()?.textContent?.trim()).toBe("Refund €3.00");
  refund()!.click();
  await el.updateComplete;
  expect(root.querySelector('[data-way="cash"]')).toMatchObject({ selected: true });
  expect(root.querySelector('wt-combobox[name="drawer"]')).toMatchObject({ value: "bar" });
  expect(root.querySelector("[data-send-card]")?.textContent?.trim()).toBe("Refund €3.00");
});

const outside = <T extends object>(ways: T[]) =>
  ways.push({ ...ways[0]!, method: "outside_waitron" });

it.each([
  ["a cash payment", ["cash", false, false, true], { reason: "Overpaid", appliedAmount: "5.00" }],
  ["a card payment", ["reader"], { reason: "Overpaid", appliedAmount: "5.00" }],
  [
    "a cash and a card payment",
    ["reader", true, false, true],
    { reason: "Overpaid", appliedAmount: "5.00", split: true },
  ],
  [
    "a kept tip",
    ["reader", false, true, true],
    { reason: "Tip", keptTip: true, tipAmount: "5.00" },
  ],
] as [string, Parameters<typeof openCardRefund>, object][])(
  "records %s as refunded outside Waitron, offered last and never chosen first",
  async (_, order, request) => {
    const { root, el, balance, signIn, refundOrderOverpayment } = await openCardRefund(...order);
    const offers: { overpaid: object[]; keptTip?: object[] } = balance.refundDestinations;
    const ways = offers.keptTip ?? offers.overpaid;
    outside(ways);
    el.requestUpdate();
    await el.updateComplete;
    const tiles = [...root.querySelectorAll("wt-choice-tile")];
    expect(tiles.map((tile) => tile.selected)).toEqual(ways.map((_, index) => index === 0));
    expect(tiles.at(-1)).toMatchObject({ label: "Outside Waitron", hint: "up to €5.00" });
    tiles.at(-1)!.click();
    await el.updateComplete;
    expect(root.querySelector("wt-combobox")).toBeNull();
    const send = root.querySelector<HTMLElement>("[data-send-card]")!;
    expect(send.textContent?.trim()).toBe("Record €5.00 refunded");
    send.click();
    await expect
      .poll(() => refundOrderOverpayment.mock.calls)
      .toEqual([
        [
          "bill-1",
          "p",
          { submissionId: expect.any(String), balanceSeen: "5.00", outside: true, ...request },
        ],
      ]);
    expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "sale.refund" }));
  },
);

it.each([
  ["cash", "8.00", "p", { drawer: "bar" }, 1, "Guests €5.00 · Acme €3.00"],
  ["cash", "3.00", "p", { drawer: "bar" }, 0, "Paid by guests"],
  ["outside_waitron", "3.00", "q", { outside: true }, 1, "Paid by Acme"],
])("refunds a booking's part of the extra: %s %s", async (way, amount, id, how, signIns, whose) => {
  const { root, el, signIn, ...opened } = await openCardRefund("booked", false, false, true);
  const change = async (field: string, value: string) => {
    root.querySelector(field)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  await change("wt-price-input", amount);
  const tile = root.querySelector(`[data-way=${way}]`)!;
  expect(tile.textContent!.replace(/\s+/g, " ").trim()).toBe(whose);
  if (way === "cash") await change("wt-combobox[name=drawer]", "bar");
  else root.querySelector<HTMLElement>(`[data-way=${way}]`)!.click();
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const sent = { appliedAmount: amount, balanceSeen: "8.00", split: true, ...how };
  const request = { submissionId: expect.any(String), reason: "Overpaid", ...sent };
  await expect
    .poll(() => opened.refundOrderOverpayment.mock.calls)
    .toEqual([["bill-1", id, request]]);
  expect(signIn).toHaveBeenCalledTimes(signIns);
});

it.each([
  ["card", undefined, {}],
  ["cash", "cash", { balanceSeen: "5.00", drawer: "none", cashInstead: true }],
])("refunds a booking paid on the card reader to its %s", async (_, press, how) => {
  const { root, el, signIn, ...opened } = await openCardRefund("reader-booking");
  const chosen = () =>
    [...root.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>("[data-way]")]
      .filter(({ selected }) => selected)
      .map(({ label }) => label);
  expect(chosen()).toEqual(["Card ending 4242"]);
  if (press) root.querySelector<HTMLElement>(`[data-way=${press}]`)!.click();
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const request = { submissionId: expect.any(String), reason: "Overpaid", appliedAmount: "5.00" };
  await expect
    .poll(() => opened.refundOrderOverpayment.mock.calls)
    .toEqual([["bill-1", "p", { ...request, ...how }]]);
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "sale.refund" }));
});

it("keeps as a tip only what a booking's payment does not hold", async () => {
  const { root, el, balance } = await openCardRefund("booked", false, false, true);
  const keepOrderOverpayment = vi.fn(async () => balance);
  Object.assign(el.api, { keepOrderOverpayment });
  const keep = root.querySelector<HTMLElement>("[data-keep-tip]")!;
  expect(keep.textContent?.trim()).toBe("Keep €5.00 as tip");
  keep.click();
  const kept = ["bill-1", expect.any(String), "5.00"];
  await expect.poll(() => keepOrderOverpayment.mock.calls).toEqual([kept]);
});

it.each(["kept", "refused", "reopened", "closed"])(
  "leaves only Check again when Keep as tip gets no answer, then %s",
  async (then) => {
    const { root, el, balance } = await openCardRefund();
    const kept = { ...balance, overpaid: "0.00", tips: "5.00" };
    const keepOrderOverpayment = vi.fn(async () => kept);
    let lose!: (error: unknown) => void;
    keepOrderOverpayment.mockReturnValueOnce(new Promise((_, reject) => (lose = reject)));
    Object.assign(el.api, { keepOrderOverpayment });
    root.querySelector<HTMLElement>("wt-dialog:not(.details) [slot=cancel]")!.click();
    await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
    const read = vi.spyOn(el.api, "getOrderMoney");
    const keep = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-tip]")!;
    const refund = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-refund-card]")!;
    const label = keep.textContent;
    keep.focus();
    keep.click();
    const actions = () => root.querySelector("wt-form-actions")!;
    await expect.poll(() => keepOrderOverpayment.mock.calls.length).toBe(1);
    await el.updateComplete;
    keep.shadowRoot!.querySelector("button")!.click();
    expect(root.querySelector("[data-keep-tip]")).toBe(keep);
    expect(keep.textContent).toBe(label);
    expect([keep.loading, keep.disabled, root.activeElement === keep]).toEqual([true, false, true]);
    expect([refund.loading, refund.disabled]).toEqual([false, true]);
    expect(actions().textContent).not.toContain("Check again");
    if (then === "closed") {
      el.orderId = null;
      await el.updateComplete;
    }
    lose({ code: "connection.timed_out" });
    if (then === "closed") {
      await new Promise((done) => setTimeout(done));
      el.orderId = "bill-1";
    }
    await expect.poll(() => actions().error).toBe("The box did not answer.");
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(0);
    await el.updateComplete;
    expect(actions().error).toBe("The box did not answer.");
    expect(root.querySelector("[data-refund-card], [data-keep-tip]")).toBeNull();
    if (then !== "closed")
      expect(root.querySelector(".details")!.shadowRoot!.activeElement?.localName).toBe("h2");
    const check = root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!;
    expect(check.textContent?.trim()).toBe("Check again");
    const sent = ["bill-1", expect.any(String), "5.00"];
    expect(keepOrderOverpayment.mock.calls).toEqual([sent]);
    if (then === "reopened") {
      const order = await el.api.getOrder("bill-1");
      vi.spyOn(el.api, "getOrder").mockResolvedValue({
        ...order,
        row: { ...order.row, status: "open", saleId: "sale-1" },
      });
      el.api.liveData.invalidate([{ type: "working_orders" }]);
      await expect.poll(() => root.querySelector("[data-refund-card]")).toBeTruthy();
      expect(actions().textContent).not.toContain("Check again");
      return;
    }
    if (then === "refused")
      keepOrderOverpayment.mockRejectedValueOnce({ code: "bill.overpaid_changed" });
    check.click();
    await expect.poll(() => keepOrderOverpayment.mock.calls.length).toBe(2);
    expect(keepOrderOverpayment.mock.calls[1]).toEqual(keepOrderOverpayment.mock.calls[0]);
    await expect.poll(() => actions().textContent).not.toContain("Check again");
    if (then === "refused") expect(actions().error).toContain("has changed");
    else expect(actions().error).toBe("");
  },
);

it.each(["reply", "refusal", "live read, its reply then lost"])(
  "leaves nothing to check once Keep as tip is settled by its %s",
  async (seen) => {
    const { root, el, balance } = await openCardRefund();
    const kept = { ...balance, overpaid: "0.00", tips: "5.00" };
    let answer!: (value: typeof kept) => void;
    let lose!: (error: unknown) => void;
    const reply = new Promise((resolve, reject) => ([answer, lose] = [resolve, reject]));
    const keepOrderOverpayment = vi.fn(() => reply);
    Object.assign(el.api, { keepOrderOverpayment });
    root.querySelector<HTMLElement>("wt-dialog:not(.details) [slot=cancel]")!.click();
    await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
    const keep = root.querySelector<HTMLElement>("[data-keep-tip]")!;
    keep.focus();
    keep.click();
    await expect.poll(() => keepOrderOverpayment.mock.calls.length).toBe(1);
    Object.assign(el.api, { getOrderMoney: async () => kept });
    if (seen === "reply") answer(kept);
    else if (seen === "refusal") lose({ code: "bill.overpaid_changed" });
    else el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector("[data-keep-tip]")).toBeNull();
    const focused = () => root.querySelector(".details")!.shadowRoot!.activeElement?.localName;
    if (seen === "live read, its reply then lost") {
      Object.assign(el.api, { getOrderMoney: () => new Promise(() => undefined) });
    } else await expect.poll(focused).toBe("h2");
    lose({ code: "connection.timed_out" });
    await new Promise((done) => setTimeout(done));
    await el.updateComplete;
    const actions = root.querySelector("wt-form-actions")!;
    if (seen === "refusal") expect(actions.error).toContain("has changed");
    else expect(actions.error).toBe("");
    expect(actions.textContent).not.toContain("Check again");
    expect(keepOrderOverpayment).toHaveBeenCalledTimes(1);
  },
);

it.each(["", "TX1"])("repeats only the request sent with the note %j", async (note) => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund();
  const sent = refundOrderOverpayment.mock.calls as unknown as { outsideNote?: string }[][];
  outside(balance.refundDestinations.overpaid);
  await noteOutside(el, ` ${note} `);
  let lose!: (error: Error) => void;
  refundOrderOverpayment.mockReturnValueOnce(new Promise((_, reject) => (lose = reject)));
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect.poll(() => sent.length).toBe(1);
  el.orderId = null;
  await el.updateComplete;
  el.orderId = "bill-1";
  const again = () => root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child");
  await expect.poll(() => again()?.textContent?.trim()).toBe("Check again");
  lose(new Error());
  await expect.poll(again).toMatchObject({ loading: false });
  expect(root.querySelector("[data-refund-card], [name=outside-note]")).toBeNull();
  again()!.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0]![2]!.outsideNote).toBe(note || undefined);
});

it("offers a refund when only Outside Waitron can give the money back", async () => {
  const { root, el, balance } = await openCardRefund();
  balance.refundDestinations.overpaid[0]!.method = "outside_waitron";
  el.requestUpdate();
  await el.updateComplete;
  expect(root.querySelector("[data-keep-tip]")).toBeTruthy();
  expect(root.querySelector("[data-refund-card]")).toBeTruthy();
});

it.each([390, 1280])(
  "keeps the refund window still when Cash from goes and money is left to refund (%i px)",
  async (width) => {
    const size = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(width, 844);
      const { root, el, balance } = await openCardRefund("reader", true, false, true);
      const ways = balance.refundDestinations.overpaid;
      ways.push({
        ...ways[1]!,
        paymentId: "q",
        available: false,
        ...{ reason: { code: "refund.provider_balance_unavailable" } },
      });
      outside(ways);
      el.requestUpdate();
      await el.updateComplete;
      // In a wider font this label takes two lines, which may change the height.
      root.querySelector<HTMLElement>("[data-send-card]")!.style.whiteSpace = "nowrap";
      const field = root.querySelector("wt-price-input")!;
      const window = field.closest("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      const places = () =>
        [
          window,
          field,
          root.querySelector("[data-way=cash]")!,
          root.querySelector("[data-send-card]")!,
        ]
          .map((part) => part.getBoundingClientRect())
          .map(({ top, height }) => [top, height]);
      await expect.poll(() => window.getBoundingClientRect().height).toBeGreaterThan(300);
      const before = places();
      root.querySelector<HTMLElement>("[data-way=outside_waitron]")!.click();
      await el.updateComplete;
      expect(root.querySelector("wt-combobox")).toBeNull();
      expect(places()).toEqual(before);
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
      await el.updateComplete;
      expect(root.querySelector("[data-left]")?.textContent).toBe("€3.00 left to refund.");
      expect(places()).toEqual(before);
      Reflect.get(balance, "drawers").length = 0;
      root.querySelector<HTMLElement>("[data-way=cash]")!.click();
      await el.updateComplete;
      expect(places()).toEqual(before);
    } finally {
      await page.viewport(...size);
    }
  },
);

it("shows a refusal under the money left to refund, 12 px above the buttons", async () => {
  const { root, el, refundOrderOverpayment } = await openCardRefund();
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "3.00" } }));
  await el.updateComplete;
  refundOrderOverpayment.mockRejectedValueOnce({ code: "waiter_float.refund_at_till" });
  const send = root.querySelector<HTMLElement>("[data-send-card]")!;
  send.click();
  const line = () =>
    [send.closest("wt-form-actions")!, send.closest("wt-dialog")!]
      .map((part) => part.shadowRoot!.querySelector(".form-message"))
      .find(Boolean);
  await expect.poll(line).toBeTruthy();
  const left = root.querySelector("[data-left]")!;
  expect(left.textContent).toBe("€2.00 left to refund.");
  const { top, bottom } = line()!.getBoundingClientRect();
  expect(left.getBoundingClientRect().bottom).toBeLessThanOrEqual(top);
  expect(send.getBoundingClientRect().top - bottom).toBeCloseTo(12, 0);
});

it("asks nothing about cash that was never put in a drawer", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund(
    "cash",
    false,
    false,
    true,
  );
  root
    .querySelector("wt-combobox")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  Object.assign(balance.payments[0]!, { uncountedCash: true });
  el.requestUpdate();
  await el.updateComplete;
  expect(root.querySelector("wt-combobox")).toBeNull();
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect
    .poll(() => refundOrderOverpayment.mock.calls)
    .toEqual([["bill-1", "p", expect.objectContaining({ drawer: "none" })]]);
});

it("opens a short cash source list directly on the choices", async () => {
  const { root } = await openCardRefund("reader", true, false, true);
  const drawer = root.querySelector("wt-combobox")!;
  const list = drawer.shadowRoot!;
  list.querySelector<HTMLElement>('[role="combobox"]')!.click();
  await drawer.updateComplete;
  expect(list.querySelectorAll('[role="option"]')).toHaveLength(2);
  expect(list.querySelector(".search")).toBeNull();
});

it("requires a cash source then sends one mixed refund and remembers the drawer", async () => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.removeItem(key);
  try {
    const { root, el, refundOrderOverpayment, signIn } = await openCardRefund(
      "reader",
      true,
      false,
      true,
    );
    expect(root.querySelector('[data-way="cash"]')).toMatchObject({ selected: true });
    const drawer = root.querySelector("wt-combobox")!;
    const [cash, card] = root.querySelectorAll("wt-choice-tile");
    expect(drawer.getBoundingClientRect().top - cash!.getBoundingClientRect().bottom).toBe(8);
    expect(card!.getBoundingClientRect().top - drawer.getBoundingClientRect().bottom).toBe(8);
    expect(drawer.options).toEqual([
      { value: "bar", label: "Bar drawer" },
      { value: "side", label: "Side drawer" },
    ]);
    expect(drawer.value).toBe("");
    const send = root.querySelector<HTMLElement>("[data-send-card]")!;
    send.click();
    await el.updateComplete;
    expect(drawer).toMatchObject({ invalid: true, error: "" });
    expect(root.activeElement === drawer).toBe(true);
    expect(send).toMatchObject({ disabled: true });
    expect(refundOrderOverpayment).not.toHaveBeenCalled();
    drawer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    await el.updateComplete;
    expect(localStorage.getItem(key)).toBeNull();
    send.click();
    await expect.poll(() => localStorage.getItem(key)).toBe("bar");
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(refundOrderOverpayment).toHaveBeenCalledExactlyOnceWith("bill-1", "p", {
      submissionId: expect.any(String),
      reason: "Overpaid",
      appliedAmount: "5.00",
      balanceSeen: "5.00",
      drawer: "bar",
      cashInstead: true,
      split: true,
    });
  } finally {
    localStorage.removeItem(key);
  }
});

it("sends the chosen drawer after it has gone, clears it when refused, then sends none", async () => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.setItem(key, "bar");
  try {
    const { root, el, balance, refundOrderOverpayment } = await openCardRefund(
      "reader",
      false,
      true,
      true,
    );
    const drawer = root.querySelector("wt-combobox")!;
    expect(drawer.value).toBe("bar");
    Object.assign(balance, { drawers: [{ id: "side", name: "Side" }] });
    refundOrderOverpayment.mockRejectedValueOnce({ code: "drawer.assignment_changed" });
    const send = root.querySelector<HTMLElement>("[data-send-card]")!;
    send.click();
    await expect.poll(() => drawer.error).toBe("That drawer is unavailable.");
    expect(root.activeElement === drawer).toBe(true);
    expect(drawer.value).toBe("");
    await expect.poll(() => drawer.options).toEqual([{ value: "side", label: "Side drawer" }]);
    expect(drawer.value).toBe("");
    drawer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "side" } }));
    await el.updateComplete;
    expect(drawer.error).toBe("");
    Object.assign(balance, { drawers: [] });
    refundOrderOverpayment.mockRejectedValueOnce({ code: "drawer.assignment_changed" });
    el.api.liveData.invalidate([{ type: "refunds" }]);
    await expect.poll(() => root.querySelector("wt-combobox")).toBeNull();
    expect(drawer.isConnected).toBe(false);
    expect(send.closest("wt-form-actions")!.error).toBe("");
    send.click();
    await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(2);
    expect(refundOrderOverpayment).toHaveBeenLastCalledWith(
      "bill-1",
      "p",
      expect.objectContaining({ drawer: "side" }),
    );
    await expect
      .poll(() => send.closest("wt-form-actions")!.error)
      .toBe("That drawer is unavailable.");
    send.click();
    await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(3);
    expect(refundOrderOverpayment).toHaveBeenLastCalledWith("bill-1", "p", {
      submissionId: expect.any(String),
      keptTip: true,
      tipAmount: "5.00",
      reason: "Tip",
      balanceSeen: "5.00",
      drawer: "none",
      cashInstead: true,
    });
    expect(localStorage.getItem(key)).toBe("bar");
  } finally {
    localStorage.removeItem(key);
  }
});

it.each([true, false])(
  "retires the old draft and allows excess recovery when the bill reopens (lost reply: %s)",
  async (lost) => {
    const { el, root, refundOrderOverpayment } = await openCardRefund();
    const error = () => root.querySelector("wt-form-actions")?.error;
    if (lost) {
      refundOrderOverpayment.mockRejectedValueOnce(new Error());
      root.querySelector<HTMLElement>("[data-send-card]")!.click();
      await expect.poll(error).toBe("The box did not answer.");
    }
    const order = await el.api.getOrder("bill-1");
    vi.spyOn(el.api, "getOrder").mockResolvedValue({
      ...order,
      row: { ...order.row, status: "open", saleId: "sale-1" },
    });
    el.api.liveData.invalidate([{ type: "working_orders" }]);
    await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
    expect(root.querySelector("[data-keep-tip]")).toBeNull();
    if (lost) {
      expect(root.querySelector("wt-form-actions")?.textContent).toContain("Check again");
      root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!.click();
      await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(2);
      expect(refundOrderOverpayment.mock.calls[1]).toEqual(refundOrderOverpayment.mock.calls[0]);
      return;
    }
    root.querySelector<HTMLElement>("[data-refund-card]")!.click();
    await el.updateComplete;
    root
      .querySelector("wt-price-input")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
    await el.updateComplete;
    const read = vi.spyOn(el.api, "getOrderMoney");
    el.api.liveData.invalidate([{ type: "working_orders" }, { type: "refunds" }]);
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(0);
    const send = root.querySelector<HTMLElement>("[data-send-card]");
    expect(send?.textContent).toContain("Refund €2.00");
    send!.click();
    await expect.poll(() => refundOrderOverpayment.mock.calls.length).toBe(1);
    expect(refundOrderOverpayment).toHaveBeenCalledWith("bill-1", "p", {
      appliedAmount: "2.00",
      reason: "Overpaid",
      submissionId: expect.any(String),
    });
  },
);

it.each([false, true])(
  "offers no refund for a kept tip alone after reopening (lost reply: %s)",
  async (lost) => {
    const { el, root, refundOrderOverpayment } = await openCardRefund("reader", false, true);
    if (lost) {
      refundOrderOverpayment.mockRejectedValueOnce(new Error());
      root.querySelector<HTMLElement>("[data-send-card]")!.click();
      await expect
        .poll(() => root.querySelector("wt-form-actions")?.textContent)
        .toContain("Check again");
    }
    const order = await el.api.getOrder("bill-1");
    vi.spyOn(el.api, "getOrder").mockResolvedValue({
      ...order,
      row: { ...order.row, status: "open", saleId: "sale-1" },
    });
    el.api.liveData.invalidate([{ type: "working_orders" }]);
    await expect.poll(() => root.querySelector("[data-send-card]")).toBeNull();
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.textContent)
      .not.toContain("Check again");
    expect(root.querySelector("[data-refund-card], [data-keep-tip]")).toBeNull();
  },
);

it("reports a withdrawn drawer when checking an unanswered refund", async () => {
  const { root, el, refundOrderOverpayment } = await openCardRefund("cash", false, false, true);
  refundOrderOverpayment
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce({ code: "drawer.assignment_changed" });
  root
    .querySelector("wt-combobox")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  await el.updateComplete;
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const error = () => root.querySelector("wt-form-actions")?.error;
  await expect.poll(error).toBe("The box did not answer.");
  root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!.click();
  await expect.poll(error).toBe("That drawer is unavailable.");
});

it("repeats a single cash refund with its original drawer and id after a lost reply", async () => {
  const key = "waitron-dashboard-document-printer:drawer";
  localStorage.removeItem(key);
  try {
    const { root, el, refundOrderOverpayment, signIn } = await openCardRefund(
      "cash",
      false,
      false,
      true,
    );
    refundOrderOverpayment.mockRejectedValueOnce(new Error());
    root
      .querySelector("wt-combobox")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    await el.updateComplete;
    root.querySelector<HTMLElement>("[data-send-card]")!.click();
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe("The box did not answer.");
    expect(localStorage.getItem(key)).toBeNull();
    expect(root.querySelector("[data-send-card], [data-refund-card]")).toBeNull();
    expect(refundOrderOverpayment).toHaveBeenCalledExactlyOnceWith("bill-1", "p", {
      submissionId: expect.any(String),
      reason: "Overpaid",
      appliedAmount: "5.00",
      balanceSeen: "5.00",
      drawer: "bar",
    });
    const original = structuredClone(refundOrderOverpayment.mock.calls[0]);
    localStorage.setItem(key, "other");
    const check = root.querySelector<HTMLElement>("wt-form-actions wt-button:last-child")!;
    expect(check.textContent?.trim()).toBe("Check again");
    check.click();
    await expect.poll(() => localStorage.getItem(key)).toBe("bar");
    expect(refundOrderOverpayment.mock.calls).toEqual([original, original]);
    expect(signIn).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem(key);
  }
});

it("explains why cash from a waiter's float needs a drawer", async () => {
  const { root, el, balance, refundOrderOverpayment } = await openCardRefund(
    "cash",
    false,
    false,
    true,
  );
  refundOrderOverpayment.mockRejectedValueOnce({ code: "waiter_float.refund_at_till" });
  Object.assign(balance, { drawers: [] });
  el.api.liveData.invalidate([{ type: "refunds" }]);
  await expect.poll(() => root.querySelector("wt-combobox")).toBeNull();
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const error = () =>
    root.querySelectorAll("wt-dialog")[1]?.querySelector("wt-form-actions")?.error;
  await expect.poll(error).toBeTruthy();
  expect
    .soft(error())
    .toBe(
      "This refund was not made: cash taken into a waiter’s float can be refunded in cash only from a drawer.",
    );
  expect(refundOrderOverpayment).toHaveBeenCalledExactlyOnceWith(
    "bill-1",
    "p",
    expect.objectContaining({ drawer: "none" }),
  );
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "4.00" } }));
  await el.updateComplete;
  expect(error()).toBe("");
});

it("follows a cash opening without a push and keeps the recorded refund when the drawer fails", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    setLocale("en-GB");
    const { detail, balance } = paidOrder();
    let opening = "waiting";
    const getOrderMoney = vi.fn(async () => ({
      ...balance,
      overpaid: "0.00",
      received: "30.00",
      payments: [
        {
          ...balance.payments[0],
          refunds: [
            {
              id: "cash",
              state: "completed",
              method: "cash",
              appliedAmount: "5.00",
              tipAmount: "0.00",
              createdAt: detail.row.at,
              completedAt: detail.row.at,
              drawer: { name: "Bar", opening },
            },
          ],
        },
      ],
    }));
    const api = {
      liveData: new LiveData(),
      getOrder: async () => detail,
      getOrderMoney,
    } as unknown as DashboardApi;
    const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
      api,
      orderId: detail.row.id,
    });
    const root = el.shadowRoot!;
    const row = () =>
      root.querySelectorAll("wt-menu-row[data-history]")[1]?.shadowRoot?.textContent;
    await expect.poll(row).toContain("Bar drawer");
    expect(root.textContent).not.toContain("Drawer didn’t open");
    opening = "failed";
    vi.advanceTimersByTime(5_000);
    await expect.poll(() => root.textContent).toContain("Drawer didn’t open");
    expect(row()).toContain("Refunded in cash");
    expect(row()).toContain("−€5.00");
    vi.advanceTimersByTime(10_000);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getOrderMoney).toHaveBeenCalledTimes(2);
    opening = "unknown";
    api.liveData.invalidate([{ type: "print_jobs" }]);
    await expect.poll(() => root.textContent).not.toContain("Drawer didn’t open");
    expect(row()).toContain("Bar drawer");
  } finally {
    vi.useRealTimers();
  }
});

it("protects a typed use of the tip on Escape and drops it on Cancel", async () => {
  const { createLeaveCoordinator } = await import("@waitron/ui-core/unsaved-changes");
  const coordinator = createLeaveCoordinator(async () => "keep", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const tag = "dashboard-order-use-tip";
    const { el } = await mountWidget<HTMLElementTagNameMap[typeof tag]>(tag, {
      limit: "2.00",
      outstanding: "3.00",
    });
    const root = el.shadowRoot!;
    expect(root).toBeTruthy();
    expect(coordinator.isDirty()).toBe(false);
    const field = root.querySelector("wt-price-input")!;
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "1.00" } }));
    await el.updateComplete;
    expect(coordinator.isDirty()).toBe(true);
    const dialog = root.querySelector("wt-dialog")!;
    expect(await dialog.requestClose("escape")).toBe(false);
    expect(field.value).toBe("1.00");
    root.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
    await expect.poll(() => dialog.open).toBe(false);
    expect(coordinator.isDirty()).toBe(false);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});
