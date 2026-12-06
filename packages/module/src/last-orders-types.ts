export type PreparationRoute =
  { readonly kind: "station"; readonly stationId: string } | { readonly kind: "no_preparation" };

export interface LastOrderRun {
  periodId: string;
  periodName: string;
  occurrenceKey: string;
  menuIds: readonly string[];
  start: number;
  end: number;
  offsets: readonly (PreparationRoute & { minutes: number })[];
}

export interface LastOrderService {
  departmentId: string;
  minute: number;
  /** The minute the business day ends at: no last orders reach past it. */
  dayEnd: number;
  runs: readonly LastOrderRun[];
  /** The instant the venue's clock reads `minute` of this business day, as `minute` counts it:
   * across a clock change a minute is not a fixed span from `minute`'s own instant, and a minute
   * the clocks repeat is the occurrence on the same side of the change as the moment this service
   * was resolved for. */
  instantOf(minute: number): string;
}

/** What the rules say for one product at one moment. */
export type MakerOutcome =
  | { readonly kind: "made"; readonly route: PreparationRoute }
  | { readonly kind: "no_replacement"; readonly stationId: string }
  | { readonly kind: "no_station" };
