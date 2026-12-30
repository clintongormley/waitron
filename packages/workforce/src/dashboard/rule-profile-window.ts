import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { RuleFigures } from "@waitron/country";
import {
  codeMessage,
  invalidFieldsMessage,
  codeOf,
  currentLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  settingsCard,
  settingsCardStyles,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { hoursText } from "../hours-ui/strings.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import {
  hourRule,
  invalidHours,
  ruleDraft,
  ruleFigures,
  splitCard,
  type RuleDraft,
} from "./rule-fields.js";

type Draft = { name: string; rules: RuleDraft };
@customElement("wt-rule-profile-window")
export class RuleProfileWindow extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    css`
      wt-modal {
        --wt-dialog-surface: var(--wt-color-bg);
      }
      .form {
        display: grid;
        gap: var(--wt-space-5);
        container-type: inline-size;
        --wt-form-max-width: 100%;
        --wt-field-max-width: 100%;
      }
      .rule {
        display: grid;
        grid-template-columns: minmax(0, 1fr) calc(var(--wt-tap-min) * 4.5);
        gap: var(--wt-space-2) var(--wt-space-4);
        align-items: center;
        padding-block: var(--wt-space-3);
        border-block-end: 1px solid var(--wt-color-border);
      }
      .rule:first-of-type {
        padding-block-start: 0;
      }
      .rule:last-child {
        border-block-end: 0;
        padding-block-end: 0;
      }
      @container (max-width:26rem) {
        .rule {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      wt-disclosure::part(header) {
        margin-block-start: calc((1lh - var(--wt-tap-min)) / 2);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) start!: RuleFigures;
  @state() private draft!: Draft;
  @state() private busy = false;
  @state() private taken = false;
  @state() private refusal = "";
  private baseline!: Draft;
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private readonly feedback = new FormFeedback(this);
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (!this.isConnected || this.scope) return;
    if (!this.baseline)
      this.baseline = this.draft = { name: "", rules: ruleDraft(this.start, this.start) };
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => v,
      equal: (a, b) =>
        a.name === b.name &&
        JSON.stringify(ruleFigures(a.rules) ?? a.rules) ===
          JSON.stringify(ruleFigures(b.rules) ?? b.rules),
      restore: (v) => {
        this.draft = v;
      },
    });
    this.scope = scope;
    this.leave = coordinator;
    scope.commit(this.baseline);
  }
  private readonly beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.leave ||
      (await this.leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");
  private edit(patch: Partial<Draft>) {
    if (patch.name !== undefined) this.taken = false;
    this.refusal = "";
    this.draft = { ...this.draft, ...patch };
    this.scope!.changed();
  }
  private async save() {
    if (this.busy || saveActionState(this.scope).unchanged) return;
    this.feedback.press();
    const name = this.draft.name.trim(),
      figures = ruleFigures(this.draft.rules);
    if (!name || !figures) {
      if (!figures && invalidHours(this.draft.rules).some((key) => key in this.start.split))
        this.shadowRoot!.querySelector("wt-disclosure")!.open = true;
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.busy = true;
    this.taken = false;
    this.refusal = "";
    try {
      const detail = await this.request<{ id: string; revision: number }>(
        "/management-api/rule-profiles",
        "POST",
        { name, figures },
      );
      if (!this.isConnected) return;
      this.baseline = this.draft;
      this.scope!.commit(this.baseline);
      this.dispatchEvent(
        new CustomEvent("rule-profile-saved", { detail, bubbles: true, composed: true }),
      );
    } catch (error) {
      const code = codeOf(error);
      if (code === "rule_profile.name_taken") {
        this.taken = true;
        this.busy = false;
        await this.feedback.focus(this.shadowRoot!);
      } else this.refusal = codeMessage(code);
    } finally {
      this.busy = false;
    }
  }
  override render() {
    if (!this.draft) return nothing;
    const { name, rules } = this.draft;
    const s = saveActionState(this.scope);
    const check = this.feedback.attempted;
    const error = this.taken ? t("taken") : check && !name.trim() ? EMPTY_REQUIRED : "";
    const count = check ? invalidHours(rules).length + Number(!name.trim()) : 0;
    const edit = (rules: RuleDraft) => this.edit({ rules });
    const hour = (key: Parameters<typeof hourRule>[0]) => hourRule(key, rules, edit, check);
    return html`<wt-modal
      open
      heading=${t("add")}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
    >
      <div class="form" ?inert=${this.busy}>
        <wt-card raised
          ><wt-input
            required
            name="name"
            label=${t("name")}
            .value=${name}
            .error=${error}
            @wt-change=${(e: CustomEvent<{ value: string }>) => {
              e.stopPropagation();
              this.edit({ name: e.detail.value });
            }}
          ></wt-input
        ></wt-card>
        ${settingsCard({ id: "hours", heading: t("hours"), editing: false, action: nothing, body: html`${hour("maxDayMinutes")}${hour("maxWeekMinutes")}${hour("maxExtraWeekMinutes")}` })}
        ${settingsCard({ id: "rest", heading: t("restTitle"), editing: false, action: nothing, body: hour("minRestMinutes") })}
        ${splitCard(rules, edit, check)}
      </div>
      <wt-form-actions slot="footer" .error=${count ? invalidFieldsMessage(count) : this.refusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        <wt-button
          data-save
          variant=${s.variant}
          ?loading=${this.busy}
          ?disabled=${s.unchanged || count > 0}
          @click=${() => this.save()}
          >${hoursText(currentLocale(), "attendance.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-rule-profile-window": RuleProfileWindow;
  }
}
