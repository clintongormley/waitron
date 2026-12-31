import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatCalendarCellParts, formatDayNumber } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import type { Cost } from "@waitron/workforce";
import type { RotaWeek } from "../staffing-types.js";
import { dateLabel } from "./format.js";
import { money, exclusion } from "./rota-cost.js";
import { rotaWeekTitle } from "./rota-date-title.js";
import type { Show } from "./rota-model.js";
import "./rota-popup.js";
import type { RotaPopup } from "./rota-popup.js";
import { t, tf } from "./strings.js";

export const costFigureStyles = css`
  .cost {
    min-block-size: var(--wt-tap-min);
    min-inline-size: var(--wt-tap-min);
    text-align: start;
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    text-decoration: underline dotted;
    text-underline-offset: var(--wt-space-1);
  }
  :host([grid]) .cost,
  .cost.grid {
    display: block;
    margin-block: calc(-1 * var(--wt-space-2));
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    font-variant-numeric: tabular-nums;
  }
`;

@customElement("rota-figure")
export class RotaFigure extends LitElement {
  static override styles = [
    baseStyles,
    costFigureStyles,
    css`
      :host {
        display: block;
      }
      :host([phone]) {
        display: grid;
        grid-template-columns: 1fr auto;
        align-items: center;
        text-align: start;
        column-gap: var(--wt-space-2);
      }
      small {
        grid-column: 1/-1;
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      :host([phone]) .cost {
        text-align: end;
      }
      .cost + small {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      small:last-of-type {
        margin-block-end: var(--wt-space-3);
      }
      rota-popup {
        text-align: start;
        font-weight: var(--wt-font-weight-normal);
      }
    `,
  ];
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) show!: Show;
  @property({ attribute: false }) cost!: Cost;
  @property() day?: string;
  @property({ type: Boolean }) phone = false;
  @query("rota-popup") private popup!: RotaPopup;

  override render() {
    const omitted = this.cost.leftOut;
    const people = omitted.length
      ? [
          ...this.week.people,
          ...this.week.shifts.flatMap(({ personId, inactiveName }) =>
            inactiveName ? [{ personId, name: inactiveName }] : [],
          ),
        ]
      : this.week.people;
    const exclusions =
      this.phone && !this.day
        ? omitted.length > 2
          ? html`<small>${tf("staffing.cost.without", { count: String(omitted.length) })}</small>`
          : omitted.map((item) => html`<small>${exclusion(item, people)}</small>`)
        : nothing;
    if (!this.cost.totalCents) return exclusions;
    const amount = money(this.cost.totalCents);
    const locale = currentLocale();
    const around = this.day && formatCalendarCellParts(this.day, locale, false);
    const date =
      around && this.day ? around.before + formatDayNumber(this.day, locale) + around.after : "";
    const title = this.day ? dateLabel(this.day) : rotaWeekTitle(this.week.week);
    const label = date ? tf("staffing.cost.day", { date }) : t("staffing.cost.week");
    return html`${this.day ? nothing : this.phone ? label : t("staffing.cost.total")}
      <button
        class="cost"
        aria-label=${label + ", " + amount}
        @click=${(event: Event) => this.popup.show(event.currentTarget as HTMLElement)}
      >
        ${amount}
      </button>
      ${exclusions}
      <rota-popup .heading=${label}>
        <strong>${title}</strong>
        <div class="cost-context">
          ${t("staffing.cost.total")} ·
          ${this.show.kind === "area" ? this.show.name : t("staffing.rota.everyone")}
        </div>
        <rota-cost .people=${people} .cost=${this.cost}></rota-cost>
      </rota-popup>`;
  }
}
