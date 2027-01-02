import { deviceZonesFixture } from "./device-zones.js";
import { vi, expect } from "vitest";
import type { TillApp } from "../src/till-app.js";
import "../src/till-app.js";
import { TillApi } from "../src/api/client.js";
import { mountWidget } from "../src/widgets/test-helpers.js";
import { NFC_EQUIPMENT } from "./equipment-nfc.js";
import { passBoard } from "./pass-board-fixtures.js";

export function emit(source: Element, name: string, detail?: unknown): void {
  source.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}

/** The till read `mountEquipmentApp` answers unless a test overrides it. */
export const till = {
  locale: "en-GB",
  invoiceLocale: "en-GB",
  venueName: "Terrace restaurant",
  nif: "B12345678",
  orderFlow: "prepay",
  courses: [],
  cardProvider: "none",
  tipsEnabled: false,
  tipRates: ["5", "10", "15"],
  inactivityTimeoutSeconds: null,
  nodeId: "n1",
  servers: [],
  capabilities: [
    "show-schedule",
    "show-station",
    "show-expo",
    "take-orders",
    "print-receipt",
    "integrated-card-payment",
  ],
  formFactor: "pos",
};

export async function mountEquipmentApp(
  overrides: Record<string, unknown> = {},
  theme?: "light" | "dark",
  smallScreen = false,
) {
  const requests: { url: string; init: RequestInit }[] = [];
  const client = new TillApi("", async (url, init) => {
    requests.push({ url: String(url), init: init! });
    return new Response(JSON.stringify(NFC_EQUIPMENT));
  });
  const api = {
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "en-GB", label: "English" },
        { code: "es-ES", label: "Spanish" },
      ],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
    }),
    getTill: vi.fn().mockResolvedValue(till),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "nfc-till",
      name: "Terrace handheld",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["terrace"])),
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      context: {
        zoneId: "terrace",
        departmentId: "restaurant",
        departmentName: "Restaurant",
        serviceMode: "prepay",
      },
      offers: [],
      menus: [],
      defaultMenuId: null,
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
    }),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    getDevicePassBoard: vi.fn().mockResolvedValue({
      board: passBoard(),
      stations: [],
      zones: null,
      display: { showNonPassStations: true },
    }),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    getDeviceEquipment: vi.fn().mockResolvedValue(NFC_EQUIPMENT),
    setDeviceEquipment: client.setDeviceEquipment.bind(client),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TillApi;
  const mounted = await mountWidget<TillApp>("till-app", { api, smallScreen }, theme);
  await vi.waitFor(() =>
    expect(mounted.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
  );
  return { ...mounted, api, requests };
}

export async function mountEquipmentAppAsKitchen(
  getDeviceEquipment: TillApi["getDeviceEquipment"],
) {
  const api = {
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "en", languages: ["en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [{ code: "en-GB", label: "English" }],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
    }),
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [], formFactor: "kds" }),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "kd-1",
      name: "Kitchen screen",
      formFactor: "kds",
      kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
    }),
    getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
    listStaff: vi.fn().mockResolvedValue([]),
    getDeviceEquipment,
  } as unknown as TillApi & { getDeviceStationScreen: ReturnType<typeof vi.fn> };
  const mounted = await mountWidget<TillApp>("till-app", { api });
  return { ...mounted, api };
}

export async function signIn(el: TillApp, locale = "en-GB"): Promise<void> {
  emit(el.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
    personId: "ana",
    displayName: "Ana",
    permissions: ["payment.take"],
    locale,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
  await el.updateComplete;
}

export async function openEquipment(el: TillApp): Promise<void> {
  emit(el.shadowRoot!.querySelector("till-shell")!, "open-equipment");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-equipment-dialog")).not.toBeNull(),
  );
  await el.updateComplete;
}
