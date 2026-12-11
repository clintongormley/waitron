import { html, nothing, type TemplateResult } from "lit";
import type { CurrentOrderGroup, ReleaseReminder } from "../api/kitchen-api.js";
import { clockTime, t } from "../i18n/t.js";
import { fireWarningAge, fireWarningWords, reminderDueAt } from "../state/release-reminder.js";
import { groupName } from "./group-name.js";

export function sentOrderReminder(
  group: CurrentOrderGroup,
  reminder: ReleaseReminder,
  now: number,
  courseNames: () => string,
  busy: boolean,
  command: (name: "fire-group" | "snooze-group" | "unsnooze-group", groupId: string) => void,
): TemplateResult | typeof nothing {
  const dueAt = reminderDueAt(reminder);
  if (dueAt === Number.POSITIVE_INFINITY) return nothing;
  const due = dueAt <= now;
  const names = due ? "" : courseNames();
  const label = groupName(group);
  const warning = due
    ? html`${fireWarningWords(reminder, "table.reminder_due")}&nbsp;<span class="reminder-age"
          >· ${fireWarningAge(dueAt, now)}</span
        >`
    : [label, names, t("table.reminder_at").replace("{time}", clockTime(dueAt))]
        .filter(Boolean)
        .join(" · ");
  return html`<div
    class="reminder"
    part=${due ? "held-reminder" : nothing}
    data-group-reminder=${due ? "due" : "waiting"}
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
    <span>${warning}</span>
    <div class="reminder-actions" ?hidden=${!due && group.remindAt === null}>
      ${
        group.remindAt === null
          ? nothing
          : html`<wt-button
              variant="secondary"
              data-reminder-unsnooze
              aria-label=${`${t("table.reminder_clear_snooze")} · ${label}`}
              ?disabled=${busy}
              @click=${() => command("unsnooze-group", group.id)}
              >${t("table.reminder_clear_snooze")}</wt-button
            >`
      }
      ${
        !due
          ? nothing
          : html`<wt-button
                variant="secondary"
                data-reminder-snooze
                ?disabled=${busy}
                @click=${() => command("snooze-group", group.id)}
                >${t("table.reminder_snooze").replace("{n}", "5")}</wt-button
              >
              <wt-button
                variant=${busy ? "secondary" : "primary"}
                data-reminder-fire
                aria-label=${`${t("table.group_fire")} · ${label}`}
                ?disabled=${busy}
                @click=${() => command("fire-group", group.id)}
                >${t("table.group_fire")}</wt-button
              >`
      }
    </div>
  </div>`;
}
