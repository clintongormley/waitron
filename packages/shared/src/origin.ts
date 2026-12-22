import { AppError } from "./errors.js";
import { deviceId as brandDeviceId } from "./ids.js";
import type { DeviceId } from "./ids.js";

/** Shared by staff records and jobs, including attendance. Customer orders opt in separately. */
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

/** Refunds and corrections use this list without customer orders. */
export const SALE_SOURCES = [
  "device",
  "dashboard",
  "demo_seed",
  "readiness_test",
  "operator_script",
  "business_day_close",
] as const satisfies readonly Source[];
export type SaleSource = (typeof SALE_SOURCES)[number];

export const INCIDENT_SOURCES = [...SOURCES, "customer", "backup"] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

export type JobSource = Exclude<Source, "device">;
export type DeviceOrigin = { readonly source: "device"; readonly deviceId: DeviceId };
export type JobOrigin = { readonly source: JobSource; readonly deviceId: null };
type CustomerOrigin = { readonly source: "customer"; readonly deviceId: null };
export type Origin = DeviceOrigin | JobOrigin;
export type OrderOrigin = Origin | CustomerOrigin;
export type BackupOrigin = { readonly source: "backup"; readonly deviceId: null };
export type IncidentOrigin = OrderOrigin | BackupOrigin;
export type SaleOrigin =
  | DeviceOrigin
  | CustomerOrigin
  | { readonly source: Exclude<SaleSource, "device">; readonly deviceId: null };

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

export function readOrigin(source: Source, deviceId: string | null): Origin;
export function readOrigin(source: string, deviceId: string | null): OrderOrigin;
export function readOrigin(source: string, deviceId: string | null): OrderOrigin {
  if (source === "customer" && deviceId === null) return { source, deviceId };
  if (isSource(source)) {
    if (source === "device" && deviceId !== null) return deviceOrigin(deviceId);
    if (source !== "device" && deviceId === null) return jobOrigin(source);
  }
  throw new AppError("origin.invalid", { source, deviceId });
}

export function isSaleOrigin(origin: OrderOrigin): origin is SaleOrigin {
  return (
    origin.source === "customer" || (SALE_SOURCES as readonly string[]).includes(origin.source)
  );
}

/** A sale table's stored source and optional device. */
export function readSaleOrigin(
  source: SaleSource,
  deviceId: string | null,
): Extract<SaleOrigin, Origin>;
export function readSaleOrigin(source: string, deviceId: string | null): SaleOrigin;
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
