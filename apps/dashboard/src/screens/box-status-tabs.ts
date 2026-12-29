import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import { html, nothing, type TemplateResult } from "lit";
import { tabEdges } from "@waitron/ui/src/tab-marks.js";
import "@waitron/ui/src/components/wt-tabs.js";
import { t } from "../i18n/t.js";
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
};

export function selectedTab(view: string | null): BoxTab {
  return tabs.find((tab) => tab === view) ?? "selling";
}

function worst(rows: PartRow[]): PartState {
  if (rows.some((row) => row.state === "stopped")) return "stopped";
  return rows.some((row) => row.state === "attention") ? "attention" : "ok";
}

// Keep the same tab strip focused when the first reply replaces the placeholders.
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
      content,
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
export function boxPanel(
  tab: BoxTab,
  parts: PartRow[],
  {
    notice,
    row,
    network,
    power,
    automatic,
  }: {
    notice: PanelContent;
    row: (part: PartRow) => TemplateResult;
    network: PanelContent;
    power: PanelContent;
    automatic: PanelContent;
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
    ${
      tab === "box"
        ? html`${network}
            <p class="note" data-test="fillers">${t("box_status.fillers")}</p>
            ${power}`
        : nothing
    }
    ${tab === "upgrades" ? automatic : nothing}`;
}

export function recoveryControl(root: ShadowRoot | null) {
  if (!root?.activeElement || root.querySelector("wt-tabs")) return null;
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
  if (!tabs) return false;
  const control = previous ? root.querySelector<HTMLElement>(previous) : null;
  const name = target
    ? tabs.querySelector<HTMLElement>(
        `[slot="${tab}"] [data-test="row-${CSS.escape(target)}"] .name`,
      )
    : null;
  if (control || name)
    void tabs.updateComplete.then(() => {
      if (control) {
        (control.checkVisibility() ? control : root.querySelector("h1"))?.focus();
      } else if (name && !deepActiveElement()?.matches("input,textarea,[contenteditable]")) {
        name.focus({ preventScroll: true });
        name.scrollIntoView({ block: "nearest" });
      }
    });
  return true;
}
