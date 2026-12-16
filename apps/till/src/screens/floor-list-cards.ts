import { html, nothing, type TemplateResult } from "lit";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { countText, currentLocale, t } from "../i18n/t.js";
import { floorPartySummary, seatsFor } from "../state/floor-map.js";
import { needsMovingToday, shownUnder, tableSentence } from "../state/floor-today.js";
import { tableStates } from "../state/table-precedence.js";
import { helpBadge } from "../widgets/help-badge.js";
import { paidWords, partyPaid } from "../widgets/table-details-sheet.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { shownPartyName, WAITING, type Waiting } from "./floor-table-indicators.js";

import type { TodayAction } from "./till-floor-screen.js";

interface WaitingActions {
  close(): void;
  leaveHere(table: TableState): void;
  markWaiting(kind: Waiting, table: TableState): void;
}

interface CardOptions {
  /** The floor, to name a party with no name by its tables. */
  tables: readonly TableState[];
  drawnAt: number;
  offline: boolean;
  pendingAction: TodayAction | undefined;
  canMove: boolean;
  open(table: TableState): void;
  leaveHere(table: TableState): void;
  markMoved(table: TableState): void;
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

/** A button cannot hold a button, so a table that needs moving is a plain box instead. */
function movingCard(table: TableState, options: CardOptions): TemplateResult {
  const words = WAITING.move;
  const sending = options.pendingAction;
  return html`<div class="card state-${table.state} moving" data-table=${table.id}>
    <span class="card-head">${cardName(table)} ${seats(table)}</span>
    <span class="occupancy" data-needs-moving>${t(words.state)}</span>
    ${
      options.canMove
        ? html`<wt-button
              size="sm"
              variant="secondary"
              data-leave-here
              .loading=${sending === "leave-here"}
              .disabled=${options.offline || sending !== undefined}
              @click=${() => options.leaveHere(table)}
            >
              ${t("floor.leave_here")}
            </wt-button>
            <wt-button
              size="sm"
              variant="secondary"
              data-mark-moved
              data-floor-table=${table.id}
              .loading=${sending === "mark-moved"}
              .disabled=${options.offline || sending !== undefined}
              @click=${() => options.markMoved(table)}
            >
              ${t(words.action)}
            </wt-button>`
        : html`<button
            type="button"
            class="card-open"
            data-floor-table=${table.id}
            aria-disabled=${options.offline ? "true" : nothing}
            aria-label=${`${spokenName(table)}, ${t(words.state)}`}
            @click=${() => options.open(table)}
          ></button>`
    }
  </div>`;
}

/** What {@link cardName} reads aloud. */
function spokenName(table: TableState): string {
  const shown = shownUnder(table);
  return shown === table.label ? shown : `${shown} ${table.label}`;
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

/** A table in the jobs list's "nothing needed" or "free" group: `floorJobs` puts no other there. */
export function floorListCard(table: TableState, options: CardOptions): TemplateResult {
  if (needsMovingToday(table)) return movingCard(table, options);
  const calm = tableStates(table, options.drawnAt)[0] === "nothing-needed";
  return html`<button
    class="card state-${table.state}${calm ? " calm" : ""}"
    data-table=${table.id}
    data-floor-table=${table.id}
    aria-disabled=${options.offline ? "true" : nothing}
    @click=${() => options.open(table)}
  >
    <span class="card-head">${cardName(table)} ${seats(table)}</span>
    ${partyName(table, options.tables)} ${occupancy(table)}
    <span class="badges">
      ${
        calm
          ? html`<span class="calm-line" data-nothing-needed
              ><wt-icon name="floor-check" size="sm"></wt-icon>${t("floor.nothing_needed")}</span
            >`
          : nothing
      }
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
  if (table.state === "free") return html`<span class="occupancy free">${t("floor.free")}</span>`;
  const total = table.party?.outstanding ?? table.tabTotal;
  const party = floorPartySummary(table.party);
  return html`<span class="occupancy tab-open">
    ${
      partyPaid(table)
        ? html`<span class="paid" data-paid>${paidWords(table)}</span>`
        : total === undefined || isZeroDecimal(decimal(total))
          ? nothing
          : html`<span class="total">${formatMoney(total, currentLocale())}</span>`
    }
    ${
      table.hasOpenTab
        ? html`<span class="lines"
            >${countText(table.tabLineCount!, "floor.line_count", "floor.line_count_one")}</span
          >`
        : nothing
    }
    ${party === "" ? nothing : html`<span class="party">${party}</span>`}
  </span>`;
}
