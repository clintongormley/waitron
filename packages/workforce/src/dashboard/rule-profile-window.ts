import { formatDayLength } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { RuleFigures } from "@waitron/country";
import {
  t as tableText,
  codeMessage,
  invalidFieldsMessage,
  codeOf,
  readFailure,
  currentLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  settingsRows,
  settingsCardStyles,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { hoursText } from "../hours-ui/strings.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import { changedRules } from "./custom-rules-card.js";
import * as fields from "./rule-fields.js";
import type { RuleDraft } from "./rule-fields.js";
import { applyFrom, inForce, type Dated } from "../dated-changes.js";
import { SHOWN_RULES } from "../shown-rules.js";
import { profilePeople, duration } from "./rule-profiles-tab.js";
import * as changes from "./changes-card.js";

const profileUrl = ({ id }: Profile) => "/management-api/rule-profiles/" + encodeURIComponent(id);
type Version = Dated & { figures: RuleFigures };
export interface Profile {
  id: string;
  name: string;
  revision: number;
  versions: Version[];
  uses: { personId: string; from: string; before: string | null }[];
}
function summary({ figures }: Version, edits?: RuleDraft, base?: RuleDraft, countryCode?: string) {
  const limit = (v: number | null, key: "week" | "rest", unit: "perWeek" | "resting") =>
    v === null ? t(key) + ": " + t("off") : duration(v, unit);
  const a = edits && fields.ruleFigures(edits),
    b = base && fields.ruleFigures(base);
  return [
    limit(figures.maxWeekMinutes, "week", "perWeek"),
    limit(figures.minRestMinutes, "rest", "resting"),
    a &&
      b &&
      fields.extraSummary(a.extraHours!) !== fields.extraSummary(b.extraHours!) &&
      t("extraTitle") + ": " + fields.extraSummary(figures.extraHours),
    ...(Object.keys(fields.yearlyLabels) as (keyof typeof fields.yearlyLabels)[]).map(
      (key) =>
        a?.[key] !== b?.[key] &&
        (key === "maxAdditionalYearBasisPoints"
          ? fields.additionalLabel(countryCode)
          : t(fields.yearlyLabels[key])) +
          ": " +
          fields.yearlyText(key, figures),
    ),
    a?.holidayExtraBasisPoints !== b?.holidayExtraBasisPoints &&
      t("holidayPay") + ": " + fields.premiumText(figures.holidayExtraBasisPoints),
    a?.publicHolidaysUseLeave !== b?.publicHolidaysUseLeave &&
      t("publicHolidaysUseLeave") + ": " + t(figures.publicHolidaysUseLeave ? "yes" : "no"),
    a?.holidayDays !== b?.holidayDays &&
      t("holidays") + ": " + fields.runLimit(figures.holidayDays),
    a?.fullTimeYearMinutes !== b?.fullTimeYearMinutes &&
      t("yearHours") +
        ": " +
        (figures.fullTimeYearMinutes === null
          ? t("calculated")
          : formatDayLength(figures.fullTimeYearMinutes, currentLocale())),
    a?.daysOff !== b?.daysOff && t("daysOff") + ": " + t(figures.daysOff ?? "off"),
    a?.maxDaysInRow !== b?.maxDaysInRow &&
      t("maxDaysInRow") + ": " + fields.runLimit(figures.maxDaysInRow),
    a?.maxStretchMinutes !== b?.maxStretchMinutes &&
      t("stretch") + ": " + duration(figures.maxStretchMinutes),
    a &&
      b &&
      fields.nightSummary(a.night!) !== fields.nightSummary(b.night!) &&
      t("night") + ": " + fields.nightSummary(figures.night, true),
    a?.maxDayMinutes !== b?.maxDayMinutes && t("dayLimit") + ": " + duration(figures.maxDayMinutes),
    a?.maxExtraWeekMinutes !== b?.maxExtraWeekMinutes &&
      t("extraLimit") + ": " + duration(figures.maxExtraWeekMinutes),
    a?.noticeDays !== b?.noticeDays &&
      t("noticeTitle") + ": " + fields.noticeSummary(figures.noticeDays),
    edits &&
      base &&
      fields.splitSummary(edits) !== fields.splitSummary(base) &&
      t("splitTitle") + ": " + fields.splitSummary(fields.ruleDraft(figures, figures)),
  ]
    .filter(Boolean)
    .join(edits ? ", " : " · ");
}
function sameRules(a: RuleDraft, b: RuleDraft) {
  return JSON.stringify(fields.ruleFigures(a) ?? a) === JSON.stringify(fields.ruleFigures(b) ?? b);
}
type Draft = { name: string; rules: RuleDraft; versions: Version[] };
@customElement("wt-rule-profile-window")
export class RuleProfileWindow extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    changes.changesCardStyles,
    firstReadNoticeStyles,
    css`
      wt-modal[size="standard"] {
        --wt-dialog-surface: var(--wt-color-bg);
      }
      .form + .first-read-notice {
        margin-block-start: var(--wt-space-3);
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
      .fields small {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .share {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .share wt-price-input {
        flex: 1;
        min-width: 0;
      }
      .share span {
        flex-shrink: 0;
      }
      .rule:has(wt-segmented-control) {
        grid-template-columns: minmax(0, 1fr);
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
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .night-label {
        margin-block-end: var(--wt-space-2);
      }
      .night-times {
        padding-block-end: var(--wt-space-3);
        border-block-end: 1px solid var(--wt-color-border);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) countryCode?: string;
  @property({ attribute: false }) start!: RuleFigures;
  @property({ attribute: false }) profile?: Profile;
  @property({ attribute: false }) today!: string;
  @state() private correction?: { row: Version; rules: RuleDraft };
  @state() private day?: string;
  @state() private draft!: Draft;
  @state() private busy?: "save" | "reload" | "delete";
  @state() private deletion?: { people?: number; error?: string };
  @state() private conflict = false;
  @state() private failure?: ReturnType<typeof readFailure>;
  @state() private taken = "";
  @state() private refusal = "";
  private opened?: Profile;
  private openedDay!: string;
  private retryDay?: string;
  private inner?: DraftScope<RuleDraft>;
  private readonly innerFeedback = new FormFeedback(this);
  private baseline!: Draft;
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private readonly feedback = new FormFeedback(this);
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.inner?.dispose();
    this.inner = undefined;
    this.correction = undefined;
    this.scope?.dispose();
    this.scope = undefined;
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (!this.isConnected || this.scope) return;
    if (!this.baseline) this.load();
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => v,
      equal: (a, b) =>
        a.name === b.name &&
        JSON.stringify(a.versions) === JSON.stringify(b.versions) &&
        sameRules(a.rules, b.rules),
      restore: (v) => (this.draft = v),
    });
    this.scope = scope;
    this.leave = coordinator;
    scope.commit(this.baseline);
  }
  private readonly guard = (scope: object) => async (reason: LeaveReason) =>
    !this.busy &&
    (!this.leave ||
      (await this.leave.request({ scopes: [scope], reason, proceed() {} })) === "proceeded");
  private readonly beforeClose = this.guard(this);
  private readonly beforeCorrectionClose = this.guard(this.innerFeedback);
  private edit(patch: Partial<Draft>) {
    if (patch.name !== undefined) this.taken = "";
    this.refusal = "";
    this.draft = { ...this.draft, ...patch };
    this.scope!.changed();
  }
  private load() {
    this.opened = this.profile;
    this.openedDay = this.today;
    this.retryDay = undefined;
    const current = this.opened
      ? inForce(this.opened.versions, this.openedDay)!.figures
      : this.start;
    this.baseline = this.draft = {
      name: this.opened?.name ?? "",
      versions: this.opened?.versions ?? [],
      rules: fields.ruleDraft(current, this.start),
    };

    this.scope?.commit(this.baseline);
    this.feedback.reset();
    this.conflict = false;
    this.taken = "";
    this.failure = undefined;
    this.refusal = "";
  }
  private async reload() {
    if (this.busy) return;
    this.busy = "reload";
    try {
      const data = await this.request<{ today: string; start: RuleFigures; profiles: Profile[] }>(
        "/management-api/rule-profiles",
        "GET",
      );
      if (!this.isConnected) return;
      const profile = data.profiles.find((row) => row.id === this.opened!.id);
      if (!profile) throw new Error();
      this.profile = profile;
      this.start = data.start;
      this.today = data.today;
      this.load();
      await this.updateComplete;
      this.shadowRoot!.querySelector("wt-modal")!.focusHeading();
    } catch (error) {
      this.failure = readFailure(error, t("loadError"));
      await this.updateComplete;
      this.shadowRoot?.querySelector(".first-read-notice")?.scrollIntoView({ block: "nearest" });
    } finally {
      this.busy = undefined;
    }
  }
  private async save(day?: string) {
    if (this.busy || saveActionState(this.scope).unchanged) return;
    this.feedback.press();
    const name = this.draft.name.trim(),
      figures = fields.ruleFigures(this.draft.rules);
    if (!name || !figures) {
      if (!figures) fields.openInvalidRules(this.shadowRoot!, this.draft.rules);
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    const profile = this.opened;
    if (profile && !day && !sameRules(this.draft.rules, this.currentRules())) {
      this.day = this.retryDay ?? this.openedDay;
      return;
    }
    this.day = undefined;
    this.retryDay = day;
    this.busy = "save";
    this.taken = "";
    this.refusal = "";
    try {
      let detail;
      if (profile) {
        let { versions } = this.draft;
        if (day) {
          const stored = inForce(versions, day)!.figures;
          const target = fields.ruleDraft(stored, this.start);
          const rules = fields.carryEdits(this.currentRules(), this.draft.rules, target);
          const applied = fields.ruleFigures(rules);
          if (!applied) {
            this.edit({ rules });
            await this.updateComplete;
            fields.openInvalidRules(this.shadowRoot!, rules);
            await this.feedback.focus(this.shadowRoot!);
            return;
          }
          versions = applyFrom(versions, day, { figures: { ...stored, ...applied } });
        }
        detail = await this.request(profileUrl(profile), "PUT", {
          name,
          revision: profile.revision,
          versions: versions.map((row) => ({
            ...row,
            figures: Object.fromEntries(SHOWN_RULES.map((key) => [key, row.figures[key]])),
          })),
        });
      } else
        detail = await this.request("/management-api/rule-profiles", "POST", { name, figures });
      this.saved(detail);
    } catch (error) {
      const code = codeOf(error);
      if (code === "rule_profile.name_taken") {
        this.taken = codeMessage(code);
        this.busy = undefined;
        await this.feedback.focus(this.shadowRoot!);
      } else if (this.opened && code === "rule_profile.changed") this.conflict = true;
      else this.refusal = codeMessage(code);
    } finally {
      this.busy = undefined;
    }
  }
  private saved(detail: unknown) {
    if (!this.isConnected) return;
    this.baseline = this.draft;
    this.scope!.commit(this.baseline);
    this.dispatchEvent(
      new CustomEvent("rule-profile-saved", { detail, bubbles: true, composed: true }),
    );
  }
  private async deleteProfile(profile: Profile) {
    if (this.busy || !this.deletion || this.deletion.people || profile.uses.length) return;
    this.busy = "delete";
    try {
      this.saved(await this.request(profileUrl(profile), "DELETE"));
    } catch (error) {
      const people = (error as { params?: { people?: number } } | null)?.params?.people;
      this.deletion =
        codeOf(error) === "rule_profile.in_use" && people
          ? { people }
          : { error: codeMessage(codeOf(error)) };
    } finally {
      this.busy = undefined;
    }
  }
  private deleteDialog(profile: Profile) {
    const { id, name, uses } = profile;
    const active = this.deletion!.people ?? profilePeople(profile, this.openedDay);
    const count = active || new Set(uses.map((use) => use.personId)).size;
    const message = active
      ? t(count === 1 ? "usesOne" : "usesMany")
      : t(count === 1 ? "hadOne" : "hadMany");
    const copy = {
      heading: t(active ? "inUse" : count ? "pastUse" : "deleteName").replace("{name}", () => name),
      summary: () => ({ sentence: "", ends: [], irreversible: t("irreversible") }),
      cancel: count ? t("close") : hoursText(currentLocale(), "action.cancel"),
      confirm: t("delete"),
      ends: "",
      refusals: "",
      retry: "",
      loading: "",
      refusal: () => "",
    };
    return html`<wt-delete-dialog
      open
      .closeOnly=${!!count}
      .impact=${{ target: { id, name }, ends: [], removes: [], refusals: [] }}
      .copy=${copy}
      .submitting=${this.busy === "delete"}
      .actionError=${this.deletion!.error ?? ""}
      @wt-delete-confirm=${() => this.deleteProfile(profile)}
      @wt-close=${(e: Event) => {
        e.stopPropagation();
        this.deletion = undefined;
      }}
    >
      ${count ? html`<span slot="blocked-detail">${message.replace("{n}", String(count))}</span>` : nothing}
    </wt-delete-dialog>`;
  }
  private currentRules() {
    return fields.ruleDraft(inForce(this.draft.versions, this.openedDay)!.figures, this.start);
  }
  private cards(rules: RuleDraft, edit: (rules: RuleDraft) => void, feedback: FormFeedback) {
    const field = (key: Parameters<typeof fields.ruleField>[0], label?: string) =>
      fields.ruleField(key, rules, edit, feedback, undefined, undefined, label);
    const allowance = fields.profileAllowance(rules, this.countryCode);
    const hours = allowance.allowanceMinutes / 60;
    const changeExtra = (next: RuleDraft) =>
      edit(
        fields.profileAllowance(next, this.countryCode).inScope
          ? next
          : { ...next, yearToleranceBasisPoints: fields.settledPercentage(next) },
      );
    const card = (title: string, body: unknown, subtitle?: string) =>
      html`<wt-card raised
        ><div class="fields">
          <div>
            <h3 class="rule-heading">${title}</h3>
            ${subtitle ? html`<small class="night-label">${subtitle}</small>` : nothing}
          </div>
          <div>${body}</div>
        </div></wt-card
      >`;
    return html`${card(t("hours"), html`${field("maxDayMinutes")}${field("maxWeekMinutes")}${fields.annualField("fullTimeYearMinutes", rules, edit, feedback, this.countryCode)}`)}
      ${card(t("extraTitle"), html`${field("maxExtraWeekMinutes")}${fields.extraFields(rules, changeExtra, feedback)}`, hours ? t("afterYear").replace("{h}", String(hours)) : undefined)}
      ${card(t("fullYear"), html`${fields.percentField("yearToleranceBasisPoints", rules, edit, feedback, undefined, allowance)}${field("makeUpMonths", allowance.on ? undefined : t("madeWithin"))}${field("maxPaidYearMinutes")}`)}
      ${card(t("partYear"), fields.percentField("maxAdditionalYearBasisPoints", rules, edit, feedback, undefined, undefined, this.countryCode))}
      ${card(t("restTitle"), html`${field("minRestMinutes")}${field("daysOff")}${fields.annualField("holidayDays", rules, edit, feedback, this.countryCode)}${fields.holidaySwitch(rules, edit)}${field("maxDaysInRow")}${field("maxStretchMinutes")}`)}
      ${fields.splitCard(rules, edit, feedback)}
      <wt-disclosure card heading=${t("nightTitle")}>
        ${fields.premiumSummary(rules, this.countryCode)}
        <div class="night-label">${t("night")}</div>
        ${fields.nightFields(rules, edit, feedback, fields.premiumField("holidayExtraBasisPoints", rules, edit, feedback, this.countryCode))} </wt-disclosure
      >${fields.noticeCard(rules, edit, feedback)}`;
  }
  private openCorrection(row: Version) {
    this.innerFeedback.reset();
    this.correction = { row, rules: fields.ruleDraft(row.figures, this.start) };
    this.inner = draftScopeFor<RuleDraft>(this, {
      id: this.innerFeedback,
      parent: this,
      current: () => this.correction!.rules,
      snapshot: (v) => v,
      equal: sameRules,
      restore: (rules) => (this.correction = { row, rules }),
    }).scope;
  }
  private correct(row: Version, rules: RuleDraft) {
    const figures = fields.ruleFigures(rules);
    const future = row.startsOn > this.openedDay;
    const state = saveActionState(this.inner);
    const edit = (rules: RuleDraft) => {
      this.correction = { row, rules };
      this.inner!.changed();
    };
    const modal = () => this.shadowRoot!.querySelectorAll("wt-modal")[1]!;
    const finish = (remove: boolean) => {
      if (remove ? !future : state.unchanged) return;
      if (!remove && !figures) {
        this.innerFeedback.press();
        fields.openInvalidRules(modal(), rules);
        void this.innerFeedback.focus(modal());
        return;
      }
      const versions = this.draft.versions;
      const current = inForce(versions, this.openedDay) === row;
      this.edit({
        versions: remove
          ? versions.filter((v) => v !== row)
          : versions.map((v) =>
              v === row ? { ...row, figures: { ...row.figures, ...figures } } : v,
            ),
        ...(current
          ? { rules: fields.carryEdits(this.currentRules(), this.draft.rules, rules) }
          : {}),
      });
      modal().open = false;
    };
    return html`<wt-modal
      open
      size="standard"
      heading=${t("editProfile")}
      description=${changes.changeLabel(row.startsOn)}
      description-subtitle
      .beforeClose=${this.beforeCorrectionClose}
      @wt-close=${(e: Event) => {
        e.stopPropagation();
        this.inner?.dispose();
        this.inner = undefined;
        this.correction = undefined;
        if (!this.draft.versions.some((v) => v.id === row.id))
          this.shadowRoot!.getElementById("changes")?.focus();
      }}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, (e.currentTarget as HTMLElement).querySelector("[data-done]"))}
    >
      <div class="form">${this.cards(rules, edit, this.innerFeedback)}</div>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary" @click=${() => modal().requestClose("cancel")}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        ${future ? html`<wt-button slot="cancel" data-remove variant="danger" @click=${() => finish(true)}>${t("removeChange")}</wt-button>` : nothing}
        <wt-button
          data-done
          variant=${state.variant}
          ?disabled=${state.unchanged || (!figures && this.innerFeedback.attempted)}
          @click=${() => finish(false)}
          >${tableText("table.done")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
  override render() {
    if (!this.draft) return nothing;
    const { name, rules, versions } = this.draft;
    const s = saveActionState(this.scope);
    const check = this.feedback.attempted;
    const error = this.taken || (check && !name.trim() ? EMPTY_REQUIRED : "");
    const count = check ? fields.invalidFields(rules).length + Number(!name.trim()) : 0;
    const edit = (rules: RuleDraft) => this.edit({ rules });
    const history = (row: Version) => {
      const previous = versions[versions.indexOf(row) - 1];
      return (
        (previous && changedRules(previous.figures, row.figures, this.countryCode)) || summary(row)
      );
    };
    const describe = (row: Version) => summary(row, rules, this.currentRules(), this.countryCode);
    const { day, opened, openedDay } = this;
    return html`<wt-modal
        open
        size="standard"
        heading=${t(this.opened ? "editProfile" : "add")}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
      >
        <div class="form" ?inert=${this.busy}>
          <wt-card raised
            ><div class="fields">
              <wt-input
                required
                name="name"
                label=${t("name")}
                .value=${name}
                .error=${error}
                @wt-change=${(e: CustomEvent<{ value: string }>) => {
                  e.stopPropagation();
                  this.edit({ name: e.detail.value });
                }}
              ></wt-input>
              ${this.opened ? settingsRows([{ label: t("people"), dataTest: "people", value: String(profilePeople(this.opened, this.openedDay)) }]) : nothing}
            </div></wt-card
          >
          ${this.cards(rules, edit, this.feedback)}
          ${this.opened ? changes.changesCard(versions, openedDay, history, (row) => this.openCorrection(row)) : nothing}
        </div>
        ${this.failure ? firstReadNotice(this.failure.unreachable ? "unreachable" : { failed: this.failure.message }, readStateCopy(currentLocale()), () => this.reload(), true, this.busy === "reload") : nothing}
        <wt-form-actions
          slot="footer"
          .error=${count ? invalidFieldsMessage(count) : this.conflict ? t("changed") : this.refusal}
        >
          <wt-button
            slot="cancel"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
            >${hoursText(currentLocale(), "action.cancel")}</wt-button
          >
          ${this.opened ? html`<wt-button slot="cancel" data-delete variant="danger" ?disabled=${!!this.busy} @click=${() => (this.deletion = {})}>${t("delete")}</wt-button>` : nothing}
          ${this.conflict ? html`<wt-button slot="cancel" data-reload ?disabled=${this.busy === "save"} ?loading=${this.busy === "reload"} variant="secondary" @click=${() => this.reload()}>${t("reload")}</wt-button>` : nothing}
          <wt-button
            data-save
            variant=${s.variant}
            ?loading=${this.busy === "save"}
            ?disabled=${s.unchanged || this.busy === "reload" || count > 0}
            @click=${() => this.save()}
            >${hoursText(currentLocale(), "attendance.save")}</wt-button
          >
        </wt-form-actions></wt-modal
      >
      ${this.deletion && this.opened ? this.deleteDialog(this.opened) : nothing}
      ${this.correction ? this.correct(this.correction.row, this.correction.rules) : nothing}
      ${
        opened && day !== undefined
          ? changes.changeDateWindow({
              day,
              details: changes.changeDetails(versions, day, openedDay, describe, opened.uses),
              change: (day) => (this.day = day),
              save: (day) => void this.save(day),
              cancel: () => (this.day = undefined),
            })
          : nothing
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-rule-profile-window": RuleProfileWindow;
  }
}
