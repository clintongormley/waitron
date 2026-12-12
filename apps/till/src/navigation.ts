import type { UrlPathConfig } from "@waitron/ui";
import {
  foundDocumentKey,
  printAgainKey,
  printAgainSegment,
  windowKey,
} from "./till-history-steps.js";

export const tillPath: UrlPathConfig = {
  basePath: "/pos/tabs",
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
  "schedule" | "station" | "expo" | "hours" | "hours-approval" | "find-bill";

export function isTillDestination(value: string | null | undefined): value is TillDestination {
  return (
    value === "schedule" ||
    value === "station" ||
    value === "expo" ||
    value === "hours" ||
    value === "hours-approval" ||
    value === "find-bill"
  );
}
