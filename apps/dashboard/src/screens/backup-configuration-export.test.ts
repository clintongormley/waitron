import { LitElement, html } from "lit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { LeaveController, type WtInput } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { BackupConfigurationExport } from "./backup-configuration-export.js";
import "./backup-configuration-export.js";

useLocale("es-ES");
afterEach(cleanupWidgets);

const stubApi = (overrides: Partial<DashboardApi> = {}) => overrides as DashboardApi;

async function mountLoaded(api = stubApi(), venueName = ""): Promise<BackupConfigurationExport> {
  const { el } = await mountWidget<BackupConfigurationExport>(
    "dashboard-backup-configuration-export",
    { api, venueName },
  );
  return el;
}

async function flush(el: BackupConfigurationExport): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const q = (el: BackupConfigurationExport, sel: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(sel);

async function configurationBottom(el: BackupConfigurationExport): Promise<string | null> {
  const actions = q(el, "[data-test=configuration-actions]") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[role=alert]")?.textContent ?? null;
}

const configurationErrors = (el: BackupConfigurationExport): (string | null)[] =>
  ["configuration-passphrase", "configuration-confirm"].map((id) =>
    q(el, `[data-test=${id}]`)!.getAttribute("error"),
  );

function setInput(el: BackupConfigurationExport, sel: string, value: string): void {
  q(el, sel)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

it("says that sales are left out, and marks both passphrases as required with a star alone", async () => {
  setLocale("en-GB");
  const el = await mountLoaded();
  await expect.element(page.getByText("Sales are not included.", { exact: true })).toBeVisible();
  const labels = ["passphrase", "confirm"].map((name) =>
    q(el, `[data-test=configuration-${name}]`)!
      .shadowRoot!.querySelector(".field-label")!
      .textContent!.replace(/\s+/g, " ")
      .trim(),
  );
  expect(labels).toEqual(["Export passphrase*", "Confirm export passphrase*"]);
  expect(q(el, "h2")).toBeNull();
  await expect
    .element(page.getByRole("button", { name: "Download configuration export", exact: true }))
    .toBeVisible();
});

it("exports prepared configuration under a confirmed passphrase", async () => {
  const api = stubApi({
    exportConfiguration: vi
      .fn()
      .mockResolvedValue(new Blob(["artifact"], { type: "application/octet-stream" })),
  });
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:configuration");
  const names: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  const el = await mountLoaded(api, "Deli / East");
  await flush(el);
  onTestFinished(() => {
    vi.useRealTimers();
  });
  for (const minute of ["04", "05"]) {
    vi.setSystemTime(new Date(`2026-12-23T12:${minute}:00Z`));
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
    (q(el, "[data-test=configuration-export]") as HTMLElement).click();
    await flush(el);
  }
  expect(names).toEqual([
    "waitron-configuration-Deli-East-2026-12-23T12-04-00-000Z.enc",
    "waitron-configuration-Deli-East-2026-12-23T12-05-00-000Z.enc",
  ]);
  expect(api.exportConfiguration).toHaveBeenCalledWith("a strong passphrase");
  expect(createObjectURL).toHaveBeenCalled();
  expect(click).toHaveBeenCalled();
  createObjectURL.mockRestore();
  click.mockRestore();
});

it("explains a configuration export passphrase mismatch beside both fields", async () => {
  const el = await mountLoaded();
  await flush(el);
  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  setInput(el, "[data-test=configuration-confirm]", "a different passphrase");
  (q(el, "[data-test=configuration-export]") as HTMLElement).click();
  await el.updateComplete;
  expect(await configurationBottom(el)).toBeNull();
  expect(q(el, "[data-test=configuration-error]")).toBeNull();
  const fields = configurationErrors(el);
  expect(fields).toEqual([
    t("backup.configuration.match_error"),
    t("backup.configuration.match_error"),
  ]);
});

it("says nothing about the configuration export before it is first pressed, and it works", async () => {
  const el = await mountLoaded();
  await flush(el);
  setInput(el, "[data-test=configuration-passphrase]", "short");
  await el.updateComplete;
  expect(configurationErrors(el)).toEqual(["", ""]);
  expect(await configurationBottom(el)).toBeNull();
  expect(q(el, "[data-test=configuration-export]")!.hasAttribute("disabled")).toBe(false);
});

it("focuses the passphrase after a refused configuration export and holds the export until both fields are fixed", async () => {
  const api = stubApi({
    exportConfiguration: vi
      .fn()
      .mockResolvedValue(new Blob(["artifact"], { type: "application/octet-stream" })),
  });
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:configuration");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const el = await mountLoaded(api);
  await flush(el);
  q(el, "[data-test=configuration-export]")!.click();
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));
  const passphrase = q(el, "[data-test=configuration-passphrase]")!;
  expect(passphrase.shadowRoot!.activeElement).toBe(passphrase.shadowRoot!.querySelector("input"));
  const exportButton = q(el, "[data-test=configuration-export]")!;
  expect(exportButton.hasAttribute("disabled")).toBe(true);

  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  await el.updateComplete;
  expect(configurationErrors(el)).toEqual([
    t("backup.configuration.match_error"),
    t("backup.configuration.match_error"),
  ]);
  expect(exportButton.hasAttribute("disabled")).toBe(true);

  setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
  await el.updateComplete;
  expect(configurationErrors(el)).toEqual(["", ""]);
  expect(await configurationBottom(el)).toBeNull();
  expect(exportButton.hasAttribute("disabled")).toBe(false);

  exportButton.click();
  await flush(el);
  expect(api.exportConfiguration).toHaveBeenCalledWith("a strong passphrase");
  expect(configurationErrors(el)).toEqual(["", ""]);
  expect(exportButton.hasAttribute("disabled")).toBe(false);
  createObjectURL.mockRestore();
  click.mockRestore();
});

it("lets the operator reveal both configuration export passphrases", async () => {
  const el = await mountLoaded();
  await flush(el);
  const passphrase = q(el, "[data-test=configuration-passphrase]")!;
  const confirmation = q(el, "[data-test=configuration-confirm]")!;
  for (const field of [passphrase, confirmation]) {
    field.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
    await vi.waitFor(() => expect(field.shadowRoot!.querySelector("input")!.type).toBe("text"));
  }
});

it("refuses a configuration export passphrase below the minimum length", async () => {
  const api = stubApi({ exportConfiguration: vi.fn() });
  const el = await mountLoaded(api);
  setInput(el, "[data-test=configuration-passphrase]", "short");
  setInput(el, "[data-test=configuration-confirm]", "short");

  q(el, "[data-test=configuration-export]")!.click();
  await el.updateComplete;

  expect(api.exportConfiguration).not.toHaveBeenCalled();
  expect(await configurationBottom(el)).toBeNull();
  const fieldErrors = configurationErrors(el);
  expect(fieldErrors).toHaveLength(2);
  expect(fieldErrors[0]).toBe(t("backup.configuration.passphrase_error"));
});

it("shows both soup prices and opens the changed menu for review only with menu access", async () => {
  const api = stubApi({
    exportConfiguration: vi.fn().mockRejectedValue({
      code: "configuration_export.menu_changed",
      params: { menuId: "lunch", menu: "Lunch", dish: "Soup", draft: "7.25", live: "5.00" },
    }),
  });
  const el = await mountLoaded(api);
  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
  q(el, "[data-test=configuration-export]")!.click();
  await vi.waitFor(async () => expect(await configurationBottom(el)).toContain("Soup"));
  for (const price of ["7.25", "5.00"])
    expect(await configurationBottom(el)).toContain(formatMoney(price, currentLocale()));
  const actions = q(el, "[data-test=configuration-actions]")!;
  expect(actions.querySelector("[data-test=backup-admin-sign-in]")).not.toBeNull();
  expect(actions.querySelector("wt-button[href]")).toBeNull();
  el.canManageMenus = true;
  await el.updateComplete;
  const reviewLink = () =>
    actions.querySelector("wt-button[href]")?.shadowRoot?.querySelector("a")?.getAttribute("href");
  expect(reviewLink()).toBe("/menus/menu/lunch/view/preview");
  vi.mocked(api.exportConfiguration).mockRejectedValueOnce({
    code: "configuration_export.menu_changed",
    params: { menuId: "dinner", menu: "Dinner" },
  });
  q(el, "[data-test=configuration-export]")!.click();
  await vi.waitFor(async () =>
    expect(await configurationBottom(el)).toBe(
      t("backup.configuration.menu_changed").replace("{menu}", "Dinner"),
    ),
  );
  expect(reviewLink()).toBe("/menus/menu/dinner/view/preview");
});

it("explains a failed configuration export without blaming the fields, and keeps the passphrase", async () => {
  const api = stubApi({ exportConfiguration: vi.fn().mockRejectedValue(new Error("offline")) });
  const el = await mountLoaded(api);
  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");

  q(el, "[data-test=configuration-export]")!.click();

  await vi.waitFor(async () =>
    expect(await configurationBottom(el)).toBe(t("backup.configuration.request_error")),
  );
  expect(configurationErrors(el)).toEqual(["", ""]);
  expect(
    (q(el, "[data-test=configuration-passphrase]") as HTMLElement & { value: string }).value,
  ).toBe("a strong passphrase");
  expect(q(el, "[data-test=configuration-export]")!.hasAttribute("disabled")).toBe(false);
});

it("says that a configuration export is too large, without blaming the fields", async () => {
  const api = stubApi({
    exportConfiguration: vi
      .fn()
      .mockRejectedValue({ code: "configuration_export.too_large", params: {}, status: 413 }),
  });
  const el = await mountLoaded(api);
  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
  q(el, "[data-test=configuration-export]")!.click();
  await vi.waitFor(async () =>
    expect(await configurationBottom(el)).toBe(t("backup.configuration.too_large")),
  );
  expect(configurationErrors(el)).toEqual(["", ""]);
});

it("drops a failed configuration export's message when the export is pressed again", async () => {
  const api = stubApi({
    exportConfiguration: vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(new Promise(() => {})),
  });
  const el = await mountLoaded(api);
  setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
  setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
  q(el, "[data-test=configuration-export]")!.click();
  await vi.waitFor(async () =>
    expect(await configurationBottom(el)).toBe(t("backup.configuration.request_error")),
  );

  q(el, "[data-test=configuration-export]")!.click();
  await el.updateComplete;
  expect(await configurationBottom(el)).toBeNull();
  expect(api.exportConfiguration).toHaveBeenCalledTimes(2);
});

describe("configuration export at phone width", () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  afterEach(async () => {
    await page.viewport(viewport.width, viewport.height);
  });

  it("fits both Galician export passphrase labels at 390 px", async () => {
    setLocale("gl-ES");
    await page.viewport(390, 844);
    const el = await mountLoaded();
    await flush(el);
    await document.fonts.ready;

    for (const id of ["configuration-passphrase", "configuration-confirm"]) {
      const field = q(el, `[data-test=${id}]`) as WtInput;
      await field.updateComplete;
      const label = field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(label.clientWidth, id).toBeGreaterThan(0);
      expect(label.scrollWidth, id).toBeLessThanOrEqual(label.clientWidth);
    }
  });

  it.each(["en-GB", "es-ES"])(
    "keeps each passphrase label clear of its show button at 390 px (%s)",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 850);
      const el = await mountLoaded();
      await flush(el);
      for (const id of ["configuration-passphrase", "configuration-confirm"]) {
        const field = q(el, `[data-test=${id}]`) as WtInput;
        await field.updateComplete;
        const label = field.shadowRoot!.querySelector(".field-label")!.getBoundingClientRect();
        const button = field.shadowRoot!.querySelector("wt-button")!.getBoundingClientRect();
        expect(label.width).toBeGreaterThan(0);
        expect(label.right).toBeLessThanOrEqual(button.left);
      }
    },
  );
});

describe("unsaved passphrases", () => {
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
  type Screen = BackupConfigurationExport;
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  function field(screen: Screen, name: string) {
    return screen.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      `[data-test=${name}]`,
    )!;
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
      api: stubApi({ exportConfiguration }),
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
});
