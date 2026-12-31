import type { LimitDraft } from "./limit-fields.js";
import { payCard } from "./contract-pay-card.js";
import {
  normalizedRate,
  rateError,
  normalizedWage,
  termsForSave,
  wageFields,
  editedPay,
  wageErrors,
} from "./contract-pay-fields.js";
import {
  customRules,
  ruleWindowStyles,
  customRulesCard,
  ruleWindow,
  editedRules,
  type RuleEdit,
} from "./custom-rules-card.js";
import { NEUTRAL_WORK_RULES, type CountryWorkRules, type RuleFigures } from "@waitron/country";
import { ruleFigures } from "./rule-fields.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  codeMessage,
  codeOf,
  currentLocale,
  invalidFieldsMessage,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { addDay, formatAbsoluteDate, formatDateRange, formatDayLength } from "@waitron/shared";
import {
  togglePillStyles,
  fieldFeedbackStyles,
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  parseDecimalInput,
  saveActionState,
  settingsCardStyles,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import type { ContractDraft } from "../contract-draft.js";
import { inForce, nextAfter } from "../dated-changes.js";
import { hoursText } from "../hours-ui/strings.js";
import {
  changesCardStyles,
  changeDateWindow,
  changeDetails,
  changeLabel,
  changesCard,
} from "./changes-card.js";
import { contractFor, datedContract, withTerms, type Terms } from "./contract-window-dates.js";
import { pageText, wageText } from "./i18n/strings/contracts-page.js";
import { contractText as t } from "./i18n/strings/contract-window.js";
import { contractsText as shared } from "./i18n/strings/contracts.js";

export interface ContractData {
  country?: CountryWorkRules;
  socialSecurityBasisPoints?: number;
  today: string;
  dayCutover: string;
  person: { personId: string; name: string };
  revision: number;
  limits: LimitDraft[];
  contracts: ContractDraft[];
  profiles: {
    id: string;
    name: string;
    versions: { id: string; startsOn: string; figures: RuleFigures }[];
  }[];
}
type Fields = ReturnType<typeof wageFields> & {
  clearedWage?: boolean;
  changedUnit?: boolean;
  keepPay?: true;
  full: string;
  hours: string;
  profile: string;
  differences: Terms["differences"];
  starts?: string;
  ends?: string;
};
type Draft = {
  limits: LimitDraft[];
  contracts: ContractDraft[];
  index: number;
  starts: string;
  initialStart: string;
  ends: string;
  fields: Fields;
};
type Correction = { index: number; row: Terms; fields: Fields };

function fields(row?: Terms): Fields {
  return {
    ...wageFields(row?.pay),
    full: row ? (row.fullTime ? "full" : "part") : "",
    hours: row ? String(Number((row.minutesPerWeek / 60).toFixed(2))) : "",
    differences: row?.differences ?? {},
    profile: row?.profileId ?? "",
  };
}
function values(input: Fields) {
  return {
    fullTime: input.full === "full",
    minutesPerWeek: Math.round(Number(parseDecimalInput(input.hours) ?? NaN) * 60),
    differences: input.differences,
    profileId: input.profile || null,
  };
}
function fieldErrors(input: Fields) {
  const hours = Number(parseDecimalInput(input.hours) ?? NaN);
  return {
    ...wageErrors(input),
    ...(!input.wage && (input.changedUnit || input.extra || input.rate)
      ? { wage: EMPTY_REQUIRED }
      : {}),
    rate: input.rate && rateError(input.rate),
    full: input.full ? "" : EMPTY_REQUIRED,
    hours: !input.hours ? EMPTY_REQUIRED : hours >= 0 && hours <= 168 ? "" : t("range"),
  };
}
function displayed(contract: ContractDraft, today: string) {
  return inForce(contract.terms, today) ?? contract.terms[0]!;
}
function draftFor(
  contracts: ContractDraft[],
  index: number,
  today: string,
  limits: LimitDraft[],
): Draft {
  const contract = contracts[index];
  return {
    contracts,
    limits,
    index,
    starts: contract?.startDate ?? today,
    initialStart: contract?.startDate ?? today,
    ends: contract?.endDate ?? "",
    fields: fields(contract && displayed(contract, today)),
  };
}
function newContractFrom(day: string) {
  return t("newFrom").replace("{date}", formatAbsoluteDate(day, currentLocale()));
}
function dates(start: string, end: string | null) {
  return end ? formatDateRange(start, end, currentLocale()) : changeLabel(start);
}
function overlappingContract(rows: ContractDraft[], index: number, starts: string, ends?: string) {
  return rows.find(
    (item, i) =>
      i !== index && (!ends || ends >= item.startDate) && (!item.endDate || item.endDate >= starts),
  );
}
function overlapMessage(startDate: string, endDate: string | null) {
  return t("overlap").replace(
    "{dates}",
    endDate
      ? dates(startDate, endDate)
      : changeLabel(startDate).replace(/^./u, (letter) =>
          letter.toLocaleLowerCase(currentLocale()),
        ),
  );
}
function draftText(value: unknown) {
  return JSON.stringify(value, (_, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}
function sameFields(a: Fields, b: Fields) {
  return (
    a.keepPay === b.keepPay &&
    a.extra === b.extra &&
    a.wage === b.wage &&
    a.unit === b.unit &&
    a.payments === b.payments &&
    a.rate === b.rate &&
    a.starts === b.starts &&
    a.ends === b.ends &&
    draftText(a.differences) === draftText(b.differences) &&
    a.full === b.full &&
    a.profile === b.profile &&
    (a.hours === b.hours || values(a).minutesPerWeek === values(b).minutesPerWeek)
  );
}
function normalized(d: Draft) {
  return draftText({
    ...d,
    fields: {
      ...d.fields,
      extra: normalizedWage(d.fields.extra, true),
      wage: normalizedWage(d.fields.wage),
      rate: normalizedRate(d.fields.rate),
      hours:
        parseDecimalInput(d.fields.hours) === null
          ? d.fields.hours
          : values(d.fields).minutesPerWeek,
    },
  });
}

@customElement("wt-contract-window")
export class ContractWindow extends LitElement {
  static override styles = [
    togglePillStyles,
    baseStyles,
    fieldFeedbackStyles,
    settingsCardStyles,
    changesCardStyles,
    ruleWindowStyles,
    css`
      wt-modal.long {
        --wt-dialog-surface: var(--wt-color-bg);
      }
      .changes wt-menu-row::part(label) {
        white-space: pre-line;
      }
      .pay-warning {
        color: var(--wt-color-warning);
      }
      .two.confirm-pay {
        align-items: center;
        grid-template-columns: 1fr auto;
      }
      [data-keep-pay],
      [data-add] {
        justify-self: start;
      }
      .difference {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding-block: var(--wt-space-2);
        border-block-end: 1px solid var(--wt-color-border);
      }
      .difference small {
        margin-block-start: var(--wt-space-1);
        font-size: var(--wt-font-size-sm);
        display: block;
        color: var(--wt-color-text-muted);
      }
      .difference span {
        white-space: nowrap;
      }
      .rule small {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .rule[aria-invalid="true"] small {
        color: var(--wt-color-danger);
      }
      .rule {
        display: grid;
        gap: var(--wt-space-2);
      }
      .form,
      .fields {
        display: grid;
        gap: var(--wt-space-5);
        --wt-form-max-width: 100%;
        --wt-field-max-width: 100%;
      }
      .fields {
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
        .two,
        .two.confirm-pay {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .rule wt-number-stepper {
        justify-self: start;
      }
      wt-number-stepper[name="hours"] {
        --wt-stepper-field-width: 100%;
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: "not-now" }) notNow?: string;
  @property({ attribute: false }) data!: ContractData;
  @state() private draft!: Draft;
  @state() private correcting?: Correction;
  @state() private rule?: RuleEdit;
  @state() private day?: string;
  @state() private busy?: "save" | "reload";
  @state() private dateError?: { field: "starts" | "ends"; message: string };
  @state() private conflict = false;
  @state() private refusal = "";
  private baseline!: Draft;
  private loaded!: ContractData;
  private ruleScope?: DraftScope<RuleEdit>;
  private initialRule?: RuleEdit;
  private readonly beforeRuleClose = async (reason: LeaveReason) =>
    !this.leave ||
    (await this.leave.request({ scopes: [this.ruleFeedback], reason, proceed() {} })) ===
      "proceeded";
  private trackRule() {
    if (!this.initialRule || this.ruleScope) return;
    const value = ({ key, draft, limit }: RuleEdit) => {
      if (limit && key === limit.kind) return JSON.stringify(limit);
      const figures = ruleFigures(draft);
      return JSON.stringify(figures ? figures[key as keyof RuleFigures] : draft);
    };
    this.ruleScope = draftScopeFor<RuleEdit>(this, {
      id: this.ruleFeedback,
      parent: this.correcting ? this.correctionId : this,
      current: () => this.rule!,
      snapshot: (v) => v,
      equal: (a, b) => a.key === b.key && value(a) === value(b),
      restore: (v) => {
        this.rule = v;
      },
    }).scope;
    this.ruleScope.commit(this.initialRule);
  }
  private correctionScope?: DraftScope<Fields>;
  private readonly correctionId = {};
  private trackCorrection() {
    if (!this.correcting || this.correctionScope) return;
    const scope = draftScopeFor<Fields>(this, {
      id: this.correctionId,
      parent: this,
      current: () => this.correcting!.fields,
      snapshot: (v) => v,
      equal: sameFields,
      restore: (fields) => {
        this.correcting = { ...this.correcting!, fields };
      },
    }).scope;
    scope.commit(this.correctionFields(this.correcting.index, this.correcting.row));
    this.correctionScope = scope;
  }
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private readonly ruleFeedback = new FormFeedback(this);
  private readonly correctionFeedback = new FormFeedback(this);
  private readonly feedback = new FormFeedback(this);
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.correctionScope?.dispose();
    this.correctionScope = undefined;
    this.scope?.dispose();
    this.scope = undefined;
    this.ruleScope?.dispose();
    this.ruleScope = undefined;
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (!this.isConnected || this.scope || !this.data) return;
    if (!this.baseline) this.load(this.data);
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (v) => v,
      equal: (a, b) => normalized(a) === normalized(b),
      restore: (v) => {
        this.draft = v;
      },
    });
    this.scope = scope;
    this.leave = coordinator;
    scope.commit(this.baseline);
    this.trackCorrection();
    this.trackRule();
  }
  private load(data: ContractData) {
    if (data.socialSecurityBasisPoints === undefined) {
      data = {
        ...data,
        contracts: data.contracts.map((contract) => ({
          ...contract,
          terms: contract.terms.map((row) => {
            const terms = { ...row };
            delete terms.pay;
            return terms;
          }),
        })),
      };
    }
    this.loaded = data;
    this.baseline = this.draft = draftFor(
      data.contracts,
      Math.max(0, contractFor(data.contracts, data.today).index),
      data.today,
      data.limits,
    );
    this.scope?.commit(this.baseline);
    this.conflict = false;
    this.feedback.reset();
  }
  private readonly beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.leave ||
      (await this.leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");
  private edit(draft: Draft) {
    this.draft = draft;
    this.dateError = undefined;
    this.refusal = "";
    this.scope!.changed();
  }
  private get active() {
    const { contracts, index, starts, ends } = this.draft;
    return (
      contracts[index] &&
      datedContract(contracts[index], starts || contracts[index].startDate, ends || null)
    );
  }
  private keepPay(row: Terms) {
    const { contracts, index } = this.draft;
    const contract = contracts[index]!;
    const terms = contract.terms.map((term) =>
      term.id === row.id && term.pay?.toCheck
        ? { ...term, keepPay: true, pay: { ...term.pay, toCheck: false } }
        : term,
    );
    const rows = contracts.slice();
    rows[index] = { ...contract, terms };
    this.edit({ ...this.draft, contracts: rows });
  }
  private changedTerms() {
    const active = this.active;
    if (!active) return false;
    const before = fields(displayed(active, this.loaded.today));
    const input = this.draft.fields;
    return (
      normalizedWage(input.extra, true) !== normalizedWage(before.extra, true) ||
      input.unit !== before.unit ||
      normalizedWage(input.wage) !== normalizedWage(before.wage) ||
      input.payments !== before.payments ||
      normalizedRate(input.rate) !== normalizedRate(before.rate) ||
      draftText(values(input)) !== draftText(values(before))
    );
  }
  private changeDate(key: "starts" | "ends", value: string) {
    const keep = this.changedTerms();
    const draft = { ...this.draft, [key]: value };
    const source = draft.contracts[draft.index];
    if (source && !keep)
      draft.fields = fields(
        displayed(datedContract(source, draft.starts, draft.ends || null), this.loaded.today),
      );
    this.edit(draft);
  }
  private contracts() {
    const { contracts, index, starts, ends, fields } = this.draft;
    const rows = contracts.slice();
    rows[index] = this.active ?? {
      id: null,
      startDate: starts,
      endDate: ends || null,
      terms: [{ id: null, startsOn: starts, ...values(fields), ...editedPay(fields) }],
    };
    return rows;
  }
  private get errors() {
    const { starts, ends, fields } = this.draft;
    return {
      ...fieldErrors(fields),
      starts: !starts ? EMPTY_REQUIRED : "",
      ends: ends && ends < starts ? t("order") : "",
    };
  }
  private limitsChanged() {
    return draftText(this.draft.limits) !== draftText(this.loaded.limits);
  }
  private async save(add = false) {
    if (this.busy || (!add && saveActionState(this.scope).unchanged)) return;
    if (
      !add &&
      !this.active &&
      this.draft.starts === this.draft.initialStart &&
      (this.loaded.contracts.length || this.limitsChanged()) &&
      sameFields(this.draft.fields, fields()) &&
      !this.draft.ends
    ) {
      await this.submit(this.draft.contracts);
      return;
    }
    this.feedback.press();
    if (Object.values(this.errors).some(Boolean)) {
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    const { index, contracts } = this.draft;
    const active = this.active;
    if (active && this.changedTerms() && contracts[index]!.startDate <= this.loaded.today) {
      this.day =
        active.endDate && active.endDate < this.loaded.today
          ? active.terms.at(-1)!.startsOn
          : active.startDate > this.loaded.today
            ? active.startDate
            : this.loaded.today;
      this.addAfterChange = add;
      return;
    }
    await this.accept(active?.startDate, add);
  }
  private addAfterChange = false;
  private async accept(day: string | undefined, add: boolean) {
    this.day = undefined;
    const rows = this.contracts();
    const { index, fields } = this.draft;
    if (day && this.changedTerms()) {
      const contract = rows[index]!;
      const shown = displayed(contract, this.loaded.today);
      const target = inForce(contract.terms, day)!;
      const edit = values(fields);
      rows[index] = withTerms(contract, day, {
        ...editedPay(fields, shown.pay, target.pay ?? null),
        differences: editedRules(target.differences, shown.differences, edit.differences),
        fullTime: edit.fullTime === shown.fullTime ? target.fullTime : edit.fullTime,
        minutesPerWeek:
          edit.minutesPerWeek === shown.minutesPerWeek
            ? target.minutesPerWeek
            : edit.minutesPerWeek,
        profileId: edit.profileId === shown.profileId ? target.profileId : edit.profileId,
      });
    }
    if (add) {
      this.feedback.reset();
      this.edit(draftFor(rows, rows.length, addDay(rows[index]!.endDate!, 1), this.draft.limits));
      await this.updateComplete;
      this.shadowRoot!.querySelector("wt-input")!.focus();
    } else await this.submit(rows);
  }
  private async submit(contracts?: ContractDraft[]) {
    if (this.busy) return;
    this.busy = contracts ? "save" : "reload";
    this.dateError = undefined;
    this.refusal = "";
    const url = "/management-api/contracts/" + encodeURIComponent(this.loaded.person.personId);
    try {
      if (!contracts) {
        const data = await this.request<ContractData>(url, "GET");
        if (this.isConnected) this.load(data);
        return;
      }
      const detail = await this.request<{ revision: number }>(url, "PUT", {
        revision: this.loaded.revision,
        ...(this.limitsChanged() ? { limits: this.draft.limits } : {}),
        contracts: contracts.map((contract) => ({
          ...contract,
          terms: contract.terms.map(termsForSave),
        })),
      });
      if (!this.isConnected) return;
      this.baseline = this.draft;
      this.scope!.commit(this.baseline);
      this.dispatchEvent(
        new CustomEvent("contract-saved", { detail, bubbles: true, composed: true }),
      );
    } catch (error) {
      const code = codeOf(error);
      if (code === "contract.changed") this.conflict = true;
      else if (code === "contract.start_closed" || code === "contract.overlaps") {
        if (code === "contract.start_closed") {
          const moved =
            contracts?.filter((row) =>
              this.loaded.contracts.some(
                (saved) => saved.id === row.id && row.startDate > saved.startDate,
              ),
            ) ?? [];
          const message = codeMessage(code);
          if (moved.length !== 1 || moved[0] !== contracts?.[this.draft.index]) {
            const names = moved.map((row) => dates(row.startDate, row.endDate));
            this.refusal = [...names, message].join(" — ");
            return;
          }
          this.dateError = { field: "starts", message };
        } else {
          const { index, starts, ends } = this.draft;
          const { startDate, endDate } =
            (contracts && overlappingContract(contracts, index, starts, ends)) ??
            (error as { params: { startDate: string; endDate: string | null } }).params;
          this.dateError = {
            field: startDate > this.draft.starts ? "ends" : "starts",
            message: overlapMessage(startDate, endDate),
          };
        }
        this.busy = undefined;
        await this.feedback.focus(this.shadowRoot!);
      } else this.refusal = codeMessage(code);
    } finally {
      this.busy = undefined;
    }
  }
  private describe(row: Terms, separator = " · ") {
    const profile = this.loaded.profiles.find((p) => p.id === row.profileId);
    return [
      row.minutesPerWeek ? formatDayLength(row.minutesPerWeek) : t("noHours"),
      profile?.name,
      row.pay && wageText(row.pay),
    ]
      .filter(Boolean)
      .join(separator);
  }
  private details(row: Terms) {
    const parts = [this.describe(row, ", ")];
    for (const { key, text } of customRules(row.differences)) {
      const rest = row.differences.minRestMinutes;
      parts.push(
        key === "minRestMinutes" && rest != null
          ? t("restBetween").replace("{time}", formatDayLength(rest))
          : text,
      );
    }
    return parts.join(", ");
  }
  private correctionFields(index: number, row: Terms): Fields {
    const contract = this.draft.contracts[index];
    return index !== this.draft.index && contract?.startDate === row.startsOn
      ? { ...fields(row), starts: contract.startDate, ends: contract.endDate ?? "" }
      : fields(row);
  }
  private correctionErrors(input: Fields) {
    const starts = input.starts;
    const ends = input.ends;
    const errors = {
      ...fieldErrors(input),
      starts: starts === "" ? EMPTY_REQUIRED : "",
      ends: starts && ends && ends < starts ? t("order") : "",
    };
    if (starts && !errors.ends) {
      const rows = this.active ? this.contracts() : this.draft.contracts;
      const other = overlappingContract(rows, this.correcting!.index, starts, ends);
      if (other)
        errors[other.startDate > starts ? "ends" : "starts"] = overlapMessage(
          other.startDate,
          other.endDate,
        );
    }
    return errors;
  }
  private profileAt(input: Fields, correction?: Correction) {
    const profile = this.loaded.profiles.find((p) => p.id === input.profile);
    if (!profile) return null;
    const day =
      correction?.row.startsOn ??
      (this.draft.starts > this.loaded.today
        ? this.draft.starts
        : this.draft.ends && this.draft.ends < this.loaded.today
          ? this.draft.ends
          : this.loaded.today);
    return { name: profile.name, figures: inForce(profile.versions, day)!.figures };
  }
  private custom(input: Fields, correction?: Correction) {
    const profile = this.profileAt(input, correction);
    if (!profile && correction) return nothing;
    const figures = profile?.figures ?? NEUTRAL_WORK_RULES.profileStart;
    return customRulesCard(
      profile?.name ?? "",
      figures,
      input.differences,
      (differences) => {
        const fields = { ...input, differences };
        if (correction) {
          this.correcting = { ...correction, fields };
          this.correctionScope!.changed();
        } else this.edit({ ...this.draft, fields });
        return this.updateComplete;
      },
      (rule) => {
        this.ruleFeedback.reset();
        this.initialRule = this.rule = rule;
        this.trackRule();
      },
      correction
        ? undefined
        : {
            limits: this.draft.limits,
            today: this.loaded.today,
            dayCutover: this.loaded.dayCutover,
            change: (limits) => {
              this.edit({ ...this.draft, limits });
              return this.updateComplete;
            },
          },
    );
  }
  private card(input: Fields, correction = false) {
    const errors = correction ? this.correctionErrors(input) : this.errors;
    const feedback = correction ? this.correctionFeedback : this.feedback;
    const check = feedback.attempted;
    const update = (fields: Fields) => {
      if (correction) {
        this.correcting = { ...this.correcting!, fields };
        this.correctionScope!.changed();
      } else this.edit({ ...this.draft, fields });
    };
    const change = (key: keyof Fields) => (e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      if (["hours", "extra", "wage", "payments", "rate"].includes(key)) feedback.editNumber(key);
      const fields = { ...input, [key]: e.detail.value };
      if (key === "unit") {
        fields.wage = "";
        fields.changedUnit = !!shown?.pay || e.detail.value !== "hour" || undefined;
      }
      if (key === "wage") fields.clearedWage = !e.detail.value || undefined;
      update(fields);
    };
    const date = (key: "starts" | "ends") =>
      html`<wt-input
        type="date"
        name=${key}
        label=${t(key)}
        ?required=${key === "starts"}
        .value=${correction ? input[key] : this.draft[key]}
        .error=${!correction && key === this.dateError?.field ? this.dateError.message : check ? errors[key] : ""}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          if (correction) change(key)(e);
          else this.changeDate(key, e.detail.value);
        }}
      ></wt-input>`;
    const shown = correction
      ? this.correcting!.row
      : this.active && displayed(this.active, this.loaded.today);
    const figures =
      this.profileAt(input, correction ? (this.correcting ?? undefined) : undefined)?.figures ??
      null;
    return html`<wt-card raised
        ><div class="fields">
          <h3 class="rule-heading">${t("contract")}</h3>
          ${correction && input.starts === undefined ? nothing : html`<div class="two">${date("starts")}${date("ends")}</div>`}
          <div class="two">
            <wt-segmented-control
              fill
              equal-width
              required
              name="full"
              label=${t("working")}
              .value=${input.full}
              .options=${["full", "part"].map((value) => ({ value, label: t(value === "full" ? "full" : "part") }))}
              .error=${check ? errors.full : ""}
              @wt-change=${change("full")}
            ></wt-segmented-control>
            <wt-number-stepper
              required
              name="hours"
              unit="h"
              label=${t("weekly")}
              .step=${0.5}
              .max=${168}
              .decimalLocale=${currentLocale()}
              .value=${input.hours}
              .error=${(input.hours ? feedback.checksNumber("hours") : check) ? errors.hours : ""}
              @focusout=${() => feedback.leaveNumber("hours")}
              .decreaseLabel=${(name: string) => shared("decrease").replace("{label}", name)}
              .increaseLabel=${(name: string) => shared("increase").replace("{label}", name)}
              @wt-change=${change("hours")}
            ></wt-number-stepper>
          </div>
          <wt-combobox
            preserve-order
            show-empty-option
            name="profile"
            search="auto"
            label=${t("profile")}
            .value=${input.profile}
            .options=${[{ value: "", label: shared("none") }, ...this.loaded.profiles.map((p) => ({ value: p.id, label: p.name }))]}
            @wt-change=${change("profile")}
          ></wt-combobox>
          ${!correction && this.draft.ends && !this.draft.contracts.some((c, i) => i !== this.draft.index && c.startDate >= this.draft.starts) ? html`<wt-button variant="secondary" data-add @click=${() => this.save(true)}>${t("add")}</wt-button>` : nothing}
        </div></wt-card
      >
      ${
        this.loaded.socialSecurityBasisPoints !== undefined
          ? payCard(
              input,
              { ...values(input), figures },
              this.loaded.country!,
              this.loaded.socialSecurityBasisPoints,
              feedback,
              errors,
              change,
              () =>
                update({
                  ...input,
                  ...wageFields(),
                  unit: input.unit,
                  clearedWage: undefined,
                  changedUnit: undefined,
                }),
              shown?.pay?.toCheck && !input.keepPay && input.wage
                ? () => {
                    if (correction) update({ ...input, keepPay: true });
                    else this.keepPay(shown);
                  }
                : undefined,
            )
          : nothing
      }`;
  }
  private correction(c: Correction, title: string) {
    const rows = this.draft.contracts.slice();
    const contract = c.index === this.draft.index ? this.active! : rows[c.index]!;
    const next = nextAfter(contract.terms, c.row.startsOn);
    const end = next ? addDay(next.startsOn, -1) : contract.endDate;
    const modal = () => this.shadowRoot!.querySelectorAll("wt-modal")[1]!;
    let accepted: Draft | undefined;
    const close = async (event: Event) => {
      event.stopPropagation();
      this.correctionScope?.dispose();
      this.correctionScope = undefined;
      this.correcting = undefined;
      if (!accepted) return;
      this.edit(accepted);
      await this.updateComplete;
      if (
        !this.draft.contracts.some((item) =>
          item.terms.some((row) => row.startsOn === c.row.startsOn),
        )
      ) {
        const heading = this.shadowRoot!.getElementById("changes");
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        } else this.shadowRoot!.querySelector("wt-input")!.focus();
      }
    };
    const invalid = Object.values(this.correctionErrors(c.fields)).some(Boolean);
    const finish = (remove: boolean) => {
      if (!remove && invalid) {
        this.correctionFeedback.press();
        void this.correctionFeedback.focus(modal());
        return;
      }
      const original = rows[c.index]!;
      const source = inForce(original.terms, c.row.startsOn) ?? original.terms[0]!;
      const keep = this.changedTerms();
      const draft = { ...this.draft, contracts: rows };
      if (remove && contract.terms.length === 1) {
        rows.splice(c.index, 1);
        if (c.index === draft.index)
          Object.assign(
            draft,
            draftFor(
              rows,
              Math.max(0, contractFor(rows, this.loaded.today).index),
              this.loaded.today,
              draft.limits,
            ),
          );
        else if (c.index < draft.index) draft.index--;
      } else {
        const terms = remove
          ? original.terms.filter((row) => row !== source)
          : original.terms.map((row) =>
              row === source
                ? {
                    ...row,
                    ...values(c.fields),
                    ...(c.fields.keepPay && row.pay
                      ? { keepPay: true, pay: { ...row.pay, toCheck: false } }
                      : {}),
                    ...editedPay(c.fields, row.pay),
                  }
                : row,
            );
        const changed = { ...original, terms, startDate: terms[0]!.startsOn };
        rows[c.index] =
          !remove && c.fields.starts
            ? datedContract(changed, c.fields.starts, c.fields.ends || null)
            : changed;
        if (c.index === draft.index) {
          if (remove && c.row.startsOn === contract.startDate) draft.starts = next!.startsOn;
          if (!keep)
            draft.fields = fields(
              displayed(
                datedContract(changed, draft.starts, draft.ends || null),
                this.loaded.today,
              ),
            );
        }
      }
      accepted = draft;
      modal().open = false;
    };
    return html`<wt-modal
      class="long"
      size="standard"
      open
      heading=${title}
      description-subtitle
      .description=${c.index > 0 && c.row.startsOn === contract.startDate ? newContractFrom(c.row.startsOn) : dates(c.row.startsOn, end)}
      .beforeClose=${async (reason: LeaveReason) => !this.leave || (await this.leave.request({ scopes: [this.correctionId], reason, proceed() {} })) === "proceeded"}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-done]"))}
      @wt-close=${close}
    >
      <div class="form">${this.card(c.fields, true)}${this.custom(c.fields, c)}</div>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary" @click=${() => modal().requestClose("cancel")}
          >${hoursText(currentLocale(), "action.cancel")}</wt-button
        >
        ${c.row.startsOn > this.loaded.today && (c.row.startsOn !== contract.startDate || !this.loaded.contracts.some((saved) => saved.id === contract.id && saved.startDate <= this.loaded.today)) ? html`<wt-button slot="cancel" data-remove variant="danger" @click=${() => finish(true)}>${t(contract.terms.length === 1 ? "removeContract" : "remove")}</wt-button>` : nothing}
        <wt-button
          data-done
          variant=${saveActionState(this.correctionScope).variant}
          ?disabled=${!this.correctionScope?.isDirty() || (this.correctionFeedback.attempted && invalid)}
          @click=${() => finish(false)}
          >${t("done")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
  override render() {
    if (!this.draft) return nothing;
    const s = saveActionState(this.scope);
    const title = t("title").replace("{name}", () => this.loaded.person.name);
    const count = this.feedback.attempted ? Object.values(this.errors).filter(Boolean).length : 0;
    const { today } = this.loaded;
    const contracts = this.active ? this.contracts() : this.draft.contracts;
    const shown = contracts[this.draft.index] && displayed(contracts[this.draft.index]!, today);
    const rows = contracts
      .flatMap((c) => c.terms)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
    const active = this.active;

    return html`<wt-modal
        class="long"
        size="standard"
        open
        heading=${title}
        description-subtitle
        .description=${!active && this.draft.index > 0 ? t("newContract") : ""}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
      >
        <div class="form" ?inert=${!!this.busy}>
          ${this.card(this.draft.fields)} ${this.custom(this.draft.fields)}
          ${
            rows.length
              ? changesCard(
                  rows,
                  contracts.some((c) => c.startDate <= today && (!c.endDate || c.endDate >= today))
                    ? today
                    : undefined,
                  (row) => {
                    if (row === shown && !this.draft.fields.wage && !this.errors.wage)
                      return this.describe({ ...row, pay: null });
                    const summary = this.describe(row);
                    return row.pay?.toCheck ? summary + "\n" + pageText("checkPay") : summary;
                  },
                  (row) => {
                    this.correctionFeedback.reset();
                    const index = contracts.findIndex((c) => c.terms.includes(row));
                    this.correcting = { index, row, fields: this.correctionFields(index, row) };
                    this.trackCorrection();
                  },
                  (row) =>
                    contracts.some((contract, index) => index > 0 && contract.terms[0] === row)
                      ? newContractFrom(row.startsOn)
                      : changeLabel(row.startsOn),
                )
              : nothing
          }
        </div>
        <wt-form-actions
          slot="footer"
          .error=${this.refusal || (this.conflict ? t("conflict") : count ? invalidFieldsMessage(count) : "")}
        >
          <wt-button
            data-cancel
            slot="cancel"
            variant="secondary"
            ?disabled=${!!this.busy}
            @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose(this.notNow ? "navigation" : "cancel")}
            >${this.notNow ?? hoursText(currentLocale(), "action.cancel")}</wt-button
          >
          ${this.conflict ? html`<wt-button data-reload slot="cancel" variant="secondary" ?loading=${this.busy === "reload"} @click=${() => this.submit()}>${shared("reload")}</wt-button>` : nothing}
          <wt-button
            data-save
            variant=${s.variant}
            ?loading=${this.busy === "save"}
            ?disabled=${s.unchanged || !!count || this.busy === "reload"}
            @click=${() => this.save()}
            >${hoursText(currentLocale(), "attendance.save")}</wt-button
          >
        </wt-form-actions></wt-modal
      >
      ${this.correcting ? this.correction(this.correcting, title) : nothing}
      ${
        this.rule
          ? ruleWindow(this.rule, this.ruleFeedback, this.beforeRuleClose, (value) => {
              this.rule = value;
              if (value) this.ruleScope!.changed();
              else {
                this.ruleScope?.dispose();
                this.ruleScope = undefined;
                this.initialRule = undefined;
              }
            })
          : nothing
      }
      ${
        this.day !== undefined && active
          ? changeDateWindow({
              day: this.day,
              ...(this.addAfterChange ? { saveLabel: t("done") } : {}),
              min: active.startDate,
              max: active.endDate,
              details: changeDetails(active.terms, this.day, today, (row) => this.details(row)),
              change: (day) => {
                this.day = day;
              },
              cancel: () => {
                this.day = undefined;
              },
              save: (day) => this.accept(day, this.addAfterChange),
            })
          : nothing
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-contract-window": ContractWindow;
  }
}
