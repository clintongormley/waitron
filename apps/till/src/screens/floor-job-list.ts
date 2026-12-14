import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { formMessage, formMessageStyles, visuallyHiddenStyles, type ZoneTab } from "@waitron/ui";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-toast.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { TableState } from "../api/floor-api.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { countText, elapsedAgo, fill, t } from "../i18n/t.js";
import { latenessJob, MAP_PRECEDENCE, readyText } from "../state/floor-look.js";
import type { CounterReadyZone } from "../state/counter-ready.js";
import {
  floorOrderAction,
  type FloorJobActions,
  type FloorOrderOpen,
} from "../state/floor-job-actions.js";
import type { FloorCollectionJob, FloorOtherJob, floorJobs } from "../state/floor-jobs.js";
import {
  elapsedMinutes,
  readyByStation,
  tableWarning,
  type StationReady,
  type TableWarning,
} from "../state/table-signals.js";
import { LANDSCAPE_PHONE, POS_WIDE } from "../widgets/chooser-styles.js";
import { dishQuantityText } from "../widgets/dish-format.js";
import { orderLabel } from "../widgets/order-label.js";
import { namedOrderNumber } from "../widgets/order-number.js";
import type { FloorBookingMove } from "../widgets/floor-move-booking.js";
import {
  answeringWarning,
  warningReplies,
  warningReplyText,
  type WarningReply,
} from "../widgets/step-chip.js";

interface ListActions {
  open: (table: TableState, job?: FloorOrderOpen) => void;
  card: (table: TableState) => TemplateResult;
  allZones: boolean;
  rooms?: readonly ZoneTab[];
  counters: readonly CounterReadyZone[];
  openCounter: (zoneId: string) => void;
  transfers: readonly DepartmentTransfer[];
  zoneId?: string;
  offline?: boolean;
  collect?: FloorJobActions;
  canFire: boolean;
  canPay: boolean;
  clear: (table: TableState) => void;
  move?: (table: TableState) => void;
  moveDelivery?: (table: TableState) => void;
  moveBooking?: FloorBookingMove;
  moving: (table: TableState) => boolean;
  answer?: (table: TableState, reply: WarningReply) => void;
  answering: ReadonlySet<string>;
}

type RowActions = Pick<ListActions, "open" | "rooms" | "offline">;
type CollectionActions = RowActions & Pick<ListActions, "collect"> & { stationOnly?: boolean };

function action(text: string, name: string, run: () => void, disabled = false): TemplateResult {
  return html`<wt-button
    variant="secondary"
    .disabled=${disabled}
    aria-label=${`${text} · ${name}`}
    @click=${disabled ? nothing : run}
    >${text}</wt-button
  >`;
}

function jobTitle(
  title: string | TemplateResult,
  time: string | undefined,
  room: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  const heading =
    typeof title === "string" && time !== undefined
      ? html`<span class="floor-job-heading">${title}${room}</span>`
      : html`${title}${room}`;
  return html`<span class="floor-job-title"
    >${heading}${time === undefined ? nothing : html` <span class="floor-job-time">${time}</span>`}</span
  >`;
}

function row(
  table: TableState,
  kind: string,
  title: string | TemplateResult,
  detail: string | TemplateResult,
  time: string | undefined,
  actions: RowActions,
  button: TemplateResult | typeof nothing,
  warning = false,
): TemplateResult {
  const room = actions.rooms?.find(({ key }) => key === table.zoneId)?.name;
  const roomLabel = room ? html`<span class="floor-job-room"> · ${room}</span>` : nothing;
  return html`<li
    class="floor-job"
    data-job=${kind}
    data-job-table=${table.id}
    ?data-job-warning=${warning}
  >
    <button
      class="floor-job-open"
      data-floor-table=${table.id}
      ?data-floor-draft=${kind === "not-sent"}
      type="button"
      aria-disabled=${actions.offline ? "true" : nothing}
      @click=${() => actions.open(table, kind === "not-sent" ? { draft: true } : undefined)}
    >
      ${jobTitle(title, time, kind === "ready" ? roomLabel : nothing)}
      <span class="floor-job-detail">${detail}${kind === "ready" ? nothing : roomLabel}</span>
    </button>
    ${button}
  </li>`;
}

function jobWords({ kind, course, text, time }: FloorOtherJob): TemplateResult {
  if (kind === "overdue" || kind === "forgotten")
    return html`${course === undefined ? nothing : `${course} · `}<span class="floor-job-time"
        >${time === undefined ? text : `${text} ${time}`}</span
      >`;
  const between = kind === "reserved" ? " " : " · ";
  return html`${text}${time === undefined ? nothing : html`${between}<span class="floor-job-time">${time}</span>`}`;
}

function tableRow(
  job: FloorOtherJob,
  actions: RowActions,
  button: TemplateResult | typeof nothing,
): TemplateResult {
  const { table, kind, name, marks } = job;
  return html`<li class="floor-job" data-job=${kind} data-job-table=${table.id}>
    <button
      class="floor-job-open floor-job-table"
      data-floor-table=${table.id}
      ?data-floor-draft=${kind === "not-sent"}
      type="button"
      aria-disabled=${actions.offline ? "true" : nothing}
      @click=${() => actions.open(table, kind === "not-sent" ? { draft: true } : undefined)}
    >
      <span class="floor-job-name">${name}</span>
      <span class="floor-job-words">${jobWords(job)}</span
      ><span class="floor-job-marks"
        >${marks.map(
          ({ icon, name: mark }) =>
            html`<wt-icon name=${icon} aria-hidden="true"></wt-icon
              ><span class="visually-hidden">, ${mark}</span>`,
        )}</span
      >
    </button>
    ${button === nothing ? nothing : html`<div class="floor-job-answers">${button}</div>`}
  </li>`;
}

function tableCount(
  tables: TableState[],
  label: string,
  card: ListActions["card"],
): TemplateResult | typeof nothing {
  if (tables.length === 0) return nothing;
  return html`<wt-disclosure class="floor-job-tables" heading=${label}>
    <div class="grid">${repeat(tables, ({ id }) => id, card)}</div>
  </wt-disclosure>`;
}

type Jobs = ReturnType<typeof floorJobs>;

function collectionRows(
  rows: readonly FloorCollectionJob[],
  now: number,
  actions: CollectionActions,
) {
  const { collect, stationOnly } = actions;
  return html`<ul role="list">
    ${repeat(
      rows,
      ({ table }) => table.id,
      (job) => {
        const { table, station, since } = job;
        const label = job.name;
        const items = stationOnly ? station.collection?.stationItems : station.collection?.items;
        const dishes = station.collection?.dishes.map(({ name, quantity }) =>
          dishQuantityText(name, quantity),
        );
        const detail = dishes?.length ? dishes.join(" · ") : readyText(station.count);
        const minutes = Number.isFinite(since) ? elapsedMinutes(since, now) : undefined;
        return row(
          table,
          "ready",
          label,
          detail,
          minutes === undefined ? undefined : elapsedAgo(since, now),
          actions,
          collect && items?.length
            ? action(
                t("floor.job_collected"),
                label,
                () => collect.collect({ ...job, name: label }, items),
                actions.offline || collect.busy,
              )
            : nothing,
          minutes !== undefined && minutes >= station.readyWarningAfterMinutes,
        );
      },
    )}
  </ul>`;
}

function stationRows(stations: Jobs["stations"], now: number, actions: ListActions) {
  return repeat(
    stations,
    (rows) => rows[0]!.station.stationId,
    (rows) => html`
      <h3 class="floor-job-station">
        ${rows[0]!.station.stationName}
        <span>${countText(rows.length, "floor.job_table_count", "floor.job_table_one")}</span>
      </h3>
      ${collectionRows(rows, now, actions)}
    `,
  );
}

function undoCollection(collect: FloorJobActions | undefined, offline?: boolean) {
  const name = collect?.undoName;
  return collect === undefined || name === undefined
    ? nothing
    : html`<wt-toast
        class="floor-job-undo"
        variant="bar"
        duration="0"
        open
        message=${fill(t("floor.job_collected_table"), { table: name })}
      >
        <button
          slot="action"
          type="button"
          aria-label=${`${t("expo.undo")} · ${name}`}
          ?disabled=${offline || collect.undoBusy}
          @click=${offline ? nothing : () => collect.undo()}
        >
          ${t("expo.undo")}
        </button>
      </wt-toast>`;
}

export function floorStationList(
  name: string,
  rows: readonly FloorCollectionJob[],
  now: number,
  actions: CollectionActions,
) {
  return html`<div class="floor-jobs station-collection" data-floor-job-list>
    <h2>${name}</h2>
    <p>
      ${t("floor.job_to_collect")}${
        rows.length === 0
          ? nothing
          : ` · ${countText(rows.length, "floor.job_table_count", "floor.job_table_one")}`
      }
    </p>
    ${undoCollection(actions.collect, actions.offline)}
    ${
      rows.length === 0
        ? emptyReadMessage(t("floor.station_empty"))
        : collectionRows(rows, now, { ...actions, stationOnly: true })
    }
  </div>`;
}

function otherRows(jobs: Jobs, now: number, actions: ListActions) {
  const other = [...jobs.other, ...jobs.counterJobs];
  if (jobs.counterJobs.length > 0)
    other.sort((a, b) => {
      const byKind = MAP_PRECEDENCE.indexOf(a.kind) - MAP_PRECEDENCE.indexOf(b.kind);
      if (byKind !== 0) return byKind;
      return a.kind === "forgotten" || a.kind === "overdue" ? a.since - b.since : 0;
    });
  return other.length === 0
    ? nothing
    : html`<ul class="floor-job-rows">
        ${repeat(
          other,
          (job) => ("table" in job ? `${job.kind}:${job.table.id}` : `counter:${job.id}`),
          (job) => {
            if (!("table" in job)) {
              const { text, time } = latenessJob(job.kind, job.since, now);
              return html`<li class="floor-job" data-job=${job.kind}>
                <button
                  class="floor-job-open"
                  type="button"
                  @click=${() => actions.openCounter(job.zoneId)}
                >
                  ${jobTitle(text, time)}
                  <span class="floor-job-detail"
                    ><strong>${namedOrderNumber(job.orderNumber, job.label, job)}</strong> ·
                    ${job.name}</span
                  >
                </button>
                <wt-icon aria-hidden="true" name="chevron-right" size="lg"></wt-icon>
              </li>`;
            }
            const { table, kind, name: label } = job;
            if (kind === "reserved" && table.nextReservation?.due) {
              const guest = actions.moveBooking?.warnings.guest(table);
              const text =
                guest === undefined
                  ? job.text
                  : fill(t("floor.booking_guest_due"), {
                      name: guest.name,
                      n: String(guest.partySize),
                    });
              return tableRow(
                { ...job, text },
                actions,
                actions.moveBooking === undefined
                  ? nothing
                  : action(
                      t("floor.move_booking"),
                      label,
                      () => actions.moveBooking!.open(table),
                      actions.offline,
                    ),
              );
            }
            const warning = kind === "table-warning" ? tableWarning(table.signals) : undefined;
            const direct = floorOrderAction(table, kind);
            const shortcut = direct?.kind === "fire" ? actions.canFire : actions.canPay;
            const actionFor = (text: string, run: () => void, busy?: boolean) =>
              action(text, label, run, actions.offline || busy);
            const button =
              direct && shortcut
                ? actionFor(t(direct.kind === "fire" ? "table.group_fire" : "action.pay"), () =>
                    actions.open(table, { floorAction: direct }),
                  )
                : kind === "clearing"
                  ? actionFor(t("floor.job_cleared"), () => actions.clear(table))
                  : kind === "moving" && actions.move
                    ? actionFor(
                        t("floor.mark_moved"),
                        () => actions.move!(table),
                        actions.moving(table),
                      )
                    : warning && actions.answer
                      ? warningAnswers(table, warning, actions.answer, (text, run) =>
                          actionFor(text, run, answeringWarning(actions.answering, table, warning)),
                        )
                      : kind === "delivery" &&
                          actions.moveDelivery &&
                          table.movableDeliveries?.length
                        ? actionFor(t("floor.move_delivery"), () => actions.moveDelivery!(table))
                        : nothing;
            return tableRow(job, actions, button);
          },
        )}
      </ul> `;
}

function warningAnswers(
  table: TableState,
  warning: TableWarning,
  answer: NonNullable<ListActions["answer"]>,
  actionFor: (text: string, run: () => void) => TemplateResult,
): TemplateResult {
  const buttons = warningReplies(warning).map((reply) =>
    actionFor(warningReplyText(reply), () => answer(table, reply)),
  );
  return html`${buttons}`;
}

export function floorJobList(jobs: Jobs, now: number, actions: ListActions): TemplateResult {
  const collect = actions.collect;
  const collectedName = collect?.undoName;
  const calm =
    actions.allZones &&
    jobs.stations.length === 0 &&
    jobs.other.length === 0 &&
    actions.counters.length === 0 &&
    jobs.counterJobs.length === 0 &&
    actions.transfers.length === 0 &&
    collectedName === undefined;
  const seated = countText(jobs.calm.length, "floor.job_seated_count", "floor.job_seated_one");
  const free = countText(jobs.free.length, "floor.job_free_count", "floor.job_free_one");
  if (calm)
    return html`<div class="floor-jobs" data-floor-job-list data-floor-calm>
      <h2>${t("floor.job_nothing_to_do")}</h2>
      <p>${seated}. ${free}.</p>
    </div>`;
  const stations = actions.allZones
    ? [...jobs.stations].sort(([a], [b]) => a!.since - b!.since)
    : jobs.stations;
  return html`<div class="floor-jobs" data-floor-job-list>
    ${undoCollection(collect, actions.offline)}
    ${
      stations.length === 0
        ? nothing
        : html`<h2 class="floor-job-section">${t("floor.job_to_collect")}</h2>
            ${stationRows(stations, now, actions)}`
    }
    ${
      actions.counters.length === 0
        ? nothing
        : html`<h2 class="floor-job-section">${t("counter.floor_ready")}</h2>
            <ul>
              ${actions.counters.map(
                ({ id, name, words }) =>
                  html`<li class="floor-job" data-job="ready">
                    <button
                      class="floor-job-open"
                      type="button"
                      @click=${() => actions.openCounter(id)}
                    >
                      <span class="floor-job-title">${name}</span>
                      <span class="floor-job-detail">${words}</span>
                    </button>
                    <wt-icon aria-hidden="true" name="chevron-right" size="lg"></wt-icon>
                  </li>`,
              )}
            </ul>`
    }
    ${jobs.other.length > 0 || actions.transfers.length > 0 || jobs.counterJobs.length > 0 ? html`<h2 class="floor-job-section">${t("floor.job_other")}</h2>` : nothing}
    ${transferJobs(actions.transfers, now, actions.zoneId, actions.offline)}
    ${otherRows(jobs, now, actions)} ${tableCount(jobs.calm, seated, actions.card)}
    ${tableCount(jobs.free, free, actions.card)}
  </div>`;
}

export function transferJobs(
  rows: readonly DepartmentTransfer[],
  now: number,
  zoneId?: string,
  offline = false,
) {
  if (rows.length === 0) return nothing;
  return html`<ul class="transfer-jobs" aria-label=${t("department_transfer.incoming")}>
    ${repeat(
      rows,
      ({ id }) => id,
      ({ id, summary, createdAt }) => {
        const since = Date.parse(createdAt);
        const time = Number.isFinite(since) ? elapsedAgo(since, now) : undefined;
        const title =
          summary === undefined
            ? t("department_transfer.incoming_notice")
            : fill(t("department_transfer.accept_from"), {
                department: summary.sourceDepartmentName,
              });
        return html`<li class="floor-job" data-transfer-job=${id}>
          <button
            class="floor-job-open"
            type="button"
            aria-disabled=${offline ? "true" : nothing}
            @click=${(event: Event) => {
              if (offline) return;
              event.currentTarget!.dispatchEvent(
                new CustomEvent("open-transfers", {
                  detail: { requestId: id, zoneId },
                  bubbles: true,
                  composed: true,
                }),
              );
            }}
          >
            ${jobTitle(title, time)}
            <wt-icon aria-hidden="true" name="chevron-right" size="lg"></wt-icon>
            ${summary === undefined ? nothing : html`<span class="floor-job-detail"><strong>${orderLabel({ label: summary.tabLabel, tableLabel: summary.tableLabel }) ?? fill(t("department_transfer.tab"), { number: String(summary.orderNumber) })}</strong></span>`}
          </button>
        </li>`;
      },
    )}
  </ul>`;
}

export function floorStationSummary(tables: TableState[], open?: (id: string) => void) {
  const stations = readyByStation(tables);
  if (stations.length === 0) return nothing;
  return html`<section class="stations" data-station-summary aria-labelledby="stations-title">
    <h2 id="stations-title">${t("floor.ready_title")}</h2>
    <ul>
      ${stations.map((station) => floorStationRow(station, open))}
    </ul>
  </section>`;
}

function floorStationRow(station: StationReady, open?: (id: string) => void): TemplateResult {
  const tables = station.parties
    .map(({ name, count }) => fill(t("floor.station_table"), { table: name, n: String(count) }))
    .join(", ");
  return html`<li class="station-ready" data-station-ready=${station.stationId}>
    <span class="station-tables" data-station-tables
      >${fill(t("floor.station_tables"), { station: station.stationName, tables })}</span
    >
    ${
      open !== undefined
        ? html`<wt-button
            size="sm"
            variant="secondary"
            data-open-station=${station.stationId}
            @click=${() => open(station.stationId)}
          >
            ${t("floor.open_station").replace("{station}", () => station.stationName)}
          </wt-button>`
        : nothing
    }
  </li>`;
}

export function floorRefusal(refusal: string | null) {
  return refusal === null ? nothing : html`<div data-floor-refusal>${formMessage(refusal)}</div>`;
}

export const floorJobListStyles = css`
  ${formMessageStyles}
  .screen[data-floor-footer]:has(> .floor-jobs) {
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  }
  .screen[data-floor-footer]:has(> .floor-jobs) > [data-floor-refusal] {
    margin-inline: var(--wt-space-3);
  }
  .floor-jobs[data-floor-calm] {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    text-align: center;
  }
  [data-floor-calm] h2 {
    margin: 0;
    font-size: var(--wt-font-size-xl);
  }
  [data-floor-calm] p {
    margin: var(--wt-space-3) var(--wt-space-4) 0;
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
  .floor-jobs ul,
  .transfer-jobs {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .floor-job-section {
    margin: var(--wt-space-3) var(--wt-space-4) var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    text-transform: uppercase;
  }
  .floor-job-station {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: var(--wt-color-surface);
    margin: 0;
    padding: var(--wt-space-2) var(--wt-space-4);
    border-block-end: 1px solid var(--wt-color-border);
  }
  .floor-job-station,
  .floor-job-tables::part(header) {
    font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
  }
  .floor-job-station span {
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    font-weight: var(--wt-font-weight-normal);
  }
  .floor-job-undo {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
  }
  .floor-job {
    --job-color: var(--wt-color-text-muted);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    min-block-size: calc(2 * var(--wt-space-6));
    gap: var(--wt-space-2);
    padding-inline-end: var(--wt-space-3);
    border-inline-start: calc(1.5 * var(--wt-space-1)) solid var(--job-color);
    border-block-end: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  .floor-job[data-job="ready"] {
    --job-color: var(--wt-color-success);
  }
  .floor-job[data-job="clearing"] {
    border-inline-start-style: dashed;
  }
  .floor-job[data-job="forgotten"] {
    --job-color: var(--wt-color-danger);
  }
  .floor-job:is(
    [data-job="fire"],
    [data-job="overdue"],
    [data-job="unavailable"],
    [data-job="table-warning"],
    [data-job="reserved"],
    [data-job="clearing"]
  ) {
    --job-color: var(--wt-color-warning);
  }
  .floor-job[data-job="bill"] {
    --job-color: var(--wt-color-table-bill);
  }
  .floor-job:is([data-job="not-sent"], [data-job="delivery"], [data-transfer-job]) {
    --job-color: var(--wt-color-table-seated);
  }
  .floor-job:has(> .floor-job-answers) {
    grid-template-columns: minmax(0, 1fr);
  }
  .floor-job-answers {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    padding: 0 var(--wt-space-3) var(--wt-space-2);
  }
  .floor-job-open {
    align-self: stretch;
    border: 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    background: transparent;
    color: inherit;
    cursor: pointer;
    font: inherit;
    text-align: start;
    overflow-wrap: anywhere;
  }
  .floor-job-open:focus-visible {
    outline: var(--pointer-focus-ring, 1px solid var(--wt-color-focus));
    outline-offset: -1px;
  }
  [data-transfer-job] > button {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--wt-space-2);
  }
  [data-transfer-job] wt-icon {
    align-self: start;
    font-size: var(--wt-menu-row-label-size);
    margin-block-start: calc((1lh - var(--wt-font-size-lg)) / 2);
  }
  .floor-job-rows {
    display: grid;
    grid-template-columns:
      minmax(calc(2.5 * var(--wt-menu-row-label-size)), max-content)
      minmax(0, 1fr) auto;
    column-gap: var(--wt-space-2);
  }
  .floor-job-rows > .floor-job {
    grid-column: 1 / -1;
  }
  .floor-job:has(> .floor-job-table) {
    grid-template-columns: subgrid;
    padding-inline-end: 0;
  }
  .floor-job-table {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
  }
  .floor-job-table + .floor-job-answers {
    grid-column: 2 / -1;
    padding-inline-start: 0;
  }
  .floor-job-name {
    font-size: var(--wt-menu-row-label-size);
    font-weight: var(--wt-font-weight-bold);
    white-space: nowrap;
  }
  .floor-job-words {
    font-size: var(--wt-font-size-md);
  }
  .floor-job-words .floor-job-time {
    margin-inline-start: 0;
    font-weight: var(--wt-font-weight-bold);
  }
  .floor-job[data-job="waiting"] .floor-job-words .floor-job-time {
    font-weight: var(--wt-font-weight-normal);
  }
  .floor-job-marks {
    display: flex;
    gap: var(--wt-space-1);
  }
  .floor-job-marks wt-icon {
    color: var(--wt-color-text-muted);
  }
  .floor-job-marks .visually-hidden {
    ${visuallyHiddenStyles}
  }
  .floor-job-title {
    display: block;
    font-size: var(--wt-menu-row-label-size);
    font-weight: var(--wt-font-weight-bold);
  }
  .floor-job-title:has(> .floor-job-heading) {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    inline-size: fit-content;
    max-inline-size: 100%;
    column-gap: var(--wt-space-2);
  }
  .floor-job-heading {
    flex: 1 1 min-content;
    min-inline-size: 0;
    max-inline-size: 100%;
    overflow-wrap: break-word;
  }
  .floor-job-heading + .floor-job-time {
    flex: none;
    margin-inline-start: 0;
  }
  .floor-job-room {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  .floor-job-time {
    color: var(--job-color);
    margin-inline-start: var(--floor-job-time-gap, var(--wt-space-1));
    font-size: var(--wt-font-size-md);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .floor-job[data-job-warning] .floor-job-time {
    color: var(--wt-color-warning);
  }
  [data-transfer-job] .floor-job-time {
    color: var(--wt-color-text-muted);
  }
  .floor-job-detail {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
  }
  .floor-job-detail strong {
    color: var(--wt-color-text);
  }
  .station-collection {
    box-sizing: border-box;
    inline-size: min(100%, 800px);
    padding: var(--wt-space-3);
  }
  .station-collection .floor-job-undo + ul {
    margin-block-start: var(--wt-space-2);
  }
  .station-collection h2 {
    margin: 0;
    font-size: var(--wt-font-size-xl);
  }
  .station-collection h2 + p {
    margin: 0 0 var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .station-collection li {
    border: 1px solid var(--wt-color-border);
    border-inline-start: var(--wt-space-1) solid var(--job-color);
    border-radius: var(--wt-radius-sm);
    margin-block-end: var(--wt-space-2);
    background: var(--wt-color-surface-raised, var(--wt-color-surface));
  }
  @media ${unsafeCSS(POS_WIDE)} and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .station-collection {
      padding-block-start: 0;
    }
    .station-collection h2 + p {
      margin-block-end: var(--wt-space-1);
    }
  }
  @media not all and ${unsafeCSS(POS_WIDE)} {
    .station-collection li {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
      padding-inline: 0;
    }
    .station-collection li > wt-button {
      margin: 0 var(--wt-space-3) var(--wt-space-2);
    }
  }
  .floor-job-tables > .grid {
    padding: var(--wt-space-2) var(--wt-space-3);
  }
  .floor-job-tables::part(body) {
    padding-inline: 0;
  }
  .floor-job-tables::part(section) {
    padding-block: 0;
  }
  .floor-job-tables::part(header) {
    padding-block: var(--wt-space-2);
    border-block-end: 1px solid var(--wt-color-border);
  }
  .floor-job-tables {
    --wt-disclosure-header-bg: var(--wt-color-surface);
  }
  .floor-job-tables::part(heading) {
    color: var(--wt-color-text-muted);
  }
`;
