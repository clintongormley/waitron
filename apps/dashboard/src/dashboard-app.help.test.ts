import { masterKeyFieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { startBrowserDownload } from "./tax-office-download.js";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { guideStrings } from "@waitron/ui/src/i18n/guide-strings.js";
import { guideHref } from "./help-guide.js";
import "./screens/email-settings-panel.js";
import { withStaffPages } from "./testing/staff-page-fixture.js";
import {
  applyTokens,
  currentHelpMode,
  setHelpMode,
  type WtHelpTooltip,
  type WtRowActions,
} from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, onTestFinished, vi, type MockInstance } from "vitest";
import { LiveData, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DashboardApp } from "./dashboard-app.js";
import { DashboardApi } from "./api/client.js";
import type { PersonSummary } from "./api/staff-api.js";
import type { AlertView } from "./api/servers-api.js";

const stubRequest: DashboardRequest = async () => [] as never;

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

const meResponse = {
  personId: "p1",
  roleIds: ["manager"],
  email: "manager@example.com",
  locale: null as string | null,
  venueLocale: "es-ES",
  sessionDefault: "es-ES",
  venueName: "Deli Test SL",
  onboardingIntent: "prepare",
  permissions: ["booking.manage", "venue.view", "menu.manage", "hardware.manage", "system.manage"],
  modules: ["bookings"],
};

/** Every read the shell and the screens it mounts make on connect resolves: a stray rejection is a
 * finding. */
function stubApi(overrides: Record<string, unknown> = {}): DashboardApi {
  return withStaffPages({
    getMe: vi.fn().mockResolvedValue({ ...meResponse }),
    forgetLocales: () => {},
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Español" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
      venueName: "Deli Test SL",
      onboardingIntent: "prepare",
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    putLocale: vi.fn().mockResolvedValue(undefined),
    listStaff: vi.fn().mockResolvedValue(people),
    getStaffRoster: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Ada" }]),
    login: vi.fn().mockResolvedValue({ personId: "p1" }),
    createPerson: vi.fn().mockResolvedValue({ id: "p2" }),
    logout: vi.fn().mockResolvedValue(undefined),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    listMenus: vi.fn().mockResolvedValue([]),
    getMenuSettings: async () => ({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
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
    getPlannedVsActual: vi.fn().mockResolvedValue([]),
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

const initialUrl = location.href;
let signalAll: MockInstance<typeof PublicKeyCredential.signalAllAcceptedCredentials>;
let signalDetails: MockInstance<typeof PublicKeyCredential.signalCurrentUserDetails>;
beforeEach(() => {
  setLocale("en-GB");
  signalAll = vi
    .spyOn(PublicKeyCredential, "signalAllAcceptedCredentials")
    .mockResolvedValue(undefined);
  signalDetails = vi
    .spyOn(PublicKeyCredential, "signalCurrentUserDetails")
    .mockResolvedValue(undefined);
});
afterEach(() => {
  document.documentElement.removeAttribute("data-box-guides");
  setHelpMode(false);
  cleanupWidgets();
  signalAll.mockRestore();
  signalDetails.mockRestore();
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  sessionStorage.clear();
  localStorage.clear();
  setLocale("es-ES");
});

const englishMe = { ...meResponse, sessionDefault: "en-GB", venueLocale: "en-GB" };

async function flush(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function signedIn(overrides: Record<string, unknown> = {}, theme?: "light" | "dark") {
  const api = stubApi({ getMe: vi.fn().mockResolvedValue({ ...englishMe }), ...overrides });
  const { el, host } = await mountWidget<DashboardApp>(
    "dashboard-app",
    { api, request: stubRequest },
    theme,
  );
  await flush(el);
  expect(el.shadowRoot!.querySelector("dashboard-overview-screen")).not.toBeNull();
  return { el, host, api };
}

const q = <T extends HTMLElement = HTMLElement>(el: DashboardApp, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const helpSwitch = (el: DashboardApp) => q(el, "[data-test=help-switch]");
const switchButton = (el: DashboardApp) =>
  helpSwitch(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
const login = (el: DashboardApp) => q(el, "dashboard-login-screen");
const accountMenu = (el: DashboardApp) => q<WtRowActions>(el, "[data-test=account-menu]")!;
const menuPopup = (el: DashboardApp) =>
  accountMenu(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;

async function turnHelpOn(el: DashboardApp): Promise<void> {
  switchButton(el).click();
  await flush(el);
  expect(currentHelpMode()).toBe(true);
}

const alert = (id: string): AlertView => ({
  key: `incident:${id}`,
  kind: "event",
  code: "payment.refund_unresolved",
  params: { amount: "12.50", paymentRef: `pi_${id}` },
  severity: "warning",
  since: "2026-09-14T12:00:00.000Z",
  area: "payments",
});

it("signed in, the banner has a Help switch between the bell and the account menu", async () => {
  const { el } = await signedIn({
    liveData: new LiveData(),
    listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
  });
  const actions = q(el, ".banner-actions")!;
  expect([...actions.children].map((child) => child.getAttribute("data-test"))).toEqual([
    "alerts-bell",
    "help-switch",
    "problem-report",
    "account-menu",
  ]);
  await expect.element(switchButton(el)).toHaveAccessibleName("Help");
});

it("names the Help switch in Spanish", async () => {
  const { el } = await signedIn({ getMe: vi.fn().mockResolvedValue({ ...meResponse }) });
  await expect.element(switchButton(el)).toHaveAccessibleName("Ayuda");
});

it("signed out, there is no Help switch", async () => {
  const api = stubApi({
    getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  await flush(el);
  expect(login(el)).not.toBeNull();
  expect(helpSwitch(el)).toBeNull();
});

it("the switch turns help on and off, and shows when it is on", async () => {
  const { el } = await signedIn();
  expect(currentHelpMode()).toBe(false);
  expect(switchButton(el).getAttribute("aria-pressed")).toBe("false");
  switchButton(el).click();
  await flush(el);
  expect(currentHelpMode()).toBe(true);
  expect(switchButton(el).getAttribute("aria-pressed")).toBe("true");
  switchButton(el).click();
  await flush(el);
  expect(currentHelpMode()).toBe(false);
  expect(switchButton(el).getAttribute("aria-pressed")).toBe("false");
});

it("help stays on when moving between screens", async () => {
  const { el } = await signedIn();
  await turnHelpOn(el);
  q(el, "[data-test=nav-sales]")!.click();
  await flush(el);
  expect(q(el, "dashboard-sales-screen")).not.toBeNull();
  expect(currentHelpMode()).toBe(true);
  expect(switchButton(el).getAttribute("aria-pressed")).toBe("true");
});

it("logging out turns help off", async () => {
  const { el, api } = await signedIn();
  await turnHelpOn(el);
  q(el, "[data-test=logout]")!.click();
  await flush(el);
  expect(api.logout).toHaveBeenCalled();
  expect(login(el)).not.toBeNull();
  expect(currentHelpMode()).toBe(false);
});

it("the session expiring turns help off", async () => {
  vi.useFakeTimers();
  try {
    const api = stubApi({
      getMe: vi.fn().mockResolvedValue({ ...englishMe, sessionExpiresInSeconds: 1 }),
    });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    switchButton(el).click();
    await el.updateComplete;
    expect(currentHelpMode()).toBe(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(currentHelpMode()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(login(el)!.shadowRoot!.textContent).toContain(codeMessage("management_session.expired"));
    expect(currentHelpMode()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("a refused session turns help off", async () => {
  const { el } = await signedIn();
  await turnHelpOn(el);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", {
      detail: { code: "management_session.expired" },
    }),
  );
  await el.updateComplete;
  expect(login(el)).not.toBeNull();
  expect(currentHelpMode()).toBe(false);
});

it("another tab's expiry turns help off", async () => {
  const { el } = await signedIn();
  await turnHelpOn(el);
  window.dispatchEvent(
    new StorageEvent("storage", { key: "waitron-management-session-deadline", newValue: "0" }),
  );
  await el.updateComplete;
  expect(login(el)).not.toBeNull();
  expect(currentHelpMode()).toBe(false);
});

it("help is not saved, so a fresh page starts off", async () => {
  // A test cannot reload the page, so this and help-mode.test.ts's "nothing is saved" stand in for it.
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const { el } = await signedIn();
  await turnHelpOn(el);
  switchButton(el).click();
  await flush(el);
  expect(currentHelpMode()).toBe(false);
  const written = setItem.mock.calls.map(([key]) => key);
  expect(written.filter((key) => /help/i.test(key))).toEqual([]);
  const keys = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
  expect(keys.filter((key) => /help/i.test(key))).toEqual([]);
});

it("has no accessibility violations with help on, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { el } = await signedIn({}, theme);
    await turnHelpOn(el);
    await expectNoA11yViolations(q(el, "[data-test=brand-banner]")!);
    accountMenu(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(true));
    await expectNoA11yViolations(q(el, "[data-test=brand-banner]")!);
    setHelpMode(false);
    cleanupWidgets();
  }
});

const profileRow = (el: DashboardApp) => q(el, "[data-test=profile-row]");
const profileBadge = (el: DashboardApp) =>
  profileRow(el)!.shadowRoot!.querySelector<WtHelpTooltip>("wt-help-tooltip")!;
const badgeButton = (badge: WtHelpTooltip) => badge.shadowRoot!.querySelector("button")!;

async function openAccountMenu(el: DashboardApp): Promise<void> {
  accountMenu(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(true));
}

function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

it("with help on, the account menu shows a badge beside Account settings", async () => {
  const { el } = await signedIn();
  await openAccountMenu(el);
  expect(profileRow(el)!.contains(q(el, "[data-test=profile]"))).toBe(true);
  expect(profileBadge(el).checkVisibility()).toBe(false);

  await turnHelpOn(el);
  const badge = profileBadge(el);
  await badge.updateComplete;
  expect(badge.checkVisibility()).toBe(true);
  await expect.element(badgeButton(badge)).toHaveAccessibleName("Help: Account settings");
  expect(badge.textContent!.trim()).toBe(t("help.account.settings"));

  await userEvent.click(badgeButton(badge));
  const box = badge.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await flush(el);
  expect(menuPopup(el).matches(":popover-open")).toBe(true);
  expect(q(el, "dashboard-profile-screen")).toBeNull();

  const link = page.getByRole("link", { name: "Account settings…" });
  await expect.element(link).toHaveAttribute("href", "/profile");
  const push = vi.spyOn(history, "pushState");
  await userEvent.click(link);
  await vi.waitFor(() => expect(q(el, "dashboard-profile-screen")).not.toBeNull());
  expect(location.pathname).toBe("/profile");
  expect(push).toHaveBeenCalledTimes(1);
});

it("Account settings leaves Ctrl-click to the browser", async () => {
  const { el } = await signedIn();
  await openAccountMenu(el);
  const original = location.href;
  let cancelled: boolean | undefined;
  profileRow(el)!.addEventListener(
    "click",
    (event) => {
      cancelled = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  const link = page.getByRole("link", { name: "Account settings…" });
  link
    .element()
    .dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
    );
  await flush(el);
  expect(cancelled).toBe(false);
  expect(location.href).toBe(original);
  expect(q(el, "dashboard-profile-screen")).toBeNull();
});

it("a keyboard user can turn help on with the account menu open, and the menu stays open and inside the window", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => errors.push(String(event.message));
  window.addEventListener("error", onError);
  await page.viewport(390, 844);
  try {
    const { el } = await signedIn();
    const trigger = accountMenu(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(true));

    for (let step = 0; step < 10 && deepActiveElement() !== switchButton(el); step++)
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActiveElement()).toBe(switchButton(el));
    expect(menuPopup(el).matches(":popover-open")).toBe(true);

    await userEvent.keyboard(" ");
    await flush(el);
    expect(currentHelpMode()).toBe(true);
    expect(menuPopup(el).matches(":popover-open")).toBe(true);
    await vi.waitFor(() => expect(profileBadge(el).checkVisibility()).toBe(true));
    await vi.waitFor(() =>
      expect(menuPopup(el).getBoundingClientRect().right).toBeLessThanOrEqual(
        window.innerWidth - 8,
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    expect(errors.filter((message) => /ResizeObserver/.test(message))).toEqual([]);
  } finally {
    window.removeEventListener("error", onError);
    await page.viewport(width, height);
  }
});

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

const languageChooser = (el: DashboardApp) =>
  q(el, "[data-test=account-menu] [data-test=language-chooser]");
const languageTrigger = (el: DashboardApp) =>
  languageChooser(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!;
const languageMenu = (el: DashboardApp) =>
  languageChooser(el)!.shadowRoot!.querySelector<HTMLElement>("[role=menu]");
const languagePopup = (el: DashboardApp) =>
  languageChooser(el)!
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector<HTMLElement>("[popover]")!;
async function openLanguageList(el: DashboardApp) {
  expect(languageTrigger(el)).not.toBeNull();
  await userEvent.click(languageTrigger(el));
  await vi.waitFor(() => expect(languagePopup(el).matches(":popover-open")).toBe(true));
}

const languageChoice = (el: DashboardApp, code: string) =>
  languageChooser(el)?.shadowRoot!.querySelector<HTMLButtonElement>(`[data-test=lang-${code}]`) ??
  null;

it.each(
  (["live", "demo"] as const).flatMap((intent) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      ([320, 360, 390, 480] as const).map((width) => [intent, locale, width] as const),
    ),
  ),
)(
  "signed in, when the intent is %s, in %s, at %ipx the switch, bell and account menu share the lockup's row and add no height to the banner",
  async (intent, locale, width) => {
    const { el, host } = await signedIn({
      getMe: vi
        .fn()
        .mockResolvedValue({ ...meResponse, sessionDefault: locale, onboardingIntent: intent }),
      liveData: new LiveData(),
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert("1")] }),
    });
    await atViewport(host, width, async () => {
      const banner = q(el, "[data-test=brand-banner]")!;
      const items = [
        "[data-test=nav-toggle]",
        ".brand-logo",
        "[data-test=venue-name]",
        "[data-test=alerts-bell]",
        "[data-test=help-switch]",
        "[data-test=account-menu]",
      ].map((selector) => ({ selector, box: q(el, selector)!.getBoundingClientRect() }));
      const outer = banner.getBoundingClientRect();
      for (const { selector, box } of items) {
        expect(box.width, `${selector} is visible`).toBeGreaterThan(0);
        expect(box.left, `${selector} starts inside the banner`).toBeGreaterThanOrEqual(outer.left);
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
      expect(logo.width, "the lockup keeps a readable width").toBeGreaterThanOrEqual(60);
      for (const { selector, box } of items.slice(3))
        expect(box.top, `${selector} shares the lockup's row`).toBeLessThan(logo.bottom);
      expect(logo.height, "the logo is no taller than the menu toggle").toBeLessThanOrEqual(
        items[0]!.box.height,
      );
      // Collapsed to no height but kept at their width, so the logo keeps its width.
      const actions = q(el, ".banner-actions")!;
      actions.style.height = "0";
      try {
        expect(q(el, ".brand-logo")!.getBoundingClientRect().width).toBe(logo.width);
        expect(
          banner.getBoundingClientRect().height,
          "the trailing controls add no height to the banner",
        ).toBe(outer.height);
      } finally {
        actions.style.removeProperty("height");
      }
    });
  },
);

it("signed in, fetches languages only when opening the Language list", async () => {
  const { el, api } = await signedIn();
  expect(q(el, ".banner-actions > wt-language-chooser")).toBeNull();
  expect(api.getLocales).not.toHaveBeenCalled();
  await openAccountMenu(el);
  expect(api.getLocales).not.toHaveBeenCalled();
  expect(languageChooser(el)!.parentElement!.textContent!.trim()).toBe("Language");
  await openLanguageList(el);
  expect(menuPopup(el).matches(":popover-open")).toBe(true);
  expect(api.getLocales).toHaveBeenCalledOnce();
  expect(languageChoice(el, "en-GB")!.getAttribute("aria-checked")).toBe("true");
  expect(languageChoice(el, "es-ES")!.getAttribute("aria-checked")).toBe("false");
});

it.each([
  [1440, 485],
  [390, 485],
  [780, 320],
])("keeps a long Language list below its button at %i×%i", async (width, height) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  try {
    const { el } = await signedIn({
      getMe: vi.fn().mockResolvedValue({ ...englishMe, onboardingIntent: "demo" }),
      getLocales: vi.fn().mockResolvedValue({
        locales: [
          "en-GB",
          "es-ES",
          "ca-ES",
          "eu-ES",
          "gl-ES",
          "fr-FR",
          "de-DE",
          "it-IT",
          "pt-PT",
        ].map((code) => ({
          code,
          label: new Intl.DisplayNames([code], { type: "language" }).of(code),
        })),
        venueDefault: "es-ES",
        loginDefault: "es-ES",
        venueName: "Deli Test SL",
      }),
    });
    await openAccountMenu(el);
    const name = languageTrigger(el).querySelector("[part=name]")!;
    const code = languageTrigger(el).querySelector("[part=code]")!;
    expect(name.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(code.getBoundingClientRect().width).toBe(0);
    await openLanguageList(el);
    const menu = languagePopup(el);
    expect(menu.getBoundingClientRect().top).toBeGreaterThan(
      languageTrigger(el).getBoundingClientRect().bottom,
    );
    expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
    expect(menu.clientHeight).toBeGreaterThanOrEqual(44);
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it.each([1280, 390])(
  "there is one language chooser at %ipx, signed in and signed out",
  async (width) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 844);
    try {
      const { el } = await signedIn();
      expect(el.shadowRoot!.querySelectorAll("wt-language-chooser")).toHaveLength(1);
      q(el, "[data-test=logout]")!.click();
      await flush(el);
      expect(login(el)).not.toBeNull();
      const choosers = el.shadowRoot!.querySelectorAll("wt-language-chooser");
      expect(choosers).toHaveLength(1);
      const chooser = choosers[0]!.shadowRoot!;
      await userEvent.click(chooser.querySelector<HTMLElement>("[data-test=lang-trigger]")!);
      await vi.waitFor(() => expect(chooser.querySelector('[role="menu"]')).toBeVisible());
      expect(choosers[0]!.parentElement!.classList.contains("banner-actions")).toBe(true);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("a language picked in the account menu changes the language, and closes the menu", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const { el, api } = await signedIn();
    expect(currentLocale()).toBe("en-GB");
    await openAccountMenu(el);
    await openLanguageList(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(languageMenu(el)).toBeNull());
    expect(languagePopup(el).matches(":popover-open")).toBe(false);
    expect(menuPopup(el).matches(":popover-open")).toBe(true);
    expect(languageChooser(el)!.shadowRoot!.activeElement).toBe(languageTrigger(el));
    await openLanguageList(el);
    await userEvent.click(languageChoice(el, "es-ES")!);
    await vi.waitFor(() => expect(currentLocale()).toBe("es-ES"));
    expect(api.putLocale).toHaveBeenCalledExactlyOnceWith("es-ES");
    await flush(el);
    expect(menuPopup(el).matches(":popover-open")).toBe(false);
    expect(languagePopup(el).matches(":popover-open")).toBe(false);
    expect(languageMenu(el)).toBeNull();
    expect(accountMenu(el).shadowRoot!.activeElement).toBe(
      accountMenu(el).shadowRoot!.querySelector("button"),
    );
    expect(languageTrigger(el).querySelector("[part=name]")!.textContent).toBe("Español");
    await expect.element(switchButton(el)).toHaveAccessibleName("Ayuda");
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("the account menu's language choices have no accessibility violations, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { el } = await signedIn({}, theme);
    await openAccountMenu(el);
    await openLanguageList(el);
    await expectNoA11yViolations(q(el, "[data-test=brand-banner]")!);
    cleanupWidgets();
  }
});

function onBox() {
  document.documentElement.setAttribute("data-box-guides", "");
}

function guideClick(link: HTMLAnchorElement, button = 0, ctrlKey = false) {
  const type = button === 0 ? "click" : "auxclick";
  let cancelled = false;
  link.addEventListener(
    type,
    (event) => {
      cancelled = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  link.dispatchEvent(
    new MouseEvent(type, { button, ctrlKey, bubbles: true, cancelable: true, composed: true }),
  );
  return cancelled;
}

const sheetOf = (el: DashboardApp) => el.shadowRoot!.querySelector("waitron-guide-sheet")!;
const frameOf = (el: DashboardApp) => sheetOf(el)?.shadowRoot?.querySelector("iframe");

it.each([true, false])(
  "keeps Email and Box status guide navigation inside Dashboard only on the box (%s)",
  async (local) => {
    if (local) onBox();
    const api = stubApi({ getMe: () => new Promise(() => undefined) });
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request: stubRequest });
    const draft = document.createElement("input");
    draft.value = "draft";
    const link = document.createElement("a");
    el.shadowRoot!.prepend(draft, link);
    const url = location.href;
    link.href = "https://example.test/help/en/products";
    expect(guideClick(link)).toBe(false);
    if (!local) {
      link.target = "_blank";
      expect(guideClick(link)).toBe(false);
    }
    for (const [key, target] of [
      ["email.set-up", "_self"],
      ["box-status.network", "_blank"],
    ] as const) {
      link.href = guideHref(key);
      link.target = target;
      expect(guideClick(link, 2)).toBe(false);
      for (const [button, ctrl] of [
        [0, false],
        [0, true],
        [1, false],
      ] as const) {
        expect(guideClick(link, button, ctrl)).toBe(local);
        await flush(el);
        if (local) expect(frameOf(el)?.src).toBe(link.href);
        else expect(frameOf(el)).toBeFalsy();
        expect(draft.isConnected).toBe(true);
        expect(draft.value).toBe("draft");
        expect(location.href).toBe(url);
      }
    }
  },
);

it("opens the Backups menu row and Profile help in one sheet, including middle clicks", async () => {
  onBox();
  const { el } = await signedIn();
  await turnHelpOn(el);
  const row = document.createElement("wt-menu-row");
  row.href = guideHref("backups.overview");
  const badge = document.createElement("wt-help-tooltip");
  badge.guideHref = guideHref("staff.own-data");
  badge.guideLabel = t("profile.data_copy_help_guide");
  badge.textContent = t("profile.data_copy_holds");
  el.shadowRoot!.prepend(row, badge);
  await row.updateComplete;
  await badge.updateComplete;
  expect(guideClick(row.shadowRoot!.querySelector("a")!)).toBe(true);
  await flush(el);
  expect(frameOf(el)?.getAttribute("src")).toBe(row.href);
  sheetOf(el).shadowRoot!.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(frameOf(el)).toBeFalsy());
  const link = badge.shadowRoot!.querySelector("a")!;
  setLocale("es-ES");
  const popup = badge.shadowRoot!.querySelector("[popover]")!;
  for (const press of ["click", "Enter", "middle", "Ctrl"]) {
    await userEvent.click(badgeButton(badge));
    expect(popup.matches(":popover-open")).toBe(true);
    if (press === "Enter") {
      let cancelled = false;
      link.addEventListener(
        "click",
        (event) => {
          cancelled = event.defaultPrevented;
        },
        { once: true },
      );
      link.focus();
      await userEvent.keyboard("{Enter}");
      expect(cancelled).toBe(true);
    } else expect(guideClick(link, press === "middle" ? 1 : 0, press === "Ctrl")).toBe(true);
    await flush(el);
    expect(frameOf(el)?.getAttribute("src")).toBe(badge.guideHref);
    expect(frameOf(el)?.title).toBe(guideStrings["es-ES"]["help.guide_title"]);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(el.shadowRoot!.querySelectorAll("waitron-guide-sheet")).toHaveLength(1);
    expect(sheetOf(el).shadowRoot!.querySelectorAll("iframe")).toHaveLength(1);
    sheetOf(el).shadowRoot!.querySelector("wt-button")!.click();
    await vi.waitFor(() => expect(frameOf(el)).toBeFalsy());
    expect(deepActiveElement()).toBe(badgeButton(badge));
  }
});

it.each(["Close", "Escape"])(
  "%s returns to Remove mail server without closing it",
  async (action) => {
    onBox();
    const { el, api } = await signedIn({
      getEmailSettings: async () => ({
        mode: "smtp",
        editable: true,
        settings: {
          server: "smtp.example.test",
          port: 465,
          encryption: "tls",
          from: "invoices@example.test",
          hasAuthentication: true,
        },
      }),
    });
    const panel = document.createElement("dashboard-email-settings-panel");
    panel.api = api;
    el.shadowRoot!.prepend(panel);
    const remove = () => panel.shadowRoot!.querySelector<HTMLElement>("[data-test=remove]");
    await vi.waitFor(() => expect(remove()).toBeTruthy());
    remove()!.click();
    await panel.updateComplete;
    const dialog = panel.shadowRoot!.querySelector("wt-delete-dialog")!;
    await dialog.updateComplete;
    const link = dialog.shadowRoot!.querySelector("a")!;
    await vi.waitFor(() => expect(link.checkVisibility()).toBe(true));
    link.focus();
    expect(deepActiveElement()).toBe(link);
    expect(guideClick(link)).toBe(true);
    await flush(el);
    const frame = frameOf(el)!;
    expect(frame.src).toBe(link.href);
    const leaked = vi.fn();
    el.addEventListener("wt-close", leaked);
    if (action === "Escape") {
      const loaded = new Promise((resolve) =>
        frame.addEventListener("load", resolve, { once: true }),
      );
      frame.srcdoc = "<p>Guide</p>";
      await loaded;
      frame.contentDocument!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    } else sheetOf(el).shadowRoot!.querySelector("wt-button")!.click();
    await vi.waitFor(() => expect(frameOf(el)).toBeFalsy());
    expect(leaked).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
    expect(link.isConnected).toBe(true);
    expect(deepActiveElement()).toBe(link);
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
    await vi.waitFor(() => expect(dialog.open).toBe(false));
  },
);

it("uncovers sign-in when a session expires during a guide", async () => {
  onBox();
  const { el } = await signedIn();
  const link = document.createElement("a");
  link.href = guideHref("email.set-up");
  el.shadowRoot!.prepend(link);
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(frameOf(el)?.src).toBe(link.href);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await el.updateComplete;
  expect(login(el)).not.toBeNull();
  expect(frameOf(el)).toBeFalsy();
});

it("keeps a guide on the new Dashboard after following the old box's handover link", async () => {
  history.replaceState(null, "", "/#box-guides");
  const { el } = await signedIn();
  const link = document.createElement("a");
  link.href = guideHref("backups.overview");
  el.shadowRoot!.prepend(link);
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(frameOf(el)?.src).toBe(link.href);
  el.remove();
  history.replaceState(null, "", "/overview");
  document.documentElement.removeAttribute("data-box-guides");
  const again = await signedIn();
  again.el.shadowRoot!.prepend(link);
  expect(guideClick(link)).toBe(true);
  expect(document.documentElement.hasAttribute("data-box-guides")).toBe(true);
});

it("keeps outside links intact and retries the serving box address after handover", async () => {
  history.replaceState(null, "", "/#box-guides");
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ phoneHost: null }))
    .mockResolvedValueOnce(Response.json({ phoneHost: "192.168.3.8" }));
  const client = new DashboardApi("", fetcher);
  const { el } = await signedIn({ getPhoneHost: () => client.getPhoneHost() });
  const link = document.createElement("a");
  link.textContent = "Account";
  link.target = "_blank";
  link.href = "https://example.test/account?language=en#contact";
  el.shadowRoot!.prepend(link);
  const dialog = () => document.querySelector<HTMLElement>("[data-phone-dialog]")!;
  const close = async () => {
    dialog().querySelector<HTMLElement>("wt-button")!.click();
    await flush(el);
    await vi.waitFor(() => expect(dialog()).toBeNull());
  };
  expect(guideClick(link, 2)).toBe(false);
  for (const button of [0, 1]) {
    expect(guideClick(link, button)).toBe(true);
    await flush(el);
    expect(dialog().querySelector("p")?.textContent).toBe(link.href);
    expect(dialog().textContent).not.toContain("same network");
    await close();
  }
  expect(fetcher).not.toHaveBeenCalled();
  link.setAttribute("data-box-address", "");
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(dialog().textContent).toContain("same network");
  expect(dialog().querySelector("p")?.textContent).toBe(link.href);
  await close();
  link.removeAttribute("data-box-address");
  link.href = "/venue-operations/view/zones?from=2026-12-01&recovery-pack=make#box-guides";
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(dialog().querySelector("wt-form-actions")).toHaveProperty("error", codeMessage("unknown"));
  await close();
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(dialog().querySelector("wt-form-actions")).toHaveProperty(
    "error",
    "The box has no network address for the phone.",
  );
  await close();
  expect(guideClick(link)).toBe(true);
  await flush(el);
  expect(fetcher).toHaveBeenLastCalledWith(
    "/management-api/session/me?phone=1",
    expect.objectContaining({ credentials: "include" }),
  );
  const destination = new URL("/venue-operations/view/zones?from=2026-12-01", location.href);
  destination.hostname = "192.168.3.8";
  expect(dialog().querySelector("p")?.textContent).toBe(destination.href);
  expect(dialog().textContent).toContain("same network");
  const expected = new DOMParser().parseFromString(qrSvg(destination.href), "image/svg+xml");
  expect(dialog().querySelector("svg path")?.getAttribute("d")).toBe(
    expected.querySelector("path")!.getAttribute("d"),
  );
  await close();
});

it.each(["light", "dark"] as const)("checks the phone window in %s", async (theme) => {
  const root = document.documentElement;
  applyTokens(root);
  root.setAttribute("data-theme", theme);
  onTestFinished(() => {
    root.removeAttribute("data-theme");
    root.removeAttribute("data-wt-theme-root");
  });
  history.replaceState(null, "", "/#box-guides");
  const { el } = await signedIn({ getPhoneHost: async () => "192.168.3.8" }, theme);
  startBrowserDownload("/file");
  await flush(el);
  await expectNoA11yViolations(document.querySelector<HTMLElement>("[data-phone-dialog]")!);
});

it("closes the phone window when the session expires", async () => {
  history.replaceState(null, "", "/#box-guides");
  const { el } = await signedIn({ getPhoneHost: async () => "192.168.3.8" });
  startBrowserDownload("/file");
  await flush(el);
  const dialog = document.querySelector("[data-phone-dialog]")!;
  expect(dialog.isConnected).toBe(true);
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await flush(el);
  expect(dialog.isConnected).toBe(false);
});

it("diverts a browser download only while the box Dashboard is connected", async () => {
  history.replaceState(null, "", "/#box-guides");
  const { el } = await signedIn({ getPhoneHost: async () => "192.168.3.8" });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  startBrowserDownload("/file");
  expect(click).not.toHaveBeenCalled();
  await flush(el);
  const dialog = document.querySelector("[data-phone-dialog]")!;
  dialog.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  el.remove();
  startBrowserDownload("/file");
  expect(click).toHaveBeenCalledOnce();
});

it("keeps the shutdown file address off the phone", async () => {
  history.replaceState(null, "", "/#box-guides");
  const { el } = await signedIn({ getPhoneHost: async () => "192.168.3.8" });
  const link = document.createElement("a");
  link.download = "backup";
  link.href = "/api/box/shutdown/download/backup";
  el.shadowRoot!.prepend(link);
  expect(guideClick(link)).toBe(true);
  await flush(el);
  const dialog = document.querySelector("[data-phone-dialog]")!;
  expect(dialog.querySelector("p")!.textContent).toContain("192.168.3.8");
  expect(dialog.textContent).not.toContain("/api/");
  dialog.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
});

it.each(["wt-file-input", "wt-master-key-input"] as const)(
  "blocks the %s chooser on the box",
  async (tag) => {
    history.replaceState(null, "", "/#box-guides");
    const { el } = await signedIn({ getPhoneHost: async () => "192.168.3.8" });
    const field = document.createElement(tag);
    if (field.localName === "wt-master-key-input")
      Object.assign(field, { copy: masterKeyFieldWords(currentLocale()) });
    el.shadowRoot!.prepend(field);
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
    const text = field.shadowRoot!.querySelector("wt-input");
    if (text) await userEvent.fill(text.shadowRoot!.querySelector("input")!, "ABCD");
    let blocked = false;
    input.addEventListener("click", (event) => {
      blocked = event.defaultPrevented;
      event.preventDefault();
    });
    (field.shadowRoot!.querySelector<HTMLElement>("wt-button.choose") ?? input).click();
    expect(blocked).toBe(true);
    await flush(el);
    const dialog = document.querySelector("[data-phone-dialog]")!;
    expect(dialog.querySelector("p")!.textContent).toContain("192.168.3.8");
    dialog.querySelector("wt-button")!.click();
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    if (tag === "wt-master-key-input") expect(text!.value).toBe("ABCD");
  },
);
