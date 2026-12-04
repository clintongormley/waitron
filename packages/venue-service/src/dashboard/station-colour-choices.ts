import { calendarColourName } from "@waitron/dashboard-kit";
import { calendarColourChoices, type ColourChoice } from "@waitron/ui";
import { type StationColour } from "@waitron/shared";
import { STATION_COLOUR_TOKENS } from "./station-colour-styles.js";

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
    calendarColourName,
    stations.filter((station) => station.id !== excludeId),
    (colour) => STATION_COLOUR_TOKENS[colour].dot,
  );
}
