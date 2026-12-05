import { html, type TemplateResult } from "lit";
import {
  currentThemeChoice,
  themeChoices,
  themeLabelsPerLocale,
  type ThemeChoice,
  type WtThemeLabels,
} from "@waitron/ui";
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

/** The Floor More sheet stays open on a Theme pick and ignores the checked one; others close. */
export function menuThemeChoices(
  onPick: (choice: ThemeChoice, from: Element) => void,
  inFloorSheet: boolean,
) {
  return themeChoices({
    active: currentThemeChoice(),
    labels: themeLabels(),
    shortDeviceLabel: t("theme.device_short"),
    onPick,
    layout: inFloorSheet ? "segmented" : "group",
    reselect: !inFloorSheet,
  });
}

/** The host must hold a `ThemeChoiceController` and a `LocaleChangeController`, or it draws stale. */
export function themeChooser(): TemplateResult {
  return html`<wt-theme-chooser
    data-test="theme-chooser"
    .active=${currentThemeChoice()}
    .labels=${themeLabels()}
  ></wt-theme-chooser>`;
}
