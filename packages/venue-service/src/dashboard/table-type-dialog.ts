import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { VenueServiceApi, type TableType } from "./client.js";
import { format } from "./hours-view.js";
import { joinedTablesPicture } from "./joined-tables-picture.js";
import { refusalOf } from "./refusal.js";
import { t } from "./strings.js";

type Draft = { name: string; seats: string; lostPerSide: string };
type Numeric = "seats" | "lostPerSide";
const bounds = { seats: [1, 999], lostPerSide: [0, 99] } as const;
function invalid(field: Numeric, value: string) {
  const [min, max] = bounds[field];
  if (!value) return EMPTY_REQUIRED;
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max
    ? ""
    : format("types.range", { min: String(min), max: String(max) });
}

@customElement("wt-table-type-dialog")
export class TableTypeDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .form {
        display: grid;
        gap: var(--wt-space-4);
        padding-block: var(--wt-space-3);
      }
      .numbers {
        display: grid;
        gap: var(--wt-space-4);
      }
      @media (min-width: 600px) {
        .numbers {
          grid-template-columns: var(--wt-stepper-field-width) minmax(0, 1fr);
        }
      }
      figcaption {
        min-height: 1lh;
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      figure {
        margin: 0;
        text-align: center;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      svg {
        width: 100%;
        max-width: 300px;
        stroke: var(--wt-color-text-muted);
        fill: none;
      }
      rect {
        fill: var(--wt-color-bg);
      }
      text {
        fill: var(--wt-color-text);
        stroke: none;
        font-size: var(--wt-font-size-md);
        font-weight: 700;
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property() departmentId!: string;
  @property({ attribute: false }) type?: TableType;
  @property({ attribute: false }) draftParent?: object;
  @state() private draft!: Draft;
  @state() private busy = false;
  @state() private refusal?: { field?: string; message: string };
  private baseline?: Draft;
  private manual = false;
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
    if (!this.baseline) {
      this.manual = !!this.type;
      this.draft = {
        name: this.type?.name ?? "",
        seats: String(this.type?.seats ?? 2),
        lostPerSide: String(this.type?.lostPerSide ?? 0),
      };
      this.baseline = this.draft;
    }
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.draft,
      snapshot: (v) => ({ ...v }),
      equal: (a, b) =>
        a.name.trim() === b.name.trim() && a.seats === b.seats && a.lostPerSide === b.lostPerSide,
      restore: (v) => {
        this.draft = v;
      },
    });
    this.scope = scope;
    this.leave = coordinator;
    scope.commit(this.baseline);
  }
  private readonly beforeClose = async (reason: LeaveReason) => {
    if (this.busy) return false;
    if (!this.leave || !this.scope) return true;
    return (
      (await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} })) === "proceeded"
    );
  };
  private change(field: keyof Draft, event: CustomEvent<{ value: string }>) {
    event.stopPropagation();
    const { value } = event.detail;
    if (field !== "name") this.feedback.editNumber(field);
    if (field === "lostPerSide") this.manual = true;
    const draft = { ...this.draft, [field]: value };
    if (field === "seats" && !this.manual) draft.lostPerSide = Number(value) >= 3 ? "1" : "0";
    this.draft = draft;
    if (this.refusal?.field === field) this.refusal = undefined;
    this.scope?.changed();
  }
  private error(field: keyof Draft) {
    if (this.refusal?.field === field) return this.refusal.message;
    if (field === "name")
      return this.feedback.attempted && !this.draft.name.trim() ? EMPTY_REQUIRED : "";
    return this.feedback.attempted || this.feedback.checksNumber(field)
      ? invalid(field, this.draft[field])
      : "";
  }
  pending?: Promise<void>;
  private async save() {
    if (this.busy || saveActionState(this.scope).unchanged) return;
    this.feedback.press();
    this.refusal = undefined;
    if (this.error("name") || this.error("seats") || this.error("lostPerSide")) {
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.busy = true;
    this.pending = this.write();
    await this.pending;
    this.pending = undefined;
  }
  private async write() {
    const input = {
      name: this.draft.name.trim(),
      seats: Number(this.draft.seats),
      lostPerSide: Number(this.draft.lostPerSide),
    };
    const api = new VenueServiceApi(this.request);
    try {
      const row = this.type
        ? { ...this.type, ...input }
        : { ...input, ...(await api.addTableType(this.departmentId, input)), tables: 0 };
      if (this.type) await api.changeTableType(this.type.id, input);
      if (!this.isConnected) return;
      this.scope?.commit(this.draft);
      this.dispatchEvent(
        new CustomEvent("wt-table-type-saved", { detail: row, bubbles: true, composed: true }),
      );
    } catch (error) {
      const { code, params } = refusalOf(error);
      this.refusal =
        code === "table_type.name_taken"
          ? { field: "name", message: t("types.taken") }
          : code === "table_type.invalid" &&
              typeof params?.field === "string" &&
              Object.hasOwn(this.draft, params.field)
            ? { field: params.field, message: t("menu.field_refused") }
            : { message: t(code === "table_type.not_found" ? "types.gone" : "menu.save_error") };
    } finally {
      this.busy = false;
    }
  }
  private number(field: Numeric) {
    const [min, max] = bounds[field];
    return html`<wt-number-stepper
      name=${field}
      required
      .min=${min}
      .max=${max}
      label=${t(field === "seats" ? "types.seats" : "types.lost")}
      .decreaseLabel=${(label: string) => format("prep.timing_decrease", { label })}
      .increaseLabel=${(label: string) => format("prep.timing_increase", { label })}
      .value=${this.draft[field]}
      .error=${this.error(field)}
      ?disabled=${this.busy}
      @wt-change=${(e: CustomEvent) => this.change(field, e)}
      @focusout=${() => this.feedback.leaveNumber(field)}
    ></wt-number-stepper>`;
  }
  override render() {
    if (!this.draft) return nothing;
    const s = saveActionState(this.scope);
    const { seats, lostPerSide } = this.draft;
    return html`<wt-modal
      open
      size="compact"
      heading=${t(this.type ? "types.edit" : "types.add")}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-save]"))}
    >
      <div class="form">
        <wt-input
          name="name"
          required
          label=${t("floor_plans.name")}
          .value=${this.draft.name}
          .error=${this.error("name")}
          ?disabled=${this.busy}
          @wt-change=${(e: CustomEvent) => this.change("name", e)}
        ></wt-input>
        <div class="numbers">${this.number("seats")}${this.number("lostPerSide")}</div>
        ${joinedTablesPicture(invalid("seats", seats) || invalid("lostPerSide", lostPerSide) ? undefined : { seats: Number(seats), lostPerSide: Number(lostPerSide) })}
      </div>
      <wt-form-actions
        slot="footer"
        .error=${this.refusal?.field ? "" : (this.refusal?.message ?? "")}
      >
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("venue.cancel")}</wt-button
        >
        <wt-button
          data-save
          variant=${s.variant}
          ?loading=${this.busy}
          ?disabled=${s.unchanged || this.busy || (this.feedback.attempted && (!this.draft.name.trim() || !!invalid("seats", seats) || !!invalid("lostPerSide", lostPerSide)))}
          @click=${this.save}
          >${t("venue.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-table-type-dialog": TableTypeDialog;
  }
}
