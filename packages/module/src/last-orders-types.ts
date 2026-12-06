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
}

/** What the rules say for one product at one moment. */
export type MakerOutcome =
  | { readonly kind: "made"; readonly route: PreparationRoute }
  | { readonly kind: "no_replacement"; readonly stationId: string }
  | { readonly kind: "no_station" };
