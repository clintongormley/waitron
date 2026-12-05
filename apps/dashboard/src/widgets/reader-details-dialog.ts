import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { EquipmentHolder } from "../api/devices-api.js";
import type { ReaderStatusView } from "../api/payments-api.js";
import { formatRecentMinute } from "../date-utils.js";
import { codeMessage } from "../i18n/codes.js";
import { holderText } from "../i18n/equipment.js";
import { fill, t } from "../i18n/t.js";
import { type ReaderStatusKey, readerStatusLabel, readerStatusTone } from "./reader-status.js";
import { statusDot, statusDotStyles } from "./status-dot.js";

function connectionName(connection: string): string {
  return connection === "btle" ? "Bluetooth" : connection;
}

function modelName(model: string): string {
  return model === "solo" ? "SumUp Solo" : model;
}

function reason(
  key: ReaderStatusKey,
  provider: string,
  failure: string | null,
): string | undefined {
  if (key === "timed_out") return t("payments.readers_no_answer");
  if (key !== "unknown" && key !== "offline") return undefined;
  return failure === null
    ? fill("payments.reader_unreachable", { provider })
    : codeMessage(failure);
}

/** One card reader's status and facts. Close dispatches `reader-details-close` and Check again
 * `reader-details-check`; the screen reads the status, sets `checking` while that read runs, and
 * clears `open`. */
@customElement("dashboard-reader-details-dialog")
export class ReaderDetailsDialog extends LitElement {
  static override styles = [
    baseStyles,
    statusDotStyles,
    css`
      p {
        margin: 0;
      }
      .status {
        display: flex;
        align-items: center;
      }
      dl {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: var(--wt-space-2) var(--wt-space-6);
        margin: 0;
      }
      dt,
      .muted {
        color: var(--wt-color-text-muted);
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .body {
        width: min(
          var(--wt-form-max-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
        max-width: 100%;
        display: grid;
        gap: var(--wt-space-3);
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property() name = "";
  /** The provider's display name. */
  @property() provider = "";
  @property() statusKey: ReaderStatusKey = "loading";
  /** The error code of a status read that failed, or null when the provider answered. */
  @property({ attribute: false }) failure: string | null = null;
  @property({ type: Boolean }) checking = false;
  /** The provider's last answer, or null when there is none to show. */
  @property({ attribute: false }) status: ReaderStatusView | null = null;
  @property({ attribute: false }) holder: EquipmentHolder | null = null;
  @property({ attribute: false }) opener: HTMLElement | null = null;

  @query("wt-dialog") private dialog!: WtDialog;

  #send(name: "close" | "check"): void {
    this.dispatchEvent(
      new CustomEvent(`reader-details-${name}`, { bubbles: true, composed: true }),
    );
  }

  #facts(): TemplateResult[] {
    const status = this.status;
    const fact = (label: string, value: string | TemplateResult) =>
      html`<dt>${label}</dt>
        <dd>${value}</dd>`;
    const facts: TemplateResult[] = [];
    if (status?.lastSeenAt)
      facts.push(fact(t("payments.last_seen"), formatRecentMinute(status.lastSeenAt)));
    facts.push(
      fact(
        t("payments.reader_holder"),
        html`<span data-test="reader-holder" class=${this.holder === null ? "muted" : ""}
          >${holderText(this.holder)}</span
        >`,
      ),
    );
    if (status?.connection)
      facts.push(fact(t("payments.connection"), connectionName(status.connection)));
    if (status?.model) facts.push(fact(t("payments.model"), modelName(status.model)));
    if (status?.serial) facts.push(fact(t("payments.serial"), status.serial));
    if (status?.firmwareVersion) facts.push(fact(t("payments.software"), status.firmwareVersion));
    return facts;
  }

  override render() {
    const key = this.checking ? "loading" : this.statusKey;
    const why = reason(key, this.provider, this.failure);
    return html`<wt-dialog
      .open=${this.open}
      .opener=${this.opener}
      heading=${this.name}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#send("close");
      }}
    >
      <div class="body" data-test="reader-details-body">
        <p class="status" data-test="reader-details-status" aria-live="polite">
          ${statusDot(readerStatusTone(key))}<span>${readerStatusLabel(key)}</span>
        </p>
        ${why === undefined ? nothing : html`<p data-test="reader-details-reason">${why}</p>`}
        <dl>${this.#facts()}</dl>
      </div>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="reader-details-close"
          @click=${() => void this.dialog.requestClose("cancel")}
          >${t("action.close")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="reader-details-check"
          ?disabled=${this.checking}
          @click=${() => this.#send("check")}
          >${t("payments.check_again")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-reader-details-dialog": ReaderDetailsDialog;
  }
}
