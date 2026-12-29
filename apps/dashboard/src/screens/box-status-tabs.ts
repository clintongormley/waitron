import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import { html, nothing, type TemplateResult } from "lit";
import { tabEdges } from "@waitron/ui/src/tab-marks.js";
import "@waitron/ui/src/components/wt-tabs.js";
import { formatBytes } from "@waitron/dashboard-kit";
import { wholeTimes } from "../widgets/alert-format.js";
import { boxStatusRecentTime } from "./box-status-rows.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BoxHealth } from "../api/servers-api.js";
import type { PartRow, PartId, PartState } from "./box-status-rows.js";

const tabs = ["selling", "box", "upgrades"] as const;
export type BoxTab = (typeof tabs)[number];

const group: Record<PartId, BoxTab> = {
  sales: "selling",
  tax: "selling",
  printers: "selling",
  readers: "selling",
  bucket: "box",
  spare: "box",
  clock: "box",
  disk: "box",
  upgrade: "upgrades",
  system: "upgrades",
};

export function selectedTab(view: string | null): BoxTab {
  return tabs.find((tab) => tab === view) ?? "selling";
}

function worst(rows: PartRow[]): PartState {
  if (rows.some((row) => row.state === "stopped")) return "stopped";
  return rows.some((row) => row.state === "attention") ? "attention" : "ok";
}

export function healthSummary(at: string, freedBytes: number | null) {
  return html`
    <p class="legend" data-test="legend">
      ${wholeTimes(fill("box_status.updated", { time: boxStatusRecentTime(at) }))}
    </p>
    ${
      freedBytes === null
        ? nothing
        : html`<p role="status">
            ${fill("box_status.freed", { size: formatBytes(freedBytes, currentLocale()) })}
          </p>`
    }
  `;
}

export function healthPage(header: TemplateResult | typeof nothing, strip: TemplateResult) {
  return html`<div class="health">${header}${strip}</div>`;
}

export function loadingTabs(
  value: BoxTab,
  select: (tab: BoxTab) => void,
  loading: TemplateResult | typeof nothing,
) {
  return healthPage(
    nothing,
    boxStatusTabs(value, null, undefined, undefined, false, select, (tab) =>
      tab === value ? html`${loading}` : html``,
    ),
  );
}

export function boxStatusTabs(
  value: BoxTab,
  rows: PartRow[] | null,
  selling: "stopped" | "hidden" | undefined,
  network: PartState | undefined,
  kept: boolean,
  select: (tab: BoxTab) => void,
  /** Without Box system, which the panel draws after Automatic upgrades. */
  panel: (tab: BoxTab, rows: PartRow[]) => TemplateResult,
) {
  const parts = tabs.map((key) => {
    const content = (rows ?? []).filter((row) => group[row.id] === key);
    const level = worst(content);
    const state = !rows
      ? "hidden"
      : key === "selling" && selling
        ? selling
        : key === "box" && level === "ok" && network
          ? network
          : level;
    const label = t(`box_status.tab.${key}`);
    const accessibleLabel =
      state === "hidden" || state === "ok" ? label : `${label}, ${t(`box_status.state.${state}`)}`;
    const mark =
      state === "stopped" ? "age-forgotten" : state === "attention" ? "age-overdue" : "ok";
    return {
      item: { key, label, accessibleLabel, leading: true },
      dot: html`<span class="tab-dot-slot" slot=${"leading-" + key}
        >${state === "hidden" ? nothing : html`<span class=${"station-dot " + mark}></span>`}</span
      >`,
      content: content.filter(({ id }) => id !== "system"),
    };
  });
  return html`<wt-tabs
    class="station-tabs"
    ?data-kept=${kept}
    .label=${t("box_status.tabs")}
    .items=${parts.map((part) => part.item)}
    .value=${value}
    @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
      if (event.target === event.currentTarget) select(selectedTab(event.detail.value));
    }}
  >
    ${parts.map((part) => part.dot)}${rows ? tabEdges() : nothing}
    ${parts.map(({ item, content }) => html`<div slot=${item.key}>${panel(item.key, content)}</div>`)}
  </wt-tabs>`;
}

type PanelContent = TemplateResult | typeof nothing;
export function localChecks(
  header: TemplateResult,
  role: Exclude<BoxHealth["role"], "main">,
  rows: PartRow[],
  notice: PanelContent,
  render: (row: PartRow) => TemplateResult,
  network: PanelContent,
  restart: PanelContent,
) {
  const title = role === "removed" ? t("servers.standing.removed") : t(`box_status.role.${role}`);
  return healthPage(
    html`${header}
      <p class="box-role" data-test="box-role">${title}</p>`,
    html`${keptRead(
        notice,
        html`<ul class="rows">
          ${rows.filter(({ id }) => id === "clock" || id === "disk").map(render)}
        </ul>`,
      )}
      ${network}
      <div class="power">${restart}</div>`,
  );
}

export function boxPanel(
  tab: BoxTab,
  parts: PartRow[],
  {
    notice,
    row,
    network,
    power,
    automatic,
    system,
  }: {
    notice: PanelContent;
    row: (part: PartRow) => TemplateResult;
    network: PanelContent;
    power: PanelContent;
    automatic: PanelContent;
    system: PanelContent;
  },
) {
  return html`<div class="kept-rows" data-test=${notice !== nothing ? "load-error" : nothing}>
      ${
        parts.length
          ? keptRead(
              notice,
              html`<ul class="rows">
                ${parts.map(row)}
              </ul>`,
            )
          : notice
      }
    </div>
    ${tab === "box" ? html`${network} ${power}` : nothing}
    ${tab === "upgrades" ? html`${automatic} ${system}` : nothing}`;
}

export function recoveryControl(root: ShadowRoot | null) {
  if (!root?.activeElement || root.querySelector(".health")) return null;
  return (
    [
      "[data-test=box-restart]",
      "[data-test=wifi-scan]",
      "[data-test=wifi-forget]",
      "[data-test=automatic-upgrades]",
    ].find((selector) => root.activeElement?.matches(selector)) ?? null
  );
}

export function focusBoxRow(
  root: ShadowRoot,
  tab: BoxTab,
  target: string | null,
  previous: string | null,
) {
  const tabs = root.querySelector("wt-tabs");
  if (!tabs && !root.querySelector(".health")) return false;
  const control = previous ? root.querySelector<HTMLElement>(previous) : null;
  const name = target
    ? root.querySelector<HTMLElement>(
        `${tabs ? `[slot="${tab}"] ` : ""}[data-test="row-${CSS.escape(target)}"] .name`,
      )
    : null;
  if (control || name)
    void Promise.resolve(tabs?.updateComplete).then(() => {
      if (control) {
        (control.checkVisibility() ? control : root.querySelector("h1"))?.focus();
      } else if (name && !deepActiveElement()?.matches("input,textarea,[contenteditable]")) {
        name.focus({ preventScroll: true });
        name.scrollIntoView({ block: "nearest" });
      }
    });
  return true;
}

export function otherAlerts(other: number, go: (event: MouseEvent) => void) {
  return html`<p class="other" data-test="other">
    ${
      other === 1
        ? t("box_status.other_alerts_one")
        : fill("box_status.other_alerts", { count: String(other) })
    }
    <wt-button size="sm" variant="secondary" data-test="see-all" @click=${go}
      >${t("alerts.see_all")}</wt-button
    >
  </p>`;
}
