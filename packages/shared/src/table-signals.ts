export const NO_ORDER_WARN_MINUTES = [2, 5, 10, 15] as const;
export const QUIET_WARN_MINUTES = [10, 15, 20, 30, 45, 60] as const;

export interface TableWarningMinutes {
  noOrderWarnMinutes: number | null;
  quietWarnMinutes: number | null;
}

/**
 * One thing on a table that wants attention (service spec §1). Several coexist on one table. The
 * party's bills and their dishes' kitchen state are read over its FAMILY — the party and every party
 * merged into it — while its drafts, held groups and bill request are its own. Every table the party
 * sits at carries its signals; `needs_clearing` is the table's own.
 */
export type TableSignal =
  /** The owners of the party's open drafts holding a line, oldest first; "" for one no longer known. */
  | { kind: "unsent_draft"; ownerNames: string[] }
  /** Ready food left to serve, counted as items at each station. */
  | { kind: "ready"; byStation: ReadyAtStation[] }
  /**
   * The worst waiting band over dishes still to serve that were fired or are waiting for the pass,
   * each against its own station; one waiting for the pass is timed from when it was asked for.
   */
  | { kind: "long_wait"; band: "warm" | "overdue" | "forgotten" }
  /**
   * Dishes waiting in the party's held groups, counted as items: a counted dish by its quantity left
   * after cancellation, a weighed dish as one unless cancelled whole, extras not at all.
   */
  | { kind: "held"; count: number }
  /** The held group waiting to be released, once it has a due time, which may still be ahead. */
  | { kind: "release_due"; groupId: string; dueAt: string }
  /** A held group holding a line whose product cannot be sold now, and those lines' staff names. */
  | { kind: "held_unavailable"; groupId: string; lineNames: string[] }
  | { kind: "bill_requested"; requestedAt: string }
  | { kind: "no_order_yet"; dueAt: string }
  | { kind: "quiet_table"; dueAt: string }
  | { kind: "needs_clearing"; since: string };

export interface ReadyAtStation {
  stationId: string;
  stationName: string;
  count: number;
  /** The earliest stored ready time of the dishes counted; null when none has one. */
  oldestReadyAt: string | null;
  /** This station's ready warning time. */
  readyWarningAfterMinutes: number;
  /** Station labels and collectable batches for the Floor. */
  collection?: {
    dishes: { name: string; quantity: string }[];
    /** Every fully ready dish at the table, when this station has one. */
    items: { lineId: string; quantity: string }[] | null;
    /** Fully ready whole dishes shown on this station’s row. */
    stationItems: { lineId: string; quantity: string }[];
  };
}

/** The signals a bill with no party can carry: the counter's tab list shows them. */
export type KitchenSignal = Extract<TableSignal, { kind: "ready" | "long_wait" }>;
