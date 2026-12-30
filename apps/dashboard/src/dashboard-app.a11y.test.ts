import { SUPPORTED_LOCALES } from "@waitron/shared";
import { withStaffPages } from "./testing/staff-page-fixture.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
import "./dashboard-app.js";
import { venueDetailsFixture } from "./testing/venue-details-fixture.js";
import { png } from "./testing/venue-logo-fixture.js";

import type { DashboardApp } from "./dashboard-app.js";
import type { AlertsBell } from "./widgets/alerts-bell.js";
import type { WtToast, WtVenueLogo } from "@waitron/ui";
import { startVenueTheme, VENUE_THEME_STORAGE_KEY } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import type { PersonSummary } from "./api/staff-api.js";
import type { WtInput } from "@waitron/ui";

const never = () => new Promise<never>(() => {});

/**
 * The screens the shell mounts fetch their own data on connect, so the stub must resolve those
 * reads too, or a stray rejection pollutes the run.
 */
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
  {
    personId: "p2",
    displayName: "Bea",
    roleIds: ["staff"],
    status: "suspended",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];

function stubApi(overrides: Record<string, unknown> = {}): DashboardApi {
  return withStaffPages({
    getMe: vi.fn().mockResolvedValue({
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions: [
        "venue.view",
        "purchase.manage",
        "schedule.manage",
        "menu.manage",
        "hardware.manage",
        "system.manage",
      ],
      modules: [],
    }),
    forgetLocales: () => {},
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
      venueName: "Deli Test SL",
    }),
    getMenuSettings: async () => ({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    listStaff: vi.fn().mockResolvedValue(people),
    getStaffRoster: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ada" }]),
    login: vi.fn().mockResolvedValue({ personId: "p1" }),
    createPerson: vi.fn().mockResolvedValue({ id: "p3" }),
    logout: vi.fn().mockResolvedValue(undefined),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    listMenus: vi.fn().mockResolvedValue([]),
    listCategories: vi.fn().mockResolvedValue([]),
    listProducts: vi.fn().mockResolvedValue([]),
    listPendingSwaps: vi.fn().mockResolvedValue([]),
    listPendingAbsences: vi.fn().mockResolvedValue([]),
    getPlannedVsActual: vi.fn().mockResolvedValue([]),
    listPurchaseInvoices: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listTables: vi.fn().mockResolvedValue([]),
    listDevices: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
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
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
    ...overrides,
  } as unknown as DashboardApi);
}

async function flush(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("dashboard-app a11y (%s theme)", (theme) => {
  it("the login screen renders accessibly", async () => {
    const api = stubApi({
      getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-login-screen")).toBeTruthy();
    await expectNoA11yViolations(host);
  });

  it.each([
    ["demo", "signed in as an administrator", true, ["person.admin"], true],
    ["demo", "signed in as a manager", true, [], false],
    ["demo", "signed out", false, [], true],
    ["prepare", "signed in as an administrator", true, ["person.admin"], false],
    ["prepare", "signed in as a manager", true, [], false],
    ["prepare", "signed out", false, [], false],
  ] as const)(
    "when the intent is %s, the shared bar and banner render accessibly %s",
    async (intent, _state, signedIn, permissions, showInbox) => {
      const api = signedIn
        ? stubApi({
            getMe: vi.fn().mockResolvedValue({
              personId: "p1",
              roleIds: ["manager"],
              locale: null,
              venueLocale: "es-ES",
              sessionDefault: "es-ES",
              venueName: "Deli Test SL",
              onboardingIntent: intent,
              permissions,
              modules: [],
            }),
          })
        : stubApi({
            getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
            getLocales: vi.fn().mockResolvedValue({
              locales: [{ code: "es-ES", label: SUPPORTED_LOCALES[0].label }],
              venueDefault: "es-ES",
              loginDefault: "es-ES",
              venueName: "Deli Test SL",
              onboardingIntent: intent,
            }),
          });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      const bar = el.shadowRoot!.querySelector("wt-demo-bar")!;
      expect(bar).toBeTruthy();
      await bar.updateComplete;
      expect(bar.shadowRoot!.querySelector('a[href="/app/"]')).toBeTruthy();
      expect(Boolean(bar.shadowRoot!.querySelector('a[href="/email"]'))).toBe(showInbox);
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["signed in", true],
    ["signed out", false],
  ] as const)("the banner with a venue logo renders accessibly %s", async (_state, signedIn) => {
    localStorage.setItem(
      VENUE_THEME_STORAGE_KEY,
      JSON.stringify({ hash: "logo", css: "", logo: { light: png(120, 40), dark: null } }),
    );
    startVenueTheme(document.documentElement, { fetchImpl: never });
    try {
      const api = signedIn
        ? stubApi({ getVenueTheme: never })
        : stubApi({ getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }) });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      const logo = el.shadowRoot!.querySelector<WtVenueLogo>("wt-venue-logo")!;
      await vi.waitFor(() =>
        expect(logo.shadowRoot!.querySelector("img")?.naturalWidth).toBeGreaterThan(0),
      );
      await expectNoA11yViolations(host);
    } finally {
      // Back to Waitron's look with the stub's own hash, so the later cases' answers store nothing.
      localStorage.setItem(
        VENUE_THEME_STORAGE_KEY,
        JSON.stringify({ hash: "waitron", css: "", logo: null }),
      );
      startVenueTheme(document.documentElement, {
        fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
      });
      localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    }
  });

  it("the sign-in page with Powered by under a venue logo renders accessibly", async () => {
    localStorage.setItem(
      VENUE_THEME_STORAGE_KEY,
      JSON.stringify({ hash: "logo", css: "", logo: { light: png(120, 40), dark: null } }),
    );
    startVenueTheme(document.documentElement, { fetchImpl: never });
    try {
      const api = stubApi({
        getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
      });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      const line = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "wt-powered-by",
      )!;
      expect(line).not.toBeNull();
      await line.updateComplete;
      await vi.waitFor(() =>
        expect(
          line.shadowRoot!.querySelector("wt-waitron-lockup")?.shadowRoot?.querySelector("svg"),
        ).toBeTruthy(),
      );
      await expectNoA11yViolations(host);
    } finally {
      // Back to Waitron's look with the stub's own hash, so the later cases' answers store nothing.
      localStorage.setItem(
        VENUE_THEME_STORAGE_KEY,
        JSON.stringify({ hash: "waitron", css: "", logo: null }),
      );
      startVenueTheme(document.documentElement, {
        fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
      });
      localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    }
  });

  it("the signed-in banner with Powered by beside a venue logo renders accessibly", async () => {
    localStorage.setItem(
      VENUE_THEME_STORAGE_KEY,
      JSON.stringify({ hash: "logo", css: "", logo: { light: png(120, 40), dark: null } }),
    );
    startVenueTheme(document.documentElement, { fetchImpl: never });
    try {
      const api = stubApi({
        getVenueTheme: never,
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
      });
      const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      const banner = el.shadowRoot!.querySelector("[data-test=brand-banner]")!;
      await vi.waitFor(() =>
        expect(banner.querySelector("[data-test=alerts-bell]")).not.toBeNull(),
      );
      const line = banner.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "wt-powered-by",
      )!;
      expect(line).not.toBeNull();
      await line.updateComplete;
      await vi.waitFor(() =>
        expect(
          line.shadowRoot!.querySelector("wt-waitron-lockup")?.shadowRoot?.querySelector("svg"),
        ).toBeTruthy(),
      );
      await expectNoA11yViolations(host);
    } finally {
      // Back to Waitron's look with the stub's own hash, so the later cases' answers store nothing.
      localStorage.setItem(
        VENUE_THEME_STORAGE_KEY,
        JSON.stringify({ hash: "waitron", css: "", logo: null }),
      );
      startVenueTheme(document.documentElement, {
        fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
      });
      localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    }
  });

  it("the staff self-service screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p2",
        roleIds: ["staff"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        venueName: "Deli Test SL",
        permissions: ["payment.take"],
        modules: [],
      }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-my-schedule-screen");
    expect(screen).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(screen!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the business overview screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        venueName: "Deli Test SL",
        permissions: ["venue.view", "menu.manage", "hardware.manage", "system.manage"],
        modules: [],
      }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    const screen = el.shadowRoot!.querySelector("dashboard-overview-screen");
    expect(screen).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(screen!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the responsive drawer is accessible both closed and open (Task 12)", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    const toggle = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]");
    expect(toggle).toBeTruthy();
    await expectNoA11yViolations(host);
    toggle!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".layout")!.classList.contains("drawer-open")).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("the off-canvas drawer is accessible at narrow width, closed and open (Task 12)", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    const sidebar = () => el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(400, 800);
      expect(window.innerWidth).toBe(400);
      for (let i = 0; i < 100 && !sidebar().hasAttribute("inert"); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(sidebar().hasAttribute("inert")).toBe(true);
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!.click();
      await el.updateComplete;
      expect(sidebar().hasAttribute("inert")).toBe(false);
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("the desktop sidebar's group headers and current page are accessible at rest and under the pointer", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-staff]")!.click();
      await flush(el);
      const sidebar = el.shadowRoot!.querySelector<HTMLElement>(".sidebar")!;
      expect(sidebar.hasAttribute("inert")).toBe(false);
      const header = sidebar.querySelector<HTMLElement>('button.nav-group[aria-expanded="true"]')!;
      const current = sidebar.querySelector<HTMLElement>('.nav-item[aria-current="page"]')!;
      expect(header).toBeTruthy();
      expect(current).toBeTruthy();
      await expectNoA11yViolations(sidebar);

      await userEvent.keyboard("{Tab}");
      header.focus();
      expect(header.matches(":focus-visible")).toBe(true);
      expect(getComputedStyle(header.querySelector(".chevron")!).opacity).toBe("1");
      await expectNoA11yViolations(sidebar);

      for (const target of [header, current]) {
        await userEvent.hover(target);
        expect(target.matches(":hover")).toBe(true);
        await expectNoA11yViolations(sidebar);
      }
    } finally {
      await page.viewport(width, height);
    }
  });

  it("the sidebar's page search box and its message are accessible empty, with matches and with none", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(1280, 800);
      const { el } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
      await flush(el);
      const box = el.shadowRoot!.querySelector<WtInput>("[data-test=nav-search]")!;
      const status = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-search-empty]")!;
      await expectNoA11yViolations(box);

      for (const [term, message] of [
        ["impres", ""],
        ["zzz", "Ninguna página coincide."],
      ]) {
        box.focus();
        box.shadowRoot!.querySelector("input")!.select();
        await userEvent.keyboard(term);
        await flush(el);
        expect(status.textContent!.trim()).toBe(message);
        await expectNoA11yViolations(box);
        await expectNoA11yViolations(status);
      }
    } finally {
      await page.viewport(width, height);
    }
  });

  it("the staff screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-staff]")!.click();
    await flush(el);
    const staff = el.shadowRoot!.querySelector("dashboard-staff-screen");
    expect(staff).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(staff!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the menu screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-products]")!.click();
    await flush(el);
    const menu = el.shadowRoot!.querySelector("dashboard-products-screen");
    expect(menu).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(menu!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the Venue settings page renders accessibly with a single, well-ordered heading", async () => {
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
      }),
      getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
      getVenueDefaults: vi.fn().mockResolvedValue({}),
      getVenuePrivacy: vi.fn().mockResolvedValue({ privacyNoticeUrl: null, privacyEmail: null }),
      listStaff: vi.fn().mockResolvedValue(people),
      listCourses: vi.fn().mockResolvedValue([]),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-venue-settings]")!.click();
    await flush(el);
    const page = el.shadowRoot!.querySelector("dashboard-venue-settings-screen");
    expect(page).toBeTruthy();
    const deep = (root: ParentNode): Element[] => [
      ...root.querySelectorAll("h1"),
      ...[...root.querySelectorAll("*")].flatMap((child) =>
        child.shadowRoot ? deep(child.shadowRoot) : [],
      ),
    ];
    expect(deep(el.shadowRoot!)).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the approvals screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-approvals]")!.click();
    await flush(el);
    const approvals = el.shadowRoot!.querySelector("dashboard-approvals-screen");
    expect(approvals).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(approvals!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the planned-vs-actual screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-planned-actual]")!.click();
    await flush(el);
    const plannedActual = el.shadowRoot!.querySelector("dashboard-planned-actual-screen");
    expect(plannedActual).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(plannedActual!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the purchases screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-purchases]")!.click();
    await flush(el);
    const purchases = el.shadowRoot!.querySelector("dashboard-purchases-screen");
    expect(purchases).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(purchases!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("the banner's alerts bell is accessible closed and open", async () => {
    const api = stubApi({
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [
          {
            key: "incident:1",
            kind: "event",
            code: "payment.refund_unresolved",
            params: { amount: "12.50", paymentRef: "pi_1" },
            severity: "error",
            since: "2026-09-14T12:00:00.000Z",
            area: "payments",
          },
        ],
      }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    const bell = el.shadowRoot!.querySelector<AlertsBell>("[data-test=alerts-bell]");
    expect(bell).toBeTruthy();
    await bell!.updateComplete;
    await expectNoA11yViolations(host);
    bell!.open();
    const popup = bell!
      .shadowRoot!.querySelector("wt-row-actions")!
      .shadowRoot!.querySelector("[popover]")!;
    expect(popup.matches(":popover-open")).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("the new-alerts pop-up is accessible while it is open below the banner", async () => {
    const alert = (id: string) => ({
      key: `incident:${id}`,
      kind: "event",
      code: "payment.refund_unresolved",
      params: { amount: "12.50", paymentRef: `pi_${id}` },
      severity: "error",
      since: "2026-09-14T12:00:00.000Z",
      area: "payments",
    });
    const liveData = new LiveData();
    const api = stubApi({
      liveData,
      listAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [alert("1")] })
        .mockResolvedValue({ visible: true, alerts: [alert("1"), alert("2")] }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    // The first read never pops up; a second one bringing a new alert does.
    liveData.invalidate([{ type: "incidents" }]);
    const toast = () => el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
    await vi.waitFor(() => expect(toast().open).toBe(true));
    await toast().updateComplete;
    // Axe files the pop-up's text contrast as "incomplete" here, because the pop-up sits over the
    // page; wt-toast's own accessibility test judges its contrast.
    await expectNoA11yViolations(host);
  });

  it("the full-screen disk warning is accessible", async () => {
    const api = stubApi({
      liveData: new LiveData(),
      getMe: vi.fn().mockResolvedValue({
        personId: "p1",
        roleIds: ["manager"],
        locale: null,
        venueLocale: "es-ES",
        sessionDefault: "es-ES",
        venueName: "Deli Test SL",
        permissions: ["venue.view", "system.manage"],
        modules: [],
      }),
      getDiskStop: vi.fn().mockResolvedValue({ stopped: true }),
    });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    const modal = () =>
      el.shadowRoot!.querySelector("wt-stop-screen")?.shadowRoot?.querySelector("dialog:modal");
    await expect.poll(modal).toBeTruthy();
    await expectNoA11yViolations(host);
  });

  it("the devices screen renders accessibly with a single, well-ordered heading", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue(people) });
    const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-devices]")!.click();
    await flush(el);
    const devices = el.shadowRoot!.querySelector("dashboard-devices-screen");
    expect(devices).toBeTruthy();
    const h1s = [
      ...el.shadowRoot!.querySelectorAll("h1"),
      ...(devices!.shadowRoot?.querySelectorAll("h1") ?? []),
    ];
    expect(h1s).toHaveLength(1);
    await expectNoA11yViolations(host);
  });
});
