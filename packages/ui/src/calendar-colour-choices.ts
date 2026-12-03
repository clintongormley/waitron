import { CALENDAR_COLOURS, type CalendarColour } from "@waitron/shared";
import type { ColourChoice } from "./components/wt-colour-chooser.js";

/** The tokens that paint the named colours, spelt out so the token-name guard reads them. */
export const CALENDAR_COLOUR_TOKENS: Record<CalendarColour, { fill: string; onFill: string }> = {
  red: { fill: "var(--wt-color-palette-red)", onFill: "var(--wt-color-on-palette-red)" },
  orange: { fill: "var(--wt-color-palette-orange)", onFill: "var(--wt-color-on-palette-orange)" },
  amber: { fill: "var(--wt-color-palette-amber)", onFill: "var(--wt-color-on-palette-amber)" },
  yellow: { fill: "var(--wt-color-palette-yellow)", onFill: "var(--wt-color-on-palette-yellow)" },
  lime: { fill: "var(--wt-color-palette-lime)", onFill: "var(--wt-color-on-palette-lime)" },
  green: { fill: "var(--wt-color-palette-green)", onFill: "var(--wt-color-on-palette-green)" },
  teal: { fill: "var(--wt-color-palette-teal)", onFill: "var(--wt-color-on-palette-teal)" },
  cyan: { fill: "var(--wt-color-palette-cyan)", onFill: "var(--wt-color-on-palette-cyan)" },
  sky: { fill: "var(--wt-color-palette-sky)", onFill: "var(--wt-color-on-palette-sky)" },
  blue: { fill: "var(--wt-color-palette-blue)", onFill: "var(--wt-color-on-palette-blue)" },
  indigo: { fill: "var(--wt-color-palette-indigo)", onFill: "var(--wt-color-on-palette-indigo)" },
  purple: { fill: "var(--wt-color-palette-purple)", onFill: "var(--wt-color-on-palette-purple)" },
  magenta: {
    fill: "var(--wt-color-palette-magenta)",
    onFill: "var(--wt-color-on-palette-magenta)",
  },
  pink: { fill: "var(--wt-color-palette-pink)", onFill: "var(--wt-color-on-palette-pink)" },
  brown: { fill: "var(--wt-color-palette-brown)", onFill: "var(--wt-color-on-palette-brown)" },
  grey: { fill: "var(--wt-color-palette-grey)", onFill: "var(--wt-color-on-palette-grey)" },
};

export interface ColourUser {
  name: string;
  colour: string;
}

/** Every calendar colour as a chooser choice, in palette order, naming the users that have it. */
export function calendarColourChoices(
  label: (colour: CalendarColour) => string,
  users: readonly ColourUser[] = [],
  fill: (colour: CalendarColour) => string = (colour) => CALENDAR_COLOUR_TOKENS[colour].fill,
): ColourChoice[] {
  return CALENDAR_COLOURS.map((colour) => ({
    value: colour,
    label: label(colour),
    fill: fill(colour),
    usedBy: users.filter((user) => user.colour === colour).map((user) => user.name),
  }));
}
