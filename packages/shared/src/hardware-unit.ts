export const HARDWARE_UNITS = ["kg", "g", "mg", "l", "ml"] as const;

export type HardwareUnit = (typeof HARDWARE_UNITS)[number];

/** Whether Waitron provides this unit, rather than the venue: only a provided unit has a code. */
export function isBuiltInUnit(unit: { hardwareUnit?: string | null }): boolean {
  return unit.hardwareUnit != null;
}
