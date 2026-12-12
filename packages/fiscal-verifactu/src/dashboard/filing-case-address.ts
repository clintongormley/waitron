import { encodePathSegment, type DataTableColumn, type UrlPathConfig } from "@waitron/ui";
import type { Alert } from "@waitron/module";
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

export function filingAlertCaseHref(
  alert: Pick<Alert, "code" | "params" | "screen">,
  openIds?: ReadonlySet<unknown>,
): string | undefined {
  const { count, registroId } = alert.params;
  if (
    alert.code === "fiscal.filing_cases_open" &&
    alert.screen === filingScreenId &&
    count === 1 &&
    typeof registroId === "string" &&
    registroId !== "" &&
    (openIds === undefined || openIds.has(registroId))
  ) {
    return filingCaseHref(registroId);
  }
  return undefined;
}

export function filingIncidentCaseHref(
  alert: Pick<Alert, "kind" | "code" | "params">,
  openIds: ReadonlySet<unknown>,
): string | undefined {
  const { registroId } = alert.params;
  if (
    alert.kind === "event" &&
    alert.code.startsWith("fiscal.") &&
    typeof registroId === "string" &&
    registroId !== "" &&
    openIds.has(registroId)
  ) {
    return filingCaseHref(registroId);
  }
  return undefined;
}

export function caseView(): DataTableColumn<FilingCaseView> {
  return {
    key: "view",
    label: t("fiscal_filing.view"),
    hideHeadingLabel: true,
    pinned: "end",
    // The pinned row link underneath takes the click and shares keyboard focus with the row.
    cell: () => html`<wt-icon part="case-view-icon" name="chevron-right" size="lg"></wt-icon>`,
  };
}
