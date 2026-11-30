import type { StringKey } from "../i18n/strings.js";
import type { WorkingOrderStore } from "./working-order.js";

/** What a refusal says while {@link WorkingOrderStore.holdEditsUntilLoad} holds the basket. */
export const heldRefusal = (store: WorkingOrderStore): StringKey =>
  store.editsHeldFor === "card_unanswered" ? "held.card_unanswered" : "held.reread_failed";
