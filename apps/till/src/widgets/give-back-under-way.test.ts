import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "lit";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { deferred } from "../../test/clock-app.js";
import { cleanupWidgets, expectSlidesAway, mountWidget } from "./test-helpers.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { codeMessage, giveBackFilingMessage } from "../i18n/codes.js";
import type { TillApi } from "../api/client.js";
import type {
  RefundableTender,
  TenderRefundRequest,
  TenderRefundView,
} from "../api/tender-refund-types.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import type { CorrectionReceiptPrint, SentCorrective } from "../api/give-back-types.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { TenderRefundSession } from "../state/tender-refund.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { sentCorrective } from "./give-back-dialog.test-helpers.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { NO_RECEIPT_PRINTER } from "./give-back-steps.js";
import "./give-back-under-way.js";
import type { TillGiveBackUnderWay, UnderWayNow } from "./give-back-under-way.js";
import { refundFoot, type EarlierPress } from "./give-back-result.js";

const OPEN: InvoiceCorrectionView = {
  id: "correction-1",
  saleId: "sale-1",
  state: "open",
  gross: "6.05",
  moneyBack: "0.00",
  pending: "0.00",
  left: "6.05",
  reason: "Overcharged",
  openedAt: "2026-11-13T10:00:00.000Z",
  correctiveSaleId: null,
  legs: [],
  fileNow: null,
};
const SPLIT = [{ rate: "21.00", base: "1.65", tax: "0.35" }];
const CASH_ROW: RefundableTender = {
  tenderId: "cash-1",
  method: "cash",
  last4: null,
  appliedRemaining: "13.10",
  tipRemaining: "0.00",
  pendingRefundId: null,
  manual: false,
};
const CARD_ROW: RefundableTender = {
  tenderId: "card-1",
  method: "card",
  last4: "0042",
  appliedRemaining: "10.00",
  tipRemaining: "0.00",
  pendingRefundId: null,
  manual: false,
};
const TENDERS = [CASH_ROW, CARD_ROW];
const SCOPE = { deviceId: "device-1", personId: "staff-1" };
const EVERY_METHOD = ["take-cash", "integrated-card-payment", "hand-keyed-card-payment"];
const MANAGER = { personId: "manager", pin: "0123" };
const refused = (code: string, params: Record<string, unknown> = {}) => ({
  ...params,
  code,
  status: 409,
});
const lost = () => new TypeError("Failed to fetch");
const refundOf = (
  saleId: string,
  request: TenderRefundRequest,
  state: TenderRefundView["state"] = "completed",
): TenderRefundView => ({
  id: "refund-1",
  saleId,
  tenderId: request.tenderId,
  state,
  appliedAmount: request.appliedAmount,
  tipAmount: request.tipAmount,
  createdAt: "2026-11-13T10:00:00.000Z",
  completedAt: null,
});
const CARD_ASK: TenderRefundRequest = {
  submissionId: "s",
  tenderId: "card-1",
  appliedAmount: "6.05",
  tipAmount: "0.00",
  reason: "Overcharged",
};
/** `OPEN` as the box reads it once it has the card's part `fakeApi` answers: back, and waiting. */
const CARD_BACK: InvoiceCorrectionView = {
  ...OPEN,
  moneyBack: "6.05",
  left: "0.00",
  legs: [refundOf("sale-1", CARD_ASK)],
};
const CARD_WAITING: InvoiceCorrectionView = {
  ...OPEN,
  pending: "6.05",
  left: "0.00",
  legs: [refundOf("sale-1", CARD_ASK, "pending")],
};

function fakeApi() {
  return {
    refundDrawers: vi.fn<TillApi["refundDrawers"]>(async () => null),
    getInvoiceCorrection: vi.fn(async (): Promise<InvoiceCorrectionView> => OPEN),
    terminalRefund: vi.fn(async () => ({ notice: null })),
    getRefundableTenders: vi.fn(async (): Promise<RefundableTender[]> => TENDERS),
    fileInvoiceCorrection: vi.fn<TillApi["fileInvoiceCorrection"]>(async () => ({
      ...OPEN,
      state: "filed",
    })),
    closeInvoiceCorrection: vi.fn(async (): Promise<InvoiceCorrectionView> => ({
      ...OPEN,
      state: "discarded",
    })),
    listApprovers: vi.fn<TillApi["listApprovers"]>(async () => [
      { personId: "manager", displayName: "Marta" },
    ]),
    giveInvoiceCorrectionCash: vi.fn(async (_id: string, request: { amount: string }) => ({
      correction: { ...OPEN, state: "filed" as const, moneyBack: request.amount, left: "0.00" },
      refunds: [],
      replayed: false,
    })),
    refundTransaction: vi.fn(async (saleId: string, request: TenderRefundRequest) =>
      refundOf(saleId, request),
    ),
    getTenderRefund: vi.fn(),
    retryTenderRefund: vi.fn<TillApi["retryTenderRefund"]>(),
  };
}
type Api = ReturnType<typeof fakeApi>;

/** The foot of the window each view sits in, drawn from what the view last told that window. */
const feet = new WeakMap<EventTarget, HTMLElement>();
const drawFoot = (event: Event) => {
  const view = event.target!;
  const foot = feet.get(view) ?? document.createElement("div");
  feet.set(view, foot);
  document.body.append(foot);
  render(refundFoot((event as CustomEvent<UnderWayNow>).detail.foot!, false), foot);
};
const foot = (el: TillGiveBackUnderWay) => feet.get(el)!;
const refundLabel = (el: TillGiveBackUnderWay) =>
  text(foot(el).querySelector("[data-choice=refund]"));

beforeEach(() => {
  setLocale("en");
  document.addEventListener("give-back-busy", drawFoot);
});
afterEach(() => {
  document.removeEventListener("give-back-busy", drawFoot);
  for (const button of document.querySelectorAll("body > div:has([data-close])")) button.remove();
  cleanupWidgets();
  setLocale("en");
  localStorage.clear();
});

async function mount(
  correction: InvoiceCorrectionView = OPEN,
  api: Api = fakeApi(),
  capabilities = EVERY_METHOD,
  refunds = new TenderRefundSession(SCOPE, api),
  {
    saleId = "sale-1",
    fullInvoice = false,
    permissions = [] as string[],
    receiptPrinter,
  }: {
    saleId?: string;
    fullInvoice?: boolean;
    permissions?: string[];
    receiptPrinter?: RoleEquipment;
  } = {},
) {
  const close = vi.fn();
  const { el } = await mountWidget<TillGiveBackUnderWay>("till-give-back-under-way", {
    api,
    saleId,
    fullInvoice,
    correction,
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds,
    capabilities,
    permissions,
    receiptPrinter,
    close,
  });
  await vi.waitFor(() => expect(api.getRefundableTenders).toHaveBeenCalled());
  await vi.waitFor(() => expect(root(el).querySelector("[data-choice=check]")).not.toBeNull());
  await el.updateComplete;
  return { el, api, close };
}
/** What a `give-back-busy` says of the step, without the title and foot it carries. */
const busyAndHeld = (event: Event) => {
  const { busy, held } = (event as CustomEvent<{ busy: boolean; held: boolean }>).detail;
  return { busy, held };
};
const root = (el: TillGiveBackUnderWay) => el.shadowRoot!;
const text = (node: Node | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const selector = (name: string) =>
  name === "cash"
    ? "[data-way=cash]"
    : name === "card"
      ? "[data-way]:not([data-way=cash])"
      : `[data-choice=${name}]`;
const press = (el: TillGiveBackUnderWay, name: string) => {
  const button = (name === "refund" ? foot(el) : root(el)).querySelector<HTMLElement>(
    selector(name),
  )!;
  button.click();
  if ((name === "cash" || name === "card") && !button.hasAttribute("disabled"))
    void el.updateComplete.then(() =>
      foot(el).querySelector<HTMLElement>("[data-choice=refund]")?.click(),
    );
};
const offered = (el: TillGiveBackUnderWay, name: string) => {
  const tile = root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(selector(name))!;
  return tile.label ? tile.label + " " + tile.hint : refundLabel(el);
};
const shown = (el: TillGiveBackUnderWay, name: string) =>
  root(el).querySelector(selector(name)) !== null;
const hint = (el: TillGiveBackUnderWay, name: string) => {
  const way = root(el).querySelector<HTMLElement>(selector(name))?.dataset.way;
  return way
    ? text(
        root(el).querySelector(`[data-way-reason="${way}"]`) ??
          root(el).querySelector(selector(name)),
      )
    : text(root(el).querySelector(`[data-hint=${name}]`));
};
/** No step is being sent: the view's buttons are enabled again. */
const idle = (el: TillGiveBackUnderWay) =>
  !root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-choice=check]")!.disabled;
const bottom = (el: TillGiveBackUnderWay) => foot(el).querySelector("wt-form-actions")?.error ?? "";
const outcome = (el: TillGiveBackUnderWay) => text(root(el).querySelector("[data-outcome]"));
const pinDialog = async (el: TillGiveBackUnderWay) => {
  await vi.waitFor(() =>
    expect(root(el).querySelector("till-supervisor-override-dialog")).not.toBeNull(),
  );
  return root(el).querySelector("till-supervisor-override-dialog")!;
};
const signIn = (pin: Element) =>
  pin.dispatchEvent(new CustomEvent("override-confirm", { detail: MANAGER }));
const marked = (el: TillGiveBackUnderWay) =>
  [...root(el).querySelectorAll<HTMLElement>("[data-back], [data-left], [data-way]")].map((node) =>
    node.dataset.way
      ? node.dataset.way === "cash"
        ? "cash"
        : "card"
      : Object.keys(node.dataset)[0],
  );
/** The focused element, looked for through every shadow root on the way down. */
function focused(): Element | null {
  let found = document.activeElement;
  while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
  return found;
}
const FILING = {
  ...OPEN,
  moneyBack: "2.00",
  left: "4.05",
  fileNow: { gross: "2.00", vatBreakdown: SPLIT },
};

describe("what is back and what is left", () => {
  it("shows the money back so far, what is left, then cash, then each card", async () => {
    const { el, api } = await mount();

    expect(marked(el)).toEqual(["back", "cash", "card"]);
    expect(text(root(el).querySelector("[data-back]"))).toBe(
      t("give_back.uw_back").replace("{back}", "€0.00").replace("{gross}", "€6.05"),
    );
    expect(root(el).querySelector("[data-left]")).toBeNull();
    expect(refundLabel(el)).toBe("Refund €6.05");
    expect(offered(el, "card")).toBe("Card ending 0042 up to €6.05");
    expect(hint(el, "card")).toBe("");
    expect(api.giveInvoiceCorrectionCash).not.toHaveBeenCalled();
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("opens with focus on its first choice", async () => {
    const { el } = await mount();
    const check = root(el).querySelector<HTMLElement>("[data-choice=check]")!;
    await vi.waitFor(() => expect(check.shadowRoot!.contains(focused())).toBe(true));
  });

  it("says what waits for the card company", async () => {
    const { el } = await mount({ ...OPEN, pending: "2.00", left: "4.05" });
    expect(text(root(el).querySelector("[data-pending]"))).toBe(
      t("give_back.pending").replace("{amount}", "€2.00"),
    );
  });

  it("shows a different correction the window hands it after it opened", async () => {
    const { el } = await mount();
    el.correction = { ...OPEN, moneyBack: "5.05", left: "1.00" };
    await el.updateComplete;
    expect(refundLabel(el)).toBe("Refund €1.00");
  });

  it("tells the window how each correction it shows ended, once, though the window sets it again", async () => {
    const { el } = await mount(FILING);
    const named = vi.fn();
    el.addEventListener("give-back-busy", (event) =>
      named((event as CustomEvent<UnderWayNow>).detail.title),
    );
    const filed: InvoiceCorrectionView = { ...FILING, state: "filed" };
    const cancelled: InvoiceCorrectionView = { ...FILING, state: "discarded" };
    for (const shown of [filed, cancelled, cancelled]) {
      el.correction = shown;
      el.requestUpdate();
      await el.updateComplete;
    }
    expect(named.mock.calls).toEqual([
      ["give_back.result_partial"],
      ["give_back.result_cancelled"],
    ]);
  });

  it("reads the correction and payments again on Check again, showing what is back now", async () => {
    const { el, api } = await mount();
    const reads = api.getRefundableTenders.mock.calls.length;
    api.getInvoiceCorrection.mockResolvedValue({ ...OPEN, moneyBack: "2.00", left: "4.05" });

    press(el, "check");
    await vi.waitFor(() => expect(refundLabel(el)).toBe("Refund €4.05"));
    expect(api.getInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});
    expect(api.getRefundableTenders).toHaveBeenCalledTimes(reads + 1);
  });

  it("offers only the payments this device may give back to", async () => {
    const { el } = await mount(OPEN, fakeApi(), ["take-cash"]);
    expect(shown(el, "cash")).toBe(true);
    expect.soft(text(root(el).querySelector("p[data-way=cash]"))).toBe("Cash");
    expect(shown(el, "card")).toBe(false);

    el.capabilities = ["integrated-card-payment"];
    await el.updateComplete;
    expect(shown(el, "cash")).toBe(false);
    expect(text(root(el).querySelector("[data-no-cash]"))).toBe(t("give_back.uw_no_cash"));
    expect(text(root(el).querySelector("p[data-way=card-1]"))).toBe("Card ending 0042");
    expect(shown(el, "card")).toBe(true);
  });
});

describe("ending it", () => {
  const variant = (el: TillGiveBackUnderWay, name: string) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector(name))!.variant;
  const ALL_BACK = {
    ...OPEN,
    moneyBack: "6.05",
    left: "0.00",
    fileNow: { gross: "6.05", vatBreakdown: SPLIT },
  };
  /** Opens on `correction` with a card refund of the receipt's whose answer was lost. */
  async function withLostCard(correction: InvoiceCorrectionView) {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const first = await mount(FILING, api);
    press(first.el, "card");
    await vi.waitFor(() =>
      expect(foot(first.el).querySelector("[data-send-again]")).not.toBeNull(),
    );
    return (await mount(correction, api)).el;
  }
  const again = (el: TillGiveBackUnderWay) =>
    foot(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-send-again]");

  it.each(["en", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "explains the reopened bill after all the money is back in %s",
    async (locale) => {
      setLocale(locale);
      const { el, close } = await mount({ ...ALL_BACK, fileNow: null, reopenedBill: true });
      const line = text(root(el).querySelector("[data-file-refusal]"));
      expect(line).not.toBe("");
      expect(line).toBe(t("give_back.reopened_bill"));
      if (locale === "en")
        expect(line).toBe("The bill is still open. The refund document has not been issued.");
      for (const name of ["finish", "stop"]) expect(shown(el, name)).toBe(false);
      expect(
        root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector("check"))!.disabled,
      ).toBe(false);
      foot(el).querySelector<HTMLElement>("[data-close]")!.click();
      expect(close).toHaveBeenCalledOnce();
    },
  );

  it("does not offer to cancel a tip awaiting the reopened bill's close", async () => {
    const { el } = await mount({
      ...ALL_BACK,
      moneyBack: "0.00",
      fileNow: null,
      reopenedBill: true,
    });
    expect(shown(el, "cancel")).toBe(false);
    expect(shown(el, "check")).toBe(true);
  });

  it("names a tip while waiting and after Check again finds the bill closed", async () => {
    const { el, api } = await mount();
    const named = vi.fn();
    el.addEventListener("give-back-busy", (event) =>
      named((event as CustomEvent<UnderWayNow>).detail.title),
    );
    el.correction = { ...OPEN, left: "0.00", reopenedBill: true };
    await el.updateComplete;
    expect(named).toHaveBeenLastCalledWith("bill_pay.tip");
    expect(text(root(el))).toContain("€6.05 kept as tip");
    expect(text(root(el))).toContain("The bill is still open. The correction has not been issued.");
    expect(text(root(el))).not.toMatch(/refund/i);

    api.getInvoiceCorrection.mockResolvedValue({
      ...OPEN,
      state: "filed",
      left: "0.00",
      correctiveSaleId: "corrective-1",
    });
    press(el, "check");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(root(el).querySelector("[data-completed]")).toBeNull();
    expect(named).toHaveBeenLastCalledWith("bill_pay.tip");
    expect(text(root(el))).toContain("€6.05 kept as tip");
    expect(text(root(el))).not.toMatch(/refund/i);
  });

  it("separates the kept tip from the total refunded on a reopened bill", async () => {
    const { el } = await mount({ ...OPEN, moneyBack: "2.00", left: "0.00", reopenedBill: true });
    expect(text(root(el))).toContain("€2.00 refunded so far, of €2.00.");
    expect(text(root(el))).toContain("€4.05 kept as tip");
  });

  it("draws Stop here as an outlined button, and Finish as the main one once all is back", async () => {
    expect(variant((await mount(FILING)).el, "stop")).toBe("secondary");
    expect(variant((await mount(ALL_BACK)).el, "finish")).toBe("primary");
  });

  it("draws a Finish that leaves money unrefunded as an outlined button", async () => {
    const fileNow = { refusal: "sale.correction_not_admitted", reason: "voided", closable: true };
    expect(variant((await mount({ ...FILING, fileNow })).el, "finish")).toBe("secondary");
    expect(variant((await mount({ ...ALL_BACK, fileNow })).el, "finish")).toBe("primary");
  });

  it.each([
    ["stop", FILING],
    ["finish", ALL_BACK],
  ] as const)("leaves Send again the one main button beside %s", async (name, correction) => {
    const el = await withLostCard(correction);
    expect(again(el)!.variant).toBe("primary");
    expect(variant(el, name)).toBe("secondary");
  });

  it("Stop here files what is back while money is left", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockResolvedValue({ ...OPEN, state: "filed", moneyBack: "2.00" });
    const { el } = await mount(FILING, api);

    expect(shown(el, "finish")).toBe(false);
    expect(shown(el, "cancel")).toBe(false);
    expect(text(root(el).querySelector("[data-choice=stop]"))).toBe(t("give_back.uw_stop"));
    expect(hint(el, "stop")).toBe(t("give_back.uw_stop_hint").replace("{amount}", "€2.00"));

    press(el, "stop");
    await vi.waitFor(() =>
      expect(outcome(el)).toBe(t("give_back.refunded_any").replace("{amount}", "€2.00")),
    );
    expect(api.fileInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {
      expectedSplit: SPLIT,
    });
    expect(api.closeInvoiceCorrection).not.toHaveBeenCalled();
  });

  it("Finish files a correction whose money is all back, offering no more cash or card", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockResolvedValue({ ...OPEN, state: "filed", moneyBack: "6.05" });
    const { el, close } = await mount(
      { ...OPEN, moneyBack: "6.05", left: "0.00", fileNow: { gross: "6.05", vatBreakdown: SPLIT } },
      api,
    );

    expect(text(root(el).querySelector("[data-choice=finish]"))).toBe(t("give_back.uw_finish"));
    expect(root(el).querySelector("[data-hint=finish]")).toBeNull();
    expect(shown(el, "stop")).toBe(false);
    expect(shown(el, "cash")).toBe(false);
    expect(shown(el, "card")).toBe(false);

    press(el, "finish");
    await vi.waitFor(() => expect(api.fileInvoiceCorrection).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(foot(el).querySelector("[data-find-bill]")).not.toBeNull());
    foot(el).querySelector<HTMLElement>("[data-close]")!.click();
    expect(close).toHaveBeenCalledOnce();
  });

  it("Finish closes keeping what is back only when filing can never happen", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue({
      ...OPEN,
      moneyBack: "2.00",
      fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
    });
    api.closeInvoiceCorrection.mockResolvedValue({ ...OPEN, state: "closed", moneyBack: "2.00" });
    const { el } = await mount(
      {
        ...OPEN,
        moneyBack: "2.00",
        fileNow: { refusal: "sale.correction_not_admitted", reason: "missing", closable: false },
      },
      api,
    );

    expect(text(root(el).querySelector("[data-file-refusal]"))).toBe(
      "The refund cannot be recorded on this receipt now, so Finish is not offered.",
    );
    expect(shown(el, "finish")).toBe(false);
    expect(shown(el, "stop")).toBe(false);

    press(el, "check");
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(true));
    const said = text(root(el).querySelector("[data-file-refusal]"));
    expect(said).toBe(
      "This receipt was cancelled, so the refund cannot be recorded on it. The money already refunded stays refunded.",
    );
    expect(said).not.toContain("Refund a payment");
    expect(said).not.toMatch(/correct/i);
    expect(hint(el, "finish")).toBe(t("give_back.uw_stop_hint").replace("{amount}", "€2.00"));
    press(el, "finish");
    await vi.waitFor(() =>
      expect(outcome(el)).toBe(
        `${t("give_back.refunded_any").replace("{amount}", "€2.00")} ${t("give_back.not_recorded")}`,
      ),
    );
    expect(api.closeInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});
    expect(api.fileInvoiceCorrection).not.toHaveBeenCalled();
  });

  it("a fiscal conflict refusing the cash says new invoices are stopped and links to recovery", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("sif.allocation_invalid", {
        reason: "conflict_requires_administrator",
        recoveryUrl: "/recovery/fiscal-conflict",
      }),
    );
    const { el } = await mount(OPEN, api);
    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("recovery.issuance_stopped")));
    const link = foot(el).querySelector("wt-form-actions [data-recovery]")!;
    expect(link.getAttribute("href")).toBe("/recovery/fiscal-conflict");

    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(""));
    expect(foot(el).querySelector("[data-recovery]")).toBeNull();
  });

  it("says why a receipt can never take the money back, in its own words and never as a correction", async () => {
    const reasons = ["voided", "not_simplified"];
    const english = [];
    for (const reason of reasons) {
      const fileNow = { refusal: "sale.correction_not_admitted", reason, closable: true };
      const { el } = await mount({ ...OPEN, moneyBack: "2.00", fileNow });
      const said = text(root(el).querySelector("[data-file-refusal]"));
      expect(said).toBe(
        `${giveBackFilingMessage("sale.correction_not_admitted", "en", { reason })} ${t("give_back.uw_finish_unrecorded")}`,
      );
      expect(said).not.toMatch(/correct/i);
      english.push(said);
      const none = await mount({ ...OPEN, fileNow });
      expect(text(root(none.el).querySelector("[data-file-refusal]"))).toBe(
        giveBackFilingMessage("sale.correction_not_admitted", "en", { reason }),
      );
      expect(shown(none.el, "finish")).toBe(false);
    }
    expect(new Set(english).size).toBe(reasons.length);

    setLocale("es");
    const fileNow = {
      refusal: "sale.correction_not_admitted",
      reason: "voided",
      closable: true,
    };
    const { el } = await mount({ ...OPEN, moneyBack: "2.00", fileNow });
    const said = text(root(el).querySelector("[data-file-refusal]"));
    expect(said).toBe(
      `${giveBackFilingMessage("sale.correction_not_admitted", "es", { reason: "voided" })} ${es["give_back.uw_finish_unrecorded"]}`,
    );
    for (const code of ["sale.correction_not_admitted", "invoice_correction.chain_unsound"])
      for (const reason of [...reasons, "missing"]) {
        const words = giveBackFilingMessage(code, "es", { reason });
        expect(words).not.toMatch(/rectific/i);
        expect(words).not.toContain("equipo");
        expect(words).not.toBe(giveBackFilingMessage(code, "en", { reason }));
      }
  });

  it("says once why the cash was refused on a receipt that can never take it, keeping what Finish does", async () => {
    const api = fakeApi();
    const reason = "voided";
    const fileNow = { refusal: "sale.correction_not_admitted", reason, closable: true };
    api.getInvoiceCorrection.mockResolvedValue({ ...OPEN, moneyBack: "2.00", fileNow });
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("sale.correction_not_admitted", { reason }),
    );
    const { el } = await mount({ ...OPEN, moneyBack: "2.00" }, api);

    press(el, "cash");
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(true));
    expect(bottom(el)).toBe(
      giveBackFilingMessage("sale.correction_not_admitted", "en", { reason }),
    );
    expect(text(root(el).querySelector("[data-file-refusal]"))).toBe(
      t("give_back.uw_finish_unrecorded"),
    );
  });

  it("on a full invoice it cannot record the refund on for now, says so and offers Check again, not Finish", async () => {
    const fileNow = {
      refusal: "sale.correction_not_admitted",
      reason: "missing",
      closable: false,
    };
    const { el } = await mount({ ...OPEN, moneyBack: "6.05", left: "0.00", fileNow });
    el.fullInvoice = true;
    await el.updateComplete;
    expect(shown(el, "finish")).toBe(false);
    expect(shown(el, "check")).toBe(true);
    expect(text(root(el).querySelector("[data-file-refusal]"))).toBe(
      giveBackFilingMessage("sale.correction_not_admitted", "en", {
        reason: "missing",
        fullInvoice: true,
      }),
    );
    expect(text(root(el).querySelector("[data-file-refusal]"))).toMatch(/this full invoice/);
  });

  it("keeps cash and card quiet and disabled while the filing waits, as the box refuses them, and pressable where Finish closes it", async () => {
    const button = (el: TillGiveBackUnderWay, name: string) =>
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector(name))!;
    const waiting = {
      ...OPEN,
      moneyBack: "2.00",
      left: "4.05",
      fileNow: {
        refusal: "sale.correction_not_admitted",
        reason: "missing",
        closable: false,
      },
    };
    const held = await mount(waiting);
    for (const name of ["cash", "card"]) {
      expect(button(held.el, name).disabled).toBe(true);
      expect(button(held.el, name).localName).toBe("wt-choice-tile");
      press(held.el, name);
    }
    await held.el.updateComplete;
    expect(held.api.giveInvoiceCorrectionCash).not.toHaveBeenCalled();
    expect(held.api.refundTransaction).not.toHaveBeenCalled();
    expect(root(held.el).querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(button(held.el, "check").disabled).toBe(false);

    const closable = { ...waiting.fileNow, reason: "voided", closable: true };
    const closes = await mount({ ...waiting, fileNow: closable });
    for (const name of ["cash", "card", "finish"])
      expect(button(closes.el, name).disabled).toBe(false);
    press(closes.el, "cash");
    await vi.waitFor(() => expect(closes.api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
  });

  it("Cancel this money back is offered only with nothing back or waiting, and closes it", async () => {
    const { el, api } = await mount();
    expect(text(root(el).querySelector("[data-choice=cancel]"))).toBe(t("give_back.uw_cancel"));
    expect(hint(el, "cancel")).toBe(t("give_back.uw_cancel_hint"));

    press(el, "cancel");
    await vi.waitFor(() => expect(outcome(el)).toBe(t("give_back.nothing_refunded")));
    expect(api.closeInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});

    const waiting = await mount({ ...OPEN, pending: "1.00", left: "5.05" });
    expect(shown(waiting.el, "cancel")).toBe(false);
  });

  it("reads the correction again when its split changed, saying so", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue({ ...FILING, moneyBack: "3.00", left: "3.05" });
    api.fileInvoiceCorrection.mockRejectedValueOnce(refused("invoice_correction.split_changed"));
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-back]"))).toContain("€3.00"));
    expect(bottom(el)).toBe(codeMessage("invoice_correction.split_changed"));
  });

  it("reads the correction again when Cancel is refused because money went back, drawing Stop here", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(FILING);
    api.closeInvoiceCorrection.mockRejectedValueOnce(
      refused("invoice_correction.still_correctable"),
    );
    const { el } = await mount(OPEN, api);

    press(el, "cancel");
    await vi.waitFor(() => expect(shown(el, "stop")).toBe(true));
    expect(shown(el, "cancel")).toBe(false);
    expect(bottom(el)).toBe("A refund was made and can still be recorded.");
  });

  it("reads the correction again when Stop here is refused because nothing went back, drawing Cancel this money back", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(OPEN);
    api.fileInvoiceCorrection.mockRejectedValueOnce(refused("invoice_correction.nothing_back"));
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() => expect(shown(el, "cancel")).toBe(true));
    expect(shown(el, "stop")).toBe(false);
    expect(bottom(el)).toBe(codeMessage("invoice_correction.nothing_back"));
  });

  it("reads again when the receipt was cancelled since, drawing Finish without recording", async () => {
    const api = fakeApi();
    const voided = { refusal: "sale.correction_not_admitted", reason: "voided", closable: true };
    api.getInvoiceCorrection.mockResolvedValue({ ...FILING, fileNow: voided });
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("sale.correction_not_admitted", { reason: "voided" }),
    );
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(true));
    expect(api.getInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});
    expect(bottom(el)).toBe(
      giveBackFilingMessage("sale.correction_not_admitted", "en", { reason: "voided" }),
    );
    expect(bottom(el)).not.toMatch(/correct/i);
  });

  it("reads again when the receipt's earlier money back cannot be read, offering no Finish", async () => {
    const api = fakeApi();
    const unusable = { refusal: "sale.correction_history_unusable", closable: false };
    api.getInvoiceCorrection.mockResolvedValue({ ...FILING, left: "0.00", fileNow: unusable });
    api.fileInvoiceCorrection.mockRejectedValueOnce(refused("sale.correction_history_unusable"));
    const { el } = await mount({ ...FILING, left: "0.00" }, api);

    press(el, "finish");
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(false));
    expect(api.getInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});
    expect(bottom(el)).toBe(giveBackFilingMessage("sale.correction_history_unusable", "en"));
    expect(bottom(el)).not.toMatch(/correct/i);
  });

  const RECORDS_NEED_CHECKING =
    "No more can be refunded or recorded on this full invoice because the box's receipt and invoice records need checking.";
  const button = (el: TillGiveBackUnderWay, name: string) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector(name))!;

  it("on a full invoice with nothing back yet, says the records need checking when the cash is refused, holding cash and card until Check again", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("invoice_correction.chain_unsound", { saleId: "sale-1" }),
    );
    const { el } = await mount(OPEN, api);
    el.fullInvoice = true;
    await el.updateComplete;

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(RECORDS_NEED_CHECKING));
    expect(api.getInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {});
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    for (const name of ["cash", "card"]) expect(button(el, name).disabled).toBe(true);

    press(el, "check");
    await vi.waitFor(() => expect(button(el, "cash").disabled).toBe(false));
    expect(button(el, "card").disabled).toBe(false);
    expect(bottom(el)).toBe("");
  });

  it("on a full invoice read before its records needed checking, says so when the card is refused and reads again, offering no more money back and no Stop here", async () => {
    const api = fakeApi();
    const waits = { refusal: "invoice_correction.chain_unsound", closable: false };
    api.getInvoiceCorrection.mockResolvedValue({ ...FILING, fileNow: waits });
    api.refundTransaction.mockRejectedValueOnce(
      refused("invoice_correction.chain_unsound", { saleId: "sale-1" }),
    );
    const { el } = await mount(FILING, api);
    el.fullInvoice = true;
    await el.updateComplete;
    expect(shown(el, "stop")).toBe(true);

    press(el, "card");
    await vi.waitFor(() => expect(shown(el, "stop")).toBe(false));
    expect(bottom(el)).toBe(RECORDS_NEED_CHECKING);
    expect(root(el).querySelector("[data-file-refusal]")).toBeNull();
    for (const name of ["cash", "card"]) expect(button(el, name).disabled).toBe(true);
    expect(shown(el, "finish")).toBe(false);

    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(""));
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-file-refusal]"))).toBe(RECORDS_NEED_CHECKING),
    );
  });

  it("on a full invoice whose Finish is refused while its records need checking, says so and reads again, offering no Finish", async () => {
    const api = fakeApi();
    const waits = { refusal: "invoice_correction.chain_unsound", closable: false };
    api.getInvoiceCorrection.mockResolvedValue({ ...FILING, left: "0.00", fileNow: waits });
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("invoice_correction.chain_unsound", { saleId: "sale-1" }),
    );
    const { el } = await mount({ ...FILING, left: "0.00" }, api);
    el.fullInvoice = true;
    await el.updateComplete;

    press(el, "finish");
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(false));
    expect(bottom(el)).toBe(RECORDS_NEED_CHECKING);
  });

  it("on a receipt whose Stop here is refused while the records need checking, says the refund cannot be recorded yet and keeps offering what the box still takes", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(FILING);
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("invoice_correction.chain_unsound", { saleId: "sale-1" }),
    );
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(
        "The refund cannot be recorded on this receipt yet because the box's receipt and invoice records need checking.",
      ),
    );
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(shown(el, "stop")).toBe(true);
    for (const name of ["cash", "card"]) expect(button(el, name).disabled).toBe(false);

    setLocale("es");
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("invoice_correction.chain_unsound", { saleId: "sale-1" }),
    );
    press(el, "stop");
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(giveBackFilingMessage("invoice_correction.chain_unsound", "es", {})),
    );
  });

  it("says a lost filing answer needs checking, not that the same request goes again", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockRejectedValueOnce(lost());
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown_end")));
    expect(shown(el, "check")).toBe(true);
  });

  it("never tells staff to give money back again when filing is refused", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("sale.correction_not_admitted", { reason: "missing" }),
    );
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(
        giveBackFilingMessage("sale.correction_not_admitted", "en", { reason: "missing" }),
      ),
    );
    expect(bottom(el)).not.toContain("Refund a payment");
    expect(bottom(el)).not.toMatch(/correct/i);
  });

  it("asks for an approver when filing needs one, and says when they cannot be read", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.rectify" }),
    );
    api.listApprovers.mockRejectedValueOnce(lost());
    const { el } = await mount(FILING, api);

    press(el, "stop");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_approvers_failed")));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
      signal: expect.any(AbortSignal),
    });
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
  });

  it("after a PIN, a lost filing answer still says to check", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection
      .mockRejectedValueOnce(refused("authorization.not_permitted", { permission: "sale.rectify" }))
      .mockRejectedValueOnce(lost());
    const { el } = await mount(FILING, api);

    press(el, "stop");
    signIn(await pinDialog(el));
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown_end")));
    expect(api.fileInvoiceCorrection.mock.calls[1]![1]).toEqual({
      expectedSplit: SPLIT,
      override: MANAGER,
    });
  });
});

describe("cash", () => {
  it("gives the cash left back and says to hand it over", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: {
        ...OPEN,
        moneyBack: "6.05",
        left: "0.00",
        fileNow: { gross: "6.05", vatBreakdown: SPLIT },
      },
      refunds: [],
      replayed: false,
    } as never);
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-cash-given]"))).toBe(
        t("give_back.uw_cash_given").replace("{amount}", "€6.05"),
      ),
    );
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      cashInstead: true,
      amount: "6.05",
    });
    expect(shown(el, "finish")).toBe(true);
  });

  it("tells the till the sign-in ended when the server says so, for the till to lock", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce({ code: "session.required", status: 401 });
    const { el } = await mount(OPEN, api);
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);

    press(el, "cash");
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
    expect(signedOut.mock.calls[0]![0]).toMatchObject({ bubbles: true, composed: true });
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
  });

  it.each(["cash", "check"])(
    "replays combined Cash unchanged on %s after reopening",
    async (action) => {
      const api = fakeApi();
      api.giveInvoiceCorrectionCash.mockRejectedValueOnce(lost());
      const session = new InvoiceCorrectionSession(SCOPE, api);
      await expect(
        session.giveCash(OPEN.id, { amount: "6.05", cashInstead: true }),
      ).rejects.toThrow();
      const { el } = await mount(OPEN, api);
      if (action === "check")
        api.getInvoiceCorrection.mockResolvedValue({
          ...OPEN,
          state: "filed",
          moneyBack: "6.05",
          left: "0.00",
        });
      press(el, action);
      await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
      expect(api.giveInvoiceCorrectionCash.mock.calls[1]).toEqual(
        api.giveInvoiceCorrectionCash.mock.calls[0],
      );
    },
  );

  it("after a cash answer is lost, gives that same amount again even when less is left", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
    api.getInvoiceCorrection.mockResolvedValue({ ...OPEN, moneyBack: "2.00", left: "4.05" });
    press(el, "check");
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€4.05"));
    expect(refundLabel(el)).toBe("Refund €6.05");
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
    const [first, second] = api.giveInvoiceCorrectionCash.mock.calls.map((call) => call[1]);
    expect(second).toEqual(first);
  });

  it("asks for the PIN of someone who may give money back when the cash is refused for permission", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    const pin = await pinDialog(el);
    await expect
      .element(page.getByRole("dialog", { name: "Supervisor approval required" }))
      .toBeVisible();
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", {
      signal: expect.any(AbortSignal),
    });
    signIn(pin);
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
    expect(api.giveInvoiceCorrectionCash.mock.calls[1]![1]).toEqual({
      submissionId: expect.any(String),
      cashInstead: true,
      amount: "6.05",
      override: MANAGER,
    });
  });

  it("shows a wrong PIN in place and drops the sign-in when it is cancelled", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash
      .mockRejectedValueOnce(refused("authorization.not_permitted", { permission: "sale.refund" }))
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    const pin = await pinDialog(el);
    signIn(pin);
    await vi.waitFor(() => expect(pin.error?.code).toBe("pin.invalid"));
    pin.dispatchEvent(new CustomEvent("override-cancel"));
    await el.updateComplete;
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2);
  });

  it("closes the approver's PIN at once on Escape, and it slides away", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const { el } = await mount(OPEN, api);
    el.style.setProperty("--wt-duration-move", "9s");
    press(el, "cash");
    const pin = await pinDialog(el);
    const dialog = pin.shadowRoot!.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
    await endSlideOf(pin);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(pin.inert || !pin.isConnected).toBe(true));
    await expectSlidesAway(pin);
  });
});

describe("a card", () => {
  it("sends the card's part from this window and reads the correction again", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(CARD_BACK);
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    expect(api.refundTransaction.mock.calls[0]).toEqual([
      "sale-1",
      {
        submissionId: expect.any(String),
        tenderId: "card-1",
        appliedAmount: "6.05",
        tipAmount: "0.00",
        reason: "Overcharged",
        manualConfirmed: false,
        invoiceCorrectionId: "correction-1",
      },
    ]);
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(root(el).querySelector("[data-unread]")).toBeNull();
    expect(bottom(el)).toBe("");
  });

  it("says the card company has not answered when the card's refund is pending", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    api.getInvoiceCorrection.mockResolvedValue(CARD_WAITING);
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-pending]"))).toBe(
        t("give_back.pending").replace("{amount}", "€6.05"),
      ),
    );
    expect(shown(el, "cancel")).toBe(false);
  });

  it("says a failed card refund gave nothing back", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "failed"),
    );
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_card_failed")));
  });

  it.each([
    ["en", en],
    ["es-ES", es],
  ] as const)(
    "says in %s that the card company cannot refund yet, not to press the card's button again",
    async (locale, words) => {
      setLocale(locale);
      const api = fakeApi();
      api.refundTransaction.mockImplementationOnce(async (saleId, request) => ({
        ...refundOf(saleId, request, "failed"),
        refusalReason: "provider_balance_unavailable" as const,
      }));
      const { el } = await mount(OPEN, api);

      press(el, "card");
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(
          `${words["tender_refund.failed"]} ${words["refund.provider_balance_unavailable"]}`,
        ),
      );
    },
  );

  describe("once its refund is answered and what is back cannot be read again", () => {
    const part = (id: string, appliedAmount: string, over: Partial<TenderRefundView> = {}) => ({
      ...refundOf("sale-1", { ...CARD_ASK, appliedAmount }),
      id,
      ...over,
    });
    const NINE: InvoiceCorrectionView = {
      ...OPEN,
      gross: "9.00",
      moneyBack: "3.00",
      left: "6.00",
      legs: [part("refund-0", "3.00")],
      fileNow: { gross: "3.00", vatBreakdown: SPLIT },
    };
    const unread = (el: TillGiveBackUnderWay) => text(root(el).querySelector("[data-unread]"));
    const label = (el: TillGiveBackUnderWay, name: string) => offered(el, name);
    /** The amounts shown: back, of the whole, left and waiting. */
    const amounts = (el: TillGiveBackUnderWay) =>
      ["back", "left", "pending"].flatMap(
        (name) =>
          (
            text(root(el).querySelector(`[data-${name}]`)) ||
            (name === "left" ? refundLabel(el) : "")
          ).match(/€[\d.]*\d/g) ?? [],
      );
    const unreadable = (api: Api) => {
      api.getInvoiceCorrection.mockRejectedValue(lost());
      api.getRefundableTenders.mockRejectedValue(lost());
    };
    /** Presses the card's button, which the box answers `state`, and after which nothing can be
     * read. */
    async function sendUnread(
      state: TenderRefundView["state"],
      correction = NINE,
      appliedRemaining = "4.00",
    ) {
      const api = fakeApi();
      const rows = [CASH_ROW, { ...CARD_ROW, appliedRemaining }];
      api.getRefundableTenders.mockResolvedValue(rows);
      api.refundTransaction.mockImplementation(async (saleId, request) =>
        refundOf(saleId, request, state),
      );
      const { el } = await mount(correction, api);
      unreadable(api);
      api.getRefundableTenders.mockResolvedValueOnce(rows);
      press(el, "card");
      await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      return { el, api };
    }
    /** Presses Check again and waits until its answer is shown. */
    async function checked(el: TillGiveBackUnderWay) {
      press(el, "check");
      await el.updateComplete;
      await vi.waitFor(() => expect(idle(el)).toBe(true));
    }
    const refundedToCard = (amount: string) =>
      `${t("give_back.done_card").replace("{amount}", amount).replace("{card}", "··0042")} ${t("tender_refund.read_failed")}`;

    it("counts a completed refund as refunded and says it went through, offering only the rest", async () => {
      const { el } = await sendUnread("completed");
      expect(amounts(el)).toEqual(["€7.00", "€9.00", "€2.00"]);
      expect(unread(el)).toBe(refundedToCard("€4.00"));
      expect(label(el, "cash")).toBe("Cash up to €2.00");
      expect(label(el, "card")).toBe("Card ending 0042 up to €2.00");
      expect(shown(el, "stop")).toBe(false);
      expect(shown(el, "check")).toBe(true);
    });

    it("sends no more than the rest at the next press", async () => {
      const { el, api } = await sendUnread("completed");
      api.getRefundableTenders.mockResolvedValueOnce([{ ...CARD_ROW, appliedRemaining: "9.00" }]);
      press(el, "card");
      await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
      expect(api.refundTransaction.mock.calls[1]![1].appliedAmount).toBe("2.00");
    });

    it("offers only Check again once all of it is back", async () => {
      const { el } = await sendUnread("completed", NINE, "6.00");
      expect(amounts(el)).toEqual(["€9.00", "€9.00", "€0.00"]);
      expect(
        [...root(el).querySelectorAll<HTMLElement>("[data-choice]")].map(
          ({ dataset }) => dataset.choice,
        ),
      ).toEqual(["check"]);
    });

    it("counts a refund the card company has not answered as waiting, until Check again settles it", async () => {
      const { el, api } = await sendUnread("pending");
      expect(amounts(el)).toEqual(["€3.00", "€9.00", "€2.00", "€4.00"]);
      expect(unread(el)).toBe("");
      expect(label(el, "cash")).toBe("Cash up to €2.00");
      expect(shown(el, "stop")).toBe(false);

      api.getTenderRefund.mockResolvedValueOnce(part("refund-1", "4.00"));
      await checked(el);
      expect(bottom(el)).toBe(t("give_back.uw_unknown"));
      expect(amounts(el)).toEqual(["€7.00", "€9.00", "€2.00"]);
      expect(unread(el)).toBe(refundedToCard("€4.00"));
    });

    it("leaves a failed refund's money left to refund, and Stop here for what is back", async () => {
      const { el } = await sendUnread("failed");
      expect(amounts(el)).toEqual(["€3.00", "€9.00", "€6.00"]);
      expect(unread(el)).toBe(`${t("tender_refund.failed")} ${t("tender_refund.read_failed")}`);
      expect(label(el, "cash")).toBe("Cash up to €6.00");
      expect(hint(el, "stop")).toBe(t("give_back.uw_stop_hint").replace("{amount}", "€3.00"));
    });

    it.each([
      ["completed", false],
      ["pending", false],
      ["failed", true],
    ] as const)(
      "after a %s first refund, offers Cancel this refund: %s",
      async (state, offered) => {
        const { el } = await sendUnread(state, OPEN);
        expect(shown(el, "cancel")).toBe(offered);
      },
    );

    it.each([
      ["completed", { moneyBack: "7.00", pending: "0.00" }, ["€7.00", "€9.00", "€2.00"]],
      ["pending", { moneyBack: "3.00", pending: "4.00" }, ["€3.00", "€9.00", "€2.00", "€4.00"]],
    ] as const)(
      "counts a %s refund once when a later read lists it",
      async (state, money, seen) => {
        const { el, api } = await sendUnread(state);
        const listed = part("refund-1", "4.00", { state });
        api.getTenderRefund.mockResolvedValue(listed);
        api.getInvoiceCorrection.mockResolvedValue({
          ...NINE,
          ...money,
          left: "2.00",
          legs: [...NINE.legs, listed],
          fileNow: null,
        });
        api.getRefundableTenders.mockResolvedValue([CASH_ROW]);
        await checked(el);
        expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(2);
        expect(amounts(el)).toEqual(seen);
        expect(unread(el)).toBe("");
        expect(label(el, "cash")).toBe("Refund €2.00");
      },
    );

    const ask = (invoiceCorrectionId?: string) => ({
      tenderId: "card-1",
      appliedAmount: "4.00",
      tipAmount: "0.00",
      reason: "Overcharged",
      ...(invoiceCorrectionId && { invoiceCorrectionId }),
    });

    it.each([
      ["this one", "correction-1", ["€7.00", "€9.00", "€2.00"], refundedToCard("€4.00")],
      ["another", "correction-2", ["€3.00", "€9.00", "€6.00"], ""],
      ["none", undefined, ["€3.00", "€9.00", "€6.00"], ""],
    ] as const)(
      "counts a card refund Send again settles only when it is part of this one: %s",
      async (_whose, id, seen, said) => {
        const api = fakeApi();
        api.refundTransaction.mockRejectedValueOnce(lost());
        const refunds = new TenderRefundSession(SCOPE, api);
        await refunds.submit("sale-1", ask(id)).catch(() => {});
        const { el } = await mount(NINE, api, EVERY_METHOD, refunds);
        unreadable(api);
        foot(el).querySelector<HTMLElement>("[data-send-again]")!.click();
        await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(idle(el)).toBe(true));
        expect(amounts(el)).toEqual(seen);
        expect(unread(el)).toBe(said);
      },
    );

    it.each([
      ["this one", "correction-1", ["€7.00", "€9.00", "€2.00"], refundedToCard("€4.00")],
      ["another", "correction-2", ["€3.00", "€9.00", "€6.00"], ""],
    ] as const)(
      "counts a saved card refund Check again finds settled only when it is part of this one: %s",
      async (_whose, id, seen, said) => {
        const api = fakeApi();
        api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
          refundOf(saleId, request, "pending"),
        );
        const refunds = new TenderRefundSession(SCOPE, api);
        await refunds.submit("sale-1", ask(id));
        const { el } = await mount(NINE, api, EVERY_METHOD, refunds);
        unreadable(api);
        api.getTenderRefund.mockResolvedValueOnce(part("refund-1", "4.00"));
        await checked(el);
        expect(api.getTenderRefund).toHaveBeenCalledOnce();
        expect(amounts(el)).toEqual(seen);
        expect(unread(el)).toBe(said);
      },
    );

    it("ignores the answer about a waiting refund that is not part of this one", async () => {
      const api = fakeApi();
      const { el } = await mount(NINE, api);
      unreadable(api);
      api.getInvoiceCorrection.mockResolvedValueOnce(NINE);
      api.getRefundableTenders.mockResolvedValueOnce([
        CASH_ROW,
        { ...CARD_ROW, pendingRefundId: "refund-9" },
      ]);
      api.retryTenderRefund.mockResolvedValueOnce(part("refund-9", "4.00"));
      await checked(el);
      expect(api.retryTenderRefund).toHaveBeenCalledOnce();
      expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(2);
      expect(amounts(el)).toEqual(["€3.00", "€9.00", "€6.00"]);
      expect(unread(el)).toBe("");
      expect(shown(el, "stop")).toBe(true);
    });
  });

  it("sends nothing when the card's payment changed since it was shown", async () => {
    const api = fakeApi();
    const { el } = await mount(OPEN, api);
    api.getRefundableTenders.mockResolvedValue([
      CASH_ROW,
      { ...CARD_ROW, pendingRefundId: "refund-9" },
    ]);

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_card_changed")));
    expect(api.refundTransaction).not.toHaveBeenCalled();
    expect(shown(el, "card")).toBe(false);
  });

  it("sends nothing when the view is taken away while the card's payment is read again", async () => {
    const { el, api } = await mount();
    const read = deferred<RefundableTender[]>();
    api.getRefundableTenders.mockImplementationOnce(() => read.promise);
    press(el, "card");
    await vi.waitFor(() => expect(api.getRefundableTenders).toHaveBeenCalledTimes(2));
    expect(root(el).querySelector("[data-way=card-1]")).toMatchObject({ selected: true });
    el.remove();
    read.resolve(TENDERS);
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.refundTransaction).not.toHaveBeenCalled();
    expect(el.refunds.read("sale-1")).toBeNull();
  });

  it("sends nothing when the card's payment cannot be read again", async () => {
    const api = fakeApi();
    const { el } = await mount(OPEN, api);
    api.getRefundableTenders.mockRejectedValue(lost());

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_card_unread")));
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("shows the box's refusal of the card's part", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(refused("invoice_correction.money_short"));
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("invoice_correction.money_short")));
  });

  it("offers Send again after a card answer is lost, sending the same request", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(bottom(el)).toBe(t("give_back.lost"));
    expect(root(el).textContent).not.toContain(t("give_back.lost"));
    expect(shown(el, "card")).toBe(false);
    expect(shown(el, "cancel")).toBe(false);

    foot(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
    const [first, second] = api.refundTransaction.mock.calls.map((call) => call[1]);
    expect(second).toEqual(first);
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).toBeNull());
  });

  it("Check again settles a card part of a refund that has ended", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).not.toBeNull());
    api.getInvoiceCorrection.mockResolvedValue({
      ...OPEN,
      state: "filed",
      moneyBack: "6.05",
      left: "0.00",
    });

    press(el, "check");
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.05 refunded"));
    expect(api.refundTransaction.mock.calls[1]).toEqual(api.refundTransaction.mock.calls[0]);
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(new TenderRefundSession(SCOPE, api).read("sale-1")).toBeNull();
  });

  describe("once Send again is answered", () => {
    /** Opens on a card refund whose answer was lost, and presses Send again. */
    async function sentAgain(api: Api) {
      api.refundTransaction.mockRejectedValueOnce(lost());
      const { el } = await mount(OPEN, api);
      press(el, "card");
      await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).not.toBeNull());
      return {
        el,
        again: () => foot(el).querySelector<HTMLElement>("[data-send-again]")!.click(),
      };
    }
    const onFirstChoice = (el: TillGiveBackUnderWay) =>
      vi.waitFor(() =>
        expect(root(el).querySelector("[data-choice=check]")!.shadowRoot!.contains(focused())).toBe(
          true,
        ),
      );

    it("offers the card again, with the refusal alone, when the box proved nothing was sent", async () => {
      const api = fakeApi();
      const { el, again } = await sentAgain(api);
      api.refundTransaction.mockRejectedValueOnce(refused("invoice_correction.money_short"));
      again();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(codeMessage("invoice_correction.money_short")),
      );
      expect(foot(el).querySelector("[data-send-again]")).toBeNull();
      expect(foot(el).querySelector("[data-send-again]")).toBeNull();
      expect(shown(el, "card")).toBe(true);
      await onFirstChoice(el);
    });

    it("keeps Send again when the refusal does not say whether it was sent", async () => {
      const api = fakeApi();
      const { el, again } = await sentAgain(api);
      api.refundTransaction.mockRejectedValueOnce(refused("clock.unconfirmed"));
      again();
      await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("clock.unconfirmed")));
      expect(foot(el).querySelector("[data-send-again]")).not.toBeNull();
      expect(shown(el, "card")).toBe(false);
    });

    it.each([false, true])("puts focus on the first choice (after a PIN: %s)", async (pin) => {
      const api = fakeApi();
      const { el, again } = await sentAgain(api);
      foot(el).querySelector<HTMLElement>("[data-send-again]")!.focus();
      if (pin)
        api.refundTransaction.mockRejectedValueOnce(
          refused("authorization.not_permitted", { permission: "sale.refund" }),
        );
      again();
      if (pin) signIn(await pinDialog(el));
      await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).toBeNull());
      await onFirstChoice(el);
    });
  });

  it("calls no card lost that the box refused on its first send", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(refused("clock.unconfirmed"));
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("clock.unconfirmed")));
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
    expect(shown(el, "card")).toBe(true);
  });

  it("takes a hand-keyed card through the terminal step and an approver's PIN", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([CASH_ROW, { ...CARD_ROW, manual: true }]);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    foot(el).querySelector<HTMLElement>("[data-record]")!.click();
    await el.updateComplete;
    const toggle = root(el).querySelector("wt-switch[name=terminal-done]")!;
    expect(toggle.hasAttribute("invalid")).toBe(true);
    await expect
      .poll(() => toggle.shadowRoot!.activeElement)
      .toBe(toggle.shadowRoot!.querySelector("input"));
    expect(foot(el).querySelector("[data-record]")).not.toBeNull();
    expect(bottom(el)).toBe("");
    expect(api.listApprovers).not.toHaveBeenCalled();

    root(el)
      .querySelector("wt-switch[name=terminal-done]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await el.updateComplete;
    foot(el).querySelector<HTMLElement>("[data-record]")!.click();
    const pin = await pinDialog(el);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", {
      signal: expect.any(AbortSignal),
    });
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    signIn(pin);
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
    expect(api.refundTransaction.mock.calls[1]![1]).toMatchObject({
      tenderId: "card-1",
      appliedAmount: "6.05",
      manualConfirmed: true,
      invoiceCorrectionId: "correction-1",
      override: MANAGER,
    });
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).toBeNull());
  });

  it("tells a holder of Give cash refunds of no PIN to record a hand-keyed card", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([CASH_ROW, { ...CARD_ROW, manual: true }]);
    const { el } = await mount(OPEN, api, EVERY_METHOD, undefined, {
      permissions: ["payment.take", "sale.refund"],
    });

    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    expect(text(root(el).querySelector("[data-terminal]"))).not.toContain(
      t("give_back.terminal_pin"),
    );
  });

  it("tells someone without Give cash refunds that an approver's PIN records a hand-keyed card", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([CASH_ROW, { ...CARD_ROW, manual: true }]);
    const { el } = await mount(OPEN, api, EVERY_METHOD, undefined, {
      permissions: ["payment.take"],
    });

    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    expect(text(root(el).querySelector("[data-terminal]"))).toContain(t("give_back.terminal_pin"));
  });

  it("goes back from the terminal step sending nothing", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([CASH_ROW, { ...CARD_ROW, manual: true }]);
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    expect(api.terminalRefund).toHaveBeenCalledWith("sale-1", "6.05", true);
    foot(el).querySelector<HTMLElement>("[data-terminal-back]")!.click();
    await el.updateComplete;
    expect(api.terminalRefund).toHaveBeenCalledWith("sale-1", null, true);
    expect(shown(el, "card")).toBe(true);
    expect(root(el).querySelector("[data-way=card-1]")).toMatchObject({ selected: true });
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });
});

describe("a card on a receipt's full invoice, whose payments the receipt holds", () => {
  /** The box answers every refund on the receipt "sale-1", whichever of the two ids it came by. */
  function receiptsApi() {
    const api = fakeApi();
    api.refundTransaction.mockImplementation(async (_saleId, request) =>
      refundOf("sale-1", request),
    );
    return api;
  }
  /** The window on the full invoice "invoice-1", whose correction "sale-1" names. */
  const mountOnFullInvoice = async (api: Api, refunds = new TenderRefundSession(SCOPE, api)) =>
    (await mount(OPEN, api, EVERY_METHOD, refunds, { saleId: "invoice-1", fullInvoice: true })).el;
  const saved = (saleId: string) => new TenderRefundSession(SCOPE, fakeApi()).read(saleId);

  it("takes the box's answer on the receipt as this refund's, keeping nothing saved", async () => {
    const api = receiptsApi();
    api.getInvoiceCorrection.mockResolvedValue(CARD_BACK);
    const el = await mountOnFullInvoice(api);

    press(el, "card");
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    expect(bottom(el)).toBe("");
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect([saved("invoice-1"), saved("sale-1")]).toEqual([null, null]);
  });

  it("settles a refund waiting for the card company on Check again", async () => {
    const api = receiptsApi();
    api.refundTransaction.mockImplementationOnce(async (_saleId, request) =>
      refundOf("sale-1", request, "pending"),
    );
    const el = await mountOnFullInvoice(api);
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(bottom(el)).toBe("");
    api.getTenderRefund.mockImplementation(async () =>
      refundOf("sale-1", api.refundTransaction.mock.calls[0]![1]),
    );
    api.getInvoiceCorrection.mockResolvedValue(CARD_BACK);

    press(el, "check");
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    expect(api.getTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1");
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect([saved("invoice-1"), saved("sale-1")]).toEqual([null, null]);
  });

  it("sends a refund whose answer was lost again on the receipt, under the same submission id", async () => {
    const api = receiptsApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const el = await mountOnFullInvoice(api);
    press(el, "card");
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(bottom(el)).toBe(t("give_back.lost"));
    expect(saved("sale-1")).not.toBeNull();
    api.getInvoiceCorrection.mockResolvedValue(CARD_BACK);

    foot(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    expect(bottom(el)).toBe("");
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    const [first, second] = api.refundTransaction.mock.calls;
    expect(second).toEqual(["sale-1", first![1]]);
    expect([saved("invoice-1"), saved("sale-1")]).toEqual([null, null]);
  });

  it("forgets a refund refused for a right when the window closes during the sign-in", async () => {
    const api = receiptsApi();
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const el = await mountOnFullInvoice(api);
    press(el, "card");
    await pinDialog(el);
    expect(saved("sale-1")).not.toBeNull();

    el.remove();

    expect([saved("invoice-1"), saved("sale-1")]).toEqual([null, null]);
  });

  it("words a refund saved on the receipt that only refusals answered as refused", async () => {
    const api = receiptsApi();
    const refunds = new TenderRefundSession(SCOPE, api);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    await refunds
      .submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Overcharged",
      })
      .catch(() => {});
    const el = await mountOnFullInvoice(api, refunds);

    expect(bottom(el)).toBe(t("give_back.uw_card_refused"));
  });
});

describe("one step at a time, and what the till saved", () => {
  it("settles a card refund waiting for the card company before reading again on Check again", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    api.getTenderRefund.mockImplementation(async () =>
      refundOf("sale-1", api.refundTransaction.mock.calls[0]![1]),
    );
    api.getInvoiceCorrection.mockResolvedValue(CARD_BACK);

    press(el, "check");
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    expect(api.getTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1");
    expect(new TenderRefundSession(SCOPE, api).read("sale-1")).toBeNull();
  });

  it("sends one press at a time", async () => {
    const api = fakeApi();
    let answer!: (value: unknown) => void;
    api.giveInvoiceCorrectionCash.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)) as never,
    );
    const { el } = await mount(OPEN, api);

    press(el, "refund");
    press(el, "refund");
    root(el).querySelector<HTMLElement>(selector("card"))!.click();
    press(el, "refund");
    answer({
      correction: { ...OPEN, moneyBack: "6.05", left: "0.00" },
      refunds: [],
      replayed: false,
    });
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("sends Send again once however often it is pressed", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).not.toBeNull());

    const again = foot(el).querySelector<HTMLElement>("[data-send-again]")!;
    again.click();
    again.click();
    await vi.waitFor(() => expect(foot(el).querySelector("[data-send-again]")).toBeNull());
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
  });

  it("opens on Send again when a card part's answer was lost on an earlier visit", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([CARD_ROW]);
    api.refundTransaction.mockRejectedValueOnce(lost());
    const first = await mount(OPEN, api);
    press(first.el, "card");
    await vi.waitFor(() =>
      expect(foot(first.el).querySelector("[data-send-again]")).not.toBeNull(),
    );
    first.el.remove();

    const { el } = await mount(OPEN, api);
    expect(foot(el).querySelector("[data-send-again]")).not.toBeNull();
    expect(root(el).querySelector("[data-way=cash]")).toBeNull();
    expect(shown(el, "card")).toBe(false);
  });

  it("sends nothing when this device cannot save the card's part", async () => {
    localStorage.setItem(
      `waitron.tender-refund:${JSON.stringify(["device-1", "staff-1"])}:${JSON.stringify("sale-1")}`,
      "{not json",
    );
    const { el, api } = await mount();

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.storage")));
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("sends no new card part while an earlier one on the receipt waits for an answer", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    await new TenderRefundSession(SCOPE, api).submit("sale-1", {
      tenderId: "card-1",
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Overcharged",
    });
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_card_waiting")));
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
  });

  it("names a card with no last digits, giving back no more than the card holds", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CARD_ROW, last4: null, appliedRemaining: "3.00" },
    ]);
    const { el } = await mount(OPEN, api);

    expect(offered(el, "card")).toBe("Card up to €3.00");
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    expect(api.refundTransaction.mock.calls[0]![1].appliedAmount).toBe("3.00");
  });

  it("keeps quiet when what is back cannot be read after the card's part went", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockRejectedValue(lost());
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(bottom(el)).toBe("");
  });

  it("keeps the sign-in open when it is cancelled or signed again while its PIN is checked", async () => {
    const api = fakeApi();
    let answer!: (error: unknown) => void;
    api.giveInvoiceCorrectionCash
      .mockRejectedValueOnce(refused("authorization.not_permitted", { permission: "sale.refund" }))
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (answer = reject)));
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    const pin = await pinDialog(el);
    signIn(pin);
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
    signIn(pin);
    pin.dispatchEvent(new CustomEvent("override-cancel"));
    answer({ code: "pin.invalid", status: 401 });

    await vi.waitFor(() => expect(pin.error?.code).toBe("pin.invalid"));
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBe(pin);
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2);
  });
});

const HAND_KEYED = [CASH_ROW, { ...CARD_ROW, manual: true }];
/** Presses the hand-keyed card, says the terminal's refund is done and presses Record. */
async function recordOnTerminal(el: TillGiveBackUnderWay) {
  press(el, "card");
  await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
  root(el)
    .querySelector("wt-switch[name=terminal-done]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await el.updateComplete;
  foot(el).querySelector<HTMLElement>("[data-record]")!.click();
}
const JOURNAL_KEY = `waitron.tender-refund:${JSON.stringify(["device-1", "staff-1"])}:${JSON.stringify("sale-1")}`;

describe("a hand-keyed card's refusal is shown", () => {
  it("shows the box's refusal after the PIN, leaving the terminal step", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    api.refundTransaction
      .mockRejectedValueOnce(refused("authorization.not_permitted", { permission: "sale.refund" }))
      .mockRejectedValueOnce(refused("invoice_correction.leg_too_large"));
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);
    signIn(await pinDialog(el));
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(codeMessage("invoice_correction.leg_too_large")),
    );
    expect(root(el).querySelector("[data-terminal]")).toBeNull();
  });

  it("says the approvers could not be read, leaving the terminal step", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    api.listApprovers.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_approvers_failed")));
    expect(root(el).querySelector("[data-terminal]")).toBeNull();
    expect(api.refundTransaction).toHaveBeenCalledOnce();
  });

  it("says this device could not save the card's part, leaving the terminal step", async () => {
    localStorage.setItem(JOURNAL_KEY, "{not json");
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.storage")));
    expect(root(el).querySelector("[data-terminal]")).toBeNull();
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("keeps the terminal step under a wrong PIN, which shows in the sign-in", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    api.refundTransaction
      .mockRejectedValueOnce(refused("authorization.not_permitted", { permission: "sale.refund" }))
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);
    const pin = await pinDialog(el);
    signIn(pin);
    await vi.waitFor(() => expect(pin.error?.code).toBe("pin.invalid"));
    expect(root(el).querySelector("[data-terminal]")).not.toBeNull();
  });
});

describe("an approver is asked only once the box refuses the person", () => {
  it("records a separate terminal's refund with no PIN step and no approver in the request", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);

    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    const sent = api.refundTransaction.mock.calls[0]![1];
    expect(sent).toMatchObject({ tenderId: "card-1", manualConfirmed: true });
    expect(sent).not.toHaveProperty("override");
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
  });

  it("offers only the card for a returned cancellation", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([{ ...CARD_ROW, cardOnly: true }]);
    const { el } = await mount(OPEN, api);
    expect(root(el).querySelector("[data-way=cash]")).toBeNull();
    expect(root(el).querySelector("[data-way=card-1]")).not.toBeNull();
  });

  it("explains disabled Cash without a drawer on a card-only receipt", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([{ ...CARD_ROW, cashInsteadBlocked: true }]);
    const { el } = await mount(OPEN, api);
    expect(root(el).querySelector("[data-way=cash]")).toMatchObject({ disabled: true });
    expect(root(el).textContent).toContain(t("refund_payout.no_drawer"));
    expect(root(el).querySelector("[data-way=card-1]")).toMatchObject({ selected: true });
    expect(refundLabel(el)).toBe("Refund €6.05");
  });

  it("shows both cards in disabled Cash without a drawer", async () => {
    const api = fakeApi();
    const card = { ...CARD_ROW, cashInsteadBlocked: true as const };
    api.getRefundableTenders.mockResolvedValue([
      { ...card, appliedRemaining: "10.00" },
      { ...card, tenderId: "card-2", appliedRemaining: "15.00" },
    ]);
    const { el } = await mount({ ...OPEN, gross: "25.00", left: "25.00" }, api);
    expect(root(el).querySelector("[data-way=cash]")).toMatchObject({ hint: "up to €25.00" });
  });

  it("returns only the cash part without a drawer and keeps the card available", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "2.00" },
      { ...CARD_ROW, appliedRemaining: "8.00", cashInsteadBlocked: true },
    ]);
    const { el } = await mount({ ...OPEN, gross: "5.00", left: "5.00" }, api);
    expect(refundLabel(el)).toBe("Refund €2.00");
    expect(text(root(el))).not.toContain(t("refund_payout.no_drawer"));
    expect(root(el).querySelector("[data-way=card-1]")).not.toBeNull();
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      amount: "2.00",
    });
  });

  it("gives a booking's payment back as cash, with a later sale's cash", async () => {
    const api = fakeApi();
    const booking: RefundableTender = { ...CASH_ROW, method: "other", appliedRemaining: "3.00" };
    const later = { ...CASH_ROW, saleId: "deposit-1", appliedRemaining: "2.00" };
    api.getRefundableTenders.mockResolvedValue([booking, later]);
    const { el } = await mount(OPEN, api);
    expect(refundLabel(el)).toBe("Refund €5.00");
  });

  it("limits Cash to the payments before a pending card", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CARD_ROW, appliedRemaining: "2.00" },
      { ...CARD_ROW, tenderId: "card-2", pendingRefundId: "pending" },
      { ...CARD_ROW, tenderId: "card-3" },
    ]);
    const { el } = await mount(OPEN, api);
    expect(refundLabel(el)).toContain("€2.00");
  });

  it("gives cash for a card with no PIN step and no approver in the request", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "3.00" },
      { ...CARD_ROW, appliedRemaining: "17.00" },
    ]);
    const { el } = await mount({ ...OPEN, gross: "20.00", left: "20.00" }, api);
    expect(shown(el, "cash-for-card")).toBe(false);
    expect(root(el).querySelector("[data-way=cash]")).toMatchObject({ selected: true });
    expect(refundLabel(el)).toBe("Refund €20.00");
    root(el).querySelector<HTMLElement>("[data-way=card-1]")!.click();
    await el.updateComplete;
    expect(refundLabel(el)).toBe("Refund €17.00");
    expect(text(foot(el).querySelector("[data-remainder]"))).toBe("€3.00 left to refund.");
    expect(root(el).querySelector("[data-left]")).toBeNull();
    expect(api.refundTransaction).not.toHaveBeenCalled();

    press(el, "cash");

    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]).toEqual([
      "correction-1",
      { submissionId: expect.any(String), cashInstead: true, amount: "20.00" },
    ]);
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
  });

  it("asks a Give cash refunds holder's PIN for cash for a card once the box refuses the person", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    api.getRefundableTenders.mockResolvedValue([CARD_ROW]);
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    const pin = await pinDialog(el);

    expect(pin.sheet?.prompt).toBe(t("refund_payout.pin"));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", {
      signal: expect.any(AbortSignal),
    });
    signIn(pin);
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
    expect(api.giveInvoiceCorrectionCash.mock.calls[1]).toEqual([
      "correction-1",
      { submissionId: expect.any(String), cashInstead: true, amount: "6.05", override: MANAGER },
    ]);
  });

  it("asks for a correction approver, not a Give cash refunds one, when cash for a card is refused for sale.rectify", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.rectify" }),
    );
    const rectifiers = [{ personId: "rectifier", displayName: "Rosa" }];
    api.listApprovers.mockResolvedValueOnce(rectifiers);
    api.getRefundableTenders.mockResolvedValue([CARD_ROW]);
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    const pin = await pinDialog(el);

    expect(pin.sheet?.prompt).toBe(t("give_back.approval_prompt"));
    expect(t("give_back.approval_prompt")).not.toBe(t("refund_payout.pin"));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
      signal: expect.any(AbortSignal),
    });
    expect(pin.authorizers).toEqual(rectifiers);
  });

  it("asks for a refund approver, not a Give cash refunds one, when a separate terminal's refund is refused for sale.refund", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue(HAND_KEYED);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const { el } = await mount(OPEN, api);

    await recordOnTerminal(el);
    const pin = await pinDialog(el);

    expect(pin.sheet?.prompt).toBe(t("give_back.approval_prompt"));
    expect(t("give_back.approval_prompt")).not.toBe(t("refund_payout.pin"));
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.refund", {
      signal: expect.any(AbortSignal),
    });
  });

  it("offers the holders of payment.take when the box refuses the person for it", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "payment.take" }),
    );
    const { el } = await mount(OPEN, api);

    press(el, "card");
    await pinDialog(el);

    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("payment.take", {
      signal: expect.any(AbortSignal),
    });
  });
});

describe("only a card's part with no answer counts as lost", () => {
  it("does not call a card refused for a right lost once the sign-in is cancelled", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const first = await mount(OPEN, api);
    press(first.el, "card");
    const pin = await pinDialog(first.el);
    pin.dispatchEvent(new CustomEvent("override-cancel"));
    await first.el.updateComplete;
    expect(foot(first.el).querySelector("[data-send-again]")).toBeNull();
    first.el.remove();

    const { el } = await mount(OPEN, api);
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
    expect(shown(el, "card")).toBe(true);
    expect(shown(el, "cancel")).toBe(true);
  });

  it("does not call a card refused for a right lost when the window closes during the sign-in", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const first = await mount(OPEN, api);
    press(first.el, "card");
    await pinDialog(first.el);
    first.el.remove();

    const { el } = await mount(OPEN, api);
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
    expect(shown(el, "card")).toBe(true);
  });

  it("does not call a card refused because another refund waits on it lost", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(
      refused("tender.refund_in_progress", { tenderId: "card-1" }),
    );
    const first = await mount(OPEN, api);
    press(first.el, "card");
    await vi.waitFor(() => expect(bottom(first.el)).toBe(codeMessage("tender.refund_in_progress")));
    first.el.remove();

    const { el } = await mount(OPEN, api);
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
    expect(shown(el, "card")).toBe(true);
    expect(shown(el, "cancel")).toBe(true);
  });

  it("offers Send again for a card refund saved elsewhere on the receipt with no answer, resending it under the same submission id", async () => {
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    await new TenderRefundSession(SCOPE, api)
      .submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Overcharged",
      })
      .catch(() => {});
    const first = api.refundTransaction.mock.calls[0]![1];
    const { el } = await mount(OPEN, api);

    expect(bottom(el)).toBe(t("give_back.lost"));
    expect(shown(el, "card")).toBe(false);
    expect(shown(el, "cancel")).toBe(false);
    api.getInvoiceCorrection.mockResolvedValue({ ...OPEN, moneyBack: "1.00", left: "5.05" });
    foot(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(refundLabel(el)).toBe("Refund €5.05"));
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(api.refundTransaction.mock.calls[1]![1]).toEqual(first);
    expect(foot(el).querySelector("[data-send-again]")).toBeNull();
    expect(new TenderRefundSession(SCOPE, api).read("sale-1")).toBeNull();
  });

  it("settles a card refund saved elsewhere on the receipt that waits for the card company on Check again, sending nothing new", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    await new TenderRefundSession(SCOPE, api).submit("sale-1", {
      tenderId: "card-1",
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Overcharged",
    });
    api.getTenderRefund.mockResolvedValue(
      refundOf("sale-1", api.refundTransaction.mock.calls[0]![1]),
    );
    const { el } = await mount(OPEN, api);

    press(el, "check");
    await vi.waitFor(() => expect(api.getTenderRefund).toHaveBeenCalledWith("refund-1"));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect(new TenderRefundSession(SCOPE, api).read("sale-1")).toBeNull();
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
    expect(api.refundTransaction.mock.calls[1]![1].invoiceCorrectionId).toBe("correction-1");
  });

  it("words a card refund saved elsewhere on the receipt that the box refused as refused, resending it under the same submission id", async () => {
    const api = fakeApi();
    const refunds = new TenderRefundSession(SCOPE, api);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    await refunds
      .submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Overcharged",
      })
      .catch(() => {});
    const first = api.refundTransaction.mock.calls[0]![1];
    const { el } = await mount(OPEN, api, EVERY_METHOD, refunds);

    expect(bottom(el)).toBe(t("give_back.uw_card_refused"));
    expect(shown(el, "card")).toBe(false);
    api.getInvoiceCorrection.mockResolvedValue({ ...OPEN, moneyBack: "1.00", left: "5.05" });
    foot(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(refundLabel(el)).toBe("Refund €5.05"));
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(api.refundTransaction.mock.calls[1]![1]).toEqual(first);
  });

  it("keeps a refused card refund saved outside a correction when this window closes", async () => {
    const api = fakeApi();
    const refunds = new TenderRefundSession(SCOPE, api);
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    await refunds
      .submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Overcharged",
      })
      .catch(() => {});
    expect(refunds.read("sale-1")).not.toBeNull();
    const { el } = await mount(OPEN, api, EVERY_METHOD, refunds);

    el.remove();

    expect(refunds.read("sale-1")?.request.appliedAmount).toBe("1.00");
  });

  it("words a card answer that does not match what was sent as an unknown answer", async () => {
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    api.getTenderRefund.mockImplementation(async () => ({
      ...refundOf("sale-1", api.refundTransaction.mock.calls[0]![1]),
      tenderId: "card-9",
    }));

    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
  });

  it("hides Cancel this money back while a cash answer is unknown", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(lost());
    const { el } = await mount(OPEN, api);
    expect(shown(el, "cancel")).toBe(true);

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
    expect(shown(el, "cancel")).toBe(false);
  });
});

describe("Check again while a card refund waits for the card company", () => {
  const leg = (over: Partial<TenderRefundView> = {}): TenderRefundView => ({
    ...refundOf(
      "sale-1",
      {
        submissionId: "s",
        tenderId: "card-1",
        appliedAmount: "6.05",
        tipAmount: "0.00",
        reason: "Overcharged",
      },
      "pending",
    ),
    ...over,
  });
  const WAITING: InvoiceCorrectionView = {
    ...OPEN,
    pending: "6.05",
    left: "0.00",
    legs: [leg()],
  };
  const BACK: InvoiceCorrectionView = {
    ...OPEN,
    moneyBack: "6.05",
    left: "0.00",
    legs: [leg({ state: "completed" })],
    fileNow: { gross: "6.05", vatBreakdown: SPLIT },
  };
  const settled = (over: Partial<TenderRefundView> = {}): TenderRefundView => ({
    ...refundOf("sale-1", {
      submissionId: "s",
      tenderId: "card-1",
      appliedAmount: "6.05",
      tipAmount: "0.00",
      reason: "Overcharged",
    }),
    ...over,
  });
  /** A correction whose card refund the box has waiting, sent by the press that opened it or by
   * another till: this till saved no request for it. */
  function waitingApi() {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(WAITING);
    api.getRefundableTenders.mockResolvedValue([
      CASH_ROW,
      { ...CARD_ROW, pendingRefundId: "refund-1" },
    ]);
    api.retryTenderRefund.mockResolvedValue(settled({ state: "pending" }));
    return api;
  }
  const status = (el: TillGiveBackUnderWay) =>
    text(root(el).querySelector("[data-pending-status]"));
  const notPermitted = () => refused("authorization.not_permitted", { permission: "sale.refund" });

  it("has the box ask about that same refund, then shows what is back, and Finish records it once", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
    api.retryTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(BACK);

    press(el, "check");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-back]"))).toBe(
        t("give_back.uw_back").replace("{back}", "€6.05").replace("{gross}", "€6.05"),
      ),
    );
    expect(api.retryTenderRefund.mock.calls).toEqual([["refund-1", undefined]]);
    expect(api.refundTransaction).not.toHaveBeenCalled();
    expect(root(el).querySelector("[data-pending]")).toBeNull();
    expect(bottom(el)).toBe("");
    api.fileInvoiceCorrection.mockResolvedValueOnce({ ...BACK, state: "filed" });
    press(el, "finish");
    press(el, "finish");
    await vi.waitFor(() => expect(outcome(el)).toContain("€6.05"));
    expect(api.fileInvoiceCorrection).toHaveBeenCalledExactlyOnceWith("correction-1", {
      expectedSplit: SPLIT,
    });
  });

  it("asks once about a refund this till saved, and settles the saved request with the answer", async () => {
    const api = waitingApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    const refunds = new TenderRefundSession(SCOPE, api);
    await refunds.submit("sale-1", {
      tenderId: "card-1",
      appliedAmount: "6.05",
      tipAmount: "0.00",
      reason: "Overcharged",
      invoiceCorrectionId: "correction-1",
    });
    api.getTenderRefund.mockResolvedValue(settled({ state: "pending" }));
    const { el } = await mount(WAITING, api, EVERY_METHOD, refunds);
    api.retryTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(BACK);
    press(el, "check");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-back]"))).toContain("€6.05 refunded"),
    );
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect(refunds.read("sale-1")).toBeNull();
  });

  it("says the card company still has not answered, until the next step is pressed", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    expect(status(el)).toBe("");
    press(el, "check");
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    const read = deferred<InvoiceCorrectionView>();
    api.getInvoiceCorrection.mockImplementationOnce(() => read.promise);
    press(el, "check");
    await el.updateComplete;
    expect(status(el)).toBe("");
    read.resolve(WAITING);
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1", "refund-1"]);
  });

  it.each([
    [undefined, () => t("give_back.uw_card_failed")],
    [
      "provider_balance_unavailable",
      () => `${t("tender_refund.failed")} ${t("refund.provider_balance_unavailable")}`,
    ],
  ] as const)("says the card company did not make it (reason %s)", async (refusalReason, said) => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    api.retryTenderRefund.mockResolvedValueOnce(
      settled({ state: "failed", ...(refusalReason && { refusalReason }) }),
    );
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(OPEN);
    api.getRefundableTenders
      .mockResolvedValueOnce([CASH_ROW, { ...CARD_ROW, pendingRefundId: "refund-1" }])
      .mockResolvedValue(TENDERS);
    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(said()));
    expect(status(el)).toBe("");
    await vi.waitFor(() => expect(shown(el, "card")).toBe(true));
  });

  it("does not say the card company has not answered once it has, though the payments cannot be read after it", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    api.retryTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(BACK);
    api.getRefundableTenders
      .mockResolvedValueOnce([CASH_ROW, { ...CARD_ROW, pendingRefundId: "refund-1" }])
      .mockRejectedValue(lost());
    press(el, "check");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-back]"))).toContain("€6.05 refunded"),
    );
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    expect(status(el)).toBe("");
  });

  it("says the card company did not make it, and not that it has not answered, when nothing can be read after its answer", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    api.retryTenderRefund.mockResolvedValueOnce(settled({ state: "failed" }));
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockRejectedValue(lost());
    api.getRefundableTenders
      .mockResolvedValueOnce([CASH_ROW, { ...CARD_ROW, pendingRefundId: "refund-1" }])
      .mockRejectedValue(lost());
    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_card_failed")));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(status(el)).toBe("");
  });

  it("does not say so either when this till's own saved refund is found settled and the payments cannot be read", async () => {
    const api = waitingApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    const refunds = new TenderRefundSession(SCOPE, api);
    await refunds.submit("sale-1", {
      tenderId: "card-1",
      appliedAmount: "6.05",
      tipAmount: "0.00",
      reason: "Overcharged",
      invoiceCorrectionId: "correction-1",
    });
    const { el } = await mount(WAITING, api, ["take-cash"], refunds);
    api.getTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValue(BACK);
    api.getRefundableTenders.mockRejectedValue(lost());
    press(el, "check");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-back]"))).toContain("€6.05 refunded"),
    );
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(status(el)).toBe("");
  });

  describe("once the card company answered and what is back cannot be read again", () => {
    const pendingLine = (el: TillGiveBackUnderWay) =>
      text(root(el).querySelector("[data-pending]"));
    const unread = (el: TillGiveBackUnderWay) => text(root(el).querySelector("[data-unread]"));
    const waits = (amount: string) => t("give_back.pending").replace("{amount}", amount);
    const ROWS = [CASH_ROW, { ...CARD_ROW, pendingRefundId: "refund-1" }];
    /** Presses Check again, which answers `answers`, and after which nothing can be read. */
    async function checkUnread(
      api: Api,
      answers: TenderRefundView[],
      correction = WAITING,
      rows: RefundableTender[] = ROWS,
      earlier: EarlierPress | null = null,
    ) {
      const { el } = await mount(correction, api);
      el.earlier = earlier;
      for (const answer of answers) api.retryTenderRefund.mockResolvedValueOnce(answer);
      api.getInvoiceCorrection.mockResolvedValueOnce(correction).mockRejectedValue(lost());
      api.getRefundableTenders.mockResolvedValueOnce(rows).mockRejectedValue(lost());
      press(el, "check");
      await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      return el;
    }

    it("says the money is back and that the rest could not be read, not that it waits, until it is read", async () => {
      const api = waitingApi();
      const el = await checkUnread(api, [settled()]);
      expect(pendingLine(el)).toBe("");
      expect(unread(el)).toBe(
        `${t("give_back.done_card").replace("{amount}", "€6.05").replace("{card}", "··0042")} ${t("tender_refund.read_failed")}`,
      );
      expect(bottom(el)).toBe("");
      press(el, "check");
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.read_failed")));
      expect(pendingLine(el)).toBe("");
      api.getInvoiceCorrection.mockResolvedValue(BACK);
      api.getRefundableTenders.mockResolvedValue(TENDERS);
      press(el, "check");
      await vi.waitFor(() =>
        expect(text(root(el).querySelector("[data-back]"))).toContain("€6.05 refunded"),
      );
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      expect(unread(el)).toBe("");
      expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    });

    it("does not say it could not be read while it is being read", async () => {
      const api = waitingApi();
      const { el } = await mount(WAITING, api);
      api.retryTenderRefund.mockResolvedValueOnce(settled());
      const read = deferred<InvoiceCorrectionView>();
      api.getInvoiceCorrection
        .mockResolvedValueOnce(WAITING)
        .mockImplementationOnce(() => read.promise);
      press(el, "check");
      await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(2));
      await el.updateComplete;
      expect(pendingLine(el)).toBe("");
      expect(unread(el)).toBe("");
      read.reject(lost());
      await vi.waitFor(() => expect(unread(el)).toContain(t("tender_refund.read_failed")));
    });

    it("says the refund was not made and that the rest could not be read, not that it waits", async () => {
      const el = await checkUnread(waitingApi(), [settled({ state: "failed" })]);
      expect(pendingLine(el)).toBe("");
      expect(bottom(el)).toBe(t("give_back.uw_card_failed"));
      expect(unread(el)).toBe(`${t("tender_refund.failed")} ${t("tender_refund.read_failed")}`);
    });

    it("still says the refund was not made once a second Check again cannot read either", async () => {
      const el = await checkUnread(waitingApi(), [settled({ state: "failed" })]);
      press(el, "check");
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.read_failed")));
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      expect(unread(el)).toContain(t("tender_refund.failed"));
    });

    it("offers Cancel this refund once the refund was not made, with all of it left and nothing refunded", async () => {
      const el = await checkUnread(waitingApi(), [settled({ state: "failed" })]);
      expect(shown(el, "cancel")).toBe(true);
      expect(text(root(el).querySelector("[data-back]"))).toBe("€0.00 refunded so far, of €6.05.");
      expect(refundLabel(el)).toBe("Refund €6.05");
      expect(pendingLine(el)).toBe("");
    });

    it.each([
      ["completed", [], "€5.00", "€9.00", "€4.00"],
      ["completed", ["1.00"], "€6.00", "€10.00", "€4.00"],
      ["failed", [], "€3.00", "€9.00", "€6.00"],
    ] as const)(
      "counts a %s refund as refunded only if it was made, after an earlier %j",
      async (state, given, back, gross, left) => {
        const el = await checkUnread(
          waitingApi(),
          [settled({ state, appliedAmount: "2.00" })],
          {
            ...WAITING,
            gross: "9.00",
            moneyBack: "3.00",
            pending: "2.00",
            left: "4.00",
            legs: [
              leg({ id: "refund-0", state: "completed", appliedAmount: "3.00" }),
              leg({ appliedAmount: "2.00" }),
            ],
          },
          ROWS,
          {
            given: given.map((amount) => ({ amount, way: "card" })),
            cash: "0.00",
            foot: {},
          },
        );
        expect(text(root(el).querySelector("[data-back]"))).toBe(
          `${back} refunded so far, of ${gross}.`,
        );
        expect(root(el).querySelector("[data-left]")).toBeNull();
        expect(refundLabel(el)).toBe(`Refund ${left}`);
        expect(pendingLine(el)).toBe("");
      },
    );

    it("says only what another refund not answered yet still waits for", async () => {
      const two: InvoiceCorrectionView = {
        ...WAITING,
        legs: [
          leg({ appliedAmount: "4.00" }),
          leg({ id: "refund-2", tenderId: "card-2", appliedAmount: "2.05" }),
        ],
      };
      const el = await checkUnread(
        waitingApi(),
        [
          settled({ appliedAmount: "4.00" }),
          settled({
            id: "refund-2",
            tenderId: "card-2",
            appliedAmount: "2.05",
            state: "pending",
          }),
        ],
        two,
        [...ROWS, { ...CARD_ROW, tenderId: "card-2", pendingRefundId: "refund-2" }],
      );
      expect(text(root(el).querySelector("[data-back]"))).toContain("€4.00 refunded");
      expect(pendingLine(el)).toBe(waits("€2.05"));
      expect(status(el)).toBe(t("give_back.pending_unanswered"));
      expect(unread(el)).toContain("€4.00");
    });

    it("says so, and not that nothing changed, when this till's own saved refund was found settled", async () => {
      const api = waitingApi();
      api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
        refundOf(saleId, request, "pending"),
      );
      const refunds = new TenderRefundSession(SCOPE, api);
      await refunds.submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "6.05",
        tipAmount: "0.00",
        reason: "Overcharged",
        invoiceCorrectionId: "correction-1",
      });
      const { el } = await mount(WAITING, api, EVERY_METHOD, refunds);
      api.getTenderRefund.mockResolvedValueOnce(settled());
      api.getInvoiceCorrection.mockRejectedValue(lost());
      api.getRefundableTenders.mockRejectedValue(lost());
      press(el, "check");
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      expect(pendingLine(el)).toBe("");
      expect(unread(el)).toContain("€6.05 is refunded to card");
    });

    it("keeps saying it waits while nothing was answered, though the payments were never read", async () => {
      const api = waitingApi();
      api.getRefundableTenders.mockRejectedValue(lost());
      const { el } = await mount(WAITING, api);
      press(el, "check");
      await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(idle(el)).toBe(true));
      expect(pendingLine(el)).toBe(waits("€6.05"));
      expect(unread(el)).toBe("");
      expect(api.retryTenderRefund).not.toHaveBeenCalled();
    });
  });

  it("still says the card company has not answered about another refund it has not settled", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockReset().mockResolvedValue([
      { ...CARD_ROW, pendingRefundId: "refund-1" },
      { ...CARD_ROW, tenderId: "card-2", pendingRefundId: "refund-2" },
    ]);
    const { el } = await mount(WAITING, api);
    api.retryTenderRefund
      .mockResolvedValueOnce(settled())
      .mockResolvedValueOnce(settled({ id: "refund-2", tenderId: "card-2", state: "pending" }));
    press(el, "check");
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(api.retryTenderRefund).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["lost", () => lost(), "give_back.uw_unknown"],
    ["refused on a full disk", () => refused("storage.disk_full"), "storage.disk_full"],
    [
      "refused as the box's time is not confirmed",
      () => refused("clock.unconfirmed"),
      "clock.unconfirmed",
    ],
  ] as const)(
    "says so when the asking is %s, and asks about the same refund again at the next press",
    async (_what, error, said) => {
      const api = waitingApi();
      api.retryTenderRefund.mockRejectedValueOnce(error());
      const { el } = await mount(WAITING, api);
      press(el, "check");
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(said === "give_back.uw_unknown" ? t(said) : codeMessage(said)),
      );
      expect(idle(el)).toBe(true);
      press(el, "check");
      await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
      expect(bottom(el)).toBe("");
      expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1", "refund-1"]);
    },
  );

  it("says the receipt could not be read when nothing was asked, also after an asking was lost", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    api.retryTenderRefund.mockRejectedValueOnce(lost());
    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
    api.getInvoiceCorrection.mockRejectedValueOnce(lost());
    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.read_failed")));
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
  });

  it("asks an approver when the person signed in may not, then asks with their PIN", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(notPermitted());
    const { el } = await mount(WAITING, api);
    press(el, "check");
    const pin = await pinDialog(el);
    expect(api.listApprovers).toHaveBeenCalledWith("sale.refund", expect.anything());
    api.retryTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(BACK);
    signIn(pin);
    await vi.waitFor(() => expect(shown(el, "finish")).toBe(true));
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(api.retryTenderRefund.mock.calls).toEqual([
      ["refund-1", undefined],
      ["refund-1", MANAGER],
    ]);
  });

  it("tells the till the sign-in ended when the asking is refused for it", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(refused("session.required"));
    const { el } = await mount(WAITING, api);
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);
    press(el, "check");
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
  });

  it("asks once when pressed twice, and is busy until that is answered", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    const busy = vi.fn();
    el.addEventListener("give-back-busy", (event) => busy(busyAndHeld(event)));
    const answer = deferred<TenderRefundView>();
    api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
    press(el, "check");
    press(el, "check");
    await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
    await el.updateComplete;
    press(el, "check");
    expect(busy).toHaveBeenLastCalledWith({ busy: true, held: true });
    answer.resolve(settled({ state: "pending" }));
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(busy).toHaveBeenLastCalledWith({ busy: false, held: true });
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
  });

  it("asks nothing when the view is taken away while what is back is read", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api);
    const read = deferred<InvoiceCorrectionView>();
    api.getInvoiceCorrection.mockImplementationOnce(() => read.promise);
    press(el, "check");
    await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalledOnce());
    el.remove();
    read.resolve(WAITING);
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
  });

  it("asks about no further refund when the view is taken away while one is asked about", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CARD_ROW, pendingRefundId: "refund-1" },
      { ...CARD_ROW, tenderId: "card-2", pendingRefundId: "refund-2" },
    ]);
    const { el } = await mount(WAITING, api);
    const answer = deferred<TenderRefundView>();
    api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
    press(el, "check");
    await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
    el.remove();
    answer.resolve(settled());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1"]);
  });

  it("tells the till the sign-in ended when that refuses a later refund, though one was answered", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CARD_ROW, pendingRefundId: "refund-1" },
      { ...CARD_ROW, tenderId: "card-2", pendingRefundId: "refund-2" },
    ]);
    api.retryTenderRefund
      .mockResolvedValueOnce(settled())
      .mockRejectedValueOnce(refused("session.not_open"));
    const { el } = await mount(WAITING, api);
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);
    press(el, "check");
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
  });

  it("asks nothing for a card this device's profile does not take, and says it still waits", async () => {
    const api = waitingApi();
    const { el } = await mount(WAITING, api, ["take-cash"]);
    const busy = vi.fn();
    el.addEventListener("give-back-busy", (event) => busy(busyAndHeld(event)));
    press(el, "check");
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(busy).toHaveBeenLastCalledWith({ busy: false, held: true });
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
  });

  it("keeps Send again for a card's part with no answer when another refund is answered", async () => {
    const api = waitingApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const refunds = new TenderRefundSession(SCOPE, api);
    await refunds
      .submit("sale-1", {
        tenderId: "card-2",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Overcharged",
        invoiceCorrectionId: "correction-1",
      })
      .catch(() => {});
    const { el } = await mount(WAITING, api, EVERY_METHOD, refunds);
    api.retryTenderRefund.mockResolvedValueOnce(settled());
    api.getInvoiceCorrection.mockResolvedValueOnce(WAITING).mockResolvedValue(BACK);
    press(el, "check");
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-back]"))).toContain("€6.05 refunded"),
    );
    expect(foot(el).querySelector("[data-send-again]")).not.toBeNull();
    expect(refunds.read("sale-1")?.refundId).toBeNull();
  });
});

describe("what still works when a read fails", () => {
  it("keeps offering the card when the payments cannot be read again after some cash is given", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: { ...OPEN, moneyBack: "3.00", left: "3.05" },
      refunds: [],
      replayed: false,
    } as never);
    const { el } = await mount(OPEN, api);
    api.getRefundableTenders.mockRejectedValue(lost());
    const reads = api.getRefundableTenders.mock.calls.length;

    press(el, "cash");
    await vi.waitFor(() => expect(api.getRefundableTenders).toHaveBeenCalledTimes(reads + 1));
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-cash-given]"))).toBe(
        t("give_back.uw_cash_given").replace("{amount}", "€6.05"),
      ),
    );
    expect(offered(el, "card")).toBe("Card ending 0042 up to €3.05");
    expect(bottom(el)).toBe("");
  });

  it("offers the cash still left when the saved cash request cannot be read", async () => {
    const other = new InvoiceCorrectionSession(SCOPE, {
      giveInvoiceCorrectionCash: () => Promise.reject(lost()),
    });
    await other.giveCash("correction-1", { amount: "2.00" }).catch(() => {});
    const saved = await mount();
    expect(refundLabel(saved.el)).toBe("Refund €2.00");
    expect(root(saved.el).querySelector("[data-left]")).toBeNull();
    saved.el.remove();

    const key = Object.keys(localStorage).find((k) => k.includes("invoice-correction-cash"))!;
    localStorage.setItem(key, "{not json");
    const { el } = await mount();

    expect(refundLabel(el)).toBe("Refund €6.05");
  });

  it("shows why the people who may sign in could not be read, offering no sign-in", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    api.listApprovers.mockRejectedValueOnce(refused("sale.correction_unsupported"));
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("sale.correction_unsupported")));
    expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
  });

  it("gives up reading the people who may sign in at the time limit, offering no sign-in", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    api.listApprovers.mockImplementationOnce(
      (_permission, options) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const { el } = await mount(OPEN, api);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      press(el, "cash");
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.listApprovers).toHaveBeenCalledOnce();
      expect(idle(el)).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;

      expect(idle(el)).toBe(true);
      expect(bottom(el)).toBe(t("give_back.uw_approvers_failed"));
      expect(root(el).querySelector("till-supervisor-override-dialog")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what holds back the full-disk screen", () => {
  /** The latest `give-back-busy`, the first of which comes before `mount` returns. */
  function listening() {
    const seen = vi.fn<(detail: { busy: boolean; held: boolean }) => void>();
    const listen = (event: Event) => seen(busyAndHeld(event));
    document.addEventListener("give-back-busy", listen);
    onTestFinished(() => document.removeEventListener("give-back-busy", listen));
    return () => seen.mock.lastCall?.[0];
  }
  const answered = { busy: false, held: true };

  it("is nothing before a step, and again once Check again found nothing new", async () => {
    const latest = listening();
    const api = fakeApi();
    const { el } = await mount(OPEN, api);
    expect(latest()).toEqual({ busy: false, held: false });
    const read = deferred<InvoiceCorrectionView>();
    api.getInvoiceCorrection.mockImplementationOnce(() => read.promise);
    press(el, "check");
    await el.updateComplete;
    expect(latest()).toEqual({ busy: true, held: true });
    read.resolve(OPEN);
    await vi.waitFor(() => expect(latest()).toEqual({ busy: false, held: false }));
  });

  it("is a refusal, until the next step is pressed", async () => {
    const latest = listening();
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(refused("invoice_correction.money_short"));
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).not.toBe(""));
    expect(latest()).toEqual(answered);
    press(el, "check");
    await vi.waitFor(() => expect(latest()).toEqual({ busy: false, held: false }));
  });

  it("is a step waiting for its approver", async () => {
    const latest = listening();
    const api = fakeApi();
    api.fileInvoiceCorrection.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.rectify" }),
    );
    const { el } = await mount(FILING, api);
    press(el, "stop");
    await pinDialog(el);
    expect(latest()).toEqual(answered);
  });

  it("is a card's part with no answer, also from an earlier visit", async () => {
    const latest = listening();
    const api = fakeApi();
    api.refundTransaction.mockRejectedValueOnce(lost());
    const first = await mount(OPEN, api);
    press(first.el, "card");
    await vi.waitFor(() =>
      expect(foot(first.el).querySelector("[data-send-again]")).not.toBeNull(),
    );
    expect(latest()).toEqual(answered);
    first.el.remove();
    await mount(OPEN, api);
    expect(latest()).toEqual(answered);
  });

  it("is the cash to hand over", async () => {
    const latest = listening();
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: { ...OPEN, moneyBack: "5.00", left: "1.05" },
      refunds: [],
      replayed: false,
    } as never);
    const { el } = await mount(OPEN, api);
    press(el, "cash");
    await vi.waitFor(() => expect(root(el).querySelector("[data-cash-given]")).not.toBeNull());
    expect(latest()).toEqual(answered);
  });

  it("is the card company's answer to a card's part", async () => {
    const latest = listening();
    const api = fakeApi();
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      refundOf(saleId, request, "pending"),
    );
    api.getInvoiceCorrection.mockResolvedValue(CARD_WAITING);
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-pending]")).not.toBeNull());
    expect(bottom(el)).toBe("");
    expect(latest()).toEqual(answered);
  });

  it("is how it ended", async () => {
    const latest = listening();
    const { el } = await mount(FILING);
    press(el, "stop");
    await vi.waitFor(() => expect(outcome(el)).not.toBe(""));
    expect(latest()).toEqual(answered);
  });
});

it("closing ends nothing by itself", async () => {
  const { el, api, close } = await mount();
  foot(el).querySelector<HTMLElement>("[data-close]")!.click();
  expect(close).toHaveBeenCalledOnce();
  expect(api.closeInvoiceCorrection).not.toHaveBeenCalled();
  expect(api.fileInvoiceCorrection).not.toHaveBeenCalled();
});

it("words its steps in Spanish from the Spanish strings", async () => {
  setLocale("es-ES");
  const filing = await mount(FILING);
  expect(text(root(filing.el).querySelector("[data-choice=stop]"))).toBe(es["give_back.uw_stop"]);
  const fresh = await mount();
  expect(text(root(fresh.el).querySelector("[data-choice=cancel]"))).toBe(
    es["give_back.uw_cancel"],
  );
  expect(offered(fresh.el, "card")).toBe(
    es["bill_refund.card_digits"].replace("{last4}", "0042") +
      " " +
      es["give_back.method_limit"].replace("{amount}", formatMoney("6.05", currentLocale())),
  );
});

describe("the end screen says how the corrective full invoice went", () => {
  const ALL_BACK = { ...OPEN, moneyBack: "6.05", left: "0.00" };
  const lines = (el: TillGiveBackUnderWay) =>
    [
      [...root(el).querySelector("wt-amount-block")!.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
      )!,
      ...root(el).querySelectorAll("[data-outcome] p"),
    ].map((node) => text(node));
  /** Finish on a correction whose money is all back, the box answering `corrective`. */
  async function finished(corrective?: SentCorrective) {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockResolvedValue({
      ...ALL_BACK,
      state: "filed",
      correctiveSaleId: "corrective-1",
      ...(corrective === undefined ? {} : { corrective }),
    });
    const { el } = await mount(
      { ...ALL_BACK, fileNow: { gross: "6.05", vatBreakdown: SPLIT } },
      api,
    );
    press(el, "finish");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    return el;
  }
  /** The last cash given back files the correction, the box answering `corrective`. */
  async function cashed(corrective: SentCorrective) {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: { ...ALL_BACK, state: "filed", correctiveSaleId: "corrective-1", corrective },
      refunds: [],
      replayed: false,
    });
    const { el } = await mount(OPEN, api);
    press(el, "cash");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    return el;
  }
  const finishedWords = () => t("give_back.refunded_any").replace("{amount}", "€6.05");

  it("after Finish, says it is printing, for whom and its own amount", async () => {
    const el = await finished(sentCorrective({ medium: "a4", printerName: "Office" }));
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
    ]);
  });

  it("after the last cash, says it is being emailed, then that it has been emailed", async () => {
    const queued = await cashed(sentCorrective({ invoiceRecipientEmail: "ana@example.com" }));
    expect(lines(queued)).toContain(
      "The invoice correction for Acme SL (−\u2060€4.50) is being emailed to ana@example.com.",
    );
    expect(lines(queued)).not.toContain(en["give_back.print_later_invoice"]);
    cleanupWidgets();
    localStorage.clear();
    const sent = await cashed(
      sentCorrective({ status: "sent", invoiceRecipientEmail: "ana@example.com" }),
    );
    expect(lines(sent)).toContain(
      "The invoice correction for Acme SL (−\u2060€4.50) has been emailed to ana@example.com.",
    );
  });

  it("says it is in Bills when nothing was sent", async () => {
    const el = await finished(sentCorrective(null));
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      en["give_back.print_later_invoice"],
    ]);
  });

  it("says it is printing on the receipt printer, not A4, when the box says so", async () => {
    const el = await finished({
      ...sentCorrective({ medium: "receipt" }),
      printedOnReceiptNotA4: true,
    });
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
      en["give_back.printing_on_receipt_not_a4"],
    ]);
  });

  it.each(["queued", "sending"] as const)(
    "names the office printer and that it is out of paper, as Bills does, while the box reports the %s A4 job out of paper",
    async (status) => {
      const el = await finished(
        sentCorrective({ medium: "a4", status, printerHold: "paper_out", printerName: "Office" }),
      );
      expect(lines(el)).toEqual([
        finishedWords(),
        "Invoice correction R/7",
        "The invoice correction for Acme SL (−\u2060€4.50) is waiting at the office printer.",
        "Office is out of paper.",
      ]);
    },
  );

  it("names the reason the office printer holds the job, as Bills does", async () => {
    const el = await finished(
      sentCorrective({
        medium: "a4",
        status: "sending",
        printerHold: "paper_jam",
        printerName: "Office",
      }),
    );
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) is waiting at the office printer.",
      "Waiting at Office (paper jam). It will print when ready.",
    ]);
  });

  it("adds no hold line when the answer names no office printer", async () => {
    const el = await finished(
      sentCorrective({ medium: "a4", status: "sending", printerHold: "paper_out" }),
    );
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) is waiting at the office printer.",
    ]);
  });

  it("after Finish, says it has been printed once its print completed", async () => {
    const el = await finished(sentCorrective({ medium: "a4", status: "sent" }));
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) has been printed.",
    ]);
  });

  it("says it was printed on the receipt printer, not A4, once that job completed", async () => {
    const el = await finished({
      ...sentCorrective({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
    });
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      "The invoice correction for Acme SL (−\u2060€4.50) has been printed.",
      "The invoice correction was printed on the receipt printer, instead of A4.",
    ]);
  });

  it("says only that it is in Bills when the receipt printer's job failed", async () => {
    const el = await finished({
      ...sentCorrective({ medium: "receipt", status: "failed" }),
      printedOnReceiptNotA4: true,
    });
    expect(lines(el)).toEqual([
      finishedWords(),
      "Invoice correction R/7",
      en["give_back.print_later_invoice"],
    ]);
  });

  it("names a filed corrective that cancelled the invoice a cancellation invoice in every line", async () => {
    const cancelled = (delivery: Parameters<typeof sentCorrective>[0]) => ({
      ...sentCorrective(delivery),
      cancellation: true as const,
    });
    const nothingSent = await finished(cancelled(null));
    expect(lines(nothingSent)).toEqual([
      finishedWords(),
      "Cancellation invoice R/7",
      "Cancellation invoice: available in Bills.",
    ]);
    cleanupWidgets();
    localStorage.clear();
    const printing = await finished({
      ...cancelled({ medium: "receipt" }),
      printedOnReceiptNotA4: true,
    });
    expect(lines(printing)).toEqual([
      finishedWords(),
      "Cancellation invoice R/7",
      "The cancellation invoice for Acme SL (−\u2060€4.50) is printing.",
      "The cancellation invoice is printing on the receipt printer, instead of A4.",
    ]);
    cleanupWidgets();
    localStorage.clear();
    const emailed = await cashed(
      cancelled({ status: "sent", invoiceRecipientEmail: "ana@example.com" }),
    );
    expect(lines(emailed)).toContain(
      "The cancellation invoice for Acme SL (−\u2060€4.50) has been emailed to ana@example.com.",
    );
    expect(lines(emailed).join(" ")).not.toContain("invoice correction");
  });

  it("in Spanish, names a filed corrective that cancelled the invoice a cancellation invoice", async () => {
    setLocale("es-ES");
    const said = (key: keyof typeof en) =>
      es[key].replace("{customer}", "Acme SL").replace("{amount}", "−4,50 €").replace(/\s+/g, " ");
    const nothingSent = await finished({ ...sentCorrective(null), cancellation: true });
    expect(lines(nothingSent)).toContain(es["give_back.print_later_cancellation_invoice"]);
    cleanupWidgets();
    localStorage.clear();
    const printed = await finished({
      ...sentCorrective({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
      cancellation: true,
    });
    expect(lines(printed)).toEqual(
      expect.arrayContaining([
        said("give_back.cancellation_done_printed"),
        said("give_back.cancellation_printed_on_receipt_not_a4"),
      ]),
    );
  });

  it("says only what went back when the box names no corrective full invoice", async () => {
    const el = await finished();
    expect(lines(el)).toEqual([finishedWords()]);
  });

  it("in Spanish, says each way in Spanish", async () => {
    setLocale("es-ES");
    const money = "−4,50 €";
    const said = (key: keyof typeof en, email = "") =>
      es[key]
        .replace("{customer}", "Acme SL")
        .replace("{amount}", money)
        .replace("{email}", email)
        .replace(/\s+/g, " ");
    const printing = await finished(sentCorrective({ medium: "a4" }));
    expect(lines(printing)).toContain(said("give_back.corrective_done_printing"));
    cleanupWidgets();
    localStorage.clear();
    const held = await finished(
      sentCorrective({ medium: "a4", printerHold: "paper_out", printerName: "Office" }),
    );
    expect(lines(held)).toEqual(
      expect.arrayContaining([
        said("give_back.corrective_done_held"),
        es["invoice.office_paper_out"].replace("{printer}", "Office"),
      ]),
    );
    cleanupWidgets();
    localStorage.clear();
    const emailed = await cashed(
      sentCorrective({ status: "sent", invoiceRecipientEmail: "ana@example.com" }),
    );
    expect(lines(emailed)).toContain(said("give_back.corrective_done_emailed", "ana@example.com"));
    cleanupWidgets();
    localStorage.clear();
    const nothingSent = await finished(sentCorrective(null));
    expect(lines(nothingSent)).toContain(said("give_back.print_later_invoice"));
    cleanupWidgets();
    localStorage.clear();
    const printed = await finished({
      ...sentCorrective({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
    });
    expect(lines(printed)).toEqual(
      expect.arrayContaining([
        said("give_back.corrective_done_printed"),
        said("give_back.printed_on_receipt_not_a4"),
      ]),
    );
  });
});

describe("the end screen says when a filed correction's receipt did not print", () => {
  const BAR = equipmentItem("p1", "Bar printer");
  const READY = roleOf("receipt", BAR, [BAR]);
  const UNASSIGNED = roleOf("receipt", null, [BAR]);
  const ALL_BACK = { ...OPEN, moneyBack: "6.05", left: "0.00" };
  const FILED = { ...ALL_BACK, state: "filed" as const, correctiveSaleId: "corrective-1" };
  const NOT_QUEUED_HERE: CorrectionReceiptPrint = { status: "not_queued", thisDevice: true };
  const PRINTED_BY_CARD = {
    ...FILED,
    legs: [refundOf("sale-1", CARD_ASK)],
    receiptPrint: NOT_QUEUED_HERE,
  };
  const PRINT_QUEUED: CorrectionReceiptPrint = { status: "queued", thisDevice: true };
  const PRINT_FAILED: CorrectionReceiptPrint = { status: "failed", thisDevice: true };
  /** Finish on a correction whose money is all back, the box answering `answer`, on a device whose
   * receipt printer read `receiptPrinter`. */
  async function finished(
    receiptPrinter: RoleEquipment | undefined,
    answer: Partial<InvoiceCorrectionView> = {},
    fullInvoice = false,
  ) {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockResolvedValue({ ...FILED, ...answer });
    const { el } = await mount(
      { ...ALL_BACK, fileNow: { gross: "6.05", vatBreakdown: SPLIT } },
      api,
      EVERY_METHOD,
      undefined,
      { receiptPrinter, fullInvoice },
    );
    press(el, "finish");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    await el.updateComplete;
    return el;
  }
  const finishedWords = () => t("give_back.refunded_any").replace("{amount}", "€6.05");
  const NOT_ASSIGNED = "No receipt printer is assigned to this device.";
  /** The red line above the window's buttons. */
  const redLine = (el: TillGiveBackUnderWay) => {
    const row = foot(el).querySelector("wt-form-actions");
    if (row === null) return "";
    return String(row.error);
  };

  it("says no receipt printer is assigned to this device, on the red line", async () => {
    const el = await finished(UNASSIGNED, { receiptPrint: NOT_QUEUED_HERE });
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  it("says so when the last cash this window gives files the correction", async () => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: { ...FILED, receiptPrint: NOT_QUEUED_HERE },
      refunds: [],
      replayed: false,
    });
    const { el } = await mount(OPEN, api, EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    press(el, "cash");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    const cash = t("give_back.uw_cash_given").replace("{amount}", "€6.05");
    expect(outcome(el)).toBe(
      `${t("give_back.refunded_cash").replace("{amount}", "€6.05")} ${cash}`,
    );
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  /** The answer to a request that filed the correction its card refund is part of. */
  const filing = (refund: TenderRefundView): TenderRefundView => ({
    ...refund,
    filedCorrection: true,
  });

  it("says so when this window's card refund files the correction", async () => {
    const api = fakeApi();
    const { el } = await mount(OPEN, api, EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    api.refundTransaction.mockImplementationOnce(async (saleId, request) =>
      filing(refundOf(saleId, request)),
    );
    api.getInvoiceCorrection.mockResolvedValue(PRINTED_BY_CARD);
    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(api.refundTransaction).toHaveBeenCalledOnce();
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  it("says so when Check again has the box ask about a card refund, and that files the correction", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      CASH_ROW,
      { ...CARD_ROW, pendingRefundId: "refund-1" },
    ]);
    api.getInvoiceCorrection.mockResolvedValueOnce(CARD_WAITING).mockResolvedValue(PRINTED_BY_CARD);
    api.retryTenderRefund.mockResolvedValue(filing(refundOf("sale-1", CARD_ASK)));
    const { el } = await mount(CARD_WAITING, api, EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    press(el, "check");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1"]);
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  it("says no receipt printer is available to a device that may not print receipts", async () => {
    const el = await finished(NO_RECEIPT_PRINTER, { receiptPrint: NOT_QUEUED_HERE });
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe("No receipt printer is available to this device.");
  });

  it("says nothing of a printer when one is ready", async () => {
    const el = await finished(READY);
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe("");
  });

  it("says nothing of a receipt printer for a full invoice's invoice correction", async () => {
    const window = await finished(UNASSIGNED, {}, true);
    expect(outcome(window)).toBe(finishedWords());
    expect(redLine(window)).toBe("");
    cleanupWidgets();
    localStorage.clear();
    const answered = await finished(UNASSIGNED, { corrective: sentCorrective(null) });
    expect(outcome(answered)).toContain(en["give_back.print_later_invoice"]);
    expect(outcome(answered)).not.toContain("printer");
    expect(redLine(answered)).toBe("");
  });

  it("says nothing of a printer when the correction is cancelled or closes unrecorded", async () => {
    const cancelled = await mount(OPEN, fakeApi(), EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    press(cancelled.el, "cancel");
    await vi.waitFor(() => expect(outcome(cancelled.el)).toBe(t("give_back.nothing_refunded")));
    expect(redLine(cancelled.el)).toBe("");
    cleanupWidgets();
    localStorage.clear();
    const api = fakeApi();
    const closable = {
      ...OPEN,
      moneyBack: "2.00",
      fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
    };
    api.getInvoiceCorrection.mockResolvedValue(closable);
    api.closeInvoiceCorrection.mockResolvedValue({ ...OPEN, state: "closed", moneyBack: "2.00" });
    const closes = await mount(closable, api, EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    press(closes.el, "finish");
    await vi.waitFor(() =>
      expect(outcome(closes.el)).toBe(
        `${t("give_back.refunded_any").replace("{amount}", "€2.00")} ${t("give_back.not_recorded")}`,
      ),
    );
    expect(redLine(closes.el)).toBe("");
  });

  it("keeps saying nothing of a printer when the printer it had goes afterwards", async () => {
    const el = await finished(READY);
    el.receiptPrinter = UNASSIGNED;
    await el.updateComplete;
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe("");
  });

  it("keeps saying no receipt printer is assigned when one is assigned afterwards", async () => {
    const el = await finished(UNASSIGNED, { receiptPrint: NOT_QUEUED_HERE });
    el.receiptPrinter = READY;
    await el.updateComplete;
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  it("takes the first printer read after filing when none was read yet, then keeps it", async () => {
    const el = await finished(undefined, { receiptPrint: NOT_QUEUED_HERE });
    expect(outcome(el)).toBe(finishedWords());
    el.receiptPrinter = UNASSIGNED;
    await el.updateComplete;
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
    el.receiptPrinter = READY;
    await el.updateComplete;
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(NOT_ASSIGNED);
  });

  const COULD_NOT_PRINT = "Receipt could not print";

  it("says the receipt could not print when the box queued nothing though the printer is ready", async () => {
    const el = await finished(READY, { receiptPrint: NOT_QUEUED_HERE });
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(COULD_NOT_PRINT);
  });

  it("says the receipt could not print when its job failed", async () => {
    const el = await finished(UNASSIGNED, { receiptPrint: PRINT_FAILED });
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(COULD_NOT_PRINT);
  });

  it("says the receipt could not print after Check again reads a lost Finish's correction", async () => {
    const api = fakeApi();
    api.fileInvoiceCorrection.mockRejectedValueOnce(lost());
    const { el } = await mount(
      { ...ALL_BACK, fileNow: { gross: "6.05", vatBreakdown: SPLIT } },
      api,
      EVERY_METHOD,
      undefined,
      { receiptPrinter: READY },
    );
    press(el, "finish");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown_end")));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    api.getInvoiceCorrection.mockResolvedValue({ ...FILED, receiptPrint: NOT_QUEUED_HERE });
    press(el, "check");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(COULD_NOT_PRINT);
  });

  it("says the receipt could not print, not this till's printer, on a correction another till finished", async () => {
    const api = fakeApi();
    const { el } = await mount(OPEN, api, EVERY_METHOD, undefined, {
      receiptPrinter: UNASSIGNED,
    });
    api.getInvoiceCorrection.mockResolvedValue({
      ...FILED,
      receiptPrint: { status: "not_queued", thisDevice: false },
    });
    press(el, "check");
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe(COULD_NOT_PRINT);
  });

  it("says nothing of a printer when the box's answer carries no receipt print", async () => {
    const el = await finished(UNASSIGNED);
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe("");
  });

  it("says nothing of a printer when the box queued the receipt although settings show a fault", async () => {
    const el = await finished(UNASSIGNED, { receiptPrint: PRINT_QUEUED });
    expect(outcome(el)).toBe(finishedWords());
    expect(redLine(el)).toBe("");
  });
});

describe("a deposit's card the ticket took off", () => {
  /** €5.50 left after the ticket's own cash, and the €22.00 deposit S/90 paid by reader card. */
  const LEFT = { ...OPEN, gross: "55.00", moneyBack: "49.50", left: "5.50" };
  const DEPOSIT_ROW: RefundableTender = {
    tenderId: "deposit-card",
    method: "card",
    last4: "0077",
    appliedRemaining: "22.00",
    tipRemaining: "0.00",
    pendingRefundId: null,
    manual: false,
    saleId: "deposit-sale",
    waiting: null,
  };
  const DEPOSIT_BACK: InvoiceCorrectionView = {
    ...LEFT,
    moneyBack: "55.00",
    left: "0.00",
    legs: [
      refundOf("deposit-sale", { ...CARD_ASK, tenderId: "deposit-card", appliedAmount: "5.50" }),
    ],
  };
  /** The box records a refund on the deposit's card against the deposit's own sale. */
  function depositApi(deposit: RefundableTender = DEPOSIT_ROW) {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "0.00" },
      deposit,
    ]);
    api.refundTransaction.mockImplementation(async (_saleId, request) =>
      refundOf("deposit-sale", request),
    );
    return api;
  }
  const saved = (saleId: string) => new TenderRefundSession(SCOPE, fakeApi()).read(saleId);

  it.each([
    ["71.50", "49.50", "22.00", "22.00"],
    ["55.00", "49.50", "5.50", "22.00"],
    ["71.50", "55.00", "16.50", "16.50"],
  ])("Cash finishes the €%s refund after €%s", async (gross, moneyBack, left, appliedRemaining) => {
    const api = depositApi({ ...DEPOSIT_ROW, appliedRemaining });
    const { el } = await mount({ ...LEFT, gross, moneyBack, left }, api);
    expect(root(el).querySelector(selector("cash"))).toMatchObject({ selected: true });
    expect(refundLabel(el)).toBe("Refund €" + left);
    expect(text(root(el))).not.toContain(t("refund_payout.no_drawer"));
    press(el, "refund");
    await vi.waitFor(() =>
      expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledWith(OPEN.id, {
        submissionId: expect.any(String),
        amount: left,
        cashInstead: true,
      }),
    );
  });

  it("explains disabled deposit Cash without a drawer and keeps Card selected", async () => {
    const { el } = await mount(LEFT, depositApi({ ...DEPOSIT_ROW, cashInsteadBlocked: true }));
    expect(root(el).querySelector(selector("cash"))).toMatchObject({ disabled: true });
    expect(text(root(el))).toContain(t("refund_payout.no_drawer"));
    expect(root(el).querySelector(selector("card"))).toMatchObject({ selected: true });
  });

  it("asks for the correction's payments, offers the deposit's card for what is left and sends its refund to the deposit's address", async () => {
    const api = depositApi();
    api.getInvoiceCorrection.mockResolvedValue(DEPOSIT_BACK);
    const { el } = await mount(LEFT, api);

    expect(api.getRefundableTenders).toHaveBeenCalledWith("sale-1", {
      invoiceCorrectionId: "correction-1",
    });
    expect(root(el).querySelector("[data-way=deposit-card]")).toMatchObject({
      label: "Card ending 0077",
    });
    expect(offered(el, "card")).toBe("Card ending 0077 up to €5.50");
    press(el, "card");
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledOnce());
    expect(api.refundTransaction.mock.calls[0]).toEqual([
      "deposit-sale",
      {
        submissionId: expect.any(String),
        tenderId: "deposit-card",
        appliedAmount: "5.50",
        tipAmount: "0.00",
        reason: "Overcharged",
        manualConfirmed: false,
        invoiceCorrectionId: "correction-1",
      },
    ]);
    await vi.waitFor(() => expect(text(root(el).querySelector("[data-left]"))).toContain("€0.00"));
    expect(bottom(el)).toBe("");
    expect([saved("sale-1"), saved("deposit-sale")]).toEqual([null, null]);
  });

  it("takes the deposit's hand-keyed card through the terminal step and an approver's PIN", async () => {
    const api = depositApi({ ...DEPOSIT_ROW, manual: true, last4: null });
    api.refundTransaction.mockRejectedValueOnce(
      refused("authorization.not_permitted", { permission: "sale.refund" }),
    );
    const { el } = await mount(LEFT, api);

    press(el, "card");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    root(el)
      .querySelector("wt-switch[name=terminal-done]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await el.updateComplete;
    foot(el).querySelector<HTMLElement>("[data-record]")!.click();
    signIn(await pinDialog(el));
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
    expect(api.refundTransaction.mock.calls[1]).toEqual([
      "deposit-sale",
      expect.objectContaining({
        tenderId: "deposit-card",
        appliedAmount: "5.50",
        manualConfirmed: true,
        invoiceCorrectionId: "correction-1",
        override: MANAGER,
      }),
    ]);
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).toBeNull());
    expect(bottom(el)).toBe("");
  });

  it("shows the deposit's card waiting, with what the ticket's own payments hold, and sends nothing", async () => {
    const reason = { code: "invoice_correction.own_money_left", params: { money: "49.50" } };
    const api = depositApi({ ...DEPOSIT_ROW, waiting: reason });
    const { el } = await mount({ ...LEFT, moneyBack: "0.00", left: "55.00" }, api);

    const card = root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector("card"))!;
    expect(card.disabled).toBe(true);
    expect(hint(el, "card")).toBe(
      `The bill's own payments still hold ${formatMoney("49.50", "en")}.`,
    );
    expect(shown(el, "cash-for-card")).toBe(false);
    card.click();
    await el.updateComplete;
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("after a restart, settles the deposit's card refund that waited for the card company on Check again", async () => {
    const first = depositApi();
    first.refundTransaction.mockImplementationOnce(async (_saleId, request) =>
      refundOf("deposit-sale", request, "pending"),
    );
    const { el } = await mount(LEFT, first);
    press(el, "card");
    await vi.waitFor(() => expect(first.refundTransaction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(bottom(el)).toBe("");
    expect(saved("sale-1")).toMatchObject({ refundId: "refund-1", paidOn: "deposit-sale" });
    cleanupWidgets();

    const api = depositApi({ ...DEPOSIT_ROW, pendingRefundId: "refund-1" });
    api.getTenderRefund.mockImplementation(async () =>
      refundOf("deposit-sale", first.refundTransaction.mock.calls[0]![1]),
    );
    api.retryTenderRefund.mockImplementation(async () =>
      refundOf("deposit-sale", first.refundTransaction.mock.calls[0]![1]),
    );
    api.getInvoiceCorrection.mockResolvedValue(DEPOSIT_BACK);
    const restarted = (await mount(LEFT, api)).el;

    press(restarted, "check");
    await vi.waitFor(() =>
      expect(text(root(restarted).querySelector("[data-left]"))).toContain("€0.00"),
    );
    expect(api.getTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1");
    expect(api.refundTransaction).not.toHaveBeenCalled();
    expect(bottom(restarted)).toBe("");
    expect(saved("sale-1")).toBeNull();
  });

  it("after a restart, sends the deposit's card refund whose answer was lost again to the deposit's address, under the same submission id", async () => {
    const first = depositApi();
    first.refundTransaction.mockRejectedValueOnce(lost());
    const { el } = await mount(LEFT, first);
    press(el, "card");
    await vi.waitFor(() => expect(first.refundTransaction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(saved("sale-1")).toMatchObject({ refundId: null, paidOn: "deposit-sale" });
    cleanupWidgets();

    const api = depositApi();
    api.getInvoiceCorrection.mockResolvedValue(DEPOSIT_BACK);
    const restarted = (await mount(LEFT, api)).el;
    foot(restarted).querySelector<HTMLElement>("[data-send-again]")!.click();

    await vi.waitFor(() =>
      expect(text(root(restarted).querySelector("[data-left]"))).toContain("€0.00"),
    );
    expect(api.refundTransaction.mock.calls).toEqual([
      ["deposit-sale", first.refundTransaction.mock.calls[0]![1]],
    ]);
    expect(saved("sale-1")).toBeNull();
  });
});

describe("a deposit's cash the ticket took off", () => {
  const DEPOSIT_CASH: RefundableTender = {
    ...CASH_ROW,
    tenderId: "deposit-cash",
    appliedRemaining: "22.00",
    saleId: "deposit-sale",
    waiting: null,
  };
  const button = (el: TillGiveBackUnderWay, name: string) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(selector(name))!;

  it("includes the deposit's cash after the ticket's own card in one press", async () => {
    const reason = { code: "invoice_correction.own_money_left", params: { money: "39.50" } };
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "0.00" },
      { ...CARD_ROW, appliedRemaining: "39.50" },
      { ...DEPOSIT_CASH, waiting: reason },
    ]);
    const { el } = await mount({ ...OPEN, gross: "55.00", moneyBack: "10.00", left: "45.00" }, api);

    expect(offered(el, "cash")).toContain("€45.00");
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      amount: "45.00",
      cashInstead: true,
    });
  });

  it("says why the deposit waits when the ticket card has a pending refund", async () => {
    const reason = { code: "invoice_correction.own_money_left", params: { money: "39.50" } };
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CARD_ROW, appliedRemaining: "39.50", pendingRefundId: "pending" },
      { ...DEPOSIT_CASH, appliedRemaining: "2.00", waiting: reason },
      { ...DEPOSIT_CASH, tenderId: "next", saleId: "later", waiting: reason },
    ]);
    const { el } = await mount(OPEN, api);
    const cash = button(el, "cash");
    expect(offered(el, "cash")).toContain("€6.05");
    expect(cash.disabled).toBe(true);
    expect(hint(el, "cash")).toBe(
      `The bill's own payments still hold ${formatMoney("39.50", "en")}.`,
    );
    expect(shown(el, "card")).toBe(false);
    cash.click();
    await el.updateComplete;
    expect(api.giveInvoiceCorrectionCash).not.toHaveBeenCalled();
  });

  it.each([
    [
      refused("invoice_correction.own_money_left", { money: "39.50" }),
      `The bill's own payments still hold ${formatMoney("39.50", "en")}.`,
    ],
    [
      refused("invoice_correction.advance_money_left", { money: "22.00", invoiceNumber: "A/90" }),
      `The advance payment A/90, taken off first, still holds ${formatMoney("22.00", "en")}.`,
    ],
  ])("says what money the box says the cash waits for (%o)", async (refusal, said) => {
    const api = fakeApi();
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(refusal);
    const { el } = await mount(OPEN, api);

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(said));
  });

  it("gives the ticket's own cash and the deposit's in one press when the ticket holds only cash", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "10.00" },
      {
        ...DEPOSIT_CASH,
        waiting: { code: "invoice_correction.own_money_left", params: { money: "10.00" } },
      },
    ]);
    const { el } = await mount({ ...OPEN, gross: "55.00", left: "55.00" }, api);

    expect(refundLabel(el)).toBe("Refund €32.00");
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toEqual({
      submissionId: expect.any(String),
      amount: "32.00",
    });
  });

  it("after a cash answer is lost, gives that same amount again though the deposit's cash now waits", async () => {
    const api = fakeApi();
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "10.00" },
      { ...DEPOSIT_CASH, waiting: null },
    ]);
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(lost());
    const { el } = await mount({ ...OPEN, gross: "55.00", left: "55.00" }, api);

    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
    api.getRefundableTenders.mockResolvedValue([
      { ...CASH_ROW, appliedRemaining: "0.00" },
      { ...CARD_ROW, appliedRemaining: "39.50" },
      {
        ...DEPOSIT_CASH,
        waiting: { code: "invoice_correction.own_money_left", params: { money: "39.50" } },
      },
    ]);
    press(el, "check");
    await vi.waitFor(() => expect(api.getRefundableTenders).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(refundLabel(el)).toBe("Refund €32.00");
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2));
    const [first, second] = api.giveInvoiceCorrectionCash.mock.calls.map((call) => call[1]);
    expect(second).toEqual(first);
  });
});

describe("an open refund SumUp already made", () => {
  const RETURNED: InvoiceCorrectionView = { ...OPEN, returned: "6.05" };
  const SAID = "SumUp shows €6.05 already refunded.";
  const GONE: RefundableTender = { ...CARD_ROW, returned: true };
  const elsewhere = () => refused("tender.refunded_elsewhere", { money: "6.05" });
  const left = (el: TillGiveBackUnderWay) => text(root(el).querySelector("[data-left]"));
  const back = (el: TillGiveBackUnderWay) => {
    const line = root(el).querySelector("[data-back]")!;
    return line.checkVisibility() ? text(line) : "";
  };
  /** What a person sees, leaving out a line that is there but hidden. */
  const drawn = (el: TillGiveBackUnderWay) =>
    marked(el).filter((name) => name !== "back" || back(el) !== "");
  const unread = (el: TillGiveBackUnderWay) => text(root(el).querySelector("[data-unread]"));
  const cancelledOrder = async (el: TillGiveBackUnderWay, over: Partial<EarlierPress> = {}) => {
    el.earlier = { collectionCancelled: true, given: [], cash: "0.00", foot: {}, ...over };
    // The window is told of its foot again only when something it draws from changes.
    el.capabilities = [...el.capabilities];
    await el.updateComplete;
  };
  function returnedApi(correction = RETURNED, rows = [GONE]) {
    const api = fakeApi();
    api.getInvoiceCorrection.mockResolvedValue(correction);
    api.getRefundableTenders.mockResolvedValue(rows);
    api.closeInvoiceCorrection.mockResolvedValue({ ...correction, state: "discarded" });
    return api;
  }
  const failedCard = (api: Api) =>
    api.refundTransaction.mockImplementationOnce(async (saleId, request) => ({
      ...refundOf(saleId, request, "failed"),
      returned: "6.05",
    }));

  it("says so instead of what is left, and offers no way to refund it", async () => {
    const { el } = await mount(RETURNED, returnedApi());
    expect(left(el)).toBe(SAID);
    expect(drawn(el)).toEqual(["left"]);
    expect(text(root(el))).not.toContain("left to refund");
    expect(hint(el, "cancel")).toBe("Keeps what is already refunded; refunds no more.");
    expect([...foot(el).querySelectorAll("wt-button")].map(text)).toEqual(["Close"]);
  });

  it("keeps the first line of any other refund this device cannot give back", async () => {
    const { el } = await mount(OPEN, returnedApi(OPEN, []));
    expect(drawn(el)).toEqual(["back", "left"]);
    expect(left(el)).toBe("€6.05 left to refund.");
  });

  it("asks for no drawer for a card SumUp already refunded", async () => {
    const rows = [{ ...GONE, cashInsteadBlocked: true as const }];
    const { el } = await mount(RETURNED, returnedApi(RETURNED, rows));
    expect(drawn(el)).toEqual(["left"]);
  });

  it("keeps the first line when an earlier press gave money back, or some still waits", async () => {
    const { el } = await mount(RETURNED, returnedApi());
    await cancelledOrder(el, { given: [{ way: "cash", amount: "2.00" }] });
    expect(back(el)).toBe("€2.00 refunded so far, of €8.05.");
    const waiting = { ...RETURNED, gross: "7.05", pending: "1.00" };
    const { el: other } = await mount(waiting, returnedApi(waiting));
    expect(back(other)).toBe("€0.00 refunded so far, of €7.05.");
  });

  it("keeps the first line and Stop here when this box already gave some back", async () => {
    const partly: InvoiceCorrectionView = {
      ...OPEN,
      gross: "25.00",
      moneyBack: "10.00",
      left: "15.00",
      returned: "15.00",
      fileNow: { gross: "10.00", vatBreakdown: SPLIT },
    };
    const { el } = await mount(partly, returnedApi(partly));
    expect(back(el)).toBe("€10.00 refunded so far, of €25.00.");
    expect(left(el)).toBe("SumUp shows €15.00 already refunded.");
    expect(shown(el, "stop")).toBe(true);
    expect(shown(el, "cancel")).toBe(false);
    expect(foot(el).querySelector("[data-choice=refund]")).toBeNull();
  });

  describe("on one of two cards of 15.00", () => {
    const ROWS: RefundableTender[] = [
      { ...GONE, appliedRemaining: "15.00" },
      { ...CARD_ROW, tenderId: "card-2", last4: "0077", appliedRemaining: "15.00" },
    ];
    it.each([
      ["10.00", "15.00", "Refund €10.00", "SumUp shows €15.00 already refunded.", ""],
      ["20.00", undefined, "Refund €15.00", "", "€5.00 left to refund."],
    ])(
      "with %s left offers cash and card from the other card only",
      async (amount, returned, button, said, remainder) => {
        const open: InvoiceCorrectionView = {
          ...OPEN,
          gross: amount,
          left: amount,
          ...(returned && { returned }),
        };
        const { el } = await mount(open, returnedApi(open, ROWS));
        const ways = [...root(el).querySelectorAll<HTMLElement>("[data-way]")];
        expect(ways.map((way) => way.dataset.way)).toEqual(["cash", "card-2"]);
        expect(refundLabel(el)).toBe(button);
        expect(left(el)).toBe(said);
        expect(text(foot(el).querySelector("[data-remainder]"))).toBe(remainder);
        expect(back(el)).toBe(`€0.00 refunded so far, of €${amount}.`);
      },
    );
  });

  it("asks for only the cash payment's money when the other cards hold nothing more", async () => {
    const open: InvoiceCorrectionView = {
      ...OPEN,
      gross: "25.00",
      moneyBack: "10.00",
      left: "15.00",
    };
    const { el, api } = await mount(
      open,
      returnedApi(open, [
        { ...CASH_ROW, appliedRemaining: "10.00" },
        GONE,
        { ...CARD_ROW, tenderId: "card-2", appliedRemaining: "0.00" },
      ]),
    );
    expect(refundLabel(el)).toBe("Refund €10.00");
    press(el, "cash");
    await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
    expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toMatchObject({ amount: "10.00" });
  });

  it.each([
    ["", {}, "€10.00 refunded", ["SumUp shows €15.00 already refunded."]],
    [
      " and cash from the press before, for a cancelled order",
      { collectionCancelled: true, given: [{ way: "cash" as const, amount: "2.00" }] },
      "€12.00 refunded",
      ["The order is cancelled.", "SumUp shows €15.00 already refunded.", "€2.00 refunded in cash"],
    ],
  ])("says it once beside what this box gave back%s", async (_name, earlier, heading, lines) => {
    const partly: InvoiceCorrectionView = {
      ...OPEN,
      gross: "25.00",
      moneyBack: "10.00",
      left: "15.00",
      returned: "15.00",
      fileNow: { gross: "10.00", vatBreakdown: SPLIT },
    };
    const api = returnedApi(partly);
    api.fileInvoiceCorrection.mockResolvedValue({ ...partly, state: "filed", fileNow: null });
    const { el } = await mount(partly, api);
    if ("given" in earlier) await cancelledOrder(el, earlier);
    press(el, "stop");
    await vi.waitFor(() => expect(outcome(el)).toMatch(new RegExp(`^${heading} `)));
    expect([...root(el).querySelectorAll("[data-outcome] p")].map(text)).toEqual(lines);
  });

  it("does not call the returned money left to refund above the main button", async () => {
    const { el } = await mount(
      RETURNED,
      returnedApi(RETURNED, [GONE, { ...CASH_ROW, appliedRemaining: "2.00" }]),
    );
    expect(refundLabel(el)).toBe("Refund €2.00");
    expect(left(el)).toBe(SAID);
    expect(foot(el).querySelector("[data-remainder]")).toBeNull();
  });

  it("on a window opened before the return was seen, drops the ways once cash is refused", async () => {
    const api = returnedApi();
    api.getRefundableTenders.mockResolvedValueOnce([CARD_ROW]);
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(elsewhere());
    const { el } = await mount(OPEN, api);
    expect(drawn(el)).toEqual(["back", "cash", "card"]);
    press(el, "cash");
    await vi.waitFor(() => expect(bottom(el)).toBe(SAID));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(drawn(el)).toEqual([]);
    expect(foot(el).querySelector("[data-choice=refund]")).toBeNull();
  });

  it("says so once after the card is refused, and once when cancelled", async () => {
    const api = returnedApi();
    api.getRefundableTenders.mockResolvedValueOnce([CARD_ROW]).mockResolvedValueOnce([CARD_ROW]);
    failedCard(api);
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(SAID));
    await vi.waitFor(() => expect(idle(el)).toBe(true));
    expect(drawn(el)).toEqual([]);
    expect(text(root(el))).not.toContain(SAID);
    press(el, "cancel");
    await vi.waitFor(() => expect(outcome(el)).toBe(SAID));
    expect(bottom(el)).toBe("");
  });

  it("says so, and not that the refund failed, when nothing can be read after the card", async () => {
    const api = fakeApi();
    api.getInvoiceCorrection.mockRejectedValue(lost());
    failedCard(api);
    const { el } = await mount(OPEN, api);
    press(el, "card");
    await vi.waitFor(() => expect(bottom(el)).toBe(SAID));
    await vi.waitFor(() => expect(unread(el)).toBe(t("tender_refund.read_failed")));
    press(el, "check");
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.read_failed")));
    await vi.waitFor(() => expect(unread(el)).toBe(`${SAID} ${t("tender_refund.read_failed")}`));
  });

  it("shows the outside part alongside the split still under way", async () => {
    const open = { ...OPEN, gross: "20.00", left: "3.00", moneyBack: "12.00", covered: "5.00" };
    const { el } = await mount(open, returnedApi(open, [CARD_ROW]));
    expect(back(el)).toBe("€12.00 refunded so far, of €20.00.");
    expect(refundLabel(el)).toBe("Refund €3.00");
    expect(text(root(el))).toContain("SumUp shows €5.00 already refunded.");
  });

  it.each(["cash", "stop"] as const)("shows the outside part once after %s", async (action) => {
    const open = { ...FILING, gross: "20.00", left: "3.00", moneyBack: "12.00", covered: "5.00" };
    const api = returnedApi(open, TENDERS);
    const moneyBack = action === "stop" ? "12.00" : "15.00";
    const correction = { ...open, state: "filed" as const, moneyBack, left: "0.00" };
    api.fileInvoiceCorrection.mockResolvedValue(correction);
    api.giveInvoiceCorrectionCash.mockResolvedValue({ correction, refunds: [], replayed: false });
    const { el } = await mount(open, api);
    press(el, action);
    await vi.waitFor(() => expect(outcome(el)).toContain(correction.moneyBack));
    expect(outcome(el).split("SumUp shows €5.00 already refunded.")).toHaveLength(2);
  });

  it("counts the provider return once when staff cancelled the order", async () => {
    const open = { ...OPEN, gross: "25.00", left: "20.00", covered: "5.00", returned: "5.00" };
    const { el } = await mount(
      open,
      returnedApi(open, [{ ...CARD_ROW, appliedRemaining: "20.00" }]),
    );
    await cancelledOrder(el);
    expect(refundLabel(el)).toBe("Refund €20.00");
    expect(text(root(el))).toContain("You still owe the guest €20.00.");
  });

  it("keeps the balance when Check again finds a partial return on a cancelled order", async () => {
    const open = { ...OPEN, gross: "25.00", left: "25.00", returned: "5.00" };
    const api = returnedApi(open, [{ ...CARD_ROW, appliedRemaining: "20.00" }]);
    const { el } = await mount({ ...OPEN, gross: "25.00", pending: "25.00", left: "0.00" }, api);
    const said = "SumUp shows €5.00 already refunded.";
    await cancelledOrder(el, { foot: { error: [said] } });
    press(el, "check");
    const owed = "You still owe the guest €20.00.";
    await vi.waitFor(() => expect(text(root(el))).toContain(owed));
    expect(bottom(el)).toEqual([said]);
    expect(text(root(el))).not.toContain(said);
    api.getInvoiceCorrection.mockResolvedValue({ ...open, left: "5.00", moneyBack: "20.00" });
    api.getRefundableTenders.mockResolvedValue([]);
    press(el, "check");
    await vi.waitFor(() => expect(text(root(el))).not.toContain("You still owe"));
    expect(text(root(el))).not.toContain("left to refund");
  });

  it("does not repeat it under the red line of the press that left the refund open", async () => {
    const { el } = await mount(RETURNED, returnedApi());
    await cancelledOrder(el, { foot: { error: [SAID] } });
    expect(bottom(el)).toEqual([SAID]);
    expect(text(root(el))).toContain("The order is cancelled.");
    expect(text(root(el))).not.toContain(SAID);
    expect(text(root(el))).not.toContain("You still owe");
  });

  it("says so for a cancelled order, and no debt, also once this refund is cancelled", async () => {
    const { el } = await mount(RETURNED, returnedApi());
    await cancelledOrder(el);
    expect(text(root(el))).toContain("The order is cancelled.");
    expect(text(root(el))).toContain(SAID);
    expect(text(root(el))).not.toContain("You still owe");
    expect(drawn(el)).toEqual([]);
    expect([...foot(el).querySelectorAll("wt-button")].map(text)).toEqual(["Close"]);
    press(el, "cancel");
    await vi.waitFor(() => expect(outcome(el)).toBe(`${SAID} The order is cancelled.`));
  });
});

it("requires Cash from before paying the rest of an open correction and remembers the drawer", async () => {
  const api = fakeApi();
  api.refundDrawers.mockResolvedValue([
    { id: "bar", name: "Bar" },
    { id: "side", name: "Side" },
  ]);
  const { el } = await mount(OPEN, api);
  press(el, "refund");
  await el.updateComplete;
  expect(api.giveInvoiceCorrectionCash).not.toHaveBeenCalled();
  const drawer = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=drawer]",
  )!;
  expect(drawer).toMatchObject({ invalid: true, error: "" });
  drawer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  await el.updateComplete;
  press(el, "refund");
  await vi.waitFor(() => expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
  expect(api.giveInvoiceCorrectionCash.mock.calls[0]![1]).toMatchObject({
    amount: "6.05",
    drawer: "bar",
  });
  await vi.waitFor(() =>
    expect(localStorage.getItem("waitron-dashboard-document-printer:drawer")).toBe("bar"),
  );
});

it("clears a vanished drawer before retrying an open correction", async () => {
  localStorage.setItem("waitron-dashboard-document-printer:drawer", "bar");
  const api = fakeApi();
  api.refundDrawers
    .mockResolvedValueOnce([{ id: "bar", name: "Bar" }])
    .mockResolvedValue([{ id: "side", name: "Side" }]);
  api.giveInvoiceCorrectionCash.mockRejectedValueOnce(refused("drawer.assignment_changed"));
  const { el } = await mount(OPEN, api);
  press(el, "refund");
  const drawer = () =>
    root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=drawer]");
  await vi.waitFor(() => expect(drawer()?.options.map((o) => o.value)).toEqual(["side"]));
  expect(drawer()?.value).toBe("");
  expect(drawer()?.error).toBeTruthy();
  await vi.waitFor(() => expect(drawer()?.matches(":focus-within")).toBe(true));
  press(el, "refund");
  await el.updateComplete;
  expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
});
