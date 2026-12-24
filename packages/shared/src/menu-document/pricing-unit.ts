import type { HardwareUnit } from "../hardware-unit.js";

export type PricingUnit = "each" | "weight";

/** Litres and millilitres are "each": a legacy write reads "weight" as Kilogram. */
export function pricingUnitOf(hardwareUnit: HardwareUnit | null): PricingUnit {
  return hardwareUnit === "kg" || hardwareUnit === "g" || hardwareUnit === "mg" ? "weight" : "each";
}
