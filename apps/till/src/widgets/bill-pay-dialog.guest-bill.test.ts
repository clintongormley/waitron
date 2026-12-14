import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { guestBillLabelsFor } from "@waitron/country-packs";
import type { WtTopBar } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { TillSplitEqually } from "./split-equally.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { GuestBillView } from "../state/guest-bill.js";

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
const payment = (id: string, applied: string, over: Partial<BillPaymentView> = {}) =>
  ({
    id,
    submissionId: `sub-${id}`,
    kind: "share",
    shareOf: 3,
    method: "card",
    entry: "reader",
    applied,
    tip: "0.00",
    tendered: null,
    change: null,
    state: "received",
    createdAt: "2026-11-28T20:00:00Z",
    receivedAt: "2026-11-28T20:00:00Z",
    refunds: [],
    ...over,
  }) satisfies BillPaymentView;

/** A table's Pay, on a till unless `phone`. */
const mount = (phone: boolean, over: Partial<TillBillPayDialog> = {}) =>
  mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    way: "whole",
    billName: "Bill 1",
    tableName: "Table 4",
    receiptGuests: 3,
    tipsEnabled: false,
    balance: balanceOf(),
    lines: [],
    quoteContext: "table bill",
    ...(phone
      ? {
          handheld: true,
          takesReaderCard: true,
          cardReader: "stripe_terminal",
        }
      : { cardReader: "simulator", takesManualCard: true }),
    fixedReader: { name: "Reader 1" },
    ...over,
  }).then(({ el }) => el);

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const paid = (el: TillBillPayDialog) => root(el).querySelector<TillPaidScreen>("till-paid-screen");
const split = (el: TillBillPayDialog) =>
  root(el).querySelector<TillSplitEqually>("till-split-equally");

async function settle(el: TillBillPayDialog): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    await split(el)?.updateComplete;
    await paid(el)?.updateComplete;
  }
}

function capture<T>(el: TillBillPayDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

async function choose(el: TillBillPayDialog, way: string): Promise<void> {
  root(el).querySelector<HTMLElement>(`[data-quiet-pay-way="${way}"]`)!.click();
  await settle(el);
}

/** Answers the latest quote with `applied`, presses Charge, and answers it as the app does. */
async function pay(
  el: TillBillPayDialog,
  quotes: TablePayQuoteRequest[],
  applied: string,
  balance: Partial<BillBalance>,
  taken: TillBillPayDialog["taken"],
  beforeCharge?: string,
): Promise<WtTopBar | null> {
  await expect.poll(() => quotes.length).toBeGreaterThan(0);
  el.checkedQuote = {
    request: quotes.at(-1)!,
    preview: { kind: "allocated", applied, tip: "0.00", change: null, charged: applied },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await settle(el);
  if (beforeCharge !== undefined) {
    root(el).querySelector<HTMLElement>(beforeCharge)!.click();
    await settle(el);
  }
  const confirms = capture(el, "bill-pay-confirm");
  root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
  await settle(el);
  expect(confirms).toHaveLength(1);
  el.busy = true;
  el.readerPaymentInFlight = true;
  await settle(el);
  const waiting = root(el).querySelector("wt-top-bar");
  el.readerPaymentInFlight = false;
  el.busy = false;
  el.balance = balanceOf(balance);
  el.taken = taken;
  await settle(el);
  return waiting;
}

async function started(phone: boolean, over: Partial<TillBillPayDialog> = {}) {
  const el = await mount(phone, over);
  const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  return { el, quotes };
}

async function takeAmount(
  el: TillBillPayDialog,
  quotes: TablePayQuoteRequest[],
  paymentId: string | null = "p1",
  facts: Partial<BillPaymentView> = {},
): Promise<void> {
  await choose(el, "contribution");
  await enterAmount(el);
  await pay(
    el,
    quotes,
    "20.00",
    {
      received: "20.00",
      outstanding: "53.30",
      payments: [payment("p1", "20.00", { kind: "contribution", shareOf: null, ...facts })],
    },
    paymentId === null ? { change: null } : { change: null, paymentId },
  );
}

async function enterAmount(el: TillBillPayDialog): Promise<void> {
  const input = root(el)
    .querySelector('wt-price-input[name="amount"]')!
    .shadowRoot!.querySelector("input")!;
  input.value = "20.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
  root(el).querySelector<HTMLElement>("[data-amount-continue]")!.click();
  await settle(el);
}

describe("till-bill-pay-dialog: the guest's bill", () => {
  const guestBill: GuestBillView = {
    venueName: "Casa Delgado",
    table: "4",
    shownAt: "2026-11-26T20:58:00.000Z",
    languages: ["en-GB"],
    language: "en-GB",
    rows: [],
    billDiscounts: [],
    total: "73.30",
    failed: false,
  };
  const shown = (el: TillBillPayDialog) => root(el).querySelector("till-guest-bill");

  it("opens on the guest's bill, named by its heading", async () => {
    const el = await mount(true, { guestBill });
    await settle(el);

    expect(shown(el)).not.toBeNull();
    expect(root(el).querySelector("[data-quiet-pay]")).toBeNull();
    expect(root(el).querySelector("wt-dialog")).toMatchObject({
      fullScreen: true,
      ariaLabel: "Here is your bill",
    });
  });

  it("names itself by the guest's step: Leave a tip on step 2, the custom amount's heading on step 3, each step before it again on Back", async () => {
    const el = await mount(true, { guestBill, tipsEnabled: true });
    await settle(el);
    const press = async (selector: string) => {
      await shown(el)!.updateComplete;
      shown(el)!
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await settle(el);
    };
    const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;

    await press("[data-guest-leave-tip]");
    expect(name()).toBe("Your bill");
    await press("[data-guest-custom]");
    expect(name()).toBe("How much would you like to pay?");
    await press("[data-guest-custom-back]");
    expect(name()).toBe("Your bill");
    await press("[data-guest-tip-back]");
    expect(name()).toBe("Here is your bill");
    await press("[data-guest-leave-tip]");
    el.guestBill = null;
    await settle(el);
    el.guestBill = guestBill;
    await settle(el);
    expect(name()).toBe("Here is your bill");
  });

  it("keeps the tip's step in Pay's history: entered on Leave a tip?, left by Back, retired by Done, a withdrawn tip or a withdrawn bill", async () => {
    const calls: string[] = [];
    const log = (call: string, phase: string) => {
      if (phase.startsWith("guest-")) calls.push(`${call} ${phase}`);
    };
    const payHistory = {
      enterSplit: (otherwise?: () => void) => (otherwise?.(), false),
      leaveSplit: (otherwise?: () => void) => (otherwise?.(), false),
      startShare: () => {},
      enterPayChild: (phase: string) => (log("enter", phase), true),
      backFromPayChild: (phase: string) => (log("back", phase), true),
      retirePayChild: (phase: string) => log("retire", phase),
    };
    const el = await mount(true, { guestBill, tipsEnabled: true, payHistory });
    await settle(el);
    const press = async (selector: string) => {
      await shown(el)!.updateComplete;
      shown(el)!
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await settle(el);
    };
    const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;

    await press("[data-guest-leave-tip]");
    await press("[data-guest-tip-back]");
    expect(calls).toEqual(["enter guest-tip", "back guest-tip"]);
    expect(name()).toBe("Your bill");
    el.leavePayChild("guest-tip");
    await settle(el);
    expect(name()).toBe("Here is your bill");

    calls.length = 0;
    await press("[data-guest-leave-tip]");
    el.tipsEnabled = false;
    await settle(el);
    expect(calls).toEqual(["enter guest-tip", "retire guest-tip"]);
    expect(name()).toBe("Here is your bill");

    calls.length = 0;
    el.tipsEnabled = true;
    await settle(el);
    await press("[data-guest-leave-tip]");
    el.guestBill = null;
    await settle(el);
    expect(calls).toEqual(["enter guest-tip", "retire guest-tip"]);
    el.guestBill = guestBill;

    calls.length = 0;
    await settle(el);
    await press("[data-guest-leave-tip]");
    await press('[data-guest-tip="10"]');
    expect(calls).toEqual(["enter guest-tip", "retire guest-tip"]);
  });

  it("keeps the custom amount's step in Pay's history: entered on Other amount, left by Back with the typed total kept", async () => {
    const calls: string[] = [];
    const log = (call: string, phase: string) => {
      if (phase.startsWith("guest-")) calls.push(`${call} ${phase}`);
    };
    const payHistory = {
      enterSplit: (otherwise?: () => void) => (otherwise?.(), false),
      leaveSplit: (otherwise?: () => void) => (otherwise?.(), false),
      startShare: () => {},
      enterPayChild: (phase: string) => (log("enter", phase), true),
      backFromPayChild: (phase: string) => (log("back", phase), true),
      retirePayChild: (phase: string) => log("retire", phase),
    };
    const el = await mount(true, { guestBill, tipsEnabled: true, payHistory });
    await settle(el);
    const guest = () => shown(el)!.shadowRoot!;
    const press = async (selector: string) => {
      await shown(el)!.updateComplete;
      guest().querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
      await settle(el);
    };
    const key = async (name: string) => {
      guest()
        .querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${name}"]`)!
        .click();
      await settle(el);
    };
    const typed = () =>
      guest().querySelector("wt-price-input")!.shadowRoot!.querySelector("input")!.value;
    const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;

    await press("[data-guest-leave-tip]");
    await press("[data-guest-custom]");
    await key("8");
    await key("0");
    await press("[data-guest-custom-back]");
    expect(calls).toEqual(["enter guest-tip", "enter guest-custom", "back guest-custom"]);
    expect(name()).toBe("How much would you like to pay?");
    el.leavePayChild("guest-custom");
    await settle(el);
    expect(name()).toBe("Your bill");
    expect(guest().querySelectorAll("[data-guest-tip]")).toHaveLength(3);
    await press("[data-guest-custom]");
    expect(typed()).toBe("80.00");
  });

  it("goes back to the guest's bill when the tip can no longer be taken, and stays there when it can again", async () => {
    const el = await mount(true, { guestBill, tipsEnabled: true });
    await settle(el);
    const guest = () => shown(el)!.shadowRoot!;
    const press = async (selector: string) => {
      await shown(el)!.updateComplete;
      guest().querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
      await settle(el);
    };
    const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;
    await press("[data-guest-leave-tip]");
    await press('[data-guest-tip="10"]');

    el.tipsEnabled = false;
    await settle(el);
    expect(name()).toBe("Here is your bill");
    expect(guest().querySelector("[data-guest-tip]")).toBeNull();
    el.tipsEnabled = true;
    await settle(el);
    expect(name()).toBe("Here is your bill");
    expect(guest().querySelector("[data-guest-tip]")).toBeNull();
    expect(guest().querySelector("[data-guest-leave-tip]")).not.toBeNull();
  });

  it("keeps the tip step while only Other amount is available, and retires it at a zero bill", async () => {
    const calls: string[] = [];
    const log = (call: string, phase: string) => {
      if (phase === "guest-tip") calls.push(`${call} ${phase}`);
    };
    const payHistory = {
      enterSplit: (otherwise?: () => void) => (otherwise?.(), false),
      leaveSplit: (otherwise?: () => void) => (otherwise?.(), false),
      startShare: () => {},
      enterPayChild: (phase: string) => (log("enter", phase), true),
      backFromPayChild: (phase: string) => (log("back", phase), true),
      retirePayChild: (phase: string) => log("retire", phase),
    };
    const el = await mount(true, { guestBill, tipsEnabled: true, payHistory });
    await settle(el);
    const guest = () => shown(el)!.shadowRoot!;
    const press = async (selector: string) => {
      await shown(el)!.updateComplete;
      guest().querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
      await settle(el);
    };
    const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;
    await press("[data-guest-leave-tip]");

    el.guestBill = { ...guestBill, total: "0.03" };
    await settle(el);
    expect(calls).toEqual(["enter guest-tip"]);
    expect(guest().querySelector("[data-guest-tip]")).toBeNull();
    expect(guest().querySelector("[data-guest-custom]")).not.toBeNull();

    el.guestBill = { ...guestBill, total: "0.00" };
    await settle(el);
    expect(calls).toEqual(["enter guest-tip", "retire guest-tip"]);
    expect(name()).toBe("Here is your bill");
    expect(guest().querySelector("[data-guest-leave-tip]")).toBeNull();
    el.guestBill = guestBill;
    await settle(el);
    expect(name()).toBe("Here is your bill");
    expect(guest().querySelector("[data-guest-tip]")).toBeNull();
    expect(guest().querySelector("[data-guest-leave-tip]")).not.toBeNull();
  });

  for (const [step, steps] of [
    ["the tip's step", ["[data-guest-leave-tip]"]],
    ["the custom amount's step", ["[data-guest-leave-tip]", "[data-guest-custom]"]],
  ] as const)
    it(`retires the guest's steps and goes back to the guest's bill when the bill's read fails on ${step}`, async () => {
      const calls: string[] = [];
      const log = (call: string, phase: string) => {
        if (phase.startsWith("guest-")) calls.push(`${call} ${phase}`);
      };
      const payHistory = {
        enterSplit: (otherwise?: () => void) => (otherwise?.(), false),
        leaveSplit: (otherwise?: () => void) => (otherwise?.(), false),
        startShare: () => {},
        enterPayChild: (phase: string) => (log("enter", phase), true),
        backFromPayChild: (phase: string) => (log("back", phase), true),
        retirePayChild: (phase: string) => log("retire", phase),
      };
      const el = await mount(true, { guestBill, tipsEnabled: true, payHistory });
      await settle(el);
      const guest = () => shown(el)!.shadowRoot!;
      const press = async (selector: string) => {
        await shown(el)!.updateComplete;
        guest().querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
        await settle(el);
      };
      const name = () => root(el).querySelector("wt-dialog")!.ariaLabel;
      for (const selector of steps) await press(selector);
      calls.length = 0;

      el.guestBill = { ...guestBill, rows: [], billDiscounts: [], total: null, failed: true };
      await settle(el);
      expect(calls).toEqual(["retire guest-tip"]);
      expect(guest().querySelector("till-numeric-pad")).toBeNull();
      expect(name()).toBe("Here is your bill");
      expect(guest().querySelector("[data-guest-tip]")).toBeNull();
      expect(guest().querySelector("[data-guest-leave-tip]")).toBeNull();
      expect(guest().querySelector("[data-guest-failed]")).not.toBeNull();
    });

  it("re-sends the guest's done as Pay's own event", async () => {
    const el = await mount(true, { guestBill });
    await settle(el);
    const resent = capture(el, "bill-pay-guest-done");
    const inner = capture(el, "guest-bill-done");
    await shown(el)!.updateComplete;
    shown(el)!.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!.click();

    expect(resent).toHaveLength(1);
    expect(inner).toHaveLength(0);
  });

  it("keeps a card being taken on screen over the guest's bill", async () => {
    const { el, quotes } = await started(true);
    await expect.poll(() => quotes.length).toBeGreaterThan(0);
    el.checkedQuote = {
      request: quotes.at(-1)!,
      preview: { kind: "allocated", applied: "73.30", tip: "0.00", change: null, charged: "73.30" },
      cash: null,
      refusal: null,
      revisions: {},
    };
    await settle(el);
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    el.busy = true;
    el.readerPaymentInFlight = true;
    el.guestBill = guestBill;
    await settle(el);

    expect(root(el).querySelector("till-card-waiting")).not.toBeNull();
    expect(shown(el)).toBeNull();
  });

  it("keeps Paid on screen over the guest's bill", async () => {
    const { el, quotes } = await started(true);
    await takeAmount(el, quotes);
    el.guestBill = guestBill;
    await settle(el);

    expect(paid(el)?.heading).toBe("Paid");
    expect(shown(el)).toBeNull();
  });

  describe("the guest's language", () => {
    const spanish = { ...guestBill, languages: ["es-ES", "ca-ES"], language: "es-ES" };
    const guestRoot = (el: TillBillPayDialog) => shown(el)!.shadowRoot!;
    const chip = (el: TillBillPayDialog) =>
      guestRoot(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        'wt-row-actions[data-sheet="guest-language"]',
      )!;
    const menuOpen = (el: TillBillPayDialog) =>
      chip(el).shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
    const names = (el: TillBillPayDialog) => ({
      dialog: root(el).querySelector("wt-dialog")!.ariaLabel,
      heading: guestRoot(el).querySelector("h2")!.textContent,
    });

    async function pick(el: TillBillPayDialog, code: string): Promise<void> {
      await shown(el)!.updateComplete;
      await chip(el).updateComplete;
      await userEvent.click(chip(el).shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
      await vi.waitFor(() => expect(menuOpen(el)).toBe(true));
      await userEvent.click(chip(el).querySelector<HTMLElement>(`[data-choice="${code}"]`)!);
      await settle(el);
      await shown(el)!.updateComplete;
    }

    it("names the dialog and heads the bill in the language the guest picks from the chip", async () => {
      const el = await mount(true, { guestBill: spanish });
      await settle(el);
      await shown(el)!.updateComplete;
      expect(names(el)).toEqual({
        dialog: guestBillLabelsFor("es-ES").heading,
        heading: guestBillLabelsFor("es-ES").heading,
      });

      await pick(el, "ca-ES");

      expect(menuOpen(el)).toBe(false);
      const catalan = guestBillLabelsFor("ca-ES").heading;
      expect(catalan).not.toBe(guestBillLabelsFor("es-ES").heading);
      expect(names(el)).toEqual({ dialog: catalan, heading: catalan });
    });

    it("keeps the pick while the bill redraws, and starts a fresh guest's bill in its own language", async () => {
      const el = await mount(true, { guestBill: spanish });
      await settle(el);
      await pick(el, "ca-ES");
      el.guestBill = { ...spanish, total: "80.00" };
      await settle(el);
      await shown(el)!.updateComplete;
      expect(names(el).dialog).toBe(guestBillLabelsFor("ca-ES").heading);

      el.guestBill = null;
      await settle(el);
      el.guestBill = spanish;
      await settle(el);
      await shown(el)!.updateComplete;
      const heading = guestBillLabelsFor("es-ES").heading;
      expect(names(el)).toEqual({ dialog: heading, heading });
    });
  });
});
