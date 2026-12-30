import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { formatTimeRange } from "@waitron/shared";
import { areaName, conflicts, otherShift } from "./rota-conflicts.js";
import { dateLabel } from "./format.js";
import { shiftTime } from "./rota-format.js";
import { shiftOf } from "./rota-cards.js";
import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import type { RotaWeek } from "../staffing-types.js";
import { breachText } from "./rota-warnings.js";
import { t, countWords } from "./strings.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
export function publishIssues(week: RotaWeek) {
  const groups: { unfilled: string[]; partly: string[]; over: string[] } = {
    unfilled: [],
    partly: [],
    over: [],
  };
  const name = (id: string) => week.people.find((p) => p.personId === id)?.name;
  for (const day of week.days)
    for (const { area, match } of day.areas) {
      const line = (role: string | null, times: string, person?: string) =>
        [
          dateLabel(day.businessDay),
          areaName(week, area),
          week.staffRoles.find((r) => r.id === role)?.name,
          times,
          person,
        ]
          .filter(Boolean)
          .join(" · ");
      for (const { slot, status } of match.slots) {
        const times = formatTimeRange(slot.startsAt, slot.endsAt);
        if (status.kind === "unfilled") groups.unfilled.push(line(slot.staffRoleId, times));
        if (status.kind === "partly_uncovered")
          groups.partly.push(
            line(slot.staffRoleId, times, name(shiftOf(week, status.shiftId).personId)),
          );
      }
      for (const id of match.over) {
        const shift = shiftOf(week, id);
        groups.over.push(line(shift.staffRoleId, shiftTime(shift), name(shift.personId)));
      }
    }
  const list = (lines: string[]) =>
    html`<ul>
      ${lines.map((line) => html`<li>${line}</li>`)}
    </ul>`;
  const issues = (["unfilled", "partly", "over"] as const)
    .filter((k) => groups[k].length)
    .map((k) => html`<strong>${countWords(k, groups[k].length)}</strong>${list(groups[k])}`);
  const warnings: string[] = [];
  for (const shift of week.shifts) {
    const { leave, overlapping } = conflicts(week, shift.personId, shift);
    const line = (words: string) =>
      [dateLabel(shift.businessDay), name(shift.personId), otherShift(week, shift), words]
        .filter(Boolean)
        .join(" · ");
    if (leave) warnings.push(line(t("staffing.rota.leave")));
    for (const other of overlapping)
      if (shift.shiftId < other.shiftId) warnings.push(line(otherShift(week, other)));
  }
  if (warnings.length) issues.push(list(warnings));
  return issues;
}

@customElement("rota-publish-dialog")
export class PublishDialog extends LitElement {
  static override styles = [baseStyles, firstReadNoticeStyles];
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
    const issues = this.open ? publishIssues(this.week) : [];
    return html`<wt-modal
      size="compact"
      .open=${this.open}
      heading=${t("staffing.rota.publish")}
      .dismissible=${!this.busy}
      @wt-close=${() => this.#back()}
    >
      ${this.notice} ${issues}
      <ul>
        ${this.breaches.map((b) => html`<li>${this.week.people.find((p) => p.personId === b.personId)?.name} · ${breachText(b)}</li>`)}
      </ul>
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
