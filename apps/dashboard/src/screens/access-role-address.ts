import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { encodePathSegment, type UrlStateController } from "@waitron/ui";

export function accessRoleHref(id: string): string {
  return `/access-roles/role/${encodePathSegment(id)}`;
}

export class AccessRoleAddress extends ItemAddress {
  constructor(url: UrlStateController) {
    super(url, "access-roles", "role");
  }
}
