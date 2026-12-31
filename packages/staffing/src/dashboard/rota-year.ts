import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, QueryController, readFailure } from "@waitron/dashboard-kit";
import { formatDateRange, formatDayLength } from "@waitron/shared";
import { baseStyles, periodStepper, periodStepperStyles } from "@waitron/ui";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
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
      td:last-child,
      th:last-child {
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
    if (changed.has("year") || changed.has("api")) this.watch();
  }
  private watch() {
    this.stop?.();
    this.failure = undefined;
    this.read = undefined;
    this.stage = "quiet";
    const stop = (this.stop = watchFirstRead((stage) => (this.stage = stage)));
    void this.api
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
    return html`${periodStepper({
      title: html`<h2 aria-live="polite">${this.year}</h2>`,
      previousLabel: t("staffing.year.previous"),
      nextLabel: t("staffing.year.next"),
      previousDisabled: this.year === FIRST_MONTH.slice(0, 4),
      nextDisabled: this.year === LAST_MONTH.slice(0, 4),
      onStep: (by) => this.go(String(Number(this.year) + by).padStart(4, "0")),
      todayLabel: this.today ? t("staffing.rota.today") : undefined,
      onToday: () => this.go(this.today),
    })}
    ${error ? firstReadNotice(error.unreachable ? "unreachable" : { failed: error.message }, readStateCopy(locale), () => this.watch(), true) : this.read ? this.table(this.read) : firstReadNotice(this.stage, readStateCopy(locale))}`;
  }
  private table({ seasons, roles }: StaffingYear) {
    if (!seasons.length) return nothing;
    const locale = currentLocale();
    const total = t("staffing.year.total");
    const all = [...seasons, { name: total, start: seasons[0]!.start, end: seasons.at(-1)!.end }];
    const hours = (minutes: number) => formatDayLength(minutes, locale);
    const sheet = (index?: number) => {
      const columns = index === undefined ? all : [all[index]!];
      return html` <div class="sheet">
        <table>
          <thead>
            <tr>
              <th></th>
              ${columns.map((c) => html`<th scope="col">${c.name}<small>${formatDateRange(c.start, c.end, locale, false)}</small></th>`)}
            </tr>
          </thead>
          ${[...roles, { id: null, name: total }].map(({ id, name }) => {
            const amounts = (kind: "required" | "contracted") => {
              const values = seasons.map((s) =>
                id === null
                  ? Object.values(s[kind]).reduce((a, b) => a + b, 0)
                  : (s[kind][id] ?? 0),
              );
              values.push(values.reduce((a, b) => a + b, 0));
              return index === undefined ? values : [values[index]!];
            };
            const required = amounts("required"),
              contracted = amounts("contracted");
            return html`<tbody>
              <tr>
                <th scope="rowgroup">${name}</th>
                ${columns.map(() => html`<td></td>`)}
              </tr>
              <tr>
                <th scope="row">${t("staffing.year.required")}</th>
                ${required.map((value) => html`<td>${hours(value)}</td>`)}
              </tr>
              <tr>
                <th scope="row">
                  ${t("staffing.year.contracted")}<small>${t("staffing.year.less")}</small>
                </th>
                ${contracted.map((value) => html`<td>${hours(value)}</td>`)}
              </tr>
              <tr class="difference">
                <th></th>
                ${required.map((value, i) => {
                  const gap = value - contracted[i]!;
                  return html`<td class=${gap > 0 ? "short" : ""}>
                    ${gap ? tf(gap > 0 ? "staffing.year.short" : "staffing.year.spare", { time: hours(Math.abs(gap)) }) : "—"}
                  </td>`;
                })}
              </tr>
            </tbody>`;
          })}
        </table>
      </div>`;
    };
    return html`<h2>${t("staffing.year.title")}</h2>
      ${this.phone ? all.map((_, i) => sheet(i)) : sheet()}`;
  }
}
