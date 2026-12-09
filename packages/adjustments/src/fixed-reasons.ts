import type { AdjustmentReason } from "./policy.js";
import { LEFT_WITHOUT_PAYING_NAMES } from "./starter-content.js";

const NAME = "Left without paying";

/** For dishes cancelled because the guests left without paying. Never a row of the venue's reasons:
 * no picker offers it and nobody can edit it. */
export const LEFT_WITHOUT_PAYING_REASON: AdjustmentReason = {
  id: "1ef70a1d-0000-4000-8000-000000000001",
  name: NAME,
  names: { en: NAME, ...LEFT_WITHOUT_PAYING_NAMES },
  kind: "void",
  actions: ["cancel"],
  maxPercentBp: null,
  maxAmount: null,
  noteRequired: false,
  position: 0,
};
