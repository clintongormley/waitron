import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./custom-item-rates-dialog.js";
import type { CustomItemRates, TillCustomItemRatesDialog } from "./custom-item-rates-dialog.js";

class RatesLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  chosen: CustomItemRates[] = [];
  override render() {
    return html`<till-custom-item-rates-dialog
        .items=${[{ key: "a", name: "Cake" }]}
        .rates=${["10.00", "21.00"]}
        @custom-item-rates-cancel=${() => this.closes++}
        @custom-item-rates=${(event: CustomEvent<CustomItemRates>) => this.chosen.push(event.detail)}
      ></till-custom-item-rates-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("custom-item-rates-leave-test-app", RatesLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<RatesLeaveApp>("custom-item-rates-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("till-custom-item-rates-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
async function choose(form: TillCustomItemRatesDialog, value: string) {
  form
    .shadowRoot!.querySelector('wt-combobox[name="takeawayRate"]')!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  await form.updateComplete;
}
async function question(app: RatesLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it("closing with a rate chosen asks, keeps the rate, then discards it", async () => {
  const { app, form } = await mount();
  await choose(form, "21.00");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(form.shadowRoot!.querySelector("wt-combobox")!.value).toBe("21.00");
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.chosen).toEqual([]);
  expect(unload()).toBe(false);
});

it("Cancel with a rate chosen discards it without asking, as every Cancel does", async () => {
  const { app, form } = await mount();
  await choose(form, "21.00");
  form.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
  expect(unload()).toBe(false);
});

it("closing with nothing chosen does not ask", async () => {
  const { app } = await mount();
  expect(unload()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("Choose leaves nothing unsaved behind", async () => {
  const { app, form } = await mount();
  await choose(form, "10.00");
  form.shadowRoot!.querySelector<HTMLElement>("[data-rates-choose]")!.click();
  expect(app.chosen).toEqual([{ rates: { a: 1000 } }]);
  expect(unload()).toBe(false);
});

it("retained controls of a dialog taken out cannot choose, cancel or change the draft", async () => {
  const { app, form } = await mount();
  await choose(form, "21.00");
  const chooseButton = form.shadowRoot!.querySelector<HTMLElement>("[data-rates-choose]")!;
  form.remove();
  chooseButton.click();
  form.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
  await choose(form, "10.00");
  form.shadowRoot!.querySelector("wt-dialog")!.dispatchEvent(new Event("wt-close"));
  expect(app.chosen).toEqual([]);
  expect(app.closes).toBe(0);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("wt-combobox")!.value).toBe("21.00");
  expect(unload()).toBe(true);
});
