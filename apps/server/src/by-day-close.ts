/** Stands where a person would for what the box does itself, at the day close or once an old box's
 * records are back: it names nobody. */
export const BY_DAY_CLOSE = { source: "business_day_close" } as const;
export type ByDayClose = typeof BY_DAY_CLOSE;

export const isByDayClose = (by: unknown): by is ByDayClose => by === BY_DAY_CLOSE;

/** `line_service_cancellations`' two columns for who took a dish off service. */
export const cancelledBy = (by: string | ByDayClose) =>
  typeof by === "string" ? { actorId: by, byClose: false } : { actorId: null, byClose: true };
