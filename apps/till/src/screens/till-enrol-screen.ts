import { LitElement, type TemplateResult, css, html, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  focusFirstInvalid,
  formMessage,
  formMessageStyles,
  submitOnEnter,
  leaveCoordinatorFor,
  type DraftScope,
  ThemeChoiceController,
  TickingClock,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-spinner.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "@waitron/ui/src/success-mark.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import type { TillApi } from "../api/client.js";
import { kindOfFormFactor, type DeviceKind } from "../layout.js";
import { chooserStyles, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { themeChooser } from "../widgets/theme-chooser.js";
import "../widgets/about-button.js";

const POLL_MS = 2_000;

/**
 * The device front door's JOIN screen, for a browser whose device the server refuses; the dev chooser
 * embeds it too.
 * It asks only for a name: the profile and the binding are chosen by an admin in the dashboard's accept
 * dialog, so this screen reads no menu.
 *
 * On approval it emits `enrolled` carrying `{ deviceId }` and never routes itself. The id is the join
 * response's `joinId`: accept carries the request's id onto the `devices` row
 * (`apps/server/src/join-requests.ts`). The confirmation uses the saved identity, and the parent
 * opens the device's usual first screen.
 */
@customElement("till-enrol-screen")
export class TillEnrolScreen extends LitElement {
  static override styles = [
    baseStyles,
    chooserStyles,
    largeSuccessMarkStyles,
    formMessageStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
      }

      /* A narrow reading column so the field + button stack rather than span a device edge-to-edge. */
      .screen {
        display: flex;
        width: 100%;
        max-width: var(--till-enrol-max-width, var(--wt-till-form-column-width));
        margin-inline: auto;
        flex-direction: column;
        gap: var(--wt-space-3);
      }

      .title {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .hint {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .device-name {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        margin-block-end: calc(-1 * var(--wt-space-1));
        text-transform: uppercase;
        overflow-wrap: anywhere;
      }

      .pairing-step {
        flex: 1;
        padding-inline: var(--wt-space-4);
        padding-block-end: var(--wt-space-5);
      }

      .pairing-step:has(> wt-form-actions) {
        padding-block-end: var(--wt-space-4);
      }

      .pairing-step .title {
        width: fit-content;
        font-size: var(--wt-font-size-xl);
      }

      .pairing-step .hint {
        font-size: var(--wt-space-4);
        line-height: 1.375;
        text-wrap: balance;
        overflow-wrap: anywhere;
      }

      .pairing-step .hint:not(.dashboard-status) {
        color: var(--wt-color-text);
      }

      .dashboard-path {
        display: inline-block;
        max-inline-size: 100%;
      }

      .dashboard-status {
        --wt-spinner-track: var(--wt-color-border);
        --wt-spinner-arc: var(--wt-color-primary);
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-2);
      }

      .paired {
        align-items: center;
        text-align: center;
        overflow-wrap: anywhere;
        padding-inline: var(--wt-space-4);
      }

      .paired .title {
        font-size: var(--wt-font-size-xl);
      }

      .paired .large-success-mark {
        margin-block-end: var(--wt-space-3);
      }

      #paired-venue {
        margin: 0;
        color: var(--wt-color-text);
        font-size: var(--wt-space-4);
        text-wrap: balance;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .paired {
          padding-block-start: calc(var(--wt-space-5) - var(--wt-space-1));
        }
      }

      wt-form-actions,
      wt-foot-button-bar {
        margin-block-start: auto;
      }

      wt-form-actions {
        --wt-form-actions-surface: var(--wt-color-bg);
      }

      :host(.dialog-enrol) wt-form-actions {
        --wt-form-actions-surface: var(--wt-color-surface);
      }

      wt-foot-button-bar::part(footer) {
        padding: 0;
        border: 0;
        background: transparent;
      }

      [data-submit] {
        flex: 1;
      }

      [data-name] {
        margin-block-start: var(--wt-space-2);
      }

      .number {
        margin: calc(var(--wt-space-6) + var(--wt-space-2)) 0 0;
        line-height: 1;
        font-size: var(--wt-till-enrol-number-size);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-wide);
        text-align: center;
      }
    `,
  ];

  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
  }

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) venueDisplayName = "";

  @state() private phase: "name" | "dashboard" | "waiting" | "refused" | "paired" = "name";
  @state() private name = "";
  @state() private verificationNumber = "";
  @state() private joinId = "";
  @state() private errorCode = "";
  @state() private busy = false;
  @state() private attempted = false;
  #pairingName = "";
  #triedWithdrawal = false;
  #pairedKind?: DeviceKind;
  #windowCheck?: AbortController;
  #detailsRead?: AbortController;
  readonly #pairedPause = new TickingClock(this, 2_000, undefined, { startOnConnect: false });
  readonly #clock = new TickingClock(this, POLL_MS, undefined, {
    startOnConnect: false,
    onTick: () => {
      if (this.phase === "dashboard") void this.#checkPairingWindow();
      else void this.#tick();
    },
  });
  #scope?: DraftScope<string>;
  #requestGeneration = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = leaveCoordinatorFor(this)?.register<string>({
      id: this,
      current: () => this.name,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        if (this.phase === "dashboard") this.#leavePairingWait();
        if (this.busy && this.phase !== "waiting") {
          this.#requestGeneration++;
          this.busy = false;
        }
        this.name = value;
      },
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#requestGeneration++;
    this.#cancelWindowCheck();
    this.#detailsRead?.abort();
    this.#detailsRead = undefined;
    this.#pairingName = "";
    this.#triedWithdrawal = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.phase = "name";
    this.name = "";
    this.verificationNumber = "";
    this.joinId = "";
    this.errorCode = "";
    this.busy = false;
    this.attempted = false;
  }

  #onName(event: Event): void {
    if (!this.isConnected) return;
    this.name = (event as CustomEvent<{ value: string }>).detail.value;
    this.#scope?.changed();
  }

  async #join(submitted = this.name): Promise<void> {
    if (!this.isConnected || this.busy) return;
    this.attempted = true;
    this.errorCode = "";
    if (submitted === "") {
      await this.updateComplete;
      const form = this.shadowRoot!.querySelector(".screen");
      if (form !== null) await focusFirstInvalid(form);
      return;
    }
    this.busy = true;
    const generation = this.#requestGeneration;
    try {
      const { joinId, verificationNumber } = await this.api.join(submitted);
      if (!this.isConnected || generation !== this.#requestGeneration) return;
      this.#scope?.commit(submitted);
      this.#pairingName = submitted;
      this.joinId = joinId;
      this.verificationNumber = verificationNumber;
      this.#clock.stop();
      this.phase = "waiting";
      this.#clock.start();
      await this.updateComplete;
      if (this.phase === "waiting" && generation === this.#requestGeneration) {
        this.shadowRoot!.querySelector<HTMLElement>("#pairing-heading")?.focus();
      }
    } catch (cause) {
      if (!this.isConnected || generation !== this.#requestGeneration) return;
      this.errorCode = (cause as { code?: string }).code ?? "server.internal";
      if (this.errorCode === "device.pairing_closed") {
        const entering = this.phase !== "dashboard";
        this.#pairingName = submitted;
        this.phase = "dashboard";
        this.#clock.start();
        if (entering) {
          await this.updateComplete;
          this.shadowRoot!.querySelector<HTMLElement>("#pairing-heading")?.focus();
        }
      } else {
        this.#clock.stop();
        const returningToName = this.phase !== "name";
        this.phase = "name";
        if (returningToName) await this.#focusName();
      }
    } finally {
      if (this.isConnected && generation === this.#requestGeneration) this.busy = false;
    }
  }

  async #checkPairingWindow(): Promise<void> {
    if (this.#windowCheck !== undefined || this.busy) return;
    const check = new AbortController();
    this.#windowCheck = check;
    try {
      const signal = AbortSignal.any([check.signal, AbortSignal.timeout(5_000)]);
      const { open } = await this.api.pairingWindow({ signal });
      if (open && this.#windowCheck === check) await this.#join(this.#pairingName);
    } catch {
      // The next tick checks again after a missed answer.
    } finally {
      if (this.#windowCheck === check) this.#windowCheck = undefined;
    }
  }

  #cancelWindowCheck(): void {
    this.#windowCheck?.abort();
    this.#windowCheck = undefined;
  }

  async #startOver(): Promise<void> {
    if (this.busy || this.#detailsRead) return;
    if (this.phase !== "waiting") {
      await this.#returnToName();
      return;
    }
    this.busy = true;
    this.errorCode = "";
    this.#triedWithdrawal = true;
    this.#clock.stop();
    const generation = ++this.#requestGeneration;
    let status: "ended" | "approved";
    try {
      ({ status } = await this.api.withdrawJoin(this.joinId, {
        signal: AbortSignal.timeout(5_000),
      }));
    } catch (cause) {
      if (generation !== this.#requestGeneration) return;
      if ((cause as { code?: string }).code !== "device.unauthorized") {
        this.busy = false;
        this.errorCode = "server.internal";
        this.#clock.start();
        return;
      }
      status = "ended";
    }
    if (generation !== this.#requestGeneration) return;
    this.busy = false;
    if (status === "approved") await this.#confirmPairing(this.joinId);
    else await this.#returnToName();
  }

  async #returnToName(): Promise<void> {
    this.#leavePairingWait();
    await this.#focusName();
  }

  async #focusName(): Promise<void> {
    const generation = this.#requestGeneration;
    await this.updateComplete;
    if (generation === this.#requestGeneration && this.phase === "name") {
      this.shadowRoot!.querySelector<HTMLElement>("[data-name]")?.focus();
    }
  }

  #leavePairingWait(): void {
    this.#clock.stop();
    this.#cancelWindowCheck();
    this.#pairingName = "";
    this.#triedWithdrawal = false;
    this.attempted = false;
    this.errorCode = "";
    this.phase = "name";
  }

  /** A transient failure keeps waiting: a knock the device abandons on a network blip cannot be
   * resumed. */
  async #tick(): Promise<void> {
    if (this.phase !== "waiting" || this.#detailsRead) return;
    const generation = this.#requestGeneration;
    let status: string;
    try {
      ({ status } = await this.api.joinStatus());
    } catch {
      return;
    }
    if (generation !== this.#requestGeneration || this.phase !== "waiting" || this.#detailsRead)
      return;
    if (status === "pending") {
      this.#triedWithdrawal = false;
    } else if (status === "approved") {
      this.#clock.stop();
      await this.#confirmPairing(this.joinId);
    } else if (status === "not_approved") {
      this.#clock.stop();
      if (this.#triedWithdrawal) {
        await this.#returnToName();
      } else {
        this.phase = "refused";
        await this.updateComplete;
        this.shadowRoot!.querySelector<HTMLElement>("#pairing-heading")?.focus();
      }
    }
  }

  async #confirmPairing(deviceId: string): Promise<void> {
    const read = new AbortController();
    this.#detailsRead = read;
    const signal = AbortSignal.any([read.signal, AbortSignal.timeout(500)]);
    const identity = await this.api.getDeviceIdentity({ signal }).catch(() => undefined);
    if (read.signal.aborted) return;
    this.#detailsRead = undefined;
    this.#pairedKind =
      identity?.deviceId === deviceId ? kindOfFormFactor(identity.formFactor) : undefined;
    if (this.#pairedKind !== undefined && identity !== undefined) this.#pairingName = identity.name;
    this.phase = "paired";
    await this.updateComplete;
    if (this.phase !== "paired") return;
    this.shadowRoot!.querySelector<HTMLElement>("#paired-heading")?.focus();
    this.#pairedPause.schedule(() => {
      this.dispatchEvent(
        new CustomEvent("enrolled", { detail: { deviceId }, bubbles: true, composed: true }),
      );
    });
  }

  override render(): TemplateResult {
    return html`
      <div class="language-corner">
        <till-about-button></till-about-button>
        ${themeChooser()}
        <wt-language-chooser
          active=${currentLocale()}
          .loadLocales=${() => this.api.getLocales().then((r) => r.locales)}
        ></wt-language-chooser>
      </div>
      <section class=${this.phase === "paired" ? "screen paired" : "screen pairing-step"}>
        ${
          this.phase === "waiting"
            ? this.#renderWaiting()
            : this.phase === "refused"
              ? this.#renderRefused()
              : this.phase === "dashboard"
                ? this.#renderDashboardWait()
                : this.phase === "paired"
                  ? this.#renderPaired()
                  : this.#renderName()
        }
      </section>
    `;
  }

  #renderDashboardWait(): TemplateResult {
    const [before, between, after] = t("device.join_dashboard_hint").split(/\{(?:devices|add)\}/);
    return html`
      <p class="device-name">${this.#pairingName}</p>
      <h1 class="title" id="pairing-heading" tabindex="-1" aria-describedby="pairing-directions">
        ${t("device.join_dashboard_title")}
      </h1>
      <p class="hint" id="pairing-directions">
        ${before}<strong class="dashboard-path">${t("device.join_approval_link")}</strong
        >${between}<strong>${t("device.join_dashboard_add")}</strong>${after}
      </p>
      <p class="hint dashboard-status" role="status">
        <wt-spinner size="lg" decorative></wt-spinner>${t("device.join_dashboard_status")}
      </p>
      ${this.#renderPairingFoot()}
    `;
  }

  #renderPairingFoot(): TemplateResult {
    return html`
      <wt-foot-button-bar>
        ${formMessage(this.phase === "waiting" && this.errorCode !== "" ? codeMessage(this.errorCode) : "", "message")}
        ${
          this.phase === "refused"
            ? html` <wt-button
                data-retry
                variant="primary"
                ?loading=${this.busy}
                @click=${() => void this.#join(this.#pairingName)}
              >
                ${t("device.join_retry")}
              </wt-button>`
            : null
        }
        <wt-button
          data-start-over
          variant="secondary"
          ?disabled=${this.phase !== "waiting" && this.busy}
          ?loading=${this.phase === "waiting" && this.busy}
          @click=${this.#startOver}
        >
          ${t("device.join_start_over")}
        </wt-button>
      </wt-foot-button-bar>
    `;
  }

  #renderName(): TemplateResult {
    const nameError = this.attempted && this.name === "" ? t("form.name_required") : "";
    const bottom = [
      ...(this.errorCode === "" ? [] : [codeMessage(this.errorCode)]),
      ...(nameError === "" ? [] : [t("form.fix_fields")]),
    ].join(" ");
    return html`
      <h1 class="title">${t("device.join_name_title")}</h1>
      <p class="hint">
        ${t("device.join_name_hint")} ${t("device.join_approval_guide")}
        <strong class="dashboard-path">${t("device.join_approval_link")}</strong>.
      </p>
      <wt-input
        @keydown=${(e: KeyboardEvent) =>
          submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-submit]"))}
        data-name
        name="device-name"
        required
        .label=${t("device.join_name_label")}
        .value=${this.name}
        .error=${nameError}
        @wt-change=${(e: Event) => {
          e.stopPropagation();
          this.#onName(e);
        }}
      ></wt-input>
      <wt-form-actions>
        <wt-foot-button-bar slot="above" layout="row">
          ${formMessage(bottom, "message")}
          <slot name="actions-before"></slot>
          <wt-button
            data-submit
            variant="primary"
            ?disabled=${nameError !== ""}
            ?loading=${this.busy}
            @click=${() => void this.#join()}
          >
            ${t("device.join_submit")}
          </wt-button>
        </wt-foot-button-bar>
      </wt-form-actions>
    `;
  }

  #renderWaiting(): TemplateResult {
    const [before, after] = t("device.join_waiting_hint").split("{pair}");
    return html`
      <p class="device-name">${this.#pairingName}</p>
      <h1 class="title" id="pairing-heading" tabindex="-1" aria-describedby="pairing-directions">
        ${t("device.join_waiting_title")}
      </h1>
      <p class="hint" id="pairing-directions">
        ${before}<strong>${t("device.join_waiting_pair")}</strong>${after?.replace("{name}", () => this.#pairingName)}
      </p>
      <p
        class="number"
        data-number
        role="status"
        aria-label=${t("device.join_number_label").replace("{number}", this.verificationNumber)}
      >
        ${this.verificationNumber}
      </p>
      ${this.#renderPairingFoot()}
    `;
  }

  #renderRefused(): TemplateResult {
    return html`
      <p class="device-name">${this.#pairingName}</p>
      <h1 class="title" id="pairing-heading" tabindex="-1" aria-describedby="ended-reason">
        ${t("device.join_refused_title")}
      </h1>
      <p class="hint" id="ended-reason">${t("device.join_refused_hint")}</p>
      ${this.#renderPairingFoot()}
    `;
  }

  #renderPaired(): TemplateResult {
    const opening =
      this.#pairedKind === "pos"
        ? "device.paired_open_login"
        : this.#pairedKind === "kds_station"
          ? "device.paired_open_kitchen"
          : "device.paired_open";
    return html`
      ${largeSuccessMark}
      <h1 class="title" id="paired-heading" tabindex="-1" aria-describedby="paired-venue">
        ${fill(t("device.paired_title"), { name: this.#pairingName })}
      </h1>
      <p id="paired-venue">
        ${fill(t("device.paired_venue"), { venue: this.venueDisplayName })}${this.#pairedKind === "pos" ? ` ${t("device.paired_staff")}` : ""}
      </p>
      <p class="hint dashboard-status" role="status">
        <wt-spinner size="lg" decorative></wt-spinner>${t(opening)}
      </p>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-enrol-screen": TillEnrolScreen;
  }
}
