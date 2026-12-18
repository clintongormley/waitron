import { refusalBox } from "./refusal-box.js";
import { html, nothing, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import type { TillAboutButton } from "./about-button.js";
import { live } from "lit/directives/live.js";
import {
  THEME_SELECTED_EVENT,
  reportVenueLogoFailure,
  reportVenueLogoLoaded,
  type VenueLogoState,
  type WtRowActions,
} from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { helpText } from "../i18n/help-strings.js";
import type { TillApi } from "../api/client.js";
import type { TillShell } from "./till-shell.js";
import { canPressBuzz } from "../press-buzz.js";
import { pressBuzzOn, setPressBuzz } from "../press-buzz-choice.js";
import { reportAvailable } from "../problem-report.js";
import type { TillClockAction } from "../state/clocking.js";
import {
  floorWorkRows,
  floorHoursRows,
  floorMoreRow,
  floorMoreSheet,
  floorTransferRow,
} from "./floor-bar.js";
import { floorOperatorLine, floorShiftActions } from "./floor-clock-controls.js";
import { floorMoreLayers } from "./floor-menu-layers.js";
import { screenMenuIcon } from "./screen-menu-icon.js";
import { menuThemeChoices } from "./theme-chooser.js";
import { accountTimeRows } from "../screens/till-own-account-editor.js";
import { managerPinLayer } from "./till-manager-pin.js";

export interface ShellMenus {
  shell: TillShell;
  emit(type: string, detail?: unknown): void;
  aboutOption(): TemplateResult;
  logo: VenueLogoState;
  openPin(): void;
}

export function brandMark(state: VenueLogoState, legalName: string): TemplateResult {
  const word = "Waitron";
  if (state.kind === "waiting") return html`<wt-venue-logo size="bar"></wt-venue-logo>`;
  if (state.kind === "none") return html`<span class="brand">${word}</span>`;
  const { logo } = state;
  return html`<wt-venue-logo
    size="bar"
    light=${logo.light}
    dark=${logo.dark ?? nothing}
    alt=${legalName}
    @wt-logo-error=${() => reportVenueLogoFailure(logo)}
    @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
    ><span class="brand" slot="fallback">${word}</span></wt-venue-logo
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

export function chooser(shell: TillShell): TemplateResult | typeof nothing {
  return shell.loadLocales !== undefined
    ? html`<wt-language-chooser
        label=${t("shell.language")}
        active=${currentLocale()}
        .loadLocales=${shell.loadLocales}
      ></wt-language-chooser>`
    : nothing;
}

export function helpSwitch(): TemplateResult {
  return html`<wt-help-switch
    data-test="help-switch"
    label=${helpText("help.label")}
  ></wt-help-switch>`;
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

function operatorActions({ shell, emit }: ShellMenus): TemplateResult {
  const state = shell.clockState;
  if (state === null && !shell.clockError) return html``;
  const clockAction = (action: TillClockAction) => emit("clock-action", { action });
  return html` ${
    shell.clockAvailable
      ? html`${
          shell.clockError && !shell.clockMessageClosed
            ? html`<div class="clock-message" data-keep-open>
                ${refusalBox(
                  {
                    said: shell.clockError,
                    close: () => {
                      shell.clockMessageClosed = true;
                    },
                  },
                  {
                    resting: () =>
                      shell.renderRoot.querySelector<HTMLElement>(
                        "[data-clock-retry], [data-clock-action]",
                      ) ?? shell,
                  },
                )}
              </div>`
            : nothing
        }
        ${
          state === null
            ? floorMoreRow(t("clock.retry"), () => emit("retry-clock-read"), {
                retry: true,
                disabled: shell.clockBusy,
              })
            : floorShiftActions(state.state, shell.clockBusy, clockAction)
        }`
      : nothing
  }`;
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

export function floorMenu(
  context: ShellMenus,
  floor?: HTMLElementTagNameMap["till-floor-screen"] | null,
): TemplateResult {
  const { shell, emit, aboutOption } = context;
  const findBill = shell.affordances.includes("find-bill")
    ? floorMoreRow(t("find_bill.open"), () => emit("find-bill"), { className: "find-bill" })
    : nothing;
  const schedule = shell.affordances.includes("schedule")
    ? floorMoreRow(t("schedule.open"), () => emit("show-schedule"), { className: "schedule" })
    : nothing;
  const profile = shell.canSwitchProfile
    ? floorMoreRow(t("profile.open"), () => emit("open-profile"), {
        className: "profile",
        help: "help.more.profile",
        value: shell.floorProfileName,
      })
    : nothing;
  const zones = floorMoreRow(t("floor.choose_device_zones"), () => emit("open-device-zones"), {
    className: "choose-zones",
    disabled: shell.starting || shell.openingZones,
  });
  const equipment = floorMoreRow(t("equipment.open"), () => emit("open-equipment"), {
    className: "equipment",
    help: "help.more.equipment",
  });
  const theme = menuThemeChoices((choice) => emit(THEME_SELECTED_EVENT, { choice }));
  const operator = floorOperatorLine(
    shell.operatorName,
    shell.modeLabel,
    shell.clockAvailable ? clockLabel(shell) : "",
  );
  const hours = shell.clockAvailable
    ? floorHoursRows(shell.hoursBusy, shell.checkTimesCount, () => emit("my-hours"))
    : nothing;
  const rows = accountTimeRows(hours, schedule);
  const actions = floor?.moreActions();
  return floorMoreSheet(
    shell.transferCount,
    shell.clockAvailable && shell.clockState?.state === "on_break",
    floorMoreLayers({
      layout: actions?.layout,
      work:
        floor === undefined
          ? nothing
          : floorWorkRows(
              shell.floorKitchenRows,
              (stationId) =>
                emit(stationId === undefined ? "show-expo" : "show-station", {
                  stationId,
                  fromFloorMore: true,
                }),
              actions?.collection,
            ),
      managerPin: shell.managerPin && managerPinLayer(shell.managerPin, shell.chooseManagerPin),
      account: shell.operatorName
        ? {
            key: "you",
            label: t("floor.menu_you"),
            description: t("hours.mine"),
            face: operator,
            count: shell.clockAvailable ? shell.checkTimesCount : 0,
            rows: shell.ownAccount
              ? html`<till-signed-in-account
                  .account=${shell.ownAccount}
                  .displayName=${shell.operatorName}
                  .rows=${rows}
                  .openPin=${context.openPin}
                ></till-signed-in-account>`
              : rows,
          }
        : undefined,
      operator: html`${shell.operatorName ? nothing : operator.content}${operatorActions(context)}${shell.floatReader.card()}`,
      findBill,
      cash: shell.canCloseDrawer
        ? html`${drawerItem(context, "cash")}${drawerItem(context, "close")}${shell.floatReader.take()}`
        : nothing,
      transfer: floorTransferRow(shell, () => emit("open-transfers")),
      settings: html`${theme}${pressBuzzSwitch(shell)}${equipment}${profile}${floor === undefined ? nothing : zones}`,
      information: html`${reportOption(context)}${aboutOption()}`,
      dashboardHref: shell.dashboardHref,
      help: helpSwitch(),
      logout: floorMoreRow(t("shell.logout"), () => emit("logout"), {
        className: "logout",
      }),
      poweredBy: poweredBy(context.logo),
      approvals: shell.floorApprovalPending ? undefined : (shell.hoursApprovalCount ?? 0),
      incoming: shell.transferCount ?? 0,
      open: (action) => emit(action),
    }),
    shell.floatReader.toggle,
  );
}

export function signInMenu(host: HTMLElement, api: TillApi, switchDevice?: () => void) {
  const about = createRef<TillAboutButton>();
  const emit = (type: string, detail?: unknown) => {
    host.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  };
  return html`<wt-row-actions
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        const menu = event.currentTarget as WtRowActions;
        if (event.detail.open) menu.querySelector("wt-language-chooser")!.layout = "segmented";
      }}
      bottom-sheet
      focus-sheet
      label=${t("shell.more")}
    >
      ${screenMenuIcon}
      <wt-language-chooser
        label=${t("shell.language")}
        active=${currentLocale()}
        .loadLocales=${() => api.getLocales().then((r) => r.locales)}
      ></wt-language-chooser>
      ${menuThemeChoices((choice) => emit(THEME_SELECTED_EVENT, { choice }))}
      ${reportOption({ emit })}
      ${floorMoreRow(t("about.title"), () => about.value!.open(), { className: "about" })}
      ${
        switchDevice
          ? html`<wt-menu-row
              action
              chevron
              data-switch-device
              label=${t("device.switch")}
              @click=${switchDevice}
            ></wt-menu-row>`
          : nothing
      } </wt-row-actions
    ><till-about-button external-trigger ${ref(about)}></till-about-button>`;
}

function reportOption({ emit }: Pick<ShellMenus, "emit">): TemplateResult | typeof nothing {
  if (!reportAvailable()) return nothing;
  const open = (event: Event) =>
    emit("open-problem-report", {
      opener: (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions")!,
    });
  const label = t("problem_report.title");
  return floorMoreRow(label, open, { className: "report-problem", report: true });
}

function poweredBy(state: VenueLogoState): TemplateResult | typeof nothing {
  return state.kind === "logo" && !state.failed
    ? html`<hr class="menu-rule" />
        <wt-powered-by class="powered-by" label=${t("login.powered_by")}></wt-powered-by>`
    : nothing;
}

function drawerItem({ emit }: ShellMenus, action: "close" | "cash") {
  const open = (event: Event) =>
    emit(`open-drawer-${action}`, {
      opener: (event.currentTarget as HTMLElement).closest("wt-row-actions"),
    });
  const label = t(action === "cash" ? "drawer_entry.title" : "floor.close_drawer");
  return floorMoreRow(label, open, { className: `drawer-${action}` });
}
