import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { conjunctionListParts } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import { format, formatLocale } from "./hours-view.js";
import { t } from "./strings.js";

const quotePeriod = (period: string) => format("floor_plans.default_period_name", { period });

@customElement("dashboard-floor-plan-default-confirmation")
export class FloorPlanDefaultConfirmation extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0 0 var(--wt-space-3);
      }
      .assigned {
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property() setName = "";
  @property({ attribute: false }) followers: string[] = [];
  @property({ attribute: false }) assigned: string[] = [];
  @property({ type: Boolean }) busy = false;
  @property() error = "";

  override render() {
    const language = formatLocale();
    const set = this.setName;
    const followers = this.followers;
    const assigned = this.assigned;
    const followed = t(
      followers.length === 1 ? "floor_plans.default_follower" : "floor_plans.default_followers",
    );
    const names = conjunctionListParts(followers, language).map(({ type, value }) =>
      type === "element" ? html`<strong>${quotePeriod(value)}</strong>` : value,
    );
    return html`<wt-modal
      open
      size="compact"
      .heading=${format("floor_plans.default_heading", { set })}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.dispatchEvent(new Event("floor-plan-default-cancel"));
      }}
    >
      ${
        followers.length
          ? html`<p>
              ${followed
                .split(/(\{periods\}|\{set\})/)
                .map((part) => (part === "{periods}" ? names : part === "{set}" ? set : part))}
            </p>`
          : nothing
      }
      ${
        assigned.length
          ? html`<p class="assigned">
              ${format(
                assigned.length === 1
                  ? "floor_plans.default_assigned_one"
                  : "floor_plans.default_assigned",
                {
                  periods: conjunctionListParts(assigned, language)
                    .map(({ type, value }) => (type === "element" ? quotePeriod(value) : value))
                    .join(""),
                },
              )}
            </p>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-modal")?.requestClose("cancel")}
          >${t("menu.cancel")}</wt-button
        >
        <wt-button
          variant="primary"
          ?disabled=${this.busy}
          ?loading=${this.busy}
          @click=${() => this.dispatchEvent(new Event("floor-plan-default-confirm"))}
          >${format("floor_plans.default_confirm", { set })}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-floor-plan-default-confirmation": FloorPlanDefaultConfirmation;
  }
}
