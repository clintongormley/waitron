import type { AdjustmentReason } from "./policy.js";
import {
  BILL_CANCELLED_NAMES,
  DAY_CLOSE_NAMES,
  LEFT_WITHOUT_PAYING_NAMES,
} from "./starter-content.js";

const LEFT_WITHOUT_PAYING = "Left without paying";
const BILL_CANCELLED = "Bill cancelled";
const DAY_CLOSE = "Closed at the end of the day";

/** For dishes cancelled because the guests left without paying. Never a row of the venue's reasons:
 * no picker offers it and nobody can edit it. */
export const LEFT_WITHOUT_PAYING_REASON: AdjustmentReason = {
  id: "1ef70a1d-0000-4000-8000-000000000001",
  name: LEFT_WITHOUT_PAYING,
  names: { en: LEFT_WITHOUT_PAYING, ...LEFT_WITHOUT_PAYING_NAMES },
  kind: "void",
  actions: ["cancel"],
  maxPercentBp: null,
  maxAmount: null,
  noteRequired: false,
  position: 0,
};

/** For the dishes of a bill cancelled with nothing served. Like {@link LEFT_WITHOUT_PAYING_REASON},
 * never a row of the venue's reasons. */
export const BILL_CANCELLED_REASON: AdjustmentReason = {
  ...LEFT_WITHOUT_PAYING_REASON,
  id: "1ef70a1d-0000-4000-8000-000000000002",
  name: BILL_CANCELLED,
  names: { en: BILL_CANCELLED, ...BILL_CANCELLED_NAMES },
};

/** Why the day close left a bill unpaid. Like {@link LEFT_WITHOUT_PAYING_REASON}, never a row of the
 * venue's reasons. */
export const DAY_CLOSE_REASON: AdjustmentReason = {
  ...LEFT_WITHOUT_PAYING_REASON,
  id: "1ef70a1d-0000-4000-8000-000000000003",
  name: DAY_CLOSE,
  names: { en: DAY_CLOSE, ...DAY_CLOSE_NAMES },
};
