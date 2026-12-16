import { MIN_PIN_LENGTH } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { TillApi } from "../api/client.js";
import type { ManagerPinStaff } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  failedTillRead,
  firstReadFailed,
  watchFirstRead,
  type FirstReadView,
} from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { pinCircles, pinCirclesStyles, PinShake } from "./pin-dots.js";
import { NewPinStep } from "./till-new-pin-step.js";
import "./numeric-pad.js";
import { trackDialog } from "./track-dialog.js";

export interface ManagerPinOptions {
  api: Pick<TillApi, "listManagerPinStaff" | "putManagerPin">;
  session: number;
  prepare?: (open: () => void) => void;
  finish?: (saved: boolean) => void;
}

export function managerPinLayer(
  options: ManagerPinOptions,
  choose: (person: ManagerPinStaff) => void,
) {
  return {
    key: "manager-pin",
    label: t("manager_pin.open"),
    description: "",
    rows: html`${keyed(options.session, html`<till-manager-pin-staff data-keep-open .api=${options.api} .choose=${choose}></till-manager-pin-staff>`)}`,
  };
}

@customElement("till-manager-pin-staff")
class TillManagerPinStaff extends LitElement {
  static override styles = [
    baseStyles,
    ...firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      .staff wt-menu-row {
        --wt-sheet-row-divider-width: 0px;
        overflow-wrap: anywhere;
      }
      .staff wt-initials {
        --wt-tap-min: calc(var(--wt-space-6) + var(--wt-space-1));
      }
      .hand-over {
        margin: var(--wt-space-3) var(--wt-menu-row-padding-start);
        text-wrap: balance;
        color: var(--wt-color-text-muted);
      }
      /* The shared Retry keeps its button border inside More's borderless rows. */
      .first-content-read wt-button {
        --wt-action-background: initial;
        --wt-action-border: initial;
        --wt-action-border-color: initial;
        --wt-action-danger-text: initial;
        --wt-action-disabled-opacity: initial;
        --wt-action-font-size: initial;
        --wt-action-gap: initial;
        --wt-action-hover: initial;
        --wt-action-icon-color: initial;
        --wt-action-padding: initial;
        --wt-action-radius: initial;
        --wt-action-text: initial;
        --wt-action-text-align: initial;
        --wt-action-weight: initial;
      }
      .first-read-notice {
        margin-inline: var(--wt-space-5);
      }
      .read-list-shapes {
        border: 0;
        border-radius: 0;
        background: transparent;
      }
    `,
  ];

  @property({ attribute: false }) api!: Pick<TillApi, "listManagerPinStaff">;
  @property({ attribute: false }) choose!: (person: ManagerPinStaff) => void;
  @state() private staff?: ManagerPinStaff[];
  @state() private read: FirstReadView = "quiet";
  #readAbort?: AbortController;

  override firstUpdated(): void {
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#readAbort?.abort();
    super.disconnectedCallback();
  }

  async #load() {
    this.#readAbort?.abort();
    const request = new AbortController();
    this.#readAbort = request;
    this.read = "quiet";
    const stop = watchFirstRead((stage) => {
      if (!request.signal.aborted) this.read = stage;
    });
    try {
      const staff = await this.api.listManagerPinStaff(request.signal);
      if (!request.signal.aborted) this.staff = staff;
    } catch (error) {
      if (!request.signal.aborted) this.read = failedTillRead(error, "login.load_failed");
    } finally {
      stop();
    }
  }

  override render() {
    return html`${
      this.staff === undefined
        ? html`<div class="first-content-read">
            ${this.read === "waiting" || firstReadFailed(this.read) ? firstReadNotice(this.read, () => this.#load(), true) : nothing}
            ${this.read !== "quiet" && !firstReadFailed(this.read) ? listReadShapes() : nothing}
          </div>`
        : this.staff.length === 0
          ? emptyReadMessage(t("login.no_staff"))
          : html` <div class="staff">
                ${this.staff.map(
                  (row, index, staff) =>
                    html`<wt-menu-row
                      action
                      chevron
                      ?divider=${index < staff.length - 1}
                      .label=${row.displayName}
                      .description=${t(row.hasPin ? "manager_pin.set" : "manager_pin.unset")}
                      @click=${() => this.choose(row)}
                    >
                      <wt-initials
                        slot="leading"
                        .name=${row.displayName}
                        .locale=${currentLocale()}
                      ></wt-initials>
                    </wt-menu-row>`,
                )}
              </div>
              <p class="hand-over">${t("manager_pin.hand_over")}</p>`
    }`;
  }
}

@customElement("till-manager-pin")
export class TillManagerPin extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    pinCirclesStyles,
    css`
      wt-top-bar::part(heading) {
        visibility: hidden;
      }
      .entry {
        display: grid;
        justify-items: center;
        inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-till-form-column-width));
        margin: var(--wt-space-4) auto;
        gap: var(--wt-space-3);
        text-align: center;
        /* With the 12 px gap, the line sits 16 px under what is above it and 12 px over what follows. */
        --wt-form-message-margin: var(--wt-space-1) 0 0;
      }
      .entry h1,
      .entry p:not(.form-message) {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .entry h1 {
        font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
      }
      .entry till-numeric-pad,
      .entry wt-button {
        inline-size: 100%;
      }
    `,
  ];

  @property({ attribute: false }) api!: Pick<TillApi, "putManagerPin">;
  @property({ attribute: false }) person!: ManagerPinStaff;
  @property() manager = "";
  @property({ attribute: false }) finish?: ManagerPinOptions["finish"];
  @state() private draft = "";
  @state() private error = "";
  @state() private busy = false;
  @property({ attribute: false }) reducedMotion?: boolean;
  readonly #shake = new PinShake(this);
  @state() private mismatch = 0;
  readonly #pinStep = new NewPinStep(() => this.requestUpdate());

  #done(saved: boolean) {
    if (!this.isConnected || (!saved && this.busy)) return;
    this.finish?.(saved);
  }

  async #next() {
    if (this.busy || this.draft.length < MIN_PIN_LENGTH) return;
    const result = this.#pinStep.advance(this.draft);
    if (result === undefined) {
      this.draft = "";
      return;
    }
    if ("mismatch" in result) {
      this.mismatch = this.draft.length;
      this.draft = "";
      this.#shake.shake();
      return;
    }
    this.busy = true;
    try {
      await this.api.putManagerPin(this.person.personId, result.pin);
      this.#done(true);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      this.error =
        code === "person.not_found"
          ? t("manager_pin.unavailable")
          : code === "person.holds_more" || code === "authorization.not_permitted"
            ? t("manager_pin.refused")
            : codeMessage(code ?? "server.internal");
      this.#pinStep.reset();
      this.draft = "";
    } finally {
      this.busy = false;
    }
  }

  override render() {
    const person = this.person;
    const title = this.#pinStep.repeating
      ? t("visit.repeat_pin")
      : fill(t("manager_pin.choose"), { name: person.firstNames || person.displayName });
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      .open=${true}
      .dismissible=${!this.busy}
      .ariaLabel=${title}
      @wt-close=${() => this.#done(false)}
    >
      <wt-full-screen-panel>
        <wt-top-bar
          slot="header"
          .backLabel=${t("manager_pin.cancel")}
          .backDisabled=${this.busy}
          @wt-back=${() => this.#done(false)}
        ></wt-top-bar>
        <section class="entry">
          <wt-initials
            size="lg"
            .name=${person.displayName}
            .locale=${currentLocale()}
          ></wt-initials>
          <h1>${title}</h1>
          ${pinCircles({ typed: this.draft.length, prompt: fill(t("manager_pin.editor"), { name: this.manager }), sent: this.mismatch, line: this.mismatch ? t("visit.pin_mismatch") : "" })}
          <till-numeric-pad
            mode="pin"
            .value=${this.draft}
            .disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              this.draft = event.detail.value;
              this.mismatch = 0;
              this.error = "";
            }}
            @pad-enter=${() => void this.#next()}
          ></till-numeric-pad>
          ${formMessage(this.error)}
          <wt-button
            variant="primary"
            .loading=${this.busy}
            .disabled=${this.draft.length < MIN_PIN_LENGTH}
            @click=${() => void this.#next()}
            >${t(this.#pinStep.repeating ? "visit.save" : "visit.next")}</wt-button
          >
        </section>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-manager-pin-staff": TillManagerPinStaff;
    "till-manager-pin": TillManagerPin;
  }
}
