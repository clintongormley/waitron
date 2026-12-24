export const HARDWARE_UNITS = ["kg", "g", "mg", "l", "ml"] as const;

export type HardwareUnit = (typeof HARDWARE_UNITS)[number];
