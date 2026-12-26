import { LitElement, html } from "lit";
import { afterEach, expect, it } from "vitest";
import { LeaveController } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { BackupConfigurationExport as Screen } from "./backup-configuration-export.js";
import "./backup-configuration-export.js";

useLocale("es-ES");
afterEach(cleanupWidgets);

class ExportLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-backup-configuration-export
        .api=${this.api}
      ></dashboard-backup-configuration-export>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("export-leave-test-app", ExportLeaveApp);
function field(screen: Screen, name: string) {
  return screen.shadowRoot!.querySelector<HTMLElement & { value: string }>(`[data-test=${name}]`)!;
}
async function change(screen: Screen, name: string, value: string) {
  field(screen, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await screen.updateComplete;
}
async function click(screen: Screen, name: string) {
  field(screen, name).click();
  await screen.updateComplete;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
function leave(app: ExportLeaveApp) {
  return app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed() {} });
}
async function choose(app: ExportLeaveApp, decision: "keep" | "discard") {
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  warning.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", { detail: { decision }, bubbles: true, composed: true }),
  );
  await expect.poll(() => warning.open).toBe(false);
}
async function credentials(screen: Screen) {
  await change(screen, "configuration-passphrase", "synthetic passphrase");
  await change(screen, "configuration-confirm", "synthetic passphrase");
}
async function mount(exportConfiguration = async () => new Blob(["synthetic encrypted export"])) {
  const { el: app } = await mountWidget<ExportLeaveApp>("export-leave-test-app", {
    api: { exportConfiguration } as Partial<DashboardApi> as DashboardApi,
  });
  const screen = app.shadowRoot!.querySelector("dashboard-backup-configuration-export")!;
  await screen.updateComplete;
  return { app, screen };
}

it("export credentials stay protected after a refused export", async () => {
  const write = deferred<Blob>();
  const { app, screen } = await mount(() => write.promise);
  await credentials(screen);
  expect(unload()).toBe(true);
  await click(screen, "configuration-export");
  write.reject(new Error("refused"));
  await expect
    .poll(() => field(screen, "configuration-export").hasAttribute("disabled"))
    .toBe(false);
  expect(unload()).toBe(true);
  const pending = leave(app);
  await choose(app, "keep");
  expect(await pending).toBe("kept");
});

it("export credentials revert cleanly and successful export leaves no warning", async () => {
  const { app, screen } = await mount();
  await credentials(screen);
  await change(screen, "configuration-passphrase", "");
  await change(screen, "configuration-confirm", "");
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
  await credentials(screen);
  await click(screen, "configuration-export");
  await expect.poll(() => field(screen, "configuration-confirm").value).toBe("");
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
});

it("successful export keeps credentials entered during the download protected", async () => {
  const write = deferred<Blob>();
  const { app, screen } = await mount(() => write.promise);
  await credentials(screen);
  await click(screen, "configuration-export");
  await change(screen, "configuration-passphrase", "newer synthetic passphrase");
  await change(screen, "configuration-confirm", "newer synthetic passphrase");
  write.resolve(new Blob(["encrypted"]));
  await expect
    .poll(() => field(screen, "configuration-export").hasAttribute("disabled"))
    .toBe(false);
  expect(field(screen, "configuration-passphrase").value).toBe("newer synthetic passphrase");
  expect(unload()).toBe(true);
  const pending = leave(app);
  await choose(app, "keep");
  expect(await pending).toBe("kept");
});

it("a departed export cannot clear a reconnected form or its busy gate", async () => {
  const old = deferred<Blob>();
  const next = deferred<Blob>();
  let calls = 0;
  const { app, screen } = await mount(() => (++calls === 1 ? old.promise : next.promise));
  await credentials(screen);
  await click(screen, "configuration-export");
  screen.remove();
  app.shadowRoot!.prepend(screen);
  await screen.updateComplete;
  await credentials(screen);
  await click(screen, "configuration-export");
  old.resolve(new Blob(["old"]));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await screen.updateComplete;
  expect(field(screen, "configuration-passphrase").value).toBe("synthetic passphrase");
  expect(field(screen, "configuration-export").hasAttribute("disabled")).toBe(true);
  next.resolve(new Blob(["new"]));
  await expect.poll(() => field(screen, "configuration-passphrase").value).toBe("");
  expect(unload()).toBe(false);
});
