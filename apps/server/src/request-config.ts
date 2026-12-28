import { AppError, deviceOrigin, readOrigin } from "@waitron/shared";
import type { DeviceOrigin, Origin, Source } from "@waitron/shared";
import type { ActingConfig } from "./acting-person.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";

/** The venue's configuration, recording as the given device. */
export function requestCfg(cfg: TradingContext, device: { deviceId: string }): DeviceRequestConfig {
  return { ...cfg, origin: deviceOrigin(device.deviceId) };
}

export function paymentStaffId(row: {
  requestedBy: string | null;
  source: string;
  deviceId: string | null;
}): string {
  if (row.requestedBy === null) {
    throw new AppError("origin.invalid", { source: row.source, deviceId: row.deviceId });
  }
  return row.requestedBy;
}

export function storedDeviceOrigin(row: { source: string; deviceId: string | null }): DeviceOrigin {
  const origin = readOrigin(row.source, row.deviceId);
  if (origin.source !== "device") {
    throw new AppError("origin.invalid", { source: row.source, deviceId: row.deviceId });
  }
  return origin;
}

/** `cfg` as the device or the Dashboard a member of staff asked from, by a stored row. */
export function storedActingConfig(
  cfg: TradingContext,
  row: { source: string; deviceId: string | null },
): ActingConfig {
  return row.source === "dashboard" && row.deviceId === null
    ? { ...cfg, origin: { source: "dashboard", deviceId: null } }
    : { ...cfg, origin: storedDeviceOrigin(row) };
}

/** "stored" attributes the alert to the original payment or refund instead of whoever checks it. */
export type AlertOrigin = Origin | "stored";

export function alertOrigin(
  raisedBy: AlertOrigin,
  row: { source: Source; deviceId: string | null },
): Origin {
  return raisedBy === "stored" ? readOrigin(row.source, row.deviceId) : raisedBy;
}
