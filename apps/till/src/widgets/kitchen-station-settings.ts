import { css, html } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { stationColourStyles } from "@waitron/venue-service/dashboard/station-colour-styles";
import { fill, t } from "../i18n/t.js";
import type { StationChoice, StationRole } from "../state/station-screen-settings.js";

export const stationColourDotStyles = [
  stationColourStyles,
  css`
    .station-dot {
      display: inline-block;
      flex: none;
      inline-size: var(--wt-space-2);
      block-size: var(--wt-space-2);
      border-radius: 50%;
      background: var(--station-dot, var(--wt-color-text-muted));
    }
  `,
];

export const kitchenStationSettingsStyles = [
  stationColourDotStyles,
  css`
    .station-choice {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
      align-items: center;
      gap: var(--wt-space-2);
      padding: var(--wt-space-2);
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .station-choice-name {
      display: flex;
      align-items: center;
      gap: var(--wt-space-2);
      overflow-wrap: anywhere;
    }
    .station-choice-caption {
      margin: 0;
      padding: var(--wt-space-2);
      color: var(--wt-color-text-muted);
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
        ? fill(t("station.settings_controlled"), { count: String(control.length) })
        : "",
    watch > 0 ? fill(t("station.settings_watched"), { count: String(watch) }) : "",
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
  choose(id: string, role: StationRole): void;
  close(): void;
}) {
  const visible = view.choices.filter(({ role }) => role !== "off").length;
  return html`<wt-step-sheet
    open
    focus-sheet
    align="end"
    .anchor=${view.anchor}
    .heading=${t("station.title")}
    .backLabel=${t("action.back")}
    @wt-step-sheet-back=${view.close}
    @wt-step-sheet-dismiss=${view.close}
  >
    <p class="station-choice-caption">${t("station.settings_caption")}</p>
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
  </wt-step-sheet>`;
}
