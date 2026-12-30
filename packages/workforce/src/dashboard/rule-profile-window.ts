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
  settingsCard,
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
import {
  hourRule,
  invalidHours,
  ruleDraft,
  ruleFigures,
  splitCard,
  type RuleDraft,
} from "./rule-fields.js";

import { applyFrom, inForce, type Dated } from "../dated-changes.js";
import { SHOWN_RULES } from "../shown-rules.js";
import { profilePeople, duration } from "./rule-profiles-tab.js";
import { changesCard, changeLabel, changeDateWindow, changeDetails } from "./changes-card.js";

type Version = Dated & { figures: RuleFigures };
export interface Profile {
  id: string;
  name: string;
  revision: number;
  versions: Version[];
  uses: { personId: string; from: string; before: string | null }[];
}
function summary({ figures }: Version) {
  return [
    duration(figures.maxWeekMinutes, "perWeek"),
    duration(figures.minRestMinutes, "resting"),
  ].join(" · ");
}
type Draft = { name: string; rules: RuleDraft; versions: Version[] };
@customElement("wt-rule-profile-window")
export class RuleProfileWindow extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    firstReadNoticeStyles,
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
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding-inline: 0;
      }
      wt-disclosure::part(header) {
        margin-block-start: calc((1lh - var(--wt-tap-min)) / 2);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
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
    if (!this.baseline) this.load();
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => v,
      equal: (a, b) =>
        a.name === b.name &&
        JSON.stringify(a.versions) === JSON.stringify(b.versions) &&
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
  private load() {
    const current = this.profile ? inForce(this.profile.versions, this.today)!.figures : this.start;
    this.baseline = this.draft = {
      name: this.profile?.name ?? "",
      versions: this.profile?.versions ?? [],
      rules: ruleDraft(current, this.start),
    };

    this.scope?.commit(this.baseline);
    this.feedback.reset();
    this.conflict = this.taken = false;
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
      const profile = data.profiles.find((row) => row.id === this.profile!.id);
      if (!profile) throw new Error();
      this.profile = profile;
      this.start = data.start;
      this.today = data.today;
      this.load();
      await this.updateComplete;
      this.shadowRoot!.querySelector("wt-modal")!.focusHeading();
    } catch (error) {
      this.failure = readFailure(error, t("loadError"));
    } finally {
      this.busy = undefined;
    }
  }
  private async save(day?: string) {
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
    const profile = this.profile;
    if (
      profile &&
      !day &&
      JSON.stringify(figures) !==
        JSON.stringify(
          ruleFigures(ruleDraft(inForce(this.draft.versions, this.today)!.figures, this.start)),
        )
    ) {
      this.day = this.today;
      return;
    }
    this.day = undefined;
    this.busy = "save";
    this.taken = false;
    this.refusal = "";
    try {
      let detail;
      if (profile) {
        const versions = day
          ? applyFrom(this.draft.versions, day, {
              figures: { ...inForce(this.draft.versions, day)!.figures, ...figures },
            })
          : this.draft.versions;
        detail = await this.request(
          "/management-api/rule-profiles/" + encodeURIComponent(profile.id),
          "PUT",
          {
            name,
            revision: profile.revision,
            versions: versions.map((row) => ({
              ...row,
              figures: Object.fromEntries(SHOWN_RULES.map((key) => [key, row.figures[key]])),
            })),
          },
        );
      } else
        detail = await this.request<{ id: string; revision: number }>(
          "/management-api/rule-profiles",
          "POST",
          { name, figures },
        );
      this.saved(detail);
    } catch (error) {
      const code = codeOf(error);
      if (code === "rule_profile.name_taken") {
        this.taken = true;
        this.busy = undefined;
        await this.feedback.focus(this.shadowRoot!);
      } else if (this.profile && code === "rule_profile.changed") this.conflict = true;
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
      this.saved(
        await this.request(
          "/management-api/rule-profiles/" + encodeURIComponent(profile.id),
          "DELETE",
        ),
      );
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
    const active = this.deletion!.people ?? profilePeople(profile, this.today);
    const count = active || new Set(uses.map((use) => use.personId)).size;
    const message = active
      ? t(count === 1 ? "usesOne" : "usesMany")
      : t(count === 1 ? "hadOne" : "hadMany");
    const copy = {
      heading: t(count ? "inUse" : "deleteName").replace("{name}", () => name),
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
  private cards(rules: RuleDraft, edit: (rules: RuleDraft) => void, check: boolean) {
    const hour = (key: Parameters<typeof hourRule>[0]) => hourRule(key, rules, edit, check);
    return html` ${settingsCard({ id: "hours", heading: t("hours"), editing: false, action: nothing, body: html`${hour("maxDayMinutes")}${hour("maxWeekMinutes")}${hour("maxExtraWeekMinutes")}` })}
    ${settingsCard({ id: "rest", heading: t("restTitle"), editing: false, action: nothing, body: hour("minRestMinutes") })}
    ${splitCard(rules, edit, check)}`;
  }
  private correct(row: Version, rules: RuleDraft) {
    const figures = ruleFigures(rules);
    const future = row.startsOn > this.today;
    const finish = (remove: boolean) => {
      if (remove ? !future : !figures) return;
      const versions = this.draft.versions;
      const current =
        inForce(versions, this.today) === row &&
        JSON.stringify(ruleFigures(this.draft.rules)) ===
          JSON.stringify(ruleFigures(ruleDraft(row.figures, this.start)));
      this.edit({
        versions: remove
          ? versions.filter((v) => v !== row)
          : versions.map((v) =>
              v === row ? { ...row, figures: { ...row.figures, ...figures } } : v,
            ),
        ...(current ? { rules } : {}),
      });
      this.correction = undefined;
    };
    return html`<wt-modal
      open
      heading=${changeLabel(row.startsOn)}
      @wt-close=${() => (this.correction = undefined)}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, (e.currentTarget as HTMLElement).querySelector("[data-done]"))}
    >
      <div class="form">
        ${this.cards(rules, (rules) => (this.correction = { row, rules }), true)}
      </div>
      <wt-form-actions slot="footer">
        ${future ? html`<wt-button slot="secondary" data-remove variant="danger" @click=${() => finish(true)}>${t("removeChange")}</wt-button>` : nothing}
        <wt-button slot="cancel" variant="secondary" @click=${() => (this.correction = undefined)}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        <wt-button data-done variant="primary" ?disabled=${!figures} @click=${() => finish(false)}
          >${tableText("table.done")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
  override render() {
    if (!this.draft) return nothing;
    const { name, rules } = this.draft;
    const s = saveActionState(this.scope);
    const check = this.feedback.attempted;
    const error = this.taken ? t("taken") : check && !name.trim() ? EMPTY_REQUIRED : "";
    const count = check ? invalidHours(rules).length + Number(!name.trim()) : 0;
    const edit = (rules: RuleDraft) => this.edit({ rules });
    return html`<wt-modal
        open
        heading=${t(this.profile ? "editProfile" : "add")}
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
              ${this.profile ? settingsRows([{ label: t("people"), dataTest: "people", value: String(profilePeople(this.profile, this.today)) }]) : nothing}
            </div></wt-card
          >
          ${this.cards(rules, edit, check)}
          ${this.profile ? changesCard(this.draft.versions, this.today, summary, (row) => (this.correction = { row, rules: ruleDraft(row.figures, this.start) })) : nothing}
        </div>
        ${this.failure ? firstReadNotice(this.failure.unreachable ? "unreachable" : { failed: this.failure.message }, readStateCopy(currentLocale()), () => this.reload(), true, this.busy === "reload") : nothing}
        <wt-form-actions
          slot="footer"
          .error=${count ? invalidFieldsMessage(count) : this.conflict ? t("changed") : this.refusal}
        >
          ${this.profile ? html`<wt-button slot="secondary" data-delete variant="danger" ?disabled=${!!this.busy} @click=${() => (this.deletion = {})}>${t("delete")}</wt-button>` : nothing}
          <wt-button
            slot="cancel"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
            >${hoursText(currentLocale(), "action.cancel")}</wt-button
          >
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
      ${this.deletion && this.profile ? this.deleteDialog(this.profile) : nothing}
      ${this.correction ? this.correct(this.correction.row, this.correction.rules) : nothing}
      ${
        this.profile && this.day !== undefined
          ? changeDateWindow({
              day: this.day,
              details: changeDetails(
                this.draft.versions,
                this.day,
                this.today,
                summary,
                this.profile.uses,
              ),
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
