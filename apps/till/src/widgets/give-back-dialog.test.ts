import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { deferred } from "../../test/clock-app.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { page, userEvent } from "vitest/browser";
import { endSlideOf, inputContentBox } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  measured,
  mountWidget,
  tokenColour,
} from "./test-helpers.js";
import { elsewhereText, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es } from "../i18n/strings.js";
import { guideHref } from "../help-guide.js";
import { decimal, formatMoney, sumDecimals } from "@waitron/shared";
import type {
  GiveBackAsk,
  GiveBackOutcome,
  GiveBackPreview,
  GiveBackRequest,
  GiveBackRight,
  GiveBackView,
  GiveBackWay,
  GiveBackWrite,
  CorrectionReceiptPrint,
  SentCorrective,
} from "../api/give-back-types.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { NO_RECEIPT_PRINTER } from "./give-back-steps.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import {
  APPROVERS,
  splitRefundApi,
  CARD,
  CASH,
  LINES,
  PORTION_LINES,
  SCOPE,
  VIEW,
  UNDER_WAY,
  WAITING_TENDER,
  completedFor,
  fakeGiveBackApi,
  openRefundMethod,
  refundBackButton,
  previewFor,
  refundAnswer,
  refundsOn,
  sentCorrective,
} from "./give-back-dialog.test-helpers.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import "./give-back-dialog.js";
import type { GiveBackApi, TillGiveBackDialog } from "./give-back-dialog.js";

usePressClock();

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
  localStorage.clear();
});

async function mount(
  api = fakeGiveBackApi(),
  session = new GiveBackSession(SCOPE, api),
  cancelCollectionId?: string,
) {
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    cancelCollectionId,
    session,
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    namesLocale: "en",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-loading]")).toBeNull());
  await el.updateComplete;
  return { el, api };
}
/** Waits for the next send the window starts to have ended. */
function checkEnded(el: TillGiveBackDialog) {
  const held = vi.fn<(until: Promise<unknown>) => void>();
  el.addEventListener("hold-reload", (event) => held((event as CustomEvent).detail.until), {
    once: true,
  });
  return async () => {
    await held.mock.lastCall![0].catch(() => {});
  };
}
/** What each give-back the window sent asked for, less its ids. */
const asksOf = (el: TillGiveBackDialog) =>
  (el.api as ReturnType<typeof fakeGiveBackApi>).giveBack.mock.calls.map(([, body]) => ({
    request: body.request,
    reasonId: body.reasonId,
    note: body.note,
    expected: body.expected,
  }));
/** The window `VIEW` with `over`, its `extraPaid` the ways' extra unless `over` sets it. */
const withView = (over: Partial<GiveBackView>) =>
  fakeGiveBackApi({
    ...VIEW,
    ...over,
    extraPaid:
      over.extraPaid ?? sumDecimals((over.ways ?? VIEW.ways).map((way) => decimal(way.extraLeft))),
  });

const root = (el: TillGiveBackDialog) => el.shadowRoot!;
const underWay = (el: TillGiveBackDialog) => root(el).querySelector("till-give-back-under-way");
const heading = (el: TillGiveBackDialog) => root(el).querySelector("wt-top-bar")!.heading;
const inUnderWay = (el: TillGiveBackDialog, selector: string) =>
  underWay(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const underWayMark = (el: TillGiveBackDialog) =>
  inUnderWay(el, "[data-outcome] .large-success-mark");
const ALL_BACK = { ...UNDER_WAY, moneyBack: "6.00", left: "0.00" };
const text = (node: Node | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const choice = (el: TillGiveBackDialog, purpose: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(`[data-choice=${purpose}]`);
async function choose(el: TillGiveBackDialog, purpose: string) {
  choice(el, purpose)!.click();
  await el.updateComplete;
}
const dish = (el: TillGiveBackDialog, id: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(`[data-line="${id}"]`);
const freeDish = (el: TillGiveBackDialog, id: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(`[data-free="${id}"]`)!;
async function tick(el: TillGiveBackDialog, id: string) {
  dish(el, id)!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
}
const amountField = (el: TillGiveBackDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input[name=amount]")!;
async function type(el: TillGiveBackDialog, value: string) {
  const field = amountField(el);
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}
async function reason(el: TillGiveBackDialog, id: string) {
  root(el)
    .querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: id }, bubbles: true, composed: true }),
    );
  await el.updateComplete;
}
const submit = (el: TillGiveBackDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
const nextButton = (el: TillGiveBackDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-next]")!;
it.each([
  [undefined, codeMessage("server.internal", "en")],
  ["collected", codeMessage("working_order.already_collected", "en")],
  ["cancelled", "The order is cancelled."],
  ["pending", "A refund on this order is already under way."],
  ["refunded", "Part of this order has already been refunded."],
])("explains a %s collection before asking for a reason", async (reason, words) => {
  const api = withView({ ways: [CARD] });
  const code = "management.request_invalid";
  api.previewGiveBack.mockRejectedValue({ code, field: "cancelCollectionId", reason });
  const { el } = await mount(api, undefined, "collection-7");
  expect(text(root(el))).toContain(words);
  expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
  expect(nextButton(el)).toBeNull();
});
it("names collection cancellation in Basque", () => {
  setLocale("eu-ES");
  expect(t("counter.cancel_collection")).not.toBe(en["counter.cancel_collection"]);
});

it("refuses collection cancellation when the receipt has multiple payments", async () => {
  const { el, api } = await mount(fakeGiveBackApi(), undefined, "collection-7");
  expect(text(root(el))).toContain(t("cancel_item.refund_at_till"));
  expect(api.previewGiveBack).not.toHaveBeenCalled();
});

it.each(["failed", "pending", "completed"] as const)(
  "reports the cancelled collection when the card refund is %s",
  async (state) => {
    const api = withView({ ways: [{ ...CARD, extraLeft: "0.00" }] });
    api.giveBack.mockResolvedValue({
      parts: [{ kind: "refund", amount: "17.00", state, refundId: "refund-1" }],
      refusal: null,
      underWay: null,
      rest: null,
      replayed: false,
    });
    const { el } = await mount(api, undefined, "collection-7");
    await reason(el, "complaint");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    const result = text(root(el).querySelector("[data-outcome]"));
    expect(result).toContain("The order is cancelled.");
    expect(result.includes("You still owe the guest €17.00.")).toBe(state === "failed");
  },
);

it("shows the balance when staff open a guest cancellation with a partial return", async () => {
  const underWay: InvoiceCorrectionView = {
    ...UNDER_WAY,
    gross: "25.00",
    moneyBack: "0.00",
    left: "25.00",
    fileNow: null,
    returned: "5.00",
    collectionCancelled: true,
  };
  const api = withView({ underWay });
  api.getRefundableTenders.mockResolvedValue([
    { ...WAITING_TENDER, pendingRefundId: null, appliedRemaining: "20.00" },
  ]);
  const { el } = await mount(api);
  await vi.waitFor(() => expect(text(foot(el, "[data-choice=refund]"))).toContain("Refund €20.00"));
  const body = text(root(el).querySelector("till-give-back-under-way")!.shadowRoot);
  expect(body).toContain("SumUp shows €5.00 already refunded.");
  expect(inUnderWay(el, "[data-back]")!.checkVisibility()).toBe(false);
  expect(body).toContain("You still owe the guest €20.00.");
});

it("subtracts the partial SumUp refund from what the cancelled order still owes", async () => {
  const api = withView({ ways: [{ ...CARD, moneyLeft: "25.00", extraLeft: "0.00" }] });
  api.giveBack.mockResolvedValue({
    parts: [
      { kind: "correction", amount: "0.00", state: "failed", correctionId: "c-1", left: "25.00" },
    ],
    refusal: { code: "tender.refunded_elsewhere", params: { money: "5.00" } },
    underWay: null,
    rest: null,
    replayed: false,
  });
  const { el } = await mount(api, undefined, "collection-7");
  await reason(el, "complaint");
  await openRefundMethod(el);
  submit(el).click();
  await vi.waitFor(() =>
    expect(text(root(el).querySelector("[data-outcome]"))).toContain(
      "SumUp shows €5.00 already refunded.",
    ),
  );
  expect(Array.from(root(el).querySelectorAll("[data-outcome] p"), text)).toEqual([
    "The order is cancelled.",
    "You still owe the guest €20.00.",
  ]);
});

it.each([
  ["en", "SumUp shows €17.00 already refunded.", "The order is cancelled."],
  ["es", "En SumUp ya constan devueltos 17,00 €.", null],
  ["ca-ES", "A SumUp ja consten 17,00 € retornats.", null],
  ["ca-ES-valencia", "En SumUp ja consten 17,00 € retornats.", null],
  ["gl-ES", "En SumUp xa constan devoltos 17,00 €.", null],
  ["eu-ES", "SumUp-en arabera, 17,00 € itzuli dira dagoeneko.", null],
])(
  "says once in %s that SumUp already refunded a cancelled order, and no debt",
  async (locale, said, cancelled) => {
    setLocale(locale);
    const api = withView({ ways: [{ ...CARD, extraLeft: "0.00" }] });
    api.giveBack.mockResolvedValue({
      parts: [
        { kind: "correction", amount: "0.00", state: "failed", correctionId: "c-1", left: "17.00" },
      ],
      refusal: { code: "tender.refunded_elsewhere", params: { money: "17.00" } },
      underWay: null,
      rest: null,
      replayed: false,
    });
    const { el } = await mount(api, undefined, "collection-7");
    await reason(el, "complaint");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(text(root(el).querySelector("[data-outcome]"))).toBe(
      `${said} ${cancelled ?? t("counter.collection_cancelled")}`,
    );
    expect(bottom(el)).toBe("");
    expect(heading(el)).toBe(t("give_back.result_failed"));
  },
);

it.each(["failed", "pending", "completed"] as const)(
  "reports cancellation for a %s correction without a tip",
  async (state) => {
    const api = withView({ ways: [{ ...CARD, extraLeft: "0.00" }] });
    const gross = "17.00";
    const declined = { ...UNDER_WAY, gross, moneyBack: "0.00", left: gross, fileNow: null };
    const waiting = { ...declined, left: "0.00", pending: "17.00" };
    api.giveBack.mockResolvedValue({
      parts: [
        {
          kind: "correction",
          amount: state === "failed" ? "0.00" : "17.00",
          state,
          correctionId: "c-1",
          ...(state === "failed" ? { left: "17.00" } : {}),
        },
      ],
      refusal: state === "failed" ? { code: "give_back.refund_failed", params: {} } : null,
      underWay: state === "pending" ? waiting : null,
      rest: null,
      replayed: false,
    });
    const { el } = await mount(api, undefined, "collection-7");
    el.corrections = new InvoiceCorrectionSession(SCOPE, api);
    await reason(el, "complaint");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() =>
      expect(root(el).querySelector("[data-outcome], till-give-back-under-way")).not.toBeNull(),
    );
    const words = () => text(root(el)) + text(underWay(el)?.shadowRoot ?? null);
    expect(words()).toContain("The order is cancelled.");
    expect(words().includes("You still owe the guest €17.00.")).toBe(state === "failed");
    if (state !== "pending") return;
    api.getInvoiceCorrection.mockResolvedValue(declined);
    api.getRefundableTenders.mockResolvedValue([]);
    api.closeInvoiceCorrection.mockResolvedValue({ ...declined, state: "discarded" });
    inUnderWay(el, "[data-choice=check]")!.click();
    const debt = "You still owe the guest €17.00.";
    await vi.waitFor(() => expect(words()).toContain(debt));
    expect(words()).not.toContain("€17.00 left to refund.");
    inUnderWay(el, "[data-choice=cancel]")!.click();
    const ending = () => text(inUnderWay(el, "[data-outcome]"));
    await vi.waitFor(() => expect(ending()).toContain("The order is cancelled."));
    expect(ending()).toContain(debt);
  },
);

it("locks collection cancellation to the original card including the tip", async () => {
  const { el, api } = await mount(withView({ ways: [CARD] }), undefined, "collection-7");
  expect(heading(el)).toBe("Cancel and refund");
  expect(amountField(el)).toBeNull();
  const request = {
    purpose: "goodwill",
    amount: "17.00",
    extra: "3.00",
    way: CARD.way,
    cancelCollectionId: "collection-7",
  };
  expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", request);
  await reason(el, "complaint");
  await openRefundMethod(el);
  expect(root(el).querySelector("wt-switch")).toBeNull();
  expect(text(submit(el))).toContain("Cancel and refund €20.00");
  expect(submit(el).variant).toBe("danger");
  expect(api.giveBack).not.toHaveBeenCalled();
  submit(el).click();
  await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(1));
  expect(asksOf(el)[0]!.request).toEqual(request);
});

async function backToDetails(el: TillGiveBackDialog) {
  if (root(el).querySelector("[data-how]")) refundBackButton(el).click();
  await el.updateComplete;
}
/** What the first form row says, one refused thing a line. */
const bottom = (el: TillGiveBackDialog): string =>
  [root(el).querySelector("wt-form-actions")?.error ?? ""].flat().join("\n");
const foot = (el: TillGiveBackDialog, selector: string) =>
  root(el).querySelector<HTMLElement>(`wt-foot-button-bar ${selector}`);
const way = (el: TillGiveBackDialog, id: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(`[data-way="${id}"]`);
const wayText = (el: TillGiveBackDialog, id: string) => {
  const tile = way(el, id)!;
  return `${tile.label} · ${tile.hint}`;
};

const OUTSIDE = "outside_waitron";

function cardOnlyApi() {
  return withView({
    ways: [CARD],
    refundDestinations: {
      goodwill: [{ way: "cash", maximum: "17.00", available: true, reason: null }],
      dishes: [],
      extra: [],
    },
  });
}

describe("the choice", () => {
  it("leaves the result without a question when a refund leaves nothing left to choose", async () => {
    const none = { available: false, reason: null };
    const { el } = await mount(
      withView({
        extraPaid: "0.00",
        ways: [],
        choices: { dishes: none, goodwill: none, extra: none },
      }),
    );
    el.billStatus = { said: "Refunded €8.00 in cash" };
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-pending-status]"))).toBe(el.billStatus.said);
    expect(root(el).querySelector("[data-what-for], [data-choice]")).toBeNull();
  });

  it("offers Dishes, An amount and the extra paid on top, with its amount", async () => {
    const { el, api } = await mount();
    expect(api.readGiveBack).toHaveBeenCalledWith("sale-1", expect.anything());
    expect(text(root(el).querySelector("[data-what-for]"))).toBe("What is the refund for?");
    const rows = [
      ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-choice]",
      ),
    ];
    expect(rows.some((row) => row.querySelector('[slot="detail"]'))).toBe(false);
    expect(rows.map((row) => [row.dataset.choice, row.label, row.hint])).toEqual([
      ["dishes", "Dishes", ""],
      ["goodwill", "An amount", ""],
      ["extra", "Overpaid", "€3.00"],
    ]);
  });

  it("calls the remaining tip Tip through the choice and the amount step", async () => {
    const { el } = await mount(withView({ ways: [{ ...CARD, tipLeft: "3.00" }] }));
    const row = choice(el, "extra")!;
    expect([row.label, row.hint]).toEqual(["Tip", "€3.00"]);
    expect(row.querySelector('[slot="detail"]')).toBeNull();
    await choose(el, "extra");
    expect(heading(el)).toBe("Tip");
    expect(amountField(el).label).toBe("Refund");
  });

  it("shows a tip and the shared overpayment once each on the same choice", async () => {
    const { el } = await mount(
      withView({
        ways: [
          { ...CASH, extraLeft: "9.50" },
          { ...CARD, extraLeft: "11.50", tipLeft: "2.00" },
        ],
        extraPaid: "11.50",
      }),
    );
    const row = choice(el, "extra")!;
    const amounts = [...row.querySelectorAll('[slot="detail"]')];
    expect(amounts.map(text)).toEqual(["Tip €2.00", "Overpaid €9.50"]);
    expect(row.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe(
      "Tip €2.00, Overpaid €9.50",
    );
    for (const line of amounts) {
      expect(line.lastElementChild!.getBoundingClientRect().right).toBeCloseTo(
        line.getBoundingClientRect().right,
        0,
      );
    }
    await choose(el, "extra");
    expect(heading(el)).toBe("Tip · Overpaid");
  });

  it.each([
    ["3.00", "Refund the tip too (€3.00)"],
    ["5.00", "Refund the tip (€3.00) and overpaid amount (€2.00) too"],
  ])("names the tip in the €%s cash refund switch", async (maximum, expected) => {
    const offer = { way: "cash", maximum, available: true, reason: null };
    const { el } = await mount(
      withView({
        ways: [{ ...CARD, extraLeft: maximum, tipLeft: "3.00" }],
        refundDestinations: {
          dishes: [{ ...offer, maximum: "17.00" }],
          goodwill: [],
          extra: [{ ...offer, tipLeft: "3.00" }],
        },
      }),
    );
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    const toggle =
      root(el).querySelector<HTMLElementTagNameMap["wt-switch"]>("wt-switch[name=extra]")!;
    expect(toggle.label).toBe(expected);
    expect(toggle.shadowRoot!.querySelector("label")!.innerText).toBe(expected);
  });

  it("tells a closed bill's €9.50 overpayment once, though the cash and the card can each give some of it back", async () => {
    const { el } = await mount(
      withView({
        ways: [
          { ...CASH, extraLeft: "9.50" },
          { ...CARD, extraLeft: "5.00" },
        ],
        extraPaid: "9.50",
      }),
    );
    expect(choice(el, "extra")!.hint).toBe("€9.50");
  });

  it("says once, on the red line under the choices, why Dishes and An amount both wait for an overpayment", async () => {
    const first = { code: "give_back.overpaid_first", params: { money: "9.50" } };
    const { el } = await mount(
      withView({
        ways: [CASH, { ...CARD, extraLeft: "0.00" }],
        extraPaid: "0.00",
        choices: {
          dishes: { available: false, reason: first },
          goodwill: { available: false, reason: first },
          extra: { available: false, reason: null },
        },
      }),
    );
    expect(choice(el, "dishes")!.disabled).toBe(true);
    expect(choice(el, "goodwill")!.disabled).toBe(true);
    expect(text(choice(el, "dishes"))).toBe("");
    expect(text(choice(el, "goodwill"))).toBe("");
    expect(bottom(el)).toBe(
      "This bill was paid €9.50 over its total; that overpayment comes back first.",
    );
    const line = root(el).querySelector("wt-form-actions")!;
    expect(choice(el, "goodwill")!.compareDocumentPosition(line)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("leaves the extra out when nothing was paid on top", async () => {
    const { el } = await mount(
      withView({ ways: [CASH, { ...CARD, extraLeft: "0.00" }], extraPaid: "0.00" }),
    );
    expect(choice(el, "extra")).toBeNull();
    expect(choice(el, "dishes")).not.toBeNull();
  });

  it("shows a choice that must wait unavailable, its reason on the red line under the choices, and the others work at once", async () => {
    const refused = { code: "sale.correction_not_admitted", params: { reason: "missing" } };
    const { el } = await mount(
      withView({
        choices: { ...VIEW.choices, goodwill: { available: false, reason: refused } },
      }),
    );
    const goodwill = choice(el, "goodwill")!;
    expect(goodwill.disabled).toBe(true);
    expect(bottom(el)).toBe("This invoice has no filing record, so it cannot be corrected.");
    expect(text(goodwill)).toBe("");
    await choose(el, "goodwill");
    expect(root(el).querySelector("wt-price-input[name=amount]")).toBeNull();
    await choose(el, "extra");
    expect(heading(el)).toBe("Overpaid");
  });

  it("on a full invoice, hands that on to Money back under way", async () => {
    const opened = await mount(withView({ underWay: UNDER_WAY }));
    opened.el.fullInvoice = true;
    await opened.el.updateComplete;
    await vi.waitFor(() => expect(underWay(opened.el)?.fullInvoice).toBe(true));
  });

  describe("while the box's records need checking", () => {
    const unsound = { code: "invoice_correction.chain_unsound", params: { saleId: "sale-1" } };
    const fullInvoiceWords =
      "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking, but the extra paid on top can be refunded.";
    const noExtraWords =
      "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking.";
    const receiptWords = codeMessage("invoice_correction.chain_unsound", "en");
    const noExtra: Partial<GiveBackView> = {
      ways: VIEW.ways.map((way) => ({ ...way, extraLeft: "0.00" })),
      extraPaid: "0.00",
      choices: { ...VIEW.choices, extra: { available: false, reason: null } },
    };
    const extraWaits: Partial<GiveBackView> = {
      choices: {
        ...VIEW.choices,
        extra: {
          available: false,
          reason: { code: "invoice_correction.refund_pending", params: {} },
        },
      },
    };

    const extraWait = "A card refund of this bill is still waiting for the card company's answer.";
    // The red line under the choices says why each choice waits, each sentence once.
    const cases: [string, boolean, string, Partial<GiveBackView>, string][] = [
      ["a full invoice", true, fullInvoiceWords, {}, fullInvoiceWords],
      ["a full invoice with no extra paid", true, noExtraWords, noExtra, noExtraWords],
      [
        "a full invoice whose extra paid must wait",
        true,
        noExtraWords,
        extraWaits,
        `${noExtraWords}\n${extraWait}`,
      ],
      ["a receipt", false, receiptWords, {}, receiptWords],
    ];
    for (const [kind, fullInvoice, words, change, line] of cases) {
      it(`on ${kind}, words the read's wait for it`, async () => {
        const { el } = await mount(
          withView({
            ...change,
            choices: {
              ...VIEW.choices,
              ...change.choices,
              goodwill: { available: false, reason: unsound },
            },
          }),
        );
        el.fullInvoice = fullInvoice;
        await el.updateComplete;
        expect(bottom(el)).toBe(line);
        const row = root(el).querySelector("wt-form-actions")!;
        await row.updateComplete;
        const drawn = [...row.shadowRoot!.querySelectorAll("[data-error]")];
        expect(drawn.map((each) => text(each))).toEqual(line.split("\n"));
        for (const each of drawn) expect(each.querySelector("[data-danger-icon]")).not.toBeNull();
      });

      it(`on ${kind}, words a preview refused for it`, async () => {
        const api = withView(change);
        api.previewGiveBack.mockRejectedValue({ ...unsound, ...unsound.params, status: 409 });
        const { el } = await mount(api);
        el.fullInvoice = fullInvoice;
        await el.updateComplete;
        await choose(el, "goodwill");
        await reason(el, "complaint");
        await type(el, "6");
        await openRefundMethod(el);
        await vi.waitFor(() => expect(bottom(el)).toBe(words));
      });
    }
  });

  it("says on a dish line that must wait why", async () => {
    const refused = { code: "sale.correction_not_admitted", params: { reason: "missing" } };
    const { el } = await mount(
      withView({
        lines: VIEW.lines.map((line) =>
          line.id === "croquetas" ? { ...line, available: false, reason: refused } : line,
        ),
      }),
    );
    await choose(el, "dishes");
    expect(text(root(el).querySelector("[data-line-reason=croquetas]"))).toBe(
      "This invoice has no filing record, so it cannot be corrected.",
    );
  });

  it("says on a dish with nothing left that the advance payment paid for it, in English and Spanish", async () => {
    const paid = { code: "give_back.paid_by_advance", params: { invoiceNumbers: ["S/90"] } };
    const view = withView({
      lines: VIEW.lines.map((line) =>
        line.id === "croquetas" ? { ...line, left: "0.00", available: false, reason: paid } : line,
      ),
    });
    for (const locale of ["en", "es"]) {
      setLocale(locale);
      const { el } = await mount(view);
      await choose(el, "dishes");
      expect(dish(el, "croquetas")!.disabled).toBe(true);
      expect(text(root(el).querySelector("[data-line-reason=croquetas]"))).toBe(
        codeMessage(paid.code, locale, paid.params),
      );
      cleanupWidgets();
    }
    expect(codeMessage(paid.code, "en", paid.params)).toBe(
      "The advance payment S/90 paid for this.",
    );
    setLocale("en");
  });

  it("carries a help-mode badge saying what the window does, linked to its guide section", async () => {
    const { el } = await mount();
    const badge = root(el).querySelector("wt-help-tooltip")!;
    expect(badge.getAttribute("mode")).toBe("help-mode");
    expect(badge.getAttribute("aria-label")).toBe("Help: Refund");
    expect(text(badge)).toBe(
      "Refund a guest: for a dish, as goodwill, for a tip or for an overpaid amount. If you close it before it is all refunded, choose the receipt under Open in Bills. If it is not there, open Refund on the receipt again on this device.",
    );
    expect(badge.getAttribute("guide-href")).toBe(guideHref("table-service.give-money-back"));
  });

  it("shows a choice with nothing to give back quiet, with no line", async () => {
    const { el } = await mount(
      withView({ choices: { ...VIEW.choices, dishes: { available: false, reason: null } } }),
    );
    expect(choice(el, "dishes")!.disabled).toBe(true);
    expect(text(choice(el, "dishes"))).toBe("");
    expect(bottom(el)).toBe("");
  });

  it("says why the receipt could not be read and offers to read it again", async () => {
    const api = fakeGiveBackApi();
    api.readGiveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    const panel = root(el).querySelector("[data-first-read-failed]");
    expect(panel?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Can't reach the box.",
    );
    root(el)
      .querySelector<HTMLElement>("[data-receipt-read-error] [data-first-read-retry]")!
      .click();
    await vi.waitFor(() => expect(choice(el, "dishes")).not.toBeNull());
  });

  it.each(["ca-ES", "ca-ES-valencia"])("localises the receipt-read Retry in %s", async (locale) => {
    setLocale(locale);
    const api = fakeGiveBackApi();
    api.readGiveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    const retry = root(el).querySelector("[data-receipt-read-error] [data-first-read-retry]");
    expect(retry?.textContent?.trim()).toBe("Torna-ho a provar");
  });

  it("offers another receipt read after a generic unsuccessful reply", async () => {
    const api = fakeGiveBackApi();
    api.readGiveBack.mockRejectedValueOnce({ code: "server.internal", status: 500 });
    const { el } = await mount(api);
    const panel = root(el).querySelector("[data-receipt-read-error]")!;
    expect(panel.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      codeMessage("server.internal", "en"),
    );
    const retry = panel.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry).not.toBeNull();
    retry!.click();
    await vi.waitFor(() => expect(choice(el, "dishes")).not.toBeNull());
  });

  it("goes back from a form to the choice", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    refundBackButton(el).click();
    await el.updateComplete;
    expect(choice(el, "dishes")).not.toBeNull();
  });

  it("goes back with nothing staged at once", async () => {
    const { el } = await mount();
    await choose(el, "dishes");
    refundBackButton(el).click();
    await el.updateComplete;
    expect(choice(el, "dishes")).not.toBeNull();
  });
});

describe("Dishes", () => {
  it("fills exact shares and sends the chosen count and edited amount", async () => {
    const { el, api } = await mount(withView({ lines: PORTION_LINES }));
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await type(el, "7");
    const stepper = dish(el, "croquetas")!.querySelector("wt-stepper");
    expect(stepper).not.toBeNull();
    await userEvent.click(page.elementLocator(stepper!.shadowRoot!.querySelector("button")!));
    await el.updateComplete;
    expect(amountField(el).getAttribute("data-reserve-error")).toBe(
      t("give_back.dish_limit").replace("{amount}", "€5.34"),
    );
    expect(amountField(el).value).toBe("5.34");
    expect(dish(el, "croquetas")!.shadowRoot!.querySelector("input")!.indeterminate).toBe(true);
    expect(dish(el, "paella")!.shadowRoot!.querySelector("input")!.disabled).toBe(false);
    expect(text(root(el))).not.toContain("Select all portions or clear this dish to pick others.");
    api.previewGiveBack.mockResolvedValueOnce({
      parts: [
        {
          kind: "correction",
          amount: "5.00",
          way: "cash",
          lineIds: ["croquetas"],
          allocation: { croquetas: { count: 2, cents: 500 } },
        },
      ],
      leftUnderWay: "0.00",
      needs: [],
      manual: false,
    });
    await type(el, "5.00");
    await vi.waitFor(() => expect(dish(el, "croquetas")!.portionAmount).toBe("€5.00"));
    expect(dish(el, "croquetas")!.portionLabel).toBe("Discount");
    await reason(el, "complaint");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(1));
    expect(asksOf(el)[0]!.request).toEqual({
      purpose: "dishes",
      lineIds: ["croquetas"],
      portionCounts: { croquetas: 2 },
      amount: "5.00",
      extra: "0.00",
      way: "cash",
    });
  });

  it("keeps two selected rows' portion steppers independent", async () => {
    const first = PORTION_LINES[0]!;
    const second = {
      ...first,
      id: "burger",
      descriptions: { en: "Burger" },
      gross: "43.50",
      left: "43.50",
      portionAmounts: ["14.50", "14.50", "14.50"],
    };
    const { el, api } = await mount(withView({ lines: [first, second] }));
    await choose(el, "dishes");
    await tick(el, "croquetas");
    const stepper = (id: string) => dish(el, id)!.querySelector("wt-stepper")!;
    const less = (id: string) =>
      userEvent.click(page.elementLocator(stepper(id).shadowRoot!.querySelector("button")!));
    await less("croquetas");
    await tick(el, "burger");
    const strip = dish(el, "croquetas")!.shadowRoot!.querySelector('[part="portion"]')!;
    expect(dish(el, "burger")!.getBoundingClientRect().top).toBeGreaterThan(
      strip.getBoundingClientRect().bottom,
    );
    expect(stepper("croquetas").value).toBe(2);
    expect(stepper("burger").value).toBe(3);
    await less("burger");
    await less("burger");
    expect(amountField(el).value).toBe("19.84");
    await vi.waitFor(() =>
      expect(api.previewGiveBack).toHaveBeenLastCalledWith(
        "sale-1",
        expect.objectContaining({
          portionCounts: { croquetas: 2, burger: 1 },
        }),
      ),
    );
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("14.50");
    expect(stepper("burger").value).toBe(1);
  });

  it("names two weighed dishes with their amounts in grams", async () => {
    const kg = { unitName: { en: "kg" }, hardwareUnit: "kg" as const, portionAmounts: undefined };
    const line = { ...PORTION_LINES[0]!, ...kg, gross: "4.00", left: "4.00" };
    const { el } = await mount(
      withView({
        lines: [
          { ...line, id: "ham", descriptions: { en: "Ham" }, quantity: "0.200" },
          {
            ...line,
            id: "cheese",
            descriptions: { en: "Cheese" },
            quantity: "0.050",
          },
        ],
      }),
    );
    await choose(el, "dishes");
    expect(dish(el, "ham")!.label).toBe("Ham\u00a0200\u00a0g");
    expect(dish(el, "cheese")!.label).toBe("Cheese\u00a050\u00a0g");
    expect(dish(el, "cheese")!.amount).toBe("€4.00");
  });

  it("shows the selected dish's editable amount in the Refund field and on Next", async () => {
    const drink = {
      ...PORTION_LINES[0]!,
      id: "water",
      descriptions: { en: "Sparkling water" },
      gross: "4.00",
      quantity: "1.000",
      left: "4.00",
      portionAmounts: undefined,
    };
    const { el } = await mount(withView({ lines: [drink] }));
    await choose(el, "dishes");
    await tick(el, "water");
    expect(dish(el, "water")!.amount).toBe("€4.00");
    expect(dish(el, "water")!.portionLabel).toBe("");
    const amount = amountField(el);
    const control = amount.shadowRoot!.querySelector("input")!;
    expect(amount.label).toBe("Refund");
    expect(amount.variant).toBe("filled");
    expect(getComputedStyle(control).textAlign).toBe("end");
    expect(amount.hasAttribute("hide-label")).toBe(false);
    expect(control.getBoundingClientRect().height).toBeCloseTo(56, 0);
    expect(text(nextButton(el))).toBe("Next · €4.00");
  });

  it.each([
    ["en-GB", "8.50"],
    ["es-ES", "8,50"],
  ])("keeps the compact refund amount and its currency apart in %s", async (locale, displayed) => {
    setLocale(locale);
    const { el } = await mount();
    await choose(el, "goodwill");
    await type(el, "8.5");
    const field = amountField(el);
    const input = field.shadowRoot!.querySelector("input")!;
    input.blur();
    await field.updateComplete;
    await measured();
    const styles = getComputedStyle(input);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
    const content = inputContentBox(input);
    const digitsLeft = content.right - canvas.measureText(input.value).width;
    const currency = field.shadowRoot!.querySelector('[part="currency"]')!.getBoundingClientRect();
    const gap = locale === "es-ES" ? currency.left - content.right : digitsLeft - currency.right;
    expect(input.value).toBe(displayed);
    expect(styles.textAlign).toBe("end");
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(12);
  });

  it("lists receipt lines with their prices and options", async () => {
    const lines = LINES.map((line) =>
      line.id === "croquetas" ? { ...line, optionLabels: ["Medium", "No onion"] } : line,
    );
    const { el } = await mount(withView({ lines }));
    await choose(el, "dishes");
    expect(text(root(el).querySelector("[data-which]"))).toBe("Which dishes?");
    expect(text(root(el))).toContain(
      "If a dish has not been served, cancel it on the order if you can.",
    );
    expect(
      ["croquetas", "paella", "salad"].map((id) => [
        dish(el, id)!.quantity,
        dish(el, id)!.label,
        dish(el, id)!.description,
        dish(el, id)!.amount,
      ]),
    ).toEqual([
      ["", "Croquetas\u00a0×\u00a02", "", "€8.00"],
      ["", "Paella", "", "€20.00"],
      ["", "Salad", "", "€9.50"],
    ]);
    const croquetas = dish(el, "croquetas")!;
    expect(text(croquetas.querySelector('[slot="details"]'))).toBe("Medium · No onion");
    const paella = dish(el, "paella")!;
    expect(paella.getBoundingClientRect().top).toBe(croquetas.getBoundingClientRect().bottom);
    expect(dish(el, "aioli")!.amount).toBe("€1.50");
    expect(dish(el, "aioli")!.disabled).toBe(true);
    expect(dish(el, "cake")).toBeNull();
    const cake = freeDish(el, "cake");
    expect([cake.quantity, cake.label, cake.amount, cake.description]).toEqual([
      "",
      "Cake",
      "€0.00",
      "Given free",
    ]);
    expect(cake.shadowRoot!.querySelector("input")).toBeNull();
    expect(
      [...root(el).querySelectorAll("wt-dish-pick-row")].map((row) => row.description),
    ).not.toContain("Served");
  });

  it("shows the balance and credited money for a partly refunded dish and omits fully credited dishes", async () => {
    const original = VIEW.lines[0]!;
    const reduced = { ...original, left: "5.00", credited: "3.00" };
    const fullyCredited = {
      ...original,
      id: "bread",
      descriptions: { en: "Bread" },
      left: "0.00",
      credited: "8.00",
      available: false,
    };
    const { el } = await mount(
      withView({ lines: [reduced, fullyCredited, ...VIEW.lines.slice(1)] }),
    );
    await choose(el, "dishes");

    const row = dish(el, "croquetas")!;
    expect([row.label, row.quantity, row.amount, row.description]).toEqual([
      "Croquetas\u00a0×\u00a02",
      "",
      "€5.00",
      "Discounted €3.00",
    ]);
    expect(dish(el, "bread")).toBeNull();
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("5.00");
  });

  it("fits the refund note beside the remaining balance on a phone", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(390, 844);
    const reduced = { ...VIEW.lines[0]!, gross: "43.50", left: "29.00", credited: "14.50" };
    const { el } = await mount(withView({ lines: [reduced] }));
    await choose(el, "dishes");
    const row = dish(el, "croquetas")!;
    await row.updateComplete;
    await document.fonts.ready;

    const note = row.shadowRoot!.querySelector('[part="description"]')!;
    const balance = row.shadowRoot!.querySelector("#dish-amount")!;
    const words = document.createRange();
    words.selectNodeContents(note);
    expect(words.getClientRects()).toHaveLength(1);
    expect(words.getBoundingClientRect().right).toBeLessThan(balance.getBoundingClientRect().left);
  });

  it("fills the amount from what is left, and keeps an edit", async () => {
    const { el } = await mount();
    await choose(el, "dishes");
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("8.00");
    await tick(el, "paella");
    expect(amountField(el).value).toBe("28.00");
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("20.00");
    await type(el, "15");
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("15");
  });

  it("takes an amount up to all the money left on the receipt, and refuses more", async () => {
    const { el, api } = await mount();
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await type(el, "47.00");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", {
      purpose: "dishes",
      lineIds: ["croquetas"],
      amount: "47.00",
      extra: "0.00",
      way: "cash",
    });
    await backToDetails(el);
    expect(amountField(el).error).toBe("");
    await type(el, "47.01");
    nextButton(el).click();
    await el.updateComplete;
    expect(amountField(el).error).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", "€47.00"),
    );
  });

  it("does not let a line that must wait be ticked, says why, and ticks the others", async () => {
    const waiting = { code: "invoice_correction.refund_pending" };
    const { el } = await mount(
      withView({
        lines: VIEW.lines.map((line) =>
          line.id === "croquetas" ? { ...line, available: false, reason: waiting } : line,
        ),
      }),
    );
    await choose(el, "dishes");
    expect(dish(el, "croquetas")!.disabled).toBe(true);
    expect(text(root(el).querySelector("[data-line-reason=croquetas]"))).toBe(
      codeMessage(waiting.code, "en"),
    );
    expect(dish(el, "salad")!.disabled).toBe(true);
    expect(root(el).querySelector("[data-line-reason=salad]")).toBeNull();
    await tick(el, "paella");
    expect(amountField(el).value).toBe("20.00");
  });

  it("offers the extra too with the owner's words, and previews it with the dishes", async () => {
    const { el, api } = await mount();
    await choose(el, "dishes");
    expect(root(el).querySelector("wt-switch[name=extra]")).toBeNull();
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(wayText(el, "cash")).toBe("Cash · up to €8.00");
    expect(wayText(el, "card-1")).toBe("Card ending 4242 · up to €8.00");
    way(el, "card-1")!.click();
    await el.updateComplete;
    const extra =
      root(el).querySelector<HTMLElementTagNameMap["wt-switch"]>("wt-switch[name=extra]")!;
    expect(extra.label).toBe("Refund the overpaid amount too (€3.00)");
    extra.shadowRoot!.querySelector("input")!.click();
    await vi.waitFor(() =>
      expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", {
        purpose: "dishes",
        lineIds: ["croquetas"],
        amount: "8.00",
        extra: "3.00",
        way: "card-1",
      }),
    );
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €11.00"));
    expect(wayText(el, "card-1")).toBe("Card ending 4242 · up to €11.00");
  });

  it("lists a priced extra separately from a free dish", async () => {
    const { el } = await mount(
      withView({
        lines: [
          ...VIEW.lines,
          {
            ...VIEW.lines[2]!,
            id: "cake-cream",
            descriptions: { en: "Cream", es: "Nata" },
          },
        ],
      }),
    );
    await choose(el, "dishes");
    expect(freeDish(el, "cake").amount).toBe("€0.00");
    expect(dish(el, "cake-cream")!.amount).toBe("€1.50");
  });
});

describe("a card refund the box knows is waiting", () => {
  const held = { code: "tender.refund_in_progress" };
  const waiting = { code: "invoice_correction.refund_pending" };
  const PENDING: GiveBackView = {
    ...VIEW,
    ways: [{ ...CARD, pending: true, reason: held }],
    choices: {
      dishes: { available: false, reason: waiting },
      goodwill: { available: false, reason: waiting },
      extra: { available: false, reason: held },
    },
  };
  const check = (el: TillGiveBackDialog) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-check-pending]");
  const status = (el: TillGiveBackDialog) => text(root(el).querySelector("[data-pending-status]"));

  it("offers Check again, which reads the receipt again without sending anything", async () => {
    const api = fakeGiveBackApi(PENDING);
    const { el } = await mount(api);
    expect(text(check(el))).toBe(t("give_back.check_again"));
    expect(status(el)).toBe("");
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(api.readGiveBack).toHaveBeenCalledTimes(2);
    expect(choice(el, "goodwill")!.disabled).toBe(true);
    api.readGiveBack.mockResolvedValueOnce(VIEW);
    check(el)!.click();
    await vi.waitFor(() => expect(choice(el, "goodwill")!.disabled).toBe(false));
    expect(check(el)).toBeNull();
    expect(status(el)).toBe("");
    expect(api.readGiveBack).toHaveBeenCalledTimes(3);
    expect(api.giveBack).not.toHaveBeenCalled();
    expect(api.refundTransaction).not.toHaveBeenCalled();
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
  });

  it("says when the receipt could not be read again, and keeps what it showed", async () => {
    const api = fakeGiveBackApi(PENDING);
    const { el } = await mount(api);
    api.readGiveBack.mockRejectedValueOnce({ code: "network" });
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.read_failed")));
    expect(choice(el, "goodwill")!.disabled).toBe(true);
    expect(check(el)).not.toBeNull();
  });

  it("holds back the full-disk screen while Check again is out and while its answer is shown", async () => {
    const api = fakeGiveBackApi(PENDING);
    const { el } = await mount(api);
    const held = vi.fn();
    el.addEventListener("give-back-held", (event) => held((event as CustomEvent).detail.held));
    const answer = deferred<GiveBackView>();
    api.readGiveBack.mockImplementationOnce(() => answer.promise);
    check(el)!.click();
    await el.updateComplete;
    expect(held.mock.calls).toEqual([[true]]);
    answer.resolve(PENDING);
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(held.mock.calls).toEqual([[true]]);
    api.readGiveBack.mockResolvedValueOnce(VIEW);
    check(el)!.click();
    await vi.waitFor(() => expect(check(el)).toBeNull());
    expect(held.mock.calls).toEqual([[true], [false]]);
  });

  const prompt = (el: TillGiveBackDialog) =>
    root(el).querySelector<HTMLElementTagNameMap["till-supervisor-override-dialog"]>(
      "till-supervisor-override-dialog",
    );
  const approve = (el: TillGiveBackDialog) =>
    prompt(el)!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
    );
  const notPermitted = {
    code: "authorization.not_permitted",
    permission: "sale.refund",
    status: 403,
  };
  /** A receipt whose card refund, sent by another till, the box has waiting. */
  function waitingApi() {
    const api = fakeGiveBackApi(PENDING);
    api.getRefundableTenders.mockResolvedValue([WAITING_TENDER]);
    return api;
  }

  it("has the box ask the card company about that same refund, and says it is back once it is", async () => {
    const api = waitingApi();
    const { el } = await mount(api);
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(api.retryTenderRefund.mock.calls).toEqual([["refund-1", undefined]]);
    expect(choice(el, "goodwill")!.disabled).toBe(true);

    api.retryTenderRefund.mockResolvedValueOnce(refundAnswer({ state: "completed" }));
    api.readGiveBack.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(VIEW);
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe("€5.00 is refunded to card ··4242."));
    expect(choice(el, "goodwill")!.disabled).toBe(false);
    expect(check(el)).toBeNull();
    expect(api.retryTenderRefund).toHaveBeenCalledTimes(2);
    expect(api.giveBack).not.toHaveBeenCalled();
    expect(api.refundTransaction).not.toHaveBeenCalled();
    await choose(el, "goodwill");
    refundBackButton(el).click();
    await el.updateComplete;
    expect(status(el)).toBe("");
  });

  it("only reads the receipt when the box has settled the refund meanwhile, asking the card company nothing", async () => {
    const api = waitingApi();
    const { el } = await mount(api);
    api.readGiveBack.mockResolvedValueOnce(VIEW);
    check(el)!.click();
    await vi.waitFor(() => expect(check(el)).toBeNull());
    expect(status(el)).toBe("");
    expect(api.getRefundableTenders).not.toHaveBeenCalled();
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "tender_refund.failed"],
    ["provider_balance_unavailable", "refund.provider_balance_unavailable"],
  ] as const)(
    "says the card company did not make it (reason %s), and offers the choices again",
    async (refusalReason, key) => {
      const api = waitingApi();
      const { el } = await mount(api);
      api.retryTenderRefund.mockResolvedValueOnce(
        refundAnswer({ state: "failed", ...(refusalReason && { refusalReason }) }),
      );
      api.readGiveBack.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(VIEW);
      check(el)!.click();
      await vi.waitFor(() => expect(status(el)).toContain(t(key)));
      expect(status(el)).toContain(t("tender_refund.failed"));
      expect(status(el).includes(t("refund.provider_balance_unavailable"))).toBe(
        refusalReason !== undefined,
      );
      expect(choice(el, "goodwill")!.disabled).toBe(false);
    },
  );

  it("says SumUp already refunded it, and not that the refund failed", async () => {
    const api = waitingApi();
    const { el } = await mount(api);
    api.retryTenderRefund.mockResolvedValueOnce(
      refundAnswer({ state: "failed", returned: "25.00" }),
    );
    api.readGiveBack.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(VIEW);
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toContain("SumUp shows €25.00 already refunded."));
    expect(status(el)).not.toContain(t("tender_refund.failed"));
  });

  it("names no card number when the card has none, and keeps the outcome when the receipt cannot be read after it", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockResolvedValue([{ ...WAITING_TENDER, last4: null }]);
    const { el } = await mount(api);
    api.retryTenderRefund.mockResolvedValueOnce(
      refundAnswer({ state: "completed", appliedAmount: "4.00", tipAmount: "1.50" }),
    );
    api.readGiveBack
      .mockResolvedValueOnce(PENDING)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    check(el)!.click();
    await vi.waitFor(() =>
      expect(status(el)).toBe(`€5.50 is refunded to the card. ${t("tender_refund.read_failed")}`),
    );
    expect(check(el)).not.toBeNull();
  });

  it("asks an approver when the person signed in may not, then asks the card company with their PIN", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(notPermitted);
    const { el } = await mount(api);
    check(el)!.click();
    await vi.waitFor(() => expect(prompt(el)).not.toBeNull());
    expect(api.listApprovers).toHaveBeenCalledWith(["sale.refund"], {
      signal: expect.any(AbortSignal),
    });
    api.retryTenderRefund.mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
    approve(el);
    await vi.waitFor(() => expect(prompt(el)!.error).not.toBeNull());
    api.retryTenderRefund.mockResolvedValueOnce(refundAnswer({ state: "completed" }));
    api.readGiveBack.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(VIEW);
    approve(el);
    await vi.waitFor(() => expect(status(el)).toBe("€5.00 is refunded to card ··4242."));
    expect(prompt(el)).toBeNull();
    const approver = { personId: "boss", pin: "1234" };
    expect(api.retryTenderRefund.mock.calls).toEqual([
      ["refund-1", undefined],
      ["refund-1", approver],
      ["refund-1", approver],
    ]);
  });

  it("asks the card company nothing when the approver step is cancelled, and still offers Check again", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(notPermitted);
    const { el } = await mount(api);
    check(el)!.click();
    await vi.waitFor(() => expect(prompt(el)).not.toBeNull());
    prompt(el)!.dispatchEvent(new CustomEvent("override-cancel"));
    await el.updateComplete;
    expect(prompt(el)).toBeNull();
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    expect(check(el)!.disabled).toBe(false);
  });

  it.each([
    ["the box's answer is lost", () => new TypeError("Failed to fetch"), "give_back.uw_unknown"],
    [
      "the refund is one the box does not know",
      () => ({ code: "tender.refund_not_found", status: 404 }),
      "tender.refund_not_found",
    ],
    [
      "the box's disk is full",
      () => ({ code: "storage.disk_full", status: 507 }),
      "storage.disk_full",
    ],
    [
      "the box's time is not confirmed",
      () => ({ code: "clock.unconfirmed", status: 409 }),
      "clock.unconfirmed",
    ],
  ] as const)("says so when %s, claiming nothing about the money", async (_what, error, said) => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(error());
    const { el } = await mount(api);
    check(el)!.click();
    await vi.waitFor(() =>
      expect(status(el)).toBe(said === "give_back.uw_unknown" ? t(said) : codeMessage(said, "en")),
    );
    expect(check(el)!.disabled).toBe(false);
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.pending_unanswered")));
    expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1", "refund-1"]);
  });

  it("says who may approve could not be read, pointing at Check again", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce(notPermitted);
    api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    check(el)!.click();
    await vi.waitFor(() => expect(status(el)).toBe(t("give_back.uw_approvers_failed")));
    expect(prompt(el)).toBeNull();
  });

  it("tells the till the sign-in ended when the asking is refused for it", async () => {
    const api = waitingApi();
    api.retryTenderRefund.mockRejectedValueOnce({ code: "session.required", status: 401 });
    const { el } = await mount(api);
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);
    check(el)!.click();
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
  });

  it("asks once when pressed twice, and keeps the window open until that is answered", async () => {
    const api = waitingApi();
    const { el } = await mount(api);
    const answer = deferred<ReturnType<typeof refundAnswer>>();
    api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
    const held = vi.fn();
    el.addEventListener("give-back-held", (event) => held((event as CustomEvent).detail.held));
    check(el)!.click();
    check(el)!.click();
    await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
    await el.updateComplete;
    check(el)!.click();
    expect(check(el)!.disabled).toBe(true);
    const dialog = root(el).querySelector("wt-dialog")!;
    expect(dialog.dismissible).toBe(false);
    refundBackButton(el).click();
    await dialog.updateComplete;
    expect(dialog.open).toBe(true);
    expect(held.mock.calls).toEqual([[true]]);

    answer.resolve(refundAnswer({ state: "completed" }));
    api.readGiveBack.mockResolvedValueOnce(VIEW);
    await vi.waitFor(() => expect(status(el)).toBe("€5.00 is refunded to card ··4242."));
    expect(api.readGiveBack).toHaveBeenCalledTimes(3);
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    expect(dialog.dismissible).toBe(true);
    expect(held.mock.calls).toEqual([[true]]);
  });

  it("asks no approver when the window is taken away while the asking is out", async () => {
    const api = waitingApi();
    const { el } = await mount(api);
    const answer = deferred<ReturnType<typeof refundAnswer>>();
    api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
    check(el)!.click();
    await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
    el.remove();
    answer.reject(notPermitted);
    await vi.waitFor(() => expect(api.listApprovers).toHaveBeenCalledOnce());
    await api.listApprovers.mock.results[0]!.value;
    await el.updateComplete;
    expect(prompt(el)).toBeNull();
    expect(api.retryTenderRefund).toHaveBeenCalledOnce();
  });

  const reads = [
    ["the receipt is", "readGiveBack", PENDING],
    ["its payments are", "getRefundableTenders", [WAITING_TENDER]],
  ] as const;
  it.each(reads)(
    "asks the card company nothing, sending no approver's PIN, when the window is taken away while %s read",
    async (_what, read, answer) => {
      const api = waitingApi();
      api.retryTenderRefund.mockRejectedValueOnce(notPermitted);
      const { el } = await mount(api);
      check(el)!.click();
      await vi.waitFor(() => expect(prompt(el)).not.toBeNull());
      const held = deferred<never>();
      api[read].mockClear();
      api[read].mockImplementationOnce(() => held.promise);
      const ended = checkEnded(el);
      approve(el);
      await vi.waitFor(() => expect(api[read]).toHaveBeenCalledOnce());
      el.remove();
      held.resolve(answer as never);
      await ended();
      expect(api.retryTenderRefund.mock.calls).toEqual([["refund-1", undefined]]);
    },
  );

  it("asks about no further refund when the window is taken away while one is asked about", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockResolvedValue([
      WAITING_TENDER,
      { ...WAITING_TENDER, tenderId: "card-2", pendingRefundId: "refund-2" },
    ]);
    const { el } = await mount(api);
    const answer = deferred<ReturnType<typeof refundAnswer>>();
    api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
    const ended = checkEnded(el);
    check(el)!.click();
    await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
    el.remove();
    answer.resolve(refundAnswer({ state: "completed" }));
    await ended();
    expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1"]);
  });

  it("tells the till the sign-in ended when that refuses a later refund, though one was answered", async () => {
    const api = waitingApi();
    api.getRefundableTenders.mockResolvedValue([
      WAITING_TENDER,
      { ...WAITING_TENDER, tenderId: "card-2", pendingRefundId: "refund-2" },
    ]);
    api.retryTenderRefund
      .mockResolvedValueOnce(refundAnswer({ state: "completed" }))
      .mockRejectedValueOnce({ code: "session.required", status: 401 });
    const { el } = await mount(api);
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);
    check(el)!.click();
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
  });

  it("offers no Check again while nothing waits for the card company", async () => {
    const { el } = await mount();
    expect(check(el)).toBeNull();
  });
});

describe("Refund method", () => {
  it("shows a terminal refund started after this window opened when choosing how to refund", async () => {
    const api = fakeGiveBackApi(VIEW);
    let notice: { name: string; amount: string } | null = null;
    Object.assign(api, { terminalRefund: async () => ({ notice }) });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    expect(root(el).querySelector("[data-terminal-notice]")).toBeNull();
    notice = { name: "Ana", amount: "5.00" };
    await openRefundMethod(el);
    await vi.waitFor(() =>
      expect(root(el).textContent).toContain(
        "Ana is already refunding €5.00 on the separate terminal.",
      ),
    );
    expect(way(el, "cash")!.disabled).toBe(false);
  });

  it("shows a payment on account's card waiting for the bill's own payments, with what they hold", async () => {
    const deposit = {
      ...CARD,
      manual: true,
      moneyLeft: "22.00",
      extraLeft: "0.00",
      reason: { code: "invoice_correction.own_money_left", params: { money: "49.50" } },
    };
    const { el } = await mount(
      withView({ ways: [{ ...CASH, moneyLeft: "49.50", extraLeft: "0.00" }, deposit] }),
    );
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "55");
    await openRefundMethod(el);

    expect(way(el, "card-1")!.disabled).toBe(true);
    expect(text(root(el).querySelector('[data-way-reason="card-1"]'))).toBe(
      `The bill's own payments still hold ${formatMoney("49.50", "en")}.`,
    );
    expect(way(el, "cash")!.disabled).toBe(false);
  });

  it("keeps the receipt context in the header and then shows the amount at the method", async () => {
    const { el } = await mount();
    el.orderLabel = "Table 4";
    const subtitle = () => root(el).querySelector("wt-top-bar")!.subtitle;
    await el.updateComplete;
    expect(subtitle()).toBe("A/1042 · Table 4");
    await choose(el, "goodwill");
    expect(subtitle()).toBe("Refund · A/1042");
    await reason(el, "complaint");
    await type(el, "12.50");
    await openRefundMethod(el);
    expect(subtitle()).toBe("Refund · €12.50");
  });

  it("keeps an edited amount when staff go back from the method without sending a refund", async () => {
    const { el, api } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "12.50");

    const picker = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=reason]")!;
    expect(picker.label).toBe("Why");
    expect(picker.variant).toBe("boxed");
    const next = root(el).querySelector<HTMLElement>("[data-next]");
    expect(text(next)).toBe("Next · €12.50");
    await userEvent.click(page.elementLocator(next!));
    expect(root(el).querySelector("wt-price-input[name=amount]")).toBeNull();
    expect(heading(el)).toBe("Refund method");
    expect(root(el).querySelector("[data-how] legend")).toBeNull();
    expect(root(el).querySelector("[data-how]")!.getAttribute("aria-label")).toBe(
      "Payment to refund",
    );
    expect(text(way(el, "cash"))).toBe("");
    expect(text(submit(el))).toBe("Refund €12.50");
    expect(api.giveBack).not.toHaveBeenCalled();

    await userEvent.click(page.elementLocator(refundBackButton(el)));
    expect(amountField(el).value).toBe("12.50");
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=reason]")
        ?.value,
    ).toBe("complaint");
  });

  it.each([
    { purpose: "goodwill", amount: "35", label: "Refund €35.00", first: CASH },
    {
      purpose: "extra",
      amount: "5",
      label: "Refund €5.00",
      first: { ...CARD, way: "card-2", last4: "1928", extraLeft: "2.00" },
    },
  ])(
    "lets staff change method when the default holds less than the entered $purpose amount",
    async ({ purpose, amount, label, first }) => {
      const api = withView({
        ways: [first, { ...CARD, moneyLeft: "40.00", extraLeft: "5.00" }],
      });
      api.previewGiveBack.mockImplementation(async (_saleId, request) => {
        if (request.purpose === "goodwill" && request.way === "cash")
          throw { code: "management.request_invalid", field: "amount" };
        return previewFor(request);
      });
      const { el } = await mount(api);
      await choose(el, purpose);
      await reason(el, "complaint");
      await type(el, amount);

      const next = root(el).querySelector<HTMLElement>("[data-next]");
      expect(next).not.toBeNull();
      await userEvent.click(page.elementLocator(next!));
      expect(submit(el)).not.toBeNull();
      if (purpose === "extra") {
        expect(submit(el).disabled).toBe(false);
        expect(text(submit(el))).toBe("Refund €2.00");
        expect(text(root(el).querySelector("[data-left]"))).toBe("€3.00 left to refund.");
      } else {
        expect(submit(el).disabled).toBe(true);
        const lines = bottom(el).split("\n");
        expect(lines, "each thing refused on its own line").toHaveLength(2);
        expect(lines[1]).toBe("This amount cannot be refunded this way.");
      }
      await userEvent.click(
        page.elementLocator(root(el).querySelector<HTMLElement>('[data-way="card-1"]')!),
      );
      await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
      expect(text(submit(el))).toBe(label);
      expect(api.giveBack).not.toHaveBeenCalled();
    },
  );

  it("offers only the card without cash capability", async () => {
    const { el } = await mount(splitRefundApi());
    el.capabilities = ["integrated-card-payment"];
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "10");
    await openRefundMethod(el);
    expect(way(el, "cash")).toBeNull();
    expect(text(way(el, "card-1"))).toContain("4242");
  });

  it("names a tip separately while day close offers only the bill overpayment", async () => {
    const billExtra = {
      workingOrderId: "wo-4",
      held: "5.00",
      overpaid: "5.00",
      pending: false,
      destinations: [],
    };
    const { el } = await mount(withView({ billExtra, ways: [{ ...CARD, tipLeft: "3.00" }] }));
    const row = choice(el, "extra")!;
    expect([row.label, row.hint]).toEqual(["Overpaid", "€5.00"]);
    const held = root(el).querySelector("[data-held-tip]")!;
    expect(text(held)).toBe("Tip €3.00");
    for (const [part, edge] of [
      ["label", "left"],
      ["hint", "right"],
    ] as const) {
      const expected = row.shadowRoot!.querySelector(`[part="${part}"]`)!.getBoundingClientRect();
      expect(held.getBoundingClientRect()[edge]).toBeCloseTo(expected[edge], 0);
    }
  });

  it.each([
    [undefined, ["Overpaid", "", "€8.00 overpaid: €5.00 when the day closed and €3.00 since."]],
    [true, ["Overpaid", "€8.00", ""]],
  ])(
    "shows the amount alone when a payment with its own receipt holds some: %s",
    async (inAdvances, drawn) => {
      const bill = { workingOrderId: "wo-4", held: "5.00", overpaid: "8.00", inAdvances };
      const billExtra = { ...bill, pending: false, destinations: [] };
      const { el } = await mount(withView({ billExtra }));
      const row = choice(el, "extra")!;
      expect([row.label, row.hint, text(row)]).toEqual(drawn);
    },
  );

  it("offers no extra switch while bill excess remains", async () => {
    const bill = { workingOrderId: "wo-4", held: "5.00", overpaid: "5.00" };
    const billExtra = { ...bill, pending: false, destinations: [] };
    const { el } = await mount(withView({ billExtra, ways: [{ ...CARD, tipLeft: "3.00" }] }));
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(text(submit(el))).toBe("Refund €8.00");
    expect(root(el).querySelector("wt-switch[name=extra]")).toBeNull();
  });

  it("shows only the money going back now and clears the remainder on returning to Cash", async () => {
    const api = splitRefundApi();
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "20");
    await openRefundMethod(el);
    expect(way(el, "cash")!.selected).toBe(true);
    const wayLimit = wayText(el, "cash");
    expect(text(submit(el))).toBe("Refund €20.00");
    const pending = deferred<GiveBackPreview>();
    const preview = api.previewGiveBack.getMockImplementation()!;
    api.previewGiveBack.mockReturnValueOnce(pending.promise);
    way(el, "card-1")!.click();
    await el.updateComplete;
    expect(submit(el).disabled).toBe(true);
    expect(text(submit(el))).toBe(t("give_back.submit_any"));
    pending.resolve(await preview(...api.previewGiveBack.mock.lastCall!));
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €17.00"));
    expect(text(root(el).querySelector("[data-left]"))).toBe("€3.00 left to refund.");
    expect(getComputedStyle(root(el).querySelector("[data-left]")!).fontSize).toBe("14px");
    way(el, "cash")!.click();
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €20.00"));
    expect(root(el).querySelector("[data-left]")).toBeNull();
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    const cash = {
      purpose: "goodwill",
      amount: "20.00",
      extra: "0.00",
      way: "cash",
      cashInstead: true,
    };
    expect(api.previewGiveBack.mock.lastCall![1]).toEqual(cash);
    expect(api.giveBack.mock.lastCall![1].request).toEqual(cash);
    expect(wayLimit).toBe("Cash · up to €20.00");
  });

  it("shows a partial payout before sending when retrying a failed check", async () => {
    const api = splitRefundApi();
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "20");
    await openRefundMethod(el);
    api.previewGiveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    way(el, "card-1")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.preview_failed")));
    submit(el).click();
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €17.00"));
    expect(asksOf(el)).toEqual([]);
  });

  it("offers Cash first even when only a card paid and respects the box's card refusal", async () => {
    const api = withView({
      ways: [{ ...CARD, cashInstead: { available: true, reason: null } }],
      refundDestinations: {
        goodwill: [
          { way: "cash", maximum: "17.00", available: true, reason: null },
          {
            way: "card-1",
            maximum: "17.00",
            available: false,
            reason: { code: "tender.refund_unavailable" },
          },
        ],
        dishes: [],
        extra: [],
      },
    });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(root(el).querySelector("[data-way]")).toBe(way(el, "cash"));
    expect(way(el, "cash")!.selected).toBe(true);
    expect(way(el, "card-1")!.disabled).toBe(true);
    expect(root(el).querySelector('input[name="refundPayout"]')).toBeNull();
    expect(api.previewGiveBack.mock.lastCall![1]).toMatchObject({ way: "cash", cashInstead: true });
  });

  it.each(["first", "deposit", "drawer", "waiting"])(
    "Cash for a card deposit or limited by a missing drawer: %s",
    async (mode) => {
      const first = mode === "first" || mode === "waiting";
      const blocked = mode === "drawer" || mode === "waiting";
      const cash = first ? "49.50" : "15.00";
      const card = mode === "drawer" ? "25.00" : "22.00";
      const total = first ? "71.50" : blocked ? "40.00" : card;
      const held = { code: "invoice_correction.own_money_left", params: { money: cash } };
      const wait = first ? held : null;
      const own = mode === "deposit" ? [] : [{ ...CASH, moneyLeft: cash }];
      const api = withView({
        ways: [
          ...own,
          {
            ...CARD,
            extraLeft: "0.00",
            moneyLeft: card,
            reason: wait,
            cashInstead: {
              available: !first && !blocked,
              reason: blocked ? { code: "drawer.no_printer" } : wait,
            },
          },
        ],
        refundDestinations: {
          dishes: [],
          extra: [],
          goodwill: [
            { way: "cash", maximum: blocked ? cash : total, available: true, reason: null },
            { way: CARD.way, maximum: card, available: !first, reason: wait },
          ],
        },
      });
      if (blocked) {
        const underWay = { ...UNDER_WAY, gross: total, moneyBack: cash, left: card, fileNow: null };
        const part = { kind: "correction", amount: total, state: "pending" } as const;
        const parts = [{ ...part, cashGiven: cash, correctionId: underWay.id }];
        const result = { parts, underWay, rest: null, refusal: null, replayed: false };
        api.giveBack.mockResolvedValue(result);
      }
      const { el } = await mount(api);
      await choose(el, "goodwill");
      await reason(el, "complaint");
      await type(el, total);
      await openRefundMethod(el);
      expect(way(el, "cash")).toMatchObject({
        selected: true,
        disabled: false,
        hint: "up to €" + (blocked ? cash : total),
      });
      expect(text(root(el))).not.toContain(t("refund_payout.no_drawer"));
      if (blocked) {
        expect(way(el, CARD.way)).toMatchObject({ disabled: first, hint: "up to €" + card });
        await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €" + cash));
        expect(text(root(el).querySelector("[data-left]"))).toBe("€" + card + " left to refund.");
      }
      await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
      submit(el).click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
      const payout = blocked ? { cashInstead: true, cashAmount: cash } : { cashInstead: true };
      const ask = { purpose: "goodwill", amount: total, extra: "0.00", way: "cash", ...payout };
      expect(api.previewGiveBack.mock.lastCall![1]).toEqual(ask);
      expect(api.giveBack.mock.lastCall![1].request).toEqual(ask);
      if (blocked) {
        await vi.waitFor(() => expect(underWay(el)?.correction.left).toBe(card));
        expect(heading(el)).toBe("Refund under way");
      }
    },
  );

  it.each([
    ["Cash is taken", ["take-cash"], ["cash", OUTSIDE]],
    ["no cash is taken", [], [OUTSIDE]],
  ])(
    "gives a booking's payment back outside Waitron, sent twice under one press, where %s",
    async (_, capabilities, offered) => {
      const ways = ["cash", OUTSIDE].map((way) => ({
        ...CASH,
        way,
        moneyLeft: "10.00",
        allowedHere: way === OUTSIDE || offered.includes("cash"),
      }));
      const goodwill = ways.map(({ way, allowedHere: available }) => ({
        way,
        maximum: "10.00",
        available,
        reason: null,
      }));
      const api = withView({ ways, refundDestinations: { dishes: [], goodwill, extra: [] } });
      api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
        ...previewFor(request),
        parts: [{ kind: "correction", amount: request.amount, way: request.way, lineIds: [] }],
      }));
      api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      api.refundDrawers.mockResolvedValue([{ id: "bar", name: "Bar" }]);
      const { el } = await mount(api);
      el.capabilities = capabilities;
      await choose(el, "goodwill");
      expect(text(root(el).querySelector("[data-up-to]"))).toBe("Refund up to €10.00.");
      await reason(el, "complaint");
      await type(el, "8");
      await openRefundMethod(el);
      expect(
        [...root(el).querySelectorAll("[data-way]")].map((row) => row.getAttribute("data-way")),
      ).toEqual(offered);
      if (offered.includes("cash")) {
        expect(way(el, "cash")!.selected).toBe(true);
        expect(wayText(el, OUTSIDE)).toBe("Outside Waitron · up to €8.00");
        expect(root(el).querySelector("[name=drawer]")).not.toBeNull();
        way(el, OUTSIDE)!.click();
        await el.updateComplete;
      }
      expect(root(el).querySelector("[name=drawer]")).toBeNull();
      expect(text(way(el, OUTSIDE))).toBe(offered.includes("cash") ? "" : "Outside Waitron");
      await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
      expect(text(submit(el))).toBe("Record €8.00 refunded");

      submit(el).click();
      await vi.waitFor(() =>
        expect(text(root(el).querySelector("[data-lost]"))).toBe("€8.00 Outside Waitron"),
      );
      root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
      await vi.waitFor(() =>
        expect(text(root(el).querySelector("[data-outcome]"))).toBe(
          "€8.00 refunded outside Waitron",
        ),
      );
      const request = { purpose: "goodwill", amount: "8.00", extra: "0.00", way: OUTSIDE };
      expect(asksOf(el).map((ask) => ask.request)).toEqual([request, request]);
      const [first, again] = api.giveBack.mock.calls.map(([, body]) => body.submissionIds);
      expect(again).toEqual(first);
    },
  );

  it("sends combined Cash with a refund PIN", async () => {
    const api = splitRefundApi();
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      needs: ["sale.refund"],
    }));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(way(el, "cash")!.selected).toBe(true);
    expect(way(el, "cash")!.getBoundingClientRect().bottom).toBeLessThan(
      way(el, "card-1")!.getBoundingClientRect().top,
    );
    await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
    submit(el).click();
    await vi.waitFor(() =>
      expect(root(el).querySelector("till-supervisor-override-dialog")).not.toBeNull(),
    );
    expect(api.giveBack).not.toHaveBeenCalled();
    const pin = root(el).querySelector("till-supervisor-override-dialog")!;
    expect(pin.sheet?.prompt).toBe("Enter a PIN with Give cash refunds permission");
    pin.dispatchEvent(
      new CustomEvent("override-confirm", {
        detail: { personId: "boss", pin: "1234" },
        bubbles: true,
      }),
    );
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    const expected = {
      purpose: "goodwill",
      amount: "5.00",
      extra: "0.00",
      way: "cash",
      cashInstead: true,
    };
    expect(api.previewGiveBack.mock.lastCall![1]).toEqual(expected);
    expect(api.giveBack.mock.lastCall![1]).toMatchObject({
      request: expected,
      override: { personId: "boss", pin: "1234" },
    });
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-outcome]"))).toContain(
        "€5.00 refunded in cash Give the customer €5.00 in cash.",
      ),
    );
  });

  it("asks for a correction approver, not a Give cash refunds one, when cash for a card needs sale.rectify", async () => {
    const api = splitRefundApi();
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      needs: ["sale.rectify"],
    }));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(way(el, "cash")!.selected).toBe(true);
    await vi.waitFor(() =>
      expect(api.previewGiveBack.mock.lastCall?.[1]).toMatchObject({ cashInstead: true }),
    );
    await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
    submit(el).click();
    await vi.waitFor(() =>
      expect(root(el).querySelector("till-supervisor-override-dialog")).not.toBeNull(),
    );
    const pin = root(el).querySelector("till-supervisor-override-dialog")!;

    expect(pin.sheet?.prompt).toBe(t("give_back.approval_prompt"));
    expect(t("give_back.approval_prompt")).not.toBe(t("refund_payout.pin"));
    expect(api.listApprovers).toHaveBeenCalledWith(["sale.rectify"], {
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    [["sale.refund"] as GiveBackRight[], true],
    [[] as GiveBackRight[], false],
  ])(
    "waits until staff press Refund to ask for a PIN when combined Cash needs %j",
    async (needs, required) => {
      const api = splitRefundApi();
      api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
        ...previewFor(request),
        needs,
      }));
      const { el } = await mount(api);
      await choose(el, "goodwill");
      await reason(el, "complaint");
      await type(el, "5");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
      const pin = () => root(el).querySelector("till-supervisor-override-dialog");
      expect(pin()).toBeNull();
      expect(text(root(el))).not.toContain(t("refund_payout.pin"));
      submit(el).click();
      if (required) {
        await vi.waitFor(() => expect(pin()?.sheet?.prompt).toBe(t("refund_payout.pin")));
        expect(api.giveBack).not.toHaveBeenCalled();
      } else {
        await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
        expect(pin()).toBeNull();
      }
    },
  );

  it("fits the Spanish back label at phone width", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(390, 844);
    setLocale("es");
    const { el } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "10");
    await openRefundMethod(el);
    const bar = root(el).querySelector("wt-top-bar")!;
    await bar.updateComplete;
    const back = bar.shadowRoot!.querySelector(".back-label")!;
    expect(back.textContent).toBe(es["give_back.goodwill"]);
    expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
  });

  it.each(["extra", "goodwill", "dishes"] as const)(
    "keeps the Spanish Back label whole beside the %s step's title at phone width",
    async (purpose) => {
      const viewport = { width: innerWidth, height: innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(390, 844);
      setLocale("es");
      const { el } = await mount();
      await choose(el, purpose);
      const bar = root(el).querySelector("wt-top-bar")!;
      await bar.updateComplete;
      await document.fonts.ready;
      const back = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
      expect(back.textContent).toBe(es["give_back.title"]);
      expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
      const title = bar.shadowRoot!.querySelector(".title")!.getBoundingClientRect();
      const barBox = bar.getBoundingClientRect();
      expect(Math.abs(title.left - barBox.left - (barBox.right - title.right))).toBeLessThan(1);
    },
  );

  it("shows no cash summary when the correction leaves money to return", async () => {
    const api = splitRefundApi();
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "20");
    await openRefundMethod(el);
    way(el, "card-1")!.click();
    await el.updateComplete;
    expect(way(el, "cash")!.selected).toBe(false);
    expect(way(el, "card-1")!.selected).toBe(true);
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-left]"))).toBe("€3.00 left to refund."),
    );
    expect(text(root(el))).not.toContain(t("refund_payout.pin"));
    expect(root(el).textContent).not.toContain("will be refunded in cash");
  });

  it("caps each offer at the typed amount, and shows a held one unavailable with its line", async () => {
    const held = { code: "tender.refund_in_progress" };
    const { el } = await mount(
      withView({ ways: [CASH, { ...CARD, pending: true, reason: held }] }),
    );
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(heading(el)).toBe("Refund method");
    expect(wayText(el, "cash")).toBe("Cash · up to €5.00");
    expect(wayText(el, "card-1")).toBe("Card ending 4242 · up to €5.00");
    expect(way(el, "cash")!.selected).toBe(true);
    expect(way(el, "card-1")!.disabled).toBe(true);
    expect(text(root(el).querySelector('[data-way-reason="card-1"]'))).toBe(
      codeMessage(held.code, "en"),
    );
  });

  it("says up to what can go back on goodwill, all the money left", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    expect(amountField(el).value).toBe("");
    expect(text(root(el).querySelector("[data-up-to]"))).toBe("Refund up to €47.00.");
  });

  it("treats a payment this device does not take as held, and picks the next", async () => {
    const card = {
      ...CARD,
      cashInstead: { available: false, reason: { code: "device.cash_not_allowed" } },
    };
    const { el } = await mount(withView({ ways: [{ ...CASH, allowedHere: false }, card] }));
    el.capabilities = ["integrated-card-payment"];
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(way(el, "cash")!.disabled).toBe(true);
    expect(text(root(el).querySelector("[data-way-reason=cash]"))).toBe(
      t("give_back.way_not_here"),
    );
    expect(way(el, "card-1")!.selected).toBe(true);
    expect(root(el).querySelector('input[name="refundPayout"]')).toBeNull();
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(asksOf(el)).toHaveLength(1));
    expect(asksOf(el)[0]!.request.way).toBe("card-1");
  });
});

describe("the extra paid on top", () => {
  it("accepts the combined Cash offer for tips on two payments", async () => {
    const { el, api } = await mount(
      withView({
        ways: [{ ...CASH, extraLeft: "2.00" }, CARD],
        extraPaid: "5.00",
        refundDestinations: {
          dishes: [],
          goodwill: [],
          extra: [
            { way: "cash", maximum: "5.00", available: true, reason: null },
            { way: "card-1", maximum: "3.00", available: true, reason: null },
          ],
        },
      }),
    );
    await choose(el, "extra");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(root(el).querySelector("[data-how]")).not.toBeNull();
    expect(api.previewGiveBack.mock.lastCall![1]).toMatchObject({
      amount: "5.00",
      way: "cash",
      cashInstead: true,
    });
    way(el, "card-1")!.click();
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €3.00"));
    expect(text(root(el).querySelector("[data-left]"))).toBe("€2.00 left to refund.");
    expect(api.previewGiveBack.mock.lastCall![1]).toMatchObject({ amount: "3.00", way: "card-1" });
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    expect(api.giveBack.mock.lastCall![1].request).toEqual(api.previewGiveBack.mock.lastCall![1]);
  });

  it("fills the extra in, offers only payments holding one, and previews it alone", async () => {
    const { el, api } = await mount();
    await choose(el, "extra");
    expect(amountField(el).label).toBe("Extra to refund");
    expect(amountField(el).value).toBe("3.00");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(way(el, "cash")).toBeNull();
    expect(text(way(el, "card-1"))).toBe("Card ending 4242");
    expect(text(submit(el))).toBe("Refund €3.00");
    expect(root(el).querySelector("wt-switch[name=extra]")).toBeNull();
    await vi.waitFor(() =>
      expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", {
        purpose: "extra",
        amount: "3.00",
        extra: "0.00",
        way: "card-1",
      }),
    );
  });

  async function extraWay(ways: GiveBackWay[], chosen: string) {
    const api = withView({ ways, extraPaid: "9.50" });
    const { el } = await mount(api);
    await choose(el, "extra");
    await reason(el, "complaint");
    await openRefundMethod(el);
    way(el, chosen)!.click();
    await el.updateComplete;
    await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
    return el;
  }

  it("offers only a return to the card under a card, even with a cash alternative", async () => {
    const card = { ...CARD, extraLeft: "9.50", cashInstead: { available: true, reason: null } };
    const el = await extraWay([card, { ...CASH, extraLeft: "9.50" }], "card-1");
    expect(text(submit(el))).toBe("Refund €9.50");
    expect(root(el).querySelector('input[name="refundPayout"]')).toBeNull();
    way(el, "cash")!.click();
    await el.updateComplete;
    await vi.waitFor(() => expect(text(submit(el))).toBe("Refund €9.50"));
  });

  it("shows the amount alone on Refund for cash payments", async () => {
    const el = await extraWay([{ ...CASH, extraLeft: "9.50" }], "cash");
    expect(text(root(el).querySelector("p[data-way=cash]"))).toBe("Cash");
    expect(text(submit(el))).toBe("Refund €9.50");
  });

  const cashHoldsLess = [
    { ...CARD, moneyLeft: "40.00", extraLeft: "9.50" },
    { ...CASH, moneyLeft: "5.00", extraLeft: "5.00" },
  ];
  const cardHoldsLess = [
    { ...CARD, moneyLeft: "4.50", extraLeft: "4.50" },
    { ...CASH, moneyLeft: "20.00", extraLeft: "9.50" },
  ];
  it.each([
    {
      chosen: "cash",
      locale: "en",
      label: "Refund €5.00",
      left: "€4.50 left to refund.",
      ways: cashHoldsLess,
    },
    {
      chosen: "card-1",
      locale: "en",
      label: "Refund €4.50",
      left: "€5.00 left to refund.",
      ways: cardHoldsLess,
    },
    {
      chosen: "cash",
      locale: "es",
      label: "Devolver 5,00 €",
      left: "Quedan 4,50 € por devolver.",
      ways: cashHoldsLess,
    },
  ])(
    "shows the remainder when the $chosen payment holds less than the amount ($locale)",
    async ({ chosen, locale, label, left, ways }) => {
      setLocale(locale);
      const api = withView({ ways, extraPaid: "9.50" });
      const { el } = await mount(api);
      await choose(el, "extra");
      await reason(el, "complaint");
      await type(el, "9.50");
      await openRefundMethod(el);
      way(el, chosen)!.click();
      await el.updateComplete;
      await vi.waitFor(() => expect(text(submit(el))).toBe(label));
      expect(submit(el).disabled).toBe(false);
      expect(text(root(el).querySelector("[data-left]"))).toBe(left);
    },
  );
});

describe("the refund preview", () => {
  describe.each([
    ["en-GB", "Refund €10.00"],
    ["es-ES", "Devolver 10,00 €"],
  ] as const)("in %s", (locale, label) => {
    it.each([
      { method: "cash", payment: CASH },
      { method: "a connected reader", payment: CARD },
      { method: "a separate terminal", payment: { ...CARD, manual: true } },
    ])("puts the amount on Refund without a summary card for $method", async ({ payment }) => {
      setLocale(locale);
      const api = withView({ ways: [payment] });
      api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
        ...previewFor(request),
        manual: payment.manual,
      }));
      const { el } = await mount(api);
      await choose(el, "goodwill");
      await reason(el, "complaint");
      await type(el, "10");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      expect(text(submit(el))).toBe(label);
      expect(root(el).querySelector("[data-summary]")).toBeNull();
    });
  });

  it("puts a wait the preview finds at the bottom and keeps the Refund button quiet", async () => {
    const api = fakeGiveBackApi();
    api.previewGiveBack.mockRejectedValue({ code: "clock.unconfirmed" });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "10");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("clock.unconfirmed", "en")));
    expect(submit(el).variant).toBe("secondary");
  });

  it("says a preview that could not reach the box could not be checked", async () => {
    const api = fakeGiveBackApi();
    api.previewGiveBack.mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.preview_failed")));
  });
});

describe("Give back", () => {
  it.each(["Next", "Enter"])("asks for dishes on %s and keeps the amount", async (action) => {
    const { el, api } = await mount();
    await choose(el, "dishes");
    await reason(el, "complaint");
    expect(nextButton(el).variant).toBe("primary");
    await type(el, "5");
    expect(nextButton(el).disabled).toBe(false);
    expect(nextButton(el).variant).toBe("primary");
    const group = root(el).querySelector("[data-which]")!.closest("fieldset")!;
    expect(group.hasAttribute("aria-invalid")).toBe(false);
    if (action === "Next") nextButton(el).click();
    else
      amountField(el)
        .shadowRoot!.querySelector("input")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
        );
    await el.updateComplete;
    const first = group.querySelector("wt-dish-pick-row:not([disabled])")!;
    await expect
      .poll(() => first.shadowRoot!.activeElement)
      .toBe(first.shadowRoot!.querySelector('input[type="checkbox"]')!);
    expect(group.getAttribute("aria-invalid")).toBe("true");
    expect(getComputedStyle(group.querySelector("legend")!).color).toBe(
      tokenColour(root(el), "--wt-color-danger"),
    );
    expect(group.querySelector(".error")).toBeNull();
    expect(text(group.querySelector("#dishes-error"))).toBe(t("form.required"));
    expect(api.previewGiveBack).not.toHaveBeenCalled();
    expect(root(el).querySelector("[data-how]")).toBeNull();
    expect(nextButton(el).disabled).toBe(true);
    await tick(el, "croquetas");
    expect(group.querySelector(".error")).toBeNull();
    expect(nextButton(el).disabled).toBe(false);
    await tick(el, "croquetas");
    expect(nextButton(el).disabled).toBe(true);
    await tick(el, "croquetas");
    expect(nextButton(el).disabled).toBe(false);
  });

  it("marks what is missing on the first press and stays disabled until it is fixed", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    nextButton(el).click();
    await el.updateComplete;
    expect(amountField(el).error).toBe(EMPTY_REQUIRED);
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=reason]")!
        .error,
    ).toBe(EMPTY_REQUIRED);
    expect(bottom(el)).toBe("");
    expect(nextButton(el).disabled).toBe(true);
    await type(el, "10");
    expect(nextButton(el).disabled).toBe(true);
    await reason(el, "complaint");
    expect(nextButton(el).disabled).toBe(false);
    expect(bottom(el)).toBe("");
  });

  it("is drawn quiet until the box checked the money back and a reason is chosen, and in its own colour from then until its press is answered", async () => {
    const api = fakeGiveBackApi();
    const check = deferred<GiveBackPreview>();
    api.previewGiveBack.mockImplementationOnce(() => check.promise);
    const answer = deferred<never>();
    api.giveBack.mockImplementationOnce(() => answer.promise);
    const { el } = await mount(api);
    await choose(el, "goodwill");
    expect(nextButton(el).variant).toBe("secondary");
    await type(el, "5");
    await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalledOnce());
    expect(nextButton(el).variant).toBe("secondary");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(submit(el).variant).toBe("secondary");
    check.resolve(previewFor(api.previewGiveBack.mock.calls[0]![1]));
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    expect(submit(el).disabled).toBe(false);
    await backToDetails(el);
    await reason(el, "");
    expect(nextButton(el).variant).toBe("secondary");
    await reason(el, "complaint");
    expect(nextButton(el).variant).toBe("primary");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(submit(el).loading).toBe(true));
    expect(submit(el).variant).toBe("primary");
  });

  it("is drawn quiet while a field a press marked is not fixed", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await type(el, "5");
    await reason(el, "other");
    nextButton(el).click();
    await vi.waitFor(() => expect(nextButton(el).disabled).toBe(true));
    expect(nextButton(el).variant).toBe("secondary");
    await reason(el, "complaint");
    expect(nextButton(el).variant).toBe("primary");
  });

  it.each(["0", "0.00", "-1", "0.001", "abc", "1,000.00"])(
    "refuses the amount %s under the amount, asking the box nothing and giving nothing back",
    async (amount) => {
      const { el, api } = await mount();
      await choose(el, "goodwill");
      await reason(el, "complaint");
      amountField(el).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: amount }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
      nextButton(el).click();
      await vi.waitFor(() =>
        expect(amountField(el).error).toBe(
          t("bill_refund.amount_invalid").replace("{amount}", formatMoney("47.00", "en")),
        ),
      );
      expect(nextButton(el).disabled).toBe(true);
      expect(api.previewGiveBack).not.toHaveBeenCalled();
      expect(api.giveBack).not.toHaveBeenCalled();
    },
  );

  it("hands on what was previewed when pressed", async () => {
    const { el } = await mount();
    await choose(el, "dishes");
    await tick(el, "paella");
    await reason(el, "complaint");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(asksOf(el)).toHaveLength(1));
    expect(asksOf(el)[0]).toEqual({
      request: {
        purpose: "dishes",
        lineIds: ["paella"],
        portionCounts: { paella: 1 },
        amount: "20.00",
        extra: "0.00",
        way: "cash",
      },
      reasonId: "complaint",
      note: null,
      expected: [{ kind: "refund", amount: "20.00", way: "cash" }],
    });
  });

  it("hands on the preview's refund and dish correction", async () => {
    const api = fakeGiveBackApi();
    const parts = [
      { kind: "refund" as const, amount: "20.00", way: "cash" },
      { kind: "correction" as const, amount: "5.00", way: "cash", lineIds: ["croquetas"] },
    ];
    api.previewGiveBack.mockImplementation(async (_saleId: string, request: GiveBackRequest) => ({
      ...previewFor(request),
      parts,
    }));
    const { el } = await mount(api);
    await choose(el, "dishes");
    await tick(el, "paella");
    await tick(el, "croquetas");
    await type(el, "25");
    await reason(el, "complaint");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(asksOf(el)).toHaveLength(1));
    expect(asksOf(el)[0]!.expected).toEqual(parts);
  });
});

describe("in Spanish", () => {
  beforeEach(() => setLocale("es-ES"));

  it("words the choice, a dish and the extra from the approved screens", async () => {
    const said = (key: keyof typeof es, amount = "", card = "") =>
      es[key]
        .replace("{amount}", () => formatMoney(amount, "es-ES"))
        .replace("{card}", () => card)
        .replace(/\s+/g, " ")
        .trim();
    const { el } = await mount();
    expect(text(root(el).querySelector("[data-what-for]"))).toBe(said("give_back.what_for"));
    expect(
      [
        ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
          "wt-choice-tile[data-choice]",
        ),
      ].map((row) => row.label),
    ).toEqual([said("give_back.dishes"), said("give_back.goodwill"), said("give_back.extra")]);
    expect(choice(el, "extra")!.hint).toBe(formatMoney("3.00", "es-ES"));
    await choose(el, "dishes");
    expect(text(root(el).querySelector("[data-which]"))).toBe(said("give_back.which"));
    expect(text(root(el))).toContain(said("give_back.use_cancel"));
    expect(dish(el, "paella")!.description).toBe("");
    expect(dish(el, "salad")!.description).toBe("");
    expect(freeDish(el, "cake").description).toBe(said("give_back.given_free"));
    expect(amountField(el).label).toBe(said("give_back.amount"));
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    expect(wayText(el, "cash").replace(/\s+/g, " ")).toBe(
      `${said("give_back.method_cash")} · ${said("give_back.method_limit", "8.00")}`,
    );
    way(el, "card-1")!.click();
    await el.updateComplete;
    expect(
      root(el)
        .querySelector<HTMLElementTagNameMap["wt-switch"]>("wt-switch[name=extra]")!
        .label.replace(/\s+/g, " "),
    ).toBe(said("give_back.extra_too", "3.00"));
    expect(text(submit(el))).toBe(said("give_back.submit", "8.00"));
  });

  it("words Check again and its answer while a card refund waits", async () => {
    const held = { code: "tender.refund_in_progress" };
    const api = withView({ ways: [{ ...CARD, pending: true, reason: held }] });
    const { el } = await mount(api);
    const check = root(el).querySelector("[data-check-pending]")!;
    expect(text(check)).toBe(es["give_back.check_again"]);
    (check as HTMLElement).click();
    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-pending-status]"))).toBe(
        es["give_back.pending_unanswered"],
      ),
    );
  });
});

describe("choosing and changing", () => {
  it("empties the amount when the last dish is unticked", async () => {
    const { el } = await mount();
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("");
    expect(nextButton(el).disabled).toBe(false);
  });

  it("chooses no payment when every one must wait, and Give back stays disabled", async () => {
    const held = { code: "tender.refund_unavailable" };
    const { el, api } = await mount(
      withView({
        ways: [
          { ...CASH, reason: held },
          { ...CARD, reason: held },
        ],
      }),
    );
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(way(el, "cash")!.selected).toBe(false);
    expect(submit(el).disabled).toBe(true);
    expect(api.previewGiveBack).not.toHaveBeenCalled();
  });

  it("drops the extra when the payment changes to one with none", async () => {
    const other = { ...CARD, way: "card-2", last4: null, moneyLeft: "5.00", extraLeft: "1.50" };
    const { el, api } = await mount(withView({ ways: [CASH, CARD, other] }));
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    way(el, "card-1")!.click();
    await el.updateComplete;
    root(el).querySelector("wt-switch[name=extra]")!.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
    way(el, "cash")!.click();
    await el.updateComplete;
    expect(root(el).querySelector("wt-switch[name=extra]")).toBeNull();
    await vi.waitFor(() =>
      expect(api.previewGiveBack).toHaveBeenLastCalledWith(
        "sale-1",
        expect.objectContaining({ way: "cash", extra: "0.00" }),
      ),
    );
    expect(wayText(el, "card-2")).toBe("Card · up to €5.00");
  });

  it("keeps both suggested and typed extras when switching payments", async () => {
    const other = { ...CARD, way: "card-2", last4: null, moneyLeft: "5.00", extraLeft: "1.50" };
    const { el } = await mount(withView({ ways: [CASH, CARD, other] }));
    await choose(el, "extra");
    expect(amountField(el).value).toBe("3.00");
    await reason(el, "complaint");
    await openRefundMethod(el);
    way(el, "card-2")!.click();
    await backToDetails(el);
    expect(amountField(el).value).toBe("3.00");
    await type(el, "1");
    await openRefundMethod(el);
    way(el, "card-1")!.click();
    await backToDetails(el);
    expect(amountField(el).value).toBe("1");
  });

  it("names no card number where the payment has none", async () => {
    const api = withView({ ways: [{ ...CARD, last4: null }] });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(text(way(el, "card-1"))).toBe("Card");
    expect(text(submit(el))).toBe("Refund €5.00");
  });

  it("keeps Refund ready when an older preview answers late", async () => {
    const api = fakeGiveBackApi();
    const first = deferred<GiveBackPreview>();
    api.previewGiveBack.mockReturnValueOnce(first.promise);
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "4");
    await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalledOnce());
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    first.resolve({ ...previewFor(api.previewGiveBack.mock.calls[0]![1]), needs: ["sale.refund"] });
    await first.promise;
    await el.updateComplete;
    expect(submit(el).variant).toBe("primary");
  });
});

describe("the reason", () => {
  it("asks for a note where the reason needs one, and hands it on trimmed", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await type(el, "5");
    await reason(el, "other");
    nextButton(el).click();
    await el.updateComplete;
    const note = () =>
      root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=note]")!;
    expect(note().error).toBe(EMPTY_REQUIRED);
    const fillNote = async (value: string) => {
      await note().updateComplete;
      await userEvent.fill(page.elementLocator(note().shadowRoot!.querySelector("input")!), value);
      await el.updateComplete;
    };
    await fillNote("x".repeat(1000));
    expect(note().error).toBe(t("bill_refund.reason_long"));
    await fillNote("  Spilt wine  ");
    await vi.waitFor(() => expect(nextButton(el).disabled).toBe(false));
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(asksOf(el)).toHaveLength(1));
    expect(asksOf(el)[0]!.note).toBe("Spilt wine");
    expect(asksOf(el)[0]!.reasonId).toBe("other");
  });

  it("reads the reasons again when they could not be read", async () => {
    const api = fakeGiveBackApi();
    api.listAdjustmentReasons.mockRejectedValueOnce(new Error("offline"));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    const retry = root(el).querySelector<HTMLElement>(
      "[data-reasons-retry] [data-first-read-retry]",
    );
    expect(retry).not.toBeNull();
    retry!.click();
    await vi.waitFor(() => expect(api.listAdjustmentReasons).toHaveBeenCalledTimes(2));
  });

  it("moves keyboard focus to the window's heading once the retried reasons load", async () => {
    const api = fakeGiveBackApi();
    api.listAdjustmentReasons.mockRejectedValueOnce(new Error("offline"));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    root(el).querySelector<HTMLElement>("[data-reasons-retry] [data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(root(el).querySelector("[data-reasons-retry]")).toBeNull());
    const bar = root(el).querySelector("wt-dialog wt-top-bar")!;
    await vi.waitFor(() =>
      expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
    );
  });
});

describe("pressing before the preview answered", () => {
  function slowApi() {
    const api = fakeGiveBackApi();
    const pending: (() => void)[] = [];
    api.previewGiveBack.mockImplementation(
      (_saleId: string, request: GiveBackRequest) =>
        new Promise((resolve) => pending.push(() => resolve(previewFor(request)))),
    );
    return { api, pending };
  }

  it("waits for it, then hands on what it answered", async () => {
    const { api, pending } = slowApi();
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "6");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    pending.forEach((answer) => answer());
    await vi.waitFor(() => expect(asksOf(el)).toHaveLength(1));
    expect(asksOf(el)[0]!.request.amount).toBe("6.00");
  });

  it("hands nothing on when the form changed meanwhile, and says so", async () => {
    const { api, pending } = slowApi();
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "6");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    way(el, "card-1")!.click();
    await el.updateComplete;
    pending.forEach((answer) => answer());
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.changed_while_checking")));
    expect(asksOf(el)).toEqual([]);
  });

  it("hands nothing on when the preview refuses", async () => {
    const api = fakeGiveBackApi();
    api.previewGiveBack.mockRejectedValue({ code: "invoice_correction.refund_pending" });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "6");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalledTimes(2));
    await el.updateComplete;
    expect(asksOf(el)).toEqual([]);
    expect(bottom(el)).toBe(codeMessage("invoice_correction.refund_pending", "en"));
  });

  it("shows a preview's method refusal after Next", async () => {
    const api = fakeGiveBackApi();
    api.previewGiveBack.mockRejectedValue({ code: "invoice_correction.money_short" });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "6");
    expect(amountField(el).error).toBe("");
    expect(bottom(el)).toBe("");
    await openRefundMethod(el);
    expect(submit(el).disabled).toBe(true);
    expect(bottom(el)).toContain(codeMessage("invoice_correction.money_short", "en"));
  });
});

describe("a fiscal conflict", () => {
  const conflict = {
    code: "sif.allocation_invalid",
    reason: "conflict_requires_administrator",
    recoveryUrl: "/recovery/fiscal-conflict",
  };
  const link = (el: TillGiveBackDialog) =>
    root(el).querySelector<HTMLAnchorElement>("wt-form-actions [data-recovery]");

  it("says new invoices are stopped and links to recovery when the check refuses", async () => {
    const api = fakeGiveBackApi();
    api.previewGiveBack.mockRejectedValue({ ...conflict, status: 409 });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("recovery.issuance_stopped")));
    expect(link(el)!.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(text(link(el))).toBe(t("recovery.open"));
  });

  it("says so on each choice the read holds back, with the recovery link", async () => {
    const { code, ...params } = conflict;
    const closed = { available: false, reason: { code, params } };
    const { el } = await mount(
      withView({ choices: { dishes: closed, goodwill: closed, extra: closed } }),
    );
    expect(bottom(el)).toBe(t("recovery.issuance_stopped"));
    expect(link(el)!.getAttribute("href")).toBe("/recovery/fiscal-conflict");
  });

  it("says nothing was given back when Give back is refused, with the recovery link", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({ ...conflict, status: 409 });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(`${t("recovery.issuance_stopped")} ${t("give_back.nothing_given")}`),
    );
    expect(link(el)!.getAttribute("href")).toBe("/recovery/fiscal-conflict");
  });

  it("says so after part of the money went back, with the recovery link", async () => {
    const api = fakeGiveBackApi();
    const { code, ...params } = conflict;
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      refusal: { code, params },
    }));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("recovery.issuance_stopped")));
    expect(link(el)!.getAttribute("href")).toBe("/recovery/fiscal-conflict");
  });
});

describe("closing", () => {
  it("does not close for a close event from something inside it", async () => {
    const { el } = await mount();
    const closes = vi.fn();
    el.addEventListener("give-back-close", closes);
    choice(el, "dishes")!.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(closes).not.toHaveBeenCalled();
  });

  it("offers no second read when the receipt refused to be read", async () => {
    const api = fakeGiveBackApi();
    api.readGiveBack.mockRejectedValue({ code: "sale.not_found" });
    const { el } = await mount(api);
    expect(
      root(el).querySelector('[data-receipt-read-error] [role="alert"]')?.textContent?.trim(),
    ).toBe(t("give_back.read_failed"));
    expect(root(el).querySelector("[data-receipt-read-error] [data-first-read-retry]")).toBeNull();
  });
});

describe("sending", () => {
  type Api = ReturnType<typeof fakeGiveBackApi>;
  const approval = (el: TillGiveBackDialog) =>
    root(el).querySelector<HTMLElementTagNameMap["till-supervisor-override-dialog"]>(
      "till-supervisor-override-dialog",
    );
  async function approve(el: TillGiveBackDialog, pin = "1234") {
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    approval(el)!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin } }),
    );
    await el.updateComplete;
  }
  const outcomeText = (el: TillGiveBackDialog) => text(root(el).querySelector("[data-outcome]"));
  /** Whether the window last said it holds back the full-disk screen. */
  function holding() {
    const seen = vi.fn<(held: boolean) => void>();
    const listen = (event: Event) => seen((event as CustomEvent<{ held: boolean }>).detail.held);
    document.addEventListener("give-back-held", listen);
    onTestFinished(() => document.removeEventListener("give-back-held", listen));
    return () => seen.mock.lastCall?.[0] ?? false;
  }
  const sent = (api: Api, index = 0) => api.giveBack.mock.calls[index]![1];
  /** As `ready`, with Give back pressed. */
  async function press(api: Api, wayId = "cash", amount = "5") {
    const el = await ready(api, wayId, amount);
    submit(el).click();
    return el;
  }
  /** Goodwill of `amount` from `wayId`, its preview answered, not pressed yet. */
  async function ready(api: Api, wayId = "cash", amount = "5") {
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, amount);
    await openRefundMethod(el);
    if (wayId !== "cash") {
      way(el, wayId)!.click();
      await el.updateComplete;
    }
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    return el;
  }
  const answering = (api: Api, over: Partial<GiveBackPreview>) =>
    api.previewGiveBack.mockImplementation(async (_saleId: string, request: GiveBackRequest) => ({
      ...previewFor(request),
      ...over,
    }));

  it("shows both the provider return and the balance on a split correction", async () => {
    const returned = "5.00";
    const api = withView({ returned, ways: [CASH, { ...CARD, moneyLeft: "12.00" }] });
    answering(api, { returned, leftUnderWay: "3.00" });
    const el = await ready(api, "card-1", "20");
    expect(text(submit(el))).toBe("Refund €12.00");
    expect(way(el, "cash")!.hint).toBe("up to €15.00");
    expect(text(root(el))).toContain(elsewhereText(returned));
    expect(text(root(el))).toContain("€3.00 left to refund.");
  });

  it("labels the correction limit without promising the provider return again", async () => {
    const { el } = await mount(
      withView({ returned: "5.00", ways: [{ ...CARD, moneyLeft: "20.00" }] }),
    );
    await choose(el, "goodwill");
    expect(text(root(el).querySelector("[data-up-to]"))).toBe("up to €25.00");
  });

  it("corrects a full invoice without a payout or a drawer choice", async () => {
    const returned = "5.00";
    const api = withView({ returned, ways: [CASH, CARD] });
    api.refundDrawers.mockResolvedValue([
      { id: "bar", name: "Bar" },
      { id: "side", name: "Side" },
    ]);
    answering(api, { returned });
    api.giveBack.mockImplementation(async (_, body) => ({
      ...completedFor(body),
      parts: [{ kind: "correction", amount: "0.00", state: "completed", returned }],
    }));
    const el = await ready(api);
    el.fullInvoice = true;
    await el.updateComplete;
    expect(heading(el)).toBe("Invoice correction");
    expect(root(el).querySelector("[data-way], [name=drawer]")).toBeNull();
    expect(text(submit(el))).toBe("Correct this invoice");
    submit(el).click();
    await vi.waitFor(() => expect(heading(el)).toBe("Invoice corrected"));
    expect(sent(api).drawer).toBe("none");
  });

  it.each([
    ["20", "20.00", "5.00", "0.00", "Correct receipt"],
    ["7", "5.00", "20.00", "2.00", "Refund €2.00"],
  ])(
    "counts a provider return when correcting %s",
    async (amount, returned, moneyLeft, paid, label) => {
      const api = withView({ returned, ways: [{ ...CARD, moneyLeft, extraLeft: "0.00" }] });
      answering(api, { returned });
      api.giveBack.mockImplementation(async (_, body) => ({
        ...completedFor(body),
        parts: [{ kind: "correction", amount: paid, state: "completed", returned }],
      }));
      const el = await ready(api, paid === "0.00" ? "cash" : "card-1", amount);
      expect(text(submit(el))).toBe(label);
      expect(text(root(el).querySelector("[data-left]"))).toBe(elsewhereText(returned));
      submit(el).click();
      await vi.waitFor(() =>
        expect(heading(el)).toBe(paid === "0.00" ? "Receipt corrected" : "Refunded"),
      );
      expect(api.giveBack.mock.calls[0]![1]).toMatchObject({ returned });
      expect(outcomeText(el)).toContain(elsewhereText(returned));
      expect(text(root(el).querySelector("[data-outcome]"))).toContain(
        paid === "0.00" ? elsewhereText(returned) : "€2.00",
      );
    },
  );

  it.each([
    ["completed", true, "Refunded"],
    ["pending", false, "Refund waiting"],
    ["failed", false, "Refund failed"],
  ] as const)("shows the %s card answer", async (state, succeeded, heading) => {
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValue({
      parts: [{ kind: "refund", amount: "5.00", state, refundId: "refund-1" }],
      refusal: null,
      underWay: null,
      rest: null,
      replayed: false,
    });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    root(el).querySelector<HTMLElement>("[data-next]")!.click();
    await el.updateComplete;
    root(el).querySelector<HTMLElement>('[data-way="card-1"]')!.click();
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();

    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(root(el).querySelector("wt-top-bar")!.heading).toBe(heading);
    expect(root(el).querySelector(".large-success-mark") !== null).toBe(succeeded);
    if (state === "pending") expect(root(el).querySelector("[data-check-again]")).not.toBeNull();
    if (succeeded)
      expect(text(root(el).querySelector("wt-amount-block"))).toBe("€5.00 refunded on card ··4242");
  });

  /** The visible text of `label`, one string per line it is drawn on. */
  function drawnLines(label: HTMLElement): string[] {
    const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    const lines = new Map<number, string>();
    const range = document.createRange();
    for (let node = texts.nextNode() as Text | null; node; node = texts.nextNode() as Text | null)
      for (let index = 0; index < node.length; index++) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const box = range.getBoundingClientRect();
        if (box.width === 0) continue;
        const top = Math.round(box.top);
        lines.set(top, (lines.get(top) ?? "") + node.data[index]);
      }
    return [...lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
  }
  it.each(["3.00", "1.00", "0.00"])(
    "keeps words whole in the Basque back link with a %s tip at phone width",
    async (tipLeft) => {
      const viewport = { width: innerWidth, height: innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(390, 844);
      setLocale("eu-ES");
      const { el } = await mount(withView({ ways: [{ ...CARD, tipLeft }] }));
      await choose(el, "extra");
      const title = heading(el);
      await reason(el, "complaint");
      await openRefundMethod(el);
      const bar = root(el).querySelector("wt-top-bar")!;
      await bar.updateComplete;
      await document.fonts.ready;
      const back = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
      expect(
        drawnLines(back)
          .map((line) => line.trim())
          .join(" "),
      ).toBe(title);
      expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
    },
  );

  it.each([
    ["en", "opening"],
    ["es", "opening"],
    ["en", "finished"],
    ["es", "finished"],
  ] as const)(
    "in %s, breaks the receipt number only after its hyphen or series in the %s window's back link at phone width in the largest text",
    async (language, step) => {
      const viewport = { width: innerWidth, height: innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(390, 844);
      setLocale(language);
      const el = step === "finished" ? await ready(fakeGiveBackApi()) : (await mount()).el;
      el.parentElement!.style.setProperty("--wt-font-size-md", "1.125rem");
      el.invoiceNumber = "A-0F4P1/417";
      if (step === "finished") {
        submit(el).click();
        await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
      }
      await el.updateComplete;
      const bar = root(el).querySelector("wt-top-bar")!;
      await bar.updateComplete;
      await document.fonts.ready;
      const back = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
      const lines = drawnLines(back);
      expect(lines.join("")).toBe("A-0F4P1/417");
      expect(lines.at(-1)).toBe("417");
      for (const line of lines.slice(0, -1)) expect(line).toMatch(/[-/]$/);
      expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
    },
  );

  it.each(["opening", "finished"] as const)(
    "names the %s window's back link by the receipt number as written",
    async (step) => {
      const el = step === "finished" ? await ready(fakeGiveBackApi()) : (await mount()).el;
      el.invoiceNumber = "A-0F4P1/417";
      if (step === "finished") {
        submit(el).click();
        await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
      }
      await el.updateComplete;
      const bar = root(el).querySelector("wt-top-bar")!;
      await bar.updateComplete;
      const back = bar.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!;
      expect(back.getAttribute("aria-label")).toBe("A-0F4P1/417");
    },
  );

  it("gives cash back with no PIN, under saved ids, and says it is back", async () => {
    const api = fakeGiveBackApi();
    const el = await press(api);
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.giveBack).toHaveBeenCalledOnce();
    expect(sent(api)).toMatchObject({
      request: { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" },
      reasonId: "complaint",
      note: null,
      expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
    });
    expect(Object.values(sent(api).submissionIds)).toHaveLength(4);
    expect(sent(api).override).toBeUndefined();
    expect(api.listApprovers).not.toHaveBeenCalled();
  });

  it("draws the done tick as the shared success mark, at its shared size", async () => {
    const el = await press(fakeGiveBackApi());
    const mark = await vi.waitFor(() => {
      const found = root(el).querySelector<HTMLElement>(".large-success-mark");
      expect(found).not.toBeNull();
      return found!;
    });
    const icon = mark.querySelector('wt-icon[name="check"]')!;
    expect(icon).not.toBeNull();
    expect(mark.getBoundingClientRect()).toMatchObject({ width: 56, height: 56 });
    expect(icon.getBoundingClientRect()).toMatchObject({ width: 32, height: 32 });
  });

  it("does not send a card or a cash correction's receipt to Bills", async () => {
    const parts = (way: string): GiveBackPreview["parts"] => [
      { kind: "correction", amount: "5.00", way, lineIds: [] },
    ];
    const card = fakeGiveBackApi();
    answering(card, { parts: parts("card-1") });
    const onCard = await press(card, "card-1");
    await vi.waitFor(() => expect(outcomeText(onCard)).toContain("€5.00 refunded on card ··4242"));
    expect(outcomeText(onCard)).not.toContain("Bills");
    cleanupWidgets();
    localStorage.clear();
    const cash = fakeGiveBackApi();
    answering(cash, { parts: parts("cash") });
    const inCash = await press(cash);
    await vi.waitFor(() =>
      expect(outcomeText(inCash)).toContain(
        "€5.00 refunded in cash Give the customer €5.00 in cash.",
      ),
    );
    expect(outcomeText(inCash)).not.toContain("Bills");
  });

  describe("says when a filed correction's receipt did not print", () => {
    const BAR = equipmentItem("p1", "Bar printer");
    const ASSIGNED = roleOf("receipt", BAR, [BAR]);
    const NOT_QUEUED_HERE: CorrectionReceiptPrint = { status: "not_queued", thisDevice: true };
    const PRINT_QUEUED: CorrectionReceiptPrint = { status: "queued", thisDevice: true };
    /** Its correction parts carry `print`, as the box answers how the filing's receipts stand. */
    const printing = (
      outcome: GiveBackOutcome,
      print: CorrectionReceiptPrint,
    ): GiveBackOutcome => ({
      ...outcome,
      parts: outcome.parts.map((part) =>
        part.kind === "correction" ? { ...part, receiptPrint: print } : part,
      ),
    });
    /** Refunded on `wayId` by a device whose receipt printer read `receiptPrinter` as it pressed,
     * the box answering `print` for the correction's receipt (null: the answer carries no receipt print). */
    async function refunded(
      wayId: string,
      receiptPrinter: RoleEquipment | undefined,
      print: CorrectionReceiptPrint | null = NOT_QUEUED_HERE,
    ) {
      const api = fakeGiveBackApi();
      answering(api, { parts: [{ kind: "correction", amount: "5.00", way: wayId, lineIds: [] }] });
      if (print !== null)
        api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) =>
          printing(completedFor(body), print),
        );
      const el = await ready(api, wayId);
      el.receiptPrinter = receiptPrinter;
      await el.updateComplete;
      submit(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded"));
      await el.updateComplete;
      return el;
    }
    /** The red line above the window's buttons, and whether the result says anything of a printer. */
    const printerSaid = (el: TillGiveBackDialog) => {
      const row = root(el).querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
        "wt-foot-button-bar > wt-form-actions[slot=message]",
      );
      expect(outcomeText(el)).not.toMatch(/printer/i);
      if (row === null) return "";
      return String(row.error);
    };
    const NOT_ASSIGNED = "No receipt printer is assigned to this device.";
    async function reread(el: TillGiveBackDialog, receiptPrinter: RoleEquipment) {
      el.receiptPrinter = receiptPrinter;
      await el.updateComplete;
    }

    it("keeps saying nothing of a printer when the printer the refund had goes afterwards", async () => {
      const el = await refunded("card-1", ASSIGNED, PRINT_QUEUED);
      await reread(el, roleOf("receipt", null, [BAR]));
      expect(printerSaid(el)).toBe("");
    });

    it("keeps saying no receipt printer is assigned when one is assigned afterwards", async () => {
      const el = await refunded("card-1", roleOf("receipt", null, [BAR]));
      await reread(el, ASSIGNED);
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
    });

    it("takes the first printer read after the refund when none was read yet, then keeps it", async () => {
      const el = await refunded("card-1", undefined);
      expect(printerSaid(el)).toBe("Receipt could not print");
      await reread(el, roleOf("receipt", null, [BAR]));
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
      await reread(el, ASSIGNED);
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
    });

    it("keeps the line it said when Check again reads the card refund through", async () => {
      const api = fakeGiveBackApi();
      answering(api, {
        parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }],
      });
      api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
        ...completedFor(body),
        parts: [
          { kind: "correction", amount: "3.00", state: "completed", receiptPrint: NOT_QUEUED_HERE },
          { kind: "refund", amount: "2.00", state: "pending", refundId: "refund-1" },
        ],
      }));
      const el = await ready(api, "card-1");
      await reread(el, roleOf("receipt", null, [BAR]));
      submit(el).click();
      await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
      await reread(el, ASSIGNED);
      root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
      await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).toBeNull());
      expect(api.getTenderRefund).toHaveBeenCalledOnce();
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
    });

    it("says a refused card refund and the missing receipt printer each on its own line", async () => {
      const api = fakeGiveBackApi();
      answering(api, {
        parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }],
      });
      api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
        ...completedFor(body),
        parts: [
          { kind: "correction", amount: "3.00", state: "completed", receiptPrint: NOT_QUEUED_HERE },
          { kind: "refund", amount: "2.00", state: "failed", refundId: "refund-1" },
        ],
        refusal: { code: "give_back.refund_failed", params: {} },
      }));
      const el = await ready(api, "card-1");
      await reread(el, roleOf("receipt", null, [BAR]));
      submit(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toContain("refunded"));
      await el.updateComplete;
      expect(bottom(el).split("\n")).toEqual([
        codeMessage("give_back.refund_failed", "en"),
        NOT_ASSIGNED,
      ]);
    });

    it.each(["card-1", "cash"])(
      "says nothing of a printer on %s when one is ready",
      async (way) => {
        const el = await refunded(way, ASSIGNED, PRINT_QUEUED);
        expect(printerSaid(el)).toBe("");
      },
    );

    it.each(["card-1", "cash"])("says no receipt printer is assigned, on %s", async (way) => {
      const el = await refunded(way, roleOf("receipt", null, [BAR]));
      expect(printerSaid(el)).toBe(NOT_ASSIGNED);
    });

    it.each(["card-1", "cash"])("says no receipt printer is available, on %s", async (way) => {
      const el = await refunded(way, roleOf("receipt", null, []));
      expect(printerSaid(el)).toBe("No receipt printer is available to this device.");
    });

    it.each(["card-1", "cash"])(
      "says no receipt printer is available when its own is not, on %s",
      async (way) => {
        const off = roleOf("receipt", equipmentItem("p1", "Bar printer", { available: false }), []);
        const el = await refunded(way, off);
        expect(printerSaid(el)).toBe("No receipt printer is available to this device.");
      },
    );

    it.each(["card-1", "cash"])(
      "says no receipt printer is available to a device that may not print receipts, on %s",
      async (way) => {
        const el = await refunded(way, NO_RECEIPT_PRINTER);
        expect(printerSaid(el)).toBe("No receipt printer is available to this device.");
      },
    );

    const COULD_NOT_PRINT = "Receipt could not print";

    it.each(["card-1", "cash"])(
      "says the receipt could not print when the box queued nothing though the printer is ready, on %s",
      async (way) => {
        const el = await refunded(way, ASSIGNED);
        expect(printerSaid(el)).toBe(COULD_NOT_PRINT);
      },
    );

    it.each(["card-1", "cash"])(
      "says the receipt could not print when its job failed, on %s",
      async (way) => {
        const failed = { ...PRINT_QUEUED, status: "failed" as const };
        const el = await refunded(way, roleOf("receipt", null, [BAR]), failed);
        expect(printerSaid(el)).toBe(COULD_NOT_PRINT);
      },
    );

    it.each(["card-1", "cash"])(
      "says nothing of a printer when the box's answer carries no receipt print, on %s",
      async (way) => {
        const el = await refunded(way, roleOf("receipt", null, [BAR]), null);
        expect(printerSaid(el)).toBe("");
      },
    );

    it.each(["card-1", "cash"])(
      "says nothing of a printer when the box queued the receipt although settings show a fault, on %s",
      async (way) => {
        const el = await refunded(way, roleOf("receipt", null, [BAR]), PRINT_QUEUED);
        expect(printerSaid(el)).toBe("");
      },
    );

    it("says nothing of a receipt printer for a full invoice's invoice correction", async () => {
      const el = await refunded("card-1", roleOf("receipt", null, [BAR]), null);
      el.fullInvoice = true;
      await el.updateComplete;
      expect(outcomeText(el)).toContain("Invoice correction: available in Bills.");
      expect(printerSaid(el)).toBe("");
    });
  });

  it("says a full invoice's card correction is in Bills as its invoice correction", async () => {
    const api = fakeGiveBackApi();
    answering(api, { parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }] });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded on card ··4242"));
    expect(outcomeText(el)).not.toContain("Bills");
    el.fullInvoice = true;
    await el.updateComplete;
    expect(outcomeText(el)).toContain("Invoice correction: available in Bills.");
  });

  /** A card correction of €5.00 whose answer marks it a cancellation, with `corrective` filed. */
  async function cancelled(corrective?: SentCorrective) {
    const api = fakeGiveBackApi();
    answering(api, { parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }] });
    api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => {
      const outcome = completedFor(body);
      return {
        ...outcome,
        parts: outcome.parts.map((part) => ({
          ...part,
          cancellation: true as const,
          ...(corrective === undefined ? {} : { corrective }),
        })),
      };
    });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(outcomeText(el)).toContain("··4242"));
    return el;
  }

  it("does not send a card correction that cancels the whole receipt to Bills", async () => {
    const el = await cancelled();
    expect(outcomeText(el)).not.toContain("Bills");
  });

  it("names a full invoice's correction that cancels it a cancellation invoice, with its number", async () => {
    const el = await cancelled(sentCorrective(null));
    expect(outcomeText(el)).toContain("Cancellation invoice R/7");
    expect(outcomeText(el)).toContain("Cancellation invoice: available in Bills.");
    expect(outcomeText(el)).not.toContain(t("give_back.print_later_invoice"));
    expect(outcomeText(el)).not.toContain("Invoice correction R/7");
  });

  it("in Spanish, names a full invoice's correction that cancels it as a cancellation invoice", async () => {
    setLocale("es-ES");
    const el = await cancelled(sentCorrective(null));
    expect(outcomeText(el)).toContain(
      es["give_back.cancellation_number"].replace("{number}", "R/7"),
    );
    expect(outcomeText(el)).toContain(es["give_back.print_later_cancellation_invoice"]);
    expect(outcomeText(el)).not.toContain(
      es["give_back.corrective_number"].replace("{number}", "R/7"),
    );
    expect(outcomeText(el)).not.toContain(es["give_back.print_later_invoice"]);
  });

  it("names a sent corrective that cancelled the invoice a cancellation invoice in its delivery lines", async () => {
    const el = await cancelled({
      ...sentCorrective({ status: "sent", invoiceRecipientEmail: "a@b.es" }),
      cancellation: true,
    });
    expect(outcomeText(el)).toContain(
      "The cancellation invoice for Acme SL (−\u2060€4.50) has been emailed to a@b.es.",
    );
    expect(outcomeText(el)).not.toContain("invoice correction");
    cleanupWidgets();
    localStorage.clear();
    const onReceipt = await cancelled({
      ...sentCorrective({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
      cancellation: true,
    });
    expect(outcomeText(onReceipt)).toContain(
      "The cancellation invoice was printed on the receipt printer, instead of A4.",
    );
    expect(outcomeText(onReceipt)).not.toContain("invoice correction");
  });

  it("in Spanish, names a sent corrective that cancelled the invoice a cancellation invoice in its delivery lines", async () => {
    setLocale("es-ES");
    const el = await cancelled({
      ...sentCorrective({ medium: "receipt" }),
      printedOnReceiptNotA4: true,
      cancellation: true,
    });
    expect(outcomeText(el)).toContain(
      es["give_back.cancellation_done_printing"]
        .replace("{customer}", "Acme SL")
        .replace("{amount}", "−4,50 €")
        .replace(/\s+/g, " "),
    );
    expect(outcomeText(el)).toContain(es["give_back.cancellation_printing_on_receipt_not_a4"]);
  });

  it.each([
    ["card", "card-1", "€5.00 refunded on card ··4242"],
    ["cash", "cash", "€5.00 refunded in cash Give the customer €5.00 in cash."],
  ])(
    "on a receipt made a full invoice, says its %s correction is in Bills as the invoice correction the box filed",
    async (_case, wayId, done) => {
      const api = fakeGiveBackApi();
      answering(api, { parts: [{ kind: "correction", amount: "5.00", way: wayId, lineIds: [] }] });
      api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => {
        const outcome = completedFor(body);
        return {
          ...outcome,
          parts: outcome.parts.map((part) => ({ ...part, corrective: sentCorrective(null) })),
        };
      });
      const el = await press(api, wayId);
      await vi.waitFor(() => expect(outcomeText(el)).toContain(done));

      expect(el.fullInvoice).toBe(false);
      expect(outcomeText(el)).toContain(t("give_back.print_later_invoice"));
    },
  );

  it.each([
    ["it is being sent", sentCorrective({ medium: "email" }), false],
    ["nothing was sent", sentCorrective(null), true],
    ["its send failed", sentCorrective({ medium: "email", status: "failed" }), true],
    ["its send ended unknown", sentCorrective({ medium: "email", status: "unknown" }), true],
    ["the answer names none", undefined, true],
  ])(
    "says a full invoice's invoice correction is in Bills unless the box sent it (%s)",
    async (_case, corrective, said) => {
      const api = fakeGiveBackApi();
      answering(api, {
        parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }],
      });
      api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => {
        const outcome = completedFor(body);
        return {
          ...outcome,
          parts: outcome.parts.map((part) =>
            corrective === undefined ? part : { ...part, corrective },
          ),
        };
      });
      const el = await press(api, "card-1");
      el.fullInvoice = true;
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded on card ··4242"));
      expect(outcomeText(el).includes(t("give_back.print_later_invoice"))).toBe(said);
    },
  );

  it.each([
    ["went to the receipt printer instead of A4", true],
    ["sent the way its invoice went", false],
  ])(
    "says where a full invoice's corrective invoice is printing when it %s",
    async (_case, flag) => {
      const api = fakeGiveBackApi();
      answering(api, {
        parts: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }],
      });
      api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => {
        const outcome = completedFor(body);
        return {
          ...outcome,
          parts: outcome.parts.map((part) => ({
            ...part,
            corrective: { ...sentCorrective({ medium: "receipt" }), printedOnReceiptNotA4: flag },
          })),
        };
      });
      const el = await press(api, "card-1");
      el.fullInvoice = true;
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded on card ··4242"));
      expect(
        outcomeText(el).includes(
          "The invoice correction is printing on the receipt printer, instead of A4.",
        ),
      ).toBe(flag);
    },
  );

  it("names the collection and full refund before the supervisor approves cancellation", async () => {
    const api = withView({ ways: [CARD] });
    answering(api, { needs: ["sale.refund"] });
    const { el } = await mount(api, undefined, "collection-7");
    el.collectionNumber = "No. 11";
    await reason(el, "complaint");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    expect(text(approval(el)!.shadowRoot!)).toContain("No. 11 · Cancel and refund €20.00");
  });

  it("requires Cash from before asking for a PIN and remembers a successful receipt refund", async () => {
    const api = fakeGiveBackApi();
    api.refundDrawers.mockResolvedValue([
      { id: "bar", name: "Bar" },
      { id: "side", name: "Side" },
    ]);
    answering(api, { needs: ["sale.refund"] });
    const el = await press(api);
    await el.updateComplete;
    expect(api.listApprovers).not.toHaveBeenCalled();
    const drawer = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=drawer]",
    )!;
    expect(drawer).toMatchObject({ invalid: true, error: "" });
    expect(text(way(el, "cash"))).not.toContain("From the drawer");
    drawer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    await el.updateComplete;
    submit(el).click();
    await approve(el);
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    expect(sent(api).drawer).toBe("bar");
    await vi.waitFor(() =>
      expect(localStorage.getItem("waitron-dashboard-document-printer:drawer")).toBe("bar"),
    );
  });

  it("says the receipt refund’s last drawer has gone, then refunds without one", async () => {
    localStorage.setItem("waitron-dashboard-document-printer:drawer", "bar");
    const api = fakeGiveBackApi();
    api.refundDrawers.mockResolvedValueOnce([{ id: "bar", name: "Bar" }]).mockResolvedValue([]);
    api.giveBack.mockRejectedValueOnce({ code: "drawer.assignment_changed", status: 409 });
    const el = await press(api);
    await vi.waitFor(() => expect(api.refundDrawers).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(bottom(el)).toContain("That drawer is unavailable."));
    expect(root(el).querySelector("[name=drawer]")).toBeNull();
    expect(api.giveBack).toHaveBeenCalledOnce();
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(sent(api, 1).drawer).toBe("none");
  });

  it("lets the supervisor approve the refund from the PIN sheet", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    const el = await press(api);
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    const sheet = page.getByRole("dialog", { name: "Supervisor approval required" });
    await expect.element(sheet).toBeVisible();
    const refundDialog = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    const originalBackdrop = () => getComputedStyle(refundDialog, "::backdrop").backgroundColor;
    const approvalDialog = approval(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(originalBackdrop()).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(approvalDialog, "::backdrop").backdropFilter).toBe("blur(4px)");
    await expect
      .element(page.getByRole("heading", { name: "Supervisor approval required" }))
      .toMatchTextContent("Supervisor approval required");
    await expect
      .element(page.getByText("Refunds need a supervisor or manager. Hand them the phone."))
      .toBeVisible();
    const picker = approval(el)!.shadowRoot!.querySelector("wt-combobox")!;
    expect(picker.variant).toBe("boxed");
    await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
    await userEvent.click(page.getByRole("option", { name: "Boss" }));
    const panel = approval(el)!.shadowRoot!.querySelector("wt-full-screen-panel[rising]")!;
    expect(panel.querySelectorAll("[data-pin-dot]")).toHaveLength(0);

    for (const digit of ["0", "1", "2", "3", "4", "5"]) {
      await userEvent.click(page.getByRole("button", { name: digit, exact: true }));
    }
    expect(panel.querySelectorAll("[data-pin-dot]")).toHaveLength(6);
    await userEvent.click(page.getByRole("button", { name: "Authorise", exact: true }));
    await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded in cash"));
    expect(originalBackdrop()).toBe("rgba(0, 0, 0, 0.4)");
    expect(sent(api).override).toEqual({ personId: "boss", pin: "012345" });
  });

  it("Escape on the approver's PIN closes it at once and it slides away, the refund window still open", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    const el = await press(api);
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    const pin = approval(el)!;
    pin.style.setProperty("--wt-duration-move", "9s");
    await pin.updateComplete;
    const dialog = pin.shadowRoot!.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
    await endSlideOf(pin);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    await el.updateComplete;
    await expectSlidesAway(pin);
    expect(root(el).querySelector("wt-dialog")!.open).toBe(true);
    expect(api.giveBack).not.toHaveBeenCalled();
  });

  it("asks for an approver holding every right the preview needs, then sends the PIN", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund", "sale.rectify"] });
    const el = await press(api);
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    expect(api.listApprovers).toHaveBeenCalledWith(["sale.refund", "sale.rectify"], {
      signal: expect.any(AbortSignal),
    });
    expect(approval(el)!.authorizers).toEqual([{ personId: "boss", displayName: "Boss" }]);
    expect(api.giveBack).not.toHaveBeenCalled();
    await approve(el);
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(sent(api).override).toEqual({ personId: "boss", pin: "1234" });
    expect(approval(el)).toBeNull();
  });

  it("shows a PIN lock-out in the prompt, sending nothing more and showing no outcome", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.giveBack.mockRejectedValueOnce({ code: "pin.throttled", retryAfterSeconds: 5 });
    const el = await press(api);
    await approve(el, "0000");
    await vi.waitFor(() =>
      expect(approval(el)!.error).toEqual({
        code: "pin.throttled",
        personId: "boss",
        retryAfterSeconds: 5,
      }),
    );
    expect(api.giveBack).toHaveBeenCalledOnce();
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
  });

  it("shows a wrong PIN in place and sends the same press again under the same ids", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.giveBack.mockRejectedValueOnce({ code: "pin.invalid", status: 403 });
    const el = await press(api);
    await approve(el, "0000");
    await vi.waitFor(() =>
      expect(approval(el)!.error).toEqual({ code: "pin.invalid", personId: "boss" }),
    );
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
    await approve(el, "1234");
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(sent(api, 1).submissionIds).toEqual(sent(api, 0).submissionIds);
  });

  it.each([
    [{ code: "authorization.not_permitted", permission: "sale.rectify" }, "sale.rectify"],
    [{ code: "authorization.not_permitted", permission: "sale.refund" }, "sale.refund"],
    [{ code: "authorization.not_permitted", permission: "payment.take" }, "payment.take"],
  ])(
    "asks for an approver when the write refuses %o, which the preview did not name",
    async (refusal, right) => {
      const api = fakeGiveBackApi();
      api.giveBack.mockRejectedValueOnce({ ...refusal, status: 403 });
      const el = await press(api);
      await approve(el);
      await vi.waitFor(() =>
        expect(outcomeText(el)).toContain(
          "€5.00 refunded in cash Give the customer €5.00 in cash.",
        ),
      );
      expect(api.listApprovers).toHaveBeenCalledWith([right], { signal: expect.any(AbortSignal) });
      expect(sent(api, 1).override).toEqual({ personId: "boss", pin: "1234" });
    },
  );

  it("goes back to the form, sending nothing, when the approver step is cancelled", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    const el = await press(api);
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    approval(el)!.dispatchEvent(new CustomEvent("override-cancel"));
    await el.updateComplete;
    expect(approval(el)).toBeNull();
    expect(api.giveBack).not.toHaveBeenCalled();
    await backToDetails(el);
    expect(amountField(el).value).toBe("5");
  });

  it("says the approvers could not be read, and sends nothing", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await press(api);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.approvers_failed")));
    expect(approval(el)).toBeNull();
    expect(api.giveBack).not.toHaveBeenCalled();
  });

  it("gives up reading who may approve at the time limit, says so and sends nothing", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.listApprovers.mockImplementationOnce(
      (_permission, options) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const el = await ready(api);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      submit(el).click();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.listApprovers).toHaveBeenCalledOnce();
      expect(bottom(el)).toBe("");

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;

      expect(bottom(el)).toBe(t("give_back.approvers_failed"));
      expect(approval(el)).toBeNull();
      expect(api.giveBack).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the press could not be saved, and sends nothing", async () => {
    const api = fakeGiveBackApi();
    const el = await ready(api);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    submit(el).click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.storage")));
    expect(api.giveBack).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("shows the separate terminal's step only once the preview answered, and records it with a PIN", async () => {
    const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
    const terminalRefund = vi.fn<GiveBackApi["terminalRefund"]>(async () => ({
      notice: { name: "Ana", amount: "5.00" },
    }));
    Object.assign(api, { terminalRefund });
    let answer!: (preview: GiveBackPreview) => void;
    const { el } = await mount(api);
    await vi.waitFor(() =>
      expect(root(el).textContent).toContain(
        "Ana is already refunding €5.00 on the separate terminal.",
      ),
    );
    await choose(el, "goodwill");
    await reason(el, "complaint");
    api.previewGiveBack.mockImplementation(
      (_saleId: string, request: GiveBackRequest) =>
        new Promise<GiveBackPreview>((resolve) => {
          answer = (preview) => resolve({ ...preview, parts: previewFor(request).parts });
        }),
    );
    await type(el, "10");
    await openRefundMethod(el);
    way(el, "card-1")!.click();
    await el.updateComplete;
    submit(el).click();
    await el.updateComplete;
    expect(root(el).querySelector("[data-terminal]")).toBeNull();
    answer({
      ...previewFor({ purpose: "goodwill", amount: "10.00", extra: "0.00", way: "card-1" }),
      manual: true,
      needs: ["sale.refund"],
    });
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    expect(root(el).querySelector("wt-top-bar")!.backLabel).toBe("");
    expect(terminalRefund).toHaveBeenCalledWith("sale-1", "10.00", true);
    const step = text(root(el).querySelector("[data-terminal]"));
    expect(step).toContain("Refund it on the separate card terminal");
    expect(step).toContain("€10.00");
    expect(step).toContain(
      "This card was keyed on a separate card terminal, so Waitron cannot refund it itself. Refund €10.00 on that terminal now, then confirm it here.",
    );
    expect(step).toContain("A supervisor or manager then approves recording it with their PIN.");
    root(el).querySelector<HTMLElement>("[data-terminal-back]")!.click();
    await el.updateComplete;
    expect(root(el).querySelector("[data-terminal]")).toBeNull();
    expect(terminalRefund).toHaveBeenCalledWith("sale-1", null, true);
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    const done = root(el).querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=terminal-done]",
    )!;
    expect(done.label).toBe("I have refunded €10.00 on the separate card terminal");
    const record = root(el).querySelector<HTMLElement>("[data-record]")!;
    record.click();
    await el.updateComplete;
    const toggle = root(el).querySelector("wt-switch[name=terminal-done]")!;
    expect(toggle.hasAttribute("invalid")).toBe(true);
    expect(toggle.shadowRoot!.activeElement).toBe(toggle.shadowRoot!.querySelector("input"));
    expect(record.closest("wt-foot-button-bar")).not.toBeNull();
    expect(bottom(el)).toBe("");
    expect(api.listApprovers).not.toHaveBeenCalled();
    done.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
    record.click();
    await approve(el);
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€10.00 refunded on the separate card terminal"),
    );
    expect(api.listApprovers).toHaveBeenCalledWith(["sale.refund"], {
      signal: expect.any(AbortSignal),
    });
    expect(terminalRefund.mock.calls.filter((call) => call[1] === null)).toHaveLength(2);
    expect(sent(api)).toMatchObject({
      manualConfirmed: true,
      override: { personId: "boss", pin: "1234" },
    });
  });

  it("records the separate terminal's refund with no PIN when the preview names no right the person lacks", async () => {
    const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
    answering(api, { manual: true, needs: [] });
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "10");
    await openRefundMethod(el);
    way(el, "card-1")!.click();
    await el.updateComplete;
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    expect(text(root(el).querySelector("[data-terminal]"))).not.toContain(
      t("give_back.terminal_pin"),
    );
    const done = root(el).querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=terminal-done]",
    )!;
    done.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("[data-record]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€10.00 refunded on the separate card terminal"),
    );
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(sent(api)).toMatchObject({ manualConfirmed: true });
    expect(sent(api).override).toBeUndefined();
  });

  it.each([true, false])(
    "keeps the confirmed payout for another Record after a refusal (approvers %s)",
    async (approvers) => {
      const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
      answering(api, { manual: true, needs: approvers ? ["sale.refund"] : [] });
      if (approvers) api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      else api.giveBack.mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 });
      const el = await press(api, "card-1", "10");
      const record = () => root(el).querySelector<HTMLElement>("[data-record]");
      await vi.waitFor(() => expect(record()).not.toBeNull());
      root(el)
        .querySelector("wt-switch[name=terminal-done]")!
        .shadowRoot!.querySelector("input")!
        .click();
      await el.updateComplete;
      expect(text(root(el).querySelector("[data-terminal]"))).toContain(
        "Refund €10.00 on that terminal now",
      );
      const held = holding();
      const reads = api.readGiveBack.mock.calls.length;
      record()!.click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(
          approvers ? t("give_back.not_recorded") : codeMessage("clock.unconfirmed", "en"),
        ),
      );
      const panel = text(root(el).querySelector("[data-terminal]"));
      expect(panel).not.toContain("Refund €10.00 on that terminal now");
      expect(panel).not.toContain("Refund it on the separate card terminal");
      expect(panel).toContain("€10.00");
      expect(held()).toBe(true);
      expect(record()).not.toBeNull();
      record()!.click();
      if (approvers) await approve(el);
      await vi.waitFor(() =>
        expect(outcomeText(el)).toContain("€10.00 refunded on the separate card terminal"),
      );
      expect(api.readGiveBack).toHaveBeenCalledTimes(reads);
      if (!approvers) {
        const first = api.giveBack.mock.calls[0]![1];
        const retry = api.giveBack.mock.calls[1]![1];
        expect(retry.submissionIds).not.toEqual(first.submissionIds);
        expect(retry).toEqual({ ...first, submissionIds: retry.submissionIds });
      }
    },
  );

  it.each(["Back", "reopen", "approvers", "untick", "retick", "PIN"])(
    "keeps or clears the confirmed terminal tick after %s",
    async (route) => {
      const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
      const approvalNeeded = route === "approvers" || route === "PIN";
      answering(api, { manual: true, needs: approvalNeeded ? ["sale.refund"] : [] });
      if (route === "PIN") api.giveBack.mockRejectedValueOnce({ code: "pin.invalid", status: 403 });
      else if (approvalNeeded)
        api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      else api.giveBack.mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 });
      let el = await press(api, "card-1", "10");
      const tick = () =>
        root(el).querySelector("wt-switch[name=terminal-done]")?.shadowRoot?.querySelector("input");
      await vi.waitFor(() => expect(tick()).toBeTruthy());
      tick()!.click();
      await el.updateComplete;
      const record = () => root(el).querySelector<HTMLElement>("[data-record]")!;
      record().click();
      if (route === "PIN") {
        await approve(el, "0000");
        await vi.waitFor(() => expect(approval(el)!.error).not.toBeNull());
        approval(el)!.dispatchEvent(new CustomEvent("override-cancel"));
        await el.updateComplete;
        expect(text(root(el).querySelector("[data-terminal]"))).not.toContain(
          "on that terminal now",
        );
      } else await vi.waitFor(() => expect(bottom(el)).not.toBe(""));
      if (route === "untick" || route === "retick") {
        tick()!.click();
        await el.updateComplete;
        expect(text(root(el).querySelector("[data-terminal]"))).toContain("on that terminal now");
        expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
        if (route === "retick") {
          tick()!.click();
          await el.updateComplete;
        }
      }
      if (route === "Back" || route === "retick" || route === "untick") {
        root(el).querySelector<HTMLElement>("[data-terminal-back]")!.click();
        await el.updateComplete;
        if (route === "untick") {
          cleanupWidgets();
          answering(api, { manual: false, needs: [] });
          el = await press(api, "cash", "5");
          await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded in cash"));
          expect(sent(api, 1).request).toMatchObject({ amount: "5.00", way: "cash" });
          return;
        }
        submit(el).click();
      } else {
        cleanupWidgets();
        el = (await mount(api)).el;
      }
      await vi.waitFor(() => expect(tick()?.checked).toBe(true));
      expect(text(root(el).querySelector("[data-terminal]"))).not.toContain("on that terminal now");
      record().click();
      if (approvalNeeded) await approve(el);
      await vi.waitFor(() =>
        expect(outcomeText(el)).toContain("€10.00 refunded on the separate card terminal"),
      );
      expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
    },
  );

  it("asks for only what the separate terminal's card gives back when its correction leaves money under way", async () => {
    const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, manual: true }] });
    answering(api, {
      parts: [{ kind: "correction", amount: "45.00", way: "card-1", lineIds: [] }],
      leftUnderWay: "15.00",
      manual: true,
      needs: [],
    });
    const el = await press(api, "card-1", "45");
    await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
    const step = root(el).querySelector("[data-terminal]")!;
    expect(text(step.querySelector(".total"))).toBe("€30.00");
    expect(text(step)).toContain("Refund €30.00 on that terminal now, then confirm it here.");
    expect(text(step)).not.toContain("€45.00");
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-switch"]>("wt-switch[name=terminal-done]")!
        .label,
    ).toBe("I have refunded €30.00 on the separate card terminal");
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      paymentOnly: true,
      parts: [{ kind: "refund", amount: "30.00", state: "completed", refundId: "refund-1" }],
    }));
    root(el)
      .querySelector("wt-switch[name=terminal-done]")!
      .shadowRoot!.querySelector("input")!
      .click();
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("[data-record]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("Refund recorded. The receipt hasn’t changed."),
    );
    el.fullInvoice = true;
    await el.updateComplete;
    expect(outcomeText(el)).toContain("Refund recorded. The invoice hasn’t changed.");
    expect(sent(api)).toMatchObject({ manualConfirmed: true, leftUnderWay: "15.00" });
    expect(outcomeText(el)).toContain("€30.00");
  });

  it("shows a saved card refund and its Check again when the receipt cannot be read", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "refund-1" }],
    }));
    const el = await press(api, "card-1");
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 is waiting for the card company's answer."),
    );
    cleanupWidgets();
    api.readGiveBack.mockRejectedValue(new TypeError("Failed to fetch"));
    const { el: reopened } = await mount(api);
    await vi.waitFor(() => expect(api.readGiveBack).toHaveBeenCalledTimes(2));
    await reopened.updateComplete;

    expect(outcomeText(reopened)).toContain("€5.00 is waiting for the card company's answer.");
    expect(
      root(reopened).querySelector("[data-receipt-read-error] [data-first-read-retry]"),
    ).toBeNull();
    root(reopened).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(reopened)).toContain(
        t("give_back.refunded_card_any").replace("{amount}", "€5.00"),
      ),
    );
    expect(api.getTenderRefund).toHaveBeenLastCalledWith("refund-1", {});
    expect(root(reopened).querySelector("[data-check-again]")).toBeNull();
    expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
  });

  it("offers Check again for a card refund left waiting, and says once it is back", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "refund-1" }],
    }));
    api.getTenderRefund.mockResolvedValueOnce({ state: "pending" });
    const el = await press(api, "card-1");
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 is waiting for the card company's answer."),
    );
    const again = () => root(el).querySelector<HTMLElement>("[data-check-again]");
    again()!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain(
        "€5.00 still waiting The card company has not answered yet.",
      ),
    );
    cleanupWidgets();
    const { el: reopened } = await mount(api);
    expect(outcomeText(reopened)).toContain("€5.00 is waiting for the card company's answer.");
    reopened.shadowRoot!.querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(reopened)).toContain("€5.00 refunded on card ··4242"),
    );
    expect(api.getTenderRefund).toHaveBeenLastCalledWith("refund-1", {});
    expect(reopened.shadowRoot!.querySelector("[data-check-again]")).toBeNull();
    expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("says a card refund left waiting failed when the card company did not make it", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "refund-1" }],
    }));
    api.getTenderRefund.mockResolvedValueOnce({ state: "failed" });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("give_back.refund_failed", "en")));
    expect(outcomeText(el)).not.toContain("waiting");
  });

  it("names no card number in the outcome when the card has none", async () => {
    const api = fakeGiveBackApi({ ...VIEW, ways: [CASH, { ...CARD, last4: null }] });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(outcomeText(el)).toBe("€5.00 refunded on the card"));
  });

  it("counts an open correction as under way, not as waiting for the card company", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [
        { kind: "refund", amount: "2.00", state: "completed", refundId: "refund-1" },
        { kind: "correction", amount: "3.00", state: "pending", correctionId: "c-1" },
      ],
    }));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(outcomeText(el)).toBe("€2.00 refunded on card ··4242"));
    expect(outcomeText(el)).not.toContain("waiting");
    expect(root(el).querySelector("[data-check-again]")).toBeNull();
  });

  it("forgets a first send refused for its PIN when the approver step is cancelled", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.giveBack.mockRejectedValueOnce({ code: "pin.invalid", status: 403 });
    const el = await press(api);
    await approve(el, "0000");
    await vi.waitFor(() => expect(approval(el)!.error).not.toBeNull());
    approval(el)!.dispatchEvent(new CustomEvent("override-cancel"));
    await el.updateComplete;
    expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
    cleanupWidgets();
    const { el: reopened } = await mount(api);
    expect(reopened.shadowRoot!.querySelector("[data-send-again]")).toBeNull();
    expect(choice(reopened, "dishes")).not.toBeNull();
  });

  it("opens on a refused press saying what the box answered, not that it did not answer", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({
      code: "tender.refund_exceeds_payment",
      tenderId: "card-1",
      status: 409,
    });
    await press(api);
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    cleanupWidgets();
    const { el } = await mount(api);
    expect(bottom(el)).toBe(
      codeMessage("tender.refund_exceeds_payment", "en", { tenderId: "card-1" } as never),
    );
  });

  it("sending a lost press again asks for every right the preview named", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund", "sale.rectify"] });
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.giveBack.mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 });
    const el = await press(api);
    await approve(el);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await approve(el);
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.listApprovers).toHaveBeenLastCalledWith(["sale.refund", "sale.rectify"], {
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    [
      "says to check the customer has cash the box had already paid",
      true,
      "Check that the customer has their €5.00 in cash.",
    ],
    [
      "says to give cash the box paid only when the press was sent again",
      false,
      "Give the customer €5.00 in cash.",
    ],
  ])("Send again after a lost answer %s", async (_label, replayed, line) => {
    const api = fakeGiveBackApi();
    api.giveBack
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
        ...completedFor(body),
        replayed,
      }));
    const el = await press(api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(outcomeText(el)).toBe(`€5.00 refunded in cash ${line}`));
    expect(sent(api, 1).submissionIds).toEqual(sent(api, 0).submissionIds);
  });

  it("Send again says to check the customer has cash already paid that leaves the refund under way, and to give the cash paid after it", async () => {
    const underWay = {
      ...UNDER_WAY,
      id: "c-1",
      gross: "11.00",
      moneyBack: "7.00",
      left: "4.00",
      fileNow: null,
    };
    const api = fakeGiveBackApi();
    api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
      correction: { ...underWay, state: "filed", moneyBack: "11.00", left: "0.00" },
      refunds: [],
      replayed: false,
    });
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({
      parts: [
        {
          kind: "correction",
          amount: "11.00",
          state: "pending",
          correctionId: "c-1",
          cashGiven: "7.00",
        },
      ],
      refusal: null,
      underWay,
      rest: null,
      replayed: true,
    });
    const el = await press(api);
    el.corrections = new InvoiceCorrectionSession(SCOPE, api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() =>
      expect(text(inUnderWay(el, "[data-cash-given]"))).toBe(
        "Check that the customer has their €7.00 in cash.",
      ),
    );
    await vi.waitFor(() => expect(foot(el, "[data-choice=refund]")).not.toBeNull());
    foot(el, "[data-choice=refund]")!.click();
    await vi.waitFor(() =>
      expect(text(inUnderWay(el, "[data-outcome]"))).toContain("Give the customer €4.00 in cash."),
    );
  });

  const restRequest: GiveBackRequest = {
    purpose: "goodwill",
    amount: "3.00",
    extra: "0.00",
    way: "card-1",
  };
  const withRest = (api: Api) =>
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [
        { kind: "refund", amount: "2.00", state: "pending", refundId: "refund-1" },
        { kind: "correction", amount: "3.00", state: "not_started" },
      ],
      rest: restRequest,
    }));

  it("says what follows the card company's answer, and Check again sends it with fresh ids", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.getTenderRefund.mockResolvedValueOnce({ state: "pending" });
    const el = await press(api, "card-1");
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain(
        "€3.00 is not refunded yet: it follows when the card company answers.",
      ),
    );
    expect(outcomeText(el)).toContain("€2.00 is waiting for the card company's answer.");
    const again = () => root(el).querySelector<HTMLElement>("[data-check-again]")!;
    again().click();
    await vi.waitFor(() => expect(outcomeText(el)).toContain(t("give_back.pending_unanswered")));
    expect(api.getTenderRefund).toHaveBeenCalledWith("refund-1", {});
    expect(api.giveBack).toHaveBeenCalledOnce();
    again().click();
    await vi.waitFor(() => expect(outcomeText(el)).toBe("€5.00 refunded on card ··4242"));
    expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", restRequest);
    expect(sent(api, 1)).toMatchObject({ request: restRequest, reasonId: "complaint" });
    for (const id of Object.values(sent(api, 1).submissionIds))
      expect(Object.values(sent(api, 0).submissionIds)).not.toContain(id);
  });

  it("shows only what a lost rest sends now when its correction leaves money under way", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.getTenderRefund.mockResolvedValueOnce({ state: "completed" });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    answering(api, {
      parts: [{ kind: "correction", amount: "3.00", way: "card-1", lineIds: [] }],
      leftUnderWay: "1.00",
    });
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
    expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", restRequest);
    expect(api.giveBack).toHaveBeenCalledTimes(2);
    expect(text(root(el).querySelector("[data-lost]"))).toBe("€2.00 Card ··4242");
  });

  it("sends no rest when the window is taken away while Check again reads the card company's answer", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    let release!: () => void;
    api.getTenderRefund.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ state: "completed" }))),
    );
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(api.getTenderRefund).toHaveBeenCalledOnce());
    el.remove();
    release();
    // Check again marks the first refund back as its last step before it would send the rest.
    await vi.waitFor(() => expect(outcomeText(el)).toContain("€2.00 refunded on card ··4242"));
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("asks no approver when the window is taken away while it reads who may approve", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      permission: "sale.rectify",
      status: 403,
    });
    let release!: () => void;
    api.listApprovers.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) => (release = () => resolve([{ personId: "boss", displayName: "Boss" }])),
        ),
    );
    const el = await press(api);
    await vi.waitFor(() => expect(api.listApprovers).toHaveBeenCalledOnce());
    el.remove();
    release();
    await api.listApprovers.mock.results[0]!.value;
    await el.updateComplete;
    expect(approval(el)).toBeNull();
    expect(api.giveBack).toHaveBeenCalledOnce();
    expect(new GiveBackSession(SCOPE, api).read("sale-1")?.sent).toBeTruthy();
  });

  it("says to close and open the window again when a press finds money back already under way", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({ code: "invoice_correction.already_open", status: 409 });
    const el = await press(api);
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(codeMessage("invoice_correction.already_open", "en")),
    );
    expect(api.giveBack).toHaveBeenCalledOnce();
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
  });

  describe("Check again has the box ask the card company about the same refund", () => {
    const refused = {
      code: "authorization.not_permitted",
      permission: "sale.refund",
      status: 403,
    };
    const again = (el: TillGiveBackDialog) =>
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-check-again]")!;
    /** A card press whose refund the card company has not answered, with a rest to follow. */
    async function waiting(api = fakeGiveBackApi()) {
      withRest(api);
      api.getTenderRefund.mockResolvedValue({ state: "pending" });
      const el = await press(api, "card-1");
      await vi.waitFor(() => expect(again(el)).not.toBeNull());
      return { el, api };
    }

    it("sends the rest once the card company says it went through, giving the first refund back once", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockResolvedValueOnce(refundAnswer({ state: "completed" }));
      again(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toBe("€5.00 refunded on card ··4242"));
      expect(api.retryTenderRefund.mock.calls).toEqual([["refund-1", undefined]]);
      expect(api.giveBack).toHaveBeenCalledTimes(2);
      expect(sent(api, 1).request).toEqual(restRequest);
    });

    it("still offers itself while the card company has not answered, asking under the same id each time", async () => {
      const { el, api } = await waiting();
      again(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toContain(t("give_back.pending_unanswered")));
      again(el).click();
      await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledTimes(2));
      expect(api.retryTenderRefund.mock.calls.map(([id]) => id)).toEqual(["refund-1", "refund-1"]);
      expect(api.giveBack).toHaveBeenCalledOnce();
    });

    it.each([undefined, "provider_balance_unavailable"] as const)(
      "says the card company did not make it and drops the rest (reason %s)",
      async (refusalReason) => {
        const { el, api } = await waiting();
        api.retryTenderRefund.mockResolvedValueOnce(
          refundAnswer({ state: "failed", ...(refusalReason && { refusalReason }) }),
        );
        again(el).click();
        await vi.waitFor(() => expect(bottom(el)).toContain(t("give_back.rest_failed")));
        expect(String(bottom(el)).includes(t("refund.provider_balance_unavailable"))).toBe(
          refusalReason !== undefined,
        );
        expect(again(el)).toBeNull();
        expect(api.giveBack).toHaveBeenCalledOnce();
      },
    );

    it("names the refused approver after Check again", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValue(refused);
      again(el).click();
      await approve(el);
      await vi.waitFor(() =>
        expect(bottom(el)).toBe("This person does not have permission to grant approval."),
      );
    });

    it("asks an approver when the person signed in may not, asks with their PIN, then sends the rest", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValueOnce(refused);
      again(el).click();
      await vi.waitFor(() => expect(approval(el)).not.toBeNull());
      expect(api.listApprovers).toHaveBeenLastCalledWith(["sale.refund"], {
        signal: expect.any(AbortSignal),
      });
      api.retryTenderRefund.mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
      await approve(el);
      await vi.waitFor(() => expect(approval(el)!.error).not.toBeNull());
      api.retryTenderRefund.mockResolvedValueOnce(refundAnswer({ state: "completed" }));
      await approve(el);
      await vi.waitFor(() => expect(outcomeText(el)).toBe("€5.00 refunded on card ··4242"));
      expect(approval(el)).toBeNull();
      const approver = { personId: "boss", pin: "1234" };
      expect(api.retryTenderRefund.mock.calls).toEqual([
        ["refund-1", undefined],
        ["refund-1", approver],
        ["refund-1", approver],
      ]);
      expect(sent(api, 1).override).toBeUndefined();
    });

    it("keeps the rest waiting when the approver step is cancelled or who may approve cannot be read", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValue(refused);
      again(el).click();
      await vi.waitFor(() => expect(approval(el)).not.toBeNull());
      approval(el)!.dispatchEvent(new CustomEvent("override-cancel"));
      await el.updateComplete;
      expect(approval(el)).toBeNull();
      expect(outcomeText(el)).toContain("€2.00 is waiting for the card company's answer.");
      api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      again(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_approvers_failed")));
      expect(outcomeText(el)).not.toContain("Nothing");
      expect(again(el).disabled).toBe(false);
      expect(api.giveBack).toHaveBeenCalledOnce();
    });

    it.each([
      ["lost", new TypeError("Failed to fetch"), "give_back.uw_unknown"],
      ["refused on a full disk", { code: "storage.disk_full", status: 507 }, "storage.disk_full"],
      [
        "refused as the box's time is not confirmed",
        { code: "clock.unconfirmed", status: 409 },
        "clock.unconfirmed",
      ],
    ] as const)("says so when the asking is %s, and keeps Check again", async (_, error, said) => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValueOnce(error);
      again(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(
          said === "give_back.uw_unknown" ? t(said) : codeMessage(said, "en"),
        ),
      );
      expect(`${outcomeText(el)} ${bottom(el)}`).not.toContain("Nothing");
      expect(new GiveBackSession(SCOPE, api).read("sale-1")?.rest?.waitFor).toBe("refund-1");
      expect(again(el).disabled).toBe(false);
    });

    it("says it could not find out, asking nothing, when this device's storage cannot be read", async () => {
      const { el, api } = await waiting();
      const reading = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("Storage blocked");
      });
      onTestFinished(() => reading.mockRestore());
      again(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
      expect(`${outcomeText(el)} ${bottom(el)}`).not.toContain("Nothing");
      expect(api.getTenderRefund).not.toHaveBeenCalled();
      expect(again(el).disabled).toBe(false);
    });

    it("tells the till the sign-in ended when the asking is refused for it", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValueOnce({ code: "session.required", status: 401 });
      const signedOut = vi.fn();
      el.addEventListener("give-back-signed-out", signedOut);
      again(el).click();
      await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
    });

    it("asks once when pressed twice, and keeps the window open until that is answered", async () => {
      const { el, api } = await waiting();
      const answer = deferred<ReturnType<typeof refundAnswer>>();
      api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
      again(el).click();
      again(el).click();
      await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
      await el.updateComplete;
      const dialog = root(el).querySelector("wt-dialog")!;
      expect(dialog.dismissible).toBe(false);
      expect(again(el).disabled).toBe(true);
      expect(`${outcomeText(el)} ${bottom(el)}`).not.toContain(t("give_back.busy"));
      answer.resolve(refundAnswer());
      await vi.waitFor(() => expect(outcomeText(el)).toContain(t("give_back.pending_unanswered")));
      expect(dialog.dismissible).toBe(true);
      expect(api.getTenderRefund).toHaveBeenCalledOnce();
      expect(api.retryTenderRefund).toHaveBeenCalledOnce();
    });

    it("asks the card company nothing, sending no approver's PIN, when the window is taken away while the refund's state is read", async () => {
      const { el, api } = await waiting();
      api.retryTenderRefund.mockRejectedValueOnce(refused);
      again(el).click();
      await vi.waitFor(() => expect(approval(el)).not.toBeNull());
      const read = deferred<{ state: string }>();
      api.getTenderRefund.mockImplementationOnce(() => read.promise);
      const ended = checkEnded(el);
      await approve(el);
      await vi.waitFor(() => expect(api.getTenderRefund).toHaveBeenCalledTimes(2));
      el.remove();
      read.resolve({ state: "pending" });
      await ended();
      expect(api.retryTenderRefund.mock.calls).toEqual([["refund-1", undefined]]);
      expect(new GiveBackSession(SCOPE, api).read("sale-1")?.rest?.request).toEqual(restRequest);
    });

    it("sends no rest and asks no approver when the window is taken away while the asking is out", async () => {
      const { el, api } = await waiting();
      const answer = deferred<ReturnType<typeof refundAnswer>>();
      api.retryTenderRefund.mockImplementationOnce(() => answer.promise);
      again(el).click();
      await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
      el.remove();
      answer.resolve(refundAnswer({ state: "completed" }));
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€2.00 refunded on card ··4242"));
      expect(api.giveBack).toHaveBeenCalledOnce();
      expect(new GiveBackSession(SCOPE, api).read("sale-1")?.rest?.request).toEqual(restRequest);
    });
  });

  it("drops the rest when the card company did not make the first refund", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.getTenderRefund.mockResolvedValueOnce({ state: "failed" });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toContain(t("give_back.rest_failed")));
    expect(root(el).querySelector("[data-check-again]")).toBeNull();
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("keeps a rest's refusal on the outcome, with Check again still offered", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("give_back.changed", "en")));
    expect(root(el).querySelector("[data-check-again]")).not.toBeNull();
  });

  it("says Check again could not reach the box", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.getTenderRefund.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
    expect(`${outcomeText(el)} ${bottom(el)}`).not.toContain("Nothing");
  });

  it("says Check again waits while another send on the receipt is still out, asking nothing", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    let release!: (value: { state: string }) => void;
    api.getTenderRefund.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const out = el.session.checkRest("sale-1");
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.busy")));
    expect(api.getTenderRefund).toHaveBeenCalledOnce();
    release({ state: "pending" });
    await out;
  });

  it("tells the till the sign-in ended when Check again is refused for it, for the till to lock", async () => {
    const api = fakeGiveBackApi();
    withRest(api);
    api.getTenderRefund.mockRejectedValueOnce({ code: "session.required", status: 401 });
    const el = await press(api, "card-1");
    const signedOut = vi.fn();
    el.addEventListener("give-back-signed-out", signedOut);
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
    expect(signedOut.mock.calls[0]![0]).toMatchObject({ bubbles: true, composed: true });
  });

  it.each([
    [false, "authorization.not_permitted", "You don't have permission to do that."],
    [false, "give_back.refund_failed", codeMessage("give_back.refund_failed", "en")],
    [
      true,
      "authorization.not_permitted",
      "This person does not have permission to grant approval.",
    ],
  ] as const)("later part refused, approval %s, code %s", async (approved, code, words) => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [
        { kind: "refund", amount: "2.00", state: "completed", refundId: "refund-1" },
        { kind: "correction", amount: "0.00", left: "3.00", state: "failed" },
      ],
      refusal: { code, params: {} },
    }));
    if (approved) answering(api, { needs: ["sale.refund"] });
    const el = await press(api, "card-1");
    if (approved) await approve(el, "1234");
    await vi.waitFor(() => expect(outcomeText(el)).toBe("€2.00 refunded on card ··4242"));
    expect(bottom(el)).toBe(words);
    expect(root(el).querySelector("[data-check-again]")).toBeNull();
    expect(heading(el)).toBe("Partly refunded");
    expect(root(el).querySelector(".large-success-mark")).toBeNull();
  });

  it.each([
    ["en", en],
    ["es-ES", es],
  ] as const)(
    "says in %s that the card company cannot refund yet, when it says so",
    async (locale, words) => {
      setLocale(locale);
      const api = fakeGiveBackApi();
      api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => ({
        ...completedFor(body),
        parts: [{ kind: "refund", amount: "5.00", state: "failed", refundId: "refund-1" }],
        refusal: { code: "give_back.refund_failed", params: {} },
        refusalReason: "provider_balance_unavailable",
      }));
      const el = await press(api, "card-1");
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(
          `${codeMessage("give_back.refund_failed", locale)} ${words["refund.provider_balance_unavailable"]}`,
        ),
      );
    },
  );

  it("says only that a card refund was not made, when the card company gives no reason", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [{ kind: "refund", amount: "5.00", state: "failed", refundId: "refund-1" }],
      refusal: { code: "give_back.refund_failed", params: {} },
    }));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("give_back.refund_failed", "en")));
  });

  it("moves to the under-way view when money is left under way", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      underWay: UNDER_WAY,
    }));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(underWay(el)).not.toBeNull());
    expect(heading(el)).toBe(t("give_back.under_way"));
    expect(text(inUnderWay(el, "[data-back]"))).toBe("€7.00 refunded so far, of €11.00.");
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
    expect(underWay(el)!.correction).toBe(UNDER_WAY);
    expect(root(el).querySelector("[data-check-again]")).toBeNull();
  });

  describe("ending the correction a press left under way", () => {
    /** Answers a press with `answer` and its correction of `gross` still open, then takes the cash
     * that finishes it; `open` looks at the window in between. */
    async function finished(
      gross: string,
      answer: Pick<GiveBackOutcome, "parts" | "refusal">,
      open: (el: TillGiveBackDialog) => void,
    ) {
      const correction = { ...UNDER_WAY, gross, moneyBack: "0.00", left: gross, fileNow: null };
      const api = fakeGiveBackApi();
      api.giveBack.mockResolvedValueOnce({
        ...answer,
        underWay: correction,
        rest: null,
        replayed: false,
      });
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
        correction: { ...correction, state: "filed", moneyBack: gross, left: "0.00" },
        refunds: [],
        replayed: false,
      });
      const el = await ready(api);
      el.corrections = new InvoiceCorrectionSession(SCOPE, api);
      submit(el).click();
      await vi.waitFor(() => expect(underWay(el)).not.toBeNull());
      const view = underWay(el)!;
      await vi.waitFor(() => expect(foot(el, "[data-choice=refund]")).not.toBeNull());
      expect(heading(el)).toBe("Refund under way");
      expect(inUnderWay(el, "[data-left]")).toBeNull();
      open(el);
      foot(el, "[data-choice=refund]")!.click();
      await vi.waitFor(() => expect(foot(el, "[data-find-bill]")).not.toBeNull());
      await el.updateComplete;
      expect(underWay(el)).toBe(view);
      expect(heading(el)).toBe("Refunded");
      return el;
    }
    /** What the finished view says, top to bottom, its mark as "mark". */
    const said = (el: TillGiveBackDialog) => {
      const result = inUnderWay(el, "[data-outcome]")!;
      const breakdown = result.querySelector('[slot="breakdown"]')!;
      const block = text(result);
      const details = [...breakdown.querySelectorAll("p")].map((line) => text(line));
      return [
        ...(result.querySelector(".large-success-mark") ? ["mark"] : []),
        block.slice(0, block.length - text(breakdown).length).trim(),
        ...details,
      ];
    };

    it("drops the refusal the press was answered with", async () => {
      const refusal = codeMessage("give_back.refund_failed", "en");
      const el = await finished(
        "5.00",
        {
          parts: [{ kind: "correction", amount: "5.00", state: "pending", correctionId: "c-1" }],
          refusal: { code: "give_back.refund_failed", params: {} },
        },
        (el) => {
          expect(bottom(el)).toBe(refusal);
          expect(outcomeText(el)).toBe("");
        },
      );
      expect(root(el).querySelector("[data-outcome]")).toBeNull();
      expect(said(el)).toEqual([
        "mark",
        "€5.00 refunded in cash",
        "Give the customer €5.00 in cash.",
      ]);
      expect(bottom(el)).toBe("");
    });

    it("keeps what another part gave back, once, under the mark", async () => {
      const el = await finished(
        "6.50",
        {
          parts: [
            { kind: "refund", amount: "18.50", state: "completed", refundId: "refund-1" },
            { kind: "correction", amount: "6.50", state: "pending", correctionId: "c-1" },
          ],
          refusal: null,
        },
        (el) => {
          expect(text(inUnderWay(el, "[data-back]"))).toBe("€18.50 refunded so far, of €25.00.");
          expect(outcomeText(el)).toBe("");
          expect(text(inUnderWay(el, "[data-cash-given]"))).toBe(
            "Give the customer €18.50 in cash.",
          );
        },
      );
      expect(root(el).querySelector("[data-outcome]")).toBeNull();
      expect(said(el)).toEqual([
        "mark",
        "€25.00 refunded in cash",
        "Give the customer €6.50 in cash.",
        "€18.50 refunded in cash",
      ]);
    });

    it("says the rest is cancelled, beside what another part gave back", async () => {
      const correction = {
        ...UNDER_WAY,
        gross: "6.50",
        moneyBack: "0.00",
        left: "6.50",
        fileNow: null,
      };
      const api = fakeGiveBackApi();
      api.giveBack.mockResolvedValueOnce({
        parts: [
          { kind: "refund", amount: "18.50", state: "completed", refundId: "refund-1" },
          { kind: "correction", amount: "6.50", state: "pending", correctionId: "c-1" },
        ],
        refusal: null,
        underWay: correction,
        rest: null,
        replayed: false,
      });
      api.closeInvoiceCorrection.mockResolvedValueOnce({ ...correction, state: "discarded" });
      const el = await ready(api);
      el.corrections = new InvoiceCorrectionSession(SCOPE, api);
      submit(el).click();
      await vi.waitFor(() => expect(underWay(el)).not.toBeNull());
      await vi.waitFor(() => expect(inUnderWay(el, "[data-choice=cancel]")).not.toBeNull());
      expect(text(inUnderWay(el, "[data-hint=cancel]"))).toBe(
        "Keeps what is already refunded; refunds no more.",
      );
      inUnderWay(el, "[data-choice=cancel]")!.click();
      await vi.waitFor(() => expect(foot(el, "[data-find-bill]")).not.toBeNull());
      expect(heading(el)).toBe("Partly refunded");
      expect(said(el)).toEqual([
        "€18.50 refunded in cash",
        "The rest of this refund is cancelled.",
      ]);
    });
  });

  it("keeps Check again, not the under-way view, while the rest waits for the card company", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      underWay: UNDER_WAY,
      rest: { ...body.request, amount: "1.00" },
    }));
    const el = await press(api, "card-1");
    await vi.waitFor(() => expect(root(el).querySelector("[data-check-again]")).not.toBeNull());
    expect(underWay(el)).toBeNull();
    expect(text(root(el).querySelector("[data-under-way]"))).toBe(t("give_back.under_way"));
  });

  it("shows give_back.changed with the new preview, and gives nothing back", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
    const el = await press(api);
    const updated = { kind: "refund", amount: "4.00", way: "cash" } as const;
    answering(api, { parts: [updated] });
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(
        "What can be refunded on this receipt changed since it was checked. Nothing has been refunded.",
      ),
    );
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
    expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
    expect(api.giveBack).toHaveBeenCalledOnce();
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(sent(api, 1).expected).toEqual([updated]);
  });

  describe("when another person refunded on the receipt since the window read it", () => {
    const CHANGED = `${codeMessage("give_back.changed", "en")} ${t("give_back.nothing_given")}`;
    const ANOTHER = "There is already another refund on this receipt.";
    const NOT_MADE = `${ANOTHER} Yours was not made.`;
    const NOT_RECORDED = "The refund could not be recorded.";
    const LATER: GiveBackView = {
      ...VIEW,
      refundIds: ["earlier", "other"],
      ways: [
        { ...CASH, moneyLeft: "25.00" },
        { ...CARD, moneyLeft: "12.00" },
      ],
      lines: LINES.map((row) =>
        row.id === "croquetas" ? { ...row, left: "0.00", available: false } : row,
      ),
    };
    /** A window opened on `view` before the other refund, whose first press the box refuses. */
    function refusing(view: Partial<GiveBackView> = {}) {
      const api = withView({ refundIds: ["earlier"], ...view });
      api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
      return api;
    }
    const seen = (api: Api) => api.giveBack.mock.calls.map(([, body]) => body.refundsSeen);

    it("keeps the confirmation beside the lower refund limit", async () => {
      const api = withView({ refundIds: ["earlier"] });
      api.giveBack.mockRejectedValueOnce({
        code: "bill.refund_confirmed",
        provider: "sumup",
        money: "8.50",
        status: 409,
      });
      const el = await ready(api, "cash", "40");
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(
          "SumUp confirmed the refund of €8.50.\nThe amount must be over 0 and up to €37.00.",
        ),
      );
    });

    it("offers cash after the card refund was not sent", async () => {
      const api = fakeGiveBackApi();
      api.giveBack.mockRejectedValueOnce({
        code: "bill.refund_not_sent",
        provider: "sumup",
        status: 409,
      });
      const el = await ready(api, "card-1");
      submit(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe("SumUp did not answer, so the card refund was not sent."),
      );
      way(el, "cash")!.click();
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      submit(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded"));
      expect(sent(api, 1).request.way).toBe("cash");
    });

    it("reads the receipt again and names the earlier refund SumUp confirmed", async () => {
      const api = withView({ refundIds: ["earlier"] });
      api.giveBack.mockRejectedValueOnce({
        code: "bill.refund_confirmed",
        provider: "sumup",
        money: "8.50",
        status: 409,
      });
      const el = await ready(api);
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe("SumUp confirmed the refund of €8.50."));
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      submit(el).click();
      await vi.waitFor(() => expect(seen(api)).toEqual([["earlier"], ["earlier", "other"]]));
    });

    it("drops the old terminal notice when a changed receipt is read again", async () => {
      const api = refusing();
      let notice: { name: string; amount: string } | null = { name: "Ana", amount: "5.00" };
      Object.assign(api, { terminalRefund: async () => ({ notice }) });
      const el = await ready(api);
      await vi.waitFor(() => expect(root(el).textContent).toContain("Ana"));
      notice = null;
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      expect(root(el).querySelector("[data-terminal-notice]")).toBeNull();
    });

    it("sends the refunds it had read, then says there is another and sends the new ones", async () => {
      const api = refusing();
      const el = await ready(api);
      api.readGiveBack.mockResolvedValue(LATER);
      way(el, "card-1")!.click();
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      expect(bottom(el)).toBe(NOT_MADE);
      submit(el).click();
      await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00 refunded"));
      expect(seen(api)).toEqual([["earlier"], ["earlier", "other"]]);
    });

    it("stays busy with no red line until the receipt is read again", async () => {
      const api = refusing();
      const el = await ready(api);
      const read = deferred<GiveBackView>();
      api.readGiveBack.mockReturnValue(read.promise);
      submit(el).click();
      await vi.waitFor(() => expect(api.readGiveBack).toHaveBeenCalledTimes(2));
      await el.updateComplete;
      expect(bottom(el)).toBe("");
      expect(submit(el).loading).toBe(true);
      expect(submit(el).disabled).toBe(true);
      read.resolve(LATER);
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      expect(submit(el).loading).toBe(false);
    });

    it("checks no other refund once the window went while the receipt was being read again", async () => {
      const api = refusing();
      const el = await ready(api);
      const read = deferred<GiveBackView>();
      api.readGiveBack.mockReturnValue(read.promise);
      submit(el).click();
      await vi.waitFor(() => expect(api.readGiveBack).toHaveBeenCalledTimes(2));
      const previews = api.previewGiveBack.mock.calls.length;
      el.remove();
      read.resolve(LATER);
      await new Promise((resolve) => setTimeout(resolve));
      expect(api.previewGiveBack).toHaveBeenCalledTimes(previews);
    });

    it("reports a change for a correction without a payout", async () => {
      const api = refusing();
      const el = await ready(api);
      api.readGiveBack.mockResolvedValue({ ...LATER, unpaidIds: ["other"] });
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(CHANGED));
    });

    it("says only that it changed when the receipt read again lists no other refund", async () => {
      const api = refusing();
      const el = await ready(api, "cash", "40");
      api.readGiveBack.mockResolvedValue({ ...LATER, refundIds: ["earlier"] });
      submit(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(`${CHANGED}\nThe amount must be over 0 and up to €37.00.`),
      );
      await backToDetails(el);
      await type(el, "5");
      await openRefundMethod(el);
      api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(CHANGED));
    });

    it("shows the amount line and turns the button off when the amount is now too high", async () => {
      const api = refusing();
      const el = await ready(api, "cash", "40");
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(`${NOT_MADE}\nThe amount must be over 0 and up to €37.00.`),
      );
      expect(submit(el).disabled).toBe(true);
    });

    it.each([
      ["and refunds the other", ["croquetas", "paella"]],
      ["and turns the button off with no dish left ticked", ["croquetas"]],
    ])("unticks a dish no longer offered, %s", async (_case, dishes) => {
      const api = refusing();
      const { el } = await mount(api);
      await choose(el, "dishes");
      for (const id of dishes) await tick(el, id);
      await reason(el, "complaint");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      expect(submit(el).disabled).toBe(dishes.length === 1);
      if (dishes.length === 1) return;
      submit(el).click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      expect(sent(api, 1).request).toMatchObject({ lineIds: ["paella"], amount: "20.00" });
    });

    it("lowers a dish's portions to those still offered, saying the most it can refund", async () => {
      const api = refusing({ lines: PORTION_LINES });
      const { el } = await mount(api);
      await choose(el, "dishes");
      await tick(el, "croquetas");
      await reason(el, "complaint");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      const lines = PORTION_LINES.map((row) =>
        row.id === "croquetas" ? { ...row, left: "5.34", portionAmounts: ["2.67", "2.67"] } : row,
      );
      api.readGiveBack.mockResolvedValue({ ...LATER, lines });
      submit(el).click();
      await vi.waitFor(() =>
        expect(bottom(el)).toBe(`${NOT_MADE}\nThe maximum refund for these dishes is €5.34.`),
      );
      await backToDetails(el);
      await type(el, "5.34");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
      submit(el).click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      expect(sent(api, 1).request.portionCounts).toEqual({ croquetas: 2 });
    });

    it("says only that it changed when the receipt cannot be read again", async () => {
      const api = refusing();
      const el = await ready(api);
      api.readGiveBack.mockRejectedValue({ code: "server.internal", status: 500 });
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(CHANGED));
      expect(submit(el).disabled).toBe(false);
      submit(el).click();
      await vi.waitFor(() => expect(seen(api)).toEqual([["earlier"], ["earlier"]]));
    });

    it("says there is another beside the other person's refund when that is still under way", async () => {
      const api = refusing();
      const el = await ready(api);
      api.readGiveBack.mockResolvedValue({ ...LATER, underWay: UNDER_WAY });
      submit(el).click();
      await vi.waitFor(() => expect(underWay(el)).not.toBeNull());
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      inUnderWay(el, "[data-choice=check]")!.click();
      await vi.waitFor(() => expect(bottom(el)).toBe(""));
    });

    it("stops before staff refund on the separate terminal, unless the receipt cannot be read", async () => {
      const api = withView({ ways: [CASH, { ...CARD, manual: true }] });
      answering(api, { manual: true });
      const el = await ready(api, "card-1");
      const terminal = () => root(el).querySelector("[data-terminal]");
      api.readGiveBack.mockResolvedValue(LATER);
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
      expect(terminal()).toBeNull();
      api.readGiveBack.mockRejectedValue({ code: "server.internal", status: 500 });
      submit(el).click();
      await vi.waitFor(() => expect(terminal()).not.toBeNull());
    });

    describe("once staff confirmed the refund on the separate terminal", () => {
      const terminalApi = () => {
        const api = withView({ ways: [CASH, { ...CARD, manual: true }] });
        answering(api, { manual: true });
        return api;
      };
      async function record(api: Api) {
        const el = await ready(api, "card-1");
        submit(el).click();
        await vi.waitFor(() => expect(root(el).querySelector("[data-terminal]")).not.toBeNull());
        const done = root(el).querySelector("wt-switch[name=terminal-done]")!;
        done.shadowRoot!.querySelector("input")!.click();
        await el.updateComplete;
        root(el).querySelector<HTMLElement>("[data-record]")!.click();
        return el;
      }
      /** Loses the record's answer, reopens the window on `read` and has Send again `refused`. */
      async function sendAgain(read: () => Promise<GiveBackView>, refused: object) {
        const api = terminalApi();
        api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        const first = await record(api);
        await vi.waitFor(() => expect(bottom(first)).toBe(t("give_back.lost")));
        cleanupWidgets();
        api.readGiveBack.mockImplementation(read);
        const { el } = await mount(api);
        api.giveBack.mockRejectedValueOnce({ ...refused, status: 409 });
        root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
        return el;
      }
      const CHANGED_ONLY = codeMessage("give_back.changed", "en");
      const UNCONFIRMED = codeMessage("clock.unconfirmed", "en");
      const CONFLICT = {
        code: "sif.allocation_invalid",
        reason: "conflict_requires_administrator",
        recoveryUrl: "/recovery/fiscal-conflict",
      };
      const recovery = (el: TillGiveBackDialog) =>
        root(el).querySelector("wt-form-actions [data-recovery]");

      it.each([
        ["who may approve is unread", "approvers", NOT_RECORDED],
        ["this device cannot save it", "storage", NOT_RECORDED],
        ["a fiscal conflict", CONFLICT, `${t("recovery.issuance_stopped")} ${NOT_RECORDED}`],
        ["the clock", { code: "clock.unconfirmed" }, UNCONFIRMED],
        ["no known cause", { code: "server.internal" }, codeMessage("server.internal", "en")],
        [
          "the corrective's way",
          { code: "invoice_delivery.printer_invalid", field: "correctiveDelivery" },
          `${codeMessage("invoice_delivery.printer_invalid", "en")} ${NOT_RECORDED}`,
        ],
      ])(
        "never says nothing went back when the first record is refused for %s",
        async (_case, why, said) => {
          const api = terminalApi();
          if (why === "approvers") {
            answering(api, { manual: true, needs: ["sale.refund"] });
            api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
          } else if (why === "storage") {
            const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
              throw new Error("full");
            });
            onTestFinished(() => full.mockRestore());
          } else api.giveBack.mockRejectedValueOnce({ ...(why as object), status: 409 });
          const el = await record(api);
          await vi.waitFor(() => expect(bottom(el)).toBe(said));
          expect(recovery(el) !== null).toBe(why === CONFLICT);
        },
      );

      it.each(["read", "unread", "under way"])(
        "keeps a confirmed payout after Send again meets a clock refusal (%s)",
        async (mode) => {
          const api = terminalApi();
          api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
          const first = await record(api);
          await vi.waitFor(() => expect(bottom(first)).toBe(t("give_back.lost")));
          cleanupWidgets();
          api.readGiveBack.mockImplementation(
            mode === "unread" ? unread : mode === "read" ? async () => LATER : underWayRead,
          );
          const { el } = await mount(api);
          api.giveBack.mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 });
          root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
          await vi.waitFor(() => expect(bottom(el)).toBe(UNCONFIRMED));
          const retry = root(el).querySelector<HTMLElement>("[data-record],[data-send-again]");
          expect(retry).not.toBeNull();
          retry!.click();
          await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(3));
          expect(sent(api, 2)).toEqual({ ...sent(api), submissionIds: sent(api, 2).submissionIds });
          await vi.waitFor(() =>
            expect(outcomeText(el)).toContain("€5.00 refunded on the separate card terminal"),
          );
        },
      );

      const unread = () => Promise.reject({ code: "server.internal", status: 500 });
      const underWayRead = async () => ({ ...LATER, underWay: UNDER_WAY });
      it.each([
        ["the clock, receipt unread", unread, { code: "clock.unconfirmed" }, UNCONFIRMED],
        ["the clock, refund under way", underWayRead, { code: "clock.unconfirmed" }, UNCONFIRMED],
        ["a change, receipt unread", unread, { code: "give_back.changed" }, CHANGED_ONLY],
        ["a conflict, receipt unread", unread, CONFLICT, t("recovery.issuance_stopped")],
      ])("ends a lost record as not recorded, refused for %s", async (_case, read, why, said) => {
        const el = await sendAgain(read, why);
        await vi.waitFor(() => expect(outcomeText(el)).toBe(NOT_RECORDED));
        expect(bottom(el)).toBe(said);
        expect(recovery(el) !== null).toBe(why === CONFLICT);
        expect(root(el).querySelector("wt-dialog")!.getAttribute("aria-label")).toBe("Refunded");
      });

      it.each(["server.internal", "submission.id_reused"])(
        "keeps a lost record to send again when %s does not say whether it was recorded",
        async (code) => {
          const el = await sendAgain(async () => VIEW, { code });
          await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage(code, "en")));
          expect(root(el).querySelector("[data-send-again]")).not.toBeNull();
        },
      );

      it.each([
        ["another refund", LATER, ANOTHER],
        ["no other refund", { ...LATER, refundIds: [] }, CHANGED_ONLY],
        ["another refund under way", { ...LATER, underWay: UNDER_WAY }, ANOTHER],
      ])(
        "says a refused record could not be recorded, not that nothing went back, with %s",
        async (_case, view, first) => {
          const api = terminalApi();
          api.giveBack.mockImplementationOnce(async () => {
            api.readGiveBack.mockResolvedValue(view);
            api.previewGiveBack.mockClear();
            throw { code: "give_back.changed", status: 409 };
          });
          const el = await record(api);
          await vi.waitFor(() => expect(bottom(el)).toBe(`${first} ${NOT_RECORDED}`));
          if (_case === "no other refund") {
            root(el).querySelector<HTMLElement>("[data-terminal-back]")!.click();
            await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalled());
          }
        },
      );

      it.each([
        ["", LATER],
        [" beside another refund under way", { ...LATER, underWay: UNDER_WAY }],
      ])("says so of a lost record sent again from a reopened window%s", async (_case, view) => {
        const el = await sendAgain(async () => view, { code: "give_back.changed" });
        await vi.waitFor(() => expect(bottom(el)).toBe(`${ANOTHER} ${NOT_RECORDED}`));
        expect(text(root(el))).not.toContain("Nothing was refunded");
      });
    });

    it("knows the other refund when a lost press is sent again from a window that had read it", async () => {
      const api = withView({ refundIds: ["earlier"] });
      api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const first = await press(api);
      await vi.waitFor(() => expect(bottom(first)).toBe(t("give_back.lost")));
      cleanupWidgets();
      api.readGiveBack.mockResolvedValue(LATER);
      const { el } = await mount(api);
      api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
      root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
      await vi.waitFor(() => expect(bottom(el)).toBe(NOT_MADE));
    });

    it.each([
      ["the box says it is partly refunded", { ways: [CARD] }],
      ["the receipt no longer offers it", { ways: [CASH, CARD] }],
    ])("explains a refused collection cancellation when %s", async (_case, view) => {
      const api = withView({ ways: [CARD], refundIds: [] });
      const { el } = await mount(api, undefined, "collection-7");
      await reason(el, "complaint");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("danger"));
      api.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
      api.readGiveBack.mockResolvedValue({ ...VIEW, refundIds: ["other"], ...view });
      api.previewGiveBack.mockRejectedValue({
        code: "management.request_invalid",
        field: "cancelCollectionId",
        reason: "refunded",
      });
      submit(el).click();
      const words =
        view.ways.length === 1
          ? "Part of this order has already been refunded."
          : t("cancel_item.refund_at_till");
      await vi.waitFor(() => expect(text(root(el))).toContain(words));
    });

    it.each([
      ["cancelled", "The order is cancelled."],
      ["refunded", "Part of this order has already been refunded."],
    ])("says a pressed cancellation is refused as already %s", async (reasonCode, words) => {
      const api = withView({ ways: [CARD], refundIds: [] });
      const { el } = await mount(api, undefined, "collection-7");
      await reason(el, "complaint");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("danger"));
      api.giveBack.mockRejectedValueOnce({
        code: "management.request_invalid",
        field: "cancelCollectionId",
        reason: reasonCode,
        status: 400,
      });
      submit(el).click();
      await vi.waitFor(() => expect(bottom(el)).toBe(words));
    });

    it.each([false, true])(
      "sends the rest with the refunds its press had seen, though another was read since (window reopened: %s)",
      async (reopen) => {
        const api = withView({ refundIds: ["earlier"] });
        withRest(api);
        let el = await ready(api, "card-1");
        api.readGiveBack.mockResolvedValue({
          ...VIEW,
          refundIds: ["earlier", "refund-1", "other"],
        });
        submit(el).click();
        const again = () => root(el).querySelector<HTMLElement>("[data-check-again]");
        await vi.waitFor(() => expect(again()).not.toBeNull());
        if (reopen) {
          cleanupWidgets();
          ({ el } = await mount(api));
        }
        again()!.click();
        await vi.waitFor(() => expect(again()).toBeNull());
        expect(seen(api)).toEqual([["earlier"], ["earlier", "refund-1"]]);
      },
    );

    it.each(["works", "fails", "is still running"])(
      "refuses the rest too, then sends it with a newer list only once the read after that ended well (that read %s)",
      async (read) => {
        const api = fakeGiveBackApi();
        withRest(api);
        const refusal = { code: "give_back.changed", status: 409 };
        api.giveBack.mockRejectedValueOnce(refusal);
        let el = await ready(api, "card-1");
        submit(el).click();
        const again = () => root(el).querySelector<HTMLElement>("[data-check-again]");
        const refused = () =>
          vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("give_back.changed", "en")));
        await vi.waitFor(() => expect(again()).not.toBeNull());
        api.readGiveBack.mockResolvedValue({ ...VIEW, refundIds: ["refund-1", "other"] });
        if (read !== "works") {
          cleanupWidgets();
          ({ el } = await mount(api));
          api.giveBack.mockRejectedValueOnce(refusal);
          if (read === "fails") api.readGiveBack.mockRejectedValueOnce(new TypeError("offline"));
          else api.readGiveBack.mockReturnValueOnce(new Promise(() => {}));
          again()!.click();
          await refused();
        }
        again()!.click();
        const before = read === "works" ? [[], ["refund-1"]] : [[], ["refund-1"], ["refund-1"]];
        await vi.waitFor(() => expect(seen(api)).toEqual(before));
        await refused();
        again()!.click();
        await vi.waitFor(() => expect(again()).toBeNull());
        expect(seen(api)).toEqual([...before, ["refund-1", "other"]]);
      },
    );
  });

  it("shows a wait the read did not show at the bottom, and nothing moves", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({
      code: "sale.correction_not_admitted",
      reason: "missing",
      status: 409,
    });
    const el = await press(api);
    await vi.waitFor(() =>
      expect(bottom(el)).toBe(
        codeMessage("sale.correction_not_admitted", "en", { reason: "missing" }),
      ),
    );
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
    await backToDetails(el);
    expect(amountField(el).value).toBe("5");
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("offers to send a lost answer again, under the same ids", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await press(api);
    await vi.waitFor(() => expect(bottom(el)).toContain(t("give_back.lost")));
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(sent(api, 1).submissionIds).toEqual(sent(api, 0).submissionIds);
  });

  it.each([
    ["cash", "Cash"],
    ["card-1", "Card ··4242"],
  ])(
    "shows the refund a lost first answer was sending, by %s, above the red line",
    async (wayId, wayName) => {
      const api = fakeGiveBackApi();
      api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const el = await press(api, wayId);
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
      const body = root(el).querySelector("[data-lost]");
      expect(text(body?.querySelector(".total") ?? null)).toBe("€5.00");
      expect(text(body)).toBe(`€5.00 ${wayName}`);
      expect(root(el).querySelector("[data-send-again]")).not.toBeNull();
    },
  );

  it("names cash under a lost refund paid in cash instead of to a card, on a receipt paid by card alone", async () => {
    const api = cardOnlyApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    expect(text(way(el, "cash"))).toBe("Cash");
    expect(text(submit(el))).toBe("Refund €5.00");
    await vi.waitFor(() =>
      expect(api.previewGiveBack.mock.lastCall?.[1]).toMatchObject({ cashInstead: true }),
    );
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
    expect(text(root(el).querySelector("[data-lost]"))).toBe("€5.00 Cash");
  });

  it("shows only what a lost press sends now when its correction leaves money under way", async () => {
    const api = fakeGiveBackApi();
    answering(api, {
      parts: [{ kind: "correction", amount: "45.00", way: "cash", lineIds: [] }],
      leftUnderWay: "15.00",
    });
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await ready(api, "cash", "45");
    expect(text(submit(el))).toBe("Refund €30.00");
    submit(el).click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
    expect(text(root(el).querySelector("[data-lost]"))).toBe("€30.00 Cash");
  });

  it("sends a lost answer again once when Send again is pressed twice", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await press(api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    const again = root(el).querySelector<HTMLElement>("[data-send-again]")!;
    again.click();
    again.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.giveBack).toHaveBeenCalledTimes(2);
  });

  const goodwillAsk = {
    request: { purpose: "goodwill" as const, amount: "5.00", extra: "0.00", way: "cash" },
    reasonId: "complaint",
    note: null,
    refundsSeen: [],
    expected: [{ kind: "refund" as const, amount: "5.00", way: "cash" }],
  };
  /** Holds the next give-back sent unanswered until the returned function answers it. */
  function holdNext(api: Api) {
    let answer!: (value: ReturnType<typeof completedFor>) => void;
    api.giveBack.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    return (body: GiveBackWrite) => answer(completedFor(body));
  }

  it("says a press waits while another give-back on the receipt is still out, sending nothing", async () => {
    const api = fakeGiveBackApi();
    const el = await ready(api);
    const answer = holdNext(api);
    const out = el.session.submit("sale-1", goodwillAsk);
    submit(el).click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.busy")));
    expect(root(el).querySelector("[data-send-again]")).toBeNull();
    await backToDetails(el);
    expect(amountField(el).value).toBe("5");
    expect(api.giveBack).toHaveBeenCalledOnce();
    answer(sent(api));
    await out;
  });

  it("says Send again waits while its press is still out, then shows that press's answer, sending it once", async () => {
    const api = fakeGiveBackApi();
    const session = new GiveBackSession(SCOPE, api);
    const answer = holdNext(api);
    const out = session.submit("sale-1", goodwillAsk);
    const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
      api,
      session,
      saleId: "sale-1",
      invoiceNumber: "A/1042",
      namesLocale: "en",
    });
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.busy")));
    expect(root(el).querySelector("[data-send-again]")).not.toBeNull();
    answer(sent(api));
    await out;
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("opened while a press refused for its PIN is out again with one, opens on Send again, which shows that press's answer", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 });
    const session = new GiveBackSession(SCOPE, api);
    await expect(session.submit("sale-1", goodwillAsk)).rejects.toMatchObject({
      code: "authorization.not_permitted",
    });
    const answer = holdNext(api);
    const out = session.submit("sale-1", goodwillAsk, { personId: "boss", pin: "1234" });
    const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
      api,
      session,
      saleId: "sale-1",
      invoiceNumber: "A/1042",
      namesLocale: "en",
    });
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(choice(el, "goodwill")).toBeNull();
    expect(bottom(el)).toBe(t("give_back.lost"));
    answer(sent(api, 1));
    await out;
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.giveBack).toHaveBeenCalledTimes(2);
  });

  it("a press sent again and refused goes back to the choice with its sentence", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.giveBack.mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 });
    const el = await press(api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    cleanupWidgets();
    const { el: reopened } = await mount(api);
    reopened.shadowRoot!.querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(choice(reopened, "dishes")).not.toBeNull());
    expect(bottom(reopened)).toBe(codeMessage("clock.unconfirmed", "en"));
    expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
  });

  describe("Send again refused where neither the form nor the choice is drawn", () => {
    const UNDER: GiveBackView = { ...VIEW, underWay: UNDER_WAY };
    const diskFull = { code: "storage.disk_full", status: 507 };
    const again = (el: TillGiveBackDialog) =>
      root(el).querySelector<HTMLElement>("[data-send-again]");
    /** Opens on a press whose answer was lost, and presses Send again, which `error` refuses. */
    async function sendAgain(api: Api, error: object, ask: GiveBackAsk = goodwillAsk) {
      api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      api.giveBack.mockRejectedValueOnce(error);
      await expect(new GiveBackSession(SCOPE, api).submit("sale-1", ask)).rejects.toThrow();
      const held = holding();
      const { el } = await mount(api);
      again(el)!.click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      return { el, held };
    }
    function breakStorage() {
      const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("unreadable");
      });
      onTestFinished(() => getItem.mockRestore());
    }
    /** An API whose receipt has money back under way, or whose receipt cannot be read. */
    const apis: readonly [string, () => Api][] = [
      ["a give-back is under way", () => fakeGiveBackApi(UNDER)],
      [
        "the receipt is unread",
        () => {
          const api = fakeGiveBackApi();
          api.readGiveBack.mockRejectedValue({ code: "server.internal", status: 500 });
          return api;
        },
      ],
    ];

    it.each(apis)(
      "while %s, says why and keeps Send again, which sends the same ids, when the box could not save it",
      async (_state, makeApi) => {
        const api = makeApi();
        const { el, held } = await sendAgain(api, diskFull);
        await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("storage.disk_full", "en")));
        expect(underWay(el)).toBeNull();
        expect(held()).toBe(true);
        again(el)!.click();
        await vi.waitFor(() => expect(outcomeText(el)).toContain("€5.00"));
        expect(api.giveBack).toHaveBeenCalledTimes(3);
        expect(sent(api, 2).submissionIds).toEqual(sent(api, 0).submissionIds);
      },
    );

    it.each(apis)(
      "while %s, says why and ends the press, when nothing went back under it",
      async (_state, makeApi) => {
        const api = makeApi();
        const { el, held } = await sendAgain(api, {
          code: "invoice_correction.already_open",
          status: 409,
        });
        await vi.waitFor(() =>
          expect(bottom(el)).toBe(codeMessage("invoice_correction.already_open", "en")),
        );
        expect(again(el)).toBeNull();
        expect(underWay(el)).toBeNull();
        expect(held()).toBe(true);
        expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
        expect(text(foot(el, "[data-close]"))).toBe(t("give_back.back_receipt"));
        cleanupWidgets();
        api.readGiveBack.mockResolvedValue(UNDER);
        const { el: reopened } = await mount(api);
        expect(underWay(reopened)).not.toBeNull();
        expect(api.giveBack).toHaveBeenCalledTimes(2);
      },
    );

    it.each(apis)(
      "while %s, ends a cancellation refused as already refunded, as nothing is saved to send again",
      async (_state, makeApi) => {
        const api = makeApi();
        const request = { ...goodwillAsk.request, cancelCollectionId: "collection-7" };
        const refusal = {
          code: "management.request_invalid",
          field: "cancelCollectionId",
          reason: "refunded",
          status: 400,
        };
        const { el } = await sendAgain(api, refusal, { ...goodwillAsk, request });
        await vi.waitFor(() => expect(again(el)).toBeNull());
        expect(new GiveBackSession(SCOPE, api).read("sale-1")).toBeNull();
        expect(outcomeText(el)).toBe(t("give_back.nothing_refunded"));
        expect(text(foot(el, "[data-close]"))).toBe(t("give_back.back_receipt"));
      },
    );

    it("keeps saying a refund confirmed on the terminal is not recorded, and what SumUp returned once", async () => {
      const { el } = await sendAgain(
        fakeGiveBackApi(UNDER),
        { code: "tender.refunded_elsewhere", money: "17.00", status: 409 },
        { ...goodwillAsk, manualConfirmed: true },
      );
      await vi.waitFor(() => expect(bottom(el)).toBe("SumUp shows €17.00 already refunded."));
      expect(outcomeText(el)).toBe(t("give_back.not_recorded"));
    });

    it("ends a press refused by a fiscal conflict with the recovery link, saying nothing was given back", async () => {
      const { el } = await sendAgain(fakeGiveBackApi(UNDER), {
        code: "sif.allocation_invalid",
        reason: "conflict_requires_administrator",
        recoveryUrl: "/recovery/fiscal-conflict",
        status: 409,
      });
      await vi.waitFor(() => expect(bottom(el)).toBe(t("recovery.issuance_stopped")));
      expect(outcomeText(el)).toBe(t("give_back.nothing_refunded"));
      expect(root(el).querySelector("wt-form-actions [data-recovery]")!.getAttribute("href")).toBe(
        "/recovery/fiscal-conflict",
      );
    });

    it.each(apis)(
      "while %s, ends a press refused as changed saying why nothing was given back",
      async (_state, makeApi) => {
        const { el } = await sendAgain(makeApi(), { code: "give_back.changed", status: 409 });
        await vi.waitFor(() => expect(outcomeText(el)).toBe(t("give_back.nothing_refunded")));
        expect(bottom(el)).toBe(codeMessage("give_back.changed", "en"));
        expect(again(el)).toBeNull();
        expect(submit(el)).toBeNull();
        expect(text(foot(el, "[data-close]"))).toBe(t("give_back.back_receipt"));
      },
    );

    it.each([false, true])(
      "keeps Send again when who may approve it cannot be read (nor this device's storage: %s)",
      async (unreadable) => {
        const api = fakeGiveBackApi(UNDER);
        api.listApprovers.mockImplementationOnce(async () => {
          if (unreadable) breakStorage();
          throw new TypeError("Failed to fetch");
        });
        const { el, held } = await sendAgain(api, {
          code: "authorization.not_permitted",
          permission: "sale.refund",
          status: 403,
        });
        await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_approvers_failed")));
        expect(again(el)).not.toBeNull();
        expect(held()).toBe(true);
      },
    );

    it("keeps Send again when this device's storage cannot be read", async () => {
      const api = fakeGiveBackApi(UNDER);
      const { el } = await sendAgain(api, diskFull);
      await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("storage.disk_full", "en")));
      breakStorage();
      again(el)!.click();
      await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.uw_unknown")));
      expect(again(el)).not.toBeNull();
      expect(api.giveBack).toHaveBeenCalledTimes(2);
    });

    it("drops the choice's refusal at Check again, which may find a give-back under way", async () => {
      const refused = { code: "tender.refund_in_progress" };
      const api = fakeGiveBackApi({ ...VIEW, ways: [{ ...CARD, pending: true, reason: refused }] });
      const { el, held } = await sendAgain(api, { ...refused, status: 409 });
      await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage(refused.code, "en")));
      expect(held()).toBe(true);
      api.readGiveBack.mockResolvedValue(UNDER);
      root(el).querySelector<HTMLElement>("[data-check-pending]")!.click();
      await vi.waitFor(() => expect(underWay(el)).not.toBeNull());
      await vi.waitFor(() => expect(held()).toBe(false));
    });
  });

  describe("Send again once another tab saved a newer press on the receipt", () => {
    const newerAsk = {
      ...goodwillAsk,
      request: { ...goodwillAsk.request, amount: "9.00" },
      expected: [{ ...goodwillAsk.expected[0]!, amount: "9.00" }],
    };
    const failed = () => new TypeError("Failed to fetch");
    const again = (el: TillGiveBackDialog) =>
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-send-again]");
    const idle = (el: TillGiveBackDialog) =>
      vi.waitFor(() => expect(again(el)?.disabled).toBe(false));
    /** The other tab settles the press saved here, then presses for €9.00, whose answer is lost. */
    async function pressNewer(api: Api) {
      const other = new GiveBackSession(SCOPE, api);
      if (other.read("sale-1")) await other.resend("sale-1");
      api.giveBack.mockRejectedValueOnce(failed());
      await expect(other.submit("sale-1", newerAsk)).rejects.toThrow();
      return api.giveBack.mock.calls.length;
    }
    /** Opened on a press of €5.00 whose answer was lost. */
    async function lostWindow(api: Api) {
      api.giveBack.mockRejectedValueOnce(failed());
      await expect(new GiveBackSession(SCOPE, api).submit("sale-1", goodwillAsk)).rejects.toThrow();
      const { el } = await mount(api);
      return el;
    }
    /** Presses Send again and checks it sends nothing and stays, each of `times`. */
    async function sendsNothing(el: TillGiveBackDialog, api: Api, sends: number, times = 2) {
      for (let press = 0; press < times; press++) {
        again(el)!.click();
        await el.updateComplete;
        await idle(el);
        expect(bottom(el)).toBe(t("give_back.lost"));
        expect(text(root(el).querySelector("[data-lost]"))).toBe("€5.00 Cash");
      }
      expect(api.giveBack).toHaveBeenCalledTimes(sends);
      expect(new GiveBackSession(SCOPE, api).read("sale-1")?.sent?.request.amount).toBe("9.00");
    }

    it("sends neither press, however often it is pressed, and still says its own answer is not known", async () => {
      const api = fakeGiveBackApi();
      const el = await lostWindow(api);
      await sendsNothing(el, api, await pressNewer(api));
    });

    it("still names cash under its own press paid in cash instead of to a card, on a receipt paid by card alone", async () => {
      const api = cardOnlyApi();
      api.giveBack.mockRejectedValueOnce(failed());
      const ask = {
        ...goodwillAsk,
        request: { ...goodwillAsk.request, way: "cash", cashInstead: true as const },
      };
      await expect(new GiveBackSession(SCOPE, api).submit("sale-1", ask)).rejects.toThrow();
      const { el } = await mount(api);
      expect(text(root(el).querySelector("[data-lost]"))).toBe("€5.00 Cash");
      await sendsNothing(el, api, await pressNewer(api));
    });

    it("sends neither press once an approver signs in for it", async () => {
      const api = fakeGiveBackApi();
      const el = await lostWindow(api);
      api.giveBack.mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "sale.refund",
        status: 403,
      });
      again(el)!.click();
      await vi.waitFor(() => expect(approval(el)).not.toBeNull());
      const sends = await pressNewer(api);
      await approve(el);
      await vi.waitFor(() => expect(approval(el)).toBeNull());
      expect(bottom(el)).toBe(t("give_back.lost"));
      await sendsNothing(el, api, sends, 1);
    });

    it("stays on its own press when that was answered as still starting meanwhile", async () => {
      const api = fakeGiveBackApi();
      const el = await lostWindow(api);
      const answer = deferred<GiveBackOutcome>();
      api.giveBack.mockImplementationOnce(() => answer.promise);
      again(el)!.click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      const sends = await pressNewer(api);
      const done = completedFor(sent(api));
      answer.resolve({
        ...done,
        parts: done.parts.map((part) => ({ ...part, state: "not_started" })),
      });
      await idle(el);
      await sendsNothing(el, api, sends);
    });

    it("ends its own press, saying nothing was given back, once that was refused as changed", async () => {
      const api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY });
      const session = new GiveBackSession(SCOPE, api);
      const answer = deferred<GiveBackOutcome>();
      api.giveBack.mockImplementationOnce(() => answer.promise);
      const out = session.submit("sale-1", goodwillAsk);
      const { el } = await mount(api, session);
      answer.reject({ code: "give_back.changed", status: 409 });
      await expect(out).rejects.toMatchObject({ code: "give_back.changed" });
      const sends = await pressNewer(api);
      again(el)!.click();
      await vi.waitFor(() => expect(outcomeText(el)).toBe(t("give_back.nothing_refunded")));
      expect(bottom(el)).toBe(codeMessage("give_back.changed", "en"));
      expect(again(el)).toBeNull();
      expect(api.giveBack).toHaveBeenCalledTimes(sends);
    });

    it("keeps its Send again when it is refused without proof that nothing went back", async () => {
      const api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY });
      const el = await lostWindow(api);
      const answer = deferred<GiveBackOutcome>();
      api.giveBack.mockImplementationOnce(() => answer.promise);
      again(el)!.click();
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
      const sends = await pressNewer(api);
      answer.reject({ code: "storage.disk_full", status: 507 });
      await vi.waitFor(() => expect(bottom(el)).toBe(codeMessage("storage.disk_full", "en")));
      await idle(el);
      await sendsNothing(el, api, sends);
    });
  });

  it("holds back the full-disk screen while it reads who may approve and while it asks, until cancelled", async () => {
    const held = holding();
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    const read = deferred<typeof APPROVERS>();
    api.listApprovers.mockImplementationOnce(() => read.promise);
    const el = await press(api);
    await vi.waitFor(() => expect(api.listApprovers).toHaveBeenCalledOnce());
    await el.updateComplete;
    expect(held()).toBe(true);
    read.resolve(APPROVERS);
    await vi.waitFor(() => expect(approval(el)).not.toBeNull());
    expect(held()).toBe(true);
    approval(el)!.dispatchEvent(new CustomEvent("override-cancel"));
    await vi.waitFor(() => expect(approval(el)).toBeNull());
    expect(held()).toBe(false);
    expect(api.giveBack).not.toHaveBeenCalled();
  });

  it("opens on a press whose answer was lost, or on a rest still to follow", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const ask = {
      request: { purpose: "goodwill" as const, amount: "5.00", extra: "0.00", way: "cash" },
      reasonId: "complaint",
      note: null,
      refundsSeen: [],
      expected: [{ kind: "refund" as const, amount: "5.00", way: "cash" }],
    };
    await expect(new GiveBackSession(SCOPE, api).submit("sale-1", ask)).rejects.toThrow();
    const { el } = await mount(api);
    expect(root(el).querySelector("[data-send-again]")).not.toBeNull();
    cleanupWidgets();
    localStorage.clear();
    const later = fakeGiveBackApi();
    withRest(later);
    await new GiveBackSession(SCOPE, later).submit("sale-1", {
      ...ask,
      request: { ...ask.request, way: "card-1" },
    });
    const { el: reopened } = await mount(later);
    expect(outcomeText(reopened)).toContain(
      "€3.00 is not refunded yet: it follows when the card company answers.",
    );
    later.getTenderRefund.mockResolvedValue({ state: "completed" });
    answering(later, { needs: ["sale.rectify"] });
    root(reopened).querySelector<HTMLElement>("[data-check-again]")!.click();
    await vi.waitFor(() => expect(approval(reopened)).not.toBeNull());
    expect(heading(reopened)).toBe("Refund waiting");
    expect(root(reopened).querySelector(".large-success-mark")).toBeNull();
  });

  it("says a rest with nothing waiting goes back at a press, and sends it with fresh ids, also after reopening", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [
        { kind: "refund", amount: "2.00", state: "completed", refundId: "refund-1" },
        { kind: "correction", amount: "3.00", state: "not_started" },
      ],
      rest: restRequest,
    }));
    const ready = t("give_back.waiting_amount").replace("{amount}", "€3.00");
    const button = (el: TillGiveBackDialog) =>
      root(el).querySelector<HTMLElement>("[data-check-again]")!;
    const live = await press(api, "card-1");
    await vi.waitFor(() => expect(outcomeText(live)).toContain(ready));
    expect(outcomeText(live)).not.toContain(t("give_back.rest").replace("{amount}", "€3.00"));
    expect(text(button(live))).toBe(t("give_back.send_rest"));
    cleanupWidgets();
    const { el } = await mount(api);
    expect(outcomeText(el)).toContain(ready);
    expect(outcomeText(el)).not.toContain("card company");
    expect(text(button(el))).toBe(t("give_back.send_rest"));
    button(el).click();
    await vi.waitFor(() => expect(outcomeText(el)).toBe("€5.00 refunded on card ··4242"));
    expect(api.getTenderRefund).not.toHaveBeenCalled();
    expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", restRequest);
    for (const id of Object.values(sent(api, 1).submissionIds))
      expect(Object.values(sent(api, 0).submissionIds)).not.toContain(id);
  });

  it("says what the box answered when a changed press is refused while an earlier one is kept", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({
      code: "tender.refund_exceeds_payment",
      tenderId: "cash",
      status: 409,
    });
    const el = await press(api);
    const said = codeMessage("tender.refund_exceeds_payment", "en", { tenderId: "cash" } as never);
    await vi.waitFor(() => expect(bottom(el)).toContain(said));
    await backToDetails(el);
    expect(amountField(el).error).toBe(said);
    expect(bottom(el)).toBe("");
    expect(nextButton(el).disabled).toBe(false);
    await type(el, "4");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(bottom(el)).toBe(said);
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("keeps a first press refused while the time zone is not ready, and sends only that press again", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce({
      code: "venue.time_zone_not_ready",
      reason: "missing",
      status: 409,
    });
    const el = await press(api);
    const said = codeMessage("venue.time_zone_not_ready", "en", { reason: "missing" } as never);
    await vi.waitFor(() => expect(bottom(el)).toBe(said));
    await backToDetails(el);
    await type(el, "4");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(bottom(el)).toBe(said);
    expect(api.giveBack).toHaveBeenCalledOnce();
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(sent(api, 1).submissionIds).toEqual(sent(api, 0).submissionIds);
  });

  it("offers to send again an answer whose parts have not started yet", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockImplementationOnce(async (_saleId: string, body: GiveBackWrite) => ({
      ...completedFor(body),
      parts: [{ kind: "refund", amount: "5.00", state: "not_started" }],
    }));
    const el = await press(api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    expect(root(el).querySelector("[data-outcome]")).toBeNull();
  });

  it("asks an approver for the saved rights and the one a resend's refusal names", async () => {
    const api = fakeGiveBackApi();
    answering(api, { needs: ["sale.refund"] });
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.giveBack.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      permission: "sale.rectify",
      status: 403,
    });
    const el = await press(api);
    await approve(el);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await approve(el);
    await vi.waitFor(() =>
      expect(outcomeText(el)).toContain("€5.00 refunded in cash Give the customer €5.00 in cash."),
    );
    expect(api.listApprovers).toHaveBeenLastCalledWith(["sale.refund", "sale.rectify"], {
      signal: expect.any(AbortSignal),
    });
  });
});

describe("choosing a dish for a refund", () => {
  async function selectDish(api = fakeGiveBackApi()) {
    const { el } = await mount(api);
    await choose(el, "dishes");
    await tick(el, "paella");
    await reason(el, "complaint");
    return { el, api };
  }
  const radio = (el: TillGiveBackDialog, id: string) => way(el, id)!;

  it("previews the selected dish, amount and payment", async () => {
    const { el, api } = await selectDish();
    expect(heading(el)).toBe(t("give_back.dishes"));
    expect(dish(el, "paella")!.checked).toBe(true);
    expect(dish(el, "croquetas")!.checked).toBe(false);
    expect(amountField(el).value).toBe("20.00");
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=reason]")!
        .value,
    ).toBe("complaint");
    await openRefundMethod(el);
    expect(radio(el, "cash").selected).toBe(true);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    expect(api.previewGiveBack).toHaveBeenLastCalledWith("sale-1", {
      purpose: "dishes",
      lineIds: ["paella"],
      portionCounts: { paella: 1 },
      amount: "20.00",
      extra: "0.00",
      way: "cash",
    });
  });

  it("submits the dish without cancellation IDs when the preview requires no PIN", async () => {
    const { el, api } = await selectDish();
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    submit(el).click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
    expect(api.giveBack.mock.calls[0]![1]).toMatchObject({
      request: {
        purpose: "dishes",
        lineIds: ["paella"],
        portionCounts: { paella: 1 },
        amount: "20.00",
        extra: "0.00",
        way: "cash",
      },
      reasonId: "complaint",
    });
    expect(api.giveBack.mock.calls[0]![1].request).not.toHaveProperty("fromCancel");
    expect(api.giveBack.mock.calls[0]![1].override).toBeUndefined();
    expect(api.listApprovers).not.toHaveBeenCalled();
  });

  it("chooses the only payment this device can use", async () => {
    const { el } = await selectDish(withView({ ways: [{ ...CASH, allowedHere: false }, CARD] }));
    await openRefundMethod(el);
    expect(radio(el, "card-1").selected).toBe(true);
    expect(radio(el, "cash").disabled).toBe(true);
    expect(text(root(el).querySelector("[data-way-reason=cash]"))).toBe(
      t("give_back.way_not_here"),
    );
  });

  it("says so when this device cannot take the payment, choosing none and keeping Give back disabled", async () => {
    const { el, api } = await selectDish(withView({ ways: [{ ...CASH, allowedHere: false }] }));
    await openRefundMethod(el);
    expect(radio(el, "cash").selected).toBe(false);
    expect(radio(el, "cash").disabled).toBe(true);
    expect(text(root(el).querySelector("[data-way-reason=cash]"))).toBe(
      t("give_back.way_not_here"),
    );
    expect(submit(el).disabled).toBe(true);
    expect(api.previewGiveBack).not.toHaveBeenCalled();
  });

  it("keeps cancellation IDs out of the preview when the original selection is restored", async () => {
    const { el, api } = await selectDish();
    await tick(el, "croquetas");
    await vi.waitFor(() =>
      expect(api.previewGiveBack.mock.lastCall![1].lineIds).toEqual(["paella", "croquetas"]),
    );
    expect(api.previewGiveBack.mock.lastCall![1]).not.toHaveProperty("fromCancel");
    await tick(el, "croquetas");
    await vi.waitFor(() =>
      expect(api.previewGiveBack.mock.lastCall![1].lineIds).toEqual(["paella"]),
    );
    expect(api.previewGiveBack.mock.lastCall![1]).not.toHaveProperty("fromCancel");
    await tick(el, "paella");
    await reason(el, "");
    refundBackButton(el).click();
    await el.updateComplete;
    await choose(el, "dishes");
    await tick(el, "croquetas");
    await reason(el, "complaint");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    expect(api.previewGiveBack.mock.lastCall![1]).toMatchObject({ lineIds: ["croquetas"] });
    expect(api.previewGiveBack.mock.lastCall![1]).not.toHaveProperty("fromCancel");
  });

  it("opens on the choice when A dish cannot be chosen", async () => {
    const api = withView({
      choices: { ...VIEW.choices, dishes: { available: false, reason: null } },
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-what-for]")).not.toBeNull());
    expect(root(el).querySelector("wt-price-input[name=amount]")).toBeNull();
  });
});

describe("a give-back still under way", () => {
  it("sends an open correction's cash payout against the card after approval", async () => {
    const api = withView({ underWay: UNDER_WAY });
    api.getRefundableTenders.mockResolvedValue([
      {
        tenderId: "card-1",
        method: "card",
        last4: "4242",
        appliedRemaining: "17.00",
        tipRemaining: "0.00",
        pendingRefundId: null,
        manual: false,
      },
    ]);
    api.giveInvoiceCorrectionCash
      .mockResolvedValue({
        correction: { ...UNDER_WAY, moneyBack: "6.00", left: "0.00" },
        refunds: [],
        replayed: false,
      })
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        params: { permission: "sale.refund" },
      });
    const { el } = await mount(api);
    el.corrections = new InvoiceCorrectionSession(SCOPE, api);
    const under = underWay(el)!.shadowRoot!;
    const cash = () => under.querySelector<HTMLElement>('[data-way="cash"]');
    await vi.waitFor(() => expect(cash()).not.toBeNull());
    el.capabilities = ["integrated-card-payment"];
    await el.updateComplete;
    await underWay(el)!.updateComplete;
    expect(under.querySelector("[data-way]:not([data-way=cash])")).not.toBeNull();
    expect(cash()).toBeNull();
    el.capabilities = ["integrated-card-payment", "take-cash"];
    await vi.waitFor(() => expect(cash()).not.toBeNull());
    cash()!.click();
    await underWay(el)!.updateComplete;
    foot(el, "[data-choice=refund]")!.click();
    await vi.waitFor(() =>
      expect(under.querySelector("till-supervisor-override-dialog")?.sheet?.prompt).toBe(
        "Enter a PIN with Give cash refunds permission",
      ),
    );
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
    under.querySelector("till-supervisor-override-dialog")!.dispatchEvent(
      new CustomEvent("override-confirm", {
        detail: { personId: "boss", pin: "1234" },
        bubbles: true,
      }),
    );
    await vi.waitFor(() =>
      expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledWith("correction-1", {
        submissionId: expect.any(String),
        cashInstead: true,
        amount: "4.00",
        override: { personId: "boss", pin: "1234" },
      }),
    );
  });

  it("restores the Refund backdrop when the under-way approval is cancelled", async () => {
    const api = withView({ underWay: UNDER_WAY });
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    const { el } = await mount(api);
    el.corrections = new InvoiceCorrectionSession(SCOPE, api);
    const refundDialog = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    const backdrop = (dialog: HTMLDialogElement) =>
      getComputedStyle(dialog, "::backdrop").backgroundColor;
    const cash = () => root(el).querySelector("[data-choice=refund]");
    await vi.waitFor(() => expect(cash()).not.toBeNull());
    pastEarlyPress();
    await userEvent.click(page.elementLocator(cash()!));

    const sheet = page.getByRole("dialog", { name: "Supervisor approval required" });
    await expect.element(sheet).toBeVisible();
    expect(backdrop(refundDialog)).toBe("rgba(0, 0, 0, 0)");
    expect(
      getComputedStyle(sheet.element() as HTMLDialogElement, "::backdrop").backdropFilter,
    ).toBe("blur(4px)");

    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    await expect.element(sheet).not.toBeInTheDocument();
    expect(backdrop(refundDialog)).toBe("rgba(0, 0, 0, 0.4)");
  });

  it.each(["bill.refund_confirmed", "give_back.changed"])(
    "updates the remaining refund under way after %s",
    async (code) => {
      const api = withView({ underWay: UNDER_WAY });
      api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
        code,
        status: 409,
        provider: "sumup",
        money: "3.00",
      });
      api.getInvoiceCorrection.mockResolvedValue({ ...UNDER_WAY, moneyBack: "5.00", left: "1.00" });
      const { el } = await mount(api);
      const button = () => foot(el, "[data-choice=refund]");
      await vi.waitFor(() => expect(text(button())).toBe("Refund €4.00"));
      pastEarlyPress();
      await userEvent.click(page.elementLocator(button()!));
      await vi.waitFor(() => expect(bottom(el)).not.toBe(""));
      await vi.waitFor(() => expect(text(button())).toBe("Refund €1.00"));
      if (code === "bill.refund_confirmed")
        expect(bottom(el)).toBe("SumUp confirmed the refund of €3.00.");
      expect(text(inUnderWay(el, "[data-back]"))).toContain("€5.00");
    },
  );

  it("opens straight onto what is left to do, titled Money back under way", async () => {
    const api = withView({ underWay: UNDER_WAY });
    const { el } = await mount(api);

    expect(heading(el)).toBe(t("give_back.under_way"));
    expect(choice(el, "goodwill")).toBeNull();
    const view = underWay(el)!;
    expect(view.correction).toBe(UNDER_WAY);
    expect(view.saleId).toBe("sale-1");
    await vi.waitFor(() => expect(text(foot(el, "[data-choice=refund]"))).toBe("Refund €4.00"));
  });

  describe("the title once the under-way view has ended", () => {
    /** Opens on `correction`, presses `choice`, which the box answers by ending it as `state`. */
    async function ended(
      state: InvoiceCorrectionView["state"],
      choice: string,
      correction: InvoiceCorrectionView = ALL_BACK,
    ) {
      const api = withView({ underWay: correction });
      const answer = { ...correction, state };
      api.fileInvoiceCorrection.mockResolvedValue(answer);
      api.closeInvoiceCorrection.mockResolvedValue(answer);
      const { el } = await mount(api);
      await vi.waitFor(() => expect(inUnderWay(el, `[data-choice=${choice}]`)).not.toBeNull());
      expect(heading(el)).toBe("Refund under way");
      expect(underWayMark(el)).toBeNull();
      inUnderWay(el, `[data-choice=${choice}]`)!.click();
      await vi.waitFor(() =>
        expect(foot(el, "[data-find-bill]")).toMatchObject({ disabled: false }),
      );
      await el.updateComplete;
      return el;
    }

    it("says Refunded, under the done screen's mark, once all the money is back and filed", async () => {
      const el = await ended("filed", "finish");
      expect(heading(el)).toBe("Refunded");
      expect(underWayMark(el)).not.toBeNull();
    });

    it("says Partly refunded, with no mark, when Stop here files part of the money", async () => {
      const el = await ended("filed", "stop", UNDER_WAY);
      expect(heading(el)).toBe("Partly refunded");
      expect(underWayMark(el)).toBeNull();
      expect(text(inUnderWay(el, "[data-outcome]"))).toBe("€2.00 refunded");
    });

    it("draws the filed result like the done screen: its mark's size, spaced lines, and Back to the receipt in the foot", async () => {
      const el = await ended("filed", "finish");
      expect(underWayMark(el)!.getBoundingClientRect()).toMatchObject({ width: 56, height: 56 });
      const lines = inUnderWay(el, '[data-outcome] [slot="breakdown"]')!;
      expect(parseFloat(getComputedStyle(lines).rowGap)).toBeGreaterThan(0);
      expect(text(foot(el, "[data-close]"))).toBe("Back to the receipt");
      expect(inUnderWay(el, "wt-button")).toBeNull();
    });

    it("titles a refund Check again reads filed at once, its Back to the receipt waiting for the card's answer", async () => {
      const api = withView({ underWay: { ...UNDER_WAY, pending: "4.00", left: "0.00" } });
      api.getRefundableTenders.mockResolvedValue([WAITING_TENDER]);
      api.getInvoiceCorrection.mockResolvedValue({ ...ALL_BACK, state: "filed" });
      const card = deferred<ReturnType<typeof refundAnswer>>();
      api.retryTenderRefund.mockImplementationOnce(() => card.promise);
      const { el } = await mount(api);
      const dialog = root(el).querySelector("wt-dialog")!;
      const close = vi.spyOn(dialog, "requestClose").mockResolvedValue(true);
      const done = () => foot(el, "[data-close]") as HTMLElementTagNameMap["wt-button"] | null;
      const findBill = () => foot(el, "[data-find-bill]");

      inUnderWay(el, "[data-choice=check]")!.click();
      await vi.waitFor(() => expect(api.retryTenderRefund).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(findBill()).not.toBeNull());
      await el.updateComplete;
      expect(dialog.dismissible).toBe(false);
      expect(heading(el)).toBe("Refunded");
      expect(underWayMark(el)).not.toBeNull();
      expect(done()).toMatchObject({ loading: true, disabled: true });
      expect(findBill()).toMatchObject({ disabled: true });

      card.resolve(refundAnswer({ state: "completed", appliedAmount: "4.00" }));
      await vi.waitFor(() => expect(done()).toMatchObject({ loading: false, disabled: false }));
      expect(findBill()).toMatchObject({ disabled: false });
      await el.updateComplete;
      expect(heading(el)).toBe("Refunded");
      expect(underWayMark(el)).not.toBeNull();
      expect(dialog.dismissible).toBe(true);
      await userEvent.click(page.elementLocator(done()!));
      expect(close).toHaveBeenCalledExactlyOnceWith("cancel");
    });

    it("says Partly refunded, with no mark, when it closes without recording", async () => {
      const el = await ended("closed", "finish", {
        ...UNDER_WAY,
        fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
      });
      expect(heading(el)).toBe("Partly refunded");
      expect(underWayMark(el)).toBeNull();
    });

    it("says Refund cancelled, with no mark, when it is cancelled", async () => {
      const el = await ended("discarded", "cancel", {
        ...UNDER_WAY,
        moneyBack: "0.00",
        left: "6.00",
        fileNow: null,
      });
      expect(heading(el)).toBe("Refund cancelled");
      expect(underWayMark(el)).toBeNull();
    });
  });

  describe("keeps what a step answered once the window draws again", () => {
    /** Waits for `call`, then for the window to have drawn the step's end. */
    async function settled(el: TillGiveBackDialog, call: ReturnType<typeof vi.fn>) {
      await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(root(el).querySelector("wt-dialog")!.dismissible).toBe(true));
      await el.updateComplete;
      await underWay(el)!.updateComplete;
    }

    it("the last cash given back", async () => {
      const api = withView({ underWay: UNDER_WAY });
      api.giveInvoiceCorrectionCash.mockResolvedValueOnce({
        correction: { ...ALL_BACK, state: "filed" },
        refunds: [],
        replayed: false,
      });
      const { el } = await mount(api);
      el.corrections = new InvoiceCorrectionSession(SCOPE, api);
      await vi.waitFor(() => expect(foot(el, "[data-choice=refund]")).not.toBeNull());

      pastEarlyPress();
      await userEvent.click(page.elementLocator(foot(el, "[data-choice=refund]")!));
      await settled(el, api.giveInvoiceCorrectionCash);

      expect(text(inUnderWay(el, "[data-outcome]"))).toBe(
        "€6.00 refunded Give the customer €4.00 in cash.",
      );
    });

    it("Finish", async () => {
      const api = withView({ underWay: { ...ALL_BACK } });
      api.fileInvoiceCorrection.mockResolvedValueOnce({
        ...ALL_BACK,
        state: "filed",
        correctiveSaleId: "corrective-1",
        corrective: sentCorrective({ medium: "a4" }),
      });
      const { el } = await mount(api);
      await vi.waitFor(() => expect(inUnderWay(el, "[data-choice=finish]")).not.toBeNull());

      pastEarlyPress();
      await userEvent.click(page.elementLocator(inUnderWay(el, "[data-choice=finish]")!));
      await settled(el, api.fileInvoiceCorrection);

      const result = inUnderWay(el, "[data-outcome]")!;
      expect(text(result)).toContain("€6.00 refunded");
      expect([...result.querySelectorAll("p")].map((line) => text(line))).toEqual([
        "Invoice correction R/7",
        "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
      ]);
      expect(inUnderWay(el, "[data-choice=finish]")).toBeNull();
    });

    it("what is back, read again after a card refund", async () => {
      const api = withView({ underWay: UNDER_WAY });
      api.getRefundableTenders.mockResolvedValue([
        { ...WAITING_TENDER, appliedRemaining: "10.00", pendingRefundId: null },
      ]);
      const given = refundAnswer({ state: "completed", appliedAmount: "4.00" });
      api.refundTransaction.mockResolvedValueOnce(given);
      api.getInvoiceCorrection.mockResolvedValue({ ...ALL_BACK, legs: [given] });
      const { el } = await mount(api);
      await vi.waitFor(() =>
        expect(inUnderWay(el, "[data-way]:not([data-way=cash])")).not.toBeNull(),
      );

      pastEarlyPress();
      await userEvent.click(
        page.elementLocator(inUnderWay(el, "[data-way]:not([data-way=cash])")!),
      );
      await userEvent.click(page.elementLocator(foot(el, "[data-choice=refund]")!));
      await settled(el, api.getInvoiceCorrection);

      expect(text(inUnderWay(el, "[data-left]"))).toBe(
        t("give_back.uw_left").replace("{amount}", "€0.00"),
      );
      expect(inUnderWay(el, "[data-unread]")).toBeNull();
    });
  });

  it("opens on the choice when what this till saved cannot be read", async () => {
    localStorage.setItem(
      `waitron.tender-refund:${JSON.stringify([SCOPE.deviceId, SCOPE.personId])}:${JSON.stringify(["give-back", "sale-1"])}`,
      "{not json",
    );
    const { el } = await mount();
    expect(choice(el, "goodwill")).not.toBeNull();
    expect(root(el).querySelector("[data-send-again]")).toBeNull();
  });
});

describe("pressing Give back", () => {
  /** Goodwill of €5.00 in cash, its preview answered, not pressed yet. */
  async function ready(api = fakeGiveBackApi()) {
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));
    return { el, api };
  }

  it("gives back once when it is pressed twice before the window shows it busy", async () => {
    const { el, api } = await ready();
    submit(el).click();
    submit(el).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    expect(api.giveBack).toHaveBeenCalledOnce();
  });

  it("advances on Enter in the amount without sending", async () => {
    const { el, api } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await type(el, "5");
    amountField(el)
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await vi.waitFor(() => expect(submit(el)).not.toBeNull());
    expect(api.giveBack).not.toHaveBeenCalled();
  });

  it("gives nothing back when the window is taken away while the preview is asked again", async () => {
    const api = fakeGiveBackApi();
    let release!: () => void;
    const { el } = await mount(api);
    await choose(el, "goodwill");
    await reason(el, "complaint");
    api.previewGiveBack.mockImplementation(
      (_saleId: string, request: GiveBackRequest) =>
        new Promise((resolve) => (release = () => resolve(previewFor(request)))),
    );
    await type(el, "5");
    await openRefundMethod(el);
    submit(el).click();
    await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalledTimes(2));
    el.remove();
    release();
    // Give back stops showing busy once the press has ended, or the window has left the form.
    await vi.waitFor(() =>
      expect(
        root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")?.loading,
      ).not.toBe(true),
    );
    expect(api.giveBack).not.toHaveBeenCalled();
  });
});

describe("layout and focus", () => {
  function focused(): Element | null {
    let found = document.activeElement;
    while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
    return found;
  }

  it("opens with focus on the first choice, and a dish's form on its first dish", async () => {
    const { el } = await mount();
    await vi.waitFor(() =>
      expect(
        choice(el, "dishes")!.contains(focused()) ||
          choice(el, "dishes")!.shadowRoot!.contains(focused()),
      ).toBe(true),
    );
    await choose(el, "dishes");
    await vi.waitFor(() =>
      expect(dish(el, "croquetas")!.shadowRoot!.contains(focused())).toBe(true),
    );
  });

  it("opens a press whose answer was lost with focus on Send again", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      new GiveBackSession(SCOPE, api).submit("sale-1", {
        request: { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" },
        reasonId: "complaint",
        note: null,
        refundsSeen: [],
        expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
      }),
    ).rejects.toThrow();
    const { el } = await mount(api);
    const again = root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-send-again]")!;
    await vi.waitFor(() =>
      expect(again.contains(focused()) || again.shadowRoot!.contains(focused())).toBe(true),
    );
  });

  it("opens on Check again when a waiting card refund holds every choice", async () => {
    const reason = { code: "invoice_correction.refund_pending" };
    const { el } = await mount(
      withView({
        ways: [{ ...CARD, pending: true, reason: { code: "tender.refund_in_progress" } }],
        choices: {
          dishes: { available: false, reason },
          goodwill: { available: false, reason },
          extra: { available: false, reason },
        },
      }),
    );
    const check = foot(el, "[data-check-pending]")!;
    await vi.waitFor(() => expect(check.shadowRoot!.contains(focused())).toBe(true));
  });

  it("opens a refund under way on its first choice, also when a card refund's answer was lost", async () => {
    const api = withView({ underWay: UNDER_WAY });
    api.refundTransaction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      refundsOn(api).submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "4.00",
        tipAmount: "0.00",
        reason: "Complaint",
      }),
    ).rejects.toThrow();
    const { el } = await mount(api);
    const check = inUnderWay(el, "[data-choice=check]")!;
    await vi.waitFor(() => expect(foot(el, "[data-send-again]")).not.toBeNull());
    await vi.waitFor(() => expect(check.shadowRoot!.contains(focused())).toBe(true));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(check.shadowRoot!.contains(focused())).toBe(true);
  });

  it("puts each dish on a row of its own, however wide the window", async () => {
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 800);
    try {
      const { el } = await mount();
      await choose(el, "dishes");
      const [first, second] = [dish(el, "croquetas"), dish(el, "paella")].map((node) =>
        node!.getBoundingClientRect(),
      );
      expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);
      expect(second!.left).toBe(first!.left);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  });

  it("keeps the Refund window the same width when a dish is ticked on a phone", async () => {
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const { el } = await mount();
      await choose(el, "dishes");
      await reason(el, "complaint");
      const window = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      const widthBefore = window.getBoundingClientRect().width;

      await tick(el, "croquetas");
      await openRefundMethod(el);
      await vi.waitFor(() => expect(submit(el).variant).toBe("primary"));

      expect(window.getBoundingClientRect().width).toBe(widthBefore);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  });
});

describe("till-give-back-dialog: the amount on the till keypad", () => {
  async function pressPad(el: TillGiveBackDialog, keys: string) {
    for (const key of keys) {
      root(el)
        .querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
        .click();
      await el.updateComplete;
    }
  }

  it("types the amount on the keypad under the field, with the device keyboard shut", async () => {
    const { el, api } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await amountField(el).updateComplete;
    expect(amountField(el).shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    expect(amountField(el).label).toBe("Refund");
    expect(amountField(el).hasAttribute("hide-label")).toBe(false);
    expect(root(el).querySelector(".refund-amount")).toBeNull();
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(amountField(el).compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await pressPad(el, "2.5");
    expect(amountField(el).value).toBe("2.5");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(api.previewGiveBack).toHaveBeenCalled());
    expect(api.previewGiveBack.mock.lastCall![1]).toMatchObject({
      purpose: "goodwill",
      amount: "2.50",
    });
  });

  it("marks an amount over what is left on the first press, and Next does nothing", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await pressPad(el, "47.01");
    expect(nextButton(el).disabled).toBe(false);
    expect(nextButton(el).variant).toBe("primary");
    expect(amountField(el).error).toBe("");
    nextButton(el).click();
    await el.updateComplete;
    await vi.waitFor(() => expect(root(el).activeElement).toBe(amountField(el)));
    expect(amountField(el).error).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", "€47.00"),
    );
    expect(nextButton(el).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(root(el).querySelector("[data-how]")).toBeNull();
  });

  async function backspace(el: TillGiveBackDialog) {
    root(el)
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!
      .click();
    await el.updateComplete;
  }

  it.each([
    [1024, 768],
    [390, 844],
  ])("at %i × %i draws the keypad directly under the field, at its width", async (w, h) => {
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(w, h);
    try {
      const { el } = await mount();
      await choose(el, "goodwill");
      await amountField(el).updateComplete;
      const field = amountField(el).getBoundingClientRect();
      const pad = root(el).querySelector("till-numeric-pad")!.getBoundingClientRect();
      expect(pad.width).toBeGreaterThan(0);
      expect(Math.abs(field.left - pad.left)).toBeLessThan(1);
      expect(Math.abs(field.width - pad.width)).toBeLessThan(1);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  });

  it.each([
    [1024, 768, 366],
    [390, 844, 358],
  ])(
    "at %i × %i lines Why, its box, the field, the keypad and the limit up in one column %i px wide",
    async (w, h, width) => {
      const previous = { width: innerWidth, height: innerHeight };
      await page.viewport(w, h);
      try {
        const { el } = await mount();
        await choose(el, "goodwill");
        await reason(el, "complaint");
        await amountField(el).updateComplete;
        const edges = [
          root(el).querySelector("wt-combobox[name=reason]")!,
          amountField(el),
          root(el).querySelector("till-numeric-pad")!,
          root(el).querySelector("[data-up-to]")!,
        ].map((node) => node.getBoundingClientRect());
        for (const edge of edges) expect(edge.left).toBeCloseTo(edges[1]!.left, 0);
        for (const edge of edges.slice(0, 3)) expect(edge.width).toBeCloseTo(width, 0);
        expect(edges[3]!.right).toBeLessThanOrEqual(edges[1]!.right + 0.5);
      } finally {
        await page.viewport(previous.width, previous.height);
      }
    },
  );

  it("opens the amount quiet, marks it on pressing after clearing, and Next does nothing", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    expect(amountField(el).error).toBe("");
    await pressPad(el, "5");
    await backspace(el);
    expect(amountField(el).value).toBe("");
    nextButton(el).click();
    await el.updateComplete;
    expect(amountField(el).error).toBe(EMPTY_REQUIRED);
    expect(nextButton(el).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(root(el).querySelector("[data-how]")).toBeNull();
  });

  it("names no amount on Next while the amount is refused, and names it again once it is not", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await pressPad(el, "47.01");
    expect(text(nextButton(el))).toBe("Next");
    const keys = root(el).querySelector("till-numeric-pad")!;
    await measured();
    const top = keys.getBoundingClientRect().top;
    nextButton(el).click();
    await el.updateComplete;
    expect(amountField(el).error).not.toBe("");
    expect(text(nextButton(el))).toBe("Next");
    await measured();
    expect(keys.getBoundingClientRect().top).toBe(top);
    await backspace(el);
    expect(amountField(el).error).toBe("");
    expect(text(nextButton(el))).toBe("Next · €47.00");
  });

  it("hides how much can be given back while the amount's error says it", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await pressPad(el, "47.01");
    nextButton(el).click();
    await el.updateComplete;
    expect(amountField(el).error).not.toBe("");
    expect(root(el).querySelector("[data-up-to]")).toBeNull();
    await backspace(el);
    expect(text(root(el).querySelector("[data-up-to]"))).toBe("Refund up to €47.00.");
  });

  it("replaces the picked dishes' total with the first key", async () => {
    const { el } = await mount();
    await choose(el, "dishes");
    await tick(el, "croquetas");
    expect(amountField(el).value).toBe("8.00");
    await pressPad(el, "5.5");
    expect(amountField(el).value).toBe("5.5");
  });

  it("replaces the extra left with the first key", async () => {
    const { el } = await mount();
    await choose(el, "extra");
    expect(amountField(el).value).toBe("3.00");
    await pressPad(el, "2");
    expect(amountField(el).value).toBe("2");
  });

  it("goes on to the way back on the keypad's Enter", async () => {
    const { el } = await mount();
    await choose(el, "goodwill");
    await reason(el, "complaint");
    await pressPad(el, "5");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(root(el).querySelector("[data-how]")).not.toBeNull();
  });
});

describe("the Refund button drawn where Next was", () => {
  it("gives nothing back on a second quick press, and gives it back once on a later one", async () => {
    const { el, api } = await mount();
    await choose(el, "goodwill");
    await type(el, "5.00");
    await reason(el, "complaint");
    holdPressClock();
    await userEvent.click(nextButton(el));
    await vi.waitFor(() => expect(submit(el).disabled).toBe(false));
    await userEvent.click(submit(el));
    expect(api.giveBack).not.toHaveBeenCalled();

    pastEarlyPress();
    await userEvent.click(submit(el));
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(1));
  });
});

describe("reopened after the answer to a refund's last part was lost", () => {
  const FILED: InvoiceCorrectionView = {
    ...ALL_BACK,
    state: "filed",
    fileNow: null,
  };
  const outcome = (el: TillGiveBackDialog) => text(inUnderWay(el, "[data-outcome]"));
  const cashSaved = () =>
    new InvoiceCorrectionSession(SCOPE, fakeGiveBackApi()).savedCash("correction-1");

  /** Loses the answer to the last €4.00, in cash or on the card, and closes the window; the box
   * ends the refund. */
  async function lostLast(way: "cash" | "card") {
    const api = fakeGiveBackApi({ ...VIEW, underWay: UNDER_WAY });
    if (way === "card")
      api.getRefundableTenders.mockResolvedValue([
        { ...WAITING_TENDER, pendingRefundId: null, appliedRemaining: "4.00" },
      ]);
    const send = way === "cash" ? api.giveInvoiceCorrectionCash : api.refundTransaction;
    send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    if (way === "card") {
      await vi.waitFor(() => expect(inUnderWay(el, "[data-way=card-1]")).not.toBeNull());
      inUnderWay(el, "[data-way=card-1]")!.click();
      await underWay(el)!.updateComplete;
    }
    await vi.waitFor(() => expect(foot(el, "[data-choice=refund]")).not.toBeNull());
    pastEarlyPress();
    foot(el, "[data-choice=refund]")!.click();
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(bottom(el)).not.toBe(""));
    el.remove();
    api.readGiveBack.mockResolvedValue(VIEW);
    api.getInvoiceCorrection.mockResolvedValue(FILED);
    api.giveInvoiceCorrectionCash.mockResolvedValue({
      correction: FILED,
      refunds: [],
      replayed: true,
    });
    api.refundTransaction.mockResolvedValue(
      refundAnswer({ state: "completed", appliedAmount: "4.00" }),
    );
    return api;
  }

  it("after a lost last cash part, says to check that the customer has the cash, once", async () => {
    const api = await lostLast("cash");
    const { el } = await mount(api);
    await vi.waitFor(() =>
      expect(outcome(el)).toBe("€6.00 refunded Check that the customer has their €4.00 in cash."),
    );
    expect(heading(el)).toBe("Refunded");
    const [first, again] = api.giveInvoiceCorrectionCash.mock.calls;
    expect(again).toEqual(first);
    expect(cashSaved()).toBeNull();
    el.remove();

    const { el: next } = await mount(api);
    expect(underWay(next)).toBeNull();
    expect(choice(next, "goodwill")).not.toBeNull();
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledTimes(2);
  });

  it("after a lost card part, says it was refunded and keeps nothing saved", async () => {
    const api = await lostLast("card");
    const { el } = await mount(api);
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
    const [first, again] = api.refundTransaction.mock.calls;
    expect(again).toEqual(first);
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(refundsOn(api).read("sale-1")).toBeNull();
  });

  it("after a card part the card company had not answered, reads its answer and sends nothing", async () => {
    const api = await lostLast("card");
    const waiting = refundAnswer({ appliedAmount: "4.00" });
    api.refundTransaction.mockResolvedValueOnce(waiting);
    await refundsOn(api).retry("sale-1");
    expect(refundsOn(api).read("sale-1")?.refundId).toBe("refund-1");
    api.getTenderRefund.mockResolvedValue({ ...waiting, state: "completed" });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
    expect(api.getTenderRefund).toHaveBeenCalledOnce();
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
    expect(refundsOn(api).read("sale-1")).toBeNull();
  });

  it("sends nothing by itself while the refund is still open", async () => {
    const api = await lostLast("cash");
    api.getInvoiceCorrection.mockResolvedValue(UNDER_WAY);
    const { el } = await mount(api);
    expect(choice(el, "goodwill")).not.toBeNull();
    el.remove();

    api.readGiveBack.mockResolvedValue({ ...VIEW, underWay: UNDER_WAY });
    const { el: open } = await mount(api);
    await vi.waitFor(() => expect(foot(open, "[data-choice=refund]")).not.toBeNull());
    expect(text(foot(open, "[data-choice=refund]"))).toBe("Refund €4.00");
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
    expect(cashSaved()).not.toBeNull();
  });

  it("neither reads nor sends by itself a card part the card company had not answered while the refund is still open", async () => {
    const api = await lostLast("card");
    api.refundTransaction.mockResolvedValueOnce(refundAnswer({ appliedAmount: "4.00" }));
    await refundsOn(api).retry("sale-1");
    api.readGiveBack.mockResolvedValue({ ...VIEW, underWay: UNDER_WAY });
    api.getInvoiceCorrection.mockResolvedValue(UNDER_WAY);
    const reads = api.getInvoiceCorrection.mock.calls.length;
    const { el } = await mount(api);
    await vi.waitFor(() => expect(inUnderWay(el, "[data-choice=check]")).not.toBeNull());
    expect(api.getTenderRefund).not.toHaveBeenCalled();
    expect(api.retryTenderRefund).not.toHaveBeenCalled();
    expect(api.refundTransaction).toHaveBeenCalledTimes(2);
    expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(reads);
    expect(refundsOn(api).read("sale-1")?.refundId).toBe("refund-1");
  });

  /** A lost card part of €1.00 saved beside the lost cash part. */
  async function lostBoth() {
    const api = await lostLast("cash");
    api.refundTransaction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      refundsOn(api).submit("sale-1", {
        tenderId: "card-1",
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Complaint",
        invoiceCorrectionId: "correction-1",
      }),
    ).rejects.toThrow();
    api.refundTransaction.mockResolvedValue(
      refundAnswer({ state: "completed", appliedAmount: "1.00" }),
    );
    return api;
  }

  it("says to check that the customer has the cash though a lost card part gets no answer again, and keeps the card part", async () => {
    const api = await lostBoth();
    api.refundTransaction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await vi.waitFor(() =>
      expect(outcome(el)).toContain("Check that the customer has their €4.00 in cash."),
    );
    await vi.waitFor(() => expect(api.refundTransaction).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(root(el).querySelector("wt-dialog")!.dismissible).toBe(true));
    expect(outcome(el)).toContain("Check that the customer has their €4.00 in cash.");
    expect(cashSaved()).toBeNull();
    expect(refundsOn(api).read("sale-1")).not.toBeNull();
  });

  it("says to check that the customer has the cash when a lost card part is answered too", async () => {
    const api = await lostBoth();
    const { el } = await mount(api);
    await vi.waitFor(() => expect(refundsOn(api).read("sale-1")).toBeNull());
    await vi.waitFor(() =>
      expect(outcome(el)).toContain("Check that the customer has their €4.00 in cash."),
    );
    expect(cashSaved()).toBeNull();
  });

  /** The screen of a refund that has ended while what became of `parts` is not known. */
  function expectLost(el: TillGiveBackDialog, parts: string, line: string, sending = false) {
    expect(heading(el)).toBe("Refund");
    expect(text(underWay(el)!.shadowRoot!.querySelector("[data-under-way]"))).toBe(parts);
    expect(inUnderWay(el, "[data-lost]")).not.toBeNull();
    expect(bottom(el)).toBe(line);
    const buttons = [...root(el).querySelectorAll("wt-foot-button-bar wt-button")];
    expect(buttons.map(text)).toEqual(["Send again", "Close"]);
    expect(buttons[0]).toMatchObject({ variant: "primary", loading: sending });
  }
  async function sendAgain(el: TillGiveBackDialog) {
    await vi.waitFor(() =>
      expect(foot(el, "[data-send-again]")).toMatchObject({ loading: false, disabled: false }),
    );
    pastEarlyPress();
    foot(el, "[data-send-again]")!.click();
  }

  it.each([
    ["cash", "€4.00 Cash"],
    ["card", "€4.00 Card ending 4242"],
  ] as const)(
    "draws a %s part the box still does not answer for as any lost answer",
    async (way, parts) => {
      const api = await lostLast(way);
      const send = way === "cash" ? api.giveInvoiceCorrectionCash : api.refundTransaction;
      let refuse!: (error: Error) => void;
      send.mockReturnValueOnce(new Promise<never>((_, reject) => (refuse = reject)));
      const { el } = await mount(api);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expectLost(el, parts, "", true));

      refuse(new TypeError("Failed to fetch"));
      await vi.waitFor(() => expectLost(el, parts, t("give_back.lost")));
    },
  );

  it("names a lost card part Card alone when the card's digits are not known", async () => {
    const api = await lostLast("card");
    api.getRefundableTenders.mockResolvedValue([]);
    api.refundTransaction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await vi.waitFor(() => expectLost(el, "€4.00 Card", t("give_back.lost")));
  });

  it("shows a lost cash part, then a lost card part, while neither is answered", async () => {
    const api = await lostBoth();
    api.getRefundableTenders.mockResolvedValue([WAITING_TENDER]);
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await vi.waitFor(() => expectLost(el, "€4.00 Cash€1.00 Card ending 4242", t("give_back.lost")));
  });

  it("says why the box refused a repeated part it may have paid, and keeps it to send again", async () => {
    const api = await lostLast("cash");
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
      code: "service_zone.not_allowed",
      status: 403,
    });
    const { el } = await mount(api);
    await vi.waitFor(() =>
      expectLost(el, "€4.00 Cash", codeMessage("service_zone.not_allowed", "en")),
    );
    expect(cashSaved()).not.toBeNull();
  });

  it("Send again settles a card part the box never had", async () => {
    const api = await lostLast("card");
    api.refundTransaction
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue({ code: "tender.refund_unavailable", status: 409 });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
    await sendAgain(el);
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
    const [first, ...again] = api.refundTransaction.mock.calls;
    expect(again).toEqual([first, first]);
    expect(refundsOn(api).read("sale-1")).toBeNull();
  });

  it("shows how the refund ended once its last saved part is answered, though it cannot be read again", async () => {
    const api = await lostLast("card");
    const waiting = refundAnswer({ appliedAmount: "4.00" });
    api.refundTransaction.mockResolvedValueOnce(waiting);
    await refundsOn(api).retry("sale-1");
    api.getTenderRefund.mockImplementation(async () => {
      api.getInvoiceCorrection.mockRejectedValue(new TypeError("Failed to fetch"));
      return { ...waiting, state: "completed" };
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
    expect(refundsOn(api).read("sale-1")).toBeNull();
  });

  it.each(["no answer", "a cancelled PIN prompt"])(
    "offers only Send again and Close for an ended refund after %s",
    async (after) => {
      const api = await lostLast("cash");
      // Ended on another till with €4.00 not refunded.
      api.getInvoiceCorrection.mockResolvedValue({ ...UNDER_WAY, state: "filed", fileNow: null });
      api.getRefundableTenders.mockResolvedValue([
        { ...WAITING_TENDER, pendingRefundId: null, manual: true },
      ]);
      api.giveInvoiceCorrectionCash.mockRejectedValueOnce(
        after === "no answer"
          ? new TypeError("Failed to fetch")
          : { code: "authorization.not_permitted", permission: "sale.refund", status: 403 },
      );
      const { el } = await mount(api);
      el.capabilities = ["take-cash", "hand-keyed-card-payment"];
      if (after === "no answer")
        await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
      else {
        const prompt = () => inUnderWay(el, "till-supervisor-override-dialog");
        await vi.waitFor(() => expect(prompt()).not.toBeNull());
        prompt()!.dispatchEvent(new CustomEvent("override-cancel"));
      }
      await el.updateComplete;
      await underWay(el)!.updateComplete;
      expectLost(el, "€4.00 Cash", t("give_back.lost"));
    },
  );

  it("draws a lost card part as any lost answer once its PIN prompt is cancelled", async () => {
    const api = await lostLast("card");
    api.refundTransaction.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      permission: "sale.refund",
      status: 403,
    });
    const { el } = await mount(api);
    const prompt = () => inUnderWay(el, "till-supervisor-override-dialog");
    await vi.waitFor(() => expect(prompt()).not.toBeNull());
    expect(bottom(el)).toBe("");
    prompt()!.dispatchEvent(new CustomEvent("override-cancel"));
    await vi.waitFor(() => expectLost(el, "€4.00 Card ending 4242", t("give_back.lost")));
    expect(refundsOn(api).read("sale-1")).not.toBeNull();
  });

  it("shows a later refund still under way, not the ended one, and sends nothing", async () => {
    const api = await lostLast("cash");
    api.readGiveBack.mockResolvedValue({
      ...VIEW,
      underWay: { ...UNDER_WAY, id: "correction-2", moneyBack: "1.00", left: "5.00" },
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(inUnderWay(el, "[data-back]")).not.toBeNull());
    expect(text(inUnderWay(el, "[data-back]"))).toBe("€1.00 refunded so far, of €6.00.");
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
    expect(cashSaved()).not.toBeNull();
  });

  it("keeps the press while the box does not answer, and Send again settles it", async () => {
    const api = await lostLast("cash");
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
    expect(cashSaved()).not.toBeNull();

    await sendAgain(el);
    await vi.waitFor(() =>
      expect(outcome(el)).toContain("Check that the customer has their €4.00 in cash."),
    );
    expect(cashSaved()).toBeNull();
  });

  it("says nothing of cash the box refuses to have paid, and forgets the press", async () => {
    const api = await lostLast("cash");
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
      code: "invoice_correction.not_open",
      status: 409,
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
    expect(cashSaved()).toBeNull();
  });

  it.each(["invoice_correction.not_open", "tender.refund_unavailable"])(
    "keeps nothing of a card part the box never had and refuses with %s",
    async (code) => {
      const api = await lostLast("card");
      api.refundTransaction.mockRejectedValueOnce({ code, status: 409 });
      const { el } = await mount(api);
      await vi.waitFor(() => expect(outcome(el)).toBe("€6.00 refunded"));
      expect(refundsOn(api).read("sale-1")).toBeNull();
    },
  );

  it.each(["refused", "failed"])(
    "says what was refunded and what SumUp already returned when the lost card part is %s",
    async (answered) => {
      const api = await lostLast("card");
      api.getInvoiceCorrection.mockResolvedValue({
        ...UNDER_WAY,
        state: "filed",
        fileNow: null,
        returned: "4.00",
      });
      if (answered === "refused")
        api.refundTransaction.mockRejectedValueOnce({
          code: "invoice_correction.not_open",
          status: 409,
        });
      else
        api.refundTransaction.mockResolvedValueOnce(
          refundAnswer({ state: "failed", appliedAmount: "4.00", returned: "4.00" }),
        );
      const { el } = await mount(api);
      await vi.waitFor(() =>
        expect(outcome(el)).toBe("€2.00 refunded SumUp shows €4.00 already refunded."),
      );
      expect(heading(el)).toBe("Partly refunded");
      expect(bottom(el)).toBe("");
    },
  );

  it("draws a lost cash part as any lost answer when the approvers' list gets no answer", async () => {
    const api = await lostLast("cash");
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      permission: "sale.refund",
      status: 403,
    });
    api.listApprovers.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await vi.waitFor(() => expect(api.listApprovers).toHaveBeenCalledOnce());
    await vi.waitFor(() => expectLost(el, "€4.00 Cash", t("give_back.lost")));
    expect(cashSaved()).not.toBeNull();
  });

  it.each(["cash", "card"] as const)(
    "asks in place for the PIN a repeated %s part needs",
    async (way) => {
      const api = await lostLast(way);
      const send = way === "cash" ? api.giveInvoiceCorrectionCash : api.refundTransaction;
      send.mockRejectedValueOnce({
        code: "authorization.not_permitted",
        permission: "sale.refund",
        status: 403,
      });
      const { el } = await mount(api);
      await vi.waitFor(() =>
        expect(inUnderWay(el, "till-supervisor-override-dialog")).not.toBeNull(),
      );
      const pin = { personId: "boss", pin: "1234" };
      inUnderWay(el, "till-supervisor-override-dialog")!.dispatchEvent(
        new CustomEvent("override-confirm", { detail: pin }),
      );
      await vi.waitFor(() => expect(outcome(el)).toContain("€6.00 refunded"));
      expect(send.mock.calls[2]![1]).toEqual({ ...send.mock.calls[0]![1], override: pin });
    },
  );

  it("offers to read again when the ended refund cannot be read, and opens on the choices when that is refused", async () => {
    const api = await lostLast("cash");
    api.getInvoiceCorrection.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    const retry = root(el).querySelector<HTMLElement>("[data-first-read-retry]")!;
    api.getInvoiceCorrection.mockRejectedValueOnce({
      code: "service_zone.not_allowed",
      status: 403,
    });
    retry.click();
    await vi.waitFor(() => expect(choice(el, "goodwill")).not.toBeNull());
    expect(api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce();
    expect(cashSaved()).not.toBeNull();
  });

  it("skips recovery only for a cancelled collection, ignoring obsolete dish selections", async () => {
    const api = await lostLast("cash");
    const reads = api.getInvoiceCorrection.mock.calls.length;
    await mount(api, undefined, "collection-7");
    expect(api.getInvoiceCorrection).toHaveBeenCalledTimes(reads);
    api.giveInvoiceCorrectionCash.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
      api,
      session: new GiveBackSession(SCOPE, api),
      corrections: new InvoiceCorrectionSession(SCOPE, api),
      refunds: refundsOn(api),
      saleId: "sale-1",
      ...{ fill: { cancellationIds: ["cancel-1"], reasonId: "complaint" } },
    });
    await vi.waitFor(() => expect(bottom(el)).toBe(t("give_back.lost")));
  });
});
