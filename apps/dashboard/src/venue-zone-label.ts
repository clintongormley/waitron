import { getCountryPack } from "@waitron/country-packs";
import { currentLocale, formatVenueZone } from "@waitron/dashboard-kit";

/** The country pack's own name for the place, when it has one, then the zone in words. */
export function venueZoneLabel(country: string, timeZone: string): string {
  const place = getCountryPack(country)?.timeZoneNames?.[timeZone]?.[currentLocale()];
  const zone = formatVenueZone(timeZone);
  return place ? `${place} (${zone})` : zone;
}
