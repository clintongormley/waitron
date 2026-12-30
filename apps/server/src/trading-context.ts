import type { Decimal, DeviceOrigin, Origin, SaleOrigin } from "@waitron/shared";
import type { NodeIdentityConfig } from "./node-config.js";

export interface FiscalRuntimeContext {
  simplifiedInvoiceLimit: Decimal | null;
  operationDescriptionRequired?: boolean;
  operationDescriptionDefault?: string;
}

export interface RequestEffects {
  sendingDeviceId?: string;
  madeHereSink?: Set<string>;
  /** How staff chose to send what closing `billId` files: the address, which gets only the new
   * invoice when one waits, or null to print it. Another bill closed in the same request keeps its
   * own way. */
  receiptWay?: { billId: string; email: string | null };
  /** The till may not print: a full invoice due to print, on A4 too, is recorded as not delivered. */
  printsNothing?: boolean;
}

export interface TradingContext extends NodeIdentityConfig, FiscalRuntimeContext, RequestEffects {
  /** The venue's display language; receipts resolve their own language. */
  locale: string;
  /** Fiscal values and hashes must not depend on this flag. */
  practiceMode?: boolean;
  /** The start clock gate the fiscal seat holds on; a bill opened while it holds is stored with no
   * trusted opening time. Unset, bills open as if the time were confirmed; a live boot always
   * supplies it. */
  clockUnconfirmed?: () => boolean;
}

export interface OriginConfig extends TradingContext {
  origin: Origin;
}

export interface DeviceRequestConfig extends TradingContext {
  origin: DeviceOrigin;
}

export interface CustomerRequestConfig extends TradingContext {
  origin: Extract<SaleOrigin, { source: "customer" }>;
}

export interface SaleOriginConfig extends TradingContext {
  origin: Extract<SaleOrigin, Origin>;
}

/** Whether `cfg`'s origin is a device. */
export function isDeviceConfig(
  cfg: SaleOriginConfig | CustomerRequestConfig,
): cfg is DeviceRequestConfig {
  return cfg.origin.deviceId !== null;
}
