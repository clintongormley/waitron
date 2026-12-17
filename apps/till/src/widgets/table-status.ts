import type { OrderAlert } from "../state/order-alerts.js";
import { scrollAreaOf, scrollEventTarget } from "./row-text.js";
import { alertWords } from "./order-alert.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type WtToast, baseStyles } from "@waitron/ui";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-toast.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import {
  nextMapJobMinute,
  pinLook,
  readyCount,
  readyText,
  type PinLook,
} from "../state/floor-look.js";
import {
  signalOf,
  tableWarning,
  warningLabel,
  warningWords,
  type TableWarning,
} from "../state/table-signals.js";
import { delayUntil } from "../state/release-reminder.js";
import {
  answeringWarning,
  warningAnswerDetail,
  warningReplies,
  warningReplyText,
  type WarningReply,
} from "../state/warning-replies.js";

/** The party's tables in its table order. */
function partyRows(tables: readonly TableState[], party: TableParty): TableState[] {
  const rows = tables.filter((table) => table.party?.id === party.id);
  const at = (table: TableState) => {
    const index = party.tableIds.indexOf(table.id);
    return index === -1 ? Infinity : index;
  };
  return rows.sort((a, b) => at(a) - at(b));
}

/** Counts are read from one table, never summed: the server repeats a party's counts on each of
 * its tables (`packages/shared/src/table-signals.ts`). */
function flashMessage(rows: readonly TableState[]): string {
  const ready = Math.max(...rows.map(readyCount));
  const parts: string[] = [];
  if (ready > 0) parts.push(readyText(ready));
  if (rows.some((row) => signalOf(row.signals, "bill_requested")))
    parts.push(t("signal.bill_requested"));
  return parts.join(" · ");
}

export const tableWarningBandStyles = css`
  .table-warning-bands {
    display: grid;
    gap: var(--wt-space-2);
  }
  .table-warning-band[data-fill] {
    text-wrap: balance;
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding: var(--wt-space-2);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-tab-warning-tint);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .table-warning-band[data-fill="danger"] {
    background: var(--wt-color-tab-danger-tint);
  }
  .table-warning-band[data-fill="bill"] {
    background: var(--wt-color-tab-bill-tint);
  }
  .table-warning-band[data-fill="ready"] {
    background: var(--wt-color-tab-ready-tint);
  }
  .table-warning-band[data-fill]:has(> button) {
    padding: 0;
  }
  .table-warning-band > button {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    background: transparent;
    color: inherit;
    padding: var(--wt-space-2);
    width: 100%;
    border: 0;
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    min-height: var(--wt-tap-min);
    text-align: start;
    cursor: pointer;
  }
  .table-warning-band > button > span {
    flex: 1;
  }
  .table-warning-band > span {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .table-warning-band wt-icon {
    flex: none;
  }
  .table-warning-answers {
    display: flex;
    flex-wrap: wrap;
    flex-basis: 100%;
    gap: var(--wt-space-2);
  }
  .table-warning-band > span:has(wt-icon) + .table-warning-answers {
    padding-inline-start: calc(var(--wt-font-size-sm) + var(--wt-space-2));
  }
`;

type BillLink = { wait: OrderAlert; label: string; open(id: string): void };
type WarningTarget = { table: TableState; warning: TableWarning; pending: ReadonlySet<string> };

export function showsTableWarningBand(fill: PinLook["fill"]): boolean {
  return fill === "warning" || fill === "danger" || fill === "bill" || fill === "ready";
}

export function tableWarningBand(
  tables: readonly TableState[],
  now: number,
  canAnswer: boolean,
  pending: ReadonlySet<string> = new Set(),
  link?: BillLink,
) {
  const primary = pinLook(tables, now);
  const { fill, top } = primary;
  if (!link && !showsTableWarningBand(fill)) return nothing;
  const target = tables
    .flatMap((table) => {
      const warning = table.party === null ? undefined : tableWarning(table.signals);
      return warning === undefined ? [] : [{ table, warning, pending }];
    })
    .sort((a, b) => Date.parse(a.warning.dueAt) - Date.parse(b.warning.dueAt))[0];
  const answers = canAnswer ? target : undefined;
  return html`<div class="table-warning-bands">
    ${link ? warningStrip({ fill: link.wait.band === "forgotten" ? "danger" : "warning", icon: "floor-timer", text: link.label }, undefined, { ...link, now }) : nothing}
    ${showsTableWarningBand(fill) ? warningStrip(primary, top === "table-warning" ? answers : undefined) : nothing}
    ${
      top === "table-warning" || target === undefined
        ? nothing
        : warningStrip(
            { fill: "warning", icon: "floor-timer", text: warningWords(target.warning, now) },
            answers,
          )
    }
  </div>`;
}

export function warningStrip(
  { fill, icon, text }: Omit<PinLook, "top" | "icon"> & { icon: PinLook["icon"] | "calendar" },
  answers?: WarningTarget,
  link?: BillLink & { now: number },
) {
  return html`<div
    class="table-warning-band"
    data-table-warning-band
    data-fill=${fill}
    data-keep-open
  >
    ${
      link
        ? html`<button
            type="button"
            aria-description=${t("table.opens_bill")}
            @click=${() => link.open(link.wait.workingOrderId)}
          >
            <wt-icon name=${icon} size="sm" aria-hidden="true"></wt-icon>
            <span>${text} · ${alertWords(link.wait, link.now)}</span>
            <wt-icon name="chevron-right" aria-hidden="true"></wt-icon>
          </button>`
        : html`<span
            >${icon === null ? nothing : html`<wt-icon name=${icon} size="sm" aria-hidden="true"></wt-icon>`}${text}</span
          >`
    }
    ${answers === undefined ? nothing : warningAnswers(answers)}
  </div>`;
}

function warningAnswers({ table, warning, pending }: WarningTarget) {
  const answer = (text: string, reply: WarningReply) =>
    html`<wt-button
      variant="secondary"
      ?disabled=${answeringWarning(pending, table, warning)}
      ?data-warning-snooze=${reply.answer === "snooze"}
      ?data-warning-checked=${reply.answer === "checked"}
      aria-label=${`${text} · ${warningLabel(warning)}`}
      @click=${(event: Event) => {
        event.stopPropagation();
        event.currentTarget!.dispatchEvent(
          new CustomEvent("table-warning-answer", {
            detail: warningAnswerDetail(table, reply),
            bubbles: true,
            composed: true,
          }),
        );
      }}
      >${text}</wt-button
    >`;
  return html`<div class="table-warning-answers">
    ${warningReplies(warning).map((reply) => answer(warningReplyText(reply), reply))}
  </div>`;
}

@customElement("till-table-warning-band")
export class TillTableWarningBand extends LitElement {
  static override styles = [
    baseStyles,
    tableWarningBandStyles,
    css`
      :host {
        display: contents;
      }
    `,
  ];

  @property({ attribute: false }) tables: readonly TableState[] = [];
  @property({ attribute: false }) party: TableParty | null = null;
  @property({ attribute: false }) canAnswerWarnings = false;
  @property({ attribute: false }) answeringWarnings: ReadonlySet<string> = new Set();

  @property({ attribute: false }) courseWaitsShown = false;
  @property({ attribute: false }) otherBill?: BillLink;
  #timer?: ReturnType<typeof setTimeout>;

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    clearTimeout(this.#timer);
    super.disconnectedCallback();
  }

  override render() {
    clearTimeout(this.#timer);
    if (this.party === null) {
      this.removeAttribute("data-warning-visible");
      return nothing;
    }
    const rows = partyRows(this.tables, this.party);
    const tables = this.courseWaitsShown
      ? rows.map((row) => ({
          ...row,
          timingBand: "fresh" as const,
          signals: row.signals.filter((signal) => signal.kind !== "long_wait"),
        }))
      : rows;
    const now = Date.now();
    const next = Math.min(...tables.map((table) => nextMapJobMinute(table, now, "table-warning")));
    if (this.isConnected && Number.isFinite(next))
      this.#timer = setTimeout(() => this.requestUpdate(), delayUntil(next));
    const band = tableWarningBand(
      tables,
      now,
      this.canAnswerWarnings,
      this.answeringWarnings,
      this.otherBill,
    );
    this.toggleAttribute("data-warning-visible", band !== nothing);
    return band;
  }
}

export function tableStatusNotice(tables: TableState[], party: TableParty | null) {
  return html`<till-table-status .tables=${tables} .party=${party}></till-table-status>`;
}

/** How long a closed notice's spot keeps taking taps, so one aimed at its close as the notice
 * closes itself lands on nothing rather than the control beneath (A1792). */
export const CLOSED_NOTICE_GUARD_MS = MOVED_PRESS_GUARD_MS;

/** The order's notice is shown once per party. */
@customElement("till-table-status")
export class TillTableStatus extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      .flash-notice[data-guard-fixed] {
        position: fixed;
        inset: var(--guard-top) auto auto var(--guard-left);
        inline-size: 0;
      }
    `,
  ];

  #tables: TableState[] = [];
  #beforeTableRead?: DOMRect;

  @property({ attribute: false })
  get tables(): TableState[] {
    return this.#tables;
  }
  set tables(tables: TableState[]) {
    if (tables === this.#tables) return;
    const notice = this.shadowRoot?.querySelector<WtToast>("wt-toast[open]");
    // The warning band can move the toast before this component renders the same table reading.
    if (notice) this.#beforeTableRead ??= notice.getBoundingClientRect();
    this.#tables = tables;
  }

  @property({ attribute: false }) party: TableParty | null = null;

  #judgedPartyId: string | null = null;
  #partyRows: TableState[] = [];
  #message = "";
  #guard?: ReturnType<typeof setTimeout>;
  #kept: WtToast | null = null;
  #releaseRoom?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#judgedPartyId = null;
    this.#releaseRoom?.();
    this.#releaseSpot();
    super.disconnectedCallback();
  }

  /** Called before the toast redraws closed, so it still measures the open notice. */
  #keepSpot(notice: WtToast, beforeRead?: DOMRect): void {
    this.#releaseSpot();
    const box = beforeRead ?? notice.getBoundingClientRect();
    const pane = this.closest(".screen")?.querySelector<HTMLElement>("[data-draft-pane]");
    const scroller = pane?.closest(".columns") ? pane : pane && scrollAreaOf(pane);
    const top = scroller?.scrollTop ?? 0;
    notice.style.minInlineSize = `${box.width}px`;
    notice.style.minBlockSize = `${box.height}px`;
    notice.style.setProperty("--guard-top", `${box.top}px`);
    notice.style.setProperty("--guard-left", `${box.left}px`);
    notice.setAttribute("data-guard-fixed", "");
    this.removeAttribute("open");
    // A taller pane can clamp its scroll position and move Fire under a finger.
    if (pane && scroller && scroller.scrollTop < top) {
      const end = scroller.scrollTop;
      const target = scrollEventTarget(scroller);
      pane.style.setProperty("--order-scroll-room", `${top - end}px`);
      scroller.scrollTop = top;
      const release = () => {
        if (scroller.scrollTop <= end) this.#releaseRoom?.();
      };
      this.#releaseRoom = () => {
        pane.style.removeProperty("--order-scroll-room");
        target.removeEventListener("scroll", release);
        this.#releaseRoom = undefined;
      };
      target.addEventListener("scroll", release);
    }
    this.#kept = notice;
    this.#guard = setTimeout(() => this.#releaseSpot(), CLOSED_NOTICE_GUARD_MS);
  }

  #releaseSpot(): void {
    clearTimeout(this.#guard);
    this.#kept?.style.removeProperty("min-inline-size");
    this.#kept?.style.removeProperty("min-block-size");
    this.#kept?.style.removeProperty("--guard-top");
    this.#kept?.style.removeProperty("--guard-left");
    this.#kept?.removeAttribute("data-guard-fixed");
    this.#kept = null;
  }

  readonly #onNoticeClose = (event: Event): void => this.#keepSpot(event.currentTarget as WtToast);

  override willUpdate(): void {
    const party = this.party;
    this.#partyRows = party === null ? [] : partyRows(this.tables, party);
    this.#message = flashMessage(this.#partyRows);
  }

  override updated(): void {
    const beforeRead = this.#beforeTableRead;
    this.#beforeTableRead = undefined;
    const notice = this.renderRoot.querySelector<WtToast>("wt-toast[data-flash-notice]");
    if (notice === null) {
      this.removeAttribute("open");
      return;
    }
    if (this.#message === "" && notice.open) {
      this.#keepSpot(notice, beforeRead);
      notice.open = false;
    }
    const partyId = this.party!.id;
    if (partyId === this.#judgedPartyId) return;
    this.#releaseRoom?.();
    this.#judgedPartyId = partyId;
    if (this.#message !== "") {
      this.setAttribute("open", "");
      notice.show();
    }
  }

  override render() {
    const party = this.party;
    const rows = this.#partyRows;
    if (party === null || rows.length === 0) return nothing;
    return html`<wt-toast
      class="flash-notice"
      data-flash-notice
      tone="info"
      .duration=${4000}
      .message=${this.#message}
      close-label=${t("table.flash_close")}
      @wt-close=${this.#onNoticeClose}
    ></wt-toast>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-status": TillTableStatus;
    "till-table-warning-band": TillTableWarningBand;
  }
}
