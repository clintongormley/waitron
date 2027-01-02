import { html, nothing, render } from "lit";
import { afterEach, expect, it, onTestFinished } from "vitest";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { partPaidScreen } from "./part-paid.js";
import {
  cleanupWidgets,
  drawnRange,
  linesOf,
  loadPhoneFont,
  measured,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
} from "./test-helpers.js";

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const received: BillPaymentView = {
  id: "cash",
  submissionId: "sub-cash",
  kind: "contribution",
  shareOf: null,
  method: "cash",
  entry: null,
  applied: "20.00",
  tip: "2.00",
  tendered: "25.00",
  change: "3.00",
  state: "received",
  createdAt: "2026-11-28T20:00:00Z",
  receivedAt: "2026-11-28T20:00:00Z",
  refunds: [],
};

it("shows the original payment and change above the bill’s net payments, pending card and balance", async () => {
  setLocale("en");
  const balance: BillBalance = {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "65.50",
    received: "20.00",
    reserved: "10.00",
    outstanding: "35.50",
    tips: "2.00",
    payments: [
      {
        ...received,
        id: "prior",
        submissionId: "sub-prior",
        applied: "5.00",
        tip: "0.00",
        tendered: "5.00",
        change: "0.00",
        refunds: [
          {
            id: "refund",
            paymentId: "prior",
            submissionId: "sub-refund",
            appliedAmount: "5.00",
            tipAmount: "0.00",
            reason: "Correct amount",
            state: "completed",
            createdAt: "2026-11-28T20:02:00Z",
            completedAt: "2026-11-28T20:02:00Z",
          },
        ],
      },
      received,
      {
        ...received,
        id: "replaced",
        submissionId: "sub-old",
        method: "card",
        entry: "reader",
        state: "pending",
        readerChoice: "replace",
        receivedAt: null,
      },
      {
        ...received,
        id: "card",
        submissionId: "sub-card",
        kind: "share",
        shareOf: 2,
        method: "card",
        entry: "reader",
        state: "pending",
        receivedAt: null,
        applied: "10.00",
        tip: "0.00",
        tendered: null,
        change: null,
      },
    ],
  };
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  const checked: string[] = [];
  render(
    partPaidScreen({
      checkPending: async (id) => {
        checked.push(id);
      },
      balance,
      payment: received,
      billName: "Bill 1",
      place: "Table 4",
      slip: null,
      fullInvoice: false,
      notices: html`<p role="alert">Check the card payment</p>`,
      refusal: nothing,
      next() {},
      another() {},
      close() {},
    }),
    el,
  );

  const paid = el.querySelector("till-paid-screen")!;
  await paid.updateComplete;
  expect(paid.subtitle).toBe("Bill 1 · €35.50 left");
  expect(paid.sentence).toBe("€22.00 in cash");
  expect(paid.extraLine).toBe("Give €3.00 in change");
  expect(paid.receiptLine).toBe("Receipt at the end, with the bill");
  expect(paid.querySelector('[role="alert"]')?.textContent).toBe("Check the card payment");
  const buttons = paid.querySelectorAll<HTMLElement>("[data-check-pending]");
  expect(buttons).toHaveLength(2);
  buttons[0]!.click();
  buttons[1]!.click();
  expect(checked).toEqual(["sub-old", "sub-card"]);
  const box = paid.querySelector("dl");
  expect(
    Array.from(box?.querySelectorAll("dt, dd") ?? [], (cell) => cell.textContent?.trim()),
  ).toEqual([
    "Bill 1",
    "€65.50",
    "An amount, cash",
    "−\u2060€20.00",
    "Split equally, card · No answer yet",
    "−\u2060€10.00",
    "Still to pay",
    "€35.50",
  ]);
});

it("names a taken-off booking payment by its own method, and counts it though none of it can go back", async () => {
  const booking: BillPaymentView = {
    ...received,
    id: "booking",
    submissionId: "sub-booking",
    method: "cash",
    booking: true,
    applied: "500.00",
    tip: "0.00",
    tendered: null,
    change: null,
    hasTicket: true,
    left: "500.00",
    tipLeft: "0.00",
    givenBack: "0.00",
    refundable: { applied: "0.00", tip: "0.00" },
  };
  const cash: BillPaymentView = { ...received, applied: "100.00", tip: "0.00", change: "0.00" };
  const balance: BillBalance = {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "800.00",
    received: "600.00",
    reserved: "0.00",
    outstanding: "200.00",
    tips: "0.00",
    payments: [booking, cash],
  };
  const rows = async (locale: "en" | "es") => {
    setLocale(locale);
    const method = locale === "en" ? "cash" : "outside_waitron";
    const { el } = await mountWidget<HTMLDivElement>("div", {});
    render(
      partPaidScreen({
        balance: { ...balance, payments: [{ ...booking, method }, cash] },
        payment: cash,
        billName: "Bill 1",
        place: "Table 4",
        slip: null,
        fullInvoice: false,
        notices: html``,
        refusal: nothing,
        next() {},
        another() {},
        close() {},
      }),
      el,
    );
    const paid = el.querySelector("till-paid-screen")!;
    await paid.updateComplete;
    return Array.from(paid.querySelectorAll("dl > div"), (row) =>
      Array.from(row.querySelectorAll("dt, dd"), (cell) => cell.textContent?.trim()),
    );
  };

  expect(await rows("en")).toEqual([
    ["Bill 1", "€800.00"],
    ["An amount, booking payment", "−\u2060€500.00"],
    ["An amount, cash", "−\u2060€100.00"],
    ["Still to pay", "€200.00"],
  ]);
  cleanupWidgets();
  expect((await rows("es"))[1]![0]).toBe(
    `${es["bill_pay.way_contribution"]}, ${es["bill_pay.method_booking"].toLocaleLowerCase("es")}`,
  );
});

it("with a refusal and a slip that could not print, says both on the one refusal line, the slip last", async () => {
  setLocale("en");
  const balance: BillBalance = {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "65.50",
    received: "20.00",
    reserved: "0.00",
    outstanding: "45.50",
    tips: "2.00",
    payments: [received],
  };
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  render(
    partPaidScreen({
      balance,
      payment: received,
      billName: "Bill 1",
      place: "Table 4",
      slip: { print() {}, state: "failed" },
      fullInvoice: false,
      notices: html``,
      refusal: html`Not allowed here.`,
      next() {},
      another() {},
      close() {},
    }),
    el,
  );

  const paid = el.querySelector("till-paid-screen")!;
  await paid.updateComplete;
  const alerts = [
    ...paid.shadowRoot!.querySelectorAll('[role="alert"]'),
    ...paid.querySelectorAll('[role="alert"]'),
  ];
  expect(alerts.map((alert) => alert.textContent!.replace(/\s+/g, " ").trim())).toEqual([
    "Not allowed here. The payment slip could not print.",
  ]);
  expect(alerts[0]!.classList.contains("form-message")).toBe(true);
});

const card: BillPaymentView = {
  ...received,
  id: "card",
  method: "card",
  entry: "reader",
  applied: "30.00",
  tip: "0.00",
  tendered: null,
  change: null,
};

/** The part-paid screen for a €30.00 card on `reader`. */
async function mountCardOn(reader: string) {
  const balance: BillBalance = {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "73.20",
    received: "30.00",
    reserved: "0.00",
    outstanding: "43.20",
    tips: "0.00",
    payments: [card],
  };
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  render(
    partPaidScreen({
      balance,
      payment: card,
      reader,
      billName: "Bill 1",
      place: "Table 4",
      slip: null,
      fullInvoice: false,
      notices: html``,
      refusal: nothing,
      next() {},
      another() {},
      close() {},
    }),
    el,
  );
  const paid = el.querySelector("till-paid-screen")!;
  await paid.updateComplete;
  return paid;
}

/** The headline at 390 px in the phone font: how many lines the reader's name and its last two
 * words are drawn on, where the name is drawn, and how wide the page is. */
async function readerInHeadline(locale: string, reader: string) {
  setLocale(locale as "en" | "es");
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  const paid = await mountCardOn(reader);
  Object.assign(paid.parentElement!.style, { position: "fixed", inset: "0" });
  paid.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  const block = paid.shadowRoot!.querySelector("wt-amount-block")!;
  placeGlyphsFractionally(paid.shadowRoot!);
  placeGlyphsFractionally(block.shadowRoot!);
  await measured();
  expect(getComputedStyle(block.shadowRoot!.querySelector("strong")!).fontFamily).toBe(PHONE_FONT);
  const name = drawnRange(block, reader);
  return {
    lines: linesOf(name),
    lastTwoLines: linesOf(drawnRange(block, reader.split(" ").slice(-2).join(" "))),
    name: name.getBoundingClientRect(),
    pageWidth: document.documentElement.scrollWidth,
  };
}

it.each([
  ["en", "Bar Terrace Reader 2"],
  ["es", "Terrace Reader 2"],
])("in %s at 390 px, draws the reader %s on one line in the headline", async (locale, reader) => {
  const { lines, name, pageWidth } = await readerInHeadline(locale, reader);
  expect(lines).toBe(1);
  expect([name.left >= 0, name.right <= 390, pageWidth <= 390]).toEqual([true, true, true]);
});

it("at 390 px, wraps a reader name too long for one line between its words, inside the screen, never leaving its number alone", async () => {
  const { lines, lastTwoLines, name, pageWidth } = await readerInHeadline(
    "en",
    "Garden Terrace Reader 2",
  );
  expect([lines, lastTwoLines]).toEqual([2, 1]);
  expect([name.left >= 0, name.right <= 390, pageWidth <= 390]).toEqual([true, true, true]);
});

it.each([
  ["en", "Reader 2", "€30.00 by card on Reader\u00a02"],
  ["es", "Lector 2", "30,00\u00a0€ con tarjeta en Lector\u00a02"],
  ["en", "Bar", "€30.00 by card on Bar"],
  ["en", "Garden Terrace Reader 2", "€30.00 by card on Garden Terrace Reader\u00a02"],
])("in %s draws the reader %s with its last two words joined", async (locale, reader, sentence) => {
  setLocale(locale as "en" | "es");
  const paid = await mountCardOn(reader);
  const block = paid.shadowRoot!.querySelector("wt-amount-block")!;
  expect(drawnRange(block, sentence.replaceAll("\u00a0", " ")).toString()).toBe(sentence);
});
