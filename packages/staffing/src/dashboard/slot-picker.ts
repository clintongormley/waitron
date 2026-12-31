import { rotaWeekTitle } from "./rota-date-title.js";
import type { PlannedShift } from "@waitron/workforce/roster-validation";
import { pickerBalance, type TimeOff } from "./rota-time-off.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { formatTimeRange } from "@waitron/shared";
import type { RotaRules } from "./rota-warnings.js";
import { limitSentence } from "@waitron/workforce/dashboard/limit-text";
import {
  rotaBreachText,
  breachTone,
  candidateWarnings,
  rosterBaseline,
  rulesFirst,
} from "./rota-warnings.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { areaKey, type Slot } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { conflict } from "./rota-conflicts.js";
import { hours } from "./rota-format.js";
import { dateLabel } from "./format.js";
import { t } from "./strings.js";
import "@waitron/ui/src/components/wt-button.js";

/** "Fri 4 Dec · Sous chef · 09:00–17:00" */
export function slotHeading(week: RotaWeek, slot: Slot): string {
  const role = week.staffRoles.find((r) => r.id === slot.staffRoleId)!;
  return `${dateLabel(slot.businessDay)} · ${role.name} · ${formatTimeRange(slot.startsAt, slot.endsAt)}`;
}

@customElement("slot-picker")
export class SlotPicker extends LitElement {
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        max-width: calc(var(--wt-tap-min) * 8);
      }
      .foot {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .foot [data-test="cancel"] {
        margin-inline-start: auto;
      }
      .title {
        margin: 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      .sub {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      button {
        display: block;
        width: 100%;
        text-align: start;
        font: inherit;
        color: var(--wt-color-text);
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        padding: var(--wt-space-2);
        margin-block-end: var(--wt-space-2);
        cursor: pointer;
        overflow-wrap: anywhere;
      }
      button[data-busy] {
        background: var(--wt-color-bg);
        color: var(--wt-color-text-muted);
      }
      button:hover {
        border-color: var(--wt-color-primary);
      }
      button:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      button:disabled {
        cursor: wait;
      }
      small {
        font-size: var(--wt-font-size-sm);
        display: block;
        color: var(--wt-color-text-muted);
      }
      small.warning {
        color: var(--wt-color-warning);
      }
      small.danger,
      small.over {
        color: var(--wt-color-danger);
      }
    `,
  ];
  @property({ attribute: false }) timeOff?: TimeOff;
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) pickedSlot!: Slot;
  @property() today?: string;
  @property({ attribute: false }) around?: readonly PlannedShift[];
  @property({ attribute: false }) rules: RotaRules | null = null;
  @property({ type: Boolean }) busy = false;
  @property() error = "";
  @property({ type: Boolean, attribute: false }) showCancel = false;
  @state() private everyone = false;
  override render() {
    if (!this.week || !this.pickedSlot) return nothing;
    const holders = this.week.people.filter((p) =>
      p.staffRoleIds.includes(this.pickedSlot.staffRoleId),
    );
    const people = this.everyone
      ? [
          ...holders,
          ...this.week.people.filter((p) => !p.staffRoleIds.includes(this.pickedSlot.staffRoleId)),
        ]
      : holders;
    const area = this.week.areas.find((a) => areaKey(a.area) === areaKey(this.pickedSlot.area))!;
    const day = this.pickedSlot.businessDay;
    const weekday = new Date(day).getUTCDay();
    const preferences = this.rules?.limits.filter(
      (l) =>
        l.kind === "prefers" &&
        l.startsAt === null &&
        l.weekdays.includes(weekday) &&
        (!l.fromDate || l.fromDate <= day) &&
        (!l.untilDate || l.untilDate >= day),
    );
    const baseline = this.rules ? rosterBaseline(this.week, this.rules, this.around) : undefined;
    // The popup it sits in carries this text as its heading, which is what a screen reader hears.
    return html`<div>
      <p class="title" data-test="picker-title" aria-hidden="true">
        ${slotHeading(this.week, this.pickedSlot)}
      </p>
      <p class="sub" data-test="picker-sub">${area.name}</p>
      ${!holders.length ? emptyReadMessage(t("staffing.rota.no_holders")) : nothing}
      ${people.map((p) => {
        const preferred = preferences?.find((l) => l.personId === p.personId);
        const status = conflict(this.week, p.personId, this.pickedSlot, true);
        const warnings = candidateWarnings(
          this.week,
          this.pickedSlot,
          p.personId,
          this.rules,
          baseline,
          this.around,
          this.today,
        );
        const severalWeeks = warnings.filter((b) => b.kind === "days_off").length > 1;
        return html`<button
          data-person=${p.personId}
          ?data-busy=${!!status}
          ?disabled=${this.busy}
          @click=${() => {
            if (!this.busy)
              this.dispatchEvent(
                new CustomEvent("choose", {
                  detail: { personId: p.personId },
                  bubbles: true,
                  composed: true,
                }),
              );
          }}
        >
          <strong>${p.name}</strong> ·
          ${p.staffRoleIds.map((id) => this.week.staffRoles.find((r) => r.id === id)?.name).join(", ")}<small
            >${status || t("staffing.rota.free")} · ${hours(p)}</small
          >
          ${pickerBalance(this.timeOff?.get(p.personId))}
          ${rulesFirst(warnings).map((b) => {
            const dated = b.kind === "days_off" && (severalWeeks || b.weekStart !== this.week.week);
            return html`<small class=${b.kind === "limit" ? breachTone(b) : "over"}
              >${dated ? rotaWeekTitle(b.weekStart) + " · " : ""}${rotaBreachText(this.week, b)}</small
            >`;
          })}
          ${preferred ? html`<small>${limitSentence([preferred])}</small>` : nothing}
        </button>`;
      })}
      ${formMessage(this.error)}
      <div class="foot">
        ${
          this.everyone
            ? nothing
            : html`<wt-button
                variant="link"
                data-test="show-everyone"
                ?disabled=${this.busy}
                @click=${() => {
                  this.everyone = true;
                }}
                >${t("staffing.rota.show_everyone")}</wt-button
              >`
        }
        ${
          this.showCancel
            ? html`<wt-button
                variant="secondary"
                data-test="cancel"
                ?disabled=${this.busy}
                @click=${() => this.dispatchEvent(new CustomEvent("close-picker", { bubbles: true, composed: true }))}
                >${t("staffing.role.cancel")}</wt-button
              >`
            : nothing
        }
      </div>
    </div>`;
  }
}
