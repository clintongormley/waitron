import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { useLocale } from "../testing/locale-setup.js";
import { decodeQrImage } from "../testing/decode-qr.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import type { DeleteImpact } from "@waitron/shared";
import { EMPTY_REQUIRED, LeaveController, UrlStateController } from "@waitron/ui";
import { dashboardPath } from "../navigation.js";
import { registerCatalogue, type CardProviderPanel } from "@waitron/dashboard-kit";
import {
  chooseOption,
  expectRowMenusOnScreen,
  formMessageOf,
  loadPhoneFont,
  PHONE_FONT,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
} from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { ReaderRow } from "../api/payments-api.js";
import type { PagePrinterRow, Printer } from "../api/printing-api.js";
import type {
  DeviceProfile,
  DeviceRow,
  JoinRequestRow,
  ProfileReaderList,
  RoleEquipment,
} from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
import { DevicesScreen } from "./devices-screen.js";

useLocale("es-ES");

// Fake provider panels, so the reader-label tests never depend on the real SumUp/Stripe panels; only
// `displayNameKey` is read by this screen.
registerCatalogue({
  en: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay" },
  es: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay" },
});

const fakePanel = (providerId: string, nameKey: string): CardProviderPanel => ({
  providerId,
  displayNameKey: nameKey,
  strings: { en: {}, es: {} },
  renderConnectForm: () => html`<div></div>`,
  renderAddReader: () => html`<div></div>`,
});

const PANELS: CardProviderPanel[] = [
  fakePanel("acme", "test.acme.name"),
  fakePanel("zeta", "test.zeta.name"),
];

afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

const stations: Station[] = [
  {
    id: "s1",
    name: "Hot line",
    isDefault: true,
    active: true,
    showsRestOfOrder: false,
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
  },
  {
    id: "s2",
    name: "Drinks",
    isDefault: false,
    active: true,
    showsRestOfOrder: false,
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
  },
];

const devices: DeviceRow[] = [
  {
    id: "d1",
    madeHereStationIds: [],
    approvedProfileIds: ["dp1"],
    kind: "kds_station",
    kitchenScreens: [
      {
        kind: "station",
        available: true,
        everyStation: false,
        everyZone: true,
        stations: [{ id: "s1", name: "Hot line", available: true }],
        zones: null,
        showNonPassStations: true,
      },
    ],
    label: "Grill display",
    active: true,
    lastSeenAt: "2026-08-25T14:30:00.000Z",
    enrolledAt: "2026-08-20T09:00:00.000Z",
    deviceProfileId: "dp1",
    profileRetired: false,
    receiptPrinterId: "pr1",
    paymentSlipPrinterId: null,
    cashDrawerPrinterId: null,
    equipment: [],
    batteryLevel: null,
    batteryCharging: null,
    batteryReportedAt: null,
  },
  {
    id: "d2",
    madeHereStationIds: [],
    approvedProfileIds: [],
    kind: "kds_station",
    kitchenScreens: [],
    label: "Revoked pass",
    active: true,
    lastSeenAt: null,
    enrolledAt: "2026-08-19T09:00:00.000Z",
    deviceProfileId: null,
    profileRetired: false,
    receiptPrinterId: null,
    paymentSlipPrinterId: null,
    cashDrawerPrinterId: null,
    equipment: [],
    batteryLevel: null,
    batteryCharging: null,
    batteryReportedAt: null,
  },
];

const extraDevices = Array.from({ length: 7 }, (_, index) => ({
  ...devices[1]!,
  id: `extra-${index}`,
  label: `Service tablet ${index + 1}`,
}));

const deviceProfiles: DeviceProfile[] = [
  {
    id: "dp1",
    name: "Counter till",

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
    startingScreen: null,
    departmentId: "dep-1",
    allowedZoneIds: null,
    startingZoneId: "zone-1",
    admittedStaffRoleIds: ["job-waiter", "job-chef"],
  },
  {
    id: "dp2",
    name: "Waiter handheld",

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
    startingScreen: null,
    departmentId: "dep-1",
    allowedZoneIds: null,
    startingZoneId: "zone-1",
    admittedStaffRoleIds: ["job-waiter", "job-chef"],
  },
  {
    id: "dp3",
    name: "Pass screen",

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
    startingScreen: null,
    departmentId: null,
    allowedZoneIds: null,
    startingZoneId: null,
    admittedStaffRoleIds: ["job-waiter", "job-chef"],
  },
];

const pending: JoinRequestRow[] = [
  {
    id: "r1",
    kind: "device",
    label: "Bar 1",
    createdAt: "2026-09-08T10:02:00.000Z",
    pairingBy: null,
  },
  {
    id: "r2",
    kind: "device",
    label: "Pass monitor",
    createdAt: "2026-09-08T10:03:00.000Z",
    pairingBy: null,
  },
];

/** The three numbers the server offers for a request, one of them real — and which one that is. The
 * dashboard is never told, so the test knowing it is the only way to check the list does not carry
 * it. */
const CHOICES = ["12", "47", "83"];
const REAL_NUMBER = "47";

const SHUT = {
  open: false,
  openUntil: null,
  deviceAddress: "https://waitron.local",
  timeZone: "UTC",
};
const TAKEN_UNTIL = "2026-09-08T10:05:00.000Z";

const printers: Printer[] = [
  {
    id: "pr1",
    name: "Kitchen",
    transport: "network_tcp",
    pendingJobs: 0,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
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
    active: true,
  },
];

const readers: ReaderRow[] = [
  {
    printsOwnSlipAutomatically: false,
    id: "r1",
    provider: "acme",
    name: "Front counter",
    active: true,
    canEnable: true,
    profiles: [],
    usedBy: [{ name: "Front till", fromProfile: false }],
  },
  {
    printsOwnSlipAutomatically: false,
    id: "r2",
    provider: "zeta",
    name: "Bar",
    active: true,
    canEnable: true,
    profiles: [],
    usedBy: [],
  },
  // Retired: must be excluded from the picker's options.
  {
    printsOwnSlipAutomatically: false,
    id: "r3",
    provider: "acme",
    name: "Old terminal",
    active: false,
    canEnable: true,
    profiles: [],
    usedBy: [],
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listDevices: vi.fn().mockResolvedValue(devices),
    listStations: vi.fn().mockResolvedValue(stations),
    listZones: vi.fn().mockResolvedValue([]),
    listDeviceProfiles: vi.fn().mockResolvedValue(deviceProfiles),
    listProfileKitchenScreens: vi.fn().mockResolvedValue(
      ["dp3", "pk"].map((profileId) => ({
        profileId,
        screens: {
          station: { stationIds: ["s1", "s2", "s-off"], zoneIds: null },
          pass: { stationIds: null, zoneIds: null },
        },
      })),
    ),
    listPrinters: vi.fn().mockResolvedValue(printers),
    listPagePrinters: vi.fn().mockResolvedValue([]),
    pairingMode: vi.fn().mockResolvedValue(SHUT),
    takePairingHold: vi.fn().mockResolvedValue({ holdId: "h1", openUntil: TAKEN_UNTIL }),
    renewPairingHold: vi.fn().mockResolvedValue({ openUntil: TAKEN_UNTIL }),
    releasePairingHold: vi.fn().mockResolvedValue(undefined),
    checkDeviceJoinNumber: vi.fn().mockResolvedValue(undefined),
    joinRequests: vi.fn().mockResolvedValue(pending),
    joinChallenge: vi.fn().mockResolvedValue({ choices: CHOICES }),
    denyJoinRequest: vi.fn().mockResolvedValue(undefined),
    acceptDeviceJoinRequest: vi
      .fn()
      .mockResolvedValue({ deviceId: "d9", name: "Bar 2", formFactor: "kds" }),
    updateDevice: vi.fn().mockResolvedValue(undefined),
    listReaders: vi.fn().mockResolvedValue(readers),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    getProfileReaders: vi
      .fn()
      .mockResolvedValue({ readerIds: ["r1", "r2", "r3"], defaultReaderId: null }),
    // No device has chosen a reader (Use default) unless a test says otherwise.
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: DevicesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const q = (el: DevicesScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);

async function clickAndAwaitClose(el: DevicesScreen, modal: string, button: string): Promise<void> {
  const closed = dialogClosed(q(el, `[data-test=${modal}]`)!);
  q(el, `[data-test=${button}]`)!.click();
  await closed;
}

async function choosePairProfile(el: DevicesScreen, id: string): Promise<void> {
  q(el, `input[name="profileId"][value="${id}"]`)!.click();
  await el.updateComplete;
}

const text = (el: DevicesScreen, sel: string) => q(el, sel)?.textContent?.trim();

it.each([
  ["ca-ES", "Afegeix un dispositiu"],
  ["ca-ES-valencia", "Afig un dispositiu"],
] as const)("shows the Devices heading and add action in %s", async (locale, add) => {
  setLocale(locale);
  const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api: stubApi() });
  await flush(el);
  expect(text(el, "h1")).toBe("Dispositius");
  expect(text(el, '[data-test="open-add-device"]')).toBe(add);
});

/** The screen inside an application that asks before unsaved changes are lost. */
class DevicesLeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  readonly url = new UrlStateController(this, () => {}, {
    ...dashboardPath,
    leave: {
      isDirty: () => this.leave.coordinator.isDirty(),
      request: (proceed, signal) =>
        this.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
    },
  });
  api!: DashboardApi;
  override render() {
    return html`<dashboard-devices-screen
        .api=${this.api}
        .panels=${PANELS}
      ></dashboard-devices-screen
      >${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("devices-screen-leave-test-host", DevicesLeaveHost);

/** Whether the page would ask before it is left. */
function unloadAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Table cells live in the table's own shadow root, so a row's hooks are found through it. */
function dq(root: ShadowRoot | Element, sel: string): HTMLElement | null {
  const found = root.querySelector<HTMLElement>(sel);
  if (found) return found;
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if (node.shadowRoot) {
      const nested = dq(node.shadowRoot, sel);
      if (nested) return nested;
    }
  }
  return null;
}
const deepText = (el: DevicesScreen, sel: string) => dq(el.shadowRoot!, sel)?.textContent?.trim();
/** A sentence holding a relative time, with the time standing as `{time}`, and the moment it shows. */
function timeSentence(sentence: Element | null): { text: string; at: string | null } {
  const copy = sentence!.cloneNode(true) as Element;
  const time = copy.querySelector("wt-relative-time");
  time?.replaceWith("{time}");
  return {
    text: copy.textContent!.replace(/\s+/g, " ").trim(),
    at: sentence!.querySelector("wt-relative-time")?.getAttribute("datetime") ?? null,
  };
}
const devicesTable = (el: DevicesScreen) =>
  q(el, "[data-test=devices-table]") as HTMLElementTagNameMap["wt-data-table"];

async function wideDeviceTable(): Promise<void> {
  const viewport = [innerWidth, innerHeight] as const;
  if (viewport[0] === 1280 && viewport[1] === 900) return;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 900);
}

describe("devices-screen", () => {
  it("inherits the profile without device screen controls or a Shows column", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    await devicesTable(el).updateComplete;
    expect(devicesTable(el).columns.map((column) => column.key)).not.toContain("shows");
    devicesTable(el)
      .shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="d1"] .row-activate')!
      .click();
    await flush(el);
    expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    expect(q(el, "[data-test=edit-screen]")).toBeNull();
    expect(q(el, "[data-test=edit-kitchen-stations]")).toBeNull();
    const name = q(el, "[data-test=edit-name]")!;
    name.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Renamed display" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    q(el, "[data-test=edit-save]")!.click();
    await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalled());
    expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty("kitchenScreens");
    expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty(
      "kitchenScreenDisplay",
    );
  });

  it("offers one Add a device action when empty and keeps the heading action with rows", async () => {
    for (const rows of [[], devices]) {
      const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
        api: stubApi({ listDevices: vi.fn().mockResolvedValue(rows) }),
      });
      await flush(el);
      expect(el.shadowRoot!.querySelectorAll("[data-test=open-add-device]")).toHaveLength(1);
      expect(q(el, ".heading [data-test=open-add-device]")).not.toBeNull();
      cleanupWidgets();
    }
  });

  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`searches device names and filters profiles in ${locale}`, async () => {
      const before = currentLocale();
      setLocale(locale);
      sessionStorage.removeItem("waitron.devices.table");
      try {
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api: stubApi({
            listDevices: vi.fn().mockResolvedValue([
              ...devices,
              { ...devices[0]!, id: "d3", label: "Handheld", deviceProfileId: "dp2" },
              {
                ...devices[0]!,
                id: "d4",
                label: "Retired profile",
                deviceProfileId: "dp-retired",
                profileRetired: true,
              },
            ]),
          }),
        });
        await flush(el);
        const table = devicesTable(el);
        const search = tableSearchInput(table.shadowRoot!);
        expect(search).not.toBeNull();
        search!.value = "Handheld";
        search!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await table.updateComplete;
        expect(deepText(el, "[data-test=device-label-d3]")).toBe("Handheld");
        expect(dq(table.shadowRoot!, "[data-test=device-row-d1]")).toBeNull();
        // d3's profile is "Waiter handheld" and d1 is active: neither column is searched.
        for (const other of ["Waiter", "Active"]) {
          search!.value = other;
          search!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          await table.updateComplete;
          expect(dq(table.shadowRoot!, "[data-test=device-row-d3]")).toBeNull();
          expect(dq(table.shadowRoot!, "[data-test=device-row-d1]")).toBeNull();
        }
        search!.value = "";
        search!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await table.updateComplete;
        await page
          .getByRole("button", { name: tableDefaultWords(currentLocale()).filters, exact: true })
          .click();
        const profile = dq(table.shadowRoot!, 'wt-combobox[name="profile-filter"]');
        expect(profile).not.toBeNull();
        await chooseOption(profile!, "dp1");
        expect(deepText(el, "[data-test=device-label-d1]")).toBe("Grill display");
        expect(dq(table.shadowRoot!, "[data-test=device-row-d3]")).toBeNull();
        await chooseOption(profile!, "retired");
        expect(deepText(el, "[data-test=device-label-d4]")).toBe("Retired profile");
        expect(dq(table.shadowRoot!, "[data-test=device-row-d1]")).toBeNull();
        await chooseOption(profile!, "none");
        expect(deepText(el, "[data-test=device-label-d2]")).toBe("Revoked pass");
        expect(dq(table.shadowRoot!, "[data-test=device-row-d4]")).toBeNull();
        await chooseOption(profile!, "");
        expect(dq(table.shadowRoot!, 'wt-combobox[name="status-filter"]')).toBeNull();
        await chooseOption(profile!, "dp2");
        expect(deepText(el, "[data-test=device-label-d3]")).toBe("Handheld");
        expect(dq(table.shadowRoot!, "[data-test=device-row-d2]")).toBeNull();
      } finally {
        sessionStorage.removeItem("waitron.devices.table");
        setLocale(before);
      }
    });
  }

  it("loads every feed the screen needs on connect and renders a row per device", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    expect(api.listDevices).toHaveBeenCalledTimes(1);
    expect(api.listStations).toHaveBeenCalledTimes(1);
    // Profiles and printers name what each row shows; stations are also the accept dialog's
    // kitchen screen lists, so they are one load, not two.
    expect(api.listDeviceProfiles).toHaveBeenCalledTimes(1);
    expect(api.listPrinters).toHaveBeenCalledTimes(1);
    expect(api.pairingMode).toHaveBeenCalledTimes(1);
    expect(api.joinRequests).toHaveBeenCalledTimes(1);
    expect(dq(el.shadowRoot!, "[data-test=device-row-d1]")).toBeTruthy();
    expect(dq(el.shadowRoot!, "[data-test=device-row-d2]")).toBeTruthy();
  });

  it.each([
    ["en-GB", "3 h ago"],
    ["es-ES", "hace 3 h"],
  ])(
    "shows label, profile name, station and localized last-seen in %s",
    async (locale, expected) => {
      await wideDeviceTable();
      const previous = currentLocale();
      setLocale(locale);
      vi.setSystemTime(new Date("2026-08-25T18:00:00.000Z"));
      try {
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api: stubApi(),
        });
        await flush(el);

        expect(deepText(el, "[data-test=device-label-d1]")).toBe("Grill display");
        expect(deepText(el, "[data-test=device-profile-d1]")).toBe("Counter till");
        expect(dq(el.shadowRoot!, "[data-test=device-screen-d1-station]")).toBeNull();
        expect(dq(el.shadowRoot!, "[data-test=device-status-d1]")).toBeNull();
        await expect.element(page.getByText(expected, { exact: true })).toBeVisible();
      } finally {
        setLocale(previous);
        vi.useRealTimers();
      }
    },
  );

  it("leaves a null profile empty, says a kitchen screen with no kitchen screen has none, and a null last-seen Never", async () => {
    await wideDeviceTable();
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    expect(deepText(el, "[data-test=device-profile-d2]")).toBe("");
    expect(dq(el.shadowRoot!, "[data-test=device-screens-d2]")).toBeNull();
    expect(deepText(el, "[data-test=device-last-seen-d2]")).toBe(
      t("devices.last_seen_never", "es-ES"),
    );
  });

  it("leaves the profile empty for a device whose profile is not in the loaded set, and follows a refresh", async () => {
    await wideDeviceTable();
    const orphan: DeviceRow = { ...devices[0]!, id: "d9", deviceProfileId: "dp-gone" };
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ listDevices: vi.fn().mockResolvedValue([orphan]) }), {
      liveData,
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await vi.waitFor(() =>
      expect(dq(el.shadowRoot!, "[data-test=device-profile-d9]")).not.toBeNull(),
    );
    expect(deepText(el, "[data-test=device-profile-d9]")).toBe("");

    vi.mocked(api.listDevices).mockResolvedValue([{ ...orphan, deviceProfileId: "dp2" }]);
    liveData.invalidate([{ type: "devices", id: "d9" }]);
    await vi.waitFor(() =>
      expect(deepText(el, "[data-test=device-profile-d9]")).toBe("Waiter handheld"),
    );
  });

  it("shows device list loading shapes before an empty answer", async () => {
    let answer!: (rows: DeviceRow[]) => void;
    const read = new Promise<DeviceRow[]>((resolve) => (answer = resolve));
    const api = stubApi({ listDevices: vi.fn().mockReturnValue(read) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    const table = devicesTable(el);
    await expect.poll(() => table.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
    expect(table.shadowRoot!.querySelector(".empty .message")).toBeNull();
    expect(q(el, "[data-test=open-add-device]")?.checkVisibility()).toBe(true);
    answer([]);
    await flush(el);
    await table.updateComplete;
    expect(table.rows).toEqual([]);
    expect(table.emptyMessage).toBe(t("devices.no_devices", "es-ES"));
    expect(table.shadowRoot!.querySelector(".empty .message")!.textContent!.trim()).toBe(
      t("devices.no_devices", "es-ES"),
    );
  });

  // #load's guard: a rejected initial load must become the table's panel, never an unhandled rejection.
  it("shows the table's panel when the initial load is rejected (and never rejects)", async () => {
    const api = stubApi({ listDevices: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    const table = devicesTable(el);
    await table.updateComplete;
    expect(table.readError?.message).toBe(t("devices.load_failed", "es-ES"));
    expect(table.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
    expect(deepText(el, ".empty .message")).not.toBe(t("devices.no_devices"));
  });

  it("draws a failed device list read as the table's panel, and Try again reads it again", async () => {
    const api = stubApi({
      listDevices: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(devices),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    const table = devicesTable(el);
    await vi.waitFor(() =>
      expect(table.readError?.message).toBe(t("devices.load_failed", "es-ES")),
    );
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(dq(el.shadowRoot!, `[data-test=device-row-${devices[0]!.id}]`)).not.toBeNull(),
    );
    expect(api.listDevices).toHaveBeenCalledTimes(2);
    expect(table.readError).toBeUndefined();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  });

  it.each([
    ["listPrinters", "equipment.printers_load_failed"],
    ["listDeviceProfiles", "device_profiles.load_failed"],
    ["listStations", "devices.stations_load_failed"],
    ["pairingMode", "devices.pairing_load_failed"],
    ["joinRequests", "devices.numbers_load_failed"],
  ] as const)("names the failed %s read when the rows loaded", async (read, subject) => {
    const api = stubApi({ [read]: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-stage=failed]")!.textContent).toContain(t(subject));
  });

  it("retries a printer outage over the retained devices without reading devices again", async () => {
    const api = stubApi({
      listPrinters: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([]),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    const table = devicesTable(el);
    await flush(el);
    expect(q(el, "[data-stage=unreachable]") !== null).toBe(true);
    expect(table.rows).toHaveLength(devices.length);
    expect(getComputedStyle(q(el, "[data-first-read-failed]")!).marginBlockEnd).toBe("12px");
    await table.updateComplete;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).toBeNull());
    expect(api.listPrinters).toHaveBeenCalledTimes(2);
    expect(api.listDevices).toHaveBeenCalledOnce();
  });

  it("one panel when the box cannot be reached, and Try again repeats only the failed reads", async () => {
    const unreachable = { code: "connection.failed" };
    const api = stubApi({
      listDevices: vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(devices),
      listStations: vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(stations),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    const table = devicesTable(el);
    await vi.waitFor(() => expect(table.readError?.unreachable).toBe(true));
    await flush(el);
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll("[data-stage=unreachable]")).toHaveLength(1);
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(table.readError).toBeUndefined());
    expect(api.listDevices).toHaveBeenCalledTimes(2);
    expect(api.listStations).toHaveBeenCalledTimes(2);
    expect(api.listPrinters).toHaveBeenCalledTimes(1);
  });

  it("clears a failed load's message and lists the devices once the server answers again", async () => {
    const api = Object.assign(
      stubApi({ listDevices: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await vi.waitFor(() => expect(devicesTable(el).readError?.unreachable).toBe(true));
    vi.mocked(api.listDevices).mockResolvedValue(devices);
    api.liveData.refresh();
    await vi.waitFor(() => expect(devicesTable(el).readError).toBeUndefined());
    await flush(el);
    expect(dq(el.shadowRoot!, `[data-test=device-row-${devices[0]!.id}]`)).not.toBeNull();
  });

  it("the list's panel follows the latest failure, not the first", async () => {
    const api = Object.assign(
      stubApi({ listDevices: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await vi.waitFor(() => expect(devicesTable(el).readError?.unreachable).toBe(true));
    vi.mocked(api.listDevices).mockRejectedValue({ code: "server.internal" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(devicesTable(el).readError?.unreachable).toBe(false));
    expect(devicesTable(el).readError?.message).toBe(t("devices.load_failed", "es-ES"));
  });

  it("falls back to server.internal when the rejected load carries no code", async () => {
    const api = stubApi({ listStations: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
  });

  // The generate-code panel and its verb are gone: a device is created by ACCEPTING a request.
  it("shows none of the retired generate-code controls", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    expect(q(el, "[data-test=generate]")).toBeNull();
    expect(q(el, "[data-test=code-panel]")).toBeNull();
    expect(q(el, "[data-test=copy-code]")).toBeNull();
  });

  it("registers as a custom element", () => {
    expect(customElements.get("dashboard-devices-screen")).toBe(DevicesScreen);
  });
});

it.each(["devices", "devices.seen"])(
  "refreshes displayed devices when %s changes elsewhere",
  async (type) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
      "dashboard-devices-screen",
      { api },
    );
    const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["devices"]!;
    await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
    vi.mocked(api.listDevices).mockResolvedValue([]);
    liveData.invalidate([{ type, id: "changed-elsewhere" }]);
    await vi.waitFor(() => expect(rows()).toEqual([]));
    expect(api.listDevices).toHaveBeenCalledTimes(2);
  },
);

describe("the device table", () => {
  type Menu = HTMLElement & { label: string; updateComplete: Promise<unknown> };
  const till: DeviceRow = {
    ...devices[0]!,
    id: "t1",
    kind: "pos",
    kitchenScreens: [],
    label: "Cash till 1",
    deviceProfileId: "dp1",
  };

  it("shows device details and only supported equipment in phone rows", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    const locale = currentLocale();
    onTestFinished(async () => {
      setLocale(locale);
      await page.viewport(...viewport);
    });
    setLocale("en-GB");
    await page.viewport(390, 844);
    const now = new Date("2026-10-05T12:00:00Z");
    const rows = [
      { ...till, batteryLevel: 64, batteryCharging: true, lastSeenAt: "2026-10-05T11:58:00Z" },
      { ...till, id: "bare", label: "Basic till", deviceProfileId: "basic" },
      { ...devices[0]!, id: "display", deviceProfileId: "display" },
      {
        ...till,
        id: "invoices",
        label: "Office till",
        equipment: [
          {
            role: "invoice",
            selection: "default",
            chosenId: null,
            resolved: { id: "office", name: "Office A4", available: false },
          },
          {
            role: "card_terminal",
            selection: "item",
            chosenId: "reader",
            resolved: { id: "reader", name: "Office reader", available: false },
          },
        ],
      },
    ];
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      now: () => now,
      api: stubApi({
        listDevices: vi.fn().mockResolvedValue(rows),
        listDeviceProfiles: vi.fn().mockResolvedValue([
          { ...deviceProfiles[0], capabilities: ["print-receipt", "integrated-card-payment"] },
          { ...deviceProfiles[0], id: "basic", name: "Basic profile", capabilities: [] },
          { ...deviceProfiles[0], id: "display", name: "Kitchen profile", capabilities: [] },
        ]),
      }),
    });
    await flush(el);
    const root = devicesTable(el).shadowRoot!;
    const row = (id: string) => root.querySelector(`tr[data-row-key="${id}"]`)!;
    const detail = (id: string) => row(id).querySelector('[part="phone-row-detail"]')?.textContent;
    expect(q(el, "[data-test=inherited-note]")).toBeInTheDocument();
    expect(q(el, "[data-test=inherited-note]")).not.toBeVisible();
    expect(detail(till.id)?.trim()).toBe("Counter till\u00a0· no printer\u00a0· no card reader");
    expect(detail("bare")?.trim()).toBe("Basic profile");
    expect.soft(detail("display")?.trim()).toBe("Kitchen profile\u00a0· kitchen screen");
    await expect.element(page.getByText("2 min ago", { exact: true })).toBeVisible();
    const seen = row(till.id).querySelector('[part="last-seen"]')!;
    const summary = row(till.id).querySelector('[part="phone-row-detail"]')!;
    const battery = row(till.id).querySelector('[part="battery-reading"]')!;
    expect(getComputedStyle(seen).color).toBe(getComputedStyle(summary).color);
    expect(getComputedStyle(battery).color).not.toBe(getComputedStyle(summary).color);
    expect(deepText(el, "[data-test=device-battery-level-t1]")).toBe("64%");
    expect(dq(el.shadowRoot!, "[data-test=device-battery-mark-t1]")).toBeVisible();
    expect(row("display").querySelector('[data-test^="device-battery-"]')).toBeNull();
    expect(row(till.id).querySelector("a[href]")?.getAttribute("href")).toBe("/devices/device/t1");
    expectRowMenusOnScreen(devicesTable(el), 4, "dashboard-row-actions", false);
    await expect
      .poll(() => detail("invoices")?.trim())
      .toBe("Counter till\u00a0· prints to Office A4\u00a0· Office reader");
    el.canManageReaders = false;
    await expect
      .poll(() => detail("invoices")?.trim())
      .toBe("Counter till\u00a0· prints to Office A4");
  });

  it("keeps the saved columns and tools when a live update leaves a short list", async () => {
    const viewport: [number, number] = [innerWidth, innerHeight];
    await page.viewport(1280, 900);
    const key = "waitron.devices.table:columns";
    const orderKey = "waitron.devices.table:column-order";
    localStorage.setItem(key, JSON.stringify({ battery: false }));
    localStorage.setItem(orderKey, JSON.stringify(["lastSeen", "profile"]));
    onTestFinished(async () => {
      localStorage.removeItem(key);
      localStorage.removeItem(orderKey);
      sessionStorage.removeItem("waitron.devices.table");
      await page.viewport(...viewport);
    });
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({ listDevices: vi.fn().mockResolvedValue([...devices, ...extraDevices]) }),
      { liveData },
    );
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    const table = () => devicesTable(el);
    const secondHeading = () =>
      table()?.shadowRoot?.querySelector("thead th:nth-child(2)")?.textContent?.trim();
    await expect.poll(() => table()?.rows.length).toBe(9);
    await expect.poll(secondHeading).toContain(t("devices.column_last_seen"));
    await expect
      .element(page.getByRole("columnheader", { name: t("devices.column_battery") }))
      .not.toBeInTheDocument();
    table().chooseFilter("profile", ["dp1"]);
    await userEvent.fill(tableSearchInput(table().shadowRoot!), "Grill");
    await expect.poll(() => table().shownKeys()).toEqual(["d1"]);

    vi.mocked(api.listDevices).mockResolvedValue(devices);
    liveData.invalidate([{ type: "devices", id: "changed-elsewhere" }]);
    await expect.poll(() => table().rows).toHaveLength(2);
    expect(table().shownKeys()).toEqual(["d1"]);
    await expect.poll(secondHeading).toContain(t("devices.column_last_seen"));
    await expect
      .element(page.getByRole("columnheader", { name: t("devices.column_battery") }))
      .not.toBeInTheDocument();
    expect(tableSearchInput(table().shadowRoot!).value).toBe("Grill");
    const tag = table().shadowRoot!.querySelector(".filter-tag wt-icon-button")!;
    await userEvent.click(tag);
    await userEvent.fill(tableSearchInput(table().shadowRoot!), "");
    await expect.poll(() => table().shownKeys()).toHaveLength(2);
    await expect
      .element(
        page.getByRole("button", { name: tableDefaultWords(currentLocale()).filters, exact: true }),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole("button", { name: tableDefaultWords(currentLocale()).customiseColumns }),
      )
      .toBeVisible();
    expect(tableSearchInput(table().shadowRoot!)).toBeVisible();
  });

  it("shows the short phone list with search and filters and restores saved columns on a wide screen", async () => {
    const viewport: [number, number] = [innerWidth, innerHeight];
    const key = "waitron.devices.table:columns";
    localStorage.setItem(key, JSON.stringify({ battery: false }));
    onTestFinished(async () => {
      localStorage.removeItem(key);
      await page.viewport(...viewport);
    });
    await page.viewport(390, 844);
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api: stubApi(),
    });
    await expect
      .element(
        page.getByRole("button", { name: tableDefaultWords(currentLocale()).filters, exact: true }),
      )
      .toBeVisible();
    expect(tableSearchInput(devicesTable(el).shadowRoot!)).toBeVisible();
    const chooser = page.getByRole("button", {
      name: tableDefaultWords(currentLocale()).customiseColumns,
    });
    await expect.element(chooser).not.toBeInTheDocument();
    await expect.element(page.getByText("Grill display")).toBeVisible();
    await page.viewport(1280, 900);
    await expect.element(chooser).toBeVisible();
    await expect
      .element(page.getByRole("columnheader", { name: t("devices.column_battery") }))
      .not.toBeInTheDocument();
  });

  it("is a remembered table of name, profile, what it shows, battery and last seen, with its menu pinned last", async () => {
    await wideDeviceTable();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api: stubApi({ listDevices: vi.fn().mockResolvedValue([...devices, till]) }),
    });
    await flush(el);
    const table = devicesTable(el);
    expect(table.getAttribute("viewKey")).toBe("waitron.devices.table");
    expect(table.getAttribute("aria-label")).toBe(t("devices.title"));
    expect(table.shadowRoot!.querySelector(".columns-trigger")!.getAttribute("aria-label")).toBe(
      tableDefaultWords(currentLocale()).customiseColumns,
    );
    expect(table.columns.map((c) => [c.key, c.label])).toEqual([
      ["name", t("devices.name")],
      ["profile", t("devices.device_profile")],
      ["receipt", t("devices.receipt_printer_now")],
      ["slip", t("devices.slip_printer_now")],
      ["drawer", t("devices.cash_drawer_now")],
      ["invoice", t("devices.invoice_printer_now")],
      ["reader", t("devices.default_reader")],
      ["battery", t("devices.column_battery")],
      ["lastSeen", t("devices.column_last_seen")],
      ["actions", t("devices.actions")],
    ]);
    expect(table.columns.at(-1)!.pinned).toBe("end");
    expect(table.rows.map((row) => (row as DeviceRow).id)).toEqual(["d1", "d2", "t1"]);
    // What a device shows is a kitchen screen's; a till's cell is empty.
    expect(dq(el.shadowRoot!, "[data-test=device-screens-t1]")).toBeNull();
    expect(deepText(el, "[data-test=device-label-t1]")).toBe("Cash till 1");
  });

  describe("the Battery column", () => {
    const NOW = new Date("2026-10-05T12:00:00.000Z");
    const minutesAgo = (minutes: number) =>
      new Date(NOW.getTime() - minutes * 60_000).toISOString();
    const reported = (
      id: string,
      batteryLevel: number | null,
      batteryCharging: boolean | null,
      minutes: number | null,
    ): DeviceRow => ({
      ...devices[0]!,
      id,
      label: id,
      batteryLevel,
      batteryCharging,
      batteryReportedAt: minutes === null ? null : minutesAgo(minutes),
    });

    async function mountBattery(
      rows: DeviceRow[],
      overrides: Partial<DashboardApi> = {},
      phone = false,
    ): Promise<DevicesScreen> {
      if (!phone) await wideDeviceTable();
      const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
        api: stubApi({ listDevices: vi.fn().mockResolvedValue(rows), ...overrides }),
        now: () => NOW,
      });
      await flush(el);
      await devicesTable(el).updateComplete;
      return el;
    }

    const cell = (el: DevicesScreen, id: string) =>
      dq(el.shadowRoot!, `[data-test=device-battery-${id}]`)!;

    it("shows a charging device's level with a charging mark whose accessible text says so", async () => {
      const el = await mountBattery([reported("c", 82, true, 1)]);
      expect(deepText(el, "[data-test=device-battery-level-c]")).toBe("82\u00a0%");
      const mark = dq(el.shadowRoot!, "[data-test=device-battery-mark-c]")!;
      expect(mark.getAttribute("aria-hidden")).toBe("true");
      const spoken = dq(el.shadowRoot!, "[data-test=device-battery-charging-c]")!;
      expect(spoken.textContent!.trim()).toBe(t("devices.battery_charging", "es-ES"));
      // Read by a screen reader, drawn nowhere: the part's rule reaches the cell.
      expect(spoken.getBoundingClientRect().width).toBeLessThanOrEqual(1);
      expect(cell(el, "c").textContent!.replace(/\s+/g, " ").trim()).toBe(
        `82 % ${mark.textContent!.trim()} ${t("devices.battery_charging", "es-ES")}`,
      );
    });

    it("shows the level alone when the device is not charging", async () => {
      const el = await mountBattery([reported("n", 82, false, 1)]);
      expect(cell(el, "n").textContent!.trim()).toBe("82\u00a0%");
      expect(dq(el.shadowRoot!, "[data-test=device-battery-mark-n]")).toBeNull();
    });

    it("shows a dash and keeps Not reported accessible when a battery has never reported", async () => {
      const el = await mountBattery([reported("x", null, null, null)]);
      const reading = cell(el, "x");
      const equipment = dq(el.shadowRoot!, "[data-test=device-receipt-x]")!;
      expect(getComputedStyle(reading).color).toBe(getComputedStyle(equipment).color);
      expect(reading.querySelector('[aria-hidden="true"]')?.textContent).toBe("—");
      expect(reading.querySelector('[part="visually-hidden"]')?.textContent).toBe(
        t("devices.battery_not_reported", "es-ES"),
      );
    });

    it("keeps the missing Battery reading and Last seen inside the wide table", async () => {
      const viewport = [innerWidth, innerHeight] as const;
      const font = await loadPhoneFont();
      onTestFinished(async () => {
        document.fonts.delete(font);
        await page.viewport(...viewport);
      });
      await page.viewport(1280, 900);
      const el = await mountBattery([{ ...till, receiptPrinterId: null }]);
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      const table = devicesTable(el).shadowRoot!;
      const scroll = table.querySelector<HTMLElement>(".scroll")!;
      const actions = table.querySelector('tbody td[data-pinned="end"]')!;
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      const label = cell(el, till.id).querySelector('[aria-hidden="true"]')!;
      expect(label.textContent!.trim()).toBe("—");
      const text = document.createRange();
      text.selectNodeContents(label);
      const bounds = text.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().left);
      expect(bounds.right).toBeLessThanOrEqual(actions.getBoundingClientRect().left);
      expect(text.getClientRects()).toHaveLength(1);
      expect(dq(el.shadowRoot!, "[data-test=device-last-seen-t1]")).toBeVisible();
    });

    it.each([390, 320])("fits the Spanish battery age and menu at %i px", async (width) => {
      const viewport = [innerWidth, innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(width, 844);
      const el = await mountBattery(
        [
          {
            ...reported("old", 64, true, 11),
            label: "Mostrador de terraza",
            lastSeenAt: minutesAgo(2),
          },
        ],
        {},
        true,
      );
      const table = devicesTable(el);
      const age = table.shadowRoot!.querySelector('[part="battery-updated"]')!;
      expect(age.closest('[part="phone-row-detail"]')).toBeTruthy();
      expect(age.textContent).toContain("Batería actualizada");
      await expect.element(page.getByText("hace 11 min", { exact: true })).toBeVisible();
      expect(deepText(el, "[data-test=device-battery-level-old]")).toBe("64\u00a0%");
      expectRowMenusOnScreen(table, 1, "dashboard-row-actions", false);
    });

    it("greys a report more than ten minutes old and says when it was taken", async () => {
      const el = await mountBattery([reported("old", 82, false, 11)]);
      const shown = cell(el, "old");
      expect(shown.getAttribute("part")).toBe("battery-stale");
      expect(timeSentence(shown)).toEqual({
        text: `82 % ${t("devices.battery_updated", "es-ES")}`,
        at: minutesAgo(11),
      });
      const probe = document.createElement("span");
      probe.style.color = "var(--wt-color-text-muted)";
      el.parentElement!.appendChild(probe);
      expect(getComputedStyle(shown).color).toBe(getComputedStyle(probe).color);
      probe.remove();
    });

    it("says how long ago a greyed report was taken in the session's language, with the exact time on hand", async () => {
      const before = currentLocale();
      try {
        for (const [locale, sentence, ago, exact] of [
          ["en-GB", "82% updated 11 min ago", "11 min ago", "5 Oct 2026 11:49"],
          ["es-ES", "82 % actualizado hace 11 min", "hace 11 min", "5 oct 2026 11:49"],
        ] as const) {
          setLocale(locale);
          const el = await mountBattery([reported("old", 82, false, 11)]);
          const time = cell(el, "old").querySelector("wt-relative-time")!;
          await time.updateComplete;
          const words = time.shadowRoot!.querySelector("time")!.textContent!.trim();
          expect(words).toBe(ago);
          expect(timeSentence(cell(el, "old")).text.replace("{time}", words)).toBe(sentence);
          const button = time.shadowRoot!.querySelector("button")!;
          const tip = time.shadowRoot!.getElementById(button.getAttribute("aria-describedby")!)!;
          expect(tip.textContent!.trim()).toBe(exact);
          button.click();
          expect(tip.matches(":popover-open")).toBe(true);
          cleanupWidgets();
        }
      } finally {
        setLocale(before);
      }
    });

    it("gives a greyed report's exact time in the venue's time zone, not the browser's", async () => {
      const before = currentLocale();
      try {
        setLocale("en-GB");
        const el = await mountBattery([reported("old", 82, false, 11)], {
          pairingMode: vi.fn().mockResolvedValue({ ...SHUT, timeZone: "Pacific/Auckland" }),
        });
        const time = cell(el, "old").querySelector("wt-relative-time")!;
        await time.updateComplete;
        const button = time.shadowRoot!.querySelector("button")!;
        const tip = time.shadowRoot!.getElementById(button.getAttribute("aria-describedby")!)!;
        // In UTC the same instant reads "5 Oct 2026 11:49".
        expect(tip.textContent!.trim()).toBe("6 Oct 2026 00:49");
      } finally {
        setLocale(before);
      }
    });

    it("leaves a nine-minute-old report as it is", async () => {
      const el = await mountBattery([reported("fresh", 82, false, 9)]);
      const shown = cell(el, "fresh");
      expect(shown.getAttribute("part")).toBeNull();
      expect(shown.textContent!.trim()).toBe("82\u00a0%");
    });

    it("leaves a report exactly ten minutes old as it is", async () => {
      const el = await mountBattery([reported("edge", 82, false, 10)]);
      const shown = cell(el, "edge");
      expect(shown.getAttribute("part")).toBeNull();
      expect(shown.textContent!.trim()).toBe("82\u00a0%");
    });

    describe("as time passes, with the list unchanged", () => {
      afterEach(() => vi.useRealTimers());

      async function mountWithClock(rows: DeviceRow[], clock: { at: Date }) {
        await wideDeviceTable();
        // Only the timers: the table's animation frames keep running.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const api = stubApi({ listDevices: vi.fn().mockResolvedValue(rows) });
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api,
          now: () => clock.at,
        });
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
        await devicesTable(el).updateComplete;
        return { el, api };
      }

      it("greys a report once it passes ten minutes, without reading the list again", async () => {
        const clock = { at: NOW };
        const { el, api } = await mountWithClock([reported("ageing", 82, false, 9)], clock);
        expect(cell(el, "ageing").getAttribute("part")).toBeNull();

        clock.at = new Date(NOW.getTime() + 61_000);
        await vi.advanceTimersByTimeAsync(61_000);
        await el.updateComplete;
        await devicesTable(el).updateComplete;

        const shown = cell(el, "ageing");
        expect(shown.getAttribute("part")).toBe("battery-stale");
        expect(timeSentence(shown)).toEqual({
          text: `82 % ${t("devices.battery_updated", "es-ES")}`,
          at: minutesAgo(9),
        });
        expect(api.listDevices).toHaveBeenCalledTimes(1);
      });

      it("does not keep redrawing when a report's stale moment is beyond the longest timer", async () => {
        // A browser clock far behind the server's puts the report weeks in the future.
        const clock = { at: new Date(NOW.getTime() - 30 * 24 * 60 * 60_000) };
        const { el } = await mountWithClock([reported("ahead", 82, false, 1)], clock);
        const redraws = vi.spyOn(el, "requestUpdate");
        await vi.advanceTimersByTimeAsync(100);
        expect(redraws).not.toHaveBeenCalled();
      });

      it("leaves no timer behind once the screen is gone", async () => {
        const clock = { at: NOW };
        const { el } = await mountWithClock([reported("ageing", 82, false, 9)], clock);
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        el.remove();
        expect(vi.getTimerCount()).toBe(0);
      });
    });

    it("is a column a person may hide, sorted by the level", async () => {
      const viewport: [number, number] = [innerWidth, innerHeight];
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(1280, 900);
      const row = reported("s", 82, false, 1);
      const el = await mountBattery([row, devices[1]!]);
      const column = devicesTable(el).columns.find((c) => c.key === "battery")!;
      expect(column.choosable).toBe("shown");
      expect(column.sortValue!(row)).toBe(82);
      expect(column.sortValue!(reported("x", null, null, null))).toBeNull();
    });
  });

  it("opens the draggable device row link while printers have failed", async () => {
    history.replaceState(null, "", "/devices");
    const { el: host } = await mountWidget<DevicesLeaveHost>("devices-screen-leave-test-host", {
      api: stubApi({
        listPrinters: vi
          .fn()
          .mockRejectedValue(Object.assign(new Error(), { code: "connection.failed" })),
      }),
    });
    const el = host.shadowRoot!.querySelector<DevicesScreen>("dashboard-devices-screen")!;
    await vi.waitFor(() => expect(q(el, "[data-stage=unreachable]") !== null).toBe(true));
    const table = devicesTable(el).shadowRoot!;
    const links = [
      ...table.querySelectorAll<HTMLAnchorElement>(
        'tr[data-row-key="d1"] a[href]:not([aria-hidden="true"]):not(dashboard-row-actions *)',
      ),
    ];
    const heading = t("devices.edit_title").replace("{name}", "Grill display");
    expect(links.map((link) => [link.pathname, link.getAttribute("aria-label")])).toEqual([
      ["/devices/device/d1", heading],
    ]);
    const link = links[0]!;
    const push = vi.spyOn(history, "pushState");
    expect(link.draggable).toBe(true);
    await userEvent.click(link, { position: { x: 8, y: 12 } });
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
    const modal = q(el, "[data-test=edit-device-modal]")!;
    expect(modal.getAttribute("heading")).toBe(heading);
    expect(location.pathname).toBe("/devices/device/d1");
    expect(push).toHaveBeenCalledTimes(1);

    history.back();
    await expect.poll(() => q(el, "[data-test=edit-device-modal]")).toBeNull();
    await expect.poll(() => table.activeElement).toBe(link);
    expect(location.pathname).toBe("/devices");
  });

  it("an active device's menu, named for it, offers Edit and Delete", async () => {
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api: stubApi(),
    });
    await flush(el);
    const row = devicesTable(el).shadowRoot!.querySelector('tr[data-row-key="d1"]')!;
    const menu = row.querySelector<Menu>("dashboard-row-actions")!;
    expect(menu.label).toBe(`${t("devices.actions")}: Grill display`);
    const items = [...menu.querySelectorAll("a[href], wt-button")];
    expect(items[0]!.getAttribute("href")).toBe("/devices/device/d1");
    expect(items.map((b) => b.getAttribute("data-test"))).toEqual([
      "edit-device-d1",
      "delete-device-d1",
    ]);
    expect(items.map((b) => b.textContent?.trim())).toEqual([
      t("action.edit_dialog"),
      t("action.delete_dialog"),
    ]);
    expect(items[1]!.getAttribute("variant")).toBe("danger");
    (items[0] as HTMLElement).click();
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
  });

  it("says Profile deleted, muted, for a device whose profile the server reports retired, in English and Spanish", async () => {
    await wideDeviceTable();
    const retired: DeviceRow = {
      ...devices[1]!,
      id: "d8",
      deviceProfileId: "dp-retired",
      profileRetired: true,
    };
    const before = currentLocale();
    try {
      for (const [locale, deleted] of [
        ["en", "Profile deleted"],
        ["es-ES", "Perfil eliminado"],
      ] as const) {
        setLocale(locale);
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api: stubApi({ listDevices: vi.fn().mockResolvedValue([devices[0]!, retired]) }),
        });
        await flush(el);
        expect(deepText(el, "[data-test=device-profile-d8]")).toBe(deleted);
        const shown = dq(el.shadowRoot!, "[data-test=device-profile-d8] [part=profile-retired]")!;
        const probe = document.createElement("span");
        probe.style.color = "var(--wt-color-text-muted)";
        el.parentElement!.appendChild(probe);
        expect(getComputedStyle(shown).color).toBe(getComputedStyle(probe).color);
        probe.remove();
        expect(deepText(el, "[data-test=device-profile-d1]")).toBe("Counter till");
        expect(
          dq(el.shadowRoot!, "[data-test=device-profile-d1] [part=profile-retired]"),
        ).toBeNull();
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it("sorts a device whose profile is retired by the words its Profile cell shows", async () => {
    await wideDeviceTable();
    const retired: DeviceRow = {
      ...devices[1]!,
      id: "d8",
      deviceProfileId: "dp-retired",
      profileRetired: true,
    };
    const before = currentLocale();
    try {
      for (const locale of ["en", "es-ES"] as const) {
        setLocale(locale);
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api: stubApi({ listDevices: vi.fn().mockResolvedValue([retired, devices[0]!]) }),
        });
        await flush(el);
        const table = devicesTable(el);
        const profile = table.columns.find((c) => c.key === "profile")!;
        expect(profile.sortValue!(retired)).toBe(deepText(el, "[data-test=device-profile-d8]"));
        table.sortKey = "profile";
        await table.updateComplete;
        const order = [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
          row.getAttribute("data-row-key"),
        );
        expect(order).toEqual(["d1", "d8"]);
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it("reads no device's card reader while listing", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    liveData.invalidate([{ type: "devices", id: "d1" }]);
    await vi.waitFor(() => expect(api.listDevices).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.listReaders).not.toHaveBeenCalled();
  });

  it("keeps every row's menu, a disabled one's too, on screen and uncovered at 390 px", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(390, 844);
      const long = {
        ...till,
        label: "Cash-till-by-the-terrace-door-near-the-rear-garden-gate",
      };
      const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
        api: stubApi({ listDevices: vi.fn().mockResolvedValue([devices[0], long, devices[1]]) }),
      });
      await flush(el);
      const table = devicesTable(el);
      await table.updateComplete;
      const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      expectRowMenusOnScreen(table, 3, "dashboard-row-actions", false);
    } finally {
      await page.viewport(width, height);
    }
  });

  const inheritedReceipt: RoleEquipment = {
    role: "receipt",
    selection: "default",
    chosenId: null,
    resolved: { id: "pr1", name: "Kitchen", available: false },
  };
  const inheritedReader: RoleEquipment = {
    role: "card_terminal",
    selection: "default",
    chosenId: null,
    resolved: { id: "r1", name: "Front counter", available: true },
  };

  it("shows inherited names, explicit names and supported roles with no assignment", async () => {
    await wideDeviceTable();
    const equipped: DeviceRow = {
      ...devices[0]!,
      kind: "pos",
      equipment: [
        inheritedReceipt,
        {
          role: "payment_slip",
          selection: "item",
          chosenId: "pr2",
          resolved: { id: "pr2", name: "Terrace", available: true },
        },
        {
          role: "cash_drawer",
          selection: "default",
          chosenId: null,
          resolved: null,
        },
        inheritedReader,
      ],
    };
    const api = stubApi({
      listDevices: vi
        .fn()
        .mockResolvedValue([
          equipped,
          { ...devices[1]!, deviceProfileId: "dp3" },
          { ...equipped, id: "d3", deviceProfileId: "dp2", equipment: [] },
        ]),
      listDeviceProfiles: vi.fn().mockResolvedValue([
        {
          ...deviceProfiles[0],
          capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
        },
        ...deviceProfiles.slice(1),
      ]),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    expect(deepText(el, "[data-test=device-receipt-d1]")).toBe("Kitchen");
    expect(deepText(el, "[data-test=device-slip-d1]")).toBe("Terrace");
    expect(deepText(el, "[data-test=device-drawer-d1]")).toBe(t("equipment.none"));
    expect(deepText(el, "[data-test=device-invoice-d1]")).toBe(t("equipment.none_printer"));
    expect(deepText(el, "[data-test=device-reader-d1]")).toBe("Front counter");
    expect(deepText(el, "[data-test=device-receipt-d2]")).toBe("—");
    expect(deepText(el, "[data-test=device-receipt-d3]")).toBe("—");
    expect(
      dq(devicesTable(el).shadowRoot!, "[data-test=device-drawer-d1]")?.getAttribute("part"),
    ).toBe("equipment-muted");
    expect(q(el, "[data-test=inherited-note]")).not.toBeNull();
  });

  it("draws no card reader column for a session that cannot manage readers", async () => {
    await wideDeviceTable();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api: stubApi({
        listDevices: vi.fn().mockResolvedValue([{ ...devices[0], equipment: [inheritedReader] }]),
        listDeviceProfiles: vi
          .fn()
          .mockResolvedValue([{ ...deviceProfiles[0], capabilities: ["integrated-card-payment"] }]),
      }),
      canManageReaders: false,
    });
    await flush(el);
    expect(devicesTable(el).columns.map((c) => c.key)).not.toContain("reader");
    expect(dq(el.shadowRoot!, "[data-test=device-reader-d1]")).toBeNull();
    expect(dq(el.shadowRoot!, "[data-test=device-receipt-d1]")).not.toBeNull();
    expect(q(el, "[data-test=inherited-note]")).toBeNull();
    el.canManageReaders = true;
    await flush(el);
    expect(q(el, "[data-test=inherited-note]")).not.toBeNull();
  });

  it("keeps resolved names and leaves unknown assignments blank when profiles cannot be read", async () => {
    await wideDeviceTable();
    let refuseProfiles!: (error: Error) => void;
    const profiles = new Promise<DeviceProfile[]>((_resolve, reject) => {
      refuseProfiles = reject;
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      canChangeProfiles: false,
      api: stubApi({
        listDevices: vi.fn().mockResolvedValue([{ ...devices[0], equipment: [inheritedReceipt] }]),
        listDeviceProfiles: vi.fn(() => profiles),
      }),
    });
    const expectEquipment = () => {
      expect(deepText(el, "[data-test=device-receipt-d1]")).toBe("Kitchen");
      expect(deepText(el, "[data-test=device-slip-d1]")).toBe("");
      expect(
        devicesTable(el).columns.find(({ key }) => key === "slip")!.sortValue!(devices[0]!),
      ).toBe("");
    };
    await flush(el);
    expectEquipment();
    refuseProfiles(new Error("Profile read refused"));
    await flush(el);
    expectEquipment();
  });

  it("shows the equipment columns to someone whose remembered columns predate them, after Shows", async () => {
    const viewport: [number, number] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    // Saved by the table before these columns existed: Battery hidden, Status moved first.
    localStorage.setItem("waitron.devices.table:columns", JSON.stringify({ battery: false }));
    localStorage.setItem(
      "waitron.devices.table:column-order",
      JSON.stringify(["profile", "shows", "battery", "lastSeen"]),
    );
    try {
      const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
        api: stubApi(),
      });
      await flush(el);
      const table = devicesTable(el);
      await table.updateComplete;
      const headers = [...table.shadowRoot!.querySelectorAll("thead th")].map((th) =>
        th.textContent!.replace(/[▲▼]/g, "").trim(),
      );
      expect(headers).toEqual([
        t("devices.name"),
        t("devices.device_profile"),
        t("devices.receipt_printer_now"),
        t("devices.slip_printer_now"),
        t("devices.cash_drawer_now"),
        t("devices.invoice_printer_now"),
        t("devices.default_reader"),
        t("devices.column_last_seen"),
        t("devices.actions"),
      ]);
    } finally {
      localStorage.removeItem("waitron.devices.table:columns");
      localStorage.removeItem("waitron.devices.table:column-order");
    }
  });
});

describe("the Edit dialog", () => {
  type Field = HTMLElement & {
    value: string;
    error: string;
    invalid: boolean;
    name: string;
    label: string;
    required: boolean;
    placeholder: string;
    disabled: boolean;
    options: { value: string; label: string; valueLabel?: string }[];
    inheritedSuffix: string;
  };
  type Button = HTMLElement & { disabled: boolean };

  const editPrinters: Printer[] = [
    printers[0]!,
    { ...printers[0]!, id: "pr2", name: "Terrace" },
    { ...printers[0]!, id: "pr3", name: "Back bar" },
  ];
  const editProfiles: DeviceProfile[] = [
    {
      ...deviceProfiles[0]!,
      id: "pa",
      name: "Counter till",
      capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
      receiptPrinterIds: ["pr3", "pr1", "pr2"],
      paymentSlipPrinterIds: ["pr2"],
    },
    {
      ...deviceProfiles[1]!,
      id: "pb",
      name: "Waiter handheld",
      capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
      receiptPrinterIds: ["pr3", "pr2"],
      paymentSlipPrinterIds: [],
    },
    { ...deviceProfiles[2]!, id: "pk", name: "Pass screen" },
  ];
  function readerEquipment(chosenId: string | null): DeviceRow["equipment"] {
    const reader = readers.find((row) => row.id === chosenId);
    return [
      {
        role: "card_terminal",
        selection: chosenId ? "item" : "default",
        chosenId,
        resolved: reader ? { id: reader.id, name: reader.name, available: reader.active } : null,
      },
    ];
  }
  const till: DeviceRow = {
    ...devices[0]!,
    equipment: readerEquipment("r2"),
    approvedProfileIds: ["pa"],
    id: "t1",
    kind: "pos",
    kitchenScreens: [],
    label: "Cash till 1",
    deviceProfileId: "pa",
    receiptPrinterId: "pr3",
    paymentSlipPrinterId: "pr2",
    madeHereStationIds: ["s2"],
  };
  const kitchen: DeviceRow = {
    ...devices[0]!,
    id: "k1",
    kind: "kds_station",
    label: "Grill display",
    deviceProfileId: "pk",
    receiptPrinterId: null,
    paymentSlipPrinterId: null,
    madeHereStationIds: ["s2"],
  };

  function editApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
    return stubApi({
      listDevices: vi.fn().mockResolvedValue([till, kitchen]),
      listDeviceProfiles: vi.fn().mockResolvedValue(editProfiles),
      listPrinters: vi.fn().mockResolvedValue(editPrinters),
      updateDevice: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
  }

  const field = (el: DevicesScreen, id: string) => q(el, `[data-test=${id}]`) as Field;
  /** Use default on a profile with no default for the role. */
  const useDefaultNone = () => t("equipment.none");
  const printerNone = () => t("equipment.none_printer");
  const inheritOption = (name = useDefaultNone(), trailing?: string) => ({
    value: "",
    label: t("inherit.value").split("{value}").join(name),
    valueLabel: name,
    inherited: true,
    ...(trailing === undefined ? {} : { trailing }),
  });

  async function openEdit(api: DashboardApi, id = "t1"): Promise<DevicesScreen> {
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      panels: PANELS,
    });
    await flush(el);
    dq(el.shadowRoot!, `[data-test=edit-device-${id}]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
    await flush(el);
    await flush(el);
    return el;
  }

  it("a kitchen editor omits its printer controls and saves only the fields it offers", async () => {
    const api = editApi();
    const el = await openEdit(api, "k1");
    for (const test of [
      "edit-receipt-printer",
      "edit-slip-printer",
      "edit-cash-drawer",
      "edit-invoice-printer",
    ])
      expect(q(el, `[data-test=${test}]`)).toBeNull();
    await rename(el, "Kitchen pass");
    await save(el);
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(api.updateDevice).mock.calls[0]![1];
    for (const key of [
      "receiptPrinterId",
      "paymentSlipPrinterId",
      "cashDrawerPrinterId",
      "invoicePrinterId",
    ])
      expect(payload).not.toHaveProperty(key);
  });

  it("kitchen rows show a dash for unsupported printers and drawers", async () => {
    await wideDeviceTable();
    const el = await openEdit(editApi(), "k1");
    for (const key of ["receipt", "slip", "drawer", "invoice"]) {
      const cell = dq(el.shadowRoot!, `[data-test=device-${key}-k1]`)!;
      expect(cell.textContent!.trim()).toBe("—");
      expect(cell.closest("td")!.textContent!.trim()).toBe("—");
    }
  });

  function wtChange(el: DevicesScreen, sel: string, value: string): void {
    q(el, sel)!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  async function bottom(el: DevicesScreen): Promise<string> {
    const row = q(el, "[data-test=edit-actions]") as HTMLElementTagNameMap["wt-form-actions"];
    return (await formMessageOf(row))?.textContent?.trim() ?? "";
  }

  async function save(el: DevicesScreen): Promise<void> {
    q(el, "[data-test=edit-save]")!.click();
    await flush(el);
  }

  /** Save on a dialog as it opened: drawn quiet, and nothing to press. */
  async function expectSaveQuiet(el: DevicesScreen): Promise<void> {
    const button = q(el, "[data-test=edit-save]") as HTMLElementTagNameMap["wt-button"];
    await button.updateComplete;
    expect([button.variant, button.disabled]).toEqual(["secondary", true]);
  }

  /** One edit, so Save has a change to send. */
  async function rename(el: DevicesScreen, name: string): Promise<void> {
    wtChange(el, "[data-test=edit-name]", name);
    await flush(el);
  }

  it("opens a linked device after the complete read and clears its address on close", async () => {
    history.replaceState(null, "", "/devices/device/t1");
    let answer!: (profiles: DeviceProfile[]) => void;
    const api = editApi({
      listDeviceProfiles: vi.fn(
        () => new Promise<DeviceProfile[]>((resolve) => (answer = resolve)),
      ),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      panels: PANELS,
    });
    await vi.waitFor(() => expect(dq(el.shadowRoot!, "[data-test=edit-device-t1]")).not.toBeNull());
    expect(q(el, "[data-test=edit-device-modal]")).toBeNull();
    answer(editProfiles);
    await vi.waitFor(() => expect(field(el, "edit-name")?.value).toBe("Cash till 1"));
    expect(field(el, "edit-profile").value).toBe("pa");
    await clickAndAwaitClose(el, "edit-device-modal", "edit-cancel");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(location.pathname).toBe("/devices");
    expect(document.activeElement).toBe(el);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  });

  it.each(["initial", "history"] as const)(
    "opens a linked device when an initial failed read recovers (%s)",
    async (entry) => {
      history.replaceState(null, "", entry === "initial" ? "/devices/device/t1" : "/devices");
      const liveData = new LiveData();
      const api = Object.assign(
        editApi({
          [entry === "initial" ? "listPrinters" : "listDevices"]: vi
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error(), { code: "connection.failed" }))
            .mockResolvedValue(entry === "initial" ? [] : [till, kitchen]),
        }),
        { liveData },
      );
      const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
      await vi.waitFor(() =>
        expect(
          entry === "initial"
            ? q(el, "[data-stage=unreachable]") !== null
            : devicesTable(el).readError?.unreachable,
        ).toBe(true),
      );
      expect(q(el, "[data-test=edit-device-modal]")).toBeNull();
      if (entry === "history") {
        history.pushState(null, "", "/devices/device/t1");
        window.dispatchEvent(new PopStateEvent("popstate"));
        await flush(el);
        expect(location.pathname).toBe("/devices/device/t1");
        expect(q(el, "[data-test=edit-device-modal]")).toBeNull();
      }
      liveData.refresh();
      await vi.waitFor(() => expect(field(el, "edit-name")?.value).toBe("Cash till 1"));
      expect(location.pathname).toBe("/devices/device/t1");
    },
  );

  it("opens the displayed device when its address is still waiting for a failed read", async () => {
    history.replaceState(null, "", "/devices/device/t1");
    const api = editApi({
      listPrinters: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error(), { code: "connection.failed" })),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await expect.poll(() => q(el, "[data-stage=unreachable]") !== null).toBe(true);
    expect(q(el, "[data-test=edit-device-modal]")).toBeNull();
    const row = devicesTable(el).shadowRoot!.querySelector<HTMLElement>(
      'tr[data-row-key="t1"] a.row-activate',
    )!;
    const push = vi.spyOn(history, "pushState");
    row.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => field(el, "edit-name")?.value).toBe("Cash till 1");
    expect(push).not.toHaveBeenCalled();
    await clickAndAwaitClose(el, "edit-device-modal", "edit-cancel");
    expect(location.pathname).toBe("/devices");
  });

  it("closes a linked editor when the address returns to Devices", async () => {
    history.replaceState(null, "", "/devices/device/t1");
    const { el: host } = await mountWidget<DevicesLeaveHost>("devices-screen-leave-test-host", {
      api: editApi(),
    });
    const el = host.shadowRoot!.querySelector<DevicesScreen>("dashboard-devices-screen")!;
    await vi.waitFor(() => expect(field(el, "edit-name")?.value).toBe("Cash till 1"));
    await host.url.write({ device: null });
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(location.pathname).toBe("/devices");
  });

  it("clears an unknown linked device after loading the list", async () => {
    history.replaceState(null, "", "/devices/device/missing");
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api: editApi() });
    await vi.waitFor(() => expect(location.pathname).toBe("/devices"));
    expect(q(el, "[data-test=edit-device-modal]")).toBeNull();
    await expect
      .poll(
        () =>
          devicesTable(el).querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-banner[variant="floating-dismissible"]',
          )?.message,
      )
      .toBe("Este dispositivo ya no está disponible.");
  });

  it("shows a missing device after restoring the saved profile filter", async () => {
    history.replaceState(null, "", "/devices");
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api: editApi() });
    const table = devicesTable(el);
    await expect.poll(() => table.rows).toHaveLength(2);
    history.replaceState(null, "", "/devices/profile/dp1/device/missing");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => location.pathname).toBe("/devices/profile/dp1");
    await expect.poll(() => table.filterValues("profile")).toEqual(["dp1"]);
    const refusal = () =>
      table.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
    await expect.poll(() => refusal()?.message).toBe(t("devices.linked_device_missing"));
    table.chooseFilter("profile", []);
    await expect.poll(refusal).toBeNull();
  });

  it("keeps a linked draft through live reads and clears its address when the device goes", async () => {
    history.replaceState(null, "", "/devices/device/t1");
    const liveData = new LiveData();
    const api = Object.assign(editApi(), { liveData });
    const { el: host } = await mountWidget<DevicesLeaveHost>("devices-screen-leave-test-host", {
      api,
    });
    const el = host.shadowRoot!.querySelector<DevicesScreen>("dashboard-devices-screen")!;
    await vi.waitFor(() => expect(field(el, "edit-name")?.value).toBe("Cash till 1"));
    await rename(el, "Front counter");
    vi.mocked(api.listDevices).mockResolvedValue([{ ...till, label: "Saved name" }, kitchen]);
    liveData.invalidate([{ type: "devices", id: "t1" }]);
    await vi.waitFor(() => expect(deepText(el, "[data-test=device-label-t1]")).toBe("Saved name"));
    expect(field(el, "edit-name").value).toBe("Front counter");
    vi.mocked(api.listDevices).mockResolvedValue([kitchen]);
    liveData.invalidate([{ type: "devices", id: "t1" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(location.pathname).toBe("/devices");
  });

  // At 1280px wide the standard size is not capped by the window: 42rem (672px).
  it("is the standard width on desktop", async () => {
    await page.viewport(1280, 900);
    const el = await openEdit(editApi());
    const dialog = q(el, "[data-test=edit-device-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(dialog.getBoundingClientRect().width).toBeCloseTo(672, 0);
  });

  it("keeps the Spanish profile-switch hint within the field width", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const el = await openEdit(editApi());
    const profileField = field(el, "edit-profile").shadowRoot!.querySelector('[part="field"]')!;
    const hint = q(el, "#approved-profiles-hint")!;
    expect(hint.getBoundingClientRect().right).toBeLessThanOrEqual(
      profileField.getBoundingClientRect().right,
    );
  });

  it("pre-fills every field of a till from the device", async () => {
    const api = editApi();
    const el = await openEdit(api);

    const name = field(el, "edit-name");
    expect([name.name, name.required, name.getAttribute("label"), name.value]).toEqual([
      "name",
      true,
      t("devices.name"),
      "Cash till 1",
    ]);
    const profile = field(el, "edit-profile");
    expect([profile.name, profile.required, profile.label, profile.value]).toEqual([
      "profileId",
      true,
      t("devices.device_profile"),
      "pa",
    ]);
    // Required: there is no "no profile" choice.
    expect(profile.options).toEqual([
      { value: "pa", label: `Counter till · ${t("device_profiles.kind.pos")}` },
      { value: "pb", label: `Waiter handheld · ${t("device_profiles.kind.pos")}` },
      { value: "pk", label: `Pass screen · ${t("device_profiles.kind.kds")}` },
    ]);
    expect(q(el, "[data-test=edit-screen]")).toBeNull();

    const receipt = field(el, "edit-receipt-printer");
    expect([receipt.name, receipt.label, receipt.value]).toEqual([
      "receiptPrinterId",
      t("devices.receipt_printer_now"),
      "pr3",
    ]);
    expect(receipt.options).toEqual([
      inheritOption(printerNone()),
      { value: "pr3", label: "Back bar", trailing: "80 mm" },
      { value: "pr1", label: "Kitchen", trailing: "80 mm" },
      { value: "pr2", label: "Terrace", trailing: "80 mm" },
    ]);
    const slip = field(el, "edit-slip-printer");
    expect([slip.name, slip.label, slip.value]).toEqual([
      "paymentSlipPrinterId",
      t("devices.slip_printer_now"),
      "pr2",
    ]);
    expect(slip.options).toEqual([
      inheritOption(printerNone()),
      { value: "pr2", label: "Terrace", trailing: "80 mm" },
    ]);

    const madeHere = field(el, "edit-made-here");
    expect([madeHere.name, madeHere.label, madeHere.value]).toEqual([
      "madeHereStationIds",
      t("devices.made_here"),
      "s2",
    ]);
    expect(madeHere.options).toEqual([
      { value: "", label: t("devices.nowhere") },
      { value: "s1", label: "Hot line" },
      { value: "s2", label: "Drinks" },
    ]);

    expect(api.listReaders).toHaveBeenCalledTimes(1);
    const reader = field(el, "edit-reader");
    expect([reader.name, reader.label, reader.value]).toEqual([
      "defaultReaderId",
      t("devices.default_reader"),
      "r2",
    ]);
    // Only active readers, by name and a friendly provider label, after a leading none option.
    expect(reader.options).toEqual([
      inheritOption(useDefaultNone()),
      { value: "r1", label: "Front counter (Acme Pay)" },
      { value: "r2", label: "Bar (Zeta Pay)" },
    ]);
  });

  it("says the printers are loading, not Use default (None) alone, while the printer list loads", async () => {
    let answer!: (rows: Printer[]) => void;
    const el = await openEdit(
      editApi({
        listPrinters: vi.fn(() => new Promise<Printer[]>((resolve) => (answer = resolve))),
      }),
    );
    const shown = (id: string) =>
      q(el, `[data-test=${id}]`)!.shadowRoot!.querySelector("button.trigger .value")!;
    for (const id of ["edit-receipt-printer", "edit-slip-printer"]) {
      expect(field(el, id).options).toEqual([]);
      expect(field(el, id).disabled).toBe(true);
      expect(shown(id).textContent!.trim()).toBe(t("device_profiles.printers_loading"));
    }
    const shapes = () =>
      el.shadowRoot!.querySelectorAll('[data-edit-section="equipment"] wt-placeholder');
    for (const id of ["edit-receipt-printer", "edit-slip-printer"]) {
      await expect
        .poll(() =>
          q(el, `[data-test=${id}]`)!
            .parentElement!.querySelector("wt-placeholder")
            ?.checkVisibility(),
        )
        .toBe(true);
    }
    answer(editPrinters);
    await flush(el);
    expect(shapes()).toHaveLength(0);
    expect(field(el, "edit-receipt-printer").value).toBe("pr3");
    expect(field(el, "edit-receipt-printer").disabled).toBe(false);
    expect(shown("edit-receipt-printer").textContent!.trim()).toBe("Back bar");
    expect(
      q(el, "[data-test=edit-receipt-printer]")!
        .shadowRoot!.querySelector("button.trigger .value-line .option-trailing")!
        .textContent!.trim(),
    ).toBe("80 mm");
  });

  it("says the printers could not be read, not Use default (None) alone, after the printer read failed", async () => {
    const el = await openEdit(
      editApi({ listPrinters: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    );
    const receipt = q(el, "[data-test=edit-receipt-printer]")!;
    expect(field(el, "edit-receipt-printer").options).toEqual([]);
    expect(receipt.shadowRoot!.querySelector("button.trigger .value")!.textContent!.trim()).toBe(
      t("printers.refresh_failed"),
    );
  });

  it("says the printers could not be read once their read fails with the code another read's failure already shows", async () => {
    const api = Object.assign(
      editApi({
        listPagePrinters: vi.fn(() => new Promise<PagePrinterRow[]>(() => {})),
        pairingMode: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      }),
      { liveData: new LiveData() },
    );
    const el = await openEdit(api);
    const shown = () =>
      q(el, "[data-test=edit-receipt-printer]")!
        .shadowRoot!.querySelector("button.trigger .value")!
        .textContent!.trim();
    expect(shown()).toBe(t("device_profiles.printers_loading"));

    vi.mocked(api.listPrinters).mockRejectedValue({ code: "connection.failed" });
    api.liveData.invalidate([{ type: "print_jobs" }]);
    await vi.waitFor(() => expect(api.listPrinters).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.listDevices).toHaveBeenCalledTimes(1);
    expect(shown()).toBe(t("printers.refresh_failed"));
  });

  it("shows None as the chosen printer of a device that has none", async () => {
    const el = await openEdit(
      editApi({
        listDevices: vi
          .fn()
          .mockResolvedValue([{ ...till, receiptPrinterId: null, paymentSlipPrinterId: null }]),
      }),
    );
    const shown = (id: string) =>
      q(el, `[data-test=${id}]`)!.shadowRoot!.querySelector("button.trigger .value")!;
    for (const id of ["edit-receipt-printer", "edit-slip-printer"]) {
      expect(field(el, id).value).toBe("");
      expect(shown(id).textContent!.trim()).toBe(printerNone());
      expect(field(el, id).options[0]).toEqual(inheritOption(printerNone()));
      expect(field(el, id).placeholder).toBe("");
    }
  });

  it("says Ninguna for a missing printer and Ninguno for a missing drawer or reader", async () => {
    const bare = { ...till, receiptPrinterId: null, paymentSlipPrinterId: null, equipment: [] };
    const el = await openEdit(
      editApi({
        listDevices: vi.fn().mockResolvedValue([bare]),
        listDeviceProfiles: vi.fn().mockResolvedValue([
          {
            ...editProfiles[0],
            capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
          },
        ]),
      }),
    );
    const columns = devicesTable(el).columns;
    const inTable = Object.fromEntries(
      ["receipt", "slip", "invoice", "drawer", "reader"].map((key) => [
        key,
        columns.find((column) => column.key === key)!.sortValue!(bare),
      ]),
    );
    const inEditor = Object.fromEntries(
      [
        "edit-receipt-printer",
        "edit-slip-printer",
        "edit-invoice-printer",
        "edit-cash-drawer",
        "edit-reader",
      ].map((id) => [id, field(el, id).options[0]?.valueLabel]),
    );
    expect({ inTable, inEditor }).toEqual({
      inTable: {
        receipt: "Ninguna",
        slip: "Ninguna",
        invoice: "Ninguna",
        drawer: "Ninguno",
        reader: "Ninguno",
      },
      inEditor: {
        "edit-receipt-printer": "Ninguna",
        "edit-slip-printer": "Ninguna",
        "edit-invoice-printer": "Ninguna",
        "edit-cash-drawer": "Ninguno",
        "edit-reader": "Ninguno",
      },
    });
  });

  it("shows None as the chosen card reader of a device that has none", async () => {
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment(null) }]),
    });
    const el = await openEdit(api);
    const shown = q(el, "[data-test=edit-reader]")!.shadowRoot!.querySelector(
      "button.trigger .value",
    )!;
    expect(field(el, "edit-reader").value).toBe("");
    expect(shown.textContent!.trim()).toBe(useDefaultNone());
    expect(field(el, "edit-reader").options[0]).toEqual(inheritOption());
    expect(field(el, "edit-reader").inheritedSuffix).toBe(t("inherit.suffix"));
    expect(field(el, "edit-reader").placeholder).toBe("");
  });

  it("changing profile previews the listed receipt printer and inherits the unlisted slip printer", async () => {
    const el = await openEdit(editApi());
    await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
    await flush(el);

    const receipt = field(el, "edit-receipt-printer");
    expect(receipt.value).toBe("pr3");
    expect(receipt.options.map((o) => o.value)).toEqual(["", "pr3", "pr2"]);
    const slip = field(el, "edit-slip-printer");
    expect(slip.value).toBe("");
    expect(slip.options.map((o) => o.value)).toEqual([""]);
  });

  describe("a printer the device holds that its profile no longer lists", () => {
    const moved: Printer = { ...printers[0]!, id: "pr4", name: "Room" };
    // pa lists pr4 nowhere, and pr3 only as a receipt printer; the device holds it for payment slips.
    const holding: DeviceRow = { ...till, receiptPrinterId: "pr4", paymentSlipPrinterId: "pr3" };
    const holdingApi = () =>
      editApi({
        listDevices: vi.fn().mockResolvedValue([holding]),
        listPrinters: vi.fn().mockResolvedValue([...editPrinters, moved]),
      });

    it("is not offered, and no field says it is off the profile, in English and Spanish", async () => {
      const before = currentLocale();
      try {
        for (const locale of ["en", "es-ES"] as const) {
          setLocale(locale);
          const el = await openEdit(holdingApi());
          const receipt = field(el, "edit-receipt-printer");
          expect(receipt.value).toBe("pr4");
          expect(receipt.options).toEqual([
            inheritOption(printerNone()),
            { value: "pr3", label: "Back bar", trailing: "80 mm" },
            { value: "pr1", label: "Kitchen", trailing: "80 mm" },
            { value: "pr2", label: "Terrace", trailing: "80 mm" },
          ]);
          const slip = field(el, "edit-slip-printer");
          expect(slip.value).toBe("pr3");
          expect(slip.options).toEqual([
            inheritOption(printerNone()),
            { value: "pr2", label: "Terrace", trailing: "80 mm" },
          ]);
          for (const id of ["edit-receipt-printer", "edit-slip-printer"]) {
            const text = q(el, `[data-test=${id}]`)!.shadowRoot!.textContent!;
            expect(text).not.toMatch(/not on this profile|no está en este perfil/);
          }
          cleanupWidgets();
        }
      } finally {
        setLocale(before);
      }
    });

    it("Save keeps both, unchanged", async () => {
      const api = holdingApi();
      const el = await openEdit(api);
      await expectSaveQuiet(el);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toEqual({ name: "Cash till 2" });
    });

    it("can be swapped for one the profile lists, and is not offered to take back", async () => {
      const api = holdingApi();
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-receipt-printer]")!, "pr1");
      await flush(el);
      expect(field(el, "edit-receipt-printer").value).toBe("pr1");
      expect(field(el, "edit-receipt-printer").options.map((o) => o.value)).toEqual([
        "",
        "pr3",
        "pr1",
        "pr2",
      ]);
    });

    it("is no longer offered once the profile changes", async () => {
      const el = await openEdit(holdingApi());
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await flush(el);
      const receipt = field(el, "edit-receipt-printer");
      expect(receipt.value).toBe("");
      expect(receipt.options.map((o) => o.value)).toEqual(["", "pr3", "pr2"]);
      const slip = field(el, "edit-slip-printer");
      expect(slip.value).toBe("");
      expect(slip.options.map((o) => o.value)).toEqual([""]);
    });

    it("is not offered while the printer list does not hold it, and Save still keeps it", async () => {
      const api = editApi({
        listDevices: vi.fn().mockResolvedValue([holding]),
        listPrinters: vi.fn().mockResolvedValue(editPrinters),
      });
      const el = await openEdit(api);
      const receipt = field(el, "edit-receipt-printer");
      expect(receipt.value).toBe("pr4");
      expect(receipt.options.map((o) => o.value)).toEqual(["", "pr3", "pr1", "pr2"]);
      await expectSaveQuiet(el);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toEqual({ name: "Cash till 2" });
    });
  });

  it("Save sends exactly the edit, then closes, without calling listDevices itself", async () => {
    const api = editApi();
    const el = await openEdit(api);
    wtChange(el, "[data-test=edit-name]", "  Cash till 2 ");
    await chooseOption(q(el, "[data-test=edit-receipt-printer]")!, "pr1");
    await chooseOption(q(el, "[data-test=edit-slip-printer]")!, "");
    await chooseOption(q(el, "[data-test=edit-made-here]")!, "s1");
    await flush(el);
    await save(el);

    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", {
      name: "Cash till 2",
      receiptPrinterId: "pr1",
      paymentSlipPrinterId: null,
      madeHereStationIds: ["s1"],
    });
    expect(api.listDevices).toHaveBeenCalledTimes(1);
  });

  it("renames without restoring a profile or printer changed on the till while Edit was open", async () => {
    const liveData = new LiveData();
    const api = Object.assign(editApi(), { liveData });
    const el = await openEdit(api);
    const reads = vi.mocked(api.listDevices).mock.calls.length;
    vi.mocked(api.listDevices).mockResolvedValue([
      { ...till, deviceProfileId: "pb", receiptPrinterId: "pr1" },
      kitchen,
    ]);
    liveData.invalidate([{ type: "devices", id: "t1" }]);
    await vi.waitFor(() => expect(api.listDevices).toHaveBeenCalledTimes(reads + 1));
    await rename(el, "Front counter");
    await save(el);
    expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", { name: "Front counter" });
  });

  it("a saved edit reaches the list with no live notice, read once, and once more on the notice", async () => {
    const liveData = new LiveData();
    const api = Object.assign(editApi(), { liveData });
    const el = await openEdit(api);
    await rename(el, "Front counter");
    const reads = vi.mocked(api.listDevices).mock.calls.length;
    vi.mocked(api.listDevices).mockResolvedValue([{ ...till, label: "Front counter" }, kitchen]);
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    await vi.waitFor(() =>
      expect(deepText(el, "[data-test=device-label-t1]")).toBe("Front counter"),
    );
    await flush(el);
    expect(api.listDevices).toHaveBeenCalledTimes(reads + 1);
    liveData.invalidate([{ type: "devices", id: "t1" }]);
    await vi.waitFor(() => expect(api.listDevices).toHaveBeenCalledTimes(reads + 2));
  });

  it("chooses No to clear the prep station", async () => {
    const api = editApi();
    const el = await openEdit(api);
    await chooseOption(q(el, "[data-test=edit-made-here]")!, "");
    expect(
      q(el, "[data-test=edit-made-here]")!.shadowRoot!.querySelector(".value")!.textContent!.trim(),
    ).toBe(t("devices.nowhere"));
    await save(el);
    await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.updateDevice).mock.calls[0]![1].madeHereStationIds).toEqual([]);
  });

  it("shows the full prep station label on a Galician phone", async () => {
    const before = currentLocale();
    const size = [innerWidth, innerHeight] as const;
    try {
      setLocale("gl-ES");
      await page.viewport(390, 844);
      const el = await openEdit(editApi());
      const label = field(el, "edit-made-here").shadowRoot!.querySelector<HTMLElement>(
        ".field-label-text",
      )!;
      expect(label.textContent).toContain(t("devices.made_here"));
      expect(getComputedStyle(label).whiteSpace).toBe("normal");
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    } finally {
      setLocale(before);
      await page.viewport(...size);
    }
  });

  it("shows a handheld's retained station and saves a new choice", async () => {
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, deviceProfileId: "pb" }]),
    });
    const el = await openEdit(api);
    const station = field(el, "edit-made-here");
    expect(station?.value).toBe("s2");
    const explanation = () => q(el, "[data-test=made-here-hint]");
    expect(explanation()?.textContent?.trim()).toBe(t("devices.made_here_hint"));
    expect(explanation()).toBeVisible();
    await chooseOption(station, "");
    expect(explanation()?.textContent?.trim()).toBe(t("devices.made_here_hint"));
    expect(explanation()).toBeVisible();
    expect(station.shadowRoot!.querySelector("[data-hint]")?.textContent).toBe(
      t("devices.made_here_hint"),
    );
    await chooseOption(station, "s1");
    expect(explanation()).toBeVisible();
    await save(el);
    await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.updateDevice).mock.calls[0]![1].madeHereStationIds).toEqual(["s1"]);
  });

  it("keeps the assigned station when switching to a handheld profile with no station list", async () => {
    const api = editApi({ listStations: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
    const el = await openEdit(api);
    await chooseOption(field(el, "edit-profile"), "pb");
    await save(el);

    await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
    const body = vi.mocked(api.updateDevice).mock.calls[0]![1];
    expect(body.profileId).toBe("pb");
    expect(body).not.toHaveProperty("madeHereStationIds");
  });

  it("shows a handheld's late station assignment without enabling Save", async () => {
    let deliver!: (value: Station[]) => void;
    const pending = new Promise<Station[]>((resolve) => (deliver = resolve));
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, deviceProfileId: "pb" }]),
      listStations: vi.fn().mockReturnValue(pending),
    });
    const el = await openEdit(api);
    await expectSaveQuiet(el);
    deliver(stations);

    await vi.waitFor(() => expect(field(el, "edit-made-here").value).toBe("s2"));
    await expectSaveQuiet(el);
  });

  it("saves a kitchen screen whose stored made-here station was switched off after this screen read its stations", async () => {
    // The server refuses a switched-off made-here station; this screen's list still has it on.
    const api = editApi({
      updateDevice: vi
        .fn()
        .mockImplementation((_id: string, body: Record<string, unknown>) =>
          Array.isArray(body.madeHereStationIds) && body.madeHereStationIds.includes("s2")
            ? Promise.reject({ code: "station.not_found" })
            : Promise.resolve(undefined),
        ),
    });
    const el = await openEdit(api, "k1");
    wtChange(el, "[data-test=edit-name]", "Display 2");
    await flush(el);
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
  });

  it("omits a switched-off or unlisted stored station from Made here and from what Save sends", async () => {
    const stored: DeviceRow = { ...till, madeHereStationIds: ["s2", "switched-off", "gone"] };
    const grill: Station = { ...stations[0]!, id: "grill", name: "Grill" };
    const off: Station = { ...stations[0]!, id: "switched-off", name: "Old", active: false };
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([stored]),
      listStations: vi.fn().mockResolvedValue([...stations, off, grill]),
    });
    const el = await openEdit(api);
    expect(field(el, "edit-made-here").options.map((option) => option.value)).toEqual([
      "",
      "s1",
      "s2",
      "grill",
    ]);
    await chooseOption(q(el, "[data-test=edit-made-here]")!, "grill");
    await flush(el);
    await save(el);
    await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.updateDevice).mock.calls[0]![1].madeHereStationIds).toEqual(["grill"]);
  });

  it.each([
    { pick: "r1", sent: "r1" },
    { pick: "", sent: null },
  ])("saves a changed reader ($pick) in the device PATCH", async ({ pick, sent }) => {
    const api = editApi();
    const el = await openEdit(api);
    await chooseOption(q(el, "[data-test=edit-reader]")!, pick);
    await flush(el);
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", { cardReaderId: sent });
  });

  it("a failed reader save keeps the dialog open with its error under the reader, the name still unsaved", async () => {
    const api = Object.assign(
      editApi({ updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found" }) }),
      { liveData: new LiveData() },
    );
    const el = await openEdit(api);
    wtChange(el, "[data-test=edit-name]", "Cash till 2");
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    const reads = vi.mocked(api.listDevices).mock.calls.length;
    await save(el);

    await vi.waitFor(() =>
      expect(field(el, "edit-reader").error).toBe(codeMessage("reader.not_found")),
    );
    expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
    expect(field(el, "edit-name").error).toBe("");
    expect(await bottom(el)).toBe("");
    expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(false);
    expect(api.listDevices).toHaveBeenCalledTimes(reads + 1);
    expect(field(el, "edit-name").value).toBe("Cash till 2");
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r2");
    await flush(el);
    expect(field(el, "edit-reader").error).toBe("");
  });

  it.each([
    ["en", "That card reader no longer exists."],
    ["es", "Ese lector de tarjetas ya no existe."],
  ] as const)(
    "a deleted reader picked from a stale list is refused in %s, then read again: no longer offered, the device on Use default",
    async (locale, sentence) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const api = editApi({
          listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment(null) }]),
          updateDevice: vi
            .fn()
            .mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
        });
        const el = await openEdit(api);
        const reads = vi.mocked(api.listReaders).mock.calls.length;
        vi.mocked(api.listReaders).mockResolvedValue(readers.filter((r) => r.id !== "r1"));
        vi.mocked(api.getProfileReaders).mockResolvedValue({
          readerIds: ["r2", "r3"],
          defaultReaderId: null,
        });
        await rename(el, "Cash till 2");
        await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
        await flush(el);
        await save(el);

        await vi.waitFor(() => expect(field(el, "edit-reader").error).toBe(sentence));
        expect(await bottom(el)).toBe("");
        expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
        expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", {
          name: "Cash till 2",
          cardReaderId: "r1",
        });

        await vi.waitFor(() =>
          expect(vi.mocked(api.listReaders).mock.calls.length).toBe(reads + 1),
        );
        await flush(el);
        const reader = field(el, "edit-reader");
        expect(reader.options.map((option) => option.value)).toEqual(["", "r2"]);
        expect(reader.options.map((option) => option.label).join(" ")).not.toContain(
          "Front counter",
        );
        expect(reader.value).toBe("");
        expect(reader.error).toBe(sentence);
        expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(false);
        await rename(el, "Cash till 1");
        await expectSaveQuiet(el);
      } finally {
        setLocale(before);
      }
    },
  );

  it.each(["r2", "r3"])(
    "after a deleted reader is refused, the device shows its stored reader %s again",
    async (stored) => {
      const api = editApi({
        listDevices: vi
          .fn()
          .mockResolvedValueOnce([till, kitchen])
          .mockResolvedValue([kitchen, { ...till, equipment: readerEquipment(stored) }]),
        updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
      });
      const el = await openEdit(api);
      expect(field(el, "edit-reader").value).toBe("r2");
      vi.mocked(api.listReaders).mockResolvedValue(readers.filter((r) => r.id !== "r1"));
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);

      await vi.waitFor(() => expect(field(el, "edit-reader").value).toBe(stored));
      const options = field(el, "edit-reader").options;
      expect(options.map((option) => option.value)).not.toContain("r1");
      expect(options).toContainEqual(
        stored === "r3"
          ? { value: "r3", label: "Old terminal (Acme Pay)", fixed: true }
          : { value: "r2", label: "Bar (Zeta Pay)" },
      );
      expect(field(el, "edit-reader").error).toBe(codeMessage("reader.not_found"));
      await expectSaveQuiet(el);
    },
  );

  it("a reader picked while the deleted reader's re-read is unanswered is kept", async () => {
    let answer!: (rows: ReaderRow[]) => void;
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment(null) }]),
      updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
    });
    const el = await openEdit(api);
    vi.mocked(api.listReaders).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    await save(el);
    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r2");
    await flush(el);

    answer(readers.filter((r) => r.id !== "r1"));
    await flush(el);
    await flush(el);

    expect(field(el, "edit-reader").value).toBe("r2");
    expect(field(el, "edit-reader").error).toBe("");
    expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(false);
  });

  it.each([
    ["answering", "after"],
    ["failing", "after"],
    ["answering", "before"],
  ] as const)(
    "a deleted reader's re-read %s %s a later Save of another reader leaves the next reader change saved",
    async (outcome, timing) => {
      let answer!: (rows: ReaderRow[]) => void;
      let fail!: (error: unknown) => void;
      let finishSecondSave!: () => void;
      let stored: string | null = null;
      const api = editApi({
        listDevices: vi.fn(async () => [{ ...till, equipment: readerEquipment(stored) }]),
        updateDevice: vi.fn(
          async (_id: string, { cardReaderId }: { cardReaderId: string | null }) => {
            if (cardReaderId === "r1") throw { code: "reader.not_found", params: { id: "r1" } };
            if (cardReaderId === "r2")
              await new Promise<void>((resolve) => (finishSecondSave = resolve));
            stored = cardReaderId;
          },
        ),
      });
      const el = await openEdit(api);
      vi.mocked(api.listReaders).mockReturnValueOnce(
        new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        }),
      );
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
      if (timing === "before") {
        answer(readers.filter((r) => r.id !== "r1"));
        await flush(el);
      }

      await chooseOption(q(el, "[data-test=edit-reader]")!, "r2");
      await flush(el);
      await save(el);
      await rename(el, "Still editing");
      finishSecondSave();
      await flush(el);
      expect(stored).toBe("r2");
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
      if (timing === "after") {
        if (outcome === "answering") answer(readers.filter((r) => r.id !== "r1"));
        else fail({ code: "connection.failed" });
      }
      await flush(el);
      await flush(el);
      expect(await bottom(el)).toBe("");

      await chooseOption(q(el, "[data-test=edit-reader]")!, "");
      await flush(el);
      await save(el);
      expect(stored).toBeNull();
      expect(vi.mocked(api.updateDevice).mock.calls.map((call) => call[1].cardReaderId)).toEqual([
        "r1",
        "r2",
        null,
      ]);
    },
  );

  it("retrying a deleted reader's failed re-read keeps the save refusal", async () => {
    const api = editApi({
      updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
    });
    const el = await openEdit(api);
    vi.mocked(api.listReaders).mockRejectedValue({ code: "connection.failed" });
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    await save(el);

    await vi.waitFor(() =>
      expect(q(el, "[data-test=edit-device-modal] [data-stage=unreachable]")).not.toBeNull(),
    );
    vi.mocked(api.listReaders).mockResolvedValue(readers);
    await userEvent.click(q(el, "[data-test=edit-device-modal] [data-first-read-retry]")!);
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).toBeNull());
    expect(api.listReaders).toHaveBeenCalledTimes(3);
    expect(api.updateDevice).toHaveBeenCalledOnce();
    expect(field(el, "edit-reader").error).toBe(codeMessage("reader.not_found"));
  });

  async function openEditInHost(
    api: DashboardApi,
  ): Promise<{ host: DevicesLeaveHost; el: DevicesScreen }> {
    const { el: host } = await mountWidget<DevicesLeaveHost>("devices-screen-leave-test-host", {
      api,
    });
    const el = host.shadowRoot!.querySelector<DevicesScreen>("dashboard-devices-screen")!;
    await flush(el);
    dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
    await flush(el);
    await flush(el);
    return { host, el };
  }

  it("after a deleted reader's re-read puts the device back on Use default, leaving still asks about the unsaved name", async () => {
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment(null) }]),
      updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
    });
    const { el } = await openEditInHost(api);
    vi.mocked(api.listReaders).mockResolvedValue(readers.filter((r) => r.id !== "r1"));
    await rename(el, "Cash till 2");
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    await save(el);

    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(field(el, "edit-reader").value).toBe("");
    expect(unloadAsks()).toBe(true);
    await rename(el, "Cash till 1");
    expect(unloadAsks()).toBe(false);
  });

  it.each(["answers", "fails"] as const)(
    "a deleted reader's re-read that %s after Edit was discarded and opened again leaves the new dialog alone",
    async (outcome) => {
      let resolve!: (rows: ReaderRow[]) => void;
      let reject!: (error: unknown) => void;
      const api = editApi({
        listDevices: vi
          .fn()
          .mockResolvedValueOnce([{ ...till, equipment: [] }])
          .mockResolvedValue([till]),
        updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
      });
      const { el } = await openEditInHost(api);
      vi.mocked(api.listReaders)
        .mockReturnValueOnce(
          new Promise<ReaderRow[]>((res, rej) => {
            resolve = res;
            reject = rej;
          }),
        )
        .mockResolvedValue(readers);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));

      q(el, "[data-test=edit-cancel]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
      dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
      await vi.waitFor(() => expect(field(el, "edit-reader")?.disabled).toBe(false));
      expect(api.listReaders).toHaveBeenCalledTimes(3);

      if (outcome === "answers") resolve([]);
      else reject({ code: "connection.failed" });
      await flush(el);
      await flush(el);

      const reader = field(el, "edit-reader");
      expect(reader.options.map((option) => option.value)).toEqual(["", "r1", "r2"]);
      expect(reader.value).toBe("");
      expect(reader.error).toBe("");
      expect(await bottom(el)).toBe("");
      await expectSaveQuiet(el);
      expect(unloadAsks()).toBe(false);
    },
  );

  it("not told up front, a reader read the server refuses for want of hardware.manage drops the reader field, and nothing else is refused", async () => {
    const notPermitted = { code: "authorization.not_permitted" };
    const api = editApi({
      listReaders: vi.fn().mockRejectedValue(notPermitted),
    });
    const el = await openEdit(api);
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
    expect(await bottom(el)).toBe("");
    expect(q(el, "wt-data-table wt-banner, [data-first-read-failed]")).toBeNull();
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Cash till 2" });
  });

  it("told the session cannot manage card readers, never draws the reader field nor asks about readers", async () => {
    const api = editApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      panels: PANELS,
      canManageReaders: false,
    });
    await flush(el);
    dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
    await flush(el);
    await flush(el);
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
    expect(api.listReaders).not.toHaveBeenCalled();
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Cash till 2" });
  });

  it("told the session can manage card readers, draws the reader field disabled while it loads, then ready", async () => {
    let answer!: (value: ReaderRow[]) => void;
    const api = editApi({
      listReaders: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      panels: PANELS,
      canManageReaders: true,
    });
    await flush(el);
    dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
    await flush(el);
    expect(field(el, "edit-reader").disabled).toBe(true);
    expect(api.listReaders).toHaveBeenCalledTimes(1);
    answer(readers);
    await flush(el);
    expect(field(el, "edit-reader").disabled).toBe(false);
    expect(field(el, "edit-reader").value).toBe("r2");
  });

  it("losing hardware.manage while Edit is open removes the reader field and Save leaves the reader alone", async () => {
    const api = editApi();
    const el = await openEdit(api);
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    el.canManageReaders = false;
    await flush(el);
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
    // The reader change went with the field, so Save waits for another edit.
    await expectSaveQuiet(el);
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Cash till 2" });
  });

  it("a reader read still pending when hardware.manage is lost does not bring the field back", async () => {
    let answer!: (value: ReaderRow[]) => void;
    const api = editApi({
      listReaders: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))),
    });
    const el = await openEdit(api);
    expect(field(el, "edit-reader").disabled).toBe(true);
    el.canManageReaders = false;
    await flush(el);
    answer(readers);
    await flush(el);
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
  });

  it("regaining hardware.manage while Edit is open does not draw the reader until Edit is opened again", async () => {
    let answer!: (value: ReaderRow[]) => void;
    const api = editApi({
      listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment("r1") }]),
      listReaders: vi
        .fn()
        .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        .mockResolvedValue(readers),
    });
    const el = await openEdit(api);
    el.canManageReaders = false;
    await flush(el);
    el.canManageReaders = true;
    await flush(el);
    answer(readers);
    await flush(el);
    expect(q(el, "[data-test=edit-reader]")).toBeNull();
    expect(api.listReaders).toHaveBeenCalledTimes(1);

    await clickAndAwaitClose(el, "edit-device-modal", "edit-cancel");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
    await vi.waitFor(() => expect(field(el, "edit-reader")?.disabled).toBe(false));
    expect(api.listReaders).toHaveBeenCalledTimes(2);
    expect(field(el, "edit-reader").value).toBe("r1");
  });

  it("losing hardware.manage clears a reader read's failure from Edit", async () => {
    const api = editApi({
      listReaderHolders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await openEdit(api);
    expect(q(el, "[data-test=edit-device-modal] [data-stage=unreachable]")).not.toBeNull();
    el.canManageReaders = false;
    await flush(el);
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    expect(await bottom(el)).toBe("");
  });

  it("losing hardware.manage clears a refused reader save, and Save then closes Edit", async () => {
    const api = editApi({
      updateDevice: vi.fn().mockRejectedValueOnce({ code: "reader.not_found" }),
    });
    const el = await openEdit(api);
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    await save(el);
    await vi.waitFor(() =>
      expect(field(el, "edit-reader").error).toBe(codeMessage("reader.not_found")),
    );
    el.canManageReaders = false;
    await flush(el);
    expect(await bottom(el)).toBe("");
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledTimes(2);
    expect(api.updateDevice).toHaveBeenLastCalledWith("t1", { name: "Cash till 2" });
  });

  it("preselects no reader when the device has none", async () => {
    const el = await openEdit(
      editApi({
        listDevices: vi.fn().mockResolvedValue([{ ...till, equipment: readerEquipment(null) }]),
      }),
    );
    expect(field(el, "edit-reader").value).toBe("");
    expect(field(el, "edit-reader").disabled).toBe(false);
  });

  it("uses the newly chosen profile when retrying the initial reader list", async () => {
    const api = editApi();
    vi.mocked(api.listReaders).mockRejectedValueOnce({ code: "connection.failed" });
    const el = await openEdit(api);
    await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
    await flush(el);
    await userEvent.click(q(el, "[data-test=edit-device-modal] [data-first-read-retry]")!);
    await vi.waitFor(() => expect(field(el, "edit-reader").disabled).toBe(false));
    expect(field(el, "edit-reader").value).toBe("r2");
    expect(api.getProfileReaders).toHaveBeenLastCalledWith("pb");
  });

  it("retries reader choices without losing an edited name", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1280, 900);
    const api = editApi();
    vi.mocked(api.listReaders).mockRejectedValueOnce({ code: "server.internal" });
    const el = await openEdit(api);
    await rename(el, "Cash till 2");
    const modal = q(el, "[data-test=edit-device-modal]")!;
    const panel = modal.querySelector("[data-first-read-failed]")!;
    expect(
      field(el, "edit-name").getBoundingClientRect().top - panel.getBoundingClientRect().bottom,
    ).toBeGreaterThan(0);
    expect(panel.getBoundingClientRect().right).toBeCloseTo(
      field(el, "edit-name").shadowRoot!.querySelector("[part=field]")!.getBoundingClientRect()
        .right,
      0,
    );
    expect(modal.textContent).toContain(t("payments.readers_load_failed"));
    await userEvent.click(modal.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(field(el, "edit-reader").disabled).toBe(false));
    expect(field(el, "edit-reader").value).toBe("r2");
    expect(field(el, "edit-name").value).toBe("Cash till 2");
    expect(api.listReaders).toHaveBeenCalledTimes(2);
    expect(api.updateDevice).not.toHaveBeenCalled();
  });

  it("a reader that cannot be read is left alone: the field is disabled and the panel explains why", async () => {
    const api = editApi({
      listReaderHolders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await openEdit(api);
    expect(field(el, "edit-reader").disabled).toBe(true);
    expect(field(el, "edit-reader").error).toBe("");
    expect(q(el, "[data-test=edit-device-modal] [data-stage=unreachable]")).not.toBeNull();
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Cash till 2" });
  });

  it("a blank name holds Save until it is filled", async () => {
    const api = editApi();
    const el = await openEdit(api);
    wtChange(el, "[data-test=edit-name]", "   ");
    await flush(el);
    await save(el);

    expect(api.updateDevice).not.toHaveBeenCalled();
    expect(field(el, "edit-name").error).toBe(EMPTY_REQUIRED);
    const name = q(el, "[data-test=edit-name]")!;
    await expect
      .poll(() => name.shadowRoot!.activeElement)
      .toBe(name.shadowRoot!.querySelector("input"));
    expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(true);
    expect(await bottom(el)).toBe("");
    wtChange(el, "[data-test=edit-name]", "Cash till 3");
    await flush(el);
    expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(false);
    expect(await bottom(el)).toBe("");
  });

  it("a name clash shows under Name, and editing the name clears it", async () => {
    const api = editApi({
      updateDevice: vi.fn().mockRejectedValue({ code: "device.name_taken" }),
    });
    const el = await openEdit(api);
    await rename(el, "Bar 1");
    await save(el);

    await vi.waitFor(() =>
      expect(field(el, "edit-name").error).toBe(codeMessage("device.name_taken")),
    );
    expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    expect(await bottom(el)).toBe("");
    // A refusal never disables the action by itself.
    expect((q(el, "[data-test=edit-save]") as Button).disabled).toBe(false);
    expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Bar 1" });
    wtChange(el, "[data-test=edit-name]", "Cash till 9");
    await flush(el);
    expect(field(el, "edit-name").error).toBe("");
  });

  it.each([
    { param: "receiptPrinterId", under: "edit-receipt-printer", other: "edit-slip-printer" },
    { param: "paymentSlipPrinterId", under: "edit-slip-printer", other: "edit-receipt-printer" },
  ])(
    "a printer refusal naming $param shows under that printer",
    async ({ param, under, other }) => {
      const api = editApi({
        updateDevice: vi
          .fn()
          .mockRejectedValue({ code: "device.binding_invalid", params: { field: param } }),
      });
      const el = await openEdit(api);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() =>
        expect(field(el, under).error).toBe(codeMessage("device.binding_invalid")),
      );
      expect(field(el, other).error).toBe("");
      expect(await bottom(el)).toBe("");
    },
  );

  it.each([
    { code: "device_profile.not_found", params: {}, under: "edit-profile" },
    {
      code: "management.request_invalid",
      params: { field: "profileId" },
      under: "edit-profile",
    },
  ])("a $code refusal shows under the field it is about", async ({ code, params, under }) => {
    const api = editApi({ updateDevice: vi.fn().mockRejectedValue({ code, params }) });
    const el = await openEdit(api, "k1");
    await rename(el, "Display 2");
    await save(el);
    await vi.waitFor(() => expect(field(el, under).error).toBe(codeMessage(code)));
    expect(field(el, "edit-name").error).toBe("");
    expect(await bottom(el)).toBe("");
  });

  it.each([
    {
      name: "an unknown device",
      device: "t1",
      error: { code: "device.not_found", params: { deviceId: "t1" } },
    },
    {
      name: "a made-here station",
      device: "k1",
      error: { code: "station.not_found", params: { stationId: "s2" } },
    },
    { name: "a failed connection", device: "t1", error: { code: "connection.failed" } },
  ])("a refusal about $name goes at the bottom", async ({ device, error }) => {
    const api = editApi({ updateDevice: vi.fn().mockRejectedValue(error) });
    const el = await openEdit(api, device);
    await rename(el, "Renamed");
    await save(el);
    await vi.waitFor(async () => expect(await bottom(el)).toBe(codeMessage(error.code)));
    expect(field(el, "edit-name").error).toBe("");
    expect(field(el, "edit-profile").error).toBe("");
    expect((q(el, "[data-test=edit-screen]") as Field | null)?.error ?? "").toBe("");
    expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
  });

  describe("the profiles staff may switch to", () => {
    const tills: DeviceProfile[] = [
      ...editProfiles,
      { ...editProfiles[0]!, id: "pc", name: "Bar till" },
      { ...editProfiles[0]!, id: "pd", name: "Deli till" },
      { ...editProfiles[2]!, id: "pl", name: "Grill screen" },
    ];
    const approvedTill: DeviceRow = { ...till, approvedProfileIds: ["pa", "pc"] };

    function approvalApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
      return editApi({
        listDevices: vi.fn().mockResolvedValue([approvedTill, kitchen]),
        listDeviceProfiles: vi.fn().mockResolvedValue(tills),
        ...overrides,
      });
    }

    const boxes = (el: DevicesScreen) => [
      ...(q(el, "[data-test=edit-approved-profiles]")?.querySelectorAll<HTMLInputElement>(
        "input",
      ) ?? []),
    ];

    it("offers the other profiles of the device's form factor, ticking those approved", async () => {
      const el = await openEdit(approvalApi());
      expect(boxes(el).map((box) => [box.value, box.checked, box.name])).toEqual([
        ["pb", false, "approvedProfileIds"],
        ["pc", true, "approvedProfileIds"],
        ["pd", false, "approvedProfileIds"],
      ]);
    });

    it("offers Waiter as an approved profile to a POS device on Counter", async () => {
      const counter: DeviceProfile = { ...editProfiles[0]!, name: "Counter", formFactor: "pos" };
      const waiter: DeviceProfile = {
        ...editProfiles[1]!,
        name: "Waiter",
        formFactor: "pos",
      };
      const el = await openEdit(
        editApi({
          listDevices: vi
            .fn()
            .mockResolvedValue([{ ...till, deviceProfileId: counter.id, kind: "pos" }]),
          listDeviceProfiles: vi.fn().mockResolvedValue([counter, waiter, editProfiles[2]!]),
        }),
      );
      expect(boxes(el).map((field) => field.value)).toEqual([waiter.id]);
      expect(text(el, "[data-test=edit-approved-profiles]")).toContain("Waiter");
    });

    it("leaves kitchen profile approvals alone when renaming a display", async () => {
      const api = approvalApi();
      const el = await openEdit(api, "k1");
      expect(boxes(el)).toEqual([]);
      await rename(el, "Display 2");
      await save(el);
      expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("k1", {
        name: "Display 2",
      });
    });

    it("Save leaves the approvals out while they and the profile are unchanged", async () => {
      const api = approvalApi();
      const el = await openEdit(api);
      await expectSaveQuiet(el);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty(
        "approvedProfileIds",
      );
    });

    it("Save sends the ticked profiles once they change", async () => {
      const api = approvalApi();
      const el = await openEdit(api);
      q(el, '[data-test=edit-approved-profiles] input[value="pd"]')!.click();
      q(el, '[data-test=edit-approved-profiles] input[value="pc"]')!.click();
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1].approvedProfileIds).toEqual(["pd"]);
    });

    it("choosing another profile keeps the replaced one ticked and stops offering the new one", async () => {
      const api = approvalApi();
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pd");
      await flush(el);
      expect(boxes(el).map((box) => [box.value, box.checked])).toEqual([
        ["pa", true],
        ["pb", false],
        ["pc", true],
      ]);
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      // The server keeps the replaced profile approved without being told.
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toMatchObject({ profileId: "pd" });
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty(
        "approvedProfileIds",
      );
    });

    it("unticking the replaced profile sends the approvals without it", async () => {
      const api = approvalApi();
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pd");
      await flush(el);
      q(el, '[data-test=edit-approved-profiles] input[value="pa"]')!.click();
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toMatchObject({
        profileId: "pd",
        approvedProfileIds: ["pc"],
      });
    });

    it("an incompatible profile refusal shows under the approvals, and a change clears it", async () => {
      const api = approvalApi({
        updateDevice: vi.fn().mockRejectedValue({
          code: "device_profile.incompatible",
          params: { field: "approvedProfileIds" },
        }),
      });
      const el = await openEdit(api);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() =>
        expect(text(el, "[data-test=edit-approved-error]")).toBe(
          codeMessage("device_profile.incompatible"),
        ),
      );
      expect(await bottom(el)).toBe("");
      const profiles = page.getByRole("group", { name: t("devices.approved_profiles") });
      await expect
        .element(profiles, { timeout: 1_000 })
        .toHaveAccessibleDescription(
          `${t("devices.approved_profiles_hint")} ${codeMessage("device_profile.incompatible")}`,
        );
      q(el, '[data-test=edit-approved-profiles] input[value="pd"]')!.click();
      await flush(el);
      expect(q(el, "[data-test=edit-approved-error]")).toBeNull();
      await expect
        .element(profiles)
        .toHaveAccessibleDescription(t("devices.approved_profiles_hint"));
    });

    it("an approved profile that no longer exists shows under the approvals, not the profile", async () => {
      const api = approvalApi({
        updateDevice: vi.fn().mockRejectedValue({
          code: "device_profile.not_found",
          params: { field: "approvedProfileIds" },
        }),
      });
      const el = await openEdit(api);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() =>
        expect(text(el, "[data-test=edit-approved-error]")).toBe(
          codeMessage("device_profile.not_found"),
        ),
      );
      expect(q(el, "[data-test=edit-profile]")!.getAttribute("aria-invalid")).not.toBe("true");
      expect((q(el, "[data-test=edit-profile]") as unknown as { error: string }).error).toBe("");
      expect(await bottom(el)).toBe("");
    });

    it("a payment in progress is said at the bottom", async () => {
      const api = approvalApi({
        updateDevice: vi.fn().mockRejectedValue({ code: "device.payment_in_progress" }),
      });
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pd");
      await flush(el);
      await save(el);
      await vi.waitFor(async () =>
        expect(await bottom(el)).toBe(codeMessage("device.payment_in_progress")),
      );
      expect(codeMessage("device.payment_in_progress")).not.toBe(codeMessage("totally.unknown"));
      expect(codeMessage("device_profile.incompatible")).not.toBe(codeMessage("totally.unknown"));
    });
  });

  it("a saved edit whose refresh fails closes the dialog and says the list could not be read", async () => {
    const liveData = new LiveData();
    const api = Object.assign(editApi(), { liveData });
    const el = await openEdit(api);
    vi.mocked(api.listDevices).mockRejectedValue({ code: "connection.failed" });
    await rename(el, "Cash till 2");
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    await vi.waitFor(() => expect(devicesTable(el).readError?.unreachable).toBe(true));
    expect(devicesTable(el).rows.length).toBeGreaterThan(0);
    expect(api.updateDevice).toHaveBeenCalledTimes(1);
  });

  describe("while a request is unanswered", () => {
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

    async function cancelEdit(el: DevicesScreen): Promise<void> {
      await clickAndAwaitClose(el, "edit-device-modal", "edit-cancel");
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    }

    async function reopen(el: DevicesScreen, id: string): Promise<void> {
      dq(el.shadowRoot!, `[data-test=edit-device-${id}]`)!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
      await flush(el);
      await flush(el);
    }

    /** Leaving the screen is the one way out of a dialog whose save is unanswered. */
    async function leaveAndComeBack(el: DevicesScreen): Promise<void> {
      const host = el.parentElement!;
      el.remove();
      host.appendChild(el);
      await flush(el);
      await flush(el);
    }

    const backTill = { ...till, id: "t2", label: "Back till" };

    it.each([
      {
        name: "answers",
        settle: (d: ReturnType<typeof deferred>) => d.resolve(readers),
      },
      {
        name: "is refused",
        settle: (d: ReturnType<typeof deferred>) =>
          d.reject({ code: "authorization.not_permitted" }),
      },
    ])(
      "a cancelled dialog's reader read that $name late leaves the next device's dialog alone",
      async ({ settle }) => {
        const first = deferred<ReaderRow[]>();
        const api = editApi({
          listDevices: vi.fn().mockResolvedValue([till, backTill]),
          listReaders: vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(readers),
        });
        const el = await openEdit(api, "t1");
        await cancelEdit(el);
        await reopen(el, "t2");
        expect(field(el, "edit-reader").value).toBe("r2");

        settle(first as ReturnType<typeof deferred>);
        await flush(el);
        await flush(el);
        expect(q(el, "[data-test=edit-device-modal]")!.getAttribute("heading")).toBe(
          t("devices.edit_title").replace("{name}", "Back till"),
        );
        expect(field(el, "edit-reader").value).toBe("r2");
        // Unchanged, so Save does not write the reader.
        await expectSaveQuiet(el);
        await rename(el, "Back till 2");
        await save(el);
        await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
        expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ name: "Back till 2" });
      },
    );

    it.each([
      { name: "is saved", settle: (d: ReturnType<typeof deferred>) => d.resolve(undefined) },
      {
        name: "is refused",
        settle: (d: ReturnType<typeof deferred>) => d.reject({ code: "device.name_taken" }),
      },
    ])(
      "an edit left unanswered when the screen was left, then $name, changes nothing in the next dialog",
      async ({ settle }) => {
        const pending = deferred<undefined>();
        const api = editApi({
          updateDevice: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined),
        });
        const el = await openEdit(api, "t1");
        await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
        await save(el);
        await leaveAndComeBack(el);
        await reopen(el, "k1");

        settle(pending as ReturnType<typeof deferred>);
        await flush(el);
        await closeReportsDelivered();
        await flush(el);
        expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
        expect(await bottom(el)).toBe("");
        expect(field(el, "edit-name").error).toBe("");
        expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", { cardReaderId: "r1" });
      },
    );

    it.each([
      { name: "is saved", settle: (d: ReturnType<typeof deferred>) => d.resolve(undefined) },
      {
        name: "is refused",
        settle: (d: ReturnType<typeof deferred>) => d.reject({ code: "reader.not_found" }),
      },
    ])(
      "a reader save left unanswered when the screen was left, then $name, changes nothing in the next dialog",
      async ({ settle }) => {
        const pending = deferred<undefined>();
        const api = editApi({
          listDevices: vi.fn().mockResolvedValue([till, backTill]),
          updateDevice: vi.fn().mockReturnValueOnce(pending.promise),
        });
        const el = await openEdit(api, "t1");
        await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
        await save(el);
        await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
        await leaveAndComeBack(el);
        await reopen(el, "t2");

        settle(pending as ReturnType<typeof deferred>);
        await flush(el);
        await closeReportsDelivered();
        await flush(el);
        expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
        expect(field(el, "edit-reader").error).toBe("");
        expect(await bottom(el)).toBe("");
      },
    );

    it("sends one request however often Save is pressed while it is unanswered", async () => {
      const pending = deferred<undefined>();
      const api = editApi({ updateDevice: vi.fn().mockReturnValue(pending.promise) });
      const el = await openEdit(api);
      await rename(el, "Cash till 2");
      await save(el);
      await save(el);
      q(el, "[data-test=edit-name]")!.focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      expect(api.updateDevice).toHaveBeenCalledTimes(1);
      pending.resolve(undefined);
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    });

    /** Whether each control of the dialog that takes a value is disabled, read from its native control. */
    function editControlsDisabled(el: DevicesScreen): Record<string, boolean> {
      const native = (id: string): boolean | undefined =>
        q(el, `[data-test=${id}]`)?.shadowRoot!.querySelector<HTMLInputElement | HTMLButtonElement>(
          "input.field-control, button.trigger",
        )!.disabled;
      const shown: Record<string, boolean | undefined> = {
        name: native("edit-name"),
        profile: native("edit-profile"),
        screen: native("edit-screen"),
        receipt: native("edit-receipt-printer"),
        slip: native("edit-slip-printer"),
        reader: native("edit-reader"),
        otherStations: native("edit-other-stations"),
        madeHere: native("edit-made-here"),
      };
      for (const toggle of el.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>(
        "[data-test=edit-screen-stations] wt-switch",
      ))
        shown[toggle.dataset.test!] = toggle.disabled;
      return Object.fromEntries(
        Object.entries(shown).filter((entry): entry is [string, boolean] => entry[1] !== undefined),
      );
    }

    const all = (controls: Record<string, boolean>, disabled: boolean) =>
      Object.fromEntries(Object.keys(controls).map((key) => [key, disabled]));

    it.each([
      {
        device: "t1",
        shown: ["name", "profile", "receipt", "slip", "reader", "madeHere"],
      },
      { device: "k1", shown: ["name", "profile"] },
      {
        device: "k2",
        shown: ["name", "profile"],
        rows: [
          till,
          {
            ...kitchen,
            id: "k2",
            label: "Pass display",
            kitchenScreens: [
              {
                kind: "pass",
                available: true,
                everyStation: true,
                everyZone: true,
                stations: [{ id: "s1", name: "Hot line", available: true }],
                zones: null,
                showNonPassStations: true,
              },
            ],
          },
        ],
      },
    ] as { device: string; shown: string[]; rows?: DeviceRow[] }[])(
      "takes no new value in any field of $device while its save is unanswered",
      async ({ device, shown, rows }) => {
        const pending = deferred<undefined>();
        const api = editApi({
          updateDevice: vi.fn().mockReturnValue(pending.promise),
          ...(rows === undefined ? {} : { listDevices: vi.fn().mockResolvedValue(rows) }),
        });
        const el = await openEdit(api, device);
        const before = editControlsDisabled(el);
        expect(Object.keys(before)).toEqual(expect.arrayContaining(shown));
        expect(before).toEqual(all(before, false));

        await rename(el, "Renamed");
        await save(el);
        expect(api.updateDevice).toHaveBeenCalledTimes(1);
        expect(editControlsDisabled(el)).toEqual(all(before, true));

        pending.resolve(undefined);
        await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
      },
    );

    it("takes no other reader, nor any other value, while the reader's save is unanswered", async () => {
      const pending = deferred<undefined>();
      const api = editApi({ updateDevice: vi.fn().mockReturnValue(pending.promise) });
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      await flush(el);
      const during = editControlsDisabled(el);
      expect(during.reader).toBe(true);
      expect(during).toEqual(all(during, true));

      pending.resolve(undefined);
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
      expect(api.updateDevice).toHaveBeenCalledExactlyOnceWith("t1", { cardReaderId: "r1" });
    });

    it("a reader save refused after hardware.manage was lost leaves Edit open with the refusal", async () => {
      const pending = deferred<undefined>();
      const api = editApi({ updateDevice: vi.fn().mockReturnValue(pending.promise) });
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      el.canManageReaders = false;
      await flush(el);

      pending.reject({ code: "authorization.not_permitted" });
      await vi.waitFor(async () =>
        expect(await bottom(el)).toBe(codeMessage("authorization.not_permitted")),
      );
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
      expect(api.updateDevice).toHaveBeenCalledTimes(1);
      expect(q(el, "wt-data-table wt-banner, [data-first-read-failed]")).toBeNull();
    });

    it.each([
      {
        name: "the device's save is refused",
        field: "edit-name",
        overrides: () => ({
          updateDevice: vi.fn().mockRejectedValue({ code: "device.name_taken" }),
        }),
      },
      {
        name: "the reader's save fails",
        field: "edit-reader",
        overrides: () => ({
          updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found" }),
        }),
      },
    ])("every field takes a value again once $name", async ({ field, overrides }) => {
      const api = editApi(overrides());
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await save(el);
      await vi.waitFor(() =>
        expect(
          (q(el, `[data-test=${field}]`) as HTMLElementTagNameMap["wt-input"] | null)?.error,
        ).toBeTruthy(),
      );
      expect(await bottom(el)).toBe("");
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
      const after = editControlsDisabled(el);
      expect(Object.keys(after)).toEqual([
        "name",
        "profile",
        "receipt",
        "slip",
        "reader",
        "madeHere",
      ]);
      expect(after).toEqual(all(after, false));
    });

    it("neither Escape nor Cancel closes the dialog while a save is unanswered", async () => {
      const pending = deferred<undefined>();
      const api = editApi({ updateDevice: vi.fn().mockReturnValue(pending.promise) });
      const el = await openEdit(api);
      await rename(el, "Cash till 2");
      await save(el);

      expect((q(el, "[data-test=edit-cancel]") as Button).disabled).toBe(true);
      const dialog = q(el, "[data-test=edit-device-modal]")!.shadowRoot!.querySelector("dialog")!;
      dialog.focus();
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
      expect(dialog.open).toBe(true);

      pending.resolve(undefined);
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    });
  });

  it("a refused reader leaves the original heading and retries the whole edit", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      editApi({
        updateDevice: vi
          .fn()
          .mockRejectedValueOnce({ code: "reader.not_found" })
          .mockResolvedValue(undefined),
      }),
      { liveData },
    );
    const el = await openEdit(api);
    wtChange(el, "[data-test=edit-name]", "Cash till 2");
    await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
    await chooseOption(q(el, "[data-test=edit-receipt-printer]")!, "pr2");
    await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
    await flush(el);
    await save(el);
    await vi.waitFor(() =>
      expect(field(el, "edit-reader").error).toBe(codeMessage("reader.not_found")),
    );
    expect(q(el, "[data-test=edit-device-modal]")!.getAttribute("heading")).toBe(
      t("devices.edit_title").replace("{name}", "Cash till 1"),
    );

    vi.mocked(api.listPrinters).mockResolvedValue([
      editPrinters[0]!,
      { ...editPrinters[1]!, paperWidth: "58mm" },
      editPrinters[2]!,
    ]);
    liveData.refresh();
    await vi.waitFor(() =>
      expect(field(el, "edit-receipt-printer").options).toContainEqual({
        value: "pr2",
        label: "Terrace",
        trailing: "58 mm",
      }),
    );
    await save(el);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    const sent = vi.mocked(api.updateDevice).mock.calls.map(([, input]) => input);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({
      name: "Cash till 2",
      profileId: "pb",
      receiptPrinterId: "pr2",
      cardReaderId: "r1",
    });
  });

  it("Cancel discards a menu edit and returns focus to the row menu", async () => {
    history.replaceState(null, "", "/devices");
    const { el: host } = await mountWidget<DevicesLeaveHost>("devices-screen-leave-test-host", {
      api: editApi(),
    });
    const el = host.shadowRoot!.querySelector<DevicesScreen>("dashboard-devices-screen")!;
    await flush(el);
    const table = devicesTable(el);
    const menu = table.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-row-actions"]>(
      'tr[data-row-key="t1"] dashboard-row-actions',
    )!;
    await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>("button")!);
    await menu.updateComplete;
    expect(menu.align).toBe("end");
    const push = vi.spyOn(history, "pushState");
    await userEvent.click(menu.querySelector<HTMLElement>("[data-test=edit-device-t1]")!);
    expect(push).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull());
    expect(location.pathname).toBe("/devices/device/t1");
    await rename(el, "Draft");
    expect(unloadAsks()).toBe(true);
    await clickAndAwaitClose(el, "edit-device-modal", "edit-cancel");
    await expect.poll(() => location.pathname).toBe("/devices");
    expect(host.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(unloadAsks()).toBe(false);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(table.shadowRoot!.activeElement).toBe(menu);
  });

  describe("equipment: Use default, held and busy items, the drawer", () => {
    const portableTerraza: Printer = {
      ...editPrinters[1]!,
      portable: true,
      holder: { deviceId: "d7", deviceName: "Mobile 2", personName: "Ana" },
    };
    const withDefaults: DeviceProfile = {
      ...editProfiles[0]!,
      receiptPrinterDefaultId: "pr1",
      paymentSlipPrinterDefaultId: "pr2",
      capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
      cashDrawerPrinterIds: ["pr1"],
    };
    const onDefault: DeviceRow = { ...till, receiptPrinterId: null, paymentSlipPrinterId: null };

    function equipmentApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
      return editApi({
        listDevices: vi.fn().mockResolvedValue([onDefault, kitchen]),
        listDeviceProfiles: vi.fn().mockResolvedValue([withDefaults, ...editProfiles.slice(1)]),
        listPrinters: vi
          .fn()
          .mockResolvedValue([editPrinters[0], portableTerraza, editPrinters[2]]),
        ...overrides,
      });
    }

    it("shows no inherited reader when the free default is not assigned to this device", async () => {
      const reader: RoleEquipment = {
        role: "card_terminal",
        selection: "default",
        chosenId: null,
        resolved: null,
      };
      const el = await openEdit(
        equipmentApi({
          listDevices: vi.fn().mockResolvedValue([{ ...onDefault, equipment: [reader] }, kitchen]),
          getProfileReaders: vi
            .fn()
            .mockResolvedValue({ readerIds: ["r2"], defaultReaderId: "r2" }),
          listReaderHolders: vi.fn().mockResolvedValue([]),
        }),
      );
      expect(field(el, "edit-reader").options).toEqual([
        inheritOption(),
        { value: "r2", label: "Bar (Zeta Pay)" },
      ]);
    });

    it("shows no inherited slip printer when the free default is not assigned to this device", async () => {
      const slip: RoleEquipment = {
        role: "payment_slip",
        selection: "default",
        chosenId: null,
        resolved: null,
      };
      const el = await openEdit(
        equipmentApi({
          listDevices: vi.fn().mockResolvedValue([{ ...onDefault, equipment: [slip] }, kitchen]),
          listPrinters: vi
            .fn()
            .mockResolvedValue([editPrinters[0], { ...portableTerraza, holder: null }]),
        }),
      );
      expect(field(el, "edit-slip-printer").options).toEqual([
        inheritOption(printerNone()),
        { value: "pr2", label: "Terrace", trailing: "80 mm" },
      ]);
    });

    it("marks an inherited printer while showing the same explicit printer without a mark", async () => {
      await wideDeviceTable();
      const inherited: RoleEquipment = {
        role: "receipt",
        selection: "default",
        chosenId: null,
        resolved: { id: "pr1", name: "Kitchen", available: true },
      };
      const device = { ...onDefault, equipment: [inherited] };
      const explicit = {
        ...device,
        id: "t2",
        receiptPrinterId: "pr1",
        equipment: [{ ...inherited, selection: "item" as const, chosenId: "pr1" }],
      };
      const el = await openEdit(
        equipmentApi({ listDevices: vi.fn().mockResolvedValue([device, explicit, kitchen]) }),
      );
      const cell = dq(el.shadowRoot!, "[data-test=device-receipt-t1]")!;
      expect(cell.textContent!.trim()).toBe("Kitchen");
      expect(cell.querySelector("dashboard-inherited-mark")?.spoken).toBe(
        t("devices.from_profile"),
      );
      const explicitCell = dq(el.shadowRoot!, "[data-test=device-receipt-t2]")!;
      expect(explicitCell.textContent!.trim()).toBe("Kitchen");
      expect(explicitCell.querySelector("dashboard-inherited-mark")).toBeNull();
      expect(deepText(el, `[data-test=device-receipt-${kitchen.id}]`)).toBe("—");
      const receipt = devicesTable(el).columns.find((column) => column.key === "receipt")!;
      expect(receipt.sortValue!(device)).toBe("Kitchen");
      expect(receipt.sortValue!(explicit)).toBe("Kitchen");
      expect(receipt.sortValue!(kitchen)).toBe("");
    });

    it("groups all supported equipment under one heading without tabs", async () => {
      const el = await openEdit(
        equipmentApi({
          listDeviceProfiles: vi.fn().mockResolvedValue([
            {
              ...withDefaults,
              capabilities: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
            },
            { ...withDefaults, id: "pa2", name: "Other counter" },
            ...editProfiles.slice(1),
          ]),
        }),
      );
      const modal = q(el, "[data-test=edit-device-modal]")!;
      const groups = [...modal.querySelectorAll<HTMLElement>("[data-edit-section]")];
      expect(groups.map((group) => group.dataset.editSection)).toEqual(["equipment", "station"]);
      for (const group of groups) {
        const heading = group.querySelector("h3");
        expect(heading?.textContent?.trim()).toBeTruthy();
        expect(group.getAttribute("aria-labelledby")).toBe(heading?.id);
      }
      expect(modal.querySelector("[data-test=edit-name]")?.closest("section")).toBeNull();
      expect(modal.querySelector("[data-test=edit-approved-profiles] input")).toBeVisible();
      expect(groups[0]!.querySelectorAll("wt-combobox")).toHaveLength(5);
      expect(groups[0]!.querySelector("[data-test=edit-reader]")).not.toBeNull();
      expect(groups[1]!.querySelector("[data-test=edit-made-here]")).not.toBeNull();
      const fieldBottom = (test: string) =>
        field(el, test).shadowRoot!.querySelector("button.trigger")!.getBoundingClientRect().bottom;
      const switchHeading = modal.querySelector("[data-test=edit-approved-profiles] legend")!;
      const stationHeading = groups[1]!.querySelector("h3")!;
      expect(switchHeading.getBoundingClientRect().top - fieldBottom("edit-profile")).toBeCloseTo(
        stationHeading.getBoundingClientRect().top - fieldBottom("edit-reader"),
        0,
      );
      expect(modal.querySelector("wt-tabs, [role=tablist]")).toBeNull();
      expect(q(el, "[data-test=edit-save]")!.hasAttribute("disabled")).toBe(true);
    });

    it("a device on Use default shows the profile default it resolves to, and None", async () => {
      const el = await openEdit(equipmentApi());
      const receipt = field(el, "edit-receipt-printer");
      expect(receipt.value).toBe("");
      expect(receipt.options[0]).toEqual(inheritOption("Kitchen", "80 mm"));
      expect(receipt.inheritedSuffix).toBe(t("inherit.suffix"));
      // The slip default is carried by another device, so Use default prints no slip here.
      expect(field(el, "edit-slip-printer").options[0]).toEqual(inheritOption(printerNone()));
      const drawer = field(el, "edit-cash-drawer");
      expect([drawer.name, drawer.label, drawer.value]).toEqual([
        "cashDrawerPrinterId",
        t("devices.cash_drawer_now"),
        "",
      ]);
      expect(drawer.options).toEqual([
        inheritOption(),
        { value: "pr1", label: "Kitchen", trailing: "80 mm" },
      ]);
    });

    describe("the invoice printer", () => {
      const office: PagePrinterRow = {
        id: "pg1",
        name: "Office",
        host: "10.0.0.20",
        port: 631,
        resourcePath: "/ipp/print",
        documentFormat: "application/pdf",
        supportedFormats: ["application/pdf"],
        media: "iso_a4_210x297mm",
        resolutionDpi: 300,
        active: true,
        agentId: "ag1",
        agentName: "Box",
      };
      const withInvoices: DeviceProfile = {
        ...withDefaults,
        invoicePrinterIds: ["pg1", "pr2"],
        invoicePrinterDefaultId: "pg1",
      };
      const invoiceOn = (chosenId: string | null): RoleEquipment => ({
        role: "invoice",
        selection: chosenId === null ? "default" : "item",
        chosenId,
        resolved:
          chosenId === null
            ? { id: "pg1", name: "Office", available: true }
            : { id: chosenId, name: "Terrace", available: true },
      });

      function invoiceApi(device: DeviceRow, overrides: Partial<DashboardApi> = {}) {
        return equipmentApi({
          listDevices: vi.fn().mockResolvedValue([device, kitchen]),
          listDeviceProfiles: vi.fn().mockResolvedValue([withInvoices, ...editProfiles.slice(1)]),
          listPagePrinters: vi.fn().mockResolvedValue([office]),
          ...overrides,
        });
      }

      it.each([
        { chosenId: null, name: "Office", a4: true, defaulted: true },
        { chosenId: "pg1", name: "Office", a4: true, defaulted: false },
        { chosenId: "pr2", name: "Terrace", a4: false, defaulted: false },
        { chosenId: null, name: null, a4: false, defaulted: true },
      ])("marks the resolved invoice printer: $name, default=$defaulted", async (test) => {
        await wideDeviceTable();
        const equipment = invoiceOn(test.chosenId);
        equipment.resolved =
          test.name === null
            ? null
            : {
                id: test.chosenId ?? "pg1",
                name: test.name,
                available: true,
              };
        const device = { ...onDefault, equipment: [equipment] };
        const el = await openEdit(invoiceApi(device));
        const name = `${test.name ?? t("equipment.none_printer")}${test.a4 ? " · A4" : ""}`;
        expect(deepText(el, "[data-test=device-invoice-t1]")).toBe(name);
        const invoice = devicesTable(el).columns.find((column) => column.key === "invoice")!;
        expect(invoice.sortValue!(device)).toBe(name);
      });

      it("adds the A4 marker when the printer list arrives after the devices", async () => {
        let resolvePages!: (rows: PagePrinterRow[]) => void;
        const pages = new Promise<PagePrinterRow[]>((resolve) => {
          resolvePages = resolve;
        });
        const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
          api: invoiceApi(
            {
              ...onDefault,
              equipment: [{ ...invoiceOn(null), selection: "item", chosenId: "pg1" }],
            },
            {
              listPagePrinters: vi.fn(() => pages),
            },
          ),
        });
        await vi.waitFor(() =>
          expect(deepText(el, "[data-test=device-invoice-t1]")).toBe("Office"),
        );
        resolvePages([office]);
        await vi.waitFor(() =>
          expect(deepText(el, "[data-test=device-invoice-t1]")).toBe("Office · A4"),
        );
      });

      for (const [locale, letter] of [
        ["en-GB", "Letter"],
        ["es-ES", "Carta"],
      ] as const) {
        it(`marks a Letter office printer with its page size in ${locale}`, async () => {
          setLocale(locale);
          const upstairs = { ...office, id: "pg2", name: "Upstairs", media: "na_letter_8.5x11in" };
          const device = {
            ...onDefault,
            equipment: [
              { ...invoiceOn(null), resolved: { id: "pg2", name: "Upstairs", available: true } },
            ],
          };
          const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
            api: invoiceApi(
              {
                ...device,
                equipment: [{ ...device.equipment[0]!, selection: "item", chosenId: "pg2" }],
              },
              { listPagePrinters: vi.fn().mockResolvedValue([office, upstairs]) },
            ),
          });
          await vi.waitFor(() =>
            expect(deepText(el, "[data-test=device-invoice-t1]")).toBe(`Upstairs · ${letter}`),
          );
        });
      }

      it("offers Use default and the profile's invoice printers, the A4 one marked, none as carried", async () => {
        const el = await openEdit(invoiceApi({ ...onDefault, equipment: [invoiceOn(null)] }));
        const invoice = field(el, "edit-invoice-printer");
        expect([invoice.name, invoice.label, invoice.value]).toEqual([
          "invoicePrinterId",
          t("devices.invoice_printer_now"),
          "",
        ]);
        // Terrace is portable and another device carries it; an invoice printer ignores that.
        expect(invoice.options).toEqual([
          inheritOption("Office", "A4"),
          { value: "pg1", label: "Office", trailing: "A4" },
          { value: "pr2", label: "Terrace", trailing: "80 mm" },
        ]);
      });

      it("marks an A4 office printer A4 and a Letter one Letter, in the list and the closed field", async () => {
        const before = currentLocale();
        try {
          setLocale("en");
          const letter: PagePrinterRow = {
            ...office,
            id: "pg2",
            name: "Back office",
            media: "na_letter_8.5x11in",
          };
          const el = await openEdit(
            invoiceApi(
              { ...onDefault, equipment: [invoiceOn("pg2")] },
              {
                listDeviceProfiles: vi
                  .fn()
                  .mockResolvedValue([
                    { ...withInvoices, invoicePrinterIds: ["pg1", "pg2"] },
                    ...editProfiles.slice(1),
                  ]),
                listPagePrinters: vi.fn().mockResolvedValue([office, letter]),
              },
            ),
          );
          const invoice = field(el, "edit-invoice-printer");
          expect(invoice.value).toBe("pg2");
          expect(invoice.options.slice(1)).toEqual([
            { value: "pg1", label: "Office", trailing: "A4" },
            { value: "pg2", label: "Back office", trailing: "Letter" },
          ]);
          const root = q(el, "[data-test=edit-invoice-printer]")!.shadowRoot!;
          const rows = [...root.querySelectorAll<HTMLElement>('[role="option"]')].map((row) => [
            row.querySelector(".option-label")!.textContent!.trim(),
            row.querySelector(".option-trailing")!.textContent!.trim(),
          ]);
          expect(rows).toContainEqual(["Office", "A4"]);
          expect(rows).toContainEqual(["Back office", "Letter"]);
          const trigger = root.querySelector("button.trigger")!;
          expect(trigger.querySelector(".value")!.textContent!.trim()).toBe("Back office");
          expect(trigger.querySelector(".value-line .option-trailing")!.textContent!.trim()).toBe(
            "Letter",
          );
        } finally {
          setLocale(before);
        }
      });

      it("keeps the device's own choice and sends none while it is unchanged", async () => {
        const api = invoiceApi({ ...onDefault, equipment: [invoiceOn("pr2")] });
        const el = await openEdit(api);
        expect(field(el, "edit-invoice-printer").value).toBe("pr2");
        await rename(el, "Cash till 2");
        await save(el);
        await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty(
          "invoicePrinterId",
        );
      });

      it("sends a changed choice, and null for Use default", async () => {
        const api = invoiceApi({ ...onDefault, equipment: [invoiceOn(null)] });
        const el = await openEdit(api);
        await chooseOption(q(el, "[data-test=edit-invoice-printer]")!, "pg1");
        await flush(el);
        await save(el);
        await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toMatchObject({
          invoicePrinterId: "pg1",
        });

        const chosen = invoiceApi({ ...onDefault, equipment: [invoiceOn("pr2")] });
        cleanupWidgets();
        const again = await openEdit(chosen);
        await chooseOption(q(again, "[data-test=edit-invoice-printer]")!, "");
        await flush(again);
        await save(again);
        await vi.waitFor(() => expect(chosen.updateDevice).toHaveBeenCalledTimes(1));
        expect(vi.mocked(chosen.updateDevice).mock.calls[0]![1]).toMatchObject({
          invoicePrinterId: null,
        });
      });

      it("a refusal naming the invoice printer shows under it", async () => {
        const api = invoiceApi(
          { ...onDefault, equipment: [invoiceOn(null)] },
          {
            updateDevice: vi.fn().mockRejectedValue({
              code: "device.binding_invalid",
              params: { field: "invoicePrinterId" },
            }),
          },
        );
        const el = await openEdit(api);
        await chooseOption(q(el, "[data-test=edit-invoice-printer]")!, "pr2");
        await flush(el);
        await save(el);
        await vi.waitFor(() =>
          expect(field(el, "edit-invoice-printer").error).toBe(
            codeMessage("device.binding_invalid"),
          ),
        );
        expect(field(el, "edit-receipt-printer").error).toBe("");
      });
    });

    it.each([true, false])(
      "changing profile sends no automatic equipment resets (reader listed: %s)",
      async (listed) => {
        const chosen: DeviceRow = { ...till, cashDrawerPrinterId: "pr1" };
        const api = equipmentApi({
          getProfileReaders: async (id) => ({
            readerIds: id === "pa" || listed ? ["r2"] : ["r1"],
            defaultReaderId: null,
          }),
          listDevices: vi.fn().mockResolvedValue([chosen]),
        });
        const el = await openEdit(api);
        expect(field(el, "edit-receipt-printer").value).toBe("pr3");
        expect(field(el, "edit-cash-drawer").value).toBe("pr1");
        expect(field(el, "edit-reader").value).toBe("r2");
        await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
        await flush(el);
        expect(field(el, "edit-receipt-printer").value).toBe("pr3");
        expect(field(el, "edit-reader").value).toBe(listed ? "r2" : "");
        for (const id of ["edit-slip-printer", "edit-cash-drawer"])
          expect(field(el, id).value).toBe("");
        await save(el);
        await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toEqual({
          profileId: "pb",
        });
        await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
      },
    );

    it("a held printer is marked busy, and a refusal shows under its field naming the holder device", async () => {
      const api = equipmentApi({
        updateDevice: vi.fn().mockRejectedValue({
          code: "device.equipment_held",
          params: {
            field: "receiptPrinterId",
            holderDeviceId: "d7",
            holderDeviceName: "Mobile 2",
            holderPersonName: "Ana",
          },
        }),
      });
      const el = await openEdit(api);
      const receipt = field(el, "edit-receipt-printer");
      expect(receipt.options.find((option) => option.value === "pr2")).toEqual({
        value: "pr2",
        label: "Terrace",
        trailing: "80 mm · ocupada",
      });
      await chooseOption(q(el, "[data-test=edit-receipt-printer]")!, "pr2");
      await flush(el);
      await save(el);
      await vi.waitFor(() =>
        expect(field(el, "edit-receipt-printer").error).toBe(
          t("devices.err_equipment_held").replace("{device}", "Mobile 2"),
        ),
      );
      expect(field(el, "edit-slip-printer").error).toBe("");
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    });

    it("puts a device label and a holder name holding a replacement pattern into the heading and the refusal as written", async () => {
      const api = equipmentApi({
        listDevices: vi.fn().mockResolvedValue([{ ...onDefault, label: "Cash till $&" }, kitchen]),
        updateDevice: vi.fn().mockRejectedValue({
          code: "device.equipment_held",
          params: {
            field: "receiptPrinterId",
            holderDeviceId: "d7",
            holderDeviceName: "Mobile $&",
            holderPersonName: "Ana",
          },
        }),
      });
      const el = await openEdit(api);
      expect(q(el, "[data-test=edit-device-modal]")!.getAttribute("heading")).toBe(
        t("devices.edit_title").split("{name}").join("Cash till $&"),
      );
      await chooseOption(q(el, "[data-test=edit-receipt-printer]")!, "pr2");
      await flush(el);
      await save(el);
      await vi.waitFor(() =>
        expect(field(el, "edit-receipt-printer").error).toBe(
          t("devices.err_equipment_held").split("{device}").join("Mobile $&"),
        ),
      );
    });

    it("puts a default printer and a reader's holder holding a replacement pattern into the choices as written", async () => {
      const el = await openEdit(
        equipmentApi({
          listPrinters: vi
            .fn()
            .mockResolvedValue([
              { ...editPrinters[0]!, name: "Kitchen $&" },
              portableTerraza,
              editPrinters[2],
            ]),
          listReaderHolders: vi.fn().mockResolvedValue([
            {
              readerId: "r2",
              holder: { deviceId: "d7", deviceName: "Reader $&", personName: null },
              paymentInProgressDeviceIds: [],
            },
          ]),
        }),
      );
      const receipt = field(el, "edit-receipt-printer");
      expect(receipt.options[0]).toEqual(inheritOption("Kitchen $&", "80 mm"));
      expect(field(el, "edit-reader").options.find((option) => option.value === "r2")).toEqual({
        value: "r2",
        label: `Bar (Zeta Pay) (${t("equipment.carried_by").split("{device}").join("Reader $&")})`,
      });
    });

    it("Use default names the followed printer and shows its paper", async () => {
      const before = currentLocale();
      try {
        setLocale("en");
        const el = await openEdit(
          equipmentApi({
            listDeviceProfiles: vi
              .fn()
              .mockResolvedValue([
                { ...withDefaults, receiptPrinterDefaultId: "pr3" },
                ...editProfiles.slice(1),
              ]),
          }),
        );
        const receipt = field(el, "edit-receipt-printer");
        expect(receipt.value).toBe("");
        expect(receipt.options[0]).toEqual(inheritOption("Back bar", "80 mm"));
        const root = q(el, "[data-test=edit-receipt-printer]")!.shadowRoot!;
        const row = root.querySelector<HTMLElement>('[role="option"]')!;
        expect(row.querySelector(".option-trailing")!.textContent!.trim()).toBe("80 mm");
        expect(
          root.querySelector("button.trigger .value-line .option-trailing")!.textContent!.trim(),
        ).toBe("80 mm");
      } finally {
        setLocale(before);
      }
    });

    it("a printer the device itself carries is not labelled as carried", async () => {
      const mine: Printer = {
        ...portableTerraza,
        holder: { deviceId: "t1", deviceName: "Cash till 1", personName: null },
      };
      const el = await openEdit(
        equipmentApi({
          listPrinters: vi.fn().mockResolvedValue([editPrinters[0], mine, editPrinters[2]]),
        }),
      );
      expect(field(el, "edit-slip-printer").options).toEqual([
        inheritOption("Terrace", "80 mm"),
        { value: "pr2", label: "Terrace", trailing: "80 mm" },
      ]);
    });

    it("offers the profile's card readers, a busy one labelled busy and a held one with its holder", async () => {
      const el = await openEdit(
        equipmentApi({
          getProfileReaders: vi
            .fn()
            .mockResolvedValue({ readerIds: ["r2", "r1"], defaultReaderId: "r2" }),
          listReaderHolders: vi.fn().mockResolvedValue([
            { readerId: "r1", holder: null, paymentInProgressDeviceIds: ["d9"] },
            {
              readerId: "r2",
              holder: { deviceId: "d7", deviceName: "Mobile 2", personName: null },
              paymentInProgressDeviceIds: [],
            },
          ]),
        }),
      );
      expect(field(el, "edit-reader").options).toEqual([
        inheritOption(),
        {
          value: "r2",
          label: `Bar (Zeta Pay) (${t("equipment.carried_by").replace("{device}", "Mobile 2")})`,
        },
        { value: "r1", label: `Front counter (Acme Pay) (${t("equipment.busy")})` },
      ]);
    });

    it("keeps the stored inactive reader on another profile that lists it", async () => {
      const el = await openEdit(
        equipmentApi({
          listDevices: vi
            .fn()
            .mockResolvedValue([{ ...onDefault, equipment: readerEquipment("r3") }]),
          getProfileReaders: vi
            .fn()
            .mockResolvedValue({ readerIds: ["r2", "r3"], defaultReaderId: "r3" }),
        }),
      );
      const reader = field(el, "edit-reader");
      expect(reader.value).toBe("r3");
      expect(reader.options).toEqual([
        inheritOption(),
        { value: "r2", label: "Bar (Zeta Pay)" },
        { value: "r3", label: "Old terminal (Acme Pay)", fixed: true },
      ]);
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await vi.waitFor(() =>
        expect(reader.options.map(({ value }) => value)).toEqual(["", "r2", "r3"]),
      );
      expect(reader.value).toBe("r3");
      expect(reader.options.at(-1)).toMatchObject({ value: "r3", fixed: true });
    });

    it("does not offer an inactive reader when the new profile and reader are refused", async () => {
      const api = equipmentApi({
        listDevices: vi.fn().mockResolvedValue([
          {
            ...onDefault,
            equipment: [
              ...readerEquipment("r3"),
              {
                role: "receipt",
                selection: "default",
                chosenId: null,
                resolved: { id: "pr1", name: "Kitchen", available: true },
              },
            ],
          },
          kitchen,
        ]),
        listPrinters: vi.fn().mockResolvedValue(editPrinters),
        listDeviceProfiles: vi
          .fn()
          .mockResolvedValue([
            withDefaults,
            { ...editProfiles[1]!, receiptPrinterDefaultId: "pr2" },
          ]),
        getProfileReaders: vi.fn().mockImplementation(async (id: string) => ({
          readerIds: id === "pa" ? ["r2", "r3"] : ["r2"],
          defaultReaderId: null,
        })),
        updateDevice: vi.fn().mockRejectedValue({ code: "reader.payment_in_progress" }),
      });
      const el = await openEdit(api);
      const reader = field(el, "edit-reader");
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      const receipt = () => field(el, "edit-receipt-printer").options[0];
      expect(receipt()).toEqual(inheritOption("Terrace", "80 mm"));
      await chooseOption(reader, "r2");
      await save(el);
      await vi.waitFor(() => expect(reader.error).toBe(t("devices.err_reader_busy")));
      expect(api.updateDevice).toHaveBeenCalledWith(
        "t1",
        expect.objectContaining({ profileId: "pb" }),
      );
      expect(receipt()).toEqual(inheritOption("Terrace", "80 mm"));
      expect(reader.options.map(({ value }) => value)).toEqual(["", "r2"]);
    });

    it("waits for the selected profile before naming its inherited printer", async () => {
      const profiles = deferred<DeviceProfile[]>();
      const el = await openEdit(
        equipmentApi({
          listDevices: vi.fn().mockResolvedValue([{ ...onDefault, paymentSlipPrinterId: "pr2" }]),
          listDeviceProfiles: vi.fn().mockReturnValue(profiles.promise),
        }),
      );
      expect(field(el, "edit-receipt-printer")).toBeNull();
      expect(field(el, "edit-slip-printer")).toBeNull();
      profiles.resolve([withDefaults]);
      await vi.waitFor(() =>
        expect(field(el, "edit-receipt-printer")?.options[0]).toEqual(
          inheritOption("Kitchen", "80 mm"),
        ),
      );
      expect(field(el, "edit-slip-printer").value).toBe("pr2");
    });

    it("a reader refusal shows under the reader in its own words", async () => {
      const api = equipmentApi({
        updateDevice: vi.fn().mockRejectedValue({
          code: "reader.payment_in_progress",
          params: { readerId: "r1" },
        }),
      });
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);
      await vi.waitFor(() =>
        expect(field(el, "edit-reader").error).toBe(t("devices.err_reader_busy")),
      );
    });

    it("saves cashDrawerPrinterId", async () => {
      const api = equipmentApi();
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-cash-drawer]")!, "pr1");
      await flush(el);
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).toMatchObject({
        cashDrawerPrinterId: "pr1",
      });
    });

    it("sends no drawer choice a save leaves alone", async () => {
      const api = equipmentApi();
      const el = await openEdit(api);
      await expectSaveQuiet(el);
      await rename(el, "Cash till 2");
      await save(el);
      await vi.waitFor(() => expect(api.updateDevice).toHaveBeenCalledTimes(1));
      expect(vi.mocked(api.updateDevice).mock.calls[0]![1]).not.toHaveProperty(
        "cashDrawerPrinterId",
      );
    });

    it("a reader the device's profile does not allow is refused under the reader as not allowed", async () => {
      const api = equipmentApi({
        updateDevice: vi.fn().mockRejectedValue({
          code: "device.binding_invalid",
          params: { field: "cardReaderId" },
        }),
      });
      const el = await openEdit(api);
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);
      await vi.waitFor(() =>
        expect(field(el, "edit-reader").error).toBe(t("devices.err_reader_not_allowed")),
      );
      expect(q(el, "[data-test=edit-device-modal]")).not.toBeNull();
    });

    it("a till with no profile offers no reader choices until the chosen profile is read", async () => {
      const unprofiled: DeviceRow = { ...onDefault, equipment: [], deviceProfileId: null };
      const api = equipmentApi({
        listDevices: vi.fn().mockResolvedValue([unprofiled]),
        getProfileReaders: vi.fn().mockResolvedValue({ readerIds: ["r2"], defaultReaderId: "r2" }),
      });
      const el = await openEdit(api);
      for (const id of [
        "edit-receipt-printer",
        "edit-slip-printer",
        "edit-cash-drawer",
        "edit-reader",
      ])
        expect(field(el, id)).toBeNull();
      expect(api.getProfileReaders).not.toHaveBeenCalled();

      await chooseOption(q(el, "[data-test=edit-profile]")!, "pa");
      await vi.waitFor(() =>
        expect(field(el, "edit-reader").options).toEqual([
          inheritOption("Bar (Zeta Pay)"),
          { value: "r2", label: "Bar (Zeta Pay)" },
        ]),
      );
      expect(api.getProfileReaders).toHaveBeenCalledExactlyOnceWith("pa");
    });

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

    it("a profile changed and changed back while the reader loads keeps the stored reader, reading that profile's readers once", async () => {
      const stored = deferred<ReaderRow[]>();
      const api = equipmentApi({
        listReaders: vi.fn().mockReturnValue(stored.promise),
        getProfileReaders: vi
          .fn()
          .mockResolvedValue({ readerIds: ["r1", "r2"], defaultReaderId: null }),
      });
      const el = await openEdit(api);
      expect(field(el, "edit-reader").disabled).toBe(true);
      expect(field(el, "edit-reader").options).toEqual([]);
      expect(field(el, "edit-reader").placeholder).toBe("");
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await flush(el);
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pa");
      await flush(el);

      stored.resolve(readers);
      await vi.waitFor(() => expect(field(el, "edit-reader").disabled).toBe(false));
      expect(field(el, "edit-reader").value).toBe("r2");
      expect(field(el, "edit-reader").options.map((option) => option.value)).toEqual([
        "",
        "r1",
        "r2",
      ]);
      expect(api.getProfileReaders).toHaveBeenCalledExactlyOnceWith("pa");
    });

    it("keeps the reader list retry across a profile change after a deleted reader", async () => {
      const api = equipmentApi({
        updateDevice: vi.fn().mockRejectedValue({ code: "reader.not_found", params: { id: "r1" } }),
      });
      vi.mocked(api.listDevices).mockResolvedValue([
        { ...onDefault, equipment: readerEquipment("r3") },
      ]);
      const el = await openEdit(api);
      vi.mocked(api.listReaders)
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(readers.filter((row) => row.id !== "r1"));
      await chooseOption(q(el, "[data-test=edit-reader]")!, "r1");
      await flush(el);
      await save(el);
      const retry = "[data-test=edit-device-modal] [data-first-read-retry]";
      await vi.waitFor(() => expect(q(el, retry)).not.toBeNull());
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await flush(el);
      expect(q(el, retry)).not.toBeNull();
      await userEvent.click(q(el, retry)!);
      await vi.waitFor(() =>
        expect(field(el, "edit-reader").options.map((option) => option.value)).toEqual([
          "",
          "r2",
          "r3",
        ]),
      );
      expect(field(el, "edit-reader").value).toBe("r3");
      expect(api.getProfileReaders).toHaveBeenLastCalledWith("pb");
      expect(api.updateDevice).toHaveBeenCalledOnce();
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pa");
      await flush(el);
      expect(field(el, "edit-reader").options.map((option) => option.value)).toContain("r3");
    });

    it("losing reader permission on a new profile hides the reader without a retry", async () => {
      const api = equipmentApi();
      const el = await openEdit(api);
      expect(q(el, "[data-test=edit-reader]")).not.toBeNull();
      vi.mocked(api.getProfileReaders).mockRejectedValue({ code: "authorization.not_permitted" });
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await flush(el);
      expect(q(el, "[data-test=edit-reader]")).toBeNull();
      expect(q(el, "[data-first-read-retry]")).toBeNull();
      await save(el);
      await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
      expect(vi.mocked(api.updateDevice).mock.calls.at(-1)![1]).toEqual({ profileId: "pb" });
    });

    it("retries only the selected profile's readers", async () => {
      const api = equipmentApi({
        getProfileReaders: vi
          .fn()
          .mockImplementation((id: string) =>
            id === "pb"
              ? Promise.reject({ code: "connection.failed" })
              : Promise.resolve({ readerIds: ["r1"], defaultReaderId: null }),
          ),
      });
      const el = await openEdit(api);
      expect(await bottom(el)).toBe("");
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await vi.waitFor(() =>
        expect(q(el, "[data-test=edit-device-modal] [data-stage=unreachable]")).not.toBeNull(),
      );
      expect(field(el, "edit-reader").options).toEqual([]);
      expect(field(el, "edit-reader").placeholder).toBe("");
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pa");
      await flush(el);
      expect(q(el, "[data-first-read-retry]")).toBeNull();
      await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
      await flush(el);
      vi.mocked(api.getProfileReaders).mockResolvedValue({
        readerIds: ["r2"],
        defaultReaderId: null,
      });
      await userEvent.click(q(el, "[data-test=edit-device-modal] [data-first-read-retry]")!);
      await vi.waitFor(() =>
        expect(field(el, "edit-reader").options.map((option) => option.value)).toEqual(["", "r2"]),
      );
      expect(api.getProfileReaders).toHaveBeenLastCalledWith("pb");
      expect(api.listReaders).toHaveBeenCalledOnce();
    });

    describe("a chosen profile's readers answering after Edit was saved and opened again", () => {
      const paReaders: ProfileReaderList = { readerIds: ["r2"], defaultReaderId: null };

      async function saveWhilePbLoads(late: Promise<ProfileReaderList>, fresh: ProfileReaderList) {
        const api = equipmentApi({
          getProfileReaders: vi
            .fn()
            .mockResolvedValueOnce(paReaders)
            .mockReturnValueOnce(late)
            .mockResolvedValueOnce(paReaders)
            .mockResolvedValueOnce(fresh),
        });
        const el = await openEdit(api);
        await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
        await flush(el);
        await save(el);
        await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
        dq(el.shadowRoot!, "[data-test=edit-device-t1]")!.click();
        await vi.waitFor(() => expect(field(el, "edit-reader")?.disabled).toBe(false));
        return { api, el };
      }

      it("are not used: choosing that profile again reads its readers afresh", async () => {
        const late = deferred<ProfileReaderList>();
        const { api, el } = await saveWhilePbLoads(late.promise, {
          readerIds: ["r1"],
          defaultReaderId: null,
        });
        late.resolve({ readerIds: ["r2"], defaultReaderId: "r2" });
        await flush(el);
        await chooseOption(q(el, "[data-test=edit-profile]")!, "pb");
        await vi.waitFor(() =>
          expect(field(el, "edit-reader").options.map((option) => option.value)).toEqual([
            "",
            "r1",
          ]),
        );
        expect(vi.mocked(api.getProfileReaders).mock.calls.map(([id]) => id)).toEqual([
          "pa",
          "pb",
          "pa",
          "pb",
        ]);
      });

      it("say nothing at the bottom when they fail", async () => {
        const late = deferred<ProfileReaderList>();
        const { el } = await saveWhilePbLoads(late.promise, paReaders);
        late.reject({ code: "connection.failed" });
        await flush(el);
        await flush(el);
        expect(await bottom(el)).toBe("");
      });
    });
  });
});

describe("add a device", () => {
  type Field = HTMLElement & { value: string; error: string; invalid: boolean };
  type Button = HTMLElement & { disabled: boolean; variant: string };

  function deep(root: ShadowRoot | Element, sel: string): HTMLElement | null {
    const found = root.querySelector<HTMLElement>(sel);
    if (found) return found;
    for (const node of root.querySelectorAll<HTMLElement>("*")) {
      if (node.shadowRoot) {
        const nested = deep(node.shadowRoot, sel);
        if (nested) return nested;
      }
    }
    return null;
  }
  const d = (el: DevicesScreen, sel: string) => deep(el.shadowRoot!, sel);
  const fakeQr = () => vi.fn().mockResolvedValue("data:image/png;base64,FAKE");

  function typeField(el: DevicesScreen, sel: string, value: string): void {
    q(el, sel)!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  async function bottomOf(el: DevicesScreen, actions: string): Promise<string> {
    const row = q(el, actions) as HTMLElementTagNameMap["wt-form-actions"];
    return (await formMessageOf(row))?.textContent?.trim() ?? "";
  }

  async function openAdd(api: DashboardApi, qrFor = fakeQr()): Promise<DevicesScreen> {
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api, qrFor });
    await flush(el);
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=device-qr]")?.getAttribute("src")).toBeTruthy(),
    );
    await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalled());
    await flush(el);
    return el;
  }

  async function openPair(el: DevicesScreen, id = "r1"): Promise<void> {
    d(el, `[data-test=pair-${id}]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).not.toBeNull());
    await flush(el);
  }

  async function toSettings(el: DevicesScreen): Promise<void> {
    await openPair(el);
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
    await flush(el);
  }

  // At 1280px wide the standard size is not capped by the window: 42rem (672px).
  it("fits Add a device and the number step to their content at the standard desktop width", async () => {
    await page.viewport(1280, 900);
    const el = await openAdd(stubApi({ joinRequests: vi.fn().mockResolvedValue([pending[0]]) }));
    const bounds = (id: string) =>
      q(el, `[data-test=${id}]`)!.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
    expect(q(el, "[data-test=add-device-modal]")!.hasAttribute("height")).toBe(false);
    expect(bounds("add-device-modal").width).toBeCloseTo(672, 0);
    expect(bounds("add-device-modal").height).toBeLessThan(550);
    const at = (sel: string) => d(el, sel)!.getBoundingClientRect().top;
    expect(at("[data-test=join-deny-r1]")).toBe(at("[data-test=pair-r1]"));
    await openPair(el);
    expect(q(el, "[data-test=pair-modal]")!.getAttribute("size")).toBe("standard");
    expect(q(el, "[data-test=pair-modal]")!.hasAttribute("height")).toBe(false);
    expect(bounds("pair-modal").width).toBeCloseTo(672, 0);
    expect(bounds("pair-modal").height).toBeLessThan(450);
    const add = q(el, "[data-test=add-device-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(add.open).toBe(true);
    expect(getComputedStyle(add).opacity).toBe("0");
    const number = q(el, "[data-choice]")!.shadowRoot!.querySelector("button")!;
    expect(number.getBoundingClientRect().width).toBeCloseTo(120, 0);
    expect(number.getBoundingClientRect().height).toBeCloseTo(96, 0);
    expect(getComputedStyle(number).fontSize).toBe("44px");
  });

  it("offers Add a device only in the heading beside an empty table", async () => {
    const api = stubApi({ listDevices: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);

    const buttons = el.shadowRoot!.querySelectorAll("[data-test=open-add-device]");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent?.trim()).toBe(t("devices.add"));
    const table = devicesTable(el);
    await table.updateComplete;
    expect(table.querySelector(":scope > [slot=empty-action]")).toBeNull();
    const add = q(el, ".heading [data-test=open-add-device]")!;
    // The page no longer holds the window itself: nothing is taken until the dialog opens.
    expect(q(el, "[data-test=pairing-mode]")).toBeNull();
    expect(q(el, "[data-test=join-panel]")).toBeNull();
    expect(api.takePairingHold).not.toHaveBeenCalled();

    add.click();
    await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).not.toBeNull());
    await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalledTimes(1));
  });

  it("draws no Add a device in the table once there is a device", async () => {
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(devicesTable(el).querySelector("[slot=empty-action]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-test=open-add-device]")).toHaveLength(1);
  });

  it("returns focus to the heading's Add a device after the first device is paired from the empty table", async () => {
    let rows: DeviceRow[] = [];
    const liveData = new LiveData();
    const api = stubApi({
      liveData,
      listDevices: vi.fn(() => Promise.resolve(rows)),
      acceptDeviceJoinRequest: vi.fn(() => {
        rows = [{ ...devices[0]!, id: "d9", label: "Bar 2" }];
        return Promise.resolve({ deviceId: "d9", name: "Bar 2", formFactor: "pos" as const });
      }),
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      qrFor: fakeQr(),
    });
    await flush(el);
    const add = q(el, ".heading [data-test=open-add-device]")!;
    add.focus();
    add.click();
    await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalled());
    await flush(el);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    await vi.waitFor(() => expect(deepText(el, "[data-test=device-label-d9]")).toBe("Bar 2"));
    const decoy = document.createElement("button");
    el.shadowRoot!.prepend(decoy);

    await clickAndAwaitClose(el, "joined-modal", "joined-close");
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).toBeNull());
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(q(el, ".heading [data-test=open-add-device]"));
  });

  it("shows loading shapes instead of an empty address while Add waits", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      qrFor: fakeQr(),
    });
    await flush(el);
    vi.mocked(api.pairingMode).mockReturnValueOnce(new Promise(() => {}));
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=add-device-modal] wt-placeholder")).not.toBeNull(),
    );
    expect(q(el, "[data-test=device-address]")).toBeNull();
    expect.soft(q(el, "[data-test=waiting-empty]")).toBeNull();
    const shape = q(el, "[data-test=add-device-modal] wt-placeholder")!.getBoundingClientRect();
    expect(shape.width).toBeGreaterThan(0);
    expect.soft(shape.height).toBe(shape.width);
  });

  it("retries the address without taking a second pairing hold", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", {
      api,
      qrFor: fakeQr(),
    });
    await flush(el);
    vi.mocked(api.pairingMode).mockRejectedValueOnce({ code: "connection.failed" });
    q(el, "[data-test=open-add-device]")!.click();
    const modal = () => q(el, "[data-test=add-device-modal]")!;
    await vi.waitFor(() =>
      expect(
        modal().querySelector("[data-stage=unreachable] [data-first-read-retry]"),
      ).not.toBeNull(),
    );
    expect(q(el, "[data-test=device-address]")).toBeNull();
    expect(d(el, "[data-test=waiting-row-r1]")).not.toBeNull();
    modal().querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(text(el, "[data-test=device-address]")).toBe("https://waitron.local"),
    );
    expect(q(el, "[data-test=device-qr]")).not.toBeNull();
    expect(api.takePairingHold).toHaveBeenCalledOnce();
    expect(api.joinRequests).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(modal().shadowRoot!.activeElement?.localName).toBe("h2"));
  });

  it.each(["Try again", "live update"])(
    "clears the waiting requests failure after %s without restarting pairing",
    async (source) => {
      const liveData = new LiveData();
      const api = stubApi({
        joinRequests: vi.fn().mockResolvedValue([pending[0]]),
        ...(source === "live update" ? { liveData } : {}),
      });
      const el = await openAdd(api);
      await toSettings(el);
      await choosePairProfile(el, "dp1");
      q(el, "[data-test=pair-submit]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
      vi.mocked(api.joinRequests)
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue([{ ...pending[1]!, label: "New request" }]);
      q(el, "[data-test=add-another-device]")!.click();
      const retry = "[data-test=add-device-modal] [data-first-read-retry]";
      await vi.waitFor(() => expect(q(el, retry)).not.toBeNull());
      expect(q(el, "[data-test=waiting-empty]")).toBeNull();
      vi.mocked(api.takePairingHold).mockClear();
      vi.mocked(api.pairingMode).mockClear();
      vi.mocked(api.joinRequests).mockClear();
      if (source === "Try again") await userEvent.click(q(el, retry)!);
      else liveData.refresh();
      await vi.waitFor(() =>
        expect(d(el, "[data-test=waiting-row-r2]")?.textContent?.trim()).toBe("New request"),
      );
      expect(q(el, retry)).toBeNull();
      if (source === "Try again") expect(api.pairingMode).not.toHaveBeenCalled();
      expect(api.takePairingHold).not.toHaveBeenCalled();
      expect(api.joinRequests).toHaveBeenCalledOnce();
    },
  );

  it("Add a device takes a hold and shows the QR code and address", async () => {
    const api = stubApi();
    const qrFor = fakeQr();
    const el = await openAdd(api, qrFor);

    expect(api.takePairingHold).toHaveBeenCalledTimes(1);
    expect(q(el, "[data-test=add-device-modal]")).not.toBeNull();
    expect(text(el, "[data-test=device-address]")).toBe("https://waitron.local");
    expect(qrFor).toHaveBeenCalledExactlyOnceWith("https://waitron.local");
    expect(q(el, "[data-test=device-qr]")!.getAttribute("src")).toBe("data:image/png;base64,FAKE");
    expect(q(el, "[data-test=device-qr]")!.getAttribute("alt")).toBe(t("devices.qr_alt"));
  });

  it.each([
    ["en-GB", "Ask to pair", "pair"],
    ["es-ES", "Solicitar emparejamiento", "emparejar"],
    ["ca-ES", "demana l’aparellament", "aparellar"],
    ["ca-ES-valencia", "demana l’aparellament", "aparellar"],
  ])("describes pairing in the instruction and QR text in %s", async (locale, label, verb) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const el = await openAdd(stubApi(), fakeQr());
      expect(q(el, "[data-test=device-address]")!.parentElement!.textContent).toContain(label);
      expect(q(el, "[data-test=device-qr]")!.getAttribute("alt")).toContain(verb);
    } finally {
      setLocale(previous);
    }
  });

  it("draws the address as a real QR code image", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=device-qr]")?.getAttribute("src")).toMatch(/^data:image\/png/),
    );
    const qr = q(el, "[data-test=device-qr]") as HTMLImageElement;
    await qr.decode();
    expect(qr.naturalWidth).toBe(192);
    expect(await decodeQrImage(qr.src)).toBe("https://waitron.local");
  });

  it("links both pairing steps to the Spanish Devices guide in Help mode", async () => {
    const el = await openAdd(stubApi());
    const addHelp = q(el, "[data-test=add-device-modal] > wt-help-tooltip[slot=help]");
    expect(addHelp?.getAttribute("mode")).toBe("help-mode");
    expect(addHelp?.getAttribute("guide-href")).toBe("/help/es/devices#add-a-device");

    await openPair(el);
    const numberHelp = q(el, "[data-test=pair-modal] > wt-help-tooltip[slot=help]");
    expect(numberHelp?.getAttribute("mode")).toBe("help-mode");
    expect(numberHelp?.getAttribute("guide-href")).toBe("/help/es/devices#no-matching-number");
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await expect.poll(() => q(el, "[data-test=pair-modal] > wt-help-tooltip")).toBeNull();
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
    "uses Help to explain when to deny a pairing request in %s",
    async (locale) => {
      setLocale(locale);
      const el = await openAdd(stubApi());
      await openPair(el);
      const deny = text(el, "[data-test=pair-deny]")!;
      expect(deny).toBeTruthy();
      expect(text(el, "[data-test=pair-modal] > wt-help-tooltip[slot=help]")).toContain(deny);
    },
  );

  it("shows a steady notice while the Add window holds pairing open", async () => {
    const el = await openAdd(stubApi());
    expect(text(el, "[data-test=pairing-open]")).toBe(t("devices.window_open"));
    expect(q(el, "[data-test=pairing-until]")).toBeNull();
  });

  it("closing the dialog releases the hold", async () => {
    const api = stubApi();
    const el = await openAdd(api);

    await clickAndAwaitClose(el, "add-device-modal", "add-device-close");

    await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));
    await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).toBeNull());
  });

  it("leaving the screen releases the hold", async () => {
    const api = stubApi();
    const el = await openAdd(api);

    el.remove();

    expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1");
  });

  it("lists waiting devices with an asked time, Deny and secondary Pair", async () => {
    const api = stubApi();
    const el = await openAdd(api);

    expect(api.joinRequests).toHaveBeenCalledWith("device");
    expect(d(el, "[data-test=waiting-row-r1]")?.textContent?.trim()).toBe("Bar 1");
    expect(d(el, "[data-test=waiting-row-r2]")?.textContent?.trim()).toBe("Pass monitor");
    expect(d(el, "[data-test=pair-r1]")?.textContent?.trim()).toBe(t("devices.pair"));
    expect(d(el, "[data-test=pair-r1]")?.getAttribute("aria-label")).toBe(
      `${t("devices.pair")} Bar 1`,
    );
    expect((d(el, "[data-test=pair-r1]") as Button).variant).toBe("secondary");
    expect(d(el, "[data-test=pair-r2]")).not.toBeNull();
    expect(d(el, "[data-test=join-deny-r1]")?.textContent?.trim()).toBe(t("printers.join_deny"));
    expect(d(el, "[data-test=waiting-asked-r1]")?.textContent?.trim()).toBeTruthy();
    expect(q(el, "[data-test=waiting-empty]")).toBeNull();
  });

  it("shows one card per waiting request under Asking to pair", async () => {
    const el = await openAdd(stubApi());
    const first = d(el, "[data-test=waiting-row-r1]")!;
    const second = d(el, "[data-test=waiting-row-r2]")!;

    expect(first.closest("li wt-card")).not.toBeNull();
    expect(second.closest("li wt-card")).not.toBeNull();
    expect(second.closest("wt-card")).not.toBe(first.closest("wt-card"));
    expect(d(el, "[data-test=add-device-modal] wt-data-table")).toBeNull();
  });

  it("shows how long ago each device asked", async () => {
    vi.setSystemTime(new Date("2026-09-08T10:05:10Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const before = currentLocale();
    setLocale("en-GB");
    try {
      const el = await openAdd(
        stubApi({
          joinRequests: vi
            .fn()
            .mockResolvedValue([pending[0], { ...pending[1]!, createdAt: "2026-09-08T10:05:00Z" }]),
        }),
      );
      for (const [id, label] of [
        ["r1", "Asked 3 min ago"],
        ["r2", "Asked a few seconds ago"],
      ]) {
        const asked = d(el, `[data-test=waiting-asked-${id}]`)!;
        const elapsed = deep(asked, "time")?.textContent ?? "";
        expect([asked.textContent?.trim(), elapsed].filter(Boolean).join(" ")).toBe(label);
      }
    } finally {
      setLocale(before);
    }
  });

  it("keeps Rechazar and Emparejar on the same line at 390 px", async () => {
    const previousWidth = window.innerWidth;
    const previousHeight = window.innerHeight;
    const before = currentLocale();
    setLocale("es-ES");
    try {
      await page.viewport(390, 844);
      const el = await openAdd(stubApi({ joinRequests: vi.fn().mockResolvedValue([pending[0]]) }));
      const denyButton = q(el, "[data-test=join-deny-r1]")!;
      const pairButton = q(el, "[data-test=pair-r1]")!;
      expect(denyButton.textContent?.trim()).toBe("Rechazar");
      expect(pairButton.textContent?.trim()).toBe("Emparejar");
      const deny = denyButton.getBoundingClientRect();
      const pair = pairButton.getBoundingClientRect();

      expect(deny.top).toBe(pair.top);
      expect(deny.right).toBeLessThan(pair.left);
    } finally {
      setLocale(before);
      await page.viewport(previousWidth, previousHeight);
    }
  });

  it("makes Pair primary when the single waiting request can be paired", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockResolvedValue([pending[0]]) });
    const el = await openAdd(api);
    const pair = d(el, "[data-test=pair-r1]") as Button;
    expect(pair.disabled).toBe(false);
    expect(pair.variant).toBe("primary");
  });

  it.each([1440, 390])(
    "centres the waiting name and time beside the actions at %i px",
    async (width) => {
      const previousWidth = window.innerWidth;
      const previousHeight = window.innerHeight;
      try {
        await page.viewport(width, 844);
        const el = await openAdd(
          stubApi({
            joinRequests: vi.fn().mockResolvedValue([{ ...pending[0]!, label: "Pass" }]),
          }),
        );
        const name = d(el, "[data-test=waiting-row-r1]")!.getBoundingClientRect();
        const time = d(el, "[data-test=waiting-asked-r1]")!.getBoundingClientRect();
        const actions = q(el, ".pairing-request-actions")!.getBoundingClientRect();
        const nameAndTimeMiddle = (name.top + time.bottom) / 2;
        const actionsMiddle = (actions.top + actions.bottom) / 2;

        expect(Math.abs(nameAndTimeMiddle - actionsMiddle)).toBeLessThanOrEqual(2);
      } finally {
        await page.viewport(previousWidth, previousHeight);
      }
    },
  );

  it("keeps a long waiting name and both actions inside the Add dialog at 400 px", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    try {
      await page.viewport(400, 844);
      const asks: JoinRequestRow[] = [
        {
          ...pending[0]!,
          returning: {
            name: "CashTillByTheTerraceDoorNearTheRearGardenGateWestSideCounter1",
            profileId: "dp1",
            kitchenScreens: [],
            profileRetired: false,
          },
        },
        { ...pending[1]!, label: "Cash till by the terrace door near the rear garden gate west" },
      ];
      const el = await openAdd(stubApi({ joinRequests: vi.fn().mockResolvedValue(asks) }));
      const dialog = q(el, "[data-test=add-device-modal]")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      expect(dialog.right).toBeLessThanOrEqual(400);
      const requests = q(el, "[data-test=waiting-requests]")!;
      expect(d(el, "[data-test=returning-hint-r1]")).not.toBeNull();
      expect(requests.scrollWidth).toBeLessThanOrEqual(requests.clientWidth);
      for (const id of ["r1", "r2"])
        for (const sel of [
          `waiting-row-${id}`,
          `pair-${id}`,
          `join-deny-${id}`,
          ...(id === "r1" ? ["returning-hint-r1"] : []),
        ])
          expect(
            d(el, `[data-test=${sel}]`)!.getBoundingClientRect().right,
            sel,
          ).toBeLessThanOrEqual(dialog.right);
    } finally {
      await page.viewport(width, height);
    }
  });

  // The list must never show the answer beside the question.
  it("never shows a request's number in the waiting list", async () => {
    const api = stubApi();
    const el = await openAdd(api);

    const requests = q(el, "[data-test=waiting-requests]")!;
    expect(requests.textContent).toContain("Bar 1");
    expect(requests.textContent).not.toContain(REAL_NUMBER);
    expect(d(el, "[data-choice]")).toBeNull();
    expect(api.joinChallenge).not.toHaveBeenCalled();
  });

  it("says it is waiting, with a spinner, while no device has asked", async () => {
    const api = stubApi({ joinRequests: vi.fn().mockResolvedValue([]) });
    const el = await openAdd(api);

    expect(text(el, "[data-test=waiting-empty]")).toBe(t("devices.waiting"));
    expect(q(el, "[data-test=waiting-empty] wt-spinner")).not.toBeNull();
    expect(q(el, "[data-test=waiting-requests]")).toBeNull();
  });

  it("does not say it is waiting once the dialog no longer accepts devices", async () => {
    const api = stubApi({
      joinRequests: vi.fn().mockResolvedValue([]),
      takePairingHold: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await openAdd(api);
    await vi.waitFor(() => expect(q(el, "[data-test=hold-lapsed]")).not.toBeNull());

    expect(q(el, "[data-test=waiting-empty]")).toBeNull();
  });

  it("shows a row another manager is pairing without Pair", async () => {
    const api = stubApi({
      joinRequests: vi
        .fn()
        .mockResolvedValue([{ ...pending[0]!, pairingBy: { name: "Ana", mine: false } }]),
    });
    const el = await openAdd(api);

    expect(d(el, "[data-test=being-paired-r1]")?.textContent?.trim()).toBe(
      t("devices.being_paired_by").replace("{name}", "Ana"),
    );
    expect(d(el, "[data-test=pair-r1]")).toBeNull();
  });

  it("puts names holding a replacement pattern into the waiting list, the Pair title and the added heading as written", async () => {
    const api = stubApi({
      joinRequests: vi.fn().mockResolvedValue([
        { ...pending[0]!, label: "Bar $&" },
        { ...pending[1]!, pairingBy: { name: "Ana $&", mine: false } },
      ]),
      acceptDeviceJoinRequest: vi
        .fn()
        .mockResolvedValue({ deviceId: "d9", name: "Bar $&", formFactor: "kds" }),
    });
    const el = await openAdd(api);

    expect(d(el, "[data-test=being-paired-r2]")?.textContent?.trim()).toBe(
      t("devices.being_paired_by").split("{name}").join("Ana $&"),
    );
    await openPair(el);
    expect(q(el, "[data-test=pair-modal]")!.getAttribute("heading")).toBe(
      t("devices.pair_title").split("{name}").join("Bar $&"),
    );
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
    await flush(el);
    await choosePairProfile(el, "dp1");
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    expect(q(el, "[data-test=joined-modal]")!.getAttribute("heading")).toBe(
      t("devices.added").split("{name}").join("Bar $&"),
    );
  });

  it("a row this login is already pairing opens straight at its settings", async () => {
    const api = stubApi({
      joinRequests: vi
        .fn()
        .mockResolvedValue([{ ...pending[0]!, pairingBy: { name: "Me", mine: true } }]),
    });
    const el = await openAdd(api);

    await openPair(el);

    expect(api.joinChallenge).not.toHaveBeenCalled();
    expect((q(el, "[data-test=pair-name]") as Field).value).toBe("Bar 1");
    expect(q(el, "[data-test=pair-match]")).toBeNull();
  });

  it("shows loading shapes before offering the three numbers as large named buttons", async () => {
    let answer!: (result: { choices: string[] }) => void;
    const read = new Promise<{ choices: string[] }>((resolve) => (answer = resolve));
    const api = stubApi({ joinChallenge: vi.fn().mockReturnValue(read) });
    const el = await openAdd(api);
    await openPair(el);

    await expect.poll(() => q(el, "[data-test=pair-modal] wt-placeholder")).not.toBeNull();
    expect(q(el, "[data-choice]")).toBeNull();
    answer({ choices: CHOICES });
    expect(q(el, "[data-test=pair-modal]")!.getAttribute("heading")).toBe(
      t("devices.pair_title").replace("{name}", "Bar 1"),
    );
    await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());
    expect(api.joinChallenge).toHaveBeenCalledExactlyOnceWith("r1");
    const instructions = el.shadowRoot!.querySelectorAll("[data-test=pair-modal] > p");
    expect(Array.from(instructions, (paragraph) => paragraph.textContent.trim())).toEqual([
      t("devices.join_match_prompt").replace("{name}", "Bar 1"),
    ]);
    const buttons = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-choice]")];
    expect(buttons.map((b) => b.getAttribute("data-choice"))).toEqual(CHOICES);
    expect(buttons.map((b) => b.getAttribute("size"))).toEqual(["lg", "lg", "lg"]);
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(
      CHOICES.map((n) => t("devices.join_choice_label").replace("{number}", n)),
    );
    expect(q(el, "[data-test=pair-name]")).toBeNull();
  });

  it.each([
    [390, "en-GB"],
    [1280, "en-GB"],
    [390, "es-ES"],
    [1280, "es-ES"],
  ])(
    "shows the prompt over three button shapes, in a window one size until its numbers, at %i px in %s",
    async (width, locale) => {
      const before = currentLocale();
      const { innerWidth, innerHeight } = window;
      setLocale(locale);
      await page.viewport(width, 800);
      onTestFinished(async () => {
        vi.useRealTimers();
        setLocale(before);
        await page.viewport(innerWidth, innerHeight);
      });
      let answer!: (result: { choices: string[] }) => void;
      const el = await openAdd(
        stubApi({ joinChallenge: () => new Promise((resolve) => (answer = resolve)) }),
      );
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const drawn = async () => {
        await frame();
        await el.updateComplete;
        await frame();
      };
      const shapes = () => [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=pair-modal] wt-placeholder"),
      ];
      const shapesSeen = () =>
        shapes().filter((shape) => shape.checkVisibility({ visibilityProperty: true }));
      const measure = () => {
        const box = q(el, "[data-test=pair-modal]")!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect();
        expect(text(el, "#pair-prompt")).toBe(fill("devices.join_match_prompt", { name: "Bar 1" }));
        const prompt = q(el, "#pair-prompt")!.getBoundingClientRect();
        return { width: box.width, height: box.height, promptTop: prompt.top - box.top };
      };

      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      d(el, "[data-test=pair-r1]")!.click();
      await drawn();
      expect(shapesSeen()).toHaveLength(0);
      const quiet = measure();

      vi.advanceTimersByTime(300);
      await drawn();
      expect(shapesSeen()).toHaveLength(3);
      expect(q(el, "[data-test=pair-modal] .read-list-shapes")).toBeNull();
      const loading = measure();
      const shapeBoxes = shapes().map((shape) => shape.getBoundingClientRect());

      vi.advanceTimersByTime(4_700);
      await drawn();
      const notice = q(el, "[data-test=pair-modal] [data-stage=waiting]")!.getBoundingClientRect();
      for (const shape of shapeBoxes) {
        expect(notice.top).toBeLessThanOrEqual(shape.top);
        expect(notice.bottom).toBeGreaterThanOrEqual(shape.bottom);
      }
      // The notice's corners are rounder than the shapes', which would show behind them.
      expect(shapesSeen()).toHaveLength(0);
      const waiting = measure();

      vi.useRealTimers();
      answer({ choices: CHOICES });
      await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());
      await flush(el);
      expect(shapes()).toHaveLength(0);
      const loaded = measure();
      for (const stage of [quiet, loading, waiting])
        for (const side of ["width", "height", "promptTop"] as const)
          expect(Math.abs(stage[side] - loaded[side]), side).toBeLessThanOrEqual(1);
      const buttons = [...el.shadowRoot!.querySelectorAll("[data-choice]")].map((button) =>
        button.getBoundingClientRect(),
      );
      expect(buttons).toHaveLength(3);
      // printers-screen.test.ts pins the print agent's numbers to the same sizes.
      for (const button of buttons) {
        expect(button.width).toBeCloseTo(width === 390 ? 108 : 120, 0);
        expect(button.height).toBeCloseTo(96, 0);
      }
      shapeBoxes.forEach((shape, index) => {
        for (const side of ["left", "top", "width", "height"] as const)
          expect(Math.abs(shape[side] - buttons[index]![side]), side).toBeLessThanOrEqual(1);
      });
    },
  );

  it("keeps profile names and shows device kinds in Basque during pairing", async () => {
    const before = currentLocale();
    try {
      setLocale("eu-ES");
      const el = await openAdd(stubApi());
      await toSettings(el);
      const group = q(el, "[data-test=pair-profile]")!;
      expect(
        Array.from(group.querySelectorAll("label"), (row) =>
          row.textContent!.trim().replace(/\s+/g, " "),
        ),
      ).toEqual([
        "Counter till Salmenta-puntuko terminala, telefonoa edo tableta",
        "Waiter handheld Salmenta-puntuko terminala, telefonoa edo tableta",
        "Pass screen Sukaldeko pantaila",
      ]);
    } finally {
      setLocale(before);
    }
  });

  it("a right number moves to settings with the name filled in", async () => {
    const api = stubApi();
    const el = await openAdd(api);

    await toSettings(el);

    expect(api.checkDeviceJoinNumber).toHaveBeenCalledExactlyOnceWith("r1", {
      choice: REAL_NUMBER,
      holdId: "h1",
      createdAt: "2026-09-08T10:02:00.000Z",
    });
    expect((q(el, "[data-test=pair-name]") as Field).value).toBe("Bar 1");
    expect(q(el, "[data-choice]")).toBeNull();
    expect(text(el, "[data-test=pair-match]")).toBe(
      fill("devices.join_match_confirmed", { number: "47" }),
    );
    const group = q(el, "[data-test=pair-profile]")!;
    expect(group.querySelector("legend")?.textContent?.trim()).toBe(
      t("devices.join_profile_question") + "*",
    );
    expect(
      Array.from(group.querySelectorAll("label"), (row) =>
        row.textContent!.trim().replace(/\s+/g, " "),
      ),
    ).toEqual([
      `Counter till ${t("device_profiles.kind.pos")}`,
      `Waiter handheld ${t("device_profiles.kind.pos")}`,
      `Pass screen ${t("device_profiles.kind.kds")}`,
    ]);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=pair-name]"));
    const underlay = q(el, "[data-test=add-device-modal]")!.shadowRoot!.querySelector("dialog")!;
    expect(getComputedStyle(underlay).opacity).toBe("0");
  });

  it("aligns the Name field with the profile boxes and balances their padding", async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1280, 900);
    try {
      const el = await openAdd(stubApi());
      await toSettings(el);

      const name = q(el, "[data-test=pair-name]")!.getBoundingClientRect();
      const choice = q(el, "[data-test=pair-profile] label")!;
      const row = choice.getBoundingClientRect();
      const kind = choice.querySelector(".hint")!;
      const caption = kind.parentElement!.getBoundingClientRect();
      expect
        .soft(name.right, "the Name field and box end at the same edge")
        .toBeCloseTo(row.right, 0);
      expect
        .soft(caption.top - row.top, "the text has equal space above and below")
        .toBeCloseTo(row.bottom - kind.getBoundingClientRect().bottom, 0);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  it("shows all the profiles when they fit and keeps Pair visible while scrolling on a short phone", async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1280, 860);
    try {
      const api = stubApi({
        listDeviceProfiles: vi
          .fn()
          .mockResolvedValue([
            ...deviceProfiles,
            { ...deviceProfiles[0], id: "dp4", name: "Patio till" },
            { ...deviceProfiles[0], id: "dp5", name: "Bar till" },
          ]),
      });
      const el = await openAdd(api);
      await toSettings(el);
      const modal = q(el, "[data-test=pair-modal]")!;
      const body = modal.shadowRoot!.querySelector(".body")!;
      const dialog = modal.shadowRoot!.querySelector("dialog")!;
      const last = q(el, "[data-test=pair-profile] label:last-of-type")!;
      expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(860);
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        body.getBoundingClientRect().bottom,
      );

      await page.viewport(390, 480);
      const pair = q(el, "[data-test=pair-submit]")!;
      const footer = pair.getBoundingClientRect();
      expect(footer.bottom).toBeLessThanOrEqual(480);
      expect(last.getBoundingClientRect().bottom).toBeGreaterThan(
        body.getBoundingClientRect().bottom,
      );
      last.scrollIntoView({ block: "nearest" });
      await expect
        .poll(() => last.getBoundingClientRect().bottom)
        .toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
      expect(pair.getBoundingClientRect().top).toBeCloseTo(footer.top, 0);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  it("checks one number at a time: every number is disabled while a check is unanswered", async () => {
    let answer!: () => void;
    const api = stubApi({
      checkDeviceJoinNumber: vi.fn().mockReturnValue(new Promise<void>((r) => (answer = r))),
    });
    const el = await openAdd(api);
    await openPair(el);
    await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
    await flush(el);
    const buttons = [...el.shadowRoot!.querySelectorAll<Button>("[data-choice]")];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, true]);
    q(el, '[data-choice="12"]')!.click();
    answer();

    await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
    expect(api.checkDeviceJoinNumber).toHaveBeenCalledTimes(1);
  });

  it("a wrong number closes Pair and says so in the Add dialog", async () => {
    const api = stubApi({
      checkDeviceJoinNumber: vi.fn().mockRejectedValue({ code: "device.join_mismatch" }),
    });
    const el = await openAdd(api);
    await openPair(el);
    await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());

    q(el, '[data-choice="12"]')!.click();

    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe(
      codeMessage("device.join_mismatch"),
    );
    // The server deleted the request before answering, so there is nothing to discard.
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(d(el, "[data-test=waiting-row-r1]")).toBeNull();
  });

  it("keeps Pair open on a number refusal it can still recover from", async () => {
    const api = stubApi({
      checkDeviceJoinNumber: vi.fn().mockRejectedValue({ code: "join_request.claimed" }),
    });
    const el = await openAdd(api);
    await openPair(el);
    await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());

    q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("join_request.claimed"),
      ),
    );
    expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
    expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe("");
  });

  it("shows a number fetch that cannot reach the box as the shared panel, and Try again fetches again", async () => {
    const api = stubApi({
      joinChallenge: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({ choices: CHOICES }),
    });
    const el = await openAdd(api);
    await openPair(el);

    const modal = () => q(el, "[data-test=pair-modal]")!;
    await vi.waitFor(() =>
      expect(
        modal().querySelector("[data-stage=unreachable] [data-first-read-retry]"),
      ).not.toBeNull(),
    );
    expect(await bottomOf(el, "[data-test=pair-actions]")).toBe("");
    expect(q(el, "[data-choice]")).toBeNull();
    await userEvent.click(modal().querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
    expect(api.joinChallenge).toHaveBeenCalledTimes(2);
    expect(modal().querySelector("[data-first-read-failed]")).toBeNull();
  });

  it("says the numbers could not be loaded when their fetch fails on the box, and Try again fetches again", async () => {
    const api = stubApi({
      joinChallenge: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue({ choices: CHOICES }),
    });
    const el = await openAdd(api);
    await openPair(el);

    const modal = () => q(el, "[data-test=pair-modal]")!;
    await vi.waitFor(() =>
      expect(modal().querySelector("[data-first-read-failed]")).not.toBeNull(),
    );
    expect(
      modal().querySelector("[data-first-read-failed] [role=alert]")!.textContent!.trim(),
    ).toBe(t("devices.numbers_load_failed", "es-ES"));
    expect(await bottomOf(el, "[data-test=pair-actions]")).toBe("");
    await userEvent.click(modal().querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
    expect(api.joinChallenge).toHaveBeenCalledTimes(2);
    expect(modal().querySelector("[data-first-read-failed]")).toBeNull();
  });

  it("shows a refused number fetch in the Pair dialog", async () => {
    const api = stubApi({
      joinChallenge: vi.fn().mockRejectedValue({ code: "join_request.not_found" }),
    });
    const el = await openAdd(api);
    await openPair(el);

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("join_request.not_found"),
      ),
    );
  });

  for (const [locale, first, more, added, signIn, another, done] of [
    [
      "en-GB",
      "Waiting for devices…",
      "Waiting for more devices…",
      "Bar 2 is paired",
      "Staff can log in on it now.",
      "Add another device",
      "Done",
    ],
    [
      "es-ES",
      "Esperando dispositivos…",
      "Esperando más dispositivos…",
      "Se ha emparejado Bar 2",
      "El personal ya puede iniciar sesión en este dispositivo.",
      "Añadir otro dispositivo",
      "Listo",
    ],
    [
      "eu-ES",
      "Gailuen zain…",
      "Gailu gehiagoren zain…",
      "Bar 2 parekatu da",
      "Langileek saioa has dezakete orain gailu honetan.",
      "Gehitu beste gailu bat",
      "Eginda",
    ],
    [
      "gl-ES",
      "Agardando dispositivos…",
      "Agardando máis dispositivos…",
      "Emparellouse Bar 2",
      "O persoal xa pode iniciar sesión neste dispositivo.",
      "Engade outro dispositivo",
      "Feito",
    ],
  ] as const) {
    it(`pauses at a compact confirmation and resumes only on Add another device in ${locale}`, async () => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          joinRequests: vi.fn().mockResolvedValue([]),
          acceptDeviceJoinRequest: vi
            .fn()
            .mockResolvedValue({ deviceId: "d9", name: "Bar 2", formFactor: "pos" }),
        });
        const el = await openAdd(api);
        expect(text(el, "[data-test=waiting-empty]")).toBe(first);
        vi.mocked(api.joinRequests).mockResolvedValue([pending[0]!]);
        const parent = el.parentElement!;
        el.remove();
        parent.appendChild(el);
        await flush(el);
        q(el, "[data-test=open-add-device]")!.click();
        await vi.waitFor(() => expect(d(el, "[data-test=pair-r1]")).not.toBeNull());
        await toSettings(el);
        await choosePairProfile(el, "dp1");
        const releases = vi.mocked(api.releasePairingHold).mock.calls.length;
        q(el, "[data-test=pair-submit]")!.click();
        await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
        expect(q(el, "[data-test=joined-modal]")?.getAttribute("heading")).toBe(added);
        await expect.element(page.getByRole("dialog", { name: added, exact: true })).toBeVisible();
        expect(
          q(el, '[data-test="joined-modal"] [slot="heading-icon"]')!.getBoundingClientRect().width,
        ).toBe(24);
        await expect.element(page.getByText(signIn, { exact: true })).toBeVisible();
        expect(text(el, "[data-test=joined-close]")).toBe(done);
        expect(q(el, "[data-test=joined-close]")!.getAttribute("variant")).toBe("primary");
        expect(text(el, "[data-test=add-another-device]")).toBe(another);
        expect(q(el, "[data-test=add-another-device]")!.getAttribute("variant")).toBe("secondary");
        expect(q(el, "[data-test=add-device-modal]")).toBeNull();
        expect(q(el, "[data-test=waiting-empty]")).toBeNull();
        expect(api.releasePairingHold).toHaveBeenCalledTimes(releases + 1);
        const holds = vi.mocked(api.takePairingHold).mock.calls.length;
        vi.mocked(api.joinRequests).mockResolvedValue([]);
        q(el, "[data-test=add-another-device]")!.click();
        await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).not.toBeNull());
        await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalledTimes(holds + 1));
        expect(q(el, "[data-test=joined-modal]")).toBeNull();
        expect(text(el, "[data-test=waiting-empty]")).toBe(more);
      } finally {
        setLocale(before);
      }
    });
  }

  for (const dismissal of ["close", "escape"] as const) {
    it(`ends adding on confirmation ${dismissal} and starts a fresh first wait next time`, async () => {
      const api = stubApi({
        joinRequests: vi.fn().mockResolvedValue([pending[0]!]),
        listDevices: vi.fn().mockResolvedValue([{ ...devices[0]!, id: "d9", label: "Bar 2" }]),
      });
      const el = await openAdd(api);
      await toSettings(el);
      await choosePairProfile(el, "dp1");
      q(el, "[data-test=pair-submit]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
      if (dismissal === "close") await clickAndAwaitClose(el, "joined-modal", "joined-close");
      else {
        const modal = q(el, "[data-test=joined-modal]")!;
        const closed = dialogClosed(modal);
        modal.shadowRoot!.querySelector("dialog")!.focus();
        await userEvent.keyboard("{Escape}");
        await closed;
      }
      await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).toBeNull());
      expect(q(el, "[data-test=add-device-modal]")).toBeNull();
      await vi.waitFor(() => expect(deepText(el, "[data-test=device-label-d9]")).toBe("Bar 2"));
      vi.mocked(api.joinRequests).mockResolvedValue([]);
      // The already consumed ask may still appear in a passive snapshot until it refreshes.
      const parent = el.parentElement!;
      el.remove();
      parent.appendChild(el);
      await flush(el);
      q(el, "[data-test=open-add-device]")!.click();
      await vi.waitFor(() =>
        expect(text(el, "[data-test=waiting-empty]")).toBe(t("devices.waiting")),
      );
    });
  }

  it("reopens waiting with a fresh QR read even when the first QR is still pending", async () => {
    let resolve!: (qr: string) => void;
    const qrFor = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((yes) => {
            resolve = yes;
          }),
      )
      .mockResolvedValue("data:image/png;base64,fresh");
    const api = stubApi();
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api, qrFor });
    await flush(el);
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() => expect(qrFor).toHaveBeenCalledOnce());
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    q(el, "[data-test=add-another-device]")!.click();
    try {
      await vi.waitFor(() =>
        expect(q(el, "[data-test=device-qr]")?.getAttribute("src")).toBe(
          "data:image/png;base64,fresh",
        ),
      );
    } finally {
      resolve("data:image/png;base64,old");
    }
    await flush(el);
    expect(q(el, "[data-test=device-qr]")!.getAttribute("src")).toBe("data:image/png;base64,fresh");
    expect(qrFor).toHaveBeenCalledTimes(2);
  });

  it("ignores stale close reports from the waiting and confirmation dialogs", async () => {
    const el = await openAdd(stubApi());
    const waiting = q(el, "[data-test=add-device-modal]")!;
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    const confirmation = q(el, "[data-test=joined-modal]")!;
    q(el, "[data-test=add-another-device]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).not.toBeNull());
    waiting.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true, detail: {} }),
    );
    confirmation.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
    expect(q(el, "[data-test=add-device-modal]")).not.toBeNull();
    expect(d(el, "[data-test=pair-r2]")).not.toBeNull();
  });

  it("keeps a newer live join snapshot when the reopening read finishes later", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    let resolve!: (rows: JoinRequestRow[]) => void;
    vi.mocked(api.joinRequests)
      .mockImplementationOnce(
        () =>
          new Promise<JoinRequestRow[]>((yes) => {
            resolve = yes;
          }),
      )
      .mockResolvedValue([{ ...pending[1]!, label: "Latest ask" }]);
    q(el, "[data-test=add-another-device]")!.click();
    await vi.waitFor(() => expect(api.joinRequests).toHaveBeenCalledTimes(2));
    api.liveData.refresh();
    try {
      await vi.waitFor(() =>
        expect(d(el, "[data-test=waiting-row-r2]")?.textContent?.trim()).toBe("Latest ask"),
      );
    } finally {
      resolve([]);
    }
    await flush(el);
    expect(d(el, "[data-test=waiting-row-r2]")?.textContent?.trim()).toBe("Latest ask");
  });

  it("a replacement returned by the reopening read closes the old Pair without denying the replacement", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    let resolve!: (rows: JoinRequestRow[]) => void;
    vi.mocked(api.joinRequests).mockImplementationOnce(
      () =>
        new Promise<JoinRequestRow[]>((yes) => {
          resolve = yes;
        }),
    );
    q(el, "[data-test=add-another-device]")!.click();
    await vi.waitFor(() => expect(api.joinRequests).toHaveBeenCalledTimes(2));
    try {
      await openPair(el, "r2");
    } finally {
      resolve([{ ...pending[1]!, createdAt: "2026-09-08T10:06:00.000Z" }]);
    }
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(text(el, "[data-test=asked-again]")).toContain("Pass monitor");
  });

  it("refreshes simultaneous asks after the last hold released them", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    vi.mocked(api.releasePairingHold).mockImplementation(async () => {
      vi.mocked(api.joinRequests).mockResolvedValue([]);
    });
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    expect(q(el, "[data-test=waiting-requests]")).toBeNull();
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    q(el, "[data-test=add-another-device]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=device-qr]")).not.toBeNull());
    await vi.waitFor(() => expect(q(el, "[data-test=waiting-empty]")).not.toBeNull());
    expect(text(el, "[data-test=waiting-empty]")).toBe(t("devices.waiting_more"));
    expect(d(el, "[data-test=pair-r2]")).toBeNull();
  });

  it("offers a simultaneous second ask that another hold kept live, only after Add another device", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    vi.mocked(api.joinRequests).mockResolvedValue([pending[1]!]);
    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=joined-modal]")).not.toBeNull());
    expect(q(el, "[data-test=waiting-requests]")).toBeNull();
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    q(el, "[data-test=add-another-device]")!.click();
    await vi.waitFor(() => expect(d(el, "[data-test=pair-r2]")).not.toBeNull());
    expect(d(el, "[data-test=pair-r1]")).toBeNull();
    await openPair(el, "r2");
    expect(api.joinChallenge).toHaveBeenLastCalledWith("r2");
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  it("offers the paired device's printer shortcut after a delayed list read", async () => {
    setLocale("en-GB");
    const liveData = new LiveData();
    const profile = { ...deviceProfiles[0]!, capabilities: ["print-receipt"] };
    const api = stubApi({
      liveData,
      listDeviceProfiles: vi.fn().mockResolvedValue([profile, ...deviceProfiles.slice(1)]),
      acceptDeviceJoinRequest: vi
        .fn()
        .mockResolvedValue({ deviceId: "d9", name: "Bar 2", formFactor: "pos" }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    const reads = vi.mocked(api.listDevices).mock.calls.length;
    let answer!: (rows: DeviceRow[]) => void;
    vi.mocked(api.listDevices).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    q(el, "[data-test=pair-submit]")!.click();
    await expect.element(page.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    const shortcut = page.getByRole("link", { name: "Change its printers" });
    await expect.element(shortcut).not.toBeInTheDocument();

    const resolved = { id: "pr1", name: "Kitchen", available: true };
    answer([
      ...devices,
      {
        ...devices[0]!,
        id: "d9",
        label: "Bar 2",
        kind: "pos",
        equipment: [
          {
            role: "receipt",
            selection: "item",
            chosenId: "bar",
            resolved: { id: "bar", name: "Bar", available: true },
          },
          { role: "payment_slip", selection: "default", chosenId: null, resolved },
          { role: "invoice", selection: "default", chosenId: null, resolved },
          {
            role: "cash_drawer",
            selection: "default",
            chosenId: null,
            resolved: { id: "drawer", name: "Drawer", available: true },
          },
        ],
      },
    ]);
    await vi.waitFor(() => expect(deepText(el, "[data-test=device-label-d9]")).toBe("Bar 2"));
    await expect
      .element(page.getByText("It prints to Bar and Kitchen.", { exact: true }))
      .toBeVisible();
    await expect.element(shortcut).toHaveAttribute("href", "/devices/device/d9");
    expect(api.listDevices).toHaveBeenCalledTimes(reads + 1);
    liveData.invalidate([{ type: "devices", id: "d9" }]);
    await vi.waitFor(() => expect(api.listDevices).toHaveBeenCalledTimes(reads + 2));

    // Withhold the later close notification while Edit takes over.
    q(el, "[data-test=joined-modal]")!.addEventListener(
      "wt-close",
      (event) => event.stopImmediatePropagation(),
      { capture: true, once: true },
    );
    (shortcut.element() as HTMLAnchorElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("dialog", { name: "Edit Bar 2" })).toBeVisible();
    expect(q(el, "[data-test=joined-modal]")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).not.toBeNull());
  });

  it.each([true, false])(
    "shows the printer shortcut only for a printing profile (prints: %s)",
    async (prints) => {
      setLocale("en-GB");
      const profile = {
        ...deviceProfiles[0]!,
        capabilities: prints ? ["print-receipt"] : [],
        receiptPrinterDefaultId: prints ? null : "pr1",
      };
      const el = await openAdd(
        stubApi({
          listDeviceProfiles: vi.fn().mockResolvedValue([profile, ...deviceProfiles.slice(1)]),
          listDevices: vi.fn().mockResolvedValue([
            {
              ...devices[0]!,
              kind: "pos",
              id: "d9",
              label: "Bar 2",
              equipment: prints
                ? [
                    {
                      role: "receipt",
                      selection: "default",
                      chosenId: null,
                      resolved: { id: "down", name: "Unavailable printer", available: false },
                    },
                  ]
                : [
                    {
                      role: "receipt",
                      selection: "default",
                      chosenId: null,
                      resolved: { id: "pr1", name: "Kitchen", available: true },
                    },
                  ],
            },
          ]),
          acceptDeviceJoinRequest: vi
            .fn()
            .mockResolvedValue({ deviceId: "d9", name: "Bar 2", formFactor: "pos" }),
        }),
      );
      await toSettings(el);
      await choosePairProfile(el, "dp1");
      q(el, "[data-test=pair-submit]")!.click();
      const confirmation = page.getByRole("dialog", { name: "Bar 2 is paired", exact: true });
      await expect.element(confirmation).toBeVisible();
      const shortcut = page.getByRole("link", { name: "Change its printers" });
      const noPrinter = page.getByText("It has no printer yet.", { exact: true });
      if (prints) {
        await expect.element(shortcut).toBeVisible();
        await expect.element(noPrinter, { timeout: 2000 }).toBeVisible();
      } else {
        await expect.element(shortcut).not.toBeInTheDocument();
        await expect.element(noPrinter).not.toBeInTheDocument();
      }
      await expect.element(page.getByText(/It prints to/)).not.toBeInTheDocument();
    },
  );

  it("Pair sends the name and kitchen profile and confirms without a sign-in prompt", async () => {
    setLocale("en-GB");
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);

    await choosePairProfile(el, "dp3");
    await el.updateComplete;
    typeField(el, "[data-test=pair-name]", "Bar 2");
    await el.updateComplete;
    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledExactlyOnceWith("r1", {
      name: "Bar 2",
      profileId: "dp3",
    });
    const confirmation = page.getByRole("dialog", { name: "Bar 2 is paired", exact: true });
    await expect.element(confirmation).toBeVisible();
    await expect.element(page.getByText("Staff can log in on it now.")).not.toBeInTheDocument();
    const modal = q(el, "[data-test=joined-modal]")!;
    const dialog = modal.shadowRoot!.querySelector("dialog")!;
    const title = dialog.querySelector("h2")!.getBoundingClientRect();
    const footer = dialog.querySelector(".footer")!.getBoundingClientRect();
    const above = title.top - dialog.getBoundingClientRect().top;
    expect(Math.abs(above - (footer.top - title.bottom))).toBeLessThanOrEqual(2);
    expect(modal.querySelector('[role="status"]')).toBeNull();
    expect(api.listDevices).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(q(el, "[data-test=add-device-modal]")).toBeNull();
  });

  it("names the settings fields and marks each required", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);

    const name = q(el, "[data-test=pair-name]") as Field & { name: string; required: boolean };
    expect([name.name, name.required]).toEqual(["name", true]);
    expect(name.getAttribute("label")).toBe(t("devices.name"));
    const group = q(el, "[data-test=pair-profile]")!;
    const radios = [...group.querySelectorAll("input")];
    expect(radios.map(({ name, required, value }) => [name, required, value])).toEqual([
      ["profileId", true, "dp1"],
      ["profileId", true, "dp2"],
      ["profileId", true, "dp3"],
    ]);
  });

  it("a taken name is shown under Name and Pair stays open", async () => {
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockRejectedValue({ code: "device.name_taken" }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(() =>
      expect((q(el, "[data-test=pair-name]") as Field).error).toBe(
        codeMessage("device.name_taken"),
      ),
    );
    expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
    expect(await bottomOf(el, "[data-test=pair-actions]")).toBe("");
    // A refusal never disables the action by itself.
    expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(false);
    typeField(el, "[data-test=pair-name]", "Bar 9");
    await el.updateComplete;
    expect((q(el, "[data-test=pair-name]") as Field).error).toBe("");
  });

  it("Pair is disabled while the name is blank", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    typeField(el, "[data-test=pair-name]", "   ");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);

    expect(api.acceptDeviceJoinRequest).not.toHaveBeenCalled();
    expect((q(el, "[data-test=pair-name]") as Field).error).toBe(EMPTY_REQUIRED);
    const name = q(el, "[data-test=pair-name]")!;
    await expect
      .poll(() => name.shadowRoot!.activeElement)
      .toBe(name.shadowRoot!.querySelector("input"));
    expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(true);
    expect(await bottomOf(el, "[data-test=pair-actions]")).toBe("");
    typeField(el, "[data-test=pair-name]", "Bar 3");
    await el.updateComplete;
    expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(false);
  });

  it("shows a missing profile beside the choices and focuses the first without pairing", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);

    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);
    const group = q(el, "[data-test=pair-profile]")!;
    expect(q(el, "[data-test=pair-profile-error]")).toBeNull();
    const red = getComputedStyle(group.querySelector("[data-required]")!).color;
    expect(getComputedStyle(group.querySelector("legend")!).color).toBe(red);
    for (const row of group.querySelectorAll("label")) {
      expect(getComputedStyle(row).borderColor).toBe(red);
    }
    const first = q(el, 'input[name="profileId"][value="dp1"]')!;
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(first);
    expect(first.getAttribute("aria-invalid")).toBe("true");
    expect(first.getAttribute("aria-describedby")).toBe(
      first.parentElement!.querySelector(".hint")!.id,
    );
    expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(true);
    expect(api.acceptDeviceJoinRequest).not.toHaveBeenCalled();

    await choosePairProfile(el, "dp3");
    expect(first.hasAttribute("aria-invalid")).toBe(false);
    expect(getComputedStyle(group.querySelector("legend")!).color).not.toBe(red);
    expect(q(el, "[data-test=pair-profile-error]")).toBeNull();
  });

  it("does not send a profile removed from the live list after it was chosen", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");

    vi.mocked(api.listDeviceProfiles).mockResolvedValue(deviceProfiles.slice(1));
    liveData.invalidate([{ type: "device_profiles", id: "dp1" }]);
    await vi.waitFor(() => expect(q(el, 'input[name="profileId"][value="dp1"]')).toBeNull());

    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);
    expect(api.acceptDeviceJoinRequest).not.toHaveBeenCalled();
    expect(q(el, 'input[name="profileId"]')!.getAttribute("aria-invalid")).toBe("true");
    expect(q(el, "[data-test=pair-profile-error]")).toBeNull();
  });

  it("puts a request-invalid refusal under the field its params name", async () => {
    const api = stubApi({
      acceptDeviceJoinRequest: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", params: { field: "profileId" } }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(() =>
      expect(text(el, "[data-test=pair-profile-error]")).toBe(
        codeMessage("management.request_invalid"),
      ),
    );
    const error = q(el, "[data-test=pair-profile-error]")!;
    expect(getComputedStyle(error).overflowWrap).toBe("anywhere");
    const first = q(el, 'input[name="profileId"][value="dp1"]')!;
    const red = getComputedStyle(q(el, "[data-test=pair-profile] [data-required]")!).color;
    expect(getComputedStyle(first.parentElement!).borderColor).toBe(red);
    expect(
      getComputedStyle(q(el, 'input[name="profileId"]:not(:checked)')!.parentElement!).borderColor,
    ).not.toBe(red);
    const last = el.shadowRoot!.querySelectorAll("[data-test=pair-profile] .radio-choice");
    expect(
      error.getBoundingClientRect().top - last[last.length - 1]!.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    expect((q(el, "[data-test=pair-name]") as Field).error).toBe("");
  });

  it("puts a refusal naming a field Pair does not show at the bottom", async () => {
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "receiptPrinterId" },
      }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("management.request_invalid"),
      ),
    );
  });

  it("shows a refusal naming no field at the bottom of Pair", async () => {
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockRejectedValue({ code: "join_request.unclaimed" }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("join_request.unclaimed"),
      ),
    );
    expect((q(el, "[data-test=pair-name]") as Field).error).toBe("");
    expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
  });

  it("lets both dialogs close again once a Pair save gives up waiting", async () => {
    let giveUp!: (reason: unknown) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi
        .fn()
        .mockReturnValue(new Promise((_r, reject) => (giveUp = reject))),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;
    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);
    const dismissible = (id: string): boolean =>
      (q(el, `[data-test=${id}]`) as HTMLElement & { dismissible: boolean }).dismissible;
    expect([dismissible("pair-modal"), dismissible("add-device-modal")]).toEqual([false, false]);

    giveUp({ code: "connection.timed_out" });

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("connection.timed_out"),
      ),
    );
    expect([dismissible("pair-modal"), dismissible("add-device-modal")]).toEqual([true, true]);
    expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(false);
  });

  it("a Pair save that throws before sending shows its refusal and leaves both dialogs closable", async () => {
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockImplementation(() => {
        throw { code: "connection.failed" };
      }),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;

    q(el, "[data-test=pair-submit]")!.click();

    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(codeMessage("connection.failed")),
    );
    const submit = q(el, "[data-test=pair-submit]") as HTMLElement & {
      disabled: boolean;
      loading: boolean;
    };
    expect([submit.loading, submit.disabled]).toEqual([false, false]);
    const dismissible = (id: string): boolean =>
      (q(el, `[data-test=${id}]`) as HTMLElement & { dismissible: boolean }).dismissible;
    expect([dismissible("pair-modal"), dismissible("add-device-modal")]).toEqual([true, true]);
  });

  it("lets a Pair save that is under way decide the outcome: Escape and Cancel wait for it", async () => {
    let answer!: (value: { deviceId: string; name: string; formFactor: string }) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockReturnValue(new Promise((r) => (answer = r))),
    });
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;
    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);

    expect((q(el, "[data-test=pair-cancel]") as Button).disabled).toBe(true);
    const dialog = q(el, "[data-test=pair-modal]")!.shadowRoot!.querySelector("dialog")!;
    dialog.focus();
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
    expect(dialog.open).toBe(true);
    // The Escape must not fall through to the Add dialog underneath either.
    expect(q(el, "[data-test=add-device-modal]")).not.toBeNull();
    expect(api.releasePairingHold).not.toHaveBeenCalled();
    expect(api.denyJoinRequest).not.toHaveBeenCalled();

    answer({ deviceId: "d9", name: "Bar 1", formFactor: "pos" });
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(q(el, "[data-test=joined-modal]")?.getAttribute("heading")).toBe(
      t("devices.added").replace("{name}", "Bar 1"),
    );
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  /** Opens Add on `api`, checks r1's number, and presses Save on a save that answers only when told. */
  async function saveUnanswered(api: DashboardApi): Promise<DevicesScreen> {
    const el = await openAdd(api);
    await toSettings(el);
    await choosePairProfile(el, "dp1");
    await el.updateComplete;
    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1);
    return el;
  }

  // The server refuses an accept whose claim's hold was released, so the release waits for the answer.
  it("leaving the screen while a Pair save is under way sends no discard and keeps the hold until it answers", async () => {
    let answer!: (value: { deviceId: string; name: string; formFactor: string }) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockReturnValue(new Promise((r) => (answer = r))),
    });
    const el = await saveUnanswered(api);

    el.remove();
    await flush(el);
    expect(api.releasePairingHold).not.toHaveBeenCalled();

    answer({ deviceId: "d9", name: "Bar 1", formFactor: "pos" });
    await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  it("a Pair save refused after the screen went away still releases the hold once, and discards nothing", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockReturnValue(new Promise((_, r) => (refuse = r))),
    });
    const el = await saveUnanswered(api);

    el.remove();
    await flush(el);
    expect(api.releasePairingHold).not.toHaveBeenCalled();

    refuse({ code: "connection.timed_out" });
    await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));
    await flush(el);
    expect(api.releasePairingHold).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  it("Add opened again before a left Pair save answers keeps its new hold and releases only the old one", async () => {
    let answer!: (value: { deviceId: string; name: string; formFactor: string }) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockReturnValue(new Promise((r) => (answer = r))),
    });
    const el = await saveUnanswered(api);
    const parent = el.parentElement!;
    el.remove();
    parent.appendChild(el);
    await flush(el);
    vi.mocked(api.takePairingHold).mockResolvedValue({ holdId: "h2", openUntil: TAKEN_UNTIL });
    q(el, "[data-test=open-add-device]")!.click();
    await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.releasePairingHold).not.toHaveBeenCalled();

    answer({ deviceId: "d9", name: "Bar 1", formFactor: "pos" });
    await vi.waitFor(() => expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1"));
    await flush(el);
    expect(api.releasePairingHold).toHaveBeenCalledTimes(1);
    expect(q(el, "[data-test=add-device-modal]")).not.toBeNull();
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  /** Whether each settings field of the Pair dialog is disabled, read from its native control. */
  function pairFieldsDisabled(el: DevicesScreen): Record<string, boolean> {
    const native = (id: string): boolean =>
      q(el, `[data-test=${id}]`)!.shadowRoot!.querySelector<HTMLInputElement | HTMLButtonElement>(
        "input.field-control, button.trigger",
      )!.disabled;
    return {
      name: native("pair-name"),
      profile: [...q(el, "[data-test=pair-profile]")!.querySelectorAll("input")].every(
        (radio) => radio.disabled,
      ),
    };
  }

  async function toFilledSettings(el: DevicesScreen): Promise<void> {
    await toSettings(el);
    await choosePairProfile(el, "dp3");
    await el.updateComplete;
    await flush(el);
  }

  const enabled = { name: false, profile: false };

  it("takes no new value in any settings field while Pair is unanswered", async () => {
    let answer!: (value: { deviceId: string; name: string; formFactor: string }) => void;
    const api = stubApi({
      acceptDeviceJoinRequest: vi.fn().mockReturnValue(new Promise((r) => (answer = r))),
    });
    const el = await openAdd(api);
    await toFilledSettings(el);
    expect(pairFieldsDisabled(el)).toEqual(enabled);

    q(el, "[data-test=pair-submit]")!.click();
    await flush(el);
    expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1);
    expect(pairFieldsDisabled(el)).toEqual({ name: true, profile: true });

    answer({ deviceId: "d9", name: "Bar 1", formFactor: "kds" });
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
  });

  it.each([
    {
      name: "a refusal naming a field",
      refusal: { code: "device.name_taken" },
      bottom: "",
    },
    {
      name: "a refusal naming no field",
      refusal: { code: "join_request.not_found" },
      bottom: codeMessage("join_request.not_found", "es-ES"),
    },
  ])("every settings field takes a value again after $name", async ({ refusal, bottom }) => {
    const api = stubApi({ acceptDeviceJoinRequest: vi.fn().mockRejectedValue(refusal) });
    const el = await openAdd(api);
    await toFilledSettings(el);

    q(el, "[data-test=pair-submit]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(bottom),
    );
    await flush(el);
    expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
    expect(pairFieldsDisabled(el)).toEqual(enabled);
  });

  it("the number check names the ask the dialog was opened on, by its createdAt", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);

    await clickAndAwaitClose(el, "pair-modal", "pair-cancel");

    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(api.checkDeviceJoinNumber).toHaveBeenCalledExactlyOnceWith("r1", {
      choice: REAL_NUMBER,
      holdId: "h1",
      createdAt: "2026-09-08T10:02:00.000Z",
    });
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  it.each(["Back", "Escape"])("%s leaves the number and window available", async (action) => {
    const api = stubApi({
      joinChallenge: vi
        .fn()
        .mockResolvedValueOnce({ choices: CHOICES })
        .mockResolvedValueOnce({ choices: [...CHOICES].reverse() }),
    });
    const el = await openAdd(api);
    const pair = d(el, "[data-test=pair-r1]")!;
    await userEvent.click(pair.shadowRoot!.querySelector("button")!);
    await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());
    const numbers = () =>
      [...el.shadowRoot!.querySelectorAll("[data-choice]")]
        .map((button) => button.textContent?.trim())
        .sort();
    const before = numbers();
    expect(before).toContain(REAL_NUMBER);

    if (action === "Back") {
      await clickAndAwaitClose(el, "pair-modal", "pair-cancel");
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(api.releasePairingHold).not.toHaveBeenCalled();
    expect(q(el, "[data-test=add-device-modal]")).not.toBeNull();
    await vi.waitFor(() => expect(pair.getRootNode()).toHaveProperty("activeElement", pair));
    await openPair(el);
    expect(numbers()).toEqual(before);
  });

  it("Back after a match reopens settings under the same hold", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await toSettings(el);

    await clickAndAwaitClose(el, "pair-modal", "pair-cancel");
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
    expect(q(el, "[data-test=add-device-modal]")!.classList.contains("pairing-underlay")).toBe(
      false,
    );
    await openPair(el);

    expect(q(el, "[data-test=pair-name]")).not.toBeNull();
    expect(text(el, "[data-test=pair-match]")).toBe(
      fill("devices.join_match_confirmed", { number: "47" }),
    );
    expect(api.checkDeviceJoinNumber).toHaveBeenCalledTimes(1);
    expect(api.joinChallenge).toHaveBeenCalledTimes(1);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(api.releasePairingHold).not.toHaveBeenCalled();
  });

  it.each(["row", "number"])("confirms Deny from the %s for the exact ask", async (place) => {
    const api = stubApi();
    const el = await openAdd(api);
    if (place === "number") {
      const pair = d(el, "[data-test=pair-r1]")!.shadowRoot!.querySelector("button")!;
      await userEvent.click(pair);
      await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());
    }
    const deny = () =>
      d(el, place === "row" ? "[data-test=join-deny-r1]" : "[data-test=pair-deny]");

    expect(deny()?.textContent?.trim()).toBe(t("printers.join_deny"));
    await userEvent.click(deny()!.shadowRoot!.querySelector("button")!);
    await flush(el);
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
    expect(deny()?.textContent?.trim()).toBe(t("printers.join_deny_confirm"));
    await userEvent.click(deny()!.shadowRoot!.querySelector("button")!);

    await vi.waitFor(() => expect(d(el, "[data-test=waiting-row-r1]")).toBeNull());
    expect(q(el, "[data-test=pair-modal]")).toBeNull();
    if (place === "number") {
      const close = q(el, "[data-test=add-device-close]");
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(close));
    }
    expect(d(el, "[data-test=waiting-row-r2]")).not.toBeNull();
    expect(api.denyJoinRequest).toHaveBeenCalledExactlyOnceWith("r1", {
      createdAt: "2026-09-08T10:02:00.000Z",
    });
  });

  it("can match a number after pressing Deny once", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await openPair(el);
    await userEvent.click(q(el, "[data-test=pair-deny]")!.shadowRoot!.querySelector("button")!);
    expect(text(el, "[data-test=pair-deny]")).toBe(t("printers.join_deny_confirm"));

    const choice = q(el, `[data-choice="${REAL_NUMBER}"]`)!.shadowRoot!.querySelector("button")!;
    expect(choice.disabled).toBe(false);
    await userEvent.click(choice);
    await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  it("Escape keeps both dialogs and the hold while a confirmed Deny is unanswered", async () => {
    let answer!: () => void;
    const pendingDeny = new Promise<void>((resolve) => (answer = resolve));
    const api = stubApi({ denyJoinRequest: vi.fn().mockReturnValue(pendingDeny) });
    const el = await openAdd(api);
    await openPair(el);
    const deny = q(el, "[data-test=pair-deny]")!.shadowRoot!.querySelector("button")!;
    await userEvent.click(deny);
    await userEvent.click(deny);
    await vi.waitFor(() => expect(api.denyJoinRequest).toHaveBeenCalledTimes(1));

    try {
      await userEvent.keyboard("{Escape}");
      await closeReportsDelivered();
      for (const id of ["pair-modal", "add-device-modal"])
        expect(q(el, `[data-test=${id}]`)?.shadowRoot?.querySelector("dialog")?.open).toBe(true);
      expect(api.releasePairingHold).not.toHaveBeenCalled();
    } finally {
      answer();
    }
    await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
  });

  it.each(["row", "number"])(
    "a failed Deny from the %s says why and can be retried",
    async (place) => {
      const api = stubApi({
        denyJoinRequest: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockRejectedValueOnce({ code: "join_request.not_found" }),
      });
      const el = await openAdd(api);
      if (place === "number") await openPair(el);

      const deny = () =>
        d(el, place === "row" ? "[data-test=join-deny-r1]" : "[data-test=pair-deny]")!;
      const actions =
        place === "row" ? "[data-test=add-device-actions]" : "[data-test=pair-actions]";
      expect(deny()?.textContent?.trim()).toBe(t("printers.join_deny"));
      deny().click();
      await flush(el);
      deny().click();
      await vi.waitFor(async () =>
        expect(await bottomOf(el, actions)).toBe(codeMessage("connection.failed")),
      );

      if (place === "number") expect(q(el, "[data-choice]")).not.toBeNull();
      else expect((d(el, "[data-test=pair-r1]") as Button).disabled).toBe(false);

      deny().click();
      await flush(el);
      deny().click();
      await vi.waitFor(() => expect(d(el, "[data-test=waiting-row-r1]")).toBeNull());
      expect(q(el, "[data-test=pair-modal]")).toBeNull();
      expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe("");
    },
  );

  it("closing Add while Pair is open releases the hold without denying the request", async () => {
    const api = stubApi();
    const el = await openAdd(api);
    await openPair(el);

    await clickAndAwaitClose(el, "add-device-modal", "add-device-close");
    await vi.waitFor(() => expect(q(el, "[data-test=add-device-modal]")).toBeNull());
    expect(api.releasePairingHold).toHaveBeenCalledExactlyOnceWith("h1");
    expect(api.denyJoinRequest).not.toHaveBeenCalled();
  });

  // The renewal goes through `background`, which this stub does not have: the controller falls back
  // to the API itself, so `renewPairingHold` below is the one it calls. Only the interval timers are
  // faked, so animation frames stay real.
  it("a lapsed hold shows the notice, and Start again takes a new hold", async () => {
    const api = stubApi({
      renewPairingHold: vi.fn().mockRejectedValue({ code: "device.pairing_hold_lapsed" }),
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const el = await openAdd(api);

      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(q(el, "[data-test=hold-lapsed]")).not.toBeNull());
      await flush(el);
      expect(api.renewPairingHold).toHaveBeenCalledWith("h1");
      expect((d(el, "[data-test=pair-r1]") as Button).disabled).toBe(true);
      expect((d(el, "[data-test=pair-r2]") as Button).disabled).toBe(true);
      expect((d(el, "[data-test=pair-r1]") as Button).variant).toBe("secondary");
      expect((d(el, "[data-test=pair-r2]") as Button).variant).toBe("secondary");

      q(el, "[data-test=hold-restart]")!.click();
      await vi.waitFor(() => expect(api.takePairingHold).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(q(el, "[data-test=hold-lapsed]")).toBeNull());
      await flush(el);
      expect((d(el, "[data-test=pair-r1]") as Button).disabled).toBe(false);
      expect((d(el, "[data-test=pair-r1]") as Button).variant).toBe("secondary");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a tap after the hold lapsed says so and sends nothing", async () => {
    const api = stubApi({
      renewPairingHold: vi.fn().mockRejectedValue({ code: "device.pairing_hold_lapsed" }),
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const el = await openAdd(api);
      await openPair(el);
      await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());

      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(q(el, "[data-test=hold-lapsed]")).not.toBeNull());
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await flush(el);

      expect(api.checkDeviceJoinNumber).not.toHaveBeenCalled();
      expect(await bottomOf(el, "[data-test=pair-actions]")).toBe(
        codeMessage("device.pairing_hold_lapsed"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("a refused take offers Start again", async () => {
    const api = stubApi({
      takePairingHold: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({ holdId: "h2", openUntil: TAKEN_UNTIL }),
    });
    const el = await openAdd(api);

    await vi.waitFor(() => expect(q(el, "[data-test=hold-restart]")).not.toBeNull());
    expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe(
      codeMessage("connection.failed"),
    );
    expect((d(el, "[data-test=pair-r1]") as Button).disabled).toBe(true);

    q(el, "[data-test=hold-restart]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=hold-restart]")).toBeNull());
    await flush(el);
    expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe("");
    expect((d(el, "[data-test=pair-r1]") as Button).disabled).toBe(false);
  });

  it("keeps a refused take's message through a failed re-read and the reads' recovery", async () => {
    const api = Object.assign(
      stubApi({ takePairingHold: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await openAdd(api);
    await vi.waitFor(() => expect(q(el, "[data-test=hold-restart]")).not.toBeNull());

    vi.mocked(api.listDevices).mockRejectedValue({ code: "server.internal" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(devicesTable(el).readError).toBeDefined());
    vi.mocked(api.listDevices).mockResolvedValue(devices);
    api.liveData.refresh();
    await vi.waitFor(() => expect(devicesTable(el).readError).toBeUndefined());
    await flush(el);

    expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe(
      codeMessage("connection.failed"),
    );
  });

  describe("a disabled device that asks again", () => {
    /** The disabled kitchen screen d2 knocking under a new label, beside an ordinary request. */
    const returning: JoinRequestRow = {
      id: "d2",
      kind: "device",
      label: "Tablet",
      createdAt: "2026-09-08T10:04:00.000Z",
      pairingBy: null,
      returning: {
        name: "Revoked pass",
        profileId: "dp3",
        kitchenScreens: [
          {
            kind: "station",
            available: true,
            everyStation: false,
            everyZone: true,
            stations: [{ id: "s1", name: "Kitchen", available: true }],
            zones: null,
            showNonPassStations: true,
          },
        ],
        profileRetired: false,
      },
    };
    const waiting = (row: JoinRequestRow = returning) =>
      stubApi({ joinRequests: vi.fn().mockResolvedValue([pending[0]!, row]) });

    async function toReturnSettings(el: DevicesScreen): Promise<void> {
      await openPair(el, "d2");
      await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
      await flush(el);
    }

    it("is offered as Pair under its old name, with a hint, in English and Spanish", async () => {
      const before = currentLocale();
      try {
        for (const [locale, pair, hint, enabled] of [
          [
            "en",
            "Pair",
            "Deleted device. Add it again to restore its settings.",
            "Revoked pass is paired",
          ],
          [
            "es-ES",
            "Emparejar",
            "Dispositivo eliminado. Añádelo de nuevo para recuperar sus ajustes.",
            "Se ha emparejado Revoked pass",
          ],
        ] as const) {
          setLocale(locale);
          const api = waiting();
          const el = await openAdd(api);

          expect(d(el, "[data-test=waiting-row-d2]")?.textContent?.trim()).toBe("Revoked pass");
          expect(d(el, "[data-test=returning-hint-d2]")?.textContent?.trim()).toBe(hint);
          expect(d(el, "[data-test=pair-d2]")?.textContent?.trim()).toBe(pair);
          expect(d(el, "[data-test=pair-d2]")?.getAttribute("aria-label")).toBe(
            `${pair} Revoked pass`,
          );
          expect((d(el, "[data-test=pair-d2]") as Button).variant).toBe("secondary");
          expect(d(el, "[data-test=waiting-row-r1]")?.textContent?.trim()).toBe("Bar 1");
          expect(d(el, "[data-test=returning-hint-r1]")).toBeNull();
          expect(d(el, "[data-test=pair-r1]")?.textContent?.trim()).toBe(pair);

          await toReturnSettings(el);
          expect(q(el, "[data-test=pair-modal]")!.getAttribute("heading")).toBe(
            `${pair} Revoked pass`,
          );
          expect(text(el, "[data-test=pair-submit]")).toBe(pair);
          vi.mocked(api.acceptDeviceJoinRequest).mockResolvedValue({
            deviceId: "d2",
            name: "Revoked pass",
            formFactor: "kds",
          });
          q(el, "[data-test=pair-submit]")!.click();
          await vi.waitFor(() =>
            expect(q(el, "[data-test=joined-modal]")?.getAttribute("heading")).toBe(enabled),
          );
          cleanupWidgets();
        }
      } finally {
        setLocale(before);
      }
    });

    it("shows the requested name for pairing and preserves the returning device's saved name", async () => {
      const el = await openAdd(waiting());
      const card = d(el, "[data-test=waiting-row-d2]")!.closest("wt-card")!;
      expect(card.textContent).toContain(t("devices.requested_as").replace("{name}", "Tablet"));
      expect(card.textContent).toContain("Revoked pass");
      await openPair(el, "d2");
      expect(text(el, "#pair-prompt")).toBe(
        t("devices.join_match_prompt").replace("{name}", "Tablet"),
      );
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await vi.waitFor(() =>
        expect((q(el, "[data-test=pair-name]") as Field)?.value).toBe("Revoked pass"),
      );
    });

    it("whose profile was deleted says a profile must be chosen, in English and Spanish", async () => {
      const before = currentLocale();
      try {
        for (const [locale, hint] of [
          ["en", "Deleted device. Its profile was deleted: choose one to add it again."],
          [
            "es-ES",
            "Dispositivo eliminado. Su perfil se eliminó: elige uno para añadirlo de nuevo.",
          ],
        ] as const) {
          setLocale(locale);
          const el = await openAdd(
            waiting({ ...returning, returning: { ...returning.returning!, profileRetired: true } }),
          );

          expect(d(el, "[data-test=returning-hint-d2]")?.textContent?.trim()).toBe(hint);
          expect(d(el, "[data-test=returning-hint-r1]")).toBeNull();
          cleanupWidgets();
        }
      } finally {
        setLocale(before);
      }
    });

    it("checks the number, opens filled in from the device, and Add sends it to the device's own id", async () => {
      const api = waiting();
      const el = await openAdd(api);
      await openPair(el, "d2");

      await vi.waitFor(() => expect(q(el, `[data-choice="${REAL_NUMBER}"]`)).not.toBeNull());
      expect(q(el, "[data-test=pair-name]")).toBeNull();
      q(el, `[data-choice="${REAL_NUMBER}"]`)!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=pair-name]")).not.toBeNull());
      await flush(el);

      expect(api.checkDeviceJoinNumber).toHaveBeenCalledExactlyOnceWith("d2", {
        choice: REAL_NUMBER,
        holdId: "h1",
        createdAt: "2026-09-08T10:04:00.000Z",
      });
      expect((q(el, "[data-test=pair-name]") as Field).value).toBe("Revoked pass");
      expect(text(el, "[data-test=pair-returning-hint]")).toBe(t("devices.returning_hint"));
      expect((q(el, 'input[name="profileId"]:checked') as HTMLInputElement)?.value).toBe("dp3");
      expect(q(el, "[data-test=pair-screen]")).toBeNull();
      vi.mocked(api.acceptDeviceJoinRequest).mockResolvedValue({
        deviceId: "d2",
        name: "Revoked pass",
        formFactor: "kds",
      });
      q(el, "[data-test=pair-submit]")!.click();

      await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
      expect(api.acceptDeviceJoinRequest).toHaveBeenCalledExactlyOnceWith("d2", {
        name: "Revoked pass",
        profileId: "dp3",
      });
      expect(q(el, "[data-test=joined-modal]")?.getAttribute("heading")).toBe(
        t("devices.added").replace("{name}", "Revoked pass"),
      );
      expect(api.denyJoinRequest).not.toHaveBeenCalled();
    });

    it("whose profile is gone opens with the profile empty, and Add waits until one is chosen", async () => {
      const api = waiting({
        ...returning,
        returning: {
          name: "Old cash till",
          profileId: "deleted",
          kitchenScreens: [],
          profileRetired: true,
        },
      });
      const el = await openAdd(api);
      await toReturnSettings(el);

      expect((q(el, "[data-test=pair-name]") as Field).value).toBe("Old cash till");
      expect(q(el, 'input[name="profileId"]:checked')).toBeNull();
      q(el, "[data-test=pair-submit]")!.click();
      await flush(el);
      expect(q(el, 'input[name="profileId"]')!.getAttribute("aria-invalid")).toBe("true");
      expect(q(el, "[data-test=pair-profile-error]")).toBeNull();
      expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(true);
      expect(api.acceptDeviceJoinRequest).not.toHaveBeenCalled();

      await choosePairProfile(el, "dp1");
      await el.updateComplete;
      expect((q(el, "[data-test=pair-submit]") as Button).disabled).toBe(false);
      q(el, "[data-test=pair-submit]")!.click();
      await vi.waitFor(() => expect(api.acceptDeviceJoinRequest).toHaveBeenCalledTimes(1));
      expect(api.acceptDeviceJoinRequest).toHaveBeenCalledWith("d2", {
        name: "Old cash till",
        profileId: "dp1",
      });
    });

    it("whose profile the server reports deleted opens with the profile empty, even while this screen's list still holds it", async () => {
      const api = waiting({
        ...returning,
        returning: { ...returning.returning!, profileRetired: true },
      });
      const el = await openAdd(api);
      await toReturnSettings(el);

      expect(q(el, 'input[name="profileId"][value="dp3"]')).not.toBeNull();
      expect(q(el, 'input[name="profileId"]:checked')).toBeNull();
    });

    describe("while its Add dialog is open", () => {
      const live = () => Object.assign(waiting(), { liveData: new LiveData() });
      const asks = (...rows: JoinRequestRow[]) => [pending[0]!, ...rows];

      it.each(["number", "settings"] as const)(
        "a new ask from the device closes the dialog at the %s step without discarding the new ask",
        async (step) => {
          const api = live();
          const el = await openAdd(api);
          if (step === "number") {
            await openPair(el, "d2");
            await vi.waitFor(() => expect(q(el, "[data-choice]")).not.toBeNull());
          } else await toReturnSettings(el);

          vi.mocked(api.joinRequests).mockResolvedValue(
            asks({ ...returning, createdAt: "2026-09-08T10:06:00.000Z" }),
          );
          api.liveData.refresh();

          await vi.waitFor(() => expect(q(el, "[data-test=pair-modal]")).toBeNull());
          await flush(el);
          expect(api.denyJoinRequest).not.toHaveBeenCalled();
          expect(text(el, "[data-test=asked-again]")).toBe(
            t("devices.asked_again").replace("{name}", "Revoked pass"),
          );
          expect(q(el, "[data-test=asked-again]")!.getAttribute("role")).toBe("status");
          expect(d(el, "[data-test=pair-d2]")?.textContent?.trim()).toBe(t("devices.pair"));
        },
      );

      it("names a device holding a replacement pattern as written in its Pair title and when it asks again", async () => {
        const renamed: JoinRequestRow = {
          ...returning,
          returning: { ...returning.returning!, name: "Pass $&" },
        };
        const api = Object.assign(waiting(renamed), { liveData: new LiveData() });
        const el = await openAdd(api);
        await openPair(el, "d2");
        expect(q(el, "[data-test=pair-modal]")!.getAttribute("heading")).toBe(
          t("devices.pair_title").split("{name}").join("Pass $&"),
        );

        vi.mocked(api.joinRequests).mockResolvedValue(
          asks({ ...renamed, createdAt: "2026-09-08T10:06:00.000Z" }),
        );
        api.liveData.refresh();
        await vi.waitFor(() =>
          expect(text(el, "[data-test=asked-again]")).toBe(
            t("devices.asked_again").split("{name}").join("Pass $&"),
          ),
        );
      });

      it("a Deny answer cannot remove a newer request from the same device", async () => {
        let finish!: (error: unknown) => void;
        const api = live();
        vi.mocked(api.denyJoinRequest).mockReturnValue(
          new Promise((_resolve, reject) => {
            finish = reject;
          }),
        );
        const el = await openAdd(api);
        const deny = () => d(el, "[data-test=join-deny-d2]") as Button;
        deny().click();
        await flush(el);
        deny().click();
        await vi.waitFor(() => expect(deny().disabled).toBe(true));
        expect((d(el, "[data-test=pair-d2]") as Button).disabled).toBe(true);

        vi.mocked(api.joinRequests).mockResolvedValue(
          asks({ ...returning, createdAt: "2026-09-08T10:06:00.000Z" }),
        );
        api.liveData.refresh();
        await vi.waitFor(() => expect(api.joinRequests).toHaveBeenCalledTimes(2));
        await flush(el);
        finish({ code: "join_request.not_found" });
        await vi.waitFor(() => expect(deny()?.disabled).toBe(false));
        expect(d(el, "[data-test=waiting-row-d2]")?.textContent?.trim()).toBe("Revoked pass");
      });

      it("an unchanged ask keeps the dialog open, and Back keeps the request", async () => {
        const api = live();
        const el = await openAdd(api);
        await toReturnSettings(el);

        vi.mocked(api.joinRequests).mockResolvedValue(asks({ ...returning }));
        api.liveData.refresh();
        await vi.waitFor(() => expect(api.joinRequests).toHaveBeenCalledTimes(2));
        await flush(el);
        expect(q(el, "[data-test=pair-modal]")).not.toBeNull();
        expect(q(el, "[data-test=asked-again]")).toBeNull();

        await clickAndAwaitClose(el, "pair-modal", "pair-cancel");
        expect(api.denyJoinRequest).not.toHaveBeenCalled();
        expect(d(el, "[data-test=pair-d2]")).not.toBeNull();
      });

      it("an ask that left the list keeps the dialog open, and Back says nothing", async () => {
        const api = live();
        const el = await openAdd(api);
        await toReturnSettings(el);

        vi.mocked(api.joinRequests).mockResolvedValue(asks());
        api.liveData.refresh();
        await vi.waitFor(() => expect(d(el, "[data-test=pair-d2]")).toBeNull());
        await flush(el);
        expect(q(el, "[data-test=pair-modal]")).not.toBeNull();

        await clickAndAwaitClose(el, "pair-modal", "pair-cancel");
        expect(api.denyJoinRequest).not.toHaveBeenCalled();
        await flush(el);
        expect(await bottomOf(el, "[data-test=add-device-actions]")).toBe("");
        expect(q(el, "[data-test=asked-again]")).toBeNull();
      });

      it("says the device asked again in English and Spanish", async () => {
        const before = currentLocale();
        try {
          for (const [locale, said] of [
            ["en", "Revoked pass asked again with new numbers."],
            ["es-ES", "Revoked pass ha vuelto a solicitar el alta con números nuevos."],
          ] as const) {
            setLocale(locale);
            const api = live();
            const el = await openAdd(api);
            await openPair(el, "d2");
            vi.mocked(api.joinRequests).mockResolvedValue(
              asks({ ...returning, createdAt: "2026-09-08T10:06:00.000Z" }),
            );
            api.liveData.refresh();
            await vi.waitFor(() => expect(text(el, "[data-test=asked-again]")).toBe(said));
            cleanupWidgets();
          }
        } finally {
          setLocale(before);
        }
      });
    });

    it("already claimed by this login opens straight at its filled-in settings", async () => {
      const api = waiting({ ...returning, pairingBy: { name: "Me", mine: true } });
      const el = await openAdd(api);
      await openPair(el, "d2");

      expect(api.joinChallenge).not.toHaveBeenCalled();
      expect((q(el, "[data-test=pair-name]") as Field).value).toBe("Revoked pass");
      expect((q(el, 'input[name="profileId"]:checked') as HTMLInputElement)?.value).toBe("dp3");
    });
  });
});

class DeleteLeaveFixture extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("devices-delete-leave-fixture", DeleteLeaveFixture);

describe("Delete", () => {
  type Dialog = HTMLElementTagNameMap["wt-delete-dialog"];
  type Deferred<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
  };
  function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  const coded = (code: string) => Object.assign(new Error(code), { code });
  const impactOf = (id: string, name: string, extra: Partial<DeleteImpact> = {}): DeleteImpact => ({
    target: { id, name },
    refusals: [],
    ends: [],
    removes: [],
    ...extra,
  });
  const kitchenImpact = impactOf("d1", "Grill display", {
    ends: [
      { key: "sessions", count: 2, targets: [] },
      { key: "held_printers", count: 1, targets: [{ id: "pr1", name: "Handheld" }] },
    ],
    removes: [],
  });
  const refusedImpact: DeleteImpact = {
    ...kitchenImpact,
    refusals: [
      {
        code: "device.payment_in_progress",
        params: {},
        targets: [
          { id: "o1", name: "Table 4" },
          { id: "o2", name: "Table 7" },
        ],
      },
    ],
  };

  const dialogOf = (el: DevicesScreen) =>
    el.shadowRoot!.querySelector<Dialog>("wt-delete-dialog[data-test=delete-device-dialog]");
  const confirmOf = (el: DevicesScreen) =>
    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!;
  /** The confirm button's look and whether its native button can be pressed. */
  const confirmState = (el: DevicesScreen) => ({
    variant: confirmOf(el).getAttribute("variant"),
    disabled: confirmOf(el).shadowRoot!.querySelector("button")!.disabled,
  });
  const quiet = { variant: "secondary", disabled: true };
  const red = { variant: "danger", disabled: false };
  const linesOf = (el: DevicesScreen) =>
    [...dialogOf(el)!.shadowRoot!.querySelectorAll("li")].map((li) => li.textContent!.trim());
  /** The dialog's groups and closing sentence, in the order they are drawn. */
  const orderOf = (el: DevicesScreen) =>
    [...dialogOf(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-group], [data-note]")].map(
      (node) => node.dataset.group ?? "note",
    );
  const pageError = (el: DevicesScreen) =>
    devicesTable(el).querySelector<HTMLElementTagNameMap["wt-banner"]>("wt-banner")?.message ||
    q(el, "[data-first-read-failed]")?.textContent?.trim();
  const rowOf = (el: DevicesScreen, id: string) =>
    devicesTable(el).shadowRoot!.querySelector(`tr[data-row-key="${id}"]`);

  async function mounted(overrides: Partial<DashboardApi> = {}) {
    const api = stubApi({
      getDeviceDeleteImpact: vi.fn(async (id: string) =>
        id === "d1" ? kitchenImpact : impactOf(id, devices.find((d) => d.id === id)!.label),
      ),
      deleteDevice: vi.fn(async (id: string) => impactOf(id, "")),
      ...overrides,
    });
    const { el } = await mountWidget<DevicesScreen>("dashboard-devices-screen", { api });
    await flush(el);
    return { api, el };
  }

  async function openDelete(el: DevicesScreen, id: string): Promise<void> {
    dq(el.shadowRoot!, `[data-test="delete-device-${id}"]`)!.click();
    await flush(el);
  }

  async function cancelDelete(el: DevicesScreen): Promise<void> {
    const closed = dialogClosed(dialogOf(el)!);
    dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
    await closed;
    await flush(el);
  }

  function focused(): Element | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  }

  it("Delete opens the dialog, quiet and disabled while it loads, then red with the device named and its impact listed in order", async () => {
    const read = deferred<DeleteImpact>();
    const { api, el } = await mounted({ getDeviceDeleteImpact: vi.fn(() => read.promise) });
    await openDelete(el, "d1");

    expect(api.getDeviceDeleteImpact).toHaveBeenCalledExactlyOnceWith("d1");
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.loading).toBe(true);
    expect(confirmState(el)).toEqual(quiet);
    expect(api.deleteDevice).not.toHaveBeenCalled();
    const heading = () =>
      (dialogOf(el)!.shadowRoot!.querySelector("wt-modal") as unknown as { heading: string })
        .heading;
    expect(heading()).toBe("¿Eliminar Grill display?");

    read.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.loading).toBe(false);
    expect(confirmState(el)).toEqual(red);
    expect(heading()).toBe("¿Eliminar Grill display?");
    expect(dialogOf(el)!.shadowRoot!.querySelector("[data-target]")).toBeNull();
    expect(orderOf(el)).toEqual(["ends", "note"]);
    expect(linesOf(el)).toEqual(["Cierra la sesión de 2 personas", "Deja de llevar Handheld"]);
  });

  it("a refusal lists the orders and keeps Delete disabled", async () => {
    const { api, el } = await mounted({
      getDeviceDeleteImpact: vi.fn().mockResolvedValue(refusedImpact),
    });
    await openDelete(el, "d1");
    expect(orderOf(el)).toEqual(["refusals", "ends", "note"]);
    expect(linesOf(el)[0]).toBe("Pago en curso: Table 4, Table 7");
    expect(confirmState(el)).toEqual(quiet);
    confirmOf(el).click();
    await flush(el);
    expect(api.deleteDevice).not.toHaveBeenCalled();
  });

  it("a double press sends one DELETE; success closes the dialog, drops the row and reads the list again", async () => {
    const sent = deferred<DeleteImpact>();
    const { api, el } = await mounted({ deleteDevice: vi.fn(() => sent.promise) });
    await openDelete(el, "d1");
    vi.mocked(api.listDevices).mockResolvedValue([devices[1]!]);
    const reads = vi.mocked(api.listDevices).mock.calls.length;
    confirmOf(el).click();
    confirmOf(el).click();
    await flush(el);
    confirmOf(el).click();
    expect(api.deleteDevice).toHaveBeenCalledExactlyOnceWith("d1");

    sent.resolve(kitchenImpact);
    await flush(el);
    await flush(el);
    expect(dialogOf(el)!.open).toBe(false);
    expect(rowOf(el, "d1")).toBeNull();
    expect(api.listDevices).toHaveBeenCalledTimes(reads + 1);
    expect(pageError(el)).toBeUndefined();
    // What opened the dialog went with the row, so focus lands on Add a device.
    await expect
      .poll(focused)
      .toBe(q(el, "[data-test=open-add-device]")!.shadowRoot!.querySelector("button"));
  });

  it("a refresh that fails after the delete shows the failed read, not a refused delete", async () => {
    const { api, el } = await mounted();
    await openDelete(el, "d1");
    vi.mocked(api.listDevices).mockRejectedValue(coded("connection.failed"));
    confirmOf(el).click();
    await flush(el);
    await flush(el);
    expect(dialogOf(el)!.open).toBe(false);
    expect(rowOf(el, "d1")).toBeNull();
    expect(devicesTable(el).readError?.unreachable).toBe(true);
    expect(api.deleteDevice).toHaveBeenCalledTimes(1);
  });

  it("a refused delete keeps the dialog with the reason and Delete pressable", async () => {
    const deleteDevice = vi
      .fn()
      .mockRejectedValueOnce(coded("connection.failed"))
      .mockResolvedValueOnce(kitchenImpact);
    const { el } = await mounted({ deleteDevice });
    await openDelete(el, "d1");
    confirmOf(el).click();
    await flush(el);

    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("connection.failed"));
    expect(dialogOf(el)!.submitting).toBe(false);
    expect(confirmState(el)).toEqual(red);
    expect(rowOf(el, "d1")).not.toBeNull();
    confirmOf(el).click();
    await flush(el);
    expect(deleteDevice).toHaveBeenCalledTimes(2);
    expect(dialogOf(el)!.open).toBe(false);
  });

  it("a failed read offers Try again, and a later good read clears only the read's message", async () => {
    const liveData = new LiveData();
    const getDeviceDeleteImpact = vi
      .fn()
      .mockRejectedValueOnce(coded("connection.failed"))
      .mockResolvedValue(kitchenImpact);
    const { el } = await mounted({
      liveData,
      getDeviceDeleteImpact,
      deleteDevice: vi.fn().mockRejectedValue(coded("server.unavailable")),
    } as Partial<DashboardApi>);
    await openDelete(el, "d1");
    expect(dialogOf(el)!.readError).toBe("No se puede conectar con el servidor.");
    expect(confirmState(el)).toEqual(quiet);

    const retry = dialogOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(retry.textContent!.trim()).toBe(t("devices.delete_retry"));
    retry.click();
    await flush(el);
    expect(getDeviceDeleteImpact).toHaveBeenCalledTimes(2);
    expect(dialogOf(el)!.readError).toBe("");
    expect(confirmState(el)).toEqual(red);

    confirmOf(el).click();
    await flush(el);
    expect(dialogOf(el)!.actionError).toBe(codeMessage("server.unavailable"));

    getDeviceDeleteImpact.mockRejectedValueOnce(coded("connection.failed"));
    liveData.invalidate([{ type: "payments", id: "x1" }]);
    await vi.waitFor(() =>
      expect(dialogOf(el)!.readError).toBe("No se puede conectar con el servidor."),
    );
    expect(dialogOf(el)!.actionError).toBe(codeMessage("server.unavailable"));

    liveData.invalidate([{ type: "payments", id: "x1" }]);
    await vi.waitFor(() => expect(dialogOf(el)!.readError).toBe(""));
    expect(dialogOf(el)!.actionError).toBe(codeMessage("server.unavailable"));
  });

  it("an answer for an earlier opening is never applied to the next one", async () => {
    const reads = new Map<string, Deferred<DeleteImpact>>();
    const { api, el } = await mounted({
      getDeviceDeleteImpact: vi.fn((id: string) => {
        const read = deferred<DeleteImpact>();
        reads.set(id, read);
        return read.promise;
      }),
    });
    await openDelete(el, "d1");
    await cancelDelete(el);
    await openDelete(el, "d2");
    expect(dialogOf(el)!.loading).toBe(true);

    reads.get("d1")!.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)!.impact).toBeNull();
    expect(dialogOf(el)!.loading).toBe(true);
    expect(confirmState(el)).toEqual(quiet);

    reads.get("d2")!.resolve(impactOf("d2", "Revoked pass"));
    await flush(el);
    expect(dialogOf(el)!.impact?.target.id).toBe("d2");
    confirmOf(el).click();
    await flush(el);
    expect(api.deleteDevice).toHaveBeenCalledExactlyOnceWith("d2");
  });

  it("a failed read for an earlier opening leaves the next one alone", async () => {
    const first = deferred<DeleteImpact>();
    const { el } = await mounted({
      getDeviceDeleteImpact: vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(impactOf("d2", "Revoked pass")),
    });
    await openDelete(el, "d1");
    await cancelDelete(el);
    await openDelete(el, "d2");
    first.reject(coded("device.not_found"));
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.readError).toBe("");
    expect(pageError(el)).toBeUndefined();
    expect(rowOf(el, "d1")).not.toBeNull();
    expect(confirmState(el)).toEqual(red);
  });

  it("device.not_found from the read or the delete closes the dialog and says the device no longer exists", async () => {
    for (const from of ["read", "delete"] as const) {
      const { api, el } = await mounted(
        from === "read"
          ? { getDeviceDeleteImpact: vi.fn().mockRejectedValue(coded("device.not_found")) }
          : { deleteDevice: vi.fn().mockRejectedValue(coded("device.not_found")) },
      );
      vi.mocked(api.listDevices).mockResolvedValue([devices[1]!]);
      await openDelete(el, "d1");
      if (from === "delete") {
        confirmOf(el).click();
        await flush(el);
        await flush(el);
      }
      expect(dialogOf(el)!.open, from).toBe(false);
      expect(pageError(el), from).toBe(codeMessage("device.not_found"));
      expect(rowOf(el, "d1"), from).toBeNull();
      expect(api.deleteDevice).toHaveBeenCalledTimes(from === "read" ? 0 : 1);
      cleanupWidgets();
    }
  });

  it("floats a stale row refusal below the table toolbar until the next search", async () => {
    const { api, el } = await mounted({
      getDeviceDeleteImpact: vi.fn().mockRejectedValue(coded("device.not_found")),
    });
    vi.mocked(api.listDevices).mockResolvedValue([devices[1]!]);
    await openDelete(el, "d1");

    const table = devicesTable(el);
    const panel = () =>
      table.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
    expect(panel()?.message).toBe(codeMessage("device.not_found"));
    const toolbar = table.shadowRoot!.querySelector('[part="toolbar"]')!;
    const boundary = panel()!.parentElement!;
    expect(boundary.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      toolbar.getBoundingClientRect().bottom,
    );
    const heading = table.shadowRoot!.querySelector("thead")!;
    expect(panel()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading.getBoundingClientRect().bottom - 0.5,
    );

    let search: unknown;
    table.addEventListener("wt-search-change", (event) => {
      search = (event as CustomEvent).detail;
    });
    await userEvent.fill(
      page.elementLocator(tableSearchInput(table.shadowRoot!)),
      "Another device",
    );
    await flush(el);
    expect(panel()).toBeNull();
    expect(search).toEqual({ value: "Another device" });
  });

  it("a device deleted in another tab closes its open edit without asking about drafts", async () => {
    const liveData = new LiveData();
    const { el: app } = await mountWidget<DeleteLeaveFixture>("devices-delete-leave-fixture", {});
    const api = stubApi({
      liveData,
      getDeviceDeleteImpact: vi.fn().mockResolvedValue(impactOf("d2", "Revoked pass")),
      deleteDevice: vi.fn(),
    } as Partial<DashboardApi>);
    const el = document.createElement("dashboard-devices-screen");
    el.api = api;
    el.panels = PANELS;
    app.append(el);
    await flush(el);

    // An Edit with a change not saved.
    dq(el.shadowRoot!, "[data-test=edit-device-d1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=edit-name]")).not.toBeNull());
    const field = q(el, "[data-test=edit-name]") as HTMLElementTagNameMap["wt-input"];
    await field.updateComplete;
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), "Otra");
    await flush(el);
    expect(app.leave.coordinator.isDirty()).toBe(true);

    vi.mocked(api.listDevices).mockResolvedValue([devices[1]!]);
    liveData.invalidate([{ type: "devices", id: "d1" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-device-modal]")).toBeNull());
    expect(app.leave.coordinator.isDirty()).toBe(false);
    expect(pageError(el)).toBe(codeMessage("device.not_found"));
    expect(rowOf(el, "d1")).toBeNull();
    expect(api.deleteDevice).not.toHaveBeenCalled();
  });

  it("a confirmation naming another device than the dialog's sends nothing", async () => {
    const { api, el } = await mounted();
    await openDelete(el, "d1");
    dialogOf(el)!.dispatchEvent(
      new CustomEvent("wt-delete-confirm", {
        detail: { id: "d2" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.deleteDevice).not.toHaveBeenCalled();
    expect(dialogOf(el)!.submitting).toBe(false);
  });

  it("a delete still out when its dialog was torn down does not touch the next device's dialog", async () => {
    const liveData = new LiveData();
    const sent = deferred<DeleteImpact>();
    const { api, el } = await mounted({
      liveData,
      deleteDevice: vi
        .fn()
        .mockReturnValueOnce(sent.promise)
        .mockResolvedValue(impactOf("d2", "Revoked pass")),
    } as Partial<DashboardApi>);
    await openDelete(el, "d1");
    confirmOf(el).click();
    await flush(el);
    vi.mocked(api.listDevices).mockResolvedValue([devices[1]!]);
    liveData.invalidate([{ type: "devices", id: "d1" }]);
    await vi.waitFor(() => expect(dialogOf(el)?.open ?? false).toBe(false));
    await flush(el);
    expect(pageError(el)).toBeUndefined();

    await openDelete(el, "d2");
    sent.reject(coded("connection.failed"));
    await flush(el);
    expect(dialogOf(el)!.impact?.target.id).toBe("d2");
    expect(dialogOf(el)!.actionError).toBe("");
    expect(dialogOf(el)!.submitting).toBe(false);
    confirmOf(el).click();
    await flush(el);
    expect(api.deleteDevice).toHaveBeenLastCalledWith("d2");
  });

  it("a live read answering not-found while the delete is out leaves the answer to the delete", async () => {
    const liveData = new LiveData();
    const sent = deferred<DeleteImpact>();
    const getDeviceDeleteImpact = vi.fn().mockResolvedValue(kitchenImpact);
    const { el } = await mounted({
      liveData,
      getDeviceDeleteImpact,
      deleteDevice: vi.fn(() => sent.promise),
    } as Partial<DashboardApi>);
    await openDelete(el, "d1");
    confirmOf(el).click();
    await flush(el);
    getDeviceDeleteImpact.mockRejectedValue(coded("device.not_found"));
    liveData.invalidate([{ type: "payments", id: "pay9" }]);
    await vi.waitFor(() => expect(getDeviceDeleteImpact).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(dialogOf(el)!.open).toBe(true);
    expect(dialogOf(el)!.submitting).toBe(true);

    sent.resolve(kitchenImpact);
    await flush(el);
    expect(dialogOf(el)?.open ?? false).toBe(false);
    expect(pageError(el)).toBeUndefined();
  });

  it("a device deleted in another tab closes the delete dialog open on it and says so", async () => {
    const liveData = new LiveData();
    const { api, el } = await mounted({ liveData, deleteDevice: vi.fn() } as Partial<DashboardApi>);
    await openDelete(el, "d2");
    expect(dialogOf(el)!.open).toBe(true);
    expect(pageError(el)).toBeUndefined();
    vi.mocked(api.listDevices).mockResolvedValue([devices[0]!]);
    liveData.invalidate([{ type: "devices", id: "d2" }]);
    await vi.waitFor(() => expect(dialogOf(el)!.open).toBe(false));
    expect(pageError(el)).toBe(codeMessage("device.not_found"));
    expect(rowOf(el, "d2")).toBeNull();
    expect(api.deleteDevice).not.toHaveBeenCalled();
  });

  it("words the menu and the dialog in English and Spanish", async () => {
    const before = currentLocale();
    try {
      for (const [locale, del, heading, ends, kept, cancel] of [
        [
          "en",
          "Delete",
          "Delete Grill display?",
          "Work that ends",
          "History and device settings are kept. To use this device again, add it through Add a device. Ended sign-ins stay ended.",
          "Cancel",
        ],
        [
          "es-ES",
          "Eliminar",
          "¿Eliminar Grill display?",
          "Trabajo que finaliza",
          "Se conservan el historial y los ajustes del dispositivo. Para volver a usarlo, añádelo desde Añadir un dispositivo. Las sesiones cerradas no se recuperan.",
          "Cancelar",
        ],
      ] as const) {
        setLocale(locale);
        const { el } = await mounted();
        expect(deepText(el, "[data-test=delete-device-d1]")).toBe(`${del}…`);
        expect(deepText(el, "[data-test=delete-device-d2]")).toBe(`${del}…`);
        await openDelete(el, "d1");
        const root = dialogOf(el)!.shadowRoot!;
        expect((root.querySelector("wt-modal") as unknown as { heading: string }).heading).toBe(
          heading,
        );
        expect(root.querySelector('[data-group="ends"] h3')!.textContent!.trim()).toBe(ends);
        expect(root.querySelector("[data-note]")!.textContent!.trim()).toBe(kept);
        expect(root.querySelector("[data-test=delete-cancel]")!.textContent!.trim()).toBe(cancel);
        expect(confirmOf(el).textContent!.trim()).toBe(del);
        cleanupWidgets();
      }
    } finally {
      setLocale(before);
    }
  });

  it("a render of the screen hands the closed dialog the same words, so it does not redraw", async () => {
    const { el } = await mounted();
    const copy = dialogOf(el)!.copy;
    expect(copy).toBeDefined();

    el.requestUpdate();
    await flush(el);

    expect(dialogOf(el)!.copy).toBe(copy);
  });

  it("a language switch while the dialog is open redraws it in the new language", async () => {
    const before = currentLocale();
    try {
      setLocale("es-ES");
      const { el } = await mounted();
      await openDelete(el, "d1");
      expect(linesOf(el)[0]).toBe("Cierra la sesión de 2 personas");

      setLocale("en");
      el.requestUpdate();
      await flush(el);

      expect(linesOf(el)[0]).toBe("Signs out 2 people");
    } finally {
      setLocale(before);
    }
  });
});
