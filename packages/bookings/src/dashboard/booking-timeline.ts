import { bookingTableNames, formatClockTime } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import type { BookingActions } from "./booking-actions.js";
import { allergyText, bookingTimeText, isLate } from "./booking-row.js";
import { keepsTables, shownTables } from "./booking-tables-field.js";
import type { TablesDay } from "./client.js";
import { bookingStatusName, guestsText, t, tf } from "./strings.js";
import { openingPeriod, timelineLayout } from "./timeline-layout.js";

export function serviceRooms({ rooms, bookings }: TablesDay) {
  return rooms.filter(
    (room) =>
      room.periods.length > 0 &&
      (room.periods.some((p) => p.zones.some((zone) => zone.tables.length > 0)) ||
        bookings.some((b) => b.departmentId === room.id && keepsTables(b))),
  );
}

@customElement("wt-booking-timeline")
export class BookingTimeline extends LitElement {
  @property({ attribute: false }) day!: TablesDay;
  @property({ attribute: false }) actions!: BookingActions;
  readonly #openedAt = Date.now();
  @property({ attribute: false }) selected?: string;
  @property({ attribute: false }) onSelect!: (value: string) => void;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .scroll {
        overflow: auto;
        max-block-size: 65dvh;
        isolation: isolate;
        --table-width: calc(var(--wt-font-size-md) * 124 / 14);
        --lane-height: calc(var(--wt-font-size-md) * 52 / 14);
        scroll-padding: calc(var(--wt-font-size-sm) * 4) 0 0 var(--table-width);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        margin-top: var(--wt-space-5);
      }
      .scroll:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(var(--wt-focus-offset) * -1);
      }
      .name,
      .row:first-child > :first-child {
        border-inline-end: 1px solid var(--wt-color-border);
      }
      .row {
        display: grid;
        grid-template-columns: var(--table-width) 1fr;
        border-top: 1px solid var(--wt-color-border);
      }
      .row:first-child {
        position: sticky;
        top: 0;
        z-index: 3;
        border-top: 0;
        background: var(--wt-color-surface);
      }
      .name,
      .row:first-child > :first-child,
      .zone span {
        position: sticky;
        left: 0;
        z-index: 2;
        background: var(--wt-color-surface);
      }
      .zone span {
        background: var(--wt-color-bg);
        padding-inline: var(--wt-space-3);
      }
      .axis,
      .track {
        display: grid;
        grid-template-columns: repeat(var(--ticks), 1fr);
        position: relative;
      }
      .tick + .tick {
        border-left: 1px solid var(--wt-color-border);
      }
      .axis,
      .zone {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .axis span,
      .zone {
        padding: var(--wt-space-2);
      }
      .zone {
        padding-inline: 0;
        border-top: 1px solid var(--wt-color-border);
        background: var(--wt-color-bg);
        text-transform: uppercase;
        font-weight: bold;
      }
      .name {
        padding-inline: var(--wt-space-3);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-1);
        overflow-wrap: anywhere;
      }
      .name small {
        color: var(--wt-color-text-muted);
      }
      div.warning {
        margin-top: var(--wt-space-2);
        overflow-wrap: anywhere;
      }
      .warning {
        color: var(--wt-color-warning);
      }
      wt-row-actions {
        position: absolute;
        inset: 0;
        z-index: 1;
        display: block;
      }
      .face {
        position: relative;
        z-index: 1;
        width: 100%;
        height: 100%;
        font: inherit;
        font-size: var(--wt-font-size-sm);
        text-align: left;
        padding: var(--wt-space-2);
        border: 1px solid var(--wt-color-field-line);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-bg);
        color: var(--wt-color-text);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        gap: 0;
        align-items: stretch;
        justify-content: flex-start;
        line-height: 1.25;
        padding-block: var(--wt-space-1);
      }
      button.face {
        cursor: pointer;
      }
      .face > * {
        flex: none;
        white-space: nowrap;
        text-overflow: ellipsis;
        overflow: hidden;
      }
      .who {
        display: flex;
        gap: var(--wt-space-2);
      }
      .who strong {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .late {
        flex: none;
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-warning);
      }
      .allergies {
        color: var(--wt-color-danger);
      }
      .face[cut-start] {
        border-top-left-radius: 0;
        border-bottom-left-radius: 0;
      }
      .face[cut-end] {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
      }
      .face.warning {
        color: var(--wt-color-text);
        border-color: var(--wt-color-warning);
        background: var(--wt-color-notice-warning-tint);
      }
      button:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: -3px;
      }
    `,
  ];

  override render() {
    const { bookings, timeZone } = this.day;
    const rooms = serviceRooms(this.day);
    const choices = rooms.flatMap((room) =>
      room.periods.map((p) => ({
        ...p,
        room,
        value: JSON.stringify([room.id, p.startsAt, p.name]),
        label: rooms.length > 1 ? room.name + " · " + p.name : p.name,
      })),
    );
    choices.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    for (const choice of choices) {
      if (choice.room.periods.some((p) => p.name === choice.name && p.startsAt !== choice.startsAt))
        choice.label += " · " + formatClockTime(new Date(choice.startsAt), timeZone);
    }
    const current =
      choices.find((p) => p.value === this.selected) ?? openingPeriod(choices, this.#openedAt);
    if (!current) return nothing;
    const { room, startsAt, endsAt, value } = current;
    const start = Date.parse(startsAt);
    const ticks = Math.ceil((Date.parse(endsAt) - start) / 1800000);
    const axis = Array.from({ length: ticks }, (_, i) =>
      formatClockTime(new Date(start + i * 1800000), timeZone),
    );
    const active = bookings.filter(keepsTables);
    const { rows, blocks } = timelineLayout(
      current,
      current.zones,
      active.filter((b) => b.departmentId === room.id),
    );
    const select = (e: CustomEvent<{ value: string }>) => this.onSelect(e.detail.value);
    return html`${
        choices.length === 1
          ? current.label
          : choices.length > 4
            ? html`<wt-combobox
                preserve-order
                hide-label
                label=${t("booking.time")}
                search="auto"
                searchPlaceholder=${t("booking.combobox_search")}
                noResultsLabel=${t("booking.combobox_no_results")}
                .options=${choices}
                .value=${value}
                @wt-change=${select}
              ></wt-combobox>`
            : html`<wt-segmented-control
                hide-label
                label=${t("booking.time")}
                .options=${choices}
                .value=${value}
                @wt-change=${select}
              ></wt-segmented-control>`
      }
      ${choices.map((choice) => {
        if (choice === current) return nothing;
        const count = active.filter(
          (b) =>
            b.departmentId === choice.room.id &&
            !shownTables(b).length &&
            Date.parse(b.arrivesAt!) < Date.parse(choice.endsAt) &&
            Date.parse(b.untilAt!) > Date.parse(choice.startsAt),
        ).length;
        if (!count) return nothing;
        const message =
          count === 1
            ? t("booking.unassigned_one")
            : tf("booking.unassigned_many", { count: String(count) });
        return html`<div class="warning">${choice.label} · ${message}</div>`;
      })}
      <div class="scroll" tabindex="0" role="region" aria-label=${t("booking.by_table")}>
        <div
          style=${styleMap({ "--ticks": String(ticks), minWidth: "calc(var(--table-width) + var(--ticks) * var(--wt-font-size-sm) * 6)" })}
        >
          <div class="row">
            <div></div>
            <div class="axis">${axis.map((time) => html`<span>${time}</span>`)}</div>
          </div>
          ${repeat(
            rows,
            ({ zone, table }) =>
              JSON.stringify([zone?.id, table?.ids, table?.ids.length ? null : table?.name]),
            ({ zone, table, lanes }, i) =>
              html` ${zone && rows[i - 1]?.zone !== zone ? html`<div class="zone"><span>${zone.name}</span></div>` : nothing}
                <div class="row">
                  <div class="name">
                    <strong class=${table ? "" : "warning"}
                      >${table?.name ?? t("booking.table_none")}</strong
                    >
                    ${table?.seats ? html`<small>${tf("booking.capacity", { count: String(table.seats) })}</small>` : nothing}
                  </div>
                  <div
                    class="track"
                    style=${styleMap({ height: blocks.some((block) => block.row <= i && i < block.row + block.span) ? `calc(var(--lane-height) * ${lanes})` : "calc(var(--wt-font-size-md) * 3)" })}
                  >
                    ${axis.map(() => html`<span class="tick"></span>`)}
                    ${repeat(
                      blocks.filter((b) => b.row === i),
                      (block) => block.booking.id,
                      ({ booking: b, start, end, lane, span, clash }) => {
                        const places = table
                          ? bookingTableNames(b.tables)
                          : t("booking.table_none");
                        const status = bookingStatusName(b.status);
                        const warning = clash ? tf("booking.double", { table: table!.name }) : "";
                        const late = isLate(b) ? t("booking.late") : "";
                        const allergies = allergyText(b);
                        const label = [
                          b.contactName,
                          late,
                          allergies,
                          guestsText(b),
                          places,
                          bookingTimeText(b),
                          status,
                          warning,
                        ]
                          .filter(Boolean)
                          .join(", ");
                        const height =
                          span === 1
                            ? 1
                            : rows.slice(i, i + span).reduce((sum, row) => sum + row.lanes, 0);
                        const cutStart = Date.parse(b.arrivesAt!) < Date.parse(startsAt);
                        const cutEnd = Date.parse(b.untilAt!) > Date.parse(endsAt);
                        const look = clash || !table ? "face warning" : "face";
                        const words = html`<span class="who"
                            ><strong>${b.contactName}</strong
                            >${late ? html` <span class="late">${late}</span>` : nothing}</span
                          >
                          <span
                            >${b.status === "requested" ? status + " · " : ""}${allergies ? html`<strong class="allergies">${allergies}</strong> · ` : nothing}${warning ? warning + " · " : ""}${guestsText(b)}${b.status === "booked" || b.status === "requested" ? "" : " · " + status}${b.tables.length > 1 ? " · " + places : ""}</span
                          >`;
                        const opener = html`<button
                          slot="opener"
                          type="button"
                          aria-label=${label}
                          aria-haspopup="menu"
                          aria-expanded="false"
                          ?cut-start=${cutStart}
                          ?cut-end=${cutEnd}
                          title=${label}
                          class=${look}
                        >
                          ${words}
                        </button>`;
                        const menu = this.actions.menu(b, "phone", opener);
                        return html`<div
                          class="block"
                          @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
                            (event.currentTarget as HTMLElement).querySelector(
                              'button[slot="opener"]',
                            )!.ariaExpanded = String(event.detail.open);
                          }}
                          style=${styleMap({
                            position: "absolute",
                            left: `calc(${(100 * start) / (ticks * 30)}% + 2px)`,
                            width: `calc(${(100 * (end - start)) / (ticks * 30)}% - 4px)`,
                            top: `calc(var(--lane-height) * ${lane} + 3px)`,
                            height: `calc(var(--lane-height) * ${height} + ${span - 1}px - 6px)`,
                          })}
                        >
                          ${
                            menu === nothing
                              ? html`<span
                                  role="img"
                                  aria-label=${label}
                                  ?cut-start=${cutStart}
                                  ?cut-end=${cutEnd}
                                  title=${label}
                                  class=${look}
                                  >${words}</span
                                >`
                              : menu
                          }
                        </div>`;
                      },
                    )}
                  </div>
                </div>`,
          )}
        </div>
      </div>`;
  }
}
