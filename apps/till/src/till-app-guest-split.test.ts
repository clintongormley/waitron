import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  billOf,
  cardPaymentOf,
  closeBillPay,
  dialog,
  emit,
  flush,
  inDialog,
  money,
  paidScreen,
  readyBillCharge,
  resetBillPayDrafts,
  showBillFooter,
  splitAmong,
  tableOrder,
  text,
} from "../test/bill-pay-app.js";
import {
  amount,
  boxOf,
  charge,
  changeTip,
  chosen,
  guest,
  guestAsked,
  next,
  openPay,
  splitShown,
  tap,
  tipRow,
  tipTaken,
  wholeBillTip,
} from "../test/guest-share-app.js";
import { codeMessage } from "./i18n/codes.js";
import { setLocale, t } from "./i18n/t.js";
import { moneyPlus } from "./state/bill-payment.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";

usePressClock();

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

type Box = ReturnType<typeof boxOf>;

/** €100.00 that four guests split on their phones, with a tip of `tip`, `paid` of them having paid. */
function splitByPhone(paid = 1, tip: string | null = "10.00"): Box {
  const box = boxOf();
  box.bill.total = "100.00";
  box.phones.split = { people: 4, tip };
  for (let n = 0; n < paid; n += 1) box.phonePays();
  return box;
}

async function openSplit(el: TillApp): Promise<void> {
  if (guest(el)) await tap(el, "[data-guest-skip]");
  inDialog(el, '[data-quiet-pay-way="share"]')!.click();
  await expect.poll(() => splitShown(el)).not.toBeNull();
  await splitShown(el)!.updateComplete;
}

const inSplit = (el: TillApp, selector: string) =>
  splitShown(el)!.shadowRoot!.querySelector(selector);
const people = (el: TillApp) => splitShown(el)!.shadowRoot!.querySelector("wt-stepper")!;
const question = (el: TillApp) => text(inSplit(el, "[data-split-question]"));

async function start(el: TillApp): Promise<void> {
  inSplit(el, "[data-split-start]")!.shadowRoot!.querySelector("button")!.click();
  await flush(el);
}

/** Pay on Guest 1's share of the phones' split, the box having priced it. */
async function onGuest1(box: Box, options = {}): Promise<TillApp> {
  const el = await openPay(box, options);
  await openSplit(el);
  await start(el);
  await readyBillCharge(el);
  return el;
}

async function reread(el: TillApp): Promise<void> {
  await dialog(el)!.rereadBalance!();
  await flush(el);
}

/** Split equally's Start pressed on 4 guests still to pay, `first` having run once it was open. */
async function startAmong4(box: Box, options = {}, first = () => {}): Promise<TillApp> {
  const el = await openPay(box, options);
  await openSplit(el);
  first();
  await splitAmong(el, 4, { guestAsked: true });
  return el;
}

/** The box takes the next count at once; its answer waits for the function returned. */
function holdCount(box: Box): () => void {
  const change = box.api.changeGuestSplit.getMockImplementation()!;
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  box.api.changeGuestSplit.mockImplementationOnce(async (...asked) => {
    const bill = await change(...asked);
    return held.then(() => bill);
  });
  return answer;
}

const countsSent = (box: Box) => box.api.changeGuestSplit.mock.calls.map(([, , asked]) => asked);
const startButton = (el: TillApp) =>
  inSplit(el, "[data-split-start]") as HTMLElementTagNameMap["wt-button"];

const paid = (el: TillApp) => expect.poll(() => paidScreen(el)).not.toBeNull();

it("shares the initial count on Start even when the waiter leaves it unchanged", async () => {
  const box = boxOf();
  const el = await openPay(box);
  await openSplit(el);
  const initial = people(el).value;
  await start(el);
  expect(countsSent(box)).toEqual([{ people: initial, paid: 0 }]);
});

describe("the split guests started on their phones, opened on the till", () => {
  it.each([
    ["a phone", true],
    ["a wide till", false],
  ])(
    "opens at the guests left and takes the next one's share and tip on %s",
    async (_on, phone) => {
      const box = splitByPhone();
      const el = await openPay(box, { phone });
      await openSplit(el);
      expect(question(el)).toBe(t("split_equally.question_left"));
      expect(people(el).value).toBe(3);
      expect(splitShown(el)!.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toContain(
        money("75.00"),
      );

      await start(el);
      await tipTaken(el, 1, 3, "2.50");
      expect(box.api.changeGuestSplit).not.toHaveBeenCalled();
      expect(amount(el)).toBe(money("27.50"));
      await charge(el);
      await paid(el);
      expect(box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({ shareOf: 3, applied: "25.00", addedTip: "2.50" });
    },
  );

  it("asks the next guest for no tip when Next is pressed straight after a payment", async () => {
    const box = splitByPhone();
    const el = await onGuest1(box);
    const read = box.api.getBillBalance.getMockImplementation()!;
    box.api.getBillBalance.mockImplementation(() => new Promise(() => {}));
    box.api.getBillBalance.mockImplementationOnce(read);
    await charge(el);
    await next(el);
    await tipTaken(el, 2, 3, "2.50");
  });

  it("follows a guest who pays by phone while Pay is open", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    box.phones.split = { people: 5, tip: "12.00" };
    box.phonePays();
    box.phonePays();
    await reread(el);
    await tipTaken(el, 1, 3, "2.40");
    await expect.poll(() => amount(el)).toBe(money("22.40"));

    await charge(el);
    await paid(el);
    box.phonePays();
    await reread(el);
    await paid(el);
    await next(el);
    await tipTaken(el, 2, 2, "2.40");
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(2);
    expect(box.sent()[1]).toMatchObject({ shareOf: 1, applied: "20.00", addedTip: "2.40" });
  });

  it("keeps each guest this till took, though a phone pays while a payment is being sent", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    await charge(el);
    await next(el);
    await readyBillCharge(el);
    const take = box.api.takeBillPayment.getMockImplementation()!;
    let answer = () => {};
    box.api.takeBillPayment.mockImplementationOnce(async (id, request) => {
      const taken = await take(id, request);
      await new Promise<void>((resolve) => (answer = resolve));
      return taken;
    });
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(2);
    box.phonePays();
    await reread(el);
    answer();
    await paid(el);
    await reread(el);
    await next(el);
    await tipTaken(el, 3, 3, "2.50");
  });

  it("counts a guest who paid by phone just before the till's own payment was answered", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    const take = box.api.takeBillPayment.getMockImplementation()!;
    box.api.takeBillPayment.mockImplementationOnce(async (id, request) => {
      const taken = await take(id, request);
      box.phonePays();
      const balance = await box.api.getBillBalance();
      box.api.getBillBalance.mockImplementation(() => new Promise(() => {}));
      return { ...taken, balance };
    });
    await charge(el);
    await next(el);
    await tipTaken(el, 2, 3, "2.50");
  });

  it("closes from Paid without asking about unsaved changes once a phone has paid too", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    await charge(el);
    await paid(el);
    box.phonePays();
    await reread(el);
    await dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.requestClose("navigation");
    await expect.poll(() => dialog(el)).toBeNull();
  });

  it.each(["Charge", "Start"])(
    "sends nothing when a phone has paid since the till's last read before %s, then the box's share",
    async (press) => {
      const box = splitByPhone(0);
      box.bill.total = "73.30";
      const el = await openPay(box);
      await openSplit(el);
      if (press === "Start") box.phonePays();
      await start(el);
      if (press === "Charge") {
        await tipTaken(el, 1, 4, "2.50");
        await readyBillCharge(el);
        box.phonePays();
        await charge(el);
      }
      await tipTaken(el, 1, 3, "2.50");
      await expect.poll(() => amount(el)).toBe(money("20.83"));
      expect(box.sent()).toEqual([]);
      expect(dialog(el)!.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
        press === "Charge" ? "The bill changed while you were paying." : "",
      );

      await charge(el);
      await paid(el);
      expect(box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({ shareOf: 3, applied: "18.33", addedTip: "2.50" });
    },
  );

  it.each([
    ["the number of people", { people: 3, tip: "10.00" }, 3, "33.34", "3.34"],
    ["only the tip", { people: 4, tip: "20.00" }, 4, "25.00", "5.00"],
  ])(
    "sends nothing when a phone has changed %s before Charge, then the new share and tip",
    async (_what, changed, of, applied, tip) => {
      const box = splitByPhone(0);
      const el = await onGuest1(box);
      await tipTaken(el, 1, 4, "2.50");
      box.phones.split = changed;
      await charge(el);
      expect(box.sent()).toEqual([]);
      await tipTaken(el, 1, of, tip);
      await expect.poll(() => amount(el)).toBe(money(moneyPlus(applied, tip)));
      expect(dialog(el)!.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
        "The bill changed while you were paying.",
      );

      await charge(el);
      await paid(el);
      expect(box.sent()).toMatchObject([{ shareOf: of, applied, addedTip: tip }]);
    },
  );

  it("sends nothing when a phone pays just after the box prices the share at Charge", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    const price = box.api.previewBillPayment.getMockImplementation()!;
    box.api.previewBillPayment.mockImplementationOnce(async (...asked) => {
      const priced = await price(...asked);
      box.phonePays();
      return priced;
    });
    await charge(el);
    await tipTaken(el, 1, 3, "2.50");
    expect(box.sent()).toEqual([]);
  });

  it("sends nothing when the bill cannot be read again at Charge", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    box.api.getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await charge(el);
    await flush(el);
    expect(box.sent()).toEqual([]);
    expect(dialog(el)!.refusal).toMatchObject({ code: "unread" });
  });

  it("sends the tip the waiter changed in one Charge while the split stands", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    await changeTip(el, 1, 4);
    await tap(el, '[data-guest-tip="15"]');
    await tipTaken(el, 1, 4, "3.75");
    await charge(el);
    await paid(el);
    expect(box.sent()).toMatchObject([{ shareOf: 4, applied: "25.00", addedTip: "3.75" }]);
  });

  it("opens at 1 for the last guest and takes exactly what is owed", async () => {
    const box = splitByPhone(3);
    const el = await openPay(box);
    await openSplit(el);
    expect(people(el).value).toBe(1);
    await start(el);
    await tipTaken(el, 1, 1, "2.50");
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ shareOf: 1, applied: "25.00", addedTip: "2.50" });
  });

  it("asks how many are still to pay beside the guest this till has taken", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    await charge(el);
    await paid(el);
    box.phonePays();
    await reread(el);
    inDialog(el, "[data-paid-change-count]")!.click();
    await expect.poll(() => splitShown(el)).not.toBeNull();
    await splitShown(el)!.updateComplete;
    expect(question(el)).toBe(t("split_equally.question_left"));
    expect(people(el).value).toBe(2);
    expect(splitShown(el)!.paid).toHaveLength(1);
    await splitAmong(el, 2, { guestAsked: true });
    await tipTaken(el, 2, 3, "2.50");
    expect(box.sent()).toHaveLength(1);
  });

  it("takes on a split phones start while the till is on Guest 2 of its own", async () => {
    const box = boxOf();
    box.bill.total = "100.00";
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await splitAmong(el, 4);
    await charge(el);
    await next(el);
    await guestAsked(el, 2, 4);
    await tap(el, "[data-guest-skip]");
    await readyBillCharge(el);
    box.phones.split = { people: 6, tip: null };
    await reread(el);
    await guestAskedNobody(el, 2, 6);
    await expect.poll(() => amount(el)).toBe(money("15.00"));
    expect(dialog(el)!.shadowRoot!.querySelector("wt-share-list")!.shares[0]!.state).toBe("paid");
    expect(box.sent()).toHaveLength(1);
  });

  it("sends a changed count once, then takes the box's new share and tip", async () => {
    const box = splitByPhone();
    const el = await startAmong4(box);
    await tipTaken(el, 1, 4, "1.88");
    expect(countsSent(box)).toEqual([{ people: 4, paid: 1 }]);
    await charge(el);
    await paid(el);
    expect(box.sent()).toMatchObject([{ shareOf: 4, applied: "18.75", addedTip: "1.88" }]);
  });

  it("sends only those still to pay beside a guest this till has taken", async () => {
    const box = splitByPhone(0);
    const el = await onGuest1(box);
    await charge(el);
    await paid(el);
    inDialog(el, "[data-paid-change-count]")!.click();
    await expect.poll(() => splitShown(el)).not.toBeNull();
    box.phonePays();
    await splitAmong(el, 4, { guestAsked: true });
    // The box counts out the guest who paid by phone since the till's last read.
    await tipTaken(el, 2, 4, "1.67");
    expect(countsSent(box)).toEqual([{ people: 4, paid: 1 }]);
  });

  it.each([
    ["refused", { code: "device.forbidden_action", action: "pay" }, "device.forbidden_action"],
    ["not answered", new TypeError("Failed to fetch"), "server.internal"],
  ])("keeps the screen and the number when the count is %s", async (_what, error, says) => {
    const box = splitByPhone();
    box.api.changeGuestSplit.mockRejectedValueOnce(error);
    const el = await startAmong4(box);
    await expect.poll(() => text(inSplit(el, "[data-error]"))).toBe(codeMessage(says));
    expect(people(el).value).toBe(4);
    const answer = holdCount(box);
    await start(el);
    expect(inSplit(el, "[data-error]")).toBeNull();
    answer();
    await tipTaken(el, 1, 4, "1.88");
  });

  it("keeps the new count when a read sent before its answer arrives after it", async () => {
    const box = splitByPhone();
    const el = await openPay(box);
    await openSplit(el);
    const old = await box.api.getBillBalance();
    let answer = () => {};
    box.api.getBillBalance.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(old))),
    );
    const read = reread(el);
    await splitAmong(el, 4, { guestAsked: true });
    await tipTaken(el, 1, 4, "1.88");
    const reads = box.api.getBillBalance.mock.calls.length;
    answer();
    await read;
    await tipTaken(el, 1, 4, "1.88");
    expect(box.api.getBillBalance.mock.calls.length).toBe(reads + 1);
  });

  it("stays closed when Back is pressed while the count is being sent", async () => {
    const box = splitByPhone();
    const answer = holdCount(box);
    const el = await startAmong4(box);
    expect(startButton(el)).toMatchObject({ loading: true, disabled: false });
    expect(people(el).disabled).toBe(true);
    await start(el);
    expect(countsSent(box)).toHaveLength(1);
    emit(splitShown(el)!, "split-equally-back");
    await expect.poll(() => splitShown(el)).toBeNull();
    answer();
    await flush(el);
    expect(splitShown(el)).toBeNull();
    expect(dialog(el)!.balance!.split!.left).toBe(4);
    await openSplit(el);
    expect(people(el).value).toBe(4);
    expect(startButton(el)).toMatchObject({ loading: false, disabled: false });
  });

  it("sends a count changed twice, each beside the guests paid", async () => {
    const box = splitByPhone();
    const el = await startAmong4(box);
    await tipTaken(el, 1, 4, "1.88");
    await splitAmong(el, 5, { guestAsked: true });
    await tipTaken(el, 1, 5, "1.50");
    await expect.poll(() => amount(el)).toBe(money("16.50"));
    expect(countsSent(box)).toEqual([
      { people: 4, paid: 1 },
      { people: 5, paid: 1 },
    ]);
  });

  it("keeps the later count when the answer to an earlier one arrives after it", async () => {
    const box = splitByPhone();
    const answer = holdCount(box);
    const el = await startAmong4(box);
    emit(splitShown(el)!, "split-equally-back");
    await expect.poll(() => splitShown(el)).toBeNull();
    await openSplit(el);
    await splitAmong(el, 5, { guestAsked: true });
    await tipTaken(el, 1, 5, "1.50");
    answer();
    await flush(el);
    expect(dialog(el)!.balance!.split!.left).toBe(5);
    await tipTaken(el, 1, 5, "1.50");
  });

  it("leaves another bill opened meanwhile as it is", async () => {
    const box = splitByPhone();
    const answer = holdCount(box);
    const other = boxOf();
    other.bill.id = "wo-5";
    const el = await startAmong4(box, {
      api: {
        getBillBalance: (id: string) => (id === "wo-5" ? other : box).api.getBillBalance(),
        getPartyBills: async () => [billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })],
      },
    });
    await closeBillPay(el);
    emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);
    await showBillFooter(tableOrder(el)!);
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
    await openSplit(el);
    answer();
    await flush(el);
    expect(splitShown(el)!.left).toBe("73.30");
  });

  it("goes on with the waiter's number when the phones' split has ended, while money is owed", async () => {
    const box = splitByPhone();
    const el = await startAmong4(box, {}, () => (box.phones.split = null));
    await guestAsked(el, 1, 4);
  });

  it("does not go on when nothing is owed any more", async () => {
    const box = splitByPhone();
    const rest = cardPaymentOf({ id: "rest", applied: "75.00", state: "pending" });
    const el = await startAmong4(box, {}, () => box.payments.push(rest));
    await expect.poll(() => dialog(el)!.balance!.outstanding).toBe("0.00");
    await flush(el);
    expect(splitShown(el)).not.toBeNull();
    expect(startButton(el)).toMatchObject({ loading: false, disabled: true });
  });

  it("asks each guest, with nothing chosen, when no tip was chosen anywhere", async () => {
    const el = await openPay(splitByPhone(1, null));
    await openSplit(el);
    await start(el);
    await guestAsked(el, 1, 3);
    expect(chosen(el)).toBeNull();
  });

  it("takes 10% picked on the till where the phones chose no tip", async () => {
    const el = await openPay(splitByPhone(0, null));
    await wholeBillTip(el, 10);
    await openSplit(el);
    await start(el);
    await tipTaken(el, 1, 4, "2.50");
  });
});

/** Waits for guest `n` of `of`'s Pay with no tip under their share, nobody having been asked. */
async function guestAskedNobody(el: TillApp, n: number, of: number): Promise<void> {
  await expect
    .poll(() => dialog(el)?.shadowRoot?.querySelector("wt-top-bar")?.heading)
    .toBe(`Guest ${n} of ${of}`);
  expect(guest(el)).toBeNull();
  expect(tipRow(el)).toBeNull();
}
