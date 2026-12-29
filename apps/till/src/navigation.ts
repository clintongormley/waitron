import type { UrlPathConfig } from "@waitron/ui";
import {
  foundDocumentKey,
  printAgainKey,
  printAgainSegment,
  windowKey,
} from "./till-history-steps.js";

export const tillPath: UrlPathConfig = {
  basePath: "/app/tabs",
  primary: "till-tab",
  children: {
    "*": {
      "till-zone": "zone",
      "till-view": "view",
      "till-station": "station",
      "till-table": "table",
      "till-bill": "bill",
      "till-pane": "pane",
      "till-collect": "collect",
      "till-payment": "payment",
      [foundDocumentKey]: "document",
      [printAgainKey]: printAgainSegment,
      [windowKey]: "window",
    },
  },
};

export type TillDestination =
  "schedule" | "station" | "expo" | "hours" | "hours-approval" | "find-bill" | ReopenedBillKind;

/** A reopened bill's own screen, which names its bill so its address does. */
type ReopenedBillKind = `reopened-bill-${string}`;
const REOPENED_BILL = "reopened-bill-";
export const reopenedBillKind = (billId: string): ReopenedBillKind => `${REOPENED_BILL}${billId}`;
export const reopenedBillOf = (kind: string | null | undefined): string | undefined =>
  (kind?.startsWith(REOPENED_BILL) && kind.slice(REOPENED_BILL.length)) || undefined;

export const isReopenedBillKind = (kind: string | undefined): kind is ReopenedBillKind =>
  reopenedBillOf(kind) !== undefined;

export function isTillDestination(value: string | null | undefined): value is TillDestination {
  return (
    value === "schedule" ||
    value === "station" ||
    value === "expo" ||
    value === "hours" ||
    value === "hours-approval" ||
    value === "find-bill" ||
    reopenedBillOf(value) !== undefined
  );
}
