import { html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import type { DashboardContribution } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import type { DashboardApi } from "./api/client.js";
import "./dashboard-app.js";
import { venueDetailsFixture } from "./testing/venue-details-fixture.js";
import type { DashboardApp } from "./dashboard-app.js";

// "widgets" contributes to Venue and Business, with some panels restricted by permission.
// "gadgets" contributes to Business and is disabled.
function panelModule(module: string, panels: DashboardContribution["settingsPanels"]) {
  return {
    module,
    screen: {
      id: `${module}-home`,
      navLabelKey: `nav.${module}`,
      group: "reports",
      order: 0,
      requiresPermission: "test.use",
    },
    strings: { en: { [`nav.${module}`]: module }, es: { [`nav.${module}`]: module } },
    create: () => ({ render: () => html`<p>${module}</p>` }),
    settingsPanels: panels,
  } satisfies DashboardContribution;
}
// A function declaration, not a `const`: `vi.mock` is hoisted above the module body, and its
// factory would otherwise read `shown` before initialization.
function shown(id: string) {
  return () => ({ render: () => html`<p data-test=${`panel-${id}`}>${id}</p>` });
}

vi.mock("@waitron/dashboard-modules", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@waitron/dashboard-modules")>()),
  DASHBOARD_MODULES: [
    panelModule("widgets", [
      {
        id: "widgets-late",
        tab: "venue",
        order: 5,
        requiresPermission: "test.use",
        create: shown("late"),
      },
      {
        id: "widgets-early",
        tab: "venue",
        order: -1,
        requiresPermission: "test.use",
        create: shown("early"),
      },
      {
        id: "widgets-details-late",
        tab: "business",
        order: 5,
        requiresPermission: "test.details",
        create: shown("late"),
      },
      {
        id: "widgets-details-early",
        tab: "business",
        order: -1,
        requiresPermission: "test.details",
        create: shown("early"),
      },
      {
        id: "widgets-reasons",
        tab: "business",
        requiresPermission: "test.audit",
        create: shown("reasons"),
      },
    ]),
    panelModule("gadgets", [
      {
        id: "gadgets-reasons",
        tab: "business",
        requiresPermission: "test.use",
        create: shown("gadgets"),
      },
    ]),
  ],
}));

const initialUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  setLocale("es-ES");
});

function stubApi(
  role = "manager",
  permissions = ["test.use", "venue.view"],
  modules = ["widgets"],
): DashboardApi {
  const pending = () => vi.fn(() => new Promise(() => undefined));
  return {
    getMe: vi.fn().mockResolvedValue({
      personId: "p1",
      role,
      email: "manager@example.com",
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      permissions,
      modules,
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    getMenuSettings: vi.fn().mockResolvedValue({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    getSalesOverview: pending(),
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
    getVenueDetails: vi.fn().mockResolvedValue(venueDetailsFixture()),
    getVenueDefaults: vi.fn().mockResolvedValue({
      defaultTakeawayVatRate: "21.00",
      takeawayVat: true,
      vatRates: ["0.00", "4.00", "10.00", "21.00"],
    }),
    getVenuePrivacy: vi.fn().mockResolvedValue({ privacyNoticeUrl: null, privacyEmail: null }),
    tipSharing: vi.fn().mockResolvedValue(null),
    getPaymentSettings: vi.fn().mockResolvedValue({
      tipsEnabled: true,
      showTipsImmediately: false,
      tipRates: ["5", "10", "15"],
      revision: 1,
    }),
    listCourses: vi.fn().mockResolvedValue([]),
  } as unknown as DashboardApi;
}

async function mount(
  path: string,
  role = "manager",
  permissions = ["test.use", "venue.view"],
  modules = ["widgets"],
  request: DashboardApp["request"] = async () => [] as never,
): Promise<DashboardApp> {
  const url = new URL(location.href);
  url.pathname = path;
  history.replaceState(null, "", url);
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: stubApi(role, permissions, modules),
    request,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("dashboard-venue-settings-screen")).not.toBeNull(),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el;
}
const page = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-venue-settings-screen")!;

const tabKeys = (el: DashboardApp) =>
  [
    ...page(el).shadowRoot!.querySelector("wt-tabs")!.shadowRoot!.querySelectorAll('[role="tab"]'),
  ].map((tab) => tab.getAttribute("data-key"));

it("puts a module's panels on their tab by their stated order, the core panels counting as 0", async () => {
  const el = await mount("/venue-settings/view/venue", "manager", [
    "test.use",
    "test.details",
    "venue.view",
  ]);
  const details = page(el).shadowRoot!.querySelector('[slot="venue"]')!;
  const core = [
    "DASHBOARD-VENUE-DETAILS-PANEL",
    "DASHBOARD-VENUE-DEFAULTS-PANEL",
    "DASHBOARD-VENUE-PRIVACY-PANEL",
  ];
  const children = [...details.children].map((child) =>
    core.includes(child.tagName) ? "core" : (child as HTMLElement).dataset.test,
  );
  expect(children).toEqual(["panel-early", "core", "core", "core", "panel-late"]);
});

it("leaves out a panel the session lacks the permission for, and a disabled module's panel", async () => {
  const el = await mount("/venue-settings/view/business");
  expect(tabKeys(el)).toEqual(["business", "venue", "languages"]);
  expect(page(el).shadowRoot!.querySelector("[data-test=panel-reasons]")).toBeNull();
  expect(page(el).shadowRoot!.querySelector("[data-test=panel-gadgets]")).toBeNull();
  expect(location.pathname).toBe("/venue-settings/view/business");
});

it.each([
  [
    ["venue.view", "hardware.manage"],
    ["defaults", "payments", "privacy"],
  ],
  [["venue.view"], ["defaults", "privacy"]],
])(
  "shows the Payments box between Defaults and Privacy only with hardware.manage (%j)",
  async (permissions, boxes) => {
    const el = await mount("/venue-settings/view/venue", "manager", permissions);
    const tab = page(el).shadowRoot!.querySelector('[slot="venue"]')!;
    const names: Record<string, string> = {
      "DASHBOARD-VENUE-DEFAULTS-PANEL": "defaults",
      "DASHBOARD-VENUE-PAYMENTS-PANEL": "payments",
      "DASHBOARD-VENUE-PRIVACY-PANEL": "privacy",
    };
    const payments = tab.querySelector("dashboard-venue-payments-panel");
    if (permissions.includes("hardware.manage")) {
      await expect.poll(() => payments?.shadowRoot?.querySelector("wt-switch")).toBeTruthy();
      expect(payments!.api.tipSharing).not.toHaveBeenCalled();
      expect(payments!.shadowRoot!.querySelector(".sharing")).toBeNull();
    }
    expect([...tab.children].flatMap((child) => names[child.tagName] ?? [])).toEqual(boxes);
  },
);

it("refuses to start when a module names an unknown settings tab", async () => {
  const list = DASHBOARD_MODULES as unknown as unknown[];
  const original = [...list];
  list.length = 0;
  list.push(
    panelModule("widgets", [
      { id: "lost", tab: "nowhere", requiresPermission: "test.use", create: shown("lost") },
    ]),
  );
  try {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi(),
      request: async () => [] as never,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    // The throw lands in the session probe's catch, which drops to login; a silent skip would not.
    expect(el.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
  } finally {
    list.length = 0;
    list.push(...original);
  }
});

it("refuses to start when a module repeats a core panel's id", async () => {
  const list = DASHBOARD_MODULES as unknown as unknown[];
  const original = [...list];
  list.length = 0;
  list.push(
    panelModule("widgets", [
      { id: "defaults", tab: "venue", requiresPermission: "test.use", create: shown("dup") },
    ]),
  );
  try {
    const { el } = await mountWidget<DashboardApp>("dashboard-app", {
      api: stubApi(),
      request: async () => [] as never,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
  } finally {
    list.length = 0;
    list.push(...original);
  }
});

it.each([
  ["manager", ["venue.view", "venue.configure", "test.use"], false],
  ["supervisor", ["venue.view", "test.use"], true],
])(
  "mounts core venue details for %s using venue.configure for editing",
  async (role, permissions, readOnly) => {
    const el = await mount("/venue-settings", role, permissions);
    expect(tabKeys(el)[0]).toBe("business");
    expect(location.pathname).toBe("/venue-settings/view/business");
    const panel = page(el).shadowRoot!.querySelector(
      "dashboard-venue-details-panel",
    ) as HTMLElement & { readOnly: boolean };
    expect(panel).not.toBeNull();
    expect(panel.readOnly).toBe(readOnly);
    expect(panel.shadowRoot!.querySelector("h1")).toBeNull();
    expect(page(el).shadowRoot!.querySelectorAll("h1")).toHaveLength(1);
  },
);
it.each([
  ["manager", ["venue.view", "venue.configure", "test.use"], false],
  ["supervisor", ["venue.view", "test.use"], true],
])(
  "mounts the Privacy card for %s, editable only with venue.configure",
  async (role, permissions, readOnly) => {
    const el = await mount("/venue-settings/view/venue", role, permissions);
    const panel = () =>
      page(el).shadowRoot!.querySelector("dashboard-venue-privacy-panel") as
        (HTMLElement & { readOnly: boolean }) | null;
    await expect
      .poll(() => panel()?.shadowRoot?.querySelector("[data-test=saved-privacyEmail]"))
      .not.toBeNull();
    expect(panel()!.readOnly).toBe(readOnly);
    expect(panel()!.shadowRoot!.querySelector("[data-test=edit]") === null).toBe(readOnly);
  },
);
it("replaces a removed Receipts deep link with Business for a manager with venue access", async () => {
  const el = await mount("/venue-settings/view/receipts", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  expect(tabKeys(el)[0]).toBe("business");
  expect(location.pathname).toBe("/venue-settings/view/business");
  expect(page(el).shadowRoot!.querySelector("wt-tabs")!.value).toBe("business");
});

it("shows no eat-in VAT class for new products in the Defaults card to venue.configure", async () => {
  const el = await mount("/venue-settings/view/venue", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  const defaults = () =>
    page(el).shadowRoot!.querySelector("dashboard-venue-defaults-panel")?.shadowRoot ?? null;
  await expect
    .poll(() => defaults()?.querySelector('[data-test="saved-defaultTakeawayVatRate"]'))
    .not.toBeNull();
  expect(defaults()!.querySelector('[data-test="saved-defaultProductVatClass"]')).toBeNull();
});

it("shows the takeaway rate for new products in the Defaults card to venue.configure without menu.manage", async () => {
  const el = await mount("/venue-settings/view/venue", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  const defaults = () =>
    page(el).shadowRoot!.querySelector("dashboard-venue-defaults-panel")?.shadowRoot ?? null;
  await expect
    .poll(
      () => defaults()?.querySelector('[data-test="saved-defaultTakeawayVatRate"]')?.textContent,
    )
    .toBe("21 %");
});

it("shows a supervisor the Defaults card's values with nothing to edit", async () => {
  const el = await mount("/venue-settings/view/venue", "supervisor", ["venue.view"]);
  const defaults = () =>
    page(el).shadowRoot!.querySelector("dashboard-venue-defaults-panel")?.shadowRoot ?? null;
  await expect
    .poll(
      () => defaults()?.querySelector('[data-test="saved-defaultTakeawayVatRate"]')?.textContent,
    )
    .toBe("21 %");
  expect(defaults()!.querySelector('[data-test="edit"]')).toBeNull();
  expect(defaults()!.querySelector("wt-combobox")).toBeNull();
});

it.each(["venue-details", "kitchen"])(
  "opens Business from the retired %s address and separates the settings panels",
  async (retired) => {
    const el = await mount(`/venue-settings/view/${retired}`);
    expect(tabKeys(el)).toEqual(["business", "venue", "languages"]);
    expect(location.pathname).toBe("/venue-settings/view/business");
    const root = page(el).shadowRoot!;
    const business = root.querySelector('[slot="business"]')!;
    const venue = root.querySelector('[slot="venue"]')!;
    const languages = root.querySelector('[slot="languages"]')!;
    await expect
      .poll(() =>
        business
          .querySelector("dashboard-venue-details-panel")
          ?.shadowRoot?.querySelector("#business-card"),
      )
      .toBeTruthy();
    await expect
      .poll(() =>
        venue
          .querySelector("dashboard-venue-details-panel")
          ?.shadowRoot?.querySelector("#venue-card"),
      )
      .toBeTruthy();
    expect(
      business
        .querySelector("dashboard-venue-details-panel")!
        .shadowRoot!.querySelector("#venue-card"),
    ).toBeNull();
    expect(
      venue
        .querySelector("dashboard-venue-details-panel")!
        .shadowRoot!.querySelector("#business-card"),
    ).toBeNull();
    expect([...languages.children].map((child) => child.localName)).toEqual([
      "dashboard-venue-languages-panel",
    ]);
  },
);

it("shows tip sharing in Payments with both permissions", async () => {
  const el = await mount("/venue-settings/view/venue", "manager", [
    "venue.view",
    "hardware.manage",
    "venue.configure",
  ]);
  const panel = page(el).shadowRoot!.querySelector("dashboard-venue-payments-panel")!;
  await expect.poll(() => panel.shadowRoot?.querySelector(".sharing")).toBeTruthy();
});

it("opens only Staff hours for a system manager without venue view", async () => {
  const request = vi.fn(async () => ({ graceDays: 0, holidayCoverageComplete: false }) as never);
  const el = await mount(
    "/venue-settings/view/venue",
    "manager",
    ["system.manage"],
    ["workforce"],
    request,
  );
  expect(page(el).panels.map((panel) => panel.key)).toEqual(["staff-hours"]);
  const card = page(el).shadowRoot!.querySelector("dashboard-venue-staff-hours-panel")!;
  await expect
    .poll(() => card.shadowRoot!.querySelector("dd")?.textContent?.trim())
    .toBe(`0 ${t("hours.close_grace_unit")}`);
  expect(card.shadowRoot!.querySelector(".settings-note")).toBeTruthy();
  expect(request).toHaveBeenCalledWith("/management-api/attendance/month-close", "GET", undefined, {
    passive: true,
  });
});

it.each([
  { permissions: ["venue.view", "venue.configure"], modules: ["workforce"] },
  { permissions: ["venue.view", "system.manage"], modules: [] },
])("omits Staff hours with $permissions and $modules", async ({ permissions, modules }) => {
  const el = await mount("/venue-settings/view/venue", "manager", permissions, modules);
  expect(page(el).panels.map((panel) => panel.key)).not.toContain("staff-hours");
});
