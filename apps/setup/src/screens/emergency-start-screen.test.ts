import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { startEn, startEs } from "../i18n/strings/start.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";

const context = {
  accountUrl: "https://cloud.example.test/account",
  copyExpiresAt: new Date(2026, 10, 17, 22, 30).toISOString(),
};
const session = {
  personId: "owner",
  displayName: "Nora",
  copyOperationId: "copy",
  signedInAt: "2026-11-17T22:01:00.000Z",
  expiresAt: "2026-11-17T22:11:00.000Z",
  copyExpiresAt: context.copyExpiresAt,
  remainingMs: 600000,
};
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount(
  code = "management_session.required",
  signed = false,
  status = () => Response.json({ sourceLastHeardAt: null, reason: null }),
) {
  await import("./emergency-start-screen.js");
  const requests: { path: string; init?: RequestInit }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const path = String(input);
    requests.push({ path, init });
    if (path === "/locked-api/context") return Response.json(context);
    if (path === "/locked-api/status") return status();
    if (init?.method === "DELETE") return Response.json({ ok: true });
    if (init?.method === "POST" || (signed && !init?.method)) return Response.json(session);
    return Response.json({ error: { code, params: {} } }, { status: 401 });
  };
  const { el } = await mountWidget<LitElement & { transport: typeof fetch }>(
    "setup-emergency-start-screen",
    { transport },
  );
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("h1")).not.toBeNull());
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("a")?.href).toBe(context.accountUrl));
  return { el, requests };
}
async function fill(el: LitElement, name: string, value: string) {
  const field = el.shadowRoot!.querySelector<LitElement>(`[name="${name}"]`)!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}
async function click(el: LitElement, action: string) {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click();
  await el.updateComplete;
}

it("flags an empty email domain part without attempting sign-in", async () => {
  const { el, requests } = await mount();
  await fill(el, "email", "nora@example..test");
  await fill(el, "password", "secret");
  await fill(el, "code", "123456");
  await click(el, "sign-in");
  const field = el.shadowRoot!.querySelector<LitElement>("[name=email]")!;
  await field.updateComplete;
  expect(field.shadowRoot!.textContent).toContain(startEn["emergency.email_invalid"]);
  expect(requests.some((r) => r.init?.method === "POST")).toBe(false);
});

it("requires all three factors and sends recovery codes in place of authenticator codes", async () => {
  const { el, requests } = await mount();
  expect(requests.map((r) => r.path)).toEqual(["/locked-api/context", "/locked-api/session"]);
  expect(el.shadowRoot!.textContent).toContain(startEn["emergency.authenticator"]);
  expect(el.shadowRoot!.textContent).toContain(startEn["emergency.no_passkeys"]);
  await click(el, "sign-in");
  expect(el.shadowRoot!.querySelectorAll("wt-input[invalid]")).toHaveLength(3);
  for (const field of el.shadowRoot!.querySelectorAll("wt-input[invalid]"))
    expect(field.getAttribute("error")).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  await fill(el, "email", "nora@example.test");
  await fill(el, "password", " secret ");
  const password = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    'wt-input[name="password"]',
  )!;
  const reveal = password.shadowRoot!.querySelector<HTMLElement>("wt-button")!;
  reveal.click();
  await password.updateComplete;
  expect(
    el.shadowRoot!.querySelector("[name=password]")!.shadowRoot!.querySelector("input")!.type,
  ).toBe("text");
  reveal.click();
  await password.updateComplete;
  expect(
    el.shadowRoot!.querySelector("[name=password]")!.shadowRoot!.querySelector("input")!.type,
  ).toBe("password");
  await click(el, "recovery");
  await fill(el, "code", "abcd-0123");
  el.shadowRoot!.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
  const post = requests.find((r) => r.init?.method === "POST")!;
  expect(JSON.parse(String(post.init!.body))).toEqual({
    email: "nora@example.test",
    password: " secret ",
    recoveryCode: "abcd-0123",
  });
  expect(post.init).toMatchObject({ credentials: "same-origin", cache: "no-store" });
  expect(el.shadowRoot!.querySelector("time[data-copy-expiry]")?.getAttribute("datetime")).toBe(
    context.copyExpiresAt,
  );
  expect(el.shadowRoot!.querySelector("[name=password]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain(startEn["emergency.not_started"]);
});

it.each([
  ["password.invalid", startEn["emergency.invalid"]],
  [
    "authorization.not_permitted",
    "Your account isn't allowed to start the venue on another machine. Sign in with another account.",
  ],
  [
    "management_session.expired",
    "Your sign-in has expired, and the venue hasn't been started. Sign in again.",
  ],
  ["password.throttled", "Too many sign-in attempts. Wait one minute, then try again."],
  ["network", "Request unsuccessful, please try again."],
])("explains the failure and keeps the sign-in choices after %s", async (code, message) => {
  const { el } = await mount();
  el.transport = async (input) => {
    if (String(input) === "/locked-api/context") return Response.json(context);
    if (code === "network") throw new TypeError("offline");
    return Response.json({ error: { code } }, { status: 403 });
  };
  for (const [name, value] of [
    ["email", "nora@example.test"],
    ["password", "secret"],
    ["code", "012345"],
  ])
    await fill(el, name!, value!);
  await click(el, "sign-in");
  await vi.waitFor(() => {
    const actions = el.shadowRoot!.querySelector("wt-form-actions");
    expect(actions?.shadowRoot?.querySelector("[data-error]")?.textContent).toBe(message);
  });
  expect(el.shadowRoot!.querySelectorAll("wt-input[invalid]")).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("[data-action=sign-in]")?.hasAttribute("disabled")).toBe(
    false,
  );
  expect(el.shadowRoot!.querySelector("a")?.href).toBe(context.accountUrl);
});

it("restores a protected handoff on reload and removes it when the session expires", async () => {
  const { el } = await mount("management_session.required", true);
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    // Reconnect at a fixed time to exercise the real ten-minute session deadline.
    vi.setSystemTime(new Date(session.signedInAt));
    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
    await vi.advanceTimersByTimeAsync(600000);
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).not.toContain("Nora");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.shadowRoot?.textContent).toContain(
        startEn["emergency.expired"],
      ),
    );
  } finally {
    vi.useRealTimers();
  }
});

it("shows Spanish sign-in words and clears a signed-in actor on sign-out", async () => {
  setLocale("es-ES");
  const { el, requests } = await mount("management_session.required", true);
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
  await click(el, "sign-out");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[name=email]")).not.toBeNull());
  expect(requests.some((r) => r.init?.method === "DELETE")).toBe(true);
  expect(el.shadowRoot!.textContent).toContain(startEs["emergency.authenticator"]);
});

it("expires a fresh sign-in without marking empty fields, even on a device with a fast clock", async () => {
  const { el } = await mount();
  for (const [name, value] of [
    ["email", "nora@example.test"],
    ["password", "secret"],
    ["code", "012345"],
  ])
    await fill(el, name!, value!);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    await click(el, "sign-in");
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain("Nora");
    await vi.advanceTimersByTimeAsync(600000);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("wt-input[invalid]")).toHaveLength(0);
    expect(el.shadowRoot!.querySelector("[data-action=sign-in]")?.hasAttribute("disabled")).toBe(
      false,
    );
  } finally {
    vi.useRealTimers();
  }
});

it.each(["management_session.expired", "management_session.required"])(
  "returns to sign-in after %s",
  async (code) => {
    const { el } = await mount("management_session.required", true);
    el.transport = async () => Response.json({ error: { code } }, { status: 401 });
    await click(el, "sign-out");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[name=email]")).not.toBeNull());
    expect(el.shadowRoot!.textContent).not.toContain("Nora");
  },
);

it("names Cloud during a slow first read", async () => {
  await import("./emergency-start-screen.js");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el } = await mountWidget<LitElement & { transport: typeof fetch }>(
    "setup-emergency-start-screen",
    { transport: () => new Promise(() => {}) },
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(el.shadowRoot!.textContent).toContain("Still waiting for Waitron Cloud…");
});

it("retries a failed session read without submitting the sign-in form", async () => {
  const { el, requests } = await mount("server.internal");
  const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
  expect(panel.textContent).toContain(
    "This page couldn't check whether you're already signed in. Try again, or sign in below.",
  );
  expect(
    panel.compareDocumentPosition(el.shadowRoot!.querySelector("[name=email]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await fill(el, "email", "nora@example.org");
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect
    .poll(() => requests.map((r) => r.path))
    .toEqual(["/locked-api/context", "/locked-api/session", "/locked-api/session"]);
  expect(requests[2]!.init?.method).toBeUndefined();
});

it("retries a failed initial read and loads only the emergency entry", async () => {
  const app = document.createElement("div");
  app.id = "app";
  document.body.append(app);
  const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline"));
  fetcher.mockImplementation(async (input) =>
    String(input) === "/locked-api/context"
      ? Response.json(context)
      : Response.json({ error: { code: "management_session.required" } }, { status: 401 }),
  );
  try {
    await import("../emergency-main.js");
    const el = app.querySelector<LitElement>("setup-emergency-start-screen")!;
    await vi.waitFor(() =>
      expect(el.shadowRoot!.textContent).toContain("This copy could not be loaded."),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[name=email]")).not.toBeNull());
    await fill(el, "email", "nora");
    await click(el, "sign-in");
    const field = el.shadowRoot!.querySelector<LitElement>("[name=email]")!;
    await field.updateComplete;
    expect(field.shadowRoot!.textContent).toContain(startEn["emergency.email_invalid"]);
    expect(document.documentElement.hasAttribute("data-wt-theme-root")).toBe(true);
    expect(app.querySelector("setup-app")).toBeNull();
  } finally {
    app.remove();
  }
});

it("shows the source contact and reason after retrying an unavailable status read", async () => {
  const contact = new Date(2026, 10, 17, 22).toISOString();
  vi.setSystemTime(new Date(contact));
  const status = vi
    .fn()
    .mockReturnValueOnce(Response.json({ error: { code: "cloud.unavailable" } }, { status: 503 }))
    .mockReturnValueOnce(Response.json({ sourceLastHeardAt: contact, reason: "source_recent" }));
  const { el } = await mount("management_session.required", true, status);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => {
    const time = el.shadowRoot!.querySelector("[data-source-contact]");
    expect(time?.getAttribute("datetime")).toBe(contact);
    expect(time?.textContent?.trim()).toBe("17 Nov 2026 22:00");
    expect(time?.parentElement?.nextElementSibling?.textContent).toBe(
      "Waitron Cloud heard from the old box recently, so it can't start this venue yet. Check whether the old box is still working.",
    );
  });
  expect(el.shadowRoot!.textContent).toContain("Nora");
  expect(el.shadowRoot!.querySelector("a")?.href).toBe(context.accountUrl);
});

it("shows an unknown source contact and a known closure in Spanish", async () => {
  setLocale("es-ES");
  vi.setSystemTime(new Date(2026, 10, 17, 22));
  const { el } = await mount("management_session.required", true, () =>
    Response.json({ sourceLastHeardAt: null, reason: "no_payment_method" }),
  );
  await vi.waitFor(() => {
    expect(el.shadowRoot!.textContent).toContain(startEs["emergency.source_contact_unknown"]);
    expect(el.shadowRoot!.textContent).toContain(startEs["emergency.status_no_payment_method"]);
    const expiry = el.shadowRoot!.querySelector("[data-copy-expiry]");
    expect(expiry?.textContent?.trim()).toBe("17 nov 2026 22:30");
  });
});

it("returns to sign-in if the session ends before the Cloud status arrives", async () => {
  const { el } = await mount("management_session.required", true, () =>
    Response.json({ error: { code: "management_session.expired" } }, { status: 401 }),
  );
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector("[name=email]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.shadowRoot?.textContent).toContain(
      startEn["emergency.expired"],
    );
  });
  expect(el.shadowRoot!.textContent).not.toContain("Nora");
});

it("says a sign-in has expired when the page opens on an old one", async () => {
  const { el } = await mount("management_session.expired");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      startEn["emergency.expired"],
    ),
  );
  expect(el.shadowRoot!.textContent).not.toContain(startEn["emergency.session_failed"]);
  expect(el.shadowRoot!.querySelector("[name=email]")).not.toBeNull();
});

it("signs in when Enter is pressed in a field", async () => {
  const { el, requests } = await mount();
  await fill(el, "email", "nora@example.test");
  await fill(el, "password", "secret");
  await fill(el, "code", "012345");
  el.shadowRoot!.querySelector("[name=code]")!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Nora"));
  expect(requests.filter((r) => r.init?.method === "POST")).toHaveLength(1);
});

it("Check again replaces a status Cloud could not decide", async () => {
  const status = vi
    .fn()
    .mockReturnValueOnce(Response.json({ sourceLastHeardAt: null, reason: "state_not_ready" }))
    .mockReturnValueOnce(Response.json({ sourceLastHeardAt: null, reason: "setting_off" }));
  const { el } = await mount("management_session.required", true, status);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-action=check-status]")).not.toBeNull(),
  );
  await click(el, "check-status");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(startEn["emergency.status_setting_off"]),
  );
  expect(el.shadowRoot!.textContent).not.toContain(startEn["emergency.status_state_not_ready"]);
  expect(el.shadowRoot!.querySelector("[data-action=check-status]")).toBeNull();
});

/** A token's colour as the browser resolves it where the screen stands. */
function colourOf(el: LitElement, token: string): string {
  const probe = document.createElement("div");
  probe.style.backgroundColor = `var(${token})`;
  el.parentElement!.append(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

it.each(
  (["light", "dark"] as const).flatMap((theme) =>
    [false, true].map((signed) => ({ theme, signed })),
  ),
)(
  "paints the button row in the page's colour, in $theme, signed in: $signed",
  async ({ theme, signed }) => {
    const { el } = await mount(undefined, signed);
    el.parentElement!.setAttribute("data-theme", theme);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector(`[data-action=${signed ? "sign-out" : "sign-in"}]`),
      ).not.toBeNull(),
    );
    const page = colourOf(el, "--wt-color-bg");
    expect(page).not.toBe(colourOf(el, "--wt-color-surface"));
    const row = el.shadowRoot!.querySelector("wt-form-actions")!;
    expect(getComputedStyle(row).backgroundColor).toBe(page);
  },
);
