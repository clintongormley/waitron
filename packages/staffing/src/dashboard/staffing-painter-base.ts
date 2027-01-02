import "@waitron/ui/src/components/wt-help-tooltip.js";
import { format } from "@waitron/venue-service/dashboard/hours-view";
import "@waitron/ui/src/components/wt-card.js";
import { compareNamedLabels } from "@waitron/shared";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import {
  QueryController,
  codeOf,
  panelReadFailure,
  readFailure,
  currentLocale,
  type CalendarViewHost,
  type DashboardCalendarPainter,
  t as tKit,
} from "@waitron/dashboard-kit";
import {
  submitOnEnter,
  draftScopeFor,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { staffingActions, serviceTimes, staffingDay } from "./staffing-day.js";
import {
  guideHref,
  isDeleteKey,
  watchPainterPhone,
  paintPopupStyles,
  addHoursStyles,
} from "@waitron/venue-service/painter";
import { RetryFocus, painterViewSwitch } from "@waitron/venue-service/dashboard/painter-parts";
import { areaKey, roleWorksIn, type AreaRef, type StaffingBlock } from "../slots.js";
import type { StaffRole, StaffingGuideRange } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import { areaPicker, columnErrorsKeeper, guidesKeeper, staffRoleDialog } from "./painter-parts.js";
import { t, tf } from "./strings.js";
import { shiftWorkStyles } from "./shift-work-fields.js";
import { blockFields } from "./staffing-block-dialog.js";
import type { StaffingColumn } from "./staffing-grid.js";
import {
  initialHours,
  addBlock,
  copyBlocks,
  sameBlock,
  moveBlock,
  deleteBlock,
  changeBlock,
} from "../block-model.js";
import type { LeaveReason } from "@waitron/ui";
type BlockDraft = StaffingBlock & { area: string };

interface Refused {
  message: string;
  area?: string;
  column?: string;
  reason?: string;
  index?: number;
}

const sortedRoles = (roles: readonly StaffRole[]) =>
  [...roles].sort((a, b) => compareNamedLabels(a, b, currentLocale()));

export abstract class StaffingPainterBase<
  R extends {
    guides: Record<string, Record<string, StaffingGuideRange[]>>;
    cutover: string;
    areas: { area: AreaRef; name: string }[];
  },
  D extends Map<string, Map<string, StaffingBlock[] | null>>,
  E,
> extends LitElement {
  static readonly loadingStyles = [
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    paintPopupStyles,
    addHoursStyles,
    shiftWorkStyles,
    css`
      .block-fields {
        display: grid;
        gap: var(--wt-space-2);
      }
      @media (height < 480px) and (width >= 640px) {
        .block-fields {
          grid-template-columns: auto minmax(0, 1fr);
          align-items: end;
        }
        .block-fields > :not(wt-number-stepper, .times-pair) {
          grid-column: 1 / -1;
        }
        .block-fields .times-pair {
          margin: 0;
        }
      }
    `,
  ];

  constructor() {
    super();
    new RetryFocus(this, async () =>
      this.renderRoot.querySelector("painter-frame")?.shadowRoot?.querySelector("h2"),
    );
  }
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;

  @property({ attribute: false }) api!: StaffingApi;
  /** The address's area key; the picker starts there and never writes it back. */
  @property() area = "";
  /** The month, YYYY-MM, kept when closing. */
  @property() month = "";
  @property() date = "";
  @property({ type: Boolean }) readOnly = false;
  /** Moves to another editor or back to the view underneath. */
  @property({ attribute: false }) open!: CalendarViewHost["open"];

  @property({ attribute: false }) missing?: () => void;

  protected staffingHelp(area: AreaRef) {
    const key = this.phone.matches
      ? area.kind === "station"
        ? "staffing.painter.guide_orders"
        : "staffing.painter.guide_phone"
      : area.kind === "department"
        ? "staffing.painter.guide_department"
        : "staffing.painter.guide_station";
    return html`<wt-help-tooltip
      mode="help-mode"
      aria-label=${t("staffing.view.tab")}
      guide-href=${guideHref("staffing")}
      guide-label=${format("painter.guide")}
    >
      ${t(key)}
      ${!this.phone.matches && matchMedia("(pointer: coarse)").matches ? t("staffing.painter.guide_hold") : nothing}
    </wt-help-tooltip>`;
  }

  @property({ attribute: false }) painters: readonly DashboardCalendarPainter[] = [];

  protected viewSwitch(kind: "season" | "special-day", id: string, area?: AreaRef) {
    const params = {
      [kind]: id,
      ...(this.date ? { date: this.date } : {}),
      ...(area?.kind === "department" ? { department: area.id } : {}),
    };
    return painterViewSwitch(
      [
        {
          id: "hours",
          label: format("opening.title"),
          open: () => this.open(kind, params, { replace: true }),
        },
        { id: "staffing", label: t("staffing.view.tab") },
        ...this.painters
          .filter((p) => p.id !== "staffing")
          .map((p) => ({
            id: p.id,
            label: tKit(p.labelKey),
            open: () => this.open(p.id, params, { replace: true }),
          })),
      ],
      "staffing",
      this.saving,
    );
  }

  protected closePainter() {
    this.open("staffing", this.addressParams(), { replace: true });
  }

  @state() protected read?: R;
  @state() private loadError?: () => ReturnType<typeof readFailure>;
  @state() protected draft: D = new Map() as D;
  @state() protected shown = "";
  @state() protected chosen?: string;
  @state() protected headcount = 1;
  @state() protected staffRoles: StaffRole[] = [];
  @state() private rolesError?: ReturnType<typeof readFailure>;
  @state() protected saving = false;
  @state() protected refused?: Refused;
  /** Edits a re-read dropped because their area is gone. */
  @state() protected notice = "";
  @state() protected dialogOpen = false;
  protected baseline: D = new Map() as D;
  protected readFor?: string;
  /** Replaced whenever a save's answer would land on an item it no longer belongs to. */
  protected generation = {};
  /** Replaced by every read, so only the latest one's answer is taken. */
  protected latestRead = {};
  protected scope?: DraftScope<D>;
  protected coordinator?: LeaveCoordinator;
  protected watchingRoles = false;
  protected readonly guides = guidesKeeper();
  protected readonly columnErrors = columnErrorsKeeper();

  protected abstract get identity(): string;
  protected abstract readData(id: string): Promise<R>;
  protected abstract saveData(id: string, edits: E[]): Promise<void>;
  protected abstract seed(read: R): D;
  protected abstract copyDraft(draft: D): D;
  protected abstract sameDraft(a: D, b: D): boolean;
  protected abstract take(fresh: D, previous: R | undefined): void;
  protected abstract edits(read: R): E[];
  protected abstract savedBaseline(edits: E[]): D;
  protected abstract refuse(error: unknown, edits: E[], read: R): void;

  readonly #roles = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.rolesError = readFailure(error, t("staffing.painter.roles_error"));
    },
  );

  override connectedCallback(): void {
    super.connectedCallback();
    this.watchingRoles = false;
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.closeBlock();
    this.#stopFirstRead?.();
    this.scope?.dispose();
    this.scope = undefined;
    this.coordinator = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(): void {
    if (!this.phone.matches || this.readOnly || this.saving || this.identity !== this.readFor)
      this.actions.chooser.close(false);
    if (this.identity && this.identity !== this.readFor) void this.load();
    if (this.block) {
      const { original, draft, column, index } = this.block;
      if (
        this.readOnly ||
        !this.draft.get(original.area)?.has(column.key) ||
        !this.draft.get(draft.area)?.has(column.key) ||
        (index !== undefined && !sameBlock(this.blocks(original.area, column)[index], original))
      )
        this.closeBlock();
    }
    if (this.api && !this.watchingRoles) {
      this.watchingRoles = true;
      void this.#loadRoles();
    }
    if (this.isConnected && !this.scope) {
      const { scope, coordinator } = draftScopeFor(this, {
        id: {},
        current: () => this.draft,
        snapshot: (value) => this.copyDraft(value),
        equal: (a, b) => this.sameDraft(a, b),
        restore: (value) => {
          this.draft = this.copyDraft(value);
          this.notice = "";
          this.refused = undefined;
        },
      });
      this.scope = scope;
      this.coordinator = coordinator;
      scope.commit(this.copyDraft(this.baseline));
      if (!this.sameDraft(this.draft, this.baseline)) scope.changed();
    }
  }

  #loadRoles() {
    return this.api
      .watchStaffRoles(
        this.#roles,
        (staffRoles) => {
          this.staffRoles = sortedRoles(staffRoles);
          this.rolesError = undefined;
        },
        "painter-staff-roles",
      )
      .catch(() => {
        // The controller's error callback has already said why.
      });
  }

  private load() {
    const id = this.identity;
    const token = (this.latestRead = {});
    this.#stopFirstRead?.();
    this.firstRead = "quiet";
    if (this.readFor !== id) {
      this.#stopFirstRead = watchFirstRead((stage) => (this.firstRead = stage));
      this.closeBlock();
      this.generation = {};
      this.readFor = id;
      this.read = undefined;
      this.loadError = undefined;
      this.refused = undefined;
      this.notice = "";
      this.saving = false;
      this.draft = new Map() as D;
      this.commitBaseline(new Map() as D);
    }
    return this.readData(id).then(
      (read) => {
        if (token !== this.latestRead) return;
        this.#stopFirstRead?.();
        const previous = this.read;
        this.read = read;
        this.loadError = undefined;
        this.take(this.seed(read), previous);
      },
      (error: unknown) => {
        if (token !== this.latestRead) return;
        this.#stopFirstRead?.();
        const code = codeOf(error);
        if (
          this.isConnected &&
          !this.read &&
          this.missing &&
          (code === "season.not_found" || code === "special_day.not_found")
        )
          return this.missing();
        this.loadError = () =>
          readFailure(
            error,
            t(
              this.read && !this.dialogOpen
                ? "staffing.painter.refresh_error"
                : "staffing.painter.load_error",
            ),
          );
      },
    );
  }

  private get failedRead() {
    const failure = panelReadFailure(this.loadError?.(), this.rolesError);
    return (
      failure && {
        ...failure,
        saved: !!(this.read && this.loadError),
        source:
          failure === this.rolesError ? "roles-error" : this.read ? "refresh-error" : "load-error",
        retry: () =>
          Promise.all([this.loadError && this.load(), this.rolesError && this.#loadRoles()]),
      }
    );
  }

  protected failurePanel() {
    const failure = this.failedRead;
    if (!failure || this.dialogOpen) return nothing;
    return html`<div slot="row" class="read-error" data-test=${failure.source}>
      ${firstReadNotice(
        failure.unreachable ? "unreachable" : { failed: failure.message },
        {
          ...readStateCopy(currentLocale()),
          ...(failure.saved ? { connectionDetail: t("staffing.painter.saved") } : {}),
        },
        failure.retry,
        true,
      )}
    </div>`;
  }

  protected loadingFeedback() {
    if (this.loadError) return nothing;
    return this.firstRead === "quiet"
      ? nothing
      : html`<div slot="row" class="first-content-read" data-test="loading">
          ${listReadShapes()} ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
        </div>`;
  }

  protected commitBaseline(baseline: D): void {
    this.baseline = baseline;
    this.scope?.commit(this.copyDraft(baseline));
    if (!this.sameDraft(this.draft, baseline)) this.scope?.changed();
  }

  protected areaShown(read: R): string {
    const keys = read.areas.map(({ area }) => areaKey(area));
    return [this.shown, this.area].find((key) => keys.includes(key)) ?? keys[0] ?? "";
  }

  protected addressParams(): Record<string, string> {
    return this.area ? { month: this.month, area: this.area } : { month: this.month };
  }

  protected pick(value: string): void {
    if (!this.read!.areas.some(({ area }) => areaKey(area) === value)) return;
    this.notice = "";
    this.shown = value;
  }

  protected async save(): Promise<void> {
    if (this.saving || saveActionState(this.scope).unchanged) return;
    const read = this.read!;
    const edits = this.edits(read);
    const generation = this.generation;
    this.saving = true;
    this.notice = "";
    this.refused = undefined;
    try {
      await this.saveData(this.identity, edits);
    } catch (error) {
      if (generation === this.generation) {
        this.saving = false;
        this.refuse(error, edits, read);
        await this.focusRefusal();
      }
      return;
    }
    if (generation !== this.generation) return;
    this.saving = false;
    this.commitBaseline(this.savedBaseline(edits));
    void this.load();
  }

  protected rolesIn(area: AreaRef | undefined): StaffRole[] {
    return area === undefined
      ? []
      : this.staffRoles.filter((role) => roleWorksIn(role.worksIn, area));
  }

  protected chosenRole(roles: readonly StaffRole[]): string | undefined {
    return roles.some(({ id }) => id === this.chosen) ? this.chosen : roles[0]?.id;
  }

  @state() private block?: {
    column: StaffingColumn;
    index: number | undefined;
    original: BlockDraft;
    draft: BlockDraft;
    leave: ReturnType<typeof draftScopeFor<BlockDraft>>;
  };

  protected inherited?(area: string, key: string): StaffingBlock[];

  protected readonly phone = watchPainterPhone(this, true);
  @state() protected selectedDay?: string;

  protected abstract columns(read: R): readonly StaffingColumn[];
  private readonly actions = staffingActions(
    this,
    () => this.columns(this.read!),
    () => this.draft.get(this.areaShown(this.read!))!,
    (key, blocks, source) => {
      this.selectedDay = source;
      const area = this.areaShown(this.read!);
      const next = this.copyDraft(this.draft);
      next.get(area)!.set(key, blocks);
      this.notice = "";
      if (this.refused?.area === area && this.refused.column === key) this.refused = undefined;
      this.draft = next;
      this.scope?.changed();
    },
    true,
  );

  private rowIndices: number[] = [];
  private async focusRefusal() {
    if (!this.refused?.column) return;
    this.selectedDay = this.refused.column;
    await this.focusBlock(this.selectedDay, this.refused.index ?? -1);
  }

  private async focusBlock(key: string, index: number) {
    await this.updateComplete;
    const list = this.renderRoot.querySelector("painter-day-list");
    if (!list) return this.renderRoot.querySelector("staffing-grid")?.focusAfter(key, index);
    await list.updateComplete;
    (
      list.shadowRoot!.querySelectorAll("button")[this.rowIndices.indexOf(index)] ??
      this.renderRoot.querySelector<HTMLElement>("[data-test=add-staffing]")
    )?.focus();
  }

  protected phoneDays(
    read: R,
    shown: string,
    chosen: string | undefined,
    columns: readonly StaffingColumn[],
    hours: ReturnType<typeof this.guides>,
    label: (column: StaffingColumn, index: number) => string,
    heading: ReturnType<typeof html>,
    startChanges?: ReturnType<typeof html> | typeof nothing,
    invalid?: (key: string, block: StaffingBlock) => boolean,
  ) {
    const editable = !this.readOnly && !this.saving;
    const days = columns.map((column, i) => {
      const blocks = this.blocks(shown, column);
      const day = staffingDay(
        column,
        label(column, i),
        blocks,
        column.cutover ?? read.cutover,
        this.staffRoles,
        editable ? (index) => this.editBlock(column, index) : undefined,
      );
      if (this.draft.get(shown)!.get(column.key) === null) {
        if (!blocks.length) {
          day.rows[0]!.name = t("staffing.grid.follows_season");
          day.name = [day.title, day.rows[0]!.name].join(", ");
        }
        for (const row of day.rows) row.inherited = true;
      }
      day.indices.forEach((index, row) => {
        if (invalid?.(column.key, blocks[index]!)) day.invalid = day.rows[row]!.invalid = true;
      });
      if (this.refused?.area === shown && this.refused.column === column.key) {
        day.invalid = true;
        const row = day.rows[day.indices.indexOf(this.refused.index ?? -1)];
        if (row) row.invalid = true;
      }
      return { ...day, column };
    });
    const day =
      days.find((d) => d.key === this.selectedDay) ?? days.find((d) => d.invalid) ?? days[0]!;
    this.rowIndices = day.indices;
    const guides = hours.get(day.key)!;
    const cutover = day.column.cutover ?? read.cutover;
    const area = read.areas.find(({ area }) => areaKey(area) === shown)!.area;
    const help = this.readOnly ? nothing : this.staffingHelp(area);
    const add = () =>
      this.editBlock(day.column, {
        staffRoleId: chosen ?? "",
        headcount: this.headcount,
        ...initialHours(cutover, guides),
      });
    const picker = areaPicker(read.areas, shown, this.saving, (value) => this.pick(value));
    return html`<div class="phone-week">
      <div class="day-choices">
        ${heading} ${this.inherited ? nothing : picker}
        ${
          days.length > 1
            ? html`<div class="day-help">
                <painter-day-strip
                  .days=${days}
                  .selected=${day.key}
                  @day-pick=${(event: CustomEvent<string>) => {
                    this.selectedDay = event.detail;
                  }}
                ></painter-day-strip
                >${help}
              </div>`
            : nothing
        }
        ${this.inherited ? picker : nothing}
      </div>
      <div>
        <div class="day-heading">
          <div class="staffing-hours">
            <h3 class="day-help">${day.title}${days.length === 1 ? help : nothing}</h3>
            ${serviceTimes(guides, cutover, area.kind === "station")} ${startChanges}
          </div>
          ${editable ? html`<wt-button variant="secondary" data-test="add-staffing" @click=${add}>${t("staffing.grid.add")}</wt-button>` : nothing}
          ${editable ? this.actions.menu(day.column, !!this.inherited) : nothing}
        </div>
        ${this.actions.chooser.render()}
        <painter-day-list .rows=${day.rows}></painter-day-list>
      </div>
    </div>`;
  }

  private blocks(area: string, column: StaffingColumn) {
    const day = this.draft.get(area)!.get(column.key);
    return day === null
      ? copyBlocks(this.inherited!(area, column.key), column.cutover!)
      : (day ?? []);
  }

  protected readonly editBlock = (column: StaffingColumn, block: number | StaffingBlock) => {
    if (this.readOnly || this.saving) return;
    const area = this.areaShown(this.read!);
    const index = typeof block === "number" ? block : undefined;
    const original = {
      ...(typeof block === "number" ? this.blocks(area, column)[block]! : block),
      area,
    };
    const draft = { ...original };
    const leave = draftScopeFor(this, {
      id: {},
      parent: this.scope?.id,
      current: () => draft,
      snapshot: (v) => ({ ...v }),
      equal: (a, b) => a.area === b.area && sameBlock(a, b),
      restore: (v) => {
        Object.assign(draft, v);
        this.requestUpdate();
      },
    });
    leave.scope.commit(original);
    this.block = { column, index, original, draft, leave };
  };

  private closeBlock() {
    this.block?.leave.scope.dispose();
    this.block = undefined;
  }

  private async applyBlock(remove: boolean) {
    const { column, index, original, draft } = this.block!;
    const source = this.blocks(original.area, column);
    const { area, ...value } = draft;
    const target = remove ? original.area : area;
    const next = this.copyDraft(this.draft);
    let at: number;
    if (index === undefined) {
      const day = addBlock(this.blocks(target, column), value);
      next.get(target)!.set(column.key, day);
      at = day.length - 1;
    } else if (target !== original.area) {
      const moved = moveBlock(source, index, this.blocks(target, column), value);
      next.get(original.area)!.set(column.key, moved.source);
      next.get(target)!.set(column.key, moved.destination);
      at = moved.destination.length - 1;
    } else {
      const day = remove ? deleteBlock(source, index) : changeBlock(source, index, value);
      next.get(target)!.set(column.key, day);
      at = Math.min(index, day.length - 1);
    }
    if (
      this.refused?.column === column.key &&
      (this.refused.area === original.area || this.refused.area === target)
    )
      this.refused = undefined;
    this.draft = next;
    this.scope?.changed();
    this.pick(target);
    this.closeBlock();
    this.selectedDay = column.key;
    await this.focusBlock(column.key, at);
  }

  private readonly beforeBlockClose = async (reason: LeaveReason) => {
    const { scope, coordinator } = this.block!.leave;
    return (
      !coordinator ||
      (await coordinator.request({ scopes: [scope.id], reason, proceed() {} })) === "proceeded"
    );
  };

  protected roleDialog(area: AreaRef | undefined) {
    const edit = this.block;
    if (edit) area = this.read!.areas.find((a) => areaKey(a.area) === edit.draft.area)?.area;
    const update = () => {
      edit!.leave.scope.changed();
      this.requestUpdate();
    };
    return html`${
      edit
        ? html`<wt-modal
            open
            size="compact"
            heading=${tf(edit.index === undefined ? "staffing.grid.add_day" : "staffing.grid.change_day", { day: edit.column.label })}
            .beforeClose=${this.beforeBlockClose}
            @keydown=${(event: KeyboardEvent) => {
              if (!(event.target instanceof HTMLElement)) return;
              if (
                edit.index !== undefined &&
                event.target.matches("wt-form-actions wt-button") &&
                isDeleteKey(event)
              ) {
                event.preventDefault();
                void this.applyBlock(true);
              }
              if (
                event.target.matches(
                  "wt-number-stepper, wt-input[name=setupNote], wt-input[name=cleanupNote]",
                )
              )
                submitOnEnter(event, this.renderRoot.querySelector("[data-test=apply-hours]"));
            }}
            @wt-close=${(e: Event) => {
              e.stopPropagation();
              this.closeBlock();
            }}
          >
            ${blockFields(
              edit.draft,
              edit.index === undefined
                ? "add"
                : edit.leave.scope.isDirty()
                  ? "changed"
                  : "unchanged",
              this.read!.areas,
              this.staffRoles,
              () => {
                this.dialogOpen = true;
              },
              update,
              edit.column.cutover ?? this.read!.cutover,
              (remove) => void this.applyBlock(remove),
              this.read!.guides[edit.draft.area]?.[edit.column.key],
            )}
          </wt-modal>`
        : nothing
    }
    ${this.renderRole(area, edit?.draft, update)}`;
  }

  private renderRole(area: AreaRef | undefined, draft: BlockDraft | undefined, update: () => void) {
    return this.readOnly
      ? nothing
      : staffRoleDialog(
          this.api,
          this.dialogOpen,
          this.failedRead,
          this.staffRoles,
          area,
          (saved) => {
            if (!this.staffRoles.some(({ id }) => id === saved.id))
              this.staffRoles = sortedRoles([...this.staffRoles, saved]);
            if (draft) update();
            else if (area && roleWorksIn(saved.worksIn, area)) this.chosen = saved.id;
          },
          () => {
            this.dialogOpen = false;
          },
          draft,
        );
  }
}
