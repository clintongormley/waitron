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

export function boxStatusTabs(
  value: BoxTab,
  rows: PartRow[],
  selling: "stopped" | "hidden" | undefined,
  network: PartState | undefined,
  kept: boolean,
  select: (tab: BoxTab) => void,
  panel: (tab: BoxTab, rows: PartRow[]) => TemplateResult,
) {
  const parts = tabs.map((key) => {
    const content = rows.filter((row) => group[row.id] === key);
    const level = worst(content);
    const state =
      key === "selling" && selling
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
    ${parts.map((part) => part.dot)}${tabEdges()}
    ${parts.map(({ item, content }) => html`<div slot=${item.key}>${panel(item.key, content)}</div>`)}
  </wt-tabs>`;
}

export function focusBoxRow(
  root: ShadowRoot,
  tab: BoxTab,
  target: string | null,
  guideFocused: boolean,
) {
  const tabs = root.querySelector("wt-tabs");
  if (tabs && guideFocused && !root.activeElement) {
    void tabs.updateComplete.then(() => root.querySelector<HTMLElement>(".box-network a")?.focus());
  }
  if (tabs && target) {
    const row = target;

    const name = tabs.querySelector<HTMLElement>(
      `[slot="${tab}"] [data-test="row-${CSS.escape(row)}"] .name`,
    );
    if (name)
      void tabs.updateComplete.then(() => {
        name.focus({ preventScroll: true });
        name.scrollIntoView({ block: "nearest" });
      });
  }
  return !!tabs;
}
