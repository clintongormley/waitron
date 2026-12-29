import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { BillBalance, WaitingBookingPayment } from "../api/payments-api.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import { paymentOf } from "../../test/bill-pay-app.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const acme: WaitingBookingPayment = {
  saleId: "sale-f3",
  invoiceNumber: "F/3",
  kind: "full",
  payer: "Acme SL",
  bookingDate: "2026-12-14",
  partySize: 40,
  left: "1000.00",
  atThisTable: true,
};

const balance: BillBalance = {
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "800.00",
  received: "0.00",
  reserved: "0.00",
  outstanding: "800.00",
  tips: "0.00",
  payments: [],
  bookingPaymentsWaiting: [acme],
};

const exceeds = {
  code: "advance.exceeds_bill",
  status: 409,
  advances: "1000.00",
  mealTotal: "800.00",
};

async function mount(over: Partial<TillBillPayDialog> = {}) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    balance,
    quiet: true,
    way: "whole",
    tableName: "Table 7",
    billName: "Bill 1",
    cardReader: "simulator",
    ...over,
  });
  return el;
}

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const text = (node: Element | ShadowRoot | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale());
const button = (el: TillBillPayDialog, name: string) =>
  root(el).querySelector<HTMLElement & { variant: string }>(`[data-take-off-${name}]`);
const facts = (el: TillBillPayDialog) =>
  [...root(el).querySelectorAll("[data-take-off-facts] > div")].map((row) => text(row));
const refusalLine = (el: TillBillPayDialog) =>
  text(root(el).querySelector("[data-take-off-refusal]"));
const heading = (el: TillBillPayDialog) => root(el).querySelector("wt-top-bar")!.heading;

/** Opens F/3's Take off and presses it, so it is refused as more than the bill. */
async function refused(el: TillBillPayDialog): Promise<void> {
  await userEvent.click(root(el).querySelector<HTMLElement>("[data-booking-payment]")!);
  await el.updateComplete;
  await userEvent.click(button(el, "confirm")!);
  await vi.waitFor(() => expect(button(el, "confirm")).toBeNull());
}

async function askKeep(el: TillBillPayDialog): Promise<void> {
  await refused(el);
  await userEvent.click(button(el, "keep")!);
  await el.updateComplete;
}

describe("Keep the difference", () => {
  it("the refusal offers Keep the difference, Refund the difference and Stop", async () => {
    const el = await mount({ takeOff: vi.fn().mockRejectedValue(exceeds) });
    await refused(el);

    expect(text(button(el, "keep"))).toBe("Keep the difference");
    expect(text(button(el, "refund"))).toBe("Refund the difference");
    expect(text(button(el, "stop"))).toBe("Stop");
    const shown = (["keep", "refund", "stop"] as const).map((name) => button(el, name)!);
    expect(shown.map(({ variant }) => variant)).toEqual(["secondary", "secondary", "secondary"]);
    expect([...root(el).querySelectorAll("wt-foot-button-bar wt-button")]).toEqual(shown);
    expect(button(el, "confirm")).toBeNull();
  });

  it("the confirmation names €0.00, the whole €1,000.00 that stays and that the bill closes now", async () => {
    const takeOff = vi.fn().mockRejectedValueOnce(exceeds).mockResolvedValueOnce(undefined);
    const el = await mount({ takeOff });
    await askKeep(el);

    expect(heading(el)).toBe("Keep the difference");
    expect(button(el, "keep")!.variant).toBe("primary");
    expect(text(root(el).querySelector("[data-keep-question]"))).toBe(
      `This bill will come to ${money("0.00")} and close now; ${money("1000.00")} stays on F/3. Anything ordered after this goes on a new bill.`.replace(
        /\s+/g,
        " ",
      ),
    );
    expect(facts(el)).toEqual([
      `This bill comes to ${money("0.00")}`,
      `Stays on Full invoice F/3 ${money("1000.00")}`,
    ]);
    expect(refusalLine(el)).toBe("");
    expect(takeOff).toHaveBeenCalledTimes(1);

    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3", { expectedKept: "200.00" });
  });

  const guest = paymentOf({ applied: "2.00" });
  const booked = (left: string) => ({
    ...paymentOf({ id: "booked", applied: "100.00" }),
    ...({ method: "booking_advance", hasTicket: true, left } as const),
  });
  it.each([
    ["the guests' 2.00", "2.00", [guest]],
    ["the guests' 2.00, not another booking's 90.00", "92.00", [guest, booked("90.00")]],
  ])("names %s as what the bill comes to", async (_, received, payments) => {
    const outstanding = (800 - Number(received)).toFixed(2);
    const el = await mount({
      balance: { ...balance, received, outstanding, payments },
      takeOff: vi.fn().mockRejectedValue(exceeds),
    });
    await askKeep(el);
    expect(text(root(el).querySelector("[data-keep-question]"))).toContain(
      `This bill will come to €2.00 and close now; €1,000.00 stays on F/3.`,
    );
    expect(facts(el)).toEqual(["This bill comes to €2.00", "Stays on Full invoice F/3 €1,000.00"]);
  });

  it("refused as changed after another payment, it reads the bill again and asks once more with what the bill comes to now", async () => {
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce({
        code: "advance.keep_changed",
        status: 409,
        workingOrderId: "wo-4",
        kept: "500.00",
      })
      .mockResolvedValueOnce(undefined);
    const reread = vi.fn(async () => {
      el.balance = { ...balance, received: "300.00", outstanding: "500.00" };
      await el.updateComplete;
      return el.balance;
    });
    const el = await mount({ takeOff, keep: { approvers: vi.fn(), unsentRound: false, reread } });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);

    await vi.waitFor(() => expect(refusalLine(el)).toBe("The bill changed."));
    const action = button(el, "keep")!;
    const line = root(el)
      .querySelector("[data-take-off-refusal] [role=alert]")!
      .getBoundingClientRect();
    expect(line.top).toBeGreaterThan(
      action.closest("wt-foot-button-bar")!.getBoundingClientRect().top,
    );
    expect(reread).toHaveBeenCalledTimes(1);
    expect(takeOff).toHaveBeenNthCalledWith(2, "sale-f3", { expectedKept: "200.00" });
    expect(heading(el)).toBe("Keep the difference");
    expect(facts(el)).toEqual([
      `This bill comes to ${money("300.00")}`,
      `Stays on Full invoice F/3 ${money("1000.00")}`,
    ]);

    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3", { expectedKept: "500.00" });
  });

  it("refused as changed once dishes added elsewhere leave the payment no more than what is owed, it shows Take off, not Keep", async () => {
    const more = { ...balance, total: "1200.00", outstanding: "1200.00" };
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce({
        code: "advance.keep_changed",
        status: 409,
        workingOrderId: "wo-4",
        kept: "0.00",
      })
      .mockResolvedValueOnce(undefined);
    const reread = vi.fn(async () => {
      el.balance = more;
      await el.updateComplete;
      return more;
    });
    const el = await mount({ takeOff, keep: { approvers: vi.fn(), unsentRound: false, reread } });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);

    await vi.waitFor(() => expect(heading(el)).toBe("Take off"));
    expect(button(el, "keep")).toBeNull();
    expect(root(el).querySelector("[data-keep-question]")).toBeNull();
    expect(text(root(el).querySelector("[data-take-off-question]"))).toBe(
      `Take off ${money("1000.00")} paid by Acme SL? This cannot be undone.`,
    );
    expect(facts(el)).toEqual([
      `Full invoice F/3 · Acme SL ${money("1000.00")}`,
      `Still to pay after it ${money("200.00")}`,
    ]);
    expect(refusalLine(el)).toBe("The bill changed.");

    await userEvent.click(button(el, "confirm")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3");
  });

  it("refused when there was already no difference to keep, it shows Take off with no changed line", async () => {
    const owed = { ...balance, total: "1000.00", outstanding: "1000.00" };
    const takeOff = vi.fn().mockRejectedValueOnce(exceeds).mockRejectedValueOnce({
      code: "advance.keep_changed",
      status: 409,
      workingOrderId: "wo-4",
      kept: "0.00",
    });
    const reread = vi.fn(async () => owed);
    const el = await mount({
      balance: owed,
      takeOff,
      keep: { approvers: vi.fn(), unsentRound: false, reread },
    });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);

    await vi.waitFor(() => expect(heading(el)).toBe("Take off"));
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3", { expectedKept: "0.00" });
    expect(refusalLine(el)).toBe("");
  });

  const partyOpen = { code: "advance.party_bill_open", status: 409, workingOrderId: "wo-5" };
  const nothingOver = { ...balance, total: "1200.00", outstanding: "1200.00" };
  it.each([
    ["with nothing refused yet", undefined],
    ["with a refusal showing", partyOpen],
  ])("goes back to Take off once a new balance shows nothing over, %s", async (_, refusal) => {
    const takeOff = vi.fn().mockRejectedValueOnce(exceeds);
    const el = await mount({ takeOff });
    await askKeep(el);
    if (refusal) {
      takeOff.mockRejectedValueOnce(refusal);
      await userEvent.click(button(el, "keep")!);
      await vi.waitFor(() => expect(refusalLine(el)).not.toBe(""));
    }

    for (const now of [nothingOver, { ...balance }]) {
      el.balance = now;
      await el.updateComplete;
      expect(heading(el)).toBe("Take off");
      expect(button(el, "keep")).toBeNull();
      expect(refusalLine(el)).toBe("The bill changed.");
    }
    takeOff.mockResolvedValueOnce(undefined);
    await userEvent.click(button(el, "confirm")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff.mock.calls.at(-1)).toEqual(["sale-f3"]);
  });

  it.each([exceeds, { code: "bill.overpaid", status: 409, workingOrderId: "wo-4" }])(
    "refused %o, offers Take off again once a new balance shows nothing over",
    async (refusal) => {
      const el = await mount({ takeOff: vi.fn().mockRejectedValue(refusal) });
      await refused(el);
      el.balance = nothingOver;
      await el.updateComplete;
      expect(["keep", "refund", "confirm"].filter((name) => button(el, name))).toEqual(["confirm"]);
      expect(refusalLine(el)).toBe("The bill changed.");
    },
  );

  it("says the bill changed when Keep is refused after the new balance arrived", async () => {
    let refuse!: (error: unknown) => void;
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    const el = await mount({ takeOff });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);
    el.balance = nothingOver;
    await el.updateComplete;
    refuse(partyOpen);
    await vi.waitFor(() => expect(heading(el)).toBe("Take off"));
    expect(refusalLine(el)).toBe("The bill changed.");
  });

  it("repeats the amounts of a Keep that got no answer, though a new balance shows nothing over", async () => {
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(undefined);
    const el = await mount({ takeOff });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(refusalLine(el)).not.toBe(""));
    el.balance = nothingOver;
    await el.updateComplete;
    expect(text(button(el, "keep"))).toBe("Keep €200.00");
    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    const asked = ["sale-f3", { expectedKept: "200.00" }];
    expect(takeOff.mock.calls.slice(1)).toEqual([asked, asked]);
  });

  it("stays on Keep while it is sent and while the sign-in is open, then goes back to Take off", async () => {
    let refuse!: (error: unknown) => void;
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    const approvers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
    const el = await mount({ takeOff, keep: { approvers, unsentRound: false, reread: vi.fn() } });
    const signIn = () => root(el).querySelector("till-supervisor-override-dialog");
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);
    el.balance = nothingOver;
    await el.updateComplete;
    expect(heading(el)).toBe("Keep the difference");

    refuse({ code: "authorization.not_permitted", status: 403 });
    await vi.waitFor(() => expect(signIn()).not.toBeNull());
    el.balance = { ...nothingOver };
    await el.updateComplete;
    expect(heading(el)).toBe("Keep the difference");
    expect(signIn()).not.toBeNull();

    signIn()!.dispatchEvent(new CustomEvent("override-cancel"));
    await vi.waitFor(() => expect(heading(el)).toBe("Take off"));
  });

  it("says the bill changed when the PIN is given after the new balance arrived", async () => {
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockRejectedValueOnce({ code: "advance.keep_changed", status: 409, kept: "0.00" });
    const approvers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
    const reread = vi.fn(async () => nothingOver);
    const el = await mount({ takeOff, keep: { approvers, unsentRound: false, reread } });
    const signIn = () => root(el).querySelector("till-supervisor-override-dialog");
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(signIn()).not.toBeNull());
    el.balance = nothingOver;
    await el.updateComplete;
    signIn()!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
    );
    await vi.waitFor(() => expect(heading(el)).toBe("Take off"));
    expect(refusalLine(el)).toBe("The bill changed.");
  });

  it("back on Take off, names what the payment holds now", async () => {
    const el = await mount({ takeOff: vi.fn().mockRejectedValue(exceeds) });
    await refused(el);
    el.balance = { ...balance, bookingPaymentsWaiting: [{ ...acme, left: "700.00" }] };
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-take-off-question]"))).toContain(money("700.00"));
    expect(facts(el)).toEqual([
      `Full invoice F/3 · Acme SL ${money("700.00")}`,
      `Still to pay after it ${money("100.00")}`,
    ]);
  });

  it("words the changed refusal in Spanish", async () => {
    setLocale("es");
    try {
      const takeOff = vi
        .fn()
        .mockRejectedValueOnce(exceeds)
        .mockRejectedValueOnce({ code: "advance.keep_changed", status: 409, kept: "500.00" });
      const el = await mount({
        takeOff,
        keep: { approvers: vi.fn(), unsentRound: false, reread: vi.fn() },
      });
      await askKeep(el);
      await userEvent.click(button(el, "keep")!);
      const spanish = codeMessage("advance.keep_changed", "es");
      expect(spanish).not.toBe(codeMessage("advance.keep_changed", "en"));
      await vi.waitFor(() => expect(refusalLine(el)).toBe(spanish));
    } finally {
      setLocale("en");
    }
  });

  it("with an unsent round the confirmation does not say it closes now", async () => {
    const el = await mount({
      takeOff: vi.fn().mockRejectedValue(exceeds),
      keep: { approvers: vi.fn(), unsentRound: true, reread: vi.fn(), unsentAdds: "0.00" },
    });
    await askKeep(el);

    expect(text(root(el).querySelector("[data-keep-question]"))).toBe(
      `This bill will come to ${money("0.00")}; ${money("1000.00")} stays on F/3.`.replace(
        /\s+/g,
        " ",
      ),
    );
  });

  it("with an unsent round the Spanish confirmation says only what the bill comes to and what stays", async () => {
    setLocale("es");
    try {
      const el = await mount({
        takeOff: vi.fn().mockRejectedValue(exceeds),
        keep: { approvers: vi.fn(), unsentRound: true, reread: vi.fn(), unsentAdds: "0.00" },
      });
      await askKeep(el);
      const newBill = es["bill_pay.keep_question"].split(". ").at(-1)!;
      const shown = text(root(el).querySelector("[data-keep-question]"));
      expect(shown).toBe(
        es["bill_pay.keep_question_unsent"]
          .replace("{total}", money("0.00"))
          .replace("{left}", money("1000.00"))
          .replace("{number}", "F/3")
          .replace(/\s+/g, " "),
      );
      expect(shown).not.toContain(newBill);
    } finally {
      setLocale("en");
    }
  });

  const unsentKeep = (unsentAdds?: string) => ({
    takeOff: vi.fn().mockRejectedValue(exceeds),
    keep: { approvers: vi.fn(), unsentRound: true, reread: vi.fn(), unsentAdds },
  });

  it.each([
    ["4.00", "2.00", "6.00"],
    ["-3.00", "2.00", "0.00"],
  ])("counts %s not sent beside the %s received", async (adds, received, total) => {
    const el = await mount({ balance: { ...balance, received }, ...unsentKeep(adds) });
    await askKeep(el);
    expect(text(root(el).querySelector("[data-keep-question]"))).toBe(
      `This bill will come to ${money(total)}; ${money("1000.00")} stays on F/3.`,
    );
    expect(facts(el)[0]).toBe(`This bill comes to ${money(total)}`);
  });

  it.each([
    ["en", "{left} stays on F/3.", "Keep €200.00"],
    ["es", "{left} quedan en F/3.", "Quedarse con 200,00 €"],
    ["ca-ES", "A F/3 queden {left}.", "Conserva 200,00 €"],
    ["ca-ES-valencia", "A F/3 queden {left}.", "Conserva 200,00 €"],
    ["gl-ES", "En F/3 quedan {left}.", "Conserva 200,00 €"],
    ["eu-ES", "{left} geratuko dira F/3 zenbakiko agirian.", "Mantendu 200,00 €"],
  ])("in %s, a round with no price yet: %s, under %s", async (language, question, action) => {
    setLocale(language);
    const el = await mount(unsentKeep());
    await askKeep(el);
    const stays = money("1000.00").replace(/\s+/g, " ");
    expect(text(root(el).querySelector("[data-keep-question]"))).toBe(
      question.replace("{left}", stays),
    );
    expect(facts(el)).toEqual([expect.stringContaining("F/3")]);
    expect(text(button(el, "keep"))).toBe(action);
  });

  it.each([
    ["4.00", "1000.00", ["Still to pay after it €4.00"]],
    ["4.00", "1200.00", ["Still to pay after it €204.00"]],
    [undefined, "1200.00", []],
  ])("Take off counts %s not sent on a bill owing %s", async (adds, outstanding, row) => {
    const el = await mount({ balance: { ...balance, outstanding }, ...unsentKeep(adds) });
    await userEvent.click(root(el).querySelector<HTMLElement>("[data-booking-payment]")!);
    await el.updateComplete;
    expect(facts(el).slice(1)).toEqual(row);
  });

  it("words the confirmation in Spanish, under the short title", async () => {
    setLocale("es");
    try {
      const el = await mount({ takeOff: vi.fn().mockRejectedValue(exceeds) });
      await refused(el);
      expect(text(button(el, "keep"))).toBe(es["bill_pay.keep"]);
      await userEvent.click(button(el, "keep")!);
      await el.updateComplete;

      expect(heading(el)).toBe(es["bill_pay.keep_title"]);
      expect(text(root(el).querySelector("[data-keep-question]"))).toBe(
        es["bill_pay.keep_question"]
          .replace("{total}", money("0.00"))
          .replace("{left}", money("1000.00"))
          .replace("{number}", "F/3")
          .replace(/\s+/g, " "),
      );
      expect(facts(el)).toEqual([
        `${es["bill_pay.keep_comes_to"]} ${money("0.00")}`.replace(/\s+/g, " "),
        `${es["bill_pay.keep_stays_full"].replace("{number}", "F/3")} ${money("1000.00")}`.replace(
          /\s+/g,
          " ",
        ),
      ]);
    } finally {
      setLocale("en");
    }
  });

  it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "in %s both questions name the whole amount that stays, never only the difference",
    async (language) => {
      setLocale(language);
      try {
        for (const unsentRound of [false, true]) {
          const el = await mount({
            takeOff: vi.fn().mockRejectedValue(exceeds),
            keep: { approvers: vi.fn(), unsentRound, reread: vi.fn(), unsentAdds: "0.00" },
          });
          await askKeep(el);
          const question = root(el).querySelector("[data-keep-question]")!.textContent;
          expect(question).toContain(money("1000.00"));
          expect(question).not.toContain(money("200.00"));
        }
      } finally {
        setLocale("en");
      }
    },
  );

  it("without sale.rectify the sign-in opens in place, and the holder's PIN goes with Keep", async () => {
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        status: 403,
        permission: "sale.rectify",
      })
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
      .mockResolvedValueOnce(undefined);
    const approvers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
    const el = await mount({ takeOff, keep: { approvers, unsentRound: false, reread: vi.fn() } });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);

    const signIn = () =>
      root(el).querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
    await vi.waitFor(() => expect(signIn()).not.toBeNull());
    expect(signIn()!.authorizers).toEqual([{ personId: "boss", displayName: "Marta" }]);
    expect(root(el).querySelector("[data-keep-question]")).not.toBeNull();

    signIn()!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1111" } }),
    );
    await vi.waitFor(() =>
      expect(signIn()!.error).toEqual({ code: "pin.invalid", personId: "boss" }),
    );

    signIn()!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
    );
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3", {
      override: { personId: "boss", pin: "1234" },
      expectedKept: "200.00",
    });
    expect(signIn()).toBeNull();
  });

  it("cancelling the sign-in leaves the question and sends nothing more", async () => {
    const takeOff = vi
      .fn()
      .mockRejectedValueOnce(exceeds)
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 });
    const approvers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
    const el = await mount({ takeOff, keep: { approvers, unsentRound: false, reread: vi.fn() } });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);
    const signIn = () => root(el).querySelector("till-supervisor-override-dialog");
    await vi.waitFor(() => expect(signIn()).not.toBeNull());

    signIn()!.dispatchEvent(new CustomEvent("override-cancel"));
    await vi.waitFor(() => expect(signIn()).toBeNull());
    expect(root(el).querySelector("[data-keep-question]")).not.toBeNull();
    expect(takeOff).toHaveBeenCalledTimes(2);
  });

  it("party_bill_open shows its line", async () => {
    const takeOff = vi.fn().mockRejectedValueOnce(exceeds).mockRejectedValueOnce({
      code: "advance.party_bill_open",
      status: 409,
      workingOrderId: "wo-5",
    });
    const el = await mount({ takeOff });
    await askKeep(el);
    await userEvent.click(button(el, "keep")!);

    await vi.waitFor(() =>
      expect(refusalLine(el)).toBe("Another bill of this table is still open."),
    );
    expect(button(el, "stop")).not.toBeNull();
  });
});

describe("Take off after cash, refused as more than the bill still owes", () => {
  const afterCash: BillBalance = { ...balance, received: "300.00", outstanding: "500.00" };
  const overpaid = { code: "bill.overpaid", status: 409, workingOrderId: "wo-4" };

  it("says the payment is more than what is still to pay and offers Keep, which keeps the rest", async () => {
    const takeOff = vi.fn().mockRejectedValueOnce(overpaid).mockResolvedValueOnce(undefined);
    const el = await mount({ balance: afterCash, takeOff });
    await refused(el);

    expect(refusalLine(el)).toBe(
      `The booking's payment (${money("1000.00")}) is more than this bill still owes (${money("500.00")}).`,
    );
    expect(facts(el)).toEqual([
      `Full invoice F/3 · Acme SL ${money("1000.00")}`,
      `Still to pay ${money("500.00")}`,
    ]);
    expect(button(el, "confirm")).toBeNull();

    await userEvent.click(button(el, "keep")!);
    await el.updateComplete;
    expect(facts(el)).toEqual([
      `This bill comes to ${money("300.00")}`,
      `Stays on Full invoice F/3 ${money("1000.00")}`,
    ]);
    await userEvent.click(button(el, "keep")!);
    await vi.waitFor(() => expect(root(el).querySelector("[data-take-off]")).toBeNull());
    expect(takeOff).toHaveBeenLastCalledWith("sale-f3", { expectedKept: "500.00" });
  });

  it.each([
    [overpaid, ["stop"]],
    [exceeds, ["keep", "refund", "stop"]],
  ])("when this till reads nothing still to pay, refused %o, offers %j", async (refusal, left) => {
    const paid = { ...balance, received: "800.00", outstanding: "0.00" };
    const el = await mount({ balance: paid, takeOff: vi.fn().mockRejectedValue(refusal) });
    await refused(el);
    expect(["keep", "refund", "stop"].filter((name) => button(el, name))).toEqual(left);
  });

  it("words it in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount({ balance: afterCash, takeOff: vi.fn().mockRejectedValue(overpaid) });
      await refused(el);
      expect(refusalLine(el)).toBe(
        es["bill_pay.take_off_more_than_owed"]
          .replace("{advances}", money("1000.00"))
          .replace("{owed}", money("500.00"))
          .replace(/\s+/g, " "),
      );
      expect(facts(el)[1]).toBe(
        `${es["bill_pay.outstanding"]} ${money("500.00")}`.replace(/\s+/g, " "),
      );
    } finally {
      setLocale("en");
    }
  });
});
