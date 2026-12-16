import { css } from "lit";
import {
  stationColourDot,
  stationColourStyles,
} from "@waitron/venue-service/dashboard/station-colour-styles";

export const stationColourDotStyles = [
  stationColourStyles,
  css`
    .station-dot {
      ${stationColourDot}
      flex: none;
    }
  `,
];
