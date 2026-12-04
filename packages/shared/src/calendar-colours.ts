export const CALENDAR_COLOURS = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "purple",
  "magenta",
  "pink",
  "brown",
  "grey",
] as const;
export type CalendarColour = (typeof CALENDAR_COLOURS)[number];

export function isCalendarColour(value: unknown): value is CalendarColour {
  return (CALENDAR_COLOURS as readonly unknown[]).includes(value);
}

const AUTOMATIC_COLOUR_ORDER: readonly CalendarColour[] = [
  "blue",
  "green",
  "purple",
  "amber",
  "teal",
  "pink",
  "sky",
  "brown",
  "indigo",
  "lime",
  "magenta",
  "cyan",
  "orange",
  "yellow",
  "red",
  "grey",
];

export function firstUnusedCalendarColour(users: readonly { colour: string }[]): CalendarColour {
  return (
    AUTOMATIC_COLOUR_ORDER.find((colour) => !users.some((user) => user.colour === colour)) ?? "blue"
  );
}
