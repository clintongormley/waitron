import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { LeaveController, type WtDialog, type WtMasterKeyInput } from "@waitron/ui";
import { cleanupWidgets, dialogClosed, mountWidget } from "./test-helpers.js";
import "./recovery-pack-dialog.js";

class CheckLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  checkBackup = vi.fn();
  override render() {
    return html`<dashboard-recovery-pack-dialog .api=${this}></dashboard-recovery-pack-dialog>
      ${this.leave.render({ heading: "Unsaved changes", message: "Leave?", keepLabel: "Keep", discardLabel: "Discard" })}`;
  }
}
customElements.define("backup-check-leave-test-app", CheckLeaveApp);
afterEach(cleanupWidgets);

it("asks before discarding a partial key, then opens with an empty field", async () => {
  const { el: app } = await mountWidget<CheckLeaveApp>("backup-check-leave-test-app", {});
  const host = app.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!;
  host.show(
    {
      latest: null,
      cloudMissing: false,
      keep: null,
      backupsUseOlderKey: false,
      masterKey: null,
      timeZone: "Europe/Madrid",
      backupKey: null,
    },
    "check",
  );
  await host.updateComplete;
  const input = () => host.shadowRoot!.querySelector<WtMasterKeyInput>("wt-master-key-input")!;
  await input().updateComplete;
  input()
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { bubbles: true, composed: true, detail: { value: "88DP" } }),
    );
  const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  await expect.poll(() => dialog.open).toBe(true);
  const closed = dialogClosed(dialog);
  void dialog.requestClose("escape");
  await app.updateComplete;
  const prompt = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => prompt.open).toBe(true);
  prompt.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await closed;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  host.show(
    {
      latest: null,
      cloudMissing: false,
      keep: null,
      backupsUseOlderKey: false,
      masterKey: null,
      timeZone: "Europe/Madrid",
      backupKey: null,
    },
    "check",
  );
  await host.updateComplete;
  await input().updateComplete;
  expect(input().shadowRoot!.querySelector("wt-input")!.value).toBe("");
  expect(app.checkBackup).not.toHaveBeenCalled();
});
