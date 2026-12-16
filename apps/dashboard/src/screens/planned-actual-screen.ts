import { formatDayLength } from "@waitron/shared";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  pageTitleStyles,
  periodStepper,
  periodStepperStyles,
  type DataTableColumn,
} from "@waitron/ui";
import { periodLabel, periodLabelCandidates, periodStep } from "../hours-format.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { PlannedVsActualRow } from "../api/staff-api.js";
import { hoursDate } from "../hours-format.js";
import { MS_PER_DAY, mondayOf, today } from "../date-utils.js";
import { personNameMap, resolvePersonName } from "../person-utils.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";

function weekEnd(monday: string): string {
  return new Date(Date.parse(`${monday}T00:00:00Z`) + 7 * MS_PER_DAY).toISOString().slice(0, 10);
}

@customElement("dashboard-planned-actual-screen")
export class PlannedActualScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    periodStepperStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }
      .pickers {
        display: flex;
        width: fit-content;
        max-width: 100%;
        align-items: center;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => undefined,
  );

  @state() private weekMonday = mondayOf(today());
  @state() private rows: PlannedVsActualRow[] = [];
  @state() private rowsLoaded = false;
  #names = new Map<string, string>();

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#read();
  }

  /** Never rejects: the queries hold each failure. */
  readonly #read = (): Promise<unknown> =>
    Promise.allSettled([
      this.#queries.watch("listStaff", [], (value) => {
        this.#names = personNameMap(value);
        this.requestUpdate();
      }),
      this.#readRows(),
    ]);

  #readRows(): Promise<void> {
    return this.#queries.watch(
      "getPlannedVsActual",
      [this.weekMonday, weekEnd(this.weekMonday)],
      (value) => {
        this.rows = value;
        this.rowsLoaded = true;
      },
    );
  }

  #onSelectWeek(value: string): void {
    this.weekMonday = mondayOf(value);
    this.rows = [];
    this.rowsLoaded = false;
    this.#queries.release("getPlannedVsActual");
    void this.#readRows().catch(() => undefined);
  }

  #name(personId: string): string {
    return resolvePersonName(this.#names, personId);
  }

  #flags(row: PlannedVsActualRow): string {
    const labels: string[] = [];
    if (row.noShow) labels.push(t("planned.no_show"));
    if (row.unplanned) labels.push(t("planned.unplanned"));
    return labels.join(" ");
  }

  override render(): TemplateResult {
    return html`
      <h1>${t("planned.title")}</h1>
      ${this.#renderBody()}
    `;
  }

  #renderBody(): TemplateResult {
    const week = { start: this.weekMonday, end: weekEnd(this.weekMonday) };
    return html`
      <div class="pickers" data-test="week-picker" role="group" aria-label=${t("hours.window")}>
        ${periodStepper({
          title: html`<span aria-live="polite">${periodLabel(week)}</span>`,
          candidates: periodLabelCandidates(),
          previousLabel: t("hours.previous"),
          nextLabel: t("hours.next"),
          onStep: (step) => this.#onSelectWeek(periodStep(week, step)),
          todayLabel: t("hours.today"),
          onToday: () => this.#onSelectWeek(today()),
        })}
      </div>
      ${this.#renderTable()}
    `;
  }
  #renderTable(): TemplateResult {
    const name = (row: PlannedVsActualRow) => this.#name(row.personId);
    const flags = (row: PlannedVsActualRow) => this.#flags(row);
    const columns: DataTableColumn<PlannedVsActualRow>[] = [
      { key: "person", label: t("planned.person"), rowHeader: true, cell: name, sortValue: name },
      {
        key: "day",
        label: t("planned.day"),
        cell: (row) => hoursDate(row.workDate, this.weekMonday),
        sortValue: (row) => row.workDate,
      },
      ...(["planned", "worked", "late"] as const).map((kind) => {
        const key = `${kind}Minutes` as const;
        const minutes = (row: PlannedVsActualRow) => row[key];
        return {
          key,
          label: t(`planned.${kind}`),
          numeric: true,
          cell: (row: PlannedVsActualRow) => formatDayLength(minutes(row)),
          sortValue: minutes,
        };
      }),
      {
        key: "flags",
        label: t("planned.flags"),
        choosable: "shown",
        cell: flags,
        sortValue: flags,
      },
    ];
    const failure =
      this.#queries.failure("getPlannedVsActual") ?? this.#queries.failure("listStaff");
    return html`<wt-data-table
      report
      aria-label=${t("planned.title")}
      sortKey="person"
      viewKey="waitron.planned-actual"
      customiseColumnsLabel=${t("table.customise_columns")}
      customiseLabel=${t("table.customise")}
      restoreColumnsLabel=${t("table.restore_columns")}
      doneLabel=${t("table.done")}
      moveColumnLabel=${t("table.move_column")}
      showColumnLabel=${t("table.show_column")}
      hideColumnLabel=${t("table.hide_column")}
      alwaysShownColumnLabel=${t("table.column_always_shown")}
      lastShownColumnLabel=${t("table.column_last_shown")}
      columnPositionLabel=${t("table.column_position")}
      .rows=${this.rows}
      .columns=${columns}
      .rowKey=${(row: PlannedVsActualRow) => `${row.personId}-${row.workDate}`}
      .loading=${!this.rowsLoaded && !failure}
      .loadingMessage=${t("planned.loading")}
      .emptyMessage=${t("planned.empty")}
      .readError=${
        failure && {
          ...dashboardReadError(failure.error, t("planned.load_failed")),
          retry: this.#read,
        }
      }
    ></wt-data-table>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-planned-actual-screen": PlannedActualScreen;
  }
}
