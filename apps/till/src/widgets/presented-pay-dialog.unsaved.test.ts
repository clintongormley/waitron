import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./presented-pay-dialog.js";
import type { PresentedPayDetail, TillPresentedPayDialog } from "./presented-pay-dialog.js";
import { cashBackButton, cashKeypad, deepActive } from "../../test/cash-pay.js";

class PresentedPayLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  paid: PresentedPayDetail[] = [];
  override render() {
    return html`<till-presented-pay-dialog
        .open=${true}
        .amount=${"30.00"}
        .takesCash=${true}
        .capabilities=${["hand-keyed-card-payment"]}
        @presented-pay-close=${() => this.closes++}
        @presented-pay=${(event: CustomEvent<PresentedPayDetail>) => this.paid.push(event.detail)}
      ></till-presented-pay-dialog
      >${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("presented-pay-leave-test-app", PresentedPayLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<PresentedPayLeaveApp>("presented-pay-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("till-presented-pay-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
function click(form: TillPresentedPayDialog, selector: string) {
  form.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
}
async function openCash(form: TillPresentedPayDialog) {
  click(form, "[data-quiet-pay-cash]");
  await form.updateComplete;
}
function back(form: TillPresentedPayDialog) {
  form
    .shadowRoot!.querySelector("[data-cash-pay] wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
}
const onCash = (form: TillPresentedPayDialog) =>
  form.shadowRoot!.querySelector("[data-cash-pay]") !== null;
async function fill(form: TillPresentedPayDialog, name: string, value: string) {
  const field = form.shadowRoot!.querySelector<
    HTMLElementTagNameMap["wt-input"] | HTMLElementTagNameMap["wt-price-input"]
  >(`[name=${name}]`)!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
  return input;
}
async function question(app: PresentedPayLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
async function answer(app: PresentedPayLeaveApp, decision: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

for (const route of ["Back", "Escape"] as const) {
  it(`${route} from Cash with typed cash returns to the sheet at once and takes nothing`, async () => {
    const { app, form } = await mount();
    await openCash(form);
    await fill(form, "tendered", "40.00");
    if (route === "Back") back(form);
    else await userEvent.keyboard("{Escape}");
    await expect.poll(() => onCash(form)).toBe(false);
    expect((await question(app)).open).toBe(false);
    expect(app.closes).toBe(0);
    expect(unload()).toBe(false);
    expect(app.paid).toEqual([]);

    await openCash(form);
    expect(
      form.shadowRoot!.querySelector<HTMLInputElement & { value: string }>(
        "[data-cash-pay] [name=tendered]",
      )!.value,
    ).toBe("");
  });
}

for (const [opener, route] of [
  ['input[name="method"][value="cash"]', "Escape"],
  ["[data-presented-pay-take]", "Back"],
] as const) {
  it(`Cash opened from ${opener} takes focus to its keypad, and ${route} hands it back`, async () => {
    const { form } = await mount();
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>(opener)!);
    await form.updateComplete;
    expect(onCash(form)).toBe(true);
    await expect.poll(deepActive).toBe(cashKeypad(form));
    if (route === "Back") await userEvent.click(cashBackButton(form)!);
    else await userEvent.keyboard("{Escape}");
    await form.updateComplete;
    expect(onCash(form)).toBe(false);
    const control = form.shadowRoot!.querySelector<HTMLElement>(opener)!;
    await expect.poll(deepActive).toBe(control.shadowRoot?.querySelector("button") ?? control);
  });
}
it("a navigation away with typed cash asks first, and closes only on Discard", async () => {
  const { app, form } = await mount();
  await openCash(form);
  await fill(form, "tendered", "40.00");
  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  void dialog.requestClose("navigation");
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
  expect(app.closes).toBe(0);
  void dialog.requestClose("navigation");
  await answer(app, "discard");
  await expect.poll(() => app.closes).toBe(1);
  expect(app.paid).toEqual([]);
});

it("an untouched sheet, or cash typed back to empty, closes without a question", async () => {
  const { app, form } = await mount();
  expect(unload()).toBe(false);
  await openCash(form);
  await fill(form, "tendered", "40");
  expect(unload()).toBe(true);
  await fill(form, "tendered", "");
  expect(unload()).toBe(false);
  back(form);
  await expect.poll(() => onCash(form)).toBe(false);
  form
    .shadowRoot!.querySelector("wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("a typed operation number counts, compared trimmed", async () => {
  const { app, form } = await mount();
  click(form, "[data-quiet-pay-manual]");
  await form.updateComplete;
  await fill(form, "externalRef", "   ");
  expect(unload()).toBe(false);
  await fill(form, "externalRef", " slip-9 ");
  expect(unload()).toBe(true);
  form
    .shadowRoot!.querySelector("wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
  click(form, "[data-presented-pay-take]");
  await expect.poll(() => app.paid.length).toBe(1);
  expect(app.paid).toEqual([
    { method: "manual", externalProvider: "other", externalRef: "slip-9" },
  ]);
});

it("Escape from Other card machine discards the details and returns to Pay on Discard", async () => {
  const { app, form } = await mount();
  click(form, "[data-quiet-pay-manual]");
  await form.updateComplete;
  await fill(form, "externalRef", "slip-9");

  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  await answer(app, "discard");
  await expect
    .poll(() => form.shadowRoot!.querySelector("wt-top-bar")?.heading)
    .toBe(t("action.pay"));
  expect(app.closes).toBe(0);
  expect(app.paid).toEqual([]);
  click(form, "[data-quiet-pay-manual]");
  await form.updateComplete;
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="externalRef"]',
    )!.value,
  ).toBe("");
});

it("a payment being sent drops a pending question and blocks closing; a refusal keeps the draft", async () => {
  const { app, form } = await mount();
  await openCash(form);
  await fill(form, "tendered", "40.00");
  void form.shadowRoot!.querySelector("wt-dialog")!.requestClose("navigation");
  const q = await question(app);
  expect(q.open).toBe(true);
  const old = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.busy = true;
  await form.updateComplete;
  await expect.poll(() => q.open).toBe(false);
  old.click();
  await userEvent.keyboard("{Escape}");
  expect(app.closes).toBe(0);

  form.busy = false;
  form.refusal = { code: "sale.unconfirmed" };
  await form.updateComplete;
  expect(unload()).toBe(true);
});

it("after a refusal on Cash, Back leaves a sheet whose Take payment works", async () => {
  const { app, form } = await mount();
  form.capabilities = [];
  await form.updateComplete;
  await openCash(form);
  await fill(form, "tendered", "90");
  click(form, "[data-cash-pay] [data-pay-continue]");
  expect(app.paid).toEqual([{ method: "cash", tendered: "90" }]);
  form.busy = true;
  await form.updateComplete;
  form.busy = false;
  form.refusal = { code: "management.request_invalid" };
  await form.updateComplete;

  back(form);
  await expect.poll(() => onCash(form)).toBe(false);
  await form.updateComplete;
  const take = form.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    "[data-quiet-pay-cash]",
  )!;
  expect(take.disabled).toBe(false);
  expect(
    form.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
  ).not.toContain(t("form.fix_fields"));
});

it("closing from outside and reopening starts a clean sheet", async () => {
  const { form } = await mount();
  await openCash(form);
  await fill(form, "tendered", "40.00");
  form.open = false;
  await form.updateComplete;
  expect(unload()).toBe(false);
  form.open = true;
  await form.updateComplete;
  expect(unload()).toBe(false);
  expect(onCash(form)).toBe(false);
  await openCash(form);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>("[name=tendered]")!
      .value,
  ).toBe("");
});

it("a removed sheet holds nothing", async () => {
  const { form } = await mount();
  await openCash(form);
  await fill(form, "tendered", "40.00");
  form.remove();
  expect(unload()).toBe(false);
});

it("outside-card details alone protect the draft and normalized reverts are clean", async () => {
  const { form } = await mount();
  form.sumUpConnected = true;
  await form.updateComplete;
  click(form, "[data-quiet-pay-manual]");
  await form.updateComplete;
  expect(unload()).toBe(false);
  await fill(form, "externalMachine", " Spare ");
  expect(unload()).toBe(true);
  await fill(form, "externalMachine", "   ");
  expect(unload()).toBe(false);
  const providers = page
    .elementLocator(form)
    .getByRole("radiogroup", { name: t("tender.outside_source") });
  await providers.getByRole("radio", { name: t("tender.outside_other") }).click();
  await form.updateComplete;
  expect(unload()).toBe(true);
  await providers.getByRole("radio", { name: t("tender.outside_sumup") }).click();
  await form.updateComplete;
  expect(unload()).toBe(false);
});
