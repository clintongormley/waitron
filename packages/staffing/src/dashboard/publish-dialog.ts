import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { namedConflict } from "./rota-conflicts.js";
import { dateLabel } from "./format.js";
import { shiftTime } from "./rota-format.js";
import { weekCounts } from "./rota-model.js";
import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import type { RotaWeek } from "../staffing-types.js";
import { breachText } from "./rota-warnings.js";
import { t, countWords } from "./strings.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
export function publishIssues(week: RotaWeek) {
  const counts = weekCounts(week, { kind: "everyone" });
  const openDays = week.days.filter((day) => !day.specialDay || day.hasHours);
  if (openDays.length !== week.days.length)
    counts.unfilled = weekCounts({ ...week, days: openDays }, { kind: "everyone" }).unfilled;
  const issues = (["unfilled", "partly", "over"] as const)
    .filter((k) => counts[k])
    .map((k) => countWords(k, counts[k]));
  for (const shift of week.shifts) {
    const words = namedConflict(week, shift.personId, shift);
    if (words) issues.push([dateLabel(shift.businessDay), shiftTime(shift), words].join(" · "));
  }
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
    return html`<wt-dialog
      .open=${this.open}
      heading=${t("staffing.rota.publish")}
      .dismissible=${!this.busy}
      @wt-close=${() => this.#back()}
    >
      ${this.notice}
      <ul>
        ${issues.map((issue) => html`<li>${issue}</li>`)}
        ${this.breaches.map((b) => html`<li>${this.week.people.find((p) => p.personId === b.personId)?.name}: ${breachText(b)}</li>`)}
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
          ?disabled=${this.busy || this.waiting}
          @click=${() => {
            if (!this.busy && !this.waiting)
              this.dispatchEvent(new CustomEvent("publish", { bubbles: true, composed: true }));
          }}
          >${t(issues.length || this.breaches.length ? "staffing.rota.publish_anyway" : "staffing.rota.publish")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}
