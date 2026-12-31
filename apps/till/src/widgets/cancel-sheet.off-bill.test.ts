import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import type { CancelItemChoice } from "../state/cancel-answers.js";
import "./cancel-sheet.js";
import type { TillCancelSheet } from "./cancel-sheet.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const reason = (id: string, name: string, noteRequired = false): AdjustmentReason => ({
  id,
  name,
  actions: ["cancel"],
  noteRequired,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
});
const reasons = [reason("entry", "Entry error"), reason("other", "Other", true)];
const consent = (quantity: string, stage: "not_started" | "started"): CancellationRead => ({
  billId: "bill",
  revision: 4,
  billRevision: 2,
  context: {
    billStatus: "open",
    stage,
    components: [
      {
        id: "ticket",
        lineId: "dish",
        state: stage === "started" ? "preparing" : "queued",
        firedAt: "2026-10-19T10:00:00Z",
        requestedAt: null,
        stationId: "station-1",
        quantity,
        kitchenQuantity: quantity,
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  },
});
async function opened(props: Partial<TillCancelSheet> = {}) {
  const heard = {
    reasons: vi.fn(),
    back: vi.fn(),
    choice: vi.fn<(on: CancelItemChoice) => void>(),
  };
  document.body.addEventListener("cancel-item-reasons", heard.reasons, { signal: ended.signal });
  document.body.addEventListener("cancel-item-back", heard.back, { signal: ended.signal });
  document.body.addEventListener(
    "cancel-item-choice",
    (event) => heard.choice((event as CustomEvent<CancelItemChoice>).detail),
    { signal: ended.signal },
  );
  const { el } = await mountWidget<TillCancelSheet>("till-cancel-sheet", {
    offBill: true,
    preparationStarted: true,
    lineId: "dish",
    name: "Red wine",
    consent: consent("1.000", "started"),
    ...props,
  });
  return { el, heard };
}
let ended: AbortController;
beforeEach(() => (ended = new AbortController()));
afterEach(() => ended.abort());

const within = <T extends HTMLElement = HTMLElement>(el: TillCancelSheet, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const answers = (el: TillCancelSheet) =>
  [...el.shadowRoot!.querySelectorAll("wt-answer-row[data-answer]")].map((row) =>
    row.getAttribute("label"),
  );

it.each(["started", "not_started"] as const)(
  "opens on why for one dish (%s), asks for the reasons, and takes the charge off",
  async (stage) => {
    const { el, heard } = await opened({ consent: consent("1.000", stage) });
    expect(heard.reasons).toHaveBeenCalledOnce();
    expect(answers(el)).toEqual([]);
    el.reasons = reasons;
    await el.updateComplete;
    pastEarlyPress();
    within(el, '[data-reason="entry"]')!.click();
    expect(heard.choice).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: "remove_charge", quantity: "1", reasonId: "entry" }),
    );
  },
);

it("offers no way to send it without a reason", async () => {
  const { el } = await opened({ reasons });
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-reason]")].map((row) =>
      row.getAttribute("data-reason"),
    ),
  ).toEqual(["entry", "other"]);
});

it("names the button after a few words by what it does", async () => {
  const { el } = await opened({ reasons });
  pastEarlyPress();
  within(el, '[data-reason="other"]')!.click();
  await el.updateComplete;
  const words = [...el.shadowRoot!.querySelectorAll("wt-button")].map((button) =>
    button.textContent.trim(),
  );
  expect(words).toContain(t("cancel.off_bill"));
  expect(words).not.toContain(t("cancel.one"));
});

it("never offers to keep charging for the dish, even after a refusal about money", async () => {
  const { el } = await opened({ consent: consent("2.000", "started"), reasons });
  expect(answers(el)).toEqual([t("cancel.off_bill")]);
  el.refusalField = "payment";
  el.refusal = "The bill would be below what is paid.";
  await el.updateComplete;
  expect(answers(el)).toEqual([t("cancel.off_bill")]);
  expect(el.shadowRoot!.textContent).toContain(el.refusal);
});

it("has no accessibility violations", async () => {
  const { el } = await opened({ reasons });
  await expectNoA11yViolations(el);
});
