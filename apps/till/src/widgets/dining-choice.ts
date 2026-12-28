import { html } from "lit";
import type { Dining } from "@waitron/shared";
import type { DiningChoice, ZoneDining } from "../api/menu-api.js";
import { t } from "../i18n/t.js";

/** What an order screen shows of the way an order sells: a switch, a label, or nothing. */
export type DiningShown = { dining: Dining; switchable: boolean } | null;

/** A saved order's switch answer not read yet: its own way is unknown, so nothing is shown. */
export type UnreadDiningChoice = "unread";

/**
 * `choice` is the server's for a saved order and null for an unsaved draft. Only whether the switch
 * is offered comes from the department; a label always names the order's own way.
 */
export function diningShown(
  dining: Dining,
  choice: DiningChoice | UnreadDiningChoice | null,
  start: ZoneDining | null,
): DiningShown {
  if (choice === "unread") return null;
  if (choice === "open" || (choice === null && start?.policy === "till_choice"))
    return { dining, switchable: true };
  if (dining === "eat_in" && (start === null || start.policy === "eat_in")) return null;
  return { dining, switchable: false };
}

export function diningLabel(dining: Dining) {
  return dining === "takeaway"
    ? html`<span class="chip tone-primary" data-dining-label>${t("dining.takeaway")}</span>`
    : html`<span class="chip" data-dining-label>${t("dining.eat_in")}</span>`;
}
