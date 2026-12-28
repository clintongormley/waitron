import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { EMPTY_REQUIRED, setHelpMode } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, mountWidget, reattachAfterDetachedUpdate } from "./test-helpers.js";
import "./email-settings-form.js";

import { setLocale } from "../i18n/t.js";
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setHelpMode(false);
  setLocale("en-GB");
});
type Form = HTMLElementTagNameMap["dashboard-email-settings-form"];
export const stored = {
  server: "smtp.example.test",
  port: 465,
  encryption: "tls" as const,
  from: "invoices@example.test",
  hasAuthentication: true,
};
export function api() {
  return {
    saveEmailSettings: vi.fn().mockResolvedValue({ saved: true }),
    testEmailSettings: vi.fn().mockResolvedValue({ accepted: true }),
  } as unknown as DashboardApi;
}
export async function mount(settings: typeof stored | null = stored, client = api()) {
  const mounted = await mountWidget<Form>("dashboard-email-settings-form", {
    settings,
    api: client,
  });
  return { ...mounted, client };
}
export const button = (form: Form, key: string) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${key}]`)!;
export const field = (form: Form, key: string) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[data-test=${key}]`)!;
export async function edit(form: Form, key: string, value: string) {
  field(form, key).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await form.updateComplete;
}
export async function credentials(form: Form) {
  await edit(form, "user", "invoice-user");
  await edit(form, "password", "fresh-secret");
}

it("opens quiet with redacted server details and empty credentials", async () => {
  const { el, client } = await mount();
  expect(field(el, "server").value).toBe("smtp.example.test");
  expect(field(el, "from").value).toBe("invoices@example.test");
  expect(field(el, "user").value).toBe("");
  expect(field(el, "password").value).toBe("");
  expect(button(el, "save").variant).toBe("secondary");
  expect(button(el, "save").disabled).toBe(true);
  button(el, "save").click();
  await el.updateComplete;
  expect(client.saveEmailSettings).not.toHaveBeenCalled();
});
it("sets native keyboard hints for the mail server fields", async () => {
  const { el } = await mount();
  const from = field(el, "from");
  const port = field(el, "port");
  await Promise.all([from.updateComplete, port.updateComplete]);
  const address = from.shadowRoot!.querySelector("input")!;
  expect(address.type).toBe("email");
  expect(address.hasAttribute("inputmode")).toBe(false);
  expect(port.shadowRoot!.querySelector("input")!.inputMode).toBe("numeric");
  for (const name of ["server", "user"]) {
    await field(el, name).updateComplete;
    const input = field(el, name).shadowRoot!.querySelector("input")!;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
    ).toEqual(["none", "off", "false"]);
  }
});
it("requires fresh authentication before changing an authenticated gateway", async () => {
  const { el, client } = await mount();
  await edit(el, "from", "changed@example.test");
  button(el, "save").click();
  await el.updateComplete;
  expect(field(el, "user").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "password").error).toBe(EMPTY_REQUIRED);
  expect(button(el, "save").disabled).toBe(true);
  expect(client.saveEmailSettings).not.toHaveBeenCalled();
  await credentials(el);
  expect(button(el, "save").disabled).toBe(false);
});
it("submits fresh credentials and commits before telling the owner to close", async () => {
  const { el, client } = await mount();
  const saved = vi.fn();
  el.addEventListener("email-saved", saved);
  await credentials(el);
  button(el, "save").click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(client.saveEmailSettings).toHaveBeenCalledWith({
    server: "smtp.example.test",
    port: 465,
    encryption: "tls",
    user: "invoice-user",
    password: "fresh-secret",
    from: "invoices@example.test",
  });
  expect(button(el, "save").disabled).toBe(true);
  expect(button(el, "save").variant).toBe("secondary");
  expect(saved.mock.calls[0]![0].detail).toEqual({ close: true });
});
it("keeps a refused field editable and the changed save retryable", async () => {
  const client = api();
  vi.mocked(client.saveEmailSettings).mockRejectedValueOnce({
    code: "email.settings_invalid",
    params: { field: "from" },
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "save").click();
  await vi.waitFor(() => expect(field(el, "from").error).not.toBe(""));
  expect(button(el, "save").disabled).toBe(false);
  await edit(el, "from", "changed@example.test");
  expect(field(el, "from").error).toBe("");
  button(el, "save").click();
  await vi.waitFor(() => expect(button(el, "save").disabled).toBe(true));
  expect(client.saveEmailSettings).toHaveBeenCalledTimes(2);
});
it.each(["email.test_refused", "email.test_timeout"] as const)(
  "retains a %s draft and allows another test",
  async (code) => {
    const client = api();
    vi.mocked(client.testEmailSettings).mockResolvedValueOnce({ accepted: false, code });
    const { el } = await mount(stored, client);
    await credentials(el);
    button(el, "test").click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe(""),
    );
    expect(field(el, "password").value).toBe("fresh-secret");
    expect(button(el, "test").disabled).toBe(false);
    button(el, "test").click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=status]")).not.toBeNull());
  },
);
it("makes save quiet again when a change is undone", async () => {
  const { el } = await mount();
  await edit(el, "from", "changed@example.test");
  expect(button(el, "save").variant).toBe("primary");
  await edit(el, "from", "invoices@example.test");
  expect(button(el, "save").variant).toBe("secondary");
  expect(button(el, "save").disabled).toBe(true);
});
it("retains both the draft and its dirty baseline on reconnect", async () => {
  const { el } = await mount();
  await edit(el, "from", "changed@example.test");
  await reattachAfterDetachedUpdate(el);
  expect(field(el, "from").value).toBe("changed@example.test");
  expect(button(el, "save").variant).toBe("primary");
});

it("lets the owner explicitly remove authentication when changing to another gateway", async () => {
  const { el, client } = await mount();
  const authentication = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "[data-test=authentication]",
  );
  expect(authentication).not.toBeNull();
  authentication!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: false }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  button(el, "save").click();
  await vi.waitFor(() => expect(client.saveEmailSettings).toHaveBeenCalledOnce());
  expect(client.saveEmailSettings).toHaveBeenCalledWith({
    server: "smtp.example.test",
    port: 465,
    encryption: "tls",
    user: "",
    password: "",
    from: "invoices@example.test",
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
it("does not let a departed save commit the reconnected draft", async () => {
  const pending = deferred<{ saved: true }>(),
    client = api();
  vi.mocked(client.saveEmailSettings).mockReturnValue(pending.promise);
  const { el } = await mount(stored, client),
    saved = vi.fn();
  el.addEventListener("email-saved", saved);
  await credentials(el);
  button(el, "save").click();
  await reattachAfterDetachedUpdate(el);
  pending.resolve({ saved: true });
  await pending.promise;
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(button(el, "save").variant).toBe("primary");
});
it("commits the submitted draft while retaining input delivered during a save", async () => {
  const pending = deferred<{ saved: true }>(),
    client = api();
  vi.mocked(client.saveEmailSettings).mockReturnValue(pending.promise);
  const { el } = await mount(stored, client),
    saved = vi.fn();
  el.addEventListener("email-saved", saved);
  await credentials(el);
  button(el, "save").click();
  await edit(el, "from", "newer@example.test");
  pending.resolve({ saved: true });
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(saved.mock.calls[0]![0].detail).toEqual({ close: false });
  expect(field(el, "from").value).toBe("newer@example.test");
  expect(button(el, "save").variant).toBe("primary");
  await edit(el, "from", "invoices@example.test");
  expect(button(el, "save").variant).toBe("secondary");
});
it("does not accept a test reply after the draft changes", async () => {
  const pending = deferred<{ accepted: true }>(),
    client = api();
  vi.mocked(client.testEmailSettings).mockReturnValue(pending.promise);
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "test").click();
  await edit(el, "from", "changed@example.test");
  pending.resolve({ accepted: true });
  await pending.promise;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[role=status]")).toBeNull();
  expect(button(el, "test").disabled).toBe(false);
});
it.each(["0", "65536", "2.5", "port"])(
  "refuses invalid port %s beside the field without sending",
  async (value) => {
    const { el, client } = await mount();
    await credentials(el);
    await edit(el, "port", value);
    button(el, "save").click();
    await el.updateComplete;
    expect(field(el, "port").error).not.toBe("");
    expect(button(el, "save").disabled).toBe(true);
    expect(client.saveEmailSettings).not.toHaveBeenCalled();
  },
);
it("checks an edited port on leaving without marking other missing fields", async () => {
  const { el } = await mount(null);
  const port = field(el, "port");
  port.focus();
  await edit(el, "port", "65536");
  expect(port.error).toBe("");
  port.shadowRoot!.querySelector("input")!.blur();
  await el.updateComplete;
  expect(port.error).toBe("Enter a whole port number from 1 to 65535.");
  expect(field(el, "server").error).toBe("");
  expect(button(el, "save").disabled).toBe(true);
  await edit(el, "port", "");
  expect(port.error).toBe("");
  expect(button(el, "test").disabled).toBe(false);
});
it("opens a new gateway without errors and marks all missing values after a test", async () => {
  const { el, client } = await mount(null);
  expect(field(el, "server").error).toBe("");
  button(el, "test").click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(field(el, "server").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "from").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "port").error).toBe("");
  await edit(el, "port", "");
  expect(field(el, "port").error).toBe(EMPTY_REQUIRED);
  await edit(el, "from", "ana@");
  expect(field(el, "from").error).toBe("Enter a valid sender email address.");
  expect(client.testEmailSettings).not.toHaveBeenCalled();
});
it("reveals the current password without changing Save's dirty state", async () => {
  const { el } = await mount();
  const password = field(el, "password");
  const native = password.shadowRoot!.querySelector("input")!;
  const reveal = password.shadowRoot!.querySelector<HTMLElement>("wt-button")!;
  expect(native.type).toBe("password");
  expect(reveal.getAttribute("aria-label")).toBe("Show password");
  reveal.click();
  await password.updateComplete;
  expect(native.type).toBe("text");
  expect(reveal.getAttribute("aria-label")).toBe("Hide password");
  expect(button(el, "save").variant).toBe("secondary");
});

it("draws the reveal button as an icon, which fits the room the field keeps for it", async () => {
  const { el } = await mount();
  const reveal = field(el, "password").shadowRoot!.querySelector<HTMLElement>("wt-button")!;
  expect(reveal.textContent!.trim()).toBe("");
  expect(reveal.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
});

it("explains the SMTP refusal at the bottom in the screen language", async () => {
  const client = api();
  vi.mocked(client.testEmailSettings).mockResolvedValue({
    accepted: false,
    code: "email.test_refused",
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "test").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      "Request unsuccessful, please try again.",
    ),
  );
});

it("saves a valid draft through native Enter", async () => {
  const { el, client } = await mount();
  await credentials(el);
  const native = field(el, "from").shadowRoot!.querySelector("input")!;
  native.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await vi.waitFor(() => expect(client.saveEmailSettings).toHaveBeenCalledOnce());
});
it("saves a new gateway without authentication when the switch stays off", async () => {
  const { el, client } = await mount(null);
  await edit(el, "server", "smtp.example.test");
  await edit(el, "from", "invoices@example.test");
  button(el, "save").click();
  await vi.waitFor(() => expect(client.saveEmailSettings).toHaveBeenCalledOnce());
  expect(client.saveEmailSettings).toHaveBeenCalledWith({
    server: "smtp.example.test",
    port: 587,
    encryption: "starttls",
    user: "",
    password: "",
    from: "invoices@example.test",
  });
});

it("keeps a save without a named field retryable with the refusal at the bottom", async () => {
  const client = api();
  vi.mocked(client.saveEmailSettings).mockRejectedValueOnce({ code: "connection.failed" });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "save").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe(""),
  );
  expect(button(el, "save").disabled).toBe(false);
  expect(field(el, "from").error).toBe("");
});
it("rejects invalid encryption alongside the selection instead of sending", async () => {
  const { el, client } = await mount();
  await credentials(el);
  el.shadowRoot!.querySelector("[data-test=encryption]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "plaintext" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  button(el, "test").click();
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[data-test=encryption]",
    )!.error,
  ).not.toBe("");
  expect(client.testEmailSettings).not.toHaveBeenCalled();
});
it("does not send a second save or cancel while a save is pending", async () => {
  const pending = deferred<{ saved: true }>(),
    client = api();
  vi.mocked(client.saveEmailSettings).mockReturnValue(pending.promise);
  const { el } = await mount(stored, client),
    cancel = vi.fn();
  el.addEventListener("email-cancel", cancel);
  await credentials(el);
  button(el, "save").click();
  await el.updateComplete;
  button(el, "save").click();
  button(el, "cancel").click();
  expect(client.saveEmailSettings).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
  pending.resolve({ saved: true });
  await pending.promise;
});

it.each(["edit", "reconnect"] as const)("ignores a late refusal after %s", async (action) => {
  const pending = deferred<{ saved: true }>(),
    client = api();
  vi.mocked(client.saveEmailSettings).mockReturnValue(pending.promise);
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "save").click();
  if (action === "edit") await edit(el, "from", "changed@example.test");
  else await reattachAfterDetachedUpdate(el);
  pending.reject({ code: "email.settings_invalid", params: { field: "from" } });
  await pending.promise.catch(() => {});
  await el.updateComplete;
  expect(field(el, "from").error).toBe("");
  expect(button(el, "save").variant).toBe("primary");
});

it("refuses a programmatic unchanged save even when all fields validate", async () => {
  const { el, client } = await mount({ ...stored, hasAuthentication: false });
  button(el, "save").click();
  await el.updateComplete;
  expect(client.saveEmailSettings).not.toHaveBeenCalled();
  expect(field(el, "server").error).toBe("");
});

it("explains a missing account recipient without marking a mail-server field", async () => {
  const client = api();
  vi.mocked(client.testEmailSettings).mockRejectedValue({
    code: "email.test_recipient_missing",
    params: {},
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "test").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      "Your account has no email address to send the test to.",
    ),
  );
  expect(field(el, "from").error).toBe("");
});

const diagnostics = [
  ["email.test_host_not_found", "server", "No mail server has this name."],
  [
    "email.test_connection_refused",
    "port",
    "This mail server refused the connection on this port.",
  ],
  [
    "email.test_starttls_refused",
    null,
    "This mail server would not start encryption on this port.",
  ],
  ["email.test_tls_refused", null, "This port does not start with TLS."],
  [
    "email.test_certificate_untrusted",
    "server",
    "This mail server's certificate is not trusted, so Waitron will not send it your password.",
  ],
  ["email.test_login_refused", null, "The mail server refused this user and password."],
  ["email.test_login_required", null, "This mail server needs a user and password."],
  ["email.test_timeout", null, "The mail server did not answer in time."],
  ["email.test_refused", null, "Request unsuccessful, please try again."],
  ["email.test_future_provider_detail", null, "Request unsuccessful, please try again."],
] as const;
it.each(diagnostics)(
  "shows %s at its field or footer and permits retry",
  async (code, target, message) => {
    const client = api();
    vi.mocked(client.testEmailSettings).mockResolvedValue({ accepted: false, code } as never);
    const { el } = await mount(stored, client);
    await credentials(el);
    button(el, "test").click();
    await vi.waitFor(() => expect(button(el, "test").disabled).toBe(false));
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await actions.updateComplete;
    expect(actions.error).toBe(target ? "" : message);
    await vi.waitFor(() =>
      expect(actions.shadowRoot!.querySelectorAll("[role=alert]")).toHaveLength(target ? 0 : 1),
    );
    for (const key of ["server", "port", "user", "password", "from"]) {
      const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `[data-test=${key}]`,
      )!;
      await control.updateComplete;
      const native = control.shadowRoot!.querySelector("input")!;
      expect(native.getAttribute("aria-invalid")).toBe(key === target ? "true" : "false");
      expect(control.error).toBe(key === target ? message : "");
      if (key === target) expect(control.shadowRoot!.textContent).toContain(message);
    }
    expect(button(el, "test").disabled).toBe(false);
    expect(el.shadowRoot!.textContent).not.toContain(code);
  },
);
it("suggests a port for the encryption without replacing the entered port", async () => {
  const { el } = await mount();
  const port = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=port]")!;
  const encryption = el.shadowRoot!.querySelector("[data-test=encryption]")!;
  for (const [value, placeholder] of [
    ["starttls", "e.g. 587"],
    ["tls", "e.g. 465"],
  ]) {
    const option = encryption.shadowRoot!.querySelector<HTMLButtonElement>(
      `[role=radio][value="${value}"]`,
    );
    expect(option?.textContent?.trim()).toBe(value!.toUpperCase());
    option!.click();
    await el.updateComplete;
    await port.updateComplete;
    expect(port.shadowRoot!.querySelector("input")!.placeholder).toBe(placeholder);
    expect(port.value).toBe("465");
  }
});

it("keeps a save's field validation message specific to that field", async () => {
  const client = api();
  vi.mocked(client.saveEmailSettings).mockRejectedValue({
    code: "email.settings_invalid",
    params: { field: "from" },
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "save").click();
  await vi.waitFor(() =>
    expect(field(el, "from").error).toBe("Enter a valid sender email address."),
  );
});

it.each(["edit", "reconnect"] as const)(
  "ignores a diagnostic test reply after %s",
  async (mode) => {
    const pending = deferred<{ accepted: false; code: "email.test_host_not_found" }>(),
      client = api();
    vi.mocked(client.testEmailSettings).mockReturnValue(pending.promise);
    const { el } = await mount(stored, client);
    await credentials(el);
    button(el, "test").click();
    await el.updateComplete;
    if (mode === "edit") await edit(el, "server", "new.example.test");
    else await reattachAfterDetachedUpdate(el);
    pending.resolve({ accepted: false, code: "email.test_host_not_found" });
    await pending.promise;
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    await field(el, "server").updateComplete;
    expect(
      field(el, "server").shadowRoot!.querySelector("input")!.getAttribute("aria-invalid"),
    ).toBe("false");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(button(el, "test").disabled).toBe(false);
  },
);

it("renders a certificate refusal in Spanish beside the native server field", async () => {
  setLocale("es");
  const client = api();
  vi.mocked(client.testEmailSettings).mockResolvedValue({
    accepted: false,
    code: "email.test_certificate_untrusted",
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "test").click();
  const server =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=server]")!;
  await vi.waitFor(() =>
    expect(server.error).toBe(
      "El certificado de este servidor de correo no es de confianza, por lo que Waitron no le enviará tu contraseña.",
    ),
  );
  await server.updateComplete;
  expect(server.shadowRoot!.textContent).toContain(
    "El certificado de este servidor de correo no es de confianza",
  );
  expect(server.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("clears a test-result field marker after another connection setting changes", async () => {
  const client = api();
  vi.mocked(client.testEmailSettings).mockResolvedValue({
    accepted: false,
    code: "email.test_connection_refused",
  });
  const { el } = await mount(stored, client);
  await credentials(el);
  button(el, "test").click();
  await vi.waitFor(() => expect(field(el, "port").error).not.toBe(""));
  el.shadowRoot!.querySelector("[data-test=encryption]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "starttls" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(field(el, "port").error).toBe("");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe("");
});
it.each([
  ["en-GB", "/help/en/email#test-results"],
  ["es-ES", "/help/es/email#test-results"],
])("links to the SMTP test guide in %s", async (locale, href) => {
  setLocale(locale);
  const { el } = await mount();
  expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe(href);
});

it.each([
  ["en-GB", "en", "Help with the mail password", /2-Step Verification/],
  ["es-ES", "es", "Ayuda con la contraseña del correo", /verificación en dos pasos/],
])(
  "opens Google app password instructions from the password field in %s",
  async (locale, lang, label, verification) => {
    setLocale(locale);
    const { el } = await mount();
    const help = page.elementLocator(field(el, "password")).getByRole("button", { name: label });
    await expect.element(help).not.toBeInTheDocument();

    setHelpMode(true);
    await expect.element(help, { timeout: 1000 }).toBeVisible();
    await help.click();
    await expect.element(page.getByRole("tooltip")).toBeVisible();
    await expect.element(help).toHaveAccessibleDescription(verification);
    await expect
      .element(page.getByRole("link", { name: /Google Workspace/ }))
      .toHaveAttribute("href", `/help/${lang}/email#google-workspace`);
  },
);
