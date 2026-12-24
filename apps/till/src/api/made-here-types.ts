import type { HardwareUnit, OptionSnapshot } from "@waitron/shared";

export interface MadeHereExtra {
  name: string;
  quantity: string;
  amountPerDish?: string;
  unitName: Record<string, string> | null;
  hardwareUnit?: HardwareUnit;
  soldInEach: boolean;
  perDish: number;
}

export interface MadeHereItem {
  lineId: string;
  name: string;
  quantity: string;
  unitName: Record<string, string> | null;
  hardwareUnit?: HardwareUnit;
  soldInEach: boolean;
  optionSnapshots: OptionSnapshot[];
  extras: MadeHereExtra[];
  note: string | null;
}
