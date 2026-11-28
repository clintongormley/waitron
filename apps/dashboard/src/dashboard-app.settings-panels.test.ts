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

// "widgets" adds kitchen panels this session may see and venue-details panels it may not;
// "gadgets" is not enabled for the venue and adds a venue-details panel too. The core panels on
// that tab need venue.view, which this session lacks, so with both left out the tab is absent.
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
        tab: "kitchen",
        order: 5,
        requiresPermission: "test.use",
        create: shown("late"),
      },
      {
        id: "widgets-early",
        tab: "kitchen",
        order: -1,
        requiresPermission: "test.use",
        create: shown("early"),
      },
      {
        id: "widgets-details-late",
        tab: "venue-details",
        order: 5,
        requiresPermission: "test.details",
        create: shown("late"),
      },
      {
        id: "widgets-details-early",
        tab: "venue-details",
        order: -1,
        requiresPermission: "test.details",
        create: shown("early"),
      },
      {
        id: "widgets-reasons",
        tab: "venue-details",
        requiresPermission: "test.audit",
        create: shown("reasons"),
      },
    ]),
    panelModule("gadgets", [
      {
        id: "gadgets-reasons",
        tab: "venue-details",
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

function stubApi(role = "manager", permissions = ["test.use", "venue.view"]): DashboardApi {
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
      modules: ["widgets"],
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
    getVenueLanguages: vi.fn().mockResolvedValue({
      content: { defaultLanguage: "es", languages: ["es", "en"] },
      contentRules: { required: ["es"], official: ["es"] },
      requiredNote: null,
      kitchenLanguage: "es",
      kitchenLanguages: ["en", "es"],
    }),
    getContentTranslationGaps: vi.fn().mockResolvedValue([{ language: "en", count: 3 }]),
    getVenueDefaults: vi.fn().mockResolvedValue({
      receiptLanguage: "es-ES",
      receiptLanguageChoices: ["es-ES"],
      fixedReceiptLanguage: null,
      defaultTakeawayVatRate: "21.00",
      takeawayVat: true,
      vatRates: ["0.00", "4.00", "10.00", "21.00"],
    }),
    getVenuePrivacy: vi.fn().mockResolvedValue({ privacyNoticeUrl: null, privacyEmail: null }),
    listCourses: vi.fn().mockResolvedValue([]),
  } as unknown as DashboardApi;
}

async function mount(
  path: string,
  role = "manager",
  permissions = ["test.use", "venue.view"],
): Promise<DashboardApp> {
  const url = new URL(location.href);
  url.pathname = path;
  history.replaceState(null, "", url);
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: stubApi(role, permissions),
    request: async () => [] as never,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("dashboard-venue-settings-screen")).not.toBeNull(),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el;
}
const page = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-venue-settings-screen")!;

it.each([
  [["venue.view"], false, false],
  [["venue.view", "venue.configure", "menu.manage"], true, true],
] as const)(
  "places the Languages card between Venue and Business day with its own permissions",
  async (permissions, canEdit, canTranslate) => {
    const el = await mount("/venue-settings/view/venue-details", "manager", [...permissions]);
    const panel = page(el).shadowRoot!.querySelector("dashboard-venue-details-panel")!;
    await expect.poll(() => panel.shadowRoot?.querySelector('slot[name="languages"]')).toBeTruthy();
    const slot = panel.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="languages"]')!;
    expect(slot.previousElementSibling?.querySelector("#venue-card")).toBeTruthy();
    expect(slot.nextElementSibling?.localName).toBe("dashboard-business-day-start-editor");
    const languages = slot.assignedElements()[0]!;
    expect(languages.localName).toBe("dashboard-venue-languages-panel");
    await expect
      .poll(() => languages.shadowRoot?.querySelector("[data-test=main-language]"))
      .toBeTruthy();
    expect(Boolean(languages.shadowRoot!.querySelector("[data-test=edit]"))).toBe(canEdit);
    expect(Boolean(languages.shadowRoot!.querySelector("[data-test=translations]"))).toBe(
      canTranslate,
    );
  },
);
const tabKeys = (el: DashboardApp) =>
  [
    ...page(el).shadowRoot!.querySelector("wt-tabs")!.shadowRoot!.querySelectorAll('[role="tab"]'),
  ].map((tab) => tab.getAttribute("data-key"));

it("puts a module's panels on their tab by their stated order, the core panels counting as 0", async () => {
  const el = await mount("/venue-settings/view/venue-details", "manager", [
    "test.use",
    "test.details",
    "venue.view",
  ]);
  const details = page(el).shadowRoot!.querySelector('[slot="venue-details"]')!;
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
  const el = await mount("/venue-settings/view/venue-details");
  expect(tabKeys(el)).toEqual(["venue-details", "kitchen"]);
  expect(page(el).shadowRoot!.querySelector("[data-test=panel-reasons]")).toBeNull();
  expect(page(el).shadowRoot!.querySelector("[data-test=panel-gadgets]")).toBeNull();
  expect(location.pathname).toBe("/venue-settings/view/venue-details");
});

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
      { id: "defaults", tab: "kitchen", requiresPermission: "test.use", create: shown("dup") },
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
    expect(tabKeys(el)[0]).toBe("venue-details");
    expect(location.pathname).toBe("/venue-settings/view/venue-details");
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
    const el = await mount("/venue-settings/view/venue-details", role, permissions);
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
it("replaces a removed Receipts deep link with Venue details for a manager with venue access", async () => {
  const el = await mount("/venue-settings/view/receipts", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  expect(tabKeys(el)[0]).toBe("venue-details");
  expect(location.pathname).toBe("/venue-settings/view/venue-details");
  expect(page(el).shadowRoot!.querySelector("wt-tabs")!.value).toBe("venue-details");
});

it("shows no eat-in VAT class for new products in the Defaults card to venue.configure", async () => {
  const el = await mount("/venue-settings/view/venue-details", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  const defaults = () =>
    page(el).shadowRoot!.querySelector("dashboard-venue-defaults-panel")?.shadowRoot ?? null;
  await expect
    .poll(() => defaults()?.querySelector('[data-test="saved-receiptLanguage"]'))
    .not.toBeNull();
  expect(defaults()!.querySelector('[data-test="saved-defaultProductVatClass"]')).toBeNull();
});

it("shows the takeaway rate for new products in the Defaults card to venue.configure without menu.manage", async () => {
  const el = await mount("/venue-settings/view/venue-details", "manager", [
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
  const el = await mount("/venue-settings/view/venue-details", "supervisor", ["venue.view"]);
  const defaults = () =>
    page(el).shadowRoot!.querySelector("dashboard-venue-defaults-panel")?.shadowRoot ?? null;
  await expect
    .poll(
      () => defaults()?.querySelector('[data-test="saved-defaultTakeawayVatRate"]')?.textContent,
    )
    .toBe("21 %");
  expect(defaults()!.querySelector('[data-test="saved-receiptLanguage"]')).not.toBeNull();
  expect(defaults()!.querySelector('[data-test="edit"]')).toBeNull();
  expect(defaults()!.querySelector("wt-combobox")).toBeNull();
});

it("orders the Venue details cards Business, Venue, Languages, Business day, Defaults, Privacy", async () => {
  const el = await mount("/venue-settings/view/venue-details", "manager", [
    "venue.view",
    "venue.configure",
  ]);
  const h2s = (node: Element): string[] => {
    if (node.matches(".settings-card > header > h2")) return [node.textContent!.trim()];
    const children =
      node instanceof HTMLSlotElement
        ? node.assignedElements()
        : (node.shadowRoot ?? node).children;
    return [...children].flatMap(h2s);
  };
  const headings = () =>
    h2s(page(el).shadowRoot!.querySelector('[data-test="venue-settings-venue-details"]')!);
  await expect
    .poll(headings)
    .toEqual([
      t("venue_settings.card.business"),
      t("venue_settings.card.venue"),
      t("venue_languages.title"),
      t("venue_settings.card.business_day"),
      t("venue_settings.card.defaults"),
      t("venue_settings.card.privacy"),
    ]);
});
