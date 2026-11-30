import type { PartyAllergyRead } from "@waitron/module";
import type { BillSetMenuState } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { Draft as PartyDraft, SplitSources } from "../api/drafts-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { tabLinePortionKey } from "../state/portion-groups.js";
import { allergyGuestId } from "../widgets/party-allergy-mark.js";

/** What Split a table's rows are made from. */
export interface SplitInputs {
  read: SplitSources;
  bills: readonly PartyBill[];
  drafts: readonly PartyDraft[];
  personId: string;
  allergy: PartyAllergyRead["snapshot"] | null;
}

export function sameSplitInputs(a: SplitInputs, b: SplitInputs): boolean {
  return (
    a.read === b.read &&
    a.bills === b.bills &&
    a.drafts === b.drafts &&
    a.personId === b.personId &&
    a.allergy === b.allergy
  );
}

/** What the list of the bill's dishes and rows in Move dishes are grouped from. */
export interface DishSources {
  lines: readonly TabLine[];
  balance: BillBalance | null;
  allergy: PartyAllergyRead["snapshot"] | null;
  setMenus?: BillSetMenuState;
}

export function sameSources(a: DishSources, b: DishSources): boolean {
  return (
    a.lines === b.lines &&
    a.balance === b.balance &&
    a.allergy === b.allergy &&
    a.setMenus === b.setMenus
  );
}

/** The key that groups a bill's dishes as the screen lists them. Portions also differ by the
 * allergy mark the list prints of each. */
export function fallbackPortionKeys({
  lines,
  allergy,
}: Pick<DishSources, "lines" | "allergy">): (dish: TabLine) => string | null {
  return (dish) =>
    tabLinePortionKey(dish, lines, allergyGuestId(allergy, { kind: "working", id: dish.id }));
}
