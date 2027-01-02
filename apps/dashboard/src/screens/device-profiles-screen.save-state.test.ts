import { EMPTY_REQUIRED } from "@waitron/ui";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import {
  counterProfileFlags,
  openNewProfile,
  selectProfileTab,
  profileAction,
  profileKitchenChoice,
  profilePrinterControl,
} from "../testing/profile-table.js";
import { LitElement, html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary } from "../api/staff-api.js";
import type { ReaderRow } from "../api/payments-api.js";
import type { Printer } from "../api/printing-api.js";
import type { DeviceProfile, ProfileReaderList, ProfileScopeChoices } from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
import "./device-profiles-screen.js";
import type { DeviceProfilesScreen } from "./device-profiles-screen.js";

/** Finds `selector` in the screen, or in the editor's Save row, which draws the form's message. */
function inScreenOrRow(el: DeviceProfilesScreen, selector: string): Element | null {
  return (
    el.shadowRoot!.querySelector(selector) ??
    el.shadowRoot!.querySelector("wt-form-actions")?.shadowRoot?.querySelector(selector) ??
    null
  );
}

afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

const printer = (id: string, name: string, extra: Partial<Printer> = {}): Printer => ({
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
});
const printers = [
  printer("pr1", "Counter"),
  printer("pr2", "Kitchen"),
  printer("pr3", "Terrace"),
  printer("pr4", "Drawer", { hasCashDrawer: true }),
  printer("pr5", "Side counter", { hasCashDrawer: true }),
  printer("pr-old", "Old"),
];

const readers: ReaderRow[] = [
  {
    printsOwnSlipAutomatically: false,
    id: "r1",
    provider: "acme",
    name: "Counter",
    active: true,
    canEnable: true,
    profiles: [],
    usedBy: [],
  },
  {
    printsOwnSlipAutomatically: false,
    id: "r2",
    provider: "acme",
    name: "Terrace",
    active: true,
    canEnable: true,
    profiles: [],
    usedBy: [],
  },
  {
    printsOwnSlipAutomatically: false,
    id: "r-off",
    provider: "acme",
    name: "Old",
    active: false,
    canEnable: true,
    profiles: [],
    usedBy: [],
  },
];
const storedReaders: ProfileReaderList = { readerIds: ["r-off", "r1"], defaultReaderId: "r1" };

const station = (id: string, name: string, active = true): Station => ({
  id,
  name,
  active,
  isDefault: false,
  showsRestOfOrder: false,
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
});

const person = (
  personId: string,
  displayName: string,
  role: "staff" | "supervisor" | "manager" | "admin",
) =>
  ({
    personId,
    displayName,
    roleIds: [role],
    status: "active",
    hasPassword: true,
    hasTotp: false,
    email: null,
  }) satisfies PersonSummary;

const scopeChoices: ProfileScopeChoices = {
  departments: [
    { id: "d1", name: "Restaurant", active: true },
    { id: "d2", name: "Bar", active: true },
  ],
  zones: [
    { id: "z1", name: "Dining room", departmentId: "d1", active: true },
    { id: "z2", name: "Terrace", departmentId: "d1", active: true },
    { id: "z4", name: "Old counter", departmentId: "d1", active: false },
    { id: "z5", name: "Counter", departmentId: "d2", active: true },
  ],
};

// Every field the editor shows holds something, in the shapes the server returns.
const till: DeviceProfile = {
  id: "p1",
  name: "Front counter",

  // Not in the form's order.
  capabilities: ["take-orders", "show-station", "integrated-card-payment"],
  formFactor: "pos",
  // A minute and a half: the form shows a fraction.
  inactivityTimeoutSeconds: 90,
  receiptPrinterIds: ["pr2", "pr1"],
  paymentSlipPrinterIds: ["pr-old", "pr1"],
  cashDrawerPrinterIds: ["pr4"],
  receiptPrinterDefaultId: "pr1",
  paymentSlipPrinterDefaultId: "pr-old",
  cashDrawerPrinterDefaultId: "pr4",
  invoicePrinterIds: ["pr1", "pr2"],
  invoicePrinterDefaultId: "pr1",
  startingScreen: "show-station",
  departmentId: "d1",
  // z4 is switched off since, and was the starting zone: the form shows z2 alone, starting there.
  allowedZoneIds: ["z4", "z2"],
  startingZoneId: "z4",
  admittedStaffRoleIds: ["job-waiter"],
};
const kds: DeviceProfile = {
  ...till,
  id: "p2",
  name: "Kitchen",

  capabilities: ["show-station", "prepare-orders"],
  formFactor: "kds",
  inactivityTimeoutSeconds: null,
  receiptPrinterIds: ["pr1"],
  paymentSlipPrinterIds: [],
  cashDrawerPrinterIds: [],
  receiptPrinterDefaultId: null,
  paymentSlipPrinterDefaultId: null,
  cashDrawerPrinterDefaultId: null,
  invoicePrinterIds: [],
  invoicePrinterDefaultId: null,
  startingScreen: null,
  departmentId: null,
  allowedZoneIds: null,
  startingZoneId: null,
  admittedStaffRoleIds: ["job-waiter", "job-chef"],
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listDeviceProfiles: vi.fn().mockResolvedValue([till, kds]),
    getDeviceProfile: vi.fn(async (id: string) => (id === "p2" ? kds : till)),
    createDeviceProfile: vi.fn().mockResolvedValue({ ...till, id: "p9" }),
    updateDeviceProfile: vi.fn().mockResolvedValue(till),
    deleteDeviceProfile: vi.fn().mockResolvedValue(undefined),

    listPrinters: vi.fn().mockResolvedValue(printers),
    listPagePrinters: vi.fn().mockResolvedValue([]),
    listStations: vi
      .fn()
      .mockResolvedValue([
        station("s1", "Kitchen"),
        station("s2", "Griddle"),
        station("s-off", "Oven", false),
      ]),
    listProfileKitchenScreens: vi.fn().mockResolvedValue([
      { profileId: "p1", screens: { station: { stationIds: null, zoneIds: null } } },
      {
        profileId: "p2",
        screens: {
          station: { stationIds: ["s-off", "s1"], zoneIds: null },
        },
      },
    ]),
    getProfileScopeChoices: vi.fn().mockResolvedValue(scopeChoices),
    listJobRoles: vi.fn().mockResolvedValue([
      { id: "job-waiter", name: "Waiter", colour: "grey", position: 0 },
      { id: "job-chef", name: "Chef", colour: "grey", position: 1 },
    ]),
    listStaff: vi
      .fn()
      .mockResolvedValue([person("pe-ana", "Ann", "staff"), person("pe-luis", "Lewis", "manager")]),
    listReaders: vi.fn().mockResolvedValue(readers),
    getProfileReaders: vi.fn(async (id: string) =>
      id === "p1" ? storedReaders : { readerIds: [], defaultReaderId: null },
    ),
    ...overrides,
  } as unknown as DashboardApi;
}

const q = <T extends HTMLElement = HTMLElement>(el: DeviceProfilesScreen, test: string) =>
  el.shadowRoot!.querySelector<T>(`[data-test=${test}]`) ??
  el
    .shadowRoot!.querySelector("wt-data-table")
    ?.shadowRoot?.querySelector<T>(`[data-test=${test}]`) ??
  profilePrinterControl<T>(el, test);
const save = (el: DeviceProfilesScreen) =>
  q<HTMLElementTagNameMap["wt-button"]>(el, "profile-save")!;

async function settle(el: DeviceProfilesScreen) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function state(el: DeviceProfilesScreen) {
  await el.updateComplete;
  const button = save(el);
  await button.updateComplete;
  return {
    variant: button.variant,
    disabled: button.disabled,
    innerDisabled: button.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };
const blocked = { variant: "primary", disabled: true, innerDisabled: true };

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** A real pointer press on Save's inner button once it has stopped moving; `force` presses a
 * disabled one too. */
async function press(el: DeviceProfilesScreen) {
  const button = save(el).shadowRoot!.querySelector("button")!;
  let before = "";
  for (;;) {
    await frame();
    const now = JSON.stringify(button.getBoundingClientRect());
    if (now === before) break;
    before = now;
  }
  await userEvent.click(page.elementLocator(button), { force: true });
  await settle(el);
}

async function typeName(el: DeviceProfilesScreen, value: string) {
  await selectProfileTab(el, "general");
  const field = q<HTMLElementTagNameMap["wt-input"]>(el, "profile-name")!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

async function change(el: DeviceProfilesScreen, test: string, value: string | boolean) {
  const control = q(el, test)!;
  if (
    control instanceof HTMLInputElement &&
    control.dataset.printerJob &&
    typeof value === "boolean"
  ) {
    if (control.checked !== value) control.click();
    await el.updateComplete;
    return;
  }
  control.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: typeof value === "boolean" ? { checked: value } : { value },
    }),
  );
  await el.updateComplete;
}

async function click(el: DeviceProfilesScreen, test: string) {
  q(el, test)!.click();
  await el.updateComplete;
}

/** Nothing a press of an untouched Save could have shown: no field error and no bottom message. */
function noComplaint(el: DeviceProfilesScreen) {
  for (const field of el.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>(
    "wt-input, wt-combobox",
  ))
    expect(field.error ?? "").toBe("");
  expect(el.shadowRoot!.querySelector(".error")).toBeNull();
  expect(inScreenOrRow(el, ".form-message")?.textContent?.trim() ?? "").toBe("");
}

async function openEdit(id = "p1", api: DashboardApi = stubApi()) {
  const { el } = await mountWidget<DeviceProfilesScreen>("dashboard-device-profiles-screen", {
    api,
  });
  await vi.waitFor(() => expect(q(el, `edit-${id}`)).not.toBeNull());
  await profileAction(el, `edit-${id}`);
  await vi.waitFor(() => expect(q(el, "profile-save")).not.toBeNull());
  // The readers arrive on their own read; Save covers them once they are there.
  if (id === "p1") await vi.waitFor(() => expect(q(el, "profile-reader-r1")).not.toBeNull());
  await settle(el);
  return { el, api };
}

async function openCreate(api: DashboardApi = stubApi()) {
  const { el } = await mountWidget<DeviceProfilesScreen>("dashboard-device-profiles-screen", {
    api,
  });
  await vi.waitFor(() => expect(q(el, "create")).not.toBeNull());
  await openNewProfile(el);
  await vi.waitFor(() => expect(q(el, "profile-save")).not.toBeNull());
  await vi.waitFor(() => expect(api.getProfileScopeChoices).toHaveBeenCalled());
  await settle(el);
  return { el, api };
}

const checked = (el: DeviceProfilesScreen, test: string) =>
  q<HTMLElement & { checked: boolean }>(el, test)!.checked;
const value = (el: DeviceProfilesScreen, test: string) =>
  q<HTMLElement & { value: string }>(el, test)!.value;

describe("the device profile editor's Save", () => {
  it("opens a till profile with every field filled and Save quiet, and a press sends nothing", async () => {
    const { el, api } = await openEdit();
    expect(value(el, "profile-name")).toBe("Front counter");
    expect(q(el, "profile-form-factor")?.querySelector("dd")?.textContent).toBe(
      t("device_profiles.kind.pos"),
    );
    expect(value(el, "profile-inactivity")).toBe("1.5");
    expect(value(el, "profile-department")).toBe("d1");
    expect(checked(el, "profile-every-zone")).toBe(false);
    expect(checked(el, "profile-zone-z2")).toBe(true);
    expect(checked(el, "profile-zone-z1")).toBe(false);
    expect(value(el, "profile-starting-zone")).toBe("z2");
    expect(checked(el, "profile-role-job-waiter")).toBe(true);
    expect(checked(el, "profile-role-job-chef")).toBe(false);
    expect(profileKitchenChoice(el, "station")?.getAttribute("aria-checked")).toBe("true");
    expect(value(el, "profile-starting-screen")).toBe("show-station");
    expect(checked(el, "payment-slip-printers-pr-old")).toBe(true);
    expect(q(el, "receipt-printers-current-pr1")).not.toBeNull();
    expect(q(el, "payment-slip-printers-current-pr-old")).not.toBeNull();
    expect(checked(el, "cash-drawer-printers-pr4")).toBe(true);
    expect(q(el, "invoice-printers-current-pr1")).not.toBeNull();
    expect(checked(el, "profile-reader-r-off")).toBe(true);
    expect(value(el, "profile-readers-default")).toBe("r1");
    expect(await state(el)).toEqual(quiet);
    await press(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "editor-form")).not.toBeNull();
    noComplaint(el);
  });

  it.each(["en", "es"] as const)(
    "shows a profile's missing active zone on open in %s and holds Save until repaired",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const profile = { ...till, allowedZoneIds: ["z4"], startingZoneId: "z4" };
        const { el, api } = await openEdit(
          "p1",
          stubApi({
            getDeviceProfile: vi.fn().mockResolvedValue(profile),
          }),
        );
        const zoneError = () => q(el, "profile-zones")?.getAttribute("aria-invalid");
        const bottom = () => inScreenOrRow(el, ".form-message")?.textContent?.trim();
        expect(zoneError()).toBe("true");
        expect(bottom()).toBe(invalidFieldsMessage(2, locale));
        expect(await state(el)).toEqual(quiet);
        await press(el);
        expect(api.updateDeviceProfile).not.toHaveBeenCalled();
        await change(el, "profile-reader-r2", true);
        expect(await state(el)).toEqual(blocked);
        q(el, "profile-save")!.click();
        await settle(el);
        expect(api.updateDeviceProfile).not.toHaveBeenCalled();
        await change(el, "profile-reader-r2", false);
        expect(await state(el)).toEqual(quiet);
        expect(zoneError()).toBe("true");
        await typeName(el, "Front counter 2");
        expect(await state(el)).toEqual(blocked);
        q(el, "profile-save")!.click();
        await settle(el);
        expect(api.updateDeviceProfile).not.toHaveBeenCalled();
        await change(el, "profile-zone-z1", true);
        expect(zoneError()).toBeNull();
        expect(bottom() ?? "").toBe("");
        expect(value(el, "profile-starting-zone")).toBe("z1");
        expect(await state(el)).toEqual(ready);
        await press(el);
        expect(api.updateDeviceProfile).toHaveBeenCalledWith("p1", {
          name: "Front counter 2",
          departmentId: "d1",
          allowedZoneIds: ["z1"],
          startingZoneId: "z1",
        });
        await vi.waitFor(() => expect(q(el, "editor-form")).toBeNull());
      } finally {
        setLocale(previous);
      }
    },
  );

  it("marks zones when an every-zone profile's department has no active zone left", async () => {
    const { el } = await openEdit(
      "p1",
      stubApi({
        getDeviceProfile: vi.fn().mockResolvedValue({
          ...till,
          allowedZoneIds: null,
          startingZoneId: "z1",
        }),
        getProfileScopeChoices: vi.fn().mockResolvedValue({
          ...scopeChoices,
          zones: scopeChoices.zones.map((zone) =>
            zone.departmentId === "d1" ? { ...zone, active: false } : zone,
          ),
        }),
      }),
    );
    expect(q(el, "profile-zones-error")?.textContent?.trim()).toBe(
      t("device_profiles.err_department_no_zones"),
    );
    expect(await state(el)).toEqual(quiet);
    await change(el, "profile-department", "d2");
    expect(q(el, "profile-zones-error")).toBeNull();
    expect(value(el, "profile-starting-zone")).toBe("z5");
    expect(await state(el)).toEqual(ready);
  });

  it.each(["en", "es"] as const)(
    "keeps a profile with an active zone quiet and unmarked in %s",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el } = await openEdit();
        expect(await state(el)).toEqual(quiet);
        noComplaint(el);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("opens a kitchen profile with a deleted station hidden and its live choice quiet, and a press sends nothing", async () => {
    const { el, api } = await openEdit("p2");
    expect(q(el, "profile-station-screen-station-s-off")).toBeNull();
    expect(checked(el, "profile-station-screen-station-s1")).toBe(true);
    expect(checked(el, "profile-station-screen-every-station")).toBe(false);
    expect(profileKitchenChoice(el, "station")?.getAttribute("aria-checked")).toBe("true");
    expect(await state(el)).toEqual(quiet);
    await press(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    expect(q(el, "editor-form")).not.toBeNull();
    noComplaint(el);
  });

  it("opens a new profile quiet once the venue's only department is filled in, and an untouched press marks no field", async () => {
    const api = stubApi({
      getProfileScopeChoices: vi.fn().mockResolvedValue({
        departments: [scopeChoices.departments[0]!],
        zones: scopeChoices.zones.filter((zone) => zone.departmentId === "d1"),
      }),
    });
    const { el } = await openCreate(api);
    expect(value(el, "profile-department")).toBe("d1");
    expect(value(el, "profile-starting-zone")).toBe("z1");
    expect(await state(el)).toEqual(quiet);
    await press(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    noComplaint(el);
    await typeName(el, "Waiter");
    expect(await state(el)).toEqual(ready);
    await press(el);
    expect(api.createDeviceProfile).toHaveBeenCalledWith(
      "Waiter",

      counterProfileFlags,
      "pos",
      null,
      { receiptPrinterIds: [], paymentSlipPrinterIds: [] },
      { departmentId: "d1", allowedZoneIds: null, startingZoneId: "z1" },
    );
  });

  it("retries a new profile without the deleted reader and never reads an unsaved profile", async () => {
    const { el, api } = await openCreate();
    await typeName(el, "Counter");
    await change(el, "profile-department", "d1");
    await change(el, "profile-reader-r2", true);
    vi.mocked(api.createDeviceProfile).mockRejectedValueOnce({ code: "reader.not_found" });
    vi.mocked(api.listReaders).mockResolvedValueOnce([]);
    await press(el);
    const writes = vi.mocked(api.createDeviceProfile).mock.calls;
    expect(writes[0]?.[5]).toMatchObject({ readerIds: ["r2"], defaultReaderId: null });
    await vi.waitFor(() => expect(q(el, "profile-reader-r2")).toBeNull());
    expect(api.getProfileReaders).not.toHaveBeenCalled();
    expect(await state(el)).toEqual(ready);
    await press(el);
    expect(writes[1]?.[0]).toBe("Counter");
    expect(writes[1]?.[5]).not.toHaveProperty("readerIds");
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(q(el, "editor-form")).toBeNull());
  });

  it("opens a new profile quiet where the venue has several departments", async () => {
    const { el, api } = await openCreate();
    expect(value(el, "profile-department")).toBe("");
    expect(await state(el)).toEqual(quiet);
    await press(el);
    expect(api.createDeviceProfile).not.toHaveBeenCalled();
    noComplaint(el);
  });

  it("wakes on a name edit and goes quiet when the name is typed back, spaces around it too", async () => {
    const { el } = await openEdit();
    await typeName(el, "Front counter 2");
    expect(await state(el)).toEqual(ready);
    await typeName(el, "Front counter");
    expect(await state(el)).toEqual(quiet);
    await typeName(el, " Front counter ");
    expect(await state(el)).toEqual(quiet);
  });

  const tillEdits: [
    string,
    (el: DeviceProfilesScreen) => Promise<void>,
    (el: DeviceProfilesScreen) => Promise<void>,
  ][] = [
    [
      "the inactivity minutes",
      (el) => change(el, "profile-inactivity", "2"),
      (el) => change(el, "profile-inactivity", "1,5"),
    ],
    [
      "an action",
      (el) => change(el, "cap-take-cash", true),
      (el) => change(el, "cap-take-cash", false),
    ],
    [
      "the schedule",
      (el) => change(el, "cap-show-schedule", true),
      (el) => change(el, "cap-show-schedule", false),
    ],
    [
      "the starting screen",
      (el) => change(el, "profile-starting-screen", ""),
      (el) => change(el, "profile-starting-screen", "show-station"),
    ],
    [
      "a zone",
      (el) => change(el, "profile-zone-z1", true),
      (el) => change(el, "profile-zone-z1", false),
    ],
    [
      "a role",
      (el) => change(el, "profile-role-job-chef", true),
      (el) => change(el, "profile-role-job-chef", false),
    ],
    [
      "a receipt printer",
      (el) => change(el, "receipt-printers-pr3", true),
      (el) => change(el, "receipt-printers-pr3", false),
    ],
    [
      "the receipt default",
      (el) => click(el, "receipt-printers-default-pr2"),
      (el) => click(el, "receipt-printers-default-pr1"),
    ],
    [
      "a slip printer",
      (el) => change(el, "payment-slip-printers-pr1", false),
      (el) => change(el, "payment-slip-printers-pr1", true),
    ],
    [
      "the drawer list",
      (el) => change(el, "cash-drawer-printers-pr5", true),
      (el) => change(el, "cash-drawer-printers-pr5", false),
    ],
    [
      "an invoice printer",
      (el) => change(el, "invoice-printers-pr3", true),
      (el) => change(el, "invoice-printers-pr3", false),
    ],
    [
      "the invoice default",
      (el) => click(el, "invoice-printers-default-pr2"),
      (el) => click(el, "invoice-printers-default-pr1"),
    ],
    [
      "a card reader",
      (el) => change(el, "profile-reader-r2", true),
      (el) => change(el, "profile-reader-r2", false),
    ],
    [
      "the default reader",
      (el) => change(el, "profile-readers-default", "r-off"),
      (el) => change(el, "profile-readers-default", "r1"),
    ],
  ];
  it.each(tillEdits)(
    "wakes on %s and goes quiet when it is put back",
    async (_name, edit, undo) => {
      const { el } = await openEdit();
      await edit(el);
      expect(await state(el)).toEqual(ready);
      await undo(el);
      expect(await state(el)).toEqual(quiet);
    },
  );

  it("wakes on another department", async () => {
    const { el } = await openEdit();
    await change(el, "profile-department", "d2");
    expect(await state(el)).toEqual(ready);
  });

  it.each([["a station", "profile-station-screen-station-s2"]])(
    "on a kitchen profile, wakes on %s and goes quiet when it is unticked",
    async (_name, test) => {
      const { el } = await openEdit("p2");
      await change(el, test, true);
      expect(await state(el)).toEqual(ready);
      await change(el, test, false);
      expect(await state(el)).toEqual(quiet);
    },
  );

  it("on a kitchen profile, wakes when the board changes and goes quiet when it is restored", async () => {
    const { el } = await openEdit("p2");
    profileKitchenChoice(el, "pass")!.click();
    expect(await state(el)).toEqual(ready);
    profileKitchenChoice(el, "station")!.click();
    expect(await state(el)).toEqual(quiet);
  });

  it("on a till, wakes on its Station list going to chosen stations and goes quiet when Every station is back", async () => {
    const { el } = await openEdit(
      "p1",
      stubApi({
        listProfileKitchenScreens: vi
          .fn()
          .mockResolvedValue([
            { profileId: "p1", screens: { station: { stationIds: null, zoneIds: null } } },
          ]),
      }),
    );
    await change(el, "profile-station-screen-every-station", false);
    expect(await state(el)).toEqual(ready);
    await change(el, "profile-station-screen-every-station", true);
    expect(await state(el)).toEqual(quiet);
  });

  it("on a till, wakes on a pass monitor and goes quiet when it is switched off", async () => {
    const { el } = await openEdit(
      "p1",
      stubApi({
        getDeviceProfile: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: ["take-orders"], startingScreen: null }),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([]),
      }),
    );
    profileKitchenChoice(el, "pass_monitor")!.click();
    expect(await state(el)).toEqual(ready);
    profileKitchenChoice(el, "")!.click();
    expect(await state(el)).toEqual(quiet);
  });

  it("on a kitchen profile, wakes on the pass monitor's other-stations switch, quiets when it is back, and sends it inside that entry", async () => {
    const { el, api } = await openEdit(
      "p2",
      stubApi({
        listProfileKitchenScreens: vi
          .fn()
          .mockResolvedValue([
            { profileId: "p2", screens: { pass_monitor: { stationIds: null, zoneIds: null } } },
          ]),
      }),
    );
    expect(checked(el, "profile-pass-monitor-other-stations")).toBe(true);
    expect(await state(el)).toEqual(quiet);
    await change(el, "profile-pass-monitor-other-stations", false);
    expect(await state(el)).toEqual(ready);
    await change(el, "profile-pass-monitor-other-stations", true);
    expect(await state(el)).toEqual(quiet);
    await change(el, "profile-pass-monitor-other-stations", false);
    await press(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]![1]).toEqual({
      kitchenScreens: {
        pass_monitor: { stationIds: null, zoneIds: null, showNonPassStations: false },
      },
    });
  });

  it("on a till, wakes on the pass screen's other-stations switch and goes quiet when it is back on", async () => {
    const passTill: DeviceProfile = { ...till, capabilities: [...till.capabilities, "show-expo"] };
    const { el } = await openEdit(
      "p1",
      stubApi({
        listProfileKitchenScreens: vi
          .fn()
          .mockResolvedValue([
            { profileId: "p1", screens: { pass: { stationIds: null, zoneIds: null } } },
          ]),
        listDeviceProfiles: vi.fn().mockResolvedValue([passTill, kds]),
        getDeviceProfile: vi.fn(async (id: string) => (id === "p2" ? kds : passTill)),
      }),
    );
    expect(checked(el, "profile-pass-screen-other-stations")).toBe(true);
    expect(await state(el)).toEqual(quiet);
    await change(el, "profile-pass-screen-other-stations", false);
    expect(await state(el)).toEqual(ready);
    await change(el, "profile-pass-screen-other-stations", true);
    expect(await state(el)).toEqual(quiet);
  });

  it("sends nothing and marks nothing when an untouched Save's host is clicked", async () => {
    const { el, api } = await openEdit();
    save(el).click();
    await settle(el);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
    noComplaint(el);
  });

  it("after one name edit, sends only the edit, and closes", async () => {
    const { el, api } = await openEdit();
    await typeName(el, "Front counter 2");
    await press(el);
    expect(vi.mocked(api.updateDeviceProfile).mock.calls).toEqual([
      ["p1", { name: "Front counter 2" }],
    ]);
    await vi.waitFor(() => expect(q(el, "editor-form")).toBeNull());
  });

  it("saves a change to the card readers alone in the profile request", async () => {
    const { el, api } = await openEdit();
    await change(el, "profile-reader-r2", true);
    await press(el);
    await vi.waitFor(() => expect(q(el, "editor-form")).toBeNull());
    expect(api.updateDeviceProfile).toHaveBeenCalledExactlyOnceWith("p1", {
      readerIds: ["r-off", "r1", "r2"],
      defaultReaderId: "r1",
    });
  });

  it("keeps the editor open with Save ready on an edit made while the save is in flight, and the sent value typed back quiets it", async () => {
    let answer!: (profile: DeviceProfile) => void;
    const api = stubApi({
      updateDeviceProfile: vi.fn(
        () =>
          new Promise<DeviceProfile>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const { el } = await openEdit("p1", api);
    await typeName(el, "Front counter 2");
    await press(el);
    await change(el, "profile-role-job-chef", true);
    answer({ ...till, name: "Front counter 2" });
    await settle(el);
    expect(q(el, "editor-form")).not.toBeNull();
    expect(await state(el)).toEqual(ready);
    await change(el, "profile-role-job-chef", false);
    expect(await state(el)).toEqual(quiet);
  });

  it("keeps the editor open with Save ready when the reader save is refused, and undoing both changes quiets it", async () => {
    const api = stubApi({
      updateDeviceProfile: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await openEdit("p1", api);
    await typeName(el, "Front counter 2");
    await change(el, "profile-reader-r2", true);
    await press(el);
    await vi.waitFor(() => expect(api.updateDeviceProfile).toHaveBeenCalled());
    await settle(el);
    expect(q(el, "editor-form")).not.toBeNull();
    expect(await state(el)).toEqual(ready);
    await change(el, "profile-reader-r2", false);
    expect(await state(el)).toEqual(ready);
    await typeName(el, "Front counter");
    expect(await state(el)).toEqual(quiet);
  });

  it("is ready on an emptied name, and once pressed is primary and disabled with nothing sent", async () => {
    const { el, api } = await openEdit();
    await typeName(el, "");
    expect(await state(el)).toEqual(ready);
    await press(el);
    expect(await state(el)).toEqual(blocked);
    expect(q<HTMLElement & { error: string }>(el, "profile-name")!.error).toBe(EMPTY_REQUIRED);
    expect(api.updateDeviceProfile).not.toHaveBeenCalled();
  });
});

class LeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-device-profiles-screen
        .api=${this.api}
      ></dashboard-device-profiles-screen>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("device-profiles-save-state-leave-app", LeaveApp);

describe("the device profile editor's Save under the leave coordinator", () => {
  it("opens quiet, wakes on a name edit, quiets when it is typed back, and wakes on a reader change", async () => {
    const { el: app } = await mountWidget<LeaveApp>("device-profiles-save-state-leave-app", {
      api: stubApi(),
    });
    const el = app.shadowRoot!.querySelector("dashboard-device-profiles-screen")!;
    await vi.waitFor(() => expect(q(el, "edit-p1")).not.toBeNull());
    await profileAction(el, "edit-p1");
    await vi.waitFor(() => expect(q(el, "profile-reader-r1")).not.toBeNull());
    await settle(el);
    expect(await state(el)).toEqual(quiet);
    await typeName(el, "Front counter 2");
    expect(await state(el)).toEqual(ready);
    await typeName(el, "Front counter");
    expect(await state(el)).toEqual(quiet);
    await change(el, "profile-reader-r2", true);
    expect(await state(el)).toEqual(ready);
  });
});
