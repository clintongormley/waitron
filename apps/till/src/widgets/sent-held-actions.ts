import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { CurrentOrderGroup } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import { groupName } from "./group-name.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";

export interface HeldOrder {
  scope: string;
  billId: string;
  revision: number;
  ids: string[];
}

export const sameHeldOrder = (current: HeldOrder | undefined, expected: HeldOrder): boolean =>
  current !== undefined &&
  current.scope === expected.scope &&
  current.billId === expected.billId &&
  current.revision === expected.revision &&
  current.ids.length === expected.ids.length &&
  current.ids.every((id, index) => id === expected.ids[index]);

/** A held course heading's Fire, left to the reminder with `fireInReminder`, and, while `expected`
 * holds more than one course, its More menu moving it earlier or later. */
export function sentHeldActions(
  group: CurrentOrderGroup,
  name: string,
  expected: HeldOrder,
  fireInReminder: boolean,
  busy: boolean,
  fire: (groupId: string) => void,
  reorder: (expected: HeldOrder, groupId: string, to: number) => void,
): TemplateResult {
  const label = name || groupName(group);
  const index = expected.ids.indexOf(group.id);
  const fireAction = fireInReminder
    ? nothing
    : html`<wt-button
        slot="end"
        variant="secondary"
        data-group-fire=${group.id}
        ?disabled=${busy}
        aria-label=${`${t("table.group_fire")} · ${label}`}
        @click=${() => fire(group.id)}
        >${t("table.group_fire")}</wt-button
      >`;
  return html`${
    expected.ids.length < 2
      ? nothing
      : keyed(
          JSON.stringify(expected),
          html`<wt-row-actions
            slot="end"
            data-group-more=${group.id}
            label=${`${t("shell.more")} · ${label}`}
          >
            ${
              index > 0
                ? html`<wt-button
                    icon="menu-up"
                    data-group-earlier
                    ?disabled=${busy}
                    @click=${() => reorder(expected, group.id, index - 1)}
                    >${t("table.group_earlier")}</wt-button
                  >`
                : nothing
            }
            ${
              index < expected.ids.length - 1
                ? html`<wt-button
                    icon="menu-down"
                    data-group-later
                    ?disabled=${busy}
                    @click=${() => reorder(expected, group.id, index + 1)}
                    >${t("table.group_later")}</wt-button
                  >`
                : nothing
            }
          </wt-row-actions>`,
        )
  }
  ${fireAction}`;
}
