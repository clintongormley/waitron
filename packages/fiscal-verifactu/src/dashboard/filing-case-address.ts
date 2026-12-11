import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";

export const filingScreenId = "fiscal-filing";
export const filingCasePath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { [filingScreenId]: { case: "case" } },
};

export function filingCaseHref(registroId: string): string {
  return `/${filingScreenId}/case/${encodePathSegment(registroId)}`;
}
