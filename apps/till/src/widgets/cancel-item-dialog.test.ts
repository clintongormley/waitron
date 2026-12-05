import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { CancellationRead } from "../api/line-cancel-types.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./cancel-item-dialog.js";

type Dialog = LitElement & {
  name: string;
  lineId: string;
  lineIds: string[] | undefined;
  unitPrecision: number;
  consent: CancellationRead | null;
  refundAvailable: boolean;
  reasons: (typeof cancelReason)[] | null;
  reasonsLoading: boolean;
  busy: boolean;
  refusal: string;
  preparationStarted: boolean;
};
const cancelReason = {
  id: "house",
  name: "House",
  actions: ["cancel"] as ["cancel"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void" as const,
};
const read = (
  status: CancellationRead["context"]["billStatus"] = "open",
  stage: CancellationRead["context"]["stage"] = "not_started",
): CancellationRead => ({
  billId: "bill-1",
  ...(status === "settled" ? { refundValue: { quantity: "3.000", gross: "10.00" } } : {}),
  revision: 4,
  billRevision: 2,
  context: {
    billStatus: status,
    stage,
    components: [
      {
        id: "ticket-1",
        lineId: "dish-1",
        state: stage === "started" ? "preparing" : "queued",
        firedAt: stage === "started" ? "2026-10-17T10:00:00Z" : null,
        requestedAt: null,
        stationId: "station-1",
        quantity: "3.000",
        kitchenQuantity: "3.000",
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  },
});
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
async function mount(over: Partial<Dialog> = {}) {
  const { el } = await mountWidget<Dialog>("till-cancel-item-dialog", {
    name: "Pizza",
    lineId: "dish-1",
    unitPrecision: 0,
    consent: read(),
    refundAvailable: false,
    reasons: [cancelReason],
    busy: false,
    refusal: "",
    ...over,
  });
  await el.updateComplete;
  return el;
}
const root = (el: Dialog) => el.shadowRoot!;
const button = (el: Dialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!;
const choices = (el: Dialog) =>
  [...root(el).querySelectorAll<HTMLInputElement>("input[name=outcome]")].map((x) => x.value);
async function click(el: Dialog, selector = "[data-confirm]") {
  await userEvent.click(page.elementLocator(root(el).querySelector<HTMLElement>(selector)!));
  await el.updateComplete;
}
async function fill(el: Dialog, value: string) {
  const stepper = root(el).querySelector("wt-number-stepper")!;
  await stepper.updateComplete;
  await userEvent.fill(page.elementLocator(stepper.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}
async function pickReason(el: Dialog) {
  const field = root(el).querySelector("wt-combobox")!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "house" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
function collect(el: Dialog) {
  const calls: unknown[] = [];
  el.addEventListener("cancel-item-choice", (e) => calls.push((e as CustomEvent).detail));
  return calls;
}

it("offers only off-bill cancellation before preparation and carries the full consent", async () => {
  const consent = read();
  const el = await mount({ consent });
  const calls = collect(el);
  expect(choices(el)).toEqual(["remove_charge"]);
  expect(root(el).textContent).toContain("Pizza");
  await fill(el, "2");
  await click(el);
  expect(calls).toEqual([{ lineId: "dish-1", quantity: "2", outcome: "remove_charge", consent }]);
  // A second click while the app processes the choice must not repeat it.
  button(el).click();
  expect(calls).toHaveLength(1);
});
it("requires an explicit money choice for started work", async () => {
  const el = await mount({ consent: read("open", "started") });
  const calls = collect(el);
  expect(choices(el)).toEqual(["keep_charge", "remove_charge"]);
  expect(root(el).textContent).toContain("Already being prepared or served");
  expect(button(el).disabled).toBe(true);
  expect(button(el).variant).toBe("secondary");
  await click(el, "input[value=keep_charge]");
  await pickReason(el);
  expect(button(el).disabled).toBe(false);
  expect(button(el).variant).toBe("danger");
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "keep_charge",
      reasonId: "house",
      consent: read("open", "started"),
    },
  ]);
});
it.each(["not_started", "started"] as const)(
  "paid %s work offers refund only when its public handoff is available",
  async (stage) => {
    const el = await mount({ consent: read("settled", stage) });
    expect(choices(el)).toEqual([]);
    el.refundAvailable = true;
    await el.updateComplete;
    expect(choices(el)).toEqual([]);
    expect(button(el).disabled).toBe(true);
    const calls = collect(el);
    await click(el, 'input[name="refund"]');
    await pickReason(el);
    await click(el);
    expect(calls).toEqual([
      {
        lineId: "dish-1",
        quantity: "3",
        outcome: "refund",
        reasonId: "house",
        consent: read("settled", stage),
      },
    ]);
    expect(Object.keys(calls[0] as object)).not.toContain("amount");
  },
);
it.each([
  ["en", "This bill is closed"],
  ["es", es["cancel_item.paid"]],
] as const)("says in %s that a paid dish's bill is closed", async (locale, words) => {
  setLocale(locale);
  const el = await mount({ consent: read("settled") });
  expect(root(el).querySelector("[data-stage]")?.textContent?.trim()).toBe(words);
});
it("requires paid keep-payment consent even when refund is unavailable", async () => {
  const el = await mount({ consent: read("settled") });
  expect(button(el).disabled).toBe(true);
  expect(button(el).textContent?.trim()).toBe("Cancel");
  await pickReason(el);
  expect(button(el).disabled).toBe(false);
});
it("keeps Cancel quiet before any attempt while its quantity is invalid", async () => {
  const el = await mount();
  await fill(el, "0");
  expect(button(el).disabled).toBe(true);
  expect(button(el).variant).toBe("secondary");
  expect(root(el).querySelector("wt-number-stepper")!.error).toBe("");
  await fill(el, "2");
  expect(button(el).disabled).toBe(false);
});

it.each(["", "0", "-1", "1.5", "4", "abc", "1e0"])(
  "refuses invalid whole-dish quantity %j without sending",
  async (value) => {
    const el = await mount();
    const calls = collect(el);
    await fill(el, value);
    button(el).click();
    await el.updateComplete;
    expect(calls).toEqual([]);
    expect(root(el).querySelector("wt-number-stepper")!.error).not.toBe("");
    expect(button(el).disabled).toBe(true);
    await fill(el, "2");
    expect(root(el).querySelector("wt-number-stepper")!.error).toBe("");
    expect(button(el).disabled).toBe(false);
  },
);
it("offers only the active quantity after a charged cancellation", async () => {
  const consent = read();
  consent.context.components[0]!.cancelledQuantity = "2.000";
  const el = await mount({ consent });
  const calls = collect(el);
  expect(root(el).querySelector("wt-number-stepper")!.max).toBe(1);
  await click(el);
  expect(calls).toEqual([{ lineId: "dish-1", quantity: "1", outcome: "remove_charge", consent }]);
});
it("localises a weighed cancellation while sending its canonical whole active quantity", async () => {
  setLocale("es-ES");
  const consent = read();
  Object.assign(consent.context.components[0]!, { quantity: "1.250", cancelledQuantity: "0.500" });
  const el = await mount({ consent, unitPrecision: 3 });
  const calls = collect(el);
  expect(root(el).querySelector("wt-number-stepper")).toBeNull();
  expect(root(el).textContent).toContain("0,75");
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "0.750", outcome: "remove_charge", consent },
  ]);
});
it.each(["exhausted", "missing", "abandoned"])(
  "offers no confirmation for an %s subject",
  async (why) => {
    const consent = read();
    if (why === "exhausted") consent.context.components[0]!.cancelledQuantity = "3.000";
    if (why === "missing") consent.context.components[0]!.lineId = "another-dish";
    if (why === "abandoned") consent.context.billStatus = "abandoned";
    const el = await mount({ consent });
    expect(button(el).disabled).toBe(true);
    expect(choices(el)).toEqual([]);
  },
);
it("clears pre-start consent when a refresh reports kitchen advancement", async () => {
  const el = await mount();
  const calls = collect(el);
  await fill(el, "2");
  el.consent = read("open", "started");
  await el.updateComplete;
  expect(button(el).disabled).toBe(true);
  expect(choices(el)).toEqual(["keep_charge", "remove_charge"]);
  await click(el, "input[value=remove_charge]");
  await pickReason(el);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "remove_charge",
      reasonId: "house",
      consent: read("open", "started"),
    },
  ]);
});
it("forgets a chosen refund when it becomes unavailable", async () => {
  const el = await mount({ consent: read("settled"), refundAvailable: true });
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(true);
  await pickReason(el);
  el.refundAvailable = false;
  await el.updateComplete;
  expect(button(el).disabled).toBe(false);
  expect(button(el).textContent?.trim()).toBe("Cancel");
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(choices(el)).toEqual([]);
});
it("a generic refusal permits retry and retains the chosen quantity", async () => {
  const el = await mount();
  const calls = collect(el);
  await fill(el, "2");
  await click(el);
  el.refusal = "Connection failed";
  await el.updateComplete;
  const actions = root(el).querySelector("wt-form-actions")!;
  await actions.updateComplete;
  expect(actions.shadowRoot!.textContent).toContain("Connection failed");
  expect(button(el).disabled).toBe(false);
  await click(el);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
});
it("keeps controls inert while busy and after disconnection", async () => {
  const el = await mount({ busy: true });
  const calls = collect(el);
  button(el).click();
  expect(calls).toEqual([]);
  el.busy = false;
  await el.updateComplete;
  const submit = button(el);
  el.remove();
  submit.click();
  expect(calls).toEqual([]);
});
it.each(["busy", "disconnected"])("ignores a retained quantity control after %s", async (state) => {
  const el = await mount();
  const quantity = root(el).querySelector("wt-number-stepper")!;
  if (state === "busy") el.busy = true;
  else el.remove();
  quantity.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "1" }, bubbles: true, composed: true }),
  );
  if (state === "busy") el.busy = false;
  else document.body.appendChild(el);
  await el.updateComplete;
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "3", outcome: "remove_charge", consent: read() },
  ]);
});
it("keeps a nested close event from discarding the cancellation choice", async () => {
  const el = await mount();
  await fill(el, "2");
  const closed: Event[] = [];
  el.addEventListener("cancel-item-close", (event) => closed.push(event));
  root(el)
    .querySelector("wt-number-stepper")!
    .dispatchEvent(new CustomEvent("wt-close", { detail: {}, bubbles: true, composed: true }));
  await el.updateComplete;
  expect(closed).toEqual([]);
  expect(root(el).querySelector("wt-dialog")!.open).toBe(true);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "remove_charge", consent: read() },
  ]);
});
it("does not show a refund amount for an invalid quantity", async () => {
  const el = await mount({ consent: read("settled"), refundAvailable: true });
  await pickReason(el);
  expect(button(el).textContent).toContain("€10.00");
  await fill(el, "0");
  expect(button(el).textContent).not.toContain("€");
  expect(button(el).disabled).toBe(true);
  const calls = collect(el);
  button(el).click();
  await el.updateComplete;
  expect(calls).toEqual([]);
  await fill(el, "2");
  expect(button(el).textContent).toContain("€6.67");
  expect(button(el).disabled).toBe(false);
});
it("loads reasons when preparation is answered and shares the pending read across changed answers", async () => {
  const consent = read("settled");
  consent.context.components[0]!.firedAt = "2026-10-19T10:00:00Z";
  const el = await mount({ consent, reasons: null, refundAvailable: true });
  const requests: Event[] = [];
  el.addEventListener("cancel-item-reasons", (event) => requests.push(event));
  await click(el, 'input[name="preparation"][value="yes"]');
  expect(requests).toHaveLength(1);
  el.reasonsLoading = true;
  await el.updateComplete;
  await click(el, 'input[name="preparation"][value="no"]');
  expect(requests).toHaveLength(1);
  expect(button(el).disabled).toBe(true);
  el.reasons = [cancelReason];
  el.reasonsLoading = false;
  await el.updateComplete;
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "refund",
      reasonId: "house",
      preparationStarted: false,
      consent,
    },
  ]);
});
it("does not expose a caller-mutable consent through its choice event", async () => {
  const consent = read();
  const el = await mount({ consent });
  const calls = collect(el);
  await click(el);
  consent.context.components[0]!.quantity = "99.000";
  expect((calls[0] as { consent: CancellationRead }).consent.context.components[0]!.quantity).toBe(
    "3.000",
  );
});

it("retains a choice across an equivalent passive refresh with different object and component order", async () => {
  const consent = read("open", "started");
  consent.context.components.push({
    ...consent.context.components[0]!,
    id: "extra-ticket",
    lineId: "extra",
    quantity: "6.000",
    kitchenQuantity: "6.000",
  });
  const el = await mount({ consent });
  const calls = collect(el);
  await fill(el, "2");
  await click(el, "input[value=keep_charge]");
  await pickReason(el);
  el.consent = {
    ...consent,
    context: {
      ...consent.context,
      components: [...consent.context.components]
        .reverse()
        .map((row) => Object.fromEntries(Object.entries(row).reverse()) as typeof row),
    },
  };
  await el.updateComplete;
  expect(button(el).disabled).toBe(false);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "2",
      outcome: "keep_charge",
      reasonId: "house",
      consent: el.consent,
    },
  ]);
});
it.each([
  "paid",
  "extra",
  "quantity",
  "kitchenQuantity",
  "servedQuantity",
  "cancelledQuantity",
  "revision",
  "billRevision",
  "firedAt",
  "ticketId",
  "requestedAt",
  "stationId",
])("a changed %s refresh requires fresh money consent", async (change) => {
  const consent = read("open", "started");
  const el = await mount({ consent });
  await click(el, "input[value=keep_charge]");
  await pickReason(el);
  const next = structuredClone(consent);
  if (change === "paid") next.context.billStatus = "settled";
  else if (change === "extra")
    next.context.components.push({
      ...next.context.components[0]!,
      lineId: "extra",
      id: "extra-ticket",
    });
  else if (change === "revision") next.revision++;
  else if (change === "billRevision") next.billRevision++;
  else if (change === "firedAt") next.context.components[0]!.firedAt = null;
  else if (change === "ticketId") next.context.components[0]!.id = "replacement";
  else if (change === "requestedAt")
    next.context.components[0]!.requestedAt = "2026-10-17T09:59:00Z";
  else if (change === "stationId") next.context.components[0]!.stationId = "station-2";
  else Object.assign(next.context.components[0]!, { [change]: "1.000" });
  el.consent = next;
  await el.updateComplete;
  expect(button(el).disabled).toBe(true);
  expect(root(el).querySelectorAll("input:checked")).toHaveLength(0);
});
it("Enter on the quantity field confirms once and contains the primitive change event", async () => {
  const el = await mount();
  const calls = collect(el);
  const leaks: Event[] = [];
  el.addEventListener("wt-change", (event) => leaks.push(event));
  await fill(el, "2");
  const stepper = root(el).querySelector("wt-number-stepper")!;
  const input = stepper.shadowRoot!.querySelector("input")!;
  await userEvent.click(page.elementLocator(input));
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(calls).toHaveLength(1);
  expect(leaks).toEqual([]);
});
it("Close and native Escape emit a contained close once without a choice", async () => {
  const el = await mount();
  const calls = collect(el);
  const closed: Event[] = [];
  const leaked: Event[] = [];
  el.addEventListener("cancel-item-close", (event) => closed.push(event));
  el.addEventListener("wt-close", (event) => leaked.push(event));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => closed.length).toBe(1);
  expect(calls).toEqual([]);
  expect(leaked).toEqual([]);
  root(el).querySelector<HTMLElement>("[data-close]")!.click();
  expect(closed).toHaveLength(1);
});
it("normalizes a whole quantity with leading zeros before handing it to the server flow", async () => {
  const el = await mount();
  const calls = collect(el);
  await fill(el, "02");
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "remove_charge", consent: read() },
  ]);
});
it("marks the quantity as required for a counted dish", async () => {
  const el = await mount();
  expect(root(el).querySelector("wt-number-stepper")!.required).toBe(true);
});
it.each(["replacement", "in-place"])(
  "never confirms refreshed %s facts before the new choices have rendered",
  async (mode) => {
    const el = await mount();
    const calls = collect(el);
    const next = mode === "replacement" ? read("open", "started") : el.consent!;
    next.context.stage = "started";
    if (mode === "replacement") el.consent = next;
    button(el).click();
    expect(calls).toEqual([]);
    await el.updateComplete;
    expect(button(el).disabled).toBe(true);
    await click(el, "input[value=remove_charge]");
    await pickReason(el);
    await click(el);
    expect(calls).toHaveLength(1);
    expect((calls[0] as { consent: CancellationRead }).consent.context.stage).toBe("started");
  },
);
it("an invalid submission puts focus back in the marked quantity field", async () => {
  const el = await mount();
  await fill(el, "0");
  expect(button(el).disabled).toBe(true);
  button(el).click();
  await el.updateComplete;
  const field = root(el).querySelector("wt-number-stepper")!;
  await expect
    .poll(() => field.shadowRoot!.activeElement)
    .toBe(field.shadowRoot!.querySelector("input"));
});
it("the native minus and plus controls stop at one and the active maximum", async () => {
  const el = await mount();
  const field = root(el).querySelector("wt-number-stepper")!;
  await field.updateComplete;
  const minus = field.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!;
  const plus = field.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="1"]')!;
  expect(plus.disabled).toBe(true);
  await userEvent.click(page.elementLocator(minus));
  await userEvent.click(page.elementLocator(minus));
  await el.updateComplete;
  expect(field.value).toBe("1");
  expect(minus.disabled).toBe(true);
  await userEvent.click(page.elementLocator(plus));
  await el.updateComplete;
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "remove_charge", consent: read() },
  ]);
});

it.each(["not_started", "started"] as const)(
  "uses one Refund tick and a named paid %s action",
  async (stage) => {
    const consent = {
      ...read("settled", stage),
      saleId: "sale",
      refundValue: { quantity: "3.000", gross: "10.00" },
    };
    const el = await mount({ consent, refundAvailable: true });
    expect(choices(el)).toEqual([]);
    const tick = root(el).querySelector<HTMLInputElement>('input[name="refund"]');
    expect(tick).not.toBeNull();
    expect(tick!.checked).toBe(stage === "not_started");
    expect(button(el).textContent?.trim()).toBe(
      stage === "not_started" ? "Cancel and refund €10.00" : "Cancel",
    );
    expect(button(el).disabled).toBe(true);
    await pickReason(el);
    expect(button(el).disabled).toBe(false);
    const calls = collect(el);
    await click(el);
    expect(calls).toEqual([
      {
        lineId: "dish-1",
        quantity: "3",
        outcome: stage === "not_started" ? "refund" : "keep_charge",
        reasonId: "house",
        consent,
      },
    ]);
  },
);
it("updates the paid refund label from the filed value and allocates the last cent after earlier cancellations", async () => {
  const consent = {
    ...read("settled"),
    saleId: "sale",
    refundValue: { quantity: "3.000", gross: "10.00" },
  };
  consent.context.components[0]!.cancelledQuantity = "2.000";
  const el = await mount({ consent, refundAvailable: true });
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €3.33");
  await click(el, 'input[name="refund"]');
  expect(button(el).textContent?.trim()).toBe("Cancel");
  await click(el, 'input[name="refund"]');
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €3.33");
});
it("asks preparation before defaulting a fired paid dish's Refund tick", async () => {
  const consent = {
    ...read("settled"),
    saleId: "sale",
    refundValue: { quantity: "3.000", gross: "10.00" },
  };
  consent.context.components[0]!.firedAt = "2026-10-19T10:00:00Z";
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  await click(el, 'input[name="preparation"][value="no"]');
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(true);
  await click(el, 'input[name="preparation"][value="yes"]');
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(false);
});
it("takes the started answer given on the till, asking no preparation question", async () => {
  const consent = read();
  consent.context.components[0]!.firedAt = "2026-10-19T10:00:00Z";
  const el = await mount({ consent, preparationStarted: true });
  expect(root(el).querySelector("[data-preparation]")).toBeNull();
  expect(choices(el)).toEqual(["keep_charge", "remove_charge"]);
  const outcomes = root(el).querySelectorAll<HTMLInputElement>("input[name=outcome]");
  expect([...outcomes].filter((outcome) => outcome.checked)).toEqual([]);
  await click(el, 'input[name="outcome"][value="keep_charge"]');
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "keep_charge",
      reasonId: "house",
      preparationStarted: true,
      consent,
    },
  ]);
});
it("offers the unserved 2 of a partly served paid line", async () => {
  const consent = read("settled", "started");
  consent.context.components[0]!.servedQuantity = "1.000";
  const el = await mount({ consent, refundAvailable: true });
  expect(choices(el)).toEqual([]);
  expect(root(el).querySelector('input[name="refund"]')).not.toBeNull();
  const stepper = root(el).querySelector("wt-number-stepper")!;
  expect(stepper.max).toBe(2);
  expect(stepper.value).toBe("2");
  await pickReason(el);
  expect(button(el).disabled).toBe(false);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "keep_charge", reasonId: "house", consent },
  ]);
});
it("offers no paid cancellation for a wholly served dish", async () => {
  const consent = read("settled", "started");
  consent.context.components[0]!.servedQuantity = "3.000";
  const el = await mount({ consent, refundAvailable: true });
  expect(choices(el)).toEqual([]);
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(button(el).disabled).toBe(true);
});
it("offers a paid line's unserved quantity", async () => {
  const consent = {
    ...read("settled", "started"),
    saleId: "sale",
    refundValue: { quantity: "3.000", gross: "10.00" },
  };
  consent.context.components[0]!.servedQuantity = "1.000";
  const el = await mount({ consent, refundAvailable: true });
  const stepper = root(el).querySelector("wt-number-stepper")!;
  expect(stepper.max).toBe(2);
  expect(stepper.value).toBe("2");
  await click(el, 'input[name="refund"]');
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(true);
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €6.67");
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "refund", reasonId: "house", consent },
  ]);
});
it("does not offer a paid Refund tick without a filed value", async () => {
  const missing = read("settled");
  delete missing.refundValue;
  const el = await mount({ consent: missing, refundAvailable: true });
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(button(el).textContent?.trim()).toBe("Cancel");
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "keep_charge",
      reasonId: "house",
      consent: missing,
    },
  ]);
});

it("recomputes a partial Refund amount with exact cent allocation", async () => {
  const consent = read("settled");
  const el = await mount({ consent, refundAvailable: true });
  await fill(el, "1");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €3.33");
  await fill(el, "2");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €6.67");
  const next = structuredClone(consent);
  next.context.components[0]!.cancelledQuantity = "1.000";
  el.consent = next;
  await el.updateComplete;
  await fill(el, "1");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €3.34");
});
it("uses Back and the required-note hint in the cancellation form", async () => {
  const el = await mount({
    consent: read("open", "started"),
    reasons: [{ ...cancelReason, noteRequired: true }],
  });
  expect(root(el).querySelector("[data-close]")!.textContent?.trim()).toBe("Back");
  await click(el, 'input[value="keep_charge"]');
  await pickReason(el);
  expect(
    root(el).querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="note"]')!.placeholder,
  ).toBe("Say why");
});

it("shows its in-flight cancellation on the native action button", async () => {
  const el = await mount({ busy: true });
  await button(el).updateComplete;
  expect(button(el).shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
});

/** A paid row of three portions filed as one €10.00 row, each quantity 1, `cancelled` of each
 * already cancelled; `rowRefunds` is what the server reads for the portions still on the row. */
const paidRow = (
  cancelled: Record<string, string> = {},
  rowRefunds = ["3.33", "3.33", "3.34"],
  gross = "10.00",
): CancellationRead => {
  const base = read("settled");
  return {
    ...base,
    refundValue: { quantity: "3.000", gross },
    rowRefunds,
    context: {
      ...base.context,
      components: ["dish-1", "dish-2", "dish-3"].map((lineId, i) => ({
        ...base.context.components[0]!,
        id: `ticket-${i + 1}`,
        lineId,
        quantity: "1.000",
        kitchenQuantity: "1.000",
        cancelledQuantity: cancelled[lineId] ?? "0.000",
      })),
    },
  };
};
const rowIds = ["dish-1", "dish-2", "dish-3"];
it("A803 portion grouping: a grouped row offers a count up to its three portions", async () => {
  const el = await mount({ consent: paidRow(), lineIds: rowIds, refundAvailable: true });
  const stepper = root(el).querySelector<HTMLElement & { max: number }>("wt-number-stepper")!;
  expect(stepper.max).toBe(3);
});
it.each([
  ["1", {}, undefined, "€3.33"],
  ["2", {}, undefined, "€6.66"],
  ["1", { "dish-3": "1.000" }, ["3.33", "3.34"], "€3.33"],
] as const)(
  "A803 portion grouping: the refund shown for %s of a paid row of three (cancelled before: %o) is its portions' own refunds, as the server records it",
  async (count, cancelled, refunds, amount) => {
    const el = await mount({
      consent: paidRow(cancelled, refunds && [...refunds]),
      lineIds: rowIds,
      refundAvailable: true,
    });
    await fill(el, count);
    expect(button(el).textContent?.trim()).toBe(`Cancel and refund ${amount}`);
  },
);
it("shows one salad of an uneven row refunding what the server records, not a third of the row", async () => {
  // Three salads filed as one €28.13 row: the server records €9.37 for the first one the row gives
  // up, where a third of the row would round to €9.38.
  const el = await mount({
    consent: paidRow({}, ["9.37", "9.38", "9.38"], "28.13"),
    lineIds: rowIds,
    refundAvailable: true,
  });
  await fill(el, "1");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €9.37");
});
it("does not offer a row's Refund tick without its portions' refunds", async () => {
  const consent = paidRow();
  delete consent.rowRefunds;
  const el = await mount({ consent, lineIds: rowIds, refundAvailable: true });
  await fill(el, "1");
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(button(el).textContent?.trim()).toBe("Cancel");
});

const withWater = (): CancellationRead => ({
  ...read("settled"),
  saleId: "sale",
  withFree: [{ lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "1.67" }],
});
const freeLine = (el: Dialog) => root(el).querySelector("[data-with-free]")?.textContent?.trim();

it("lists the free items coming back with the last paid dish and counts them in the amount", async () => {
  const consent = withWater();
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(true);
  expect(freeLine(el)).toBe("Comes back with it, given free: 1 × Water");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €11.67");
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    {
      lineId: "dish-1",
      quantity: "3",
      outcome: "refund",
      reasonId: "house",
      consent,
      withFree: ["water-1"],
    },
  ]);
});
it("names the free items in Spanish", async () => {
  setLocale("es");
  const el = await mount({ consent: withWater(), refundAvailable: true });
  expect(freeLine(el)).toBe(es["cancel_item.with_free"].replace("{dishes}", "1 × Water"));
});
it("leaves the free items on the bill when the cancel takes only some portions", async () => {
  const consent = withWater();
  const el = await mount({ consent, refundAvailable: true });
  await fill(el, "2");
  expect(freeLine(el)).toBeUndefined();
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €6.67");
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "2", outcome: "refund", reasonId: "house", consent },
  ]);
});
it("sends no free items when Refund is unticked", async () => {
  const consent = withWater();
  const el = await mount({ consent, refundAvailable: true });
  await click(el, 'input[name="refund"]');
  expect(freeLine(el)).toBeUndefined();
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "3", outcome: "keep_charge", reasonId: "house", consent },
  ]);
});
it("offers Refund for a last paid dish worth €0.00 on its own when the free item coming back is worth more", async () => {
  const consent: CancellationRead = {
    ...withWater(),
    refundValue: { quantity: "3.000", gross: "0.00" },
    withFree: [{ lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "0.01" }],
  };
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector<HTMLInputElement>('input[name="refund"]')!.checked).toBe(true);
  expect(freeLine(el)).toBe("Comes back with it, given free: 1 × Water");
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €0.01");
});
it("offers no Refund tick for a dish worth €0.00 with no free item coming back", async () => {
  const consent: CancellationRead = {
    ...read("settled"),
    saleId: "sale",
    refundValue: { quantity: "3.000", gross: "0.00" },
  };
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
});
it("offers no Refund tick for a dish given free", async () => {
  const consent: CancellationRead = { ...read("settled"), saleId: "sale", givenFree: true };
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(button(el).textContent?.trim()).toBe("Cancel");
});
it("says a served free item cannot come back and offers no refund for every portion", async () => {
  const consent: CancellationRead = {
    ...withWater(),
    withFree: [
      {
        lineId: "water-1",
        name: "Water",
        quantity: "1.000",
        refundAmount: "1.67",
        served: true,
      },
    ],
  };
  const el = await mount({ consent, refundAvailable: true });
  expect(root(el).querySelector('input[name="refund"]')).toBeNull();
  expect(freeLine(el)).toBeUndefined();
  expect(root(el).querySelector("[data-free-served]")?.textContent?.trim()).toBe(
    "A dish given free with this one has been served, so it cannot come back with it. Cancel this dish here, then refund it from the receipt.",
  );
  expect(button(el).textContent?.trim()).toBe("Cancel");
  await pickReason(el);
  const calls = collect(el);
  await click(el);
  expect(calls).toEqual([
    { lineId: "dish-1", quantity: "3", outcome: "keep_charge", reasonId: "house", consent },
  ]);
});
it("still offers the dish's own refund for fewer portions while a free item is served", async () => {
  const consent: CancellationRead = {
    ...withWater(),
    withFree: [
      { lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "1.67", served: true },
    ],
  };
  const el = await mount({ consent, refundAvailable: true });
  await fill(el, "2");
  expect(root(el).querySelector("[data-free-served]")).toBeNull();
  await click(el, 'input[name="refund"]');
  expect(button(el).textContent?.trim()).toBe("Cancel and refund €6.67");
});
