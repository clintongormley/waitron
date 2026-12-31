import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { baseStyles, pageTitleStyles, type LeaveReason } from "@waitron/ui";
import type { VenueServiceApi, VenueServiceModel, VenueServiceView } from "./client.js";
import { t } from "./strings.js";
import { parentLink, parentLinkStyles } from "@waitron/ui/src/parent-link.js";
import "./department-settings.js";
import { type DepartmentTab, type DepartmentEditorPanel } from "./department-settings.js";

export function departmentHeading(name: string, back: () => void) {
  const label = t("nav.departments_zones");
  return html`${parentLink({ href: "/venue-operations", label, landmark: label, back })}
    <h1>${name}</h1>`;
}

@customElement("department-page")
export class DepartmentPage extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    parentLinkStyles,
    css`
      :host {
        container-type: inline-size;
        display: flex;
        flex-direction: column;
        --wt-field-max-width: var(--wt-form-max-width);
        min-width: 0;
      }
      h1 {
        overflow-wrap: anywhere;
        margin-block: 0 var(--wt-space-4);
      }
      .body {
        isolation: isolate;
      }
      wt-form-actions {
        flex: none;
      }
      wt-form-actions > wt-button:not([slot]) {
        margin-inline-end: max(0px, 100cqi - var(--wt-field-max-width));
      }
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ attribute: false }) model!: VenueServiceView;
  @property({ attribute: false }) publishSaved?: (model: VenueServiceModel) => void;
  @property({ attribute: false }) pageReadFailed = false;
  @property() departmentId = "";
  @property({ type: Boolean }) refreshing = false;
  @property() tab: DepartmentTab = "details";
  @property({ attribute: false }) bookingEditor: DepartmentEditorPanel;
  @property({ attribute: false }) phoneEditor: DepartmentEditorPanel;
  @property({ attribute: false }) receiptEditor: DepartmentEditorPanel;
  @state() private dismissed = false;
  private shownDepartment = "";
  readonly #publishSaved = (answer: VenueServiceModel): void => {
    this.model = { ...this.model, ...answer };
    this.publishSaved?.(answer);
  };
  protected override willUpdate(changed: PropertyValues<this>) {
    if (changed.has("departmentId")) this.dismissed = false;
    if (this.model?.departments.some((row) => row.id === this.departmentId && row.active))
      this.shownDepartment = this.departmentId;
    else if (
      this.shownDepartment &&
      this.shownDepartment === this.departmentId &&
      !this.dismissed
    ) {
      this.dismissed = true;
      this.emit("gone", this.departmentId);
    }
  }
  async focusDescription() {
    await this.updateComplete;
    const form = this.shadowRoot!.querySelector("department-settings");
    await form?.updateComplete;
    form?.focusDescription();
  }
  async leave(reason: LeaveReason) {
    const form = this.shadowRoot!.querySelector("department-settings");
    if (!(await form?.requestLeave(reason)) || this.dismissed || !form?.isConnected) return false;
    this.dismissed = true;
    await this.updateComplete;
    this.emit(reason === "navigation" ? "show-departments" : "closed", form.departmentId);
    return true;
  }
  private emit(name: string, id: string) {
    this.dispatchEvent(
      new CustomEvent(name, { detail: { departmentId: id }, bubbles: true, composed: true }),
    );
  }
  private async saved(event: Event) {
    event.stopPropagation();
    const id = this.departmentId;
    const form = event.currentTarget as HTMLElementTagNameMap["department-settings"];
    if (event.type === "department-receipt-saved" && !this.isCurrent(event)) return;
    await form.updateComplete;
    if (!this.isConnected || this.departmentId !== id || !form.isConnected) return;
    if (form.hasUnsavedChanges || form.receiptHasUnsavedChanges) {
      this.emit("written", id);
      return;
    }
    this.dismissed = true;
    await this.updateComplete;
    this.emit("saved", id);
  }

  private isCurrent(event: Event) {
    return (
      (event as CustomEvent<{ departmentId?: string }>).detail?.departmentId === this.departmentId
    );
  }
  override render(): unknown {
    const department = this.model?.departments.find(
      (row) => row.id === this.departmentId && row.active,
    );
    if (!department || this.dismissed) return nothing;
    return keyed(
      department.id,
      html`${departmentHeading(department.name, () => void this.leave("navigation"))}
        <div class="body">
          <department-settings
            .externalActions=${true}
            @footer-change=${(event: CustomEvent<{ rendered?: Promise<unknown> }>) => {
              event.stopPropagation();
              this.requestUpdate();
              event.detail.rendered = this.updateComplete;
            }}
            .api=${this.api}
            .model=${this.model}
            .publishSaved=${this.#publishSaved}
            .departmentId=${department.id}
            .pageReadFailed=${this.pageReadFailed}
            .refreshing=${this.refreshing}
            .tab=${this.tab}
            .receiptEditor=${this.receiptEditor}
            .bookingEditor=${this.bookingEditor}
            .phoneEditor=${this.phoneEditor}
            @saved=${this.saved}
            @department-receipt-saved=${this.saved}
            @department-receipt-cancel=${(event: Event) => {
              event.stopPropagation();
              if (this.isCurrent(event)) void this.leave("cancel");
            }}
            @department-receipt-closed=${(event: Event) => {
              event.stopPropagation();
              if (this.isCurrent(event) && !this.dismissed) {
                this.dismissed = true;
                this.emit("gone", department.id);
              }
            }}
            @cancelled=${(event: Event) => {
              event.stopPropagation();
              if (this.isCurrent(event)) void this.leave("cancel");
            }}
          ></department-settings>
        </div>
        ${this.shadowRoot?.querySelector("department-settings")?.renderFooter()} `,
    );
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "department-page": DepartmentPage;
  }
}
