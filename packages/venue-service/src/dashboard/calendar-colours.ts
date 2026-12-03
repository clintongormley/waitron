import { currentLocale } from "@waitron/dashboard-kit";
import { calendarColourChoices, type ColourChoice, type ColourUser } from "@waitron/ui";
import type { CalendarColour } from "../hours-types.js";

export { firstUnusedCalendarColour } from "@waitron/shared";
export type { ColourUser } from "@waitron/ui";

export const NO_COLOUR_USERS: readonly ColourUser[] = [];

/**
 * `calendarColourChoices` that hands back the same array while neither the users array nor the
 * language changes, so a redraw does not give the chooser new choices.
 */
export function rememberedColourChoices(
  label: (colour: CalendarColour) => string,
  fill?: (colour: CalendarColour) => string,
): (users: readonly ColourUser[]) => ColourChoice[] {
  let last: { users: readonly ColourUser[]; locale: string; choices: ColourChoice[] } | undefined;
  return (users) => {
    const locale = currentLocale();
    if (last?.users !== users || last.locale !== locale)
      last = { users, locale, choices: calendarColourChoices(label, users, fill) };
    return last.choices;
  };
}
