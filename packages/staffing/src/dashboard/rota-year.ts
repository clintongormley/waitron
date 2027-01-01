import { hoursText } from "@waitron/workforce/hours-strings";
import { contractsHref } from "@waitron/workforce/dashboard/contracts-address";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  currentLocale,
  QueryController,
  readFailure,
  tableNoMatches,
  t as tableText,
} from "@waitron/dashboard-kit";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  addDay,
  formatDateRange,
  formatDayLength,
  formatMonthName,
  numberFormat,
} from "@waitron/shared";
import {
  type DataTableColumn,
  type SumLine,
  baseStyles,
  periodStepper,
  periodStepperStyles,
} from "@waitron/ui";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  keptRead,
  listReadShapes,
  firstReadNotice,
  firstReadNoticeStyles,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FIRST_MONTH, LAST_MONTH } from "@waitron/venue-service/dashboard/calendar-grid";
import { PHONE_WIDTH } from "@waitron/venue-service/dashboard/painter-parts";
import type { StaffingApi, StaffingYear } from "./client.js";
import { deadlines } from "./rota-time-off.js";
import { t, tf } from "./strings.js";

@customElement("staffing-year")
export class RotaYear extends LitElement {
  static override styles = [
    baseStyles,
    periodStepperStyles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      .read-kept-content h2 {
        font-size: var(--wt-font-size-lg);
        margin: var(--wt-space-3) 0 var(--wt-space-2);
      }
      .read-kept-content > :is(wt-data-table, h2.people) {
        margin-top: var(--wt-space-6);
      }
      h2[slot] {
        margin: 0;
      }
      :host > .first-read-notice {
        margin-block: var(--wt-space-3);
      }
      .stepper {
        margin-bottom: var(--wt-space-3);
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      td {
        white-space: nowrap;
      }
      .sheet + .sheet {
        margin-top: var(--wt-space-3);
      }
      .sheet {
        overflow: auto;
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      table {
        border-collapse: collapse;
        width: 100%;
        font-variant-numeric: tabular-nums;
      }
      td,
      th {
        text-align: end;
        padding: var(--wt-space-1) var(--wt-space-3);
        vertical-align: top;
      }
      th:first-child {
        text-align: start;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      h3 {
        margin: var(--wt-space-2) var(--wt-space-3);
        font-size: inherit;
      }
      h3 small {
        display: inline;
      }
      wt-data-table::part(figure) {
        white-space: nowrap;
      }
      wt-data-table::part(highlight) {
        font-weight: var(--wt-font-weight-medium);
      }
      wt-data-table::part(note) {
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table::part(year-muted) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(year-warning) {
        color: var(--wt-color-warning);
      }
      wt-data-table::part(year-danger) {
        color: var(--wt-color-danger);
      }
      wt-sum-lines {
        display: block;
        border-top: 1px solid var(--wt-color-border);
        padding: var(--wt-space-2) var(--wt-space-3);
      }
      .phone thead th {
        font-weight: normal;
      }
      .phone :is(td, th):first-child {
        padding-inline-start: var(--wt-space-3);
      }
      .phone :is(td, th):last-child {
        padding-inline-end: var(--wt-space-3);
      }
      .phone th small {
        max-width: 12ch;
        margin-inline-start: auto;
      }
      .phone thead {
        border-top: 1px solid var(--wt-color-border);
      }
      .phone :is(td, th) {
        padding: var(--wt-space-1);
        vertical-align: bottom;
      }
      .phone tbody:not(:last-child) + tbody:not(:last-child) {
        border: 0;
      }
      .sheet:not(.phone) :is(td, th):last-child {
        border-inline-start: 1px solid var(--wt-color-border);
      }
      tbody {
        border-top: 1px solid var(--wt-color-border);
      }
      tbody:last-child {
        border-color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
      }
      tbody:not(:last-child) th[scope="row"],
      small {
        font-weight: normal;
      }
      small,
      thead {
        font-size: var(--wt-font-size-sm);
      }
      small {
        display: block;
      }
      thead,
      small,
      .difference {
        color: var(--wt-color-text-muted);
      }
      .short {
        color: var(--wt-color-warning);
        font-weight: var(--wt-font-weight-bold);
      }
      tr:first-child > * {
        padding-top: var(--wt-space-2);
      }
      tr:last-child > * {
        padding-bottom: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) api!: StaffingApi;
  @property({ attribute: false }) needsHref?: (season: string, month: string) => string;
  @property() year = "";
  @property() today = "";
  @property({ attribute: false }) go!: (year: string) => void;
  @state() private read?: StaffingYear;
  @state() private failure?: ReturnType<typeof readFailure>;
  @state() private stage: FirstReadView = "quiet";
  private stop?: () => void;
  private queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.failure = readFailure(error, t("staffing.year.load_error"));
    },
    () => {
      this.failure = undefined;
    },
  );
  @state() private phone = false;
  private readonly sizes = new ResizeObserver(([entry]) => {
    this.phone = entry!.contentRect.width < PHONE_WIDTH;
  });
  override connectedCallback() {
    super.connectedCallback();
    this.sizes.observe(this);
  }
  override disconnectedCallback() {
    this.sizes.disconnect();
    this.stop?.();
    super.disconnectedCallback();
  }
  override willUpdate(changed: Map<string, unknown>) {
    if (changed.has("year") || changed.has("api")) void this.watch();
  }
  private watch(retry = false) {
    this.stop?.();
    if (!retry) {
      this.failure = undefined;
      this.read = undefined;
    }
    this.stage = "quiet";
    const stop = (this.stop = watchFirstRead((stage) => (this.stage = stage)));
    return this.api
      .watchYear(this.queries, Number(this.year), (read) => {
        this.read = read;
        this.failure = undefined;
      })
      .catch(() => {
        /* QueryController reports the refusal. */
      })
      .finally(stop);
  }
  override render() {
    const locale = currentLocale();
    const error = this.failure;
    const notice = error
      ? firstReadNotice(
          error.unreachable ? "unreachable" : { failed: error.message },
          readStateCopy(locale),
          () => this.watch(true),
          !this.read,
        )
      : nothing;
    return html`<div class="stepper">
        ${periodStepper({
          title: html`<h2 aria-live="polite">${this.year}</h2>`,
          previousLabel: t("staffing.year.previous"),
          nextLabel: t("staffing.year.next"),
          previousDisabled: this.year === FIRST_MONTH.slice(0, 4),
          nextDisabled: this.year === LAST_MONTH.slice(0, 4),
          onStep: (by) => this.go(String(Number(this.year) + by).padStart(4, "0")),
          todayLabel: this.today ? t("staffing.rota.today") : undefined,
          onToday: () => this.go(this.today.slice(0, 4)),
        })}
      </div>
      ${this.read ? keptRead(notice, html`${this.table(this.read)}${this.people(this.read)}`) : error ? notice : this.stage === "quiet" ? nothing : html`<div class="first-content-read">${listReadShapes()}${firstReadNotice(this.stage, readStateCopy(locale))}</div>`}`;
  }
  private people({ people: rows, today }: StaffingYear) {
    if (!rows.length) return nothing;
    const people = [...rows].sort((a, b) => a.name.localeCompare(b.name, currentLocale()));
    type Person = StaffingYear["people"][number];
    const title = t("staffing.year.people");
    const label = t("staffing.year.holidays");
    const { format } = numberFormat(currentLocale(), {});
    const date = (day: string) => formatDateRange(day, day, currentLocale());
    const holidays = ({
      holidays: { used, total, carried, unknown, countFrom },
    }: Person): Figure => {
      const detail =
        unknown && countFrom
          ? hoursText(currentLocale(), "hours.holiday_unknown", {
              year: String(unknown),
              date: date(countFrom),
            })
          : undefined;
      if (unknown === Number(this.year)) return { value: "—", tone: "muted", detail };
      return {
        detail,
        value: tf("staffing.year.days", {
          days: format(used) + " / " + format(total) + (carried ? " + " + format(carried) : ""),
        }),
      };
    };
    const hours = (minutes: number) => format(Math.round(minutes / 60));
    const used = (minutes: number, limit: number | null) =>
      hours(minutes) + (limit === null ? "" : " / " + hours(limit)) + " h";
    type Figure = Omit<SumLine, "label">;
    const timeOff = ({ balance }: Person): Figure => {
      if (!balance) return { value: "—", tone: "muted" };
      const time = balance.totalMinutes ? formatDayLength(Math.abs(balance.totalMinutes)) : "0 h";
      if (balance.totalMinutes < 0)
        return { tone: "muted", value: tf("staffing.off.make_up", { time }) };
      const [first] = deadlines(balance);
      if (!first) return { value: time };
      const late = first.by < today;
      return {
        value: time,
        detailAlign: "end",
        detailTone: late ? "danger" : first.by <= addDay(today, 28) ? "warning" : undefined,
        detail: tf(late ? "staffing.year.late" : "staffing.year.by", {
          time: first.time,
          date: first.by.startsWith(this.year) ? first.date : date(first.by),
        }),
      };
    };
    const monthWarning = (fullTimeMonths: Person["fullTimeMonths"]) =>
      fullTimeMonths
        .map(({ month, minutes, fullTimeMinutes }) =>
          tf("staffing.year.full_month", {
            time: used(minutes, null),
            month: formatMonthName(Number(month.slice(5)), currentLocale()),
            full: used(fullTimeMinutes, null),
          }),
        )
        .join(" ");
    const figures: {
      key: string;
      label: string;
      line: (p: Person) => Figure;
    }[] = [
      {
        key: "worked",
        label: t("staffing.year.worked"),
        line: (p) => ({
          value: used(p.ordinaryMinutes, p.contractMinutes),
          detail: p.since
            ? hoursText(currentLocale(), "hours.year_since", { date: date(p.since) })
            : undefined,
        }),
      },
      {
        key: "extra",
        label: t("staffing.year.extra"),
        line: ({ extraMinutes, limitMinutes, fullTimeMonths }) => ({
          detail: this.phone ? monthWarning(fullTimeMonths) : undefined,
          detailAlign: "start",
          detailTone: "danger",
          value: used(extraMinutes, limitMinutes),
          tone:
            limitMinutes === null
              ? undefined
              : extraMinutes > limitMinutes
                ? "danger"
                : limitMinutes > 0 && extraMinutes >= limitMinutes * 0.9
                  ? "warning"
                  : undefined,
        }),
      },
      { key: "owed", label: t("staffing.off.title"), line: timeOff },
      { key: "holidays", label, line: holidays },
    ];
    const columns: DataTableColumn<Person>[] = [
      {
        key: "name",
        label: t("staffing.shift.personId"),
        cell: (p) => {
          const warning = monthWarning(p.fullTimeMonths);
          return warning
            ? html`${p.name}<br /><small part="note year-danger">${warning}</small>`
            : p.name;
        },
      },
      ...figures.map(({ key, label, line }): DataTableColumn<Person> => ({
        key,
        label,
        align: "end",
        choosable: "shown",
        cell: (p) => {
          const { value, detail, tone, detailTone } = line(p);
          return html`<span
              part=${tone ? "figure year-" + tone + (tone === "muted" ? "" : " highlight") : "figure"}
              >${value}</span
            >${detail ? html`<br /><small part=${"note year-" + (detailTone ?? "muted")}>${detail}</small>` : nothing}`;
        },
      })),
    ];
    return html`${this.phone ? html`<h2 class="people">${title}</h2>` : nothing}
    ${
      this.phone
        ? people.map(
            (p) =>
              html`<div class="sheet">
                <h3>${p.name}</h3>
                <wt-sum-lines
                  .label=${p.name}
                  .lines=${figures.map(({ label, line }) => ({ label, ...line(p) }))}
                ></wt-sum-lines>
              </div>`,
          )
        : html`<wt-data-table
            aria-label=${title}
            wrap-to-fit
            viewKey="waitron.staffing.year"
            customiseColumnsLabel=${tableText("table.customise_columns")}
            customiseLabel=${tableText("table.customise")}
            restoreColumnsLabel=${tableText("table.restore_columns")}
            doneLabel=${tableText("table.done")}
            moveColumnLabel=${tableText("table.move_column")}
            showColumnLabel=${tableText("table.show_column")}
            hideColumnLabel=${tableText("table.hide_column")}
            alwaysShownColumnLabel=${tableText("table.column_always_shown")}
            lastShownColumnLabel=${tableText("table.column_last_shown")}
            columnPositionLabel=${tableText("table.column_position")}
            noMatchesMessage=${tableNoMatches()}
            .columns=${columns}
            .rows=${people}
            .rowKey=${(p: Person) => p.personId}
            ><h2 slot="toolbar-start">${title}</h2></wt-data-table
          >`
    }`;
  }
  private table({ seasons, roles, hasContracts, people }: StaffingYear) {
    if (!seasons.length && people.length) return nothing;
    if (!seasons.length)
      return html`<wt-card
        >${emptyReadMessage(tf("staffing.year.empty", { year: this.year }))}</wt-card
      >`;
    const locale = currentLocale();
    const total = t("staffing.year.total");
    const all = [...seasons, { name: total, start: seasons[0]!.start, end: seasons.at(-1)!.end }];
    const formatter = numberFormat(locale, {});
    const hours = (value: number) => formatter.format(value) + " h";
    const missing = seasons.find((s) => !s.painted);
    const compare = seasons.some((s) => s.painted) && hasContracts;
    const painted = (i: number) => seasons[i]?.painted ?? !missing;
    const required = t("staffing.year.required");
    const contracted = html`${t("staffing.year.contracted")}<small
        >${t("staffing.year.less")}</small
      >`;
    const dates = (c: (typeof all)[number]) =>
      html`<small>${formatDateRange(c.start, c.end, locale, false)}</small>`;
    const difference = (gap: number) =>
      html`<td class=${gap > 0 ? "short" : "difference"}>
        ${gap ? tf(gap > 0 ? "staffing.year.short" : "staffing.year.spare", { time: hours(Math.abs(gap)) }) : t("staffing.year.even")}
      </td>`;
    const rows = [...roles, { id: null, name: total }].map(({ id, name }) => {
      const amounts = (kind: "required" | "contracted") => {
        const values = seasons.map((s) =>
          id === null
            ? Object.values(s[kind]).reduce((a, b) => a + Math.round(b / 60), 0)
            : Math.round((s[kind][id] ?? 0) / 60),
        );
        return [...values, values.reduce((a, b) => a + b, 0)];
      };
      const need = amounts("required"),
        have = amounts("contracted");
      return {
        name,
        cells: need.map((value, i) => ({
          required: html`<td class=${painted(i) ? "" : "difference"}>
            ${painted(i) ? hours(value) : "—"}
          </td>`,
          contracted: html`<td class=${hasContracts ? "" : "difference"}>
            ${hasContracts ? hours(have[i]!) : "—"}
          </td>`,
          gap: compare && painted(i) ? difference(value - have[i]!) : html`<td></td>`,
        })),
      };
    });
    return html` ${!missing ? nothing : html`<p>${seasons.some((s) => s.painted) ? tf("staffing.year.partial", { season: missing.name }) : t("staffing.year.unpainted")} ${this.needsHref ? html`<a href=${this.needsHref(missing.id, missing.start.slice(0, 7))}>${t("staffing.rota.needs")}</a>` : nothing}</p>`}
      ${hasContracts ? nothing : html`<p>${t("staffing.year.missing")} <a href=${contractsHref}>${t("staffing.year.contracts")}</a></p>`}
      <h2>${t("staffing.year.title")}</h2>
      ${
        this.phone
          ? all.map(
              (c, i) =>
                html`<div class="sheet phone">
                  <h3>${c.name} ${dates(c)}</h3>
                  <table>
                    <thead>
                      <tr>
                        <th></th>
                        <th>${required}</th>
                        <th>${contracted}</th>
                        ${compare && painted(i) ? html`<th></th>` : nothing}
                      </tr>
                    </thead>
                    ${rows.map(
                      ({ name, cells }) =>
                        html`<tbody>
                          <tr>
                            <th scope="row">${name}</th>
                            ${cells[i]!.required}${cells[i]!.contracted}${compare && painted(i) ? cells[i]!.gap : nothing}
                          </tr>
                        </tbody>`,
                    )}
                  </table>
                </div>`,
            )
          : html`<div class="sheet">
              <table>
                <thead>
                  <tr>
                    <th></th>
                    ${all.map((c) => html`<th scope="col">${c.name}${dates(c)}</th>`)}
                  </tr>
                </thead>
                ${rows.map(
                  ({ name, cells }) =>
                    html`<tbody>
                      <tr>
                        <th scope="rowgroup">${name}</th>
                        ${cells.map(() => html`<td></td>`)}
                      </tr>
                      <tr>
                        <th scope="row">${required}</th>
                        ${cells.map((c) => c.required)}
                      </tr>
                      <tr>
                        <th scope="row">${contracted}</th>
                        ${cells.map((c) => c.contracted)}
                      </tr>
                      ${
                        compare
                          ? html`<tr>
                              <th></th>
                              ${cells.map((c) => c.gap)}
                            </tr>`
                          : nothing
                      }
                    </tbody>`,
                )}
              </table>
            </div>`
      }`;
  }
}
