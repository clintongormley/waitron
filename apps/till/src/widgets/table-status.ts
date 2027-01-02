import type { OrderAlert } from "../state/order-alerts.js";
import { alertWords } from "./order-alert.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import {
  kindWords,
  MAP_PRECEDENCE,
  nextMapJobMinute,
  pinLook,
  type PinLook,
} from "../state/floor-look.js";
import { signalOf, tableWarning, warningLabel, warningWords } from "../state/table-signals.js";
import { delayUntil } from "../state/release-reminder.js";
import {
  warningAnswerKey,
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

export function dismissibleWarning(content: ReturnType<typeof html>, close: () => void) {
  return html`<div class="dismissible-warning">
    ${content}
    <wt-icon-button
      icon="close-thin"
      .label=${t("refusal.close_message")}
      @click=${(event: Event) => {
        const button = event.currentTarget as HTMLElement;
        if (button.matches(":focus-within")) {
          const screen = (button.getRootNode() as ShadowRoot).host as HTMLElement;
          screen.tabIndex = -1;
          screen.focus({ preventScroll: true });
        }
        close();
      }}
    ></wt-icon-button>
  </div>`;
}

export const tableWarningBandStyles = css`
  .dismissible-warning {
    position: relative;
  }
  .dismissible-warning
    :is(.table-warning-band[data-fill], .first-read-notice.inline[data-first-read-failed]) {
    box-sizing: border-box;
    min-block-size: var(--wt-tap-min);
    padding-inline-end: calc(var(--wt-tap-min) + var(--wt-space-2));
  }
  .dismissible-warning > wt-icon-button {
    --wt-icon-tooltip-end: 1;
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: 50%;
    transform: translateY(-50%);
  }
  .dismissible-warning > wt-icon-button:is(:focus-within, :hover) {
    z-index: 1;
  }
  :host(till-floor-screen) .dismissible-warning > wt-icon-button {
    --wt-icon-tooltip-above: 1;
  }
  .dismissible-warning > wt-icon-button::part(button) {
    border-color: transparent;
    background: transparent;
    color: var(--wt-color-text-muted);
  }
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
type WarningTarget = {
  table: TableState;
  warning: WarningReply["warning"];
  pending: ReadonlySet<string>;
  offline: boolean;
};

function showsTableWarningBand(fill: PinLook["fill"]): boolean {
  return fill === "warning" || fill === "danger" || fill === "bill" || fill === "ready";
}

export function tableWarningBand(
  tables: readonly TableState[],
  now: number,
  canAnswer: boolean,
  pending: ReadonlySet<string> = new Set(),
  offline = false,
  link?: BillLink,
) {
  const primary = pinLook(tables, now);
  const { fill, top } = primary;
  if (!link && !showsTableWarningBand(fill)) return nothing;
  const target = tables
    .flatMap((table) => {
      const warning = table.party === null ? undefined : tableWarning(table.signals);
      return warning === undefined ? [] : [{ table, warning, pending, offline }];
    })
    .sort((a, b) => Date.parse(a.warning.dueAt) - Date.parse(b.warning.dueAt))[0];
  const guests = MAP_PRECEDENCE.filter(
    (kind) => kind === "calling" || kind === "allergy" || kind === "sat_down",
  );
  const answers = canAnswer ? target : undefined;
  return html`<div class="table-warning-bands">
    ${link ? warningStrip({ fill: link.wait.band === "forgotten" ? "danger" : "warning", icon: "floor-timer", text: link.label }, undefined, { ...link, now }) : nothing}
    ${showsTableWarningBand(fill) && !guests.some((kind) => kind === top) ? warningStrip(primary, top === "table-warning" ? answers : undefined) : nothing}
    ${guests.map((kind) => {
      const target = tables
        .flatMap((table) => {
          const warning = signalOf(table.signals, kind);
          return warning ? [{ table, warning, pending, offline }] : [];
        })
        .sort((a, b) => Date.parse(a.warning.dueAt) - Date.parse(b.warning.dueAt))[0];
      return target
        ? warningStrip(
            { fill: "warning", icon: null, text: kindWords(kind, [target.table], now) },
            canAnswer ? target : undefined,
          )
        : nothing;
    })}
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
    ${answers === undefined ? nothing : warningAnswers(answers, text)}
  </div>`;
}

function warningAnswers({ table, warning, pending, offline }: WarningTarget, label: string) {
  const ordinary = warning.kind === "quiet_table" || warning.kind === "no_order_yet";
  const replies: WarningReply[] = ordinary
    ? warningReplies(warning)
    : [{ answer: "acknowledge", warning }];
  const name = ordinary ? warningLabel(warning) : label;
  return html`<div class="table-warning-answers">
    ${replies.map((reply) => warningAnswerButton(table, reply, name, pending, offline))}
  </div>`;
}

export function warningAnswerButton(
  table: TableState,
  reply: WarningReply,
  name: string,
  pending: ReadonlySet<string>,
  offline = false,
) {
  const text = warningReplyText(reply);
  const detail = warningAnswerDetail(table, reply);
  const disabled = offline || pending.has(warningAnswerKey(detail));
  return html`<wt-button
    variant="secondary"
    ?disabled=${disabled}
    ?data-warning-snooze=${reply.answer === "snooze"}
    ?data-warning-checked=${reply.answer === "checked"}
    aria-label=${`${text} · ${name}`}
    @click=${
      disabled
        ? nothing
        : (event: Event) => {
            event.stopPropagation();
            event.currentTarget!.dispatchEvent(
              new CustomEvent("table-warning-answer", { detail, bubbles: true, composed: true }),
            );
          }
    }
    >${text}</wt-button
  >`;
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
  @property({ attribute: false }) offline = false;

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
    // A bill to correct is left to the floor and the bill picker, which a table with one bill lacks.
    const tables = rows.map((row) => ({
      ...row,
      timingBand: this.courseWaitsShown ? ("fresh" as const) : row.timingBand,
      signals: row.signals.filter(
        ({ kind }) => kind !== "to_correct" && !(this.courseWaitsShown && kind === "long_wait"),
      ),
    }));
    const now = Date.now();
    const next = Math.min(
      ...tables.flatMap((table) => [
        nextMapJobMinute(table, now, "table-warning"),
        nextMapJobMinute(table, now, "calling"),
      ]),
    );
    if (this.isConnected && Number.isFinite(next))
      this.#timer = setTimeout(() => this.requestUpdate(), delayUntil(next));
    const band = tableWarningBand(
      tables,
      now,
      this.canAnswerWarnings,
      this.answeringWarnings,
      this.offline,
      this.otherBill,
    );
    this.toggleAttribute("data-warning-visible", band !== nothing);
    return band;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-warning-band": TillTableWarningBand;
  }
}
