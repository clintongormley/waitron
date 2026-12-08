import { AppError } from "./errors.js";
import { deviceId as brandDeviceId } from "./ids.js";
import type { DeviceId } from "./ids.js";

/**
 * Where a record came from. `device` names the device in `device_id`; every other source is a named
 * job with no device.
 */
export const SOURCES = [
  "device",
  "dashboard",
  "fiscal_filing",
  "payment_check",
  "kitchen_timer",
  "demo_seed",
  "readiness_test",
  "operator_script",
  "business_day_close",
  "handover_return",
] as const;
export type Source = (typeof SOURCES)[number];

/** The sources a sale table accepts. Every source but `device` carries no device. */
export const SALE_SOURCES = [
  "device",
  "dashboard",
  "demo_seed",
  "readiness_test",
  "operator_script",
  "business_day_close",
] as const satisfies readonly Source[];
export type SaleSource = (typeof SALE_SOURCES)[number];

/** The sources the incidents table accepts: every source, plus the backup job, which writes only incidents. */
export const INCIDENT_SOURCES = [...SOURCES, "backup"] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

export type JobSource = Exclude<Source, "device">;
export type DeviceOrigin = { readonly source: "device"; readonly deviceId: DeviceId };
export type JobOrigin = { readonly source: JobSource; readonly deviceId: null };
export type Origin = DeviceOrigin | JobOrigin;
export type BackupOrigin = { readonly source: "backup"; readonly deviceId: null };
export type IncidentOrigin = Origin | BackupOrigin;
export type SaleOrigin =
  DeviceOrigin | { readonly source: Exclude<SaleSource, "device">; readonly deviceId: null };

export const deviceOrigin = (id: string): DeviceOrigin => ({
  source: "device",
  deviceId: brandDeviceId(id),
});

export const jobOrigin = <S extends JobSource>(source: S): JobOrigin & { readonly source: S } => ({
  source,
  deviceId: null,
});

export const backupOrigin = (): BackupOrigin => ({ source: "backup", deviceId: null });

const isSource = (value: string): value is Source => (SOURCES as readonly string[]).includes(value);

export function readOrigin(source: string, deviceId: string | null): Origin {
  if (isSource(source)) {
    if (source === "device" && deviceId !== null) return deviceOrigin(deviceId);
    if (source !== "device" && deviceId === null) return jobOrigin(source);
  }
  throw new AppError("origin.invalid", { source, deviceId });
}

export function isSaleOrigin(origin: Origin): origin is SaleOrigin {
  return (SALE_SOURCES as readonly string[]).includes(origin.source);
}

/** A sale table's stored source and optional device. */
export function readSaleOrigin(source: string, deviceId: string | null): SaleOrigin {
  const origin = readOrigin(source, deviceId);
  if (isSaleOrigin(origin)) return origin;
  throw new AppError("origin.invalid", { source, deviceId });
}

/** An incident's stored source and optional device. */
export function readIncidentOrigin(source: string, deviceId: string | null): IncidentOrigin {
  if (source === "backup" && deviceId === null) return backupOrigin();
  return readOrigin(source, deviceId);
}
