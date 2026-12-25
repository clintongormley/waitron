import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { UnservedDish } from "../api/finish-table-types.js";
import type { FinishingTable } from "../state/bill-windows.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import "./finish-table-dialog.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { dialogOpenUnder } from "./track-dialog.js";

const house: AdjustmentReason = {
  id: "house",
  name: "House",
  actions: ["cancel"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
};
const other = { ...house, id: "other", name: "Other", noteRequired: true };
function dish(lineId: string, stage: "held" | "fired" | "started" = "held"): UnservedDish {
  return {
    billId: `bill-${lineId}`,
    billRevision: 7,
    lineId,
    name: lineId === "flan" ? "Flan" : "Croquetas",
    quantity: lineId === "flan" ? "1.000" : "2.000",
    context: {
      billStatus: "settled",
      stage: stage === "started" ? "started" : "not_started",
      components: [
        {
          id: `ticket-${lineId}`,
          lineId,
          state: stage === "started" ? "preparing" : "queued",
          firedAt: stage === "held" ? null : "2026-10-19T12:00:00Z",
          requestedAt: null,
          stationId: "station-1",
          quantity: "3.000",
          kitchenQuantity: "3.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };
}
type Dialog = LitElement & {
  approval: FinishingTable["approval"];
  table: string;
  dishes: FinishingTable["dishes"];
  refunds: Record<string, string>;
  menuBills: string[];
  changedTable?: (error: unknown) => Promise<void>;
  preview: NonNullable<ReturnType<typeof import("../screens/finish-table-pricing.js").menuPricing>>;
  freeItems: Record<string, string[]>;
  refundAtTill: boolean;
  reasons: AdjustmentReason[] | null;
  defaultReasonId: string;
  reasonsLoading: boolean;
  reasonsFailure?: { failed: "adjust.reasons_error" };
  retryReasons?: () => Promise<void>;
  busy: boolean;
  confirmationLocked: boolean;
  refusal: string;
  refusalField: "reason" | "note" | null;
};
usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
async function mount(props: Partial<Dialog> = {}) {
  const { el } = await mountWidget<Dialog>("till-finish-table-dialog", {
    dishes: [dish("flan"), dish("croquetas", "started")],
    refunds: { flan: "5.50" },
    reasons: [house, other],
    ...props,
  });
  return el;
}
const root = (el: Dialog) => el.shadowRoot!;
const button = (el: Dialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-confirm]")!;
const backButton = (el: Dialog) =>
  root(el).querySelector("wt-step-sheet")!.shadowRoot!.querySelector<HTMLButtonElement>(".back")!;
async function click(el: Dialog, selector: string) {
  pastEarlyPress();
  await userEvent.click(
    page.elementLocator(
      selector === "[data-close]"
        ? root(el).querySelector("wt-step-sheet")!.shadowRoot!.querySelector("wt-icon-button")!
        : root(el).querySelector<HTMLElement>(selector)!,
    ),
  );
  await el.updateComplete;
}
async function reason(el: Dialog, id = "house") {
  root(el).querySelector<HTMLButtonElement>("[data-row-choice]")!.click();
  await el.updateComplete;
  root(el).querySelector<HTMLElement>(`[data-reason="${id}"]`)!.click();
  await el.updateComplete;
}
function unsentDessert() {
  const row = dish("flan");
  row.context.components[0]!.id = null;
  return row;
}
function collect(el: Dialog) {
  const calls: unknown[] = [];
  el.addEventListener("finish-table-choice", (event) => calls.push((event as CustomEvent).detail));
  return calls;
}
it("lists the entire unserved set with known preparation and waits for a reason", async () => {
  const el = await mount({ dishes: [unsentDessert(), dish("croquetas", "started")] });
  expect(el.shadowRoot?.textContent ?? "").toContain("Flan");
  expect(root(el).querySelector("wt-step-sheet")!.nameDetail).toBe("3 dishes not served");
  expect(root(el).textContent).toContain("Croquetas");
  const rows = root(el).querySelectorAll("[data-dish]");
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent).toContain("Not sent to the kitchen · take it off the bill");
  expect(rows[1]!.textContent).toContain("Cancel, still charge");
  expect(rows[1]!.querySelector("wt-choice-tile")).toBeNull();
  expect(button(el).disabled).toBe(true);
  expect(button(el).variant).toBe("secondary");
  expect(dialogOpenUnder(el)).toBe(true);
});
it("states a known preparation as a statement, not the question with a colon", async () => {
  const el = await mount({ dishes: [unsentDessert(), dish("croquetas", "started")] });
  const line = (lineId: string) =>
    root(el).querySelector(`[data-dish="${lineId}"] [data-preparation]`)!.textContent!.trim();
  expect(root(el).querySelector<HTMLElement>("[data-preparation]")!.innerText).toContain(
    "Started · fired",
  );
  expect(root(el).querySelector("[data-removal]")!.textContent).toContain("Not sent");
  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  expect(line("croquetas")).toContain(es["table.sent_started"]);
  expect(root(el).textContent).toContain(es["finish_table.unsent"]);
  for (const locale of ["ca-ES", "ca-ES-valencia", "gl-ES"]) {
    setLocale(locale);
    expect(t("finish_table.unsent")).toContain(t("cancel.off_bill").toLowerCase());
  }
});
it.each(["Reason", "approval"])(
  "ignores a second tap landing on confirm after %s",
  async (step) => {
    holdPressClock();
    const el = await mount();
    const calls = collect(el);
    const target = () => page.elementLocator(button(el));
    pastEarlyPress();
    await reason(el);
    if (step === "approval") {
      el.approval = { authorizers: [], error: null };
      await el.updateComplete;
      pastEarlyPress();
      el.approval = undefined;
      await el.updateComplete;
    }
    await userEvent.click(target());
    expect(calls).toEqual([]);
    pastEarlyPress();
    await userEvent.click(target());
    expect(calls).toHaveLength(1);
  },
);
it("takes a fresh Enter on its button, and none still held from before it had focus", async () => {
  const el = await mount({ defaultReasonId: "house" });
  const calls = collect(el);
  pastEarlyPress();
  const before = document.createElement("button");
  before.addEventListener("click", () => button(el).focus());
  root(el).querySelector(".body")!.append(before);
  before.focus();
  await userEvent.keyboard("{Enter>5/}");
  expect(calls).toEqual([]);
  expect(root(el).activeElement).toBe(button(el));
  await userEvent.keyboard("{Enter}");
  expect(calls).toHaveLength(1);
});
it("sends on Enter typed in the note", async () => {
  const el = await mount();
  const calls = collect(el);
  await reason(el, "other");
  await userEvent.type(
    root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "cold",
  );
  await userEvent.keyboard("{Enter}");
  expect(calls).toHaveLength(1);
});
it("keeps held Soup charged when only Sirloin has a price", async () => {
  const el = await mount({
    dishes: [dish("steak"), dish("soup")],
    refunds: { soup: "0.00", steak: "0.00" },
    menuBills: ["bill-soup", "bill-steak"],
    defaultReasonId: "house",
    preview: async () => ({
      prices: { soup: null, steak: "11.10" },
      expectedRefunds: [
        { billId: "bill-soup", overpaid: "0.00" },
        { billId: "bill-steak", overpaid: "11.10" },
      ],
    }),
  });
  const calls = collect(el);
  await el.updateComplete;
  await click(el, "[data-confirm]");
  expect(calls[0]).toMatchObject({
    expectedRefunds: [{ billId: "bill-steak", overpaid: "11.10" }],
    cancellations: [{ lineId: "soup" }, { lineId: "steak", refundHandoff: true }],
  });
  expect(calls[0]).not.toHaveProperty("cancellations.0.refundHandoff");
});

it.each([true, false])(
  "keeps sent Soup in place during a new read after failure %s",
  async (failed) => {
    let reads = 0;
    const el = await mount({
      dishes: [dish("soup", "fired"), { ...dish("steak", "fired"), billId: "bill-soup" }],
      refunds: { soup: "0.00", steak: "0.00" },
      menuBills: ["bill-soup"],
      defaultReasonId: "house",
      preview: async () => {
        if (++reads > 1) return new Promise<never>(() => {});
        if (failed) throw new Error();
        return { prices: { soup: null, steak: "11.10" }, expectedRefunds: [] };
      },
    });
    await el.updateComplete;
    const keep = "[data-answer='cancel.paid_still_charge']";
    await click(
      el,
      '[data-dish="steak"] ' + (failed ? keep : '[data-answer="cancel.started_no_charge"]'),
    );
    expect(root(el).querySelector('[data-dish="soup"] ' + keep)).not.toBeNull();
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        '[data-dish="soup"] [data-answer="cancel.started_no_charge"]',
      )!.disabled,
    ).toBe(true);
    expect(reads).toBe(failed ? 1 : 2);
  },
);

it("keeps Still charge available when the box cannot price a held menu dish", async () => {
  const el = await mount({
    dishes: [dish("flan")],
    menuBills: ["bill-flan"],
    defaultReasonId: "house",
    preview: async () => {
      throw new Error();
    },
  });
  await el.updateComplete;
  expect(button(el).disabled).toBe(true);
  expect(root(el).querySelector("[data-answer='cancel.paid_still_charge']")).not.toBeNull();
  await click(el, "[data-answer='cancel.paid_still_charge']");
  expect(button(el).disabled).toBe(false);
  expect(button(el).textContent!.trim()).toBe("Cancel");
  el.busy = true;
  await el.updateComplete;
  expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
});

it("keeps the charge for sent Soup that cannot be priced without saying it started", async () => {
  const el = await mount({
    dishes: [dish("soup", "fired")],
    refunds: { soup: "0.00" },
    menuBills: ["bill-soup"],
    defaultReasonId: "house",
    preview: async () => ({ prices: { soup: null }, expectedRefunds: [] }),
  });
  const calls = collect(el);
  await el.updateComplete;
  expect(root(el).querySelector("[data-answer='cancel.paid_still_charge']")).not.toBeNull();
  await click(el, "[data-answer='cancel.paid_still_charge']");
  await click(el, "[data-confirm]");
  expect(calls).toMatchObject([{ cancellations: [{ lineId: "soup", preparationStarted: false }] }]);
  expect(calls[0]).not.toHaveProperty("cancellations.0.refundHandoff");
});

it("shows the price after undo and reselection on approval", async () => {
  const el = await mount({
    table: "7",
    defaultReasonId: "house",
    menuBills: ["bill-flan"],
    dishes: [dish("flan", "started"), { ...dish("croquetas", "started"), billId: "bill-flan" }],
    refunds: { flan: "0.00", croquetas: "0.00" },
    preview: async (order) => ({
      prices:
        order[0] === "flan"
          ? { flan: "13.00", croquetas: "6.00" }
          : { flan: "19.00", croquetas: "0.00" },
      expectedRefunds: [],
    }),
  });
  const take = (id: string) =>
    click(el, `[data-dish="${id}"] [data-answer="cancel.started_no_charge"]`);
  await take("flan");
  await take("croquetas");
  await click(el, '[data-dish="flan"] [data-answer="cancel.started_charge"]');
  expect(button(el).textContent!.trim()).toBe("Cancel");
  await take("flan");
  expect(
    root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      '[data-dish="flan"] [data-answer="cancel.started_no_charge"]',
    )!.hint,
  ).toContain("€19.00");
  el.approval = { authorizers: [], error: null };
  await el.updateComplete;
  expect(root(el).querySelector("[data-approval-what]")!.textContent).toContain(
    "Cancel and refund €19.00",
  );
});

it("names the table, action and refund amount on the approval step", async () => {
  const el = await mount({ table: "4", defaultReasonId: "house" });
  el.approval = { authorizers: [], error: null };
  await el.updateComplete;
  expect(root(el).querySelector("[data-approval-what]")!.textContent).toBe(
    "Finish 4 · Cancel and refund €5.50",
  );
});
it("offers Close and the main action alone", async () => {
  for (const refundAtTill of [false, true]) {
    const el = await mount({ refundAtTill });
    await reason(el);
    expect(root(el).querySelector("wt-step-sheet")!.closeLabel).toBe(t("bill_pay.close"));
    expect([...root(el).querySelectorAll("wt-foot-button-bar wt-button")]).toEqual([button(el)]);
    cleanupWidgets();
  }
});
it("confirms all dishes with exact observed contexts and one reason without returning money itself", async () => {
  const el = await mount();
  const calls = collect(el);
  await reason(el);
  expect(button(el).disabled).toBe(false);
  expect(button(el).variant).toBe("danger");
  expect(button(el).textContent).toContain("Cancel and refund €5.50");
  await click(el, "[data-confirm]");
  expect(calls).toEqual([
    {
      cancellations: [
        {
          lineId: "flan",
          quantity: "1.000",
          expectedBillRevision: 7,
          expectedContext: dish("flan").context,
          refundHandoff: true,
          reasonId: "house",
        },
        {
          lineId: "croquetas",
          quantity: "2.000",
          expectedBillRevision: 7,
          expectedContext: dish("croquetas", "started").context,
          reasonId: "house",
        },
      ],
    },
  ]);
  button(el).click();
  expect(calls).toHaveLength(1);
});
it.each([
  ["table.sent_not_started", false, true],
  ["cancel.started_charge", true, false],
  ["cancel.started_no_charge", true, true],
] as const)(
  "fired food sends the preparation and refund for %s",
  async (answer, started, refund) => {
    const el = await mount({ dishes: [dish("flan", "fired")] });
    await reason(el);
    const calls = collect(el);
    expect(button(el).disabled).toBe(true);
    await click(el, `[data-answer="${answer}"]`);
    expect(button(el).textContent?.trim()).toBe(refund ? "Cancel and refund €5.50" : "Cancel");
    await click(el, "[data-confirm]");
    expect(calls).toEqual([
      {
        cancellations: [
          {
            lineId: "flan",
            quantity: "1.000",
            expectedBillRevision: 7,
            expectedContext: dish("flan", "fired").context,
            preparationStarted: started,
            ...(refund ? { refundHandoff: true } : {}),
            reasonId: "house",
          },
        ],
      },
    ]);
  },
);
it("lets staff change each choice and sums the selected dish amounts exactly", async () => {
  const el = await mount({
    dishes: [dish("flan", "started"), dish("croquetas", "started")],
    refunds: { flan: "5.50", croquetas: "15.00" },
  });
  await reason(el);
  await click(el, '[data-dish="flan"] [data-answer="cancel.started_no_charge"]');
  await click(el, '[data-dish="croquetas"] [data-answer="cancel.started_no_charge"]');
  expect(button(el).textContent).toContain("€20.50");
  await click(el, '[data-dish="flan"] [data-answer="cancel.started_charge"]');
  expect(button(el).textContent).toContain("€15.00");
  await click(el, '[data-dish="croquetas"] [data-answer="cancel.started_charge"]');
  expect(button(el).textContent?.trim()).toBe("Cancel");
});
it("hides unavailable refund choices and says this device cannot refund, without asking for approval", async () => {
  const el = await mount({ refunds: {}, refundAtTill: true });
  await reason(el);
  expect(root(el).querySelector(":is([data-removal],wt-choice-tile)")).toBeNull();
  expect(root(el).textContent).toContain(t("cancel_item.refund_at_till"));
  expect(button(el).textContent?.trim()).toBe("Cancel");
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(calls).toEqual([
    {
      cancellations: [
        {
          lineId: "flan",
          quantity: "1.000",
          expectedBillRevision: 7,
          expectedContext: dish("flan").context,
          reasonId: "house",
        },
        {
          lineId: "croquetas",
          quantity: "2.000",
          expectedBillRevision: 7,
          expectedContext: dish("croquetas", "started").context,
          reasonId: "house",
        },
      ],
    },
  ]);
});
it("shows what is missing on the Reason row, including after leaving Other blank", async () => {
  const el = await mount({ defaultReasonId: "other" });
  const row = () => root(el).querySelector("wt-menu-row")!;
  expect(row().description).toBe(t("adjust.note_required"));
  await reason(el, "other");
  backButton(el).click();
  await el.updateComplete;
  expect(row().description).toBe(t("adjust.note_required"));
  expect(button(el).disabled).toBe(true);
});
it("focuses the note and closes Finish with its Close button", async () => {
  const el = await mount();
  await click(el, "[data-row-choice]");
  await click(el, '[data-reason="other"]');
  await expect.poll(() => root(el).activeElement).toBe(root(el).querySelector("wt-input")!);
  let closed = false;
  el.addEventListener("finish-table-close", () => (closed = true));
  await click(el, "[data-close]");
  await expect.poll(() => closed).toBe(true);
});
it("keeps the chosen reason in view below a long order", async () => {
  const el = await mount({ dishes: Array.from({ length: 20 }, (_, i) => dish(String(i))) });
  await click(el, "[data-row-choice]");
  await click(el, '[data-reason="house"]');
  const row = root(el).querySelector("wt-menu-row")!;
  expect(row.value).toBe("House");
  await new Promise(requestAnimationFrame);
  expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    root(el).querySelector(".finish-footer")!.getBoundingClientRect().top,
  );
});
it("returns from the note to new dishes or a refused reason", async () => {
  const el = await mount();
  await reason(el, "other");
  el.dishes = [dish("flan", "fired")];
  await el.updateComplete;
  expect(root(el).querySelector("wt-choice-tile")!.selected).toBe(false);
  await reason(el, "other");
  el.refusal = "Reason unavailable";
  el.refusalField = "reason";
  await el.updateComplete;
  expect(root(el).querySelector("[data-reason-error]")?.textContent).toBe(el.refusal);
});
it("uses only an explicitly identified offered default reason", async () => {
  const el = await mount({ defaultReasonId: "house" });
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("House");
  expect(button(el).disabled).toBe(false);
  el.defaultReasonId = "not-found";
  el.dishes = [dish("flan")];
  await el.updateComplete;
  expect(root(el).querySelector("wt-menu-row")!.description).toBe(t("adjust.reason_required"));
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("");
  expect(button(el).disabled).toBe(true);
});
it("takes the start reason once reasons arrive after it opened, and keeps a reason chosen since", async () => {
  const el = await mount({ reasons: null });
  expect(root(el).querySelector("wt-menu-row")).toBeNull();
  el.reasons = [house, other];
  el.defaultReasonId = "house";
  await el.updateComplete;
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("House");
  expect(button(el).disabled).toBe(false);
  await reason(el, "other");
  el.reasons = [house, other];
  await el.updateComplete;
  backButton(el).click();
  await el.updateComplete;
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("Other");
});
it("keeps a reason chosen before the start reason arrives", async () => {
  const el = await mount();
  await reason(el, "other");
  el.reasons = [house, other];
  el.defaultReasonId = "house";
  await el.updateComplete;
  backButton(el).click();
  await el.updateComplete;
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("Other");
});
it("requires Other's note, marks a synthetic invalid submission, and sends the trimmed note", async () => {
  const el = await mount();
  await reason(el, "other");
  const calls = collect(el);
  expect(button(el).disabled).toBe(true);
  button(el).click();
  await el.updateComplete;
  const note = root(el).querySelector("wt-input")!;
  expect(note.required).toBe(true);
  expect(note.placeholder).toBe(t("adjust.note_placeholder"));
  expect(note.error).not.toBe("");
  expect(root(el).querySelector("wt-form-actions")!.error).toBe("");
  expect(calls).toEqual([]);
  await note.updateComplete;
  await userEvent.fill(
    page.elementLocator(note.shadowRoot!.querySelector("input")!),
    "  Guests left  ",
  );
  await el.updateComplete;
  expect(button(el).disabled).toBe(false);
  await click(el, "[data-confirm]");
  expect(calls).toEqual([
    {
      cancellations: [
        {
          lineId: "flan",
          quantity: "1.000",
          expectedBillRevision: 7,
          expectedContext: dish("flan").context,
          refundHandoff: true,
          reasonId: "other",
          note: "Guests left",
        },
        {
          lineId: "croquetas",
          quantity: "2.000",
          expectedBillRevision: 7,
          expectedContext: dish("croquetas", "started").context,
          reasonId: "other",
          note: "Guests left",
        },
      ],
    },
  ]);
});
it("does not accept a reason that only allows comps", async () => {
  const el = await mount({ reasons: [{ ...house, actions: ["discount_percent"] }] });
  expect(root(el).querySelector("[data-row-choice]")).toBeNull();
  button(el).click();
  await el.updateComplete;
  expect(button(el).disabled).toBe(true);
  expect(root(el).querySelector("[data-no-reasons]")).not.toBeNull();
});
it("keeps an unchanged choice usable after a server refusal", async () => {
  const el = await mount();
  await reason(el);
  const calls = collect(el);
  await click(el, "[data-confirm]");
  el.refusal = "Try again";
  await el.updateComplete;
  expect(button(el).disabled).toBe(false);
  expect(root(el).querySelector("wt-form-actions")!.error).toBe("Try again");
  await click(el, "[data-confirm]");
  expect(calls).toHaveLength(2);
});
it("refreshing consent discards the old choice and refuses a click before the refreshed render", async () => {
  const el = await mount();
  await reason(el);
  const calls = collect(el);
  el.dishes = [{ ...dish("flan"), billRevision: 9, quantity: "2.000" }];
  button(el).click();
  await el.updateComplete;
  expect(calls).toEqual([]);
  expect(button(el).disabled).toBe(true);
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("");
});
it("blocks empty and busy confirmations, including direct host activation", async () => {
  const el = await mount({ dishes: [], defaultReasonId: "house" });
  const calls = collect(el);
  button(el).click();
  await el.updateComplete;
  expect(calls).toEqual([]);
  el.dishes = [dish("flan")];
  el.busy = true;
  await el.updateComplete;
  button(el).click();
  expect(calls).toEqual([]);
  await button(el).updateComplete;
  expect(button(el).shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
});
it("Close leaves without emitting a cancellation and leaves no registered dialog", async () => {
  const el = await mount();
  const calls = collect(el);
  let closes = 0;
  el.addEventListener("finish-table-close", () => closes++);
  await click(el, "[data-close]");
  await expect.poll(() => closes).toBe(1);
  expect(calls).toEqual([]);
  expect(dialogOpenUnder(el)).toBe(false);
});

it("retries a failed reason read only while the live dialog can ask", async () => {
  const el = await mount({ reasons: null });
  let reads = 0;
  el.retryReasons = async () => {
    reads++;
  };
  el.reasonsFailure = { failed: "adjust.reasons_error" };
  await el.updateComplete;
  await click(el, "[data-first-read-retry]");
  expect(reads).toBe(1);
  el.reasonsLoading = true;
  await el.updateComplete;
  root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  expect(reads).toBe(1);
  expect(button(el).disabled).toBe(true);
  el.reasonsLoading = false;
  await el.updateComplete;
  const closed = new Promise<void>((resolve) =>
    el.addEventListener("finish-table-close", () => resolve(), { once: true }),
  );
  await click(el, "[data-close]");
  await closed;
  await expect.poll(() => root(el).querySelector("wt-step-sheet")!.open).toBe(false);
  root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  expect(reads).toBe(1);
});
it("drops a deleted reason and its note after the configured list changes", async () => {
  const el = await mount();
  await reason(el, "other");
  const field = root(el).querySelector("wt-input")!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input")!),
    "Guests left",
  );
  el.reasons = [house];
  await el.updateComplete;
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("");
  expect(root(el).querySelector("wt-input")).toBeNull();
  expect(button(el).disabled).toBe(true);
});
it("cannot dispatch a choice from a detached or closed dialog", async () => {
  const el = await mount({ defaultReasonId: "house" });
  const calls = collect(el);
  el.remove();
  button(el).click();
  expect(calls).toEqual([]);
  document.body.appendChild(el);
  await el.updateComplete;
  const closed = new Promise<void>((resolve) =>
    el.addEventListener("finish-table-close", () => resolve(), { once: true }),
  );
  await click(el, "[data-close]");
  await closed;
  await expect.poll(() => root(el).querySelector("wt-step-sheet")!.open).toBe(false);
  button(el).click();
  expect(calls).toEqual([]);
  el.remove();
});
it("ignores bubbled close events from a nested control", async () => {
  const el = await mount();
  let closes = 0;
  el.addEventListener("finish-table-close", () => closes++);
  root(el)
    .querySelector("wt-menu-row")!
    .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(closes).toBe(0);
  expect(root(el).querySelector("wt-step-sheet")!.open).toBe(true);
});
it("keeps the confirmation busy until the parent clears its own in-flight state", async () => {
  const el = await mount({ defaultReasonId: "house" });
  const calls = collect(el);
  await click(el, "[data-confirm]");
  el.busy = true;
  await el.updateComplete;
  await button(el).updateComplete;
  expect(button(el).shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
  expect(root(el).querySelector<HTMLButtonElement>("[data-row-choice]")!.disabled).toBe(true);
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("House");
  el.busy = false;
  await el.updateComplete;
  expect(button(el).disabled).toBe(false);
  await click(el, "[data-confirm]");
  expect(calls).toHaveLength(2);
});

it("locks the unanswered fields while keeping the same confirmation available for retry", async () => {
  const el = await mount({ refunds: { flan: "5.50", croquetas: "15.00" } });
  await click(el, '[data-answer="cancel.started_charge"]');
  await reason(el);
  const locked = el as typeof el & { confirmationLocked: boolean };
  locked.confirmationLocked = true;
  el.requestUpdate();
  await el.updateComplete;
  expect(root(el).querySelector<HTMLButtonElement>("[data-row-choice]")!.disabled).toBe(true);
  expect(root(el).querySelector("wt-choice-tile")!.disabled).toBe(true);
  expect(button(el).disabled).toBe(false);
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    cancellations: [expect.objectContaining({ refundHandoff: true }), expect.any(Object)],
  });
});

it("keeps Close at the top and the message above the main action", async () => {
  const el = await mount({ defaultReasonId: "house", table: "Terrace 4" });
  const dialog = root(el).querySelector("wt-step-sheet")!;
  await dialog.updateComplete;
  const panel = dialog.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
  expect(dialog.modal).toBe(true);
  expect(panel.left).toBeGreaterThanOrEqual(0);
  expect(panel.right).toBeLessThanOrEqual(innerWidth);
  const top = root(el).querySelector("wt-step-sheet")!;
  expect(top.querySelector("[slot=heading]")?.textContent).toBe("Finish Terrace 4");
  expect(top.ariaLabel).toBe("Finish Terrace 4 3 dishes not served");
  expect(top.nameDetail).toBe("3 dishes not served");
  el.refusal = "Try again";
  await el.updateComplete;
  const actions = root(el).querySelector("wt-form-actions")!;
  await actions.updateComplete;
  const box = (selector: string) =>
    root(el).querySelector<HTMLElement>(selector)!.getBoundingClientRect();
  const main = box("[data-confirm]");
  expect(main.left).toBeCloseTo(box("[data-dish]").left, 0);
  const back = top.shadowRoot!.querySelector("wt-icon-button")!.getBoundingClientRect();
  const message = [...actions.shadowRoot!.querySelectorAll<HTMLElement>("*")].find(
    (node) => node.children.length === 0 && node.textContent?.trim() === "Try again",
  )!;
  expect(message).toBeDefined();
  const text = message.getBoundingClientRect();
  expect((await formMessageOf(actions))!.getBoundingClientRect().left).toBeCloseTo(main.left, 0);
  expect(text.bottom).toBeLessThanOrEqual(main.top);
  expect(back.bottom).toBeLessThanOrEqual(text.top);
});
it("shows the main action as the request in flight after a cancel", async () => {
  const el = await mount({ defaultReasonId: "house" });
  await click(el, "[data-confirm]");
  el.busy = true;
  await el.updateComplete;
  expect(button(el).loading).toBe(true);
  expect(button(el).variant).toBe("danger");
});

it("keeps the unit on one litre of unserved water", async () => {
  const el = await mount({ dishes: [{ ...water(), unitName: { en: "l" } }] });
  expect(root(el).querySelector(".name")!.textContent).toBe("Water\u00a01\u00a0l");
});

it("counts a weighed unserved dish as one dish in the heading", async () => {
  const ham = {
    ...water(),
    name: "Ham",
    quantity: "0.200",
    unitName: { en: "kg" },
    hardwareUnit: "kg" as const,
  };
  const el = await mount({ dishes: [ham, dish("flan")] });
  const sheet = root(el).querySelector("wt-step-sheet")!;
  expect(sheet.nameDetail).toBe("2 dishes not served");
  expect(root(el).querySelector(".name")!.textContent).toBe("Ham\u00a0200\u00a0g");
  el.dishes = [ham];
  await el.updateComplete;
  expect(sheet.nameDetail).toBe("1 dish not served");
});

it("localises the unserved total and dish quantity in Spanish", async () => {
  setLocale("es-ES");
  const el = await mount({ dishes: [{ ...dish("flan"), quantity: "0.500" }] });
  expect(root(el).querySelector("wt-step-sheet")!.nameDetail).toContain("0,5");
  expect(root(el).querySelector(".name")!.textContent).toContain("Flan\u00a0×\u00a00,5");
});

const water = (): UnservedDish => {
  const row = dish("flan");
  row.lineId = "water";
  row.name = "Water";
  row.context.components[0]!.lineId = "water";
  row.context.components[0]!.id = "ticket-water";
  return row;
};
const salad = (): UnservedDish => ({ ...dish("flan"), name: "Salad" });
const mountFree = (props: Partial<Dialog> = {}) =>
  mount({
    dishes: [water(), salad(), dish("croquetas")],
    refunds: { flan: "10.00", croquetas: "6.00" },
    freeItems: { water: ["flan", "croquetas"] },
    ...props,
  });
const refundOf = (calls: unknown[], lineId: string) =>
  (calls[0] as { cancellations: { lineId: string; refundHandoff?: boolean }[] }).cancellations.find(
    (row) => row.lineId === lineId,
  )!.refundHandoff;

it("gives a free item no separate refund choice and brings it back with every paid dish of its bill", async () => {
  const el = await mountFree();
  await reason(el);
  expect(
    root(el).querySelector('[data-dish="water"] :is([data-removal],wt-choice-tile)'),
  ).toBeNull();
  expect(root(el).querySelector('[data-dish="water"] .amount')).toBeNull();
  expect(root(el).querySelector('[data-dish="flan"] .amount')?.textContent).toContain("€10.00");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €16.00");
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(refundOf(calls, "water")).toBe(true);
  expect(refundOf(calls, "flan")).toBe(true);
});
it("leaves a free item out while a paid dish of its bill stays charged", async () => {
  const el = await mountFree({ dishes: [water(), salad(), dish("croquetas", "started")] });
  await click(el, '[data-answer="cancel.started_no_charge"]');
  await reason(el);
  await click(el, '[data-answer="cancel.started_charge"]');
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €10.00");
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(refundOf(calls, "water")).toBeUndefined();
  expect(refundOf(calls, "flan")).toBe(true);
});
it("never brings back a free item that follows no paid dish in the list", async () => {
  const el = await mountFree({ freeItems: { water: [] } });
  await reason(el);
  expect(
    root(el).querySelector('[data-dish="water"] :is([data-removal],wt-choice-tile)'),
  ).toBeNull();
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €16.00");
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(refundOf(calls, "water")).toBeUndefined();
});
it("shows only the free item message when a previous refund was spread over the bill", async () => {
  const el = await mountFree({
    dishes: [
      { ...water(), alreadyRefunded: "0.50" },
      { ...salad(), alreadyRefunded: "2.50" },
    ],
    refunds: {},
    freeItems: { water: ["flan"] },
  });
  const free = root(el).querySelector('[data-dish="water"]')!;
  expect(free.textContent).toContain("Given free: no refund");
  expect(free.textContent).not.toContain("already refunded");
  expect(root(el).textContent).toContain("€2.50 already refunded");
});
it("says on a free item's row that it gives no money back, in English and Spanish", async () => {
  const el = await mountFree({ dishes: [water(), salad(), dish("croquetas", "started")] });
  await click(el, '[data-answer="cancel.started_no_charge"]');
  const line = () => root(el).querySelector('[data-dish="water"] [data-free]')?.textContent?.trim();
  expect(line()).toBe("Given free: no refund");
  await click(el, '[data-answer="cancel.started_charge"]');
  expect(line()).toBe("Given free: no refund");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(line()).toBe(es["finish_table.free_kept"]);
  await click(el, '[data-answer="cancel.started_no_charge"]');
  expect(line()).toBe(es["finish_table.free_kept"]);
});
it("puts the last cent on the paid dish and sends both dishes", async () => {
  const el = await mountFree({
    dishes: [water(), salad()],
    refunds: { flan: "0.00", water: "0.00" },
    menuBills: ["bill-flan"],
    preview: async () => ({
      prices: { flan: "0.01", water: "0.00" },
      expectedRefunds: [{ billId: "bill-flan", overpaid: "0.01" }],
    }),
    freeItems: { water: ["flan"] },
  });
  await reason(el);
  expect(root(el).querySelector('[data-dish="flan"] [data-removal]')).not.toBeNull();
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €0.01");
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(refundOf(calls, "water")).toBe(true);
  expect(refundOf(calls, "flan")).toBe(true);
});
it("gives a paid dish worth €0.00 no deduction when its free item gives no money back", async () => {
  const el = await mountFree({
    dishes: [water(), salad()],
    refunds: { flan: "0.00" },
    freeItems: { water: ["flan"] },
  });
  expect(
    root(el).querySelector('[data-dish="flan"] :is([data-removal],wt-choice-tile)'),
  ).toBeNull();
});
it("sends a free item's Refund when the money left gave it no amount of its own", async () => {
  const el = await mountFree({
    refunds: { flan: "7.00" },
    freeItems: { water: ["flan"] },
  });
  await reason(el);
  expect(root(el).querySelector('[data-dish="water"] [data-free]')?.textContent?.trim()).toBe(
    "Given free: no refund",
  );
  const calls = collect(el);
  await click(el, "[data-confirm]");
  expect(refundOf(calls, "water")).toBe(true);
  expect(refundOf(calls, "flan")).toBe(true);
});

it.each([
  [390, 844],
  [740, 360],
] as const)(
  "at %i×%i keeps the failed reasons panel and Try again above the fixed buttons",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ reasons: null, reasonsFailure: { failed: "adjust.reasons_error" } });
    const actions = root(el).querySelector<WtFormActions>(".finish-footer wt-form-actions")!;
    expect(await formMessageOf(actions)).toBeNull();
    const line = root(el).querySelector("[data-first-read-failed] [role=alert]")!;
    expect(line?.textContent).toContain(t("adjust.reasons_error"));
    const retry = root(el).querySelector("[data-first-read-retry]")!;
    retry.scrollIntoView({ block: "nearest" });
    const buttons = [...root(el).querySelectorAll(".finish-footer wt-button")];
    await expect
      .poll(() => buttons.at(-1)!.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(height);
    const tops = buttons.map((button) => button.getBoundingClientRect().top);
    await expect
      .poll(() => retry.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(Math.min(...tops));
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(Math.min(...tops));
    el.reasonsFailure = undefined;
    await el.updateComplete;
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    buttons.forEach((button, at) =>
      expect(button.getBoundingClientRect().top).toBeCloseTo(tops[at]!, 0),
    );
  },
);

it("reserves one field from the start of a slow first reasons read", async () => {
  const el = await mount({ reasons: null, reasonsLoading: true });
  const height = () => root(el).querySelector('[role="status"]')!.getBoundingClientRect().height;
  expect.soft(height()).toBe(56);
  await expect.poll(() => root(el).querySelector("wt-placeholder")).not.toBeNull();
  expect.soft(height()).toBe(56);
  expect(root(el).querySelectorAll("wt-placeholder")).toHaveLength(1);
  expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
});

it("waits for both kitchen decisions before adding the unsent dessert to the refund", async () => {
  const el = await mount({
    dishes: [dish("salad", "fired"), dish("steak", "started"), unsentDessert()],
    refunds: { salad: "9.50", steak: "22.00", flan: "6.00" },
    defaultReasonId: "house",
  });
  const cards = [...root(el).querySelectorAll("wt-choice-tile")];
  expect(cards.map((card) => card.label)).toEqual([
    "Not started yet",
    "Started, still charge",
    "Started, don't charge",
    "Started, still charge",
    "Started, don't charge",
  ]);
  const hint = cards[0]!.shadowRoot!.querySelector('[part="hint"]')!;
  expect(getComputedStyle(hint).fontWeight).toBe(
    getComputedStyle(root(el).querySelector(".name")!).fontWeight,
  );
  expect(cards.every((card) => !card.selected)).toBe(true);
  expect(root(el).querySelector("wt-choice-tile [slot=detail]")).toBeNull();
  expect(cards[0]!.closest('[role="group"]')?.getAttribute("aria-label")).toBe(
    "Has the kitchen started it?",
  );
  expect(cards[3]!.closest('[role="group"]')?.getAttribute("aria-label")).toBe("Croquetas");
  expect(root(el).querySelector('[data-dish="flan"]')!.textContent).toContain("−\u2060€6.00");
  await userEvent.click(cards[0]!);
  expect(button(el).disabled).toBe(true);
  expect(button(el).textContent?.trim()).toBe("Cancel and refund");
  await userEvent.click(cards[3]!);
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €15.50");
  await userEvent.click(cards[4]!);
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €37.50");
});

it("still asks the kitchen question for a free or previously refunded dish without offering a deduction", async () => {
  const el = await mount({
    dishes: [{ ...dish("flan", "fired"), alreadyRefunded: "5.00" }, dish("water", "fired")],
    refunds: {},
    freeItems: { water: [] },
    defaultReasonId: "house",
  });
  const calls = collect(el);
  expect(root(el).textContent).toContain("€5.00 already refunded");
  expect(root(el).querySelectorAll("[data-sheet-question] .required")).toHaveLength(2);
  expect(root(el).textContent).toContain("Given free: no refund");
  expect([...root(el).querySelectorAll("wt-choice-tile")].map((tile) => tile.label)).toEqual([
    "Not started yet",
    "Started",
    "Not started yet",
    "Started",
  ]);
  expect(button(el).textContent?.trim()).toBe("Cancel");
  await click(el, '[data-dish="flan"] [data-answer="table.sent_not_started"]');
  expect(button(el).disabled).toBe(true);
  await click(el, '[data-dish="water"] [data-answer="table.sent_started"]');
  await click(el, "[data-confirm]");
  expect(calls[0]).toMatchObject({
    cancellations: [{ preparationStarted: false }, { preparationStarted: true }],
  });
  for (const id of ["water", "flan"]) expect(refundOf(calls, id)).toBeUndefined();
});

it("names a single unserved dish in the singular", async () => {
  const el = await mount({ dishes: [dish("flan")] });
  expect(root(el).querySelector("wt-step-sheet")!.nameDetail).toBe("1 dish not served");
});

it.each([true, false])("does not describe a held ticket as unsent (paper %s)", async (paper) => {
  const held = dish("flan");
  if (paper) held.context.components[0]!.holdPaperQueued = true;
  const el = await mount({ dishes: [held] });
  const line = root(el).querySelector("[data-removal]")!.textContent!;
  expect(line).toContain("Take it off the bill");
  expect(line).toContain("−\u2060€5.50");
  expect(line).not.toContain("Not sent");
});

it("shows the venue default on Reason and keeps it when staff go back without choosing", async () => {
  const el = await mount({ defaultReasonId: "house" });
  const row = () => root(el).querySelector("wt-menu-row");
  expect(row()?.value).toContain("House");
  expect(row()?.shadowRoot?.querySelector("[data-required]")?.textContent).toBe("*");
  await click(el, "button[data-row-choice]");
  expect(root(el).querySelector("wt-answer-row")!.current).toBe(true);
  expect(Array.from(root(el).querySelectorAll("wt-answer-row"), (item) => item.label)).toEqual([
    "House",
    "Other",
  ]);
  root(el).querySelector("wt-step-sheet")!.dispatchEvent(new CustomEvent("wt-step-sheet-back"));
  await el.updateComplete;
  expect(row()?.value).toContain("House");
  expect(button(el).disabled).toBe(false);
});

it("opens Other on its own step and keeps the kitchen answer and note on Back", async () => {
  const el = await mount({ dishes: [dish("flan", "fired")] });
  await click(el, '[data-answer="table.sent_not_started"]');
  await reason(el, "other");
  expect(root(el).querySelector("[data-dish]")).toBeNull();
  expect(root(el).textContent).toContain(t("cancel.few_words"));
  root(el)
    .querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Guests left" } }));
  await el.updateComplete;
  await userEvent.click(page.elementLocator(backButton(el)));
  await el.updateComplete;
  expect(root(el).querySelector("wt-choice-tile")!.selected).toBe(true);
  expect(root(el).querySelector("wt-menu-row")!.value).toBe("Other");
  expect(button(el).disabled).toBe(false);
  await reason(el, "other");
  expect(root(el).querySelector("wt-input")!.value).toBe("Guests left");
});

it("explains a changed free dish pairing and lets staff keep a charge", async () => {
  const el = await mount({
    defaultReasonId: "house",
    menuBills: ["bill-flan"],
    dishes: [dish("flan", "started")],
    refunds: { flan: "0.00" },
    preview: async (order) => {
      if (order.length)
        throw Object.assign(new Error(), { code: "tab.free_item_with_dish", reason: "not_listed" });
      return { prices: { flan: "19.00" }, expectedRefunds: [] };
    },
  });
  await click(el, '[data-answer="cancel.started_no_charge"]');
  expect(button(el).disabled).toBe(true);
  const actions = root(el).querySelector<WtFormActions>(".finish-footer wt-form-actions")!;
  expect((await formMessageOf(actions))?.textContent).toContain(
    "A dish given free on this bill now comes back",
  );
  expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
  await click(el, '[data-answer="cancel.started_charge"]');
  expect(button(el).disabled).toBe(false);
  expect(await formMessageOf(actions)).toBeNull();
});

it("keeps both unstarted dishes editable after an advance refusal", async () => {
  const el = await mount({
    defaultReasonId: "house",
    menuBills: ["bill-flan"],
    dishes: [unsentDessert(), { ...dish("soup", "fired"), billId: "bill-flan" }],
    refunds: { flan: "0.00", soup: "0.00" },
    preview: async (order) => {
      if (order.length === 2) throw { code: "bill.overpaid" };
      return { prices: { flan: "13.00", soup: "6.00" }, expectedRefunds: [] };
    },
  });
  await click(el, '[data-answer="table.sent_not_started"]');
  const keep = '[data-answer="cancel.paid_still_charge"]';
  expect(root(el).querySelectorAll(keep)).toHaveLength(2);
  await click(el, '[data-dish="flan"] ' + keep);
  expect(root(el).querySelectorAll(keep)).toHaveLength(2);
  expect(button(el).disabled).toBe(false);
});

type Quote = Awaited<ReturnType<Dialog["preview"]>>;
/** One bill paid €14.00 with two discounted set menus: both Soups and the Sirloin were never sent.
 * `quotes` holds the box's amounts by the dishes it was asked to take off; `asked` lists each ask. */
async function mountLeftOut(
  quotes: Record<string, () => Promise<Quote>> = {},
  more: UnservedDish[] = [],
  changedTable?: Dialog["changedTable"],
) {
  const asked: string[] = [];
  const unsent = (lineId: string, name: string) => ({
    ...unsentDessert(),
    lineId,
    name,
    billId: "bill",
  });
  const box: typeof quotes = {
    "soup,soup-2,steak": async () => quoteOf("1.00", { soup: null, "soup-2": null, steak: "1.00" }),
    steak: async () => quoteOf("1.00", { soup: "6.00", "soup-2": "6.00", steak: "1.00" }),
    "steak,soup": async () => quoteOf("7.00", { soup: "6.00", "soup-2": null, steak: "1.00" }),
    "steak,soup-2": async () => quoteOf("7.00", { soup: null, "soup-2": "6.00", steak: "1.00" }),
    ...quotes,
  };
  const rows = [
    unsent("soup", "Soup"),
    unsent("soup-2", "Soup"),
    unsent("steak", "Sirloin"),
    ...more.map((row) => ({ ...row, billId: "bill" })),
  ];
  const el = await mount({
    dishes: rows,
    refunds: Object.fromEntries(rows.map(({ lineId }) => [lineId, "0.00"])),
    menuBills: ["bill"],
    defaultReasonId: "house",
    changedTable,
    preview: (order) => {
      asked.push(order.join());
      return box[order.join()]!();
    },
  });
  await settled(el);
  return { el, asked };
}
const quoteOf = (overpaid: string, prices: Quote["prices"]): Quote => ({
  prices,
  expectedRefunds: [{ billId: "bill", overpaid }],
});
async function settled(el: Dialog) {
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
}
const answerOf = (el: Dialog, id: string, answer = "cancel.off_bill") =>
  root(el).querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    `[data-dish="${id}"] [data-answer="${answer}"]`,
  )!;

it("lets staff take off a Soup the box left out as the window opened", async () => {
  const { el, asked } = await mountLeftOut();
  const calls = collect(el);
  expect(asked).toEqual(["soup,soup-2,steak", "steak"]);
  expect(button(el).textContent!.trim()).toBe("Cancel and refund €1.00");
  for (const id of ["soup", "soup-2"]) {
    expect(answerOf(el, id)).toMatchObject({ disabled: false, selected: false });
    expect(answerOf(el, id).hint).toContain("€6.00");
  }
  await click(el, '[data-dish="soup"] [data-answer="cancel.off_bill"]');
  await settled(el);
  expect(button(el).textContent!.trim()).toBe("Cancel and refund €7.00");
  expect(answerOf(el, "soup-2").disabled).toBe(true);
  expect(asked).toEqual(["soup,soup-2,steak", "steak", "steak,soup"]);
  await click(el, "[data-confirm]");
  expect(calls).toMatchObject([
    {
      expectedRefunds: [{ billId: "bill", overpaid: "7.00" }],
      cancellations: [
        { lineId: "soup-2" },
        { lineId: "steak", refundHandoff: true },
        { lineId: "soup", refundHandoff: true },
      ],
    },
  ]);
  expect(calls[0]).not.toHaveProperty("cancellations.0.refundHandoff");
});

const stillCharge = "cancel.paid_still_charge";
const cardsOf = (el: Dialog, id: string) =>
  [...root(el).querySelectorAll<HTMLElement>(`[data-dish="${id}"] [data-answer]`)].map(
    (card) => card.dataset.answer,
  );

it("keeps both cards of a left-out Soup once it is taken off, so it can be taken back", async () => {
  const { el } = await mountLeftOut();
  const total = () => button(el).textContent!.trim();
  const both = ["cancel.off_bill", stillCharge];
  const tap = async (id: string, answer: string) => {
    const card = answerOf(el, id, answer);
    pastEarlyPress();
    await userEvent.click(page.elementLocator(card));
    await el.updateComplete;
    expect(answerOf(el, id, answer)).toBe(card);
    expect(root(el).activeElement).toBe(card);
    await settled(el);
    expect(root(el).activeElement).toBe(card);
    expect(card.selected).toBe(true);
    expect(cardsOf(el, "soup")).toEqual(both);
    expect(cardsOf(el, "soup-2")).toEqual(both);
    // The Sirloin never went back to being charged.
    expect(cardsOf(el, "steak")).toEqual([]);
  };
  await tap("soup", "cancel.off_bill");
  expect(total()).toBe("Cancel and refund €7.00");
  expect(answerOf(el, "soup").hint).toContain("€6.00");
  expect(answerOf(el, "soup", stillCharge)).toMatchObject({ selected: false, hint: "€0.00" });
  await tap("soup", stillCharge);
  expect(total()).toBe("Cancel and refund €1.00");
  expect(answerOf(el, "soup").selected).toBe(false);
  await tap("soup-2", "cancel.off_bill");
  expect(total()).toBe("Cancel and refund €7.00");
  expect(answerOf(el, "soup").disabled).toBe(true);
});

it("shows a taken-off Soup as a plain line again once the dishes are read again", async () => {
  const { el } = await mountLeftOut();
  await click(el, '[data-dish="soup"] [data-answer="cancel.off_bill"]');
  await settled(el);
  el.preview = async () => quoteOf("7.00", { soup: "6.00", "soup-2": "0.00", steak: "1.00" });
  el.dishes = el.dishes.map((row) => ({ ...row, billRevision: 8 }));
  await settled(el);
  await settled(el);
  for (const { lineId } of el.dishes) expect(cardsOf(el, lineId)).toEqual([]);
});

it("keeps the extra still-charge card of a sent dish once another answer is chosen", async () => {
  let leaveOut = true;
  const { el } = await mountLeftOut(
    {
      "steak,flan": async () =>
        quoteOf("4.00", {
          soup: null,
          "soup-2": null,
          steak: "1.00",
          flan: leaveOut ? null : "3.00",
        }),
    },
    [dish("flan", "fired")],
  );
  const own = ["table.sent_not_started", "cancel.started_charge", "cancel.started_no_charge"];
  expect(cardsOf(el, "flan")).toEqual(own);
  await click(el, '[data-dish="flan"] [data-answer="table.sent_not_started"]');
  await settled(el);
  expect(answerOf(el, "flan", stillCharge).selected).toBe(true);
  leaveOut = false;
  await click(el, '[data-dish="flan"] [data-answer="table.sent_not_started"]');
  await settled(el);
  expect(answerOf(el, "flan", "table.sent_not_started").selected).toBe(true);
  expect(cardsOf(el, "flan")).toEqual([...own, stillCharge]);
});

const sentCards = ["table.sent_not_started", "cancel.started_charge", "cancel.started_no_charge"];

it("lets staff go back to still charging a sent dish after tapping Not started yet", async () => {
  let leaveOut = true;
  const { el } = await mountLeftOut(
    {
      "steak,flan": async () =>
        leaveOut
          ? quoteOf("1.00", { soup: null, "soup-2": null, steak: "1.00", flan: null })
          : quoteOf("4.00", { soup: null, "soup-2": null, steak: "1.00", flan: "3.00" }),
    },
    [dish("flan", "fired"), dish("croquetas", "fired")],
  );
  const tap = async (answer: string, total: string) => {
    const card = answerOf(el, "flan", answer);
    pastEarlyPress();
    await userEvent.click(page.elementLocator(card));
    await settled(el);
    expect(answerOf(el, "flan", answer)).toBe(card);
    expect(root(el).activeElement).toBe(card);
    expect(card.selected).toBe(true);
    expect(cardsOf(el, "flan")).toEqual([...sentCards, stillCharge]);
    expect(cardsOf(el, "croquetas")).toEqual(sentCards);
    expect(button(el).textContent!.trim()).toBe(`Cancel and refund ${total}`);
  };
  await click(el, '[data-dish="croquetas"] [data-answer="cancel.started_charge"]');
  await click(el, '[data-dish="flan"] [data-answer="table.sent_not_started"]');
  await settled(el);
  leaveOut = false;
  await tap(stillCharge, "€1.00");
  await tap("table.sent_not_started", "€4.00");
  expect(answerOf(el, "flan", "table.sent_not_started").hint).toContain("€3.00");
  expect(answerOf(el, "flan", stillCharge)).toMatchObject({ selected: false, hint: "€0.00" });
  await tap(stillCharge, "€1.00");
  await tap("cancel.started_charge", "€1.00");
  el.dishes = el.dishes.map((row) => ({ ...row, billRevision: 8 }));
  await settled(el);
  await settled(el);
  expect(cardsOf(el, "flan")).toEqual(sentCards);
});

it("does not keep a sent dish's still-charge card that was shown but never chosen", async () => {
  const { el } = await mountLeftOut(
    {
      steak: async () =>
        quoteOf("1.00", { soup: "6.00", "soup-2": "6.00", steak: "1.00", flan: null }),
      "steak,soup": async () =>
        quoteOf("7.00", { soup: "6.00", "soup-2": null, steak: "1.00", flan: "3.00" }),
    },
    [dish("flan", "fired")],
  );
  expect(cardsOf(el, "flan")).toEqual([...sentCards, stillCharge]);
  await click(el, '[data-dish="flan"] [data-answer="cancel.started_charge"]');
  await click(el, '[data-dish="soup"] [data-answer="cancel.off_bill"]');
  await settled(el);
  expect(button(el).textContent!.trim()).toBe("Cancel and refund €7.00");
  expect(cardsOf(el, "flan")).toEqual(sentCards);
});

it.each([
  ["leaves out the Sirloin too", async () => quoteOf("0.00", { soup: "6.00", steak: null })],
  ["cannot answer", () => Promise.reject(new Error())],
])("asks once more and keeps the first amounts when the box %s", async (_what, second) => {
  const { el, asked } = await mountLeftOut({ steak: second });
  expect(asked).toEqual(["soup,soup-2,steak", "steak"]);
  expect(button(el).textContent!.trim()).toBe("Cancel and refund €1.00");
  expect(button(el).disabled).toBe(false);
  expect(answerOf(el, "soup").disabled).toBe(true);
  expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
});

it("asks only once when the box leaves every chosen dish out", async () => {
  const { el, asked } = await mountLeftOut({
    "soup,soup-2,steak": async () => quoteOf("0.00", { soup: null, "soup-2": null, steak: null }),
    "": async () => quoteOf("0.00", { soup: null, "soup-2": null, steak: null }),
  });
  expect(asked).toEqual(["soup,soup-2,steak"]);
  expect(button(el).textContent!.trim()).toBe("Cancel");
});

it.each([
  ["cancel.started_no_charge", "€6.00", true],
  ["cancel.started_charge", "€1.00", false],
])("keeps what staff tapped when the second answer arrives late (%s)", async (tap, total, off) => {
  let arrive!: (quote: Quote) => void;
  const { el, asked } = await mountLeftOut(
    {
      steak: () => new Promise((resolve) => (arrive = resolve)),
      "steak,flan": async () =>
        quoteOf("6.00", { soup: "4.00", "soup-2": "4.00", steak: "1.00", flan: "5.00" }),
    },
    [dish("flan", "started")],
  );
  await click(el, `[data-dish="flan"] [data-answer="${tap}"]`);
  await settled(el);
  arrive(quoteOf("1.00", { soup: "6.00", "soup-2": "6.00", steak: "1.00", flan: "3.00" }));
  await settled(el);
  expect(answerOf(el, "flan", tap).selected).toBe(true);
  expect(button(el).textContent!.trim()).toBe(`Cancel and refund ${total}`);
  expect(answerOf(el, "soup").hint).toContain(off ? "€4.00" : "€6.00");
  expect(asked).toEqual(["soup,soup-2,steak", "steak", ...(off ? ["steak,flan"] : [])]);
});

it.each([
  ["passes on that the table changed", "party.out_of_date", undefined, 1],
  ["passes on that the table was closed elsewhere", "party.not_open", undefined, 1],
  ["keeps any other refusal quiet", "tab.free_item_with_dish", undefined, 0],
  [
    "stays quiet once staff changed what comes off",
    "party.out_of_date",
    '[data-dish="flan"] [data-answer="cancel.started_no_charge"]',
    0,
  ],
  ["stays quiet once Finish was pressed", "party.out_of_date", "[data-confirm]", 0],
  ["stays quiet once Finish's answer was lost", "party.not_open", "[data-confirm]", 0, true],
])("when the second answer is refused, %s", async (_what, code, tap, times, lost = false) => {
  let refuse!: (error: unknown) => void;
  const changed = vi.fn<NonNullable<Dialog["changedTable"]>>(async () => {});
  const { el, asked } = await mountLeftOut(
    {
      steak: () => new Promise((_resolve, reject) => (refuse = reject)),
      "steak,flan": async () =>
        quoteOf("6.00", { soup: "4.00", "soup-2": "4.00", steak: "1.00", flan: "5.00" }),
    },
    tap?.includes("flan") ? [dish("flan", "started")] : [],
    changed,
  );
  const calls = collect(el);
  expect(asked).toEqual(["soup,soup-2,steak", "steak"]);
  if (tap) await click(el, tap);
  expect(calls).toHaveLength(tap === "[data-confirm]" ? 1 : 0);
  expect(asked).toHaveLength(tap?.includes("flan") ? 3 : 2);
  if (lost) {
    el.busy = true;
    await el.updateComplete;
    Object.assign(el, { busy: false, confirmationLocked: true });
    await el.updateComplete;
    expect(button(el).disabled).toBe(false);
  }
  const error = { code, partyId: "v1" };
  refuse(error);
  await settled(el);
  expect(changed.mock.calls).toEqual(Array.from({ length: times }, () => [error]));
});
