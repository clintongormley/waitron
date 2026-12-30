import { createSessionSignals } from "../session-signals.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { consumePermissionReturn } from "../permission-continuation.js";
import type { FetchLike } from "@waitron/dashboard-kit";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { useLocale } from "../testing/locale-setup.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { WebAuthnAbortService } from "@simplewebauthn/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { passkeyRefusalExpectedText } from "../i18n/passkey-refusal-expected-words.js";
import { catalanSignInAndShell, valencianSignInAndShell } from "../i18n/strings/sign-in-shell.js";
import { galicianSignInAndShell } from "../i18n/strings/sign-in-shell-gl.js";
import { catalogues, es } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { DashboardApi } from "../api/client.js";
import { SERIF_BOLD_SHEET, TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
import { LoginScreen } from "./login-screen.js";

useLocale("es-ES");

// Keep the real WebAuthn library; stub only the hardware boundary so an earlier
// library import still reaches the stub when the operator starts the ceremony.
function passkeyCredential(id = "cred-abc"): PublicKeyCredential {
  return {
    id,
    rawId: new Uint8Array([1]).buffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: new Uint8Array([2]).buffer,
      authenticatorData: new Uint8Array([3]).buffer,
      signature: new Uint8Array([4]).buffer,
      userHandle: new Uint8Array([5]).buffer,
    },
    getClientExtensionResults: () => ({}),
    toJSON: vi.fn(),
  } as PublicKeyCredential;
}

let conditionalMediationAvailable: ReturnType<typeof vi.fn>;
beforeEach(() => {
  conditionalMediationAvailable = vi.fn().mockResolvedValue(false);
  vi.stubGlobal(
    "PublicKeyCredential",
    class {
      static isConditionalMediationAvailable = conditionalMediationAvailable;
    },
  );
  vi.spyOn(navigator.credentials, "get").mockResolvedValue(passkeyCredential());
});

afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());
afterEach(() => vi.useRealTimers());
afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    // Stubbed so "does not fetch the roster on connect" can show the screen never calls it.
    getStaffRoster: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ada" }]),
    login: vi.fn().mockResolvedValue({ personId: "p1" }),
    confirmFreshSignIn: vi.fn().mockResolvedValue(undefined),
    passkeyOfferSeen: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
    completeInvitationByCode: vi.fn().mockResolvedValue({ personId: "p1", authenticated: true }),
    completePasswordResetByCode: vi
      .fn()
      .mockResolvedValue({ personId: "p1", authenticated: false }),
    passkeyAuthOptions: vi
      .fn()
      .mockResolvedValue({ challengeHandle: "h1", options: { challenge: "AQID" } }),
    passkeyAuthVerify: vi.fn().mockResolvedValue({ personId: "p9" }),
    getGoogleConfig: vi.fn().mockResolvedValue({
      configured: true,
      privacyNoticeUrl: "https://restaurant.example/privacy",
    }),
    beginGoogleLogin: vi.fn().mockResolvedValue({
      authorizationUrl: "https://accounts.google.test/login",
    }),
    getLocales: vi
      .fn()
      .mockResolvedValue({ locales: [{ code: "en-GB", label: "English" }], venueDefault: "es-ES" }),
    ...overrides,
  } as unknown as DashboardApi;
}

it.each([
  { locale: "ca-ES", words: catalanSignInAndShell },
  { locale: "ca-ES-valencia", words: valencianSignInAndShell },
])("shows the sign-in form in $locale", async ({ locale, words }) => {
  setLocale(locale);
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
  expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe(words["login.heading"]);
  expect(
    el.shadowRoot!.querySelector("[data-test=remember-email]")?.closest("label")?.textContent,
  ).toContain(words["login.remember_email"]);
  await continueWithEmail(el);
  expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe(
    catalanSignInAndShell["login.password_heading"],
  );
});

it("renders the Galician sign-in preview before and after Continue", async () => {
  setLocale("gl-ES");
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
  const heading = el.shadowRoot!.querySelector("h1");
  expect(heading?.textContent?.trim()).toBe(galicianSignInAndShell["login.heading"]);

  await continueWithEmail(el);

  expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe(
    galicianSignInAndShell["login.password_heading"],
  );
});

async function flush(el: LoginScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function continueWithEmail(el: LoginScreen, email = "owner@x.com"): Promise<void> {
  (el as unknown as { email: string }).email = email;
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
  await el.updateComplete;
}

async function openPasskey(el: LoginScreen, email = "owner@x.com"): Promise<void> {
  Object.assign(el as unknown as Record<string, string>, { email, step: "passkey" });
  await el.updateComplete;
}

async function openPassword(el: LoginScreen, email = "owner@x.com"): Promise<void> {
  Object.assign(el as unknown as Record<string, string>, { email, step: "password" });
  await el.updateComplete;
}

async function openTemporaryPassword(
  el: LoginScreen,
  email = "owner@x.com",
  changeRequired: "invitation" | "password_reset" = "password_reset",
): Promise<void> {
  vi.mocked(el.api.login).mockResolvedValueOnce({ changeRequired });
  await openPassword(el, email);
  input(el, "password", "012345");
  pressEnter(el, "password");
  await flush(el);
}

async function saveResetPassword(el: LoginScreen, email: string, password: string): Promise<void> {
  await openTemporaryPassword(el, email);
  input(el, "new-password", password);
  input(el, "repeat-password", password);
  click(el, "save-reset-password");
  await flush(el);
}

async function openGoogle(el: LoginScreen, email = "owner@x.com"): Promise<void> {
  Object.assign(el as unknown as Record<string, string>, { email, step: "google" });
  await el.updateComplete;
}

function input(el: LoginScreen, name: string, value: string): void {
  el.shadowRoot!.querySelector(`wt-input[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
}

/** The current form's one message about a failed submission: shown by the form itself above its
 * primary button, or else by its action row. */
async function bottomMessageOf(el: LoginScreen): Promise<Element | null> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions");
  await actions?.updateComplete;
  return (
    el.shadowRoot!.querySelector("[data-error]") ??
    actions?.shadowRoot!.querySelector("[data-error]") ??
    null
  );
}

/** The current form's one message about a failed submission; "" when there is none. */
async function bottomOf(el: LoginScreen): Promise<string> {
  return (await bottomMessageOf(el))?.textContent?.trim() ?? "";
}

async function mountValidatedInvitation(overrides: Partial<DashboardApi> = {}) {
  const api = stubApi(overrides);
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await openTemporaryPassword(el, "new@example.test", "invitation");
  return { el, api };
}

async function mountPasskeyOffer(overrides: Partial<DashboardApi> = {}) {
  const { el, api } = await mountValidatedInvitation(overrides);
  input(el, "new-password", "new password");
  input(el, "new-pin", "4321");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reset-password]")!.click();
  await flush(el);
  return { el, api };
}

async function signInWithPassword(overrides: Partial<DashboardApi> = {}) {
  const api = stubApi(overrides);
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await flush(el);
  await openPassword(el, "clinton@example.com");
  input(el, "password", "correct horse battery");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await flush(el);
  return { el, api };
}

/** Pending until `release()`, which settles every call made meanwhile, so a test that provokes a
 * second call does not hang on it. */
function pendingOfferSeen() {
  const pending: Array<() => void> = [];
  return {
    passkeyOfferSeen: vi.fn(
      () =>
        new Promise<void>((done) => {
          pending.push(() => done());
        }),
    ),
    release: () => {
      for (const done of pending) done();
    },
  };
}

function passkeyRegistrationStubs(): Partial<DashboardApi> {
  vi.spyOn(navigator.credentials, "create").mockResolvedValue({
    id: "new-key",
    rawId: new Uint8Array([1]).buffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: new Uint8Array([2]).buffer,
      attestationObject: new Uint8Array([3]).buffer,
      getTransports: () => ["internal"],
    },
    getClientExtensionResults: () => ({}),
  } as unknown as PublicKeyCredential);
  return {
    passkeyRegisterOptions: vi.fn().mockResolvedValue({
      challengeHandle: "register",
      options: {
        challenge: "AQID",
        rp: { name: "Waitron", id: "localhost" },
        user: { id: "BAUG", name: "clinton@example.com", displayName: "Clinton" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      },
    }),
    passkeyRegisterVerify: vi.fn().mockResolvedValue({ credentialId: "new-key" }),
  } as unknown as Partial<DashboardApi>;
}

describe("login-screen", () => {
  it("restarts passive passkey autofill after changing away from a remembered account", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockImplementation(() => new Promise(() => undefined));
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "saved@example.test", method: "password" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await flush(el);
    expect(navigator.credentials.get).not.toHaveBeenCalled();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await flush(el);
    expect(navigator.credentials.get).toHaveBeenCalledWith(
      expect.objectContaining({ mediation: "conditional" }),
    );
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
  });

  it("opens sign-in for a retired reset link without using its email or token", async () => {
    history.replaceState(
      null,
      "",
      "/account?token=reset&purpose=password_reset#email=old%40example.test",
    );
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await flush(el);
    expect(field(el, "email").value).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=save-reset-password]")).toBeNull();
  });

  it("clears enrollment errors and returns to password entry after Skip", async () => {
    const { el } = await mountPasskeyOffer({
      passkeyRegisterOptions: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=password]")).not.toBeNull();
    expect(await bottomOf(el)).toBe("");
  });

  it.each([false, true])(
    "offers password and passkey without Google on the box (remembered %s)",
    async (remembered) => {
      vi.spyOn(Navigator.prototype, "userAgent", "get").mockReturnValue("WaitronBox");
      if (remembered)
        localStorage.setItem(
          "waitron-login-preference",
          JSON.stringify({ email: "saved@example.test", method: "google" }),
        );
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=google-login]")).toBeNull();
      if (!remembered) await continueWithEmail(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-input[name=password]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=passkey-login]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=google-login]")).toBeNull();
    },
  );

  it("opens permission sign-in empty and preserves the saved account through Change and Google", async () => {
    const saved = JSON.stringify({ email: "saved@example.test", method: "password" });
    localStorage.setItem("waitron-login-preference", saved);
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi(),
      navigate,
      continuation: true,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=email]")?.value).toBe("");
    await continueWithEmail(el);
    root.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await flush(el);
    expect.soft(localStorage.getItem("waitron-login-preference")).toBe(saved);
    root.querySelector<HTMLElement>("[data-test=google-login]")!.click();
    await flush(el);
    expect(navigate).toHaveBeenCalledWith("https://accounts.google.test/login");
    expect(localStorage.getItem("waitron-login-preference")).toBe(saved);
  });

  it("fills the permission window even for a wide heading", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi(),
      continuation: true,
    });
    el.style.width = "532px";
    expect(el.shadowRoot!.querySelector<HTMLElement>(".screen")!.offsetWidth).toBe(el.offsetWidth);
  });

  it("restores a remembered Google method without redirecting until clicked", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "saved@example.test", method: "google" }),
    );
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    await flush(el);
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t("login.google_heading"));
    expect(navigate).not.toHaveBeenCalled();
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=secondary][data-test=use-password]"),
    ).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=google-login]")!.click();
    await flush(el);
    expect(navigate).toHaveBeenCalledWith("https://accounts.google.test/login");
    expect(JSON.parse(sessionStorage.getItem("waitron-google-login-preference")!)).toEqual({
      expiresAt: expect.any(Number),
      rememberedEmail: "saved@example.test",
    });
  });

  it("binds a returning account's remembered consent to that email", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "saved@example.test", method: "passkey" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    expect((loggedIn.mock.calls[0]![0] as CustomEvent).detail).toEqual({
      personId: "p9",
      loginMethod: "passkey",
      rememberEmail: true,
      rememberedEmail: "saved@example.test",
    });
  });

  it.each([
    new DOMException("Cancelled", "NotAllowedError"),
    { code: "passkey.verification_failed" },
  ])("keeps the passkey offer skippable after registration fails (%j)", async (error) => {
    const { el } = await mountPasskeyOffer({
      passkeyRegisterOptions: vi.fn().mockRejectedValue(error),
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=skip-passkey]")!
        .disabled,
    ).toBe(false);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      error instanceof DOMException ? null : "passkey.verification_failed",
    );
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(loggedIn).toHaveBeenCalledTimes(1);
  });

  it("shows the already-registered message and keeps the offer open when the device holds a passkey", async () => {
    const { el, api } = await mountPasskeyOffer(passkeyRegistrationStubs());
    expect(el.shadowRoot!.querySelector(".login-context + p")).toBeNull();
    // The library wraps this in a WebAuthnError whose `.code` must not reach codeOf, or the generic
    // banner shows instead of this message.
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("already registered", "InvalidStateError"),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.passkeyRegisterVerify).not.toHaveBeenCalled();
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "passkey.already_registered",
    );
    expect(await bottomOf(el)).toBe(codeMessage("passkey.already_registered"));
    expect(el.shadowRoot!.querySelector("[data-test=skip-passkey]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
  });

  it("requests an authenticator code when registration reauthentication requires it", async () => {
    const { el, api } = await mountPasskeyOffer({
      ...passkeyRegistrationStubs(),
      confirmFreshSignIn: vi
        .fn()
        .mockRejectedValueOnce({ code: "totp.invalid" })
        .mockResolvedValue(undefined),
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=one-time-code]")).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.confirmFreshSignIn).toHaveBeenCalledTimes(1);
    expect(api.passkeyRegisterOptions).not.toHaveBeenCalled();
    input(el, "one-time-code", "654321");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.confirmFreshSignIn).toHaveBeenLastCalledWith({
      method: "password",
      password: "new password",
      totp: "654321",
    });
    expect(api.passkeyRegisterOptions).toHaveBeenLastCalledWith({
      totp: "654321",
    });
  });

  it("keeps the account fixed while password authentication is pending", async () => {
    let finish!: (value: { personId: string }) => void;
    const api = stubApi({
      login: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    input(el, "password", "password");
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await el.updateComplete;
    const change = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=change-account]",
    )!;
    expect(change.disabled).toBe(true);
    change.click();
    expect((el as unknown as { email: string }).email).toBe("owner@x.com");
    finish({ personId: "old-account" });
    await flush(el);
    expect(loggedIn).toHaveBeenCalledTimes(1);
  });

  it("offers a passkey after activation through the shared confirmation", async () => {
    const api = stubApi({
      passkeyRegisterOptions: vi.fn().mockResolvedValue({
        challengeHandle: "register",
        options: {
          challenge: "AQID",
          rp: { name: "Waitron", id: "localhost" },
          user: { id: "BAUG", name: "new@example.test", displayName: "New" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        },
      }),
      passkeyRegisterVerify: vi.fn().mockResolvedValue({ credentialId: "new-key" }),
    });
    vi.spyOn(navigator.credentials, "create").mockResolvedValue({
      id: "new-key",
      rawId: new Uint8Array([1]).buffer,
      type: "public-key",
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: new Uint8Array([2]).buffer,
        attestationObject: new Uint8Array([3]).buffer,
        getTransports: () => ["internal"],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openTemporaryPassword(el, "new@example.test", "invitation");
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    input(el, "new-password", "a replacement password");
    input(el, "new-pin", "4321");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reset-password]")!.click();
    await flush(el);
    expect(loggedIn).not.toHaveBeenCalled();
    expect(navigator.credentials.create).not.toHaveBeenCalled();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.confirmFreshSignIn).toHaveBeenCalledWith({
      method: "password",
      password: "a replacement password",
    });
    expect(api.passkeyRegisterOptions).toHaveBeenCalledWith({});
    expect(api.passkeyRegisterVerify).toHaveBeenCalledWith({
      challengeHandle: "register",
      response: expect.objectContaining({ id: "new-key" }),
    });
    expect(loggedIn).toHaveBeenCalledTimes(1);
    expect((el as unknown as { password: string }).password).toBe("");
  });

  it("offers passkey setup after reset only once password and second factor succeed", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await saveResetPassword(el, "new@example.test", "replacement password");
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).toBeNull();
    vi.mocked(api.login).mockRejectedValueOnce({ code: "totp.required" });
    input(el, "password", "replacement password");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).toBeNull();
    input(el, "one-time-code", "123456");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit-factor]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
    expect(api.login).toHaveBeenLastCalledWith({
      email: "new@example.test",
      password: "replacement password",
      totp: "123456",
    });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(loggedIn).toHaveBeenCalledTimes(1);
    expect((el as unknown as { password: string }).password).toBe("");
  });

  it("always heads email entry and opens password without a device prompt", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t("login.heading"));
    expect(el.shadowRoot!.querySelectorAll("[data-test=remember-email]")).toHaveLength(1);
    await continueWithEmail(el);
    await flush(el);
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t("login.password_heading"));
    expect(el.shadowRoot!.querySelector("[data-test=remember-email]")).toBeNull();
    expect(
      el
        .shadowRoot!.querySelector("wt-input[name=password]")
        ?.nextElementSibling?.matches(".field-link:has(a[data-test=reset-by-email])"),
    ).toBe(true);
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=secondary][data-test=passkey-login]"),
    ).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=secondary][data-test=google-login]"),
    ).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=use-invitation-code]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=back]")).toBeNull();
  });

  it("change account clears persistent identity and method across a remount", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "saved@example.test", method: "password" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
    const { el: refreshed } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi(),
    });
    expect(
      refreshed.shadowRoot!.querySelector("wt-input[name=email]")?.getAttribute("value"),
    ).not.toBe("saved@example.test");
    expect((refreshed as unknown as { email: string }).email).toBe("");
  });

  it("centres the login form in a wider, width-bounded container", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    const screen = el.shadowRoot!.querySelector<HTMLElement>(".screen");

    expect(getComputedStyle(el).display).toBe("block");
    expect(screen).not.toBeNull();
    expect(getComputedStyle(screen!).maxWidth).toBe("480px");
    expect(getComputedStyle(screen!).marginInlineStart).toBe(
      getComputedStyle(screen!).marginInlineEnd,
    );
  });

  it("submits the typed email + password", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;
    const loggedIn = new Promise<{ personId: string }>((resolve) =>
      el.addEventListener("logged-in", (e) => resolve((e as CustomEvent).detail)),
    );
    await openPassword(el);
    (el as unknown as { password: string }).password = "correct horse";
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    expect(await loggedIn).toEqual({
      personId: "p1",
      accountSetup: false,
      loginMethod: "password",
      rememberEmail: false,
    });
    expect(api.login).toHaveBeenCalledWith({
      email: "owner@x.com",
      password: "correct horse",
    });
  });

  it("asks for an authenticator only after the password has verified", async () => {
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockResolvedValueOnce({ personId: "p1" });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ login }),
    });
    await openPassword(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=one-time-code]")).toBeNull();
    (el as unknown as { password: string }).password = "correct horse";
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);

    const factor = el.shadowRoot!.querySelector("wt-input[name=one-time-code]");
    expect(factor).not.toBeNull();
    expect((el as unknown as { errorKey: string | null }).errorKey).toBeNull();
    factor!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "123456" } }));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit-factor]")!.click();
    await flush(el);
    expect(login).toHaveBeenNthCalledWith(1, {
      email: "owner@x.com",
      password: "correct horse",
    });
    expect(login).toHaveBeenNthCalledWith(2, {
      email: "owner@x.com",
      password: "correct horse",
      totp: "123456",
    });
  });

  it("explains a missing password above the action when only the code is visible", async () => {
    const reply = deferred<never>();
    const login = vi.fn(() => reply.promise);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ login }),
    });
    await openPassword(el);
    input(el, "password", "correct horse");
    click(el, "submit");
    await vi.waitFor(() => expect(login).toHaveBeenCalledOnce());
    input(el, "password", "");
    reply.reject({ code: "totp.required" });
    await flush(el);
    input(el, "one-time-code", "123456");
    click(el, "submit-factor");
    await flush(el);
    expect(login).toHaveBeenCalledOnce();
    expect(field(el, "password")).toBeNull();
    expect(await bottomOf(el)).toBe(t("form.password_required"));
    click(el, "back-to-password");
    await flush(el);
    expect(field(el, "password").value).toBe("");
  });

  it("marks an empty authenticator submission without repeating the password check", async () => {
    const login = vi.fn().mockRejectedValueOnce({ code: "totp.required" });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ login }),
    });
    await openPassword(el);
    (el as unknown as { password: string }).password = "correct horse";
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit-factor]")!.click();
    await el.updateComplete;

    expect(login).toHaveBeenCalledTimes(1);
    const factor = el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(
      "wt-input[name=one-time-code]",
    )!;
    expect(factor.error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe("");
  });

  it("starts conditional passkey autofill on the first email screen", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(new Promise(() => undefined));
    const api = stubApi();
    await mountWidget<LoginScreen>("dashboard-login-screen", { api });

    await vi.waitFor(() =>
      expect(navigator.credentials.get).toHaveBeenCalledWith({
        publicKey: {
          challenge: new Uint8Array([1, 2, 3]).buffer,
          allowCredentials: [],
        },
        mediation: "conditional",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(api.passkeyAuthOptions).toHaveBeenCalledTimes(1);
  });

  it("prepares no way to sign in until the shell has checked for a session", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(new Promise(() => undefined));
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api,
      checkingSession: true,
    });
    await flush(el);
    await flush(el);
    expect(api.getGoogleConfig).not.toHaveBeenCalled();
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();

    el.checkingSession = false;
    await flush(el);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());
    expect(api.getGoogleConfig).toHaveBeenCalledOnce();
    expect(api.passkeyAuthOptions).toHaveBeenCalledOnce();
  });

  it("starts no passkey autofill after the check for a form already past the email", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api,
      checkingSession: true,
    });
    await openPasskey(el);
    el.checkingSession = false;
    await flush(el);
    await vi.waitFor(() => expect(api.getGoogleConfig).toHaveBeenCalledOnce());
    await flush(el);
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
  });

  it("prepares no way to sign in after the check when the box turns out to have been reset", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api,
      checkingSession: true,
    });
    el.noticeCode = "node.reset";
    el.checkingSession = false;
    await flush(el);
    await flush(el);
    expect(api.getGoogleConfig).not.toHaveBeenCalled();
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
  });

  it("cancels a pending conditional ceremony before submitting a password", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(new Promise(() => undefined));
    const cancelCeremony = vi
      .spyOn(WebAuthnAbortService, "cancelCeremony")
      .mockImplementation(() => undefined);
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
    Object.assign(el as unknown as Record<string, string>, {
      email: "owner@example.com",
      password: "correct horse",
      step: "password",
    });
    await el.updateComplete;

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);

    expect(cancelCeremony).toHaveBeenCalled();
    expect(api.login).toHaveBeenCalledWith({
      email: "owner@example.com",
      password: "correct horse",
    });
  });

  it("opens password alternatives without an error when the explicit passkey prompt is cancelled", async () => {
    vi.mocked(navigator.credentials.get).mockRejectedValueOnce(
      new DOMException("Cancelled", "NotAllowedError"),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    (el as unknown as { email: string }).email = "owner@x.com";
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=password]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=passkey-login]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reset-by-email]")).not.toBeNull();
    expect((el as unknown as { errorKey: string | null }).errorKey).toBeNull();
  });

  it("ignores a passkey result that arrives after the login screen is removed", async () => {
    let resolveAuthentication!: (value: PublicKeyCredential) => void;
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAuthentication = resolve;
      }) as never,
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    (el as unknown as { email: string }).email = "owner@x.com";
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    el.remove();

    resolveAuthentication(passkeyCredential("late-credential"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loggedIn).not.toHaveBeenCalled();
  });

  it("opens directly on password for an opted-in account", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "owner@example.com", method: "password" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await flush(el);
    expect(field(el, "password")).not.toBeNull();
    const label = page.getByText(t("login.email"), { exact: true });
    await expect.element(label).toBeInTheDocument();
    expect(label.element().getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect.element(page.getByText("owner@example.com", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("textbox", { name: t("login.email") }))
      .not.toBeInTheDocument();
    expect(navigator.credentials.get).not.toHaveBeenCalled();

    const changeAction = el.shadowRoot!.querySelector("wt-button[data-test=change-account]")!;
    const changeName = t("login.change_email");
    expect(changeAction.shadowRoot!.querySelector("button")!.ariaLabel).toBe(changeName);
    expect(changeAction.textContent?.trim()).toBe(t("action.change"));
    const change = page.getByRole("button", { name: changeName, exact: true });
    await expect.element(change).toBeVisible();
    await change.click();

    await flush(el);
    const email = field(el, "email").shadowRoot!;
    const control = email.querySelector("input")!;
    expect(control.value).toBe("");
    expect(email.activeElement).toBe(control);
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
    expect(sessionStorage.getItem("waitron-login-preference")).toBeNull();
  });

  it("focuses the password field for a remembered password account", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "owner@example.com", method: "password" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await flush(el);
    const field =
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=password]")!;
    expect(field.shadowRoot!.activeElement).toBe(field.shadowRoot!.querySelector("input"));
  });

  it("can forget an opted-in account from the returning login", async () => {
    const saved = JSON.stringify({ email: "owner@example.com", method: "passkey" });
    sessionStorage.setItem("waitron-login-preference", saved);
    localStorage.setItem("waitron-login-preference", saved);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    expect(el.shadowRoot!.querySelector("[data-test=remember-email]")).toBeNull();
    expect(navigator.credentials.get).not.toHaveBeenCalled();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;
    expect(sessionStorage.getItem("waitron-login-preference")).toBeNull();
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-input[name=email]")).not.toBeNull();
  });

  it("keeps the opt-in only for the current attempt until authentication", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    const remember = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=remember-email]")!;
    remember.checked = true;
    remember.dispatchEvent(new Event("change"));
    await continueWithEmail(el);
    expect((el as unknown as { rememberEmail: boolean }).rememberEmail).toBe(true);
    expect(sessionStorage.getItem("waitron-login-preference")).toBeNull();
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=remember-email]")!.checked,
    ).toBe(false);
  });

  it("finishes password recovery at login without creating a session", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const events: Event[] = [];
    el.addEventListener("logged-in", (event) => events.push(event));
    await saveResetPassword(el, "new@example.test", "a replacement password");
    expect(api.completePasswordResetByCode).toHaveBeenCalledWith({
      email: "new@example.test",
      code: "012345",
      password: "a replacement password",
    });
    expect(events).toHaveLength(0);
    expect(el.shadowRoot!.textContent).toContain(codeMessage("password.reset_complete"));
    expect(el.shadowRoot!.querySelector("[data-test=login-context]")?.textContent).toBe(
      "new@example.test",
    );
    expect(field(el, "password").value).toBe("");
  });

  it("asks for email first, then offers password and passkey for every account", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    expect(el.shadowRoot!.querySelectorAll("wt-input")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-test=passkey-login]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=submit]")).toBeNull();
    await continueWithEmail(el);
    expect(el.shadowRoot!.querySelectorAll<WtInput>("wt-input:not([readonly])")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-test=passkey-login]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=try-another-way]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=submit]")).not.toBeNull();
    expect(api.login).not.toHaveBeenCalled();
  });

  it("reveals and hides the password without losing its value", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPassword(el);
    const field = el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!;
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "secret words" } }));
    await el.updateComplete;

    const toggle = field.shadowRoot!.querySelector<HTMLElement>("wt-button")!;
    expect(toggle.closest("slot")?.name).toBe("end");
    expect(toggle.ariaLabel).toBe(t("login.show_password"));
    expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.type).toBe("password");

    toggle.click();
    await field.updateComplete;
    expect(toggle.ariaLabel).toBe(t("login.hide_password"));
    expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.type).toBe("text");
    expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.value).toBe("secret words");

    toggle.click();
    await field.updateComplete;
    expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.type).toBe("password");
  });

  it("uses password-manager names, autocomplete purposes, and required fields", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    let input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    expect({
      name: input.name,
      autocomplete: input.autocomplete,
      required: input.required,
    }).toEqual({
      name: "email",
      autocomplete: "username webauthn",
      required: true,
    });

    await openPassword(el);
    input = el
      .shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!
      .shadowRoot!.querySelector("input")!;
    expect({
      name: input.name,
      autocomplete: input.autocomplete,
      required: input.required,
    }).toEqual({
      name: "password",
      autocomplete: "current-password",
      required: true,
    });
  });

  it("marks a missing email and explains a malformed one", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    const field = el.shadowRoot!.querySelector("wt-input") as HTMLElement & { error: string };
    const go = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=continue]",
    )!;
    expect(go.disabled).toBe(false);
    expect(field.error).toBe("");
    expect(await bottomOf(el)).toBe("");
    go.click();
    await el.updateComplete;
    expect(field.error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe("");

    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "not-an-email" } }));
    go.click();
    await el.updateComplete;
    expect(field.error).toBe(codeMessage("person.email_invalid"));
    expect(el.shadowRoot!.querySelector("[data-test=submit]")).toBeNull();
  });

  it("makes each step's own way in its one primary button, Google's its Google button, and offers the others as buttons", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=primary]")?.getAttribute("data-test"),
    ).toBe("continue");
    await continueWithEmail(el);
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=primary]")?.getAttribute("data-test"),
    ).toBe("submit");
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-button[variant=secondary]")].map((b) =>
        b.getAttribute("data-test"),
      ),
    ).toEqual(["passkey-login", "google-login"]);
    await openPasskey(el);
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=primary]")?.getAttribute("data-test"),
    ).toBe("passkey-login");
    expect(
      el.shadowRoot!.querySelector("wt-button[variant=secondary][data-test=use-password]"),
    ).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-input[name=password]")).not.toBeNull();
    await openGoogle(el);
    expect(el.shadowRoot!.querySelector(".login-context + p")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[variant=primary]")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-button.own-way")].map((b) =>
        b.getAttribute("data-test"),
      ),
    ).toEqual(["google-login"]);
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-button[variant=secondary]:not(.own-way)")].map((b) =>
        b.getAttribute("data-test"),
      ),
    ).toEqual(["use-password", "passkey-login"]);
  });

  it("groups account-setup credentials and lets each secret be revealed", async () => {
    const { el } = await mountValidatedInvitation();
    await el.updateComplete;
    const fields = [...el.shadowRoot!.querySelectorAll<WtInput>("wt-input:not([readonly])")];
    const inputs = fields.map((field) => {
      const input = field.shadowRoot!.querySelector("input")!;
      return { name: input.name, autocomplete: input.autocomplete, required: input.required };
    });
    expect(inputs).toEqual([
      { name: "new-password", autocomplete: "new-password", required: true },
      { name: "new-pin", autocomplete: "off", required: true },
    ]);

    const labels = [
      ["account.show_new_password", "account.hide_new_password"],
      ["account.show_new_pin", "account.hide_new_pin"],
    ] as const;
    for (const [index, field] of fields.entries()) {
      const toggle = field.shadowRoot!.querySelector<HTMLElement>("wt-button")!;
      expect(toggle.ariaLabel).toBe(t(labels[index]![0]));
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: `secret-${index}` } }));
      await el.updateComplete;
      await field.updateComplete;
      toggle.click();
      await field.updateComplete;
      expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.type).toBe("text");
      expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.value).toBe(
        `secret-${index}`,
      );
      expect(toggle.ariaLabel).toBe(t(labels[index]![1]));
      for (const [otherIndex, other] of fields.entries()) {
        if (otherIndex !== index) {
          expect(other.shadowRoot!.querySelector<HTMLInputElement>("input")!.type).toBe("password");
        }
      }
      toggle.click();
      await field.updateComplete;
    }

    const username = el.shadowRoot!.querySelector<HTMLInputElement>("[data-autofill-username]")!;
    expect(username.name).toBe("email");
    expect(username.autocomplete).toBe("username");
    expect(username.value).toBe("new@example.test");
  });

  it("submits account setup with Enter from every field", async () => {
    const { el } = await mountValidatedInvitation();
    await flush(el);
    const submit = el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reset-password]")!;
    const click = vi.spyOn(submit, "click").mockImplementation(() => undefined);
    const fields = [...el.shadowRoot!.querySelectorAll<WtInput>("wt-input:not([readonly])")];
    expect(fields).toHaveLength(2);
    for (const field of fields) {
      const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
      input.focus();
      await userEvent.keyboard("{Enter}");
    }
    expect(click).toHaveBeenCalledTimes(fields.length);
  });

  it("clears login secrets when changing accounts", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPassword(el, "new@example.test");
    Object.assign(el as unknown as Record<string, string>, {
      password: "old login password",
      secondFactor: "old recovery code",
      pin: "1234",
    });
    await el.updateComplete;

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;

    expect([...el.shadowRoot!.querySelectorAll("wt-input")].map((field) => field.value)).toEqual([
      "",
    ]);
  });

  it("marks a missing PIN without asking for confirmation", async () => {
    const { el } = await mountValidatedInvitation();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reset-password]")!.click();
    await el.updateComplete;

    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=new-pin]")!.error,
    ).toBe(EMPTY_REQUIRED);
    expect(field(el, "new-password").error).toBe(EMPTY_REQUIRED);
    expect(el.shadowRoot!.querySelector("wt-input[name=confirm-pin]")).toBeNull();
    expect(await bottomOf(el)).toBe("");
  });

  it("does not fetch the roster on connect", async () => {
    const api = stubApi();
    await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    expect(api.getStaffRoster).not.toHaveBeenCalled();
  });

  it.each(["es-ES", "eu-ES"])("shows the login refusal in %s", async (locale) => {
    setLocale(locale);
    const api = stubApi({ login: vi.fn().mockRejectedValue({ code: "password.invalid" }) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;
    await openPassword(el);
    (el as unknown as { password: string }).password = "wrong";
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("password.invalid");
    const message = await bottomOf(el);
    expect(message).toContain(catalogues[locale]?.["login.failed"]);
    expect(message).not.toContain("password.invalid");
    expect(
      el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>("wt-input[name=password]")!.error,
    ).toBe("");
  });

  it("draws the refusal as the shared line, 16 px under the field and 12 px above the button", async () => {
    const api = stubApi({ login: vi.fn().mockRejectedValue({ code: "password.invalid" }) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;
    await openPassword(el);
    (el as unknown as { password: string }).password = "wrong";
    await el.updateComplete;
    const submit = el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!;
    submit.click();
    await flush(el);
    const line = (await bottomMessageOf(el))!;
    expect(line.nextElementSibling).toBe(submit);
    const box = line.getBoundingClientRect();
    expect(submit.getBoundingClientRect().top - box.bottom).toBe(12);
    expect(box.top - line.previousElementSibling!.getBoundingClientRect().bottom).toBe(16);
  });

  it("reads the email first, then the password chosen as another way", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;

    const email = el.shadowRoot!.querySelector("wt-input")!;
    email.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "owner@x.com" } }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    await el.updateComplete;
    const password = el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!;
    password.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "hunter2" } }));
    await el.updateComplete;

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await new Promise((r) => setTimeout(r));
    expect(api.login).toHaveBeenCalledWith({
      email: "owner@x.com",
      password: "hunter2",
    });
  });

  it.each(["wrong", ""])(
    "clears password errors when cancelling a rejected submission (%j)",
    async (password) => {
      const api = stubApi({ login: vi.fn().mockRejectedValue({ code: "password.invalid" }) });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await openPassword(el);
      el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: password } }),
      );
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
      await flush(el);
      const errors = () => bottomOf(el);
      expect(await errors()).toBe(password ? t("login.failed") : "");
      expect(el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!.error).toBe(
        password ? "" : EMPTY_REQUIRED,
      );

      el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
      await el.updateComplete;
      expect(await errors()).toBe("");
      expect(el.shadowRoot!.querySelector("wt-input")!.name).toBe("email");
      expect(el.shadowRoot!.querySelector("wt-input")!.value).toBe("");
      await openPassword(el);
      expect(await errors()).toBe("");
      expect(el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!.error).toBe("");
      expect(el.shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!.value).toBe("");
    },
  );

  it("falls back to server.internal when the rejection carries no code", async () => {
    const api = stubApi({ login: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;
    await openPassword(el);
    (el as unknown as { password: string }).password = "wrong";
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
  });

  it("offers the password as an alternative to the preferred passkey, and the reset email from there", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPasskey(el, "bea@x.com");

    expect(el.shadowRoot!.querySelector("[data-test=forgot-password]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=passkey-login]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=use-password]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reset-by-email]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=change-account]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=login-context]")?.textContent).toBe(
      "bea@x.com",
    );

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!.click();
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledWith("bea@x.com");
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).not.toBeNull();
  });

  it("offers configured Google login without asking Google for an email", async () => {
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    await flush(el);
    await openPasskey(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=google-login]")!.click();
    await flush(el);
    expect(api.beginGoogleLogin).toHaveBeenCalledWith();
    expect(navigate).toHaveBeenCalledWith("https://accounts.google.test/login");
  });

  it("puts an email address holding a replacement pattern into the confirmation as written", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    setLocale("en-GB");
    await openPassword(el, "b$&@x.com");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")!.textContent!.trim()).toBe(
      "If there’s a Waitron account for b$&@x.com, we’ll send a temporary password.",
    );
  });

  it("keeps the resend row below Log in at the bottom of a landscape phone", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(844, 390);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    el.style.marginTop = "100px";
    await openPassword(el, "bea@x.com");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!.click();
    await flush(el);
    const login = el.shadowRoot!.querySelector("[data-test=submit]")!;
    login.scrollIntoView({ block: "end" });
    const bottom = login.getBoundingClientRect().bottom;
    expect(Math.abs(bottom - window.innerHeight)).toBeLessThan(1);
    const row = el
      .shadowRoot!.querySelector("[data-test=resend-reset]")!
      .closest("wt-form-actions")!;
    expect(row.getBoundingClientRect().top).toBeGreaterThan(bottom);
  });

  it("shows a separate email confirmation and allows resending only after a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPassword(el, "bea@x.com");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!.click();
    await flush(el);
    const notice = el.shadowRoot!.querySelector("[data-test=reset-sent]")!;
    expect(notice.textContent).toContain("bea@x.com");
    expect(field(el, "password")).not.toBeNull();
    expect(
      notice.compareDocumentPosition(field(el, "password")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(el.shadowRoot!.querySelector("wt-input[name=reset-code]")).toBeNull();
    const resend = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-test=resend-reset]",
      )!;
    const login = el.shadowRoot!.querySelector("[data-test=submit]")!;
    expect(resend().closest("wt-form-actions")!.getBoundingClientRect().top).toBeGreaterThan(
      login.getBoundingClientRect().bottom,
    );
    expect(resend().disabled).toBe(true);
    expect(resend().textContent).toContain("60");
    resend().click();
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(resend().disabled).toBe(true);
    expect(resend().textContent).toContain("1");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-account]")!.click();
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(500);
    await openPassword(el, "bea@x.com");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!.click();
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(resend().disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(resend().disabled).toBe(false);
    resend().click();
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledTimes(2);
    expect(resend().textContent).toContain("60");
    expect(resend().disabled).toBe(true);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([false, true])(
    "requires new credentials for an invitation (permission dialog: %s)",
    async (continuation) => {
      const completeInvitationByCode = vi
        .fn()
        .mockResolvedValue({ personId: "p1", authenticated: true });
      const api = stubApi({ completeInvitationByCode });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api,
        continuation,
      });
      const loggedIn = vi.fn();
      el.addEventListener("logged-in", loggedIn);
      expect(el.shadowRoot!.querySelector("[data-test=have-code]")).toBeNull();
      await openTemporaryPassword(el, "new@example.test", "invitation");
      expect(api.login).toHaveBeenCalledExactlyOnceWith({
        email: "new@example.test",
        password: "012345",
      });
      expect(loggedIn).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("[data-test=use-password-reset-code]")).toBeNull();
      expect(field(el, "new-password").value).toBe("");
      expect(field(el, "new-password").getAttribute("autocomplete")).toBe("new-password");
      input(el, "new-password", "a secure new password");
      input(el, "new-pin", "12");
      pressEnter(el, "new-pin");
      await flush(el);
      expect(field(el, "new-pin").shadowRoot!.querySelector("[data-error]")?.textContent).toMatch(
        /\.$/,
      );
      expect(completeInvitationByCode).not.toHaveBeenCalled();

      input(el, "new-pin", "4321");
      await el.updateComplete;
      pressEnter(el, "new-pin");
      await flush(el);
      expect(completeInvitationByCode).toHaveBeenCalledExactlyOnceWith({
        email: "new@example.test",
        code: "012345",
        password: "a secure new password",
        pin: "4321",
      });
      expect(loggedIn).toHaveBeenCalledTimes(continuation ? 1 : 0);
      expect(el.shadowRoot!.querySelector("[data-test=skip-passkey]") !== null).toBe(!continuation);
      expect(api.requestPasswordReset).not.toHaveBeenCalled();
    },
  );

  it("keeps the submitted temporary password if the Password field is edited while checking", async () => {
    const check = deferred<{ changeRequired: "password_reset" }>();
    const api = stubApi({ login: vi.fn().mockReturnValueOnce(check.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPassword(el, "bea@x.com");
    input(el, "password", "012345");
    click(el, "submit");
    input(el, "password", "654321");
    check.resolve({ changeRequired: "password_reset" });
    await flush(el);
    input(el, "new-password", "a replacement password");
    input(el, "repeat-password", "a replacement password");
    click(el, "save-reset-password");
    await flush(el);
    expect(api.completePasswordResetByCode).toHaveBeenCalledExactlyOnceWith({
      email: "bea@x.com",
      code: "012345",
      password: "a replacement password",
    });
  });

  it("checks the repeated password before asking the box to spend the temporary password", async () => {
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openTemporaryPassword(el, "bea@x.com");
    input(el, "new-password", "a replacement password");
    input(el, "repeat-password", "a different password");
    pressEnter(el, "repeat-password");
    await flush(el);
    expect(field(el, "repeat-password").error).toBe(t("account.password_mismatch"));
    expect(api.completePasswordResetByCode).not.toHaveBeenCalled();

    input(el, "repeat-password", "a replacement password");
    await el.updateComplete;
    pressEnter(el, "repeat-password");
    await flush(el);
    expect(api.completePasswordResetByCode).toHaveBeenCalledExactlyOnceWith({
      email: "bea@x.com",
      code: "012345",
      password: "a replacement password",
    });
    expect(field(el, "password").value).toBe("");
    expect(el.shadowRoot!.querySelector("wt-input[name=repeat-password]")).toBeNull();
  });

  it("opens a hidden password field from the alternative choices", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPasskey(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!.click();
    await el.updateComplete;

    expect(el.shadowRoot!.querySelector("[data-test=submit]")).not.toBeNull();
    expect(
      el
        .shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!.type,
    ).toBe("password");
    const username = el.shadowRoot!.querySelector<HTMLInputElement>("[data-autofill-username]")!;
    expect(username.name).toBe("email");
    expect(username.autocomplete).toBe("username");
    expect(username.value).toBe("owner@x.com");
  });

  it("reports the completed invitation sign-in after the passkey offer is skipped", async () => {
    const { el, api } = await mountValidatedInvitation();
    (el as unknown as { password: string }).password = "a replacement password";
    (el as unknown as { pin: string }).pin = "4321";
    await el.updateComplete;
    const loggedIn = new Promise<{ personId: string }>((resolve) =>
      el.addEventListener("logged-in", (e) => resolve((e as CustomEvent).detail)),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reset-password]")!.click();
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    expect(await loggedIn).toEqual({
      personId: "p1",
      accountSetup: true,
      loginMethod: "password",
      rememberEmail: false,
    });
    expect(api.completeInvitationByCode).toHaveBeenCalledWith({
      email: "new@example.test",
      code: "012345",
      password: "a replacement password",
      pin: "4321",
    });
  });

  it("runs the passkey ceremony and logs in the returned person", async () => {
    const warn = vi.spyOn(console, "warn");
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    const loggedIn = new Promise<{ personId: string }>((resolve) =>
      el.addEventListener("logged-in", (e) => resolve((e as CustomEvent).detail)),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    expect((await loggedIn).personId).toBe("p9");
    // The library warns if optionsJSON is omitted and its deprecated call shape is used.
    expect(warn).not.toHaveBeenCalled();
    expect(navigator.credentials.get).toHaveBeenCalledExactlyOnceWith({
      publicKey: { challenge: new Uint8Array([1, 2, 3]).buffer, allowCredentials: undefined },
      signal: expect.any(AbortSignal),
    });
    expect(api.passkeyAuthVerify).toHaveBeenCalledWith({
      challengeHandle: "h1",
      response: {
        id: "cred-abc",
        rawId: "AQ",
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: {
          clientDataJSON: "Ag",
          authenticatorData: "Aw",
          signature: "BA",
          userHandle: "BQ",
        },
      },
    });
  });

  it("shows the thrown code as errorKey when a passkey step is rejected (and never rejects)", async () => {
    const api = stubApi({
      passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "passkey.challenge_expired",
    );
  });

  it("leaves the spacing token between the account and a refused passkey sign-in's message", async () => {
    const api = stubApi({
      passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    el.style.setProperty("--wt-space-4", "23px");
    const account = el.shadowRoot!.querySelector(".login-context")!;
    const message = (await bottomMessageOf(el))!;
    expect(account.nextElementSibling).toBe(message);
    expect(
      message.getBoundingClientRect().top - account.getBoundingClientRect().bottom,
    ).toBeCloseTo(23, 0);
  });

  it.each(["en-GB", "eu-ES"])(
    "names the box's own address in %s, as a link, when the browser refuses a passkey for this page's address",
    async (locale) => {
      setLocale(locale);
      const api = stubApi({
        passkeyAuthOptions: vi.fn().mockResolvedValue({
          challengeHandle: "h1",
          options: { challenge: "AQID", rpId: "waitron.local" },
          origin: "https://waitron.local",
        }),
      });
      vi.mocked(navigator.credentials.get).mockRejectedValueOnce(
        new DOMException("x", "SecurityError"),
      );
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await continueWithEmail(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
      await vi.waitFor(async () =>
        expect((await bottomMessageOf(el))?.textContent?.trim()).toBe(
          codeMessage("passkey.wrong_address", undefined, { address: "https://waitron.local" }),
        ),
      );
      if (locale === "eu-ES")
        expect((await bottomMessageOf(el))?.textContent).toContain("sarbide-gakoak");
      const link = (await bottomMessageOf(el))!.querySelector("a");
      expect(link?.getAttribute("href")).toBe("https://waitron.local");
      expect(link?.textContent).toBe("https://waitron.local");
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
    },
  );

  it("still says the passkey could not be verified when the browser refuses it at the passkey's own address", async () => {
    const api = stubApi({
      passkeyAuthOptions: vi.fn().mockResolvedValue({
        challengeHandle: "h1",
        options: { challenge: "AQID", rpId: location.hostname },
        origin: location.origin,
      }),
    });
    vi.mocked(navigator.credentials.get).mockRejectedValueOnce(
      new DOMException("x", "SecurityError"),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
    );
    expect((await bottomMessageOf(el))!.querySelector("a")).toBeNull();
  });

  it("names the box's own address when the passkey offer's Add is refused for this page's address", async () => {
    const stubs = passkeyRegistrationStubs() as {
      passkeyRegisterOptions: ReturnType<typeof vi.fn>;
    };
    stubs.passkeyRegisterOptions.mockResolvedValue({
      challengeHandle: "register",
      options: {
        challenge: "AQID",
        rp: { name: "Waitron", id: "waitron.local" },
        user: { id: "BAUG", name: "clinton@example.com", displayName: "Clinton" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      },
      origin: "https://waitron.local",
    });
    const { el, api } = await mountPasskeyOffer(stubs as unknown as Partial<DashboardApi>);
    vi.mocked(navigator.credentials.create).mockRejectedValueOnce(
      new DOMException("x", "SecurityError"),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.passkeyRegisterVerify).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe(
      codeMessage("passkey.wrong_address", undefined, { address: "https://waitron.local" }),
    );
    const link = (await bottomMessageOf(el))!.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://waitron.local");
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
  });

  it("falls back to passkey.verification_failed when a rejected passkey step carries no code", async () => {
    const api = stubApi({ passkeyAuthOptions: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "passkey.verification_failed",
    );
  });
  it("offers a passkey when the server says to", async () => {
    const { el } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
    });
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
  });

  it("signs straight in when the server says not to", async () => {
    const api = stubApi({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: false }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const events: CustomEvent[] = [];
    el.addEventListener("logged-in", (e) => events.push(e as CustomEvent));
    await flush(el);
    await openPassword(el, "clinton@example.com");
    input(el, "password", "correct horse battery");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).toBeNull();
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toEqual({
      personId: "p1",
      accountSetup: false,
      loginMethod: "password",
      rememberEmail: false,
    });
  });

  it("records the resolution when the offer is skipped, then signs in", async () => {
    const { el, api } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(api.passkeyOfferSeen).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });

  it("records the resolution when a passkey is added from the offer, then signs in", async () => {
    const { el, api } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      ...passkeyRegistrationStubs(),
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    await flush(el);
    expect(api.passkeyRegisterVerify).toHaveBeenCalledTimes(1);
    expect(api.passkeyOfferSeen).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });

  it("records the resolution when the offer is skipped after an invitation", async () => {
    const { el, api } = await mountPasskeyOffer();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(api.passkeyOfferSeen).toHaveBeenCalledTimes(1);
  });

  it("still signs in when recording the skip fails", async () => {
    const { el } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      passkeyOfferSeen: vi.fn().mockRejectedValue(new Error("network")),
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await flush(el);
    expect(events).toHaveLength(1);
    // A session-shaped rejection leaves this screen in front of the person, so it must not stay
    // disabled.
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=submit]")!
        .disabled,
    ).toBe(false);
  });

  it("signs in once when the offer is skipped twice before the first skip lands", async () => {
    const { release, passkeyOfferSeen } = pendingOfferSeen();
    const { el, api } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      passkeyOfferSeen,
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    const skip = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=skip-passkey]",
    )!;
    skip.click();
    await el.updateComplete;
    const disabledWhileSkipping = skip.disabled;
    skip.click();
    release();
    await flush(el);
    expect(api.passkeyOfferSeen).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(disabledWhileSkipping).toBe(true);
  });

  it("signs in once when a passkey is added while a skip is still in flight", async () => {
    const { release, passkeyOfferSeen } = pendingOfferSeen();
    const { el, api } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      passkeyOfferSeen,
      ...passkeyRegistrationStubs(),
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]")!.click();
    release();
    await flush(el);
    expect(api.passkeyRegisterOptions).not.toHaveBeenCalled();
    expect(api.passkeyOfferSeen).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });
});

it("keeps the reset confirmation after a late signed-out reply", async () => {
  const reset = deferred<void>();
  const api = stubApi({ requestPasswordReset: vi.fn().mockReturnValue(reset.promise) });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await continueWithEmail(el);
  click(el, "reset-by-email");
  createSessionSignals().reportError("management_session.required");
  reset.resolve();
  await flush(el);
  expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).not.toBeNull();
});

it.each([
  ["passkey", "login.use_passkey_heading"],
  ["google", "login.google_heading"],
] as const)("keeps remembered %s after a late signed-out reply", async (method, heading) => {
  const email = "saved@example.test";
  localStorage.setItem("waitron-login-preference", JSON.stringify({ email, method }));
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
  createSessionSignals().reportError("management_session.required");
  await flush(el);
  expect(el.shadowRoot!.querySelector("[data-test=login-context]")?.textContent).toBe(email);
  expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t(heading));
});

it("Enter submits current shadow input values once while login is pending", async () => {
  let resolve!: (value: { personId: string; offerPasskey: boolean }) => void;
  const login = vi.fn(
    () =>
      new Promise<{ personId: string; offerPasskey: boolean }>((done) => {
        resolve = done;
      }),
  );
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
    api: stubApi({ login }),
  });
  let input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  input.value = "owner@example.com";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  input.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  input = el
    .shadowRoot!.querySelector<WtInput>("wt-input:not([readonly])")!
    .shadowRoot!.querySelector("input")!;
  input.value = "secret";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  input.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  input.focus();
  await userEvent.keyboard("{Enter}");
  expect(login).toHaveBeenCalledExactlyOnceWith({
    email: "owner@example.com",
    password: "secret",
  });
  resolve({ personId: "p1", offerPasskey: false });
  await flush(el);
});

type WtInput = import("@waitron/ui").WtInput;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const never = () => new Promise<never>(() => undefined);

function field(el: LoginScreen, name: string): WtInput {
  return el.shadowRoot!.querySelector<WtInput>(`wt-input[name=${name}]`)!;
}

/** Presses Enter in a field's native input, the way a keyboard does (the event starts inside the
 * field's own shadow root). */
function pressEnter(el: LoginScreen, name: string): void {
  field(el, name)
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
}

function click(el: LoginScreen, test: string): void {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!.click();
}

async function whileDetached(el: LoginScreen, settle: () => void): Promise<void> {
  const host = el.parentElement!;
  el.remove();
  settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  host.appendChild(el);
  await flush(el);
}

describe("login-screen: Google configuration", () => {
  it("sends the page itself to Google when no navigator is injected", async () => {
    const api = stubApi({
      beginGoogleLogin: vi.fn().mockResolvedValue({ authorizationUrl: "#google-authorization" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await flush(el);
    await openPassword(el);
    click(el, "google-login");
    await flush(el);
    expect(location.hash).toBe("#google-authorization");
  });

  it("opens the password step when a remembered Google sign-in is no longer configured", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "owner@example.com", method: "google" }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }) }),
    });
    await flush(el);
    expect(field(el, "password")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=google-login]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=login-context]")?.textContent).toBe(
      "owner@example.com",
    );
    expect(navigator.credentials.get).not.toHaveBeenCalled();
  });

  it("keeps sign-in usable without Google when its configuration cannot be read", async () => {
    const unhandled = vi.fn();
    window.addEventListener("unhandledrejection", unhandled);
    try {
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi({ getGoogleConfig: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      });
      await flush(el);
      await continueWithEmail(el);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(field(el, "password")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=google-login]")).toBeNull();
      expect(await bottomOf(el)).toBe("");
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("unhandledrejection", unhandled);
    }
  });

  it("ignores a Google configuration that arrives after the screen is removed", async () => {
    const config = deferred<{ configured: boolean; privacyNoticeUrl?: string }>();
    const api = stubApi({
      getGoogleConfig: vi.fn().mockReturnValueOnce(config.promise).mockImplementation(never),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await whileDetached(el, () =>
      config.resolve({ configured: true, privacyNoticeUrl: "https://restaurant.example/privacy" }),
    );
    await continueWithEmail(el);
    expect(el.shadowRoot!.querySelector("[data-test=google-login]")).toBeNull();
    expect(el.shadowRoot!.querySelector("a[target=_blank]")).toBeNull();
  });

  it("keeps a dashboard address across ordinary Google sign-in", async () => {
    const start = location.href;
    const path = "/sales/daily-report/2026-10-12";
    history.replaceState(null, "", path);
    const navigate = vi.fn();
    try {
      localStorage.setItem(
        "waitron-login-preference",
        JSON.stringify({ email: "owner@example.com", method: "google" }),
      );
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi(),
        navigate,
      });
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=google-login]")!.click();
      await expect.poll(() => navigate.mock.calls.length).toBe(1);
      expect(consumePermissionReturn(true)).toBe(path);
    } finally {
      consumePermissionReturn(false);
      history.replaceState(null, "", start);
    }
  });

  it("starts Google sign-in once when its button is pressed twice", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "owner@example.com", method: "google" }),
    );
    const begin = deferred<{ authorizationUrl: string }>();
    const api = stubApi({ beginGoogleLogin: vi.fn().mockReturnValue(begin.promise) });
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    await flush(el);
    const button = el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=google-login]")!;
    button.click();
    button.click();
    begin.resolve({ authorizationUrl: "https://accounts.google.test/login" });
    await flush(el);
    expect(api.beginGoogleLogin).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
  });

  it("does not leave for Google when the answer arrives after the screen is removed", async () => {
    const begin = deferred<{ authorizationUrl: string }>();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ beginGoogleLogin: vi.fn().mockReturnValue(begin.promise) }),
      navigate,
    });
    await flush(el);
    await openPassword(el);
    click(el, "google-login");
    await whileDetached(el, () =>
      begin.resolve({ authorizationUrl: "https://accounts.google.test/login" }),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("explains a refused Google start and stays on the screen", async () => {
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ beginGoogleLogin: vi.fn().mockRejectedValue({ code: "google.invalid" }) }),
      navigate,
    });
    await flush(el);
    await openPassword(el);
    click(el, "google-login");
    await flush(el);
    expect(navigate).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe(codeMessage("google.invalid"));
    expect(field(el, "password")).not.toBeNull();
  });
});

describe("login-screen: remembering the account", () => {
  it("unticking Remember forgets any sign-in shortcut this browser still holds", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    sessionStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "old@example.com", method: "passkey" }),
    );
    sessionStorage.setItem(
      "waitron-google-login-preference",
      JSON.stringify({ expiresAt: Date.now() + 60_000 }),
    );
    const remember = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=remember-email]")!;
    remember.click();
    expect(remember.checked).toBe(true);
    expect(sessionStorage.length).toBe(2);
    remember.click();
    expect(remember.checked).toBe(false);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });
});

describe("login-screen: invitation Save", () => {
  it("explains a new password or PIN that is too short without submitting", async () => {
    const { el, api } = await mountValidatedInvitation();
    input(el, "new-password", "short");
    input(el, "new-pin", "12");
    click(el, "save-reset-password");
    await el.updateComplete;
    expect(api.completeInvitationByCode).not.toHaveBeenCalled();
    expect(field(el, "new-password").error).toBe(codeMessage("password.too_short"));
    expect(field(el, "new-pin").error).toBe(codeMessage("pin.too_short"));
    expect(await bottomOf(el)).toBe("");
  });

  it("completes an account once when Set password is pressed twice", async () => {
    const completion = deferred<{ personId: string; authenticated: boolean }>();
    const { el, api } = await mountValidatedInvitation({
      completeInvitationByCode: vi.fn().mockReturnValue(completion.promise),
    });
    input(el, "new-password", "new password");
    input(el, "new-pin", "4321");
    click(el, "save-reset-password");
    click(el, "save-reset-password");
    completion.resolve({ personId: "p1", authenticated: true });
    await flush(el);
    expect(api.completeInvitationByCode).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
  });

  it("ignores a completed account whose answer arrives after the screen is removed", async () => {
    const completion = deferred<{ personId: string; authenticated: boolean }>();
    const { el } = await mountValidatedInvitation({
      completeInvitationByCode: vi.fn().mockReturnValue(completion.promise),
    });
    input(el, "new-password", "new password");
    input(el, "new-pin", "4321");
    click(el, "save-reset-password");
    await whileDetached(el, () => completion.resolve({ personId: "p1", authenticated: true }));
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).toBeNull();
  });
});

it.each(["password", "factor"])(
  "keeps the %s username hidden and available even with no email",
  async (step) => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    Object.assign(el, { email: "", step });
    await el.updateComplete;
    const username = el.shadowRoot!.querySelector<HTMLInputElement>("[data-autofill-username]")!;
    expect(username).not.toBeNull();
    expect(username.name).toBe("email");
    expect(username.type).toBe("email");
    expect(username.autocomplete).toBe("username");
    expect(username.value).toBe("");
    expect(username.readOnly).toBe(true);
    expect(username.tabIndex).toBe(-1);
    expect(username.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(username).position).toBe("absolute");
    expect(getComputedStyle(username).clipPath).toBe("inset(50%)");
    expect(username.getBoundingClientRect().width).toBeLessThanOrEqual(10);
    expect(username.getBoundingClientRect().height).toBeLessThanOrEqual(10);
  },
);

describe("login-screen: password and second factor", () => {
  it("sends one sign-in when Log in is pressed twice before the first answer", async () => {
    const answer = deferred<{ personId: string }>();
    const api = stubApi({ login: vi.fn().mockReturnValue(answer.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPassword(el);
    input(el, "password", "correct horse");
    click(el, "submit");
    click(el, "submit");
    answer.resolve({ personId: "p1" });
    await flush(el);
    expect(api.login).toHaveBeenCalledTimes(1);
  });

  it("does not sign in when the password answer arrives after the screen is removed", async () => {
    const answer = deferred<{ personId: string }>();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ login: vi.fn().mockReturnValue(answer.promise) }),
    });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    await openPassword(el);
    input(el, "password", "correct horse");
    click(el, "submit");
    await whileDetached(el, () => answer.resolve({ personId: "p1" }));
    expect(events).toHaveLength(0);
  });

  it("turns off autocorrect, the capital first letter and spellcheck on the code step's field", async () => {
    const { el } = await signInWithPassword({
      login: vi.fn().mockRejectedValueOnce({ code: "totp.required" }),
    });
    const code = field(el, "one-time-code");
    await code.updateComplete;
    const input = code.shadowRoot!.querySelector("input")!;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
    ).toEqual(["none", "off", "false"]);
  });

  it("says a refused authenticator code failed the login above the action and keeps the code step", async () => {
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockRejectedValueOnce({ code: "password.invalid" });
    const { el } = await signInWithPassword({ login });
    input(el, "one-time-code", "000000");
    pressEnter(el, "one-time-code");
    await flush(el);
    expect(login).toHaveBeenLastCalledWith({
      email: "clinton@example.com",
      password: "correct horse battery",
      totp: "000000",
    });
    expect(await bottomOf(el)).toBe(t("login.failed"));
    expect(field(el, "one-time-code").error).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=submit-factor]")).not.toBeNull();
  });

  it("goes back from the code step to the password with the typed code forgotten", async () => {
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockResolvedValueOnce({ personId: "p1" });
    const { el } = await signInWithPassword({ login });
    input(el, "one-time-code", "123456");
    click(el, "back-to-password");
    await el.updateComplete;
    expect(field(el, "one-time-code")).toBeNull();
    click(el, "submit");
    await flush(el);
    expect(login).toHaveBeenLastCalledWith({
      email: "clinton@example.com",
      password: "correct horse battery",
    });
  });

  it("keeps the code step and its code while the code's sign-in is pending", async () => {
    const pending = deferred<{ personId: string }>();
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockReturnValueOnce(pending.promise);
    const { el } = await signInWithPassword({ login });
    input(el, "one-time-code", "123456");
    click(el, "submit-factor");
    await el.updateComplete;
    const back = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=back-to-password]",
    )!;
    expect(back.disabled).toBe(true);
    back.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("login.factor_heading"));
    expect(field(el, "one-time-code").value).toBe("123456");
    pending.resolve({ personId: "p1" });
    await flush(el);
  });

  it.each([false, true])("adds a passkey after recovery (blank first: %s)", async (blank) => {
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockResolvedValueOnce({ personId: "p1", offerPasskey: true });
    const { el, api } = await signInWithPassword({ login, ...passkeyRegistrationStubs() });
    const switchLink = () =>
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=switch-factor]")!;
    expect(field(el, "one-time-code").label).toBe(t("login.authenticator_code"));
    expect(switchLink().textContent).toBe(t("login.use_recovery_code"));

    input(el, "one-time-code", "123456");
    switchLink().click();
    await el.updateComplete;
    expect(field(el, "one-time-code").label).toBe(t("login.recovery_code"));
    expect(field(el, "one-time-code").value).toBe("");
    expect(switchLink().textContent).toBe(t("login.use_authenticator_code"));
    switchLink().click();
    await el.updateComplete;
    expect(field(el, "one-time-code").label).toBe(t("login.authenticator_code"));
    switchLink().click();
    await el.updateComplete;

    input(el, "one-time-code", " ABCD-EFGH ");
    pressEnter(el, "one-time-code");
    await flush(el);
    expect(login).toHaveBeenLastCalledWith({
      email: "clinton@example.com",
      password: "correct horse battery",
      recoveryCode: "ABCD-EFGH",
    });

    // A recovery code is spent by the sign-in, so adding a passkey asks for the authenticator.
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
    expect(field(el, "one-time-code").label).toBe(t("login.authenticator_code"));
    expect(field(el, "one-time-code").value).toBe("");
    if (blank) {
      click(el, "setup-passkey");
      await flush(el);
      expect(api.confirmFreshSignIn).not.toHaveBeenCalled();
      expect(field(el, "one-time-code").error).toBe(EMPTY_REQUIRED);
    }
    input(el, "one-time-code", "654321");
    await el.updateComplete;
    pressEnter(el, "one-time-code");
    await flush(el);
    expect(api.confirmFreshSignIn).toHaveBeenCalledWith({
      method: "password",
      password: "correct horse battery",
      totp: "654321",
    });
    expect(api.passkeyRegisterOptions).toHaveBeenCalledWith({
      totp: "654321",
    });
  });
});

describe("login-screen: password reset by email", () => {
  it("sends a reset from the password step, and one resend when Resend is pressed twice", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const resendReply = deferred<void>();
    const api = stubApi({
      requestPasswordReset: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockReturnValue(resendReply.promise),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPassword(el, "bea@x.com");
    click(el, "reset-by-email");
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledExactlyOnceWith("bea@x.com");
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")!.textContent).toContain(
      "bea@x.com",
    );
    // The second address expires between ticks unless the clock restarts.
    await vi.advanceTimersByTimeAsync(500);
    click(el, "change-account");
    await openPassword(el, "other@x.com");
    click(el, "reset-by-email");
    await flush(el);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(el.shadowRoot!.querySelector("[data-test=resend-reset][disabled]")).toBeNull();
    click(el, "resend-reset");
    click(el, "resend-reset");
    resendReply.resolve();
    await flush(el);
    expect(api.requestPasswordReset).toHaveBeenCalledTimes(3);
    expect(api.requestPasswordReset).toHaveBeenLastCalledWith("other@x.com");
    click(el, "change-account");
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { locale: "es-ES", words: es },
    { locale: "ca-ES", words: catalanSignInAndShell },
    { locale: "ca-ES-valencia", words: { ...catalanSignInAndShell, ...valencianSignInAndShell } },
  ])(
    "labels and marks an empty password confirmation without a sentence in $locale",
    async ({ locale, words }) => {
      setLocale(locale);
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
      await openTemporaryPassword(el);
      expect(field(el, "repeat-password").label).toBe(words["login.repeat_password"]);
      const save = el
        .shadowRoot!.querySelector("[data-test=save-reset-password]")
        ?.textContent?.trim();
      expect(save).toBe(words["login.save_password"]);
      if (locale === "ca-ES-valencia")
        expect(save).not.toBe(catalanSignInAndShell["login.save_password"]);
      input(el, "new-password", "a replacement password");
      click(el, "save-reset-password");
      await flush(el);
      expect(field(el, "repeat-password").error).toBe(EMPTY_REQUIRED);
    },
  );

  it("marks the new password and keeps Save available when the temporary password is reused", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({
        completePasswordResetByCode: vi.fn().mockRejectedValue({ code: "password.temporary" }),
      }),
    });
    await saveResetPassword(el, "owner@x.com", "K7MQ-4XPD-9RTW");
    expect(field(el, "new-password").error).toBe("This is the temporary password.");
    expect(field(el, "repeat-password").error).toBe("");
    input(el, "new-password", "another password");
    await flush(el);
    expect(field(el, "new-password").error).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=save-reset-password]")).not.toBeNull();
  });

  it("returns to sign-in if the temporary password expires during the change", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({
        completePasswordResetByCode: vi.fn().mockRejectedValue({ code: "account_action.invalid" }),
      }),
    });
    await openPassword(el);
    click(el, "reset-by-email");
    await flush(el);
    await openTemporaryPassword(el);
    input(el, "new-password", "a replacement password");
    input(el, "repeat-password", "a replacement password");
    click(el, "save-reset-password");
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.failed"));
    expect(field(el, "password").value).toBe("");
    expect(field(el, "password").error).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=resend-reset]")).not.toBeNull();
  });

  it("draws a refusal that keeps the new password form 16 px under the field and 12 px above Save", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({
        completePasswordResetByCode: vi
          .fn()
          .mockRejectedValue({ code: "account_action.rate_limited" }),
      }),
    });
    await openTemporaryPassword(el);
    input(el, "new-password", "a replacement password");
    input(el, "repeat-password", "a replacement password");
    click(el, "save-reset-password");
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("account_action.rate_limited"));
    const line = (await bottomMessageOf(el))!.getBoundingClientRect();
    const save = el.shadowRoot!.querySelector("[data-test=save-reset-password]")!;
    expect(line.top - field(el, "repeat-password").getBoundingClientRect().bottom).toBe(16);
    expect(save.getBoundingClientRect().top - line.bottom).toBe(12);
  });

  it("starts no countdown when the reset answer arrives after the screen is removed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const request = deferred<void>();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ requestPasswordReset: vi.fn().mockReturnValue(request.promise) }),
    });
    await openPassword(el);
    click(el, "reset-by-email");
    expect(vi.getTimerCount()).toBe(0);
    el.remove();
    request.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["account_action.rate_limited", "account_action.delivery_unavailable"])(
    "explains a reset refused with %s and stays on the password step",
    async (code) => {
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi({ requestPasswordReset: vi.fn().mockRejectedValue({ code }) }),
      });
      await openPassword(el);
      click(el, "reset-by-email");
      await flush(el);
      expect(await bottomOf(el)).toBe(codeMessage(code));
      expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=resend-reset]")).toBeNull();
      expect(field(el, "password")).not.toBeNull();
    },
  );

  it("takes back the sent line when the box cannot email a second temporary password", async () => {
    setLocale("en-GB");
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({
        requestPasswordReset: vi
          .fn()
          .mockResolvedValueOnce(undefined)
          .mockRejectedValueOnce({ code: "account_action.delivery_unavailable" }),
      }),
    });
    await openPassword(el);
    click(el, "reset-by-email");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).not.toBeNull();
    vi.advanceTimersByTime(60_000);
    await flush(el);
    click(el, "resend-reset");
    await flush(el);
    expect(await bottomOf(el)).toBe(
      "This box cannot send email. The temporary password was not sent.",
    );
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=resend-reset]")).toBeNull();
    expect(field(el, "password")).not.toBeNull();
  });
});

describe("login-screen: the passkey offer after sign-in", () => {
  it("confirms through the real shared client only after the offer's explicit Add", async () => {
    const stubs = passkeyRegistrationStubs();
    const registration = await stubs.passkeyRegisterOptions!({});
    const paths: string[] = [];
    let proved = false;
    const fetchImpl = vi.fn<FetchLike>(async (path, init) => {
      paths.push(String(path));
      if (path === "/management-api/session/me/fresh-sign-in") {
        expect(JSON.parse(String(init.body))).toEqual({
          method: "password",
          password: "correct horse battery",
        });
        proved = true;
        return new Response(null, { status: 204 });
      }
      if (path === "/management-api/passkey/register/options")
        return new Response(
          JSON.stringify(
            proved
              ? registration
              : { error: { code: "management_session.proof_required", params: {} } },
          ),
          { status: proved ? 200 : 400 },
        );
      if (path === "/management-api/passkey/register/verify")
        return new Response(JSON.stringify({ credentialId: "new-key" }));
      if (path === "/management-api/session/me/passkey-offer")
        return new Response(null, { status: 204 });
      throw new Error(`Unexpected path: ${path}`);
    });
    const prompt = vi.fn(async () => false);
    const actual = new DashboardApi("", fetchImpl, undefined, undefined, false, {
      freshSignIn: createFreshSignInGate({ sessionGeneration: () => 0, prompt }),
    });
    const { el } = await signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      confirmFreshSignIn: actual.confirmFreshSignIn.bind(actual),
      passkeyRegisterOptions: actual.passkeyRegisterOptions.bind(actual),
      passkeyRegisterVerify: actual.passkeyRegisterVerify.bind(actual),
      passkeyOfferSeen: actual.passkeyOfferSeen.bind(actual),
    });
    const completed: Event[] = [];
    el.addEventListener("logged-in", (event) => completed.push(event));
    expect(paths).toEqual([]);
    click(el, "setup-passkey");
    await flush(el);
    expect(paths[0]).toBe("/management-api/session/me/fresh-sign-in");
    await expect.poll(() => completed.length).toBe(1);
    expect(paths).toEqual([
      "/management-api/session/me/fresh-sign-in",
      "/management-api/passkey/register/options",
      "/management-api/passkey/register/verify",
      "/management-api/session/me/passkey-offer",
    ]);
    expect(prompt).not.toHaveBeenCalled();
  });

  async function offer(overrides: Partial<DashboardApi> = {}) {
    return signInWithPassword({
      login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
      ...passkeyRegistrationStubs(),
      ...overrides,
    });
  }

  it("adds the passkey from the offer's explicit action", async () => {
    const { el, api } = await offer();
    click(el, "setup-passkey");
    await flush(el);
    expect(api.passkeyRegisterOptions).toHaveBeenCalledWith({});
  });

  it("reports a failed passkey ceremony with the passkey message and keeps the offer open", async () => {
    const { el } = await offer();
    vi.mocked(navigator.credentials.create).mockRejectedValue(
      new DOMException("Authenticator failed", "UnknownError"),
    );
    click(el, "setup-passkey");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
    );
    expect(el.shadowRoot!.querySelector("[data-test=setup-passkey]")).not.toBeNull();
  });

  it("does not sign in when the skip is recorded after the screen is removed", async () => {
    const { release, passkeyOfferSeen } = pendingOfferSeen();
    const { el } = await offer({ passkeyOfferSeen });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    click(el, "skip-passkey");
    el.remove();
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toHaveLength(0);
  });

  it("asks the device for no passkey when the registration options arrive after removal", async () => {
    const stubs = passkeyRegistrationStubs() as { passkeyRegisterOptions: () => Promise<unknown> };
    const registerOptions = await stubs.passkeyRegisterOptions();
    const options = deferred<unknown>();
    const { el } = await offer({
      passkeyRegisterOptions: vi.fn().mockReturnValue(options.promise),
    } as Partial<DashboardApi>);
    click(el, "setup-passkey");
    el.remove();
    options.resolve(registerOptions);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(navigator.credentials.create).not.toHaveBeenCalled();
  });

  it("does not register a passkey the device returns after the screen is removed", async () => {
    const { el, api } = await offer();
    const created = deferred<Credential | null>();
    const create = vi.mocked(navigator.credentials.create);
    const credential = await create.getMockImplementation()!();
    create.mockReturnValue(created.promise);
    click(el, "setup-passkey");
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    el.remove();
    created.resolve(credential);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.passkeyRegisterVerify).not.toHaveBeenCalled();
  });

  it("does not sign in when the registered passkey is confirmed after the screen is removed", async () => {
    const verified = deferred<unknown>();
    const { el, api } = await offer({
      passkeyRegisterVerify: vi.fn().mockReturnValue(verified.promise),
    } as Partial<DashboardApi>);
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    click(el, "setup-passkey");
    await vi.waitFor(() => expect(api.passkeyRegisterVerify).toHaveBeenCalled());
    el.remove();
    verified.resolve({ credentialId: "new-key" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.passkeyOfferSeen).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("shows no error for a ceremony that fails after the screen is removed", async () => {
    const { el } = await offer();
    const created = deferred<Credential | null>();
    const create = vi.mocked(navigator.credentials.create).mockReturnValue(created.promise);
    click(el, "setup-passkey");
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await whileDetached(el, () =>
      created.reject(new DOMException("Authenticator failed", "UnknownError")),
    );
    expect(await bottomOf(el)).toBe("");
  });
});

describe("login-screen: signing in with a passkey", () => {
  it("asks the device once when the passkey button is pressed twice", async () => {
    const options = deferred<unknown>();
    const api = stubApi({ passkeyAuthOptions: vi.fn().mockReturnValue(options.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPasskey(el);
    const button = el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=passkey-login]")!;
    button.click();
    button.click();
    options.resolve({ challengeHandle: "h1", options: { challenge: "AQID" } });
    await flush(el);
    expect(api.passkeyAuthOptions).toHaveBeenCalledTimes(1);
  });

  it("ignores another way to sign in while a passkey prompt is pending", async () => {
    const api = stubApi({ passkeyAuthOptions: vi.fn(never) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPasskey(el);
    click(el, "passkey-login");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!.click();
    await el.updateComplete;
    expect(field(el, "password")).toBeNull();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("login.use_passkey_heading"));
  });

  it("asks the device nothing when the passkey options arrive after the screen is removed", async () => {
    const options = deferred<unknown>();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ passkeyAuthOptions: vi.fn().mockReturnValue(options.promise) }),
    });
    await openPasskey(el);
    click(el, "passkey-login");
    el.remove();
    options.resolve({ challengeHandle: "h1", options: { challenge: "AQID" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(navigator.credentials.get).not.toHaveBeenCalled();
  });

  it("does not sign in when the passkey is confirmed after the screen is removed", async () => {
    const verified = deferred<{ personId: string }>();
    const api = stubApi({ passkeyAuthVerify: vi.fn().mockReturnValue(verified.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    await openPasskey(el);
    click(el, "passkey-login");
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    el.remove();
    verified.resolve({ personId: "p9" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toHaveLength(0);
  });

  it("shows no error for a passkey refusal that arrives after the screen is removed", async () => {
    const verified = deferred<{ personId: string }>();
    const api = stubApi({ passkeyAuthVerify: vi.fn().mockReturnValue(verified.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await openPasskey(el);
    click(el, "passkey-login");
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    await whileDetached(el, () => verified.reject({ code: "connection.failed" }));
    expect(await bottomOf(el)).toBe("");
  });

  it.each(["NotSupportedError", "SecurityError", "UnknownError"])(
    "says the passkey could not be verified when the browser refuses the prompt with %s",
    async (name) => {
      vi.mocked(navigator.credentials.get).mockRejectedValueOnce(new DOMException("Refused", name));
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
      await openPasskey(el);
      click(el, "passkey-login");
      await flush(el);
      expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed"));
    },
  );

  it("returns to the password without an error when the passkey prompt is aborted", async () => {
    vi.mocked(navigator.credentials.get).mockRejectedValueOnce(
      new DOMException("Aborted", "AbortError"),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPasskey(el);
    click(el, "passkey-login");
    await flush(el);
    expect(field(el, "password")).not.toBeNull();
    expect(await bottomOf(el)).toBe("");
  });
});

describe("login-screen: passkey autofill after idle", () => {
  const FOUR_MINUTES = 4 * 60_000;
  const STALE = 5 * 60_000 + 1;
  const firstOptions = { challengeHandle: "first", options: { challenge: "AQID" } };
  const nextOptions = { challengeHandle: "fresh", options: { challenge: "BAUG" } };

  beforeEach(() => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockImplementation(never);
  });

  async function mountAfterExpiry(api: DashboardApi) {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api,
      noticeCode: "management_session.expired",
    });
    return el;
  }

  it("keeps the expiry reason when background passkey options fail before a choice", async () => {
    const api = stubApi({
      passkeyAuthOptions: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await mountAfterExpiry(api);
    await vi.waitFor(() => expect(api.passkeyAuthOptions).toHaveBeenCalledOnce());
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("management_session.expired"));
  });

  function browserRequest(index: number) {
    return vi.mocked(navigator.credentials.get).mock.calls[index]![0]!;
  }

  it.each([0, 60_000])("renews at four minutes with a %i ms reply delay", async (replyDelay) => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const answer = deferred<typeof firstOptions>();
    const earlier = deferred<Credential | null>();
    const replacement = deferred<Credential | null>();
    vi.mocked(navigator.credentials.get)
      .mockReturnValueOnce(earlier.promise)
      .mockReturnValueOnce(replacement.promise);
    const api = stubApi({
      passkeyAuthOptions: vi
        .fn()
        .mockReturnValueOnce(answer.promise)
        .mockResolvedValue(nextOptions),
    });
    const el = await mountAfterExpiry(api);
    await vi.waitFor(() => expect(api.passkeyAuthOptions).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(replyDelay);
    answer.resolve(firstOptions);
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    await vi.advanceTimersByTimeAsync(FOUR_MINUTES - replyDelay - 1_000);
    expect(browserRequest(0).signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(navigator.credentials.get).toHaveBeenCalledTimes(2);
    expect(browserRequest(0).signal!.aborted).toBe(true);
    expect(browserRequest(1).mediation).toBe("conditional");
    earlier.resolve(passkeyCredential("old-choice"));
    replacement.resolve(passkeyCredential("new-choice"));
    await vi.waitFor(() => expect(loggedIn).toHaveBeenCalledOnce());
    expect(api.passkeyAuthVerify).toHaveBeenCalledExactlyOnceWith({
      challengeHandle: "fresh",
      response: expect.objectContaining({ id: "new-choice" }),
    });
    await vi.advanceTimersByTimeAsync(FOUR_MINUTES);
    expect(navigator.credentials.get).toHaveBeenCalledTimes(2);
  });

  it("after idle, waits for a background tab to become visible before renewing", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await mountAfterExpiry(stubApi());
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(STALE);
    expect(navigator.credentials.get).toHaveBeenCalledOnce();
    expect(browserRequest(0).signal!.aborted).toBe(false);

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
    expect(browserRequest(0).signal!.aborted).toBe(true);
    expect(browserRequest(1).mediation).toBe("conditional");
  });

  it("after idle, starts autofill only when a tab opened in the background is shown", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const api = stubApi();
    const el = await mountAfterExpiry(api);
    await flush(el);
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());
    expect(browserRequest(0).mediation).toBe("conditional");
  });

  it("after idle, waits to offer passkey autofill when options arrive in a hidden tab", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const pending = deferred<typeof firstOptions>();
    const api = stubApi({
      passkeyAuthOptions: vi
        .fn()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue(nextOptions),
    });
    const el = await mountAfterExpiry(api);
    await vi.waitFor(() => expect(api.passkeyAuthOptions).toHaveBeenCalledOnce());

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    pending.resolve(firstOptions);
    await flush(el);
    expect(navigator.credentials.get).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());
    expect(browserRequest(0).publicKey?.challenge).toEqual(new Uint8Array([4, 5, 6]).buffer);
  });

  it("after idle, leaves a fresh request open when the email field is used", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const el = await mountAfterExpiry(stubApi());
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    vi.setSystemTime(Date.now() + 60_000);
    window.dispatchEvent(new Event("focus"));
    const email = field(el, "email").shadowRoot!.querySelector("input")!;
    email.focus();
    email.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await flush(el);
    expect(navigator.credentials.get).toHaveBeenCalledOnce();
    expect(browserRequest(0).signal!.aborted).toBe(false);
  });

  it.each([
    ["window focus", () => window.dispatchEvent(new Event("focus"))],
    [
      "email focus",
      (el: LoginScreen) => field(el, "email").shadowRoot!.querySelector("input")!.focus(),
    ],
    [
      "email pointer press",
      (el: LoginScreen) =>
        field(el, "email")
          .shadowRoot!.querySelector("input")!
          .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true })),
    ],
  ])("after idle, renews on %s before paused timers run", async (_when, wake) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const el = await mountAfterExpiry(stubApi());
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    vi.setSystemTime(Date.now() + STALE);
    wake(el);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
    expect(browserRequest(0).signal!.aborted).toBe(true);
    expect(browserRequest(1).mediation).toBe("conditional");
  });

  it.each([
    ["on the next timer", () => vi.advanceTimersByTimeAsync(FOUR_MINUTES)],
    ["on window focus", () => window.dispatchEvent(new Event("focus"))],
  ])(
    "after idle, tries quietly again %s when the network interrupts one renewal",
    async (_when, resume) => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      const api = stubApi({
        passkeyAuthOptions: vi
          .fn()
          .mockResolvedValueOnce(firstOptions)
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(nextOptions),
      });
      const el = await mountAfterExpiry(api);
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

      await vi.advanceTimersByTimeAsync(FOUR_MINUTES);
      expect(api.passkeyAuthOptions).toHaveBeenCalledTimes(2);
      expect(navigator.credentials.get).toHaveBeenCalledOnce();
      expect(await bottomOf(el)).toBe(codeMessage("management_session.expired"));
      expect(el.shadowRoot!.querySelectorAll(".form-message")).toHaveLength(1);

      await resume();
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
      expect(browserRequest(1).mediation).toBe("conditional");
    },
  );

  it("after idle, refreshes passkey autofill without reporting dashboard session activity", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const fetchOptions = vi.fn(async () => Response.json(firstOptions));
    const activity = vi.fn();
    const real = new DashboardApi("", fetchOptions, undefined, activity);
    await mountAfterExpiry(stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) }));
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    await vi.advanceTimersByTimeAsync(FOUR_MINUTES);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
    expect(fetchOptions).toHaveBeenCalledTimes(2);
    expect(activity).not.toHaveBeenCalled();
  });

  it.each([
    [400, "passkey.challenge_expired"],
    [401, "passkey.verification_failed"],
  ])(
    "after idle, offers one fresh choice when verification answers HTTP %i (%s)",
    async (status, code) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const earlier = deferred<Credential | null>();
      const replacement = deferred<Credential | null>();
      vi.mocked(navigator.credentials.get)
        .mockReturnValueOnce(earlier.promise)
        .mockReturnValueOnce(replacement.promise);
      const verify = vi.fn(async () => Response.json({ error: { code } }, { status }));
      const real = new DashboardApi("", verify);
      const el = await mountAfterExpiry(
        stubApi({
          passkeyAuthOptions: vi
            .fn()
            .mockResolvedValueOnce(firstOptions)
            .mockResolvedValue(nextOptions),
          passkeyAuthVerify: real.passkeyAuthVerify.bind(real),
        }),
      );
      const loggedIn = vi.fn();
      el.addEventListener("logged-in", loggedIn);
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

      vi.setSystemTime(Date.now() + (status === 401 ? STALE : 0));
      earlier.resolve(passkeyCredential());
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
      expect(browserRequest(1).mediation).toBe("conditional");
      expect(await bottomOf(el)).toBe(codeMessage("passkey.challenge_expired"));
      expect(el.shadowRoot!.querySelectorAll(".form-message")).toHaveLength(1);
      expect(el.shadowRoot!.textContent).not.toContain(codeMessage("management_session.expired"));
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
      expect(verify).toHaveBeenCalledOnce();

      vi.setSystemTime(Date.now() + STALE);
      replacement.resolve(passkeyCredential());
      await vi.waitFor(() => expect(verify).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(navigator.credentials.get).toHaveBeenCalledTimes(2);
      expect(loggedIn).not.toHaveBeenCalled();
    },
  );

  it("after idle, offers a fresh choice after an earlier expiry and a later renewal", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const earlier = deferred<Credential | null>();
    const renewed = deferred<Credential | null>();
    vi.mocked(navigator.credentials.get)
      .mockReturnValueOnce(earlier.promise)
      .mockImplementationOnce(never)
      .mockReturnValueOnce(renewed.promise);
    const api = stubApi({
      passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
    });
    const el = await mountAfterExpiry(api);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());

    earlier.resolve(passkeyCredential());
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(FOUR_MINUTES);
    expect(navigator.credentials.get).toHaveBeenCalledTimes(3);

    vi.setSystemTime(Date.now() + STALE);
    renewed.resolve(passkeyCredential());
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(4));
    expect(api.passkeyAuthVerify).toHaveBeenCalledTimes(2);
    expect(browserRequest(3).mediation).toBe("conditional");
    expect(await bottomOf(el)).toBe(codeMessage("passkey.challenge_expired"));
  });
});

describe("login-screen: passkey autofill on the email step", () => {
  it("signs in with the passkey the browser offers in the email field", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const events: CustomEvent[] = [];
    el.addEventListener("logged-in", (e) => events.push(e as CustomEvent));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(api.passkeyAuthVerify).toHaveBeenCalledWith({
      challengeHandle: "h1",
      response: expect.objectContaining({ id: "cred-abc" }),
    });
    expect(events[0]!.detail).toEqual({
      personId: "p9",
      loginMethod: "passkey",
      rememberEmail: false,
    });
    expect(events[0]!.bubbles && events[0]!.composed).toBe(true);
  });

  it("offers no autofill when the browser cannot say whether it supports it", async () => {
    conditionalMediationAvailable.mockRejectedValue(new Error("unavailable"));
    const unhandled = vi.fn();
    window.addEventListener("unhandledrejection", unhandled);
    try {
      const api = stubApi();
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await flush(el);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(conditionalMediationAvailable).toHaveBeenCalled();
      expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
      expect(await bottomOf(el)).toBe("");
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("unhandledrejection", unhandled);
    }
  });

  it("asks the device nothing when the autofill options arrive after the email step is left", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const options = deferred<unknown>();
    const api = stubApi({ passkeyAuthOptions: vi.fn().mockReturnValue(options.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(api.passkeyAuthOptions).toHaveBeenCalled());
    await continueWithEmail(el);
    options.resolve({ challengeHandle: "h1", options: { challenge: "AQID" } });
    await flush(el);
    expect(navigator.credentials.get).not.toHaveBeenCalled();
    expect(field(el, "password")).not.toBeNull();
  });

  it("does not confirm an autofilled passkey the browser returns after the screen is removed", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const got = deferred<Credential | null>();
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(got.promise);
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalled());
    el.remove();
    got.resolve(passkeyCredential());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.passkeyAuthVerify).not.toHaveBeenCalled();
  });

  it("does not sign in when an autofilled passkey is confirmed after the screen is removed", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const verified = deferred<{ personId: string }>();
    const api = stubApi({ passkeyAuthVerify: vi.fn().mockReturnValue(verified.promise) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const events: Event[] = [];
    el.addEventListener("logged-in", (e) => events.push(e));
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    el.remove();
    verified.resolve({ personId: "p9" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toHaveLength(0);
  });

  it("shows no error when the person dismisses the autofill prompt", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockRejectedValueOnce(
      new DOMException("Dismissed", "NotAllowedError"),
    );
    const api = stubApi();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalled());
    await flush(el);
    expect(await bottomOf(el)).toBe("");
    expect(field(el, "email")).not.toBeNull();
  });

  it.each([
    [
      "NotSupportedError",
      "Resident credentials or empty 'allowCredentials' lists are not supported",
    ],
    ["SecurityError", "The operation is insecure."],
    ["UnknownError", "The authenticator failed."],
  ])(
    "shows no error on first load when the browser refuses autofill with %s",
    async (name, msg) => {
      conditionalMediationAvailable.mockResolvedValue(true);
      vi.mocked(navigator.credentials.get).mockRejectedValueOnce(new DOMException(msg, name));
      const api = stubApi();
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalled());
      await flush(el);
      expect(await bottomOf(el)).toBe("");
      expect(field(el, "email")).not.toBeNull();
    },
  );

  it("still shows the server's refusal of an autofilled passkey", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const api = stubApi({
      passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed"));
  });

  it("says the passkey could not be verified when the server's answer to an autofilled passkey cannot be read", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    let readFailed = false;
    const real = new DashboardApi("", async (path) =>
      String(path).endsWith("verify")
        ? new Response(
            new ReadableStream({
              pull(controller) {
                readFailed = true;
                controller.error(new TypeError("network connection lost while reading response"));
              },
            }),
            { status: 200 },
          )
        : new Response(JSON.stringify({ challengeHandle: "h1", options: { challenge: "AQID" } })),
    );
    const api = stubApi({
      passkeyAuthOptions: real.passkeyAuthOptions.bind(real),
      passkeyAuthVerify: real.passkeyAuthVerify.bind(real),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await vi.waitFor(() => expect(readFailed).toBe(true));
    await flush(el);
    expect(loggedIn).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed"));
  });

  it.each([
    ["an HTML page", "<!doctype html><title>Sign in to the Wi-Fi</title>", 200],
    ["JSON null", "null", 200],
    ["an empty 200", "", 200],
    ["a 204 with no body", null, 204],
  ])(
    "shows no error on first load when the passkey options answer is %s",
    async (_what, body, status) => {
      conditionalMediationAvailable.mockResolvedValue(true);
      const fetchOptions = vi.fn(
        async () => new Response(body, { status, headers: { "content-type": "text/html" } }),
      );
      const real = new DashboardApi("", fetchOptions);
      const api = stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await vi.waitFor(() => expect(fetchOptions).toHaveBeenCalled());
      await flush(el);
      await flush(el);
      expect(navigator.credentials.get).not.toHaveBeenCalled();
      expect(await bottomOf(el)).toBe("");
      expect(field(el, "email")).not.toBeNull();
    },
  );

  it("says the passkey could not be verified when a press gets passkey options that are not JSON", async () => {
    const real = new DashboardApi(
      "",
      async () =>
        new Response("<!doctype html><title>Sign in to the Wi-Fi</title>", { status: 200 }),
    );
    const api = stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await continueWithEmail(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
    );
  });

  it("still shows the server's refusal of the passkey options on first load", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const real = new DashboardApi(
      "",
      async () =>
        new Response(JSON.stringify({ error: { code: "server.internal" } }), { status: 503 }),
    );
    const api = stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(codeMessage("server.internal")));
  });

  it("still shows an error on first load when the passkey options body fails while being read", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const real = new DashboardApi(
      "",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("network error"));
            },
          }),
          { status: 200 },
        ),
    );
    const api = stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
    );
  });

  it("still says the options request failed when the server cannot be reached on first load", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const real = new DashboardApi("", async () => {
      throw new TypeError("Failed to fetch");
    });
    const api = stubApi({ passkeyAuthOptions: real.passkeyAuthOptions.bind(real) });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(codeMessage("connection.failed")));
  });

  it("shows no error for an autofill failure that arrives after the screen is removed", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const verified = deferred<{ personId: string }>();
    const api = stubApi({
      passkeyAuthVerify: vi.fn().mockReturnValue(verified.promise),
      passkeyAuthOptions: vi
        .fn()
        .mockResolvedValueOnce({ challengeHandle: "h1", options: { challenge: "AQID" } })
        .mockImplementation(never),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    await whileDetached(el, () => verified.reject({ code: "connection.failed" }));
    expect(await bottomOf(el)).toBe("");
  });
});

describe("login-screen: field errors and request refusals", () => {
  type Form = {
    name: string;
    open: () => Promise<LoginScreen>;
    field: string;
    action: string;
    bad: string;
    good: string;
    message: string;
  };
  const forms: Form[] = [
    {
      name: "email",
      open: async () =>
        (await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() })).el,
      field: "email",
      action: "continue",
      bad: "",
      good: "owner@x.com",
      message: EMPTY_REQUIRED,
    },
    {
      name: "password",
      open: async () => {
        const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
          api: stubApi(),
        });
        await openPassword(el);
        return el;
      },
      field: "password",
      action: "submit",
      bad: "",
      good: "correct horse",
      message: EMPTY_REQUIRED,
    },
    {
      name: "authenticator code",
      open: async () =>
        (
          await signInWithPassword({
            login: vi
              .fn()
              .mockRejectedValueOnce({ code: "totp.required" })
              .mockImplementation(never),
          })
        ).el,
      field: "one-time-code",
      action: "submit-factor",
      bad: "",
      good: "123456",
      message: EMPTY_REQUIRED,
    },
    {
      name: "account setup",
      open: async () => {
        const { el } = await mountValidatedInvitation({ completeInvitationByCode: vi.fn(never) });
        input(el, "new-pin", "4321");
        return el;
      },
      field: "new-password",
      action: "save-reset-password",
      bad: "short",
      good: "new password",
      message: codeMessage("password.too_short", "es-ES"),
    },
  ];
  const action = (el: LoginScreen, test: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test=${test}]`)!;
  const nativeDisabled = async (el: LoginScreen, test: string): Promise<boolean> => {
    const button = action(el, test) as ReturnType<typeof action> & {
      updateComplete: Promise<unknown>;
    };
    await button.updateComplete;
    return button.shadowRoot!.querySelector("button")!.disabled;
  };

  it.each(forms)(
    "$name: says nothing until submitted, then marks the field, focuses it and waits for it",
    async (form) => {
      const el = await form.open();
      input(el, form.field, form.bad);
      await el.updateComplete;
      expect(field(el, form.field).error).toBe("");
      expect(await bottomOf(el)).toBe("");
      expect(action(el, form.action).disabled).toBe(false);

      click(el, form.action);
      await flush(el);
      expect(field(el, form.field).error).toBe(form.message);
      const root = field(el, form.field).shadowRoot!;
      expect(root.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
      if (!form.bad) {
        expect(root.querySelector("input")!.required).toBe(true);
        expect(root.querySelector("[data-error]")).toBeNull();
      }
      expect(await bottomOf(el)).toBe("");
      expect(action(el, form.action).disabled).toBe(true);
      expect(field(el, form.field).value).toBe(form.bad);
      await vi.waitFor(() =>
        expect(field(el, form.field).shadowRoot!.activeElement).toBe(
          field(el, form.field).shadowRoot!.querySelector("input"),
        ),
      );

      input(el, form.field, form.good);
      await el.updateComplete;
      expect(field(el, form.field).error).toBe("");
      expect(await bottomOf(el)).toBe("");
      expect(action(el, form.action).disabled).toBe(false);

      input(el, form.field, form.bad);
      await el.updateComplete;
      expect(field(el, form.field).error).toBe(form.message);
      expect(await bottomOf(el)).toBe("");
      expect(action(el, form.action).disabled).toBe(true);
    },
  );

  const refusals = [
    {
      name: "a short new password",
      open: async () => {
        const { el } = await mountValidatedInvitation({
          completeInvitationByCode: vi.fn().mockRejectedValue({ code: "password.too_short" }),
        });
        input(el, "new-password", "new password");
        input(el, "new-pin", "4321");
        click(el, "save-reset-password");
        await flush(el);
        return el;
      },
      field: "new-password",
      action: "save-reset-password",
      code: "password.too_short",
    },
    {
      name: "a short new PIN",
      open: async () => {
        const { el } = await mountValidatedInvitation({
          completeInvitationByCode: vi
            .fn()
            .mockRejectedValue({ code: "pin.too_short", params: { min: 4 } }),
        });
        input(el, "new-password", "new password");
        input(el, "new-pin", "4321");
        click(el, "save-reset-password");
        await flush(el);
        return el;
      },
      field: "new-pin",
      action: "save-reset-password",
      code: "pin.too_short",
    },
  ];

  it.each(refusals)(
    "$name: shows the refusal under its field, focuses it, and leaves the action working until that field changes",
    async (refusal) => {
      const el = await refusal.open();
      expect(field(el, refusal.field).error).toBe(codeMessage(refusal.code));
      expect(await bottomOf(el)).toBe("");
      expect(await nativeDisabled(el, refusal.action)).toBe(false);
      await vi.waitFor(() =>
        expect(field(el, refusal.field).shadowRoot!.activeElement).toBe(
          field(el, refusal.field).shadowRoot!.querySelector("input"),
        ),
      );

      input(el, refusal.field, "another value");
      await el.updateComplete;
      expect(field(el, refusal.field).error).toBe("");
      expect(await bottomOf(el)).toBe("");
      expect(action(el, refusal.action).disabled).toBe(false);
    },
  );

  it("shows a refused authenticator code during the passkey offer under the code field, waiting for a code in the field it reveals", async () => {
    const { el } = await mountPasskeyOffer({
      passkeyRegisterOptions: vi.fn().mockRejectedValue({ code: "totp.invalid" }),
    });
    click(el, "setup-passkey");
    await flush(el);
    expect(field(el, "one-time-code").error).toBe(codeMessage("totp.invalid"));
    expect(await bottomOf(el)).toBe("");
    expect(await nativeDisabled(el, "setup-passkey")).toBe(true);
    input(el, "one-time-code", "654321");
    await el.updateComplete;
    expect(field(el, "one-time-code").error).toBe("");
    expect(await nativeDisabled(el, "setup-passkey")).toBe(false);
  });

  it("keeps the action waiting on a field emptied while a request was out, even when the refusal names it", async () => {
    const answer = deferred<{ personId: string; authenticated: boolean }>();
    const { el } = await mountValidatedInvitation({
      completeInvitationByCode: vi.fn().mockReturnValue(answer.promise),
    });
    input(el, "new-password", "new password");
    input(el, "new-pin", "4321");
    click(el, "save-reset-password");
    await el.updateComplete;
    input(el, "new-password", "");
    await el.updateComplete;
    answer.reject({ code: "password.too_short" });
    await flush(el);
    expect(field(el, "new-password").error).toBe(codeMessage("password.too_short"));
    expect(await nativeDisabled(el, "save-reset-password")).toBe(true);

    input(el, "new-password", "another password");
    await el.updateComplete;
    expect(field(el, "new-password").error).toBe("");
    expect(await nativeDisabled(el, "save-reset-password")).toBe(false);
  });

  it.each([
    ["the password step", "submit", undefined],
    ["the authenticator code step", "submit-factor", "123456"],
  ])(
    "on %s, a refusal naming no field leaves the action working and goes on the next submission",
    async (_where, test, code) => {
      const answer = deferred<{ personId: string }>();
      const login = vi.fn();
      if (code !== undefined) login.mockRejectedValueOnce({ code: "totp.required" });
      login.mockRejectedValueOnce({ code: "server.internal" }).mockReturnValue(answer.promise);
      const { el } = await signInWithPassword({ login });
      if (code !== undefined) {
        input(el, "one-time-code", code);
        click(el, test);
        await flush(el);
      }
      expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
      expect(action(el, test).disabled).toBe(false);
      expect(field(el, code === undefined ? "password" : "one-time-code").error).toBe("");

      click(el, test);
      await el.updateComplete;
      expect(await bottomOf(el)).toBe("");
      answer.resolve({ personId: "p1" });
      await flush(el);
    },
  );

  it("leaves Set password working after a refusal that names no field", async () => {
    const { el } = await mountValidatedInvitation({
      completeInvitationByCode: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    input(el, "new-password", "new password");
    input(el, "new-pin", "4321");
    click(el, "save-reset-password");
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
    expect(action(el, "save-reset-password").disabled).toBe(false);
  });

  it("keeps a passkey-offer refusal naming a field the offer does not show in the bottom message", async () => {
    const { el } = await mountPasskeyOffer({
      passkeyRegisterOptions: vi
        .fn()
        .mockRejectedValue({ code: "profile.invalid", params: { field: "displayName" } }),
    });
    click(el, "setup-passkey");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[name=passkey-name]")).toBeNull();
    expect(await bottomOf(el)).toBe(codeMessage("profile.invalid"));
    expect(await nativeDisabled(el, "setup-passkey")).toBe(false);
  });

  it("leaves Add passkey working after a refusal that names no field", async () => {
    const { el } = await mountPasskeyOffer({
      passkeyRegisterOptions: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
    });
    click(el, "setup-passkey");
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed"));
    expect(action(el, "setup-passkey").disabled).toBe(false);
  });

  it("keeps a request refusal visible when a field breaks after it", async () => {
    const { el } = await signInWithPassword({
      login: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    input(el, "password", "");
    await el.updateComplete;
    expect(field(el, "password").error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
    expect(action(el, "submit").disabled).toBe(true);
  });

  it("starts the code step again when going back to the password and on", async () => {
    const { el } = await signInWithPassword({
      login: vi
        .fn()
        .mockRejectedValueOnce({ code: "totp.required" })
        .mockRejectedValueOnce({ code: "password.invalid" })
        .mockRejectedValueOnce({ code: "totp.required" })
        .mockImplementation(never),
    });
    input(el, "one-time-code", "000000");
    click(el, "submit-factor");
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.failed"));
    click(el, "back-to-password");
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    click(el, "submit");
    await flush(el);
    expect(field(el, "one-time-code").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(action(el, "submit-factor").disabled).toBe(false);
  });
});

describe("login-screen: a refused sign-in says only that the login failed", () => {
  // Owner rule (C95): a login refusal must not say whether the account exists, so it names no
  // field; a message under the password or code field would say the earlier details were right.
  const marked = (el: LoginScreen, name: string) =>
    field(el, name).shadowRoot!.querySelector("input")!.getAttribute("aria-invalid") === "true";
  const actionOf = (el: LoginScreen, test: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test=${test}]`)!;

  it("on the password step, says the login failed above the action and marks no field", async () => {
    const { el } = await signInWithPassword({
      login: vi.fn().mockRejectedValue({ code: "password.invalid" }),
    });
    expect(await bottomOf(el)).toBe(t("login.failed"));
    expect(field(el, "password").error).toBe("");
    expect(marked(el, "password")).toBe(false);
    expect(field(el, "password").value).toBe("correct horse battery");
    expect(actionOf(el, "submit").disabled).toBe(false);
    await vi.waitFor(() =>
      expect(field(el, "password").shadowRoot!.activeElement).toBe(
        field(el, "password").shadowRoot!.querySelector("input"),
      ),
    );
  });

  it("on the code step, says the login failed above the action, marks no field, and empties the code with the cursor in it", async () => {
    const login = vi
      .fn()
      .mockRejectedValueOnce({ code: "totp.required" })
      .mockRejectedValueOnce({ code: "password.invalid" })
      .mockImplementation(never);
    const { el } = await signInWithPassword({ login });
    input(el, "one-time-code", "000000");
    click(el, "submit-factor");
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.failed"));
    expect(field(el, "one-time-code").error).toBe("");
    expect(marked(el, "one-time-code")).toBe(false);
    expect(field(el, "one-time-code").value).toBe("");
    expect(actionOf(el, "submit-factor").disabled).toBe(false);
    await vi.waitFor(() =>
      expect(field(el, "one-time-code").shadowRoot!.activeElement).toBe(
        field(el, "one-time-code").shadowRoot!.querySelector("input"),
      ),
    );

    input(el, "one-time-code", "123456");
    click(el, "submit-factor");
    await el.updateComplete;
    expect(login).toHaveBeenLastCalledWith({
      email: "clinton@example.com",
      password: "correct horse battery",
      totp: "123456",
    });
    expect(await bottomOf(el)).toBe("");
  });

  it("leaves the refusal behind when a reset link is asked for while the last one's minute runs", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ login: vi.fn().mockRejectedValue({ code: "password.invalid" }) }),
    });
    await flush(el);
    await openPassword(el, "bea@x.com");
    click(el, "reset-by-email");
    await flush(el);
    click(el, "change-account");
    await el.updateComplete;
    await openPassword(el, "bea@x.com");
    input(el, "password", "wrong horse");
    click(el, "submit");
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.failed"));

    click(el, "reset-by-email");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")).not.toBeNull();
    expect(await bottomOf(el)).toBe("");
  });

  it("keeps a signed-in password re-check's own wording when adding a passkey after sign-in", async () => {
    const { el } = await mountPasskeyOffer({
      confirmFreshSignIn: vi.fn().mockRejectedValue({ code: "password.invalid" }),
    });
    click(el, "setup-passkey");
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("password.invalid"));
  });
});

describe("login-screen: the sign-in card", () => {
  let restoreLocale: ReturnType<typeof currentLocale>;
  let restoreViewport: [number, number];
  beforeEach(() => {
    restoreLocale = currentLocale();
    restoreViewport = [window.innerWidth, window.innerHeight];
  });
  afterEach(async () => {
    setLocale(restoreLocale);
    await page.viewport(...restoreViewport);
  });

  const withoutGoogle = () =>
    stubApi({ getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }) });

  /** A token's resolved value for one CSS property, read off a probe inside the screen. */
  function tokenValue(el: LoginScreen, property: string, value: string): string {
    const probe = document.createElement("div");
    probe.style.setProperty(property, value);
    el.shadowRoot!.appendChild(probe);
    const resolved = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    return resolved;
  }

  function card(el: LoginScreen): HTMLElement {
    return el.shadowRoot!.querySelector<HTMLElement>(".screen")!;
  }

  /** The card's content box: inside its border and padding. */
  function contentBox(el: LoginScreen) {
    const screen = card(el);
    const box = screen.getBoundingClientRect();
    const style = getComputedStyle(screen);
    return {
      left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
    };
  }

  /** The step's ways in and the "or" between them, in order, by `data-test`. */
  function methodControls(el: LoginScreen): HTMLElement[] {
    return [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>(
        ".screen wt-button[variant=primary], .screen wt-button[variant=secondary], [data-test=login-or]",
      ),
    ].filter((control) => !control.matches("wt-form-actions *"));
  }

  const order = (el: LoginScreen) => methodControls(el).map((control) => control.dataset.test);

  async function openFactor() {
    const login = vi.fn().mockRejectedValueOnce({ code: "totp.required" });
    const { el } = await signInWithPassword({ login });
    return el;
  }

  async function openInvitation() {
    return (await mountValidatedInvitation()).el;
  }

  async function openResetSent() {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await flush(el);
    await openPassword(el, "bea@x.com");
    click(el, "reset-by-email");
    await flush(el);
    return el;
  }

  async function mountOn(open?: (el: LoginScreen) => Promise<void>, api = stubApi()) {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await flush(el);
    if (open) await open(el);
    await flush(el);
    return el;
  }

  const steps: ReadonlyArray<readonly [string, () => Promise<LoginScreen>]> = [
    ["email", () => mountOn()],
    ["password", () => mountOn(openPassword)],
    ["passkey", () => mountOn(openPasskey)],
    ["Google", () => mountOn(openGoogle)],
    ["code", openFactor],
    ["Check your email", openResetSent],
    ["passkey offer", async () => (await mountPasskeyOffer()).el],
    ["account setup", openInvitation],
  ];

  it.each(steps)(
    "draws the %s step as a card without the Waitron logo, its heading first",
    async (_step, open) => {
      const el = await open();
      const screen = card(el);
      const style = getComputedStyle(screen);
      expect(style.borderTopWidth).toBe("1px");
      expect(style.borderTopStyle).toBe("solid");
      expect(style.borderTopColor).toBe(tokenValue(el, "color", "var(--wt-color-border)"));
      expect(style.backgroundColor).toBe(
        tokenValue(el, "background-color", "var(--wt-color-surface-raised)"),
      );
      expect(style.borderTopLeftRadius).toBe(
        tokenValue(el, "border-top-left-radius", "var(--wt-radius-lg)"),
      );
      // The banner above the card carries the lockup; the brand file's teal finds an inlined copy
      // whatever wraps it.
      expect(screen.querySelector("[data-test=login-logo]")).toBeNull();
      expect(screen.querySelector("wt-waitron-lockup")).toBeNull();
      expect(screen.querySelector('svg > .teal[fill="#007392"]')).toBeNull();
      expect(screen.firstElementChild).toBe(screen.querySelector("h1"));
    },
  );

  const themes = ["light", "dark"] as const;
  const failureNotices = ["management_session.expired", "person.suspended"].flatMap((code) =>
    themes.map((theme) => [code, theme] as const),
  );

  it.each([
    ["passkey", "passkey-login"],
    ["password", "submit"],
    ["google", "google-login"],
  ])("clears expiry on the next action for a remembered %s account", async (method, primary) => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "owner@example.com", method }),
    );
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ getGoogleConfig: vi.fn().mockResolvedValue({ configured: true }) }),
      noticeCode: "management_session.expired",
    });
    await flush(el);
    const line = card(el).querySelector(".form-message[role=alert]");
    expect(line?.nextElementSibling?.getAttribute("data-test")).toBe(primary);
    click(el, method === "password" ? "passkey-login" : "use-password");
    await flush(el);
    expect(card(el).textContent).not.toContain(codeMessage("management_session.expired"));
  });

  it.each(failureNotices)(
    "draws the %s notice above the primary sign-in button (%s theme)",
    async (code, theme) => {
      const { el } = await mountWidget<LoginScreen>(
        "dashboard-login-screen",
        { api: stubApi(), noticeCode: code },
        theme,
      );
      await flush(el);
      const screen = card(el);
      const notice = screen.querySelector<HTMLElement>(".form-message[role=alert]")!;
      expect(notice.textContent!.trim()).toBe(codeMessage(code));
      expect(notice.nextElementSibling).toBe(screen.querySelector("[data-test=continue]"));
      expect(notice.querySelectorAll("[data-danger-icon]")).toHaveLength(1);
      const danger = tokenValue(el, "color", "var(--wt-color-danger)");
      // Control: a plain notice in the text colour must not satisfy the colour checks below.
      expect(danger).not.toBe(tokenValue(el, "color", "var(--wt-color-text)"));
      const style = getComputedStyle(notice);
      expect(style.color).toBe(danger);
      expect(style.fontWeight).toBe(tokenValue(el, "font-weight", "var(--wt-font-weight-bold)"));
      expect(style.fontWeight).not.toBe("400");
      expect(style.borderTopWidth).toBe("0px");
      expect(style.marginTop).toBe("16px");
      expect(style.marginBottom).toBe("12px");
      input(el, "email", "owner@example.com");
      await flush(el);
      expect(screen.textContent).not.toContain(codeMessage(code));
    },
  );

  it.each(themes)(
    "draws the password-reset-complete notice as plain text, not as an error (%s theme)",
    async (theme) => {
      const { el } = await mountWidget<LoginScreen>(
        "dashboard-login-screen",
        { api: stubApi() },
        theme,
      );
      await saveResetPassword(el, "new@example.test", "a replacement password");
      const notice = card(el).querySelector<HTMLElement>(".notice")!;
      expect(notice.textContent!.trim()).toBe(codeMessage("password.reset_complete"));
      expect(notice.dataset.tone).toBeUndefined();
      const style = getComputedStyle(notice);
      expect(style.color).toBe(tokenValue(el, "color", "var(--wt-color-text)"));
      expect(style.color).not.toBe(tokenValue(el, "color", "var(--wt-color-danger)"));
      expect(style.borderTopWidth).toBe("0px");
      expect(style.fontWeight).toBe("400");
    },
  );

  describe("after the box was reset", () => {
    it.each(themes)(
      "says so as plain text and offers only a Reload button (%s theme)",
      async (theme) => {
        setLocale("en-GB");
        const reload = vi.fn();
        const { el } = await mountWidget<LoginScreen>(
          "dashboard-login-screen",
          { api: stubApi(), noticeCode: "node.reset", reload },
          theme,
        );
        await flush(el);
        const notice = card(el).querySelector<HTMLElement>(".notice")!;
        expect(notice.textContent!.trim()).toBe("This box was reset.");
        expect(notice.dataset.tone).toBeUndefined();
        expect(getComputedStyle(notice).color).toBe(
          tokenValue(el, "color", "var(--wt-color-text)"),
        );
        expect(card(el).querySelector("wt-input")).toBeNull();
        expect(card(el).querySelector("[data-test=continue]")).toBeNull();
        const button = card(el).querySelector<HTMLElement>("wt-button[data-test=reload]")!;
        expect(button.textContent!.trim()).toBe("Reload");
        expect(button.getAttribute("variant")).toBe("primary");
        expect(reload).not.toHaveBeenCalled();
        click(el, "reload");
        expect(reload).toHaveBeenCalledOnce();
      },
    );

    it("reads Spanish copy for the notice and the button", async () => {
      setLocale("es-ES");
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi(),
        noticeCode: "node.reset",
      });
      await flush(el);
      expect(card(el).querySelector(".notice")!.textContent!.trim()).toBe(
        "Este servidor se ha restablecido.",
      );
      expect(card(el).querySelector("[data-test=reload]")!.textContent!.trim()).toBe("Recargar");
    });

    it("switches a sign-in screen already showing the expired notice to the reset view", async () => {
      setLocale("en-GB");
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi(),
        noticeCode: "management_session.expired",
      });
      await flush(el);
      expect(card(el).querySelector(".form-message")!.textContent!.trim()).toBe(
        codeMessage("management_session.expired"),
      );
      expect(card(el).querySelector("wt-input")).not.toBeNull();
      expect(card(el).querySelector("[data-test=reload]")).toBeNull();

      el.noticeCode = "node.reset";
      await flush(el);
      expect(card(el).querySelector(".notice")!.textContent!.trim()).toBe("This box was reset.");
      expect(card(el).querySelectorAll("[data-test=reload]")).toHaveLength(1);
      expect(card(el).querySelector("wt-input")).toBeNull();
      expect(card(el).querySelector("[data-test=continue]")).toBeNull();
    });

    it("starts no passkey autofill and reads no Google settings", async () => {
      conditionalMediationAvailable.mockResolvedValue(true);
      vi.mocked(navigator.credentials.get).mockImplementation(() => new Promise(() => undefined));
      // Control: the same stubs on the plain sign-in screen do both.
      const plainApi = stubApi();
      const plain = await mountWidget<LoginScreen>("dashboard-login-screen", { api: plainApi });
      await flush(plain.el);
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledOnce());
      expect(plainApi.getGoogleConfig).toHaveBeenCalledOnce();
      cleanupWidgets();
      vi.mocked(navigator.credentials.get).mockClear();

      const api = stubApi();
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api,
        noticeCode: "node.reset",
      });
      await flush(el);
      await flush(el);
      expect(navigator.credentials.get).not.toHaveBeenCalled();
      expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
      expect(api.getGoogleConfig).not.toHaveBeenCalled();
    });

    it.each(["management_session.required", "management_session.expired", "person.suspended"])(
      "keeps the reset view and starts no passkey autofill when %s arrives after it",
      async (code) => {
        setLocale("en-GB");
        conditionalMediationAvailable.mockResolvedValue(true);
        vi.mocked(navigator.credentials.get).mockImplementation(() => new Promise(() => undefined));
        const api = stubApi();
        const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
          api,
          noticeCode: "node.reset",
        });
        await flush(el);
        window.dispatchEvent(new CustomEvent("waitron-session-invalid", { detail: { code } }));
        await flush(el);
        await flush(el);
        expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
        expect(navigator.credentials.get).not.toHaveBeenCalled();
        expect(card(el).querySelector(".notice")!.textContent!.trim()).toBe("This box was reset.");
        expect(card(el).querySelector("[data-test=reload]")).not.toBeNull();
      },
    );
  });

  const methodPages = [
    ["email", undefined, ["continue", "login-or", "google-login"]],
    ["password", openPassword, ["submit", "login-or", "passkey-login", "google-login"]],
    ["passkey", openPasskey, ["passkey-login", "login-or", "use-password", "google-login"]],
    ["Google", openGoogle, ["google-login", "login-or", "use-password", "passkey-login"]],
  ] as const;
  const viewports = [
    ["en-GB", 1280, 900],
    ["es-ES", 1280, 900],
    ["en-GB", 390, 844],
    ["es-ES", 390, 844],
  ] as const;
  const pagesAtViewports = methodPages.flatMap(([step, open, expected]) =>
    viewports.map(
      ([locale, width, height]) => [step, locale, width, height, open, expected] as const,
    ),
  );

  it.each(pagesAtViewports)(
    "the %s page shows its own way in, then or, then the other ways in, each the card's width (%s, %i px)",
    async (step, locale, width, height, open, expected) => {
      setLocale(locale);
      await page.viewport(width, height);
      const el = await mountOn(open);
      expect(order(el)).toEqual(expected);
      // Google's own button is drawn to Google's branding rules, so the Google page has no primary.
      expect(el.shadowRoot!.querySelectorAll("wt-button[variant=primary]")).toHaveLength(
        step === "Google" ? 0 : 1,
      );
      expect(el.shadowRoot!.querySelector("[data-test=login-or]")!.textContent!.trim()).toBe(
        t("login.or"),
      );
      const content = contentBox(el);
      for (const control of methodControls(el)) {
        const box = control.getBoundingClientRect();
        expect(Math.abs(box.left - content.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.right - content.right)).toBeLessThanOrEqual(1);
      }
      const screen = card(el).getBoundingClientRect();
      for (const node of card(el).querySelectorAll("*")) {
        const box = node.getBoundingClientRect();
        if (box.width === 0) continue;
        expect(box.left).toBeGreaterThanOrEqual(screen.left - 0.5);
        expect(box.right).toBeLessThanOrEqual(screen.right + 0.5);
      }
    },
  );

  it.each([
    ["email", undefined, ["continue"]],
    ["password", openPassword, ["submit", "login-or", "passkey-login"]],
    ["passkey", openPasskey, ["passkey-login", "login-or", "use-password"]],
  ] as const)(
    "without Google set up, the %s page offers only the ways in it has",
    async (_step, open, expected) => {
      const el = await mountOn(open, withoutGoogle());
      expect(order(el)).toEqual(expected);
    },
  );

  it.each([
    ["password", openPassword, "submit"],
    ["passkey", openPasskey, "passkey-login"],
    ["Google", openGoogle, "google-login"],
  ] as const)(
    "each other way in on the %s page has an icon hidden from assistive technology, and is named by its label",
    async (_step, open, ownWay) => {
      const el = await mountOn(open);
      const others = methodControls(el).filter(
        (control) => control.matches("wt-button") && control.dataset.test !== ownWay,
      );
      expect(others.length).toBeGreaterThan(0);
      const iconSize = tokenValue(el, "width", "var(--wt-font-size-lg)");
      const googleMarkSize = tokenValue(el, "width", "var(--wt-google-mark-size)");
      for (const other of others) {
        const icons = other.querySelectorAll("svg, img");
        expect(icons).toHaveLength(1);
        const icon = icons[0]!;
        if (icon instanceof HTMLImageElement) expect(icon.getAttribute("alt")).toBe("");
        else expect(icon.getAttribute("aria-hidden")).toBe("true");
        expect(getComputedStyle(icon).width).toBe(
          other.dataset.test === "google-login" ? googleMarkSize : iconSize,
        );
        const label = other.textContent!.trim();
        expect(label).not.toBe("");
        expect(
          await page.getByRole("button", { name: label, exact: true }).elements(),
        ).toHaveLength(1);
      }
      if (others.some((other) => other.dataset.test === "google-login"))
        expect(
          el
            .shadowRoot!.querySelector<HTMLImageElement>("[data-test=google-login] img")!
            .getAttribute("src"),
        ).toBe(new URL("../assets/google-g.svg", import.meta.url).href);
    },
  );

  // Google's sign-in branding guidelines: the custom button's fill, 1px line and text per theme.
  const googleColours = {
    light: { fill: "rgb(255, 255, 255)", line: "rgb(116, 119, 117)", text: "rgb(31, 31, 31)" },
    dark: { fill: "rgb(19, 19, 20)", line: "rgb(142, 145, 143)", text: "rgb(227, 227, 227)" },
  } as const;
  const googlePagesByTheme = (
    [
      ["email", undefined],
      ["password", openPassword],
      ["passkey", openPasskey],
      ["Google", openGoogle],
    ] as const
  ).flatMap(([step, open]) =>
    (["light", "dark"] as const).map((theme) => [step, theme, open] as const),
  );

  it.each(googlePagesByTheme)(
    "the %s page draws Continue with Google in Google's %s colours and Google Sans Medium 14/20, with Google's G at 20px",
    async (_step, theme, open) => {
      const { el } = await mountWidget<LoginScreen>(
        "dashboard-login-screen",
        { api: stubApi() },
        theme,
      );
      await flush(el);
      if (open) await open(el);
      await flush(el);
      const google = el.shadowRoot!.querySelector<HTMLElement>(
        "wt-button[data-test=google-login]",
      )!;
      expect(google.textContent!.trim()).toBe(t("login.with_google"));
      const style = getComputedStyle(google.shadowRoot!.querySelector("button")!);
      expect(style.backgroundColor).toBe(googleColours[theme].fill);
      for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
        expect(style[`border${side}Color`]).toBe(googleColours[theme].line);
        expect(style[`border${side}Width`]).toBe("1px");
      }
      expect(style.color).toBe(googleColours[theme].text);
      expect(style.fontFamily).toMatch(/^"Google Sans", /);
      expect(style.fontWeight).toBe("500");
      expect(style.fontSize).toBe("14px");
      expect(style.lineHeight).toBe("20px");
      expect(style.columnGap).toBe("10px");
      expect(parseFloat(style.height)).toBeGreaterThanOrEqual(44);
      const g = google.querySelector("img")!;
      expect(g.getAttribute("src")).toBe(new URL("../assets/google-g.svg", import.meta.url).href);
      const box = g.getBoundingClientRect();
      expect([box.width, box.height]).toEqual([20, 20]);
    },
  );

  it("the Google button keeps 14 px and 500 under a theme at 130% and a Medium weight of 800", async () => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, TEXT_130_SHEET];
    try {
      const { el, host } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi(),
      });
      host.style.setProperty("--wt-font-weight-medium", "800");
      await openGoogle(el);
      await flush(el);
      const google = el.shadowRoot!.querySelector<HTMLElement>(
        "wt-button[data-test=google-login]",
      )!;
      const style = getComputedStyle(google.shadowRoot!.querySelector("button")!);
      expect(style.fontSize).toBe("14px");
      expect(style.fontWeight).toBe("500");
      expect(getComputedStyle(el.shadowRoot!.querySelector(".screen")!).fontSize).toBe("18px");
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== TEXT_130_SHEET,
      );
    }
  });

  it("the Google button keeps Google's type under a theme in Serif with Medium and Bold at 800", async () => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, SERIF_BOLD_SHEET];
    try {
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: stubApi(),
      });
      await openGoogle(el);
      await flush(el);
      const google = el.shadowRoot!.querySelector<HTMLElement>(
        "wt-button[data-test=google-login]",
      )!;
      const style = getComputedStyle(google.shadowRoot!.querySelector("button")!);
      expect(style.fontFamily).toMatch(/^"Google Sans", /);
      expect(style.fontWeight).toBe("500");
      expect(style.fontSize).toBe("14px");
      expect(getComputedStyle(el.shadowRoot!.querySelector(".screen")!).fontFamily).toMatch(
        /^ui-serif/,
      );
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== SERIF_BOLD_SHEET,
      );
    }
  });

  it("keeps the space above the Google page's own button that a primary button has", async () => {
    const el = await mountOn(openGoogle);
    const google = el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=google-login]")!;
    expect(getComputedStyle(google).marginTop).toBe(
      tokenValue(el, "margin-top", "var(--wt-space-4)"),
    );
  });

  it("loads Google Sans Medium for the Google button", async () => {
    await mountOn();
    expect(await document.fonts.load('500 14px "Google Sans"')).not.toHaveLength(0);
  });

  // Read from a screenshot: the G's foreignObject taints a canvas it is drawn into.
  it("paints Google's G in red, yellow, green and blue, not blank or in one colour", async () => {
    const el = await mountOn();
    const g = el.shadowRoot!.querySelector<HTMLImageElement>("[data-test=google-login] img")!;
    await g.decode();
    const shot = new Image();
    shot.src = `data:image/png;base64,${await page.screenshot({ element: g, save: false })}`;
    await shot.decode();
    const canvas = document.createElement("canvas");
    canvas.width = shot.naturalWidth;
    canvas.height = shot.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(shot, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, gr, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
      if (r > 200 && gr < 120 && b < 120) counts.red++;
      else if (r > 200 && gr > 150 && b < 80) counts.yellow++;
      else if (gr > 150 && r < 120 && b < 140) counts.green++;
      else if (b > 200 && r < 100 && gr < 160) counts.blue++;
    }
    for (const count of Object.values(counts)) expect(count).toBeGreaterThanOrEqual(3);
  });

  it("draws Google's gradient G from the download bundle, not the old flat one", async () => {
    const el = await mountOn();
    const src = el.shadowRoot!.querySelector("[data-test=google-login] img")!.getAttribute("src")!;
    const svg = await (await fetch(src)).text();
    expect(svg).toContain("conic-gradient");
    expect(svg).toContain("M29.3987 18.1814");
  });

  it.each([1280, 390])(
    "puts I've forgotten my password under the password field, at the card's right, above Log in (%ipx)",
    async (width) => {
      await page.viewport(width, 900);
      const el = await mountOn(openPassword);
      const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-test=reset-by-email]")!;
      expect(link).not.toBeNull();
      expect(link.textContent!.trim()).toBe(t("login.reset_by_email"));
      const box = link.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(field(el, "password").getBoundingClientRect().bottom);
      expect(box.bottom).toBeLessThanOrEqual(
        el.shadowRoot!.querySelector("[data-test=submit]")!.getBoundingClientRect().top,
      );
      expect(Math.abs(box.right - contentBox(el).right)).toBeLessThanOrEqual(1);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    },
  );

  it.each([
    ["email", undefined],
    ["passkey", openPasskey],
    ["Google", openGoogle],
  ] as const)("does not offer I've forgotten my password on the %s page", async (_step, open) => {
    const el = await mountOn(open);
    expect(el.shadowRoot!.querySelector("[data-test=reset-by-email]")).toBeNull();
  });

  it.each([1280, 390])(
    "puts a refusal's message on its own line above the primary button, from the card's left (%ipx)",
    async (width) => {
      await page.viewport(width, 900);
      const api = stubApi({
        passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.challenge_expired" }),
      });
      const el = await mountOn(openPasskey, api);
      click(el, "passkey-login");
      await flush(el);
      const message = (await bottomMessageOf(el))!;
      expect(message.textContent!.trim()).toBe(codeMessage("passkey.challenge_expired"));
      const box = message.getBoundingClientRect();
      const primary = el.shadowRoot!.querySelector("wt-button[data-test=passkey-login]")!;
      expect(message.nextElementSibling).toBe(primary);
      const button = primary.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(button.top);
      expect(Math.abs(box.left - contentBox(el).left)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.right - contentBox(el).right)).toBeLessThanOrEqual(1);
      expect(getComputedStyle(message).textAlign).toBe("start");
    },
  );

  it.each([1280, 390])(
    "keeps the whole of Log in clear of Send a new temporary password, 4 px under it (%ipx)",
    async (width) => {
      await page.viewport(width, 900);
      const el = await mountOn(openPassword);
      click(el, "reset-by-email");
      await flush(el);
      const submit = el.shadowRoot!.querySelector("[data-test=submit]")!;
      const resend = el.shadowRoot!.querySelector("[data-test=resend-reset]")!;
      const button = submit.getBoundingClientRect();
      const middle = button.left + button.width / 2;
      for (const y of [button.top + 1, button.bottom - 4, button.bottom - 1])
        expect(el.shadowRoot!.elementFromPoint(middle, y)).toBe(submit);
      const link = resend.getBoundingClientRect();
      expect(link.top - button.bottom).toBeCloseTo(4, 0);
      expect(link.width).toBeCloseTo(button.width, 0);
    },
  );

  it.each([1280, 390])(
    "on the code step, puts the code switch under the field at the right, Back at the bottom left and Log in at the bottom right (%ipx)",
    async (width) => {
      await page.viewport(width, 900);
      const el = await openFactor();
      const content = contentBox(el);
      const heading = el.shadowRoot!.querySelector("h1")!;
      const chosen = el.shadowRoot!.querySelector("[data-test=login-context]")!;
      expect(
        heading.compareDocumentPosition(chosen) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const link = el.shadowRoot!.querySelector<HTMLElement>("a[data-test=switch-factor]")!;
      const linkBox = link.getBoundingClientRect();
      const back = el.shadowRoot!.querySelector("[data-test=back-to-password]")!;
      const submit = el.shadowRoot!.querySelector("[data-test=submit-factor]")!;
      expect(back.getAttribute("slot")).toBe("cancel");
      expect(linkBox.top).toBeGreaterThanOrEqual(
        field(el, "one-time-code").getBoundingClientRect().bottom,
      );
      expect(linkBox.bottom).toBeLessThanOrEqual(back.getBoundingClientRect().top);
      expect(Math.abs(linkBox.right - content.right)).toBeLessThanOrEqual(1);
      expect(linkBox.height).toBeGreaterThanOrEqual(44);
      expect(linkBox.width).toBeGreaterThanOrEqual(44);
      expect(Math.abs(back.getBoundingClientRect().left - content.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(submit.getBoundingClientRect().right - content.right)).toBeLessThanOrEqual(1);
      expect(el.shadowRoot!.querySelector("ul")).toBeNull();
    },
  );
});

describe("login-screen: Google on the first page", () => {
  it("starts Google with no email typed, asking nothing about the address", async () => {
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    await flush(el);
    click(el, "google-login");
    await flush(el);
    expect(api.beginGoogleLogin).toHaveBeenCalledExactlyOnceWith();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
    expect(field(el, "email").error).toBe("");
  });

  it("shows the same choices whatever email is typed", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await flush(el);
    const controls = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test]")].map((c) => c.dataset.test);
    const empty = controls();
    expect(empty).toContain("google-login");
    for (const email of ["owner@example.com", "nobody@nowhere.test", "not-an-email"]) {
      input(el, "email", email);
      await el.updateComplete;
      expect(controls()).toEqual(empty);
    }
  });

  it("still starts Google after Continue was pressed with no email", async () => {
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    await flush(el);
    click(el, "continue");
    await el.updateComplete;
    const button = (test: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test=${test}]`)!;
    expect(field(el, "email").error).toBe(EMPTY_REQUIRED);
    expect(button("continue").disabled).toBe(true);
    expect(button("google-login").disabled).toBe(false);
    click(el, "google-login");
    await flush(el);
    expect(api.beginGoogleLogin).toHaveBeenCalledExactlyOnceWith();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
  });

  it("holds Continue while Google is starting", async () => {
    const begin = deferred<{ authorizationUrl: string }>();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi({ beginGoogleLogin: vi.fn().mockReturnValue(begin.promise) }),
      navigate: vi.fn(),
    });
    await flush(el);
    input(el, "email", "owner@example.com");
    click(el, "google-login");
    await el.updateComplete;
    const go = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=continue]",
    )!;
    expect(go.disabled).toBe(true);
    begin.resolve({ authorizationUrl: "https://accounts.google.test/login" });
    await flush(el);
  });

  it("does not sign in with an autofilled passkey the browser returns after Google was chosen", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const got = deferred<Credential | null>();
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(got.promise);
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
    const { signal } = vi.mocked(navigator.credentials.get).mock.calls[0]![0]!;
    await flush(el);
    click(el, "google-login");
    await flush(el);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
    expect(signal!.aborted).toBe(true);
    got.resolve(passkeyCredential());
    await flush(el);
    expect(api.passkeyAuthVerify).not.toHaveBeenCalled();
    expect(loggedIn).not.toHaveBeenCalled();
  });

  it("does not sign in when an autofilled passkey is confirmed after Google was chosen", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const verified = deferred<{ personId: string }>();
    const api = stubApi({ passkeyAuthVerify: vi.fn().mockReturnValue(verified.promise) });
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalled());
    await flush(el);
    click(el, "google-login");
    await flush(el);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
    verified.resolve({ personId: "p9" });
    await flush(el);
    expect(loggedIn).not.toHaveBeenCalled();
  });

  it("ignores Google while the passkey page's own prompt is pending", async () => {
    const got = deferred<Credential | null>();
    vi.mocked(navigator.credentials.get).mockReturnValueOnce(got.promise);
    const api = stubApi();
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await flush(el);
    await openPasskey(el);
    click(el, "passkey-login");
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
    await el.updateComplete;
    click(el, "google-login");
    await flush(el);
    expect(api.beginGoogleLogin).not.toHaveBeenCalled();
    got.resolve(passkeyCredential());
    await vi.waitFor(() => expect(loggedIn).toHaveBeenCalledTimes(1));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("offers passkey autofill again, never a passkey prompt, when Google cannot be started", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockImplementation(never);
    const api = stubApi({
      beginGoogleLogin: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
    await flush(el);
    click(el, "google-login");
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(2));
    for (const [request] of vi.mocked(navigator.credentials.get).mock.calls)
      expect(request).toEqual(expect.objectContaining({ mediation: "conditional" }));
    expect(await bottomOf(el)).toBe(codeMessage("connection.failed"));
    expect(field(el, "email")).not.toBeNull();
  });

  it("does not start passkey autofill while Google is starting, when Google was pressed before the autofill had", async () => {
    const supported = deferred<boolean>();
    conditionalMediationAvailable.mockReturnValue(supported.promise);
    const begin = deferred<{ authorizationUrl: string }>();
    const api = stubApi({ beginGoogleLogin: vi.fn().mockReturnValue(begin.promise) });
    const navigate = vi.fn();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api, navigate });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await el.updateComplete;
    expect(conditionalMediationAvailable).toHaveBeenCalledTimes(1);
    click(el, "google-login");
    await el.updateComplete;
    supported.resolve(true);
    await flush(el);
    await flush(el);
    expect(api.passkeyAuthOptions).not.toHaveBeenCalled();
    expect(navigator.credentials.get).not.toHaveBeenCalled();
    begin.resolve({ authorizationUrl: "https://accounts.google.test/login" });
    await flush(el);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("https://accounts.google.test/login");
    expect(navigator.credentials.get).not.toHaveBeenCalled();
    expect(loggedIn).not.toHaveBeenCalled();
  });

  it("keeps Google's refusal on screen when the autofill it restarts then fails", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    vi.mocked(navigator.credentials.get).mockImplementation(never);
    const api = stubApi({
      beginGoogleLogin: vi.fn().mockRejectedValue({ code: "google.invalid" }),
      passkeyAuthOptions: vi
        .fn()
        .mockResolvedValueOnce({ challengeHandle: "h1", options: { challenge: "AQID" } })
        .mockRejectedValueOnce({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
    await flush(el);
    click(el, "google-login");
    await vi.waitFor(() => expect(api.passkeyAuthOptions).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(await bottomOf(el)).toBe(codeMessage("google.invalid"));
  });

  it.each([
    ["passkey.verification_failed", () => codeMessage("passkey.verification_failed")],
    ["passkey.not_registered", () => t("login.passkey_unknown")],
  ])(
    "shows the refusal (%s) of a passkey picked from the autofill Google's refusal restarts, not Google's",
    async (code, message) => {
      conditionalMediationAvailable.mockResolvedValue(true);
      vi.mocked(navigator.credentials.get).mockImplementationOnce(never);
      const api = stubApi({
        beginGoogleLogin: vi.fn().mockRejectedValue({ code: "google.invalid" }),
        passkeyAuthVerify: vi.fn().mockRejectedValue({ code }),
      });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalledTimes(1));
      await flush(el);
      click(el, "google-login");
      await vi.waitFor(() => expect(api.passkeyAuthVerify).toHaveBeenCalledTimes(1));
      await flush(el);
      await flush(el);
      expect(navigator.credentials.get).toHaveBeenCalledTimes(2);
      expect(await bottomOf(el)).toBe(message());
    },
  );

  it("offers the autofill once, from Google's refusal, when the browser's support answer was held back", async () => {
    const supported = deferred<boolean>();
    conditionalMediationAvailable.mockReturnValue(supported.promise);
    vi.mocked(navigator.credentials.get).mockImplementation(never);
    const api = stubApi({
      beginGoogleLogin: vi.fn().mockRejectedValue({ code: "google.invalid" }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    await el.updateComplete;
    expect(conditionalMediationAvailable).toHaveBeenCalledTimes(1);
    click(el, "google-login");
    await vi.waitFor(() => expect(conditionalMediationAvailable).toHaveBeenCalledTimes(2));
    supported.resolve(true);
    await vi.waitFor(() => expect(navigator.credentials.get).toHaveBeenCalled());
    await flush(el);
    await flush(el);
    expect(api.passkeyAuthOptions).toHaveBeenCalledTimes(1);
    expect(navigator.credentials.get).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mediation: "conditional" }),
    );
    expect(await bottomOf(el)).toBe(codeMessage("google.invalid"));
  });

  it("with Remember ticked, carries the consent to Google without an email", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi(),
      navigate: vi.fn(),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=remember-email]")!.click();
    click(el, "google-login");
    await flush(el);
    expect(JSON.parse(sessionStorage.getItem("waitron-google-login-preference")!)).toEqual({
      expiresAt: expect.any(Number),
    });
  });

  it("with Remember unticked, carries no consent and forgets the saved shortcut", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: stubApi(),
      navigate: vi.fn(),
    });
    await flush(el);
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "old@example.com", method: "passkey" }),
    );
    sessionStorage.setItem(
      "waitron-google-login-preference",
      JSON.stringify({ expiresAt: Date.now() + 60_000 }),
    );
    click(el, "google-login");
    await flush(el);
    expect(sessionStorage.getItem("waitron-google-login-preference")).toBeNull();
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
  });
});

describe("login-screen: a passkey Waitron no longer holds", () => {
  const OPTIONS = { challengeHandle: "h1", options: { challenge: "AQID", rpId: "localhost" } };
  function browserWithUnknownSignal(unknown?: ReturnType<typeof vi.fn>) {
    vi.stubGlobal(
      "PublicKeyCredential",
      unknown === undefined
        ? class {
            static isConditionalMediationAvailable = conditionalMediationAvailable;
          }
        : class {
            static isConditionalMediationAvailable = conditionalMediationAvailable;
            static signalUnknownCredential = unknown;
          },
    );
  }
  const refusing = (code: string) =>
    stubApi({
      passkeyAuthOptions: vi.fn().mockResolvedValue(OPTIONS),
      passkeyAuthVerify: vi.fn().mockRejectedValue({ code }),
    });

  it("asks the browser to forget the passkey it offered and says so", async () => {
    const unknown = vi.fn().mockResolvedValue(undefined);
    browserWithUnknownSignal(unknown);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: refusing("passkey.not_registered"),
    });
    await openPasskey(el);
    click(el, "passkey-login");
    await vi.waitFor(() => expect(unknown).toHaveBeenCalled());
    await flush(el);
    expect(unknown).toHaveBeenCalledExactlyOnceWith({
      rpId: "localhost",
      credentialId: "cred-abc",
    });
    expect(await bottomOf(el)).toBe(t("login.passkey_forgotten"));
  });

  it("says only that the passkey is no longer registered when the browser cannot be asked", async () => {
    browserWithUnknownSignal();
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: refusing("passkey.not_registered"),
    });
    await openPasskey(el);
    click(el, "passkey-login");
    await flush(el);
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.passkey_unknown"));
  });

  it("says only that the passkey is no longer registered when the browser refuses to be asked", async () => {
    browserWithUnknownSignal(vi.fn().mockRejectedValue(new TypeError("not base64url")));
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: refusing("passkey.not_registered"),
    });
    await openPasskey(el);
    click(el, "passkey-login");
    await flush(el);
    await flush(el);
    expect(await bottomOf(el)).toBe(t("login.passkey_unknown"));
  });

  it("asks the browser to forget a passkey offered in the email field too", async () => {
    conditionalMediationAvailable.mockResolvedValue(true);
    const unknown = vi.fn().mockResolvedValue(undefined);
    browserWithUnknownSignal(unknown);
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
      api: refusing("passkey.not_registered"),
    });
    await vi.waitFor(() => expect(unknown).toHaveBeenCalled());
    await flush(el);
    expect(unknown).toHaveBeenCalledExactlyOnceWith({
      rpId: "localhost",
      credentialId: "cred-abc",
    });
    expect(await bottomOf(el)).toBe(t("login.passkey_forgotten"));
  });

  it.each(["passkey.verification_failed", "passkey.challenge_expired"])(
    "asks the browser nothing on %s",
    async (code) => {
      const unknown = vi.fn().mockResolvedValue(undefined);
      browserWithUnknownSignal(unknown);
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", {
        api: refusing(code),
      });
      await openPasskey(el);
      click(el, "passkey-login");
      await flush(el);
      await flush(el);
      expect(await bottomOf(el)).toBe(codeMessage(code));
      expect(unknown).not.toHaveBeenCalled();
    },
  );
});

describe("login-screen: chosen email", () => {
  it("draws the address in an outlined box as wide as the password field, with Change as a link at its trailing edge", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPassword(el, "bea@x.com");
    const address = page.getByText("bea@x.com", { exact: true });
    await expect.element(address).toBeVisible();
    const chip = address.element().closest<HTMLElement>(".login-context")!;
    const box = chip.getBoundingClientRect();
    const password = field(el, "password").getBoundingClientRect();
    expect(Math.abs(box.left - password.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - password.width)).toBeLessThanOrEqual(1);
    const style = getComputedStyle(chip);
    expect(style.borderTopStyle).toBe("solid");
    expect(style.borderTopWidth).toBe("1px");

    const change = el.shadowRoot!.querySelector<import("@waitron/ui").WtButton>(
      "wt-button[data-test=change-account]",
    )!;
    expect(chip.contains(change)).toBe(true);
    expect(change.variant).toBe("link");
    expect(change.querySelector("svg")).toBeNull();
    const changeBox = change.getBoundingClientRect();
    expect(changeBox.left).toBeGreaterThan(box.left + box.width / 2);
    expect(box.right - changeBox.right).toBeLessThanOrEqual(
      parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth) + 1,
    );
  });

  it("wraps a long address within the sign-in card on a phone", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(320, 800);
    const email = "a.very.long.address.for.an.account@example.restaurant.test";
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPassword(el, email);
    const address = page.getByText(email, { exact: true });
    await expect.element(address).toBeVisible();
    const range = document.createRange();
    range.selectNodeContents(address.element());
    const lines = Array.from(range.getClientRects());
    const card = el.shadowRoot!.querySelector(".screen")!.getBoundingClientRect();
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every(({ left, right }) => left >= card.left && right <= card.right)).toBe(true);
    await expect
      .element(page.getByRole("button", { name: t("login.change_email"), exact: true }))
      .toBeVisible();
  });

  it("keeps one field named email, the hidden username for password managers", async () => {
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api: stubApi() });
    await openPassword(el, "bea@x.com");
    const named = el.shadowRoot!.querySelectorAll<HTMLInputElement>("[name=email]");
    expect(named).toHaveLength(1);
    expect(named[0]!.hasAttribute("data-autofill-username")).toBe(true);
    expect(named[0]!.value).toBe("bea@x.com");
  });

  it("shows the invitation's address in the account box without a Change action", async () => {
    const { el } = await mountValidatedInvitation();
    await flush(el);
    await expect.element(page.getByText("new@example.test", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("textbox", { name: t("login.email") }))
      .not.toBeInTheDocument();
    expect(el.shadowRoot!.querySelector("[data-test=change-account]")).toBeNull();
  });
});

it.each(["en-GB", "es-ES"])(
  "keeps password sign-in usable after a passkey refusal (%s)",
  async (locale) => {
    const previousLocale = currentLocale();
    try {
      setLocale(locale);
      const api = stubApi({
        passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
      });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      const loggedIn: unknown[] = [];
      el.addEventListener("logged-in", (event) => loggedIn.push((event as CustomEvent).detail));
      await flush(el);
      await openPasskey(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
      await vi.waitFor(async () =>
        expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
      );
      if (locale === "en-GB") expect(await bottomOf(el)).not.toContain("administrator");
      expect(await bottomOf(el)).toBe(passkeyRefusalExpectedText[locale === "en-GB" ? "en" : "es"]);
      expect(loggedIn).toHaveLength(0);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!.click();
      await el.updateComplete;
      input(el, "password", "correct horse battery");
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
      await vi.waitFor(() => expect(loggedIn).toHaveLength(1));
      expect(loggedIn[0]).toMatchObject({ personId: "p1", loginMethod: "password" });
      expect(api.login).toHaveBeenCalledExactlyOnceWith({
        email: "owner@x.com",
        password: "correct horse battery",
      });
    } finally {
      setLocale(previousLocale);
    }
  },
);

it.each(["en-GB", "es-ES"])(
  "keeps password reset available after an explicit passkey refusal (%s)",
  async (locale) => {
    const previousLocale = currentLocale();
    try {
      setLocale(locale);
      const api = stubApi({
        passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
      });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await flush(el);
      await openPasskey(el, "owner@example.test");
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!,
      );
      await vi.waitFor(async () =>
        expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
      );
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=use-password]")!);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!,
      );
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=reset-sent]"))
        .not.toBeNull();
      expect(api.requestPasswordReset).toHaveBeenCalledExactlyOnceWith("owner@example.test");
      expect(el.shadowRoot!.querySelector("[data-test=reset-sent]")!.textContent).toContain(
        "owner@example.test",
      );
      expect(await bottomOf(el)).toBe("");
    } finally {
      setLocale(previousLocale);
    }
  },
);

it.each(["en-GB", "es-ES"])(
  "keeps the passkey retry available after a refusal (%s)",
  async (locale) => {
    const previousLocale = currentLocale();
    try {
      setLocale(locale);
      const api = stubApi({
        passkeyAuthVerify: vi
          .fn()
          .mockRejectedValueOnce({ code: "passkey.verification_failed" })
          .mockResolvedValue({ personId: "p1" }),
      });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      const loggedIn: unknown[] = [];
      el.addEventListener("logged-in", (event) => loggedIn.push((event as CustomEvent).detail));
      await flush(el);
      await openPasskey(el);
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!,
      );
      await vi.waitFor(async () =>
        expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
      );
      if (locale === "en-GB") expect(await bottomOf(el)).toBe("Could not verify the passkey.");
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!,
      );
      await expect.poll(() => loggedIn.length).toBe(1);
      expect(loggedIn[0]).toMatchObject({ personId: "p1", loginMethod: "passkey" });
      expect(api.passkeyAuthVerify).toHaveBeenCalledTimes(2);
    } finally {
      setLocale(previousLocale);
    }
  },
);

it.each(["en-GB", "es-ES"])(
  "keeps password reset available after an autofilled passkey refusal (%s)",
  async (locale) => {
    const previousLocale = currentLocale();
    try {
      setLocale(locale);
      conditionalMediationAvailable.mockResolvedValue(true);
      const api = stubApi({
        passkeyAuthVerify: vi.fn().mockRejectedValue({ code: "passkey.verification_failed" }),
      });
      const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
      await vi.waitFor(async () =>
        expect(await bottomOf(el)).toBe(codeMessage("passkey.verification_failed")),
      );
      expect(el.shadowRoot!.querySelector("[data-test=passkey-recovery-choices]")).toBeNull();
      input(el, "email", "owner@example.test");
      await el.updateComplete;
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!);
      await el.updateComplete;
      expect(field(el, "password")).not.toBeNull();
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=reset-by-email]")!,
      );
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=reset-sent]"))
        .not.toBeNull();
      expect(api.requestPasswordReset).toHaveBeenCalledExactlyOnceWith("owner@example.test");
      expect(await bottomOf(el)).toBe("");
    } finally {
      setLocale(previousLocale);
    }
  },
);

it("A403 offers passkey enrollment without asking for a name", async () => {
  const { el } = await mountPasskeyOffer();
  expect(el.shadowRoot!.querySelector("wt-input[name=passkey-name]")).toBeNull();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=setup-passkey]")!
      .disabled,
  ).toBe(false);
});

const codePage = { codeRequired: true, emailAvailable: true } as const;

it("outside, asks for the code separately and keeps just the password on refusal", async () => {
  const api = stubApi({
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
    login: vi.fn().mockResolvedValueOnce(codePage).mockRejectedValue({ code: "password.invalid" }),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  expect(field(el, "one-time-code")).toBeNull();
  await continueWithEmail(el);
  expect(field(el, "one-time-code")).toBeNull();
  input(el, "password", "correct horse");
  click(el, "submit");
  await flush(el);
  const credentials = { email: "owner@x.com", password: "correct horse" };
  expect(api.login).toHaveBeenCalledExactlyOnceWith({ ...credentials, codeRequest: "login" });
  expect(field(el, "password")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain(t("login.code_help"));
  expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent).toContain(
    t("login.code_help"),
  );
  expect(field(el, "one-time-code").shadowRoot!.querySelector("input")!.inputMode).toBe("numeric");
  click(el, "submit-factor");
  await flush(el);
  expect(api.login).toHaveBeenCalledOnce();
  expect(field(el, "one-time-code").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "one-time-code").shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(await bottomOf(el)).toBe("");
  input(el, "one-time-code", "123456");
  await el.updateComplete;
  click(el, "submit-factor");
  await flush(el);
  expect(api.login).toHaveBeenLastCalledWith({ ...credentials, totp: "123456" });
  expect(await bottomOf(el)).toBe(t("login.failed"));
  expect(field(el, "one-time-code").value).toBe("");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field(el, "one-time-code")));
  click(el, "back-to-password");
  await flush(el);
  expect(field(el, "password").value).toBe("correct horse");
});

it("outside, waits a minute after each code request and resends without the typed code", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const api = stubApi({
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
    login: vi.fn().mockResolvedValue(codePage),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await openPassword(el);
  input(el, "password", "correct horse");
  click(el, "submit");
  await flush(el);
  const resend = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=resend-code]");
  expect(resend()?.textContent).toContain("60");
  click(el, "switch-factor");
  await flush(el);
  expect(resend()).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain(t("login.code_help"));
  expect(field(el, "one-time-code").shadowRoot!.querySelector("input")!.inputMode).toBe("");
  click(el, "switch-factor");
  await flush(el);
  input(el, "one-time-code", "123456");
  await vi.advanceTimersByTimeAsync(59000);
  expect(resend()?.hasAttribute("disabled")).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(resend()?.textContent).toContain(t("login.code_resend"));
  click(el, "resend-code");
  await flush(el);
  expect(api.login).toHaveBeenLastCalledWith({
    email: "owner@x.com",
    password: "correct horse",
    codeRequest: "resend",
  });
  expect(resend()?.textContent).toContain("60");
  expect(field(el, "one-time-code").value).toBe("");
});

it.each(["saved", "new"])(
  "outside reset keeps %s consent to remember the email",
  async (consent) => {
    const email = "owner@x.com";
    if (consent === "saved")
      localStorage.setItem(
        "waitron-login-preference",
        JSON.stringify({ email, method: "password" }),
      );
    const api = stubApi({
      getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
      login: vi.fn().mockResolvedValue({ changeRequired: "password_reset" }),
      completePasswordResetByCode: vi
        .fn()
        .mockResolvedValue({ authenticated: true, personId: "p1", offerPasskey: true }),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    if (consent === "new") {
      click(el, "remember-email");
      await continueWithEmail(el);
    }
    input(el, "password", "K7MQ-4XPD-9RTW");
    click(el, "submit");
    await flush(el);
    input(el, "new-password", "replacement");
    input(el, "repeat-password", "replacement");
    click(el, "save-reset-password");
    await flush(el);
    click(el, "skip-passkey");
    await flush(el);
    expect(loggedIn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        detail: expect.objectContaining({
          rememberEmail: true,
          ...(consent === "saved" ? { rememberedEmail: email } : {}),
        }),
      }),
    );
  },
);

it.each([true, false])("outside reset signs in on Save (offer %s)", async (offerPasskey) => {
  const api = stubApi({
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
    login: vi
      .fn()
      .mockResolvedValueOnce(codePage)
      .mockResolvedValue({ changeRequired: "password_reset" }),
    completePasswordResetByCode: vi
      .fn()
      .mockRejectedValueOnce({ code: "password.invalid" })
      .mockResolvedValue({ authenticated: true, personId: "p1", offerPasskey }),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  const loggedIn = vi.fn();
  el.addEventListener("logged-in", loggedIn);
  await openPassword(el);
  input(el, "password", "K7MQ-4XPD-9RTW");
  click(el, "submit");
  await flush(el);
  click(el, "switch-factor");
  await flush(el);
  input(el, "one-time-code", "my-recovery-code");
  click(el, "submit-factor");
  await flush(el);
  expect(api.login).toHaveBeenCalledWith({
    email: "owner@x.com",
    password: "K7MQ-4XPD-9RTW",
    recoveryCode: "my-recovery-code",
  });
  expect(field(el, "one-time-code")).toBeNull();
  input(el, "new-password", "replacement");
  input(el, "repeat-password", "replacement");
  click(el, "save-reset-password");
  await flush(el);
  const credentials = { email: "owner@x.com", code: "K7MQ-4XPD-9RTW", password: "replacement" };
  expect(api.completePasswordResetByCode).toHaveBeenCalledExactlyOnceWith(credentials);
  expect(loggedIn).not.toHaveBeenCalled();
  expect(await bottomOf(el)).toBe(t("login.failed"));
  expect(field(el, "new-password")).toBeNull();
  expect(field(el, "password").value).toBe("");
  expect(field(el, "one-time-code")).toBeNull();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field(el, "password")));
  input(el, "password", "K7MQ-4XPD-9RTW");
  click(el, "submit");
  await flush(el);
  input(el, "new-password", "replacement");
  input(el, "repeat-password", "replacement");
  click(el, "save-reset-password");
  await flush(el);
  expect(api.completePasswordResetByCode).toHaveBeenLastCalledWith(credentials);
  expect(api.login).toHaveBeenCalledTimes(3);
  expect(!!el.shadowRoot!.querySelector("[data-test=setup-passkey]")).toBe(offerPasskey);
  if (offerPasskey) {
    click(el, "skip-passkey");
    await flush(el);
  }
  expect(loggedIn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      detail: {
        personId: "p1",
        accountSetup: false,
        loginMethod: "password",
        rememberEmail: false,
      },
    }),
  );
});

it("outside, adds the offered passkey using only the signed-in session", async () => {
  const api = stubApi({
    ...passkeyRegistrationStubs(),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
    login: vi
      .fn()
      .mockResolvedValueOnce(codePage)
      .mockResolvedValue({ personId: "p1", offerPasskey: true }),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await openPassword(el);
  input(el, "password", "correct horse");
  click(el, "submit");
  await flush(el);
  input(el, "one-time-code", "123456");
  click(el, "submit-factor");
  await flush(el);
  click(el, "setup-passkey");
  await vi.waitFor(() => expect(api.passkeyRegisterVerify).toHaveBeenCalledOnce());
  expect(api.confirmFreshSignIn).not.toHaveBeenCalled();
  expect(api.passkeyRegisterOptions).toHaveBeenCalledExactlyOnceWith({});
});

it("retries a failed configuration read before sending an outside password", async () => {
  const api = stubApi({
    login: vi.fn().mockResolvedValue({ ...codePage, emailAvailable: false }),
    getGoogleConfig: vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ configured: false, outside: true }),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await continueWithEmail(el);
  input(el, "password", "correct horse");
  click(el, "submit");
  await flush(el);
  expect(api.login).toHaveBeenCalledWith(
    expect.objectContaining({ codeRequest: "login", password: "correct horse" }),
  );
  expect(el.shadowRoot!.textContent).toContain(t("login.code_help_no_email"));
  expect(el.shadowRoot!.querySelector("[data-test=resend-code]")).toBeNull();
});

it("outside, hides resend through the temporary password lifetime and then sends again", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const api = stubApi({
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
  });
  const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
  await openPassword(el);
  click(el, "reset-by-email");
  await flush(el);
  vi.setSystemTime(Date.now() + 599_000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(el.shadowRoot!.querySelector("[data-test=resend-reset]")).toBeNull();
  vi.setSystemTime(Date.now() + 59_000);
  await vi.advanceTimersByTimeAsync(1000);
  click(el, "resend-reset");
  await flush(el);
  expect(api.requestPasswordReset).toHaveBeenCalledTimes(2);
});

it.each(["submit", "submit-factor", "passkey-login", "save-reset-password"])(
  "outside, shows progress on %s without disabling focus",
  async (action) => {
    const api = stubApi({
      getGoogleConfig: vi.fn().mockResolvedValue({ configured: false, outside: true }),
      login: vi.fn(never),
      passkeyAuthOptions: vi.fn(never),
      completePasswordResetByCode: vi.fn(never),
    });
    const { el } = await mountWidget<LoginScreen>("dashboard-login-screen", { api });
    if (action === "passkey-login") await openPasskey(el);
    else {
      await openPassword(el);
      input(el, "password", "012345");
      if (action === "submit-factor") {
        vi.mocked(api.login).mockResolvedValueOnce(codePage);
        click(el, "submit");
        await flush(el);
        input(el, "one-time-code", "123456");
      }
      if (action === "save-reset-password") {
        vi.mocked(api.login).mockResolvedValueOnce({ changeRequired: "password_reset" });
        click(el, "submit");
        await flush(el);
        input(el, "new-password", "replacement");
        input(el, "repeat-password", "replacement");
      }
    }
    click(el, action);
    await flush(el);
    expect(
      el.shadowRoot!.querySelector(`[data-test=${action}][loading]:not([disabled])`),
    ).not.toBeNull();
  },
);
