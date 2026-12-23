import { render } from "lit";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { balanceOf, cardPaymentOf } from "../../test/bill-pay-app.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { paymentTaken as takenAtReader } from "../state/items-paid.js";
import { paymentTaken } from "./payment-taken.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import {
  cleanupWidgets,
  drawnRange,
  linesOf,
  loadPhoneFont,
  measured,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
} from "./test-helpers.js";

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

it.each([
  ["pay-1", "declined", "bill_pay.late_not_charged"],
  ["pay-1", "failed", "bill_pay.late_not_charged"],
  ["pay-2", "declined", "bill_pay.uncertain"],
  ["pay-1", "pending", "bill_pay.uncertain"],
] as const)("shows the outcome for the pending card when %s is %s", async (id, state, key) => {
  setLocale("en");
  const card = cardPaymentOf({ state: "pending", applied: "38.00", tip: "2.00", receivedAt: null });
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    taken: takenAtReader(card, undefined, "Reader", false, []),
    balance: balanceOf({ payments: [{ ...card, id, state }] }),
  });
  const root = el.shadowRoot!;
  const row = root.querySelector("[data-payment]")!;
  expect(row.querySelector("wt-menu-row")!.label).toBe("Card · €40.00");
  expect(row.textContent).not.toContain(t("bill_pay.applied"));
  const pending = root.querySelector("[data-pay-taken]");
  const footer = root.querySelector("wt-form-actions")!;
  const message = t(key).replace("{amount}", "€38.00");
  if (key === "bill_pay.uncertain") {
    expect(pending?.textContent?.trim()).toBe(message);
    expect(footer).toHaveProperty("error", "");
  } else {
    expect(pending).toBeNull();
    expect(footer).toHaveProperty("error", message);
  }
});

it("stops showing a reader warning when a timed-out share appears as received", async () => {
  const card = cardPaymentOf({ kind: "share", shareOf: 3, applied: "40.00" });
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    taken: { change: null, paymentId: card.id, pending: "40.00" },
    balance: balanceOf({ outstanding: "80.00", received: "40.00", payments: [card] }),
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-pay-uncertain]")).toBeNull();
  expect(root.querySelector("[data-quiet-pay] [data-pay-taken]")).not.toBeNull();
});

it("says the chosen items are held on a separate bill on Pay", async () => {
  const card = cardPaymentOf({ state: "pending", applied: "40.00", receivedAt: null });
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    taken: takenAtReader(card, "bill-3", "Reader", false, []),
    balance: balanceOf({ beingPaidOn: { billId: "bill-3", billNumber: 3 } }),
  });
  expect(el.shadowRoot!.querySelector("[data-pay-taken]")?.textContent?.trim()).toBe(
    t("bill_pay.card_pending_items").replace("{amount}", "€40.00"),
  );
});

it("reports a payment received during the next entry instead of a reader warning", async () => {
  const card = cardPaymentOf({ applied: "40.00" });
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    balance: balanceOf({
      outstanding: "50.00",
      received: "40.00",
      reserved: "30.00",
      payments: [card],
    }),
    taken: { change: null, paymentId: card.id, pending: "40.00" },
  });
  el.openPartPayment({ way: "contribution" });
  await el.updateComplete;
  el.taken = { change: null, settled: true, paymentId: card.id };
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-amount-pay] [data-pay-taken]")?.textContent?.trim()).toBe(
    t("bill_pay.taken"),
  );
  expect(root.querySelector("[data-pay-uncertain]")).toBeNull();
  expect(root.querySelector("[data-pay-reserved]")?.textContent).toContain("€30.00");
});

it.each([
  ["en", "€20.80"],
  ["es", "20,80\u00a0€"],
])(
  "on a handheld in %s, words the line under the payment taken with the reader's last two words joined",
  async (locale, amount) => {
    setLocale(locale as "en" | "es");
    const { el } = await mountWidget<HTMLDivElement>("div", {});
    render(
      paymentTaken(
        { change: null, reader: "Garden Terrace Reader 2", charged: "20.80" },
        true,
        undefined,
        false,
      ),
      el,
    );
    expect(el.querySelector("[data-pay-taken-reader]")!.textContent!.trim()).toBe(
      t("bill_pay.taken_on_reader")
        .replace("{amount}", amount)
        .replace("{reader}", "Garden Terrace Reader\u00a02"),
    );
  },
);

/** The line under a payment taken on "Garden Terrace Reader 2", drawn in the phone font on a
 * 390 px page in a box `room` px wider than the name on one line (narrower when negative): how
 * many lines the name and "Reader 2" are drawn on, and whether the name stays inside the box. */
async function readerLineIn(room: number) {
  setLocale("en");
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  el.style.fontFamily = PHONE_FONT;
  const probe = document.createElement("span");
  Object.assign(probe.style, { whiteSpace: "nowrap", position: "absolute" });
  probe.textContent = "Garden Terrace Reader 2";
  el.append(probe);
  await measured();
  const nameWidth = probe.getBoundingClientRect().width;
  probe.remove();
  const box = document.createElement("div");
  box.style.inlineSize = `${nameWidth + room}px`;
  el.append(box);
  render(
    paymentTaken(
      { change: null, reader: "Garden Terrace Reader 2", charged: "20.80" },
      true,
      undefined,
      false,
    ),
    box,
  );
  await measured();
  const line = box.querySelector("[data-pay-taken-reader]")!;
  const name = drawnRange(line, "Garden Terrace Reader 2");
  const drawn = name.getBoundingClientRect();
  const edges = box.getBoundingClientRect();
  return {
    lines: linesOf(name),
    lastTwoLines: linesOf(drawnRange(line, "Reader 2")),
    inside: drawn.left >= edges.left && drawn.right <= edges.right,
  };
}

it("at 390 px in the phone font, moves a reader name that fits on a line to the next line whole", async () => {
  expect(await readerLineIn(8)).toEqual({ lines: 1, lastTwoLines: 1, inside: true });
});

it("at 390 px in the phone font, wraps a reader name too long for its line between its words, never leaving its number alone", async () => {
  expect(await readerLineIn(-8)).toEqual({ lines: 2, lastTwoLines: 1, inside: true });
});
