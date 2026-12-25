import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { SPANISH_ENDINGS, SPANISH_UNDER_WAY } from "../i18n/refund-endings.test-helpers.js";
import type {
  CorrectionReceiptPrint,
  GiveBackOutcome,
  GiveBackRequest,
} from "../api/give-back-types.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { NO_RECEIPT_PRINTER, afterCheck } from "./give-back-steps.js";
import "./give-back-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";
import {
  CARD,
  CASH,
  SCOPE,
  UNDER_WAY,
  VIEW,
  WAITING_TENDER,
  fakeGiveBackApi,
  openRefundMethod,
  previewFor,
  refundAnswer,
  refundsOn,
  sentCorrective,
} from "./give-back-dialog.test-helpers.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();

type Api = ReturnType<typeof fakeGiveBackApi>;
type Part = GiveBackOutcome["parts"][number];

let viewport: { width: number; height: number };
beforeEach(() => {
  setLocale("en");
  viewport = { width: innerWidth, height: innerHeight };
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  localStorage.clear();
  await page.viewport(viewport.width, viewport.height);
});

const root = (el: TillGiveBackDialog) => el.shadowRoot!;
const text = (node: Node | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const view = (el: TillGiveBackDialog) => root(el).querySelector("till-give-back-under-way");
/** `selector` in the window, or in the under-way view it holds. */
const find = <T extends HTMLElement = HTMLElement>(el: TillGiveBackDialog, selector: string) =>
  root(el).querySelector<T>(selector) ?? view(el)?.shadowRoot?.querySelector<T>(selector) ?? null;
const foot = (el: TillGiveBackDialog) => root(el).querySelector("wt-foot-button-bar");
const footButtons = (el: TillGiveBackDialog) => [
  ...(foot(el)?.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button") ?? []),
];

async function mount(api: Api, over: Partial<TillGiveBackDialog> = {}) {
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session: new GiveBackSession(SCOPE, api),
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    orderLabel: "Terrace 2",
    namesLocale: "en",
    receiptPrinter: NO_RECEIPT_PRINTER,
    ...over,
  });
  await vi.waitFor(() => expect(root(el).querySelector("[data-loading]")).toBeNull());
  await el.updateComplete;
  return el;
}

/** Presses Refund for €5.00 of goodwill on `way`. */
async function press(api: Api, way = "cash", over: Partial<TillGiveBackDialog> = {}) {
  const el = await mount(api, over);
  find(el, "[data-choice=goodwill]")!.click();
  await el.updateComplete;
  root(el)
    .querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "complaint" },
        bubbles: true,
        composed: true,
      }),
    );
  await el.updateComplete;
  const amount = find<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!;
  await amount.updateComplete;
  await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "5");
  await el.updateComplete;
  await openRefundMethod(el);
  find(el, `[data-way="${way}"]`)!.click();
  await el.updateComplete;
  const submit = find<HTMLElementTagNameMap["wt-button"]>(el, "[data-submit]")!;
  await vi.waitFor(() => expect(submit.variant).toBe("primary"));
  submit.click();
  return el;
}

const answer = (parts: Part[], over: Partial<GiveBackOutcome> = {}): GiveBackOutcome => ({
  parts,
  refusal: null,
  underWay: null,
  rest: null,
  replayed: false,
  ...over,
});
const refund = (amount: string, state: Part["state"] = "completed"): Part => ({
  kind: "refund",
  amount,
  state,
  refundId: "refund-1",
});
/** The box queued nothing for this device's own filing. */
const NOT_QUEUED_HERE: CorrectionReceiptPrint = { status: "not_queued", thisDevice: true };
const correction = (amount: string, state: Part["state"], cashGiven?: string): Part => ({
  kind: "correction",
  amount,
  state,
  correctionId: "correction-1",
  ...(state === "completed" && { receiptPrint: NOT_QUEUED_HERE }),
  ...(cashGiven !== undefined && { cashGiven }),
});
const CONFLICT = {
  code: "sif.allocation_invalid",
  params: {
    reason: "conflict_requires_administrator",
    recoveryUrl: "/recovery/fiscal-conflict",
  },
};
const DECLINED = { code: "give_back.refund_failed", params: {} };
const REST: GiveBackRequest = {
  purpose: "goodwill",
  amount: "3.00",
  extra: "0.00",
  way: "card-1",
};

async function pressed(way: string, given: GiveBackOutcome, ways = VIEW.ways) {
  const api = fakeGiveBackApi({ ...VIEW, ways });
  api.giveBack.mockResolvedValueOnce(given);
  return press(api, way);
}
const open = (over: Partial<InvoiceCorrectionView>): InvoiceCorrectionView => ({
  ...UNDER_WAY,
  fileNow: null,
  ...over,
});
/** A cash payment, and a card's, with `appliedRemaining` left and nothing waiting. */
const cardWith = (appliedRemaining: string): RefundableTender => ({
  ...WAITING_TENDER,
  pendingRefundId: null,
  appliedRemaining,
});
const cashWith = (appliedRemaining: string): RefundableTender => ({
  ...cardWith(appliedRemaining),
  tenderId: "cash-1",
  method: "cash",
  last4: null,
});
/** What the under-way view's next cash press, for `amount`, leaves of the correction. */
const cashLeaves = (api: Api, after: InvoiceCorrectionView) =>
  api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
    correction: after,
    refunds: [],
    replayed: false,
  });
async function choose(el: TillGiveBackDialog, choice: string) {
  if (choice === "card" || choice === "cash") {
    const selector = choice === "card" ? "[data-way]:not([data-way=cash])" : "[data-way=cash]";
    await vi.waitFor(() => expect(view(el)?.shadowRoot?.querySelector(selector)).toBeTruthy());
    view(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
    await view(el)!.updateComplete;
    choice = "refund";
  }
  await vi.waitFor(() =>
    expect(find(el, `[data-choice=${choice}]`)).toMatchObject({ disabled: false }),
  );
  find(el, `[data-choice=${choice}]`)!.click();
}
/** Opens on `before` under way and presses `choice`, the box answering with `after`. */
async function underWay(
  before: InvoiceCorrectionView,
  choice: string,
  after: InvoiceCorrectionView,
  over: Partial<TillGiveBackDialog> = {},
) {
  const api = fakeGiveBackApi({ ...VIEW, underWay: before });
  api.fileInvoiceCorrection.mockResolvedValue(after);
  api.closeInvoiceCorrection.mockResolvedValue(after);
  cashLeaves(api, after);
  const el = await mount(api, over);
  await choose(el, choice);
  return el;
}
const SPLIT = { gross: "6.00", vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }] };
const UNRECORDABLE = {
  refusal: "sale.correction_not_admitted",
  reason: "voided",
  closable: true,
};
const FILED = open({
  state: "filed",
  moneyBack: "6.00",
  left: "0.00",
  receiptPrint: NOT_QUEUED_HERE,
});
const NO_PRINTER = () => t("document.no_printers_note");

interface Shown {
  title: string;
  mark: boolean;
  heading: string;
  /** The detail lines, those in the normal text colour marked "!". */
  details: string[];
  error: string;
  buttons: string[];
}
const BACK = ["Back to the receipt", "Find a bill"];

/** What an ending shows, read once its buttons are drawn and none is still sending. */
async function shown(el: TillGiveBackDialog): Promise<Shown> {
  await vi.waitFor(() => {
    expect(find(el, "wt-amount-block")).not.toBeNull();
    expect(footButtons(el).length).toBeGreaterThan(0);
    expect(footButtons(el).some((button) => button.loading)).toBe(false);
  });
  await el.updateComplete;
  const block = find(el, "wt-amount-block")!;
  const breakdown = block.querySelector('[slot="breakdown"]');
  const muted = getComputedStyle(block).color;
  return {
    title: root(el).querySelector("wt-top-bar")!.heading,
    mark: find(el, ".large-success-mark") !== null,
    heading: [...block.childNodes]
      .filter((node) => node.nodeType !== Node.COMMENT_NODE && node !== breakdown)
      .map(text)
      .join("")
      .trim(),
    details: [...(breakdown?.querySelectorAll<HTMLElement>("p") ?? [])].map(
      (line) => `${getComputedStyle(line).color === muted ? "" : "!"}${text(line)}`,
    ),
    error: String(foot(el)!.querySelector("wt-form-actions")?.error ?? ""),
    buttons: footButtons(el).map(text),
  };
}

const ENDINGS: [string, () => Promise<TillGiveBackDialog>, Shown][] = [
  [
    "a card refund with its digits",
    () => pressed("card-1", answer([correction("5.00", "completed")])),
    {
      title: "Refunded",
      mark: true,
      heading: "€5.00 refunded on card ··4242",
      details: [],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a card refund without digits",
    () => pressed("card-1", answer([refund("5.00")]), [CASH, { ...CARD, last4: null }]),
    {
      title: "Refunded",
      mark: true,
      heading: "€5.00 refunded on the card",
      details: [],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a cash refund",
    () => pressed("cash", answer([correction("5.00", "completed", "5.00")])),
    {
      title: "Refunded",
      mark: true,
      heading: "€5.00 refunded in cash",
      details: ["!Give the customer €5.00 in cash."],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a separate terminal's refund",
    () => pressed("card-1", answer([refund("5.00")]), [CASH, { ...CARD, manual: true }]),
    {
      title: "Refunded",
      mark: true,
      heading: "€5.00 refunded on the separate card terminal",
      details: [],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund waiting for the card company, with a rest to follow",
    () =>
      pressed(
        "card-1",
        answer([refund("2.00", "pending"), correction("3.00", "not_started")], { rest: REST }),
      ),
    {
      title: "Refund waiting",
      mark: false,
      heading: "€5.00 still waiting",
      details: [
        "€2.00 is waiting for the card company's answer.",
        "€3.00 is not refunded yet: it follows when the card company answers.",
      ],
      error: "",
      buttons: ["Check again", "Back to the receipt"],
    },
  ],
  [
    "a rest ready to send",
    () =>
      pressed(
        "card-1",
        answer([refund("2.00"), correction("3.00", "not_started")], { rest: REST }),
      ),
    {
      title: "Refund waiting",
      mark: false,
      heading: "€3.00 still waiting",
      details: ["€2.00 refunded on card ··4242"],
      error: "",
      buttons: ["Refund the rest", "Back to the receipt"],
    },
  ],
  [
    "a part back, then a refusal",
    () =>
      pressed(
        "cash",
        answer([refund("2.00"), { ...correction("0.00", "failed"), left: "3.00" }], {
          refusal: DECLINED,
        }),
      ),
    {
      title: "Partly refunded",
      mark: false,
      heading: "€2.00 refunded in cash",
      details: ["!Give the customer €2.00 in cash."],
      error: codeMessage("give_back.refund_failed", "en"),
      buttons: BACK,
    },
  ],
  [
    "a card part still waiting beside a refusal",
    () =>
      pressed(
        "card-1",
        answer([refund("2.00", "pending"), { ...correction("0.00", "failed"), left: "3.00" }], {
          refusal: DECLINED,
        }),
      ),
    {
      title: "Refund waiting",
      mark: false,
      heading: "€2.00 still waiting",
      details: ["€2.00 is waiting for the card company's answer."],
      error: codeMessage("give_back.refund_failed", "en"),
      buttons: BACK,
    },
  ],
  [
    "nothing back",
    () => pressed("card-1", answer([refund("5.00", "failed")], { refusal: DECLINED })),
    {
      title: "Refund failed",
      mark: false,
      heading: "Nothing was refunded",
      details: [],
      error: codeMessage("give_back.refund_failed", "en"),
      buttons: BACK,
    },
  ],
  [
    "a refund finished later",
    () => underWay(open({ moneyBack: "6.00", left: "0.00", fileNow: SPLIT }), "finish", FILED),
    {
      title: "Refunded",
      mark: true,
      heading: "€6.00 refunded",
      details: [],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a refund one cash press finished later",
    () => underWay(open({ moneyBack: "0.00", left: "6.00" }), "cash", FILED),
    {
      title: "Refunded",
      mark: true,
      heading: "€6.00 refunded in cash",
      details: ["!Give the customer €6.00 in cash."],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a refund cash finished after money an earlier visit gave back",
    () => underWay(open({}), "cash", FILED),
    {
      title: "Refunded",
      mark: true,
      heading: "€6.00 refunded",
      details: ["!Give the customer €4.00 in cash."],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a full invoice's refund finished later",
    () =>
      underWay(open({ moneyBack: "6.00", left: "0.00", fileNow: SPLIT }), "finish", {
        ...open({ state: "filed", moneyBack: "6.00", left: "0.00" }),
        corrective: sentCorrective({ medium: "a4" }),
      }),
    {
      title: "Refunded",
      mark: true,
      heading: "€6.00 refunded",
      details: [
        "Invoice correction R/7",
        "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
      ],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund stopped part-way",
    () =>
      underWay(UNDER_WAY, "stop", { ...UNDER_WAY, state: "filed", receiptPrint: NOT_QUEUED_HERE }),
    {
      title: "Partly refunded",
      mark: false,
      heading: "€2.00 refunded",
      details: [],
      error: NO_PRINTER(),
      buttons: BACK,
    },
  ],
  [
    "a refund cancelled with nothing back",
    () => {
      const before = open({ moneyBack: "0.00", left: "6.00" });
      return underWay(before, "cancel", { ...before, state: "discarded" });
    },
    {
      title: "Refund cancelled",
      mark: false,
      heading: "Nothing was refunded",
      details: [],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund cancelled after another part went back",
    async () => {
      const before = open({ gross: "6.50", moneyBack: "0.00", left: "6.50" });
      const api = fakeGiveBackApi();
      api.giveBack.mockResolvedValueOnce(
        answer([refund("18.50"), correction("6.50", "pending")], { underWay: before }),
      );
      api.closeInvoiceCorrection.mockResolvedValueOnce({ ...before, state: "discarded" });
      const el = await press(api);
      await choose(el, "cancel");
      return el;
    },
    {
      title: "Partly refunded",
      mark: false,
      heading: "€18.50 refunded in cash",
      details: ["The rest of this refund is cancelled."],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund of part of the money ended without being recorded",
    () => {
      const before = open({
        fileNow: UNRECORDABLE,
      });
      return underWay(before, "finish", { ...before, state: "closed" });
    },
    {
      title: "Partly refunded",
      mark: false,
      heading: "€2.00 refunded",
      details: ["!The refund could not be recorded."],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund of all the money ended without being recorded",
    () => {
      const before = open({
        moneyBack: "6.00",
        left: "0.00",
        fileNow: UNRECORDABLE,
      });
      return underWay(before, "finish", { ...before, state: "closed" });
    },
    {
      title: "Refunded",
      mark: false,
      heading: "€6.00 refunded",
      details: ["!The refund could not be recorded."],
      error: "",
      buttons: BACK,
    },
  ],
];

describe("every way a refund ends", () => {
  it.each(ENDINGS)("%s", async (_name, reach, expected) => {
    const el = await reach();
    expect(await shown(el)).toEqual(expected);

    // Nothing but the foot holds a button, and none says only "Done".
    const body = root(el).querySelector(".body")!;
    expect(body.querySelector("wt-button, wt-form-actions")).toBeNull();
    expect(view(el)?.shadowRoot!.querySelector("wt-button, wt-form-actions") ?? null).toBeNull();
    expect(footButtons(el).map(text)).not.toContain(t("give_back.done"));
    expect(footButtons(el).map((button) => button.variant)).toEqual(["primary", "secondary"]);
    expect(root(el).querySelectorAll("wt-foot-button-bar")).toHaveLength(1);
  });

  it("in Spanish, cash given in two steps", async () => {
    setLocale("es-ES");
    const start = open({ gross: "6.50", moneyBack: "0.00", left: "6.50" });
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(
      answer([refund("18.50"), correction("6.50", "pending")], { underWay: start }),
    );
    cashLeaves(api, {
      ...start,
      state: "filed",
      receiptPrint: NOT_QUEUED_HERE,
      moneyBack: "6.50",
      left: "0.00",
    });
    const el = await press(api);
    await choose(el, "cash");
    expect(await shown(el)).toEqual({
      ...SPANISH_ENDINGS.cashInTwoSteps,
      mark: true,
      buttons: SPANISH_ENDINGS.buttons,
    });
  });

  it("in Spanish, cancelled with nothing back", async () => {
    setLocale("es-ES");
    const before = open({ moneyBack: "0.00", left: "6.00" });
    const el = await underWay(before, "cancel", { ...before, state: "discarded" });
    expect(await shown(el)).toEqual({
      ...SPANISH_ENDINGS.cancelled,
      mark: false,
      error: "",
      buttons: SPANISH_ENDINGS.buttons,
    });
  });

  it("in Spanish, ended without being recorded", async () => {
    setLocale("es-ES");
    const before = open({ moneyBack: "6.00", left: "0.00", fileNow: UNRECORDABLE });
    const el = await underWay(before, "finish", { ...before, state: "closed" });
    expect(await shown(el)).toEqual({
      ...SPANISH_ENDINGS.unrecorded,
      mark: false,
      error: "",
      buttons: SPANISH_ENDINGS.buttons,
    });
  });
});

describe("a refund given in more than one step", () => {
  /** €18.50 from `way`, then the correction's €6.50 in the cash presses `cash`. */
  async function inSteps(way: string, cash: string[]) {
    const gross = "6.50";
    let left = 6.5;
    const start = open({ gross, moneyBack: "0.00", left: gross });
    const api = fakeGiveBackApi();
    api.getRefundableTenders.mockResolvedValue([cashWith(cash[0]!)]);
    api.giveBack.mockResolvedValueOnce(
      answer([refund("18.50"), correction(gross, "pending")], { underWay: start }),
    );
    const el = await press(api, way);
    const sent: string[] = [];
    api.giveInvoiceCorrectionCash.mockImplementation(async (_id, request) => {
      sent.push(request.amount);
      left -= Number(request.amount);
      const next = cash[sent.length];
      if (next !== undefined) api.getRefundableTenders.mockResolvedValue([cashWith(next)]);
      return {
        correction: open({
          gross,
          moneyBack: (6.5 - left).toFixed(2),
          left: left.toFixed(2),
          state: left === 0 ? "filed" : "open",
          ...(left === 0 && { receiptPrint: NOT_QUEUED_HERE }),
        }),
        refunds: [],
        replayed: false,
      };
    });
    for (const [index, amount] of cash.entries()) {
      await vi.waitFor(() =>
        expect(text(find(el, "[data-choice=refund]"))).toBe(`Refund €${amount}`),
      );
      await choose(el, "cash");
      await vi.waitFor(() => expect(sent).toHaveLength(index + 1));
    }
    expect(sent).toEqual(cash);
    return shown(el);
  }

  it("card, then cash: one total naming no way, and what went on the card", async () => {
    expect(await inSteps("card-1", ["6.50"])).toMatchObject({
      mark: true,
      heading: "€25.00 refunded",
      details: ["!Give the customer €6.50 in cash.", "€18.50 refunded on card ··4242"],
      error: NO_PRINTER(),
    });
  });

  it("cash three times: the first two together, and only the last to be handed over", async () => {
    expect(await inSteps("cash", ["5.00", "1.50"])).toMatchObject({
      mark: true,
      heading: "€25.00 refunded in cash",
      details: ["!Give the customer €1.50 in cash.", "€23.50 refunded in cash"],
      error: NO_PRINTER(),
    });
  });

  it("card, then cash twice: says what each way gave before the last cash", async () => {
    expect(await inSteps("card-1", ["5.00", "1.50"])).toMatchObject({
      heading: "€25.00 refunded",
      details: [
        "!Give the customer €1.50 in cash.",
        "€18.50 refunded on card ··4242",
        "€5.00 refunded in cash",
      ],
      error: NO_PRINTER(),
    });
  });

  it("a card refund, then a rest cash finishes: one total over the three steps", async () => {
    const rest = open({ gross: "3.00", moneyBack: "1.00", left: "2.00" });
    const api = fakeGiveBackApi();
    api.giveBack
      .mockResolvedValueOnce(
        answer([refund("2.00"), correction("3.00", "not_started")], { rest: REST }),
      )
      .mockResolvedValueOnce(answer([correction("3.00", "pending")], { underWay: rest }));
    cashLeaves(api, {
      ...rest,
      state: "filed",
      receiptPrint: NOT_QUEUED_HERE,
      moneyBack: "3.00",
      left: "0.00",
    });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    find(el, "[data-check-again]")!.click();
    await choose(el, "cash");
    expect(await shown(el)).toMatchObject({
      title: "Refunded",
      heading: "€5.00 refunded",
      details: ["!Give the customer €2.00 in cash.", "€2.00 refunded on card ··4242"],
      error: NO_PRINTER(),
    });
  });
});

describe("the cash to hand over", () => {
  /** Every line on the screen telling staff to hand cash over. */
  const told = (el: TillGiveBackDialog) =>
    [root(el), view(el)?.shadowRoot]
      .flatMap((within) => [...(within?.querySelectorAll("p") ?? [])])
      .map(text)
      .filter((line) => /^(Give|Check that) the customer/.test(line));
  /** Waits for `choice`'s answer to be drawn: `left` is what is then left to refund. */
  async function step(el: TillGiveBackDialog, choice: string, left: string) {
    await choose(el, choice);
    await answered(el, left);
  }
  const answered = (el: TillGiveBackDialog, left: string) =>
    vi.waitFor(() => {
      const euro = (selector: string, fallback = NaN) =>
        Number(text(find(el, selector)).match(/€([\d.]+)/)?.[1] ?? fallback);
      const total = euro("[data-choice=refund]") + euro("[data-remainder]", 0);
      expect(text(find(el, "[data-left]")) || `€${total.toFixed(2)}`).toContain(left);
      expect(find(el, "[data-choice=check]")).toMatchObject({ disabled: false });
    });
  // A deposit card stays separate when Cash returns the receipt’s own €2.
  const depositCard = (amount: string) => ({ ...cardWith(amount), saleId: "deposit" });
  async function afterCash(
    tenders = [cashWith("2.00"), depositCard("4.00")],
    over: Partial<InvoiceCorrectionView> = {},
  ) {
    const api = fakeGiveBackApi({ ...VIEW, underWay: open({ moneyBack: "0.00", left: "6.00" }) });
    api.getRefundableTenders.mockResolvedValue(tenders);
    const given = open({ ...over });
    api.getInvoiceCorrection.mockResolvedValue(given);
    cashLeaves(api, given);
    const el = await mount(api, {
      capabilities: ["take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
      permissions: ["sale.refund"],
    });
    await step(el, "cash", `€${given.left}`);
    expect(told(el)).toEqual(["Give the customer €2.00 in cash."]);
    return { api, el };
  }

  it.each([
    ["Finish", "finish", { gross: "2.00", left: "0.00", fileNow: SPLIT }, "filed"],
    ["Stop here", "stop", { fileNow: SPLIT }, "filed"],
    ["Finish that cannot be recorded", "finish", { fileNow: UNRECORDABLE }, "closed"],
  ] as const)(
    "is not said again by %s, which ends the refund",
    async (_name, choice, over, state) => {
      const { api, el } = await afterCash(undefined, over);
      const ended = open({ ...over, state });
      api.fileInvoiceCorrection.mockResolvedValue(ended);
      api.closeInvoiceCorrection.mockResolvedValue(ended);
      await choose(el, choice);
      expect((await shown(el)).heading).toBe("€2.00 refunded in cash");
      expect(told(el)).toEqual([]);
    },
  );

  it.each([
    ["the card reader", async () => {}],
    [
      "the separate terminal",
      async (el: TillGiveBackDialog) => {
        await vi.waitFor(() => expect(find(el, "wt-switch[name=terminal-done]")).not.toBeNull());
        find(el, "wt-switch[name=terminal-done]")!.shadowRoot!.querySelector("input")!.click();
        await view(el)!.updateComplete;
        find(el, "[data-record]")!.click();
      },
    ],
  ])("goes once %s refunds money after it", async (name, finish) => {
    const manual = name === "the separate terminal";
    const { api, el } = await afterCash([cashWith("2.00"), { ...depositCard("3.00"), manual }]);
    const given = refundAnswer({ saleId: "deposit", state: "completed", appliedAmount: "3.00" });
    api.refundTransaction.mockResolvedValueOnce(given);
    api.getInvoiceCorrection.mockResolvedValue(
      open({ moneyBack: "5.00", left: "1.00", legs: [given] }),
    );
    await choose(el, "card");
    await finish(el);
    await answered(el, "€1.00");
    expect(told(el)).toEqual([]);
  });

  it("goes once a card refund went through, even when what is back now could not be read", async () => {
    const { api, el } = await afterCash();
    api.refundTransaction.mockResolvedValueOnce(
      refundAnswer({ saleId: "deposit", state: "completed", appliedAmount: "4.00" }),
    );
    api.getInvoiceCorrection.mockRejectedValue(new TypeError("offline"));
    await choose(el, "card");
    await vi.waitFor(() => expect(api.getInvoiceCorrection).toHaveBeenCalled());
    await answered(el, "€0.00");
    expect(told(el)).toEqual([]);
  });

  it.each([
    ["the card company answers an older card refund", "refund-1"],
    ["an older card refund went through meanwhile", null],
  ])("goes when Check again finds that %s", async (_name, pendingRefundId) => {
    const { api, el } = await afterCash([
      cashWith("2.00"),
      { ...depositCard("3.00"), pendingRefundId },
    ]);
    api.retryTenderRefund.mockResolvedValueOnce(
      refundAnswer({ saleId: "deposit", state: "completed", appliedAmount: "3.00" }),
    );
    api.getInvoiceCorrection.mockResolvedValue(open({ moneyBack: "5.00", left: "1.00" }));
    await step(el, "check", "€1.00");
    expect(api.retryTenderRefund).toHaveBeenCalledTimes(pendingRefundId === null ? 0 : 1);
    expect(told(el)).toEqual([]);
  });

  it("stays through a Check again that finds nothing new and card refunds refused or failed", async () => {
    const { api, el } = await afterCash();
    await step(el, "check", "€4.00");
    expect(api.getInvoiceCorrection).toHaveBeenCalledOnce();
    expect(told(el)).toEqual(["Give the customer €2.00 in cash."]);
    const error = () => String(foot(el)!.querySelector("wt-form-actions")?.error ?? "");
    api.refundTransaction.mockRejectedValueOnce({
      code: "invoice_correction.money_short",
      status: 409,
    });
    await choose(el, "card");
    await vi.waitFor(() =>
      expect(error()).toBe(codeMessage("invoice_correction.money_short", "en")),
    );
    expect(told(el)).toEqual(["Give the customer €2.00 in cash."]);
    api.refundTransaction.mockResolvedValueOnce(
      refundAnswer({ saleId: "deposit", state: "failed", appliedAmount: "4.00" }),
    );
    await choose(el, "card");
    await vi.waitFor(() => expect(error()).toBe(t("give_back.uw_card_failed")));
    expect(told(el)).toEqual(["Give the customer €2.00 in cash."]);
  });

  it("names only the last cash, after cash, a card and cash again", async () => {
    const { api, el } = await afterCash([cashWith("2.00"), depositCard("3.00")]);
    const given = refundAnswer({ saleId: "deposit", state: "completed", appliedAmount: "3.00" });
    api.refundTransaction.mockResolvedValueOnce(given);
    api.getInvoiceCorrection.mockResolvedValue(
      open({ moneyBack: "5.00", left: "1.00", legs: [given] }),
    );
    await step(el, "card", "€1.00");
    cashLeaves(api, FILED);
    await choose(el, "cash");
    expect(await shown(el)).toMatchObject({
      heading: "€6.00 refunded",
      details: ["!Give the customer €1.00 in cash."],
      error: NO_PRINTER(),
    });
    expect(told(el)).toHaveLength(1);
  });

  describe("when the answer to a cash payout was lost and the refund has ended since", () => {
    const START = open({ moneyBack: "0.00", left: "6.00", fileNow: SPLIT });
    const ENDED: [string, InvoiceCorrectionView, string][] = [
      ["by that cash", FILED, "€6.00 refunded"],
      [
        "by Stop here",
        open({ state: "filed", receiptPrint: NOT_QUEUED_HERE }),
        "€2.00 refunded in cash",
      ],
      ["without being recorded", open({ state: "closed" }), "€2.00 refunded in cash"],
    ];
    /** Gives €2.00 in cash, whose answer is lost, and the box then shows the refund as `ended`. */
    async function lostCash(ended: InvoiceCorrectionView, card: Partial<RefundableTender> = {}) {
      const api = fakeGiveBackApi({ ...VIEW, underWay: START });
      api.getRefundableTenders.mockResolvedValue([
        cashWith("2.00"),
        { ...depositCard("4.00"), ...card },
      ]);
      api.giveInvoiceCorrectionCash.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const el = await mount(api);
      await choose(el, "cash");
      await vi.waitFor(() =>
        expect(foot(el)!.querySelector("wt-form-actions")?.error).toBe(t("give_back.uw_unknown")),
      );
      expect(told(el)).toEqual([]);
      expect(find(el, "[data-cash-unknown]")).toBeNull();
      api.getInvoiceCorrection.mockResolvedValue(ended);
      const replayed = { correction: ended, refunds: [], replayed: true };
      return { api, el, replayed };
    }
    const sentCash = (api: Api) => api.giveInvoiceCorrectionCash.mock.calls;

    it.each(ENDED)("Check again says it, ended %s", async (_name, ended, heading) => {
      const { api, el, replayed } = await lostCash(ended);
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce(replayed);
      await choose(el, "check");
      expect((await shown(el)).heading).toBe(heading);
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
      const [first, again] = sentCash(api);
      expect(again).toEqual(first);
    });

    it("a card refund that ends it says it", async () => {
      const { api, el, replayed } = await lostCash(FILED);
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce(replayed);
      api.refundTransaction.mockResolvedValueOnce(
        refundAnswer({ saleId: "deposit", state: "completed", appliedAmount: "4.00" }),
      );
      await choose(el, "card");
      expect((await shown(el)).heading).toBe("€6.00 refunded");
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
    });

    it("stays said when the same Check again has another card refund answered", async () => {
      const { api, el, replayed } = await lostCash(FILED, { pendingRefundId: "refund-1" });
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce(replayed);
      api.retryTenderRefund.mockResolvedValueOnce(refundAnswer({ state: "completed" }));
      await choose(el, "check");
      await shown(el);
      expect(api.retryTenderRefund).toHaveBeenCalledOnce();
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
    });

    it("says only how the refund ended when the cash was never paid out", async () => {
      const { api, el } = await lostCash(open({ state: "filed", moneyBack: "6.00", left: "0.00" }));
      api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
        code: "invoice_correction.not_open",
        status: 409,
      });
      await choose(el, "check");
      expect(await shown(el)).toEqual({
        title: "Refunded",
        mark: true,
        heading: "€6.00 refunded",
        details: [],
        error: "",
        buttons: BACK,
      });
      expect(sentCash(api)).toHaveLength(2);
      expect(api.listApprovers).not.toHaveBeenCalled();
    });

    it("asks for a PIN, and does not say Refunded, when the cash sent again needs one", async () => {
      const { api, el, replayed } = await lostCash(FILED);
      api.giveInvoiceCorrectionCash
        .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
        .mockResolvedValueOnce(replayed);
      await choose(el, "check");
      await vi.waitFor(() => expect(find(el, "till-supervisor-override-dialog")).not.toBeNull());
      expect(find(el, "[data-back]")).not.toBeNull();
      const override = { personId: "boss", pin: "1234" };
      find(el, "till-supervisor-override-dialog")!.dispatchEvent(
        new CustomEvent("override-confirm", { detail: override }),
      );
      expect((await shown(el)).heading).toBe("€6.00 refunded");
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
      const [first, , approved] = sentCash(api);
      expect(approved).toEqual([first![0], { ...first![1], override }]);
    });

    it("stays under way while the cash sent again has no answer either, then says it", async () => {
      const { api, el, replayed } = await lostCash(FILED);
      api.giveInvoiceCorrectionCash
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(replayed);
      await choose(el, "check");
      await vi.waitFor(() => expect(sentCash(api)).toHaveLength(2));
      await vi.waitFor(() =>
        expect(foot(el)!.querySelector("wt-form-actions")?.error).toBe(t("give_back.uw_unknown")),
      );
      expect(find(el, "[data-back]")).not.toBeNull();
      expect(told(el)).toEqual([]);
      await choose(el, "check");
      expect((await shown(el)).heading).toBe("€6.00 refunded");
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
    });

    it("offers no Stop here while the refund is open, until the cash is sent again", async () => {
      const { api, el, replayed } = await lostCash(open({ fileNow: SPLIT }));
      await step(el, "check", "€4.00");
      expect(sentCash(api)).toHaveLength(1);
      expect(find(el, "[data-choice=stop]")).toBeNull();
      expect(find(el, "[data-cash-unknown]")!.textContent!.trim()).toBe(t("give_back.uw_unknown"));
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce(replayed);
      await step(el, "cash", "€4.00");
      expect(told(el)).toEqual(["Check that the customer has their €2.00 in cash."]);
      expect(find(el, "[data-choice=stop]")).not.toBeNull();
      expect(find(el, "[data-cash-unknown]")).toBeNull();
    });
  });

  describe("by a first press that leaves its correction open", () => {
    const LEFT = open({
      gross: "25.00",
      moneyBack: "20.00",
      left: "5.00",
      fileNow: SPLIT,
    });
    const leaves = (parts: Part[] = [], underWay = LEFT) =>
      answer([...parts, correction("25.00", "pending", "20.00")], { underWay });

    it("names the cash in the correction", async () => {
      const el = await pressed("cash", leaves());
      await vi.waitFor(() => expect(told(el)).toEqual(["Give the customer €20.00 in cash."]));
      expect(root(el).querySelector("[data-outcome]")).toBeNull();
    });

    it("names all the press's cash once, until the next cash, which it is not added to", async () => {
      const api = fakeGiveBackApi();
      api.giveBack.mockResolvedValueOnce(leaves([refund("3.00")]));
      const el = await press(api);
      await vi.waitFor(() => expect(told(el)).toEqual(["Give the customer €23.00 in cash."]));
      expect(text(find(el, "[data-back]"))).toBe("€23.00 refunded so far, of €28.00.");
      expect(root(el).querySelector("[data-outcome]")).toBeNull();
      cashLeaves(api, {
        ...LEFT,
        state: "filed",
        receiptPrint: NOT_QUEUED_HERE,
        moneyBack: "25.00",
        left: "0.00",
      });
      await choose(el, "cash");
      expect(await shown(el)).toMatchObject({
        heading: "€28.00 refunded in cash",
        details: ["!Give the customer €5.00 in cash.", "€23.00 refunded in cash"],
        error: NO_PRINTER(),
      });
      expect(told(el)).toHaveLength(1);
    });

    it("is not said again by Stop here", async () => {
      const api = fakeGiveBackApi();
      api.giveBack.mockResolvedValueOnce(leaves([refund("3.00")]));
      api.fileInvoiceCorrection.mockResolvedValue({
        ...LEFT,
        state: "filed",
        receiptPrint: NOT_QUEUED_HERE,
      });
      const el = await press(api);
      await choose(el, "stop");
      expect(await shown(el)).toMatchObject({
        heading: "€23.00 refunded in cash",
        details: ["€3.00 refunded in cash"],
        error: NO_PRINTER(),
      });
    });

    /** A cash press whose lost answer is sent again and comes back as `later`. */
    async function sentAgain(later: GiveBackOutcome) {
      const api = fakeGiveBackApi();
      api.giveBack
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce({ ...later, replayed: true });
      const el = await press(api);
      await vi.waitFor(() => expect(find(el, "[data-send-again]")).not.toBeNull());
      find(el, "[data-send-again]")!.click();
      await vi.waitFor(() => expect(find(el, "[data-send-again]")).toBeNull());
      return el;
    }

    it("leaves out what another till gave at the same moment before its lost answer was sent again", async () => {
      const leg = (id: string, appliedAmount: string) =>
        refundAnswer({ id, tenderId: "cash-1", state: "completed", appliedAmount });
      const legs = [leg("refund-1", "20.00"), leg("refund-2", "4.00")];
      const el = await sentAgain(leaves([], { ...LEFT, moneyBack: "24.00", left: "1.00", legs }));
      await vi.waitFor(() =>
        expect(told(el)).toEqual(["Check that the customer has their €20.00 in cash."]),
      );
    });

    it("is only its own when another till finished the refund before its lost answer was sent again", async () => {
      const parts = [refund("3.00"), correction("25.00", "completed", "20.00")];
      expect(await shown(await sentAgain(answer(parts)))).toEqual({
        title: "Refunded",
        mark: true,
        heading: "€28.00 refunded",
        details: ["!Check that the customer has their €23.00 in cash."],
        error: NO_PRINTER(),
        buttons: BACK,
      });
    });

    it("is part of a part refund when another till stopped it before its lost answer was sent again", async () => {
      const parts = [{ ...correction("20.00", "completed", "20.00"), left: "5.00" }];
      expect(await shown(await sentAgain(answer(parts)))).toMatchObject({
        title: "Partly refunded",
        mark: false,
        heading: "€20.00 refunded in cash",
        details: ["!Check that the customer has their €20.00 in cash."],
        error: NO_PRINTER(),
      });
    });

    it.each([
      ["with some left", "20.00", "5.00", "Partly refunded", "€20.00 refunded in cash"],
      ["with another till's money", "24.00", "1.00", "Partly refunded", "€24.00 refunded"],
      ["with all the money back", "20.00", undefined, "Refunded", "€20.00 refunded in cash"],
    ])(
      "is still said when the refund was ended unrecorded before its lost answer was sent again, %s",
      async (_name, back, left, title, heading) => {
        const parts = [
          { ...correction(back, "failed", "20.00"), ...(left !== undefined && { left }) },
        ];
        expect(await shown(await sentAgain(answer(parts)))).toEqual({
          title,
          mark: false,
          heading,
          details: [
            "!Check that the customer has their €20.00 in cash.",
            "!The refund could not be recorded.",
          ],
          error: "",
          buttons: BACK,
        });
      },
    );

    it("says what a card's press gave back when the refund was ended unrecorded", async () => {
      const parts = [{ ...correction("20.00", "failed"), left: "5.00" }];
      expect(await shown(await pressed("card-1", answer(parts)))).toMatchObject({
        title: "Partly refunded",
        heading: "€20.00 refunded on card ··4242",
        details: ["!The refund could not be recorded."],
      });
    });

    it("is not said by a card's press, nor once the window is opened again", async () => {
      const card = await pressed(
        "card-1",
        answer([correction("25.00", "pending")], { underWay: LEFT }),
      );
      await vi.waitFor(() => expect(find(card, "[data-back]")).not.toBeNull());
      expect(told(card)).toEqual([]);
      cleanupWidgets();
      const el = await mount(fakeGiveBackApi({ ...VIEW, underWay: LEFT }));
      await vi.waitFor(() => expect(find(el, "[data-back]")).not.toBeNull());
      expect(told(el)).toEqual([]);
    });
  });
});

describe("what a press gave back, counted with the correction it left open", () => {
  /** The open refund's own lines, in order, above its choices. */
  const lines = (el: TillGiveBackDialog) =>
    [...view(el)!.shadowRoot!.querySelectorAll(".body-step > p")].map(text);
  /** Everything the window says but its foot and bar. */
  const body = (el: TillGiveBackDialog) =>
    `${text(root(el).querySelector(".body"))} ${text(view(el)!.shadowRoot!.querySelector(".body-step"))}`;
  const opened = (el: TillGiveBackDialog) =>
    vi.waitFor(() => expect(find(el, "[data-choice=cancel], [data-choice=stop]")).not.toBeNull());

  it.each([
    ["card-1", false, []],
    ["card-1", true, []],
    ["cash", false, ["Give the customer €2.00 in cash."]],
  ])("is one total, %s, separate terminal %s", async (way, manual, cash) => {
    const el = await pressed(
      way,
      answer([refund("2.00"), correction("6.00", "pending")], {
        underWay: open({ moneyBack: "0.00", left: "6.00" }),
      }),
      [CASH, { ...CARD, manual }],
    );
    await opened(el);
    expect(lines(el)).toEqual(["€2.00 refunded so far, of €8.00.", ...cash, "Cash"]);
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
    expect(find(el, "[data-back]")!.getAttribute("role")).toBe("status");
    expect(body(el)).not.toContain("€0.00");
    for (const line of view(el)!.shadowRoot!.querySelectorAll(".body-step > p"))
      expect(getComputedStyle(line).textAlign).toBe("start");
  });

  it("is one total in Spanish", async () => {
    setLocale("es-ES");
    const el = await pressed(
      "cash",
      answer([refund("18.50"), correction("6.50", "pending")], {
        underWay: open({ gross: "6.50", moneyBack: "0.00", left: "6.50" }),
      }),
    );
    await opened(el);
    expect(lines(el)).toEqual([...SPANISH_UNDER_WAY, t("tender.cash")]);
  });

  it("counts what the correction gave back too, also where Stop here says what it keeps", async () => {
    const el = await pressed(
      "cash",
      answer([refund("18.50"), correction("6.50", "pending", "2.00")], {
        underWay: open({
          gross: "6.50",
          moneyBack: "2.00",
          left: "4.50",
          fileNow: { ...SPLIT, gross: "2.00" },
        }),
      }),
    );
    await opened(el);
    expect(lines(el)).toEqual([
      "€20.50 refunded so far, of €25.00.",
      "Give the customer €20.50 in cash.",
      "Cash",
    ]);
    expect(text(find(el, "[data-hint=stop]"))).toBe(
      "Keeps the €20.50 already refunded; refunds no more.",
    );
  });

  it("counts only the open part when the window opens again", async () => {
    const el = await mount(
      fakeGiveBackApi({ ...VIEW, underWay: open({ moneyBack: "0.00", left: "6.00" }) }),
    );
    await opened(el);
    expect(lines(el)).toEqual(["€0.00 refunded so far, of €6.00.", "Cash"]);
  });

  it("has its refusal in the foot, with its recovery link, until the view has a message", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(
      answer([refund("2.00"), correction("6.00", "pending")], {
        underWay: open({ moneyBack: "0.00", left: "6.00" }),
        refusal: CONFLICT,
      }),
    );
    const el = await press(api);
    const actions = () => foot(el)?.querySelector("wt-form-actions");
    await vi.waitFor(() => expect(actions()?.error).toBe(t("recovery.issuance_stopped")));
    expect(actions()!.querySelector("[data-recovery]")!.getAttribute("href")).toBe(
      "/recovery/fiscal-conflict",
    );
    expect(text(find(el, "[data-back]"))).toBe("€2.00 refunded so far, of €8.00.");
    api.getInvoiceCorrection.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await choose(el, "check");
    await vi.waitFor(() => expect(actions()?.error).toBe(t("give_back.read_failed")));
    expect(actions()!.querySelector("[data-recovery]")).toBeNull();
  });
});

describe("a card refund sent in two parts", () => {
  const lost = () => new TypeError("Failed to fetch");
  const FIRST = (state: Part["state"]) =>
    answer([refund("2.00", state), correction("3.00", "not_started")], { rest: REST });
  const again = async (el: TillGiveBackDialog, button: string) => {
    await vi.waitFor(() => expect(find(el, button)).toMatchObject({ disabled: false }));
    find(el, button)!.click();
  };
  const WHOLE = { title: "Refunded", heading: "€5.00 refunded on card ··4242", details: [] };
  /** A press whose first part is `state`, with its rest saved. */
  async function firstPart(state: Part["state"], ...answers: (GiveBackOutcome | Error)[]) {
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(FIRST(state));
    for (const next of answers)
      if (next instanceof Error) api.giveBack.mockRejectedValueOnce(next);
      else api.giveBack.mockResolvedValueOnce(next);
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    return { api, el };
  }
  const reopened = (api: Api) => {
    cleanupWidgets();
    return mount(api);
  };

  it.each(["pending", "completed"] as const)(
    "ends on one amount when the window closes before the rest is sent, its first part %s",
    async (state) => {
      const { api } = await firstPart(state);
      const el = await reopened(api);
      await again(el, "[data-check-again]");
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      expect(await shown(el)).toMatchObject(WHOLE);
    },
  );

  it("still says what went back when the window opens again on a rest that waits", async () => {
    const { api } = await firstPart("completed");
    expect(await shown(await reopened(api))).toMatchObject({
      heading: "€3.00 still waiting",
      details: ["€2.00 refunded on card ··4242"],
    });
  });

  it.each([false, true])(
    "ends on one amount when the rest's lost answer is sent again (window reopened: %s)",
    async (reopen) => {
      const { api, el: first } = await firstPart("pending", lost());
      await again(first, "[data-check-again]");
      await vi.waitFor(() => expect(find(first, "[data-send-again]")).not.toBeNull());
      const el = reopen ? await reopened(api) : first;
      await again(el, "[data-send-again]");
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(3));
      expect(await shown(el)).toMatchObject(WHOLE);
    },
  );

  it.each([false, true])(
    "adds up a rest that leaves another (window reopened before the last: %s)",
    async (reopen) => {
      const { api, el: first } = await firstPart(
        "pending",
        answer([refund("1.00", "pending"), correction("2.00", "not_started")], {
          rest: { ...REST, amount: "2.00" },
        }),
      );
      await again(first, "[data-check-again]");
      await vi.waitFor(() => expect(text(find(first, "wt-amount-block"))).toContain("€3.00 still"));
      const el = reopen ? await reopened(api) : first;
      expect((await shown(el)).details[0]).toBe("€2.00 refunded on card ··4242");
      await again(el, "[data-check-again]");
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(3));
      expect(await shown(el)).toMatchObject(WHOLE);
    },
  );

  it.each([
    ["sif.allocation_invalid", false],
    ["sif.allocation_invalid", true],
    ["give_back.changed", false],
  ])(
    "keeps the amount back and the rest to send when Send again is refused %s (window reopened: %s)",
    async (code, reopen) => {
      const conflict = code === CONFLICT.code;
      const refusal = { ...(conflict && CONFLICT.params), code, status: 409 };
      const { api, el: first } = await firstPart("completed", lost());
      api.giveBack.mockRejectedValueOnce(refusal);
      await again(first, "[data-check-again]");
      await vi.waitFor(() => expect(find(first, "[data-send-again]")).not.toBeNull());
      const el = reopen ? await reopened(api) : first;
      await again(el, "[data-send-again]");
      expect(await shown(el)).toEqual({
        title: "Refund waiting",
        mark: false,
        heading: "€3.00 still waiting",
        details: ["€2.00 refunded on card ··4242"],
        error: conflict
          ? "New invoices are stopped."
          : "What can be refunded on this receipt changed since it was checked.",
        buttons: ["Refund the rest", "Back to the receipt"],
      });
      expect(foot(el)!.querySelector("[data-recovery]") !== null).toBe(conflict);
      await again(el, "[data-check-again]");
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(4));
      expect(await shown(el)).toMatchObject(WHOLE);
    },
  );
});

describe("a refund SumUp already made", () => {
  const elsewhere = (money: string) => ({ code: "tender.refunded_elsewhere", params: { money } });

  it("is what the red line says when another part went back", async () => {
    const el = await pressed(
      "card-1",
      answer([refund("10.00"), correction("0.00", "failed")], { refusal: elsewhere("15.00") }),
    );
    expect(await shown(el)).toMatchObject({
      title: "Partly refunded",
      heading: "€10.00 refunded on card ··4242",
      details: [],
      error: "SumUp shows €15.00 already refunded.",
    });
  });

  it("is found by Check again, which drops the rest", () => {
    const asked = {
      kind: "done" as const,
      outcome: answer([refund("2.00", "pending"), correction("3.00", "not_started")], {
        rest: REST,
      }),
      way: "card-1",
      notice: null,
    };
    const after = afterCheck(asked, { state: "failed", returned: "25.00" });
    expect(after.outcome).toMatchObject({ refusal: elsewhere("25.00"), rest: null });
    expect(after.outcome.parts[0]!.state).toBe("failed");
    expect(after.notice).toBeNull();
  });
});

describe("a refund still waiting", () => {
  const waiting = (rest: GiveBackRequest | null) =>
    pressed(
      "card-1",
      answer([refund("2.00", "pending"), ...(rest ? [correction("3.00", "not_started")] : [])], {
        rest,
      }),
    );

  it.each([
    [null, "€2.00 still waiting", []],
    [
      REST,
      "€5.00 still waiting",
      ["€3.00 is not refunded yet: it follows when the card company answers."],
    ],
  ])(
    "says the card company has not answered after Check again (rest %o)",
    async (rest, heading, after) => {
      const el = await waiting(rest);
      await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
      (el.api as Api).getTenderRefund.mockResolvedValue({ state: "pending" });
      find(el, "[data-check-again]")!.click();
      await vi.waitFor(() =>
        expect(text(find(el, "[data-outcome]"))).toContain("has not answered yet"),
      );
      expect(await shown(el)).toEqual({
        title: "Refund waiting",
        mark: false,
        heading,
        details: ["The card company has not answered yet.", ...after],
        error: "",
        buttons: ["Check again", "Back to the receipt"],
      });
    },
  );

  it("puts a failure of Check again in the foot, with its recovery link, until the next press", async () => {
    const el = await waiting(REST);
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    const api = el.api as Api;
    api.getTenderRefund.mockRejectedValueOnce({
      ...CONFLICT.params,
      code: CONFLICT.code,
      status: 409,
    });
    find(el, "[data-check-again]")!.click();
    await vi.waitFor(() =>
      expect(foot(el)!.querySelector("wt-form-actions")?.error).toEqual([
        t("recovery.issuance_stopped"),
      ]),
    );
    expect(foot(el)!.querySelector("[data-recovery]")!.getAttribute("href")).toBe(
      "/recovery/fiscal-conflict",
    );
    expect((await shown(el)).details).toHaveLength(2);
    api.getTenderRefund.mockResolvedValue({ state: "pending" });
    find(el, "[data-check-again]")!.click();
    await vi.waitFor(() =>
      expect(text(find(el, "[data-outcome]"))).toContain("has not answered yet"),
    );
    expect(foot(el)!.querySelector("wt-form-actions")).toBeNull();
  });
});

describe("the result's look", () => {
  const finishedLater = () =>
    underWay(open({ moneyBack: "6.00", left: "0.00", fileNow: SPLIT }), "finish", FILED);

  it.each([
    ["first press", () => pressed("card-1", answer([refund("5.00")]))],
    ["finished later", finishedLater],
  ])("draws Paid's mark 32 px under the bar, %s", async (_name, reach) => {
    await page.viewport(390, 844);
    const el = await reach();
    await shown(el);
    const mark = find(el, ".large-success-mark")!;
    expect(mark.getBoundingClientRect()).toMatchObject({ width: 56, height: 56 });
    expect(mark.querySelector("wt-icon")!.getBoundingClientRect()).toMatchObject({
      width: 32,
      height: 32,
    });
    const bar = root(el).querySelector("wt-top-bar")!.getBoundingClientRect();
    expect(mark.getBoundingClientRect().top - bar.bottom).toBeCloseTo(32, 0);
  });

  it("draws the foot's message on the foot's own colour, painting nothing behind it", async () => {
    const el = await pressed("card-1", answer([refund("5.00", "failed")], { refusal: DECLINED }));
    await vi.waitFor(() =>
      expect(foot(el)?.querySelector("wt-form-actions")?.error).toEqual([
        codeMessage("give_back.refund_failed", "en"),
      ]),
    );
    const line = foot(el)!.querySelector("wt-form-actions")!;
    expect(getComputedStyle(line).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    for (const part of line.shadowRoot!.querySelectorAll("*"))
      expect(getComputedStyle(part).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("starts a heading with no mark where the mark would be", async () => {
    await page.viewport(390, 844);
    const el = await underWay(UNDER_WAY, "stop", {
      ...UNDER_WAY,
      state: "filed",
      receiptPrint: NOT_QUEUED_HERE,
    });
    await shown(el);
    const bar = root(el).querySelector("wt-top-bar")!.getBoundingClientRect();
    const heading = find(el, "wt-amount-block")!.shadowRoot!.querySelector("strong")!;
    expect(heading.getBoundingClientRect().top - bar.bottom).toBeCloseTo(32, 0);
  });

  it("stacks the buttons on an upright phone and puts the main one last, side by side, on a sideways one", async () => {
    await page.viewport(390, 844);
    const el = await finishedLater();
    await shown(el);
    const boxes = () => footButtons(el).map((button) => button.getBoundingClientRect());
    const [main, other] = boxes();
    expect(main!.bottom).toBeLessThan(other!.top);
    expect(main!.width).toBe(other!.width);

    await page.viewport(844, 390);
    await vi.waitFor(() => expect(footButtons(el).map(text)).toEqual([...BACK].reverse()));
    const [left, right] = boxes();
    expect(left!.top).toBe(right!.top);
    expect(left!.right).toBeLessThan(right!.left);
    expect(left!.width).toBeCloseTo(right!.width, 0);
    const mark = find(el, ".large-success-mark")!.getBoundingClientRect();
    const bar = root(el).querySelector("wt-top-bar")!.getBoundingClientRect();
    expect(mark).toMatchObject({ width: 44, height: 44 });
    expect(mark.top - bar.bottom).toBeCloseTo(8, 0);
  });

  it("moves focus to the result after Finish, drawing no ring", async () => {
    const api = fakeGiveBackApi({
      ...VIEW,
      underWay: open({ moneyBack: "6.00", left: "0.00", fileNow: SPLIT }),
    });
    api.fileInvoiceCorrection.mockResolvedValue(FILED);
    const el = await mount(api);
    await vi.waitFor(() => expect(find(el, "[data-choice=finish]")).not.toBeNull());
    find(el, "[data-choice=finish]")!.focus();
    pastEarlyPress();
    await userEvent.keyboard("{Enter}");
    await shown(el);
    await vi.waitFor(() =>
      expect(view(el)!.shadowRoot!.activeElement).toBe(find(el, "[data-outcome]")),
    );
    expect(getComputedStyle(find(el, "[data-outcome]")!).outlineStyle).toBe("none");
  });
});

describe("the foot's buttons", () => {
  const manualPress = (over: Partial<Api> = {}) => {
    const api = {
      ...fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] }),
      ...over,
    };
    api.previewGiveBack.mockImplementation(async (_id, request) => ({
      ...previewFor(request),
      manual: true,
    }));
    return press(api, "card-1");
  };
  async function manualLeg(api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY })) {
    api.getRefundableTenders.mockResolvedValue([{ ...cardWith("12.00"), manual: true }]);
    const el = await mount(api, { capabilities: ["take-cash", "hand-keyed-card-payment"] });
    await choose(el, "card");
    await vi.waitFor(() => expect(find(el, "[data-terminal]")).not.toBeNull());
    return el;
  }
  /** A card refund of a correction, sent and never answered. */
  async function lostCard() {
    const api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY });
    api.getRefundableTenders.mockResolvedValue([cardWith("12.00")]);
    api.refundTransaction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await mount(api);
    await choose(el, "card");
    await vi.waitFor(() => expect(find(el, "[data-send-again]")).not.toBeNull());
    return el;
  }
  const stopped = () =>
    underWay(UNDER_WAY, "stop", { ...UNDER_WAY, state: "filed", receiptPrint: NOT_QUEUED_HERE });

  it("Find a bill closes the window towards the list once finished later", async () => {
    const el = await stopped();
    await shown(el);
    const closed = vi.fn();
    el.addEventListener("give-back-close", (event) => closed((event as CustomEvent).detail));
    find(el, "[data-find-bill]")!.click();
    await vi.waitFor(() =>
      expect(closed).toHaveBeenCalledExactlyOnceWith({ destination: "find-bill" }),
    );
  });

  it.each([
    [
      "a press with no answer",
      async () => {
        const api = fakeGiveBackApi();
        api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        return press(api);
      },
      ["Send again", "Cancel"],
    ],
    ["the separate terminal", () => manualPress(), ["Record the refund", "Back"]],
    [
      "a refund under way",
      () => mount(fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY })),
      ["Close", "Refund €4.00"],
    ],
    [
      "the separate terminal of a refund under way",
      () => manualLeg(),
      ["Record the refund", "Back"],
    ],
    [
      "a receipt with a card refund waiting",
      () => mount(fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, pending: true }] })),
      ["Check again"],
    ],
    ["a card refund under way whose answer was lost", () => lostCard(), ["Send again", "Close"]],
  ])("are pinned there for %s", async (_name, reach, buttons) => {
    const el = await reach();
    await vi.waitFor(() => expect(footButtons(el).map(text)).toEqual(buttons));
    expect(root(el).querySelector(".body wt-form-actions")).toBeNull();
    expect(view(el)?.shadowRoot!.querySelector("wt-form-actions") ?? null).toBeNull();
  });

  it.each([
    ["the first press", manualPress],
    ["a refund under way", manualLeg],
  ])(
    "disables the separate terminal's Back while the refund is recorded, %s",
    async (_n, reach) => {
      const el = await reach();
      const api = el.api as Api;
      const never = () => new Promise<never>(() => {});
      api.giveBack.mockImplementationOnce(never);
      api.refundTransaction.mockImplementationOnce(never);
      await vi.waitFor(() => expect(find(el, "[data-terminal]")).not.toBeNull());
      expect(find(el, "[data-terminal-back]")).toMatchObject({ disabled: false });
      find(el, "wt-switch[name=terminal-done]")!.shadowRoot!.querySelector("input")!.click();
      await el.updateComplete;
      await view(el)?.updateComplete;
      find(el, "[data-record]")!.click();
      await vi.waitFor(() =>
        expect(api.giveBack.mock.calls.length + api.refundTransaction.mock.calls.length).toBe(1),
      );
      await vi.waitFor(() =>
        expect(find(el, "[data-terminal-back]")).toMatchObject({ disabled: true }),
      );
    },
  );

  it("shows Send again busy and Close disabled while a lost card refund is sent again", async () => {
    const el = await lostCard();
    const api = el.api as Api;
    let release!: () => void;
    api.refundTransaction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(refundAnswer({ state: "completed", appliedAmount: "4.00" }));
        }),
    );
    expect(footButtons(el).map((button) => button.variant)).toEqual(["primary", "secondary"]);
    const again = foot(el)!.querySelector<HTMLElement>("[data-send-again]")!;
    again.click();
    await vi.waitFor(() => expect(again).toMatchObject({ loading: true, disabled: true }));
    expect(foot(el)!.querySelector("[data-close]")).toMatchObject({ disabled: true });
    release();
    await vi.waitFor(() => expect(footButtons(el).map(text)).toEqual(["Close"]));
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
  });
});
