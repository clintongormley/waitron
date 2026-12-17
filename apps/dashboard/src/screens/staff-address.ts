import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { encodePathSegment, type UrlStateController } from "@waitron/ui";

export function staffPersonHref(id: string): string {
  return `/staff/person/${encodePathSegment(id)}`;
}

export class StaffAddress extends ItemAddress {
  constructor(url: UrlStateController) {
    super(url, "staff", "person");
  }
}
