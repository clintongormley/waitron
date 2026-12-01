/**
 * LOCAL copies of `@waitron/layouts` shapes (`packages/layouts/src/device-types.ts`, `types.ts`, `theme.ts`), not
 * imported for the bundle reason `api/client.ts` states. Keep in sync with those files.
 */

/** Optional receipt trim. The receipt builder decides where each field appears. */
export interface ReceiptConfig {
  headerSubtitle?: string;
  footerMessage?: string;
  phone?: string;
  email?: string;
  /** Only `true` prints the venue's address. */
  printAddress?: boolean;
  /** A media library filename. */
  logo?: string;
}

export type FormFactor = "till" | "phone-portrait" | "tablet-landscape" | "kds";
export type WireFormFactor = "pos" | FormFactor;
export const SMALL_SCREEN_MAX_SIDE = 599;

export function isSmallScreen({ width, height }: Pick<Screen, "width" | "height">): boolean {
  return Math.min(width, height) <= SMALL_SCREEN_MAX_SIDE;
}

export function presentationOf(wire: WireFormFactor, smallScreen: boolean): FormFactor {
  if (wire !== "pos") return wire;
  return smallScreen ? "phone-portrait" : "till";
}

/** An unknown form factor returns `undefined`, which boot treats as a normal operator till. */
export type DeviceKind = "pos" | "kds_station" | "handheld" | "till";
export const LIVE_STREAM_KINDS: readonly DeviceKind[] = ["pos", "till"];

export function kindOfFormFactor(ff: string): DeviceKind | undefined {
  switch (ff) {
    case "pos":
      return "pos";
    case "till":
      return "till";
    case "phone-portrait":
    case "tablet-landscape":
      return "handheld";
    case "kds":
      return "kds_station";
    default:
      return undefined;
  }
}

export type CapabilityFlag =
  | "integrated-card-payment"
  | "open-cash-drawer"
  | "act-as-kds"
  | "print-receipt"
  | "show-station"
  | "show-expo"
  | "show-schedule"
  | "take-cash"
  | "take-orders"
  | "hand-keyed-card-payment"
  | "prepare-orders"
  | "hand-over-orders"
  | "run-the-pass"
  | "clock-in"
  | "close-deferred";

/** A screen a profile may start on (`NAVIGATION_SCREENS` in `packages/layouts/src/device-types.ts`). */
export type NavigationScreen = "show-station" | "show-expo" | "show-schedule";
