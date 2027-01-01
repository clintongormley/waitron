import { costFigureStyles } from "./rota-figure.js";
import { underName, type TimeOff } from "./rota-time-off.js";
import type { Cost } from "@waitron/workforce";
import { contractHours, personCost, personMenu, personPopup } from "./rota-person-menu.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import type { RotaWeek } from "../staffing-types.js";
import { RotaByRole, dayHead, focusIn } from "./rota-by-role.js";
import { peopleInOrder, peopleShown, rotaModel, type Show, type Target } from "./rota-model.js";
import { dateLabel } from "./format.js";
import { hours } from "./rota-format.js";
import {
  dailyBreaches,
  leaveLabel,
  personDayShifts,
  personShiftCard,
  warnings,
  weekHours,
} from "./rota-cards.js";
import { t, tf } from "./strings.js";
export function noShiftsHint(read: RotaWeek, show: Show, narrow: boolean) {
  return read.areas.length &&
    peopleShown(read, show).length &&
    rotaModel(read, show).shiftCount === 0
    ? html`<p data-test="no-shifts-hint">
        ${t(narrow ? "staffing.rota.no_shifts_hint_phone" : "staffing.rota.no_shifts_hint")}
      </p>`
    : nothing;
}

@customElement("rota-by-person")
export class RotaByPerson extends LitElement {
  static override styles = [
    RotaByRole.styles,
    costFigureStyles,
    css`
      th small {
        font-weight: var(--wt-font-weight-normal);
      }

      .person-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
      }
      .person-row wt-row-actions {
        flex: none;
        margin-block: calc((1lh - var(--wt-tap-min)) / 2);
        margin-inline-end: calc(-1 * var(--wt-space-3));
      }
    `,
  ];
  @property({ attribute: false }) dayCosts?: Record<string, Cost>;
  @property() today = "";
  @property({ attribute: false }) show: Show = { kind: "everyone" };
  @property({ attribute: false }) rules?: import("@waitron/workforce/work-rules").WorkRulesData;
  @property({ attribute: false }) timeOff?: TimeOff;
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) breaches: RosterBreach[] = [];
  @property({ type: Boolean }) canSeePay = false;
  @property({ type: Boolean }) costFailed = false;
  @property({ attribute: false }) peopleCosts?: Record<string, Cost>;
  @state() weeklyPerson?: string;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) editable = false;
  /** False when the venue has no active area, since a shift needs one. */
  @property({ attribute: false }) canAdd = true;
  focusTarget(target: Target): boolean {
    return focusIn(this.renderRoot as ShadowRoot, target, false);
  }
  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  override render() {
    if (!this.week) return nothing;
    return html`<div
      class="scroll"
      data-test="grid-scroll"
      tabindex="0"
      role="region"
      aria-label=${this.show.kind === "area" ? this.show.name : t("staffing.rota.everyone")}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">${t("staffing.shift.personId")}</th>
            ${this.week.days.map((d) => dayHead(this.week, this.show, d.businessDay, this.today, this.dayCosts?.[d.businessDay]))}
          </tr>
        </thead>
        <tbody>
          ${peopleInOrder(this.week, this.show).map(
            (p) =>
              html`<tr data-person=${p.personId}>
                <th scope="row">
                  <div class="person-row">
                    <span>${p.name}</span>${this.canManage ? personMenu(p, this, "start") : nothing}
                  </div>
                  ${weekHours(contractHours(p, hours(p), this.canManage), this.week, this.breaches, p, this.canManage ? this.rules : undefined)}
                  ${underName(this.timeOff?.get(p.personId), this.week.week, this.today || this.week.week)}
                  ${personCost(p, this)}
                </th>
                ${this.week.days.map((day) => {
                  const shifts = personDayShifts(this.week, p.personId, day);
                  return html`<td data-day=${day.businessDay}>
                    <div class="cell">
                      ${leaveLabel(this.week, p.personId, day.businessDay)}
                      ${shifts.map((s) => personShiftCard(this, s))}
                      ${warnings(this.week, dailyBreaches(this.breaches, p.personId, day.businessDay))}
                      ${
                        this.editable && this.canAdd
                          ? html`<button
                              class="add"
                              data-test="day-add"
                              aria-label=${tf("staffing.rota.add_label_person", { name: p.name, day: dateLabel(day.businessDay) })}
                              @click=${(e: Event) =>
                                this.emit("open-day", {
                                  personId: p.personId,
                                  businessDay: day.businessDay,
                                  anchor: e.currentTarget,
                                })}
                            >
                              ${t("staffing.rota.add_here")}
                            </button>`
                          : nothing
                      }
                    </div>
                  </td>`;
                })}
              </tr>`,
          )}
        </tbody>
      </table>
      ${personPopup(this)}
    </div>`;
  }
}
