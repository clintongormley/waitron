import { encodePathSegment, type DataTableColumn, type UrlPathConfig } from "@waitron/ui";
import { html } from "lit";
import type { FilingCaseView } from "../filing-overview-types.js";
import { t } from "./strings.js";

export const filingScreenId = "fiscal-filing";
export const filingCasePath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { [filingScreenId]: { case: "case" } },
};

export function filingCaseHref(registroId: string): string {
  return `/${filingScreenId}/case/${encodePathSegment(registroId)}`;
}

export function caseView(): DataTableColumn<FilingCaseView> {
  return {
    key: "view",
    label: t("fiscal_filing.view"),
    hideHeadingLabel: true,
    pinned: "end",
    // The pinned row link underneath takes the click and shares keyboard focus with the row.
    cell: () =>
      html`<wt-icon
        name="eye-open"
        size="lg"
        style="margin: var(--wt-space-1); pointer-events: none; vertical-align: middle"
      ></wt-icon>`,
  };
}
