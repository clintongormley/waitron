import type { LiveData } from "./live-data.js";
import type { LitElement, TemplateResult, nothing } from "lit";
import type { Ref } from "lit/directives/ref.js";
import type { DashboardRequest } from "./request.js";

// The contract a dashboard module UI fills to contribute to the dashboard. A module hands the app
// one DashboardContribution; the app validates its nav groups, registers its strings, and mounts
// what it contributes. It names no concrete module.

/** A dashboard nav-group id; the app validates each contributed screen's group against its own
 * known ids. */
export type NavGroupId = string;

export type PermissionSignInTitle =
  | "permission_sign_in.cloud"
  | "permission_sign_in.install_certificate"
  | "permission_sign_in.replace_certificate"
  | "permission_sign_in.read_certificate"
  | "permission_sign_in.certificate"
  | "permission_sign_in.filing"
  | "permission_sign_in.print"
  | "permission_sign_in.replace"
  | "permission_sign_in.save"
  | "permission_sign_in.end_safe_mode"
  | "permission_sign_in.open_page"
  | "permission_sign_in.keep_tip"
  | "permission_sign_in.refund"
  | "permission_sign_in.delete_menu"
  | "permission_sign_in.devices"
  | "permission_sign_in.refund_booking"
  | "permission_sign_in.keep"
  | "permission_sign_in.disk"
  | "permission_sign_in.check_payment"
  | "permission_sign_in.record_outcome"
  | "permission_sign_in.go_live"
  | "permission_sign_in.go_back";

export interface DashboardPermissionContinuation {
  snapshot(): { accountGeneration: number; authenticated: boolean; permissions: readonly string[] };
  subscribe(
    listener: (snapshot: ReturnType<DashboardPermissionContinuation["snapshot"]>) => void,
  ): () => void;
  signIn(input: {
    permission: string;
    signal: AbortSignal;
    handOver?: DashboardHandOver;
    title: PermissionSignInTitle;
  }): Promise<"signed-in" | "stopped">;
  /** The value handed over by the last completed sign-in when its key is `key`, given once and
   * only while the account signed in holds the permission that sign-in asked for. */
  takeHandOver(key: string): unknown;
}

/** What a screen carries across an in-place sign-in to the screen that replaces it. The sign-in's
 * leave check skips the `draft` scope, so the screen carries that scope's text in `value` itself. */
export interface DashboardHandOver {
  key: string;
  value: unknown;
  draft?: object;
}

/** Signs in for `permission` in place. The shell owns the sign-in: a submitted sign-in can take
 * the asking screen off the page, so the screen passes no signal of its own that leaving would
 * abort. */
export function signInInPlace(
  continuation: DashboardPermissionContinuation,
  permission: string,
  title: PermissionSignInTitle,
  handOver?: DashboardHandOver,
): Promise<"signed-in" | "stopped"> {
  return continuation.signIn({ permission, title, signal: new AbortController().signal, handOver });
}

type Names = Record<string, string>;
export interface ModuleNameEditor {
  review(names: Names): { reviewedNames?: unknown };
  render(
    languages: string[],
    name: string,
    names: Names,
    busy: boolean,
    change: (names: Names) => void,
    error: (language: string) => string,
  ): TemplateResult;
}
export type ModuleNameTranslations = (
  host: LitElement,
  kind: "image" | "adjustment_reason",
  id: string | undefined,
  original: Names,
  languages: string[],
  draftParent?: object,
) => ModuleNameEditor;

/** What a contributed screen is handed at construction. */
export interface DashboardModuleContext {
  nameTranslations?: ModuleNameTranslations;
  guestBooking?: true;
  taxWindow?(): Promise<TaxWindow>;
  request: DashboardRequest;
  liveData?: LiveData;
  renderPanel?: DashboardPanelRenderer;
  permissionContinuation?: DashboardPermissionContinuation;
  /** The enabled modules' Calendar views the person may read, ordered by `order`, each with whether
   * the person holds its `requiresPermission`. */
  calendarViews?: readonly CalendarViewEntry[];
  calendarPainter?: readonly DashboardCalendarPainter[];
  invoicePreviewHref?(issueDay: string, saleId: string): string | undefined;
}

export type DashboardPanelRenderer = (
  panel: string,
  subject: { id: string; name: string },
) => TemplateResult | null;

/** An alternate view of the same week or special day in a contributed editor. */
export interface DashboardCalendarPainter {
  show?(
    request: DashboardRequest,
    departmentId: string,
    days: readonly {
      date: string;
      open: readonly { startsAt: string; endsAt: string }[];
      weekday: number;
      dayCutover: string;
      seasonId: string | null;
      specialDay: { id: string; storedDate?: string } | null;
    }[],
  ): Promise<{
    periods: readonly {
      id: string;
      name: string;
      colour: import("@waitron/shared").CalendarColour;
    }[];
    ranges: readonly (readonly {
      periodId: string;
      startsAt: string;
      endsAt: string;
      detail?: string;
    }[])[];
  }>;
  order: number;
  id: string;
  labelKey: string;
  readPermission: string;
  path(target: {
    kind: "season" | "special-day";
    id: string;
    month: string;
    departmentId?: string;
    date?: string;
  }): string;
}

/** A mounted screen instance: the app calls render() to paint it. */
export interface DashboardScreenHandle {
  render(readOnly?: boolean): TemplateResult;
  /** Scopes this navigation may release; undefined protects every scope. */
  navigationScopes?(destination: URL): readonly object[] | undefined;
  /** True refuses navigation. A promise delays the leave decision until the write settles. */
  blocksNavigation?(): boolean | Promise<void>;
}

/** Where a contributed screen sits in the nav, and the permission that opens it. */
export interface DashboardScreenPlacement {
  id: string;
  navLabelKey: string;
  group: NavGroupId;
  order: number;
  icon?: string;
  requiresPermission: string;
  readPermission?: string;
  viewQueryKeys?: readonly string[];
}

/** A contributed screen: where it sits and how it is built. */
export interface DashboardFurtherScreen {
  screen: DashboardScreenPlacement;
  create(ctx: DashboardModuleContext): DashboardScreenHandle;
}

/** What the Calendar hands a module's view. */
export interface CalendarViewHost {
  /** Keep the same editor and draft while changing department. */
  pickDepartment(department: string): void;
  closePainter(): void;
  otherPainter(
    kind: "season" | "special-day",
    id: string,
    departmentId?: string,
  ): readonly { id: string; label: string; open?: () => void }[] | undefined;
  /** The month the Calendar is showing, YYYY-MM. */
  month: string;
  /** The venue business date, YYYY-MM-DD. Empty while opening hours load. */
  today?: string;
  /** The address's `<key>/<value>` pairs after `view/<id>`. */
  params: Readonly<Record<string, string>>;
  canWrite: boolean;
  /** Opens a contributed view or an Opening hours view (`hours`, `season`, or `special-day`).
   *  Pass `replace` to update the current address without adding a history entry. */
  open(view: string, params: Record<string, string>, options?: { replace?: boolean }): void;
}

/** The Calendar's own address view words, which no module view may take; `hours` is how a view
 * asks to return to Opening hours, and `week` is the Week's. */
export const CALENDAR_OWN_VIEW_IDS: readonly string[] = [
  "year",
  "month",
  "season",
  "special-day",
  "date",
  "calendar",
  "hours",
  "week",
];

/** A static destination inside a page. Its parent must be readable as well as any child gate. */
export interface DashboardSearchDestination {
  kind?: undefined;
  id: string;
  screen: string;
  labelKey: string;
  path: string;
  requiresPermission?: string;
  readPermission?: string;
}

export interface DashboardSettingCandidate {
  id: string;
  label: string;
  path: string;
}

export interface DashboardSettingSearchDestination {
  requiresGuestBooking?: boolean;
  kind: "setting";
  id: string;
  screen: string;
  labelKey: string;
  locationKey: string;
  requiresPermission?: string;
  readPermission?: string;
  resolve(ctx: DashboardModuleContext): Promise<readonly DashboardSettingCandidate[]>;
}

/** A view a module adds to the Calendar (the Opening hours screen) beside Opening hours. */
export interface DashboardCalendarView {
  /** Opened for a saved season or special day, outside the Calendar tabs and search. */
  painterOnly?: boolean;
  searchDestinations?: readonly {
    id: string;
    labelKey: string;
    params: Readonly<Record<string, string>>;
  }[];
  /** The address's view name; unique, and none of the Calendar's own view words. */
  id: string;
  labelKey: string;
  order: number;
  sidebar?: { group: NavGroupId; order: number };
  /** Set false when the tab chooses its own default date. */
  carryMonthOnTab?: boolean;
  requiresPermission: string;
  readPermission?: string;
  create(ctx: DashboardModuleContext, host: CalendarViewHost): DashboardScreenHandle;
}

/** A Calendar view as the app hands it on: the view, and whether the person may change it. */
export interface CalendarViewEntry {
  view: DashboardCalendarView;
  canWrite: boolean;
}

export type TaxDetails = { legalName: string; taxId: string };
export interface TaxWindow {
  taxRefusal?(error: unknown): { field: keyof TaxDetails; message: string } | undefined;
  wasSignInCancelled?(error: unknown): boolean;
  saved: TaxDetails;
  mode: "preparation" | "live" | "demo";
  labels: { name: string; live: string; note: string; continue: string };
  save(
    body: TaxDetailsSave,
    signal: AbortSignal,
    installed?: () => Promise<boolean>,
  ): Promise<unknown>;
}

export type TaxDetailsSave = TaxDetails & {
  expected: TaxDetails;
  certificate?: { pfxBase64: string; passphrase: string; expectedRevision: string | null };
};

/** A Venue settings tab key; the app validates each contributed panel's tab against its own list. */
export type SettingsTabId = string;

export type VenueConnectionFailure = (failed: boolean, retry: () => Promise<unknown>) => void;

/** A panel a module adds to a Venue settings tab. The page owns the h1. */
export interface DashboardSettingsPanel {
  /** Unique across core and module panels. */
  id: string;
  tab: SettingsTabId;
  /** Core panels count as 0 and come first on a tie. */
  order?: number;
  requiresPermission: string;
  readPermission?: string;
  create(ctx: DashboardModuleContext): {
    changeTaxDetails?(): void;
    render(readOnly?: boolean, onConnectionFailure?: VenueConnectionFailure): TemplateResult;
  };
}

export interface CollectionDraft {
  address?: string;
  enabled: boolean;
  zoneId: string | null;
  preparationMinutes: number;
  intervalMinutes: number;
  limit: number;
}

export interface CollectionView {
  doc: CollectionDraft;
  revision: number;
  counters: readonly { id: string; name: string; departmentName: string }[];
  periods: readonly { period: string; menu: string; startsAt: string; endsAt: string }[];
}

export interface CollectionProvider {
  read(): Promise<CollectionView>;
  watch(publish: (view: CollectionView | null, error?: unknown) => void): () => void;
  save(doc: CollectionDraft, expectedRevision: number): Promise<void>;
}

/** `unknown` when the address may not be read, or its read fails. */
export type TableCodesAddress = "ready" | "disconnected" | "not_ready" | "unknown";

export type TableOrderingMode = "off" | "on";

/** A till or handheld that takes orders and serves the zone. */
export interface TableCodesDevice {
  id: string;
  name: string;
  /** Its device profile's name. */
  profile: string;
}

export interface TableCodesZone {
  departmentId: string;
  id: string;
  name: string;
  mode: TableOrderingMode;
  phonePayment: boolean;
  paidBeforeSending: boolean;
  /** The tables on the zone's floor plan, not the codes a sheet prints. */
  tableCount: number;
  /** The zone's hours on the current business day, in day order; empty when it is closed. */
  hours: readonly { startsAt: string; endsAt: string }[];
  /** The devices that can accept this zone's orders. */
  devices: readonly TableCodesDevice[];
  /** The one of `devices` chosen to accept them, kept while the zone is off; null is any till. */
  deviceId: string | null;
}

export interface TableCodesView {
  address: TableCodesAddress;
  publicAddressUrl?: string;
  zones: readonly TableCodesZone[];
}

export interface ZonePhoneSettings {
  tableOrdering?: TableOrderingMode | null;
  phonePayment?: boolean | null;
  approveEveryOrder?: boolean | null;
  orderDeviceIds?: string[] | null;
}

export interface DepartmentPhone {
  phoneOrders: boolean;
  phonePayment: boolean;
  approveEveryOrder: boolean;
  approvalDishes: number;
  approvalCents: number;
  orderDeviceIds: string[];
}

export interface DepartmentPhoneDraft {
  attempted?: boolean;
  refusal?: {
    field: keyof DepartmentPhone | keyof ZonePhoneSettings;
    zoneConflict?: boolean;
    zoneId?: string;
    message: string;
  };
  phone: DepartmentPhone;
  zones: readonly (ZonePhoneSettings & { id: string; name: string; tablePayFirst: boolean })[];
}

export interface TableCodesAvailability {
  card: boolean;
  email: boolean;
}

export interface TableCodesTable {
  id: string;
  label: string;
}

/** A printer that prints on receipt paper. */
export interface TableCodesPrinter {
  id: string;
  name: string;
  paperWidth: "58mm" | "80mm";
}

export interface TableCodesProvider {
  /** Publishes null on a failed read. The returned function stops the watch and its deliveries. */
  watch(publish: (view: TableCodesView | null, error?: unknown) => void): () => void;
  /** Each zone's tables in number order; null when the box has no online address. */
  readCodes(
    zoneIds: readonly string[],
  ): Promise<readonly { zoneId: string; tables: readonly TableCodesTable[] }[] | null>;
  /** Asks the box for the codes again and prints one sheet, or nothing. `tables` names some of the
   *  zone's tables; without it, all are printed. */
  print(
    zones: readonly { zoneId: string; tables?: readonly string[] }[],
  ): Promise<"printed" | "no_address" | "no_tables">;
  /** Every receipt printer that is switched on. */
  readPrinters(): Promise<readonly TableCodesPrinter[]>;
  /** Queues a label per table, in the order given, and answers how many: 0 with no online address. */
  printOn(printerId: string, tableIds: readonly string[]): Promise<number>;
  /** Ends the printed codes of the tables with these ids. */
  replace(tableIds: readonly string[]): Promise<void>;
  /** Publishes null on a failed read. The returned function stops the watch and its deliveries. */
  watchAvailability(
    publish: (availability: TableCodesAvailability | null, error?: unknown) => void,
  ): () => void;
}

export interface MenuPeriodUsage {
  periodId: string;
  label: string;
  menuId: string;
  staffMenuIds: readonly string[];
  onlineMenuId?: string;
  href?: string;
}

export interface MenuPeriodUsageProvider {
  /** Publishes null on a failed read. The returned function stops the watch and its deliveries. */
  watch(publish: (rows: readonly MenuPeriodUsage[] | null, error?: unknown) => void): () => void;
}

/** A payment a booking received before its day, as its current document reads. */
export interface DashboardBookingPayment {
  note?: string;
  place:
    | "outside_waitron"
    | { id: string; name: string; opening: "waiting" | "failed" | "unknown" | "done" };
  saleId: string;
  documentSaleId: string;
  invoiceNumber: string;
  /** `YYYY-MM-DD`. */
  issuedOn: string;
  total: string;
  kind: "ticket" | "full";
  /** No bill holds it and its correctives leave something. */
  waiting: boolean;
  /** What its correctives leave, while it is waiting. */
  left: string | null;
  /** What a No-show, Cancel or Refund… recorded for it; `on` is `YYYY-MM-DD`. */
  outcome:
    | { kind: "kept"; on: string; place?: never }
    | {
        kind: "given_back";
        note?: string;
        on: string;
        place:
          "outside_waitron" | { name: string; opening: "waiting" | "failed" | "unknown" | "done" };
      }
    | null;
  /** While it is waiting, whether its corrective would be emailed to the guest, printed on the
   * named venue printer, or go neither way (`none`); null when it is not waiting. */
  correctiveGoes: "email" | { kind: "print"; printer: string } | "none" | null;
  /** The bill that took it off, by its table's name (null when it names none), with what has gone
   * back from it there: `refunded` in cash, `refundedOutside` outside Waitron. */
  usedOn: {
    table: string | null;
    countsOnOpenBill?: true;
    refunded?: string;
    refundedOutside?: string;
  } | null;
}

/** A booking as the server's search for a customer answers it. */
export interface DashboardCustomerBooking {
  businessDay?: string;
  id: string;
  /** The venue's own calendar day and wall-clock time. */
  bookingDate: string;
  bookingTime: string;
  partySize: number;
  contactName: string;
  contactPhone: string | null;
  notes: string | null;
  tables: { id: string | null; name: string }[];
  tabId: string | null;
  status:
    | "booked"
    | "seated"
    | "completed"
    | "no_show"
    | "cancelled"
    | "requested"
    | "declined"
    | "withdrawn"
    | "missed";
  /** The instant it is late from, as Bookings' own list gives it; null unless booked. */
  lateAt?: string | null;
  payments: DashboardBookingPayment[];
}

/** What a page gives the bookings it shows, and is told by them. */
export interface CustomerBookingsHost {
  /** The page. It draws `windows` in its own shadow root and is redrawn when they change. */
  element: LitElement;
  /** The bookings as the page last read them. */
  bookings(): readonly DashboardCustomerBooking[];
  /** A booking changed: the page reads again. */
  changed(): Promise<void>;
  /** Edit… was pressed: the page writes its address, then calls `open`. */
  open(id: string): void;
  /** The window of the booking `id` closed: the page puts its address back. */
  closed(id: string): void;
  /** The control a window hands focus back to has gone. */
  focusLost(): void;
}

/** Bookings on a page that is not the module's own. */
export interface CustomerBookingsView {
  refreshBooking(id: string): Promise<DashboardCustomerBooking>;
  /** The booking's ⋮, or `nothing` when it has no action left. */
  menu(booking: DashboardCustomerBooking): TemplateResult | typeof nothing;
  /** A line for each payment, and what became of it. In a table its parts are
   * `booking-payment-line` and `booking-payment-word`. */
  payments(booking: DashboardCustomerBooking): TemplateResult[];
  /** Its party, such as "4 guests". */
  guests(booking: DashboardCustomerBooking): string;
  status(booking: DashboardCustomerBooking): string;
  /** Its address on the module's page, or undefined when that page would not open it. */
  href(booking: DashboardCustomerBooking): string | undefined;
  /** Opens the window that changes a booking still to come, or the facts of any other. Rejects
   * with the server's refusal when the booking has to be read and cannot be. */
  open(id: string): Promise<void>;
  /** Closes what `open` opened, or is still reading. */
  close(): void;
  /** What the page says of the last action, or null. */
  refusal(): string | null;
  clearRefusal(): void;
  loadFailure(): string;
  tableFailure(): { error: unknown; subject: string; retry: () => Promise<void> } | undefined;
  /** Everything the bookings open, drawn once in the page. */
  windows(): TemplateResult;
}

export type PublicPageLocale = "eu-ES" | "en" | "es" | "gl-ES" | "ca-ES" | "ca-ES-valencia";

/** What the certificate's row on the Go live page is drawn from. */
export interface GoLiveCertificateRowState {
  /** As the box's answer carries it: the tax module's own. */
  certificate: unknown;
  legalName: string;
  taxId: string;
  /** Why the last run failed, with the tax ID and the certificate of its press. */
  failure?: {
    error: { code: string; params: object };
    pressed?: {
      taxId: string;
      certificateRevision?: string | null;
      /** The tax agency has accepted that certificate for that tax ID since. */
      certificateAccepted?: true;
    };
  };
  busy: boolean;
  /** What `readAgain` was last given, until the page is next pressed. */
  installed: boolean;
  /** The window closed and the saved details may have changed; `installed` says whether a Save put
   * in a certificate. Settles once the answer is drawn, with the focus on the heading if it was
   * lost: a button that is still there then takes it. */
  readAgain(installed: boolean): Promise<void>;
  /** The window could not be opened. */
  openFailed(error: unknown): void;
  /** The window is open. */
  opened(): void;
}

/** The certificate's row and the window for the tax details and the certificate. Keep it in one
 * place on the page, with a null certificate too: its window closes when it goes. */
export interface GoLiveCertificateRow extends HTMLElement {
  /** `button` gets the focus back. Settles once the window is open, or cannot be. */
  open(step: "details" | "file", button: HTMLElement): Promise<void>;
}

/** The tax module's part of the Go live page. */
export interface GoLiveCertificate {
  /** The main button's word while there is no certificate Go live can use. */
  needed(state: GoLiveCertificateRowState): string | undefined;
  render(state: GoLiveCertificateRowState, part: Ref<GoLiveCertificateRow>): TemplateResult;
}

interface DashboardContributionBase {
  module: string; // == the server descriptor name
  strings: { en: Record<string, string>; es: Record<string, string> };
  /** Mounted, listed, searched and permission-gated exactly as `screen` is. */
  moreScreens?: readonly DashboardFurtherScreen[];
  settingsPanels?: readonly DashboardSettingsPanel[];
  goLiveCertificate?: { create(ctx: DashboardModuleContext): GoLiveCertificate };
  calendarViews?: readonly DashboardCalendarView[];
  calendarPainter?: readonly DashboardCalendarPainter[];
  collection?: {
    available: boolean;
    readPermission: string;
    editPermission: string;
    create(ctx: DashboardModuleContext, departmentId?: string): CollectionProvider;
  };
  tableCodes?: {
    available: boolean;
    requiresPermission: string;
    create(ctx: DashboardModuleContext): TableCodesProvider;
  };
  /** What stopped Go live, where the cause is the module's own. `clause` starts in lower case and may
   * hold `{taxId}`, `{legalName}`, a name in `values`, and `[alone|after "because"]`. */
  goLiveCause?(
    error: { code: string; params: object },
    when: "before" | "failed",
  ):
    | {
        clause: string;
        values?: Readonly<Record<string, string>>;
        action?: "start_again" | "change_details";
      }
    | undefined;
  menuPeriodUsage?: {
    readPermission: string;
    editPermission: string;
    create(ctx: DashboardModuleContext, canEdit: boolean): MenuPeriodUsageProvider;
  };
  /** For a page that shows bookings beside other visits. Create it once the page is connected. */
  customerBookings?: {
    requiresPermission: string;
    create(ctx: DashboardModuleContext, host: CustomerBookingsHost): CustomerBookingsView;
  };
  searchDestinations?: readonly (DashboardSearchDestination | DashboardSettingSearchDestination)[];
  publicPages?: readonly {
    path: string;
    create(ctx: { request: DashboardRequest; locale: PublicPageLocale }): DashboardScreenHandle;
  }[];
}

/** One module's dashboard contribution. */
export type DashboardContribution = DashboardContributionBase &
  (DashboardFurtherScreen | { screen?: undefined; create?: undefined });

/** The contribution's own screen, if it brings one, then its further screens. */
export function contributedScreens(c: DashboardContribution): readonly DashboardFurtherScreen[] {
  const own: DashboardFurtherScreen[] = c.screen === undefined ? [] : [c];
  return [...own, ...(c.moreScreens ?? [])];
}
