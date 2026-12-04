import type { CalendarColour } from "@waitron/shared";

export interface MenuDefaults {
  /** The rate a new product's takeaway VAT starts at: the saved one, else the area's default. */
  defaultTakeawayVatRate: string;
  defaultColor: CalendarColour | null;
}
