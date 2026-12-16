import { html, type TemplateResult } from "lit";
import { THEME_CHOICES, type ThemeChoice } from "./theme-choice.js";
import "./components/wt-theme-chooser.js";
import type { WtThemeLabels } from "./components/wt-theme-chooser.js";
import type { WtSegmentedControl } from "./components/wt-segmented-control.js";
import "./components/wt-menu-row.js";
import "./components/wt-segmented-control.js";

/**
 * Never changes the theme itself: `onPick` decides what a pick means, and the bar keeps `active`
 * checked until its owner draws it again. The arrow keys only move focus, so an owner that closes
 * its menu on a pick closes it once, on Enter, Space or a press. With `reselect`, a pick of the
 * checked choice reaches `onPick` too, so such a menu closes on it.
 *
 * `buttons` puts the label above three icon buttons. `group` draws the label muted and small beside
 * the bar, as that chooser's `group` layout does, and needs the host to adopt `choiceGroupStyles`;
 * `segmented` is a `wt-menu-row` with its line under it.
 */
export function themeChoices(options: {
  active: ThemeChoice;
  labels: WtThemeLabels;
  shortDeviceLabel: string;
  onPick: (choice: ThemeChoice, from: Element) => void;
  layout: "group" | "segmented" | "buttons";
  reselect?: boolean;
}): TemplateResult {
  const { active, labels, layout, onPick, shortDeviceLabel, reselect = false } = options;
  const bar = html`<wt-segmented-control
    class="theme-choices"
    ?equal-width=${layout === "buttons"}
    data-test="theme-choices"
    name="theme"
    label=${labels.theme}
    hide-label
    manual-activation
    ?reselect=${reselect}
    .value=${active}
    .options=${THEME_CHOICES.map((value) => ({
      value,
      label: value === "device" ? shortDeviceLabel : labels[value],
      accessibleLabel: value === "device" ? labels.device : undefined,
      icon: layout === "buttons" ? `theme-${value === "device" ? "screen" : value}` : undefined,
    }))}
    @wt-change=${(event: CustomEvent<{ value: ThemeChoice }>) => {
      event.stopPropagation();
      const control = event.currentTarget as WtSegmentedControl;
      control.value = active;
      onPick(event.detail.value, control);
    }}
  ></wt-segmented-control>`;
  return layout === "segmented"
    ? html`<wt-menu-row label=${labels.theme} divider data-test="theme-row">${bar}</wt-menu-row>`
    : html`<div class="choice-group" ?data-buttons=${layout === "buttons"} data-test="theme-row">
        <span class="choice-group-label" aria-hidden="true">${labels.theme}</span>${bar}
      </div>`;
}

/** Lit compares `.labels` by identity, so a fresh object every render redraws the chooser. */
export function themeLabelsPerLocale(
  build: () => WtThemeLabels,
): (locale: string) => WtThemeLabels {
  let built: { locale: string; labels: WtThemeLabels } | undefined;
  return (locale) => {
    if (built?.locale !== locale) built = { locale, labels: build() };
    return built.labels;
  };
}
