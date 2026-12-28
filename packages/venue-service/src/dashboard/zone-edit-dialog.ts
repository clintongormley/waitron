import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  fieldFeedbackStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  draftScopeFor,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import type { VenueServiceApi, VenueServiceView, ZoneEditInput } from "./client.js";
import type { ServiceSettingsValue } from "./service-settings-fields.js";
import { t } from "./strings.js";
import { format } from "./hours-view.js";
import { effectiveOrderStart } from "../zone-order-start.js";
import { counterZoneRefusal, refusalOf } from "./refusal.js";
import { formFooterStyles } from "./form-footer-styles.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "./service-settings-fields.js";

const copy = (value: ZoneEditInput): ZoneEditInput => ({ ...value });
const equal = (a: ZoneEditInput, b: ZoneEditInput) =>
  a.name.trim() === b.name.trim() &&
  a.orderStart === b.orderStart &&
  a.paidWhen === b.paidWhen &&
  a.collectionNumber === b.collectionNumber &&
  a.tablePayFirst === b.tablePayFirst;
type Field = keyof ZoneEditInput;
const counterFields = ["paidWhen", "collectionNumber"] as const;
const policyFields = ["orderStart", ...counterFields] as const;
export const zoneSettingFields = [
  { name: "name", labelKey: "venue.zone_name" },
  { name: "orderStart", labelKey: "venue.order_start" },
  { name: "paidWhen", labelKey: "venue.counter_paid_when" },
  { name: "collectionNumber", labelKey: "venue.print_collection_ticket" },
  { name: "tablePayFirst", labelKey: "venue.table_pay_first" },
] as const;

export function zoneIsEditable(
  model: VenueServiceView,
  zone: VenueServiceView["zones"][number],
): boolean {
  return (
    zone.active !== false &&
    model.floorZones.find((floor) => floor.id === zone.id)?.active !== false &&
    model.departments.some((department) => department.id === zone.departmentId && department.active)
  );
}

@customElement("zone-edit-dialog")
export class ZoneEditDialog extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    formFooterStyles,
    css`
      .form {
        display: grid;
        gap: var(--wt-space-4);
        min-width: 0;
      }
      .form {
        max-inline-size: var(--wt-field-max-width);
      }
      .hint {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ attribute: false }) model!: VenueServiceView;
  @property() zoneId = "";
  @property({ type: Boolean }) refreshing = false;
  @state() private draft?: ZoneEditInput;
  @state() private busy = false;
  private readonly feedback = new FormFeedback(this);
  @state() private dismissed = false;
  @state() private refused: Partial<Record<Field, string>> = {};
  @state() private failure = "";
  private opened = "";
  private source?: ZoneEditInput;
  private baseline?: ZoneEditInput;
  private scope?: DraftScope<ZoneEditInput>;
  private leave?: LeaveCoordinator;
  private generation = {};
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
    const modal = this.shadowRoot?.querySelector("wt-modal");
    if (modal)
      void modal.updateComplete.then(() => {
        if (
          this.isConnected &&
          !this.dismissed &&
          this.shadowRoot?.querySelector("wt-modal") === modal
        )
          modal.open = true;
      });
  }
  override disconnectedCallback() {
    this.shadowRoot?.querySelector("wt-modal")?.closeAfter("security");
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    this.generation = {};
    this.busy = false;
    super.disconnectedCallback();
  }
  private get zone() {
    return this.model?.zones.find(
      (row) => row.id === this.zoneId && zoneIsEditable(this.model, row),
    );
  }

  private departmentPolicy(departmentId: string) {
    return this.model.salePolicies.departments.find(
      (policy) => policy.departmentId === departmentId,
    );
  }

  protected override willUpdate() {
    const row = this.zone;
    if (!row) {
      const gone = this.opened === this.zoneId && !this.dismissed;
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = "";
      this.draft = undefined;
      this.generation = {};
      this.busy = false;
      if (gone) {
        this.dismissed = true;
        this.emit("gone", this.zoneId);
      }
      return;
    }
    const policy = this.model.salePolicies.zones.find((value) => value.zoneId === row.id);
    const source: ZoneEditInput = {
      name: row.name,
      orderStart: policy?.orderStart ?? null,
      paidWhen: policy?.paidWhen ?? null,
      collectionNumber: policy?.collectionNumber ?? null,
      tablePayFirst: policy?.tablePayFirst ?? false,
    };
    if (this.opened !== row.id) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = row.id;
      this.generation = {};
      this.busy = false;
      this.feedback.reset();
      this.dismissed = false;
      this.refused = {};
      this.failure = "";
      this.source = copy(source);
      this.baseline = copy(source);
      this.draft = copy(source);
    }
    if (this.isConnected && !this.scope) {
      const { coordinator, scope } = draftScopeFor(this, {
        id: this,
        current: () => this.draft!,
        snapshot: copy,
        equal,
        restore: (value) => {
          this.draft = copy(value);
          this.feedback.reset();
          this.refused = {};
          this.failure = "";
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
    }
    if (this.scope && !this.scope.isDirty() && !this.busy && !equal(this.source!, source)) {
      this.source = copy(source);
      this.baseline = copy(source);
      this.draft = copy(source);
      this.scope.commit(source);
    }
    if (
      effectiveOrderStart(
        this.draft!.orderStart,
        this.departmentPolicy(row.departmentId)?.orderStart,
      ) === "table"
    )
      for (const field of counterFields) {
        const saved = this.baseline![field];
        if (this.draft![field] !== saved || this.refused[field] !== undefined)
          this.changed(field, saved);
      }
  }
  private current(id: string, generation: object) {
    return this.isConnected && this.zone?.id === id && this.generation === generation;
  }
  private emit(name: string, id: string) {
    this.dispatchEvent(
      new CustomEvent(name, { detail: { zoneId: id }, bubbles: true, composed: true }),
    );
  }
  private changed(field: Field, value: ZoneEditInput[Field]) {
    if (!this.zone) return;
    this.draft = { ...this.draft!, [field]: value };
    const refused = { ...this.refused };
    delete refused[field];
    this.refused = refused;
    this.scope?.changed();
    if (saveActionState(this.scope).unchanged) this.failure = "";
  }
  private get errors(): Partial<Record<Field, string>> {
    return this.draft?.name.trim() ? {} : { name: EMPTY_REQUIRED };
  }
  private readonly beforeClose = async (reason: LeaveReason) => {
    if (!this.isConnected || this.busy || this.refreshing) return false;
    if (!this.scope || !this.leave) return true;
    const id = this.zoneId,
      generation = this.generation;
    const outcome = await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} });
    return this.current(id, generation) && outcome === "proceeded";
  };
  private async save() {
    if (
      !this.isConnected ||
      !this.zone ||
      !this.api ||
      this.busy ||
      this.refreshing ||
      saveActionState(this.scope).unchanged
    )
      return;
    const id = this.zoneId,
      generation = this.generation;
    this.feedback.press();
    this.refused = {};
    this.failure = "";
    if (Object.keys(this.errors).length) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    const submitted = { ...this.draft!, name: this.draft!.name.trim() };
    this.busy = true;
    try {
      const { tablePayFirst, ...fields } = submitted;
      await this.api.saveZoneSettings(id, {
        ...fields,
        ...(tablePayFirst === this.baseline?.tablePayFirst ? {} : { tablePayFirst }),
      });
      if (!this.current(id, generation)) return;
      this.baseline = copy(submitted);
      this.scope?.commit(submitted);
      if (this.scope?.isDirty()) {
        this.emit("written", id);
        return;
      }
      const modal = this.shadowRoot!.querySelector("wt-modal")!;
      this.dismissed = true;
      modal.closeAfter("saved");
      await modal.updateComplete;
      if (this.current(id, generation)) this.emit("saved", id);
    } catch (error) {
      if (!this.current(id, generation)) return;
      const { code, params } = (error ?? {}) as { code?: string; params?: { field?: Field } };
      if (code === "zone.name_taken" && this.draft?.name.trim() !== submitted.name) return;
      if (code === "zone.table_payment_waiting") {
        const details = refusalOf(error).params;
        this.failure =
          typeof details?.tableName === "string"
            ? format("venue.table_payment_waiting", { tableName: details.tableName })
            : format("venue.bill_payment_waiting", { orderNumber: String(details?.orderNumber) });
        return;
      }
      const counter = counterZoneRefusal(error, "orderStart");
      if (counter !== undefined && this.draft?.orderStart !== submitted.orderStart) return;
      const field =
        counter !== undefined
          ? "orderStart"
          : code === "zone.name_taken"
            ? "name"
            : code === "management.request_invalid" &&
                ["name", ...policyFields, "tablePayFirst"].includes(params?.field ?? "")
              ? params!.field
              : undefined;
      if (field) {
        this.refused = {
          [field]:
            counter ??
            (field === "tablePayFirst" && refusalOf(error).params?.reason === "tableOrdering"
              ? t("table_codes.ordering_active")
              : t(code === "zone.name_taken" ? "venue.zone_name_taken" : "venue.field_refused")),
        };
        void this.updateComplete.then(() => {
          if (this.current(id, generation)) focusFirstInvalid(this.shadowRoot!);
        });
      } else this.failure = t("venue.save_error");
    } finally {
      if (this.current(id, generation)) this.busy = false;
    }
  }
  override render(): unknown {
    const zone = this.zone;
    if (!zone || !this.draft) return nothing;
    const generation = this.generation,
      current = () => this.current(zone.id, generation);
    const department = this.departmentPolicy(zone.departmentId);
    const follows: ServiceSettingsValue = {
      orderStart: department?.orderStart ?? "counter",
      paidWhen: department?.paidWhen ?? "prepay",
      collectionNumber: department?.collectionNumber ?? "none",
    };
    const errors = { ...(this.feedback.attempted ? this.errors : {}), ...this.refused },
      action = saveActionState(this.scope);
    const payFirstHint = t("venue.table_pay_first_hint");
    return keyed(
      zone.id,
      html`<wt-modal
        .open=${this.isConnected && !this.dismissed}
        size="standard"
        height="medium"
        heading=${`${t("venue.edit_zone")}: ${zone.name}`}
        .beforeClose=${this.beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (
            (event.currentTarget as HTMLElement).isConnected &&
            this.zoneId === zone.id &&
            !this.dismissed
          ) {
            this.dismissed = true;
            this.scope?.dispose();
            this.scope = undefined;
            this.emit("closed", zone.id);
          }
        }}
      >
        <div
          class="form"
          @keydown=${(event: KeyboardEvent) => {
            if (current())
              submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-editor]"));
          }}
        >
          <wt-input
            name="name"
            label=${t("venue.zone_name")}
            required
            .value=${this.draft.name}
            .error=${errors.name ?? ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (current()) this.changed("name", event.detail.value);
            }}
          ></wt-input>
          <dashboard-service-settings-fields
            .value=${{ name: this.draft.name, orderStart: this.draft.orderStart, paidWhen: this.draft.paidWhen, collectionNumber: this.draft.collectionNumber }}
            .follows=${follows}
            .errors=${errors}
            @service-settings-change=${(event: CustomEvent<{ value: ServiceSettingsValue }>) => {
              event.stopPropagation();
              if (!current()) return;
              for (const field of policyFields)
                if (this.draft![field] !== event.detail.value[field])
                  this.changed(field, event.detail.value[field]);
              if (
                this.draft!.tablePayFirst &&
                effectiveOrderStart(this.draft!.orderStart, follows.orderStart) === "counter"
              )
                this.changed("tablePayFirst", false);
            }}
          ></dashboard-service-settings-fields>
          ${
            effectiveOrderStart(this.draft.orderStart, follows.orderStart) === "table"
              ? html`<div>
                  <wt-switch
                    name="tablePayFirst"
                    label=${t("venue.table_pay_first")}
                    .checked=${this.draft.tablePayFirst === true}
                    ?disabled=${this.busy || this.refreshing}
                    .description=${errors.tablePayFirst ? `${errors.tablePayFirst} ${payFirstHint}` : payFirstHint}
                    aria-invalid=${errors.tablePayFirst ? "true" : nothing}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                      event.stopPropagation();
                      if (current()) this.changed("tablePayFirst", event.detail.checked);
                    }}
                  ></wt-switch>
                  <p class="hint" aria-hidden="true">${payFirstHint}</p>
                  ${errors.tablePayFirst ? html`<p class="error" data-field-error="tablePayFirst">${errors.tablePayFirst}</p>` : nothing}
                </div>`
              : nothing
          }
        </div>
        <wt-form-actions slot="footer" .error=${this.failure}>
          <wt-button
            slot="cancel"
            variant="secondary"
            ?disabled=${this.busy || this.refreshing}
            @click=${() => {
              if (current())
                void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
            }}
            >${t("venue.cancel")}</wt-button
          >
          <wt-button
            data-test="save-editor"
            .loading=${this.busy}
            variant=${this.refreshing ? "secondary" : action.variant}
            ?disabled=${this.busy || this.refreshing || action.unchanged || (this.feedback.attempted && Object.keys(this.errors).length > 0)}
            @click=${() => {
              if (current()) void this.save();
            }}
            >${t("venue.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>`,
    );
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "zone-edit-dialog": ZoneEditDialog;
  }
}
