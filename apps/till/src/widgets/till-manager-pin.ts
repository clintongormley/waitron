import { MIN_PIN_LENGTH } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { firstReadNoticeStyles, listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import "@waitron/ui/src/components/wt-dialog.js";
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
import { firstReadNotice } from "./first-read-notice.js";
import { pinDots, pinDotsStyles } from "./pin-dots.js";
import "./numeric-pad.js";

export interface ManagerPinOptions {
  api: Pick<TillApi, "listManagerPinStaff" | "putManagerPin">;
  session: number;
}

export function managerPinLayer(options: ManagerPinOptions, manager: string) {
  return {
    key: "manager-pin",
    label: t("manager_pin.open"),
    description: "",
    rows: html`${keyed(options.session, html`<till-manager-pin data-keep-open .api=${options.api} .manager=${manager}></till-manager-pin>`)}`,
  };
}

@customElement("till-manager-pin")
export class TillManagerPin extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    formMessageStyles,
    pinDotsStyles,
    css`
      :host {
        display: block;
        padding-inline: var(--wt-space-4);
      }
      .staff {
        overflow: clip;
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      .staff wt-button {
        display: block;
        --wt-action-text-align: start;
      }
      .staff wt-button + wt-button {
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      .staff wt-button::part(button) {
        inline-size: 100%;
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .staff wt-button wt-icon {
        margin-inline-start: auto;
      }
      .staff small,
      .muted {
        color: var(--wt-color-text-muted);
      }
      .staff small {
        display: block;
      }
      /* The menu's row styles must not override the keypad and dialog actions. */
      :is(.handover, .first-content-read) {
        --wt-button-justify: initial;
        --wt-action-background: initial;
        --wt-action-border: initial;
        --wt-action-border-color: initial;
        --wt-action-disabled-opacity: initial;
        --wt-action-font-size: initial;
        --wt-action-hover: initial;
        --wt-action-padding: initial;
        --wt-action-radius: initial;
        --wt-action-text: initial;
        --wt-action-text-align: initial;
        --wt-action-weight: initial;
      }
      .handover {
        box-sizing: border-box;
        block-size: 100%;
        overflow: auto;
        padding: var(--wt-space-4);
      }
      .handover > wt-button {
        --wt-action-text: var(--wt-color-primary-text);
      }
      .entry {
        display: grid;
        justify-items: center;
        gap: var(--wt-space-3);
        text-align: center;
      }
      .entry :is(h1, p) {
        margin: 0;
      }
      .entry till-numeric-pad {
        --wt-action-background: var(--wt-color-surface-sunken);
        --wt-action-hover: var(--wt-color-field-fill);
        --wt-action-radius: var(--wt-radius-full);
        inline-size: min(100%, var(--wt-till-form-column-width));
      }
      .dots {
        min-block-size: var(--wt-font-size-lg);
      }
    `,
  ];

  @property({ attribute: false }) api!: ManagerPinOptions["api"];
  @property() manager = "";
  @state() private staff?: ManagerPinStaff[];
  @state() private read: FirstReadView = "quiet";
  @state() private person?: ManagerPinStaff;
  @state() private first = "";
  @state() private draft = "";
  @state() private error = "";
  @state() private busy = false;
  @state() private saved = false;
  #readAbort?: AbortController;

  override firstUpdated(): void {
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#readAbort?.abort();
    super.disconnectedCallback();
  }

  async #load() {
    const request = new AbortController();
    this.#readAbort = request;
    const stop = watchFirstRead((stage) => {
      if (!request.signal.aborted) this.read = stage;
    });
    try {
      this.staff = await this.api.listManagerPinStaff(request.signal);
    } catch (error) {
      if (!request.signal.aborted) this.read = failedTillRead(error, "login.load_failed");
    } finally {
      stop();
    }
  }

  #pick(person?: ManagerPinStaff) {
    this.person = person;
    this.first = this.draft = this.error = "";
    this.saved = false;
  }

  async #next() {
    if (this.busy || !this.person || this.draft.length < MIN_PIN_LENGTH) return;
    const person = this.person;
    if (this.first === "") {
      this.first = this.draft;
      this.draft = "";
      return;
    }
    if (this.draft !== this.first) {
      this.first = this.draft = "";
      this.error = t("visit.pin_mismatch");
      return;
    }
    this.busy = true;
    try {
      await this.api.putManagerPin(person.personId, this.first);
      this.staff = this.staff?.map((row) => (row === person ? { ...row, hasPin: true } : row));
      this.#pick();
      this.saved = true;
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      this.error =
        code === "person.not_found"
          ? t("manager_pin.unavailable")
          : code === "person.holds_more" || code === "authorization.not_permitted"
            ? t("manager_pin.refused")
            : codeMessage(code ?? "server.internal");
      this.first = this.draft = "";
    } finally {
      this.busy = false;
    }
  }

  override render() {
    const person = this.person;
    const title =
      person &&
      (this.first
        ? t("visit.repeat_pin")
        : fill(t("manager_pin.choose"), { name: person.firstNames || person.displayName }));
    return html` ${
        this.staff === undefined
          ? html`<div class="first-content-read">
              ${this.read !== "quiet" && !firstReadFailed(this.read) ? listReadShapes() : nothing}
              ${firstReadNotice(this.read, () => void this.#load(), true)}
            </div>`
          : this.staff.length === 0
            ? emptyReadMessage(t("login.no_staff"))
            : html` <div class="staff">
                  ${this.staff.map(
                    (row) =>
                      html` <wt-button variant="ghost" @click=${() => this.#pick(row)}>
                        <wt-initials
                          .name=${row.displayName}
                          .locale=${currentLocale()}
                        ></wt-initials>
                        <span
                          >${row.displayName}<small
                            >${t(row.hasPin ? "manager_pin.set" : "manager_pin.unset")}</small
                          ></span
                        >
                        <wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon>
                      </wt-button>`,
                  )}
                </div>
                <p class="muted">${t("manager_pin.hand_over")}</p>`
      }
      <div role="status">${this.saved ? t("visit.pin_changed") : nothing}</div>
      <wt-dialog
        full-screen
        .open=${person !== undefined}
        .dismissible=${!this.busy}
        .ariaLabel=${title ?? null}
        @wt-close=${() => {
          if (this.person) this.#pick();
        }}
      >
        ${
          person
            ? html`<div class="handover">
                <wt-button variant="ghost" .disabled=${this.busy} @click=${() => this.#pick()}
                  >${t("manager_pin.cancel")}</wt-button
                >
                <section class="entry">
                  <wt-initials
                    size="lg"
                    .name=${person.displayName}
                    .locale=${currentLocale()}
                  ></wt-initials>
                  <h1>${title}</h1>
                  <p class="muted">${fill(t("manager_pin.editor"), { name: this.manager })}</p>
                  <div class="dots">${pinDots(this.draft)}${formMessage(this.error)}</div>
                  <till-numeric-pad
                    mode="pin"
                    .value=${this.draft}
                    .disabled=${this.busy}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                      this.draft = event.detail.value;
                      this.error = "";
                    }}
                    @pad-enter=${() => void this.#next()}
                  ></till-numeric-pad>
                  <wt-button
                    variant="primary"
                    .loading=${this.busy}
                    .disabled=${this.draft.length < MIN_PIN_LENGTH}
                    @click=${() => void this.#next()}
                    >${t(this.first ? "visit.save" : "visit.next")}</wt-button
                  >
                </section>
              </div>`
            : nothing
        }
      </wt-dialog>`;
  }
}
