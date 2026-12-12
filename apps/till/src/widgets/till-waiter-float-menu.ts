import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import { baseStyles, type WtRowActions } from "@waitron/ui";
import type { WaiterFloatApi, WaiterFloatSummary } from "../api/waiter-float-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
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

export function waiterFloatMenu(options: WaiterFloatMenuOptions | undefined) {
  return options === undefined
    ? nothing
    : html`<till-waiter-float-menu .options=${options}></till-waiter-float-menu>`;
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

  @property({ attribute: false }) options?: WaiterFloatMenuOptions;
  @state() private snapshot?: WaiterFloatSummary | null;
  @state() private failure?: FailedReadView;
  #owner?: WtRowActions;
  #request?: AbortController;
  #open = false;

  override connectedCallback() {
    super.connectedCallback();
    this.#owner = this.closest<WtRowActions>("wt-row-actions") ?? undefined;
    this.#owner?.addEventListener("wt-row-actions-toggle", this.#toggle);
  }

  override disconnectedCallback() {
    this.#owner?.removeEventListener("wt-row-actions-toggle", this.#toggle);
    this.#request?.abort();
    this.#open = false;
    this.snapshot = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>) {
    const previous = changed.get("options");
    if (
      changed.has("options") &&
      (previous?.session !== this.options?.session || previous?.api !== this.options?.api)
    ) {
      this.#request?.abort();
      this.snapshot = undefined;
      this.failure = undefined;
      if (this.#open) void this.#read();
    }
  }

  readonly #toggle = (event: Event) => {
    if (event.target !== this.#owner) return;
    this.#open = (event as CustomEvent<{ open: boolean }>).detail.open;
    if (this.#open) {
      this.snapshot = undefined;
      void this.#read();
    } else this.#request?.abort();
  };

  async #read() {
    if (this.options === undefined) return;
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.failure = undefined;
    try {
      const { float } = await this.options.api.readWaiterFloat({ signal: request.signal });
      if (!request.signal.aborted) this.snapshot = float;
    } catch (error) {
      if (!request.signal.aborted) this.failure = failedTillRead(error, "waiter_float.read_failed");
    }
  }

  #choose(mode: "withdraw" | "settle") {
    const floatId = this.snapshot?.floatId ?? null;
    const opener = this.#owner ?? null;
    const detail: WaiterFloatIntent =
      mode === "settle" && floatId !== null
        ? { mode, floatId, opener }
        : { mode: "withdraw", floatId, opener };
    this.dispatchEvent(
      new CustomEvent("open-waiter-float", { detail, bubbles: true, composed: true }),
    );
  }

  override render() {
    if (this.failure)
      return html`<div data-keep-open>
        ${firstReadNotice(this.failure, () => this.#read(), true)}
      </div>`;
    if (this.snapshot === undefined) return nothing;
    if (this.snapshot === null)
      return this.options?.canMove
        ? html`<wt-button variant="ghost" @click=${() => this.#choose("withdraw")}
            >${t("waiter_float.take")}</wt-button
          >`
        : nothing;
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
        this.options?.canMove
          ? html`<div class="actions">
              <wt-button
                variant="secondary"
                .disabled=${!canAdd}
                @click=${() => this.#choose("withdraw")}
                >${t("waiter_float.add")}</wt-button
              >
              <wt-button variant="secondary" @click=${() => this.#choose("settle")}
                >${t("waiter_float.settle")}</wt-button
              >
            </div>`
          : nothing
      }
    </section>`;
  }
}
