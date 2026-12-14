import { STATION_COLOURS, type StationColour } from "@waitron/shared";
import { css, unsafeCSS } from "lit";
import { CALENDAR_COLOUR_TOKENS } from "@waitron/ui";

/** The tokens that paint a station of each colour, spelt out so the token-name guard reads them. */
const stationTints: Partial<Record<StationColour, { fill: string; dot: string; pale: string }>> = {
  red: {
    fill: "var(--wt-color-station-red)",
    dot: "var(--wt-color-station-red-dot)",
    pale: "var(--wt-color-station-red-pale)",
  },
  orange: {
    fill: "var(--wt-color-station-orange)",
    dot: "var(--wt-color-station-orange-dot)",
    pale: "var(--wt-color-station-orange-pale)",
  },
  amber: {
    fill: "var(--wt-color-station-amber)",
    dot: "var(--wt-color-station-amber-dot)",
    pale: "var(--wt-color-station-amber-pale)",
  },
  yellow: {
    fill: "var(--wt-color-station-yellow)",
    dot: "var(--wt-color-station-yellow-dot)",
    pale: "var(--wt-color-station-yellow-pale)",
  },
  lime: {
    fill: "var(--wt-color-station-lime)",
    dot: "var(--wt-color-station-lime-dot)",
    pale: "var(--wt-color-station-lime-pale)",
  },
  green: {
    fill: "var(--wt-color-station-green)",
    dot: "var(--wt-color-station-green-dot)",
    pale: "var(--wt-color-station-green-pale)",
  },
  teal: {
    fill: "var(--wt-color-station-teal)",
    dot: "var(--wt-color-station-teal-dot)",
    pale: "var(--wt-color-station-teal-pale)",
  },
  cyan: {
    fill: "var(--wt-color-station-cyan)",
    dot: "var(--wt-color-station-cyan-dot)",
    pale: "var(--wt-color-station-cyan-pale)",
  },
  sky: {
    fill: "var(--wt-color-station-sky)",
    dot: "var(--wt-color-station-sky-dot)",
    pale: "var(--wt-color-station-sky-pale)",
  },
  blue: {
    fill: "var(--wt-color-station-blue)",
    dot: "var(--wt-color-station-blue-dot)",
    pale: "var(--wt-color-station-blue-pale)",
  },
  indigo: {
    fill: "var(--wt-color-station-indigo)",
    dot: "var(--wt-color-station-indigo-dot)",
    pale: "var(--wt-color-station-indigo-pale)",
  },
  purple: {
    fill: "var(--wt-color-station-purple)",
    dot: "var(--wt-color-station-purple-dot)",
    pale: "var(--wt-color-station-purple-pale)",
  },
  magenta: {
    fill: "var(--wt-color-station-magenta)",
    dot: "var(--wt-color-station-magenta-dot)",
    pale: "var(--wt-color-station-magenta-pale)",
  },
  pink: {
    fill: "var(--wt-color-station-pink)",
    dot: "var(--wt-color-station-pink-dot)",
    pale: "var(--wt-color-station-pink-pale)",
  },
  brown: {
    fill: "var(--wt-color-station-brown)",
    dot: "var(--wt-color-station-brown-dot)",
    pale: "var(--wt-color-station-brown-pale)",
  },
};

export const STATION_COLOUR_TOKENS = Object.fromEntries(
  STATION_COLOURS.map((colour) => [
    colour,
    stationTints[colour] ?? {
      fill: `color-mix(in srgb, ${CALENDAR_COLOUR_TOKENS[colour].fill} 15%, var(--wt-color-surface))`,
      dot: CALENDAR_COLOUR_TOKENS[colour].fill,
      pale: "var(--wt-color-station-grey-pale)",
    },
  ]),
) as Record<StationColour, { fill: string; dot: string; pale: string }>;

export const stationColourStyles = css`
  ${unsafeCSS(
    Object.entries(STATION_COLOUR_TOKENS)
      .map(
        ([colour, { fill, dot, pale }]) =>
          `[data-station-colour="${colour}"] { --station-fill: ${fill}; --station-dot: ${dot}; --station-pale: ${pale}; }`,
      )
      .join("\n"),
  )}
`;

export const stationColourDot = css`
  display: inline-block;
  inline-size: var(--wt-space-2);
  block-size: var(--wt-space-2);
  border-radius: var(--wt-radius-full);
  background: var(--station-dot, var(--wt-color-text-muted));
`;
