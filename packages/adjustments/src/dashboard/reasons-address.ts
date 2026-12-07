import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";

const path = "/adjustment-reasons";
const reasonPath = /^\/adjustment-reasons(?:\/reason\/[^/]+)?$/;

export const reasonsPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { "adjustment-reasons": { reason: "reason" } },
  keepUnlisted: ["adjustment-reasons"],
};

export function reasonHref(id: string): string {
  return `${path}/reason/${encodePathSegment(id)}`;
}

export function changesReasonAddress(current: URL, next: URL): boolean {
  return (
    current.pathname !== next.pathname &&
    reasonPath.test(current.pathname) &&
    reasonPath.test(next.pathname) &&
    current.search === next.search &&
    current.hash === next.hash
  );
}
