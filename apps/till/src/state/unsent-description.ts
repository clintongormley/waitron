import type { UnsentDraft } from "../api/drafts-api.js";
import { countText, named } from "../i18n/t.js";

export function unsentDescription(
  { ownerId, ownerName, dishCount, lineCount }: UnsentDraft,
  personId: string,
): string {
  const count = dishCount ?? lineCount;
  return personId !== "" && ownerId === personId
    ? countText(count, "floor.unsent_yours", "floor.unsent_yours_one")
    : named(
        ownerName,
        countText(count, "floor.unsent_owner", "floor.unsent_owner_one"),
        countText(count, "floor.unsent", "floor.unsent_one"),
      );
}
