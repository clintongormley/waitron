import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { CountryWorkRules } from "@waitron/country";
import {
  codeMessage,
  codeOf,
  currentLocale,
  invalidFieldsMessage,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  parseDecimalInput,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { hoursText } from "../hours-ui/strings.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

type Venue = { revision: number; break: CountryWorkRules["breakRule"] };
type Draft = { minutes: string; hours: string; counts: boolean };
type Field = "minutes" | "hours";
const profiles = "/management-api/rule-profiles";

function invalid(field: Field, value: string) {
  if (!value) return EMPTY_REQUIRED;
  if (field === "minutes")
    return /^\d+$/.test(value) && Number(value) <= 120 ? "" : t("minutesRange");
  const hours = Number(parseDecimalInput(value) ?? NaN);
  return hours >= 0 && hours <= 24 ? "" : t("hoursRange");
}

@customElement("wt-venue-rules-window")
export class VenueRulesWindow extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .fields {
        display: grid;
        gap: var(--wt-space-4);
        container-type: inline-size;
      }
      .two {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--wt-space-4);
        align-items: start;
      }
      @container (max-width:26rem) {
        .two {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      p {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) venue!: Venue;
  @state() private draft!: Draft;
  @state() private busy = false;
  @state() private refusal = "";
  private baseline!: Draft;
  private revision!: number;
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
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => ({ ...v }),
      equal: (a, b) =>
        a.counts === b.counts &&
        (["minutes", "hours"] as const).every(
          (field) =>
            a[field] === b[field] ||
            (!invalid(field, b[field]) && Number(parseDecimalInput(b[field])) === Number(a[field])),
        ),
      restore: (v) => {
        this.draft = v;
      },
    });
    this.scope = scope;
    this.leave = coordinator;
    if (!this.baseline) this.load(this.venue);
    else scope.commit(this.baseline);
  }
  private load({ revision, break: rule }: Venue) {
    this.revision = revision;
    this.draft = {
      minutes: String(rule.minutes),
      hours: String(rule.overMinutes / 60),
      counts: rule.counts,
    };
    this.baseline = this.draft;
    this.scope!.commit(this.baseline);
    this.feedback.reset();
  }
  private readonly beforeClose = async (reason: LeaveReason) => {
    if (this.busy) return false;
    return (
      !this.leave ||
      (await this.leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };
  private edit(change: Partial<Draft>) {
    this.draft = { ...this.draft, ...change };
    this.scope!.changed();
  }
  private async submit(reload = false) {
    if (this.busy || (!reload && saveActionState(this.scope).unchanged)) return;
    if (!reload) {
      this.feedback.press();
      if (invalid("minutes", this.draft.minutes) || invalid("hours", this.draft.hours)) {
        await this.feedback.focus(this.shadowRoot!);
        return;
      }
    }
    this.busy = true;
    this.refusal = "";
    try {
      if (reload) {
        const result = await this.request<{ venue: Venue }>(profiles, "GET");
        if (this.isConnected) this.load(result.venue);
      } else {
        const { minutes, hours, counts } = this.draft;
        const rule = {
          minutes: Number(minutes),
          overMinutes: Math.round(Number(parseDecimalInput(hours)) * 60),
          counts,
        };
        const { revision } = await this.request<{ revision: number }>(
          profiles + "/venue-rules",
          "PUT",
          { revision: this.revision, break: rule },
        );
        if (!this.isConnected) return;
        const venue = { revision, break: rule };
        this.load(venue);
        this.dispatchEvent(
          new CustomEvent("venue-rules-saved", { detail: venue, bubbles: true, composed: true }),
        );
      }
    } catch (error) {
      const code = codeOf(error);
      this.refusal = code === "rule_profile.changed" ? t("changed") : codeMessage(code);
    } finally {
      this.busy = false;
    }
  }
  private number(field: Field, error: string) {
    const hours = field === "hours";
    return html`<wt-number-stepper
      required
      name=${field}
      label=${t(hours ? "threshold" : "break")}
      unit=${hours ? "h" : "min"}
      .step=${hours ? 0.5 : 1}
      .max=${hours ? 24 : 120}
      .decimalLocale=${currentLocale()}
      .decreaseLabel=${(label: string) => t("decrease").replace("{label}", label)}
      .increaseLabel=${(label: string) => t("increase").replace("{label}", label)}
      .value=${this.draft[field]}
      .error=${this.feedback.attempted || this.feedback.checksNumber(field) ? error : ""}
      ?disabled=${this.busy}
      @focusout=${() => this.feedback.leaveNumber(field)}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        this.feedback.editNumber(field);
        this.edit({ [field]: e.detail.value });
      }}
    ></wt-number-stepper>`;
  }
  override render() {
    if (!this.draft) return nothing;
    const s = saveActionState(this.scope);
    const minutes = invalid("minutes", this.draft.minutes),
      hours = invalid("hours", this.draft.hours);
    const count = [minutes, hours].filter(Boolean).length;
    return html`<wt-modal
      open
      size="compact"
      heading=${t("venue")}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
    >
      <div class="fields">
        <div class="two">${this.number("minutes", minutes)}${this.number("hours", hours)}</div>
        <wt-switch
          name="counts"
          label=${t("counts")}
          .checked=${this.draft.counts}
          ?disabled=${this.busy}
          @wt-change=${(e: CustomEvent<{ checked: boolean }>) => {
            e.stopPropagation();
            this.edit({ counts: e.detail.checked });
          }}
        ></wt-switch>
        <p>${t("effect")}</p>
      </div>
      <wt-form-actions
        slot="footer"
        .error=${this.feedback.attempted && count ? invalidFieldsMessage(count) : this.refusal}
      >
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        ${this.refusal ? html`<wt-button slot="cancel" data-reload variant="secondary" @click=${() => this.submit(true)}>${t("reload")}</wt-button>` : nothing}
        <wt-button
          data-save
          variant=${s.variant}
          ?loading=${this.busy}
          ?disabled=${s.unchanged || this.busy || (this.feedback.attempted && count > 0)}
          @click=${() => this.submit()}
          >${hoursText(currentLocale(), "attendance.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-venue-rules-window": VenueRulesWindow;
  }
}
