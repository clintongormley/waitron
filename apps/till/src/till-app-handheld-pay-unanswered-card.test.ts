import { segmentedButton } from "./widgets/test-helpers.js";
import { appText } from "../test/order-refusal.js";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtShareList, WtTopBar } from "@waitron/ui";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentResult,
  BillPaymentView,
} from "./api/payments-api.js";
import type { DeviceEquipment } from "./api/device-session-api.js";
import type { TillSplitEqually } from "./widgets/split-equally.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  stubApi,
  balanceOf,
  billOf,
  cash,
  dialog,
  closeBillPay,
  completedBillRefund,
  discardUnsavedLeave,
  emit,
  equipmentWith,
  SECOND_READER,
  money,
  paymentOf,
  shell,
  flush,
  inDialog,
  deviceSheet,
  deviceSheetOpen,
  openDeviceSheet,
  choosePayMethod,
  choosePayWay,
  answerOwnReceipt,
  openDialog,
  openTable,
  skipGuestBill,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  takenOf,
  text,
  till,
  type,
  guestsStillToPay,
  splitAmong,
  splitStart,
  paidScreen,
} from "../test/bill-pay-app.js";
import {
  invoiceOf,
  wholeCard,
  onPhone,
  openPhoneTable,
  nextGuestLabel,
  inOrder,
  pressPaySheet,
  ticketView,
  documentChoice,
  api,
  mountApp,
  sent,
} from "../test/handheld-pay-app.js";
import { pageEntry, settledAt } from "../test/window-back.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";

describe("till-app: a counter till's simulated card outcome", () => {
  it("sends the chosen declined outcome to the bill payment", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"] as CapabilityFlag[],
        activeReaders: [],
      }),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
      takeBillPayment: vi.fn().mockRejectedValue({ code: "card.declined" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    expect(sent()).toEqual([]);
    await press(el, "[data-demo-reader-declined]");

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ entry: "reader", simulationOutcome: "declined" });
  });
});

describe("till-app: a card the reader has not answered, on a handheld", () => {
  const share: AllocationPreview = { ...wholeCard, applied: "40.00", charged: "40.00" };
  const own = {
    id: "pay-own",
    submissionId: "sub-own",
    method: "card" as const,
    entry: "reader" as const,
    applied: "40.00",
    change: null,
    tendered: null,
  };
  const ownIs = (state: "pending" | "received" | "declined" | "failed") =>
    balanceOf({
      ...(state === "pending"
        ? { reserved: "40.00", outstanding: "80.00" }
        : state === "received"
          ? { received: "40.00", outstanding: "80.00" }
          : {}),
      payments: [paymentOf({ ...own, state })],
    });
  const PENDING_REREAD_MS = 5_000;
  const lateDecline = (el: TillApp) =>
    text(
      inDialog(el, "wt-dialog")!.shadowRoot!.querySelector(
        ".footer .form-message [data-pay-notice]",
      ),
    );
  const late = (key: "bill_pay.late_received" | "bill_pay.late_not_charged") =>
    t(key).replace("{amount}", money("40.00").replace(/\s/g, " "));

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A share of three sent from the phone and answered that the card is still at the reader, with
   * the interval clock faked from just before the send — and the timeout clock too, with
   * `timeouts`. */
  async function pendingShare(
    getBillBalance = vi.fn(async () => ownIs("pending")),
    timeouts = false,
    {
      stream,
      emailTransactionInvoice,
      ...overrides
    }: Partial<
      Pick<TillApi, "getTenderRefundAcknowledgment" | "listIncomingDepartmentTransfers">
    > & {
      stream?: ReturnType<typeof liveReadFixture>;
      emailTransactionInvoice?: TillApi["emailTransactionInvoice"];
    } = {},
  ) {
    getBillBalance.mockImplementation(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        ...overrides,
        ...(emailTransactionInvoice && {
          emailTransactionInvoice,
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ roles: equipmentWith(SECOND_READER).roles.slice(1) }),
          getInvoiceDeliveryOptions: vi
            .fn()
            .mockResolvedValue({ printers: [], emailAvailable: true }),
        }),
        ...(stream === undefined ? {} : { readLiveEvents: stream.read }),
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    if (emailTransactionInvoice) {
      await expect
        .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
        .not.toBeNull();
      await answerOwnReceipt(el, "yes");
      const root = dialog(el)!.shadowRoot!;
      await userEvent.click(
        segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email")!,
      );
      await userEvent.fill(
        root.querySelector('wt-input[name="email"]')!.shadowRoot!.querySelector("input")!,
        "ana@example.org",
      );
    }
    await choosePayMethod(el, "card");
    const charge = await readyBillCharge(el);
    if (stream !== undefined) {
      expect(stream.reads.at(-1)?.types).toContain("bill_payments");
      stream.event("ready");
      await flush(el);
      getBillBalance.mockResolvedValue(ownIs("pending"));
    }
    if (timeouts) {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
      charge.shadowRoot!.querySelector("button")!.click();
      await settleFaked(el);
    } else {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      await userEvent.click(charge);
      await vi.waitFor(() =>
        expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).not.toBeNull(),
      );
      await flush(el);
    }
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).not.toBeNull();
    getBillBalance.mockImplementation(async () => ownIs("pending"));
    const before = getBillBalance.mock.calls.length;
    return { el, order, reads: () => getBillBalance.mock.calls.length - before };
  }

  /** Lets the app's work run while the timeout clock is faked, where `flush` would wait forever. */
  async function settleFaked(el: TillApp): Promise<void> {
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
    }
  }

  async function tick(el: TillApp, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS);
      await flush(el);
    }
  }

  it("browser Back closes the second-card question on the same share", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    const charge = await readyBillCharge(el);
    const sharePath = location.pathname;
    const amount = text(inDialog(el, "[data-quiet-pay-amount]"));
    expect(sharePath).toMatch(/^\/app\/.*\/payment\/share$/);
    expect(amount).toBe(money("40.00"));
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await userEvent.click(charge);
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    expect(inDialog(el, 'input[name="way"]')).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] [data-pay-card-ask-take]")).not.toBeNull();
    const questionPath = sharePath.replace(/share$/, "second-card");
    expect(
      push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toEqual([questionPath]);

    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const sheet = await openDeviceSheet(el);
    const scanner = () => sheet.shadowRoot!.querySelector("till-equipment-scanner");
    await expect.poll(scanner).not.toBeNull();
    const windowEntry = await pageEntry(/window\/1$/);
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card/window/1"));
    history.back();
    await expect.poll(scanner).toBeNull();
    await settledAt(windowEntry.index - 1, questionPath);
    expect(inDialog(el, "[data-pay-card-ask]")).not.toBeNull();

    history.back();

    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(amount);
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    expect(sent()).toHaveLength(1);

    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    await choosePayMethod(el, "cash");
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "cash"));
    history.back();
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(location.pathname).toBe(sharePath);

    history.back();
    await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "split"));
    expect(sent()).toHaveLength(1);
  });

  it("the table button on the second-card question leaves Pay without a second charge", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    const bar = inDialog(el, "[data-quiet-pay] wt-top-bar")!;
    expect(bar).toHaveProperty("backLabel", dialog(el)!.tableName);
    emit(bar, "wt-back");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).not.toContain("/payment/");
    expect(sent()).toHaveLength(1);
  });

  it("Other card machine keeps its operation number when the second-card question closes", async () => {
    const { el } = await pendingShare();
    vi.mocked(api.takeBillPayment).mockRejectedValueOnce({ code: "device.forbidden_action" });
    await tick(el);
    await press(el, "[data-pay-next]");
    await readyBillCharge(el);
    await type(el, "externalRef", "OP-17");
    const tenderPath = location.pathname;
    expect(tenderPath).toMatch(/\/payment\/other-card$/);
    const question = () => inDialog(el, "[data-pay-card-ask]");
    const ref = () => inDialog(el, 'wt-input[name="externalRef"]');
    const openQuestion = async () => {
      const record = () => inDialog(el, "[data-pay-continue]");
      await expect.poll(() => record()?.disabled).toBe(false);
      pastEarlyPress();
      await userEvent.click(record()!);
      await expect.poll(question).not.toBeNull();
    };

    await openQuestion();
    await userEvent.keyboard("{Escape}");
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(tenderPath);
    expect(ref()).toHaveProperty("value", "OP-17");

    await openQuestion();
    await press(el, "[data-pay-card-ask-back]");
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(tenderPath);
    expect(ref()).toHaveProperty("value", "OP-17");

    await openQuestion();
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    const confirmation = vi.fn<(event: Event) => void>();
    dialog(el)!.addEventListener("bill-pay-confirm", confirmation);
    const take = () => inDialog(el, "[data-pay-card-ask-take]");
    await expect.poll(() => take()?.disabled).toBe(false);
    pastEarlyPress();
    await userEvent.click(take()!);
    await expect.poll(() => confirmation.mock.calls.length).toBe(1);
    expect(question()).toBeNull();
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toContain(tenderPath);
    expect(location.pathname).toBe(tenderPath);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(confirmation.mock.lastCall?.[0]).toMatchObject({
      detail: { manualCard: { entry: "manual", externalRef: "OP-17" } },
    });
  });

  async function secondCardWithAcknowledgment(method: "reader" | "manual") {
    const { getBillBalance: refundBalance, getTenderRefundAcknowledgment } = completedBillRefund();
    const getBillBalance = vi.fn<() => Promise<BillBalance>>();
    const { el } = await pendingShare(getBillBalance, false, { getTenderRefundAcknowledgment });
    const pending = ownIs("pending");
    const { payments } = await refundBalance("wo-4");
    getBillBalance.mockResolvedValue({ ...pending, payments: [...pending.payments, ...payments] });
    await tick(el);
    await press(el, "[data-pay-next]");
    const charge = await readyBillCharge(el);
    const sharePath = location.pathname;
    if (method === "reader") await userEvent.click(charge);
    else {
      await type(el, "externalRef", "OP-17");
      await press(el, "[data-pay-continue]");
    }
    const question = () => inDialog(el, "[data-pay-card-ask]");
    await expect.poll(question).not.toBeNull();
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const open = async () => {
      push.mockClear();
      await press(el, '[data-payment-refund-ack="refund-1"]');
      await expect.poll(acknowledgment).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));
    };
    return { el, sharePath, question, acknowledgment, open };
  }

  it("Escape and browser Back close only the acknowledgment above the second-card question", async () => {
    const { el, sharePath, question, acknowledgment, open } =
      await secondCardWithAcknowledgment("reader");
    for (const close of [() => userEvent.keyboard("{Escape}"), () => history.back()]) {
      await open();
      await close();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
      expect(question()).not.toBeNull();
    }
    history.back();
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("40.00"));
    expect(sent()).toHaveLength(1);
  });

  it.each(["manual", "reader"] as const)(
    "withdrawing %s closes the second-card question and acknowledgment",
    async (method) => {
      const { el, sharePath, question, acknowledgment, open } =
        await secondCardWithAcknowledgment(method);
      await open();
      if (method === "manual") dialog(el)!.takesManualCard = false;
      else dialog(el)!.takesReaderCard = false;

      await expect.poll(() => location.pathname).toBe(sharePath);
      await expect.poll(acknowledgment).toBeNull();
      expect(question()).toBeNull();
      history.back();
      await expect.poll(() => location.pathname).toBe(sharePath.replace(/share$/, "split"));
      expect(inDialog(el, "till-split-equally")).not.toBeNull();
      expect(sent()).toHaveLength(1);
    },
  );

  it.each(["locked reader", "Other card machine"] as const)(
    "losing the reader keeps the acknowledgment above the %s question",
    async (payment) => {
      const reader = payment === "locked reader";
      const { el, sharePath, question, acknowledgment, open } = await secondCardWithAcknowledgment(
        reader ? "reader" : "manual",
      );
      await open();
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => replace.mockRestore());
      const form = dialog(el)!;
      if (reader) form.confirmationLocked = true;
      form.takesReaderCard = false;
      await flush(el);

      expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));
      expect(acknowledgment()).not.toBeNull();
      expect(replace).not.toHaveBeenCalled();
      expect(sent()).toHaveLength(1);

      if (!reader) {
        await userEvent.keyboard("{Escape}");
        await expect.poll(acknowledgment).toBeNull();
        expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
        expect(question()).not.toBeNull();
      }
    },
  );

  it("closes QR when the second-card question loses Other card machine", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    const sharePath = location.pathname;
    await readyBillCharge(el);
    await type(el, "externalRef", "OP-17");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const sheet = await openDeviceSheet(el);
    const scanner = () => sheet.shadowRoot!.querySelector("till-equipment-scanner");
    await expect.poll(scanner).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card/window/1"));

    dialog(el)!.takesManualCard = false;

    await expect.poll(() => location.pathname).toBe(sharePath);
    await expect
      .poll(() => deviceSheet(el)?.shadowRoot!.querySelector("till-equipment-scanner"))
      .toBeNull();
    expect(inDialog(el, "[data-pay-card-ask]")).toBeNull();
  });

  it("warns, sending staff nowhere else, and reads the bill again every 5 seconds", async () => {
    const { el, reads } = await pendingShare();

    expect(text(inDialog(el, "[data-pay-uncertain-title]"))).toBe(t("bill_pay.uncertain_title"));
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
      t("bill_pay.uncertain").replace("{amount}", money("40.00")),
    );
    expect(text(inDialog(el, "[data-pay-uncertain]"))).toBe(
      `${t("bill_pay.uncertain_title")} ${t("bill_pay.uncertain").replace("{amount}", money("40.00"))}`,
    );
    expect(reads()).toBe(0);
    await tick(el);
    expect(reads()).toBe(1);
    await tick(el);
    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
  });

  it("reads a pending card on a ready feed or payment change and skips a healthy tick", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });

    const boundedReads = () =>
      vi.mocked(api.getBillBalance).mock.calls.filter(([, options]) => options?.signal).length;
    await tick(el);
    expect(reads()).toBe(0);
    expect(boundedReads()).toBe(1);
    getBillBalance.mockResolvedValue(ownIs("received"));
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);

    expect(reads()).toBe(1);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
    expect(paidScreen(el)?.sentence).toBe(t("paid.by_card").replace("{amount}", money("40.00")));
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    expect(boundedReads()).toBe(2);
  });

  it("catches up on a card result when a change to transfer access reopens the feed", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const listIncomingDepartmentTransfers = vi
      .fn()
      .mockResolvedValue({ receiving: false, requests: [] });
    const { el } = await pendingShare(getBillBalance, false, {
      stream,
      listIncomingDepartmentTransfers,
    });
    const current = stream.reads.at(-1)!;
    expect(current.types).toContain("department_transfer_requests");
    listIncomingDepartmentTransfers.mockRejectedValue({
      code: "device.forbidden_action",
      status: 403,
    });

    stream.event("change", '[{"type":"department_transfer_requests"}]');
    await expect.poll(() => stream.reads.at(-1)).not.toBe(current);
    expect(stream.reads.at(-1)!.types).not.toContain("department_transfer_requests");

    getBillBalance.mockResolvedValue(ownIs("received"));
    stream.event("ready");
    await flush(el);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("retries a failed live payment read at the next tick", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });
    const answer = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(answer.promise);
    getBillBalance.mockResolvedValue(ownIs("received"));

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    answer.reject(new TypeError("Failed to fetch"));
    await flush(el);
    expect(reads()).toBe(1);
    expect(vi.mocked(api.getBillBalance).mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
    expect(dialog(el)?.refusal).toBeNull();
    await tick(el);

    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("queues the latest live payment read behind the one already out", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });
    const answer = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(answer.promise);
    getBillBalance.mockResolvedValue(ownIs("received"));

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    expect(reads()).toBe(1);
    answer.resolve(ownIs("pending"));
    await flush(el);

    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("reads on connection loss and recovery and polls only while down", async () => {
    const stream = liveReadFixture();
    const { el, reads } = await pendingShare(undefined, false, { stream });
    const lost = stream.reads.at(-1)!;
    lost.end();
    await flush(el);
    expect(reads()).toBe(1);
    await tick(el);
    expect(reads()).toBe(2);

    // The first reconnect itself waits one second, the default poll deadline.
    await expect.poll(() => stream.reads.at(-1), { timeout: 2000 }).not.toBe(lost);
    stream.event("ready");
    await flush(el);
    expect(reads()).toBe(3);
    await tick(el);
    expect(reads()).toBe(3);
  });

  it("sends no second read while the one before is still out", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockImplementation(() => new Promise<BillBalance>(() => {}));

    await tick(el, 3);

    expect(reads()).toBe(1);
  });

  it("a read that never answers is given up at the request limit, keeping the warning, and a later tick reads again", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, true);
    vi.mocked(api.getBillBalance).mockImplementationOnce(
      (_id, options) =>
        new Promise<BillBalance>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new TypeError("Timed out")));
        }),
    );
    const at = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await settleFaked(el);
    };

    await at(PENDING_REREAD_MS);
    expect(reads()).toBe(1);
    await at(TABLE_REQUEST_LIMIT_MS - 1);
    expect(reads()).toBe(1);
    await at(1);
    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-no-answer]")!.textContent!.trim()).toBe(
      "Waiting for the card provider",
    );
    expect(dialog(el)!.refusal).toBeNull();
    getBillBalance.mockResolvedValue(ownIs("received"));
    await at(PENDING_REREAD_MS);

    expect(reads()).toBe(3);
    expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
    expect(inDialog(el, "[data-no-answer]")).toBeNull();
  });

  it("a failed read changes nothing shown, and the next tick reads again", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await tick(el);

    expect(reads()).toBe(1);
    expect(dialog(el)!.refusal).toBeNull();
    expect(appText(el) + dialog(el)!.shadowRoot!.textContent).not.toContain(
      t("bill_pay.read_failed"),
    );
    expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
    await tick(el);
    expect(reads()).toBe(2);
  });

  it("a received card shows as taken, offers the second of three, and stops the reads", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockResolvedValue(ownIs("received"));

    await tick(el);

    expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
    expect(paidScreen(el)!.sentence).toBe(t("paid.by_card").replace("{amount}", money("40.00")));
    expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 2", money("40.00")));
    await tick(el, 3);
    expect(reads()).toBe(1);
  });

  it("opens Paid for An amount only after the reader payment is confirmed on a reread", async () => {
    const getBillBalance = vi.fn(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
          outcome: "timeout",
        }),
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    const charge = await readyBillCharge(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await userEvent.click(charge);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    expect(paidScreen(el)).toBeNull();

    getBillBalance.mockResolvedValue(ownIs("received"));
    await tick(el);

    expect(dialog(el)!.taken?.paymentId).toBe(own.id);
    expect(paidScreen(el)?.heading).toBe(t("paid.title"));
    expect(text(inDialog(el, "[data-pay-next]"))).toBe(`Pay the rest · ${money("80.00")}`);
  });

  it.each(["declined", "failed"] as const)(
    "a %s card says so on the form, ends the run of shares, and stops the reads",
    async (state) => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance);
      const paidPath = location.pathname;
      expect(paidPath).toMatch(/^\/app\/.*\/payment\/paid$/);
      getBillBalance.mockResolvedValue(ownIs(state));

      await tick(el);

      expect(location.pathname).toBe(paidPath.replace(/paid$/, "share"));
      expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
      expect(inDialog(el, "[data-pay-next]")).toBeNull();
      expect(inDialog(el, "wt-form-actions")!.error).toBe(
        t(state === "declined" ? "bill_pay.card_declined" : "bill_pay.payment_failed"),
      );
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({ count: 4, question: t("split_equally.question") });
      await tick(el, 3);
      expect(reads()).toBe(1);
    },
  );

  it("a payment the bill no longer lists stops the reads and leaves the sheet as it was", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockResolvedValue(balanceOf({ outstanding: "120.00" }));

    await tick(el, 4);

    expect(reads()).toBe(1);
    expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
    expect(dialog(el)!.refusal).toBeNull();
  });

  it("a received card read while the next guest's payment is out says so in the notice and leaves the payment out", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    vi.mocked(api.takeBillPayment).mockImplementation(() => new Promise(() => {}));
    await press(el, "[data-pay-next]");
    await takeBillPaymentFromDialog(el);
    expect(dialog(el)!.busy).toBe(true);
    getBillBalance.mockResolvedValue(ownIs("received"));

    await tick(el);

    expect(dialog(el)!.busy).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    await tick(el, 3);
    expect(reads()).toBe(1);
  });

  describe("once the sheet has moved on from that card", () => {
    const second = {
      id: "pay-2",
      submissionId: "sub-2",
      method: "card" as const,
      entry: "reader" as const,
      applied: "40.00",
      change: null,
      tendered: null,
    };
    const bothAt = (first: BillPaymentView["state"], next: Partial<BillPaymentView>) =>
      balanceOf({
        received: "40.00",
        reserved: "40.00",
        outstanding: "40.00",
        payments: [paymentOf({ ...own, state: first }), paymentOf(next)],
      });

    /** The next guest's share sent from the sheet, answered `answer`. */
    async function nextGuest(el: TillApp, answer: BillPaymentResult): Promise<void> {
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce(answer);
      await press(el, "[data-pay-next]");
      await takeBillPaymentFromDialog(el);
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      await flush(el);
    }

    it("a read sent before the next guest's payment was answered never puts back the older balance", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      let answerOld: () => void = () => {};
      getBillBalance.mockImplementationOnce(
        () => new Promise<BillBalance>((resolve) => (answerOld = () => resolve(ownIs("pending")))),
      );
      await tick(el);
      const after = bothAt("pending", { ...second, state: "received" });
      getBillBalance.mockResolvedValue(after);

      await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
      expect(dialog(el)!.balance!.outstanding).toBe("40.00");
      answerOld();
      await flush(el);

      expect(dialog(el)!.balance!.outstanding).toBe("40.00");
      expect(dialog(el)!.balance!.payments).toHaveLength(2);
    });

    it("retries a live read overtaken by the next guest's payment at the next tick", async () => {
      const stream = liveReadFixture();
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance, false, { stream });
      const answer = deferred<BillBalance>();
      getBillBalance.mockReturnValueOnce(answer.promise);
      stream.event("change", '[{"type":"bill_payments"}]');
      await flush(el);
      expect(reads()).toBe(1);
      expect(vi.mocked(api.getBillBalance).mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
      const paid = { ...second, state: "received" as const };
      const after = bothAt("pending", paid);
      await nextGuest(el, { ...takenOf(paid, {}), balance: after });
      await expect.poll(() => inDialog(el, "[data-pay-card-ask-take]")).not.toBeNull();
      await press(el, "[data-pay-card-ask-take]");
      expect(sent()).toHaveLength(2);
      expect(dialog(el)?.balance?.payments).toHaveLength(2);
      getBillBalance.mockResolvedValue(bothAt("received", paid));
      answer.resolve(ownIs("received"));
      await flush(el);
      expect(reads()).toBe(1);
      expect(dialog(el)?.balance?.payments).toHaveLength(2);
      expect(inDialog(el, "[data-pay-notice]")).toBeNull();
      await tick(el);

      expect(reads()).toBe(2);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it("the earlier card received after the next guest's card keeps the next guest's taken view and says so in the notice", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const after = bothAt("pending", { ...second, state: "received" });
      await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
      const shown = dialog(el)!.taken;
      expect(paidScreen(el)!.label).toBe("Guest 2 paid");
      getBillBalance.mockResolvedValue(bothAt("received", { ...second, state: "received" }));

      await tick(el);

      expect(dialog(el)!.taken).toBe(shown);
      expect(paidScreen(el)!.label).toBe("Guest 2 paid");
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
      expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
    });

    it("the earlier card received after the next guest paid cash keeps the change to give on screen", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const paidCash = {
        id: "pay-2",
        submissionId: "sub-2",
        method: "cash" as const,
        entry: null,
        applied: "40.00",
        tendered: "50.00",
        change: "10.00",
        state: "received" as const,
      };
      const after = bothAt("pending", paidCash);
      vi.mocked(api.previewBillPayment).mockImplementation(async (_id, ask) =>
        ask.method === "cash" ? cash("40.00", "10.00") : share,
      );
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce({
        ...takenOf(paidCash, {}),
        balance: after,
      });
      await press(el, "[data-pay-next]");
      await expect.poll(() => inDialog(el, "[data-pay-own-receipt]") !== null).toBe(true);
      await choosePayMethod(el, "cash");
      await type(el, "tendered", "50");
      await press(el, "[data-pay-continue]");
      const change = t("paid.change").replace("{amount}", money("10.00"));
      await vi.waitFor(() => expect(paidScreen(el)?.extraLine).toBe(change));
      getBillBalance.mockResolvedValue(bothAt("received", paidCash));

      await tick(el);

      expect(paidScreen(el)!.extraLine).toBe(change);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it.each(["en", "gl-ES"])(
      "the earlier card's decline is shown in %s after the next guest pays by card, keeping the taken view",
      async (locale) => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const { el } = await pendingShare(getBillBalance);
        const after = bothAt("pending", { ...second, state: "received" });
        await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
        const shown = dialog(el)!.taken;
        getBillBalance.mockResolvedValue(bothAt("declined", { ...second, state: "received" }));

        setLocale(locale);
        await tick(el);

        expect(dialog(el)!.taken).toBe(shown);
        expect(dialog(el)!.refusal).toBeNull();
        expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
        expect(dialog(el)!.notice?.lateDecline).toBe(true);
      },
    );

    it("keeps delivery uncertain when the router refuses a retry after a lost reply", async () => {
      const { el } = await pendingShare();
      const delivery = dialog(el)!.delivery;
      const emailTransactionInvoice = vi
        .fn()
        .mockRejectedValueOnce(new TypeError())
        .mockRejectedValue({ code: "server.waiting_sales" });
      delivery.sendSeparate(
        stubApi({ emailTransactionInvoice }),
        "second",
        "sale-two",
        "other@example.org",
      );
      await vi.waitFor(() =>
        expect(delivery.emailResult("second")?.line).toBe(
          "The receipt may already have been emailed.",
        ),
      );
    });

    it("emails a late separate receipt once while the next guest is paying", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const emailTransactionInvoice = vi.fn().mockResolvedValue({});
      const { el } = await pendingShare(getBillBalance, false, { emailTransactionInvoice });
      await press(el, "[data-pay-next]");
      getBillBalance.mockResolvedValue({
        ...ownIs("received"),
        payments: [paymentOf({ ...own, state: "received", hasTicket: true, saleId: "sale-ana" })],
      });
      const delivery = dialog(el)!.delivery;
      const secondApi = stubApi({
        emailTransactionInvoice: vi.fn().mockRejectedValue({ code: "mail.address_refused" }),
      });
      delivery.sendSeparate(secondApi, "second", "sale-two", "other@example.org");
      await vi.waitFor(() => expect(delivery.emailResult("second")?.line).toBe("Receipt not sent"));
      await tick(el, 2);
      expect(delivery.emailResult("second")?.line).toBe("Receipt not sent");
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
      expect(emailTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
        "sale-ana",
        "ana@example.org",
        expect.any(String),
      );
    });

    it("the earlier card received while the next guest's form is being filled keeps the form and drops the warning", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      await splitAmong(el, 5);
      getBillBalance.mockResolvedValue(ownIs("received"));

      await tick(el);

      expect(await guestsStillToPay(el)).toBe(5);
      expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
      expect(dialog(el)!.taken).toBeNull();
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it("keeps who has paid when Split equally opens again from the share's Pay and from its ways", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      getBillBalance.mockResolvedValue(ownIs("received"));
      await tick(el);
      expect(dialog(el)!.taken).toBeNull();
      const split = () => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      const rows = () =>
        split()
          ?.shadowRoot?.querySelector<WtShareList>("wt-share-list")
          ?.shares.map(({ name, state }) => [name, state]);
      const ticked = [
        ["Guest 1", "paid"],
        ["Guest 2", "due"],
        ["Guest 3", "due"],
      ];

      emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
      await expect.poll(rows).toEqual(ticked);
      emit(split()!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
      await expect.poll(split).toBeNull();
      await press(el, '[data-quiet-pay-way="share"]');

      expect(rows()).toEqual(ticked);
    });

    it("a card declined while the next guest's share is on Pay opens Split equally among every guest, offering no Charge", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      expect(
        dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!.heading,
      ).toBe("Guest 2 of 3");
      await expect
        .poll(() => vi.mocked(api.previewBillPayment).mock.calls.at(-1)![1])
        .toMatchObject({ kind: "share", shareOf: 2 });
      const asked = vi.mocked(api.previewBillPayment).mock.calls.length;
      getBillBalance.mockResolvedValue(ownIs("declined"));

      await tick(el);

      const split = () => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      await expect
        .poll(() => text(split()?.shadowRoot?.querySelector("[data-split-question]")))
        .toBe(t("split_equally.question"));
      expect(text(split()!.shadowRoot!.querySelector("wt-button[data-split-start]"))).toBe(
        `Start with Guest 1 · ${money("30.00")}`,
      );
      expect(inDialog(el, "[data-quiet-pay-card]")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect(
        vi
          .mocked(api.previewBillPayment)
          .mock.calls.slice(asked)
          .map(([, choice]) => choice),
      ).toEqual([]);
    });

    it("Back from Split skips the old share when a decline replaced Cash", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      const payPath = location.pathname.replace(/share$/, "pay");
      await expect.poll(() => inDialog(el, "[data-pay-own-receipt]") !== null).toBe(true);
      await answerOwnReceipt(el, "no");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-cash]");
      expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));
      getBillBalance.mockResolvedValue(ownIs("declined"));
      await tick(el);
      await expect.poll(() => location.pathname).toBe(payPath.replace(/pay$/, "split"));
      expect(inDialog(el, "till-split-equally")).not.toBeNull();

      history.back();

      await expect.poll(() => location.pathname).toBe(payPath);
      expect(inDialog(el, "till-split-equally")).toBeNull();
      expect(inDialog(el, "[data-quiet-pay]")).not.toBeNull();
    });

    describe("while Split equally is open", () => {
      const split = (el: TillApp) => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      const rows = (el: TillApp) =>
        split(el)
          ?.shadowRoot?.querySelector<WtShareList>("wt-share-list")
          ?.shares.map(({ name, detail, amount }) => [name, detail, amount]);
      const inSplit = (el: TillApp, selector: string) =>
        split(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
      const quoted = () => vi.mocked(api.previewBillPayment).mock.calls.at(-1)?.[1];

      /** The next guest's Pay, then Split equally chosen again: Guest 1's card still at the
       * reader. */
      async function openOverPendingCard(getBillBalance: Mock) {
        const { el } = await pendingShare(getBillBalance);
        await press(el, "[data-pay-next]");
        emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
        await expect
          .poll(() => rows(el))
          .toEqual([
            ["Guest 1", t("split_equally.card"), money("40.00")],
            ["Guest 2", t("split_equally.due"), money("40.00")],
            ["Guest 3", t("split_equally.due"), money("40.00")],
          ]);
        return el;
      }

      async function start(el: TillApp): Promise<void> {
        inSplit(el, "wt-button[data-split-start]").click();
        await flush(el);
      }

      it("a card declined shows every guest still to pay, and Start shares among them all", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));

        await tick(el);

        expect(rows(el)).toEqual(
          ["Guest 1", "Guest 2", "Guest 3", "Guest 4"].map((guest) => [
            guest,
            t("split_equally.due"),
            money("30.00"),
          ]),
        );
        expect(text(inSplit(el, "[data-split-question]"))).toBe(t("split_equally.question"));
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 4 });
      });

      it("a card declined, then Back, leaves Pay with no count, and Split equally starts again among every guest", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));
        await tick(el);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );

        emit(inSplit(el, "wt-top-bar"), "wt-back");
        await expect.poll(() => split(el)).toBeNull();
        expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
        expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
        const bar = dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!;
        expect(bar.backLabel).not.toBe(t("bill_pay.share_back"));
        await press(el, '[data-quiet-pay-way="share"]');
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 4 });
      });

      it("a card declined, then Back, closes Pay without asking about unsaved changes", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));
        await tick(el);
        const payBar = () => inDialog(el, "[data-quiet-pay] wt-top-bar");
        emit(inSplit(el, "wt-top-bar"), "wt-back");
        await expect.poll(payBar).not.toBeNull();
        emit(payBar()!, "wt-back");

        const asked = () => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false;
        await expect.poll(() => asked() || dialog(el) === null).toBe(true);
        expect(asked()).toBe(false);
        expect(dialog(el)).toBeNull();
      });

      it("a card received shows its guest paid, and Start shares among the rest", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("received"));

        await tick(el);

        expect(rows(el)).toEqual([
          ["Guest 1", t("split_equally.paid_card"), money("40.00")],
          ["Guest 2", t("split_equally.due"), money("40.00")],
          ["Guest 3", t("split_equally.due"), money("40.00")],
        ]);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 2 · ${money("40.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 2 });
      });

      it("with a guest paid, asks for every guest paying, and one fewer guest leaves one to pay", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("received"));
        await tick(el);

        expect(text(inSplit(el, "[data-split-question]"))).toBe(t("split_equally.question"));
        const stepper = inSplit(el, "wt-stepper");
        stepper.shadowRoot!.querySelector<HTMLElement>('button[data-step="-1"]')!.click();
        await flush(el);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 2 · ${money("80.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 1 });
      });
    });

    it("a second card at the reader keeps the first one watched: its decline is said beside the second's warning", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance);
      const pendingSecond = { ...second, state: "pending" as const };
      await nextGuest(el, {
        ...takenOf(pendingSecond, { reserved: "80.00", outstanding: "40.00" }),
        outcome: "timeout",
      });
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
      getBillBalance.mockResolvedValue(bothAt("declined", pendingSecond));

      await tick(el);

      expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
      expect(dialog(el)!.refusal).toBeNull();
      await press(el, "[data-pay-next]");
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({
        count: 2,
        question: t("split_equally.question_left"),
      });
      expect(inDialog(el, '[data-quiet-pay-way="share"]')).toHaveProperty("selected", true);
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("40.00"));
      expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(true);

      getBillBalance.mockResolvedValue(bothAt("declined", { ...second, state: "received" }));
      await tick(el);
      expect(reads()).toBe(2);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
      await tick(el, 3);
      expect(reads()).toBe(2);
    });

    it("the first card declined after a second card was received still ends the run of shares", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const pendingSecond = { ...second, state: "pending" as const };
      await nextGuest(el, {
        ...takenOf(pendingSecond, { reserved: "80.00", outstanding: "40.00" }),
        outcome: "timeout",
      });
      getBillBalance.mockResolvedValue(bothAt("pending", { ...second, state: "received" }));
      await tick(el);
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 3", money("40.00")));
      getBillBalance.mockResolvedValue(
        balanceOf({
          received: "40.00",
          outstanding: "80.00",
          payments: [
            paymentOf({ ...own, state: "declined" }),
            paymentOf({ ...second, state: "received" }),
          ],
        }),
      );

      await tick(el);

      expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(t("bill_pay.next"));
      await press(el, "[data-pay-next]");
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({
        count: 2,
        question: t("split_equally.question_left"),
      });
      expect(inDialog(el, '[data-quiet-pay-way="share"]')).toHaveProperty("selected", true);
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
      expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(true);
    });
  });

  /** A whole-bill card sent from the phone and answered that it is still at the reader, then a
   * read that finds it received and the bill settled. */
  async function settlingCard(
    getFiledTicket: ReturnType<typeof vi.fn>,
    overrides: Record<string, unknown> = {},
  ) {
    const getBillBalance = vi.fn(async () => balanceOf());
    const whole = { ...own, applied: "120.00" };
    const { el } = await mountApp(
      onPhone({
        ...overrides,
        getBillBalance,
        getFiledTicket,
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...whole, state: "pending" }, { reserved: "120.00", outstanding: "0.00" }),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    getBillBalance.mockResolvedValue(
      balanceOf({
        status: "settled",
        received: "120.00",
        outstanding: "0.00",
        payments: [paymentOf({ ...whole, state: "received" })],
      }),
    );
    return el;
  }

  it.each(["Back", "received"])(
    "last share switches to Whole bill without an edit before %s",
    async (outcome) => {
      const { el } = await pendingShare();
      const held = balanceOf({
        revision: 2,
        received: "80.00",
        reserved: "40.00",
        outstanding: "0.00",
        payments: [paymentOf({ ...own, state: "pending", canChoose: true })],
      });
      const read = vi.mocked(api.getBillBalance);
      read.mockResolvedValue(held);
      await tick(el);
      expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
      if (outcome === "Back") {
        emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
        await flush(el);
        expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(false);
        await expect.poll(() => dialog(el)).toBeNull();
        return;
      }
      api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00", "F2"));
      read.mockResolvedValue(
        balanceOf({
          ...held,
          revision: 3,
          received: "120.00",
          reserved: "0.00",
          status: "settled",
          payments: [paymentOf({ ...own, state: "received" })],
        }),
      );
      await tick(el);
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(dialog(el)).toBeNull();
    },
  );

  it.each(["whole", "last share"])(
    "replaces the unanswered %s on the phone without reopening Pay",
    async (way) => {
      const whole = way === "whole";
      const el = whole ? await settlingCard(vi.fn()) : (await pendingShare()).el;
      const applied = whole ? "120.00" : "40.00";
      const payment = paymentOf({ ...own, applied, state: "pending", canChoose: true });
      const held = balanceOf({
        revision: 2,
        received: whole ? "0.00" : "80.00",
        reserved: applied,
        outstanding: "0.00",
        payments: [payment],
      });
      const read = vi.mocked(api.getBillBalance);
      read.mockResolvedValue(held);
      await tick(el);
      const cashButton = () => inDialog(el, "[data-quiet-pay-cash]");
      expect(cashButton()?.disabled).toBe(false);
      expect(inDialog(el, "[data-quiet-pay] wt-form-actions")!.error).toContain(money(applied));
      const released = paymentOf({ ...own, applied, state: "pending", readerChoice: "replace" });
      const balance = {
        ...held,
        revision: 3,
        reserved: "0.00",
        outstanding: applied,
        payments: [released],
      };
      const result = { ...takenOf(released, balance), outcome: "timeout" as const };
      const reply = deferred<BillPaymentResult>();
      api.checkBillReaderPayment = vi.fn().mockReturnValue(reply.promise);
      api.previewBillPayment = vi.fn().mockResolvedValue(cash(applied, "0.00"));
      await press(el, "[data-quiet-pay-cash]");
      expect(inDialog(el, "[data-cash-pay]")).toBeNull();
      if (!whole) {
        read.mockResolvedValue(balance);
        await tick(el);
      }
      reply.resolve(result);
      await flush(el);
      if (!whole) {
        expect(inDialog(el, "[data-cash-pay]")).toBeNull();
        await press(el, "[data-quiet-pay-cash]");
      }
      await expect.poll(() => inDialog(el, "[data-cash-pay]")).not.toBeNull();
      expect(inDialog(el, "[data-cash-tile]")).toHaveProperty("label", t("bill_pay.cash_exact"));
      expect(api.checkBillReaderPayment).toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        payment.submissionId,
        expect.objectContaining({ choice: "replace" }),
      );
      expect(sent()).toHaveLength(1);
    },
  );

  it("a received card that settles a full invoice's bill shows the ticket, as a card answered at once does", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00", "F1"));
    const el = await settlingCard(getFiledTicket, {
      getPartyBills: vi.fn().mockResolvedValue([billOf({ invoiceType: "F1" })]),
    });

    await tick(el);

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(dialog(el)).toBeNull();
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
  });

  it("a received card that settles a simplified invoice's bill shows Paid with the read's payment", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00", "F2"));
    const el = await settlingCard(getFiledTicket);

    await tick(el);

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(documentChoice(el)!.result.total).toBe("120.00");
    await expect
      .element(page.getByText(`${money("120.00")} by card`), { timeout: 2000 })
      .toBeVisible();
    expect(getFiledTicket).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "a ticket that cannot be read leaves the sheet as it is and retries at the next tick (live: %s)",
    async (connected) => {
      const stream = liveReadFixture();
      const getFiledTicket = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(invoiceOf("120.00", "F2"));
      const el = await settlingCard(
        getFiledTicket,
        connected ? { readLiveEvents: stream.read } : {},
      );

      if (connected) {
        expect(stream.reads.at(-1)?.types).toContain("bill_payments");
        stream.event("ready");
        await flush(el);
      } else await tick(el);
      expect(getFiledTicket).toHaveBeenCalledTimes(1);
      expect(documentChoice(el)).toBeNull();
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();

      await tick(el);
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(getFiledTicket).toHaveBeenCalledTimes(2);
    },
  );

  it("a ticket read that fails after another tick has come is tried again, and the document choice then shows", async () => {
    let fail: () => void = () => {};
    const getFiledTicket = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise((_, reject) => (fail = () => reject(new TypeError("Failed to fetch")))),
      )
      .mockResolvedValue(invoiceOf("120.00", "F2"));
    const el = await settlingCard(getFiledTicket);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);

    fail();
    await flush(el);
    expect(documentChoice(el)).toBeNull();
    await tick(el);

    expect(getFiledTicket).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(dialog(el)).toBeNull();
  });

  it("a ticket read answered after the sheet closed shows nothing", async () => {
    let answer: () => void = () => {};
    const getFiledTicket = vi.fn(
      () => new Promise((resolve) => (answer = () => resolve(invoiceOf("120.00", "F2")))),
    );
    const el = await settlingCard(getFiledTicket);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
    await closeBillPay(el);

    answer();
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
    expect(documentChoice(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-notice]")).toBeNull();
  });

  it("an older read answering after a newer one changes nothing", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el } = await pendingShare(getBillBalance);
    let answerOlder: () => void = () => {};
    getBillBalance.mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answerOlder = () => resolve(ownIs("pending")))),
    );
    await tick(el);
    getBillBalance.mockResolvedValue(ownIs("received"));
    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    await press(el, "[data-pay-next]");
    await expect
      .poll(() => vi.mocked(api.previewBillPayment).mock.calls.length)
      .toBeGreaterThan(quotes);
    let refuseCashQuote = true;
    vi.mocked(api.previewBillPayment).mockImplementation((_id, ask) => {
      if (refuseCashQuote && ask.method === "cash" && ask.tendered === "40") {
        refuseCashQuote = false;
        return Promise.reject({ code: "bill.not_open" });
      }
      return Promise.resolve({ ...share, charged: null, change: "0.00" });
    });
    await type(el, "tendered", "40");
    await vi.waitFor(() => expect(dialog(el)!.balance!.payments[0]!.state).toBe("received"));

    answerOlder();
    await flush(el);

    expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
  });

  it("closing the sheet stops the reads", async () => {
    const { el, reads } = await pendingShare();
    const closed = new Promise((resolve) =>
      inDialog(el, "wt-dialog")!.addEventListener("wt-close", resolve, { once: true }),
    );

    await press(el, "[data-pay-close]");
    await closed;
    await expect.poll(() => dialog(el)).toBeNull();

    await tick(el, 3);
    expect(reads()).toBe(0);
  });

  it("logging out stops the reads", async () => {
    const { el, reads } = await pendingShare();

    emit(shell(el), "logout");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
    if (question?.open) await discardUnsavedLeave(el);
    expect(dialog(el)).toBeNull();

    await tick(el, 3);
    expect(reads()).toBe(0);
  });

  it("taking the till off the page stops the reads", async () => {
    const { el, reads } = await pendingShare();

    el.remove();
    await tick(el, 3);

    expect(reads()).toBe(0);
  });

  it("another phone's card in progress on the bill shows no warning and starts no reads", async () => {
    const getBillBalance = vi.fn(async () =>
      balanceOf({
        reserved: "40.00",
        outstanding: "80.00",
        payments: [paymentOf({ ...own, submissionId: "sub-other", state: "pending" })],
      }),
    );
    const { el } = await mountApp(onPhone({ getBillBalance }));
    const order = await openPhoneTable(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(dialog(el)!.balance).not.toBeNull());
    const before = getBillBalance.mock.calls.length;

    await tick(el, 3);

    expect(getBillBalance.mock.calls.length).toBe(before);
    expect(inDialog(el, "[data-pay-uncertain], [data-pay-reserved]")).toBeNull();
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
  });

  it("a card the opening read finds still in progress for this phone's unanswered send warns and reads again", async () => {
    const getBillBalance = vi.fn(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const submissionId = sent()[0]!.submissionId;
    getBillBalance.mockResolvedValue(
      balanceOf({
        reserved: "40.00",
        outstanding: "80.00",
        payments: [paymentOf({ ...own, submissionId, state: "pending" })],
      }),
    );
    await closeBillPay(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    const before = getBillBalance.mock.calls.length;

    await tick(el);

    expect(getBillBalance.mock.calls.length).toBe(before + 1);
  });

  describe("the sheet's automatic re-reads never keep the till signed in", () => {
    const IDLE_SECONDS = 30;
    const signedIn = (el: TillApp) => (el as unknown as { operatorName: string }).operatorName;

    async function settle(el: TillApp): Promise<void> {
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
      }
    }

    it("polls on a phone and signs out", async () => {
      const formFactor = "pos";
      const getBillBalance = vi.fn(async () => balanceOf());
      const { el } = await mountApp(
        onPhone(
          {
            getBillBalance,
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "d1",
              name: "Waiter 1",
              formFactor,
            }),
            previewBillPayment: vi.fn().mockResolvedValue(share),
            takeBillPayment: vi.fn().mockResolvedValue({
              ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
              outcome: "timeout",
            }),
          },
          { formFactor, inactivityTimeoutSeconds: IDLE_SECONDS },
        ),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      await choosePayMethod(el, "card");
      const charge = await readyBillCharge(el);
      vi.useFakeTimers({
        toFake: ["setInterval", "clearInterval", "Date", "setTimeout", "clearTimeout"],
      });
      emit(el, "pointerdown");
      charge.shadowRoot!.querySelector("button")!.click();
      await settle(el);
      await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
      getBillBalance.mockImplementation(async () => ownIs("pending"));
      const before = getBillBalance.mock.calls.length;

      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS - 1);
        await settle(el);
        await vi.advanceTimersByTimeAsync(1);
        await settle(el);
      }

      expect(getBillBalance.mock.calls.length - before).toBe(5);
      expect(signedIn(el)).not.toBe("");
      expect(inDialog(el, "[data-check-pending]")).not.toBeNull();

      await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS);
      await settle(el);

      expect(signedIn(el)).toBe("");
      expect(dialog(el)).toBeNull();
    });

    it("the equipment read when the sheet opens does not move the logout past the tap that opened it", async () => {
      let answer!: (equipment: DeviceEquipment) => void;
      const overrides = onPhone({}, { inactivityTimeoutSeconds: IDLE_SECONDS });
      const { el } = await mountApp(overrides);
      const order = await openPhoneTable(el);
      overrides.getDeviceEquipment.mockImplementationOnce(
        () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
      );
      const readsBefore = overrides.getDeviceEquipment.mock.calls.length;
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });

      const payButton = inOrder(order, "[data-pay-sheet]")!;
      emit(payButton, "pointerdown");
      payButton.click();
      await settle(el);
      await skipGuestBill(el, settle);
      expect(overrides.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
      await vi.advanceTimersByTimeAsync(10_000);
      answer(equipmentWith(SECOND_READER));
      await settle(el);

      expect(dialog(el)).not.toBeNull();
      expect(dialog(el)!.equipment).toEqual(equipmentWith(SECOND_READER));
      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);

      await vi.advanceTimersByTimeAsync(IDLE_SECONDS * 1000 - 10_001);
      await settle(el);
      expect(signedIn(el)).not.toBe("");

      await vi.advanceTimersByTimeAsync(1);
      await settle(el);
      expect(signedIn(el)).toBe("");
      expect(dialog(el)).toBeNull();
    });
  });
});
