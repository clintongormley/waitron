import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, openDisclosure } from "../widgets/test-helpers.js";
import { formLanguageName } from "../widgets/form-fields.js";
import { LeaveController } from "@waitron/ui";
import { DashboardApi } from "../api/client.js";
import type { EmailSettingsView } from "../api/email-theme-api.js";
import "./email-settings-panel.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
type Panel = HTMLElementTagNameMap["dashboard-email-settings-panel"];
const stored: EmailSettingsView = {
  mode: "smtp",
  editable: true,
  settings: {
    server: "smtp.example.test",
    port: 465,
    encryption: "tls",
    from: "invoices@example.test",
    hasAuthentication: true,
  },
};
const q = (el: Panel, selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
const removeDialog = (el: Panel) => el.shadowRoot!.querySelector("wt-delete-dialog")!;
const inDialog = (el: Panel, selector: string) =>
  removeDialog(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
async function mount(settings: EmailSettingsView = stored, canConfigureDailyReport = false) {
  const read = vi.fn().mockResolvedValue(settings);
  const getDailyReportSettings = vi.fn().mockResolvedValue({
    enabled: false,
    recipientIds: [],
    revision: 0,
    recipients: [{ id: "staff-1", name: "Alex" }],
  });
  const client = {
    getDailyReportSettings,
    saveDailyReportSettings: vi.fn(async (body) => ({ ...body, revision: 1 })),
    background: { getEmailSettings: read, getDailyReportSettings },
    getEmailSettings: read,
    startStaffEmailApproval: vi.fn(),
    checkStaffEmail: vi.fn(),
    saveEmailSettings: vi.fn().mockResolvedValue({ saved: true }),
    removeEmailSettings: vi.fn().mockResolvedValue({ removed: true }),
    testEmailSettings: vi.fn().mockResolvedValue({ accepted: true }),
  } as unknown as DashboardApi;
  const mounted = await mountWidget<Panel>("dashboard-email-settings-panel", {
    api: client,
    canConfigureDailyReport,
  });
  await vi.waitFor(() => expect(q(mounted.el, "[data-test=summary]")).not.toBeNull());
  return { ...mounted, read, client };
}
it("names the mail server settings when the box refuses the read", async () => {
  const { el } = await mountWidget<Panel>("dashboard-email-settings-panel", {
    api: {
      getEmailSettings: vi.fn().mockRejectedValue({ code: "server.internal" }),
    } as unknown as DashboardApi,
  });
  await expect
    .poll(() => q(el, "[data-first-read-failed]")?.textContent)
    .toContain("The mail server settings could not be loaded.");
});
it("opens a blank tab on the Enable click and removes its opener before sending it to Cloud", async () => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: false });
  const tab = { opener: window, location: { replace: vi.fn() } };
  const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const url = "https://cloud.example.test/account/staff-email#payload=test&signature=test";
  try {
    vi.mocked(client.startStaffEmailApproval).mockImplementation(async () => {
      expect(open).toHaveBeenCalledWith("about:blank", "_blank");
      expect(tab.opener).toBeNull();
      return { url };
    });
    q(el, "[data-test=cloud-enable]")!.click();
    await vi.waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(url));
  } finally {
    open.mockRestore();
  }
});

it("closes the blank tab and keeps mail server settings available when Cloud lacks approval", async () => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: false });
  const tab = { opener: window, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  try {
    vi.mocked(client.startStaffEmailApproval).mockResolvedValue({ url: null });
    q(el, "[data-test=cloud-enable]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=cloud-status] [role=alert]")?.textContent?.trim()).toBe(
        "Cloud does not offer staff email approval for this box.",
      ),
    );
    expect(q(el, "[data-test=change]")?.checkVisibility()).toBe(true);
    expect(tab.close).toHaveBeenCalledOnce();
  } finally {
    open.mockRestore();
  }
});

it("offers an administrator sign-in when Cloud approval is unavailable and the manager cannot set up mail", async () => {
  const { el, client, host } = await mount({
    mode: "unconfigured",
    editable: false,
    settings: null,
    cloudStaffEmail: false,
  });
  const signIn = vi.fn();
  host.addEventListener("admin-sign-in", signIn);
  const tab = { opener: window, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  try {
    vi.mocked(client.startStaffEmailApproval).mockResolvedValue({ url: null });
    q(el, "[data-test=cloud-enable]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=cloud-status] [role=alert]")?.textContent?.trim()).toBe(
        "Cloud does not offer staff email approval for this box.",
      ),
    );
    const button = q(el, "[data-test=cloud-admin-sign-in]")!;
    expect(button.parentElement?.textContent).toContain(
      "Signing in as an administrator signs you out.",
    );
    const row = button.parentElement!;
    expect(
      row.getBoundingClientRect().top - row.previousElementSibling!.getBoundingClientRect().bottom,
    ).toBeCloseTo(12);
    expect(getComputedStyle(row).rowGap).toBe("12px");
    expect(getComputedStyle(row).alignItems).toBe("center");
    button.click();
    expect(signIn).toHaveBeenCalledOnce();
  } finally {
    open.mockRestore();
  }
});

it.each(["none", "off"] as const)("offers Enable when Check returns %s", async (status) => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: true });
  vi.mocked(client.checkStaffEmail).mockResolvedValue({ status });
  q(el, "[data-test=cloud-check]")!.click();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=cloud-status]")?.textContent).toContain(
      "Cloud staff email is not on yet. Choose Enable Cloud staff email.",
    ),
  );
});

it("shows a refused Cloud check as an alert", async () => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: true });
  vi.mocked(client.checkStaffEmail).mockRejectedValue(new Error());
  q(el, "[data-test=cloud-check]")!.click();
  await expect
    .poll(() => q(el, "[data-test=cloud-status] [role=alert]")?.textContent)
    .toContain(t("email.cloud.failed"));
});

it("labels the saved on status as last confirmed", async () => {
  const { el } = await mount({ ...stored, cloudStaffEmail: true });
  expect(q(el, "[data-test=cloud-status]")?.textContent).toContain("last confirmation");
});

it("reports the checked grant and keeps the saved mail server in use", async () => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: false });
  vi.mocked(client.checkStaffEmail).mockResolvedValue({ status: "on" });
  q(el, "[data-test=cloud-check]")!.click();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=cloud-status]")?.textContent).toContain(
      "Cloud staff email is on. Your mail server is in use.",
    ),
  );
  expect(client.saveEmailSettings).not.toHaveBeenCalled();
  expect(client.removeEmailSettings).not.toHaveBeenCalled();
});

it("lets a report manager opt in and pick a recipient before saving", async () => {
  const { el, client } = await mount(stored, true);
  await vi.waitFor(() => expect(q(el, "dashboard-daily-report-mail-form")).not.toBeNull());
  const form = el.shadowRoot!.querySelector("dashboard-daily-report-mail-form")!;
  const control = (selector: string) => form.shadowRoot!.querySelector<HTMLElement>(selector)!;
  const toggle = (selector: string) => {
    control(selector).dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { checked: true },
        bubbles: true,
        composed: true,
      }),
    );
  };
  const save = () => control("[data-test=daily-report-save]") as HTMLElementTagNameMap["wt-button"];
  expect(save().disabled).toBe(true);
  toggle("[data-test=daily-report-enabled]");
  await form.updateComplete;
  expect(save().disabled).toBe(true);
  toggle("[data-test=daily-report-recipient]");
  await form.updateComplete;
  expect(save().disabled).toBe(false);
  save().click();
  await vi.waitFor(() => expect(save().disabled).toBe(true));
  expect(client.saveDailyReportSettings).toHaveBeenCalledExactlyOnceWith({
    enabled: true,
    recipientIds: ["staff-1"],
    revision: 0,
  });
});

it("shows the redacted gateway and opens a quiet credential editor", async () => {
  const { el } = await mount();
  expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
  expect(q(el, "[data-test=summary]")!.textContent).toContain("invoices@example.test");
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  await form.updateComplete;
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!
      .disabled,
  ).toBe(true);
});
it.each([
  ["en-GB", "Invoices cannot be emailed until you set up a mail server."],
  ["es-ES", "No se pueden enviar facturas por correo hasta que configures un servidor de correo."],
])("explains missing live invoice email in %s and offers setup", async (locale, message) => {
  setLocale(locale);
  const { el } = await mount({
    mode: "unconfigured",
    editable: true,
    settings: null,
    paidCloudEmail: false,
  });
  expect(q(el, "[data-test=summary]")!.textContent).toContain(message);
  expect(q(el, "[data-test=change]")).not.toBeNull();
});
it.each([
  ["en-GB", "Waitron Cloud is configured to send invoices."],
  ["es-ES", "Waitron Cloud está configurado para enviar facturas."],
])("shows paid Cloud invoice email in %s", async (locale, message) => {
  setLocale(locale);
  const { el } = await mount({
    mode: "unconfigured",
    editable: true,
    settings: null,
    paidCloudEmail: true,
  });
  expect(q(el, "[data-test=summary]")!.textContent?.trim()).toBe(message);
});
it.each(["local_capture", "smtp"] as const)(
  "offers no editor for a non-live %s venue",
  async (mode) => {
    const { el } = await mount(
      mode === "smtp" ? { ...stored, editable: false } : { mode, editable: false, settings: null },
    );
    expect(q(el, "[data-test=change]")).toBeNull();
    expect(q(el, "dashboard-email-settings-form")).toBeNull();
    expect(q(el, "[data-test=summary]")!.textContent).not.toBe("");
  },
);
it("closes a saved editor before a failed refresh and lets the summary retry", async () => {
  const { el, read } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  read.mockRejectedValueOnce({ code: "connection.failed" });
  await form.updateComplete;
  for (const [name, value] of [
    ["user", "invoice-user"],
    ["password", "fresh-secret"],
  ]) {
    form
      .shadowRoot!.querySelector(`[data-test=${name}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  }
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(q(el, "[role=alert]")).not.toBeNull());
  expect(q(el, "dashboard-email-settings-form")).toBeNull();
  q(el, "[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(q(el, "[role=alert]")).toBeNull());
});
it("keeps newer input in the editor after an earlier draft was saved", async () => {
  const { el } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  form.dispatchEvent(
    new CustomEvent("email-saved", { detail: { close: false }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(q(el, "dashboard-email-settings-form")).toBe(form);
});

it("loads mail settings only for a session allowed to manage the system", async () => {
  await import("./email-screen.js");
  const read = vi.fn().mockResolvedValue(stored);
  const client = {
    getEmailInbox: async () => ({ mode: "smtp", count: 0, messages: [] }),
    background: { getEmailSettings: read },
    getEmailSettings: read,
  } as unknown as DashboardApi;
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-email-screen"]>(
    "dashboard-email-screen",
    { api: client },
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dashboard-email-settings-panel")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  el.canManage = true;
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("dashboard-email-settings-panel")).not.toBeNull(),
  );
  expect(read).toHaveBeenCalledOnce();
});

it("closes an unchanged editor on Cancel and ignores that departed editor's later save", async () => {
  const { el } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const old = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  await old.updateComplete;
  old.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await vi.waitFor(() => expect(q(el, "dashboard-email-settings-form")).toBeNull());
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const current = el.shadowRoot!.querySelector("dashboard-email-settings-form");
  old.dispatchEvent(
    new CustomEvent("email-saved", { detail: { close: true }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(q(el, "dashboard-email-settings-form")).toBe(current);
});
it.each(["resolve", "reject"] as const)(
  "ignores a departed settings read's late %s",
  async (settle) => {
    let resolve!: (value: EmailSettingsView) => void, reject!: (error: unknown) => void;
    const pending = new Promise<EmailSettingsView>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const read = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(stored);
    const client = { getEmailSettings: read } as unknown as DashboardApi;
    const { el, host } = await mountWidget<Panel>("dashboard-email-settings-panel", {
      api: client,
    });
    el.remove();
    await el.updateComplete;
    host.appendChild(el);
    await el.updateComplete;
    await vi.waitFor(() =>
      expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test"),
    );
    if (settle === "resolve") resolve({ mode: "unconfigured", editable: true, settings: null });
    else reject({ code: "connection.failed" });
    await pending.catch(() => {});
    await el.updateComplete;
    expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
    expect(q(el, "[role=alert]")).toBeNull();
  },
);

it("refreshes the reopened card when an earlier removal finishes on the server", async () => {
  const { el, host, client, read } = await mount();
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let current: EmailSettingsView = stored;
  read.mockImplementation(async () => current);
  vi.mocked(client.removeEmailSettings).mockImplementationOnce(async () => {
    await done;
    current = { mode: "unconfigured", editable: true, settings: null };
    return { removed: true };
  });
  await askToRemove(el);
  inDialog(el, "[data-test=delete-confirm]").click();
  await vi.waitFor(() => expect(client.removeEmailSettings).toHaveBeenCalledOnce());
  el.remove();
  host.appendChild(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
  finish();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=summary]")!.textContent).not.toContain("smtp.example.test"),
  );
  expect(q(el, "[data-test=change]")!.textContent).toContain("Set up mail server");
  expect(q(el, "[role=alert]")).toBeNull();
});

it("shows the Prepare save warning only to an administrator who can act on it", async () => {
  const { el } = await mount({ mode: "local_capture", editable: false, settings: null });
  el.intent = "prepare";
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).not.toContain("Saving a mail server");
  expect(q(el, "[data-test=change]")).toBeNull();
});

it("returns keyboard focus to Change when the inline editor closes", async () => {
  const { el } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  await form.updateComplete;
  const cancel = form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
  cancel.focus();
  cancel.click();
  await vi.waitFor(() => expect(q(el, "dashboard-email-settings-form")).toBeNull());
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=change]")));
});

it("leaves the page's focus alone when the panel departs as Cancel closes its editor", async () => {
  const { el } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
  await form.updateComplete;
  const next = document.createElement("button");
  next.textContent = "Next page";
  el.parentElement!.appendChild(next);
  el.addEventListener(
    "email-cancel",
    () => {
      el.remove();
      next.focus();
    },
    { capture: true, once: true },
  );
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await vi.waitFor(() => expect(el.isConnected).toBe(false));
  await el.updateComplete;
  expect(document.activeElement).toBe(next);
});

it("ignores a detached Change control's click instead of opening a departed editor", async () => {
  const { el } = await mount();
  const change = q(el, "[data-test=change]")!;
  el.remove();
  change.click();
  await el.updateComplete;
  expect(q(el, "dashboard-email-settings-form")).toBeNull();
});

it("ignores a save notification from another child while the credential editor is open", async () => {
  const { el, read } = await mount();
  q(el, "[data-test=change]")!.click();
  await el.updateComplete;
  const form = q(el, "dashboard-email-settings-form");
  q(el, "[data-test=summary]")!.dispatchEvent(
    new CustomEvent("email-saved", {
      detail: { close: true },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(q(el, "dashboard-email-settings-form")).toBe(form);
  expect(read).toHaveBeenCalledOnce();
});

function dangerColour(root: ShadowRoot): string {
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-danger)";
  root.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

it("keeps Remove mail server secondary at rest and turns it red only on hover", async () => {
  const { el } = await mount();
  await vi.waitFor(() => expect(q(el, "[data-test=remove]")).not.toBeNull());
  const trigger = q(el, "[data-test=remove]") as HTMLElement & { variant: string };
  expect(trigger.variant).toBe("secondary");
  const inner = trigger.shadowRoot!.querySelector("button")!;
  const red = dangerColour(trigger.shadowRoot!);
  expect(getComputedStyle(inner).borderTopColor).not.toBe(red);
  expect(getComputedStyle(inner).color).not.toBe(red);
  await userEvent.hover(inner);
  expect(getComputedStyle(inner).borderTopColor).toBe(red);
  expect(getComputedStyle(inner).color).toBe(red);
});

async function askToRemove(el: Panel) {
  const button = q(el, "[data-test=remove]");
  expect(button, "a saved editable relay has a removal action").not.toBeNull();
  button!.click();
  await el.updateComplete;
  const dialog = removeDialog(el);
  await dialog.updateComplete;
  expect(dialog.open).toBe(true);
  return dialog;
}

it.each([
  ["prepare", "smtp", "cannot be sent"],
  ["live", "smtp", "cannot be sent"],
  ["live", "local_capture", "test inbox"],
] as const)("explains removal in %s with %s delivery", async (intent, mode, consequence) => {
  const { el } = await mount({ ...stored, mode });
  el.intent = intent;
  await el.updateComplete;
  const dialog = await askToRemove(el);
  const text = dialog.shadowRoot!.textContent!;
  expect(text).toContain(consequence);
  expect(text).not.toContain("Stop");
  expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Remove the mail server?");
  expect(dialog.shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
    t("action.delete_warning"),
  );
  expect(inDialog(el, "[data-test=delete-cancel]").textContent!.trim()).toBe("Cancel");
  expect(inDialog(el, "[data-test=delete-confirm]").textContent!.trim()).toBe("Remove");
  expect(inDialog(el, "[data-test=delete-confirm]").variant).toBe("danger");
  expect(dialog.shadowRoot!.querySelector("a")!.textContent).toBe(t("email.settings.remove_help"));
});

it("requires confirmation, lets Cancel keep the relay, then clears a removed relay before a failed refresh", async () => {
  const { el, client, read } = await mount();
  const dialog = await askToRemove(el);
  expect(client.removeEmailSettings).not.toHaveBeenCalled();
  const stopped = new Promise<void>((resolve) =>
    dialog.addEventListener("wt-close", () => resolve(), { once: true }),
  );
  inDialog(el, "[data-test=delete-cancel]").click();
  await stopped;
  expect(client.removeEmailSettings).not.toHaveBeenCalled();
  expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");

  await askToRemove(el);
  read.mockRejectedValueOnce({ code: "connection.failed" });
  inDialog(el, "[data-test=delete-confirm]").click();
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  await vi.waitFor(() => expect(q(el, "[data-first-read-retry]")).not.toBeNull());
  expect(client.removeEmailSettings).toHaveBeenCalledOnce();
  expect(q(el, "[data-test=remove]")).toBeNull();
  expect(q(el, "[data-test=summary]")!.textContent).not.toContain("smtp.example.test");
  expect(q(el, "[data-test=summary]")!.textContent).not.toContain("uses this mail server");
  expect(q(el, "[data-test=change]")!.textContent).toContain("Set up mail server");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=change]")));
});

it("shows the removal as running and keeps both buttons still until it settles", async () => {
  const { el, client } = await mount();
  let finish!: () => void;
  vi.mocked(client.removeEmailSettings).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ removed: true });
    }),
  );
  const dialog = await askToRemove(el);
  inDialog(el, "[data-test=delete-confirm]").click();
  await vi.waitFor(() => expect(dialog.submitting).toBe(true));
  await dialog.updateComplete;
  expect(inDialog(el, "[data-test=delete-confirm]").loading).toBe(true);
  expect(inDialog(el, "[data-test=delete-cancel]").disabled).toBe(true);
  inDialog(el, "[data-test=delete-confirm]").click();
  finish();
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  expect(client.removeEmailSettings).toHaveBeenCalledOnce();
});

it.each([
  { ...stored, editable: false },
  { mode: "unconfigured", editable: true, settings: null },
] as EmailSettingsView[])(
  "offers no removal without both permission and a saved relay: $mode/$editable",
  async (view) => {
    const { el } = await mount(view);
    expect(q(el, "[data-test=remove]")).toBeNull();
  },
);

it("retains a refused removal and its relay so the administrator can retry", async () => {
  const { el, client } = await mount();
  vi.mocked(client.removeEmailSettings).mockRejectedValueOnce({ code: "connection.failed" });
  const dialog = await askToRemove(el);
  inDialog(el, "[data-test=delete-confirm]").click();
  await vi.waitFor(() =>
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      codeMessage("connection.failed"),
    ),
  );
  expect(dialog.open).toBe(true);
  expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
  const confirm = inDialog(el, "[data-test=delete-confirm]");
  await confirm.updateComplete;
  expect(confirm.shadowRoot!.querySelector("button")!.disabled).toBe(false);
});

it.each(["resolve", "reject"] as const)(
  "ignores a departed removal's late %s after the panel reconnects",
  async (settle) => {
    const { el, host, client } = await mount();
    let resolve!: (value: { removed: true }) => void, reject!: (error: unknown) => void;
    const pending = new Promise<{ removed: true }>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    vi.mocked(client.removeEmailSettings).mockReturnValueOnce(pending);
    await askToRemove(el);
    inDialog(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(client.removeEmailSettings).toHaveBeenCalledOnce());
    el.remove();
    host.appendChild(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(q(el, "[data-test=remove]")).not.toBeNull());
    if (settle === "resolve") resolve({ removed: true });
    else reject({ code: "connection.failed" });
    await pending.catch(() => {});
    await el.updateComplete;
    expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
    expect(q(el, "[role=alert]")).toBeNull();
  },
);

it.each([
  ["en-GB", "The saved sender address for invoices is not valid. Change it below."],
  ["es-ES", "La dirección del remitente guardada para las facturas no es válida. Cámbiala abajo."],
])(
  "explains an invalid saved invoice sender in %s while preserving its repair actions",
  async (locale, message) => {
    setLocale(locale);
    const { el } = await mount({
      ...stored,
      mode: "unconfigured",
      settings: { ...stored.settings!, from: "a,b@example.test" },
    });
    expect(q(el, "[data-test=summary]")!.textContent).toContain(message);
    expect(q(el, "[data-test=summary]")!.textContent).toContain("smtp.example.test");
    expect(q(el, "[data-test=change]")).not.toBeNull();
    expect(q(el, "[data-test=remove]")).not.toBeNull();
  },
);

it("says the browser blocked the Cloud approval tab and asks Cloud for nothing", async () => {
  const { el, client } = await mount({ ...stored, cloudStaffEmail: false });
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    q(el, "[data-test=cloud-enable]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=cloud-status] .form-message[role=alert]")?.textContent).toContain(
        t("email.cloud.blocked"),
      ),
    );
    expect(client.startStaffEmailApproval).not.toHaveBeenCalled();
  } finally {
    open.mockRestore();
  }
});

it("names STARTTLS in the saved mail server summary", async () => {
  const { el } = await mount({
    ...stored,
    settings: { ...stored.settings!, port: 587, encryption: "starttls" },
  });
  expect(q(el, "[data-test=summary]")?.textContent).toContain("smtp.example.test:587");
  expect(q(el, "[data-test=summary]")?.textContent).toContain("(STARTTLS)");
});

it("edits both guest emails in their own languages and saves one revision", async () => {
  const view = {
    content: { languages: ["en", "fr"], defaultLanguage: "en" },
    receiptLocales: ["es-ES"],
    ready: { en: "Pick up !", fr: "Hello" },
    receipt: { "es-ES": "Thanks {venue}" },
    revision: 3,
  };
  let finish!: () => void;
  const loaded = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const writes: unknown[] = [];
  const api = new DashboardApi("/box", async (url, init) => {
    if (url === "/box/management-api/email/settings") return Response.json(stored);
    if (url !== "/box/management-api/email/settings/guest")
      return new Response(null, { status: 404 });
    if (init.method === "GET") {
      expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
      await loaded;
      return Response.json(view);
    }
    const body = JSON.parse(String(init.body));
    writes.push({ method: init.method, body });
    return Response.json({ ...body, revision: 4 });
  });
  const { el } = await mountWidget<Panel>("dashboard-email-settings-panel", { api });
  const leave = new LeaveController(el);
  finish();
  await vi.waitFor(() => expect(q(el, "dashboard-guest-email-form")).not.toBeNull());
  const root = q(el, "dashboard-guest-email-form")!.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelectorAll("wt-disclosure")).toHaveLength(2));
  const [ready, receipt] = root.querySelectorAll("wt-disclosure");
  expect([ready!.open, receipt!.open]).toEqual([false, false]);
  const save = root.querySelector(
    "wt-form-actions wt-button",
  ) as HTMLElementTagNameMap["wt-button"];
  expect(save.disabled).toBe(true);
  await openDisclosure(ready!);
  await openDisclosure(receipt!);
  const input = (name: string) =>
    root.querySelector('[name="' + name + '"]')!.shadowRoot!.querySelector("textarea")!;
  const order = input("ready-en");
  order.setSelectionRange(8, 8);
  const number = ready!.querySelector("wt-button")!;
  number.shadowRoot!.querySelector("button")!.click();
  await vi.waitFor(() => expect(order.value).toBe("Pick up {order number}!"));
  expect(number.disabled).toBe(true);
  expect(leave.coordinator.isDirty()).toBe(true);
  expect(receipt!.querySelector("wt-textarea")!.label).toBe("Message · Spanish");
  expect(input("receipt-es-ES").value).toBe("Thanks {venue name}");
  await userEvent.clear(input("ready-fr"));
  await userEvent.fill(input("receipt-es-ES"), "Thanks {total}");
  save.shadowRoot!.querySelector("button")!.click();
  await vi.waitFor(() =>
    expect(writes).toEqual([
      {
        method: "PUT",
        body: {
          ready: { en: "Pick up {number}!", fr: "" },
          receipt: { "es-ES": "Thanks {amount}" },
          revision: 3,
        },
      },
    ]),
  );
  await vi.waitFor(() => expect(save.disabled).toBe(true));
  await vi.waitFor(() => expect(leave.coordinator.isDirty()).toBe(false));
  await userEvent.fill(order, "{order number} {order number}");
  expect(ready!.hasError).toBe(true);
  expect(save.disabled).toBe(true);
  expect(ready!.querySelector("wt-textarea")!.error).toContain("more than once");
  expect(root.querySelector("wt-form-actions")!.error).toBe("1 field is not valid.");
  await userEvent.fill(order, "At the bar");
  expect(save.disabled).toBe(false);
  setLocale("es-ES");
  await vi.waitFor(() =>
    expect(input("receipt-es-ES").value).toBe(
      "Thanks {" + t("email.guest.amount").toLowerCase() + "}",
    ),
  );
  await page
    .getByRole("button", {
      name:
        t("email.guest.order") + " · " + t("email.guest.ready") + " · " + formLanguageName("en"),
      exact: true,
    })
    .click();
  expect(order.value).toContain("{" + t("email.guest.order").toLowerCase() + "}");
});

it("offers the editor to managers with local delivery and keeps it off Cloud", async () => {
  const local = await mount({ ...stored, editable: false });
  expect(q(local.el, "dashboard-guest-email-form")).not.toBeNull();
  const cloud = await mount({
    mode: "unconfigured",
    editable: true,
    settings: null,
    paidCloudEmail: true,
  });
  expect(q(cloud.el, "dashboard-guest-email-form")).toBeNull();
});
