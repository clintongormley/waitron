import type { BillEditExpected } from "../api/order-types.js";

/** `fire-group`: a held group the waiter confirmed firing. */
export interface FireGroupDetail {
  groupId: string;
}

/** `reorder-groups`: every held group of the party, in the order they are to go. */
export interface ReorderGroupsDetail {
  heldGroupIds: string[];
}

/** `move-group-line`: a whole held line into another held group, or a new one at the end. */
export interface MoveGroupLineDetail {
  expectedEdits: BillEditExpected[] | null;
  lineId: string;
  quantity: string;
  target: { groupId: string } | "new";
}

/** `split-group-line`: a held line of `quantity` units, to be made one row per unit in its group. */
export interface SplitGroupLineDetail {
  lineId: string;
  groupId: string;
  quantity: string;
}

/** `serve-lines` and `unserve-lines`: how much of each of the party's rows this press marks served,
 * or takes back. */
export interface ServeLinesDetail {
  items: { lineId: string; quantity: string }[];
}

/** `serve-group`: every row of a fired group, marked served. */
export interface ServeGroupDetail {
  groupId: string;
}

/** `snooze-group`: the waiting group's release reminder, put off by `minutes`. */
export interface SnoozeGroupDetail {
  groupId: string;
  minutes: number;
}

/** `unsnooze-group`: the waiting group's snooze cleared, so its reminder falls due at its own time. */
export interface UnsnoozeGroupDetail {
  groupId: string;
}
