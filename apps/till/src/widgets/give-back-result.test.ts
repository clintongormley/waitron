import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { GiveBackOutcome, GiveBackRequest } from "../api/give-back-types.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { NO_RECEIPT_PRINTER } from "./give-back-steps.js";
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
  ...over,
});
const refund = (amount: string, state: Part["state"] = "completed"): Part => ({
  kind: "refund",
  amount,
  state,
  refundId: "refund-1",
});
const correction = (amount: string, state: Part["state"]): Part => ({
  kind: "correction",
  amount,
  state,
  correctionId: "correction-1",
});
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
/** What the under-way view's next cash press, for `amount`, leaves of the correction. */
const cashLeaves = (api: Api, after: InvoiceCorrectionView) =>
  api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
    correction: after,
    refunds: [],
    replayed: false,
  });
async function choose(el: TillGiveBackDialog, choice: string) {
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
const FILED = open({ state: "filed", moneyBack: "6.00", left: "0.00" });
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
      details: [NO_PRINTER()],
      error: "",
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
    () => pressed("cash", answer([correction("5.00", "completed")])),
    {
      title: "Refunded",
      mark: true,
      heading: "€5.00 refunded in cash",
      details: ["!Give the customer €5.00 in cash.", NO_PRINTER()],
      error: "",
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
        answer([refund("2.00"), correction("3.00", "failed")], { refusal: DECLINED }),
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
        answer([refund("2.00", "pending"), correction("3.00", "failed")], { refusal: DECLINED }),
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
      details: [NO_PRINTER()],
      error: "",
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
      details: ["!Give the customer €6.00 in cash.", NO_PRINTER()],
      error: "",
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
      details: ["!Give the customer €4.00 in cash.", "€2.00 refunded", NO_PRINTER()],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a full invoice's refund finished later",
    () =>
      underWay(open({ moneyBack: "6.00", left: "0.00", fileNow: SPLIT }), "finish", {
        ...FILED,
        corrective: sentCorrective({ medium: "a4" }),
      }),
    {
      title: "Refunded",
      mark: true,
      heading: "€6.00 refunded",
      details: ["The invoice correction for Acme SL (−⁠€4.50) is printing."],
      error: "",
      buttons: BACK,
    },
  ],
  [
    "a refund stopped part-way",
    () => underWay(UNDER_WAY, "stop", { ...UNDER_WAY, state: "filed" }),
    {
      title: "Partly refunded",
      mark: false,
      heading: "€2.00 refunded",
      details: [NO_PRINTER()],
      error: "",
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
        fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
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
        fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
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

const RESULT_WORDS = [
  "give_back.refunded",
  "give_back.result_partial",
  "give_back.result_waiting",
  "give_back.result_failed",
  "give_back.result_cancelled",
  "give_back.nothing_refunded",
  "give_back.refunded_card",
  "give_back.refunded_card_any",
  "give_back.refunded_cash",
  "give_back.refunded_terminal",
  "give_back.refunded_any",
  "give_back.waiting_amount",
] as const;

/** The Spanish for an English title or heading, with its amount and card. */
function inSpanish(english: string): string {
  const [, euros, rest = english] = /^\u20ac(\d+\.\d\d) (.*)$/.exec(english) ?? [];
  const card = /\u00b7\u00b7\d+$/.exec(english)?.[0] ?? "";
  const word = (key: (typeof RESULT_WORDS)[number], amount: string) =>
    t(key).replace("{amount}", amount).replace("{card}", card);
  setLocale("en");
  const key = RESULT_WORDS.find(
    (each) => word(each, "").trim() === rest && t(each).includes("{amount}") === !!euros,
  );
  setLocale("es-ES");
  const spanish = word(key!, `${euros?.replace(".", ",")} \u20ac`);
  setLocale("en");
  expect(spanish).not.toBe(english);
  return spanish;
}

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

  it.each(ENDINGS)("in Spanish, %s", async (_name, reach, expected) => {
    const title = inSpanish(expected.title);
    const heading = inSpanish(expected.heading);
    setLocale("es-ES");
    const seen = await shown(await reach());
    expect([seen.title, seen.heading]).toEqual([title, heading]);
    expect(seen.buttons).toContain(t("give_back.back_receipt"));
    expect(seen.details.join(" ")).not.toMatch(/refunded|customer|waiting/);
  });
});

describe("a refund given in more than one step", () => {
  /** €18.50 from `way`, then the correction's €6.50 in the cash presses `cash`. */
  async function inSteps(way: string, cash: string[]) {
    const gross = "6.50";
    let left = 6.5;
    const start = open({ gross, moneyBack: "0.00", left: gross });
    const api = fakeGiveBackApi();
    api.getRefundableTenders.mockImplementation(async () => [
      {
        ...WAITING_TENDER,
        tenderId: "cash-1",
        method: "cash",
        pendingRefundId: null,
        appliedRemaining: cash[0]!,
      },
    ]);
    api.giveBack.mockResolvedValueOnce(
      answer([refund("18.50"), correction(gross, "pending")], { underWay: start }),
    );
    const el = await press(api, way);
    const sent: string[] = [];
    api.giveInvoiceCorrectionCash.mockImplementation(async (_id, request) => {
      sent.push(request.amount);
      left -= Number(request.amount);
      const next = cash[sent.length];
      if (next !== undefined)
        api.getRefundableTenders.mockImplementation(async () => [
          {
            ...WAITING_TENDER,
            tenderId: "cash-1",
            method: "cash",
            pendingRefundId: null,
            appliedRemaining: next,
          },
        ]);
      return {
        correction: open({
          gross,
          moneyBack: (6.5 - left).toFixed(2),
          left: left.toFixed(2),
          state: left === 0 ? "filed" : "open",
        }),
        refunds: [],
        replayed: false,
      };
    });
    for (const [index, amount] of cash.entries()) {
      await vi.waitFor(() =>
        expect(text(find(el, "[data-choice=cash]"))).toBe(`Refund €${amount} in cash`),
      );
      await choose(el, "cash");
      await vi.waitFor(() => expect(sent).toHaveLength(index + 1));
    }
    expect(sent).toEqual(cash);
    return shown(el);
  }

  it("cash twice: one total, and only the last cash is to be handed over", async () => {
    expect(await inSteps("cash", ["6.50"])).toMatchObject({
      title: "Refunded",
      mark: true,
      heading: "€25.00 refunded in cash",
      details: ["!Give the customer €6.50 in cash.", "€18.50 refunded in cash", NO_PRINTER()],
    });
  });

  it("card, then cash: one total naming no way, and what went on the card", async () => {
    expect(await inSteps("card-1", ["6.50"])).toMatchObject({
      mark: true,
      heading: "€25.00 refunded",
      details: [
        "!Give the customer €6.50 in cash.",
        "€18.50 refunded on card ··4242",
        NO_PRINTER(),
      ],
    });
  });

  it("cash three times: the first two together, and only the last to be handed over", async () => {
    expect(await inSteps("cash", ["5.00", "1.50"])).toMatchObject({
      mark: true,
      heading: "€25.00 refunded in cash",
      details: ["!Give the customer €1.50 in cash.", "€23.50 refunded in cash", NO_PRINTER()],
    });
  });

  it("card, then cash twice: says what each way gave before the last cash", async () => {
    expect(await inSteps("card-1", ["5.00", "1.50"])).toMatchObject({
      heading: "€25.00 refunded",
      details: [
        "!Give the customer €1.50 in cash.",
        "€18.50 refunded on card ··4242",
        "€5.00 refunded in cash",
        NO_PRINTER(),
      ],
    });
  });

  it("cash, then a card that finishes it: no cash is to be handed over again", async () => {
    const before = open({ gross: "6.00", moneyBack: "0.00", left: "6.00" });
    const api = fakeGiveBackApi({ ...VIEW, underWay: before });
    const tender = { ...WAITING_TENDER, pendingRefundId: null, appliedRemaining: "4.00" };
    api.getRefundableTenders.mockResolvedValue([
      { ...tender, tenderId: "cash-1", method: "cash", last4: null, appliedRemaining: "2.00" },
      tender,
    ]);
    cashLeaves(api, open({ moneyBack: "2.00", left: "4.00" }));
    const el = await mount(api);
    await choose(el, "cash");
    await vi.waitFor(() => expect(text(find(el, "[data-left]"))).toContain("€4.00"));
    api.refundTransaction.mockResolvedValueOnce(
      refundAnswer({ state: "completed", appliedAmount: "4.00" }),
    );
    api.getInvoiceCorrection.mockResolvedValue(FILED);
    await choose(el, "card");
    expect(await shown(el)).toMatchObject({
      title: "Refunded",
      heading: "€6.00 refunded",
      details: [],
    });
  });

  it("a card refund and the rest sent after it: one total on the card", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(
      answer([refund("2.00", "pending"), correction("3.00", "not_started")], { rest: REST }),
    );
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    find(el, "[data-check-again]")!.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(find(el, ".large-success-mark")).not.toBeNull());
    expect(await shown(el)).toMatchObject({
      heading: "€5.00 refunded on card ··4242",
      details: ["€2.00 refunded on card ··4242"],
      buttons: BACK,
    });
  });

  it("keeps the total when the rest's answer was lost and it was sent again", async () => {
    const api = fakeGiveBackApi();
    api.giveBack
      .mockResolvedValueOnce(
        answer([refund("2.00"), correction("3.00", "not_started")], { rest: REST }),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    find(el, "[data-check-again]")!.click();
    await vi.waitFor(() => expect(find(el, "[data-send-again]")).not.toBeNull());
    find(el, "[data-send-again]")!.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(3));
    expect(await shown(el)).toMatchObject({ heading: "€5.00 refunded on card ··4242" });
  });

  it("a card refund, then a rest cash finishes: one total over the three steps", async () => {
    const rest = open({ gross: "3.00", moneyBack: "1.00", left: "2.00" });
    const api = fakeGiveBackApi();
    api.giveBack
      .mockResolvedValueOnce(
        answer([refund("2.00"), correction("3.00", "not_started")], { rest: REST }),
      )
      .mockResolvedValueOnce(answer([correction("3.00", "pending")], { underWay: rest }));
    cashLeaves(api, { ...rest, state: "filed", moneyBack: "3.00", left: "0.00" });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    find(el, "[data-check-again]")!.click();
    await choose(el, "cash");
    expect(await shown(el)).toMatchObject({
      title: "Refunded",
      heading: "€5.00 refunded",
      details: [
        "!Give the customer €2.00 in cash.",
        "€2.00 refunded on card ··4242",
        "€1.00 refunded",
        NO_PRINTER(),
      ],
    });
  });

  it("is only partly refunded, saying why, when the press's tip was refused", async () => {
    const before = open({ moneyBack: "0.00", left: "6.00" });
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(
      answer([correction("6.00", "pending"), { kind: "extra", amount: "3.00", state: "failed" }], {
        underWay: before,
        refusal: DECLINED,
      }),
    );
    cashLeaves(api, { ...FILED });
    const el = await press(api);
    await choose(el, "cash");
    expect(await shown(el)).toMatchObject({
      title: "Partly refunded",
      mark: false,
      heading: "€6.00 refunded in cash",
      error: codeMessage("give_back.refund_failed", "en"),
    });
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

  it("puts a failure of Check again on the red line, with its recovery link, until the next press", async () => {
    const el = await waiting(REST);
    await vi.waitFor(() => expect(find(el, "[data-check-again]")).not.toBeNull());
    const api = el.api as Api;
    api.getTenderRefund.mockRejectedValueOnce({
      code: "sif.allocation_invalid",
      reason: "conflict_requires_administrator",
      recoveryUrl: "/recovery/fiscal-conflict",
      status: 409,
    });
    find(el, "[data-check-again]")!.click();
    await vi.waitFor(() =>
      expect(foot(el)!.querySelector("wt-form-actions")?.error).toBe(
        t("recovery.issuance_stopped"),
      ),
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

  it("starts a heading with no mark where the mark would be", async () => {
    await page.viewport(390, 844);
    const el = await underWay(UNDER_WAY, "stop", { ...UNDER_WAY, state: "filed" });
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
    await userEvent.keyboard("{Enter}");
    await shown(el);
    await vi.waitFor(() =>
      expect(view(el)!.shadowRoot!.activeElement).toBe(find(el, "[data-outcome]")),
    );
    expect(getComputedStyle(find(el, "[data-outcome]")!).outlineStyle).toBe("none");
  });
});

describe("the foot's buttons", () => {
  const stopped = () => underWay(UNDER_WAY, "stop", { ...UNDER_WAY, state: "filed" });

  it("Back to the receipt closes the window once finished later", async () => {
    const el = await stopped();
    await shown(el);
    const close = vi
      .spyOn(root(el).querySelector("wt-dialog")!, "requestClose")
      .mockResolvedValue(true);
    find(el, "[data-close]")!.click();
    expect(close).toHaveBeenCalledExactlyOnceWith("cancel");
  });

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
    [
      "the separate terminal",
      async () => {
        const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
        api.previewGiveBack.mockImplementation(async (_id, request) => ({
          ...previewFor(request),
          manual: true,
        }));
        return press(api, "card-1");
      },
      ["Record the refund", "Back"],
    ],
    [
      "a refund under way",
      () => mount(fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY })),
      ["Close"],
    ],
    [
      "the separate terminal of a refund under way",
      async () => {
        const api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY });
        api.getRefundableTenders.mockResolvedValue([
          { ...WAITING_TENDER, pendingRefundId: null, manual: true },
        ]);
        const el = await mount(api, {
          capabilities: ["take-cash", "hand-keyed-card-payment"],
        });
        await choose(el, "card");
        await vi.waitFor(() => expect(find(el, "[data-terminal]")).not.toBeNull());
        return el;
      },
      ["Record the refund", "Back"],
    ],
    [
      "a receipt with a card refund waiting",
      () => mount(fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, pending: true }] })),
      ["Check again"],
    ],
  ])("are pinned there for %s", async (_name, reach, buttons) => {
    const el = await reach();
    await vi.waitFor(() => expect(footButtons(el).map(text)).toEqual(buttons));
    expect(root(el).querySelector(".body wt-form-actions")).toBeNull();
    expect(view(el)?.shadowRoot!.querySelector("wt-form-actions") ?? null).toBeNull();
  });
});
