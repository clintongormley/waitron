import type { UnsentDraft } from "../api/drafts-api.js";
import { countText, named } from "../i18n/t.js";

export function unsentDescription(
  { ownerId, ownerName, lineCount }: Pick<UnsentDraft, "ownerId" | "ownerName" | "lineCount">,
  personId: string,
): string {
  return personId !== "" && ownerId === personId
    ? countText(lineCount, "floor.unsent_yours", "floor.unsent_yours_one")
    : named(
        ownerName,
        countText(lineCount, "floor.unsent_owner", "floor.unsent_owner_one"),
        countText(lineCount, "floor.unsent", "floor.unsent_one"),
      );
}
