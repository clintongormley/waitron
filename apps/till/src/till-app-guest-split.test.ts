import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dialog,
  flush,
  inDialog,
  money,
  paidScreen,
  readyBillCharge,
  resetBillPayDrafts,
  splitAmong,
  text,
} from "../test/bill-pay-app.js";
import {
  amount,
  boxOf,
  charge,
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
import { setLocale, t } from "./i18n/t.js";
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
  await dialog(el)!.keep!.reread();
  await flush(el);
}

const paid = (el: TillApp) => expect.poll(() => paidScreen(el)).not.toBeNull();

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
    box.api.getBillBalance.mockImplementation(() => new Promise(() => {}));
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
