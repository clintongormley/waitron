import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, type WtDialog, type WtInput } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./venue-details-panel.js";

class LegalNameLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-venue-details-panel
        .section=${"business"}
        .api=${this.api}
      ></dashboard-venue-details-panel>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("legal-name-leave-test-app", LegalNameLeaveApp);

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function fixture(field = "legal-name") {
  setLocale("en-GB");
  const renameTaxpayer = vi.fn();
  const api = {
    liveData: new LiveData(),
    getVenueDetails: async () => venueDetailsFixture(),
    taxIdChangeState: async () => ({ available: true }),
    renameTaxpayer,
  } as unknown as DashboardApi;
  const { el: app } = await mountWidget<LegalNameLeaveApp>("legal-name-leave-test-app", { api });
  const panel = app.shadowRoot!.querySelector("dashboard-venue-details-panel")!;
  await expect
    .poll(() => panel.shadowRoot?.querySelector(`[data-test=change-${field}]`))
    .toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>(`[data-test=change-${field}]`)!.click();
  const host = panel.shadowRoot!.querySelector(
    field === "legal-name" ? "dashboard-legal-name-dialog" : "dashboard-tax-id-dialog",
  )!;
  await expect.poll(() => host.shadowRoot?.querySelector("wt-input")).toBeTruthy();
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  await expect.poll(() => dialog.open).toBe(true);
  const input = dialog.querySelector<WtInput>(
    field === "legal-name" ? "wt-input[name=legalName]" : "wt-input[name=taxId]",
  )!;
  await input.updateComplete;
  return { app, host, dialog, input, renameTaxpayer };
}

async function question(app: LegalNameLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

async function choose(app: LegalNameLeaveApp, choice: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
  await q.updateComplete;
}

it("an untouched dialog closes on Escape without asking", async () => {
  const { app, dialog, input } = await fixture();
  input.shadowRoot!.querySelector("input")!.focus();
  const closed = dialogClosed(dialog);
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(dialog.open).toBe(false);
  expect((await question(app)).open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("a typed name asks before Escape, and Keep keeps it", async () => {
  const { app, dialog, input, renameTaxpayer } = await fixture();
  input.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{End} 2");
  await expect.poll(() => app.leave.coordinator.isDirty()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
  expect(dialog.open).toBe(true);
  await choose(app, "keep");
  await expect.poll(async () => (await question(app)).open).toBe(false);
  expect(dialog.open).toBe(true);
  expect(input.value).toBe("Issuer SL 2");
  expect(renameTaxpayer).not.toHaveBeenCalled();
});

it("a typed name asks before Escape, and Discard closes without renaming", async () => {
  const { app, dialog, input, renameTaxpayer } = await fixture();
  input.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{End} 2");
  await expect.poll(() => app.leave.coordinator.isDirty()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
  expect(dialog.open).toBe(true);
  const closed = dialogClosed(dialog);
  await choose(app, "discard");
  await closed;
  expect(dialog.open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(renameTaxpayer).not.toHaveBeenCalled();
});

it("the panel being hidden closes the dialog and releases its draft", async () => {
  const { app, dialog, input, renameTaxpayer } = await fixture();
  input.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{End} 2");
  await expect.poll(() => app.leave.coordinator.isDirty()).toBe(true);
  const closed = dialogClosed(dialog);
  app
    .shadowRoot!.querySelector("dashboard-venue-details-panel")!
    .dispatchEvent(new Event("venue-settings-hidden"));
  await closed;
  expect(dialog.open).toBe(false);
  expect(dialog.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect((await question(app)).open).toBe(false);
  expect(renameTaxpayer).not.toHaveBeenCalled();
});

it("asks before discarding a changed tax ID", async () => {
  const { app, input } = await fixture("tax-id");
  input.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{End}2{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
});

it.each(["cancel", "escape"])("%s stops a waiting save", async (action) => {
  const { app, dialog, input } = await fixture("tax-id");
  let pause!: Promise<void>;
  const request = deferred<void>();
  app.api.changeTaxId = async (_input, _current, wait) => {
    await request.promise;
    pause = wait!(60000);
    await pause;
    expect.unreachable("retried");
  };
  input.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}B87654323{Enter}");
  const save = dialog.querySelector("wt-button:not([slot])")!;
  await expect.poll(() => save.hasAttribute("loading")).toBe(true);
  expect(dialog.dismissible).toBe(false);
  request.resolve();
  await expect.poll(() => dialog.dismissible).toBe(true);
  if (action === "cancel") {
    const closed = dialogClosed(dialog);
    const cancel = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[slot=cancel]")!;
    expect(cancel.disabled).toBe(false);
    cancel.click();
    await closed;
    await expect(pause).rejects.toMatchObject({ name: "AbortError" });
    return;
  }
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(app)).open).toBe(true);
  await choose(app, "keep");
  await expect(pause).rejects.toMatchObject({ name: "AbortError" });
  await expect.poll(() => save.hasAttribute("loading")).toBe(false);
  expect(input.disabled).toBe(false);
  expect(dialog.querySelector("wt-form-actions")!.error).toBeFalsy();
});
