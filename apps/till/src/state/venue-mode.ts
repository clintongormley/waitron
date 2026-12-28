import type { TillInfo } from "../api/device-session-api.js";
import { t } from "../i18n/t.js";

type VenueMode = TillInfo["onboardingIntent"];

let venueMode: VenueMode;

/** Set from each setup read, so screens at any depth can show the venue's mode, as `setLocale` does
 * for the language. It redraws nothing itself. */
export function setVenueMode(mode: VenueMode): void {
  venueMode = mode;
}

export function currentVenueMode(): VenueMode {
  return venueMode;
}

/** The badge's word for a demo venue or one in preparation; empty for a live one. */
export function venueModeLabel(): string {
  return venueMode && venueMode !== "live" ? t(`mode.${venueMode}`) : "";
}
