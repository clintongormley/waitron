import { html, type TemplateResult } from "lit";
import { THEME_CHOICES, type ThemeChoice } from "./theme-choice.js";
import type { WtThemeLabels } from "./components/wt-theme-chooser.js";
import type { WtSegmentedControl } from "./components/wt-segmented-control.js";
import "./components/wt-menu-row.js";
import "./components/wt-segmented-control.js";

/**
 * Never changes the theme itself: `onPick` decides what a pick means, and the bar keeps `active`
 * checked until its owner draws it again. The arrow keys only move focus, so an owner that closes
 * its menu on a pick closes it once, on Enter, Space or a press. With `reselect`, a pick of the
 * checked choice reaches `onPick` too, so such a menu closes on it.
 */
export function themeChoices(options: {
  active: ThemeChoice;
  labels: WtThemeLabels;
  shortDeviceLabel: string;
  onPick: (choice: ThemeChoice, from: Element) => void;
  reselect?: boolean;
}): TemplateResult {
  const { active, labels, onPick, shortDeviceLabel, reselect = false } = options;
  return html`<wt-menu-row label=${labels.theme} divider data-test="theme-row">
    <wt-segmented-control
      class="theme-choices"
      data-test="theme-choices"
      name="theme"
      label=${labels.theme}
      hide-label
      manual-activation
      ?reselect=${reselect}
      .value=${active}
      .options=${THEME_CHOICES.map((value) =>
        value === "device"
          ? { value, label: shortDeviceLabel, accessibleLabel: labels.device }
          : { value, label: labels[value] },
      )}
      @wt-change=${(event: CustomEvent<{ value: ThemeChoice }>) => {
        event.stopPropagation();
        const bar = event.currentTarget as WtSegmentedControl;
        bar.value = active;
        onPick(event.detail.value, bar);
      }}
    ></wt-segmented-control>
  </wt-menu-row>`;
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
