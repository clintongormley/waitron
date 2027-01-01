import { underName, type TimeOff } from "./rota-time-off.js";
import type { Cost } from "@waitron/workforce";
import { contractHours, personMenu, personPopup } from "./rota-person-menu.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import type { RotaWeek } from "../staffing-types.js";
import { RotaByRole, dayNote, focusIn } from "./rota-by-role.js";
import {
  dailyBreaches,
  notInSlotCard,
  roleCards,
  leaveLabel,
  personDayShifts,
  personShiftCard,
  warnings,
  weekHours,
} from "./rota-cards.js";
import { dateLabel } from "./format.js";
import { hours } from "./rota-format.js";
import {
  layoutFor,
  rotaModel,
  type Layout,
  peopleInOrder,
  type Show,
  type Target,
} from "./rota-model.js";
import { t, tf } from "./strings.js";

type Day = RotaWeek["days"][number];

/** The phone's one day of the rota: an area's staff role groups, or a block per person. */
@customElement("rota-day")
export class RotaDay extends LitElement {
  static override styles = [
    ...RotaByRole.styles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .date-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }
      h3,
      h4 {
        margin: 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      section {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      h4 {
        margin-block-end: var(--wt-space-2);
      }
      .off {
        color: var(--wt-color-text-muted);
        margin-block: var(--wt-space-3) 0;
      }
      .person-row {
        position: relative;
      }
      .person-row wt-row-actions {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
      }
      .person-row:has(wt-row-actions) .person-label {
        display: block;
        padding-inline-end: var(--wt-tap-min);
      }
      .person {
        min-width: 0;
        overflow-wrap: anywhere;
        display: block;
        width: 100%;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) 0;
        margin-block-end: var(--wt-space-1);
        border: 0;
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        text-align: start;
      }
      button.person {
        cursor: pointer;
      }
      .person .add {
        margin-block-start: var(--wt-space-2);
        align-content: center;
      }
      .person small {
        font-weight: var(--wt-font-weight-normal);
      }
    `,
  ];
  @property({ attribute: false }) dayCost?: Cost;
  @property() today = "";
  @property({ attribute: false }) rules?: import("@waitron/workforce/work-rules").WorkRulesData;
  @property({ attribute: false }) timeOff?: TimeOff;
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) show!: Show;
  @property() layout?: Layout;
  @property() businessDay = "";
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
    return focusIn(
      this.renderRoot as ShadowRoot,
      target,
      (this.layout ?? layoutFor(this.show)) === "role",
    );
  }
  #role(day: Day) {
    const groups = rotaModel(this.week, this.show, "role")
      .roles.map((role) => ({ role, cards: roleCards(this, day, role.id) }))
      .filter((g) => g.cards.length);
    return html`${this.editable && this.canAdd ? html`<button class="add" @click=${() => this.dispatchEvent(new CustomEvent("add-shift"))}>${t("staffing.rota.add_here")}</button>` : nothing}${groups.map(
      ({ role, cards }) =>
        html`<section data-role=${role.id}>
          <h4><span class="swatch" data-colour=${role.colour}></span>${role.name}</h4>
          ${cards}
        </section>`,
    )}${
      day.notInSlot.length > 0
        ? html`<section data-role="not-in-slot">
            <h4>${t("staffing.rota.not_in_slot")}</h4>
            ${day.notInSlot.map((n) => notInSlotCard(this, n))}
          </section>`
        : nothing
    }`;
  }
  #everyone(day: Day) {
    const rows = peopleInOrder(this.week, this.show).map((p) => ({
      p,
      shifts: personDayShifts(this.week, p.personId, day),
    }));
    const working = rows.filter((r) => r.shifts.length);
    const off = rows.filter((r) => !r.shifts.length);
    const row = ({ p, shifts }: (typeof rows)[number]) => {
      const time = contractHours(
        p,
        tf("staffing.rota.this_week", { hours: hours(p) }),
        this.canManage,
      );
      const label = html`<span class="person-label"
        >${p.name}${weekHours(time, this.week, this.breaches, p, this.canManage ? this.rules : undefined)}${underName(this.timeOff?.get(p.personId), this.week.week, this.today || this.week.week)}${leaveLabel(this.week, p.personId, day.businessDay)}</span
      >`;
      return html`<section data-person=${p.personId}>
        <div class="person-row">
          ${
            this.editable && this.canAdd
              ? html`<button
                  class="person"
                  data-test="person"
                  @click=${(e: Event) =>
                    this.dispatchEvent(
                      new CustomEvent("open-day", {
                        detail: {
                          personId: p.personId,
                          businessDay: day.businessDay,
                          anchor: e.currentTarget,
                        },
                        bubbles: true,
                        composed: true,
                      }),
                    )}
                >
                  ${label}<small class="add">${t("staffing.rota.add_here")}</small>
                </button>`
              : html`<div class="person" data-test="person-name">${label}</div>`
          }
          ${this.canManage ? personMenu(p, this) : nothing}
        </div>
        ${shifts.map((s) => personShiftCard(this, s))}
        ${warnings(this.week, dailyBreaches(this.breaches, p.personId, day.businessDay))}
      </section>`;
    };
    return html`${working.map(row)}${off.length ? html`<h4 class="off">${t("staffing.rota.not_working")}</h4>` : nothing}${off.map(row)}`;
  }
  override render() {
    const day = this.week?.days.find((d) => d.businessDay === this.businessDay);
    if (!day || !this.show) return nothing;
    return html`<div class="date-row">
        <h3 data-day-head=${day.businessDay}>
          ${dateLabel(day.businessDay)}${dayNote(this.week, this.show, day.businessDay, this.today)}
        </h3>
        ${this.dayCost ? html`<rota-figure day=${day.businessDay} .week=${this.week} .show=${this.show} .cost=${this.dayCost}></rota-figure>` : nothing}
      </div>
      ${(this.layout ?? layoutFor(this.show)) === "role" ? this.#role(day) : this.#everyone(day)}${personPopup(this)}`;
  }
}
