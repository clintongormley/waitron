import { calendarColourChoices, type ColourChoice } from "@waitron/ui";
import { type StationColour } from "@waitron/shared";
import { STATION_COLOUR_TOKENS } from "./station-colour-styles.js";
import { t } from "./strings.js";

export interface StationColourUser {
  id: string;
  name: string;
  colour: StationColour;
}

export function stationColourChoices(
  stations: readonly StationColourUser[],
  excludeId?: string,
): ColourChoice[] {
  return calendarColourChoices(
    (colour) => t(`hours.colour.${colour}`),
    stations.filter((station) => station.id !== excludeId),
    (colour) => STATION_COLOUR_TOKENS[colour].dot,
  );
}
