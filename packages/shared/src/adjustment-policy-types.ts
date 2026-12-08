import type { Decimal } from "./money.js";

export const REASON_KINDS = ["void", "comp"] as const;
export type ReasonKind = (typeof REASON_KINDS)[number];

export const ADJUSTMENT_ACTIONS = [
  "cancel",
  "comp",
  "discount_percent",
  "discount_amount",
] as const;

export type AdjustmentAction = (typeof ADJUSTMENT_ACTIONS)[number];

/** The reason's policy an adjustment was evaluated under, kept on the adjustment so a later edit of the
 * reason never rewrites what was approved. */
export interface AdjustmentPolicySnapshot {
  kind: ReasonKind;
  actions: AdjustmentAction[];
  maxPercentBp: number | null;
  maxAmount: Decimal | null;
  maxBillComp: Decimal | null;
  noteRequired: boolean;
}

/** A comp or discount given on an open bill and not yet written into its prices, once however
 * many rows (`given_together`) hold it, `id`, `target`, `origin` and `reasonName` being the first row's. `amount` is the fixed amount
 * given, null for a comp or a percentage; `takes` is what it takes off the bill's total now; both
 * sum its rows. `holds`, as `workOutHeldBill` decides: `cut_down` when a fixed amount cannot all
 * come off what it was given on, `set_menu_gone` when its set-menu row is gone, so it takes
 * nothing; `yes` only when every row holds, otherwise the first row's that does not. `lines` is
 * every line, dish or extra, one of its rows sits on, sorted by `lineId`, with what its rows there
 * take now (summing to `takes`); empty for a whole-bill or set-menu discount. */
export interface PendingDiscountView {
  id: string;
  lines: { lineId: string; takes: string }[];
  target:
    | { kind: "bill" }
    | { kind: "line"; lineId: string }
    | { kind: "set_menu"; lineId: string | null };
  action: Exclude<AdjustmentAction, "cancel">;
  percentBp: number | null;
  amount: string | null;
  takes: string;
  holds: "yes" | "set_menu_gone" | "cut_down";
  origin: "given" | "bill_share";
  reasonName: string;
}
