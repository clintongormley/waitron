import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  LiveData,
  type DashboardModuleContext,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
const savedCard = {
  filing: true,
  revision: "revision-1",
  timeZone: "Europe/Madrid",
  installed: null,
};
vi.mock("@waitron/dashboard-modules", async (original) => {
  const registry = await original<typeof import("@waitron/dashboard-modules")>();
  const real = registry.DASHBOARD_MODULES.find((module) => module.module === "fiscal-verifactu")!;
  return {
    ...registry,
    DASHBOARD_MODULES: [
      {
        module: "fiscal-verifactu",
        strings: {
          ...real.strings,
          en: { ...real.strings.en, "nav.diagnosis-test": "Certificate" },
          es: { ...real.strings.es, "nav.diagnosis-test": "Certificado" },
        },
        screen: {
          id: "diagnosis-test",
          navLabelKey: "nav.diagnosis-test",
          group: "operations",
          order: 0,
          requiresPermission: "system.manage",
          readPermission: "fiscal.view",
        },
        create: (ctx: DashboardModuleContext) => real.settingsPanels![0]!.create(ctx),
      },
    ],
  };
});
let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    "PublicKeyCredential",
    class {
      static isConditionalMediationAvailable = async () => false;
    },
  );
});
afterEach(() => {
  cleanupWidgets();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setLocale(locale);
});
const q = <T extends Element = HTMLElement>(el: Element, s: string) =>
  el.shadowRoot!.querySelector<T>(s)!;
function identity(permissions = ["fiscal.view"], personId = "operator") {
  return {
    personId,
    roleIds: ["manager" as const],
    email: "operator@example.test",
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName: "Test venue",
    modules: ["fiscal-verifactu"],
    permissions,
    sessionExpiresInSeconds: 1800,
    sessionIdleTimeoutSeconds: 1800,
  };
}
it.each(["same-account", "other-account", "no-permission"])(
  "real shell %s sign-in reopens Validate certificate for its permission, and waits for a press",
  async (kind) => {
    let me = identity();
    const login = vi.fn(async () => ({ personId: "ignored", offerPasskey: false }));
    const request = vi.fn(async (...[, method]: [string, string, unknown?]) =>
      method === "GET" ? savedCard : { reason: "valid" },
    );
    const api = {
      getMe: async () => me,
      login,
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
    } as unknown as DashboardApi;
    history.replaceState(null, "", "/diagnosis-test");
    const { el: app } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: request as unknown as DashboardRequest,
    });
    await vi.waitFor(() => expect(q(app, "dashboard-aeat-certificate-card")).not.toBeNull());
    let card = q(app, "dashboard-aeat-certificate-card");
    await vi.waitFor(() => expect(q(card, "[data-test=certificate-validate]")).not.toBeNull());
    await userEvent.click(q(card, "[data-test=certificate-validate]"));
    let panel = q(card, "dashboard-aeat-certificate-validate");
    await vi.waitFor(() => expect(q(panel, "[data-test=validate-sign-in]")).not.toBeNull());
    await userEvent.click(q(panel, "[data-test=validate-sign-in]"));
    await vi.waitFor(() => expect(q(app, "dashboard-login-screen")).not.toBeNull());
    const screen = q(app, "dashboard-login-screen");
    await vi.waitFor(() => expect(q(screen, "[name=email]")).not.toBeNull());
    const email = q<HTMLElementTagNameMap["wt-input"]>(screen, "[name=email]");
    await email.updateComplete;
    await userEvent.fill(q(email, "input"), "operator@example.test");
    await userEvent.click(q(screen, "[data-test=continue]"));
    await vi.waitFor(() => expect(q(screen, "[name=password]")).not.toBeNull());
    const password = q<HTMLElementTagNameMap["wt-input"]>(screen, "[name=password]");
    await password.updateComplete;
    await userEvent.fill(q(password, "input"), "SYNTHETIC_LOGIN_SECRET");
    me = identity(
      kind === "no-permission" ? ["fiscal.view"] : ["fiscal.view", "system.manage"],
      kind === "other-account" ? "administrator" : "operator",
    );
    await userEvent.click(q(screen, "[data-test=submit]"));
    await vi.waitFor(() => expect(q(app, "[data-test=permission-sign-in]")).toBeNull());
    await vi.waitFor(() => expect(q(app, "dashboard-aeat-certificate-card")).not.toBeNull());
    card = q(app, "dashboard-aeat-certificate-card");
    if (kind === "no-permission") {
      await vi.waitFor(() => expect(q(card, "[data-test=certificate-validate]")).not.toBeNull());
      expect(q(card, "dashboard-aeat-certificate-validate")).toBeNull();
      return;
    }
    await vi.waitFor(() => expect(q(card, "dashboard-aeat-certificate-validate")).not.toBeNull());
    panel = q(card, "dashboard-aeat-certificate-validate");
    await (panel as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const posts = () => request.mock.calls.filter((call) => call[1] === "POST");
    expect(posts()).toHaveLength(0);
    await userEvent.click(q(panel, "[data-test=validate]"));
    await vi.waitFor(() => expect(q(panel, "[role=status]").textContent.trim()).toBe("Valid"));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![2]).toEqual({ expectedRevision: "revision-1" });
    expect(q<HTMLInputElement>(password, "input").value).toBe("");
  },
);
