import "@waitron/ui/src/components/wt-card.js";
import { compareNamedLabels } from "@waitron/shared";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import {
  QueryController,
  codeOf,
  panelReadFailure,
  readFailure,
  currentLocale,
  type CalendarViewHost,
} from "@waitron/dashboard-kit";
import {
  draftScopeFor,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { RetryFocus, painterViewSwitch } from "@waitron/venue-service/dashboard/painter-parts";
import { areaKey, roleWorksIn, type AreaRef } from "../slots.js";
import type { StaffRole } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import { columnErrorsKeeper, guidesKeeper, staffRoleDialog } from "./painter-parts.js";
import { t } from "./strings.js";

interface Refused {
  message: string;
  area?: string;
  column?: string;
  reason?: string;
}

export abstract class StaffingPainterBase<
  R extends { areas: { area: AreaRef }[] },
  D extends Map<string, unknown>,
  E,
> extends LitElement {
  static readonly loadingStyles = [firstReadNoticeStyles, emptyReadMessageStyles];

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
  @property({ type: Boolean }) readOnly = false;
  /** Moves to another editor or back to the view underneath. */
  @property({ attribute: false }) open!: CalendarViewHost["open"];

  @property({ attribute: false }) missing?: () => void;

  protected viewSwitch(openHours: () => void) {
    return painterViewSwitch(
      { label: t("staffing.view.tab"), open: openHours },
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
    this.#stopFirstRead?.();
    this.scope?.dispose();
    this.scope = undefined;
    this.coordinator = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(): void {
    if (this.identity && this.identity !== this.readFor) void this.load();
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
          this.staffRoles = [...staffRoles].sort(compareNamedLabels);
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

  protected roleDialog(area: AreaRef | undefined) {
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
              this.staffRoles = [...this.staffRoles, saved].sort(compareNamedLabels);
            if (area && roleWorksIn(saved.worksIn, area)) this.chosen = saved.id;
          },
          () => {
            this.dialogOpen = false;
          },
        );
  }
}
