import { tablePayments } from "./department-table-service.js";
import { marginInput, sameMargin } from "./department-margin.js";
import "./floor-plans-screen.js";
import { offeredDepartmentTabs, type DepartmentTab } from "./department-tabs.js";
import "./periods-list.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { NO_ORDER_WARN_MINUTES, QUIET_WARN_MINUTES } from "@waitron/shared";
import type { DashboardPanelRenderer } from "@waitron/dashboard-kit";
import {
  currentLocale,
  invalidFieldsMessage,
  isUnreachableReadError,
} from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  fieldFeedbackStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  bottomMessage,
  draftScopeFor,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type TabItem,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "./service-settings-fields.js";
import "./department-zone-rows.js";
import * as zone from "./department-zones.js";
import type { ServiceSettingsValue } from "./service-settings-fields.js";
import type {
  DepartmentSettingsInput,
  DepartmentTransfersView,
  VenueServiceApi,
  VenueServiceModel,
  VenueServiceView,
} from "./client.js";
import { t } from "./strings.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { repeat } from "lit/directives/repeat.js";
export { offeredDepartmentTabs, type DepartmentTab } from "./department-tabs.js";
export type ReceiptEditorPanel = ReturnType<DashboardPanelRenderer> | undefined;
export const offersReceiptEditor = (editor: ReceiptEditorPanel) => editor != null;
interface ReceiptEditor {
  externalActions?: boolean;
  renderFooter?: (slot?: "footer") => unknown;
  saveButton?: HTMLElement | null;
  leaveScope?: object;
  hasUnsavedChanges?: boolean;
  saving?: boolean;
  invalid?: boolean;
  savedOperationDescription?: string;
  descriptionProblem?(value: string): string;
  saveOperationDescription?(value: string): Promise<string | undefined>;
}
/** `operationDescription` is the receipt record's, present while the receipt editor offers it; it
 * is saved through that editor, never with the department's settings. */
type DepartmentDraft = Omit<DepartmentSettingsInput, "estimatedMargin" | "zones"> &
  Required<
    Pick<
      DepartmentSettingsInput,
      "needsClearing" | "lateSendNeedsManager" | "noOrderWarnMinutes" | "quietWarnMinutes"
    >
  > & {
    zones: zone.ZoneDraft[];
    operationDescription?: string;
    /** The field's text; `""` is none. */
    estimatedMargin: string;
  };
const POLICY_FIELDS = ["paidWhen", "collectionNumber"] as const;
const DINING_FIELDS = ["dining", "diningStartsAs"] as const;
const SERVICE_FIELDS = [...POLICY_FIELDS, ...DINING_FIELDS] as const;
type Field = keyof DepartmentDraft | "receivingProfileId" | "destinationDepartmentIds";
const fieldTab: Record<Field, DepartmentTab> = {
  zones: "details",
  name: "details",
  tradingName: "details",
  estimatedMargin: "details",
  operationDescription: "details",
  paidWhen: "service",
  collectionNumber: "service",
  dining: "service",
  diningStartsAs: "service",
  noOrderWarnMinutes: "tables",
  quietWarnMinutes: "tables",
  needsClearing: "tables",
  lateSendNeedsManager: "details",
  transfers: "transfers",
  receivingProfileId: "transfers",
  destinationDepartmentIds: "transfers",
};
export function diningTab(tabs: DepartmentTab[]) {
  return tabs.includes("service") ? "service" : "details";
}
const tabFor = (field: Field, tabs: DepartmentTab[]) =>
  field === "dining" ? diningTab(tabs) : fieldTab[field];
export const departmentFields = (
  [
    ["name", "venue.name"],
    ["tradingName", "venue.trading_name"],
    ["estimatedMargin", "venue.estimated_margin"],
    ["operationDescription", "venue.operation_description"],
    ["paidWhen", "venue.counter_paid_when"],
    ["collectionNumber", "venue.print_collection_ticket"],
    ["dining", "venue.dining"],
    ["diningStartsAs", "venue.dining_starts_as"],
    ["lateSendNeedsManager", "venue.late_send_needs_manager"],
    ["noOrderWarnMinutes", "venue.no_order_warn"],
    ["quietWarnMinutes", "venue.quiet_warn"],
    ["needsClearing", "venue.needs_clearing"],
    ["destinationDepartmentIds", "venue.transfer_destinations"],
    ["receivingProfileId", "venue.receiving_profile"],
  ] as const satisfies readonly (readonly [Field, Parameters<typeof t>[0]])[]
).map(([name, labelKey]) => ({
  name,
  labelKey,
  tab: fieldTab[name],
  requiresDescription: name === "operationDescription",
  requiresTakeawayVat: name === "dining" || name === "diningStartsAs",
}));
const copy = (value: DepartmentDraft): DepartmentDraft => structuredClone(value);
const equal = (a: DepartmentDraft, b: DepartmentDraft) =>
  a.operationDescription === b.operationDescription &&
  zone.sameZones(a.zones, b.zones) &&
  settingsEqual(a, b);
const settingsEqual = (a: DepartmentDraft, b: DepartmentDraft) =>
  a.name.trim() === b.name.trim() &&
  a.tradingName.trim() === b.tradingName.trim() &&
  sameMargin(a.estimatedMargin, b.estimatedMargin) &&
  a.paidWhen === b.paidWhen &&
  a.collectionNumber === b.collectionNumber &&
  a.dining === b.dining &&
  (a.dining !== "till_choice" || a.diningStartsAs === b.diningStartsAs) &&
  a.noOrderWarnMinutes === b.noOrderWarnMinutes &&
  a.quietWarnMinutes === b.quietWarnMinutes &&
  a.needsClearing === b.needsClearing &&
  a.lateSendNeedsManager === b.lateSendNeedsManager &&
  a.transfers?.receivingProfileId === b.transfers?.receivingProfileId &&
  (a.transfers?.destinationDepartmentIds.length ?? 0) ===
    (b.transfers?.destinationDepartmentIds.length ?? 0) &&
  (a.transfers?.destinationDepartmentIds ?? []).every((id) =>
    b.transfers?.destinationDepartmentIds.includes(id),
  );

@customElement("department-settings")
export class DepartmentSettings extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    FirstListRead.insideCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .form,
      .panel:not(.receipt) {
        display: grid;
        gap: var(--wt-space-5);
        max-width: var(--wt-form-max-width);
      }
      /* The tab panel supplies the first 12px of the gap above the footer. */
      .form:has(> wt-form-actions) {
        row-gap: var(--wt-space-1);
      }
      .form > wt-form-actions {
        --wt-form-message-margin: 0 0 var(--wt-space-3);
      }
      .form.wide {
        max-width: none;
      }
      .form.wide > :not(wt-tabs) {
        max-width: var(--wt-form-max-width);
      }
      section {
        display: grid;
        gap: var(--wt-space-4);
        min-width: 0;
      }
      h2,
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      a:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      wt-disclosure dashboard-service-settings-fields {
        padding-block-end: var(--wt-space-3);
      }
      .panel h2 {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      [slot="tables"] h2 + .hint {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      .clearing-section {
        row-gap: 0;
      }
      .clearing-setting > .hint {
        margin-block-start: calc(-1 * var(--wt-space-3));
        margin-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      .warning-setting {
        display: grid;
        grid-template-columns: minmax(0, 1fr) max(128px, 29%);
        align-items: center;
        gap: var(--wt-space-4);
      }
      fieldset {
        margin: 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
        min-width: 0;
      }
      legend {
        padding-inline: var(--wt-space-1);
      }
      .destination {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        overflow-wrap: anywhere;
      }
      input {
        accent-color: var(--wt-color-primary);
      }
      .readonly,
      .hint {
        color: var(--wt-color-text-muted);
      }
      .hint {
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) api?: VenueServiceApi;
  @property({ attribute: false }) model?: VenueServiceView;
  @property({ attribute: false }) publishSaved?: (model: VenueServiceModel) => void;
  @property({ attribute: false }) pageReadFailed = false;
  @property() departmentId = "";
  @property({ type: Boolean }) refreshing = false;
  @property() tab: DepartmentTab = "details";
  @property({ attribute: false }) receiptEditor: ReceiptEditorPanel;
  @property({ attribute: false }) externalActions = false;
  private readonly saveRef = createRef<HTMLElementTagNameMap["wt-button"]>();
  get saveButton() {
    return this.saveRef.value ?? null;
  }
  @state() private draft?: DepartmentDraft;
  @state() private busy = false;
  private resetFeedback() {
    this.feedback.reset();
    this.zoneError = undefined;
    this.zoneRows?.clearUndo();
    this.refused = {};
    this.failure = "";
  }
  private get zoneRows() {
    return this.shadowRoot?.querySelector("department-zone-rows");
  }
  @state() private zoneError?: ReturnType<typeof zone.zoneRefusal>;
  private get zoneErrorTab() {
    const field = this.zoneError?.field;
    if (field === "paidWhen" || field === "collectionNumber") return "service";
    return field === "tablePayFirst" ? "tables" : "details";
  }
  private readonly feedback = new FormFeedback(this);
  @state() private refused: Partial<Record<Field, string>> = {};
  @state() private failure = "";
  @state() private transferFailure: "unreachable" | "failed" | "" = "";
  @state() private profiles: DepartmentTransfersView["profiles"] = [];
  private opened = "";
  private baseline?: DepartmentDraft;
  private scope?: DraftScope<DepartmentDraft>;
  private leave?: LeaveCoordinator;
  private generation = {};
  private transferGeneration = {};
  @state() private transferLoading = false;
  readonly #transferRead = new FirstListRead(
    this,
    () => this.transferLoading && !this.transferFailure,
    { locale: currentLocale },
  );
  private transfersLoaded = false;
  private transfersShown = false;
  private descriptionFocusDue = false;
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    this.generation = {};
    this.transferGeneration = {};
    this.busy = false;
    this.transferLoading = false;
    super.disconnectedCallback();
  }
  private get department() {
    return this.model?.departments.find((d) => d.id === this.departmentId);
  }
  private get showsTransfers() {
    return this.offeredTabs.includes("transfers");
  }
  get offeredTabs(): DepartmentTab[] {
    return offeredDepartmentTabs(
      this.model,
      this.departmentId,
      offersReceiptEditor(this.receiptEditor),
    );
  }
  private get receiptPanel() {
    return this.shadowRoot?.querySelector<HTMLElement>("[slot=receipt]") ?? null;
  }
  private get receipt(): ReceiptEditor | undefined {
    return (this.receiptPanel?.firstElementChild ?? undefined) as ReceiptEditor | undefined;
  }
  get periods() {
    return this.shadowRoot?.querySelector("periods-list");
  }
  private get scopes() {
    return [this.scope?.id, this.receipt?.leaveScope, this.periods].filter(
      (id): id is object => !!id,
    );
  }
  private get pending() {
    return this.busy || this.refreshing || !!this.receipt?.saving;
  }
  private get shownErrors(): Partial<Record<Field, string>> {
    return { ...this.feedback.validation(this.fieldErrors(this.receipt)), ...this.refused };
  }
  /** Focuses the description on Details once the receipt editor offers it; a tab change, a click or
   * edit on Details, or another department cancels the request. */
  focusDescription() {
    this.descriptionFocusDue = true;
    this.requestUpdate();
  }
  private selectTab(tab: DepartmentTab, replace: boolean) {
    this.descriptionFocusDue = false;
    this.tab = tab;
    this.emit("department-tab-change", { tab, replace });
  }
  private showFirstInvalid(
    marked = new Set(
      Object.keys(this.shownErrors).map((field) => tabFor(field as Field, this.offeredTabs)),
    ),
  ) {
    const first = this.offeredTabs.find((tab) => marked.has(tab));
    if (first && first !== this.tab) this.selectTab(first, true);
    void this.updateComplete.then(() => {
      if (this.isConnected) void focusFirstInvalid(this.shadowRoot!);
    });
  }
  private submitOnEnter(event: KeyboardEvent) {
    submitOnEnter(event, this.saveButton);
  }
  private receiptInvalid(event: CustomEvent<{ departmentId?: string; invalid?: boolean }>) {
    event.stopPropagation();
    if (event.detail?.departmentId !== this.departmentId) return;
    this.requestUpdate();
    if (event.detail.invalid && this.tab !== "receipt") this.showFirstInvalid(new Set(["receipt"]));
  }
  private receiptDescription(event: CustomEvent<{ departmentId?: string }>) {
    event.stopPropagation();
    if (event.detail?.departmentId === this.departmentId) this.requestUpdate();
  }
  /** Takes the receipt editor's saved description into baseline, and into the draft while the
   * draft's copy is untouched. */
  private followDescription() {
    const saved = this.receipt?.savedOperationDescription;
    if (saved === this.baseline!.operationDescription || this.busy) return;
    const draft = { ...this.draft! },
      baseline = { ...this.baseline! };
    if (saved === undefined) {
      delete draft.operationDescription;
      delete baseline.operationDescription;
    } else {
      if (draft.operationDescription === baseline.operationDescription)
        draft.operationDescription = saved;
      baseline.operationDescription = saved;
    }
    this.draft = draft;
    this.baseline = baseline;
    this.scope?.commit(baseline);
  }
  private async receiptRefused(event: CustomEvent<{ departmentId?: string }>) {
    event.stopPropagation();
    if (event.detail?.departmentId !== this.departmentId) return;
    const editor = event.target as HTMLElement;
    if (this.tab !== "receipt") this.selectTab("receipt", true);
    await this.updateComplete;
    await this.footerRendered();
    (editor as HTMLElement & ReceiptEditor).saveButton?.focus();
  }
  private footerRendered(): Promise<unknown> {
    const detail: { rendered?: Promise<unknown> } = {};
    this.dispatchEvent(new CustomEvent("footer-change", { detail, bubbles: true, composed: true }));
    return detail.rendered ?? Promise.resolve();
  }
  protected override updated() {
    if (this.receipt) this.receipt.externalActions = this.externalActions;
    if (this.externalActions) void this.footerRendered();
    if (!this.descriptionFocusDue || this.refreshing) return;
    const field = this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[slot=details] [name=operationDescription]",
    );
    if (!field) return;
    this.descriptionFocusDue = false;
    void field.updateComplete.then(() => {
      if (this.tab === "details" && field.isConnected) field.focus();
    });
  }
  protected override willUpdate() {
    const offered = this.offeredTabs;
    if (!offered.includes(this.tab)) this.tab = "details";
    const row = this.department;
    if (!row || !row.active) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = "";
      this.generation = {};
      this.transferGeneration = {};
      this.transferLoading = false;
      this.busy = false;
      this.draft = undefined;
      return;
    }
    const policy = this.model!.salePolicies.departments.find((p) => p.departmentId === row.id);
    const timings = this.model!.warningMinutesByDepartment[row.id];
    const source: DepartmentDraft = {
      zones: zone.departmentZones(this.model!, row.id),
      name: row.name,
      tradingName: row.tradingName,
      estimatedMargin: this.model!.estimatedMarginByDepartment[row.id] ?? "",
      paidWhen: policy?.paidWhen ?? "prepay",
      collectionNumber: policy?.collectionNumber ?? "none",
      dining: policy?.dining ?? "eat_in",
      diningStartsAs: policy?.diningStartsAs ?? "eat_in",
      noOrderWarnMinutes: timings === undefined ? 5 : timings.noOrderWarnMinutes,
      quietWarnMinutes: timings === undefined ? 20 : timings.quietWarnMinutes,
      needsClearing: this.model!.needsClearingDepartmentIds.includes(row.id),
      lateSendNeedsManager: this.model!.lateSendManagerDepartmentIds.includes(row.id),
    };
    if (this.opened !== row.id) {
      this.descriptionFocusDue = false;
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.opened = row.id;
      this.generation = {};
      this.transferGeneration = {};
      this.busy = false;
      this.resetFeedback();
      this.transferFailure = "";
      this.profiles = [];
      this.transferLoading = false;
      this.transfersLoaded = false;
      this.transfersShown = false;
      this.draft = copy(source);
      this.baseline = copy(this.draft);
    }
    if (this.transfersShown !== this.showsTransfers) {
      this.transfersShown = this.showsTransfers;
      this.transfersLoaded = false;
      this.transferLoading = false;
      this.transferFailure = "";
      this.profiles = [];
      this.transferGeneration = {};
      if (!this.showsTransfers) {
        delete this.draft!.transfers;
        delete this.baseline!.transfers;
        this.scope?.commit(this.baseline!);
      }
    }
    const availableDestinations = new Set(
      this.model!.departments.filter(
        (department) => department.active && department.id !== row.id,
      ).map((department) => department.id),
    );
    if (
      [this.draft!, this.baseline!].some((value) =>
        value.transfers?.destinationDepartmentIds.some((id) => !availableDestinations.has(id)),
      )
    ) {
      this.draft = copy(this.draft!);
      this.baseline = copy(this.baseline!);
      for (const value of [this.draft, this.baseline])
        if (value.transfers)
          value.transfers.destinationDepartmentIds =
            value.transfers.destinationDepartmentIds.filter((id) => availableDestinations.has(id));
      this.scope?.commit(this.baseline);
    }
    if (this.isConnected && !this.scope) {
      const { coordinator, scope } = draftScopeFor(this, {
        id: this,
        current: () => this.draft!,
        snapshot: copy,
        equal,
        restore: (value) => {
          this.draft = copy(value);
          this.resetFeedback();
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
    }
    if (this.scope && !this.busy) {
      const draft = copy(this.draft!),
        baseline = copy(this.baseline!);
      if (!zone.sameZones(baseline.zones, source.zones)) {
        draft.zones = zone.refreshZones(draft.zones, baseline.zones, source.zones);
        baseline.zones = source.zones;
        this.zoneError = undefined;
      }
      for (const field of [
        "name",
        "tradingName",
        "estimatedMargin",
        "paidWhen",
        "collectionNumber",
        "dining",
        "diningStartsAs",
        "noOrderWarnMinutes",
        "quietWarnMinutes",
        "needsClearing",
        "lateSendNeedsManager",
      ] as const) {
        const untouched =
          field === "estimatedMargin"
            ? sameMargin(draft[field], baseline[field])
            : field === "name" || field === "tradingName"
              ? draft[field].trim() === baseline[field].trim()
              : draft[field] === baseline[field];
        if (untouched || !offered.includes(tabFor(field, offered))) {
          Object.assign(draft, { [field]: source[field] });
          Object.assign(baseline, { [field]: source[field] });
        }
      }
      if (!equal(this.draft!, draft) || !equal(this.baseline!, baseline)) {
        this.draft = draft;
        this.baseline = baseline;
        this.scope.commit(baseline);
      }
    }
    this.followDescription();
    if (
      this.isConnected &&
      this.showsTransfers &&
      !this.transfersLoaded &&
      !this.transferLoading &&
      this.api
    )
      void this.loadTransfers(row.id, this.transferGeneration);
  }
  private current(id: string, generation: object) {
    return (
      this.isConnected &&
      this.department?.active &&
      this.departmentId === id &&
      this.generation === generation
    );
  }
  private async loadTransfers(id: string, generation: object) {
    this.transferLoading = true;
    try {
      const settings = await this.api!.background.loadDepartmentTransfers(id);
      if (
        this.isConnected &&
        this.department?.active &&
        this.departmentId === id &&
        this.transferGeneration === generation
      ) {
        const transfers = {
          receivingProfileId: settings.receivingProfileId,
          destinationDepartmentIds: [...settings.destinationDepartmentIds],
        };
        this.draft = { ...this.draft!, transfers };
        this.baseline = {
          ...this.baseline!,
          transfers: copy({ ...this.baseline!, transfers }).transfers,
        };
        this.scope?.commit(this.baseline);
        this.profiles = settings.profiles;
        this.transferFailure = "";
        this.transfersLoaded = true;
      }
    } catch (error) {
      if (
        this.isConnected &&
        this.department?.active &&
        this.departmentId === id &&
        this.transferGeneration === generation
      ) {
        this.transferFailure = isUnreachableReadError(error) ? "unreachable" : "failed";
        this.transfersLoaded = true;
      }
    } finally {
      if (
        this.isConnected &&
        this.department?.active &&
        this.departmentId === id &&
        this.transferGeneration === generation
      ) {
        this.transferLoading = false;
        this.requestUpdate();
      }
    }
  }
  private emit(name: string, detail: object) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  private changed(field: Field, value: unknown) {
    if (!this.department?.active) return;
    this.descriptionFocusDue = false;
    if (field === "zones") this.zoneError = undefined;
    if (field === "receivingProfileId")
      this.draft = {
        ...this.draft!,
        transfers: { ...this.draft!.transfers!, receivingProfileId: (value as string) || null },
      };
    else if (field === "destinationDepartmentIds")
      this.draft = {
        ...this.draft!,
        transfers: { ...this.draft!.transfers!, destinationDepartmentIds: value as string[] },
      };
    else this.draft = { ...this.draft!, [field]: value };
    const refused = { ...this.refused };
    delete refused[field];
    this.refused = refused;
    this.scope?.changed();
    if (saveActionState(this.scope).unchanged) this.failure = "";
  }
  private fieldErrors(receipt: ReceiptEditor | undefined): Partial<Record<Field, string>> {
    const value = this.draft?.operationDescription;
    // A description equal to the saved one is not sent, so it is not judged.
    const description =
      value === undefined || value === this.baseline?.operationDescription
        ? ""
        : value.trim()
          ? (receipt?.descriptionProblem?.(value) ?? "")
          : EMPTY_REQUIRED;
    return {
      ...(this.draft && zone.missingZoneFields(this.draft.zones, this.baseline!.zones)
        ? { zones: t("venue.field_required") }
        : {}),
      ...(this.draft?.name.trim() ? {} : { name: EMPTY_REQUIRED }),
      ...(description ? { operationDescription: description } : {}),
      ...(this.draft?.tradingName.trim() ? {} : { tradingName: EMPTY_REQUIRED }),
      ...(this.draft && marginInput(this.draft.estimatedMargin) === undefined
        ? { estimatedMargin: t("venue.estimated_margin_invalid") }
        : {}),
    };
  }
  private get showsDiningStart() {
    return !!this.model?.takeawayVat && this.offeredTabs.includes("service");
  }
  private fieldRefusal(error: unknown, submitted: DepartmentSettingsInput) {
    const { code, params } = (error ?? {}) as { code?: string; params?: Record<string, unknown> };
    let field: Field | undefined;
    let message = t("venue.field_refused");
    const fields: Field[] = departmentFields
      .filter(
        ({ name, requiresTakeawayVat, requiresDescription }) =>
          !requiresDescription &&
          (!requiresTakeawayVat ||
            (name === "dining" ? this.model?.takeawayVat : this.showsDiningStart)) &&
          (fieldTab[name] !== "transfers" || this.draft?.transfers),
      )
      .map(({ name }) => name);
    if (code === "management.request_invalid" && fields.includes(params?.field as Field))
      field = params!.field as Field;
    if (code === "department.name_taken") {
      if (this.draft?.name.trim() !== submitted.name.trim()) return;
      field = "name";
      message = t("venue.department_name_taken");
    }
    if (
      code === "department_transfer.settings_invalid" &&
      this.draft?.transfers &&
      (params?.field === "receivingProfileId" || params?.field === "destinationDepartmentIds")
    ) {
      field = params.field;
      message = t(
        field === "receivingProfileId"
          ? "venue.transfer_profile_refused"
          : "venue.transfer_destinations_refused",
      );
    }
    if (field) {
      this.refused = { [field]: message };
      this.showFirstInvalid();
    } else this.failure = t("venue.save_error");
  }
  private async save() {
    const id = this.departmentId,
      generation = this.generation;
    if (
      !this.isConnected ||
      this.busy ||
      this.refreshing ||
      !this.department?.active ||
      saveActionState(this.scope).unchanged
    )
      return;
    this.feedback.press();
    this.zoneRows?.clearUndo();
    this.zoneError = undefined;
    this.refused = {};
    this.failure = "";
    if (Object.keys(this.fieldErrors(this.receipt)).length) {
      this.showFirstInvalid();
      return;
    }
    if (!this.api) return;
    const kept = copy(this.draft!);
    kept.name = kept.name.trim();
    kept.tradingName = kept.tradingName.trim();
    if (!this.showsTransfers) delete kept.transfers;
    const { operationDescription, estimatedMargin, zones, ...rest } = kept;
    const changes = zone.zoneChanges(zones, this.baseline!.zones);
    const submitted: DepartmentSettingsInput = sameMargin(
      estimatedMargin,
      this.baseline!.estimatedMargin,
    )
      ? rest
      : { ...rest, estimatedMargin: marginInput(estimatedMargin)! };
    if (changes.length) submitted.zones = changes.map((change) => change.input);
    if (!this.model?.takeawayVat) delete submitted.dining;
    if (!this.showsDiningStart || submitted.dining !== "till_choice")
      delete submitted.diningStartsAs;
    const description =
      operationDescription !== undefined &&
      operationDescription !== this.baseline!.operationDescription
        ? operationDescription
        : undefined;
    for (const field of [
      "noOrderWarnMinutes",
      "quietWarnMinutes",
      "needsClearing",
      "lateSendNeedsManager",
    ] as const)
      if (kept[field] === this.baseline![field]) delete submitted[field];
    if (settingsEqual({ ...kept, transfers: this.baseline!.transfers }, kept))
      delete submitted.transfers;
    const publish = this.publishSaved;
    this.busy = true;
    let written = false;
    try {
      if (changes.length || !settingsEqual(kept, this.baseline!)) {
        try {
          const answer = await this.api.saveDepartmentSettings(id, submitted);
          publish?.(answer);
          if (!this.current(id, generation)) return;
          const committed = {
            ...copy(kept),
            operationDescription: this.baseline!.operationDescription,
          };
          if (!kept.transfers && this.showsTransfers)
            committed.transfers = copy(this.baseline!).transfers;
          if (!this.showsTransfers) delete committed.transfers;
          this.baseline = committed;
          this.model = { ...this.model!, ...answer };
          committed.zones = zone.departmentZones(this.model, id);
          this.draft = { ...this.draft!, zones: committed.zones };
          this.scope?.commit(committed);
          written = true;
        } catch (error) {
          if (!this.current(id, generation)) return;
          this.zoneError = zone.zoneRefusal(changes, error);
          if (this.zoneError) this.showFirstInvalid(new Set([this.zoneErrorTab]));
          else this.fieldRefusal(error, submitted);
          return;
        }
      }
      const receipt = this.receipt;
      if (description !== undefined && receipt?.saveOperationDescription) {
        const refusal = await receipt.saveOperationDescription(description);
        if (!this.current(id, generation)) return;
        if (refusal === undefined) {
          this.baseline = { ...this.baseline!, operationDescription: description };
          this.scope?.commit(this.baseline);
          written = true;
        } else {
          this.refused = { operationDescription: refusal };
          this.showFirstInvalid();
          if (written) this.descriptionFocusDue = true;
        }
      }
      if (written) this.emit("saved", { departmentId: id });
    } finally {
      if (this.current(id, generation)) this.busy = false;
    }
  }
  private async cancel() {
    if (this.pending || !this.scope) return;
    const id = this.departmentId,
      generation = this.generation;
    const proceed = () => {
      if (this.current(id, generation)) {
        this.draft = copy(this.baseline!);
        this.resetFeedback();
        this.emit("cancelled", { departmentId: id });
      }
    };
    if (this.leave) {
      await this.leave.request({ scopes: this.scopes, reason: this.cancelReason, proceed });
    } else proceed();
  }
  private get cancelReason(): LeaveReason {
    return this.periods && this.leave?.isDirty([this.periods]) ? "navigation" : "cancel";
  }
  get hasUnsavedChanges() {
    return !!this.scope?.isDirty() || !!(this.periods && this.leave?.isDirty([this.periods]));
  }
  get receiptHasUnsavedChanges() {
    return !!this.receipt?.hasUnsavedChanges;
  }
  async requestLeave(reason: LeaveReason): Promise<boolean> {
    if (!this.isConnected || this.pending) return false;
    if (!this.scope || !this.leave || !this.leave.isDirty(this.scopes)) return true;
    const id = this.departmentId,
      generation = this.generation;
    const outcome = await this.leave.request({
      scopes: this.scopes,
      reason: reason === "cancel" ? this.cancelReason : reason,
      proceed() {},
    });
    return !!this.current(id, generation) && outcome === "proceeded";
  }
  private counterZones(draft: DepartmentDraft) {
    const counters = this.baseline!.zones.filter((row) => row.orderStart === "counter");
    if (counters.length < 2) return nothing;
    return html`<section aria-label=${t("venue.by_zone")}>
      <h2>${t("venue.by_zone")}</h2>
      ${repeat(
        counters,
        (saved) => saved.id,
        (saved) => {
          const index = this.baseline!.zones.indexOf(saved);
          const row = draft.zones[index]!;
          const error =
            this.zoneError?.index === index && this.zoneErrorTab === "service"
              ? this.zoneError
              : undefined;
          const fields = zone.counterSummary(row, draft);
          return html`<wt-disclosure
            card
            heading=${saved.name}
            .summary=${fields.length ? "" : t("venue.same_as_department")}
            .summaryFields=${fields}
            ?has-error=${!!error}
          >
            <dashboard-service-settings-fields
              .only=${"counter"}
              .value=${row}
              .follows=${draft}
              .errors=${error ? { [error.field]: error.message } : {}}
              ?disabled=${this.pending || row.orderStart !== "counter"}
              @service-settings-change=${(event: CustomEvent<{ value: ServiceSettingsValue }>) => {
                event.stopPropagation();
                const { paidWhen, collectionNumber } = event.detail.value;
                this.changed(
                  "zones",
                  draft.zones.map((item) =>
                    item === row ? { ...row, paidWhen, collectionNumber } : item,
                  ),
                );
              }}
            ></dashboard-service-settings-fields>
          </wt-disclosure>`;
        },
      )}
    </section>`;
  }
  renderFooter(slot?: "footer"): unknown {
    if (!this.department?.active || !this.draft) return nothing;
    if (this.tab === "periods" || this.tab === "floor-plans") return nothing;
    if (this.tab === "receipt") return this.receipt?.renderFooter?.(slot) ?? nothing;
    const state = saveActionState(this.scope);
    const { zones, ...errors } = this.shownErrors;
    const invalidZones = zones
      ? zone.missingZoneFields(this.draft.zones, this.baseline!.zones)
      : Number(!!this.zoneError);
    const count = slot === "footer" ? 0 : Object.keys(errors).length + invalidZones;
    return html`<wt-form-actions
      slot=${slot ?? nothing}
      .showError=${slot !== "footer"}
      .error=${bottomMessage(this.failure, invalidFieldsMessage(count))}
      >${this.zoneRows?.renderUndo()}<wt-button
        slot="cancel"
        variant="secondary"
        data-test="cancel-editor"
        ?disabled=${this.busy || this.refreshing}
        @click=${() => void this.cancel()}
        >${t("venue.cancel")}</wt-button
      ><wt-button
        ${ref(this.saveRef)}
        data-test="save-editor"
        variant=${this.refreshing ? "secondary" : state.variant}
        ?disabled=${this.busy || this.refreshing || state.unchanged || Object.keys(this.feedback.validation(this.fieldErrors(this.receipt))).length > 0}
        @click=${() => void this.save()}
        >${t("venue.save")}</wt-button
      ></wt-form-actions
    >`;
  }
  private warningTiming(field: "noOrderWarnMinutes" | "quietWarnMinutes", disabled: boolean) {
    const quiet = field === "quietWarnMinutes";
    const name = t(quiet ? "venue.quiet_warn" : "venue.no_order_warn");
    const hint = t(quiet ? "venue.quiet_warn_hint" : "venue.no_order_warn_hint");
    const choices = quiet ? QUIET_WARN_MINUTES : NO_ORDER_WARN_MINUTES;
    const after = t("venue.warning_after");
    return html`<div class="warning-setting">
      <div>
        <strong>${name}</strong>
        <p class="hint" aria-hidden="true">${hint}</p>
      </div>
      <div aria-label=${name} role="group">
        <wt-combobox
          name=${field}
          label=${after}
          hint=${hint}
          search="never"
          .value=${String(this.draft![field] ?? "off")}
          .options=${[
            { value: "off", label: t("venue.warning_off") },
            ...choices.map((minutes) => ({
              value: String(minutes),
              label: t("venue.warning_minutes").replace("{n}", String(minutes)),
            })),
          ]}
          .error=${this.shownErrors[field] ?? ""}
          ?disabled=${disabled}
          @wt-change=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            this.changed(field, e.detail.value === "off" ? null : Number(e.detail.value));
          }}
        ></wt-combobox>
      </div>
    </div>`;
  }

  override render() {
    const row = this.department,
      draft = this.draft;
    if (!row || !row.active || !draft) return nothing;
    const errors = this.shownErrors,
      disabled = !row.active;
    const serviceErrors: Partial<Record<keyof ServiceSettingsValue, string>> = {};
    for (const field of SERVICE_FIELDS) if (errors[field]) serviceErrors[field] = errors[field];
    const marked = new Set(
      Object.keys(errors).map((field) => tabFor(field as Field, this.offeredTabs)),
    );
    if (this.zoneError) marked.add(this.zoneErrorTab);
    if (this.receipt?.invalid) marked.add("receipt");
    const offered = this.offeredTabs;
    const counter = diningTab(offered) === "service";
    const serviceFields = html`<dashboard-service-settings-fields
      .value=${{ ...draft }}
      .errors=${serviceErrors}
      .takeawayVat=${!!this.model?.takeawayVat}
      .only=${counter ? undefined : "dining"}
      ?disabled=${disabled}
      @service-settings-change=${(e: CustomEvent<{ value: ServiceSettingsValue }>) => {
        e.stopPropagation();
        for (const field of this.model?.takeawayVat ? SERVICE_FIELDS : POLICY_FIELDS)
          if (this.draft![field] !== e.detail.value[field])
            this.changed(field, e.detail.value[field]);
      }}
    ></dashboard-service-settings-fields>`;
    const tabs: TabItem[] = offered.map((key) => ({
      key,
      label:
        key === "floor-plans"
          ? t("floor_plans.title")
          : key === "periods"
            ? t("period.title")
            : t(`venue.department_tab.${key}`),
      ...(marked.has(key) ? { marked: t("venue.tab_needs_fixing") } : {}),
    }));
    return html`<div class="form wide">
      <wt-tabs
        ?sticky=${this.externalActions}
        label=${t("venue.department")}
        .items=${tabs}
        .value=${this.tab}
        @wt-tab-change=${(e: CustomEvent<{ value: DepartmentTab }>) => {
          if (e.target !== e.currentTarget) return;
          e.stopPropagation();
          this.selectTab(e.detail.value, false);
        }}
      >
        <div
          class="panel"
          slot="details"
          @keydown=${this.submitOnEnter}
          @pointerdown=${() => (this.descriptionFocusDue = false)}
        >
          <wt-input
            name="name"
            label=${t("venue.name")}
            required
            .value=${draft.name}
            error=${errors.name ?? ""}
            ?disabled=${disabled}
            @wt-change=${(e: CustomEvent<{ value: string }>) => {
              e.stopPropagation();
              this.changed("name", e.detail.value);
            }}
          ></wt-input>

          <wt-input
            name="tradingName"
            label=${t("venue.trading_name")}
            required
            .value=${draft.tradingName}
            error=${errors.tradingName ?? ""}
            ?disabled=${disabled}
            @wt-change=${(e: CustomEvent<{ value: string }>) => {
              e.stopPropagation();
              this.changed("tradingName", e.detail.value);
            }}
          ></wt-input>
          <wt-price-input
            name="estimatedMargin"
            label=${t("venue.estimated_margin")}
            help-text=${t("venue.estimated_margin_hint")}
            fixed-unit
            unit="%"
            decimal-locale=${currentLocale()}
            .value=${draft.estimatedMargin}
            error=${errors.estimatedMargin ?? ""}
            ?disabled=${disabled}
            @focusout=${() => this.feedback.leaveNumber("estimatedMargin")}
            @wt-change=${(e: CustomEvent<{ value: string }>) => {
              e.stopPropagation();
              this.feedback.editNumber("estimatedMargin");
              this.changed("estimatedMargin", e.detail.value);
            }}
          ></wt-price-input>
          ${
            draft.operationDescription === undefined
              ? nothing
              : html`<wt-input
                  name="operationDescription"
                  label=${t("venue.operation_description")}
                  hint=${t("venue.operation_description_hint")}
                  required
                  .value=${draft.operationDescription}
                  error=${errors.operationDescription ?? ""}
                  ?disabled=${disabled}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => {
                    e.stopPropagation();
                    this.changed("operationDescription", e.detail.value);
                  }}
                ></wt-input>`
          }
          ${
            disabled
              ? nothing
              : html`<department-zone-rows
                  .model=${this.model}
                  .departmentId=${row.id}
                  .rows=${draft.zones}
                  .attempted=${!!errors.zones}
                  .refusal=${this.zoneError}
                  .disabled=${this.pending}
                  @zones-change=${(e: CustomEvent<{ rows: zone.ZoneDraft[] }>) => {
                    this.changed("zones", e.detail.rows);
                  }}
                ></department-zone-rows>`
          }
          ${!counter && this.model?.takeawayVat ? serviceFields : nothing}
          <section aria-label=${t("venue.courses_and_kitchen")}>
            <h2>${t("venue.courses_and_kitchen")}</h2>
            <div>
              <wt-switch
                name="lateSendNeedsManager"
                label=${t("venue.late_send_needs_manager")}
                .description=${errors.lateSendNeedsManager ? `${errors.lateSendNeedsManager} ${t("venue.late_send_needs_manager_hint")}` : t("venue.late_send_needs_manager_hint")}
                .checked=${draft.lateSendNeedsManager}
                ?disabled=${disabled}
                aria-invalid=${errors.lateSendNeedsManager ? "true" : nothing}
                @wt-change=${(e: CustomEvent<{ checked: boolean }>) => {
                  e.stopPropagation();
                  this.changed("lateSendNeedsManager", e.detail.checked);
                }}
              ></wt-switch>
              <p class="hint" aria-hidden="true">${t("venue.late_send_needs_manager_hint")}</p>
              ${errors.lateSendNeedsManager ? html`<p class="error" data-field-error="lateSendNeedsManager">${errors.lateSendNeedsManager}</p>` : nothing}
            </div>
          </section>
        </div>
        <div class="panel" slot="service" @keydown=${this.submitOnEnter}>
          <section aria-label=${t("venue.department_tab.service")}>
            ${counter ? serviceFields : nothing}
          </section>
          ${this.counterZones(draft)}
        </div>
        <div class="panel" slot="tables" @keydown=${this.submitOnEnter}>
          <section aria-label=${t("venue.floor_warnings")}>
            <h2>${t("venue.floor_warnings")}</h2>
            <p class="hint">
              ${t("venue.floor_warnings_hint")} <a href="/courses">${t("venue.courses_link")}</a>;
              ${t("venue.late_dishes_hint")} <a href="/prep-stations">${t("nav.prep_stations")}</a>.
            </p>
            ${this.warningTiming("noOrderWarnMinutes", disabled)}
            ${this.warningTiming("quietWarnMinutes", disabled)}
          </section>
          <section class="clearing-section" aria-label=${t("venue.after_party_leaves")}>
            <h2>${t("venue.after_party_leaves")}</h2>
            <div class="clearing-setting">
              <wt-switch
                name="needsClearing"
                label=${t("venue.needs_clearing")}
                .description=${errors.needsClearing ? `${errors.needsClearing} ${t("venue.needs_clearing_hint")}` : t("venue.needs_clearing_hint")}
                .checked=${draft.needsClearing}
                ?disabled=${disabled}
                aria-invalid=${errors.needsClearing ? "true" : nothing}
                @wt-change=${(e: CustomEvent<{ checked: boolean }>) => {
                  e.stopPropagation();
                  this.changed("needsClearing", e.detail.checked);
                }}
              ></wt-switch>
              <p class="hint" aria-hidden="true">${t("venue.needs_clearing_hint")}</p>
              ${errors.needsClearing ? html`<p class="error" data-field-error="needsClearing">${errors.needsClearing}</p>` : nothing}
            </div>
          </section>
          ${tablePayments(this.baseline!.zones, draft.zones, this.zoneError, this.pending, (rows) => this.changed("zones", rows))}
        </div>
        ${
          this.api && (this.tab === "periods" || this.periods)
            ? html`<periods-list
                slot="periods"
                .pageReadFailed=${this.pageReadFailed}
                .api=${this.api.openingHours}
                .departmentId=${this.departmentId}
              ></periods-list>`
            : nothing
        }
        ${
          this.api && this.tab === "floor-plans"
            ? html`<dashboard-floor-plans-screen
                slot="floor-plans"
                .pageReadFailed=${this.pageReadFailed}
                .api=${this.api}
                .departmentId=${this.departmentId}
              ></dashboard-floor-plans-screen>`
            : nothing
        }
        ${
          offered.includes("receipt")
            ? html`<div
                class="panel receipt"
                slot="receipt"
                @department-receipt-invalid=${this.receiptInvalid}
                @department-receipt-refused=${this.receiptRefused}
                @department-receipt-description=${this.receiptDescription}
              >
                ${this.receiptEditor}
              </div>`
            : nothing
        }
        ${
          this.showsTransfers
            ? html`<div class="panel" slot="transfers" @keydown=${this.submitOnEnter}>
                <section data-test="transfers-section" aria-label=${t("venue.tab_transfers")}>
                  <h2>${t("venue.tab_transfers")}</h2>
                  ${
                    this.transferFailure
                      ? html`<div data-test="transfers-load-error">
                          ${firstReadNotice(
                            this.transferFailure === "unreachable"
                              ? "unreachable"
                              : { failed: t("venue.transfers_load_error") },
                            readStateCopy(currentLocale()),
                            () => this.loadTransfers(row.id, this.transferGeneration),
                            true,
                          )}
                        </div>`
                      : draft.transfers
                        ? html` <fieldset ?disabled=${disabled}>
                              <legend>${t("venue.transfer_destinations")}</legend>
                              ${this.model!.departments.filter(
                                (d) => d.active && d.id !== row.id,
                              ).map(
                                (d) =>
                                  html`<label class="destination"
                                    ><input
                                      type="checkbox"
                                      name=${`transferDestination-${d.id}`}
                                      .checked=${draft.transfers!.destinationDepartmentIds.includes(d.id)}
                                      @change=${(e: Event) => {
                                        e.stopPropagation();
                                        const checked = (e.target as HTMLInputElement).checked;
                                        this.changed(
                                          "destinationDepartmentIds",
                                          checked
                                            ? [...draft.transfers!.destinationDepartmentIds, d.id]
                                            : draft.transfers!.destinationDepartmentIds.filter(
                                                (id) => id !== d.id,
                                              ),
                                        );
                                      }}
                                    />${d.name}</label
                                  >`,
                              )}${errors.destinationDepartmentIds ? html`<p class="error" data-field-error="destinationDepartmentIds">${errors.destinationDepartmentIds}</p>` : nothing}
                            </fieldset>
                            <wt-combobox
                              name="receivingProfileId"
                              label=${t("venue.receiving_profile")}
                              search="never"
                              .options=${[{ value: "", label: t("venue.none") }, ...this.profiles.map((p) => ({ value: p.id, label: p.name })), ...(draft.transfers.receivingProfileId && !this.profiles.some((p) => p.id === draft.transfers!.receivingProfileId) ? [{ value: draft.transfers.receivingProfileId, fixed: true, label: t("venue.transfer_profile_unavailable") }] : [])]}
                              .value=${draft.transfers.receivingProfileId ?? ""}
                              error=${errors.receivingProfileId ?? ""}
                              ?disabled=${disabled}
                              @wt-change=${(e: CustomEvent<{ value: string }>) => {
                                e.stopPropagation();
                                this.changed("receivingProfileId", e.detail.value);
                              }}
                            ></wt-combobox>`
                        : this.#transferRead.render("transfers-loading")
                  }
                </section>
              </div>`
            : nothing
        }
      </wt-tabs>
      ${this.externalActions ? nothing : this.renderFooter()}
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "department-settings": DepartmentSettings;
  }
}
