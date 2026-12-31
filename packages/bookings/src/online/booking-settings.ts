import type { Opens } from "./opens.js";

/** One department's settings. The minutes are before arrival, and `lateMinutes` after it. */
export interface OnlineBookingSettings {
  enabled: boolean;
  address?: string;
  opens: Opens;
  lastBookingMinutes: number;
  lastChangeMinutes: number;
  lateMinutes: number;
  /** Shown to guests, by content language. */
  message: Record<string, string>;
}

export interface PaintedWhere {
  seasons: string[];
  specialDays: string[];
  dates: string[];
}
