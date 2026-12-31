import { personalRate, rateError } from "./contract-pay-fields.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { basisPointsToDecimal } from "@waitron/shared";
import type { CountryWorkRules } from "@waitron/country";
import {
  codeMessage,
  codeOf,
  currentLocale,
  readFailure,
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
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { hoursText } from "../hours-ui/strings.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

type Venue = {
  revision: number;
  socialSecurityBasisPoints?: number;
  break: CountryWorkRules["breakRule"];
};
type Draft = { minutes: string; hours: string; counts: boolean; rate: string };
type Field = "minutes" | "hours" | "rate";
const profiles = "/management-api/rule-profiles";

function invalid(field: Field, value: string) {
  if (!value) return EMPTY_REQUIRED;
  if (field === "minutes")
    return /^\d+$/.test(value) && Number(value) <= 120 ? "" : t("minutesRange");
  if (field === "rate") return rateError(value);
  const hours = Number(parseDecimalInput(value) ?? NaN);
  return hours >= 0 && hours <= 24 ? "" : t("hoursRange");
}

@customElement("wt-venue-rules-window")
export class VenueRulesWindow extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .fields + .first-read-notice {
        margin-block-start: var(--wt-space-3);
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
  @state() private busy: "save" | "reload" | undefined;
  @state() private conflict = false;
  @state() private failure?: ReturnType<typeof readFailure>;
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
    if (!this.baseline) this.load(this.venue);
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => ({ ...v }),
      equal: (a, b) =>
        a.counts === b.counts &&
        (["minutes", "hours", "rate"] as const).every(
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
    scope.commit(this.baseline);
  }
  private load({ revision, break: rule, socialSecurityBasisPoints }: Venue) {
    this.revision = revision;
    this.draft = {
      rate:
        socialSecurityBasisPoints === undefined
          ? ""
          : basisPointsToDecimal(socialSecurityBasisPoints),
      minutes: String(rule.minutes),
      hours: String(Number((rule.overMinutes / 60).toFixed(2))),
      counts: rule.counts,
    };
    this.baseline = this.draft;
    this.scope?.commit(this.baseline);
    this.conflict = false;
    this.failure = undefined;
    this.refusal = "";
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
    this.refusal = "";
    this.draft = { ...this.draft, ...change };
    this.scope!.changed();
  }
  private async submit(reload = false) {
    if (this.busy || (!reload && saveActionState(this.scope).unchanged)) return;
    if (!reload) {
      this.feedback.press();
      if (
        invalid("minutes", this.draft.minutes) ||
        invalid("hours", this.draft.hours) ||
        (this.baseline.rate && invalid("rate", this.draft.rate))
      ) {
        await this.feedback.focus(this.shadowRoot!);
        return;
      }
    }
    this.busy = reload ? "reload" : "save";
    this.refusal = "";
    try {
      if (reload) {
        const result = await this.request<{ venue: Venue }>(profiles, "GET");
        if (!this.isConnected) return;
        this.load(result.venue);
        await this.updateComplete;
        this.shadowRoot!.querySelector("wt-modal")!.focusHeading();
      } else {
        const { minutes, hours, counts } = this.draft;
        const rule = {
          minutes: Number(minutes),
          overMinutes: Math.round(Number(parseDecimalInput(hours)) * 60),
          counts,
        };
        const rate = personalRate(this.draft.rate);
        const settings = {
          break: rule,
          ...(rate !== null &&
            rate !== personalRate(this.baseline.rate) && { socialSecurityBasisPoints: rate }),
        };
        const { revision } = await this.request<{ revision: number }>(
          profiles + "/venue-rules",
          "PUT",
          { revision: this.revision, ...settings },
        );
        if (!this.isConnected) return;
        const venue = {
          revision,
          break: rule,
          ...(rate !== null && { socialSecurityBasisPoints: rate }),
        };
        this.load(venue);
        this.busy = undefined;
        await this.updateComplete;
        this.dispatchEvent(
          new CustomEvent("venue-rules-saved", { detail: venue, bubbles: true, composed: true }),
        );
      }
    } catch (error) {
      const code = codeOf(error);
      if (reload) this.failure = readFailure(error, t("loadError"));
      else if (code === "rule_profile.changed") this.conflict = true;
      else this.refusal = codeMessage(code);
    } finally {
      this.busy = undefined;
    }
  }
  private error(field: Field) {
    const value = this.draft[field];
    const check = value ? this.feedback.checksNumber(field) : this.feedback.attempted;
    return check ? invalid(field, value) : "";
  }
  private number(field: "minutes" | "hours", error: string) {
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
      .error=${error}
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
    const rate = this.baseline.rate && this.error("rate");
    const minutes = this.error("minutes"),
      hours = this.error("hours");
    return html`<wt-modal
      open
      size="compact"
      heading=${t("venue")}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
    >
      <div class="fields">
        ${this.number("minutes", minutes)}${this.number("hours", hours)}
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
        ${
          this.baseline.rate
            ? html`<wt-price-input
                  required
                  name="rate"
                  fixed-unit
                  unit="%"
                  label=${t("socialSecurity")}
                  decimal-locale=${currentLocale()}
                  .value=${this.draft.rate}
                  .error=${rate}
                  ?disabled=${this.busy}
                  @focusout=${() => this.feedback.leaveNumber("rate")}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => {
                    e.stopPropagation();
                    this.feedback.editNumber("rate");
                    this.edit({ rate: e.detail.value });
                  }}
                ></wt-price-input>
                <p>${t("rateEffect")}</p>`
            : nothing
        }
      </div>
      ${this.failure ? firstReadNotice(this.failure.unreachable ? "unreachable" : { failed: this.failure.message }, readStateCopy(currentLocale()), () => this.submit(true), true, this.busy === "reload") : nothing}
      <wt-form-actions slot="footer" .error=${this.conflict ? t("changed") : this.refusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        ${this.conflict ? html`<wt-button slot="cancel" data-reload ?disabled=${this.busy === "save"} ?loading=${this.busy === "reload"} variant="secondary" @click=${() => this.submit(true)}>${t("reload")}</wt-button>` : nothing}
        <wt-button
          data-save
          variant=${s.variant}
          ?loading=${this.busy === "save"}
          ?disabled=${s.unchanged || this.busy === "reload" || !!minutes || !!hours || !!rate}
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
