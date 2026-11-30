import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./custom-item-dialog.js";
import type { CustomItemDetail, TillCustomItemDialog } from "./custom-item-dialog.js";

class CustomItemLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  added: CustomItemDetail[] = [];
  override render() {
    return html`<till-custom-item-dialog
        .stations=${[]}
        .rates=${[]}
        @custom-item-cancel=${() => this.closes++}
        @custom-item-add=${(event: CustomEvent<CustomItemDetail>) => this.added.push(event.detail)}
      ></till-custom-item-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("custom-item-leave-test-app", CustomItemLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<CustomItemLeaveApp>("custom-item-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("till-custom-item-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
async function typeName(form: TillCustomItemDialog, value: string) {
  const input = form
    .shadowRoot!.querySelector('wt-input[name="name"]')!
    .shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await form.updateComplete;
  return input;
}
async function question(app: CustomItemLeaveApp) {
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
const cancel = (form: TillCustomItemDialog) =>
  form.shadowRoot!.querySelector<HTMLElement>("[data-custom-cancel]")!.click();

it("closing with a typed name asks, keeps the name, then discards it", async () => {
  const { app, form } = await mount();
  const input = await typeName(form, "Cake");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Cake");
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.added).toEqual([]);
  expect(unload()).toBe(false);
});

it("Cancel with a typed name discards it without asking, as every Cancel does", async () => {
  const { app, form } = await mount();
  await typeName(form, "Cake");
  cancel(form);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
  expect(app.added).toEqual([]);
  expect(unload()).toBe(false);
});

it("a name typed and cleared again closes without asking", async () => {
  const { app, form } = await mount();
  await typeName(form, "Cake");
  await typeName(form, "  ");
  expect(unload()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("Add leaves nothing unsaved behind", async () => {
  const { app, form } = await mount();
  await typeName(form, "Cake");
  for (const key of "5")
    form
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
      .click();
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
  expect(app.added).toHaveLength(1);
  expect(unload()).toBe(false);
});

it("retained controls of a window taken out cannot add, cancel or replace the draft", async () => {
  const { app, form } = await mount();
  const input = await typeName(form, "Cake");
  form
    .shadowRoot!.querySelector("till-numeric-pad")!
    .shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!
    .click();
  await form.updateComplete;
  const add = form.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!;
  form.remove();
  add.click();
  cancel(form);
  input.value = "Pie";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  form.shadowRoot!.querySelector("wt-dialog")!.dispatchEvent(new Event("wt-close"));
  expect(app.added).toEqual([]);
  expect(app.closes).toBe(0);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("wt-input")!.value).toBe("Cake");
  expect(unload()).toBe(true);
});

it("a window closed by its dialog ignores a close event from inside it, and a later Add", async () => {
  const { app, form } = await mount();
  await typeName(form, "Cake");
  form
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  expect(app.closes).toBe(0);
  cancel(form);
  await expect.poll(() => app.closes).toBe(1);
  cancel(form);
  form.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
  expect(app.closes).toBe(1);
  expect(app.added).toEqual([]);
});
