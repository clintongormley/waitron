import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { conjunctionList } from "@waitron/shared";
import { baseStyles, focusFirstInvalid } from "@waitron/ui";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-combobox.js";
import type { FloorPlanSetDeleteImpact } from "../floor-plan-set-types.js";
import type { Refusal } from "./refusal.js";
import { format } from "./hours-view.js";
import { namedDeleteCopy } from "./service-delete-copy.js";
import { t } from "./strings.js";

export type { FloorPlanSetDeleteImpact };
export type FloorPlanSetDeleteConfirm = { setId: string; replaceWith: string | null };
type NamedSet = { id: string; name: string };

const listOf = (items: { name: string }[]) =>
  conjunctionList(
    items.map(({ name }) => name),
    currentLocale().startsWith("es") ? "es-ES" : "en-GB",
  );

/** Asks before deleting a set that is not its department's default. The empty Replace with
 *  choice is the default, which sends `replaceWith: null`. */
@customElement("dashboard-floor-plan-set-delete-dialog")
export class FloorPlanSetDeleteDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
        padding-block-end: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) set?: NamedSet;
  @property({ attribute: false }) defaultSet?: NamedSet;
  /** The department's other sets, the default and this one left out. */
  @property({ attribute: false }) replacements: NamedSet[] = [];
  /** Undefined while it loads. */
  @property({ attribute: false }) impact?: FloorPlanSetDeleteImpact;
  @property() readError = "";
  @property({ type: Boolean }) readUnreachable = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal?: Refusal;
  @state() private replacement = "";

  protected override willUpdate(changed: PropertyValues<this>) {
    if (changed.has("replacements") && !this.replacements.some((s) => s.id === this.replacement))
      this.replacement = "";
  }
  protected override updated(changed: PropertyValues<this>): void {
    if (
      (changed.has("refusal") || changed.has("busy")) &&
      this.open &&
      !this.busy &&
      this.fieldError()
    )
      void focusFirstInvalid(this.renderRoot);
  }
  private emit(name: string, detail: unknown = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  private fieldError(): string {
    const refusal = this.refusal;
    return refusal?.code === "floor_plan_set.invalid" && refusal.params?.field === "replaceWith"
      ? t("floor_plans.replace_invalid")
      : "";
  }
  private actionError(): string {
    const refusal = this.refusal;
    if (!refusal || this.fieldError()) return "";
    if (refusal.code === "floor_plan_set.not_found") return t("floor_plans.set_gone");
    if (refusal.code === "floor_plan_set.is_default") return t("floor_plans.is_default");
    return t("menu.save_error");
  }
  private lines(impact: FloorPlanSetDeleteImpact): string[] {
    return [
      impact.periods.length
        ? format("floor_plans.delete_used_by", {
            periods: listOf(impact.periods),
          })
        : t("floor_plans.delete_unused"),
      t("floor_plans.delete_tables_stay"),
      impact.zonesShowing.length
        ? format("floor_plans.delete_on_floor", {
            zones: listOf(impact.zonesShowing),
          })
        : "",
    ].filter(Boolean);
  }
  private picker(impact: FloorPlanSetDeleteImpact) {
    if (!impact.periods.length) return nothing;
    const valueLabel = this.defaultSet?.name ?? "";
    return html`<wt-combobox
      name="replaceWith"
      search="never"
      label=${t("period.replace_with")}
      inherited-suffix=${t("routing.inherited")}
      .value=${this.replacement}
      .options=${[
        {
          value: "",
          label: format("inherit.value", { value: valueLabel }),
          valueLabel,
          inherited: true as const,
        },
        ...this.replacements.map((entry) => ({ value: entry.id, label: entry.name })),
      ]}
      .error=${this.fieldError()}
      ?disabled=${this.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (this.busy) return;
        if (this.fieldError()) this.refusal = undefined;
        this.replacement = event.detail.value;
      }}
    ></wt-combobox>`;
  }
  override render(): unknown {
    if (!this.open || !this.set) return nothing;
    const set = this.set;
    const impact = this.impact;
    return html`<wt-delete-dialog
      .open=${true}
      .impact=${impact ? { target: set, refusals: [], ends: [], removes: [] } : null}
      .copy=${namedDeleteCopy(format("floor_plans.delete_heading", { set: set.name }))}
      .loading=${!impact && !this.readError}
      .readError=${this.readError}
      .readUnreachable=${this.readUnreachable}
      .actionError=${this.readError ? "" : this.actionError()}
      .submitting=${this.busy}
      @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
        event.stopPropagation();
        if (!impact || this.busy) return;
        this.emit("floor-plan-set-delete-confirm", {
          setId: event.detail.id,
          replaceWith: this.replacement === "" ? null : this.replacement,
        } satisfies FloorPlanSetDeleteConfirm);
      }}
      @wt-delete-retry=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.emit("floor-plan-set-delete-retry");
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.busy) return;
        this.open = false;
        this.emit("floor-plan-set-delete-close");
      }}
    >
      ${
        impact
          ? html`<div class="body" data-test="body">
              ${this.lines(impact).map((line) => html`<p>${line}</p>`)}${this.picker(impact)}
            </div>`
          : nothing
      }
    </wt-delete-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-floor-plan-set-delete-dialog": FloorPlanSetDeleteDialog;
  }
}
