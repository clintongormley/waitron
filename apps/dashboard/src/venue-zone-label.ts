import { getCountryPack } from "@waitron/country-packs";
import { currentLocale, formatVenueZone } from "@waitron/dashboard-kit";

/** Two places in one country can share a zone's words, so the country pack's own name goes first. */
export function venueZoneLabel(country: string, timeZone: string): string {
  const place = getCountryPack(country)?.timeZoneNames?.[timeZone]?.[currentLocale()];
  const zone = formatVenueZone(timeZone);
  return place ? `${place} (${zone})` : zone;
}
