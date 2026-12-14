import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { page, userEvent } from "vitest/browser";
import "./login-screen.js";
import type { LoginScreen } from "./login-screen.js";
import type { DashboardApi } from "../api/client.js";

beforeEach(() => {
  vi.stubGlobal(
    "PublicKeyCredential",
    class {
      static isConditionalMediationAvailable = vi.fn().mockResolvedValue(false);
    },
  );
  vi.spyOn(navigator.credentials, "get").mockImplementation(() => new Promise(() => undefined));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubApi(googleConfigured = false): DashboardApi {
  return {
    login: vi.fn().mockResolvedValue({ personId: "p1" }),
    passkeyAuthOptions: vi
      .fn()
      .mockResolvedValue({ challengeHandle: "h1", options: { challenge: "abc" } }),
    passkeyAuthVerify: vi.fn().mockResolvedValue({ personId: "p1" }),
    inspectAccountAction: vi
      .fn()
      .mockResolvedValue({ email: "new@example.test", purpose: "invitation" }),
    getLocales: vi
      .fn()
      .mockResolvedValue({ locales: [{ code: "en-GB", label: "English" }], venueDefault: "es-ES" }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: googleConfigured }),
  } as unknown as DashboardApi;
}

async function flush(el: LoginScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);
afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe.each(["light", "dark"] as const)("login-screen a11y (%s theme)", (theme) => {
  it("the Google button keeps visible, accessible hover feedback", async () => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    const inner = el
      .shadowRoot!.querySelector("[data-test=google-login]")!
      .shadowRoot!.querySelector("button")!;
    const border = getComputedStyle(inner).borderTopColor;
    await userEvent.hover(inner);
    expect(inner.matches(":hover")).toBe(true);
    expect(getComputedStyle(inner).opacity).toBe("1");
    expect(getComputedStyle(inner).borderTopColor).not.toBe(border);
    await expectNoA11yViolations(host);
    await page.screenshot({ element: host, path: `__screenshots__/look/a319-google-${theme}.png` });
  });

  it("renders accessibly", async () => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);

    (el as unknown as { email: string }).email = "owner@example.com";
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);

    // Change account remains available to cancel a pending device ceremony.
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("renders every way in accessibly when Google is set up", async () => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=google-login]")).not.toBeNull();
    await expectNoA11yViolations(host);

    for (const step of ["password", "passkey", "google"]) {
      Object.assign(el as unknown as Record<string, string>, { email: "owner@example.com", step });
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-test=google-login]")).not.toBeNull();
      await expectNoA11yViolations(host);
    }
  });

  it("renders account setup accessibly", async () => {
    history.replaceState(
      null,
      "",
      "/account?token=token-1&purpose=invitation#email=new%40example.test",
    );
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders invitation code setup accessibly", async () => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=have-code]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-input[name=new-pin]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders factor and reset confirmation accessibly", async () => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi() },
      theme,
    );
    Object.assign(el as unknown as Record<string, string>, {
      email: "owner@example.com",
      password: "correct horse",
      step: "factor",
    });
    await el.updateComplete;
    await expectNoA11yViolations(host);

    Object.assign(el as unknown as Record<string, string>, { step: "setup-passkey" });
    await el.updateComplete;
    await expectNoA11yViolations(host);

    Object.assign(el as unknown as Record<string, string>, { step: "reset-sent" });
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it.each([
    "management_session.expired",
    "person.suspended",
    "password.reset_complete",
    "node.reset",
  ])("renders the %s notice accessibly", async (code) => {
    const { el, host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi(), noticeCode: code },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector(".notice")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders a remembered passkey account accessibly", async () => {
    const saved = JSON.stringify({ email: "owner@example.com", method: "passkey" });
    sessionStorage.setItem("waitron-login-preference", saved);
    localStorage.setItem("waitron-login-preference", saved);
    const { host } = await mountWidget<LoginScreen>(
      "dashboard-login-screen",
      { api: stubApi() },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
