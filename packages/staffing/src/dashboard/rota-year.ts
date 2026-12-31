import { contractsHref } from "@waitron/workforce/dashboard/contracts-address";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, QueryController, readFailure } from "@waitron/dashboard-kit";
import { formatDateRange, formatDayLength } from "@waitron/shared";
import { baseStyles, periodStepper, periodStepperStyles } from "@waitron/ui";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  listReadShapes,
  firstReadNotice,
  firstReadNoticeStyles,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FIRST_MONTH, LAST_MONTH } from "@waitron/venue-service/dashboard/calendar-grid";
import { PHONE_WIDTH } from "@waitron/venue-service/dashboard/painter-parts";
import type { StaffingApi, StaffingYear } from "./client.js";
import { t, tf } from "./strings.js";

@customElement("staffing-year")
export class RotaYear extends LitElement {
  static override styles = [
    baseStyles,
    periodStepperStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      .stepper {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      td {
        text-wrap: balance;
      }
      .sheet + .sheet {
        margin-top: var(--wt-space-3);
      }
      .sheet {
        overflow: auto;
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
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
      this.failure = readFailure(error, t("staffing.painter.load_error"));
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
    return html`<div class="stepper">
        ${periodStepper({
          title: html`<h2 aria-live="polite">${this.year}</h2>`,
          previousLabel: t("staffing.year.previous"),
          nextLabel: t("staffing.year.next"),
          previousDisabled: this.year === FIRST_MONTH.slice(0, 4),
          nextDisabled: this.year === LAST_MONTH.slice(0, 4),
          onStep: (by) => this.go(String(Number(this.year) + by).padStart(4, "0")),
          todayLabel: this.today ? t("staffing.rota.today") : undefined,
          onToday: () => this.go(this.today),
        })}
      </div>
      ${error ? firstReadNotice(error.unreachable ? "unreachable" : { failed: error.message }, readStateCopy(locale), () => this.watch(true), true) : nothing}
      ${this.read ? this.table(this.read) : error || this.stage === "quiet" ? nothing : html`<div class="first-content-read">${listReadShapes()}${firstReadNotice(this.stage, readStateCopy(locale))}</div>`}`;
  }
  private table({ seasons, roles, hasContracts }: StaffingYear) {
    if (!seasons.length) return html`<p>${tf("staffing.year.empty", { year: this.year })}</p>`;
    const locale = currentLocale();
    const total = t("staffing.year.total");
    const all = [...seasons, { name: total, start: seasons[0]!.start, end: seasons.at(-1)!.end }];
    const hours = (minutes: number) => formatDayLength(minutes, locale);
    const painted = seasons.some((s) => Object.keys(s.required).length);
    const compare = painted && hasContracts;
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
          id === null ? Object.values(s[kind]).reduce((a, b) => a + b, 0) : (s[kind][id] ?? 0),
        );
        return [...values, values.reduce((a, b) => a + b, 0)];
      };
      const need = amounts("required"),
        have = amounts("contracted");
      return {
        name,
        cells: need.map((value, i) => ({
          required: html`<td class=${painted ? "" : "difference"}>
            ${painted ? hours(value) : "—"}
          </td>`,
          contracted: html`<td class=${hasContracts ? "" : "difference"}>
            ${hasContracts ? hours(have[i]!) : "—"}
          </td>`,
          gap: compare ? difference(value - have[i]!) : nothing,
        })),
      };
    });
    const data = { year: this.year };
    return html` ${painted ? nothing : html`<p>${tf("staffing.year.unpainted", data)} ${this.needsHref ? html`<a href=${this.needsHref(seasons[0]!.id, seasons[0]!.start.slice(0, 7))}>${t("staffing.rota.needs")}</a>` : nothing}</p>`}
      ${hasContracts ? nothing : html`<p>${tf("staffing.year.missing", data)} <a href=${contractsHref}>${t("staffing.year.contracts")}</a></p>`}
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
                        ${compare ? html`<th></th>` : nothing}
                      </tr>
                    </thead>
                    ${rows.map(
                      ({ name, cells }) =>
                        html`<tbody>
                          <tr>
                            <th scope="row">${name}</th>
                            ${cells[i]!.required}${cells[i]!.contracted}${cells[i]!.gap}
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
