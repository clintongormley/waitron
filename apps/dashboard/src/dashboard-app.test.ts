import { editSecondName, nameTargets } from "./widgets/form-translations.test-fixture.js";
import { createFreshSignInGate } from "./api/fresh-sign-in.js";
import { boxHealthSample } from "./screens/box-status.test-helpers.js";
import { PHONE_NETWORK } from "@waitron/shared/src/i18n/link-labels.js";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { WAITRON_CHOICES } from "@waitron/ui-core/theme";
import { kitchenAgent } from "./testing/printer-settings-fixture.js";
import { deferred } from "./testing/backup-settings-evidence-fixture.js";
import { withStaffPages } from "./testing/staff-page-fixture.js";
import { openNewProfile, profileAction, profileListRoot } from "./testing/profile-table.js";
import { accessRoleChoices } from "./testing/access-role-fixture.js";
import {
  chooseTheme,
  leaveCoordinatorFor,
  navigationGuardFor,
  startThemeChoice,
} from "@waitron/ui";
import { commands, page, userEvent } from "vitest/browser";
import { applyTokens, currentContentLanguages, setContentLanguages } from "@waitron/ui";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type MockInstance,
} from "vitest";
import { html } from "lit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  firstInAlertRows,
  focusInAlertRows,
  menuDocument,
  mountWidget,
  readPanels,
  streamsOver,
} from "./widgets/test-helpers.js";
import {
  formMessageOf,
  lockupFileInks,
  lockupWordBaseline,
  textBaseline,
} from "@waitron/ui/src/test-helpers.js";
import { MenuPreviewPanel } from "./widgets/menu-preview.js";
import { DashboardApp } from "./dashboard-app.js";
import type { ProfileScreen } from "./screens/profile-screen.js";
import type { CloudServicesScreen } from "./screens/cloud-services-screen.js";
import type { AboutDialog } from "./widgets/about-dialog.js";
import { diag } from "./diagnostics.js";
import indexHtml from "../index.html?raw";
import darkLockup from "../../../packages/ui/brand/waitron-lockup-dark.svg?raw";
import lightLockup from "../../../packages/ui/brand/waitron-lockup.svg?raw";
import type { WtWaitronLockup } from "@waitron/ui/src/components/wt-waitron-lockup.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    followDevDeviceLink: (
      href: string,
    ) => Promise<{ url: string; tillOrigin: string; html: string }>;
    emulateColorScheme: (colorScheme: "light" | "dark" | null) => Promise<void>;
  }
}

/**
 * Stubs `window.matchMedia` for the drawer breakpoint only; every other query delegates to the real
 * one. Install it BEFORE mountWidget so the element's connectedCallback reads the stub.
 */
function stubDrawerMatchMedia(): { set: (narrow: boolean) => void; restore: () => void } {
  const DRAWER_QUERY = "(max-width: 48rem)";
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  let matches = false;
  const mql = {
    get matches() {
      return matches;
    },
    media: DRAWER_QUERY,
    onchange: null,
    addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    addListener: (cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
    removeListener: (cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
    dispatchEvent: () => true,
  } as unknown as MediaQueryList;
  const original = window.matchMedia.bind(window);
  window.matchMedia = ((query: string) =>
    query === DRAWER_QUERY ? mql : original(query)) as typeof window.matchMedia;
  return {
    set(narrow: boolean) {
      matches = narrow;
      for (const cb of listeners) cb({ matches: narrow } as MediaQueryListEvent);
    },
    restore() {
      window.matchMedia = original;
    },
  };
}
import { currentLocale, fill, pickLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { es } from "./i18n/strings.js";
import { LiveConnection, LiveData, type DashboardRequest } from "@waitron/dashboard-kit";
import type { WtToast } from "@waitron/ui";
import type { AlertsBell } from "./widgets/alerts-bell.js";
import { DashboardApi } from "./api/client.js";
import type { OrderDetailDto } from "./api/orders-api.js";
import { type PersonSummary } from "./api/staff-api.js";
import { type AlertsResponse, type AlertView } from "./api/servers-api.js";
import { createSessionEpoch, createSessionSignals } from "./session-signals.js";
import type { WtInput } from "@waitron/ui";
import { venueDetailsFixture } from "./testing/venue-details-fixture.js";
import { receiptPrinter } from "./testing/printer-settings-fixture.js";

const stubRequest: DashboardRequest = async () => [] as never;
const adjustmentsRequest: DashboardRequest = async (path, method, body, options) =>
  path.startsWith("/management-api/adjustments/reasons")
    ? ({ reasons: [] } as never)
    : path === "/management-api/adjustments/settings"
      ? ({ maxBillComp: null } as never)
      : stubRequest(path, method, body, options);

const people: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ada",
    roleIds: ["manager"],
    status: "active",
    hasPassword: true,
    hasTotp: true,
    email: null,
  },
];

const ownProfile = {
  displayName: "Ada",
  firstNames: "Ada",
  lastNames: "Lovelace",
  telephone: null,
  email: "manager@example.com",
  pendingEmail: null,
  locale: "en-GB",
  hasPassword: true,
  hasTotp: false,
  hasGoogle: false,
  passkeys: [],
};

const meResponse = {
  personId: "p1",
  roleIds: ["manager"],
  email: "manager@example.com",
  locale: null as string | null,
  venueLocale: "es-ES",
  sessionDefault: "es-ES",
  venueName: "Deli Test SL",
  onboardingIntent: "prepare",
  permissions: [
    "booking.manage",
    "purchase.manage",
    "schedule.manage",
    "venue.view",
    "menu.manage",
    "hardware.manage",
    "system.manage",
    "person.manage",
  ],
  modules: ["bookings"],
};

const noAccessRoleMeResponse = {
  personId: "p1",
  roleIds: [],
  email: null,
  locale: null,
  venueLocale: "en-GB",
  sessionDefault: "en-GB",
  venueName: "Test SL",
  onboardingIntent: "prepare",
  permissions: [],
  modules: ["core", "bookings"],
  sessionExpiresInSeconds: 1800,
  sessionIdleTimeoutSeconds: 1800,
};

function venueViewer(permissions: string[], role = "manager") {
  return { ...meResponse, roleIds: [role], permissions: ["venue.view", ...permissions] };
}

const localesResponse = {
  locales: [
    { code: "es-ES", label: "Español" },
    { code: "en-GB", label: "English" },
  ],
  venueDefault: "es-ES",
  loginDefault: "es-ES",
  venueName: "Deli Test SL",
};

const { onboardingIntent: prepareIntent, ...configuredSession } = meResponse;

it.each([
  [prepareIntent, true],
  ["live", true],
  ["demo", false],
  [undefined, true],
] as const)(
  "lists Email under System only for eligible roles with setup mode %s",
  async (intent, listed) => {
    const setupMode = intent === undefined ? {} : { onboardingIntent: intent };
    for (const role of ["admin", "manager", "supervisor", "staff"] as const) {
      history.replaceState(null, "", "/email");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...configuredSession,
            ...setupMode,
            roleIds: [role],
            permissions:
              role === "admin"
                ? ["person.manage", "person.admin"]
                : role === "manager"
                  ? ["person.manage"]
                  : [],
          }),
          getLocales: vi.fn().mockResolvedValue({
            ...localesResponse,
            ...setupMode,
          }),
          getEmailInbox: vi.fn(() => new Promise(() => undefined)),
          getEmailSettings: vi.fn(() => new Promise(() => undefined)),
        }),
      });
      await flush(el);
      const visible = listed && (role === "admin" || role === "manager");
      expect(navItem(el, "email") !== null).toBe(visible);
      const screen = el.shadowRoot!.querySelector("dashboard-email-screen");
      if (role === "admin" || role === "manager") {
        expect(screen).not.toBeNull();
        expect(screen!.canReadCaptured).toBe(role === "admin");
      } else expect(screen).toBeNull();
      cleanupWidgets();
    }
  },
);

/** Every read the shell and the screens it mounts make on connect resolves: a stray rejection is a
 * finding. */
function stubApi(overrides: Record<string, unknown> = {}): DashboardApi {
  return withStaffPages({
    getMe: vi.fn().mockResolvedValue({ ...meResponse }),
    getLocales: vi.fn().mockResolvedValue({ ...localesResponse, onboardingIntent: "prepare" }),
    forgetLocales: vi.fn(),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    putLocale: vi.fn().mockResolvedValue(undefined),
    listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
    listStaff: vi.fn().mockResolvedValue(people),
    listTaxOfficeInvoices: vi
      .fn()
      .mockResolvedValue({ rows: [], next: null, timeZone: "Europe/Madrid" }),
    getStaffRoster: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ada" }]),
    login: vi.fn().mockResolvedValue({ personId: "p1" }),
    createPerson: vi.fn().mockResolvedValue({ id: "p2" }),
    logout: vi.fn().mockResolvedValue(undefined),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    listMenus: vi.fn().mockResolvedValue([]),
    getMenuSettings: async () => ({ defaultColor: null }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    listCategories: vi.fn().mockResolvedValue([]),
    listProducts: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    listCourses: vi.fn().mockResolvedValue([]),
    getVenueDefaults: vi.fn().mockResolvedValue({}),
    getVenuePrivacy: vi.fn().mockResolvedValue({ privacyNoticeUrl: null, privacyEmail: null }),
    previewReceiptDraft: vi.fn(() => new Promise(() => undefined)),
    getReceiptPaperWidths: vi.fn(() => new Promise(() => undefined)),
    getRoster: vi.fn().mockResolvedValue({ version: null, shifts: [] }),
    listPendingSwaps: vi.fn().mockResolvedValue([]),
    listPendingAbsences: vi.fn().mockResolvedValue([]),
    listPurchaseInvoices: vi.fn().mockResolvedValue([]),
    listTables: vi.fn().mockResolvedValue([]),
    listDevices: vi.fn().mockResolvedValue([]),
    listAgents: vi.fn().mockResolvedValue([]),
    listPrinters: vi.fn().mockResolvedValue([]),
    listRecentJobs: vi.fn().mockResolvedValue([]),

    getRecentLogs: vi.fn().mockResolvedValue({ lines: [] }),
    getVerbosity: vi.fn().mockResolvedValue({ level: "info", revertsAt: null }),
    setVerbosity: vi.fn().mockResolvedValue(undefined),
    getSalesOverview: vi.fn().mockResolvedValue({
      businessDay: "2026-08-30",
      takings: { tenderTotal: "0.00", tipTotal: "0.00", grossTotal: "0.00" },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 0, total: "0.00" },
        deferredPayments: "0.00",
        received: "0.00",
      },
      counts: { sales: 0, corrections: 0, voids: 0 },
      openTables: { open: 0, total: 0 },
      topSellers: [],
    }),
    getDailyClose: vi.fn().mockResolvedValue({
      overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
      outsidePayments: [],
      timeZone: "Europe/Madrid",
      businessDay: "2026-08-30",
      vat: { byRate: [], baseTotal: "0.00", taxTotal: "0.00", grossTotal: "0.00" },
      cash: { byOrigin: [], tenderTotal: "0.00", tipTotal: "0.00" },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 0, total: "0.00" },
        deferredPayments: "0.00",
        received: "0.00",
      },
      counts: { sales: 0, corrections: 0, voids: 0 },
      topSellers: [],
    }),
    getSalesPeriod: vi.fn().mockResolvedValue({
      overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
      from: "2026-08-30",
      to: "2026-08-30",
      vat: { byRate: [], baseTotal: "0.00", taxTotal: "0.00", grossTotal: "0.00" },
      topSellers: [],
    }),
    listOrdersPage: vi
      .fn()
      .mockResolvedValue({ rows: [], total: 0, page: 0, pageSize: 50, from: null, to: null }),
    listOrderStaff: vi.fn().mockResolvedValue({ staff: [] }),
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
    listHandledAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    markIncidentHandled: vi.fn().mockResolvedValue(undefined),
    passkeyAuthOptions: vi.fn().mockResolvedValue(null),
    passkeySignals: vi.fn().mockResolvedValue({
      rpId: "localhost",
      userId: "cDE",
      credentialIds: [],
      name: "manager@example.com",
      displayName: "Manager",
    }),
    ...overrides,
  } as unknown as DashboardApi);
}

it.each(["staff", "supervisor", "manager", "admin"])(
  "makes Your profile reachable for %s as a modal over their ordinary landing face, by URL",
  async (role) => {
    history.replaceState(null, "", "/profile");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: [role],
        locale: null,
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        permissions: role === "staff" ? [] : ["venue.view"],
        modules: [],
        venueName: "Venue",
      }),
      getProfile: vi.fn().mockResolvedValue({
        displayName: "Alex",
        email: "alex@example.com",
        locale: "en-GB",
        hasPassword: true,
        hasTotp: false,
        passkeys: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile]")).not.toBeNull();
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    expect(modal.open).toBe(true);
    expect(el.shadowRoot!.querySelector("dashboard-profile-screen")).not.toBeNull();
    if (role === "staff") expect(el.shadowRoot!.querySelector("nav")).not.toBeNull();
    expect(new URL(location.href).pathname).toBe("/profile");
    expect(
      el.shadowRoot!.querySelector(
        role === "staff" ? "dashboard-my-schedule-screen" : "dashboard-overview-screen",
      ),
    ).not.toBeNull();

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
    await flush(el);
    expect(modal.open).toBe(false);
    await expect.poll(() => el.shadowRoot!.querySelector("dashboard-profile-screen")).toBeNull();
    expect(new URL(location.href).pathname).toBe(role === "staff" ? "/my-schedule" : "/overview");
  },
);

async function flush(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const closeProfileButton = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
const login = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-login-screen");
const mySchedule = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-my-schedule-screen");
const overview = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-overview-screen");
const sales = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-sales-screen");
const staff = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-staff-screen");
function unsavedOnUnload(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
const menu = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-products-screen");
const units = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-units-screen");
const venueSettings = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-venue-settings-screen");
const roster = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-roster-screen");
const approvals = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-approvals-screen");
const purchases = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-purchases-screen");
const devices = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-devices-screen");
const screenPrinters = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-printers-screen");
const screenCanvasEditor = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-canvas-editor-screen");
const logoutBtn = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]");
const accountMenuTrigger = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>("[data-test=account-menu]");
const brandBanner = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=brand-banner]");
const venueName = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=venue-name]");
const modeIndicator = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=mode-indicator]");
const navOverview = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]");
const navSales = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-sales]");
const navStaff = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-staff]");
const navProducts = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-products]");
const navVenueSettings = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-venue-settings]");
const navRoster = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-roster]");
const navApprovals = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-approvals]");
const navPurchases = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-purchases]");
const navDevices = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-devices]");
const navPrinters = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-printers]");
const navCanvasEditor = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-canvas-editor]");
const sidebarNav = (el: DashboardApp) => el.shadowRoot!.querySelector("nav[aria-label]");
const navItem = (el: DashboardApp, screen: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="nav-${screen}"]`);

const NAV_SCREENS = [
  "overview",
  "sales",
  "products",
  "menus",
  "set-menus",
  "bookings",
  "staff",
  "approvals",
  "purchases",
  "venue-settings",
  "devices",
  "printers",
  "diagnostics",
  "backup",
  "cloud",
] as const;

const NAV_GROUP_KEYS = [
  "nav.group.reports",
  "nav.group.team",
  "nav.group.menu",
  "nav.group.operations",
  "nav.group.hardware",
  "nav.group.purchasing",
  "nav.group.configuration",
] as const;
const shellChooser = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>(".shell [data-test=brand-banner] wt-language-chooser");
const loginChooser = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>(
    ".login-page [data-test=brand-banner] wt-language-chooser",
  );

const SCREEN_TAGS = [
  "dashboard-my-schedule-screen",
  "dashboard-overview-screen",
  "dashboard-sales-screen",
  "dashboard-staff-screen",
  "dashboard-products-screen",
  "dashboard-venue-settings-screen",
  "dashboard-approvals-screen",
  "dashboard-purchases-screen",
  "dashboard-devices-screen",
  "dashboard-printers-screen",
  "dashboard-diagnostics-screen",
  "dashboard-email-screen",
] as const;

function mountedScreens(el: DashboardApp): string[] {
  return SCREEN_TAGS.filter((tag) => el.shadowRoot!.querySelector(tag));
}

function countH1(el: DashboardApp): number {
  const shellH1 = el.shadowRoot!.querySelectorAll("h1").length;
  const screenH1 = SCREEN_TAGS.reduce((n, tag) => {
    const screen = el.shadowRoot!.querySelector(tag);
    return n + (screen?.shadowRoot?.querySelectorAll("h1").length ?? 0);
  }, 0);
  return shellH1 + screenH1;
}

function allH1(root: ParentNode): Element[] {
  const found: Element[] = [...root.querySelectorAll("h1")];
  for (const child of root.querySelectorAll("*"))
    if (child.shadowRoot) found.push(...allH1(child.shadowRoot));
  return found;
}

function emitLoggedIn(source: Element): void {
  source.dispatchEvent(
    new CustomEvent("logged-in", { detail: { personId: "p1" }, bubbles: true, composed: true }),
  );
}

function emit(source: Element, type: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const initialUrl = location.href;
const initialPageLanguage = document.documentElement.lang;
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
  document.documentElement.lang = initialPageLanguage;
  history.replaceState(null, "", initialUrl);
  sessionStorage.clear();
  localStorage.clear();
});
// `setLocale` is module-global state that outlives a test.
let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
let signalAll: MockInstance<typeof PublicKeyCredential.signalAllAcceptedCredentials>;
let signalDetails: MockInstance<typeof PublicKeyCredential.signalCurrentUserDetails>;
beforeEach(() => {
  signalAll = vi
    .spyOn(PublicKeyCredential, "signalAllAcceptedCredentials")
    .mockResolvedValue(undefined);
  signalDetails = vi
    .spyOn(PublicKeyCredential, "signalCurrentUserDetails")
    .mockResolvedValue(undefined);
});
afterEach(() => {
  signalAll.mockRestore();
  signalDetails.mockRestore();
});

describe("dashboard-app", () => {
  it("waits for content languages before mounting an editable screen", async () => {
    history.replaceState(null, "", "/products");
    let finish!: (config: { defaultLanguage: string; languages: string[] }) => void;
    const api = stubApi({
      getContentLanguages: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).toBeNull();
    await expect
      .poll(() =>
        el.shadowRoot!.querySelector("[data-test=content-language-loading] wt-placeholder"),
      )
      .not.toBeNull();
    expect(logoutBtn(el)).not.toBeNull();
    expect(currentLocale()).toBe("es-ES");
    finish({ defaultLanguage: "fr", languages: ["fr", "es"] });
    await flush(el);
    expect(currentContentLanguages().defaultLanguage).toBe("fr");
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    expect(currentLocale()).toBe("es-ES");
  });

  it("offers retry while failed initial content-language loading keeps screens unmounted", async () => {
    history.replaceState(null, "", "/products");
    const getContentLanguages = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ defaultLanguage: "fr", languages: ["fr", "es"] });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getContentLanguages }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=content-language-error]")).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>(
      '[data-stage="unreachable"] [data-first-read-retry]',
    )!.click();
    await flush(el);
    expect(currentContentLanguages().defaultLanguage).toBe("fr");
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=content-language-error]")).toBeNull();
  });

  it("ignores a language read that finishes after logout", async () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    let finish!: (config: { defaultLanguage: string; languages: string[] }) => void;
    const api = stubApi({
      getContentLanguages: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    logoutBtn(el)!.click();
    await flush(el);
    finish({ defaultLanguage: "fr", languages: ["fr"] });
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(currentContentLanguages().defaultLanguage).toBe("es");
  });
  it("loads the site's content languages independently of the interface language", async () => {
    const api = stubApi({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "fr", languages: ["fr", "en"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(currentContentLanguages().defaultLanguage).toBe("fr"));
    expect(currentLocale()).toBe("es-ES");
  });
  // The signed-in twin of the login screen's late-`getLocales` guard: a probe already in flight when
  // someone picks a language answers with the language from before the pick.
  it("keeps a signed-in language pick when a session probe started before it answers late", async () => {
    let resolveLate!: (value: unknown) => void;
    const stale = {
      ...meResponse,
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
    };
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(stale)
      .mockReturnValueOnce(new Promise((resolve) => (resolveLate = resolve)));
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    // A background probe starts (tab regains focus) and is still in flight...
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    // ...while the person explicitly picks English, which persists and repaints.
    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
    // The probe now answers with the pre-pick row.
    resolveLate(stale);
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
  });

  // The other ordering, and nothing orders the two replies: the probe STARTS after the pick, so the
  // pick's own bump does not invalidate it, and it ANSWERS after the save has already repainted. The
  // second bump — the one the save lands — is what stops the stale answer winning the last word.
  it("keeps a signed-in language pick when a probe started after it answers after the save", async () => {
    let resolveProbe!: (value: unknown) => void;
    let resolvePut!: () => void;
    const stale = {
      ...meResponse,
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
    };
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(stale)
      .mockReturnValueOnce(new Promise((resolve) => (resolveProbe = resolve)));
    const putLocale = vi.fn(() => new Promise<void>((resolve) => (resolvePut = resolve)));
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe, putLocale }),
    });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    // The person picks English; the save is still in flight, so nothing has repainted yet.
    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    // NOW a background probe starts — after the pick, so it captures the already-bumped counter.
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    // The save lands and the choice is applied.
    resolvePut();
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
    // The probe answers last, with the row from before the pick. It must not win.
    resolveProbe(stale);
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
  });

  it("opens in the browser's language when the person has never chosen one", async () => {
    // Nobody invited to an existing venue has a stored language, so the browser's preference — which
    // the server has already matched against the languages we ship — is what they should see. The
    // venue default is deliberately the OTHER language, so a shell still reading `venueLocale` fails.
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "en-GB",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
  });

  it("keeps an explicit choice whatever the browser asks for", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        locale: "es-ES",
        venueLocale: "es-ES",
        sessionDefault: "en-GB",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
  });

  it("returns to login when the known session deadline passes without another request", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli Test SL",
          permissions: ["venue.view"],
          modules: [],
          sessionExpiresInSeconds: 1,
          sessionIdleTimeoutSeconds: 2,
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(overview(el)).not.toBeNull();

      await vi.advanceTimersByTimeAsync(999);
      await el.updateComplete;
      expect(overview(el)).not.toBeNull();

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      expect(login(el)).not.toBeNull();
      expect(login(el)!.shadowRoot!.textContent).toContain(
        codeMessage("management_session.expired"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns to login when a protected request reports an expired session", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    expect(overview(el)).not.toBeNull();

    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: { code: "management_session.expired" },
      }),
    );
    await el.updateComplete;
    expect(login(el)).not.toBeNull();
    expect(login(el)!.shadowRoot!.textContent).toContain(codeMessage("management_session.expired"));
  });

  it("moves the browser deadline after a successful authenticated request", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli Test SL",
          permissions: ["venue.view"],
          modules: [],
          sessionExpiresInSeconds: 1,
          sessionIdleTimeoutSeconds: 2,
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await vi.advanceTimersByTimeAsync(750);
      window.dispatchEvent(new Event("waitron-session-active"));
      await vi.advanceTimersByTimeAsync(1_249);
      await el.updateComplete;
      expect(overview(el)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(752);
      await el.updateComplete;
      expect(login(el)).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rechecks the session when a hidden tab becomes visible", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({
        personId: "p1",
        roleIds: ["manager"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        venueName: "Deli Test SL",
        permissions: ["venue.view"],
        modules: [],
      })
      .mockRejectedValueOnce({ code: "management_session.expired" });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe }),
    });
    await flush(el);
    expect(overview(el)).not.toBeNull();

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(login(el)).not.toBeNull();
  });

  it("does not restore protected content from a session probe that resolves after logout", async () => {
    let resolveLate!: (value: unknown) => void;
    const late = new Promise((resolve) => (resolveLate = resolve));
    const initial = {
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions: ["venue.view"],
      modules: [],
    };
    const getMe = vi.fn().mockResolvedValueOnce(initial).mockReturnValueOnce(late);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: { code: "management_session.expired" },
      }),
    );
    resolveLate(initial);
    await flush(el);
    expect(login(el)).not.toBeNull();
  });

  it("registers as a custom element", () => {
    expect(customElements.get("dashboard-app")).toBe(DashboardApp);
  });

  it("shows the Waitron banner and venue name on the login screen without logout", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);

    expect(brandBanner(el)).toBeTruthy();
    expect(getComputedStyle(login(el)!.closest(".body")!).paddingBlockStart).toBe("16px");
    const lockup = brandBanner(el)!.querySelector<WtWaitronLockup>("wt-waitron-lockup")!;
    await lockup.updateComplete;
    expect(lockup.shadowRoot!.querySelector("svg")!.getAttribute("aria-label")).toBe("Waitron");
    expect(venueName(el)!.textContent?.trim()).toBe("Deli Test SL");
    expect(
      el.shadowRoot!.querySelector("wt-demo-bar")?.shadowRoot!.querySelector("strong")?.textContent,
    ).toBe("Preparación");
    expect(logoutBtn(el)).toBeNull();
  });

  it("paints the banner's lockup ink in the dark theme's text colour while the computer is in dark mode, and the light theme's otherwise, keeping the W's blues", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api });
    startThemeChoice(host);
    await flush(el);

    expect(lockupFileInks(darkLockup).join(" ")).not.toBe(lockupFileInks(lightLockup).join(" "));
    const lockup = brandBanner(el)!.querySelector<WtWaitronLockup>("wt-waitron-lockup")!;
    await lockup.updateComplete;
    const shown = async () =>
      [".ink", ".sky", ".teal"]
        .map((piece) => getComputedStyle(lockup.shadowRoot!.querySelector(`svg > ${piece}`)!).fill)
        .join(" ");
    try {
      await commands.emulateColorScheme("dark");
      await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
      await commands.emulateColorScheme("light");
      await expect.poll(shown).toBe(lockupFileInks(lightLockup).join(" "));
    } finally {
      await commands.emulateColorScheme(null);
    }
  });

  it("starts the banner's identity row with the navigation toggle, then the logo, with nothing else laid out before it", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);

    const identity = brandBanner(el)!.querySelector<HTMLElement>(".brand-identity")!;
    const logo = identity.querySelector<HTMLElement>(".brand-logo")!;
    const toggle = identity.querySelector<HTMLElement>("[data-test=nav-toggle]")!;
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      expect(window.innerWidth).toBe(1280);
      expect(toggle.getBoundingClientRect().left).toBeCloseTo(
        identity.getBoundingClientRect().left,
        0,
      );
      expect(logo.getBoundingClientRect().left).toBeCloseTo(
        toggle.getBoundingClientRect().right + parseFloat(getComputedStyle(identity).columnGap),
        0,
      );
    } finally {
      await page.viewport(width, height);
    }
  });

  it("sets the venue's name on the lockup word's baseline, the lockup centred on the navigation toggle", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);

    const banner = brandBanner(el)!;
    const logo = banner.querySelector<WtWaitronLockup>(".brand-logo")!;
    const toggle = banner.querySelector<HTMLElement>("[data-test=nav-toggle]")!;
    const name = banner.querySelector<HTMLElement>("[data-test=venue-name]")!;
    const middle = (e: Element) => {
      const box = e.getBoundingClientRect();
      return (box.top + box.bottom) / 2;
    };
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      await logo.updateComplete;
      expect(name.textContent!.trim()).not.toBe("");
      expect(textBaseline(name)).toBeCloseTo(lockupWordBaseline(logo), 0);
      expect(Math.abs(middle(logo) - middle(toggle))).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("keeps the existing management session when opening an old invitation link", async () => {
    history.replaceState(
      null,
      "",
      "/account?token=action-token&purpose=invitation#email=new%40example.test",
    );
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => {
      push.mockRestore();
    });
    const getMe = vi.fn().mockResolvedValue({
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions: ["venue.view"],
      modules: [],
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe }),
    });
    await flush(el);

    expect(getMe).toHaveBeenCalledOnce();
    expect(login(el)).toBeNull();
    expect(overview(el)).not.toBeNull();
    expect(location.pathname + location.search + location.hash).toBe("/overview");
    expect(push).not.toHaveBeenCalled();
  });

  it("puts the account menu on the right side of the authenticated banner", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);

    const banner = brandBanner(el)!;
    const name = venueName(el)!;
    const trigger = accountMenuTrigger(el)!;
    expect(banner).toBeTruthy();
    expect(name.textContent?.trim()).toBe("Deli Test SL");
    expect(trigger).toBeTruthy();
    expect(trigger.getBoundingClientRect().left).toBeGreaterThan(
      name.getBoundingClientRect().right,
    );
    const bannerBox = banner.getBoundingClientRect();
    const trailingPadding = Number.parseFloat(getComputedStyle(banner).paddingRight);
    expect(trigger.getBoundingClientRect().right).toBeCloseTo(bannerBox.right - trailingPadding, 0);
    // Anchored at the trailing edge, it must open inward (right edge under the trigger), not off-screen.
    expect(trigger.align).toBe("end");
  });

  it("puts the full-width banner above both the sidebar and page content", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);

    const shell = el.shadowRoot!.querySelector<HTMLElement>(".shell")!;
    const banner = brandBanner(el)!;
    const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    const hostBox = el.getBoundingClientRect();
    const bannerBox = banner.getBoundingClientRect();

    expect(shell.firstElementChild).toBe(el.shadowRoot!.querySelector("wt-demo-bar"));
    expect(shell.querySelector(".banner-row")!.firstElementChild).toBe(banner);
    expect(bannerBox.left).toBeCloseTo(hostBox.left, 0);
    expect(bannerBox.right).toBeCloseTo(hostBox.right, 0);
    expect(sidebar.getBoundingClientRect().top).toBeGreaterThanOrEqual(bannerBox.bottom);
    expect(main.getBoundingClientRect().top).toBeGreaterThanOrEqual(bannerBox.bottom);
  });

  it("gives a form's action row in the page column the page's own background", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    expect(getComputedStyle(main).getPropertyValue("--wt-form-actions-surface").trim()).toBe(
      getComputedStyle(main).getPropertyValue("--wt-color-bg").trim(),
    );
  });

  it("leaves no strip of scrolled content below a form's held action row in the page column", async () => {
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    // As index.html's body and #app do, so the page column scrolls rather than the page.
    host.style.height = "600px";
    await flush(el);
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    const form = document.createElement("div");
    form.innerHTML =
      '<div style="height: 3000px">Fields</div><wt-form-actions><button>Save</button></wt-form-actions>';
    main.append(form);
    const row = form.querySelector("wt-form-actions")!;
    await row.updateComplete;
    form.scrollIntoView({ block: "start" });
    const view = main.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(view.top);
    expect(box.bottom).toBeCloseTo(
      view.bottom - parseFloat(getComputedStyle(main).borderBottomWidth),
      0,
    );
  });

  it("shows login when no session, business overview after a manager logs in", async () => {
    // getMe rejects at boot (no session), then resolves as a MANAGER after login.
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli Test SL",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(overview(el)).toBeNull();

    emitLoggedIn(login(el)!);
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
    expect(login(el)).toBeNull();
    expect(venueName(el)!.textContent?.trim()).toBe("Deli Test SL");
  });

  it("starts on the business overview screen when a manager session already exists", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
    expect(mySchedule(el)).toBeNull();
    expect(login(el)).toBeNull();
  });

  it.each([false, true])("checks captured email deep links with person.admin %s", async (admin) => {
    history.replaceState(null, "", "/email/message/older");
    const read = vi.fn().mockResolvedValue({
      id: "older",
      subject: "Older",
      from: { name: "", address: "from@example.test" },
      to: [],
      text: "Earlier body",
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: [admin ? "admin" : "manager"],
          permissions: admin ? ["person.manage", "person.admin"] : ["person.manage"],
          modules: [],
        }),
        getEmailInbox: vi.fn().mockResolvedValue({ mode: "local_capture", count: 0, messages: [] }),
        getEmailFailures: vi.fn().mockResolvedValue(null),
        getTestEmail: read,
      }),
    });
    await flush(el);
    const screen = () => el.shadowRoot!.querySelector("dashboard-email-screen")?.shadowRoot;
    await expect.poll(() => screen()?.querySelector(".status")).toBeTruthy();
    if (admin) {
      await expect
        .poll(() => screen()?.querySelector("article pre")?.textContent)
        .toBe("Earlier body");
      expect(read).toHaveBeenCalledWith("older");
      expect(location.pathname).toBe("/email/message/older");
    } else {
      await expect.poll(() => location.pathname).toBe("/email");
      expect(read).not.toHaveBeenCalled();
      expect(screen()?.querySelector("article")).toBeNull();
    }
  });
  it.each([
    [["person.manage"], true],
    [["system.manage"], false],
  ] as const)("gates Email by its first read permission: %j", async (permissions, shown) => {
    history.replaceState(null, "", "/email");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({ ...meResponse, roleIds: [], permissions, modules: [] }),
        getEmailInbox: vi.fn().mockResolvedValue({ mode: "unconfigured", count: 0, messages: [] }),
      }),
    });
    await flush(el);
    expect(navItem(el, "email") !== null).toBe(shown);
    expect(el.shadowRoot!.querySelector("dashboard-email-screen") !== null).toBe(shown);
    expect(login(el)).toBeNull();
  });

  it.each([
    ["payment.take", ["payment.take"], ["orders", "find"]],
    [
      "venue.view",
      ["venue.view"],
      [
        "overview",
        "sales",
        "products",
        "courses",
        "units",
        "venue-settings",
        "staff",
        "appearance",
        "devices",
        "printers",
        "device-profiles",
        "orders",
        "find",
      ],
    ],
    ["purchase.manage", ["purchase.manage"], ["purchases", "orders", "find"]],
    ["nothing", [], ["orders", "find"]],
    [
      "menu.manage",
      ["menu.manage"],
      ["menus", "set-menus", "extras", "options", "translations", "orders", "find"],
    ],
  ])(
    "a person holding only %s signs in and sees permitted pages",
    async (_name, permissions, screens) => {
      const person = { ...meResponse, roleIds: [] };
      const api = stubApi({
        getMe: vi
          .fn()
          .mockResolvedValue(
            permissions.length === 0
              ? noAccessRoleMeResponse
              : { ...person, permissions, modules: [] },
          ),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      expect(login(el)).toBeNull();
      expect(logoutBtn(el)).not.toBeNull();
      const shown = [...el.shadowRoot!.querySelectorAll(".nav-item")].map((item) =>
        item.getAttribute("data-test")!.replace("nav-", ""),
      );
      expect(shown.sort()).toEqual([...screens].sort());
      if (permissions[0] === "menu.manage")
        expect(el.shadowRoot!.querySelector("dashboard-menus-screen")).not.toBeNull();
      if (permissions.length === 0 || permissions[0] === "payment.take") {
        expect(mySchedule(el)).not.toBeNull();
        navItem(el, "orders")!.click();
        await flush(el);
        expect(el.shadowRoot!.querySelector("dashboard-orders-screen")).not.toBeNull();
      }
    },
  );

  it("a STAFF-role session opens on the self-service my-schedule screen, never the manager staff screen", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(mySchedule(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
    expect(mountedScreens(el)).toEqual(["dashboard-my-schedule-screen"]);
    expect(countH1(el)).toBe(1);
  });

  it("staff see Orders in the sidebar and My schedule in their account", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navStaff(el)).toBeNull();
    expect(navProducts(el)).toBeNull();
    expect(navRoster(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=nav-orders]")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-test=account-menu] [href='/my-schedule']"),
    ).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=nav-search]")).toBeNull();
    expect(logoutBtn(el)).toBeTruthy();
  });

  it("threads the logged-in person's id to the my-schedule screen", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect((mySchedule(el) as unknown as { myPersonId: string }).myPersonId).toBe("p9");
  });

  it("a STAFF login (after no session) lands on the my-schedule screen", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p9",
          roleIds: ["staff"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["payment.take"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();

    emitLoggedIn(login(el)!);
    await flush(el);
    expect(mySchedule(el)).toBeTruthy();
    expect(login(el)).toBeNull();
  });

  it("opens Your profile after an invited person completes account setup", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p9",
          roleIds: ["staff"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["payment.take"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    login(el)!.dispatchEvent(
      new CustomEvent("logged-in", {
        detail: { personId: "p9", accountSetup: true },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-profile-screen")).not.toBeNull();
  });

  it("opens profile from any screen without navigating away, and returns to exactly that screen on close", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    navItem(el, "products")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    expect(navItem(el, "products")!.getAttribute("aria-current")).toBe("page");

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    expect(modal.open).toBe(true);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    expect(navItem(el, "products")!.getAttribute("aria-current")).toBe("page");
    expect(new URL(location.href).pathname).toBe("/profile");

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
    await flush(el);
    expect(modal.open).toBe(false);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    await expect.poll(() => new URL(location.href).pathname).toBe("/products");
  });

  it("keeps the underlying screen after saving your profile — a save re-probes the session while the URL still says profile", async () => {
    // A save's profile-updated re-probes the session while the URL still reads "profile"; the
    // screen under the modal must survive that.
    let session = { ...meResponse, displayName: "Alex", email: "alex@example.com" };
    const saveProfile = vi.fn(async (input: { displayName: string }) => {
      session = { ...session, displayName: input.displayName };
      return { emailVerificationSent: false };
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn(async () => session),
        listStaff: vi.fn().mockResolvedValue([]),
        getProfile: vi.fn().mockResolvedValue({
          displayName: "Alex",
          firstNames: "Alex",
          lastNames: "Rivera",
          telephone: null,
          email: "alex@example.com",
          pendingEmail: null,
          locale: "en-GB",
          hasPassword: true,
          hasTotp: false,
          hasGoogle: false,
          passkeySignals: {
            rpId: "localhost",
            userId: "cDE",
            credentialIds: [],
            name: "alex@example.com",
            displayName: "Alex",
          },
          passkeys: [],
        }),
        saveProfile,
        getLocales: vi.fn().mockResolvedValue({
          locales: [{ code: "en-GB", label: "English" }],
          venueDefault: "en-GB",
        }),
      }),
    });
    await flush(el);
    const name = () => el.shadowRoot!.querySelector("[data-test=account-name]")!.textContent;
    expect(name()).toBe("Alex");
    navItem(el, "products")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    const profileScreen = el.shadowRoot!.querySelector("dashboard-profile-screen")!;
    await new Promise((r) => setTimeout(r, 0));
    await profileScreen.updateComplete;
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-profile-details"]')!.click();
    await profileScreen.updateComplete;

    profileScreen
      .shadowRoot!.querySelector("wt-input[name=displayName]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Alex Rivera" } }));
    await profileScreen.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>(".account-settings [data-test=save]")!.click();
    await flush(el);
    await flush(el); // the save's own profile-updated -> #probeSession() round trip
    expect(saveProfile).toHaveBeenCalledOnce();
    expect(name()).toBe("Alex Rivera");

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
    await expect.poll(() => new URL(location.href).pathname).toBe("/products");
  });

  const deviceProfile = {
    id: "dp1",
    name: "Front counter",
    capabilities: [],
    formFactor: "pos",
    inactivityTimeoutSeconds: null,
    receiptPrinterIds: [],
    paymentSlipPrinterIds: [],
    cashDrawerPrinterIds: [],
    receiptPrinterDefaultId: null,
    paymentSlipPrinterDefaultId: null,
    cashDrawerPrinterDefaultId: null,
    invoicePrinterIds: [],
    invoicePrinterDefaultId: null,
    departmentId: null,
    allowedZoneIds: null,
    startingZoneId: null,
    admittedStaffRoleIds: ["job-waiter", "job-chef"],
    startingScreen: null,
  };
  async function mountOnDeviceProfiles(overrides: Record<string, unknown> = {}) {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getProfile: vi.fn().mockResolvedValue(ownProfile),
        listDeviceProfiles: vi.fn().mockResolvedValue([deviceProfile]),
        getDeviceProfile: vi.fn().mockResolvedValue(deviceProfile),
        listPagePrinters: vi.fn().mockResolvedValue([]),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([]),
        getProfileScopeChoices: vi.fn().mockResolvedValue({ departments: [], zones: [] }),
        listReaders: vi.fn().mockResolvedValue([]),
        getProfileReaders: vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
        liveData: new LiveData(),
        ...overrides,
      }),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-device-profiles-screen")!;
    const name = () => screen.shadowRoot!.querySelector<WtInput>("[data-test=profile-name]");
    const rename = async (value: string) => {
      name()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await screen.updateComplete;
    };
    return { el, screen, name, rename };
  }
  const travel = (move: () => void) =>
    new Promise<void>((resolve) => {
      window.addEventListener("popstate", () => resolve(), { once: true });
      move();
    });

  it("asks about the dirty device profile when opening Card readers from its empty group", async () => {
    history.replaceState(null, "", "/device-profiles/profile/dp1/view/equipment");
    const { el, screen, rename } = await mountOnDeviceProfiles();
    const link = () => screen.shadowRoot!.querySelector<HTMLAnchorElement>("a[href='/payments']");
    await expect.poll(link).not.toBeNull();
    await rename("Back counter");
    await userEvent.click(link()!);
    await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
    expect(location.pathname).toBe("/device-profiles/profile/dp1/view/equipment");
  });

  it("omits the empty group's Card readers link without permission to open that page", async () => {
    history.replaceState(null, "", "/device-profiles/profile/dp1/view/equipment");
    const { screen } = await mountOnDeviceProfiles({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: meResponse.permissions.filter(
          (permission) => permission !== "hardware.manage",
        ),
      }),
    });
    await expect
      .poll(() => screen.shadowRoot!.querySelector("[data-test=no-profile-readers]"))
      .not.toBeNull();
    expect(screen.shadowRoot!.querySelector("a[href='/payments']")).toBeNull();
  });

  it("removes the empty group's Card readers link when access changes on the open screen", async () => {
    history.replaceState(null, "", "/device-profiles/profile/dp1/view/equipment");
    const getMe = vi.fn().mockResolvedValue(meResponse);
    const { el, screen } = await mountOnDeviceProfiles({ getMe });
    const link = () => screen.shadowRoot!.querySelector("a[href='/payments']");
    await expect.poll(link).not.toBeNull();
    getMe.mockResolvedValue({
      ...meResponse,
      permissions: meResponse.permissions.filter((permission) => permission !== "hardware.manage"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => navItem(el, "payments")).toBeNull();
    expect(link()).toBeNull();
  });

  it.each([
    ["its close button", closeProfileButton],
    ["Back", () => history.back()],
  ])(
    "closing Your profile with %s keeps the device profile editor it opened over, with its unsaved name",
    async (_how, close) => {
      history.replaceState(null, "", "/device-profiles/profile/dp1");
      const { el, screen, name, rename } = await mountOnDeviceProfiles();
      await expect.poll(() => name()?.value).toBe("Front counter");
      await rename("Back counter");

      expect(unsavedOnUnload()).toBe(true);
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
      await flush(el);
      expect(location.pathname).toBe("/profile");
      const closed =
        close === closeProfileButton
          ? new Promise<void>((resolve) =>
              el
                .shadowRoot!.querySelector("wt-modal")!
                .addEventListener("wt-close", () => resolve(), { once: true }),
            )
          : Promise.resolve();
      close(el);
      await closed;
      await expect.poll(() => el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
      await flush(el);
      await screen.updateComplete;

      expect(location.pathname).toBe("/device-profiles/profile/dp1");
      expect(name()?.value).toBe("Back counter");
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    },
  );

  it("closing Your profile with its close button keeps a new device profile's editor, with its unsaved name", async () => {
    history.replaceState(null, "", "/device-profiles");
    const { el, screen, name, rename } = await mountOnDeviceProfiles();
    await expect.poll(() => screen.shadowRoot!.querySelector("[data-test=create]")).not.toBeNull();
    await openNewProfile(screen);
    expect(location.pathname).toBe("/device-profiles/editor/new");
    await expect.poll(() => name()).not.toBeNull();
    await rename("New counter");

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    expect(location.pathname).toBe("/profile");
    closeProfileButton(el);
    await expect.poll(() => location.pathname).not.toBe("/profile");
    await flush(el);
    await screen.updateComplete;

    expect(location.pathname).toBe("/device-profiles/editor/new");
    expect(name()?.value).toBe("New counter");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  it("a device profile editor whose read lands while Your profile shows is named in the address once the window closes", async () => {
    history.replaceState(null, "", "/device-profiles");
    let land!: () => void;
    const { el, screen, name } = await mountOnDeviceProfiles({
      getDeviceProfile: () =>
        new Promise((resolve) => {
          land = () => resolve(deviceProfile);
        }),
    });
    await expect
      .poll(() => profileListRoot(screen).querySelector("[data-test=edit-dp1]"))
      .not.toBeNull();
    await profileAction(screen, "edit-dp1");
    await expect.poll(() => land).toBeTypeOf("function");

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    expect(location.pathname).toBe("/profile");
    land();
    await expect.poll(() => name()?.value).toBe("Front counter");
    closeProfileButton(el);
    await expect.poll(() => location.pathname).not.toBe("/profile");
    await flush(el);
    await screen.updateComplete;

    expect(location.pathname).toBe("/device-profiles/profile/dp1");
    expect(name()?.value).toBe("Front counter");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  it("closing Your profile, reached by Forward after a reload, keeps the device profile editor beneath it", async () => {
    history.replaceState(null, "", "/device-profiles/profile/dp1");
    history.pushState(null, "", "/profile");
    await travel(() => history.back());
    const { el, screen, name, rename } = await mountOnDeviceProfiles();
    await expect.poll(() => name()?.value).toBe("Front counter");
    await rename("Back counter");

    await travel(() => history.forward());
    await flush(el);
    expect(location.pathname).toBe("/profile");
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(true);
    closeProfileButton(el);
    await expect.poll(() => location.pathname).not.toBe("/profile");
    await flush(el);
    await screen.updateComplete;

    expect(location.pathname).toBe("/device-profiles/profile/dp1");
    expect(name()?.value).toBe("Back counter");
  });

  it("closing Your profile reopened from the shell keeps the device profile editor beneath it", async () => {
    history.replaceState(null, "", "/device-profiles");
    const { el, screen, name } = await mountOnDeviceProfiles();
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    expect(location.pathname).toBe("/profile");
    await travel(() => history.back());
    await flush(el);
    expect(location.pathname).toBe("/device-profiles");
    await expect
      .poll(() => profileListRoot(screen).querySelector("[data-test=edit-dp1]"))
      .not.toBeNull();
    await profileAction(screen, "edit-dp1");
    await expect.poll(() => name()?.value).toBe("Front counter");
    expect(location.pathname).toBe("/device-profiles/profile/dp1");

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    expect(location.pathname).toBe("/profile");
    closeProfileButton(el);
    await expect.poll(() => location.pathname).not.toBe("/profile");
    await flush(el);
    await screen.updateComplete;

    expect(location.pathname).toBe("/device-profiles/profile/dp1");
    expect(name()?.value).toBe("Front counter");
  });

  const menuProduct = {
    id: "p1",
    modifiers: [],
    menuId: "cat-a",
    categoryId: null,
    name: "Croquettes",
    customerName: null,
    unitId: "u1",
    unit: {
      id: "u1",
      staffName: "Unit",
      staffAbbreviation: "u",
      name: { es: "unidad" },
      abbreviation: { es: "u" },
      precision: 0,
    },
    description: null,
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "8.50",
    active: true,
    available: true,
    ordering: "public",
    allergens: null,

    image: null,
    color: null,
    variants: [],
    courseId: null,
  };
  const productEditorValue = {
    id: "p1",
    parentId: null,
    inherited: null,
    name: "Croquettes",
    customerName: null,
    description: null,
    kitchenName: null,
    image: null,
    unitId: "u1",
    unitPrice: "8.50",
    active: true,
    available: true,
    ordering: "public",
    variants: [],
    categoryId: null,
    color: null,
    modifiers: [],
    allergens: {},
    dietaryDeclarations: [],
    courseId: null,
  };
  async function mountOnMenu(overrides: Record<string, unknown> = {}) {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi
          .fn()
          .mockResolvedValue({ ...meResponse, permissions: ["product.manage", "venue.view"] }),
        getProfile: vi.fn().mockResolvedValue(ownProfile),
        listMenus: vi.fn().mockResolvedValue([{ id: "cat-a", name: "Lunch", active: true }]),
        listProducts: vi.fn().mockResolvedValue([menuProduct]),
        listUnits: vi.fn().mockResolvedValue([]),
        listExtraLists: vi.fn().mockResolvedValue([]),
        listOptionLists: vi.fn().mockResolvedValue([]),
        getProductEditor: vi.fn().mockResolvedValue(productEditorValue),
        liveData: new LiveData(),
        ...overrides,
      }),
    });
    await flush(el);
    const editor = () =>
      menu(el)?.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
        "dashboard-product-editor",
      );
    const price = () => editor()?.shadowRoot!.querySelector<WtInput>("[name=unit-price]");
    const fromBrowser = (type: string, detail: unknown) =>
      menu(el)!
        .shadowRoot!.querySelector("dashboard-product-browser")!
        .dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    const reprice = async (value: string) => {
      price()!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
      await flush(el);
    };
    const passThroughYourProfile = async () => {
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
      await flush(el);
      expect(location.pathname).toBe("/profile");
      closeProfileButton(el);
      await expect.poll(() => location.pathname).not.toBe("/profile");
      await flush(el);
    };
    return { el, editor, price, fromBrowser, reprice, passThroughYourProfile };
  }

  it("keeps the disk warning above a product editor that loads after it", async () => {
    history.replaceState(null, "", "/products/product/p1");
    const { promise, resolve } = deferred<typeof productEditorValue>();
    const { el, editor } = await mountOnMenu({
      getDiskStop: vi.fn().mockResolvedValue({ stopped: true }),
      getProductEditor: vi.fn(() => promise),
    });
    const warning = () => el.shadowRoot!.querySelector("wt-stop-screen");
    await expect.poll(() => warning()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
    expect(editor()?.open).not.toBe(true);
    resolve(productEditorValue);
    await expect.poll(() => editor()?.shadowRoot?.querySelector("wt-modal")?.open).toBe(true);
    expect(el.shadowRoot!.elementFromPoint(innerWidth / 2, innerHeight / 2)?.localName).toBe(
      "wt-stop-screen",
    );
  });

  it("closing Your profile keeps the product editor it opened over, with its unsaved price", async () => {
    history.replaceState(null, "", "/products/product/p1");
    const { el, editor, price, reprice, passThroughYourProfile } = await mountOnMenu();
    await expect.poll(() => editor()?.open).toBe(true);
    await expect.poll(() => price()?.value).toBe("8.50");
    await reprice("9.25");

    expect(unsavedOnUnload()).toBe(true);
    await passThroughYourProfile();

    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
    expect(location.pathname).toBe("/products/product/p1");
    expect(editor()?.open).toBe(true);
    expect(price()?.value).toBe("9.25");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  it("closing Your profile keeps a new product's editor, with its unsaved price", async () => {
    history.replaceState(null, "", "/products");
    const { el, editor, price, fromBrowser, reprice, passThroughYourProfile } = await mountOnMenu();
    await expect
      .poll(() => menu(el)?.shadowRoot!.querySelector("dashboard-product-browser"))
      .not.toBeNull();
    fromBrowser("add-product", { categoryId: null });
    await expect.poll(() => editor()?.open).toBe(true);
    await expect.poll(() => price()).not.toBeNull();
    await reprice("9.25");

    expect(unsavedOnUnload()).toBe(true);
    await passThroughYourProfile();

    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
    expect(location.pathname).toBe("/products/editor/new");
    expect(editor()?.open).toBe(true);
    expect(price()?.value).toBe("9.25");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  it.each([
    ["/products", "/products/product/p1", "Close"],
    ["/products/category/c1", "/products/product/p1/category/c1", "Close"],
    ["/products", "/products/product/p1", "Back"],
  ])(
    "a product editor whose read lands while Your profile shows over %s is named %s after %s",
    async (start, named, action) => {
      history.replaceState(null, "", start);
      let land!: () => void;
      const { el, editor, price, fromBrowser } = await mountOnMenu({
        getProductEditor: () =>
          new Promise((resolve) => {
            land = () => resolve(productEditorValue);
          }),
      });
      await expect
        .poll(() => menu(el)?.shadowRoot!.querySelector("dashboard-product-browser"))
        .not.toBeNull();
      fromBrowser("edit-product", { productId: "p1" });
      await expect.poll(() => land).toBeTypeOf("function");

      el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
      await flush(el);
      expect(location.pathname).toBe("/profile");
      land();
      await expect.poll(() => price()?.value).toBe("8.50");
      if (action === "Back") history.back();
      else closeProfileButton(el);
      await expect.poll(() => location.pathname).not.toBe("/profile");
      await flush(el);

      expect(location.pathname).toBe(named);
      expect(editor()?.open).toBe(true);
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      history.back();
      await expect.poll(() => location.pathname).toBe(start);
      await expect.poll(() => editor()?.open).toBe(false);
    },
  );

  it("disables the relocated Edit button until profile data has actually loaded, and never throws if clicked early", async () => {
    // Edit lives in the shell's footer, so it renders before getProfile() resolves, and
    // editDetails() reads the loaded profile.
    let resolveProfile!: (value: unknown) => void;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getProfile: vi.fn(() => new Promise((resolve) => (resolveProfile = resolve))),
      }),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    const editButton = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-test="edit-profile-details"]',
    )!;
    expect(editButton.disabled).toBe(true);
    // The public entry point itself is also guarded, independent of the button's disabled state.
    const profileScreen = el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen")!;
    expect(() => profileScreen.editDetails()).not.toThrow();

    resolveProfile({
      displayName: "Alex",
      firstNames: "Alex",
      lastNames: "Rivera",
      telephone: null,
      email: "alex@example.com",
      pendingEmail: null,
      locale: "en-GB",
      hasPassword: true,
      hasTotp: false,
      hasGoogle: false,
      passkeys: [],
    });
    await flush(el);
    await flush(el);
    expect(editButton.disabled).toBe(false);
  });

  it.each(["light", "dark"] as const)(
    "draws the profile's Edit quiet like Close until the profile has loaded, then blue (%s theme)",
    async (theme) => {
      let resolveProfile!: (value: unknown) => void;
      const { el } = await mountWidget<DashboardApp>(
        "dashboard-app",
        {
          api: stubApi({
            listStaff: vi.fn().mockResolvedValue([]),
            getProfile: vi.fn(() => new Promise((resolve) => (resolveProfile = resolve))),
          }),
        },
        theme,
      );
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
      await flush(el);
      const button = (test: string) =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test="${test}"]`)!;
      const fill = (host: Element) =>
        getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;
      const edit = button("edit-profile-details");
      const closeFill = fill(button("close-profile"));
      await edit.updateComplete;
      expect(edit.getAttribute("disabled")).not.toBeNull();
      expect(edit.variant).toBe("secondary");
      expect(fill(edit)).toBe(closeFill);
      resolveProfile({
        displayName: "Alex",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "alex@example.com",
        pendingEmail: null,
        locale: "en-GB",
        hasPassword: true,
        hasTotp: false,
        hasGoogle: false,
        passkeys: [],
      });
      await vi.waitFor(() => expect(edit.getAttribute("disabled")).toBeNull());
      expect(edit.variant).toBe("primary");
      await edit.updateComplete;
      expect(fill(edit)).not.toBe(closeFill);
    },
  );

  it("resets both the active tab and the Edit button's readiness on a fresh reopen, not stale state from the previous visit", async () => {
    // Only the fresh profile-screen instance announcing itself on connect resets `profileTab` and
    // `profileReady`; nothing in the shell resets them on close.
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getProfile: vi.fn().mockResolvedValue({
          displayName: "Alex",
          firstNames: "Alex",
          lastNames: "Rivera",
          telephone: null,
          email: "alex@example.com",
          pendingEmail: null,
          locale: "en-GB",
          hasPassword: true,
          hasTotp: false,
          hasGoogle: false,
          passkeys: [],
        }),
      }),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    const editButton = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        '[data-test="edit-profile-details"]',
      );
    expect(editButton()!.disabled).toBe(false);

    // Switch to Security — Edit disappears (Security has no equivalent single action) — then close.
    const profileScreen = el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen")!;
    const wtTabs = profileScreen.shadowRoot!.querySelector("wt-tabs")!;
    wtTabs.dispatchEvent(new CustomEvent("wt-tab-change", { detail: { value: "security" } }));
    await profileScreen.updateComplete;
    await flush(el);
    expect(editButton()).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
    await flush(el);
    await expect.poll(() => profileScreen.isConnected).toBe(false);

    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    expect(editButton()).not.toBeNull();
    expect(editButton()!.disabled).toBe(false);
  });

  it("closing Change PIN leaves Account settings open", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getProfile: vi.fn().mockResolvedValue({
          displayName: "Alex",
          firstNames: "Alex",
          lastNames: "Rivera",
          telephone: null,
          email: "alex@example.com",
          pendingEmail: null,
          locale: "en-GB",
          hasPin: true,
          hasPassword: true,
          hasTotp: false,
          hasGoogle: false,
          passkeys: [],
        }),
      }),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    await flush(el);
    const outerModal = el.shadowRoot!.querySelector("wt-modal")!;
    expect(outerModal.open).toBe(true);

    const profileScreen = el.shadowRoot!.querySelector("dashboard-profile-screen")!;
    await new Promise((r) => setTimeout(r, 0));
    await profileScreen.updateComplete;
    await el.updateComplete;
    profileScreen.shadowRoot!.querySelector<HTMLElement>("[data-test=change-pin]")!.click();
    await profileScreen.updateComplete;
    const innerModal = profileScreen.shadowRoot!.querySelector("wt-modal")!;
    expect(innerModal.open).toBe(true);

    profileScreen.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await profileScreen.updateComplete;
    await flush(el);
    expect(innerModal.open).toBe(false);
    expect(outerModal.open).toBe(true);
    expect(el.shadowRoot!.querySelector("dashboard-profile-screen")).not.toBeNull();
  });

  it("prepares no way to sign in for someone already signed in", async () => {
    let resolveMe!: (value: typeof meResponse) => void;
    const getGoogleConfig = vi.fn().mockResolvedValue({ configured: false });
    const api = stubApi({
      getGoogleConfig,
      getMe: vi.fn(() => new Promise((resolve) => (resolveMe = resolve))),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    resolveMe(meResponse);
    await flush(el);
    expect(staff(el) ?? overview(el)).toBeTruthy();
    expect(getGoogleConfig).not.toHaveBeenCalled();
  });

  it("prepares the ways to sign in once the check finds nobody signed in", async () => {
    let rejectMe!: (error: unknown) => void;
    const getGoogleConfig = vi.fn().mockResolvedValue({ configured: false });
    const api = stubApi({
      getGoogleConfig,
      getMe: vi.fn(() => new Promise((_, reject) => (rejectMe = reject))),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(getGoogleConfig).not.toHaveBeenCalled();
    rejectMe({ code: "management_session.required" });
    await flush(el);
    await vi.waitFor(() => expect(getGoogleConfig).toHaveBeenCalledOnce());
  });

  it("opens the ordinary email step when signed out and following an old invitation link", async () => {
    history.replaceState(
      { external: "retained" },
      "",
      "/account?token=t1&purpose=invitation&keep=1#email=old%40example.test&view=keep",
    );
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => {
      push.mockRestore();
    });
    const api = signedOut();
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(api.getMe).toHaveBeenCalledOnce();
    const email =
      login(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="email"]',
      );
    expect(email?.value).toBe("");
    expect(location.pathname + location.search + location.hash).toBe("/account?keep=1#view=keep");
    expect(history.state).toMatchObject({ external: "retained" });
    expect(push).not.toHaveBeenCalled();
  });

  it("treats ANY probe rejection as not-logged-in, never an unhandled rejection", async () => {
    const api = stubApi({ getMe: vi.fn().mockRejectedValue(new Error("network down")) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
  });

  it("contains the logged-in event so it does not leak past the shell (stopPropagation)", async () => {
    // `host` is outside the shell's shadow root, so a listener there fires only if propagation escaped.
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const escaped = vi.fn();
    host.addEventListener("logged-in", escaped);

    emitLoggedIn(login(el)!);
    await flush(el);

    expect(overview(el)).toBeTruthy();
    expect(escaped).not.toHaveBeenCalled();
  });

  it("preserves an existing shortcut when account setup finishes without a Remember choice", async () => {
    const saved = JSON.stringify({ email: "saved@example.test", method: "password" });
    localStorage.setItem("waitron-login-preference", saved);
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "new-person",
          roleIds: ["manager"],
          email: "new@example.test",
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    login(el)!.dispatchEvent(
      new CustomEvent("logged-in", {
        detail: {
          personId: "new-person",
          accountSetup: true,
          loginMethod: "password",
          rememberEmail: false,
        },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(localStorage.getItem("waitron-login-preference")).toBe(saved);
  });

  it("remembers the authenticated email and method only after login succeeds", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "actual-person",
          roleIds: ["manager"],
          email: "actual@example.com",
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli Test SL",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    login(el)!.dispatchEvent(
      new CustomEvent("logged-in", {
        detail: { personId: "untrusted", loginMethod: "passkey", rememberEmail: true },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(JSON.parse(localStorage.getItem("waitron-login-preference")!)).toEqual({
      email: "actual@example.com",
      method: "passkey",
    });
    expect(sessionStorage.getItem("waitron-login-preference")).toBeNull();
  });

  it("does not carry a remembered account's consent to a different passkey identity", async () => {
    localStorage.setItem(
      "waitron-login-preference",
      JSON.stringify({ email: "saved@example.com", method: "passkey" }),
    );
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "other",
          roleIds: ["manager"],
          email: "other@example.com",
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Deli Test SL",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    emit(login(el)!, "logged-in", {
      loginMethod: "passkey",
      rememberEmail: true,
      rememberedEmail: "saved@example.com",
    });
    await flush(el);
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
  });

  it("remembers an opted-in Google callback only after its identity probe succeeds", async () => {
    history.replaceState(null, "", "/?login=google");
    sessionStorage.setItem(
      "waitron-google-login-preference",
      JSON.stringify({ expiresAt: Date.now() + 60000 }),
    );
    let resolve!: (value: unknown) => void;
    const api = stubApi({
      getMe: vi.fn().mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(localStorage.getItem("waitron-login-preference")).toBeNull();
    expect(sessionStorage.getItem("waitron-google-login-preference")).toBeNull();
    expect(location.search).not.toContain("login=google");
    resolve({
      personId: "google-person",
      roleIds: ["manager"],
      email: "google@example.com",
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions: ["venue.view"],
      modules: [],
    });
    await flush(el);
    expect(JSON.parse(localStorage.getItem("waitron-login-preference")!)).toEqual({
      email: "google@example.com",
      method: "google",
    });
  });

  it.each(["failed", "different-account", "not-callback", "no-intent"])(
    "does not save Google preference for %s",
    async (scenario) => {
      history.replaceState(null, "", scenario === "not-callback" ? "/" : "/?login=google");
      if (scenario !== "no-intent")
        sessionStorage.setItem(
          "waitron-google-login-preference",
          JSON.stringify({ expiresAt: Date.now() + 60000, rememberedEmail: "saved@example.com" }),
        );
      const api = stubApi({
        getMe:
          scenario === "failed"
            ? vi.fn().mockRejectedValue({ code: "management_session.required" })
            : vi.fn().mockResolvedValue({
                personId: "other",
                roleIds: ["manager"],
                email: "other@example.com",
                locale: null,
                venueLocale: "es-ES",
                sessionDefault: "es-ES",
                venueName: "Deli Test SL",
                permissions: ["venue.view"],
                modules: [],
              }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      expect(localStorage.getItem("waitron-login-preference")).toBeNull();
      expect(sessionStorage.getItem("waitron-google-login-preference")).toBeNull();
    },
  );

  it("does not show the logout control on the login screen", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(logoutBtn(el)).toBeNull();
  });

  it("logout: ends the session and returns to login (manager → login)", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(overview(el)).toBeTruthy();

    logoutBtn(el)!.click();
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(login(el)).toBeTruthy();
    expect(overview(el)).toBeNull();
    expect(venueName(el)!.textContent?.trim()).toBe("Deli Test SL");
    expect(logoutBtn(el)).toBeNull();
  });

  async function pressSetPassword(
    requestPasswordReset: DashboardApi["requestPasswordReset"],
    logout: DashboardApi["logout"],
  ) {
    const api = stubApi({
      getProfile: vi.fn().mockResolvedValue({ ...ownProfile, hasPassword: false }),
      liveData: new LiveData(),
      logout,
      requestPasswordReset,
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await expect.poll(() => overview(el)).not.toBeNull();
    const screen = overview(el)!;
    let value = "Original";
    const draft = leaveCoordinatorFor(screen)!.register({
      id: screen,
      current: () => value,
      snapshot: (text) => text,
      equal: (a, b) => a === b,
      restore: (text) => {
        value = text;
      },
    });
    value = "Edited";
    draft.changed();
    setLocale("en-GB");
    const confirmation = el.shadowRoot!.querySelector("dashboard-fresh-sign-in-dialog")!;
    const stop = new AbortController();
    const result = confirmation.show(stop.signal);
    const action = () =>
      confirmation.shadowRoot!.querySelector("wt-button[data-test=set-password]");
    await expect.poll(action).not.toBeNull();
    const actions = confirmation.shadowRoot!.querySelector("wt-form-actions")!;
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(
      "Your account has no password or passkey.",
    );
    await userEvent.click(action()!);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    return { el, actions, result, question, stop, draftValue: () => value };
  }

  it("Set password asks for the email, then signs out and opens password recovery", async () => {
    const signedOut = deferred<void>();
    const logout = vi.fn(() => signedOut.promise);
    const requestPasswordReset = vi.fn(async () => {});
    const { el, result, question } = await pressSetPassword(requestPasswordReset, logout);
    expect(await result).toBe(false);
    await expect.poll(() => question.open).toBe(true);
    expect(requestPasswordReset).toHaveBeenCalledExactlyOnceWith("manager@example.com");
    expect(logout).not.toHaveBeenCalled();
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    await expect.poll(() => logout.mock.calls.length).toBe(1);
    expect(login(el)).toBeNull();
    signedOut.resolve();
    await expect
      .poll(() => login(el)?.shadowRoot?.querySelector("[data-test=reset-sent]"))
      .toBeTruthy();
    expect(overview(el)).toBeNull();
    expect(login(el)!.shadowRoot!.querySelector("[data-test=resend-reset]")!.textContent).toMatch(
      /\d+/,
    );
    expect(requestPasswordReset).toHaveBeenCalledExactlyOnceWith("manager@example.com");
  });

  it("the resend wait runs from when Set password asked for the email", async () => {
    const { el, question } = await pressSetPassword(
      vi.fn(async () => {}),
      vi.fn(async () => {}),
    );
    await expect.poll(() => question.open).toBe(true);
    const later = Date.now() + 61_000;
    const now = vi.spyOn(Date, "now").mockImplementation(() => later);
    onTestFinished(() => now.mockRestore());
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    const resend = () =>
      login(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=resend-reset]",
      );
    await expect.poll(resend).toBeTruthy();
    expect(resend()!.disabled).toBe(false);
    expect(resend()!.textContent).not.toMatch(/\d/);
  });

  it("Set password keeps the person signed in when the box cannot send the email", async () => {
    const logout = vi.fn(async () => {});
    const { el, actions, result, question, stop, draftValue } = await pressSetPassword(
      vi.fn().mockRejectedValue({ code: "account_action.delivery_unavailable" }),
      logout,
    );
    await expect
      .poll(async () => (await formMessageOf(actions))?.textContent?.trim())
      .toBe("This box cannot send email. The temporary password was not sent.");
    expect(question.open).toBe(false);
    expect(logout).not.toHaveBeenCalled();
    expect(overview(el)).not.toBeNull();
    expect(draftValue()).toBe("Edited");
    stop.abort();
    expect(await result).toBe(false);
  });

  it("Keep editing after Set password keeps the session and the draft", async () => {
    const logout = vi.fn(async () => {});
    const requestPasswordReset = vi.fn(async () => {});
    const { el, question, draftValue } = await pressSetPassword(requestPasswordReset, logout);
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    await expect.poll(() => question.open).toBe(false);
    expect(requestPasswordReset).toHaveBeenCalledOnce();
    expect(logout).not.toHaveBeenCalled();
    expect(overview(el)).not.toBeNull();
    expect(draftValue()).toBe("Edited");
  });

  describe.each([
    ["extras", "extra", "e1"],
    ["options", "option", "o1"],
  ] as const)("%s products", (kind, row, id) => {
    async function openUsage(allowed: boolean) {
      history.replaceState(null, "", `/${kind}`);
      const list = {
        id,
        name: "Choices",
        active: true,
        items: [],
        labels: [],
        usage: { products: 1 },
      };
      const dependants = vi
        .fn()
        .mockResolvedValue({ products: [{ id: "p1", name: "Croquettes" }] });
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          permissions: ["menu.manage", ...(allowed ? ["venue.view"] : [])],
        }),
        listUnits: vi.fn().mockResolvedValue([]),
        listExtraLists: vi.fn().mockResolvedValue(kind === "extras" ? [list] : []),
        listOptionLists: vi.fn().mockResolvedValue(kind === "options" ? [list] : []),
        listProducts: vi.fn().mockResolvedValue([menuProduct]),
        getProductEditor: vi.fn().mockResolvedValue(productEditorValue),
        getExtraListDependants: dependants,
        getOptionListDependants: dependants,
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      const screen = () => el.shadowRoot!.querySelector("dashboard-modifiers-screen")?.shadowRoot;
      const count = () =>
        screen()
          ?.querySelector<HTMLElementTagNameMap["wt-data-table"]>(`[data-test=${row}-lists]`)
          ?.shadowRoot?.querySelector<HTMLElement>(`[data-test=used-by-${row}-${id}]`);
      await expect.poll(count).toBeTruthy();
      count()!.click();
      const modal = () =>
        screen()?.querySelector<HTMLElementTagNameMap["wt-modal"]>("[data-test=detail-modal]");
      const table = () => modal()?.querySelector("wt-data-table");
      await expect.poll(() => table()?.shadowRoot?.textContent).toContain("Croquettes");
      return { el, modal, table: table()! };
    }
    it("Back returns to Used by", async () => {
      const { el, modal, table } = await openUsage(true);
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      table.shadowRoot!.querySelector<HTMLAnchorElement>("a.row-activate")!.click();
      await expect
        .poll(
          () =>
            menu(el)
              ?.shadowRoot?.querySelector("dashboard-product-editor")
              ?.shadowRoot?.querySelector("wt-modal")?.open,
        )
        .toBe(true);
      expect(location.pathname).toBe("/products/product/p1");
      expect(push).toHaveBeenCalledTimes(1);
      history.back();
      await expect.poll(() => modal()?.open).toBe(true);
      expect(location.pathname).toBe(`/${kind}/list/${id}/view/used-by`);
      history.back();
      await expect.poll(() => modal()?.open).toBe(false);
      expect(location.pathname).toBe(`/${kind}`);
    });
    it("Menu access alone keeps product names plain", async () => {
      const { table } = await openUsage(false);
      expect(table.searchable).toBe(true);
      expect(
        table.shadowRoot!.querySelector("tbody :is(a,button,wt-button,[part=row-link-chevron])"),
      ).toBeNull();
    });
  });

  it("opens a product from Units and reopens that unit's Products when Back returns", async () => {
    history.replaceState(null, "", "/overview");
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      listUnits: vi.fn().mockResolvedValue([]),
      listExtraLists: vi.fn().mockResolvedValue([]),
      listOptionLists: vi.fn().mockResolvedValue([]),
      listProducts: vi.fn().mockResolvedValue([menuProduct]),
      getProductEditor: vi.fn().mockResolvedValue(productEditorValue),
      listUnitProducts: vi.fn().mockResolvedValue([{ id: "p1", name: "Croquettes", active: true }]),
      listUnitsWithProductCounts: vi.fn().mockResolvedValue([
        {
          id: "u1",
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { es: "kg" },
          abbreviation: { es: "kg" },
          precision: 0,
          productCount: 0,
        },
      ]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await navigationGuardFor(window)!.write("/units");
    await expect.poll(() => units(el)).toBeTruthy();
    const table = units(el)!.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const productsLink = () =>
      table.shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]");
    await expect.poll(productsLink).toBeTruthy();
    productsLink()!.click();
    const products = () =>
      units(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=in-use-dialog]",
      );
    await vi.waitFor(() => expect(products()?.open).toBe(true));
    const productTable = products()!.querySelector("wt-data-table")!;
    await productTable.updateComplete;
    const link = productTable.shadowRoot!.querySelector<HTMLAnchorElement>("a.row-activate")!;
    expect(link.getAttribute("href")).toBe("/products/product/p1");
    expect(location.pathname).toBe("/units/view/u1");
    link.click();
    await flush(el);
    expect(menu(el)).toBeTruthy();
    expect(units(el)).toBeNull();
    expect(location.pathname).toBe("/products/product/p1");
    await expect
      .poll(
        () =>
          menu(el)
            ?.shadowRoot!.querySelector("dashboard-product-editor")
            ?.shadowRoot?.querySelector("wt-modal")?.open,
      )
      .toBe(true);

    history.back();
    await vi.waitFor(() => expect(products()?.open).toBe(true));
    expect(location.pathname).toBe("/units/view/u1");
    expect(api.listUnitProducts).toHaveBeenNthCalledWith(2, "u1");
    products()!.querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/units"));
    history.back();
    await expect.poll(() => overview(el)).toBeTruthy();
  });

  it("restores Edit with Forward and protects an edited unit on Back and Escape", async () => {
    history.replaceState(null, "", "/overview");
    const api = stubApi({
      listUnitsWithProductCounts: vi
        .fn()
        .mockResolvedValue([{ ...menuProduct.unit, productCount: 0 }]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await navigationGuardFor(window)!.write("/units");
    await expect.poll(() => units(el)).toBeTruthy();
    const root = units(el)!.shadowRoot!;
    const link = () =>
      root
        .querySelector("wt-data-table")
        ?.shadowRoot?.querySelector<HTMLAnchorElement>("a.row-activate");
    await expect.poll(link).toBeTruthy();
    link()!.click();
    const form = root.querySelector("dashboard-unit-form")!;
    await expect.poll(() => form.open).toBe(true);
    history.back();
    await expect.poll(() => form.open).toBe(false);
    expect(location.pathname).toBe("/units");
    history.forward();
    await expect.poll(() => form.open).toBe(true);
    const field =
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=staffName]")!;
    await field.updateComplete;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Edited unit");
    const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    history.back();
    await expect.poll(() => warning.open).toBe(true);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => warning.open).toBe(false);
    expect(location.pathname).toBe("/units/unit/u1");
    expect(field.value).toBe("Edited unit");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => warning.open).toBe(true);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => form.open).toBe(false);
    expect(location.pathname).toBe("/units");
    history.back();
    await expect.poll(() => overview(el)).toBeTruthy();
  });

  it("navigates between the staff and menu screens", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);

    expect(overview(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
    expect(menu(el)).toBeNull();
    expect(navStaff(el)).toBeTruthy();
    expect(navProducts(el)).toBeTruthy();

    navStaff(el)!.click();
    await flush(el);
    expect(staff(el)).toBeTruthy();
    expect((staff(el) as unknown as { currentPersonId: string }).currentPersonId).toBe("p1");
    expect(overview(el)).toBeNull();

    navProducts(el)!.click();
    await flush(el);
    expect(menu(el)).toBeTruthy();
    expect(staff(el)).toBeNull();

    navStaff(el)!.click();
    await flush(el);
    expect(staff(el)).toBeTruthy();
    expect(menu(el)).toBeNull();
  });

  it("navigates to the sales screen and back to overview", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(navOverview(el)).toBeTruthy();
    expect(navSales(el)).toBeTruthy();

    navSales(el)!.click();
    await flush(el);
    expect(sales(el)).toBeTruthy();
    expect(overview(el)).toBeNull();
    expect(mountedScreens(el)).toEqual(["dashboard-sales-screen"]);
    expect(countH1(el)).toBe(1);

    navOverview(el)!.click();
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(sales(el)).toBeNull();
    expect(mountedScreens(el)).toEqual(["dashboard-overview-screen"]);
    expect(countH1(el)).toBe(1);
  });

  it("keeps Staffing and Rota out of the Calendar when both views are available under Team", async () => {
    const request: DashboardRequest = async (path) =>
      path === "/management-api/venue-service/opening-hours"
        ? ({
            businessDayClock: {
              timeZone: "Europe/Madrid",
              dayCutover: "06:00",
              cutoverChanges: [],
            },
            clockRevision: 0,
            currentBusinessDay: "2026-10-12",
            pending: null,
            timeZone: "Europe/Madrid",
            clockReadable: true,
            dayCutover: "06:00",
            menus: [],
            seasons: [],
            currentSeasonId: null,
            departments: [],
          } as never)
        : new Promise<never>(() => {});
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["venue-service", "staffing"],
        permissions: ["venue.view", "schedule.manage"],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
    await flush(el);
    expect(navItem(el, "opening-hours")).not.toBeNull();
    expect(navRoster(el)).toBeNull();
    navItem(el, "opening-hours")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-opening-hours-screen")).not.toBeNull();
    expect(roster(el)).toBeNull();
    expect(mountedScreens(el)).toEqual([]);
    expect(allH1(el.shadowRoot!)).toHaveLength(1);
    const calendar = el.shadowRoot!.querySelector("dashboard-opening-hours-screen")!;
    const moduleSwitch = calendar.shadowRoot!.querySelector(
      'wt-segmented-control[name="calendarView"]',
    );
    const buttons = moduleSwitch?.shadowRoot;
    expect(buttons?.querySelector('button[value="rota"]') ?? null).toBeNull();
    expect(buttons?.querySelector('button[value="staffing"]') ?? null).toBeNull();
  });

  it("navigates to the approvals screen", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navApprovals(el)).toBeTruthy();
    navApprovals(el)!.click();
    await flush(el);
    expect(approvals(el)).toBeTruthy();
    expect(mountedScreens(el)).toEqual(["dashboard-approvals-screen"]);
    expect(countH1(el)).toBe(1);
  });

  it("opens Overview for a copied invoice link without Manage purchases", async () => {
    history.replaceState(null, "", "/purchases/purchase/pi-1");
    const api = stubApi({ getMe: vi.fn().mockResolvedValue(venueViewer([])) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(location.pathname).toBe("/overview");
    expect(overview(el)).not.toBeNull();
    expect(api.listPurchaseInvoices).not.toHaveBeenCalled();
  });

  it("navigates to the purchases screen", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navPurchases(el)).toBeTruthy();
    navPurchases(el)!.click();
    await flush(el);
    expect(purchases(el)).toBeTruthy();
    expect(mountedScreens(el)).toEqual(["dashboard-purchases-screen"]);
    expect(countH1(el)).toBe(1);
  });

  const venueServiceRequest: DashboardRequest = async (path, method, body, options) =>
    path === "/management-api/venue-service"
      ? ({
          departments: [],
          zones: [],
          hours: [],
          readiness: [],
          needsClearingDepartmentIds: [],
          lateSendManagerDepartmentIds: [],
          warningMinutesByDepartment: {},
          estimatedMarginByDepartment: {},
        } as never)
      : stubRequest(path, method, body, options);

  const settingsTabKeys = (el: DashboardApp) =>
    [
      ...venueSettings(el)!
        .shadowRoot!.querySelector("wt-tabs")!
        .shadowRoot!.querySelectorAll('[role="tab"]'),
    ].map((tab) => tab.getAttribute("data-key"));

  it("opens Venue settings under one h1, with Business first", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "venue-service"],
        permissions: [...meResponse.permissions, "venue.configure"],
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: venueServiceRequest,
    });
    await flush(el);
    navVenueSettings(el)!.click();
    await flush(el);
    expect(mountedScreens(el)).toEqual(["dashboard-venue-settings-screen"]);
    const page = venueSettings(el)!;
    expect(settingsTabKeys(el)).toEqual(["business", "venue", "languages"]);
    expect(page.shadowRoot!.querySelector("dashboard-kitchen-screen")).toBeNull();
    expect(allH1(el.shadowRoot!)).toHaveLength(1);
    expect(location.pathname).toBe("/venue-settings/view/business");
  });

  it("venue service adds no panel to Venue settings, and the Kitchen address opens Business", async () => {
    history.replaceState(null, "", "/venue-settings/view/kitchen");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "venue-service"],
        permissions: [...meResponse.permissions, "venue.configure"],
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: venueServiceRequest,
    });
    await flush(el);
    expect(location.pathname).toBe("/venue-settings/view/business");
    expect(settingsTabKeys(el)).toEqual(["business", "venue", "languages"]);
  });

  it("has no Kitchen tab when venue service is disabled", async () => {
    history.replaceState(null, "", "/venue-settings/view/kitchen");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings"],
        permissions: ["booking.manage", "venue.configure", "venue.view"],
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(settingsTabKeys(el)).toEqual(["business", "venue", "languages"]);
    expect(location.pathname).toBe("/venue-settings/view/business");
  });

  it("hands each core panel the shell's api", async () => {
    history.replaceState(null, "", "/venue-settings/view/business");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions: ["venue.view"] }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const page = venueSettings(el)!;
    for (const tag of [
      "dashboard-venue-details-panel",
      "dashboard-venue-defaults-panel",
      "dashboard-venue-privacy-panel",
      "dashboard-venue-languages-panel",
    ])
      expect(page.shadowRoot!.querySelector<HTMLElement & { api: DashboardApi }>(tag)!.api).toBe(
        api,
      );
    expect(location.pathname).toBe("/venue-settings/view/business");
  });

  it("replaces the retired Tables tab's address with the first visible tab", async () => {
    history.replaceState(null, "", "/venue-settings/view/tables");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          modules: ["bookings", "venue-service"],
          permissions: ["booking.manage", "venue.configure", "venue.view"],
        }),
        getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
        listStaff: vi.fn().mockResolvedValue([]),
      }),
      request: venueServiceRequest,
    });
    await flush(el);
    expect(location.pathname).toBe("/venue-settings/view/business");
    expect(
      venueSettings(el)!.shadowRoot!.querySelector("dashboard-service-status-screen"),
    ).toBeNull();
  });

  it.each(["/kitchen", "/statuses", "/receipts", "/receipt", "/location-settings"])(
    "treats the retired address %s as an unknown screen",
    async (path) => {
      history.replaceState(null, "", path);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      expect(overview(el)).not.toBeNull();
      expect(location.pathname).toBe("/overview");
    },
  );

  it("returns from Adjustment report entries after a session recheck and remount", async () => {
    history.replaceState(null, "", "/adjustment-report");
    const getMe = vi.fn().mockResolvedValue({
      ...venueViewer(["report.view"]),
      modules: ["adjustments"],
    });
    const none = { count: 0, reduction: "0.00", cancelledNominalValue: "0.00" };
    const totals = {
      ...none,
      byAction: { cancel: none, comp: none, discount_percent: none, discount_amount: none },
      byStage: { beforeFiring: none, afterFiring: none, afterServing: none, billDiscount: none },
      byReason: [],
    };
    const request: DashboardRequest = async (path, method, body, options) => {
      if (path === "/management-api/adjustments/report")
        return {
          fromBusinessDay: "2026-09-29",
          toBusinessDay: "2026-09-29",
          overall: { ...totals, sales: "0.00", ratePercent: null },
          people: [],
          guests: totals,
        } as never;
      if (path.startsWith("/management-api/adjustments/report/entries?"))
        return { entries: [], next: null } as never;
      return stubRequest(path, method, body, options);
    };
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe, liveData: new LiveData() }),
      request,
    });
    const report = () => el.shadowRoot!.querySelector("dashboard-adjustment-report-screen");
    const entries = () => report()?.shadowRoot?.querySelector('[data-test="entries"]');
    const guestsCell = () =>
      report()
        ?.shadowRoot?.querySelector('[data-test="people"]')
        ?.shadowRoot?.querySelector<HTMLElement>('tr[data-row-key="guests"] td');
    await expect.poll(guestsCell).toBeTruthy();
    const guard = navigationGuardFor(window)!;
    const listIndex = guard.position.index;
    await userEvent.click(guestsCell()!);
    await expect
      .poll(() => entries()?.shadowRoot?.querySelector(".message")?.textContent?.trim())
      .toBe("No hay ajustes en estas jornadas.");
    expect(location.pathname).toBe("/adjustment-report/entries/guests");
    await guard.write("/overview");
    await expect.poll(report).toBeNull();
    const probes = getMe.mock.calls.length;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => getMe.mock.calls.length).toBeGreaterThan(probes);
    history.back();
    await expect.poll(entries).toBeTruthy();
    await userEvent.click(
      report()!.shadowRoot!.querySelector<HTMLElement>('[data-test="close-entries"]')!,
    );
    await expect.poll(() => location.pathname).toBe("/adjustment-report");
    expect(guard.position.index).toBe(listIndex);
    await expect.poll(entries).toBeNull();
  });

  it("shows Voids and comps as a page under Venue setup to a manager of adjustments", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "adjustments"],
        permissions: ["booking.manage", "adjustment.manage", "report.view", "venue.view"],
      }),
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: adjustmentsRequest,
    });
    await flush(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-adjustment-reasons-screen")).not.toBeNull(),
    );
    expect(location.pathname).toBe("/adjustment-reasons");
    expect(navItem(el, "adjustment-report")).not.toBeNull();
    const root = el.shadowRoot!;
    expect(
      root.querySelector("#nav-group-panel-operations [data-test=nav-adjustment-reasons]"),
    ).not.toBeNull();
    const pinned = [...root.querySelectorAll<HTMLElement>("#nav-group-panel-overview .nav-item")];
    expect(pinned.map((item) => item.dataset.test)).toEqual([
      "nav-overview",
      "nav-bookings",
      "nav-find",
    ]);
  });

  describe("saved adjustment reason links", () => {
    async function mountReasons(save = deferred<unknown>()) {
      history.replaceState(null, "", "/adjustment-reasons");
      const rows = ["Entry error", "Complaint"].map((name, position) => ({
        id: position ? "comp" : "void",
        name,
        names: {},
        kind: position ? "comp" : "void",
        actions: position ? ["comp"] : ["cancel"],
        maxPercentBp: null,
        maxAmount: null,
        noteRequired: false,
        position,
      }));
      const update = vi.fn<(path: string, body: unknown) => Promise<unknown>>(() => save.promise);
      const request: DashboardRequest = (path, method, body, options) => {
        if (path === "/management-api/adjustments/reasons")
          return Promise.resolve({ reasons: rows } as never);
        if (path.startsWith("/management-api/adjustments/reasons/") && method === "PUT")
          return update(path, body) as never;
        if (path.startsWith("/management-api/content-translations?")) {
          const [kind, id] = new URL(path, location.href).searchParams.get("target")!.split(":");
          return nameTargets(rows, true)({ targets: [{ kind, id }] });
        }
        return adjustmentsRequest(path, method, body, options);
      };
      const getMe = vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["adjustments"],
        permissions: ["adjustment.manage", "venue.view"],
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe,
          liveData: new LiveData(),
        }),
        request,
      });
      const root = () =>
        el.shadowRoot!.querySelector("dashboard-adjustment-reasons-screen")?.shadowRoot;
      const find = (test: string) => root()?.querySelector<HTMLElement>(`[data-test="${test}"]`);
      const name = () => root()?.querySelector<WtInput>('wt-input[name="name"]');
      const type = async (control: HTMLElement, value: string) => {
        await (control as WtInput).updateComplete;
        await userEvent.fill(control.shadowRoot!.querySelector("input")!, value);
      };
      const decide = async (choice: "keep" | "discard") => {
        const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
        await expect.poll(() => question.open).toBe(true);
        await question.updateComplete;
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
        await expect.poll(() => question.open).toBe(false);
      };
      await expect.poll(() => find("open-comp")).toBeTruthy();
      return { el, root, find, name, type, decide, save, update, getMe };
    }

    it("Back protects a reason translation before Done", async () => {
      const { find, root, name, type, decide } = await mountReasons();
      setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
      find("open-comp")!.click();
      await expect.poll(() => name()?.value).toBe("Complaint");
      root()!.querySelector<HTMLElement>(".translation-action wt-button")!.click();
      const translation = () =>
        root()!
          .querySelector("dashboard-form-translations")
          ?.shadowRoot?.querySelector("dashboard-content-translation-window")
          ?.shadowRoot?.querySelectorAll("wt-input")[1];
      await expect.poll(translation).toBeTruthy();
      await type(translation()!, "Guest complaint");
      history.back();
      await decide("keep");
      expect(translation()?.value).toBe("Guest complaint");
    });

    it("marks only the overlong reason translation", async () => {
      const { find, root, name, update } = await mountReasons();
      setContentLanguages({ defaultLanguage: "en", languages: ["en", "es", "ca"] });
      find("open-comp")!.click();
      await expect.poll(() => name()?.value).toBe("Complaint");
      const main = root()!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="names-en"]')!;
      expect.soft(getComputedStyle(main.closest("fieldset")!).rowGap).toBe("12px");
      const long = "x".repeat(501);
      await editSecondName(root()!.host as HTMLElement, long);
      find("save-editor")!.click();
      await expect.poll(() => root()!.querySelector(".details .error")).toBeTruthy();
      const errors = root()!.querySelectorAll(".details .error");
      expect.soft(errors).toHaveLength(1);
      expect(errors[0]!.parentElement!.textContent).toContain(long);
      expect.soft(main.invalid).toBe(false);
      expect(root()!.querySelector("#error-names")).toBeNull();
      expect(update).not.toHaveBeenCalled();
    });

    it("shows the staff reason as the fallback even with a different main translation", async () => {
      const { find, root, name } = await mountReasons();
      setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
      find("open-comp")!.click();
      await expect.poll(() => name()?.value).toBe("Complaint");
      const main = root()!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="names-en"]')!;
      await userEvent.fill(main.shadowRoot!.querySelector("input")!, "Main reason");
      root()!.querySelector<HTMLElement>(".translation-action wt-button")!.click();
      const inputs = () =>
        root()!
          .querySelector("dashboard-form-translations")
          ?.shadowRoot?.querySelector("dashboard-content-translation-window")
          ?.shadowRoot?.querySelectorAll("wt-input");
      await expect.poll(() => inputs()?.length).toBe(2);
      expect.soft(inputs()![1]!.label).toBe(t("units.name"));
      expect(inputs()![1]!.inherited?.value).toBe("Complaint");
    });

    it.each(["void", "comp"])(
      "stages the %s translation until the reason is saved",
      async (kind) => {
        const { find, root, name, save, update } = await mountReasons();
        setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
        find("open-" + kind)!.click();
        await expect.poll(() => name()?.value).toBeTruthy();
        expect(root()!.querySelector('[name="names-es"]')).toBeNull();
        const host = root()!.host as HTMLElement;
        await expect.poll(() => root()!.querySelector(".translation-action")).toBeTruthy();
        await editSecondName(host, "Guest reason");
        expect(root()!.textContent).toContain("Guest reason");
        expect(update).not.toHaveBeenCalled();
        find("save-editor")!.click();
        await expect
          .poll(() => update)
          .toHaveBeenCalledWith(
            "/management-api/adjustments/reasons/" + kind,
            expect.objectContaining({ names: { es: "Guest reason" } }),
          );
        save.resolve({});
      },
    );

    it("guards the departing reason, keeps the bill limit, and ignores a late save answer", async () => {
      const { el, root, find, name, type, decide, save, update } = await mountReasons();
      const limit =
        root()!.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="maxBillComp"]')!;
      await type(limit, "12");
      find("open-comp")!.click();
      await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/comp");
      await expect.poll(() => name()?.value).toBe("Complaint");
      await type(name()!, "Edited complaint");
      history.back();
      await decide("keep");
      expect(location.pathname).toBe("/adjustment-reasons/reason/comp");
      expect(name()?.value).toBe("Edited complaint");
      find("save-editor")!.click();
      await expect.poll(() => update).toHaveBeenCalledOnce();
      history.back();
      await decide("discard");
      await expect.poll(() => name()).toBeNull();
      expect(limit.value).toBe("12");
      find("open-void")!.click();
      await expect.poll(() => name()?.value).toBe("Entry error");
      await type(name()!, "Edited entry error");
      expect(find("save-editor")?.hasAttribute("disabled")).toBe(false);
      save.resolve(undefined);
      await flush(el);
      expect(name()?.value).toBe("Edited entry error");
      expect(location.pathname).toBe("/adjustment-reasons/reason/void");
    });

    it("guards Forward from Add and closes an owned reason entry after returning to the page", async () => {
      const { el, root, find, name, type, decide, getMe } = await mountReasons();
      const guard = navigationGuardFor(window)!;
      const listEntry = guard.position.index;
      find("open-comp")!.click();
      await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/comp");
      history.back();
      await expect.poll(() => name()).toBeNull();
      find("add-void")!.click();
      await expect.poll(() => name()?.value).toBe("");
      await type(name()!, "New reason");
      history.forward();
      await decide("discard");
      await expect.poll(() => name()?.value).toBe("Complaint");
      await guard.write("/overview");
      await expect.poll(root).toBeUndefined();
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => getMe).toHaveBeenCalledTimes(2);
      await flush(el);
      history.back();
      await expect.poll(() => name()?.value).toBe("Complaint");
      find("cancel-editor")!.click();
      await expect.poll(() => root()?.querySelector("wt-modal")).toBeNull();
      await expect.poll(() => guard.position.index).toBe(listEntry);
      expect(location.pathname).toBe("/adjustment-reasons");
    });
  });

  describe("saved staff role links", () => {
    async function mountRoles(address = "/staff-roles") {
      history.replaceState(null, "", address);
      const base = "/management-api/staffing/staff-roles";
      const role = {
        id: "host",
        name: "Host",
        colour: "green",
        worksIn: null,
        holderIds: [],
        holderNames: [],
        places: [],
      };
      const me = {
        ...meResponse,
        modules: ["staffing"],
        permissions: ["schedule.manage", "venue.view"],
      };
      const getMe = vi.fn().mockResolvedValue(me);
      const save = deferred<typeof role>();
      const remove = deferred<{ outcome: "deleted"; removedFrom: number }>();
      const update = vi.fn(() => save.promise);
      const destroy = vi.fn(() => remove.promise);
      const request: DashboardRequest = (path, method, body, options) => {
        if (path === base) return Promise.resolve({ staffRoles: [role], areas: [] } as never);
        if (path === `${base}/host` && method === "PUT") return update() as never;
        if (path === `${base}/host` && method === "DELETE") return destroy() as never;
        if (path === `${base}/host/empty-devices`)
          return Promise.resolve({ profiles: [] } as never);
        if (path === "/management-api/staffing/areas")
          return Promise.resolve({ areas: [] } as never);
        if (path === "/management-api/staff") return Promise.resolve([] as never);
        return adjustmentsRequest(path, method, body, options);
      };
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ getMe, liveData: new LiveData() }),
        request,
      });
      const root = () => el.shadowRoot!.querySelector("dashboard-staff-roles-screen")?.shadowRoot;
      const table = () => root()?.querySelector("wt-data-table")?.shadowRoot;
      const dialog = () => root()?.querySelector("staff-role-dialog");
      const field = () => dialog()?.shadowRoot!.querySelector<WtInput>('wt-input[name="name"]');
      const command = (test: string) =>
        dialog()?.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`);
      const open = async () => {
        const row = table()!.querySelector<HTMLElement>('tr[data-row-key="host"] td')!;
        await userEvent.click(row);
        await expect.poll(() => location.pathname).toBe("/staff-roles/role/host");
        await expect.poll(() => field()?.value).toBe("Host");
      };
      const edit = async () => {
        await open();
        await userEvent.fill(field()!.shadowRoot!.querySelector("input")!, "Head host");
      };
      const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      const decide = async (choice: "keep" | "discard") => {
        await expect.poll(() => question().open).toBe(true);
        await question().updateComplete;
        question().shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
        await expect.poll(() => question().open).toBe(false);
      };
      if (address.startsWith("/staff-roles"))
        await expect.poll(() => table()?.querySelector('[data-row-key="host"]')).toBeTruthy();
      return {
        el,
        root,
        table,
        dialog,
        field,
        command,
        open,
        edit,
        question,
        decide,
        getMe,
        me,
        role,
        save,
        remove,
        update,
        destroy,
      };
    }

    it("protects the dirty role on Back and closes it on discard", async () => {
      const { edit, decide, field, dialog } = await mountRoles();
      await edit();
      history.back();
      await decide("keep");
      expect(field()?.value).toBe("Head host");
      expect(location.pathname).toBe("/staff-roles/role/host");
      history.back();
      await decide("discard");
      await expect.poll(() => location.pathname).toBe("/staff-roles");
      await expect.poll(() => dialog()?.open).toBe(false);
    });

    it("waits for a running role save on Back and then returns to the list once", async () => {
      const { el, dialog, edit, command, save, update, role, question, table } =
        await mountRoles("/overview");
      const guard = navigationGuardFor(window)!;
      await guard.write("/staff-roles");
      await expect.poll(() => table()?.querySelector('[data-row-key="host"]')).toBeTruthy();
      const listEntry = guard.position.index;
      await edit();
      await userEvent.click(command("save-staff-role")!);
      await expect.poll(() => update).toHaveBeenCalledOnce();
      const go = history.go.bind(history);
      const restored = vi.spyOn(history, "go").mockImplementation((delta) => {
        if (delta !== -1) go(delta);
      });
      const back = history.back.bind(history);
      const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
      try {
        back();
        await expect.poll(() => restored).toHaveBeenCalledWith(1);
        await flush(el);
        expect(question().open).toBe(false);
        expect(guard.position.index).toBe(listEntry + 1);
        save.resolve({ ...role, name: "Head host" });
        await expect.poll(() => restored).toHaveBeenCalledWith(-1);
        await expect.poll(() => dialog()?.open).toBe(false);
        expect(extraBack).not.toHaveBeenCalled();
        go(-1);
        await expect.poll(() => location.pathname).toBe("/staff-roles");
        expect(guard.position.index).toBe(listEntry);
      } finally {
        restored.mockRestore();
        extraBack.mockRestore();
      }
    });

    it("closes on a later save when Back during a refused save was declined", async () => {
      const { el, edit, command, save, update, role, decide, field } = await mountRoles();
      const failed = deferred<typeof role>();
      update.mockReturnValueOnce(failed.promise);
      const guard = navigationGuardFor(window)!;
      const listEntry = guard.position.index;
      await edit();
      await userEvent.click(command("save-staff-role")!);
      await expect.poll(() => update).toHaveBeenCalledOnce();
      const restored = vi.spyOn(history, "go");
      try {
        history.back();
        await expect.poll(() => restored).toHaveBeenCalledWith(1);
        await flush(el);
        failed.reject({ code: "staff_role.name_taken" });
      } finally {
        restored.mockRestore();
      }
      await decide("keep");
      expect(field()?.value).toBe("Head host");
      await userEvent.click(command("save-staff-role")!);
      await expect.poll(() => update).toHaveBeenCalledTimes(2);
      save.resolve({ ...role, name: "Head host" });
      await expect.poll(() => location.pathname).toBe("/staff-roles");
      expect(guard.position.index).toBe(listEntry);
    });

    it("holds the list in place when Back arrives during Delete", async () => {
      const { el, root, table, remove, destroy } = await mountRoles("/overview");
      const guard = navigationGuardFor(window)!;
      await guard.write("/staff-roles");
      await expect.poll(() => table()?.querySelector('[data-row-key="host"]')).toBeTruthy();
      const action = table()!.querySelector<HTMLElement>('[data-test="delete-host"]')!;
      await userEvent.click(action.closest("wt-row-actions")!.shadowRoot!.querySelector("button")!);
      await userEvent.click(action);
      const deletion = () => root()?.querySelector("wt-delete-dialog");
      const confirm = () =>
        deletion()?.shadowRoot?.querySelector<HTMLElement>("[data-test=delete-confirm]");
      await expect.poll(confirm).toBeTruthy();
      await userEvent.click(confirm()!);
      await expect.poll(() => destroy).toHaveBeenCalledOnce();
      const restored = vi.spyOn(history, "go");
      try {
        history.back();
        await expect.poll(() => restored).toHaveBeenCalledWith(1);
        await flush(el);
        expect(new URL(guard.href).pathname).toBe("/staff-roles");
        expect(deletion()?.open).toBe(true);
        remove.resolve({ outcome: "deleted", removedFrom: 0 });
        await expect.poll(deletion).toBeNull();
        history.back();
        await expect.poll(() => location.pathname).toBe("/overview");
      } finally {
        restored.mockRestore();
      }
    });

    it("closes the same history entry after a screen remount and session probe", async () => {
      const { el, root, open, field, command, getMe } = await mountRoles();
      const guard = navigationGuardFor(window)!;
      const listEntry = guard.position.index;
      await open();
      await guard.write("/overview");
      await expect.poll(root).toBeUndefined();
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => getMe).toHaveBeenCalledTimes(2);
      await flush(el);
      history.back();
      await expect.poll(() => field()?.value).toBe("Host");
      await userEvent.click(command("cancel-staff-role")!);
      await expect.poll(() => location.pathname).toBe("/staff-roles");
      expect(guard.position.index).toBe(listEntry);
    });

    it("clears the editor address when the next session permits the list and removes editing", async () => {
      const { root, field, getMe, me } = await mountRoles("/staff-roles/role/host");
      await expect.poll(() => field()?.value).toBe("Host");
      getMe.mockResolvedValue({ ...me, permissions: ["venue.view"] });
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => location.pathname).toBe("/staff-roles");
      await expect
        .poll(
          () =>
            root()?.querySelector<HTMLElementTagNameMap["wt-banner"]>(
              'wt-banner[variant="floating-dismissible"]',
            )?.message,
        )
        .toContain("Host");
      expect(root()?.querySelector("staff-role-dialog")).toBeNull();
    });
  });

  it("opens the first visible Venue settings tab at the retired adjustment reasons tab's address", async () => {
    history.replaceState(null, "", "/venue-settings/view/adjustment-reasons");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "adjustments", "venue-service"],
        permissions: [
          "booking.manage",
          "adjustment.manage",
          "report.view",
          "venue.configure",
          "venue.view",
        ],
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: (path, method, body, options) =>
        path === "/management-api/venue-service"
          ? venueServiceRequest(path, method, body, options)
          : adjustmentsRequest(path, method, body, options),
    });
    await flush(el);
    await vi.waitFor(() => expect(location.pathname).toBe("/venue-settings/view/business"));
    expect(
      venueSettings(el)!.shadowRoot!.querySelector("dashboard-adjustment-reasons-screen"),
    ).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-adjustment-reasons-screen")).toBeNull();
  });

  it("keeps Voids and comps from a session that may not manage adjustments", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "adjustments"],
        permissions: ["booking.manage", "report.view", "venue.view"],
      }),
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: adjustmentsRequest,
    });
    await flush(el);
    expect(overview(el)).not.toBeNull();
    expect(location.pathname).toBe("/overview");
    expect(navItem(el, "adjustment-reasons")).toBeNull();
    expect(navItem(el, "adjustment-report")).not.toBeNull();
  });

  it("navigates to the devices screen", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navDevices(el)).toBeTruthy();
    navDevices(el)!.click();
    await flush(el);
    expect(devices(el)).toBeTruthy();
    expect(mountedScreens(el)).toEqual(["dashboard-devices-screen"]);
    expect(countH1(el)).toBe(1);
  });

  it.each([
    { permissions: ["booking.manage"], canManageReaders: false },
    { permissions: ["booking.manage", "hardware.manage"], canManageReaders: true },
  ])(
    "tells the devices screen whether the session may manage card readers ($permissions)",
    async ({ permissions, canManageReaders }) => {
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      navDevices(el)!.click();
      await flush(el);
      expect((devices(el) as HTMLElement & { canManageReaders: boolean }).canManageReaders).toBe(
        canManageReaders,
      );
    },
  );

  it.each([
    { permissions: ["booking.manage"], canManage: false },
    { permissions: ["booking.manage", "hardware.manage"], canManage: true },
  ])(
    "tells the printers screen whether the session may manage printers ($permissions)",
    async ({ permissions, canManage }) => {
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      navItem(el, "printers")!.click();
      await flush(el);
      const printers = el.shadowRoot!.querySelector("dashboard-printers-screen") as HTMLElement & {
        canManage: boolean;
      };
      expect(printers.canManage).toBe(canManage);
    },
  );

  describe("Print agent addresses", () => {
    const listPath = "/printers/view/agents";
    const agentPath = listPath + "/agent/a1";
    const name = (app: DashboardApp) =>
      screenPrinters(app)?.shadowRoot?.querySelector<WtInput>("[data-test=edit-agent-name]");
    async function mountAgent(
      path: string,
      reads = Promise.resolve([kitchenAgent]),
      save = async () => {},
    ) {
      history.replaceState(null, "", path);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          listAgents: () => reads,
          updateAgent: save,
        }),
      });
      await flush(el);
      return el;
    }

    it.each([agentPath, "/printers/agent/a1"])(
      "opens a pasted agent address %s after its list arrives",
      async (path) => {
        const read = deferred<(typeof kitchenAgent)[]>();
        const el = await mountAgent(path, read.promise);
        expect(name(el)).toBeNull();
        read.resolve([kitchenAgent]);
        await expect.poll(() => name(el)?.value).toBe("Kitchen box");
        expect(location.pathname).toBe(agentPath);
        expect(screenPrinters(el)!.shadowRoot!.querySelector("wt-tabs")!.value).toBe("agents");
      },
    );

    it.each(["succeeds", "is refused"] as const)(
      "waits for the agent Save when Back is pressed and the write %s",
      async (outcome) => {
        const written = deferred<void>();
        const save = vi.fn(() => written.promise);
        const el = await mountAgent("/printers/view/printers", undefined, save);
        const guard = navigationGuardFor(window)!;
        await guard.write(listPath);
        const row = () =>
          screenPrinters(el)
            ?.shadowRoot?.querySelector("#agents-table")
            ?.shadowRoot?.querySelector<HTMLElement>('[data-row-key="a1"] .row-activate');
        await expect.poll(row).toBeTruthy();
        await userEvent.click(row()!);
        await expect.poll(() => name(el)?.value).toBe("Kitchen box");
        expect(location.pathname).toBe(agentPath);
        name(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "New box" } }));
        await flush(el);
        await userEvent.click(
          screenPrinters(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=save-agent]")!,
        );
        await expect.poll(() => save.mock.calls.length).toBe(1);

        const back = history.back.bind(history);
        const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
        onTestFinished(() => {
          extraBack.mockRestore();
          written.resolve();
        });
        back();
        const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
        await expect.poll(() => guard.hasPendingNavigation).toBe(true);
        await expect.poll(() => location.pathname).toBe(agentPath);
        await flush(el);
        expect(question.open).toBe(false);
        if (outcome === "succeeds") written.resolve();
        else {
          written.reject(new Error("Agent write failed"));
          await expect.poll(() => question.open).toBe(true);
          expect(name(el)?.value).toBe("New box");
          question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
        }
        await expect.poll(() => location.pathname).toBe(listPath);
        await expect.poll(() => name(el)).toBeNull();
        expect(extraBack).not.toHaveBeenCalled();
      },
    );
  });

  it.each([
    { permissions: ["booking.manage"], canManageStationPrinters: false },
    { permissions: ["booking.manage", "hardware.manage"], canManageStationPrinters: false },
    { permissions: ["booking.manage", "venue.configure"], canManageStationPrinters: false },
    {
      permissions: ["booking.manage", "hardware.manage", "venue.configure"],
      canManageStationPrinters: true,
    },
  ])(
    "tells the printers screen whether the session holds both permissions the Prep stations editor requires ($permissions)",
    async ({ permissions, canManageStationPrinters }) => {
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      navItem(el, "printers")!.click();
      await flush(el);
      const printers = el.shadowRoot!.querySelector("dashboard-printers-screen") as HTMLElement & {
        canManageStationPrinters: boolean;
      };
      expect(printers.canManageStationPrinters).toBe(canManageStationPrinters);
    },
  );

  it.each([
    [["hardware.manage", "venue.view"], false],
    [["hardware.manage", "venue.view", "venue.configure"], true],
  ])(
    "tells the hardware screens whether %j may change device profiles: %s",
    async (permissions, may) => {
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      for (const screen of ["printers", "devices"] as const) {
        navItem(el, screen)!.click();
        await flush(el);
        const hardware = el.shadowRoot!.querySelector(`dashboard-${screen}-screen`)!;
        expect(hardware.canChangeProfiles).toBe(may);
      }
    },
  );

  it("tells the printers screen which screens the session may open, for its Used by links", async () => {
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["booking.manage", "venue.view"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    navItem(el, "printers")!.click();
    await flush(el);
    const printers = el.shadowRoot!.querySelector("dashboard-printers-screen") as HTMLElement & {
      canOpen: (screen: string) => boolean;
    };
    expect(printers.canOpen("printers")).toBe(true);
    expect(printers.canOpen("no-such-screen")).toBe(false);
  });

  it.each([
    { permissions: ["report.view"], canExport: false },
    { permissions: ["report.view", "report.export"], canExport: true },
  ])(
    "tells the orders screen whether the session may export reports ($permissions)",
    async ({ permissions, canExport }) => {
      history.replaceState(null, "", "/orders");
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const orders = el.shadowRoot!.querySelector("dashboard-orders-screen") as HTMLElement & {
        canExport: boolean;
      };
      expect(orders.canExport).toBe(canExport);
    },
  );

  it.each([
    { permissions: ["report.view"], canExport: false },
    { permissions: ["report.view", "report.export"], canExport: true },
  ])(
    "tells the sales screen whether the session may export reports ($permissions)",
    async ({ permissions, canExport }) => {
      history.replaceState(null, "", "/sales");
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const sales = el.shadowRoot!.querySelector("dashboard-sales-screen") as HTMLElement & {
        canExport: boolean;
      };
      expect(sales.canExport).toBe(canExport);
    },
  );

  it.each([
    { screen: "products", permissions: ["menu.manage"], canExport: false },
    { screen: "products", permissions: ["menu.manage", "report.export"], canExport: true },
    { screen: "menus", permissions: ["menu.manage"], canExport: false },
    { screen: "menus", permissions: ["menu.manage", "report.export"], canExport: true },
    { screen: "handover-intervals", permissions: ["report.view"], canExport: false },
    {
      screen: "handover-intervals",
      permissions: ["report.view", "report.export"],
      canExport: true,
    },
  ])(
    "tells the $screen screen whether the session may export reports ($permissions)",
    async ({ screen, permissions, canExport }) => {
      history.replaceState(null, "", `/${screen}`);
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
        listHandoverIntervals: vi
          .fn()
          .mockResolvedValue({ intervals: [], timeZone: "Europe/Madrid" }),
        listCopiedBills: vi.fn().mockResolvedValue({ rows: [], timeZone: "Europe/Madrid" }),
        listReturnedInvoices: vi.fn().mockResolvedValue({
          rows: [],
          total: 0,
          page: 0,
          pageSize: 50,
          timeZone: "Europe/Madrid",
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const host = el.shadowRoot!.querySelector(`dashboard-${screen}-screen`) as HTMLElement & {
        canExport: boolean;
      };
      expect(host.canExport).toBe(canExport);
    },
  );

  it.each([
    { permissions: ["report.view"], canManagePrinters: false },
    { permissions: ["report.view", "hardware.manage"], canManagePrinters: true },
  ])(
    "tells the sales screen whether the session may add printers ($permissions)",
    async ({ permissions, canManagePrinters }) => {
      history.replaceState(null, "", "/sales");
      const api = stubApi({
        listStaff: vi.fn().mockResolvedValue([]),
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const sales = el.shadowRoot!.querySelector("dashboard-sales-screen") as HTMLElement & {
        canManagePrinters: boolean;
      };
      expect(sales.canManagePrinters).toBe(canManagePrinters);
    },
  );

  it("signs out to come back to Printers when the sales screen asks for an administrator", async () => {
    history.replaceState(null, "", "/sales");
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      getMe: vi.fn().mockResolvedValue(venueViewer(["report.view"])),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(sales(el)).not.toBeNull();

    sales(el)!.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }));

    await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
    await expect.poll(() => login(el)).toBeTruthy();
    expect(sales(el)).toBeNull();
    expect(location.pathname).toBe("/printers");
  });

  it("tells the open devices screen when a session re-read finds hardware.manage gone", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({
        ...meResponse,
        permissions: ["booking.manage", "hardware.manage", "venue.view"],
      })
      .mockResolvedValue({ ...meResponse, permissions: ["booking.manage", "venue.view"] });
    // After the re-read the alert and content-language reads stay unanswered, so neither redraws the
    // shell; `setLocale` in `#applyMe` still does, so this case passes without `#applyMe`'s own redraw.
    let reread = false;
    const answer = <T>(value: T) =>
      reread ? new Promise<T>(() => undefined) : Promise.resolve(value);
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      getMe,
      listAlerts: vi.fn(() => answer({ visible: false, alerts: [] })),
      getContentLanguages: vi.fn(() => answer({ defaultLanguage: "es", languages: ["es"] })),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    navDevices(el)!.click();
    await flush(el);
    const screen = devices(el) as HTMLElement & { canManageReaders: boolean };
    expect(screen.canManageReaders).toBe(true);

    reread = true;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(devices(el)).toBe(screen);
    expect(screen.canManageReaders).toBe(false);
  });

  it("retires printing rules from the sidebar and mounted screens", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    expect(navItem(el, "printing-rules")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-printing-rules-screen")).toBeNull();
    expect(navItem(el, "printers")).not.toBeNull();
    expect(countH1(el)).toBe(1);
  });

  it("navigates to the printers screen", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navPrinters(el)).toBeTruthy();
    navPrinters(el)!.click();
    await flush(el);
    expect(screenPrinters(el)).toBeTruthy();
    expect(mountedScreens(el)).toEqual(["dashboard-printers-screen"]);
    expect(countH1(el)).toBe(1);
  });

  it("navigates the three non-roster logged-in screens, one screen and one h1 at a time", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);

    expect(mountedScreens(el)).toEqual(["dashboard-overview-screen"]);
    expect(countH1(el)).toBe(1);
    expect(navStaff(el)).toBeTruthy();
    expect(navProducts(el)).toBeTruthy();
    expect(navVenueSettings(el)).toBeTruthy();

    navStaff(el)!.click();
    await flush(el);
    expect(mountedScreens(el)).toEqual(["dashboard-staff-screen"]);
    expect(staff(el)).toBeTruthy();
    expect(countH1(el)).toBe(1);

    navVenueSettings(el)!.click();
    await flush(el);
    expect(mountedScreens(el)).toEqual(["dashboard-venue-settings-screen"]);
    expect(venueSettings(el)).toBeTruthy();
    expect(allH1(el.shadowRoot!)).toHaveLength(1);

    navProducts(el)!.click();
    await flush(el);
    expect(mountedScreens(el)).toEqual(["dashboard-products-screen"]);
    expect(menu(el)).toBeTruthy();
    expect(countH1(el)).toBe(1);

    navStaff(el)!.click();
    await flush(el);
    expect(mountedScreens(el)).toEqual(["dashboard-staff-screen"]);
    expect(staff(el)).toBeTruthy();
    expect(countH1(el)).toBe(1);
  });

  it("records a nav event on the shared diagnostics trail when the screen changes", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const record = vi.spyOn(diag, "record");
    try {
      navSales(el)!.click();
      await flush(el);
      expect(record.mock.calls.filter(([, event]) => event === "nav")).toEqual([
        ["info", "nav", { screen: "sales" }],
      ]);
    } finally {
      record.mockRestore();
    }
  });

  it("records a nav event to login on the diagnostics trail when the person signs out", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const record = vi.spyOn(diag, "record");
    try {
      logoutBtn(el)!.click();
      await flush(el);
      expect(login(el)).not.toBeNull();
      expect(record.mock.calls.filter(([, event]) => event === "nav")).toEqual([
        ["info", "nav", { screen: "login" }],
      ]);
    } finally {
      record.mockRestore();
    }
  });

  it("records a nav event to login on the diagnostics trail when the session expires", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    expect(overview(el)).not.toBeNull();
    const record = vi.spyOn(diag, "record");
    try {
      window.dispatchEvent(
        new CustomEvent("waitron-session-invalid", {
          detail: { code: "management_session.expired" },
        }),
      );
      await el.updateComplete;
      expect(login(el)).not.toBeNull();
      expect(record.mock.calls.filter(([, event]) => event === "nav")).toEqual([
        ["info", "nav", { screen: "login" }],
      ]);
    } finally {
      record.mockRestore();
    }
  });

  it("renders each nav group header and all nav items", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const headers = [...el.shadowRoot!.querySelectorAll("button.nav-group")].map((h) =>
      h.textContent?.trim(),
    );
    for (const key of NAV_GROUP_KEYS) expect(headers).toContain(t(key));
    for (const s of NAV_SCREENS) expect(navItem(el, s)).toBeTruthy();
    expect(navItem(el, "email"), "Prepare email settings are also in System").not.toBeNull();
    expect(navItem(el, "sections")).toBeNull();
    expect(navItem(el, "recipe")).toBeNull();
    expect(navItem(el, "products")!.textContent).toContain(t("nav.products"));
  });

  it("draws text on the page itself, outside the app, at the 14px body size", () => {
    // In the app, tokens sit on <html> and index.html styles <body>; anything rendered straight into
    // the page rather than inside the app's own element inherits the body's size.
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    try {
      expect(getComputedStyle(document.body).fontSize).toBe("14px");
    } finally {
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws text on the page itself at the theme's Normal weight", () => {
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    document.documentElement.style.setProperty("--wt-font-weight-normal", "800");
    try {
      expect(getComputedStyle(document.body).fontWeight).toBe("800");
    } finally {
      style.remove();
      document.documentElement.style.removeProperty("--wt-font-weight-normal");
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws nav items and group headers at the 14px body size", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    expect(getComputedStyle(navItem(el, "products")!).fontSize).toBe("14px");
    expect(getComputedStyle(el.shadowRoot!.querySelector("button.nav-group")!).fontSize).toBe(
      "14px",
    );
  });

  it("draws a group chevron between its old 14px and larger 18px sizes", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const chevron = el.shadowRoot!.querySelector<HTMLElement>("button.nav-group .chevron")!;
    expect(chevron.getBoundingClientRect().width).toBe(16);
  });

  it("expands and collapses a nav group's items from its header toggle", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-team"]')!;
    const panel = el.shadowRoot!.querySelector<HTMLElement>("#nav-group-panel-team")!;
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);

    header.click();
    await flush(el);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(navItem(el, "staff")).toBeTruthy();

    header.click();
    await flush(el);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
  });

  it("keeps only the last opened nav group expanded", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-menu]")!;
    const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
    menu.click();
    await flush(el);
    team.click();
    await flush(el);
    expect(team.getAttribute("aria-expanded")).toBe("true");
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(navItem(el, "products")!.checkVisibility()).toBe(false);

    navItem(el, "products")!.click();
    await flush(el);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(team.getAttribute("aria-expanded")).toBe("false");
    expect([
      ...el.shadowRoot!.querySelectorAll('button.nav-group[aria-expanded="true"]'),
    ]).toHaveLength(1);
  });

  it("preserves a lower header's position when opening it closes the group above", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 300);
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
      host.style.height = "300px";
      await flush(el);
      const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-menu]")!;
      const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
      const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
      // Browser scroll anchoring can mask a missing application correction.
      sidebar.style.overflowAnchor = "none";
      menu.click();
      await flush(el);
      sidebar.scrollTop =
        team.getBoundingClientRect().top - sidebar.getBoundingClientRect().top - 48;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const before = team.getBoundingClientRect().top;
      expect(before).toBeGreaterThan(sidebar.getBoundingClientRect().top);
      expect(before).toBeLessThan(sidebar.getBoundingClientRect().bottom);
      team.click();
      await flush(el);
      expect(menu.getAttribute("aria-expanded")).toBe("false");
      expect(team.getAttribute("aria-expanded")).toBe("true");
      expect(team.getBoundingClientRect().top).toBeCloseTo(before, 0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("aligns nav header text with its pages and reserves a trailing first-line chevron", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
      await flush(el);
      const header = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-menu]")!;
      header.click();
      await flush(el);
      const textRect = (node: HTMLElement) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let text: Node | null;
        while ((text = walker.nextNode())) {
          if (!text.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          return range.getClientRects()[0]!;
        }
        throw new Error("Missing navigation text");
      };
      const text = textRect(header);
      const item = textRect(navItem(el, "products")!);
      const chevron = header.querySelector<HTMLElement>(".chevron")!;
      const arrow = chevron.getBoundingClientRect();
      expect(text.left).toBeCloseTo(item.left, 0);
      expect(arrow.left).toBeGreaterThan(text.right);
      expect(arrow.right).toBeCloseTo(header.getBoundingClientRect().right - 12, 0);
      expect(
        Math.abs(arrow.top + arrow.height / 2 - (text.top + text.height / 2)),
      ).toBeLessThanOrEqual(1);
      expect(getComputedStyle(chevron).opacity).toBe("1");
      expect(
        arrow.left - header.querySelector(".nav-group-label")!.getBoundingClientRect().right,
      ).toBe(4);
      await userEvent.hover(header);
      expect(getComputedStyle(chevron).opacity).toBe("1");
      expect(textRect(header).left).toBe(text.left);
      await commands.parkPointer();
      header.blur();
      await userEvent.keyboard("{Tab}");
      header.focus();
      expect(header.matches(":focus-visible")).toBe(true);
      expect(getComputedStyle(chevron).opacity).toBe("1");
      el.style.setProperty("--dashboard-sidebar-width", "18ch");
      await el.updateComplete;
      const wrappedText = textRect(header);
      const wrappedArrow = chevron.getBoundingClientRect();
      expect(
        Math.abs(
          wrappedArrow.top + wrappedArrow.height / 2 - (wrappedText.top + wrappedText.height / 2),
        ),
      ).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each(["en-GB", "es-ES"])(
    "fits nav group labels on one line and paints the sidebar edge (%s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      try {
        await page.viewport(1280, 800);
        const { el } = await mountWidget<DashboardApp>("dashboard-app", {
          api: stubApi({ getMe: vi.fn().mockResolvedValue({ ...meResponse, locale }) }),
        });
        await flush(el);
        const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
        const probe = document.createElement("div");
        probe.style.boxShadow = "var(--wt-shadow-1)";
        sidebar.append(probe);
        expect(getComputedStyle(sidebar).boxShadow).toBe(getComputedStyle(probe).boxShadow);
        probe.remove();
        expect(sidebar.getBoundingClientRect().width).toBeGreaterThan(200);
        expect(matchMedia("(pointer: fine)").matches).toBe(true);
        for (const header of el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")) {
          expect(header.getBoundingClientRect().height).toBe(32);
          const label = header.querySelector<HTMLElement>(".nav-group-label")!;
          expect(label.getBoundingClientRect().height).toBe(18);
          const icon = header.querySelector<HTMLElement>(".group-icon");
          if (icon)
            expect(icon.getBoundingClientRect().right).toBeLessThan(
              label.getBoundingClientRect().left,
            );
          const panel = el.shadowRoot!.getElementById(header.getAttribute("aria-controls")!)!;
          const item = panel.querySelector<HTMLElement>(".nav-item")!;
          header.click();
          await flush(el);
          expect(label.getBoundingClientRect().left).toBeCloseTo(
            item.getBoundingClientRect().left +
              parseFloat(getComputedStyle(item).borderInlineStartWidth) +
              parseFloat(getComputedStyle(item).paddingInlineStart),
            0,
          );
        }
        expect(navItem(el, "overview")!.getBoundingClientRect().height).toBe(32);
        await page.viewport(390, 844);
        await vi.waitFor(() => expect(sidebar.hasAttribute("inert")).toBe(true));
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
        await flush(el);
        expect(sidebar.getBoundingClientRect().width).toBeLessThan(390 * 0.85 + 1);
        el.style.setProperty("--dashboard-sidebar-width", "100vw");
        await page.viewport(320, 844);
        expect(window.innerWidth).toBe(320);
        expect(sidebar.getBoundingClientRect().width).toBeCloseTo(320 * 0.85, 0);
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  it("starts with every headed nav group collapsed", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const headers = [...el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")];
    expect(headers.length).toBe(NAV_GROUP_KEYS.length);
    for (const header of headers) {
      expect(header.getAttribute("aria-expanded")).toBe("false");
      const panel = el.shadowRoot!.getElementById(header.getAttribute("aria-controls")!)!;
      expect(panel.hidden).toBe(true);
    }
    expect(navItem(el, "overview")!.checkVisibility()).toBe(true);
  });

  it("starts with only the group holding the opened page expanded", async () => {
    history.replaceState(null, "", "/products");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const expanded = [...el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")]
      .filter((h) => h.getAttribute("aria-expanded") === "true")
      .map((h) => h.dataset.test);
    expect(expanded).toEqual(["nav-group-menu"]);
    expect(navItem(el, "products")!.checkVisibility()).toBe(true);
  });

  it.each([
    ["es-ES", "Productos y cartas"],
    ["en-GB", "Products and menus"],
  ])("names the products group for menus as well as products (%s)", async (locale, heading) => {
    const me = { ...meResponse, venueLocale: locale, sessionDefault: locale };
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockResolvedValue(me) }),
    });
    await flush(el);
    expect(currentLocale()).toBe(locale);
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-menu"]')!;
    expect(header.textContent!.replace(/\s+/g, " ").trim()).toBe(heading);
  });

  it.each([
    ["es-ES", "Ventas e impuestos"],
    ["en-GB", "Sales and tax"],
  ])("puts the report screens under Sales and tax (%s)", async (locale, heading) => {
    const me = {
      ...meResponse,
      venueLocale: locale,
      sessionDefault: locale,
      permissions: ["report.export", "report.view", "venue.view"],
      modules: ["adjustments"],
    };
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockResolvedValue(me) }),
    });
    await flush(el);
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-reports"]')!;
    expect(header.textContent!.replace(/\s+/g, " ").trim()).toBe(heading);
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-reports")!;
    expect(
      [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test),
    ).toEqual(["nav-sales", "nav-orders", "nav-adjustment-report", "nav-vat-return"]);
  });

  it("opens Orders from its URL inside an expanded Sales and tax section", async () => {
    history.replaceState(null, "", "/orders");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-orders-screen")).not.toBeNull();
    expect(location.pathname).toBe("/orders");
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-reports"]')!;
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(navItem(el, "orders")!.getAttribute("aria-current")).toBe("page");
    expect(navItem(el, "orders")!.checkVisibility()).toBe(true);
  });

  it("keeps Overview above the Sales and tax section, under no heading", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const overview = navItem(el, "overview")!;
    const reporting = el.shadowRoot!.querySelector('[data-test="nav-group-reports"]')!;
    expect(overview.closest("#nav-group-panel-reports")).toBeNull();
    expect(
      overview.compareDocumentPosition(reporting) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const headers = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".nav-group")];
    expect(
      headers.filter((h) => h.compareDocumentPosition(overview) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toEqual([]);
  });

  it("collapses the current page's group when its header is clicked, and opens it on a second click", async () => {
    history.replaceState(null, "", "/products");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-menu"]')!;
    const panel = el.shadowRoot!.querySelector<HTMLElement>("#nav-group-panel-menu")!;
    expect(header.getAttribute("aria-expanded")).toBe("true");

    header.click();
    await flush(el);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(navItem(el, "products")!.checkVisibility()).toBe(false);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();

    header.click();
    await flush(el);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(navItem(el, "products")!.checkVisibility()).toBe(true);
  });

  it.each(["Back", "query write"])(
    "keeps a manually opened nav group on a same-page %s",
    async (operation) => {
      history.replaceState(null, "", "/products");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
      await flush(el);
      if (operation === "Back") history.pushState(null, "", "/products?review=1");
      const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
      team.click();
      await flush(el);
      expect(team.getAttribute("aria-expanded")).toBe("true");
      if (operation === "Back") {
        const back = new Promise<void>((resolve) =>
          window.addEventListener("popstate", () => resolve(), { once: true }),
        );
        history.back();
        await back;
      } else {
        await navigationGuardFor(window)!.write("/products?review=2");
      }
      await flush(el);
      expect(location.pathname).toBe("/products");
      expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
      expect(team.getAttribute("aria-expanded")).toBe("true");
      expect(
        el.shadowRoot!.querySelector("[data-test=nav-group-menu]")!.getAttribute("aria-expanded"),
      ).toBe("false");
    },
  );

  describe("Users item addresses", () => {
    it.each([true, false])(
      "shows the Users staff roles column when staffing is enabled (%s)",
      async (enabled) => {
        history.replaceState(null, "", "/staff");
        const api = stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...venueViewer(["person.manage"]),
            modules: enabled ? ["staffing"] : [],
          }),
          listStaff: vi.fn().mockResolvedValue(people),
        });
        const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
        await flush(el);
        const table = () =>
          staff(el)
            ?.shadowRoot?.querySelector("dashboard-staff-list")
            ?.shadowRoot?.querySelector("wt-data-table");
        await expect.poll(() => table()?.columns.some((c) => c.key === "role")).toBe(true);
        expect(table()!.columns.some((c) => c.key === "staffRoles")).toBe(enabled);
      },
    );

    async function mountUsers() {
      history.replaceState(null, "", "/staff");
      const save = deferred<void>();
      const resend = deferred<{ invitationSent: boolean }>();
      const getMe = vi
        .fn()
        .mockResolvedValue(
          venueViewer(["person.manage", "person.admin", "schedule.manage"], "admin"),
        );
      const listStaff = vi.fn().mockResolvedValue([
        {
          ...people[0]!,
          personId: "pending",
          firstNames: "Ada",
          lastNames: "Lovelace",
          status: "pending",
          email: "ada@example.test",
        },
      ]);
      const api = stubApi({
        getMe,
        listStaff,
        savePerson: vi.fn(() => save.promise),
        resendInvitation: vi.fn(() => resend.promise),
        listJobRoles: vi.fn().mockResolvedValue([
          {
            id: "waiter",
            name: "Waiter",
            colour: "blue",
            position: 0,
            holderIds: [],
            holderNames: [],
          },
        ]),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const root = staff(el)!.shadowRoot!;
      const editor = () => root.querySelector("dashboard-person-edit")!;
      const table = () =>
        root.querySelector("dashboard-staff-list")?.shadowRoot?.querySelector("wt-data-table");
      const row = () =>
        table()?.shadowRoot?.querySelector<HTMLElement>('[data-row-key="pending"] .row-activate');
      await expect.poll(row).toBeTruthy();
      await userEvent.click(row()!);
      await expect.poll(() => editor().open).toBe(true);
      expect(location.pathname).toBe("/staff/person/pending");
      return { el, api, editor, save, resend, getMe };
    }

    it("posts a Users history entry and reopens the editor on Forward", async () => {
      const { editor } = await mountUsers();
      expect(location.pathname).toBe("/staff/person/pending");
      history.back();
      await expect.poll(() => location.pathname).toBe("/staff");
      await expect.poll(() => editor().open).toBe(false);
      history.forward();
      await expect.poll(() => editor().person?.personId).toBe("pending");
      expect(editor().open).toBe(true);
    });

    it("holds the Users editor in place when Back is pressed during Resend", async () => {
      const { editor, api, resend } = await mountUsers();
      await userEvent.click(
        editor().shadowRoot!.querySelector<HTMLElement>("[data-test=resend-invitation]")!,
      );
      await expect.poll(() => api.resendInvitation).toHaveBeenCalledOnce();
      const guard = navigationGuardFor(window)!;
      const originalEntry = guard.position.index;
      const restore = vi.spyOn(history, "go");
      try {
        history.back();
        await expect.poll(() => restore).toHaveBeenCalledWith(1);
        await expect.poll(() => guard.hasPendingNavigation).toBe(false);
        expect(location.pathname).toBe("/staff/person/pending");
        expect(guard.position.index).toBe(originalEntry);
        expect(editor().open).toBe(true);
      } finally {
        restore.mockRestore();
        resend.resolve({ invitationSent: true });
      }
      await expect.poll(() => location.pathname).toBe("/staff");
      await expect.poll(() => editor().open).toBe(false);
    });

    it.each(["job", "access"] as const)(
      "keeps the person address during the %s role write",
      async (kind) => {
        const { el, api, editor, save } = await mountUsers();
        const values = kind === "job" ? ["waiter"] : ["manager", "staff"];
        const field = () =>
          editor().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
            `wt-combobox[name="${kind}Roles"]`,
          );
        await expect.poll(() => field()?.disabled).toBe(false);
        field()!.dispatchEvent(new CustomEvent("wt-change", { detail: { values } }));
        await editor().updateComplete;
        await userEvent.click(editor().shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!);
        await expect.poll(() => api.savePerson).toHaveBeenCalledOnce();
        expect(api.savePerson).toHaveBeenCalledWith(
          "pending",
          kind === "job"
            ? { staffRoles: { staffRoleIds: values, expectedStaffRoleIds: [] } }
            : { accessRoles: { roleIds: values, expectedRoleIds: people[0]!.roleIds } },
        );
        const restore = vi.spyOn(history, "go");
        try {
          history.back();
          await expect.poll(() => restore).toHaveBeenCalledWith(1);
          expect(location.pathname).toBe("/staff/person/pending");
          expect(editor().open).toBe(true);
          expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
        } finally {
          restore.mockRestore();
          save.resolve();
        }
        await expect.poll(() => location.pathname).toBe("/staff");
        await expect.poll(() => editor().open).toBe(false);
      },
    );

    it("clears a copied Users address whose read answers after access is removed", async () => {
      history.replaceState(null, "", "/staff/person/late");
      const read = deferred<PersonSummary[]>();
      const listStaff = vi.fn(() => read.promise);
      const getMe = vi.fn().mockResolvedValue(venueViewer(["person.manage"]));
      const api = stubApi({
        getMe,
        listStaff,
        listStaffPage: vi
          .fn()
          .mockResolvedValue({ rows: [], total: 0, page: 0, pageSize: 50, anyPeople: true }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await expect.poll(() => listStaff).toHaveBeenCalledOnce();
      getMe.mockResolvedValue(venueViewer([]));
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => staff(el)?.viewerPermissions).toEqual(["venue.view"]);
      read.resolve([{ ...people[0]!, personId: "late" }]);
      await expect.poll(() => location.pathname).toBe("/staff");
      const staffRoot = staff(el)!.shadowRoot!;
      expect(staffRoot.querySelector("dashboard-person-edit")!.open).toBe(false);
      expect(
        staffRoot.querySelector<HTMLElementTagNameMap["wt-banner"]>(
          '[slot="row-refusal"] wt-banner',
        )?.message,
      ).toContain("No tienes permiso");
    });

    it("keeps a dirty Users editor on Back until you discard its changes", async () => {
      const { el, editor } = await mountUsers();
      const field = editor().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[data-test=edit-first-names]",
      )!;
      await field.updateComplete;
      await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Adele");
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      const answer = async (choice: "keep" | "discard") => {
        history.back();
        await expect.poll(() => question.open).toBe(true);
        await question.updateComplete;
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
        await expect.poll(() => question.open).toBe(false);
      };
      await answer("keep");
      expect(location.pathname).toBe("/staff/person/pending");
      expect(field.value).toBe("Adele");
      await answer("discard");
      await expect.poll(() => location.pathname).toBe("/staff");
      await expect.poll(() => editor().open).toBe(false);
    });

    it("returns from a Users editor after a successful session probe", async () => {
      const { el, editor, getMe } = await mountUsers();
      const guard = navigationGuardFor(window)!;
      const opened = guard.position.index;
      const probes = getMe.mock.calls.length;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => getMe.mock.calls.length).toBeGreaterThan(probes);
      await flush(el);
      expect(editor().open).toBe(true);
      await userEvent.click(editor().shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!);
      await expect.poll(() => location.pathname).toBe("/staff");
      expect(guard.position.index).toBe(opened - 1);
    });

    it("returns from a successful Users save to its own list entry", async () => {
      const { el, api, editor, save } = await mountUsers();
      const guard = navigationGuardFor(window)!;
      const opened = guard.position.index;
      const form = editor().shadowRoot!;
      form
        .querySelector("[data-test=edit-first-names]")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Adele" } }));
      await editor().updateComplete;
      await userEvent.click(form.querySelector<HTMLElement>("[data-test=save]")!);
      await expect.poll(() => api.savePerson).toHaveBeenCalledOnce();
      save.resolve();
      await expect.poll(() => location.pathname).toBe("/staff");
      expect(guard.position.index).toBe(opened - 1);
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      expect(editor().open).toBe(false);
    });

    it("waits for a running Users save on Back and returns to the list once", async () => {
      const { el, api, editor, save } = await mountUsers();
      const form = editor().shadowRoot!;
      form
        .querySelector("[data-test=edit-first-names]")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Adele" } }));
      await editor().updateComplete;
      await userEvent.click(form.querySelector<HTMLElement>("[data-test=save]")!);
      await expect.poll(() => api.savePerson).toHaveBeenCalledOnce();
      const guard = navigationGuardFor(window)!;
      const opened = guard.position.index;
      const back = history.back.bind(history);
      const go = history.go.bind(history);
      const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
      const replay = vi.spyOn(history, "go").mockImplementation((delta) => {
        if (delta !== -1) go(delta);
      });
      try {
        back();
        await expect.poll(() => replay).toHaveBeenCalledWith(1);
        expect(new URL(guard.href).pathname).toBe("/staff/person/pending");
        expect(editor().open).toBe(true);
        await flush(el);
        expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
        save.resolve();
        await expect.poll(() => replay).toHaveBeenCalledWith(-1);
        expect(extraBack).not.toHaveBeenCalled();
        go(-1);
        await expect.poll(() => guard.hasPendingNavigation).toBe(false);
        expect(guard.position.index).toBe(opened - 1);
        expect(location.pathname).toBe("/staff");
        expect(editor().open).toBe(false);
      } finally {
        extraBack.mockRestore();
        replay.mockRestore();
      }
    });
  });

  it("opens a collapsed group when the Back button arrives at a page in it", async () => {
    history.replaceState(null, "", "/staff");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-team"]')!;
    const panel = el.shadowRoot!.querySelector<HTMLElement>("#nav-group-panel-team")!;
    expect(header.getAttribute("aria-expanded")).toBe("true");

    navItem(el, "products")!.click();
    await flush(el);
    expect(location.pathname).toBe("/products");
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);

    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await flush(el);

    expect(location.pathname).toBe("/staff");
    expect(el.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(navItem(el, "staff")!.checkVisibility()).toBe(true);
    expect(
      el.shadowRoot!.querySelector('[data-test="nav-group-menu"]')!.getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("shows Bookings as a current pinned row when its address is opened", async () => {
    history.replaceState(null, "", "/bookings");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      request: stubRequest,
    });
    await flush(el);
    const bookings = navItem(el, "bookings")!;
    expect(bookings.getAttribute("aria-current")).toBe("page");
    expect(bookings.checkVisibility()).toBe(true);
    expect(bookings.previousElementSibling).toBe(navItem(el, "overview"));
  });

  it("keeps the clicked group header at the same on-screen position when collapsing shrinks the list above the fold", async () => {
    // Scrolled partway, not to an edge, where exact preservation can be impossible; a MIDDLE group
    // leaves content above and below to absorb the shrink.
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(1200, 300);
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-team"]')!.click();
      await flush(el);
      const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
      const header = el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-team"]')!;
      expect(header.getAttribute("aria-expanded")).toBe("true");
      sidebar.scrollTop = 100;
      expect(sidebar.scrollTop).toBe(100);
      await new Promise((r) => requestAnimationFrame(r));
      const before = header.getBoundingClientRect().top;

      header.click();
      await flush(el);
      await new Promise((r) => requestAnimationFrame(r));

      expect(header.getBoundingClientRect().top).toBeCloseTo(before, 0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("renders a bundled module's screen and nav via the generic path", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      request: stubRequest,
    });
    await flush(el);
    expect(navItem(el, "bookings")).toBeTruthy();
    navItem(el, "bookings")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).not.toBeNull();
  });

  it("links the Bookings payment to its dated invoice preview while Invoices access lasts", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1280, 900);
    history.replaceState(null, "", "/bookings");
    const documentSaleId = "00000000-0000-4000-8000-000000000003";
    const getMe = vi.fn().mockResolvedValue(venueViewer(["booking.manage", "invoice.inspect"]));
    const request: DashboardRequest = async (path) =>
      (path.startsWith("/management-api/bookings?")
        ? [
            {
              id: "bk-acme",
              bookingDate: "2026-12-14",
              bookingTime: "21:00:00",
              partySize: 40,
              contactName: "Acme SL",
              contactPhone: null,
              notes: null,
              tables: [],
              tabId: null,
              status: "booked",
              createdBy: "p1",
              createdAt: "2026-12-01T10:00:00.000Z",
              payments: [
                {
                  saleId: "old-receipt",
                  documentSaleId,
                  invoiceNumber: "F/3",
                  issuedOn: "2026-12-08",
                  total: "1000.00",
                  kind: "full",
                  waiting: true,
                  left: "1000.00",
                  outcome: null,
                  correctiveGoes: "none",
                  place: "outside_waitron" as const,
                  usedOn: null,
                },
              ],
            },
          ]
        : []) as never;
    const api = stubApi({
      getMe,
      getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue({
        kind: "a4",
        invoiceNumber: "F/3",
        pages: [],
        order: null,
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
    const line = () =>
      el
        .shadowRoot!.querySelector("dashboard-bookings-screen")
        ?.shadowRoot?.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector("[part=booking-payment-line]");
    await expect.poll(() => line()?.textContent ?? "").toContain("F/3");
    const address = `/invoices/from/2026-12-08/to/2026-12-08/invoice/${documentSaleId}`;
    const link = line()!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(address);
    await userEvent.click(link);
    await expect.poll(() => location.pathname).toBe(address);
    await expect.element(page.getByRole("dialog", { name: "F/3" })).toBeVisible();
    expect(api.getTaxOfficeInvoicePreview).toHaveBeenCalledWith(documentSaleId, expect.anything());
    expect(api.listTaxOfficeInvoices).toHaveBeenCalledWith(
      expect.objectContaining({ from: "2026-12-08", to: "2026-12-08" }),
    );
    history.back();
    await expect.poll(() => location.pathname).toBe("/bookings");
    await expect.poll(() => line()?.querySelector("a")).toBeTruthy();

    getMe.mockResolvedValue(venueViewer(["booking.manage"]));
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => getMe).toHaveBeenCalledTimes(2);
    await expect.poll(() => line()?.querySelector("a")).toBeNull();
    expect(line()?.textContent).toContain("F/3");
  });

  it("hides a module's nav AND denies its screen when the permission is absent (enabled but not permitted)", async () => {
    // Drive the URL restore path, so `#permittedScreen` is tested and not just the nav filter.
    const url = new URL(location.href);
    url.pathname = "/bookings";
    history.replaceState(null, "", url);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["venue.view"],
          modules: ["bookings"],
        }),
      }),
      request: stubRequest,
    });
    await flush(el);
    expect(navItem(el, "bookings")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).toBeNull();
    expect(overview(el)).toBeTruthy();
  });

  it("hides a module entirely when it is not in the enabled set (permitted but not enabled)", async () => {
    const url = new URL(location.href);
    url.pathname = "/bookings";
    history.replaceState(null, "", url);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["booking.manage", "venue.view"],
          modules: [],
        }),
      }),
      request: stubRequest,
    });
    await flush(el);
    expect(navItem(el, "bookings")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).toBeNull();
    expect(overview(el)).toBeTruthy();
  });

  it("shows a module's nav and routes to its screen when enabled AND permitted", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["booking.manage", "venue.view"],
          modules: ["bookings"],
        }),
      }),
      request: stubRequest,
    });
    await flush(el);
    expect(navItem(el, "bookings")).not.toBeNull();
    navItem(el, "bookings")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).not.toBeNull();
  });

  it("reconciles the active module set on a re-login — a now-disabled module stops showing", async () => {
    const session1 = {
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      permissions: ["booking.manage", "venue.view"],
      modules: ["bookings"],
    };
    const session2 = { ...session1, modules: [] as string[] };
    const getMe = vi.fn().mockResolvedValueOnce(session1).mockResolvedValue(session2);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe }),
      request: stubRequest,
    });
    await flush(el);
    expect(navItem(el, "bookings")).not.toBeNull();
    navItem(el, "bookings")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).not.toBeNull();

    logoutBtn(el)!.click();
    await flush(el);
    emitLoggedIn(login(el)!);
    await flush(el);

    expect(navItem(el, "bookings")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-bookings-screen")).toBeNull();
    expect(overview(el)).toBeTruthy();
  });

  // The throw lands in #probeSession's total catch, so it shows as a manager session dropping to
  // login; a silent skip would have reached overview. The shared registry array is patched for this
  // one mount and restored in a finally.
  it("refuses to mount when a contribution names an unknown nav group (throws in #activate)", async () => {
    const bad = {
      module: "bookings",
      screen: {
        id: "bookings",
        navLabelKey: "nav.bookings",
        group: "nowhere",
        order: 0,
        requiresPermission: "x",
      },
      strings: { en: {}, es: {} },
      create: () => ({ render: () => html`` }),
    };
    const list = DASHBOARD_MODULES as unknown as unknown[];
    const original = [...list];
    list.length = 0;
    list.push(bad);
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
        request: stubRequest,
      });
      await flush(el);
      // A silent skip would have landed this manager on overview; the throw dropped it to login.
      expect(login(el)).toBeTruthy();
      expect(overview(el)).toBeNull();
    } finally {
      list.length = 0;
      list.push(...original);
    }
  });

  describe("calendar views a module contributes", () => {
    const view = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
      id,
      labelKey: `x.${id}`,
      order,
      requiresPermission: `${id}.write`,
      create: () => ({ render: () => html`` }),
      ...extra,
    });
    const hostModule = (seen: unknown[]) => ({
      module: "bookings",
      screen: {
        id: "calendar-host",
        navLabelKey: "nav.bookings",
        group: "operations",
        order: 0,
        requiresPermission: "x",
      },
      strings: { en: {}, es: {} },
      create: (ctx: { calendarViews?: unknown }) => {
        seen.push(ctx.calendarViews);
        return { render: () => html`` };
      },
    });
    const viewModule = (views: unknown[]) => ({
      module: "staffing",
      screen: {
        id: "calendar-views-owner",
        navLabelKey: "nav.bookings",
        group: "operations",
        order: 0,
        requiresPermission: "x",
      },
      strings: { en: {}, es: {} },
      create: () => ({ render: () => html`` }),
      calendarViews: views,
    });
    async function mountWith(
      modules: unknown[],
      permissions: string[],
      guestBooking?: true,
    ): Promise<DashboardApp> {
      const list = DASHBOARD_MODULES as unknown as unknown[];
      const original = [...list];
      list.length = 0;
      list.push(...modules);
      try {
        const { el } = await mountWidget<DashboardApp>("dashboard-app", {
          api: stubApi({
            getMe: vi.fn().mockResolvedValue({
              ...meResponse,
              permissions,
              guestBooking,
              modules: ["bookings", "staffing"],
            }),
            listStaff: vi.fn().mockResolvedValue([]),
          }),
          request: stubRequest,
        });
        await flush(el);
        return el;
      } finally {
        list.length = 0;
        list.push(...original);
      }
    }

    it.each([undefined, true] as const)(
      "keeps readable painters in order and gates both online entries with guestBooking=%s",
      async (guestBooking) => {
        const seen: unknown[] = [];
        const staffing = { id: "staffing", order: 10, readPermission: "staffing.read" };
        const online = view("online", 20, { readPermission: "online.read" });
        const hidden = { id: "hidden", order: 5, readPermission: "other.read" };
        await mountWith(
          [
            {
              ...hostModule(seen),
              calendarPainter: [online, hidden],
              calendarViews: [online],
              create: (ctx: { calendarPainter?: unknown; calendarViews?: unknown }) => {
                seen.push(ctx.calendarPainter, ctx.calendarViews);
                return { render: () => html`` };
              },
            },
            { ...viewModule([]), calendarPainter: [staffing] },
          ],
          ["staffing.read", "online.read"],
          guestBooking,
        );
        expect(seen).toEqual(
          guestBooking
            ? [[staffing, online], [{ view: online, canWrite: false }]]
            : [[staffing], []],
        );
      },
    );

    it("hands every module, including one activated before the view's own, the views the person may read, in order", async () => {
      const seen: unknown[] = [];
      const rota = view("rota", 20, { readPermission: "rota.read" });
      const staffing = view("staffing", 10, { readPermission: "staffing.read" });
      const hidden = view("hidden", 5, { readPermission: "hidden.read" });
      await mountWith(
        [hostModule(seen), viewModule([rota, hidden, staffing])],
        ["staffing.write", "rota.read"],
      );
      expect(seen).toEqual([
        [
          { view: staffing, canWrite: true },
          { view: rota, canWrite: false },
        ],
      ]);
    });

    it("refuses to mount when two views share an id", async () => {
      const el = await mountWith(
        [viewModule([view("staffing", 1), view("staffing", 2)])],
        ["staffing.write"],
      );
      expect(login(el)).toBeTruthy();
      expect(overview(el)).toBeNull();
    });

    it.each(["year", "month", "season", "special-day", "date", "calendar", "hours", "week"])(
      "refuses to mount when a view takes the Calendar's own view word %s",
      async (id) => {
        const el = await mountWith([viewModule([view(id, 1)])], [`${id}.write`]);
        expect(login(el)).toBeTruthy();
        expect(overview(el)).toBeNull();
      },
    );

    it.each([
      "/opening-hours/view/staffing/area/station%3Aa/week/2026-11-30",
      "/opening-hours/view/staffing/painter/season/season/s1",
    ])(
      "keeps a Calendar view's own address words through the shell's rewrite: %s",
      async (path) => {
        history.replaceState(null, "", path);
        const calendar = {
          ...hostModule([]),
          screen: { ...hostModule([]).screen, id: "opening-hours" },
        };
        const el = await mountWith([calendar, viewModule([view("staffing", 1)])], ["x"]);
        window.dispatchEvent(new PopStateEvent("popstate"));
        await flush(el);
        expect(location.pathname).toBe(path);
      },
    );

    it("mounts with a view whose id is not taken", async () => {
      const el = await mountWith([viewModule([view("staffing", 1)])], ["staffing.write"]);
      expect(login(el)).toBeNull();
    });
  });

  it("offers a manager Venue settings in Venue setup, opening on its first permitted tab", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions: ["venue.view"] }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(navItem(el, "receipts")).toBeNull();
    const item = navVenueSettings(el)!;
    expect(item.textContent!.trim()).toBe(t("nav.venue_settings"));
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-operations")!;
    expect(panel.contains(item)).toBe(true);
    item.click();
    await flush(el);
    const details = venueSettings(el)!.shadowRoot!.querySelector<
      HTMLElement & { api?: DashboardApi }
    >("dashboard-venue-details-panel");
    expect(details!.api).toBe(api);
    expect(location.pathname).toBe("/venue-settings/view/business");
  });

  it("shows a supervisor Venue settings without its Receipts tab", async () => {
    const supervisor = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p3",
        roleIds: ["supervisor"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["venue.view"],
        modules: [],
      }),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: supervisor });
    await flush(el);
    expect(navItem(el, "devices")).toBeTruthy();
    navVenueSettings(el)!.click();
    await flush(el);
    const page = venueSettings(el)!;
    expect(page.shadowRoot!.querySelector("dashboard-receipts-screen")).toBeNull();
    expect(page.shadowRoot!.querySelector("wt-tabs")!.items.map((tab) => tab.key)).toEqual([
      "business",
      "venue",
      "languages",
    ]);
    expect(page.shadowRoot!.querySelector("h1")).not.toBeNull();
  });

  it("Products and menus lists Courses after Options to someone with venue.view", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi
          .fn()
          .mockResolvedValue({ ...meResponse, permissions: ["venue.view", "menu.manage"] }),
      }),
    });
    await flush(el);
    const item = navItem(el, "courses")!;
    expect(item.textContent!.trim()).toBe(t("nav.courses"));
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-menu")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order).toEqual([
      "nav-products",
      "nav-menus",
      "nav-set-menus",
      "nav-extras",
      "nav-options",
      "nav-translations",
      "nav-courses",
      "nav-units",
    ]);
  });

  it("opens each menu sidebar page without retaining an editor address", async () => {
    history.replaceState(null, "", "/menus/menu/dinner/view/structure");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        listMenus: vi.fn().mockResolvedValue([
          {
            id: "dinner",
            name: "Dinner",
            kind: "menu",
            active: true,
            setPrice: null,
          },
          {
            id: "lunch",
            name: "Lunch",
            kind: "set_menu",
            active: true,
            setPrice: "12.00",
            heldBy: [],
          },
        ]),
      }),
    });
    await flush(el);
    navItem(el, "menus")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/menus"));

    navItem(el, "set-menus")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/set-menus"));
    expect(el.shadowRoot!.querySelector("dashboard-set-menus-screen")).toBeTruthy();

    history.pushState(null, "", "/set-menus/menu/lunch");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(location.pathname).toBe("/set-menus/menu/lunch"));
    navItem(el, "set-menus")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/set-menus"));
  });

  it("hides Courses without venue.view", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions: ["menu.manage"] }),
      }),
    });
    await flush(el);
    expect(navItem(el, "extras")).toBeTruthy();
    expect(navItem(el, "options")).toBeTruthy();
    expect(navItem(el, "courses")).toBeNull();
  });

  it("/courses opens the Courses page", async () => {
    history.replaceState(null, "", "/courses");
    const api = stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["venue.view", "venue.configure"] }),
      listCourses: vi
        .fn()
        .mockResolvedValue([
          { id: "c1", name: "Starters", displayOrder: 0, active: true, inUse: false },
        ]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const page = el.shadowRoot!.querySelector<
      HTMLElement & { api?: DashboardApi; readOnly?: boolean }
    >("dashboard-courses-screen")!;
    expect(page).not.toBeNull();
    expect(page.api).toBe(api);
    expect(page.readOnly).toBe(false);
    expect(location.pathname).toBe("/courses");
    const courses = page.shadowRoot!.querySelector<HTMLElement>("dashboard-course-list")!;
    await vi.waitFor(() =>
      expect(courses.shadowRoot!.querySelector("[data-test=name-c1]")).not.toBeNull(),
    );
  });

  it("guards Back from a Courses names edit and ignores its save after jumping Back to another course", async () => {
    history.replaceState(null, "", "/courses");
    const save = deferred<void>();
    const rows = ["Starters", "Mains"].map((name, index) => ({
      id: `c${index + 1}`,
      name,
      displayOrder: index,
      active: true,
      heldUntilFired: false,
      fireAnyTime: false,
      warnMinutes: null,
      productCount: 0,
      inUse: false,
    }));
    const api = stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["venue.view", "venue.configure"] }),
      listCourses: vi.fn().mockResolvedValue(rows),
      updateCourse: vi.fn(() => save.promise),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const list = el
      .shadowRoot!.querySelector("dashboard-courses-screen")!
      .shadowRoot!.querySelector("dashboard-course-list")!.shadowRoot!;
    await expect
      .poll(() =>
        list.querySelector(
          'tr[data-course="c1"] [data-action="customer-names"], [data-test="customer-names-c1"]',
        ),
      )
      .not.toBeNull();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    const names = () => list.querySelector("dashboard-course-names-dialog");
    const open = (id: string) =>
      list
        .querySelector<HTMLElement>(
          `tr[data-course="${id}"] [data-action="customer-names"], [data-test="customer-names-${id}"]`,
        )!
        .click();
    const decide = async (choice: "keep" | "discard") => {
      await expect.poll(() => question.open).toBe(true);
      await question.updateComplete;
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
      await expect.poll(() => question.open).toBe(false);
    };
    const guard = navigationGuardFor(window)!;
    open("c2");
    await expect.poll(() => names()?.course.name).toBe("Mains");
    const listEntry = guard.position.index - 1;
    await guard.write("/courses");
    await expect.poll(names).toBeNull();
    open("c1");
    await expect.poll(() => names()?.course.name).toBe("Starters");
    expect(location.pathname).toBe("/courses/names/c1");
    const form = names()!.shadowRoot!;
    const field = form.querySelector("wt-input")!;
    await field.updateComplete;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "First course");
    history.back();
    await decide("keep");
    expect(location.pathname).toBe("/courses/names/c1");
    expect(field.value).toBe("First course");
    form.querySelector<HTMLElement>('[data-test="save"]')!.click();
    await expect.poll(() => api.updateCourse).toHaveBeenCalledOnce();
    history.go(-2);
    await decide("discard");
    await expect.poll(() => names()?.course.name).toBe("Mains");
    const saveButton =
      names()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
    await expect.poll(() => saveButton.loading).toBe(false);
    save.resolve(undefined);
    await flush(el);
    expect(names()?.course.name).toBe("Mains");
    expect(location.pathname).toBe("/courses/names/c2");
    await guard.write("/overview");
    await expect.poll(() => el.shadowRoot!.querySelector("dashboard-courses-screen")).toBeNull();
    history.back();
    const returnedList = () =>
      el
        .shadowRoot!.querySelector("dashboard-courses-screen")
        ?.shadowRoot?.querySelector("dashboard-course-list")?.shadowRoot;
    const returnedNames = () => returnedList()?.querySelector("dashboard-course-names-dialog");
    await expect.poll(() => returnedNames()?.course.name).toBe("Mains");
    returnedNames()!.shadowRoot!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
    await expect.poll(() => location.pathname).toBe("/courses");
    expect(guard.position.index).toBe(listEntry);
  });

  it("a supervisor sees Courses read-only", async () => {
    history.replaceState(null, "", "/courses");
    const supervisor = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        roleIds: ["supervisor"],
        permissions: ["venue.view"],
        modules: [],
      }),
      listCourses: vi
        .fn()
        .mockResolvedValue([{ id: "c1", name: "Starters", displayOrder: 0, active: true }]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: supervisor });
    await flush(el);
    const page = el.shadowRoot!.querySelector<HTMLElement>("dashboard-courses-screen")!;
    expect(page).not.toBeNull();
    expect(page.shadowRoot!.querySelector("[data-test=add-course]")).toBeNull();
    const courses = page.shadowRoot!.querySelector<HTMLElement>("dashboard-course-list")!;
    await vi.waitFor(() => expect(courses.shadowRoot!.textContent).toContain("Starters"));
    expect(courses.shadowRoot!.querySelector("[data-test=add-course]")).toBeNull();
    expect(courses.shadowRoot!.querySelector("[data-test=name-c1]")).toBeNull();
  });

  it("hides the diagnostics nav from a supervisor and shows it to a manager", async () => {
    const supervisor = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p3",
        roleIds: ["supervisor"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["venue.view"],
        modules: [],
      }),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el: sup } = await mountWidget<DashboardApp>("dashboard-app", { api: supervisor });
    await flush(sup);
    expect(navItem(sup, "devices")).toBeTruthy();
    expect(navItem(sup, "diagnostics")).toBeNull();
    sup.remove();

    const { el: mgr } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(mgr);
    expect(navItem(mgr, "diagnostics")).toBeTruthy();
  });

  it("shows Box status first in System, only to a session that manages the system", async () => {
    const { el: mgr } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi
          .fn()
          .mockResolvedValue({ ...meResponse, permissions: ["system.manage", "venue.view"] }),
        listStaff: vi.fn().mockResolvedValue([]),
      }),
    });
    await flush(mgr);
    const item = navItem(mgr, "box-status");
    expect(item!.textContent!.trim()).toBe(t("nav.box_status"));
    const panel = mgr.shadowRoot!.querySelector("#nav-group-panel-configuration")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order).toEqual(["nav-box-status", "nav-backup", "nav-cloud", "nav-diagnostics"]);
    mgr.remove();

    const { el: sup } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: ["supervisor"],
          permissions: ["venue.view"],
        }),
        listStaff: vi.fn().mockResolvedValue([]),
      }),
    });
    await flush(sup);
    expect(navItem(sup, "devices")).toBeTruthy();
    expect(navItem(sup, "box-status")).toBeNull();
  });

  it("shows the Servers nav, after Backups, only to a session holding the permission it needs", async () => {
    const admin = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        roleIds: ["admin"],
        permissions: ["node.manage", "system.manage", "venue.view"],
      }),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el: adm } = await mountWidget<DashboardApp>("dashboard-app", { api: admin });
    await flush(adm);
    const item = navItem(adm, "servers");
    expect(item!.textContent!.trim()).toBe(t("nav.servers"));
    const panel = adm.shadowRoot!.querySelector("#nav-group-panel-configuration")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order.indexOf("nav-servers")).toBe(order.indexOf("nav-backup") + 1);
    adm.remove();

    // A manager holds no `node.manage`, so the item that would only answer "not permitted" is not
    // offered; an admin whose permissions somehow lack it is not offered it either.
    const { el: mgr } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(mgr);
    expect(navItem(mgr, "backup")).toBeTruthy();
    expect(navItem(mgr, "servers")).toBeNull();
    mgr.remove();
    const { el: bare } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({ ...meResponse, roleIds: ["admin"], permissions: [] }),
        listStaff: vi.fn().mockResolvedValue([]),
      }),
    });
    await flush(bare);
    expect(navItem(bare, "servers")).toBeNull();
  });

  it.each([
    ["admin", ["node.manage"], "dashboard-servers-screen", "/servers"],
    ["manager", ["booking.manage", "venue.view"], "dashboard-overview-screen", "/overview"],
  ])(
    "opens /servers for the %s role only when the session holds the permission",
    async (role, permissions, tag, path) => {
      history.replaceState(null, "", "/servers");
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
        listServers: vi.fn().mockResolvedValue({ term: 0, nodes: [] }),
        liveData: new LiveData(),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const face = el.shadowRoot!.querySelector<HTMLElement & { api?: DashboardApi }>(tag);
      expect(face).not.toBeNull();
      if (tag === "dashboard-servers-screen") expect(face!.api).toBe(api);
      expect(location.pathname).toBe(path);
    },
  );

  it.each([
    ["admin", ["menu.manage"]],
    ["manager", ["menu.manage", "person.manage"]],
    ["supervisor", []],
    ["manager", ["person.manage"]],
  ])(
    "offers no Defaults page in Products and menus to a %s session holding %j",
    async (role, permissions) => {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
          listStaff: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(navItem(el, "overview")).toBeTruthy();
      expect(navItem(el, "menu-defaults")).toBeNull();
      const panel = el.shadowRoot!.querySelector("#nav-group-panel-menu")!;
      const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map(
        (b) => b.dataset.test,
      );
      expect(order.at(-1)).toBe("nav-units");
    },
  );

  it.each([
    ["manager", ["menu.manage"]],
    ["manager", ["person.manage"]],
  ])(
    "opens /menu-defaults as the default page for a %s session holding %j",
    async (role, permissions) => {
      history.replaceState(null, "", "/menu-defaults");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
          listStaff: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector("dashboard-overview-screen")).not.toBeNull();
      expect(location.pathname).toBe("/overview");
    },
  );

  it("offers Translations under Products and menus to a session holding menu.manage and not venue.view, and opens its page", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions: ["menu.manage"] }),
      listStaff: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const item = navItem(el, "translations");
    expect(item!.textContent!.trim()).toBe(t("nav.translations"));
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-menu")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order).toEqual([
      "nav-menus",
      "nav-set-menus",
      "nav-extras",
      "nav-options",
      "nav-translations",
    ]);

    item!.click();
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { api?: DashboardApi }>(
      "dashboard-content-languages-screen",
    );
    expect(face!.api).toBe(api);
    expect(location.pathname).toBe("/translations");
  });

  it("opens the Languages tab from Translations", async () => {
    history.replaceState(null, "", "/translations");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getContentLanguageRules: vi
          .fn()
          .mockResolvedValue({ required: [], official: [], requiredNote: null }),
        getContentTranslationGaps: vi.fn().mockResolvedValue([]),
        getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
        getMe: vi.fn().mockResolvedValue(venueViewer(["menu.manage", "venue.view"], "manager")),
      }),
    });
    await flush(el);
    const face = el.shadowRoot!.querySelector("dashboard-content-languages-screen")!;
    const link = () =>
      face.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=venue-languages-link]");
    await vi.waitFor(() => expect(link()).not.toBeNull());
    link()!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/venue-settings/view/languages"));
    await vi.waitFor(() => {
      const card = venueSettings(el)?.shadowRoot!.querySelector("dashboard-venue-languages-panel");
      const box = card!.getBoundingClientRect();
      expect(box.height).toBeGreaterThan(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeLessThan(window.innerHeight * 0.75);
    });
  });

  it.each([
    ["supervisor", []],
    ["manager", ["booking.manage"]],
    ["manager", ["person.manage"]],
  ])(
    "does not offer Translations to a %s session without menu.manage",
    async (role, permissions) => {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
          listStaff: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(navItem(el, "overview")).toBeTruthy();
      expect(navItem(el, "translations")).toBeNull();
    },
  );

  it.each([
    ["manager", ["menu.manage"], "dashboard-content-languages-screen", "/translations"],
    ["manager", ["person.manage"], "dashboard-overview-screen", "/overview"],
    ["supervisor", [], "dashboard-overview-screen", "/overview"],
  ])(
    "opens /translations for a %s session only when it holds menu.manage",
    async (role, permissions, tag, path) => {
      history.replaceState(null, "", "/translations");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
          listStaff: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(path);
    },
  );

  const themesStub = () => vi.fn().mockResolvedValue({ themes: [], inUse: null });

  it("offers Appearance before Venue settings in Venue setup to a session holding venue.view, and opens its page", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions: ["venue.view"] }),
      listStaff: vi.fn().mockResolvedValue([]),
      listThemes: themesStub(),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const item = navItem(el, "appearance");
    expect(item!.textContent!.trim()).toBe(t("nav.appearance"));
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-operations")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order).toEqual(["nav-appearance", "nav-venue-settings"]);

    item!.click();
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { api?: DashboardApi }>(
      "dashboard-appearance-screen",
    );
    expect(face!.api).toBe(api);
    expect(location.pathname).toBe("/appearance");
  });

  it.each([
    [["venue.view", "venue.configure"], true],
    [["venue.view"], false],
  ])("lets the Appearance page edit with %j: %s", async (permissions, canEdit) => {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue(venueViewer(permissions)),
        listStaff: vi.fn().mockResolvedValue([]),
        listThemes: themesStub(),
      }),
    });
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { canEdit?: boolean }>(
      "dashboard-appearance-screen",
    );
    expect(face!.canEdit).toBe(canEdit);
  });

  it.each([false, true])(
    "follows Menus access on Appearance after a permission refresh (starts with access: %s)",
    async (canManageMenus) => {
      history.replaceState(null, "", "/appearance");
      const viewer = (allowed: boolean) =>
        venueViewer(allowed ? ["venue.view", "menu.manage"] : ["venue.view"]);
      const getMe = vi.fn().mockResolvedValue(viewer(canManageMenus));
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe,
          listStaff: vi.fn().mockResolvedValue([]),
          listThemes: themesStub(),
        }),
      });
      await flush(el);
      const face = el.shadowRoot!.querySelector("dashboard-appearance-screen")!;
      const look = face.shadowRoot!.querySelector("dashboard-look-card")!;
      await expect
        .poll(() => look.shadowRoot!.querySelector('[data-test="saved-theme"]'))
        .not.toBeNull();
      const hasLink = () => !!look.shadowRoot!.querySelector('a[href="/menus"]');
      expect(hasLink()).toBe(canManageMenus);
      getMe.mockResolvedValue(viewer(!canManageMenus));
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => navItem(el, "menus") !== null).toBe(!canManageMenus);
      expect(hasLink()).toBe(!canManageMenus);
    },
  );

  async function linkedThemes(overrides: Partial<DashboardApi> = {}) {
    history.replaceState(null, "", "/appearance");
    const themes = ["Courtyard", "Terrace"].map((name) => ({
      id: name.toLowerCase(),
      name,
      choices: WAITRON_CHOICES,
      updatedAt: "2026-12-01T12:00:00Z",
      light: null,
      dark: null,
      warnings: [],
    }));
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue(venueViewer(["venue.view", "venue.configure"])),
        listStaff: vi.fn().mockResolvedValue([]),
        listThemes: vi.fn().mockResolvedValue({ themes, inUse: "courtyard" }),
        ...overrides,
      }),
    });
    await flush(el);
    const face = el.shadowRoot!.querySelector("dashboard-appearance-screen")!;
    const look = () => face.shadowRoot!.querySelector("dashboard-look-card")?.shadowRoot;
    const table = () =>
      face
        .shadowRoot!.querySelector("dashboard-themes-card")
        ?.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
    const row = (id: string) =>
      table()?.querySelector<HTMLElement>('[data-row-key="' + id + '"] .row-activate');
    await expect.poll(() => row("courtyard")).toBeTruthy();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    const clickLook = async (control: string) => {
      await userEvent.click(look()!.querySelector<HTMLElement>('[data-test="' + control + '"]')!);
    };
    const squareCorners = async () => {
      const corners = look()!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        "wt-segmented-control[name=corners]",
      )!;
      await userEvent.click(corners.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")[0]!);
      await expect.poll(() => corners.value).toBe("square");
      return corners;
    };
    return { question, look, row, clickLook, squareCorners, themes };
  }

  it("keeps a saved theme address and draft when a theme switch is declined", async () => {
    const { question, look, row, squareCorners } = await linkedThemes();
    await userEvent.click(row("courtyard")!);
    await expect.poll(() => location.pathname).toBe("/appearance/theme/courtyard");
    const corners = await squareCorners();

    await userEvent.click(row("terrace")!);
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    expect(location.pathname).toBe("/appearance/theme/courtyard");
    expect(corners.value).toBe("square");

    await userEvent.click(row("terrace")!);
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    await expect.poll(() => location.pathname).toBe("/appearance/theme/terrace");
    await expect
      .poll(() => look()?.querySelector("h2")?.textContent?.trim())
      .toBe(fill("appearance.edit_theme_heading", { name: "Terrace" }));
    expect(question.open).toBe(false);

    history.back();
    await expect.poll(() => location.pathname).toBe("/appearance");
    await expect.poll(() => look()?.querySelector("form")).toBeNull();
    history.forward();
    await expect
      .poll(() => look()?.querySelector("h2")?.textContent?.trim())
      .toBe(fill("appearance.edit_theme_heading", { name: "Terrace" }));
  });

  it("opens the saved theme from Look and keeps one history step on its row", async () => {
    const { row, clickLook, look } = await linkedThemes();
    const guard = navigationGuardFor(window)!;
    await clickLook("edit");
    await expect.poll(() => location.pathname).toBe("/appearance/theme/courtyard");
    await expect.poll(() => look()?.querySelector("form")).toBeTruthy();
    const position = guard.position;
    await userEvent.click(row("courtyard")!);
    expect(location.pathname).toBe("/appearance/theme/courtyard");
    expect(guard.position).toEqual(position);
  });

  it("Back and Discard leave the edited saved theme with one browser move", async () => {
    const { question, look, row, squareCorners } = await linkedThemes();
    const guard = navigationGuardFor(window)!;
    await guard.write("/appearance#themes-card");
    const listPosition = guard.position;
    await userEvent.click(row("courtyard")!);
    await expect.poll(() => location.pathname).toBe("/appearance/theme/courtyard");
    await squareCorners();

    const back = history.back.bind(history);
    const extraBack = vi.spyOn(history, "back");
    onTestFinished(() => {
      extraBack.mockRestore();
    });
    back();
    await expect.poll(() => question.open).toBe(true);
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!,
    );
    await expect.poll(() => look()?.querySelector("form")).toBeNull();
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(extraBack).not.toHaveBeenCalled();
    expect(guard.position).toEqual(listPosition);
  });

  it("keeps the active draft without a leave question when its saved row is clicked", async () => {
    const { question, row, clickLook, squareCorners } = await linkedThemes();
    await clickLook("edit");
    const corners = await squareCorners();
    await userEvent.click(row("courtyard")!);
    expect(question.open).toBe(false);
    expect(corners.value).toBe("square");
  });

  it("returns to the list when a saved theme write finishes during a Back question", async () => {
    const answer = deferred<Awaited<ReturnType<DashboardApi["saveTheme"]>>>();
    const saveTheme = vi.fn(() => answer.promise);
    const { question, look, row, clickLook, squareCorners, themes } = await linkedThemes({
      saveTheme,
    });
    await userEvent.click(row("courtyard")!);
    await expect.poll(() => location.pathname).toBe("/appearance/theme/courtyard");
    await squareCorners();
    await clickLook("save");
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);

    history.back();
    await expect.poll(() => question.open).toBe(true);
    answer.resolve({ ...themes[0]!, choices: { ...WAITRON_CHOICES, corners: "square" } });
    await expect.poll(() => look()?.querySelector("form")).toBeNull();
    await expect.poll(() => question.open).toBe(false);
    await expect.poll(() => location.pathname).toBe("/appearance");
  });

  it("opens the pinned Themes row menu inside the card at desktop width", async () => {
    history.replaceState(null, "", "/appearance");
    const { el, unmount } = await mountInRealPage(
      stubApi({
        getMe: vi.fn().mockResolvedValue(venueViewer(["venue.view", "venue.configure"])),
        listStaff: vi.fn().mockResolvedValue([]),
        listThemes: themesStub(),
      }),
      1440,
      900,
    );
    onTestFinished(unmount);
    const face = el.shadowRoot!.querySelector("dashboard-appearance-screen")!;
    const themes = face.shadowRoot!.querySelector("dashboard-themes-card")!;
    const card = themes.shadowRoot!.querySelector("section")!;
    const table = card.querySelector("wt-data-table")!;
    const menu = table.shadowRoot!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const popover = menu.shadowRoot!.querySelector("[popover]")!;
    expect(popover.matches(":popover-open")).toBe(true);
    const bounds = card.getBoundingClientRect();
    expect(popover.getBoundingClientRect().left).toBeGreaterThanOrEqual(bounds.left);
    expect(popover.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
  });

  async function appearanceEditor(width: number, height = 900) {
    history.replaceState(null, "", "/appearance");
    const { el, unmount } = await mountInRealPage(
      stubApi({
        getMe: vi.fn().mockResolvedValue(venueViewer(["venue.view", "venue.configure"])),
        listStaff: vi.fn().mockResolvedValue([]),
        listThemes: themesStub(),
      }),
      width,
      height,
    );
    onTestFinished(unmount);
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    if (width === 1440) main.style.paddingInlineEnd = "15px";
    const face = main.querySelector("dashboard-appearance-screen")!;
    const look = face.shadowRoot!.querySelector("dashboard-look-card")!;
    await userEvent.click(look.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!);
    await look.updateComplete;
    const form = look.shadowRoot!.querySelector("form")!;
    const preview = form.querySelector("dashboard-theme-preview")!;
    return { el, main, form, preview, actions: form.querySelector("wt-form-actions")! };
  }

  it("holds the full-width Appearance actions and both previews in the desktop scroll area", async () => {
    const { main, form, preview, actions } = await appearanceEditor(1440);
    const choices = form.querySelector(".choices")!;
    main.scrollTop = 0;
    const before = choices.getBoundingClientRect();
    main.scrollTop = 185;
    const after = choices.getBoundingClientRect();
    const formBox = form.getBoundingClientRect();
    const row = actions.getBoundingClientRect();
    const view = main.getBoundingClientRect();
    expect(after.top).toBeLessThan(before.top - 100);
    expect(row.left).toBeCloseTo(formBox.left, 0);
    expect(row.right).toBeCloseTo(formBox.right, 0);
    expect(row.bottom).toBeCloseTo(
      view.bottom - parseFloat(getComputedStyle(main).borderBottomWidth),
      0,
    );
    expect(preview.getBoundingClientRect().top).toBeCloseTo(view.top + 16, 0);
    const panels = [...preview.shadowRoot!.querySelectorAll("figure")].map((fig) =>
      fig.getBoundingClientRect(),
    );
    expect(panels).toHaveLength(2);
    expect(panels[1]!.left).toBeGreaterThanOrEqual(panels[0]!.right);
    expect(panels[1]!.top).toBeCloseTo(panels[0]!.top, 0);
    expect(preview.shadowRoot!.querySelector("wt-segmented-control")?.getClientRects().length).toBe(
      0,
    );
  });

  it("lets the preview scroll clear of the held actions in a short desktop window", async () => {
    const { main, preview, actions } = await appearanceEditor(1440, 750);
    main.scrollTop = 185;
    const before = preview.getBoundingClientRect();
    main.scrollTop = 320;
    const after = preview.getBoundingClientRect();
    expect(after.top).toBeLessThan(before.top - 100);
    expect(after.bottom).toBeLessThan(actions.getBoundingClientRect().top);
  });

  it("puts the phone Appearance preview before Logo and scrolls it and reset with the form", async () => {
    const { main, form, preview, actions } = await appearanceEditor(390);
    const logo = form.querySelector("dashboard-theme-logo-field")!;
    const reset = form.querySelector<HTMLElement>(":scope > [data-test=use-waitron]")!;
    const picker = preview.shadowRoot!.querySelector("wt-segmented-control")!;
    expect(preview.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(preview.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      logo.getBoundingClientRect().top,
    );
    await page.elementLocator(picker).getByRole("radio", { checked: true }).click();
    await userEvent.tab();
    expect((form.getRootNode() as ShadowRoot).activeElement).toBe(logo);

    main.scrollTop = 0;
    const before = [preview, reset, actions].map((node) => node.getBoundingClientRect().top);
    main.scrollTop = 185;
    expect(preview.getBoundingClientRect().top).toBeCloseTo(before[0]! - 185, 0);
    expect(reset.getBoundingClientRect().top).toBeCloseTo(before[1]! - 185, 0);
    expect(actions.getBoundingClientRect().top).toBeCloseTo(before[2]!, 0);
  });

  it("paints the selected Appearance option with the dashboard text and surface", async () => {
    const { el, form } = await appearanceEditor(1440);
    el.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
    el.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
    const background = form.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name=background]",
    )!;
    await background.updateComplete;
    const selected = getComputedStyle(
      background.shadowRoot!.querySelector('[aria-checked="true"]')!,
    );
    expect([selected.backgroundColor, selected.color]).toEqual(["rgb(1, 2, 3)", "rgb(4, 5, 6)"]);
  });

  it("hands the Appearance page the taxpayer's legal name, as the banner shows it", async () => {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          permissions: ["venue.view"],
          venueName: "SUNSET BAR S.L.",
        }),
        listStaff: vi.fn().mockResolvedValue([]),
        listThemes: themesStub(),
      }),
    });
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { legalName?: string }>(
      "dashboard-appearance-screen",
    );
    expect(face!.legalName).toBe("SUNSET BAR S.L.");
  });

  it.each([
    ["supervisor", []],
    ["manager", ["booking.manage"]],
    ["manager", ["venue.configure"]],
  ])("does not offer Appearance to a %s session without venue.view", async (role, permissions) => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({ ...meResponse, roleIds: [role], permissions }),
        listStaff: vi.fn().mockResolvedValue([]),
      }),
    });
    await flush(el);
    expect(navItem(el, "overview")).toBeNull();
    expect(logoutBtn(el)).not.toBeNull();
    expect(navItem(el, "appearance")).toBeNull();
  });

  it.each([
    ["manager", ["venue.view"], "dashboard-appearance-screen", "/appearance"],
    ["manager", ["venue.configure"], "dashboard-my-schedule-screen", "/my-schedule"],
    ["supervisor", [], "dashboard-my-schedule-screen", "/my-schedule"],
    ["staff", ["payment.take"], "dashboard-my-schedule-screen", "/my-schedule"],
  ])(
    "opens /appearance for a %s session only when it holds venue.view",
    async (role, permissions, tag, path) => {
      history.replaceState(null, "", "/appearance");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: [role],
            permissions,
            modules: [],
          }),
          listStaff: vi.fn().mockResolvedValue([]),
          listThemes: themesStub(),
        }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(path);
    },
  );

  it("opens the Devices page from the approval link's URL for a manager", async () => {
    history.replaceState(null, "", "/devices");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockResolvedValue(meResponse) }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-devices-screen")).not.toBeNull();
    expect(location.pathname).toBe("/devices");
  });

  it("offers the VAT return under Sales and tax to a session holding report.export, and opens its page", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["report.export", "venue.view"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const item = navItem(el, "vat-return");
    expect(item!.textContent!.trim()).toBe(t("nav.vat_return"));
    const panel = el.shadowRoot!.querySelector("#nav-group-panel-reports")!;
    const order = [...panel.querySelectorAll<HTMLElement>(".nav-item")].map((b) => b.dataset.test);
    expect(order).toEqual(["nav-sales", "nav-orders", "nav-vat-return"]);

    item!.click();
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { api?: DashboardApi }>(
      "dashboard-vat-return-screen",
    );
    expect(face!.api).toBe(api);
    expect(location.pathname).toBe("/vat-return");
  });

  it.each([
    ["supervisor", ["report.view"]],
    ["manager", ["booking.manage"]],
  ])(
    "does not offer the VAT return to a %s session without report.export",
    async (role, permissions) => {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
        }),
      });
      await flush(el);
      expect(navItem(el, "sales")).toBeTruthy();
      expect(navItem(el, "vat-return")).toBeNull();
    },
  );

  it.each([
    ["manager", ["report.export"], "dashboard-vat-return-screen", "/vat-return"],
    ["supervisor", ["report.view"], "dashboard-overview-screen", "/overview"],
  ])(
    "opens /vat-return for a %s session only when it holds report.export",
    async (role, permissions, tag, path) => {
      history.replaceState(null, "", "/vat-return");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue(venueViewer(permissions, role)),
        }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(path);
    },
  );

  it.each([
    ["manager", "dashboard-email-screen", "/email"],
    ["admin", "dashboard-email-screen", "/email"],
    ["supervisor", "dashboard-overview-screen", "/overview"],
  ])(
    "opens /email from System signed in as %s, only for a manager or an admin",
    async (role, tag, path) => {
      history.replaceState(null, "", "/email");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: [role],
            permissions: role === "supervisor" ? ["venue.view"] : meResponse.permissions,
          }),
          listStaff: vi.fn().mockResolvedValue([]),
          getEmailInbox: vi.fn(() => new Promise(() => undefined)),
        }),
      });
      await flush(el);
      expect(navItem(el, "email") !== null).toBe(role !== "supervisor");
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(path);
    },
  );

  it.each([
    ["manager", ["venue.configure"], "dashboard-floor-plan-editor", "/floor-plan/set/s1/zone/z1"],
    ["supervisor", ["venue.view"], "dashboard-overview-screen", "/overview"],
    [
      "supervisor",
      ["venue.configure"],
      "dashboard-floor-plan-editor",
      "/floor-plan/set/s1/zone/z1",
    ],
    ["manager", ["venue.view"], "dashboard-overview-screen", "/overview"],
  ])(
    "opens the floor plan editor at /floor-plan/set/s1/zone/z1 as %s, only with venue.configure",
    async (role, permissions, tag, path) => {
      history.replaceState(null, "", "/floor-plan/set/s1/zone/z1");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: [role],
            permissions,
          }),
          getFloorPlan: vi.fn(() => new Promise(() => undefined)),
          listZones: vi.fn().mockResolvedValue([]),
          listTables: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector(tag)).not.toBeNull();
      expect(location.pathname).toBe(path);
    },
  );

  it("clicking a nav item switches the screen and marks it aria-current=page", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    expect(navItem(el, "overview")!.getAttribute("aria-current")).toBe("page");

    navItem(el, "products")!.click();
    await flush(el);
    expect(menu(el)).toBeTruthy();
    expect(navItem(el, "products")!.getAttribute("aria-current")).toBe("page");
    expect(navItem(el, "overview")!.getAttribute("aria-current")).toBeNull();
  });

  it("mutes a resting nav item and paints only the current one from the primary-text token", async () => {
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
    expect(getComputedStyle(navItem(el, "overview")!).color).toBe("rgb(4, 5, 6)");
    expect(getComputedStyle(navItem(el, "products")!).color).toBe("rgb(1, 2, 3)");
  });

  it("shows the server icon on the System group header and the team icon on the Team header", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const settingsHeader = el.shadowRoot!.querySelector('[data-test="nav-group-configuration"]')!;
    expect(settingsHeader.textContent).toContain(t("nav.group.configuration"));
    expect(settingsHeader.querySelector('wt-icon[name="section-system"]')).not.toBeNull();
    const teamHeader = el.shadowRoot!.querySelector('[data-test="nav-group-team"]')!;
    expect([...teamHeader.querySelectorAll("wt-icon")].map((i) => i.getAttribute("name"))).toEqual([
      "section-team",
      "chevron-down",
    ]);
  });
  it("shows the hamburger icon on the drawer toggle, not the kebab", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const icon = el.shadowRoot!.querySelector('[data-test="nav-toggle"] wt-icon')!;
    expect(icon.getAttribute("name")).toBe("hamburger");
  });
  it("hamburger toggles the drawer open, a nav click closes it", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const layout = () => el.shadowRoot!.querySelector(".layout")!;
    expect(layout().classList.contains("drawer-open")).toBe(false);
    expect(el.shadowRoot!.querySelector(".scrim")).toBeNull();

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await el.updateComplete;
    expect(layout().classList.contains("drawer-open")).toBe(true);
    expect(el.shadowRoot!.querySelector(".scrim")).toBeTruthy();

    navProducts(el)!.click();
    await flush(el);
    expect(layout().classList.contains("drawer-open")).toBe(false);
    expect(el.shadowRoot!.querySelector(".scrim")).toBeNull();
    expect(menu(el)).toBeTruthy();
  });

  it("keeps the off-canvas drawer a fixed width, unaffected by which nav groups are expanded", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      expect(window.innerWidth).toBe(1280);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      const sidebar = () => el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
      const desktopWidth = sidebar().getBoundingClientRect().width;
      await page.viewport(400, 800);
      expect(window.innerWidth).toBe(400);
      for (let i = 0; i < 100 && !sidebar().hasAttribute("inert"); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const widthBeforeToggle = sidebar().getBoundingClientRect().width;
      expect(widthBeforeToggle).toBeCloseTo(desktopWidth, 0);
      // Fully off-screen when closed, not a hairline sliver left visible.
      await vi.waitFor(() =>
        expect(sidebar().getBoundingClientRect().right).toBeLessThanOrEqual(0),
      );

      el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-group-team"]')!.click();
      await el.updateComplete;
      expect(sidebar().getBoundingClientRect().width).toBeCloseTo(widthBeforeToggle, 0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("keeps the venue name on a legible line width at narrow viewport, never squeezed into one letter per line", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const venueName = () => el.shadowRoot!.querySelector<HTMLElement>('[data-test="venue-name"]')!;
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(390, 800);
      expect(window.innerWidth).toBe(390);
      const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
      for (let i = 0; i < 100 && !sidebar.hasAttribute("inert"); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const rect = venueName().getBoundingClientRect();
      expect(rect.width).toBeGreaterThan(20);
      expect(rect.height).toBeLessThan(100);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("clicking the scrim closes the drawer", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await el.updateComplete;
    const scrim = el.shadowRoot!.querySelector<HTMLElement>(".scrim");
    expect(scrim).toBeTruthy();

    scrim!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".layout")!.classList.contains("drawer-open")).toBe(false);
    expect(el.shadowRoot!.querySelector(".scrim")).toBeNull();
  });

  it("makes the off-canvas sidebar inert only when narrow and closed", async () => {
    const mq = stubDrawerMatchMedia();
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      const sidebar = () => el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;

      expect(sidebar().hasAttribute("inert")).toBe(false);

      mq.set(true);
      await el.updateComplete;
      expect(sidebar().hasAttribute("inert")).toBe(true);

      const toggle = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!;
      toggle.click();
      await el.updateComplete;
      expect(sidebar().hasAttribute("inert")).toBe(false);
      toggle.click();
      await el.updateComplete;
      expect(sidebar().hasAttribute("inert")).toBe(true);

      mq.set(false);
      await el.updateComplete;
      expect(sidebar().hasAttribute("inert")).toBe(false);
    } finally {
      mq.restore();
    }
  });

  it("force-closes the drawer (and drops the scrim) when widened from narrow to desktop", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(390, 800);
      expect(window.innerWidth).toBe(390);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      const layout = () => el.shadowRoot!.querySelector<HTMLElement>(".layout")!;
      const scrim = () => el.shadowRoot!.querySelector<HTMLElement>(".scrim");
      const colourColumns = () =>
        getComputedStyle(el).getPropertyValue("--wt-colour-chooser-single-column").trim();
      expect(colourColumns()).toBe("1");

      el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
      await el.updateComplete;
      expect(layout().classList.contains("drawer-open")).toBe(true);
      expect(scrim()).not.toBeNull();

      await page.viewport(1280, 800);
      expect(window.innerWidth).toBe(1280);
      await expect.poll(() => layout().classList.contains("drawer-open")).toBe(false);
      expect(colourColumns()).toBe("");
      expect(scrim()).toBeNull();
    } finally {
      await page.viewport(width, height);
    }
  });

  it("Escape closes an open drawer", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const layout = () => el.shadowRoot!.querySelector<HTMLElement>(".layout")!;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await el.updateComplete;
    expect(layout().classList.contains("drawer-open")).toBe(true);

    layout().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(layout().classList.contains("drawer-open")).toBe(false);
  });

  it("keeps the shell within one screen height so the sidebar and content scroll independently, not the page", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(1000, 600);
    // A window this wide opens folded unless a choice is stored; this case is about the full sidebar.
    localStorage.setItem("waitron-dashboard-sidebar-folded", "false");
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          listStaff: vi.fn().mockResolvedValue(
            Array.from({ length: 30 }, (_, i) => ({
              ...people[0]!,
              personId: `p${i}`,
              displayName: `Person ${i}`,
            })),
          ),
        }),
      });
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-staff"]')!.click();
      await flush(el);
      const shell = el.shadowRoot!.querySelector(".shell")!;
      expect(shell.getBoundingClientRect().height).toBeLessThanOrEqual(600);
      const sidebar = el.shadowRoot!.querySelector(".sidebar")!;
      const main = el.shadowRoot!.querySelector(".main")!;
      expect(
        Math.abs(sidebar.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom),
      ).toBeLessThan(2);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("a staff session can open its two-page drawer", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=nav-toggle]")).not.toBeNull();
  });

  it("a staff session’s navigation landmark holds only Find a customer and Orders", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(sidebarNav(el)).not.toBeNull();
    expect(
      [...sidebarNav(el)!.querySelectorAll("[data-test^=nav-]")].map((item) =>
        item.getAttribute("data-test"),
      ),
    ).toEqual(["nav-find", "nav-orders"]);
  });

  const inspectorMe = {
    personId: "inspector",
    roleIds: ["tax-inspector"],
    locale: null,
    venueLocale: "es-ES",
    sessionDefault: "es-ES",
    permissions: ["invoice.inspect"],
    modules: [],
  };

  it.each(["/", "/orders", "/my-schedule", "/alerts", "/staff", "/sales"])(
    "a session holding only invoice.inspect lands on Invoices, and sees no other venue screen, from %s",
    async (path) => {
      history.replaceState(null, "", path);
      const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...inspectorMe }) });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      expect(el.shadowRoot!.querySelector("dashboard-alerts-screen")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=nav-orders]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=account-menu] [href^='/my-']")).toBeNull();
      expect(el.shadowRoot!.querySelector("dashboard-orders-screen")).toBeNull();
      expect(mySchedule(el)).toBeNull();
      expect(["/orders", "/my-schedule"]).not.toContain(location.pathname);
      expect(location.pathname).toMatch(/^\/invoices(\/|$)/);
      expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
      expect(
        [...sidebarNav(el)!.querySelectorAll("[data-test^=nav-]")]
          .map((item) => item.getAttribute("data-test"))
          .filter((id) => !/^nav-(search|group-)/.test(id!)),
      ).toEqual(["nav-invoices"]);
    },
  );

  it("a session holding only invoice.inspect has no page search in its sidebar", async () => {
    history.replaceState(null, "", "/");
    const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...inspectorMe }) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=nav-invoices]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=nav-search]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=nav-search-empty]")).toBeNull();
  });

  it("a session holding only invoice.inspect reads no alerts, no disk stop and no live updates", async () => {
    history.replaceState(null, "", "/");
    const liveUpdates = { start: vi.fn(), stop: vi.fn() };
    const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...inspectorMe }) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
    expect(api.listAlerts).not.toHaveBeenCalled();
    expect(api.getDiskStop).not.toHaveBeenCalled();
    expect(liveUpdates.start).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("[data-test=alerts-bell]")).toBeNull();
  });

  it("a session holding only invoice.inspect opens its account settings over Invoices, without a PIN", async () => {
    history.replaceState(null, "", "/profile");
    const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...inspectorMe }) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(location.pathname).toBe("/profile");
    const profile = el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen");
    expect(profile).not.toBeNull();
    expect(profile!.tillPin).toBe(false);
    expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
  });

  it("a manager whose live stream ends as inspection-only switches to Invoices, not to sign-in", async () => {
    history.replaceState(null, "", "/");
    const liveData = new LiveData();
    const streams: EventTarget[] = [];
    const signals = createSessionSignals();
    const liveUpdates = new LiveConnection(liveData, {
      open: () => {
        const stream = Object.assign(new EventTarget(), { readyState: 0, close: vi.fn() });
        streams.push(stream);
        return stream;
      },
      onSessionInvalid: (code) => signals.reportError(code),
    });
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({ ...meResponse })
      .mockResolvedValue({ ...inspectorMe, personId: meResponse.personId });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ liveData, getMe }),
      liveUpdates,
    });
    await flush(el);
    await flush(el);
    expect(overview(el)).not.toBeNull();
    expect(streams).toHaveLength(1);
    streams[0]!.dispatchEvent(
      new MessageEvent("session-invalid", {
        data: JSON.stringify({ code: "authorization.inspection_only" }),
      }),
    );
    await flush(el);
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(login(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
    expect(overview(el)).toBeNull();
    expect(location.pathname).toMatch(/^\/invoices(\/|$)/);
  });

  it("a manager holding invoice.inspect beside other permissions keeps the PIN and alerts", async () => {
    history.replaceState(null, "", "/profile");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: [...meResponse.permissions, "invoice.inspect"],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const profile = el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen");
    expect(profile!.tillPin).toBe(true);
    expect(api.listAlerts).toHaveBeenCalled();
    expect(api.getDiskStop).toHaveBeenCalled();
  });

  it("does not show the nav on the login screen", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(navOverview(el)).toBeNull();
    expect(navSales(el)).toBeNull();
    expect(navStaff(el)).toBeNull();
    expect(navProducts(el)).toBeNull();
    expect(navVenueSettings(el)).toBeNull();
  });

  // The nav is chrome, not a screen: logout works the same from the menu screen too.
  it("logout from the menu screen ends the session and returns to login", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    navProducts(el)!.click();
    await flush(el);
    expect(menu(el)).toBeTruthy();

    logoutBtn(el)!.click();
    await flush(el);
    expect(api.logout).toHaveBeenCalledOnce();
    expect(login(el)).toBeTruthy();
    expect(menu(el)).toBeNull();
  });

  it("logout: a FAILED logout still drops to login and never rejects", async () => {
    // A rejected `logout()` must not be an unhandled rejection, and must not strand the operator.
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      logout: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);

    logoutBtn(el)!.click();
    await flush(el);

    expect(api.logout).toHaveBeenCalledOnce();
    expect(login(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
  });
});

type LocalesResponse = {
  locales: { code: string; label: string }[];
  venueDefault: string;
  loginDefault: string;
  venueName: string;
};
type MeResponse = {
  personId: string;
  roleIds: string[];
  locale: string | null;
  venueLocale: string;
  sessionDefault: string;
  venueName: string;
  permissions: string[];
  modules: string[];
};

describe("dashboard-app — per-user locale (Task 10)", () => {
  it("uses the browser-matched login language at a Spanish venue", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      getLocales: vi.fn().mockResolvedValue({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "en-GB",
        venueName: "Test SL",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
    expect(login(el)!.shadowRoot!.querySelector("[data-test=continue]")!.textContent).toContain(
      t("action.continue", "en-GB"),
    );
  });

  it("keeps the authenticated language when a login-language response arrives late", async () => {
    let resolveLocales!: (value: LocalesResponse) => void;
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "es-ES",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          venueName: "Test SL",
          permissions: ["venue.view"],
          modules: [],
        }),
      getLocales: vi.fn(
        () =>
          new Promise<LocalesResponse>((resolve) => {
            resolveLocales = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    emitLoggedIn(login(el)!);
    await flush(el);
    expect(overview(el)).toBeTruthy();
    resolveLocales({
      locales: [],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
      venueName: "Test SL",
    });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
  });

  it("restores the venue language when logout and the language request both fail", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        venueName: "Test SL",
        permissions: ["venue.view"],
        modules: [],
      }),
      logout: vi.fn().mockRejectedValue(new Error("offline")),
      getLocales: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
    logoutBtn(el)!.click();
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(currentLocale()).toBe("es-ES");
  });

  it("preserves an explicit login language choice while the browser default is pending", async () => {
    let resolveLocales!: (value: LocalesResponse) => void;
    const api = stubApi({
      getLocales: vi.fn(
        () =>
          new Promise<LocalesResponse>((resolve) => {
            resolveLocales = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    logoutBtn(el)!.click();
    await flush(el);
    emit(login(el)!, "wt-locale-selected", { code: "es-ES" });
    await flush(el);
    resolveLocales({
      locales: [],
      venueDefault: "es-ES",
      loginDefault: "en-GB",
      venueName: "Test SL",
    });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    expect(api.putLocale).not.toHaveBeenCalled();
  });

  it("restores a known browser default immediately when logout completes", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "es-ES",
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          venueName: "Test SL",
          permissions: ["venue.view"],
          modules: [],
        }),
      getLocales: vi.fn().mockResolvedValue({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "en-GB",
        venueName: "Test SL",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");
    emitLoggedIn(login(el)!);
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    logoutBtn(el)!.click();
    // Let logout finish, but observe the language before the seed's awaited read resumes.
    await Promise.resolve();
    expect(currentLocale()).toBe("en-GB");
    await flush(el);
    expect(login(el)).toBeTruthy();
  });

  it("returns to the browser-matched language after logout", async () => {
    const api = stubApi({
      getLocales: vi.fn().mockResolvedValue({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "en-GB",
        venueName: "Test SL",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    logoutBtn(el)!.click();
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(currentLocale()).toBe("en-GB");
  });

  it("applies the supplied login default in nested controls", async () => {
    // No session, so the boot seed applies getLocales' loginDefault (en-GB, which differs from the
    // es-ES module default so the switch is observable).
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      getLocales: vi.fn().mockResolvedValue({
        locales: [{ code: "en-GB", label: "English" }],
        venueDefault: "en-GB",
        loginDefault: "en-GB",
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(currentLocale()).toBe("en-GB");
    // The email/password field labels live inside the wt-input primitive's own shadow root, so a
    // localised string that renders in the login screen's OWN shadow is the observable proxy: the
    // first-step button's slotted text differs across locales and exercises the login controller's
    // response to the server's language default.
    const submit = login(el)!.shadowRoot!.querySelector("[data-test=continue]")!;
    expect(submit.textContent).toContain(t("action.continue", "en-GB")); // "Continue"
    expect(submit.textContent).not.toContain(t("action.continue", "es-ES")); // not "Continuar"
  });

  it("applies the person's stored locale on a logged-in boot — the seed never clobbers it, and never runs", async () => {
    // A session is found, so the login-language seed is skipped and getLocales is never called: the UI
    // ends on the person's en-GB, never the venue default.
    const getLocales = vi
      .fn()
      .mockResolvedValue({ locales: [], venueDefault: "es-ES", loginDefault: "es-ES" });
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p9",
        roleIds: ["staff"],
        locale: "en-GB",
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["payment.take"],
        modules: [],
      }),
      getLocales,
      background: {
        getLocales: vi.fn().mockResolvedValue({
          locales: [],
          venueDefault: "es-ES",
          loginDefault: "es-ES",
        }),
      },
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(mySchedule(el)).toBeTruthy();
    expect(currentLocale()).toBe("en-GB");
    expect(getLocales).not.toHaveBeenCalled();
    const h1 = mySchedule(el)!.shadowRoot!.querySelector("h1")!;
    expect(h1.textContent).toContain(t("myschedule.title", "en-GB")); // "My schedule"
    expect(h1.textContent).not.toContain(t("myschedule.title", "es-ES")); // not "Mi horario"
  });

  it("falls back to the venue default when the person has no stored locale", async () => {
    // A person with no preference gets the venue UI, because the server's browser match already
    // floored itself at the venue default for a browser asking for a language we do not ship.
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["venue.view"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(currentLocale()).toBe("es-ES");
  });

  it("switches the UI to the person's locale after they log in from the login screen", async () => {
    // No session at boot (seeded to the es-ES venue default), then a manager whose stored locale is
    // en-GB logs in: the post-login re-probe's #applyMe switches the UI to their language.
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.required" })
        .mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: ["venue.view"],
          modules: [],
        }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(currentLocale()).toBe("es-ES");

    emitLoggedIn(login(el)!);
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(currentLocale()).toBe("en-GB");
  });

  it("a locale pick on the login screen switches transiently — setLocale, NOT putLocale (and the chooser renders + bubbles)", async () => {
    // A pre-login pick is transient: switch the UI but write nothing.
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(loginChooser(el)).toBeTruthy(); // the signed-out banner renders the chooser

    emit(loginChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(currentLocale()).toBe("en-GB"); // switched
    expect(api.putLocale).not.toHaveBeenCalled(); // but NOT persisted
  });

  it.each(["password", "setup-passkey"] as const)(
    "keeps the %s attempt when its language changes",
    async (step) => {
      const api = stubApi({
        getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      const screen = login(el)!;
      Object.assign(screen, {
        step,
        email: "typed@example.com",
        password: "current secret",
        secondFactor: "123456",
      });
      await flush(el);
      emit(loginChooser(el)!, "wt-locale-selected", { code: "en-GB" });
      await flush(el);
      expect(login(el)).toBe(screen);
      expect(screen.shadowRoot!.querySelector("h1")!.textContent).toBe(
        t(step === "password" ? "login.password_heading" : "account.offer_passkey", "en-GB"),
      );
      expect(screen.shadowRoot!.querySelector("[data-test=login-context]")?.textContent).toBe(
        "typed@example.com",
      );
      expect(Boolean(screen.shadowRoot!.querySelector("[data-test=change-account]"))).toBe(
        step === "password",
      );
      expect(screen).toMatchObject({
        step,
        password: "current secret",
        secondFactor: "123456",
      });
      expect(api.putLocale).not.toHaveBeenCalled();
    },
  );

  it("renders the chooser in the logged-in shell, and a pick there persists (putLocale) then switches (setLocale)", async () => {
    const putLocale = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ putLocale }),
    });
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(shellChooser(el)).toBeTruthy(); // the logged-in shell renders the chooser
    expect(currentLocale()).toBe("es-ES"); // manager, no stored preference, es-ES venue

    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(putLocale).toHaveBeenCalledWith("en-GB");
    expect(currentLocale()).toBe("en-GB"); // the switch happened AFTER the persist resolved
  });

  it("names the shell's language on the chooser, and the new one once a pick is saved", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    const language = () =>
      shellChooser(el)!.shadowRoot!.querySelector('[part="name"]')!.textContent!.trim();
    await vi.waitFor(() => expect(language()).toBe("Español"));

    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(language()).toBe("English");
  });

  it("a rejected putLocale leaves the language unchanged (the switch is gated behind the durable write)", async () => {
    const putLocale = vi.fn().mockRejectedValue({ code: "locale.unsupported" });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ putLocale }),
    });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");

    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
    await flush(el);
    expect(putLocale).toHaveBeenCalledWith("en-GB");
    expect(currentLocale()).toBe("es-ES"); // unchanged — the failed write never switched the UI
  });

  it("logout replaces a saved preference with the supplied login default", async () => {
    // With no browser match, the server supplies the venue default as loginDefault.
    // Logging out must apply that default instead of retaining the manager's saved English.
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["venue.view"],
        modules: [],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");

    logoutBtn(el)!.click();
    await flush(el);
    expect(login(el)).toBeTruthy();
    expect(currentLocale()).toBe("es-ES"); // reverted to the venue default
  });

  // ── Pending responses must not repaint a detached app ──

  it("does not seed the login default if the app disconnects mid-getLocales", async () => {
    // Detached while the seed's getLocales is pending: the seed must be skipped.
    let resolveLocales!: (v: LocalesResponse) => void;
    const getLocales = vi.fn(() => new Promise<LocalesResponse>((r) => (resolveLocales = r)));
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      getLocales,
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el); // probe rejected → on login; the seed's getLocales is now pending
    expect(currentLocale()).toBe("es-ES"); // module default, not yet seeded
    host.remove(); // torn down before getLocales resolves
    resolveLocales({
      locales: [],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
      venueName: "Deli Test SL",
    });
    await flush(el);
    expect(getLocales).toHaveBeenCalledOnce();
    expect(currentLocale()).toBe("es-ES"); // the seed to en-GB was skipped on the detached app
  });

  it("does not switch the locale if the app disconnects mid-probe (getMe / #applyMe)", async () => {
    // Detached while the probe is pending: #applyMe's setLocale must be skipped.
    let resolveMe!: (v: MeResponse) => void;
    const getMe = vi.fn(() => new Promise<MeResponse>((r) => (resolveMe = r)));
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe }),
    });
    expect(currentLocale()).toBe("es-ES"); // getMe pending → nothing applied or seeded yet
    host.remove(); // torn down before the probe resolves
    resolveMe({
      personId: "p1",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions: ["venue.view"],
      modules: [],
    });
    await flush(el);
    expect(currentLocale()).toBe("es-ES"); // #applyMe's setLocale to en-GB was skipped on the detached app
  });

  it("does not switch the locale if the app disconnects mid-putLocale (persist path)", async () => {
    // The durable write has landed, so a teardown during it skips only the local repaint.
    let resolvePut!: () => void;
    const putLocale = vi.fn(() => new Promise<void>((r) => (resolvePut = r)));
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ putLocale }),
    });
    await flush(el); // logged in as a manager, es-ES
    expect(currentLocale()).toBe("es-ES");

    emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" }); // putLocale now pending
    await el.updateComplete;
    host.remove(); // torn down before putLocale resolves
    resolvePut();
    await flush(el);
    expect(putLocale).toHaveBeenCalledWith("en-GB"); // the durable write still happened
    expect(currentLocale()).toBe("es-ES"); // but the local repaint was skipped on the detached app
  });

  it("does not revert the locale if the app disconnects mid-logout", async () => {
    // Completing logout after teardown must not start a language read or change the shared locale.
    let resolveLogout!: () => void;
    const logout = vi.fn(() => new Promise<void>((r) => (resolveLogout = r)));
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        permissions: ["venue.view"],
        modules: [],
      }),
      logout,
      background: {
        getLocales: vi.fn().mockResolvedValue({
          locales: [],
          venueDefault: "es-ES",
          loginDefault: "es-ES",
        }),
      },
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(currentLocale()).toBe("en-GB");

    logoutBtn(el)!.click(); // logout() now pending
    await el.updateComplete;
    host.remove(); // torn down before logout resolves
    resolveLogout();
    await flush(el);
    expect(currentLocale()).toBe("en-GB"); // the revert to es-ES was skipped on the detached app
    expect(api.getLocales).not.toHaveBeenCalled();
  });
});

describe("dashboard URL navigation", () => {
  it.each([
    ["manager", ["venue.configure"], ["venue-service"], "/prep-stations/view/stations"],
    ["supervisor", ["venue.view"], ["venue-service"], "/overview"],
    ["manager", [], [], "/overview"],
    ["manager", [], [], "/overview", "/seasons"],
  ] as const)(
    "replaces a retired bookmark with a permitted destination (%s, %s)",
    async (role, permissions, modules, destination, bookmark: string = "/printing-rules") => {
      history.replaceState(null, "", "/staff");
      history.pushState(null, "", bookmark);
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: [role],
            permissions: ["venue.view", ...permissions],
            modules,
          }),
        }),
        request: async (path) => {
          if (path === "/management-api/venue-service/routing")
            return {
              stations: [],
              defaultStationId: null,
              stationTimes: [],
              todayEnds: { timeOfDay: "06:00", tomorrow: true },
              clockReadable: true,
              zones: [],
              periods: [],
              categories: [],
              products: [],
              cells: [],
              canMakeDefault: false,
            } as never;
          return [] as never;
        },
      });
      await flush(el);
      await expect.poll(() => location.pathname).toBe(destination);
      expect(push).not.toHaveBeenCalled();
      expect(navItem(el, bookmark.slice(1))).toBeNull();
      expect(el.shadowRoot!.querySelector("dashboard-printing-rules-screen")).toBeNull();
      const back = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await back;
      await flush(el);
      expect(location.pathname).toBe("/staff");
      const forward = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.forward();
      await forward;
      await flush(el);
      await expect.poll(() => location.pathname).toBe(destination);
    },
  );

  it.each(["/prep-stations", "/prep-stations/view/stations", "/prep-stations/view/settings"])(
    "does not offer Prep stations to a venue viewer (%s)",
    async (address) => {
      history.replaceState(null, "", address);
      const reads: string[] = [];
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            personId: "p1",
            roleIds: ["supervisor"],
            locale: "en-GB",
            venueLocale: "en-GB",
            sessionDefault: "en-GB",
            permissions: ["venue.view"],
            modules: ["venue-service"],
            venueName: "Venue",
          }),
        }),
        request: async (path) => {
          reads.push(path);
          return [] as never;
        },
      });
      await flush(el);
      await expect.poll(() => location.pathname).toBe("/overview");
      expect(navItem(el, "prep-stations")).toBeNull();
      expect(navItem(el, "opening-hours")).not.toBeNull();
      expect(navItem(el, "hours")).toBeNull();
      expect(el.shadowRoot!.querySelector("dashboard-prep-stations-screen")).toBeNull();
      expect(
        reads.filter((path) => path.startsWith("/management-api/venue-service/stations")),
      ).toEqual([]);
      expect(reads).not.toContain("/management-api/venue-service/routing");
    },
  );

  it("offers a venue service manager Prep stations with both tabs", async () => {
    history.replaceState(null, "", "/prep-stations");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          permissions: ["venue.configure", "venue.view"],
          modules: ["venue-service"],
          venueName: "Venue",
        }),
      }),
      request: async (path, method, body, options) =>
        path === "/management-api/venue-service/routing"
          ? ({
              stationTimes: [],
              todayEnds: null,
              clockReadable: true,
              zones: [],
              categories: [],
              products: [],
              periods: [],
              cells: [],
              defaultStationId: null,
              stations: [],
              canMakeDefault: false,
            } as never)
          : stubRequest(path, method, body, options),
    });
    await flush(el);
    expect(navItem(el, "prep-stations")).not.toBeNull();
    const screen = el.shadowRoot!.querySelector("dashboard-prep-stations-screen")!;
    await vi.waitFor(() => expect(screen.shadowRoot!.querySelector("wt-tabs")).not.toBeNull());
    const tabs = screen.shadowRoot!.querySelector("wt-tabs")!;
    await tabs.updateComplete;
    expect(
      [...tabs.shadowRoot!.querySelectorAll('[role="tab"]')].map((tab) =>
        tab.getAttribute("data-key"),
      ),
    ).toEqual(["stations", "routing"]);
  });

  /** The dashboard at `path`, whose Prep stations screen loads one active station, Grill. */
  async function mountWithGrill(
    path: string,
    canMakeDefault = false,
    saveStation: () => Promise<void> = async () => {},
    saveCell: () => Promise<void> = async () => {},
  ) {
    history.replaceState(null, "", path);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          permissions: ["venue.configure", "venue.view", "hardware.manage"],
          modules: ["venue-service"],
          venueName: "Venue",
        }),
      }),
      request: async (path, method, body, options) =>
        path === "/management-api/venue-service/routing"
          ? ({
              stationTimes: [],
              todayEnds: null,
              clockReadable: true,
              zones: [],
              periods: [],
              categories: [{ id: "drinks", name: "Drinks", parentId: null }],
              products: [],
              cells: [],
              defaultStationId: "grill",
              stations: [{ id: "grill", name: "Grill", active: true, colour: "red" }],
              canMakeDefault,
            } as never)
          : path === "/management-api/stations"
            ? ([
                {
                  id: "grill",
                  name: "Grill",
                  active: true,
                  colour: "red",
                  isDefault: true,
                  warmAfterMinutes: 5,
                  overdueAfterMinutes: 10,
                  forgottenAfterMinutes: 15,
                  readyWarningAfterMinutes: 3,
                  showsRestOfOrder: false,
                  printMovedSlips: true,
                  ticketGrouping: "combined",
                  printHeldWork: false,
                  waitsForPass: false,
                  bumpMode: "line",
                  changesAfterSending: "held-or-waiting",
                  whenClosedSendsTo: null,
                },
              ] as never)
            : path === "/management-api/stations/grill" && method === "PATCH"
              ? ((await saveStation()) as never)
              : path === "/management-api/venue-service/routing/cell" && method === "PUT"
                ? ((await saveCell()) as never)
                : stubRequest(path, method, body, options),
    });
    await flush(el);
    return el;
  }
  const grillEditor = (el: DashboardApp) =>
    el
      .shadowRoot!.querySelector("dashboard-prep-stations-screen")
      ?.shadowRoot!.querySelector<HTMLElement & { station?: { id: string } }>(
        "prep-station-editor",
      ) ?? null;

  it.each([true, false])(
    "opens the default route link after load when editing is allowed (%s)",
    async (allowed) => {
      const path = "/prep-stations/view/routing/cell/default";
      const el = await mountWithGrill(path, allowed);
      const grid = el
        .shadowRoot!.querySelector("dashboard-prep-stations-screen")
        ?.shadowRoot!.querySelector("venue-routing-grid");
      const editor = () => grid?.shadowRoot?.querySelector("routing-cell-editor");
      await expect
        .poll(() => location.pathname)
        .toBe(allowed ? path : "/prep-stations/view/routing");
      expect(grid?.model?.defaultStationId).toBe("grill");
      if (allowed)
        await expect
          .poll(() => editor()?.cell?.address)
          .toEqual({ row: { kind: "all" }, zoneId: null });
      else {
        expect(editor()).toBeNull();
        await expect
          .poll(() => grid?.querySelector("wt-banner")?.message)
          .toBe("You don't have permission to do that.");
      }
    },
  );

  const drinksCell = "/prep-stations/view/routing/cell/c%3Adrinks%7Cevery";
  const routingGrid = (el: DashboardApp) =>
    el
      .shadowRoot!.querySelector("dashboard-prep-stations-screen")
      ?.shadowRoot!.querySelector("venue-routing-grid");
  const cellEditor = (el: DashboardApp) =>
    routingGrid(el)?.shadowRoot?.querySelector("routing-cell-editor") ?? null;
  async function saveDrinksCell(el: DashboardApp) {
    const inEditor = (selector: string) =>
      cellEditor(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
    inEditor("wt-combobox[name=target]").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "no_preparation" } }),
    );
    await flush(el);
    await userEvent.click(inEditor('[data-test="save-cell"]'));
  }

  it.each(["succeeds", "is refused"] as const)(
    "Back waits when a routing cell's Save %s, then takes one history step",
    async (outcome) => {
      const written = deferred<void>();
      const save = vi.fn(() => written.promise);
      const el = await mountWithGrill("/prep-stations/view/stations", true, undefined, save);
      const guard = navigationGuardFor(window)!;
      await guard.write(new URL("/prep-stations/view/routing", location.href));
      const link = () =>
        routingGrid(el)?.shadowRoot?.querySelector<HTMLElement>('td[data-row="c:drinks"] .cell');
      await expect.poll(link).toBeTruthy();
      await userEvent.click(link()!);
      await expect.poll(() => location.pathname).toBe(drinksCell);
      await saveDrinksCell(el);
      await expect.poll(() => save.mock.calls.length).toBe(1);

      const back = history.back.bind(history);
      const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
      onTestFinished(() => {
        extraBack.mockRestore();
        written.resolve();
      });
      back();
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => guard.hasPendingNavigation).toBe(true);
      await expect.poll(() => location.pathname).toBe(drinksCell);
      await flush(el);
      expect(question.open).toBe(false);
      if (outcome === "succeeds") written.resolve();
      else {
        written.reject(new Error("Cell write failed"));
        await expect.poll(() => question.open).toBe(true);
        expect(cellEditor(el)).not.toBeNull();
        question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
      }
      await expect.poll(() => location.pathname).toBe("/prep-stations/view/routing");
      await expect.poll(() => cellEditor(el)).toBeNull();
      expect(question.open).toBe(false);
      expect(extraBack).not.toHaveBeenCalled();
    },
  );

  it("Save from a pasted routing cell address clears it without the leave question", async () => {
    const el = await mountWithGrill(drinksCell);
    await expect.poll(() => cellEditor(el)).not.toBeNull();
    await saveDrinksCell(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => location.pathname).toBe("/prep-stations/view/routing");
    await expect.poll(() => cellEditor(el)).toBeNull();
    expect(question.open).toBe(false);
    expect(navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
  });

  it("a link from one routing cell to another opens the second and keeps its address", async () => {
    const el = await mountWithGrill(drinksCell, true);
    await expect.poll(() => cellEditor(el)).not.toBeNull();
    const next = "/prep-stations/view/routing/cell/default";
    await navigationGuardFor(window)!.write(new URL(next, location.href));
    await expect.poll(() => cellEditor(el)?.cell?.address.row).toEqual({ kind: "all" });
    await flush(el);
    expect(location.pathname).toBe(next);
  });

  it("leaving Prep stations from a routing cell's address does not bring the cell back", async () => {
    const el = await mountWithGrill(drinksCell);
    await expect.poll(() => cellEditor(el)).not.toBeNull();
    const guard = navigationGuardFor(window)!;
    await guard.write(new URL("/printers", location.href));
    await expect.poll(() => routingGrid(el)).toBeUndefined();
    expect(location.pathname).toBe("/printers");
    await guard.write(new URL("/prep-stations/view/routing", location.href));
    await expect.poll(() => routingGrid(el)?.shadowRoot?.querySelector(".cell")).toBeTruthy();
    expect(cellEditor(el)).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/routing");
  });

  it("an address naming a station opens that station's editor and keeps it in the address", async () => {
    const el = await mountWithGrill("/printers");
    void navigationGuardFor(window)!.write(
      new URL("/prep-stations/view/stations/station/grill", location.href),
    );
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    expect(location.pathname).toBe("/prep-stations/view/stations/station/grill");
  });

  it("Back from an address naming a station closes the editor it opened", async () => {
    const el = await mountWithGrill("/prep-stations/view/stations");
    void navigationGuardFor(window)!.write(
      new URL("/prep-stations/view/stations/station/grill", location.href),
    );
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    history.back();
    await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
    await expect.poll(() => grillEditor(el)).toBeNull();
  });

  const grillRow = (el: DashboardApp) =>
    el
      .shadowRoot!.querySelector("dashboard-prep-stations-screen")
      ?.shadowRoot?.querySelector("prep-station-table")
      ?.shadowRoot?.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLElement>('[data-row-key="grill"] .row-activate');

  it("Back from a station row asks before closing a changed editor and Forward reopens it", async () => {
    const el = await mountWithGrill("/prep-stations/view/stations");
    await userEvent.click(grillRow(el)!);
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    expect(location.pathname).toBe("/prep-stations/view/stations/station/grill");
    const nameField = () =>
      grillEditor(el)!.shadowRoot!.querySelector<WtInput>("wt-input[name=stationName]")!;
    nameField().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Hot grill" } }));
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    for (const decision of ["keep", "discard"] as const) {
      history.back();
      await expect.poll(() => question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${decision}"]`)!.click();
      await expect.poll(() => question.open).toBe(false);
      await flush(el);
      if (decision === "keep") {
        await expect
          .poll(() => location.pathname)
          .toBe("/prep-stations/view/stations/station/grill");
        expect(nameField().value).toBe("Hot grill");
      }
    }
    await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
    await expect.poll(() => grillEditor(el)).toBeNull();
    history.forward();
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    expect(nameField().value).toBe("Grill");
  });

  it.each(["cancel", "save"] as const)(
    "%s from a station row returns to the list and Back takes the preceding step",
    async (action) => {
      const el = await mountWithGrill("/prep-stations/view/routing");
      await navigationGuardFor(window)!.write(
        new URL("/prep-stations/view/stations", location.href),
      );
      await expect.poll(() => grillRow(el)).toBeTruthy();
      // A scripted activation leaves focus off the opener until the editor returns it.
      grillRow(el)!.click();
      await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
      expect(location.pathname).toBe("/prep-stations/view/stations/station/grill");
      if (action === "save") {
        grillEditor(el)!
          .shadowRoot!.querySelector("wt-input[name=stationName]")!
          .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Hot grill" } }));
        await flush(el);
      }
      await userEvent.click(
        grillEditor(el)!.shadowRoot!.querySelector<HTMLElement>(
          `[data-test="${action}-station-edit"]`,
        )!,
      );
      await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
      await expect.poll(() => grillEditor(el)).toBeNull();
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      expect(question.open).toBe(false);
      if (action === "cancel") {
        await expect
          .poll(
            () =>
              grillRow(el)?.getRootNode() instanceof ShadowRoot &&
              (grillRow(el)!.getRootNode() as ShadowRoot).activeElement,
          )
          .toBe(grillRow(el));
      }
      history.back();
      await expect.poll(() => location.pathname).toBe("/prep-stations/view/routing");
    },
  );

  it("Cancel from Edit focuses the visible station menu trigger", async () => {
    const el = await mountWithGrill("/prep-stations/view/stations");
    const row = grillRow(el)!.closest("tr")!;
    const menu = row.querySelector("wt-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector("button[part=trigger]")!;
    await userEvent.click(trigger);
    el.shadowRoot!.querySelector("dashboard-prep-stations-screen")!
      .shadowRoot!.querySelector<HTMLElement>('[data-test="new-station"]')!
      .focus();
    menu.querySelector<HTMLElement>('a[data-test="edit-grill"]')!.click();
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    await userEvent.click(
      grillEditor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel-station-edit"]')!,
    );
    await expect.poll(() => grillEditor(el)).toBeNull();
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  });

  it.each(["succeeds", "is refused"] as const)(
    "Back waits when station Save %s, then takes one history step",
    async (outcome) => {
      const written = deferred<void>();
      const save = vi.fn(() => written.promise);
      const el = await mountWithGrill("/prep-stations/view/routing", false, save);
      const guard = navigationGuardFor(window)!;
      await guard.write(new URL("/prep-stations/view/stations", location.href));
      await expect.poll(() => grillRow(el)).toBeTruthy();
      await userEvent.click(grillRow(el)!);
      await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
      const name = () =>
        grillEditor(el)!.shadowRoot!.querySelector<WtInput>("wt-input[name=stationName]")!;
      name().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Hot grill" } }));
      await flush(el);
      await userEvent.click(
        grillEditor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-test="save-station-edit"]')!,
      );
      await expect.poll(() => save.mock.calls.length).toBe(1);

      const back = history.back.bind(history);
      const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
      onTestFinished(() => {
        extraBack.mockRestore();
        written.resolve();
      });
      back();
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => guard.hasPendingNavigation).toBe(true);
      await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations/station/grill");
      await flush(el);
      expect(question.open).toBe(false);
      if (outcome === "succeeds") written.resolve();
      else {
        written.reject(new Error("Station write failed"));
        await expect.poll(() => question.open).toBe(true);
        expect(name().value).toBe("Hot grill");
        question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
      }
      await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
      await expect.poll(() => grillEditor(el)).toBeNull();
      expect(extraBack).not.toHaveBeenCalled();
    },
  );

  it("Save from a pasted station address leaves the list ready to open a row again", async () => {
    const el = await mountWithGrill("/prep-stations/view/stations/station/grill");
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    grillEditor(el)!
      .shadowRoot!.querySelector("wt-input[name=stationName]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Hot grill" } }));
    await flush(el);
    await userEvent.click(
      grillEditor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-test="save-station-edit"]')!,
    );
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
    await expect.poll(() => grillEditor(el)).toBeNull();
    expect(question.open).toBe(false);
    expect(navigationGuardFor(window)!.hasPendingNavigation).toBe(false);
    await userEvent.click(grillRow(el)!);
    await expect.poll(() => grillEditor(el)?.station?.id).toBe("grill");
    expect(location.pathname).toBe("/prep-stations/view/stations/station/grill");
  });

  it("an old tester link opens the Routing tab", async () => {
    history.replaceState(null, "", "/prep-stations/view/routing/test/lager?dev=1#saved");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          permissions: ["venue.configure", "venue.view"],
          modules: ["venue-service"],
          venueName: "Venue",
        }),
      }),
      request: async (path, method, body, options) =>
        path === "/management-api/venue-service/routing"
          ? ({
              stationTimes: [],
              todayEnds: null,
              clockReadable: true,
              zones: [],
              periods: [],
              categories: [],
              products: [],
              cells: [],
              defaultStationId: null,
              stations: [],
              canMakeDefault: false,
            } as never)
          : stubRequest(path, method, body, options),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-prep-stations-screen")!;
    await vi.waitFor(() => expect(screen.shadowRoot!.querySelector("wt-tabs")).not.toBeNull());
    const tabs = screen.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-tabs")!;
    expect(tabs.value).toBe("routing");
    expect(screen.shadowRoot!.querySelector('[data-test="route-tester"]')).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/routing");
    expect(location.search).toBe("?dev=1");
    expect(location.hash).toBe("#saved");
    expect(push).not.toHaveBeenCalled();
  });
  it.each([
    { modules: ["venue-service"], permissions: [] },
    { modules: [], permissions: ["venue.configure", "venue.view"] },
  ])(
    "denies a saved venue tab unless both module and permission are present: %j",
    async ({ modules, permissions }) => {
      const url = new URL(location.href);
      url.pathname = "/venue-operations/view/zones";
      history.replaceState(null, "", url);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            personId: "p1",
            roleIds: ["manager"],
            locale: "en",
            venueLocale: "en",
            sessionDefault: "en",
            modules,
            permissions,
          }),
        }),
        request: stubRequest,
      });
      await flush(el);
      expect(navItem(el, "venue-operations")).toBeNull();
      expect(el.shadowRoot!.querySelector("dashboard-venue-operations-screen")).toBeNull();
      expect(permissions.length ? overview(el) : mySchedule(el)).toBeTruthy();
      expect(location.pathname).toBe(permissions.length ? "/overview" : "/my-schedule");
    },
  );

  it("restores a saved venue link through refresh and Back from another section", async () => {
    const url = new URL(location.href);
    url.pathname = "/venue-operations/view/zones";
    url.searchParams.set("dev", "1");
    history.replaceState(null, "", url);
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        permissions: ["venue.configure", "venue.view"],
        modules: ["venue-service"],
        venueName: "Venue",
      }),
    });
    const request: DashboardRequest = async (path) =>
      (path === "/management-api/venue-service"
        ? {
            departments: [],
            zones: [],
            routes: [],
            hours: [],
            readiness: [],
            floorZones: [],
            salePolicies: { departments: [], zones: [] },
            needsClearingDepartmentIds: [],
            lateSendManagerDepartmentIds: [],
            warningMinutesByDepartment: {},
            estimatedMarginByDepartment: {},
          }
        : []) as never;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
    await flush(el);
    expect(location.pathname).toBe("/venue-operations");
    await expect
      .poll(() =>
        Boolean(
          el
            .shadowRoot!.querySelector("dashboard-venue-operations-screen")
            ?.shadowRoot?.querySelector("venue-departments-shell")
            ?.shadowRoot?.querySelector("departments-list"),
        ),
      )
      .toBe(true);
    expect(location.pathname).toBe("/venue-operations");
    el.remove();
    const { el: refreshed } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
    await flush(refreshed);
    await expect
      .poll(() =>
        Boolean(
          refreshed
            .shadowRoot!.querySelector("dashboard-venue-operations-screen")
            ?.shadowRoot?.querySelector("venue-departments-shell")
            ?.shadowRoot?.querySelector("departments-list"),
        ),
      )
      .toBe(true);
    expect(location.pathname).toBe("/venue-operations");
    expect(location.search).toBe(url.search);
    navItem(refreshed, "staff")!.click();
    await flush(refreshed);
    expect(location.pathname).toBe("/staff");
    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await flush(refreshed);
    await expect
      .poll(() =>
        Boolean(
          refreshed
            .shadowRoot!.querySelector("dashboard-venue-operations-screen")
            ?.shadowRoot?.querySelector("venue-departments-shell")
            ?.shadowRoot?.querySelector("departments-list"),
        ),
      )
      .toBe(true);
    expect(location.pathname).toBe("/venue-operations");
    expect(location.search).toBe(url.search);
  });

  it("opens the emailed Sales day after an expired session is replaced", async () => {
    const path = "/sales/daily-report/2026-10-12";
    history.replaceState(null, "", path);
    const getMe = vi.fn().mockRejectedValue({ code: "management_session.expired" });
    const getDailyClose = vi.fn().mockRejectedValue({ code: "report.failed" });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe, getDailyClose }),
    });
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(location.pathname).toBe(path);
    expect(getDailyClose).not.toHaveBeenCalled();
    getMe.mockResolvedValue({ ...meResponse, permissions: ["venue.view", "report.view"] });
    emitLoggedIn(login(el)!);
    await flush(el);
    await expect.poll(() => getDailyClose.mock.calls).toEqual([["2026-10-12"]]);
    expect(location.pathname).toBe(path);
  });

  it.each([
    [["venue.configure"], false],
    [["hardware.manage"], false],
    [["venue.configure", "hardware.manage"], true],
  ] as const)(
    "offers the tip choice from Sales only with editable Payments (%j)",
    async (rights, allowed) => {
      history.replaceState(null, "", "/sales");
      const getMe = vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: ["venue.view", "report.view", "report.export", ...rights],
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
      await flush(el);
      expect(sales(el)?.canConfigureTips).toBe(allowed);
    },
  );

  it("opens ordinary Sales from an emailed report and restores the report on Back", async () => {
    const path = "/sales/daily-report/2026-10-12";
    history.replaceState(null, "", path);
    const getMe = vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: ["venue.view", "report.view"],
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    const sales = () => el.shadowRoot!.querySelector("dashboard-sales-screen");
    const download = () => sales()?.shadowRoot?.querySelector("[data-test=export-daily-report]");
    expect(location.pathname).toBe(path);
    expect(download()).toBeTruthy();
    const push = vi.spyOn(history, "pushState");
    try {
      navSales(el)!.click();
      await expect.poll(() => location.pathname).toBe("/sales");
      expect(
        push.mock.calls.map(([, , url]) => new URL(String(url), location.origin).pathname),
      ).toEqual(["/sales"]);
      await expect.poll(() => sales()?.reportDay).toBeNull();
      expect(download()).toBeNull();
      history.back();
      await expect.poll(() => location.pathname).toBe(path);
      await expect.poll(() => sales()?.reportDay).toBe("2026-10-12");
      expect(download()).toBeTruthy();
    } finally {
      push.mockRestore();
    }
  });

  it("does not offer a file for an impossible date in a Sales email link", async () => {
    history.replaceState(null, "", "/sales/daily-report/2026-02-30");
    const getMe = vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: ["venue.view", "report.view"],
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-sales-screen")).not.toBeNull();
    expect(location.pathname).toBe("/sales");
  });

  it("opens a saved venue link after signing in to a protected destination", async () => {
    const url = new URL(location.href);
    url.pathname = "/venue-operations/view/zones";
    url.searchParams.set("dev", "1");
    history.replaceState(null, "", url);
    const getMe = vi.fn().mockRejectedValue({ code: "management_session.required" });
    const request: DashboardRequest = async (path) =>
      (path === "/management-api/venue-service"
        ? {
            departments: [],
            zones: [],
            routes: [],
            hours: [],
            readiness: [],
            floorZones: [],
            salePolicies: { departments: [], zones: [] },
            needsClearingDepartmentIds: [],
            lateSendManagerDepartmentIds: [],
            warningMinutesByDepartment: {},
            estimatedMarginByDepartment: {},
          }
        : []) as never;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe }),
      request,
    });
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(location.pathname).toBe("/venue-operations/view/zones");
    getMe.mockResolvedValue({
      personId: "p1",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      permissions: ["venue.configure", "venue.view"],
      modules: ["venue-service"],
      venueName: "Venue",
    });
    emitLoggedIn(login(el)!);
    await flush(el);
    expect(location.pathname).toBe("/venue-operations");
    await expect
      .poll(() =>
        Boolean(
          el
            .shadowRoot!.querySelector("dashboard-venue-operations-screen")
            ?.shadowRoot?.querySelector("venue-departments-shell")
            ?.shadowRoot?.querySelector("departments-list"),
        ),
      )
      .toBe(true);
    expect(location.pathname).toBe("/venue-operations");
    expect(location.search).toBe(url.search);
  });

  it("restores the requested section after a session probe and after refresh", async () => {
    const url = new URL(location.href);
    url.pathname = "/staff";
    url.searchParams.set("dev", "1");
    history.replaceState(null, "", url);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    el.remove();
    const { el: refreshed } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(refreshed);
    expect(refreshed.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    expect(new URL(location.href).searchParams.get("dev")).toBe("1");
  });

  it("records navigation once and follows real Back and Forward", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-staff"]')!.click();
    await flush(el);
    expect(location.pathname).toBe("/staff");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-staff"]')!.click();
    await flush(el);
    expect(push).not.toHaveBeenCalled();
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-products"]')!.click();
    await flush(el);
    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    const forward = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.forward();
    await forward;
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-products-screen")).not.toBeNull();
  });

  it.each([
    ["manager", "missing", "overview"],
    ["supervisor", "diagnostics", "overview"],
    ["staff", "staff", "my-schedule"],
    ["supervisor", "box-status", "overview"],
  ])("validates a %s session's requested %s section", async (role, requested, expected) => {
    const url = new URL(location.href);
    url.pathname = `/${requested}`;
    history.replaceState(null, "", url);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          personId: "p1",
          roleIds: [role],
          locale: null,
          venueLocale: "es-ES",
          sessionDefault: "es-ES",
          permissions: role === "staff" ? [] : ["venue.view"],
          modules: [],
        }),
      }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector(`dashboard-${expected}-screen`)).not.toBeNull();
    expect(location.pathname).toBe(`/${expected}`);
  });

  it("keeps a protected destination behind login and ignores history after logout", async () => {
    const url = new URL(location.href);
    url.pathname = "/staff";
    history.replaceState(null, "", url);
    const getMe = vi.fn().mockRejectedValue({ code: "management_session.required" });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    expect(login(el)).not.toBeNull();
    getMe.mockResolvedValue({
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      permissions: ["venue.view"],
      modules: [],
    });
    login(el)!.dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="logout"]')!.click();
    await flush(el);
    history.replaceState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(login(el)).not.toBeNull();
  });

  it("keeps a protected destination behind login when the real client reports the signed-out probe", async () => {
    history.replaceState(null, "", "/staff");
    const signals = createSessionSignals();
    const refusal = (code: string, status: number) =>
      new Response(JSON.stringify({ error: { code } }), { status });
    const api = new DashboardApi(
      "",
      async (path) =>
        String(path).endsWith("/session/me")
          ? refusal("management_session.required", 401)
          : refusal("connection.failed", 503),
      signals.reportError,
      signals.reportActivity,
    );
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await expect.poll(() => login(el)).not.toBeNull();
    await flush(el);
    expect(location.pathname).toBe("/staff");
  });
});

/**
 * Mounts the app the way the real page does: inside `#app`, under `index.html`'s own page style, so a
 * layout test sees the body padding and sizing the browser applies.
 */
async function mountInRealPage(
  api: DashboardApi,
  width: number,
  height: number,
  request?: DashboardRequest,
): Promise<{ el: DashboardApp; unmount: () => Promise<void> }> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  const style = document.createElement("style");
  style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
  document.head.append(style);
  const app = document.createElement("div");
  app.id = "app";
  applyTokens(document.documentElement);
  document.body.append(app);
  await page.viewport(width, height);
  const el = document.createElement("dashboard-app") as DashboardApp;
  el.api = api;
  if (request) el.request = request;
  app.append(el);
  await flush(el);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  return {
    el,
    unmount: async () => {
      app.remove();
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
      document.scrollingElement!.scrollTop = 0;
      await page.viewport(before.width, before.height);
    },
  };
}

it("keeps a page gutter around the Image library in the phone dashboard", async () => {
  history.replaceState(null, "", "/images");
  const image = {
    id: "bread",
    filename: "bread.jpg",
    sourceFilename: "bread.jpg",
    originalFilename: "bread.jpg",
    names: { es: "Pan" },
    createdAt: "2026-11-28T12:00:00Z",
    updatedAt: "2026-11-28T12:00:00Z",
    framing: { x: 5000, y: 5000, zoom: 100 },
    revision: 1,
    usageCount: 1,
    width: 1200,
    height: 900,
  };
  const request: DashboardRequest = async (url, method, body, options) =>
    url.startsWith("/management-api/images?")
      ? ({ images: [image], total: 1, unusedTotal: 0 } as never)
      : stubRequest(url, method, body, options);
  const { el, unmount } = await mountInRealPage(
    stubApi({ getMe: async () => ({ ...meResponse, modules: ["media"] }) }),
    390,
    844,
    request,
  );
  try {
    const library = () => el.shadowRoot!.querySelector("dashboard-image-library")?.shadowRoot;
    await expect.poll(() => library()?.querySelector("article")).toBeTruthy();
    expect(window.innerWidth).toBe(390);
    const gutter = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-4"));
    expect(gutter).toBe(16);
    for (const selector of ["h1", ".filters", ".grid"]) {
      const box = library()!.querySelector(selector)!.getBoundingClientRect();
      expect(box.left, selector).toBe(gutter);
      expect(window.innerWidth - box.right, selector).toBe(gutter);
    }
  } finally {
    await unmount();
  }
});

it("keeps an overflowing read-only Overview accessible and scrollable by keyboard", async () => {
  history.replaceState(null, "", "/");
  const { el, unmount } = await mountInRealPage(
    stubApi({
      getSalesOverview: async () => ({
        businessDay: "2026-11-09",
        takings: { tenderTotal: "80.00", tipTotal: "0.00", grossTotal: "80.00" },
        departmentTakings: [],
        closureSummary: {
          billsClosed: { count: 40, total: "80.00" },
          deferredPayments: "0.00",
          received: "80.00",
        },
        counts: { sales: 40, corrections: 0, voids: 0 },
        openTables: { open: 0, total: 10 },
        topSellers: Array.from({ length: 40 }, (_, i) => ({
          name: `Dish ${i + 1}`,
          quantity: "1.000",
          total: "2.00",
          variants: [],
        })),
      }),
    }),
    375,
    667,
  );
  try {
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    await expect.poll(() => main.scrollHeight).toBeGreaterThan(main.clientHeight);
    await expectNoA11yViolations(el);
    main.focus();
    expect(el.shadowRoot!.activeElement).toBe(main);
    await userEvent.keyboard("{PageDown}");
    await expect.poll(() => main.scrollTop).toBeGreaterThan(0);
  } finally {
    await unmount();
  }
});

const bannerTrigger = (host: Element) =>
  host
    .shadowRoot!.querySelector("[data-test=brand-banner] wt-language-chooser")!
    .shadowRoot!.querySelector("[data-test=lang-trigger]")!
    .getBoundingClientRect();

it.each([
  [1280, 844],
  [390, 844],
])(
  "fits the signed-in page in a %ix%i window, account menu and all, and scrolls long content inside the column",
  async (width, height) => {
    const { el, unmount } = await mountInRealPage(
      stubApi({
        listStaff: vi.fn().mockResolvedValue(
          Array.from({ length: 30 }, (_, i) => ({
            ...people[0]!,
            personId: `p${i}`,
            displayName: `Person ${i}`,
          })),
        ),
      }),
      width,
      height,
    );
    try {
      if (width < 768) {
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
        await flush(el);
      }
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="nav-staff"]')!.click();
      await flush(el);
      const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
      main.scrollTo(0, main.scrollHeight);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(
        el.shadowRoot!.querySelector("[data-test=account-menu]")!.getBoundingClientRect().bottom,
      ).toBeLessThanOrEqual(window.innerHeight);
      expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
      expect(document.scrollingElement!.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
    } finally {
      await unmount();
    }
  },
);

it("keeps the phone drawer within the window inside the real page", async () => {
  const { el, unmount } = await mountInRealPage(stubApi(), 390, 844);
  try {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await flush(el);
    const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!.getBoundingClientRect();
    expect(sidebar.top).toBeGreaterThanOrEqual(
      el.shadowRoot!.querySelector("[data-test=brand-banner]")!.getBoundingClientRect().bottom - 1,
    );
    expect(sidebar.bottom).toBeLessThanOrEqual(window.innerHeight);
  } finally {
    await unmount();
  }
});

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

it("keeps Venue settings within the window at desktop width, in view and edit mode, and scrolls to its last panel", async () => {
  history.replaceState(null, "", "/venue-settings/view/venue");
  const { el, unmount } = await mountInRealPage(
    stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: ["venue.view", "venue.configure", "person.manage"],
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
    }),
    1280,
    600,
  );
  try {
    const panels = () =>
      venueSettings(el)!.shadowRoot!.querySelector<HTMLElement>(
        '[data-test="venue-settings-venue"]',
      )!;
    await expect.poll(() => panels()?.children.length).toBe(3);
    expect([...panels().children].map((panel) => panel.localName)).toEqual([
      "dashboard-venue-details-panel",
      "dashboard-venue-defaults-panel",
      "dashboard-venue-privacy-panel",
    ]);
    const details = panels().querySelector("dashboard-venue-details-panel")!;
    await expect
      .poll(() => details.shadowRoot!.querySelector<HTMLElement>('[data-test="edit"]'))
      .not.toBeNull();
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    const reachesFoot = async () => {
      await nextFrame();
      expect(document.scrollingElement!.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
      main.scrollTo(0, main.scrollHeight);
      await nextFrame();
      const last = panels().lastElementChild!.getBoundingClientRect();
      expect(last.bottom).toBeLessThanOrEqual(main.getBoundingClientRect().bottom + 1);
    };
    await reachesFoot();
    details.shadowRoot!.querySelector<HTMLElement>('[data-test="edit"]')!.click();
    await expect.poll(() => details.shadowRoot!.querySelector('[data-test="save"]')).not.toBeNull();
    await reachesFoot();
  } finally {
    await unmount();
  }
});

it("keeps a hinted field below the fold from growing the page past the window at desktop width", async () => {
  const { el, unmount } = await mountInRealPage(stubApi(), 1280, 600);
  try {
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    const spacer = document.createElement("div");
    spacer.style.blockSize = "2000px";
    spacer.style.flex = "none";
    const field = document.createElement("wt-input");
    field.setAttribute("label", "Probe");
    field.setAttribute("name", "probe");
    field.setAttribute("hint", "A hint is drawn visually hidden");
    main.append(spacer, field);
    await (field as WtInput).updateComplete;
    await nextFrame();
    expect(field.shadowRoot!.querySelector("[data-hint]")).not.toBeNull();
    expect(main.scrollHeight).toBeGreaterThan(2000);
    expect(document.scrollingElement!.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
  } finally {
    await unmount();
  }
});

/** Presses Tab `presses` times from the top of the page and reports whether focus ever landed in the sidebar. */
async function tabReachesSidebar(el: DashboardApp, presses: number): Promise<boolean> {
  const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
  (document.activeElement as HTMLElement | null)?.blur();
  for (let i = 0; i < presses; i++) {
    await userEvent.tab();
    let focused: Element | null = document.activeElement;
    while (focused?.shadowRoot?.activeElement) {
      if (sidebar.contains(focused)) return true;
      focused = focused.shadowRoot.activeElement;
    }
    if (focused && sidebar.contains(focused)) return true;
  }
  return false;
}

/**
 * The part of the sidebar the window shows, as the browser's own intersection observer reports it:
 * that clips by every scrolling or clipping ancestor, where the sidebar's own box does not, and an
 * inert sidebar is still observed, where hit-testing skips it.
 */
async function sidebarInWindow(el: DashboardApp): Promise<DOMRectReadOnly> {
  const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
  return new Promise((resolve) => {
    const observer = new IntersectionObserver((entries) => {
      observer.disconnect();
      resolve(entries.at(-1)!.intersectionRect);
    });
    observer.observe(sidebar);
  });
}

it("shows no part of the closed phone drawer inside the real page, and all of the open one", async () => {
  const { el, unmount } = await mountInRealPage(stubApi(), 390, 844);
  try {
    const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
    expect(sidebar.hasAttribute("inert")).toBe(true);
    expect((await sidebarInWindow(el)).width).toBeLessThan(1);
    expect(await tabReachesSidebar(el, 30)).toBe(false);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await flush(el);
    await vi.waitFor(async () => {
      const box = sidebar.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      expect((await sidebarInWindow(el)).width).toBeCloseTo(box.width, 0);
    });
    expect(await tabReachesSidebar(el, 30)).toBe(true);

    el.shadowRoot!.querySelector<HTMLElement>(".scrim")!.click();
    await flush(el);
    await vi.waitFor(async () => expect((await sidebarInWindow(el)).width).toBeLessThan(1));
  } finally {
    await unmount();
  }
});

it("keeps the desktop sidebar in the page beside the content", async () => {
  const { el, unmount } = await mountInRealPage(stubApi(), 1280, 844);
  try {
    const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
    const box = sidebar.getBoundingClientRect();
    expect(sidebar.hasAttribute("inert")).toBe(false);
    expect(box.left).toBe(el.shadowRoot!.querySelector(".layout")!.getBoundingClientRect().left);
    expect(box.right).toBeLessThanOrEqual(
      el.shadowRoot!.querySelector(".main")!.getBoundingClientRect().left,
    );
    expect((await sidebarInWindow(el)).width).toBeCloseTo(box.width, 0);
  } finally {
    await unmount();
  }
});

describe("the floor plan editor inside the real page", () => {
  const floorPlanApi = (locale: string, overrides: Record<string, unknown> = {}) =>
    stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        locale,
        permissions: ["venue.configure", "venue.view"],
      }),
      getFloorPlan: vi.fn().mockResolvedValue({
        zoneId: "z1",
        setId: "s1",
        setName: "Standard",
        revision: 3,
        savedAt: "2026-10-01T10:00:00.000Z",
        tables: [
          {
            id: "m1",
            liveTableId: "l1",
            label: "T1",
            seats: 4,
            fixed: false,
            placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
            partIds: [],
          },
          {
            id: "m2",
            liveTableId: "l2",
            label: "T2",
            seats: 2,
            fixed: true,
            placement: null,
            partIds: [],
          },
        ],
      }),
      listZones: vi
        .fn()
        .mockResolvedValue([{ id: "z1", name: "Terrace", displayOrder: 0, active: true }]),
      listTables: vi.fn().mockResolvedValue([]),
      ...overrides,
    });

  const openEditor = async (
    locale: string,
    width: number,
    overrides: Record<string, unknown> = {},
  ) => {
    history.replaceState(null, "", "/floor-plan/set/s1/zone/z1");
    const mounted = await mountInRealPage(floorPlanApi(locale, overrides), width, 844);
    const editor = mounted.el.shadowRoot!.querySelector<HTMLElement>(
      "dashboard-floor-plan-editor",
    )!;
    await expect.poll(() => editor.shadowRoot?.querySelector("[data-action=save]")).not.toBeNull();
    return { ...mounted, editor };
  };

  const dialogBox = (editor: HTMLElement) =>
    editor
      .shadowRoot!.querySelector("wt-modal")!
      .shadowRoot!.querySelector("dialog")!
      .getBoundingClientRect();

  it("covers the banner and the sidebar with the editor", async () => {
    const { el, editor, unmount } = await openEditor("en-GB", 1280);
    try {
      for (const selector of ["[data-test=brand-banner]", ".sidebar"]) {
        const box = el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
        await expect
          .poll(() =>
            el.shadowRoot!.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
          )
          .toBe(editor);
      }
    } finally {
      await unmount();
    }
  });

  const headerTops = (editor: HTMLElement) =>
    ["[data-action=close]", "[data-action=undo]", "[data-action=redo]", "[data-action=save]"].map(
      (selector) =>
        Math.round(editor.shadowRoot!.querySelector(selector)!.getBoundingClientRect().top),
    );

  // A wider font than macOS's system one, as CI's Linux Chromium draws.
  it.each([
    ["en-GB", "the system font", ""],
    ["es-ES", "the system font", ""],
    ["es-ES", "a wider font", 'Verdana, "DejaVu Sans"'],
  ])(
    "keeps Undo, Redo, Cancel and Save on one row at 390 px, in a modal 4 px from the window's edges (%s, %s)",
    async (locale, _name, font) => {
      const { editor, unmount } = await openEditor(locale, 390);
      try {
        await expect.poll(() => editor.shadowRoot!.querySelector("wt-sheet")).not.toBeNull();
        if (font !== "") {
          editor.style.setProperty("--wt-font-family", font);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        expect(new Set(headerTops(editor)).size).toBe(1);
        const box = dialogBox(editor);
        expect(box.left).toBe(4);
        expect(box.right).toBe(window.innerWidth - 4);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      } finally {
        await unmount();
      }
    },
  );

  it("covers the window less 24 px at desktop width", async () => {
    const { el, editor, unmount } = await openEditor("en-GB", 1280);
    try {
      const box = dialogBox(editor);
      expect(box.left).toBe(24);
      expect(box.right).toBe(window.innerWidth - 24);
      expect(box.top).toBe(24);
      expect(box.bottom).toBe(window.innerHeight - 24);
      expect(window.innerWidth - el.getBoundingClientRect().right).toBe(24);
    } finally {
      await unmount();
    }
  });

  describe("the shell's alert toast and update bar", () => {
    const alert = (id: string): AlertView => ({
      key: `incident:${id}`,
      kind: "event",
      code: "payment.refund_unresolved",
      params: { amount: "12.50", paymentRef: `pi_${id}` },
      severity: "warning",
      since: "2026-09-14T12:00:00.000Z",
      area: "payments",
    });
    const toast = (el: DashboardApp) =>
      el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
    const bar = (el: DashboardApp) =>
      el.shadowRoot!.querySelector<HTMLElement>("wt-banner[data-test=update-bar]")!;
    const centreOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return [box.left + box.width / 2, box.top + box.height / 2] as const;
    };

    it.each(["editor", "printers", "devices"] as const)(
      "leaves the %s page action reachable above a late save refusal",
      async (name) => {
        const { el, unmount } =
          name === "editor"
            ? await openEditor("en-GB", 1280)
            : await mountInRealPage(stubApi(), 1280, 844);
        try {
          if (name !== "editor") {
            (name === "printers" ? navPrinters(el) : navDevices(el))!.click();
            await flush(el);
          }
          const screen = el.shadowRoot!.querySelector(
            name === "editor" ? "dashboard-floor-plan-editor" : `dashboard-${name}-screen`,
          )!;
          const button = screen.shadowRoot!.querySelector(
            {
              editor: "[data-action=save]",
              printers: "[data-test=open-add-printer]",
              devices: "[data-test=open-add-device]",
            }[name],
          )!;
          const main = el.shadowRoot!.querySelector<HTMLElement>("main")!;
          if (name === "devices") {
            (screen as HTMLElement).style.minHeight = "1800px";
            main.scrollTop = 500;
            expect(main.scrollTop).toBe(500);
          }
          Object.assign(el, {
            saveRefusal: { key: "menus.schedule_not_saved", name: "Lunch Menu" },
          });
          await flush(el);
          const box = el.shadowRoot!.querySelector("[data-test=save-refusal]")!;
          if (name === "devices") {
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            main.scrollTop = 0;
          }
          await expect
            .poll(() => box.getBoundingClientRect().top)
            .toBeGreaterThanOrEqual(button.getBoundingClientRect().bottom);
          expect(box.getBoundingClientRect().height).toBeGreaterThan(0);
          expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
          expect(el.shadowRoot!.elementFromPoint(...centreOf(button))).toBe(screen);
          if (name === "editor") {
            const side = screen.shadowRoot!.querySelector(".side")!;
            await expect.poll(() => box.shadowRoot!.textContent).toContain("Lunch Menu");
            await expect
              .poll(() => box.getBoundingClientRect().left)
              .toBeGreaterThanOrEqual(side.getBoundingClientRect().left);
            const panel = screen.shadowRoot!.querySelector("floor-plan-tables-panel")!.shadowRoot!;
            for (const action of ["add-tables", "add-joined-table"]) {
              const add = panel.querySelector(`[data-action=${action}]`)!;
              expect(el.shadowRoot!.elementFromPoint(...centreOf(add))).toBe(screen);
              expect(box.getBoundingClientRect().top).toBeGreaterThanOrEqual(
                add.getBoundingClientRect().bottom,
              );
            }
          } else {
            const table = [...screen.shadowRoot!.querySelectorAll("wt-data-table")].find(
              (item) => item.getBoundingClientRect().height > 0,
            )!.shadowRoot!;
            const toolbar = table.querySelector('[part="toolbar"]')!;
            expect(box.getBoundingClientRect().top).toBeGreaterThanOrEqual(
              toolbar.getBoundingClientRect().bottom,
            );
            if (name === "devices") {
              const retry = screen.shadowRoot!.querySelector("[data-first-read-retry]")!;
              expect(el.shadowRoot!.elementFromPoint(...centreOf(retry))).toBe(screen);
            }
          }
        } finally {
          await unmount();
        }
      },
    );

    /** Opens the editor, then raises one alert so the toast opens, and reports another build so the
     * update bar shows. */
    const openWithNotices = async (width: number) => {
      const liveData = new LiveData();
      const listAlerts = vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
        .mockResolvedValue({ visible: true, alerts: [alert("1"), alert("2")] });
      const mounted = await openEditor("en-GB", width, { listAlerts, liveData });
      const reload = vi.fn();
      mounted.el.reload = reload;
      await vi.waitFor(() => expect(listAlerts).toHaveBeenCalled());
      liveData.invalidate([{ type: "incidents", id: "new" }]);
      window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
      await vi.waitFor(() => expect(toast(mounted.el).open).toBe(true));
      await expect.poll(() => bar(mounted.el)).not.toBeNull();
      await toast(mounted.el).updateComplete;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      return { ...mounted, reload };
    };

    it.each([1280, 390])(
      "draws both above the editor's modal at %i px, inside the modal",
      async (width) => {
        const { el, editor, unmount } = await openWithNotices(width);
        try {
          const [toastX, toastY] = centreOf(toast(el).shadowRoot!.querySelector(".toast")!);
          expect(el.shadowRoot!.elementFromPoint(toastX, toastY)).toBe(toast(el));
          const [barX, barY] = centreOf(bar(el));
          expect(el.shadowRoot!.elementFromPoint(barX, barY)).toBe(bar(el));
          const dialog = dialogBox(editor);
          for (const notice of [toast(el), bar(el)]) {
            const box = notice.getBoundingClientRect();
            expect(box.left).toBeGreaterThanOrEqual(dialog.left);
            expect(box.right).toBeLessThanOrEqual(dialog.right);
            expect(box.top).toBeGreaterThanOrEqual(dialog.top);
            expect(notice.closest(".banner-row")).toBeNull();
          }
        } finally {
          await unmount();
        }
      },
    );

    it.each([1280, 390])("covers a Floor plan opened while stopped at %i px", async (width) => {
      const getDiskStop = vi.fn().mockResolvedValue({ stopped: true });
      const { el, unmount } = await openEditor("en-GB", width, { getDiskStop });
      try {
        const stop = () => el.shadowRoot!.querySelector("wt-stop-screen");
        await vi.waitFor(() => {
          const modal = stop()?.shadowRoot?.querySelector("dialog:modal");
          expect(modal).toBeTruthy();
          expect(el.shadowRoot!.elementFromPoint(0, 0)).toBe(stop());
        });
        expect(stop()!.slot).toBe("notices");
      } finally {
        await unmount();
      }
    });

    it("covers a Floor plan already open when the disk fills", async () => {
      const liveData = new LiveData();
      const getDiskStop = vi.fn().mockResolvedValue({ stopped: false });
      const { el, unmount } = await openEditor("en-GB", 1280, { getDiskStop, liveData });
      try {
        expect(
          el.shadowRoot!.querySelector("wt-stop-screen")?.shadowRoot?.querySelector("dialog:modal"),
        ).toBeNull();
        getDiskStop.mockResolvedValue({ stopped: true });
        liveData.invalidate([{ type: "incidents", id: "space" }]);
        await vi.waitFor(() => {
          const stop = el.shadowRoot!.querySelector("wt-stop-screen");
          expect(stop?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
          expect(el.shadowRoot!.elementFromPoint(0, 0)).toBe(stop);
        });
      } finally {
        await unmount();
      }
    });

    it("reloads from the update bar's Reload, pressed with a real pointer", async () => {
      const { el, reload, unmount } = await openWithNotices(1280);
      try {
        await userEvent.click(
          bar(el).shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
        );
        expect(reload).toHaveBeenCalledOnce();
      } finally {
        await unmount();
      }
    });

    it("closes the toast from its close button, pressed with a real pointer", async () => {
      const { el, unmount } = await openWithNotices(1280);
      try {
        await userEvent.click(toast(el).shadowRoot!.querySelector<HTMLButtonElement>(".close")!);
        await expect.poll(() => toast(el).open).toBe(false);
      } finally {
        await unmount();
      }
    });

    it("lets the toast close itself once its time is up", async () => {
      const { el, unmount } = await openWithNotices(1280);
      try {
        toast(el).duration = 50;
        await expect.poll(() => toast(el).open).toBe(false);
      } finally {
        await unmount();
      }
    });

    it("keeps both in the banner row on another screen", async () => {
      history.replaceState(null, "", "/overview");
      const { el, unmount } = await mountInRealPage(floorPlanApi("en-GB"), 1280, 844);
      try {
        window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
        await expect.poll(() => bar(el)).not.toBeNull();
        expect(
          el.shadowRoot!.querySelector(".banner-row > .toast-stack > [data-test=alert-toast]"),
        ).not.toBeNull();
        expect(el.shadowRoot!.querySelector(".banner-row > [data-test=update-bar]")).not.toBeNull();
      } finally {
        await unmount();
      }
    });
  });

  it("keeps another screen's narrow gutters at 390 px", async () => {
    history.replaceState(null, "", "/overview");
    const { el, unmount } = await mountInRealPage(floorPlanApi("en-GB"), 390, 844);
    try {
      expect(el.shadowRoot!.querySelector("dashboard-overview-screen")).not.toBeNull();
      const body = el.shadowRoot!.querySelector<HTMLElement>(".body")!;
      const style = getComputedStyle(body);
      expect(body.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft)).toBe(12);
      expect(body.getBoundingClientRect().right - Number.parseFloat(style.paddingRight)).toBe(
        window.innerWidth - 12,
      );
    } finally {
      await unmount();
    }
  });
});

const signedOut = () =>
  stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) });

it.each([
  ["the sign-in form", "/"],
  ["an emailed account link", "/account?token=t1&purpose=invitation"],
])(
  "puts the language chooser at the trailing edge of the signed-out banner on %s, and none in the login screen",
  async (_where, url) => {
    const before = location.pathname + location.search;
    history.replaceState(null, "", url);
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: signedOut() });
      await flush(el);
      const screen = login(el)!;
      await (screen as unknown as { updateComplete: Promise<unknown> }).updateComplete;
      expect(screen.shadowRoot!.querySelector("wt-language-chooser")).toBeNull();
      const banner = brandBanner(el)!;
      const bannerBox = banner.getBoundingClientRect();
      const trailingPadding = Number.parseFloat(getComputedStyle(banner).paddingRight);
      expect(bannerTrigger(el).right).toBeCloseTo(bannerBox.right - trailingPadding, 0);
      expect(bannerTrigger(el).left).toBeGreaterThan(venueName(el)!.getBoundingClientRect().right);
    } finally {
      history.replaceState(null, "", before);
    }
  },
);

it("names the page's language on the signed-out banner's chooser, and follows a pick there", async () => {
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: signedOut() });
  await flush(el);
  const name = () =>
    loginChooser(el)!
      .shadowRoot!.querySelector("[data-test=lang-trigger] [part=name]")!
      .textContent!.trim();
  expect(name()).toBe("Español");
  loginChooser(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!.click();
  await vi.waitFor(() =>
    expect(loginChooser(el)!.shadowRoot!.querySelector("[data-test=lang-en-GB]")).not.toBeNull(),
  );
  loginChooser(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=lang-en-GB]")!.click();
  await flush(el);
  expect(currentLocale()).toBe("en-GB");
  expect(name()).toBe("English");
});

it("offers the server's languages on the signed-out banner's chooser", async () => {
  const getLocales = vi.fn().mockResolvedValue({
    locales: [{ code: "en-GB", label: "English (server)" }],
    venueDefault: "es-ES",
    loginDefault: "es-ES",
    venueName: "Deli Test SL",
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      getLocales,
    }),
  });
  await flush(el);
  const calls = getLocales.mock.calls.length;
  const chooser = loginChooser(el)!;
  chooser.shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!.click();
  await vi.waitFor(() =>
    expect(chooser.shadowRoot!.querySelector('[data-test="lang-en-GB"]')?.textContent?.trim()).toBe(
      "English (server)",
    ),
  );
  expect(getLocales).toHaveBeenCalledTimes(calls + 1);
});

describe.each([["signed out", signedOut]] as const)(
  "the banner's language chooser, %s",
  (_state, api) => {
    it.each([
      [1280, "Español", "name", "Español"],
      [390, "ES", "code", "ES Español"],
    ] as const)(
      "at %ipx shows %s, names its trigger in full for a screen reader, and fits the window",
      async (width, shown, part, accessibleName) => {
        const { el, unmount } = await mountInRealPage(api(), width, 844);
        try {
          const chooser = el.shadowRoot!.querySelector(
            "[data-test=brand-banner] wt-language-chooser",
          )!;
          const trigger = chooser.shadowRoot!.querySelector<HTMLElement>(
            "[data-test=lang-trigger]",
          )!;
          const name = trigger.querySelector<HTMLElement>("[part=name]")!;
          const code = trigger.querySelector<HTMLElement>("[part=code]")!;
          const [visible, hidden] = part === "name" ? [name, code] : [code, name];
          expect(getComputedStyle(visible).display).not.toBe("none");
          expect(getComputedStyle(hidden).display).toBe("none");
          const drawn = part === "name" ? name : code.querySelector<HTMLElement>(".code-text")!;
          expect(drawn.textContent!.trim()).toBe(shown);
          await expect
            .element(page.elementLocator(trigger.shadowRoot!.querySelector("button")!))
            .toHaveAccessibleName(accessibleName);
          const banner = brandBanner(el)!;
          expect(banner.scrollWidth).toBeLessThanOrEqual(banner.clientWidth);
          expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
        } finally {
          await unmount();
        }
      },
    );
  },
);

describe("the banner's email inbox link", () => {
  it("shows Demo navigation above the public login page", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
        getLocales: vi.fn().mockResolvedValue({
          locales: [{ code: "es-ES", label: "Español" }],
          venueDefault: "es-ES",
          loginDefault: "es-ES",
          venueName: "Deli Test SL",
          onboardingIntent: "demo",
        }),
      }),
    });
    await flush(el);
    const bar = el.shadowRoot!.querySelector("wt-demo-bar");
    expect(bar).not.toBeNull();
    expect(brandBanner(el)!.querySelector("[data-test=mode-indicator]")).toBeNull();
    expect(brandBanner(el)!.querySelector("[data-test=email-inbox-link]")).toBeNull();
    expect(bar!.shadowRoot!.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      "Panel",
    );
    expect(bar!.shadowRoot!.querySelector('a[href="/app/"]')).not.toBeNull();
  });

  it("opens the till through the development redirect from the Demo bar's Device link", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: withIntent(true, "demo"),
    });
    await flush(el);
    const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
    const link = bar.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="/app/"]')!;
    expect(link).not.toBeNull();
    const result = await commands.followDevDeviceLink(link.getAttribute("href")!);
    expect(result.url).toBe(`${result.tillOrigin}/app/`);
    expect(result.html).toContain("<title>Waitron</title>");
  });

  it("keeps the Live label in the banner without a Demo bar", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: withIntent(false, "live"),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-demo-bar")).toBeNull();
    expect(modeIndicator(el)?.textContent?.trim()).toBe("En vivo");
  });

  const inboxLink = (el: DashboardApp) =>
    el
      .shadowRoot!.querySelector("wt-demo-bar")
      ?.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="/email"]') ?? null;
  const withIntent = (signedIn: boolean, intent: string | undefined) =>
    signedIn
      ? stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: ["admin"],
            permissions: [
              "person.admin",
              "person.manage",
              "system.manage",
              "hardware.manage",
              "venue.view",
            ],
            onboardingIntent: intent,
          }),
        })
      : stubApi({
          getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
          getLocales: vi.fn().mockResolvedValue({
            locales: [{ code: "es-ES", label: "Español" }],
            venueDefault: "es-ES",
            loginDefault: "es-ES",
            venueName: "Deli Test SL",
            onboardingIntent: intent,
          }),
        });

  it.each([
    ["signed in", "demo", true],
    ["signed out", "demo", false],
  ] as const)(
    "%s, when the intent is %s, links to the inbox from the shared bar",
    async (_state, intent, signedIn) => {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: withIntent(signedIn, intent),
      });
      await flush(el);
      expect(login(el) === null).toBe(signedIn);
      const link = inboxLink(el)!;
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe("/email");
      expect(link.textContent!.trim()).toBe("Bandeja de correo");
    },
  );

  it("links to the pretend printer beside the inbox only in Demo or Preparation", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: withIntent(true, "demo"),
    });
    await flush(el);
    const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
    const links = [...bar.shadowRoot!.querySelectorAll("a")].map((link) =>
      link.getAttribute("href"),
    );
    expect(links.indexOf("/demo-printer")).toBe(links.indexOf("/email") + 1);
    navStaff(el)!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-staff-screen")).not.toBeNull();
    expect(inboxLink(el)!.getAttribute("href")).toBe("/email");
  });

  it("keeps practice card decisions on the till rather than linking another screen", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: withIntent(true, "demo"),
    });
    await flush(el);
    const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
    const links = [...bar.shadowRoot!.querySelectorAll("a")].map((link) =>
      link.getAttribute("href"),
    );

    expect(links).not.toContain("/demo-reader");
  });

  it("opens the pretend printer page for a manager", async () => {
    history.replaceState(null, "", "/demo-printer");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi
          .fn()
          .mockResolvedValue({ ...meResponse, roleIds: ["manager"], onboardingIntent: "demo" }),
        listDemoPrinterJobs: vi.fn(() => new Promise(() => undefined)),
      }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-demo-printer-screen")).not.toBeNull();
    expect(location.pathname).toBe("/demo-printer");
  });

  it.each([
    ["supervisor", "demo"],
    ["manager", "live"],
  ] as const)("refuses the pretend printer page for %s in %s", async (role, intent) => {
    history.replaceState(null, "", "/demo-printer");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: [role],
          permissions: role === "supervisor" ? ["venue.view"] : meResponse.permissions,
          onboardingIntent: intent,
        }),
      }),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-demo-printer-screen")).toBeNull();
    expect(location.pathname).toBe("/overview");
  });

  it.each([
    ["signed in", "live", true],
    ["signed in", undefined, true],
    ["signed out", "live", false],
    ["signed out", undefined, false],
    ["signed in", "prepare", true],
    ["signed out", "prepare", false],
  ] as const)("shows no inbox link %s when the intent is %s", async (_state, intent, signedIn) => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: withIntent(signedIn, intent),
    });
    await flush(el);
    expect(login(el) === null).toBe(signedIn);
    expect(el.shadowRoot!.querySelector("[data-test=language-chooser]")).not.toBeNull();
    expect(inboxLink(el)).toBeNull();
  });

  it.each([
    ["demo", "staff", false],
    ["demo", "supervisor", false],
    ["demo", "manager", false],
    ["demo", "admin", true],
    ["prepare", "staff", false],
    ["prepare", "supervisor", false],
    ["prepare", "manager", false],
    ["prepare", "admin", false],
  ] as const)(
    "when the intent is %s, signed in as %s, shows the inbox link only to a session that may open the inbox",
    async (intent, role, shown) => {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockResolvedValue({
            ...meResponse,
            roleIds: [role],
            permissions: [
              "venue.view",
              "hardware.manage",
              "system.manage",
              ...(role === "admin" ? ["person.admin"] : []),
            ],
            onboardingIntent: intent,
          }),
          listStaff: vi.fn().mockResolvedValue([]),
        }),
      });
      await flush(el);
      expect(login(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("wt-demo-bar")).not.toBeNull();
      expect(inboxLink(el) !== null).toBe(shown);
    },
  );
});

it("starts live updates after authentication and stops them on logout and disconnect", async () => {
  const liveUpdates = { start: vi.fn(), stop: vi.fn() };
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi(), liveUpdates });
  await flush(el);
  expect(liveUpdates.start).toHaveBeenCalledOnce();
  logoutBtn(el)!.click();
  await flush(el);
  expect(liveUpdates.stop).toHaveBeenCalledOnce();
  el.remove();
  expect(liveUpdates.stop).toHaveBeenCalledTimes(2);
});

describe("the first live stream", () => {
  const resourcesOf = (url: string) => new URL(url, location.origin).searchParams.get("resources")!;

  it("opens once the screen is drawn, carrying the screen's resources", async () => {
    let resolveLanguages!: (value: unknown) => void;
    const liveData = new LiveData();
    const { streams, liveUpdates } = streamsOver(liveData);
    const api = stubApi({
      liveData,
      getContentLanguages: vi.fn(() => new Promise((resolve) => (resolveLanguages = resolve))),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    await flush(el);
    expect(streams).toHaveLength(0);
    resolveLanguages({ defaultLanguage: "es", languages: ["es"] });
    await flush(el);
    await flush(el);
    expect(overview(el)).not.toBeNull();
    expect(streams).toHaveLength(1);
    // The overview screen watches sale voids; the shell does not.
    expect(resourcesOf(streams[0]!.url)).toContain('"sale_voids"');
    expect(streams[0]!.close).not.toHaveBeenCalled();
  });

  it("carries on from the position of the sign-in check, so opening reads nothing again", async () => {
    const liveData = new LiveData();
    const { streams, liveUpdates } = streamsOver(liveData);
    const api = stubApi({
      liveData,
      getMe: vi.fn().mockResolvedValue({ ...meResponse, changePosition: "run:3" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    await flush(el);
    expect(new URL(streams[0]!.url, location.origin).searchParams.get("since")).toBe("run:3");
    expect(api.getSalesOverview).toHaveBeenCalledOnce();
    streams[0]!.dispatchEvent(new Event("open"));
    streams[0]!.dispatchEvent(
      new MessageEvent("ready", { data: '{"missed":[]}', lastEventId: "run:5" }),
    );
    await flush(el);
    expect(liveData.connected).toBe(true);
    expect(api.getSalesOverview).toHaveBeenCalledOnce();
  });

  it("keeps the first check's position when a later check answers before the stream opens", async () => {
    let resolveLanguages!: (value: unknown) => void;
    const liveData = new LiveData();
    const { streams, liveUpdates } = streamsOver(liveData);
    const api = stubApi({
      liveData,
      getMe: vi
        .fn()
        .mockResolvedValueOnce({ ...meResponse, changePosition: "run:3" })
        .mockResolvedValue({ ...meResponse, changePosition: "run:8" }),
      getContentLanguages: vi.fn(() => new Promise((resolve) => (resolveLanguages = resolve))),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(api.getMe).toHaveBeenCalledTimes(2));
    await flush(el);
    resolveLanguages({ defaultLanguage: "es", languages: ["es"] });
    await flush(el);
    await flush(el);
    expect(new URL(streams[0]!.url, location.origin).searchParams.get("since")).toBe("run:3");
  });

  it("takes no position from a check made while reads are already watched", async () => {
    const liveData = new LiveData();
    const { streams, liveUpdates } = streamsOver(liveData);
    const earlier = liveData.observe(
      { key: "earlier", dependencies: [{ type: "printers" }], read: async () => [] },
      () => {},
    );
    const api = stubApi({
      liveData,
      getMe: vi.fn().mockResolvedValue({ ...meResponse, changePosition: "run:3" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    await flush(el);
    expect(streams).toHaveLength(1);
    expect(new URL(streams[0]!.url, location.origin).searchParams.has("since")).toBe(false);
    earlier.unsubscribe();
  });

  it("starts live updates even when the content languages cannot be read", async () => {
    const liveUpdates = { start: vi.fn(), stop: vi.fn() };
    const api = stubApi({
      liveData: new LiveData(),
      getContentLanguages: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await flush(el);
    await flush(el);
    expect(liveUpdates.start).toHaveBeenCalledOnce();
  });
});

it("opens independent Extras and Options pages through the sidebar and page links", async () => {
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, locale: "en-GB" }),
      listExtraLists: vi.fn().mockResolvedValue([]),
      listOptionLists: vi.fn().mockResolvedValue([]),
    }),
  });
  await flush(el);
  const extras = navItem(el, "extras");
  expect(extras).not.toBeNull();
  expect(navItem(el, "options")).not.toBeNull();
  expect(navItem(el, "modifiers")).toBeNull();

  extras!.click();
  await flush(el);
  const screen = () => el.shadowRoot!.querySelector("dashboard-modifiers-screen");
  const first = screen()!;
  expect(location.pathname).toBe("/extras");
  expect(first.shadowRoot!.querySelector("h1")!.textContent).toBe("Extras");

  const options = first.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="/options"]')!;
  expect(options.textContent?.trim()).toBe("Options");
  options.click();
  await flush(el);
  expect(location.pathname).toBe("/options");
  expect(screen()).not.toBe(first);
  expect(screen()!.shadowRoot!.querySelector("h1")!.textContent).toBe("Options");
  expect(screen()!.shadowRoot!.querySelector('a[href="/extras"]')?.textContent?.trim()).toBe(
    "Extras",
  );

  history.back();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  await vi.waitFor(() =>
    expect(screen()?.shadowRoot?.querySelector("h1")?.textContent).toBe("Extras"),
  );
});

it.each([false, true])(
  "loads courses in New product from Extras with venue.view=%s",
  async (allowed) => {
    history.replaceState(null, "", "/extras");
    const listCourses = vi.fn(async () => {
      if (!allowed) throw { code: "authorization.not_permitted" };
      return [{ id: "drinks", name: "Drinks" }];
    });
    await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          locale: "en-GB",
          permissions: ["menu.manage", ...(allowed ? ["venue.view"] : [])],
        }),
        listUnits: vi.fn().mockResolvedValue([]),
        listExtraLists: vi.fn().mockResolvedValue([]),
        listOptionLists: vi.fn().mockResolvedValue([]),
        listCourses,
      }),
    });
    await userEvent.click(page.getByRole("button", { name: "Add extras list" }).first());
    await userEvent.click(page.getByRole("combobox", { name: "Product Add a product" }));
    await userEvent.click(page.getByRole("option", { name: "New product…" }));
    await expect
      .element(page.getByRole("dialog", { name: "Add product", exact: true }))
      .toBeVisible();
    const course = page.getByRole("combobox", { name: "Course None specified" });
    if (allowed) {
      await userEvent.click(course);
      await expect.element(page.getByRole("option", { name: "Drinks" })).toBeVisible();
    } else {
      await expect.element(course).not.toBeInTheDocument();
    }
    expect(listCourses).toHaveBeenCalledTimes(allowed ? 1 : 0);
  },
);

const modifierAddresses = ["/extras/list/e1", "/options/list/o1"].flatMap((address) => [
  address,
  `${address}/view/used-by`,
]);
it.each(modifierAddresses)(
  "requires menu.manage to open the editor or Used by directly at %s",
  async (address) => {
    history.replaceState(null, "", address);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockResolvedValue(venueViewer([])) }),
    });
    await flush(el);
    expect(location.pathname).toBe("/overview");
    expect(navItem(el, "extras")).toBeNull();
    expect(navItem(el, "options")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-modifiers-screen")).toBeNull();
  },
);

describe("alerts in the shell", () => {
  const alert = (id: string, severity: AlertView["severity"] = "warning"): AlertView => ({
    key: `incident:${id}`,
    kind: "event",
    code: "payment.refund_unresolved",
    params: { amount: "12.50", paymentRef: `pi_${id}` },
    severity,
    since: "2026-09-14T12:00:00.000Z",
    area: "payments",
  });
  const bell = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=alerts-bell]");
  const toast = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
  const toastButton = (el: DashboardApp, name: "message" | "close") =>
    toast(el).shadowRoot!.querySelector<HTMLButtonElement>(`.${name}`)!;
  const panel = (el: DashboardApp) =>
    bell(el)!
      .shadowRoot!.querySelector("wt-row-actions")!
      .shadowRoot!.querySelector<HTMLElement>("[popover]")!;

  // The shell applies the session's language on login, so the session itself must be English.
  const alertsApi = (overrides: Record<string, unknown> = {}) =>
    stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, sessionDefault: "en-GB" }),
      liveData: new LiveData(),
      ...overrides,
    });
  const countOf = (el: DashboardApp) =>
    (bell(el)!.shadowRoot!.querySelector("wt-count-badge") as HTMLElement & { count: number })
      .count;

  it.each([
    [390, "menu first"],
    [390, "alert first"],
    [1280, "menu first"],
    [1280, "alert first"],
  ] as const)("holds an alert behind the account menu at %i px (%s)", async (width, order) => {
    history.replaceState(null, "", "/overview");
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
      .mockResolvedValue({ visible: true, alerts: [alert("1"), alert("2")] });
    const { el, unmount } = await mountInRealPage(alertsApi({ listAlerts, liveData }), width, 844);
    try {
      await expect.poll(() => bell(el) && countOf(el)).toBe(1);
      const menu = el.shadowRoot!.querySelector("[data-test=account-menu]")!;
      const trigger = menu.shadowRoot!.querySelector("button")!;
      const openMenu = async () => {
        await userEvent.click(trigger);
        await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true");
      };

      if (order === "menu first") await openMenu();
      liveData.invalidate([{ type: "incidents", id: "new" }]);
      await expect.poll(() => countOf(el)).toBe(2);
      if (order === "alert first") {
        await expect.poll(() => toastButton(el, "message")).toBeVisible();
        await openMenu();
      }
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(toastButton(el, "message")).toBeNull();
      expect(countOf(el)).toBe(2);

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
      await expect.poll(() => toastButton(el, "message")).toBeVisible();
    } finally {
      await unmount();
    }
  });

  /** Mounts a manager whose first alerts read holds one alert, then raises one more so the pop-up
   * opens. Returns the element and its live data so a test can raise more. */
  async function mountWithPopup(next = alert("2", "error")) {
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
      .mockResolvedValue({ visible: true, alerts: [alert("1"), next] });
    const api = alertsApi({ listAlerts, liveData });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: stubRequest,
    });
    await flush(el);
    liveData.invalidate([{ type: "incidents", id: "new" }]);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));
    await el.updateComplete;
    await toast(el).updateComplete;
    return { el, host, liveData };
  }

  it("holds an alert that arrives while a window is open until it closes, then closes on a real click", async () => {
    history.replaceState(null, "", "/profile");
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
      .mockResolvedValue({ visible: true, alerts: [alert("1"), alert("2")] });
    const api = alertsApi({
      listAlerts,
      liveData,
      getProfile: vi.fn().mockResolvedValue(ownProfile),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const profile = el.shadowRoot!.querySelector("wt-modal")!;
    expect(profile.open).toBe(true);

    liveData.invalidate([{ type: "incidents", id: "new" }]);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));
    await toast(el).updateComplete;
    expect(toastButton(el, "close")).toBeNull();

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
    await expect.poll(() => profile.open).toBe(false);
    await expect.poll(() => toastButton(el, "close")).not.toBeNull();
    await userEvent.click(toastButton(el, "close"));
    await expect.poll(() => toast(el).open).toBe(false);
  });

  const tapMin = (el: DashboardApp): number => {
    const value = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
    expect(value, "--wt-tap-min resolves to a length").toBeGreaterThan(0);
    return value;
  };

  /** Runs `body` at a real viewport size inside the real page's outer margin (`index.html` pads the
   * body by 24px, and by nothing at 48rem or narrower), then restores the size. */
  async function atViewport(host: HTMLElement, width: number, body: () => Promise<void>) {
    const before = { width: window.innerWidth, height: window.innerHeight };
    host.style.padding = width > 768 ? "24px" : "0";
    try {
      await page.viewport(width, 800);
      await vi.waitFor(() => expect(window.innerWidth).toBe(width));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await body();
    } finally {
      await page.viewport(before.width, before.height);
    }
  }

  it("shows the bell with its count when alerts are visible, and no pop-up on the first read", async () => {
    const api = alertsApi({
      listAlerts: vi
        .fn()
        .mockResolvedValue({ visible: true, alerts: [alert("1", "error"), alert("2")] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const count = bell(el)!.shadowRoot!.querySelector("wt-count-badge") as HTMLElement & {
      count: number;
    };
    expect(count.count).toBe(2);
    expect(count.getAttribute("tone")).toBe("error");
    expect(toast(el).open).toBe(false);
  });

  it("puts the bell, then the help switch, before the account menu in the banner", async () => {
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const actions = el.shadowRoot!.querySelector(".banner-actions")!;
    expect([...actions.children].map((child) => child.getAttribute("data-test"))).toEqual([
      "alerts-bell",
      "help-switch",
      "problem-report",
      "account-menu",
    ]);
  });

  it.each([360, 400, 480])(
    "fits every banner item without overlap at %ipx, with the bell, the help switch and the account menu",
    async (width) => {
      const api = alertsApi({
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1", "error")] }),
      });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      await atViewport(host, width, async () => {
        const banner = brandBanner(el)!;
        const items = [
          "[data-test=nav-toggle]",
          ".brand-logo",
          "[data-test=venue-name]",
          "[data-test=alerts-bell]",
          "[data-test=account-menu]",
          "[data-test=help-switch]",
        ].map((selector) => {
          const box = el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
          return { selector, box };
        });
        const outer = banner.getBoundingClientRect();
        for (const { selector, box } of items) {
          expect(box.width, `${selector} is visible`).toBeGreaterThan(0);
          expect(box.left, `${selector} starts inside the banner`).toBeGreaterThanOrEqual(
            outer.left,
          );
          expect(box.right, `${selector} ends inside the banner`).toBeLessThanOrEqual(outer.right);
        }
        for (const [i, a] of items.entries()) {
          for (const b of items.slice(i + 1)) {
            const overlapX = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
            const overlapY = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
            expect(overlapX > 0.5 && overlapY > 0.5, `${a.selector} overlaps ${b.selector}`).toBe(
              false,
            );
          }
        }
        expect(banner.scrollWidth).toBeLessThanOrEqual(banner.clientWidth);
        const [, logo, , , menu, helpSwitch] = items;
        expect(menu!.box.top, "the account menu shares the lockup's row").toBeLessThan(
          logo!.box.bottom,
        );
        expect(helpSwitch!.box.top, "the help switch shares the lockup's row").toBeLessThan(
          logo!.box.bottom,
        );
      });
    },
  );

  it.each([
    ["demo", "en-GB"],
    ["demo", "es-ES"],
    ["prepare", "en-GB"],
    ["prepare", "es-ES"],
  ] as const)(
    "when the intent is %s, in %s at 1280px, puts the stage links in the shared bar above the banner",
    async (intent, locale) => {
      const api = alertsApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: ["admin"],
          permissions: [
            "person.admin",
            "person.manage",
            "system.manage",
            "hardware.manage",
            "venue.view",
          ],
          sessionDefault: locale,
          onboardingIntent: intent,
        }),
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
      });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      await atViewport(host, 1280, async () => {
        const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
        const link = bar
          .shadowRoot!.querySelector(intent === "demo" ? 'a[href="/email"]' : 'a[href="/app/"]')!
          .getBoundingClientRect();
        const current = bar
          .shadowRoot!.querySelector('[aria-current="page"]')!
          .getBoundingClientRect();
        const banner = brandBanner(el)!.getBoundingClientRect();
        expect(link.width).toBeGreaterThan(0);
        expect(link.left).toBeGreaterThan(current.right);
        expect(link.bottom).toBeLessThanOrEqual(banner.top);
        expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
      });
    },
  );

  it.each(
    (["demo", "prepare"] as const).flatMap((intent) =>
      (["en-GB", "es-ES"] as const).flatMap((locale) =>
        ([360, 390, 480] as const).map((width) => [intent, locale, width] as const),
      ),
    ),
  )(
    "when the intent is %s, in %s, fits banner items and the shared bar at %ipx",
    async (intent, locale, width) => {
      const api = alertsApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: ["admin"],
          permissions: [
            "person.admin",
            "person.manage",
            "system.manage",
            "hardware.manage",
            "venue.view",
          ],
          sessionDefault: locale,
          onboardingIntent: intent,
        }),
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1", "error")] }),
      });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      await atViewport(host, width, async () => {
        const banner = brandBanner(el)!;
        const items = [
          "[data-test=nav-toggle]",
          ".brand-logo",
          "[data-test=venue-name]",
          "[data-test=help-switch]",
          "[data-test=alerts-bell]",
          "[data-test=account-menu]",
        ].map((selector) => ({
          selector,
          box: el.shadowRoot!.querySelector(selector)!.getBoundingClientRect(),
        }));
        const outer = banner.getBoundingClientRect();
        for (const { selector, box } of items) {
          expect(box.width, `${selector} is visible`).toBeGreaterThan(0);
          expect(box.left, `${selector} starts inside the banner`).toBeGreaterThanOrEqual(
            outer.left,
          );
          expect(box.right, `${selector} ends inside the banner`).toBeLessThanOrEqual(outer.right);
        }
        for (const [i, a] of items.entries()) {
          for (const b of items.slice(i + 1)) {
            const overlapX = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
            const overlapY = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
            expect(overlapX > 0.5 && overlapY > 0.5, `${a.selector} overlaps ${b.selector}`).toBe(
              false,
            );
          }
        }
        expect(banner.scrollWidth).toBeLessThanOrEqual(banner.clientWidth);
        const logo = items[1]!.box;
        const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
        const link = bar
          .shadowRoot!.querySelector(intent === "demo" ? 'a[href="/email"]' : 'a[href="/app/"]')!
          .getBoundingClientRect();
        const current = bar
          .shadowRoot!.querySelector('[aria-current="page"]')!
          .getBoundingClientRect();
        expect(logo.width, "the lockup keeps a readable width").toBeGreaterThanOrEqual(60);
        expect(link.width, "the stage link is visible").toBeGreaterThan(0);
        const overlapX = Math.min(link.right, current.right) - Math.max(link.left, current.left);
        const overlapY = Math.min(link.bottom, current.bottom) - Math.max(link.top, current.top);
        expect(overlapX > 0.5 && overlapY > 0.5, "the bar links do not overlap").toBe(false);
        expect(link.bottom, "the bar stays above the banner").toBeLessThanOrEqual(outer.top);
        expect(link.height, "the stage link meets the minimum tap size").toBeGreaterThanOrEqual(
          tapMin(el),
        );
        expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
        const helpSwitch = items[3]!.box;
        const menu = items[5]!.box;
        expect(menu.top, "the account menu shares the lockup's row").toBeLessThan(logo.bottom);
        expect(helpSwitch.top, "the help switch shares the lockup's row").toBeLessThan(logo.bottom);
      });
    },
  );

  it.each([1280, 400])(
    "puts the pop-up below the banner, and inside its width, at %ipx",
    async (width) => {
      const { el, host } = await mountWithPopup();
      await atViewport(host, width, async () => {
        const box = toast(el).getBoundingClientRect();
        const banner = brandBanner(el)!.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(banner.bottom);
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(banner.left);
        expect(box.right).toBeLessThanOrEqual(banner.right);
      });
    },
  );

  it("shows no bell when the session may see no alerts", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: alertsApi(),
      request: stubRequest,
    });
    await flush(el);
    expect(bell(el)).toBeNull();
  });

  it("stops watching alerts once a read says they are not visible", async () => {
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
      .mockResolvedValue({ visible: false, alerts: [] });
    const api = alertsApi({ listAlerts, liveData });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(bell(el)).not.toBeNull();
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(bell(el)).toBeNull());
    const reads = listAlerts.mock.calls.length;
    liveData.invalidate([{ type: "incidents" }]);
    await flush(el);
    expect(listAlerts).toHaveBeenCalledTimes(reads);
  });

  it("retries a failed alerts refresh without closing the popup", async () => {
    const liveData = new LiveData();
    const retryRead = deferred<AlertsResponse>();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [] })
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(retryRead.promise)
      .mockResolvedValue({ visible: true, alerts: [] });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: alertsApi({ listAlerts, liveData }),
      request: stubRequest,
    });
    await flush(el);
    const popup = bell(el) as AlertsBell;
    popup.open();
    const content = page.elementLocator(popup);
    const empty = () => popup.shadowRoot!.querySelector(".empty-read-message");
    const refusal = () => popup.shadowRoot!.querySelector('[role="alert"]');
    const retry = content.getByRole("button", { name: "Try again" });
    expect(empty()?.textContent?.trim()).toBe("Nothing needs attention.");

    liveData.invalidate([{ type: "incidents" }]);
    await expect.poll(() => refusal()?.textContent?.trim()).toBe("Alerts could not be loaded.");
    expect(empty()).toBeNull();
    await expect.element(content.getByRole("button", { name: "See all alerts" })).toBeVisible();

    await retry.click();
    await expect.poll(() => listAlerts.mock.calls.length).toBe(3);
    expect(refusal()).toBeVisible();
    await expect.element(retry).toHaveAttribute("aria-disabled", "true");

    retryRead.reject({ code: "server.internal" });
    await expect.element(retry).not.toHaveAttribute("aria-disabled", "true");
    expect(refusal()).toBeVisible();
    const retryButton = popup.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    retryButton.focus();
    expect(popup.shadowRoot!.activeElement).toBe(retryButton);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => empty()?.textContent?.trim()).toBe("Nothing needs attention.");
    expect(empty()).toBeVisible();
    expect(refusal()).toBeNull();
    expect(popup.shadowRoot!.activeElement).toBe(
      popup.shadowRoot!.querySelector('[data-test="alerts-see-all"]'),
    );
    expect(listAlerts).toHaveBeenCalledTimes(4);
  });

  it("keeps the last alerts when a later read fails", async () => {
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
      .mockRejectedValue({ code: "server.internal" });
    const api = alertsApi({ listAlerts, liveData });
    const record = vi.spyOn(diag, "record");
    try {
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      liveData.invalidate([{ type: "incidents" }]);
      await vi.waitFor(() =>
        expect(record).toHaveBeenCalledWith("warn", "alerts.load_failed", {
          code: "server.internal",
        }),
      );
      await flush(el);
      expect(countOf(el)).toBe(1);
      expect(toast(el).open).toBe(false);
      expect(bell(el)!.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    } finally {
      record.mockRestore();
    }
  });

  it("shows only the heading of the missing money list in the pop-up", async () => {
    const params = { lines: [], more: 231 };
    const code = "bill.returned_payment_conflict";
    const { el } = await mountWithPopup({ ...alert("2"), code, params });
    expect(toast(el).message).toBe("Money not recorded on this box");
  });

  it("pops up a new alert, and opens the panel when the pop-up is pressed", async () => {
    const { el } = await mountWithPopup();
    expect(toast(el).message).toContain("A card refund of €12.50 has been waiting");
    expect(toast(el).tone).toBe("error");
    toastButton(el, "message").click();
    expect(panel(el).matches(":popover-open")).toBe(true);
    await flush(el);
    expect(toast(el).open).toBe(false);
  });

  describe.each(["light", "dark"] as const)("alert language switching (%s theme)", (theme) => {
    it.each([false, true])(
      "retranslates the bell list with close-before-switch=%s",
      async (closeFirst) => {
        const listAlerts = vi
          .fn()
          .mockResolvedValue({ visible: true, alerts: [alert("1", "error")] });
        const { el } = await mountWidget<DashboardApp>(
          "dashboard-app",
          { api: alertsApi({ listAlerts }), request: stubRequest },
          theme,
        );
        await flush(el);
        const widget = bell(el) as AlertsBell;
        widget.open();
        await flush(el);
        const item = () => firstInAlertRows(widget.shadowRoot!, "[data-test=alert-item]")!;
        expect(item().textContent).toContain("A card refund of €12.50 has been waiting");
        if (closeFirst) {
          widget
            .shadowRoot!.querySelector<import("@waitron/ui").WtRowActions>("wt-row-actions")!
            .hide();
        }
        emit(shellChooser(el)!, "wt-locale-selected", { code: "es-ES" });
        await flush(el);
        if (closeFirst) widget.open();
        await widget.updateComplete;
        expect(panel(el).matches(":popover-open")).toBe(true);
        expect(item().textContent).toContain(
          "Una devolución con tarjeta de 12,50\u00a0€ lleva más de una hora",
        );
        expect(item().textContent).toContain("Problema");
        expect(item().textContent).toContain("Pagos con tarjeta");
        expect(item().querySelector("[data-test=alert-handle]")!.textContent).toBe(
          "Marcar como resuelto",
        );
        emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
        await flush(el);
        expect(item().textContent).toContain("A card refund of €12.50 has been waiting");
        expect(item().querySelector("[data-test=alert-handle]")!.textContent).toBe("Mark handled");
        expect(listAlerts).toHaveBeenCalledTimes(1);
      },
    );

    it.each([1, 2])(
      "retranslates a visible %i-alert pop-up without a new arrival",
      async (count) => {
        const liveData = new LiveData();
        const listAlerts = vi
          .fn()
          .mockResolvedValueOnce({ visible: true, alerts: [] })
          .mockResolvedValue({
            visible: true,
            alerts: Array.from({ length: count }, (_, i) => alert(String(i + 1), "error")),
          });
        const { el } = await mountWidget<DashboardApp>(
          "dashboard-app",
          { api: alertsApi({ listAlerts, liveData }), request: stubRequest },
          theme,
        );
        await flush(el);
        liveData.invalidate([{ type: "incidents" }]);
        await vi.waitFor(() => expect(toast(el).open).toBe(true));
        await flush(el);
        const message = () => toastButton(el, "message").textContent!.trim();
        const english =
          count === 1
            ? "A card refund of €12.50 has been waiting for over an hour for the card provider to show what happened. Later checks do not add to this alert while it is open, so there may be more."
            : "2 new alerts";
        const spanish =
          count === 1
            ? "Una devolución con tarjeta de 12,50\u00a0€ lleva más de una hora esperando a que el proveedor de pagos muestre qué pasó. Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más."
            : "2 avisos nuevos";
        expect(message()).toBe(english);
        emit(shellChooser(el)!, "wt-locale-selected", { code: "es-ES" });
        await flush(el);
        expect(message()).toBe(spanish);
        expect(toast(el).open).toBe(true);
        expect(toast(el).tone).toBe("error");
        emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
        await flush(el);
        expect(message()).toBe(english);
        expect(listAlerts).toHaveBeenCalledTimes(2);
        toastButton(el, "close").click();
        await flush(el);
        emit(shellChooser(el)!, "wt-locale-selected", { code: "es-ES" });
        await flush(el);
        expect(toast(el).open).toBe(false);
        expect(toast(el).message).toBe("");
        expect(toastButton(el, "message")).toBeNull();
      },
    );
  });

  it("counts several new alerts in one pop-up, with the error tone only when one is an error", async () => {
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [] })
      .mockResolvedValue({ visible: true, alerts: [alert("1"), alert("2")] });
    const api = alertsApi({ listAlerts, liveData });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));
    expect(toast(el).message).toBe("2 new alerts");
    expect(toast(el).tone).toBe("info");
  });

  it("gives the pop-up a fresh countdown when a later batch brings the same text", async () => {
    const liveData = new LiveData();
    const listAlerts = vi
      .fn()
      .mockResolvedValueOnce({ visible: true, alerts: [] })
      .mockResolvedValueOnce({ visible: true, alerts: [alert("1"), alert("2")] })
      .mockResolvedValue({
        visible: true,
        alerts: [alert("1"), alert("2"), alert("3"), alert("4")],
      });
    const api = alertsApi({ listAlerts, liveData });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));
    await flush(el);
    // wt-toast never calls show() on itself, and an equal message changes none of its properties,
    // so show() is the only thing that restarts its countdown (proven in wt-toast.test.ts).
    const show = vi.spyOn(toast(el), "show");
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(listAlerts).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(toast(el).message).toBe("2 new alerts");
    expect(show).toHaveBeenCalled();
  });

  it("moves focus into the panel when the pop-up is pressed", async () => {
    const { el } = await mountWithPopup();
    toastButton(el, "message").focus();
    toastButton(el, "message").click();
    const focused = focusInAlertRows(bell(el)!.shadowRoot!);
    expect(focused).not.toBeNull();
    expect(bell(el)!.shadowRoot!.activeElement!.closest("wt-row-actions")).not.toBeNull();
    expect(focused!.tagName.toLowerCase()).toBe("wt-button");
  });

  it("returns focus to where it was when the pop-up is closed from the keyboard", async () => {
    const { el } = await mountWithPopup();
    const accountMenu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    accountMenu.focus();
    expect(el.shadowRoot!.activeElement).toBe(accountMenu);
    toastButton(el, "close").focus();
    toastButton(el, "close").click();
    await flush(el);
    expect(toast(el).open).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(accountMenu);
  });

  it("leaves focus alone when the pop-up closes without having had focus", async () => {
    const { el } = await mountWithPopup();
    const accountMenu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    accountMenu.focus();
    accountMenu.blur();
    toastButton(el, "close").click();
    await flush(el);
    expect(toast(el).open).toBe(false);
    expect(el.shadowRoot!.activeElement).toBeNull();
  });

  it("marks an alert handled from the panel and the bell updates", async () => {
    const api = alertsApi({
      listAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [alert("7")] })
        .mockResolvedValue({ visible: true, alerts: [] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!.click();
    expect(api.markIncidentHandled).toHaveBeenCalledWith("7");
    await vi.waitFor(() => expect(countOf(el)).toBe(0));
  });

  it("shows the error on the bell when marking handled fails", async () => {
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("7")] }),
      markIncidentHandled: vi.fn().mockRejectedValue({ code: "alert.not_found" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!.click();
    await vi.waitFor(() =>
      expect(
        bell(el)!.shadowRoot!.querySelector<HTMLElement & { message: string }>(
          "wt-banner[role=alert]",
        )?.message,
      ).toContain(codeMessage("alert.not_found")),
    );
    bell(el)!.shadowRoot!.querySelector("wt-banner")!.dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    expect(bell(el)!.shadowRoot!.querySelector("wt-banner")).toBeNull();
    expect(countOf(el)).toBe(1);
  });

  it("handling on the Alerts screen also updates the bell, which reads the same query", async () => {
    const api = alertsApi({
      listAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [alert("7")] })
        .mockResolvedValue({ visible: true, alerts: [] }),
      listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    bell(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=alerts-see-all]")!.click();
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-alerts-screen")!;
    const handle = () =>
      firstInAlertRows(
        screen.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.shadowRoot!,
        "[data-test=alert-handle]",
      );
    await vi.waitFor(() => expect(handle()).not.toBeNull());
    handle()!.click();
    await vi.waitFor(() => expect(countOf(el)).toBe(0));
  });

  it("See all opens the Alerts screen", async () => {
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
      listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    bell(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=alerts-see-all]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-alerts-screen")).not.toBeNull();
    expect(location.pathname).toMatch(/^\/alerts/);
  });

  it("opens the Alerts screen from a deep link for a non-staff session", async () => {
    history.replaceState(null, "", "/alerts");
    const api = alertsApi({
      listHandledAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-alerts-screen")).not.toBeNull();
  });

  it("follows a Go to request from the panel to that screen", async () => {
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "printer.offline:kitchen",
            kind: "ongoing",
            // `printer.offline` has no alert wording; the wording is not under test here.
            code: "printer.offline",
            params: { printerName: "Kitchen" },
            severity: "warning",
            since: "2026-09-14T12:00:00.000Z",
            area: "printing",
            screen: "printers",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-printers-screen")).not.toBeNull();
    expect(location.pathname).toBe("/printers");
  });

  it("opens the drawer shift's business day from the bell", async () => {
    history.replaceState(null, "", "/alerts/view/open");
    const api = alertsApi({
      getMe: vi.fn().mockResolvedValue(venueViewer(["report.view"])),
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "drawer.close_overdue:bar",
            kind: "ongoing",
            code: "drawer.close_overdue",
            params: { drawer: "Bar", businessDay: "2026-11-20" },
            severity: "warning",
            since: "2026-11-21T05:00:00Z",
            area: "drawers",
            screen: "sales",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    (bell(el) as AlertsBell).open();
    await flush(el);
    const button = firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!;
    expect(button.shadowRoot!.querySelector("a")?.getAttribute("href")).toBe(
      "/sales/daily-report/2026-11-20",
    );
    button.click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("dashboard-sales-screen")?.reportDay)
      .toBe("2026-11-20");
    expect(location.pathname).toBe("/sales/daily-report/2026-11-20");
    const range = () =>
      el
        .shadowRoot!.querySelector("dashboard-sales-screen")!
        .shadowRoot!.querySelector("wt-date-range-filter")!;
    range().dispatchEvent(
      new CustomEvent("wt-date-edit", { detail: { field: "from", value: "2026-11-10" } }),
    );
    await expect.poll(() => range().from?.value).toBe("2026-11-10");
    (bell(el) as AlertsBell).open();
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!.click();
    await expect.poll(() => range().from?.value).toBe("2026-11-20");
  });

  it.each([
    ["invoice_delivery", "invoice_delivery.uncertain"],
    ["bills", "bill.excess_refund"],
    ["bills", "bill.day_close_stuck"],
    ["bills", "bill.corrected_twice"],
    ["bills", "bill.collection_refund_owed"],
    ["bills", "bill.collection_refunded_elsewhere"],
    ["bills", "bill.returned_refund_uncorrected"],
    ["bills", "bill.returned_payment_conflict"],
    ["bills", "bill.refund_found"],
  ])("opens a filtered-out order from both %s alert surfaces", async (area, code) => {
    history.replaceState(null, "", "/orders/status/open");
    const orderId = "e518d75c-cecf-41c3-9919-48e1dc522d0d";
    const getOrder = vi.fn(() => new Promise(() => undefined));
    const api = alertsApi({
      getMe: vi.fn().mockResolvedValue(venueViewer(["report.view"])),
      getOrder,
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: code + ":sale",
            kind: "ongoing",
            code,
            params: { invoice: "FF-16", orderId, orderNumber: 42, amount: "10.00" },
            severity: "error",
            since: null,
            area,
            screen: "orders",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const orderDialog = () =>
      el
        .shadowRoot!.querySelector("dashboard-orders-screen")
        ?.shadowRoot!.querySelector("dashboard-order-detail-dialog");
    (bell(el) as AlertsBell).open();
    await flush(el);
    const button = firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!;
    const link = button.shadowRoot!.querySelector("a");
    expect(link?.getAttribute("href")).toBe(`/orders/order/${orderId}`);
    link!.focus();
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const click = new MouseEvent("click", {
        bubbles: true,
        composed: true,
        cancelable: true,
        ...modifier,
      });
      let leftToBrowser = false;
      button.addEventListener(
        "click",
        (event) => {
          leftToBrowser = !event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
      link!.dispatchEvent(click);
      expect(leftToBrowser).toBe(true);
      await flush(el);
      expect(panel(el).matches(":popover-open")).toBe(true);
      expect(link!.matches(":focus")).toBe(true);
      expect(location.pathname).toBe("/orders/status/open");
      expect(getOrder).not.toHaveBeenCalled();
    }
    await userEvent.click(link!);
    await vi.waitFor(() => expect(getOrder).toHaveBeenCalledExactlyOnceWith(orderId));
    expect(orderDialog()!.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
    expect(location.pathname).toBe(`/orders/order/${orderId}/status/open`);
    const closed = new Promise<void>((resolve) =>
      orderDialog()!.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(location.pathname).toBe("/orders/status/open");
    bell(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=alerts-see-all]")!.click();
    await flush(el);
    const goTo = () => {
      const table = el
        .shadowRoot!.querySelector("dashboard-alerts-screen")
        ?.shadowRoot!.querySelector("[data-test=open-alerts-table]")?.shadowRoot;
      return table ? firstInAlertRows(table, "[data-test=alert-go-to]") : null;
    };
    await vi.waitFor(() => expect(goTo()).not.toBeNull());
    const pageLink = goTo()!.shadowRoot!.querySelector("a");
    expect(pageLink?.getAttribute("href")).toBe(`/orders/order/${orderId}`);
    await userEvent.click(pageLink!);
    await vi.waitFor(() =>
      expect(orderDialog()?.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true),
    );
    expect(location.pathname).toBe(`/orders/order/${orderId}`);
  });

  it("opens the bills the box closed that night, and no others, from their alert", async () => {
    const night = "/orders/closed/box/from/2026-12-25/to/2026-12-25";
    const orderId = "e518d75c-cecf-41c3-9919-48e1dc522d0d";
    history.replaceState(null, "", `/orders/order/${orderId}/status/open/table/Terrace`);
    const listOrdersPage = vi.fn(() => new Promise(() => undefined));
    const api = alertsApi({
      getMe: vi.fn().mockResolvedValue(venueViewer(["report.view"])),
      getOrder: vi.fn(() => new Promise(() => undefined)),
      listOrdersPage,
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "incident:9",
            kind: "event",
            code: "bill.closed_at_day_end",
            params: { businessDay: "2026-12-25", count: 4 },
            severity: "warning",
            since: "2026-12-26T04:00:00.000Z",
            area: "bills",
            screen: "orders",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const see = firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!;
    expect(see.textContent).toBe("Ver las cuentas");
    expect(see.hasAttribute("data-keep-open")).toBe(true);
    const link = see.shadowRoot!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(night);
    link.click();
    await vi.waitFor(() => expect(location.pathname).toBe(night));
    await vi.waitFor(() =>
      expect(listOrdersPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          closedByBox: true,
          from: "2026-12-25",
          to: "2026-12-25",
          status: "all",
          table: undefined,
        }),
      ),
    );
  });

  it.each(["demo", "prepare"] as const)(
    "shows practice sales on Box status in %s without filing controls",
    async (onboardingIntent) => {
      history.replaceState(null, "", "/box-status");
      const api = alertsApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          onboardingIntent,
          sessionDefault: "en-GB",
          permissions: ["system.manage", "venue.view"],
        }),
        getBoxHealth: vi.fn().mockResolvedValue(
          boxHealthSample({
            filing: true,
            outbox: {
              waiting: 2,
              lastAcceptedAt: null,
              awaitingCertificate: onboardingIntent === "prepare",
            },
          }),
        ),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      const row = el
        .shadowRoot!.querySelector("dashboard-box-status-screen")!
        .shadowRoot!.querySelector("[data-test=row-tax]")!;
      expect(row.querySelector(".words")!.textContent!.trim()).toBe("Practice sales are not sent");
      expect(row.querySelector(".dot, [data-test=retry]")).toBeNull();
    },
  );

  it("offers Go to Box status on a low-disk alert to a session that manages the system, and opens the page", async () => {
    const api = alertsApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        sessionDefault: "en-GB",
        permissions: ["system.manage", "venue.view"],
      }),
      getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.unavailable" }),
      getBoxHealth: vi.fn().mockResolvedValue(boxHealthSample()),
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "storage.space_low",
            kind: "ongoing",
            code: "storage.space_low",
            params: { freeBytes: 1_000_000 },
            severity: "warning",
            since: "2026-09-14T12:00:00.000Z",
            area: "storage",
            screen: "box-status",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const goTo = firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!;
    expect(goTo.textContent!.trim()).toBe("Go to Box status");
    goTo.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-box-status-screen")).not.toBeNull();
    const box = el.shadowRoot!.querySelector("dashboard-box-status-screen")!;
    const name = box.shadowRoot!.querySelector<HTMLElement>("[data-test=row-disk] .name")!;
    await expect.poll(() => box.shadowRoot!.activeElement).toBe(name);
    name.blur();
    const scroll = vi.spyOn(name, "scrollIntoView");
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!.click();
    await flush(el);
    expect(box.shadowRoot!.activeElement).toBe(name);
    expect(scroll).toHaveBeenCalled();
    expect(location.pathname).toBe("/box-status/view/box/row/disk");
  });

  it("opens Box status at the Tax agency row from the alert that AEAT refused a sending", async () => {
    const api = alertsApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        sessionDefault: "en-GB",
        onboardingIntent: "live",
        permissions: ["fiscal.view", "system.manage", "venue.view"],
      }),
      getBoxNetwork: vi.fn().mockRejectedValue({ code: "box_host.unavailable" }),
      getBoxHealth: vi.fn().mockResolvedValue(
        boxHealthSample({
          outbox: { lastAcceptedAt: null, waiting: 2, awaitingCertificate: false },
        }),
      ),
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "fiscal.submission_delayed",
            kind: "ongoing",
            code: "fiscal.submission_delayed",
            params: { count: 2, hours: 0, refused: true, codigo: "4107", mensaje: "NIF unknown" },
            severity: "error",
            since: "2026-09-14T12:00:00.000Z",
            area: "fiscal",
            screen: "box-status",
          },
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-go-to]")!.click();
    await flush(el);
    expect(location.pathname).toBe("/box-status/view/selling/row/tax");
    const box = el.shadowRoot!.querySelector("dashboard-box-status-screen")!;
    const name = box.shadowRoot!.querySelector<HTMLElement>("[data-test=row-tax] .name")!;
    expect(name.textContent!.trim()).toBe("Tax agency");
    await expect.poll(() => box.shadowRoot!.activeElement).toBe(name);
  });

  it("does not open the Alerts screen for a staff session", async () => {
    history.replaceState(null, "", "/alerts");
    const api = alertsApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, roleIds: ["staff"], permissions: ["payment.take"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-alerts-screen")).toBeNull();
    expect(api.listAlerts).not.toHaveBeenCalled();
  });

  it("does not carry a Mark handled failure from an ended session onto the next one", async () => {
    let fail!: (error: unknown) => void;
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("7")] }),
      markIncidentHandled: vi.fn().mockReturnValue(
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!.click();
    // main.ts reports an expired session before the request's promise rejects.
    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: { code: "management_session.required" },
      }),
    );
    await flush(el);
    fail({ code: "management_session.required" });
    await flush(el);
    el.shadowRoot!.querySelector("dashboard-login-screen")!.dispatchEvent(
      new CustomEvent("logged-in", { bubbles: true, composed: true, detail: {} }),
    );
    await vi.waitFor(() => expect(bell(el)).not.toBeNull());
    await flush(el);
    expect(bell(el)!.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("clears the pop-up, the bell's error and a pending Mark handled on logout", async () => {
    const liveData = new LiveData();
    let current = [alert("1")];
    const api = alertsApi({
      liveData,
      listAlerts: vi.fn(async () => ({ visible: true, alerts: current })),
      markIncidentHandled: vi
        .fn()
        .mockRejectedValueOnce({ code: "alert.not_found" })
        .mockReturnValue(new Promise(() => undefined)),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    const logOutAndIn = async () => {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
      await flush(el);
      el.shadowRoot!.querySelector("dashboard-login-screen")!.dispatchEvent(
        new CustomEvent("logged-in", { bubbles: true, composed: true, detail: {} }),
      );
      await vi.waitFor(() => expect(bell(el)).not.toBeNull());
      await flush(el);
      await (bell(el) as AlertsBell).updateComplete;
    };
    const handle = () => firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!;
    await flush(el);
    current = [alert("1"), alert("2")];
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));
    handle().click();
    await vi.waitFor(() =>
      expect(bell(el)!.shadowRoot!.querySelector("[role=alert]")).not.toBeNull(),
    );

    await logOutAndIn();
    expect(toast(el).open).toBe(false);
    expect(bell(el)!.shadowRoot!.querySelector("[role=alert]")).toBeNull();

    handle().click();
    await vi.waitFor(() => expect(handle().hasAttribute("loading")).toBe(true));
    await logOutAndIn();
    expect(handle().hasAttribute("loading")).toBe(false);
  });

  it("removes the bell when a re-check finds the session is now staff", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({ ...meResponse, sessionDefault: "en-GB" })
      .mockResolvedValue({
        ...meResponse,
        sessionDefault: "en-GB",
        roleIds: ["staff"],
        permissions: ["payment.take"],
      });
    const api = alertsApi({
      getMe,
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(bell(el)).not.toBeNull();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(getMe).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-my-schedule-screen")).not.toBeNull();
    expect(bell(el)).toBeNull();
  });

  it("drops a Mark handled failure that lands after a re-check found the session is now staff", async () => {
    let fail!: (error: unknown) => void;
    const manager = { ...meResponse, sessionDefault: "en-GB" };
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(manager)
      .mockResolvedValueOnce({ ...manager, roleIds: ["staff"], permissions: ["payment.take"] })
      .mockResolvedValue(manager);
    const api = alertsApi({
      getMe,
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("7")] }),
      markIncidentHandled: vi.fn().mockReturnValue(
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!.click();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(getMe).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(bell(el)).toBeNull();
    fail({ code: "alert.not_found" });
    await flush(el);
    // Back to a manager: the same session, so only the alerts reset can tell the failure is stale.
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(getMe).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(bell(el)).not.toBeNull());
    await flush(el);
    await (bell(el) as AlertsBell).updateComplete;
    expect(bell(el)!.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(
      firstInAlertRows(bell(el)!.shadowRoot!, "[data-test=alert-handle]")!.hasAttribute("loading"),
    ).toBe(false);
  });

  it("forgets the previous session's alerts on logout", async () => {
    const api = alertsApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
    await flush(el);
    // The next session's first alerts read fails, so anything the bell shows is left over.
    (api as unknown as { listAlerts: unknown }).listAlerts = vi
      .fn()
      .mockRejectedValue({ code: "server.internal" });
    el.shadowRoot!.querySelector("dashboard-login-screen")!.dispatchEvent(
      new CustomEvent("logged-in", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=account-menu]")).not.toBeNull();
    expect(bell(el)).toBeNull();
  });
});

describe("dashboard-app: session signals", () => {
  const DEADLINE_KEY = "waitron-management-session-deadline";
  const notice = (el: DashboardApp) =>
    login(el)
      ?.shadowRoot!.querySelector<HTMLElement>(".notice, .form-message[role=alert]")
      ?.textContent?.trim() ?? null;
  const sessionInvalid = (code: string) =>
    window.dispatchEvent(new CustomEvent("waitron-session-invalid", { detail: { code } }));
  const otherTabDeadline = (newValue: string | null, key = DEADLINE_KEY) =>
    window.dispatchEvent(new StorageEvent("storage", { key, newValue }));

  async function signedIn(overrides: Record<string, unknown> = {}) {
    const api = stubApi(overrides);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(overview(el)).not.toBeNull();
    return { el, api };
  }

  /** Makes the next visibility change read as the tab coming back into view. */
  function tabVisible(): void {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  it("stays signed in when a request reports a code that is not about the session", async () => {
    const { el } = await signedIn();
    sessionInvalid("menu.not_found");
    await flush(el);
    expect(overview(el)).not.toBeNull();
    expect(login(el)).toBeNull();
  });

  it.each(["management_session.required", "management_session.expired"])(
    "sends the submitted password once after a late initial session reply of %s",
    async (code) => {
      const sessionEpoch = createSessionEpoch();
      const sessionGeneration = sessionEpoch.current;
      const signals = createSessionSignals({ sessionGeneration });
      const probe = deferred<Response>();
      const config = deferred<{ configured: boolean }>();
      const client = new DashboardApi(
        "",
        () => probe.promise,
        signals.reportError,
        signals.reportActivity,
        false,
        { sessionGeneration },
      );
      const initial = client.getMe();
      const api = stubApi({
        getMe: vi.fn().mockReturnValueOnce(initial).mockResolvedValue(meResponse),
        getGoogleConfig: () => config.promise,
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, sessionEpoch });
      await flush(el);
      const screen = login(el)!;
      const email = "manager@example.com";
      const password = "correct horse battery";
      Object.assign(screen, { email, step: "password", password });
      await flush(el);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
      probe.resolve(new Response(JSON.stringify({ error: { code } }), { status: 401 }));
      await expect(initial).rejects.toMatchObject({ code });
      await flush(el);
      expect(api.login).not.toHaveBeenCalled();
      if (code === "management_session.expired") expect(notice(el)).toBe(codeMessage(code));
      config.resolve({ configured: false });
      await flush(el);
      expect(api.login).toHaveBeenCalledExactlyOnceWith({ email, password });
      await expect.poll(() => overview(el)).not.toBeNull();
    },
  );

  it("returns to login with the suspension notice when the person is suspended", async () => {
    const { el } = await signedIn();
    sessionInvalid("person.suspended");
    await flush(el);
    expect(notice(el)).toBe(codeMessage("person.suspended"));
  });

  it("returns to login with the reset notice when the box was reset", async () => {
    const { el } = await signedIn();
    sessionInvalid("node.reset");
    await flush(el);
    expect(overview(el)).toBeNull();
    expect(notice(el)).toBe(codeMessage("node.reset"));
  });

  it("drops the old venue's name from the banner when the box was reset", async () => {
    const { el, api } = await signedIn();
    expect(venueName(el)!.textContent).toBe("Deli Test SL");
    vi.mocked(api.getLocales).mockRejectedValue({ code: "node.reset" });
    sessionInvalid("node.reset");
    await flush(el);
    expect(notice(el)).toBe(codeMessage("node.reset"));
    expect(venueName(el)!.textContent).toBe("");
  });

  it("reads the venue's name afresh when returning to login", async () => {
    let name = "Deli Test SL";
    let cached: Promise<unknown> | undefined;
    const { el } = await signedIn({
      getLocales: vi.fn(
        () =>
          (cached ??= Promise.resolve({
            locales: [{ code: "es-ES", label: "Español" }],
            venueDefault: "es-ES",
            loginDefault: "es-ES",
            venueName: name,
          })),
      ),
      forgetLocales: vi.fn(() => (cached = undefined)),
    });
    name = "Renamed SL";
    sessionInvalid("management_session.expired");
    await flush(el);
    await vi.waitFor(() => expect(venueName(el)!.textContent).toBe("Renamed SL"));
  });

  it("shows the reset notice when the box was reset while signed out", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) }),
    });
    await flush(el);
    expect(login(el)).not.toBeNull();
    sessionInvalid("node.reset");
    await flush(el);
    expect(notice(el)).toBe(codeMessage("node.reset"));
  });

  it("keeps the sign-in page's address when a no-session refusal arrives while signed out", async () => {
    history.replaceState(null, "", "/staff");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      }),
    });
    await flush(el);
    expect(login(el)).not.toBeNull();
    sessionInvalid("management_session.required");
    await flush(el);
    expect(notice(el)).toBeNull();
    expect(location.pathname).toBe("/staff");
  });

  it("explains a second expiry after the first was cleared and the person signed back in", async () => {
    const { el } = await signedIn();
    const code = "management_session.expired";
    sessionInvalid(code);
    await flush(el);
    expect(notice(el)).toBe(codeMessage(code));
    login(el)!
      .shadowRoot!.querySelector("wt-input")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "owner@example.com" } }));
    await flush(el);
    expect(notice(el)).toBeNull();
    login(el)!.dispatchEvent(
      new CustomEvent("logged-in", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(overview(el)).not.toBeNull();
    sessionInvalid(code);
    await flush(el);
    expect(notice(el)).toBe(codeMessage(code));
  });

  it("returns to login on a no-session refusal in a session signed into after a sign-out", async () => {
    const { el } = await signedIn();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
    await flush(el);
    expect(login(el)).not.toBeNull();
    login(el)!.dispatchEvent(
      new CustomEvent("logged-in", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(overview(el)).not.toBeNull();
    sessionInvalid("management_session.required");
    await flush(el);
    expect(overview(el)).toBeNull();
    expect(login(el)).not.toBeNull();
  });

  it.each(["management_session.expired", "person.suspended"])(
    "explains a %s refusal that ends the session while the add-a-passkey offer shows",
    async (code) => {
      const signals = createSessionSignals();
      const real = new DashboardApi(
        "",
        async () => new Response(JSON.stringify({ error: { code } }), { status: 401 }),
        signals.reportError,
        signals.reportActivity,
      );
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: stubApi({
          getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
          login: vi.fn().mockResolvedValue({ personId: "p1", offerPasskey: true }),
          passkeyOfferSeen: vi.fn(() => real.passkeyOfferSeen()),
        }),
      });
      await flush(el);
      const screen = login(el)!;
      Object.assign(screen, {
        email: "manager@example.com",
        step: "password",
        password: "correct horse battery",
      });
      await flush(el);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
      await flush(el);
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=skip-passkey]")!.click();
      await flush(el);
      await flush(el);
      expect(login(el)).toBe(screen);
      expect(notice(el)).toBe(codeMessage(code));
    },
  );

  it.each(["management_session.required", "management_session.expired", "person.suspended"])(
    "keeps the reset notice when %s arrives after it",
    async (code) => {
      const { el } = await signedIn();
      sessionInvalid("node.reset");
      await flush(el);
      sessionInvalid(code);
      await flush(el);
      expect(notice(el)).toBe(codeMessage("node.reset"));
      expect(login(el)!.shadowRoot!.querySelector("[data-test=reload]")).not.toBeNull();
    },
  );

  it("does not re-check a signed-out tab when it comes back into view", async () => {
    const getMe = vi.fn().mockRejectedValue({ code: "management_session.required" });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    expect(login(el)).not.toBeNull();
    tabVisible();
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(1);
  });

  it("broadcasts no session deadline for activity before anyone has signed in", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) }),
    });
    await flush(el);
    window.dispatchEvent(new Event("waitron-session-active"));
    expect(localStorage.getItem(DEADLINE_KEY)).toBeNull();
  });

  it("ignores another tab's storage writes that are not the session deadline", async () => {
    const { el } = await signedIn();
    otherTabDeadline("0", "some-other-key");
    await flush(el);
    expect(overview(el)).not.toBeNull();
  });

  it.each([
    ["ended the session", "0"],
    ["wrote an unreadable deadline", "not-a-number"],
    ["removed the deadline", null],
  ])("returns to login when another tab %s", async (_what, value) => {
    const { el } = await signedIn();
    otherTabDeadline(value);
    // Before any timer can run: the return is immediate, not a deadline scheduled for "now".
    await el.updateComplete;
    expect(notice(el)).toBe(codeMessage("management_session.expired"));
  });

  it("follows another tab's later deadline instead of its own", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue({ ...meResponse, sessionExpiresInSeconds: 1 }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(overview(el)).not.toBeNull();
      otherTabDeadline(String(Date.now() + 5_000));
      await vi.advanceTimersByTimeAsync(4_999);
      await el.updateComplete;
      expect(overview(el)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      expect(notice(el)).toBe(codeMessage("management_session.expired"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores another tab's deadline while signed out", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) }),
    });
    await flush(el);
    otherTabDeadline("0");
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(notice(el)).toBeNull();
  });

  it.each([
    ["no notice when the box requires sign-in", "management_session.required", null],
    [
      "the suspension notice when the re-check finds a suspension",
      "person.suspended",
      "person.suspended",
    ],
  ])("a signed-in tab's failed re-check returns to login with %s", async (_what, code, shown) => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({ ...meResponse })
      .mockRejectedValueOnce({ code });
    const { el } = await signedIn({ getMe });
    tabVisible();
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(login(el)).not.toBeNull();
    expect(notice(el)).toBe(shown === null ? null : codeMessage(shown));
  });

  it("leaves the manager page if invoice-only access cannot be confirmed", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(meResponse)
      .mockRejectedValue({ code: "connection.failed" });
    const { el } = await signedIn({ getMe });
    sessionInvalid("authorization.inspection_only");
    tabVisible();
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(overview(el)).toBeNull();
  });

  it("keeps the profile when the read after saving it fails", async () => {
    history.replaceState(null, "", "/profile");
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(meResponse)
      .mockRejectedValueOnce({ code: "connection.failed" });
    const { el } = await signedIn({ getMe });
    const profile = el.shadowRoot!.querySelector("dashboard-profile-screen")!;
    profile.dispatchEvent(new Event("profile-updated"));
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(profile.isConnected).toBe(true);
  });

  it("reads changed invoice-only access once the box answers again", async () => {
    const liveData = new LiveData();
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(meResponse)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ ...meResponse, permissions: ["invoice.inspect"] });
    const { el } = await signedIn({ getMe, liveData });
    tabVisible();
    await flush(el);
    liveData.refresh();
    await flush(el);
    expect(getMe).toHaveBeenLastCalledWith({ passive: true });
    expect(el.shadowRoot!.querySelector("dashboard-tax-office-screen")).not.toBeNull();
  });

  it("does not repeat a failed retry on later live refreshes", async () => {
    const liveData = new LiveData();
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(meResponse)
      .mockRejectedValue({ code: "connection.failed" });
    const { el } = await signedIn({ getMe, liveData });
    tabVisible();
    await flush(el);
    liveData.refresh();
    await flush(el);
    liveData.refresh();
    await flush(el);
    expect(getMe).toHaveBeenCalledTimes(3);
    expect(overview(el)).not.toBeNull();
  });

  it("drops a re-check failure that lands after the session has already ended", async () => {
    let fail!: (error: unknown) => void;
    const getMe = vi
      .fn()
      .mockResolvedValueOnce({ ...meResponse })
      .mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    const { el } = await signedIn({ getMe });
    tabVisible();
    sessionInvalid("management_session.expired");
    await flush(el);
    fail({ code: "person.suspended" });
    await flush(el);
    expect(notice(el)).toBe(codeMessage("management_session.expired"));
  });
});

describe("dashboard-app: optional pages", () => {
  const pages =
    "payments disabled cloud bookings box-status box-status/view/box modules backup backup/view/scheduled invalid email smtp";
  it.each(pages.split(" "))("explains %s in safe mode", async (screen) => {
    const { frontReads, scheduled, place, CLOUD_ENDED } =
      await import("./testing/backup-answers-fixture.js");
    const mode = screen === "smtp" ? "smtp" : "unconfigured";
    const route =
      screen === "disabled" ? "payments" : ["smtp", "invalid"].includes(screen) ? "email" : screen;
    history.replaceState(null, "", "/" + route);
    const settings = screen === "invalid" ? { server: "smtp.test" } : null;
    const stopped = { category: "module", enabled: true, applied: false };
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        ...frontReads({ status: scheduled([place("cloud", CLOUD_ENDED)], { cloud: true }) }),
        getMe: async () => ({
          ...meResponse,
          sessionDefault: "en-GB",
          safeMode: true,
          safeModeParts:
            screen === "disabled" ? ["cloud"] : ["payments", "bookings", "orders", "cloud"],
          permissions: [...meResponse.permissions, "payments.providers.manage"],
          stoppedModules: screen === "disabled" ? [] : ["bookings", "payments"],
          modules: ["venue-service"],
        }),
        listModules: async () => [
          ...["bookings", "payments"].map((id) => ({ id, ...stopped })),
          { id: "stripe", category: "card-provider", enabled: true },
        ],
        getBoxHealth: async () =>
          boxHealthSample({
            readers: [],
            ...(screen === "box-status/view/box" ? { stream: { state: "off" as const } } : {}),
          }),
        listReaders: async () => [],
        listPaymentProviders: async () => [],
        getEmailInbox: async () => ({ mode, count: 0, messages: [] }),
        getEmailSettings: async () => ({ mode, editable: true, settings }),
        getEmailFailures: async () => null,
      }),
      request: async () => new Promise<never>(() => {}),
    });
    await flush(el);
    expect(navItem(el, route.split("/")[0]!)?.getAttribute("aria-current")).toBe("page");
    const root = el.shadowRoot!;
    if (screen === "disabled") {
      expect(navItem(el, "bookings")).toBeNull();
      expect(root.querySelector("dashboard-payments-screen")).not.toBeNull();
      return;
    }
    if (screen.startsWith("box-status")) {
      const box = root.querySelector("dashboard-box-status-screen")!.shadowRoot!;
      const row = () => box.querySelector("[data-test=row-bucket]");
      const paused = screen === "box-status/view/box";
      await expect
        .poll(() => row()?.textContent)
        .toContain(paused ? "Off in safe mode." : "Up to date");
      expect(!!row()?.querySelector(".dot")).toBe(!paused);
      return;
    }
    const off = page.getByText("Off in safe mode.", { exact: true });
    if (route === "email" && screen !== "email") {
      const key = screen === "smtp" ? "email.smtp" : "email.settings.invalid_sender";
      await expect.element(page.getByText(t(key))).toBeVisible();
      expect(off.elements()).toHaveLength(0);
      return;
    }
    await expect.element(off.first(), { timeout: 1500 }).toBeVisible();
    if (screen === "backup") {
      expect(page.getByText(t("backup.run_now")).elements()).toHaveLength(0);
      const backup = root.querySelector("dashboard-backup-screen")!.shadowRoot!;
      const front = backup.querySelector("dashboard-backup-front")!.shadowRoot!;
      expect(front.querySelector("[data-test=backup-first-line]")?.textContent).toContain(
        "Backups",
      );
      expect(
        front.querySelector("[data-test=backup-first-line]")!.parentElement!.querySelector(".act"),
      ).toBeNull();
    }
    if (screen === "email")
      expect(off.first().element().parentElement?.textContent).toContain("Waitron Cloud");
    if (["payments", "cloud", "bookings"].includes(screen)) {
      const style = getComputedStyle(el.shadowRoot!.querySelector("main h1")!);
      expect([style.marginTop, style.fontSize]).toEqual(["0px", "22px"]);
    }
    if (screen === "modules") {
      expect(off.elements()).toHaveLength(3);
      const modules = root.querySelector("dashboard-modules-screen")!.shadowRoot!;
      const table = modules.querySelector("wt-data-table")!.shadowRoot!;
      expect(table.querySelector("[data-test=switch-stripe]")).toBeNull();
      expect(page.getByText("Waiting for restart").elements()).toHaveLength(0);
    }
    for (const key of ["backup.fault.cloud_disconnected.first", "email.unconfigured"] as const)
      expect(page.getByText(t(key)).elements()).toHaveLength(0);
  });
});

describe("dashboard-app: safe mode", () => {
  const fullMessage = () =>
    t("mode.safe.message").replace(
      "{off}",
      [
        t("mode.safe.without.payments"),
        t("mode.safe.without.bookings"),
        t("mode.safe.without.orders"),
      ].join(", ") +
        " " +
        t("mode.safe.join") +
        " " +
        "Waitron Cloud",
    );
  const all = ["payments", "bookings", "orders", "cloud"];
  async function select(root: ShadowRoot, index = 0) {
    root
      .querySelectorAll("[data-test=box-restart-dialog] wt-switch")
      [index]!.shadowRoot!.querySelector("input")!
      .click();
    await flush(root.host as DashboardApp);
  }
  async function mount(
    admin: boolean,
    safeMode = true,
    safeModeParts = all,
    safeModeFailure?: { parts: string[]; stopped: boolean },
  ) {
    const endSafeMode = vi.fn().mockResolvedValue(undefined);
    const getMe = vi.fn();
    const permissions = admin ? [...meResponse.permissions, "node.manage"] : meResponse.permissions;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: getMe.mockResolvedValue({
          ...meResponse,
          permissions,
          safeMode,
          safeModeParts: safeMode ? safeModeParts : undefined,
          safeModeFailure,
        }),
        endSafeMode,
      }),
      request: stubRequest,
    });
    await flush(el);
    const root = el.shadowRoot!;
    const bar = root.querySelector("wt-banner[data-test=safe-mode]");
    return { el, root, bar, endSafeMode, getMe };
  }

  it("drops the restart offer on a returning stream after another Dashboard finished", async () => {
    const liveData = new LiveData();
    const { streams, liveUpdates } = streamsOver(liveData);
    const getMe = vi.fn().mockResolvedValue({
      ...meResponse,
      safeMode: true,
      safeModeParts: all,
      permissions: [...meResponse.permissions, "node.manage"],
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ liveData, getMe }),
      liveUpdates,
    });
    await flush(el);
    await flush(el);
    const bar = () => el.shadowRoot!.querySelector("[data-test=safe-mode]");
    expect(bar()).not.toBeNull();
    const stream = streams.at(-1)!;
    stream.dispatchEvent(new Event("error"));
    await flush(el);
    getMe.mockResolvedValue(meResponse);
    stream.dispatchEvent(new Event("open"));
    await expect.poll(bar).toBeNull();
    const back = streams.at(-1)!;
    back.dispatchEvent(new Event("error"));
    await flush(el);
    getMe.mockResolvedValue({ ...meResponse, safeMode: true, safeModeParts: ["bookings"] });
    back.dispatchEvent(new Event("open"));
    await expect
      .poll(() => bar()?.getAttribute("message"))
      .toContain(t("mode.safe.without.bookings"));
  });

  it.each([{ code: "connection.failed" }, { code: "server.internal", status: 404 }])(
    "keeps the session and explains a failed read when choosing parts ($code)",
    async (error) => {
      const { el, root, bar, getMe } = await mount(true);
      getMe.mockRejectedValueOnce(error);
      bar!.shadowRoot!.querySelector("wt-button")!.click();
      await flush(el);
      expect(root.querySelector("[data-test=safe-mode]")).not.toBeNull();
      const dialog = root.querySelector("[data-test=box-restart-dialog]");
      expect(dialog).not.toBeNull();
      expect(dialog!.querySelectorAll("wt-switch")).toHaveLength(4);
      expect(dialog!.querySelector("[data-test=box-restart-confirm]")).toHaveProperty(
        "disabled",
        true,
      );
      const actions = dialog!.querySelector("wt-form-actions");
      expect(actions).toHaveProperty("error", codeMessage("connection.failed"));
      await select(root);
      expect(actions).toHaveProperty("error", "");
    },
  );

  it("accepts a changed list without waiting to see the box go away", async () => {
    const { el, root, bar, getMe } = await mount(true);
    bar!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    await select(root);
    root.querySelector<HTMLElement>("[data-test=box-restart-confirm]")!.click();
    await flush(el);
    getMe.mockResolvedValue({
      ...meResponse,
      permissions: [...meResponse.permissions, "node.manage"],
      safeMode: true,
      safeModeParts: all.slice(1),
    });
    await expect
      .poll(() => bar!.getAttribute("message"), { timeout: 4000 })
      .toContain(t("mode.safe.without.bookings"));
  });

  it("refreshes the held parts before opening the window after another restart", async () => {
    const { el, root, bar, getMe } = await mount(true);
    getMe.mockResolvedValue({
      ...meResponse,
      permissions: ["node.manage", ...meResponse.permissions],
      safeMode: true,
      safeModeParts: ["orders"],
    });
    bar!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    const switches = root.querySelectorAll("[data-test=box-restart-dialog] wt-switch");
    expect(switches).toHaveLength(1);
    expect(switches[0]).toHaveProperty("description", "");
  });

  it("selects Cloud with orders, clears orders with Cloud and submits just the remaining choice", async () => {
    const { el, root, bar, endSafeMode } = await mount(
      true,
      true,
      ["bookings", "orders", "cloud"],
      { parts: ["orders", "cloud"], stopped: false },
    );
    expect.soft(bar?.getAttribute("message")).toContain(t("mode.safe.uncertain"));
    bar!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    const switches = () =>
      Array.from(
        root.querySelectorAll("[data-test=box-restart-dialog] wt-switch"),
        (item) => item.shadowRoot!.querySelector("input")!.checked,
      );
    const confirm = root.querySelector<HTMLElement>("[data-test=box-restart-confirm]")!;
    expect(confirm).toHaveProperty("disabled", true);
    expect.soft(confirm).toHaveProperty("variant", "secondary");
    expect
      .soft(root.querySelectorAll("wt-switch")[1])
      .toHaveProperty("description", t("mode.safe.needs_cloud"));
    expect(switches()).toEqual([false, false, false]);
    await select(root, 1);
    expect(confirm).toHaveProperty("variant", "primary");
    expect(switches()).toEqual([false, true, true]);
    await select(root);
    expect(root.querySelector("[data-test=box-restart-what]")?.textContent).toBe(
      t("mode.safe.all"),
    );
    await select(root, 2);
    expect(switches()).toEqual([true, false, false]);
    confirm.click();
    await flush(el);
    expect(endSafeMode).toHaveBeenCalledExactlyOnceWith(["bookings"]);
  });

  it("names the single part tried before an early stop", async () => {
    const { bar } = await mount(true, true, ["bookings"], { parts: ["bookings"], stopped: true });
    expect(bar?.getAttribute("message")).toBe(
      t("mode.safe.stopped").replace("{on}", t("mode.safe.with.bookings")) +
        " " +
        t("mode.safe.return").replace("{off}", t("mode.safe.without.bookings")),
    );
  });

  it("clears the banner when the administrator disables the last paused module", async () => {
    history.replaceState(null, "", "/modules");
    const me = {
      ...meResponse,
      permissions: [...meResponse.permissions, "person.admin", "payments.providers.manage"],
      modules: ["venue-service", "payments"],
    };
    let enabled = true;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getMe: async () =>
          enabled
            ? { ...me, safeMode: true, safeModeParts: ["bookings"], stoppedModules: ["bookings"] }
            : me,
        listModules: async () => [
          { id: "bookings", category: "module", enabled, applied: false, revision: 1 },
          { id: "payments", category: "module", enabled: true, applied: true, revision: 1 },
          { id: "stripe", category: "card-provider", enabled: true },
        ],
        listPaymentProviders: async () => [],
        listReaders: async () => [],
        setModuleState: async () => {
          enabled = !enabled;
          return { enabled, applied: false, revision: 2 };
        },
      }),
      request: stubRequest,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=safe-mode]")).not.toBeNull();
    const modules = root.querySelector("dashboard-modules-screen")!.shadowRoot!;
    const table = modules.querySelector("wt-data-table")!.shadowRoot!;
    expect(table.querySelector("[data-test=switch-stripe]")).not.toBeNull();
    table.querySelector<HTMLElement>("[data-test=switch-bookings]")!.click();
    await flush(el);
    modules.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
    await expect.poll(() => root.querySelector("[data-test=safe-mode]")).toBeNull();
    table.querySelector<HTMLElement>("[data-test=switch-bookings]")!.click();
    await flush(el);
    modules.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
    await expect.poll(() => root.querySelector("[data-test=safe-mode]")).not.toBeNull();
  });

  it("omits the warning on a normal start", async () => {
    expect((await mount(true, false)).bar).toBeNull();
  });

  it("asks a manager for an administrator sign-in in place", async () => {
    const { el, root, bar, endSafeMode, getMe } = await mount(false);
    expect(bar).not.toBeNull();
    bar!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    expect(root.querySelector("wt-dialog[data-test=permission-sign-in]")).toHaveProperty(
      "heading",
      es["permission_sign_in.admin"].replace("{action}", es["mode.safe.end"].toLowerCase()),
    );
    expect(root.querySelector("[data-test=box-restart-dialog]")).toBeNull();
    getMe.mockResolvedValue({
      ...meResponse,
      safeMode: true,
      safeModeParts: all,
      personId: "admin",
      permissions: ["venue.view", "node.manage"],
    });
    emitLoggedIn(login(el)!);
    await expect.poll(() => root.querySelector("[data-test=box-restart-dialog]")).not.toBeNull();
    expect(endSafeMode).not.toHaveBeenCalled();
  });

  it("keeps checking after offering Reload", { timeout: 20000 }, async () => {
    const { el, root, bar, getMe } = await mount(true);
    el.reload = vi.fn();
    bar!.shadowRoot!.querySelector("wt-button")!.click();
    await flush(el);
    await select(root);
    root.querySelector<HTMLElement>("[data-test=box-restart-confirm]")!.click();
    await flush(el);
    getMe.mockRejectedValue({ code: "server.internal", status: 404 });
    let recovery = false;
    el.request = async (path, method) =>
      path === "/recovery-api/status" && method === "GET"
        ? ({ level: recovery ? "recovery" : "normal", failures: 1 } as never)
        : stubRequest(path, method);
    await expect.poll(() => getMe.mock.calls.length, { timeout: 3500 }).toBeGreaterThan(1);
    expect(bar!.getAttribute("message")).toBe(t("box_status.restart.done"));
    expect(bar!.shadowRoot!.querySelector("wt-button")).toBeNull();
    recovery = true;
    await expect
      .poll(() => bar!.getAttribute("message"), { timeout: 3500 })
      .toBe(t("mode.safe.failed"));
    expect(overview(el)).not.toBeNull();
    expect(el.reload).not.toHaveBeenCalled();
    expect(bar!.getAttribute("action-label")).toBe(t("update.reload"));
    const pending = deferred<never>();
    const check = vi.fn(() => pending.promise);
    el.request = check;
    await expect.poll(() => check.mock.calls.length, { timeout: 3500 }).toBe(1);
    el.requestUpdate();
    await el.updateComplete;
    const link = bar!.shadowRoot!.querySelector("wt-button")?.shadowRoot!.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/");
    const navigate = vi.fn((event: Event) => event.preventDefault());
    link!.addEventListener("click", navigate, { once: true });
    link!.click();
    expect(navigate).toHaveBeenCalledOnce();
    pending.resolve({ level: "recovery" } as never);
    getMe.mockRejectedValue({ code: "connection.failed" });
    await expect
      .poll(() => bar!.getAttribute("message"), { timeout: 3500 })
      .toBe(t("box_status.restart.done"));
    expect(bar!.shadowRoot!.querySelector("wt-button")).toBeNull();
    getMe.mockResolvedValue(meResponse);
    await expect.poll(() => bar!.isConnected, { timeout: 3500 }).toBe(false);
  });

  it("returns keyboard focus to the choice on Cancel", async () => {
    const { el, root, bar } = await mount(true);
    const button = bar!.shadowRoot!.querySelector("wt-button")!;
    button.focus();
    button.click();
    await flush(el);
    root.querySelector<HTMLElement>("[data-test=box-restart-stop]")!.click();
    await flush(el);
    expect(bar!.shadowRoot!.activeElement).toBe(button);
  });

  it.each([true, false])(
    "lets an administrator stop, retry and see the box back (safe mode %s)",
    async (safeMode) => {
      const { el, root, bar, endSafeMode, getMe } = await mount(true);
      expect(bar?.closest(".banner-row")).toBeTruthy();
      expect(bar?.getAttribute("tone")).toBe("warning");
      expect(bar?.getAttribute("message")).toBe(fullMessage());
      const ask = async () => {
        bar!.shadowRoot!.querySelector("wt-button")!.click();
        await flush(el);
        expect(root.querySelector("[data-test=box-restart-what]")?.textContent).toBe(
          t("mode.safe.restart"),
        );
      };
      await ask();
      root.querySelector<HTMLElement>("[data-test=box-restart-stop]")!.click();
      await flush(el);
      expect(endSafeMode).not.toHaveBeenCalled();
      await ask();
      const confirm = () =>
        root.querySelector<HTMLElement>("[data-test=box-restart-confirm]")!.click();
      await select(root);
      endSafeMode.mockRejectedValueOnce({ code: "node.read_only" });
      confirm();
      await flush(el);
      expect(
        root.querySelector("[data-test=box-restart-dialog]")?.shadowRoot?.textContent,
      ).toContain(t("mode.safe.read_only"));
      confirm();
      await flush(el);
      expect(endSafeMode).toHaveBeenCalledTimes(2);
      expect(root.querySelector("[data-test=safe-mode]")?.getAttribute("message")).toBe(
        t("box_status.restart.done"),
      );
      if (safeMode) getMe.mockRejectedValueOnce({ code: "server.internal", status: 404 });
      else
        getMe.mockResolvedValueOnce({
          ...meResponse,
          permissions: [...meResponse.permissions, "node.manage"],
          safeMode: true,
          safeModeParts: all,
        });
      getMe.mockRejectedValueOnce({ code: "connection.failed" }).mockResolvedValue({
        ...meResponse,
        permissions: [...meResponse.permissions, "node.manage"],
        safeMode,
        safeModeParts: safeMode ? all : undefined,
      });
      await expect
        .poll(() => root.querySelector("[data-test=safe-mode]")?.getAttribute("message"), {
          timeout: 9500,
        })
        .toBe(safeMode ? fullMessage() : undefined);
      expect(overview(el)).not.toBeNull();
    },
  );
});

describe("dashboard-app: build updates", () => {
  type Banner = HTMLElement & { message: string; actionLabel: string };
  const bar = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<Banner>("wt-banner[data-test=update-bar]");
  const updated = () => window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
  const sessionInvalid = (code: string) =>
    window.dispatchEvent(new CustomEvent("waitron-session-invalid", { detail: { code } }));

  async function signedIn() {
    const reload = vi.fn();
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi(),
      request: stubRequest,
      reload,
    });
    await flush(el);
    expect(overview(el)).not.toBeNull();
    return { el, reload };
  }

  async function signedOut() {
    const reload = vi.fn();
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) }),
      request: stubRequest,
      reload,
    });
    await flush(el);
    expect(login(el)).not.toBeNull();
    return { el, reload };
  }

  it("shows no update bar while the server's build has not changed", async () => {
    const { el } = await signedIn();
    expect(bar(el)).toBeNull();
  });

  it("shows the update bar under the banner once the server reports another build", async () => {
    const { el } = await signedIn();
    updated();
    await flush(el);
    expect(bar(el)!.message).toBe("Waitron se ha actualizado.");
    expect(bar(el)!.actionLabel).toBe("Recargar");
    // The bar fills its live region two animation frames after it is drawn.
    await vi.waitFor(() =>
      expect(bar(el)!.shadowRoot!.querySelector(".message")!.textContent).toBe(
        "Waitron se ha actualizado.",
      ),
    );
    expect(bar(el)!.closest(".banner-row")).not.toBeNull();
    expect(
      bar(el)!.compareDocumentPosition(el.shadowRoot!.querySelector("[data-test=brand-banner]")!) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  it("words the bar in English for an English page", async () => {
    const { el } = await signedIn();
    setLocale("en-GB");
    updated();
    await flush(el);
    expect(bar(el)!.message).toBe("Waitron was updated.");
    expect(bar(el)!.actionLabel).toBe("Reload");
  });

  it("shows the bar on the sign-in page too", async () => {
    const { el } = await signedOut();
    updated();
    await flush(el);
    expect(bar(el)).not.toBeNull();
  });

  it.each(["before", "after"] as const)(
    "shows the reset notice and no update bar when the reset arrives %s the new build",
    async (order) => {
      const { el } = await signedIn();
      if (order === "before") sessionInvalid("node.reset");
      updated();
      if (order === "after") sessionInvalid("node.reset");
      await flush(el);
      expect(bar(el)).toBeNull();
      expect(login(el)!.shadowRoot!.querySelector("[data-test=reload]")).not.toBeNull();
    },
  );

  it("reloads the page when Reload is pressed", async () => {
    const { el, reload } = await signedIn();
    updated();
    await flush(el);
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(
      bar(el)!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!,
    );
    expect(reload).toHaveBeenCalledOnce();
  });

  it("stops listening once taken off the page", async () => {
    const { el } = await signedIn();
    el.remove();
    updated();
    await el.updateComplete;
    expect((el as unknown as { updateAvailable: boolean }).updateAvailable).toBe(false);
  });
});

describe("dashboard-app: remaining faces and shell controls", () => {
  // Reads that never answer: each face below is asserted mounted, not loaded.
  const pending = () => vi.fn(() => new Promise(() => undefined));
  const faceApi = () =>
    stubApi({
      listProducts: pending(),
      listDeviceProfiles: pending(),
      getBackupStatus: pending(),
      getStreamSettings: pending(),
      getCloudStatus: pending(),
      getEmailInbox: pending(),
      listPaymentProviders: pending(),
      listReaders: pending(),
      listStuckBillPayments: pending(),
      listStuckTenderRefunds: async () => [],
      listStuckBillRefunds: pending(),
      listAbandonedRefunds: vi.fn().mockResolvedValue([]),
      listHeldPayments: pending(),
      getBoxHealth: pending(),
      liveData: new LiveData(),
    });

  it.each([
    ["menus", "dashboard-menus-screen"],
    ["set-menus", "dashboard-set-menus-screen"],
    ["device-profiles", "dashboard-device-profiles-screen"],
    ["diagnostics", "dashboard-diagnostics-screen"],
    ["backup", "dashboard-backup-screen"],
    ["cloud", "dashboard-cloud-services-screen"],
    ["email", "dashboard-email-screen"],
    ["payments", "dashboard-payments-screen"],
    ["check-card-payments", "dashboard-payments-screen"],
    ["alerts", "dashboard-alerts-screen"],
  ])("opens %s for a manager from its address, with the shell's api", async (screen, tag) => {
    history.replaceState(null, "", `/${screen}`);
    const api = faceApi();
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { api: DashboardApi }>(tag);
    expect(face).not.toBeNull();
    expect(face!.api).toBe(api);
    if (screen === "cloud") expect((face as CloudServicesScreen).canManageEmergency).toBe(false);
    expect(location.pathname).toMatch(new RegExp(`^/${screen}(/|$)`));
  });

  it("returns to Cloud services after login", async () => {
    history.replaceState(null, "", "/cloud");
    const api = faceApi();
    const getMe = vi.fn().mockRejectedValue({ code: "management_session.required" });
    api.getMe = getMe;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(login(el)).not.toBeNull();
    getMe.mockResolvedValue(meResponse);
    login(el)!.dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
    await flush(el);
    expect(location.pathname).toBe("/cloud");
    expect(el.shadowRoot!.querySelector("dashboard-cloud-services-screen")).not.toBeNull();
  });

  it("passes box-management permission to the Cloud screen", async () => {
    history.replaceState(null, "", "/cloud");
    const api = faceApi();
    api.getMe = vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: [...meResponse.permissions, "node.manage"],
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { canManageEmergency: boolean }>(
        "dashboard-cloud-services-screen",
      )!.canManageEmergency,
    ).toBe(true);
  });

  it.each([true, false])("passes Manage menus to the Cloud screen (%s)", async (held) => {
    history.replaceState(null, "", "/cloud");
    const api = faceApi();
    const others = meResponse.permissions.filter((permission) => permission !== "menu.manage");
    api.getMe = vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: held ? [...others, "menu.manage"] : others,
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const screen = el.shadowRoot!.querySelector<CloudServicesScreen>(
      "dashboard-cloud-services-screen",
    )!;
    expect(screen.canManageMenus).toBe(held);
  });

  it("handles the retired Sections address as an unknown screen", async () => {
    history.replaceState(null, "", "/sections");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: faceApi(),
      request: stubRequest,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-sections-screen")).toBeNull();
    expect(location.pathname).toBe("/overview");
  });

  it.each(["/floor", "/floor/view/plano/zone/z1"])(
    "handles the retired Floor plan address %s as an unknown screen",
    async (address) => {
      history.replaceState(null, "", address);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: faceApi(),
        request: stubRequest,
      });
      await flush(el);
      expect(el.shadowRoot!.querySelector("dashboard-floor-screen")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=nav-floor]")).toBeNull();
      expect(location.pathname).toBe("/overview");
    },
  );

  it("hands the payments face the request primitive and the actual simulator status", async () => {
    history.replaceState(null, "", "/payments");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: Object.assign(faceApi(), {
        getMe: vi.fn().mockResolvedValue({ ...meResponse, simulatedCardPayments: true }),
      }),
      request: stubRequest,
    });
    await flush(el);
    const payments = el.shadowRoot!.querySelector<
      HTMLElement & { request: DashboardRequest; simulatedCardPayments: boolean }
    >("dashboard-payments-screen")!;
    expect(payments.request).toBe(stubRequest);
    expect(payments.simulatedCardPayments).toBe(true);
    expect(payments).toHaveProperty("onboardingIntent", "prepare");
  });

  it("follows a Go to from the Alerts face, keeping the event inside the shell", async () => {
    history.replaceState(null, "", "/alerts");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: faceApi(),
      request: stubRequest,
    });
    await flush(el);
    const alertsFace = el.shadowRoot!.querySelector<
      HTMLElement & { canOpen: (screen: string) => boolean }
    >("dashboard-alerts-screen")!;
    expect(alertsFace.canOpen("sales")).toBe(true);
    expect(alertsFace.canOpen("no-such-screen")).toBe(false);
    const escaped = vi.fn();
    el.addEventListener("wt-alert-go-to", escaped);
    emit(alertsFace, "wt-alert-go-to", { screen: "sales" });
    await flush(el);
    expect(sales(el)).not.toBeNull();
    expect(location.pathname).toBe("/sales");
    expect(escaped).not.toHaveBeenCalled();
  });

  it.each([
    [["fiscal.view", "report.export"], true],
    [["fiscal.view", "venue.view"], false],
  ])(
    "lets the Alerts face open Fiscal filing, the fiscal alerts' Go to, for %j: %s",
    async (permissions, opens) => {
      history.replaceState(null, "", "/alerts");
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api: Object.assign(faceApi(), {
          getMe: vi
            .fn()
            .mockResolvedValue({ ...meResponse, permissions, modules: ["fiscal-verifactu"] }),
        }),
        request: stubRequest,
      });
      await flush(el);
      const alertsFace = el.shadowRoot!.querySelector<
        HTMLElement & { canOpen: (screen: string) => boolean }
      >("dashboard-alerts-screen")!;
      expect(alertsFace.canOpen("fiscal-filing")).toBe(opens);
    },
  );

  const systemManagerFaceApi = (): DashboardApi =>
    Object.assign(faceApi(), {
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["system.manage", "venue.view"] }),
    });

  it("opens Box status for a session that manages the system from its address, with the shell's api", async () => {
    history.replaceState(null, "", "/box-status");
    const api = systemManagerFaceApi();
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const face = el.shadowRoot!.querySelector<HTMLElement & { api: DashboardApi }>(
      "dashboard-box-status-screen",
    );
    expect(face).not.toBeNull();
    expect(face!.api).toBe(api);
    expect(location.pathname).toMatch(/^\/box-status(\/|$)/);
  });

  it.each([false, true])(
    "lets Box status check the box's clock only with Manage boxes (%s)",
    async (canManageBoxes) => {
      history.replaceState(null, "", "/box-status");
      const api = Object.assign(faceApi(), {
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          permissions: ["system.manage", ...(canManageBoxes ? ["node.manage"] : [])],
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      const face = el.shadowRoot!.querySelector("dashboard-box-status-screen")!;
      expect(face.canCheckClock).toBe(canManageBoxes);
    },
  );

  it.each([false, true])(
    "lets Box status restart the box for holders of system.manage (%s)",
    async (admin) => {
      history.replaceState(null, "", "/box-status");
      const api = Object.assign(faceApi(), {
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          permissions: ["system.manage", ...(admin ? ["person.admin"] : [])],
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", {
        api,
        request: stubRequest,
      });
      await flush(el);
      const face = el.shadowRoot!.querySelector("dashboard-box-status-screen")!;
      expect(face.canRestart).toBe(true);
    },
  );

  it("signs out to come back to Box status when the Box status screen asks for an administrator", async () => {
    history.replaceState(null, "", "/box-status");
    const api = Object.assign(faceApi(), {
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: ["system.manage", "venue.view"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: stubRequest,
    });
    await flush(el);
    const boxStatus = () => el.shadowRoot!.querySelector("dashboard-box-status-screen");
    expect(boxStatus()).not.toBeNull();

    boxStatus()!.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }));

    await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
    await expect.poll(() => login(el)).toBeTruthy();
    expect(boxStatus()).toBeNull();
    expect(location.pathname).toBe("/box-status");
  });

  it("follows a Go to from the Box status page, keeping the event inside the shell", async () => {
    history.replaceState(null, "", "/box-status");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: systemManagerFaceApi(),
      request: stubRequest,
    });
    await flush(el);
    const boxFace = el.shadowRoot!.querySelector<
      HTMLElement & { canOpen: (screen: string) => boolean }
    >("dashboard-box-status-screen")!;
    expect(boxFace.canOpen("printers")).toBe(true);
    expect(boxFace.canOpen("no-such-screen")).toBe(false);
    const escaped = vi.fn();
    el.addEventListener("wt-alert-go-to", escaped);
    emit(boxFace, "wt-alert-go-to", { screen: "printers" });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-printers-screen")).not.toBeNull();
    expect(location.pathname).toBe("/printers");
    expect(escaped).not.toHaveBeenCalled();
  });

  it("puts the sections and Venue setup pages in the specified order", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: ["bookings", "venue-service"],
        permissions: [...meResponse.permissions, "venue.configure"],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    const items = (group: string) =>
      [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>(`#nav-group-panel-${group} [data-test]`),
      ].map((item) => item.dataset.test);
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")].map(
        (header) => header.dataset.test,
      ),
    ).toEqual([
      "nav-group-reports",
      "nav-group-team",
      "nav-group-menu",
      "nav-group-operations",
      "nav-group-hardware",
      "nav-group-purchasing",
      "nav-group-configuration",
    ]);
    expect(items("overview")).toEqual([
      "nav-overview",
      "nav-bookings",
      "nav-opening-hours",
      "nav-find",
    ]);
    expect(items("operations")).toEqual([
      "nav-venue-operations",
      "nav-prep-stations",
      "nav-appearance",
      "nav-venue-settings",
    ]);
    expect(navItem(el, "venue-operations")!.textContent!.trim()).toBe("Departamentos");
    expect(items("configuration")).not.toContain("nav-venue-settings");
  });

  it.each([
    ["shows bookings", ["booking.manage", "venue.view"], ["bookings"], true],
    ["shows no bookings without their permission", ["venue.view"], ["bookings"], false],
    ["shows no bookings while they are switched off", ["booking.manage", "venue.view"], [], false],
  ] as const)("Find a customer %s", async (_label, permissions, modules, shown) => {
    history.replaceState(null, "", "/find");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, permissions, modules }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(navItem(el, "find")!.getAttribute("aria-current")).toBe("page");
    const screen = el.shadowRoot!.querySelector("dashboard-find-customer-screen")!;
    expect(screen.shadowRoot!.querySelector("dashboard-booking-facts") !== null).toBe(shown);
  });

  it("does not open Find a customer to a tax inspector", async () => {
    history.replaceState(null, "", "/find");
    const getMe = vi.fn().mockResolvedValue({ ...meResponse, permissions: ["invoice.inspect"] });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi({ getMe }) });
    await flush(el);
    expect(navItem(el, "find")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-find-customer-screen")).toBeNull();
  });

  it.each([
    ["Bookings is not enabled", { modules: [], permissions: ["booking.manage", "venue.view"] }],
    ["the session may not open Bookings", { modules: ["bookings"], permissions: ["venue.view"] }],
  ])("omits the pinned Bookings row when %s", async (_label, me) => {
    const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...meResponse, ...me }) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(navItem(el, "bookings")).toBeNull();
    expect(navItem(el, "overview")!.checkVisibility()).toBe(true);
    expect(el.shadowRoot!.querySelector('[data-test="nav-group-operations"]')).not.toBeNull();
  });

  it("keeps Handover intervals as the default for a report viewer who manages the system", async () => {
    history.replaceState(null, "", "/");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        modules: [],
        permissions: ["report.view", "system.manage"],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    expect(location.pathname).toBe("/handover-intervals");
    expect(navItem(el, "handover-intervals")!.getAttribute("aria-current")).toBe("page");
  });

  it("offers the server's languages in the signed-in shell's chooser", async () => {
    const getLocales = vi.fn().mockResolvedValue({
      locales: [{ code: "en-GB", label: "English (server)" }],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
      venueName: "Deli Test SL",
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getLocales }),
    });
    await flush(el);
    const chooser = shellChooser(el)!;
    expect(getLocales).not.toHaveBeenCalled();
    const account = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    account.shadowRoot!.querySelector("button")!.click();
    const trigger = chooser.shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]");
    expect(trigger).not.toBeNull();
    trigger!.click();
    await vi.waitFor(() =>
      expect(
        chooser.shadowRoot!.querySelector('[data-test="lang-en-GB"]')?.textContent?.trim(),
      ).toBe("English (server)"),
    );
    expect(getLocales).toHaveBeenCalledTimes(1);
  });

  it("ignores a request to open a product's editor from a session that cannot see the menu", async () => {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, roleIds: ["staff"], permissions: ["payment.take"] }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(mySchedule(el)).not.toBeNull();
    const before = location.href;
    const lastTrailEntry = diag.snapshot().at(-1);
    const escaped = vi.fn();
    el.addEventListener("wt-edit-product", escaped);
    emit(mySchedule(el)!, "wt-edit-product", { productId: "p1" });
    await flush(el);
    expect(mySchedule(el)).not.toBeNull();
    expect(menu(el)).toBeNull();
    expect(location.href).toBe(before);
    // No navigation happened, so none is recorded on the diagnostics trail.
    expect(diag.snapshot().at(-1)).toEqual(lastTrailEntry);
    expect(escaped).not.toHaveBeenCalled();
  });

  it("keeps the drawer open for keys other than Escape", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const layout = () => el.shadowRoot!.querySelector<HTMLElement>(".layout")!;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await el.updateComplete;
    layout().dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(layout().classList.contains("drawer-open")).toBe(true);
  });
});

describe("the nav search", () => {
  const sessionIn = (locale: string, me: Record<string, unknown> = {}) =>
    stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, venueLocale: locale, sessionDefault: locale, ...me }),
      listStaff: vi.fn().mockResolvedValue([]),
    });
  const searchBox = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<WtInput>("[data-test=nav-search]")!;
  const shownItems = (el: DashboardApp) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>(".nav-item")]
      .filter((item) => item.checkVisibility())
      .map((item) => item.dataset.test);
  const shownHeaders = (el: DashboardApp) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>(".nav-group")]
      .filter((header) => header.checkVisibility())
      .map((header) => header.dataset.test);
  const expandedHeaders = (el: DashboardApp) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")]
      .filter((header) => header.getAttribute("aria-expanded") === "true")
      .map((header) => header.dataset.test);
  const emptyStatus = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-search-empty]");
  const layout = (el: DashboardApp) => el.shadowRoot!.querySelector<HTMLElement>(".layout")!;

  /** Types into the box the way a person does, replacing whatever it held. */
  async function search(el: DashboardApp, term: string): Promise<void> {
    const box = searchBox(el);
    box.focus();
    box.shadowRoot!.querySelector("input")!.select();
    await userEvent.keyboard(term === "" ? "{Backspace}" : term);
    await flush(el);
  }

  async function press(el: DashboardApp, key: string): Promise<void> {
    searchBox(el).focus();
    await userEvent.keyboard(`{${key}}`);
    await flush(el);
  }

  // The test frame is narrower than the drawer breakpoint, where a closed drawer is inert and its
  // box cannot take focus; each case picks the width it describes.
  let restoreViewport: [number, number];
  beforeEach(() => {
    restoreViewport = [window.innerWidth, window.innerHeight];
  });
  afterEach(async () => {
    await page.viewport(...restoreViewport);
  });

  async function mountSession(api: DashboardApi, width = 1280): Promise<DashboardApp> {
    await page.viewport(width, 800);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await flush(el);
    return el;
  }

  async function openDrawer(el: DashboardApp): Promise<void> {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
    await el.updateComplete;
    expect(layout(el).classList.contains("drawer-open")).toBe(true);
  }

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "finds the invitation's Email page in Preparation in %s",
    async (locale) => {
      const el = await mountSession(sessionIn(locale, { onboardingIntent: "prepare" }));
      const email = t("nav.email");
      expect(t("staff.invitation_captured")).not.toContain("{page}");
      for (const term of [email, t("nav.email_inbox")]) {
        await search(el, term);
        expect(shownItems(el)).toContain("nav-email");
        expect(navItem(el, "email")!.textContent!.trim()).toBe(email);
      }
    },
  );

  it.each(["Extras", "Options"])("opens %s from search as a page", async (label) => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, label);
    expect(shownItems(el)).toEqual([`nav-${label.toLowerCase()}`]);
    await press(el, "Enter");
    expect(location.pathname).toBe(`/${label.toLowerCase()}`);
  });

  it("has no Categories screen", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "Categories");
    expect(shownItems(el)).toEqual([]);
    expect(el.shadowRoot!.querySelector("[data-test=nav-categories]")).toBeNull();
  });

  it("is a named search box at the top of the nav", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    const box = searchBox(el);
    expect(box.type).toBe("search");
    expect(box.name).toBe("nav-search");
    expect(box.autocomplete).toBe("off");
    expect(box.shadowRoot!.querySelector("input")!.getAttribute("aria-label")).toBe("Search pages");
    expect(box.placeholder).toBe("Search pages");
    expect(el.shadowRoot!.querySelector("nav")!.firstElementChild).toBe(box);
  });

  it("is the shared search field, named by its hidden label, and filters on its change", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    const box = el.shadowRoot!.querySelector("wt-input[data-test=nav-search]") as
      | (HTMLElement & { type: string; label: string; hideLabel: boolean; placeholder: string })
      | null;
    expect(box!.type).toBe("search");
    expect(box!.getAttribute("variant")).toBe("outlined");
    expect(box!.label).toBe(t("nav.search"));
    expect(box!.hideLabel).toBe(true);
    expect(box!.placeholder).toBe(t("nav.search"));
    box!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "print" }, bubbles: true, composed: true }),
    );
    await flush(el);
    expect(shownItems(el)).toEqual(["nav-printers"]);
  });

  it("shows only the pages whose label holds the term, whatever its case", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "PRINT");
    expect(shownItems(el)).toEqual(["nav-printers"]);
    expect(shownHeaders(el)).toEqual(["nav-group-hardware"]);

    await search(el, "book");
    expect(shownItems(el)).toEqual(["nav-bookings"]);
  });

  it("ignores accents, so a Spanish label is found typed without them", async () => {
    const el = await mountSession(sessionIn("es-ES"));
    await search(el, "DIAGNOSTICO");
    expect(shownItems(el)).toEqual(["nav-diagnostics"]);
    await search(el, "impresoras");
    expect(shownItems(el)).toEqual(["nav-printers"]);
  });

  it("finds Box status by its label in English and in Spanish", async () => {
    const english = await mountSession(
      sessionIn("en-GB", { permissions: ["system.manage", "venue.view"] }),
    );
    await search(english, "box");
    expect(shownItems(english)).toEqual(["nav-box-status"]);
    english.remove();

    const spanish = await mountSession(
      sessionIn("es-ES", { permissions: ["system.manage", "venue.view"] }),
    );
    // The first word of the Spanish label, upper-cased, so the search is shown case-blind.
    await search(spanish, es["nav.box_status"].split(" ")[0]!.toUpperCase());
    expect(shownItems(spanish)).toEqual(["nav-box-status"]);
  });

  it("shows every page of a group whose name holds the term", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "team");
    expect(shownHeaders(el)).toEqual(["nav-group-team"]);
    expect(shownItems(el)).toEqual(["nav-approvals", "nav-staff"]);
  });

  it("finds a page by every word typed, in any order, and by words split between it and its group", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "profiles device");
    expect(shownItems(el)).toEqual(["nav-device-profiles"]);
    await search(el, "units products");
    expect(shownHeaders(el)).toEqual(["nav-group-menu"]);
    expect(shownItems(el)).toEqual(["nav-units"]);
    await search(el, "print ");
    expect(shownItems(el)).toEqual([]);
  });

  it("finds no page and no group for a search of only punctuation", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "&");
    expect(shownItems(el)).toEqual([]);
    expect(shownHeaders(el)).toEqual([]);
    expect(emptyStatus(el)!.textContent!.trim()).toBe("No pages match.");
  });

  it("lists a page holding the word whole before one where it starts a word", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "device");
    expect(shownItems(el)).toEqual(["nav-device-profiles", "nav-devices"]);
  });

  it("shows a whole group whose name matches, the pages matching by their own label first", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "menus");
    expect(shownHeaders(el)).toEqual(["nav-group-menu"]);
    expect(shownItems(el)).toEqual([
      "nav-menus",
      "nav-set-menus",
      "nav-products",
      "nav-extras",
      "nav-options",
      "nav-translations",
      "nav-courses",
      "nav-units",
    ]);
  });

  it("finds the moved pages under Venue setup", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "venue");
    expect(shownHeaders(el)).toEqual(["nav-group-operations"]);
    expect(shownItems(el)).toEqual(["nav-venue-settings", "nav-appearance"]);
  });

  it("opens a collapsed group holding a match, and clearing the term leaves the nav as it was", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    expect(expandedHeaders(el)).toEqual([]);

    await search(el, "print");
    expect(shownHeaders(el)).toEqual(["nav-group-hardware"]);
    expect(el.shadowRoot!.querySelector<HTMLElement>("#nav-group-panel-hardware")!.hidden).toBe(
      false,
    );

    await search(el, "");
    expect(expandedHeaders(el)).toEqual([]);
    expect(shownHeaders(el)).toEqual([
      "nav-group-reports",
      "nav-group-team",
      "nav-group-menu",
      "nav-group-operations",
      "nav-group-hardware",
      "nav-group-purchasing",
      "nav-group-configuration",
    ]);
    expect(shownItems(el)).toEqual(["nav-overview", "nav-bookings", "nav-find"]);
  });

  it("never offers a page the person may not open, typed with its exact label", async () => {
    const el = await mountSession(
      sessionIn("en-GB", {
        roleIds: ["supervisor"],
        permissions: ["venue.view"],
        modules: ["bookings"],
      }),
    );
    // "Menus" is a manager page; its group's name holds the term, so the group's other pages show.
    await search(el, "Menus");
    expect(shownItems(el)).toEqual(["nav-products", "nav-courses", "nav-units"]);
    await search(el, "Diagnostics");
    expect(shownItems(el)).toEqual([]);
    // Bookings is enabled for the venue, but this session lacks its permission.
    await search(el, "Bookings");
    expect(shownItems(el)).toEqual([]);
  });

  it("says so when no page matches", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "zzz");
    expect(shownItems(el)).toEqual([]);
    expect(shownHeaders(el)).toEqual([]);
    const status = emptyStatus(el)!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent!.trim()).toBe("No pages match.");
    expect(getComputedStyle(status).textAlign).toBe("center");

    await search(el, "print");
    expect(emptyStatus(el)?.textContent?.trim() ?? "").toBe("");
    expect(emptyStatus(el)).toBe(status);
    expect(status.offsetHeight).toBe(0);
  });

  it("opens the first match on Enter, closes the drawer and clears the term", async () => {
    const el = await mountSession(sessionIn("en-GB"), 390);
    await openDrawer(el);

    await search(el, "print");
    await press(el, "Enter");

    expect(screenPrinters(el)).toBeTruthy();
    expect(new URL(location.href).pathname).toBe("/printers");
    expect(navPrinters(el)!.getAttribute("aria-current")).toBe("page");
    expect(layout(el).classList.contains("drawer-open")).toBe(false);
    expect(searchBox(el).value).toBe("");
    expect(expandedHeaders(el)).toEqual(["nav-group-hardware"]);
    expect(shownHeaders(el)).toHaveLength(NAV_GROUP_KEYS.length);
  });

  it("opens the current page's group again when a search picks another page in it after it was collapsed", async () => {
    history.replaceState(null, "", "/products");
    const el = await mountSession(sessionIn("en-GB"));
    const menu = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-menu]")!;
    menu().click();
    await flush(el);
    expect(expandedHeaders(el)).toEqual([]);

    await search(el, "Units");
    await press(el, "Enter");

    expect(new URL(location.href).pathname).toBe("/units");
    expect(expandedHeaders(el)).toEqual(["nav-group-menu"]);
    expect(navItem(el, "units")!.checkVisibility()).toBe(true);
  });

  it("opens the current page's collapsed group when a search picks that same page", async () => {
    history.replaceState(null, "", "/products");
    const el = await mountSession(sessionIn("en-GB"));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-menu]")!.click();
    await flush(el);
    expect(expandedHeaders(el)).toEqual([]);

    await search(el, "Products");
    await press(el, "Enter");

    expect(new URL(location.href).pathname).toBe("/products");
    expect(expandedHeaders(el)).toEqual(["nav-group-menu"]);
    expect(navItem(el, "products")!.checkVisibility()).toBe(true);
  });

  it("opens Orders, chosen by a search, inside an expanded Sales and tax section", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    expect(expandedHeaders(el)).toEqual([]);

    await search(el, "Orders");
    await press(el, "Enter");

    expect(el.shadowRoot!.querySelector("dashboard-orders-screen")).not.toBeNull();
    expect(new URL(location.href).pathname).toBe("/orders");
    expect(expandedHeaders(el)).toEqual(["nav-group-reports"]);
    expect(navItem(el, "orders")!.getAttribute("aria-current")).toBe("page");
    expect(navItem(el, "orders")!.checkVisibility()).toBe(true);
  });

  it("does nothing on Enter when no page matches", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    const path = new URL(location.href).pathname;
    await search(el, "zzz");
    await press(el, "Enter");
    expect(overview(el)).toBeTruthy();
    expect(new URL(location.href).pathname).toBe(path);
    expect(searchBox(el).value).toBe("zzz");
  });

  it("does nothing on Enter in an empty or blank box", async () => {
    history.replaceState(null, "", "/products");
    const el = await mountSession(sessionIn("en-GB"));
    expect(menu(el)).toBeTruthy();
    await press(el, "Enter");
    await search(el, "   ");
    await press(el, "Enter");
    expect(menu(el)).toBeTruthy();
    expect(new URL(location.href).pathname).toBe("/products");
  });

  it("clears the term and closes the drawer when a match is clicked", async () => {
    const el = await mountSession(sessionIn("en-GB"), 390);
    await openDrawer(el);
    await search(el, "print");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-printers]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-printers-screen")).toBeTruthy();
    expect(layout(el).classList.contains("drawer-open")).toBe(false);
    expect(searchBox(el).value).toBe("");
    expect(shownHeaders(el)).toHaveLength(NAV_GROUP_KEYS.length);
  });

  it("clears a term on Escape without closing the drawer, and an empty box's Escape still closes it", async () => {
    const el = await mountSession(sessionIn("en-GB"), 390);
    await openDrawer(el);
    await search(el, "print");
    expect(shownItems(el)).toEqual(["nav-printers"]);

    await press(el, "Escape");
    expect(searchBox(el).value).toBe("");
    expect(shownHeaders(el)).toHaveLength(NAV_GROUP_KEYS.length);
    expect(layout(el).classList.contains("drawer-open")).toBe(true);

    await press(el, "Escape");
    expect(layout(el).classList.contains("drawer-open")).toBe(false);
  });

  it("keeps the term across a language switch and searches the new language's labels", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "impresora");
    expect(shownItems(el)).toEqual([]);

    emit(shellChooser(el)!, "wt-locale-selected", { code: "es-ES" });
    await flush(el);
    expect(currentLocale()).toBe("es-ES");
    expect(searchBox(el).value).toBe("impresora");
    expect(searchBox(el).placeholder).toBe("Buscar páginas");
    expect(shownItems(el)).toEqual(["nav-printers"]);
  });

  it("starts the next session with an empty box", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "print");
    logoutBtn(el)!.click();
    await flush(el);
    emitLoggedIn(login(el)!);
    await flush(el);
    expect(searchBox(el).value).toBe("");
    expect(shownHeaders(el)).toHaveLength(NAV_GROUP_KEYS.length);
  });

  it("keeps the folds a header click made before a search, when a header is clicked during it", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    const settings = () =>
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-hardware]")!;
    settings().click();
    await flush(el);
    expect(settings().getAttribute("aria-expanded")).toBe("true");

    await search(el, "print");
    settings().click();
    await flush(el);
    await search(el, "");

    expect(settings().getAttribute("aria-expanded")).toBe("true");
    expect(el.shadowRoot!.querySelector<HTMLElement>("#nav-group-panel-hardware")!.hidden).toBe(
      false,
    );
  });

  it("shows a group header as a label, not a collapse control, while a term is typed", async () => {
    const el = await mountSession(sessionIn("en-GB"));
    await search(el, "print");
    const header = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-hardware]")!;
    expect(header.checkVisibility()).toBe(true);
    expect(header.textContent!.trim()).toBe("Hardware");
    expect(header.tagName).not.toBe("BUTTON");
    expect(header.hasAttribute("aria-expanded")).toBe(false);
    expect(header.hasAttribute("aria-controls")).toBe(false);
    expect(header.querySelector(".chevron")).toBeNull();
  });

  it("ignores Enter and Escape that belong to a text composition, flagged or by key code 229", async () => {
    const el = await mountSession(sessionIn("en-GB"), 390);
    await openDrawer(el);
    const path = new URL(location.href).pathname;
    await search(el, "print");

    for (const [key, how] of [
      ["Enter", "isComposing"],
      ["Escape", "isComposing"],
      ["Enter", "keyCode 229"],
      ["Escape", "keyCode 229"],
    ] as const) {
      const event = new KeyboardEvent("keydown", {
        key,
        isComposing: how === "isComposing",
        bubbles: true,
        composed: true,
      });
      if (how === "keyCode 229") Object.defineProperty(event, "keyCode", { value: 229 });
      searchBox(el).dispatchEvent(event);
      await flush(el);
      expect(overview(el)).toBeTruthy();
      expect(new URL(location.href).pathname).toBe(path);
      expect(searchBox(el).value).toBe("print");
      expect(shownItems(el)).toEqual(["nav-printers"]);
      expect(layout(el).classList.contains("drawer-open")).toBe(true);
    }
  });

  for (const [key, typed] of [
    ["Enter", "{Enter}"],
    ["Space", "[Space]"],
  ]) {
    it(`leaves focus on the opened page's row after a match is chosen with ${key}`, async () => {
      const el = await mountSession(sessionIn("en-GB"));
      await search(el, "print");
      navPrinters(el)!.focus();
      await userEvent.keyboard(typed);
      await flush(el);

      expect(screenPrinters(el)).toBeTruthy();
      expect(searchBox(el).value).toBe("");
      const focused = el.shadowRoot!.activeElement as HTMLElement | null;
      expect(focused?.dataset.test).toBe("nav-printers");
      expect(focused?.getAttribute("aria-current")).toBe("page");
      expect(focused?.textContent!.trim()).toBe("Printers");
    });
  }
});

describe("telling the password manager which passkeys are accepted after a sign-in", () => {
  const SIGNALS = {
    rpId: "localhost",
    userId: "cDE",
    credentialIds: ["cred-1"],
    name: "manager@example.com",
    displayName: "Manager",
  };
  const signedOutThenIn = () =>
    vi
      .fn()
      .mockRejectedValueOnce({ code: "management_session.required" })
      .mockResolvedValue({ ...meResponse });

  it("sends the accepted passkeys once the sign-in's identity probe succeeds", async () => {
    const api = stubApi({
      getMe: signedOutThenIn(),
      passkeySignals: vi.fn().mockResolvedValue(SIGNALS),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(api.passkeySignals).not.toHaveBeenCalled();
    emitLoggedIn(login(el)!);
    await vi.waitFor(() => expect(signalAll).toHaveBeenCalledOnce());
    expect(signalAll).toHaveBeenCalledWith({
      rpId: "localhost",
      userId: "cDE",
      allAcceptedCredentialIds: ["cred-1"],
    });
    expect(signalDetails).toHaveBeenCalledExactlyOnceWith({
      rpId: "localhost",
      userId: "cDE",
      name: "manager@example.com",
      displayName: "Manager",
    });
  });

  it("sends them after a Google sign-in returns", async () => {
    history.replaceState(null, "", "/?login=google");
    const api = stubApi({ passkeySignals: vi.fn().mockResolvedValue(SIGNALS) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(signalAll).toHaveBeenCalledOnce());
  });

  it("sends nothing when a page opens on a session that already existed", async () => {
    const api = stubApi({ passkeySignals: vi.fn().mockResolvedValue(SIGNALS) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await flush(el);
    expect(api.passkeySignals).not.toHaveBeenCalled();
    expect(signalAll).not.toHaveBeenCalled();
    expect(signalDetails).not.toHaveBeenCalled();
  });

  it("sends nothing when the sign-in's identity probe fails", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      passkeySignals: vi.fn().mockResolvedValue(SIGNALS),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    emitLoggedIn(login(el)!);
    await flush(el);
    await flush(el);
    expect(api.passkeySignals).not.toHaveBeenCalled();
    expect(signalAll).not.toHaveBeenCalled();
    expect(signalDetails).not.toHaveBeenCalled();
  });
});

describe("the Products screen in the shell", () => {
  const listed = Array.from({ length: 40 }, (_, index) => ({
    id: `p${index}`,
    name: `Product ${index}`,
    categoryId: null,
    active: true,
    menuId: "cat-a",
    modifiers: [],
    customerName: null,
    unitId: "u",
    unit: {
      id: "u",
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "Unidad" },
      abbreviation: { es: "ud" },
      precision: 0,
    },
    description: null,
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "2.00",
    available: true,
    ordering: "public",
    allergens: null,

    image: null,
    variants: [],
  }));
  const productsApi = () => {
    const api = stubApi({
      listMenus: vi.fn().mockResolvedValue([{ id: "cat-a", name: "Lunch", active: true }]),
      listProducts: vi.fn().mockResolvedValue(listed),
      listUnits: vi.fn().mockResolvedValue([]),
      listExtraLists: vi.fn().mockResolvedValue([]),
      listOptionLists: vi.fn().mockResolvedValue([]),
    });
    Object.defineProperty(api, "background", { get: () => api });
    return api;
  };
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  async function openProducts(width: number, height: number) {
    await page.viewport(width, height);
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api: productsApi() });
    // The page gives the app the viewport's height, as index.html does.
    host.style.height = `${height}px`;
    await flush(el);
    navProducts(el)!.click();
    await flush(el);
    const screen = menu(el)!;
    const browser = screen.shadowRoot!.querySelector("dashboard-product-browser")!;
    await vi.waitFor(() =>
      expect(browser.shadowRoot!.querySelector("dashboard-product-list")).not.toBeNull(),
    );
    const list = browser.shadowRoot!.querySelector("dashboard-product-list")!;
    const table = list.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() =>
      expect(
        table.shadowRoot!.querySelectorAll('tbody tr[data-row-key]:not([data-row-key="root"])'),
      ).toHaveLength(listed.length),
    );
    await frame();
    const main = el.shadowRoot!.querySelector<HTMLElement>(".main")!;
    const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    return { el, screen, table, main, scroll };
  }

  it("caps a long desktop table, letting the page title leave while the table controls and headings stay above scrolling rows", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      const { screen, table, main, scroll } = await openProducts(1280, 800);
      expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
      const title = screen.shadowRoot!.querySelector("h1")!;
      const titleTop = title.getBoundingClientRect().top;
      main.scrollTop = table.getBoundingClientRect().top - main.getBoundingClientRect().top;
      await frame();
      expect(title.getBoundingClientRect().top).toBeLessThan(titleTop);
      expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
      const fixed = [
        table.shadowRoot!.querySelector(".table-toolbar")!,
        table.shadowRoot!.querySelector("thead th")!,
      ];
      const before = fixed.map((item) => item.getBoundingClientRect().toJSON());
      scroll.scrollTop = scroll.scrollHeight;
      await frame();
      expect(scroll.scrollTop).toBeGreaterThan(0);
      expect(fixed.map((item) => item.getBoundingClientRect().toJSON())).toEqual(before);
      const port = main.getBoundingClientRect();
      for (const item of fixed) {
        expect(item.getBoundingClientRect().top).toBeGreaterThanOrEqual(port.top);
        expect(item.getBoundingClientRect().bottom).toBeLessThanOrEqual(port.bottom);
      }
    } finally {
      await page.viewport(width, height);
    }
  });

  it("aligns the table card with the toolbar and keeps the heading 12 px from the phone's edge", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      const { screen, table, scroll } = await openProducts(390, 844);
      expect(screen.shadowRoot!.querySelector("h1")!.getBoundingClientRect().left).toBe(12);
      const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
      expect(toolbar.left).toBe(12);
      expect(window.innerWidth - toolbar.right).toBe(12);
      const rows = scroll.getBoundingClientRect();
      expect(rows.left).toBe(toolbar.left);
      expect(rows.right).toBe(toolbar.right);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each([
    [390, 844],
    [375, 667],
  ])(
    "at %i×%i the page heading can leave and the compact toolbar stays inside the column with rows scrolled to the end",
    async (w, h) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      try {
        const { screen, table, main, scroll } = await openProducts(w, h);
        expect(table.hasAttribute("phone-rows")).toBe(true);
        expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
        const title = screen.shadowRoot!.querySelector("h1")!;
        const titleTop = title.getBoundingClientRect().top;
        main.scrollTop = table.getBoundingClientRect().top - main.getBoundingClientRect().top;
        await frame();
        expect(title.getBoundingClientRect().top).toBeLessThan(titleTop);
        expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
        scroll.scrollTop = scroll.scrollHeight;
        await frame();
        expect(scroll.scrollTop).toBeGreaterThan(0);
        const port = main.getBoundingClientRect();
        const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
        expect(toolbar.top).toBeGreaterThanOrEqual(port.top);
        expect(toolbar.bottom).toBeLessThanOrEqual(port.bottom);
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  it("leaves another screen's body a plain block", async () => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: productsApi() });
    await flush(el);
    navStaff(el)!.click();
    await flush(el);
    expect(staff(el)).not.toBeNull();
    expect(getComputedStyle(el.shadowRoot!.querySelector(".body")!).display).toBe("block");
  });
});

describe("application unsaved changes renderer", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    for (const decision of ["keep", "discard"] as const) {
      it(`${locale}: ${decision} uses the shell's single localized confirmation`, async () => {
        const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
        await flush(el);
        setLocale(locale);
        await el.updateComplete;
        const child = el.shadowRoot!.querySelector<HTMLElement>("div, main")!;
        const coordinator = leaveCoordinatorFor(child);
        expect(coordinator, "descendant resolves the application registry").toBeDefined();
        let draft = "Original";
        const scope = coordinator!.register({
          id: child,
          current: () => draft,
          snapshot: (value) => value,
          equal: (a, b) => a === b,
          restore: (value) => {
            draft = value;
          },
        });
        draft = "Edited";
        scope.changed();
        let left = 0;
        const pending = coordinator!.request({
          scopes: [scope.id],
          reason: "navigation",
          proceed() {
            left++;
          },
        });
        await el.updateComplete;
        const questions = el.shadowRoot!.querySelectorAll("wt-unsaved-changes");
        expect(questions).toHaveLength(1);
        const question = questions[0]!;
        await question.updateComplete;
        const modal = question.shadowRoot!.querySelector("wt-modal")!;
        await modal.updateComplete;
        expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
        expect(question.heading).toBe(
          locale === "en-GB" ? "Discard unsaved changes?" : "¿Descartar los cambios sin guardar?",
        );
        expect(question.message).toBe(
          locale === "en-GB"
            ? "Your changes have not been saved."
            : "Tus cambios no se han guardado.",
        );
        expect(question.keepLabel).toBe(locale === "en-GB" ? "Keep editing" : "Seguir editando");
        expect(question.discardLabel).toBe(
          locale === "en-GB" ? "Discard changes" : "Descartar cambios",
        );
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${decision}"]`)!.click();
        expect(await pending).toBe(decision === "keep" ? "kept" : "proceeded");
        expect(left).toBe(decision === "keep" ? 0 : 1);
        expect(draft).toBe(decision === "keep" ? "Edited" : "Original");
        scope.dispose();
      });
    }
  }
});

it("forced session exit aborts an open unsaved question and clears its registry immediately", async () => {
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
  await flush(el);
  const child = el.shadowRoot!.querySelector<HTMLElement>("div")!;
  const coordinator = leaveCoordinatorFor(child)!;
  let value = "Original";
  const scope = coordinator.register({
    id: child,
    current: () => value,
    snapshot: (v) => v,
    equal: (a, b) => a === b,
    restore: (v) => {
      value = v;
    },
  });
  value = "Typed secret";
  scope.changed();
  let left = 0;
  const pending = coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {
      left++;
    },
  });
  await el.updateComplete;
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await question.updateComplete;
  expect(question.open).toBe(true);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await flush(el);
  expect(login(el)).not.toBeNull();
  expect(coordinator.isDirty()).toBe(false);
  expect(await pending).toBe("stale");
  const activeQuestion = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await activeQuestion.updateComplete;
  expect(activeQuestion.open).toBe(false);
  question.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(left).toBe(0);
  expect(value).toBe("Typed secret");
});

describe("printer details window during a pending save", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    for (const theme of ["light", "dark"] as const) {
      for (const editor of ["name", "connection"] as const) {
        it(`${locale}/${theme}: keeps the ${editor} save and its refusal under the real app`, async () => {
          history.replaceState(null, "", "/printers/view/printers/printer/p1");
          let refuse!: (error: unknown) => void;
          const api = stubApi({
            getMe: vi.fn().mockResolvedValue({ ...meResponse, locale }),
            listPrinters: vi.fn().mockResolvedValue([receiptPrinter]),
            listPrinterProfiles: vi.fn().mockResolvedValue([]),
            listPrinterStationNames: vi.fn().mockResolvedValue([]),
            listDiscoveredPrinters: vi.fn().mockResolvedValue([]),
            listPagePrinters: vi.fn().mockResolvedValue([]),
            listPagePrinterSummaries: vi.fn().mockResolvedValue([]),
            getVenuePrinters: vi.fn().mockResolvedValue({
              receiptPrinterId: null,
              invoicePrinterId: null,
              revision: 0,
              departmentReceipts: [],
            }),
            pairingMode: vi.fn().mockResolvedValue({
              open: false,
              openUntil: null,
              deviceAddress: "https://waitron.local",
            }),
            joinRequests: vi.fn().mockResolvedValue([]),
            updatePrinter: vi.fn(
              () =>
                new Promise<void>((_resolve, reject) => {
                  refuse = reject;
                }),
            ),
          });
          const { el } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
          await flush(el);
          const screen = screenPrinters(el)!;
          await expect
            .poll(() => screen.shadowRoot!.querySelector("[data-test=printer-status]"))
            .not.toBeNull();
          const q = (selector: string) => screen.shadowRoot!.querySelector<HTMLElement>(selector)!;
          await screen.updateComplete;
          expect(readPanels(screen.shadowRoot!)).toEqual([]);
          q("[data-test=edit-printer-details]").click();
          await screen.updateComplete;
          const input = q(
            `[name="printer-detail-${editor === "name" ? "name" : "host"}"]`,
          ) as WtInput;
          input.dispatchEvent(
            new CustomEvent("wt-change", {
              detail: { value: editor === "name" ? "New kitchen" : "10.0.0.10" },
              bubbles: true,
              composed: true,
            }),
          );
          await screen.updateComplete;
          const save = q("[data-test=save-printer-details]") as import("@waitron/ui").WtButton;
          save.click();
          await expect.poll(() => typeof refuse).toBe("function");
          await screen.updateComplete;
          expect(save.disabled).toBe(true);
          const modal = q("[data-test=printer-details-modal]") as import("@waitron/ui").WtModal;
          void modal.requestClose("escape");
          await flush(el);
          expect(location.pathname).toBe("/printers/view/printers/printer/p1");
          expect(screenPrinters(el)).toBe(screen);
          expect(input.isConnected).toBe(true);
          expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
          refuse({ code: "printer.invalid_config" });
          await expect
            .poll(async () =>
              (
                await formMessageOf(
                  q(
                    "[data-test=printer-details-modal] > wt-form-actions[slot=footer]",
                  ) as import("@waitron/ui").WtFormActions,
                )
              )?.textContent?.trim(),
            )
            .toBe(
              locale === "en-GB"
                ? "The printer's connection settings are invalid."
                : "Los ajustes de conexión de la impresora no son válidos.",
            );
          expect(save.disabled).toBe(false);
          void modal.requestClose("escape");
          const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
          await expect.poll(() => question.open).toBe(true);
          await question.updateComplete;
          question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
          await expect.poll(() => location.pathname).toBe("/printers/view/printers");
          await expect
            .poll(() => screen.shadowRoot!.querySelector("[data-test=printer-status]"))
            .toBeNull();
        });
      }
    }
  }
});

it("lets a Preview name link reveal and focus its destination inside the application shell", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 900);
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
  await flush(el);
  const document = menuDocument([], {}, "Proposed lunch");
  const preview = window.document.createElement("dashboard-menu-preview") as MenuPreviewPanel;
  preview.menuName = "Lunch";
  preview.preview = {
    setMenuProblems: [],
    document,
    live: null,
    hash: "proposed",
    warnings: [],
    clashes: [],
    changes: [
      {
        id: "rename",
        kind: "menu_renamed",
        from: "Lunch",
        to: "Proposed lunch",
        source: "this_menu",
        targets: { before: [], after: [{ kind: "title", menuId: document.menuId }] },
      },
    ],
    status: {
      state: "changed",
      version: 1,
      publishedAt: "2026-10-01T10:00:00Z",
      hash: "old",
      clashes: 0,
    },
  };
  el.shadowRoot!.querySelector(".body")!.append(preview);
  await preview.updateComplete;
  const view = preview.shadowRoot!.querySelector<HTMLAnchorElement>("[data-change-id]")!;
  view.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    const tree = preview.shadowRoot!.querySelector("dashboard-menu-document-tree")!;
    const rows = tree.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const row = rows.querySelector('[aria-current="true"]');
    expect(row?.textContent).toContain("Proposed lunch");
    expect(rows.activeElement).toBe(row);
  });
  expect(preview.shadowRoot!.querySelector("wt-segmented-control")!.value).toBe("menu");
});

it.each(["home", "clash"] as const)(
  "handles Preview %s activation inside the real shell",
  async (kind) => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
    await flush(el);
    const document = menuDocument([], {}, "Proposed lunch");
    const preview = window.document.createElement("dashboard-menu-preview") as MenuPreviewPanel;
    preview.preview = {
      setMenuProblems: [],
      document,
      live: null,
      hash: "proposed",
      warnings: [],
      changes: [
        {
          id: "home",
          kind: "home_display_changed",
          source: "this_menu",
          targets: { before: [], after: [{ kind: "home", field: "order" }] },
        },
      ],
      clashes: [
        {
          productId: "dish",
          variantId: null,
          field: "price",
          candidates: [
            {
              place: { kind: "own_sections" },
              value: "12.00" as never,
              source: { kind: "product" },
            },
            {
              place: { kind: "menu", menuId: "dinner", menuName: "Dinner" },
              value: "14.00" as never,
              source: { kind: "own" },
            },
          ],
        },
      ],
      status: {
        state: "changed",
        version: 1,
        publishedAt: "2026-10-01T10:00:00Z",
        hash: "old",
        clashes: 1,
      },
    };
    el.shadowRoot!.querySelector(".body")!.append(preview);
    await preview.updateComplete;
    let nativeNavigation = false;
    let clashEvent = false;
    preview.addEventListener("wt-preview-clashes", () => {
      clashEvent = true;
    });
    const blockNative = (event: MouseEvent) => {
      if (!event.defaultPrevented) nativeNavigation = true;
      event.preventDefault();
    };
    window.addEventListener("click", blockNative);
    try {
      const anchor = preview.shadowRoot!.querySelector<HTMLAnchorElement>(
        kind === "home" ? '[data-change-id="home"]' : '[data-test="clash-prices"]',
      )!;
      anchor.click();
      if (kind === "home") {
        expect(nativeNavigation).toBe(false);
        await expect.poll(() => location.pathname).toBe("/menus/menu/menu-lunch/view/home");
      } else {
        expect(anchor.getAttribute("href")).toBe(
          "/menus/menu/menu-lunch/view/structure/filter/clashes",
        );
        expect(clashEvent).toBe(true);
      }
    } finally {
      window.removeEventListener("click", blockNative);
    }
  },
);

describe("inline translation application leave paths", () => {
  it.each(["navigation", "locale", "logout", "editor", "Back during Save"] as const)(
    "%s while a translation draft is open",
    async (route) => {
      const config = { defaultLanguage: "en", languages: ["en", "es"] };
      const row = {
        kind: "product",
        id: "dish",
        name: "STAFF Soup",
        owners: { kind: "product", parentId: null },
        cells: config.languages.map((language) => ({
          kind: "product",
          id: "dish",
          language,
          field: "name",
          text: language === "en" ? "Customer soup" : null,
          inheritedText: null,
          effectiveText: language === "en" ? "Customer soup" : null,
          defaultText: "Customer soup",
          inheritedDefaultText: null,
          effectiveDefaultText: "Customer soup",
          staffText: "STAFF Soup",
          eligible: true,
          unavailableReason: null,
          owners: { kind: "product", parentId: null },
          expected: `baseline-${language}`,
        })),
      };
      let finishSave = () => {};
      const save = new Promise((resolve) => {
        finishSave = () => resolve({ saved: [{ ...row.cells[1], text: "New customer soup" }] });
      });
      const api = stubApi({
        saveContentTranslations: vi.fn(() => save),
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          permissions: ["person.manage", "menu.manage", "venue.view"],
        }),
        getContentLanguages: vi.fn().mockResolvedValue(config),
        getContentLanguageRules: vi
          .fn()
          .mockResolvedValue({ required: [], official: ["en", "es"] }),
        getContentTranslationGaps: vi.fn().mockResolvedValue([
          {
            language: "es",
            count: 1,
          },
        ]),
        getContentSuggestions: vi.fn(async () => ({
          config,
          required: [],
          configuration: "suggestion-config",
          run: null,
          suggestions: [],
          next: null,
          service: "not_connected" as const,
          cloudOrigin: null,
        })),
        getContentTranslationReferences: vi.fn(async () => [{ kind: "product", id: "dish" }]),
        getContentTranslationTargets: vi.fn().mockResolvedValue({
          configuration: "suggestion-config",
          config,
          required: [],
          rows: [row],
          total: 1,
          next: null,
        }),
      });
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
      await flush(el);
      navItem(el, "translations")!.click();
      await flush(el);
      const screen = el.shadowRoot!.querySelector("dashboard-content-languages-screen")!;
      await vi.waitFor(() =>
        expect(screen.shadowRoot!.querySelector("wt-data-table")).not.toBeNull(),
      );
      const table = screen.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      table.shadowRoot!.querySelector<HTMLElement>("[data-test=missing-translations-es]")!.click();
      await screen.updateComplete;
      const form = screen.shadowRoot!.querySelector("dashboard-content-translations-dialog")!;
      await vi.waitFor(() =>
        expect(
          form.shadowRoot!.querySelector("dashboard-content-translation-window"),
        ).not.toBeNull(),
      );
      const inputs = form.shadowRoot!.querySelector("dashboard-content-translation-window")!;
      await inputs.updateComplete;
      await vi.waitFor(() =>
        expect(
          inputs.shadowRoot!.querySelector("[name=translation-product-dish-es-name]"),
        ).not.toBeNull(),
      );
      const field = inputs.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[name=translation-product-dish-es-name]",
      )!;
      await field.updateComplete;
      await userEvent.fill(field.shadowRoot!.querySelector("input")!, "New customer soup");
      await form.updateComplete;
      const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      if (route === "Back during Save") {
        form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
        await vi.waitFor(() => expect(api.saveContentTranslations).toHaveBeenCalledOnce());
        history.back();
        await vi.waitFor(() => expect(warning.open).toBe(true));
        finishSave();
        await vi.waitFor(() => expect(location.pathname).toBe("/translations"));
        expect(warning.open).toBe(false);
        expect(form.open).toBe(false);
        return;
      }
      const act = () => {
        if (route === "navigation") navStaff(el)!.click();
        else if (route === "editor")
          inputs.shadowRoot!.querySelector<HTMLAnchorElement>("section a")!.click();
        else if (route === "locale")
          emit(shellChooser(el)!, "wt-locale-selected", { code: "en-GB" });
        else logoutBtn(el)!.click();
      };
      act();
      await vi.waitFor(() => expect(warning.open).toBe(true));
      await warning.updateComplete;
      warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await vi.waitFor(() => expect(warning.open).toBe(false));
      expect(form.open).toBe(true);
      expect(field.value).toBe("New customer soup");
      expect(location.pathname).toBe("/translations/language/es/view/missing");
      expect(api.logout).not.toHaveBeenCalled();
      expect(api.putLocale).not.toHaveBeenCalled();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      act();
      await vi.waitFor(() => expect(warning.open).toBe(true));
      await warning.updateComplete;
      warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      if (route === "navigation") await vi.waitFor(() => expect(location.pathname).toBe("/staff"));
      else if (route === "editor")
        await vi.waitFor(() => expect(location.pathname).toBe("/products/product/dish"));
      else if (route === "locale") await vi.waitFor(() => expect(currentLocale()).toBe("en-GB"));
      else await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
    },
  );
});

const restaurantDepartmentRowLink = 'tr[data-row-key="department:d1"] a.row-activate';

describe("department list links inside dashboard capture", () => {
  async function listInDashboard() {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi(),
      request: stubRequest,
    });
    await flush(el);
    const list = document.createElement("departments-list");
    list.model = {
      departments: [
        {
          id: "d1",
          name: "Dining room",
          tradingName: "Dining",

          active: true,
        },
      ],
      zones: [],
      floorZones: [],
      readiness: [],
      salePolicies: { departments: [], zones: [] },
      needsClearingDepartmentIds: [],
      lateSendManagerDepartmentIds: [],
      warningMinutesByDepartment: {},
      estimatedMarginByDepartment: {},
    };
    el.shadowRoot!.append(list);
    await list.updateComplete;
    const table = list.shadowRoot?.querySelector("wt-data-table");
    expect(table, "the module registers and renders the department list").toBeTruthy();
    await table!.updateComplete;
    const link = table!.shadowRoot!.querySelector<HTMLAnchorElement>(restaurantDepartmentRowLink)!;
    return { el, list, link };
  }
  it("delivers a plain department link once to its page owner without dashboard capture navigating first", async () => {
    const { el, list, link } = await listInDashboard();
    const before = location.href;
    const opened = vi.fn();
    list.addEventListener("open-department", opened);
    const event = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(opened).toHaveBeenCalledTimes(1);
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toEqual({
      departmentId: "d1",
      opener: link,
    });
    await flush(el);
    expect(location.href).toBe(before);
  });
  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])(
    "leaves a modified department link to the browser even inside dashboard capture: %j",
    async (options) => {
      const { el, list, link } = await listInDashboard();
      const before = location.href;
      const opened = vi.fn();
      list.addEventListener("open-department", opened);
      const event = new MouseEvent("click", {
        bubbles: true,
        composed: true,
        cancelable: true,
        ...options,
      });
      let preventedBeforeHarness: boolean | undefined;
      link.addEventListener(
        "click",
        (click) => {
          preventedBeforeHarness = click.defaultPrevented;
          click.preventDefault();
        },
        { once: true },
      );
      link.dispatchEvent(event);
      expect(preventedBeforeHarness).toBe(false);
      expect(opened).not.toHaveBeenCalled();
      await flush(el);
      expect(location.href).toBe(before);
    },
  );
});

describe("mounted public department pages", () => {
  afterEach(() => vi.restoreAllMocks());
  function deep(root: ParentNode, selector: string): HTMLElement | null {
    const own = root.querySelector<HTMLElement>(selector);
    if (own) return own;
    for (const child of root.querySelectorAll("*")) {
      const found = child.shadowRoot ? deep(child.shadowRoot, selector) : null;
      if (found) return found;
    }
    return null;
  }
  async function mountDepartments(
    path = "/venue-operations",
    permissions = ["venue.configure", "venue.view"],
    missingPeriods = false,
    liveDeli = false,
  ) {
    history.replaceState(null, "", path);
    const model = {
      departments: [
        {
          id: "d1",
          name: "Restaurant",
          tradingName: "House",
          active: true,
        },
        {
          id: "d2",
          name: "Deli",
          tradingName: "Shop",

          active: liveDeli,
        },
      ],
      zones: ["z1", "z2"].map((id) => ({
        id,
        name: id === "z1" ? "Terrace" : "Bar",
        departmentId: "d1",
        departmentName: "Restaurant",
        serviceMode: id === "z1" ? "table_tab" : "prepay",
        active: true,
      })),
      floorZones: ["z1", "z2"].map((id) => ({
        id,
        name: id === "z1" ? "Terrace" : "Bar",
        active: true,
      })),
      readiness: missingPeriods
        ? [{ code: "department.no_periods", departmentId: "d1", departmentName: "Restaurant" }]
        : [],
      salePolicies: { departments: [], zones: [] },
      needsClearingDepartmentIds: [],
      lateSendManagerDepartmentIds: [],
      warningMinutesByDepartment: {},
      estimatedMarginByDepartment: {},
    };
    const request: DashboardRequest = async (url) => {
      if (url === "/management-api/venue-service") return structuredClone(model) as never;
      if (url === "/management-api/venue-service/opening-hours")
        return {
          businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
          clockRevision: 0,
          currentBusinessDay: "2026-10-12",
          pending: null,
          timeZone: "Europe/Madrid",
          clockReadable: true,
          dayCutover: "06:00",
          menus: [],
          seasons: [],
          currentSeasonId: null,
          departments: model.departments.map(({ id, name, active }) => ({
            id,
            name,
            active,
            zones: [],
            periods: [],
            seasonWeeks: [],
          })),
        } as never;
      if (url.startsWith("/management-api/venue-service/opening-hours/year?"))
        return new Promise(() => {});
      if (url.endsWith("/transfers"))
        return {
          departmentId: "d1",
          receivingProfileId: null,
          destinationDepartmentIds: [],
        } as never;
      if (url === "/management-api/zones") return model.floorZones as never;
      if (
        url === "/management-api/venue-service/floor-plan-sets" ||
        url === "/management-api/venue-service/floor-plan-sets/period-choices"
      )
        return { departments: [] } as never;
      return [] as never;
    };
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({
        getVenueDepartments: vi.fn(async () =>
          model.departments.map((department) => ({
            ...department,
            isDefault: department.id === "d1",
          })),
        ),
        getDepartmentReceipt: vi.fn(async () => ({
          receipt: { operationDescription: "Dining service" },
          policy: { printTradingName: true },
          receiptLanguage: "es-ES",
          operationDescriptionRequired: true,
          languages: ["es-ES"],
          warningLanguages: [],
          venueAddress: [],
          receiptPrinter: { id: null, choices: [], venue: null },
        })),
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          roleIds: ["manager"],
          locale: "en-GB",
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          permissions,
          modules: ["venue-service"],
        }),
      }),
      request,
    });
    await flush(el);
    return el;
  }
  function find(app: DashboardApp, selector: string) {
    return deep(app.shadowRoot!, selector);
  }
  async function choose(app: DashboardApp, decision: "keep" | "discard") {
    const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
    await expect.poll(() => question.open).toBe(false);
  }
  async function draft(app: DashboardApp) {
    await expect.poll(() => find(app, "department-settings")).not.toBeNull();
    const box = find(app, 'wt-input[name="name"]') as WtInput;
    await box.updateComplete;
    await userEvent.fill(
      page.elementLocator(box.shadowRoot!.querySelector("input")!),
      "Draft restaurant",
    );
    await flush(app);
    return box;
  }
  it("opens the department list through the dashboard route and a department through its real row link", async () => {
    const app = await mountDepartments();
    await expect.poll(() => find(app, "departments-list")).not.toBeNull();
    expect(find(app, "departments-list")!.textContent).not.toContain("Ready for service");
    await expect.poll(() => find(app, restaurantDepartmentRowLink)).not.toBeNull();
    find(app, restaurantDepartmentRowLink)!.click();
    await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
    await expect.poll(() => find(app, "department-page")).not.toBeNull();
    expect(find(app, "department-page")!.shadowRoot!.querySelector("h1")!.textContent).toBe(
      "Restaurant",
    );
    expect(find(app, restaurantDepartmentRowLink)).toBeNull();
  });
  it("Departments asks before discarding Settings and restores the department list", async () => {
    const app = await mountDepartments("/venue-operations/department/d1");
    const box = await draft(app);
    const parent = find(app, "department-page")!.shadowRoot!.querySelector("a")!;
    await userEvent.click(page.elementLocator(parent));
    await choose(app, "keep");
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(box.value).toBe("Draft restaurant");
    await userEvent.click(page.elementLocator(parent));
    await choose(app, "discard");
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    await expect.poll(() => find(app, "departments-list")).not.toBeNull();
    expect(box.isConnected).toBe(false);
  });
  it("real Back keeps a dirty department, then Discard reaches the list and Forward reopens saved values", async () => {
    const app = await mountDepartments();
    await expect.poll(() => find(app, restaurantDepartmentRowLink)).not.toBeNull();
    find(app, restaurantDepartmentRowLink)!.click();
    const box = await draft(app);
    history.back();
    await choose(app, "keep");
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(box.value).toBe("Draft restaurant");
    history.back();
    await choose(app, "discard");
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    history.forward();
    await expect.poll(() => find(app, 'wt-input[name="name"]')?.getAttribute("name")).toBe("name");
    expect((find(app, 'wt-input[name="name"]') as WtInput).value).toBe("Restaurant");
    expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });
  it("an address naming the Receipts tab opens it with no question and keeps a Details draft", async () => {
    const app = await mountDepartments("/venue-operations/department/d1", [
      "venue.configure",
      "venue.view",
      "venue.configure",
    ]);
    const box = await draft(app);
    void navigationGuardFor(window)!.write("/venue-operations/department/d1/view/receipt");
    await noQuestionAt(app, "/venue-operations/department/d1/view/receipt");
    const form = find(app, "department-settings") as HTMLElement & { tab: string };
    await expect.poll(() => form.tab).toBe("receipt");
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Draft restaurant");
    await expect.poll(() => find(app, "dashboard-department-receipt-editor")).not.toBeNull();
  });
  async function chooseTab(app: DashboardApp, tab: string) {
    const strip = find(app, "department-settings")!.shadowRoot!.querySelector("wt-tabs")!;
    await strip.updateComplete;
    await userEvent.click(
      page.elementLocator(strip.shadowRoot!.querySelector(`[role=tab][data-key=${tab}]`)!),
    );
  }
  async function noQuestionAt(app: DashboardApp, path: string) {
    const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open || location.pathname === path).toBe(true);
    expect(question.open, "no leave question").toBe(false);
    await flush(app);
    expect(question.open, "no leave question").toBe(false);
    expect(location.pathname).toBe(path);
  }
  it('typing a name then choosing Service asks nothing, records /view/service and keeps "Draft restaurant"', async () => {
    const app = await mountDepartments("/venue-operations/department/d1");
    const box = await draft(app);
    await chooseTab(app, "service");
    await noQuestionAt(app, "/venue-operations/department/d1/view/service");
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Draft restaurant");
    expect(leaveCoordinatorFor(box)!.isDirty()).toBe(true);
  });
  it("Back from Service returns to Details with no question and the draft kept", async () => {
    const app = await mountDepartments("/venue-operations/department/d1");
    const box = await draft(app);
    await chooseTab(app, "service");
    await noQuestionAt(app, "/venue-operations/department/d1/view/service");
    history.back();
    await noQuestionAt(app, "/venue-operations/department/d1");
    const form = find(app, "department-settings") as HTMLElement & { tab: string };
    await expect.poll(() => form.tab).toBe("details");
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Draft restaurant");
  });
  it("Back from Service to an opening address naming an unknown view returns to Details with no question and the draft kept", async () => {
    const app = await mountDepartments("/venue-operations/department/d1/view/missing");
    const box = await draft(app);
    await chooseTab(app, "service");
    await noQuestionAt(app, "/venue-operations/department/d1/view/service");
    history.back();
    await noQuestionAt(app, "/venue-operations/department/d1");
    const form = find(app, "department-settings") as HTMLElement & { tab: string };
    await expect.poll(() => form.tab).toBe("details");
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Draft restaurant");
  });
  it("a Tables address for a department without table zones opens Details", async () => {
    const app = await mountDepartments(
      "/venue-operations/department/d2/view/tables",
      ["venue.configure", "venue.view"],
      false,
      true,
    );
    await noQuestionAt(app, "/venue-operations/department/d2");
    const form = find(app, "department-settings") as HTMLElement & { tab: string };
    await expect.poll(() => form.tab).toBe("details");
  });
  it("Forward after Back returns to Service with no question and the draft kept", async () => {
    const app = await mountDepartments("/venue-operations/department/d1");
    const box = await draft(app);
    await chooseTab(app, "service");
    await noQuestionAt(app, "/venue-operations/department/d1/view/service");
    history.back();
    await noQuestionAt(app, "/venue-operations/department/d1");
    history.forward();
    await noQuestionAt(app, "/venue-operations/department/d1/view/service");
    const form = find(app, "department-settings") as HTMLElement & { tab: string };
    await expect.poll(() => form.tab).toBe("service");
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Draft restaurant");
  });
  it("denies a department deep link without venue permission", async () => {
    const app = await mountDepartments("/venue-operations/department/d1", []);
    expect(location.pathname).toBe("/my-schedule");
    expect(find(app, "department-settings")).toBeNull();
    expect(navItem(app, "venue-operations")).toBeNull();
  });
  it("opens only Periods for a supervisor following a settings link without table zones", async () => {
    const app = await mountDepartments(
      "/venue-operations/department/d2/view/receipt",
      ["venue.view"],
      false,
      true,
    );
    await expect.poll(() => find(app, "periods-list")).not.toBeNull();
    expect(navItem(app, "venue-operations")).not.toBeNull();
    expect(find(app, "department-settings")).toBeNull();
    expect(find(app, "dashboard-department-receipt-editor")).toBeNull();
    const tabs = find(app, "department-viewer")!.shadowRoot!.querySelector("wt-tabs")!;
    expect(tabs.items.map(({ key }) => key)).toEqual(["periods"]);
    expect(tabs.value).toBe("periods");
  });
  it.each(["d1", "d2"])("Receipt opens the authoritative live department %s", async (id) => {
    const app = await mountDepartments(
      `/venue-operations/department/${id}/view/receipt?departmentId=d1`,
      ["venue.configure"],
      false,
      true,
    );
    const dialog = find(app, "department-page") as HTMLElement & { departmentId: string };
    expect(dialog).not.toBeNull();
    expect(dialog.departmentId).toBe(id);
    expect(find(app, restaurantDepartmentRowLink)).toBeNull();
    await expect.poll(() => find(app, "dashboard-department-receipt-editor")).not.toBeNull();
    expect((find(app, "department-settings") as HTMLElement & { tab: string }).tab).toBe("receipt");
    expect(
      (
        find(app, "dashboard-department-receipt-editor") as HTMLElement & {
          subject: { id: string };
        }
      ).subject.id,
    ).toBe(id);
    expect(find(app, 'wt-combobox[name="departmentId"]')).toBeNull();
    expect(find(app, "dashboard-venue-receipt-defaults-editor")).toBeNull();
    expect(find(app, '[data-test="receipt-language"]')).toBeNull();
  });
  it.each(["escape"] as const)(
    "the Receipts tab's %s Keeps then Discards one draft and returns to the list",
    async () => {
      const app = await mountDepartments("/venue-operations/department/d1/view/receipt", [
        "venue.configure",
      ]);
      await expect.poll(() => find(app, 'wt-input[name="email"]')).not.toBeNull();
      const field = find(app, 'wt-input[name="email"]') as WtInput;
      await field.updateComplete;
      await userEvent.fill(
        page.elementLocator(field.shadowRoot!.querySelector("input")!),
        "draft@example.com",
      );
      const close = () =>
        userEvent.click(
          page.elementLocator(find(app, "department-page")!.shadowRoot!.querySelector("a")!),
        );
      await close();
      await choose(app, "keep");
      expect(location.pathname).toBe("/venue-operations/department/d1/view/receipt");
      expect(field.value).toBe("draft@example.com");
      expect(find(app, restaurantDepartmentRowLink)).toBeNull();
      await close();
      await choose(app, "discard");
      await expect.poll(() => location.pathname).toBe("/venue-operations");
      expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      expect(find(app, "dashboard-department-receipt-editor")).toBeNull();
      expect(find(app, "department-page")).toBeNull();
    },
  );
  it("a missing department Receipt URL does not borrow another department", async () => {
    const app = await mountDepartments("/venue-operations/department/gone/view/receipt", [
      "venue.configure",
    ]);
    expect(find(app, "dashboard-department-receipt-editor")).toBeNull();
    expect(
      find(app, "venue-departments-shell")!.shadowRoot!.querySelector<
        HTMLElementTagNameMap["wt-banner"]
      >('[slot="row-refusal"] wt-banner')?.message,
    ).toBe("This department is no longer available.");
  });
  it("the supervisor department page omits Receipts", async () => {
    const app = await mountDepartments("/venue-operations/department/d1", ["venue.view"]);
    expect(find(app, "department-settings")).toBeNull();
    expect(find(app, "periods-list")).not.toBeNull();
    expect(find(app, 'button[data-key="receipt"]')).toBeNull();
    expect(find(app, "dashboard-department-receipt-editor")).toBeNull();
  });
  it.each([["venue.view"], ["booking.manage"], []])(
    "a Receipt deep link cannot bypass venue permission: %j",
    async (...permissions) => {
      const app = await mountDepartments("/venue-operations/department/d1/view/receipt", [
        "venue.view",
        ...permissions,
      ]);
      expect(find(app, "dashboard-department-receipt-editor")).toBeNull();
      expect(find(app, 'button[data-key="receipt"]')).toBeNull();
      expect(find(app, "department-settings")).toBeNull();
      expect(find(app, "periods-list")).not.toBeNull();
    },
  );
  it("the real sidebar returns to the bare list after accepting the department draft", async () => {
    const app = await mountDepartments("/venue-operations/department/d1");
    const box = await draft(app);
    navItem(app, "venue-operations")!.click();
    await choose(app, "keep");
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(box.value).toBe("Draft restaurant");
    navItem(app, "venue-operations")!.click();
    await choose(app, "discard");
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    expect(find(app, "department-page")).toBeNull();
    expect(find(app, "departments-list")).not.toBeNull();
    expect(box.value).toBe("Restaurant");
  });
  it("opens both editable zone rows in Details without a second history entry", async () => {
    const app = await mountDepartments();
    await expect.poll(() => find(app, restaurantDepartmentRowLink)).not.toBeNull();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const back = vi.spyOn(history, "back");
    find(app, restaurantDepartmentRowLink)!.click();
    await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
    expect(push).toHaveBeenCalledTimes(1);
    await expect.poll(() => find(app, "department-zone-rows")).not.toBeNull();
    const rows = find(app, "department-zone-rows")!.shadowRoot!;
    const names = [...rows.querySelectorAll("wt-input")];
    expect(names.map((input) => input.value)).toEqual(["Bar", "Terrace"]);
    expect(names.every((input) => !input.disabled)).toBe(true);
    const service = rows.querySelector("wt-segmented-control")!;
    expect(service.options.map((option) => option.value)).toEqual(["table", "counter"]);
    await userEvent.click(page.elementLocator(names[0]!.shadowRoot!.querySelector("input")!));
    await userEvent.keyboard("{Escape}");
    expect(location.pathname).toBe("/venue-operations/department/d1");
    expect(back).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(find(app, "department-settings")).not.toBeNull();
  });
  it("a deleted department deep link returns to the list without editable fields", async () => {
    const app = await mountDepartments("/venue-operations/department/d2");
    await expect.poll(() => find(app, "venue-departments-shell")).not.toBeNull();
    expect(
      find(app, "venue-departments-shell")!.shadowRoot!.querySelector<
        HTMLElementTagNameMap["wt-banner"]
      >('[slot="row-refusal"] wt-banner')?.message,
    ).toBe("This department is no longer available.");
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    expect(find(app, 'wt-input[name="name"]')).toBeNull();
    expect(find(app, "department-settings")).toBeNull();
    expect(find(app, '[data-test="enable-department"]')).toBeNull();
    expect(find(app, "departments-list")).not.toBeNull();
    expect(find(app, '[data-test="save-editor"]')).toBeNull();
    navItem(app, "venue-operations")!.click();
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    await expect.poll(() => find(app, "departments-list")).not.toBeNull();
  });
  it("an unknown department clears the item address and keeps unrelated query values", async () => {
    const app = await mountDepartments("/venue-operations/department/gone?source=bookmark");
    await expect.poll(() => find(app, "venue-departments-shell")).not.toBeNull();
    const shell = find(app, "venue-departments-shell")!;
    expect(
      shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[slot="row-refusal"] wt-banner',
      )?.message,
    ).toBe("This department is no longer available.");
    await expect.poll(() => location.pathname).toBe("/venue-operations");
    expect(location.search).toBe("?source=bookmark");
    expect(find(app, "department-settings")).toBeNull();
    expect(find(app, "departments-list")).not.toBeNull();
  });
  it.each(["departments", "zones", "status", "menus", "kitchen"])(
    "a saved %s bookmark opens the list without an extra history entry",
    async (view) => {
      const push = vi.spyOn(history, "pushState");
      const app = await mountDepartments(`/venue-operations/view/${view}?source=bookmark`);
      await expect.poll(() => find(app, "departments-list")).not.toBeNull();
      expect(location.pathname).toBe("/venue-operations");
      expect(location.search).toBe("?source=bookmark");
      expect(push).not.toHaveBeenCalled();
    },
  );

  const periodsPage = "/venue-operations/department/d1/view/periods";
  const periodsList = (app: DashboardApp) => find(app, "periods-list") ?? null;

  it("the real Set up periods link opens the Periods tab without discarding Settings edits", async () => {
    const app = await mountDepartments("/venue-operations/department/d1", undefined, true);
    const box = await draft(app);
    const link = find(app, '[part="setup-issue"] a') as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe(periodsPage);
    const pushed = vi.spyOn(history, "pushState");
    link.click();
    await noQuestionAt(app, periodsPage);
    expect(box.value).toBe("Draft restaurant");
    expect(new URL(navigationGuardFor(window)!.href).pathname).toBe(location.pathname);
    expect(
      pushed.mock.calls.map((call) => new URL(String(call[2]), location.origin).pathname),
    ).toEqual([periodsPage]);
    await expect.poll(() => periodsList(app)).not.toBeNull();
    expect(leaveCoordinatorFor(app)!.isDirty()).toBe(true);
  });

  it("the real Set up periods link has its own history entry and returns through Back and Forward", async () => {
    const app = await mountDepartments("/venue-operations/department/d1", undefined, true);
    await expect.poll(() => find(app, '[part="setup-issue"] a')).not.toBeNull();
    const pushed = vi.spyOn(history, "pushState");
    const pushedPaths = () =>
      pushed.mock.calls.map((call) => new URL(String(call[2]), location.origin).pathname);
    find(app, '[part="setup-issue"] a')!.click();
    await expect.poll(() => location.pathname).toBe(periodsPage);
    await expect.poll(() => periodsList(app)).not.toBeNull();
    expect(pushedPaths()).toEqual([periodsPage]);
    history.back();
    await expect.poll(() => location.pathname).toBe("/venue-operations/department/d1");
    await expect.poll(() => find(app, "department-settings")).not.toBeNull();
    expect(pushedPaths()).toEqual([periodsPage]);
    const box = await draft(app);
    history.forward();
    await noQuestionAt(app, periodsPage);
    expect(box.value).toBe("Draft restaurant");
    expect(new URL(navigationGuardFor(window)!.href).pathname).toBe(location.pathname);
    expect(pushedPaths()).toEqual([periodsPage]);
    await expect.poll(() => periodsList(app)).not.toBeNull();
    expect(leaveCoordinatorFor(app)!.isDirty()).toBe(true);
  });

  it("opens Add period under the department tabs", async () => {
    const app = await mountDepartments(periodsPage);
    await expect
      .poll(() => find(app, "[data-test=add-period]")?.hasAttribute("disabled"))
      .toBe(false);
    find(app, "[data-test=add-period]")!.click();
    await expect.poll(() => location.pathname).toBe(periodsPage + "/period/new");
    await expect.poll(() => find(app, "period-dialog")).not.toBeNull();
  });

  for (const role of ["manager", "supervisor"]) {
    const rights = role === "manager" ? undefined : ["venue.view"];
    it(`opens the only active department’s Periods tab for a ${role} with a saved link`, async () => {
      const app = await mountDepartments("/periods", rights);
      await expect.poll(() => location.pathname).toBe(periodsPage);
      await expect.poll(() => find(app, "periods-list")).not.toBeNull();
    });

    it(`lets a ${role} choose between departments from a saved Floor plans link`, async () => {
      const app = await mountDepartments("/floor-plans", rights, false, true);
      await expect.poll(() => location.pathname).toBe("/venue-operations");
      await expect.poll(() => find(app, "departments-list")).not.toBeNull();
    });
  }

  it("opens Floor plans directly for the only active department", async () => {
    const app = await mountDepartments("/floor-plans");
    await expect
      .poll(() => location.pathname)
      .toBe("/venue-operations/department/d1/view/floor-plans");
    await expect.poll(() => find(app, "dashboard-floor-plans-screen")).not.toBeNull();
  });
});

it("A182 old canvas URL falls back to the role home without a canvas navigation entry", async () => {
  history.replaceState(null, "", "/canvas-editor");
  const api = stubApi();
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  expect(navCanvasEditor(el)).toBeNull();
  expect(screenCanvasEditor(el)).toBeNull();
  expect(mountedScreens(el)).toEqual(["dashboard-overview-screen"]);
});

it.each([false, true])("passes admin authority to the staff screen (%s)", async (admin) => {
  const api = stubApi({
    getMe: vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: ["venue.view", "person.manage", ...(admin ? ["person.admin"] : [])],
    }),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  navStaff(el)!.click();
  await flush(el);
  expect((staff(el) as HTMLElementTagNameMap["dashboard-staff-screen"]).canAdminister).toBe(admin);
});

it.each([false, true])(
  "passes the personal-data export permission to the staff screen (%s)",
  async (canExport) => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: [
          "venue.view",
          "person.manage",
          canExport ? "personal_data.export" : "person.admin",
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    navStaff(el)!.click();
    await flush(el);
    expect(
      (staff(el) as HTMLElementTagNameMap["dashboard-staff-screen"]).canExportPersonalData,
    ).toBe(canExport);
  },
);

it("signs out through the leave coordinator when the staff screen asks for an administrator", async () => {
  const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  navStaff(el)!.click();
  await flush(el);
  const coordinator = leaveCoordinatorFor(staff(el)!)!;
  const request = vi.spyOn(coordinator, "request");

  staff(el)!.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }));
  await flush(el);

  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith({
    scopes: "all",
    reason: "signout",
    proceed: expect.any(Function),
  });
  await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
  expect(login(el)).toBeTruthy();
  expect(staff(el)).toBeNull();
});

const ordersScreen = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-orders-screen");

it.each([
  ["orders", false],
  ["orders", true],
  ["sales/daily-report/2026-09-30", false],
  ["sales/daily-report/2026-09-30", true],
] as const)(
  "shows the invoice link in Order details only with invoice access (%s, %s)",
  async (screen, canInspect) => {
    const orderId = "e518d75c-cecf-41c3-9919-48e1dc522d0d";
    const saleId = "00000000-0000-4000-8000-000000000012";
    history.replaceState(null, "", `/${screen}/order/${orderId}`);
    const viewer = venueViewer(canInspect ? ["report.view", "invoice.inspect"] : ["report.view"]);
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue(viewer),
      getOrder: vi.fn().mockResolvedValue({
        row: {
          kind: "bill",
          id: orderId,
          at: "2026-09-30T12:00:00Z",
          orderNumber: 12,
          label: null,
          partyId: null,
          partyName: null,
          tables: ["Table 5"],
          counter: false,
          saleId,
          invoiceNumber: "A/12",
          invoiceType: "F2",
          correctives: [],
          status: "paid",
          credited: null,
          total: "30.00",
          stillOwed: null,
          staff: [],
          departedAt: null,
        },
        lines: [],
        timeZone: "UTC",
        guest: {},
        discounts: [],
        takenOffByBox: [],
        invoices: [
          {
            kind: "invoice",
            number: "A/12",
            saleId,
            issueDay: "2026-09-30",
            issuedAt: "2026-09-30T12:30:00Z",
            total: "30.00",
            rungBy: null,
          },
        ],
        reissue: null,
        tenders: [],
        payments: [],
        party: null,
        departure: null,
        reprints: [],
        deliveries: null,
        invoicePdfDownloads: [],
      } satisfies OrderDetailDto),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    const dialog = () =>
      (screen === "orders" ? ordersScreen(el) : sales(el))?.shadowRoot?.querySelector(
        "dashboard-order-detail-dialog",
      );
    await expect.poll(() => dialog()?.shadowRoot?.textContent).toContain("A/12");
    expect(dialog()!.shadowRoot!.querySelector("a")?.getAttribute("href") ?? null).toBe(
      canInspect ? `/invoices/from/2026-09-30/to/2026-09-30/invoice/${saleId}` : null,
    );
    if (screen !== "orders") {
      dialog()!.shadowRoot!.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
      await expect.poll(() => location.pathname).toBe(`/${screen}`);
      await expect.poll(() => dialog()?.orderId).toBeNull();
    }
  },
);

const findScreen = (el: DashboardApp) =>
  el.shadowRoot!.querySelector("dashboard-find-customer-screen");

it.each([false, true])(
  "passes the personal-data export permission to Find a customer (%s)",
  async (canExport) => {
    history.replaceState(null, "", "/find");
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([]),
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: [
          "venue.view",
          "report.view",
          canExport ? "personal_data.export" : "report.export",
        ],
      }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(findScreen(el)!.canExportPersonalData).toBe(canExport);
  },
);

it("signs out when Find a customer asks for an administrator", async () => {
  history.replaceState(null, "", "/find");
  const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  expect(findScreen(el)).not.toBeNull();

  findScreen(el)!.dispatchEvent(
    new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
  );

  await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
  await expect.poll(() => login(el)).toBeTruthy();
  expect(findScreen(el)).toBeNull();
});

it("returns to Email when its administrator sign-in completes", async () => {
  history.replaceState(null, "", "/email");
  const getMe = vi.fn().mockResolvedValue(meResponse);
  const api = stubApi({
    getMe,
    getEmailInbox: vi.fn().mockResolvedValue({ mode: "unconfigured", count: 0, messages: [] }),
    getEmailSettings: vi
      .fn()
      .mockResolvedValue({ mode: "unconfigured", editable: false, settings: null }),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  const email = () => el.shadowRoot!.querySelector("dashboard-email-screen");
  expect(email()).not.toBeNull();

  emit(email()!, "admin-sign-in");
  await expect.poll(() => login(el)).toBeTruthy();
  expect(api.logout).toHaveBeenCalledOnce();
  expect(email()).toBeNull();
  expect(location.pathname).toBe("/email");

  getMe.mockResolvedValue({
    ...meResponse,
    roleIds: ["admin"],
    permissions: [...meResponse.permissions, "node.manage"],
  });
  emitLoggedIn(login(el)!);
  await expect.poll(email).not.toBeNull();
  expect(location.pathname).toBe("/email");
});

const backupScreen = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-backup-screen");

it("signs out when the Backups screen asks for an administrator", async () => {
  history.replaceState(null, "", "/backup");
  const api = stubApi();
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  expect(backupScreen(el)).not.toBeNull();

  backupScreen(el)!.dispatchEvent(
    new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
  );

  await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
  await expect.poll(() => login(el)).toBeTruthy();
  expect(backupScreen(el)).toBeNull();
});

it.each(["demo", "live"] as const)(
  "hands the Backups screen the box's setup choice from /me (%s)",
  async (intent) => {
    history.replaceState(null, "", "/backup");
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...meResponse, onboardingIntent: intent }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(backupScreen(el)!.onboardingIntent).toBe(intent);
  },
);

describe("the Users screen's administrator sign-in, pressed for real", () => {
  const marta: PersonSummary = {
    personId: "p2",
    displayName: "Marta",
    firstNames: "Marta",
    lastNames: "Lewis",
    telephone: null,
    roleIds: ["staff"],
    status: "active",
    hasPassword: false,
    hasTotp: false,
    email: null,
  };

  async function refusedOnUsers(): Promise<{ el: DashboardApp; api: DashboardApi }> {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        permissions: ["venue.view", "person.manage", "personal_data.export"],
      }),
      listStaff: vi.fn().mockResolvedValue([marta]),
      downloadPersonalData: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    navStaff(el)!.click();
    await flush(el);
    await expect
      .poll(() => staff(el)!.shadowRoot!.querySelector("dashboard-staff-list"))
      .not.toBeNull();
    staff(el)!
      .shadowRoot!.querySelector("dashboard-staff-list")!
      .dispatchEvent(
        new CustomEvent("download-person-data", {
          detail: { personId: "p2" },
          bubbles: true,
          composed: true,
        }),
      );
    await expect.poll(() => signInButton(el)).not.toBeNull();
    return { el, api };
  }

  const signInButton = (el: DashboardApp) =>
    staff(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=admin-sign-in]");

  async function choose(el: DashboardApp, decision: "keep" | "discard") {
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
    await expect.poll(() => question.open).toBe(false);
  }

  it("signs out when the button is pressed", async () => {
    const { el, api } = await refusedOnUsers();
    signInButton(el)!.click();
    await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
    await expect.poll(() => login(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
  });

  it("stays signed in when the person keeps an unsaved change, and signs out once they discard it", async () => {
    const { el, api } = await refusedOnUsers();
    const coordinator = leaveCoordinatorFor(staff(el)!)!;
    let value = "Original";
    const scope = coordinator.register({
      id: staff(el)!,
      current: () => value,
      snapshot: (v) => v,
      equal: (a, b) => a === b,
      restore: (v) => {
        value = v;
      },
    });
    value = "Edited";
    scope.changed();
    expect(coordinator.isDirty()).toBe(true);

    signInButton(el)!.click();
    await choose(el, "keep");
    expect(api.logout).not.toHaveBeenCalled();
    expect(staff(el)).not.toBeNull();
    expect(login(el)).toBeFalsy();

    signInButton(el)!.click();
    await choose(el, "discard");
    await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
    await expect.poll(() => login(el)).toBeTruthy();
    expect(staff(el)).toBeNull();
  });
});

describe("startup zone repair", () => {
  it.each(["staff", "manager"])("mounts %s repair before ordinary loaders", async (role) => {
    history.replaceState(null, "", "/sales");
    const start = vi.fn();
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        ...meResponse,
        roleIds: [role],
        permissions: role === "manager" ? ["venue.configure"] : [],
        tradingAdmission: { state: "invalid" },
      }),
      getVenueZoneRepair: vi.fn().mockResolvedValue({
        category: "invalid",
        eligible: true,
        clockRevision: 2,
        suggestion: "Europe/Madrid",
        admission: { state: "invalid" },
        preview: {
          civilDate: "2026-10-15",
          timeOfDay: "01:30:00",
          businessDay: "2026-10-14",
          dayCutover: "06:00",
        },
      }),
      getVenueDetails: vi.fn(),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api,
      request: stubRequest,
      liveUpdates: { start, stop: vi.fn() },
    });
    await expect
      .poll(() => el.shadowRoot!.querySelector("dashboard-venue-zone-repair"))
      .not.toBeNull();
    expect(start).not.toHaveBeenCalled();
    for (const method of [
      "getContentLanguages",
      "listAlerts",
      "getVenueTheme",
      "getVenueDetails",
      "getSalesPeriod",
    ] as const)
      expect(api[method]).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("aside")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Deli Test SL");
    const repair = el.shadowRoot!.querySelector("dashboard-venue-zone-repair")!;
    await expect
      .poll(() => !!repair.shadowRoot?.querySelector("[data-test=confirm]"))
      .toBe(role === "manager");
    expect(api.getVenueZoneRepair).toHaveBeenCalledTimes(role === "manager" ? 1 : 0);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=zone-logout]")!.click();
    await expect.poll(() => login(el)).not.toBeNull();
    expect(api.logout).toHaveBeenCalledTimes(1);
  });

  it("does not reopen repair from a session response older than logout", async () => {
    let answer!: (value: unknown) => void;
    const api = stubApi({
      getMe: vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    window.dispatchEvent(
      new CustomEvent("waitron-session-invalid", {
        detail: { code: "management_session.expired" },
      }),
    );
    answer({ ...meResponse, tradingAdmission: { state: "invalid" } });
    await flush(el);
    expect(login(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-venue-zone-repair")).toBeNull();
  });
});

it("retains repair on browser history changes without mounting ordinary screens", async () => {
  const api = stubApi({
    getMe: vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: [],
      tradingAdmission: { state: "invalid" },
    }),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-venue-zone-repair"))
    .not.toBeNull();
  history.pushState(null, "", "/sales");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(el.shadowRoot!.querySelector("dashboard-venue-zone-repair")).not.toBeNull();
  expect(sales(el)).toBeNull();
  expect(api.getContentLanguages).not.toHaveBeenCalled();
});

it("keeps the newer session status when an older probe finishes last", async () => {
  const resolvers: ((value: unknown) => void)[] = [];
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      ...meResponse,
      permissions: [],
      tradingAdmission: { state: "invalid" },
    })
    .mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
  const api = stubApi({ getMe: read });
  const start = vi.fn();
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api,
    request: stubRequest,
    liveUpdates: { start, stop: vi.fn() },
  });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-venue-zone-repair"))
    .not.toBeNull();
  window.dispatchEvent(new Event("visibilitychange"));
  document.dispatchEvent(new Event("visibilitychange"));
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => resolvers.length).toBe(2);
  resolvers[1]!({
    ...meResponse,
    permissions: [],
    tradingAdmission: { state: "restart_required" },
  });
  await flush(el);
  resolvers[0]!({ ...meResponse, tradingAdmission: { state: "ready" } });
  await flush(el);
  expect(el.shadowRoot!.querySelector("dashboard-venue-zone-repair")).not.toBeNull();
  expect(start).not.toHaveBeenCalled();
});

it("switches repair language locally without requesting a forbidden profile write", async () => {
  const api = stubApi({
    getMe: vi.fn().mockResolvedValue({
      ...meResponse,
      locale: "en-GB",
      sessionDefault: "en-GB",
      permissions: [],
      tradingAdmission: { state: "invalid" },
    }),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-venue-zone-repair"))
    .not.toBeNull();
  expect(document.documentElement.lang).toBe("en-GB");
  el.shadowRoot!.querySelector("wt-language-chooser")!.dispatchEvent(
    new CustomEvent("wt-locale-selected", {
      detail: { code: "es-ES" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => currentLocale()).toBe("es-ES");
  expect(document.documentElement.lang).toBe("es-ES");
  expect(api.putLocale).not.toHaveBeenCalled();
});
it("leaves the repair page for sign-in when the session expires, with no leave question", async () => {
  const status = {
    eligible: true,
    category: "invalid",
    suggestion: "Europe/Madrid",
    clockRevision: 0,
    admission: { state: "invalid" },
    preview: {
      civilDate: "2026-10-15",
      timeOfDay: "01:30:00",
      businessDay: "2026-10-14",
      dayCutover: "06:00",
    },
  };
  const api = stubApi({
    getMe: vi.fn().mockResolvedValue({
      ...meResponse,
      permissions: ["venue.configure", "venue.view"],
      tradingAdmission: { state: "invalid" },
    }),
    getVenueZoneRepair: vi.fn().mockResolvedValue(status),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("dashboard-venue-zone-repair")
        ?.shadowRoot?.querySelector("[data-test=confirm]"),
    )
    .toBeTruthy();
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => login(el)).not.toBeNull();
  const after = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(after);
  expect(after.defaultPrevented).toBe(false);
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(el.shadowRoot!.querySelector("dashboard-venue-zone-repair")).toBeNull();
});

describe.each(["light", "dark"] as const)("staff zone repair in %s", (theme) => {
  it.each([
    ["en-GB", "Sign in as a manager", "signs you out"],
    ["es-ES", "Iniciar sesión como responsable", "cierra tu sesión"],
  ])(
    "offers staff a manager sign-in from zone repair in %s and opens login after signing them out",
    async (locale, label, explanation) => {
      chooseTheme(theme);
      const api = stubApi({
        getMe: vi.fn().mockResolvedValue({
          ...meResponse,
          locale,
          sessionDefault: locale,
          roleIds: ["staff"],
          permissions: [],
          tradingAdmission: { state: "invalid" },
        }),
      });
      const { el } = await mountWidget<DashboardApp>(
        "dashboard-app",
        { api, request: stubRequest },
        theme,
      );
      await expect
        .poll(() => el.shadowRoot!.querySelector("dashboard-venue-zone-repair"))
        .not.toBeNull();
      const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=zone-sign-in]");
      expect(button).not.toBeNull();
      expect(button!.textContent).toContain(label);
      expect(
        el.shadowRoot!.querySelector("[data-test=zone-sign-in-explanation]")!.textContent,
      ).toContain(explanation);
      const viewport = { width: innerWidth, height: innerHeight };
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 900);
          await el.updateComplete;
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
          await page.screenshot({
            path: `__screenshots__/a696-sign-in/${locale}-${theme}-${width}.png`,
            fullPage: true,
          });
        }
      } finally {
        chooseTheme("device");
        await page.viewport(viewport.width, viewport.height);
      }
      button!.click();
      await expect.poll(() => login(el)).not.toBeNull();
      expect(api.logout).toHaveBeenCalledOnce();
      expect(el.shadowRoot!.querySelector("dashboard-venue-zone-repair")).toBeNull();
      expect(api.getContentLanguages).not.toHaveBeenCalled();
    },
  );
});

it.each([false, true])(
  "passes administrator access to profile mail recovery (%s)",
  async (admin) => {
    history.replaceState(null, "", "/profile");
    const api = stubApi({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, permissions: admin ? ["person.admin"] : [] }),
      getProfile: vi.fn().mockResolvedValue(ownProfile),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen")!.canAdminister,
    ).toBe(admin);
  },
);

it("profile mail recovery signs out through the leave coordinator", async () => {
  history.replaceState(null, "", "/profile");
  const api = stubApi({ getProfile: vi.fn().mockResolvedValue(ownProfile) });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  const profile = el.shadowRoot!.querySelector<ProfileScreen>("dashboard-profile-screen")!;
  const request = vi.spyOn(leaveCoordinatorFor(profile)!, "request");
  profile.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith({
    scopes: "all",
    reason: "signout",
    proceed: expect.any(Function),
  });
  await vi.waitFor(() => expect(api.logout).toHaveBeenCalledOnce());
  expect(login(el)).toBeTruthy();
});

it("returns to English sign-in before locale reads answer", async () => {
  setLocale("es-ES");
  const api = stubApi({
    getMe: vi.fn().mockRejectedValue({ code: "management_session.expired" }),
    getLocales: vi.fn(() => new Promise(() => undefined)),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await vi.waitFor(() => expect(login(el)).not.toBeNull());
  expect(currentLocale()).toBe("en-GB");
});

describe("dashboard-app: About Waitron", () => {
  const released = {
    release: { version: "1.2.3", releasedOn: "2026-12-03" },
    build: "abc1234",
  };
  const aboutDialog = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<AboutDialog>("dashboard-about-dialog")!;
  const foot = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<HTMLElement>(".login-page [data-test=about-foot]");
  const signedOut = (overrides: Record<string, unknown>) =>
    stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      ...overrides,
    });

  it("the account menu offers About Waitron between Language and Log out", async () => {
    const api = stubApi({ getLegalAbout: vi.fn().mockResolvedValue(released) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const menu = accountMenuTrigger(el)!;
    expect([...menu.children].map((child) => child.getAttribute("data-test")).slice(-4)).toEqual([
      "language-row",
      null,
      "about",
      "logout",
    ]);
    expect(menu.querySelector("[data-test=about]")!.textContent!.trim()).toBe(t("about.title"));
  });

  it("About Waitron opens the window with what /legal/about answered", async () => {
    const api = stubApi({ getLegalAbout: vi.fn().mockResolvedValue(released) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    expect(aboutDialog(el).open).toBe(false);
    accountMenuTrigger(el)!.querySelector<HTMLElement>("[data-test=about]")!.click();
    await flush(el);
    expect(aboutDialog(el).open).toBe(true);
    await vi.waitFor(() => expect(aboutDialog(el).about).toEqual(released));
    aboutDialog(el).dispatchEvent(
      new CustomEvent("about-close", { bubbles: true, composed: true }),
    );
    await flush(el);
    expect(aboutDialog(el).open).toBe(false);
  });

  it("keeps the release off the sign-in page while checking the address and outside", async () => {
    const config = deferred<{ configured: boolean; outside: boolean }>();
    const api = signedOut({
      getLegalAbout: vi.fn().mockResolvedValue(released),
      getGoogleConfig: vi.fn(() => config.promise),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await vi.waitFor(() => expect(api.getGoogleConfig).toHaveBeenCalledOnce());
    await flush(el);
    expect.soft(foot(el)).toBeNull();
    config.resolve({ configured: false, outside: true });
    await flush(el);
    expect(foot(el)).toBeNull();
    expect(api.getLegalAbout).not.toHaveBeenCalled();
  });

  it("the sign-in screen's foot names the release and opens the same window", async () => {
    const api = signedOut({ getLegalAbout: vi.fn().mockResolvedValue(released) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() =>
      expect(foot(el)?.textContent?.trim()).toBe(fill("about.foot", { version: "1.2.3" })),
    );
    expect(api.getLegalAbout).toHaveBeenCalledOnce();
    foot(el)!.click();
    await flush(el);
    expect(aboutDialog(el).open).toBe(true);
    expect(aboutDialog(el).about).toEqual(released);
    expect(api.getLegalAbout).toHaveBeenCalledOnce();
  });

  it("the sign-in foot is as wide as its words and centred under the card", async () => {
    const api = signedOut({
      getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "abc1234" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(foot(el)).not.toBeNull());
    const inner = foot(el)!.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    const card = login(el)!.shadowRoot!.querySelector(".screen")!.getBoundingClientRect();
    expect(inner.width).toBeLessThan(card.width / 2);
    const middle = (box: DOMRect) => box.left + box.width / 2;
    expect(Math.abs(middle(inner) - middle(card))).toBeLessThanOrEqual(1);
  });

  it("the sign-in foot reads About Waitron when the box has no release", async () => {
    const api = signedOut({
      getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "abc1234" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(api.getLegalAbout).toHaveBeenCalledOnce());
    await flush(el);
    expect(foot(el)!.textContent!.trim()).toBe(t("about.title"));
  });

  it("a failed /legal/about read still offers the foot", async () => {
    const api = signedOut({
      getLegalAbout: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(api.getLegalAbout).toHaveBeenCalledOnce());
    await flush(el);
    expect(foot(el)!.textContent!.trim()).toBe(t("about.title"));
    foot(el)!.click();
    await flush(el);
    expect(aboutDialog(el).open).toBe(true);
    expect(aboutDialog(el).about).toBeNull();
  });

  it("opening the window after a failed read asks /legal/about again", async () => {
    const api = signedOut({
      getLegalAbout: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValueOnce(released),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(api.getLegalAbout).toHaveBeenCalledOnce());
    await flush(el);
    expect(foot(el)!.textContent!.trim()).toBe(t("about.title"));
    foot(el)!.click();
    await flush(el);
    expect(aboutDialog(el).open).toBe(true);
    await vi.waitFor(() => expect(aboutDialog(el).about).toEqual(released));
    expect(api.getLegalAbout).toHaveBeenCalledTimes(2);
    expect(foot(el)!.textContent!.trim()).toBe(fill("about.foot", { version: "1.2.3" }));
  });
});

const accountsRole = {
  id: "accounts",
  builtInKey: null,
  name: "Accountant",
  permissions: ["report.view"],
  holderCount: 2,
};

function accessRoles(el: DashboardApp) {
  return el.shadowRoot!.querySelector("dashboard-access-roles-screen");
}

describe("Access roles item addresses", () => {
  const listPath = "/access-roles";
  const rolePath = "/access-roles/role/accounts";
  const roles = [...accessRoleChoices, accountsRole];

  async function mountRoles(overrides: Partial<DashboardApi> = {}, url = listPath) {
    history.replaceState(null, "", url);
    const getMe = vi.fn().mockResolvedValue(venueViewer(["person.admin", "report.view"]));
    const api = stubApi({ getMe, listAccessRoles: vi.fn().mockResolvedValue(roles), ...overrides });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const root = accessRoles(el)!.shadowRoot!;
    const control = (name: string) =>
      root.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test="${name}"]`);
    const deleteDialog = () => root.querySelector("wt-delete-dialog");
    const deleteConfirm = () =>
      deleteDialog()?.shadowRoot?.querySelector<HTMLElement>('[data-test="delete-confirm"]');
    const editor = () => root.querySelector('[data-test="editor"]');
    const row = () =>
      root
        .querySelector("wt-data-table")
        ?.shadowRoot?.querySelector<HTMLElement>('[data-row-key="accounts"] .row-activate');
    const open = async () => {
      await expect.poll(row).toBeTruthy();
      await userEvent.click(row()!);
      await expect.poll(editor).toBeTruthy();
      expect(location.pathname).toBe(rolePath);
    };
    const changeName = async (testId: "role-name" | "copy-name", value: string) => {
      const field = root.querySelector<HTMLElementTagNameMap["wt-input"]>(`[data-test=${testId}]`)!;
      await field.updateComplete;
      await userEvent.fill(field.shadowRoot!.querySelector("input")!, value);
      return field;
    };
    return { el, root, control, deleteDialog, deleteConfirm, editor, row, open, changeName, getMe };
  }

  it("opens Add at its own address with Name focused and returns to the list on Back", async () => {
    const { control, root, editor } = await mountRoles();
    await userEvent.click(control("create")!);
    await expect.poll(editor).toBeTruthy();
    expect(location.pathname).toBe("/access-roles/role/new");
    const focused = () => root.querySelector("wt-input")?.shadowRoot?.activeElement?.localName;
    await expect.poll(focused).toBe("input");
    history.back();
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect.poll(editor).toBeNull();
    history.forward();
    await expect.poll(focused).toBe("input");
    await userEvent.click(control("back")!);
    await expect.poll(() => location.pathname).toBe(listPath);
  });

  it("keeps Access roles Back and Forward after rechecking the session", async () => {
    const { el, root, editor, row, open, getMe } = await mountRoles();
    await open();
    await expect.poll(() => root.activeElement?.textContent).toBe("Accountant");
    const probes = getMe.mock.calls.length;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => getMe.mock.calls.length).toBeGreaterThan(probes);
    await flush(el);
    history.back();
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect.poll(editor).toBeNull();
    await expect
      .poll(() => root.querySelector("wt-data-table")?.shadowRoot?.activeElement)
      .toBe(row());
    history.forward();
    await expect.poll(() => editor()?.querySelector("h1")?.textContent).toBe("Accountant");
    expect(location.pathname).toBe(rolePath);
  });

  it.each([
    ["Back", () => history.back()],
    ["Close", closeProfileButton],
  ] as const)(
    "keeps an edited Access role draft after leaving Your profile with %s",
    async (_label, close) => {
      const { el, editor, open, changeName } = await mountRoles();
      await open();
      await changeName("role-name", "Accounts team");
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
      await expect.poll(() => location.pathname).toBe("/profile");
      await flush(el);
      close(el);
      await expect.poll(() => location.pathname).toBe(rolePath);
      await expect
        .poll(
          () =>
            editor()?.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="roleName"]')
              ?.value,
        )
        .toBe("Accounts team");
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    },
  );

  it("returns from Your profile to the Access role that saved while it opened", async () => {
    const pending = deferred<void>();
    const renameAccessRole = vi.fn(() => pending.promise);
    const refresh = deferred<typeof roles>();
    const listAccessRoles = vi
      .fn()
      .mockResolvedValueOnce(roles)
      .mockImplementation(() => refresh.promise);
    const { el, editor, open, changeName, control } = await mountRoles({
      renameAccessRole,
      listAccessRoles,
    });
    await open();
    await changeName("role-name", "Accounts team");
    await userEvent.click(control("save")!);
    await expect.poll(() => renameAccessRole.mock.calls.length).toBe(1);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="profile"]')!.click();
    const guard = navigationGuardFor(window)!;
    await expect.poll(() => guard.hasPendingNavigation).toBe(true);
    expect(location.pathname).toBe(rolePath);
    pending.resolve();
    try {
      await expect.poll(() => location.pathname).toBe("/profile");
      await expect.poll(() => listAccessRoles.mock.calls.length).toBe(2);
      history.back();
      await expect.poll(() => location.pathname).toBe(rolePath);
      await expect.poll(() => editor()?.querySelector("h1")?.textContent).toBe("Accounts team");
    } finally {
      refresh.resolve(
        roles.map((role) => (role.id === "accounts" ? { ...role, name: "Accounts team" } : role)),
      );
    }
  });

  it("keeps a copied Access role address during a failed list read and opens it after Try again", async () => {
    const listAccessRoles = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.failed" })
      .mockResolvedValue(roles);
    const { root, editor } = await mountRoles({ listAccessRoles }, rolePath);
    const tablePanel = () =>
      root.querySelector("wt-data-table")?.shadowRoot?.querySelector("[data-first-read-failed]") ??
      null;
    await expect.poll(tablePanel).toBeTruthy();
    expect(location.pathname).toBe(rolePath);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      ),
    ).toBeNull();
    await userEvent.click(tablePanel()!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await expect.poll(() => editor()?.querySelector("h1")?.textContent).toBe("Accountant");
    expect(tablePanel()).toBeNull();
    const opened = navigationGuardFor(window)!.position.index;
    await userEvent.click(root.querySelector<HTMLElement>('wt-form-actions [slot="cancel"]')!);
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect.poll(editor).toBeNull();
    expect(navigationGuardFor(window)!.position.index).toBe(opened);
  });

  it("clears a missing Access role address after a successful read", async () => {
    const { root, editor, open } = await mountRoles({}, "/access-roles/role/missing");
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect
      .poll(
        () =>
          root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-banner[variant="floating-dismissible"]',
          )?.message,
      )
      .toBe(codeMessage("role.not_found"));
    expect(root.querySelectorAll('wt-banner[variant="floating-dismissible"]')).toHaveLength(1);
    expect(editor()).toBeNull();
    await open();
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      ),
    ).toBeNull();
  });

  it("clears the missing Access role refusal when Add opens a new role", async () => {
    const { control, root, editor } = await mountRoles({}, "/access-roles/role/missing");
    await expect
      .poll(() =>
        root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
          'wt-banner[variant="floating-dismissible"]',
        ),
      )
      .toBeTruthy();
    await userEvent.click(control("create")!);
    await expect.poll(editor).toBeTruthy();
    await userEvent.click(root.querySelector<HTMLElement>('wt-form-actions [slot="cancel"]')!);
    await expect.poll(editor).toBeNull();
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      ),
    ).toBeNull();
  });

  it.each(["role-name", "copy-name"] as const)(
    "keeps the Access role %s draft on Stay and discards it on Back",
    async (testId) => {
      const { el, root, control, editor, open, changeName } = await mountRoles();
      await open();
      if (testId === "copy-name") await userEvent.click(control("copy")!);
      const name = await changeName(testId, "Accounts team");
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      const answer = async (choice: "keep" | "discard") => {
        history.back();
        await expect.poll(() => question.open).toBe(true);
        await question.updateComplete;
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
        await expect.poll(() => question.open).toBe(false);
      };
      await answer("keep");
      expect(location.pathname).toBe(rolePath);
      expect(name.value).toBe("Accounts team");
      await answer("discard");
      await expect.poll(() => location.pathname).toBe(listPath);
      await expect.poll(editor).toBeNull();
      expect(root.querySelector("wt-dialog")).toBeNull();
      expect(question.open).toBe(false);
    },
  );

  it("dismisses an idle Access roles list confirmation on Forward", async () => {
    const { root, editor, open } = await mountRoles();
    await open();
    history.back();
    await expect.poll(editor).toBeNull();
    const menu = root
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector('[data-row-key="accounts"] wt-row-actions')!;
    const copy = [...menu.querySelectorAll("wt-button")].find(
      (button) => button.textContent?.trim() === t("access_roles.copy_dialog"),
    )!;
    copy.click();
    await expect.poll(() => root.querySelector("wt-dialog")?.open).toBe(true);
    history.forward();
    await expect.poll(() => location.pathname).toBe(rolePath);
    await expect.poll(() => root.querySelector("wt-dialog")).toBeNull();
    expect(editor()?.querySelector("h1")?.textContent).toBe("Accountant");
  });

  it("keeps a running Access role Save protected and accepts the original Back once", async () => {
    const pending = deferred<void>();
    const rename = vi.fn(() => pending.promise);
    const { el, control, editor, open, changeName } = await mountRoles({
      renameAccessRole: rename,
    });
    await open();
    await changeName("role-name", "Accounts team");
    await userEvent.click(control("save")!);
    await expect.poll(() => rename.mock.calls.length).toBe(1);
    const guard = navigationGuardFor(window)!;
    const opened = guard.position.index;
    const back = history.back.bind(history);
    const extraBack = vi.spyOn(history, "back").mockImplementation(() => {});
    try {
      back();
      await expect.poll(() => guard.hasPendingNavigation).toBe(true);
      await expect.poll(() => location.pathname).toBe(rolePath);
      expect(editor()).toBeTruthy();
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      pending.resolve();
      await expect.poll(() => location.pathname).toBe(listPath);
      await expect.poll(editor).toBeNull();
      await expect.poll(() => guard.hasPendingNavigation).toBe(false);
      expect(guard.position.index).toBe(opened - 1);
      expect(extraBack).not.toHaveBeenCalled();
    } finally {
      extraBack.mockRestore();
      pending.resolve();
    }
  });

  it("asks about the Access role draft after Save is refused while Back waits", async () => {
    const pending = deferred<void>();
    const rename = vi.fn(() => pending.promise);
    const { el, control, editor, open, changeName } = await mountRoles({
      renameAccessRole: rename,
    });
    await open();
    const field = await changeName("role-name", "Accounts team");
    await userEvent.click(control("save")!);
    await expect.poll(() => rename.mock.calls.length).toBe(1);
    history.back();
    await expect.poll(() => navigationGuardFor(window)!.hasPendingNavigation).toBe(true);
    await expect.poll(() => location.pathname).toBe(rolePath);
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    expect(question.open).toBe(false);
    pending.reject({ code: "role.name_taken" });
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(location.pathname).toBe(rolePath);
    expect(editor()).toBeTruthy();
    expect(field.value).toBe("Accounts team");
    expect(field.error).toBe(codeMessage("role.name_taken"));
  });

  it("does not refresh the role list after losing Access roles permission during Save", async () => {
    const pending = deferred<void>();
    const renameAccessRole = vi.fn(() => pending.promise);
    const listAccessRoles = vi.fn().mockResolvedValue(roles);
    const { el, control, open, changeName, getMe } = await mountRoles({
      renameAccessRole,
      listAccessRoles,
    });
    await open();
    const screen = accessRoles(el)!;
    await changeName("role-name", "Accounts team");
    await userEvent.click(control("save")!);
    await expect.poll(() => renameAccessRole.mock.calls.length).toBe(1);
    getMe.mockResolvedValue(venueViewer([]));
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => accessRoles(el)).toBeNull();
    pending.resolve();
    await expect.poll(() => screen.blocksNavigation()).toBeUndefined();
    await expect.poll(() => location.pathname).not.toContain("/role/accounts");
    await flush(el);
    expect(listAccessRoles).toHaveBeenCalledOnce();
  });

  it.each(["copy", "delete"] as const)(
    "holds the Access role address while %s is running",
    async (kind) => {
      const pending = deferred<{ id: string }>();
      const write = vi.fn(() => pending.promise);
      const { el, root, control, deleteDialog, deleteConfirm, editor, open, changeName } =
        await mountRoles({
          createAccessRole: write,
          deleteAccessRole: async () => {
            await write();
            return { removedFrom: 2 };
          },
        });
      const question = () =>
        kind === "copy"
          ? root.querySelector("wt-dialog")
          : deleteDialog()?.open
            ? deleteDialog()
            : null;
      await open();
      await userEvent.click(control(kind)!);
      if (kind === "copy") await changeName("copy-name", "Accounts team");
      await expect
        .poll(() => (kind === "copy" ? control("copy-confirm") : deleteConfirm()))
        .toBeTruthy();
      await userEvent.click((kind === "copy" ? control("copy-confirm") : deleteConfirm())!);
      await expect.poll(() => write.mock.calls.length).toBe(1);
      const guard = navigationGuardFor(window)!;
      const restore = vi.spyOn(history, "go");
      try {
        history.back();
        await expect.poll(() => restore).toHaveBeenCalledWith(1);
        await expect.poll(() => guard.hasPendingNavigation).toBe(false);
        expect(location.pathname).toBe(rolePath);
        expect(question()?.open).toBe(true);
        expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      } finally {
        restore.mockRestore();
        pending.resolve({ id: "copy" });
      }
      await expect.poll(question).toBeNull();
      if (kind === "copy") {
        expect(location.pathname).toBe(rolePath);
        history.back();
      }
      await expect.poll(() => location.pathname).toBe(listPath);
      await expect.poll(editor).toBeNull();
    },
  );

  it("does not reopen a deleted Access role while its list refresh is pending", async () => {
    const refresh = deferred<typeof roles>();
    const listAccessRoles = vi
      .fn()
      .mockResolvedValueOnce(roles)
      .mockImplementation(() => refresh.promise);
    const { control, deleteConfirm, editor, open, root } = await mountRoles({
      listAccessRoles,
      deleteAccessRole: vi.fn().mockResolvedValue({ removedFrom: 2 }),
    });
    await open();
    await userEvent.click(control("delete")!);
    await expect.poll(deleteConfirm).toBeTruthy();
    await userEvent.click(deleteConfirm()!);
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect.poll(() => listAccessRoles.mock.calls.length).toBe(2);
    const index = navigationGuardFor(window)!.position.index;
    try {
      history.forward();
      await expect.poll(() => navigationGuardFor(window)!.position.index).toBe(index + 1);
      await expect
        .poll(
          () =>
            root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
              'wt-banner[variant="floating-dismissible"]',
            )?.message,
        )
        .toBe(codeMessage("role.not_found"));
      expect(editor()).toBeNull();
      expect(location.pathname).toBe(listPath);
    } finally {
      refresh.resolve(accessRoleChoices);
    }
  });

  it("preserves an Access role draft through a list update until explicit Reload", async () => {
    const liveData = new LiveData();
    const listAccessRoles = vi
      .fn()
      .mockResolvedValueOnce(roles)
      .mockResolvedValue(accessRoleChoices);
    const { el, root, control, editor, open, changeName } = await mountRoles({
      liveData,
      listAccessRoles,
    });
    await open();
    const field = await changeName("role-name", "Accounts team");
    liveData.invalidate([{ type: "roles" }]);
    await expect.poll(() => listAccessRoles.mock.calls.length).toBe(2);
    await liveData.settled([JSON.stringify(["listAccessRoles", []])]);
    expect(field.value).toBe("Accounts team");
    expect(editor()?.querySelector("h1")?.textContent).toBe("Accountant");
    expect(location.pathname).toBe(rolePath);
    await userEvent.click(control("reload")!);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
    await expect
      .poll(
        () =>
          root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-banner[variant="floating-dismissible"]',
          )?.message,
      )
      .toBe(codeMessage("role.not_found"));
    expect(location.pathname).toBe(listPath);
    expect(editor()).toBeNull();
  });

  it("returns to the list address when a list update closes the role's delete question and editor", async () => {
    const liveData = new LiveData();
    const listAccessRoles = vi
      .fn()
      .mockResolvedValueOnce(roles)
      .mockResolvedValue(accessRoleChoices);
    const { control, deleteDialog, editor, open } = await mountRoles({
      liveData,
      listAccessRoles,
    });
    await open();
    await userEvent.click(control("delete")!);
    await expect.poll(() => deleteDialog()?.open).toBe(true);
    liveData.invalidate([{ type: "roles" }]);
    await expect.poll(() => listAccessRoles.mock.calls.length).toBe(2);
    await liveData.settled([JSON.stringify(["listAccessRoles", []])]);
    await expect.poll(editor).toBeNull();
    expect(deleteDialog()?.open).toBe(false);
    await expect.poll(() => location.pathname).toBe(listPath);
  });

  it("leaves a pending Access role Reload and ignores its late answer", async () => {
    const response = deferred<typeof roles>();
    const listAccessRoles = vi
      .fn()
      .mockResolvedValueOnce(roles)
      .mockImplementation(() => response.promise);
    const liveData = new LiveData();
    listAccessRoles.mockResolvedValueOnce(accessRoleChoices);
    const { control, editor, open } = await mountRoles({ listAccessRoles, liveData });
    await open();
    liveData.invalidate([{ type: "roles" }]);
    await expect.poll(() => control("reload")).toBeTruthy();
    await userEvent.click(control("reload")!);
    await expect.poll(() => listAccessRoles.mock.calls.length).toBe(3);
    history.back();
    await expect.poll(() => location.pathname).toBe(listPath);
    await expect.poll(editor).toBeNull();
    response.resolve(
      roles.map((role) => (role.id === "accounts" ? { ...role, name: "After reload" } : role)),
    );
    await expect.element(page.getByText("After reload", { exact: true })).toBeVisible();
    expect(editor()).toBeNull();
  });
});

it.each([false, true])(
  "opens Access roles only for holders of staff permission management (%s)",
  async (allowed) => {
    history.replaceState(null, "", "/access-roles/role/accounts");
    const permissions = allowed ? ["venue.view", "person.admin"] : ["venue.view"];
    const getMe = vi.fn().mockResolvedValue({ ...meResponse, permissions });
    const listAccessRoles = vi.fn().mockResolvedValue([...accessRoleChoices, accountsRole]);
    const api = stubApi({ getMe, listAccessRoles });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-access-roles-screen");
    expect(Boolean(screen)).toBe(allowed);
    expect(Boolean(el.shadowRoot!.querySelector('[data-test="nav-access-roles"]'))).toBe(allowed);
    if (screen) {
      expect(screen.viewerPermissions).toEqual(permissions);
      await expect
        .poll(() => screen.shadowRoot!.querySelector('[data-test="editor"] h1')?.textContent)
        .toBe("Accountant");
      getMe.mockResolvedValue(venueViewer([]));
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => accessRoles(el)).toBeNull();
    } else {
      expect(listAccessRoles).not.toHaveBeenCalled();
    }
    expect(el.shadowRoot!.querySelector('[data-test="nav-access-roles"]')).toBeNull();
    expect(location.pathname).not.toContain("/role/accounts");
  },
);

it.each([
  ["en-GB", "Hardware", "Purchasing", "System", "Card readers"],
  ["es-ES", "Hardware", "Compras", "Sistema", "Lectores de tarjetas"],
])(
  "groups Hardware, Purchasing and System in that order in %s",
  async (locale, hardware, purchasing, system, readers) => {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi({ getMe: vi.fn().mockResolvedValue({ ...meResponse, locale }) }),
      request: stubRequest,
    });
    await flush(el);
    const headers = [...el.shadowRoot!.querySelectorAll<HTMLElement>("button.nav-group")];
    expect(headers.slice(-3).map((header) => header.textContent!.trim())).toEqual([
      hardware,
      purchasing,
      system,
    ]);
    const pages = (group: string) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>(`#nav-group-panel-${group} .nav-item`)].map(
        (item) => item.dataset.test,
      );
    expect(pages("hardware")).toEqual([
      "nav-devices",
      "nav-printers",
      "nav-payments",
      "nav-device-profiles",
    ]);
    expect(navItem(el, "payments")!.textContent!.trim()).toBe(readers);
    expect(pages("configuration")).toContain("nav-email");
    expect(pages("configuration")).not.toContain("nav-devices");
  },
);

it("opts into native system text scaling where supported", () => {
  const page = new DOMParser().parseFromString(indexHtml, "text/html");
  expect(page.querySelector('meta[name="text-scale"]')?.getAttribute("content")).toBe("scale");
});

describe("Still to do on live Overview", () => {
  async function enter(
    pending: boolean | string[] | Promise<{ pending: boolean }>,
    permissions = ["system.manage", "venue.view"],
    accountSetup = false,
    code = "management_session.required",
  ) {
    const api = stubApi({
      getMe: vi
        .fn()
        .mockRejectedValueOnce({ code })
        .mockResolvedValue({ ...meResponse, onboardingIntent: "live", permissions }),
      getPhoneHost: async () => "192.168.3.8",
      getStillToDo: vi
        .fn()
        .mockImplementation(async () =>
          Array.isArray(pending)
            ? pending
            : (typeof pending === "boolean" ? pending : (await pending).pending)
              ? ["pack"]
              : [],
        ),
      dismissTask: vi.fn().mockResolvedValue({ ok: true }),
      makeRecoveryPack: vi.fn().mockResolvedValue({
        pdf: new Blob(["pack"]),
        number: 2,
        madeAt: "2026-12-22T09:00:00.000Z",
        masterKey: { key: "sample key", name: "2026-11-23 · QZJV" },
      }),
      markRecoveryPackReceived: vi.fn().mockResolvedValue(undefined),
      reportSetupPackUse: vi.fn().mockResolvedValue(true),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await flush(el);
    emit(login(el)!, "logged-in", { personId: "p1", accountSetup });
    await flush(el);
    const dialog = () => el.shadowRoot!.querySelector("dashboard-recovery-pack-dialog");
    return { api, el, dialog };
  }

  function tasks(el: DashboardApp) {
    return el.shadowRoot!.querySelector("dashboard-still-to-do")?.shadowRoot;
  }
  function pressPack(el: DashboardApp) {
    tasks(el)!.querySelector<HTMLElement>('[data-test="pack"]')!.click();
  }

  it("dismisses the last Stripe line for the restaurant and brings it back with Undo", async () => {
    const { api, el } = await enter(["stripe"]);
    const root = tasks(el)!;
    expect(root.querySelector("[data-test=stripe]")?.textContent).toContain("Stripe");
    root.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
    await expect.poll(() => root.querySelector("wt-card")).toBeNull();
    expect(overview(el)!.shadowRoot!.activeElement).toBe(
      overview(el)!.shadowRoot!.querySelector("h1"),
    );
    expect(api.dismissTask).toHaveBeenCalledWith("cards", true);
    root.querySelector<HTMLElement>("button[slot=action]")!.click();
    await expect.poll(() => root.querySelector("[data-test=stripe]")).toBeTruthy();
    expect(api.dismissTask).toHaveBeenLastCalledWith("cards", false);
  });

  it("names the dismissed task and moves focus to the next action", async () => {
    const { el } = await enter(["cards", "email"]);
    const root = tasks(el)!;
    const dismiss = root.querySelector<HTMLElement>("[data-test=dismiss]")!;
    expect
      .soft(dismiss.getAttribute("aria-label"))
      .toBe(t("servers.join_dismiss") + ": " + t("alerts.area.payments"));
    dismiss.click();
    await flush(el);
    expect(root.activeElement).toBe(root.querySelector("[data-test=email]"));
  });

  it("shows actions in server order with no Dismiss for Tills", async () => {
    const { el } = await enter(["tills", "cards", "email", "backups"]);
    const root = tasks(el)!;
    expect(
      [...root.querySelectorAll("wt-button[variant=secondary]")].map((b) =>
        b.getAttribute("data-test"),
      ),
    ).toEqual(["tills", "cards", "email", "backups"]);
    expect(root.querySelectorAll("[data-test=dismiss]")).toHaveLength(3);
  });

  it("keeps Overview usable when the administrator read is refused", async () => {
    const reply = deferred<{ pending: boolean }>();
    const { el, api } = await enter(reply.promise);
    expect(api.getStillToDo).toHaveBeenCalledOnce();
    reply.reject({ status: 403, code: "authorization.not_permitted" });
    await flush(el);
    expect(overview(el)).toBeTruthy();
    expect(tasks(el)?.querySelector("wt-card, [role=alert]")).toBeNull();
  });

  it("keeps a line when Dismiss fails and explains the failure", async () => {
    const { api, el } = await enter(["email"]);
    vi.mocked(api.dismissTask).mockRejectedValue({ code: "server.internal" });
    const root = tasks(el)!;
    root.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
    const refusal = () =>
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[role=alert][variant="floating-dismissible"]',
      );
    await expect.poll(() => refusal()?.message).toBeTruthy();
    expect(root.querySelector("[data-test=email]")).toBeTruthy();
    expect(root.activeElement).toBe(root.querySelector("[data-test=dismiss]"));
    expect(root.querySelector("wt-toast")).toBeNull();
    emit(refusal()!, "wt-close", {});
    await expect.poll(refusal).toBeNull();
  });

  it.each([
    ["cards", "payments"],
    ["stripe", "payments"],
    ["email", "email"],
    ["backups", "backup"],
    ["tills", "devices"],
  ])("opens %s from Overview", async (row, screen) => {
    const { el } = await enter([row], meResponse.permissions);
    tasks(el)!.querySelector<HTMLElement>(`[data-test=${row}]`)!.click();
    await expect.poll(() => location.pathname).toBe("/" + screen);
    if (row === "tills")
      await expect
        .poll(() =>
          el
            .shadowRoot!.querySelector("dashboard-devices-screen")
            ?.shadowRoot?.querySelector("[data-test=add-device-modal]"),
        )
        .toBeTruthy();
  });

  it("opens the phone link only from Overview on the box", async () => {
    document.documentElement.setAttribute("data-box-guides", "");
    onTestFinished(() => {
      document.documentElement.removeAttribute("data-box-guides");
      document.querySelector("[data-phone-dialog]")?.remove();
    });
    const { api, dialog, el } = await enter(true);
    expect(dialog()?.isOpen).toBeFalsy();
    expect(document.querySelector("[data-phone-dialog]")).toBeNull();
    pressPack(el);
    const offer = document.querySelector("[data-phone-dialog]")!;

    await expect.poll(() => offer.textContent).toContain(pickLocale(PHONE_NETWORK));
    const target = new URL("/overview", location.href);
    target.hostname = "192.168.3.8";
    expect(offer.querySelector("p:last-child")?.textContent).toBe(target.origin);
    const code = new DOMParser().parseFromString(qrSvg(target.href), "image/svg+xml");
    expect(offer.querySelector("svg path")?.getAttribute("d")).toBe(
      code.querySelector("path")!.getAttribute("d"),
    );
    expect(offer.querySelectorAll("wt-button")).toHaveLength(1);
    const stop = offer.querySelector<HTMLElement>("wt-button")!;
    expect(stop.textContent?.trim()).toBe(t("action.close"));
    vi.mocked(api.getStillToDo).mockResolvedValue([]);
    stop.click();
    await expect.poll(() => offer.isConnected).toBe(false);
    await flush(el);
    expect(tasks(el)?.querySelector("wt-card")).toBeNull();
    expect(api.makeRecoveryPack).not.toHaveBeenCalled();
    expect(api.markRecoveryPackReceived).not.toHaveBeenCalled();
  });

  it("opens only Account settings when an administrator activates their account", async () => {
    const { el, api, dialog } = await enter(true, undefined, true);
    expect(el.shadowRoot!.querySelector("dashboard-profile-screen")).not.toBeNull();
    expect(api.makeRecoveryPack).not.toHaveBeenCalled();
    expect(dialog()?.isOpen).toBeFalsy();
  });

  it("returns to Overview quietly when confirmation is cancelled", async () => {
    const { api, el, dialog } = await enter(true);
    const prompt = vi.fn(async () => false);
    const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
    const request = gate.wrap(async () => {
      throw { status: 403, code: "management_session.proof_required" };
    });
    vi.mocked(api.makeRecoveryPack).mockImplementation(() =>
      request("/api/backup/recovery-pack", "POST"),
    );
    pressPack(el);
    await flush(el);
    expect(prompt).toHaveBeenCalledOnce();
    expect(dialog()?.isOpen).toBeFalsy();
    expect(tasks(el)?.querySelector("[data-test=pack]")).toBeTruthy();
  });

  it.each([new Error("offline"), { status: 429, code: "recovery.rate_limited" }])(
    "retries the Overview download in one press after %s",
    async (failure) => {
      const { api, el, dialog } = await enter(true);
      vi.mocked(api.makeRecoveryPack).mockRejectedValue(failure);
      pressPack(el);
      await flush(el);
      const root = dialog()!.shadowRoot!;
      expect(root.querySelector("wt-form-actions")?.error).toBeTruthy();
      const retry = root.querySelector<HTMLElement>("[data-test=make-pack]")!;
      expect(retry.textContent?.trim()).toBe(t("todo.pack_action"));
      retry.click();
      expect(api.makeRecoveryPack).toHaveBeenCalledTimes(2);
      expect(api.makeRecoveryPack).toHaveBeenLastCalledWith(
        expect.objectContaining({ pendingOnly: true }),
      );
    },
  );

  it.each(["makeRecoveryPack", "markRecoveryPackReceived"] as const)(
    "offers only Close if another device took the pack before %s",
    async (operation) => {
      const { api, dialog, el } = await enter(true);
      setLocale("en-GB");
      vi.mocked(api[operation]).mockRejectedValue({
        status: 400,
        code: "recovery.pack_invalid",
        params: { reason: "already_taken" },
      });
      pressPack(el);
      await expect.poll(() => dialog()?.isOpen).toBe(true);
      const root = dialog()!.shadowRoot!;
      await expect
        .poll(() => root.querySelector("wt-form-actions")?.error)
        .toBe("Someone has already downloaded, printed or copied a recovery pack.");
      const panel = root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      expect(panel.getBoundingClientRect().width).toBeGreaterThan(300);
      expect(root.querySelectorAll("wt-button")).toHaveLength(1);
      expect(root.querySelector("[data-test=cancel-pack]")?.textContent?.trim()).toBe("Close");
      root.querySelector<HTMLElement>("[data-test=cancel-pack]")!.click();
      await expect.poll(() => dialog()?.isOpen ?? false).toBe(false);
    },
  );

  it.each(["waiting", "shown"])("keeps a %s offer out of the next account", async (phase) => {
    const reply = deferred<{ pending: boolean }>();
    const { api, el, dialog } = await enter(phase === "waiting" ? reply.promise : true);
    expect(api.getStillToDo).toHaveBeenCalledOnce();
    if (phase === "shown") {
      pressPack(el);
      await expect
        .poll(() => dialog()?.shadowRoot?.querySelector("wt-master-key-box"))
        .toBeTruthy();
    }
    vi.mocked(api.getMe).mockResolvedValueOnce({
      ...meResponse,
      personId: "next",
      displayName: "Next person",
      onboardingIntent: "live",
      permissions: ["venue.view"],
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await flush(el);
    expect(api.getMe).toHaveBeenCalledTimes(3);
    reply.resolve({ pending: true });
    await flush(el);
    expect(dialog()?.isOpen).toBe(false);
    expect(dialog()?.shadowRoot?.querySelector("wt-master-key-box")).toBeNull();
  });

  it("shows the pending pack after signing in on the phone at the scanned Overview address", async () => {
    history.replaceState(null, "", "/overview");
    const { api, el } = await enter(true);
    await expect.poll(() => tasks(el)?.querySelector("[data-test=pack]")).toBeTruthy();
    expect(api.makeRecoveryPack).not.toHaveBeenCalled();
  });

  it.each(["management_session.required", "management_session.expired"])(
    "keeps the scanned Backups page through phone sign-in %s",
    async (code) => {
      history.replaceState(null, "", "/backup/view/pack");
      const { el, dialog } = await enter(true, undefined, false, code);
      expect(dialog()?.isOpen).toBeFalsy();
      expect(location.pathname).toBe("/backup/view/pack");
      expect(el.shadowRoot!.querySelector("dashboard-backup-screen")).not.toBeNull();
    },
  );

  it("clears the scanned page when the first session check reports suspension", async () => {
    history.replaceState(null, "", "/backup/view/pack");
    const { el } = await enter(false, undefined, false, "person.suspended");
    expect(location.pathname).toBe("/overview");
    expect(overview(el)).not.toBeNull();
  });

  it.each(["management_session.expired", "sign-out"])(
    "clears the scanned page on %s after sign-in",
    async (reason) => {
      history.replaceState(null, "", "/backup/view/pack");
      const { el } = await enter(false);
      expect(location.pathname).toBe("/backup/view/pack");
      if (reason === "sign-out") logoutBtn(el)!.click();
      else createSessionSignals().reportError(reason);
      await flush(el);
      expect(login(el)).not.toBeNull();
      expect(location.pathname).toBe("/");
    },
  );

  it("leaves the key alone on sign-in and offers the pending pack only on Overview", async () => {
    const { api, el, dialog } = await enter(true);
    expect(dialog()?.isOpen).toBe(false);
    expect(tasks(el)?.querySelector("h2")?.textContent).toBe(t("todo.title"));
    expect(tasks(el)?.querySelector("[data-test=pack]")).toBeTruthy();
    expect(tasks(el)?.querySelector("[data-test=dismiss]")).toBeNull();
    expect(api.makeRecoveryPack).not.toHaveBeenCalled();
    expect(api.logout).not.toHaveBeenCalled();
  });

  it("keeps the session and shows the refusal without confirming a key", async () => {
    const { api, el, dialog } = await enter(true);
    vi.mocked(api.makeRecoveryPack).mockRejectedValue({
      status: 403,
      code: "management_session.proof_required",
    });
    pressPack(el);
    await expect.poll(() => dialog()?.isOpen).toBe(true);
    const root = dialog()!.shadowRoot!;
    await expect.poll(() => root.querySelector("wt-form-actions")?.error).toBeTruthy();
    expect(api.markRecoveryPackReceived).not.toHaveBeenCalled();
    expect(overview(el)).toBeTruthy();
  });

  it("refreshes after a download reported later than Close", async () => {
    const { api, dialog, el } = await enter(true);
    const used = deferred<boolean>();
    vi.mocked(api.reportSetupPackUse).mockReturnValue(used.promise);
    pressPack(el);
    await flush(el);
    dialog()!.shadowRoot!.querySelector<HTMLElement>("[data-test=key-continue]")!.click();
    await flush(el);
    vi.mocked(api.getStillToDo).mockResolvedValue([]);
    tasks(el)!.querySelector<HTMLElement>("[data-test=pack]")!.focus();
    used.resolve(true);
    await flush(el);
    expect(tasks(el)?.querySelector("wt-card")).toBeNull();
    expect(overview(el)!.shadowRoot!.activeElement).toBe(
      overview(el)!.shadowRoot!.querySelector("h1"),
    );
  });
  it("refreshes the current Overview when the report outlasts the first visit", async () => {
    const { api, dialog, el } = await enter(true, meResponse.permissions);
    const used = deferred<boolean>();
    vi.mocked(api.reportSetupPackUse).mockReturnValue(used.promise);
    pressPack(el);
    await flush(el);
    dialog()!.shadowRoot!.querySelector<HTMLElement>("[data-test=key-continue]")!.click();
    await flush(el);
    const first = tasks(el);
    setLocale("en-GB");
    await flush(el);
    expect(tasks(el)).not.toBe(first);
    expect(tasks(el)?.querySelector("wt-card")).toBeTruthy();
    vi.mocked(api.getStillToDo).mockResolvedValue([]);
    used.resolve(true);
    await flush(el);
    expect(tasks(el)?.querySelector("wt-card")).toBeNull();
  });
  it("returns focus to Overview when Undo finds the task already finished", async () => {
    const { api, el } = await enter(["email"]);
    const root = tasks(el)!;
    root.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
    await flush(el);
    vi.mocked(api.getStillToDo).mockResolvedValue([]);
    root.querySelector<HTMLElement>("button[slot=action]")!.focus();
    root.querySelector<HTMLElement>("button[slot=action]")!.click();
    await flush(el);
    expect(overview(el)!.shadowRoot!.activeElement).toBe(
      overview(el)!.shadowRoot!.querySelector("h1"),
    );
  });
  it("a double click dismisses just one line and Undo returns focus to it", async () => {
    const { api, el } = await enter(["cards", "email"]);
    const root = tasks(el)!;
    for (const detail of [1, 2]) {
      root
        .querySelector<HTMLElement>("[data-test=dismiss]")!
        .dispatchEvent(new MouseEvent("click", { detail }));
      await flush(el);
    }
    expect(api.dismissTask).toHaveBeenCalledOnce();
    expect(root.querySelector("wt-toast")!.message).toBe(
      fill("todo.dismissed", { name: t("alerts.area.payments") }),
    );
    root.querySelector<HTMLElement>("button[slot=action]")!.click();
    await flush(el);
    expect(root.activeElement).toBe(root.querySelector("[data-test=cards]"));
  });
  it("aligns the action column on wide screens", async () => {
    const before = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(1280, 900);
      const { el } = await enter(["pack", "cards", "email"]);
      const root = tasks(el)!;
      const left = (row: string) =>
        root.querySelector('[data-test="' + row + '"]')!.getBoundingClientRect().left;
      const title = root.querySelector("strong")!.getBoundingClientRect();
      const sentence = root.querySelector("p")!.getBoundingClientRect();
      expect(title.right).toBeLessThanOrEqual(sentence.left);
      expect(sentence.right).toBeLessThanOrEqual(left("pack"));
      expect(left("pack")).toBe(left("email"));
      expect(left("cards")).toBe(left("email"));
      const row = root.querySelector("section")!;
      const end = Math.max(
        ...[...root.querySelectorAll(".actions")].map(
          (actions) => actions.lastElementChild!.getBoundingClientRect().right,
        ),
      );
      expect.soft(end).toBeCloseTo(row.getBoundingClientRect().right, 0);
      await page.viewport(390, 900);
      expect(getComputedStyle(row).rowGap).toBe("4px");
      const bottom = row.querySelector("p")!.getBoundingClientRect().bottom;
      expect(row.querySelector(".actions")!.getBoundingClientRect().top - bottom).toBe(8);
    } finally {
      await page.viewport(...before);
    }
  });
  it("offers Try again when Overview cannot confirm the same pack", async () => {
    const { api, el, dialog } = await enter(true);
    vi.mocked(api.markRecoveryPackReceived).mockRejectedValue({ code: "connection.failed" });
    api.getRecoveryPackStatus = vi.fn().mockRejectedValue(new Error("offline"));
    pressPack(el);
    await expect
      .poll(() =>
        dialog()?.shadowRoot?.querySelector("[data-test=retry-pack]")?.textContent?.trim(),
      )
      .toBe(t("recovery_pack_dialog.try_again"));
  });
  it("reports Copy with the confirmed key and allows Close", async () => {
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const { api, dialog, el } = await enter(true);
    pressPack(el);
    await expect.poll(() => dialog()?.isOpen).toBe(true);
    const root = dialog()!.shadowRoot!;
    await expect.poll(() => root.querySelector("wt-master-key-box")).not.toBeNull();
    setLocale("en-GB");
    await expect
      .poll(() => root.querySelector("[data-test=shown-lead]")?.textContent)
      .toBe(
        "You need this recovery pack to open your backups. Keep it somewhere safe, away from the box.",
      );
    expect(api.makeRecoveryPack).toHaveBeenCalledWith(
      expect.objectContaining({ newMasterKey: true, pendingOnly: true }),
    );
    root
      .querySelector("wt-master-key-box")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=copy]")!
      .click();
    await expect.poll(() => root.querySelector("[data-test=key-continue]")).not.toBeNull();
    expect(api.reportSetupPackUse).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith("sample key");
    expect(api.reportSetupPackUse).toHaveBeenCalledWith("sample key");
  });

  it("skips a taken pack and never asks for a non-administrator", async () => {
    const taken = await enter(false);
    expect(taken.api.getStillToDo).toHaveBeenCalledOnce();
    expect(taken.dialog()?.isOpen).toBeFalsy();
    expect(tasks(taken.el)?.querySelector("wt-card")).toBeNull();
    cleanupWidgets();
    const staff = await enter(true, ["venue.view"]);
    expect(overview(staff.el)).toBeTruthy();
    expect(staff.api.getStillToDo).not.toHaveBeenCalled();
  });
});

it("Basque pack and open tasks name the Waitron box", () => {
  setLocale("eu-ES");
  for (const key of ["master_key_shown.lead", "todo.email", "todo.backups"] as const)
    expect.soft(t(key)).toContain("Waitron zerbitzari");
});
