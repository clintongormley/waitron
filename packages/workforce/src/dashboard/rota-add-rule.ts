import { LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { codeMessage, codeOf } from "@waitron/dashboard-kit";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { addDay } from "@waitron/shared";
import {
  baseStyles,
  fieldFeedbackStyles,
  saveActionState,
  draftScopeFor,
  FormFeedback,
  togglePillStyles,
  type LeaveReason,
} from "@waitron/ui";
import type { LimitValues } from "../person-limits.js";
import { initialLimit, ruleWindowStyles, ruleWindow, type RuleEdit } from "./custom-rules-card.js";
import { ruleDraft } from "./rule-fields.js";

@customElement("rota-add-rule")
export class RotaAddRule extends LitElement {
  static override styles = [baseStyles, fieldFeedbackStyles, togglePillStyles, ruleWindowStyles];
  @property({ attribute: false }) person!: { personId: string; name: string };
  @property() dayCutover?: string;
  @property() week!: string;
  @property({ attribute: false }) api!: {
    addWeekRule: (id: string, value: LimitValues) => Promise<unknown>;
  };
  @state() private rule!: RuleEdit;
  @state() private busy = false;
  @state() private error = "";
  private feedback = new FormFeedback(this);
  private draft!: ReturnType<typeof draftScopeFor<RuleEdit>>;
  override connectedCallback() {
    super.connectedCallback();
    const figures = NEUTRAL_WORK_RULES.profileStart;
    this.rule ??= {
      key: "cannot",
      dayCutover: null,
      choices: [],
      profile: "",
      figures,
      draft: ruleDraft(figures, figures),
      done: () => {},
      limit: initialLimit(this.week, addDay(this.week, 6)),
    };
    this.draft = draftScopeFor<RuleEdit>(this, {
      id: this,
      current: () => this.rule,
      snapshot: (v) => v,
      equal: (a, b) => JSON.stringify(a.limit) === JSON.stringify(b.limit),
      restore: (v) => {
        this.rule = v;
      },
    });
  }
  override disconnectedCallback() {
    this.draft.scope.dispose();
    super.disconnectedCallback();
  }
  private close() {
    this.dispatchEvent(new CustomEvent("rule-close"));
  }
  private beforeClose = async (reason: LeaveReason) => {
    const { coordinator } = this.draft;
    return (
      !this.busy &&
      (!coordinator ||
        (await coordinator.request({ scopes: [this], reason, proceed() {} })) === "proceeded")
    );
  };
  private async save(value: LimitValues) {
    if (this.busy || saveActionState(this.draft.scope).unchanged) return;
    this.busy = true;
    this.error = "";
    try {
      await this.api.addWeekRule(this.person.personId, value);
      this.draft.scope.commit(this.rule);
      this.renderRoot.querySelector("wt-modal")!.closeAfter("saved");
    } catch (error) {
      this.error = codeMessage(codeOf(error));
      this.busy = false;
    }
  }
  override render() {
    return ruleWindow(
      this.rule,
      this.feedback,
      this.beforeClose,
      (rule) => {
        if (!rule) return this.close();
        this.rule = rule;
        this.draft.scope.changed();
        this.error = "";
      },
      {
        action: saveActionState(this.draft.scope),
        dayCutover: this.dayCutover,
        name: this.person.name,
        busy: this.busy,
        error: this.error,
        save: (value) => void this.save(value),
      },
    );
  }
}
