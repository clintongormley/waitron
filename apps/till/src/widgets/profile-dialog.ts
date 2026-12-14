import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { baseStyles, FormFeedback, saveActionState } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { recoveryLink } from "./recovery-refusal.js";
import { trackDialog } from "./track-dialog.js";
import { t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { ProfileChoice } from "../api/device-session-api.js";

/** Refusals about the profile chosen, shown under it rather than at the bottom. */
const ABOUT_CHOICE = new Set(["device_profile.not_approved", "device_profile.not_admitted"]);

const ORDER_NOTICES = {
  order_open: "profile.order_open",
  draft_unsaved: "profile.draft_unsaved",
  draft_replaced: "profile.draft_replaced",
} as const;

export type ProfileNotice = { code: string } | keyof typeof ORDER_NOTICES | null;

/**
 * Lets a signed-in person switch the device to another profile it is approved for. The dialog only
 * reports the choice; the app owns the request and says why a switch was refused.
 */
@customElement("till-profile-dialog")
export class TillProfileDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .fields {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) profiles: ProfileChoice[] = [];
  @property() activeProfileId = "";
  /** Why the last switch did not happen: the server's refusal, or the state of the order in
   * progress on this device. */
  @property({ attribute: false }) notice: ProfileNotice = null;
  @property({ type: Boolean }) busy = false;

  @state() private chosen = "";
  readonly #feedback = new FormFeedback(this);

  protected override willUpdate(changed: PropertyValues<this>): void {
    if ((changed.has("open") || changed.has("activeProfileId")) && this.open) {
      this.chosen = this.activeProfileId;
      this.#feedback.reset();
    }
    if (changed.has("notice")) this.#feedback.newRefusal();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (
      this.open &&
      !this.busy &&
      (changed.has("notice") || changed.get("busy") === true) &&
      this.#fieldError() !== ""
    )
      void this.#feedback.focus(this.renderRoot);
  }

  #emit<T>(type: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
  }

  #fieldError(): string {
    const code = typeof this.notice === "object" ? this.notice?.code : undefined;
    return code !== undefined && ABOUT_CHOICE.has(code) && this.#feedback.shows("choice")
      ? codeMessage(code)
      : "";
  }

  #bottomMessage(): string {
    const notice = this.notice;
    if (notice === null) return "";
    if (typeof notice === "string") return t(ORDER_NOTICES[notice]);
    if (ABOUT_CHOICE.has(notice.code)) return "";
    return notice.code === "device.payment_in_progress"
      ? t("profile.payment_recovery")
      : codeMessage(notice.code);
  }

  #switchState() {
    return saveActionState({ isDirty: () => this.chosen !== this.activeProfileId });
  }

  #switch(): void {
    if (this.#switchState().unchanged) return;
    this.#emit<{ profileId: string }>("profile-switch", { profileId: this.chosen });
  }

  override render() {
    if (!this.open) return nothing;
    const fieldError = this.#fieldError();
    const switchState = this.#switchState();
    return html`<wt-dialog
      ${trackDialog()}
      .open=${true}
      .heading=${t("profile.title")}
      .dismissible=${!this.busy}
      @wt-close=${() => this.#emit("close")}
    >
      <div class="fields">
        <wt-combobox
          name="profileId"
          search="auto"
          label=${t("profile.label")}
          searchPlaceholder=${t("form.combobox_search")}
          noResultsLabel=${t("form.combobox_no_results")}
          .options=${this.profiles.map((profile) => ({ value: profile.id, label: profile.name }))}
          .value=${live(this.chosen)}
          ?disabled=${this.busy}
          .error=${fieldError}
          .invalid=${fieldError !== ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.chosen = event.detail.value;
            this.#feedback.dismiss("choice");
          }}
        ></wt-combobox>
      </div>
      <wt-form-actions slot="footer" .error=${this.#bottomMessage()}>
        ${recoveryLink(typeof this.notice === "object" && this.notice?.code === "device.payment_in_progress" ? { code: this.notice.code, recoveryUrl: "/check-card-payments" } : null)}
        <wt-button
          slot="cancel"
          data-test="profile-cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => this.#emit("close")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="profile-switch"
          variant=${switchState.variant}
          ?disabled=${switchState.unchanged}
          ?loading=${this.busy}
          @click=${() => this.#switch()}
          >${t("profile.switch")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-profile-dialog": TillProfileDialog;
  }
}
