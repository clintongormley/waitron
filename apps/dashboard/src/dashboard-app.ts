import { QueryController } from "@waitron/dashboard-kit";
import { departmentPanel } from "./dashboard-app-department-panel.js";
import "./dashboard-app-booking-share.js";
import { ApprovalCount } from "./approval-count.js";
import * as safeMode from "./dashboard-app-safe-mode.js";
import {
  CORE_SCREENS,
  REPORT_SCREENS,
  UNLISTED_SCREENS,
  DEFAULT_CORE_SCREENS,
  type ScreenId,
} from "./core-screens.js";
import { switchHintStyles } from "./widgets/switch-hint.js";
import type { SafeModePart } from "@waitron/shared";
import * as restart from "./restart-dialog.js";
import {
  closePhoneWindow,
  openOnPhone,
  registerPhoneActions,
} from "@waitron/ui/src/open-on-phone.js";
import {
  PHONE_HEADING,
  PHONE_NETWORK,
  PHONE_NO_ADDRESS,
} from "@waitron/shared/src/i18n/link-labels.js";
import "@waitron/ui/src/guide-sheet.js";
import { captureGuideLink } from "@waitron/ui/src/guide-page-href.js";
import "./widgets/recovery-pack-dialog.js";
import "./widgets/still-to-do.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./widgets/dashboard-read-notice.js";
import "./widgets/fresh-sign-in-dialog.js";
import "./widgets/about-dialog.js";
import {
  captureAppLinks,
  encodePathSegment,
  LeaveController,
  ListRefusalActions,
  navigationGuardFor,
  type LeaveReason,
} from "@waitron/ui";
import {
  boxStatusAddress,
  clearedDayAddress,
  dashboardPath,
  invoicePreviewHref,
  movedDashboardPage,
  overviewNav,
  pathScreen,
  removeOldInvitationDetails,
  translationsNav,
  dishVariantsEditor,
} from "./navigation.js";
import { openProfileDevices } from "./device-profile-used-by.js";
import { mayOpenRule, type AccessRule } from "./access-rule.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { keyed } from "lit/directives/keyed.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import {
  baseStyles,
  belongsToComposition,
  iconButtonStyles,
  ThemeChoiceController,
  applyThemePick,
  THEME_SELECTED_EVENT,
  themeLabelsPerLocale,
  trackIconTooltip,
  UrlStateController,
  VenueLogoController,
  reportVenueLogoFailure,
  reportVenueLogoLoaded,
  setHelpMode,
  type WtInput,
  type WtToast,
} from "@waitron/ui";
import {
  popupPlacement,
  setPopupPosition,
  watchPopupAnchor,
} from "@waitron/ui/src/popup-helpers.js";
import {
  isCalendarDate,
  isDashboardPath,
  FALLBACK_LOCALE,
  resolveActiveLocale,
  type LegalAbout,
} from "@waitron/shared";
import { navMatches, destinationMatches, type NavSearchDestination } from "./nav-search.js";
import { accountMenu, accountMenuStyles } from "./account-menu.js";
import { captureBoxScreenLink, goLiveLinks, goLivePage } from "./go-live-way-in.js";
import { sidebarHeadingStyles } from "./sidebar-heading-styles.js";
import { dashboardAppStyles } from "./dashboard-app.styles.js";
import { DRAWER_BREAKPOINT, FOLDED_BY_DEFAULT, readStoredFold, storeFold } from "./sidebar-fold.js";
import { collectSearchDestinations, validSearchDestinationPath } from "./nav-destinations.js";
import { departmentReceiptSearchDestinations } from "./department-receipt-setting-search.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-toast.js";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-stop-screen.js";
import "@waitron/ui/src/components/wt-help-switch.js";
import "@waitron/ui/src/components/wt-powered-by.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { currentLocale, pickLocale, setLocale, t, fill } from "./i18n/t.js";
import { openTaxWindow } from "./tax-window.js";
import { codeOf, codeMessage } from "./i18n/codes.js";
import { applyVenueTheme, readVenueTheme, setContentLanguages } from "@waitron/ui";
import "@waitron/ui/src/components/wt-waitron-lockup.js";
import { DashboardQueries } from "./api/query-controller.js";
import { createSessionEpoch, type SessionEpoch } from "./session-signals.js";
import { consumePermissionReturn, PermissionContinuation } from "./permission-continuation.js";
import { diag } from "./diagnostics.js";
import type { DashboardProblemReport } from "./problem-report.js";
import "./problem-report.js";
import { signalAcceptedPasskeys } from "./passkey-signals.js";
import type { StringKey } from "./i18n/strings.js";
// Modules are mounted generically from the browser-safe registry, never named here. `tKit` is the
// kit's untyped resolver: a module's label keys are not in the app's `StringKey` union.
import {
  CALENDAR_OWN_VIEW_IDS,
  contributedScreens,
  registerCatalogue,
  signInInPlace,
  t as tKit,
  type CalendarViewEntry,
  type DashboardCalendarView,
  type DashboardFurtherScreen,
  type DashboardRequest,
  type DashboardModuleContext,
  type TableCodesProvider,
  type MenuPeriodUsageProvider,
  type DashboardSettingSearchDestination,
  type DashboardScreenHandle,
  type DashboardScreenPlacement,
  type DashboardSettingsPanel,
  type NavGroupId,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { LocaleChangeController } from "./state/locale-controller.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-theme-chooser.js";
import "@waitron/ui/src/components/wt-demo-bar.js";
import "./screens/login-screen.js";
import "./screens/venue-zone-repair.js";
import "./screens/profile-screen.js";
import type { ProfileScreen } from "./screens/profile-screen.js";
import "./screens/my-schedule-screen.js";
import "./widgets/my-hours-panel.js";
import "./screens/dashboard-overview-screen.js";
import "./screens/dashboard-sales-screen.js";
import "./screens/handover-intervals-screen.js";
import "./screens/vat-return-screen.js";
import "./screens/tax-office-screen.js";
import "./screens/orders-screen.js";
import { customerBookingsFor } from "./screens/find-customer-screen.js";
import type { AlertDestination } from "./widgets/alert-format.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "./widgets/first-list-read.js";
import { renderSettingSearch, type SettingSearchState } from "./widgets/setting-search-dialog.js";
import "./screens/staff-screen.js";
import "./screens/access-roles-screen.js";
import { AccessRoleAddress } from "./screens/access-role-address.js";
import "./screens/products-screen.js";
import "./screens/modifiers-screen.js";
import "./screens/menus-screen.js";
import "./screens/set-menus-screen.js";
import { UnitsAddress } from "./screens/units-address.js";
import "./screens/units-screen.js";
import { CoursesAddress } from "./screens/courses-address.js";
import { StaffAddress } from "./screens/staff-address.js";
import "./screens/ways-to-order-dialog.js";
import "./screens/table-codes-page.js";
import "./screens/courses-screen.js";
import "./screens/department-receipt-editor.js";
import "./screens/appearance-screen.js";
import "./screens/content-languages-screen.js";
import { VENUE_SETTINGS_TABS, TAB_LABELS } from "./screens/venue-settings-screen.js";
import type { VenueSettingsPanel, VenueSettingsTab } from "./screens/venue-settings-screen.js";
import { CORE_SETTINGS_PANELS, coreSettingsPanels } from "./screens/venue-settings-panels.js";
import { teamNav, renderApprovals, mayApproveHours } from "./dashboard-app-team.js";
import "./screens/purchases-screen.js";
import "./screens/devices-screen.js";
import "./screens/printers-screen.js";
import { readerSettingSearchDestinations } from "./reader-setting-search.js";
import { deviceProfileSettingSearchDestinations } from "./device-profile-setting-search.js";
import { deviceSettingSearchDestinations } from "./device-setting-search.js";
import { printerSettingSearchDestinations } from "./printer-setting-search.js";
import "./screens/floor-plan-editor.js";
import { clearStructureAddress } from "./screens/menu-section-address.js";
import { clearCustomerStyle } from "./screens/menu-window-address.js";
import "./screens/device-profiles-screen.js";
import "./screens/diagnostics-screen.js";
import "./screens/box-status-screen.js";
import "./screens/backup-screen.js";
import "./screens/servers-screen.js";
import type { ServersScreen } from "./screens/servers-screen.js";
import "./screens/cloud-services-screen.js";
import "./screens/email-screen.js";
import "./screens/demo-printer-screen.js";
import "./screens/payments-screen.js";
import "./screens/modules-screen.js";
import "./screens/alerts-screen.js";
import "./widgets/alerts-bell.js";
import type { AlertsBell } from "./widgets/alerts-bell.js";
import { AlertArrivals } from "./state/alert-arrivals.js";
import { goToLabel, markAlertHandled } from "./widgets/alert-format.js";
import { BackupDownloadNotice } from "./widgets/backup-download-notice.js";
import { noticeButton } from "./widgets/download-notice.js";
import { MonthDownloadNotice } from "./widgets/month-download-notice.js";
import {
  alertToastStyles,
  alertToastView,
  nextAlertToast,
  type AlertToastNotice,
} from "./widgets/alert-toast.js";
import type { DashboardApi } from "./api/client.js";
import type { TradingAdmissionView } from "./api/venue-api.js";
import type { AlertView, AlertsResponse, DiskStopResponse } from "./api/servers-api.js";
import type { MonthDownloadDto } from "./api/reporting-api.js";
import { startBrowserDownload, type StartDownload } from "./tax-office-download.js";
import {
  consumeGoogleLoginPreference,
  rememberSuccessfulLogin,
  type LoginMethod,
  type PendingLoginPreference,
} from "./login-preference.js";

/** When this tab last reloaded because its box no longer runs the venue. Such a box serves its own
 * page at every dashboard address, so a reload that comes back to the dashboard within the window
 * means something else serves these files, and reloading again would loop. */
const BOX_REPLACED_RELOAD_KEY = "waitron-box-replaced-reload";
const BOX_REPLACED_RELOAD_WINDOW_MS = 60_000;

type ScreenRule = AccessRule & { screen: ScreenId };
type NavItem = ScreenRule & { labelKey: StringKey; order: number; icon?: string };
export type NavGroup = {
  id: NavGroupId;
  headerKey?: StringKey;
  icon: string;
  items: NavItem[];
};
type NavPage = {
  screen: ScreenId;
  label: string;
  calendarView?: string;
  icon?: string;
};
const navPageKey = (page: NavPage) => navKey(page.screen, page.calendarView);
const navKey = (screen: ScreenId, calendarView?: string): string =>
  calendarView === undefined ? screen : `${screen}-${calendarView}`;

const NAV_GROUPS: NavGroup[] = [
  overviewNav,
  {
    id: "reports",
    headerKey: "nav.group.reports",
    icon: "section-reports",
    items: [
      { screen: "sales", labelKey: "nav.sales", order: 10 },
      { screen: "orders", labelKey: "nav.orders", order: 20, everyone: true },
      {
        screen: "invoices",
        labelKey: "nav.invoices",
        order: 30,
        requiresPermission: "invoice.inspect",
      },
      {
        screen: "check-card-payments",
        labelKey: "nav.check_card_payments",
        order: 50,
        requiresPermission: "hardware.manage",
        orPermission: "sale.refund",
      },
      {
        screen: "vat-return",
        labelKey: "nav.vat_return",
        order: 60,
        requiresPermission: "report.export",
      },
    ],
  },
  teamNav,
  {
    id: "menu",
    headerKey: "nav.group.menu",
    icon: "section-menu",
    items: [
      { screen: "products", labelKey: "nav.products", order: 10 },
      { screen: "menus", labelKey: "nav.menus", order: 20, requiresPermission: "menu.manage" },
      {
        screen: "set-menus",
        labelKey: "nav.set_menus",
        order: 30,
        requiresPermission: "menu.manage",
      },
      { screen: "extras", labelKey: "extras.title", order: 40, requiresPermission: "menu.manage" },
      {
        screen: "options",
        labelKey: "options.title",
        order: 50,
        requiresPermission: "menu.manage",
      },
      translationsNav,
      { screen: "courses", labelKey: "nav.courses", order: 70, requiresPermission: "venue.view" },
      { screen: "units", labelKey: "nav.units", order: 80 },
    ],
  },
  {
    id: "operations",
    headerKey: "nav.group.operations",
    icon: "section-operations",
    items: [
      {
        screen: "venue-settings",
        labelKey: "nav.venue_settings",
        order: 100,
        orPermission: "system.manage",
      },
      {
        screen: "appearance",
        labelKey: "nav.appearance",
        order: 90,
        requiresPermission: "venue.view",
      },
    ],
  },
  {
    id: "hardware",
    headerKey: "nav.group.hardware",
    icon: "section-hardware",
    items: [
      { screen: "devices", labelKey: "nav.devices", order: 10 },
      { screen: "printers", labelKey: "nav.printers", order: 20 },
      {
        screen: "payments",
        labelKey: "nav.payments",
        order: 30,
        requiresPermission: "hardware.manage",
      },
      { screen: "device-profiles", labelKey: "nav.device_profiles", order: 40 },
    ],
  },
  {
    id: "purchasing",
    headerKey: "nav.group.purchasing",
    icon: "section-purchasing",
    items: [
      {
        screen: "purchases",
        labelKey: "nav.purchases",
        order: 10,
        requiresPermission: "purchase.manage",
      },
    ],
  },
  {
    id: "configuration",
    headerKey: "nav.group.configuration",
    icon: "section-system",
    items: [
      {
        screen: "box-status",
        labelKey: "nav.box_status",
        order: 10,
        requiresPermission: "system.manage",
      },
      { screen: "backup", labelKey: "nav.backup", order: 20, requiresPermission: "system.manage" },
      { screen: "servers", labelKey: "nav.servers", order: 30, requiresPermission: "node.manage" },
      { screen: "cloud", labelKey: "nav.cloud", order: 40, requiresPermission: "system.manage" },
      { screen: "email", labelKey: "nav.email", order: 50, requiresPermission: "person.manage" },
      {
        screen: "modules",
        labelKey: "nav.modules",
        order: 60,
        requiresPermission: "hardware.manage",
      },
      {
        screen: "diagnostics",
        labelKey: "nav.diagnostics",
        order: 70,
        requiresPermission: "system.manage",
      },
      {
        screen: "handover-intervals",
        labelKey: "nav.handover_intervals",
        order: 80,
        requiresPermission: "report.view",
      },
    ],
  },
];
const CORE_NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

/**
 * Owns session discovery, permitted URL navigation and language preferences.
 * A locale change recreates the screen subtree so translated text updates. Disconnect guards
 * prevent late responses from changing browser history or the shared locale after teardown.
 * Each screen owns its heading; the shell supplies navigation, logout, and the language and Theme
 * choices.
 */
@customElement("dashboard-app")
export class DashboardApp extends LitElement {
  static override styles = [
    switchHintStyles,
    alertToastStyles,
    dashboardReadNoticeStyles,
    baseStyles,
    FirstListRead.styles,
    emptyReadMessageStyles,
    iconButtonStyles,
    accountMenuStyles,
    sidebarHeadingStyles,
    dashboardAppStyles,
    css`
      /* Lockup and name line up by baseline in a row of their own: in .brand-identity, the taller
         navigation toggle would set the line and push both to its top. */
      .brand-line {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        min-width: 0;
        gap: var(--wt-space-3);
      }

      .brand-line.on-lockup {
        align-items: baseline;
      }

      /* The lockup's letters stand on its bottom edge, so the name's descent would hang below it and
         the centred row would lift the lockup off the toggle's middle. Trimming the name's last line
         at its baseline keeps the row as tall as the lockup; a wrapped name still grows the row. */
      .brand-line.on-lockup .venue-name {
        text-box: trim-end text alphabetic;
      }

      .brand-logo {
        flex: 0 0 auto;
        height: calc(var(--wt-space-6) * 11 / 16);
      }

      .venue-logo {
        flex: 0 1 auto;
        min-width: 0;
      }

      .powered-by {
        margin-block-start: var(--wt-space-4);
      }

      .about-foot {
        display: block;
        width: fit-content;
        margin-block-start: var(--wt-space-2);
        margin-inline: auto;
      }

      .venue-row {
        display: contents;
      }

      .banner-powered-by {
        flex: 0 0 auto;
        align-self: center;
        margin-inline-start: auto;
        padding-inline-end: var(--wt-space-3);
        border-inline-end: 1px solid var(--wt-color-border);
      }

      .venue {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
      }

      .venue-name {
        /* A floor, not zero: unbounded, this flex item was the only shrinkable thing in
           .brand-identity, so a narrow banner could squeeze it down to a couple of pixels wide —
           and overflow-wrap: anywhere then wrapped every single CHARACTER onto its own line rather
           than at word boundaries, a tall unreadable column instead of a couple of ordinary lines.
           overflow-wrap: anywhere stays as the guard for a single word longer than this floor. */
        min-width: 8ch;
        padding-inline-start: var(--wt-space-3);
        border-inline-start: 1px solid var(--wt-color-border);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }

      .mode-indicator {
        flex: 0 0 auto;
        padding: var(--wt-space-1) var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .banner-actions {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        margin-inline-start: auto;
      }

      .banner-row {
        position: relative;
      }

      /* The shell's pop-ups share one stack below the banner row, over the page, so neither covers
         the other and neither pushes the page down. */
      .toast-stack {
        position: absolute;
        inset-block-start: calc(100% + var(--wt-space-2));
        inset-inline-end: var(--wt-space-3);
        z-index: 40;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        max-width: calc(100% - 2 * var(--wt-space-3));
        pointer-events: none;
      }
      /* Only the pop-ups take presses: the stack's empty parts leave the page pressable. */
      .toast-stack > * {
        pointer-events: auto;
      }
      .toast-stack > wt-banner {
        --wt-floating-refusal-position: relative;
        max-width: 100%;
      }
      .toast-stack [slot="message"] > wt-button {
        margin-block-start: var(--wt-space-3);
      }
      .toast-stack > :is(wt-banner, wt-toast[open]:not([held])) ~ wt-banner,
      .toast-stack > wt-banner ~ wt-toast[open],
      .toast-stack > wt-toast[open]:not([held]) ~ wt-toast[open] {
        margin-block-start: var(--wt-space-2);
      }

      /* The scrim behind the open drawer: it covers the content row below the banner and closes the
         drawer on a tap. It sits under the sliding sidebar but over the main content. */
      .scrim {
        position: absolute;
        inset: 0;
        z-index: 20;
        background: var(--wt-color-scrim);
      }

      .body {
        padding: var(--wt-table-body-gutter, var(--wt-space-4));
      }

      /* Narrow screens (a phone or a split view): the sidebar becomes an off-canvas DRAWER inside the
         content row, below the banner. It leaves the flow and slides in when the layout gains
         the drawer-open class. A CSS media query cannot read a
         --custom-property, so the breakpoint is a literal here, in index.html's page-frame query and
         in the JS DRAWER_BREAKPOINT constant that drives the narrow state. */
      @media (max-width: 48rem) {
        :host {
          --wt-colour-chooser-single-column: 1;
        }

        /* A phone cannot fit the lockup, the legal name, the mode pill and the trailing controls on
           one line, so the name, the pill and, signed in with a venue logo, Powered by take a second
           row and the trailing controls stay at the trailing edge of the first. The lockup's column
           is the one that shrinks, so the trailing controls keep the first row. */
        .brand-banner {
          display: grid;
          padding-inline: var(--wt-space-2);
          grid-template-columns: auto minmax(0, max-content) 1fr auto;
          grid-template-areas:
            "toggle logo . actions"
            "venue venue venue venue";
          gap: var(--wt-space-2) 0;
        }
        .brand-identity,
        .brand-line {
          display: contents;
        }
        .nav-toggle {
          grid-area: toggle;
          margin-inline-end: 0;
        }
        /* By its width here: by its height, the wider drawing does not fit beside the controls at
           400px. */
        .brand-logo {
          grid-area: logo;
          height: auto;
          width: calc(var(--wt-space-6) * 4);
          max-width: 100%;
        }
        .banner-actions {
          grid-area: actions;
          margin-inline-start: 0;
          gap: 0;
        }
        /* Powered by moves under the name, rather than past the screen's edge, whenever the name and
           its Live pill on one line do not fit beside it: the name block keeps its content-sized
           basis, so the row breaks before the name would. A name wider than the whole row wraps
           inside it. */
        .venue-row {
          grid-area: venue;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: var(--wt-space-2) var(--wt-space-3);
        }
        .venue-name,
        .brand-line.on-lockup .venue-name {
          padding-inline-start: 0;
          border-inline-start: 0;
          text-box: none;
        }
        .banner-powered-by {
          padding-inline-end: 0;
          border-inline-end: 0;
        }
        .body {
          padding-inline: var(--wt-space-3);
        }
        .toast-stack {
          inset-inline: var(--wt-space-2);
          align-items: stretch;
          max-width: none;
        }
        .sidebar {
          position: absolute;
          top: 0;
          bottom: 0;
          left: 0;
          /* The drawer is outside the flex layout and needs a width independent of its contents. */
          width: min(var(--dashboard-sidebar-width), 85vw);
          box-shadow: none;
          z-index: 30;
          /* Opaque so the dimmed main column never shows through the sliding panel. */
          background: var(--wt-color-bg);
          transform: translateX(-100%);
          transition: transform 150ms ease;
        }
        .layout.drawer-open .sidebar {
          box-shadow: var(--wt-shadow-1);
          transform: translateX(0);
        }
      }

      @media (max-width: 40rem) {
        .banner-actions > wt-language-chooser::part(name) {
          display: none;
        }
        .banner-actions > wt-language-chooser::part(code) {
          display: inline;
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) sessionEpoch: SessionEpoch = createSessionEpoch();

  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveUpdates?: { start(position?: string): void; stop(): void };
  @property({ attribute: false }) reload: () => void = () => location.reload();
  @property({ attribute: false }) startDownload: StartDownload = startBrowserDownload;

  /** Defaults to `login`, so a cold load never flashes a logged-in face before the probe confirms a
   * session. */
  @state() private screen: ScreenId = "login";
  @state() private guideUrl = "";
  @state() private localLogin = false;
  @state() private aboutOpen = false;
  @state() private about: LegalAbout | null = null;

  #enabledModules: readonly string[] = [];
  #activeScreens = new Map<
    string,
    { screen: DashboardScreenPlacement; handle: DashboardScreenHandle }
  >();
  #navGroups = new Map<NavGroupId, DashboardScreenPlacement[]>();
  #calendarNav = new Map<string, { group: NavGroupId; order: number; labelKey: string }>();
  @state() private calendarNavView?: string;
  #activePanels: {
    panel: DashboardSettingsPanel;
    handle: ReturnType<DashboardSettingsPanel["create"]>;
  }[] = [];

  #sessionPermissions: string[] = [];
  #sessionRoleIds: string[] = [];

  @state() private drawerOpen = false;

  @state() private navSearch = "";
  #moduleContexts = new Map<string, DashboardModuleContext>();
  #coreSearchContext?: DashboardModuleContext;
  #tableCodes?: TableCodesProvider;
  #menuPeriodUsage?: { module: string; canEdit: boolean; provider: MenuPeriodUsageProvider };
  #coreSettingDestinations: readonly DashboardSettingSearchDestination[] = [];
  #settingSearchEpoch = 0;
  @state() private settingSearch?: SettingSearchState;

  @state() private profileOpen = false;
  /** The address beneath Your profile, which its close button writes back so the screen beneath gets
   * its address words again. */
  #beneathProfile: string | null = null;

  /** Reported by profile-screen via `profile-tab-change`: the Edit action lives in this shell's modal
   * footer, shown only while "details" is active. */
  @state() private profileTab: "details" | "security" | "edit" = "details";

  /** Keeps the footer's Edit disabled until profile-screen has loaded the data `editDetails()` reads. */
  @state() private profileReady = false;

  /** Arriving at a screen opens its group (`willUpdate`, `#selectScreen`); a header click can then
   * collapse it like any other. */
  @state() private collapsedGroups = new Set<NavGroupId>(
    NAV_GROUPS.filter((group) => group.headerKey).map((group) => group.id),
  );
  // Keep the clicked header in place when another group's panel closes above it.
  #toggleGroup(id: NavGroupId, trigger: HTMLElement): void {
    const before = trigger.getBoundingClientRect().top;
    const next =
      trigger.getAttribute("aria-expanded") === "true"
        ? new Set(this.collapsedGroups).add(id)
        : new Set(
            NAV_GROUPS.filter((group) => group.headerKey && group.id !== id).map(
              (group) => group.id,
            ),
          );
    this.collapsedGroups = next;
    void this.updateComplete.then(() => {
      const sidebar = trigger.closest<HTMLElement>(".sidebar");
      if (!sidebar) return;
      sidebar.scrollTop += trigger.getBoundingClientRect().top - before;
    });
  }

  /** A CLOSED off-canvas sidebar must be `inert` (see render), or its nav buttons stay in the tab order
   * and the accessibility tree while off-screen. */
  @state() private narrow = false;

  /** Ignored on a phone, whose drawer always holds the full sidebar. */
  @state() private sidebarFolded = false;

  @state() private stripPanel: NavGroupId | null = null;
  #stopWatchingStripAnchor?: () => void;

  #setFolded(folded: boolean): void {
    this.sidebarFolded = folded;
    storeFold(folded);
  }

  #onNavToggle(): void {
    if (this.narrow) this.drawerOpen = !this.drawerOpen;
    else this.#setFolded(!this.sidebarFolded);
  }

  #breakpoint?: MediaQueryList;
  #releaseAppLinks?: () => void;

  readonly #onBreakpointChange = (e: MediaQueryListEvent): void => {
    this.narrow = e.matches;
    // Wider than a phone the toggle folds the sidebar instead, so a drawer left open would leave its
    // scrim over the whole layout.
    if (!e.matches) this.drawerOpen = false;
  };

  @state() private sessionPersonId?: string;
  #sessionDisplayName?: string;
  #sessionEmail?: string | null;

  @state() private myPersonId = "";

  @state() private sessionNoticeCode: string | null = null;
  @state() private checkingSession = true;
  @state() private updateAvailable = false;
  readonly #onBuildChanged = (): void => {
    this.updateAvailable = true;
  };
  @state() private contentLanguageError: { error: unknown } | null = null;
  @state() private contentLanguagesReady = false;
  readonly #languageRead = new FirstListRead(
    this,
    () =>
      !this.contentLanguagesReady &&
      this.contentLanguageError === null &&
      !this.reloadingForReplacedBox &&
      this.screen !== "login" &&
      this.screen !== "zone-repair",
  );
  readonly #languageQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.contentLanguageError = { error };
    },
  );
  readonly #loadLocales = () => this.api.getLocales().then((r) => r.locales);
  @state() private alerts: AlertView[] = [];
  @state() private alertsVisible = false;
  @state() private alertReadError: unknown = null;
  @state() private alertError: string | null = null;
  @state() private alertBusyKey: string | null = null;
  @state() private saveRefusal: { key: StringKey; name: string } | null = null;
  @state() private alertToast: AlertToastNotice | null = null;
  @state() private accountMenuOpen = false;
  readonly #alertArrivals = new AlertArrivals();
  /** Bumped whenever the alerts state is cleared, which also happens without a new session (a
   * re-check that finds the person is now staff), so a Mark handled started before it is ignored. */
  #alertsGeneration = 0;
  readonly #alertQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      const code = codeOf(error);
      this.alertReadError = this.alerts.length === 0 ? (error ?? { code }) : null;
      diag.record("warn", "alerts.load_failed", { code });
    },
  );
  @state() private diskStop: DiskStopResponse | null = null;
  @state() private waitingBookings = 0;
  readonly #counts = new QueryController(
    this,
    () => this.api.liveData,
    () => {
      this.waitingBookings = 0;
    },
  );
  #watchBookings(enabled: boolean) {
    this.#counts.release("bookings");
    this.waitingBookings = 0;
    const query = enabled && this.#activeScreens.get("bookings")?.handle.navCount;
    if (query)
      void this.#counts
        .watch("bookings", query, (n) => {
          this.waitingBookings = n;
        })
        .catch(() => undefined);
  }

  #bookingBadge(show: boolean) {
    return show && this.waitingBookings
      ? html`<wt-count-badge tone="warning" .count=${this.waitingBookings}></wt-count-badge>`
      : nothing;
  }

  readonly #approvals = new ApprovalCount(this, () => this.api);
  readonly #diskStopQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => diag.record("warn", "disk_stop.load_failed", { code: codeOf(error) }),
  );
  readonly #backupNotice = new BackupDownloadNotice(
    () => (this.screen !== "backup" && this.#canOpenScreen("backup") ? goToLabel("backup") : ""),
    this,
    (toast, close) => this.#closeToast(toast, close),
    (close) => this.#spaceStep(close),
  );
  readonly #monthNotice = new MonthDownloadNotice(
    this,
    (toast, close, options) => this.#closeToast(toast, close, options),
    (close) => this.#spaceStep(close),
  );
  readonly #pausedQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => diag.record("warn", "safe_mode.load_failed", { code: codeOf(error) }),
  );
  readonly #venueThemeQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => diag.record("warn", "theme.load_failed", { code: codeOf(error) }),
  );
  /** The last element focused outside the pop-up: where focus returns when the pop-up, holding
   * focus, is closed. Both of its buttons are removed on press, which would drop focus to the page. */
  #focusBeforeToast: HTMLElement | null = null;
  private sessionExpiryTimer?: ReturnType<typeof setTimeout>;
  #sessionDeadline = 0;
  // View and connection stamps copy the shared epoch; they never advance authentication.
  #screenAccountEpoch = 0;
  #moduleAccountEpoch = 0;
  #liveAccountEpoch?: number;
  #changePosition?: string;
  private sessionIdleTimeoutSeconds = 30 * 60;
  private get sessionGeneration(): number {
    return this.sessionEpoch.current();
  }
  readonly #permissionContinuation = new PermissionContinuation({
    epoch: () => this.sessionEpoch,
    identity: () => ({
      authenticated: this.isConnected && this.sessionPersonId !== undefined,
      permissions: this.isConnected ? this.#sessionPermissions : [],
    }),
    prepare: async (draft) => {
      let allowed = false;
      await this.leave.coordinator.request({
        scopes: "all",
        except: draft === undefined ? undefined : [draft],
        reason: "navigation",
        proceed: () => {
          allowed = true;
        },
      });
      return allowed;
    },
    open: () => this.requestUpdate(),
    close: () => this.requestUpdate(),
    suspend: () => this.#suspendIdentity(),
    reconcile: async (generation) => {
      const me = await this.api.getMe({ sessionErrors: "caller" });
      if (!this.isConnected || generation !== this.sessionGeneration)
        throw new Error("session changed");
      this.#applyMe(me, undefined, true);
    },
    changed: () => {
      if (
        this.isConnected &&
        this.sessionPersonId !== undefined &&
        this.sessionExpiryTimer !== undefined
      ) {
        this.#scheduleSessionExpiry(Math.max(0, (this.#sessionDeadline - Date.now()) / 1000));
        this.#startLiveUpdates();
      }
      this.requestUpdate();
    },
  });
  #signingOut = false;
  #sessionRead = 0;
  #roleCut = false;
  #retrySession = false;
  @state() private tradingAdmission: TradingAdmissionView = { state: "ready" };

  #leaving = false;
  @state() private reloadingForReplacedBox = false;

  /** Reloads onto the page a box that no longer runs the venue serves in place of the dashboard:
   * at most once per page, and not again within a minute in this tab. Not while this page is
   * starting a handover: that makes the box refuse other requests, and its answer leads on to the
   * handover page. */
  #reloadForReplacedBox(): void {
    if (this.#leaving) return;
    if (
      this.renderRoot.querySelector<ServersScreen>("dashboard-servers-screen")?.startingHandover ===
      true
    )
      return;
    const now = Date.now();
    try {
      const last = Number(sessionStorage.getItem(BOX_REPLACED_RELOAD_KEY));
      if (last > 0 && now - last >= 0 && now - last < BOX_REPLACED_RELOAD_WINDOW_MS) return;
      sessionStorage.setItem(BOX_REPLACED_RELOAD_KEY, String(now));
    } catch {
      // Without session storage, `#leaving` still holds this page to one reload.
    }
    this.#leaving = true;
    // A draft's "Leave site?" prompt would let the person stay on a blank page that never reloads.
    this.leave.forceReset();
    this.reloadingForReplacedBox = true;
    this.reload();
  }

  readonly #onSessionInvalid = (event: Event): void => {
    const detail = (event as CustomEvent<{ code?: unknown; generation?: number }>).detail;
    const code = detail?.code;
    if (code === "handover.stepping_down") {
      this.#reloadForReplacedBox();
      return;
    }
    if (
      code !== "node.reset" &&
      detail?.generation !== undefined &&
      detail.generation !== this.sessionGeneration
    )
      return;
    // A refusal still in flight from before the reset must not replace its notice; only a reload does.
    if (this.sessionNoticeCode === "node.reset") return;
    // The person's roles were cut to invoice.inspect alone: the session still stands, and reading
    // it again draws the Invoices-only layout.
    if (code === "authorization.inspection_only") {
      if (this.sessionPersonId !== undefined && !this.#confinedToInvoices()) {
        this.#roleCut = true;
        void this.#probeSession();
      }
      return;
    }
    // An ended or absent session answers `required`: while signed out, or while signing out (which
    // returns to login itself), it must not rewrite the address. Expiry and suspension can still end
    // a session the login screen holds unannounced.
    if (
      code === "management_session.required" &&
      (this.sessionPersonId === undefined || this.#signingOut)
    )
      return;
    if (
      code === "management_session.expired" ||
      code === "management_session.required" ||
      code === "person.suspended" ||
      code === "node.reset"
    ) {
      if (
        code !== "node.reset" &&
        (this.#permissionContinuation.open || this.#permissionContinuation.unresolved)
      ) {
        this.sessionEpoch.advance();
        this.#suspendIdentity();
        this.#permissionContinuation.notify();
        return;
      }
      this.#returnToLogin(code);
    }
  };

  readonly #onVisibilityChange = (): void => {
    if (
      document.visibilityState === "visible" &&
      this.screen !== "login" &&
      !this.#permissionContinuation.open &&
      !this.#permissionContinuation.unresolved
    ) {
      void this.#probeSession();
    }
  };

  readonly #onSessionActive = (event: Event): void => {
    const generation = (event as CustomEvent<{ generation?: number }>).detail?.generation;
    if (generation !== undefined && generation !== this.sessionGeneration) return;
    if (this.sessionPersonId !== undefined) {
      this.#scheduleSessionExpiry(this.sessionIdleTimeoutSeconds);
      this.#broadcastSessionDeadline(Date.now() + this.sessionIdleTimeoutSeconds * 1000);
    }
  };

  readonly #onSessionStorage = (event: StorageEvent): void => {
    if (event.key !== "waitron-management-session-deadline" || this.sessionPersonId === undefined)
      return;
    const deadline = Number(event.newValue);
    if (!Number.isFinite(deadline) || deadline <= Date.now()) {
      this.#returnToLogin("management_session.expired");
      return;
    }
    this.#scheduleSessionExpiry((deadline - Date.now()) / 1000);
  };

  @state() private venueName = "";
  @state() private onboardingIntent?: "demo" | "prepare" | "live";
  @state() private simulatedCardPayments?: boolean;

  // Returning to sign-in must have a language even when the server is unreachable.
  #venueLocale: string = FALLBACK_LOCALE;
  #venueCountry?: string;
  #loginLocale?: string;
  #loginLocaleChoice = 0;
  /** Bumped by a signed-in language pick, the twin of `#loginLocaleChoice` for the login screen. A
   * session probe whose answer was decided BEFORE the pick took effect carries the language from
   * before it, so that answer must not repaint over the person's choice. */
  #sessionLocaleChoice = 0;
  readonly #theme = new ThemeChoiceController(this);
  readonly #venueLogo = new VenueLogoController(this);

  readonly #themeLabelsFor = themeLabelsPerLocale(() => ({
    theme: t("theme.label"),
    light: t("theme.light"),
    dark: t("theme.dark"),
    device: t("theme.device"),
  }));

  constructor() {
    super();
    this.addEventListener(THEME_SELECTED_EVENT, applyThemePick);
    // The screen's answer counts as a read: it can be the only sight of a build a restart ends.
    this.addEventListener("tax-office-month-requested", (event) => {
      this.#monthNotice.requested((event as CustomEvent<MonthDownloadDto>).detail);
    });
    this.addEventListener("tax-office-month-settled", (event) => {
      this.#monthNotice.settle((event as CustomEvent<{ id: string }>).detail.id);
    });
    // Repaint the shell on language changes; authenticated screens are recreated by their locale key.
    // Login observes the locale itself so its current attempt survives the switch.
    const applyLocale = () => {
      document.documentElement.lang = currentLocale();
      this.requestUpdate();
    };
    applyLocale();
    new LocaleChangeController(this, applyLocale);
  }

  #guideOpener?: HTMLElement;

  #phoneOptions() {
    return {
      heading: pickLocale(PHONE_HEADING),
      network: pickLocale(PHONE_NETWORK),
      noAddress: pickLocale(PHONE_NO_ADDRESS),
      close: t("action.close"),
      error: codeMessage("unknown"),
      readHost: () => this.api.getPhoneHost(),
    };
  }

  #releasePhoneActions?: () => void;

  readonly #openBoxLink = (event: Event): void => {
    const guide = captureGuideLink(event);
    if (!guide) return captureBoxScreenLink(event, this.#phoneOptions());
    this.#guideOpener = guide.opener;
    this.guideUrl = guide.href;
  };

  #closeGuide(): void {
    this.guideUrl = "";
    this.#guideOpener?.focus();
    this.#guideOpener = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // matchMedia fires `change` only on a transition, so read the initial match first.
    this.#breakpoint = window.matchMedia(DRAWER_BREAKPOINT);
    this.narrow = this.#breakpoint.matches;
    this.sidebarFolded = readStoredFold() ?? window.matchMedia(FOLDED_BY_DEFAULT).matches;
    this.#breakpoint.addEventListener("change", this.#onBreakpointChange);
    const guides = "data-box-guides";
    if (location.hash === "#box-guides") document.documentElement.setAttribute(guides, "");
    try {
      if (location.hash === "#box-guides") sessionStorage.setItem(guides, "1");
      else if (sessionStorage.getItem(guides) === "1")
        document.documentElement.setAttribute(guides, "");
    } catch {
      // The address still works for this page when tab storage is unavailable.
    }
    if (document.documentElement.hasAttribute(guides)) {
      this.#releasePhoneActions = registerPhoneActions(() => this.#phoneOptions());
      for (const type of ["click", "auxclick"])
        this.addEventListener(type, this.#openBoxLink, true);
    }
    this.#releaseAppLinks = captureAppLinks(
      this,
      (path) => !(path === "/" && this.safeEnd === "done") && isDashboardPath(path),
    );
    window.addEventListener("waitron-session-invalid", this.#onSessionInvalid);
    window.addEventListener("waitron-session-active", this.#onSessionActive);
    window.addEventListener(BUILD_CHANGED_EVENT, this.#onBuildChanged);
    window.addEventListener("storage", this.#onSessionStorage);
    document.addEventListener("visibilitychange", this.#onVisibilityChange);
  }

  override disconnectedCallback(): void {
    this.#saveLayout?.disconnect();
    this.#saveLayout = undefined;
    this.#closeSettingSearch();
    this.#moduleContexts.clear();
    this.#tableCodes = undefined;
    this.#menuPeriodUsage = undefined;
    this.#coreSearchContext = undefined;
    this.#coreSettingDestinations = [];
    this.sessionEpoch.advance();
    this.#permissionContinuation.disconnect();
    this.liveUpdates?.stop();
    this.#breakpoint?.removeEventListener("change", this.#onBreakpointChange);
    this.#breakpoint = undefined;
    for (const type of ["click", "auxclick"])
      this.removeEventListener(type, this.#openBoxLink, true);
    closePhoneWindow();
    this.#releasePhoneActions?.();
    this.#releaseAppLinks?.();
    this.#releaseAppLinks = undefined;
    window.removeEventListener("waitron-session-invalid", this.#onSessionInvalid);
    window.removeEventListener("waitron-session-active", this.#onSessionActive);
    window.removeEventListener(BUILD_CHANGED_EVENT, this.#onBuildChanged);
    window.removeEventListener("storage", this.#onSessionStorage);
    document.removeEventListener("visibilitychange", this.#onVisibilityChange);
    document.removeEventListener("pointerdown", this.#onPointerDownOutsidePanel, true);
    this.#stopWatchingStripAnchor?.();
    this.#stopWatchingStripAnchor = undefined;
    window.removeEventListener("resize", this.#placeStripPanel);
    this.stripPanel = null;
    clearTimeout(this.sessionExpiryTimer);
    this.sessionExpiryTimer = undefined;
    super.disconnectedCallback();
  }

  override firstUpdated(): void {
    void this.#boot();
  }

  async #boot(): Promise<void> {
    const url = new URL(window.location.href);
    const googleCallback = url.searchParams.get("login") === "google";
    const returnPath = consumePermissionReturn(googleCallback);
    const preference = consumeGoogleLoginPreference(googleCallback);
    const oldInvitation = removeOldInvitationDetails(url);
    if (googleCallback) {
      url.searchParams.delete("login");
      if (returnPath !== undefined) url.pathname = returnPath;
    }
    if (googleCallback || oldInvitation) {
      const guard = navigationGuardFor(window);
      if (guard) await guard.write(url, true);
      else history.replaceState(history.state, "", url);
    }
    await this.#probeSession(preference);
    this.checkingSession = false;
    if (googleCallback && this.sessionPersonId !== undefined) void signalAcceptedPasskeys(this.api);
    if (this.screen === "login") await this.#seedLocale();
  }

  /** The server matches Accept-Language against the installed UI languages. A late response must
   * not overwrite a person's explicit language choice or repaint a disconnected app. */
  async #seedLocale(): Promise<void> {
    const generation = this.sessionGeneration;
    const choice = this.#loginLocaleChoice;
    try {
      const { loginDefault, venueDefault, venueName, onboardingIntent } =
        await this.api.getLocales();
      if (!this.isConnected || generation !== this.sessionGeneration || this.screen !== "login")
        return;
      this.#venueLocale = venueDefault;
      this.#loginLocale = loginDefault;
      this.venueName = venueName;
      this.onboardingIntent = onboardingIntent;
      if (choice === this.#loginLocaleChoice) setLocale(loginDefault);
    } catch {
      // A failed language read must never block sign-in.
    }
  }

  #venueNameRead = 0;

  /** The banner's name alone; only the latest read is shown, and a failed read keeps the name it
   *  shows. */
  async #rereadVenueName(): Promise<void> {
    const generation = this.sessionGeneration;
    const read = ++this.#venueNameRead;
    try {
      const { venueName } = await this.api.getMe();
      if (this.isConnected && generation === this.sessionGeneration && read === this.#venueNameRead)
        this.venueName = venueName;
    } catch {
      // Keeps the name it shows.
    }
  }

  #historyNavigationCount = 0;

  async #probeSession(preference?: PendingLoginPreference, purpose?: "retry" | "parts") {
    const retry = purpose === "retry";
    const generation = this.sessionGeneration;
    const localeChoice = this.#sessionLocaleChoice;
    const wasAuthenticated = this.sessionPersonId !== undefined;
    const read = ++this.#sessionRead;
    this.#retrySession = false;
    try {
      const me = await this.api.getMe(retry ? { passive: true } : undefined);
      if (!this.isConnected || generation !== this.sessionGeneration || read !== this.#sessionRead)
        return;
      const historyNavigationCount = this.#historyNavigationCount;
      this.#applyMe(me, preference, localeChoice === this.#sessionLocaleChoice);
      // A same-address sign-in and a direct zone repair can resolve without a history event.
      if (!wasAuthenticated && historyNavigationCount === this.#historyNavigationCount)
        diag.record("info", "nav", { screen: this.screen });
      return "";
    } catch (error) {
      if (!this.isConnected || generation !== this.sessionGeneration || read !== this.#sessionRead)
        return;
      const code = codeOf(error);
      const ended = code === "management_session.expired" || code === "person.suspended";
      if (purpose === "parts" && safeMode.partsUnavailable(code, this.#roleCut, ended))
        return codeMessage("connection.failed");
      if (!this.#roleCut && this.safeEnd === "done" && this.#safeRestart.away(error)) {
        this.#afterSafeRestart();
        if (code === "server.internal") await this.#safeRestart.checkRecovery(this.request);
        this.requestUpdate();
        return;
      }
      if (ended) {
        this.#returnToLogin(code);
      } else if (wasAuthenticated) {
        if (this.#roleCut || code === "management_session.required") this.#returnToLogin(null);
        else this.#retrySession = !retry;
      } else {
        if (this.checkingSession) diag.record("info", "nav", { screen: "login" });
        this.screen = "login";
      }
      return;
    }
  }

  #applyMe(
    me: Awaited<ReturnType<DashboardApi["getMe"]>>,
    preference: PendingLoginPreference | undefined,
    mayApplyLocale: boolean,
  ): void {
    if (!this.isConnected) return;
    const changedAccount = this.myPersonId !== me.personId;
    const changedIdentity =
      changedAccount ||
      this.#sessionPermissions.length !== me.permissions.length ||
      this.#sessionPermissions.some((permission) => !me.permissions.includes(permission)) ||
      this.#enabledModules.length !== me.modules.length ||
      this.#enabledModules.some((module) => !me.modules.includes(module));
    if (changedIdentity) {
      closePhoneWindow();
      this.renderRoot.querySelector("dashboard-recovery-pack-dialog")?.dismiss();
      this.sessionEpoch.advance();
      this.#moduleAccountEpoch = this.sessionGeneration;
      if (changedAccount) {
        this.#screenAccountEpoch = this.sessionGeneration;
        if (this.sessionPersonId !== undefined) this.#suspendIdentity();
      }
    }
    this.sessionNoticeCode = null;
    this.#roleCut = false;
    this.myPersonId = me.personId;
    if (preference !== undefined && typeof me.email === "string") {
      rememberSuccessfulLogin(
        me.email,
        preference.method,
        preference.persistent,
        preference.rememberedEmail,
      );
    }
    this.sessionPersonId = me.personId;
    this.#sessionDisplayName = me.displayName;
    this.#sessionEmail = me.email;
    this.#sessionPermissions = me.permissions;
    this.#sessionRoleIds = me.roleIds;
    this.#permissionContinuation.notify();
    this.requestUpdate();
    this.onboardingIntent = me.onboardingIntent;
    const sameParts = restart.sameChoice(this.offParts, this.safeFailure, me);
    if (this.safeEnd === "done" && me.safeMode && sameParts && !this.#safeRestart.back)
      this.#afterSafeRestart();
    else if (this.safeEnd === "done" || !me.safeMode || !me.permissions.includes("node.manage"))
      this.safeEnd = "idle";
    this.offParts = restart.pausedParts(me.safeModeParts);
    this.safeFailure = me.safeModeFailure;
    this.turnOn = this.turnOn.filter((part) => this.offParts.includes(part));
    this.simulatedCardPayments = me.simulatedCardPayments;
    this.#venueLocale = me.venueLocale;
    this.#venueCountry = me.venueCountry;
    this.venueName = me.venueName;
    const remainingSeconds = me.sessionExpiresInSeconds ?? 30 * 60;
    this.sessionIdleTimeoutSeconds = me.sessionIdleTimeoutSeconds ?? 30 * 60;
    this.#scheduleSessionExpiry(remainingSeconds);
    this.#broadcastSessionDeadline(Date.now() + remainingSeconds * 1000);
    if (mayApplyLocale) setLocale(resolveActiveLocale(me.locale, me.sessionDefault));
    const admission = me.tradingAdmission ?? { state: "ready" };
    if (admission.state !== this.tradingAdmission.state) this.tradingAdmission = admission;
    if (admission.state !== "ready") {
      this.#approvals.watch(false);
      this.#watchBookings(false);
      this.liveUpdates?.stop();
      this.#languageQueries.release("getContentLanguages");
      this.#pausedQueries.release("getMe");
      this.#venueThemeQueries.release("getVenueTheme");
      this.#clearAlerts();
      this.screen = "zone-repair";
      return;
    }
    // Only a position taken before the first watched read covers every one of them.
    if (this.api.liveData?.interestKeys.length === 0) this.#changePosition = me.changePosition;
    this.#startLiveUpdates();
    if (this.liveUpdates)
      restart.watchPausedParts(
        this.#pausedQueries,
        me,
        () => [this.sessionGeneration, this.#sessionRead],
        (value) => {
          if (
            this.safeEnd !== "done" &&
            !restart.sameChoice(this.offParts, this.safeFailure, value)
          )
            this.#applyMe(value, undefined, false);
        },
      );
    else this.#pausedQueries.release("getMe");
    this.stoppedModules = me.stoppedModules ?? [];
    this.#activate(me.modules, me.guestBooking);
    this.#applyRequestedScreen(this.#url.read("dashboard"));
    this.#writeCurrentUrl(true);
    this.#loadContentLanguages();
    this.#watchAlerts();
    this.#approvals.watch(this.#canOpenScreen("approvals"), changedIdentity);
    this.#watchBookings(this.#moduleContexts.has("bookings") && this.#canOpenScreen("bookings"));
    this.#watchDiskStop();
    this.#monthNotice.watch(this.#sessionPermissions.includes("invoice.inspect"));
    this.#backupNotice.watch(this.#sessionPermissions.includes("node.manage"));
    this.#watchVenueTheme();
  }

  /** Runs `close`; focus that was inside `toast` goes back to where it was before the toast. */
  #closeToast(toast: Element | null, close: () => void, options?: FocusOptions): void {
    const hadFocus = toast?.matches(":focus-within") === true;
    close();
    const previous = this.#focusBeforeToast;
    if (hadFocus && previous?.isConnected) previous.focus(options);
  }

  #watchDiskStop(): void {
    if (this.#confinedToInvoices()) {
      this.#diskStopQueries.release("getDiskStop");
      this.diskStop = null;
      return;
    }
    const apply = (answer: DiskStopResponse) => {
      this.diskStop = answer;
    };
    void this.#diskStopQueries
      .watch("getDiskStop", [], apply, { passive: true })
      .catch(() => undefined);
  }

  #startLiveUpdates(): void {
    if (this.tradingAdmission.state !== "ready") return;
    // The server refuses this session the stream, which names the venue's changes.
    if (this.#confinedToInvoices()) {
      this.liveUpdates?.stop();
      this.#liveAccountEpoch = undefined;
      return;
    }
    // The screen is drawn only once this read answers; a stream started sooner lacks its watches.
    if (!this.contentLanguagesReady && this.contentLanguageError === null) return;
    if (this.#liveAccountEpoch === this.sessionGeneration) return;
    this.#liveAccountEpoch = this.sessionGeneration;
    this.liveUpdates?.start(this.#changePosition);
  }

  #watchVenueTheme(): void {
    void this.#venueThemeQueries
      .watchSent("getVenueTheme", [], readVenueTheme, ({ answer, sentAt }) =>
        applyVenueTheme(answer, sentAt),
      )
      .catch(() => undefined);
  }

  #loadContentLanguages(): void {
    this.contentLanguageError = null;
    void this.#languageQueries
      .watch("getContentLanguages", [], (config) => {
        if (this.#retrySession) void this.#probeSession(undefined, "retry");
        setContentLanguages(config);
        this.contentLanguagesReady = true;
        this.contentLanguageError = null;
      })
      .catch(() => undefined);
  }

  #watchAlerts(): void {
    if (this.#ownPagesOnly() || this.#confinedToInvoices()) {
      this.#clearAlerts();
      return;
    }
    void this.#alertQueries
      .watch("listAlerts", [], (response) => this.#applyAlerts(response))
      .catch(() => undefined);
  }

  #retryAlertRead = (): Promise<void> => {
    this.api.liveData.invalidate([{ type: "incidents" }]);
    return this.#alertQueries.settled("listAlerts");
  };

  #applyAlerts(response: AlertsResponse): void {
    this.alertReadError = null;
    this.alertsVisible = response.visible;
    if (!response.visible) {
      this.alerts = [];
      this.alertToast = null;
      this.#alertArrivals.reset();
      this.#alertQueries.release("listAlerts");
      return;
    }
    const alerts = (this.alerts = response.alerts);
    const next = nextAlertToast(this.alertToast, this.#alertArrivals, alerts, this.#canOpenScreen);
    // Another tone draws the pop-up anew, which drops the focus as its closing does.
    const redrawn = next?.tone !== this.alertToast?.tone;
    const toast = redrawn ? this.renderRoot.querySelector("[data-test=alert-toast]") : null;
    this.#closeToast(toast, () => (this.alertToast = next));
  }

  #clearAlerts(): void {
    this.#alertsGeneration += 1;
    this.#alertQueries.release("listAlerts");
    this.#alertArrivals.reset();
    this.alerts = [];
    this.alertsVisible = false;
    this.alertReadError = null;
    this.alertError = null;
    this.alertBusyKey = null;
    this.alertToast = null;
    this.#focusBeforeToast = null;
  }

  async #onAlertHandle(event: CustomEvent<{ incidentId: string; key: string }>): Promise<void> {
    event.stopPropagation();
    // A request can outlive its session: an expired session is reported, and the shell returns to
    // login, before the request's own promise rejects.
    const generation = this.sessionGeneration;
    const alertsGeneration = this.#alertsGeneration;
    const current = () =>
      this.isConnected &&
      generation === this.sessionGeneration &&
      alertsGeneration === this.#alertsGeneration;
    this.alertBusyKey = event.detail.key;
    this.alertError = null;
    try {
      await markAlertHandled(this.api, event.detail.incidentId, current);
    } catch (error) {
      if (current()) this.alertError = codeOf(error);
    } finally {
      if (current()) this.alertBusyKey = null;
    }
  }

  #canOpenScreen = (screen: string): boolean => this.#permittedScreen(screen) === screen;

  /** Device profiles opens on `venue.view`, but the server lists profiles only for `venue.configure`. */
  #canChangeProfiles(): boolean {
    return (
      this.#canOpenScreen("device-profiles") && this.#sessionPermissions.includes("venue.configure")
    );
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("screen") || changed.has("calendarNavView")) this.#openGroupOf(this.screen);
    if (changed.has("screen")) this.localLogin = false;
    if (changed.get("screen") === "go-live" && this.sessionPersonId !== undefined) {
      this.#diskStopQueries.release("getDiskStop");
      this.#watchDiskStop();
    }
    if (this.stripPanel !== null && (changed.has("screen") || !this.#folded()))
      this.stripPanel = null;
  }

  #openGroupOf(screen: ScreenId): void {
    const group =
      (screen === "opening-hours" && this.calendarNavView !== undefined
        ? this.#calendarNav.get(this.calendarNavView)?.group
        : undefined) ??
      NAV_GROUPS.find((entry) => entry.items.some((item) => item.screen === screen))?.id ??
      this.#activeScreens.get(screen)?.screen.group;
    if (group === undefined) return;
    this.collapsedGroups = new Set(
      NAV_GROUPS.filter((entry) => entry.headerKey && entry.id !== group).map((entry) => entry.id),
    );
  }

  override updated(changed: PropertyValues): void {
    if (this.#saveLayout || this.renderRoot.querySelector(".toast-stack > wt-banner"))
      this.#watchSavePlacement();
    if (changed.has("stripPanel")) {
      this.#stopWatchingStripAnchor?.();
      const parts = this.#stripPanelParts();
      if (parts) {
        document.addEventListener("pointerdown", this.#onPointerDownOutsidePanel, true);
        window.addEventListener("resize", this.#placeStripPanel);
        this.#stopWatchingStripAnchor = watchPopupAnchor(parts.icon, this.#placeStripPanel, () => {
          const restoreFocus = parts.panel.contains(this.shadowRoot!.activeElement);
          this.stripPanel = null;
          if (restoreFocus) parts.icon.focus({ preventScroll: true });
        });
      } else {
        document.removeEventListener("pointerdown", this.#onPointerDownOutsidePanel, true);
        window.removeEventListener("resize", this.#placeStripPanel);
        this.#stopWatchingStripAnchor = undefined;
      }
    }
    this.#placeStripPanel();
    const page = this.#permittedNav()
      .flatMap(({ pages }) => pages)
      .find((entry) => this.#isCurrentNavPage(entry));
    document.title =
      page === undefined && this.screen !== "go-live"
        ? t("nav.document_title_none")
        : fill("nav.document_title", { page: page?.label ?? t("go_live.title") });
    if (
      (changed.has("contentLanguagesReady") || changed.has("contentLanguageError")) &&
      this.sessionPersonId !== undefined
    )
      this.#startLiveUpdates();
    // An open pop-up whose new text equals the old changes no toast property, so its countdown
    // would not restart on its own.
    if (changed.has("alertToast") && this.alertToast !== null)
      this.renderRoot.querySelector<WtToast>("[data-test=alert-toast]")?.show();
  }

  #onShellFocusIn(event: FocusEvent): void {
    if ((event.target as Element).closest(".toast-stack > :is(wt-toast, wt-banner)")) return;
    const deepest = event.composedPath()[0];
    if (deepest instanceof HTMLElement) this.#focusBeforeToast = deepest;
  }

  #onToastActivate(event: Event): void {
    event.stopPropagation();
    const bell = this.renderRoot.querySelector<AlertsBell>("dashboard-alerts-bell");
    if (bell === null) return;
    bell.open();
    bell.focusPanel();
  }

  #onToastClose(event: Event): void {
    if (event.target !== event.currentTarget) return;
    this.#closeToast(event.currentTarget as Element, () => {
      this.alertToast = null;
    });
  }

  #scheduleSessionExpiry(seconds: number): void {
    clearTimeout(this.sessionExpiryTimer);
    this.#sessionDeadline = Date.now() + Math.max(0, seconds * 1000);
    const generation = this.sessionGeneration;
    this.sessionExpiryTimer = setTimeout(
      () => {
        if (generation === this.sessionGeneration)
          this.#onSessionInvalid(
            new CustomEvent("waitron-session-invalid", {
              detail: { code: "management_session.expired", generation },
            }),
          );
      },
      Math.max(0, seconds * 1000),
    );
  }

  #broadcastSessionDeadline(deadline: number): void {
    try {
      localStorage.setItem("waitron-management-session-deadline", String(deadline));
    } catch {
      // Session expiry remains enforced by the local timer and the server when storage is unavailable.
    }
  }

  #returnToLogin(code: string | null, next: ScreenId | null = null): void {
    // Setup refuses the old session while the accepted reset is still opening it.
    if (this.renderRoot.querySelector("dashboard-servers-screen")?.resetAccepted) return;
    this.sessionEpoch.advance();
    this.#suspendIdentity();
    this.#permissionContinuation.reset();
    this.sessionNoticeCode = code;
    this.screen = "login";
    diag.record("info", "nav", { screen: "login" });
    this.#broadcastSessionDeadline(0);
    const keepAddress =
      next === null &&
      (code === "management_session.required" || code === "management_session.expired") &&
      (this.#requestedSalesReportDay() !== null || this.#url.read("dashboard") === "go-live");
    const initialExpiry = this.checkingSession && code === "management_session.expired";
    if (!initialExpiry && !keepAddress) this.#url.write({ dashboard: next }, true);
    this.#permissionContinuation.notify();
    if (code === "node.reset") this.venueName = "";
    if (this.isConnected) {
      setLocale(this.#loginLocale ?? this.#venueLocale);
      this.api.forgetLocales();
      void this.#seedLocale();
    }
  }

  #suspendIdentity(): void {
    this.guideUrl = "";
    this.#guideOpener = undefined;
    closePhoneWindow();
    this.renderRoot.querySelector("dashboard-recovery-pack-dialog")?.dismiss();
    this.#closeSettingSearch();
    this.#moduleContexts.clear();
    this.#tableCodes = undefined;
    this.#menuPeriodUsage = undefined;
    this.#coreSearchContext = undefined;
    this.#coreSettingDestinations = [];
    setHelpMode(false);
    this.leave.forceReset();
    navigationGuardFor(window)?.reset();
    this.#languageQueries.release("getContentLanguages");
    this.#pausedQueries.release("getMe");
    this.#venueThemeQueries.release("getVenueTheme");
    this.#diskStopQueries.release("getDiskStop");
    this.diskStop = null;
    this.#monthNotice.clear();
    this.#backupNotice.clear();
    this.#clearAlerts();
    this.saveRefusal = null;
    this.contentLanguagesReady = false;
    this.contentLanguageError = null;
    this.liveUpdates?.stop();
    this.#liveAccountEpoch = undefined;
    clearTimeout(this.sessionExpiryTimer);
    this.sessionExpiryTimer = undefined;
    this.#roleCut = this.#retrySession = false;
    this.offParts = [];
    this.safeEnd = "idle";
    this.sessionPersonId = undefined;
    this.#sessionDisplayName = undefined;
    this.#sessionEmail = undefined;
    this.accountMenuOpen = false;
    this.#venueCountry = undefined;
    this.screen = "login";
    this.myPersonId = "";
    this.#approvals.watch(false);
    this.#watchBookings(false);
    this.#sessionPermissions = [];
    this.#enabledModules = [];
    this.#activeScreens.clear();
    this.#navGroups.clear();
    this.#calendarNav.clear();
    this.#activePanels = [];
    this.drawerOpen = false;
    this.navSearch = "";
    this.profileOpen = false;
    this.#beneathProfile = null;
  }

  #activate(enabled: readonly string[], guestBooking?: true): void {
    this.#moduleContexts.clear();
    const previousUsage = this.#menuPeriodUsage;
    this.#tableCodes = undefined;
    this.#menuPeriodUsage = undefined;
    let hasUsageProvider = false;
    this.#coreSearchContext = undefined;
    this.#enabledModules = [...enabled];
    const knownGroups = new Set<NavGroupId>(NAV_GROUPS.map((g) => g.id));
    const knownTabs = new Set<string>(VENUE_SETTINGS_TABS);
    const ids = new Set<string>(CORE_SCREENS);
    const panelIds = new Set<string>(CORE_SETTINGS_PANELS.map((panel) => panel.key));
    this.#activeScreens.clear();
    this.#navGroups.clear();
    this.#calendarNav.clear();
    this.#activePanels = [];
    const calendarViews = this.#calendarViews(guestBooking);
    const calendarPainter = DASHBOARD_MODULES.filter((module) => enabled.includes(module.module))
      .flatMap((module) => module.calendarPainter ?? [])
      .filter((painter) => painter.id !== "online" || guestBooking)
      .filter((painter) => this.#sessionPermissions.includes(painter.readPermission))
      .sort((a, b) => a.order - b.order);
    this.#coreSearchContext = {
      request: this.request,
      liveData: this.api.liveData,
      renderPanel: this.#renderPanel,
    };
    if (this.#coreSettingDestinations.length === 0)
      this.#coreSettingDestinations = [
        ...departmentReceiptSearchDestinations(this.api),
        ...printerSettingSearchDestinations(this.api),
        ...deviceSettingSearchDestinations(this.api),
        ...readerSettingSearchDestinations(this.api),
        ...deviceProfileSettingSearchDestinations(this.api),
      ];
    for (const c of DASHBOARD_MODULES) {
      if (!enabled.includes(c.module) && !this.stoppedModules.includes(c.module)) continue;
      const screens: readonly DashboardFurtherScreen[] = contributedScreens(c);
      const groups = [
        ...screens.map(({ screen }) => screen.group),
        ...(c.calendarViews ?? []).flatMap(({ sidebar }) => (sidebar ? [sidebar.group] : [])),
      ];
      for (const group of groups) {
        if (!knownGroups.has(group))
          throw new Error(`dashboard module "${c.module}" names unknown nav group "${group}"`);
      }
      for (const { screen } of screens) {
        if (ids.has(screen.id))
          throw new Error(`dashboard module "${c.module}" repeats screen id "${screen.id}"`);
        ids.add(screen.id);
      }
      for (const panel of c.settingsPanels ?? []) {
        if (!knownTabs.has(panel.tab))
          throw new Error(
            `dashboard module "${c.module}" names unknown settings tab "${panel.tab}"`,
          );
        if (panelIds.has(panel.id))
          throw new Error(`dashboard module "${c.module}" repeats settings panel id "${panel.id}"`);
        panelIds.add(panel.id);
      }
      registerCatalogue(c.strings);
      const ctx = {
        guestBooking,
        request: this.request,
        permissionContinuation: this.#permissionContinuation,
        liveData: this.api.liveData,
        renderPanel: this.#renderPanel,
        calendarViews,
        calendarPainter,
        taxWindow: () => openTaxWindow(this.api, () => this.onboardingIntent),
        invoicePreviewHref: invoicePreviewHref(this.#canOpenScreen("invoices")),
      };
      if (enabled.includes(c.module)) this.#moduleContexts.set(c.module, ctx);
      if (
        c.tableCodes?.available &&
        this.#sessionPermissions.includes(c.tableCodes.requiresPermission)
      )
        this.#tableCodes = c.tableCodes.create(ctx);
      if (c.menuPeriodUsage) {
        if (hasUsageProvider) throw new Error("dashboard has two menu period usage providers");
        hasUsageProvider = true;
        if (this.#sessionPermissions.includes(c.menuPeriodUsage.readPermission)) {
          const canEdit = this.#sessionPermissions.includes(c.menuPeriodUsage.editPermission);
          this.#menuPeriodUsage =
            previousUsage?.module === c.module && previousUsage.canEdit === canEdit
              ? previousUsage
              : { module: c.module, canEdit, provider: c.menuPeriodUsage.create(ctx, canEdit) };
        }
      }
      for (const contributed of screens) {
        const { screen } = contributed;
        this.#activeScreens.set(screen.id, {
          screen,
          handle: contributed.create(ctx),
        });
        if (this.#mayRead(screen)) {
          const group = this.#navGroups.get(screen.group) ?? [];
          group.push(screen);
          this.#navGroups.set(screen.group, group);
        }
      }
      for (const panel of c.settingsPanels ?? [])
        this.#activePanels.push({ panel, handle: panel.create(ctx) });
    }
    const calendar = this.#activeScreens.get("opening-hours")?.screen;
    if (calendar && this.#mayRead(calendar)) {
      for (const { view } of calendarViews) {
        if (view.sidebar)
          this.#calendarNav.set(view.id, { ...view.sidebar, labelKey: view.labelKey });
      }
    }
    this.#searchDestinations();
  }

  #renderPanel = (panel: string, subject: { id: string; name: string }) =>
    departmentPanel(panel, subject, {
      api: this.api,
      venueCountry: this.#venueCountry,
      configure: this.#sessionPermissions.includes("venue.configure"),
      tableCodes: this.#tableCodes,
      continuation: this.#permissionContinuation,
      bookings: this.#moduleContexts.get("bookings"),
    });

  #calendarViews(guestBooking?: true): CalendarViewEntry[] {
    const ids = new Set<string>(CALENDAR_OWN_VIEW_IDS);
    const views: DashboardCalendarView[] = [];
    for (const c of DASHBOARD_MODULES) {
      if (!this.#enabledModules.includes(c.module)) continue;
      for (const view of c.calendarViews ?? []) {
        if (ids.has(view.id))
          throw new Error(`dashboard module "${c.module}" repeats calendar view id "${view.id}"`);
        ids.add(view.id);
        if (view.id !== "online" || guestBooking) views.push(view);
      }
    }
    return views
      .filter((view) => this.#mayRead(view))
      .sort((a, b) => a.order - b.order)
      .map((view) => ({
        view,
        canWrite: this.#sessionPermissions.includes(view.requiresPermission),
      }));
  }

  #mayRead(item: { requiresPermission: string; readPermission?: string }): boolean {
    const { requiresPermission, readPermission: orPermission } = item;
    return mayOpenRule(this.#sessionPermissions, { requiresPermission, orPermission });
  }

  async #onLoggedIn(event: Event): Promise<void> {
    event.stopPropagation();
    this.sessionEpoch.advance();
    const detail = (
      event as CustomEvent<{
        accountSetup?: boolean;
        loginMethod?: LoginMethod;
        rememberEmail?: boolean;
        rememberedEmail?: string;
      }>
    ).detail;
    const accountSetup = detail?.accountSetup === true;
    // Account activation has no Remember choice, so it does not change another saved shortcut.
    const preference: PendingLoginPreference | undefined = accountSetup
      ? undefined
      : {
          method: detail?.loginMethod ?? "password",
          persistent: detail?.rememberEmail === true,
          rememberedEmail: detail?.rememberedEmail,
        };
    await this.#probeSession(preference);
    if (this.sessionPersonId !== undefined && this.isConnected)
      void signalAcceptedPasskeys(this.api);
    if (accountSetup && this.sessionPersonId !== undefined && this.isConnected) {
      this.#openProfile();
    }
  }

  #downloadPendingPack(): void {
    if (this.#releasePhoneActions) {
      openOnPhone(
        {
          ...this.#phoneOptions(),
          heading: t("master_key_shown.heading"),
          close: t("action.close"),
          shortAddress: true,
          onClose: () => void this.renderRoot.querySelector("dashboard-still-to-do")?.refresh(),
        },
        this,
        new URL("/overview", location.href),
      );
    } else this.renderRoot.querySelector("dashboard-recovery-pack-dialog")?.downloadPendingPack();
  }

  async #onLogout(next?: ScreenId, recoveryEmail?: string): Promise<void> {
    const startedAt = Date.now();
    const generation = this.sessionGeneration;
    await this.leave.coordinator.request({
      scopes: "all",
      reason: "signout",
      proceed: async () => {
        this.#signingOut = true;
        try {
          await this.api.logout();
        } catch {
          // The local session is cleared even when the logout request is refused.
        } finally {
          this.#signingOut = false;
        }
        if (!this.isConnected || generation !== this.sessionGeneration) return;
        this.#returnToLogin(null, next);
        if (recoveryEmail) {
          await this.updateComplete;
          this.renderRoot
            .querySelector("dashboard-login-screen")
            ?.showResetSent(recoveryEmail, startedAt);
        }
      },
    });
  }

  async #onLocaleSelected(event: CustomEvent<{ code: string }>): Promise<void> {
    const { code } = event.detail;
    if (this.screen === "login") {
      this.#loginLocaleChoice += 1;
      setLocale(code);
      return;
    }
    const generation = this.sessionGeneration;
    await this.leave.coordinator.request({
      scopes: code === currentLocale() ? [] : "all",
      except: [this.renderRoot.querySelector("dashboard-profile-screen")].filter(
        (profile): profile is ProfileScreen => profile !== null,
      ),
      reason: "navigation",
      proceed: async () => {
        // Probes from before or during this write must not restore the old preference.
        this.#sessionLocaleChoice += 1;
        if (this.screen === "zone-repair") {
          if (this.isConnected && generation === this.sessionGeneration) setLocale(code);
          return;
        }
        try {
          await this.api.putLocale(code);
          if (!this.isConnected || generation !== this.sessionGeneration) return;
          this.#sessionLocaleChoice += 1;
          setLocale(code);
        } catch {
          // A refused preference write leaves the active language unchanged.
        }
      },
    });
  }

  private readonly leave = new LeaveController(this);

  private leaveConfirmation() {
    return this.leave.render({
      heading: t("unsaved.heading"),
      message: t("unsaved.message"),
      keepLabel: t("unsaved.keep"),
      discardLabel: t("unsaved.discard"),
    });
  }

  #permissionDialog(): TemplateResult | typeof nothing {
    const title = this.#permissionContinuation.title;
    if (!this.#permissionContinuation.open || !title) return nothing;
    const generation = this.sessionGeneration;
    return html`<wt-dialog
      data-test="permission-sign-in"
      .open=${true}
      .heading=${title}
      @wt-close=${(event: Event) => {
        if (event.target === event.currentTarget && generation === this.sessionGeneration)
          this.#permissionContinuation.stop();
      }}
    >
      <dashboard-login-screen
        .api=${this.api}
        .continuation=${true}
        .sessionGeneration=${this.sessionEpoch.current}
        .authenticationSubmitted=${(settlement: Promise<unknown>) => this.#permissionContinuation.trackAuthentication(settlement)}
        @logged-in=${(event: Event) => {
          event.stopPropagation();
          this.#permissionContinuation.complete();
        }}
      ></dashboard-login-screen>
      <wt-form-actions slot="footer"
        ><wt-button
          variant="secondary"
          slot="cancel"
          data-test="permission-stop"
          @click=${() => this.#permissionContinuation.stop()}
          >${t("action.cancel")}</wt-button
        ></wt-form-actions
      >
    </wt-dialog>`;
  }

  override render(): TemplateResult {
    // Nothing while the reload runs: a screen would show the refusal the box's own page explains.
    if (this.reloadingForReplacedBox) return html``;
    const stop = () => (this.safeEnd = "closed");
    const change = (parts: SafeModePart[]) => {
      this.safeError = "";
      this.turnOn = parts;
    };
    return html`${this.leaveConfirmation()} ${this.#permissionDialog()}
      ${restart.safeDialog({ off: this.offParts, selected: this.turnOn, change }, this.offParts.length > 0 && this.safeEnd, this.safeError, stop, this.#endSafeMode)}
      <dashboard-recovery-pack-dialog
        .api=${this.api}
        @recovery-pack-closed=${async (event: CustomEvent<Promise<void> | undefined>) => {
          await event.detail;
          void this.renderRoot.querySelector("dashboard-still-to-do")?.refresh();
        }}
      ></dashboard-recovery-pack-dialog>
      <dashboard-fresh-sign-in-dialog
        .api=${this.api}
        .onSetPassword=${(email: string) => void this.#onLogout(undefined, email)}
      ></dashboard-fresh-sign-in-dialog>
      <dashboard-about-dialog
        .open=${this.aboutOpen}
        .about=${this.about}
        @about-close=${() => (this.aboutOpen = false)}
      ></dashboard-about-dialog>
      ${this.#renderPage()}
      ${
        this.guideUrl
          ? html`<waitron-guide-sheet
              .href=${this.guideUrl}
              .locale=${currentLocale()}
              @guide-close=${this.#closeGuide}
            ></waitron-guide-sheet>`
          : nothing
      }`;
  }

  async #readAbout(): Promise<void> {
    try {
      const about = await this.api.getLegalAbout();
      if (this.isConnected) this.about = about;
    } catch {
      // The foot falls back to "About Waitron".
    }
  }

  #openAbout(): void {
    this.aboutOpen = true;
    if (this.about === null) void this.#readAbout();
  }

  #aboutFoot(): TemplateResult {
    const release = this.about?.release;
    return html`<wt-button
      class="about-foot"
      variant="ghost"
      size="sm"
      data-test="about-foot"
      @click=${() => this.#openAbout()}
      >${release ? fill("about.foot", { version: release.version }) : t("about.title")}</wt-button
    >`;
  }

  #renderPage(): TemplateResult {
    if (
      this.sessionPersonId === undefined &&
      (this.#permissionContinuation.open || this.#permissionContinuation.unresolved)
    ) {
      return html`<div class="login-page">
        ${this.#banner(false, false)}
        <div class="body">
          <p role="status">${t("permission_sign_in.unresolved")}</p>
          ${this.#permissionContinuation.open ? nothing : html`<wt-button data-test="permission-read-again" variant="secondary" @click=${() => void this.#permissionContinuation.readAgain()}>${t("permission_sign_in.read_again")}</wt-button>`}
        </div>
      </div>`;
    }
    if (this.screen === "login") {
      // The login controller repaints translated text without discarding credentials or account setup.
      return html`
        <div
          class="login-page"
          @wt-locale-selected=${(e: CustomEvent<{ code: string }>) => void this.#onLocaleSelected(e)}
        >
          ${this.#demoBar(false)} ${this.#banner(false, false)} ${this.#updateBar()}
          <div class="body">
            <dashboard-login-screen
              .api=${this.api}
              .checkingSession=${this.checkingSession}
              .noticeCode=${this.sessionNoticeCode}
              .sessionGeneration=${this.sessionEpoch.current}
              .authenticationSubmitted=${() => {
                this.sessionEpoch.advance();
                this.#permissionContinuation.notify();
              }}
              @local-login=${() => {
                this.localLogin = true;
                void this.#readAbout();
              }}
              @logged-in=${(event: Event) => void this.#onLoggedIn(event)}
            ></dashboard-login-screen>
            ${this.#poweredBy()} ${this.localLogin ? this.#aboutFoot() : nothing}
          </div>
        </div>
      `;
    }
    if (this.screen === "zone-repair") {
      return html`${this.leaveConfirmation()}
        <div
          class="login-page"
          @wt-locale-selected=${(event: CustomEvent<{ code: string }>) => void this.#onLocaleSelected(event)}
        >
          ${this.#banner(false, false)}
          <main class="body">
            <dashboard-venue-zone-repair
              .api=${this.api}
              .canConfigure=${this.#sessionPermissions.includes("venue.configure")}
              .admission=${this.tradingAdmission}
              .sessionKey=${`${this.myPersonId}:${this.sessionGeneration}`}
              .reload=${this.reload}
            ></dashboard-venue-zone-repair>
            ${
              !this.#sessionPermissions.includes("venue.configure")
                ? html`<p data-test="zone-sign-in-explanation">
                      ${t("zone_repair.sign_in_explanation")}
                    </p>
                    <wt-button data-test="zone-sign-in" @click=${() => void this.#onLogout()}
                      >${t("zone_repair.sign_in")}</wt-button
                    >`
                : nothing
            }
            <wt-button
              data-test="zone-logout"
              variant="secondary"
              @click=${() => void this.#onLogout()}
              >${t("action.logout")}</wt-button
            >
          </main>
        </div>`;
    }
    if (this.screen === "go-live")
      return goLivePage({
        banner: html`${this.#banner(false, false)} ${this.#safeNotice()}`,
        safeMode: this.offParts.length > 0,
        api: this.api,
        moduleContexts: this.#moduleContexts,
        sessionKey: `${this.myPersonId}:${this.sessionGeneration}`,
        personId: this.myPersonId,
        venueName: this.venueName,
        permissionContinuation: this.#permissionContinuation,
        localeSelected: (event) => void this.#onLocaleSelected(event),
        cancelled: () => void this.#leaveGoLive(false),
        identityChanged: () => void this.#rereadVenueName(),
        done: (event) => void this.#leaveGoLive(true, event.detail),
      });
    return html`
      <div
        class="shell"
        @focusin=${(e: FocusEvent) => this.#onShellFocusIn(e)}
        @keydown=${(e: KeyboardEvent) => this.#onLayoutKeydown(e)}
        @wt-locale-selected=${(e: CustomEvent<{ code: string }>) => void this.#onLocaleSelected(e)}
      >
        ${this.#demoBar(true)}
        <div class="banner-row">
          ${this.#banner(true, true)} ${this.#noticesInEditor() ? nothing : this.#notices()}
        </div>
        <div class=${classMap({ layout: true, "drawer-open": this.drawerOpen })}>
          <!-- At desktop width the sidebar is in-flow; below the
               breakpoint (Task 12) it becomes the off-canvas drawer the hamburger toggles. When it is
               off-canvas AND closed (narrow && not drawerOpen) it is inert, so its nav buttons
               leave the tab order + a11y tree rather than lurking off-screen ahead of every visible
               control; it is interactive at desktop width and whenever the drawer is open. -->
          <aside
            class=${classMap({ sidebar: true, folded: this.#folded() })}
            ?inert=${this.narrow && !this.drawerOpen}
          >
            ${this.#folded() ? this.#strip() : this.#nav()}
          </aside>
          <!-- The scrim behind the open drawer — a tap on it closes the drawer. Rendered only while open;
               the drawer is force-closed on the transition
               to desktop (#onBreakpointChange), so this never renders at desktop width.
               aria-hidden: it is a decorative veil, not an interactive control in the a11y tree. -->
          ${
            this.drawerOpen
              ? html`<div
                  class="scrim"
                  aria-hidden="true"
                  @click=${() => (this.drawerOpen = false)}
                ></div>`
              : nothing
          }
          <main class="main" tabindex="0">
            ${
              this.contentLanguageError
                ? html`<div data-test="content-language-error">
                    ${dashboardReadNotice(this.contentLanguageError.error, () => this.#loadContentLanguages(), t("content_languages.load_error"))}
                  </div>`
                : nothing
            }
            <div class="body" @wt-edit-product=${this.#onEditProduct}>
              ${
                this.contentLanguagesReady
                  ? keyed(`${currentLocale()}/${this.#screenAccountEpoch}`, this.#renderScreen())
                  : this.contentLanguageError === null
                    ? this.#languageRead.render("content-language-loading")
                    : nothing
              }
            </div>
          </main>
        </div>
        ${this.#renderProfileModal()} ${this.#renderSettingSearch()}
      </div>
    `;
  }

  /** The floor plan editor's modal makes everything outside its own subtree inert, so there the
   * shell's notices are slotted into the editor instead of the banner row. */
  #noticesInEditor(): boolean {
    return this.screen === "floor-plan" && this.contentLanguagesReady;
  }

  #saveReporters = new Map<StringKey, { generation: number; report: (name?: string) => void }>();

  readonly #lateRefusalFor = (key: StringKey): (() => void) => this.#lateSaveReporter(key);

  #lateSaveReporter(key: StringKey): (name?: string) => void {
    const generation = this.sessionGeneration;
    const existing = this.#saveReporters.get(key);
    if (existing?.generation === generation) return existing.report;
    const report = (name = "") => {
      if (generation === this.sessionGeneration) this.saveRefusal = { key, name };
    };
    this.#saveReporters.set(key, { generation, report });
    return report;
  }

  #saveLayout?: { screen: Element; stack: HTMLElement; disconnect: () => void };

  #watchSavePlacement(): void {
    const stack = this.renderRoot.querySelector<HTMLElement>(".toast-stack");
    const main = this.renderRoot.querySelector("main");
    const screen = main?.querySelector(".body > *");
    const floating = stack?.querySelector("wt-banner");
    if (floating && this.#saveLayout?.screen === screen && this.#saveLayout?.stack === stack)
      return;
    this.#saveLayout?.disconnect();
    this.#saveLayout = undefined;
    if (!stack) return;
    if (!floating) {
      stack.style.removeProperty("margin-block-start");
      return;
    }
    if (!main || !screen) return;
    const place = () => {
      const root = screen.shadowRoot;
      const backup = root?.querySelector("dashboard-backup-front")?.shadowRoot;
      const title = root?.querySelector("h1") ?? backup?.querySelector("h1");
      const heading = title?.closest("header, .heading, .page-heading") ?? title;
      const tabs = root?.querySelector("wt-tabs")?.shadowRoot?.querySelector('[part="tab-row"]');
      const list = root?.querySelector("dashboard-staff-list")?.shadowRoot ?? root;
      const table = [...(list?.querySelectorAll("wt-data-table") ?? [])].find(
        (item) => item.getBoundingClientRect().height > 0,
      )?.shadowRoot;
      const origin = (
        stack.assignedSlot?.parentElement ?? stack.parentElement
      )?.getBoundingClientRect().bottom;
      if (origin === undefined) return;
      const panel = root?.querySelector(".side floor-plan-tables-panel");
      const banner = stack.querySelector("wt-banner");
      if (banner) {
        banner.style.maxWidth = panel
          ? `${stack.getBoundingClientRect().right - panel.getBoundingClientRect().left}px`
          : "";
      }
      const controls = [
        heading,
        (backup ?? root)?.querySelector("[data-test=backup-admin-sign-in]"),
        tabs,
        panel?.shadowRoot?.querySelector(".foot"),
        ...(screen.matches("dashboard-overview-screen")
          ? (root?.querySelectorAll('[role="alert"], wt-card:has([role="alert"])') ?? [])
          : []),
        root?.querySelector("[data-first-read-failed]"),
        table?.querySelector('[part="toolbar"]'),
        table?.querySelector('[part="table-head"]'),
        table?.querySelector("[data-first-read-failed]"),
      ];
      const bottom = Math.max(
        origin,
        ...controls.map((part) => part?.getBoundingClientRect().bottom ?? 0),
      );
      // On short screens leave the close button in view while the page scrolls underneath.
      const room = window.innerHeight - origin - stack.offsetHeight;
      stack.style.marginBlockStart = `clamp(0px, ${bottom - origin}px, calc(${room}px - 2 * var(--wt-space-2)))`;
    };
    const observer = new ResizeObserver(place);
    observer.observe(stack);
    observer.observe(screen);
    observer.observe(main);
    main.addEventListener("scroll", place);
    this.#saveLayout = {
      screen,
      stack,
      disconnect: () => {
        main.removeEventListener("scroll", place);
        observer.disconnect();
      },
    };
    place();
  }

  #closeSaveRefusal(event: Event): void {
    const screen = this.renderRoot.querySelector("main .body > *");
    const target =
      screen?.shadowRoot?.querySelector("h1") ?? this.renderRoot.querySelector<HTMLElement>("main");
    ListRefusalActions.closeAndFocus(
      event,
      () => {
        this.saveRefusal = null;
      },
      target,
    );
  }

  @state() private stoppedModules: string[] = [];
  @state() private offParts: SafeModePart[] = [];
  @state() private turnOn: SafeModePart[] = [];
  private safeFailure?: { parts: string[]; stopped: boolean };
  @state() private safeEnd: "idle" | "closed" | "confirm" | "busy" | "done" = "idle";
  private safeError = "";

  async #askEndSafeMode(): Promise<void> {
    if (!(await safeMode.allowed(this.#sessionPermissions, this.#permissionContinuation))) return;
    const error = await this.#probeSession(undefined, "parts");
    if (error === undefined) return;
    if (!this.offParts.length || !this.#sessionPermissions.includes("node.manage")) return;
    this.turnOn = [];
    this.safeError = error;
    this.safeEnd = "confirm";
  }

  #safeRestart!: restart.RestartWait;
  #afterSafeRestart(): void {
    setTimeout(() => {
      if (this.isConnected && this.safeEnd === "done") void this.#probeSession();
    }, 2000);
  }

  #endSafeMode = async (): Promise<void> => {
    this.safeEnd = "busy";
    const result = await safeMode.turnOn(this.api, this.turnOn);
    if (typeof result === "string") {
      this.safeError = result;
      this.safeEnd = "confirm";
      return;
    }
    this.#safeRestart = result;
    this.safeEnd = "done";
    this.#afterSafeRestart();
  };

  #safeNotice(slot?: string) {
    const done = this.safeEnd === "done";
    const { offParts, safeFailure } = this;
    const failed = this.#safeRestart?.failed;
    return restart.safeNotice(offParts, safeFailure, done, failed, this.#askEndSafeMode, slot);
  }

  #notices(slot?: string): TemplateResult {
    return html`${this.#diskStopScreen(slot)} ${this.#safeNotice(slot)} ${this.#updateBar(slot)}
      <div class="toast-stack" slot=${slot ?? nothing}>
        ${
          this.saveRefusal === null
            ? nothing
            : html`<wt-banner
                data-test="save-refusal"
                variant="floating-dismissible"
                tone="error"
                .message=${fill(this.saveRefusal.key, { name: this.saveRefusal.name })}
                .closeLabel=${t("action.close")}
                @wt-close=${this.#closeSaveRefusal}
              ></wt-banner>`
        }
        ${alertToastView({
          notice: this.alertToast,
          held: this.accountMenuOpen || this.#alertArrivals.held,
          alerts: this.alerts,
          canOpen: this.#canOpenScreen,
          activate: (event) => this.#onToastActivate(event),
          close: (event) => this.#onToastClose(event),
          dismiss: (notice) => {
            if (this.alertToast === notice) this.alertToast = null;
          },
        })}
        ${this.#monthNotice.view()} ${this.#backupNotice.view()}
      </div>`;
  }

  #spaceStep(close: () => void): TemplateResult | typeof nothing {
    if (this.screen === "backup") return nothing;
    return this.#canOpenScreen("backup")
      ? noticeButton("toast-go-to-backups", goToLabel("backup"), () => {
          close();
          this.#selectScreen("backup");
        })
      : noticeButton(
          "toast-admin-sign-in",
          t("staff.sign_in_as_admin"),
          () => void this.#onLogout("backup"),
        );
  }

  async #signInForDiskStop(): Promise<void> {
    const result = await signInInPlace(
      this.#permissionContinuation,
      "system.manage",
      "permission_sign_in.disk",
    );
    if (result === "signed-in" && this.#canOpenScreen("box-status")) {
      this.#selectScreen("box-status", () => void this.#focusMain(), "disk");
    }
  }

  #diskStopScreen(slot?: string): TemplateResult {
    const open =
      this.diskStop?.stopped === true &&
      this.screen !== "box-status" &&
      this.screen !== "check-card-payments" &&
      !this.#permissionContinuation.open &&
      !this.leave.asking;
    const canOpenBoxStatus = this.#canOpenScreen("box-status");
    return html`<wt-stop-screen
      .open=${open}
      data-test="disk-stop-screen"
      slot=${slot ?? nothing}
      .heading=${t("disk_stop.heading")}
      .description=${t("disk_stop.description")}
      ><wt-button
        @click=${() =>
          canOpenBoxStatus
            ? this.#selectScreen("box-status", () => void this.#focusMain(), "disk")
            : void this.#signInForDiskStop()}
        >${t(canOpenBoxStatus ? "disk_stop.open_box_status" : "disk_stop.sign_in_as_manager")}</wt-button
      ></wt-stop-screen
    >`;
  }

  #updateBar(slot?: string): TemplateResult | typeof nothing {
    // A reset box has its own notice, with its own Reload, on the sign-in page.
    if (!this.updateAvailable || this.sessionNoticeCode === "node.reset") return nothing;
    return html`<wt-banner
      data-test="update-bar"
      slot=${slot ?? nothing}
      message=${t("update.message")}
      action-label=${t("update.reload")}
      @wt-banner-action=${() => this.reload()}
    ></wt-banner>`;
  }

  /** Out of Go live, for the live Dashboard once the restaurant is live. */
  async #leaveGoLive(live: boolean, reported?: Promise<void>): Promise<void> {
    if (live) await this.#probeSession();
    if (this.screen !== "go-live") return;
    this.#selectScreen("overview", () => void this.#focusMain());
    await this.#alertArrivals.holdUntil(reported, () => {
      this.#alertQueries.release("listAlerts");
      this.#watchAlerts();
    });
    void this.renderRoot.querySelector("dashboard-still-to-do")?.refresh();
  }

  #demoBar(authenticated: boolean): TemplateResult | typeof nothing {
    if (this.onboardingIntent !== "demo" && this.onboardingIntent !== "prepare") return nothing;
    const prepare = authenticated && this.onboardingIntent === "prepare";
    const running = prepare && this.diskStop?.goingLive === true;
    const links = [
      ...(prepare ? goLiveLinks(running, this.#sessionPermissions.includes("node.manage")) : []),
      { label: t("demo_bar.dashboard"), href: "/", current: true },
      { label: t("demo_bar.device"), href: "/app/" },
      ...(this.onboardingIntent === "demo" &&
      (!authenticated || this.#sessionPermissions.includes("person.admin"))
        ? [{ label: t("nav.email_inbox"), href: "/email" }]
        : []),
      ...(!authenticated || this.#canOpenScreen("demo-printer")
        ? [{ label: t("demo_printer.title"), href: "/demo-printer" }]
        : []),
    ];
    return html`<wt-demo-bar
      data-test="demo-bar"
      .modeLabel=${running ? "" : t(`mode.${this.onboardingIntent}`)}
      .navigationLabel=${t("demo_bar.navigation")}
      .links=${links}
    ></wt-demo-bar>`;
  }

  #poweredBy(where = "powered-by"): TemplateResult | typeof nothing {
    const state = this.#venueLogo.state;
    return state.kind === "logo" && !state.failed
      ? html`<wt-powered-by class=${where} label=${t("login.powered_by")}></wt-powered-by>`
      : nothing;
  }

  #brandMark(): TemplateResult {
    const state = this.#venueLogo.state;
    if (state.kind === "waiting") {
      return html`<wt-venue-logo class="venue-logo" size="banner"></wt-venue-logo>`;
    }
    if (state.kind === "none") return this.#lockup();
    const { logo } = state;
    return html`<wt-venue-logo
      class="venue-logo"
      size="banner"
      light=${logo.light}
      dark=${logo.dark ?? nothing}
      alt=""
      @wt-logo-error=${() => reportVenueLogoFailure(logo)}
      @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
      >${this.#lockup("fallback")}</wt-venue-logo
    >`;
  }

  /** The lockup is in the light DOM even while a venue's logo is drawn, so ask what is shown. */
  #lockupShown(): boolean {
    const state = this.#venueLogo.state;
    return state.kind === "none" || (state.kind === "logo" && state.failed);
  }

  #lockup(slot?: string): TemplateResult {
    return html`<wt-waitron-lockup class="brand-logo" slot=${slot ?? nothing}></wt-waitron-lockup>`;
  }

  #banner(authenticated: boolean, hasNav: boolean): TemplateResult {
    return html`<header class="brand-banner" data-test="brand-banner">
      <div class="brand-identity">
        ${
          authenticated && hasNav
            ? html`<wt-button
                class="nav-toggle"
                variant="ghost"
                data-test="nav-toggle"
                aria-label=${this.narrow && this.waitingBookings ? t("nav.toggle") + ", " + tKit("nav.bookings") + " " + this.waitingBookings : t("nav.toggle")}
                aria-expanded=${String(this.narrow ? this.drawerOpen : !this.sidebarFolded)}
                @click=${() => this.#onNavToggle()}
                ><wt-icon name="hamburger"></wt-icon>${this.#bookingBadge(this.narrow)}</wt-button
              >`
            : nothing
        }
        <div class=${classMap({ "brand-line": true, "on-lockup": this.#lockupShown() })}>
          ${this.#brandMark()}
          <span class="venue-row"
            ><span class="venue">
              <span class="venue-name" data-test="venue-name">${this.venueName}</span>
              ${
                this.onboardingIntent === "live"
                  ? html`<span class="mode-indicator" data-test="mode-indicator"
                      >${t("mode.live")}</span
                    >`
                  : nothing
              }
            </span>
            ${authenticated ? this.#poweredBy("banner-powered-by") : nothing}</span
          >
        </div>
      </div>
      <div class="banner-actions">
        ${
          authenticated
            ? nothing
            : html`<dashboard-problem-report
                data-test="problem-report"
                .navigationScreens=${REPORT_SCREENS}
              ></dashboard-problem-report>`
        }
        ${
          authenticated
            ? nothing
            : html`<wt-theme-chooser
                data-test="theme-chooser"
                .active=${this.#theme.choice}
                .labels=${this.#themeLabelsFor(currentLocale())}
              ></wt-theme-chooser>`
        }
        ${
          authenticated
            ? nothing
            : html`<wt-language-chooser
                data-test="language-chooser"
                .active=${currentLocale()}
                .loadLocales=${this.#loadLocales}
              ></wt-language-chooser>`
        }
        ${
          authenticated
            ? html`${
                  this.alertsVisible
                    ? html`<dashboard-alerts-bell
                        data-test="alerts-bell"
                        .alerts=${this.alerts}
                        .error=${this.alertError}
                        @dismiss-alert-error=${() => (this.alertError = null)}
                        .readError=${this.alertReadError}
                        .retryRead=${this.#retryAlertRead}
                        .busyKey=${this.alertBusyKey}
                        .canOpen=${this.#canOpenScreen}
                        @wt-alert-handle=${(e: CustomEvent<{ incidentId: string; key: string }>) =>
                          void this.#onAlertHandle(e)}
                        @wt-alerts-see-all=${(e: Event) => {
                          e.stopPropagation();
                          this.#selectScreen("alerts");
                        }}
                        @wt-alert-go-to=${this.#onAlertGoTo}
                      ></dashboard-alerts-bell>`
                    : nothing
                }
                <wt-help-switch data-test="help-switch" label=${t("help.label")}></wt-help-switch>
                <dashboard-problem-report
                  data-test="problem-report"
                  .api=${this.#confinedToInvoices() ? undefined : this.api}
                  .navigationScreens=${REPORT_SCREENS}
                ></dashboard-problem-report>
                ${keyed(
                  this.sessionPersonId,
                  accountMenu({
                    displayName: this.#sessionDisplayName,
                    email: this.#sessionEmail,
                    theme: this.#theme.choice,
                    themeLabels: this.#themeLabelsFor(currentLocale()),
                    loadLocales: this.#loadLocales,
                    onOpen: (open) => {
                      this.accountMenuOpen = open;
                    },
                    current: this.screen,
                    canOpen: this.#canOpenScreen,
                    onPage: (screen) => this.#selectScreen(screen),
                    onProfile: () => this.#openProfile(),
                    onAbout: () => this.#openAbout(),
                    onLogout: () => void this.#onLogout(),
                  }),
                )}`
            : nothing
        }
      </div>
    </header>`;
  }

  #selectScreen(screen: ScreenId, proceeded?: () => void, view?: string): void {
    const destination = this.#permittedScreen(screen);
    const removeQuery = this.#departingViewQuery(destination);
    const navigate = () => {
      switch (destination) {
        case "box-status":
          return this.#writeNavigationPath(
            view === "disk" ? boxStatusAddress("disk") : "/box-status",
            removeQuery,
          );
        case "sales":
          return this.#writeNavigationPath("/sales", removeQuery);
        case "opening-hours":
          return this.screen === "venue-operations" ||
            view !== undefined ||
            this.calendarNavView !== undefined
            ? this.#writeNavigationPath(
                view === undefined
                  ? "/opening-hours"
                  : `/opening-hours/view/${encodePathSegment(view)}`,
                removeQuery,
              )
            : this.#writeScreenUrl(destination, false, removeQuery);
        case "venue-operations":
          return this.#writeNavigationPath("/venue-operations", removeQuery);
        case "products":
          return this.#url.write(
            { dashboard: destination, "rename-folder": null, "folder-color": null },
            false,
            removeQuery,
          );
        case "menus":
          return this.#url.write(
            {
              dashboard: destination,
              menu: null,
              rename: null,
              view: null,
              ...clearStructureAddress,
            },
            false,
            removeQuery,
          );
        case "set-menus":
          return this.#url.write(
            {
              dashboard: destination,
              setMenu: null,
              view: null,
              [dishVariantsEditor]: null,
              ...clearCustomerStyle,
            },
            false,
            removeQuery,
          );
        default:
          return this.#writeScreenUrl(destination, false, removeQuery);
      }
    };
    const navigation = navigate();
    void Promise.resolve(navigation).then((outcome) => {
      if (outcome === "proceeded" && this.isConnected && this.screen === destination) {
        this.#openGroupOf(destination);
        this.drawerOpen = false;
        this.navSearch = "";
        proceeded?.();
      }
    });
  }

  /** For a control that its own navigation takes away, which would drop focus to the page. */
  async #focusMain(): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("wt-stop-screen")?.updateComplete;
    const main = this.renderRoot.querySelector<HTMLElement>(".main");
    if (main === null) return;
    main.tabIndex = -1;
    main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
    main.focus();
  }

  #onAlertGoTo(event: CustomEvent<AlertDestination>): void {
    event.stopPropagation();
    const { screen, orderId: order, reportDay, path } = event.detail;
    if (path && this.#permittedScreen(screen as ScreenId) === screen) {
      if (screen === "box-status" && location.pathname === path)
        return this.renderRoot.querySelector("dashboard-box-status-screen")?.restoreTab();
      return void this.#writeNavigationPath(path, this.#departingViewQuery(screen));
    }
    if (screen === "orders" && order && this.#permittedScreen(screen) === screen)
      void this.#url.write({ dashboard: screen, order }, false, this.#departingViewQuery(screen));
    else if (screen === "sales" && reportDay && this.#permittedScreen(screen) === screen) {
      if (this.salesReportDay === reportDay) this.salesVisit++;
      void this.#url.write(
        { dashboard: screen, "daily-report": reportDay, view: null },
        false,
        this.#departingViewQuery(screen),
      );
    } else if (screen === "handover-intervals" && this.screen === screen)
      void this.#focusDifferences();
    else if (screen === "handover-intervals")
      this.#selectScreen(screen, () => void this.#focusDifferences());
    else this.#selectScreen(screen);
  }
  async #focusDifferences() {
    await this.updateComplete;
    const screen = this.renderRoot.querySelector("dashboard-handover-intervals-screen");
    await screen?.updateComplete;
    screen?.shadowRoot?.querySelector("dashboard-copied-bills-list")?.focusDifferences();
  }

  #onEditProduct(event: CustomEvent<{ productId: string }>): void {
    event.stopPropagation();
    const screen = this.#permittedScreen("products");
    if (screen !== "products") return;
    void this.#url.write({ dashboard: screen, view: null, product: event.detail.productId });
  }

  #mayOpen(item: AccessRule & { screen?: ScreenId }): boolean {
    if (
      item.screen === "approvals" &&
      mayApproveHours(this.#enabledModules, this.#sessionPermissions)
    )
      return true;
    if (item.everyone) return !this.#confinedToInvoices();
    return mayOpenRule(this.#sessionPermissions, item);
  }

  /** A session holding `invoice.inspect` alone: it opens only Invoices and its own account. */
  #confinedToInvoices(): boolean {
    return (
      this.#sessionPermissions.length === 1 && this.#sessionPermissions[0] === "invoice.inspect"
    );
  }

  #searchHidden(): boolean {
    return this.#ownPagesOnly() || this.#confinedToInvoices();
  }

  #ownPagesOnly(): boolean {
    if (this.#confinedToInvoices()) return false;
    return (
      !CORE_NAV_ITEMS.some((item) => !item.everyone && this.#mayOpen(item)) &&
      ![...this.#activeScreens.values()].some(({ screen }) => this.#mayRead(screen))
    );
  }

  #settingsPanels(): (VenueSettingsPanel & { order: number })[] {
    const core = coreSettingsPanels(
      this.api,
      this.request,
      this.#sessionPermissions,
      this.#enabledModules,
      this.#lateRefusalFor,
      this.#permissionContinuation,
      this.#activePanels.find(
        ({ panel, handle }) => this.#mayRead(panel) && handle.changeTaxDetails,
      )?.handle.changeTaxDetails,
    );
    const modules = this.#activePanels
      .filter(({ panel }) => this.#mayRead(panel))
      .map(({ panel, handle }) => ({
        key: panel.id,
        tab: panel.tab as VenueSettingsTab,
        order: panel.order ?? 0,
        render: (onConnectionFailure?: VenueConnectionFailure) =>
          html`${keyed(this.#moduleAccountEpoch, handle.render(!this.#sessionPermissions.includes(panel.requiresPermission), onConnectionFailure))}`,
      }));
    return [...core, ...modules].sort((a, b) => a.order - b.order);
  }

  #permittedScreen(requested: string | null): ScreenId {
    if (this.#confinedToInvoices()) return "invoices";
    if (requested === "my-schedule") return requested;
    if (requested === "go-live" && ["prepare", "live"].includes(this.onboardingIntent ?? ""))
      return requested;
    if (requested === "my-hours" && this.#enabledModules.includes("workforce")) return requested;
    const item = [...CORE_NAV_ITEMS, ...UNLISTED_SCREENS].find(
      (entry) => entry.screen === requested,
    );
    if (this.#ownPagesOnly() && (item === undefined || !this.#mayOpen(item))) return "my-schedule";
    if (requested === "alerts") return "alerts";
    const fallback =
      DEFAULT_CORE_SCREENS.find((screen) =>
        CORE_NAV_ITEMS.some((entry) => entry.screen === screen && this.#mayOpen(entry)),
      ) ??
      [...this.#activeScreens.values()].find(({ screen }) => this.#mayRead(screen))?.screen.id ??
      "my-schedule";
    if (
      requested === "demo-printer" &&
      this.onboardingIntent !== "demo" &&
      this.onboardingIntent !== "prepare"
    )
      return fallback;
    if (requested === "staff" && this.#url.read("contract")) {
      const contracts = this.#activeScreens.get("contracts");
      if (!contracts || !this.#mayRead(contracts.screen)) return fallback;
    }
    if (item && this.#mayOpen(item)) return item.screen;
    if (requested !== null) {
      const active = this.#activeScreens.get(requested);
      if (active && this.#mayRead(active.screen)) return requested;
    }
    return fallback;
  }

  #screenWrite() {
    // The old screen stays drawn until the next render, and must not hold the sign-in address.
    if (this.screen === "login") return undefined;
    return (
      this.renderRoot.querySelector("dashboard-menus-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-staff-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-access-roles-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-printers-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-products-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-set-menus-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-appearance-screen")?.blocksNavigation() ??
      this.renderRoot.querySelector("dashboard-my-hours-panel")?.blocksNavigation() ??
      this.#activeScreens.get(this.screen)?.handle.blocksNavigation?.()
    );
  }

  readonly #url = new UrlStateController(this, () => this.#onHistory(), {
    ...dashboardPath,
    keepUnlisted: [
      ...(dashboardPath.keepUnlisted ?? []),
      ...DASHBOARD_MODULES.flatMap((c) =>
        contributedScreens(c).map(({ screen }) => screen.id),
      ).filter((id) => dashboardPath.children[id] === undefined),
    ],
    leave: {
      isDirty: () => Boolean(this.#screenWrite()) || this.leave.coordinator.isDirty(),
      request: async (proceed, signal, destination) => {
        const menus = this.renderRoot.querySelector("dashboard-menus-screen");
        const pendingSave = menus?.pendingMenuSave;
        if (pendingSave) await pendingSave;
        const screenWrite = this.#screenWrite();
        if (screenWrite === true) return "busy";
        if (screenWrite) await screenWrite;
        const next = new URL(destination);
        const requested = pathScreen(next);
        const profile = this.renderRoot.querySelector<ProfileScreen>("dashboard-profile-screen");
        const moduleScopes =
          !this.profileOpen && requested === this.screen
            ? this.screen === "menus"
              ? menus?.navigationScopes(next)
              : this.screen === "products"
                ? this.renderRoot.querySelector("dashboard-products-screen")?.navigationScopes(next)
                : this.screen === "options"
                  ? this.renderRoot
                      .querySelector("dashboard-modifiers-screen")
                      ?.navigationScopes(next)
                  : this.screen === "set-menus"
                    ? this.renderRoot
                        .querySelector("dashboard-set-menus-screen")
                        ?.navigationScopes(next)
                    : this.screen === "appearance"
                      ? this.renderRoot
                          .querySelector("dashboard-appearance-screen")
                          ?.navigationScopes(next)
                      : this.#activeScreens.get(this.screen)?.handle.navigationScopes?.(next)
            : undefined;
        const scopes =
          moduleScopes ??
          (requested === "profile"
            ? []
            : this.profileOpen && requested === this.screen && profile
              ? [profile]
              : "all");
        return this.leave.coordinator.request({
          scopes,
          reason: "navigation",
          proceed,
          signal,
        });
      },
    },
  });

  readonly #unitsAddress = new UnitsAddress(this.#url);
  readonly #coursesAddress = new CoursesAddress(this.#url);
  readonly #staffAddress = new StaffAddress(this.#url);
  readonly #accessRoleAddress = new AccessRoleAddress(this.#url);

  #departingViewQuery(destination: ScreenId): readonly string[] {
    return destination === this.screen
      ? []
      : (this.#activeScreens.get(this.screen)?.screen.viewQueryKeys ?? []);
  }

  @state() private salesVisit = 0;
  @state() private salesReportDay: string | null = null;

  #requestedSalesReportDay(): string | null {
    const day = this.#url.read("daily-report");
    return day !== null && isCalendarDate(day) ? day : null;
  }

  #writeScreenUrl(screen: ScreenId, replace = false, removeQuery: readonly string[] = []) {
    const changesScreen = this.#url.read("dashboard") !== screen;
    const view: Record<string, null> = changesScreen ? { view: null } : {};
    const day = changesScreen ? clearedDayAddress : {};
    const dailyReport = screen === "sales" ? this.#requestedSalesReportDay() : null;
    return this.#url.write(
      { dashboard: screen, "daily-report": dailyReport, ...view, ...day },
      replace,
      removeQuery,
    );
  }

  /** A session re-probe keeps the already resolved screen beneath the profile modal. */
  #applyRequestedScreen(requested: string | null): void {
    if (this.tradingAdmission.state !== "ready") {
      this.profileOpen = false;
      this.screen = "zone-repair";
      return;
    }
    if (requested === "payments" && this.#url.read("view") === "providers") {
      this.#url.write(
        { dashboard: "modules", view: "card-providers", state: "all", returnTo: "card-readers" },
        true,
      );
      requested = "modules";
    }
    const moved = movedDashboardPage(requested);
    if (moved) {
      const destination = this.#permittedScreen(moved.screen);
      const view = destination === moved.screen ? moved.view : null;
      const changes: Record<string, string | null> = { dashboard: destination, view };
      if (view === "periods" && this.#url.read("view") === "new") changes.period = "new";
      this.#url.write(changes, true);
      requested = destination;
    }
    this.profileOpen = requested === "profile";
    if (this.profileOpen && this.screen !== "login") return;
    this.screen = this.#permittedScreen(this.profileOpen ? null : requested);
    this.salesReportDay = this.screen === "sales" ? this.#requestedSalesReportDay() : null;
    const view = this.#url.read("view");
    this.calendarNavView =
      this.screen === "opening-hours" &&
      requested === this.screen &&
      view !== null &&
      this.#calendarNav.has(view)
        ? view
        : undefined;
  }

  #writeCurrentUrl(replace: boolean): void {
    if (this.profileOpen) this.#url.write({ dashboard: "profile" }, replace);
    else {
      if (this.screen !== "venue-operations" || this.#url.read("view") !== "online-booking")
        this.#writeScreenUrl(this.screen, replace);
      this.#beneathProfile = navigationGuardFor(window)?.href ?? location.href;
    }
  }

  /** A pushed navigation, so the browser's Back button closes the modal. */
  #openProfile(): void {
    this.#url.write({ dashboard: "profile" }, false);
  }

  /** Replaces the current entry, so "profile" does not stay behind as its own Back-button stop. A
   * Back-button close goes through `#onHistory` instead. */
  #closeProfile(): void {
    const guard = navigationGuardFor(window);
    if (this.#beneathProfile !== null && guard !== undefined)
      void guard.write(this.#beneathProfile, true);
    else this.#writeScreenUrl(this.screen, true);
  }

  readonly #onHistory = (): void => {
    this.#permissionContinuation.follow(new URL(navigationGuardFor(window)?.href ?? location.href));
    this.#closeSettingSearch();
    if (
      this.screen === "login" ||
      this.sessionPersonId === undefined ||
      this.tradingAdmission.state !== "ready"
    )
      return;
    this.#applyRequestedScreen(this.#url.read("dashboard"));
    this.#writeCurrentUrl(true);
    this.drawerOpen = false;
    this.#historyNavigationCount++;
    diag.record("info", "nav", { screen: this.screen });
  };

  #onLayoutKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !belongsToComposition(e) && this.drawerOpen) this.drawerOpen = false;
  }

  #permittedNav(): { group: NavGroup; pages: NavPage[] }[] {
    const shown = (items: NavItem[]): (NavPage & { order: number })[] =>
      items
        .filter((item) => item.screen !== "email" || this.onboardingIntent !== "demo")
        .filter((item) => this.#mayOpen(item))
        .map((item) => ({
          screen: item.screen,
          label: t(item.labelKey),
          ...(item.screen === "email" &&
            this.onboardingIntent === "prepare" && { alias: t("nav.email_inbox") }),
          order: item.order,
          icon: item.icon,
        }));
    if (this.#ownPagesOnly()) {
      const pages = shown(CORE_NAV_ITEMS).map((page) => ({ ...page, icon: undefined }));
      return [{ group: overviewNav, pages }];
    }
    return NAV_GROUPS.map((group) => {
      const modules = (this.#navGroups.get(group.id) ?? []).map((screen) => ({
        screen: screen.id,
        label: tKit(screen.navLabelKey),
        order: screen.order,
        icon: screen.icon,
      }));
      const views = [...this.#calendarNav].flatMap(([calendarView, placement]) =>
        placement.group === group.id
          ? [
              {
                screen: "opening-hours",
                calendarView,
                label: tKit(placement.labelKey),
                order: placement.order,
              },
            ]
          : [],
      );
      const pages: (NavPage & { order: number })[] = [...shown(group.items), ...modules, ...views];
      return { group, pages: pages.sort((a, b) => a.order - b.order) };
    });
  }

  #shownNav(): { group: NavGroup; current: boolean; pages?: NavPage[] }[] {
    const searchHidden = this.#searchHidden();
    return this.#permittedNav().map(({ group, pages }) => {
      const current = pages.some((page) => this.#isCurrentNavPage(page));
      if (searchHidden) return { group, current, pages };
      const heading = group.headerKey === undefined ? "" : t(group.headerKey);
      const matched = navMatches(this.navSearch, pages, heading);
      return { group, current, pages: matched.length > 0 ? matched : undefined };
    });
  }

  #searchDestinations(): NavSearchDestination[] {
    const pages = this.#permittedNav().flatMap(({ group, pages }) =>
      pages
        .filter((page) => page.calendarView === undefined)
        .map((page) => ({ ...page, heading: group.headerKey ? t(group.headerKey) : "" })),
    );
    const tabs = new Set(this.#settingsPanels().map((panel) => panel.tab));
    return collectSearchDestinations({
      pages,
      declarations: [
        ...this.#coreSettingDestinations.filter(
          (item) =>
            pages.some((page) => page.screen === item.screen) &&
            (!item.id.startsWith("dashboard:device-profile:") ||
              this.#sessionPermissions.includes("venue.configure")),
        ),
        ...DASHBOARD_MODULES.filter((c) => this.#enabledModules.includes(c.module)).flatMap(
          (c) => c.searchDestinations ?? [],
        ),
      ],
      guestBooking: !!this.#moduleContexts.get("bookings")?.guestBooking,
      calendarViews: this.#calendarViews(this.#moduleContexts.get("bookings")?.guestBooking),
      settingsTabs: VENUE_SETTINGS_TABS.filter((tab) => tabs.has(tab)).map((id) => ({
        id,
        label: t(TAB_LABELS[id]),
      })),
      permissions: this.#sessionPermissions,
      label: tKit,
      knownScreens: [
        ...CORE_SCREENS,
        ...DASHBOARD_MODULES.flatMap((c) => contributedScreens(c).map(({ screen }) => screen.id)),
      ],
    });
  }

  async #openSearchDestination(destination: NavSearchDestination): Promise<void> {
    if (destination.setting) {
      await this.#resolveSetting(destination);
      return;
    }
    const current = this.#searchDestinations().find(
      (item) => item.id === destination.id && item.href === destination.href,
    );
    if (!current || current.setting) return;
    await this.#navigateSearch(current, current.href);
  }

  #writeNavigationPath(path: string, removeQuery: readonly string[] = []) {
    const guard = navigationGuardFor(window);
    const url = new URL(guard?.href ?? location.href);
    url.pathname = path;
    for (const key of removeQuery) url.searchParams.delete(key);
    return guard?.write(url);
  }

  async #navigateSearch(current: NavSearchDestination, path: string): Promise<void> {
    const previousUrl = location.href;
    const outcome = await this.#writeNavigationPath(path, this.#departingViewQuery(current.screen));
    if (outcome === "proceeded" && this.isConnected && this.screen === current.screen) {
      this.#openGroupOf(current.screen);
      this.drawerOpen = false;
      this.navSearch = "";
      if (current.setting && current.screen === "device-profiles" && location.href === previousUrl)
        this.renderRoot.querySelector("dashboard-device-profiles-screen")?.revealAddressedSection();
    }
  }

  readonly #settingRead = new FirstListRead(this, () => this.settingSearch?.status === "loading");

  #closeSettingSearch(): void {
    this.#settingSearchEpoch += 1;
    this.settingSearch = undefined;
  }

  async #resolveSetting(destination: NavSearchDestination, selected?: string): Promise<void> {
    const declaration = destination.setting;
    if (!declaration) return;
    const epoch = ++this.#settingSearchEpoch;
    this.settingSearch = {
      destination,
      status: "loading",
      candidates: [],
      selected: selected ?? "",
    };
    const isCurrent = () => this.isConnected && epoch === this.#settingSearchEpoch;
    const available = () => this.#searchDestinations().some((item) => item.setting === declaration);
    const module = DASHBOARD_MODULES.find((c) => c.searchDestinations?.includes(declaration));
    const ctx = this.#coreSettingDestinations.includes(declaration)
      ? this.#coreSearchContext
      : module && this.#moduleContexts.get(module.module);
    try {
      if (!ctx || !available()) {
        this.settingSearch = { ...this.settingSearch, status: "unavailable" };
        return;
      }
      const candidates = await declaration.resolve(ctx);
      if (!isCurrent()) return;
      if (!available()) {
        this.settingSearch = { ...this.settingSearch!, status: "unavailable" };
        return;
      }
      const candidate =
        selected === undefined
          ? candidates.length === 1
            ? candidates[0]
            : undefined
          : candidates.find((row) => row.id === selected);
      if (candidate) {
        if (!validSearchDestinationPath(declaration.screen, candidate.path)) {
          this.settingSearch = { ...this.settingSearch!, status: "unavailable" };
          return;
        }
        this.#closeSettingSearch();
        await this.updateComplete;
        await this.#navigateSearch(destination, candidate.path);
      } else
        this.settingSearch = {
          destination,
          candidates,
          selected: "",
          status:
            selected !== undefined ? "unavailable" : candidates.length === 0 ? "empty" : "choose",
        };
    } catch (error) {
      if (isCurrent()) this.settingSearch = { ...this.settingSearch!, status: "failed", error };
    }
  }

  #renderSettingSearch(): TemplateResult | typeof nothing {
    const state = this.settingSearch;
    if (!state) return nothing;
    return renderSettingSearch(state, {
      loading: this.#settingRead.render(),
      close: () => this.#closeSettingSearch(),
      select: (selected) => (this.settingSearch = { ...state, selected }),
      resolve: (selected) => this.#resolveSetting(state.destination, selected),
    });
  }

  #folded(): boolean {
    return !this.narrow && this.sidebarFolded;
  }

  async #searchFromStrip(): Promise<void> {
    this.#setFolded(false);
    await this.updateComplete;
    const search = this.renderRoot.querySelector<WtInput>("wt-input[data-test=nav-search]");
    await search?.updateComplete;
    search?.focus();
  }

  #openSectionFromStrip(group: NavGroup, pages: NavPage[]): void {
    if (pages.length === 1) {
      this.#openFromNav(pages[0]!);
      return;
    }
    if (this.stripPanel === group.id) {
      this.stripPanel = null;
      return;
    }
    this.stripPanel = group.id;
    void this.updateComplete.then(() => {
      if (this.stripPanel === group.id)
        this.#stripPanelParts()?.panel.querySelector<HTMLElement>(".nav-item")?.focus();
    });
  }

  #stripPanelParts(): { panel: HTMLElement; icon: HTMLElement } | null {
    const panel = this.renderRoot.querySelector<HTMLElement>("[data-test=strip-panel]");
    const icon = this.renderRoot.querySelector<HTMLElement>(`[aria-controls="${panel?.id}"]`);
    return panel && icon ? { panel, icon } : null;
  }

  readonly #onPointerDownOutsidePanel = (event: PointerEvent): void => {
    const parts = this.#stripPanelParts();
    const path = event.composedPath();
    if (parts && !path.includes(parts.panel) && !path.includes(parts.icon)) this.stripPanel = null;
  };

  /** Only focus moving to somewhere else closes it: a click on the panel's text moves it nowhere. */
  #onStripPanelFocusOut(event: FocusEvent): void {
    const parts = this.#stripPanelParts();
    const next = event.relatedTarget as Node | null;
    if (parts && next && !parts.panel.contains(next) && !parts.icon.contains(next))
      this.stripPanel = null;
  }

  #onStripPanelKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || belongsToComposition(event) || this.stripPanel === null) return;
    event.stopPropagation();
    const icon = this.#stripPanelParts()?.icon;
    this.stripPanel = null;
    icon?.focus();
  }

  readonly #placeStripPanel = (): void => {
    const parts = this.#stripPanelParts();
    if (parts === null) return;
    const { panel, icon } = parts;
    const area = this.renderRoot.querySelector<HTMLElement>(".layout")!.getBoundingClientRect();
    const anchor = icon.getBoundingClientRect();
    const strip = this.renderRoot.querySelector<HTMLElement>("aside.sidebar")!;
    const gap = parseFloat(getComputedStyle(strip).getPropertyValue("--wt-space-1"));
    const placement = popupPlacement(
      { top: anchor.top - area.top, bottom: anchor.bottom - area.top },
      panel.scrollHeight + panel.offsetHeight - panel.clientHeight,
      area.height,
      "right",
      {
        gap,
        blockMargin: 0,
        inline: {
          anchor: {
            left: anchor.left - area.left,
            right: strip.getBoundingClientRect().right - area.left,
          },
          width: panel.offsetWidth,
          viewportWidth: area.width,
        },
      },
    );
    panel.style.maxHeight = `${placement.maxHeight}px`;
    setPopupPosition(panel, placement);
  };

  #stripButton(
    test: string,
    label: string,
    icon: string,
    onClick: (event: MouseEvent) => void,
    current?: "page" | "true",
    controls?: { id: string; open: boolean },
  ): TemplateResult {
    const showCount = test === "team" && !controls?.open;
    return html`<button
      type="button"
      class="icon-button strip-button"
      data-test="strip-${test}"
      aria-label=${test === "bookings" && this.waitingBookings ? label + " " + this.waitingBookings : this.#approvals.label(showCount, label, label)}
      aria-current=${current ?? nothing}
      aria-expanded=${controls ? String(controls.open) : nothing}
      aria-controls=${controls?.open ? controls.id : nothing}
      @click=${onClick}
      @keydown=${controls ? (e: KeyboardEvent) => this.#onStripPanelKeydown(e) : nothing}
      @focusout=${controls?.open ? (e: FocusEvent) => this.#onStripPanelFocusOut(e) : nothing}
      @pointerenter=${trackIconTooltip}
      @pointerleave=${trackIconTooltip}
      @focus=${trackIconTooltip}
      @blur=${trackIconTooltip}
    >
      <wt-icon name=${icon}></wt-icon>
      ${this.#approvals.badge(showCount)}${this.#bookingBadge(test === "bookings")}
      <span class="icon-tooltip" aria-hidden="true">${label}</span>
    </button>`;
  }

  #stripPanel(id: string, label: string, pages: NavPage[]): TemplateResult {
    return html`<div
      class="strip-panel"
      id=${id}
      role="group"
      aria-labelledby="${id}-label"
      data-test="strip-panel"
      @keydown=${(e: KeyboardEvent) => this.#onStripPanelKeydown(e)}
      @focusout=${(e: FocusEvent) => this.#onStripPanelFocusOut(e)}
    >
      <div class="strip-panel-label" id="${id}-label">${label}</div>
      ${pages.map(
        (page) =>
          html`<button
            type="button"
            class="nav-item"
            aria-current=${this.#isCurrentNavPage(page) ? "page" : nothing}
            aria-label=${page.screen === "bookings" && this.waitingBookings ? page.label + " " + this.waitingBookings : this.#approvals.label(page.screen === "approvals", page.label)}
            data-test="strip-panel-${navPageKey(page)}"
            @click=${() => {
              const icon = this.#isCurrentNavPage(page) ? this.#stripPanelParts()?.icon : undefined;
              this.stripPanel = null;
              this.#openFromNav(page);
              icon?.focus();
            }}
          >
            ${page.label}${this.#approvals.badge(page.screen === "approvals")}${this.#bookingBadge(page.screen === "bookings")}
          </button>`,
      )}
    </div>`;
  }

  /** The folded sidebar: one icon per section with a page this person may open. The search does
   * not narrow it. A section's panel follows its icon, so Tab moves from the icon into it. */
  #strip(): TemplateResult {
    const sections = this.#permittedNav().filter(({ pages }) => pages.length > 0);
    return html`<nav class="strip" aria-label=${t("nav.sections")}>
      ${
        this.#searchHidden()
          ? nothing
          : this.#stripButton(
              "search",
              t("nav.search"),
              "search",
              () => void this.#searchFromStrip(),
            )
      }
      ${sections.map(({ group, pages }) => {
        if (group.headerKey === undefined && pages.every((page) => page.icon !== undefined)) {
          return pages.map((page) =>
            this.#stripButton(
              page.screen,
              page.label,
              page.icon!,
              () => this.#openFromNav(page),
              this.#isCurrentNavPage(page) ? "page" : undefined,
            ),
          );
        }
        const label = group.headerKey === undefined ? t("nav.overview") : t(group.headerKey);
        const id = `strip-panel-${group.id}`;
        const open = this.stripPanel === group.id;
        return html`${this.#stripButton(
          group.id,
          label,
          group.icon,
          () => this.#openSectionFromStrip(group, pages),
          pages.some((page) => this.#isCurrentNavPage(page)) ? "true" : undefined,
          pages.length > 1 ? { id, open } : undefined,
        )}${open ? this.#stripPanel(id, label, pages) : nothing}`;
      })}
    </nav>`;
  }

  #isCurrentNavPage(page: NavPage): boolean {
    return (
      this.screen === page.screen &&
      (page.screen !== "opening-hours" || this.calendarNavView === page.calendarView)
    );
  }

  #openFromNav(page: NavPage): void {
    this.#selectScreen(page.screen, undefined, page.calendarView);
  }

  #onNavSearchKeydown(e: KeyboardEvent): void {
    if (e.key !== "Enter" || belongsToComposition(e) || this.navSearch.trim() === "") return;
    const first = this.#shownNav().find((section) => section.pages?.length)?.pages?.[0];
    if (first) this.#openFromNav(first);
    else {
      const inner = destinationMatches(this.navSearch, this.#searchDestinations())[0];
      if (inner) void this.#openSearchDestination(inner);
    }
  }

  /** Items are plain `.nav-item` buttons, not `wt-button`: a long list reads as navigation, not a
   * stack of buttons. */
  #nav(): TemplateResult {
    const searching = this.navSearch.trim() !== "";
    const sections = this.#shownNav();
    const inner = searching ? destinationMatches(this.navSearch, this.#searchDestinations()) : [];
    const noMatch =
      searching && sections.every((section) => section.pages === undefined) && inner.length === 0;
    return html`
      <nav class="nav" aria-label=${t("nav.sections")}>
        ${
          this.#searchHidden()
            ? nothing
            : html`<wt-input
                type="search"
                name="nav-search"
                variant="outlined"
                clear-label=${t("search.clear")}
                autocomplete="off"
                data-test="nav-search"
                label=${t("nav.search")}
                hide-label
                placeholder=${t("nav.search")}
                .value=${live(this.navSearch)}
                @wt-change=${(e: CustomEvent<{ value: string }>) => (this.navSearch = e.detail.value)}
                @keydown=${(e: KeyboardEvent) => this.#onNavSearchKeydown(e)}
              ></wt-input>`
        }
        ${sections.map(({ group, current, pages }, index) => {
          if (pages === undefined) return nothing;
          // Search leaves the saved folds alone and shows matching groups open without toggles.
          const collapsed = !searching && this.collapsedGroups.has(group.id);
          const panelId = `nav-group-panel-${group.id}`;
          return html`
            ${
              group.headerKey === undefined
                ? nothing
                : searching
                  ? html`<div
                      class="nav-group"
                      ?data-current=${current}
                      data-test="nav-group-${group.id}"
                    >
                      <wt-icon class="group-icon" size="lg" name=${group.icon}></wt-icon>
                      <span class="nav-group-label">${t(group.headerKey)}</span>
                      <span class="chevron-space"></span>
                    </div>`
                  : html`<button
                      type="button"
                      class="nav-group"
                      aria-label=${this.#approvals.label(collapsed && group.id === "team", t(group.headerKey))}
                      aria-expanded=${!collapsed}
                      aria-controls=${panelId}
                      ?data-current=${current}
                      data-test="nav-group-${group.id}"
                      @click=${(e: MouseEvent) =>
                        this.#toggleGroup(group.id, e.currentTarget as HTMLElement)}
                    >
                      <wt-icon class="group-icon" size="lg" name=${group.icon}></wt-icon>
                      <span class="nav-group-label">${t(group.headerKey)}</span>
                      ${this.#approvals.badge(collapsed && group.id === "team")}
                      <wt-icon name="chevron-down" class="chevron"></wt-icon>
                    </button>`
            }
            <div
              id=${panelId}
              class=${classMap({
                "nav-group-pages": group.headerKey !== undefined,
                "nav-pinned": group.headerKey === undefined && pages.some((page) => page.icon),
              })}
              ?hidden=${collapsed}
            >
              ${repeat(
                pages,
                (page) => navPageKey(page),
                (page) =>
                  html`<button
                    type="button"
                    class="nav-item"
                    aria-current=${this.#isCurrentNavPage(page) ? "page" : nothing}
                    aria-label=${page.screen === "bookings" && this.waitingBookings ? page.label + " " + this.waitingBookings : this.#approvals.label(page.screen === "approvals", page.label)}
                    data-test="nav-${navPageKey(page)}"
                    @click=${() => this.#openFromNav(page)}
                  >
                    ${page.icon ? html`<wt-icon class="pinned-icon" size="lg" name=${page.icon}></wt-icon>` : nothing}
                    ${page.label}${this.#approvals.badge(page.screen === "approvals")}${this.#bookingBadge(page.screen === "bookings")}
                  </button>`,
              )}
            </div>
            ${group.id === "reports" && !searching && sections.slice(index + 1).some((section) => section.pages?.length) ? html`<div class="nav-divider"></div>` : nothing}
          `;
        })}
        ${repeat(
          inner,
          (destination) => destination.id,
          (destination) =>
            html`<button
              type="button"
              class="nav-destination"
              data-search-destination=${destination.id}
              @click=${() => void this.#openSearchDestination(destination)}
            >
              ${fill("nav.destination", { label: destination.label, page: destination.setting ? `${destination.pageLabel} / ${destination.location}` : destination.pageLabel })}
            </button>`,
        )}
        ${
          this.#searchHidden()
            ? nothing
            : html`<p
                class=${noMatch ? "empty-read-message" : "nav-search-empty"}
                role="status"
                data-test="nav-search-empty"
              >
                ${noMatch ? t("nav.no_matches") : nothing}
              </p>`
        }
      </nav>
    `;
  }

  readonly #beforeProfileClose = async (reason: LeaveReason): Promise<boolean> => {
    const profile = this.renderRoot.querySelector<ProfileScreen>("dashboard-profile-screen");
    return profile ? profile.requestLeave(reason) : true;
  };

  #renderProfileModal(): TemplateResult {
    return html`
      <wt-modal
        size="standard"
        class="account-settings"
        block-start="40"
        heading=${t("profile.title")}
        .open=${this.profileOpen}
        .beforeClose=${this.#beforeProfileClose}
        @wt-close=${(e: Event) => {
          // profile-screen's own nested edit modal sends the same composed, bubbling wt-close.
          if (e.target !== e.currentTarget) return;
          this.#closeProfile();
        }}
      >
        ${
          this.profileOpen
            ? html`<dashboard-profile-screen
                .externalActions=${true}
                @footer-change=${() => this.requestUpdate()}
                .api=${this.api}
                .venueCountry=${this.#venueCountry}
                .canAdminister=${this.#sessionPermissions.includes("person.admin")}
                .tillPin=${!this.#confinedToInvoices()}
                @admin-sign-in=${() => void this.#onLogout()}
                @profile-updated=${() => void this.#probeSession()}
                @profile-tab-change=${(
                  e: CustomEvent<{ tab: "details" | "security" | "edit"; ready: boolean }>,
                ) => {
                  const leavingEditor = this.profileTab === "edit";
                  this.profileTab = e.detail.tab;
                  this.profileReady = e.detail.ready;
                  if (leavingEditor && this.profileTab === "details") {
                    void this.updateComplete.then(() => {
                      this.renderRoot
                        .querySelector<HTMLElement>("[data-test=edit-profile-details]")
                        ?.focus();
                    });
                  }
                }}
              ></dashboard-profile-screen>`
            : nothing
        }
        ${
          this.profileTab === "edit"
            ? this.renderRoot
                .querySelector<ProfileScreen>("dashboard-profile-screen")
                ?.renderDetailsFooter()
            : html`
                <wt-form-actions slot="footer">
                  <wt-button
                    slot="cancel"
                    data-test="close-profile"
                    @click=${(event: Event) =>
                      void (event.currentTarget as HTMLElement)
                        .closest("wt-modal")
                        ?.requestClose("navigation")}
                    >${t("action.close")}</wt-button
                  >
                  ${
                    this.profileTab === "details"
                      ? html`<wt-button
                          data-test="edit-profile-details"
                          variant=${this.profileReady ? "primary" : "secondary"}
                          ?disabled=${!this.profileReady}
                          @click=${() =>
                            this.renderRoot
                              .querySelector<ProfileScreen>("dashboard-profile-screen")
                              ?.editDetails()}
                          >${t("action.edit")}</wt-button
                        >`
                      : nothing
                  }
                </wt-form-actions>
              `
        }
      </wt-modal>
    `;
  }

  #renderScreen(): TemplateResult {
    if (
      this.offParts.some((part) => (part === "orders" ? "ways-to-order" : part) === this.screen)
    ) {
      const page = this.#permittedNav()
        .flatMap(({ pages }) => pages)
        .find((p) => p.screen === this.screen);
      return html`<h1>${page?.label}</h1>
        <p>${t("mode.safe.off")}</p>`;
    }
    const mod = this.#activeScreens.get(this.screen);
    if (mod)
      return html`${keyed(this.#moduleAccountEpoch, mod.handle.render(!this.#sessionPermissions.includes(mod.screen.requiresPermission)))}`;
    switch (this.screen) {
      case "my-schedule":
        return html`<dashboard-my-schedule-screen
          .api=${this.api}
          .myPersonId=${this.myPersonId}
        ></dashboard-my-schedule-screen>`;
      case "my-hours":
        return html`<dashboard-my-hours-panel
          active
          .request=${this.request}
          .liveData=${this.api.liveData}
          .personId=${this.myPersonId}
        ></dashboard-my-hours-panel>`;
      case "sales":
        return html`${keyed(
          `${this.salesVisit}:${this.salesReportDay}`,
          html`<dashboard-sales-screen
            .api=${this.api}
            .reportDay=${this.salesReportDay}
            .canViewHours=${this.#canOpenScreen("hours")}
            .canConfigureTips=${this.#canOpenScreen("venue-settings") && this.#sessionPermissions.includes("venue.configure") && this.#sessionPermissions.includes("hardware.manage")}
            .permissionContinuation=${this.#permissionContinuation}
            .canInspectInvoices=${this.#canOpenScreen("invoices")}
            .canViewReport=${this.#sessionPermissions.includes("report.view")}
            .canExport=${this.#sessionPermissions.includes("report.export")}
            .canManagePrinters=${this.#sessionPermissions.includes("hardware.manage")}
            @admin-sign-in=${() => void this.#onLogout("printers")}
          ></dashboard-sales-screen>`,
        )}`;
      case "handover-intervals":
        return html`<dashboard-handover-intervals-screen
          .api=${this.api}
          .canExport=${this.#sessionPermissions.includes("report.export")}
        ></dashboard-handover-intervals-screen>`;
      case "vat-return":
        return html`<dashboard-vat-return-screen .api=${this.api}></dashboard-vat-return-screen>`;
      case "invoices":
        return html`<dashboard-tax-office-screen
          .api=${this.api}
          .startDownload=${this.startDownload}
          .refusalLine=${this.#monthNotice.watchLine}
          .monthFile=${this.#monthNotice.monthFile}
          .settledFile=${this.#monthNotice.settled}
          .canOpenBackups=${this.#canOpenScreen("backup")}
          @admin-sign-in=${() => void this.#onLogout("backup")}
          @wt-alert-go-to=${(event: CustomEvent<AlertDestination>) => {
            this.#monthNotice.dismissRefusal();
            this.#onAlertGoTo(event);
          }}
        ></dashboard-tax-office-screen>`;
      case "orders":
        return html`<dashboard-orders-screen
          .api=${this.api}
          .canExport=${this.#sessionPermissions.includes("report.export")}
          .permissionContinuation=${this.#permissionContinuation}
          .canInspectInvoices=${this.#canOpenScreen("invoices")}
        ></dashboard-orders-screen>`;
      case "find":
        return html`<dashboard-find-customer-screen
          .api=${this.api}
          .customerBookings=${customerBookingsFor(this.#moduleContexts, this.#sessionPermissions)}
          .canExport=${this.#sessionPermissions.includes("report.export")}
          .canExportPersonalData=${this.#sessionPermissions.includes("personal_data.export")}
          .permissionContinuation=${this.#permissionContinuation}
          .canInspectInvoices=${this.#canOpenScreen("invoices")}
          @admin-sign-in=${() => void this.#onLogout()}
        ></dashboard-find-customer-screen>`;
      case "access-roles":
        return html`<dashboard-access-roles-screen
          .address=${this.#accessRoleAddress}
          .api=${this.api}
          .viewerPermissions=${this.#sessionPermissions}
        ></dashboard-access-roles-screen>`;
      case "staff":
        return html`<dashboard-staff-screen
          .request=${this.request}
          .enabledModules=${this.#enabledModules}
          .address=${this.#staffAddress}
          .canReadPerson=${this.#sessionPermissions.includes("person.manage")}
          .venueCountry=${this.#venueCountry}
          .viewerPermissions=${this.#sessionPermissions}
          .viewerRoleIds=${this.#sessionRoleIds}
          .canChangeEmail=${this.#sessionPermissions.includes("person.email")}
          .canManageSchedule=${this.#sessionPermissions.includes("schedule.manage")}
          .api=${this.api}
          .canAdminister=${this.#sessionPermissions.includes("person.admin")}
          .canExportPersonalData=${this.#sessionPermissions.includes("personal_data.export")}
          .currentPersonId=${this.myPersonId}
          @admin-sign-in=${() => void this.#onLogout()}
        ></dashboard-staff-screen>`;
      case "extras":
      case "options":
        return html`${keyed(
          this.screen,
          html`<dashboard-modifiers-screen
            .canEditProducts=${this.#canOpenScreen("products")}
            .api=${this.api}
            .kind=${this.screen}
            .canReadCourses=${this.#sessionPermissions.includes("venue.view")}
          ></dashboard-modifiers-screen>`,
        )}`;
      case "menus":
        return html`<dashboard-menus-screen
          .api=${this.api}
          .menuPeriodUsage=${this.#menuPeriodUsage?.provider}
          .canEditProducts=${this.#permittedScreen("products") === "products"}
          .canOpenCloudServices=${this.#permittedScreen("cloud") === "cloud"}
          .canExport=${this.#sessionPermissions.includes("report.export")}
          .permissionContinuation=${this.#permissionContinuation}
          .reportLateSave=${this.#lateSaveReporter("menus.schedule_not_saved")}
        ></dashboard-menus-screen>`;
      case "set-menus":
        return html`<dashboard-set-menus-screen
          .api=${this.api}
          .permissionContinuation=${this.#permissionContinuation}
        ></dashboard-set-menus-screen>`;
      case "products":
        return html`<dashboard-products-screen
          .api=${this.api}
          .canExport=${this.#sessionPermissions.includes("report.export")}
        ></dashboard-products-screen>`;
      case "units":
        return html`<dashboard-units-screen
          .api=${this.api}
          .address=${this.#unitsAddress}
        ></dashboard-units-screen>`;
      case "courses":
        return html`<dashboard-courses-screen
          .api=${this.api}
          .address=${this.#coursesAddress}
          .readOnly=${!this.#sessionPermissions.includes("venue.configure")}
        ></dashboard-courses-screen>`;
      case "appearance":
        return html`<dashboard-appearance-screen
          .api=${this.api}
          .canEdit=${this.#sessionPermissions.includes("venue.configure")}
          .legalName=${this.venueName}
          .canOpen=${this.#canOpenScreen}
        ></dashboard-appearance-screen>`;
      case "translations":
        return html`<dashboard-content-languages-screen
          .api=${this.api}
          .canViewVenue=${this.#sessionPermissions.includes("venue.view")}
        ></dashboard-content-languages-screen>`;
      case "venue-settings":
        return html`<dashboard-venue-settings-screen
          .panels=${this.#settingsPanels()}
          @venue-identity-changed=${() => void this.#rereadVenueName()}
          @venue-identity-stale=${() => void this.#rereadVenueName()}
        ></dashboard-venue-settings-screen>`;
      case "approvals":
        return renderApprovals(
          this.api,
          this.request,
          this.#enabledModules,
          this.#sessionPermissions,
        );
      case "purchases":
        return html`<dashboard-purchases-screen .api=${this.api}></dashboard-purchases-screen>`;
      case "devices":
        return html`<dashboard-devices-screen
          .api=${this.api}
          .canManageReaders=${this.#sessionPermissions.includes("hardware.manage")}
          .canChangeProfiles=${this.#canChangeProfiles()}
        ></dashboard-devices-screen>`;
      case "printers":
        return html`<dashboard-printers-screen
          .api=${this.api}
          .canManage=${this.#sessionPermissions.includes("hardware.manage")}
          .canManageStationPrinters=${
            this.#sessionPermissions.includes("hardware.manage") &&
            this.#sessionPermissions.includes("venue.configure")
          }
          .canOpen=${this.#canOpenScreen}
          .canChangeProfiles=${this.#canChangeProfiles()}
        ></dashboard-printers-screen>`;
      case "floor-plan":
        return html`<dashboard-floor-plan-editor .api=${this.api}
          >${this.#notices("notices")}</dashboard-floor-plan-editor
        >`;
      case "device-profiles":
        return html`<dashboard-device-profiles-screen
          .api=${this.api}
          .canOpenReaders=${this.#canOpenScreen("payments")}
          .canManageDevices=${this.#sessionPermissions.includes("hardware.manage")}
          .openProfileDevices=${(id: string) => openProfileDevices(id, this.#permissionContinuation)}
        ></dashboard-device-profiles-screen>`;
      case "box-status":
        return html`<dashboard-box-status-screen
          .safeMode=${this.offParts.includes("cloud")}
          .onboardingIntent=${this.onboardingIntent}
          .api=${this.api}
          .canOpen=${this.#canOpenScreen}
          .canCheckClock=${this.#sessionPermissions.includes("node.manage")}
          .canRestart=${this.#sessionPermissions.includes("system.manage")}
          .canMakeRecoveryPack=${this.#sessionPermissions.includes("system.manage")}
          .canManageUpgrades=${this.#sessionPermissions.includes("system.manage")}
          @admin-sign-in=${() => void this.#onLogout("box-status")}
          @wt-alert-go-to=${this.#onAlertGoTo}
        ></dashboard-box-status-screen>`;
      case "diagnostics":
        return html`<dashboard-diagnostics-screen
          .api=${this.api}
          .canReviewDescriptions=${this.#sessionPermissions.includes("person.admin")}
        ></dashboard-diagnostics-screen>`;
      case "cloud":
        return html`<dashboard-cloud-services-screen
          .permissionContinuation=${this.#permissionContinuation}
          .api=${this.api}
          .canManageEmergency=${this.#sessionPermissions.includes("node.manage")}
          .canManageMenus=${this.#sessionPermissions.includes("menu.manage")}
          @admin-sign-in=${() => void this.#onLogout("cloud")}
        ></dashboard-cloud-services-screen>`;
      case "backup":
        return html`<dashboard-backup-screen
          .canManagePay=${this.#sessionPermissions.includes("staff_pay.manage")}
          .safeMode=${this.offParts.includes("cloud")}
          .behind=${this.alerts.find((a) => a.kind === "ongoing" && a.area === "backup" && a.code === "backup.stream_behind")}
          .canManageMenus=${this.#sessionPermissions.includes("menu.manage")}
          .api=${this.api}
          .canManage=${this.#sessionPermissions.includes("system.manage")}
          .canDownload=${this.#sessionPermissions.includes("node.manage")}
          .onboardingIntent=${this.onboardingIntent}
          @admin-sign-in=${() => void this.#onLogout()}
          @wt-alert-go-to=${this.#onAlertGoTo}
          @backup-problem-report=${(event: CustomEvent<HTMLElement>) =>
            this.renderRoot
              .querySelector<DashboardProblemReport>("dashboard-problem-report")
              ?.show(event.detail)}
        ></dashboard-backup-screen>`;
      case "servers":
        return html`<dashboard-servers-screen
          .api=${this.api}
          .canPromote=${this.#sessionPermissions.includes("node.manage")}
          .canOpenBackups=${this.#canOpenScreen("backup")}
          .onboardingIntent=${this.onboardingIntent}
          @handover-open=${(event: CustomEvent<{ url: string }>) => {
            this.#leaving = true;
            window.location.href = event.detail.url;
          }}
        ></dashboard-servers-screen>`;
      case "email":
        return html`<dashboard-email-screen
          .safeMode=${this.offParts.includes("cloud")}
          .api=${this.api}
          .canManage=${this.#sessionPermissions.includes("system.manage")}
          .canReadCaptured=${this.#sessionPermissions.includes("person.admin")}
          .canConfigureDailyReport=${this.#sessionPermissions.includes("report.view")}
          .intent=${this.onboardingIntent}
          @admin-sign-in=${() => void this.#onLogout("email")}
        ></dashboard-email-screen>`;
      case "demo-printer":
        return html`<dashboard-demo-printer-screen
          .api=${this.api}
        ></dashboard-demo-printer-screen>`;
      case "modules":
        return html`<dashboard-modules-screen
          .stoppedModules=${this.stoppedModules}
          @paused-module-changed=${() => void this.#probeSession()}
          .canManageModules=${this.#sessionPermissions.includes("person.admin")}
          .canManageProviders=${this.#sessionPermissions.includes("payments.providers.manage")}
          .api=${this.api}
          .request=${this.request}
        ></dashboard-modules-screen>`;
      case "check-card-payments":
        return html`${keyed(
          this.#sessionPermissions.includes("hardware.manage"),
          html`<dashboard-payments-screen
            .api=${this.api}
            .request=${this.request}
            .surface=${"checks"}
            .canViewReport=${this.#sessionPermissions.includes("report.view")}
            .canManageHardware=${this.#sessionPermissions.includes("hardware.manage")}
            .permissionContinuation=${this.#permissionContinuation}
          ></dashboard-payments-screen>`,
        )}`;
      case "payments":
        return html`<dashboard-payments-screen
          .surface=${"readers"}
          .onboardingIntent=${this.onboardingIntent}
          .api=${this.api}
          .request=${this.request}
          .simulatedCardPayments=${this.simulatedCardPayments}
          .canChangeProfiles=${this.#canChangeProfiles()}
        ></dashboard-payments-screen>`;
      case "alerts":
        return html`<dashboard-alerts-screen
          .api=${this.api}
          .canOpen=${this.#canOpenScreen}
          @wt-alert-go-to=${this.#onAlertGoTo}
        ></dashboard-alerts-screen>`;
      default:
        return html`<dashboard-overview-screen .api=${this.api}>
          ${
            this.onboardingIntent === "live" && this.#sessionPermissions.includes("system.manage")
              ? html` <dashboard-still-to-do
                  .api=${this.api}
                  .downloadPack=${() => this.#downloadPendingPack()}
                  .navigate=${(screen: "devices" | "payments" | "email" | "backup") =>
                    this.#selectScreen(screen, async () => {
                      if (screen !== "devices") return;
                      await this.updateComplete;
                      this.renderRoot.querySelector("dashboard-devices-screen")?.openAddDevice();
                    })}
                ></dashboard-still-to-do>`
              : nothing
          }
        </dashboard-overview-screen>`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-app": DashboardApp;
  }
}
