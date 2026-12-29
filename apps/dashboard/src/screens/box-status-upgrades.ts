import { html, nothing } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { BoxHealth, BoxUpgradeSettings } from "../api/servers-api.js";
import { boxStatusRecentTime } from "./box-status-rows.js";
import { fill, t } from "../i18n/t.js";

export function automaticUpgrades(
  health: BoxHealth | null | undefined,
  settings: BoxUpgradeSettings | null | undefined,
  show: (button: HTMLElement) => void,
  stale = false,
) {
  const title = t("box_status.upgrade_settings.title");
  const button = (label: string) =>
    html`<wt-button
      variant="secondary"
      data-test="automatic-upgrades"
      @click=${(event: Event) => show(event.currentTarget as HTMLElement)}
      >${label}</wt-button
    >`;
  if (!health) return html`<div class="box-upgrades">${button(title)}</div>`;
  const paired = health.spare != null || health.shutdown?.paired;
  const on =
    !paired && settings?.automatic && settings.start && settings.end
      ? fill("box_status.upgrades.on", { start: settings.start, end: settings.end })
      : null;
  const line = paired
    ? t("box_status.upgrades.spare")
    : settings === undefined
      ? nothing
      : settings === null
        ? t("box_status.upgrade_settings.read_failed")
        : (on ?? t("box_status.upgrades.off"));
  return html`<ul class="rows">
    <li data-test="row-automatic">
      ${on ? html`<span class="dot ok"><span class="state-words">${t("box_status.state.ok")}</span></span>` : nothing}
      <div class="name">${title}</div>
      <div class="words" role="status">
        ${line}${stale && settings && !paired ? html`<p class="detail">${t("box_status.upgrade_settings.read_failed")}</p>` : nothing}
      </div>
      ${paired || (health.shutdown && health.shutdown.phase !== "idle") ? nothing : html`<div class="actions">${button(t("box_status.upgrades.change"))}</div>`}
    </li>
  </ul>`;
}

export async function readHours(api: DashboardApi) {
  try {
    return await api.getBoxUpgradeSettings();
  } catch {
    return null;
  }
}

export function settingsDialog(
  api: DashboardApi,
  loaded: (hours: BoxUpgradeSettings) => void,
  paused: () => void,
) {
  return html`<dashboard-upgrade-settings-dialog
    .api=${api}
    @hours-loaded=${(event: CustomEvent<BoxUpgradeSettings>) => loaded(event.detail)}
    @upgrades-paused=${paused}
  ></dashboard-upgrade-settings-dialog>`;
}

export function upgradeRisk(offer: BoxHealth["upgradeBackup"]) {
  return offer
    ? html`<p>
          ${fill("box_status.upgrade.when", { version: offer.version, start: offer.start, end: offer.end })}
        </p>
        <p>
          ${offer.lastAt ? fill("box_status.upgrade.risk_time", { time: boxStatusRecentTime(offer.lastAt) }) : t("box_status.upgrade.risk")}
        </p>`
    : nothing;
}
