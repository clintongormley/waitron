import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, type WtDialog } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { RecoveryPackStatus } from "../api/backup-api.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "./test-helpers.js";
import type { RecoveryPackDialog, RecoveryPackDialogKind } from "./recovery-pack-dialog.js";
import "./recovery-pack-dialog.js";

class RecoveryPackLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-recovery-pack-dialog .api=${this.api}></dashboard-recovery-pack-dialog>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("recovery-pack-leave-test-app", RecoveryPackLeaveApp);

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});

const STATUS: RecoveryPackStatus = {
  latest: null,
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: null,
  timeZone: "Europe/Madrid",
  backupKey: null,
};

async function fixture(kind: RecoveryPackDialogKind = "master-key", confirmed = true) {
  setLocale("en-GB");
  const makeRecoveryPack = vi.fn().mockResolvedValue({
    pdf: new Blob(["%PDF-1.7 pack"], { type: "application/pdf" }),
    number: 4,
    madeAt: "2026-11-23T09:00:00.000Z",
    masterKey: { key: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5", name: "2026-11-23 · QZJV" },
  });
  const api = {
    checkBackup: vi.fn(),
    makeRecoveryPack,
    reportSetupPackUse: vi.fn().mockResolvedValue(true),
    markRecoveryPackReceived: confirmed
      ? vi.fn().mockResolvedValue(undefined)
      : vi.fn().mockRejectedValue({ code: "connection.failed" }),
    getRecoveryPackStatus: vi.fn().mockResolvedValue({ ...STATUS, newKeyWaiting: true }),
  } as unknown as DashboardApi;
  const { el: app } = await mountWidget<RecoveryPackLeaveApp>("recovery-pack-leave-test-app", {
    api,
  });
  const host = app.shadowRoot!.querySelector<RecoveryPackDialog>("dashboard-recovery-pack-dialog")!;
  host.show(STATUS, kind);
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  await expect.poll(() => dialog.open).toBe(true);
  const press = (test: string) =>
    (host.shadowRoot!.querySelector<HTMLElement>(`wt-button[data-test=${test}]`) ??
      host
        .shadowRoot!.querySelector("wt-master-key-box")
        ?.shadowRoot!.querySelector<HTMLElement>(`wt-button[data-test=${test}]`))!;
  return { app, host, dialog, press, makeRecoveryPack, api };
}

/** Makes the new master key and waits for the dialog to show it. */
async function showKey(f: Awaited<ReturnType<typeof fixture>>) {
  f.press("make-pack").click();
  await expect
    .poll(
      () =>
        f.host
          .shadowRoot!.querySelector("wt-master-key-box")
          ?.shadowRoot!.querySelector("[data-test=master-key]") ?? null,
    )
    .not.toBeNull();
}

async function question(app: RecoveryPackLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

async function choose(app: RecoveryPackLeaveApp, choice: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
  await q.updateComplete;
}

it.each(["pack", "master-key"] as const)(
  "an untouched %s dialog closes on Escape without asking",
  async (kind) => {
    const { app, dialog, press } = await fixture(kind);
    press("make-pack").focus();
    const closed = dialogClosed(dialog);
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(dialog.open).toBe(false);
    expect((await question(app)).open).toBe(false);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  },
);

it.each(["pack", "check"] as const)(
  "a typed master key in %s asks before Escape and Discard forgets it",
  async (kind) => {
    const f = await fixture(kind);
    const keyInput = () =>
      f.host
        .shadowRoot!.querySelector("wt-master-key-input")!
        .shadowRoot!.querySelector("wt-input")!;
    const input = keyInput();
    await input.updateComplete;
    input.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "88DP 74BA YPVB" },
        bubbles: true,
        composed: true,
      }),
    );
    await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(true);
    f.press("cancel-pack").focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(async () => (await question(f.app)).open).toBe(true);
    expect(f.dialog.open).toBe(true);
    const closed = dialogClosed(f.dialog);
    await choose(f.app, "discard");
    await closed;
    expect(f.app.leave.coordinator.isDirty()).toBe(false);
    f.host.show(STATUS, kind);
    await f.host.updateComplete;
    await f.host.shadowRoot!.querySelector("wt-master-key-input")!.updateComplete;
    expect(keyInput().value).toBe("");
    expect(f.api.checkBackup).not.toHaveBeenCalled();
  },
);

it("a shown master key not yet downloaded or printed asks before Escape", async () => {
  const f = await fixture();
  await showKey(f);
  await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(true);
  f.press("copy").focus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(f.app)).open).toBe(true);
  expect(f.dialog.open).toBe(true);
  const closed = dialogClosed(f.dialog);
  await choose(f.app, "discard");
  await closed;
  expect(f.dialog.open).toBe(false);
});

it("a shown master key that was only copied still asks before Escape: the pack holds more than the key", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const f = await fixture();
  await showKey(f);
  f.press("copy").click();
  await expect
    .poll(
      () =>
        f.host
          .shadowRoot!.querySelector("wt-master-key-box")
          ?.shadowRoot!.querySelector("[data-test=copied]") ?? null,
    )
    .not.toBeNull();
  expect(f.app.leave.coordinator.isDirty()).toBe(true);
  f.press("copy").focus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await question(f.app)).open).toBe(true);
  expect(f.dialog.open).toBe(true);
});

it("a shown master key that was downloaded closes on Escape without asking", async () => {
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const f = await fixture();
  await showKey(f);
  f.press("download").click();
  await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(false);
  f.press("copy").focus();
  const closed = dialogClosed(f.dialog);
  await userEvent.keyboard("{Escape}");
  await closed;
  expect((await question(f.app)).open).toBe(false);
});

it("the dialog being dismissed releases its draft", async () => {
  const f = await fixture();
  await showKey(f);
  await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(true);
  f.host.dismiss();
  await f.host.updateComplete;
  await expect.poll(() => f.dialog.open).toBe(false);
  expect(f.app.leave.coordinator.isDirty()).toBe(false);
  expect((await question(f.app)).open).toBe(false);
});

it("a shown master key makes the browser ask before the page is left, and closing stops it", async () => {
  const f = await fixture();
  const leaving = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(leaving()).toBe(false);
  await showKey(f);
  await expect.poll(leaving).toBe(true);
  f.dialog.closeAfter("security");
  await expect.poll(leaving).toBe(false);
});

it("a key the box may be using, not yet downloaded or printed, asks before Stop", async () => {
  const f = await fixture("master-key", false);
  await showKey(f);
  expect(f.host.shadowRoot!.querySelector("[data-test=not-known]")).not.toBeNull();
  await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(true);
  f.press("stop-pack").click();
  await expect.poll(async () => (await question(f.app)).open).toBe(true);
  expect(f.dialog.open).toBe(true);
});

it("a confirm still out counts as unsaved, so leaving or closing the tab asks first", async () => {
  const f = await fixture();
  const api = f.host.api as unknown as { markRecoveryPackReceived: ReturnType<typeof vi.fn> };
  api.markRecoveryPackReceived.mockReturnValue(new Promise(() => undefined));
  const leaving = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(f.app.leave.coordinator.isDirty()).toBe(false);
  f.press("make-pack").click();
  await expect.poll(() => api.markRecoveryPackReceived.mock.calls.length).toBe(1);
  await expect.poll(() => f.app.leave.coordinator.isDirty()).toBe(true);
  expect(leaving()).toBe(true);
});
