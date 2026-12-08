import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";

const path = "/staff-roles";

export const staffRolesPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { "staff-roles": { role: "role" } },
  keepUnlisted: ["staff-roles"],
};

export function staffRoleHref(id: string): string {
  return `${path}/role/${encodePathSegment(id)}`;
}
