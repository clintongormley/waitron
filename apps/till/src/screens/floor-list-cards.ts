import { guestPaymentWords } from "../state/floor-jobs.js";
import { html, nothing, type TemplateResult } from "lit";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { countText, currentLocale, t } from "../i18n/t.js";
import { floorPartySummary, seatsFor } from "../state/floor-map.js";
import { tableRow } from "./floor-job-list.js";
import { groupName, shownUnder, tableSentence } from "../state/floor-today.js";
import { mapLook, readyJobWarns } from "../state/floor-look.js";
import { zoneMark } from "../widgets/floor-bar.js";
import { helpBadge } from "../widgets/help-badge.js";
import { paidWords, partyPaid } from "../widgets/table-details-sheet.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { shownPartyName, WAITING, type Waiting } from "./floor-table-indicators.js";

interface WaitingActions {
  close(): void;
  leaveHere(table: TableState): void;
  markWaiting(kind: Waiting, table: TableState): void;
}

interface CardOptions {
  billsAt: number | undefined;
  /** The floor, to name a party with no name by its tables. */
  tables: readonly TableState[];
  offline: boolean;
  open(table: TableState): void;
}

/** The question a table that needs clearing or moving asks when it is tapped. */
export function floorWaitingDialog(
  kind: Waiting,
  table: TableState | null,
  canAct: boolean,
  actions: WaitingActions,
  uprightPhone: boolean,
): TemplateResult | typeof nothing {
  if (table === null) return nothing;
  const words = WAITING[kind];
  const clear = kind === "clear";
  const leaveHere = !clear && canAct;
  return html`<wt-dialog
    ${trackDialog()}
    ?data-clear-dialog=${clear}
    ?data-move-dialog=${!clear}
    .open=${true}
    .heading=${tableSentence(table, words.title)}
    @wt-close=${actions.close}
  >
    ${
      !clear && canAct
        ? helpBadge("help.floor.needs_moving", t("floor.needs_moving"), { slot: "help" })
        : nothing
    }
    <p>${t(words.body)}</p>
    <wt-form-actions slot="footer" ?stacked=${leaveHere && uprightPhone}>
      <wt-button
        slot="cancel"
        ?data-clear-cancel=${clear}
        ?data-move-cancel=${!clear}
        variant="secondary"
        @click=${actions.close}
      >
        ${t("action.cancel")}
      </wt-button>
      ${
        leaveHere
          ? html`<wt-button
              data-leave-here
              variant="secondary"
              @click=${() => actions.leaveHere(table)}
            >
              ${t("floor.leave_here")}
            </wt-button>`
          : nothing
      }
      ${
        canAct
          ? html`<wt-button
              ?data-mark-cleared=${clear}
              ?data-mark-moved=${!clear}
              variant="primary"
              @click=${() => actions.markWaiting(kind, table)}
            >
              ${t(words.action)}
            </wt-button>`
          : nothing
      }
    </wt-form-actions>
  </wt-dialog>`;
}

/** Today's name, with the saved name small after it when they differ. */
function cardName(table: TableState): TemplateResult {
  const shown = shownUnder(table);
  return html`<span
    ><span class="label">${shown}</span>${
      shown === table.label
        ? nothing
        : html` <span class="saved-label" data-saved-label>${table.label}</span>`
    }</span
  >`;
}

function seats(table: TableState): TemplateResult | typeof nothing {
  const seats = seatsFor(table);
  return seats !== null
    ? html`<span class="capacity">${seats} ${t("floor.capacity")}</span>`
    : nothing;
}

function billMembers(table: TableState, tables: readonly TableState[]) {
  return table.party && table.party.tableIds.length > 1
    ? tables.filter((other) => other.party?.id === table.party?.id)
    : [table];
}
export function billTableRow(
  table: TableState,
  tables: readonly TableState[],
  now: number,
  offline: boolean,
  open: Parameters<typeof tableRow>[1]["open"],
) {
  const members = billMembers(table, tables);
  const { top, job } = mapLook(members, now);
  const active = top && top !== "reserved" && job;
  return tableRow(
    {
      table,
      name: groupName(members),
      kind: active ? top : "nothing-needed",
      text: active
        ? job.text
        : table.guestPayment
          ? guestPaymentWords(table)
          : t("floor.nothing_needed"),
      time: active ? job.time : undefined,
      marks: [],
    },
    { offline, open },
    nothing,
  );
}
function billAlert(table: TableState, { billsAt, tables }: CardOptions) {
  if (billsAt === undefined || !table.party) return;
  const members = billMembers(table, tables);
  const { top, job } = mapLook(members, billsAt);
  if (!job || !top || top === "reserved") return;
  return {
    kind: top,
    words: [job.text, job.time].filter(Boolean).join(" "),
    warning: top === "ready" && readyJobWarns(members, billsAt),
  };
}

export function floorListCard(table: TableState, options: CardOptions): TemplateResult {
  const alert = billAlert(table, options);
  const calm = table.party !== null && !alert;
  return html`<button
    class="card state-${table.state}${calm ? " calm" : ""}"
    data-table=${table.id}
    data-floor-table=${table.id}
    data-mark=${alert?.kind ?? nothing}
    aria-disabled=${options.offline ? "true" : nothing}
    @click=${() => options.open(table)}
  >
    <span class="card-head">${cardName(table)} ${seats(table)}</span>
    ${partyName(table, options.tables)} ${occupancy(table)}
    <span class="badges">
      ${
        alert
          ? zoneMark(alert)
          : calm && !table.guestPayment
            ? html`<span class="calm-line" data-nothing-needed
                ><wt-icon name="floor-check" size="sm"></wt-icon>${t("floor.nothing_needed")}</span
              >`
            : nothing
      }
      ${table.guestPayment ? html`<span class="calm-line">${guestPaymentWords(table)}</span>` : nothing}
      ${
        table.nextReservation === null
          ? nothing
          : html`<span class="badge reserved" data-reserved
              >${t("floor.reserved")} ${table.nextReservation.time}</span
            >`
      }
      ${
        table.pendingToServe > 0
          ? html`<wt-lozenge data-to-serve
              >${table.pendingToServe} ${t("floor.to_serve")}</wt-lozenge
            >`
          : nothing
      }
    </span>
  </button>`;
}

function partyName(
  table: TableState,
  tables: readonly TableState[],
): TemplateResult | typeof nothing {
  const name = shownPartyName(table, tables);
  return name === undefined
    ? nothing
    : html`<span class="party-name" data-party-name>${name}</span>`;
}

function occupancy(table: TableState): TemplateResult {
  const { party } = table;
  if (party === null) return html`<span class="occupancy free">${t("floor.free")}</span>`;
  const summary = floorPartySummary(party);
  return html`<span class="occupancy tab-open">
    ${
      partyPaid(table)
        ? html`<span class="paid" data-paid>${paidWords(table)}</span>`
        : isZeroDecimal(decimal(party.outstanding))
          ? nothing
          : html`<span class="total">${formatMoney(party.outstanding, currentLocale())}</span>`
    }
    ${
      table.hasOpenTab && (!table.guestPayment || table.tabLineCount !== 0)
        ? html`<span class="lines"
            >${countText(table.tabLineCount!, "floor.line_count", "floor.line_count_one")}</span
          >`
        : nothing
    }
    ${summary === "" ? nothing : html`<span class="party">${summary}</span>`}
  </span>`;
}
