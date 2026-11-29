import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, renderFloorChips } from "@waitron/ui";
import { decimal, formatMoney, isZeroDecimal, type ServiceStepDue } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import type { UnsentDraft } from "../api/drafts-api.js";
import { countText, currentLocale, named, t } from "../i18n/t.js";
import { readyText } from "../state/floor-look.js";
import { seatsFor } from "../state/floor-map.js";
import { type SheetAction, sheetActions } from "../state/floor-today.js";
import { fireWarningWords, reminderDueAt } from "../state/release-reminder.js";
import { currentStep } from "../state/service-steps.js";
import { byPrecedence } from "../state/table-precedence.js";
import { signalOf } from "../state/table-signals.js";
import { chipState, signalChipStyles, signalChips } from "./signal-chips.js";
import { stepChip, stepChipStyles } from "./step-chip.js";
import { trackDialog } from "./track-dialog.js";

export function unsentText({ billNumber, ownerName, lineCount }: UnsentDraft): string {
  const bill =
    billNumber === null
      ? t("floor.unsent_bill_unnumbered")
      : t("floor.unsent_bill").replace("{n}", String(billNumber));
  return `${bill} · ${named(
    ownerName,
    countText(lineCount, "floor.unsent_owner", "floor.unsent_owner_one"),
    countText(lineCount, "floor.unsent", "floor.unsent_one"),
  )}`;
}

/** Nothing of the party is left to pay, and no tab is open that could still take a round. */
export function partyPaid(table: TableState): boolean {
  return (
    table.party !== null && !table.hasOpenTab && isZeroDecimal(decimal(table.party.outstanding))
  );
}

export function paidWords(table: TableState): string {
  return table.hasDeferredBill === true ? t("floor.deferred") : t("floor.paid");
}

/** A station's ready chip replaces the summary's ready count, so each dish appears once. */
function kitchenProgress(table: TableState): string {
  const ready = signalOf(table.signals, "ready") === undefined ? table.readyToServe : 0;
  return [
    [
      table.pendingToServe - table.readyToServe,
      (n: number) => `${n} ${t("floor.to_serve")}`,
    ] as const,
    [ready, readyText] as const,
  ]
    .filter(([count]) => count > 0)
    .map(([count, words]) => words(count))
    .join(" · ");
}

const ACTION_LABELS = {
  "join-with": "floor.join_with",
  "split-off": "floor.split_tables",
  rotate: "floor.rotate",
  seats: "floor.change_seats",
  rename: "floor.rename",
  back: "floor.back_to_saved",
  "take-off": "floor.take_off",
} as const satisfies Record<SheetAction, string>;

/**
 * Everything the floor knows about one table, in a dialog. It saves nothing.
 *
 * `details-close` (no detail) asks the holder to close it; it is sent on Close, on Escape and after
 * Mark cleared or Done, never when the holder closed it by taking its table away. With `actions`, it
 * offers today's changes for the table: each sends `today-action` `{ action, tableId }`, then
 * `details-close`, except Rotate, which leaves it open to be pressed again. With `canMarkSteps`, the
 * party's due step is drawn whole with Done, which sends `service-step-done`
 * `{ partyId, stepId, dueAt, tableId }`, then `details-close`.
 */
@customElement("till-table-details-sheet")
export class TillTableDetailsSheet extends LitElement {
  static override styles = [
    baseStyles,
    signalChipStyles,
    stepChipStyles,
    css`
      .lines {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }

      [data-unsent] {
        overflow-wrap: anywhere;
      }

      .lines + .chips,
      .lines + .step,
      .step + .chips {
        margin-top: var(--wt-space-2);
      }

      .today-actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-3);
      }

      .saved-name {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }

      .fire-due {
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  /** `null` keeps the dialog closed. */
  @property({ attribute: false }) table: TableState | null = null;
  /** The caller supplies the table, merge or party heading. */
  @property() heading = "";
  /** The table's saved name, said under a heading that is a name for today; null says nothing. */
  @property({ attribute: false }) savedName: string | null = null;
  /** Injectable clock for Time to fire; unset reads `Date.now()` on each render. */
  @property({ attribute: false }) now?: number;
  /** Today's changes are offered on the floor only; the order screen's status pin leaves this off. */
  @property({ type: Boolean }) actions = false;

  @property({ attribute: false }) tables: readonly TableState[] = [];
  /** False leaves Join with… out. */
  @property({ attribute: false }) offersJoinWith = true;
  /** The device's profile allows `take-orders`, so the party's due step is offered with Done. */
  @property({ attribute: false }) canMarkSteps = false;

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (this.table !== null) this.#emit("details-close");
  }

  #markCleared(table: TableState): void {
    this.#emit("mark-cleared", { tableId: table.id });
    this.#emit("details-close");
  }

  #stepDone(table: TableState, partyId: string, step: ServiceStepDue): void {
    const { stepId, dueAt } = step;
    this.#emit("service-step-done", { partyId, stepId, dueAt, tableId: table.id });
    this.#emit("details-close");
  }

  #todayAction(table: TableState, action: SheetAction): void {
    this.#emit("today-action", { action, tableId: table.id });
    if (action !== "rotate") this.#emit("details-close");
  }

  #todayActions(table: TableState): TemplateResult | typeof nothing {
    const offered = this.actions
      ? sheetActions(table).filter((action) => this.offersJoinWith || action !== "join-with")
      : [];
    if (offered.length === 0) return nothing;
    return html`<div class="today-actions">
      ${offered.map(
        (action) =>
          html`<wt-button
            data-today-action=${action}
            variant="secondary"
            @click=${() => this.#todayAction(table, action)}
          >
            ${t(ACTION_LABELS[action])}
          </wt-button>`,
      )}
    </div>`;
  }

  #lines(table: TableState, chipCount: number): TemplateResult[] {
    const party = table.party;
    const lines: TemplateResult[] = [];
    if (party !== null) {
      if (party.name !== null && party.name !== this.heading)
        lines.push(html`<li data-party-name>${party.name}</li>`);
      if (party.guestCount !== null)
        lines.push(html`<li data-guests>${t("floor.guests")}: ${party.guestCount}</li>`);
      lines.push(
        partyPaid(table)
          ? html`<li data-paid>${paidWords(table)}</li>`
          : html`<li data-owed>
              ${
                isZeroDecimal(decimal(party.outstanding))
                  ? t("floor.nothing_owed")
                  : t("floor.details_owed").replace("{amount}", () =>
                      formatMoney(party.outstanding, currentLocale()),
                    )
              }
            </li>`,
      );
      if (party.billCount > 1)
        lines.push(html`<li data-bills>${t("floor.bills")}: ${party.billCount}</li>`);
    }
    const kitchen = kitchenProgress(table);
    if (kitchen !== "") lines.push(html`<li data-kitchen>${kitchen}</li>`);
    for (const draft of party?.unsentDrafts ?? [])
      lines.push(html`<li data-unsent>${unsentText(draft)}</li>`);
    if (reminderDueAt(party?.reminder) <= (this.now ?? Date.now()))
      lines.push(
        html`<li class="fire-due" data-fire-due>${fireWarningWords(party?.reminder)}</li>`,
      );
    if (table.nextReservation !== null)
      lines.push(html`<li data-reserved>${t("floor.reserved")} ${table.nextReservation.time}</li>`);
    if (table.pendingDeliveries > 0)
      lines.push(
        html`<li data-delivery>${table.pendingDeliveries} ${t("floor.pending_delivery")}</li>`,
      );
    if (table.condition === "needs_clearing")
      lines.push(html`<li data-needs-clearing>${t("floor.needs_clearing")}</li>`);
    if (lines.length === 0 && chipCount === 0)
      lines.push(html`<li data-free>${t("floor.free")}</li>`);
    return lines;
  }

  #body(table: TableState): TemplateResult {
    const seats = seatsFor(table);
    const now = this.now ?? Date.now();
    const party = table.party;
    const step = this.canMarkSteps && party !== null ? currentStep(table.signals, now) : null;
    const chips = byPrecedence(
      signalChips(table.signals, { now }).filter(
        (chip) => step === null || chip.key !== "service-step",
      ),
      (chip) => chipState(chip, table.signals),
    );
    const lines = this.#lines(table, chips.length + (step === null ? 0 : 1));
    if (seats !== null)
      lines.unshift(
        html`<li data-seats>${countText(seats, "floor.seats", "floor.seats_one")}</li>`,
      );
    return html`${
        this.savedName === null
          ? nothing
          : html`<p class="saved-name" data-saved-name>
              ${t("floor.saved_as").replace("{name}", () => this.savedName!)}
            </p>`
      }
      ${
        lines.length === 0
          ? nothing
          : html`<ul class="lines">
              ${lines}
            </ul>`
      }
      ${
        step === null
          ? nothing
          : html`<div class="step">
              ${stepChip(step, { onDone: () => this.#stepDone(table, party!.id, step), now })}
            </div>`
      }
      ${chips.length === 0 ? nothing : html`<div class="chips">${renderFloorChips(chips)}</div>`}
      ${this.#todayActions(table)}
      <wt-button
        slot="footer"
        data-details-close
        variant="secondary"
        @click=${() => this.#emit("details-close")}
      >
        ${t("floor.details_close")}
      </wt-button>
      ${
        table.condition === "needs_clearing"
          ? html`<wt-button
              slot="footer"
              data-mark-cleared
              variant="primary"
              @click=${() => this.#markCleared(table)}
            >
              ${t("floor.mark_cleared")}
            </wt-button>`
          : nothing
      }`;
  }

  override render() {
    const table = this.table;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${table !== null}
      .heading=${this.heading}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      ${table === null ? nothing : this.#body(table)}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-details-sheet": TillTableDetailsSheet;
  }
}
