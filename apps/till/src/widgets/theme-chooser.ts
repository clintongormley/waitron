import { html, type TemplateResult } from "lit";
import {
  currentThemeChoice,
  THEME_CHOICES,
  themeChoices,
  themeLabelsPerLocale,
  type ThemeChoice,
  type WtThemeLabels,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-theme-chooser.js";
import { currentLocale, t } from "../i18n/t.js";

const labelsFor = themeLabelsPerLocale(() => ({
  theme: t("theme.label"),
  light: t("theme.light"),
  dark: t("theme.dark"),
  device: t("theme.device"),
}));

export function themeLabels(): WtThemeLabels {
  return labelsFor(currentLocale());
}

export function menuThemeChoices(onPick: (choice: ThemeChoice) => void, joined: boolean) {
  const active = currentThemeChoice();
  const labels = themeLabels();
  const shortDeviceLabel = t("theme.device_short");
  if (!joined) return themeChoices({ active, labels, shortDeviceLabel, onPick });
  return html`<wt-menu-row label=${labels.theme} divider>
    <wt-segmented-control
      name="theme"
      label=${labels.theme}
      hide-label
      .value=${active}
      .options=${THEME_CHOICES.map((value) => ({ value, label: value === "device" ? shortDeviceLabel : labels[value] }))}
      @wt-change=${(event: CustomEvent<{ value: ThemeChoice }>) => {
        event.stopPropagation();
        onPick(event.detail.value);
      }}
    ></wt-segmented-control>
  </wt-menu-row>`;
}

/** The host must hold a `ThemeChoiceController` and a `LocaleChangeController`, or it draws stale. */
export function themeChooser(): TemplateResult {
  return html`<wt-theme-chooser
    data-test="theme-chooser"
    .active=${currentThemeChoice()}
    .labels=${themeLabels()}
  ></wt-theme-chooser>`;
}
