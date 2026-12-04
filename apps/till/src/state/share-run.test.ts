import { describe, expect, it } from "vitest";
import { ShareRun, type ShareTaken } from "./share-run.js";

const received = (): ShareTaken => ({});
const card = (): ShareTaken => ({ pending: "10.00" });
const settled = (): ShareTaken => ({ settled: true });

function paidShare(
  run: ShareRun,
  of: number,
  applied: string,
  taken: ShareTaken,
  method: "card" | "cash" = "card",
  tip = "0.00",
  ownReceipt = false,
): ShareTaken {
  run.sending(of, applied, method, tip, ownReceipt);
  run.taken(taken);
  return taken;
}

describe("ShareRun", () => {
  it("holds nothing before a share is paid", () => {
    const run = new ShareRun();

    expect(run.of).toBeNull();
    expect(run.paidCount).toBe(0);
    expect(run.left).toBe(0);
    expect(run.paid).toEqual([]);
    expect(run.cardInProgress).toBe(false);
  });

  it("starts at the count the first share was split among and keeps each guest's applied amount", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", received());

    expect(run.of).toBe(3);
    expect(run.paidCount).toBe(1);
    expect(run.left).toBe(2);
    expect(run.paid).toEqual([{ amount: "24.44", method: "card", tip: "0.00", state: "received" }]);
  });

  it("keeps how each guest paid, the tip they left and whether they asked for their own receipt", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", received(), "card", "2.44");
    paidShare(run, 2, "24.43", received(), "cash", "0.00", true);

    expect(run.paid).toEqual([
      { amount: "24.44", method: "card", tip: "2.44", state: "received" },
      { amount: "24.43", method: "cash", tip: "0.00", state: "received", ownReceipt: true },
    ]);
  });

  it("counts the next share when it is split among the guests left", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", received());
    paidShare(run, 2, "24.43", card());

    expect(run.of).toBe(3);
    expect(run.paidCount).toBe(2);
    expect(run.left).toBe(1);
    expect(run.paid).toEqual([
      { amount: "24.44", method: "card", tip: "0.00", state: "received" },
      { amount: "24.43", method: "card", tip: "0.00", state: "card" },
    ]);
  });

  it("starts again at a share split among another count", () => {
    const run = new ShareRun();
    const first = paidShare(run, 3, "24.44", card());
    paidShare(run, 4, "12.22", received());

    expect(run.of).toBe(4);
    expect(run.paid).toEqual([{ amount: "12.22", method: "card", tip: "0.00", state: "received" }]);
    expect(run.counts(first)).toBe(false);
  });

  it("ends at a payment that is not a share", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", card());
    run.sending(null, "5.00", "cash", "0.00", false);
    run.taken(received());

    expect(run.of).toBeNull();
    expect(run.paid).toEqual([]);
    expect(run.cardInProgress).toBe(false);
  });

  it("leaves the run alone at a payment the balance already included", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", received());
    run.sending(null, "5.00", "cash", "0.00", false);
    run.taken(settled());

    expect(run.of).toBe(3);
    expect(run.paidCount).toBe(1);
  });

  it("counts a payment taken only once for the share sent before it", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", received());
    run.taken(received());

    expect(run.of).toBeNull();
  });

  it("marks a card in progress received once it is charged", () => {
    const run = new ShareRun();
    const taken = paidShare(run, 2, "36.65", card());

    expect(run.cardInProgress).toBe(true);
    expect(run.counts(taken)).toBe(true);
    run.received(taken, null);

    expect(run.cardInProgress).toBe(false);
    expect(run.counts(taken)).toBe(false);
    expect(run.paid).toEqual([{ amount: "36.65", method: "card", tip: "0.00", state: "received" }]);
    expect(run.paidCount).toBe(1);
  });

  it("ignores a received card it never counted", () => {
    const run = new ShareRun();
    paidShare(run, 2, "36.65", card());
    run.received(card(), null);

    expect(run.cardInProgress).toBe(true);
  });

  it("forgets everything when it ends", () => {
    const run = new ShareRun();
    const taken = paidShare(run, 3, "24.44", card());
    run.end();

    expect(run.of).toBeNull();
    expect(run.left).toBe(0);
    expect(run.paid).toEqual([]);
    expect(run.counts(taken)).toBe(false);
  });

  it("keeps the guests paid when the count changes, and the next share continues it", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", {});
    run.regroup(5);

    expect(run.of).toBe(5);
    expect(run.left).toBe(4);
    paidShare(run, 4, "12.22", {});
    expect(run.paid).toEqual([
      { amount: "24.44", method: "card", tip: "0.00", state: "received" },
      { amount: "12.22", method: "card", tip: "0.00", state: "received" },
    ]);
  });

  it("starts no record when the count changes outside one", () => {
    const run = new ShareRun();
    run.regroup(4);

    expect(run.of).toBeNull();
  });

  it("takes a paid guest's amount and tip from their payment once the bill lists it", () => {
    const run = new ShareRun();
    paidShare(run, 3, "24.44", { paymentId: "p1" }, "card", "2.00");
    paidShare(run, 2, "24.43", { paymentId: "p2" });
    run.recorded([
      { id: "p1", applied: "23.44", tip: "1.00" },
      { id: "p9", applied: "20.00", tip: "0.00" },
    ]);

    expect(run.paid).toEqual([
      { amount: "23.44", method: "card", tip: "1.00", state: "received", paymentId: "p1" },
      { amount: "24.43", method: "card", tip: "0.00", state: "received", paymentId: "p2" },
    ]);
  });

  it("keeps the own receipt the payment asked for when the same request is sent again", () => {
    const run = new ShareRun();
    run.sending(3, "24.44", "card", "0.00", true);
    run.sending(3, "24.44", "card", "0.00", null);
    run.taken(received());

    expect(run.paid[0]?.ownReceipt).toBe(true);
  });

  it("a resend keeps the first send's own invoice for the Paid line", () => {
    const acme = {
      name: "Acme SL",
      delivery: { by: "email", address: "acme@example.com" },
      receiptAllowed: true,
    } as const;
    const run = new ShareRun();
    run.sending(3, "24.44", "card", "0.00", true, acme);
    run.sending(3, "24.44", "card", "0.00", null, null);
    const taken = card();
    run.taken(taken, { kind: "ready", id: "p1", name: "Bar" });
    run.received(taken, { kind: "ready", id: "p1", name: "Bar" });

    expect(run.paid[0]?.invoice).toEqual(acme);
  });

  it("keeps the receipt printer the device had when each guest's payment was answered", () => {
    const run = new ShareRun();
    run.sending(3, "24.44", "card", "0.00", true);
    run.taken(received(), { kind: "ready", id: "p1", name: "Bar" });
    paidShare(run, 2, "24.43", received());

    expect(run.paid.map((share) => share.printer)).toEqual([
      { kind: "ready", id: "p1", name: "Bar" },
      undefined,
    ]);
  });

  it("names the receipt printer the device has when a card in progress is received, not when it reached the reader", () => {
    const run = new ShareRun();
    run.sending(3, "24.44", "card", "0.00", true);
    const first = card();
    run.taken(first, { kind: "ready", id: "p1", name: "Bar" });
    run.sending(2, "24.43", "card", "0.00", true);
    const second = card();
    run.taken(second, { kind: "ready", id: "p1", name: "Bar" });
    run.received(first, { kind: "switched_off", id: "p1", name: "Bar" });
    run.received(second, null);

    expect(run.paid.map((share) => share.printer)).toEqual([
      { kind: "switched_off", id: "p1", name: "Bar" },
      undefined,
    ]);
  });

  it("hands out copies of the paid guests", () => {
    const run = new ShareRun();
    const taken = paidShare(run, 2, "36.65", card());
    const shown = run.paid;
    run.received(taken, null);

    expect(shown).toEqual([{ amount: "36.65", method: "card", tip: "0.00", state: "card" }]);
  });
});
