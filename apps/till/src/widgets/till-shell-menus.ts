import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import {
  THEME_SELECTED_EVENT,
  reportVenueLogoFailure,
  reportVenueLogoLoaded,
  type ThemeChoice,
  type VenueLogoState,
  type WtRowActions,
} from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { type HelpKey, helpBadgeLabel, helpText } from "../i18n/help-strings.js";
import { canPressBuzz } from "../press-buzz.js";
import { pressBuzzOn, setPressBuzz } from "../press-buzz-choice.js";
import { reportAvailable } from "../problem-report.js";
import type { TillClockAction } from "../state/clocking.js";
import {
  floorHoursRows,
  floorMoreRow,
  floorMoreSheet,
  floorTransferRow,
  transferMoreBadge,
  transferMoreLabel,
} from "./floor-bar.js";
import { floorOperatorLine, floorShiftActions } from "./floor-clock-controls.js";
import { floorMoreLayers } from "./floor-menu-layers.js";
import { menuThemeChoices } from "./theme-chooser.js";
import { hoursApprovalMenuItem } from "./till-hours-approval-menu-item.js";
import { tillTestingMenu } from "./till-testing-menu.js";
import { waiterFloatMenu } from "./till-waiter-float-menu.js";
import type { ShellAffordance, TillShell } from "./till-shell.js";

export interface ShellMenus {
  shell: TillShell;
  emit(type: string, detail?: unknown): void;
  aboutOption(inFloorMenu?: boolean): TemplateResult;
  clockNow: number;
  logo: VenueLogoState;
}

/** The product WORDMARK: a fixed name, never translated UI copy. */
const BRAND = "Waitron";

function closeMenuOf(from: Element): void {
  from.closest<WtRowActions>("wt-row-actions")?.hide({ restoreFocus: true });
}

export function brandMark(state: VenueLogoState, legalName: string): TemplateResult {
  if (state.kind === "waiting") return html`<wt-venue-logo size="bar"></wt-venue-logo>`;
  if (state.kind === "none") return html`<span class="brand">${BRAND}</span>`;
  const { logo } = state;
  return html`<wt-venue-logo
    size="bar"
    light=${logo.light}
    dark=${logo.dark ?? nothing}
    alt=${legalName}
    @wt-logo-error=${() => reportVenueLogoFailure(logo)}
    @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
    ><span class="brand" slot="fallback">${BRAND}</span></wt-venue-logo
  >`;
}

export function counterLogo(
  state: VenueLogoState,
  legalName: string,
  counterLogoRoom: boolean,
): TemplateResult | typeof nothing {
  if (state.kind !== "logo") return nothing;
  const { logo } = state;
  return html`<wt-venue-logo
    class="counter-logo"
    size="bar"
    light=${logo.light}
    dark=${logo.dark ?? nothing}
    alt=${legalName}
    ?data-room=${counterLogoRoom}
    @wt-logo-error=${() => reportVenueLogoFailure(logo)}
    @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
  ></wt-venue-logo>`;
}

export function chooser(
  shell: TillShell,
  layout: "menu" | "group" | "segmented" = "menu",
): TemplateResult | typeof nothing {
  return shell.loadLocales !== undefined
    ? html`<wt-language-chooser
        layout=${layout}
        label=${t("shell.language")}
        active=${currentLocale()}
        .loadLocales=${shell.loadLocales}
        @wt-locale-selected=${layout === "menu" ? nothing : (event: Event) => closeMenuOf(event.currentTarget as Element)}
      ></wt-language-chooser>`
    : nothing;
}

export function helpSwitch(): TemplateResult {
  return html`<wt-help-switch
    data-test="help-switch"
    label=${helpText("help.label")}
  ></wt-help-switch>`;
}

/** A menu option with its help badge beside it; `help` is undefined for an option without one. */
function withHelp(
  option: TemplateResult,
  help: HelpKey | undefined,
  label: string,
): TemplateResult {
  return help === undefined
    ? option
    : html`<wt-menu-row help=${helpText(help)} help-label=${helpBadgeLabel(label)}
        >${option}</wt-menu-row
      >`;
}

function transferText(shell: TillShell): string {
  return shell.transferCount === undefined
    ? ""
    : t("department_transfer.open").replace("{count}", String(shell.transferCount));
}

export function transferStatus(shell: TillShell): TemplateResult {
  return html`<span class="visually-hidden" role="status" data-test="department-transfers-status"
    >${transferText(shell)}</span
  >`;
}

function transferButton(
  { shell, emit }: ShellMenus,
  menu: "handheld" | "till",
): TemplateResult | typeof nothing {
  if (!shell.transferAvailable) return nothing;
  const open = () => emit("open-transfers");
  const label = t("department_transfer.short");
  return withHelp(
    html`<wt-button icon="menu-open" data-open-transfers @click=${open}
      >${label}${
        menu === "till"
          ? html`<span class="transfer-menu-value">
              ${shell.transferCount ?? nothing}
              <wt-icon name="chevron-right" aria-hidden="true"></wt-icon>
            </span>`
          : nothing
      }</wt-button
    >`,
    "help.more.transfers",
    label,
  );
}

/** A handheld's More entries for the screens and settings. */
function menuItems(
  context: ShellMenus,
  inFloorMenu = false,
): Record<
  | "find-bill"
  | "expo"
  | "station"
  | "schedule"
  | "profile"
  | "zones"
  | "equipment"
  | "transfer-count"
  | "transfer-button",
  TemplateResult | typeof nothing
> {
  const { shell, emit } = context;
  const button = (
    cls: string | typeof nothing,
    type: string,
    label: string,
    help?: HelpKey,
  ): TemplateResult =>
    inFloorMenu
      ? floorMoreRow(label, () => emit(type), {
          className: cls === nothing ? undefined : cls,
          help,
          value: type === "open-profile" ? shell.floorProfileName : undefined,
        })
      : withHelp(
          html`<wt-button
            icon=${cls === "zones" || cls === "equipment" ? "menu-settings" : "menu-open"}
            class=${cls}
            @click=${() => emit(type)}
            >${label}</wt-button
          >`,
          help,
          label,
        );
  const affordance = (item: ShellAffordance, type: string, label: string, help?: HelpKey) =>
    shell.affordances.includes(item) ? button(item, type, label, help) : nothing;
  return {
    "find-bill": affordance("find-bill", "find-bill", t("find_bill.open")),
    expo: affordance("expo", "show-expo", t("expo.open"), "help.more.pass"),
    station: affordance("station", "show-station", t("station.open")),
    schedule: affordance("schedule", "show-schedule", t("schedule.open")),
    profile: shell.canSwitchProfile
      ? button("profile", "open-profile", t("profile.open"), "help.more.profile")
      : nothing,
    zones: button("zones", "open-device-zones", t("device_zones.title"), "help.more.zones"),
    equipment: button("equipment", "open-equipment", t("equipment.open"), "help.more.equipment"),
    "transfer-count":
      shell.transferCount !== undefined
        ? html`<span data-test="department-transfers">${transferText(shell)}</span>`
        : nothing,
    "transfer-button": inFloorMenu ? nothing : transferButton(context, "handheld"),
  };
}

/** The name and its menu on the bar. A handheld's Theme and Log out are in More instead, so
 * without the clock its menu would be empty and the name is drawn alone. */
export function operatorMenu(context: ShellMenus): TemplateResult {
  const { shell } = context;
  if (shell.formFactor !== "till" && !shell.clockAvailable) return operatorName(shell);
  return html`<wt-row-actions
    class="operator-menu"
    align="end"
    label=${`${shell.operatorName}${shell.clockAvailable ? `: ${clockLabel(shell)}` : ""}`}
  >
    <span slot="trigger">${operatorName(shell)}</span>
    ${operatorActions(context, shell.formFactor === "till")}
  </wt-row-actions>`;
}

function clockLabel(shell: TillShell): string {
  if (shell.clockState === null) return t("clock.unknown");
  return t(
    shell.clockState.state === "working"
      ? "clock.working"
      : shell.clockState.state === "on_break"
        ? "clock.on_break"
        : "clock.clocked_out",
  );
}

export function operatorName(shell: TillShell): TemplateResult {
  return html`<span class="operator"
    ><span class="operator-label">${shell.operatorName}</span>${
      shell.clockAvailable
        ? html` ${shell.clockState?.state === "out" ? nothing : html`<span class=${`clock-dot ${shell.clockState?.state ?? "unknown"}`} aria-hidden="true"></span>`}
            <span class="visually-hidden" data-clock-state>${clockLabel(shell)}</span>`
        : nothing
    }</span
  >`;
}

function operatorActions(context: ShellMenus, theme: boolean, inFloorMenu = false): TemplateResult {
  const { shell, emit } = context;
  const state = shell.clockState;
  const disabled = shell.clockBusy || state === null;
  const action = (kind: TillClockAction, label: string) => {
    const click = () => emit("clock-action", { action: kind });
    return inFloorMenu
      ? floorMoreRow(label, click, { clock: kind, disabled })
      : html`<wt-button
          icon=${inFloorMenu ? nothing : { in: "menu-clock-in", out: "menu-logout", "break-start": "menu-start-break", "break-end": "menu-end-break" }[kind]}
          data-clock-action=${kind}
          variant=${disabled || inFloorMenu ? "secondary" : "primary"}
          .disabled=${disabled}
          @click=${click}
          >${label}</wt-button
        >`;
  };
  const clockOut =
    shell.clockAvailable && state !== null && state.state !== "out"
      ? action("out", t("clock.out"))
      : nothing;
  return html`${inFloorMenu ? floorOperatorLine(shell.operatorName, shell.clockAvailable ? state : undefined, context.clockNow) : nothing}
  ${
    shell.clockAvailable
      ? html`
          ${shell.clockError ? html`<span class="clock-message" role="status">${shell.clockError}</span>` : nothing}
          ${
            state === null
              ? inFloorMenu
                ? floorMoreRow(t("clock.retry"), () => emit("retry-clock-read"), {
                    clock: "retry",
                    disabled: shell.clockBusy,
                  })
                : html`<wt-button
                    icon="menu-retry"
                    data-clock-retry
                    .disabled=${shell.clockBusy}
                    @click=${() => emit("retry-clock-read")}
                    >${t("clock.retry")}</wt-button
                  >`
              : state.state === "out"
                ? action("in", t("clock.in"))
                : inFloorMenu
                  ? floorShiftActions(state.state, disabled, (kind) =>
                      emit("clock-action", { action: kind }),
                    )
                  : html` ${state.state === "working" ? action("break-start", t("clock.break_start")) : action("break-end", t("clock.break_end"))}
                    ${clockOut}`
          }
          ${inFloorMenu ? nothing : operatorHours(context)}
        `
      : nothing
  }${theme ? themeChoices(context) : nothing}`;
}

function operatorHours(
  { shell, emit }: ShellMenus,
  inFloorMenu = false,
): TemplateResult | typeof nothing {
  if (!shell.clockAvailable) return nothing;
  if (inFloorMenu) return floorHoursRows(shell.hoursBusy, () => emit("my-hours"));
  return html`
    <wt-button
      icon="menu-hours"
      data-my-hours
      .disabled=${shell.hoursBusy}
      @click=${() => emit("my-hours")}
      >${t("hours.mine")}</wt-button
    >
  `;
}

/** The Floor More sheet stays open on a Theme pick and ignores the checked one; others close. */
function themeChoices({ shell, emit }: ShellMenus, inFloorMenu = false): TemplateResult {
  const onPick = (choice: ThemeChoice, from: Element) => {
    emit(THEME_SELECTED_EVENT, { choice });
    if (!inFloorMenu) closeMenuOf(from);
  };
  return html`${menuThemeChoices(onPick, inFloorMenu)}${pressBuzzSwitch(shell)}`;
}

function pressBuzzSwitch(shell: TillShell): TemplateResult | typeof nothing {
  if (!canPressBuzz()) return nothing;
  return html`<wt-switch
    class="press-buzz-switch"
    data-test="press-buzz-switch"
    name="pressBuzz"
    label=${t("press_buzz.label")}
    .checked=${live(pressBuzzOn())}
    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
      setPressBuzz(event.detail.checked);
      shell.requestUpdate();
    }}
  ></wt-switch>`;
}

/** A handheld's More, in the design's order: the name's group, the screens, Settings, About Waitron, Log out,
 * then Powered by while a venue logo is in use. */
export function menu(context: ShellMenus, nameInMore: boolean): TemplateResult {
  const { shell, emit, aboutOption } = context;
  const items = menuItems(context);
  const screens = [
    items.expo,
    items.station,
    items["find-bill"],
    items.schedule,
    hoursApprovalMenuItem(shell.hoursApprovalCount, () => emit("hours-approval")),
    items.profile,
    drawerItem(context, "close"),
    drawerItem(context, "cash"),
    items["transfer-count"],
    items["transfer-button"],
  ];
  return html`<wt-row-actions
    icon="hamburger"
    align="end"
    data-test="more-menu"
    .iconSize=${"lg"}
    label=${transferMoreLabel(shell.transferCount)}
  >
    ${transferMoreBadge(shell.transferCount)}
    ${
      nameInMore
        ? html`${operatorName(shell)}${operatorActions(context, false)}
            <hr class="menu-rule" />`
        : nothing
    }
    ${waiterFloatMenu(shell.waiterFloat)}
    ${
      screens.some((screen) => screen !== nothing)
        ? html`${screens}
            <hr class="menu-rule" />`
        : nothing
    }
    <div class="settings-group" role="group" aria-labelledby="settings-heading">
      <span id="settings-heading" class="settings-heading">${t("device_zones.settings")}</span>
      ${items.zones}${items.equipment}${chooser(shell, "group")}${themeChoices(context)}
    </div>
    <hr class="menu-rule" />
    ${reportOption(context)}${aboutOption()}
    <wt-button icon="menu-logout" class="logout" @click=${() => emit("logout")}
      >${t("shell.logout")}</wt-button
    >
    ${poweredBy(context.logo)}
  </wt-row-actions>`;
}

export function floorMenu(context: ShellMenus, helpInBar = false): TemplateResult {
  const { shell, emit, aboutOption } = context;
  const items = menuItems(context, true);
  return floorMoreSheet(
    shell.transferCount,
    shell.clockAvailable && shell.clockState?.state === "on_break",
    floorMoreLayers({
      operator: html`${operatorActions(context, false, true)}${waiterFloatMenu(shell.waiterFloat)}`,
      bills: [
        items["find-bill"],
        drawerItem(context, "cash", true),
        drawerItem(context, "close", true),
      ],
      transfer: (hasOtherActions) =>
        floorTransferRow(shell, () => emit("open-transfers"), hasOtherActions),
      time: [operatorHours(context, true), items.schedule],
      settings: html`${chooser(shell, "segmented")}${themeChoices(context, true)}${items.equipment}${items.profile}`,
      information: html`${reportOption(context, true)}${aboutOption(true)}`,
      help: helpInBar ? nothing : helpSwitch(),
      logout: floorMoreRow(t("shell.logout"), () => emit("logout"), {
        className: "logout",
      }),
      poweredBy: poweredBy(context.logo),
      approvals: shell.floorApprovalPending ? undefined : (shell.hoursApprovalCount ?? 0),
      incoming: shell.transferCount ?? 0,
      open: (action) => emit(action),
    }),
  );
}

function reportOption({ emit }: ShellMenus, inFloorMenu = false): TemplateResult | typeof nothing {
  if (!reportAvailable()) return nothing;
  const open = (event: Event) =>
    emit("open-problem-report", {
      opener: (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions")!,
    });
  const label = t("problem_report.title");
  return inFloorMenu
    ? floorMoreRow(label, open, { className: "report-problem", report: true })
    : html`<wt-button icon="menu-report" data-report-problem class="report-problem" @click=${open}
        >${label}</wt-button
      >`;
}

function poweredBy(state: VenueLogoState): TemplateResult | typeof nothing {
  return state.kind === "logo" && !state.failed
    ? html`<hr class="menu-rule" />
        <wt-powered-by class="powered-by" label=${t("login.powered_by")}></wt-powered-by>`
    : nothing;
}

function drawerItem({ shell, emit }: ShellMenus, action: "close" | "cash", inFloorMenu = false) {
  if (!shell.canCloseDrawer) return nothing;
  const open = (event: Event) =>
    emit(`open-drawer-${action}`, {
      opener: (event.currentTarget as HTMLElement).closest("wt-row-actions"),
    });
  const label = t(
    action === "cash"
      ? "drawer_entry.title"
      : inFloorMenu
        ? "floor.close_drawer"
        : "drawer_close.title",
  );
  return inFloorMenu
    ? floorMoreRow(label, open, { className: `drawer-${action}` })
    : html`<wt-button
        icon=${action === "close" ? "menu-drawer" : "menu-cash"}
        class=${`drawer-${action}`}
        @click=${open}
        >${label}</wt-button
      >`;
}

export function tillMenu(context: ShellMenus, nameInMore = false): TemplateResult {
  const { shell, emit, aboutOption } = context;
  const action = (cls: string, event: string, label: string, help?: HelpKey) =>
    withHelp(
      html`<wt-button
        icon=${cls === "logout" ? "menu-logout" : cls === "settings" ? "menu-settings" : "menu-open"}
        class=${cls}
        @click=${() => emit(event)}
        >${label}</wt-button
      >`,
      help,
      label,
    );
  return html`<wt-row-actions
    icon="hamburger"
    align="end"
    data-test="more-menu"
    data-till-menu
    stays-below
    .iconSize=${"lg"}
    label=${transferMoreLabel(shell.transferCount)}
  >
    ${transferMoreBadge(shell.transferCount)}
    ${
      nameInMore
        ? html`${operatorName(shell)}${operatorActions(context, true)}
            <hr class="menu-rule" />`
        : nothing
    }
    ${waiterFloatMenu(shell.waiterFloat)}${shell.affordances.includes("find-bill") ? action("find-bill", "find-bill", t("find_bill.open")) : nothing}
    ${transferButton(context, "till")}
    ${shell.affordances.includes("schedule") ? action("schedule", "show-schedule", t("schedule.open")) : nothing}
    ${hoursApprovalMenuItem(shell.hoursApprovalCount, () => emit("hours-approval"))}
    ${shell.canSwitchProfile ? action("profile", "open-profile", t("profile.open"), "help.more.profile") : nothing}
    ${drawerItem(context, "close")} ${drawerItem(context, "cash")} ${chooser(shell, "group")}
    ${action("settings", "open-settings", t("device_zones.settings"), "help.more.settings")}
    ${reportOption(context)}${aboutOption()} ${action("logout", "logout", t("shell.logout"))}
    ${
      shell.testingKitchen && shell.affordances.includes("station")
        ? tillTestingMenu(() => emit("show-station"))
        : nothing
    }
    ${poweredBy(context.logo)}
  </wt-row-actions>`;
}
