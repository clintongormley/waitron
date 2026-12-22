import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  baseStyles,
  formMessage,
  formMessageStyles,
  registerIcons,
  TickingClock,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { payNotice, payRefusal, type PayNotice } from "./pay-equipment.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import type { BillReaderStopOutcome } from "../api/payments-api.js";
import type { CollectCardDetail } from "./tender-pay.js";
import { focusIn } from "./focus-in.js";
import { mainLast, SidewaysFoot } from "./sideways-foot.js";
import { ignoreEarlyPress, ignoreHeldKey } from "./reason-steps.js";

export type SimulationOutcome = NonNullable<CollectCardDetail["simulationOutcome"]>;

registerIcons({
  "reader-card":
    "M3.5 4h9A1.5 1.5 0 0 1 14 5.5v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 10.5v-5A1.5 1.5 0 0 1 3.5 4ZM3.25 6.75h9.5V5.5a.25.25 0 0 0-.25-.25h-9a.25.25 0 0 0-.25.25Zm0 1.25v2.5a.25.25 0 0 0 .25.25h9a.25.25 0 0 0 .25-.25V8Z",
});

export function secondCardQuestion(
  busy: boolean,
  back: () => void,
  take: () => void,
): TemplateResult {
  return html`<div class="tone" role="alert" data-pay-card-ask>
    <p class="tone-body">${t("bill_pay.card_in_progress_ask")}</p>
    <div class="ask-actions">
      <wt-button variant="secondary" data-pay-card-ask-back .disabled=${busy} @click=${back}>
        ${t("action.back")}
      </wt-button>
      <wt-button
        variant="primary"
        data-pay-card-ask-take
        @keydown=${ignoreHeldKey}
        ${ignoreEarlyPress()}
        .disabled=${busy}
        @click=${take}
      >
        ${t("bill_pay.card_in_progress_take")}
      </wt-button>
    </div>
  </div>`;
}

export type BillReaderStopStatus = BillReaderStopOutcome | "ready" | "sending";

export interface ReaderStopControl {
  status: BillReaderStopStatus;
  refusal?: PayRefusal;
  request: () => void;
}

export function readerStopPending(status?: BillReaderStopStatus | null): boolean {
  return status === "sending" || status === "requested" || status === "unknown";
}

function stopFailure({ status, refusal }: ReaderStopControl, atReader: boolean): string {
  if (refusal !== undefined) return refusalText(refusal, { billPayment: true });
  if (status === "unavailable")
    return t(atReader ? "bill_pay.stop_unavailable_at_reader" : "bill_pay.stop_unavailable");
  return status === "refused" ? t("bill_pay.stop_refused") : "";
}

export function readerStopControl(stop?: ReaderStopControl): TemplateResult | typeof nothing {
  if (stop === undefined) return nothing;
  const { status, request } = stop;
  return html`<div>
    ${formMessage(stopFailure(stop, false))}
    <wt-button
      data-pay-cancel-reader
      variant="secondary"
      .loading=${status === "sending"}
      .disabled=${readerStopPending(status)}
      @click=${request}
      >${t("bill_pay.cancel_reader")}</wt-button
    >
    <p class="muted" role="status" data-pay-stop-status>
      ${status === "requested" || status === "unknown" ? t(`bill_pay.stop_${status}`) : ""}
    </p>
  </div>`;
}

/** A card payment a pay sheet sent to a reader: the reader, the amount, and when. The phone's
 * reader may change meanwhile; this one does not. */
export interface SentCard {
  readerName: string;
  amount: string;
  at: number;
}

export function sentCard(reader: { name: string }, amount: string): SentCard {
  return { readerName: reader.name, amount, at: Date.now() };
}

export const cardWaitingStyles = css`
  ${formMessageStyles}
  .reader-waiting::part(body) {
    display: grid;
  }

  .reader-waiting-content {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    min-block-size: 100%;
    padding-block: var(--wt-space-4);
    padding-inline: calc(var(--wt-space-5) + var(--wt-space-1));
    gap: var(--wt-space-3);
  }

  .reader-waiting-stop {
    display: grid;
    place-items: center;
    min-block-size: var(--wt-tap-min);
    margin-block-start: var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-align: center;
  }

  .reader-waiting-stop .form-message {
    margin: 0;
  }

  .reader-waiting-stop [data-pay-stop-status] {
    grid-row: 1;
  }

  .reader-waiting-stop:has(.form-message) {
    margin-block-start: var(--wt-space-1);
    gap: var(--wt-space-3);
    justify-items: start;
  }

  .reader-waiting-stop wt-button::part(button) {
    font-weight: var(--wt-font-weight-bold);
  }

  .demo-reader-foot > wt-button {
    flex: 1;
  }

  .reader-waiting-content .credited {
    align-self: stretch;
    margin: 0;
    overflow-wrap: anywhere;
    text-align: center;
  }
`;

interface DemoReaderPayment {
  heading: string;
  subtitle: string;
  amount: string;
  choose: (outcome: SimulationOutcome) => void;
  returnFocus: string;
}

export class DemoReaderStep {
  readonly #landscape: SidewaysFoot;
  #step?: DemoReaderPayment;

  constructor(private readonly host: LitElement) {
    this.#landscape = new SidewaysFoot(host, "data-demo-reader-");
  }

  get open(): boolean {
    return this.#step !== undefined;
  }

  show(step: DemoReaderPayment): void {
    if (this.open) return;
    this.#step = step;
    this.host.requestUpdate();
    void focusIn(this.host, "[data-demo-reader-cancel]");
  }

  clear(): void {
    if (!this.open) return;
    this.#step = undefined;
    this.host.requestUpdate();
  }

  cancel(): void {
    const step = this.#step;
    if (step === undefined) return;
    this.clear();
    void focusIn(this.host, step.returnFocus);
  }

  render(): TemplateResult | null {
    const step = this.#step;
    if (step === undefined) return null;
    const sideways = this.#landscape.matches;
    const choose = (outcome: SimulationOutcome) => {
      if (this.#step !== step) return;
      this.clear();
      step.choose(outcome);
    };
    return html`<wt-full-screen-panel class="reader-waiting" body-label=${step.heading}>
      <wt-top-bar slot="header" .heading=${step.heading} .subtitle=${step.subtitle}></wt-top-bar>
      <div class="reader-waiting-content">
        <till-card-waiting
          .amount=${formatMoney(step.amount, currentLocale())}
          .reader=${t("card.demo_reader")}
          .demo=${true}
        ></till-card-waiting>
        <div class="reader-waiting-stop">
          <wt-button data-demo-reader-cancel variant="link" @click=${() => this.cancel()}>
            ${t("bill_pay.cancel_reader")}
          </wt-button>
        </div>
      </div>
      <wt-foot-button-bar
        class="demo-reader-foot"
        slot="footer"
        layout=${sideways ? "row" : nothing}
      >
        ${mainLast(
          sideways,
          html`<wt-button
            variant="primary"
            data-demo-reader-captured
            @click=${() => choose("captured")}
          >
            ${t("card.simulation_captured")}
          </wt-button>`,
          html`<wt-button
            variant="secondary"
            data-demo-reader-declined
            @click=${() => choose("declined")}
          >
            ${t("card.simulation_declined")}
          </wt-button>`,
          html`<wt-button
            variant="secondary"
            data-demo-reader-attempting
            @click=${() => choose("attempting")}
          >
            ${t("card.simulation_attempting")}
          </wt-button>`,
        )}
      </wt-foot-button-bar>
    </wt-full-screen-panel>`;
  }
}

function waitingStop(stop: ReaderStopControl): TemplateResult {
  const { status, request } = stop;
  const failure = stopFailure(stop, true);
  const message =
    status === "unknown"
      ? t("bill_pay.stop_unknown")
      : readerStopPending(status)
        ? t("bill_pay.stop_requested")
        : "";
  const answer = failure ? formMessage(failure) : message;
  return html`<div class="reader-waiting-stop">
    ${
      status === "ready" || (status === "refused" && stop.refusal === undefined)
        ? html`<wt-button
            data-pay-cancel-reader
            variant="link"
            @click=${(event: Event) => {
              const button = event.currentTarget as HTMLElement;
              button.parentElement!.querySelector<HTMLElement>("[data-pay-stop-status]")!.focus();
              request();
            }}
            >${t("bill_pay.cancel_reader")}</wt-button
          >`
        : nothing
    }
    <div role=${failure ? nothing : "status"} tabindex="-1" data-pay-stop-status>${answer}</div>
  </div>`;
}

export function cardWaitingView(
  sent: SentCard,
  {
    heading,
    subtitle,
    notice,
    stop,
    checking,
    credited,
  }: {
    heading: string;
    subtitle: string;
    notice: PayNotice | null;
    stop?: ReaderStopControl;
    checking: boolean;
    credited?: string | null;
  },
): TemplateResult {
  return html`<wt-full-screen-panel class="reader-waiting" body-label=${heading}>
    <wt-top-bar slot="header" .heading=${heading} .subtitle=${subtitle}></wt-top-bar>
    <div class="reader-waiting-content">
      <till-card-waiting
        .amount=${formatMoney(sent.amount, currentLocale())}
        .checking=${checking}
        .reader=${sent.readerName}
        .since=${sent.at}
        .promptForCard=${!checking && !readerStopPending(stop?.status)}
      ></till-card-waiting>
      ${payRefusal(notice)} ${stop === undefined ? nothing : waitingStop(stop)} ${payNotice(notice)}
      ${credited == null ? nothing : html`<p class="credited" role="status" data-pay-credited>${credited}</p>`}
    </div>
  </wt-full-screen-panel>`;
}

/** `m:ss` for a count of whole seconds. */
function elapsed(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The amount and reader come from the charge. The elapsed clock updates only this element.
 */
@customElement("till-card-waiting")
export class TillCardWaiting extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      .panel,
      [role="status"] {
        display: grid;
        justify-items: center;
        gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      }

      .panel {
        text-align: center;
        overflow-wrap: anywhere;
        max-inline-size: var(--wt-till-form-column-width);
      }

      .indicator {
        display: grid;
        place-items: center;
      }

      .indicator > * {
        grid-area: 1 / 1;
      }

      wt-spinner {
        inline-size: var(--wt-card-waiting-ring-size);
        block-size: var(--wt-card-waiting-ring-size);
        color: var(--wt-color-primary);
        --wt-spinner-edge-width: var(--wt-space-1);
        --wt-spinner-track: var(--wt-color-surface-sunken);
      }

      wt-spinner.still {
        --wt-spinner-play-state: paused;
      }

      wt-icon {
        inline-size: var(--wt-font-size-xl);
        block-size: var(--wt-font-size-xl);
      }

      .lead,
      .reader {
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }

      .amount {
        font-size: var(--wt-card-waiting-amount-size);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }

      .time {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-card-waiting-time-size);
      }

      @media (orientation: landscape) and (max-height: 480px) {
        .panel {
          grid-template-columns: auto minmax(0, 1fr);
          column-gap: var(--wt-space-5);
        }

        .indicator {
          grid-area: 1 / 1 / span 2;
          align-self: center;
        }
      }

      p {
        margin: 0;
      }
    `,
  ];

  /** The amount sent, already formatted. */
  @property() amount = "";
  /** The name of the reader the payment was sent to. */
  @property() reader = "";
  /** When the payment was sent, in epoch milliseconds. */
  @property({ type: Number }) since = 0;
  @property({ type: Boolean }) checking = false;
  @property({ type: Boolean }) promptForCard = true;
  @property({ type: Boolean }) demo = false;

  constructor() {
    super();
    new TickingClock(this, 1000, () => !this.demo && !this.checking);
  }

  override render() {
    const seconds = Math.max(0, Math.floor((Date.now() - this.since) / 1000));
    return html`<div class="panel" data-pay-waiting>
      <div class="indicator" aria-hidden="true">
        <wt-spinner decorative class=${this.demo ? "still" : nothing}></wt-spinner>
        ${this.checking ? nothing : html`<wt-icon name="reader-card"></wt-icon>`}
      </div>
      <div role="status">
        ${
          this.promptForCard && !this.demo
            ? html`<p class="lead" data-pay-collecting>${t("bill_pay.waiting_prompt")}</p>`
            : nothing
        }
        <p class="amount" data-pay-waiting-amount>${this.amount}</p>
        ${this.checking ? nothing : html`<p class="reader" data-pay-waiting-reader>${this.reader}</p>`}
      </div>
      ${
        this.demo || this.checking
          ? nothing
          : html`<p class="time" data-pay-waiting-since>
              ${t("bill_pay.waiting_since").replace("{time}", () => elapsed(seconds))}
            </p>`
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-card-waiting": TillCardWaiting;
  }
}
