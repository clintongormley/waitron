import type { DeviceProfile, DeviceRow, KitchenScreenKind } from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
import { deep, mountReceiptApp } from "./department-receipt-app-fixture.js";
export const deviceProfile: DeviceProfile = {
  id: "dp1",
  name: "Counter",
  formFactor: "pos",
  capabilities: [],
  inactivityTimeoutSeconds: null,
  startingScreen: null,
  departmentId: null,
  allowedZoneIds: null,
  startingZoneId: null,
  admittedStaffRoleIds: [],
  receiptPrinterIds: [],
  paymentSlipPrinterIds: [],
  cashDrawerPrinterIds: [],
  invoicePrinterIds: [],
  receiptPrinterDefaultId: null,
  paymentSlipPrinterDefaultId: null,
  cashDrawerPrinterDefaultId: null,
  invoicePrinterDefaultId: null,
};
export const device: DeviceRow = {
  id: "d1",
  label: "Counter till",
  deviceProfileId: "dp1",
  kind: "kds_station",
  active: true,
  lastSeenAt: null,
  enrolledAt: "2026-11-14T12:00:00Z",
  profileRetired: false,
  madeHereStationIds: [],
  approvedProfileIds: ["dp1"],
  kitchenScreens: [],
  receiptPrinterId: null,
  paymentSlipPrinterId: null,
  cashDrawerPrinterId: null,
  equipment: [],
  batteryLevel: null,
  batteryCharging: null,
  batteryReportedAt: null,
};
export const station: Station = {
  id: "s1",
  name: "Hot line",
  isDefault: true,
  active: true,
  showsRestOfOrder: false,
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
};
export const savedScreen = (kind: KitchenScreenKind): DeviceRow["kitchenScreens"][number] => ({
  kind,
  available: true,
  everyStation: true,
  everyZone: true,
  stations: [{ id: "s1", name: "Hot line", available: true }],
  zones: [],
  showNonPassStations: true,
});
export function deviceResponses(
  options: {
    devices?: DeviceRow[];
    profiles?: DeviceProfile[];
    kitchen?: Awaited<
      ReturnType<import("../api/client.js").DashboardApi["listProfileKitchenScreens"]>
    >;
    stations?: Station[];
  } = {},
): Record<string, unknown> {
  const profiles = options.profiles ?? [deviceProfile];
  const answers: Record<string, unknown> = {
    "/management-api/devices": options.devices ?? [device],
    "/management-api/device-profiles": { deviceProfiles: profiles },
    "/management-api/device-profile-kitchen-screens": { profiles: options.kitchen ?? [] },
    "/management-api/stations": options.stations ?? [station],
    "/management-api/zones": [{ id: "z1", name: "Bar", displayOrder: 0, active: true }],
    "/management-api/pairing-mode": {
      open: false,
      openUntil: null,
      deviceAddress: "https://waitron.local",
      timeZone: "UTC",
    },
  };
  for (const profile of profiles) {
    answers[`/management-api/payments/device-profiles/${profile.id}/readers`] = {
      readerIds: [],
      defaultReaderId: null,
    };
  }
  return answers;
}
export function mountDeviceApp(
  options: Parameters<typeof mountReceiptApp>[0] & Parameters<typeof deviceResponses>[0] = {},
) {
  const answers = deviceResponses(options);
  return mountReceiptApp({
    path: "/devices",
    permissions: ["venue.view", "hardware.manage"],
    modules: [],
    ...options,
    respond(path, init) {
      return (
        options.respond?.(path, init) ??
        (path in answers ? Promise.resolve(new Response(JSON.stringify(answers[path]))) : undefined)
      );
    },
  });
}
export const deviceScreen = (app: Awaited<ReturnType<typeof mountDeviceApp>>["app"]) =>
  deep(
    app.shadowRoot!,
    "dashboard-devices-screen",
  ) as HTMLElementTagNameMap["dashboard-devices-screen"];

export function mountProfileApp(options: Parameters<typeof mountDeviceApp>[0] = {}) {
  const profiles = options.profiles ?? [deviceProfile];
  return mountDeviceApp({
    path: "/device-profiles",
    permissions: ["venue.view", "venue.configure", "hardware.manage"],
    ...options,
    respond(path, init) {
      const own = options.respond?.(path, init);
      if (own) return own;
      const profile = profiles.find((row) => path === `/management-api/device-profiles/${row.id}`);
      const answers: Record<string, unknown> = {
        "/management-api/staffing/staff-roles": {
          staffRoles: [
            { id: "waiter", name: "Waiter", colour: "grey", worksIn: null, holderIds: [] },
          ],
        },
        "/management-api/venue-service/departments-and-zones": {
          departments: [{ id: "bar", name: "Bar", active: true }],
          zones: [{ id: "z1", name: "Bar", departmentId: "bar", active: true }],
        },
      };
      return profile || path in answers
        ? Promise.resolve(new Response(JSON.stringify(profile ?? answers[path])))
        : undefined;
    },
  });
}
export const profileScreen = (app: Awaited<ReturnType<typeof mountProfileApp>>["app"]) =>
  deep(
    app.shadowRoot!,
    "dashboard-device-profiles-screen",
  ) as HTMLElementTagNameMap["dashboard-device-profiles-screen"];
