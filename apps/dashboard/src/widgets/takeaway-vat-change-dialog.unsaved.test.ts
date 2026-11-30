import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, type WtDialog, type WtUnsavedChanges } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  dialogClosed,
  mountWidget,
  reattachAfterDetachedUpdate,
} from "./test-helpers.js";
import type { TakeawayVatChangeDialog } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

class TakeawayVatLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly closed = vi.fn();
  override render() {
    return html`<dashboard-takeaway-vat-change-dialog
        .open=${true}
        productName="Paella"
        .rates=${["10", "21"]}
        .earliest=${"2027-01-01"}
        @takeaway-vat-close=${this.closed}
      ></dashboard-takeaway-vat-change-dialog>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("takeaway-vat-leave-test-app", TakeawayVatLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function fixture() {
  setLocale("en-GB");
  const { el: app } = await mountWidget<TakeawayVatLeaveApp>("takeaway-vat-leave-test-app", {});
  const form = app.shadowRoot!.querySelector<TakeawayVatChangeDialog>(
    "dashboard-takeaway-vat-change-dialog",
  )!;
  await form.updateComplete;
  const dialog = form.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  await dialog.updateComplete;
  const rate = form.shadowRoot!.querySelector("wt-combobox[name=takeawayVatRate]")!;
  return { app, form, dialog, rate };
}

async function warning(app: TakeawayVatLeaveApp) {
  await app.updateComplete;
  const reminder = app.shadowRoot!.querySelector<WtUnsavedChanges>("wt-unsaved-changes")!;
  await reminder.updateComplete;
  return reminder;
}

it("opens clean, and choosing a rate then putting it back leaves it clean", async () => {
  const { app, form, rate } = await fixture();
  expect(
    form.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "wt-input[name=takeawayVatFrom]",
    )!.value,
  ).toBe("2027-01-01");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await chooseOption(rate, "21");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await chooseOption(rate, "");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("closes a clean dialog on Escape without asking", async () => {
  const { app, dialog } = await fixture();
  const closed = dialogClosed(dialog);
  await userEvent.keyboard("{Escape}");
  await closed;
  await expect.poll(() => app.closed.mock.calls.length).toBe(1);
});

it("asks before closing a chosen rate, keeps it on Keep and closes only on Discard", async () => {
  const { app, form, dialog, rate } = await fixture();
  await chooseOption(rate, "21");
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  const reminder = await warning(app);
  await expect.poll(() => reminder.open).toBe(true);
  await userEvent.click(reminder.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  expect(dialog.open).toBe(true);
  expect(app.closed).not.toHaveBeenCalled();
  expect((rate as HTMLElement & { value: string }).value).toBe("21");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => reminder.open).toBe(true);
  const closed = dialogClosed(dialog);
  await userEvent.click(reminder.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await closed;
  await expect.poll(() => app.closed.mock.calls.length).toBe(1);
  expect(form.open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("closes without asking once the host says the sent change is saved", async () => {
  const { app, form, dialog, rate } = await fixture();
  await chooseOption(rate, "21");
  await form.updateComplete;
  const closed = dialogClosed(dialog);
  form.closeSaved({ rate: "21", from: "2027-01-01" });
  await closed;
  await expect.poll(() => app.closed.mock.calls.length).toBe(1);
  expect(app.shadowRoot!.querySelector<WtUnsavedChanges>("wt-unsaved-changes")!.open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("taken off the page and put back, it closes and tells its host, dropping the draft and any leave question", async () => {
  const { app, form, rate } = await fixture();
  await chooseOption(rate, "21");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await reattachAfterDetachedUpdate(form);
  expect(form.open).toBe(false);
  expect(app.closed).toHaveBeenCalledOnce();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  form.open = true;
  await form.updateComplete;
  expect(
    form.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "wt-combobox[name=takeawayVatRate]",
    )!.value,
  ).toBe("");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
