export const FORM_FACTORS = ["pos", "kds"] as const;
export type FormFactor = (typeof FORM_FACTORS)[number];

export type DeviceKind = "pos" | "kds_station";

export function kindOfFormFactor(ff: FormFactor): DeviceKind {
  const kinds = {
    pos: "pos",
    kds: "kds_station",
  } satisfies Record<FormFactor, DeviceKind>;
  return kinds[ff];
}

export const CAPABILITY_FLAGS = [
  "integrated-card-payment",
  "open-cash-drawer",
  "act-as-kds",
  "print-receipt",
  "show-station",
  "show-expo",
  "show-schedule",
  "take-cash",
  "take-orders",
  "hand-keyed-card-payment",
  "prepare-orders",
  "hand-over-orders",
  "run-the-pass",
  "clock-in",
  "close-deferred",
] as const;
export type CapabilityFlag = (typeof CAPABILITY_FLAGS)[number];

/** What a profile lets its device do (`profileAllows`; the server's `assertProfileAction`). */
export const PROFILE_ACTIONS = [
  "take-orders",
  "take-cash",
  "integrated-card-payment",
  "hand-keyed-card-payment",
  "prepare-orders",
  "hand-over-orders",
  "print-receipt",
  "open-cash-drawer",
  "clock-in",
  "close-deferred",
] as const satisfies readonly CapabilityFlag[];
export type ProfileAction = (typeof PROFILE_ACTIONS)[number];

export const PROFILE_SCREENS = [
  "act-as-kds",
  "show-station",
  "show-expo",
  "show-schedule",
  "run-the-pass",
] as const satisfies readonly CapabilityFlag[];
export type ProfileScreen = (typeof PROFILE_SCREENS)[number];

/** The screens the till can open on its own, so the ones a profile may start on. */
export const NAVIGATION_SCREENS = [
  "show-station",
  "show-expo",
  "show-schedule",
] as const satisfies readonly ProfileScreen[];
export type NavigationScreen = (typeof NAVIGATION_SCREENS)[number];
