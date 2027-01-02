import type { Cost } from "@waitron/workforce";
import "./rota-figure.js";
import type { RotaView } from "./rota-view.js";
import { staffingLink } from "./staffing-link.js";
import { todayStyles } from "./rota-today.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, fitButtonRow } from "@waitron/ui";
import { periodColourStyles } from "@waitron/venue-service/painter";

import type { RotaWeek, StaffRole } from "../staffing-types.js";
import { dateLabel, gridDayLabel } from "./format.js";
import { notInSlotCard, roleCards } from "./rota-cards.js";
import { paintTarget, rotaModel, type Show, type Target } from "./rota-model.js";
import { countWords, t, tf } from "./strings.js";

/** What a day's header says below the date: its attention in scope, in the warning colour, or
 *  Closed. */
export function dayNote(week: RotaWeek, show: Show, businessDay: string, today: string) {
  const special = week.days.find((d) => d.businessDay === businessDay)?.specialDay;
  const labels = html`${businessDay === today ? html` <span aria-current="date" class="today">${t("staffing.month.today")}</span>` : nothing}${special ? html`<small>${special.name}</small>` : nothing}`;
  const { counts, closed } = rotaModel(week, show).days.get(businessDay)!;
  if (closed) return html`${labels}<small>${t("staffing.rota.closed")}</small>`;
  const words = (["unfilled", "partly", "over"] as const)
    .filter((k) => counts[k] > 0)
    .map((k) => countWords(k, counts[k]))
    .join(" · ");
  return html`${labels}${words ? html`<small class="counts">${words}</small>` : nothing}`;
}

/** A day's header: the date, then what needs attention in scope, or Closed. */
export function dayHead(
  week: RotaWeek,
  show: Show,
  businessDay: string,
  today: string,
  cost?: Cost,
) {
  return html`<th scope="col" data-day-head=${businessDay}>
    ${gridDayLabel(businessDay)}${dayNote(week, show, businessDay, today)}
    ${cost ? html`<rota-figure grid day=${businessDay} .week=${week} .show=${show} .cost=${cost}></rota-figure>` : nothing}
  </th>`;
}

export function markCountTarget(target: HTMLElement) {
  target.setAttribute("data-count-target", "");
  target.addEventListener("blur", () => target.removeAttribute("data-count-target"), {
    once: true,
  });
  target.focus();
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Focuses a target's slot, card or day header, letting focus land on one that is not a button.
 *  False when the grid does not draw it. */
export function focusIn(root: ShadowRoot, target: Target, bySlot: boolean): boolean {
  const selector = target.header
    ? `[data-day-head="${target.businessDay}"]`
    : bySlot && target.slotKey
      ? `[data-slot="${target.slotKey}"]`
      : target.shiftId
        ? `[data-shift="${target.shiftId}"]`
        : undefined;
  const found = selector ? root.querySelector<HTMLElement>(selector) : null;
  if (!found) return false;
  if (found.tabIndex < 0) found.tabIndex = -1;
  markCountTarget(found);
  return true;
}

@customElement("rota-by-role")
export class RotaByRole extends LitElement {
  static override styles = [
    baseStyles,
    todayStyles,
    periodColourStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .scroll {
        --first-column: calc(var(--wt-tap-min) * 3);
        scroll-padding-inline-start: var(--first-column);
        overflow: auto;
        max-width: 100%;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      table {
        width: 100%;
        min-width: calc(var(--wt-tap-min) * 20);
        border-collapse: separate;
        border-spacing: 0;
        table-layout: fixed;
        font-size: var(--wt-font-size-sm);
      }
      td {
        height: 1px;
      }
      th,
      td {
        padding: var(--wt-space-2);
        border-inline-end: 1px solid var(--wt-color-border);
        border-block-end: 1px solid var(--wt-color-border);
        vertical-align: top;
        text-align: start;
        overflow-wrap: anywhere;
      }
      th {
        background: var(--wt-color-surface);
        font-weight: var(--wt-font-weight-bold);
      }
      th[scope="row"],
      thead th:first-child {
        position: sticky;
        inset-inline-start: 0;
        width: var(--first-column);
        z-index: 1;
      }
      .card {
        min-height: var(--wt-tap-min);
        display: block;
        width: 100%;
        padding: var(--wt-space-2);
        margin-block-end: var(--wt-space-1);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
      }
      td .card:has(small.danger, small.warning) {
        padding-inline: var(--wt-space-1);
      }
      .card[data-kind="filled"] {
        border-inline-start: var(--wt-space-1) solid var(--wt-color-success);
      }
      .card[data-kind="partly_uncovered"],
      .card[data-kind="over"] {
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
      }
      .card[data-kind="unfilled"] {
        align-content: center;
        border: 1px dashed var(--wt-color-warning);
        background: var(--wt-color-surface);
        color: var(--wt-color-warning);
      }
      a.card {
        color: inherit;
        text-decoration: none;
      }
      a.card,
      button.card {
        cursor: pointer;
      }
      .cell {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: var(--wt-tap-min);
      }
      .add {
        flex: 1;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2);
        border: 1px dashed var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: transparent;
        color: var(--wt-color-text-muted);
        font: inherit;
        text-align: start;
        cursor: pointer;
      }
      a.card:focus-visible,
      button:focus-visible,
      [tabindex="-1"]:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      [data-count-target] {
        scroll-margin: var(--wt-space-1);
        scroll-margin-bottom: calc(var(--wt-space-1) + var(--rota-foot-height, 0px));
      }
      :focus[data-count-target] {
        outline: var(--wt-state-outline);
        outline-offset: var(--wt-focus-offset);
      }
      th:focus[data-count-target] {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      small {
        font-size: var(--wt-font-size-sm);
        display: block;
        color: var(--wt-color-text-muted);
      }
      small.counts,
      small.warning {
        color: var(--wt-color-warning);
      }
      .danger {
        color: var(--wt-color-danger);
      }
      .note {
        font-size: var(--wt-font-size-sm);
      }
      .hours {
        font-weight: var(--wt-font-weight-normal);
      }
      .cell > .danger + .add {
        margin-block-start: var(--wt-space-1);
      }
      .swatch {
        display: inline-block;
        width: var(--wt-space-2);
        height: var(--wt-space-2);
        margin-inline-end: var(--wt-space-1);
        border-radius: var(--wt-radius-sm);
        background: var(--period-fill);
      }
    `,
  ];
  @property({ attribute: false }) dayCosts?: Record<string, Cost>;
  @property() today = "";
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) breaches: RosterBreach[] = [];
  @property({ attribute: false }) show!: Show;
  @property({ type: Boolean }) editable = false;
  focusTarget(target: Target): boolean {
    return focusIn(this.renderRoot as ShadowRoot, target, true);
  }
  #add(day: string, role: StaffRole) {
    const areas = rotaModel(this.week, this.show, "role").roleAreas.get(role.id)!;
    this.dispatchEvent(
      new CustomEvent("add-shift", {
        detail: {
          businessDay: day,
          area: areas.size === 1 ? areas.values().next().value : undefined,
          staffRoleId: role.id,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #cell(role: StaffRole, day: RotaWeek["days"][number]) {
    return html`<div class="cell">
      ${roleCards(this, day, role.id)}${
        this.editable
          ? html`<button
              class="add"
              data-test="cell-add"
              aria-label=${tf("staffing.rota.add_label_area", { role: role.name, day: dateLabel(day.businessDay) })}
              @click=${() => this.#add(day.businessDay, role)}
            >
              ${t("staffing.rota.add_here")}
            </button>`
          : nothing
      }
    </div>`;
  }
  override render() {
    if (!this.week || !this.show) return nothing;
    return html`<div
      class="scroll"
      data-test="grid-scroll"
      tabindex="0"
      role="region"
      aria-label=${t("staffing.rota.tab")}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">${t("staffing.rota.staff_role")}</th>
            ${this.week.days.map((d) => dayHead(this.week, this.show, d.businessDay, this.today, this.dayCosts?.[d.businessDay]))}
          </tr>
        </thead>
        <tbody>
          ${rotaModel(this.week, this.show, "role").roles.map(
            (role) =>
              html`<tr>
                <th scope="row">
                  <span class="swatch" data-colour=${role.colour}></span>${role.name}
                </th>
                ${this.week.days.map((day) => html`<td>${this.#cell(role, day)}</td>`)}
              </tr>`,
          )}
          ${
            this.week.days.some((d) => d.notInSlot.length > 0)
              ? html`<tr>
                  <th scope="row">${t("staffing.rota.not_in_slot")}</th>
                  ${this.week.days.map(
                    (day) => html`<td>${day.notInSlot.map((n) => notInSlotCard(this, n))}</td>`,
                  )}
                </tr>`
              : nothing
          }
        </tbody>
      </table>
    </div>`;
  }
}

export function unpainted(
  read: RotaWeek,
  show: Show,
  day: string | undefined,
  host: Pick<RotaView, "canWriteStaffing" | "canOpenStaffing" | "open">,
  everyone: () => void,
) {
  const target = paintTarget(read, day);
  const words = { area: show.kind === "area" ? show.name : "", season: target?.name ?? "" };
  const label =
    target?.painter === "season"
      ? host.canWriteStaffing
        ? "staffing.rota.paint_week"
        : "staffing.day.show_week"
      : host.canWriteStaffing
        ? "staffing.day.edit_special"
        : "staffing.day.show_special";
  return html`<section class="unpainted" data-test="unpainted">
    <h3>
      ${show.kind === "area" ? tf("staffing.rota.unpainted_title", words) : t("staffing.rota.no_needs")}
    </h3>
    ${
      show.kind === "area"
        ? html`<p>
            ${tf(target?.painter === "season" ? "staffing.rota.unpainted_season" : "staffing.rota.unpainted_plain", words)}
          </p>`
        : nothing
    }
    <div class="button-row tools" ${fitButtonRow()}>
      ${
        target && host.canOpenStaffing
          ? staffingLink(
              {
                month: read.week.slice(0, 7),
                ...(show.kind === "area" ? { area: show.key } : {}),
                painter: target.painter,
                [target.painter]: target.id,
              },
              host.open,
              tf(label, { season: target.name, name: target.name }),
              "primary",
              "paint",
            )
          : nothing
      }
      ${
        show.kind === "area"
          ? html`<wt-button variant="secondary" data-test="show-everyone" @click=${everyone}
              >${t("staffing.rota.show_everyone")}</wt-button
            >`
          : nothing
      }
    </div>
  </section>`;
}
