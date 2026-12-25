import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { TickingClock, baseStyles } from "@waitron/ui";
import type { CloudResult, SetupApi } from "../api/client.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { t } from "../i18n/t.js";

const REQUEST_TIMEOUT_MS = 5000;

/** Says whether the box connected to Cloud, once it knows; the box connects after its restart. */
@customElement("setup-done-cloud-line")
export class SetupDoneCloudLine extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0 0 var(--wt-space-4);
      }

      p:empty {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) api!: SetupApi;
  @property({ type: Number }) pollIntervalMs = 5000;
  @state() private connected: CloudResult = "not_yet";

  readonly #poll = new TickingClock(this, undefined, undefined, { startOnConnect: false });

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override firstUpdated(): void {
    void this.#ask();
  }

  async #ask(): Promise<void> {
    try {
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      this.connected = (await this.api.cloudResult(signal)).connected;
    } catch {
      // A box still restarting does not answer; the line keeps what it knew.
    }
    if (this.connected !== "yes") this.#poll.schedule(() => void this.#ask(), this.pollIntervalMs);
  }

  override render() {
    const said =
      this.connected === "yes"
        ? t("done.cloud_connected.yes")
        : this.connected === "no"
          ? t("done.cloud_connected.no")
          : "";
    return html`<p role="status">${said}</p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-done-cloud-line": SetupDoneCloudLine;
  }
}
