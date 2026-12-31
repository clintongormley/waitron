import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { formatTimeRange } from "@waitron/shared";
import { areaName, keepTimesTogether } from "./rota-conflicts.js";
import { dateLabel } from "./format.js";
import { missingContract } from "./rota-person-menu.js";
import { shiftTime } from "./rota-format.js";
import { personName, shiftOf } from "./rota-cards.js";
import { LitElement, html, css } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import type { RotaWeek } from "../staffing-types.js";
import { warningList, warningListStyles } from "./rota-warning-list.js";
import { t, countWords } from "./strings.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
export function publishIssues(week: RotaWeek, breaches: RosterBreach[] = []) {
  const groups: { unfilled: string[]; partly: string[]; over: string[] } = {
    unfilled: [],
    partly: [],
    over: [],
  };
  for (const day of week.days)
    for (const { area, match } of day.areas) {
      const line = (role: string | null, times: string, person?: string) =>
        [
          dateLabel(day.businessDay),
          times,
          areaName(week, area),
          week.staffRoles.find((r) => r.id === role)?.name,
          person,
        ]
          .filter(Boolean)
          .join(" · ");
      for (const { slot, status } of match.slots) {
        const times = formatTimeRange(slot.startsAt, slot.endsAt);
        if (status.kind === "unfilled") groups.unfilled.push(line(slot.staffRoleId, times));
        if (status.kind === "partly_uncovered")
          groups.partly.push(line(slot.staffRoleId, times, personName(week, status.shiftId)));
      }
      for (const id of match.over) {
        const shift = shiftOf(week, id);
        groups.over.push(line(shift.staffRoleId, shiftTime(shift), personName(week, id)));
      }
    }
  const list = (lines: string[]) =>
    html`<ul>
      ${lines.map((line) => html`<li>${keepTimesTogether(line)}</li>`)}
    </ul>`;
  const issues = (["unfilled", "partly", "over"] as const)
    .filter((k) => groups[k].length)
    .map(
      (k) =>
        html`<h3>${countWords(k, groups[k].length)}</h3>
          ${list(groups[k])}`,
    );
  issues.push(...warningList(week, breaches).list);
  if (!issues.length) return issues;
  const days = new Set(week.days.map((day) => day.businessDay));
  const scheduled = new Set(
    week.shifts.filter((shift) => days.has(shift.businessDay)).map((shift) => shift.personId),
  );
  for (const person of week.people) {
    if (missingContract(person) && scheduled.has(person.personId))
      issues.push(
        html`<div class="person-warnings">
          <strong>${person.name}</strong>
          <div class="missing">${t("staffing.rota.no_contract")}</div>
        </div>`,
      );
  }
  return issues;
}

@customElement("rota-publish-dialog")
export class PublishDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    warningListStyles,
    css`
      .missing {
        margin-top: var(--wt-space-1);
        color: var(--wt-color-text-muted);
      }
      h3 {
        margin: 0 0 var(--wt-space-1);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      h3 + ul {
        margin: 0 0 var(--wt-space-4);
        padding: 0;
        list-style: none;
        color: var(--wt-color-warning);
      }
      li {
        overflow-wrap: anywhere;
      }
      li + li {
        margin-top: var(--wt-space-1);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) breaches: RosterBreach[] = [];
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) notice: unknown;
  @property({ type: Boolean }) waiting = false;
  @property() error = "";
  #back() {
    if (!this.busy) this.dispatchEvent(new CustomEvent("back", { bubbles: true, composed: true }));
  }
  override render() {
    const issues = this.open ? publishIssues(this.week, this.breaches) : [];
    return html`<wt-modal
      size="compact"
      .open=${this.open}
      heading=${t("staffing.rota.publish")}
      .dismissible=${!this.busy}
      @wt-close=${() => this.#back()}
    >
      ${this.notice} ${issues}
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="back"
          ?disabled=${this.busy}
          @click=${() => this.#back()}
          >${t("staffing.rota.back")}</wt-button
        >
        <wt-button
          data-test="publish"
          variant="primary"
          ?disabled=${this.busy || this.waiting}
          @click=${() => {
            if (!this.busy && !this.waiting)
              this.dispatchEvent(new CustomEvent("publish", { bubbles: true, composed: true }));
          }}
          >${t(issues.length || this.breaches.length ? "staffing.rota.publish_anyway" : "staffing.rota.publish")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
