import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { TickingClock, baseStyles } from "@waitron/ui";
import type { CloudResult, SetupApi } from "../api/client.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { t } from "../i18n/t.js";

const REQUEST_TIMEOUT_MS = 5000;

/** Says how the box's connection to Cloud is going; the box connects after its restart. */
@customElement("setup-done-cloud-line")
export class SetupDoneCloudLine extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        display: grid;
        margin: 0 0 var(--wt-space-4);
      }

      span,
      p::after {
        grid-area: 1 / 1;
      }

      /* Holds the longest answer's lines, so the page does not move when it comes. */
      p::after {
        content: attr(data-longest);
        visibility: hidden;
      }
    `,
  ];

  @property({ attribute: false }) api!: SetupApi;
  @property({ type: Number }) pollIntervalMs = 5000;
  /** How long the line says "connecting" without a yes, no or not yet from the box; an error reply counts as none. */
  @property({ type: Number }) silentAfterMs = 120_000;
  @state() private connected: CloudResult | undefined = "not_yet";

  readonly #poll = new TickingClock(this, undefined, undefined, { startOnConnect: false });
  #heardAt = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#heardAt = performance.now();
    void this.#ask();
  }

  async #ask(): Promise<void> {
    try {
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      this.connected = (await this.api.cloudResult(signal)).connected;
      this.#heardAt = performance.now();
    } catch {
      // The line keeps what it knew; only "connecting" runs out.
      const silent = performance.now() - this.#heardAt >= this.silentAfterMs;
      if (silent && this.connected === "not_yet") this.connected = undefined;
    }
    if (this.connected !== "yes") this.#poll.schedule(() => void this.#ask(), this.pollIntervalMs);
  }

  override render() {
    const said =
      this.connected === "yes"
        ? t("done.cloud_connected.yes")
        : this.connected === "no"
          ? t("done.cloud_connected.no")
          : this.connected === "not_yet"
            ? t("done.cloud_connected.connecting")
            : "";
    return html`<p role="status" data-longest=${t("done.cloud_connected.no")}>
      <span>${said}</span>
    </p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-done-cloud-line": SetupDoneCloudLine;
  }
}
