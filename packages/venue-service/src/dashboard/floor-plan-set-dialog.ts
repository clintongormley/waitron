import { LitElement, css, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  bottomMessage,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { FloorPlanSetsModel } from "../floor-plan-set-types.js";
import { format } from "./hours-view.js";
import type { Refusal } from "./refusal.js";
import { t } from "./strings.js";

export type FloorPlanSetMode = "add" | "rename" | "copy";
export type FloorPlanSetSave =
  | { mode: "add"; departmentId: string; name: string; fromSetId?: string }
  | { mode: "rename" | "copy"; setId: string; name: string };
type Department = Pick<FloorPlanSetsModel["departments"][number], "id" | "name"> & {
  sets: readonly { id: string; name: string; isDefault: boolean }[];
};
type Draft = { name: string; fromSetId: string };
type Field = keyof Draft;

const fields: readonly Field[] = ["name", "fromSetId"];
const same = (a: Draft, b: Draft) => a.name === b.name && a.fromSetId === b.fromSetId;
const defaultSetOf = (department?: Department) =>
  (department?.sets.find(({ isDefault }) => isDefault) ?? department?.sets[0])?.id ?? "";

@customElement("dashboard-floor-plan-set-dialog")
export class FloorPlanSetDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .form {
        display: grid;
        gap: var(--wt-space-4);
        padding-block: var(--wt-space-3);
      }
      .copy-hint {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        margin: var(--wt-space-1) 0 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property() mode: FloorPlanSetMode = "add";
  @property({ attribute: false }) department?: Department;
  @property() unavailable = "";
  /** The set a Rename or a Copy is of. */
  @property({ attribute: false }) set?: { id: string; name: string };
  @property({ attribute: false }) refusal?: Refusal;
  @property({ attribute: false }) draftParent?: object;
  @state() private draft: Draft = { name: "", fromSetId: "" };
  private readonly feedback = new FormFeedback(this);
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private opened?: string;
  private identity: object = {};
  private baseline?: Draft;
  private generation = {};
  private submittedGeneration?: object;
  private submitted?: Draft;

  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    this.generation = {};
    super.disconnectedCallback();
  }
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  protected override willUpdate() {
    if (!this.open) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = undefined;
      this.generation = {};
      return;
    }
    const opened = `${this.mode}:${this.set?.id ?? this.department?.id ?? ""}`;
    if (this.opened !== opened) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = opened;
      this.identity = {};
      this.generation = {};
      this.draft = {
        name: this.mode === "rename" ? (this.set?.name ?? "") : "",
        fromSetId: this.mode === "add" ? defaultSetOf(this.department) : "",
      };
      this.baseline = { ...this.input };
      this.feedback.reset();
      this.refusal = undefined;
      this.submitted = undefined;
    }
    if (this.isConnected && !this.scope) {
      const { coordinator, scope } = draftScopeFor(this, {
        id: this.identity,
        parent: this.draftParent,
        current: () => this.input,
        snapshot: (value) => ({ ...value }),
        equal: same,
        restore: (value) => {
          this.draft = { ...value };
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
    }
  }
  private get input(): Draft {
    return { ...this.draft, name: this.draft.name.trim() };
  }
  private get asksStartFrom(): boolean {
    return this.mode === "add" && (this.department?.sets.length ?? 0) > 0;
  }
  private get ownErrors(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    if (!this.input.name) errors.name = t("menu.name_required");
    if (this.asksStartFrom && !this.department!.sets.some(({ id }) => id === this.draft.fromSetId))
      errors.fromSetId = t("floor_plans.start_from_required");
    return errors;
  }
  private get shownFields(): readonly Field[] {
    return this.asksStartFrom ? fields : ["name"];
  }
  private refusalField(): Field | undefined {
    const refusal = this.refusal;
    if (!refusal) return undefined;
    if (refusal.code === "floor_plan_set.name_taken") return "name";
    const field = refusal.params?.field as Field | undefined;
    if (
      (refusal.code === "floor_plan_set.invalid" ||
        refusal.code === "management.request_invalid") &&
      field !== undefined &&
      this.shownFields.includes(field)
    )
      return field;
    return undefined;
  }
  private error(field: Field): string {
    if (this.refusalField() === field)
      return this.refusal!.code === "floor_plan_set.name_taken"
        ? t("floor_plans.name_taken")
        : t("menu.field_refused");
    return this.feedback.attempted ? (this.ownErrors[field] ?? "") : "";
  }
  private changed(field: Field, value: string) {
    this.draft = { ...this.draft, [field]: value };
    if (this.refusalField() === field) this.refusal = undefined;
    this.scope?.changed();
  }
  private save() {
    if (
      !this.open ||
      !this.isConnected ||
      this.busy ||
      this.unavailable ||
      saveActionState(this.scope).unchanged
    )
      return;
    const adding = this.mode === "add";
    if (adding && !this.department) return;
    this.feedback.press();
    this.refusal = undefined;
    if (Object.keys(this.ownErrors).length) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.submittedGeneration = this.generation;
    this.submitted = { ...this.input };
    const { name, fromSetId } = this.submitted;
    const detail: FloorPlanSetSave =
      this.mode === "add"
        ? {
            mode: "add",
            departmentId: this.department!.id,
            name,
            ...(this.asksStartFrom ? { fromSetId } : {}),
          }
        : { mode: this.mode, setId: this.set!.id, name };
    this.dispatchEvent(
      new CustomEvent("floor-plan-set-save", { detail, bubbles: true, composed: true }),
    );
  }
  /** Makes the last submission the saved values; true when nothing has changed since. */
  commitSubmitted(): boolean {
    if (!this.open || !this.isConnected || this.submittedGeneration !== this.generation)
      return false;
    this.baseline = { ...this.submitted! };
    this.scope?.commit(this.submitted!);
    return !this.scope?.isDirty();
  }
  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (!this.scope || !this.leave) return true;
    const generation = this.generation;
    const outcome = await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} });
    return this.isConnected && generation === this.generation && outcome === "proceeded";
  };
  private get heading(): string {
    const department = this.department?.name ?? "";
    if (this.mode === "add") return format("floor_plans.add_heading", { department });
    const set = this.set?.name ?? "";
    return this.mode === "rename"
      ? format("floor_plans.rename_heading", { set, department })
      : format("floor_plans.copy_heading", { set });
  }
  override render(): unknown {
    if (!this.open) return nothing;
    const s = saveActionState(this.scope);
    const adding = this.mode === "add";
    const copyHint = t("floor_plans.start_from_hint");
    const waiting = Boolean(this.unavailable) || (adding && (!this.department || !this.input.name));
    const marked = this.shownFields.some((field) => this.error(field));
    const bottom =
      this.refusal && this.refusalField() === undefined
        ? this.refusal.code === "floor_plan_set.not_found"
          ? t("floor_plans.set_gone")
          : t("menu.save_error")
        : "";
    const generation = this.generation;
    const current = () =>
      generation === this.generation && this.isConnected && this.open && !this.busy;
    return keyed(
      generation,
      html`<wt-modal
        open
        size="compact"
        heading=${this.heading}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (!current()) return;
          this.open = false;
          this.dispatchEvent(
            new CustomEvent("floor-plan-set-close", { bubbles: true, composed: true }),
          );
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (current())
            submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-set]"));
        }}
      >
        <div class="form">
          <wt-input
            name="name"
            label=${t("floor_plans.name")}
            placeholder=${adding ? t("floor_plans.name_placeholder") : ""}
            required
            .value=${this.draft.name}
            .error=${this.error("name")}
            ?disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (current()) this.changed("name", event.detail.value);
            }}
          ></wt-input>
          ${
            this.asksStartFrom
              ? html`<div>
                  <wt-combobox
                    name="fromSetId"
                    label=${t("floor_plans.start_from")}
                    hint=${copyHint}
                    required
                    .value=${this.draft.fromSetId}
                    .options=${this.department!.sets.map(({ id, name }) => ({ value: id, label: name }))}
                    .error=${this.error("fromSetId")}
                    ?disabled=${this.busy}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                      event.stopPropagation();
                      if (current()) this.changed("fromSetId", event.detail.value);
                    }}
                  ></wt-combobox>
                  <p class="copy-hint" aria-hidden="true">${copyHint}</p>
                </div>`
              : nothing
          }
        </div>
        <wt-form-actions
          slot="footer"
          .error=${this.unavailable || bottomMessage(bottom, marked ? t("menu.fix_fields") : "")}
        >
          <wt-button
            slot="cancel"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${() => {
              if (current())
                void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
            }}
            >${t("menu.cancel")}</wt-button
          >
          <wt-button
            data-test="save-set"
            variant=${waiting ? "secondary" : s.variant}
            ?disabled=${waiting || s.unchanged || this.busy || (this.feedback.attempted && Object.keys(this.ownErrors).length > 0)}
            ?loading=${this.busy}
            @click=${() => {
              if (current()) this.save();
            }}
            >${t(adding ? "floor_plans.add_set" : "menu.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-floor-plan-set-dialog": FloorPlanSetDialog;
  }
}
