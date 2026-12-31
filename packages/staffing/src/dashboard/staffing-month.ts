import { todayNumber, todayStyles } from "./rota-today.js";
import { placeRotaNotice } from "./rota-notice.js";
import { staffingLink } from "./staffing-link.js";
import {
  formatCalendarCellParts,
  formatDayNumber,
  formatMonthTitle,
  formatWeekday,
} from "@waitron/shared";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { formatDayHeading } from "@waitron/venue-service/dashboard/hours-view";
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { QueryController, readFailure, currentLocale } from "@waitron/dashboard-kit";
import { baseStyles, periodStepper, periodStepperStyles, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-combobox.js";
import {
  addMonths,
  calendarArrowOffset,
  FIRST_MONTH,
  LAST_MONTH,
} from "@waitron/venue-service/dashboard/calendar-grid";
import {
  SPECIAL_DAY_LINE,
  seasonTints,
  seasonTintStyles,
} from "@waitron/venue-service/dashboard/season-tint";
import { rotaTitleCandidates } from "./rota-date-title.js";
import "@waitron/venue-service/dashboard/calendar-day-box";
import { areaOptions } from "./area-options.js";
import { areaKey } from "../slots.js";
import type { StaffingArea, StaffingMonth } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import { formatStaffingBlock, mondayFirst } from "./format.js";
import { t, tf } from "./strings.js";

type Day = StaffingMonth["days"][number];

const ALL = "all";

function sameSpecialDay(day: Day, neighbour: Day | undefined): boolean {
  return !!day.specialDay && day.specialDay.id === neighbour?.specialDay?.id;
}

/** The Rota's Month view: one month of whole Monday-to-Sunday weeks, each day listing the
 *  people needed per area as a bar and a number. ‹ › and the area picker move the Rota's address
 *  through `open`; the host passes the address back as `month` and `params`. */
@customElement("staffing-month")
export class StaffingMonthView extends LitElement {
  static override styles = [
    baseStyles,
    todayStyles,
    seasonTintStyles,
    firstReadNoticeStyles,
    periodStepperStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        container: staffing-month / inline-size;
        --staffing-month-gap: var(--wt-space-1);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-1);
        margin-block-end: var(--wt-space-2);
      }
      @container staffing-month (max-width: 560px) {
        .fixed-title {
          flex: 1 1 0;
          min-width: 0;
        }
        .head wt-combobox {
          flex-basis: 100%;
        }
      }
      .load-error {
        margin-block: var(--wt-space-3);
      }
      table {
        width: 100%;
        border-collapse: separate;
        border-spacing: var(--staffing-month-gap);
        table-layout: fixed;
      }
      th {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        color: var(--wt-color-text-muted);
        text-align: start;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      td {
        height: 1px;
        padding: 0;
        vertical-align: top;
      }
      .cell {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .day {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
        min-width: 0;
        min-height: calc(var(--wt-tap-min) * 2);
        padding: var(--wt-space-1);
        border: 1px solid var(--wt-color-border);
        border-block-start: var(--wt-space-1) solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-font-size-sm);
        text-align: start;
        overflow: hidden;
      }
      .run {
        background: var(--wt-color-surface);
        position: absolute;
        inset-block-start: 0;
        inset-inline: 0;
        block-size: var(--wt-space-1);
        border-block-start: var(--wt-space-1) solid ${unsafeCSS(SPECIAL_DAY_LINE)};
        box-sizing: border-box;
        border-radius: var(--wt-radius-sm);
        pointer-events: none;
      }
      .run[data-joins-next] {
        inset-inline-end: calc(-1 * var(--staffing-month-gap));
        border-start-end-radius: 0;
        border-end-end-radius: 0;
      }
      .run[data-joins-previous] {
        border-start-start-radius: 0;
        border-end-start-radius: 0;
      }
      button.day {
        width: 100%;
        cursor: pointer;
      }
      button.day:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      td[data-tint] .day {
        border-block-start-color: var(--season-tint-line);
      }
      td[data-outside] .day {
        background: var(--wt-color-bg);
        color: var(--wt-color-text-muted);
      }
      td[data-outside] .bar {
        opacity: 0.4;
      }
      td[data-closed] .day {
        background: var(--wt-color-day-closed);
        color: var(--wt-color-on-day-closed);
      }
      .top {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-1);
        min-width: 0;
      }
      .date {
        font-weight: var(--wt-font-weight-bold);
      }
      .special {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-palette-purple);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      td[data-closed] .special {
        color: inherit;
      }
      .week-state {
        height: auto;
        padding-block-start: var(--wt-space-2);
      }
      .week-state span {
        margin-inline-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }
      .unfilled {
        color: var(--wt-color-warning);
        font-size: var(--wt-font-size-sm);
        overflow-wrap: anywhere;
      }
      .line {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        min-width: 0;
      }
      /* The month's largest number draws a bar a third of the day's width. */
      .bar {
        flex: 0 0 auto;
        width: calc(var(--share) * 33%);
        min-width: var(--wt-space-1);
        height: var(--wt-space-2);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-palette-purple);
      }
      .bar[data-none] {
        min-width: 0;
      }
      .label {
        display: flex;
        min-width: 0;
        white-space: nowrap;
      }
      .name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .count {
        flex: none;
        white-space: pre;
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      /* A phone's width: the bar sits above its label, and today is marked on the number. */
      @container staffing-month (width < 560px) {
        table {
          --staffing-month-gap: calc(var(--wt-space-1) / 2);
        }
        .day {
          padding: var(--wt-space-1) calc(var(--wt-space-1) / 4);
        }
        .line {
          flex-direction: column;
          align-items: stretch;
          gap: 0;
        }
        .bar {
          width: calc(var(--share) * 100%);
        }
        .day[aria-current="date"] .date {
          ${todayNumber}
        }
        .today {
          ${visuallyHiddenStyles}
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: StaffingApi;
  /** The displayed month, YYYY-MM. */
  @property() month = "";
  @property() today = "";
  /** The address's words after `view/month`; `area` holds the chosen area's key. */
  @property({ attribute: false }) params: Readonly<Record<string, string>> = {};
  @property({ type: Boolean }) canWrite = false;
  @property({ type: Boolean }) canOpenRota = false;
  /** Moves the Rota's address. */
  @property({ attribute: false }) open!: (view: string, params: Record<string, string>) => void;
  @property({ attribute: false }) pickDate?: (day: string) => void;

  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private read?: StaffingMonth;
  @state() private loadError?: ReturnType<typeof readFailure>;
  /** The date that holds the month's one Tab stop. */
  @state() private focusDate?: string;
  /** The date whose day box is open. */
  @state() private boxDate?: string;

  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = readFailure(error, t("staffing.painter.load_error"));
    },
    () => {
      this.loadError = undefined;
    },
  );
  #watching?: string;
  /** What the pressed box button does once the box has closed. */
  #afterBox?: () => void;
  /** The date the box was last shown for, until it closes: a box closed since then is not shown
   *  again, since showing it before its close event would swallow that event. */
  #placed?: string;

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("month")) {
      this.boxDate = undefined;
      this.#afterBox = undefined;
      this.#placed = undefined;
    }
    if (this.month && this.month !== this.#watching) this.#watch();
  }

  #placeNotice() {
    const notice = this.querySelector<HTMLElement>(".list-refusal");
    if (notice) placeRotaNotice(notice, this.renderRoot.querySelector("thead"));
  }

  readonly #resizes = new ResizeObserver(() => this.#placeNotice());

  override connectedCallback(): void {
    this.#resizes.observe(this);
    super.connectedCallback();
    this.#watching = undefined;
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#stopFirstRead?.();
    this.#resizes.disconnect();
    super.disconnectedCallback();
  }

  #watch() {
    const month = this.month;
    this.#watching = month;
    this.#stopFirstRead?.();
    this.firstRead = "quiet";
    const stop = (this.#stopFirstRead = watchFirstRead((stage) => (this.firstRead = stage)));
    this.loadError = undefined;
    return this.api
      .watchMonth(this.#queries, month, (read) => {
        this.read = read;
        this.loadError = undefined;
      })
      .catch(() => {
        // The controller's error callback has already said why.
      })
      .finally(() => {
        stop();
        if (this.#stopFirstRead === stop) this.firstRead = "quiet";
      });
  }

  #go(params: Record<string, string>): void {
    const rest = { ...params };
    for (const word of ["painter", "season", "special-day"]) delete rest[word];
    this.open("staffing", rest);
  }

  #dayButton(date: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`td[data-date="${date}"] button.day`);
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    this.#placeNotice();
    if (this.boxDate && (changed.has("boxDate") || changed.has("read")))
      void this.#placeBox(this.boxDate);
  }

  #boxClosed(event: Event): void {
    event.stopPropagation();
    this.boxDate = undefined;
    this.#placed = undefined;
    const act = this.#afterBox;
    this.#afterBox = undefined;
    if (this.isConnected) act?.();
  }

  async #placeBox(date: string): Promise<void> {
    const box = this.renderRoot.querySelector("calendar-day-box")!;
    await box.updateComplete;
    if (!this.isConnected || this.boxDate !== date) return;
    if (this.#placed === date && !box.shown) return;
    box.show(this.#dayButton(date)!);
    this.#placed = date;
  }

  #keydown(event: KeyboardEvent): void {
    const step = calendarArrowOffset(event.key);
    if (step === undefined) return;
    const from = (event.composedPath()[0] as HTMLElement).closest("td")!.dataset.date!;
    const dates = this.read!.days.map(({ date }) => date);
    const to = dates[dates.indexOf(from) + step];
    event.preventDefault();
    if (to === undefined) return;
    this.focusDate = to;
    this.#dayButton(to)!.focus();
  }

  #chosen(areas: readonly StaffingArea[]): string {
    const asked = this.params.area;
    return areas.some(({ area }) => areaKey(area) === asked) ? asked! : ALL;
  }

  override render() {
    const current = this.month;
    if (!current) return nothing;
    const read = this.read?.month === current ? this.read : undefined;
    const target = (by: number) => addMonths(current, by);
    const blocked = (by: number) => target(by) < FIRST_MONTH || target(by) > LAST_MONTH;
    return html`<div class="head">
        ${periodStepper({
          title: html`<h2 data-test="month" aria-live="polite">
            ${formatMonthTitle(current, currentLocale())}
          </h2>`,
          candidates: rotaTitleCandidates(),
          previousLabel: t("staffing.month.previous"),
          nextLabel: t("staffing.month.next"),
          previousDisabled: blocked(-1),
          nextDisabled: blocked(1),
          onStep: (by) => this.#go({ ...this.params, month: target(by) }),
          todayLabel: this.today ? t("staffing.rota.today") : undefined,
          onToday: () => this.#go({ ...this.params, month: this.today.slice(0, 7) }),
        })}
        ${this.read ? this.#picker(this.read.areas) : nothing}
      </div>
      <slot @slotchange=${this.#placeNotice}></slot>
      ${
        this.loadError
          ? html`<div class="load-error" data-test="load-error">
              ${firstReadNotice(this.loadError.unreachable ? "unreachable" : { failed: this.loadError.message }, readStateCopy(currentLocale()), () => this.#watch(), true)}
            </div>`
          : nothing
      }
      ${
        read
          ? this.#grid(read)
          : this.loadError
            ? nothing
            : this.firstRead === "quiet"
              ? html`<div data-test="loading"></div>`
              : html`<div class="first-content-read" data-test="loading">
                  ${listReadShapes()}
                  ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
                </div>`
      }`;
  }

  #picker(areas: readonly StaffingArea[]) {
    const chosen = this.#chosen(areas);
    const options = [
      { value: ALL, fixed: true, label: t("staffing.month.all_areas") },
      ...areaOptions(areas),
    ];
    return html`<wt-combobox
      name="area"
      label=${t("staffing.month.area")}
      search="never"
      .options=${options}
      .value=${chosen}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        (event.currentTarget as HTMLElementTagNameMap["wt-combobox"]).value = chosen;
        const next = event.detail.value;
        if (next === chosen) return;
        const params: Record<string, string> = { ...this.params, area: next };
        if (next === ALL) delete params.area;
        this.#go(params);
      }}
    ></wt-combobox>`;
  }

  #grid(month: StaffingMonth) {
    const { areas } = month;
    const chosen = this.#chosen(areas);
    const names = new Map(areas.map(({ area, name }) => [areaKey(area), name]));
    const largest = Math.max(1, ...month.days.flatMap((day) => day.areas.map((a) => a.needed)));
    const tints = seasonTints(month.seasons);
    const weeks = Array.from({ length: month.days.length / 7 }, (_, row) =>
      month.days.slice(row * 7, row * 7 + 7),
    );
    const stop =
      [this.focusDate, this.today || month.today].find((date) =>
        month.days.some((day) => day.date === date),
      ) ?? month.days.find((day) => day.inMonth)?.date;
    return html`<table @keydown=${this.#keydown}>
        <thead>
          <tr>
            ${Array.from({ length: 7 }, (_, index) => {
              const date = mondayFirst(index);
              return html`<th scope="col" abbr=${formatWeekday(date, currentLocale(), "long")}>
                ${formatWeekday(date, currentLocale(), "short")}
              </th>`;
            })}
          </tr>
        </thead>
        <tbody>
          ${weeks.map(
            (week) =>
              html`${this.#weekState(month, week[0]!.date)}
                <tr>
                  ${week.map((day, index) =>
                    this.#cell(day, this.today || month.today, chosen, names, largest, tints, {
                      stop: day.date === stop,
                      joinsPrevious: sameSpecialDay(day, week[index - 1]),
                      joinsNext: sameSpecialDay(day, week[index + 1]),
                    }),
                  )}
                </tr>`,
          )}
        </tbody>
      </table>
      ${this.#box(month, chosen, names)}`;
  }

  #weekState(month: StaffingMonth, monday: string) {
    const status = month.weekStatus[monday];
    if (!this.canOpenRota || !status) return nothing;
    const published = status === "published";
    return html`<tr>
      <td class="week-state" colspan="7">
        <wt-lozenge tone=${published ? "success" : "neutral"}
          >${t(published ? "staffing.rota.published" : "staffing.rota.draft")}</wt-lozenge
        >${
          month.weeksChangedSincePublished.includes(monday)
            ? html`<span>${t("staffing.rota.still_published")}</span>`
            : nothing
        }
      </td>
    </tr>`;
  }

  #shown(day: Day, chosen: string, names: Map<string, string>) {
    return day.areas
      .filter(({ area }) => chosen === ALL || areaKey(area) === chosen)
      .map(({ area, ...staffing }) => ({
        name: names.get(areaKey(area)) ?? "",
        ...staffing,
      }));
  }

  #box(month: StaffingMonth, chosen: string, names: Map<string, string>) {
    const index = month.days.findIndex(({ date }) => date === this.boxDate);
    const day = month.days[index];
    if (!day) return nothing;
    const season = month.seasons.find(({ id }) => id === day.seasonId)?.name;
    const special = day.specialDay;
    const line = season
      ? tf(special ? "staffing.day.replaces" : "staffing.day.standard", { season })
      : special
        ? t("staffing.day.special")
        : "";
    const rows = day.closedAllDay
      ? []
      : this.#shown(day, chosen, names).map(({ name, needed, unfilled, blocks }) => {
          const count =
            unfilled === null || unfilled === 0
              ? String(needed)
              : `${needed}, ${tf("staffing.rota.unfilled_count", { count: String(unfilled) })}`;
          if (blocks.length === 0) return { name, text: count };
          const formatted = blocks.map((block) =>
            formatStaffingBlock(block, block.staffRoleName, { keepTimeTogether: true }),
          );
          return {
            name,
            text: count,
            additionalRanges: formatted.map((block) => block.text),
            spokenText: [count, ...formatted.map((block) => block.spokenText)].join(", "),
          };
        });
    const act = (run: () => void) => () => {
      const box = this.renderRoot.querySelector("calendar-day-box")!;
      if (!box.shown) return;
      this.#afterBox = run;
      box.hide();
    };
    const link = (painter: string, id: string, label: string) =>
      staffingLink(
        {
          month: this.month,
          ...(this.params.area ? { area: this.params.area } : {}),
          painter,
          [painter]: id,
          ...(painter === "special-day" ? { date: day.date } : {}),
        },
        (view, params) => act(() => this.open(view, params))(),
        label,
      );
    const monday = month.days[index - (index % 7)]!.date;
    const detail = month.weeksChangedSincePublished.includes(monday)
      ? "staffing.rota.still_published"
      : month.weekStatus[monday] === "published"
        ? "staffing.rota.week_published"
        : "staffing.rota.week_unpublished";
    return html`<calendar-day-box
      .heading=${formatDayHeading(day.date)}
      .name=${special?.name ?? ""}
      .nameKind=${special ? "special" : ""}
      .line=${line}
      .rows=${rows}
      .message=${day.closedAllDay ? t("staffing.month.closed") : ""}
      .detailLine=${this.canOpenRota ? t(detail) : ""}
      @calendar-day-box-close=${this.#boxClosed}
    >
      ${
        special
          ? link(
              "special-day",
              special.id,
              tf(this.canWrite ? "staffing.day.edit_special" : "staffing.day.show_special", {
                name: special.name,
              }),
            )
          : nothing
      }
      ${
        season && (!special || !this.canWrite)
          ? link(
              "season",
              day.seasonId!,
              tf(this.canWrite ? "staffing.day.edit_week" : "staffing.day.show_week", { season }),
            )
          : nothing
      }
      ${
        this.canOpenRota
          ? html`<wt-button
              variant="secondary"
              @click=${act(() =>
                this.open("rota", { week: monday, ...(chosen !== ALL ? { area: chosen } : {}) }),
              )}
              >${t("staffing.rota.week_link")}</wt-button
            >`
          : nothing
      }
    </calendar-day-box>`;
  }

  #cell(
    day: Day,
    today: string | null,
    chosen: string,
    names: Map<string, string>,
    largest: number,
    tints: Map<string, string>,
    {
      stop,
      joinsPrevious,
      joinsNext,
    }: { stop: boolean; joinsPrevious: boolean; joinsNext: boolean },
  ) {
    const isToday = day.date === today;
    const shown = day.closedAllDay ? [] : this.#shown(day, chosen, names);
    const around = formatCalendarCellParts(day.date, currentLocale(), false);
    const body = this.#dayBody(day, isToday, shown, largest, around);
    return html`<td
      data-date=${day.date}
      data-tint=${(day.seasonId && tints.get(day.seasonId)) || nothing}
      ?data-outside=${!day.inMonth}
      ?data-closed=${day.closedAllDay}
    >
      <div class="cell">
        ${
          day.specialDay
            ? html`<span
                class="run"
                data-test="special-run"
                aria-hidden="true"
                ?data-joins-previous=${joinsPrevious}
                ?data-joins-next=${joinsNext}
              ></span>`
            : nothing
        }
        <button
          type="button"
          class="day"
          tabindex=${stop ? 0 : -1}
          aria-current=${isToday ? "date" : nothing}
          @click=${() => {
            this.pickDate?.(day.date);
            this.boxDate = day.date;
          }}
          @focus=${() => {
            this.focusDate = day.date;
          }}
        >
          ${body}
        </button>
      </div>
    </td>`;
  }

  #dayBody(
    day: Day,
    isToday: boolean,
    shown: readonly { name: string; needed: number; unfilled: number | null }[],
    largest: number,
    around: { before: string; after: string },
  ) {
    const separator = html`<span class="visually-hidden">, </span>`;
    const more = isToday || day.specialDay || day.closedAllDay || shown.length > 0;
    return html`
      <span class="top">
        <span class="visually-hidden">${around.before}</span>
        <span class="date">${formatDayNumber(day.date, currentLocale())}</span>
        <span class="visually-hidden">${around.after}${more ? ", " : ""}</span>
        ${isToday ? html`<span class="today">${t("staffing.month.today")}</span>` : nothing}
      </span>
      ${
        day.specialDay
          ? html`${isToday ? separator : nothing}<span
                class="special"
                data-test="special"
                title=${day.specialDay.name}
                >${day.specialDay.name}</span
              >`
          : nothing
      }
      ${
        day.closedAllDay
          ? html`${isToday || day.specialDay ? separator : nothing}<span data-test="closed"
                >${t("staffing.month.closed")}</span
              >`
          : nothing
      }
      ${shown.map(
        ({ name, needed, unfilled }, index) =>
          html`${index || isToday || day.specialDay || day.closedAllDay ? separator : nothing}<span
              class="line"
              data-test="area-line"
            >
              <span
                class="bar"
                aria-hidden="true"
                data-test="bar"
                ?data-none=${needed === 0}
                style=${styleMap({ "--share": String(needed / largest) })}
              ></span>
              <span class="label"
                ><span class="name" data-test="area-name" title=${name}>${name}</span
                ><span class="count" data-test="area-count">${` ${needed}`}</span></span
              > </span
            >${unfilled !== null && unfilled > 0 ? html`${separator}<span class="unfilled" data-test="unfilled">${tf("staffing.rota.unfilled_count", { count: String(unfilled) })}</span>` : nothing}`,
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "staffing-month": StaffingMonthView;
  }
}
