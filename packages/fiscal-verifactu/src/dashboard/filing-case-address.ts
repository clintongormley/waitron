import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";
import type { Alert } from "@waitron/module";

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
