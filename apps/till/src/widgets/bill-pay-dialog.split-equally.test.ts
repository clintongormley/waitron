import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import type { WtShareList, WtStepper, WtTopBar } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./bill-pay-dialog.js";
import { splitAmong } from "../../test/bill-pay-app.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TillSplitEqually } from "./split-equally.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const balanceOf = (over: Partial<BillBalance> = {}): BillBalance => ({
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "73.30",
  received: "0.00",
  reserved: "0.00",
  outstanding: "73.30",
  tips: "0.00",
  payments: [],
  ...over,
});

/** A table's Pay on a till, opened on Whole bill. */
const mount = (over: Partial<TillBillPayDialog> = {}) =>
  mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    way: "whole",
    billName: "Bill 1",
    tableName: "Table 4",
    cardReader: "simulator",
    takesManualCard: true,
    balance: balanceOf(),
    lines: [],
    ...over,
  }).then(({ el }) => el);

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const money = (amount: string) => formatMoney(amount, currentLocale());
const SENDS_ELSEWHERE = /Check card payments|dashboard/i;
const screen = (el: TillBillPayDialog) =>
  root(el).querySelector<TillSplitEqually>("till-split-equally");
const stepper = (el: TillBillPayDialog) =>
  screen(el)!.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
const question = (el: TillBillPayDialog) =>
  screen(el)!.shadowRoot!.querySelector("[data-split-question]")!.textContent!.trim();
const payTopBar = (el: TillBillPayDialog) =>
  root(el).querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!;
const peopleField = (el: TillBillPayDialog) => root(el).querySelector('wt-stepper[name="people"]');
const amount = (el: TillBillPayDialog) =>
  root(el).querySelector("[data-quiet-pay-amount]")!.textContent!.trim();

async function settle(el: TillBillPayDialog): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    await screen(el)?.updateComplete;
  }
}

async function choose(el: TillBillPayDialog, way: string): Promise<void> {
  root(el).querySelector<HTMLElement>(`[data-quiet-pay-way="${way}"]`)!.click();
  await settle(el);
}

async function back(bar: WtTopBar, el: TillBillPayDialog): Promise<void> {
  bar.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await settle(el);
}

const startText = (el: TillBillPayDialog) =>
  screen(el)!.shadowRoot!.querySelector("wt-button[data-split-start]")!.textContent!.trim();
const splitBar = (el: TillBillPayDialog) =>
  screen(el)!.shadowRoot!.querySelector<WtTopBar>("wt-top-bar")!;
const backButton = (bar: WtTopBar) =>
  bar.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button");
/** From the share's Pay, Back to Split equally and Back again to the ways. */
async function toWays(el: TillBillPayDialog): Promise<void> {
  await back(payTopBar(el), el);
  await back(splitBar(el), el);
}
/** Next on the Paid screen that follows a guest's share. */
const paidNext = (el: TillBillPayDialog) =>
  root(el)
    .querySelector("till-paid-screen")
    ?.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]");
const shareTile = (el: TillBillPayDialog) =>
  root(el).querySelector<HTMLElement>('[data-quiet-pay-way="share"]')!;

function deepActive(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

function capture<T>(el: TillBillPayDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

describe("till-bill-pay-dialog: Split equally on a table's Pay", () => {
  it("opens the Split equally screen at the table's guest count, and Back returns to the ways", async () => {
    const el = await mount({ receiptGuests: 4 });
    for (const way of ["share", "items", "contribution"]) {
      expect(root(el).querySelector(`[data-quiet-pay-way="${way}"]`)).toHaveProperty("hint", "");
    }
    await choose(el, "share");

    expect(root(el).querySelector("[data-quiet-pay]")).toBeNull();
    expect(stepper(el).value).toBe(4);
    expect(question(el)).toBe(t("split_equally.question"));

    await back(screen(el)!.shadowRoot!.querySelector<WtTopBar>("wt-top-bar")!, el);
    expect(screen(el)).toBeNull();
    expect(
      root(el).querySelector<HTMLElement & { selected: boolean }>('[data-quiet-pay-way="whole"]')!
        .selected,
    ).toBe(true);
    expect(amount(el)).toBe(money("73.30"));
  });

  it("starts at 2 when the table's guest count is under 2", async () => {
    const el = await mount({ receiptGuests: 1 });
    await choose(el, "share");
    expect(stepper(el).value).toBe(2);
  });

  it("on a till after one share, with no record, starts at 2 asking who is still to pay", async () => {
    const el = await mount({
      receiptGuests: 4,
      balance: balanceOf({ received: "24.44", outstanding: "48.86" }),
    });
    await choose(el, "share");

    expect(stepper(el).value).toBe(2);
    expect(question(el)).toBe(t("split_equally.question_left"));
  });

  it("counts a card in progress as money held", async () => {
    const el = await mount({
      receiptGuests: 4,
      balance: balanceOf({ reserved: "24.44", outstanding: "48.86" }),
    });
    await choose(el, "share");

    expect(stepper(el).value).toBe(2);
    expect(question(el)).toBe(t("split_equally.question_left"));
  });

  it("Start shows that guest's share with no typed count, and asks the server for a share among the count", async () => {
    const el = await mount({ receiptGuests: 2 });
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);

    expect(screen(el)).toBeNull();
    expect(amount(el)).toBe(money("24.44"));
    expect(peopleField(el)).toBeNull();
    await expect.poll(() => quotes.at(-1)?.asked.choice).toEqual({ kind: "share", shareOf: 3 });
  });

  it("Back from the share's Pay returns to Split equally with its count kept", async () => {
    const el = await mount({ receiptGuests: 2 });
    await choose(el, "share");
    await splitAmong(el, 5);
    expect(payTopBar(el).backLabel).toBe(t("bill_pay.share_back"));

    await back(payTopBar(el), el);

    expect(stepper(el).value).toBe(5);
  });

  it("Other card machine quotes the same guest count without asking for it again", async () => {
    const el = await mount({ receiptGuests: 2 });
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    root(el).querySelector<HTMLElement>("[data-quiet-pay-manual]")!.click();
    await settle(el);

    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
    expect(peopleField(el)).toBeNull();
    await expect
      .poll(() => quotes.at(-1)?.asked)
      .toMatchObject({
        choice: { kind: "share", shareOf: 3 },
        card: { entry: "manual" },
      });
  });

  it.each([
    ["before the balance is read", null],
    ["while the balance read showed nothing taken", balanceOf()],
  ])(
    "follows a balance with money taken that arrives while it is open, %s",
    async (_when, first) => {
      const el = await mount({ receiptGuests: 4, balance: first });
      const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      el.quoteContext = "table bill";
      await choose(el, "share");

      el.balance = balanceOf({ received: "24.44", outstanding: "48.86" });
      await settle(el);

      expect(stepper(el).value).toBe(2);
      expect(question(el)).toBe(t("split_equally.question_left"));
      expect(startText(el)).toBe(`Start with Guest 1 · ${money("24.43")}`);
      screen(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button[data-split-start]")!.click();
      await settle(el);
      await expect.poll(() => quotes.at(-1)?.asked.choice).toEqual({ kind: "share", shareOf: 2 });
    },
  );

  it("starts at the table's count once a balance with nothing taken arrives after opening", async () => {
    const el = await mount({ receiptGuests: 4, balance: null });
    await choose(el, "share");

    el.balance = balanceOf();
    await settle(el);

    expect(stepper(el).value).toBe(4);
    expect(question(el)).toBe(t("split_equally.question"));
  });

  it("chosen again from another way, starts by the starting rule; tapped again while chosen, keeps its count", async () => {
    const el = await mount({
      receiptGuests: 4,
      balance: balanceOf({ received: "24.44", outstanding: "48.86" }),
    });
    await choose(el, "share");
    await splitAmong(el, 3);

    await toWays(el);
    await choose(el, "whole");
    await choose(el, "share");
    expect(stepper(el).value).toBe(2);

    await splitAmong(el, 3);
    await toWays(el);
    await choose(el, "share");
    expect(stepper(el).value).toBe(3);
  });

  it("on the form after a payment, a share chosen from another way starts by the starting rule", async () => {
    const el = await mount({
      receiptGuests: 4,
      balance: balanceOf({ received: "24.44", outstanding: "48.86" }),
      taken: { change: null },
    });
    const radio = (way: string) =>
      root(el).querySelector<HTMLInputElement>(`input[name="way"][value="${way}"]`)!;
    radio("share").click();
    await settle(el);
    await splitAmong(el, 3);
    expect(radio("share").checked).toBe(true);

    radio("share").click();
    await settle(el);
    expect(stepper(el).value).toBe(3);
    await splitAmong(el, 3);

    radio("whole").click();
    await settle(el);
    radio("share").click();
    await settle(el);
    expect(stepper(el).value).toBe(2);
  });

  it("takes keyboard focus into Split equally, and back to the way or to the share's Pay", async () => {
    const el = await mount({ receiptGuests: 3 });
    shareTile(el).focus();
    await userEvent.keyboard("{Enter}");
    await settle(el);
    await expect.poll(deepActive).toBe(backButton(splitBar(el)));

    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(screen(el)).toBeNull();
    await expect.poll(deepActive).toBe(shareTile(el).shadowRoot!.querySelector("button"));

    await userEvent.keyboard("{Enter}");
    await settle(el);
    await expect.poll(deepActive).toBe(backButton(splitBar(el)));
    screen(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button[data-split-start]")!.click();
    await settle(el);
    await expect.poll(deepActive).toBe(backButton(payTopBar(el)));
  });

  it("takes nothing for a share chosen with no count", async () => {
    const el = await mount({ way: "share" });

    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-manual]")!
        .disabled,
    ).toBe(true);
  });

  it("puts a refusal of the count above the action, and a new Start clears it", async () => {
    const el = await mount({ receiptGuests: 2 });
    await choose(el, "share");
    await splitAmong(el, 3);
    el.refusal = { code: "management.request_invalid", field: "shareOf" };
    await settle(el);

    const actions = () =>
      root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
    expect(actions().error).toBe(codeMessage("management.request_invalid"));

    await back(payTopBar(el), el);
    await splitAmong(el, 2);
    expect(actions().error).toBe("");
  });
});

describe("till-bill-pay-dialog: the share's Pay on a table", () => {
  const rows = (el: TillBillPayDialog) =>
    root(el)
      .querySelector<WtShareList>("[data-quiet-pay] wt-share-list")
      ?.shares.map(({ name, detail, amount, state }) => [name, detail, amount, state]);
  const breakdown = (el: TillBillPayDialog) =>
    root(el).querySelector("[data-quiet-pay-breakdown] span")?.textContent?.trim();
  const payment = (id: string, applied: string, tip = "0.00"): BillPaymentView => ({
    id,
    submissionId: `sub-${id}`,
    kind: "share",
    shareOf: 3,
    method: "card",
    entry: "reader",
    applied,
    tip,
    tendered: null,
    change: null,
    state: "received",
    createdAt: "2026-11-28T20:00:00Z",
    receivedAt: "2026-11-28T20:00:00Z",
    refunds: [],
  });

  /** Answers the latest quote the screen asked for with `applied` and `tip`. */
  async function quoted(el: TillBillPayDialog, quotes: TablePayQuoteRequest[], applied: string) {
    await expect.poll(() => quotes.length).toBeGreaterThan(0);
    const request = quotes.at(-1)!;
    const tip = el.tipsEnabled ? (Number(applied) / 10).toFixed(2) : "0.00";
    const charged = (Number(applied) + Number(tip)).toFixed(2);
    el.checkedQuote = {
      request,
      preview: { kind: "allocated", applied, tip, change: null, charged },
      cash: null,
      refusal: null,
      revisions: {},
    };
    await settle(el);
  }

  /** On a phone, Charge pressed and answered as the app answers it, then Paid's Next. */
  async function chargeThenNext(
    el: TillBillPayDialog,
    quotes: TablePayQuoteRequest[],
    applied: string,
    balance: Partial<BillBalance>,
    taken: TillBillPayDialog["taken"] = { change: null },
  ): Promise<void> {
    await quoted(el, quotes, applied);
    const confirms = capture(el, "bill-pay-confirm");
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await settle(el);
    expect(confirms).toHaveLength(1);
    el.busy = true;
    await settle(el);
    el.busy = false;
    el.balance = balanceOf(balance);
    el.taken = taken;
    await settle(el);
    if (taken?.pending && el.checkPending) {
      const paid = root(el).querySelector("till-paid-screen")!;
      expect(
        paid.shadowRoot!.querySelector(".large-success-mark")?.checkVisibility() ?? false,
      ).toBe(false);
      expect(paid.querySelectorAll("[data-check-pending]")).toHaveLength(1);
    }
    const asked = quotes.length;
    paidNext(el)!.click();
    await settle(el);
    await expect.poll(() => quotes.length).toBeGreaterThan(asked);
  }

  const onPhone = () =>
    mount({
      receiptGuests: 3,
      handheld: true,
      takesReaderCard: true,
      cardReader: "stripe_terminal",
      fixedReader: { name: "Reader 1" },
    });

  it("is that guest's screen: title, the share and tip, every share by state, and no ways", async () => {
    const el = await mount({ receiptGuests: 3, tipsEnabled: true });
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    await quoted(el, quotes, "24.44");

    expect([payTopBar(el).heading, payTopBar(el).subtitle]).toEqual(["Guest 1 of 3", "Bill 1"]);
    expect(amount(el)).toBe(money("26.88"));
    expect(breakdown(el)).toBeUndefined();
    expect(root(el).querySelector("[data-share-tip] .share-tip-amount")!.textContent).toBe(
      money("2.44"),
    );
    expect(rows(el)).toEqual([
      ["Guest 1", "paying now", money("24.44"), "current"],
      ["Guest 2", "to pay", money("24.43"), "due"],
      ["Guest 3", "to pay", money("24.43"), "due"],
    ]);
    expect(root(el).querySelector("[data-quiet-pay-way]")).toBeNull();
    expect(root(el).querySelector("[data-pay-payments]")).toBeNull();
  });

  it("says the share and its tip in one line, with no row, where cards are recorded from another card machine", async () => {
    const el = await mount({
      receiptGuests: 3,
      tipsEnabled: true,
      cardReader: "none",
      takesManualCard: false,
    });
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    await quoted(el, quotes, "24.44");
    expect(breakdown(el)).toBe(`Share ${money("24.44")} + tip ${money("2.44")}`);
    expect(root(el).querySelector("[data-share-tip]")).toBeNull();
  });

  it("re-shares what is left when a dish is added mid-split", async () => {
    const el = await mount({ receiptGuests: 3 });
    await choose(el, "share");
    await splitAmong(el, 3);

    el.balance = balanceOf({ total: "83.30", outstanding: "83.30" });
    await settle(el);

    expect(amount(el)).toBe(money("27.77"));
    expect(rows(el)!.map(([, , share]) => share)).toEqual([
      money("27.77"),
      money("27.77"),
      money("27.76"),
    ]);
  });

  it("lists every guest still to pay with what each will be charged when fewer cents are left than guests", async () => {
    const el = await mount({ receiptGuests: 3 });
    await choose(el, "share");
    await splitAmong(el, 3);

    el.balance = balanceOf({ received: "73.28", outstanding: "0.02" });
    await settle(el);

    expect(rows(el)).toEqual([
      ["Guest 1", "paying now", money("0.01"), "current"],
      ["Guest 2", "to pay", money("0.01"), "due"],
      ["Guest 3", "to pay", money("0.00"), "due"],
    ]);
  });

  it("on a phone, Next between guests opens the next guest's screen, the record's guests paid or with a card in progress", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);

    await chargeThenNext(
      el,
      quotes,
      "24.44",
      { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44", "2.44")] },
      { change: null, paymentId: "p1" },
    );
    expect(payTopBar(el).heading).toBe("Guest 2 of 3");
    expect(rows(el)).toEqual([
      ["Guest 1", `card · tip ${money("2.44")}`, money("24.44"), "paid"],
      ["Guest 2", "paying now", money("24.43"), "current"],
      ["Guest 3", "to pay", money("24.43"), "due"],
    ]);
    expect(root(el).querySelector("[data-pay-payments]")).toBeNull();

    await chargeThenNext(
      el,
      quotes,
      "24.43",
      {
        received: "24.44",
        reserved: "24.43",
        outstanding: "24.43",
        payments: [payment("p1", "24.44"), { ...payment("p2", "24.43"), state: "pending" }],
      },
      { change: null, pending: "24.43", paymentId: "p2" },
    );
    expect(payTopBar(el).heading).toBe("Guest 3 of 3");
    expect(rows(el)!.slice(1)).toEqual([
      ["Guest 2", "No answer yet", money("24.43"), "pending"],
      ["Guest 3", "paying now", money("24.43"), "current"],
    ]);
    expect(root(el).querySelector("[data-pay-reserved]")).not.toBeNull();
    const unknown = root(el).querySelector("[data-pay-uncertain]")!;
    expect(unknown.querySelector("[data-pay-taken]")!.textContent!.trim()).toBe(
      t("bill_pay.uncertain").replace("{amount}", money("24.43")),
    );
    expect(unknown.textContent).not.toMatch(SENDS_ELSEWHERE);
    expect(
      root(el).querySelector("[data-pay-reserved]")!.getBoundingClientRect().top -
        unknown.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    expect(root(el).querySelector("[data-pay-payments]")).toBeNull();
  });

  it.each([
    ["on its side", 844, 390, 5, "14.66"],
    ["held upright", 390, 844, 12, "6.00"],
  ] as const)(
    "on a phone %s, scrolls the paying guest's row into view above the foot, and leaves one already in view",
    async (_held, width, height, guests, share) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await onPhone();
      const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      el.quoteContext = "table bill";
      await choose(el, "share");
      await splitAmong(el, guests);
      await quoted(el, quotes, share);
      const body = () =>
        root(el)
          .querySelector("[data-quiet-pay]")!
          .shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
      const paying = () =>
        root(el)
          .querySelector("wt-share-list")!
          .shadowRoot!.querySelector<HTMLElement>('li[aria-current="step"]')!;
      expect(body().scrollTop).toBe(0);

      const paid: BillPaymentView[] = [];
      for (let n = 1; n < guests; n += 1) {
        const received = (Number(share) * n).toFixed(2);
        const outstanding = (73.3 - Number(received)).toFixed(2);
        paid.push({ ...payment(`p${n}`, share), shareOf: guests });
        await chargeThenNext(
          el,
          quotes,
          share,
          { received, outstanding, payments: [...paid] },
          { change: null, paymentId: `p${n}` },
        );
      }
      expect(payTopBar(el).heading).toBe(`Guest ${guests} of ${guests}`);

      await expect.poll(() => body().scrollTop).toBeGreaterThan(0);
      const inView = () => {
        const row = paying().getBoundingClientRect();
        const visible = body().getBoundingClientRect();
        const footTop = root(el).querySelector(".quiet-pay-footer")!.getBoundingClientRect().top;
        return row.top >= visible.top && row.bottom <= Math.min(visible.bottom, footTop) + 0.5;
      };
      expect(inView()).toBe(true);

      body().scrollTop = 0;
      el.requestUpdate();
      await settle(el);
      expect(body().scrollTop).toBe(0);
      await page.viewport(height, width);
      await expect.poll(inView).toBe(true);
    },
  );

  it.each([
    [
      "a card still in progress",
      { change: null, pending: "24.44" },
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [{ ...payment("p1", "24.44"), state: "pending" as const }],
      },
    ],
    [
      "cash received",
      { change: "0.00" },
      {
        received: "24.44",
        outstanding: "48.86",
        payments: [{ ...payment("p1", "24.44"), method: "cash" as const, entry: null }],
      },
    ],
  ])(
    "on a phone after Paid's Next with %s, Back twice shows the four ways with the share chosen, and another way stays on Pay",
    async (_paid, taken, balance) => {
      const el = await onPhone();
      const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      el.quoteContext = "table bill";
      await choose(el, "share");
      await splitAmong(el, 3);
      await chargeThenNext(el, quotes, "24.44", balance, taken);
      expect(payTopBar(el).heading).toBe("Guest 2 of 3");
      const tiles = () =>
        [
          ...root(el).querySelectorAll<HTMLElement & { selected: boolean }>("[data-quiet-pay-way]"),
        ].map((tile) => [tile.dataset.quietPayWay, tile.selected]);

      await toWays(el);

      expect(tiles()).toEqual([
        ["whole", false],
        ["share", true],
        ["items", false],
        ["contribution", false],
      ]);
      expect(root(el).querySelector("[data-pay-continue]")).toBeNull();
      expect(root(el).querySelector('input[name="way"]')).toBeNull();

      await choose(el, "whole");

      expect(root(el).querySelector("[data-quiet-pay]")).not.toBeNull();
      expect(tiles()[0]).toEqual(["whole", true]);
      expect(root(el).querySelector("[data-pay-continue]")).toBeNull();
      expect(root(el).querySelector("[data-quiet-pay-card]")).not.toBeNull();
    },
  );

  it("shows the bill's payments when the answer did not name the split's payment", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);

    await chargeThenNext(el, quotes, "24.44", {
      received: "24.44",
      outstanding: "48.86",
      payments: [payment("p1", "24.44")],
    });

    expect(payTopBar(el).heading).toBe("Guest 2 of 3");
    expect(
      [...root(el).querySelectorAll<HTMLElement>("[data-pay-payments] [data-payment]")].map(
        (row) => row.dataset.payment,
      ),
    ).toEqual(["p1"]);
  });

  /** Guest 1's €24.44 by card, given back on another device by `refunded`. */
  const refundedElsewhere = (refunded: string): BillPaymentView => ({
    ...payment("p1", "24.44"),
    refunds: [
      {
        id: "r1",
        paymentId: "p1",
        submissionId: "sub-r1",
        appliedAmount: refunded,
        tipAmount: "0.00",
        reason: "",
        state: "completed",
        createdAt: "2026-11-28T20:05:00Z",
        completedAt: "2026-11-28T20:05:00Z",
      },
    ],
  });
  const left = (refunded: string) => (48.86 + Number(refunded)).toFixed(2);

  it.each([
    ["24.44", []],
    ["10.00", []],
    ["24.44, and another device took 24.44", [payment("other", "24.44")]],
  ])(
    "a paid guest's share refunded elsewhere (%s) while the next guest's share is on Pay opens Split equally by its starting rule, with no Charge",
    async (refundedText, others) => {
      const refunded = refundedText.slice(0, 5);
      const taken = others.reduce((sum, { applied }) => sum + Number(applied), 0);
      const el = await onPhone();
      const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      el.quoteContext = "table bill";
      await choose(el, "share");
      await splitAmong(el, 3);
      await chargeThenNext(
        el,
        quotes,
        "24.44",
        { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
        { change: null, paymentId: "p1" },
      );
      expect(payTopBar(el).heading).toBe("Guest 2 of 3");
      const asked = quotes.length;

      el.balance = balanceOf({
        received: (24.44 - Number(refunded) + taken).toFixed(2),
        outstanding: (Number(left(refunded)) - taken).toFixed(2),
        payments: [refundedElsewhere(refunded), ...others],
      });
      await settle(el);

      expect(screen(el)).not.toBeNull();
      const held = refunded !== "24.44" || taken > 0;
      expect(stepper(el).value).toBe(held ? 2 : 3);
      expect(question(el)).toBe(t(held ? "split_equally.question_left" : "split_equally.question"));
      expect(root(el).querySelector("[data-quiet-pay-card]")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(quotes.slice(asked).map(({ asked }) => asked.choice)).toEqual([]);
    },
  );

  it("a paid guest's share refunded elsewhere while Paid shows leaves Take the next with no count", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    await quoted(el, quotes, "24.44");
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await settle(el);
    el.busy = true;
    await settle(el);
    el.busy = false;
    el.balance = balanceOf({
      received: "24.44",
      outstanding: "48.86",
      payments: [payment("p1", "24.44")],
    });
    el.taken = { change: null, paymentId: "p1" };
    await settle(el);
    expect(paidNext(el)).not.toBeNull();

    el.balance = balanceOf({
      received: "0.00",
      outstanding: "73.30",
      payments: [refundedElsewhere("24.44")],
    });
    await settle(el);
    root(el).querySelector<HTMLElement>("[data-pay-next]")!.click();
    await settle(el);

    expect(payTopBar(el).heading).toBe(t("action.pay"));
    expect(shareTile(el)).toHaveProperty("selected", true);
    expect(amount(el)).toBe(money("73.30"));
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-card]")!
        .disabled,
    ).toBe(true);
  });

  const uncertain = (el: TillBillPayDialog) =>
    root(el).querySelector("[data-pay-uncertain]")?.textContent?.replace(/\s+/g, " ").trim();
  const pendingSaid = (amount: string) =>
    `${t("bill_pay.uncertain_title")} ${t("bill_pay.uncertain").replace("{amount}", money(amount))}`;

  it("on a phone, Take the next after an amount whose card is still at the reader keeps saying so on Pay", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "contribution");
    const input = root(el)
      .querySelector('wt-price-input[name="amount"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = "20.00";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await settle(el);
    root(el).querySelector<HTMLElement>("[data-amount-continue]")!.click();
    await settle(el);
    await quoted(el, quotes, "20.00");
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await settle(el);
    el.busy = true;
    await settle(el);
    el.busy = false;
    el.balance = balanceOf({
      reserved: "20.00",
      outstanding: "53.30",
      payments: [{ ...payment("p1", "20.00"), kind: "contribution", state: "pending" }],
    });
    el.taken = { change: null, paymentId: "p1", pending: "20.00" };
    await settle(el);
    expect(uncertain(el)).toEqual(pendingSaid("20.00"));

    root(el).querySelector<HTMLElement>("[data-pay-next]")!.click();
    await settle(el);

    expect(root(el).querySelector("[data-quiet-pay]")).not.toBeNull();
    expect(uncertain(el)).toEqual(pendingSaid("20.00"));
    expect(uncertain(el)).not.toMatch(SENDS_ELSEWHERE);
  });

  it("on a phone, the next guest's share keeps saying the earlier card is still at the reader", async () => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(414, 896));
    const el = await onPhone();
    const checked: string[] = [];
    el.checkPending = async (id) => {
      checked.push(id);
    };
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);

    await chargeThenNext(
      el,
      quotes,
      "24.44",
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [{ ...payment("p1", "24.44"), state: "pending" }],
      },
      { change: null, paymentId: "p1", pending: "24.44" },
    );

    expect(payTopBar(el).heading).toBe("Guest 2 of 3");
    const check = root(el).querySelector<HTMLElement>("[data-check-pending]");
    expect(check).not.toBeNull();
    await document.fonts.ready;
    const words = check!.closest("li")!.querySelector(".payment-text")!.getBoundingClientRect();
    expect(check!.getBoundingClientRect().left).toBeGreaterThan(words.right);
    check!.click();
    expect(checked).toEqual(["sub-p1"]);
    expect(uncertain(el)).toBeUndefined();
    expect(rows(el)?.[0]).toEqual(["Guest 1", "No answer yet", money("24.44"), "pending"]);
    expect(check!.closest("li")!.textContent).toContain("Card · " + money("24.44"));
    expect(check!.closest("li")!.textContent).toContain("Waiting for the card provider");
  });

  it("an earlier card declined while the next guest's share is being sent leaves no count once it is answered", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    const first = { change: null, paymentId: "p1", pending: "24.44" };
    await chargeThenNext(
      el,
      quotes,
      "24.44",
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [{ ...payment("p1", "24.44"), state: "pending" }],
      },
      first,
    );
    await quoted(el, quotes, "24.43");
    const confirms = capture(el, "bill-pay-confirm");
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await settle(el);
    root(el).querySelector<HTMLElement>("[data-pay-card-ask-take]")!.click();
    await settle(el);
    expect(confirms).toHaveLength(1);
    el.busy = true;
    await settle(el);

    el.cardEnded(first, false);
    el.busy = false;
    el.balance = balanceOf({
      received: "24.43",
      outstanding: "48.87",
      payments: [{ ...payment("p1", "24.44"), state: "declined" }, payment("p2", "24.43")],
    });
    el.taken = { change: null, paymentId: "p2" };
    await settle(el);

    expect(root(el).querySelector("[data-pay-next]")!.textContent!.trim()).toBe(t("bill_pay.next"));
    root(el).querySelector<HTMLElement>("[data-pay-next]")!.click();
    await settle(el);
    expect(payTopBar(el).heading).toBe(t("action.pay"));
    expect(shareTile(el)).toHaveProperty("selected", true);
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-card]")!
        .disabled,
    ).toBe(true);
  });

  /** Guest 2's share on Pay, Guest 1's €24.44 paid, and another €10.00 held so the bill's
   * payments show; `refund` is Guest 1's refund made here, in the state it was answered. */
  async function refundedHere(state: "completed" | "failed" | "pending") {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    await chargeThenNext(
      el,
      quotes,
      "24.44",
      {
        received: "34.44",
        outstanding: "38.86",
        payments: [payment("p1", "24.44", "2.44"), payment("other", "10.00")],
      },
      { change: null, paymentId: "p1" },
    );
    expect(root(el).querySelector('[data-payment="p1"]')).not.toBeNull();
    const given = state === "completed" ? "24.44" : "0.00";
    const guest1 = { ...refundedElsewhere("24.44"), tip: "2.44" };
    el.balance = balanceOf({
      received: (34.44 - Number(given)).toFixed(2),
      outstanding: (38.86 + Number(given)).toFixed(2),
      payments: [
        { ...guest1, refunds: guest1.refunds.map((refund) => ({ ...refund, state })) },
        payment("other", "10.00"),
      ],
    });
    el.refunded = { state, amount: "24.44", method: "card", terminal: false };
    el.taken = null;
    await settle(el);
    return { el, quotes };
  }
  const refundSaid = (el: TillBillPayDialog) =>
    root(el).querySelector("[data-pay-refunded]")?.textContent?.trim();

  it("a refund made here from the share's Pay ends the split and shows Pay with no count, and the refund only in its row", async () => {
    const { el } = await refundedHere("completed");

    expect(screen(el)).toBeNull();
    expect(payTopBar(el).heading).toBe(t("action.pay"));
    expect(shareTile(el)).toHaveProperty("selected", true);
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-card]")!
        .disabled,
    ).toBe(true);
    expect(refundSaid(el)).toBeUndefined();
    expect(root(el).querySelector('[data-payment-refunded="p1"]')).not.toBeNull();
  });

  it.each([
    ["failed", "failed", "bill_refund.failed"],
    ["is still waiting", "pending", "bill_refund.pending"],
  ] as const)(
    "a refund made here from the share's Pay that %s keeps the guest's share on Pay, saying so",
    async (_label, state, said) => {
      const { el } = await refundedHere(state);

      expect(screen(el)).toBeNull();
      expect(payTopBar(el).heading).toBe("Guest 2 of 3");
      expect(rows(el)![0]).toEqual([
        "Guest 1",
        `card · tip ${money("2.44")}`,
        money("24.44"),
        "paid",
      ]);
      expect(refundSaid(el)).toBe(t(said).replace("{amount}", money("24.44")));
    },
  );

  it("a refund made here that was waiting opens Split equally once a read shows it given back", async () => {
    const { el } = await refundedHere("pending");

    el.balance = balanceOf({
      received: "10.00",
      outstanding: "63.30",
      payments: [refundedElsewhere("24.44"), payment("other", "10.00")],
    });
    await settle(el);

    expect(screen(el)).not.toBeNull();
    expect(stepper(el).value).toBe(2);
    expect(question(el)).toBe(t("split_equally.question_left"));
  });

  it("a paid guest's share refunded elsewhere opens Split equally even when a refund still waiting here arrives in the same read, its message shown after Back", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);
    await chargeThenNext(
      el,
      quotes,
      "24.44",
      {
        received: "34.44",
        outstanding: "38.86",
        payments: [payment("p1", "24.44"), payment("other", "10.00")],
      },
      { change: null, paymentId: "p1" },
    );
    const other = payment("other", "10.00");
    el.balance = balanceOf({
      received: "10.00",
      outstanding: "63.30",
      payments: [
        refundedElsewhere("24.44"),
        {
          ...other,
          refunds: [
            {
              ...refundedElsewhere("10.00").refunds[0]!,
              id: "r2",
              paymentId: "other",
              state: "pending",
              completedAt: null,
            },
          ],
        },
      ],
    });
    el.refunded = { state: "pending", amount: "10.00", method: "card", terminal: false };
    el.taken = null;
    await settle(el);

    expect(screen(el)).not.toBeNull();
    expect(stepper(el).value).toBe(2);
  });

  it("keeps the bill's payments when it holds one that is not the split's", async () => {
    const el = await onPhone();
    const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.quoteContext = "table bill";
    await choose(el, "share");
    await splitAmong(el, 3);

    await chargeThenNext(
      el,
      quotes,
      "24.44",
      {
        received: "34.44",
        outstanding: "38.86",
        payments: [payment("p1", "24.44"), payment("other", "10.00")],
      },
      { change: null, paymentId: "p1" },
    );

    expect(payTopBar(el).heading).toBe("Guest 2 of 3");
    expect(root(el).querySelectorAll("[data-pay-payments] [data-payment]")).toHaveLength(2);
  });
});

describe("till-bill-pay-dialog: an equal share on Counter", () => {
  it("keeps today's Pay, with its ways and no list of shares", async () => {
    const el = await mount({ counter: true });
    await choose(el, "share");
    await splitAmong(el, 3);

    expect(payTopBar(el).heading).toBe(t("action.pay"));
    expect(root(el).querySelector("[data-quiet-pay-way]")).not.toBeNull();
    expect(root(el).querySelector("wt-share-list")).toBeNull();
  });

  it("keeps the count of people still to pay when returning from Other card machine", async () => {
    const el = await mount({ counter: true });
    await choose(el, "share");

    expect(screen(el)).toBeNull();
    expect(peopleField(el)).not.toBeNull();
    await splitAmong(el, 3);
    root(el).querySelector<HTMLElement>("[data-quiet-pay-manual]")!.click();
    await settle(el);
    expect(peopleField(el)).toBeNull();
    await back(payTopBar(el), el);
    expect(peopleField(el)).toHaveProperty("value", 3);
  });

  it("says the count of people still to pay is required", async () => {
    const el = await mount({ counter: true });
    await choose(el, "share");
    const stepper = peopleField(el) as WtStepper;
    await stepper.updateComplete;
    expect(
      stepper.shadowRoot!.querySelector('[role="group"]')!.getAttribute("aria-description"),
    ).toBe(t("form.required"));
  });
});
