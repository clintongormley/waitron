import { paidOrder } from "./widgets/order-detail-dialog.test-fixture.js";
import { html } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LiveData, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { draftScopeFor, navigationGuardFor } from "@waitron/ui";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { LoginScreen } from "./screens/login-screen.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  cleanupWidgets,
  firstInAlertRows,
  focusInAlertRows,
  mountWidget,
} from "./widgets/test-helpers.js";
import type { PaymentsScreen } from "./screens/payments-screen.js";
import "./widgets/menu-delete-dialog.js";
import {
  FUTURE_DATE,
  NAMES_DESCRIPTION,
  filingRefusalAlert,
  filingSummaryAlert,
  overview,
  refusedCase,
} from "@waitron/dashboard-modules/src/testing/fiscal-filing.js";

const contexts: DashboardModuleContext[] = [];
/** What the test module draws in place of its empty surface, when a case sets it. */
let evidenceView: ((ctx: DashboardModuleContext) => unknown) | undefined;
vi.mock("@waitron/dashboard-modules", async (original) => ({
  ...(await original<typeof import("@waitron/dashboard-modules")>()),
  DASHBOARD_MODULES: [
    ...(await original<typeof import("@waitron/dashboard-modules")>()).DASHBOARD_MODULES.filter(
      (entry) => entry.module === "fiscal-verifactu",
    ),
    {
      module: "test-evidence",
      strings: {
        en: { "nav.test-evidence": "Evidence" },
        es: { "nav.test-evidence": "Evidencia" },
      },
      screen: {
        id: "test-evidence",
        navLabelKey: "nav.test-evidence",
        group: "operations",
        order: 0,
        requiresPermission: "system.manage",
        readPermission: "fiscal.view",
      },
      create(ctx: DashboardModuleContext) {
        contexts.push(ctx);
        return {
          render: () =>
            evidenceView?.(ctx) ??
            html`<p data-test="evidence-surface">Empty evidence surface</p>
              <wt-button
                data-test="evidence-sign-in"
                @click=${() => void ctx.permissionContinuation?.signIn({ title: "permission_sign_in.cloud", permission: "system.manage", signal: new AbortController().signal })}
                >Sign in</wt-button
              >`,
        };
      },
    },
  ],
}));

const originalLocale = currentLocale();
beforeEach(() => {
  contexts.length = 0;
  evidenceView = undefined;
  localStorage.clear();
  sessionStorage.clear();
  setLocale("en-GB");
  vi.stubGlobal(
    "PublicKeyCredential",
    class {
      static isConditionalMediationAvailable = async () => false;
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  setLocale(originalLocale);
});

function held<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function identity(permissions = ["fiscal.view"], personId = "reader") {
  return {
    personId,
    displayName: "Reader",
    roleIds: ["manager" as const],
    email: `${personId}@example.test`,
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName: "Test venue",
    modules: ["test-evidence"],
    permissions,
    sessionExpiresInSeconds: 1800,
    sessionIdleTimeoutSeconds: 1800,
  };
}
async function mountShell(
  path: string,
  permissions = ["fiscal.view"],
  screenApi: Partial<DashboardApi> = {},
  request = vi.fn(async () => ({}) as never),
  modules = ["test-evidence"],
) {
  let me = { ...identity(permissions), modules };
  const getMe = vi.fn<DashboardApi["getMe"]>(async () => me);
  const login = vi.fn<DashboardApi["login"]>(async () => ({
    personId: "untrusted-login-detail",
    offerPasskey: true,
  }));
  const logout = vi.fn();
  const api = {
    getMe,
    login,
    logout,
    liveData: new LiveData(),
    getGoogleConfig: async () => ({ configured: false }),
    getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: async () => ({ release: null, build: "test" }),
    getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    forgetLocales: () => {},
    getLocales: async () => ({
      locales: [{ code: "en-GB", label: "English" }],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
      venueName: "Test venue",
    }),
    listAlerts: async () => ({ visible: false, alerts: [] }),
    getDiskStop: async () => ({ stopped: false, deleted: null }),
    ...screenApi,
  } as unknown as DashboardApi;
  history.replaceState(null, "", path);
  const { el: app } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
  return {
    app,
    api,
    getMe,
    login,
    logout,
    request,
    setMe: (next: ReturnType<typeof identity>) => {
      me = next;
    },
  };
}
it.each([true, undefined] as const)(
  "passes guest booking availability (%s) to modules",
  async (enabled) => {
    const me = enabled ? { ...identity(), guestBooking: true as const } : identity();
    await mountShell("/test-evidence", undefined, { getMe: async () => me });
    await vi.waitFor(() => expect(contexts.length).toBeGreaterThan(0));
    expect(contexts.at(-1)!.guestBooking).toBe(enabled);
  },
);

async function mount(path = "/test-evidence") {
  const shell = await mountShell(path);
  await vi.waitFor(() =>
    expect(shell.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).not.toBeNull(),
  );
  const continuation = contexts.at(-1)!.permissionContinuation;
  expect(continuation).toBeDefined();
  return { ...shell, continuation: continuation! };
}
const loginScreen = (app: DashboardApp) =>
  app.shadowRoot!.querySelector<LoginScreen>("dashboard-login-screen")!;
const dialog = (app: DashboardApp) =>
  app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    "[data-test=permission-sign-in]",
  );
async function fillLogin(app: DashboardApp) {
  const screen = loginScreen(app);
  await vi.waitFor(() => expect(screen?.shadowRoot?.querySelector("[name=email]")).not.toBeNull());
  const email =
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=email]")!;
  await email.updateComplete;
  await userEvent.fill(email.shadowRoot!.querySelector("input")!, "administrator@example.test");
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
  await screen.updateComplete;
  const password =
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=password]")!;
  await password.updateComplete;
  await userEvent.fill(password.shadowRoot!.querySelector("input")!, "synthetic-secret-731");
  await screen.updateComplete;
  return screen;
}
async function begin(h: Awaited<ReturnType<typeof mount>>) {
  const controller = new AbortController();
  const result = h.continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "system.manage",
    signal: controller.signal,
  });
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));
  return { controller, result };
}

it.each([
  ["node.manage", "cloud", "an administrator to change Waitron Cloud"],
  ["menu.manage", "cloud", "a manager to change Waitron Cloud"],
  ["system.manage", "certificate", "a manager to validate this certificate"],
  ["booking.manage", "keep", "a manager to keep this payment"],
] as const)("names the default role for %s", async (permission, action, expected) => {
  const h = await mount();
  const controller = new AbortController();
  const title = `permission_sign_in.${action}` as const;
  const result = h.continuation.signIn({ title, permission, signal: controller.signal });
  await vi.waitFor(() => expect(dialog(h.app)?.heading).toBe("Sign in as " + expected));
  controller.abort();
  await expect(result).resolves.toBe("stopped");
});

it("gives a read-only module an explicit local sign-in and Cancel preserves the current session/surface", async () => {
  const h = await mount();
  const before = h.continuation.snapshot();
  const { controller, result } = await begin(h);
  expect(h.continuation.snapshot().accountGeneration).toBeGreaterThan(before.accountGeneration);
  expect(dialog(h.app)!.heading).toBe("Sign in as a manager to change Waitron Cloud");
  expect(dialog(h.app)!.querySelector("p")).toBeNull();
  controller.abort();
  await expect(result).resolves.toBe("stopped");
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  expect(h.continuation.snapshot()).toMatchObject({
    authenticated: true,
    permissions: ["fiscal.view"],
  });
  expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).not.toBeNull();
  expect(h.logout).not.toHaveBeenCalled();
  expect(h.request).not.toHaveBeenCalled();
});

it("offers a visible keyboard Cancel and ignores an old dialog close after reopening", async () => {
  const h = await mount();
  const first = await begin(h);
  const oldDialog = dialog(h.app)!;
  const stop = oldDialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=permission-stop]",
  )!;
  await stop.updateComplete;
  expect(stop.textContent!.trim()).toBe("Cancel");
  expect(stop.shadowRoot!.querySelector("button")!.checkVisibility()).toBe(true);
  await userEvent.click(stop.shadowRoot!.querySelector("button")!);
  await expect(first.result).resolves.toBe("stopped");
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  const second = await begin(h);
  oldDialog.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await h.app.updateComplete;
  expect(dialog(h.app)?.open).toBe(true);
  second.controller.abort();
  await expect(second.result).resolves.toBe("stopped");
});

it.each(["other-account", "same-account", "no-privilege"] as const)(
  "rebuilds %s rights from getMe and returns an empty fresh module without replay",
  async (kind) => {
    const h = await mount();
    const snapshots: unknown[] = [];
    const unsubscribe = h.continuation.subscribe((snapshot) => snapshots.push(snapshot));
    const { result } = await begin(h);
    const screen = await fillLogin(h.app);
    h.setMe(
      identity(
        kind === "no-privilege" ? ["fiscal.view"] : ["fiscal.view", "system.manage"],
        kind === "other-account" ? "administrator" : "reader",
      ),
    );
    const nativePassword = screen
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=password]")!
      .shadowRoot!.querySelector("input")!;
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await expect(result).resolves.toBe("signed-in");
    await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
    expect(h.continuation.snapshot().permissions).toEqual(
      kind === "no-privilege" ? ["fiscal.view"] : ["fiscal.view", "system.manage"],
    );
    expect(contexts.length).toBeGreaterThan(1);
    expect(h.getMe).toHaveBeenLastCalledWith({ sessionErrors: "caller" });
    expect(nativePassword.value).toBe("");
    expect(h.logout).not.toHaveBeenCalled();
    expect(h.request).not.toHaveBeenCalled();
    expect(snapshots.length).toBeGreaterThan(1);
    unsubscribe();
  },
);

it.each(["success", "unavailable"] as const)(
  "Cancel during a submitted password reconciles %s settlement without replay and blocks another authentication",
  async (outcome) => {
    const h = await mount();
    const submitted = held<{ personId: string; offerPasskey: boolean }>();
    h.login.mockImplementation(() => submitted.promise);
    const { controller, result } = await begin(h);
    const screen = await fillLogin(h.app);
    const passwordField =
      screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=password]")!;
    const nativePassword = passwordField.shadowRoot!.querySelector("input")!;
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
    controller.abort();
    await expect(result).resolves.toBe("stopped");
    await passwordField.updateComplete;
    expect(nativePassword.value).toBe("");
    expect(h.continuation.snapshot().authenticated).toBe(false);
    expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).toBeNull();
    await expect(
      h.continuation.signIn({
        title: "permission_sign_in.cloud",
        permission: "system.manage",
        signal: new AbortController().signal,
      }),
    ).resolves.toBe("stopped");
    h.setMe(identity(["fiscal.view", "system.manage"], "actual-cookie-account"));
    if (outcome === "success")
      submitted.resolve({ personId: "discarded-login-event", offerPasskey: false });
    else submitted.reject({ code: "connection.failed" });
    await vi.waitFor(() => expect(h.continuation.snapshot().authenticated).toBe(true));
    expect(h.continuation.snapshot().permissions).toEqual(["fiscal.view", "system.manage"]);
    expect(dialog(h.app)).toBeNull();
    expect(h.logout).not.toHaveBeenCalled();
    expect(h.request).not.toHaveBeenCalled();
  },
);

it("keeps protected content cleared when post-Cancel reconciliation fails and offers Read again", async () => {
  const h = await mount();
  const submitted = held<{ personId: string; offerPasskey: boolean }>();
  h.login.mockImplementation(() => submitted.promise);
  const { controller } = await begin(h);
  const screen = await fillLogin(h.app);
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
  controller.abort();
  h.getMe.mockRejectedValueOnce({ code: "connection.failed" });
  submitted.resolve({ personId: "discarded", offerPasskey: false });
  await vi.waitFor(() =>
    expect(h.app.shadowRoot!.querySelector("[data-test=permission-read-again]")).not.toBeNull(),
  );
  expect(h.continuation.snapshot().authenticated).toBe(false);
  expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).toBeNull();
  h.setMe(identity(["fiscal.view", "system.manage"]));
  h.app.shadowRoot!.querySelector<HTMLElement>("[data-test=permission-read-again]")!.click();
  await vi.waitFor(() => expect(h.continuation.snapshot().authenticated).toBe(true));
  expect(h.request).not.toHaveBeenCalled();
});

it("a reset during submitted authentication prevents late reconciliation from restoring access", async () => {
  const h = await mount();
  const submitted = held<{ personId: string; offerPasskey: boolean }>();
  h.login.mockImplementation(() => submitted.promise);
  const { result } = await begin(h);
  const screen = await fillLogin(h.app);
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "node.reset" } }),
  );
  await expect(result).resolves.toBe("stopped");
  const reads = h.getMe.mock.calls.length;
  h.setMe(identity(["fiscal.view", "system.manage"], "late"));
  submitted.resolve({ personId: "late", offerPasskey: false });
  await Promise.resolve();
  await Promise.resolve();
  await h.app.updateComplete;
  expect(h.continuation.snapshot().authenticated).toBe(false);
  expect(h.getMe).toHaveBeenCalledTimes(reads);
  expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).toBeNull();
});

it("tracks an explicit passkey verification through Cancel without cancelling its session write", async () => {
  const h = await mount();
  const submitted = held<{ personId: string }>();
  const verify = vi.fn(() => submitted.promise);
  h.api.passkeyAuthOptions = vi.fn(async () => ({
    challengeHandle: "synthetic-handle",
    origin: location.origin,
    options: { challenge: "AQID" },
  }));
  h.api.passkeyAuthVerify = verify;
  const getCredential = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
    id: "synthetic-credential",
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
    toJSON: () => ({}),
  } as unknown as PublicKeyCredential);
  const { controller, result } = await begin(h);
  const screen = await fillLogin(h.app);
  expect(getCredential).not.toHaveBeenCalled();
  await screen.updateComplete;
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=passkey-login]")!.click();
  await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce());
  controller.abort();
  await expect(result).resolves.toBe("stopped");
  expect(h.continuation.snapshot().authenticated).toBe(false);
  h.setMe(identity(["fiscal.view", "system.manage"], "passkey-account"));
  submitted.resolve({ personId: "discarded" });
  await vi.waitFor(() =>
    expect(h.continuation.snapshot().permissions).toEqual(["fiscal.view", "system.manage"]),
  );
  expect(dialog(h.app)).toBeNull();
  expect(h.request).not.toHaveBeenCalled();
  expect(h.logout).not.toHaveBeenCalled();
});

it("ignores old account expiry and activity events but never ignores node reset", async () => {
  const h = await mount();
  const old = h.continuation.snapshot().accountGeneration;
  const { result } = await begin(h);
  const screen = await fillLogin(h.app);
  h.setMe(identity(["fiscal.view", "system.manage"], "next"));
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await result;
  const deadline = localStorage.getItem("waitron-management-session-deadline");
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", {
      detail: { code: "management_session.expired", generation: old },
    }),
  );
  window.dispatchEvent(new CustomEvent("waitron-session-active", { detail: { generation: old } }));
  await h.app.updateComplete;
  expect(h.continuation.snapshot()).toMatchObject({
    authenticated: true,
    permissions: ["fiscal.view", "system.manage"],
  });
  expect(localStorage.getItem("waitron-management-session-deadline")).toBe(deadline);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "node.reset", generation: old } }),
  );
  await vi.waitFor(() =>
    expect(h.app.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull(),
  );
  expect(h.continuation.snapshot().authenticated).toBe(false);
});

it("session invalidation never publishes cached authenticated rights in the new epoch", async () => {
  const h = await mount();
  const snapshots: ReturnType<typeof h.continuation.snapshot>[] = [];
  const unsubscribe = h.continuation.subscribe((snapshot) => snapshots.push(snapshot));
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  expect(snapshots.length).toBeGreaterThan(0);
  expect(
    snapshots.every((snapshot) => !snapshot.authenticated && snapshot.permissions.length === 0),
  ).toBe(true);
  unsubscribe();
});

it("a disconnected shell publishes no usable rights to its module subscribers", async () => {
  const h = await mount();
  const snapshots: ReturnType<typeof h.continuation.snapshot>[] = [];
  h.continuation.subscribe((snapshot) => snapshots.push(snapshot));
  h.app.remove();
  expect(snapshots.length).toBeGreaterThan(0);
  expect(
    snapshots.every((snapshot) => !snapshot.authenticated && snapshot.permissions.length === 0),
  ).toBe(true);
});

it("a delayed old-account session probe cannot replace the new identity or surface", async () => {
  const h = await mount();
  const oldProbe = held<ReturnType<typeof identity>>();
  h.getMe.mockImplementationOnce(() => oldProbe.promise);
  document.dispatchEvent(new Event("visibilitychange"));
  const { result } = await begin(h);
  const screen = await fillLogin(h.app);
  h.setMe(identity(["fiscal.view", "system.manage"], "next"));
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await result;
  const epoch = h.continuation.snapshot().accountGeneration;
  oldProbe.resolve(identity(["fiscal.view"], "old"));
  await Promise.resolve();
  await h.app.updateComplete;
  expect(h.continuation.snapshot()).toEqual({
    accountGeneration: epoch,
    authenticated: true,
    permissions: ["fiscal.view", "system.manage"],
  });
  expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).not.toBeNull();
});

it("a late old-account refusal cannot erase the current continuation's native password", async () => {
  const h = await mount();
  const old = h.continuation.snapshot().accountGeneration;
  const { controller, result } = await begin(h);
  const screen = await fillLogin(h.app);
  const password =
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=password]")!;
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", {
      detail: { code: "management_session.expired", generation: old },
    }),
  );
  await screen.updateComplete;
  expect(password.shadowRoot!.querySelector("input")!.value).toBe("synthetic-secret-731");
  expect(dialog(h.app)?.open).toBe(true);
  controller.abort();
  await expect(result).resolves.toBe("stopped");
});

it.each(["management_session.expired", "management_session.required", "person.suspended"])(
  "%s during continuation clears protected content and keeps sign-in at this surface",
  async (code) => {
    const h = await mount();
    const { controller, result } = await begin(h);
    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: {
          code,
          generation: h.continuation.snapshot().accountGeneration,
        },
      }),
    );
    await h.app.updateComplete;
    expect(dialog(h.app)?.open).toBe(true);
    expect(location.pathname).toBe("/test-evidence");
    expect(h.continuation.snapshot().authenticated).toBe(false);
    expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")).toBeNull();
    controller.abort();
    await expect(result).resolves.toBe("stopped");
    await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
    expect(h.app.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
    expect(h.logout).not.toHaveBeenCalled();
  },
);

it("same-account rights changes discard the previous screen instance and notify its epoch", async () => {
  const h = await mount();
  const previous = h.app.shadowRoot!.querySelector<HTMLElement>("[data-test=evidence-surface]")!;
  previous.textContent = "old account evidence";
  const epoch = h.continuation.snapshot().accountGeneration;
  h.setMe(identity(["fiscal.view", "system.manage"]));
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() =>
    expect(h.continuation.snapshot().accountGeneration).toBeGreaterThan(epoch),
  );
  await h.app.updateComplete;
  expect(h.app.shadowRoot!.querySelector("[data-test=evidence-surface]")!.textContent).toBe(
    "Empty evidence surface",
  );
  expect(previous.isConnected).toBe(false);
  expect(h.request).not.toHaveBeenCalled();
});

it("Cancel before submission preserves the existing idle expiry instead of dropping or extending it", async () => {
  const h = await mount();
  vi.useFakeTimers();
  h.setMe({ ...identity(), sessionExpiresInSeconds: 300, sessionIdleTimeoutSeconds: 1800 });
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(h.getMe).toHaveBeenCalledTimes(2));
  await h.app.updateComplete;
  const { controller, result } = await begin(h);
  controller.abort();
  await expect(result).resolves.toBe("stopped");
  expect(h.continuation.snapshot().authenticated).toBe(true);
  await vi.advanceTimersByTimeAsync(299_000);
  expect(h.continuation.snapshot().authenticated).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(h.continuation.snapshot().authenticated).toBe(false);
});

it("reconnects live updates for the preserved session's new epoch on sign-in start and Cancel", async () => {
  const h = await mount();
  const live = { start: vi.fn(), stop: vi.fn() };
  h.app.liveUpdates = live;
  const { controller, result } = await begin(h);
  expect(live.start).toHaveBeenCalledOnce();
  controller.abort();
  await expect(result).resolves.toBe("stopped");
  expect(live.start).toHaveBeenCalledTimes(2);
  expect(live.stop).not.toHaveBeenCalled();
});

it("asks the leave coordinator about another edited form before opening login", async () => {
  const h = await mount();
  const owner = document.createElement("div");
  h.app.shadowRoot!.append(owner);
  let value = "saved";
  const { scope: draft } = draftScopeFor(owner, {
    id: owner,
    current: () => value,
    snapshot: (current) => current,
    equal: (a, b) => a === b,
    restore: (saved) => {
      value = saved;
    },
  });
  value = "edited";
  draft.changed();
  const result = h.continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "system.manage",
    signal: new AbortController().signal,
  });
  await vi.waitFor(() =>
    expect(h.app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true),
  );
  expect(dialog(h.app)).toBeNull();
  h.app.shadowRoot!.querySelector("wt-unsaved-changes")!.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "keep" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect(result).resolves.toBe("stopped");
  expect(value).toBe("edited");
  draft.dispose();
});

it("Google carries only a nonsecret surface and returns to fresh server-derived content without replay", async () => {
  const h = await mount();
  h.api.getGoogleConfig = vi.fn(async () => ({ configured: true }));
  h.api.beginGoogleLogin = vi.fn(async () => ({
    authorizationUrl: "https://accounts.google.test/authorize",
  }));
  const { result } = await begin(h);
  const screen = loginScreen(h.app);
  const navigate = vi.fn();
  screen.navigate = navigate;
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector("[data-test=google-login]")).not.toBeNull(),
  );
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=google-login]")!.click();
  await vi.waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("https://accounts.google.test/authorize"),
  );
  const marker = sessionStorage.getItem("waitron-permission-return");
  expect(JSON.parse(marker!)).toEqual({ path: "/test-evidence" });
  cleanupWidgets();
  await expect(result).resolves.toBe("stopped");
  const returned = await mount("/?login=google");
  expect(location.pathname).toBe("/test-evidence");
  expect(location.search).toBe("");
  expect(sessionStorage.getItem("waitron-permission-return")).toBeNull();
  expect(dialog(returned.app)).toBeNull();
  expect(returned.request).not.toHaveBeenCalled();
});

const REFUND_REFUSED = {
  code: "authorization.not_permitted",
  params: { permission: "sale.refund" },
};
const STUCK_REFUND = {
  refundId: "br-1",
  billPaymentId: "bp-2",
  workingOrderId: "wo-2",
  orderNumber: 13,
  label: null,
  source: "device",
  deviceId: "device-1",
  deviceName: "Bar till",
  appliedAmount: "4.00",
  tipAmount: "0.50",
  reason: "Guest left",
  requestedAt: "2026-09-26T10:07:00.000Z",
  sentAt: "2026-09-26T10:08:00.000Z",
  sendCount: 1,
  provider: "sumup",
};

it("keeps the refund sign-in open on Check card payments while its password is checked", async () => {
  const resolveStuckBillRefund = vi.fn().mockRejectedValue(REFUND_REFUSED);
  const listStuckBillRefunds = vi.fn().mockResolvedValue([STUCK_REFUND]);
  const h = await mountShell("/check-card-payments", ["fiscal.view", "hardware.manage"], {
    listPaymentProviders: vi.fn().mockResolvedValue([]),
    listReaders: vi.fn().mockResolvedValue([]),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    listStuckBillPayments: vi.fn().mockResolvedValue([]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds,
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    resolveStuckBillRefund,
  });
  const screen = () => h.app.shadowRoot!.querySelector<PaymentsScreen>("dashboard-payments-screen");
  const inScreen = (selector: string) =>
    screen()?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  await vi.waitFor(() => expect(inScreen("[data-test=check-bill-refund-br-1]")).not.toBeNull());
  inScreen("[data-test=check-bill-refund-br-1]")!.click();
  await vi.waitFor(() => expect(inScreen("[data-test=confirm-bill-check]")).not.toBeNull());
  inScreen("[data-test=confirm-bill-check]")!.click();
  await vi.waitFor(() => expect(inScreen("[data-test=bill-permission-sign-in]")).not.toBeNull());
  const first = screen()!;
  inScreen("[data-test=bill-permission-sign-in]")!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = held<{ personId: string; offerPasskey: boolean }>();
  h.login.mockImplementation(() => submitted.promise);
  const login = await fillLogin(h.app);
  login.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
  await h.app.updateComplete;
  expect(dialog(h.app)?.open).toBe(true);

  h.setMe(identity(["fiscal.view", "hardware.manage", "sale.refund"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  await vi.waitFor(() => expect(inScreen("[data-test=check-bill-refund-br-1]")).not.toBeNull());
  expect(first.isConnected).toBe(false);
  expect(inScreen("[data-test=bill-permission-sign-in]")).toBeNull();
  expect(resolveStuckBillRefund).toHaveBeenCalledOnce();
  expect(h.logout).not.toHaveBeenCalled();
});

it("keeps the menu deletion sign-in open while its password is checked", async () => {
  const getMenuDeleteImpact = vi
    .fn()
    .mockResolvedValue({ productCount: 0, periods: [], defaultChoices: null, dependants: [] });
  const deleteMenu = vi.fn().mockRejectedValue({
    code: "authorization.not_permitted",
    params: { permission: "menu.manage" },
  });
  const api = { getMenuDeleteImpact, deleteMenu };
  evidenceView = (ctx) =>
    html`<dashboard-menu-delete-dialog
      .menu=${{ id: "winter", name: "Winter", kind: "menu" }}
      .api=${api}
      .permissionContinuation=${ctx.permissionContinuation}
    ></dashboard-menu-delete-dialog>`;
  const h = await mountShell("/test-evidence");
  const deleteDialog = () =>
    h.app.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
      "dashboard-menu-delete-dialog",
    );
  const shared = () => deleteDialog()?.shadowRoot?.querySelector("wt-delete-dialog") ?? null;
  const button = (name: string) =>
    shared()?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
      `[data-test="delete-${name}"]`,
    ) ?? null;
  await vi.waitFor(() => expect(button("confirm")?.disabled).toBe(false));
  button("confirm")!.click();
  await vi.waitFor(() => expect(button("secondary")).not.toBeNull());
  const first = deleteDialog()!;
  button("secondary")!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = held<{ personId: string; offerPasskey: boolean }>();
  h.login.mockImplementation(() => submitted.promise);
  const login = await fillLogin(h.app);
  login.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
  await h.app.updateComplete;
  expect(dialog(h.app)?.open).toBe(true);

  h.setMe(identity(["fiscal.view", "menu.manage"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  await vi.waitFor(() => expect(button("confirm")?.disabled).toBe(false));
  expect(first.isConnected).toBe(false);
  expect(deleteMenu).toHaveBeenCalledOnce();
  expect(h.logout).not.toHaveBeenCalled();
});

async function mountFilingCase(found = refusedCase(1100, NAMES_DESCRIPTION)) {
  const real = await vi.importActual<typeof import("@waitron/dashboard-modules")>(
    "@waitron/dashboard-modules",
  );
  const filing = real.DASHBOARD_MODULES.flatMap((module) => module.moreScreens ?? []).find(
    (entry) => entry.screen.id === "fiscal-filing",
  )!;
  const filingRequest = vi.fn<() => Promise<ReturnType<typeof overview>>>(async () =>
    overview({ cases: [found], totalCases: 1 }),
  );
  evidenceView = (ctx) =>
    filing
      .create({
        request: filingRequest as unknown as DashboardModuleContext["request"],
        permissionContinuation: ctx.permissionContinuation,
      })
      .render();
  const h = await mountShell("/test-evidence");
  const screen = () =>
    h.app.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<boolean> }>(
      "vf-fiscal-filing-screen",
    );
  const inScreen = <T extends HTMLElement>(selector: string) =>
    screen()?.shadowRoot?.querySelector<T>(selector) ?? null;
  const view = () => {
    const table = inScreen("wt-data-table[data-test=case-table]");
    return (
      table?.shadowRoot?.querySelector<HTMLElement>('tr[data-row-key="rec-1"] .row-activate') ??
      null
    );
  };
  await vi.waitFor(() => expect(view()).not.toBeNull());
  view()!.click();
  const putRight = () => inScreen<HTMLElementTagNameMap["wt-button"]>("[data-test=put-right]");
  await vi.waitFor(() => expect(putRight()?.textContent).toContain("Sign in as an administrator"));
  const details = () =>
    inScreen<HTMLElementTagNameMap["wt-modal"]>("wt-modal[data-test=case-details]");
  return { h, screen, inScreen, view, putRight, details, filingRequest };
}
function typeDescription(
  inScreen: <T extends HTMLElement>(selector: string) => T | null,
  typed: string,
) {
  const field = inScreen<HTMLElementTagNameMap["wt-textarea"]>(
    "wt-textarea[name=operationDescription]",
  )!;
  field.value = typed;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: typed }, bubbles: true, composed: true }),
  );
}
async function submitHeldLogin(h: Awaited<ReturnType<typeof mountShell>>) {
  const submitted = held<{ personId: string; offerPasskey: boolean }>();
  h.login.mockImplementation(() => submitted.promise);
  const login = await fillLogin(h.app);
  login.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
  await vi.waitFor(() => expect(h.login).toHaveBeenCalledOnce());
  await h.app.updateComplete;
  return submitted;
}

it("keeps the fiscal filing administrator sign-in open while its password is checked", async () => {
  const { h, screen, putRight } = await mountFilingCase();
  const first = screen()!;
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = await submitHeldLogin(h);
  expect(dialog(h.app)?.open).toBe(true);

  h.setMe(identity(["fiscal.view", "fiscal.remedy"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  await vi.waitFor(() => expect(screen()).not.toBeNull());
  expect(first.isConnected).toBe(false);
  expect(h.logout).not.toHaveBeenCalled();
});

it("reopens the fiscal filing case with its typed description after an administrator signs in", async () => {
  const { h, screen, inScreen, putRight, filingRequest } = await mountFilingCase();
  const typed = "Corrected meal description";
  typeDescription(inScreen, typed);
  const first = screen()!;
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = await submitHeldLogin(h);
  h.setMe(identity(["fiscal.view", "fiscal.remedy"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
  await vi.waitFor(() => expect(screen()).not.toBe(first));
  expect(first.isConnected).toBe(false);
  await vi.waitFor(() =>
    expect(
      inScreen<HTMLElementTagNameMap["wt-modal"]>("wt-modal[data-test=case-details]")?.open,
    ).toBe(true),
  );
  expect(
    inScreen<HTMLElementTagNameMap["wt-textarea"]>("wt-textarea[name=operationDescription]")?.value,
  ).toBe(typed);
  expect(putRight()?.textContent).toContain("Send the correction");
  expect(putRight()?.disabled).toBe(false);
  // One read of the page before the sign-in and one after; nothing was sent.
  expect(filingRequest).toHaveBeenCalledTimes(2);
});

it("reopens a replacement invoice's case with its chosen operation date after an administrator signs in", async () => {
  const { h, screen, inScreen, putRight, details } = await mountFilingCase(
    refusedCase(1112, FUTURE_DATE),
  );
  const date = () =>
    inScreen<HTMLElement>("wt-input[name=operationDate]")?.shadowRoot?.querySelector("input") ??
    null;
  const chosen = "2026-11-02";
  date()!.value = chosen;
  date()!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  const first = screen()!;
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = await submitHeldLogin(h);
  h.setMe(identity(["fiscal.view", "fiscal.remedy"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(screen()).not.toBe(first));
  await vi.waitFor(() => expect(details()?.open).toBe(true));
  await vi.waitFor(() => expect(date()?.value).toBe(chosen));
});

it("does not reopen the case for a sign-in that ends on an account without fiscal.remedy", async () => {
  const { h, screen, inScreen, view, putRight, details, filingRequest } = await mountFilingCase();
  typeDescription(inScreen, "Corrected meal description");
  const first = screen()!;
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = await submitHeldLogin(h);
  h.setMe(identity(["fiscal.view", "report.export"], "another"));
  submitted.resolve({ personId: "another", offerPasskey: false });
  await vi.waitFor(() => expect(screen()).not.toBe(first));
  await vi.waitFor(() => expect(filingRequest).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(view()).not.toBeNull());
  await screen()!.updateComplete;
  expect(details()?.open).toBe(false);
});

it("does not reopen the case on a later visit when the page was left during its first read", async () => {
  const { h, screen, inScreen, view, putRight, details, filingRequest } = await mountFilingCase();
  typeDescription(inScreen, "Corrected meal description");
  const first = screen()!;
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const submitted = await submitHeldLogin(h);
  const firstRead = held<ReturnType<typeof overview>>();
  filingRequest.mockImplementationOnce(() => firstRead.promise);
  h.setMe(identity(["fiscal.view", "fiscal.remedy"]));
  submitted.resolve({ personId: "reader", offerPasskey: false });
  await vi.waitFor(() => expect(screen()).not.toBe(first));
  await vi.waitFor(() => expect(filingRequest).toHaveBeenCalledTimes(2));

  const filingView = evidenceView;
  evidenceView = () => html`<p data-test="elsewhere">Another page</p>`;
  h.app.requestUpdate();
  await vi.waitFor(() => expect(screen()).toBeNull());
  firstRead.resolve(overview({ cases: [refusedCase(1100, NAMES_DESCRIPTION)], totalCases: 1 }));
  await Promise.resolve();

  evidenceView = filingView;
  h.app.requestUpdate();
  await vi.waitFor(() => expect(filingRequest).toHaveBeenCalledTimes(3));
  await vi.waitFor(() => expect(view()).not.toBeNull());
  await screen()!.updateComplete;
  expect(details()?.open).toBe(false);
});

it("does not reopen the case on a later visit when a passkey sign-in's page was left during its session read", async () => {
  const { h, screen, inScreen, view, putRight, details, filingRequest } = await mountFilingCase();
  typeDescription(inScreen, "Corrected meal description");
  putRight()!.click();
  await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));

  const read = held<ReturnType<typeof identity>>();
  h.getMe.mockImplementationOnce(() => read.promise);
  const reads = h.getMe.mock.calls.length;
  dialog(h.app)!
    .querySelector("dashboard-login-screen")!
    .dispatchEvent(new CustomEvent("logged-in"));
  await vi.waitFor(() => expect(h.getMe).toHaveBeenCalledTimes(reads + 1));
  expect(screen()).not.toBeNull();

  const leaving = navigationGuardFor(window)!.write("/alerts");
  const question = h.app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect(leaving).resolves.toBe("proceeded");
  await vi.waitFor(() => expect(screen()).toBeNull());
  read.resolve(identity(["fiscal.view", "fiscal.remedy"]));
  await vi.waitFor(() =>
    expect(contexts.at(-1)!.permissionContinuation!.snapshot().permissions).toContain(
      "fiscal.remedy",
    ),
  );

  const filingReads = filingRequest.mock.calls.length;
  await navigationGuardFor(window)!.write("/test-evidence");
  await vi.waitFor(() => expect(filingRequest).toHaveBeenCalledTimes(filingReads + 1));
  await vi.waitFor(() => expect(view()).not.toBeNull());
  await screen()!.updateComplete;
  expect(details()?.open).toBe(false);
});

const filingCasePath = "/fiscal-filing/case/rec-1";
const filingModules = ["fiscal-verifactu"];
const filingScreen = (app: DashboardApp) =>
  app.shadowRoot!.querySelector("vf-fiscal-filing-screen");
const filingRequestFor = () =>
  vi.fn(
    async () => overview({ cases: [refusedCase(1100, NAMES_DESCRIPTION)], totalCases: 1 }) as never,
  );

async function arriveAtFilingToast(
  arrivals: Awaited<ReturnType<DashboardApi["listAlerts"]>>["alerts"],
  previous: typeof arrivals = [],
  permissions = ["report.export", "fiscal.view"],
) {
  const listAlerts = vi.fn<DashboardApi["listAlerts"]>(async () => ({
    visible: true,
    alerts: previous,
  }));
  const { app, api } = await mountShell(
    "/test-evidence",
    permissions,
    { listAlerts },
    filingRequestFor(),
    [...filingModules, "test-evidence"],
  );
  await vi.waitFor(() =>
    expect(app.shadowRoot!.querySelector("dashboard-alerts-bell")?.alerts).toHaveLength(
      previous.length,
    ),
  );
  listAlerts.mockResolvedValue({ visible: true, alerts: arrivals });
  api.liveData.invalidate([{ type: "incidents" }]);
  const toast =
    app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-test=alert-toast]")!;
  await expect.poll(() => toast.open).toBe(true);
  await toast.updateComplete;
  return { app, api, listAlerts, toast, link: toast.querySelector<HTMLAnchorElement>("a[href]") };
}

it("links the first filing refusal, keeps the notice after Stay, and opens the case with Enter", async () => {
  const { app, toast, link } = await arriveAtFilingToast([
    filingSummaryAlert("rec-1"),
    filingRefusalAlert("rec-1"),
  ]);
  expect(toast.message).toContain("A required field is missing");
  expect(link?.getAttribute("href")).toBe(filingCasePath);
  expect(link?.textContent?.trim()).toBe("filing case");

  const owner = document.createElement("div");
  app.shadowRoot!.append(owner);
  let value = "saved";
  const { scope } = draftScopeFor(owner, {
    id: owner,
    current: () => value,
    snapshot: String,
    equal: (a, b) => a === b,
    restore: (saved) => {
      value = saved;
    },
  });
  value = "edited";
  scope.changed();
  await userEvent.click(link!);
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  await expect.poll(() => navigationGuardFor(window)?.hasPendingNavigation).toBe(false);
  expect(location.pathname).toBe("/test-evidence");
  expect(toast.open).toBe(true);

  value = "saved";
  scope.changed();
  const push = vi.spyOn(history, "pushState");
  link!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    expect(location.pathname).toBe(filingCasePath);
    expect(filingScreen(app)?.shadowRoot?.querySelector("[data-test=case-details]")).toHaveProperty(
      "open",
      true,
    );
  });
  expect(toast.open).toBe(false);
  expect(push).toHaveBeenCalledTimes(1);
  history.back();
  await expect.poll(() => location.pathname).toBe("/test-evidence");
});

it("keeps the first refusal visible when its filing case closes", async () => {
  const refusal = filingRefusalAlert("rec-1");
  const { api, listAlerts, toast, link } = await arriveAtFilingToast([
    filingSummaryAlert("rec-1"),
    refusal,
  ]);
  expect(toast.message).toContain("A required field is missing");
  expect(link?.getAttribute("href")).toBe(filingCasePath);

  listAlerts.mockResolvedValue({ visible: true, alerts: [refusal] });
  api.liveData.invalidate([{ type: "incidents" }]);
  await expect.poll(() => toast.querySelector("a[href]")).toBeNull();
  expect(toast.message).toContain("A required field is missing");
});

it.each(["pop-up", "bell"])(
  "opens a new filing case from the %s over the already-open list",
  async (source) => {
    const listAlerts = vi.fn<DashboardApi["listAlerts"]>(async () => ({
      visible: true,
      alerts: [],
    }));
    const filingRequest = filingRequestFor().mockResolvedValueOnce(
      overview({ cases: [], totalCases: 0 }) as never,
    );
    const { app, api } = await mountShell(
      "/fiscal-filing",
      ["report.export", "fiscal.view"],
      { listAlerts },
      filingRequest,
      filingModules,
    );
    await vi.waitFor(() =>
      expect(filingScreen(app)?.shadowRoot?.querySelector("[data-test=read-at]")).toBeTruthy(),
    );
    const bell = await vi.waitFor(() => {
      const element = app.shadowRoot!.querySelector("dashboard-alerts-bell");
      expect(element).not.toBeNull();
      return element!;
    });

    listAlerts.mockResolvedValue({ visible: true, alerts: [filingSummaryAlert("rec-1")] });
    api.liveData.invalidate([{ type: "incidents" }]);
    const toast = app.shadowRoot!.querySelector("[data-test=alert-toast]")!;
    await expect
      .poll(() => toast.querySelector("a[href]")?.getAttribute("href"))
      .toBe(filingCasePath);
    if (source === "bell") {
      await userEvent.click(toast.shadowRoot!.querySelector<HTMLElement>(".message")!);
    }
    const host = source === "bell" ? bell.shadowRoot! : toast;
    await userEvent.click(firstInAlertRows(host, `a[href="${filingCasePath}"]`)!);
    await expect
      .poll(() => filingScreen(app)?.shadowRoot?.querySelector("[data-test=case-details]"))
      .toHaveProperty("open", true);
    expect(location.pathname).toBe(filingCasePath);
    expect(filingRequest).toHaveBeenCalledTimes(2);
  },
);

it.each([
  { source: "sole summary", alerts: [filingSummaryAlert("rec-1")], previous: [] },
  {
    source: "later refusal",
    alerts: [filingRefusalAlert("rec-1"), filingSummaryAlert("rec-2", "rec-1")],
    previous: [filingSummaryAlert("rec-2")],
  },
])("links a $source in the alert pop-up", async ({ alerts, previous }) => {
  const { toast, link } = await arriveAtFilingToast(alerts, previous);
  expect(toast.textContent).toContain("This record has a filing case.");
  expect(link?.getAttribute("href")).toBe(filingCasePath);
});

it("shows the filing pop-up without a link when the account cannot open Fiscal filing", async () => {
  const { toast, link } = await arriveAtFilingToast(
    [filingSummaryAlert("rec-1")],
    [],
    ["fiscal.view"],
  );
  expect(toast.message).toContain("1 fiscal record needs someone to decide what to do.");
  expect(link).toBeNull();
});

it("opens the bell from the pop-up count when arrivals cover different records", async () => {
  const { app, toast, link } = await arriveAtFilingToast([
    filingRefusalAlert("rec-1"),
    filingSummaryAlert("rec-2"),
  ]);
  expect(toast.message).toBe("2 new alerts");
  expect(link).toBeNull();
  await userEvent.click(toast.shadowRoot!.querySelector<HTMLElement>(".message")!);
  const bell = app.shadowRoot!.querySelector("dashboard-alerts-bell")!;
  const menu = bell.shadowRoot!.querySelector("wt-row-actions")!;
  await expect
    .poll(() => menu.shadowRoot!.querySelector("[popover]")?.matches(":popover-open"))
    .toBe(true);
});

it("opens a filing case from the bell with Enter and returns to the previous page with Back", async () => {
  const { app } = await mountShell(
    "/test-evidence",
    ["report.export", "fiscal.view"],
    {
      listAlerts: async () => ({
        visible: true,
        alerts: [filingSummaryAlert("rec-1")],
      }),
    },
    filingRequestFor(),
    [...filingModules, "test-evidence"],
  );
  const bell = await vi.waitFor(() => {
    const element = app.shadowRoot!.querySelector("dashboard-alerts-bell");
    expect(element?.alerts).toHaveLength(1);
    return element!;
  });
  expect(location.pathname).toBe("/test-evidence");
  const menu = bell.shadowRoot!.querySelector("wt-row-actions")!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const popup = menu.shadowRoot!.querySelector("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  const link = firstInAlertRows(bell.shadowRoot!, "a[href]");
  expect(link?.getAttribute("href")).toBe(filingCasePath);
  const push = vi.spyOn(history, "pushState");
  link!.focus();
  expect(focusInAlertRows(bell.shadowRoot!)).toBe(link);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    expect(location.pathname).toBe(filingCasePath);
    expect(filingScreen(app)?.shadowRoot?.querySelector("[data-test=case-details]")).toHaveProperty(
      "open",
      true,
    );
  });
  expect(popup.matches(":popover-open")).toBe(false);
  expect(push).toHaveBeenCalledTimes(1);
  history.back();
  await vi.waitFor(() => expect(location.pathname).toBe("/test-evidence"));
});

async function openFilingRow(app: DashboardApp) {
  const screen = await vi.waitFor(() => {
    const found = filingScreen(app);
    expect(found).not.toBeNull();
    return found!;
  });
  const inScreen = <T extends HTMLElement>(selector: string) =>
    screen.shadowRoot!.querySelector<T>(selector);
  const row = () =>
    inScreen("wt-data-table")?.shadowRoot?.querySelector<HTMLElement>(".row-activate");
  await vi.waitFor(() => expect(row()).toBeDefined());
  await userEvent.click(row()!);
  await vi.waitFor(() => expect(location.pathname).toBe(filingCasePath));
  return { screen, inScreen };
}

it.each([
  { source: "row", start: "/fiscal-filing", backSteps: 1 },
  { source: "saved address", start: filingCasePath, backSteps: 0 },
])(
  "closes a filing case opened from a $source after administrator sign-in",
  async ({ source, start, backSteps }) => {
    const h = await mountShell(start, ["report.export"], {}, filingRequestFor(), filingModules);
    const guard = navigationGuardFor(window)!;
    if (source === "row") await openFilingRow(h.app);
    const screen = await vi.waitFor(() => {
      const found = filingScreen(h.app);
      expect(found?.shadowRoot?.querySelector("wt-textarea")).toBeTruthy();
      return found!;
    });
    const inScreen = <T extends HTMLElement>(selector: string) =>
      screen.shadowRoot!.querySelector<T>(selector);
    typeDescription(inScreen, "Corrected meal description");
    if (source === "row") {
      const question = () => h.app.shadowRoot!.querySelector("wt-unsaved-changes")!;
      history.back();
      await expect.poll(() => question().open).toBe(true);
      question().shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!.click();
      await expect.poll(() => guard.hasPendingNavigation).toBe(false);
    }
    expect(location.pathname).toBe(filingCasePath);
    inScreen("[data-test=put-right]")!.click();
    await vi.waitFor(() => expect(dialog(h.app)?.open).toBe(true));
    const submitted = await submitHeldLogin(h);
    h.setMe({ ...identity(["report.export", "fiscal.remedy"]), modules: filingModules });
    submitted.resolve({ personId: "reader", offerPasskey: false });
    const current = () => filingScreen(h.app)?.shadowRoot;
    await vi.waitFor(() =>
      expect(current()?.querySelector("wt-textarea")).toHaveProperty(
        "value",
        "Corrected meal description",
      ),
    );
    expect(screen.isConnected).toBe(false);
    expect(location.pathname).toBe(filingCasePath);
    await vi.waitFor(() => expect(dialog(h.app)).toBeNull());
    const back = vi.spyOn(history, "back");
    const push = vi.spyOn(history, "pushState");
    const closed = new Promise((resolve) =>
      current()!
        .querySelector("[data-test=case-details]")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    current()!.querySelector<HTMLElement>("[data-test=stop]")!.click();
    await closed;
    await vi.waitFor(() => expect(location.pathname).toBe("/fiscal-filing"));
    expect(back).toHaveBeenCalledTimes(backSteps);
    expect(push).not.toHaveBeenCalled();
  },
);

it("applies the shell's filing permission before reading a saved case", async () => {
  const h = await mountShell(
    filingCasePath,
    ["fiscal.view"],
    {},
    filingRequestFor(),
    filingModules,
  );
  await vi.waitFor(() => expect(location.pathname).not.toBe(filingCasePath));
  expect(filingScreen(h.app)).toBeNull();
  expect(h.request.mock.calls.flat()).not.toContain("/management-api/fiscal-filing");
});

it("keeps a filing send in view when Back is pressed until its outcome arrives", async () => {
  const request = filingRequestFor();
  const h = await mountShell(
    "/fiscal-filing",
    ["report.export", "fiscal.remedy"],
    {},
    request,
    filingModules,
  );
  const { inScreen } = await openFilingRow(h.app);
  typeDescription(inScreen, "Corrected meal description");
  const send = held<never>();
  request.mockImplementationOnce(() => send.promise);
  inScreen("[data-test=put-right]")!.click();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.back();
  await popped;
  await vi.waitFor(() => expect(location.pathname).toBe(filingCasePath));
  await vi.waitFor(() => expect(navigationGuardFor(window)?.hasPendingNavigation).toBe(false));
  expect(h.app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  send.reject({ code: "filing_case.already_resolved" });
  await vi.waitFor(() => expect(location.pathname).toBe("/fiscal-filing"));
  expect(inScreen("[data-test=case-changed]")).not.toBeNull();
});

it("carries an edited refund straight to sign-in and keeps the amount on Cancel", async () => {
  await import("./widgets/order-detail-dialog.js");
  const { detail, balance } = paidOrder();
  const refundOrderOverpayment = vi.fn();
  const api = {
    liveData: new LiveData(),
    refundOrderOverpayment,
    getOrder: async () => detail,
    getOrderMoney: async () => balance,
  };
  evidenceView = (ctx) =>
    html`<dashboard-order-detail-dialog
      .api=${api}
      .orderId=${detail.row.id}
      .permissionContinuation=${ctx.permissionContinuation}
    ></dashboard-order-detail-dialog>`;
  const { app } = await mountShell("/test-evidence");
  const shell = app.shadowRoot!;
  const bill = () => shell.querySelector("dashboard-order-detail-dialog")?.shadowRoot;
  await vi.waitFor(() => expect(bill()?.querySelector("[data-refund-card]")).toBeTruthy());
  const root = bill()!;
  root.querySelector<HTMLElement>("[data-refund-card]")!.click();
  await vi.waitFor(() => expect(root.querySelector("wt-price-input")).toBeTruthy());
  root
    .querySelector("wt-price-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2.00" } }));
  await vi.waitFor(() => expect(root.textContent).toContain("€3.00 left"));
  root.querySelector<HTMLElement>("[data-send-card]")!.click();
  const discard = shell.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(discard.open || dialog(app)?.open).toBe(true));
  expect(discard.open).toBe(false);
  expect(dialog(app)!.heading).toBe("Sign in as a manager to refund this payment");
  expect(dialog(app)!.querySelector("p")).toBeNull();
  dialog(app)!.querySelector<HTMLElement>("[data-test=permission-stop]")!.click();
  await vi.waitFor(() => expect(dialog(app)?.open).not.toBe(true));
  expect(bill()?.querySelector("wt-price-input")?.value).toBe("2.00");
  expect(refundOrderOverpayment).not.toHaveBeenCalled();
});
