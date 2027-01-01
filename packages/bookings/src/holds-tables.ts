/** The statuses in which a party keeps its tables before it comes. A booking can also be seated or
 * paid; a guest's request cannot. */
export const HOLDS_TABLES = ["booked", "requested"] as const;
