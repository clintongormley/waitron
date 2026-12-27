import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { RetryFocus } from "./retry-focus.js";
import { calendarColourName, currentLocale, readFailure } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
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
import "@waitron/ui/src/components/wt-colour-chooser.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { CALENDAR_COLOURS, type CalendarColour } from "../hours-types.js";
import { LAST_ORDER_MINUTES } from "../menu-timetable-rules.js";
import type {
  LastOrderAdjustment,
  LastOrderChoice,
  MenuPeriodInput,
  OpeningHoursModel,
} from "../menu-timetable-types.js";
import { parseTargetKey, targetKey } from "../routing.js";
import type { PeriodFloorPlans } from "../floor-plan-set-types.js";
import {
  firstUnusedCalendarColour,
  NO_COLOUR_USERS,
  rememberedColourChoices,
  type ColourUser,
} from "./calendar-colours.js";
import { menuWarning } from "./period-menu-warning.js";
import { format } from "./hours-view.js";
import { guideHref } from "./help-guide.js";
import { t } from "./strings.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";

type Draft = Omit<MenuPeriodInput, "floorPlanSetId" | "lastOrders"> & {
  lastOrders: readonly LastOrderAdjustment[];
  colour: CalendarColour;
  /** Empty inherits the department's current default. */
  floorPlanSetId: string;
  /** Empty unless the dialog asks for the department. */
  departmentId: string;
};
type Department = { id: string; name: string; colourUsers: readonly ColourUser[] };
type Field = keyof Draft;
const copy = (value: Draft): Draft => ({ ...value, staffMenuIds: [...value.staffMenuIds] });
const sameLastOrders = (a: Draft["lastOrders"], b: Draft["lastOrders"]) =>
  a.length === b.length &&
  a.every((left) =>
    b.some((right) => targetKey(left) === targetKey(right) && left.minutes === right.minutes),
  );
function adjustmentLabel(minutes: number): string {
  if (minutes === 0) return t("period.last_orders_at_end");
  const magnitude = Math.abs(minutes);
  const duration =
    magnitude < 60
      ? format("period.last_orders_minutes", { minutes: String(magnitude) })
      : t(
          magnitude === 60
            ? "period.last_orders_hour"
            : magnitude === 90
              ? "period.last_orders_hour_half"
              : "period.last_orders_two_hours",
        );
  return format(minutes < 0 ? "period.last_orders_before" : "period.last_orders_after", {
    duration,
  });
}
const empty = (users: readonly ColourUser[] = NO_COLOUR_USERS): Draft => ({
  name: "",
  colour: firstUnusedCalendarColour(users),
  menuId: "",
  staffMenuIds: [],
  lastOrders: [],
  floorPlanSetId: "",
  departmentId: "",
});
const fields: Field[] = [
  "departmentId",
  "name",
  "colour",
  "menuId",
  "onlineMenu",
  "staffMenuIds",
  "zoneMenus",
  "floorPlanSetId",
];

@customElement("period-dialog")
export class PeriodDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      wt-modal {
        --wt-dialog-surface: var(--wt-color-bg);
      }
      .form {
        display: grid;
        gap: var(--wt-space-5);
        max-inline-size: var(--wt-form-max-width);
        margin-block-end: var(--wt-space-5);
      }
      .department {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
      .card-fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .group-label {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        text-transform: uppercase;
      }
      wt-help-tooltip[data-help-on] {
        inset-inline-end: calc(var(--wt-help-badge-target) / 2);
      }
      wt-disclosure::part(summary) {
        padding-block-start: var(--wt-space-4);
        font-size: var(--wt-font-size-md);
        text-wrap: pretty;
      }
      .summary-value {
        color: var(--wt-color-text);
      }
      .station-rows {
        container-type: inline-size;
      }
      .station-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) min(
            50%,
            calc(var(--wt-tap-min) * 6 + var(--wt-space-2))
          );
        align-items: center;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        overflow-wrap: anywhere;
      }
      .station-row:first-child {
        padding-block-start: var(--wt-space-5);
      }
      .station-row + .station-row {
        border-block-start: 1px solid var(--wt-color-border);
      }
      .station-row [data-changed]::part(value) {
        font-weight: var(--wt-font-weight-bold);
      }
      .prep-stations {
        display: block;
        margin-block-start: var(--wt-space-2);
        color: var(--wt-color-primary-text);
        text-align: end;
      }
      .after-end {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      @container (max-width: 420px) {
        .station-row {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) page = false;
  @property({ type: Boolean }) busy = false;
  @property() collectionDepartmentId?: string | null;
  private get collectionAvailable() {
    return (
      this.collectionDepartmentId ===
      (this.choosesDepartment ? this.draft.departmentId : this.departmentId)
    );
  }
  @property({ attribute: false }) zoneDepartments: readonly {
    id: string;
    zones: readonly { id: string; name: string }[];
  }[] = [];
  @property() departmentName = "";
  /** The submit button's text; Save when empty. */
  @property() submitLabel = "";
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false })
  period?: OpeningHoursModel["departments"][number]["periods"][number];
  @property({ attribute: false }) menus: OpeningHoursModel["menus"] = [];
  /** The department's other periods; their colours are marked as used. */
  @property({ attribute: false }) colourUsers: readonly ColourUser[] = [];
  @property({ attribute: false }) refusal?: { code: string; params?: Record<string, unknown> };
  @property() departmentId = "";
  /** Given when adding without a fixed department, so the dialog asks for one. */
  @property({ attribute: false }) departments?: readonly Department[];
  /** The departments that offer a Floor plan field, with their sets; absent draws none. */
  @property({ attribute: false }) floorPlans?: PeriodFloorPlans["departments"];
  @property({ attribute: false }) watchLastOrderChoices?: OpeningHoursApi["watchLastOrderChoices"];
  @state() private lastOrderChoices?: readonly LastOrderChoice[];
  @property({ attribute: false }) retryLastOrders?: () => void;
  @state() lastOrderFailure?: { error: unknown };

  constructor() {
    super();
    new RetryFocus(this);
  }

  protected override updated(changed: Map<PropertyKey, unknown>) {
    if (this.page && changed.has("lastOrderFailure"))
      this.dispatchEvent(new Event("last-order-read"));
  }
  @state() private lastOrdersOpen = false;
  private lastOrderRead?: {
    key: string;
    watch: NonNullable<PeriodDialog["watchLastOrderChoices"]>;
    stop?: () => void;
  };
  @state() private draft: Draft = empty();
  private colourPicked = false;
  private readonly feedback = new FormFeedback(this);
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private identity?: object;
  private periodId?: string;
  private baseline?: Draft;
  private generation = {};
  private submittedGeneration?: object;
  private submitted?: Draft;

  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.stopLastOrderRead();
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    this.generation = {};
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (!this.open) {
      this.stopLastOrderRead();
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = undefined;
      this.baseline = undefined;
      this.generation = {};
      return;
    }
    if (!this.identity || this.periodId !== this.period?.id) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = {};
      this.periodId = this.period?.id;
      this.generation = {};
      this.draft = this.period
        ? {
            name: this.period.name,
            colour: this.period.colour,
            menuId: this.period.menuId,
            ...(this.period.zoneMenus ? { zoneMenus: this.period.zoneMenus } : {}),
            onlineMenu: this.period.onlineMenu,
            staffMenuIds: [...this.period.staffMenuIds],
            lastOrders: this.period.lastOrders ?? [],
            floorPlanSetId: this.period.floorPlanSetId ?? "",
            departmentId: "",
          }
        : this.departments?.length === 1
          ? { ...empty(this.departments[0]!.colourUsers), departmentId: this.departments[0]!.id }
          : empty(this.colourUsers);
      this.lastOrdersOpen = this.period === undefined;
      this.colourPicked = false;
      this.baseline = copy(this.input);
      this.feedback.reset();
      this.refusal = undefined;
      this.submitted = undefined;
    }
    const zones = this.zones;
    const keepCurrentZones = (draft: Draft) => {
      const choices = draft.zoneMenus?.filter((choice) =>
        zones.some((zone) => zone.id === choice.zoneId),
      );
      return choices?.length === draft.zoneMenus?.length ? draft : { ...draft, zoneMenus: choices };
    };
    this.draft = keepCurrentZones(this.draft);
    const saved = keepCurrentZones(this.baseline!);
    if (saved !== this.baseline) {
      this.baseline = saved;
      this.scope?.commit(saved);
    }
    if (this.isConnected && !this.scope) {
      const { coordinator, scope } = draftScopeFor(this, {
        id: this.identity,
        parent: this.draftParent,
        current: () => this.input,
        snapshot: copy,
        equal: (a, b) => this.samePeriodFields(a, b) && sameLastOrders(a.lastOrders, b.lastOrders),
        restore: (value) => {
          this.draft = copy(value);
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
    }
    this.syncLastOrderRead();
  }
  private stopLastOrderRead() {
    const read = this.lastOrderRead;
    this.lastOrderRead = undefined;
    read?.stop?.();
    this.lastOrderChoices = undefined;
    this.lastOrderFailure = undefined;
  }
  private syncLastOrderRead() {
    const watch = this.watchLastOrderChoices;
    const departmentId = this.choosesDepartment ? this.draft.departmentId : this.departmentId;
    const { menuId, staffMenuIds, zoneMenus, onlineMenu } = this.input;
    if (!this.isConnected || !this.open || !watch || !departmentId || !menuId) {
      this.stopLastOrderRead();
      return;
    }
    const periodId = this.period?.id;
    const sortedStaffMenus = [...staffMenuIds].sort();
    const key = JSON.stringify([
      departmentId,
      periodId,
      menuId,
      sortedStaffMenus,
      zoneMenus,
      onlineMenu?.menuId,
    ]);
    if (this.lastOrderRead?.key === key && this.lastOrderRead.watch === watch) return;
    this.stopLastOrderRead();
    const read: NonNullable<PeriodDialog["lastOrderRead"]> = { key, watch };
    this.lastOrderRead = read;
    read.stop = watch(
      {
        departmentId,
        periodId,
        menuId,
        staffMenuIds: sortedStaffMenus,
        onlineMenu,
        ...(zoneMenus ? { zoneMenus } : {}),
      },
      (choices) => {
        if (this.lastOrderRead !== read) return;
        this.lastOrderChoices = choices;
        this.lastOrderFailure = undefined;
      },
      (error) => {
        if (this.lastOrderRead !== read) return;
        this.lastOrderChoices = undefined;
        this.lastOrderFailure = { error };
      },
    );
  }
  private samePeriodFields(a: Draft, b: Draft): boolean {
    return (
      a.name === b.name &&
      a.colour === b.colour &&
      a.menuId === b.menuId &&
      (a.zoneMenus?.length ?? 0) === (b.zoneMenus?.length ?? 0) &&
      (a.zoneMenus ?? []).every((choice) =>
        b.zoneMenus?.some(
          (other) => other.zoneId === choice.zoneId && other.menuId === choice.menuId,
        ),
      ) &&
      a.onlineMenu?.menuId === b.onlineMenu?.menuId &&
      a.floorPlanSetId === b.floorPlanSetId &&
      a.departmentId === b.departmentId &&
      a.staffMenuIds.length === b.staffMenuIds.length &&
      a.staffMenuIds.every((id) => b.staffMenuIds.includes(id))
    );
  }
  private get onlyWaitingLastOrders(): boolean {
    const saved = this.baseline;
    const draft = this.input;
    return (
      saved !== undefined &&
      this.lastOrderChoices === undefined &&
      this.samePeriodFields(saved, draft) &&
      !sameLastOrders(saved.lastOrders, draft.lastOrders)
    );
  }
  private get saveState() {
    return saveActionState(this.onlyWaitingLastOrders ? undefined : this.scope);
  }
  private get input(): Draft {
    const { onlineMenu, ...rest } = this.draft;
    const { zoneMenus, menuId } = rest;
    return {
      ...rest,
      ...(this.collectionAvailable ? { onlineMenu } : {}),
      name: this.draft.name.trim(),
      ...(zoneMenus ? { zoneMenus: zoneMenus.filter((choice) => choice.menuId !== menuId) } : {}),
    };
  }
  private get shownColourUsers(): readonly ColourUser[] {
    if (!this.choosesDepartment) return this.colourUsers;
    return (
      this.departments!.find(({ id }) => id === this.draft.departmentId)?.colourUsers ??
      NO_COLOUR_USERS
    );
  }
  private readonly colourChoices = rememberedColourChoices(calendarColourName);
  private readonly usedByLabel = (colour: string, names: string) =>
    format("hours.colour_used_by", { colour, names });
  private get floorPlanSets() {
    const departmentId = this.choosesDepartment ? this.draft.departmentId : this.departmentId;
    const sets = this.floorPlans?.find(({ id }) => id === departmentId)?.sets ?? [];
    const fallback = sets.find(({ isDefault }) => isDefault);
    if (!fallback) return undefined;
    return { fallback, sets };
  }
  private get choosesDepartment() {
    return !this.period && this.departments !== undefined;
  }
  private get ownErrors(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    if (
      this.choosesDepartment &&
      !this.departments!.some(({ id }) => id === this.input.departmentId)
    )
      errors.departmentId = t("period.department_required");
    if (!this.input.name) errors.name = t("menu.name_required");
    if (!this.input.menuId) errors.menuId = t("menu.menu_required");
    if (!CALENDAR_COLOURS.includes(this.input.colour)) errors.colour = t("hours.colour_required");
    return errors;
  }
  private refusalField(): Field | undefined {
    const refusal = this.refusal;
    if (!refusal) return undefined;
    if (refusal.code === "menu_period.name_taken") return "name";
    if (
      refusal.code === "department.not_found" &&
      refusal.params?.departmentId === (this.submitted ?? this.input).departmentId
    )
      return "departmentId";
    const field = refusal.params?.field;
    if (
      (refusal.code === "menu_period.invalid" ||
        refusal.code === "menu_timetable.invalid" ||
        refusal.code === "management.request_invalid") &&
      fields.includes(field as Field) &&
      (field !== "floorPlanSetId" || this.floorPlanSets !== undefined)
    )
      return field as Field;
    if (refusal.code === "menu.not_found") {
      const id = refusal.params?.menuId;
      const submitted = this.submitted ?? this.input;
      if (id === submitted.menuId) return "menuId";
      if (submitted.onlineMenu?.menuId === id && id) return "onlineMenu";
      if (submitted.zoneMenus?.some((choice) => choice.menuId === id)) return "zoneMenus";
      if (submitted.staffMenuIds.includes(id as string)) return "staffMenuIds";
    }
    return undefined;
  }
  private error(field: Field): string {
    if (this.refusalField() === field) {
      if (this.refusal?.code === "menu_period.name_taken") return t("menu.name_taken");
      if (this.refusal?.code === "menu.not_found") return t("opening.active_menus_required");
      if (this.refusal?.code === "department.not_found") return t("menu.department_gone");
      if (field === "floorPlanSetId") return t("floor_plans.set_gone");
      return t("menu.field_refused");
    }
    return this.feedback.attempted ? (this.ownErrors[field] ?? "") : "";
  }
  private changed(field: Field, value: Draft[Field]) {
    this.draft = { ...this.draft, [field]: value };
    if (field === "menuId")
      this.draft = {
        ...this.draft,
        staffMenuIds: this.draft.staffMenuIds.filter((id) => id !== value),
      };
    if (field === "colour") this.colourPicked = true;
    if (field === "departmentId")
      this.draft = {
        ...this.draft,
        floorPlanSetId: "",
        zoneMenus: undefined,
        onlineMenu: undefined,
      };
    if (field === "departmentId" && !this.colourPicked)
      this.draft = { ...this.draft, colour: firstUnusedCalendarColour(this.shownColourUsers) };
    if (
      field === "departmentId" ||
      field === "menuId" ||
      field === "zoneMenus" ||
      field === "staffMenuIds" ||
      field === "onlineMenu"
    )
      this.syncLastOrderRead();
    if (this.refusalField() === field) this.refusal = undefined;
    this.scope?.changed();
  }
  private save() {
    if (!this.open || !this.isConnected || this.busy || this.saveState.unchanged) return;
    this.feedback.press();
    this.refusal = undefined;
    if (Object.keys(this.ownErrors).length) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.submittedGeneration = this.generation;
    this.submitted = copy(this.input);
    const { departmentId, floorPlanSetId, lastOrders, ...input } = this.submitted;
    const savedLastOrders = this.baseline!.lastOrders;
    const shown =
      !sameLastOrders(lastOrders, savedLastOrders) &&
      this.lastOrderChoices &&
      new Set(this.lastOrderChoices.map(targetKey));
    const selected = shown
      ? [
          ...lastOrders.filter((entry) => shown.has(targetKey(entry))),
          ...savedLastOrders.filter((entry) => !shown.has(targetKey(entry))),
        ]
      : undefined;
    this.dispatchEvent(
      new CustomEvent("period-save", {
        detail: {
          periodId: this.period?.id ?? null,
          input: {
            ...input,
            ...(selected === undefined ? {} : { lastOrders: selected }),
            ...(this.floorPlanSets ? { floorPlanSetId: floorPlanSetId || null } : {}),
          },
          ...(this.choosesDepartment ? { departmentId } : {}),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  commitSubmitted(input: MenuPeriodInput): boolean {
    if (!this.open || !this.isConnected || this.submittedGeneration !== this.generation)
      return false;
    const lastOrders = input.lastOrders ?? this.baseline!.lastOrders;
    // Close Add with a clean draft after the POST, even when it could not send the times.
    if (
      !this.period ||
      (input.lastOrders !== undefined &&
        sameLastOrders(this.draft.lastOrders, this.submitted!.lastOrders))
    )
      this.draft = { ...this.draft, lastOrders };
    const submitted: Draft = {
      ...input,
      lastOrders,
      colour: input.colour ?? this.submitted!.colour,
      floorPlanSetId:
        input.floorPlanSetId === undefined
          ? this.submitted!.floorPlanSetId
          : (input.floorPlanSetId ?? ""),
      departmentId: this.submitted!.departmentId,
    };
    this.baseline = copy(submitted);
    this.scope?.commit(submitted);
    return !this.scope?.isDirty();
  }
  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (!this.scope || !this.leave) return true;
    const generation = this.generation;
    const outcome = await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} });
    return this.isConnected && generation === this.generation && outcome === "proceeded";
  };
  async requestClose(): Promise<boolean> {
    if (!this.page) {
      return this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    }
    if (!(await this.beforeClose("navigation"))) return false;
    this.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
    return true;
  }
  private menuOptions(exclude?: string) {
    return this.menus
      .filter((menu) => menu.active && menu.id !== exclude)
      .map((menu) => ({ value: menu.id, label: menu.name }));
  }
  private get zones() {
    const departmentId = this.choosesDepartment ? this.draft.departmentId : this.departmentId;
    return this.zoneDepartments.find((dept) => dept.id === departmentId)?.zones ?? [];
  }
  private zoneError(menuId?: string) {
    if (this.refusal?.code === "menu.not_found" && this.refusal.params?.menuId !== menuId)
      return "";
    return this.error("zoneMenus");
  }
  private zoneFields(current: () => boolean) {
    const zones = this.zones;
    if (!zones.length) return nothing;
    const { menuId, staffMenuIds, zoneMenus = [] } = this.input;
    const fallback = this.menus.find((menu) => menu.id === menuId)?.name;
    const options = [
      {
        value: "",
        label: fallback ? format("inherit.value", { value: fallback }) : t("inherit.choice"),
        valueLabel: fallback,
        inherited: true as const,
      },
      ...this.menuOptions(menuId).filter((option) => !staffMenuIds.includes(option.value)),
    ];
    return html`<div class="card-fields" role="group" aria-label=${t("period.zone_menus")}>
      <strong>${t("period.zone_menus")}</strong> ${zones.map(
        ({ id: zoneId, name }) =>
          html`<wt-combobox
            name=${"zone-" + zoneId}
            label=${name}
            inherited-suffix=${t("period.inherited")}
            .options=${options}
            .error=${this.zoneError(zoneMenus.find((choice) => choice.zoneId === zoneId)?.menuId)}
            .value=${zoneMenus.find((choice) => choice.zoneId === zoneId)?.menuId ?? ""}
            ?disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (!current()) return;
              const choices = (this.draft.zoneMenus ?? []).filter(
                (choice) => choice.zoneId !== zoneId,
              );
              if (event.detail.value) choices.push({ zoneId, menuId: event.detail.value });
              this.changed("zoneMenus", choices);
            }}
          ></wt-combobox>`,
      )}
    </div>`;
  }
  private floorPlanField(current: () => boolean) {
    const sets = this.floorPlanSets;
    if (!sets) return nothing;
    return html`<wt-combobox
      name="floorPlanSetId"
      label=${t("period.floor_plan")}
      search="never"
      inherited-suffix=${t("period.inherited")}
      .value=${this.draft.floorPlanSetId}
      .options=${[
        {
          value: "",
          label: format("inherit.value", { value: sets.fallback.name }),
          valueLabel: sets.fallback.name,
          inherited: true as const,
        },
        ...sets.sets.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      .error=${this.error("floorPlanSetId")}
      ?disabled=${this.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (current()) this.changed("floorPlanSetId", event.detail.value);
      }}
    ></wt-combobox>`;
  }
  private lastOrdersSummary(rows: readonly { label: string; minutes: number }[]) {
    const first = rows[0];
    if (!first) return nothing;
    if (rows.every(({ minutes }) => minutes === first.minutes)) {
      return html`<span slot="summary"
        >${
          first.minutes === 0
            ? t("period.last_orders_summary_zero")
            : format("period.last_orders_summary_uniform", {
                offset: adjustmentLabel(first.minutes),
              })
        }</span
      >`;
    }
    return html`<span slot="summary"
      >${rows.map(({ label, minutes }, index) => {
        const offset =
          minutes === 0 ? t("period.last_orders_summary_end") : adjustmentLabel(minutes);
        const words = format(
          index ? "period.last_orders_summary_next" : "period.last_orders_summary_first",
          { offset },
        );
        return html`${index ? " · " : nothing}<span>${label}:</span>
          <span class="summary-value">${words}</span>`;
      })}</span
    >`;
  }
  private lastOrdersSection(current: () => boolean) {
    if (!this.draft.menuId || this.lastOrderChoices?.length === 0) return nothing;
    const choices = this.lastOrderChoices?.length ? this.lastOrderChoices : [];
    const rows = choices.map((choice) => {
      const key = targetKey(choice);
      return {
        choice,
        key,
        label: choice.name ?? t("prep.no_preparation"),
        minutes: this.draft.lastOrders.find((entry) => targetKey(entry) === key)?.minutes ?? 0,
        saved: this.baseline?.lastOrders.find((entry) => targetKey(entry) === key)?.minutes ?? 0,
      };
    });
    const options = LAST_ORDER_MINUTES.map((minutes) => ({
      value: String(minutes),
      label: adjustmentLabel(minutes),
    }));
    const failure =
      !this.page &&
      this.lastOrderFailure &&
      readFailure(this.lastOrderFailure.error, t("period.last_orders_read_failed"), "");
    return html`<wt-disclosure
      card
      heading=${t("period.last_orders")}
      .open=${this.lastOrdersOpen}
      .hasError=${!!this.lastOrderFailure}
      @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        this.lastOrdersOpen = event.detail.open;
      }}
    >
      ${this.lastOrdersSummary(rows)}
      <wt-help-tooltip
        slot="help"
        mode="help-mode"
        aria-label=${t("period.last_orders_help_label")}
        guide-href=${guideHref("periods")}
        guide-label=${t("period.guide")}
        >${t("period.last_orders_help")}</wt-help-tooltip
      >
      ${
        this.draft.name.trim()
          ? html`<p class="after-end">
              ${format("period.last_orders_after_end", { period: this.draft.name.trim() })}
            </p>`
          : nothing
      }
      ${
        failure
          ? firstReadNotice(
              failure.unreachable ? "unreachable" : { failed: failure.message },
              readStateCopy(currentLocale()),
              this.retryLastOrders,
              true,
            )
          : nothing
      }
      <div class="station-rows">
        ${repeat(
          rows,
          ({ key }) => key,
          ({ choice, key, label, minutes, saved }) => {
            const field = choice.kind === "station" ? choice.stationId : "noPreparation";
            return html`<div class="station-row">
              <span aria-hidden="true">${label}</span>
              <wt-combobox
                name=${`lastOrders.${field}`}
                label=${label}
                hide-label
                search="never"
                preserve-order
                .options=${options}
                .value=${String(minutes)}
                ?data-changed=${minutes !== saved}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  if (!current() || !this.lastOrderChoices?.includes(choice)) return;
                  const changed = Number(event.detail.value);
                  if (!LAST_ORDER_MINUTES.includes(changed)) return;
                  const lastOrders = this.draft.lastOrders.filter(
                    (entry) => targetKey(entry) !== key,
                  );
                  if (changed !== 0) lastOrders.push({ ...parseTargetKey(key)!, minutes: changed });
                  this.draft = { ...this.draft, lastOrders };
                  this.scope?.changed();
                }}
              ></wt-combobox>
            </div>`;
          },
        )}
      </div>
      ${
        rows.length
          ? html`<a class="prep-stations" href="/prep-stations/view/routing"
              >${t("nav.prep_stations")}</a
            >`
          : nothing
      }
    </wt-disclosure>`;
  }
  override render(): unknown {
    if (!this.open) return nothing;
    const s = this.saveState;
    const bottom =
      this.refusal && this.refusalField() === undefined
        ? this.refusal.code === "menu_period.not_found"
          ? t("menu.period_gone")
          : this.refusal.code === "department.not_found"
            ? t("menu.department_gone")
            : t("menu.save_error")
        : "";
    const loneDepartment =
      this.choosesDepartment && this.departments?.length === 1 ? this.departments[0] : undefined;
    const pickDepartment =
      this.choosesDepartment &&
      (loneDepartment?.id !== this.draft.departmentId || this.refusalField() === "departmentId");
    const departmentName = this.departmentName || loneDepartment?.name;
    const generation = this.generation;
    const current = () =>
      generation === this.generation && this.isConnected && this.open && !this.busy;
    const departmentField = pickDepartment
      ? html`<wt-combobox
          name="departmentId"
          label=${t("menu.department")}
          required
          .value=${this.draft.departmentId}
          .options=${this.departments!.map((department) => ({ value: department.id, label: department.name }))}
          .error=${this.error("departmentId")}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (current()) this.changed("departmentId", event.detail.value);
          }}
        ></wt-combobox>`
      : nothing;
    const nameAndColour = html`
      <wt-colour-chooser
        name="colour"
        label=${t("hours.colour")}
        required
        .value=${this.draft.colour}
        .choices=${this.colourChoices(this.shownColourUsers)}
        .usedByLabel=${this.usedByLabel}
        .error=${this.error("colour")}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (current()) this.changed("colour", event.detail.value);
        }}
      ></wt-colour-chooser>
      <wt-input
        name="name"
        label=${t("menu.period_name")}
        required
        .value=${this.draft.name}
        .error=${this.error("name")}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (current()) this.changed("name", event.detail.value);
        }}
      ></wt-input>
    `;
    const menuFields = html`
      <div class="card-fields">
        <wt-combobox
          name="menuId"
          label=${t("period.customer_menu")}
          required
          .value=${this.draft.menuId}
          .options=${this.menuOptions()}
          .error=${this.error("menuId")}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (current()) this.changed("menuId", event.detail.value);
          }}
        ></wt-combobox>
        ${menuWarning(this.menus, this.draft.menuId)}
        ${
          this.collectionAvailable
            ? html`<wt-combobox
                name="onlineMenu"
                label=${t("period.online_menu")}
                .value=${this.draft.onlineMenu?.menuId ?? (this.draft.onlineMenu ? "off" : "customer")}
                .options=${[
                  { value: "customer", label: t("period.online_customer"), fixed: true },
                  ...this.menuOptions(),
                  { value: "off", label: t("period.online_off"), fixed: true },
                ]}
                .error=${this.error("onlineMenu")}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  const { value } = event.detail;
                  if (current())
                    this.changed(
                      "onlineMenu",
                      value === "customer" ? null : { menuId: value === "off" ? null : value },
                    );
                }}
              ></wt-combobox>`
            : nothing
        }
        ${menuWarning(this.menus, this.collectionAvailable ? this.draft.onlineMenu?.menuId : null)}
        <wt-combobox
          name="staffMenuIds"
          label=${t("opening.staff_menus")}
          multiple
          placeholder=${t("period.staff_menus_hint")}
          .values=${this.draft.staffMenuIds}
          .options=${this.menuOptions(this.draft.menuId).filter((option) => !this.input.zoneMenus?.some((choice) => choice.menuId === option.value))}
          .error=${this.error("staffMenuIds")}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            if (current()) this.changed("staffMenuIds", [...event.detail.values]);
          }}
        ></wt-combobox>
        ${this.zoneFields(current)}
      </div>
    `;
    const form = html`
      <div class="form">
        ${!pickDepartment && departmentName ? html`<p class="department">${departmentName}</p>` : nothing}
        <wt-card raised>
          <div class="card-fields">
            ${departmentField} ${nameAndColour} ${this.floorPlanField(current)}
          </div>
        </wt-card>
        <section aria-labelledby="menus-heading">
          <h2 class="group-label" id="menus-heading">${t("period.menus")}</h2>
          <wt-card raised>${menuFields}</wt-card>
        </section>
        ${this.lastOrdersSection(current)}
      </div>
      <wt-form-actions slot=${this.page ? nothing : "footer"} .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => {
            if (current()) void this.requestClose();
          }}
          >${t("menu.cancel")}</wt-button
        >

        <wt-button
          data-test="save-period"
          variant=${s.variant}
          ?disabled=${s.unchanged || this.busy || (this.feedback.attempted && Object.keys(this.ownErrors).length > 0)}
          ?loading=${this.busy}
          @click=${() => {
            if (current()) this.save();
          }}
          >${this.submitLabel || t("menu.save")}</wt-button
        >
      </wt-form-actions>
    `;
    if (this.page)
      return keyed(
        generation,
        html`<div
          @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-period]"))}
        >
          ${form}
        </div>`,
      );
    return keyed(
      generation,
      html`<wt-modal
        open
        size="standard"
        heading=${this.period?.name ?? t("period.add")}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (!current()) return;
          this.open = false;
          this.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (current())
            submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-period]"));
        }}
      >
        ${form}
      </wt-modal>`,
    );
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "period-dialog": PeriodDialog;
  }
}
