import { EMPTY_REQUIRED } from "@waitron/ui";
import {
  selectProfileTab,
  openNewProfile,
  counterProfileFlags,
  profileAction,
  profileListRoot,
  profileKitchenBar,
  profileKitchenChoice,
  profileNoPrinters,
  profilePrinterControl,
  profilePrinterLoading,
  profilePrinterTable,
  withProfileListRead,
} from "../testing/profile-table.js";
import { page, userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./device-profiles-screen.js";
import type { DeviceProfilesScreen } from "./device-profiles-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { JobRole, PersonSummary } from "../api/staff-api.js";
import type { PersonRole } from "../api/account-api.js";
import type { ReaderRow } from "../api/payments-api.js";
import type { PagePrinterRow, Printer } from "../api/printing-api.js";
import type {
  DeviceProfile,
  ProfileKitchenScreens,
  ProfileReaderList,
  ProfileScopeChoices,
} from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
import { DashboardApi as RealDashboardApi } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { device } from "../testing/device-settings-fixture.js";

/** The screen's text with its Save row's, which draws the form's message. */
function shownText(el: DeviceProfilesScreen): string {
  const row = el.shadowRoot!.querySelector("wt-form-actions");
  return `${el.shadowRoot!.textContent ?? ""}${row?.shadowRoot?.textContent ?? ""}`;
}

/** Finds `selector` in the screen, or in the editor's Save row, which draws the form's message. */
function inScreenOrRow(el: DeviceProfilesScreen, selector: string): Element | null {
  return (
    el.shadowRoot!.querySelector(selector) ??
    el.shadowRoot!.querySelector("wt-form-actions")?.shadowRoot?.querySelector(selector) ??
    null
  );
}

const viewport: [number, number] = [innerWidth, innerHeight];
beforeAll(() => page.viewport(1280, 900));
afterAll(() => page.viewport(...viewport));
afterEach(cleanupWidgets);

/** Where and for whom a profile with nothing narrowed serves: every zone, every role. */
const OPEN_ACCESS = {
  allowedZoneIds: null,
  admittedStaffRoleIds: ["job-waiter", "job-chef"],
  startingScreen: null,
};

const profiles: DeviceProfile[] = [
  {
    id: "p1",
    name: "Front counter",

    capabilities: ["integrated-card-payment", "open-cash-drawer"],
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
    ...OPEN_ACCESS,
    departmentId: "d1",
    startingZoneId: "z1",
  },
  {
    id: "p2",
    name: "Kitchen",

    capabilities: [],
    formFactor: "kds",
    inactivityTimeoutSeconds: null,
    receiptPrinterIds: [],
    paymentSlipPrinterIds: [],
    cashDrawerPrinterIds: [],
    receiptPrinterDefaultId: null,
    paymentSlipPrinterDefaultId: null,
    cashDrawerPrinterDefaultId: null,
    invoicePrinterIds: [],
    invoicePrinterDefaultId: null,
    ...OPEN_ACCESS,
    departmentId: null,
    startingZoneId: null,
  },
];

const NO_PRINTERS = { receiptPrinterIds: [], paymentSlipPrinterIds: [] };

/** The venue's one department and its zones, a switched-off one among them. */
const scopeChoices: ProfileScopeChoices = {
  departments: [{ id: "d1", name: "Restaurant", active: true }],
  zones: [
    { id: "z1", name: "Dining room", departmentId: "d1", active: true, serviceMode: "table_tab" },
    { id: "z2", name: "Terrace", departmentId: "d1", active: true, serviceMode: "prepay" },
    { id: "z4", name: "Old bar", departmentId: "d1", active: false },
  ],
};

/** What a new ordering profile sends when the venue has one department: it, at its first zone. */
const ORDERING = { departmentId: "d1", allowedZoneIds: null, startingZoneId: "z1" };

function person(
  personId: string,
  displayName: string,
  role: PersonRole,
  status: PersonSummary["status"] = "active",
): PersonSummary {
  return {
    personId,
    displayName,
    roleIds: [role],
    status,
    hasPassword: true,
    hasTotp: false,
    email: null,
  };
}

const staff = [
  person("pe-ana", "Ana", "staff"),
  person("pe-luis", "Luis", "manager"),
  person("pe-marta", "Marta", "supervisor", "suspended"),
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  const api = {
    listDeviceProfiles: vi.fn().mockResolvedValue(profiles),
    getDeviceProfile: vi.fn().mockResolvedValue(profiles[0]),
    createDeviceProfile: vi.fn().mockResolvedValue({ ...profiles[0], id: "p9" }),
    copyDeviceProfile: vi.fn().mockResolvedValue({ ...profiles[0], id: "p9" }),
    updateDeviceProfile: vi.fn().mockResolvedValue(profiles[0]),
    deleteDeviceProfile: vi.fn().mockResolvedValue(undefined),

    listPrinters: vi.fn().mockResolvedValue([]),
    listPagePrinters: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    listProfileKitchenScreens: vi.fn().mockResolvedValue([]),
    getProfileScopeChoices: vi.fn().mockResolvedValue(scopeChoices),
    listJobRoles: vi.fn().mockResolvedValue([
      { id: "job-waiter", name: "Waiter", colour: "grey", position: 0 },
      { id: "job-chef", name: "Chef", colour: "grey", position: 1 },
    ]),
    listStaff: vi.fn().mockResolvedValue(staff),
    listReaders: vi.fn().mockResolvedValue([]),
    getProfileReaders: vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
    setProfileReaders: vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
    ...overrides,
  } as unknown as DashboardApi;
  return withProfileListRead(api, scopeChoices);
}

async function flush(el: DeviceProfilesScreen) {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}

const deleteConfirm = (el: HTMLElementTagNameMap["dashboard-device-profiles-screen"]) =>
  el
    .shadowRoot!.querySelector("wt-delete-dialog")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]")!;

async function mount(api = stubApi(), canManageDevices = false) {
  const { el } = await mountWidget<DeviceProfilesScreen>("dashboard-device-profiles-screen", {
    api,
    canManageDevices,
  });
  await flush(el);
  return el;
}

it.each([
  ["es-ES", "Perfiles de dispositivo", "Añadir perfil"],
  ["ca-ES", "Perfils de dispositiu", "Afegeix un perfil"],
  ["ca-ES-valencia", "Perfils de dispositiu", "Afig un perfil"],
] as const)(
  "shows the Device profiles heading and add action in %s",
  async (locale, heading, add) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const el = await mount();
    expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe(heading);
    expect(el.shadowRoot!.querySelector('[data-test="create"]')?.textContent?.trim()).toBe(add);
  },
);

function change(el: DeviceProfilesScreen, testId: string, value: string) {
  el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

function toggle(el: DeviceProfilesScreen, testId: string, checked: boolean) {
  const printer = profilePrinterControl<HTMLInputElement>(el, testId);
  if (printer) {
    if (printer.checked !== checked) printer.click();
    return;
  }
  el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
  );
}

/** One edit, so Save has a change to send. */
function rename(el: DeviceProfilesScreen, name = "Renamed") {
  change(el, "profile-name", name);
}

async function expectSaveQuiet(el: DeviceProfilesScreen) {
  await el.updateComplete;
  const button = el.shadowRoot!.querySelector<HTMLElement & { variant: string; disabled: boolean }>(
    "[data-test=profile-save]",
  )!;
  expect([button.variant, button.disabled]).toEqual(["secondary", true]);
}

describe("device profile editor tabs", () => {
  it.each([390, 900, 1280])(
    "places actions and screens in columns that stack at %ipx",
    async (width) => {
      const viewport = { width: innerWidth, height: innerHeight };
      try {
        await page.viewport(width, 900);
        const el = await mount();
        await profileAction(el, "edit-p1");
        await flush(el);
        await selectProfileTab(el, "capabilities");
        const actions = el
          .shadowRoot!.querySelector("[data-test=profile-actions]")!
          .getBoundingClientRect();
        const screens = el
          .shadowRoot!.querySelector("[data-test=profile-kitchen]")!
          .getBoundingClientRect();
        if (width === 390) {
          expect(screens.left).toBe(actions.left);
          expect(screens.top).toBeGreaterThanOrEqual(actions.bottom);
        } else {
          expect(screens.top).toBe(actions.top);
          expect(screens.left).toBeGreaterThan(actions.right);
        }
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it.each(["pos", "kds"] as const)(
    "groups a %s profile's fields and preserves its draft across tabs",
    async (formFactor) => {
      const api = stubApi({
        getDeviceProfile: vi.fn().mockResolvedValue({ ...profiles[0]!, formFactor }),
      });
      const el = await mount(api);
      await profileAction(el, "edit-p1");
      await flush(el);
      const tabs = el.shadowRoot!.querySelector("wt-tabs");
      expect(tabs).not.toBeNull();
      expect(tabs!.items.map((item) => item.key)).toEqual(
        formFactor === "pos"
          ? ["general", "where", "who", "capabilities", "equipment"]
          : ["general", "kitchen"],
      );
      expect(tabs!.value).toBe("general");
      const inactivity = el.shadowRoot!.querySelector("[data-test=profile-inactivity]");
      if (formFactor === "kds") expect(inactivity).toBeNull();
      else expect(inactivity).not.toBeNull();
      const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[data-test=profile-name]",
      )!;
      change(el, "profile-name", "Draft counter");
      const placements =
        formFactor === "pos"
          ? [
              ["profile-starting-screen", "capabilities"],
              ["profile-department", "where"],
              ["profile-roles", "who"],
              ["profile-actions", "capabilities"],
            ]
          : [["profile-kitchen-choice", "kitchen"]];
      for (const [field, tab] of placements) {
        await selectProfileTab(el, tab!);
        const control = el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${field}]`)!;
        expect(control.closest("[slot]")!.getAttribute("slot")).toBe(tab);
        expect(control.checkVisibility()).toBe(true);
      }
      await selectProfileTab(el, formFactor === "pos" ? "equipment" : "kitchen");
      expect(name.checkVisibility()).toBe(false);
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.closest("wt-tabs")).toBeNull();
      await selectProfileTab(el, "general");
      expect(el.shadowRoot!.querySelector("[data-test=profile-name]")).toBe(name);
      expect(name.value).toBe("Draft counter");
      change(el, "profile-name", profiles[0]!.name);
      await flush(el);
      await selectProfileTab(el, formFactor === "pos" ? "equipment" : "kitchen");
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("general");
    },
  );

  it.each([
    ["departmentId", "profile-department", "where"],
    ["admittedStaffRoleIds", "profile-roles", "who"],
    ["capabilities", "profile-actions", "capabilities"],
  ])(
    "opens and marks the tab for a refused %s, then clears its mark after repair",
    async (field, target, tab) => {
      const el = await mount(
        stubApi({
          updateDeviceProfile: vi.fn().mockRejectedValue({
            code: "management.request_invalid",
            params: { field },
          }),
        }),
      );
      await profileAction(el, "edit-p1");
      await flush(el);
      rename(el);
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      const tabs = el.shadowRoot!.querySelector("wt-tabs");
      await vi.waitFor(() => expect(tabs?.value).toBe(tab));
      expect(tabs!.items.filter((item) => item.marked).map((item) => item.key)).toEqual([tab]);
      expect(tabs!.items.find((item) => item.key === tab)!.marked).toBe("1 campo no es válido.");
      const control = el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${target}]`)!;
      expect(control.checkVisibility()).toBe(true);
      expect(
        el.shadowRoot!.activeElement === control || control.contains(el.shadowRoot!.activeElement),
      ).toBe(true);
      (control.querySelector("wt-switch") ?? control).dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "d1", checked: true },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      expect(tabs!.items.some((item) => item.marked)).toBe(false);
    },
  );
});

describe("device-profiles-screen list mode", () => {
  beforeEach(() => page.viewport(1280, 900));

  const capableProfile: DeviceProfile = {
    ...profiles[0]!,
    capabilities: [
      "clock-in",
      "run-the-pass",
      "show-expo",
      "open-cash-drawer",
      "hand-keyed-card-payment",
      "integrated-card-payment",
      "print-receipt",
      "take-cash",
      "take-orders",
    ],
  };

  it("shows searchable profile rows with named scope and a short capability summary", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const terrace = {
      ...profiles[0]!,
      id: "p3",
      name: "Terrace phone",
      allowedZoneIds: ["z2"],
      capabilities: ["show-expo"],
    };
    let finishNames!: (choices: ProfileScopeChoices) => void;
    const el = await mount(
      stubApi({
        listDeviceProfiles: vi.fn().mockResolvedValue([capableProfile, profiles[1], terrace]),
        listProfileKitchenScreens: async () => [
          { profileId: terrace.id, screens: { pass: { stationIds: null, zoneIds: null } } },
        ],
        background: {
          getProfileScopeChoices: () =>
            new Promise<ProfileScopeChoices>((resolve) => {
              finishNames = resolve;
            }),
        } as DashboardApi,
      }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table");
    expect(table).not.toBeNull();
    await table!.updateComplete;
    expect(table!.columns.map(({ label }) => label)).toEqual([
      "Name",
      "Kind of device",
      "Where it serves",
      "What it can do",
      "Actions",
    ]);
    expect(table!.querySelector('wt-input[slot="toolbar-search"]')).not.toBeNull();
    const root = table!.shadowRoot!;
    const pending = () => root.querySelector('[data-test="profile-scope-p1"] wt-placeholder');
    expect(pending()).toBeNull();
    await expect.poll(pending).not.toBeNull();
    finishNames(scopeChoices);
    await flush(el);
    expect(root.querySelector('[data-test="profile-scope-p1"]')!.textContent).toBe(
      "Restaurant: every zone",
    );
    expect(root.querySelector('[data-test="profile-scope-p3"]')!.textContent).toContain("Terrace");
    expect(root.querySelector('[data-test="profile-scope-p3"]')!.textContent).not.toContain(
      "Dining room",
    );
    const summary = root.querySelector('[data-test="profile-caps-p1"]')!.textContent!;
    expect(summary).toBe(
      "Orders\u00a0· Cash\u00a0· Cards\u00a0· Receipts\u00a0· Cash drawer\u00a0· +1\u00a0more",
    );
    expect(root.querySelector('[data-test="profile-caps-p3"]')!.textContent).toBe("Pass");
    expect(table!.columns.find(({ key }) => key === "actions")!.pinned).toBe("end");
  });

  it("shows a capability hidden by the short summary for as long as it matches the search", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const el = await mount(
      stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([capableProfile, profiles[1]]) }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table");
    expect(table).not.toBeNull();
    const input = table!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[slot="toolbar-search"]',
    )!;
    await input.updateComplete;
    const search = input.shadowRoot!.querySelector("input")!;
    await userEvent.fill(search, "Clock in");
    await flush(el);
    const keys = () =>
      [...table!.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map(
        (row) => row.dataset.rowKey,
      );
    expect(keys()).toEqual(["p1"]);
    const summary = () =>
      table!.shadowRoot!.querySelector('[data-test="profile-caps-p1"]')!.textContent;
    expect(summary()).toContain("Clock in");
    await userEvent.fill(search, "");
    await flush(el);
    expect(summary()).not.toContain("Clock in");
    await userEvent.fill(search, "Kitchen screen");
    await flush(el);
    expect(keys()).toEqual(["p2"]);
    await userEvent.fill(search, "Pass button");
    await flush(el);
    expect(keys()).toEqual([]);
  });

  it("reads scope names passively and keeps the profile table usable if those names fail", async () => {
    const names = vi.fn().mockRejectedValue({ code: "server.internal" });
    const foreground = vi.fn().mockResolvedValue(scopeChoices);
    const background = stubApi({ getProfileScopeChoices: names });
    const el = await mount(stubApi({ background, getProfileScopeChoices: foreground }));
    const table = el.shadowRoot!.querySelector("wt-data-table");
    expect(table).not.toBeNull();
    await table!.updateComplete;
    expect(names).toHaveBeenCalledTimes(1);
    expect(foreground).not.toHaveBeenCalled();
    expect(table!.rows).toHaveLength(2);
    const scope = table!.shadowRoot!.querySelector('[data-test="profile-scope-p1"]')!.textContent!;
    expect(scope).not.toContain("Restaurant");
    expect(scope).not.toContain("Dining room");
    expect(scope).toBe(t("device_profiles.scope_unavailable"));
    const notice = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
    expect(getComputedStyle(notice).marginBlockEnd).toBe("12px");
    expect(notice.textContent).toContain(t("device_profiles.scope_load_failed"));
    expect(el.shadowRoot!.querySelector("[data-stage=failed]")).not.toBeNull();
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(el.shadowRoot!.querySelector('[data-test="editor-form"]')).not.toBeNull();
    expect(inScreenOrRow(el, '[role="alert"]')).toBeNull();
    let finishNames!: (value: ProfileScopeChoices) => void;
    names.mockImplementation(
      () =>
        new Promise<ProfileScopeChoices>((resolve) => {
          finishNames = resolve;
        }),
    );
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await flush(el);
    expect(inScreenOrRow(el, '[role="alert"]')).toBeNull();
    await expect
      .poll(() =>
        profileListRoot(el).querySelector('[data-test="profile-scope-p1"] wt-placeholder'),
      )
      .not.toBeNull();
    finishNames(scopeChoices);
    await flush(el);
    expect(profileListRoot(el).querySelector('[data-test="profile-scope-p1"]')!.textContent).toBe(
      "Restaurant: " + t("device_profiles.every_zone_venue").toLocaleLowerCase(currentLocale()),
    );
  });

  it.each([
    [{ departmentId: null }, "Every department"],
    [{ allowedZoneIds: ["z2"] }, "Restaurant: Terrace"],
    [{ departmentId: "absent" }, "Department unavailable"],
    [{ allowedZoneIds: ["z4"] }, "Restaurant: Old bar (Deleted)"],
    [{ allowedZoneIds: [] }, "Restaurant: no zones"],
  ])("shows the saved serving scope as %s", async (scope, label) => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const el = await mount(
      stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([{ ...profiles[0]!, ...scope }]) }),
    );
    expect(profileListRoot(el).querySelector('[data-test="profile-scope-p1"]')!.textContent).toBe(
      label,
    );
  });

  it("names a station and the pass's unrestricted coverage in the kitchen row", async () => {
    setLocale("en-GB");
    const kitchen = {
      ...profiles[1]!,
      capabilities: ["hand-over-orders", "prepare-orders", "take-orders"],
    };
    const grill: Station = {
      id: "grill",
      name: "Grill",
      active: true,
      isDefault: true,
      showsRestOfOrder: false,
      warmAfterMinutes: 5,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
    };
    let finishStations!: (value: Station[]) => void;
    let finishScreens!: (
      value: Awaited<ReturnType<DashboardApi["listProfileKitchenScreens"]>>,
    ) => void;
    const el = await mount(
      stubApi({
        listDeviceProfiles: async () => [kitchen],
        listStations: () => new Promise((resolve) => (finishStations = resolve)),
        listProfileKitchenScreens: () => new Promise((resolve) => (finishScreens = resolve)),
      }),
    );
    const root = profileListRoot(el);
    const scope = () => root.querySelector('[data-test="profile-scope-p2"]')!.textContent;
    const pending = () => root.querySelector('[data-test="profile-scope-p2"] wt-placeholder');
    await expect.poll(pending).not.toBeNull();
    finishScreens([
      {
        profileId: kitchen.id,
        screens: {
          station: { stationIds: [grill.id], zoneIds: null },
          pass: { stationIds: null, zoneIds: null },
        },
      },
    ]);
    await flush(el);
    expect(pending()).not.toBeNull();
    expect(scope()).toBe("Station: \u00a0· Pass: every station, every zone");
    finishStations([grill]);
    await flush(el);
    expect(scope()).toBe("Station: Grill\u00a0· Pass: every station, every zone");
    expect(root.querySelector('[data-test="profile-caps-p2"]')!.textContent).toBe(
      "Marks dishes ready\u00a0· Moves dishes to another station",
    );
    const search = el
      .shadowRoot!.querySelector('wt-input[slot="toolbar-search"]')!
      .shadowRoot!.querySelector("input")!;
    await userEvent.fill(search, "Moves dishes to another station");
    await flush(el);
    expect(root.querySelector('[data-test="profile-caps-p2"]')).not.toBeNull();
  });

  it("keeps Pass actions out of the list when its profile cannot mark orders ready", async () => {
    const kitchen = { ...profiles[1]!, capabilities: ["run-the-pass"] };
    const el = await mount(
      stubApi({
        listDeviceProfiles: async () => [kitchen],
        listProfileKitchenScreens: async () => [
          { profileId: kitchen.id, screens: { pass: { stationIds: null, zoneIds: null } } },
        ],
      }),
    );
    const root = profileListRoot(el);
    await expect
      .poll(() => root.querySelector('[data-test="profile-scope-p2"]')?.textContent)
      .toContain(t("device_profiles.kitchen_screen.pass"));
    expect(root.querySelector('[data-test="profile-caps-p2"]')?.textContent).toBe(
      t("device_profiles.no_capabilities"),
    );
  });

  it.each([
    ["listProfileKitchenScreens", "Unavailable"],
    ["listStations", "Station: unavailable"],
  ] as const)("shows unavailable kitchen scope when %s fails", async (read, scope) => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const kitchen = profiles[1]!;
    const el = await mount(
      stubApi({
        listDeviceProfiles: async () => [kitchen],
        listProfileKitchenScreens: async () => [
          { profileId: kitchen.id, screens: { station: { stationIds: ["grill"], zoneIds: null } } },
        ],
        [read]: async () => {
          throw { code: "server.internal" };
        },
      }),
    );
    expect(profileListRoot(el).querySelector('[data-test="profile-scope-p2"]')!.textContent).toBe(
      scope,
    );
  });

  it("uses fresh editor scope choices instead of the list's cached snapshot", async () => {
    const choices = {
      departments: [{ id: "d2", name: "Deli", active: true }],
      zones: [{ id: "dz", name: "Counter", departmentId: "d2", active: true }],
    };
    const api = Object.assign(
      stubApi({
        getProfileScopeChoices: vi.fn().mockResolvedValue(choices),
        getDeviceProfile: vi
          .fn()
          .mockResolvedValue({ ...profiles[0]!, departmentId: "d2", startingZoneId: "dz" }),
      }),
      { liveData: new LiveData() },
    );
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      '[data-test="profile-department"]',
    )!;
    expect(field.options.map(({ value }) => value)).toEqual(["all", "d2"]);
    expect(field.value).toBe("d2");
  });

  it("opens the profile from its row", async () => {
    const el = await mount();
    const row = profileListRoot(el).querySelector<HTMLElement>('[data-row-key="p1"] .row-activate');
    expect(row).not.toBeNull();
    await userEvent.click(row!, { position: { x: 12, y: 12 } });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector('[data-test="editor-form"]')!.getAttribute("data-editing-id"),
    ).toBe("p1");
  });

  it("cancelled deletion restores the row menu without opening the editor", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "delete-p1");
    const menu = profileListRoot(el)
      .querySelector('[data-test="delete-p1"]')!
      .closest("wt-row-actions")!;
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    const cancel = dialog.shadowRoot!.querySelector<HTMLElement>('[data-test="delete-cancel"]');
    expect(cancel).not.toBeNull();
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.click(cancel!);
    await closed;
    await expect
      .poll(() => menu.shadowRoot!.activeElement)
      .toBe(menu.shadowRoot!.querySelector("button"));
    expect(el.shadowRoot!.querySelector('[data-test="editor-form"]')).toBeNull();
    expect(api.deleteDeviceProfile).not.toHaveBeenCalled();
  });

  it("confirmed deletion focuses Create after the profile row disappears", async () => {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValueOnce(profiles).mockResolvedValue([profiles[1]]),
    });
    const el = await mount(api);
    await profileAction(el, "delete-p1");
    await userEvent.click(deleteConfirm(el));
    await vi.waitFor(() =>
      expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeNull(),
    );
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector('[data-test="create"]'));
  });

  it("loads and lists device profiles with their capability summary", async () => {
    const api = stubApi();
    const el = await mount(api);
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(1);
    expect(profileListRoot(el).querySelector("[data-test=profile-name-p1]")!.textContent).toContain(
      "Front counter",
    );
    const caps = profileListRoot(el).querySelector("[data-test=profile-caps-p1]")!.textContent!;
    expect(caps).toContain("Tarjetas");
    expect(profileListRoot(el).querySelector('[data-row-key="p2"]')).toBeTruthy();
  });

  it("shows a placeholder when there are no profiles", async () => {
    const el = await mount(stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([]) }));
    expect(profileListRoot(el).querySelector(".empty")!.textContent!.trim()).toBe(
      t("device_profiles.empty"),
    );
  });

  it("draws a failed profile list read as the table's panel, not as loading, and Try again reads it again", async () => {
    const listDeviceProfiles = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(profiles);
    const el = await mount(stubApi({ listDeviceProfiles }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.loading).toBe(false));
    expect(table.readError?.message).toBe(t("device_profiles.load_failed"));
    await table.updateComplete;
    expect(profileListRoot(el).querySelector("[data-first-read-failed]")).not.toBeNull();
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
    profileListRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).not.toBeNull(),
    );
    expect(listDeviceProfiles).toHaveBeenCalledTimes(2);
    expect(table.readError).toBeUndefined();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1")),
    );
  });

  it("clears a failed refresh's message once the server answers again", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const el = await mount(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
    vi.mocked(api.listDeviceProfiles).mockResolvedValue([
      ...profiles,
      { ...profiles[1]!, id: "p3", name: "Bar screen" },
    ]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(table.readError).toBeUndefined());
    await flush(el);
    expect(profileListRoot(el).querySelector('[data-row-key="p3"]')).toBeTruthy();
  });

  it("says what the latest failed list read says, not an earlier failure's kind", async () => {
    const api = Object.assign(
      stubApi({ listDeviceProfiles: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await mount(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
    vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: "server.internal" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(table.readError?.unreachable).toBe(false));
    expect(table.readError?.message).toBe(t("device_profiles.load_failed"));
  });

  it("Delete confirms then calls deleteDeviceProfile and reloads", async () => {
    const api = stubApi();
    const el = await mount(api);
    const remove = profileListRoot(el).querySelector('[data-test="delete-p1"]')!;
    expect(remove.textContent!.trim()).toBe(t("action.delete_dialog"));
    await profileAction(el, "delete-p1");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.open).toBe(true);
    const confirm = deleteConfirm(el);
    expect(confirm.textContent!.trim()).toBe(t("action.delete"));
    confirm.click();
    await flush(el);
    expect(api.deleteDeviceProfile).toHaveBeenCalledWith("p1");
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2);
  });

  it("counts current active devices and keeps the blocked deletion open after live reassignment", async () => {
    const listDevices = vi.fn().mockResolvedValue([
      { ...device, label: "Counter till", deviceProfileId: "p1" },
      { ...device, id: "paused", active: false, deviceProfileId: "p1" },
      { ...device, id: "other", deviceProfileId: "p2", approvedProfileIds: ["p1", "p2"] },
    ]);
    const api = Object.assign(stubApi({ listDevices }), { liveData: new LiveData() });
    const el = await mount(api, true);
    const link = () => profileListRoot(el).querySelector('a[href="/devices/profile/p1"]');
    await expect.poll(() => link()?.textContent?.trim()).toBe(t("device_profiles.one_device"));
    await profileAction(el, "delete-p1");
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await expect.element(page.getByText("Counter till", { exact: false })).toBeVisible();
    expect(api.deleteDeviceProfile).not.toHaveBeenCalled();

    listDevices.mockResolvedValue([]);
    api.liveData.refresh();
    await expect.poll(() => link()).toBeNull();
    await expect.element(page.getByText("Counter till", { exact: false })).toBeVisible();
    expect(dialog.open).toBe(true);
    expect(dialog.shadowRoot!.querySelector("[data-test=delete-confirm]")).toBeNull();

    const keep = page.getByRole("button", { name: t("device_profiles.keep") });
    await expect.element(keep).toBeVisible();
    await keep.click();
    await profileAction(el, "delete-p1");
    await userEvent.click(deleteConfirm(el));
    expect(api.deleteDeviceProfile).toHaveBeenCalledExactlyOnceWith("p1");
  });

  it("distinguishes loading and a failed usage read from a confirmed zero", async () => {
    let fail!: (error: unknown) => void;
    const listDevices = vi.fn().mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const api = Object.assign(stubApi({ listDevices }), { liveData: new LiveData() });
    const el = await mount(api, true);
    const usage = () =>
      profileListRoot(el)
        .querySelector('[data-row-key="p1"] [part="profile-device-status"]')
        ?.textContent?.trim();
    await expect
      .poll(() =>
        profileListRoot(el).querySelector(
          '[data-row-key="p1"] [part="profile-device-status"] wt-placeholder',
        ),
      )
      .not.toBeNull();
    fail({ code: "connection.failed" });
    await expect.poll(usage).toBe(t("device_profiles.scope_unavailable"));
    listDevices.mockResolvedValue([]);
    api.liveData.refresh();
    await expect.poll(usage).toBe(t("device_profiles.not_used"));
  });

  it.each([
    { code: "device_profile.in_use", blocked: true },
    { code: "device_profile.not_found", blocked: false },
  ])("keeps a failed delete in its confirmation ($code)", async ({ code, blocked }) => {
    const api = stubApi({ deleteDeviceProfile: vi.fn().mockRejectedValue({ code }) });
    const el = await mount(api);
    await profileAction(el, "delete-p1");
    await userEvent.click(deleteConfirm(el));
    await flush(el);
    const confirmation = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    expect(confirmation.open).toBe(true);
    await expect.element(page.getByText(codeMessage(code), { exact: true })).toBeVisible();
    if (blocked) expect(deleteConfirm(el)).toBeNull();
    else expect(deleteConfirm(el).disabled).toBe(false);
    if (blocked)
      await expect
        .poll(() => confirmation.shadowRoot!.activeElement?.getAttribute("data-test"))
        .toBe("delete-cancel");
    expect(confirmation.shadowRoot!.querySelector("[data-irreversible]") === null).toBe(blocked);
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
    expect(api.listDeviceProfiles).toHaveBeenCalledOnce();
  });

  it("Duplicate creates a copy from the same capabilities under a '(copy)' name", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    // The shipped locale is es-ES, so the copy suffix is the Spanish " (copia)". The copy carries the
    // source profile's form factor unchanged.
    expect(api.copyDeviceProfile).toHaveBeenCalledWith(
      "p1",
      "Front counter (copia)",

      ["integrated-card-payment", "open-cash-drawer"],
      "pos",
      null,
      NO_PRINTERS,
      { ...ORDERING, admittedStaffRoleIds: ["job-waiter", "job-chef"] },
    );
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2);
  });
});

describe("device-profiles-screen editor form", () => {
  it("opens the Add chooser from its address again when the screen reconnects", async () => {
    history.replaceState(null, "", "/device-profiles/editor/new");
    const api = stubApi();
    const el = await mount(api);
    expect(el.shadowRoot!.querySelector("[data-test=profile-purpose]")).not.toBeNull();
    const tiles = el.shadowRoot!.querySelectorAll(".purpose-options wt-choice-tile");
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.querySelector('[slot="detail"]')).toBeNull();
      expect(tile.shadowRoot!.querySelector('[part="label"]')?.textContent?.trim()).toBeTruthy();
    }
    expect(el.shadowRoot!.textContent).toContain(t("device_profiles.purpose_note"));
    const back = page
      .getByRole("navigation", { name: t("device_profiles.title") })
      .getByRole("link", { name: t("device_profiles.title") });
    await expect.element(back).toHaveAttribute("href", "/device-profiles");
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-purpose-next]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
    expect(location.pathname).toBe("/device-profiles/editor/new");
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile-purpose]")).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    expect(location.pathname).toBe("/device-profiles");
  });

  it("one Back from the clean Add editor returns to the profiles list", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    await openNewProfile(el);
    expect(location.pathname).toBe("/device-profiles/editor/new");
    history.back();
    await expect.poll(() => location.pathname).toBe("/device-profiles");
    await expect.poll(() => el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  });

  it.each(["en-GB", "es-ES"])(
    "shows the same device kind label in the list and General in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mount();
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const label = table.columns.find(({ key }) => key === "formFactor")?.label;
      const row = profileListRoot(el).querySelector('[data-row-key="p1"]')?.textContent;
      await profileAction(el, "edit-p1");
      await flush(el);
      expect(label).toBe(
        el.shadowRoot!.querySelector("[data-test=profile-form-factor] dt")?.textContent,
      );
      const kind = el.shadowRoot!.querySelector("[data-test=profile-form-factor] dd");
      expect(kind?.textContent).toBeTruthy();
      expect(row).toContain(kind!.textContent);
    },
  );

  it("Cancel returns to the previous entry and Forward opens a fresh chooser", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    const pass = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "[data-test=profile-purpose-pass]",
      );
    await expect.poll(pass).not.toBeNull();
    pass()!.click();
    await el.updateComplete;
    expect(pass()!.selected).toBe(true);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await expect.poll(() => location.pathname).toBe("/device-profiles");
    history.forward();
    await expect.poll(() => location.pathname).toBe("/device-profiles/editor/new");
    await expect.poll(pass).not.toBeNull();
    expect(pass()!.selected).toBe(false);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "[data-test=profile-purpose-counter]",
      )!.selected,
    ).toBe(true);
  });

  it("starts a Pass from a choice made with the keyboard", async () => {
    setLocale("en-GB");
    history.replaceState(null, "", "/device-profiles");
    const api = stubApi({ listReaders: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
    const el = await mount(api);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await flush(el);
    expect(location.pathname).toBe("/device-profiles/editor/new");
    const pass = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      "[data-test=profile-purpose-pass]",
    )!;
    await pass.updateComplete;
    pass.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-purpose-next]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile-form-factor]")?.textContent).toContain(
      "Kitchen screen",
    );
    await expectSaveQuiet(el);
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    rename(el, "New pass");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    const [, flags, kind, timeout, , extras] = vi.mocked(api.createDeviceProfile).mock.calls[0]!;
    expect(flags).toEqual(["take-orders", "prepare-orders", "hand-over-orders", "run-the-pass"]);
    expect([kind, timeout]).toEqual(["kds", null]);
    expect(extras?.kitchenScreens).toEqual({ pass: { stationIds: null, zoneIds: null } });
  });

  it("creates a named profile without an existing id", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("[data-test=editor-form]")!;
    expect(form).toBeTruthy();
    expect(form.getAttribute("data-editing-id")).toBeNull();
    change(el, "profile-name", "Kitchen tablet");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Kitchen tablet",

      counterProfileFlags,
      "pos",
      null,
      NO_PRINTERS,
      ORDERING,
    );
    // Back in list mode after a successful save.
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  });

  it("lets a new till turn receipt printing off", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "Waiter");
    await el.updateComplete;
    toggle(el, "cap-print-receipt", false);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Waiter",

      counterProfileFlags.filter((flag) => flag !== "print-receipt"),
      "pos",
      null,
      NO_PRINTERS,
      ORDERING,
    );
  });

  it("draws a staff schedule switch whose save sends show-schedule", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el, "waiter");
    await el.updateComplete;
    change(el, "profile-name", "Waiter");
    await el.updateComplete;
    const scheduleSwitch = el.shadowRoot!.querySelector("[data-test=cap-show-schedule]")!;
    // Shipped locale is es-ES.
    expect(scheduleSwitch.getAttribute("label")).toBe("Muestra al personal su horario");
    toggle(el, "cap-show-schedule", true);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Waiter",

      [
        "integrated-card-payment",
        "print-receipt",
        "show-schedule",
        "take-cash",
        "take-orders",
        "hand-keyed-card-payment",
        "prepare-orders",
        "hand-over-orders",
        "clock-in",
      ],
      "pos",
      null,
      NO_PRINTERS,
      ORDERING,
    );
  });

  it("draws a Takes cash switch and saves it turned off", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "Waiter");
    await el.updateComplete;
    const cashSwitch = el.shadowRoot!.querySelector("[data-test=cap-take-cash]")!;
    // Shipped locale is es-ES.
    expect(cashSwitch.getAttribute("label")).toBe("Cobra en efectivo");
    toggle(el, "cap-take-cash", false);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Waiter",

      counterProfileFlags.filter((flag) => flag !== "take-cash"),
      "pos",
      null,
      NO_PRINTERS,
      ORDERING,
    );
  });

  it("starts a Counter with counter capabilities and no kitchen screen", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "Counter");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Counter",

      counterProfileFlags,
      "pos",
      null,
      NO_PRINTERS,
      ORDERING,
    );
  });

  it("Save refuses an empty name (banner shown, no write)", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "   ");
    // A name of spaces alone is no change; another edit makes the form one Save can press.
    toggle(el, "cap-take-cash", false);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    expect(inScreenOrRow(el, "[role=alert]")).toBeTruthy();
  });

  it("Edit loads the profile via getDeviceProfile; the capability switches reflect its flags", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(api.getDeviceProfile).toHaveBeenCalledWith("p1");
    const form = el.shadowRoot!.querySelector("[data-test=editor-form]")!;
    expect(form.getAttribute("data-editing-id")).toBe("p1");
    const name = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=profile-name]",
    )!;
    expect(name.value).toBe("Front counter");
    const cardSwitch = el.shadowRoot!.querySelector<HTMLElement & { checked: boolean }>(
      "[data-test=cap-integrated-card-payment]",
    )!;
    expect(cardSwitch.checked).toBe(true);
    const kdsSwitch = el.shadowRoot!.querySelector<HTMLElement & { checked: boolean }>(
      "[data-test=cap-act-as-kds]",
    )!;
    expect(kdsSwitch).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=profile-form-factor] dd")?.textContent).toBe(
      "Caja, teléfono o tableta",
    );
  });

  it("shows a kitchen profile’s fixed kind and keeps it when renaming", async () => {
    const kdsProfile: DeviceProfile = { ...profiles[0], formFactor: "kds" };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(kdsProfile) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile-form-factor] dd")?.textContent).toBe(
      "Pantalla de cocina",
    );
    expect(el.shadowRoot!.querySelector("wt-combobox[data-test=profile-form-factor]")).toBeNull();
    rename(el, "Kitchen counter");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledWith(
      "p1",
      "Kitchen counter",

      [],
      "kds",
      null,
      NO_PRINTERS,
    );
  });

  it("Edit → toggling a capability off then Save calls updateDeviceProfile without it", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    toggle(el, "cap-integrated-card-payment", false);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledWith(
      "p1",
      "Front counter",

      ["open-cash-drawer"],
      "pos",
      null,
      NO_PRINTERS,
    );
  });

  it("a non-KDS draft renders the inactivity-timeout input; 5 minutes saves 300 seconds (trailing arg)", async () => {
    const phone: DeviceProfile = { ...profiles[0], formFactor: "pos" };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    // The input renders for a non-KDS form factor.
    expect(el.shadowRoot!.querySelector("[data-test=profile-inactivity]")).toBeTruthy();
    change(el, "profile-inactivity", "5");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    // Minutes are converted to seconds at the wire edge: 5 → 300, passed as the trailing arg.
    expect(api.updateDeviceProfile).toHaveBeenCalledWith(
      "p1",
      "Front counter",

      ["integrated-card-payment", "open-cash-drawer"],
      "pos",
      300,
      NO_PRINTERS,
    );
  });

  it("a kitchen profile has no Auto-logout and saves a null wait, whatever it stored", async () => {
    const kdsProfile: DeviceProfile = {
      ...profiles[0],
      formFactor: "kds",
      inactivityTimeoutSeconds: 1_800,
    };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(kdsProfile) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);

    expect(el.shadowRoot!.querySelector("[data-test=profile-inactivity]")).toBeNull();
    rename(el, "Grill screen");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);

    expect(api.updateDeviceProfile).toHaveBeenCalledWith(
      "p1",
      "Grill screen",
      [],
      "kds",
      null,
      NO_PRINTERS,
    );
  });

  async function editTillWithWaitAndWaiter() {
    const profile: DeviceProfile = {
      ...profiles[0],
      inactivityTimeoutSeconds: 300,
      admittedStaffRoleIds: ["job-waiter"],
    };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(profile) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    change(el, "profile-inactivity", "10");
    await flush(el);
    return { api, el };
  }

  it("a till profile keeps its wait when saving changed job roles", async () => {
    const { api, el } = await editTillWithWaitAndWaiter();
    toggle(el, "profile-role-job-chef", true);
    await flush(el);
    await flush(el);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);

    const call = vi.mocked(api.updateDeviceProfile).mock.calls[0]!;
    expect(call[3]).toBe("pos");
    expect(call[4]).toBe(600);
    expect(call[6]).toEqual({ admittedStaffRoleIds: ["job-waiter", "job-chef"] });
  });

  it("Edit seeds the inactivity-timeout input in minutes from the stored seconds (300 → 5)", async () => {
    const phone: DeviceProfile = {
      ...profiles[0],
      formFactor: "pos",
      inactivityTimeoutSeconds: 300,
    };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    const input = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=profile-inactivity]",
    )!;
    expect(input.value).toBe("5");
  });

  it("names the printer read when the rows loaded", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const el = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-stage=failed]")!.textContent).toContain(
      t("equipment.printers_load_failed"),
    );
  });

  it.each([
    ["listStations", "devices.stations_load_failed"],
    ["listJobRoles", "device_profiles.roles_load_failed"],
    ["listProfileKitchenScreens", "device_profiles.screens_load_failed"],
  ] as const)("names the failed %s on the profile list", async (read, subject) => {
    const el = await mount(
      stubApi({ [read]: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")!.textContent).toContain(
      t(subject),
    );
  });

  it("retries a failed Edit for the selected profile without reloading the list", async () => {
    const api = stubApi({
      listStations: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue([]),
      getDeviceProfile: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(profiles[1]),
    });
    const el = await mount(api);
    await profileAction(el, "edit-p2");
    await flush(el);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(el.shadowRoot!.querySelector("[data-stage=failed]")!.textContent).toContain(
      t("device_profiles.edit_load_failed"),
    );
    await table.updateComplete;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull(),
    );
    expect(api.getDeviceProfile).toHaveBeenNthCalledWith(2, "p2");
    expect(api.listDeviceProfiles).toHaveBeenCalledOnce();
  });

  it("retries failed scope and station reads together over the profile rows", async () => {
    const outage = { code: "connection.failed" };
    const api = stubApi({
      background: stubApi({
        getProfileScopeChoices: vi
          .fn()
          .mockRejectedValueOnce(outage)
          .mockResolvedValue(scopeChoices),
      }),
      listStations: vi.fn().mockRejectedValueOnce(outage).mockResolvedValue([]),
    });
    const el = await mount(api);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(el.shadowRoot!.querySelector("[data-stage=unreachable]") !== null).toBe(true);
    await table.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull(),
    );
    expect(api.background!.getProfileScopeChoices).toHaveBeenCalledTimes(2);
    expect(api.listStations).toHaveBeenCalledOnce();
    expect(api.background!.listStations).toHaveBeenCalledOnce();
    expect(api.background!.listDeviceProfiles).not.toHaveBeenCalled();
    expect(api.listDeviceProfiles).toHaveBeenCalledOnce();
  });

  it.each(["device_profile.not_found", "authorization.not_permitted"])(
    "refuses Edit without a retry for %s",
    async (code) => {
      const el = await mount(stubApi({ getDeviceProfile: vi.fn().mockRejectedValue({ code }) }));
      await profileAction(el, "edit-p1");
      await flush(el);
      expect(
        el.shadowRoot!.querySelector("wt-data-table")?.querySelector("wt-banner")?.message,
      ).toBe(codeMessage(code));
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    },
  );

  it.each(["server.internal", "connection.failed"])(
    "a list retry repeats Edit only for a shared outage (%s)",
    async (code) => {
      const api = Object.assign(
        stubApi({
          getDeviceProfile: vi.fn().mockRejectedValueOnce({ code }).mockResolvedValue(profiles[0]),
        }),
        { liveData: new LiveData() },
      );
      const el = await mount(api);
      await profileAction(el, "edit-p1");
      await flush(el);
      vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "connection.failed" });
      api.liveData.refresh();
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
      await table.readError!.retry();
      await flush(el);
      if (code === "connection.failed") {
        expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
        return;
      }
      expect(api.getDeviceProfile).toHaveBeenCalledOnce();
      expect(el.shadowRoot!.querySelector("[data-stage=failed]")).not.toBeNull();
    },
  );

  it("Edit shows the read notice and stays in list mode when getDeviceProfile fails", async () => {
    const api = stubApi({
      getDeviceProfile: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")!.textContent).toContain(
      t("device_profiles.edit_load_failed"),
    );
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeTruthy();
  });

  it("Cancel discards the form and returns to the list", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeTruthy();
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
  });

  it("shows a server rejection (name taken) in the editor banner without leaving the form", async () => {
    const api = stubApi({
      createDeviceProfile: vi.fn().mockRejectedValue({ code: "device_profile.name_taken" }),
    });
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "Front counter");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(inScreenOrRow(el, "[role=alert]")).toBeTruthy();
    // Still in the editor form so the operator can correct the name.
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeTruthy();
  });
});

it.each(["create", "edit-p1"])(
  "gates Enter plus an immediate Save click during %s and permits retry",
  async (action) => {
    let reject!: (reason: unknown) => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          }),
      )
      .mockResolvedValue(profiles[0]);
    const el = await mount(stubApi({ createDeviceProfile: save, updateDeviceProfile: save }));
    if (action === "create") await openNewProfile(el);
    else await profileAction(el, action);
    await flush(el);
    change(el, "profile-name", "Retry profile");
    await el.updateComplete;
    const field = el.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(
      "[data-test=profile-name]",
    )!;
    await field.updateComplete;
    field.shadowRoot!.querySelector("input")!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    expect(save).toHaveBeenCalledTimes(1);
    reject({ code: "device_profile.name_taken" });
    await flush(el);
    expect(inScreenOrRow(el, "[role=alert]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=profile-save]")!.hasAttribute("disabled")).toBe(
      false,
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    expect(save).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  },
);

it("refreshes displayed profiles when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-device-profiles-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["profiles"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listDeviceProfiles).mockResolvedValue([]);
  liveData.invalidate([{ type: "device_profiles", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2);
});

describe("device-profiles-screen remaining edges", () => {
  it.each([
    ["blank", "  "],
    ["non-numeric", "soon"],
  ])("clears the inactivity timeout when the minutes field is %s", async (_label, value) => {
    const phone: DeviceProfile = {
      ...profiles[0]!,
      formFactor: "pos",
      inactivityTimeoutSeconds: 300,
    };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-inactivity]")).not.toBeNull(),
    );

    change(el, "profile-inactivity", value);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();

    await vi.waitFor(() =>
      expect(api.updateDeviceProfile).toHaveBeenCalledWith(
        "p1",
        "Front counter",

        ["integrated-card-payment", "open-cash-drawer"],
        "pos",
        null,
        NO_PRINTERS,
      ),
    );
  });

  it("saves the profile when Enter is pressed in the inactivity field", async () => {
    const phone: DeviceProfile = { ...profiles[0]!, formFactor: "pos" };
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-inactivity]")).not.toBeNull(),
    );
    change(el, "profile-inactivity", "2");
    await el.updateComplete;
    const field = el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-inactivity]")!;
    await (field as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    field.shadowRoot!.querySelector("input")!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );

    await vi.waitFor(() =>
      expect(api.updateDeviceProfile).toHaveBeenCalledWith(
        "p1",
        "Front counter",

        ["integrated-card-payment", "open-cash-drawer"],
        "pos",
        120,
        NO_PRINTERS,
      ),
    );
  });

  it("deletes once when the confirm button is pressed twice", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "delete-p1");
    await el.updateComplete;
    const confirm = deleteConfirm(el);

    confirm.click();
    confirm.click();

    await vi.waitFor(() => expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2));
    expect(api.deleteDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.deleteDeviceProfile).toHaveBeenCalledWith("p1");
  });
});

type Combobox = HTMLElement & {
  options: { value: string; label: string }[];
  value: string;
  label: string;
  name: string;
  placeholder: string;
  search: string;
  disabled: boolean;
  error: string;
  updateComplete: Promise<boolean>;
};

describe("device-profiles-screen fields", () => {
  it("draws no home page section and reads no layout choices", async () => {
    const api = stubApi();
    expect("getDeviceHomeLayouts" in api).toBe(false);
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-save]")).not.toBeNull(),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector('[data-test="home-layouts"]')).toBeNull();
  });
});

it.each(["connection.failed", "server.internal"])(
  "keeps a failed duplicate's message through a re-read failing with %s and the reads' recovery",
  async (rereadCode) => {
    const api = Object.assign(
      stubApi({ copyDeviceProfile: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await mount(api);
    const alert = () =>
      el.shadowRoot!.querySelector("wt-banner")?.message ||
      inScreenOrRow(el, "[role=alert]")?.textContent?.trim();
    vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-data-table")!.readError?.unreachable).toBe(true),
    );
    // The failed-load panel floats over the first rows, so the row's menu opens from the keyboard.
    const item = profileListRoot(el).querySelector<HTMLElement>('[data-test="duplicate-p1"]')!;
    const menu = item.closest("wt-row-actions")!;
    menu.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await menu.updateComplete;
    await userEvent.click(item);
    await vi.waitFor(() => expect(api.copyDeviceProfile).toHaveBeenCalledOnce());
    await flush(el);
    vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: rereadCode });
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listDeviceProfiles).toHaveBeenCalledTimes(3));
    await flush(el);
    vi.mocked(api.listDeviceProfiles).mockResolvedValue([
      ...profiles,
      { ...profiles[1]!, id: "p3", name: "Bar screen" },
    ]);
    api.liveData.refresh();
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    await vi.waitFor(() =>
      expect(profileListRoot(el).querySelector('[data-row-key="p3"]')).toBeTruthy(),
    );
    await flush(el);
    expect(alert()).toBe(codeMessage("connection.failed"));
  },
);

it.each(["connection.failed", "device_profile.not_found"])(
  "floats a refused profile copy (%s) until a row menu opens again",
  async (code) => {
    const el = await mount(stubApi({ copyDeviceProfile: vi.fn().mockRejectedValue({ code }) }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const panel = () =>
      table.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[variant=floating-dismissible]",
      );
    await profileAction(el, "duplicate-p1");
    await vi.waitFor(() => expect(panel()).not.toBeNull());
    expect(panel()!.message).toBe(codeMessage(code));

    const menu = profileListRoot(el).querySelector('tr[data-row-key="p2"] wt-row-actions')!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await flush(el);
    expect(panel()).toBeNull();
  },
);

describe("device-profiles-screen printer lists", () => {
  function printer(id: string, name: string, active = true): Printer {
    return {
      id,
      name,
      transport: "network_tcp",
      host: "10.0.0.9",
      port: 9100,
      localKey: null,
      pollId: null,
      paperWidth: "80mm",
      resolution: "180dpi",
      hasCashDrawer: false,
      portable: false,
      pickupRoles: ["receipt", "payment_slip"],
      holder: null,
      pendingJobs: 0,
      lastPrintAt: null,
      lastDeliveryFailure: null,
      lastDeliveryFailureAt: null,
      lastPrintAgentId: null,
      active,
    };
  }

  const venuePrinters = [
    printer("pr1", "Bar"),
    printer("pr2", "Kitchen"),
    printer("pr3", "Terrace"),
    printer("pr4", "Old", false),
  ];

  const listedProfile: DeviceProfile = {
    ...profiles[0]!,
    receiptPrinterIds: ["pr2", "pr1"],
    paymentSlipPrinterIds: ["pr3"],
  };

  async function editListed(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValue([listedProfile, profiles[1]]),
      getDeviceProfile: vi.fn().mockResolvedValue(listedProfile),
      listPrinters: vi.fn().mockResolvedValue(venuePrinters),
      ...overrides,
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    return { api, el };
  }

  function ticks(el: DeviceProfilesScreen, list: string): HTMLInputElement[] {
    return [
      ...(profilePrinterTable(el)?.shadowRoot?.querySelectorAll<HTMLInputElement>(
        `input[data-printer-job=${list}]`,
      ) ?? []),
    ];
  }

  function switchedOn(el: DeviceProfilesScreen, list: string): string[] {
    return ticks(el, list)
      .filter((s) => s.checked)
      .map((s) => s.dataset.printerId!);
  }

  async function save(el: DeviceProfilesScreen) {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
  }

  function savedLists(api: DashboardApi) {
    return vi.mocked(api.updateDeviceProfile).mock.calls[0]![5];
  }

  it("shows receipt assignments on the venue's printer rows", async () => {
    const { el } = await editListed();
    expect(switchedOn(el, "receipt-printers")).toEqual(["pr1", "pr2"]);
    expect(switchedOn(el, "payment-slip-printers")).toEqual(["pr3"]);
    expect(ticks(el, "receipt-printers").map((tick) => tick.dataset.printerId)).toEqual([
      "pr1",
      "pr2",
      "pr3",
    ]);
  });

  it("adds a printer switched on to the end of its list, leaving the other list as it was", async () => {
    const { api, el } = await editListed();
    toggle(el, "receipt-printers-pr3", true);
    await el.updateComplete;
    expect(switchedOn(el, "receipt-printers")).toEqual(["pr1", "pr2", "pr3"]);
    await save(el);
    expect(savedLists(api)).toEqual({
      receiptPrinterIds: ["pr2", "pr1", "pr3"],
      paymentSlipPrinterIds: ["pr3"],
    });
  });

  it("keeps an existing switched-off assignment removable and disables its other jobs", async () => {
    const withOld: DeviceProfile = { ...listedProfile, paymentSlipPrinterIds: ["pr4", "pr3"] };
    const { api, el } = await editListed({
      getDeviceProfile: vi.fn().mockResolvedValue(withOld),
    });
    const oldSlip = profilePrinterControl<HTMLInputElement>(el, "payment-slip-printers-pr4")!;
    const oldReceipt = profilePrinterControl<HTMLInputElement>(el, "receipt-printers-pr4")!;
    expect(oldSlip.checked).toBe(true);
    expect(oldSlip.disabled).toBe(false);
    expect(oldSlip.getAttribute("aria-label")).toMatch(/: Old, desactivada$/);
    expect(oldReceipt.checked).toBe(false);
    expect(oldReceipt.disabled).toBe(true);
    expect(profilePrinterControl(el, "payment-slip-printers-default-pr4")).toBeNull();
    await expectSaveQuiet(el);
    rename(el);
    await save(el);
    expect(savedLists(api)).toEqual({
      receiptPrinterIds: ["pr2", "pr1"],
      paymentSlipPrinterIds: ["pr4", "pr3"],
    });
  });

  it("keeps a listed printer the printer list has not delivered, without drawing it", async () => {
    const withUnknown: DeviceProfile = { ...listedProfile, receiptPrinterIds: ["pr-new", "pr2"] };
    const { api, el } = await editListed({
      getDeviceProfile: vi.fn().mockResolvedValue(withUnknown),
    });
    expect(ticks(el, "receipt-printers").map((s) => s.dataset.printerId)).toEqual([
      "pr1",
      "pr2",
      "pr3",
    ]);
    await expectSaveQuiet(el);
    rename(el);
    await save(el);
    expect(savedLists(api)).toEqual({
      receiptPrinterIds: ["pr-new", "pr2"],
      paymentSlipPrinterIds: ["pr3"],
    });
  });

  it("keeps the saved preference order when a printer is unticked and reticked around an undelivered printer", async () => {
    const { api, el } = await editListed({
      getDeviceProfile: vi.fn().mockResolvedValue({
        ...listedProfile,
        receiptPrinterIds: ["pr2", "pr-new", "pr1"],
      }),
    });
    toggle(el, "receipt-printers-pr2", false);
    await flush(el);
    toggle(el, "receipt-printers-pr2", true);
    await flush(el);
    await expectSaveQuiet(el);
    rename(el);
    await save(el);
    expect(savedLists(api)).toEqual({
      receiptPrinterIds: ["pr2", "pr-new", "pr1"],
      paymentSlipPrinterIds: ["pr3"],
    });
  });

  it("says there are no printers yet as the shared empty sentence when the venue has none", async () => {
    const api = stubApi();
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    await vi.waitFor(() => expect(profileNoPrinters(el)).toBeInstanceOf(HTMLElement));
    expect(profileNoPrinters(el)!.textContent!.trim()).toBe(t("printers.no_printers"));
    expect(profilePrinterTable(el)!.shadowRoot!.querySelector("table")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=printer-jobs-hint]")).toBeNull();
  });

  it("creates a new profile with the lists chosen in its editor", async () => {
    const api = stubApi({ listPrinters: vi.fn().mockResolvedValue(venuePrinters) });
    const el = await mount(api);
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "Register");
    toggle(el, "receipt-printers-pr2", true);
    toggle(el, "payment-slip-printers-pr1", true);
    await el.updateComplete;
    await save(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Register",

      counterProfileFlags,
      "pos",
      null,
      { receiptPrinterIds: ["pr2"], paymentSlipPrinterIds: ["pr1"] },
      { ...ORDERING, receiptPrinterDefaultId: "pr2", paymentSlipPrinterDefaultId: "pr1" },
    );
  });

  it("copies a profile's printer lists when it is duplicated", async () => {
    const { api, el } = await editListed();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![5]).toEqual({
      receiptPrinterIds: ["pr2", "pr1"],
      paymentSlipPrinterIds: ["pr3"],
    });
  });

  it("starts the next profile opened from its own lists, not the last one's", async () => {
    const { el } = await editListed();
    toggle(el, "receipt-printers-pr3", true);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    await openNewProfile(el);
    await el.updateComplete;
    expect(switchedOn(el, "receipt-printers")).toEqual([]);
    expect(switchedOn(el, "payment-slip-printers")).toEqual([]);
  });
});

describe("device-profiles-screen kitchen screens", () => {
  const station = (id: string, name: string, active = true): Station => ({
    id,
    name,
    isDefault: false,
    active,
    showsRestOfOrder: false,
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
  });
  const venueStations = [
    station("s1", "Grill"),
    station("s2", "Cold"),
    station("s3", "Pastry"),
    station("s-off", "Old grill", false),
  ];
  const kitchen = profiles[1]!;
  const till: DeviceProfile = { ...profiles[0]!, capabilities: ["show-station", "show-expo"] };
  /** A station screen on two stations, one switched off since, and a pass monitor on every
   * station but two zones, one switched off since. */
  const stored: ProfileKitchenScreens = {
    station: { stationIds: ["s1", "s-off"], zoneIds: null },
  };
  const monitorStored: ProfileKitchenScreens = {
    pass_monitor: { stationIds: null, zoneIds: ["z2", "z4"] },
  };

  const storedTill = {
    ...till,
    capabilities: ["close-deferred", "act-as-kds", "take-orders", "run-the-pass"],
  };

  it("finds a stored till by a current action but not the retired display label", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const el = await mount(stubApi({ listDeviceProfiles: async () => [storedTill] }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const search = table
      .querySelector('wt-input[slot="toolbar-search"]')!
      .shadowRoot!.querySelector("input")!;
    const row = () => table.shadowRoot!.querySelector('[data-row-key="p1"]');
    await userEvent.fill(search, "Takes orders");
    await flush(el);
    expect(row()).not.toBeNull();
    await userEvent.fill(search, "Act as prep station display");
    await flush(el);
    expect(row()).toBeNull();
  });

  it("saves a stored till without the retired display flag", async () => {
    const { api, el } = await edit(storedTill, {});
    rename(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([
      "take-orders",
      "run-the-pass",
      "close-deferred",
    ]);
  });

  it("duplicates a stored till in source order without the retired display flag", async () => {
    const source = structuredClone(storedTill);
    const api = stubApi({ listDeviceProfiles: async () => [source] });
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![2]).toEqual([
      "close-deferred",
      "take-orders",
      "run-the-pass",
    ]);
    expect(source).toEqual(storedTill);
  });

  async function edit(
    profile: DeviceProfile,
    screens: ProfileKitchenScreens,
    overrides: Partial<DashboardApi> = {},
  ) {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValue([profiles[0], kitchen]),
      getDeviceProfile: vi.fn().mockResolvedValue(profile),
      listStations: vi.fn().mockResolvedValue(venueStations),
      listProfileKitchenScreens: vi.fn().mockResolvedValue([{ profileId: profile.id, screens }]),
      ...overrides,
    });
    const el = await mount(api);
    await profileAction(el, `edit-${profile.id}`);
    await flush(el);
    return { api, el };
  }

  type Switch = HTMLElement & { checked: boolean; label: string };
  const sw = (el: DeviceProfilesScreen, testId: string) =>
    el.shadowRoot!.querySelector<Switch>(`[data-test="${testId}"]`);
  const shown = (el: DeviceProfilesScreen, group: string) => [
    ...[...el.shadowRoot!.querySelectorAll<Switch>(`[data-test="${group}"] wt-switch`)].map((s) => [
      s.label,
      s.checked,
    ]),
  ];
  const text = (el: DeviceProfilesScreen, testId: string) =>
    el
      .shadowRoot!.querySelector(`[data-test="${testId}"]`)
      ?.textContent?.replace(/\s+/g, " ")
      .trim() ?? null;

  async function save(el: DeviceProfilesScreen) {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
  }

  const openings = (el: DeviceProfilesScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[data-test=profile-starting-screen]",
    )!;
  it.each([
    ["station", "show-station"],
    ["pass", "show-expo"],
    ["pass_monitor", "show-expo"],
  ] as const)(
    "sets the %s scope, navigation flag and opening choice together",
    async (kind, flag) => {
      const { api, el } = await edit({ ...till, capabilities: ["show-schedule"] }, {});
      profileKitchenChoice(el, kind)!.click();
      await flush(el);
      expect(openings(el).options.map((option) => option.value)).toEqual([
        "",
        flag,
        "show-schedule",
      ]);
      expect(openings(el).options.find((option) => option.value === flag)?.label).toBe(
        t(`device_profiles.kitchen_screen.${kind}`),
      );
      await chooseOption(openings(el), flag);
      await flush(el);
      await save(el);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([flag, "show-schedule"]);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
        kitchenScreens: { [kind]: { stationIds: null, zoneIds: null } },
        startingScreen: flag,
      });
    },
  );

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])(
    "preserves Pass actions while choosing a screen (saved %s, edited %s) and clears the opening on None",
    async (enabled, edited) => {
      const { api, el } = await edit(
        {
          ...till,
          capabilities: enabled ? ["show-expo", "run-the-pass"] : ["show-expo"],
          startingScreen: "show-expo",
        },
        {
          pass: { stationIds: null, zoneIds: null },
        },
      );
      expect(sw(el, "cap-run-the-pass")?.checked).toBe(enabled);
      expect([text(el, "stored-pass-actions"), openings(el).hint]).toEqual([null, ""]);
      if (edited) toggle(el, "cap-run-the-pass", !enabled);
      profileKitchenChoice(el, "station")!.click();
      await flush(el);
      profileKitchenChoice(el, "pass")!.click();
      await flush(el);
      expect(sw(el, "cap-run-the-pass")?.checked).toBe(edited ? !enabled : enabled);
      profileKitchenChoice(el, "")!.click();
      await flush(el);
      expect(openings(el).options.map((option) => option.value)).toEqual([""]);
      await save(el);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([]);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
        kitchenScreens: {},
        startingScreen: null,
      });
    },
  );

  it.each([false, true])(
    "treats a till with flags and no scope as None and only clears them on an explicit choice (%s)",
    async (activateNone) => {
      const { api, el } = await edit(
        {
          ...till,
          capabilities: ["show-station", "show-expo", "run-the-pass", "take-orders"],
          startingScreen: "show-expo",
        },
        {},
      );
      expect(openings(el).options.map((option) => option.value)).toEqual([""]);
      expect(profileKitchenChoice(el, "")?.getAttribute("aria-checked")).toBe("true");
      expect.soft(text(el, "stored-pass-actions") ?? "").toMatch(/pase|Pass/);
      expect.soft(openings(el).hint).toMatch(/no está disponible|unavailable/);
      if (activateNone) profileKitchenChoice(el, "")!.click();
      else rename(el);
      await flush(el);
      if (activateNone)
        expect([text(el, "stored-pass-actions"), openings(el).hint]).toEqual([null, ""]);
      await save(el);
      const call = vi.mocked(api.updateDeviceProfile).mock.calls[0]!;
      expect(call[2]).toEqual(
        activateNone
          ? ["take-orders"]
          : ["show-station", "show-expo", "take-orders", "run-the-pass"],
      );
      if (activateNone) expect(call[6]).toEqual({ startingScreen: null });
      else expect(call).toHaveLength(6);
    },
  );

  it("can turn off stored Pass actions without changing the till's Station board", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const { api, el } = await edit(
      { ...till, capabilities: ["show-station", "prepare-orders", "run-the-pass"] },
      { station: { stationIds: ["s1"], zoneIds: null } },
    );
    await selectProfileTab(el, "capabilities");
    const passActions = sw(el, "cap-run-the-pass");
    expect(passActions?.label).toBe("Marks orders ready, and fires courses that wait for the pass");
    expect(passActions?.checked).toBe(true);
    passActions!.shadowRoot!.querySelector("input")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(passActions);
    await userEvent.keyboard(" ");
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(profileKitchenBar(el));
    expect(profileKitchenBar(el)!.shadowRoot!.activeElement).toBe(
      profileKitchenChoice(el, "station"),
    );
    expect(text(el, "stored-pass-actions")).toBeNull();
    expect(profileKitchenChoice(el, "station")?.getAttribute("aria-checked")).toBe("true");
    await save(el);
    const call = vi.mocked(api.updateDeviceProfile).mock.calls[0]!;
    expect(call[2]).toEqual(["show-station", "prepare-orders"]);
    expect(call).toHaveLength(6);
  });

  it.each([kitchen, till])(
    "selects one screen on a $formFactor profile and replaces the previous kind",
    async (profile) => {
      const { api, el } = await edit(profile, {
        station: { stationIds: ["s1"], zoneIds: null },
      });
      const bar = profileKitchenBar(el);
      expect(bar).not.toBeNull();
      expect(bar!.hasAttribute("scroll-overflow")).toBe(profile.formFactor === "pos");
      const hint = bar!.shadowRoot!.querySelector(".hint");
      if (profile.formFactor === "kds") expect(hint).toBeNull();
      else expect(hint?.textContent).toBe(t("device_profiles.till.kitchen_hint.station"));
      expect(sw(el, "profile-station-screen-every-station")?.checked).toBe(false);
      expect(sw(el, "profile-pass-screen-every-station")).toBeNull();
      const pass = bar!.shadowRoot!.querySelector<HTMLButtonElement>('button[value="pass"]')!;
      expect(pass.getAttribute("aria-checked")).toBe("false");
      pass.click();
      await flush(el);
      expect(pass.getAttribute("aria-checked")).toBe("true");
      expect(bar!.shadowRoot!.querySelector(".hint")).toBeNull();
      expect(sw(el, "profile-station-screen-every-station")).toBeNull();
      expect(sw(el, "profile-pass-screen-every-station")!.checked).toBe(true);
      await save(el);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
        kitchenScreens: { pass: { stationIds: null, zoneIds: null } },
      });
    },
  );

  it("renames an unconfigured kitchen profile without choosing a board", async () => {
    const { api, el } = await edit(
      {
        ...kitchen,
        capabilities: ["open-cash-drawer", "take-orders", "prepare-orders"],
      },
      {},
    );
    expect(profileKitchenChoice(el, "")).toBeNull();
    expect(profileKitchenChoice(el, "station")?.getAttribute("aria-checked")).toBe("false");
    expect(profileKitchenChoice(el, "pass")?.getAttribute("aria-checked")).toBe("false");
    expect(profileKitchenChoice(el, "pass_monitor")?.getAttribute("aria-checked")).toBe("false");
    expect(profileKitchenBar(el)!.shadowRoot!.querySelector(".hint")).toBeNull();
    expect(sw(el, "profile-station-screen-every-station")).toBeNull();
    rename(el);
    await save(el);
    const call = vi.mocked(api.updateDeviceProfile).mock.calls[0]!;
    expect(call).toHaveLength(6);
    expect(call[2]).toEqual(["take-orders", "prepare-orders"]);
  });

  it("shows the chosen screen's live stations without deleted choices", async () => {
    const { el } = await edit(kitchen, stored);
    expect(shown(el, "profile-station-screen-stations")).toEqual([
      [t("device_profiles.every_station"), false],
      ["Grill", true],
      ["Cold", false],
      ["Pastry", false],
    ]);
    expect(sw(el, "profile-station-screen-every-zone")).toBeNull();
    expect(sw(el, "profile-pass-screen-every-station")).toBeNull();
    expect(sw(el, "profile-pass-monitor-every-station")).toBeNull();
  });

  it("leaves a till with no configured screen unconfigured", async () => {
    const { el } = await edit(till, {});
    expect(shown(el, "profile-station-screen-stations")).toEqual([]);
    expect(shown(el, "profile-pass-screen-stations")).toEqual([]);
    expect(sw(el, "profile-pass-monitor-every-station")).toBeNull();
  });

  it("draws the display policy only for the selected Pass kind, defaulting to shown", async () => {
    const { el } = await edit(kitchen, {});
    for (const [kind, slug] of [
      ["pass", "pass-screen"],
      ["pass_monitor", "pass-monitor"],
    ]) {
      profileKitchenChoice(el, kind!)!.click();
      await flush(el);
      const control = sw(el, `profile-${slug}-other-stations`)!;
      expect(control.label).toBe(t("device_profiles.show_other_stations"));
      expect(control.checked).toBe(true);
      expect(control.getAttribute("name")).toBe("showNonPassStations");
    }
    profileKitchenChoice(el, "station")!.click();
    await flush(el);
    expect(sw(el, "profile-pass-screen-other-stations")).toBeNull();
    expect(sw(el, "profile-pass-monitor-other-stations")).toBeNull();
  });

  it.each([false, true])(
    "saves the Pass actions together from an initial state of %s",
    async (on) => {
      setLocale("en-GB");
      const { api, el } = await edit(
        {
          ...kitchen,
          capabilities: [
            "take-orders",
            "prepare-orders",
            "hand-over-orders",
            ...(on ? ["run-the-pass"] : []),
          ],
        },
        { pass: { stationIds: null, zoneIds: null } },
      );
      expect(shown(el, "profile-actions")).toEqual([
        ["Marks orders ready, and fires courses that wait for the pass", on],
      ]);
      toggle(el, "cap-run-the-pass", !on);
      await flush(el);
      await save(el);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([
        "take-orders",
        "prepare-orders",
        "hand-over-orders",
        ...(!on ? ["run-the-pass"] : []),
      ]);
    },
  );

  it("re-enabling Pass actions after switching off Station ready restores the Ready permission", async () => {
    const { api, el } = await edit(
      {
        ...kitchen,
        capabilities: ["run-the-pass", "take-orders", "prepare-orders", "hand-over-orders"],
      },
      monitorStored,
    );
    expect(shown(el, "profile-actions")).toEqual([]);
    profileKitchenChoice(el, "station")!.click();
    await flush(el);
    expect(sw(el, "cap-prepare-orders")?.checked).toBe(true);
    toggle(el, "cap-prepare-orders", false);
    await flush(el);
    profileKitchenChoice(el, "pass")!.click();
    await flush(el);
    expect(sw(el, "cap-run-the-pass")?.checked).toBe(false);
    toggle(el, "cap-run-the-pass", true);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([
      "take-orders",
      "prepare-orders",
      "hand-over-orders",
      "run-the-pass",
    ]);
  });

  it("shows a stored Hide as off, and sends the switch back on inside that kind's entry", async () => {
    const { api, el } = await edit(kitchen, {
      pass_monitor: { stationIds: null, zoneIds: ["z2", "z4"], showNonPassStations: false },
    });
    expect(sw(el, "profile-pass-monitor-other-stations")!.checked).toBe(false);
    toggle(el, "profile-pass-monitor-other-stations", true);
    await flush(el);
    expect(sw(el, "profile-pass-monitor-other-stations")!.checked).toBe(true);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: {
        pass_monitor: { stationIds: null, zoneIds: ["z2", "z4"], showNonPassStations: true },
      },
    });
  });

  it("draws the switch under a till's Pass list and sends it switched off", async () => {
    const { api, el } = await edit(till, { pass: { stationIds: null, zoneIds: null } });
    toggle(el, "profile-pass-screen-other-stations", false);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: {
        pass: { stationIds: null, zoneIds: null, showNonPassStations: false },
      },
    });
  });

  it("shows a refusal of the kitchen screens' request as the form's request line, not beside the switch", async () => {
    const { el } = await edit(kitchen, monitorStored, {
      updateDeviceProfile: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "kitchenScreens" },
      }),
    });
    toggle(el, "profile-pass-monitor-other-stations", false);
    await flush(el);
    await save(el);
    expect(profileKitchenBar(el)!.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
    expect(inScreenOrRow(el, ".form-message")?.textContent?.trim()).toBe(
      codeMessage("management.request_invalid"),
    );
  });

  it.each([
    ["en", "Show other stations' dishes on the pass"],
    ["es", "Mostrar en el pase los platos de otras estaciones"],
  ] as const)("labels the switch in %s", async (locale, label) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await edit(kitchen, monitorStored);
      expect(sw(el, "profile-pass-monitor-other-stations")!.label).toBe(label);
    } finally {
      setLocale(previous);
    }
  });

  it("keeps an unconfigured screen empty when another capability changes", async () => {
    const { el } = await edit({ ...till, capabilities: [] }, {});
    toggle(el, "cap-take-orders", true);
    await flush(el);
    expect(sw(el, "profile-station-screen-every-station")).toBeNull();
    expect(sw(el, "profile-pass-screen-every-station")).toBeNull();
    expect(profileKitchenChoice(el, "")?.getAttribute("aria-checked")).toBe("true");
  });

  it("saves a till's pass monitor on one zone", async () => {
    const { api, el } = await edit(till, {});
    profileKitchenChoice(el, "pass_monitor")!.click();
    await flush(el);
    expect(shown(el, "profile-pass-monitor-zones")).toEqual([
      [t("device_profiles.every_zone_venue"), true],
    ]);
    toggle(el, "profile-pass-monitor-every-zone", false);
    await flush(el);
    expect(shown(el, "profile-pass-monitor-zones")).toEqual([
      [t("device_profiles.every_zone_venue"), false],
      ["Dining room", true],
      ["Terrace", true],
    ]);
    toggle(el, "profile-pass-monitor-zone-z1", false);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: { pass_monitor: { stationIds: null, zoneIds: ["z2"] } },
    });
  });

  it("saves a kitchen display's changed lists whole, excluding deleted stations and keeping disabled zones", async () => {
    const { api, el } = await edit(kitchen, stored);
    toggle(el, "profile-station-screen-station-s2", true);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: {
        station: { stationIds: ["s1", "s2"], zoneIds: null },
      },
    });
  });

  it("switching Every zone and Every station back on sends every one again", async () => {
    const { api, el } = await edit(kitchen, {
      pass_monitor: { stationIds: ["s1"], zoneIds: ["z2", "z4"] },
    });
    toggle(el, "profile-pass-monitor-every-zone", true);
    toggle(el, "profile-pass-monitor-every-station", true);
    await flush(el);
    expect(sw(el, "profile-pass-monitor-zone-z2")).toBeNull();
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: {
        pass_monitor: { stationIds: null, zoneIds: null },
      },
    });
  });

  it("sends no kitchen screens when they are unchanged", async () => {
    const { api, el } = await edit(kitchen, stored);
    rename(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]).toHaveLength(6);
  });

  it("opened before the kitchen screens' first live read arrives, still saves from what the profile stores", async () => {
    const { api, el } = await edit(kitchen, stored, {
      listProfileKitchenScreens: vi
        .fn()
        .mockReturnValueOnce(new Promise(() => {}))
        .mockResolvedValue([{ profileId: "p2", screens: stored }]),
    });
    toggle(el, "profile-station-screen-station-s2", true);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toEqual({
      kitchenScreens: {
        station: { stationIds: ["s1", "s2"], zoneIds: null },
      },
    });
  });

  it("creates a kitchen display with the stations chosen", async () => {
    const api = stubApi({ listStations: vi.fn().mockResolvedValue(venueStations) });
    const el = await mount(api);
    await openNewProfile(el, "station");
    await flush(el);
    change(el, "profile-name", "Kitchen 2");
    await flush(el);
    toggle(el, "profile-station-screen-every-station", false);
    await flush(el);
    toggle(el, "profile-station-screen-station-s2", false);
    toggle(el, "profile-station-screen-station-s3", false);
    await flush(el);
    await save(el);
    const [, flags, kind, timeout, , extras] = vi.mocked(api.createDeviceProfile).mock.calls[0]!;
    expect(flags).toEqual(["take-orders", "prepare-orders", "hand-over-orders"]);
    expect([kind, timeout]).toEqual(["kds", null]);
    expect(extras).toEqual({
      kitchenScreens: { station: { stationIds: ["s1"], zoneIds: null } },
    });
  });

  it.each(["pos", "kds"] as const)(
    "focuses a %s profile's refused station-screen choice in its own tab",
    async (formFactor) => {
      const profile =
        formFactor === "pos" ? { ...profiles[0]!, capabilities: ["show-station"] } : kitchen;
      const { el } = await edit(profile, stored, {
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.access_invalid",
          params: { field: "kitchenScreens", reason: "not_for_screen" },
        }),
      });
      rename(el);
      await save(el);
      const tab = formFactor === "pos" ? "capabilities" : "kitchen";
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe(tab));
      const bar = profileKitchenBar(el)!;
      expect(el.shadowRoot!.activeElement).toBe(bar);
      expect(bar.shadowRoot!.activeElement).toBe(profileKitchenChoice(el, "station"));
      const group = bar.shadowRoot!.querySelector('[role="radiogroup"]')!;
      const error = bar.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
      expect(group.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
      expect(error.textContent).toBe(codeMessage("device_profile.access_invalid"));
    },
  );

  it.each([
    ["Station", stored],
    ["Pass display", monitorStored],
  ] as const)(
    "shows an actions refusal where it can be addressed on %s",
    async (board, screens) => {
      const { el } = await edit(kitchen, screens, {
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.invalid",
          params: { reason: "shared_display_action" },
        }),
      });
      await selectProfileTab(el, "general");
      rename(el);
      await save(el);
      if (board === "Pass display") {
        expect(inScreenOrRow(el, ".form-message")?.textContent?.trim()).toBe(
          codeMessage("device_profile.invalid"),
        );
        return;
      }
      expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("kitchen");
      expect(text(el, "profile-actions-error")).toBe(
        "Esta pantalla de cocina tiene una acción no permitida.",
      );
      expect(el.shadowRoot!.activeElement).toBe(sw(el, "cap-prepare-orders"));
      profileKitchenChoice(el, "pass")!.click();
      await flush(el);
      expect(text(el, "profile-actions-error")).toBeNull();
    },
  );

  it.each([
    ["passMonitorZones", "empty", "profile-pass-monitor-zones", "device_profiles.err_list_empty"],
    ["stationScreenStations", "not_found", "profile-station-screen-stations", null],
    ["kitchenScreens", "not_for_screen", "profile-kitchen-choice", null],
  ] as const)(
    "puts a %s refusal (%s) under its own list",
    async (field, reason, group, sentence) => {
      const { el } = await edit(
        kitchen,
        field === "passMonitorZones"
          ? { pass_monitor: { stationIds: null, zoneIds: ["z2"] } }
          : stored,
        {
          updateDeviceProfile: vi.fn().mockRejectedValue({
            code: "device_profile.access_invalid",
            params: { field, reason },
          }),
        },
      );
      rename(el);
      await flush(el);
      await save(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("kitchen"),
      );
      expect(
        el.shadowRoot!.querySelector("wt-tabs")!.items.find((item) => item.key === "kitchen")!
          .marked,
      ).toBe("1 campo no es válido.");
      const refusal =
        field === "kitchenScreens"
          ? profileKitchenBar(el)?.shadowRoot?.querySelector("[data-error]")?.textContent
          : text(el, `${group}-error`);
      expect(refusal).toBe(
        sentence === null ? codeMessage("device_profile.access_invalid") : t(sentence),
      );
      expect(inScreenOrRow(el, ".form-message")?.textContent?.trim()).toBe("1 campo no es válido.");
    },
  );

  it("permanent delete keeps station choices within a phone profile editor with long names", async () => {
    await page.viewport(390, 900);
    try {
      const { el } = await edit(
        kitchen,
        { station: { stationIds: [], zoneIds: null } },
        {
          listStations: vi
            .fn()
            .mockResolvedValue([
              station("s1", "Covered terrace preparation station for the dining room and kitchen"),
            ]),
        },
      );
      const lists = el.shadowRoot!.querySelector<HTMLElement>(
        '[data-test="profile-station-screen-lists"]',
      )!;
      await new Promise(requestAnimationFrame);
      expect(lists.getBoundingClientRect().right).toBeLessThanOrEqual(
        el.getBoundingClientRect().right,
      );
      expect(lists.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        el.getBoundingClientRect().left,
      );
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each([
    ["en", "No stations selected. Choose stations or Every."],
    ["es", "No hay estaciones elegidas. Elige estaciones o Todas."],
  ] as const)(
    "permanent delete explains an empty explicit bound briefly in %s",
    async (locale, message) => {
      const before = currentLocale();
      try {
        setLocale(locale);
        const { el } = await edit(kitchen, { station: { stationIds: [], zoneIds: null } });
        expect(
          el
            .shadowRoot!.querySelector('[data-test="empty-station-selection"]')!
            .textContent?.trim(),
        ).toBe(message);
      } finally {
        setLocale(before);
      }
    },
  );

  it("permanent delete displays an explicit empty profile bound and preserves it on an unrelated save", async () => {
    const { api, el } = await edit(kitchen, { station: { stationIds: [], zoneIds: null } });
    const every = sw(el, "profile-station-screen-every-station")!;
    expect(every.shadowRoot!.querySelector<HTMLInputElement>("input")!.checked).toBe(false);
    expect(el.shadowRoot!.querySelector('[data-test="empty-station-selection"]')).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector('[data-test="empty-station-selection"]')!.textContent?.trim(),
    ).toBe(t("devices.empty_station_selection"));
    rename(el);
    await save(el);
    await flush(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]).toEqual([
      "p2",
      "Renamed",

      [],
      "kds",
      null,
      { receiptPrinterIds: [], paymentSlipPrinterIds: [] },
    ]);
  });

  it("duplicates without sending kitchen screens, which the server copies from the stored ones", async () => {
    const { api, el } = await edit(till, {
      pass_monitor: { stationIds: ["s2"], zoneIds: ["z1", "z4"] },
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    await flush(el);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6] ?? {}).not.toHaveProperty(
      "kitchenScreens",
    );
  });

  it.each([
    ["a till", till],
    ["a kitchen display", kitchen],
  ])(
    "offers no pass zone controls on %s while the zones cannot be read, and a rename leaves them",
    async (_case, profile) => {
      const { api, el } = await edit(
        profile,
        { pass: { stationIds: null, zoneIds: ["z1", "z4"] } },
        { getProfileScopeChoices: vi.fn().mockRejectedValue({ code: "connection.failed" }) },
      );
      expect(sw(el, "profile-pass-screen-every-station")).not.toBeNull();
      expect(sw(el, "profile-pass-screen-every-zone")).toBeNull();
      rename(el);
      await save(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6] ?? {}).not.toHaveProperty(
        "kitchenScreens",
      );
    },
  );

  it("offers no pass zone controls while the zones have not answered yet", async () => {
    let arrive!: (choices: ProfileScopeChoices) => void;
    const { el } = await edit(
      kitchen,
      { pass: { stationIds: null, zoneIds: ["z1", "z4"] } },
      {
        getProfileScopeChoices: vi.fn(
          () => new Promise<ProfileScopeChoices>((resolve) => (arrive = resolve)),
        ),
      },
    );
    expect(sw(el, "profile-pass-screen-every-station")).not.toBeNull();
    expect(sw(el, "profile-pass-screen-every-zone")).toBeNull();
    arrive(scopeChoices);
    await flush(el);
    expect(sw(el, "profile-pass-screen-every-zone")!.checked).toBe(false);
    expect(sw(el, "profile-pass-screen-zone-z1")!.checked).toBe(true);
  });

  it("says a refusal of the unread zone list in the form's message, not under a list it does not draw", async () => {
    const { api, el } = await edit(
      kitchen,
      { pass: { stationIds: ["s1"], zoneIds: ["z2", "z4"] } },
      {
        getProfileScopeChoices: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.access_invalid",
          params: { field: "passScreenZones", reason: "not_found" },
        }),
      },
    );
    toggle(el, "profile-pass-screen-station-s2", true);
    await flush(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
    expect(sw(el, "profile-pass-screen-every-zone")).toBeNull();
    expect(text(el, "profile-pass-screen-zones-error")).toBeNull();
    expect(inScreenOrRow(el, ".form-message")?.textContent?.trim()).toBe(
      codeMessage("device_profile.access_invalid"),
    );
  });
});

describe("device-profiles-screen where a profile serves and who signs in (W97)", () => {
  type Field = HTMLElement & {
    label: string;
    value: string;
    error: string;
    required: boolean;
    checked: boolean;
  };
  const q = (el: DeviceProfilesScreen, testId: string) =>
    el.shadowRoot!.querySelector<Field>(`[data-test="${testId}"]`);
  const text = (el: DeviceProfilesScreen, testId: string) =>
    q(el, testId)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
  const bottom = (el: DeviceProfilesScreen) =>
    inScreenOrRow(el, ".form-message")?.textContent?.trim() ?? null;
  const saveButton = (el: DeviceProfilesScreen) => q(el, "profile-save")!;
  const options = (el: DeviceProfilesScreen, testId: string) =>
    (q(el, testId) as unknown as Combobox).options.map((o) => o.value);

  async function save(el: DeviceProfilesScreen) {
    saveButton(el).click();
    await flush(el);
  }

  async function openCreate(api = stubApi()) {
    const el = await mount(api);
    await openNewProfile(el);
    await flush(el);
    change(el, "profile-name", "Patio");
    await el.updateComplete;
    return el;
  }

  async function openEdit(profile: DeviceProfile, overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValue([profile, profiles[1]]),
      getDeviceProfile: vi.fn().mockResolvedValue(profile),
      ...overrides,
    });
    const el = await mount(api);
    await profileAction(el, `edit-${profile.id}`);
    await flush(el);
    return { api, el };
  }

  const extras = (api: DashboardApi) => vi.mocked(api.updateDeviceProfile).mock.calls[0]![6];

  it("keeps a stored zone switched off since when a save changes only the name", async () => {
    const { api, el } = await openEdit({
      ...profiles[0]!,
      allowedZoneIds: ["z1", "z4"],
      startingZoneId: "z1",
    });
    change(el, "profile-name", "Renamed counter");
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
    expect(extras(api)).toBeUndefined();
  });

  it("holds a name and role change until a profile with no active zone has its scope repaired", async () => {
    const { api, el } = await openEdit({
      ...profiles[0]!,
      allowedZoneIds: ["z4"],
      startingZoneId: "z4",
    });
    change(el, "profile-name", "Renamed counter");
    toggle(el, "profile-role-job-waiter", false);
    await save(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "profile-zones-error")).toBeNull();
    expect(q(el, "profile-zones")!.getAttribute("aria-invalid")).toBe("true");
    const heading = q(el, "profile-zones")!.querySelector(".panel-subtitle")!;
    expect(getComputedStyle(heading).color).toBe(
      getComputedStyle(heading.querySelector("[data-required]")!).color,
    );
    expect(q(el, "profile-zones")!.hasAttribute("aria-describedby")).toBe(false);
    expect(q(el, "editor-form")).not.toBeNull();
    toggle(el, "profile-zone-z1", true);
    await flush(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
    expect(extras(api)).toEqual({
      admittedStaffRoleIds: ["job-chef"],
      departmentId: "d1",
      allowedZoneIds: ["z1"],
      startingZoneId: "z1",
    });
    expect(q(el, "editor-form")).toBeNull();
  });

  it("asks for zones once the manager edits where a profile with no zone left serves", async () => {
    const { api, el } = await openEdit({
      ...profiles[0]!,
      allowedZoneIds: ["z4"],
      startingZoneId: "z4",
    });
    toggle(el, "profile-zone-z1", true);
    await flush(el);
    toggle(el, "profile-zone-z1", false);
    await flush(el);
    // Toggling the zone back leaves the draft as opened; the name edit gives Save a change.
    rename(el);
    await save(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "profile-zones-error")).toBeNull();
    expect(q(el, "profile-zones")!.getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps a reopened new profile's departments when the first opening's read arrives late", async () => {
    let arriveLate!: (choices: ProfileScopeChoices) => void;
    const api = stubApi({
      getProfileScopeChoices: vi
        .fn()
        .mockImplementationOnce(
          () => new Promise<ProfileScopeChoices>((resolve) => (arriveLate = resolve)),
        )
        .mockResolvedValueOnce({
          departments: [{ id: "d2", name: "Deli", active: true }],
          zones: [{ id: "dz2", name: "Deli counter", departmentId: "d2", active: true }],
        }),
    });
    const el = await mount(api);
    await openNewProfile(el);
    await flush(el);
    q(el, "profile-cancel")!.click();
    await flush(el);
    await openNewProfile(el);
    await flush(el);
    arriveLate(scopeChoices);
    await flush(el);
    expect(q(el, "profile-department")!.value).toBe("d2");
    expect(options(el, "profile-department")).toEqual(["all", "d2"]);
    expect(options(el, "profile-starting-zone")).toEqual(["dz2"]);
  });

  it("stays on a new profile opened while an edit's reads were still on their way", async () => {
    let arriveLate!: (profile: DeviceProfile) => void;
    const api = stubApi({
      getDeviceProfile: vi.fn(
        () => new Promise<DeviceProfile>((resolve) => (arriveLate = resolve)),
      ),
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    await openNewProfile(el);
    await flush(el);
    change(el, "profile-name", "Patio");
    await flush(el);
    arriveLate(profiles[0]!);
    await flush(el);
    expect(q(el, "editor-form")!.hasAttribute("data-editing-id")).toBe(false);
    expect(q(el, "profile-name")!.value).toBe("Patio");
  });

  it("puts department and job names holding a replacement pattern in as written", async () => {
    const el = await openCreate(
      stubApi({
        getProfileScopeChoices: vi.fn().mockResolvedValue({
          ...scopeChoices,
          departments: [{ id: "d1", name: "Restaurant $&", active: true }],
        }),
        listJobRoles: vi
          .fn()
          .mockResolvedValue([{ id: "job-waiter", name: "Waiter $&", holderIds: [] }]),
      }),
    );
    expect(
      q(el, "profile-department")!
        .shadowRoot!.querySelector("button[role=combobox]")
        ?.textContent?.trim(),
    ).toBe("Restaurant $&");
    expect(q(el, "profile-role-job-waiter")!.label).toBe("Waiter $&");
  });

  it("starts a new profile in the venue's only department, at its first zone, using every zone", async () => {
    const api = stubApi();
    const el = await openCreate(api);
    expect(q(el, "profile-department")!.value).toBe("d1");
    expect(q(el, "profile-department")!.required).toBe(true);
    expect(q(el, "profile-every-zone")!.checked).toBe(true);
    expect(text(el, "profile-zones-hint")).toBeNull();
    expect(q(el, "profile-starting-zone")!.value).toBe("z1");
    expect(q(el, "profile-starting-zone")!.required).toBe(true);
    expect(options(el, "profile-starting-zone")).toEqual(["z1", "z2"]);
    await save(el);
    expect(vi.mocked(api.createDeviceProfile).mock.calls[0]![5]).toEqual(ORDERING);
  });

  const everyDepartment = { departmentId: null, allowedZoneIds: null, startingZoneId: null };

  it.each([
    [ORDERING, "all", everyDepartment],
    [everyDepartment, "d1", ORDERING],
  ] as const)("changes a saved profile from %o to %s", async (before, choice, after) => {
    const { api, el } = await openEdit({ ...profiles[0]!, ...before });
    await chooseOption(q(el, "profile-department")!, choice);
    await flush(el);
    await save(el);
    expect(extras(api)).toEqual(after);
  });

  it("offers Every department first and clears both zone choices when saving it", async () => {
    const api = stubApi();
    const el = await openCreate(api);
    const field = q(el, "profile-department")!;
    expect(options(el, "profile-department")).toEqual(["all", "d1"]);
    await chooseOption(q(el, "profile-starting-zone")!, "z2");
    await chooseOption(field, "all");
    await flush(el);
    expect(q(el, "profile-every-zone")).toBeNull();
    expect(q(el, "profile-starting-zone")).toBeNull();
    await chooseOption(field, "d1");
    await flush(el);
    expect(q(el, "profile-every-zone")!.checked).toBe(true);
    expect(q(el, "profile-starting-zone")!.value).toBe("z1");
    await chooseOption(field, "all");
    await flush(el);
    await save(el);
    expect(vi.mocked(api.createDeviceProfile).mock.calls[0]![5]).toEqual({
      departmentId: null,
      allowedZoneIds: null,
      startingZoneId: null,
    });
  });

  it.each([true, false])(
    "opens Every department on Tables only with an active table zone (%s)",
    async (active) => {
      const { el } = await openEdit(
        { ...profiles[0]!, departmentId: null, allowedZoneIds: null, startingZoneId: null },
        {
          getProfileScopeChoices: async () => ({
            ...scopeChoices,
            zones: [{ ...scopeChoices.zones[0]!, active }, scopeChoices.zones[1]!],
          }),
        },
      );
      expect(q(el, "profile-department")!.value).toBe("all");
      const field = el.shadowRoot!.querySelector<Combobox>("[data-test=profile-starting-screen]")!;
      expect(field.options[0]!.label).toBe(
        t(
          active
            ? "device_profiles.starting_screen_tables"
            : "device_profiles.starting_screen_counter",
        ),
      );
    },
  );

  it("asks for a department when the venue has several, beside the field and at the bottom, and sends nothing until one is chosen", async () => {
    const api = stubApi({
      getProfileScopeChoices: vi.fn().mockResolvedValue({
        departments: [...scopeChoices.departments, { id: "d2", name: "Deli", active: true }],
        zones: [
          ...scopeChoices.zones,
          { id: "z3", name: "Counter", departmentId: "d2", active: true },
        ],
      }),
    });
    const el = await openCreate(api);
    expect(q(el, "profile-department")!.value).toBe("");
    await save(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "profile-department")!.error).toBe(EMPTY_REQUIRED);
    expect(q(el, "profile-starting-zone")).toBeNull();
    expect(bottom(el)).toBe("1 campo no es válido.");
    expect(saveButton(el).hasAttribute("disabled")).toBe(true);
    const field = q(el, "profile-department")!;
    await userEvent.click(field.shadowRoot!.querySelector("button[role=combobox]")!);
    expect(field.shadowRoot!.querySelector('[role="option"]')!.textContent!.trim()).toBe(
      t("device_profiles.every_department"),
    );
    await userEvent.keyboard("{Escape}");
    await chooseOption(q(el, "profile-department")!, "d2");
    await flush(el);
    expect(q(el, "profile-department")!.error).toBe("");
    expect(q(el, "profile-starting-zone")!.value).toBe("z3");
    expect(bottom(el)).toBeNull();
    expect(saveButton(el).hasAttribute("disabled")).toBe(false);
    await save(el);
    expect(vi.mocked(api.createDeviceProfile).mock.calls[0]![5]).toEqual({
      departmentId: "d2",
      allowedZoneIds: null,
      startingZoneId: "z3",
    });
  });

  it("offers some zones from the department's switched-on ones, and the starting zone only among those", async () => {
    const { api, el } = await openEdit(profiles[0]!);
    expect(q(el, "profile-zones")).toBeNull();
    toggle(el, "profile-every-zone", false);
    await flush(el);
    const zoneSwitches = [...q(el, "profile-zones")!.querySelectorAll<Field>("wt-switch")];
    expect(zoneSwitches.map((s) => s.dataset.test)).toEqual(["profile-zone-z1", "profile-zone-z2"]);
    expect(zoneSwitches.every((s) => s.checked)).toBe(true);
    toggle(el, "profile-zone-z1", false);
    await flush(el);
    expect(options(el, "profile-starting-zone")).toEqual(["z2"]);
    expect(q(el, "profile-starting-zone")!.value).toBe("z2");
    await save(el);
    expect(extras(api)).toEqual({
      departmentId: "d1",
      allowedZoneIds: ["z2"],
      startingZoneId: "z2",
    });
  });

  it("refuses some zones with none chosen, beside the zones", async () => {
    const { api, el } = await openEdit(profiles[0]!);
    toggle(el, "profile-every-zone", false);
    await flush(el);
    toggle(el, "profile-zone-z1", false);
    toggle(el, "profile-zone-z2", false);
    await flush(el);
    await save(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "profile-zones-error")).toBeNull();
    expect(q(el, "profile-zones")!.getAttribute("aria-invalid")).toBe("true");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "profile-zone-z1"));
    expect(q(el, "profile-starting-zone")!.error).toBe(EMPTY_REQUIRED);
    expect(bottom(el)).toBe("2 campos no son válidos.");
  });

  it("says a chosen department has no zones and where to add one, and asks for no starting zone", async () => {
    const api = stubApi({
      getProfileScopeChoices: vi.fn().mockResolvedValue({
        departments: [...scopeChoices.departments, { id: "d2", name: "Deli", active: true }],
        zones: scopeChoices.zones,
      }),
    });
    const el = await openCreate(api);
    await chooseOption(q(el, "profile-department")!, "d2");
    await flush(el);
    expect(q(el, "profile-every-zone")!.checked).toBe(true);
    await save(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    expect(getComputedStyle(q(el, "profile-zones-error")!).overflowWrap).toBe("anywhere");
    expect(text(el, "profile-zones-error")).toBe(t("device_profiles.err_department_no_zones"));
    expect(q(el, "profile-starting-zone")!.error).toBe("");
    expect(bottom(el)).toBe("1 campo no es válido.");
  });

  it("offers every zone of the department as the starting zone from the reply the venue sends", async () => {
    const reply = {
      departments: [{ id: "d2", name: "Santet Deli Co", active: true, isDefault: true }],
      zones: ["Counter", "Front Bar", "Main Bar", "Saloon", "Terrace"].map((name, index) => ({
        id: `dz${index}`,
        name,
        departmentId: "d2",
        departmentName: "Santet Deli Co",
        serviceMode: "prepay",
        active: true,
      })),
    };
    const real = new RealDashboardApi(
      "",
      async () =>
        new Response(JSON.stringify(reply), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const api = stubApi({ getProfileScopeChoices: () => real.getProfileScopeChoices() });
    const el = await openCreate(api);
    await vi.waitFor(() => expect(q(el, "profile-every-zone")?.checked).toBe(true));
    expect(options(el, "profile-starting-zone")).toEqual(["dz0", "dz1", "dz2", "dz3", "dz4"]);
    expect(q(el, "profile-starting-zone")!.value).toBe("dz0");
    await save(el);
    expect(vi.mocked(api.createDeviceProfile).mock.calls[0]![5]).toEqual({
      departmentId: "d2",
      allowedZoneIds: null,
      startingZoneId: "dz0",
    });
  });

  it("waits for job choices before creating a profile", async () => {
    let deliver!: (roles: JobRole[]) => void;
    const api = stubApi({
      listJobRoles: vi.fn(
        () =>
          new Promise<JobRole[]>((resolve) => {
            deliver = resolve;
          }),
      ),
    });
    const el = await openCreate(api);
    change(el, "profile-department", "d1");
    await flush(el);
    await save(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    expect(text(el, "admitted-people")).toBeNull();
    deliver([{ id: "job-waiter", name: "Waiter", holderIds: [] }]);
    await flush(el);
    expect(q(el, "profile-role-job-waiter")!.checked).toBe(true);
    await save(el);
    expect(api.createDeviceProfile).toHaveBeenCalledOnce();
  });

  it("shows one tab title and calls the sign-in choices Staff roles", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const { el } = await openEdit(profiles[0]!);
    const root = el.shadowRoot!;
    await selectProfileTab(el, "who");
    expect(root.querySelector("#profile-roles-heading")?.textContent?.trim()).toBe("Staff roles");
    expect(root.querySelector('section[slot="who"] h2')).toBeNull();
    await selectProfileTab(el, "where");
    expect(root.querySelector('section[slot="where"] h2')).toBeNull();
  });

  it("ticks job roles in rota order and shows no people or access levels", async () => {
    const { api, el } = await openEdit(
      { ...profiles[0]!, admittedStaffRoleIds: ["job-waiter"] },
      {
        listJobRoles: vi.fn().mockResolvedValue([
          { id: "job-chef", name: "Chef", colour: "grey", position: 0, holderIds: [] },
          { id: "job-waiter", name: "Waiter", colour: "grey", position: 1, holderIds: [] },
        ]),
      },
    );
    expect(
      [...q(el, "profile-roles")!.querySelectorAll<Field>("wt-switch")].map((s) => s.label),
    ).toEqual(["Chef", "Waiter"]);
    expect(q(el, "profile-role-job-waiter")!.checked).toBe(true);
    expect(q(el, "profile-role-job-chef")!.checked).toBe(false);
    expect(q(el, "profile-people")).toBeNull();
    expect(q(el, "profile-role-admin")).toBeNull();
    toggle(el, "profile-role-job-chef", true);
    await flush(el);
    await save(el);
    expect(extras(api)).toEqual({ admittedStaffRoleIds: ["job-chef", "job-waiter"] });
  });

  it("an empty job selection saves and says nobody can sign in", async () => {
    const { api, el } = await openEdit(
      { ...profiles[0]!, admittedStaffRoleIds: ["job-waiter"] },
      {
        listJobRoles: vi
          .fn()
          .mockResolvedValue([
            { id: "job-waiter", name: "Waiter", colour: "grey", position: 0, holderIds: [] },
          ]),
      },
    );
    toggle(el, "profile-role-job-waiter", false);
    await flush(el);
    expect(text(el, "admitted-people")).toBe(t("device_profiles.admitted_nobody"));
    await save(el);
    expect(extras(api)).toEqual({ admittedStaffRoleIds: [] });
  });

  it("draws till order actions and actions on every screen as separate groups", async () => {
    const { el } = await openEdit({
      ...profiles[0]!,
      capabilities: ["take-orders", "open-cash-drawer", "prepare-orders"],
    });
    const flags = (screen: DeviceProfilesScreen, group: string) =>
      [...q(screen, group)!.querySelectorAll<Field>("wt-switch")].map((s) => s.dataset.test);
    expect(flags(el, "profile-actions")).toEqual([
      "cap-take-orders",
      "cap-take-cash",
      "cap-integrated-card-payment",
      "cap-hand-keyed-card-payment",
      "cap-close-deferred",
      "cap-print-receipt",
      "cap-open-cash-drawer",
    ]);
    expect(flags(el, "profile-all-screens")).toEqual([
      "cap-prepare-orders",
      "cap-hand-over-orders",
    ]);
  });

  it("offers Closes bills as deferred payments as an action, off until switched on, and saves it", async () => {
    const { api, el } = await openEdit({ ...profiles[0]!, capabilities: ["take-orders"] });
    const sw = q(el, "cap-close-deferred") as Field;
    expect(q(el, "profile-actions")!.contains(sw)).toBe(true);
    expect(sw.getAttribute("label")).toBe(t("device_profiles.till.pay_later"));
    expect(sw.checked).toBe(false);
    toggle(el, "cap-close-deferred", true);
    await flush(el);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![2]).toEqual([
      "take-orders",
      "close-deferred",
    ]);
  });

  it("clears a schedule opening when the schedule is switched off", async () => {
    const { api, el } = await openEdit({
      ...profiles[0]!,
      capabilities: ["show-schedule"],
      startingScreen: "show-schedule",
    });
    expect(q(el, "profile-starting-screen")!.value).toBe("show-schedule");
    expect(options(el, "profile-starting-screen")).toEqual(["", "show-schedule"]);
    toggle(el, "cap-show-schedule", false);
    await flush(el);
    expect(q(el, "profile-starting-screen")!.value).toBe("");
    await save(el);
    expect(extras(api)).toEqual({ startingScreen: null });
  });

  it.each([
    ["z1", "Tables"],
    ["z2", "Counter"],
  ])("clears a saved opening screen to the %s profile zone", async (startingZoneId, label) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const { api, el } = await openEdit({
      ...profiles[0]!,
      capabilities: ["show-schedule"],
      startingScreen: "show-schedule",
      startingZoneId,
    });
    const field = el.shadowRoot!.querySelector<Combobox>("[data-test=profile-starting-screen]")!;
    await chooseOption(field, "");
    await flush(el);
    expect(field.shadowRoot!.querySelector("button[role=combobox]")?.textContent?.trim()).toBe(
      label,
    );
    await save(el);
    expect(extras(api)).toEqual({ startingScreen: null });
  });

  it("opens the Kitchen screen tab without the sign-in explanation", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const { el } = await openEdit(profiles[1]!);
    await selectProfileTab(el, "kitchen");
    expect(el.shadowRoot!.textContent).not.toContain("Nobody signs in on a kitchen screen.");
    expect(
      el.shadowRoot!.querySelector("wt-tabs")?.items.find(({ key }) => key === "kitchen")?.label,
    ).toBe("Kitchen screen");
  });

  it.each([
    [
      {
        code: "device_profile.access_invalid",
        params: { field: "departmentId", reason: "not_found" },
      },
      "department",
      "device_profiles.err_department",
    ],
    [
      {
        code: "device_profile.access_invalid",
        params: { field: "allowedZoneIds", reason: "outside_department" },
      },
      "zones",
      "device_profiles.err_zones",
    ],
    [
      {
        code: "device_profile.access_invalid",
        params: { field: "startingZoneId", reason: "unavailable" },
      },
      "starting-zone",
      "device_profiles.err_starting_zone",
    ],
    [
      {
        code: "device_profile.admission_invalid",
        params: { field: "admittedStaffRoleIds", reason: "not_found", staffRoleId: "gone" },
      },
      "roles",
      "device_profiles.err_roles",
    ],
    [
      { code: "device_profile.invalid", params: { reason: "shared_display_action" } },
      "actions",
      "device_profiles.err_shared_display_action",
    ],
    [
      { code: "device_profile.invalid", params: { reason: "bad_starting_screen" } },
      "starting-screen",
      "device_profiles.err_starting_screen",
    ],
  ] as const)(
    "keeps the draft and puts a refusal (%o) under its field",
    async (refusal, field, sentence) => {
      const { el } = await openEdit(profiles[0]!, {
        updateDeviceProfile: vi.fn().mockRejectedValue(refusal),
      });
      change(el, "profile-name", "Draft name");
      await el.updateComplete;
      await save(el);
      const target = q(el, `profile-${field}`);
      const shown =
        target?.tagName === "WT-COMBOBOX" ? target.error : text(el, `profile-${field}-error`);
      expect(shown).toBe(t(sentence));
      expect(bottom(el)).toBe("1 campo no es válido.");
      expect(q(el, "editor-form")).not.toBeNull();
      expect(q(el, "profile-name")!.value).toBe("Draft name");
      expect(saveButton(el).hasAttribute("disabled")).toBe(false);
    },
  );

  it("marks the zones group when the box refuses the selected zones", async () => {
    const { el } = await openEdit(
      { ...profiles[0]!, allowedZoneIds: ["z1"] },
      {
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.access_invalid",
          params: { field: "allowedZoneIds", reason: "outside_department" },
        }),
      },
    );
    rename(el);
    await save(el);
    const zones = q(el, "profile-zones")!;
    expect(zones.getAttribute("aria-invalid")).toBe("true");
    expect(zones.getAttribute("aria-describedby")).toBe("profile-zones-error");
    const heading = zones.querySelector(".panel-subtitle")!;
    expect(getComputedStyle(heading).color).toBe(
      getComputedStyle(heading.querySelector("[data-required]")!).color,
    );
  });

  it("drops a refusal from its field once that field changes", async () => {
    const { el } = await openEdit(profiles[0]!, {
      updateDeviceProfile: vi.fn().mockRejectedValue({
        code: "device_profile.access_invalid",
        params: { field: "startingZoneId", reason: "unavailable" },
      }),
    });
    rename(el);
    await save(el);
    expect(q(el, "profile-starting-zone")!.error).toBe(t("device_profiles.err_starting_zone"));
    await chooseOption(q(el, "profile-starting-zone")!, "z2");
    await flush(el);
    expect(q(el, "profile-starting-zone")!.error).toBe("");
    expect(bottom(el)).toBeNull();
  });

  it("says a refusal that names no field at the bottom", async () => {
    const { el } = await openEdit(profiles[0]!, {
      updateDeviceProfile: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    rename(el);
    await save(el);
    expect(bottom(el)).toBe(codeMessage("connection.failed"));
  });

  it("keeps an open draft through a live refresh, and reloads the list after a save", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    change(el, "profile-name", "Draft name");
    toggle(el, "profile-role-job-waiter", false);
    await flush(el);
    vi.mocked(api.listJobRoles).mockResolvedValue([
      { id: "job-waiter", name: "Waiter", holderIds: [] },
      { id: "job-chef", name: "Chef", holderIds: [] },
      { id: "job-new", name: "Barista", holderIds: [] },
    ]);
    liveData.invalidate([
      { type: "staff_roles", id: "job-new" },
      { type: "device_profiles", id: "p1" },
    ]);
    await vi.waitFor(() => expect(api.listJobRoles).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(q(el, "profile-name")!.value).toBe("Draft name");
    expect(q(el, "profile-role-job-waiter")!.checked).toBe(false);
    expect(q(el, "profile-role-job-new")!.label).toBe("Barista");
    expect(q(el, "profile-role-job-new")!.checked).toBe(false);
    const listReads = vi.mocked(api.listDeviceProfiles).mock.calls.length;
    await save(el);
    expect(q(el, "editor-form")).toBeNull();
    expect(vi.mocked(api.listDeviceProfiles).mock.calls.length).toBe(listReads + 1);
  });

  it("duplicates only the zones still switched on, moving the start onto one of them", async () => {
    const offZone: DeviceProfile = {
      ...profiles[0]!,
      allowedZoneIds: ["z1", "z4"],
      startingZoneId: "z4",
    };
    const api = stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([offZone]) });
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
      departmentId: "d1",
      allowedZoneIds: ["z1"],
      startingZoneId: "z1",
      admittedStaffRoleIds: ["job-waiter", "job-chef"],
    });
  });

  it.each([
    [
      "its department is switched off",
      { ...scopeChoices, departments: [{ id: "d1", name: "Restaurant", active: false }] },
      ["z1"],
    ],
    ["none of its zones is still on", scopeChoices, ["z4"]],
  ] as const)(
    "duplicates no scope when %s, leaving the server to refuse the copy",
    async (_case, choices, zones) => {
      const api = stubApi({
        listDeviceProfiles: vi
          .fn()
          .mockResolvedValue([
            { ...profiles[0]!, allowedZoneIds: [...zones], startingZoneId: zones[0] },
          ]),
        background: stubApi({ getProfileScopeChoices: vi.fn().mockResolvedValue(choices) }),
      });
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      await flush(el);
      expect(api.getProfileScopeChoices).not.toHaveBeenCalled();
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
        admittedStaffRoleIds: ["job-waiter", "job-chef"],
      });
    },
  );

  it("duplicates from the list's own read of the departments and zones", async () => {
    const stored = { ...profiles[0]!, allowedZoneIds: ["z2", "z4"], startingZoneId: "z4" };
    const api = stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([stored]) });
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    expect(api.getProfileScopeChoices).not.toHaveBeenCalled();
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
      departmentId: "d1",
      allowedZoneIds: ["z2"],
      startingZoneId: "z2",
      admittedStaffRoleIds: ["job-waiter", "job-chef"],
    });
  });

  it("reads the departments and zones initially and after live changes while the editor is open", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    expect(api.getProfileScopeChoices).not.toHaveBeenCalled();
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(api.getProfileScopeChoices).toHaveBeenCalledTimes(1);
    liveData.invalidate([
      { type: "departments", id: "d1" },
      { type: "floor_zones", id: "z1" },
    ]);
    await flush(el);
    expect(api.getProfileScopeChoices).toHaveBeenCalledTimes(3);
  });

  it("opens an edit with its stored zones even when the departments arrive after the click", async () => {
    let arrive!: (choices: ProfileScopeChoices) => void;
    const api = stubApi({
      getDeviceProfile: vi
        .fn()
        .mockResolvedValue({ ...profiles[0]!, allowedZoneIds: ["z2"], startingZoneId: "z2" }),
      getProfileScopeChoices: vi.fn(
        () => new Promise<ProfileScopeChoices>((resolve) => (arrive = resolve)),
      ),
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    arrive(scopeChoices);
    await flush(el);
    expect(q(el, "profile-every-zone")!.checked).toBe(false);
    expect(q(el, "profile-zone-z2")!.checked).toBe(true);
    expect(q(el, "profile-zone-z1")!.checked).toBe(false);
    expect(q(el, "profile-starting-zone")!.value).toBe("z2");
  });

  describe("while the departments and zones have not answered yet", () => {
    const stored: DeviceProfile = {
      ...profiles[0]!,
      allowedZoneIds: ["z2", "z4"],
      startingZoneId: "z4",
    };
    const pending = () => {
      let arrive!: (choices: ProfileScopeChoices) => void;
      const read = vi.fn(() => new Promise<ProfileScopeChoices>((resolve) => (arrive = resolve)));
      return { read, arrive: (choices: ProfileScopeChoices) => arrive(choices) };
    };

    it("offers no department or zone controls on Edit until they arrive", async () => {
      const choices = pending();
      const { el } = await openEdit(stored, { getProfileScopeChoices: choices.read });
      expect(q(el, "profile-name")!.value).toBe("Front counter");
      expect(q(el, "profile-department")).toBeNull();
      expect(q(el, "profile-every-zone")).toBeNull();
      expect(q(el, "profile-starting-zone")).toBeNull();
      choices.arrive(scopeChoices);
      await flush(el);
      expect(q(el, "profile-department")!.value).toBe("d1");
      expect(q(el, "profile-zone-z2")!.checked).toBe(true);
      await expectSaveQuiet(el);
    });

    it("closes after a rename's save when the zones settle while the save is on its way", async () => {
      const choices = pending();
      let written!: (profile: DeviceProfile) => void;
      const { api, el } = await openEdit(stored, {
        getProfileScopeChoices: choices.read,
        updateDeviceProfile: vi.fn(
          () => new Promise<DeviceProfile>((resolve) => (written = resolve)),
        ),
      });
      change(el, "profile-name", "Renamed counter");
      saveButton(el).click();
      await flush(el);
      choices.arrive(scopeChoices);
      await flush(el);
      written({ ...stored, name: "Renamed counter" });
      await flush(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
      expect(q(el, "editor-form")).toBeNull();
    });

    it("keeps open, with Save to press, a name typed after Save while the zones settled", async () => {
      const choices = pending();
      let written!: (profile: DeviceProfile) => void;
      const { el } = await openEdit(stored, {
        getProfileScopeChoices: choices.read,
        updateDeviceProfile: vi.fn(
          () => new Promise<DeviceProfile>((resolve) => (written = resolve)),
        ),
      });
      change(el, "profile-name", "Renamed counter");
      saveButton(el).click();
      await flush(el);
      change(el, "profile-name", "Renamed again");
      choices.arrive(scopeChoices);
      await flush(el);
      written({ ...stored, name: "Renamed counter" });
      await flush(el);
      expect(q(el, "editor-form")).not.toBeNull();
      expect(q(el, "profile-name")!.value).toBe("Renamed again");
      expect((saveButton(el) as unknown as { variant: string }).variant).toBe("primary");
    });

    it("duplicates from the list's read once it answers, dropping a zone switched off", async () => {
      let answer!: (choices: ProfileScopeChoices) => void;
      const api = stubApi({
        listDeviceProfiles: vi.fn().mockResolvedValue([stored]),
        background: stubApi({
          getProfileScopeChoices: vi.fn(
            () => new Promise<ProfileScopeChoices>((resolve) => (answer = resolve)),
          ),
        }),
      });
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      await flush(el);
      answer(scopeChoices);
      await flush(el);
      await flush(el);
      expect(api.getProfileScopeChoices).not.toHaveBeenCalled();
      expect(api.copyDeviceProfile).toHaveBeenCalledOnce();
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
        departmentId: "d1",
        allowedZoneIds: ["z2"],
        startingZoneId: "z2",
        admittedStaffRoleIds: ["job-waiter", "job-chef"],
      });
    });

    const pendingList = (listed: DeviceProfile[]) => {
      const answers: ((choices: ProfileScopeChoices) => void)[] = [];
      const api = stubApi({
        listDeviceProfiles: vi.fn().mockResolvedValue(listed),
        background: stubApi({
          getProfileScopeChoices: vi.fn(
            () => new Promise<ProfileScopeChoices>((resolve) => answers.push(resolve)),
          ),
        }),
      });
      return { api, answers };
    };

    it("duplicates Every department without waiting for names", async () => {
      const every = { departmentId: null, allowedZoneIds: null, startingZoneId: null };
      const { api } = pendingList([{ ...stored, ...every }]);
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      await flush(el);
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]?.[6]).toMatchObject(every);
    });

    it("duplicates a kitchen display without waiting for the departments and zones", async () => {
      const { api } = pendingList([profiles[1]!]);
      const el = await mount(api);
      await profileAction(el, "duplicate-p2");
      await flush(el);
      expect(api.copyDeviceProfile).toHaveBeenCalledOnce();
    });

    it("copies nothing when the screen is left while a Duplicate waits for the zones", async () => {
      const { api } = pendingList([stored]);
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      el.remove();
      await new Promise((r) => setTimeout(r, 0));
      expect(api.copyDeviceProfile).not.toHaveBeenCalled();
    });

    it("waits for the newer read when the screen is moved while a Duplicate waits", async () => {
      const { api, answers } = pendingList([stored]);
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      const parent = el.parentElement!;
      el.remove();
      parent.append(el);
      await flush(el);
      expect(api.copyDeviceProfile).not.toHaveBeenCalled();
      answers.at(-1)!(scopeChoices);
      await flush(el);
      await flush(el);
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toMatchObject({
        allowedZoneIds: ["z2"],
        startingZoneId: "z2",
      });
    });
  });

  describe("while the departments and zones cannot be read", () => {
    const outage = { code: "connection.failed" };
    const stored: DeviceProfile = {
      ...profiles[0]!,
      allowedZoneIds: ["z2", "z4"],
      startingZoneId: "z4",
    };
    const editorScopeNotices = (el: DeviceProfilesScreen) =>
      el.shadowRoot!.querySelectorAll("[data-test=editor-form] [data-stage=unreachable]");

    it("opens Edit on the profile and saves another change without sending or checking its scope", async () => {
      const { api, el } = await openEdit(stored, {
        getProfileScopeChoices: vi.fn().mockRejectedValue(outage),
      });
      expect(q(el, "profile-name")!.value).toBe("Front counter");
      expect(editorScopeNotices(el)).toHaveLength(1);
      change(el, "profile-name", "Renamed counter");
      await save(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![1]).toBe("Renamed counter");
      const sent = extras(api) ?? {};
      expect(sent).not.toHaveProperty("departmentId");
      expect(sent).not.toHaveProperty("allowedZoneIds");
      expect(sent).not.toHaveProperty("startingZoneId");
    });

    it("draws the editor's panel as wide as Name", async () => {
      const { el } = await openEdit(stored, {
        getProfileScopeChoices: vi.fn().mockRejectedValue(outage),
      });
      const panel = editorScopeNotices(el)[0]!.getBoundingClientRect();
      const name = q(el, "profile-name")!
        .shadowRoot!.querySelector("[part=field]")!
        .getBoundingClientRect();
      expect(panel.left).toBeCloseTo(name.left, 0);
      expect(panel.right).toBeCloseTo(name.right, 0);
    });

    it("offers no department or zone controls on Add, and says the missing department in the form's message", async () => {
      const api = stubApi({ getProfileScopeChoices: vi.fn().mockRejectedValue(outage) });
      const el = await openCreate(api);
      expect(editorScopeNotices(el)).toHaveLength(1);
      expect(q(el, "profile-department")).toBeNull();
      expect(q(el, "profile-starting-zone")).toBeNull();
      await save(el);
      expect(api.createDeviceProfile).not.toHaveBeenCalled();
      expect(q(el, "profile-department")).toBeNull();
      expect(bottom(el)).toBe(t("device_profiles.err_department_required"));
      expect(el.shadowRoot!.activeElement).toBeNull();
    });

    it("allows renaming Every department without waiting for names", async () => {
      const { api, el } = await openEdit(
        { ...stored, departmentId: null, allowedZoneIds: null, startingZoneId: null },
        { getProfileScopeChoices: vi.fn().mockRejectedValue(outage) },
      );
      expect(q(el, "profile-department")).toBeNull();
      expect(q(el, "profile-every-zone")).toBeNull();
      rename(el);
      await save(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledOnce();
      expect(extras(api) ?? {}).not.toHaveProperty("departmentId");
    });

    it("shows the department and zones once Try again reads them, with nothing unsaved", async () => {
      const { el } = await openEdit(stored, {
        getProfileScopeChoices: vi
          .fn()
          .mockRejectedValueOnce(outage)
          .mockResolvedValue(scopeChoices),
      });
      expect(editorScopeNotices(el)).toHaveLength(1);
      expect(q(el, "profile-department")).toBeNull();
      await userEvent.click(editorScopeNotices(el)[0]!.querySelector("[data-first-read-retry]")!);
      await vi.waitFor(() => expect(editorScopeNotices(el)).toHaveLength(0));
      await flush(el);
      expect(q(el, "profile-department")!.value).toBe("d1");
      expect(q(el, "profile-every-zone")!.checked).toBe(false);
      expect(q(el, "profile-zone-z2")!.checked).toBe(true);
      expect(q(el, "profile-zone-z1")!.checked).toBe(false);
      expect(q(el, "profile-starting-zone")!.value).toBe("z2");
      await expectSaveQuiet(el);
    });

    it("duplicates the stored scope as it is, leaving the kitchen screens to the server's copy", async () => {
      const api = stubApi({
        background: stubApi({ getProfileScopeChoices: vi.fn().mockRejectedValue(outage) }),
        listDeviceProfiles: vi.fn().mockResolvedValue([stored]),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([
          {
            profileId: "p1",
            screens: { pass_monitor: { stationIds: null, zoneIds: ["z1", "z4"] } },
          },
        ]),
      });
      const el = await mount(api);
      await profileAction(el, "duplicate-p1");
      await flush(el);
      expect(api.getProfileScopeChoices).not.toHaveBeenCalled();
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
        departmentId: "d1",
        allowedZoneIds: ["z2", "z4"],
        startingZoneId: "z4",
        admittedStaffRoleIds: ["job-waiter", "job-chef"],
      });
    });
  });

  it("starts a new profile in the only department even when the departments arrive after the click", async () => {
    let arrive!: (choices: ProfileScopeChoices) => void;
    const api = stubApi({
      getProfileScopeChoices: vi.fn(
        () => new Promise<ProfileScopeChoices>((resolve) => (arrive = resolve)),
      ),
    });
    const el = await mount(api);
    await openNewProfile(el);
    await flush(el);
    arrive(scopeChoices);
    await flush(el);
    expect(q(el, "profile-department")!.value).toBe("d1");
    expect(q(el, "profile-starting-zone")!.value).toBe("z1");
  });

  it("explains department and starting zone with a help button, and shows the meaning of each empty choice as chosen", async () => {
    const { el } = await openEdit(profiles[0]!);
    for (const field of ["profile-department", "profile-starting-zone"]) {
      const help = q(el, field)!.querySelector('wt-help-tooltip[slot="help"]');
      expect(help?.getAttribute("aria-label")).toBeTruthy();
      expect(help?.textContent?.trim()).toBeTruthy();
      expect((q(el, field) as unknown as Combobox).placeholder).toBe("");
    }
    for (const field of ["profile-starting-screen"]) {
      const box = q(el, field) as unknown as Combobox & { showEmptyOption: boolean };
      expect(box.showEmptyOption).toBe(true);
      expect(box.placeholder).toBe("");
    }
  });

  it("copies a kitchen-display profile with no job roles and no wait, whatever it stored", async () => {
    const kitchen: DeviceProfile = {
      ...profiles[1]!,
      admittedStaffRoleIds: ["job-chef"],
      inactivityTimeoutSeconds: 1_800,
    };
    const api = stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([kitchen]) });
    const el = await mount(api);
    await profileAction(el, "duplicate-p2");
    await flush(el);
    const call = vi.mocked(api.copyDeviceProfile).mock.calls[0]!;
    expect(call[3]).toBe("kds");
    expect(call[4]).toBeNull();
    expect(call[6]).toBeUndefined();
  });

  it("copies where a profile serves, who signs in and its starting screen when it is duplicated", async () => {
    const narrowed: DeviceProfile = {
      ...profiles[0]!,
      capabilities: ["show-schedule"],
      allowedZoneIds: ["z2"],
      startingZoneId: "z2",
      admittedStaffRoleIds: ["job-chef"],
      startingScreen: "show-schedule",
    };
    const api = stubApi({ listDeviceProfiles: vi.fn().mockResolvedValue([narrowed]) });
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toEqual({
      departmentId: "d1",
      allowedZoneIds: ["z2"],
      startingZoneId: "z2",
      admittedStaffRoleIds: ["job-chef"],
      startingScreen: "show-schedule",
    });
  });
});

describe("device-profiles-screen equipment defaults, drawers and card readers", () => {
  function printer(id: string, name: string, extra: Partial<Printer> = {}): Printer {
    return {
      id,
      name,
      transport: "network_tcp",
      host: "10.0.0.9",
      port: 9100,
      localKey: null,
      pollId: null,
      paperWidth: "80mm",
      resolution: "180dpi",
      hasCashDrawer: false,
      portable: false,
      pickupRoles: ["receipt", "payment_slip"],
      holder: null,
      pendingJobs: 0,
      lastPrintAt: null,
      lastDeliveryFailure: null,
      lastDeliveryFailureAt: null,
      lastPrintAgentId: null,
      active: true,
      ...extra,
    };
  }

  const venuePrinters = [
    printer("pr1", "Counter", { hasCashDrawer: true }),
    printer("pr2", "Kitchen"),
    printer("pr3", "Terrace"),
  ];

  const readers = [
    {
      printsOwnSlipAutomatically: false,
      id: "r1",
      provider: "acme",
      name: "Front desk",
      active: true,
      canEnable: true,
      profiles: [],
      usedBy: [],
    },
    {
      printsOwnSlipAutomatically: false,
      id: "r2",
      provider: "acme",
      name: "Patio",
      active: true,
      canEnable: true,
      profiles: [],
      usedBy: [],
    },
  ];

  const listedProfile: DeviceProfile = {
    ...profiles[0]!,
    receiptPrinterIds: ["pr2", "pr1"],
    paymentSlipPrinterIds: ["pr3"],
    receiptPrinterDefaultId: "pr1",
  };

  type Field = HTMLElement & {
    value: string;
    error: string;
    options: { value: string; label: string }[];
  };

  async function editListed(overrides: Partial<DashboardApi> = {}, profile = listedProfile) {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValue([profile, profiles[1]]),
      getDeviceProfile: vi.fn().mockResolvedValue(profile),
      listPrinters: vi.fn().mockResolvedValue(venuePrinters),
      listReaders: vi.fn().mockResolvedValue(readers),
      getProfileReaders: vi.fn().mockResolvedValue({ readerIds: ["r1"], defaultReaderId: "r1" }),
      setProfileReaders: vi.fn().mockImplementation((_id, list) => Promise.resolve(list)),
      ...overrides,
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    await flush(el);
    return { api, el };
  }

  const field = (el: DeviceProfilesScreen, test: string) =>
    el.shadowRoot!.querySelector(`[data-test=${test}]`) as Field;

  async function save(el: DeviceProfilesScreen) {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    await flush(el);
  }

  function savedExtras(api: DashboardApi) {
    return vi.mocked(api.updateDeviceProfile).mock.calls[0]![6];
  }

  it("a kitchen profile offers no payment or receipt equipment and saves empty printer lists", async () => {
    const { api, el } = await editListed(
      {},
      {
        ...listedProfile,
        formFactor: "kds",
        capabilities: ["prepare-orders"],
        startingScreen: null,
      },
    );
    expect(profilePrinterTable(el)).toBeNull();
    rename(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![5]).toEqual({
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
    });
    for (const key of [
      "cashDrawerPrinterIds",
      "invoicePrinterIds",
      "receiptPrinterDefaultId",
      "paymentSlipPrinterDefaultId",
      "cashDrawerPrinterDefaultId",
      "invoicePrinterDefaultId",
    ])
      expect(savedExtras(api) ?? {}).not.toHaveProperty(key);
  });

  it("changes the receipt default while keeping the saved receipt order", async () => {
    const { api, el } = await editListed();
    await selectProfileTab(el, "equipment");
    expect(profilePrinterControl(el, "receipt-printers-current-pr1")?.textContent?.trim()).toBe(
      t("device_profiles.printer_default"),
    );
    expect(profilePrinterControl(el, "payment-slip-printers-default-pr3")).toBeNull();
    expect(profilePrinterControl(el, "receipt-printers-default-pr3")).toBeNull();
    await userEvent.click(profilePrinterControl(el, "receipt-printers-default-pr2")!);
    expect(profilePrinterTable(el)?.shadowRoot?.activeElement).toBe(
      profilePrinterControl(el, "receipt-printers-pr2"),
    );
    await save(el);
    expect(savedExtras(api)).toMatchObject({ receiptPrinterDefaultId: "pr2" });
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![5]).toEqual({
      receiptPrinterIds: ["pr2", "pr1"],
      paymentSlipPrinterIds: ["pr3"],
    });
  });

  it("sends no default or drawer list a save leaves alone", async () => {
    const { api, el } = await editListed();
    await expectSaveQuiet(el);
    rename(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    const extras = savedExtras(api) ?? {};
    for (const key of [
      "cashDrawerPrinterIds",
      "receiptPrinterDefaultId",
      "paymentSlipPrinterDefaultId",
      "cashDrawerPrinterDefaultId",
    ])
      expect(extras).not.toHaveProperty(key);
  });

  it("passes the default to the first available printer by name when it is unticked", async () => {
    const { api, el } = await editListed(
      {},
      { ...listedProfile, receiptPrinterIds: ["pr3", "pr2", "pr1"] },
    );
    toggle(el, "receipt-printers-pr1", false);
    await flush(el);
    await save(el);
    expect(savedExtras(api)).toMatchObject({ receiptPrinterDefaultId: "pr2" });
  });

  it("sets the default when the first printer is ticked", async () => {
    const { api, el } = await editListed(
      {},
      { ...listedProfile, receiptPrinterIds: [], receiptPrinterDefaultId: null },
    );
    toggle(el, "receipt-printers-pr2", true);
    await flush(el);
    await save(el);
    expect(savedExtras(api)).toMatchObject({ receiptPrinterDefaultId: "pr2" });
  });

  it("sets the default when the first usable printer joins a switched-off assignment", async () => {
    const { api, el } = await editListed(
      { listPrinters: async () => [venuePrinters[0]!, { ...venuePrinters[1]!, active: false }] },
      { ...listedProfile, receiptPrinterIds: ["pr2"], receiptPrinterDefaultId: null },
    );
    toggle(el, "receipt-printers-pr1", true);
    await flush(el);
    await save(el);
    expect(savedExtras(api)).toMatchObject({ receiptPrinterDefaultId: "pr1" });
  });

  it("keeps Save quiet after undoing an added printer on a job with no default", async () => {
    const { el } = await editListed();
    toggle(el, "payment-slip-printers-pr1", true);
    await flush(el);
    toggle(el, "payment-slip-printers-pr1", false);
    await flush(el);
    await expectSaveQuiet(el);
  });

  it("clears the default when no remaining assignment can be chosen", async () => {
    const { api, el } = await editListed({
      listPrinters: async () => [venuePrinters[0]!, { ...venuePrinters[1]!, active: false }],
    });
    toggle(el, "receipt-printers-pr1", false);
    await flush(el);
    await save(el);
    expect(savedExtras(api)).toMatchObject({ receiptPrinterDefaultId: null });
  });

  it.each([true, false])(
    "keeps keyboard focus in the editor after a switched-off printer disappears (another row: %s)",
    async (anotherPrinter) => {
      const { el } = await editListed(
        {
          listPrinters: async () => [
            ...(anotherPrinter ? [venuePrinters[0]!] : []),
            { ...venuePrinters[1]!, active: false },
          ],
        },
        { ...listedProfile, receiptPrinterIds: ["pr2"], receiptPrinterDefaultId: "pr2" },
      );
      await selectProfileTab(el, "equipment");
      const tick = profilePrinterControl<HTMLInputElement>(el, "receipt-printers-pr2")!;
      const root = profilePrinterTable(el)!.shadowRoot!;
      tick.focus();
      await userEvent.keyboard(" ");
      expect(tick.isConnected).toBe(false);
      const scope = anotherPrinter ? root : el.shadowRoot!;
      const target = anotherPrinter ? "[data-sort=receiptPrinterIds]" : "[data-test=profile-save]";
      expect(scope.activeElement).toBe(scope.querySelector(target));
    },
  );

  it("lets staff remove a saved drawer assignment from a printer without a drawer", async () => {
    const { api, el } = await editListed(
      {},
      { ...listedProfile, cashDrawerPrinterIds: ["pr2", "pr1"] },
    );
    const legacy = profilePrinterControl<HTMLInputElement>(el, "cash-drawer-printers-pr2")!;
    expect(legacy.checked).toBe(true);
    expect(legacy.getAttribute("aria-label")).toContain(t("device_profiles.no_drawer_attached"));
    expect(profilePrinterControl(el, "cash-drawer-printers-default-pr2")).toBeNull();
    expect(profilePrinterControl(el, "cash-drawer-printers-pr3")).toBeNull();
    expect(
      profilePrinterTable(el)
        ?.shadowRoot?.querySelector('[data-row-key="pr3"] [role=img]')
        ?.getAttribute("aria-label"),
    ).toBe(t("device_profiles.no_drawer_attached"));
    toggle(el, "cash-drawer-printers-pr2", false);
    await flush(el);
    await save(el);
    expect(savedExtras(api)).toMatchObject({
      cashDrawerPrinterIds: ["pr1"],
      cashDrawerPrinterDefaultId: "pr1",
    });
  });

  it("a default_not_listed refusal shows under its field", async () => {
    const { el } = await editListed({
      updateDeviceProfile: vi.fn().mockRejectedValue({
        code: "device_profile.invalid",
        params: { reason: "default_not_listed", field: "receiptPrinterDefaultId" },
      }),
    });
    rename(el);
    await save(el);
    expect(field(el, "receipt-printers-error").textContent?.trim()).toBe(
      `${t("device_profiles.printer_job.receipt")} · ${t("device_profiles.err_printer_default_not_listed")}`,
    );
    expect(field(el, "payment-slip-printers-error")).toBeNull();
  });

  it.each([
    [[], "cash-drawer-printers-error"],
    [["pr1", "pr2"], "cash-drawer-printers-pr2"],
  ] as const)(
    "puts the drawer refusal at the right control for %j",
    async (cashDrawerPrinterIds, target) => {
      const { el } = await editListed(
        {
          updateDeviceProfile: vi.fn().mockRejectedValue({
            code: "device_profile.invalid",
            params: { reason: "no_cash_drawer", field: "cashDrawerPrinterIds" },
          }),
        },
        { ...listedProfile, cashDrawerPrinterIds: [...cashDrawerPrinterIds] },
      );
      rename(el);
      await save(el);
      expect(field(el, "cash-drawer-printers-error").textContent?.trim()).toBe(
        `${t("device_profiles.printer_job.cash_drawer")} · ${t("device_profiles.err_no_cash_drawer")}`,
      );
      const active =
        profilePrinterTable(el)?.shadowRoot?.activeElement ?? el.shadowRoot!.activeElement;
      expect(active?.getAttribute("data-test")).toBe(target);
    },
  );

  function a4(id: string, name: string, active = true): PagePrinterRow {
    return {
      id,
      name,
      host: "10.0.0.20",
      port: 631,
      resourcePath: "/ipp/print",
      documentFormat: "application/pdf",
      supportedFormats: ["application/pdf"],
      media: "iso_a4_210x297mm",
      resolutionDpi: 300,
      active,
      agentId: "ag1",
      agentName: "Box",
    };
  }
  const offices = [a4("pg1", "Office"), a4("pg2", "Storeroom", false), a4("pg3", "Reception")];

  function equipmentSwitches(el: DeviceProfilesScreen, group: string) {
    return group === "profile-readers"
      ? [...el.shadowRoot!.querySelectorAll<HTMLElement>(`[data-test=${group}] wt-switch`)]
      : [
          ...(profilePrinterTable(el)?.shadowRoot?.querySelectorAll<HTMLInputElement>(
            `input[data-printer-job=${group}]`,
          ) ?? []),
        ];
  }

  function equipmentInput(row: HTMLElement) {
    return row instanceof HTMLInputElement ? row : row.shadowRoot!.querySelector("input")!;
  }

  function equipmentState(rows: HTMLElement[]) {
    return rows.map((row) => [row.dataset.test, equipmentInput(row).checked]);
  }

  it.each([
    ["receipt-printers", "receiptPrinterIds", "pr1", "pr3"],
    ["payment-slip-printers", "paymentSlipPrinterIds", "pr1", "pr3"],
    ["cash-drawer-printers", "cashDrawerPrinterIds", "pr1", "pr3"],
    ["invoice-printers", "invoicePrinterIds", "pr1", "pg1"],
    ["profile-readers", "readerIds", "r1", "r2"],
  ] as const)(
    "switches only the clicked row in %s and saves in display order",
    async (group, key, first, last) => {
      const { el, api } = await editListed(
        {
          listPrinters: async () =>
            venuePrinters.map((printer) => ({ ...printer, hasCashDrawer: true })),
          listPagePrinters: async () => offices,
          getProfileReaders: async () => ({ readerIds: [], defaultReaderId: null }),
        },
        {
          ...listedProfile,
          receiptPrinterIds: [],
          paymentSlipPrinterIds: [],
          receiptPrinterDefaultId: null,
        },
      );
      await selectProfileTab(el, "equipment");
      const rows = equipmentSwitches(el, group);
      const prefix = group === "profile-readers" ? "profile-reader" : group;
      const targetId = `${prefix}-${last}`;
      const target = rows.find((row) => row.dataset.test === targetId)!;
      const control = equipmentInput;
      const before = equipmentState(rows);
      await userEvent.click(control(target));
      await flush(el);
      expect({
        state: equipmentState(equipmentSwitches(el, group)),
        focused: (group === "profile-readers"
          ? el.shadowRoot!.activeElement
          : profilePrinterTable(el)?.shadowRoot?.activeElement
        )?.getAttribute("data-test"),
      }).toEqual({
        state: before.map(([id]) => [id, id === targetId]),
        focused: targetId,
      });
      await userEvent.click(target.shadowRoot?.querySelector("label") ?? target.closest("label")!);
      await flush(el);
      expect(equipmentState(equipmentSwitches(el, group))).toEqual(before);

      await userEvent.click(control(target));
      await userEvent.click(
        control(rows.find((row) => row.dataset.test === `${prefix}-${first}`)!),
      );
      await save(el);
      const sent =
        key === "readerIds"
          ? vi.mocked(api.setProfileReaders).mock.calls[0]?.[1].readerIds
          : key === "receiptPrinterIds" || key === "paymentSlipPrinterIds"
            ? vi.mocked(api.updateDeviceProfile).mock.calls[0]?.[5]?.[key]
            : savedExtras(api)?.[key];
      expect(sent).toEqual([first, last]);
    },
  );

  it("keeps the draft and saved order through a live printer rename", async () => {
    const liveData = new LiveData();
    const { el, api } = await editListed({ liveData });
    toggle(el, "receipt-printers-pr3", true);
    await flush(el);
    vi.mocked(api.listPrinters).mockResolvedValue([
      { ...venuePrinters[2]!, name: "Aardvark" },
      ...venuePrinters.slice(0, 2),
    ]);
    liveData.invalidate([{ type: "printers", id: "pr3" }]);
    await expect
      .poll(() => profilePrinterControl(el, "receipt-printers-pr3")?.getAttribute("aria-label"))
      .toContain("Aardvark");
    expect(profilePrinterControl<HTMLInputElement>(el, "receipt-printers-pr3")!.checked).toBe(true);
    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![5].receiptPrinterIds).toEqual([
      "pr2",
      "pr1",
      "pr3",
    ]);
  });

  it("keeps the printer rows in place after a card-reader save fails", async () => {
    const profile = { ...listedProfile, receiptPrinterIds: [], receiptPrinterDefaultId: null };
    const { el, api } = await editListed(
      {
        updateDeviceProfile: vi.fn(async (_id, _name, _actions, _factor, _timeout, lists) => ({
          ...profile,
          ...lists,
        })),
        setProfileReaders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      },
      profile,
    );
    toggle(el, "receipt-printers-pr3", true);
    toggle(el, "receipt-printers-pr1", true);
    toggle(el, "profile-reader-r2", true);
    await flush(el);
    const shown = () => equipmentState(equipmentSwitches(el, "receipt-printers"));
    const before = shown();

    await save(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![5].receiptPrinterIds).toEqual([
      "pr1",
      "pr3",
    ]);
    expect(shownText(el)).toContain(codeMessage("connection.failed"));
    expect(shown()).toEqual(before);
  });

  describe("the invoice list", () => {
    const invoiceProfile: DeviceProfile = {
      ...listedProfile,
      invoicePrinterIds: ["pg3", "pr2"],
      invoicePrinterDefaultId: "pg3",
    };
    const withOffices = { listPagePrinters: vi.fn().mockResolvedValue(offices) };
    it("sorts the printer table by name or by the selected job without changing the draft", async () => {
      const { el } = await editListed(
        { ...withOffices, listPrinters: async () => [...venuePrinters].reverse() },
        { ...invoiceProfile, invoicePrinterIds: ["pr3", "pr2"], invoicePrinterDefaultId: "pr3" },
      );
      await selectProfileTab(el, "equipment");
      const root = profilePrinterTable(el)!.shadowRoot!;
      const rowKeys = () =>
        [...root.querySelectorAll("[data-row-key]")].map((row) => row.getAttribute("data-row-key"));
      expect(rowKeys()).toEqual(["pr1", "pr2", "pg1", "pg3", "pr3"]);
      const invoices = root.querySelector<HTMLButtonElement>("[data-sort=invoicePrinterIds]")!;
      invoices.focus();
      await userEvent.keyboard("{Enter}");
      expect(rowKeys().slice(0, 2)).toEqual(["pr2", "pr3"]);
      expect(invoices.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
      expect(root.activeElement).toBe(invoices);
      await expectSaveQuiet(el);

      const counter = profilePrinterControl<HTMLInputElement>(el, "invoice-printers-pr1")!;
      await userEvent.click(counter);
      expect(rowKeys().slice(0, 3)).toEqual(["pr1", "pr2", "pr3"]);
      expect(root.activeElement).toBe(counter);
    });

    it.each([
      ["en-GB", "switched off", "Invoice"],
      ["es-ES", "desactivada", "Factura"],
    ] as const)(
      "names each printer plainly with its paper and state in grey, in %s",
      async (locale, off, invoice) => {
        const before = currentLocale();
        onTestFinished(() => setLocale(before));
        setLocale(locale);
        const { el } = await editListed(withOffices, {
          ...invoiceProfile,
          invoicePrinterIds: ["pg3", "pr2", "pg2"],
        });
        await selectProfileTab(el, "equipment");
        const root = profilePrinterTable(el)!.shadowRoot!;
        const cells = [...root.querySelectorAll<HTMLElement>('th[scope="row"]')];
        expect(
          cells.map((cell) => [
            cell.textContent!.replace(/\s+/g, " ").trim(),
            cell.querySelector('[part~="printer-assignment-name"]')!.textContent,
            cell.querySelector('[part~="printer-note"]')!.textContent,
          ]),
        ).toEqual([
          ["Counter 80 mm", "Counter", "80 mm"],
          ["Kitchen 80 mm", "Kitchen", "80 mm"],
          ["Office A4", "Office", "A4"],
          ["Reception A4", "Reception", "A4"],
          [`Storeroom A4 · ${off}`, "Storeroom", `A4 · ${off}`],
          ["Terrace 80 mm", "Terrace", "80 mm"],
        ]);
        const storeroom = profilePrinterControl<HTMLInputElement>(el, "invoice-printers-pg2")!;
        expect(storeroom.getAttribute("aria-label")).toMatch(
          new RegExp(`^${invoice}[^:]*: Storeroom, ${off}$`),
        );
        expect(
          profilePrinterControl<HTMLInputElement>(el, "invoice-printers-pg3")!.getAttribute(
            "aria-label",
          ),
        ).toMatch(new RegExp(`^${invoice}[^:]*: Reception$`));
      },
    );

    it("ends every printer's grey paper at the Printer cell's end, a space-4 gap or more after its name, or puts it below the name at 768 and narrower", async () => {
      const [width, height] = [innerWidth, innerHeight];
      onTestFinished(() => page.viewport(width, height));
      await page.viewport(1280, 900);
      const { el } = await editListed(withOffices, invoiceProfile);
      await selectProfileTab(el, "equipment");
      const rows = () =>
        [
          ...profilePrinterTable(el)!.shadowRoot!.querySelectorAll<HTMLElement>('th[scope="row"]'),
        ].map((cell) => {
          const note = cell.querySelector('[part~="printer-note"]')!;
          return {
            cellEnd:
              cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight),
            name: cell.querySelector('[part~="printer-assignment-name"]')!.getBoundingClientRect(),
            note: note.getBoundingClientRect(),
            space4: parseFloat(getComputedStyle(note).getPropertyValue("--wt-space-4")),
          };
        });
      const wide = rows();
      expect(wide.length).toBeGreaterThan(1);
      const names = wide.map(({ name }) => name.width);
      expect(Math.max(...names) - Math.min(...names)).toBeGreaterThan(1);
      for (const row of wide) {
        expect(row.space4).toBeGreaterThan(0);
        expect(Math.abs(row.note.right - row.cellEnd)).toBeLessThanOrEqual(1);
        expect(Math.abs(row.note.right - wide[0]!.note.right)).toBeLessThanOrEqual(1);
        expect(row.note.left - row.name.right).toBeGreaterThanOrEqual(row.space4);
        expect(row.note.top).toBeLessThan(row.name.bottom);
      }
      for (const narrow of [768, 390]) {
        await page.viewport(narrow, 900);
        await new Promise(requestAnimationFrame);
        for (const row of rows()) {
          expect(row.note.top).toBeGreaterThanOrEqual(row.name.bottom);
          expect(row.note.left).toBe(row.name.left);
        }
      }
    });

    it("assigns printers by ticking a job in each printer's row", async () => {
      const { api, el } = await editListed(withOffices, invoiceProfile);
      await selectProfileTab(el, "equipment");
      const table = el.shadowRoot!.querySelector("wt-data-table[data-test=printer-assignments]");
      expect(table).not.toBeNull();
      const root = table!.shadowRoot!;
      const rows = [...root.querySelectorAll("[data-row-key]")];
      expect(rows.map((row) => row.getAttribute("data-row-key"))).toEqual([
        "pr1",
        "pr2",
        "pg1",
        "pg3",
        "pr3",
      ]);
      const office = rows[2]!;
      expect([...office.querySelectorAll("input")].map((input) => input.name)).toEqual([
        "invoicePrinterIds",
      ]);
      await userEvent.click(office.querySelector("input")!);
      await userEvent.click(root.querySelector("[data-test=invoice-printers-default-pg1]")!);
      await save(el);
      expect(savedExtras(api)).toMatchObject({
        invoicePrinterIds: ["pg3", "pr2", "pg1"],
        invoicePrinterDefaultId: "pg1",
      });
    });
    it("sends neither the invoice list nor its default when a save leaves them alone", async () => {
      const { api, el } = await editListed(withOffices, invoiceProfile);
      rename(el);
      await save(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
      const extras = savedExtras(api) ?? {};
      expect(extras).not.toHaveProperty("invoicePrinterIds");
      expect(extras).not.toHaveProperty("invoicePrinterDefaultId");
    });

    it("a default_not_listed refusal about the invoice default shows under it", async () => {
      const { el } = await editListed({
        ...withOffices,
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.invalid",
          params: { reason: "default_not_listed", field: "invoicePrinterDefaultId" },
        }),
      });
      rename(el);
      await save(el);
      expect(field(el, "invoice-printers-error").textContent?.trim()).toBe(
        `${t("device_profiles.printer_job.invoice")} · ${t("device_profiles.err_printer_default_not_listed")}`,
      );
      expect(field(el, "receipt-printers-error")).toBeNull();
    });

    it("copies the invoice list and its default when the profile is duplicated", async () => {
      const { api, el } = await editListed(withOffices, invoiceProfile);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
      await flush(el);
      await profileAction(el, "duplicate-p1");
      await flush(el);
      expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toMatchObject({
        invoicePrinterIds: ["pg3", "pr2"],
        invoicePrinterDefaultId: "pg3",
      });
    });
  });

  it("lists the venue's card readers, the profile's switched on, with its default", async () => {
    const { el } = await editListed();
    const switches = [
      ...el.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean; label: string }>(
        "[data-test=profile-readers] wt-switch",
      ),
    ];
    expect(switches.map((s) => [s.label, s.checked])).toEqual([
      ["Front desk", true],
      ["Patio", false],
    ]);
    const fallback = field(el, "profile-readers-default");
    expect(fallback.getAttribute("name")).toBe("defaultReaderId");
    expect(fallback.value).toBe("r1");
  });

  it("saves the reader list after the profile, and only when it changed", async () => {
    const { api, el } = await editListed();
    toggle(el, "profile-reader-r2", true);
    await flush(el);
    await chooseOption(field(el, "profile-readers-default"), "r2");
    await flush(el);
    await save(el);
    expect(api.setProfileReaders).toHaveBeenCalledExactlyOnceWith("p1", {
      readerIds: ["r1", "r2"],
      defaultReaderId: "r2",
    });
    expect(vi.mocked(api.updateDeviceProfile).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(api.setProfileReaders).mock.invocationCallOrder[0]!,
    );
    cleanupWidgets();
    const unchanged = await editListed();
    rename(unchanged.el);
    await save(unchanged.el);
    expect(unchanged.api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(unchanged.api.setProfileReaders).not.toHaveBeenCalled();
  });

  it("a failed reader save is said at the bottom, and the profile stays saved", async () => {
    const { api, el } = await editListed({
      setProfileReaders: vi.fn().mockRejectedValue({ code: "reader.not_found" }),
    });
    toggle(el, "profile-reader-r2", true);
    await flush(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
    expect(shownText(el)).toContain(codeMessage("reader.not_found"));
  });

  /** The profile lists r1; Save adds r2 as its default, and r2 was deleted in another tab. */
  async function saveDeletedReader(
    reread: () => Promise<unknown> = async () => [readers[0]!],
    rereadList: ProfileReaderList = { readerIds: ["r1"], defaultReaderId: "r1" },
  ) {
    const { api, el } = await editListed({
      setProfileReaders: vi
        .fn()
        .mockRejectedValueOnce({ code: "reader.not_found", params: { id: "r2" } })
        .mockImplementation((_id, list) => Promise.resolve(list)),
    });
    const reads = vi.mocked(api.listReaders).mock.calls.length;
    vi.mocked(api.listReaders).mockImplementation(reread as never);
    vi.mocked(api.getProfileReaders).mockResolvedValueOnce(rereadList);
    rename(el);
    toggle(el, "profile-reader-r2", true);
    await flush(el);
    await chooseOption(field(el, "profile-readers-default"), "r2");
    await flush(el);
    await save(el);
    return { api, el, reads };
  }

  it.each([
    ["en", "That card reader no longer exists"],
    ["es", "Ese lector de tarjetas ya no existe"],
  ] as const)(
    "a deleted reader in the reader list is refused on Save in %s, then read again: gone from the list and the default",
    async (locale, sentence) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { api, el, reads } = await saveDeletedReader();

        expect(api.setProfileReaders).toHaveBeenCalledExactlyOnceWith("p1", {
          readerIds: ["r1", "r2"],
          defaultReaderId: "r2",
        });
        expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
        expect(bottom(el)).toBe(sentence);

        await vi.waitFor(() =>
          expect(vi.mocked(api.listReaders).mock.calls.length).toBe(reads + 1),
        );
        await flush(el);
        expect(el.shadowRoot!.querySelector("[data-test=profile-reader-r2]")).toBeNull();
        const fallback = field(el, "profile-readers-default");
        expect(fallback.options.map((option) => option.value)).toEqual(["", "r1"]);
        expect(fallback.value).toBe("");
        expect(bottom(el)).toBe(sentence);

        await save(el);
        expect(api.setProfileReaders).toHaveBeenLastCalledWith("p1", {
          readerIds: ["r1"],
          defaultReaderId: null,
        });
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([
    ["answering", "after"],
    ["failing", "after"],
    ["answering", "before"],
  ] as const)(
    "a deleted reader's re-read %s %s a later Save of the readers leaves the next reader change saved",
    async (outcome, timing) => {
      let answer!: (rows: ReaderRow[]) => void;
      let fail!: (error: unknown) => void;
      let finishSecondSave!: () => void;
      let stored: ProfileReaderList = { readerIds: ["r1"], defaultReaderId: "r1" };
      const { api, el } = await editListed({
        getProfileReaders: vi.fn(async () => structuredClone(stored)),
        setProfileReaders: vi.fn(async (_id: string, list: ProfileReaderList) => {
          if (list.readerIds.includes("r2"))
            throw { code: "reader.not_found", params: { id: "r2" } };
          stored = structuredClone(list);
          return list;
        }),
      });
      vi.mocked(api.listReaders).mockReturnValueOnce(
        new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        }),
      );
      rename(el);
      toggle(el, "profile-reader-r2", true);
      await flush(el);
      await chooseOption(field(el, "profile-readers-default"), "r2");
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
      if (timing === "before") {
        answer([readers[0]!]);
        await flush(el);
      } else toggle(el, "profile-reader-r2", false);

      await chooseOption(field(el, "profile-readers-default"), "");
      await flush(el);
      vi.mocked(api.updateDeviceProfile).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecondSave = () => resolve({ ...listedProfile, name: "Renamed" });
          }),
      );
      await save(el);
      rename(el, "Still editing");
      await flush(el);
      finishSecondSave();
      await flush(el);
      await flush(el);
      expect(stored.defaultReaderId).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
      if (timing === "after") {
        if (outcome === "answering") answer([readers[0]!]);
        else fail({ code: "connection.failed" });
      }
      await flush(el);
      await flush(el);
      expect(bottom(el) ?? "").toBe("");

      await chooseOption(field(el, "profile-readers-default"), "r1");
      await flush(el);
      await save(el);
      expect(stored).toEqual({ readerIds: ["r1"], defaultReaderId: "r1" });
    },
  );

  it("a deleted reader's re-read that fails leaves the refusal shown", async () => {
    const { api, el, reads } = await saveDeletedReader(() =>
      Promise.reject({ code: "connection.failed" }),
    );
    await vi.waitFor(() => expect(vi.mocked(api.listReaders).mock.calls.length).toBe(reads + 1));
    await flush(el);
    expect(bottom(el)).toBe(codeMessage("reader.not_found"));
  });

  it.each(["answers", "fails"] as const)(
    "a deleted reader's re-read that %s after the editor was cancelled and opened again leaves the new editor alone",
    async (outcome) => {
      let resolve!: (rows: ReaderRow[]) => void;
      let reject!: (error: unknown) => void;
      const { api, el, reads } = await saveDeletedReader(
        () =>
          new Promise<ReaderRow[]>((res, rej) => {
            resolve = res;
            reject = rej;
          }),
        { readerIds: ["r2"], defaultReaderId: "r2" },
      );
      await vi.waitFor(() => expect(vi.mocked(api.listReaders).mock.calls.length).toBe(reads + 1));

      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
      vi.mocked(api.listReaders).mockResolvedValue(readers);
      await profileAction(el, "edit-p1");
      await flush(el);
      await flush(el);
      expect(field(el, "profile-readers-default").value).toBe("r1");

      if (outcome === "answers") resolve([]);
      else reject({ code: "connection.failed" });
      await flush(el);
      await flush(el);

      const switches = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean }>(
          "[data-test=profile-readers] wt-switch",
        ),
      ];
      expect(switches.map((s) => [s.dataset.test, s.checked])).toEqual([
        ["profile-reader-r1", true],
        ["profile-reader-r2", false],
      ]);
      expect(field(el, "profile-readers-default").value).toBe("r1");
      expect(bottom(el) ?? "").toBe("");
      await expectSaveQuiet(el);
    },
  );

  it("the reader section is absent without the hardware permission", async () => {
    const notPermitted = { code: "authorization.not_permitted" };
    const { api, el } = await editListed({
      getProfileReaders: vi.fn().mockRejectedValue(notPermitted),
      listReaders: vi.fn().mockRejectedValue(notPermitted),
    });
    expect(el.shadowRoot!.querySelector("[data-test=profile-readers]")).toBeNull();
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
    rename(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.setProfileReaders).not.toHaveBeenCalled();
  });

  it("shows the empty Card readers group after both reader lists answer", async () => {
    const { el } = await editListed({
      listReaders: vi.fn().mockResolvedValue([]),
      getProfileReaders: vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
    });
    await selectProfileTab(el, "equipment");
    expect(
      el
        .shadowRoot!.querySelector("[data-test=no-profile-readers]")
        ?.shadowRoot?.querySelector(".empty-read-message")
        ?.textContent?.trim(),
    ).toBe(t("device_profiles.readers_empty"));
    expect(field(el, "profile-readers-default")).toBeNull();
  });

  const bottom = (el: DeviceProfilesScreen) =>
    inScreenOrRow(el, ".form-message")?.textContent?.trim() ?? null;

  function deferred<T>(): {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
  } {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it("an invalid-profile refusal naming neither a field nor a reason is said at the bottom", async () => {
    const { el } = await editListed({
      updateDeviceProfile: vi
        .fn()
        .mockRejectedValue({ code: "device_profile.invalid", params: {} }),
    });
    rename(el);
    await save(el);
    expect(bottom(el)).toBe(codeMessage("device_profile.invalid"));
    expect(field(el, "receipt-printers-error")).toBeNull();
    expect(field(el, "payment-slip-printers-error")).toBeNull();
    expect(field(el, "profile-readers-default").error).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
  });

  it("card readers that cannot be read are said, draw no reader section, and the profile still saves", async () => {
    const { api, el } = await editListed({
      listReaders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    expect(el.shadowRoot!.querySelector("[data-test=profile-readers]")).toBeNull();
    expect(editorOutage(el)).not.toBeNull();
    rename(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.setProfileReaders).not.toHaveBeenCalled();
  });

  it("card readers that fail to read after the editor was cancelled say nothing on the list", async () => {
    const readers = deferred<never>();
    const { el } = await editListed({ listReaders: vi.fn().mockReturnValue(readers.promise) });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    readers.reject({ code: "connection.failed" });
    await flush(el);
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
    expect(shownText(el)).not.toContain(codeMessage("connection.failed"));
  });

  it("switching off the default reader sets the default to None", async () => {
    const { api, el } = await editListed();
    expect(field(el, "profile-readers-default").value).toBe("r1");
    toggle(el, "profile-reader-r1", false);
    await flush(el);
    expect(field(el, "profile-readers-default").value).toBe("");
    await save(el);
    expect(api.setProfileReaders).toHaveBeenCalledExactlyOnceWith("p1", {
      readerIds: [],
      defaultReaderId: null,
    });
  });

  it("a refused reader save that names the default shows under the default reader, keeping the editor", async () => {
    const { api, el } = await editListed({
      setProfileReaders: vi.fn().mockRejectedValue({
        code: "device_profile.invalid",
        params: { field: "defaultReaderId", reason: "default_not_listed" },
      }),
    });
    toggle(el, "profile-reader-r2", true);
    await flush(el);
    await save(el);
    expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
    expect(field(el, "profile-readers-default").error).toBe(
      t("device_profiles.err_default_not_listed"),
    );
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
  });

  describe("a reader save answering after the screen was left", () => {
    async function leaveWhileReadersSave(answer: Promise<unknown>) {
      const { api, el } = await editListed({
        setProfileReaders: vi.fn().mockReturnValue(answer),
      });
      toggle(el, "profile-reader-r2", true);
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await vi.waitFor(() => expect(api.setProfileReaders).toHaveBeenCalledTimes(1));
      el.remove();
      return { api, el, reads: vi.mocked(api.listDeviceProfiles).mock.calls.length };
    }

    it("reads no profiles once it is saved", async () => {
      const answer = deferred<ProfileReaderList>();
      const { api, el, reads } = await leaveWhileReadersSave(answer.promise);
      answer.resolve({ readerIds: ["r1", "r2"], defaultReaderId: "r1" });
      await flush(el);
      await flush(el);
      expect(vi.mocked(api.listDeviceProfiles).mock.calls.length).toBe(reads);
    });

    it("says nothing when it is refused", async () => {
      const answer = deferred<ProfileReaderList>();
      const { el } = await leaveWhileReadersSave(answer.promise);
      answer.reject({ code: "reader.not_found" });
      await flush(el);
      await flush(el);
      expect(shownText(el)).not.toContain(codeMessage("reader.not_found"));
    });
  });

  it.each([true, false])(
    "marks a switched-off reader (provider registration retained: %s), and draws none the list did not deliver",
    async (canEnable) => {
      const { el } = await editListed({
        listReaders: vi
          .fn()
          .mockResolvedValue([{ ...readers[0]!, active: false, canEnable }, readers[1]!]),
        getProfileReaders: vi
          .fn()
          .mockResolvedValue({ readerIds: ["r9", "r1"], defaultReaderId: "r1" }),
      });
      const switches = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean; label: string }>(
          "[data-test=profile-readers] wt-switch",
        ),
      ];
      const off = `Front desk (${canEnable ? "No disponible" : "Sin emparejar"})`;
      expect(switches.map((s) => [s.dataset.test, s.label, s.checked])).toEqual([
        ["profile-reader-r1", off, true],
        ["profile-reader-r2", "Patio", false],
      ]);
      expect(field(el, "profile-readers-default").options).toEqual([
        { value: "", label: t("device_profiles.default_none") },
        { value: "r1", label: off },
      ]);
    },
  );

  it("a duplicate copies the profile's cash drawer list", async () => {
    const withDrawer: DeviceProfile = { ...listedProfile, cashDrawerPrinterIds: ["pr1"] };
    const { api } = await duplicateListed({
      listDeviceProfiles: vi.fn().mockResolvedValue([withDrawer, profiles[1]]),
    });
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(api.copyDeviceProfile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![6]).toMatchObject({
      cashDrawerPrinterIds: ["pr1"],
    });
  });

  async function duplicateListed(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      listDeviceProfiles: vi.fn().mockResolvedValue([listedProfile, profiles[1]]),
      listPrinters: vi.fn().mockResolvedValue(venuePrinters),
      listReaders: vi.fn().mockResolvedValue(readers),
      getProfileReaders: vi
        .fn()
        .mockResolvedValue({ readerIds: ["r1", "r2"], defaultReaderId: "r2" }),
      setProfileReaders: vi.fn().mockImplementation((_id, list) => Promise.resolve(list)),
      ...overrides,
    });
    const el = await mount(api);
    await profileAction(el, "duplicate-p1");
    await flush(el);
    await flush(el);
    return { api, el };
  }

  it("a duplicate copies the reader list and its default onto the new profile", async () => {
    const { api } = await duplicateListed();
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(api.getProfileReaders).toHaveBeenCalledWith("p1");
    expect(api.setProfileReaders).toHaveBeenCalledExactlyOnceWith("p9", {
      readerIds: ["r1", "r2"],
      defaultReaderId: "r2",
    });
    expect(vi.mocked(api.copyDeviceProfile).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(api.setProfileReaders).mock.invocationCallOrder[0]!,
    );
  });

  it("a duplicate whose reader copy fails shows the refusal, and the copy stays", async () => {
    const { api, el } = await duplicateListed({
      setProfileReaders: vi.fn().mockRejectedValue({ code: "reader.not_found" }),
    });
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(api.copyDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.deleteDeviceProfile).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-banner")?.message).toBe(
      codeMessage("reader.not_found"),
    );
  });

  it.each([
    [
      "without the hardware permission",
      vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    ],
    [
      "when the profile lists no reader",
      vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
    ],
  ])("a duplicate copies no reader list %s, and says nothing", async (_when, getProfileReaders) => {
    const { api, el } = await duplicateListed({ getProfileReaders });
    expect(vi.mocked(api.copyDeviceProfile).mock.calls[0]![0]).toBe("p1");
    expect(api.copyDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.setProfileReaders).not.toHaveBeenCalled();
    expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
  });
});

for (const locale of ["en", "es"]) {
  for (const separator of [".", ","]) {
    it(`decimal input inactivity accepts ${separator} and displays ${locale}`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const phone: DeviceProfile = {
          ...profiles[0]!,
          formFactor: "pos",
          inactivityTimeoutSeconds: 90,
        };
        const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
        const el = await mount(api);
        await profileAction(el, "edit-p1");
        await flush(el);
        const control = el.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >("[data-test=profile-inactivity]")!;
        await control.updateComplete;
        const native = control.shadowRoot!.querySelector("input")!;
        expect(native.value).toBe(locale === "es" ? "1,5" : "1.5");
        native.value = `2${separator}5`;
        native.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await el.updateComplete;
        await control.updateComplete;
        expect(native.value).toBe(locale === "es" ? "2,5" : "2.5");
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
        await flush(el);
        expect(api.updateDeviceProfile).toHaveBeenCalledWith(
          "p1",
          "Front counter",

          ["integrated-card-payment", "open-cash-drawer"],
          "pos",
          150,
          NO_PRINTERS,
        );
      } finally {
        setLocale(previous);
      }
    });
  }
}

it("decimal input inactivity refuses ambiguous marks without clearing the timeout", async () => {
  const phone: DeviceProfile = {
    ...profiles[0]!,
    formFactor: "pos",
    inactivityTimeoutSeconds: 90,
  };
  const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(phone) });
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await flush(el);
  const control = el.shadowRoot!.querySelector<
    HTMLElement & { error: string; updateComplete: Promise<unknown> }
  >("[data-test=profile-inactivity]")!;
  const save = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    "[data-test=profile-save]",
  )!;
  for (const bad of ["1,2,3", "1.234,5", "1 234,5"]) {
    const native = control.shadowRoot!.querySelector("input")!;
    native.value = bad;
    native.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    save.click();
    await el.updateComplete;
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(control.error).not.toBe("");
    expect(save.disabled).toBe(true);
    expect(native.value).toBe(bad);
  }
  change(el, "profile-inactivity", "2.5");
  await el.updateComplete;
  expect(control.error).toBe("");
  expect(save.disabled).toBe(false);
});

function editorOutage(el: DeviceProfilesScreen) {
  return el.shadowRoot!.querySelector("[data-test=editor-form] [data-stage=unreachable]");
}

it.each(["create", "edit"])("retries equipment together above the %s draft", async (mode) => {
  const api = stubApi();
  const outage = { code: "connection.failed" };
  vi.mocked(api.listPagePrinters).mockRejectedValueOnce(outage);
  vi.mocked(api.listReaders).mockRejectedValueOnce(outage);
  if (mode === "create") vi.mocked(api.getProfileScopeChoices).mockRejectedValueOnce(outage);
  const el = await mount(api);
  if (mode === "create") await openNewProfile(el);
  else await profileAction(el, "edit-p1");
  await flush(el);
  rename(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
  expect(root.querySelector("wt-form-actions")!.error).toBe("");
  expect(profileNoPrinters(el)).toBeNull();
  editorOutage(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
  expect(editorOutage(el)).toBeNull();
  expect(api.listPagePrinters).toHaveBeenCalledTimes(2);
  expect(api.listPrinters).toHaveBeenCalledOnce();
  expect(api.listReaders).toHaveBeenCalledTimes(2);
  expect(api.getProfileScopeChoices).toHaveBeenCalledTimes(mode === "create" ? 2 : 1);
  expect(api.listDeviceProfiles).toHaveBeenCalledOnce();
  expect(root.querySelector('[data-test="profile-name"]')).toHaveProperty("value", "Renamed");
  if (mode === "create") {
    expect(root.querySelector('[data-test="profile-department"]')).toHaveProperty("value", "d1");
    expect(root.querySelector('[data-test="profile-starting-zone"]')).toHaveProperty("value", "z1");
  }
  expect(profileNoPrinters(el)).not.toBeNull();
});

it("does not apply cancelled Create defaults to a saved profile when roles recover", async () => {
  const api = stubApi();
  vi.mocked(api.listJobRoles).mockRejectedValueOnce({ code: "connection.failed" });
  vi.mocked(api.getDeviceProfile).mockResolvedValue({
    ...profiles[0]!,
    admittedStaffRoleIds: [],
    departmentId: null,
    startingZoneId: null,
  });
  const el = await mount(api);
  await openNewProfile(el);
  await flush(el);
  const root = el.shadowRoot!;
  root.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
  await flush(el);
  await profileAction(el, "edit-p1");
  await flush(el);
  editorOutage(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(editorOutage(el)).toBeNull());
  expect(root.querySelector("[data-test=profile-role-job-waiter]")).toHaveProperty(
    "checked",
    false,
  );
  expect(root.querySelector("[data-test=profile-department]")).toHaveProperty("value", "all");
  await expectSaveQuiet(el);
});

it("recovers the failed profile list with Create so Cancel returns to the rows", async () => {
  const api = stubApi();
  vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "connection.failed" });
  vi.mocked(api.listReaders).mockRejectedValueOnce({ code: "connection.failed" });
  const el = await mount(api);
  await openNewProfile(el);
  await flush(el);
  const root = el.shadowRoot!;
  editorOutage(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(editorOutage(el)).toBeNull());
  root.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
  await flush(el);
  expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).not.toBeNull();
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2);
});

it("retries an outage alongside a printer permission refusal, then shows only the refusal", async () => {
  const api = stubApi();
  vi.mocked(api.listPrinters).mockRejectedValue({ code: "authorization.not_permitted" });
  vi.mocked(api.listPagePrinters).mockRejectedValueOnce({ code: "connection.failed" });
  const el = await mount(api);
  await openNewProfile(el);
  await flush(el);
  const root = el.shadowRoot!;
  expect(editorOutage(el)).not.toBeNull();
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(root.querySelector("[data-first-read-retry]")).toBeNull());
  expect(root.querySelector("[data-first-read-failed]")?.textContent).toContain(
    codeMessage("authorization.not_permitted"),
  );
  expect(api.listPrinters).toHaveBeenCalledOnce();
  expect(api.listPagePrinters).toHaveBeenCalledTimes(2);
});

it("retries just the failed printer list without losing a reader assignment", async () => {
  const api = stubApi();
  vi.mocked(api.listPrinters).mockRejectedValueOnce({ code: "server.internal" });
  vi.mocked(api.listReaders).mockResolvedValue([
    { id: "r1", name: "Bar", active: true } as ReaderRow,
  ]);
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await flush(el);
  const root = el.shadowRoot!;
  const panel = root.querySelector("[data-first-read-failed]");
  expect(panel?.textContent).toContain(t("equipment.printers_load_failed"));
  toggle(el, "profile-reader-r1", true);
  panel!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(root.querySelector("[data-first-read-failed]")).toBeNull());
  expect(api.listPrinters).toHaveBeenCalledTimes(2);
  expect(api.listPagePrinters).toHaveBeenCalledOnce();
  expect(api.listReaders).toHaveBeenCalledOnce();
  expect(api.getProfileReaders).toHaveBeenCalledOnce();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-switch"]>("[data-test=profile-reader-r1]")!
      .checked,
  ).toBe(true);
});

describe("the printer lists while the venue's printers are not read", () => {
  const bottom = (el: DeviceProfilesScreen) =>
    inScreenOrRow(el, ".form-message")?.textContent?.trim() ?? null;
  const loadingLine = profilePrinterLoading;
  const shapes = (el: DeviceProfilesScreen) =>
    loadingLine(el)?.querySelector("wt-placeholder") ?? null;
  const noPrinters = profileNoPrinters;

  it("draws the shared shapes while the printers load, then the list", async () => {
    let answer!: (printers: Printer[]) => void;
    const el = await mount(
      stubApi({
        listPrinters: vi.fn().mockReturnValue(
          new Promise<Printer[]>((resolve) => {
            answer = resolve;
          }),
        ),
      }),
    );
    await openNewProfile(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
    await expect.poll(() => shapes(el)).toBeInstanceOf(HTMLElement);
    expect(loadingLine(el)!.querySelector("wt-spinner")).toBeNull();
    expect(loadingLine(el)!.querySelector("[role=status]")!.textContent!.trim()).toBe(
      t("device_profiles.printers_loading"),
    );
    expect(noPrinters(el)).toBeNull();
    answer([]);
    await vi.waitFor(() => expect(noPrinters(el)).toBeInstanceOf(HTMLElement));
    expect(noPrinters(el)!.textContent!.trim()).toBe(t("printers.no_printers"));
    expect(loadingLine(el)).toBeNull();
  });

  for (const open of ["create", "edit-p1"]) {
    it(`shows a failed printer read as the form's load failure, not as no printers (${open})`, async () => {
      const el = await mount(
        stubApi({ listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-stage=unreachable]") !== null).toBe(true),
      );
      if (open === "create") await openNewProfile(el);
      else await profileAction(el, open);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
      expect(noPrinters(el)).toBeNull();
      expect(loadingLine(el)).toBeNull();
      expect(editorOutage(el)).not.toBeNull();
    });
  }

  it("draws the printer lists and drops the failure once a later read succeeds", async () => {
    const liveData = new LiveData();
    const listPrinters = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const el = await mount(stubApi({ listPrinters, liveData } as Partial<DashboardApi>));
    await openNewProfile(el);
    await flush(el);
    expect(editorOutage(el)).not.toBeNull();
    listPrinters.mockResolvedValue([
      { id: "pr1", name: "Bar", active: true, hasCashDrawer: false } as Printer,
    ]);
    liveData.refresh();
    await vi.waitFor(() =>
      expect(profilePrinterControl(el, "receipt-printers-pr1")).toBeInstanceOf(HTMLElement),
    );
    expect(editorOutage(el)).toBeNull();
    expect(bottom(el)).toBeNull();
    expect(noPrinters(el)).toBeNull();
  });

  it("keeps a later failed printer read on screen when the editor opens", async () => {
    const liveData = new LiveData();
    const listPrinters = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValue({ code: "connection.failed" });
    const el = await mount(stubApi({ listPrinters, liveData } as Partial<DashboardApi>));
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-stage=unreachable]") !== null).toBe(true),
    );
    await openNewProfile(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).not.toBeNull();
    expect(editorOutage(el)).not.toBeNull();
    expect(noPrinters(el)).toBeNull();
  });

  it("keeps a delete refusal in its dialog through a printer read failure", async () => {
    const liveData = new LiveData();
    const listPrinters = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValue({ code: "connection.failed" });
    const el = await mount(
      stubApi({
        listPrinters,
        liveData,
        deleteDeviceProfile: vi.fn().mockRejectedValue({ code: "device_profile.not_found" }),
      } as Partial<DashboardApi>),
    );
    const unreachable = () => el.shadowRoot!.querySelector("[data-stage=unreachable]") !== null;
    await profileAction(el, "delete-p1");
    await userEvent.click(deleteConfirm(el));
    const refusal = page.getByRole("dialog").getByText(codeMessage("device_profile.not_found"));
    await expect.element(refusal).toBeVisible();
    liveData.refresh();
    await vi.waitFor(() => expect(unreachable()).toBe(true));
    expect(listPrinters).toHaveBeenCalledTimes(2);
    await expect.element(refusal).toBeVisible();
    const confirmation = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    const closed = new Promise((resolve) =>
      confirmation.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.click(
      confirmation.shadowRoot!.querySelector<HTMLElement>('[data-test="delete-cancel"]')!,
    );
    await closed;
    await openNewProfile(el);
    await flush(el);
    expect(editorOutage(el)).not.toBeNull();
  });

  it("draws the shapes while a read after a failed one is under way", async () => {
    const liveData = new LiveData();
    const listPrinters = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const el = await mount(stubApi({ listPrinters, liveData } as Partial<DashboardApi>));
    await openNewProfile(el);
    await flush(el);
    expect(loadingLine(el)).toBeNull();
    listPrinters.mockReturnValue(new Promise(() => undefined));
    liveData.refresh();
    await vi.waitFor(() => expect(listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    await expect.poll(() => shapes(el)).toBeInstanceOf(HTMLElement);
    expect(noPrinters(el)).toBeNull();
  });

  it("does not say to add a printer when a refresh of an empty printer list failed", async () => {
    const liveData = new LiveData();
    const listPrinters = vi.fn().mockResolvedValue([]);
    const el = await mount(stubApi({ listPrinters, liveData } as Partial<DashboardApi>));
    await openNewProfile(el);
    await flush(el);
    expect(noPrinters(el)).not.toBeNull();
    listPrinters.mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(editorOutage(el)).not.toBeNull());
    expect(noPrinters(el)).toBeNull();
    listPrinters.mockResolvedValue([]);
    liveData.refresh();
    await vi.waitFor(() => expect(noPrinters(el)).not.toBeNull());
  });

  it("puts a standing read failure back on the list after Cancel", async () => {
    const el = await mount(
      stubApi({ listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    );
    const unreachable = () => el.shadowRoot!.querySelector("[data-stage=unreachable]") !== null;
    await vi.waitFor(() => expect(unreachable()).toBe(true));
    await openNewProfile(el);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(unreachable()).toBe(true);
  });
});

it("service deletion refreshes native profile zones and chooses a permitted starting replacement", async () => {
  const before = currentLocale();
  try {
    setLocale("en");
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await flush(el);
    rename(el, "Retained draft");
    vi.mocked(api.getProfileScopeChoices).mockResolvedValue({
      ...scopeChoices,
      zones: scopeChoices.zones.filter((z) => z.id !== "z1"),
    });
    api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          "[data-test=profile-starting-zone]",
        )!.value,
      ).toBe("z2"),
    );
    expect(el.shadowRoot!.querySelector("[data-test=profile-zone-z1]")).toBeNull();
    const start = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[data-test=profile-starting-zone]",
    )!;
    await start.updateComplete;
    expect(start.shadowRoot!.querySelector("button")!.textContent).toContain("Terrace");
    expect(start.value).toBe("z2");
    expect(
      el
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=profile-name]")!
        .shadowRoot!.querySelector("input")!.value,
    ).toBe("Retained draft");
  } finally {
    setLocale(before);
  }
});
it("service deletion empty zone bound survives a native unrelated save, and the UI Copy request sends no kitchen screens", async () => {
  const before = currentLocale();
  try {
    setLocale("en");
    const kitchen = { ...profiles[1]!, id: "p2" };
    const screens = [
      { profileId: "p2", screens: { pass_monitor: { stationIds: null, zoneIds: [] } } },
    ];
    const writes: [string, unknown][] = [];
    const real = new RealDashboardApi("", async (path, init) => {
      writes.push([String(path), JSON.parse(init.body as string)]);
      return new Response(JSON.stringify({ ...kitchen, id: "copy" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    });
    const api = Object.assign(
      stubApi({
        listDeviceProfiles: vi.fn().mockResolvedValue([kitchen]),
        getDeviceProfile: vi.fn().mockResolvedValue(kitchen),
        listProfileKitchenScreens: vi.fn().mockResolvedValue(screens),
      }),
      {
        createDeviceProfile: vi.fn(real.createDeviceProfile.bind(real)),
        copyDeviceProfile: real.copyDeviceProfile.bind(real),
      },
    );
    const el = await mount(api);
    await profileAction(el, "edit-p2");
    await flush(el);
    const every = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "[data-test=profile-pass-monitor-every-zone]",
    )!;
    await every.updateComplete;
    expect(every.shadowRoot!.querySelector("input")!.checked).toBe(false);
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=profile-name]",
    )!;
    await name.updateComplete;
    await userEvent.fill(
      page.elementLocator(name.shadowRoot!.querySelector("input")!),
      "Renamed kitchen",
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await vi.waitFor(() => expect(api.updateDeviceProfile).toHaveBeenCalledOnce());
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![6]).toBeUndefined();
    await vi.waitFor(() =>
      expect(profileListRoot(el).querySelector("[data-test=duplicate-p2]")).not.toBeNull(),
    );
    await profileAction(el, "duplicate-p2");
    await vi.waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0]![0]).toBe("/management-api/device-profiles/p2/copy");
    expect(writes[0]![1]).toEqual({
      name: "Kitchen (copy)",

      capabilities: [],
      formFactor: "kds",
      inactivityTimeoutSeconds: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
    });
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
  } finally {
    setLocale(before);
  }
});

const scopeBottom = (el: DeviceProfilesScreen) =>
  inScreenOrRow(el, ".form-message")?.textContent?.trim() ?? null;

it("scope reader recovery clears its own refusal", async () => {
  const api = Object.assign(stubApi(), { liveData: new LiveData() });
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await flush(el);
  vi.mocked(api.getProfileScopeChoices).mockRejectedValue({ code: "connection.failed" });
  api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
  await vi.waitFor(() => expect(editorOutage(el)).not.toBeNull());
  vi.mocked(api.getProfileScopeChoices).mockResolvedValue(scopeChoices);
  api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
  await vi.waitFor(() => expect(editorOutage(el)).toBeNull());
});

it("scope reader refusal survives the main list reader recovery", async () => {
  const api = Object.assign(stubApi(), { liveData: new LiveData() });
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await flush(el);
  vi.mocked(api.listPrinters).mockRejectedValue({ code: "server.internal" });
  api.liveData.invalidate([{ type: "printers", id: "pr1" }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
      t("equipment.printers_load_failed"),
    ),
  );
  vi.mocked(api.getProfileScopeChoices).mockRejectedValue({ code: "connection.failed" });
  api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
  await vi.waitFor(() => expect(editorOutage(el)).not.toBeNull());
  vi.mocked(api.listPrinters).mockResolvedValue([]);
  api.liveData.invalidate([{ type: "printers", id: "pr1" }]);
  await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(3));
  await flush(el);
  expect(editorOutage(el)).not.toBeNull();
});

it("scope reader recovery preserves a later action refusal", async () => {
  const api = Object.assign(
    stubApi({
      updateDeviceProfile: vi.fn().mockRejectedValue({ code: "server.internal" }),
    }),
    { liveData: new LiveData() },
  );
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await flush(el);
  vi.mocked(api.getProfileScopeChoices).mockRejectedValue({ code: "connection.failed" });
  api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
  await vi.waitFor(() => expect(editorOutage(el)).not.toBeNull());
  rename(el, "Pending edit");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
  await vi.waitFor(() => expect(scopeBottom(el)).toBe(codeMessage("server.internal")));
  vi.mocked(api.getProfileScopeChoices).mockResolvedValue(scopeChoices);
  api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
  await vi.waitFor(() => expect(api.getProfileScopeChoices).toHaveBeenCalledTimes(3));
  await flush(el);
  expect(scopeBottom(el)).toBe(codeMessage("server.internal"));
});

it("scope opening keeps a newer zone snapshot after the held profile read", async () => {
  const before = currentLocale();
  try {
    setLocale("en");
    let release!: (profile: DeviceProfile) => void;
    const profile = new Promise<DeviceProfile>((resolve) => {
      release = resolve;
    });
    const api = Object.assign(stubApi({ getDeviceProfile: vi.fn(() => profile) }), {
      liveData: new LiveData(),
    });
    const el = await mount(api);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() => expect(api.getProfileScopeChoices).toHaveBeenCalledOnce());
    await flush(el);
    vi.mocked(api.getProfileScopeChoices).mockResolvedValue({
      ...scopeChoices,
      zones: scopeChoices.zones.filter((zone) => zone.id !== "z1"),
    });
    api.liveData.invalidate([{ type: "floor_zones", id: "z1" }]);
    await vi.waitFor(() => expect(api.getProfileScopeChoices).toHaveBeenCalledTimes(3));
    await flush(el);
    release({ ...profiles[0]!, name: "Held profile draft", allowedZoneIds: ["z1", "z2"] });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-starting-zone]")).not.toBeNull(),
    );
    const start = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[data-test=profile-starting-zone]",
    )!;
    await start.updateComplete;
    expect(start.value).toBe("z2");
    expect(start.shadowRoot!.querySelector("button")!.textContent).toContain("Terrace");
    expect(el.shadowRoot!.querySelector("[data-test=profile-zone-z1]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=profile-zone-z2]")).not.toBeNull();
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=profile-name]",
    )!;
    await name.updateComplete;
    expect(name.shadowRoot!.querySelector("input")!.value).toBe("Held profile draft");
  } finally {
    setLocale(before);
  }
});

describe("A182 canvas retirement", () => {
  it("loads profiles and edits their name without reading or selecting a canvas", async () => {
    const listCanvases = vi.fn(async () => []);
    const api = Object.assign(stubApi(), { listCanvases });
    const el = await mount(api);
    expect(listCanvases).not.toHaveBeenCalled();
    await profileAction(el, "edit-p1");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile-canvas]")).toBeNull();
    rename(el, "Fixed counter");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await vi.waitFor(() => expect(api.updateDeviceProfile).toHaveBeenCalled());
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]!.slice(0, 6)).toEqual([
      "p1",
      "Fixed counter",
      ["integrated-card-payment", "open-cash-drawer"],
      "pos",
      null,
      NO_PRINTERS,
    ]);
  });
});

describe("a device profile's address", () => {
  afterEach(() => vi.restoreAllMocks());

  const editingId = (el: DeviceProfilesScreen) =>
    el.shadowRoot!.querySelector("[data-test=editor-form]")?.getAttribute("data-editing-id") ??
    null;

  it.each([
    [0, "equipment", "where"],
    [1, "kitchen", "general"],
  ] as const)(
    "opens and follows linked phone sections for profile %i",
    async (index, first, next) => {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(390, 844);
      const profile = profiles[index]!;
      const address = `/device-profiles/profile/${profile.id}/view`;
      history.replaceState(null, "", `${address}/${first}`);
      const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(profile) });
      const el = await mount(api);
      const section = (key: string) =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
          `wt-disclosure[data-profile-section="${key}"]`,
        );

      await expect.poll(() => section(first)?.open).toBe(true);
      await userEvent.click(section(first)!.shadowRoot!.querySelector("button")!);
      expect(section(first)!.open).toBe(false);
      expect(location.pathname).toBe(`${address}/${first}`);

      history.replaceState(null, "", `${address}/${next}`);
      dispatchEvent(new PopStateEvent("popstate"));
      await expect.poll(() => section(next)?.open).toBe(true);
      expect(api.getDeviceProfile).toHaveBeenCalledTimes(1);
    },
  );

  it("ordinary Edit ignores a tab on the list address", async () => {
    history.replaceState(null, "", "/device-profiles/view/equipment");
    const el = await mount(stubApi());
    await profileAction(el, "edit-p1");
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    expect(el.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "general");
    expect(location.pathname).toBe("/device-profiles/profile/p1");
  });
  it("a field error writes the tab it opens", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1/view/where");
    const el = await mount(stubApi());
    change(el, "profile-name", "");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "general"),
    );
    expect(location.pathname).toBe("/device-profiles/profile/p1/view/general");
  });

  it("opens an explicit tab and follows same-profile addresses without reloading", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1/view/equipment");
    const api = stubApi();
    const el = await mount(api);
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    expect(el.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "equipment");
    await selectProfileTab(el, "who");
    expect(location.pathname).toBe("/device-profiles/profile/p1/view/who");
    history.replaceState(null, "", "/device-profiles/profile/p1/view/where");
    dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "where"),
    );
    expect(api.getDeviceProfile).toHaveBeenCalledTimes(1);
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "where"),
    );
  });
  it.each(["unknown", "where"])("refuses an invalid or unoffered explicit tab %s", async (tab) => {
    history.replaceState(null, "", `/device-profiles/profile/p2/view/${tab}`);
    const el = await mount(stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(profiles[1]) }));
    await vi.waitFor(() =>
      expect(inScreenOrRow(el, '[data-error][role="alert"]')?.textContent).toContain(
        t("device_profiles.setting_unavailable"),
      ),
    );
    expect(el.shadowRoot!.querySelector("wt-tabs")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-target-cancel]")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/device-profiles"));
  });

  it("opens a draggable profile row link and Back restores row focus", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    const row = profileListRoot(el).querySelector('[data-row-key="p1"]')!;
    const links = [
      ...row.querySelectorAll<HTMLAnchorElement>(
        'a[href]:not([aria-hidden="true"]):not(wt-row-actions *)',
      ),
    ];
    expect(links.map((link) => [link.pathname, link.getAttribute("aria-label")])).toEqual([
      ["/device-profiles/profile/p1", `${t("action.edit")}: Front counter`],
    ]);
    const link = links[0]!;
    const push = vi.spyOn(history, "pushState");
    expect(link.draggable).toBe(true);
    await userEvent.click(link, { position: { x: 8, y: 12 } });
    await expect.poll(() => editingId(el)).toBe("p1");
    expect(location.pathname).toBe(link.pathname);
    expect(push).toHaveBeenCalledTimes(1);

    history.back();
    await expect.poll(() => editingId(el)).toBeNull();
    await expect
      .poll(() => profileListRoot(el).activeElement?.getAttribute("href"))
      .toBe("/device-profiles/profile/p1");
    expect(location.pathname).toBe("/device-profiles");
  });

  it("returns keyboard focus to the row menu that opened Edit", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    const edit = profileListRoot(el).querySelector<HTMLElement>("[data-test=edit-p1]")!;
    expect(edit.getAttribute("href")).toBe("/device-profiles/profile/p1");
    expect(edit.textContent?.trim()).toBe(t("action.edit"));
    const actions = edit.closest("wt-row-actions")!;
    await userEvent.click(actions.shadowRoot!.querySelector("button")!);
    await actions.updateComplete;
    edit.focus();
    const push = vi.spyOn(history, "pushState");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => editingId(el)).toBe("p1");
    expect(push).toHaveBeenCalledTimes(1);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await expect.poll(() => location.pathname).toBe("/device-profiles");
    const menu = profileListRoot(el).querySelector('[data-row-key="p1"] wt-row-actions')!;
    const trigger = menu.shadowRoot!.querySelector("button");
    expect(trigger).not.toBeNull();
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  });

  it("opens only the newer row when two profiles are clicked during a pending read", async () => {
    history.replaceState(null, "", "/device-profiles");
    let finish!: (value: DeviceProfile) => void;
    const pending = new Promise<DeviceProfile>((resolve) => {
      finish = resolve;
    });
    const api = stubApi({
      getDeviceProfile: vi.fn((id) => (id === "p1" ? pending : Promise.resolve(profiles[1]!))),
    });
    const el = await mount(api);
    const push = vi.spyOn(history, "pushState");
    await profileAction(el, "edit-p1");
    await profileAction(el, "edit-p2");
    await expect.poll(() => editingId(el)).toBe("p2");
    finish(profiles[0]!);
    await flush(el);
    expect(editingId(el)).toBe("p2");
    expect(push).toHaveBeenCalledTimes(1);
    history.back();
    await expect.poll(() => location.pathname).toBe("/device-profiles");
    expect(editingId(el)).toBeNull();
  });

  it("leaves the profile's name out of the address when Cancel closes its editor", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1");
    const el = await mount();
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    const push = vi.spyOn(history, "pushState");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-cancel]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull(),
    );
    expect(location.pathname).toBe("/device-profiles");
    expect(push).not.toHaveBeenCalled();
  });

  it("leaves the profile's name out of the address when a save closes its editor", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1");
    const api = stubApi();
    const el = await mount(api);
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    rename(el);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull(),
    );
    expect(api.updateDeviceProfile).toHaveBeenCalled();
    expect(location.pathname).toBe("/device-profiles");
  });

  it("closes the editor when Back takes the profile's name out of the address", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1");
    const el = await mount();
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    history.replaceState(null, "", "/device-profiles");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeTruthy();
  });

  it("keeps a new profile's editor when its address comes back from another page", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "New counter");
    await el.updateComplete;
    history.replaceState(null, "", "/profile");
    window.dispatchEvent(new PopStateEvent("popstate"));
    history.replaceState(null, "", "/device-profiles/editor/new");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=profile-name]")
        ?.value,
    ).toBe("New counter");
  });

  it("closes an editor opened from the list when Back takes its name out of the address", async () => {
    history.replaceState(null, "", "/device-profiles");
    const el = await mount();
    await profileAction(el, "edit-p1");
    await vi.waitFor(() => expect(editingId(el)).toBe("p1"));
    history.replaceState(null, "", "/device-profiles");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  });

  it("opens the profile its address names, once", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p2");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const api = stubApi({ getDeviceProfile: vi.fn().mockResolvedValue(profiles[1]) });
    const el = await mount(api);
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-test=editor-form]")?.getAttribute("data-editing-id"),
      ).toBe("p2"),
    );
    expect(api.getDeviceProfile).toHaveBeenCalledTimes(1);
    expect(api.getDeviceProfile).toHaveBeenCalledWith("p2");
    expect(location.pathname).toBe("/device-profiles/profile/p2");
    expect(replace).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    expect(api.getDeviceProfile).toHaveBeenCalledTimes(1);
  });

  it("takes the profile's name out of the address when the profile it names cannot be read", async () => {
    history.replaceState(null, "", "/device-profiles/profile/p1");
    const push = vi.spyOn(history, "pushState");
    const api = stubApi({
      getDeviceProfile: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const el = await mount(api);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy(),
    );
    expect(api.getDeviceProfile).toHaveBeenCalledWith("p1");
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeTruthy();
    expect(location.pathname).toBe("/device-profiles");
    expect(push).not.toHaveBeenCalled();
  });

  it("opens nothing for an address naming no profile", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    history.replaceState(null, "", "/device-profiles/profile/gone");
    const push = vi.spyOn(history, "pushState");
    const api = stubApi();
    const el = await mount(api);
    await vi.waitFor(() => expect(location.pathname).toBe("/device-profiles"));
    expect(api.getDeviceProfile).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
    expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    const refusal = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[data-profile-list] wt-banner[variant="floating-dismissible"]',
      );
    await expect.poll(() => refusal()?.message).toBe("This device profile is no longer available.");
    refusal()!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await expect.poll(refusal).toBeNull();
  });
});

it("draws a failed reload after Duplicate as the table's panel, and Try again reads the list again", async () => {
  const api = stubApi();
  const el = await mount(api);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "server.internal" });
  await profileAction(el, "duplicate-p1");
  await vi.waitFor(() => expect(table.readError?.message).toBe(t("device_profiles.load_failed")));
  expect(api.copyDeviceProfile).toHaveBeenCalledTimes(1);
  expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
  await table.updateComplete;
  vi.mocked(api.listDeviceProfiles).mockResolvedValue([
    ...profiles,
    { ...profiles[0]!, id: "p3", name: "Counter copy" },
  ]);
  profileListRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(table.readError).toBeUndefined());
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(3);
  await flush(el);
  expect(profileListRoot(el).querySelector('[data-row-key="p3"]')).toBeTruthy();
});

it("draws a failed reload after Delete as the table's panel, and Try again reads the list again", async () => {
  const api = stubApi();
  const el = await mount(api);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "server.internal" });
  await profileAction(el, "delete-p1");
  await userEvent.click(deleteConfirm(el));
  await vi.waitFor(() => expect(table.readError?.message).toBe(t("device_profiles.load_failed")));
  expect(api.deleteDeviceProfile).toHaveBeenCalledWith("p1");
  expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
  await table.updateComplete;
  vi.mocked(api.listDeviceProfiles).mockResolvedValue(profiles.slice(1));
  profileListRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(table.readError).toBeUndefined());
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(3);
  await flush(el);
  expect(profileListRoot(el).querySelector('[data-row-key="p1"]')).toBeNull();
});

it("draws a failed reload after Save as the table's panel, and Try again reads the list again", async () => {
  const api = stubApi();
  const el = await mount(api);
  const table = () => el.shadowRoot!.querySelector("wt-data-table")!;
  await profileAction(el, "edit-p1");
  await flush(el);
  rename(el);
  await el.updateComplete;
  vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: "server.internal" });
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
  await vi.waitFor(() => expect(table().readError?.message).toBe(t("device_profiles.load_failed")));
  expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
  expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
  const reads = vi.mocked(api.listDeviceProfiles).mock.calls.length;
  await table().updateComplete;
  vi.mocked(api.listDeviceProfiles).mockResolvedValue([
    { ...profiles[0]!, name: "Renamed" },
    ...profiles.slice(1),
  ]);
  profileListRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(table().readError).toBeUndefined());
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(reads + 1);
  await flush(el);
  expect(profileListRoot(el).querySelector('[data-row-key="p1"]')?.textContent).toContain(
    "Renamed",
  );
  expect(el.shadowRoot!.querySelector("[data-test=editor-form]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-banner[variant=floating-dismissible]")).toBeNull();
});

it("clears the list's panel when the reload after Save succeeds, reading the list once", async () => {
  const api = stubApi();
  vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "server.internal" });
  const el = await mount(api);
  const table = () => el.shadowRoot!.querySelector("wt-data-table")!;
  await vi.waitFor(() => expect(table().readError?.message).toBe(t("device_profiles.load_failed")));
  await openNewProfile(el);
  await el.updateComplete;
  change(el, "profile-name", "Register");
  await el.updateComplete;
  vi.mocked(api.listDeviceProfiles).mockResolvedValue([
    ...profiles,
    { ...profiles[0]!, id: "p9", name: "Register" },
  ]);
  const reads = vi.mocked(api.listDeviceProfiles).mock.calls.length;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
  await vi.waitFor(() => expect(api.createDeviceProfile).toHaveBeenCalledTimes(1));
  await vi.waitFor(() =>
    expect(profileListRoot(el).querySelector('[data-row-key="p9"]')).toBeTruthy(),
  );
  await flush(el);
  expect(table().readError).toBeUndefined();
  expect(profileListRoot(el).querySelector("[data-first-read-failed]")).toBeNull();
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(reads + 1);
});

it("reads the list once when the reload after Save fails", async () => {
  const api = stubApi();
  const el = await mount(api);
  await openNewProfile(el);
  await el.updateComplete;
  change(el, "profile-name", "Register");
  await el.updateComplete;
  vi.mocked(api.listDeviceProfiles).mockRejectedValue({ code: "server.internal" });
  const reads = vi.mocked(api.listDeviceProfiles).mock.calls.length;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
  const table = () => el.shadowRoot!.querySelector("wt-data-table")!;
  await vi.waitFor(() => expect(table().readError?.message).toBe(t("device_profiles.load_failed")));
  await flush(el);
  expect(api.listDeviceProfiles).toHaveBeenCalledTimes(reads + 1);
});

it("clears a duplicate's reload failure when live profiles arrive", async () => {
  const api = Object.assign(stubApi(), { liveData: new LiveData() });
  const el = await mount(api);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  vi.mocked(api.listDeviceProfiles).mockRejectedValueOnce({ code: "connection.failed" });
  await profileAction(el, "duplicate-p1");
  await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
  expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
  api.liveData.refresh();
  await vi.waitFor(() => expect(api.listDeviceProfiles).toHaveBeenCalledTimes(3));
  await flush(el);
  expect(table.readError).toBeUndefined();
  expect(inScreenOrRow(el, "[role=alert]")).toBeNull();
});

let receivedLocale: string;
beforeEach(() => {
  receivedLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(receivedLocale));

it("keeps a card-reader load refusal through live profiles", async () => {
  const api = Object.assign(
    stubApi({ listReaders: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    { liveData: new LiveData() },
  );
  const el = await mount(api);
  await profileAction(el, "edit-p1");
  await vi.waitFor(() => expect(editorOutage(el)).not.toBeNull());
  api.liveData.refresh();
  await vi.waitFor(() => expect(api.listDeviceProfiles).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(editorOutage(el)).not.toBeNull();
});

describe("the editor's message in a short scroller", () => {
  it("lies directly above the held Save row and in view after a refusal", async () => {
    const el = await mount(stubApi());
    await openNewProfile(el);
    await el.updateComplete;
    change(el, "profile-name", "   ");
    toggle(el, "cap-take-cash", false);
    await el.updateComplete;
    const scroller = el.parentElement!;
    scroller.style.height = "300px";
    scroller.style.overflow = "auto";
    scroller.scrollTop = 0;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
    await flush(el);
    const row = el.shadowRoot!.querySelector("wt-form-actions")!;
    await row.updateComplete;
    const alert = inScreenOrRow(el, "[role=alert]")!;
    expect(alert.textContent!.trim()).toBe("1 campo no es válido.");
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    const view = scroller.getBoundingClientRect();
    const message = alert.getBoundingClientRect();
    const save = el.shadowRoot!.querySelector("[data-test=profile-save]")!.getBoundingClientRect();
    expect(save.bottom).toBeLessThanOrEqual(view.bottom + 0.5);
    expect(message.top).toBeGreaterThanOrEqual(view.top);
    expect(message.bottom).toBeLessThanOrEqual(save.top);
    expect(save.top - message.bottom).toBeLessThan(save.height);
  });
});

describe("the Printers and card readers tab draws each list the same way in every state", () => {
  const never = () => vi.fn().mockReturnValue(new Promise<Printer[]>(() => {}));
  const toEquipment = async (api: DashboardApi) => {
    const el = await mount(api);
    await openNewProfile(el);
    await flush(el);
    await selectProfileTab(el, "equipment");
    await flush(el);
    return el;
  };
  const loadingView = profilePrinterLoading;
  /** The nearest element round `inner` that draws an outline. */
  const frameOf = (inner: Element) => {
    for (let node: Element | null = inner; node; node = node.parentElement)
      if (getComputedStyle(node).borderTopWidth !== "0px") return node;
    return null;
  };
  const filledFrame = async () => {
    const el = await toEquipment(
      stubApi({
        listPrinters: vi
          .fn()
          .mockResolvedValue([
            { id: "pr1", name: "Bar", active: true, hasCashDrawer: false } as Printer,
          ]),
      }),
    );
    await vi.waitFor(() =>
      expect(profilePrinterTable(el)?.shadowRoot?.querySelector(".scroll")).toBeInstanceOf(
        HTMLElement,
      ),
    );
    const table = profilePrinterTable(el)!;
    const frame = table.shadowRoot!.querySelector(".scroll")!;
    const style = getComputedStyle(frame);
    const { left, width } = frame.getBoundingClientRect();
    const look = {
      border: style.borderTopWidth,
      colour: style.borderTopColor,
      radius: style.borderTopLeftRadius,
      background: getComputedStyle(table.shadowRoot!.querySelector("table")!).backgroundColor,
      left,
      width,
    };
    cleanupWidgets();
    return look;
  };
  const looksLike = (frame: Element | null, filled: Awaited<ReturnType<typeof filledFrame>>) => {
    expect(frame).not.toBeNull();
    const style = getComputedStyle(frame!);
    const { left, width } = frame!.getBoundingClientRect();
    expect({
      border: style.borderTopWidth,
      colour: style.borderTopColor,
      radius: style.borderTopLeftRadius,
      background: style.backgroundColor,
    }).toEqual({
      border: filled.border,
      colour: filled.colour,
      radius: filled.radius,
      background: filled.background,
    });
    expect(left).toBeCloseTo(filled.left);
    expect(width).toBeCloseTo(filled.width);
  };
  const within = (inner: Element, frame: Element) => {
    const box = inner.getBoundingClientRect();
    const outer = frame.getBoundingClientRect();
    const border = parseFloat(getComputedStyle(frame).borderLeftWidth);
    expect(box.left).toBeGreaterThanOrEqual(outer.left + border - 0.5);
    expect(box.right).toBeLessThanOrEqual(outer.right - border + 0.5);
    expect(box.top).toBeGreaterThanOrEqual(outer.top + border - 0.5);
    expect(box.bottom).toBeLessThanOrEqual(outer.bottom - border + 0.5);
  };

  it("keeps the Printers heading above the grey shapes while the printers load", async () => {
    const el = await toEquipment(stubApi({ listPrinters: never() }));
    await expect
      .poll(() => loadingView(el)?.querySelector("wt-placeholder") ?? null)
      .toBeInstanceOf(HTMLElement);
    const heading = [...el.shadowRoot!.querySelectorAll(".equipment-heading")].find(
      (node) => node.textContent!.trim() === t("nav.printers"),
    );
    expect(heading).toBeDefined();
    expect(
      heading!.compareDocumentPosition(profilePrinterTable(el)!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("says there are no printers yet inside a frame like the filled list's", async () => {
    const filled = await filledFrame();
    const el = await toEquipment(stubApi());
    const sentence = () => profileNoPrinters(el);
    await vi.waitFor(() => expect(sentence()).toBeInstanceOf(HTMLElement));
    expect(sentence()!.textContent!.trim()).toBe(t("printers.no_printers"));
    const frame = frameOf(sentence()!)!;
    looksLike(frame, filled);
    within(sentence()!, frame);
  });

  for (const width of [1280, 390])
    it(`centres no card readers under the printer list, as wide as its frame (${width} px)`, async () => {
      await page.viewport(width, 900);
      onTestFinished(() => page.viewport(1280, 900));
      const el = await toEquipment(stubApi());
      const readers = () => el.shadowRoot!.querySelector("[data-test=no-profile-readers]");
      await vi.waitFor(() =>
        expect(readers()?.shadowRoot?.querySelector(".empty-read-message")).toBeTruthy(),
      );
      await vi.waitFor(() => expect(profileNoPrinters(el)).toBeInstanceOf(HTMLElement));
      const box = readers()!.getBoundingClientRect();
      const frame = profilePrinterTable(el)!.getBoundingClientRect();
      expect(box.left).toBeCloseTo(frame.left);
      expect(box.width).toBeCloseTo(frame.width);
    });

  for (const width of [1280, 390])
    it(`frames no card readers like no printers, the Card readers link centred under the sentence (${width} px)`, async () => {
      await page.viewport(width, 900);
      onTestFinished(() => page.viewport(1280, 900));
      const el = await toEquipment(stubApi());
      el.canOpenReaders = true;
      const readers = () => el.shadowRoot!.querySelector("[data-test=no-profile-readers]");
      const sentence = () =>
        readers()?.shadowRoot?.querySelector<HTMLElement>(".empty-read-message") ?? null;
      const link = () => readers()?.querySelector<HTMLElement>("a[href='/payments']") ?? null;
      await vi.waitFor(() => expect(sentence()).toBeInstanceOf(HTMLElement));
      await vi.waitFor(() => expect(link()).toBeInstanceOf(HTMLElement));
      await vi.waitFor(() => expect(profileNoPrinters(el)).toBeInstanceOf(HTMLElement));
      expect(sentence()!.textContent!.trim()).toBe(t("device_profiles.readers_empty"));
      const frame = frameOf(sentence()!);
      expect(frame).not.toBeNull();
      const printers = frameOf(profileNoPrinters(el)!)!;
      const look = (node: Element) => {
        const style = getComputedStyle(node);
        const { left, width } = node.getBoundingClientRect();
        return {
          border: style.borderTopWidth,
          colour: style.borderTopColor,
          radius: style.borderTopLeftRadius,
          background: style.backgroundColor,
          left: Math.round(left),
          width: Math.round(width),
        };
      };
      expect(look(frame!)).toEqual(look(printers));
      within(sentence()!, frame!);
      within(link()!, frame!);
      const said = sentence()!.getBoundingClientRect();
      const linked = link()!.getBoundingClientRect();
      expect(linked.top).toBeGreaterThanOrEqual(said.bottom - 0.5);
      expect(linked.left + linked.width / 2).toBeCloseTo(said.left + said.width / 2, 0);
    });
});
