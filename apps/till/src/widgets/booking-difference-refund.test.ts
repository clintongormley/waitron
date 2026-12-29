import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TillApi } from "../api/client.js";
import type { BillBalance, WaitingBookingPayment } from "../api/payments-api.js";
import { paymentOf } from "../../test/bill-pay-app.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const acme: WaitingBookingPayment = {
  saleId: "sale-f3",
  invoiceNumber: "F/3",
  kind: "full",
  payer: "Acme SL",
  bookingDate: "2026-12-14",
  partySize: 4,
  left: "10.00",
  atThisTable: true,
};
const billAt = (outstanding: string) =>
  ({
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "6.00",
    received: "0.00",
    reserved: "0.00",
    outstanding,
    tips: "0.00",
    payments: [],
    bookingPaymentsWaiting: [acme],
  }) satisfies BillBalance;
const exceeds = { code: "advance.exceeds_bill", status: 409, advances: "10.00", mealTotal: "6.00" };

/** Opens Refund the difference on Acme's 10.00, more than the 6.00 the bill owes. */
async function openStep({
  takesCash = true,
  unsentRound = false,
  unsentAdds = "0.00",
  balance = billAt("6.00") as BillBalance,
  refundDrawers = vi.fn<TillApi["refundDrawers"]>(async () => null),
} = {}) {
  const takeOff = vi.fn().mockRejectedValueOnce(exceeds).mockResolvedValue(undefined);
  const approvers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
  const reread = vi.fn(async () => (el.balance = billAt("5.00")));
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    ...{ balance, quiet: true, way: "whole", billName: "Bill 1", takesCash },
    ...{
      takeOff,
      keep: {
        approvers,
        unsentRound,
        reread,
        unsentAdds: unsentAdds || undefined,
        drawerApi: { refundDrawers },
      },
    },
  });
  const find = <T extends HTMLElement>(selector: string) =>
    el.shadowRoot!.querySelector<T>(selector);
  const said = (selector: string) =>
    (find(selector)?.textContent ?? "").replace(/\s+/g, " ").trim();
  const press = async (selector: string) => {
    await vi.waitFor(() => expect(find(selector)).not.toBeNull());
    find(selector)!.click();
    await el.updateComplete;
  };
  await press("[data-booking-payment]");
  await press("[data-take-off-confirm]");
  await vi.waitFor(() => expect(find("[data-take-off-keep]")).not.toBeNull());
  await press("[data-take-off-refund]");
  const sent = () => takeOff.mock.calls.slice(1);
  return { el, takeOff, approvers, find, said, press, sent };
}

describe("Refund the difference", () => {
  it.each([
    [true, false, "outside_waitron", "Record €4.00 refunded"],
    [true, false, "cash", "Refund €4.00"],
    [true, false, "cash", "Refund €4.00", "none"],
    [false, true, "outside_waitron", "Record €4.00 refunded"],
  ] as const)(
    "takes cash %s, a round not sent %s: sends %s (%s, drawer %s)",
    async (takesCash, unsentRound, way, label, drawer?: "none") => {
      const refundDrawers = vi.fn(async () => (drawer ? [] : null));
      const { find, said, press, sent } = await openStep({ takesCash, unsentRound, refundDrawers });
      expect(find("wt-top-bar")).toHaveProperty("heading", "Refund the difference");
      expect(said("[data-keep-question]")).toBe(
        `€4.00 is refunded and F/3 is corrected to €6.00. This bill will come to €0.00${unsentRound ? "" : " and close now"}.`,
      );
      expect(said("[data-take-off-facts]")).toBe(
        "This bill comes to €0.00 Stays on Full invoice F/3 €6.00",
      );
      if (takesCash) {
        expect(find('[data-way="outside_waitron"]')).toHaveProperty("selected", true);
        await press(`[data-way="${way}"]`);
      } else
        expect([said("[data-way]"), find('[data-way="cash"]')]).toEqual(["Outside Waitron", null]);
      expect(said("[data-take-off-refund]")).toBe(label);
      expect(find("[name=drawer]")).toBeNull();
      await press("[data-take-off-refund]");
      await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
      const asked = { expectedKept: "4.00", refundDifference: way, ...(drawer && { drawer }) };
      expect(sent()).toEqual([["sale-f3", asked]]);
    },
  );

  it.each([
    ["4.00", " This bill will come to €4.00.", "This bill comes to €4.00 "],
    ["", "", ""],
  ])("counts %s of dishes not sent, left out with no price", async (adds, comesTo, row) => {
    const { said } = await openStep({ unsentRound: true, unsentAdds: adds });
    expect(said("[data-keep-question]")).toBe(
      `€4.00 is refunded and F/3 is corrected to €6.00.${comesTo}`,
    );
    expect(said("[data-take-off-facts]")).toBe(`${row}Stays on Full invoice F/3 €6.00`);
  });

  it("names the 2.00 the guests have paid as what the bill comes to", async () => {
    const guest = paymentOf({ applied: "2.00" });
    const balance = { ...billAt("4.00"), received: "2.00", payments: [guest] };
    const { said } = await openStep({ balance });
    expect(said("[data-keep-question]")).toBe(
      "€6.00 is refunded and F/3 is corrected to €4.00. This bill will come to €2.00 and close now.",
    );
    expect(said("[data-take-off-facts]")).toBe(
      "This bill comes to €2.00 Stays on Full invoice F/3 €4.00",
    );
  });

  it("says why cash is refused, shows the new amount when the bill changed, then asks for a PIN with Give cash refunds", async () => {
    const { takeOff, approvers, find, said, press, sent } = await openStep();
    takeOff.mockReset();
    takeOff
      .mockRejectedValueOnce({ code: "drawer.no_printer", status: 409 })
      .mockRejectedValueOnce({ code: "advance.keep_changed", status: 409, kept: "5.00" })
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockResolvedValue(undefined);
    await press('[data-way="cash"]');
    await press("[data-take-off-refund]");
    await vi.waitFor(() =>
      expect(said("[data-take-off-refusal]")).toBe("This device has no cash drawer assigned."),
    );
    await press('[data-way="outside_waitron"]');
    expect(said("[data-take-off-refusal]")).toBe("");
    await press("[data-take-off-refund]");
    await vi.waitFor(() => expect(said("[data-take-off-refusal]")).toBe("The bill changed."));
    expect(said("[data-keep-question]")).toContain(
      "€5.00 is refunded and F/3 is corrected to €5.00.",
    );
    await press("[data-take-off-refund]");
    const signIn = () =>
      find<HTMLElementTagNameMap["till-supervisor-override-dialog"]>(
        "till-supervisor-override-dialog",
      );
    await vi.waitFor(() => expect(signIn()).not.toBeNull());
    expect(approvers.mock.calls).toEqual([["sale.refund"]]);
    expect(signIn()!.reason).toBe("Enter a PIN with Give cash refunds permission");
    const override = { personId: "boss", pin: "1234" };
    signIn()!.dispatchEvent(new CustomEvent("override-confirm", { detail: override }));
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    const asked = { expectedKept: "5.00", refundDifference: "outside_waitron" };
    expect(sent().slice(1)).toEqual([
      ["sale-f3", asked],
      ["sale-f3", { ...asked, override }],
    ]);
  });

  it("goes back to Take off once a new balance shows nothing over, and sends no refund", async () => {
    const { el, find, said, press, sent } = await openStep();
    for (const outstanding of ["11.00", "6.00"]) {
      el.balance = billAt(outstanding);
      await el.updateComplete;
      expect(find("wt-top-bar")).toHaveProperty("heading", "Take off");
      expect(find("[data-take-off-refund]")).toBeNull();
      expect(said("[data-take-off-refusal]")).toBe("The bill changed.");
    }
    await press("[data-take-off-confirm]");
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    expect(sent()).toEqual([["sale-f3"]]);
  });

  it("on a till without a drawer asks under Cash where the money comes from, as the Refund window does", async () => {
    const refundDrawers = vi
      .fn<TillApi["refundDrawers"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([
        { id: "bar", name: "Bar" },
        { id: "side", name: "Side" },
      ]);
    const { takeOff, find, said, press } = await openStep({ refundDrawers });
    takeOff
      .mockReset()
      .mockRejectedValueOnce({ code: "drawer.assignment_changed", status: 409 })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({ code: "drawer.no_printer", status: 409 })
      .mockResolvedValue(undefined);
    const from = () => find<HTMLElementTagNameMap["wt-combobox"]>("[name=drawer]");
    const asks = (error: string) =>
      vi.waitFor(() => expect(from()).toMatchObject({ value: "", error, disabled: false }));
    const choose = (value: string) =>
      from()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    const refund = "[data-take-off-refund]";

    expect(said("[data-take-off-refusal]")).toBe("");
    await press('[data-way="cash"]');
    expect(said("[data-take-off-refusal]")).toBe(t("first_read.failed"));
    await press(refund);
    await vi.waitFor(() => expect(from()?.label).toBe("Cash from"));
    expect(said("[data-take-off-refusal]")).toBe("");
    await press('[data-way="outside_waitron"]');
    expect(from()).toBeNull();
    await press('[data-way="cash"]');
    await press(refund);
    await asks("");
    expect(from()?.invalid).toBe(true);
    expect(find(refund)).toHaveProperty("disabled", true);
    expect(takeOff).not.toHaveBeenCalled();
    choose("bar");
    await press(refund);
    await asks("That drawer is unavailable.");
    expect(said("[data-take-off-refusal]")).toBe("");
    choose("bar");
    await press(refund);
    await vi.waitFor(() => expect(from()).toMatchObject({ value: "bar", disabled: true }));
    const other = '[data-way="outside_waitron"]';
    await press(other);
    expect(find(other)).toMatchObject({ disabled: true, selected: false });
    expect(find(refund)).toHaveProperty("disabled", false);
    await press(refund);
    await vi.waitFor(() => expect(find(other)).toHaveProperty("disabled", false));
    await press(refund);
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    const asked = { expectedKept: "4.00", refundDifference: "cash", drawer: "bar" };
    expect(takeOff.mock.calls).toEqual([0, 1, 2, 3].map(() => ["sale-f3", asked]));
  });

  it("greys Cash once the till turns out to have no drawer, and records it outside Waitron", async () => {
    const { el, find, said, press, sent } = await openStep();
    await press('[data-way="cash"]');
    el.keep = { ...el.keep!, noDrawer: true };
    await el.updateComplete;
    expect(find('[data-way="cash"]')).toMatchObject({ disabled: true, selected: false });
    expect(said("[data-way-reason]")).toBe(t("refund_payout.no_drawer"));
    await press("[data-take-off-refund]");
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    const asked = { expectedKept: "4.00", refundDifference: "outside_waitron" };
    expect(sent()).toEqual([["sale-f3", asked]]);
  });

  it("sends after a PIN the cash refund that was pressed, though the till has since lost its drawer", async () => {
    const { el, takeOff, find, press, sent } = await openStep();
    takeOff
      .mockReset()
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockResolvedValue(undefined);
    await press('[data-way="cash"]');
    await press("[data-take-off-refund]");
    const signIn = () => find("till-supervisor-override-dialog");
    await vi.waitFor(() => expect(signIn()).not.toBeNull());
    el.keep = { ...el.keep!, noDrawer: true };
    await el.updateComplete;
    const override = { personId: "boss", pin: "1234" };
    signIn()!.dispatchEvent(new CustomEvent("override-confirm", { detail: override }));
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    const asked = { expectedKept: "4.00", refundDifference: "cash", override };
    expect(sent()).toEqual([["sale-f3", asked]]);
  });

  it("keeps the way and amounts it sent while no answer came, whatever the bill and till say since", async () => {
    const { el, takeOff, find, said, press } = await openStep();
    takeOff.mockReset().mockImplementationOnce(async () => {
      el.balance = { ...billAt("0.00"), bookingPaymentsWaiting: [] };
      el.takesCash = false;
      el.keep = { ...el.keep!, noDrawer: true };
      throw new TypeError("Failed to fetch");
    });
    await press('[data-way="cash"]');
    await press("[data-take-off-refund]");
    await vi.waitFor(() => expect(said("[data-take-off-refusal]")).toMatch(/may have been made/));
    expect(find('[data-way="cash"]')).toMatchObject({ disabled: true, selected: true });
    await press("[data-take-off-refund]");
    await vi.waitFor(() => expect(find("[data-take-off]")).toBeNull());
    expect(takeOff.mock.calls[1]).toEqual(takeOff.mock.calls[0]);
  });

  it.each(["working_order.not_open", "advance.not_waiting"])(
    "leaves only Stop on the slower of two tills, refused %s",
    async (code) => {
      const { el, takeOff, find, said, press } = await openStep();
      takeOff.mockReset().mockImplementation(async () => {
        el.balance = billAt("0.00");
        throw { code, status: 409 };
      });
      await press("[data-take-off-refund]");
      await vi.waitFor(() => expect(find("[data-take-off-refund]")).toBeNull());
      expect(find("[data-take-off-confirm]")).toBeNull();
      expect(said("[data-take-off-facts]")).toBe("Full invoice F/3 · Acme SL €10.00");
      expect(said("[data-take-off-refusal]")).toMatch(/no longer (open|waiting)/);
    },
  );
});
