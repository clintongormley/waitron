import { expect, it, vi } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { DashboardApi } from "./api/client.js";
import { deviceProfileSettingSearchDestinations } from "./device-profile-setting-search.js";
import { deviceProfile, deviceResponses } from "./testing/device-settings-fixture.js";
import { officePrinter, receiptPrinter } from "./testing/printer-settings-fixture.js";
it("resolves offered profile settings passively", async () => {
  const profiles = [
    { ...deviceProfile, id: "p/+", name: "Counter", capabilities: ["show-expo"] },
    { ...deviceProfile, id: "kds", name: "Kitchen", formFactor: "kds" as const },
    { ...deviceProfile, id: "monitor", name: "Monitor", formFactor: "kds" as const },
  ];
  const answers = deviceResponses({
    profiles,
    kitchen: [
      { profileId: "p/+", screens: { pass: { stationIds: null, zoneIds: null } } },
      { profileId: "kds", screens: { station: { stationIds: null, zoneIds: null } } },
      { profileId: "monitor", screens: { pass_monitor: { stationIds: null, zoneIds: null } } },
    ],
  });
  answers["/management-api/page-printers"] = [{ id: "a4", name: "Office", active: true }];
  answers["/management-api/payments/device-profiles/p/+/readers"] = {
    readerIds: ["missing"],
    defaultReaderId: null,
  };
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async (path) => new Response(JSON.stringify(answers[path] ?? [])),
  );
  const api = new DashboardApi("", fetchImpl);
  for (const method of [
    "listDeviceProfiles",
    "listProfileKitchenScreens",
    "listPrinters",
    "listPagePrinters",
    "listReaders",
    "getProfileReaders",
  ] as const)
    vi.spyOn(api, method).mockRejectedValue(new Error("foreground read"));
  const entries = deviceProfileSettingSearchDestinations(api);
  expect(entries).toHaveLength(new Set(entries.map((e) => `${e.locationKey}:${e.labelKey}`)).size);
  const entry = (key: string, tab: string) =>
    entries.find((e) => e.id === `dashboard:device-profile:${key}:${tab}`)!;
  const resolve = (key: string, tab: string) =>
    entry(key, tab).resolve({ request: createRequest({ fetchImpl }) });
  expect(entry("inactivityTimeout", "general")).toMatchObject({
    labelKey: "device_profiles.inactivity_timeout_label",
    locationKey: "device_profiles.tab.general",
    screen: "device-profiles",
  });
  expect(await resolve("inactivityTimeout", "general")).toEqual([
    { id: "p/+", label: "Counter", path: "/device-profiles/profile/p%2F%2B/view/general" },
  ]);
  expect((await resolve("admittedStaffRoleIds", "who")).map((r) => r.id)).toEqual(["p/+"]);
  expect(await resolve("startingZoneId", "where")).toEqual([]);
  profiles[0] = { ...profiles[0]!, departmentId: "d1", startingZoneId: "z1" };
  expect((await resolve("startingZoneId", "where")).map((r) => r.id)).toEqual(["p/+"]);
  const move = entry("capability.take-orders", "kitchen");
  expect(move?.labelKey).toBe("device_profiles.kitchen_action.move");
  expect(await resolve("capability.take-orders", "kitchen")).toEqual([
    { id: "kds", label: "Kitchen", path: "/device-profiles/profile/kds/view/kitchen" },
  ]);
  expect((await resolve("stationScreenStations", "kitchen")).map((r) => r.id)).toEqual([
    "kds",
    "monitor",
  ]);
  expect((await resolve("passScreenZones", "capabilities")).map((r) => r.id)).toEqual(["p/+"]);
  expect((await resolve("passScreenZones", "kitchen")).map((r) => r.id)).toEqual(["monitor"]);
  expect((await resolve("invoicePrinterIds", "equipment")).map((r) => r.id)).toEqual(["p/+"]);
  for (const key of [
    "receiptPrinterDefaultId",
    "paymentSlipPrinterDefaultId",
    "cashDrawerPrinterDefaultId",
    "invoicePrinterDefaultId",
  ]) {
    expect(await resolve(key, "equipment"), key).toEqual([
      { id: "p/+", label: "Counter", path: "/device-profiles/profile/p%2F%2B/view/equipment" },
    ]);
  }
  answers["/management-api/page-printers"] = [];
  expect(await resolve("invoicePrinterIds", "equipment")).toEqual([]);
  expect(
    fetchImpl.mock.calls.filter(([path]) => path === "/management-api/payments/readers"),
  ).toHaveLength(0);
  expect((await resolve("defaultReaderId", "equipment")).map((r) => r.id)).toEqual(["p/+"]);
  const fallback = fetchImpl.mock.calls.filter(
    ([path]) => path.includes("/readers") && path.includes("device-profiles"),
  );
  expect(fallback.map(([path]) => path)).toEqual([
    "/management-api/payments/device-profiles/p/+/readers",
  ]);
  answers["/management-api/payments/readers"] = [{ id: "r1", active: true }];
  await resolve("defaultReaderId", "equipment");
  expect(
    fetchImpl.mock.calls.filter(
      ([path]) => path.includes("device-profiles/") && path.endsWith("/readers"),
    ),
  ).toHaveLength(1);
  expect(
    fetchImpl.mock.calls.every(
      ([, init]) => new Headers(init.headers).get("x-waitron-live") === "1",
    ),
  ).toBe(true);
  vi.restoreAllMocks();
});

it("finds equipment settings for assigned out-of-service printers", async () => {
  const id = receiptPrinter.id;
  const profiles = [
    { ...deviceProfile, id: "no-printer", name: "No printer" },
    { ...deviceProfile, id: "receipts", name: "Receipts", receiptPrinterIds: [id] },
    { ...deviceProfile, id: "slips", name: "Slips", paymentSlipPrinterIds: [id] },
    { ...deviceProfile, id: "drawer", name: "Cash drawer", cashDrawerPrinterIds: [id] },
    { ...deviceProfile, id: "thermal", name: "Thermal invoices", invoicePrinterIds: [id] },
    {
      ...deviceProfile,
      id: "office",
      name: "Office invoices",
      invoicePrinterIds: [officePrinter.id],
    },
  ];
  const answers = deviceResponses({ profiles });
  answers["/management-api/printers"] = [{ ...receiptPrinter, active: false }];
  answers["/management-api/page-printers"] = [{ ...officePrinter, active: false }];
  const fetchImpl = async (path: string) => Response.json(answers[path] ?? []);
  const api = new DashboardApi("", fetchImpl);
  const invoices = deviceProfileSettingSearchDestinations(api).find(
    (entry) => entry.id === "dashboard:device-profile:invoicePrinterIds:equipment",
  )!;
  const rows = await invoices.resolve({ request: createRequest({ fetchImpl }) });
  expect(rows.map((row) => row.id)).toEqual(["receipts", "slips", "drawer", "thermal", "office"]);
});
