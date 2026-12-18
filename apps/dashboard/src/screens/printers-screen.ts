import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isUnreachableReadError, tableNoMatches } from "@waitron/dashboard-kit";
import { createLabelComparator } from "@waitron/shared";
import { keyed } from "lit/directives/keyed.js";
import {
  DialogEntryHistory,
  rowActionTail,
  rowLinkChevron,
  rowLinkColumn,
  focusFirstInvalid,
  FormFeedback,
  ListRefusalActions,
  submitOnEnter,
  UrlStateController,
  navigationGuardFor,
  baseStyles,
  pageTitleStyles,
  type DataTableColumn,
  type WtModal,
  type WtDataTable,
  leaveCoordinatorFor,
  draftScopeFor,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  TickingClock,
  tableTextLinkStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-data-table.js";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-notice.js";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import "../widgets/row-actions.js";
import { canViewPrintout, PrintQueuePreview, reprintNotice } from "./print-queue-preview.js";
import {
  deviceKey,
  discoveryStyles,
  focusFoundPrinter,
  foundPrinters,
  reportKey,
  sharesBluetoothName,
  sharesOfficeHost,
  type FoundPrinter,
  type OfficeRow,
} from "./discovered-printers.js";
import {
  discoveredPrinterAgentDetails,
  discoveredPrinterLabel,
  printerConnection,
  wrappedBluetoothAddress,
} from "./discovered-printer-agent-details.js";
import {
  agentLocation,
  printAgentColumns,
  printAgentEditLink,
  printAgentForm,
  printAgentRows,
  printAgentsIntro,
  printAgentsStyles,
  printAgentAddButton,
  printAgentsTable,
  type PrintAgentTableRow,
} from "./print-agents-view.js";
import {
  BLUETOOTH_PIN,
  BLUETOOTH_UNAVAILABLE_TEXT,
  commandKey,
  commandText,
  isProblem,
  type TrackedCommand,
} from "./printer-bluetooth-commands.js";
import {
  emptyPurpose,
  printerPurposeStyles,
  profileOptions,
  purposeOptions,
  purposeRefusal,
  renderPrinterPurpose,
  samePurpose,
  submittedPurpose,
  validPurpose,
  type PrinterPurpose,
  type PurposeOptions,
} from "../widgets/printer-add-purpose.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import { PageTestPages } from "../widgets/page-test-pages.js";
import { holdNotice, holdNoticeStyles } from "../widgets/hold-notice.js";
import {
  pairingRequestButtons,
  pairingRequestCard,
  pairingRequestStyles,
} from "../widgets/pairing-request-card.js";
import { pairNumberStyles, renderPairNumbersLoading } from "../widgets/device-pairing-fields.js";
import {
  equipmentLabelItems,
  equipmentLabelWindow,
  type EquipmentLabelWindow,
} from "../widgets/equipment-label-menu.js";
import "../widgets/print-job-reprint-dialog.js";
import { HardwareDeleteDialog } from "../widgets/hardware-delete-dialog.js";
import { deleteAgentCopy, printerDeleteCopy } from "../widgets/printer-delete-copy.js";
import { relativeTime } from "../widgets/relative-time.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import type { StringKey } from "../i18n/strings.js";
import { dashboardPath, leftToBrowser, printerAddress } from "../navigation.js";
import { PrintAgentAddress } from "./print-agent-address.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { jobStatusName, pagePrinterChoices } from "../i18n/domain.js";
import {
  ENDED_BY_SERVER,
  JOB_STATUSES,
  jobReason,
  jobStatus,
} from "../widgets/printer-job-status.js";
import {
  printerAttentionStatuses,
  printerAttentionGroup,
  printerTime,
  printerListName,
  printerListRows,
  printerReach,
  renderPrinterAttention,
  printerListStyles,
  printerListNotice,
  PRINTER_NOTICE_MS,
  printerPhoneRow,
  printerStatusColumn,
  printerUses,
  type PrinterTableRow,
} from "./printer-list-presentation.js";
import {
  movePrintoutColumn,
  printJobPhoneRow,
  printoutColumn,
  printQueueIntro,
  printQueuePagination,
  printerQueueStyles,
  queueJobDate,
  queueJobStatusSearch,
  renderMoveResult,
  renderQueueJobStatus,
  renderQueueMoves,
} from "./printer-queue-view.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { PanelRetry } from "./panel-retry.js";
import { printersScreenStyles } from "./printers-screen.styles.js";
import { settingsCardStyles } from "../widgets/settings-card.js";
import { pageSize, printerDetailsStyles, renderPrinterDetails } from "./printer-details-view.js";
import {
  printerEditForm,
  printerEditStyles,
  receiptPrinterSettings,
  receiptPrinterSettingsPatch,
  samePickupRoles,
  sameReceiptPrinterSettings,
  type ReceiptPrinterSettings,
} from "./printer-edit-form.js";
import { DashboardQueries } from "../api/query-controller.js";
import { PairingHold, type PairingHoldStatus } from "../api/pairing-hold.js";
import { bottomMessage, refusal } from "../i18n/form-message.js";
import {
  calibrationSteps,
  printerCalibrationSteps,
  printerCalibrationStyles,
} from "./printer-calibration.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BluetoothCommandStatus,
  DiscoveredPrinter,
  OfficePrinterReport,
  PagePrinterEntry,
  PagePrinterJobSummary,
  PagePrinterRow,
  PrintAgentRow,
  PrintJobRow,
  PrintQueueMoveOffer,
  PrintPaperWidth,
  PrintResolution,
  PrintTransport,
  Printer,
  PrinterPatch,
  PrinterAddressProbe,
  PrinterProfileOffer,
  PrinterStationName,
} from "../api/printing-api.js";
import type { JoinRequestRow, PairingModeState } from "../api/devices-api.js";

function isProbeIpAddress(host: string): boolean {
  try {
    if (/^\d+(?:\.\d+){3}$/.test(host)) return new URL(`http://${host}`).hostname === host;
    return /^[\da-f:.]+$/i.test(host) && URL.canParse(`http://[${host}]`);
  } catch {
    return false;
  }
}

interface DetailTextFields {
  name: string;
  host: string;
  port: string;
}

interface DetailEditValues extends DetailTextFields {
  settings?: ReceiptPrinterSettings;
}

type DetailEditErrors = Record<keyof DetailTextFields, string>;

type PrinterFilterOptions = NonNullable<DataTableColumn<PrinterTableRow>["filter"]>["options"];

function printerRowId(r: PrinterTableRow): string {
  return r.kind === "receipt" ? r.printer.id : r.row.id;
}

function hasErrors(errors: DetailEditErrors): boolean {
  return Object.values(errors).some((error) => error !== "");
}

interface PrinterDraft {
  name: string;
  host: string;
  port: string;
  transport: PrintTransport;
  localKey?: string;
  pollId?: string;
}

const refusalParams = (error: unknown) =>
  (error as { params?: { field?: unknown; kind?: unknown; seconds?: unknown } } | null)?.params;

const refusedField = (error: unknown): unknown => refusalParams(error)?.field;

type ListedOfficeRow = Exclude<OfficeRow, { kind: "added" }>;

const OFFICE_REFUSAL: Record<
  Extract<OfficePrinterReport, { printable: false }>["reason"],
  StringKey
> = {
  invalid_reply: "printers.page_printer_no_answer",
  unsupported_media: "printers.page_printer_unsupported_media",
  unsupported_document_format: "printers.page_printer_unsupported_document_format",
  unsupported_raster: "printers.page_printer_unsupported_raster",
};

interface EditablePrinter {
  id: string;
  name: string;
  transport: PrintTransport;
  host: string;
  port: string;
  localKey: string;
  pollId: string;
  paperWidth: PrintPaperWidth;
  resolution: PrintResolution;
  hasCashDrawer: boolean;
  portable: boolean;
  pickupRoles: Printer["pickupRoles"];
  /** The settings as saved, so a save sends only the ones that changed. */
  saved: {
    paperWidth: PrintPaperWidth;
    resolution: PrintResolution;
    hasCashDrawer: boolean;
    portable: boolean;
    pickupRoles: Printer["pickupRoles"];
  };
  active: boolean;
}

type CalibrationSettings = ReceiptPrinterSettings;

/** Discovery reports arrive on later agent polls, so a scan listens beyond its initial read. */
export const SCAN_LISTEN_MS = 30_000;
export const AGENT_SCAN_LISTEN_MS = 10_000;
export const SCAN_POLL_MS = 2_000;
/** Well inside the server's three-minute discovery window, so one failed renewal loses nothing. */
export const DISCOVERY_RENEW_MS = 60_000;

@customElement("dashboard-printers-screen")
export class PrintersScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    baseStyles,
    pageTitleStyles,
    holdNoticeStyles,
    pairingRequestStyles,
    pairNumberStyles,
    settingsCardStyles,
    printerDetailsStyles,
    printerEditStyles,
    printerCalibrationStyles,
    printAgentsStyles,
    printerListStyles,
    tableTextLinkStyles,
    printerQueueStyles,
    printerPurposeStyles,
    discoveryStyles,
    printersScreenStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** The session holds `hardware.manage`: A4 printers offer their actions. */
  @property({ type: Boolean }) canManage = false;
  /** The session holds `hardware.manage` and `venue.configure`, as the Prep stations editor
   *  requires: Put on every station is offered. */
  @property({ type: Boolean }) canManageStationPrinters = false;
  /** The session may open Device profiles and load its profiles there. */
  @property({ type: Boolean }) canChangeProfiles = false;
  /** Whether the person may open a dashboard screen; a Used by name links only to one they may. */
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  /** How long to wait between reads of an A4 test page that is still out. */
  @property({ attribute: false }) testPagePollMs = 2_000;
  readonly #testPages = new PageTestPages(this, {
    api: () => this.api,
    pollMs: () => this.testPagePollMs,
  });
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => {},
    (error) => {
      if (!this.#retry.out && this.refreshErrorKey === codeOf(error)) this.refreshErrorKey = null;
      if (this.#loadFailed) void this.#watchLists();
    },
  );
  #loadFailed = false;
  /** Why a search's repeat read or a status read of the found printers last failed, until a read of
   * them answers. */
  @state() private discoveredError: string | null = null;

  @state() private view = "";
  @state() private queuePrinter: { id: string; name: string } | null = null;
  #detailsQueueJump: { id: string; name: string } | null = null;
  @state() private selectedPrinterId: string | null = null;
  readonly #url = new UrlStateController(
    this,
    () => {
      if (!this.#agentAddress.inPrinters) return;
      const printerId = this.#agentAddress.agent === null ? this.#url.read("printer") : null;
      if (printerId !== this.selectedPrinterId) {
        this.#detailsOpener = null;
        const editing = this.editingPrinter;
        if (editing && editing.id !== printerId) {
          this.#disposeCalibrationDraft();
          this.editingPrinter = null;
          this.#closeTest();
        }
        this.#resetPrinterSections();
      }
      this.selectedPrinterId = printerId;
      this.view = this.#agentAddress.view(this.loading ? "" : this.#defaultView());
      this.#agentAddress.normalize(this.view);
      this.#restorePrinterTarget();
      this.#restoreAgentTarget();
    },
    dashboardPath,
  );

  readonly #printerHistory = new DialogEntryHistory(this.#url, "printer");
  #printersReady = false;
  #pagePrintersReady = false;
  #restoredPrinterTarget: string | null = null;
  @state() private settingUnavailable = false;

  #restorePrinterTarget(): void {
    const id = this.selectedPrinterId;
    const printer = this.printers.find((row) => row.id === id);
    const page = this.pagePrinters.find((row) => row.id === id);
    if (id !== null && !printer && !page && this.#printersReady && this.#pagePrintersReady) {
      this.#printerGone(id, true);
      return;
    }
    if (printer || page) this.#savedPrinterRefusals.clear();
    const editor = this.#url.read("editor");
    const step = this.#url.read("step");
    const target =
      id !== null && (editor !== null || step !== null) ? JSON.stringify([id, editor, step]) : null;
    if (target === this.#restoredPrinterTarget) return;
    if (this.#restoredPrinterTarget !== null) {
      this.#disposeDetailDrafts();
      this.#disposeCalibrationDraft();
      this.editingPrinter = null;
      this.#closeTest();
    }
    this.#restoredPrinterTarget = null;
    this.settingUnavailable = false;
    if (target === null) return;
    if (!printer && !page) return;
    this.#restoredPrinterTarget = target;
    if (editor === "edit" && step === null && (printer || this.canManage)) {
      this.#openDetailEdit(
        id!,
        printer ? this.#savedEditValues(printer) : { name: page!.name, host: "", port: "" },
      );
    } else if (
      editor === "calibrate" &&
      printer &&
      (step === "1" || step === "2" || step === "3" || step === "measure")
    ) {
      this.#disposeDetailDrafts();
      this.#openPrinter(printer);
      if (step === "measure") {
        this.measurementOpen = true;
        this.#calibrationStepAddress();
      } else this.calibrationStep = Number(step);
    } else this.settingUnavailable = true;
  }

  #clearPrinterEditor(): void {
    if (this.#url.read("editor") !== null || this.#url.read("step") !== null)
      void this.#url.write({ editor: null, step: null }, true);
  }

  #calibrationStepAddress(): void {
    if (this.#url.read("editor") !== "calibrate") return;
    const step = String(this.calibrationStep);
    this.#restoredPrinterTarget = JSON.stringify([this.selectedPrinterId, "calibrate", step]);
    const guard = navigationGuardFor(window);
    if (!guard) {
      this.#url.write({ step }, true);
      return;
    }
    const url = new URL(guard.href);
    url.pathname = url.pathname.replace(/\/step\/[^/]+$/, `/step/${step}`);
    guard.rewrite(url);
  }

  #defaultView(): string {
    return this.agents.some((agent) => agent.active) ? "printers" : "agents";
  }

  @state() private submitting = false;
  @state() private acceptingChoice: string | null = null;
  @state() private allowingAgentId: string | null = null;
  @state() private agents: PrintAgentRow[] = [];
  @state() private printers: Printer[] = [];
  @state() private pagePrinters: PagePrinterRow[] = [];
  @state() private pagePrinterSummaries = new Map<string, PagePrinterJobSummary>();
  /** `#pagePrinterReads` when the live query last delivered, so a one-off read begun earlier is dropped. */
  #pagePrinterLiveAt = 0;
  #pagePrinterReads = 0;
  @state() private addingPagePrinter: {
    rowKey: string;
    device: DiscoveredPrinter;
    entry: PagePrinterEntry;
    description: string;
    suggestedName: string;
  } | null = null;
  @state() private pagePrintersAddedHere = new Map<string, { id: string; name: string }>();
  /** The rows (`FoundPrinter.key`) whose Use this agent is being sent. */
  @state() private pagePrinterSending = new Set<string>();
  @state() private pagePrinterRefusals: Record<string, string> = {};
  readonly #discoveryRefusals = new ListRefusalActions(
    this,
    '[data-test="discovered-table"]',
    () => {
      this.pagePrinterRefusals = {};
      this.shadowRoot?.querySelector<HTMLElement>('[data-test="discovered-table"]')?.focus();
    },
  );
  @state() private loading = true;
  readonly #detailsRead = new FirstListRead(
    this,
    () => this.selectedPrinterId !== null && this.loading,
  );
  @state() private addingAgent = false;
  @state() private addingPrinter = false;
  #addPrinterOpening = 0;
  #addPrinterBlockStart?: number;

  #holdAddPrinterPosition(): void {
    this.#addPrinterBlockStart ??= this.renderRoot.querySelector<WtModal>(
      "[data-test=new-printer-modal]",
    )?.openBlockStart;
  }
  #addressScope?: DraftScope<{ host: string; port: string }>;
  #addressLeave?: LeaveCoordinator;
  readonly #beforeAddPrinterClose = async (reason: LeaveReason): Promise<boolean> => {
    const scope = this.#addressScope;
    if (
      this.submitting ||
      !scope ||
      (this.pairSubmitting && !scope.isDirty() && !this.#printerNameScope?.isDirty())
    )
      return true;
    const leave = this.#addressLeave!;
    const scopes = [scope.id];
    const wasChecking = this.probeStatus === "pending";
    const outcome = await leave.request({ scopes, reason, proceed() {} });
    // A successful check can clear the address while Close is waiting on the discard question.
    return (
      outcome === "proceeded" ||
      (outcome === "stale" && wasChecking && this.#addressScope === scope && !leave.isDirty(scopes))
    );
  };

  #addressValues(): { host: string; port: string } {
    const port = Number(this.probePort);
    return {
      host: this.probeHost.trim(),
      port:
        /^\d+$/.test(this.probePort) && Number.isInteger(port) && port >= 1 && port <= 65535
          ? String(port)
          : this.probePort,
    };
  }

  #disposeAddressDraft(): void {
    this.#addressScope?.dispose();
    this.#addressScope = undefined;
    this.#addressLeave = undefined;
  }
  @state() private namingPrinter: DiscoveredPrinter | null = null;
  @state() private printerPurpose = emptyPurpose();
  @state() private purposeProfiles?: PurposeOptions;
  @state() private purposeStations?: PurposeOptions;
  @state() private purposeRefused: Partial<Record<keyof PrinterPurpose | "name", string>> = {};
  readonly #printerNameFeedback = new FormFeedback(this);
  #printerNameScope?: DraftScope<{ name: string; purpose: PrinterPurpose }>;
  #printerNameLeave?: LeaveCoordinator;
  #printerNameOpening = 0;
  readonly #beforePrinterNameClose = async (reason: LeaveReason): Promise<boolean> =>
    this.submitting ||
    !this.#printerNameScope ||
    !this.#printerNameLeave ||
    (await this.#printerNameLeave!.request({
      scopes: [this.#printerNameScope.id],
      reason,
      proceed() {},
    })) === "proceeded";

  #namePrinter(device: DiscoveredPrinter): void {
    if (this.#disabledPrinter(device)) {
      void this.#registerDiscovered(device);
      return;
    }
    this.#holdAddPrinterPosition();
    this.#disposePrinterNameDraft();
    this.namingPrinter = device;
    this.printerPurpose = emptyPurpose();
    this.purposeRefused = {};
    this.purposeProfiles = undefined;
    this.purposeStations = undefined;
    this.#printerNameFeedback.reset();
    this.errorKey = null;
    const key = deviceKey(device);
    const name = device.retainedName ?? this.discoveredNames[key] ?? discoveredPrinterLabel(device);
    this.discoveredNames = { ...this.discoveredNames, [key]: name };
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=name-printer-modal]");
    if (modal) modal.open = true;
    const { coordinator, scope } = draftScopeFor(this, {
      id: {},
      parent: this.#addressScope?.id,
      current: () => ({ name: this.discoveredNames[key]!.trim(), purpose: this.printerPurpose }),
      snapshot: (value) => value,
      equal: (a, b) => a.name === b.name && samePurpose(a.purpose, b.purpose),
      restore: ({ name: savedName, purpose }) => {
        this.discoveredNames = { ...this.discoveredNames, [key]: savedName };
        this.printerPurpose = purpose;
      },
    });
    this.#printerNameScope = scope;
    this.#printerNameLeave = coordinator;
    if (this.canManageStationPrinters) {
      const opening = this.#printerNameOpening;
      void profileOptions(this.api).then((profiles) => {
        if (this.#printerNameOpening === opening) this.purposeProfiles = profiles;
      });
      void purposeOptions(async () =>
        (await this.api.listStations()).map(({ id, name }) => ({ value: id, label: name })),
      ).then((stations) => {
        if (this.#printerNameOpening === opening) this.purposeStations = stations;
      });
    }
    void this.#selectPrinterName(this.#printerNameOpening);
  }

  /** Once the dialog has opened and focused its field, so typing replaces the filled-in name. */
  async #selectPrinterName(opening: number): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector<WtModal>("[data-test=name-printer-modal]")?.updateComplete;
    if (opening !== this.#printerNameOpening) return;
    const field = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=name-printer-modal] wt-input[name=new-printer-name]",
    );
    await field?.updateComplete;
    if (!field?.readonly) field?.select();
  }

  #finishPrinterName(opening: number): void {
    if (opening !== this.#printerNameOpening) return;
    this.#disposePrinterNameDraft();
    this.namingPrinter = null;
  }

  #disposePrinterNameDraft(): void {
    this.#printerNameOpening++;
    this.#printerNameScope?.dispose();
    this.#printerNameScope = undefined;
    this.#printerNameLeave = undefined;
  }
  @state() private discoveredNames: Record<string, string> = {};
  @state() private calibrationStep = 1;
  @state() private calibrationStarting = false;
  @state() private measurementOpen = false;
  @state() private sampleSent = false;
  @state() private detailEdit:
    | (DetailEditValues & {
        id: string;
        saving: boolean;
        error: string | null;
        /** A refusal the server tied to the name field, shown under it until the name changes. */
        nameRefusal: string | null;
      })
    | null = null;
  readonly #detailEditFeedback = new FormFeedback(this);
  #detailEditScope?: DraftScope<DetailEditValues>;
  /** What the form opened with, or last saved. */
  #detailEditBaseline?: DetailEditValues;
  @state() private testingDrawer = false;
  @state() private drawerTestSent = false;
  @state() private drawerOutcome = "";
  @state() private printingTest = false;
  @state() private printingSample = false;
  @state() private rulerNumber = "";
  #testEpoch = 0;
  #calibrationEpoch = 0;
  #calibrationShownEpoch = 0;
  @state() private testError: string | null = null;
  @state() private editingPrinter: EditablePrinter | null = null;
  #calibrationScope?: DraftScope<CalibrationSettings>;
  #calibrationLeave?: LeaveCoordinator;
  #calibrationOpening = 0;
  #calibrationOpenedByAdd = false;
  readonly #beforeCalibrationClose = async (reason: LeaveReason): Promise<boolean> =>
    this.submitting ||
    this.printingTest ||
    this.printingSample ||
    this.testingDrawer ||
    !this.#calibrationLeave ||
    (await this.#calibrationLeave.request({
      scopes: [this.#calibrationScope!.id],
      reason,
      proceed() {},
    })) === "proceeded";

  #calibrationValues(): CalibrationSettings {
    return receiptPrinterSettings(this.editingPrinter!);
  }

  #disposeCalibrationDraft(): void {
    this.#calibrationOpening++;
    this.calibrationStarting = false;
    this.#calibrationOpenedByAdd = false;
    this.#calibrationScope?.dispose();
    this.#calibrationScope = undefined;
    this.#calibrationLeave = undefined;
  }

  #finishCalibration(opening: number): void {
    if (opening !== this.#calibrationOpening) return;
    this.#disposeCalibrationDraft();
    this.editingPrinter = null;
    this.#closeTest();
    this.#clearPrinterEditor();
    const id = this.selectedPrinterId;
    if (id === null) return;
    void this.updateComplete.then(async () => {
      const details = this.renderRoot.querySelector<WtModal>("[data-test=printer-details-modal]");
      await details?.updateComplete;
      if (this.selectedPrinterId === id && !this.editingPrinter) {
        this.renderRoot
          .querySelector<HTMLElement>("[data-test=calibrate-printer-details]")
          ?.focus();
      }
    });
  }
  @state() private editingAgent: PrintAgentRow | null = null;
  #agentScope?: DraftScope<string>;
  #agentLeave?: LeaveCoordinator;
  #agentOpening = 0;
  readonly #agentAddress = new PrintAgentAddress(this.#url);
  #agentsReady = false;
  #agentTarget: string | null = null;
  #agentWrite?: Promise<void>;
  @state() private agentUnavailable = false;
  readonly #agentRefusals = new ListRefusalActions(this, "#agents-table", () => {
    this.agentUnavailable = false;
  });

  blocksNavigation(): Promise<void> | undefined {
    return this.#agentWrite;
  }

  #restoreAgentTarget(picked?: PrintAgentRow): void {
    const id = this.#agentAddress.agent;
    if (this.view !== "agents") this.agentUnavailable = false;
    if (id === this.#agentTarget) return;
    if (this.editingAgent && this.#agentTarget !== null) {
      const opening = this.#agentOpening;
      const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-agent-modal]");
      if (modal) modal.open = false;
      void Promise.resolve(modal?.updateComplete).then(() => {
        this.#finishAgentEdit(opening);
        this.#restoreAgentTarget();
      });
      return;
    }
    this.#agentTarget = null;
    if (id === null || (!picked && (!this.#agentsReady || this.#queries.failing("listAgents"))))
      return;
    const agent = picked ?? this.agents.find((row) => row.id === id && row.active);
    if (!agent) {
      this.agentUnavailable = true;
      this.#agentAddress.clear();
      return;
    }
    this.#agentTarget = id;
    this.agentUnavailable = this.formAttempted = false;
    this.errorKey = null;
    this.#editAgent(agent);
  }
  readonly #beforeAgentClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.submitting &&
    (await this.#agentLeave!.request({ scopes: [this.#agentScope!.id], reason, proceed() {} })) ===
      "proceeded";

  #editAgent(agent: PrintAgentRow): void {
    this.#disposeAgentDraft();
    this.editingAgent = { ...agent };
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-agent-modal]");
    if (modal) modal.open = true;
    const { coordinator, scope } = draftScopeFor<string>(this, {
      id: {},
      current: () => this.editingAgent!.name.trim(),
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (name) => {
        this.editingAgent = { ...this.editingAgent!, name };
      },
    });
    this.#agentLeave = coordinator;
    this.#agentScope = scope;
  }

  #finishAgentEdit(opening: number): void {
    if (opening !== this.#agentOpening) return;
    const id = this.editingAgent?.id;
    this.#disposeAgentDraft();
    this.editingAgent = null;
    this.#restoreEditFocus();
    if (id !== undefined && this.#agentTarget === id) this.#agentAddress.close(id);
    if (this.#agentAddress.agent === null) this.#agentTarget = null;
  }

  #disposeAgentDraft(): void {
    this.#agentOpening++;
    this.#agentScope?.dispose();
    this.#agentScope = undefined;
    this.#agentLeave = undefined;
  }
  /** Whether the open agent, printer or printer-name form has been submitted since it opened. */
  @state() private formAttempted = false;
  readonly #preview = new PrintQueuePreview(() => this.requestUpdate());
  @state() private jobs: Awaited<ReturnType<DashboardApi["listRecentJobs"]>> = [];
  @state() private moveOffer: PrintQueueMoveOffer | null = null;
  @state() private moveResult: { moved: number; skipped: number } | null = null;
  @state() private reprintElsewhere = false;
  @state() private completedJobsPage = 0;
  @state() private readingCompletedJobs = false;
  /** The job the Reprint dialog is open on: its row in `jobs`, or the last one it had there. */
  @state() private reprintJob: PrintJobRow | null = null;
  @state() private reprintsSending: ReadonlySet<string> = new Set();
  readonly #reprintApi: Pick<DashboardApi, "resendPrintJob" | "moveStuckPrintJobs"> = {
    moveStuckPrintJobs: (source, target, jobs) => this.api.moveStuckPrintJobs(source, target, jobs),
    resendPrintJob: async (id, printerId) => {
      const queuedAt = this.reprintJob?.createdAt;
      this.reprintsSending = new Set([...this.reprintsSending, id]);
      try {
        return await this.api.resendPrintJob(id, printerId);
      } catch (error) {
        if (this.reprintJob?.id === id) throw error;
        if (this.#preview.job && queuedAt !== undefined)
          this.#preview.reprintError = { queuedAt, code: codeOf(error) };
        else this.errorKey = codeOf(error);
        throw error;
      } finally {
        this.reprintsSending = new Set([...this.reprintsSending].filter((job) => job !== id));
      }
    },
  };
  @state() private reprintSentTo: string | null = null;
  /** The last print the edit or calibration dialog sent. */
  @state() private calibrationJobId: string | null = null;

  @state() private printerProfiles: PrinterProfileOffer[] = [];
  @state() private printerStations: PrinterStationName[] = [];
  /** Which of the Used by reads have answered: until both have, no usage does not mean none. */
  @state() private usageRead: ReadonlySet<"profiles" | "stations"> = new Set();

  @state() private deletingAgent: PrintAgentRow | null = null;
  #agentDeleteOpener: HTMLElement | null = null;

  // Pairing is venue-wide; challenges stay cached because each request's numbers are fixed.
  @state() private pairing: PairingModeState | undefined;
  @state() private pendingJoins: JoinRequestRow[] = [];
  /** Stays true while the list is read again, so a reload keeps the waiting agents drawn. */
  @state() private joinsRead = false;
  readonly #joinsLoading = new FirstListRead(
    this,
    () => this.addingAgent && !this.joinsRead && this.#shownRefreshError === null,
  );
  /** The request itself, not its place in the waiting list: a request that leaves the list keeps the
   * number window open, so the person can see why it is refused. */
  @state() private openRequest: JoinRequestRow | null = null;
  @state() private challenges: Record<string, string[]> = {};
  @state() private numbersFailure: { error: unknown } | null = null;
  /** The number window's own refusal, shown above its Cancel. */
  @state() private joinError: string | null = null;
  /** Counts the numbers reads, so an earlier read's failure never shows over a later one's. */
  #numbersReads = 0;
  readonly #numbersRead = new FirstListRead(
    this,
    () =>
      this.openRequest !== null &&
      this.challenges[this.openRequest.id] === undefined &&
      this.numbersFailure === null &&
      this.joinError === null,
  );
  @state() private armedDenyId: string | null = null;

  @state() private discovered: DiscoveredPrinter[] = [];
  @state() private showAllBluetooth = false;
  @state() private pairingDevice: DiscoveredPrinter | null = null;
  /** Held only while the Pair dialog is open. */
  @state() private pairPin = "";
  @state() private pairAttempted = false;
  /** The server refused the PIN; shown under the field until it changes. */
  @state() private pairRefused = false;
  @state() private pairErrorKey: string | null = null;
  #bluetoothBusyParams?: { kind?: unknown; seconds?: unknown };
  @state() private pairSubmitting = false;
  #pairEpoch = 0;
  #pairScope?: DraftScope<string>;
  /** The switched-off Bluetooth printer Pair again looks for, and the scan's entry for it once
   * found. */
  @state() private pairAgain: { printer: Printer; found: DiscoveredPrinter | null } | null = null;
  @state() private pairedAgainName: string | null = null;
  @state() private pairAgainSwitching = false;
  #pairAgainOpening = 0;
  /** Holds no value: the parent of the Pair dialog's PIN, so closing Pair again asks about it. */
  #pairAgainScope?: DraftScope<null>;
  #pairAgainLeave?: LeaveCoordinator;
  readonly #beforePairAgainClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#pairAgainLeave ||
    (await this.#pairAgainLeave.request({
      scopes: [this.#pairAgainScope!.id],
      reason,
      proceed() {},
    })) === "proceeded";
  #pairLeave?: LeaveCoordinator;
  readonly #beforePairClose = async (reason: LeaveReason): Promise<boolean> =>
    this.pairSubmitting ||
    !this.#pairLeave ||
    (await this.#pairLeave.request({
      scopes: [this.#pairScope!.id],
      reason,
      proceed() {},
    })) === "proceeded";
  @state() private commands: Record<string, TrackedCommand> = {};
  /** Command key to answerBy for each pairing that succeeded while Add a printer or Pair again is open. */
  @state() private pairedDevices: Record<string, number> = {};
  @state() private bluetoothDeleteWarnings: Record<
    string,
    { name: string; agentName: string | null }[]
  > = {};
  readonly #commandClock = new TickingClock(this, SCAN_POLL_MS, undefined, {
    startOnConnect: false,
    onTick: () => void this.#commandTick(),
  });
  #commandReadInFlight = false;
  /** Rebuilt in `willUpdate`, so a row's cells look these up instead of scanning per row. */
  #pairedReports = new Map<string, DiscoveredPrinter>();
  #commandEpoch = 0;
  /** Orders a scan read against live answers received while it was in flight. */
  #readCount = 0;
  /** `#readCount` at the live query's last answer. The query starts its next read only after that
   * answer (`#schedule`, `packages/dashboard-kit/src/live-data.ts`), so the read began later. */
  #liveReadFloor = 0;
  /** Not `submitting`: the listen runs for seconds and must not block Add or Register. */
  @state() private scanning = false;
  @state() private probeHost = "";
  @state() private probePort = "9100";
  readonly #probeFeedback = new FormFeedback(this);
  /** Address fields the server refused, each shown until the owner changes it. */
  @state() private probeRefused: Partial<Record<"host" | "port", string>> = {};
  /** A refused address check that names no field, shown above Check address. */
  @state() private probeErrorKey: string | null = null;
  @state() private probeStatus:
    "idle" | "pending" | "found" | "missing" | "registered" | "page_printer" = "idle";
  #probeTarget: PrinterAddressProbe | undefined;
  @state() private scanningAgents = false;
  readonly #agentClock = new TickingClock(this, SCAN_POLL_MS, undefined, {
    startOnConnect: false,
    onTick: () => void this.#agentTick(),
  });
  #agentScanUntil = 0;
  #agentReadInFlight = false;
  #agentEpoch = 0;
  readonly #agentDecisions = new Set<Promise<void>>();
  @state() private holdStatus: PairingHoldStatus = "idle";
  /** The taken hold's lapse, shown before the live read of the window next answers. */
  @state() private takenUntil: string | null = null;
  /** The refusal that failed the hold, kept while the hold's status is `failed`. It becomes the
   *  dialog's message when the hold fails and again whenever an agent scan starts; other actions
   *  replace that message. */
  #holdErrorKey: string | null = null;
  readonly #hold = new PairingHold(
    this,
    () => this.api,
    (status, code, openUntil) => {
      const previous = this.#holdErrorKey;
      this.holdStatus = status;
      this.takenUntil = status === "held" ? openUntil : null;
      this.#holdErrorKey = status === "failed" ? code : null;
      if (this.#holdErrorKey !== null) this.errorKey = this.#holdErrorKey;
      else if (previous !== null && this.errorKey === previous) this.errorKey = null;
    },
  );
  // `#scanUntil` is wall-clock because a throttled background tab stretches the ticks;
  // `#scanInFlight` stops the next tick overlapping a slow read whose older reply could overwrite
  // `discovered`.
  readonly #scanClock = new TickingClock(this, SCAN_POLL_MS, undefined, {
    startOnConnect: false,
    onTick: () => void this.#scanTick(),
  });
  #scanUntil = 0;
  #scanInFlight = false;
  #scanEpoch = 0;
  readonly #renewClock = new TickingClock(this, DISCOVERY_RENEW_MS, undefined, {
    startOnConnect: false,
    onTick: () => void this.#renew(),
  });
  #registeredDevices = new Set<string>();
  #editTrigger?: HTMLElement;
  @state() private errorKey: string | null = null;
  /** Printers whose test page request has not answered yet. */
  @state() private testPagesPrinting: ReadonlySet<string> = new Set();
  /** The printer a test page was last sent to, while its notice shows. */
  @state() private testPageSent: string | null = null;
  /** The last failure of a read of the A4 printers made outside `#queries`, which holds its own
   * reads' failures. */
  @state() private refreshErrorKey: string | null = null;
  /** Add an agent's own failed poll, apart from `refreshErrorKey` so that its recovery never clears
   * another read's failure, even one with the same code. */
  @state() private agentPollError: string | null = null;
  /** Counts the join request reads sent, the poll's and the live ones. */
  #joinReads = 0;
  /** `#joinReads` at the failed poll: only a read sent since may clear its failure. */
  #agentPollFailedRead = 0;
  @state() private addedPrinterName: string | null = null;
  /** The portable printer whose QR label or NFC sticker window is open. */
  @state() private labelPrinterId: string | null = null;
  #labelOpener: HTMLElement | null = null;
  #labelWindow: EquipmentLabelWindow = "qr";

  #deleteIsPage = false;
  #deletePrinter = { name: "", bluetooth: false };
  @state() private everyStationId: string | null = null;
  @state() private everyStationSending = false;
  @state() private everyStationRefusal: string | null = null;
  /** The printer last put on every station, while its notice shows. */
  @state() private everyStationDone: string | null = null;
  #everyStationOpener: HTMLElement | null = null;
  #everyStationOpening = 0;
  readonly #deleteDialog = new HardwareDeleteDialog(this, () => this.api, {
    notFound: ["printer.not_found", "page_printer.not_found"],
    pauseImpactDuringDelete: true,
    send: (id) =>
      this.#deleteIsPage ? this.api.deletePagePrinter(id) : this.#deleteReceiptPrinter(id),
    onGone: (id, source) => {
      this.#printerGone(id, true);
      if (source === "send" && this.isConnected) return this.#load();
    },
    beforeDeleted: (id) => {
      if (this.selectedPrinterId !== id) return;
      this.#resetPrinterSections();
      this.selectedPrinterId = null;
      void this.#printerHistory.close(id, ["editor", "step"]);
      return this.updateComplete;
    },
    onDeleted: (id) => {
      this.#printerGone(id, false, this.#tabAction("open-add-printer"));
      if (this.isConnected) return this.#load();
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("view") && this.view !== "queue") this.queuePrinter = null;
    // A new A4 list supersedes a failed test-page read's message, as a fresh read of the rows.
    if (changed.has("pagePrinters") && !this.#retry.out) this.#testPages.readError = null;
    this.#preview.refresh(this.jobs);
    if (changed.has("jobs") && this.reprintJob !== null) {
      const id = this.reprintJob.id;
      const fresh = this.jobs.find((job) => job.id === id);
      // A job that left the list (newer printouts push older ones out) keeps its last row.
      if (fresh !== undefined && !fresh.canResend && !fresh.stuck && !this.reprintsSending.has(id))
        this.reprintJob = null;
      else this.reprintJob = fresh ?? this.reprintJob;
    }
    if (
      changed.has("canManage") &&
      !this.canManage &&
      this.pagePrinters.some(({ id }) => id === this.detailEdit?.id)
    )
      this.#disposeDetailDrafts();
    if (changed.has("discovered")) {
      this.#pairedReports = new Map();
      for (const d of this.discovered)
        if (
          d.transport === "bluetooth" &&
          d.paired === true &&
          d.printerId !== null &&
          !this.#pairedReports.has(d.printerId)
        )
          this.#pairedReports.set(d.printerId, d);
    }
    // The dialog's own close report comes a task later, or never if it was not yet drawn, and a
    // printer active again by then would bring the dialog back.
    if (
      changed.has("printers") &&
      this.everyStationId !== null &&
      this.#everyStationPrinter === undefined
    )
      this.#closeEveryStation();
  }

  override disconnectedCallback(): void {
    this.#retriedError = null;
    this.#deleteDialog.close();
    this.#closeEveryStation();
    this.#disposeDetailDrafts();
    this.#disposeCalibrationDraft();
    this.editingPrinter = null;
    this.#disposeAgentDraft();
    this.#disposePrinterNameDraft();
    this.#disposeAddressDraft();
    this.#disposePairAgainDraft();
    this.editingAgent = this.#agentTarget = null;
    this.#agentsReady = false;
    this.#endScan();
    this.#renewClock.stop();
    this.#stopAgentModal();
    this.#stopCommandPoll();
    this.#resetPair();
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    this.refreshErrorKey = this.agentPollError = null;
    this.armedDenyId = null;
    await this.#watchLists();
  }

  #listReads: Promise<unknown> = Promise.resolve();
  /** What the panel said at Try again, which it says until the retry ends if nothing else fails. */
  #retriedError: string | null = null;
  readonly #retry = new PanelRetry(
    this,
    "wt-data-table, [data-test=printer-refresh-error]",
    async () => {
      this.armedDenyId = null;
      this.#retriedError = this.#shownRefreshError;
      this.refreshErrorKey = null;
      void this.#watchLists(this.#startReads(this.#jobsPageAsked));
      await this.#testPages.readAgain();
      // An action's reload replaces these reads, which then settle at once.
      let waited;
      do await (waited = this.#listReads);
      while (waited !== this.#listReads);
      this.#retriedError = null;
    },
  );

  /** The found printers' read, then the rest. */
  #startReads(jobsPage: number): Promise<void>[] {
    return [
      this.#queries.watch("listDiscoveredPrinters", [], (devices) => {
        this.#setDiscovered(devices);
        this.#liveReadFloor = ++this.#readCount;
      }),
      this.#queries.watch("listAgents", [], (agents) => {
        this.agents = agents;
        this.#agentsReady = true;
        this.#restoreAgentTarget();
      }),
      this.#queries.watch("listPrinters", [], (printers) => {
        const listed = new Set(printers.map(({ id }) => id));
        const gone = this.printers.filter(({ id }) => !listed.has(id));
        this.printers = printers;
        this.#printersReady = true;
        for (const { id } of gone) this.#printerGone(id, true);
        this.#restorePrinterTarget();
      }),
      this.#watchJobs(jobsPage),
      this.#queries.watch("listPrinterProfiles", [], (printerProfiles) => {
        this.printerProfiles = printerProfiles;
        this.usageRead = new Set([...this.usageRead, "profiles"]);
      }),
      this.#queries.watch("listPrinterStationNames", [], (printerStations) => {
        this.printerStations = printerStations;
        this.usageRead = new Set([...this.usageRead, "stations"]);
      }),
      this.#queries.watch("listPagePrinters", [], (pagePrinters) => {
        this.pagePrinters = pagePrinters;
        this.#pagePrintersReady = true;
        this.#restorePrinterTarget();
        this.#pagePrinterLiveAt = ++this.#pagePrinterReads;
      }),
      this.#queries.watch("listPagePrinterSummaries", [], (rows) => {
        this.pagePrinterSummaries = new Map(rows.map((row) => [row.id, row]));
      }),
      this.#queries.watch("pairingMode", [], (pairing) => {
        this.pairing = pairing;
      }),
      this.#queries.watchSent(
        "joinRequests",
        ["print_agent"],
        async (read) => ({ sent: ++this.#joinReads, pendingJoins: await read() }),
        ({ sent, pendingJoins }) => {
          this.#setPendingJoins(pendingJoins);
          if (sent > this.#agentPollFailedRead) this.agentPollError = null;
        },
      ),
    ];
  }

  async #watchLists(reads = this.#startReads(this.completedJobsPage)): Promise<void> {
    this.#loadFailed = false;
    this.#listReads = Promise.allSettled(reads);
    const [found, ...lists] = reads;
    // The page opens on the other lists whether or not the found printers could be read.
    const foundSettled = found!.catch(() => {});
    try {
      await Promise.all(lists);
      if (!this.view) {
        this.view = this.#defaultView();
        if (this.#url.read("dashboard") === "printers") this.#url.write({ view: this.view }, true);
      }
      await foundSettled;
    } catch {
      this.#loadFailed = true;
    } finally {
      this.loading = false;
    }
  }

  /** The page last asked for, which a failed read leaves apart from the one shown. */
  #jobsPageAsked = 0;

  #watchJobs(page: number): Promise<void> {
    this.#jobsPageAsked = page;
    return this.#queries.watch("listRecentJobs", page === 0 ? [] : [page], (jobs) => {
      this.completedJobsPage = page;
      this.jobs = jobs;
    });
  }

  async #showCompletedJobs(page: number): Promise<void> {
    if (this.readingCompletedJobs) return;
    this.#savedPrinterRefusals.clear();
    const focused = this.shadowRoot?.activeElement as HTMLElement | null | undefined;
    this.readingCompletedJobs = true;
    try {
      await this.#watchJobs(page);
    } catch {
      // `#queries` holds the failure, which the panel shows.
    } finally {
      this.readingCompletedJobs = false;
      await this.updateComplete;
      if (
        focused?.hasAttribute("disabled") &&
        this.ownerDocument.activeElement === this.ownerDocument.body
      )
        this.renderRoot.querySelector<HTMLElement>("[data-history-page]:not([disabled])")?.focus();
    }
  }

  async #mutate(action: () => Promise<unknown>): Promise<void> {
    this.errorKey = null;
    try {
      await action();
      await this.#load();
    } catch (error) {
      this.errorKey = codeOf(error);
    }
  }

  get #usageAnswering(): typeof this.usageRead {
    const answering = new Set(this.usageRead);
    if (this.#queries.failing("listPrinterProfiles")) answering.delete("profiles");
    if (this.#queries.failing("listPrinterStationNames")) answering.delete("stations");
    return answering;
  }

  // ── Agents: join-and-accept ──────────────────────────────────────────────────────────────────────

  /** Disarms any armed deny, since that row may no longer exist. */
  async #reloadJoins(): Promise<void> {
    this.armedDenyId = null;
    const [pairing, pendingJoins] = await Promise.all([
      this.api.pairingMode(),
      this.api.joinRequests("print_agent"),
    ]);
    this.pairing = pairing;
    this.#setPendingJoins(pendingJoins);
  }

  #setPendingJoins(requests: JoinRequestRow[]): void {
    this.pendingJoins = requests;
    this.joinsRead = true;
  }

  async #reloadAgents(): Promise<void> {
    this.agents = await this.api.listAgents();
  }

  readonly #openAgentModal = (): void => {
    if (this.addingAgent) return;
    this.#agentRefusals.clear();
    this.#agentEpoch++;
    this.errorKey = null;
    this.addingAgent = true;
    void this.#hold.start();
    void this.#scanAgents();
    this.#agentClock.start();
  };

  #stopAgentModal(): void {
    if (!this.addingAgent) return;
    this.errorKey = null;
    this.addingAgent = false;
    this.#agentEpoch++;
    this.#agentReadInFlight = false;
    if (this.agentPollError !== null && this.pendingJoins.length === 0) this.joinsRead = false;
    this.openRequest = this.agentPollError = null;
    this.#agentClock.stop();
    this.scanningAgents = false;
    this.#hold.stop(
      this.#agentDecisions.size === 0 ? undefined : Promise.allSettled(this.#agentDecisions),
    );
  }

  async #scanAgents(): Promise<void> {
    if (this.scanningAgents) return;
    this.errorKey = this.#holdErrorKey;
    this.scanningAgents = true;
    this.#agentScanUntil = Date.now() + AGENT_SCAN_LISTEN_MS;
    await this.#agentTick();
  }

  async #agentTick(): Promise<void> {
    if (!this.addingAgent || this.#agentReadInFlight) return;
    this.#agentReadInFlight = true;
    const epoch = this.#agentEpoch;
    const sent = ++this.#joinReads;
    try {
      const api = this.api.background ?? this.api;
      const pending = await api.joinRequests("print_agent");
      if (epoch === this.#agentEpoch && this.addingAgent && this.isConnected) {
        this.#setPendingJoins(pending);
        this.agentPollError = null;
      }
    } catch (error) {
      if (epoch !== this.#agentEpoch) return;
      this.agentPollError = codeOf(error);
      this.#agentPollFailedRead = sent;
      this.scanningAgents = false;
    } finally {
      if (epoch === this.#agentEpoch) {
        this.#agentReadInFlight = false;
        if (Date.now() >= this.#agentScanUntil) this.scanningAgents = false;
      }
    }
  }

  /** Fetches the numbers only the first time: the server fixes them at join. */
  async #openRequest(request: JoinRequestRow): Promise<void> {
    this.errorKey = null;
    this.joinError = null;
    this.openRequest = request;
    if (this.challenges[request.id] === undefined) await this.#readNumbers(request.id);
  }

  async #readNumbers(id: string): Promise<void> {
    const read = ++this.#numbersReads;
    this.numbersFailure = null;
    this.joinError = null;
    try {
      const { choices } = await this.api.joinChallenge(id);
      // Each read answers in its own order, and shown numbers must not move under a finger.
      if (this.challenges[id] === undefined)
        this.challenges = { ...this.challenges, [id]: choices };
    } catch (error) {
      if (read !== this.#numbersReads || this.openRequest?.id !== id) return;
      if (isUnreachableReadError(error) || codeOf(error) === "server.internal")
        this.numbersFailure = { error };
      else this.joinError = codeOf(error);
    }
  }

  readonly #closeRequest = (): void => {
    this.openRequest = null;
    this.joinError = null;
  };

  /** Leaves a window since opened for another request alone. */
  #closeDecidedRequest(id: string): void {
    if (this.openRequest?.id === id) this.#closeRequest();
  }

  /** Denying cannot be undone, so it takes a second, confirming click. */
  #onDeny(id: string): void {
    if (this.armedDenyId === id) {
      this.armedDenyId = null;
      void this.#deny(id);
      return;
    }
    this.armedDenyId = id;
  }

  #waitForAgentDecision(decision: Promise<void>): Promise<void> {
    this.#agentDecisions.add(decision);
    return decision.finally(() => {
      this.#agentDecisions.delete(decision);
    });
  }

  async #deny(id: string): Promise<void> {
    this.errorKey = null;
    try {
      await this.#waitForAgentDecision(this.api.denyJoinRequest(id));
      this.#closeDecidedRequest(id);
      await this.#reloadJoins();
    } catch (error) {
      this.errorKey = codeOf(error);
    }
  }

  /** A wrong number has already deleted the request when `device.join_mismatch` arrives, so that code
   * closes the dialog and re-reads the queue; any other fault leaves the dialog open for a retry. */
  async #accept(request: JoinRequestRow, choice: string): Promise<void> {
    if (this.submitting) return;
    this.errorKey = null;
    this.joinError = null;
    this.submitting = true;
    this.acceptingChoice = choice;
    try {
      await this.#waitForAgentDecision(
        this.api.acceptPrintAgentJoinRequest(request.id, { choice }),
      );
      this.#closeDecidedRequest(request.id);
      await Promise.all([this.#reloadJoins(), this.#reloadAgents()]);
    } catch (error) {
      const code = codeOf(error);
      if (code !== "device.join_mismatch" && this.openRequest?.id === request.id) {
        this.joinError = code;
        return;
      }
      this.errorKey = code;
      if (code === "device.join_mismatch") {
        this.#closeDecidedRequest(request.id);
        try {
          await this.#reloadJoins();
        } catch (reloadError) {
          this.errorKey = codeOf(reloadError);
        }
      }
    } finally {
      this.submitting = false;
      this.acceptingChoice = null;
    }
  }

  async #revokeAgent(id: string): Promise<void> {
    this.submitting = true;
    await this.#mutate(async () => {
      await this.api.revokeAgent(id);
      this.deletingAgent = null;
      await this.updateComplete;
      this.#tabAction("open-add-agent")?.focus();
    });
    this.submitting = false;
    if (this.deletingAgent === null) {
      await this.updateComplete;
      this.#tabAction("open-add-agent")?.focus();
    }
  }

  async #allowAgent(id: string): Promise<void> {
    this.submitting = true;
    this.allowingAgentId = id;
    await this.#mutate(async () => {
      await this.api.allowAgent(id);
      await this.#closeModal("new-agent-modal");
    });
    this.submitting = false;
    this.allowingAgentId = null;
  }

  // ── Printers ───────────────────────────────────────────────────────────────────────────────────

  #scanWanted(): boolean {
    return this.addingPrinter || this.pairAgain !== null;
  }

  async #loadDiscovered(epoch = this.#scanEpoch, passive = false): Promise<void> {
    const api = passive ? (this.api.background ?? this.api) : this.api;
    const started = ++this.#readCount;
    const devices = await api.listDiscoveredPrinters();
    if (epoch !== this.#scanEpoch || !this.#scanWanted() || !this.isConnected) return;
    // A live answer that arrived after this read started is kept: it may be the newer one.
    if (this.#liveReadFloor > started) return;
    this.#setDiscovered(devices);
  }

  get #discoveredFailing(): boolean {
    return this.discoveredError !== null || this.#queries.failing("listDiscoveredPrinters");
  }

  // Keep successful additions hidden even if the subsequent inventory refresh fails.
  #setDiscovered(devices: DiscoveredPrinter[]): void {
    this.discoveredError = null;
    this.discovered = devices.map((device) => ({
      ...device,
      alreadyRegistered: device.alreadyRegistered || this.#registeredDevices.has(deviceKey(device)),
    }));
    this.#absorbCommands(devices);
    this.#findPairAgain();
    if (this.probeStatus === "pending") {
      const outcome = this.#probeOutcome();
      if (outcome !== undefined) {
        this.#addressScope?.commit(this.#addressValues());
        this.probeStatus = outcome;
      }
    }
  }

  /** What the address check found, judged against the current scan and registrations. */
  #probeOutcome(found = this.#found()): "found" | "registered" | "page_printer" | undefined {
    const target = this.#probeTarget;
    if (!target) return undefined;
    const matches = found.filter(({ reports }) =>
      reports.some(
        (device) =>
          device.transport === "network_tcp" &&
          device.host === target.host &&
          device.port === target.port &&
          Date.parse(device.lastSeenAt) >= target.requestedAt,
      ),
    );
    if (matches.length === 0) return undefined;
    const listed = matches.filter((row) => this.#listed(row));
    const match = listed.find(({ office }) => office?.kind !== "refused") ?? listed[0];
    if (!match) return "registered";
    return match.office ? "page_printer" : "found";
  }

  /** A found printer can be added after the check answered, which hides the row it pointed at. */
  #probeShown(found: FoundPrinter[]): typeof this.probeStatus {
    const status = this.probeStatus;
    return status === "found" || status === "page_printer"
      ? (this.#probeOutcome(found) ?? status)
      : status;
  }

  #probeValidate(): Partial<Record<"host" | "port", string>> {
    const port = Number(this.probePort);
    const errors: Partial<Record<"host" | "port", string>> = {};
    if (!isProbeIpAddress(this.probeHost.trim())) errors.host = t("printers.probe_host_invalid");
    if (!/^\d+$/.test(this.probePort) || !Number.isInteger(port) || port < 1 || port > 65535)
      errors.port = t("printers.port_invalid");
    return errors;
  }

  async #probe(): Promise<void> {
    if (this.probeStatus === "pending") return;
    this.#probeFeedback.press();
    this.probeRefused = {};
    if (Object.keys(this.#probeValidate()).length) {
      this.#focusFirstInvalid("[data-test=probe-panel]");
      return;
    }
    await this.#scan({ host: this.probeHost.trim(), port: Number(this.probePort) });
  }

  /** Once the form has rendered its field messages, focuses the first invalid field in it. */
  #focusFirstInvalid(form: string): void {
    void this.updateComplete.then(() => {
      const root = this.renderRoot.querySelector(form);
      if (root) void focusFirstInvalid(root);
    });
  }

  /** Listen for automatic discovery or the separately expiring address check. */
  async #scan(address?: { host: string; port: number }): Promise<void> {
    if (!address && this.scanning) return;
    this.#endScan();
    this.#probeTarget = undefined;
    this.probeStatus = address ? "pending" : "idle";
    this.errorKey = null;
    this.probeErrorKey = null;
    this.scanning = true;
    const epoch = ++this.#scanEpoch;
    try {
      const target = address ? await this.api.probePrinterAddress(address) : undefined;
      if (!address) await this.api.startPrinterDiscovery();
      if (epoch !== this.#scanEpoch) return;
      this.#probeTarget = target;
      if (!this.isConnected || !this.#scanWanted()) return this.#endScan();
      if (!address) this.#renewClock.start();
      await this.#loadDiscovered(epoch);
      if (epoch !== this.#scanEpoch) return;
      if (!this.isConnected || !this.#scanWanted()) return this.#endScan();
      this.#scanUntil =
        Date.now() + (target ? target.expiresAt - target.requestedAt : SCAN_LISTEN_MS);
      this.#scanClock.start();
    } catch (error) {
      if (epoch !== this.#scanEpoch) return;
      this.probeStatus = "idle";
      const field = refusedField(error);
      if (
        address &&
        codeOf(error) === "management.request_invalid" &&
        (field === "host" || field === "port")
      ) {
        this.probeRefused = {
          [field]: t(field === "host" ? "printers.probe_host_invalid" : "printers.port_invalid"),
        };
        this.#focusFirstInvalid("[data-test=probe-panel]");
      } else if (address) this.probeErrorKey = codeOf(error);
      else this.errorKey = codeOf(error);
      this.#endScan();
    }
  }

  async #scanTick(): Promise<void> {
    if (this.#scanInFlight) return;
    this.#scanInFlight = true;
    const epoch = this.#scanEpoch;
    try {
      await this.#loadDiscovered(epoch, true);
    } catch (error) {
      if (epoch !== this.#scanEpoch) return;
      this.discoveredError = codeOf(error);
      this.probeStatus = "idle";
      this.#endScan();
      return;
    } finally {
      if (epoch === this.#scanEpoch) this.#scanInFlight = false;
    }
    if (epoch !== this.#scanEpoch) return;
    if (Date.now() >= this.#scanUntil) this.#endScan();
  }

  /** A failure is not shown: the next renewal retries well before the window lapses. */
  async #renew(): Promise<void> {
    await (this.api.background ?? this.api).renewPrinterDiscovery().catch(() => undefined);
  }

  #endScan(): void {
    this.#scanEpoch++;
    this.#scanClock.stop();
    this.#scanInFlight = false;
    this.scanning = false;
    if (this.probeStatus === "pending") this.probeStatus = "missing";
  }

  #disabledPrinter(device: DiscoveredPrinter): Printer | undefined {
    return device.ippOnly
      ? undefined
      : this.printers.find((printer) => printer.id === device.printerId && !printer.active);
  }

  /**
   * An office printer's row, matched against the venue's page printers by its IPP queue and the
   * agent reporting it — never by the receipt printers' marks. Undefined for any other device, and
   * for a disabled receipt registration, which stays re-addable as one.
   */
  #officeRow(device: DiscoveredPrinter): OfficeRow | undefined {
    if (device.office === undefined && device.pagePrinter !== true && device.ippOnly !== true)
      return undefined;
    if (this.#disabledPrinter(device) !== undefined) return undefined;
    const report = device.office;
    if (report === undefined || !device.host)
      return { kind: "refused", reason: "printers.page_printer_no_answer" };
    const host = device.host.toLowerCase();
    // A switched-off registration is added again through Add, which switches it back on.
    const match = this.pagePrinters.find(
      (p) =>
        p.active &&
        p.host.toLowerCase() === host &&
        p.port === report.port &&
        p.resourcePath === report.resourcePath,
    );
    if (match?.agentId === device.agentId) return { kind: "added" };
    if (!report.printable) return { kind: "refused", reason: OFFICE_REFUSAL[report.reason] };
    // The server registers only from the named agent's own report.
    if (device.officeLent) return { kind: "refused", reason: "printers.page_printer_lent" };
    const entry = {
      agentId: device.agentId,
      host: device.host,
      port: report.port,
      path: report.resourcePath,
    };
    if (match === undefined) return { kind: "add", entry };
    return { kind: "repoint", entry, agentGone: match.agentId === null };
  }

  #found(): FoundPrinter[] {
    return foundPrinters(this.discovered, (device) => this.#officeRow(device), this.agents);
  }

  /** An added printer is left out: there is nothing to do on the agent it is added through. */
  #listed({ device, office }: FoundPrinter): boolean {
    return office ? office.kind !== "added" : this.#canAdd(device);
  }

  #openPagePrinterAdd(
    rowKey: string,
    device: DiscoveredPrinter,
    entry: PagePrinterEntry,
    distinguish: boolean,
  ): void {
    this.#holdAddPrinterPosition();
    const label = discoveredPrinterLabel(device);
    this.addingPagePrinter = {
      rowKey,
      device,
      entry,
      description: `${t("printers.purpose_office_kind")} · ${printerConnection(device, { office: true, distinguish })}`,
      suggestedName: label,
    };
  }

  async #registerPagePrinter(key: string, entry: PagePrinterEntry): Promise<void> {
    if (this.pagePrinterSending.has(key)) return;
    this.pagePrinterSending = new Set([...this.pagePrinterSending, key]);
    this.pagePrinterRefusals = Object.fromEntries(
      Object.entries(this.pagePrinterRefusals).filter(([refused]) => refused !== key),
    );
    try {
      await this.api.registerPagePrinter(entry);
    } catch (error) {
      this.pagePrinterRefusals = { ...this.pagePrinterRefusals, [key]: codeOf(error) };
      return;
    } finally {
      this.pagePrinterSending = new Set(
        [...this.pagePrinterSending].filter((sending) => sending !== key),
      );
    }
    await this.#refreshPagePrinters();
  }

  async #refreshPagePrinters(): Promise<void> {
    try {
      await this.#readPagePrinters();
    } catch (error) {
      this.refreshErrorKey = codeOf(error);
    }
  }

  async #readPagePrinters(): Promise<void> {
    const started = ++this.#pagePrinterReads;
    const rows = await this.api.listPagePrinters();
    if (this.#pagePrinterLiveAt > started) return;
    this.pagePrinters = rows;
  }

  #canAdd(device: DiscoveredPrinter): boolean {
    return (
      !this.#registeredDevices.has(deviceKey(device)) &&
      (!device.alreadyRegistered || this.#disabledPrinter(device) !== undefined)
    );
  }

  /** A Bluetooth device registered to a switched-on printer that no agent reports paired, such as
   * one unpaired on the box outside Waitron: it is offered Pair, which adds nothing. */
  #canPairOnly(device: DiscoveredPrinter): boolean {
    const printer =
      device.transport === "bluetooth"
        ? this.printers.find(({ id, active }) => id === device.printerId && active)
        : undefined;
    return printer !== undefined && !this.#pairedReports.has(printer.id);
  }

  async #registerDiscovered(device: DiscoveredPrinter): Promise<void> {
    if (this.submitting || !this.#canAdd(device)) return;
    const key = deviceKey(device);
    const name = (
      device.retainedName ??
      this.discoveredNames[key] ??
      this.#disabledPrinter(device)?.name ??
      discoveredPrinterLabel(device)
    ).trim();
    this.#printerNameFeedback.press();
    if (!name) {
      this.#focusFirstInvalid("[data-test=name-printer-modal]");
      return;
    }
    const purpose =
      this.namingPrinter === device && this.canManageStationPrinters
        ? this.printerPurpose
        : emptyPurpose();
    if (!validPurpose(purpose)) return;
    const assignments = submittedPurpose(purpose);
    const opening = this.#printerNameOpening;
    const addOpening = this.#addPrinterOpening;
    const scope = this.#printerNameScope;
    const guarded = this.#printerNameLeave !== undefined;
    const addressScope = this.#addressScope;
    const address = this.#addressValues();
    const registersAddress =
      device.transport === "network_tcp" &&
      device.host === address.host &&
      String(device.port ?? 9100) === address.port;
    const active = () => this.isConnected && opening === this.#printerNameOpening;
    this.submitting = true;
    this.errorKey = null;
    this.purposeRefused = {};
    try {
      const disabled = this.#disabledPrinter(device);
      const { id: createdId, outcome } = await this.api.createPrinter(
        device.transport === "network_tcp"
          ? {
              name,
              transport: device.transport,
              host: device.host ?? undefined,
              port: device.port ?? 9100,
              ...assignments,
            }
          : { name, transport: device.transport, localKey: device.localKey, ...assignments },
      );
      if (!this.isConnected) return;
      if (addOpening === this.#addPrinterOpening && registersAddress) addressScope?.commit(address);
      if (active()) scope?.commit({ name, purpose });
      else if (
        scope &&
        (this.namingPrinter !== null ||
          addOpening !== this.#addPrinterOpening ||
          !this.addingPrinter)
      ) {
        await this.#load();
        return;
      }
      this.addedPrinterName = name;
      this.#registeredDevices.add(deviceKey(device));
      if (
        device.transport === "network_tcp" &&
        device.host === this.#probeTarget?.host &&
        device.port === this.#probeTarget?.port
      )
        this.probeStatus = "registered";
      this.discovered = this.discovered.map((candidate) =>
        deviceKey(candidate) === deviceKey(device)
          ? { ...candidate, alreadyRegistered: true }
          : candidate,
      );
      if (scope?.isDirty()) {
        await this.#load();
        return;
      }
      if (scope && guarded) {
        const nameModal = this.renderRoot.querySelector<WtModal>("[data-test=name-printer-modal]");
        nameModal?.closeAfter("saved");
        if (nameModal) await nameModal.updateComplete;
        this.#finishPrinterName(opening);
        if (!addressScope?.isDirty()) {
          const addModal = this.renderRoot.querySelector<WtModal>("[data-test=new-printer-modal]");
          addModal?.closeAfter("saved");
          if (addModal) await addModal.updateComplete;
          this.#finishAddPrinter(addOpening);
        }
      } else {
        await this.#closeModal("name-printer-modal");
        await this.#closeModal("new-printer-modal");
      }
      const calibrate =
        outcome === "enabled" ||
        outcome === "restored" ||
        disabled ||
        device.retainedName !== undefined
          ? undefined
          : () => {
              this.#openPrinter({
                id: createdId,
                name,
                transport: device.transport,
                host: device.host ?? null,
                port: device.port ?? (device.transport === "network_tcp" ? 9100 : null),
                localKey: device.localKey ?? null,
                pollId: null,
                paperWidth: "80mm",
                resolution: "180dpi",
                hasCashDrawer: false,
                portable: false,
                pickupRoles: ["receipt", "payment_slip"],
                holder: null,
                pendingJobs: 0,
                lastPrintAt: null,
                lastDeliveryFailure: null,
                lastDeliveryFailureAt: null,
                lastPrintAgentId: null,
                active: true,
              });
              this.#calibrationOpenedByAdd = true;
            };
      calibrate?.();
      await this.#load();
    } catch (error) {
      if (active()) {
        const field = scope && purposeRefusal(error);
        if (field) this.purposeRefused = { [field]: codeMessage(codeOf(error)) };
        else {
          this.#bluetoothBusyParams = refusalParams(error);
          this.errorKey = codeOf(error);
        }
      }
    } finally {
      this.submitting = false;
    }
  }

  // ── Bluetooth pairing ────────────────────────────────────────────────────────────────────────────

  #commandKeyOf(device: DiscoveredPrinter): string {
    return commandKey(device.agentId, device.localKey!);
  }

  #trackCommand(
    agentId: string,
    status: BluetoothCommandStatus,
    details: Pick<TrackedCommand, "device" | "deletedPrinter"> = {},
  ): void {
    const { expiresInMs, ...command } = status;
    const tracked: TrackedCommand = {
      ...command,
      // A pending status naming no deadline is due at once rather than on a guessed one.
      answerBy: Date.now() + (expiresInMs ?? 0),
      ...details,
    };
    const key = commandKey(agentId, status.address);
    this.commands = { ...this.commands, [key]: tracked };
    if (key in this.pairedDevices) {
      const rest = { ...this.pairedDevices };
      delete rest[key];
      this.pairedDevices = rest;
    }
    if (status.state === "pending") this.#commandClock.start();
  }

  /** Settles pending commands from outcomes in `devices`, and calls the overdue rest unanswered. */
  #absorbCommands(devices: DiscoveredPrinter[]): void {
    const pending = Object.entries(this.commands).filter(([, { state }]) => state === "pending");
    if (pending.length === 0) return;
    const reports = new Map<string, BluetoothCommandStatus>();
    for (const device of devices) {
      const key = device.transport === "bluetooth" ? this.#commandKeyOf(device) : undefined;
      if (key !== undefined && device.bluetoothCommand && !reports.has(key))
        reports.set(key, device.bluetoothCommand);
    }
    const now = Date.now();
    const next = { ...this.commands };
    let changed = false;
    const paired: [string, TrackedCommand][] = [];
    for (const [key, tracked] of pending) {
      // Matched by id: a read sent before this command existed can still carry an earlier outcome.
      // Within one read an outcome wins over the deadline (answerBy is never before the server's own
      // expiry, and the server records an outcome only while the command still waits); a read still
      // in flight at the first tick past the deadline loses its outcome (#commandTick).
      const reported = reports.get(key);
      if (reported?.id === tracked.id && reported.state !== "pending") {
        next[key] = {
          ...tracked,
          state: reported.state,
          ...(reported.reason !== undefined && { reason: reported.reason }),
        };
        changed = true;
        if (tracked.kind === "pair" && reported.state === "succeeded") paired.push([key, tracked]);
      } else if (now >= tracked.answerBy) {
        next[key] = { ...tracked, state: "no_answer" };
        changed = true;
      }
    }
    if (changed) this.commands = next;
    if (paired.length === 0) return;
    this.pairedDevices = {
      ...this.pairedDevices,
      ...Object.fromEntries(paired.map(([key, { answerBy }]) => [key, answerBy])),
    };
    for (const [key, tracked] of paired) if (this.#addPaired(key, tracked)) break;
  }

  /** Carries a successful pairing straight on into the form to add the device, unless another dialog
   * is in the way (its row then offers Add) or the device can no longer be added — which includes a
   * pair-only device (`#canPairOnly`), so its pairing never opens the form. Returns whether the
   * pairing was taken: the form opened, or Pair again brought its printer back. */
  #addPaired(key: string, tracked: TrackedCommand): boolean {
    const device = this.#listedDevice(key) ?? tracked.device!;
    if (this.pairAgain !== null && device.printerId === this.pairAgain.printer.id) {
      void this.#pairedAgain(this.pairAgain.printer, device);
      return true;
    }
    if (this.namingPrinter !== null || this.pairingDevice !== null || !this.#canAdd(device))
      return false;
    this.errorKey = null;
    this.#namePrinter(device);
    return true;
  }

  #listedDevice(key: string): DiscoveredPrinter | undefined {
    return this.discovered.find(
      (d) => d.transport === "bluetooth" && this.#commandKeyOf(d) === key,
    );
  }

  async #commandTick(): Promise<void> {
    if (this.#commandReadInFlight) {
      // A read that never answers must not hold a command open past its deadline.
      this.#absorbCommands([]);
      this.#settleCommandPoll();
      return;
    }
    if (!this.#commandPollNeeded()) return this.#stopCommandPoll();
    this.#commandReadInFlight = true;
    const epoch = this.#commandEpoch;
    let devices: DiscoveredPrinter[] | undefined;
    try {
      devices = await (this.api.background ?? this.api).listDiscoveredPrinters();
    } catch (error) {
      if (epoch === this.#commandEpoch) this.discoveredError = codeOf(error);
    }
    if (epoch !== this.#commandEpoch) return;
    this.#commandReadInFlight = false;
    if (devices) this.#setDiscovered(devices);
    else this.#absorbCommands([]);
    this.#settleCommandPoll();
  }

  /** Reads continue until a pending command answers or reaches its deadline. */
  #commandPollNeeded(): boolean {
    const now = Date.now();
    return (
      Object.values(this.commands).some(({ state }) => state === "pending") ||
      Object.entries(this.pairedDevices).some(
        ([key, answerBy]) => now < answerBy && this.#listedDevice(key)?.paired !== true,
      )
    );
  }

  #settleCommandPoll(): void {
    if (!this.#commandPollNeeded()) this.#stopCommandPoll();
  }

  #stopCommandPoll(): void {
    this.#commandEpoch++;
    this.#commandClock.stop();
    this.#commandReadInFlight = false;
  }

  #noticeGone(key: string, id: string): void {
    const command = this.commands[key];
    if (command?.id === id)
      this.commands = { ...this.commands, [key]: { ...command, noticeGone: true } };
  }

  #resetPair(): void {
    this.#pairEpoch++;
    this.#pairScope?.dispose();
    this.#pairScope = undefined;
    this.#pairLeave = undefined;
    this.pairingDevice = null;
    this.pairPin = "";
    this.pairAttempted = false;
    this.pairRefused = false;
    this.pairErrorKey = null;
    this.pairSubmitting = false;
  }

  #openPair(device: DiscoveredPrinter, parent: object | undefined): void {
    this.#resetPair();
    this.pairingDevice = device;
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=pair-printer-modal]");
    if (modal) modal.open = true;
    ({ coordinator: this.#pairLeave, scope: this.#pairScope } = draftScopeFor<string>(this, {
      id: {},
      parent,
      current: () => this.pairPin,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.pairPin = value;
      },
    }));
  }

  async #pair(device: DiscoveredPrinter): Promise<void> {
    if (this.pairSubmitting || saveActionState(this.#pairScope).unchanged) return;
    this.pairAttempted = true;
    this.pairRefused = false;
    this.pairErrorKey = null;
    if (!BLUETOOTH_PIN.test(this.pairPin)) {
      this.#focusFirstInvalid("[data-test=pair-printer-modal]");
      return;
    }
    const epoch = this.#pairEpoch;
    const addOpening = this.#addPrinterOpening;
    const againOpening = this.#pairAgainOpening;
    const scope = this.#pairScope;
    const pin = this.pairPin;
    this.pairSubmitting = true;
    try {
      const { command } = await this.api.pairBluetooth(device.agentId, device.localKey!, pin);
      // Tracked for the dialog that asked, even after its Pair dialog closed; never for a later one.
      if (
        this.#scanWanted() &&
        addOpening === this.#addPrinterOpening &&
        againOpening === this.#pairAgainOpening
      )
        this.#trackCommand(device.agentId, command, { device });
      if (epoch === this.#pairEpoch && this.isConnected) {
        scope!.commit(pin);
        if (scope!.isDirty()) return;
        const modal = this.renderRoot.querySelector<WtModal>("[data-test=pair-printer-modal]");
        if (modal) {
          modal.closeAfter("saved");
          await modal.updateComplete;
          if (epoch === this.#pairEpoch) this.#resetPair();
        }
      }
    } catch (error) {
      if (epoch !== this.#pairEpoch) return;
      if (codeOf(error) === "management.request_invalid" && refusedField(error) === "pin") {
        this.pairRefused = true;
        this.#focusFirstInvalid("[data-test=pair-printer-modal]");
      } else {
        this.#bluetoothBusyParams = refusalParams(error);
        this.pairErrorKey = codeOf(error);
      }
    } finally {
      if (epoch === this.#pairEpoch) this.pairSubmitting = false;
    }
  }

  #pairAgainAction(p: Printer, inMenu = false): TemplateResult | typeof nothing {
    if (p.transport !== "bluetooth" || p.active || this.#pairedReport(p) !== undefined)
      return nothing;
    return html`<wt-button
      icon=${inMenu ? "menu-pair" : nothing}
      data-test=${`pair-again-${p.id}`}
      @click=${() => this.#openPairAgain(p)}
      >${t(inMenu ? "printers.pair_again_dialog" : "printers.pair_again")}</wt-button
    >`;
  }

  #openPairAgain(printer: Printer): void {
    this.#pairAgainOpening++;
    this.#resetPair();
    this.errorKey = null;
    this.pairedAgainName = null;
    this.pairAgainSwitching = false;
    this.pairAgain = { printer, found: null };
    ({ coordinator: this.#pairAgainLeave, scope: this.#pairAgainScope } = draftScopeFor<null>(
      this,
      { id: {}, current: () => null, snapshot: (value) => value, equal: () => true, restore() {} },
    ));
    void this.#scan();
  }

  #lookAgain(): void {
    if (this.pairAgainSwitching) return;
    this.pairAgain = { ...this.pairAgain!, found: null };
    this.#endScan();
    void this.#scan();
  }

  /** Once a scan lists the printer Pair again looks for, opens the Pair dialog, or brings the
   * printer back if an agent already reports it paired. */
  #findPairAgain(): void {
    const pairAgain = this.pairAgain;
    if (pairAgain === null || pairAgain.found !== null) return;
    const found = this.discovered.find(
      (d) => d.transport === "bluetooth" && d.printerId === pairAgain.printer.id,
    );
    if (found === undefined) return;
    this.pairAgain = { ...pairAgain, found };
    if (found.paired === true) void this.#pairedAgain(pairAgain.printer, found);
    else this.#openPair(found, this.#pairAgainScope?.id);
  }

  /** Never the name form or calibration: adding the same Bluetooth key brings the disabled record
   * back under its id, with its name and settings. */
  async #pairedAgain(printer: Printer, device: DiscoveredPrinter): Promise<void> {
    const opening = this.#pairAgainOpening;
    this.pairAgainSwitching = true;
    try {
      if (this.printers.find(({ id }) => id === printer.id)?.active === false)
        await this.api.createPrinter({
          name: printer.name,
          transport: "bluetooth",
          localKey: device.localKey,
        });
    } catch (error) {
      if (opening === this.#pairAgainOpening) this.errorKey = codeOf(error);
      return;
    } finally {
      if (opening === this.#pairAgainOpening) this.pairAgainSwitching = false;
    }
    if (opening !== this.#pairAgainOpening || !this.isConnected) return;
    this.pairedAgainName = printer.name;
    this.renderRoot.querySelector<WtModal>("[data-test=pair-again-modal]")?.closeAfter("saved");
    void this.#load();
  }

  #finishPairAgain(opening: number): void {
    if (opening !== this.#pairAgainOpening) return;
    this.#disposePairAgainDraft();
    if (!this.pairSubmitting) this.#resetPair();
    this.#endScan();
    this.#renewClock.stop();
    this.#dropDialogCommands();
  }

  /** Also invalidates the opening, so a late answer for it does nothing. */
  #disposePairAgainDraft(): void {
    this.#pairAgainOpening++;
    this.pairAgain = null;
    this.#pairAgainScope?.dispose();
    this.#pairAgainScope = undefined;
    this.#pairAgainLeave = undefined;
  }

  #renderPairAgain(): TemplateResult | typeof nothing {
    const pairAgain = this.pairAgain;
    if (pairAgain === null) return nothing;
    const opening = this.#pairAgainOpening;
    const { printer, found } = pairAgain;
    const key = found === null ? undefined : this.#commandKeyOf(found);
    const command = key === undefined ? undefined : this.commands[key];
    let status: TemplateResult | typeof nothing = nothing;
    if (this.pairAgainSwitching)
      status = html`<p data-test="pair-again-status">
        <wt-spinner decorative size="sm"></wt-spinner>
        ${fill("printers.pair_again_switching_on", { printer: printer.name })}
      </p>`;
    else if (key !== undefined) status = this.#renderCommand(key, command, "pair-again-command");
    else if (this.scanning)
      status = html`<p data-test="pair-again-status">
        <wt-spinner decorative size="sm"></wt-spinner>
        ${fill("printers.pair_again_looking", { printer: printer.name })}
      </p>`;
    else if (this.errorKey === null && !this.#discoveredFailing)
      status = html`<p data-test="pair-again-status">
        ${fill("printers.pair_again_missing", { printer: printer.name })}
      </p>`;
    return html`<wt-modal
      size="compact"
      data-test="pair-again-modal"
      heading=${t("printers.pair_again")}
      .open=${true}
      .beforeClose=${this.#pairAgainLeave ? this.#beforePairAgainClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#finishPairAgain(opening);
      }}
    >
      ${this.#renderRefreshError()}${status}
      <wt-form-actions slot="footer" .error=${bottomMessage(this.#bluetoothRefusal(this.errorKey))}>
        <wt-button
          slot="cancel"
          data-test="cancel-pair-again"
          @click=${() => void this.#closeModal("pair-again-modal")}
          >${t("action.cancel")}</wt-button
        >
        ${
          found === null && this.scanning
            ? nothing
            : html`<wt-button
                variant="primary"
                data-test="pair-again-look"
                ?disabled=${command?.state === "pending"}
                ?loading=${this.pairAgainSwitching}
                @click=${() => this.#lookAgain()}
                >${t("printers.pair_again_look")}</wt-button
              >`
        }
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderPairedAgain(): TemplateResult | typeof nothing {
    return printerListNotice("pairedAgain", this.pairedAgainName, () => {
      this.pairedAgainName = null;
    });
  }

  #pairedReport(p: Printer): DiscoveredPrinter | undefined {
    return p.transport === "bluetooth" ? this.#pairedReports.get(p.id) : undefined;
  }

  #bluetoothRefusal(code: string | null): string | null {
    if (code === "printers.link_unavailable") return t(code);
    return code === "printer.bluetooth_command_busy"
      ? codeMessage(code, undefined, this.#bluetoothBusyParams)
      : refusal(code);
  }

  #renderCommand(key: string, command: TrackedCommand | undefined, test: string) {
    if (command === undefined || command.noticeGone) return nothing;
    const problem = isProblem(command);
    return html`<span part="bluetooth-progress"
      >${
        command.kind === "pair" && command.state === "pending"
          ? html`<wt-spinner decorative size="sm" data-test=${`progress-${test}`}></wt-spinner>`
          : nothing
      }<wt-notice
        part=${problem ? "bluetooth-status bluetooth-problem" : "bluetooth-status"}
        data-test=${test}
        .duration=${command.state === "succeeded" ? PRINTER_NOTICE_MS : 0}
        @wt-notice-gone=${() => this.#noticeGone(key, command.id)}
        >${commandText(command)}</wt-notice
      ></span
    >`;
  }

  #editPrinter(id: string, patch: Partial<EditablePrinter>): void {
    if (this.editingPrinter?.id === id) {
      if (
        patch.hasCashDrawer !== undefined &&
        patch.hasCashDrawer !== this.editingPrinter.hasCashDrawer
      ) {
        this.drawerOutcome = "";
        this.drawerTestSent = false;
      }
      this.editingPrinter = { ...this.editingPrinter, ...patch };
      this.#calibrationScope?.changed();
    }
  }

  /** Calibration only writes settings changed during this wizard. */
  async #savePrinter(id: string): Promise<void> {
    if (this.submitting) return;
    if (this.#calibrationSave().unchanged) return;
    this.errorKey = null;
    const row = this.editingPrinter;
    if (row?.id !== id || !this.#validatePrinter(row)) return;
    const opening = this.#calibrationOpening;
    const scope = this.#calibrationScope!;
    const submitted = this.#calibrationValues();
    const active = () => opening === this.#calibrationOpening && this.isConnected;
    const patch = receiptPrinterSettingsPatch(submitted, row.saved, row.saved);
    this.submitting = true;
    try {
      try {
        if (Object.keys(patch).length) await this.api.updatePrinter(id, patch);
      } catch (error) {
        if (active()) {
          this.errorKey = codeOf(error);
        }
        return;
      }
      if (active()) {
        this.#calibrationOpenedByAdd = false;
        scope.commit(submitted);
        this.editingPrinter = { ...this.editingPrinter!, saved: submitted };
        if (!scope.isDirty()) {
          const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-printer-modal]");
          if (modal) {
            modal.closeAfter("saved");
            await modal.updateComplete;
          }
          this.#finishCalibration(opening);
        }
      }
      if (this.isConnected) await this.#load();
    } finally {
      this.submitting = false;
    }
  }

  async #printTestPage(p: Printer): Promise<void> {
    if (!p.active || this.testPagesPrinting.has(p.id)) return;
    this.errorKey = null;
    this.#listRefusals.clear();
    this.testPageSent = null;
    this.testPagesPrinting = new Set([...this.testPagesPrinting, p.id]);
    try {
      await this.api.printTestPage(p.id);
    } catch (error) {
      this.listRefusalKey = codeOf(error);
      return;
    } finally {
      this.testPagesPrinting = new Set([...this.testPagesPrinting].filter((id) => id !== p.id));
    }
    this.testPageSent = p.name;
    await this.#load();
  }

  async #testPrint(id: string): Promise<void> {
    if (this.printingTest) return;
    const epoch = this.#testEpoch;
    const calibration = ++this.#calibrationEpoch;
    this.printingTest = true;
    this.testError = null;
    try {
      const { jobId } = await this.api.testPrint(id);
      if (epoch === this.#testEpoch) {
        this.#showCalibrationJob(calibration, jobId);
        await this.#load();
      }
    } catch (error) {
      if (epoch === this.#testEpoch) this.testError = codeOf(error);
    } finally {
      if (epoch === this.#testEpoch) this.printingTest = false;
    }
  }

  async #sampleReceipt(p: EditablePrinter): Promise<void> {
    if (this.printingSample) return;
    if (!this.#validatePrinter(p)) return;
    const epoch = this.#testEpoch;
    const calibration = ++this.#calibrationEpoch;
    this.printingSample = true;
    this.sampleSent = false;
    this.errorKey = null;
    try {
      const { jobId } = await this.api.sampleReceipt(p.id, {
        paperWidth: p.paperWidth,
        resolution: p.resolution,
      });
      if (epoch === this.#testEpoch) {
        this.sampleSent = true;
        this.#showCalibrationJob(calibration, jobId);
        await this.#load();
      }
    } catch (error) {
      if (epoch === this.#testEpoch) this.errorKey = codeOf(error);
    } finally {
      if (epoch === this.#testEpoch) this.printingSample = false;
    }
  }

  #showCalibrationJob(calibration: number, jobId: string): void {
    if (calibration <= this.#calibrationShownEpoch) return;
    this.#calibrationShownEpoch = calibration;
    this.calibrationJobId = jobId;
  }

  #closeTest(): void {
    this.#testEpoch++;
    this.printingTest = false;
    this.printingSample = false;
    this.testingDrawer = false;
    this.testError = null;
    this.calibrationJobId = null;
  }

  async #testDrawer(p: EditablePrinter): Promise<void> {
    if (this.testingDrawer) return;
    const epoch = this.#testEpoch;
    const calibration = ++this.#calibrationEpoch;
    this.testingDrawer = true;
    this.drawerTestSent = false;
    this.drawerOutcome = "";
    this.testError = null;
    try {
      const { jobId } = await this.api.testPrinterDrawer(p.id);
      if (epoch === this.#testEpoch) {
        this.drawerTestSent = true;
        this.#showCalibrationJob(calibration, jobId);
      }
    } catch (error) {
      if (epoch === this.#testEpoch) this.testError = codeOf(error);
    } finally {
      if (epoch === this.#testEpoch) this.testingDrawer = false;
    }
  }

  // ── Renderers ────────────────────────────────────────────────────────────────────────────────────

  #agentActions(agent: PrintAgentRow): TemplateResult {
    return html`<dashboard-row-actions .label=${fill("printers.row_actions", { name: agent.name })}>
      ${printAgentEditLink(agent, (link) => void this.#openAgentEditor(agent, this.#openRowMenuButton(link)))}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`revoke-agent-${agent.id}`}
          @click=${(event: Event) => {
            this.#agentDeleteOpener =
              this.#rowMenuButton(event.currentTarget as HTMLElement) ?? null;
            this.errorKey = null;
            this.deletingAgent = agent;
          }}
          >${t("action.delete_dialog")}</wt-button
        >`,
      ])}
    </dashboard-row-actions>`;
  }

  /** Only while this dialog holds the window: the later of its own hold's lapse and the window's. */
  #renderPairing(): TemplateResult {
    const read = this.pairing?.open ? this.pairing.openUntil : null;
    const until =
      this.holdStatus !== "held"
        ? null
        : read !== null && (this.takenUntil === null || read > this.takenUntil)
          ? read
          : this.takenUntil;
    return html`<p class="hint" data-test="pairing-panel">${t("printers.pairing_hint")}</p>
      ${until !== null ? html`<p data-test="pairing-until">${relativeTime(t("printers.pairing_closes"), until, { deadline: true, timeZone: this.pairing?.timeZone ?? "" })}</p>` : nothing}
      ${holdNotice(this.holdStatus, () => void this.#hold.start())}`;
  }

  /** No join number is shown or fetched for the row. */
  #renderJoinRequest(request: JoinRequestRow): TemplateResult {
    const armed = this.armedDenyId === request.id;
    return pairingRequestCard({
      rowTestId: `join-row-${request.id}`,
      name: request.label,
      nameTestId: `join-label-${request.id}`,
      at: request.createdAt,
      timeTestId: `join-asked-${request.id}`,
      details: request.previouslyDenied
        ? html`<div>${t("printers.join_previously_denied")}</div>`
        : nothing,
      actions: pairingRequestButtons({
        requestId: request.id,
        name: request.label,
        pairTestId: `join-review-${request.id}`,
        confirmDeny: armed,
        onDeny: () => this.#onDeny(request.id),
        onPair: () => void this.#openRequest(request),
      }),
    });
  }

  #renderNumbers(request: JoinRequestRow, choices: string[]): TemplateResult {
    return html`<div class="choices" role="group" aria-labelledby="join-match-prompt">
      ${choices.map(
        // `size="lg"`: the number has to be legible across the room, against the agent's setup
        // page — that is the whole job of a two-digit code.
        (number) =>
          html`<wt-button
            variant="secondary"
            size="lg"
            data-choice=${number}
            ?disabled=${this.submitting}
            ?loading=${this.acceptingChoice === number}
            aria-label=${fill("printers.join_choice_label", { number })}
            @click=${() => void this.#accept(request, number)}
            >${number}</wt-button
          >`,
      )}
    </div>`;
  }

  /** Tapping a number is the accept, so there is no separate Accept control; a wrong tap denies the
   * request. */
  #renderAcceptDialog(): TemplateResult | typeof nothing {
    const request = this.openRequest;
    if (request === null) return nothing;
    const choices = this.challenges[request.id];
    return html`<wt-modal
      class="pairing-dialog"
      size="standard"
      data-test="join-dialog"
      heading=${t("printers.join_dialog_title")}
      .open=${true}
      @wt-close=${this.#closeRequest}
    >
      <p class="label" data-test="join-dialog-label">${request.label}</p>
      ${
        choices === undefined && this.numbersFailure
          ? dashboardReadNotice(
              this.numbersFailure.error,
              () => this.#readNumbers(request.id),
              t("devices.numbers_load_failed"),
            )
          : choices === undefined && this.joinError !== null
            ? nothing
            : html`<p id="join-match-prompt">${t("printers.join_match_prompt")}</p>
                ${choices === undefined ? renderPairNumbersLoading(this.#numbersRead.view) : this.#renderNumbers(request, choices)}`
      }
      <wt-form-actions slot="footer" .error=${bottomMessage(this.#bluetoothRefusal(this.joinError))}
        ><wt-button slot="cancel" data-test="join-cancel" @click=${this.#closeRequest}
          >${t("action.cancel")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }

  #agentColumnLocale = "";
  #agentColumnList: DataTableColumn<PrintAgentTableRow>[] = [];

  #agentColumns(): DataTableColumn<PrintAgentTableRow>[] {
    const locale = currentLocale();
    if (locale !== this.#agentColumnLocale) {
      this.#agentColumnLocale = locale;
      this.#agentColumnList = printAgentColumns((agent) => this.#agentActions(agent));
    }
    return this.#agentColumnList;
  }

  #renderAgentsSection(pageError: string | null): TemplateResult {
    const rows = printAgentRows(this.agents, this.printers, this.pagePrinters, this.discovered);
    const unread = rows.length === 0 ? this.#tabFailure("agents") : undefined;
    const add = printAgentAddButton(
      this.#openAgentModal,
      rows.length === 0 ? "empty-action" : "toolbar-end",
    );
    return html`<section>
      ${this.#renderTabRefreshError("agents", unread)}${printAgentsIntro()}
      ${unread ? printAgentAddButton(this.#openAgentModal) : nothing}
      ${this.#tabTable("agents", unread, (readError) =>
        printAgentsTable(
          rows,
          this.#agentColumns(),
          this.loading,
          readError,
          unread ? nothing : add,
          (agent, opener) => this.#openAgentEditor(agent, opener),
          pageError
            ? this.#listRefusals.render(pageError, t("action.close"), "row-refusal")
            : this.#agentRefusals.render(
                this.agentUnavailable ? t("printers.agent_unavailable") : null,
                t("action.close"),
                "row-refusal",
              ),
        ),
      )}
    </section>`;
  }

  #renderAgentModal(): TemplateResult | typeof nothing {
    if (!this.addingAgent) return nothing;
    return html`<wt-modal
      class=${this.openRequest === null ? nothing : "pairing-underlay"}
      size="standard"
      height="medium"
      data-test="new-agent-modal"
      heading=${t("printers.add_agent")}
      .open=${true}
      .opener=${this.#tabAction("open-add-agent")}
      @wt-close=${() => this.#stopAgentModal()}
    >
      ${this.#renderRefreshError()}
      ${
        this.agents.some((agent) => !agent.active)
          ? html`<section data-test="retained-agents">
              <h3>${t("printers.saved_agents")}</h3>
              <p>${t("printers.add_agent_retained_hint")}</p>
              ${this.agents
                .filter((agent) => !agent.active)
                .map((agent) => {
                  const location = agent.nodeId === null ? null : agentLocation(agent);
                  return html`<p data-test=${`retained-agent-${agent.id}`}>
                    ${agent.name}${location === null ? nothing : ` · ${location}`}
                    <wt-button
                      variant="primary"
                      data-test=${`allow-agent-${agent.id}`}
                      ?disabled=${this.submitting}
                      ?loading=${this.allowingAgentId === agent.id}
                      @click=${() => void this.#allowAgent(agent.id)}
                      >${t("action.add")}</wt-button
                    >
                  </p>`;
                })}
            </section>`
          : nothing
      }
      <p class="hint">${t("printers.agent_setup_hint")}</p>
      <ol class="setup-steps">
        <li>${t("printers.agent_step_open")}</li>
        <li>
          ${t("printers.agent_step_address")}<br />
          <code class="origin" data-test="join-origin">${window.location.origin}</code>
        </li>
        <li>${fill("printers.agent_step_match", { action: t("printers.join_review") })}</li>
      </ol>
      ${this.#renderPairing()}
      <section data-test="join-panel">
        <h3 id="join-waiting-title" class="panel-title">${t("printers.join_waiting_title")}</h3>
        ${
          !this.joinsRead
            ? this.#joinsLoading.render("join-requests-loading")
            : this.pendingJoins.length === 0
              ? this.agentPollError !== null || this.#queries.failing("joinRequests")
                ? nothing
                : html`<div data-test="no-join-requests">
                    <wt-card>${emptyReadMessage(t("printers.join_none"))}</wt-card>
                  </div>`
              : html`<ol class="pairing-requests" role="list" aria-labelledby="join-waiting-title">
                  ${this.pendingJoins.map((r) => this.#renderJoinRequest(r))}
                </ol>`
        }
        <wt-button
          data-test="scan-agents"
          ?loading=${this.scanningAgents}
          @click=${() => void this.#scanAgents()}
          >${this.scanningAgents ? t("printers.scan_loading") : t("printers.scan_agents")}</wt-button
        >
      </section>
      <wt-form-actions slot="footer" .error=${bottomMessage(this.#bluetoothRefusal(this.errorKey))}
        ><wt-button
          slot="cancel"
          data-test="cancel-new-agent"
          @click=${() => void this.#closeModal("new-agent-modal")}
          >${t("action.close")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }

  #renderDeleteAgent(): TemplateResult | typeof nothing {
    if (this.deletingAgent === null) return nothing;
    const agent = this.deletingAgent;
    return html`<wt-delete-dialog
      data-test="delete-agent-modal"
      .open=${true}
      .impact=${{ target: { id: agent.id, name: agent.name }, refusals: [], ends: [], removes: [] }}
      .submitting=${this.submitting}
      .actionError=${this.errorKey ? this.#bluetoothRefusal(this.errorKey) : ""}
      .copy=${deleteAgentCopy(agent.name)}
      .opener=${this.#agentDeleteOpener}
      @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
        event.stopPropagation();
        void this.#revokeAgent(event.detail.id);
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.deletingAgent = null;
        this.errorKey = null;
      }}
    ></wt-delete-dialog>`;
  }

  #renderEditAgent(): TemplateResult | typeof nothing {
    const agent = this.editingAgent;
    if (!agent) return nothing;
    const opening = this.#agentOpening;
    const nameError = this.formAttempted && !agent.name.trim() ? t("form.name_required") : "";
    return printAgentForm(agent, {
      submitting: this.submitting,
      beforeClose: this.#agentLeave ? this.#beforeAgentClose : undefined,
      close: () => this.#finishAgentEdit(opening),
      refreshError: this.#renderRefreshError(),
      nameError,
      changeName: (name) => {
        this.editingAgent = { ...agent, name };
        this.#agentScope?.changed();
      },
      error: bottomMessage(this.#bluetoothRefusal(this.errorKey)),
      cancel: () => void this.#closeModal("edit-agent-modal"),
      saveState: saveActionState(this.#agentScope),
      save: () => void this.#saveAgent(),
    });
  }

  async #saveAgent(): Promise<void> {
    const agent = this.editingAgent;
    if (!agent || saveActionState(this.#agentScope).unchanged) return;
    this.formAttempted = true;
    if (!agent.name.trim()) {
      this.#focusFirstInvalid("[data-test=edit-agent-modal]");
      return;
    }
    if (this.submitting) return;
    const opening = this.#agentOpening;
    const scope = this.#agentScope;
    const submitted = agent.name.trim();
    const active = () => this.isConnected && opening === this.#agentOpening;
    this.submitting = true;
    this.errorKey = null;
    try {
      const write = this.api.updateAgent(agent.id, { name: submitted }).then(() => {
        if (active()) scope?.commit(submitted);
      });
      if (this.#agentTarget === agent.id) this.#agentWrite = write.catch(() => {});
      await write.finally(() => (this.#agentWrite = undefined));
      if (active()) {
        if (!scope?.isDirty()) {
          const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-agent-modal]");
          if (modal?.open) {
            modal.closeAfter("saved");
            await modal.updateComplete;
            this.#finishAgentEdit(opening);
          }
        }
      }
      if (this.isConnected) await this.#load();
    } catch (error) {
      if (active()) this.errorKey = codeOf(error);
    } finally {
      this.submitting = false;
    }
  }

  #openPrinter(p: Printer): void {
    this.#disposeCalibrationDraft();
    this.#closeTest();
    this.calibrationStep = 1;
    this.measurementOpen = false;
    this.sampleSent = false;
    this.calibrationStarting =
      this.renderRoot.querySelector<WtModal>("[data-test=printer-details-modal]")?.open === true;
    this.drawerTestSent = false;
    this.drawerOutcome = "";
    this.formAttempted = false;
    this.errorKey = null;
    this.rulerNumber = "";
    this.editingPrinter = {
      id: p.id,
      name: p.name,
      transport: p.transport,
      active: p.active,
      host: p.host ?? "",
      port: p.port === null ? "" : String(p.port),
      localKey: p.localKey ?? "",
      pollId: p.pollId ?? "",
      paperWidth: p.paperWidth,
      resolution: p.resolution,
      hasCashDrawer: p.hasCashDrawer,
      portable: p.portable,
      pickupRoles: [...p.pickupRoles],
      saved: {
        paperWidth: p.paperWidth,
        resolution: p.resolution,
        hasCashDrawer: p.hasCashDrawer,
        portable: p.portable,
        pickupRoles: [...p.pickupRoles],
      },
    };
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-printer-modal]");
    if (modal) modal.open = true;
    ({ coordinator: this.#calibrationLeave, scope: this.#calibrationScope } =
      draftScopeFor<CalibrationSettings>(this, {
        id: {},
        current: () => this.#calibrationValues(),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) =>
          a.paperWidth === b.paperWidth &&
          a.resolution === b.resolution &&
          a.hasCashDrawer === b.hasCashDrawer &&
          a.portable === b.portable &&
          samePickupRoles(a.pickupRoles, b.pickupRoles),
        restore: (value) => {
          this.editingPrinter = { ...this.editingPrinter!, ...value };
        },
      }));
  }

  #calibrationSave(): ReturnType<typeof saveActionState> {
    return saveActionState(this.#calibrationScope, { savableAtOpen: this.#calibrationOpenedByAdd });
  }

  get #everyStationPrinter(): Printer | undefined {
    return this.printers.find((p) => p.id === this.everyStationId && p.active);
  }

  #openEveryStation(p: Printer, opener: HTMLElement): void {
    if (!p.active) return;
    this.#closeEveryStation();
    this.#everyStationOpener = opener;
    this.errorKey = null;
    this.#listRefusals.clear();
    this.everyStationDone = null;
    this.everyStationId = p.id;
  }

  #closeEveryStation(): void {
    this.#everyStationOpening++;
    this.everyStationId = null;
    this.everyStationSending = false;
    this.everyStationRefusal = null;
  }

  async #confirmEveryStation(): Promise<void> {
    const printer = this.#everyStationPrinter;
    if (printer === undefined || this.everyStationSending) return;
    const opening = this.#everyStationOpening;
    this.everyStationSending = true;
    this.everyStationRefusal = null;
    try {
      await this.api.putPrinterOnEveryStation(printer.id);
    } catch (error) {
      if (opening !== this.#everyStationOpening) return;
      const code = codeOf(error);
      if (code === "printer.not_found") {
        this.#closeEveryStation();
        await this.#load();
        // A switched-off printer is refused this way too, and its row already explains itself.
        if (this.everyStationId === null && !this.printers.some(({ id }) => id === printer.id))
          this.listRefusalKey = code;
        return;
      }
      this.everyStationSending = false;
      this.everyStationRefusal = code;
      return;
    }
    if (opening !== this.#everyStationOpening) return;
    this.#closeEveryStation();
    this.everyStationDone = this.printers.find(({ id }) => id === printer.id)?.name ?? printer.name;
    await this.#load();
  }

  #renderEveryStationDialog(): TemplateResult {
    const printer = this.#everyStationPrinter;
    return html`<wt-dialog
      data-test="every-station-dialog"
      .open=${printer !== undefined}
      .dismissible=${!this.everyStationSending}
      .opener=${this.#everyStationOpener}
      heading=${printer ? fill("printers.every_station_heading", { name: printer.name }) : ""}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#closeEveryStation();
      }}
    >
      <p>${t("printers.every_station_body")}</p>
      <wt-form-actions slot="footer" .error=${bottomMessage(refusal(this.everyStationRefusal))}>
        <wt-button
          slot="cancel"
          data-test="every-station-cancel"
          ?disabled=${this.everyStationSending}
          @click=${(event: Event) =>
            void (event.currentTarget as HTMLElement).closest("wt-dialog")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="every-station-confirm"
          ?loading=${this.everyStationSending}
          @click=${() => void this.#confirmEveryStation()}
          >${t("printers.every_station")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #printerActions(p: Printer): TemplateResult {
    return html`<dashboard-row-actions .label=${fill("printers.row_actions", { name: p.name })}>
      ${this.#printerEditLink(p.id, `edit-printer-${p.id}`)}
      <wt-button
        icon="menu-print"
        data-test=${`print-test-page-${p.id}`}
        ?disabled=${!p.active}
        ?loading=${this.testPagesPrinting.has(p.id)}
        @click=${() => void this.#printTestPage(p)}
        >${t("printers.print_test_page")}</wt-button
      >
      ${
        p.portable
          ? equipmentLabelItems(p.id, (window, opener) => {
              this.#labelWindow = window;
              this.#labelOpener = opener;
              this.labelPrinterId = p.id;
            })
          : nothing
      }
      ${
        this.canManageStationPrinters
          ? html`<wt-button
              icon="menu-default"
              data-test=${`every-station-${p.id}`}
              ?disabled=${!p.active}
              @click=${(event: Event) => {
                const button = event.currentTarget as HTMLElement;
                this.#openEveryStation(p, this.#rowMenuButton(button) ?? button);
              }}
              >${t("printers.every_station_dialog")}</wt-button
            >`
          : nothing
      }
      ${this.#pairAgainAction(p, true)}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-printer-${p.id}`}
          @click=${(event: Event) => {
            const button = event.currentTarget as HTMLElement;
            this.#openDelete(p, this.#rowMenuButton(button) ?? button);
          }}
          >${t("action.delete_dialog")}</wt-button
        >`,
      ])}
    </dashboard-row-actions>`;
  }

  #printerObservation(
    p: Printer,
  ): Pick<DiscoveredPrinter, "agentId" | "agentName" | "lastSeenAt"> | undefined {
    let latest: Pick<DiscoveredPrinter, "agentId" | "agentName" | "lastSeenAt"> | undefined;
    const agent = this.agents.find(({ id }) => id === p.lastPrintAgentId);
    if (agent && p.lastPrintAt)
      latest = { agentId: agent.id, agentName: agent.name, lastSeenAt: p.lastPrintAt };
    for (const device of this.discovered) {
      if (device.printerId === p.id && (!latest || device.lastSeenAt > latest.lastSeenAt))
        latest = device;
    }
    return latest;
  }

  #detailsOpener: HTMLElement | null = null;

  #printerEditLink(id: string, test: string): TemplateResult {
    return itemEditLink({
      test,
      href: `${printerAddress("printers", id)}/editor/edit`,
      disabled: false,
      content: t("action.edit_dialog"),
      open: (link) => void this.#openPrinterEditLink(id, this.#rowMenuButton(link) ?? link),
    });
  }

  async #openPrinterEditLink(id: string, opener: HTMLElement): Promise<void> {
    this.#listRefusals.clear();
    if (id !== this.selectedPrinterId) this.#resetPrinterSections();
    this.#detailsOpener = opener;
    this.selectedPrinterId = id;
    await this.#printerHistory.writeStep(
      id,
      { dashboard: "printers", view: "printers", editor: "edit", step: null },
      { start: true },
    );
    this.#restorePrinterTarget();
  }

  #showPrinterStatus(id: string, opener: HTMLElement | null): void {
    this.#listRefusals.clear();
    if (id !== this.selectedPrinterId) this.#resetPrinterSections();
    this.#detailsOpener = opener;
    this.selectedPrinterId = id;
    if (this.#url.read("dashboard") === "printers")
      void this.#printerHistory.push(id, ["editor", "step"]);
    else this.#url.write({ dashboard: "printers", view: this.view, printer: id });
  }

  #resetPrinterSections(): void {
    this.#testPages.closeDetails(this.selectedPrinterId);
    this.#disposeDetailDrafts();
  }

  #disposeDetailDrafts(): void {
    this.#detailEditScope?.dispose();
    this.#detailEditScope = undefined;
    this.#detailEditBaseline = undefined;
    this.detailEdit = null;
  }

  /** The draft as it would be saved: trimmed, and a port of digits read as a number. */
  #detailEditValues(): DetailEditValues {
    const draft = this.detailEdit!;
    const port = draft.port.trim();
    const settings = draft.settings && receiptPrinterSettings(draft.settings);
    const openingSettings = this.#detailEditBaseline?.settings;
    return {
      name: draft.name.trim(),
      host: draft.host.trim(),
      port: /^\d+$/.test(port) ? String(Number(port)) : port,
      settings:
        settings && !settings.portable && openingSettings
          ? { ...settings, pickupRoles: openingSettings.pickupRoles }
          : settings,
    };
  }

  #savedEditValues(printer: Printer): DetailEditValues {
    return {
      name: printer.name,
      host: printer.host ?? "",
      port: printer.port === null ? "" : String(printer.port),
      settings: receiptPrinterSettings(printer),
    };
  }

  #openDetailEdit(id: string, saved: DetailEditValues): void {
    this.#disposeDetailDrafts();
    this.detailEdit = { id, ...saved, saving: false, error: null, nameRefusal: null };
    this.#detailEditBaseline = this.#detailEditValues();
    this.#detailEditScope = draftScopeFor<DetailEditValues>(this, {
      id: {},
      current: () => this.#detailEditValues(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        a.name === b.name &&
        a.host === b.host &&
        a.port === b.port &&
        sameReceiptPrinterSettings(a.settings, b.settings),
      restore: (value) => {
        this.detailEdit = { ...this.detailEdit!, ...value, error: null, nameRefusal: null };
      },
    }).scope;
    void this.updateComplete.then(() => {
      if (this.detailEdit?.id !== id) return;
      const name = this.renderRoot.querySelector<HTMLElement>('[name="printer-detail-name"]');
      if (this.#deleteDialog.target === id && !this.#deleteDialog.submitting)
        this.#deleteDialog.close(name);
      else name?.focus();
    });
  }

  async #cancelDetailEdit(): Promise<void> {
    const scope = this.#detailEditScope;
    const proceed = () => {
      if (scope !== this.#detailEditScope) return;
      this.#disposeDetailDrafts();
      this.#clearPrinterEditor();
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLElement>(
            "[data-test=edit-printer-details], [data-test=edit-page-printer-details]",
          )
          ?.focus();
      });
    };
    const coordinator = leaveCoordinatorFor(this);
    if (coordinator && scope)
      await coordinator.request({ scopes: [scope.id], reason: "cancel", proceed });
    else proceed();
  }

  /** Only a network receipt printer has an address and port to check. */
  #detailEditErrors(id: string, network: boolean): DetailEditErrors {
    const draft = this.detailEdit;
    if (draft?.id !== id) return { name: "", host: "", port: "" };
    const port = draft.port.trim();
    return {
      name: draft.name.trim() ? (draft.nameRefusal ?? "") : t("form.name_required"),
      host: network && !draft.host.trim() ? t("printers.host_required") : "",
      port:
        network && port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
          ? t("printers.port_invalid")
          : "",
    };
  }

  async #saveDetailEdit(printer: Printer): Promise<void> {
    const scope = this.#detailEditScope;
    if (!scope || saveActionState(scope).unchanged) return;
    const draft = this.detailEdit;
    if (draft?.id !== printer.id || draft.saving) return;
    if (hasErrors(this.#detailEditErrors(printer.id, printer.transport === "network_tcp"))) return;
    const values = this.#detailEditValues();
    const baseline = this.#detailEditBaseline!;
    const saved = this.#savedEditValues(printer);
    // The name, or the address and port as a pair, is sent only when this person changed it, so
    // something they left alone cannot undo another session's change to it.
    const sends = (fields: (keyof DetailTextFields)[]) =>
      fields.some((field) => values[field] !== baseline[field]) &&
      fields.some((field) => values[field] !== saved[field]);
    const patch: PrinterPatch =
      values.settings && baseline.settings && saved.settings
        ? receiptPrinterSettingsPatch(values.settings, baseline.settings, saved.settings)
        : {};
    if (sends(["name"])) patch.name = values.name;
    if (printer.transport === "network_tcp" && sends(["host", "port"])) {
      patch.host = values.host;
      patch.port = values.port ? Number(values.port) : null;
    }
    this.detailEdit = { ...draft, saving: true, error: null };
    try {
      if (Object.keys(patch).length > 0) await this.api.updatePrinter(printer.id, patch);
    } catch (error) {
      if (!this.isConnected || scope !== this.#detailEditScope) return;
      this.detailEdit = { ...this.detailEdit!, saving: false, error: codeMessage(codeOf(error)) };
      return;
    }
    await this.#afterDetailSave(scope, values, () => this.#load());
  }

  /** The form stays open while this person typed more during the save. */
  async #afterDetailSave(
    scope: DraftScope<DetailEditValues>,
    values: DetailEditValues,
    reload: () => Promise<void>,
  ): Promise<void> {
    if (!this.isConnected || scope !== this.#detailEditScope) return;
    scope.commit(values);
    this.#detailEditBaseline = values;
    if (scope.isDirty()) this.detailEdit = { ...this.detailEdit!, saving: false, error: null };
    else {
      this.#disposeDetailDrafts();
      this.#clearPrinterEditor();
    }
    await reload();
  }

  async #savePagePrinterEdit(row: PagePrinterRow): Promise<void> {
    const scope = this.#detailEditScope;
    if (!scope || saveActionState(scope).unchanged) return;
    const draft = this.detailEdit;
    if (draft?.id !== row.id || draft.saving || !this.canManage) return;
    if (hasErrors(this.#detailEditErrors(row.id, false))) return;
    const values = this.#detailEditValues();
    this.detailEdit = { ...draft, saving: true, error: null, nameRefusal: null };
    try {
      await this.api.updatePagePrinter(row.id, { name: values.name });
    } catch (error) {
      if (!this.isConnected || scope !== this.#detailEditScope) return;
      const code = codeOf(error);
      const field = (error as { params?: { field?: unknown } }).params?.field;
      const onName = code === "management.request_invalid" && field === "name";
      this.detailEdit = {
        ...this.detailEdit!,
        saving: false,
        error: onName ? null : codeMessage(code),
        nameRefusal: onName ? codeMessage(code) : null,
      };
      return;
    }
    await this.#afterDetailSave(scope, values, () => this.#refreshPagePrinters());
  }

  async #openPrinterQueue(event: Event, { id, name }: Pick<Printer, "id" | "name">): Promise<void> {
    const modal = (event.currentTarget as HTMLElement).closest("wt-modal");
    if (modal === null) return;
    const target = { id, name };
    this.#detailsQueueJump = target;
    try {
      await modal.requestClose("navigation");
    } finally {
      if (this.#detailsQueueJump === target) this.#detailsQueueJump = null;
    }
    await this.updateComplete;
    if (this.queuePrinter !== target) return;
    const table = this.renderRoot.querySelector<WtDataTable>('[data-test="jobs-table"]');
    const tabs = this.renderRoot.querySelector("wt-tabs");
    await Promise.all([table?.updateComplete, tabs?.updateComplete, modal.updateComplete]);
    if (this.queuePrinter !== target) return;
    table?.chooseFilter("printer", [id], { remember: false });
    table?.chooseFilter("status", [], { remember: false });
    tabs?.shadowRoot
      ?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
      ?.focus();
  }

  readonly #beforeDetailsClose = async (): Promise<boolean> => {
    const target = this.#detailsQueueJump;
    this.#detailsQueueJump = null;
    const id = this.selectedPrinterId;
    if (id === null || this.detailEdit?.saving) return false;
    const coordinator = leaveCoordinatorFor(this);
    if (this.#printerHistory.owns(id) && coordinator?.isDirty()) {
      const decision = await coordinator.request({
        scopes: "all",
        reason: "navigation",
        proceed() {},
      });
      if (decision !== "proceeded" || this.selectedPrinterId !== id) return false;
    }
    const leaving = target
      ? this.#url.write({ view: "queue", printer: null, editor: null, step: null }, true)
      : this.#printerHistory.close(id, ["editor", "step"]);
    if (leaving && (await leaving) !== "proceeded") return false;
    if (target) {
      this.view = "queue";
      this.queuePrinter = target;
    }
    this.#resetPrinterSections();
    this.selectedPrinterId = null;
    return true;
  };

  #renderPrinterDetails(rows: PrinterTableRow[]): TemplateResult {
    const row = rows.find(
      (row) => (row.kind === "receipt" ? row.printer.id : row.row.id) === this.selectedPrinterId,
    );
    const p = row?.kind === "receipt" ? row.printer : undefined;
    const a4 = row?.kind === "a4" ? row.row : undefined;
    const facts = p ?? (a4 ? this.pagePrinterSummaries.get(a4.id) : undefined);
    const editing = p !== undefined && this.detailEdit?.id === p.id;
    const errors = editing
      ? this.#detailEditErrors(p.id, p.transport === "network_tcp")
      : undefined;
    const a4Errors =
      a4 && this.canManage && this.detailEdit?.id === a4.id
        ? this.#detailEditErrors(a4.id, false)
        : undefined;
    const showEditor = editing || a4Errors !== undefined;
    return html`<wt-modal
      size=${showEditor ? "compact" : "standard"}
      class=${showEditor ? nothing : "printer-details-window"}
      data-test="printer-details-modal"
      heading=${showEditor ? t("printers.edit_printer") : (p?.name ?? a4?.name ?? nothing)}
      aria-label=${p || a4 ? nothing : t("printers.list_title")}
      .open=${this.selectedPrinterId !== null && this.editingPrinter === null}
      .opener=${this.#detailsOpener}
      .beforeClose=${this.#beforeDetailsClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.calibrationStarting = false;
      }}
    >
      ${
        p && !editing
          ? html`<wt-help-tooltip
              slot="help"
              mode="help-mode"
              aria-label=${fill("help.badge_label", { part: p.name })}
              guide-href=${guideHref("printers.printer-details")}
              guide-label=${t("help.guide_link")}
              >${t("printers.details_help")}</wt-help-tooltip
            >`
          : nothing
      }
      <div data-test="printer-details-body">
        ${this.selectedPrinterId === null || this.#dialogShowsRefreshError ? nothing : this.#renderRefreshError()}
        ${
          this.selectedPrinterId === null
            ? nothing
            : this.settingUnavailable
              ? nothing
              : p && errors
                ? this.#renderDetailEditForm(p.id, p.transport === "network_tcp", errors)
                : a4 && a4Errors
                  ? this.#renderDetailEditForm(a4.id, false, a4Errors)
                  : row
                    ? renderPrinterDetails(row, {
                        profiles: this.printerProfiles,
                        stations: this.printerStations,
                        usageRead: this.#usageAnswering,
                        canChangeProfiles: this.canChangeProfiles,
                        canOpen: (screen) => this.canOpen(screen),
                        reach:
                          p?.transport === "cloud_poll"
                            ? t("printers.connection_direct")
                            : printerReach(row, this.agents, this.discovered),
                        lastPrintAgent: this.agents.find(
                          (agent) => agent.id === p?.lastPrintAgentId,
                        ),
                        lastPrintAt: facts?.lastPrintAt ?? null,
                        lastFailure: facts?.lastDeliveryFailure ?? null,
                        afterConnection: p
                          ? html`${this.#pairAgainAction(p)}${this.#renderPairedAgain()}`
                          : nothing,
                        seeJobs: (event) =>
                          void this.#openPrinterQueue(
                            event,
                            row.kind === "receipt" ? row.printer : row.row,
                          ),
                      })
                    : this.loading
                      ? this.#detailsRead.render("printer-details-loading")
                      : nothing
        }
      </div>
      ${
        this.settingUnavailable
          ? html`<wt-form-actions slot="footer" .error=${t("printers.setting_unavailable")}
              >${this.#closeDetailsButton()}</wt-form-actions
            >`
          : p && errors
            ? this.#renderDetailEditActions(errors, () => void this.#saveDetailEdit(p))
            : a4 && a4Errors
              ? this.#renderDetailEditActions(a4Errors, () => void this.#savePagePrinterEdit(a4))
              : a4
                ? this.#renderPagePrinterActions(a4)
                : this.#renderDetailViewActions(p)
      }
    </wt-modal>`;
  }

  #closeDetailsButton(): TemplateResult {
    return html`<wt-button
      slot="cancel"
      data-test="printer-details-close"
      @click=${(event: Event) =>
        void (event.currentTarget as HTMLElement).closest("wt-modal")?.requestClose("navigation")}
      >${t("action.close")}</wt-button
    >`;
  }

  #renderPagePrinterActions(row: PagePrinterRow): TemplateResult {
    const pages = this.#testPages;
    const refused = pages.actionErrorFrom === row.id ? pages.actionError : null;
    const note = pages.noteFor(row);
    return html`<div slot="footer" class="a4-footer">
      <wt-form-actions .error=${refused === null ? "" : codeMessage(refused)}>
        ${this.#closeDetailsButton()}
        ${
          this.canManage
            ? html`<wt-button
                  slot="secondary"
                  data-test=${`print-page-test-${row.id}`}
                  ?disabled=${pages.unavailable(row)}
                  ?loading=${pages.sending.has(row.id)}
                  @click=${() => void pages.print(row)}
                  >${t("printers.print_test_page")}</wt-button
                ><wt-button
                  variant="primary"
                  data-test="edit-page-printer-details"
                  data-own-click
                  .href=${`${this.#detailEditorAddress(row.id)}/edit`}
                  @click=${(event: MouseEvent) => {
                    if (leftToBrowser(event)) return;
                    event.preventDefault();
                    this.#openDetailEdit(row.id, { name: row.name, host: "", port: "" });
                  }}
                  >${t("action.edit")}</wt-button
                >`
            : nothing
        }
      </wt-form-actions>
      ${note === nothing ? nothing : html`<div class="test-page-note">${note}</div>`}
    </div>`;
  }

  #detailEditorAddress(id: string): string {
    return `${printerAddress(this.view === "queue" ? "queue" : "printers", id)}/editor`;
  }

  #renderDetailViewActions(p: Printer | undefined): TemplateResult {
    return html`<wt-form-actions slot="footer">
      ${this.#closeDetailsButton()}
      ${
        p
          ? html`<wt-button
              slot="cancel"
              variant="danger"
              data-test="delete-printer-detail"
              @click=${(event: Event) =>
                this.#requestDetailDelete(p, event.currentTarget as HTMLElement)}
              >${t("action.delete_dialog")}</wt-button
            >`
          : nothing
      }
      ${
        p
          ? html`<wt-button
                slot="secondary"
                data-test="calibrate-printer-details"
                data-own-click
                .href=${`${this.#detailEditorAddress(p.id)}/calibrate/step/1`}
                @click=${(event: MouseEvent) => {
                  if (leftToBrowser(event)) return;
                  event.preventDefault();
                  this.#openPrinter(p);
                }}
                >${t("printers.calibrate")}</wt-button
              ><wt-button
                variant="primary"
                data-test="edit-printer-details"
                data-own-click
                .href=${`${this.#detailEditorAddress(p.id)}/edit`}
                @click=${(event: MouseEvent) => {
                  if (leftToBrowser(event)) return;
                  event.preventDefault();
                  this.#openDetailEdit(p.id, this.#savedEditValues(p));
                }}
                >${t("action.edit")}</wt-button
              >`
          : nothing
      }
    </wt-form-actions>`;
  }

  #renderDetailEditForm(id: string, network: boolean, errors: DetailEditErrors): TemplateResult {
    const draft = this.detailEdit!;
    const change = (field: keyof DetailTextFields) => (event: CustomEvent<{ value: string }>) => {
      if (!(event.currentTarget as HTMLElement).isConnected) return;
      event.stopPropagation();
      if (this.detailEdit?.id !== id) return;
      this.detailEdit = {
        ...this.detailEdit,
        [field]: event.detail.value,
        error: null,
        ...(field === "name" ? { nameRefusal: null } : {}),
      };
      this.#detailEditScope?.changed();
    };
    return html`<div
      class="form-fields"
      data-test="printer-details-form"
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(event, this.renderRoot.querySelector("[data-test=save-printer-details]"))}
    >
      <wt-input
        name="printer-detail-name"
        label=${t("printers.name")}
        required
        ?disabled=${draft.saving}
        .value=${draft.name}
        .invalid=${errors.name !== ""}
        .error=${errors.name}
        @wt-change=${change("name")}
      ></wt-input>
      ${
        network
          ? html`<wt-input
                name="printer-detail-host"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                label=${t("printers.host")}
                required
                ?disabled=${draft.saving}
                .value=${draft.host}
                .invalid=${errors.host !== ""}
                .error=${errors.host}
                @wt-change=${change("host")}
              ></wt-input>
              <wt-input
                name="printer-detail-port"
                label=${t("printers.port")}
                inputmode="numeric"
                ?disabled=${draft.saving}
                .value=${draft.port}
                .invalid=${errors.port !== ""}
                .error=${errors.port}
                @wt-change=${change("port")}
              ></wt-input>`
          : nothing
      }
      ${
        draft.settings
          ? printerEditForm({
              id,
              settings: draft.settings,
              saving: draft.saving,
              change: (patch) => {
                const current = this.detailEdit;
                if (current?.id !== id || !current.settings) return;
                this.detailEdit = {
                  ...current,
                  settings: { ...current.settings, ...patch },
                  error: null,
                };
                this.#detailEditScope?.changed();
              },
              calibrate: () => void this.#url.write({ editor: "calibrate", step: "1" }),
            })
          : nothing
      }
    </div>`;
  }

  #renderDetailEditActions(errors: DetailEditErrors, save: () => void): TemplateResult {
    const draft = this.detailEdit!;
    const invalid = hasErrors(errors);
    const action = saveActionState(this.#detailEditScope);
    return html`<wt-form-actions
      slot="footer"
      .error=${this.#detailEditFeedback.message(
        { ...errors, request: draft.error ?? undefined },
        new Set(Object.keys(errors).filter((field) => errors[field as keyof DetailEditErrors])),
      )}
    >
      <wt-button
        slot="cancel"
        data-test="cancel-printer-details"
        ?disabled=${draft.saving}
        @click=${() => void this.#cancelDetailEdit()}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        variant=${action.variant}
        data-test="save-printer-details"
        ?disabled=${action.unchanged || draft.saving || invalid}
        ?loading=${draft.saving}
        @click=${save}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
  }

  #seenStatus(
    printerId: string,
    device: Pick<DiscoveredPrinter, "agentName" | "lastSeenAt"> | undefined,
  ): TemplateResult | typeof nothing {
    if (device === undefined || device.agentName === null) return nothing;
    const { agentName, lastSeenAt } = device;
    return html`<div data-test=${`printer-last-seen-${printerId}`} part="printer-meta">
      ${t("printers.seen_at")
        .split(/(\{agent\}|\{time\})/)
        .map((part) =>
          part === "{agent}"
            ? agentName
            : part === "{time}"
              ? printerTime(lastSeenAt, { dayOnly: true })
              : part,
        )}
    </div>`;
  }

  /** Who last saw each receipt printer, as of the latest draw; the kept columns' cells read it. */
  #seenPrinters = new Map<
    string,
    Pick<DiscoveredPrinter, "agentId" | "agentName" | "lastSeenAt"> | undefined
  >();
  #printerColumnKey = "";
  #printerColumnList: DataTableColumn<PrinterTableRow>[] = [];

  // The agent filter chooses by agent id, or by one of these codes where no agent is named, so a
  // saved choice survives a language change and two agents sharing a name stay two choices.
  #printerAgentOf(r: PrinterTableRow): { id: string; name: string } {
    if (r.kind === "a4")
      return r.row.agentId !== null && r.row.agentName !== null
        ? { id: r.row.agentId, name: r.row.agentName }
        : { id: "gone", name: t("printers.invoice_printer_agent_gone") };
    if (r.printer.transport === "cloud_poll") return { id: "cloud", name: "—" };
    const observed = this.#seenPrinters.get(r.printer.id);
    return observed !== undefined && observed.agentName !== null
      ? { id: observed.agentId, name: observed.agentName }
      : { id: "unknown", name: "—" };
  }

  #printerAgentOptions(rows: PrinterTableRow[]): PrinterFilterOptions {
    // Until the printers agents have seen are read, those printers count as "unknown"; no
    // options keeps a saved agent choice waiting rather than letting the table drop it.
    if (this.loading) return [];
    const agentChoices = new Map<string, string>();
    for (const row of rows) {
      const agent = this.#printerAgentOf(row);
      if (!agentChoices.has(agent.id)) agentChoices.set(agent.id, agent.name);
    }
    const agentFallbacks = ["gone", "unknown", "cloud"];
    const agentLabels = [...agentChoices].filter(([id]) => !agentFallbacks.includes(id));
    const agentLabel = (id: string, name: string) => {
      const host = this.agents.find((agent) => agent.id === id)?.host;
      return host && agentLabels.some(([other, label]) => other !== id && label === name)
        ? `${name} (${host})`
        : name;
    };
    return [
      ...agentLabels.map(([value, name]) => ({ value, label: agentLabel(value, name) })),
      ...agentFallbacks
        .filter((id) => agentChoices.has(id))
        .map((value) => ({
          value,
          fixed: true,
          label:
            value === "unknown" ? t("printers.filter_agent_unknown") : agentChoices.get(value)!,
        })),
    ];
  }

  #printerColumns(rows: PrinterTableRow[]): DataTableColumn<PrinterTableRow>[] {
    const agentOptions = this.#printerAgentOptions(rows);
    const hasMenu = this.canManage || rows.some(({ kind }) => kind === "receipt");
    const key = JSON.stringify([currentLocale(), agentOptions, hasMenu]);
    if (key !== this.#printerColumnKey) {
      this.#printerColumnKey = key;
      this.#printerColumnList = this.#buildPrinterColumns(agentOptions, hasMenu);
    }
    return this.#printerColumnList;
  }

  #buildPrinterColumns(
    agentOptions: PrinterFilterOptions,
    hasMenu: boolean,
  ): DataTableColumn<PrinterTableRow>[] {
    const idOf = printerRowId;
    const paperOf = (r: PrinterTableRow) =>
      r.kind === "receipt" ? r.printer.paperWidth : r.row.media;
    const agentNameOf = (r: PrinterTableRow) => this.#printerAgentOf(r).name;
    const reachedThrough = (r: PrinterTableRow) => printerReach(r, this.agents, this.discovered);
    return [
      {
        key: "name",
        label: t("printers.name"),
        sortValue: printerListName,
        searchValue: printerListName,
        cell: (r) =>
          html`<span part="printer-name" data-test=${`printer-row-${idOf(r)}`}
              >${printerListName(r)}</span
            >${r.kind === "a4" ? this.#testPages.noteFor(r.row) : nothing}`,
      },
      printerStatusColumn(),
      {
        key: "prints",
        choosable: "shown",
        label: t("printers.list_prints"),
        cell: (r) => printerUses(r, this.printerProfiles, this.printerStations, this.usageRead),
      },
      {
        key: "reachedThrough",
        choosable: "shown",
        label: t("printers.list_reached_through"),
        searchValue: reachedThrough,
        cell: (r) => html`<span part="printer-reached-through">${reachedThrough(r)}</span>`,
      },
      {
        key: "paper",
        choosable: "hidden",
        label: t("printers.invoice_printer_paper"),
        filter: {
          preserveOrder: true,
          label: t("printers.invoice_printer_paper"),
          allLabel: t("printers.filter_paper_all"),
          multiple: true,
          value: paperOf,
          options: [
            { value: "58mm", label: t("printers.paper_roll_58") },
            { value: "80mm", label: t("printers.paper_roll_80") },
            { value: "iso_a4_210x297mm", label: pageSize("iso_a4_210x297mm") },
            { value: "na_letter_8.5x11in", label: pageSize("na_letter_8.5x11in") },
          ],
        },
        cell: (r) =>
          r.kind === "receipt"
            ? html`<span data-test=${`printer-paper-${r.printer.id}`}
                >${t(
                  r.printer.paperWidth === "58mm"
                    ? "printers.paper_roll_58"
                    : "printers.paper_roll_80",
                )}</span
              >`
            : html`<span data-test=${`page-printer-paper-${r.row.id}`}
                >${pageSize(r.row.media)}</span
              >`,
      },
      {
        key: "agent",
        choosable: "hidden",
        label: t("printers.last_seen_by"),
        searchValue: agentNameOf,
        filter: {
          label: t("printers.last_seen_by"),
          allLabel: t("printers.filter_agent_all"),
          multiple: true,
          value: (r) => this.#printerAgentOf(r).id,
          options: agentOptions,
        },
        cell: (r) => {
          if (r.kind === "a4")
            return html`<span data-test=${`page-printer-agent-${r.row.id}`}
              >${agentNameOf(r)}</span
            >`;
          const p = r.printer;
          return html`<span data-test=${`printer-agent-${p.id}`}> ${agentNameOf(r)} </span
            >${this.#seenStatus(p.id, this.#seenPrinters.get(p.id))}`;
        },
      },
      {
        key: "pending",
        choosable: "hidden",
        label: t("printers.pending_jobs"),
        sortValue: (r) =>
          r.kind === "receipt"
            ? r.printer.pendingJobs
            : (this.pagePrinterSummaries.get(r.row.id)?.pendingJobs ?? null),
        cell: (r) =>
          r.kind === "receipt"
            ? r.printer.pendingJobs
            : html`<span data-test=${`page-printer-pending-${r.row.id}`}
                >${this.pagePrinterSummaries.get(r.row.id)?.pendingJobs ?? "—"}</span
              >`,
      },
      {
        key: "lastPrint",
        choosable: "shown",
        label: t("printers.list_last_printed"),
        sortValue: (r) =>
          r.kind === "receipt"
            ? r.printer.lastPrintAt
            : (this.pagePrinterSummaries.get(r.row.id)?.lastPrintAt ?? null),
        cell: (r) => {
          if (r.kind === "receipt")
            return html`<span part="printer-last-printed"
              >${printerTime(r.printer.lastPrintAt)}</span
            >`;
          const summary = this.pagePrinterSummaries.get(r.row.id);
          return html`<span
            part="printer-last-printed"
            data-test=${`page-printer-last-print-${r.row.id}`}
            >${summary === undefined ? "—" : printerTime(summary.lastPrintAt)}</span
          >`;
        },
      },
      hasMenu
        ? {
            key: "actions",
            label: t("printers.actions"),
            pinned: "end",
            cell: (r) =>
              r.kind === "receipt"
                ? this.#printerActions(r.printer)
                : this.canManage
                  ? this.#pagePrinterRowActions(r.row)
                  : rowLinkChevron(),
          }
        : rowLinkColumn(t("printers.view")),
    ];
  }

  @state() private listRefusalKey: string | null = null;
  #shownOutsideList: string | null = null;
  readonly #listRefusals = new ListRefusalActions(this, "#printers-table", () => {
    this.listRefusalKey = this.#shownOutsideList = null;
    if (this.#testPages.actionError) this.#testPages.setActionError(null);
    if (!this.#dialogShowsRefreshError) this.errorKey = null;
  });
  readonly #savedPrinterRefusals = new ListRefusalActions(this, '[data-test="jobs-table"]', () => {
    if (this.listRefusalKey === "printers.link_unavailable") this.listRefusalKey = null;
    if (this.view === "queue" && !this.#dialogShowsRefreshError) this.errorKey = null;
  });

  get #listRefusal(): string | null {
    return this.#testPages.actionError ?? this.listRefusalKey;
  }

  #renderPrintersSection(rows: PrinterTableRow[], dialogOpen: boolean): TemplateResult {
    const compare = createLabelComparator(currentLocale());
    const ordered = [...rows].sort((a, b) => compare(printerListName(a), printerListName(b)));
    this.#seenPrinters = new Map(this.printers.map((p) => [p.id, this.#printerObservation(p)]));
    const table = () => this.renderRoot.querySelector<WtDataTable>("#printers-table");
    const selected = table()?.filterValues("printerStatus") ?? [];
    const attentionOnly =
      selected.length > 0 &&
      selected.every((status) =>
        printerAttentionStatuses.some((attention) => attention === status),
      );
    const unread = rows.length === 0 ? this.#tabFailure("printers") : undefined;
    return html`<section class="printer-list">
      ${this.#renderTabRefreshError("printers", unread)}
      ${renderPrinterAttention(
        rows,
        attentionOnly
          ? undefined
          : () => table()?.chooseFilter("printerStatus", printerAttentionStatuses),
      )}
      ${this.#tabTable(
        "printers",
        unread,
        (readError) =>
          html`<wt-data-table
            noMatchesMessage=${tableNoMatches()}
            filterSearchPlaceholder=${t("categories.combobox_search")}
            filterNoResultsLabel=${t("categories.combobox_no_results")}
            id="printers-table"
            data-test="printers-table"
            dense-rows
            wrap-to-fit
            .rowGroup=${printerAttentionGroup}
            @wt-filter-change=${() => this.requestUpdate()}
            searchable
            searchLabel=${t("printers.search")}
            viewKey="waitron.printers.table"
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
            filtersLabel=${t("table.filters")}
            filteredColumnLabel=${t("table.filtered_column")}
            filtersClearAllLabel=${t("table.filters_clear_all")}
            filtersCloseLabel=${t("table.filters_close")}
            aria-label=${t("printers.list_title")}
            .rows=${ordered}
            .columns=${this.#printerColumns(rows)}
            .phoneRow=${(row: PrinterTableRow) =>
              printerPhoneRow(
                row,
                this.printerProfiles,
                this.printerStations,
                this.usageRead,
                row.kind === "a4" ? this.#testPages.noteFor(row.row) : nothing,
              )}
            .rowKey=${(r: PrinterTableRow) => `${r.kind}:${printerRowId(r)}`}
            .rowHref=${(r: PrinterTableRow) => printerAddress("printers", printerRowId(r))}
            .rowCellParts=${() => "printer-list-cell"}
            .rowClick=${(r: PrinterTableRow, opener: HTMLElement) =>
              this.#showPrinterStatus(printerRowId(r), opener)}
            .rowClickLabel=${(r: PrinterTableRow) =>
              `${t("printers.open")}: ${r.kind === "receipt" ? r.printer.name : r.row.name}`}
            .loading=${this.loading}
            .loadingMessage=${t("printers.table_loading")}
            .emptyMessage=${t("printers.no_printers")}
            .readError=${readError}
            >${this.#listRefusals.render(
              !dialogOpen && this.#shownTab === "printers"
                ? this.#bluetoothRefusal(this.errorKey ?? this.#listRefusal)
                : null,
              t("action.close"),
              "row-refusal",
              this.errorKey !== null || this.#shownOutsideList !== this.#listRefusal,
            )}</wt-data-table
          >`,
      )}
    </section>`;
  }

  #pagePrinterRowActions(row: PagePrinterRow): TemplateResult {
    const pages = this.#testPages;
    return html`<dashboard-row-actions .label=${fill("printers.row_actions", { name: row.name })}>
      ${this.#printerEditLink(row.id, `edit-page-printer-${row.id}`)}
      <wt-button
        icon="menu-print"
        data-test=${`print-test-page-${row.id}`}
        ?disabled=${pages.unavailable(row)}
        ?loading=${pages.sending.has(row.id)}
        @click=${() => {
          this.#listRefusals.clear();
          void pages.print(row);
        }}
        >${t("printers.print_test_page")}</wt-button
      >
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-page-printer-${row.id}`}
          @click=${(event: Event) => {
            const button = event.currentTarget as HTMLElement;
            this.#openDelete(row, this.#rowMenuButton(button) ?? button, true);
          }}
          >${t("action.delete_dialog")}</wt-button
        >`,
      ])}
    </dashboard-row-actions>`;
  }

  #renderAddPrinter(): TemplateResult {
    return html`<wt-button
      variant="primary"
      data-test="open-add-printer"
      @click=${() => this.#openAddPrinter()}
      >${t("printers.add_printer")}</wt-button
    >`;
  }

  #openAddPrinter(): void {
    this.#listRefusals.clear();
    this.#addPrinterOpening++;
    this.#addPrinterBlockStart = undefined;
    this.#resetPair();
    this.#finishPrinterName(this.#printerNameOpening);
    this.#disposeAddressDraft();
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=new-printer-modal]");
    if (modal) modal.open = true;
    this.formAttempted = false;
    this.errorKey = null;
    this.addingPrinter = true;
    this.probeHost = "";
    this.probePort = "9100";
    this.#probeFeedback.reset();
    this.probeRefused = {};
    this.probeErrorKey = null;
    this.#registeredDevices.clear();
    this.discoveredNames = {};
    this.addingPagePrinter = null;
    this.pagePrintersAddedHere = new Map();
    this.pagePrinterRefusals = {};
    this.addedPrinterName = null;
    this.showAllBluetooth = false;
    this.#addressLeave = leaveCoordinatorFor(this);
    this.#addressScope = this.#addressLeave?.register({
      id: {},
      current: () => this.#addressValues(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => a.host === b.host && a.port === b.port,
      restore: (value) => {
        this.probeHost = value.host;
        this.probePort = value.port;
      },
    });
    void this.#scan();
  }

  #jobColumnKey = "";
  #jobColumnList: DataTableColumn<PrintJobRow>[] = [];

  #jobPrinter(j: PrintJobRow): Printer | PagePrinterRow | undefined {
    const printers = j.kind === "a4" ? this.pagePrinters : this.printers;
    return printers.find((printer) => printer.id === j.printerId);
  }

  #jobPrinterName(j: PrintJobRow): string {
    return this.#jobPrinter(j)?.name ?? j.printerName;
  }

  #jobColumns(): DataTableColumn<PrintJobRow>[] {
    const jobPrinters = new Map(this.jobs.map((j) => [j.printerId, this.#jobPrinterName(j)]));
    if (this.queuePrinter && !jobPrinters.has(this.queuePrinter.id))
      jobPrinters.set(this.queuePrinter.id, this.queuePrinter.name);
    const printerOptions = [...jobPrinters].map(([value, label]) => ({ value, label }));
    const key = JSON.stringify([currentLocale(), printerOptions, this.canManage]);
    if (key !== this.#jobColumnKey) {
      this.#jobColumnKey = key;
      this.#jobColumnList = this.#buildJobColumns(printerOptions);
    }
    return this.#jobColumnList;
  }

  #jobPrinterCell(j: PrintJobRow, link = true) {
    const printer = this.#jobPrinter(j);
    return html`<span data-test=${`job-row-${j.id}`}
      >${
        printer && link
          ? html`<a
              part="table-text-link"
              data-test=${`job-printer-${j.id}`}
              data-own-click
              href=${printerAddress("queue", printer.id)}
              @click=${(event: MouseEvent) => {
                if (leftToBrowser(event)) return;
                event.preventDefault();
                this.#showPrinterStatus(printer.id, event.currentTarget as HTMLElement);
              }}
              >${printer.name}</a
            >`
          : html`<span data-test=${`job-printer-${j.id}`}>${printer?.name ?? j.printerName}</span>`
      }</span
    >`;
  }

  #buildJobColumns(
    printerOptions: { value: string; label: string }[],
  ): DataTableColumn<PrintJobRow>[] {
    return [
      printoutColumn(),
      {
        key: "printer",
        label: t("printers.job_printer"),
        searchValue: (j) => this.#jobPrinterName(j),
        filter: {
          label: t("printers.job_printer"),
          allLabel: t("printers.filter_printer_all"),
          multiple: true,
          value: (j) => j.printerId,
          options: printerOptions,
        },
        cell: (j) => this.#jobPrinterCell(j),
      },
      {
        key: "status",
        choosable: "shown",
        label: t("printers.status"),
        filter: {
          preserveOrder: true,
          label: t("printers.status"),
          allLabel: t("printers.filter_status_all"),
          multiple: true,
          value: jobStatus,
          options: JOB_STATUSES.map((status) => ({ value: status, label: jobStatusName(status) })),
        },
        searchValue: queueJobStatusSearch,
        cell: renderQueueJobStatus,
      },
      {
        key: "attempts",
        choosable: "shown",
        label: t("printers.job_attempts"),
        // A terminal office job is stamped with the retry cap even after a single submission.
        sortValue: (j) => (j.kind === "a4" ? null : j.attempts),
        cell: (j) =>
          html`<span data-test=${`job-attempts-${j.id}`}
            >${
              j.kind === "a4" || (j.lastError !== null && ENDED_BY_SERVER.has(j.lastError))
                ? "—"
                : j.attempts
            }</span
          >`,
      },
      {
        key: "queued",
        choosable: "shown",
        label: t("printers.queued_at"),
        sortValue: (j) => j.createdAt,
        cell: (j) => queueJobDate(j.createdAt),
      },
      {
        key: "delivered",
        choosable: "shown",
        label: t("printers.delivered_at"),
        sortValue: (j) => j.deliveredAt,
        cell: (j) => queueJobDate(j.deliveredAt),
      },
      ...(this.canManage ? [movePrintoutColumn((job) => this.#reprint(job, true))] : []),
      {
        key: "actions",
        pinned: "end",
        label: t("printers.actions"),
        cell: (j) =>
          !canViewPrintout(j)
            ? nothing
            : html`<dashboard-row-actions
                data-test=${`print-job-actions-${j.id}`}
                .label=${fill("printers.row_actions", { name: j.printerName })}
              >
                <wt-button
                  icon="menu-open"
                  data-test=${`view-job-${j.id}`}
                  @click=${() => void this.#viewJob(j)}
                  >${t("printers.view_job")}</wt-button
                >${
                  j.canResend && (!j.stuck || !this.canManage)
                    ? html`<wt-button
                        icon="menu-print"
                        data-test=${`resend-job-${j.id}`}
                        ?loading=${this.reprintsSending.has(j.id)}
                        @click=${() => this.#reprint(j)}
                        >${t("printers.resend_job")}</wt-button
                      >`
                    : nothing
                }
              </dashboard-row-actions>`,
      },
    ];
  }

  #renderJobsSection(linkRefusal: string | null, pageError: string | null): TemplateResult {
    const unread = this.jobs.length === 0 ? this.#tabFailure("queue") : undefined;
    return html`<section>
      ${this.#renderTabRefreshError("queue", unread)}
      ${
        unread
          ? nothing
          : html`<div class="printer-tab-help">${printQueueIntro()}</div>
              ${renderMoveResult(this.moveResult)}
              ${
                this.canManage
                  ? renderQueueMoves(this.jobs.moveOffers ?? [], this.jobs, (offer) => {
                      this.#savedPrinterRefusals.clear();
                      this.moveResult = null;
                      this.moveOffer = offer;
                    })
                  : nothing
              }
              ${printQueuePagination(
                this.jobs,
                this.completedJobsPage,
                (page) => void this.#showCompletedJobs(page),
              )}`
      }
      ${this.#tabTable(
        "queue",
        unread,
        (readError) =>
          html`${keyed(
            this.queuePrinter,
            html` <wt-data-table
              noMatchesMessage=${tableNoMatches()}
              filterSearchPlaceholder=${t("categories.combobox_search")}
              filterNoResultsLabel=${t("categories.combobox_no_results")}
              data-test="jobs-table"
              wrap-to-fit
              aria-busy=${this.readingCompletedJobs}
              searchable
              searchLabel=${t("printers.jobs_search")}
              viewKey="waitron.printers.jobs.table"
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
              filtersLabel=${t("table.filters")}
              filteredColumnLabel=${t("table.filtered_column")}
              filtersClearAllLabel=${t("table.filters_clear_all")}
              filtersCloseLabel=${t("table.filters_close")}
              aria-label=${t("printers.jobs_title")}
              .rows=${this.jobs}
              .columns=${this.#jobColumns()}
              .phoneRow=${(job: PrintJobRow) =>
                printJobPhoneRow(
                  job,
                  this.#jobPrinterCell(job, false),
                  this.canManage ? (row) => this.#reprint(row, true) : undefined,
                )}
              .rowKey=${(j: PrintJobRow) => j.id}
              .loading=${this.loading}
              .loadingMessage=${t("printers.table_loading")}
              .emptyMessage=${t("printers.no_jobs")}
              .readError=${readError}
              >${pageError ? this.#listRefusals.render(pageError, t("action.close"), "row-refusal") : this.#savedPrinterRefusals.render(linkRefusal, t("action.close"), "row-refusal")}</wt-data-table
            >`,
          )}`,
      )}
    </section>`;
  }

  #renderReprint(): TemplateResult | typeof nothing {
    if (this.reprintJob === null && this.moveOffer === null) return nothing;
    const id = this.reprintJob?.id;
    return html`<dashboard-print-job-reprint-dialog
      .api=${this.#reprintApi}
      .job=${this.reprintJob}
      .moveOffer=${this.moveOffer}
      .elsewhereOnly=${this.reprintElsewhere}
      .printers=${
        this.reprintJob?.kind === "a4"
          ? [...this.printers, ...pagePrinterChoices(this.pagePrinters)]
          : this.printers
      }
      @reprint-close=${() => {
        this.reprintJob = this.moveOffer = null;
      }}
      @reprinted=${(
        event: CustomEvent<{ printerName: string; moved?: { moved: number; skipped: number } }>,
      ) => {
        if (event.detail.moved) {
          this.moveOffer = null;
          this.moveResult = event.detail.moved;
        } else if (id !== undefined && this.reprintJob?.id === id) {
          this.reprintJob = null;
          void this.updateComplete.then(() =>
            this.renderRoot.querySelector("dashboard-print-job-preview")?.focusAfterReprint(id),
          );
        }
        if (!event.detail.moved) this.reprintSentTo = event.detail.printerName;
        if (this.isConnected) void this.#load();
      }}
    ></dashboard-print-job-reprint-dialog>`;
  }

  #reprint(job: PrintJobRow, elsewhere = false): void {
    if (this.reprintsSending.has(job.id)) return;
    this.#preview.reprintError = null;
    this.moveResult = null;
    this.reprintElsewhere = elsewhere;
    this.reprintJob = job;
  }

  async #viewJob(job: PrintJobRow): Promise<void> {
    this.errorKey = null;
    const table = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      '[data-test="jobs-table"]',
    );
    try {
      await this.#preview.show(job, this.api, table?.shownKeys() ?? [job.id]);
    } catch (error) {
      this.errorKey = codeOf(error);
    }
  }

  /** The button that opens the row menu `action` sits in. */
  #rowMenuButton(action: HTMLElement): HTMLButtonElement | undefined {
    return (
      action
        .closest("dashboard-row-actions")
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button") ?? undefined
    );
  }

  async #openAgentEditor(agent: PrintAgentRow, opener: HTMLElement | undefined): Promise<void> {
    if (this.#agentAddress.inPrinters) {
      await this.#agentAddress.open(agent.id);
      if (this.#agentAddress.agent !== agent.id) return;
      this.#restoreAgentTarget(agent);
    } else {
      this.formAttempted = false;
      this.errorKey = null;
      this.#editAgent(agent);
    }
    if (this.editingAgent?.id === agent.id) this.#editTrigger = opener;
  }

  /** The row menu's button, while the menu that `action` sits in is open. */
  #openRowMenuButton(action: HTMLElement): HTMLButtonElement | undefined {
    const trigger = this.#rowMenuButton(action);
    const menu = trigger?.getRootNode() as ShadowRoot | undefined;
    return menu?.querySelector("[popover]")?.matches(":popover-open") ? trigger : undefined;
  }

  #tabAction(key: "open-add-printer" | "open-add-agent"): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`[data-test="${key}"]`);
  }

  #restoreEditFocus(): void {
    // The action that opened the editor is hidden when its popover closes.
    this.#editTrigger?.focus();
    this.#editTrigger = undefined;
  }

  async #closeModal(id: string): Promise<void> {
    const modal = this.renderRoot.querySelector<WtModal>(`[data-test="${id}"]`);
    if (!modal?.open) return;
    if (id === "edit-agent-modal") {
      if (this.submitting) return;
      if (this.#agentLeave) {
        await modal.requestClose("cancel");
        return;
      }
    }
    if (id === "name-printer-modal" || id === "new-printer-modal") {
      if (id === "new-printer-modal" ? this.#addressScope : this.#printerNameLeave) {
        await modal.requestClose(id === "new-printer-modal" ? "navigation" : "cancel");
        return;
      }
    }
    if (
      (id === "pair-printer-modal" && this.#pairLeave) ||
      (id === "pair-again-modal" && this.#pairAgainLeave)
    ) {
      await modal.requestClose("cancel");
      return;
    }
    if (id === "edit-printer-modal" && this.#calibrationLeave) {
      await modal.requestClose("cancel");
      return;
    }
    if (id === "new-printer-modal") this.#endScan();
    // Native close restores focus before wt-close removes the draft and modal from the template.
    const closed = new Promise<void>((resolve) =>
      modal.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    modal.open = false;
    await closed;
  }

  /** An empty list whose read failed never says there is nothing: it draws the failed-load panel or,
   * where another panel speaks for it, is left out. */
  #tabTable(
    tab: string,
    unread: { error: unknown } | undefined,
    table: (readError?: TableReadError) => TemplateResult,
  ): TemplateResult | typeof nothing {
    if (unread === undefined) return table();
    if (tab !== this.#shownTab || this.#windowShowsRefreshError) return nothing;
    return table({
      ...dashboardReadError(unread.error, t("printers.refresh_failed")),
      retry: this.#retry.start,
    });
  }

  /** The failed read of the tab's own table. */
  #tabFailure(tab: string): { error: unknown } | undefined {
    if (tab === "queue") return this.#queries.failure("listRecentJobs");
    if (tab === "agents") return this.#queries.failure("listAgents");
    return this.#queries.failure("listPrinters") ?? this.#queries.failure("listPagePrinters");
  }

  /** `wt-tabs` opens its first tab until the lists have chosen one. */
  get #shownTab(): string {
    return this.view || "printers";
  }

  get #windowShowsRefreshError(): boolean {
    return (
      this.#shownRefreshError !== null &&
      (this.#dialogShowsRefreshError || this.selectedPrinterId !== null)
    );
  }

  /** At the top of the tab a person sees, unless its table has no rows and draws the panel. */
  #renderTabRefreshError(tab: string, unread: unknown): TemplateResult | typeof nothing {
    if (tab !== this.#shownTab || this.#windowShowsRefreshError || unread !== undefined)
      return nothing;
    return this.#renderRefreshError();
  }

  get #shownRefreshError(): string | null {
    const read = this.#queries.anyFailure;
    return (
      this.agentPollError ??
      this.refreshErrorKey ??
      (read ? codeOf(read.error) : null) ??
      // After `read`, so that a failure of Try again's own read of them shows instead.
      this.discoveredError ??
      this.#testPages.readError ??
      this.#retriedError
    );
  }

  #renderRefreshError(): TemplateResult | typeof nothing {
    const code = this.#shownRefreshError;
    if (!code) return nothing;
    return html`<div data-test="printer-refresh-error">
      ${dashboardReadNotice({ code }, this.#retry.start, t("printers.refresh_failed"))}
    </div>`;
  }

  /** Checks the draft once the form has been submitted, focusing the first invalid field. */
  #validatePrinter(row: PrinterDraft): boolean {
    this.formAttempted = true;
    const valid = Object.keys(this.#printerErrors(row)).length === 0;
    if (!valid) this.#focusFirstInvalid("[data-test=edit-printer-modal]");
    return valid;
  }

  #printerErrors(row: PrinterDraft): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!row.name.trim()) errors.name = t("form.name_required");
    if (row.transport === "network_tcp") {
      if (!row.host.trim()) errors.host = t("printers.host_required");
      if (
        row.port.trim() &&
        (!Number.isInteger(Number(row.port)) || Number(row.port) < 1 || Number(row.port) > 65535)
      )
        errors.port = t("printers.port_invalid");
    }
    if ((row.transport === "usb" || row.transport === "bluetooth") && !row.localKey?.trim())
      errors.localKey = t("printers.device_required");
    if (row.transport === "cloud_poll" && !row.pollId?.trim())
      errors.pollId = t("printers.poll_required");
    return errors;
  }

  #calibrationFailure(): string {
    const job = this.jobs.find(({ id }) => id === this.calibrationJobId);
    return job?.status === "failed"
      ? fill("printers.calibration_job_failed", { reason: jobReason(job.lastError ?? "") })
      : "";
  }

  #renderEditPrinter(): TemplateResult | typeof nothing {
    const p = this.editingPrinter;
    if (!p || this.calibrationStarting) return nothing;
    const opening = this.#calibrationOpening;
    const errors = this.formAttempted ? this.#printerErrors(p) : {};
    const bottom = bottomMessage(
      this.#bluetoothRefusal(this.errorKey),
      refusal(this.testError),
      ...Object.values(errors),
      this.#calibrationFailure(),
    );
    return html`<wt-modal
      class="printer-calibration-modal"
      size="standard"
      data-test="edit-printer-modal"
      heading=${fill("printers.calibrate_named", { name: p.name })}
      description=${fill("printers.calibration_progress", {
        step: String(this.calibrationStep),
        name: t(calibrationSteps[this.calibrationStep - 1]!),
      })}
      .open=${true}
      .opener=${this.#tabAction("open-add-printer")}
      .beforeClose=${this.#calibrationLeave ? this.#beforeCalibrationClose : undefined}
      @wt-close=${() => {
        this.#finishCalibration(opening);
      }}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.renderRoot.querySelector(this.calibrationStep < 3 ? "[data-test=calibration-next]" : `[data-test="save-printer-${p.id}"]`))}
    >
      ${
        this.calibrationStep === 1
          ? html`<wt-help-tooltip
              slot="help"
              mode="help-mode"
              aria-label=${fill("help.badge_label", { part: t("printers.calibrate") })}
              guide-href=${guideHref("printers.calibrate")}
              guide-label=${t("help.guide_link")}
              >${t("printers.calibration_help")}</wt-help-tooltip
            >`
          : nothing
      }
      <div class="form-fields">
        ${this.#renderRefreshError()}
        ${printerCalibrationSteps(
          this.calibrationStep,
          {
            id: p.id,
            settings: p,
            change: (patch) => this.#editPrinter(p.id, patch),
            measurementOpen: this.measurementOpen,
            toggleMeasurement: (open) => {
              this.measurementOpen = open;
            },
            ruler: this.rulerNumber,
            measure: (value) => {
              this.rulerNumber = value;
            },
            printing: this.printingTest,
            print: () => void this.#testPrint(p.id),
          },
          {
            id: p.id,
            name: p.name,
            sent: this.sampleSent,
            printing: this.printingSample,
            print: () => void this.#sampleReceipt(p),
            measureAgain: () => {
              this.sampleSent = false;
              this.calibrationStep = 1;
              this.measurementOpen = true;
              this.#calibrationStepAddress();
            },
          },
          {
            settings: p,
            change: (patch) => this.#editPrinter(p.id, patch),
            testing: this.testingDrawer,
            test: () => void this.#testDrawer(p),
            testSent: this.drawerTestSent,
            outcome: this.drawerOutcome,
            answer: (outcome) => {
              this.drawerOutcome = outcome;
            },
          },
        )}
      </div>
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          data-test="cancel-edit-printer"
          @click=${() => void this.#closeModal("edit-printer-modal")}
          >${t("action.cancel")}</wt-button
        >
        ${
          this.calibrationStep > 1
            ? html`<wt-button
                slot="cancel"
                data-test="calibration-back"
                @click=${() => {
                  this.calibrationStep--;
                  this.#calibrationStepAddress();
                }}
                >${t("action.back")}</wt-button
              >`
            : nothing
        }
        ${
          this.calibrationStep > 0 && this.calibrationStep < 3
            ? html`<wt-button
                variant="primary"
                data-test="calibration-next"
                @click=${() => {
                  if (this.#validatePrinter(p)) {
                    this.calibrationStep++;
                    this.#calibrationStepAddress();
                  }
                }}
                >${t("action.continue")}</wt-button
              >`
            : html`
                <wt-button
                  variant=${this.#calibrationSave().variant}
                  data-test=${`save-printer-${p.id}`}
                  ?disabled=${this.#calibrationSave().unchanged}
                  ?loading=${this.submitting}
                  @click=${() => void this.#savePrinter(p.id)}
                  >${t("action.save")}</wt-button
                >
              `
        }
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderPrinterName(): TemplateResult | typeof nothing {
    const d = this.namingPrinter;
    if (!d) return nothing;
    const opening = this.#printerNameOpening;
    const key = deviceKey(d);
    const name = d.retainedName ?? this.discoveredNames[key] ?? discoveredPrinterLabel(d);
    const nameError =
      this.purposeRefused.name ??
      (this.#printerNameFeedback.attempted && !name.trim() ? t("form.name_required") : "");
    const action = saveActionState(this.#printerNameScope, { savableAtOpen: !!name.trim() });
    const valid = !!name.trim() && nameError === "" && validPurpose(this.printerPurpose);
    return html`<wt-modal
      size="standard"
      data-test="name-printer-modal"
      .blockStart=${this.#addPrinterBlockStart}
      heading=${fill("printers.purpose_setup", { device: d.retainedName ?? discoveredPrinterLabel(d) })}
      description=${`${t("devices.receipt_printer_now")} · ${printerConnection(d)}`}
      .open=${true}
      .beforeClose=${this.#printerNameLeave ? this.#beforePrinterNameClose : undefined}
      @wt-close=${() => {
        if (opening !== this.#printerNameOpening) return;
        this.#finishPrinterName(opening);
        void focusFoundPrinter(this, `register-${reportKey(d)}`);
      }}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=confirm-add-printer]"))}
    >
      <div class="form-fields">
        ${this.#renderRefreshError()}
        <wt-input
          required
          name="new-printer-name"
          ?readonly=${d.retainedName !== undefined}
          label=${t("printers.name")}
          data-test=${`discovered-name-${key}`}
          .value=${name}
          .invalid=${nameError !== ""}
          .error=${nameError}
          ?disabled=${this.submitting}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (opening !== this.#printerNameOpening || d.retainedName !== undefined) return;
            this.discoveredNames = { ...this.discoveredNames, [key]: event.detail.value };
            this.#printerNameFeedback.press();
            this.purposeRefused = { ...this.purposeRefused, name: undefined };
            this.#printerNameScope?.changed();
          }}
        ></wt-input>
        ${
          this.canManageStationPrinters
            ? renderPrinterPurpose({
                kind: "receipt",
                value: this.printerPurpose,
                profiles: this.purposeProfiles,
                stations: this.purposeStations,
                disabled: this.submitting,
                error: this.purposeRefused,
                change: (field, ids) => {
                  if (opening !== this.#printerNameOpening) return;
                  this.printerPurpose = { ...this.printerPurpose, [field]: ids };
                  this.purposeRefused = { ...this.purposeRefused, [field]: undefined };
                  this.#printerNameScope?.changed();
                },
              })
            : nothing
        }
        ${d.retainedName === undefined ? html`<p class="hint printer-calibration-hint">${t("printers.purpose_calibration")}</p>` : nothing}
      </div>
      <wt-form-actions slot="footer" .error=${bottomMessage(this.#bluetoothRefusal(this.errorKey))}>
        <wt-button
          slot="cancel"
          data-test="cancel-printer-name"
          @click=${() => void this.#closeModal("name-printer-modal")}
          >${t("action.back")}</wt-button
        >
        <wt-button
          variant=${valid ? action.variant : "secondary"}
          data-test="confirm-add-printer"
          ?loading=${this.submitting}
          ?disabled=${this.submitting || action.unchanged || !valid}
          @click=${() => void this.#registerDiscovered(d)}
          >${t("printers.purpose_add")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderPairDialog(): TemplateResult | typeof nothing {
    const d = this.pairingDevice;
    if (!d) return nothing;
    const epoch = this.#pairEpoch;
    const pinInvalid = this.pairAttempted && !BLUETOOTH_PIN.test(this.pairPin);
    const pinError = pinInvalid || this.pairRefused ? t("printers.bluetooth_pin_invalid") : "";
    const s = saveActionState(this.#pairScope);
    return html`<wt-modal
      size="compact"
      data-test="pair-printer-modal"
      heading=${t("printers.bluetooth_pair_title")}
      .open=${true}
      .beforeClose=${this.#pairLeave ? this.#beforePairClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (epoch === this.#pairEpoch) this.#resetPair();
      }}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=confirm-pair]"))}
    >
      <div class="form-fields">
        <p class="hint">${discoveredPrinterLabel(d)} · ${d.localKey}</p>
        <wt-input
          required
          name="pin"
          autocomplete="off"
          label=${t("printers.bluetooth_pin")}
          hint=${t("printers.bluetooth_pin_hint")}
          data-test="bluetooth-pin"
          .value=${this.pairPin}
          .invalid=${pinError !== ""}
          .error=${pinError}
          ?disabled=${this.pairSubmitting}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (epoch !== this.#pairEpoch) return;
            this.pairPin = event.detail.value;
            this.pairRefused = false;
            this.#pairScope?.changed();
          }}
        ></wt-input>
      </div>
      <wt-form-actions
        slot="footer"
        .error=${bottomMessage(this.#bluetoothRefusal(this.pairErrorKey))}
      >
        <wt-button
          slot="cancel"
          data-test="cancel-pair"
          @click=${() => void this.#closeModal("pair-printer-modal")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${s.variant}
          data-test="confirm-pair"
          ?loading=${this.pairSubmitting}
          ?disabled=${s.unchanged || pinInvalid}
          @click=${() => void this.#pair(d)}
          >${this.#canPairOnly(d) || this.pairAgain !== null ? t("printers.bluetooth_pair_only") : t("printers.bluetooth_pair")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  #finishAddPrinter(opening: number): void {
    if (opening !== this.#addPrinterOpening) return;
    this.#addPrinterOpening++;
    this.addingPrinter = false;
    this.addingPagePrinter = null;
    this.#finishPrinterName(this.#printerNameOpening);
    if (!this.pairSubmitting) this.#resetPair();
    this.#disposeAddressDraft();
    this.#endScan();
    this.#renewClock.stop();
    this.#dropDialogCommands();
  }

  #dropDialogCommands(): void {
    this.commands = Object.fromEntries(
      Object.entries(this.commands).filter(([, command]) => command.kind === "forget"),
    );
    this.pairedDevices = {};
    this.#settleCommandPoll();
  }

  #actionLabel(words: StringKey, d: DiscoveredPrinter): string {
    return `${t(words)} ${discoveredPrinterLabel(d)}`;
  }

  #officeAction(
    rowKey: string,
    d: DiscoveredPrinter,
    row: ListedOfficeRow,
    distinguish: boolean,
  ): TemplateResult {
    const key = reportKey(d);
    if (row.kind === "refused")
      return html`<span part="page-printer-hint" data-test=${`page-printer-${key}`}
        >${t(row.reason)}</span
      >`;
    const { entry } = row;
    if (row.kind === "add")
      return html`<div part="page-printer-action">
        <wt-button
          variant="secondary"
          data-test=${`add-page-printer-${key}`}
          aria-label=${this.#actionLabel("action.add", d)}
          @click=${() => this.#openPagePrinterAdd(rowKey, d, entry, distinguish)}
          >${t("action.add")}</wt-button
        >
      </div>`;
    return html`<div part="page-printer-action">
      <wt-button
        variant="secondary"
        data-test=${`${row.kind}-page-printer-${key}`}
        aria-label=${this.#actionLabel("printers.page_printer_use_agent", d)}
        ?loading=${this.pagePrinterSending.has(rowKey)}
        @click=${() => void this.#registerPagePrinter(rowKey, entry)}
        >${t("printers.page_printer_use_agent")}</wt-button
      >
    </div>`;
  }

  #renderPagePrinterAdd(): TemplateResult | typeof nothing {
    const adding = this.addingPagePrinter;
    if (adding === null) return nothing;
    const address = this.#addressValues();
    return html`<dashboard-printer-add-purpose
      .blockStart=${this.#addPrinterBlockStart}
      .api=${this.api}
      .canAssign=${this.canManageStationPrinters}
      .entry=${adding.entry}
      .draftParent=${this.#addressScope?.id}
      description=${adding.description}
      .suggestedName=${adding.suggestedName}
      @page-printer-added=${async (
        event: CustomEvent<{ id: string; name: string; outcome: string }>,
      ) => {
        if (
          this.addingPagePrinter === adding &&
          this.agents.some((agent) => agent.id === adding.entry.agentId && agent.onThisBox)
        )
          this.pagePrintersAddedHere = new Map([
            ...this.pagePrintersAddedHere,
            [adding.rowKey, event.detail],
          ]);
        if (this.addingPagePrinter !== adding) return;
        const opening = this.#addPrinterOpening;
        if (
          adding.device.host === address.host &&
          String(adding.device.port ?? 9100) === address.port
        )
          this.#addressScope?.commit(address);
        this.addedPrinterName = event.detail.outcome === "created" ? event.detail.name : null;
        await this.#refreshPagePrinters();
        if (opening === this.#addPrinterOpening)
          this.addedPrinterName =
            this.pagePrinters.find((row) => row.id === event.detail.id)?.name ??
            this.addedPrinterName;
      }}
      @page-printer-add-closed=${() => {
        if (this.addingPagePrinter !== adding) return;
        this.addingPagePrinter = null;
        void focusFoundPrinter(this, `add-page-printer-${reportKey(adding.device)}`);
      }}
    ></dashboard-printer-add-purpose>`;
  }

  #renderNewPrinter(): TemplateResult | typeof nothing {
    if (!this.addingPrinter) return nothing;
    const opening = this.#addPrinterOpening;
    const pairOnly = new Set(this.discovered.filter((d) => this.#canPairOnly(d)));
    const found = this.#found();
    const probe = this.#probeShown(found);
    const rowKeyOf = new Map(found.map(({ device, key }) => [device, key]));
    const rowKey = (d: DiscoveredPrinter) => rowKeyOf.get(d) ?? reportKey(d);
    const addedHere = (d: DiscoveredPrinter) => this.pagePrintersAddedHere.get(rowKey(d));
    const office = new Map(
      found.flatMap(({ device, office: row }) =>
        row && row.kind !== "added" ? [[device, row] as const] : [],
      ),
    );
    const refused = (d: DiscoveredPrinter) => office.get(d)?.kind === "refused";
    const addable = found
      .filter(
        (row) =>
          this.pagePrintersAddedHere.has(row.key) || this.#listed(row) || pairOnly.has(row.device),
      )
      .map(({ device }) => device);
    // A device registered to a switched-on printer is a printer, whatever the scan decoded.
    const shown = (d: DiscoveredPrinter) =>
      d.transport !== "bluetooth" ||
      d.printerLike === true ||
      // A paired device of unknown kind shows: hiding a paired printer is the worse mistake.
      (d.paired === true && d.printerLike !== false) ||
      pairOnly.has(d);
    const rows = addable
      .filter(
        (d) =>
          shown(d) || this.showAllBluetooth || this.commands[this.#commandKeyOf(d)] !== undefined,
      )
      .sort((a, b) => Number(refused(a)) - Number(refused(b)));
    const bluetoothKeys = (devices: DiscoveredPrinter[]) =>
      new Set(devices.filter((d) => d.transport === "bluetooth").map((d) => this.#commandKeyOf(d)));
    const rowKeys = bluetoothKeys(rows);
    // A Pair whose device the list no longer shows keeps a status-only row while its notice shows.
    const lost = new Set(
      Object.entries(this.commands).flatMap(([key, { device, noticeGone }]) =>
        device !== undefined && !noticeGone && !rowKeys.has(key) ? [device] : [],
      ),
    );
    const displayed = [...rows, ...lost];
    const failures = rows.flatMap((device) => {
      const code = this.pagePrinterRefusals[rowKey(device)];
      return code ? [`${discoveredPrinterLabel(device)} — ${codeMessage(code)}`] : [];
    });
    const listed = lost.size > 0 ? bluetoothKeys(this.discovered) : rowKeys;
    const columns: DataTableColumn<DiscoveredPrinter>[] = [
      {
        key: "name",
        label: t("printers.name"),
        cell: (d) => {
          const added = addedHere(d);
          return html`<div
            part=${refused(d) ? "discovered-details discovered-page-printer" : "discovered-details"}
            data-test=${`discovered-row-${reportKey(d)}`}
          >
            <div part="found-printer-name">
              <strong
                >${added ? (this.pagePrinters.find(({ id }) => id === added.id)?.name ?? added.name) : discoveredPrinterLabel(d)}</strong
              >
              <wt-lozenge wrap
                >${t(office.has(d) || added ? "printers.purpose_office_kind" : "devices.receipt_printer_now")}</wt-lozenge
              >
            </div>
            <div part="printer-meta">
              ${
                added
                  ? html`<div>${t("printers.page_printer_added_here")}</div>`
                  : html`<div>
                        ${printerConnection(d, {
                          office: office.has(d),
                          distinguish: office.has(d) && sharesOfficeHost(found, d),
                          portable: this.#disabledPrinter(d)?.portable,
                        })}
                        ${d.localKey && sharesBluetoothName(displayed, d) ? html` · ${wrappedBluetoothAddress(d.localKey)}` : nothing}
                      </div>
                      ${discoveredPrinterAgentDetails(d, office.get(d))}
                      ${lost.has(d) && !listed.has(this.#commandKeyOf(d)) ? html`<div>${t("printers.bluetooth_not_seen")}</div>` : nothing}`
              }
            </div>
          </div>`;
        },
      },
      {
        key: "add",
        align: "end",
        label: t("printers.actions"),
        cell: (d) => {
          if (addedHere(d)) return nothing;
          const officeRow = office.get(d);
          if (officeRow)
            return this.#officeAction(rowKeyOf.get(d)!, d, officeRow, sharesOfficeHost(found, d));
          const add = html`<wt-button
            variant="secondary"
            data-test=${`register-${reportKey(d)}`}
            aria-label=${this.#actionLabel("action.add", d)}
            ?disabled=${this.submitting}
            @click=${() => {
              if (this.submitting) return;
              this.#namePrinter(d);
            }}
            >${t("action.add")}</wt-button
          >`;
          if (d.transport !== "bluetooth") return add;
          const key = this.#commandKeyOf(d);
          const command = this.commands[key];
          const status = this.#renderCommand(key, command, `discovered-command-${reportKey(d)}`);
          if (lost.has(d)) return html`<div part="bluetooth-actions">${status}</div>`;
          // A succeeded pairing counts as paired before the agent's own paired report arrives, except
          // on a pair-only row, which keeps Pair so a pairing the agent never confirms can be retried.
          const paired = !pairOnly.has(d) && (d.paired === true || key in this.pairedDevices);
          const pairWords = pairOnly.has(d)
            ? "printers.bluetooth_pair_only"
            : "printers.bluetooth_pair";
          return html`<div part="bluetooth-actions">
            ${
              paired
                ? add
                : html`<wt-button
                    variant="secondary"
                    data-test=${`pair-${reportKey(d)}`}
                    aria-label=${this.#actionLabel(pairWords, d)}
                    ?disabled=${command?.state === "pending"}
                    @click=${() => this.#openPair(d, this.#addressScope?.id)}
                    >${t(pairWords)}</wt-button
                  >`
            }
            ${status}
          </div>`;
        },
      },
    ];
    const bluetooth = rows.some((d) => d.transport === "bluetooth");
    const otherDevices = addable.some((d) => !shown(d));
    const probeChecked = this.#probeFeedback.attempted ? this.#probeValidate() : {};
    const probeErrors = { ...this.probeRefused, ...probeChecked };
    const probeInvalid = Object.keys(probeChecked).length > 0;
    const probeMessage = refusal(this.probeErrorKey) ?? "";
    return html`<wt-modal
      size="standard"
      data-test="new-printer-modal"
      .blockStart=${this.#addPrinterBlockStart}
      heading=${t("printers.add_printer")}
      description=${t("printers.discovery_hint")}
      .open=${this.namingPrinter === null && this.addingPagePrinter === null}
      .beforeClose=${this.#addressScope ? this.#beforeAddPrinterClose : this.#printerNameLeave ? this.#beforePrinterNameClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.namingPrinter && !this.addingPagePrinter) this.#finishAddPrinter(opening);
      }}
    >
      ${this.addedPrinterName ? html`<p role="status" data-test="printer-added">${fill("printers.added", { name: this.addedPrinterName })}</p>` : nothing}
      ${this.#renderRefreshError()}
      <wt-help-tooltip
        slot="help"
        mode="help-mode"
        aria-label=${fill("help.badge_label", { part: t("printers.add_printer") })}
        guide-href=${guideHref("printers.add-printer")}
        guide-label=${t("help.guide_link")}
        >${t("printers.add_help")}</wt-help-tooltip
      >
      ${this.agents.map(({ id, name, active, bluetooth: state = null }) =>
        active && state !== null && state !== "available"
          ? html`<p class="hint" data-test=${`bluetooth-unavailable-${id}`}>
              ${fill("printers.bluetooth_unavailable", {
                agent: name,
                // A code added to the agent after this dashboard was built still reads as a sentence.
                reason: t(
                  BLUETOOTH_UNAVAILABLE_TEXT[state] ?? "printers.bluetooth_unavailable.not_enabled",
                ),
              })}
            </p>`
          : nothing,
      )}
      ${bluetooth ? html`<p class="hint" data-test="bluetooth-note">${t("printers.bluetooth_pair_note")}</p>` : nothing}
      <div class="actions scan-actions">
        ${
          this.scanning
            ? html`<p class="hint" role="status" data-test="searching-printers">
                <wt-spinner size="sm" decorative></wt-spinner>
                ${t("printers.purpose_still_looking")}
              </p>`
            : html`<wt-button data-test="scan-printers" @click=${() => void this.#scan()}
                >${t("printers.scan")}</wt-button
              >`
        }
        ${
          otherDevices
            ? html`<wt-button
                data-test="show-all-bluetooth"
                @click=${() => {
                  this.showAllBluetooth = !this.showAllBluetooth;
                }}
                >${this.showAllBluetooth ? t("printers.bluetooth_hide_others") : t("printers.bluetooth_show_all")}</wt-button
              >`
            : nothing
        }
      </div>
      ${
        // The window's own panel speaks for a failed read.
        rows.length + lost.size === 0 && this.#discoveredFailing
          ? nothing
          : html`<wt-data-table
              noMatchesMessage=${tableNoMatches()}
              data-test="discovered-table"
              tabindex="-1"
              wrap-to-fit
              aria-label=${t("printers.discovered_title")}
              .columns=${columns}
              .rows=${displayed}
              .rowCellParts=${() => "found-printer-cell"}
              .rowKey=${rowKey}
              .emptyMessage=${t(
                addable.length < found.length
                  ? "printers.discovered_all_added"
                  : this.scanning
                    ? "printers.scan_empty"
                    : "printers.no_discovered",
              )}
              >${this.#discoveryRefusals.render(failures.join(" · "), t("action.close"), "row-refusal")}</wt-data-table
            >`
      }
      <wt-disclosure
        class="probe-panel"
        data-test="probe-panel"
        heading=${t("printers.probe_title")}
      >
        <p class="hint">${t("printers.probe_hint")}</p>
        <div
          class="field-row"
          @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("[data-test=probe-printer]"))}
        >
          <wt-input
            name="printer-probe-address"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            required
            label=${t("printers.probe_host")}
            data-test="probe-host"
            .value=${this.probeHost}
            .invalid=${!!probeErrors.host}
            .error=${probeErrors.host ?? ""}
            ?disabled=${this.probeStatus === "pending"}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (opening !== this.#addPrinterOpening) return;
              this.probeHost = event.detail.value;
              this.#addressScope?.changed();
              const refused = { ...this.probeRefused };
              delete refused.host;
              this.probeRefused = refused;
            }}
          ></wt-input>
          <wt-input
            name="printer-probe-port"
            required
            label=${t("printers.port")}
            data-test="probe-port"
            .value=${this.probePort}
            .invalid=${!!probeErrors.port}
            .error=${probeErrors.port ?? ""}
            ?disabled=${this.probeStatus === "pending"}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (opening !== this.#addPrinterOpening) return;
              this.probePort = event.detail.value;
              this.#addressScope?.changed();
              const refused = { ...this.probeRefused };
              delete refused.port;
              this.probeRefused = refused;
            }}
          ></wt-input>
          <wt-form-actions
            data-test="probe-actions"
            class=${probeMessage ? "with-message" : ""}
            .error=${probeMessage}
          >
            <wt-button
              variant="primary"
              data-test="probe-printer"
              ?loading=${this.probeStatus === "pending"}
              ?disabled=${probeInvalid}
              @click=${() => void this.#probe()}
              >${t("printers.probe_action")}</wt-button
            >
          </wt-form-actions>
        </div>
        <p role="status" data-test="probe-status">
          ${
            probe === "idle"
              ? nothing
              : t(
                  (
                    {
                      pending: "printers.probe_waiting",
                      found: "printers.probe_found",
                      missing: "printers.probe_missing",
                      registered: "printers.probe_registered",
                      page_printer: "printers.probe_page_printer",
                    } as const
                  )[probe],
                )
          }
        </p>
      </wt-disclosure>
      <wt-form-actions
        slot="footer"
        .error=${this.namingPrinter ? "" : bottomMessage(this.#bluetoothRefusal(this.errorKey))}
      >
        <wt-button
          slot="cancel"
          data-test="cancel-new-printer"
          @click=${() => void this.#closeModal("new-printer-modal")}
          >${t("action.close")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  // ── Delete ───────────────────────────────────────────────────────────────────────────────────────

  #openDelete(
    p: { id: string; name: string; transport?: string },
    opener: HTMLElement,
    page = false,
  ): void {
    this.#deleteIsPage = page;
    this.#deletePrinter = { name: p.name, bluetooth: !page && p.transport === "bluetooth" };
    this.#deleteDialog.open(
      p.id,
      opener,
      page ? "getPagePrinterDeleteImpact" : "getPrinterDeleteImpact",
    );
  }

  async #deleteReceiptPrinter(id: string): Promise<void> {
    const printer = this.printers.find((row) => row.id === id);
    const lastAgent = this.agents.find((agent) => agent.id === printer?.lastPrintAgentId);
    const { target, bluetoothUnpair } = await this.api.deletePrinter(id);
    if (!bluetoothUnpair) return;
    this.bluetoothDeleteWarnings = {
      ...this.bluetoothDeleteWarnings,
      [id]: bluetoothUnpair.warnings.map(({ agentName }) => ({
        name: target.name,
        agentName: agentName ?? lastAgent?.name ?? null,
      })),
    };
    for (const { agentId, agentName, command } of bluetoothUnpair.commands)
      this.#trackCommand(agentId, command, { deletedPrinter: { name: target.name, agentName } });
  }

  #renderBluetoothDeleteWarnings(): TemplateResult {
    const warnings = [
      ...Object.values(this.bluetoothDeleteWarnings).flat(),
      ...Object.values(this.commands).flatMap((command) =>
        command.deletedPrinter && isProblem(command) ? [command.deletedPrinter] : [],
      ),
    ];
    return html`<div role="status" aria-atomic="true">
      ${warnings.map(
        ({ name, agentName }) =>
          html`<p class="bluetooth-delete-warning" data-test="bluetooth-delete-warning">
            ${
              agentName === null
                ? fill("printers.delete_bluetooth_warning", { printer: name })
                : fill("printers.delete_bluetooth_warning_named", {
                    printer: name,
                    agent: agentName,
                  })
            }
          </p>`,
      )}
    </div>`;
  }

  #requestDetailDelete(p: Printer, opener: HTMLElement): void {
    this.#openDelete(p, opener);
  }

  #printerGone(id: string, refuse: boolean, focusTo?: HTMLElement | null): void {
    const ours = this.#deleteDialog.submitting && this.#deleteDialog.target === id;
    const byAddress = this.selectedPrinterId === id && this.#detailsOpener === null;
    let open = false;
    if (this.#deleteDialog.target === id) {
      open = true;
      this.#deleteDialog.close(focusTo);
    }
    if (this.everyStationId === id) {
      open = true;
      this.#closeEveryStation();
    }
    if (this.editingPrinter?.id === id) {
      open = true;
      this.#disposeCalibrationDraft();
      this.editingPrinter = null;
      this.#closeTest();
    }
    if (this.labelPrinterId === id) {
      open = true;
      this.labelPrinterId = null;
    }
    if (this.selectedPrinterId === id) {
      open = true;
      this.#resetPrinterSections();
      this.selectedPrinterId = null;
      void this.#printerHistory.close(id, ["editor", "step"]);
    }
    this.printers = this.printers.filter((p) => p.id !== id);
    this.pagePrinters = this.pagePrinters.filter((p) => p.id !== id);
    if (refuse && open && !ours)
      this.listRefusalKey = byAddress ? "printers.link_unavailable" : "printer.not_found";
  }

  #renderEquipmentLabel(): TemplateResult | typeof nothing {
    const printer = this.printers.find((p) => p.id === this.labelPrinterId);
    if (printer === undefined) return nothing;
    return equipmentLabelWindow(this.#labelWindow, {
      kind: "printer",
      item: printer,
      api: this.api,
      opener: this.#labelOpener,
      close: () => {
        this.labelPrinterId = null;
      },
    });
  }

  /** Each of these dialogs shows the failed read itself, so nothing beneath it repeats it. */
  get #dialogShowsRefreshError(): boolean {
    return (
      this.addingAgent ||
      this.addingPrinter ||
      this.pairAgain !== null ||
      this.editingAgent !== null ||
      this.editingPrinter !== null ||
      this.namingPrinter !== null
    );
  }

  override render(): TemplateResult {
    const reprinted = reprintNotice(
      this.reprintSentTo,
      PRINTER_NOTICE_MS,
      () => (this.reprintSentTo = null),
    );
    const dialogOpen =
      this.#dialogShowsRefreshError ||
      this.deletingAgent !== null ||
      this.selectedPrinterId !== null;
    const queueLinkRefusal =
      this.view === "queue" && this.#listRefusal === "printers.link_unavailable";
    const pageError = dialogOpen
      ? null
      : this.#bluetoothRefusal(this.errorKey ?? (queueLinkRefusal ? null : this.#listRefusal));
    const rows = printerListRows(
      this.printers,
      this.pagePrinters,
      this.pagePrinterSummaries,
      this.discovered,
      !this.loading && !this.#queries.failing("listDiscoveredPrinters"),
    );
    return html`<header>
        <div class="page-heading">
          <h1 class="title">${t("printers.title")}</h1>
          ${this.#renderAddPrinter()}
        </div>
        <p class="page-lead">${t("printers.list_lead")}</p>
      </header>
      ${this.#renderBluetoothDeleteWarnings()}
      <wt-tabs
        label=${t("printers.title")}
        .value=${this.view}
        .items=${[
          { key: "printers", label: t("printers.list_title") },
          { key: "queue", label: t("printers.jobs_title") },
          { key: "agents", label: t("printers.agents_tab") },
        ]}
        @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
          if (this.#shownTab === "printers" || queueLinkRefusal) this.#listRefusals.clear();
          else this.#shownOutsideList = this.#listRefusal;
          this.view = event.detail.value;
          this.#url.write({ dashboard: "printers", view: this.view, agent: null });
        }}
      >
        <div slot="queue">
          ${this.#renderJobsSection(queueLinkRefusal ? t("printers.link_unavailable") : null, this.view === "queue" ? pageError : null)}
        </div>
        <div slot="printers">${this.#renderPrintersSection(rows, dialogOpen)}</div>
        <div slot="agents">
          ${this.#renderAgentsSection(this.view === "agents" ? pageError : null)}
        </div>
      </wt-tabs>
      ${
        dialogOpen
          ? nothing
          : html`${printerListNotice("testPageSent", this.testPageSent, () => (this.testPageSent = null))}${printerListNotice("everyStation", this.everyStationDone, () => (this.everyStationDone = null))}${this.#preview.job ? nothing : reprinted}${this.#renderPairedAgain()}`
      }
      ${this.#renderPrinterDetails(rows)}${this.#renderAgentModal()}${this.#renderDeleteAgent()}${this.#renderEditAgent()}${this.#renderNewPrinter()}${this.#renderPrinterName()}${this.#renderPagePrinterAdd()}${this.#renderPairAgain()}${this.#renderPairDialog()}${this.#renderEditPrinter()}${this.#renderAcceptDialog()}${this.#renderEquipmentLabel()}${this.#deleteDialog.render("delete-printer-dialog", printerDeleteCopy(this.#deleteDialog.targetName ?? this.#deletePrinter.name, this.#deletePrinter.bluetooth))}${this.#renderEveryStationDialog()}
      ${this.#preview.render(
        this.jobs,
        this.api,
        this.#preview.job ? this.#jobPrinterName(this.#preview.job) : "",
        (job) => this.#reprint(job),
        this.reprintsSending,
        this.#preview.job ? reprinted : nothing,
      )}${this.#renderReprint()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-printers-screen": PrintersScreen;
  }
}
