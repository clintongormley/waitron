import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import "./payments-screen.js";
import type { PaymentsScreen } from "./payments-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const PAYMENT = {
  billPaymentId: "bp-1",
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Terrace 3",
  source: "device",
  deviceId: "device-1",
  deviceName: "Bar till",
  method: "card",
  applied: "12.50",
  tip: "1.00",
  startedAt: "2026-09-26T10:05:00.000Z",
  provider: "stripe-terminal",
  providerState: "failed",
};
const REFUND = {
  refundId: "br-1",
  billPaymentId: "bp-2",
  workingOrderId: "wo-2",
  orderNumber: 13,
  label: null,
  source: "device",
  deviceId: "device-1",
  deviceName: "Bar till",
  appliedAmount: "4.00",
  tipAmount: "0.50",
  reason: "Guest left",
  requestedAt: "2026-09-26T10:07:00.000Z",
  sentAt: "2026-09-26T10:08:00.000Z",
  sendCount: 1,
  provider: "sumup",
};

const HELD = {
  workingOrderId: "held-1",
  paymentId: "h-1",
  paymentRef: "pi_57",
  provider: "stripe-terminal",
  orderNumber: 57,
  settledAt: "2026-07-01T19:40:00.000Z",
  amount: "10.00",
  providerAmount: "12.50",
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    liveData: new LiveData(),
    listPaymentProviders: vi.fn().mockResolvedValue([]),
    listReaders: vi.fn().mockResolvedValue([]),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    listStuckBillPayments: vi.fn().mockResolvedValue([PAYMENT]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([REFUND]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    resolveStuckBillPayment: vi.fn().mockResolvedValue({ outcome: "not_charged" }),
    resolveStuckBillRefund: vi.fn().mockResolvedValue({ outcome: "completed" }),
    resolveStuckTenderRefund: vi.fn().mockResolvedValue({ outcome: "completed" }),
    recordHeldOutcome: vi.fn().mockResolvedValue({ outcome: "put_on_bill" }),
    attestStuckBillPayment: vi.fn().mockResolvedValue({ outcome: "received" }),
    attestStuckBillRefund: vi.fn().mockResolvedValue({ outcome: "failed" }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: PaymentsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function mount(
  api = stubApi(),
  props: Partial<PaymentsScreen> = {},
): Promise<PaymentsScreen> {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    request: vi.fn() as unknown as PaymentsScreen["request"],
    panels: [],
    surface: "checks",
    ...props,
  });
  await flush(el);
  return el;
}

function q(el: PaymentsScreen, selector: string): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(selector);
}

/** The floating red box, once it holds a refusal whose window has closed. */
const refusalBox = (el: PaymentsScreen) =>
  q(el, "wt-banner[role=alert][variant=floating-dismissible]") as
    HTMLElementTagNameMap["wt-banner"] | null;

/** What the floating box hangs under: a list's heading, or the row holding Refresh list. */
const aboveBox = (el: PaymentsScreen) =>
  refusalBox(el)!.parentElement!.previousElementSibling?.textContent?.trim();

const never = () => new Promise<never>(() => undefined);

const shapes = (el: PaymentsScreen) => q(el, "[data-test=checks-loading] wt-placeholder");

const headings = (el: PaymentsScreen) =>
  [...el.shadowRoot!.querySelectorAll("[data-test=bill-recovery] h3")].map((h) => h.textContent);

function change(el: PaymentsScreen, selector: string, value: string): void {
  q(el, selector)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}

async function bottomOf(el: PaymentsScreen): Promise<string> {
  const actions = q(
    el,
    "[data-test=bill-attest-dialog] wt-form-actions",
  ) as HTMLElementTagNameMap["wt-form-actions"];
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const errorOf = (el: PaymentsScreen, testId: string): string =>
  (q(el, `[data-test=${testId}]`) as HTMLElement & { error: string }).error;

const attestDisabled = (el: PaymentsScreen): boolean =>
  q(el, "[data-test=confirm-bill-attest]")!.hasAttribute("disabled");

function chooseOutcome(el: PaymentsScreen, value: string): void {
  void chooseOption(q(el, "[data-test=bill-attest-outcome]")!, value);
}

describe("bill payment recovery on the Payments screen", () => {
  it("opens payment checks without an error after the whole-order route is retired", async () => {
    const api = new DashboardApi("", async (path) => {
      if (path === "/management-api/payments/bill-payments") return Response.json([PAYMENT]);
      if (path === "/management-api/payments/stuck") {
        return new Response("404 Not Found", { status: 404 });
      }
      return Response.json([]);
    });
    const el = await mount(api);

    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("Order 12 · Terrace 3");
    expect(q(el, "[role=alert]")).toBeNull();
  });

  it("lists pending payments and refunds separately with their order, till and amounts", async () => {
    const el = await mount();
    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("Order 12 · Terrace 3");
    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("€13.50");
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toContain("Order 13");
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toContain("€4.50");
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toContain("Bar till");
    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("Marked failed");
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toContain("Guest left");
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toContain("1");
  });

  it("shows the combined pending payment and tip when they exceed one stored amount", async () => {
    const el = await mount(
      stubApi({
        listStuckBillPayments: vi
          .fn()
          .mockResolvedValue([{ ...PAYMENT, applied: "999999999999.99", tip: "0.01" }]),
      }),
    );

    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("€1,000,000,000,000.00");
  });

  it("hides the recovery section when both lists are empty, then shows a new pending payment on a live change", async () => {
    const listStuckBillPayments = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([PAYMENT]);
    const api = stubApi({
      listStuckBillPayments,
      listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
      listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    });
    const el = await mount(api);
    expect(q(el, "[data-test=bill-recovery]")).toBeNull();
    api.liveData.invalidate([{ type: "bill_payments" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=bill-payment-bp-1]")).not.toBeNull());
    expect(listStuckBillPayments).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    "with every list empty, draws the recovery section only without hardware.manage (canManageHardware=%s)",
    async (canManageHardware) => {
      const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
        api: stubApi({
          listStuckBillPayments: vi.fn().mockResolvedValue([]),
          listStuckBillRefunds: vi.fn().mockResolvedValue([]),
        }),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: [],
        surface: "checks",
        canManageHardware,
      });
      await flush(el);
      if (canManageHardware) {
        expect(q(el, "[data-test=bill-recovery]")).toBeNull();
        return;
      }
      const section = q(el, "[data-test=bill-recovery]")!;
      expect(section.querySelector("[data-test=refresh-bill-recovery]")).not.toBeNull();
      expect(section.textContent).toContain(t("payments.bill.no_refunds"));
      expect(
        section.querySelector("[data-test=no-bill-refunds] .empty-read-message")?.textContent,
      ).toBe(t("payments.bill.no_refunds"));
      expect(section.textContent).not.toContain(t("payments.bill.no_payments"));
    },
  );

  it("draws grey shapes, not 'No bill refunds need attention.', until the lists are first read", async () => {
    let arrive!: (rows: []) => void;
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: stubApi({
        listStuckBillRefunds: vi.fn().mockReturnValue(new Promise((resolve) => (arrive = resolve))),
      }),
      request: vi.fn() as unknown as PaymentsScreen["request"],
      panels: [],
      surface: "checks",
      canManageHardware: false,
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=checks-loading] wt-placeholder")).not.toBeNull(),
    );
    expect(el.shadowRoot!.textContent).not.toContain(t("payments.bill.no_refunds"));
    expect(q(el, "[data-test=bill-recovery]")).toBeNull();
    arrive([]);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=no-bill-refunds] .empty-read-message")?.textContent).toBe(
        t("payments.bill.no_refunds"),
      ),
    );
    expect(q(el, "[data-test=checks-loading]")).toBeNull();
  });

  it.each(["the same turn", "a later turn"])(
    "still draws grey shapes when the page is left before its first read and opened again in %s",
    async (reopened) => {
      const listStuckBillRefunds = vi.fn().mockReturnValue(never());
      const { el, host } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
        api: stubApi({ listStuckBillRefunds }),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: [],
        surface: "checks",
        canManageHardware: false,
      });
      await vi.waitFor(() => expect(listStuckBillRefunds).toHaveBeenCalledTimes(1));
      el.remove();
      if (reopened === "a later turn") await new Promise((resolve) => setTimeout(resolve, 0));
      host.append(el);
      await flush(el);
      expect(el.shadowRoot!.textContent).not.toContain(t("payments.bill.no_refunds"));
      await vi.waitFor(() => expect(shapes(el)).not.toBeNull());
      expect(el.shadowRoot!.textContent).not.toContain(t("payments.bill.no_refunds"));
    },
  );

  it("offers Check on a payment as soon as its own list answers, with grey shapes after it until every list has", async () => {
    let answerRefunds!: (rows: []) => void;
    let answerAbandoned!: (rows: []) => void;
    const api = stubApi({
      listStuckBillRefunds: vi.fn().mockReturnValue(new Promise((r) => (answerRefunds = r))),
      listAbandonedRefunds: vi.fn().mockReturnValue(new Promise((r) => (answerAbandoned = r))),
    });
    const el = await mount(api);
    expect(q(el, "[data-test=check-bill-payment-bp-1]")).not.toBeNull();
    expect(q(el, "[data-test=attest-bill-payment-bp-1]")).not.toBeNull();
    el.style.width = "390px";
    const attest = q(el, "[data-test=attest-bill-payment-bp-1]")!;
    expect(attest.getBoundingClientRect().right).toBe(
      attest.closest("li")!.querySelector(".stuck-body")!.getBoundingClientRect().right,
    );
    await vi.waitFor(() => expect(shapes(el)).not.toBeNull());
    expect(
      q(el, "[data-test=bill-recovery]")!.compareDocumentPosition(shapes(el)!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(headings(el)).toEqual([t("payments.bill.payments")]);
    expect(q(el, ".empty-read-message")).toBeNull();

    answerRefunds([]);
    await vi.waitFor(() => expect(q(el, "[data-test=no-bill-refunds]")).not.toBeNull());
    expect(headings(el)).toEqual([t("payments.bill.payments"), t("payments.bill.refunds")]);
    expect(shapes(el)).not.toBeNull();

    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=bill-check-dialog]")).not.toBeNull();

    answerAbandoned([]);
    await vi.waitFor(() => expect(q(el, "[data-test=checks-loading]")).toBeNull());
  });

  it("shows a failed read at once, with grey shapes for the lists still being read", async () => {
    const el = await mount(
      stubApi({
        listStuckBillPayments: vi.fn().mockReturnValue(never()),
        listStuckBillRefunds: vi.fn().mockRejectedValue({ code: "server.internal" }),
        listAbandonedRefunds: vi.fn().mockReturnValue(never()),
      }),
    );
    expect(
      q(el, "[data-test=load-error-listStuckBillRefunds] [data-first-read-retry]"),
    ).not.toBeNull();
    await vi.waitFor(() => expect(shapes(el)).not.toBeNull());
    expect(headings(el)).toEqual([t("payments.bill.refunds")]);
    expect(q(el, ".empty-read-message")).toBeNull();
  });

  it("keeps a Check's result on the page while another list is still being read", async () => {
    const el = await mount(
      stubApi({
        listStuckBillPayments: vi.fn().mockResolvedValueOnce([PAYMENT]).mockResolvedValue([]),
        listStuckBillRefunds: vi.fn().mockResolvedValue([]),
        listAbandonedRefunds: vi.fn().mockReturnValue(never()),
      }),
    );
    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-payment-bp-1]")).toBeNull());
    expect(q(el, "[data-test=bill-action-result]")!.textContent).toContain("Order 12 · Terrace 3");
    await vi.waitFor(() => expect(shapes(el)).not.toBeNull());
  });

  it.each([
    ["payment", "succeeds"],
    ["payment", "fails"],
    ["refund", "succeeds"],
    ["refund", "fails"],
  ] as const)(
    "keeps a checked %s gone when an older Try again's read %s late",
    async (kind, outcome) => {
      const [row, read, id] =
        kind === "payment"
          ? ([PAYMENT, "listStuckBillPayments", "bp-1"] as const)
          : ([REFUND, "listStuckBillRefunds", "br-1"] as const);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const list = vi
        .fn()
        .mockResolvedValueOnce([row])
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockImplementationOnce(async () => {
          await held;
          if (outcome === "fails") throw { code: "server.internal" };
          return [row];
        })
        .mockResolvedValue([]);
      const api = stubApi({ [read]: list });
      const el = await mount(api);
      api.liveData.refresh();
      await vi.waitFor(() => expect(q(el, "[data-first-read-retry]")).not.toBeNull());
      q(el, "[data-first-read-retry]")!.click();
      await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3));
      q(el, `[data-test=check-bill-${kind}-${id}]`)!.click();
      await flush(el);
      q(el, "[data-test=confirm-bill-check]")!.click();
      await vi.waitFor(() => expect(q(el, `[data-test=bill-${kind}-${id}]`)).toBeNull());
      expect(list).toHaveBeenCalledTimes(4);
      release();
      await flush(el);
      expect(q(el, `[data-test=bill-${kind}-${id}]`)).toBeNull();
      expect(q(el, "[data-first-read-failed]")).toBeNull();
      expect(q(el, "[data-test=bill-action-result]")!.getAttribute("role")).toBe("status");
    },
  );

  it.each(
    (["listStuckBillPayments", "listStuckBillRefunds"] as const).flatMap((read) =>
      (["success", "failure"] as const).map((outcome) => ({ read, outcome })),
    ),
  )(
    "keeps a live update delivered while an older Refresh is still waiting ($read, $outcome)",
    async ({ read, outcome }) => {
      const [row, shown] =
        read === "listStuckBillPayments"
          ? [PAYMENT, "[data-test=bill-payment-bp-1]"]
          : [REFUND, "[data-test=bill-refund-br-1]"];
      let release!: () => void;
      const list = vi
        .fn()
        .mockResolvedValueOnce([row])
        .mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => (release = resolve));
          if (outcome === "failure") throw { code: "connection.failed" };
          return [row];
        })
        .mockResolvedValue([]);
      const api = stubApi({ [read]: list });
      const el = await mount(api);
      q(el, "[data-test=refresh-bill-recovery]")!.click();
      await vi.waitFor(() => expect(typeof release).toBe("function"));
      api.liveData.invalidate([{ type: "payments" }]);
      await vi.waitFor(() => expect(q(el, shown)).toBeNull());
      release();
      await flush(el);
      expect(list).toHaveBeenCalledTimes(3);
      expect(q(el, shown)).toBeNull();
      expect(q(el, "[data-test=bill-load-error]")).toBeNull();
    },
  );

  it.each([
    ["listStuckBillPayments", "no-bill-payments", "no-bill-refunds"],
    ["listStuckBillRefunds", "no-bill-refunds", "no-bill-payments"],
  ] as const)(
    "does not say a list is empty while its own read is failed, and still says it of the other (%s)",
    async (read, failed, answered) => {
      const el = await mount(
        stubApi({
          listStuckBillPayments: vi.fn().mockResolvedValue([]),
          listStuckBillRefunds: vi.fn().mockResolvedValue([]),
          listHeldPayments: vi.fn().mockResolvedValue([HELD]),
          [read]: vi.fn().mockRejectedValueOnce({ code: "server.internal" }).mockResolvedValue([]),
        }),
      );
      expect(q(el, `[data-test=load-error-${read}]`)).not.toBeNull();
      expect(q(el, `[data-test=${answered}] .empty-read-message`)).not.toBeNull();
      expect(q(el, `[data-test=${failed}]`)).toBeNull();
      q(el, "[data-first-read-retry]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).toBeNull());
      expect(q(el, `[data-test=${failed}] .empty-read-message`)).not.toBeNull();
      expect(q(el, `[data-test=${answered}] .empty-read-message`)).not.toBeNull();
    },
  );

  it("shows a shared load failure once and lets a deliberate refresh use the active client", async () => {
    const api = stubApi({
      listStuckBillPayments: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
      listStuckBillRefunds: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      background: {
        listStuckBillPayments: vi.fn().mockResolvedValue([]),
        listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
        listStuckBillRefunds: vi.fn().mockResolvedValue([]),
        listHeldPayments: vi.fn().mockResolvedValue([]),
        listAbandonedRefunds: vi.fn().mockResolvedValue([]),
      } as unknown as DashboardApi,
    });
    const el = await mount(api);
    expect(
      el.shadowRoot!.querySelectorAll("[data-test=bill-load-error] [data-stage=unreachable]"),
    ).toHaveLength(1);
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    q(el, "[data-test=refresh-bill-recovery]")!.click();
    await flush(el);
    expect(api.listStuckBillPayments).toHaveBeenCalledTimes(2);
    expect(api.background.listStuckBillPayments).not.toHaveBeenCalled();
  });

  it("reads the recovery headings and actions in Spanish", async () => {
    setLocale("es");
    const el = await mount();
    expect(q(el, "[data-test=bill-recovery]")!.textContent).toContain("Pagos de cuentas");
    expect(q(el, "[data-test=bill-recovery]")!.textContent).toContain("Devoluciones");
    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain("Pedido 12");
  });

  it("shows the Basque payment check and the reader still processing it", async () => {
    setLocale("eu-ES");
    const el = await mount(
      stubApi({
        resolveStuckBillPayment: vi.fn().mockRejectedValue({
          code: "bill.payment_outcome_unconfirmed",
          params: { reason: "attempting" },
        }),
      }),
    );
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
      "Egiaztatu txartel bidezko ordainketak",
    );
    const check = q(el, "[data-test=check-bill-payment-bp-1]")!;
    expect(check.textContent).toContain("Egiaztatu hornitzailearekin");
    check.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);
    expect(refusalBox(el)!.message).toContain(
      "Irakurgailua ordainketa hau prozesatzen ari da oraindik.",
    );
  });

  it("shows the Galician bill section and action named in the payment alert", async () => {
    setLocale("gl-ES");
    const el = await mount();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
      "Comproba os pagamentos con tarxeta",
    );
    expect(q(el, "[data-test=bill-recovery]")!.textContent).toContain(
      "Pagamentos e devolucións de contas pendentes do provedor",
    );
    expect(q(el, "[data-test=check-bill-payment-bp-1]")!.textContent).toContain(
      "Comproba co provedor",
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "draws Check card payments in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mount();
      expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
        "Comprova els pagaments amb targeta",
      );
      expect(q(el, "[data-test=bill-recovery]")!.textContent).toContain("Devolucions");
      expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain(
        "confirma-ho amb el proveïdor",
      );
      expect(q(el, "[data-test=check-bill-payment-bp-1]")!.textContent).toContain(
        "Comprova amb el proveïdor",
      );
    },
  );

  it("asks the provider about one payment and refreshes without losing the successful result", async () => {
    const api = stubApi({
      listStuckBillPayments: vi
        .fn()
        .mockResolvedValueOnce([PAYMENT])
        .mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await mount(api);
    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);
    expect(api.resolveStuckBillPayment).toHaveBeenCalledWith("bp-1");
    expect(q(el, "[data-test=bill-action-result]")!.getAttribute("role")).toBe("status");
    expect(q(el, "[data-test=bill-load-error]")).not.toBeNull();
  });

  it("asks the provider once and disables other checks while a check is running", async () => {
    let finishCheck!: (value: { outcome: "not_charged" }) => void;
    const pending = new Promise<{ outcome: "not_charged" }>((resolve) => {
      finishCheck = resolve;
    });
    const api = stubApi({
      listStuckBillPayments: vi
        .fn()
        .mockResolvedValue([
          PAYMENT,
          { ...PAYMENT, billPaymentId: "bp-2", workingOrderId: "wo-2", orderNumber: 13 },
        ]),
      resolveStuckBillPayment: vi.fn().mockReturnValueOnce(pending),
    });
    const el = await mount(api);
    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    const confirm = q(el, "[data-test=confirm-bill-check]")!;
    confirm.click();
    confirm.click();
    await flush(el);
    const otherCheck = q(el, "[data-test=check-bill-payment-bp-2]")!;
    expect(otherCheck.hasAttribute("disabled")).toBe(true);
    otherCheck.click();
    await flush(el);
    expect(q(el, "[data-test=bill-check-dialog]")).toBeNull();

    const rows = await api.listStuckBillPayments();
    let answerReread!: (value: typeof rows) => void;
    vi.mocked(api.listStuckBillPayments).mockReturnValueOnce(
      new Promise((resolve) => (answerReread = resolve)),
    );
    const buttons = () =>
      ["check-bill-payment-bp-1", "attest-bill-payment-bp-1", "refresh-bill-recovery"].map(
        (name) => {
          const { disabled, loading } = q(
            el,
            `[data-test=${name}]`,
          ) as HTMLElementTagNameMap["wt-button"];
          return { disabled, loading };
        },
      );
    const greyed = { disabled: true, loading: false };
    const usable = { disabled: false, loading: false };
    finishCheck({ outcome: "not_charged" });
    await flush(el);
    expect(api.resolveStuckBillPayment).toHaveBeenCalledExactlyOnceWith("bp-1");
    expect(buttons()).toEqual([greyed, greyed, { disabled: false, loading: true }]);
    answerReread(rows);
    await flush(el);
    expect(buttons()).toEqual([usable, usable, usable]);
    expect(otherCheck.hasAttribute("disabled")).toBe(false);
  });

  it("names an order label holding a replacement pattern as written in the check and record windows", async () => {
    const el = await mount(
      stubApi({
        listStuckBillPayments: vi.fn().mockResolvedValue([{ ...PAYMENT, label: "Terrace $&" }]),
      }),
    );
    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=bill-check-dialog] p")!.textContent!.trim()).toBe(
      "Waitron will ask the card provider about Order 12 · Terrace $& and record an outcome only if it can confirm one. If the outcome is unclear, the bill stays locked.",
    );
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=bill-attest-dialog] p")!.textContent!.trim()).toMatch(
      /^Check Order 12 · Terrace \$& in the provider's own dashboard/,
    );
  });

  it("explains when a reader is still processing instead of suggesting another check", async () => {
    const api = stubApi({
      resolveStuckBillPayment: vi.fn().mockRejectedValue({
        code: "bill.payment_outcome_unconfirmed",
        params: { reason: "attempting" },
      }),
    });
    const el = await mount(api);
    q(el, "[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);
    expect(refusalBox(el)!.message).toContain("still processing");
    expect(refusalBox(el)!.message).not.toContain("Ask the card provider about it again");
  });

  it("shows who counted a refund and when, with only the confirmed outcome action", async () => {
    const countedAt = new Date();
    countedAt.setHours(21, 18, 0, 0);
    const row = { ...REFUND, countedBy: "Jo", countedAt: countedAt.toISOString() };
    const el = await mount(stubApi({ listStuckBillRefunds: vi.fn().mockResolvedValue([row]) }));
    expect(q(el, "[data-test=bill-refund-br-1]")!.textContent).toMatch(
      /Counted as not refunded by Jo\s·\s21:18/,
    );
    expect(q(el, "[data-test=check-bill-refund-br-1]")).toBeNull();
    q(el, "[data-test=attest-bill-refund-br-1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=bill-attest-pin]")).not.toBeNull();
  });

  it("checks a refund with its own route and reports the completed outcome", async () => {
    const api = stubApi({
      listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
      listStuckBillRefunds: vi.fn().mockResolvedValueOnce([REFUND]).mockResolvedValue([]),
    });
    const el = await mount(api);
    q(el, "[data-test=check-bill-refund-br-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);
    expect(api.resolveStuckBillRefund).toHaveBeenCalledWith("br-1");
    expect(q(el, "[data-test=bill-action-result]")!.textContent).toContain("Refund completed");
    expect(q(el, "[data-test=bill-refund-br-1]")).toBeNull();
  });

  it("records a provider-confirmed payment outcome and clears the form", async () => {
    const api = stubApi({
      listStuckBillPayments: vi.fn().mockResolvedValueOnce([PAYMENT]).mockResolvedValue([]),
      attestStuckBillPayment: vi.fn().mockResolvedValue({ outcome: "not_charged" }),
    });
    const el = await mount(api);
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "failed");
    change(el, "[data-test=bill-attest-note]", "Provider confirmed no charge");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(api.attestStuckBillPayment).toHaveBeenCalledWith("bp-1", {
      outcome: "failed",
      note: "Provider confirmed no charge",
      pin: "1234",
    });
    expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull();
    expect(q(el, "[data-test=bill-action-result]")!.textContent).toContain("Payment not charged");
  });

  it.each([
    ["payment", "attest-bill-payment-bp-1"],
    ["refund", "attest-bill-refund-br-1"],
  ])(
    "does not invite the browser to fill the manager PIN with a saved password (%s)",
    async (_kind, opener) => {
      const el = await mount(stubApi());
      q(el, `[data-test=${opener}]`)!.click();
      await flush(el);
      const pin = q(el, "[data-test=bill-attest-pin]")!.shadowRoot!;
      const native = pin.querySelector("input")!;
      expect(native.type).toBe("password");
      expect(native.autocomplete).toBe("off");
      const reveal = pin.querySelector<HTMLElement>('wt-button[aria-label="Show manager PIN"]');
      expect(reveal).not.toBeNull();
      reveal!.click();
      await vi.waitFor(() => expect(native.type).toBe("text"));
    },
  );

  it("requires a confirmed outcome, note and PIN before attesting a refund", async () => {
    const api = stubApi();
    const el = await mount(api);
    q(el, "[data-test=attest-bill-refund-br-1]")!.click();
    await flush(el);
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(api.attestStuckBillRefund).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(true);
    expect(q(el, "[data-test=bill-attest-dialog] wt-form-error-summary")).toBeNull();
    expect(errorOf(el, "bill-attest-outcome")).toBe(EMPTY_REQUIRED);
    expect(
      q(el, "[data-test=bill-attest-dialog] wt-input[name=note]")!.hasAttribute("required"),
    ).toBe(true);
    expect(
      q(el, "[data-test=bill-attest-dialog] wt-input[name=pin]")!.hasAttribute("required"),
    ).toBe(true);
    expect(
      (q(el, "[data-test=bill-attest-note]") as HTMLElement & { error: string }).error,
    ).toBeTruthy();
    change(el, "[data-test=bill-attest-pin]", "");
    await flush(el);
    expect(
      (q(el, "[data-test=bill-attest-pin]") as HTMLElement & { error: string }).error,
    ).toBeTruthy();

    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "completed");
    change(el, "[data-test=bill-attest-note]", "  Provider confirmed a refund  ");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(api.attestStuckBillRefund).toHaveBeenCalledWith("br-1", {
      outcome: "completed",
      note: "Provider confirmed a refund",
      pin: "1234",
    });
  });

  it.each(["en", "ca-ES", "ca-ES-valencia", "eu-ES"] as const)(
    "keeps the %s attestation form and PIN refusal visible for correction",
    async (locale) => {
      setLocale(locale);
      const api = stubApi({
        attestStuckBillPayment: vi.fn().mockRejectedValue({ code: "pin.invalid" }),
      });
      const el = await mount(api);
      q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
      await flush(el);
      await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
      change(el, "[data-test=bill-attest-note]", "Provider says no charge");
      change(el, "[data-test=bill-attest-pin]", "0000");
      await flush(el);
      q(el, "[data-test=confirm-bill-attest]")!.click();
      await flush(el);
      expect(api.attestStuckBillPayment).toHaveBeenCalledWith("bp-1", {
        outcome: "received",
        note: "Provider says no charge",
        pin: "0000",
      });
      expect(q(el, "[data-test=bill-attest-dialog]")).not.toBeNull();
      expect(errorOf(el, "bill-attest-pin")).toBe(
        locale === "eu-ES"
          ? "PINa ez da zuzena."
          : locale === "en"
            ? "Incorrect PIN"
            : "PIN incorrecte",
      );
    },
  );

  it("clears the outcome, note and PIN when a different row's form opens", async () => {
    const el = await mount();
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
    change(el, "[data-test=bill-attest-note]", "First order note");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=bill-attest-dialog]")!.dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    q(el, "[data-test=attest-bill-refund-br-1]")!.click();
    await flush(el);
    expect(
      (q(el, "[data-test=bill-attest-outcome]") as HTMLElement & { value: string }).value,
    ).toBe("");
    expect((q(el, "[data-test=bill-attest-note]") as HTMLElement & { value: string }).value).toBe(
      "",
    );
    expect((q(el, "[data-test=bill-attest-pin]") as HTMLElement & { value: string }).value).toBe(
      "",
    );
  });

  it("closes a stale attestation and refreshes the row after the server says it is no longer pending", async () => {
    const api = stubApi({
      listStuckBillPayments: vi.fn().mockResolvedValueOnce([PAYMENT]).mockResolvedValue([]),
      attestStuckBillPayment: vi.fn().mockRejectedValue({ code: "bill.payment_not_stuck" }),
    });
    const el = await mount(api);
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "received");
    change(el, "[data-test=bill-attest-note]", "Provider confirms received");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull();
    expect(q(el, "[data-test=bill-payment-bp-1]")).toBeNull();
    expect(refusalBox(el)?.message).toBeTruthy();
  });

  it("says nothing about errors before the first submission, and Record works", async () => {
    const el = await mount();
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    change(el, "[data-test=bill-attest-note]", " ");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe("");
    expect(errorOf(el, "bill-attest-outcome")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(false);
  });

  it("on an invalid submission focuses the first invalid field, marks it and disables Record", async () => {
    const el = await mount();
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    const outcome = q(el, "[data-test=bill-attest-outcome]")!;
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(outcome));
    const control = outcome.shadowRoot!.querySelector(".trigger")!;
    expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(control.hasAttribute("aria-describedby")).toBe(false);
    expect(attestDisabled(el)).toBe(true);

    chooseOutcome(el, "received");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    const note = q(el, "[data-test=bill-attest-note]")!;
    await vi.waitFor(() =>
      expect(note.shadowRoot!.activeElement).toBe(note.shadowRoot!.querySelector("input")),
    );
  });

  it("re-checks every change after a failed submission, and Record works again once all are fixed", async () => {
    const el = await mount();
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    change(el, "[data-test=bill-attest-note]", "Provider confirmed");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);

    change(el, "[data-test=bill-attest-note]", "Provider confirmed");
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe("");
    expect(errorOf(el, "bill-attest-pin")).toBe(EMPTY_REQUIRED);
    expect(attestDisabled(el)).toBe(true);

    change(el, "[data-test=bill-attest-note]", "  ");
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe(EMPTY_REQUIRED);

    change(el, "[data-test=bill-attest-note]", "Provider confirmed");
    change(el, "[data-test=bill-attest-pin]", "1234");
    chooseOutcome(el, "received");
    await flush(el);
    expect(errorOf(el, "bill-attest-outcome")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(false);
  });

  it("keeps a refused PIN, with Record working, until the PIN changes, focusing it when the refusal arrives", async () => {
    const el = await mount(
      stubApi({ attestStuckBillPayment: vi.fn().mockRejectedValue({ code: "pin.invalid" }) }),
    );
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    chooseOutcome(el, "received");
    change(el, "[data-test=bill-attest-note]", "Provider says no charge");
    change(el, "[data-test=bill-attest-pin]", "0000");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    const pin = q(el, "[data-test=bill-attest-pin]")!;
    await vi.waitFor(() =>
      expect(pin.shadowRoot!.activeElement).toBe(pin.shadowRoot!.querySelector("input")),
    );
    expect(errorOf(el, "bill-attest-pin")).toBe(codeMessage("pin.invalid"));
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(false);

    change(el, "[data-test=bill-attest-note]", "Provider says no charge today");
    await flush(el);
    expect(errorOf(el, "bill-attest-pin")).toBe(codeMessage("pin.invalid"));
    expect(attestDisabled(el)).toBe(false);

    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    expect(errorOf(el, "bill-attest-pin")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(false);
  });

  it("shows a refusal that names no field in the dialog's bottom message and leaves Record working", async () => {
    const attest = vi.fn().mockRejectedValue({ code: "bill.attestation_contradicted" });
    const el = await mount(stubApi({ attestStuckBillPayment: attest }));
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    chooseOutcome(el, "received");
    change(el, "[data-test=bill-attest-note]", "Provider says received");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("bill.attestation_contradicted"));
    expect(q(el, "[data-test=bill-attest-dialog] [role=alert]")).toBeNull();
    expect(attestDisabled(el)).toBe(false);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(attest).toHaveBeenCalledTimes(2);
  });

  it("starts again when the form is reopened: no messages, Record quiet, and working after an edit", async () => {
    const el = await mount();
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe(EMPTY_REQUIRED);
    q(el, "[data-test=bill-attest-dialog]")!.dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    q(el, "[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe("");
    expect(errorOf(el, "bill-attest-outcome")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(true);
    change(el, "[data-test=bill-attest-note]", "Provider confirmed");
    await flush(el);
    expect(errorOf(el, "bill-attest-note")).toBe("");
    expect(errorOf(el, "bill-attest-outcome")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(attestDisabled(el)).toBe(false);
  });

  it.each([
    ["attempting", "payments.bill.state_attempting"],
    ["voided", "payments.bill.state_failed"],
    ["captured", "payments.bill.state_charged"],
    ["refunded", "payments.bill.state_charged"],
    ["partially_refunded", "payments.bill.state_charged"],
    ["initiated", "payments.bill.state_started"],
    [null, "payments.bill.state_missing"],
  ] as const)(
    "says what the provider has for a pending payment in state %s",
    async (providerState, key) => {
      const el = await mount(
        stubApi({
          listStuckBillPayments: vi.fn().mockResolvedValue([{ ...PAYMENT, providerState }]),
        }),
      );
      const label = [...q(el, "[data-test=bill-payment-bp-1]")!.querySelectorAll("dt")].find(
        (dt) => dt.textContent!.trim() === t("payments.bill.provider_state"),
      )!;
      expect(label.nextElementSibling!.textContent!.trim()).toBe(t(key));
    },
  );

  it("says when a pending payment's provider was not recorded, and a refund was never sent", async () => {
    const el = await mount(
      stubApi({
        listStuckBillPayments: vi.fn().mockResolvedValue([{ ...PAYMENT, provider: null }]),
        listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
        listStuckBillRefunds: vi.fn().mockResolvedValue([{ ...REFUND, sentAt: null }]),
      }),
    );
    expect(q(el, "[data-test=bill-payment-bp-1]")!.textContent).toContain(
      t("payments.bill.provider_unknown"),
    );
    const refund = q(el, "[data-test=bill-refund-br-1]")!;
    expect(refund.textContent).toContain(t("payments.bill.not_sent"));
  });

  it.each([
    [
      "payment",
      "bill.payment_outcome_unconfirmed",
      "attempting",
      "payments.bill.payment_attempting",
    ],
    [
      "payment",
      "bill.payment_outcome_unconfirmed",
      "unreachable",
      "payments.bill.payment_unreachable",
    ],
    ["payment", "bill.payment_outcome_unconfirmed", "ambiguous", "payments.bill.payment_ambiguous"],
    ["payment", "bill.payment_outcome_unconfirmed", "copied", "payments.bill.payment_copied"],
    ["refund", "bill.refund_outcome_unconfirmed", "pending", "payments.bill.refund_pending"],
    ["refund", "bill.refund_outcome_unconfirmed", "not_found", "payments.bill.refund_not_found"],
    ["refund", "bill.refund_outcome_unconfirmed", "ambiguous", "payments.bill.refund_ambiguous"],
    [
      "refund",
      "bill.refund_outcome_unconfirmed",
      "unreachable",
      "payments.bill.refund_unreachable",
    ],
  ] as const)(
    "a %s check left unconfirmed by %s, reason %s, says why",
    async (kind, code, reason, key) => {
      const refusal = vi.fn().mockRejectedValue({ code, params: { reason } });
      const el = await mount(
        stubApi(
          kind === "payment"
            ? { resolveStuckBillPayment: refusal }
            : { resolveStuckBillRefund: refusal },
        ),
      );
      q(el, `[data-test=check-bill-${kind}-${kind === "payment" ? "bp-1" : "br-1"}]`)!.click();
      await flush(el);
      q(el, "[data-test=confirm-bill-check]")!.click();
      await flush(el);
      const order = kind === "payment" ? "Order 12 · Terrace 3" : "Order 13";
      expect(refusalBox(el)!.message).toBe(`${order}: ${t(key)}`);
    },
  );

  it.each([
    ["payment", "bill.payment_outcome_unconfirmed"],
    ["refund", "bill.refund_outcome_unconfirmed"],
  ] as const)(
    "a %s check left unconfirmed for a reason it does not know says the code's own message",
    async (kind, code) => {
      const refusal = vi.fn().mockRejectedValue({ code, params: { reason: "something_new" } });
      const el = await mount(
        stubApi(
          kind === "payment"
            ? { resolveStuckBillPayment: refusal }
            : { resolveStuckBillRefund: refusal },
        ),
      );
      q(el, `[data-test=check-bill-${kind}-${kind === "payment" ? "bp-1" : "br-1"}]`)!.click();
      await flush(el);
      q(el, "[data-test=confirm-bill-check]")!.click();
      await flush(el);
      expect(refusalBox(el)!.message).toContain(codeMessage(code));
    },
  );
});

describe("bill recovery's outcome field", () => {
  type Combobox = HTMLElement & {
    options: { value: string; label: string }[];
    value: string;
    label: string;
    name: string;
    placeholder: string;
    search: string;
    required: boolean;
    disabled: boolean;
    error: string;
  };

  it.each([
    [
      "payment",
      "attest-bill-payment-bp-1",
      "received",
      "payments.bill.received_option",
      "payments.bill.failed_payment_option",
    ],
    [
      "refund",
      "attest-bill-refund-br-1",
      "completed",
      "payments.bill.completed_option",
      "payments.bill.failed_refund_option",
    ],
  ] as const)(
    "picks a %s's confirmed outcome from a required dropdown, prompting a choice",
    async (_kind, opener, confirmed, confirmedKey, failedKey) => {
      const el = await mount();
      q(el, `[data-test=${opener}]`)!.click();
      await flush(el);
      const outcome = q(el, "wt-combobox[data-test=bill-attest-outcome]") as Combobox;
      expect(outcome.name).toBe("outcome");
      expect(outcome.label).toBe(t("payments.bill.outcome"));
      expect(outcome.required).toBe(true);
      expect(outcome.search).toBe("auto");
      expect(outcome.placeholder).toBe(t("payments.bill.choose_outcome"));
      expect(outcome.options).toEqual([
        { value: confirmed, label: t(confirmedKey) },
        { value: "failed", label: t(failedKey) },
      ]);
      expect(outcome.value).toBe("");

      change(el, "[data-test=bill-attest-note]", "Provider confirmed");
      await flush(el);
      q(el, "[data-test=confirm-bill-attest]")!.click();
      await flush(el);
      expect(outcome.error).toBe(EMPTY_REQUIRED);
      await chooseOption(outcome, "failed");
      await flush(el);
      expect(outcome.error).toBe("");
      expect(outcome.value).toBe("failed");
    },
  );
});

describe("a stuck refund action refused for a missing permission", () => {
  const REFUSED = { code: "authorization.not_permitted", params: { permission: "sale.refund" } };

  async function mountWith(api: DashboardApi) {
    const signIn = vi.fn().mockResolvedValue("signed-in");
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api,
      request: vi.fn() as unknown as PaymentsScreen["request"],
      panels: [],
      surface: "checks",
      permissionContinuation: { signIn } as unknown as PaymentsScreen["permissionContinuation"],
    });
    await flush(el);
    return { el, signIn };
  }

  it("shows the refusal and an in-place sign-in for the check, which the shell runs", async () => {
    const api = stubApi({ resolveStuckBillRefund: vi.fn().mockRejectedValue(REFUSED) });
    const { el, signIn } = await mountWith(api);
    q(el, "[data-test=check-bill-refund-br-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);

    expect(refusalBox(el)!.message).toBe(`Order 13: ${codeMessage("authorization.not_permitted")}`);
    const button = q(el, "[data-test=bill-permission-sign-in]")!;
    expect(button.textContent!.trim()).toBe(t("permission_sign_in.heading"));
    expect(button.previousElementSibling).toBe(q(el, "[data-test=refresh-bill-recovery]"));
    expect(getComputedStyle(button.parentElement!).flexWrap).toBe("wrap");
    el.style.width = "900px";
    const refresh = button.previousElementSibling!.getBoundingClientRect();
    expect(button.getBoundingClientRect().left - refresh.right).toBe(8);
    const loads = vi.mocked(api.listStuckBillRefunds).mock.calls.length;
    button.click();
    await flush(el);

    expect(signIn).toHaveBeenCalledExactlyOnceWith({
      permission: "sale.refund",
      title: "permission_sign_in.check_payment",
      signal: expect.any(AbortSignal),
    });
    expect(signIn.mock.calls[0]![0].signal.aborted).toBe(false);
    expect(vi.mocked(api.listStuckBillRefunds).mock.calls.length).toBe(loads);
  });

  it("closes a refused recording and offers the same sign-in", async () => {
    const api = stubApi({ attestStuckBillRefund: vi.fn().mockRejectedValue(REFUSED) });
    const { el, signIn } = await mountWith(api);
    q(el, "[data-test=attest-bill-refund-br-1]")!.click();
    await flush(el);
    await chooseOption(q(el, "[data-test=bill-attest-outcome]")!, "failed");
    change(el, "[data-test=bill-attest-note]", "Provider shows no refund");
    change(el, "[data-test=bill-attest-pin]", "1234");
    await flush(el);
    q(el, "[data-test=confirm-bill-attest]")!.click();
    await flush(el);

    expect(q(el, "[data-test=bill-attest-dialog]")).toBeNull();
    expect(refusalBox(el)!.message).toContain(codeMessage("authorization.not_permitted"));
    q(el, "[data-test=bill-permission-sign-in]")!.click();
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({ title: "permission_sign_in.record_outcome" }),
    );
  });

  it("offers no sign-in for a refusal that names no permission", async () => {
    const api = stubApi({
      resolveStuckBillRefund: vi.fn().mockRejectedValue({ code: "bill.refund_not_stuck" }),
    });
    const { el } = await mountWith(api);
    q(el, "[data-test=check-bill-refund-br-1]")!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await flush(el);

    expect(refusalBox(el)).not.toBeNull();
    expect(q(el, "[data-test=bill-permission-sign-in]")).toBeNull();
  });
});

const TENDER = {
  workingOrderId: "bill/17",
  invoiceNumber: "A/17",
  reason: "Goodwill",
  provider: "fake",
  providerPaymentRef: "capture-1",
  id: "tr-1",
  saleId: "sale-1",
  tenderId: "tender-1",
  state: "pending",
  appliedAmount: "12.50",
  tipAmount: "1.00",
  createdAt: "2026-10-16T12:00:00.000Z",
  completedAt: null,
} as const;

const ABANDONED = {
  paymentRef: "lost-1",
  workingOrderId: "order-1",
  externalRef: "charge-1",
  amount: "10.00",
  claimedAt: "2026-07-25T12:00:00.000Z",
  settledAt: "2026-07-01T12:00:00.000Z",
  outcome: "confirmed",
};

const LISTS = [
  {
    read: "listStuckBillPayments",
    heading: "Bill payments",
    words: "Bill payments could not be loaded.",
    row: PAYMENT,
    shown: "[data-test=bill-payment-bp-1]",
    press: "[data-test=check-bill-payment-bp-1]",
    opens: "[data-test=bill-check-dialog]",
  },
  {
    read: "listStuckBillRefunds",
    heading: "Refunds",
    words: "Bill refunds could not be loaded.",
    row: REFUND,
    shown: "[data-test=bill-refund-br-1]",
    press: "[data-test=check-bill-refund-br-1]",
    opens: "[data-test=bill-check-dialog]",
  },
  {
    read: "listStuckTenderRefunds",
    heading: "Refunds after invoicing",
    words: "Refunds after invoicing could not be loaded.",
    row: TENDER,
    shown: "[data-test=tender-refund-tr-1]",
    press: "[data-test=check-tender-refund-tr-1]",
    opens: "[data-test=bill-check-dialog]",
  },
  {
    read: "listHeldPayments",
    heading: "Held: paid out at a different amount",
    words: "Held payments could not be loaded.",
    row: HELD,
    shown: "[data-test=held-payment-h-1]",
    press: "[data-test=record-held-h-1]",
    opens: "[data-test=held-outcome-dialog]",
  },
  {
    read: "listAbandonedRefunds",
    heading: "Abandoned-order refunds",
    words: "Abandoned-order refunds could not be loaded.",
    row: ABANDONED,
    shown: "[data-test=abandoned-refunds] li",
    press: null,
    opens: null,
  },
] as const;

type Read = (typeof LISTS)[number]["read"];

describe("a failed read of one of the lists on Check card payments", () => {
  const OWN = { code: "server.internal" };
  const OTHER = { code: "authorization.not_permitted", status: 403 };
  const UNREACHABLE = { code: "connection.failed" };

  /** Every list answers with one row, but for the reads `failing` names, whose nth answer fails
   * with its nth error, where it has one. */
  function listsApi(failing: Partial<Record<Read, readonly (object | null)[]>>): DashboardApi {
    return stubApi(
      Object.fromEntries(
        LISTS.map(({ read, row }) => {
          const list = vi.fn().mockResolvedValue([row]);
          for (const error of failing[read] ?? [])
            if (error) list.mockRejectedValueOnce(error);
            else list.mockResolvedValueOnce([row]);
          return [read, list];
        }),
      ),
    );
  }

  it("shows a hidden bill’s payment reference without a broken link", async () => {
    const api = listsApi({});
    vi.mocked(api.listAbandonedRefunds).mockResolvedValue([
      { ...ABANDONED, outcome: "confirmed", hiddenBill: true },
    ]);
    const el = await mount(api, { canViewReport: true });
    const row = q(el, "[data-test=abandoned-refunds] li")!;
    expect(row.textContent).toContain("lost-1");
    expect(row.querySelector("a")).toBeNull();
  });

  it("links each payment check to its own bill, including a sale without a working order", async () => {
    const api = listsApi({});
    vi.mocked(api.listStuckTenderRefunds).mockResolvedValue([
      TENDER,
      { ...TENDER, id: "tr-2", workingOrderId: null, saleId: "sale-2" },
    ]);
    const el = await mount(api, { canViewReport: true });
    for (const { shown, row } of LISTS)
      expect(q(el, shown)?.querySelector("a")?.pathname, shown).toBe(
        "/orders/order/" + encodeURIComponent(row.workingOrderId),
      );
    expect(q(el, "[data-test=tender-refund-tr-2] a")?.getAttribute("href")).toBe(
      "/orders/order/sale-2",
    );
    expect(getComputedStyle(q(el, "[data-test=tender-refund-tr-2] a")!).fontWeight).toBe("400");
  });

  it("keeps the payment references as text without report access", async () => {
    const el = await mount(listsApi({}), { canViewReport: false });
    for (const { shown } of LISTS) {
      expect(q(el, shown)?.textContent?.trim()).toBeTruthy();
      expect(q(el, shown)?.querySelector("a"), shown).toBeNull();
    }
  });

  const panels = (el: PaymentsScreen) => [
    ...el.shadowRoot!.querySelectorAll("[data-first-read-failed]"),
  ];
  const wordsOf = (panel: Element | null) =>
    panel?.querySelector("[role=alert]")!.textContent!.trim();
  const ownPanel = (el: PaymentsScreen, read: Read) => q(el, `[data-test=load-error-${read}]`);
  const retryIn = (panel: Element | null) =>
    panel!.querySelector<HTMLElement & { loading: boolean }>("[data-first-read-retry]")!;
  const headed = (el: PaymentsScreen, heading: string) =>
    [...el.shadowRoot!.querySelectorAll("h2, h3")].some((h) => h.textContent === heading);

  /** What follows `heading` in its own list, up to the next heading or the section's end. */
  const under = (el: PaymentsScreen, heading: string) => {
    const found = [...el.shadowRoot!.querySelectorAll("h2, h3")].filter(
      (h) => h.textContent === heading,
    );
    expect(found, heading).toHaveLength(1);
    const next = found[0]!.nextElementSibling;
    return next === null || next.localName === "h3" || next.matches("[data-test=held-payments]")
      ? null
      : next;
  };

  /** The reads sent so far, by list. */
  const counts = (api: DashboardApi) =>
    Object.fromEntries(LISTS.map(({ read }) => [read, vi.mocked(api[read]).mock.calls.length]));
  const countsWith = (twice: readonly Read[]) =>
    Object.fromEntries(LISTS.map(({ read }) => [read, twice.includes(read) ? 2 : 1]));

  it.each(LISTS)(
    "shows $read's own panel under its heading, and its Try again reads only that list",
    async ({ read, heading, words, shown }) => {
      const api = listsApi({ [read]: [OWN] });
      const el = await mount(api);
      expect(panels(el).map(wordsOf)).toEqual([words]);
      expect(ownPanel(el, read)!.previousElementSibling!.textContent).toBe(heading);
      expect(ownPanel(el, read)!.contains(panels(el)[0]!)).toBe(true);
      expect(q(el, "[data-test=bill-load-error]")).toBeNull();
      expect(q(el, shown)).toBeNull();
      expect(q(el, ".empty-read-message")).toBeNull();
      for (const other of LISTS.filter((list) => list.read !== read)) {
        expect(q(el, other.shown)).not.toBeNull();
        if (other.press) expect(q(el, other.press)!.hasAttribute("disabled")).toBe(false);
      }

      retryIn(ownPanel(el, read)).click();
      await vi.waitFor(() => expect(q(el, shown)).not.toBeNull());
      expect(panels(el)).toHaveLength(0);
      expect(counts(api)).toEqual(countsWith([read]));
    },
  );

  it.each([
    [
      "es",
      [
        "No se pudieron cargar los pagos de cuentas.",
        "No se pudieron cargar las devoluciones de cuentas.",
        "No se pudieron cargar las devoluciones después de facturar.",
        "No se pudieron cargar los pagos retenidos.",
        "No se pudieron cargar las devoluciones de pedidos abandonados.",
      ],
    ],
    ...["ca-ES", "ca-ES-valencia"].map(
      (locale) =>
        [
          locale,
          [
            "No s’han pogut carregar els pagaments de comptes.",
            "No s’han pogut carregar les devolucions de comptes.",
            "No s’han pogut carregar les devolucions després de facturar.",
            "No s’han pogut carregar els pagaments retinguts.",
            "No s’han pogut carregar les devolucions de comandes abandonades.",
          ],
        ] as const,
    ),
  ] as const)("names each list in its own panel in %s", async (locale, words) => {
    setLocale(locale);
    const el = await mount(
      listsApi(Object.fromEntries(LISTS.map(({ read }) => [read, [OWN]] as const))),
    );
    expect(panels(el).map(wordsOf)).toEqual(words);
  });

  it("gives two lists failing for different reasons a panel each, with its own reason", async () => {
    const api = listsApi({ listStuckBillRefunds: [OWN], listHeldPayments: [OTHER] });
    const el = await mount(api);
    expect(panels(el)).toHaveLength(2);
    expect(wordsOf(ownPanel(el, "listStuckBillRefunds"))).toBe("Bill refunds could not be loaded.");
    const held = `Held payments could not be loaded. ${codeMessage("authorization.not_permitted")}`;
    expect(wordsOf(ownPanel(el, "listHeldPayments"))).toBe(held);

    retryIn(ownPanel(el, "listStuckBillRefunds")).click();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-refund-br-1]")).not.toBeNull());
    expect(panels(el).map(wordsOf)).toEqual([held]);
    expect(counts(api)).toEqual(countsWith(["listStuckBillRefunds"]));
  });

  it("speaks for the unreachable lists in the page's panel, beside the own panel of a list refused for its own reason", async () => {
    const api = listsApi({
      listStuckBillPayments: [UNREACHABLE],
      listStuckBillRefunds: [OWN],
      listAbandonedRefunds: [UNREACHABLE],
    });
    const el = await mount(api);
    const page = q(el, "[data-test=bill-load-error]")!;
    expect(q(el, "h1")!.nextElementSibling).toBe(page);
    expect(panels(el).map(wordsOf)).toEqual([
      "Can't reach the box.",
      "Bill refunds could not be loaded.",
    ]);
    expect(page.contains(panels(el)[0]!)).toBe(true);
    expect(ownPanel(el, "listStuckBillRefunds")!.contains(panels(el)[1]!)).toBe(true);
    for (const heading of ["Bill payments", "Abandoned-order refunds"]) {
      expect(headed(el, heading)).toBe(true);
      expect(under(el, heading)).toBeNull();
    }
    expect(q(el, ".empty-read-message")).toBeNull();

    retryIn(page).click();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-load-error]")).toBeNull());
    expect(counts(api)).toEqual(countsWith(["listStuckBillPayments", "listAbandonedRefunds"]));
    expect(q(el, "[data-test=bill-payment-bp-1]")).not.toBeNull();
    expect(q(el, "[data-test=abandoned-refunds] li")).not.toBeNull();
    expect(panels(el).map(wordsOf)).toEqual(["Bill refunds could not be loaded."]);
  });

  it.each(LISTS)(
    "keeps only $read's heading when the page's panel speaks for it and it has no rows",
    async ({ read, heading, shown }) => {
      const el = await mount(listsApi({ [read]: [UNREACHABLE] }));
      expect(panels(el).map(wordsOf)).toEqual(["Can't reach the box."]);
      expect(under(el, heading)).toBeNull();
      expect(q(el, shown)).toBeNull();
      expect(q(el, ".empty-read-message")).toBeNull();
    },
  );

  it("keeps the heading of a list last read as empty when a later read cannot reach the box", async () => {
    const api = listsApi({});
    vi.mocked(api.listHeldPayments)
      .mockReset()
      .mockResolvedValueOnce([])
      .mockRejectedValue(UNREACHABLE);
    const el = await mount(api);
    expect(headed(el, "Held: paid out at a different amount")).toBe(false);
    api.liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-load-error]")).not.toBeNull());
    expect(under(el, "Held: paid out at a different amount")).toBeNull();
  });

  it("does not draw the heading of an unreachable list this person may not see", async () => {
    const el = await mount(
      listsApi(Object.fromEntries(LISTS.map(({ read }) => [read, [UNREACHABLE]] as const))),
      { canManageHardware: false },
    );
    expect(headed(el, "Refunds")).toBe(true);
    expect(headed(el, "Bill payments")).toBe(false);
    expect(headed(el, "Held: paid out at a different amount")).toBe(false);
  });

  it("drops the headings of an unreachable list and a list with rows when this person loses the right to see them", async () => {
    const el = await mount(listsApi({ listStuckBillPayments: [UNREACHABLE] }));
    expect(headed(el, "Bill payments")).toBe(true);
    expect(headed(el, "Held: paid out at a different amount")).toBe(true);
    el.canManageHardware = false;
    await flush(el);
    expect(headed(el, "Refunds")).toBe(true);
    expect(headed(el, "Bill payments")).toBe(false);
    expect(headed(el, "Held: paid out at a different amount")).toBe(false);
  });

  it("shows exactly one panel, over every list's heading, when no list can be reached, and its Try again reads every list", async () => {
    const api = listsApi(
      Object.fromEntries(LISTS.map(({ read }) => [read, [UNREACHABLE]] as const)),
    );
    const el = await mount(api);
    expect(panels(el).map(wordsOf)).toEqual(["Can't reach the box."]);
    expect(q(el, "[data-test=bill-load-error] [data-first-read-failed]")).not.toBeNull();
    for (const { heading } of LISTS) {
      expect(headed(el, heading)).toBe(true);
      expect(under(el, heading)).toBeNull();
    }
    retryIn(q(el, "[data-test=bill-load-error]")).click();
    await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
    expect(counts(api)).toEqual(countsWith(LISTS.map(({ read }) => read)));
    for (const { shown } of LISTS) expect(q(el, shown)).not.toBeNull();
  });

  it.each(LISTS)(
    "keeps $read's rows usable under its own panel when a later read fails for its own reason",
    async ({ read, heading, words, shown, press, opens }) => {
      const api = listsApi({ [read]: [null, OWN] });
      const el = await mount(api);
      api.liveData.refresh();
      await vi.waitFor(() => expect(ownPanel(el, read)).not.toBeNull());
      expect(panels(el).map(wordsOf)).toEqual([words]);
      expect(ownPanel(el, read)!.previousElementSibling!.textContent).toBe(heading);
      const row = q(el, shown)!;
      expect(
        ownPanel(el, read)!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(row.closest(".read-kept")).toBeNull();
      if (!press) return;
      q(el, press)!.click();
      await flush(el);
      expect(q(el, opens)).not.toBeNull();
    },
  );

  const gapBelow = (above: Element, below: Element) =>
    below.getBoundingClientRect().top - above.getBoundingClientRect().bottom;

  it.each([
    ["listStuckBillRefunds", ["listStuckTenderRefunds", "listHeldPayments"]],
    ["listHeldPayments", []],
  ] as const)(
    "leaves only the section's own padding under %s's panel when it comes last",
    async (read, empty) => {
      const api = listsApi({ [read]: [OWN] });
      for (const other of empty) vi.mocked(api[other]).mockReset().mockResolvedValue([]);
      const el = await mount(api);
      const section = q(el, "[data-test=bill-recovery]")!;
      const { paddingBottom, borderBottomWidth } = getComputedStyle(section);
      const inner = section.getBoundingClientRect().bottom - parseFloat(borderBottomWidth);
      const panel = ownPanel(el, read)!.querySelector("[data-first-read-failed]")!;
      expect(paddingBottom).toBe("16px");
      expect(inner - panel.getBoundingClientRect().bottom).toBeCloseTo(16, 1);
    },
  );

  it("keeps a gap between a panel and the rows, section or disclosure below it", async () => {
    const api = listsApi({
      listStuckBillPayments: [UNREACHABLE],
      listStuckBillRefunds: [null, OWN],
      listAbandonedRefunds: [OWN, OWN],
    });
    const el = await mount(api);
    expect(
      gapBelow(q(el, "[data-test=bill-load-error]")!, q(el, "[data-test=bill-recovery]")!),
    ).toBeCloseTo(12, 1);
    expect(gapBelow(ownPanel(el, "listAbandonedRefunds")!, q(el, "wt-disclosure")!)).toBeCloseTo(
      12,
      1,
    );
    api.liveData.refresh();
    await vi.waitFor(() => expect(ownPanel(el, "listStuckBillRefunds")).not.toBeNull());
    expect(
      gapBelow(ownPanel(el, "listStuckBillRefunds")!, q(el, "[data-test=bill-refund-br-1]")!),
    ).toBeCloseTo(12, 1);
  });

  it.each(LISTS)(
    "keeps $read's rows under its heading when a later read cannot reach the box",
    async ({ read, heading, shown }) => {
      const api = listsApi({ [read]: [null, UNREACHABLE] });
      const el = await mount(api);
      api.liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(1));
      expect(q(el, "[data-test=bill-load-error]")!.contains(panels(el)[0]!)).toBe(true);
      expect(headed(el, heading)).toBe(true);
      expect(q(el, shown)).not.toBeNull();
    },
  );

  it.each([
    ["listStuckBillPayments", "Bill payments", "no-bill-payments"],
    ["listStuckBillRefunds", "Refunds", "no-bill-refunds"],
  ] as const)(
    "stops saying %s is empty once the box cannot be reached, and keeps only its heading",
    async (read, heading, empty) => {
      const api = listsApi({});
      vi.mocked(api[read]).mockReset().mockResolvedValueOnce([]).mockRejectedValue(UNREACHABLE);
      const el = await mount(api);
      expect(q(el, `[data-test=${empty}]`)).not.toBeNull();
      api.liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(1));
      expect(q(el, `[data-test=${empty}]`)).toBeNull();
      expect(headed(el, heading)).toBe(true);
      expect(under(el, heading)).toBeNull();
    },
  );

  it.each([
    ["a list's own panel", OWN, "load-error-listHeldPayments"],
    ["the page's panel", UNREACHABLE, "bill-load-error"],
  ] as const)(
    "keeps Try again busy in %s until the answer, then moves focus to it again or to the heading",
    async (_panel, error, test) => {
      const api = listsApi({ listStuckBillRefunds: [OWN], listHeldPayments: [error] });
      const answers: (() => void)[] = [];
      const answer = (settle: () => unknown) =>
        vi.mocked(api.listHeldPayments).mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => answers.push(resolve));
          return settle() as never;
        });
      answer(() => {
        throw error;
      });
      answer(() => [HELD]);
      const el = await mount(api);
      const panel = () => q(el, `[data-test=${test}]`);

      retryIn(panel()).focus();
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(retryIn(panel()).loading).toBe(true);
      answers[0]!();
      await vi.waitFor(() => expect(retryIn(panel()).loading).toBe(false));
      await flush(el);
      expect(el.shadowRoot!.activeElement).toBe(retryIn(panel()));

      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      expect(retryIn(panel()).loading).toBe(true);
      answers[1]!();
      await vi.waitFor(() => expect(panel()).toBeNull());
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
      expect(ownPanel(el, "listStuckBillRefunds")).not.toBeNull();
    },
  );

  /** Keeps the next answer of `read` back until the test gives it. */
  function hold(api: DashboardApi, read: Read) {
    const held = {} as { answer: (rows: readonly object[]) => void; fail: (error: object) => void };
    (api[read] as Mock).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          held.answer = resolve;
          held.fail = reject;
        }),
    );
    return held;
  }
  const sent = (api: DashboardApi, read: Read, times: number) =>
    vi.waitFor(() => expect(api[read]).toHaveBeenCalledTimes(times));
  const pagePanel = (el: PaymentsScreen) => q(el, "[data-test=bill-load-error]");

  it.each(LISTS)(
    "keeps $read's rows without a panel when a live read begun before Try again fails after it",
    async ({ read, shown }) => {
      const api = listsApi({ [read]: [UNREACHABLE] });
      const live = hold(api, read);
      const el = await mount(api);
      api.liveData.refresh();
      await sent(api, read, 2);
      retryIn(pagePanel(el)).click();
      await vi.waitFor(() => expect(q(el, shown)).not.toBeNull());
      expect(api[read]).toHaveBeenCalledTimes(3);
      live.fail(UNREACHABLE);
      await flush(el);
      expect(panels(el)).toHaveLength(0);
      expect(q(el, shown)).not.toBeNull();
    },
  );

  /** Settles the row `read` lists through its window, up to the press that sends the action. */
  async function settleRow(el: PaymentsScreen, read: Read): Promise<void> {
    q(el, LISTS.find((list) => list.read === read)!.press!)!.click();
    await flush(el);
    if (read === "listHeldPayments") {
      await chooseOption(q(el, "[data-test=held-outcome-outcome]")!, "put_on_bill");
      change(el, "[data-test=held-outcome-pin]", "1234");
      await flush(el);
      q(el, "[data-test=confirm-held-outcome]")!.click();
    } else q(el, "[data-test=confirm-bill-check]")!.click();
  }

  const ACTIONABLE = LISTS.filter(({ press }) => press !== null);

  it.each(ACTIONABLE)(
    "keeps a settled row of $read gone when a live read begun before the action answers last",
    async ({ read, row, shown }) => {
      const api = listsApi({});
      const el = await mount(api);
      const live = hold(api, read);
      (api[read] as Mock).mockResolvedValue([]);
      api.liveData.refresh();
      await sent(api, read, 2);
      await settleRow(el, read);
      await vi.waitFor(() => expect(q(el, shown)).toBeNull());
      expect(api[read]).toHaveBeenCalledTimes(3);
      live.answer([row]);
      await flush(el);
      expect(q(el, shown)).toBeNull();
    },
  );

  it.each(ACTIONABLE)(
    "drops a settled row of $read once the read after the action answers, though a live read begun before the action answered in between",
    async ({ read, row, shown }) => {
      const api = listsApi({});
      const el = await mount(api);
      const live = hold(api, read);
      const after = hold(api, read);
      api.liveData.refresh();
      await sent(api, read, 2);
      await settleRow(el, read);
      await sent(api, read, 3);
      live.answer([{ ...row, orderNumber: 99, invoiceNumber: "F-99" }]);
      await vi.waitFor(() => expect(q(el, shown)!.textContent).toContain("99"));
      after.answer([]);
      await vi.waitFor(() => expect(q(el, shown)).toBeNull());
    },
  );

  it("keeps the page panel's Try again busy for a retry sent from a list's own panel", async () => {
    const read = "listStuckBillRefunds";
    const api = listsApi({ [read]: [OWN] });
    const retry = hold(api, read);
    const live = hold(api, read);
    const el = await mount(api);
    retryIn(ownPanel(el, read)).click();
    await sent(api, read, 2);
    api.liveData.refresh();
    await sent(api, read, 3);
    live.fail(UNREACHABLE);
    await vi.waitFor(() => expect(pagePanel(el)).not.toBeNull());
    expect(ownPanel(el, read)).toBeNull();
    expect(retryIn(pagePanel(el)).loading).toBe(true);
    retryIn(pagePanel(el)).click();
    await flush(el);
    expect(api[read]).toHaveBeenCalledTimes(3);
    retry.fail(UNREACHABLE);
    await vi.waitFor(() => expect(retryIn(pagePanel(el)).loading).toBe(false));
    retryIn(pagePanel(el)).click();
    await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
    expect(api[read]).toHaveBeenCalledTimes(4);
  });

  it("keeps a list's own Try again busy for a retry sent from the page's panel", async () => {
    const read = "listStuckBillRefunds";
    const api = listsApi({ [read]: [UNREACHABLE] });
    const retry = hold(api, read);
    const live = hold(api, read);
    const el = await mount(api);
    retryIn(pagePanel(el)).click();
    await sent(api, read, 2);
    api.liveData.refresh();
    await sent(api, read, 3);
    live.fail(OWN);
    await vi.waitFor(() => expect(ownPanel(el, read)).not.toBeNull());
    expect(pagePanel(el)).toBeNull();
    expect(retryIn(ownPanel(el, read)).loading).toBe(true);
    retryIn(ownPanel(el, read)).click();
    await flush(el);
    expect(api[read]).toHaveBeenCalledTimes(3);
    retry.fail(OWN);
    await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(false));
  });

  it("keeps Try again busy until every read asked for has answered", async () => {
    const read = "listStuckBillRefunds";
    const api = listsApi({ [read]: [OWN] });
    const first = hold(api, read);
    const second = hold(api, read);
    const el = await mount(api);
    q(el, "[data-test=refresh-bill-recovery]")!.click();
    q(el, "[data-test=refresh-bill-recovery]")!.click();
    await sent(api, read, 3);
    await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(true));
    first.fail(OWN);
    await flush(el);
    expect(retryIn(ownPanel(el, read)).loading).toBe(true);
    second.fail(OWN);
    await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(false));
  });

  it("keeps a pressed Try again busy when Refresh is pressed after it and only the first read has failed", async () => {
    const read = "listStuckBillRefunds";
    const api = listsApi({ [read]: [OWN] });
    const retry = hold(api, read);
    const refresh = hold(api, read);
    const el = await mount(api);
    retryIn(ownPanel(el, read)).click();
    q(el, "[data-test=refresh-bill-recovery]")!.click();
    await sent(api, read, 3);
    retry.fail(OWN);
    await flush(el);
    expect(retryIn(ownPanel(el, read)).loading).toBe(true);
    refresh.fail(OWN);
    await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(false));
  });

  it.each(["answers", "fails"] as const)(
    "frees Try again when a read older than the rows shown %s under a newer failure",
    async (outcome) => {
      const read = "listStuckBillRefunds";
      const api = listsApi({ [read]: [OWN] });
      const retry = hold(api, read);
      (api[read] as Mock).mockResolvedValueOnce([REFUND]).mockRejectedValueOnce(OWN);
      const el = await mount(api);
      retryIn(ownPanel(el, read)).click();
      await sent(api, read, 2);
      api.liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
      api.liveData.refresh();
      await vi.waitFor(() => expect(ownPanel(el, read)).not.toBeNull());
      expect(retryIn(ownPanel(el, read)).loading).toBe(true);
      if (outcome === "answers") retry.answer([]);
      else retry.fail(UNREACHABLE);
      await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(false));
      expect(panels(el).map(wordsOf)).toEqual(["Bill refunds could not be loaded."]);
      expect(q(el, "[data-test=bill-refund-br-1]")).not.toBeNull();
    },
  );

  it.each(["answers", "fails"] as const)(
    "changes nothing when a read asked for before leaving the page %s after coming back",
    async (outcome) => {
      const read = "listStuckBillRefunds";
      const shown = "[data-test=bill-refund-br-1]";
      const api = listsApi({ [read]: [OWN] });
      const before = hold(api, read);
      const live = hold(api, read);
      const el = await mount(api);
      retryIn(ownPanel(el, read)).click();
      await sent(api, read, 2);
      const host = el.parentElement!;
      el.remove();
      host.append(el);
      await sent(api, read, 3);
      await vi.waitFor(() => expect(retryIn(ownPanel(el, read)).loading).toBe(false));
      if (outcome === "answers") before.answer([REFUND]);
      else before.fail(UNREACHABLE);
      await flush(el);
      expect(panels(el).map(wordsOf)).toEqual(["Bill refunds could not be loaded."]);
      expect(ownPanel(el, read)).not.toBeNull();
      expect(q(el, shown)).toBeNull();
      live.answer([REFUND]);
      await vi.waitFor(() => expect(q(el, shown)).not.toBeNull());
      expect(panels(el)).toHaveLength(0);
    },
  );

  it("takes another open page's live answer after its own Refresh", async () => {
    const read = "listStuckBillRefunds";
    const api = listsApi({});
    await mount(api);
    const el = await mount(api);
    for (let press = 0; press < 3; press++) q(el, "[data-test=refresh-bill-recovery]")!.click();
    await flush(el);
    (api[read] as Mock).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=bill-refund-br-1]")).toBeNull());
  });

  const RECORDS = [
    {
      ...LISTS[0],
      send: "attestStuckBillPayment",
      path: "bill-payments/bp-1/attest",
      gone: "bill.payment_not_stuck",
    },
    {
      ...LISTS[1],
      send: "attestStuckBillRefund",
      path: "bill-refunds/br-1/attest",
      gone: "bill.refund_not_stuck",
    },
    {
      ...LISTS[2],
      send: "attestStuckTenderRefund",
      path: "tender-refunds/tr-1/attest",
      gone: "tender.refund_not_stuck",
    },
    {
      ...LISTS[3],
      send: "recordHeldOutcome",
      path: "held/h-1/outcome",
      gone: "payment.hold_not_found",
    },
  ] as const;

  /** Opens the row's Record window and returns what the tests read and press in it. */
  async function openRecord(el: PaymentsScreen, read: Read, press: string) {
    const held = read === "listHeldPayments";
    q(el, press.replace("check-", "attest-"))!.click();
    await flush(el);
    const name = held ? "held-outcome" : "bill-attest";
    const field = (part: string) =>
      q(el, `[data-test=${name}-${part}]`) as HTMLElement & { value: string };
    return {
      field,
      dialog: () => q(el, `[data-test=${name}-dialog]`),
      record: () =>
        q(el, `[data-test=confirm-${name}]`) as HTMLElement & {
          disabled: boolean;
          loading: boolean;
        },
      refusal: async () =>
        (
          await formMessageOf(
            q(
              el,
              `[data-test=${name}-dialog] wt-form-actions`,
            ) as HTMLElementTagNameMap["wt-form-actions"],
          )
        )?.textContent?.trim(),
      fill: async () => {
        await chooseOption(field("outcome"), held ? "put_on_bill" : "failed");
        change(el, `[data-test=${name}-note]`, "Seen at the provider");
        change(el, `[data-test=${name}-pin]`, "1234");
        await flush(el);
      },
    };
  }

  describe.each(RECORDS)(
    "after a lost reply to $send",
    ({ read, row, shown, press, send, gone, heading }) => {
      const filled = async (code: string) => {
        const api = listsApi({});
        const record = vi.fn().mockRejectedValue({ code });
        Object.assign(api, { [send]: record });
        const el = await mount(api);
        const window = await openRecord(el, read, press);
        await window.fill();
        return { api, record, el, window };
      };
      const lose = async (after: "listed" | "gone" | "unread") => {
        const { api, record, el, window } = await filled("connection.timed_out");
        const reread = hold(api, read);
        if (after === "gone") (api[read] as Mock).mockResolvedValue([]);
        window.record().click();
        await sent(api, read, 2);
        await flush(el);
        expect(window.dialog()).not.toBeNull();
        expect(window.record().loading).toBe(true);
        if (after === "unread") reread.fail(UNREACHABLE);
        else reread.answer(after === "listed" ? [row] : []);
        await vi.waitFor(() => expect(window.record()?.loading ?? false).toBe(false));
        await flush(el);
        expect(record).toHaveBeenCalledTimes(1);
        return { el, window };
      };

      it.each(["listed", "unread"] as const)(
        "keeps the window and what was typed when the row is still %s",
        async (after) => {
          const { el, window } = await lose(after);
          expect(window.dialog()).not.toBeNull();
          expect(window.field("note").value).toBe("Seen at the provider");
          expect(window.field("pin").value).toBe("1234");
          expect(await window.refusal()).toBe(codeMessage("connection.timed_out"));
          expect(window.record().disabled).toBe(false);
          expect(pagePanel(el) !== null).toBe(after === "unread");
        },
      );

      it.each(["outcome", "note", "pin"])(
        "clears the refusal when the %s changes",
        async (part) => {
          const { el, window } = await lose("listed");
          expect(await window.refusal()).toBe(codeMessage("connection.timed_out"));
          window
            .field(part)
            .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "4321" } }));
          await flush(el);
          expect((await window.refusal()) ?? "").toBe("");
        },
      );

      it("closes the window and claims no outcome when the row has gone", async () => {
        const { el, window } = await lose("gone");
        expect(window.dialog()).toBeNull();
        expect(q(el, shown)).toBeNull();
        expect(refusalBox(el)!.message).toContain(codeMessage(gone));
        const drawn = read === "listStuckBillPayments" || read === "listStuckBillRefunds";
        expect(aboveBox(el)).toBe(drawn ? heading : "Refresh list");
      });

      it("floats the refusal under its list's heading while the list is drawn", async () => {
        const { el, window } = await filled(gone);
        window.record().click();
        await vi.waitFor(() => expect(refusalBox(el)).not.toBeNull());
        expect(aboveBox(el)).toBe(heading);
      });
    },
  );

  it.each(RECORDS)("sends $send once on Enter, and never unchanged", async (record) => {
    const api = listsApi({});
    const send = vi.fn().mockReturnValue(never());
    Object.assign(api, { [record.send]: send });
    const el = await mount(api);
    const window = await openRecord(el, record.read, record.press);
    window.field("note").focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(send).not.toHaveBeenCalled();
    expect(window.field("pin").getAttribute("error") ?? "").toBe("");

    await window.fill();
    window.field("pin").focus();
    await userEvent.keyboard("{Enter}{Enter}");
    await flush(el);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(
    RECORDS.flatMap((record) =>
      (["no answer", "a gateway's failure"] as const).map((reply) => ({ ...record, reply })),
    ),
  )("sends $path once and reads the list again after $reply", async (record) => {
    let outcomes = 0;
    let reads = 0;
    const api = new DashboardApi("", async (path) => {
      if (path.endsWith(record.path)) {
        outcomes++;
        return record.reply === "no answer"
          ? never()
          : new Response("Bad gateway", { status: 502 });
      }
      if (!path.endsWith(`/${record.path.split("/")[0]}`)) return Response.json([]);
      reads++;
      return Response.json([record.row]);
    });
    const el = await mount(api);
    const window = await openRecord(el, record.read, record.press);
    await window.fill();
    expect(reads).toBe(1);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      window.record().click();
      if (record.reply === "no answer") {
        await vi.advanceTimersByTimeAsync(29_000);
        expect(reads).toBe(1);
        await vi.advanceTimersByTimeAsync(1_000);
      }
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(reads).toBe(2));
    await vi.waitFor(() => expect(window.record().loading).toBe(false));
    expect(outcomes).toBe(1);
    expect(window.dialog()).not.toBeNull();
    expect(await window.refusal()).toBe(
      codeMessage(record.reply === "no answer" ? "connection.timed_out" : "server.internal"),
    );
  });

  type Button = HTMLElementTagNameMap["wt-button"];
  const refresh = (el: PaymentsScreen) => q(el, "[data-test=refresh-bill-recovery]") as Button;

  it("spins Refresh from its press until every list answers, and not for a list's own Try again", async () => {
    const api = listsApi({ listStuckBillRefunds: [OWN] });
    const el = await mount(api);
    const retried = hold(api, "listStuckBillRefunds");
    retryIn(ownPanel(el, "listStuckBillRefunds")).click();
    await flush(el);
    expect(refresh(el).loading).toBe(false);
    retried.answer([REFUND]);
    await flush(el);

    const first = hold(api, "listStuckBillPayments");
    const last = hold(api, "listHeldPayments");
    await userEvent.click(refresh(el));
    await flush(el);
    expect(refresh(el).loading).toBe(true);
    first.answer([PAYMENT]);
    await flush(el);
    expect(refresh(el).loading).toBe(true);
    last.fail(UNREACHABLE);
    await vi.waitFor(() => expect(refresh(el).loading).toBe(false));
    expect(el.shadowRoot!.activeElement).toBe(refresh(el));
  });

  it.each([
    { ...LISTS[0], check: "resolveStuckBillPayment" },
    { ...LISTS[1], check: "resolveStuckBillRefund" },
    { ...LISTS[2], check: "resolveStuckTenderRefund" },
  ] as const)(
    "spins the pressed row's own Check and keeps the row until $check answers",
    async ({ read, row, shown, press, check }) => {
      const api = listsApi({});
      (api[read] as Mock).mockResolvedValue([
        { ...row, id: "first", refundId: "first", billPaymentId: "first" },
        row,
      ]);
      let answer!: (value: { outcome: string }) => void;
      Object.assign(api, {
        [check]: vi.fn(() => new Promise((resolve) => (answer = resolve))),
      });
      const el = await mount(api);
      const button = q(el, press) as Button;
      const others = () =>
        [...el.shadowRoot!.querySelectorAll<Button>(".stuck wt-button")].filter(
          (other) => other !== button,
        );
      await userEvent.click(button);
      await flush(el);
      await userEvent.click(q(el, "[data-test=confirm-bill-check]")!);
      await flush(el);
      const spinning = () => {
        expect(q(el, press)).toBe(button);
        expect(button.loading).toBe(true);
        expect(button.disabled).toBe(false);
        expect(el.shadowRoot!.activeElement).toBe(button);
        expect(others().every(({ disabled, loading }) => disabled && !loading)).toBe(true);
      };
      expect(others().length).toBeGreaterThan(4);
      spinning();

      for (const { read: list } of ACTIONABLE) (api[list] as Mock).mockResolvedValue([]);
      api.liveData.refresh();
      await sent(api, read, 2);
      await vi.waitFor(() => expect(others()).toHaveLength(1));
      spinning();

      answer({ outcome: "completed" });
      await vi.waitFor(() => expect(q(el, shown)).toBeNull());
      expect(q(el, "p[data-test=bill-action-result][role=status]")).not.toBeNull();
      expect(refusalBox(el)).toBeNull();
    },
  );

  it("says Waitron is taking too long, not that the check failed, after 50 seconds, and reads the lists again", async () => {
    let checks = 0;
    let reads = 0;
    const el = await mount(
      new DashboardApi("", async (path) => {
        if (path.endsWith("/bill-payments/bp-1/resolve")) {
          checks++;
          return never();
        }
        if (!path.endsWith("/bill-payments")) return Response.json([]);
        reads++;
        return Response.json([PAYMENT]);
      }),
    );
    q(el, LISTS[0].press)!.click();
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      q(el, "[data-test=confirm-bill-check]")!.click();
      await vi.advanceTimersByTimeAsync(49_000);
      expect((q(el, LISTS[0].press) as Button).loading).toBe(true);
      expect(refusalBox(el)).toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() =>
      expect(refusalBox(el)?.message).toBe(
        "Order 12 · Terrace 3: Waitron is taking too long to answer.",
      ),
    );
    await vi.waitFor(() => expect((q(el, LISTS[0].press) as Button).loading).toBe(false));
    expect([checks, reads]).toEqual([1, 2]);
    expect(q(el, LISTS[0].shown)).not.toBeNull();
  });

  it("stops Check at its answer and spins Refresh until the newest read ends", async () => {
    const api = listsApi({});
    vi.mocked(api.resolveStuckBillPayment).mockRejectedValue({ code: "connection.failed" });
    const el = await mount(api);
    const button = q(el, LISTS[0].press) as Button;
    const check = async () => {
      const read = hold(api, "listStuckBillPayments");
      await userEvent.click(button);
      await flush(el);
      await userEvent.click(q(el, "[data-test=confirm-bill-check]")!);
      await flush(el);
      expect([button.loading, button.disabled, refresh(el).loading]).toEqual([false, false, true]);
      expect(el.shadowRoot!.activeElement).toBe(button);
      return read;
    };
    const older = await check();
    const newer = await check();
    older.answer([PAYMENT]);
    await flush(el);
    expect(refresh(el).loading).toBe(true);
    newer.answer([PAYMENT]);
    await vi.waitFor(() => expect(refresh(el).loading).toBe(false));
  });

  const PARTIAL = {
    ...PAYMENT,
    billPaymentId: "bp-part",
    retention: { remaining: "8.50", applied: "8.00", tip: "0.50", outstanding: "2.00" },
    partialRefund: { paymentId: "part", captured: "12.50", refunded: "4.00", remaining: "8.50" },
  };

  it("puts Retain before Confirm full refund and stacks long checks at phone width", async () => {
    const api = listsApi({});
    (api.listStuckBillPayments as Mock).mockResolvedValue([PAYMENT, PARTIAL]);
    const el = await mount(api);
    el.style.width = "356px";
    const retain = q(el, "[data-test=retain-partial-part]")!;
    expect.soft(retain.nextElementSibling).toBe(q(el, "[data-test=release-partial-part]"));
    const check = q(el, "[data-test=check-bill-payment-bp-1]")!;
    await expect.poll(() => check.offsetWidth).toBe(check.parentElement!.offsetWidth);
  });

  /** The page with a refused check's floating box on it; the list then answers with `rows`. */
  async function refused(
    rows: readonly object[] = [PAYMENT, PARTIAL],
    { read, row, press }: (typeof LISTS)[0 | 1 | 2] = LISTS[0],
    check:
      | "resolveStuckBillPayment"
      | "resolveStuckBillRefund"
      | "resolveStuckTenderRefund" = "resolveStuckBillPayment",
    code = "bill.payment_not_stuck",
  ): Promise<PaymentsScreen> {
    const api = listsApi({});
    vi.mocked(api[check]).mockRejectedValue({ code });
    (api.listStuckBillPayments as Mock).mockResolvedValue([PAYMENT, PARTIAL]);
    (api[read] as Mock).mockResolvedValue(rows).mockResolvedValueOnce([row]);
    if (rows.length === 0 && read === LISTS[0].read)
      for (const other of ACTIONABLE.slice(1)) (api[other.read] as Mock).mockResolvedValue([]);
    const el = await mount(api);
    q(el, press)!.click();
    await flush(el);
    q(el, "[data-test=confirm-bill-check]")!.click();
    await vi.waitFor(() => expect(refusalBox(el)).not.toBeNull());
    await flush(el);
    return el;
  }

  it.each([
    [LISTS[1], "resolveStuckBillRefund", "connection.timed_out", "close"],
    [LISTS[1], "resolveStuckBillRefund", "bill.refund_outcome_unconfirmed", LISTS[0].press],
    [LISTS[1], "resolveStuckBillRefund", "bill.refund_not_stuck", LISTS[3].press],
    [LISTS[2], "resolveStuckTenderRefund", "server.internal", "[data-test=release-partial-part]"],
    [
      LISTS[2],
      "resolveStuckTenderRefund",
      "tender.refund_outcome_unconfirmed",
      "[data-test=refresh-bill-recovery]",
    ],
  ] as const)(
    "keeps a refund's row (%o, %s) after %s until %s clears the refusal",
    async (list, check, code, clear) => {
      const el = await refused([], list, check, code);
      expect(q(el, list.shown)).not.toBeNull();
      expect(aboveBox(el)).toBe(list.heading);
      expect(q(el, "[data-test=no-bill-refunds]")).toBeNull();

      if (clear === "close")
        await userEvent.click(refusalBox(el)!.shadowRoot!.querySelector("wt-icon-button")!);
      else q(el, clear)!.click();
      await flush(el);
      expect(el.api[list.read]).toHaveBeenCalledTimes(3);
      expect(refusalBox(el)).toBeNull();
      expect(q(el, list.shown)).toBeNull();
    },
  );

  it("lets a refund's row go when its check is refused for good", async () => {
    const el = await refused([], LISTS[1], "resolveStuckBillRefund", "bill.refund_not_found");
    expect(q(el, "[data-test=no-bill-refunds]")).not.toBeNull();
    expect(q(el, LISTS[1].shown)).toBeNull();
    expect(aboveBox(el)).toBe("Refunds");
  });

  it.each([
    ["the section's heading", [PAYMENT], "#bill-recovery-heading"],
    ["the page's heading when nothing is left to check", [], "h1"],
  ] as const)("closes a refusal's box and moves focus to %s", async (_name, rows, heading) => {
    const el = await refused([...rows]);
    await userEvent.click(refusalBox(el)!.shadowRoot!.querySelector("wt-icon-button")!);
    await flush(el);
    expect(refusalBox(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(q(el, heading));
  });

  it.each([
    "check-bill-payment-bp-1",
    "attest-bill-refund-br-1",
    "record-held-h-1",
    "release-partial-part",
    "retain-partial-part",
  ])("clears a refusal's box when %s is pressed", async (press) => {
    const el = await refused();
    q(el, `[data-test=${press}]`)!.click();
    await flush(el);
    expect(refusalBox(el)).toBeNull();
    expect(q(el, "wt-dialog")).not.toBeNull();
  });

  it.each([
    [
      "keeps it away, with Refresh focused, once the lists answer",
      [PAYMENT],
      "[data-test=refresh-bill-recovery]",
    ],
    ["moves focus to the page's heading once nothing is left to check", [], "h1"],
  ] as const)("clears a refusal's box at once on Refresh, and %s", async (_name, rows, focused) => {
    const el = await refused([...rows]);
    const read = hold(el.api, "listStuckBillPayments");
    refresh(el).focus();
    refresh(el).click();
    await flush(el);
    expect(refusalBox(el)).toBeNull();
    expect(refresh(el)?.loading).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(refresh(el));
    read.answer(rows);
    await vi.waitFor(() => expect(refresh(el)?.loading ?? false).toBe(false));
    await flush(el);
    expect(refusalBox(el)).toBeNull();
    expect(q(el, "[data-test=bill-recovery]") === null).toBe(rows.length === 0);
    expect(el.shadowRoot!.activeElement).toBe(q(el, focused));
  });
});
