import { profileAllows } from "@waitron/layouts/src/device-profile.js";
import { subscribeLocalDay } from "@waitron/shared";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardQueryName } from "../api/live-queries.js";
import { dashboardPath, devicesAddress } from "../navigation.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property, state } from "lit/decorators.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import {
  EMPTY_REQUIRED,
  DialogEntryHistory,
  ChangeObserver,
  itemEditLink,
  rowActionTail,
  baseStyles,
  fieldFeedbackStyles,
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
  type ComboboxOption,
  type DataTableColumn,
  type DeleteDialogCopy,
  type WtModal,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  tableTextLinkStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { guideHref } from "../help-guide.js";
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
  deviceProfileKindLabel,
  renderPairInstructions,
  renderPairInstructionsLoading,
  renderPairConfirmation,
  renderPairMatch,
  renderPairNumbers,
  renderPairProfileChoices,
} from "../widgets/device-pairing-fields.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { HardwareDeleteDialog } from "../widgets/hardware-delete-dialog.js";
import { deviceDeleteCopy } from "../widgets/device-delete-copy.js";
import {
  batteryStaleAfter,
  EQUIPMENT_CAPABILITIES,
  deviceBattery,
  deviceListName,
  deviceEquipmentList,
  deviceListProfile,
  deviceLastSeen,
  devicePhoneRow,
  noneFor,
} from "./devices-list-presentation.js";
import { devicesScreenStyles } from "./devices-screen.styles.js";
import "../widgets/row-actions.js";
import { CARD_PROVIDER_PANELS } from "@waitron/dashboard-modules";
import {
  isUnreachableReadError,
  registerCatalogue,
  tableNoMatches,
  type CardProviderPanel,
  t as tRaw,
} from "@waitron/dashboard-kit";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import {
  pairingRequestButtons,
  pairingRequestCard,
  pairingRequestStyles,
} from "../widgets/pairing-request-card.js";
import { type ChoicePrinter, pagePrinterChoices, printerChoiceDetail } from "../i18n/domain.js";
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
type RolePrinter = Pick<Printer, "id" | "name" | "portable" | "holder"> & ChoicePrinter;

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

type PrinterRole = (typeof PRINTER_ROLES)[number];

function switchableProfiles(
  profile: DeviceProfile | undefined,
  profiles: readonly DeviceProfile[],
): DeviceProfile[] {
  return profile?.formFactor === "pos"
    ? profiles.filter((other) => other.id !== profile.id && other.formFactor === profile.formFactor)
    : [];
}

function profileOffersEquipment(profile: DeviceProfile | undefined, role: EquipmentRole): boolean {
  return profile !== undefined && profileAllows(profile, EQUIPMENT_CAPABILITIES[role]);
}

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
  { name: "madeHereStationIds", labelKey: "devices.section.station" },
] as const satisfies readonly { name: string; labelKey: StringKey }[];
export function deviceSettingIsOffered(
  name: string,
  device: DeviceRow,
  data: DeviceSettingData,
): boolean {
  const profileId = device.deviceProfileId ?? "";
  const profile = data.deviceProfiles.find((p) => p.id === profileId);
  const printer = PRINTER_ROLES.find((role) => role.form === name);
  if (printer) return profileOffersEquipment(profile, printer.role);
  switch (name) {
    case "approvedProfileIds":
      return switchableProfiles(profile, data.deviceProfiles).length > 0;
    case "defaultReaderId":
      return profileOffersEquipment(profile, "card_terminal");
    case "madeHereStationIds":
      return profile?.formFactor === "pos";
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

function inheritEquipment(valueLabel: string, trailing?: string): ComboboxOption {
  const label = fill("inherit.value", { value: valueLabel });
  return { value: "", label, valueLabel, inherited: true, trailing };
}

/** A longer `setTimeout` delay overflows and fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

@customElement("dashboard-devices-screen")
export class DevicesScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    fieldFeedbackStyles,
    tickListStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    titleRowStyles,
    holdNoticeStyles,
    devicePairingStyles,
    pairingRequestStyles,
    tableTextLinkStyles,
    devicesScreenStyles,
    css`
      .printer-field {
        position: relative;
        max-width: var(--wt-field-max-width);
      }
      .printer-field.pending wt-combobox {
        visibility: hidden;
      }
      .printer-field wt-placeholder {
        position: absolute;
        inset: 0;
        height: 100%;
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
   * this flag does.
   */
  @property({ attribute: false }) canManageReaders = true;
  @property({ attribute: false }) canChangeProfiles = false;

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
  @state() private addReadError: { error: unknown; joins: boolean } | null = null;
  readonly #addressRead = new FirstListRead(
    this,
    () => this.addingDevice && !this.deviceAddress && !this.addReadError,
  );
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
  @state() private choicesReadError: { error: unknown } | null = null;
  readonly #numberRead = new FirstListRead(
    this,
    () =>
      this.pairRequest !== null &&
      this.pairStep === "number" &&
      this.choices === null &&
      this.pairError === null &&
      this.choicesReadError === null,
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
    if (!this.#restoringProfileFilter && this.#listRefusal) this.#showError(null);
  });

  get #listRefusal(): string | null {
    if (this.#readErrorShown) return null;
    if (this.errorKey === "devices.linked_device_missing")
      return t("devices.linked_device_missing");
    return this.errorKey === "device.not_found" ? codeMessage(this.errorKey) : null;
  }

  @state() private editing: DeviceRow | null = null;
  @state() private profileFilterId: string | null = null;
  #appliedProfileFilter: string | null = null;
  #restoringProfileFilter = false;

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
  @state() private readerReadError: {
    error: unknown;
    profileOnly?: boolean;
    retry: () => Promise<void>;
  } | null = null;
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
    const device = this.editing!;
    const drawer = this.#editPrinterChoice(PRINTER_ROLES[2]);
    const invoice = this.#editPrinterChoice(PRINTER_ROLES[3]);
    return {
      ...this.#identityPayload(form),
      ...(this.#sharedDisplay(form.profileId)
        ? {}
        : {
            receiptPrinterId: this.#editPrinterChoice(PRINTER_ROLES[0]),
            paymentSlipPrinterId: this.#editPrinterChoice(PRINTER_ROLES[1]),
            // Omit unchanged optional choices so the server keeps them.
            ...(drawer === device.cashDrawerPrinterId ? {} : { cashDrawerPrinterId: drawer }),
            ...(invoice === this.#editInvoiceId ? {} : { invoicePrinterId: invoice }),
            ...(this.stations === undefined
              ? {}
              : { madeHereStationIds: this.#madeHereToSend(this.stations) }),
          }),
      ...this.#approvalsToSend(device),
    };
  }

  #editSnapshot() {
    return {
      ...this.#editPayload(),
      cashDrawerPrinterId: this.#editPrinterChoice(PRINTER_ROLES[2]),
      invoicePrinterId: this.#editPrinterChoice(PRINTER_ROLES[3]),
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

  #load(): Promise<void> {
    this.#showError(null);
    return this.#readAll();
  }

  /** With `onlyFailing`, Try again: re-reads only the reads that failed, keeping an action's message. */
  async #readAll(onlyFailing = false): Promise<void> {
    const again = (name: DashboardQueryName) => !onlyFailing || this.#queries.failing(name);
    await Promise.allSettled([
      again("listDevices") && this.#watchDevices(),
      again("listStations") &&
        this.#queries.watch("listStations", [], (value) => {
          this.stations = value;
        }),
      again("listDeviceProfiles") &&
        this.#queries.watch("listDeviceProfiles", [], (value) => {
          this.deviceProfiles = value;
          this.profilesRead = true;
        }),
      again("listPrinters") &&
        this.#queries.watch("listPrinters", [], (value) => {
          this.printers = value;
          this.printerListsRead = new Set([...this.printerListsRead, "printers"]);
        }),
      again("listPagePrinters") &&
        this.#queries.watch("listPagePrinters", [], (value) => {
          this.pagePrinters = value;
          this.printerListsRead = new Set([...this.printerListsRead, "pages"]);
        }),
      again("pairingMode") &&
        this.#queries.watch("pairingMode", [], (value) => {
          this.pairing = value;
        }),
      again("joinRequests") &&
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
    if (changed.has("canManageReaders") && !this.canManageReaders) this.#hideReader();
  }

  #hideReader(): void {
    this.#disposeReaderDraft();
    this.readerState = "hidden";
    this.readerReadError = null;
    this.editRefusal = clearedRefusal(this.editRefusal, "reader");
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
    else {
      // Loading an address can emit a filter event before its refusal has reached the screen.
      this.#restoringProfileFilter = true;
      try {
        table.chooseFilter("profile", [id], { remember: false });
      } finally {
        this.#restoringProfileFilter = false;
      }
    }
    this.requestUpdate();
  }

  openAddDevice(): void {
    void this.#openAddDevice();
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
    await this.#readAdd(epoch, more, false);
  }

  async #readAdd(epoch: number, more: boolean, joins: boolean): Promise<void> {
    this.addReadError = null;
    const version = this.#joinVersion;
    try {
      if (!joins) {
        const { deviceAddress } = await this.api.pairingMode();
        if (epoch !== this.#addEpoch) return;
        this.deviceAddress = deviceAddress;
        const qr = await this.qrFor(deviceAddress);
        if (epoch !== this.#addEpoch) return;
        this.qr = qr;
      }
      if (more && version === this.#joinVersion) {
        joins = true;
        const requests = await this.api.joinRequests("device");
        if (epoch === this.#addEpoch && version === this.#joinVersion) this.#applyJoins(requests);
      }
    } catch (error) {
      if (epoch === this.#addEpoch && (!joins || version === this.#joinVersion))
        this.addReadError = { error, joins };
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
    if (this.addReadError?.joins) this.addReadError = null;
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
    if (this.addReadError?.joins) this.addReadError = null;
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
    this.choicesReadError = null;
    if (
      request.pairingBy?.mine ||
      this.#matchedAsks.get(request.id)?.createdAt === request.createdAt
    ) {
      this.#toSettings(request);
      return;
    }
    this.pairStep = "number";
    await this.#readChoices(request, epoch);
  }

  /** A refusal of the ask goes to the footer; trying again cannot bring back an ask that has gone. */
  async #readChoices(request: JoinRequestRow, epoch: number): Promise<void> {
    this.choicesReadError = null;
    try {
      const { choices } = await this.api.joinChallenge(request.id);
      if (epoch === this.#pairEpoch) this.choices = choices;
    } catch (error) {
      if (epoch !== this.#pairEpoch) return;
      if (isUnreachableReadError(error) || codeOf(error) === "server.internal")
        this.choicesReadError = { error };
      else this.pairError = codeOf(error);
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
  #identityErrors(attempted: boolean, values: { name: string; profileId: string }): IdentityErrors {
    return {
      name: attempted && values.name.trim() === "" ? EMPTY_REQUIRED : "",
      profile: attempted && values.profileId === "" ? EMPTY_REQUIRED : "",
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
    return this.#identityErrors(this.#pairFeedback.attempted, {
      name: this.pairName,
      profileId: this.deviceProfiles.some(({ id }) => id === this.chosenProfileId)
        ? this.chosenProfileId
        : "",
    });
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
    this.readerReadError = null;
    this.readerState = "loading";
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
        current: () => this.#editReaderChoice(),
        snapshot: (value: string) => value,
        equal: (a, b) => a === b,
        restore: () => {},
      }).scope;
      if (this.#profileChangedWhileReaderLoads) {
        this.#readerScope.commit(readerId ?? "");
        this.chosenReaderId = "";
        this.#readerScope?.changed();
        const chosen = this.editForm.profileId;
        if (!this.profileReaders.has(chosen)) await this.#loadProfileReaders(chosen, epoch);
      }
    } catch (error) {
      if (epoch !== this.#editEpoch || this.readerState !== "loading") return;
      const code = codeOf(error);
      if (code === "authorization.not_permitted") this.#hideReader();
      else {
        this.readerState = "failed";
        this.readerReadError = { error, retry: () => this.#loadReader(device, epoch) };
      }
    }
  }

  /** After a reader deleted elsewhere is refused, so it drops out of the list; a choice no longer
   * offered goes back to what the device holds. */
  async #rereadReaders(deviceId: string, epoch: number, turn: number): Promise<void> {
    this.readerReadError = null;
    const profileId = this.editForm.profileId;
    const current = () =>
      epoch === this.#editEpoch &&
      turn === this.#saveTurn &&
      profileId === this.editForm.profileId &&
      this.readerState === "ready";
    try {
      const [{ readerId }, readers, holders, list] = await Promise.all([
        this.api.getDeviceReader(deviceId),
        this.api.listReaders(),
        this.api.listReaderHolders(),
        this.api.getProfileReaders(profileId),
      ]);
      if (!current()) return;
      this.readers = readers;
      this.readerHolders = new Map(holders.map((row) => [row.readerId, row]));
      this.profileReaders = new Map([...this.profileReaders, [profileId, list]]);
      this.#storedReader = { id: readerId, profileId: this.editing!.deviceProfileId };
      this.#readerScope?.commit(readerId ?? "");
      if (!this.#readerOptions().some((option) => option.value === this.chosenReaderId)) {
        this.chosenReaderId = readerId ?? "";
        this.#readerScope?.changed();
      }
    } catch (error) {
      if (!current()) return;
      if (codeOf(error) === "authorization.not_permitted") return this.#hideReader();
      this.readerReadError = {
        error,
        retry: () => this.#rereadReaders(deviceId, epoch, this.#saveTurn),
      };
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
    if (this.readerState === "loading" || this.readerState === "failed")
      this.#profileChangedWhileReaderLoads = true;
    else if (this.readerReadError?.profileOnly) this.readerReadError = null;
    else if (this.readerReadError) return;
    if (this.readerState === "ready" && !this.profileReaders.has(profileId))
      void this.#loadProfileReaders(profileId, this.#editEpoch);
  }

  async #loadProfileReaders(profileId: string, epoch: number): Promise<void> {
    this.readerReadError = null;
    try {
      const list = await this.api.getProfileReaders(profileId);
      if (epoch !== this.#editEpoch) return;
      this.profileReaders = new Map([...this.profileReaders, [profileId, list]]);
    } catch (error) {
      if (epoch !== this.#editEpoch) return;
      if (this.editForm.profileId !== profileId || this.readerState !== "ready") return;
      if (codeOf(error) === "authorization.not_permitted") this.#hideReader();
      else
        this.readerReadError = {
          error,
          profileOnly: true,
          retry: () => this.#loadProfileReaders(profileId, epoch),
        };
    }
  }

  #editProfile(): DeviceProfile | undefined {
    return this.deviceProfiles.find((profile) => profile.id === this.editForm.profileId);
  }

  #approvalChoices(): DeviceProfile[] {
    return switchableProfiles(this.#editProfile(), this.deviceProfiles);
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
  #printerBusy(printer: RolePrinter, drawer: boolean): boolean {
    const holder = printer.holder;
    return !drawer && printer.portable && holder !== null && holder.deviceId !== this.editing?.id;
  }

  /** The printers a role may name: an invoice may name an office printer too. */
  #rolePrinters(role: PrinterRole): RolePrinter[] {
    if (role.field !== "invoice") return this.printers;
    return [
      ...this.printers,
      ...pagePrinterChoices(this.pagePrinters).map((choice) => ({
        ...choice,
        portable: false,
        holder: null,
      })),
    ];
  }

  /** The choice the open device has stored for the role. */
  #storedChoice(device: DeviceRow, role: PrinterRole): string | null {
    return role.field === "invoice" ? this.#editInvoiceId : device[role.form];
  }

  #editPrinterRoles(profile = this.#editProfile()): readonly PrinterRole[] {
    return PRINTER_ROLES.filter(({ role }) => profileOffersEquipment(profile, role));
  }

  #editPrinterChoice(role: PrinterRole): string | null {
    const device = this.editing!;
    if (
      this.editForm.profileId === device.deviceProfileId &&
      !profileOffersEquipment(this.#editProfile(), role.role)
    )
      return this.#storedChoice(device, role);
    return this.editForm[role.form] || null;
  }

  #readerIsOffered(profile = this.#editProfile()): boolean {
    return this.readerState !== "hidden" && profileOffersEquipment(profile, "card_terminal");
  }

  #editReaderChoice(): string {
    if (this.#readerIsOffered()) return this.chosenReaderId;
    // The device save may finish while the separate reader reset still needs a retry.
    return this.editForm.profileId === (this.#storedReader.profileId ?? "")
      ? (this.#storedReader.id ?? "")
      : "";
  }

  #printerChoice(printer: RolePrinter, drawer: boolean): ComboboxOption {
    const trailing = printerChoiceDetail(printer, { busy: this.#printerBusy(printer, drawer) });
    return { value: printer.id, label: printer.name, trailing };
  }

  #savedInheritance(role: EquipmentRole) {
    if (this.editForm.profileId !== this.editing?.deviceProfileId) return undefined;
    return this.editing.equipment.find(
      (entry) => entry.role === role && entry.selection === "default",
    );
  }

  #printerOptions(role: PrinterRole, profile: DeviceProfile | undefined): ComboboxOption[] {
    const ids = profile?.[role.list] ?? [];
    const drawer = role.field === "drawer" || role.field === "invoice";
    const pool = this.#rolePrinters(role);
    const listed = ids.flatMap((id) => {
      const printer = pool.find((p) => p.id === id);
      return printer === undefined ? [] : [printer];
    });
    const saved = this.#savedInheritance(role.role);
    const fallback = pool.find((p) => p.id === profile?.[role.defaultKey]);
    const followed = saved
      ? pool.find((p) => p.id === saved.resolved?.id)
      : fallback && !this.#printerBusy(fallback, drawer)
        ? fallback
        : undefined;
    const inheritance =
      profile !== undefined || this.editForm.profileId === ""
        ? [
            inheritEquipment(
              followed?.name ?? noneFor(role.role),
              followed && printerChoiceDetail(followed),
            ),
          ]
        : [];
    return [...inheritance, ...listed.map((p) => this.#printerChoice(p, drawer))];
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
    const saved = this.#savedInheritance("card_terminal");
    const fallback = this.readers.find((r) => r.id === list.defaultReaderId && r.active);
    const holder = fallback && this.readerHolders.get(fallback.id)?.holder;
    const followed = saved
      ? this.readers.find((r) => r.id === saved.resolved?.id)
      : holder && holder.deviceId !== this.editing?.id
        ? undefined
        : fallback;
    return [
      inheritEquipment(followed ? this.#readerLabel(followed) : t("equipment.none")),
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
    const submittedReader = this.#editReaderChoice();
    try {
      await this.api.updateDevice(device.id, sent);
    } catch (error) {
      if (epoch !== this.#editEpoch) return;
      this.editSaving = false;
      const field = refusedField(error, [
        "name",
        "profile",
        ...this.#editPrinterRoles().map(({ field }) => field),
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
      equipment: [],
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
          if (this.#readerIsOffered())
            this.editRefusal = {
              field: "reader",
              code: codeOf(error),
              sentence: equipmentSentence(error, "reader"),
            };
          else this.editError = codeOf(error);
          if (this.#readerIsOffered() && codeOf(error) === "reader.not_found")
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
      ${itemEditLink({
        test: `edit-device-${device.id}`,
        href: devicesAddress(this.profileFilterId, device.id),
        disabled: false,
        content: t("action.edit_dialog"),
        open: (link) => void this.#editFromList(device, this.#rowMenuButton(link)),
      })}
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
    const listFailure = this.#queries.failure("listDevices");
    const profileFor = (device: DeviceRow) =>
      this.deviceProfiles.find(({ id }) => id === device.deviceProfileId);
    const equipment = deviceEquipmentList(
      this.devices,
      profileFor,
      this.pagePrinters,
      this.canManageReaders,
    );
    const columns: DataTableColumn<DeviceRow>[] = [
      {
        key: "name",
        label: t("devices.name"),
        sortValue: (d) => d.label,
        searchValue: (d) => d.label,
        cell: deviceListName,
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
          d.profileRetired ? t("devices.profile_deleted") : (profileFor(d)?.name ?? ""),
        cell: (d) => deviceListProfile(d, profileFor(d)?.name ?? "", this.canChangeProfiles),
      },
      ...equipment.columns,
      {
        key: "battery",
        choosable: "shown",
        label: t("devices.column_battery"),
        sortValue: (d) => d.batteryLevel,
        cell: (d) => deviceBattery(d, this.now, this.pairing?.timeZone).reading,
      },
      {
        key: "lastSeen",
        choosable: "shown",
        label: t("devices.column_last_seen"),
        sortValue: (d) => d.lastSeenAt,
        cell: (d) => deviceLastSeen(d, this.now, this.pairing?.timeZone),
      },
      {
        key: "actions",
        label: t("devices.actions"),
        pinned: "end",
        cell: (d) => this.#deviceActions(d),
      },
    ];
    const table = html`<wt-data-table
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
      .phoneRow=${(d: DeviceRow) =>
        devicePhoneRow(d, profileFor(d), this.canManageReaders, this.now, this.pairing?.timeZone)}
      .rowKey=${(d: DeviceRow) => d.id}
      .rowHref=${(d: DeviceRow) => devicesAddress(this.profileFilterId, d.id)}
      .rowClick=${(d: DeviceRow, opener: HTMLElement) => {
        this.#listRefusals.clear();
        void this.#editFromList(d, opener);
      }}
      .rowClickLabel=${(d: DeviceRow) => fill("devices.edit_title", { name: d.label })}
      .emptyMessage=${this.devicesRead ? t("devices.no_devices") : ""}
      .readError=${
        listFailure
          ? {
              ...dashboardReadError(listFailure.error, t("devices.load_failed")),
              retry: () => this.#readAll(true),
            }
          : undefined
      }
      @wt-filter-change=${(event: CustomEvent<{ filters: Record<string, unknown> }>) => {
        if (this.profileFilterId !== null && event.detail.filters.profile !== this.profileFilterId)
          void this.#url.write({ "devices-profile": null }, true);
      }}
      >${this.#listRefusals.render(
        this.#listRefusal,
        t("action.close"),
        "row-refusal",
      )}</wt-data-table
    >`;
    return html`${table}${equipment.note}`;
  }

  #renderAddButton(): TemplateResult {
    return html`<wt-button
      variant="primary"
      data-test="open-add-device"
      @click=${() => {
        this.#listRefusals.clear();
        this.openAddDevice();
      }}
      >${t("devices.add")}</wt-button
    >`;
  }

  #renderNumberDeny(request: JoinRequestRow): TemplateResult {
    const armed = sameAsk(this.armedDeny, request);
    const label = t(armed ? "printers.join_deny_confirm" : "printers.join_deny");
    return html`<wt-button
      class=${!armed ? "number-deny" : nothing}
      variant=${armed ? "danger" : "secondary"}
      data-test="pair-deny"
      aria-label=${`${label} ${waitingName(request)}`}
      ?disabled=${this.checking || this.denying !== null}
      ?loading=${sameAsk(this.denying, request)}
      @click=${() => void this.#deny(request, true)}
      >${label}</wt-button
    >`;
  }

  #renderWaiting(): TemplateResult | typeof nothing {
    if (this.added !== null) return nothing;
    if (this.pendingJoins.length === 0)
      return !this.deviceAddress ||
        this.addReadError ||
        this.holdStatus === "lapsed" ||
        this.holdStatus === "failed"
        ? nothing
        : html`<p class="waiting" data-test="waiting-empty">
            <wt-spinner decorative></wt-spinner
            >${t(this.hasJoined ? "devices.waiting_more" : "devices.waiting")}
          </p>`;
    const held = this.#hold.holdId !== null;
    return html`<h3 id="waiting-title" class="waiting-title">${t("devices.waiting_title")}</h3>
      <ul
        class="pairing-requests"
        role="list"
        aria-labelledby="waiting-title"
        data-test="waiting-requests"
      >
        ${repeat(
          this.pendingJoins,
          (request) => request.id,
          (request) =>
            pairingRequestCard({
              name: waitingName(request),
              nameTestId: `waiting-row-${request.id}`,
              at: request.createdAt,
              timeTestId: `waiting-asked-${request.id}`,
              now: this.now,
              details: request.returning
                ? html`
                    ${
                      request.returning.name !== request.label
                        ? html`<div>${fill("devices.requested_as", { name: request.label })}</div>`
                        : nothing
                    }
                    <div data-test=${`returning-hint-${request.id}`}>
                      ${returningHint(request.returning)}
                    </div>
                  `
                : nothing,
              actions:
                request.pairingBy && !request.pairingBy.mine
                  ? html`<span class="being-paired" data-test=${`being-paired-${request.id}`}
                      >${fill("devices.being_paired_by", { name: request.pairingBy.name })}</span
                    >`
                  : pairingRequestButtons({
                      requestId: request.id,
                      name: waitingName(request),
                      pairTestId: `pair-${request.id}`,
                      confirmDeny: sameAsk(this.armedDeny, request),
                      denyDisabled: this.checking || this.denying !== null,
                      denying: sameAsk(this.denying, request),
                      pairDisabled: !held || sameAsk(this.denying, request),
                      primaryPair:
                        held && this.pendingJoins.length === 1 && !sameAsk(this.denying, request),
                      onDeny: () => void this.#deny(request, false),
                      onPair: () => void this.#openPair(request),
                    }),
            }),
        )}
      </ul>`;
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
    const failure = this.addReadError;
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
      <wt-help-tooltip
        slot="help"
        mode="help-mode"
        aria-label=${fill("help.badge_label", { part: t("devices.add_title") })}
        guide-href=${guideHref("devices.add-a-device")}
        guide-label=${t("help.guide_link")}
        >${t("devices.add_help")}</wt-help-tooltip
      >
      ${
        failure
          ? dashboardReadNotice(
              failure.error,
              () => this.#readAdd(epoch, this.hasJoined, failure.joins),
              t(failure.joins ? "devices.numbers_load_failed" : "devices.pairing_load_failed"),
            )
          : nothing
      }
      ${
        this.deviceAddress
          ? renderPairInstructions(this.deviceAddress, this.qr, this.holdStatus === "held")
          : failure
            ? nothing
            : renderPairInstructionsLoading(this.#addressRead.view)
      }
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
    if (this.choices === null) {
      const epoch = this.#pairEpoch;
      if (this.choicesReadError)
        return dashboardReadNotice(
          this.choicesReadError.error,
          () => this.#readChoices(request, epoch),
          t("devices.numbers_load_failed"),
        );
      if (this.pairError !== null) return html``;
    }
    return renderPairNumbers(
      request.label,
      this.choices,
      this.#numberRead.view,
      this.checking || sameAsk(this.denying, request),
      (number) => void this.#checkNumber(number),
    );
  }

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
              .options=${this.deviceProfiles.map(({ id, name, formFactor }) => ({
                value: id,
                label: `${name} · ${deviceProfileKindLabel(formFactor)}`,
              }))}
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
      ${
        settings
          ? nothing
          : html`<wt-help-tooltip
              slot="help"
              mode="help-mode"
              aria-label=${fill("help.badge_label", { part: fill("devices.pair_title", { name: waitingName(request) }) })}
              guide-href=${guideHref("devices.no-matching-number")}
              guide-label=${t("help.guide_link")}
              >${t("devices.number_help")}</wt-help-tooltip
            >`
      }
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
            : this.#renderNumberDeny(request)
        }
      </wt-form-actions>
    </wt-modal>`;
  }

  #waitingForPrinters(): boolean {
    return (
      this.printerListsRead.size < 2 &&
      !this.#queries.failing("listPrinters") &&
      !this.#queries.failing("listPagePrinters")
    );
  }

  readonly #printerRead = new FirstListRead(
    this,
    () =>
      this.editing !== null && this.#editPrinterRoles().length > 0 && this.#waitingForPrinters(),
  );

  #renderEditDialog(): TemplateResult | typeof nothing {
    const device = this.editing;
    if (device === null) return nothing;
    const form = this.editForm;
    const epoch = this.#editEpoch;
    const errors = this.#editErrors();
    const own = this.#editOwnErrors();
    const blocked = Object.values(own).some((error) => error !== "");
    const save = this.#editSaveState();
    const profile = this.#editProfile();
    const printers = this.#editPrinterRoles(profile);
    const pending = printers.length > 0 && this.#waitingForPrinters();
    const reader = this.#readerIsOffered(profile);
    const hasPrinter = printers.some(({ role }) => role !== "cash_drawer");
    const equipmentHeading = hasPrinter
      ? t(reader ? "devices.section.printers_and_reader" : "printers.list_title")
      : t("devices.section.equipment");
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
        ${reader && this.readerReadError ? dashboardReadNotice(this.readerReadError.error, this.readerReadError.retry, t("payments.readers_load_failed")) : nothing}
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
        ${
          printers.length > 0 || reader
            ? html`<section
                class="edit-section"
                data-edit-section="equipment"
                aria-labelledby="edit-equipment-heading"
              >
                <h3 id="edit-equipment-heading">${equipmentHeading}</h3>
                ${pending ? firstReadNotice(this.#printerRead.view, readStateCopy(currentLocale()), undefined, true) : nothing}
                ${printers.map((role) => {
                  const loading = this.printerListsRead.size < 2;
                  const options = loading ? [] : this.#printerOptions(role, profile);
                  return html`<div class="printer-field ${pending ? "pending" : ""}">
                    ${pending && this.#printerRead.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
                    <wt-combobox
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
                          : !pending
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
                    ></wt-combobox>
                  </div>`;
                })}
                ${reader ? this.#renderReader(errors.reader) : nothing}
              </section>`
            : nothing
        }
        ${
          profile?.formFactor !== "pos" || this.stations === undefined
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
        .error=${bottomMessage(refusal(this.editError))}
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
    return html`<wt-combobox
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
      ></wt-combobox>
      <p class="hint" data-test="made-here-hint" aria-hidden="true">${hint}</p>`;
  }

  #renderApproved(error: string): TemplateResult | typeof nothing {
    const choices = this.#approvalChoices();
    if (choices.length === 0) return nothing;
    return html`<fieldset
      class="approved-profiles tick-list-full-size"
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
          : html`<p class="error" id="approved-profiles-error" data-test="edit-approved-error">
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
    const printers =
      this.#queries.failure("listPrinters") ?? this.#queries.failure("listPagePrinters");
    const profiles = this.#queries.failure("listDeviceProfiles");
    const numbers = this.#queries.failure("joinRequests");
    const pairing = this.#queries.failure("pairingMode");
    const related = this.#queries.failing("listDevices")
      ? undefined
      : (printers ?? profiles ?? numbers ?? pairing ?? this.#queries.failure("listStations"));
    const subject = printers
      ? "equipment.printers_load_failed"
      : profiles
        ? "device_profiles.load_failed"
        : numbers
          ? "devices.numbers_load_failed"
          : pairing
            ? "devices.pairing_load_failed"
            : "devices.stations_load_failed";
    return html`
      <div class="heading">
        <h1 tabindex="-1">${t("devices.title")}</h1>
        ${this.#renderAddButton()}
      </div>

      ${related ? dashboardReadNotice(related.error, () => this.#readAll(true), t(subject)) : nothing}
      <section data-test="devices-panel">${this.#renderDevicesTable()}</section>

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
