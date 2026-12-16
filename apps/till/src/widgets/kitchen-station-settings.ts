import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import {
  stationColourDot,
  stationColourStyles,
} from "@waitron/venue-service/dashboard/station-colour-styles";
import { fill, t } from "../i18n/t.js";
import { helpBadge, kitchenHelpStyles } from "./help-badge.js";
import type {
  StationChoice,
  StationLayout,
  StationRole,
} from "../state/station-screen-settings.js";

export const stationColourDotStyles = [
  stationColourStyles,
  css`
    .station-dot {
      ${stationColourDot}
      flex: none;
    }
  `,
];

export const kitchenStationSettingsStyles = [
  stationColourDotStyles,
  kitchenHelpStyles,
  css`
    .station-settings-sheet {
      --wt-menu-sheet-panel-width: 470px;
    }
    .station-choice {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
      align-items: center;
      gap: var(--wt-space-2);
      padding: var(--wt-space-2) var(--wt-menu-row-padding-start);
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .station-choice wt-segmented-control::part(button) {
      overflow-wrap: normal;
    }
    .station-choice-name {
      display: flex;
      align-items: center;
      gap: var(--wt-space-2);
      font-size: calc(var(--wt-font-size-md) * 17 / 14);
      font-weight: var(--wt-font-weight-bold);
      overflow-wrap: anywhere;
    }
    .station-layout-label {
      font-weight: var(--wt-font-weight-bold);
    }
    .station-choice-caption {
      color: var(--wt-color-text-muted);
      font-size: calc(var(--wt-font-size-md) * 15 / 14);
    }
    @media (max-width: 350px) {
      .station-choice {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
];

export function stationChoiceSummary(choices: readonly StationChoice[]): string {
  const control = choices.filter(({ role }) => role === "control");
  const watch = choices.filter(({ role }) => role === "watch").length;
  const pieces = [
    control.length === 1
      ? control[0]!.station.name
      : control.length > 1
        ? fill(t("station.settings_controlled"), { count: String(control.length) }).replaceAll(
            " ",
            "\u00a0",
          )
        : "",
    watch > 0
      ? fill(t("station.settings_watched"), { count: String(watch) }).replaceAll(" ", "\u00a0")
      : "",
  ];
  return pieces.filter(Boolean).join(" · ");
}

export function watchedStationHeading(choices: readonly StationChoice[]): string {
  return choices
    .filter(({ role }) => role === "watch")
    .map(({ station }) => station.name)
    .join(" + ");
}

export function kitchenStationSettings(view: {
  anchor: HTMLElement;
  choices: readonly StationChoice[];
  canControl: boolean;
  layout: StationLayout;
  chooseLayout(layout: StationLayout): void;
  choose(id: string, role: StationRole): void;
  close(): void;
}) {
  const labels = t("station.settings_layout");
  const visible = view.choices.filter(({ role }) => role !== "off").length;
  return html`<wt-step-sheet
    class="station-settings-sheet"
    open
    focus-sheet
    align="end"
    .anchor=${view.anchor}
    .heading=${t("station.title")}
    .backLabel=${t("action.back")}
    @wt-step-sheet-back=${view.close}
    @wt-step-sheet-dismiss=${view.close}
  >
    <p class="station-choice-caption" data-sheet-message>${t("station.settings_caption")}</p>
    ${view.choices.map(({ station, role }) => {
      const options: StationRole[] = view.canControl ? ["control", "watch"] : ["watch"];
      if (visible > 1 || role === "off") options.push("off");
      return html`<div class="station-choice">
        <span class="station-choice-name">
          <span
            class="station-dot"
            aria-hidden="true"
            data-station-colour=${"colour" in station ? station.colour : ""}
          ></span>
          ${station.name}
        </span>
        <wt-segmented-control
          data-station-role=${station.id}
          fill
          hide-label
          .label=${station.name}
          .value=${role}
          .options=${options.map((value) => ({ value, label: t(`station.role_${value}`) }))}
          @wt-change=${(event: CustomEvent<{ value: StationRole }>) => view.choose(station.id, event.detail.value)}
        ></wt-segmented-control>
      </div>`;
    })}
    ${
      view.choices.filter(({ role }) => role === "control").length > 1
        ? html`<div class="station-choice">
            <span class="help-anchor station-layout-label"
              >${labels}${helpBadge("help.kitchen.merge", labels)}</span
            >
            <wt-segmented-control
              data-station-layout
              fill
              hide-label
              .label=${labels}
              .value=${view.layout}
              .options=${[
                { value: "merged", label: t("station.view_merged") },
                { value: "tabs", label: t("station.view_tabs") },
              ]}
              @wt-change=${(event: CustomEvent<{ value: StationLayout }>) => view.chooseLayout(event.detail.value)}
            ></wt-segmented-control>
          </div>`
        : nothing
    }
  </wt-step-sheet>`;
}
