import { FirstListRead } from "../widgets/first-list-read.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-card.js";
import type { TenderRefundView, StuckTenderRefundRow } from "../api/tender-refund-types.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { customElement, property, state } from "lit/decorators.js";
import {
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
  AbandonedRefundOutcome,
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
import { dashboardPath } from "../navigation.js";
import {
  cardProviderNeeded,
  cardProviderNeededStyles,
  connectProviderButton,
} from "./card-provider-needed.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { passwordVisibility, currentLocale, fill, t } from "../i18n/t.js";
import { formatAlertTime, sourceLabel } from "../widgets/alert-format.js";
import {
  equipmentLabelWindow,
  type EquipmentLabelWindow,
} from "../widgets/equipment-label-menu.js";
import "../widgets/backup-audit.js";
import "./other-card-machines-panel.js";
import { readerDiscoveryStyles } from "./reader-discovery.styles.js";
import "./payments-settings-panel.js";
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

type ListReadFailure = "unreachable" | "refused" | null;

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

// Two status reads can wait on the card provider; keep other browser connections
// available, including in browsers without Web Locks.
let statusSlotsFree = 2;
let nextStatusQueryKey = 0;
const statusSlotWaiters: (() => void)[] = [];

async function takeLocalStatusSlot(): Promise<void> {
  if (statusSlotsFree > 0) {
    statusSlotsFree--;
    return;
  }
  await new Promise<void>((resolve) => statusSlotWaiters.push(resolve));
}

function releaseLocalStatusSlot(): void {
  const next = statusSlotWaiters.shift();
  if (next) next();
  else statusSlotsFree++;
}

/** The row menu's own button, for an item of that menu: focus goes back to it. */
function rowMenuTrigger(event: Event): HTMLElement | undefined {
  return (
    (event.currentTarget as HTMLElement)
      .closest("wt-row-actions")
      ?.shadowRoot?.querySelector<HTMLButtonElement>("button") ?? undefined
  );
}

// Each lock is one place. A document that closes releases its held Web Lock even if its read hangs.
async function takeStatusSlot(): Promise<() => void> {
  await takeLocalStatusSlot();
  if (!navigator.locks) return releaseLocalStatusSlot;

  try {
    const releaseWebSlot = await new Promise<() => void>((resolve, reject) => {
      const controllers = [new AbortController(), new AbortController()];
      let acquired = false;
      controllers.forEach((controller, index) => {
        void navigator.locks
          .request(`waitron.reader-status.${index}`, { signal: controller.signal }, async () => {
            if (acquired) return;
            acquired = true;
            for (const other of controllers) if (other !== controller) other.abort();
            await new Promise<void>((release) => resolve(release));
          })
          .catch((error: unknown) => {
            if (controller.signal.aborted || acquired) return;
            acquired = true;
            for (const other of controllers) if (other !== controller) other.abort();
            reject(error);
          });
      });
    });
    return () => {
      releaseWebSlot();
      releaseLocalStatusSlot();
    };
  } catch {
    return releaseLocalStatusSlot;
  }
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
    css`
      :host {
        display: block;
      }
      h1 {
        margin-top: 0;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      h2 {
        font-size: var(--wt-font-size-md);
      }
      .banner {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        padding: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
        text-wrap: pretty;
      }
      .panel-slot {
        margin-top: var(--wt-space-3);
      }
      dashboard-other-card-machines {
        margin-top: var(--wt-space-5);
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .error {
        color: var(--wt-color-danger);
      }
      .stuck-section {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        padding: var(--wt-space-4);
        margin-bottom: var(--wt-space-6);
      }
      .stuck-section.pending {
        border-color: var(--wt-color-danger);
      }
      .stuck-section h2 {
        margin-top: 0;
      }
      .stuck-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: var(--wt-space-3);
      }
      .stuck {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
      }
      .stuck-body {
        flex: 1 1 calc(var(--wt-tap-min) * 6);
      }
      .stuck-order {
        font-weight: var(--wt-font-weight-bold);
        margin: 0 0 var(--wt-space-2);
      }
      .held-amounts {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      .stuck-details {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: var(--wt-space-1) var(--wt-space-3);
        margin: 0;
      }
      .stuck-details dt {
        color: var(--wt-color-text-muted);
      }
      .bill-outcome {
        margin-block: var(--wt-space-3);
      }
      .held-dialog-amounts {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: var(--wt-space-1) var(--wt-space-3);
        margin: 0;
      }
      .held-dialog-amounts dd {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
        text-align: end;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;

  /** A provider panel builds its own typed client on this. */
  @property({ attribute: false }) request!: DashboardRequest;

  @property({ attribute: false }) simulatedCardPayments?: boolean;

  /** Only a Prepare box offers the providers' test accounts, so only it draws their settings. */
  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";

  @property({ attribute: false }) surface: "readers" | "checks" = "readers";

  /** This session may open Device profiles and change a profile's readers there. */
  @property({ attribute: false }) canChangeProfiles = false;

  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  /** Without it the checks surface reads and draws the stuck refunds alone. */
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
  @state() private listingFailed = false;
  readonly #discoveryRead = new FirstListRead(
    this,
    () => this.discoveringId !== null && this.available === undefined && !this.listingFailed,
  );
  @state() private drafts: Record<string, string> = {};
  /** Discovered readers whose Add has been pressed; their names are checked from then on. */
  @state() private attemptedNames = new Set<string>();
  @state() private editor: { reader: ReaderRow } | null = null;
  @state() private detailsReader: ReaderRow | null = null;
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
  #requestedEdit?: { reader: ReaderRow; opener?: HTMLElement };
  readonly #url = new UrlStateController(this, () => this.#restoreReaderAddress(), dashboardPath);
  readonly #readerHistory = new DialogEntryHistory(this.#url, "reader");

  #restoreReaderAddress(): void {
    if (this.surface !== "readers" || this.#url.read("dashboard") !== "payments") return;
    const id = this.#url.read("reader");
    if (id === this.#addressReader) return;
    const previous = this.#addressReader;
    this.#linkedReader = this.#addressReader = id;
    const requested = this.#requestedEdit;
    if (requested && requested.reader.id === id) {
      this.#linkedReader = null;
      this.#openEditor(requested.reader, requested.opener);
    } else if (id === null) {
      if (previous !== null) void this.#closeEditor(false);
    } else this.#openLinkedReader();
  }

  #clearReaderAddress(): void {
    const id = this.#addressReader;
    this.#linkedReader = this.#addressReader = null;
    if (id !== null) this.#readerHistory.close(id);
  }

  async #editFromList(reader: ReaderRow, opener?: HTMLElement): Promise<void> {
    if (this.#url.read("dashboard") !== "payments" || this.#addressReader === reader.id) {
      this.#linkedReader = null;
      this.#openEditor(reader, opener);
      return;
    }
    const requested = { reader, opener };
    this.#requestedEdit = requested;
    await this.#readerHistory.push(reader.id);
    if (this.#requestedEdit === requested) {
      this.#restoreReaderAddress();
      this.#requestedEdit = undefined;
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
      this.#showError("payments.linked_reader_missing");
      this.#clearReaderAddress();
    } else if (this.editor?.reader.id !== id) this.#openEditor(reader);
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
  #readErrorShown: ListReadFailure = null;
  #retryingReaderConnection = false;
  @state() private machinesUnreachable = false;
  @state() private settingsUnreachable = false;
  @state() private retainingPartial = false;
  @state() private confirmingPartial: StuckBillPaymentRow | null = null;
  @state() private billPayments: StuckBillPaymentRow[] = [];
  @state() private billRefunds: StuckBillRefundRow[] = [];
  @state() private refunds: StuckTenderRefundRow[] = [];
  @state() private tenderRefundLoadError: string | null = null;
  #tenderRefundRead = 0;
  @state() private billPaymentLoadError: string | null = null;
  @state() private billRefundLoadError: string | null = null;
  @state() private heldPayments: HeldPaymentRow[] = [];
  @state() private heldLoadError: string | null = null;
  #heldRead = 0;
  @state() private billResult: { text: string; refused: boolean; permission?: string } | null =
    null;
  @state() private billAction: { target: BillTarget; mode: "check" | "attest" } | null = null;
  @state() private billBusy = false;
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
    (error) => {
      const fromRead = isUnreachableReadError(error) ? "unreachable" : "refused";
      if (
        this.errorKey === null ||
        this.#readErrorShown === "unreachable" ||
        (this.#readErrorShown === "refused" && fromRead === "refused")
      )
        this.#showError(codeOf(error), fromRead);
    },
    () => {
      if (this.#readErrorShown) this.#showError(null);
    },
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
  readonly #billPaymentQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.billPaymentLoadError = codeOf(error);
    },
  );
  readonly #billRefundQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.billRefundLoadError = codeOf(error);
    },
  );

  @state() private abandonedRefunds: AbandonedRefundOutcome[] = [];
  @state() private abandonedRefundError = "";
  readonly #abandonedQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.abandonedRefundError = codeOf(error);
    },
  );

  readonly #heldQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.heldLoadError = codeOf(error);
    },
  );

  readonly #tenderRefundQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.tenderRefundLoadError = codeOf(error);
    },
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
    this.#showError(null);
    if (this.surface === "readers") {
      void this.#load();
      return;
    }
    if (this.canManageHardware) this.#watchHardwareChecks();
    void this.#tenderRefundQuery
      .watch("listStuckTenderRefunds", [], (rows) => {
        this.#tenderRefundRead++;
        this.refunds = rows;
        this.tenderRefundLoadError = null;
      })
      .catch(() => undefined);
    void this.#billRefundQuery
      .watch("listStuckBillRefunds", [], (rows) => {
        this.billRefunds = rows;
        this.billRefundLoadError = null;
      })
      .catch(() => undefined);
    void this.#abandonedQuery
      .watch(
        "listAbandonedRefunds",
        [],
        (rows) => {
          this.abandonedRefunds = rows;
          this.abandonedRefundError = "";
        },
        { passive: true },
      )
      .catch(() => undefined);
  }

  #watchHardwareChecks(): void {
    void this.#billPaymentQuery
      .watch("listStuckBillPayments", [], (rows) => {
        this.billPayments = rows;
        this.billPaymentLoadError = null;
      })
      .catch(() => undefined);
    void this.#heldQuery
      .watch("listHeldPayments", [], (rows) => {
        this.#heldRead++;
        this.heldPayments = rows;
        this.heldLoadError = null;
      })
      .catch(() => undefined);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#linkedReader = this.#addressReader = null;
    this.#requestedEdit = undefined;
    this.#tenderRefundRead++;
    this.#heldRead++;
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
    this.#readerOperation = undefined;
    this.#editScope?.dispose();
    this.#editScope = undefined;
    this.#disposeDiscoveryDrafts();
    this.#discoveryVersion++;
    this.editor = null;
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
        this.#load(),
        connection &&
          this.renderRoot.querySelector("dashboard-other-card-machines")?.retryConnectionRead(),
        connection &&
          this.renderRoot.querySelector("dashboard-payments-settings")?.retryConnectionRead(),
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

  async #load(): Promise<void> {
    if (this.#readErrorShown) this.#showError(null);
    this.#statusesDue = true;
    // After this load's first readers read fails, only an automatic retry can succeed in its place.
    let attended = true;
    await Promise.allSettled([
      this.#listQueries.watch("listPaymentProviders", [], (providers) => {
        this.providers = providers;
        if (this.choosingProvider && !providers.some(({ state }) => state === "connected"))
          void this.#closeProviderChoice("connect-provider");
      }),
      this.#listQueries.watch("listReaderHolders", [], (rows) => {
        this.holders = new Map(rows.map((row) => [row.readerId, row]));
      }),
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
        }),
    ]);
  }

  #showError(code: string | null, fromRead: ListReadFailure = null): void {
    this.errorKey = code;
    this.#readErrorShown = fromRead;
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
      if (latest()) this.statuses = new Map(this.statuses).set(readerId, status);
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
    this.listingFailed = false;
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
    } catch {
      if (version === this.#discoveryVersion) this.listingFailed = true;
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

  async #closeDetails(): Promise<void> {
    const opener = this.#detailsOpener;
    this.#detailsOpener = undefined;
    this.detailsReader = null;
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
    this.#deleteDialog.open(reader.id, rowMenuTrigger(event) ?? null, "getReaderDeleteImpact");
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
      void this.#closeDetails();
    }
    if (this.labelReader?.id === id) {
      open = true;
      this.labelReader = null;
    }
    if (this.#addressReader === id) this.#clearReaderAddress();
    this.readers = this.readers?.filter((reader) => reader.id !== id);
    if (refuse && open && !ours) this.#showError("reader.not_found");
  }

  #billOrder(row: StuckBillPaymentRow | StuckBillRefundRow | StuckTenderRefundRow): string {
    if ("saleId" in row) return fill("payments.tender.sale", { id: row.invoiceNumber });
    const order = t("payments.stuck.order").replace("{number}", String(row.orderNumber));
    return row.label ? `${order} · ${row.label}` : order;
  }

  async #loadBillRecovery(background: boolean): Promise<void> {
    const tenderRead = ++this.#tenderRefundRead;
    const heldRead = ++this.#heldRead;
    const client = background ? (this.api.background ?? this.api) : this.api;
    const [payments, refunds, tenders, held] = await Promise.allSettled([
      this.canManageHardware ? client.listStuckBillPayments() : [],
      client.listStuckBillRefunds(),
      client.listStuckTenderRefunds(),
      this.canManageHardware ? client.listHeldPayments() : [],
    ]);
    if (payments.status === "fulfilled") {
      this.billPayments = payments.value;
      this.billPaymentLoadError = null;
    } else this.billPaymentLoadError = codeOf(payments.reason);
    if (refunds.status === "fulfilled") {
      this.billRefunds = refunds.value;
      this.billRefundLoadError = null;
    } else this.billRefundLoadError = codeOf(refunds.reason);
    if (heldRead === this.#heldRead && this.isConnected) {
      if (held.status === "fulfilled") {
        this.heldPayments = held.value;
        this.heldLoadError = null;
      } else this.heldLoadError = codeOf(held.reason);
    }
    if (tenderRead === this.#tenderRefundRead && this.isConnected) {
      if (tenders.status === "fulfilled") {
        this.refunds = tenders.value;
        this.tenderRefundLoadError = null;
      } else this.tenderRefundLoadError = codeOf(tenders.reason);
    }
  }

  #openBillAction(target: BillTarget, mode: "check" | "attest"): void {
    if (this.billBusy) return;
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
    this.billAction = null;
    this.billBusy = true;
    this.billResult = null;
    const target = action.target;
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
        text: `${this.#billOrder(target.row)}: ${message ?? t("payments.bill.check_failed")}`,
        refused: message === null,
      };
    } catch (error) {
      if (!current()) return;
      this.billResult = {
        text: `${this.#billOrder(target.row)}: ${billRefusalText(error)}`,
        refused: true,
        permission: refusedPermission(error),
      };
    }
    try {
      await this.#loadBillRecovery(true);
    } finally {
      if (current()) {
        this.#billOperation = undefined;
        this.billBusy = false;
      }
    }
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
    } catch (error) {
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
          text: `${this.#billOrder(action.target.row)}: ${billRefusalText(error)}`,
          refused: true,
          permission: refusedPermission(error),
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
      this.billResult = { text: `${order}: ${t("payments.held.recorded")}`, refused: false };
      if (!scope?.isDirty()) {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
          ?.closeAfter("saved");
        this.#closeHeldAction();
      }
      await this.#loadBillRecovery(true);
    } catch (error) {
      if (!this.isConnected || this.heldAction !== row) return;
      const code = codeOf(error);
      if (code === "payment.hold_not_found" || code === "payment.hold_already_recorded") {
        this.renderRoot
          .querySelector<WtDialog>("[data-test=held-outcome-dialog]")
          ?.closeAfter("security");
        this.#closeHeldAction();
        this.billResult = { text: `${order}: ${codeMessage(code)}`, refused: true };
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
      if (!this.heldOutcome) errors.outcome = t("payments.held.outcome_required");
      if (!this.heldPin) errors.pin = t("payments.bill.pin_required");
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
    if (!this.billOutcome) errors.outcome = t("payments.bill.outcome_required");
    if (!this.billNote.trim()) errors.note = t("payments.bill.note_required");
    if (!this.billPin) errors.pin = t("payments.bill.pin_required");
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

  #renderBillRow(target: BillTarget): TemplateResult {
    if (target.kind === "payment" && target.row.partialRefund)
      return this.#renderPartialRow(target.row);
    if (target.kind === "tender")
      return html`<li class="stuck" data-test=${`tender-refund-${target.row.id}`}>
        <div class="stuck-body">
          <p class="stuck-order">${this.#billOrder(target.row)}</p>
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
          ?disabled=${this.billBusy}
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
    return html`<li class="stuck" data-test=${`${kind}-${id}`}>
      <div class="stuck-body">
        <p class="stuck-order">${this.#billOrder(target.row)}</p>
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
      </div>
      <wt-button
        variant="secondary"
        data-test=${`check-${kind}-${id}`}
        aria-label=${`${t("payments.bill.check")}: ${this.#billOrder(target.row)}`}
        ?disabled=${this.billBusy}
        @click=${() => this.#openBillAction(target, "check")}
        >${t("payments.bill.check")}</wt-button
      >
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

  #renderBillRecovery(): TemplateResult | typeof nothing {
    const errors = [
      ...new Set(
        [
          this.billPaymentLoadError,
          this.billRefundLoadError,
          this.tenderRefundLoadError,
          this.heldLoadError,
        ]
          .filter((code): code is string => code !== null)
          .map((code) => codeMessage(code)),
      ),
    ];
    const pending =
      this.billPayments.length ||
      this.billRefunds.length ||
      this.refunds.length ||
      this.heldPayments.length;
    if (!pending && !this.billResult && !errors.length && this.canManageHardware) return nothing;
    return html`<section
      class="stuck-section ${pending ? "pending" : ""}"
      data-test="bill-recovery"
      aria-labelledby="bill-recovery-heading"
    >
      <h2 id="bill-recovery-heading">${t("payments.bill.heading")}</h2>
      ${
        this.billPayments.length || this.billRefunds.length || this.refunds.length
          ? html`<p>${t("payments.bill.intro")}</p>`
          : nothing
      }
      ${this.billResult ? html`<p data-test="bill-action-result" role=${this.billResult.refused ? "alert" : "status"} class=${this.billResult.refused ? "error" : ""}>${this.billResult.text}</p>` : nothing}
      ${this.billResult?.permission && this.permissionContinuation ? html`<wt-button variant="secondary" data-test="bill-permission-sign-in" @click=${() => void signInInPlace(this.permissionContinuation!, this.billResult!.permission!)}>${t("permission_sign_in.heading")}</wt-button>` : nothing}
      ${errors.length ? html`<p data-test="bill-load-error" role="alert" class="error">${errors.join(" ")}</p>` : nothing}
      <wt-button
        variant="secondary"
        data-test="refresh-bill-recovery"
        ?disabled=${this.billBusy}
        @click=${() => void this.#loadBillRecovery(false)}
        >${t("payments.bill.refresh")}</wt-button
      >
      ${
        this.canManageHardware
          ? html`<h3>${t("payments.bill.payments")}</h3>
              ${
                this.billPayments.length
                  ? html`<ul class="stuck-list">
                      ${this.billPayments.map((row) => this.#renderBillRow({ kind: "payment", row }))}
                    </ul>`
                  : html`<p>${t("payments.bill.no_payments")}</p>`
              }`
          : nothing
      }
      <h3>${t("payments.bill.refunds")}</h3>
      ${
        this.billRefunds.length
          ? html`<ul class="stuck-list">
              ${this.billRefunds.map((row) => this.#renderBillRow({ kind: "refund", row }))}
            </ul>`
          : html`<p>${t("payments.bill.no_refunds")}</p>`
      }
      ${
        this.refunds.length
          ? html`<h3>${t("payments.tender.heading")}</h3>
              <ul class="stuck-list">
                ${this.refunds.map((row) => this.#renderBillRow({ kind: "tender", row }))}
              </ul>`
          : nothing
      }
      ${
        this.heldPayments.length
          ? html`<div data-test="held-payments">
              <h3>${t("payments.held.heading")}</h3>
              <p>${t("payments.held.intro")}</p>
              <p>
                <a href=${guideHref("modules.resolve-held-payment")} target="_blank" rel="noopener"
                  >${t("payments.held.guide")}</a
                >
              </p>
              <ul class="stuck-list">
                ${this.heldPayments.map((row) => this.#renderHeldRow(row))}
              </ul>
            </div>`
          : nothing
      }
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

  #heldOrderLine(row: HeldPaymentRow): TemplateResult {
    return html`<p class="stuck-order">
      ${this.#heldOrder(row)}${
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
        ${this.#heldOrderLine(row)}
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
      if (this.heldRefusal?.field === field) this.#heldFeedback.dismiss("refusal");
    };
    return html`<wt-dialog
      data-test="held-outcome-dialog"
      .open=${true}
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
    return html`<wt-dialog
      data-test="bill-attest-dialog"
      .open=${true}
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
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (!this.isConnected || this.billAction !== action) return;
          this.billOutcome = event.detail.value;
          this.#billScope?.changed();
        }}
      ></wt-combobox>
      <wt-input
        name="note"
        required
        data-test="bill-attest-note"
        label=${t("payments.bill.note")}
        .value=${this.billNote}
        .error=${errors.note ?? ""}
        ?disabled=${this.billBusy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (!this.isConnected || this.billAction !== action) return;
          this.billNote = event.detail.value;
          this.#billScope?.changed();
        }}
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
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (!this.isConnected || this.billAction !== action) return;
          this.billPin = event.detail.value;
          this.#billScope?.changed();
          if (this.#billPinRefused()) {
            this.billFormError = null;
            this.billFormErrorText = null;
          }
        }}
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
        <p class="stuck-order">${this.#billOrder(row)}</p>
        <p>${this.#providerName(row.provider!)} · ${this.#partialAmounts(row)}</p>
        ${row.billState === "failed" ? html`<p>${t("payments.partial.failed_link")}</p>` : nothing}
      </div>
      <wt-button
        variant="secondary"
        data-test=${`release-partial-${id}`}
        aria-label=${`${t("payments.partial.confirm")}: ${this.#billOrder(row)}`}
        ?disabled=${this.billBusy}
        @click=${() => {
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
        text: `${this.#billOrder(row)}: ${t(retain ? "payments.partial.retained" : "payments.partial.released")}`,
        refused: false,
      };
    } catch (error) {
      if (!current()) return;
      this.billResult = {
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

  #statusKey(reader: ReaderRow): ReaderStatusKey {
    if (!reader.active) return reader.canEnable ? "unavailable" : "unpaired";
    const status = this.statuses.get(reader.id);
    if (status === undefined) return "loading";
    if (status === "connection.timed_out") return "timed_out";
    if (typeof status === "string" || status.unreachable) return "unknown";
    if (status.pairingStatus === "processing") return "processing";
    return status.online ? "online" : "offline";
  }

  #readerList() {
    return readerListPresentation({
      readers: this.readers ?? [],
      showProvider:
        (this.providers?.filter((provider) => provider.state === "connected").length ?? 0) > 1,
      busy: this.busy,
      statusKey: (reader) => this.#statusKey(reader),
      status: (reader) => this.statuses.get(reader.id),
      providerName: (providerId) => this.#providerName(providerId),
      onEdit: (reader, event) => void this.#editFromList(reader, rowMenuTrigger(event)),
      onDetails: (reader, event) => this.#openDetails(reader, rowMenuTrigger(event)),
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
    const provider = { provider: this.#providerName(this.discoveringId) };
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
          this.listingFailed
            ? html`<p role="status">${fill("payments.discovery_failed", provider)}</p>`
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
                                    .error=${this.#nameInvalid(reader.providerRef) ? t("payments.name_required") : ""}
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
        <p class="discovery-note">${t("payments.pair_hint")}</p>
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
        .error=${invalid ? t("payments.name_required") : ""}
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

  async #toggleBackupAudit(event: CustomEvent<{ open: boolean }>): Promise<void> {
    const section = event.currentTarget as HTMLElementTagNameMap["wt-disclosure"];
    if (event.target !== section) return;
    if (event.detail.open) {
      this.backupAudit = Symbol();
      return;
    }
    const audit = this.backupAudit;
    await section.whenSettled();
    if (!section.open && this.backupAudit === audit) this.backupAudit = undefined;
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

  #renderChecks(): TemplateResult {
    return html`
      ${this.#renderBillRecovery()}
      ${this.abandonedRefundError ? html`<p role="alert">${codeMessage(this.abandonedRefundError)}</p>` : nothing}
      ${
        this.abandonedRefunds.length
          ? html`<section data-test="abandoned-refunds">
              <h2>${t("payments.abandoned.title")}</h2>
              <ul class="stuck-list">
                ${this.abandonedRefunds.map(
                  (row) =>
                    html`<li class="stuck">
                      ${row.settledAt ? html`<time datetime=${row.settledAt}>${formatAlertTime(row.settledAt)}</time>` : nothing}
                      <p>
                        ${row.paymentRef} · ${row.externalRef ?? ""} ·
                        ${formatMoney(row.amount, currentLocale())}
                      </p>
                      <p>
                        ${t(row.outcome === "confirmed" ? "payments.abandoned.confirmed" : "payments.abandoned.unconfirmed")}
                      </p>
                    </li>`,
                )}
              </ul>
            </section>`
          : nothing
      }
      ${
        this.canManageHardware
          ? html`<wt-disclosure
              heading=${t("payments.backup.title")}
              @wt-toggle=${this.#toggleBackupAudit}
            >
              ${this.backupAudit === undefined ? nothing : keyed(this.backupAudit, html`<dashboard-backup-audit .api=${this.api}></dashboard-backup-audit>`)}
            </wt-disclosure>`
          : nothing
      }
      ${this.#renderPartialDialog()} ${keyed(this.billAction, this.#renderBillDialog())}
      ${keyed(this.heldAction, this.#renderHeldDialog())}
    `;
  }

  readonly #readerRefusals = new ListRefusalActions(this, '[data-test="readers-section"]', () => {
    if (this.errorKey === "payments.linked_reader_missing") this.#showError(null);
  });

  #renderReaders(): TemplateResult {
    const readerConnection = isUnreachableReadError(this.readersLoadError?.error);
    const secondaryConnection = this.machinesUnreachable || this.settingsUnreachable;
    const error =
      (readerConnection || secondaryConnection) && this.#readErrorShown === "unreachable"
        ? null
        : this.errorKey;
    const missing = error === "payments.linked_reader_missing";
    const errorText = !missing && error && codeMessage(error);
    const needsProvider = this.#needsCardProvider();
    const refusal = this.#readerRefusals.render(
      missing ? t("payments.linked_reader_missing") : null,
      t("action.close"),
      needsProvider ? { inPage: true } : "row-refusal",
    );
    return html`
      ${
        this.simulatedCardPayments === true
          ? html`<p class="banner" data-test="simulator-banner" role="status">
              ${t("payments.simulator_banner")}
            </p>`
          : nothing
      }
      ${
        !readerConnection && secondaryConnection
          ? dashboardReadNotice({ code: "connection.failed" }, () => this.#retryReaderReads(true))
          : nothing
      }
      ${
        this.onboardingIntent === "prepare"
          ? html`<dashboard-payments-settings
              .api=${this.api}
              .onConnectionFailure=${(failed: boolean) => {
                this.settingsUnreachable = failed;
              }}
              @payment-simulator-changed=${(event: CustomEvent<boolean>) => {
                this.simulatedCardPayments = event.detail;
              }}
            ></dashboard-payments-settings>`
          : nothing
      }
      ${errorText ? html`<p class="error" role="alert">${errorText}</p>` : nothing}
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
        .rowHref=${(reader: ReaderRow) => {
          const view = this.#url.read("view");
          const list = view === null ? "/payments" : `/payments/view/${encodePathSegment(view)}`;
          return `${list}/reader/${encodePathSegment(reader.id)}`;
        }}
        .rowClick=${(reader: ReaderRow, opener: HTMLElement) => {
          if (!this.busy) void this.#editFromList(reader, opener);
        }}
        .rowClickLabel=${(reader: ReaderRow) => `${t("action.edit")}: ${reader.name}`}
        .emptyMessage=${this.readers?.length ? tableNoMatches() : t("payments.readers_empty")}
        .loading=${
          this.readersLoadError === null &&
          (this.readers === undefined || (this.readers.length === 0 && this.#readersRetrying()))
        }
        .loadingMessage=${t("payments.readers_loading")}
        .readError=${readerListReadError(this.readersLoadError, this.#retryReaders)}
        >${
          this.readers?.length === 0 && this.#providersLoaded() && !this.#noProviderConnected()
            ? html`<p slot="empty-action" class="readers-empty-hint">
                ${t("payments.readers_empty_hint")}
              </p>`
            : nothing
        }${refusal}</wt-data-table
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
