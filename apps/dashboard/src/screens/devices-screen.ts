import { subscribeLocalDay } from "@waitron/shared";
import { DashboardQueries } from "../api/query-controller.js";
import { dashboardPath, devicesAddress } from "../navigation.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import {
  DialogEntryHistory,
  ChangeObserver,
  rowActionTail,
  baseStyles,
  UrlStateController,
  pageTitleStyles,
  draftScopeFor,
  leaveCoordinatorFor,
  saveActionState,
  FormFeedback,
  ListRefusalActions,
  submitOnEnter,
  tickListRows,
  tickListStyles,
  visuallyHiddenStyles,
  type ComboboxOption,
  type DataTableColumn,
  type DeleteDialogCopy,
  type WtModal,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-switch.js";
import { PairingHold, type PairingHoldStatus } from "../api/pairing-hold.js";
import { bottomMessage, refusal } from "../i18n/form-message.js";
import { titleRowStyles } from "../widgets/title-row.js";
import { holdNotice, holdNoticeStyles } from "../widgets/hold-notice.js";
import {
  devicePairingStyles,
  renderPairConfirmation,
  renderPairMatch,
  renderPairProfileChoices,
} from "../widgets/device-pairing-fields.js";
import { HardwareDeleteDialog } from "../widgets/hardware-delete-dialog.js";
import { deviceDeleteCopy } from "../widgets/device-delete-copy.js";
import { relativeTime } from "../widgets/relative-time.js";
import "../widgets/row-actions.js";
import { CARD_PROVIDER_PANELS } from "@waitron/dashboard-modules";
import {
  registerCatalogue,
  tableNoMatches,
  type CardProviderPanel,
  t as tRaw,
} from "@waitron/dashboard-kit";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { formatRecentMinute } from "../date-utils.js";
import { a4Choices, a4PrinterName, printerLabel } from "../i18n/domain.js";
import type { StringKey } from "../i18n/strings.js";
import type { DashboardApi } from "../api/client.js";
import type { ReaderHolderRow, ReaderRow } from "../api/payments-api.js";
import type { PagePrinterRow, Printer } from "../api/printing-api.js";
import type {
  DeviceProfile,
  DeviceRow,
  EquipmentRole,
  FormFactor,
  JoinRequestRow,
  PairingModeState,
  ProfileReaderList,
} from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
type PairedDevice = Awaited<ReturnType<DashboardApi["acceptDeviceJoinRequest"]>>;
type PairField = "name" | "profile";
type EditField = PairField | "receipt" | "slip" | "drawer" | "invoice" | "reader" | "approved";
type IdentityErrors = Record<PairField, string>;
const SHARED_DISPLAY: FormFactor = "kds";
/** A printer an equipment choice may offer. */
type RolePrinter = Pick<Printer, "id" | "name" | "active" | "portable" | "holder">;
import { FirstListRead } from "../widgets/first-list-read.js";

/** `sentence`, when set, is what the field says in place of the code's own message. */
type FieldRefusal = { field: EditField; code: string; sentence?: string } | null;

/** A printer role the Edit dialog offers, with the device column and profile default it reads. */
const PRINTER_ROLES = [
  {
    field: "receipt",
    role: "receipt",
    form: "receiptPrinterId",
    list: "receiptPrinterIds",
    defaultKey: "receiptPrinterDefaultId",
    test: "edit-receipt-printer",
    label: "devices.receipt_printer_now",
  },
  {
    field: "slip",
    role: "payment_slip",
    form: "paymentSlipPrinterId",
    list: "paymentSlipPrinterIds",
    defaultKey: "paymentSlipPrinterDefaultId",
    test: "edit-slip-printer",
    label: "devices.slip_printer_now",
  },
  {
    field: "drawer",
    role: "cash_drawer",
    form: "cashDrawerPrinterId",
    list: "cashDrawerPrinterIds",
    defaultKey: "cashDrawerPrinterDefaultId",
    test: "edit-cash-drawer",
    label: "devices.cash_drawer_now",
  },
  {
    field: "invoice",
    role: "invoice",
    form: "invoicePrinterId",
    list: "invoicePrinterIds",
    defaultKey: "invoicePrinterDefaultId",
    test: "edit-invoice-printer",
    label: "devices.invoice_printer_now",
  },
] as const;

interface DeviceSettingData {
  deviceProfiles: DeviceProfile[];
}
export const deviceSettingFields = [
  { name: "name", labelKey: "devices.name" },
  { name: "profileId", labelKey: "devices.device_profile" },
  ...PRINTER_ROLES.map((role) => ({ name: role.form, labelKey: role.label })),
  {
    name: "defaultReaderId",
    labelKey: "devices.default_reader",
  },
  { name: "approvedProfileIds", labelKey: "devices.approved_profiles" },
  { name: "madeHereStationIds", labelKey: "devices.made_here" },
] as const satisfies readonly { name: string; labelKey: StringKey }[];
export function deviceSettingIsOffered(
  name: string,
  device: DeviceRow,
  data: DeviceSettingData,
): boolean {
  const profileId = device.deviceProfileId ?? "";
  const profile = data.deviceProfiles.find((p) => p.id === profileId);
  switch (name) {
    case "approvedProfileIds":
      return (
        profile !== undefined &&
        data.deviceProfiles.some((p) => p.id !== profile.id && p.formFactor === profile.formFactor)
      );
    case "receiptPrinterId":
    case "paymentSlipPrinterId":
    case "cashDrawerPrinterId":
    case "invoicePrinterId":
      return profile?.formFactor !== SHARED_DISPLAY;
    case "madeHereStationIds":
      return profile !== undefined && profile.formFactor !== SHARED_DISPLAY;
    default:
      return true;
  }
}

/** What a refusal about equipment says under its field, when the code's own message is too vague. */
function equipmentSentence(error: unknown, field: EditField): string | undefined {
  const code = codeOf(error);
  const params = (error as { params?: Record<string, unknown> } | null)?.params ?? {};
  if (code === "device.equipment_held" && typeof params.holderDeviceName === "string")
    return fill("devices.err_equipment_held", { device: params.holderDeviceName });
  if (code === "reader.payment_in_progress") return t("devices.err_reader_busy");
  if (code === "device.binding_invalid" && field === "reader")
    return t("devices.err_reader_not_allowed");
  return undefined;
}

/** Refusals of a Pair or Edit save about one field, by code alone; others read their params first. */
const FIELD_BY_CODE: Record<string, EditField> = {
  "device.name_taken": "name",
  "device_profile.not_found": "profile",
  "device_profile.incompatible": "approved",
};

const FIELD_BY_PARAM: Record<string, EditField> = {
  name: "name",
  profileId: "profile",
  receiptPrinterId: "receipt",
  paymentSlipPrinterId: "slip",
  cashDrawerPrinterId: "drawer",
  invoicePrinterId: "invoice",
  cardReaderId: "reader",
  approvedProfileIds: "approved",
};

/**
 * The field a refusal is about, when it is one of `shown` (CLAUDE.md §3: by what the error carries).
 * A till's choice may hold two station lists; a refusal about stations names its screen.
 */
function refusedField(error: unknown, shown: readonly EditField[]): EditField | null {
  const code = codeOf(error);
  const params = (error as { params?: Record<string, unknown> } | null)?.params ?? {};
  let field: EditField | undefined;
  // An unknown approved profile names its field; an unknown active profile names none.
  const named = code === "device_profile.not_found" && typeof params.field === "string";
  if (
    code === "management.request_invalid" ||
    code === "device.binding_invalid" ||
    code === "device.equipment_held" ||
    named
  )
    field = typeof params.field === "string" ? FIELD_BY_PARAM[params.field] : undefined;
  else field = FIELD_BY_CODE[code];
  return field !== undefined && shown.includes(field) ? field : null;
}

/** A refusal's sentence goes under its field unless the form's own check already marks it. */
function withRefusal<F extends EditField>(
  errors: Record<F, string>,
  refused: FieldRefusal,
): Record<F, string> {
  const byField: Partial<Record<EditField, string>> = errors;
  if (refused !== null && byField[refused.field] === "")
    byField[refused.field] = refused.sentence ?? codeMessage(refused.code);
  return errors;
}

/** Changing a field clears a refusal about it. */
function clearedRefusal(refused: FieldRefusal, ...fields: EditField[]): FieldRefusal {
  return refused !== null && fields.includes(refused.field) ? null : refused;
}

interface EditForm {
  name: string;
  profileId: string;
  /** Empty for Use default. */
  receiptPrinterId: string;
  paymentSlipPrinterId: string;
  cashDrawerPrinterId: string;
  invoicePrinterId: string;
  madeHere: string[];
  /** Ticked profiles staff may switch to; only those {@link DevicesScreen} offers are sent. */
  approved: string[];
  /** Whether each pass kind shows other stations' dishes; null is the profile's setting. */
}

function returningHint(returning: NonNullable<JoinRequestRow["returning"]>): string {
  return t(
    returning.profileRetired ? "devices.returning_hint_profile_deleted" : "devices.returning_hint",
  );
}

function waitingName(request: JoinRequestRow): string {
  return request.returning?.name ?? request.label;
}

function sameAsk(row: JoinRequestRow | null, ask: JoinRequestRow): boolean {
  return row?.id === ask.id && row.createdAt === ask.createdAt;
}

/** The table's equipment columns, one per role. */
const EQUIPMENT_COLUMNS = [
  { key: "receipt", role: "receipt", label: "devices.receipt_printer_now" },
  { key: "slip", role: "payment_slip", label: "devices.slip_printer_now" },
  { key: "drawer", role: "cash_drawer", label: "devices.cash_drawer_now" },
  { key: "invoice", role: "invoice", label: "devices.invoice_printer_now" },
  { key: "reader", role: "card_terminal", label: "devices.default_reader" },
] as const satisfies readonly { key: string; role: EquipmentRole; label: StringKey }[];

/** "None" for a role; Spanish gives a printer ("Ninguna") and other equipment different words. */
function noneFor(role: EquipmentRole): string {
  const printer = role === "receipt" || role === "payment_slip" || role === "invoice";
  return t(printer ? "equipment.none_printer" : "equipment.none");
}

function equipmentName(
  device: DeviceRow,
  role: EquipmentRole,
  pagePrinters: readonly PagePrinterRow[],
): string {
  if (device.kind === "kds_station" && role !== "card_terminal") return "";
  const equipment = device.equipment.find((entry) => entry.role === role);
  let name = equipment?.resolved?.name ?? noneFor(role);
  if (role === "invoice" && pagePrinters.some((p) => p.id === equipment?.resolved?.id))
    name = a4PrinterName(name);
  return name;
}

function inheritEquipment(valueLabel: string): ComboboxOption {
  return {
    value: "",
    label: fill("inherit.value", { value: valueLabel }),
    valueLabel,
    inherited: true,
  };
}

/** A battery report older than this is greyed and says when it was taken (add a device design
 * §6). */
const BATTERY_STALE_MS = 10 * 60_000;

/** A lightning bolt; U+FE0E asks for the text form, which takes the cell's colour, not an emoji. */
const CHARGING_MARK = "\u26A1\uFE0E";

/** A longer `setTimeout` delay overflows and fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** A report taken at `reportedAt` is stale once the time is strictly past this. */
function batteryStaleAfter(reportedAt: string): number {
  return Date.parse(reportedAt) + BATTERY_STALE_MS;
}

@customElement("dashboard-devices-screen")
export class DevicesScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    tickListStyles,
    FirstListRead.styles,
    pageTitleStyles,
    titleRowStyles,
    holdNoticeStyles,
    devicePairingStyles,
    css`
      :host {
        display: block;
      }
      .waiting {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(pair-actions) {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }
      @media (min-width: 640px) {
        wt-data-table::part(pair-actions) {
          flex-wrap: nowrap;
        }
      }
      wt-data-table::part(asked-as),
      wt-data-table::part(asked-at),
      wt-data-table::part(being-paired),
      wt-data-table::part(battery-stale),
      wt-data-table::part(profile-retired),
      wt-data-table::part(returning-hint) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(asked-as),
      wt-data-table::part(asked-at),
      wt-data-table::part(battery-updated),
      wt-data-table::part(returning-hint) {
        display: block;
      }
      wt-data-table::part(battery-reading),
      wt-data-table::part(last-seen) {
        white-space: nowrap;
      }
      wt-data-table::part(waiting-name) {
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(visually-hidden) {
        ${visuallyHiddenStyles}
      }
      .pair-fields,
      .edit-fields,
      .edit-section {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-3);
      }
      .edit-section h3 {
        margin: var(--wt-space-3) 0 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      .edit-section > .hint {
        margin: 0;
      }
      .approved-profiles {
        min-inline-size: 0;
        max-width: var(--wt-form-max-width);
        margin: 0;
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      .approved-profiles legend {
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
      }
      .hint {
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }
      .choices {
        display: flex;
        justify-content: center;
        gap: var(--wt-space-4);
      }
      .choices wt-button {
        flex: 0 1 calc(var(--wt-space-5) * 5);
      }
      .choices wt-button::part(button) {
        min-height: calc(var(--wt-space-5) * 4);
        padding-inline: var(--wt-space-2);
        font-size: calc(var(--wt-font-size-xl) * 2);
        font-variant-numeric: tabular-nums;
      }
      .error {
        color: var(--wt-color-danger);
        margin-top: var(--wt-space-3);
      }
      .field-error {
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-danger);
      }
      .group-heading {
        display: block;
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
        margin-bottom: var(--wt-space-2);
      }
      .toggles {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        align-items: flex-start;
      }
      .nested {
        display: grid;
        gap: var(--wt-space-3);
        margin-inline-start: var(--wt-space-5);
        padding-inline-start: var(--wt-space-3);
        border-inline-start: 1px solid var(--wt-color-border);
      }
      .gone {
        margin: 0;
        padding-inline-start: var(--wt-space-5);
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
      if (this.#initialRead) this.#openLinkedDevice();
    },
  );

  @property({ attribute: false }) panels: readonly CardProviderPanel[] = CARD_PROVIDER_PANELS;
  /**
   * Whether the session holds `hardware.manage`. While false Edit draws no card reader and sends
   * none; turned back on, the reader shows from the next Edit. A reader read refused with
   * `authorization.not_permitted` also hides it, because the server may know of a change before
   * this flag does; any other failure of that read is shown at the bottom of Edit.
   */
  @property({ attribute: false }) canManageReaders = true;

  @state() private devices: DeviceRow[] = [];
  @state() private devicesRead = false;
  @state() private stations: Station[] | undefined;
  @state() private deviceProfiles: DeviceProfile[] = [];
  @state() private profilesRead = false;
  @state() private printers: Printer[] = [];
  @state() private pagePrinters: PagePrinterRow[] = [];
  /** The printer choices are drawn once both printer lists have answered. */
  @state() private printerListsRead: ReadonlySet<"printers" | "pages"> = new Set();
  @state() private pairing: PairingModeState | undefined;
  @state() private pendingJoins: JoinRequestRow[] = [];

  /** Replaced by a test, so a report's age is fixed. */
  @property({ attribute: false }) now = (): Date => new Date();
  /** Redraws when the next fresh battery report turns stale: the list is not re-read for that. */
  #staleTimer: ReturnType<typeof setTimeout> | undefined;

  /** Seen by a test, so it can check what the code encodes. */
  @property({ attribute: false }) qrFor = (text: string): Promise<string> =>
    qrPngDataUrl(text, 192);

  @state() private addingDevice = false;
  @state() private deviceAddress = "";
  @state() private qr = "";
  @state() private added: PairedDevice | null = null;
  @state() private hasJoined = false;
  /** The device whose open Pair dialog its own new ask replaced. */
  @state() private askedAgain: string | null = null;
  /** The Add dialog’s own refusal, so passive failures cannot replace it. */
  @state() private addError: string | null = null;
  @state() private holdStatus: PairingHoldStatus = "idle";
  @state() private armedDeny: JoinRequestRow | null = null;
  @state() private denying: JoinRequestRow | null = null;
  readonly #matchedAsks = new Map<string, { createdAt: string; number: string }>();
  /** Apart from `addError`, so nothing else the dialog does clears why the hold ended. */
  @state() private holdErrorKey: string | null = null;
  readonly #hold = new PairingHold(
    this,
    () => this.api,
    (status, code) => {
      this.holdStatus = status;
      if (status !== "held") this.#matchedAsks.clear();
      this.holdErrorKey = status === "failed" ? code : null;
    },
  );
  #addEpoch = 0;

  @state() private pairRequest: JoinRequestRow | null = null;
  @state() private pairStep: "number" | "settings" = "number";
  @state() private choices: string[] | null = null;
  @state() private checking = false;
  @state() private submitting = false;
  @state() private pairError: string | null = null;
  readonly #numberRead = new FirstListRead(
    this,
    () =>
      this.pairRequest !== null &&
      this.pairStep === "number" &&
      this.choices === null &&
      this.pairError === null,
  );
  @state() private pairName = "";
  @state() private chosenProfileId = "";
  readonly #pairFeedback = new FormFeedback(this);
  @state() private fieldRefusal: FieldRefusal = null;
  /** A finished request must ignore replacement snapshots while its dialog closes. */
  #pairSettled = false;
  /** A Pair save not yet answered; its claim stands only while the hold it was checked under does. */
  #pairSave: Promise<unknown> | undefined;
  #pairEpoch = 0;
  #joinVersion = 0;
  #pairLeave?: LeaveCoordinator;
  #pairScope?: DraftScope<Parameters<DashboardApi["acceptDeviceJoinRequest"]>[1]>;
  readonly #beforePairClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#pairLeave ||
    (await this.#pairLeave.request({
      scopes: this.#pairScope ? [this.#pairScope.id] : [],
      reason,
      proceed() {},
    })) === "proceeded";

  #pairPayload(): Parameters<DashboardApi["acceptDeviceJoinRequest"]>[1] {
    return this.#identityPayload({ name: this.pairName, profileId: this.chosenProfileId });
  }

  #registerPairDraft(): void {
    this.#pairScope?.dispose();
    this.#pairLeave = leaveCoordinatorFor(this);
    this.#pairScope = this.#pairLeave?.register({
      id: {},
      current: () => this.#pairPayload(),
      snapshot: (value) => structuredClone(value),
      equal: (a, b) => a.name === b.name && a.profileId === b.profileId,
      restore: () => {},
    });
  }
  @state() private errorKey: string | null = null;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  readonly #listRefusals = new ListRefusalActions(this, '[data-test="devices-table"]', () => {
    if (this.#listRefusal) this.#showError(null);
  });

  get #listRefusal(): string | null {
    return this.#readErrorShown || this.errorKey !== "device.not_found" ? null : this.errorKey;
  }

  @state() private editing: DeviceRow | null = null;
  @state() private profileFilterId: string | null = null;
  #appliedProfileFilter: string | null = null;

  #initialRead = false;
  #linkedDevice: string | null = null;
  #addressDevice: string | null = null;
  #requestedEdit?: { device: DeviceRow; opener?: HTMLElement };
  #editOpener?: HTMLElement;
  readonly #url = new UrlStateController(this, () => this.#restoreDeviceAddress(), dashboardPath);
  readonly #deviceHistory = new DialogEntryHistory(this.#url, "device");

  #restoreDeviceAddress(): void {
    if (this.#url.read("dashboard") !== "devices") return;
    this.profileFilterId = this.#url.read("devices-profile");
    const id = this.#url.read("device");
    if (id === this.#addressDevice) return;
    const previous = this.#addressDevice;
    this.#linkedDevice = this.#addressDevice = id;
    const requested = this.#requestedEdit;
    if (requested && requested.device.id === id) {
      this.#linkedDevice = null;
      this.#openEdit(requested.device, requested.opener);
    } else if (id === null) {
      if (previous !== null) this.#endEdit(false);
    } else if (this.#initialRead && !this.#readErrorShown) this.#openLinkedDevice();
  }

  #clearDeviceAddress(): void {
    const id = this.#addressDevice;
    this.#linkedDevice = this.#addressDevice = null;
    if (id !== null) this.#deviceHistory.close(id);
  }

  async #editFromList(device: DeviceRow, opener?: HTMLElement): Promise<void> {
    if (this.#url.read("dashboard") !== "devices" || this.#addressDevice === device.id) {
      this.#linkedDevice = null;
      this.#openEdit(device, opener);
      return;
    }
    const requested = { device, opener };
    this.#requestedEdit = requested;
    await this.#deviceHistory.push(device.id);
    if (this.#requestedEdit === requested) {
      this.#restoreDeviceAddress();
      this.#requestedEdit = undefined;
    }
  }

  #openLinkedDevice(): void {
    const id = this.#linkedDevice;
    this.#linkedDevice = null;
    if (id === null) return;
    const device = this.devices.find((device) => device.id === id);
    if (device) this.#openEdit(device);
    else {
      this.#showError("devices.linked_device_missing");
      this.#clearDeviceAddress();
    }
  }

  #deleteCopy: { locale: string; name: string; copy: DeleteDialogCopy } | null = null;
  readonly #deleteDialog = new HardwareDeleteDialog(this, () => this.api, {
    notFound: ["device.not_found"],
    send: (id) => this.api.deleteDevice(id),
    onGone: (id, source) => {
      this.#deviceGone(id, true);
      if (source === "send") return this.#rewatchDevices();
    },
    onDeleted: (id) => {
      const add = this.renderRoot.querySelector<HTMLElement>(
        ".heading [data-test=open-add-device]",
      );
      this.#deviceGone(id, false, add);
      return this.#rewatchDevices();
    },
  });
  @state() private editForm: EditForm = {
    name: "",
    profileId: "",
    receiptPrinterId: "",
    paymentSlipPrinterId: "",
    cashDrawerPrinterId: "",
    invoicePrinterId: "",
    madeHere: [],
    approved: [],
  };
  /** The open device's stored invoice choice, which its row carries only in `equipment`. */
  #editInvoiceId: string | null = null;
  readonly #editFeedback = new FormFeedback(this);
  @state() private editRefusal: FieldRefusal = null;
  @state() private editError: string | null = null;
  @state() private editSaving = false;
  /** "hidden" when the person may not manage card readers. */
  @state() private readerState: "loading" | "ready" | "hidden" | "failed" = "loading";
  @state() private readers: ReaderRow[] = [];
  @state() private readerReadError: string | null = null;
  @state() private chosenReaderId = "";
  /** Who holds each reader and where a payment is in progress, read with the Edit dialog's readers. */
  @state() private readerHolders = new Map<string, ReaderHolderRow>();
  /** Each profile's card readers, read as the Edit dialog needs them. */
  @state() private profileReaders = new Map<string, ProfileReaderList>();
  #storedReader: { id: string | null; profileId: string | null } = { id: null, profileId: null };
  /** Set when the profile changes before the reader has loaded, so the late load keeps Use default. */
  #profileChangedWhileReaderLoads = false;
  #editEpoch = 0;
  /** Counts Saves, so a deleted reader's re-read answering after a later Save does not replace
   * what that Save stored. */
  #saveTurn = 0;
  #editLeave?: LeaveCoordinator;
  #editScope?: DraftScope<Parameters<DashboardApi["updateDevice"]>[1]>;
  #readerScope?: DraftScope<string>;
  readonly #beforeEditClose = async (reason: LeaveReason): Promise<boolean> => {
    const scopes = [this.#editScope, this.#readerScope].flatMap((scope) =>
      scope ? [scope.id] : [],
    );
    return (
      !this.#editLeave ||
      (await this.#editLeave.request({ scopes, reason, proceed() {} })) === "proceeded"
    );
  };

  #editPayload() {
    const form = this.editForm;
    return {
      ...this.#identityPayload(form),
      ...(this.#sharedDisplay(form.profileId)
        ? {}
        : {
            receiptPrinterId: form.receiptPrinterId === "" ? null : form.receiptPrinterId,
            paymentSlipPrinterId:
              form.paymentSlipPrinterId === "" ? null : form.paymentSlipPrinterId,
            // Absent leaves the stored drawer and invoice choices alone, so only a changed one is sent.
            ...(form.cashDrawerPrinterId === (this.editing!.cashDrawerPrinterId ?? "")
              ? {}
              : {
                  cashDrawerPrinterId:
                    form.cashDrawerPrinterId === "" ? null : form.cashDrawerPrinterId,
                }),
            ...(form.invoicePrinterId === (this.#editInvoiceId ?? "")
              ? {}
              : { invoicePrinterId: form.invoicePrinterId === "" ? null : form.invoicePrinterId }),
            ...(this.stations === undefined
              ? {}
              : { madeHereStationIds: this.#madeHereToSend(this.stations) }),
          }),
      ...this.#approvalsToSend(this.editing!),
    };
  }

  #editSnapshot() {
    const drawer = this.editForm.cashDrawerPrinterId;
    const invoice = this.editForm.invoicePrinterId;
    return {
      ...this.#editPayload(),
      cashDrawerPrinterId: drawer === "" ? null : drawer,
      invoicePrinterId: invoice === "" ? null : invoice,
      approvedProfileIds: this.#approvedOf(this.editForm.approved),
      // Station reads can change what Save may send without changing the person's draft.
      madeHereStationIds: this.#sharedDisplay(this.editForm.profileId)
        ? undefined
        : this.editForm.madeHere,
    };
  }

  #registerEditDraft(): void {
    const { coordinator, scope } = draftScopeFor(this, {
      id: {},
      current: () => this.#editSnapshot(),
      snapshot: (value) => structuredClone(value),
      equal: (a, b) =>
        a.name === b.name &&
        a.profileId === b.profileId &&
        a.receiptPrinterId === b.receiptPrinterId &&
        a.paymentSlipPrinterId === b.paymentSlipPrinterId &&
        a.cashDrawerPrinterId === b.cashDrawerPrinterId &&
        a.invoicePrinterId === b.invoicePrinterId &&
        (a.approvedProfileIds ?? []).length === (b.approvedProfileIds ?? []).length &&
        (a.approvedProfileIds ?? []).every((id) => b.approvedProfileIds?.includes(id)) &&
        this.#sameMadeHere(a.madeHereStationIds, b.madeHereStationIds),
      restore: () => {},
    });
    this.#editLeave = coordinator;
    this.#editScope = scope;
  }

  /** One Save covers the device and, once it has loaded, its card reader. */
  #editSaveState() {
    return saveActionState({
      isDirty: () => Boolean(this.#editScope?.isDirty() || this.#readerScope?.isDirty()),
    });
  }

  #disposeReaderDraft(): void {
    this.#readerScope?.dispose();
    this.#readerScope = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Merge each panel's strings so its `displayNameKey` resolves; this screen never mounts a panel.
    for (const panel of this.panels) registerCatalogue(panel.strings);
    void this.#load();
  }

  async #load(): Promise<void> {
    this.#showError(null);
    await Promise.allSettled([
      this.#watchDevices(),
      this.#queries.watch("listStations", [], (value) => {
        this.stations = value;
      }),
      this.#queries.watch("listDeviceProfiles", [], (value) => {
        this.deviceProfiles = value;
        this.profilesRead = true;
      }),
      this.#queries.watch("listPrinters", [], (value) => {
        this.printers = value;
        this.printerListsRead = new Set([...this.printerListsRead, "printers"]);
      }),
      this.#queries.watch("listPagePrinters", [], (value) => {
        this.pagePrinters = value;
        this.printerListsRead = new Set([...this.printerListsRead, "pages"]);
      }),
      this.#queries.watch("pairingMode", [], (value) => {
        this.pairing = value;
      }),
      this.#queries.watch("joinRequests", ["device"], (value) => {
        this.#applyJoins(value);
      }),
    ]);
    this.#initialRead = true;
    if (!this.#readErrorShown) this.#openLinkedDevice();
  }

  #watchDevices(): Promise<void> {
    return this.#queries.watch("listDevices", [], (value) => {
      const listed = new Set(value.map(({ id }) => id));
      const gone = this.devices.filter(({ id }) => !listed.has(id));
      this.devices = value;
      this.devicesRead = true;
      for (const { id } of gone) this.#deviceGone(id, true);
    });
  }

  #showError(code: string | null, fromRead = false): void {
    this.errorKey = code;
    this.#readErrorShown = fromRead;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) this.#showError(codeOf(error), true);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("canManageReaders") && !this.canManageReaders) {
      this.#disposeReaderDraft();
      this.readerState = "hidden";
      this.readerReadError = null;
      this.editRefusal = clearedRefusal(this.editRefusal, "reader");
    }
  }

  override updated(): void {
    clearTimeout(this.#staleTimer);
    this.#staleTimer = undefined;
    if (!this.isConnected) return;
    if (this.#appliedProfileFilter !== this.profileFilterId) void this.#applyProfileFilter();
    const now = this.now().getTime();
    const next = Math.min(
      ...this.devices
        .map(({ batteryLevel: level, batteryReportedAt: at }) =>
          level === null || at === null ? Infinity : batteryStaleAfter(at),
        )
        .filter((at) => at >= now),
    );
    // Stale is strictly older than the limit, so the first stale moment is a millisecond past it.
    if (next !== Infinity)
      this.#staleTimer = setTimeout(
        () => this.requestUpdate(),
        Math.min(next - now + 1, LONGEST_TIMER_MS),
      );
  }

  override disconnectedCallback(): void {
    clearTimeout(this.#staleTimer);
    this.#staleTimer = undefined;
    this.#deleteDialog.close();
    this.#endAdding();
    this.#endEdit(false);
    this.#linkedDevice = this.#addressDevice = null;
    this.#requestedEdit = undefined;
    this.renderRoot.querySelector("wt-data-table")?.restoreFilter("profile");
    this.#appliedProfileFilter = this.profileFilterId = null;
    this.profilesRead = false;
    super.disconnectedCallback();
  }

  async #applyProfileFilter(): Promise<void> {
    const table = this.renderRoot.querySelector("wt-data-table");
    if (!table) return;
    await table.updateComplete;
    const id = this.profileFilterId;
    if (!this.isConnected || id === this.#appliedProfileFilter) return;
    this.#appliedProfileFilter = id;
    if (id === null) table.restoreFilter("profile");
    else table.chooseFilter("profile", [id], { remember: false });
    this.requestUpdate();
  }

  async #openAddDevice(more = false): Promise<void> {
    if (this.addingDevice && !more) return;
    const epoch = ++this.#addEpoch;
    this.addingDevice = true;
    this.hasJoined = more;
    this.added = null;
    this.askedAgain = null;
    this.addError = null;
    this.armedDeny = this.denying = null;
    this.qr = "";
    this.deviceAddress = "";
    void this.#hold.start();
    try {
      const { deviceAddress } = await this.api.pairingMode();
      if (epoch !== this.#addEpoch) return;
      this.deviceAddress = deviceAddress;
      const qr = await this.qrFor(deviceAddress);
      if (epoch === this.#addEpoch) this.qr = qr;
      if (more) {
        const version = this.#joinVersion;
        const requests = await this.api.joinRequests("device");
        // A live snapshot or successful pairing supersedes this reopening read.
        if (epoch === this.#addEpoch && version === this.#joinVersion) this.#applyJoins(requests);
      }
    } catch (error) {
      // A read's failure never replaces an action's message.
      if (epoch === this.#addEpoch && this.addError === null) this.addError = codeOf(error);
    }
  }

  /** Every way the Add dialog ends: Close, Escape, or the screen going away. */
  #endAdding(): void {
    if (!this.addingDevice) return;
    this.#addEpoch++;
    this.addingDevice = false;
    const save = this.#pairSave;
    this.#pairSave = undefined;
    this.#closePair();
    this.armedDeny = this.denying = null;
    this.#hold.stop(save);
    this.added = null;
    this.askedAgain = null;
    this.addError = null;
  }

  #pairCloseBlocked(): boolean {
    const ask = this.pairRequest;
    return this.submitting || this.checking || (ask !== null && sameAsk(this.denying, ask));
  }

  async #finishPair(epoch: number, reason: "saved" | "security"): Promise<void> {
    if (epoch !== this.#pairEpoch) return;
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=pair-modal]");
    modal?.closeAfter(reason);
    if (modal) await modal.updateComplete;
    if (epoch === this.#pairEpoch) this.#closePair();
  }

  #closePair(): void {
    if (this.pairRequest === null) return;
    this.#pairEpoch++;
    this.#pairScope?.dispose();
    this.#pairScope = undefined;
    this.#pairLeave = undefined;
    this.pairRequest = null;
    this.armedDeny = null;
    this.checking = false;
    this.submitting = false;
  }

  #removeAsk(ask: JoinRequestRow): void {
    if (this.#matchedAsks.get(ask.id)?.createdAt === ask.createdAt)
      this.#matchedAsks.delete(ask.id);
    this.#joinVersion++;
    this.pendingJoins = this.pendingJoins.filter((row) => !sameAsk(row, ask));
  }

  async #deny(request: JoinRequestRow, fromNumber: boolean): Promise<void> {
    if (this.denying !== null || this.checking) return;
    if (!sameAsk(this.armedDeny, request)) {
      this.armedDeny = request;
      return;
    }
    const addEpoch = this.#addEpoch;
    const pairEpoch = this.#pairEpoch;
    this.armedDeny = null;
    this.denying = request;
    if (fromNumber) this.pairError = null;
    else this.addError = null;

    try {
      await this.api.denyJoinRequest(request.id, { createdAt: request.createdAt });
    } catch (error) {
      const code = codeOf(error);
      if (code !== "join_request.not_found") {
        if (fromNumber && pairEpoch === this.#pairEpoch) this.pairError = code;
        if (!fromNumber && addEpoch === this.#addEpoch) this.addError = code;
        return;
      }
    } finally {
      if (this.denying === request) this.denying = null;
    }

    if (addEpoch !== this.#addEpoch) return;
    this.#removeAsk(request);
    if (fromNumber && pairEpoch === this.#pairEpoch) {
      await this.#finishPair(pairEpoch, "security");
      if (addEpoch === this.#addEpoch && this.pairRequest === null)
        this.renderRoot.querySelector<HTMLElement>("[data-test=add-device-close]")?.focus();
    }
  }

  #applyJoins(rows: JoinRequestRow[]): void {
    this.#joinVersion++;
    this.pendingJoins = rows;
    for (const [id, { createdAt }] of this.#matchedAsks)
      if (!rows.some((row) => row.id === id && row.createdAt === createdAt))
        this.#matchedAsks.delete(id);
    const armed = this.armedDeny;
    if (armed && !rows.some((row) => sameAsk(row, armed))) this.armedDeny = null;
    this.#closeReplacedPair(rows);
  }

  /**
   * A returning device's new ask keeps its id and replaces the request the open dialog was made for,
   * numbers and claim included. A request that only left the list keeps the dialog open so the
   * person can see the refusal if they try to finish it.
   */
  #closeReplacedPair(rows: readonly JoinRequestRow[]): void {
    const open = this.pairRequest;
    if (open === null || this.#pairSettled) return;
    const now = rows.find((row) => row.id === open.id);
    if (now === undefined || now.createdAt === open.createdAt) return;
    this.#pairSettled = true;
    const epoch = this.#pairEpoch;
    const addEpoch = this.#addEpoch;
    void this.#finishPair(epoch, "security").then(() => {
      if (this.addingDevice && addEpoch === this.#addEpoch) this.askedAgain = waitingName(now);
    });
  }

  async #openPair(request: JoinRequestRow): Promise<void> {
    this.#closePair();
    this.armedDeny = null;
    const epoch = ++this.#pairEpoch;
    const addEpoch = this.#addEpoch;
    await this.updateComplete;
    if (
      !this.isConnected ||
      !this.addingDevice ||
      addEpoch !== this.#addEpoch ||
      epoch !== this.#pairEpoch
    )
      return;
    this.#pairSettled = false;
    this.pairRequest = request;
    this.addError = null;
    this.added = null;
    this.askedAgain = null;
    this.pairError = null;
    this.choices = null;
    if (
      request.pairingBy?.mine ||
      this.#matchedAsks.get(request.id)?.createdAt === request.createdAt
    ) {
      this.#toSettings(request);
      return;
    }
    this.pairStep = "number";
    try {
      const { choices } = await this.api.joinChallenge(request.id);
      if (epoch === this.#pairEpoch) this.choices = choices;
    } catch (error) {
      if (epoch === this.#pairEpoch) this.pairError = codeOf(error);
    }
  }

  /** A returning device starts from its own row; a profile since gone starts empty, and so does a
   * kitchen screen entry its profile no longer offers. */
  #toSettings(request: JoinRequestRow): void {
    const back = request.returning ?? null;
    const profileId =
      back !== null &&
      !back.profileRetired &&
      this.deviceProfiles.some((p) => p.id === back.profileId)
        ? back.profileId
        : "";
    this.pairStep = "settings";
    this.pairName = waitingName(request);
    this.chosenProfileId = profileId;
    this.#pairFeedback.reset();
    this.fieldRefusal = null;
    this.pairError = null;
    this.#registerPairDraft();
  }

  /** A wrong number is terminal: the server deleted the request before answering. */
  async #checkNumber(choice: string): Promise<void> {
    const request = this.pairRequest;
    if (request === null || this.checking || sameAsk(this.denying, request)) return;
    this.armedDeny = null;
    const holdId = this.#hold.holdId;
    if (holdId === null) {
      this.pairError = "device.pairing_hold_lapsed";
      return;
    }
    const epoch = this.#pairEpoch;
    this.checking = true;
    this.pairError = null;
    try {
      await this.api.checkDeviceJoinNumber(request.id, {
        choice,
        holdId,
        createdAt: request.createdAt,
      });
      if (epoch !== this.#pairEpoch) return;
      this.checking = false;
      if (this.#hold.holdId === holdId)
        this.#matchedAsks.set(request.id, { createdAt: request.createdAt, number: choice });
      this.#toSettings(request);
      await this.updateComplete;
      if (this.isConnected && epoch === this.#pairEpoch)
        this.renderRoot.querySelector<HTMLElement>("[data-test=pair-name]")?.focus();
    } catch (error) {
      if (epoch !== this.#pairEpoch) return;
      this.checking = false;
      const code = codeOf(error);
      if (code !== "device.join_mismatch") {
        this.pairError = code;
        return;
      }
      this.#pairSettled = true;
      this.#removeAsk(request);
      await this.#finishPair(epoch, "security");
      this.addError = code;
    }
  }

  /** The checks Pair and Edit share, which hold the action disabled once a submission was tried. */
  #identityErrors(
    attempted: boolean,
    values: { name: string; profileId: string },
    missingProfile = t("devices.join_pick_profile"),
  ): IdentityErrors {
    return {
      name: attempted && values.name.trim() === "" ? t("form.name_required") : "",
      profile: attempted && values.profileId === "" ? missingProfile : "",
    };
  }

  /** The name and profile Pair and Edit both send. */
  #identityPayload(values: { name: string; profileId: string }): {
    name: string;
    profileId: string;
  } {
    return { name: values.name.trim(), profileId: values.profileId };
  }

  #ownErrors(): IdentityErrors {
    return this.#identityErrors(
      this.#pairFeedback.attempted,
      {
        name: this.pairName,
        profileId: this.deviceProfiles.some(({ id }) => id === this.chosenProfileId)
          ? this.chosenProfileId
          : "",
      },
      t("devices.join_profile_required"),
    );
  }

  #pairErrors(): IdentityErrors {
    return withRefusal(this.#ownErrors(), this.fieldRefusal);
  }

  async #submitPair(): Promise<void> {
    const request = this.pairRequest;
    if (request === null || this.submitting || this.#pairSettled) return;
    this.#pairFeedback.press();
    if (Object.values(this.#ownErrors()).some((error) => error !== "")) {
      const modal = this.renderRoot.querySelector("[data-test=pair-modal]");
      if (modal) void this.#pairFeedback.focus(modal);
      return;
    }
    const submitted = this.#pairPayload();
    const scope = this.#pairScope;
    const epoch = this.#pairEpoch;
    this.submitting = true;
    this.pairError = null;
    this.fieldRefusal = null;
    let result: PairedDevice;
    const save = (async () => this.api.acceptDeviceJoinRequest(request.id, submitted))();
    this.#pairSave = save;
    try {
      result = await save;
    } catch (error) {
      if (epoch !== this.#pairEpoch) return;
      this.submitting = false;
      const field = refusedField(error, ["name", "profile"]);
      if (field === null) this.pairError = codeOf(error);
      else this.fieldRefusal = { field, code: codeOf(error) };
      return;
    } finally {
      if (this.#pairSave === save) this.#pairSave = undefined;
    }
    this.api.liveData?.invalidate([{ type: "devices" }]);
    if (epoch !== this.#pairEpoch) return;
    scope?.commit(submitted);
    this.submitting = false;
    this.#pairSettled = true;
    this.#removeAsk(request);
    this.hasJoined = true;
    this.#addEpoch++;
    this.#hold.stop();
    this.added = result;
    if (!scope?.isDirty()) await this.#finishPair(epoch, "saved");
  }

  #panelFor(providerId: string): CardProviderPanel | undefined {
    return this.panels.find((p) => p.providerId === providerId);
  }

  #providerName(providerId: string): string {
    const key = this.#panelFor(providerId)?.displayNameKey;
    return key ? tRaw(key) : providerId;
  }

  #readerLabel(reader: ReaderRow): string {
    return `${reader.name} (${this.#providerName(reader.provider)})`;
  }

  #profileName(deviceProfileId: string | null): string {
    return this.deviceProfiles.find((p) => p.id === deviceProfileId)?.name ?? "";
  }

  #lastSeen(iso: string | null): string {
    if (iso === null) return t("devices.last_seen_never");
    return formatRecentMinute(iso);
  }

  #battery(device: DeviceRow): TemplateResult {
    const id = device.id;
    if (device.batteryLevel === null)
      return html`<span part="battery-reading" data-test=${`device-battery-${id}`}
        ><span aria-hidden="true">—</span
        ><span part="visually-hidden">${t("devices.battery_not_reported")}</span></span
      >`;
    const at = device.batteryReportedAt;
    const stale = at !== null && this.now().getTime() > batteryStaleAfter(at);
    return html`<span data-test=${`device-battery-${id}`} part=${stale ? "battery-stale" : nothing}
      ><span part="battery-reading"
        ><span data-test=${`device-battery-level-${id}`}>${device.batteryLevel}%</span>${
          device.batteryCharging
            ? html` <span aria-hidden="true" data-test=${`device-battery-mark-${id}`}
                  >${CHARGING_MARK}</span
                ><span part="visually-hidden" data-test=${`device-battery-charging-${id}`}>
                  ${t("devices.battery_charging")}</span
                >`
            : nothing
        }</span
      >${
        stale
          ? html` <span part="battery-updated"
              >${relativeTime(t("devices.battery_updated"), at, {
                now: this.now,
                timeZone: this.pairing?.timeZone ?? "",
              })}</span
            >`
          : nothing
      }</span
    >`;
  }

  // ── The Edit dialog ──────────────────────────────────────────────────────────────────────────────

  #openEdit(device: DeviceRow, opener?: HTMLElement): void {
    this.#endEdit(false);
    this.#editOpener = opener ?? this.renderRoot.querySelector<HTMLElement>("h1") ?? undefined;
    const epoch = ++this.#editEpoch;
    this.editing = device;
    const profileId = device.deviceProfileId ?? "";
    this.#editInvoiceId =
      device.equipment.find((entry) => entry.role === "invoice")?.chosenId ?? null;
    this.editForm = {
      name: device.label,
      profileId,
      receiptPrinterId: device.receiptPrinterId ?? "",
      paymentSlipPrinterId: device.paymentSlipPrinterId ?? "",
      cashDrawerPrinterId: device.cashDrawerPrinterId ?? "",
      invoicePrinterId: this.#editInvoiceId ?? "",
      madeHere: device.madeHereStationIds,
      approved: device.approvedProfileIds,
    };
    this.#editFeedback.reset();
    this.editRefusal = null;
    this.editError = null;
    this.editSaving = false;
    this.readerState = this.canManageReaders ? "loading" : "hidden";
    this.readers = [];
    this.readerReadError = null;
    this.chosenReaderId = "";
    this.#storedReader = { id: null, profileId: null };
    this.#profileChangedWhileReaderLoads = false;
    this.readerHolders = new Map();
    this.profileReaders = new Map();
    this.#registerEditDraft();
    if (this.canManageReaders) void this.#loadReader(device, epoch);
  }

  async #loadReader(device: DeviceRow, epoch: number): Promise<void> {
    const profileId = device.deviceProfileId;
    try {
      const [{ readerId }, readers, holders, list] = await Promise.all([
        this.api.getDeviceReader(device.id),
        this.api.listReaders(),
        this.api.listReaderHolders(),
        profileId === null ? null : this.api.getProfileReaders(profileId),
      ]);
      if (epoch !== this.#editEpoch || this.readerState !== "loading") return;
      this.readers = readers;
      this.readerHolders = new Map(holders.map((row) => [row.readerId, row]));
      if (profileId !== null && list !== null) this.profileReaders = new Map([[profileId, list]]);
      this.#storedReader = { id: readerId, profileId };
      this.chosenReaderId = readerId ?? "";
      this.readerState = "ready";
      this.#readerScope = draftScopeFor(this, {
        id: {},
        current: () => this.chosenReaderId,
        snapshot: (value: string) => value,
        equal: (a, b) => a === b,
        restore: () => {},
      }).scope;
      if (this.#profileChangedWhileReaderLoads) {
        this.chosenReaderId = "";
        this.#readerScope?.changed();
        const chosen = this.editForm.profileId;
        if (!this.profileReaders.has(chosen)) void this.#loadProfileReaders(chosen, epoch);
      }
    } catch (error) {
      if (epoch !== this.#editEpoch || this.readerState !== "loading") return;
      const code = codeOf(error);
      if (code === "authorization.not_permitted") this.readerState = "hidden";
      else {
        this.readerState = "failed";
        this.readerReadError = code;
      }
    }
  }

  /** After a reader deleted elsewhere is refused, so it drops out of the list; a choice no longer
   * offered goes back to what the device holds. */
  async #rereadReaders(deviceId: string, epoch: number, turn: number): Promise<void> {
    const profileId = this.editForm.profileId;
    try {
      const [{ readerId }, readers, holders, list] = await Promise.all([
        this.api.getDeviceReader(deviceId),
        this.api.listReaders(),
        this.api.listReaderHolders(),
        this.api.getProfileReaders(profileId),
      ]);
      if (epoch !== this.#editEpoch || turn !== this.#saveTurn) return;
      this.readers = readers;
      this.readerHolders = new Map(holders.map((row) => [row.readerId, row]));
      this.profileReaders = new Map([...this.profileReaders, [profileId, list]]);
      this.#storedReader = { id: readerId, profileId };
      this.#readerScope?.commit(readerId ?? "");
      if (!this.#readerOptions().some((option) => option.value === this.chosenReaderId)) {
        this.chosenReaderId = readerId ?? "";
        this.#readerScope?.changed();
      }
    } catch (error) {
      if (epoch !== this.#editEpoch || turn !== this.#saveTurn) return;
      this.readerReadError = codeOf(error);
    }
  }

  #endEdit(clearAddress = true): void {
    if (this.editing === null) return;
    const opener = this.#editOpener;
    this.#editOpener = undefined;
    this.#editEpoch++;
    this.#editScope?.dispose();
    this.#editScope = undefined;
    this.#disposeReaderDraft();
    this.#editLeave = undefined;
    this.editing = null;
    this.editSaving = false;
    if (clearAddress) this.#clearDeviceAddress();
    void this.updateComplete.then(() => {
      if (this.isConnected && this.editing === null)
        (opener?.isConnected ? opener : this.renderRoot.querySelector<HTMLElement>("h1"))?.focus();
    });
  }

  #editOwnErrors(): IdentityErrors {
    return this.#identityErrors(this.#editFeedback.attempted, this.editForm);
  }

  #editErrors(): Record<EditField, string> {
    return withRefusal(
      {
        ...this.#editOwnErrors(),
        receipt: "",
        slip: "",
        drawer: "",
        invoice: "",
        reader: "",
        approved: "",
      },
      this.editRefusal,
    );
  }

  #setEdit(patch: Partial<EditForm>, ...fields: EditField[]): void {
    this.editForm = { ...this.editForm, ...patch };
    this.editRefusal = clearedRefusal(this.editRefusal, ...fields);
    this.#editScope?.changed();
  }

  /** A new profile's lists decide what the device may use, so every choice goes to Use default. */
  #onEditProfile(profileId: string): void {
    this.#setEdit(
      {
        profileId,
        receiptPrinterId: "",
        paymentSlipPrinterId: "",
        cashDrawerPrinterId: "",
        invoicePrinterId: "",
      },
      "profile",
      "receipt",
      "slip",
      "drawer",
      "invoice",
      "reader",
      "approved",
    );
    this.chosenReaderId = "";
    this.#readerScope?.changed();
    if (this.readerState === "loading") this.#profileChangedWhileReaderLoads = true;
    if (this.readerState === "ready" && !this.profileReaders.has(profileId))
      void this.#loadProfileReaders(profileId, this.#editEpoch);
  }

  async #loadProfileReaders(profileId: string, epoch: number): Promise<void> {
    try {
      const list = await this.api.getProfileReaders(profileId);
      if (epoch !== this.#editEpoch) return;
      this.profileReaders = new Map([...this.profileReaders, [profileId, list]]);
    } catch (error) {
      if (epoch !== this.#editEpoch) return;
      this.readerReadError = codeOf(error);
    }
  }

  /** The other live profiles of the chosen profile's form factor: the only ones the server approves. */
  #approvalChoices(): DeviceProfile[] {
    const chosen = this.deviceProfiles.find((p) => p.id === this.editForm.profileId);
    if (chosen === undefined) return [];
    return this.deviceProfiles.filter(
      (p) => p.formFactor === chosen.formFactor && p.id !== chosen.id,
    );
  }

  #approvedOf(ids: readonly string[]): string[] {
    return this.#approvalChoices()
      .filter((p) => ids.includes(p.id))
      .map((p) => p.id);
  }

  /**
   * Sent only when the ticked profiles differ from what the server keeps without them: the stored
   * approvals, the device's current profile among them, so an edit that leaves them alone says
   * nothing.
   */
  #approvalsToSend(device: DeviceRow): { approvedProfileIds?: string[] } {
    const ticked = this.#approvedOf(this.editForm.approved);
    const kept = this.#approvedOf(device.approvedProfileIds);
    const same = ticked.length === kept.length && ticked.every((id) => kept.includes(id));
    return same ? {} : { approvedProfileIds: ticked };
  }

  /** Another device holding a portable printer; a cash drawer or an invoice printer is never held. */
  #printerHolder(printer: RolePrinter, drawer: boolean): string | null {
    const holder = printer.holder;
    if (drawer || !printer.portable || holder === null || holder.deviceId === this.editing?.id)
      return null;
    return holder.deviceName;
  }

  /** The printers a role may name: an invoice may name an A4 printer too, marked. */
  #rolePrinters(role: (typeof PRINTER_ROLES)[number]): RolePrinter[] {
    if (role.field !== "invoice") return this.printers;
    return [
      ...this.printers,
      ...a4Choices(this.pagePrinters).map((choice) => ({
        ...choice,
        portable: false,
        holder: null,
      })),
    ];
  }

  /** The choice the open device has stored for the role. */
  #storedChoice(device: DeviceRow, role: (typeof PRINTER_ROLES)[number]): string | null {
    return role.field === "invoice" ? this.#editInvoiceId : device[role.form];
  }

  #printerChoiceLabel(printer: RolePrinter, drawer: boolean): string {
    const holder = this.#printerHolder(printer, drawer);
    return holder === null
      ? printerLabel(printer)
      : `${printerLabel(printer)} (${fill("equipment.carried_by", { device: holder })})`;
  }

  /** Keep a stored printer visible on its profile so a switched-off or unlisted choice can be seen. */
  #printerOptions(
    role: (typeof PRINTER_ROLES)[number],
    profile: DeviceProfile | undefined,
    held: string | null,
  ): ComboboxOption[] {
    const ids = profile?.[role.list] ?? [];
    const drawer = role.field === "drawer" || role.field === "invoice";
    const keep = this.editForm.profileId === this.editing?.deviceProfileId ? held : null;
    const pool = this.#rolePrinters(role);
    const listed = ids.flatMap((id) => {
      const printer = pool.find((p) => p.id === id);
      return printer !== undefined && (printer.active || printer.id === keep) ? [printer] : [];
    });
    const unlisted =
      keep === null || ids.includes(keep) ? undefined : pool.find((p) => p.id === keep);
    const fallback = pool.find((p) => p.id === profile?.[role.defaultKey]);
    const resolved =
      fallback === undefined || this.#printerHolder(fallback, drawer) !== null
        ? null
        : printerLabel(fallback);
    const inheritance =
      profile !== undefined || this.editForm.profileId === ""
        ? [inheritEquipment(resolved ?? noneFor(role.role))]
        : [];
    return [
      ...inheritance,
      ...listed.map((p) => ({ value: p.id, label: this.#printerChoiceLabel(p, drawer) })),
      ...(unlisted === undefined
        ? []
        : [
            {
              value: unlisted.id,
              fixed: true,
              label: `${printerLabel(unlisted)} (${t("devices.printer_not_on_profile_mark")})`,
            },
          ]),
    ];
  }

  #madeHereToSend(stations: readonly Station[]): string[] {
    return stations
      .filter((station) => station.active && this.editForm.madeHere.includes(station.id))
      .map((station) => station.id);
  }

  #sameMadeHere(saved: string[] | undefined, draft: string[] | undefined): boolean {
    if (saved === undefined || draft === undefined) return saved === draft;
    return (
      this.stations?.every(
        ({ id, active }) => !active || saved.includes(id) === draft.includes(id),
      ) ??
      (saved.length === draft.length && saved.every((id) => draft.includes(id)))
    );
  }

  /** Another device's hold on a reader, or its payment in progress there, as a mark on its name. */
  #readerChoiceLabel(reader: ReaderRow): string {
    const row = this.readerHolders.get(reader.id);
    const own = this.editing?.id;
    if (row?.paymentInProgressDeviceIds.some((id) => id !== own))
      return `${this.#readerLabel(reader)} (${t("equipment.busy")})`;
    if (row?.holder && row.holder.deviceId !== own)
      return `${this.#readerLabel(reader)} (${fill("equipment.carried_by", { device: row.holder.deviceName })})`;
    return this.#readerLabel(reader);
  }

  #readerOptions(): ComboboxOption[] {
    const list = this.profileReaders.get(this.editForm.profileId);
    if (this.readerState !== "ready" || list === undefined) return [];
    const listed = list.readerIds.flatMap((id) => {
      const reader = this.readers.find((r) => r.id === id && r.active);
      return reader === undefined ? [] : [reader];
    });
    const kept =
      this.editForm.profileId === this.editing?.deviceProfileId &&
      this.editForm.profileId === this.#storedReader.profileId
        ? this.readers.find((r) => r.id === this.#storedReader.id && !r.active)
        : undefined;
    const fallback = this.readers.find((r) => r.id === list.defaultReaderId && r.active);
    const holder = fallback && this.readerHolders.get(fallback.id)?.holder;
    const resolved =
      fallback === undefined || (holder && holder.deviceId !== this.editing?.id)
        ? null
        : this.#readerLabel(fallback);
    return [
      inheritEquipment(resolved ?? t("equipment.none")),
      ...listed.map((reader) => ({ value: reader.id, label: this.#readerChoiceLabel(reader) })),
      ...(kept === undefined
        ? []
        : [{ value: kept.id, label: this.#readerChoiceLabel(kept), fixed: true }]),
    ];
  }

  async #submitEdit(): Promise<void> {
    const device = this.editing;
    if (device === null || this.editSaving || this.#editSaveState().unchanged) return;
    this.#editFeedback.press();
    if (Object.values(this.#editOwnErrors()).some((error) => error !== "")) {
      const modal = this.renderRoot.querySelector("[data-test=edit-device-modal]");
      if (modal) void this.#editFeedback.focus(modal);
      return;
    }
    const epoch = this.#editEpoch;
    const turn = ++this.#saveTurn;
    this.editSaving = true;
    this.editError = null;
    this.editRefusal = null;
    const sent = this.#editPayload();
    const submittedDevice = this.#editSnapshot();
    const editScope = this.#editScope;
    const readerScope = this.#readerScope;
    const submittedReader = this.chosenReaderId;
    try {
      await this.api.updateDevice(device.id, sent);
    } catch (error) {
      if (epoch !== this.#editEpoch) return;
      this.editSaving = false;
      const field = refusedField(error, [
        "name",
        "profile",
        "receipt",
        "slip",
        "drawer",
        "invoice",
        ...(this.#approvalChoices().length > 0 ? (["approved"] as const) : []),
      ]);
      if (field === null) this.editError = codeOf(error);
      else
        this.editRefusal = {
          field,
          code: codeOf(error),
          sentence: equipmentSentence(error, field),
        };
      return;
    }
    if (epoch === this.#editEpoch) editScope?.commit(submittedDevice);
    if (epoch === this.#editEpoch && sent.invoicePrinterId !== undefined)
      this.#editInvoiceId = sent.invoicePrinterId;
    this.api.liveData?.invalidate([{ type: "devices" }]);
    if (epoch !== this.#editEpoch) return;
    // The reader save below can fail and keep the dialog open, which then edits what was just saved.
    const { name: label, profileId: deviceProfileId, approvedProfileIds } = sent;
    this.editing = {
      ...device,
      receiptPrinterId: sent.receiptPrinterId ?? null,
      paymentSlipPrinterId: sent.paymentSlipPrinterId ?? null,
      ...(sent.cashDrawerPrinterId === undefined
        ? {}
        : { cashDrawerPrinterId: sent.cashDrawerPrinterId }),
      ...(sent.madeHereStationIds === undefined
        ? {}
        : { madeHereStationIds: sent.madeHereStationIds }),
      label,
      deviceProfileId,
      approvedProfileIds:
        approvedProfileIds === undefined
          ? device.approvedProfileIds
          : [deviceProfileId, ...approvedProfileIds],
    };
    const readerId = submittedReader === "" ? null : submittedReader;
    if (this.readerState === "ready" && readerId !== this.#storedReader.id) {
      // Saved separately: the reader belongs to the payments module.
      try {
        await this.api.setDeviceReader(device.id, readerId);
        if (epoch !== this.#editEpoch) return;
        this.#storedReader = { id: readerId, profileId: deviceProfileId };
        readerScope?.commit(submittedReader);
      } catch (error) {
        if (epoch !== this.#editEpoch) return;
        // Hidden since Save was pressed: the reader is no longer this session's to set, so the saved
        // device closes the dialog as any saved edit does.
        if (this.readerState === "ready") {
          this.editSaving = false;
          this.editRefusal = {
            field: "reader",
            code: codeOf(error),
            sentence: equipmentSentence(error, "reader"),
          };
          if (codeOf(error) === "reader.not_found")
            void this.#rereadReaders(device.id, epoch, turn);
          return;
        }
      }
    }
    this.editSaving = false;
    if (editScope?.isDirty() || this.#readerScope?.isDirty()) return;
    const modal = this.renderRoot.querySelector<WtModal>("[data-test=edit-device-modal]");
    modal?.closeAfter("saved");
    this.#endEdit();
  }

  #deviceActions(device: DeviceRow): TemplateResult {
    return html`<dashboard-row-actions .label=${`${t("devices.actions")}: ${device.label}`}>
      <wt-button
        icon="menu-edit"
        data-test=${`edit-device-${device.id}`}
        @click=${(event: Event) =>
          void this.#editFromList(device, this.#rowMenuButton(event.currentTarget as HTMLElement))}
        >${t("action.edit_dialog")}</wt-button
      >
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-device-${device.id}`}
          @click=${(event: Event) => {
            const button = event.currentTarget as HTMLElement;
            this.#deleteDialog.open(
              device.id,
              this.#rowMenuButton(button) ?? button,
              "getDeviceDeleteImpact",
            );
          }}
          >${t("action.delete_dialog")}</wt-button
        >`,
      ])}
    </dashboard-row-actions>`;
  }

  /** The button that opens the row menu `action` sits in. */
  #rowMenuButton(action: HTMLElement): HTMLButtonElement | undefined {
    return (
      action
        .closest("dashboard-row-actions")
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button") ?? undefined
    );
  }

  // ── Delete ───────────────────────────────────────────────────────────────────────────────────────

  /** Not `#load`, which would clear a message this screen has just shown. A failure is a read's. */
  async #rewatchDevices(): Promise<void> {
    if (!this.isConnected) return;
    // A failure has already reached `#showReadError`.
    await this.#watchDevices().catch(() => undefined);
  }

  /**
   * Ends everything still open on a device that no longer exists — its delete dialog and its Edit,
   * without asking to keep Edit's drafts — and drops its row. `refuse` says so where something was
   * open on it.
   */
  #deviceGone(id: string, refuse: boolean, focusTo?: HTMLElement | null): void {
    const ours = this.#deleteDialog.submitting && this.#deleteDialog.target === id;
    let open = false;
    if (this.#deleteDialog.target === id) {
      open = true;
      this.#deleteDialog.close(focusTo);
    }
    if (this.editing?.id === id) {
      open = true;
      this.#endEdit();
    }
    this.devices = this.devices.filter((d) => d.id !== id);
    if (refuse && open && !ours) this.#showError("device.not_found");
  }

  /** A new object on every render would redraw the dialog on every live list update. */
  #deleteDialogCopy(): DeleteDialogCopy {
    const locale = currentLocale();
    const target = this.#deleteDialog.target;
    const name =
      this.#deleteDialog.targetName ?? this.devices.find(({ id }) => id === target)?.label ?? "";
    if (this.#deleteCopy?.locale !== locale || this.#deleteCopy.name !== name)
      this.#deleteCopy = { locale, name, copy: deviceDeleteCopy(name) };
    return this.#deleteCopy.copy;
  }

  #renderDevicesTable(): TemplateResult {
    const columns: DataTableColumn<DeviceRow>[] = [
      {
        key: "name",
        label: t("devices.name"),
        sortValue: (d) => d.label,
        searchValue: (d) => d.label,
        cell: (d) =>
          html`<span data-test=${`device-row-${d.id}`}
            ><span data-test=${`device-label-${d.id}`}>${d.label}</span></span
          >`,
      },
      {
        key: "profile",
        filter: {
          label: t("devices.device_profile"),
          allLabel: t("devices.filter_profile_all"),
          value: (d) => (d.profileRetired ? "retired" : (d.deviceProfileId ?? "none")),
          optionsPending: !this.profilesRead,
          options: [
            ...this.deviceProfiles.map((profile) => ({ value: profile.id, label: profile.name })),
            ...(this.profileFilterId !== null &&
            !this.deviceProfiles.some(({ id }) => id === this.profileFilterId)
              ? [{ value: this.profileFilterId, label: t("devices.linked_profile"), fixed: true }]
              : []),
            { value: "none", fixed: true, label: t("equipment.none") },
            { value: "retired", fixed: true, label: t("devices.profile_deleted") },
          ],
        },
        choosable: "shown",
        label: t("devices.device_profile"),
        sortValue: (d) =>
          d.profileRetired ? t("devices.profile_deleted") : this.#profileName(d.deviceProfileId),
        cell: (d) =>
          html`<span data-test=${`device-profile-${d.id}`}
            >${
              d.profileRetired
                ? html`<span part="profile-retired">${t("devices.profile_deleted")}</span>`
                : this.#profileName(d.deviceProfileId)
            }</span
          >`,
      },
      ...EQUIPMENT_COLUMNS.filter(
        (column) => column.role !== "card_terminal" || this.canManageReaders,
      ).map((column): DataTableColumn<DeviceRow> => ({
        key: column.key,
        choosable: "shown",
        label: t(column.label),
        sortValue: (d) => equipmentName(d, column.role, this.pagePrinters),
        cell: (d) => {
          const inherited =
            d.equipment.find((entry) => entry.role === column.role)?.selection !== "item";
          const name = equipmentName(d, column.role, this.pagePrinters);
          return html`<span data-test=${`device-${column.key}-${d.id}`}
              >${inherited ? nothing : name}</span
            >${
              inherited && name !== ""
                ? html`<span part="visually-hidden">${name} ${t("devices.from_profile")}</span>`
                : nothing
            }`;
        },
      })),
      {
        key: "battery",
        choosable: "shown",
        label: t("devices.column_battery"),
        sortValue: (d) => d.batteryLevel,
        cell: (d) => this.#battery(d),
      },
      {
        key: "lastSeen",
        choosable: "shown",
        label: t("devices.column_last_seen"),
        sortValue: (d) => d.lastSeenAt,
        cell: (d) =>
          html`<span part="last-seen" data-test=${`device-last-seen-${d.id}`}
            >${this.#lastSeen(d.lastSeenAt)}</span
          >`,
      },
      {
        key: "actions",
        label: t("devices.actions"),
        pinned: "end",
        cell: (d) => this.#deviceActions(d),
      },
    ];
    return html`<wt-data-table
      noMatchesMessage=${tableNoMatches()}
      filterSearchPlaceholder=${t("categories.combobox_search")}
      filterNoResultsLabel=${t("categories.combobox_no_results")}
      searchable
      wrap-to-fit
      searchLabel=${t("devices.search")}
      data-test="devices-table"
      viewKey="waitron.devices.table"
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
      aria-label=${t("devices.title")}
      .loading=${
        (!this.devicesRead && !this.#queries.failing("listDevices")) ||
        (this.profileFilterId !== null && this.#appliedProfileFilter !== this.profileFilterId)
      }
      .loadingMessage=${t("device_profiles.scope_loading")}
      .rows=${this.profileFilterId === null ? this.devices : this.devices.filter((device) => device.active)}
      .columns=${columns}
      .rowKey=${(d: DeviceRow) => d.id}
      .rowHref=${(d: DeviceRow) => devicesAddress(this.profileFilterId, d.id)}
      .rowClick=${(d: DeviceRow, opener: HTMLElement) => {
        this.#listRefusals.clear();
        void this.#editFromList(d, opener);
      }}
      .rowClickLabel=${(d: DeviceRow) => fill("devices.edit_title", { name: d.label })}
      .emptyMessage=${this.devicesRead ? t("devices.no_devices") : ""}
      @wt-filter-change=${(event: CustomEvent<{ filters: Record<string, unknown> }>) => {
        if (this.profileFilterId !== null && event.detail.filters.profile !== this.profileFilterId)
          void this.#url.write({ "devices-profile": null }, true);
      }}
      >${this.#listRefusals.render(
        this.#listRefusal ? codeMessage(this.#listRefusal) : "",
        t("action.close"),
        "row-refusal",
      )}</wt-data-table
    >`;
  }

  #renderAddButton(): TemplateResult {
    return html`<wt-button
      variant="primary"
      data-test="open-add-device"
      @click=${() => {
        this.#listRefusals.clear();
        void this.#openAddDevice();
      }}
      >${t("devices.add")}</wt-button
    >`;
  }

  #renderDeny(request: JoinRequestRow, fromNumber: boolean): TemplateResult {
    const armed = sameAsk(this.armedDeny, request);
    const label = t(armed ? "printers.join_deny_confirm" : "printers.join_deny");
    return html`<wt-button
      class=${fromNumber && !armed ? "number-deny" : nothing}
      variant=${armed ? "danger" : "secondary"}
      data-test=${fromNumber ? "pair-deny" : `join-deny-${request.id}`}
      aria-label=${`${label} ${waitingName(request)}`}
      ?disabled=${this.checking || this.denying !== null}
      ?loading=${sameAsk(this.denying, request)}
      @click=${() => void this.#deny(request, fromNumber)}
      >${label}</wt-button
    >`;
  }

  #renderWaiting(): TemplateResult | typeof nothing {
    if (this.added !== null) return nothing;
    if (this.pendingJoins.length === 0)
      return this.holdStatus === "lapsed" || this.holdStatus === "failed"
        ? nothing
        : html`<p class="waiting" data-test="waiting-empty">
            <wt-spinner></wt-spinner
            >${t(this.hasJoined ? "devices.waiting_more" : "devices.waiting")}
          </p>`;
    const held = this.#hold.holdId !== null;
    const columns: DataTableColumn<JoinRequestRow>[] = [
      {
        key: "name",
        label: t("devices.name"),
        cell: (request) =>
          html`<span part="waiting-name" data-test=${`waiting-row-${request.id}`}
              >${waitingName(request)}</span
            >${
              request.returning && request.returning.name !== request.label
                ? html`<span part="asked-as"
                    >${fill("devices.requested_as", { name: request.label })}</span
                  >`
                : nothing
            }<span part="asked-at" data-test=${`waiting-asked-${request.id}`}
              >${formatRecentMinute(request.createdAt, this.now())}</span
            >${
              request.returning
                ? html`<span part="returning-hint" data-test=${`returning-hint-${request.id}`}
                    >${returningHint(request.returning)}</span
                  >`
                : nothing
            }`,
      },
      {
        key: "pair",
        label: t("devices.actions"),
        pinned: "end",
        cell: (request) =>
          request.pairingBy && !request.pairingBy.mine
            ? html`<span part="being-paired" data-test=${`being-paired-${request.id}`}
                >${fill("devices.being_paired_by", { name: request.pairingBy.name })}</span
              >`
            : html`<div part="pair-actions">
                ${this.#renderDeny(request, false)}
                <wt-button
                  variant=${
                    held && this.pendingJoins.length === 1 && !sameAsk(this.denying, request)
                      ? "primary"
                      : "secondary"
                  }
                  data-test=${`pair-${request.id}`}
                  aria-label=${fill("devices.pair_title", { name: waitingName(request) })}
                  ?disabled=${!held || sameAsk(this.denying, request)}
                  @click=${() => void this.#openPair(request)}
                  >${t("devices.pair")}</wt-button
                >
              </div>`,
      },
    ];
    return html` <h3 class="waiting-title">${t("devices.waiting_title")}</h3>
      <wt-data-table
        data-test="waiting-table"
        wrap-to-fit
        aria-label=${t("devices.waiting_title")}
        .rows=${this.pendingJoins}
        .columns=${columns}
        .rowKey=${(request: JoinRequestRow) => request.id}
      ></wt-data-table>`;
  }

  #renderJoinedDialog(): TemplateResult | typeof nothing {
    if (!this.addingDevice || this.added === null || this.pairRequest !== null) return nothing;
    const epoch = this.#addEpoch;
    const device = this.devices.find(({ id }) => id === this.added?.deviceId);
    const profile = this.deviceProfiles.find(({ id }) => id === device?.deviceProfileId);
    return renderPairConfirmation({
      added: this.added,
      opener: this.renderRoot.querySelector<HTMLElement>(".heading [data-test=open-add-device]"),
      printers:
        device && profile?.capabilities.includes("print-receipt")
          ? {
              equipment: device.equipment,
              profile: profile.name,
              href: devicesAddress(this.profileFilterId, device.id),
              open: () => {
                // The native close report can arrive after Edit opens.
                this.#endAdding();
                void this.#editFromList(device);
              },
            }
          : undefined,
      onClose: () => {
        if (epoch === this.#addEpoch && this.added !== null) this.#endAdding();
      },
      onAddAnother: () => {
        if (epoch === this.#addEpoch && this.added !== null) void this.#openAddDevice(true);
      },
    });
  }

  #renderAddDialog(): TemplateResult | typeof nothing {
    if (!this.addingDevice || (this.added !== null && this.pairRequest === null)) return nothing;
    const epoch = this.#addEpoch;
    const [before, after] = t("devices.add_hint").split("{address}");
    return html`<wt-modal
      class=${this.pairRequest !== null ? "pairing-dialog pairing-underlay" : "pairing-dialog"}
      size="standard"
      data-test="add-device-modal"
      heading=${t("devices.add_title")}
      .open=${true}
      .opener=${this.renderRoot.querySelector<HTMLElement>(".heading [data-test=open-add-device]")}
      .dismissible=${!this.#pairCloseBlocked()}
      .beforeClose=${this.#pairScope ? this.#beforePairClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (epoch === this.#addEpoch && this.added === null) this.#endAdding();
      }}
    >
      <div class="pair-instructions">
        ${this.qr === "" ? nothing : html`<img class="qr" data-test="device-qr" src=${this.qr} alt=${t("devices.qr_alt")} />`}
        <div class="pair-directions">
          <p class="hint">
            ${before}<strong data-test="device-address">${this.deviceAddress}</strong>${after}
          </p>
          ${this.holdStatus === "held" ? html`<p class="hint" data-test="pairing-open">${t("devices.window_open")}</p>` : nothing}
        </div>
      </div>
      ${holdNotice(this.holdStatus, () => void this.#hold.start())}
      ${
        this.askedAgain === null
          ? nothing
          : html`<p class="hint" role="status" data-test="asked-again">
              ${fill("devices.asked_again", { name: this.askedAgain })}
            </p>`
      }
      ${this.#renderWaiting()}
      <wt-form-actions
        slot="footer"
        data-test="add-device-actions"
        .error=${bottomMessage(refusal(this.holdErrorKey), refusal(this.addError))}
        ><wt-button
          slot="cancel"
          data-test="add-device-close"
          @click=${() => void this.renderRoot.querySelector<WtModal>("[data-test=add-device-modal]")?.requestClose("navigation")}
          >${t("action.close")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }

  #renderNumberStep(request: JoinRequestRow): TemplateResult {
    if (this.choices === null) return this.pairError === null ? this.#numberRead.render() : html``;
    const name = request.label;
    return html`<p id="pair-prompt">${fill("devices.join_match_prompt", { name })}</p>
      <div class="choices" role="group" aria-labelledby="pair-prompt">
        ${this.choices.map(
          // Large, so the number can be matched against a device across the room.
          (number) =>
            html`<wt-button
              variant="secondary"
              size="lg"
              data-choice=${number}
              ?disabled=${this.checking || sameAsk(this.denying, request)}
              aria-label=${t("devices.join_choice_label").replace("{number}", number)}
              @click=${() => void this.#checkNumber(number)}
              >${number}</wt-button
            >`,
        )}
      </div>`;
  }

  /** Pair and Edit share Name. Pair shows profile choices; Edit uses a combobox. */
  #renderIdentityFields(
    prefix: "pair" | "edit",
    values: { name: string; profileId: string },
    errors: IdentityErrors,
    on: {
      name(value: string): void;
      profile(value: string): void;
    },
    disabled = false,
  ): TemplateResult {
    return html`<wt-input
        data-test=${`${prefix}-name`}
        name="name"
        required
        label=${t("devices.name")}
        .value=${live(values.name)}
        ?disabled=${disabled}
        .error=${errors.name}
        .invalid=${errors.name !== ""}
        @keydown=${(e: KeyboardEvent) =>
          submitOnEnter(
            e,
            this.renderRoot.querySelector<HTMLElement>(
              `[data-test=${prefix === "pair" ? "pair-submit" : "edit-save"}]`,
            ),
          )}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          on.name(e.detail.value);
        }}
      ></wt-input>
      ${
        prefix === "pair"
          ? renderPairProfileChoices(
              this.deviceProfiles,
              values.profileId,
              errors.profile,
              disabled,
              on.profile,
            )
          : html`<wt-combobox
              data-test="edit-profile"
              name="profileId"
              required
              label=${t("devices.device_profile")}
              search="auto"
              placeholder=${t("devices.join_pick_profile")}
              searchPlaceholder=${t("categories.combobox_search")}
              noResultsLabel=${t("categories.combobox_no_results")}
              .options=${this.deviceProfiles.map((p) => ({ value: p.id, label: p.name }))}
              .value=${values.profileId}
              ?disabled=${disabled}
              .error=${errors.profile}
              .invalid=${errors.profile !== ""}
              @wt-change=${(e: CustomEvent<{ value: string }>) => on.profile(e.detail.value)}
            ></wt-combobox>`
      }`;
  }

  // ── Kitchen screens ──────────────────────────────────────────────────────────────────────────────

  #sharedDisplay(profileId: string): boolean {
    return (
      this.deviceProfiles.find((profile) => profile.id === profileId)?.formFactor === SHARED_DISPLAY
    );
  }

  #renderSettingsStep(request: JoinRequestRow, errors: IdentityErrors): TemplateResult {
    const epoch = this.#pairEpoch;
    const match = this.#matchedAsks.get(request.id);
    return html`<div class="pair-fields">
      ${renderPairMatch(match?.createdAt === request.createdAt ? match.number : undefined)}
      ${request.returning ? html`<p class="hint" data-test="pair-returning-hint">${returningHint(request.returning)}</p>` : nothing}
      ${this.#renderIdentityFields(
        "pair",
        { name: this.pairName, profileId: this.chosenProfileId },
        errors,
        {
          name: (value) => {
            if (!this.isConnected || epoch !== this.#pairEpoch) return;
            this.pairName = value;
            this.fieldRefusal = clearedRefusal(this.fieldRefusal, "name");
            this.#pairScope?.changed();
          },
          profile: (value) => {
            if (!this.isConnected || epoch !== this.#pairEpoch) return;
            this.chosenProfileId = value;
            this.fieldRefusal = clearedRefusal(this.fieldRefusal, "profile");
            this.#pairScope?.changed();
          },
        },
        this.submitting,
      )}
    </div>`;
  }

  #renderPairDialog(): TemplateResult | typeof nothing {
    const request = this.pairRequest;
    if (request === null) return nothing;
    const epoch = this.#pairEpoch;
    const settings = this.pairStep === "settings";
    const errors = settings ? this.#pairErrors() : { name: "", profile: "" };
    const own = this.#ownErrors();
    const blocked = Object.values(own).some((error) => error !== "");
    return html`<wt-modal
      class="pairing-dialog"
      size="standard"
      data-test="pair-modal"
      heading=${fill("devices.pair_title", { name: waitingName(request) })}
      .open=${true}
      .dismissible=${!this.#pairCloseBlocked()}
      .beforeClose=${this.#pairScope ? this.#beforePairClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (epoch === this.#pairEpoch) this.#closePair();
      }}
    >
      ${settings ? this.#renderSettingsStep(request, errors) : this.#renderNumberStep(request)}
      <wt-form-actions
        slot="footer"
        data-test="pair-actions"
        .error=${refusal(this.pairError) ?? ""}
      >
        <wt-button
          slot="cancel"
          data-test="pair-cancel"
          ?disabled=${this.#pairCloseBlocked()}
          @click=${() => void this.renderRoot.querySelector<WtModal>("[data-test=pair-modal]")?.requestClose("cancel")}
          >${t("action.back")}</wt-button
        >
        ${
          settings
            ? html`<wt-button
                variant=${saveActionState(this.#pairScope, { savableAtOpen: true }).variant}
                data-test="pair-submit"
                ?loading=${this.submitting}
                ?disabled=${blocked || this.#pairSettled}
                @click=${() => void this.#submitPair()}
                >${t("devices.pair")}</wt-button
              >`
            : this.#renderDeny(request, true)
        }
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderEditDialog(): TemplateResult | typeof nothing {
    const device = this.editing;
    if (device === null) return nothing;
    const form = this.editForm;
    const epoch = this.#editEpoch;
    const errors = this.#editErrors();
    const own = this.#editOwnErrors();
    const blocked = Object.values(own).some((error) => error !== "");
    const save = this.#editSaveState();
    const profile = this.deviceProfiles.find((p) => p.id === form.profileId);
    const kitchen = this.#sharedDisplay(form.profileId);
    return html`<wt-modal
      size="standard"
      data-test="edit-device-modal"
      heading=${fill("devices.edit_title", { name: device.label })}
      .open=${true}
      .dismissible=${!this.editSaving}
      .opener=${this.#editOpener ?? null}
      .beforeClose=${this.#editLeave ? this.#beforeEditClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (epoch === this.#editEpoch) this.#endEdit();
      }}
    >
      <div class="edit-fields">
        <section
          class="edit-section"
          data-edit-section="identity"
          aria-labelledby="edit-identity-heading"
        >
          <h3 id="edit-identity-heading">${t("devices.section.identity")}</h3>
          ${this.#renderIdentityFields(
            "edit",
            form,
            errors,
            {
              name: (value) => {
                if (this.isConnected && epoch === this.#editEpoch)
                  this.#setEdit({ name: value }, "name");
              },
              profile: (value) => {
                if (this.isConnected && epoch === this.#editEpoch) this.#onEditProfile(value);
              },
            },
            this.editSaving,
          )}
          ${this.#renderApproved(errors.approved)}
        </section>
        ${
          kitchen
            ? nothing
            : html`<section
                class="edit-section"
                data-edit-section="printers"
                aria-labelledby="edit-printers-heading"
              >
                <h3 id="edit-printers-heading">${t("printers.list_title")}</h3>
                ${PRINTER_ROLES.map((role) => {
                  const loading = this.printerListsRead.size < 2;
                  const options = loading
                    ? []
                    : this.#printerOptions(role, profile, this.#storedChoice(device, role));
                  return html`<wt-combobox
                    data-test=${role.test}
                    name=${role.form}
                    label=${t(role.label)}
                    search="auto"
                    searchPlaceholder=${t("categories.combobox_search")}
                    noResultsLabel=${t("categories.combobox_no_results")}
                    inherited-suffix=${t("inherit.suffix")}
                    .placeholder=${
                      !loading
                        ? ""
                        : this.#queries.failing("listPrinters") ||
                            this.#queries.failing("listPagePrinters")
                          ? t("printers.refresh_failed")
                          : t("device_profiles.printers_loading")
                    }
                    .options=${options}
                    .value=${form[role.form]}
                    ?disabled=${loading || this.editSaving}
                    .error=${errors[role.field]}
                    .invalid=${errors[role.field] !== ""}
                    @wt-change=${(e: CustomEvent<{ value: string }>) =>
                      this.isConnected &&
                      epoch === this.#editEpoch &&
                      this.#setEdit({ [role.form]: e.detail.value }, role.field)}
                  ></wt-combobox>`;
                })}
              </section>`
        }
        ${
          this.readerState === "hidden"
            ? nothing
            : html`<section
                class="edit-section"
                data-edit-section="reader"
                aria-labelledby="edit-reader-heading"
              >
                <h3 id="edit-reader-heading">${t("devices.default_reader")}</h3>
                ${this.#renderReader(errors.reader)}
              </section>`
        }
        ${
          profile === undefined || kitchen || this.stations === undefined
            ? nothing
            : html`<section
                class="edit-section"
                data-edit-section="station"
                aria-labelledby="edit-station-heading"
              >
                <h3 id="edit-station-heading">${t("devices.section.station")}</h3>
                ${this.#renderMadeHere(this.stations)}
              </section>`
        }
      </div>
      <wt-form-actions
        slot="footer"
        data-test="edit-actions"
        .error=${bottomMessage(refusal(this.editError), refusal(this.readerReadError))}
      >
        <wt-button
          slot="cancel"
          data-test="edit-cancel"
          ?disabled=${this.editSaving}
          @click=${() => void this.renderRoot.querySelector<WtModal>("[data-test=edit-device-modal]")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${save.variant}
          data-test="edit-save"
          ?loading=${this.editSaving}
          ?disabled=${save.unchanged || blocked}
          @click=${() => void this.#submitEdit()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderMadeHere(stations: readonly Station[]): TemplateResult {
    const epoch = this.#editEpoch;
    const value = this.#madeHereToSend(stations)[0] ?? "";
    const hint = t("devices.made_here_hint");
    return html`<p class="hint" data-test="made-here-hint" aria-hidden="true">${hint}</p>
      <wt-combobox
        data-test="edit-made-here"
        show-empty-option
        name="madeHereStationIds"
        .label=${t("devices.made_here")}
        .hint=${hint}
        .value=${value}
        .options=${[
          { value: "", label: t("devices.nowhere") },
          ...stations
            .filter((station) => station.active)
            .map((station) => ({ value: station.id, label: station.name })),
        ]}
        ?disabled=${this.editSaving}
        @wt-change=${(e: CustomEvent<{ value: string }>) =>
          this.isConnected &&
          epoch === this.#editEpoch &&
          this.#setEdit({ madeHere: e.detail.value === "" ? [] : [e.detail.value] })}
      ></wt-combobox>`;
  }

  #renderApproved(error: string): TemplateResult | typeof nothing {
    const choices = this.#approvalChoices();
    if (choices.length === 0) return nothing;
    return html`<fieldset
      class="approved-profiles"
      data-test="edit-approved-profiles"
      aria-describedby=${error ? "approved-profiles-hint approved-profiles-error" : "approved-profiles-hint"}
    >
      <legend>${t("devices.approved_profiles")}</legend>
      <p class="hint" id="approved-profiles-hint">${t("devices.approved_profiles_hint")}</p>
      ${tickListRows({
        rows: choices.map(({ id, name }) => ({ id, label: name })),
        name: "approvedProfileIds",
        disabled: this.editSaving,
        getSelected: () => new Set(this.editForm.approved),
        change: (selected) => this.#setEdit({ approved: [...selected] }, "approved"),
      })}
      ${
        error === ""
          ? nothing
          : html`<p
              class="field-error"
              id="approved-profiles-error"
              data-test="edit-approved-error"
            >
              ${error}
            </p>`
      }
    </fieldset>`;
  }

  #renderReader(error: string): TemplateResult {
    const epoch = this.#editEpoch;
    return html`<wt-combobox
      data-test="edit-reader"
      name="defaultReaderId"
      inherited-suffix=${t("inherit.suffix")}
      label=${t("devices.default_reader")}
      search="auto"
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      ?disabled=${this.readerState !== "ready" || this.editSaving}
      .options=${this.#readerOptions()}
      .value=${this.chosenReaderId}
      .error=${error}
      .invalid=${error !== ""}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        if (!this.isConnected || epoch !== this.#editEpoch) return;
        this.chosenReaderId = e.detail.value;
        this.#readerScope?.changed();
        this.editRefusal = clearedRefusal(this.editRefusal, "reader");
      }}
    ></wt-combobox>`;
  }

  override render(): TemplateResult {
    return html`
      <div class="heading">
        <h1 tabindex="-1">${t("devices.title")}</h1>
        ${this.#renderAddButton()}
      </div>

      <section data-test="devices-panel">${this.#renderDevicesTable()}</section>

      ${
        this.errorKey && !this.#listRefusal
          ? html`<p class="error" role="alert" data-test="page-error">
              ${this.errorKey === "devices.linked_device_missing" ? t("devices.linked_device_missing") : codeMessage(this.errorKey)}
            </p>`
          : nothing
      }
      ${this.#renderAddDialog()} ${this.#renderJoinedDialog()} ${this.#renderPairDialog()}
      ${this.#renderEditDialog()}
      ${this.#deleteDialog.render("delete-device-dialog", this.#deleteDialogCopy())}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-devices-screen": DevicesScreen;
  }
}
