import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formatBoxTime } from "../box-time-format.js";
import { baseStyles } from "../base-styles.js";
import { choicesBesideClose } from "../choices-beside-close.js";
import { MediaQueryController } from "../media-query-controller.js";
import { boxTimeWord, type BoxTimeWord } from "../i18n/box-time.js";
import "./wt-button.js";
import "./wt-dialog.js";
import "./wt-form-actions.js";

export type BoxTimeChoice = "server" | "device" | "yes";
export type BoxTimeAction = BoxTimeChoice | "correct" | "check-again" | "admin" | "close";

export type BoxTimeView =
  | { kind: "loading" }
  | { kind: "waiting" }
  | { kind: "done"; text: string }
  | { kind: "refused"; text: string; checkAgain?: boolean; admin?: boolean }
  | {
      kind: "ask";
      boxAt: number;
      deviceAt?: number;
      differs: boolean;
      keepOffered?: boolean;
      sending?: BoxTimeChoice | "check-again";
      correcting?: boolean;
      error?: string;
      checkAgain?: boolean;
    };

@customElement("wt-box-time-dialog")
export class WtBoxTimeDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host([required]) wt-dialog::part(heading-row),
      wt-dialog[waiting]::part(heading-row) {
        inline-size: 100%;
        justify-content: space-between;
        align-items: center;
        gap: var(--wt-space-3);
        padding-inline-end: 0;
      }
      .words[autofocus]:focus-visible {
        outline: none;
      }
      .words p {
        margin: 0 0 var(--wt-space-3);
      }
      .clocks {
        margin: 0 0 var(--wt-space-3);
      }
      .clocks div {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        column-gap: var(--wt-space-3);
        margin-block-end: var(--wt-space-2);
      }
      .clocks dd {
        margin: 0;
        font-weight: var(--wt-font-weight-medium);
        text-wrap: nowrap;
      }
      .words p.question {
        margin: 0 0 var(--wt-space-2);
      }
      wt-button[slot="cancel"] {
        text-wrap: nowrap;
      }
    `,
    choicesBesideClose('wt-button[data-box-time="close"]'),
  ];

  // Upright only: on a small phone held sideways a stack covers the times above it.
  readonly #phone = new MediaQueryController(
    this,
    "(max-width: 40rem) and (orientation: portrait)",
  );

  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) required = false;
  @property({ type: Boolean }) seconds = false;
  @property() locale = "en-GB";
  @property() timeZone?: string;
  @property({ attribute: false }) view: BoxTimeView = { kind: "loading" };

  #t(key: BoxTimeWord): string {
    return boxTimeWord(this.locale, key);
  }

  #choose(event: Event, action: BoxTimeAction): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-box-time-action", { detail: { action }, bubbles: true, composed: true }),
    );
  }

  #button(
    name: string,
    label: BoxTimeWord,
    action: BoxTimeAction,
    opts: { secondary?: boolean; cancel?: boolean; busy?: boolean; disabled?: boolean } = {},
  ): TemplateResult {
    return html`<wt-button
      slot=${opts.cancel ? "cancel" : nothing}
      variant=${opts.secondary || opts.cancel ? "secondary" : "primary"}
      data-box-time=${name}
      .loading=${opts.busy === true}
      .disabled=${opts.disabled === true}
      @click=${(event: Event) => this.#choose(event, action)}
      >${this.#t(label)}</wt-button
    >`;
  }

  #body(): TemplateResult {
    const view = this.view;
    const close = this.required
      ? nothing
      : this.#button("close", "box_time.close", "close", { cancel: true });
    if (view.kind === "waiting")
      return html`<div class="words" tabindex="-1" autofocus><slot></slot></div>
        <wt-form-actions>${close}</wt-form-actions>`;
    if (view.kind === "refused") {
      return html`<wt-form-actions ?stacked=${this.#phone.matches} .error=${view.text}>
        ${close}
        ${view.checkAgain ? this.#button("check-again", "box_time.check_again", "check-again") : nothing}
        ${view.admin ? this.#button("admin", "box_time.admin", "admin") : nothing}
      </wt-form-actions>`;
    }
    if (view.kind !== "ask") {
      return html`<div class="words" data-box-time-words>
          <p>${view.kind === "done" ? view.text : this.#t("box_time.loading")}</p>
        </div>
        <wt-form-actions ?stacked=${this.#phone.matches}>${close}</wt-form-actions>`;
    }
    const choice = (
      name: string,
      label: BoxTimeWord,
      action: BoxTimeAction,
      secondary = false,
      cancel = false,
    ) =>
      this.#button(name, label, action, {
        secondary,
        cancel,
        busy: view.sending !== undefined && view.sending === action,
        disabled: view.sending !== undefined,
      });
    return html`<div
        class="words"
        data-box-time-words
        ?autofocus=${this.required}
        tabindex=${this.required ? "-1" : nothing}
      >
        <p>${this.#t("box_time.important")}</p>
        <dl class="clocks">
          <div>
            <dt>${this.#t("box_time.server_says")}</dt>
            <dd>${formatBoxTime(view.boxAt, this.locale, this.seconds, this.timeZone)}</dd>
          </div>
          ${
            view.deviceAt === undefined
              ? nothing
              : html`<div>
                  <dt>${this.#t("box_time.device_says")}</dt>
                  <dd>${formatBoxTime(view.deviceAt, this.locale, this.seconds, this.timeZone)}</dd>
                </div>`
          }
        </dl>
        <p class="question">
          ${this.#t(view.correcting ? "box_time.correct_device" : view.differs ? "box_time.which_correct" : "box_time.is_correct")}
        </p>
      </div>
      <wt-form-actions ?stacked=${this.#phone.matches} .error=${view.error ?? ""}>
        ${this.required ? nothing : choice("close", "box_time.close", "close", true, !view.differs || view.correcting)}
        ${
          view.correcting
            ? view.checkAgain
              ? choice("check-again", "box_time.check_again", "check-again")
              : nothing
            : view.differs
              ? html`${choice("server", "box_time.server", view.keepOffered ? "server" : "correct")}${choice("device", "box_time.device", "device")}${choice("both-wrong", "box_time.both_wrong", "correct", true)}`
              : html`${choice("no", "box_time.no", "correct", true)}${choice("yes", "box_time.yes", "yes")}`
        }
      </wt-form-actions>`;
  }

  override render(): TemplateResult {
    const ask = this.view.kind === "ask" ? this.view : undefined;
    return html`<wt-dialog
      ?waiting=${this.view.kind === "waiting"}
      .open=${this.open}
      .heading=${this.#t("box_time.title")}
      ?form-width=${this.view.kind === "refused"}
      .dismissible=${!this.required && ask?.sending === undefined}
      ?dismiss-on-backdrop=${!this.required && ask !== undefined && !ask.correcting}
      @wt-close=${(event: Event) => {
        if (event.target === event.currentTarget) this.#choose(event, "close");
      }}
      >${this.#body()}<slot name="help" slot="help"></slot
    ></wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-box-time-dialog": WtBoxTimeDialog;
  }
}
