import { html, nothing, type TemplateResult } from "lit";
import { renderFloorChips, renderFloorRing, type FloorRing } from "@waitron/ui";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { countText, currentLocale, t } from "../i18n/t.js";
import { fireBadgeWords, mapLook, readyText } from "../state/floor-look.js";
import { floorPartySummary, seatsFor } from "../state/floor-map.js";
import { needsMovingToday, shownUnder, tableSentence } from "../state/floor-today.js";
import {
  byPrecedence,
  lateBand,
  tableStates,
  type TableStateKind,
} from "../state/table-precedence.js";
import { signalOf, tableWarning, type TableWarning } from "../state/table-signals.js";
import { helpBadge } from "../widgets/help-badge.js";
import { chipState } from "../widgets/signal-chips.js";
import { answeringWarning, warningChip, type WarningReply } from "../widgets/step-chip.js";
import { paidWords, partyPaid, unsentText } from "../widgets/table-details-sheet.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  needsClearing,
  RING_OF,
  shownPartyName,
  tableChips,
  WAITING,
  type Waiting,
} from "./floor-table-indicators.js";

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
  canAnswerWarnings: boolean;
  answering: ReadonlySet<string>;
  prefersReducedMotion(): boolean;
  fireDue(table: TableState): boolean;
  actsOn(kind: Waiting): boolean;
  open(table: TableState): void;
  leaveHere(table: TableState): void;
  markWaiting(kind: Waiting, table: TableState): void;
  answer(table: TableState, reply: WarningReply): void;
}

interface CardMark {
  kind: TableStateKind | undefined;
  mark: TemplateResult;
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
        variant=${clear ? "secondary" : "ghost"}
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

/** A button cannot hold a button, so a table needing clearing or moving is a plain box instead. */
function waitingCard(table: TableState, kind: Waiting, options: CardOptions): TemplateResult {
  const words = WAITING[kind];
  const clear = kind === "clear";
  const sending = options.pendingAction;
  return html`<div class="card state-${table.state} clearing" data-table=${table.id}>
    <span class="card-head">${cardName(table)} ${seats(table)}</span>
    <span class="occupancy" ?data-needs-clearing=${clear} ?data-needs-moving=${!clear}
      >${t(words.state)}</span
    >
    ${
      !clear && options.actsOn(kind)
        ? html`<wt-button
            size="sm"
            variant="secondary"
            data-leave-here
            .loading=${sending === "leave-here"}
            .disabled=${options.offline || sending !== undefined}
            @click=${() => options.leaveHere(table)}
          >
            ${t("floor.leave_here")}
          </wt-button>`
        : nothing
    }
    ${
      options.actsOn(kind)
        ? html`<wt-button
            size="sm"
            variant="secondary"
            ?data-mark-cleared=${clear}
            ?data-mark-moved=${!clear}
            data-floor-table=${table.id}
            .loading=${!clear && sending === "mark-moved"}
            .disabled=${options.offline || (!clear && sending !== undefined)}
            @click=${() => options.markWaiting(kind, table)}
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

export function floorListCard(table: TableState, options: CardOptions): TemplateResult {
  if (needsClearing(table)) return waitingCard(table, "clear", options);
  if (needsMovingToday(table)) return waitingCard(table, "move", options);
  const states = tableStates(table, options.drawnAt);
  const top = states[0];
  const ring =
    states.map((kind) => RING_OF[kind]).find((r) => r !== undefined) ??
    (mapLook([table], options.drawnAt).outline === "waiting" ? "waiting" : null);
  const moving = !options.prefersReducedMotion();
  const edge = top === "forgotten" && !moving ? " edge-forgotten" : "";
  const calm = top === "held" || top === "nothing-needed" ? " calm" : "";
  if (answerOffered(table, options.canAnswerWarnings)) {
    return html`<div
      class="card state-${table.state}${edge}${calm} step-card"
      data-table=${table.id}
      data-top=${top ?? nothing}
      @click=${() => options.open(table)}
    >
      <button
        type="button"
        class="card-open"
        data-card-open
        data-floor-table=${table.id}
        aria-disabled=${options.offline ? "true" : nothing}
        aria-label=${`${spokenName(table)}, ${mapLook([table], options.drawnAt).description}`}
      ></button>
      ${cardBody(table, ring, moving, top, options)}
    </div>`;
  }
  return html`<button
    class="card state-${table.state}${edge}${calm}"
    data-table=${table.id}
    data-top=${top ?? nothing}
    data-floor-table=${table.id}
    aria-disabled=${options.offline ? "true" : nothing}
    @click=${() => options.open(table)}
  >
    ${cardBody(table, ring, moving, top, options)}
  </button>`;
}

function cardBody(
  table: TableState,
  ring: FloorRing | null,
  moving: boolean,
  top: TableStateKind | undefined,
  options: CardOptions,
): TemplateResult {
  return html`${renderFloorRing(ring, moving)}
    <span class="card-head">${cardName(table)} ${seats(table)}</span>
    ${partyName(table, options.tables)} ${occupancy(table)}
    <span class="badges"
      >${byPrecedence(marks(table, top, options), (mark) => mark.kind).map(({ mark }) => mark)}</span
    >`;
}

function answerOffered(table: TableState, canAnswerWarnings: boolean): TableWarning | undefined {
  return canAnswerWarnings && table.party !== null ? tableWarning(table.signals) : undefined;
}

function marks(
  table: TableState,
  top: TableStateKind | undefined,
  options: CardOptions,
): CardMark[] {
  const marks: CardMark[] = [];
  if (top === "nothing-needed") {
    marks.push({
      kind: "nothing-needed",
      mark: html`<span class="calm-line" data-nothing-needed
        ><wt-icon name="floor-check" size="sm"></wt-icon>${t("floor.nothing_needed")}</span
      >`,
    });
  }
  if (lateBand(table) === "forgotten") {
    marks.push({
      kind: "forgotten",
      mark: html`<span class="badge forgotten" data-forgotten
        ><wt-icon name="floor-timer" size="sm"></wt-icon>${t("floor.forgotten")}</span
      >`,
    });
  }
  if (options.fireDue(table)) {
    marks.push({
      kind: "fire",
      mark: html`<span class="badge fire-due" data-fire-due
        ><wt-icon name="floor-fire" size="sm"></wt-icon
        >${fireBadgeWords(table, options.drawnAt)}</span
      >`,
    });
  }
  const hint = serveHint(table);
  if (hint !== null) marks.push(hint);
  for (const draft of table.party?.unsentDrafts ?? []) {
    marks.push({
      kind: "not-sent",
      mark: html`<span class="badge unsent" data-unsent
        ><wt-icon name="floor-unsent" size="sm"></wt-icon>${unsentText(draft)}</span
      >`,
    });
  }
  if (table.nextReservation !== null) {
    marks.push({
      kind: "reserved",
      mark: html`<span class="badge reserved" data-reserved
        >${t("floor.reserved")} ${table.nextReservation.time}</span
      >`,
    });
  }
  const warning = answerOffered(table, options.canAnswerWarnings);
  for (const chip of tableChips(table, options.drawnAt)) {
    const kind = chipState(chip, table.signals);
    if (warning !== undefined && chip.key === "table-warning") {
      marks.push({
        kind,
        mark: warningChip(
          warning,
          spokenName(table),
          options.drawnAt,
          (reply) => options.answer(table, reply),
          options.offline || answeringWarning(options.answering, table, warning),
        ),
      });
    } else marks.push({ kind, mark: renderFloorChips([chip])[0]! });
  }
  return marks;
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

function serveHint(table: TableState): CardMark | null {
  if (table.readyToServe > 0) {
    if (signalOf(table.signals, "ready") !== undefined) return null;
    return {
      kind: "ready",
      mark: html`<span class="badge ready" data-ready>${readyText(table.readyToServe)}</span>`,
    };
  }
  if (table.pendingToServe > 0) {
    return {
      kind: undefined,
      mark: html`<wt-lozenge data-to-serve
        >${table.pendingToServe} ${t("floor.to_serve")}</wt-lozenge
      >`,
    };
  }
  return null;
}

/** The switch is exhaustive over {@link TableState.state}, so a new occupancy state is a compile error
 * here rather than a silently blank card. */
function occupancy(table: TableState): TemplateResult {
  switch (table.state) {
    case "open-tab": {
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
    case "delivery-pending":
      return html`<span class="occupancy delivery"
        >${table.pendingDeliveries} ${t("floor.pending_delivery")}</span
      >`;
    case "free":
      return html`<span class="occupancy free">${t("floor.free")}</span>`;
  }
}
