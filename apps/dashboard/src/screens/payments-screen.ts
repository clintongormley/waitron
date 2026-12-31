import { refundCount } from "@waitron/ui/src/bill-money/refund-outcome.js";
import { CheckListRead } from "./check-list-read.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-card.js";
import type { TenderRefundView, StuckTenderRefundRow } from "../api/tender-refund-types.js";
import { LitElement, type TemplateResult, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  EMPTY_REQUIRED,
  DialogEntryHistory,
  ListRefusalActions,
  ChangeObserver,
  UrlStateController,
  encodePathSegment,
  baseStyles,
  pageTitleStyles,
  focusFirstInvalid,
  FormFeedback,
  submitOnEnter,
  draftScopeFor,
  leaveCoordinatorFor,
  saveActionState,
  type WtDialog,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { CARD_PROVIDER_PANELS } from "@waitron/dashboard-modules";
import { subscribeLocalDay, formatMoney, rawCentsToDecimal, stringToCents } from "@waitron/shared";
import {
  registerCatalogue,
  isUnreachableReadError,
  QueryController,
  tableNoMatches,
  type CardProviderPanel,
  signInInPlace,
  type DashboardPermissionContinuation,
  type DashboardRequest,
  t as tRaw,
} from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type {
  AvailableReader,
  BillRecoveryOutcome,
  PaymentProviderRow,
  ReaderHolderRow,
  ReaderRow,
  ReaderStatusView,
  StuckBillPaymentRow,
  StuckBillRefundRow,
  HeldOutcome,
  HeldPaymentRow,
} from "../api/payments-api.js";
import { guideHref } from "../help-guide.js";
import { dashboardPath, orderDetailPath } from "../navigation.js";
import {
  cardProviderNeeded,
  cardProviderNeededStyles,
  connectProviderButton,
} from "./card-provider-needed.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { passwordVisibility, currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { formatAlertTime, sourceLabel } from "../widgets/alert-format.js";
import {
  equipmentLabelWindow,
  type EquipmentLabelWindow,
} from "../widgets/equipment-label-menu.js";
import { PanelRetry } from "./panel-retry.js";
import type { BackupAudit } from "../widgets/backup-audit.js";
import "../widgets/backup-audit.js";
import "./other-card-machines-panel.js";
import { readerDiscoveryStyles } from "./reader-discovery.styles.js";
import {
  afterLostReply,
  checkRowId,
  isChecking,
  keptAfterCheck,
  pressedCheck,
  withPressedRow,
  type CheckRow,
  type PressedCheck,
} from "./check-list-rows.js";
import { paymentsScreenStyles } from "./payments-screen.styles.js";
import { takeStatusSlot } from "./reader-status-slots.js";
import type { ReaderStatusKey } from "../widgets/reader-status.js";
import {
  readerListNote,
  readerListReadError,
  readerListPresentation,
  readerListStyles,
} from "../widgets/reader-list-columns.js";
import { readerUsedBy, readerUsedByStyles } from "../widgets/reader-used-by.js";
import { readerOwnSlip } from "../widgets/reader-own-slip.js";
import { switchHintStyles } from "../widgets/switch-hint.js";
import "../widgets/reader-details-dialog.js";
import "../widgets/reader-check-dialog.js";
import { modelName } from "../widgets/reader-model.js";
import { HardwareDeleteDialog } from "../widgets/hardware-delete-dialog.js";
import { readerDeleteCopy } from "../widgets/reader-delete-copy.js";
import { readerDeletedNotice } from "../widgets/reader-deleted-notice.js";
import { pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { titleRowStyles } from "../widgets/title-row.js";
import "../widgets/equipment-profile-picker.js";
import type { EquipmentProfileAssignment } from "../widgets/equipment-profile-picker.js";

export const readerSettingFields = [
  { name: "reader-name", labelKey: "payments.reader_col_name" },
  { name: "prints-own-slip-automatically", labelKey: "payments.prints_own_slip" },
] as const;

function paymentRefusalText(error: unknown): string {
  const code = codeOf(error);
  if (code === "reader.provider_disconnected") return t("payments.stuck.provider_disconnected");
  if (code === "server.internal") return t("payments.partial.failed");
  return codeMessage(code);
}

type BillTarget =
  | { kind: "payment"; row: StuckBillPaymentRow }
  | { kind: "refund"; row: StuckBillRefundRow }
  | { kind: "tender"; row: StuckTenderRefundRow };

type BillDraft = { outcome: string; note: string; pin: string };

type HeldField = "outcome" | "note" | "pin";

function billAmount(target: BillTarget): string {
  const [applied, tip] =
    target.kind === "payment"
      ? [target.row.applied, target.row.tip]
      : [target.row.appliedAmount, target.row.tipAmount];
  return rawCentsToDecimal(String(stringToCents(applied) + stringToCents(tip)));
}

function billRefusalText(error: unknown): string {
  const code = codeOf(error);
  const reason = (error as { params?: { reason?: unknown } }).params?.reason;
  if (code === "bill.payment_outcome_unconfirmed") {
    if (reason === "attempting") return t("payments.bill.payment_attempting");
    if (reason === "unreachable") return t("payments.bill.payment_unreachable");
    if (reason === "ambiguous") return t("payments.bill.payment_ambiguous");
    if (reason === "copied") return t("payments.bill.payment_copied");
  }
  if (code === "bill.refund_outcome_unconfirmed") {
    if (reason === "pending") return t("payments.bill.refund_pending");
    if (reason === "not_found") return t("payments.bill.refund_not_found");
    if (reason === "ambiguous") return t("payments.bill.refund_ambiguous");
    if (reason === "unreachable") return t("payments.bill.refund_unreachable");
  }
  return codeMessage(code);
}

let nextStatusQueryKey = 0;

/** The row menu's own button, for an item of that menu: focus goes back to it. */
function rowMenuTrigger(action: HTMLElement): HTMLElement | undefined {
  return (
    action.closest("wt-row-actions")?.shadowRoot?.querySelector<HTMLButtonElement>("button") ??
    undefined
  );
}

/** Provider forms come through CARD_PROVIDER_PANELS; this screen never imports a provider package. */
@customElement("dashboard-payments-screen")
export class PaymentsScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    readerDiscoveryStyles,
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    cardProviderNeededStyles,
    readerListStyles,
    ListRefusalActions.styles,
    readerUsedByStyles,
    switchHintStyles,
    dashboardReadNoticeStyles,
    pageToastStyles,
    paymentsScreenStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;

  /** A provider panel builds its own typed client on this. */
  @property({ attribute: false }) request!: DashboardRequest;

  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";
  @property({ attribute: false }) simulatedCardPayments?: boolean;

  @property({ attribute: false }) surface: "readers" | "checks" = "readers";

  /** This session may open Device profiles and change a profile's readers there. */
  @property({ attribute: false }) canChangeProfiles = false;

  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @property({ attribute: false }) canViewReport = false;
  @property({ attribute: false }) canManageHardware = true;

  @property({ attribute: false }) panels: readonly CardProviderPanel[] = CARD_PROVIDER_PANELS;

  @state() private providers?: PaymentProviderRow[];
  @state() private readers?: ReaderRow[];
  @state() private holders = new Map<string, ReaderHolderRow>();
  /** The reader whose QR label or NFC sticker window is open. */
  @state() private labelReader: ReaderRow | null = null;
  #labelOpener: HTMLElement | null = null;
  #labelWindow: EquipmentLabelWindow = "qr";
  /** A reader's provider answer, or the error code of its failed read. */
  @state() private statuses = new Map<string, ReaderStatusView | string>();
  /** Each reader's latest status read; an earlier one's answer is dropped. */
  #statusRequests = new Map<string, object>();
  @state() private choosingProvider = false;
  @state() private addingId: string | null = null;
  @state() private discoveringId: string | null = null;
  @state() private available?: AvailableReader[];
  @state() private listingFailure?: { error: unknown };
  readonly #discoveryRead = new FirstListRead(
    this,
    () => this.discoveringId !== null && this.available === undefined && !this.listingFailure,
  );
  @state() private drafts: Record<string, string> = {};
  /** Discovered readers whose Add has been pressed; their names are checked from then on. */
  @state() private attemptedNames = new Set<string>();
  @state() private editor: { reader: ReaderRow } | null = null;
  @state() private detailsReader: ReaderRow | null = null;
  @state() private heldTests = new Set<string>();
  @state() private readerTest?: { reader: ReaderRow; opener?: HTMLElement };
  #detailsOpener?: HTMLElement;
  @state() private checkingReaders = new Set<string>();
  @state() private editName = "";
  @state() private editOwnSlip = false;
  @state() private editAttempted = false;
  @state() private dialogError: string | null = null;
  @state() private busy = false;
  @state() private readersLoadError: { error: unknown } | null = null;
  #linkedReader: string | null = null;
  #addressReader: string | null = null;
  #addressDetails = false;
  #requestedReader?: { details: boolean; reader: ReaderRow; opener?: HTMLElement };
  readonly #url = new UrlStateController(this, () => this.#restoreReaderAddress(), dashboardPath);
  readonly #readerHistory = new DialogEntryHistory(this.#url, "reader");

  #restoreReaderAddress(): void {
    if (this.surface !== "readers" || this.#url.read("dashboard") !== "payments") return;
    const id = this.#url.read("reader");
    const details = id !== null && this.#url.read("editor") === "details";
    if (id === this.#addressReader && details === this.#addressDetails) return;
    if (this.detailsReader) void this.#closeDetails(false);
    if (this.editor) void this.#closeEditor(false);
    this.#addressDetails = details;
    this.#linkedReader = this.#addressReader = id;
    const requested = this.#requestedReader;
    if (requested && requested.reader.id === id && requested.details === details) {
      this.#linkedReader = null;
      this.#openReader(requested.reader, details, requested.opener);
    } else if (id !== null) this.#openLinkedReader();
  }

  #clearReaderAddress(): void {
    const id = this.#addressReader;
    this.#linkedReader = this.#addressReader = null;
    this.#addressDetails = false;
    if (id !== null) this.#readerHistory.close(id, ["editor"]);
  }

  #openReader(reader: ReaderRow, details: boolean, opener?: HTMLElement): void {
    if (details) this.#openDetails(reader, opener);
    else this.#openEditor(reader, opener);
  }

  async #openFromList(reader: ReaderRow, opener?: HTMLElement, details = false): Promise<void> {
    const sameReader = this.#addressReader === reader.id;
    if (
      this.#url.read("dashboard") !== "payments" ||
      (sameReader && details === this.#addressDetails)
    ) {
      this.#linkedReader = null;
      this.#openReader(reader, details, opener);
      return;
    }
    const requested = { reader, opener, details };
    this.#requestedReader = requested;
    await this.#readerHistory.writeStep(
      reader.id,
      { editor: details ? "details" : null },
      { start: true, replace: sameReader },
    );
    if (this.#requestedReader === requested) {
      this.#restoreReaderAddress();
      this.#requestedReader = undefined;
    }
  }

  #openLinkedReader(): void {
    const id = this.#linkedReader;
    if (
      this.surface !== "readers" ||
      id === null ||
      this.readers === undefined ||
      this.busy ||
      this.#readerQueries.failing("listReaders")
    )
      return;
    this.#linkedReader = null;
    const reader = this.readers.find((row) => row.id === id);
    if (!reader) {
      this.errorKey = "payments.linked_reader_missing";
      this.#clearReaderAddress();
    } else this.#openReader(reader, this.#addressDetails);
  }

  override updated(): void {
    this.#openLinkedReader();
    syncPageToast(this.renderRoot.querySelector("wt-toast.page-toast"));
  }

  #opener?: HTMLElement;
  #discoveryVersion = 0;
  #statusVersion = 0;
  #statusPasses = 0;
  #statusCompletedAt = -Infinity;
  readonly #statusQueryKey = `reader-status:${++nextStatusQueryKey}`;
  readonly #statusQueries = new QueryController(
    this,
    () => this.api.liveData,
    () => {},
  );
  #pairOpening = 0;
  #pairedReaders: { id: string; name: string }[] = [];
  #assignmentProvider = "";
  #addAnother = false;
  @state() private profileAssignment: EquipmentProfileAssignment | null = null;
  #statusesDue = true;
  #statusIds: string | undefined;
  @state() private errorKey: string | null = null;
  #retryingReaderConnection = false;
  @state() private machinesUnreachable = false;
  @state() private retainingPartial = false;
  @state() private confirmingPartial: StuckBillPaymentRow | null = null;
  @state() private billResult: {
    list: Exclude<CheckListRead["name"], "listAbandonedRefunds">;
    text: string;
    refused: boolean;
    permission?: string;
    recording?: true;
  } | null = null;
  @state() private billAction: { target: BillTarget; mode: "check" | "attest" } | null = null;
  @state() private billBusy = false;
  @state() private pressedCheck: PressedCheck | null = null;
  @state() private refreshing: object | null = null;
  @state() private billOutcome = "";
  @state() private billNote = "";
  @state() private billPin = "";
  @state() private billAttempted = false;
  @state() private billFormError: string | null = null;
  @state() private billFormErrorText: string | null = null;
  @state() private heldAction: HeldPaymentRow | null = null;
  @state() private heldOutcome = "";
  @state() private heldNote = "";
  @state() private heldPin = "";
  readonly #heldFeedback = new FormFeedback(this);
  @state() private heldRefusal: { text: string; field: HeldField | null } | null = null;
  @state() private deletedReader: string | null = null;
  readonly #deleteDialog = new HardwareDeleteDialog(this, () => this.api, {
    notFound: ["reader.not_found"],
    // The impact does not follow the provider connection live, so read it again before retrying.
    retryCode: "reader.provider_disconnected",
    failure: (code) => this.#readerDeleteCopy().failure(code),
    // The notice is set here because a live list can drop the row, and close the dialog, first.
    send: async (id, impact) => {
      const name = impact?.target.name ?? null;
      await (impact?.ends.some(({ key }) => key === "provider_registration_kept")
        ? this.api.deleteReader(id, { acceptRegistrationKept: true })
        : this.api.deleteReader(id));
      this.deletedReader = name;
    },
    onGone: (id, source) => {
      this.#readerGone(id, true);
      if (source === "send") return this.#load();
    },
    onDeleted: (id) => {
      this.#readerGone(id, false);
      return this.#load();
    },
  });
  readonly #listQueries = new DashboardQueries(
    this,
    () => this.api,
    () => {},
  );
  readonly #readerQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readersLoadError = { error };
    },
    () => {
      if (!this.#retryingReaderConnection) this.readersLoadError = null;
    },
  );
  readonly #billPayments = this.#checkList("listStuckBillPayments");
  readonly #billRefunds = this.#checkList("listStuckBillRefunds");
  readonly #tenderRefunds = this.#checkList("listStuckTenderRefunds");
  readonly #heldPayments = this.#checkList("listHeldPayments");
  readonly #abandonedRefunds = this.#checkList("listAbandonedRefunds");

  #checkList<N extends CheckListRead["name"]>(name: N): CheckListRead<N> {
    return new CheckListRead(this, () => this.api, name);
  }

  readonly #checksFirstRead = new FirstListRead(
    this,
    () => this.surface === "checks" && this.#checksWaiting,
  );

  /** The lists in the bill recovery section this person may see. */
  get #billLists(): CheckListRead[] {
    return [
      ...(this.canManageHardware ? [this.#billPayments] : []),
      this.#billRefunds,
      this.#tenderRefunds,
      ...(this.canManageHardware ? [this.#heldPayments] : []),
    ];
  }

  get #checkLists(): CheckListRead[] {
    return [...this.#billLists, this.#abandonedRefunds];
  }

  get #checksWaiting(): boolean {
    return this.#checkLists.some(({ rows, failure }) => rows === null && failure === null);
  }

  readonly #retryUnreachable = new PanelRetry(this, "[data-test=bill-load-error]", () =>
    Promise.all([
      ...this.#checkLists.filter((list) => list.unreachable).map((list) => list.retry()),
      this.renderRoot.querySelector<BackupAudit>("dashboard-backup-audit")?.retryConnectionRead(),
    ]),
  );

  #billLeave?: LeaveCoordinator;
  #billScope?: DraftScope<BillDraft>;
  #billOperation?: object;
  readonly #beforeBillClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#billLeave ||
    !this.#billScope ||
    (await this.#billLeave.request({ scopes: [this.#billScope.id], reason, proceed() {} })) ===
      "proceeded";

  #billDraft(): BillDraft {
    return { outcome: this.billOutcome, note: this.billNote.trim(), pin: this.billPin };
  }

  #closeBillAction(): void {
    this.#billScope?.dispose();
    this.#billScope = undefined;
    this.billAction = null;
    this.billOutcome = "";
    this.billNote = "";
    this.billPin = "";
  }

  async #requestBillClose(): Promise<void> {
    const action = this.billAction;
    if (
      await this.renderRoot
        .querySelector<WtDialog>("[data-test=bill-attest-dialog]")
        ?.requestClose("cancel")
    ) {
      if (this.billAction === action) this.#closeBillAction();
    }
  }

  #heldLeave?: LeaveCoordinator;
  #heldScope?: DraftScope<BillDraft>;
  readonly #beforeHeldClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#heldLeave ||
    !this.#heldScope ||
    (await this.#heldLeave.request({ scopes: [this.#heldScope.id], reason, proceed() {} })) ===
      "proceeded";

  #heldDraft(): BillDraft {
    return { outcome: this.heldOutcome, note: this.heldNote.trim(), pin: this.heldPin };
  }

  #closeHeldAction(): void {
    this.#heldScope?.dispose();
    this.#heldScope = undefined;
    this.heldAction = null;
    this.heldOutcome = "";
    this.heldNote = "";
    this.heldPin = "";
    this.heldRefusal = null;
    this.#heldFeedback.reset();
  }

  async #requestHeldClose(): Promise<void> {
    const action = this.heldAction;
    if (
      await this.renderRoot
        .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
        ?.requestClose("cancel")
    ) {
      if (this.heldAction === action) this.#closeHeldAction();
    }
  }

  #readerLeave?: LeaveCoordinator;
  #editScope?: DraftScope<{ name: string; printsOwnSlipAutomatically: boolean }>;
  readonly #discoveryScopes = new Map<string, DraftScope<string>>();
  #readerOperation?: object;
  readonly #beforeEditorClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#readerLeave ||
    !this.#editScope ||
    (await this.#readerLeave.request({ scopes: [this.#editScope.id], reason, proceed() {} })) ===
      "proceeded";
  readonly #beforeDiscoveryClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#readerLeave ||
    (await this.#readerLeave.request({
      scopes: [...this.#discoveryScopes.values()].map((scope) => scope.id),
      reason,
      proceed() {},
    })) === "proceeded";

  #disposeDiscoveryDrafts(): void {
    for (const scope of this.#discoveryScopes.values()) scope.dispose();
    this.#discoveryScopes.clear();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // So each panel's `displayNameKey` resolves even before its module has registered its strings.
    for (const panel of this.panels) registerCatalogue(panel.strings);
    this.errorKey = null;
    if (this.surface === "readers") {
      void this.#load();
      return;
    }
    for (const list of this.#billLists) list.watch();
    this.#abandonedRefunds.watch({ passive: true });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#linkedReader = this.#addressReader = null;
    this.#addressDetails = false;
    this.#requestedReader = undefined;
    this.#deleteDialog.close();
    this.#statusVersion++;
    this.#billOperation = undefined;
    this.renderRoot
      .querySelector<WtDialog>("[data-test=bill-attest-dialog]")
      ?.closeAfter("security");
    this.#closeBillAction();
    this.renderRoot
      .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
      ?.closeAfter("security");
    this.#closeHeldAction();
    this.billBusy = false;
    this.pressedCheck = this.refreshing = null;
    this.#readerOperation = undefined;
    this.#editScope?.dispose();
    this.#editScope = undefined;
    this.#disposeDiscoveryDrafts();
    this.#discoveryVersion++;
    this.editor = null;
    this.heldTests = new Set();
    this.readerTest = undefined;
    this.detailsReader = null;
    this.#detailsOpener = undefined;
    this.discoveringId = this.addingId = null;
    this.#pairedReaders = [];
    this.profileAssignment = null;
    this.busy = false;
  }

  #panelFor(providerId: string): CardProviderPanel | undefined {
    return this.panels.find((p) => p.providerId === providerId);
  }

  #providerName(providerId: string): string {
    const key = this.#panelFor(providerId)?.displayNameKey;
    return key ? tRaw(key) : providerId;
  }

  #retryReaders = () =>
    this.#retryReaderReads(isUnreachableReadError(this.readersLoadError?.error));

  /** A read that finds no readers, while no provider is connected, puts the box in the table's
   * place, taking a focused Try again with it. */
  async #retryReaderReads(connection: boolean): Promise<void> {
    const table = this.renderRoot.querySelector("wt-data-table");
    const focused = table !== null && this.shadowRoot?.activeElement === table;
    this.#retryingReaderConnection =
      connection && isUnreachableReadError(this.readersLoadError?.error);
    if (!connection) this.readersLoadError = null;
    try {
      await Promise.all([
        this.#load(true),
        connection &&
          this.renderRoot.querySelector("dashboard-other-card-machines")?.retryConnectionRead(),
      ]);
    } finally {
      this.#retryingReaderConnection = false;
      if (!this.#readerQueries.failing("listReaders")) this.readersLoadError = null;
    }
    await this.updateComplete;
    if (focused && !table.isConnected && document.activeElement === document.body)
      this.renderRoot
        .querySelector<HTMLElement>("[data-test=card-provider-needed] [data-test=connect-provider]")
        ?.focus();
  }

  async #load(failedOnly = false): Promise<void> {
    const readReaders = !failedOnly || this.#readerQueries.failing("listReaders");
    if (readReaders) this.#statusesDue = true;
    // After this load's first readers read fails, only an automatic retry can succeed in its place.
    let attended = true;
    const loadReaders = () =>
      this.#readerQueries
        .watch("listReaders", [], (readers) => {
          const listed = new Set(readers.map(({ id }) => id));
          const gone = (this.readers ?? []).filter(({ id }) => !listed.has(id));
          this.readers = readers;
          for (const { id } of gone) this.#readerGone(id, true);
          const ids = JSON.stringify(
            readers
              .filter((r) => r.active)
              .map((r) => r.id)
              .sort(),
          );
          const due = this.#statusesDue;
          if (!due && ids === this.#statusIds) return;
          if (due) this.statuses = new Map();
          this.#statusesDue = false;
          this.#statusIds = ids;
          void this.#loadStatuses(readers, !due || !attended);
          if (!readers.some((r) => r.active)) this.#statusQueries.release("statuses");
          else
            void this.#statusQueries
              .watch(
                "statuses",
                {
                  key: this.#statusQueryKey,
                  dependencies: [],
                  refreshMs: 60_000,
                  quietWhileConnected: false,
                  read: async () => {
                    // Reconnects refresh all queries too; only a completed pass starts the cooldown.
                    if (this.#statusPasses || Date.now() - this.#statusCompletedAt < 60_000) return;
                    await this.#loadStatuses(this.readers ?? [], true);
                  },
                },
                () => {},
              )
              .catch(() => undefined);
        })
        .catch(() => {
          attended = false;
        });
    await Promise.allSettled([
      (!failedOnly || this.#listQueries.failing("listPaymentProviders")) &&
        this.#listQueries.watch("listPaymentProviders", [], (providers) => {
          this.providers = providers;
          if (this.choosingProvider && !providers.some(({ state }) => state === "connected"))
            void this.#closeProviderChoice("connect-provider");
        }),
      (!failedOnly || this.#listQueries.failing("listReaderHolders")) &&
        this.#listQueries.watch("listReaderHolders", [], (rows) => {
          this.holders = new Map(rows.map((row) => [row.readerId, row]));
        }),
      readReaders && loadReaders(),
    ]);
  }

  /** One reader's failed status marks only that row, never the whole screen. */
  async #loadStatuses(readers: ReaderRow[], background = false): Promise<void> {
    // An action that finishes after the screen closed still reloads it, and its slots are shared.
    if (!this.isConnected) return;
    const client = background ? (this.api.background ?? this.api) : this.api;
    const version = ++this.#statusVersion;
    this.#statusPasses++;
    await Promise.all(
      readers
        .filter((r) => r.active)
        .map((reader) =>
          this.#readStatus(client, reader.id, () => version === this.#statusVersion),
        ),
    );
    this.#statusCompletedAt = Date.now();
    this.#statusPasses--;
  }

  async #readStatus(
    client: Pick<DashboardApi, "readerStatus">,
    readerId: string,
    current: () => boolean,
  ): Promise<void> {
    const request = {};
    this.#statusRequests.set(readerId, request);
    const latest = () => current() && this.#statusRequests.get(readerId) === request;
    const releaseStatusSlot = await takeStatusSlot();
    try {
      if (!latest()) return;
      let status: ReaderStatusView | string;
      try {
        status = await client.readerStatus(readerId);
      } catch (error) {
        status = codeOf(error);
      }
      if (!latest()) return;
      this.statuses = new Map(this.statuses).set(readerId, status);
      const reader = this.readers?.find((r) => r.id === readerId);
      if (
        reader &&
        (this.providers == null ? this.#prepareReader(reader) : this.#canTestReader(reader)) &&
        this.#statusKey(reader) !== "online"
      ) {
        const held = await this.api.readerCheck(readerId, true).then(
          (result) => result.state !== "idle",
          () => false,
        );
        if (!latest()) return;
        const tests = new Set(this.heldTests);
        if (held) tests.add(readerId);
        else tests.delete(readerId);
        this.heldTests = tests;
      }
    } finally {
      releaseStatusSlot();
    }
  }

  async #onAddReader(providerId: string): Promise<void> {
    this.#disposeDiscoveryDrafts();
    this.#readerOperation = undefined;
    this.busy = false;
    this.#readerLeave = leaveCoordinatorFor(this);
    this.discoveringId = providerId;
    this.addingId = null;
    this.available = undefined;
    this.listingFailure = undefined;
    this.attemptedNames = new Set();
    this.dialogError = null;
    const version = ++this.#discoveryVersion;
    try {
      const readers = await this.api.availableReaders(providerId);
      if (version !== this.#discoveryVersion) return;
      this.available = readers;
      this.drafts = Object.fromEntries(readers.map((reader) => [reader.providerRef, reader.name]));
      for (const reader of readers) {
        if (reader.status === "added") continue;
        const ref = reader.providerRef;
        const scope = this.#readerLeave?.register({
          id: {},
          current: () => (this.drafts[ref] ?? "").trim(),
          snapshot: (value) => value,
          equal: (a, b) => a === b,
          restore: () => {},
        });
        if (scope) this.#discoveryScopes.set(ref, scope);
      }
    } catch (error) {
      if (version === this.#discoveryVersion) this.listingFailure = { error };
    }
  }

  async #requestDiscoveryClose(): Promise<void> {
    const version = this.#discoveryVersion;
    if (
      await this.renderRoot
        .querySelector<WtDialog>("[data-test=reader-discovery]")
        ?.requestClose("cancel")
    ) {
      if (version === this.#discoveryVersion) this.#closeDiscovery();
    }
  }

  #closeDiscovery(): void {
    this.#disposeDiscoveryDrafts();
    this.renderRoot.querySelector<WtDialog>("[data-test=reader-discovery]")?.closeAfter("security");
    this.#discoveryVersion++;
    this.discoveringId = null;
  }

  async #pairNew(): Promise<void> {
    const id = this.discoveringId;
    const version = this.#discoveryVersion;
    if (
      !id ||
      !(await this.renderRoot
        .querySelector<WtDialog>("[data-test=reader-discovery]")
        ?.requestClose("navigation"))
    )
      return;
    if (!this.isConnected) return;
    if (this.discoveringId === id && this.#discoveryVersion === version) this.#closeDiscovery();
    await this.updateComplete;
    if (!this.isConnected || this.discoveringId !== null || this.#discoveryVersion !== version + 1)
      return;
    this.#pairOpening++;
    this.#pairedReaders = [];
    this.addingId = id;
  }

  #nameInvalid(providerRef: string): boolean {
    return this.attemptedNames.has(providerRef) && !(this.drafts[providerRef] ?? "").trim();
  }

  #assignReader(
    reader: { id: string; name: string },
    selectEligible: boolean,
    providerId: string,
  ): void {
    this.#assignmentProvider = providerId;
    this.#addAnother = false;
    this.profileAssignment = {
      kind: "reader",
      name: reader.name,
      selectEligible,
      load: () => this.api.listReaderProfileChoices(),
      save: (ids) => this.api.assignReaderProfiles(reader.id, ids),
    };
  }

  #showNextPairedReader(providerId = this.#assignmentProvider): void {
    const reader = this.#pairedReaders.shift();
    if (reader) this.#assignReader(reader, true, providerId);
    else this.profileAssignment = null;
  }

  #onProfilesClosed(): void {
    const addAnother = this.#addAnother;
    this.#addAnother = false;
    if (!addAnother || this.#pairedReaders.length > 0) return this.#showNextPairedReader();
    this.profileAssignment = null;
    // An add list still open underneath keeps the names typed into its other rows.
    if (this.discoveringId !== this.#assignmentProvider)
      void this.#onAddReader(this.#assignmentProvider);
  }

  async #adopt(reader: AvailableReader): Promise<void> {
    if (this.busy) return;
    const name = (this.drafts[reader.providerRef] ?? "").trim();
    this.attemptedNames = new Set(this.attemptedNames).add(reader.providerRef);
    this.dialogError = null;
    if (!name) {
      this.#focusFirstInvalid("[data-test=reader-discovery]");
      return;
    }
    const version = this.#discoveryVersion;
    const scope = this.#discoveryScopes.get(reader.providerRef);
    const operation = {};
    const providerId = this.discoveringId!;
    this.#readerOperation = operation;
    this.busy = true;
    try {
      const result = await this.api.adoptReader({
        providerId,
        providerRef: reader.providerRef,
        name,
      });
      if (!this.isConnected || version !== this.#discoveryVersion) return;
      scope?.commit(name);
      if (![...this.#discoveryScopes.values()].some((draft) => draft.isDirty()))
        this.#closeDiscovery();
      else if (!scope?.isDirty())
        this.available = this.available?.map((row) =>
          row.providerRef === reader.providerRef ? { ...row, name, status: "added" } : row,
        );
      if (result?.outcome === "created" || result?.outcome === "restored")
        this.#assignReader(
          { id: result.id, name: result.outcome === "restored" ? reader.name : name },
          result.outcome === "created",
          providerId,
        );
      await this.#load();
    } catch (error) {
      if (this.isConnected && version === this.#discoveryVersion) this.dialogError = codeOf(error);
    } finally {
      if (this.#readerOperation === operation) {
        this.#readerOperation = undefined;
        this.busy = false;
      }
    }
  }

  #openEditor(reader: ReaderRow, opener?: HTMLElement): void {
    this.#readerRefusals.clear();
    this.#opener = opener ?? this.renderRoot.querySelector<HTMLElement>("h1") ?? undefined;
    this.#editScope?.dispose();
    this.#editScope = undefined;
    this.#readerOperation = undefined;
    this.busy = false;
    this.editor = { reader };
    this.editName = reader.name;
    this.editOwnSlip = reader.printsOwnSlipAutomatically;
    const { coordinator, scope } = draftScopeFor(this, {
      id: {},
      current: () => ({
        name: this.editName.trim(),
        printsOwnSlipAutomatically: this.editOwnSlip,
      }),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        a.name === b.name && a.printsOwnSlipAutomatically === b.printsOwnSlipAutomatically,
      restore: () => {},
    });
    this.#readerLeave = coordinator;
    this.#editScope = scope;
    this.editAttempted = false;
    this.dialogError = null;
  }

  async #requestEditorClose(): Promise<void> {
    const editor = this.editor;
    if (
      await this.renderRoot
        .querySelector<WtDialog>("[data-test=reader-editor]")
        ?.requestClose("cancel")
    ) {
      if (this.editor === editor) await this.#closeEditor();
    }
  }

  async #closeEditor(clearAddress = true): Promise<void> {
    const opener = this.#opener;
    this.#opener = undefined;
    this.#editScope?.dispose();
    this.#editScope = undefined;
    this.editor = null;
    if (clearAddress) this.#clearReaderAddress();
    await this.updateComplete;
    if (this.isConnected && this.editor === null)
      (opener?.isConnected ? opener : this.renderRoot.querySelector<HTMLElement>("h1"))?.focus();
  }

  #openDetails(reader: ReaderRow, opener?: HTMLElement): void {
    this.#detailsOpener = opener;
    this.detailsReader = reader;
  }

  async #closeDetails(clearAddress = true): Promise<void> {
    const opener = this.#detailsOpener;
    this.#detailsOpener = undefined;
    this.detailsReader = null;
    if (clearAddress) this.#clearReaderAddress();
    await this.updateComplete;
    if (this.isConnected && this.detailsReader === null)
      (opener?.isConnected ? opener : this.renderRoot.querySelector<HTMLElement>("h1"))?.focus();
  }

  async #checkDetails(reader: ReaderRow): Promise<void> {
    if (this.checkingReaders.has(reader.id)) return;
    this.checkingReaders = new Set(this.checkingReaders).add(reader.id);
    const statuses = new Map(this.statuses);
    statuses.delete(reader.id);
    this.statuses = statuses;
    try {
      await this.#readStatus(this.api, reader.id, () => this.isConnected);
    } finally {
      const checking = new Set(this.checkingReaders);
      checking.delete(reader.id);
      this.checkingReaders = checking;
    }
  }

  #renderDetails(): TemplateResult | typeof nothing {
    const reader = this.detailsReader;
    if (reader === null) return nothing;
    const status = this.statuses.get(reader.id);
    return html`<dashboard-reader-details-dialog
      data-test="reader-details"
      .open=${true}
      .opener=${this.#detailsOpener ?? null}
      .name=${reader.name}
      .provider=${this.#providerName(reader.provider)}
      .statusKey=${this.#statusKey(reader)}
      .status=${typeof status === "object" ? status : null}
      .failure=${typeof status === "string" ? status : null}
      .checking=${this.checkingReaders.has(reader.id)}
      .holder=${this.holders.get(reader.id)?.holder ?? null}
      @reader-details-close=${() => {
        if (this.detailsReader === reader) void this.#closeDetails();
      }}
      @reader-details-check=${() => void this.#checkDetails(reader)}
    ></dashboard-reader-details-dialog>`;
  }

  async #saveEditor(): Promise<void> {
    if (this.busy || this.editor === null) return;
    const editor = this.editor;
    const scope = this.#editScope;
    const { reader } = editor;
    const name = this.editName.trim();
    const input = { name, printsOwnSlipAutomatically: this.editOwnSlip };
    if (saveActionState(scope).unchanged) return;
    this.dialogError = null;
    this.editAttempted = true;
    if (!name) {
      this.#focusFirstInvalid("[data-test=reader-editor]");
      return;
    }
    const operation = {};
    this.#readerOperation = operation;
    this.busy = true;
    try {
      await this.api.saveReader(reader.id, input);
      if (!this.isConnected || this.editor !== editor) return;
      scope?.commit(input);
      if (!scope?.isDirty()) {
        this.renderRoot.querySelector<WtDialog>("[data-test=reader-editor]")?.closeAfter("saved");
        await this.#closeEditor();
      }
      await this.#load();
    } catch (error) {
      if (this.isConnected && this.editor === editor) this.dialogError = codeOf(error);
    } finally {
      if (this.#readerOperation === operation) {
        this.#readerOperation = undefined;
        this.busy = false;
      }
    }
  }

  // ── Delete ───────────────────────────────────────────────────────────────────────────────────────

  #readerDeleteCopy() {
    const reader = this.readers?.find(({ id }) => id === this.#deleteDialog.target);
    return readerDeleteCopy(
      {
        name: this.#deleteDialog.targetName ?? reader?.name ?? "",
        provider: reader?.provider ?? "",
      },
      (id) => this.#providerName(id),
    );
  }

  #openDelete(reader: ReaderRow, event: Event): void {
    this.#deleteDialog.open(
      reader.id,
      rowMenuTrigger(event.currentTarget as HTMLElement) ?? null,
      "getReaderDeleteImpact",
    );
  }

  /**
   * Ends everything still open on a reader that no longer exists — its delete dialog, its editor
   * and its label — without asking to keep a draft, and drops its row. `refuse` says so where
   * something was open on it.
   */
  #readerGone(id: string, refuse: boolean): void {
    const ours = this.#deleteDialog.submitting && this.#deleteDialog.target === id;
    let open = false;
    if (this.#deleteDialog.target === id) {
      open = true;
      this.#deleteDialog.close(this.renderRoot.querySelector<HTMLElement>("h1"));
    }
    if (this.editor?.reader.id === id) {
      open = true;
      this.#readerOperation = undefined;
      this.busy = false;
      void this.#closeEditor(false);
    }
    if (this.detailsReader?.id === id) {
      open = true;
      void this.#closeDetails(false);
    }
    if (this.labelReader?.id === id) {
      open = true;
      this.labelReader = null;
    }
    if (this.#addressReader === id) this.#clearReaderAddress();
    this.readers = this.readers?.filter((reader) => reader.id !== id);
    if (refuse && open && !ours) this.errorKey = "reader.not_found";
  }

  #billOrder(row: StuckBillPaymentRow | StuckBillRefundRow | StuckTenderRefundRow): string {
    if ("saleId" in row) return fill("payments.tender.sale", { id: row.invoiceNumber });
    const order = t("payments.stuck.order").replace("{number}", String(row.orderNumber));
    return row.label ? `${order} · ${row.label}` : order;
  }

  #loadBillRecovery(background: boolean): Promise<unknown> {
    return Promise.all(this.#billLists.map((list) => list.load(background)));
  }

  async #refresh(background: boolean): Promise<void> {
    if (!background) this.#clearBillRefusal(false);
    const press = (this.refreshing = {});
    await this.#loadBillRecovery(background);
    if (this.refreshing !== press) return;
    const focused = this.shadowRoot?.activeElement?.matches("[data-test=refresh-bill-recovery]");
    this.refreshing = null;
    if (focused) this.#focusPageIfNoChecks();
  }

  #billList({ kind }: BillTarget) {
    return {
      payment: { list: this.#billPayments, gone: "bill.payment_not_stuck" },
      refund: { list: this.#billRefunds, gone: "bill.refund_not_stuck" },
      tender: { list: this.#tenderRefunds, gone: "tender.refund_not_stuck" },
    }[kind];
  }

  /** The list's rows as drawn, with the row whose Check has no confirmed outcome yet. */
  #shownRows<R>(list: { name: CheckListRead["name"]; rows: readonly R[] | null }) {
    return withPressedRow(list, this.pressedCheck);
  }

  #clearBillRefusal(read = true): void {
    if (!this.billResult?.refused) return;
    this.billResult = null;
    if (read && this.pressedCheck) void this.#loadBillRecovery(true);
    this.pressedCheck = null;
  }

  #openBillAction(target: BillTarget, mode: "check" | "attest"): void {
    if (this.billBusy) return;
    this.#clearBillRefusal();
    this.#closeBillAction();
    this.billAction = { target, mode };
    this.billOutcome = "";
    this.billNote = "";
    this.billPin = "";
    this.billAttempted = false;
    this.billFormError = null;
    this.billFormErrorText = null;
    if (mode === "attest") {
      const { coordinator, scope } = draftScopeFor(this, {
        id: {},
        current: () => this.#billDraft(),
        snapshot: (value: BillDraft) => ({ ...value }),
        equal: (a, b) => a.outcome === b.outcome && a.note === b.note && a.pin === b.pin,
        restore: () => {},
      });
      this.#billLeave = coordinator;
      this.#billScope = scope;
    } else this.#billLeave = leaveCoordinatorFor(this);
  }

  #billOutcomeText(
    answer: BillRecoveryOutcome | { outcome: TenderRefundView["state"] },
    kind: BillTarget["kind"],
  ): string | null {
    if (kind === "tender" && (answer.outcome === "completed" || answer.outcome === "failed"))
      return t(
        answer.outcome === "completed" ? "payments.tender.completed" : "payments.tender.failed",
      );
    switch (answer.outcome) {
      case "received":
        return t("payments.bill.received");
      case "not_charged":
        return t("payments.bill.not_charged");
      case "completed":
        return t("payments.bill.completed");
      case "failed":
        return t("payments.bill.failed");
      default:
        return null;
    }
  }

  async #checkBill(): Promise<void> {
    const action = this.billAction;
    if (action === null || this.billBusy) return;
    this.renderRoot
      .querySelector<WtDialog>("[data-test=bill-check-dialog]")
      ?.closeAfter("security");
    this.billAction = null;
    this.billBusy = true;
    this.billResult = null;
    const target = action.target;
    const { list } = this.#billList(target);
    const pressed = (this.pressedCheck = pressedCheck(list, target.row));
    const operation = (this.#billOperation = {});
    const current = () => this.isConnected && this.#billOperation === operation;
    try {
      const answer =
        target.kind === "payment"
          ? await this.api.resolveStuckBillPayment(target.row.billPaymentId)
          : target.kind === "refund"
            ? await this.api.resolveStuckBillRefund(target.row.refundId)
            : await this.api.resolveStuckTenderRefund(target.row.id);
      if (!current()) return;
      const message = this.#billOutcomeText(answer, target.kind);
      this.billResult = {
        list: list.name,
        text: `${this.#billOrder(target.row)}: ${message ?? t("payments.bill.check_failed")}`,
        refused: message === null,
      };
      this.pressedCheck = message === null ? { ...pressed, answered: true } : null;
    } catch (error) {
      if (!current()) return;
      this.billResult = {
        list: list.name,
        text: `${this.#billOrder(target.row)}: ${billRefusalText(error)}`,
        refused: true,
        permission: refusedPermission(error),
      };
      this.pressedCheck = keptAfterCheck(pressed, error);
    }
    this.#billOperation = undefined;
    this.billBusy = false;
    await this.#refresh(true);
  }

  async #attestBill(): Promise<void> {
    const action = this.billAction;
    if (action === null || action.mode !== "attest" || this.billBusy) return;
    const outcome = this.billOutcome;
    const note = this.billNote.trim();
    const pin = this.billPin;
    const scope = this.#billScope;
    if (saveActionState(scope).unchanged) return;
    const operation = {};
    this.billAttempted = true;
    this.billFormError = null;
    this.billFormErrorText = null;
    if (!outcome || !note || !pin) {
      this.#focusFirstInvalid("[data-test=bill-attest-dialog]");
      return;
    }
    this.#billOperation = operation;
    this.billBusy = true;
    try {
      const target = action.target;
      const answer =
        target.kind === "payment"
          ? await this.api.attestStuckBillPayment(target.row.billPaymentId, {
              outcome: outcome as "received" | "failed",
              note,
              pin,
            })
          : target.kind === "refund"
            ? await this.api.attestStuckBillRefund(target.row.refundId, {
                outcome: outcome as "completed" | "failed",
                note,
                pin,
              })
            : await this.api.attestStuckTenderRefund(target.row.id, {
                outcome: outcome as "completed" | "failed",
                note,
                pin,
              });
      if (!this.isConnected || this.billAction !== action) return;
      scope?.commit({ outcome, note, pin });
      const message = this.#billOutcomeText(answer, target.kind);
      this.billResult = {
        list: this.#billList(target).list.name,
        text: `${this.#billOrder(target.row)}: ${message ?? t("payments.bill.check_failed")}`,
        refused: message === null,
      };
      if (!scope?.isDirty()) {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=bill-attest-dialog]")
          ?.closeAfter("saved");
        this.#closeBillAction();
      }
      await this.#loadBillRecovery(true);
    } catch (failed) {
      const { list, gone } = this.#billList(action.target);
      const error = await afterLostReply(failed, list, action.target.row, gone);
      if (!this.isConnected || this.billAction !== action) return;
      const code = codeOf(error);
      if (
        code === "tender.refund_not_stuck" ||
        code === "tender.refund_not_found" ||
        code === "bill.payment_not_stuck" ||
        code === "bill.refund_not_stuck" ||
        code === "bill.payment_not_found" ||
        code === "bill.refund_not_found" ||
        code === "authorization.not_permitted"
      ) {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=bill-attest-dialog]")
          ?.closeAfter("security");
        this.#closeBillAction();
        this.billResult = {
          list: list.name,
          text: `${this.#billOrder(action.target.row)}: ${billRefusalText(error)}`,
          refused: true,
          permission: refusedPermission(error),
          recording: true,
        };
        await this.#loadBillRecovery(true);
      } else {
        this.billFormError = code;
        this.billFormErrorText = billRefusalText(error);
      }
    } finally {
      if (this.#billOperation === operation) {
        this.#billOperation = undefined;
        this.billBusy = false;
      }
    }
    if (this.#billPinRefused()) this.#focusFirstInvalid("[data-test=bill-attest-dialog]");
  }

  #openHeldAction(row: HeldPaymentRow): void {
    if (this.billBusy) return;
    this.#clearBillRefusal();
    this.#closeHeldAction();
    this.heldAction = row;
    const { coordinator, scope } = draftScopeFor(this, {
      id: {},
      current: () => this.#heldDraft(),
      snapshot: (value: BillDraft) => ({ ...value }),
      equal: (a, b) => a.outcome === b.outcome && a.note === b.note && a.pin === b.pin,
      restore: () => {},
    });
    this.#heldLeave = coordinator;
    this.#heldScope = scope;
  }

  async #recordHeld(): Promise<void> {
    const row = this.heldAction;
    if (row === null || this.billBusy) return;
    const scope = this.#heldScope;
    if (saveActionState(scope).unchanged) return;
    const outcome = this.heldOutcome;
    const note = this.heldNote.trim();
    const pin = this.heldPin;
    this.#heldFeedback.press("refusal");
    if (!outcome || !pin) {
      this.#focusHeldError();
      return;
    }
    const operation = {};
    this.#billOperation = operation;
    this.billBusy = true;
    const order = this.#heldOrder(row);
    try {
      await this.api.recordHeldOutcome(row.paymentId, {
        outcome: outcome as HeldOutcome,
        ...(note ? { note } : {}),
        pin,
      });
      if (!this.isConnected || this.heldAction !== row) return;
      scope?.commit({ outcome, note, pin });
      const text = `${order}: ${t("payments.held.recorded")}`;
      this.billResult = { list: this.#heldPayments.name, text, refused: false };
      if (!scope?.isDirty()) {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
          ?.closeAfter("saved");
        this.#closeHeldAction();
      }
      await this.#loadBillRecovery(true);
    } catch (failed) {
      const error = await afterLostReply(failed, this.#heldPayments, row, "payment.hold_not_found");
      if (!this.isConnected || this.heldAction !== row) return;
      const code = codeOf(error);
      if (code === "payment.hold_not_found" || code === "payment.hold_already_recorded") {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
          ?.closeAfter("security");
        this.#closeHeldAction();
        const text = `${order}: ${codeMessage(code)}`;
        this.billResult = { list: this.#heldPayments.name, text, refused: true };
        await this.#loadBillRecovery(true);
      } else {
        const named = (error as { params?: { field?: unknown } } | null)?.params?.field;
        const field: HeldField | null =
          code === "pin.invalid" || code === "pin.throttled"
            ? "pin"
            : code === "management.request_invalid" && (named === "outcome" || named === "note")
              ? named
              : null;
        this.heldRefusal = { text: codeMessage(code), field };
        this.#heldFeedback.newRefusal("refusal");
      }
    } finally {
      if (this.#billOperation === operation) {
        this.#billOperation = undefined;
        this.billBusy = false;
      }
    }
    if (this.#visibleHeldRefusal()?.field) this.#focusHeldError();
  }

  #visibleHeldRefusal() {
    return this.#heldFeedback.shows("refusal") ? this.heldRefusal : null;
  }

  #focusHeldError(): void {
    const dialog = this.renderRoot.querySelector("[data-test=held-outcome-dialog]");
    if (dialog) void this.#heldFeedback.focus(dialog);
  }

  #heldErrors(): Partial<Record<HeldField, string>> {
    const errors: Partial<Record<HeldField, string>> = {};
    if (this.#heldFeedback.attempted) {
      if (!this.heldOutcome) errors.outcome = EMPTY_REQUIRED;
      if (!this.heldPin) errors.pin = EMPTY_REQUIRED;
    }
    const refusal = this.#visibleHeldRefusal();
    if (refusal?.field) errors[refusal.field] = refusal.text;
    return errors;
  }

  #billPinRefused(): boolean {
    return this.billFormError === "pin.invalid" || this.billFormError === "pin.throttled";
  }

  /** The attestation's own checks, once submitted. */
  #billChecks(): Partial<Record<"outcome" | "note" | "pin", string>> {
    const errors: Partial<Record<"outcome" | "note" | "pin", string>> = {};
    if (!this.billAttempted) return errors;
    if (!this.billOutcome) errors.outcome = EMPTY_REQUIRED;
    if (!this.billNote.trim()) errors.note = EMPTY_REQUIRED;
    if (!this.billPin) errors.pin = EMPTY_REQUIRED;
    return errors;
  }

  /** Once the dialog has rendered its field messages, focuses the first invalid field in it. */
  #focusFirstInvalid(dialog: string): void {
    void this.updateComplete.then(() => {
      const root = this.shadowRoot!.querySelector(dialog);
      if (root) void focusFirstInvalid(root);
    });
  }

  #billProviderState(state: string | null): string {
    if (state === "attempting") return t("payments.bill.state_attempting");
    if (state === "failed" || state === "voided") return t("payments.bill.state_failed");
    if (state === "captured" || state === "refunded" || state === "partially_refunded")
      return t("payments.bill.state_charged");
    if (state === "initiated") return t("payments.bill.state_started");
    return t("payments.bill.state_missing");
  }

  #billLink(id: string, text: string) {
    if (!this.canViewReport) return text;
    return html`<a href=${orderDetailPath(this.#url, "orders", id)}>${text}</a>`;
  }

  #renderBillRow(target: BillTarget): TemplateResult {
    if (target.kind === "payment" && target.row.partialRefund)
      return this.#renderPartialRow(target.row);
    const checking = isChecking(this.pressedCheck, target.row);
    if (target.kind === "tender")
      return html`<li class="stuck" data-test=${`tender-refund-${target.row.id}`}>
        <div class="stuck-body">
          <p class="stuck-order">
            ${this.#billLink(target.row.workingOrderId ?? target.row.saleId, this.#billOrder(target.row))}
          </p>
          <p>${t("payments.tender.intro")}</p>
          <dl class="stuck-details">
            <dt>${t("payments.bill.refund_reason")}</dt>
            <dd>${target.row.reason}</dd>
            <dt>${t("payments.stuck.provider")}</dt>
            <dd>
              ${target.row.provider ? this.#providerName(target.row.provider) : t("payments.bill.provider_unknown")}
            </dd>
            <dt>${t("payments.tender.reference")}</dt>
            <dd>${target.row.providerPaymentRef ?? t("payments.bill.provider_unknown")}</dd>
            <dt>${t("payments.tender.attempt")}</dt>
            <dd>${target.row.id}</dd>
            <dt>${t("payments.stuck.amount")}</dt>
            <dd>${formatMoney(billAmount(target), currentLocale())}</dd>
            <dt>${t("payments.stuck.started")}</dt>
            <dd>
              <time datetime=${target.row.createdAt}>${formatAlertTime(target.row.createdAt)}</time>
            </dd>
          </dl>
        </div>
        <wt-button
          variant="secondary"
          data-test=${`check-tender-refund-${target.row.id}`}
          aria-label=${`${t("payments.bill.check")}: ${this.#billOrder(target.row)}`}
          ?loading=${checking}
          ?disabled=${this.billBusy && !checking}
          @click=${() => this.#openBillAction(target, "check")}
          >${t("payments.bill.check")}</wt-button
        >
        <wt-button
          variant="secondary"
          data-test=${`attest-tender-refund-${target.row.id}`}
          aria-label=${`${t("payments.bill.attest")}: ${this.#billOrder(target.row)}`}
          ?disabled=${this.billBusy}
          @click=${() => this.#openBillAction(target, "attest")}
          >${t("payments.bill.attest")}</wt-button
        >
      </li>`;
    const id = target.kind === "payment" ? target.row.billPaymentId : target.row.refundId;
    const kind = target.kind === "payment" ? "bill-payment" : "bill-refund";
    const count =
      target.kind === "refund" && target.row.countedBy && target.row.countedAt
        ? refundCount(target.row.countedBy, target.row.countedAt, currentLocale())
        : null;
    return html`<li class="stuck" data-test=${`${kind}-${id}`}>
      <div class="stuck-body">
        <p class="stuck-order">
          ${this.#billLink(target.row.workingOrderId, this.#billOrder(target.row))}
        </p>
        <dl class="stuck-details">
          <dt>${t("payments.stuck.device")}</dt>
          <dd data-test="stuck-device">${sourceLabel(target.row)}</dd>
          <dt>${t("payments.stuck.provider")}</dt>
          <dd>
            ${target.row.provider ? this.#providerName(target.row.provider) : t("payments.bill.provider_unknown")}
          </dd>
          <dt>${t("payments.stuck.amount")}</dt>
          <dd>${formatMoney(billAmount(target), currentLocale())}</dd>
          ${
            target.kind === "payment"
              ? html`<dt>${t("payments.bill.provider_state")}</dt>
                  <dd>${this.#billProviderState(target.row.providerState)}</dd>`
              : html`<dt>${t("payments.bill.refund_reason")}</dt>
                  <dd>${target.row.reason}</dd>
                  <dt>${t("payments.bill.sent_at")}</dt>
                  <dd>
                    ${
                      target.row.sentAt
                        ? html`<time datetime=${target.row.sentAt}
                            >${formatAlertTime(target.row.sentAt)}</time
                          >`
                        : t("payments.bill.not_sent")
                    }
                  </dd>
                  <dt>${t("payments.bill.send_count")}</dt>
                  <dd>${target.row.sendCount}</dd>`
          }
          <dt>${t("payments.stuck.started")}</dt>
          <dd>
            <time
              datetime=${target.kind === "payment" ? target.row.startedAt : target.row.requestedAt}
              >${formatAlertTime(target.kind === "payment" ? target.row.startedAt : target.row.requestedAt)}</time
            >
          </dd>
        </dl>
        ${count ? html`<p>${count}</p>` : nothing}
      </div>
      ${
        count
          ? nothing
          : html`<wt-button
              variant="secondary"
              data-test=${`check-${kind}-${id}`}
              aria-label=${`${t("payments.bill.check")}: ${this.#billOrder(target.row)}`}
              ?loading=${checking}
              ?disabled=${this.billBusy && !checking}
              @click=${() => this.#openBillAction(target, "check")}
              >${t("payments.bill.check")}</wt-button
            >`
      }
      <wt-button
        variant="secondary"
        data-test=${`attest-${kind}-${id}`}
        aria-label=${`${t("payments.bill.attest")}: ${this.#billOrder(target.row)}`}
        ?disabled=${this.billBusy}
        @click=${() => this.#openBillAction(target, "attest")}
        >${t("payments.bill.attest")}</wt-button
      >
    </li>`;
  }

  /** A list that could not reach the box is spoken for by the page's panel: it shows its heading,
   * over any rows it already has. */
  #renderCheckList<R>(
    list: Pick<CheckListRead, "name" | "failure" | "unreachable" | "loading" | "retry"> & {
      readonly rows: readonly R[] | null;
    },
    drawn: {
      subject: StringKey;
      heading: TemplateResult;
      row: (row: R) => TemplateResult;
      intro?: TemplateResult;
      empty?: TemplateResult;
    },
  ): TemplateResult | typeof nothing {
    if (!this.#checkLists.some(({ name }) => name === list.name)) return nothing;
    const rows = this.#shownRows(list);
    const content = rows?.length
      ? html`${drawn.intro}
          <ul class="stuck-list">
            ${repeat(rows, (row, index) => (list.name === "listAbandonedRefunds" ? index : checkRowId(row as CheckRow)), drawn.row)}
          </ul>`
      : list.rows && !list.failure
        ? (drawn.empty ?? nothing)
        : nothing;
    const ownFailure = list.unreachable ? null : list.failure;
    if (content === nothing && !list.failure) return nothing;
    return html`${drawn.heading}
    ${this.billResult?.list === list.name ? this.#refusalBox() : nothing}
    ${
      ownFailure
        ? html`<div class="load-error" data-test=${`load-error-${list.name}`}>
            ${dashboardReadNotice(ownFailure.error, () => list.retry(), t(drawn.subject), list.loading)}
          </div>`
        : nothing
    }
    ${content}`;
  }

  readonly #checkRefusals = new ListRefusalActions(this, "[data-test=bill-recovery]", () => {
    this.#clearBillRefusal();
    this.#focusPageIfNoChecks();
  });

  #refusalBox() {
    const { refused, text } = this.billResult!;
    return this.#checkRefusals.render(refused ? text : null, t("action.close"));
  }

  #focusPageIfNoChecks(): void {
    void this.updateComplete.then(() => {
      if (!this.renderRoot.querySelector("[data-test=bill-recovery]"))
        this.renderRoot.querySelector("h1")?.focus({ preventScroll: true });
    });
  }

  #renderBillRecovery(): TemplateResult | typeof nothing {
    const lists = this.#billLists;
    const pending = lists.some((list) => this.#shownRows<unknown>(list)?.length);
    const toCheck = lists.some(
      (list) => list !== this.#heldPayments && this.#shownRows<unknown>(list)?.length,
    );
    if (
      !pending &&
      !this.billResult &&
      this.refreshing === null &&
      !lists.some(({ failure }) => failure) &&
      this.canManageHardware
    )
      return nothing;
    const drawn = {
      listStuckBillPayments: this.#renderCheckList(this.#billPayments, {
        subject: "payments.bill.payments_load_failed",
        heading: html`<h3>${t("payments.bill.payments")}</h3>`,
        row: (row) => this.#renderBillRow({ kind: "payment", row }),
        empty: html`<div data-test="no-bill-payments">
          ${emptyReadMessage(t("payments.bill.no_payments"))}
        </div>`,
      }),
      listStuckBillRefunds: this.#renderCheckList(this.#billRefunds, {
        subject: "payments.bill.refunds_load_failed",
        heading: html`<h3>${t("payments.bill.refunds")}</h3>`,
        row: (row) => this.#renderBillRow({ kind: "refund", row }),
        empty: html`<div data-test="no-bill-refunds">
          ${emptyReadMessage(t("payments.bill.no_refunds"))}
        </div>`,
      }),
      listStuckTenderRefunds: this.#renderCheckList(this.#tenderRefunds, {
        subject: "payments.tender.load_failed",
        heading: html`<h3>${t("payments.tender.heading")}</h3>`,
        row: (row) => this.#renderBillRow({ kind: "tender", row }),
      }),
      listHeldPayments: this.#renderCheckList(this.#heldPayments, {
        subject: "payments.held.load_failed",
        heading: html`<h3>${t("payments.held.heading")}</h3>`,
        intro: html`<p>
          <a href=${guideHref("modules.resolve-held-payment")} target="_blank" rel="noopener"
            >${t("payments.held.guide")}</a
          >
        </p>`,
        row: (row) => this.#renderHeldRow(row),
      }),
    };
    return html`<section
      class="stuck-section ${pending ? "pending" : ""}"
      data-test="bill-recovery"
      aria-labelledby="bill-recovery-heading"
    >
      <h2 id="bill-recovery-heading">${t("payments.bill.heading")}</h2>
      ${toCheck ? html`<p>${t("payments.bill.intro")}</p>` : nothing}
      ${this.billResult && !this.billResult.refused ? html`<p data-test="bill-action-result" role="status">${this.billResult.text}</p>` : nothing}
      <div class="check-actions">
        <wt-button
          variant="secondary"
          data-test="refresh-bill-recovery"
          ?loading=${this.refreshing !== null}
          ?disabled=${this.billBusy}
          @click=${() => void this.#refresh(false)}
          >${t("payments.bill.refresh")}</wt-button
        >
        ${this.billResult?.permission && this.permissionContinuation ? html`<wt-button variant="secondary" data-test="bill-permission-sign-in" @click=${() => void signInInPlace(this.permissionContinuation!, this.billResult!.permission!, this.billResult!.recording ? "permission_sign_in.record_outcome" : "permission_sign_in.check_payment")}>${t("permission_sign_in.heading")}</wt-button>` : nothing}
      </div>
      ${this.billResult && drawn[this.billResult.list] === nothing ? this.#refusalBox() : nothing}
      ${drawn.listStuckBillPayments} ${drawn.listStuckBillRefunds} ${drawn.listStuckTenderRefunds}
      ${drawn.listHeldPayments === nothing ? nothing : html`<div data-test="held-payments">${drawn.listHeldPayments}</div>`}
    </section>`;
  }

  #heldOrder(row: HeldPaymentRow): string {
    const order = fill("payments.stuck.order", { number: String(row.orderNumber) });
    return row.label ? `${order} · ${row.label}` : order;
  }

  #heldOrderAndTime(row: HeldPaymentRow): string {
    const order = this.#heldOrder(row);
    return row.settledAt ? `${order} · ${formatAlertTime(row.settledAt)}` : order;
  }

  #heldOrderLine(row: HeldPaymentRow, link = false): TemplateResult {
    return html`<p class="stuck-order">
      ${link && !row.hiddenBill ? this.#billLink(row.workingOrderId, this.#heldOrder(row)) : this.#heldOrder(row)}${
        row.settledAt
          ? html` · <time datetime=${row.settledAt}>${formatAlertTime(row.settledAt)}</time>`
          : nothing
      }
    </p>`;
  }

  #renderHeldRow(row: HeldPaymentRow): TemplateResult {
    const order = this.#heldOrderAndTime(row);
    return html`<li class="stuck" data-test=${`held-payment-${row.paymentId}`}>
      <div class="stuck-body">
        ${this.#heldOrderLine(row, true)}
        <p class="held-amounts">
          ${fill("payments.held.amounts", {
            amount: formatMoney(row.amount, currentLocale()),
            provider: this.#providerName(row.provider),
            providerAmount: formatMoney(row.providerAmount, currentLocale()),
          })}
        </p>
      </div>
      <wt-button
        variant="secondary"
        data-test=${`record-held-${row.paymentId}`}
        aria-label=${`${t("payments.held.record")}: ${order}`}
        ?disabled=${this.billBusy}
        @click=${() => this.#openHeldAction(row)}
        >${t("payments.held.record")}</wt-button
      >
    </li>`;
  }

  #renderHeldDialog(): TemplateResult | typeof nothing {
    const row = this.heldAction;
    if (row === null) return nothing;
    const errors = this.#heldErrors();
    const refusal = this.#visibleHeldRefusal();
    const invalid = this.#heldFeedback.attempted && (!this.heldOutcome || !this.heldPin);
    const record = saveActionState(this.#heldScope);
    const bottom = this.#heldFeedback.message(
      { ...errors, refusal: refusal?.field === null ? refusal.text : undefined },
      new Set(Object.keys(errors)),
    );
    const provider = this.#providerName(row.provider);
    const change = (field: HeldField, value: string) => {
      if (!this.isConnected || this.heldAction !== row) return;
      if (field === "outcome") this.heldOutcome = value;
      else if (field === "note") this.heldNote = value;
      else this.heldPin = value;
      this.#heldScope?.changed();
      if ([null, field].includes(this.heldRefusal?.field ?? null))
        this.#heldFeedback.dismiss("refusal");
    };
    return html`<wt-dialog
      data-test="held-outcome-dialog"
      .open=${true}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=confirm-held-outcome]"))}
      .beforeClose=${this.#heldLeave ? this.#beforeHeldClose : undefined}
      ?dismissible=${!this.billBusy}
      heading=${t("payments.held.dialog_heading")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.billBusy && this.heldAction === row) this.#closeHeldAction();
      }}
    >
      ${this.#heldOrderLine(row)}
      <dl class="held-dialog-amounts">
        <dt>${t("payments.held.charged_here")}</dt>
        <dd>${formatMoney(row.amount, currentLocale())}</dd>
        <dt>${fill("payments.held.provider_paid", { provider })}</dt>
        <dd>${formatMoney(row.providerAmount, currentLocale())}</dd>
      </dl>
      <p>${t("payments.held.refunded_instruction")}</p>
      <p>${t("payments.held.put_on_bill_instruction")}</p>
      <wt-combobox
        class="bill-outcome"
        name="outcome"
        required
        data-test="held-outcome-outcome"
        label=${t("payments.held.outcome")}
        search="auto"
        placeholder=${t("payments.bill.choose_outcome")}
        .options=${[
          { value: "refunded_at_provider", label: t("payments.held.refunded_option") },
          { value: "put_on_bill", label: t("payments.held.put_on_bill_option") },
        ]}
        .value=${this.heldOutcome}
        error=${errors.outcome ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) =>
          change("outcome", event.detail.value)}
      ></wt-combobox>
      <wt-input
        name="note"
        data-test="held-outcome-note"
        label=${t("payments.held.note")}
        .value=${this.heldNote}
        .error=${errors.note ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => change("note", event.detail.value)}
      ></wt-input>
      <wt-input
        name="pin"
        type="password"
        .passwordVisibility=${{ ...passwordVisibility(), show: t("payments.bill.show_manager_pin"), hide: t("payments.bill.hide_manager_pin") }}
        autocomplete="off"
        required
        data-test="held-outcome-pin"
        label=${t("payments.bill.pin")}
        .value=${this.heldPin}
        .error=${errors.pin ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => change("pin", event.detail.value)}
      ></wt-input>
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.billBusy}
          @click=${() => void this.#requestHeldClose()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="confirm-held-outcome"
          variant=${record.variant}
          ?loading=${this.billBusy}
          ?disabled=${record.unchanged || invalid}
          @click=${() => void this.#recordHeld()}
          >${t("payments.held.confirm")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #renderBillDialog(): TemplateResult | typeof nothing {
    const action = this.billAction;
    if (action === null) return nothing;
    if (action.mode === "check")
      return html`<wt-dialog
        data-test="bill-check-dialog"
        .open=${true}
        heading=${t(action.target.kind === "tender" ? "payments.tender.check_heading" : "payments.bill.check_heading")}
        @wt-close=${() => {
          if (!this.billBusy) this.billAction = null;
        }}
      >
        <p>
          ${fill(action.target.kind === "tender" ? "payments.tender.check_body" : "payments.bill.check_body", { order: this.#billOrder(action.target.row) })}
        </p>
        <wt-form-actions slot="footer">
          <wt-button
            slot="cancel"
            variant="secondary"
            @click=${() => {
              this.billAction = null;
            }}
            >${t("action.cancel")}</wt-button
          >
          <wt-button data-test="confirm-bill-check" @click=${() => void this.#checkBill()}
            >${t("payments.bill.check")}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>`;
    const payment = action.target.kind === "payment";
    const checked = this.#billChecks();
    const errors = this.#billPinRefused()
      ? { ...checked, pin: codeMessage(this.billFormError!) }
      : checked;
    const invalid = Object.keys(checked).length > 0;
    const record = saveActionState(this.#billScope);
    const bottom = this.billFormError && !this.#billPinRefused() ? this.billFormErrorText : "";
    const change = (field: HeldField, value: string) => {
      if (!this.isConnected || this.billAction !== action) return;
      if (field === "outcome") this.billOutcome = value;
      else if (field === "note") this.billNote = value;
      else this.billPin = value;
      this.#billScope?.changed();
      if (field === "pin" || !this.#billPinRefused())
        this.billFormError = this.billFormErrorText = null;
    };
    return html`<wt-dialog
      data-test="bill-attest-dialog"
      .open=${true}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=confirm-bill-attest]"))}
      .beforeClose=${this.#billLeave ? this.#beforeBillClose : undefined}
      ?dismissible=${!this.billBusy}
      heading=${t("payments.bill.attest_heading")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.billBusy && this.billAction === action) this.#closeBillAction();
      }}
    >
      <p>${fill("payments.bill.attest_body", { order: this.#billOrder(action.target.row) })}</p>
      <wt-combobox
        class="bill-outcome"
        name="outcome"
        required
        data-test="bill-attest-outcome"
        label=${t("payments.bill.outcome")}
        search="auto"
        placeholder=${t("payments.bill.choose_outcome")}
        .options=${[
          {
            value: payment ? "received" : "completed",
            label: t(payment ? "payments.bill.received_option" : "payments.bill.completed_option"),
          },
          {
            value: "failed",
            label: t(
              payment
                ? "payments.bill.failed_payment_option"
                : "payments.bill.failed_refund_option",
            ),
          },
        ]}
        .value=${this.billOutcome}
        error=${errors.outcome ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => change("outcome", event.detail.value)}
      ></wt-combobox>
      <wt-input
        name="note"
        required
        data-test="bill-attest-note"
        label=${t("payments.bill.note")}
        .value=${this.billNote}
        .error=${errors.note ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => change("note", event.detail.value)}
      ></wt-input>
      <wt-input
        name="pin"
        type="password"
        .passwordVisibility=${{ ...passwordVisibility(), show: t("payments.bill.show_manager_pin"), hide: t("payments.bill.hide_manager_pin") }}
        autocomplete="off"
        required
        data-test="bill-attest-pin"
        label=${t("payments.bill.pin")}
        .value=${this.billPin}
        .error=${errors.pin ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => change("pin", event.detail.value)}
      ></wt-input>
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.billBusy}
          @click=${() => void this.#requestBillClose()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="confirm-bill-attest"
          variant=${record.variant}
          ?loading=${this.billBusy}
          ?disabled=${record.unchanged || invalid}
          @click=${() => void this.#attestBill()}
          >${t("payments.bill.attest")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #partialAmounts(row: StuckBillPaymentRow): string {
    const facts = row.partialRefund!;
    return fill("payments.partial.amounts", {
      captured: formatMoney(facts.captured, currentLocale()),
      refunded: formatMoney(facts.refunded, currentLocale()),
      remaining: formatMoney(facts.remaining, currentLocale()),
    });
  }

  #renderPartialRow(row: StuckBillPaymentRow): TemplateResult {
    const id = row.partialRefund!.paymentId;
    return html`<li class="stuck" data-test=${`partial-refund-${id}`}>
      <div class="stuck-body">
        <p class="stuck-order">${this.#billLink(row.workingOrderId, this.#billOrder(row))}</p>
        <p>${this.#providerName(row.provider!)} · ${this.#partialAmounts(row)}</p>
        ${row.billState === "failed" ? html`<p>${t("payments.partial.failed_link")}</p>` : nothing}
      </div>
      <wt-button
        variant="secondary"
        data-test=${`release-partial-${id}`}
        aria-label=${`${t("payments.partial.confirm")}: ${this.#billOrder(row)}`}
        ?disabled=${this.billBusy}
        @click=${() => {
          this.#clearBillRefusal();
          this.retainingPartial = false;
          this.confirmingPartial = row;
        }}
        >${t("payments.partial.confirm")}</wt-button
      >
      ${
        row.retention
          ? html`<wt-button
              variant="secondary"
              data-test=${`retain-partial-${id}`}
              ?disabled=${this.billBusy}
              @click=${() => {
                this.#clearBillRefusal();
                this.retainingPartial = true;
                this.confirmingPartial = row;
              }}
              >${t("payments.partial.retain")}</wt-button
            >`
          : nothing
      }
    </li>`;
  }

  async #releasePartial(): Promise<void> {
    const row = this.confirmingPartial;
    if (!row || this.billBusy) return;
    const retain = this.retainingPartial;
    this.confirmingPartial = null;
    this.billBusy = true;
    this.billResult = null;
    const operation = (this.#billOperation = {});
    const current = () => this.isConnected && this.#billOperation === operation;
    try {
      if (retain && row.retention) {
        const { remaining, applied, tip } = row.retention;
        await this.api.retainPartialRefund(row.partialRefund!.paymentId, {
          remaining,
          applied,
          tip,
        });
      } else await this.api.releasePartialRefund(row.partialRefund!.paymentId);
      if (!current()) return;
      this.billResult = {
        list: this.#billPayments.name,
        text: `${this.#billOrder(row)}: ${t(retain ? "payments.partial.retained" : "payments.partial.released")}`,
        refused: false,
      };
    } catch (error) {
      if (!current()) return;
      this.billResult = {
        list: this.#billPayments.name,
        text: `${this.#billOrder(row)}: ${codeOf(error) === "payment.outcome_unknown" ? ((error as { params?: { reason?: unknown } }).params?.reason === "refund_reference_missing" ? t("payments.partial.reference_missing") : t(retain ? "payments.partial.retain_unconfirmed" : "payments.partial.unconfirmed")) : paymentRefusalText(error)}`,
        refused: true,
      };
    }
    try {
      await this.#loadBillRecovery(true);
    } finally {
      if (current()) {
        this.billBusy = false;
        this.#billOperation = undefined;
      }
    }
  }

  #renderPartialDialog(): TemplateResult | typeof nothing {
    const row = this.confirmingPartial;
    if (!row) return nothing;
    const retain = this.retainingPartial;
    const title = t(retain ? "payments.partial.retain" : "payments.partial.confirm");
    return html`<wt-dialog
      data-test="partial-refund-dialog"
      .open=${true}
      heading=${title}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.confirmingPartial = null;
      }}
    >
      <p>${this.#billOrder(row)}</p>
      <p>${this.#partialAmounts(row)}</p>
      <p>
        ${
          retain && row.retention
            ? fill("payments.partial.retain_instructions", {
                applied: formatMoney(row.retention.applied, currentLocale()),
                tip: formatMoney(row.retention.tip, currentLocale()),
                outstanding: formatMoney(row.retention.outstanding, currentLocale()),
              })
            : fill("payments.partial.instructions", {
                provider: this.#providerName(row.provider!),
                remaining: formatMoney(row.partialRefund!.remaining, currentLocale()),
              })
        }
      </p>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="cancel-partial-refund"
          @click=${() => {
            this.confirmingPartial = null;
          }}
          >${t("action.cancel")}</wt-button
        >
        <wt-button data-test="confirm-partial-refund" @click=${() => void this.#releasePartial()}
          >${title}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #startAddReader(): void {
    if (this.providers === undefined || this.#listQueries.failing("listPaymentProviders")) return;
    this.#readerRefusals.clear();
    const connected = this.providers.filter((provider) => provider.state === "connected");
    if (connected.length === 1) void this.#onAddReader(connected[0]!.providerId);
    else if (connected.length > 1) this.choosingProvider = true;
  }

  #providersLoaded(): boolean {
    return this.providers !== undefined && !this.#listQueries.failing("listPaymentProviders");
  }

  #noProviderConnected(): boolean {
    return (
      this.#providersLoaded() && !this.providers!.some((provider) => provider.state === "connected")
    );
  }

  /** Try again clears the error at once, but the slot stays failing until the new read answers. */
  #readersRetrying(): boolean {
    return this.readersLoadError === null && this.#readerQueries.failing("listReaders");
  }

  #needsCardProvider(): boolean {
    return (
      this.#noProviderConnected() &&
      this.readers?.length === 0 &&
      this.readersLoadError === null &&
      !this.#readersRetrying()
    );
  }

  #renderAddReader(): TemplateResult | typeof nothing {
    const loaded = this.#providersLoaded();
    if (this.#needsCardProvider()) return nothing;
    if (this.#noProviderConnected()) return connectProviderButton("secondary");
    return html`<wt-button
      data-test="add-reader"
      variant=${!loaded || this.busy ? "secondary" : "primary"}
      ?disabled=${!loaded || this.busy}
      @click=${() => this.#startAddReader()}
      >${t("payments.add_reader")}</wt-button
    >`;
  }

  #renderProviderChoice(): TemplateResult | typeof nothing {
    if (!this.choosingProvider) return nothing;
    return html`<wt-dialog
      data-test="choose-reader-provider"
      .open=${true}
      heading=${t("payments.choose_provider")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        void this.#closeProviderChoice("add-reader");
      }}
    >
      <div class="reader-tools">
        ${(this.providers ?? [])
          .filter((provider) => provider.state === "connected")
          .map(
            (provider) =>
              html`<wt-button
                data-test="add-reader-${provider.providerId}"
                @click=${() => {
                  this.choosingProvider = false;
                  void this.#onAddReader(provider.providerId);
                }}
                >${this.#providerName(provider.providerId)}</wt-button
              >`,
          )}
      </div>
      <wt-form-actions slot="footer"
        ><wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => void this.#closeProviderChoice("add-reader")}
          >${t("action.cancel")}</wt-button
        ></wt-form-actions
      >
    </wt-dialog>`;
  }

  /** Cancel and a live update remove the chooser without closing it, so the dialog hands no focus
   * back. */
  async #closeProviderChoice(focus: "add-reader" | "connect-provider"): Promise<void> {
    this.choosingProvider = false;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(`[data-test=${focus}]`)?.focus();
  }

  #renderPairReader(): TemplateResult | typeof nothing {
    const id = this.addingId;
    const panel = id === null ? undefined : this.#panelFor(id);
    if (!panel) return nothing;
    const opening = this.#pairOpening;
    const current = () => this.isConnected && this.addingId === id && this.#pairOpening === opening;
    return html`<div class="panel-slot" data-test="add-reader-dialog-${id}">
      ${panel.renderAddReader({
        request: this.request,
        onAdded: (reader) => {
          if (current()) this.#pairedReaders.push(reader);
          if (this.isConnected) void this.#load();
        },
        onClose: () => {
          if (!current()) return;
          this.addingId = null;
          if (this.#pairedReaders.length > 0) this.#showNextPairedReader(id!);
          else void this.#onAddReader(id!);
        },
      })}
    </div>`;
  }

  readonly #prepareReader = (reader: ReaderRow) =>
    this.onboardingIntent === "prepare" &&
    reader.provider === "sumup" &&
    reader.active &&
    reader.canEnable;

  readonly #canTestReader = (reader: ReaderRow) =>
    this.#prepareReader(reader) &&
    this.providers?.some(
      ({ providerId, state }) => providerId === reader.provider && state === "connected",
    ) === true;

  #statusKey(reader: ReaderRow): ReaderStatusKey {
    if (!reader.active) return reader.canEnable ? "unavailable" : "unpaired";
    const status = this.statuses.get(reader.id);
    if (status === undefined) return "loading";
    if (status === "connection.timed_out") return "timed_out";
    if (typeof status === "string" || status.unreachable) return "unknown";
    if (status.pairingStatus === "processing") return "processing";
    return status.online ? "online" : "offline";
  }

  readonly #readerHref = (reader: ReaderRow, editor?: "details") => {
    const view = this.#url.read("view");
    const list = view === null ? "/payments" : `/payments/view/${encodePathSegment(view)}`;
    return `${list}/reader/${encodePathSegment(reader.id)}${editor === "details" ? "/editor/details" : ""}`;
  };

  #readerList() {
    return readerListPresentation({
      readers: this.readers ?? [],
      showProvider:
        (this.providers?.filter((provider) => provider.state === "connected").length ?? 0) > 1,
      busy: this.busy,
      statusKey: (reader) => this.#statusKey(reader),
      status: (reader) => this.statuses.get(reader.id),
      providerName: (providerId) => this.#providerName(providerId),
      href: this.#readerHref,
      onEdit: (reader, link) => void this.#openFromList(reader, rowMenuTrigger(link)),
      canTest: this.#canTestReader,
      hasTest: (reader) => this.heldTests.has(reader.id),
      onTest: (reader, button) => {
        this.readerTest = { reader, opener: rowMenuTrigger(button) };
      },
      onDetails: (reader, link) => void this.#openFromList(reader, rowMenuTrigger(link), true),
      onLabel: (reader, window, opener) => {
        this.#labelWindow = window;
        this.#labelOpener = opener;
        this.labelReader = reader;
      },
      onRemove: (reader, event) => this.#openDelete(reader, event),
    });
  }

  #renderDiscovery(): TemplateResult | typeof nothing {
    if (this.discoveringId === null) return nothing;
    const version = this.#discoveryVersion;
    const bottom = this.dialogError ? codeMessage(this.dialogError) : "";
    const providerId = this.discoveringId;
    const provider = { provider: this.#providerName(providerId) };
    const firstAddable = this.available?.find((reader) => reader.status !== "added");
    const serial = (reader: AvailableReader) =>
      reader.serial ? [fill("payments.reader_serial", { serial: reader.serial })] : [];
    return html`<wt-dialog
      data-test="reader-discovery"
      form-width
      .open=${true}
      .dismissible=${!this.busy}
      .beforeClose=${this.#discoveryScopes.size ? this.#beforeDiscoveryClose : undefined}
      heading=${t("payments.discovery_heading")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (version === this.#discoveryVersion) this.#closeDiscovery();
      }}
    >
      <wt-help-tooltip
        slot="help"
        mode="help-mode"
        aria-label=${fill("help.badge_label", { part: t("payments.discovery_heading") })}
        guide-href=${guideHref("card-readers.add-reader")}
        guide-label=${t("help.guide_link")}
        >${t("payments.add_reader_help")}</wt-help-tooltip
      >
      <div>
        <p class="discovery-label">${fill("payments.discovery_intro", provider)}</p>
        ${
          this.listingFailure
            ? dashboardReadNotice(
                this.listingFailure.error,
                () => this.#onAddReader(providerId),
                fill("payments.discovery_failed", provider),
              )
            : this.available === undefined
              ? this.#discoveryRead.render()
              : this.available.length === 0
                ? html`<wt-card
                    >${emptyReadMessage(fill("payments.discovery_empty", provider))}</wt-card
                  >`
                : this.available.map(
                    (reader) =>
                      html`<div
                        class="discovery-row ${reader.status === "added" ? "added" : reader.status === "available" ? "new" : ""}"
                        data-test=${`discovery-row-${reader.providerRef}`}
                      >
                        <div class="discovery-reader">
                          ${
                            reader.status !== "available"
                              ? html`<p>
                                    <strong>${reader.name}</strong
                                    >${serial(reader).map((part) => ` · ${part}`)}
                                  </p>
                                  <p class="discovery-note">
                                    ${t(reader.status === "added" ? "payments.already_added" : "payments.reader_retained")}
                                  </p>`
                              : html`<wt-input
                                    name="reader-name"
                                    required
                                    label=${t("payments.reader_col_name")}
                                    data-test=${`name-${reader.providerRef}`}
                                    .value=${this.drafts[reader.providerRef] ?? reader.name}
                                    .error=${this.#nameInvalid(reader.providerRef) ? EMPTY_REQUIRED : ""}
                                    ?disabled=${this.busy}
                                    @keydown=${(event: KeyboardEvent) => submitOnEnter(event, (event.currentTarget as HTMLElement).closest(".discovery-row")!.querySelector("wt-button"))}
                                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                                      if (
                                        !this.isConnected ||
                                        !(event.currentTarget as HTMLElement).isConnected ||
                                        version !== this.#discoveryVersion
                                      )
                                        return;
                                      this.drafts = {
                                        ...this.drafts,
                                        [reader.providerRef]: event.detail.value,
                                      };
                                      this.#discoveryScopes.get(reader.providerRef)?.changed();
                                    }}
                                  ></wt-input>
                                  <p class="discovery-note">
                                    ${[
                                      ...(reader.model ? [modelName(reader.model)] : []),
                                      ...serial(reader),
                                      t("payments.reader_not_in_waitron"),
                                    ].join(" · ")}
                                  </p>`
                          }
                        </div>
                        ${
                          reader.status === "added"
                            ? nothing
                            : html`<wt-button
                                data-test=${`adopt-${reader.providerRef}`}
                                variant=${reader === firstAddable ? "primary" : "secondary"}
                                ?disabled=${this.busy || this.#nameInvalid(reader.providerRef)}
                                @click=${() => void this.#adopt(reader)}
                                >${t("action.add")}</wt-button
                              >`
                        }
                      </div>`,
                  )
        }
      </div>
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="cancel-discovery"
          ?disabled=${this.busy}
          @click=${() => void this.#requestDiscoveryClose()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant="secondary"
          data-test="pair-new-reader"
          ?disabled=${this.busy}
          @click=${() => void this.#pairNew()}
          >${t("payments.pair_new")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #renderEditor(): TemplateResult | typeof nothing {
    if (this.editor === null) return nothing;
    const editor = this.editor;
    const { reader } = editor;
    const listed = this.readers?.find(({ id }) => id === reader.id) ?? reader;
    const invalid = this.editAttempted && !this.editName.trim();
    const save = saveActionState(this.#editScope);
    const bottom = this.dialogError ? codeMessage(this.dialogError) : "";
    return html`<wt-dialog
      data-test="reader-editor"
      .open=${true}
      .dismissible=${!this.busy}
      .beforeClose=${this.#readerLeave ? this.#beforeEditorClose : undefined}
      heading=${fill("payments.edit_named", { name: reader.name })}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.editor === editor) void this.#closeEditor();
      }}
    >
      <wt-input
        name="reader-name"
        required
        data-test="edit-reader-name"
        label=${t("payments.reader_col_name")}
        .value=${this.editName}
        .error=${invalid ? EMPTY_REQUIRED : ""}
        ?disabled=${this.busy}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=save-reader]"))}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (
            !this.isConnected ||
            !(event.currentTarget as HTMLElement).isConnected ||
            this.editor !== editor
          )
            return;
          this.editName = event.detail.value;
          this.#editScope?.changed();
        }}
      ></wt-input>
      ${readerOwnSlip(this.editOwnSlip, this.busy, (checked, control) => {
        if (!this.isConnected || !control.isConnected || this.editor !== editor) return;
        this.editOwnSlip = checked;
        this.#editScope?.changed();
      })}
      ${readerUsedBy(listed, this.canChangeProfiles)}
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="close-reader-editor"
          ?disabled=${this.busy}
          @click=${() => void this.#requestEditorClose()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save-reader"
          variant=${save.variant}
          ?disabled=${this.busy || invalid || save.unchanged}
          @click=${() => void this.#saveEditor()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  @state() private backupAudit?: symbol;
  @state() private auditUnreachable = false;
  readonly #auditConnection = (failed: boolean) => {
    this.auditUnreachable = failed;
  };

  override willUpdate(): void {
    if (!this.canManageHardware) {
      this.backupAudit = undefined;
      this.auditUnreachable = false;
    }
  }

  async #toggleBackupAudit(event: CustomEvent<{ open: boolean }>): Promise<void> {
    const section = event.currentTarget as HTMLElementTagNameMap["wt-disclosure"];
    if (event.target !== section) return;
    if (event.detail.open) {
      this.auditUnreachable = false;
      this.backupAudit = Symbol();
      return;
    }
    const audit = this.backupAudit;
    await section.whenSettled();
    if (!section.open && this.backupAudit === audit) {
      this.backupAudit = undefined;
      this.auditUnreachable = false;
    }
  }

  override render(): TemplateResult {
    if (this.surface === "checks")
      return html`<h1 tabindex="-1">${t("payments.checks_title")}</h1>
        ${this.#renderChecks()}`;
    return html`<div class="heading">
        <h1 tabindex="-1">${t("nav.payments")}</h1>
        ${this.#renderAddReader()}
      </div>
      ${this.#renderReaders()}`;
  }

  #renderCheckLists(): TemplateResult | typeof nothing {
    const lists = this.#checkLists;
    const unreachable = lists.filter((list) => list.unreachable);
    const shapes = this.#checksWaiting ? this.#checksFirstRead.render("checks-loading") : nothing;
    const anything = this.billResult || lists.some(({ rows, failure }) => failure || rows?.length);
    if (shapes !== nothing && !anything && !this.auditUnreachable) return shapes;
    const abandoned = this.#renderCheckList(this.#abandonedRefunds, {
      subject: "payments.abandoned.load_failed",
      heading: html`<h2>${t("payments.abandoned.title")}</h2>`,
      row: (row) =>
        html`<li class="stuck">
          ${row.settledAt ? html`<time datetime=${row.settledAt}>${formatAlertTime(row.settledAt)}</time>` : nothing}
          <p>
            ${row.hiddenBill ? row.paymentRef : this.#billLink(row.workingOrderId, row.paymentRef)}
            · ${row.externalRef ?? ""} · ${formatMoney(row.amount, currentLocale())}
          </p>
          <p>
            ${t(row.outcome === "confirmed" ? "payments.abandoned.confirmed" : "payments.abandoned.unconfirmed")}
          </p>
        </li>`,
    });
    return html`
      ${
        unreachable.length || this.auditUnreachable
          ? html`<div class="load-error" data-test="bill-load-error">
              ${dashboardReadNotice(
                { code: "connection.failed" },
                this.#retryUnreachable.start,
                undefined,
                this.#retryUnreachable.out || unreachable.some(({ loading }) => loading),
              )}
            </div>`
          : nothing
      }
      ${this.#renderBillRecovery()}
      ${abandoned === nothing ? nothing : html`<section data-test="abandoned-refunds">${abandoned}</section>`}
      ${shapes}
    `;
  }

  #renderChecks(): TemplateResult {
    return html`
      ${this.#renderCheckLists()}
      ${
        this.canManageHardware
          ? html`<wt-disclosure
              heading=${t("payments.backup.title")}
              @wt-toggle=${this.#toggleBackupAudit}
            >
              ${
                this.backupAudit === undefined
                  ? nothing
                  : keyed(
                      this.backupAudit,
                      html`<dashboard-backup-audit
                        .onConnectionFailure=${this.#auditConnection}
                        .api=${this.api}
                      ></dashboard-backup-audit>`,
                    )
              }
            </wt-disclosure>`
          : nothing
      }
      ${this.#renderPartialDialog()} ${keyed(this.billAction, this.#renderBillDialog())}
      ${keyed(this.heldAction, this.#renderHeldDialog())}
    `;
  }

  readonly #readerRefusals = new ListRefusalActions(this, '[data-test="readers-section"]', () => {
    this.errorKey = null;
  });

  #renderReaders(): TemplateResult {
    const readerConnection = isUnreachableReadError(this.readersLoadError?.error);
    const providers = this.#listQueries.failure("listPaymentProviders");
    const failed = [providers, this.#listQueries.failure("listReaderHolders")];
    const refusalRead = failed.find((read) => read && !isUnreachableReadError(read.error));
    const unreachable =
      this.machinesUnreachable || failed.some((read) => isUnreachableReadError(read?.error));
    const error = this.errorKey;
    const needsProvider = this.#needsCardProvider();
    const refusal = this.#readerRefusals.render(
      error === "payments.linked_reader_missing" ? t(error) : error && codeMessage(error),
      t("action.close"),
      needsProvider ? undefined : "row-refusal",
    );
    return html`
      ${
        this.simulatedCardPayments === true
          ? html`<p class="banner" data-test="simulator-banner" role="status">
              ${t(this.readers?.some(this.#canTestReader) ? "payments.reader_test_banner" : "payments.simulator_banner")}
            </p>`
          : nothing
      }
      ${
        !readerConnection && unreachable
          ? dashboardReadNotice({ code: "connection.failed" }, () => this.#retryReaderReads(true))
          : nothing
      }
      ${
        refusalRead
          ? dashboardReadNotice(
              refusalRead.error,
              readerConnection || unreachable ? undefined : () => this.#load(true),
              t(
                refusalRead === providers
                  ? "payments.providers_load_failed"
                  : "payments.reader_tills_load_failed",
              ),
            )
          : nothing
      }
      ${needsProvider ? html`${refusal}${cardProviderNeeded()}` : this.#renderReaderTable(refusal)}
      <dashboard-other-card-machines
        .api=${this.api}
        .onConnectionFailure=${(failed: boolean) => {
          this.machinesUnreachable = failed;
        }}
        .sumUpConnected=${
          this.providers === undefined || this.#listQueries.failing("listPaymentProviders")
            ? undefined
            : this.providers.some((p) => p.providerId === "sumup" && p.state === "connected")
        }
      ></dashboard-other-card-machines>
      ${this.#renderProviderChoice()} ${this.#renderPairReader()}
      ${keyed(this.#discoveryVersion, this.#renderDiscovery())}
      ${
        this.profileAssignment === null
          ? nothing
          : keyed(
              this.profileAssignment,
              html`<dashboard-equipment-profile-picker
                .assignment=${this.profileAssignment}
                @equipment-profiles-add-another=${() => {
                  this.#addAnother = true;
                }}
                @equipment-profiles-closed=${() => this.#onProfilesClosed()}
              ></dashboard-equipment-profile-picker>`,
            )
      }
      ${keyed(this.editor, this.#renderEditor())}
      ${
        this.readerTest
          ? keyed(
              this.readerTest,
              html`<dashboard-reader-check-dialog
                .reader=${this.readerTest.reader}
                .offline=${this.#statusKey(this.readerTest.reader) !== "online" || !this.#canTestReader(this.readerTest.reader)}
                .opener=${this.readerTest.opener ?? null}
                .api=${this.api}
                @reader-check-close=${() => {
                  this.readerTest = undefined;
                }}
              ></dashboard-reader-check-dialog>`,
            )
          : nothing
      }
      ${keyed(this.detailsReader, this.#renderDetails())}
      ${this.#deleteDialog.render("delete-reader-dialog", this.#readerDeleteCopy())}
      ${readerDeletedNotice(this.deletedReader, () => {
        this.deletedReader = null;
      })}
      ${
        this.labelReader === null
          ? nothing
          : equipmentLabelWindow(this.#labelWindow, {
              kind: "reader",
              item: this.labelReader,
              api: this.api,
              opener: this.#labelOpener,
              close: () => {
                this.labelReader = null;
              },
            })
      }
    `;
  }

  #renderReaderTable(refusal: TemplateResult | typeof nothing): TemplateResult {
    const { columns, phoneRow } = this.#readerList();
    return html`<section data-test="readers-section">
      <wt-data-table
        noMatchesMessage=${tableNoMatches()}
        filterSearchPlaceholder=${t("categories.combobox_search")}
        filterNoResultsLabel=${t("categories.combobox_no_results")}
        filtersLabel=${t("table.filters")}
        filteredColumnLabel=${t("table.filtered_column")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        aria-label=${t("nav.payments")}
        searchable
        searchLabel=${t("payments.readers_search")}
        searchPlaceholder=${t("payments.readers_search_hint")}
        viewKey="waitron.payments.readers.table"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        .rows=${this.readers ?? []}
        .columns=${columns}
        .phoneRow=${phoneRow}
        .phoneRowLabel=${t("payments.reader_col_summary")}
        .rowKey=${(reader: ReaderRow) => reader.id}
        .rowHref=${this.#readerHref}
        .rowClick=${(reader: ReaderRow, opener: HTMLElement) => {
          if (!this.busy) void this.#openFromList(reader, opener);
        }}
        .rowClickLabel=${(reader: ReaderRow) => `${t("action.edit")}: ${reader.name}`}
        .emptyMessage=${this.readers?.length ? tableNoMatches() : t("payments.readers_empty")}
        .loading=${
          this.readersLoadError === null &&
          (this.readers === undefined || (this.readers.length === 0 && this.#readersRetrying()))
        }
        .loadingMessage=${t("payments.readers_loading")}
        .readError=${readerListReadError(this.readersLoadError, this.#retryReaders)}
        >${refusal}</wt-data-table
      >
      ${readerListNote(this.readers ?? [])}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-payments-screen": PaymentsScreen;
  }
}
