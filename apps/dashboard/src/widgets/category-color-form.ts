import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type ColourUser,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import type { CalendarColour } from "@waitron/shared";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { menuColourField } from "./menu-colour-choices.js";
import { t } from "../i18n/t.js";

@customElement("dashboard-category-color-form")
export class CategoryColorForm extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    css`
      wt-colour-chooser {
        --wt-colour-chooser-reserve-room: 1;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property() heading = "";
  @property({ attribute: false }) color: CalendarColour | null = null;
  @property({ attribute: false }) inheritedColor: CalendarColour | null | undefined = undefined;
  @property({ attribute: false }) users: readonly ColourUser[] = [];
  /** Refusals keyed `color`, or any other key for one shown above the buttons. */
  @property({ attribute: false }) errors: Record<string, string> = {};
  /** What the person last chose, shown while it saves and after a refusal. */
  @state() private chosen: CalendarColour | null = null;
  #scope?: DraftScope<CalendarColour | null>;
  #leave?: LeaveCoordinator;
  readonly #feedback = new FormFeedback(this);

  override disconnectedCallback(): void {
    this.#dispose();
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("open") && this.open) this.chosen = this.color;
    if (changes.has("errors") || (changes.has("open") && this.open)) this.#feedback.newRefusal();
    if (!this.open) this.#dispose();
    else if (this.isConnected && !this.#scope) {
      const { coordinator, scope } = draftScopeFor<CalendarColour | null>(this, {
        id: this,
        current: () => this.chosen,
        snapshot: (color) => color,
        equal: (left, right) => left === right,
        restore: (color) => {
          this.chosen = color;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.color);
    }
  }

  protected override updated(changes: PropertyValues<this>): void {
    if (changes.has("errors") && this.errors.color) void this.#feedback.focus(this.shadowRoot!);
  }

  #dispose(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  #save(event: Event): void {
    event.stopPropagation();
    if (this.busy || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press(...Object.keys(this.errors));
    this.#emit("wt-choose", { color: this.chosen });
  }

  #emit(type: "wt-choose" | "wt-cancel", detail: { color: CalendarColour | null } | object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  override render() {
    const errors = Object.fromEntries(
      Object.entries(this.#feedback.remaining(this.errors)).filter(([, message]) => message),
    );
    const action = saveActionState(this.#scope);
    const bottom = this.#feedback.message(
      errors,
      new Set(errors.color ? ["color"] : []),
      t("form.fix_fields"),
    );
    return html`<wt-modal
      size="compact"
      .open=${this.open}
      .dismissible=${!this.busy}
      heading=${this.heading}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy && this.open && event.target === event.currentTarget)
          this.#emit("wt-cancel", {});
      }}
    >
      <div ?inert=${this.busy} class="fields">
        ${menuColourField({
          name: "category-color",
          color: this.chosen,
          inheritedColor: this.inheritedColor,
          users: this.users,
          busy: this.busy,
          error: errors.color ?? "",
          change: (color) => {
            this.chosen = color;
            this.#scope?.changed();
            this.#feedback.dismiss(...Object.keys(this.errors));
          },
        })}
      </div>
      <wt-form-actions slot="footer" .error=${this.open ? bottom : ""}>
        <wt-button
          slot="cancel"
          data-test="cancel"
          variant="secondary"
          .disabled=${this.busy}
          @click=${(event: Event) => {
            event.stopPropagation();
            void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
          }}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${action.variant}
          .disabled=${this.busy || action.unchanged}
          .loading=${this.busy}
          @click=${this.#save}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-category-color-form": CategoryColorForm;
  }
}
