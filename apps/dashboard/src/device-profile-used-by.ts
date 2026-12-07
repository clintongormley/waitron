import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { navigationGuardFor } from "@waitron/ui";
import type { DeviceRow } from "./api/devices-api.js";
import { devicesAddress } from "./navigation.js";

const PERMISSION = "hardware.manage";

export function profileDeviceNames(devices: readonly DeviceRow[]): ReadonlyMap<string, string[]> {
  const names = new Map<string, string[]>();
  for (const { active, deviceProfileId, label } of devices) {
    if (!active || deviceProfileId === null) continue;
    const holders = names.get(deviceProfileId);
    if (holders) holders.push(label);
    else names.set(deviceProfileId, [label]);
  }
  return names;
}

export async function openProfileDevices(
  profileId: string,
  continuation: DashboardPermissionContinuation,
): Promise<void> {
  const navigation = navigationGuardFor(window);
  if (!navigation) return;
  const origin = navigation.href;
  const mayManage = () => {
    const session = continuation.snapshot();
    return session.authenticated && session.permissions.includes(PERMISSION);
  };
  if (!mayManage()) {
    const outcome = await continuation.signIn({
      permission: PERMISSION,
      signal: new AbortController().signal,
    });
    if (outcome !== "signed-in" || !mayManage()) return;
  }
  if (navigationGuardFor(window) === navigation && navigation.href === origin)
    await navigation.write(new URL(devicesAddress(profileId), origin));
}
