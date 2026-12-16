import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import { baseStyles, type WtRowActions } from "@waitron/ui";
import type { WaiterFloatApi, WaiterFloatSummary } from "../api/waiter-float-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { floorMoreRow } from "./floor-bar.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { menuPanelButtonStyles } from "./menu-panel-button-styles.js";

export type WaiterFloatMenuOptions = {
  api: Pick<WaiterFloatApi, "readWaiterFloat">;
  session: number;
  canMove: boolean;
};
export type WaiterFloatIntent = { opener: HTMLElement | null } & (
  { mode: "withdraw"; floatId: string | null } | { mode: "settle"; floatId: string }
);

export class WaiterFloatReader {
  #owner?: WtRowActions;
  #options?: WaiterFloatMenuOptions;
  #request?: AbortController;
  #snapshot?: WaiterFloatSummary | null;
  #failure?: FailedReadView;

  constructor(private readonly host: LitElement) {}

  update(options?: WaiterFloatMenuOptions) {
    const previous = this.#options;
    this.#options = options;
    if (previous?.session !== options?.session || previous?.api !== options?.api) {
      this.#snapshot = undefined;
      this.#failure = undefined;
      this.#request?.abort();
      if (this.#owner) void this.#read();
    }
  }

  close() {
    this.#request?.abort();
    this.#owner = undefined;
  }

  readonly toggle = (event: CustomEvent<{ open: boolean }>) => {
    if (event.target !== event.currentTarget) return;
    if (!event.detail.open) return this.close();
    this.#owner = event.currentTarget as WtRowActions;
    this.#snapshot = undefined;
    void this.#read();
  };

  async #read() {
    if (!this.#options) return;
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.#failure = undefined;
    this.host.requestUpdate();
    try {
      const { float } = await this.#options.api.readWaiterFloat({ signal: request.signal });
      if (!request.signal.aborted) this.#snapshot = float;
    } catch (error) {
      if (!request.signal.aborted)
        this.#failure = failedTillRead(error, "waiter_float.read_failed");
    }
    if (!request.signal.aborted) this.host.requestUpdate();
  }

  readonly #choose = (mode: "withdraw" | "settle") => {
    const floatId = this.#snapshot?.floatId ?? null;
    const opener = this.#owner ?? null;
    const detail: WaiterFloatIntent =
      mode === "settle" && floatId !== null
        ? { mode, floatId, opener }
        : { mode: "withdraw", floatId, opener };
    this.host.dispatchEvent(
      new CustomEvent("open-waiter-float", { detail, bubbles: true, composed: true }),
    );
  };

  take() {
    return this.#snapshot === null && this.#options?.canMove
      ? floorMoreRow(t("waiter_float.take"), () => this.#choose("withdraw"), {})
      : nothing;
  }

  card() {
    return this.#snapshot || this.#failure
      ? html`<till-waiter-float-menu
          .snapshot=${this.#snapshot}
          .failure=${this.#failure}
          .canMove=${this.#options?.canMove}
          .retry=${() => this.#read()}
          .choose=${this.#choose}
        ></till-waiter-float-menu>`
      : nothing;
  }
}

@customElement("till-waiter-float-menu")
export class TillWaiterFloatMenu extends LitElement {
  static override styles = [
    baseStyles,
    ...firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      section {
        margin: var(--wt-space-2) var(--wt-space-5) var(--wt-space-3);
        padding: var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-lifted);
      }
      [data-keep-open] {
        margin: var(--wt-space-2) var(--wt-space-5) var(--wt-space-3);
      }
      [data-first-read-retry] {
        ${menuPanelButtonStyles}
      }
      [data-first-read-retry]::part(button) {
        justify-content: center;
      }
      dl,
      dd {
        margin: 0;
      }
      dl {
        display: grid;
        row-gap: calc(var(--wt-space-1) / 2);
      }
      dl > div {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-2);
        padding-block: calc(var(--wt-space-1) / 2);
      }
      dt {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
      dd {
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .expected {
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
        margin-block-start: calc(var(--wt-space-1) / 2);
        padding-block-start: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
      }
      .expected dt {
        font-size: var(--wt-text-control-font-size);
        color: inherit;
      }
      .actions {
        --wt-action-text-align: center;
        --wt-action-padding: initial;
        --wt-action-border: initial;
        --wt-action-border-color: initial;
        --wt-action-radius: initial;
        --wt-action-background: initial;
        --wt-action-weight: initial;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-2);
      }
      .actions wt-button::part(button) {
        justify-content: center;
        min-block-size: calc(var(--wt-tap-min) - var(--wt-space-1) / 2);
      }
    `,
  ];

  @property({ attribute: false }) snapshot?: WaiterFloatSummary;
  @property({ attribute: false }) failure?: FailedReadView;
  @property({ attribute: false }) canMove = false;
  @property({ attribute: false }) retry!: () => void;
  @property({ attribute: false }) choose!: (mode: "withdraw" | "settle") => void;

  override render() {
    if (this.failure)
      return html`<div data-keep-open>${firstReadNotice(this.failure, this.retry, true)}</div>`;
    if (!this.snapshot) return nothing;
    const { canAdd, taken, guestCash, expected } = this.snapshot;
    const money = (amount: string) => formatMoney(amount, currentLocale());
    return html`<section aria-label=${t("waiter_float.yours")}>
      <dl>
        <div>
          <dt>${t("waiter_float.yours")}</dt>
          <dd>${money(taken)}</dd>
        </div>
        <div>
          <dt>${t("waiter_float.guest_cash_you")}</dt>
          <dd>${money(guestCash)}</dd>
        </div>
        <div class="expected">
          <dt>${t("waiter_float.expected")}</dt>
          <dd>${money(expected)}</dd>
        </div>
      </dl>
      ${
        this.canMove
          ? html`<div class="actions">
              <wt-button
                variant="secondary"
                .disabled=${!canAdd}
                @click=${() => this.choose("withdraw")}
                >${t("waiter_float.add")}</wt-button
              >
              <wt-button variant="secondary" @click=${() => this.choose("settle")}
                >${t("waiter_float.settle")}</wt-button
              >
            </div>`
          : nothing
      }
    </section>`;
  }
}
