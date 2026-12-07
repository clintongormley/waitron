import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { SETTING_WIDTHS, textGrid } from "@waitron/printing/src/layout.js";
import { fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  printerPaperFields,
  printerPickupRolesField,
  type ReceiptPrinterSettings,
} from "./printer-edit-form.js";

export const calibrationSteps = [
  "printers.calibration_layout",
  "printers.calibration_receipt",
  "printers.calibration_drawer",
] as const;

export const printerCalibrationStyles = css`
  .printer-calibration-modal::part(dialog) {
    height: fit-content;
  }
  .printer-calibration-modal::part(description) {
    color: var(--wt-color-text-muted);
    margin-block-end: var(--wt-space-5);
  }
  .calibration {
    display: grid;
    gap: var(--wt-space-4);
  }
  .calibration[hidden] {
    display: none;
  }
  .calibration .printer-edit-paper {
    max-width: none;
  }
  .calibration p,
  .calibration ol {
    margin: 0;
  }
  .calibration-measurement,
  .calibration-answer {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .calibration-measurement::part(section) {
    padding: 0;
  }
  .calibration-measurement::part(header) {
    grid-template-columns: auto minmax(0, 1fr);
    min-height: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .calibration-measurement::part(heading) {
    grid-column: 2;
    grid-row: 1;
  }
  .calibration-measurement::part(chevron) {
    grid-column: 1;
    transform: rotate(-90deg);
  }
  .calibration-measurement[open]::part(header) {
    border-block-end: 1px solid var(--wt-color-border);
  }
  .calibration-measurement[open]::part(chevron) {
    transform: none;
  }
  .calibration-measurement::part(body) {
    padding-block: var(--wt-space-3);
  }
  .calibration-measurement ol,
  .calibration-checks ol {
    padding-inline-start: var(--wt-space-5);
    list-style: decimal;
  }
  .calibration-measurement ol {
    display: grid;
    gap: var(--wt-space-3);
  }
  .calibration-measurement li > * {
    display: block;
    margin-block-start: var(--wt-space-2);
  }
  .calibration-measurement wt-button {
    width: max-content;
  }
  .calibration-measurement wt-combobox {
    max-width: calc(var(--wt-space-6) * 10);
  }
  .calibration-measurement .calibration-confirmation {
    margin-block: var(--wt-space-3);
    background: var(--wt-color-tab-ready-tint);
    padding: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
  }
  .calibration-print {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
  }
  .calibration fieldset {
    display: grid;
    gap: var(--wt-space-2);
    border: 0;
    padding: 0;
  }
  .calibration legend {
    font-weight: var(--wt-font-weight-bold);
    margin-block-end: var(--wt-space-2);
  }
  .calibration-answer {
    padding-inline: var(--wt-space-3);
  }
  .calibration-answer input {
    inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
    block-size: calc(var(--wt-space-4) + var(--wt-space-1));
    flex: none;
  }
  .calibration-answer:has(input:checked) {
    border-color: var(--wt-color-primary);
  }
  .calibration-panel,
  .calibration-checks {
    display: grid;
    gap: var(--wt-space-3);
  }
  .calibration-panel {
    padding: var(--wt-space-4);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-bg);
  }
  .calibration wt-segmented-control::part(choices) {
    width: max-content;
    min-width: min(calc(var(--wt-space-6) * 7.5), 100%);
  }
  .calibration wt-segmented-control:not([name="printer-drawer-result"])::part(choices) {
    width: min(calc(var(--wt-space-6) * 7.5), 100%);
  }
  .calibration wt-segmented-control::part(label) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .calibration wt-segmented-control::part(button) {
    min-block-size: max(44px, var(--wt-tap-min));
    font-size: var(--wt-font-size-md);
  }
  .calibration-checks {
    border-block-start: 1px solid var(--wt-color-track);
    padding-block-start: var(--wt-space-3);
  }
`;

type Settings = ReceiptPrinterSettings;
type ChangeSettings = (patch: Partial<Settings>) => void;

function paperStep(options: {
  id: string;
  settings: Settings;
  change: ChangeSettings;
  measurementOpen: boolean;
  toggleMeasurement: (open: boolean) => void;
  ruler: string;
  measure: (ruler: string) => void;
  printing: boolean;
  print: () => void;
}) {
  const {
    id,
    settings,
    change,
    measurementOpen,
    toggleMeasurement,
    ruler,
    measure,
    printing,
    print,
  } = options;
  const settingDots = textGrid(settings.paperWidth, settings.resolution).widthDots;
  const [before, after] = t("printers.measure_result").split("{measurement}");
  return html`
    ${printerPaperFields(settings, false, change, true)}
    <p class="hint">${t("printers.resolution_hint")}</p>
    <wt-disclosure
      class="calibration-measurement"
      data-test="calibration-measurement"
      heading=${t("printers.measure_paper")}
      .open=${measurementOpen}
      @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => toggleMeasurement(event.detail.open)}
    >
      <ol>
        <li>
          ${t("printers.measure_print_instruction")}
          <wt-button data-test=${`print-ruler-${id}`} ?loading=${printing} @click=${print}
            >${t("printers.ruler_print")}</wt-button
          >
        </li>
        <li>
          ${t("printers.measure_ruler_instruction")}
          <wt-combobox
            name="printer-ruler-number"
            label=${t("printers.ruler_last_number")}
            search="auto"
            placeholder=${t("printers.test_answer_choose")}
            .options=${[
              { value: "", label: t("printers.test_answer_choose") },
              ...SETTING_WIDTHS.map(({ widthDots }) => ({
                value: String(widthDots),
                label: String(widthDots),
              })),
            ]}
            .value=${ruler}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              measure(event.detail.value);
              const setting = SETTING_WIDTHS.find(
                ({ widthDots }) => String(widthDots) === event.detail.value,
              );
              if (setting) change({ paperWidth: setting.paperWidth });
            }}
          ></wt-combobox>
        </li>
        <li>
          ${t("printers.measure_qr_instruction")}
          <wt-combobox
            name="printer-qr-square"
            label=${t("printers.qr_square")}
            search="auto"
            .options=${[
              { value: "180dpi", label: t("printers.test_qr_45") },
              { value: "203dpi", label: t("printers.test_qr_40") },
            ]}
            .value=${settings.resolution}
            @wt-change=${(event: CustomEvent<{ value: Settings["resolution"] }>) =>
              change({ resolution: event.detail.value })}
          ></wt-combobox>
        </li>
      </ol>
      ${
        ruler === ""
          ? nothing
          : Number(ruler) === settingDots
            ? html`<p
                class="calibration-confirmation"
                role="status"
                data-test="calibration-results"
              >
                ${before}<strong>${fill("printers.measure_size", {
                  width: t(
                    settings.paperWidth === "58mm"
                      ? "printers.paper_width_58"
                      : "printers.paper_width_80",
                  ),
                  resolution: t(
                    settings.resolution === "180dpi"
                      ? "printers.resolution_180"
                      : "printers.resolution_203",
                  ),
                })}</strong>${after}
              </p>`
            : html`<p role="status" data-test="ruler-disagrees">
                ${fill("printers.ruler_disagrees", { ruler, setting: String(settingDots) })}
              </p>`
      }
    </wt-disclosure>
  `;
}

function sampleStep(options: {
  id: string;
  name: string;
  sent: boolean;
  printing: boolean;
  print: () => void;
  measureAgain: () => void;
}) {
  return html`
    <div class="calibration-print">
      <span>${t("printers.sample_hint")}</span>
      <wt-button
        data-test=${`print-sample-receipt-${options.id}`}
        ?loading=${options.printing}
        @click=${options.print}
        >${t("printers.sample_receipt")}</wt-button
      >
    </div>
    ${
      options.sent
        ? html` <p role="status" class="hint">
              ${fill("printers.sample_sent", { name: options.name })}
            </p>
            <fieldset>
              <legend>${t("printers.sample_question")}</legend>
              <label class="radio-answer calibration-answer">
                <input type="radio" name="calibration-sample" />
                ${t("printers.sample_yes")}
              </label>
              <label class="radio-answer calibration-answer">
                <input
                  type="radio"
                  data-test="calibration-sample-no"
                  name="calibration-sample"
                  @change=${options.measureAgain}
                />
                ${t("printers.sample_no")}
              </label>
            </fieldset>`
        : nothing
    }
  `;
}

function segments(
  name: string,
  label: StringKey,
  value: string,
  choices: readonly { value: string; label: string }[],
  change: (value: string) => void,
) {
  return html`<wt-segmented-control
    name=${name}
    label=${t(label)}
    equal-width
    .value=${value}
    .options=${choices}
    @wt-change=${(event: CustomEvent<{ value: string }>) => change(event.detail.value)}
  ></wt-segmented-control>`;
}

function useStep(options: {
  settings: Settings;
  change: ChangeSettings;
  testing: boolean;
  test: () => void;
  testSent: boolean;
  outcome: string;
  answer: (outcome: string) => void;
}) {
  const { settings, change, testing, test, testSent, outcome, answer } = options;
  const [beforeTest, afterTest] = t("printers.drawer_checks_intro").split("{testDrawer}");
  const yesNo = [
    { value: "yes", label: t("printers.yes") },
    { value: "no", label: t("printers.no") },
  ];
  return html`
    ${segments(
      "printer-portable",
      "printers.portable_question",
      settings.portable ? "yes" : "no",
      yesNo,
      (value) => change({ portable: value === "yes" }),
    )}
    ${
      settings.portable
        ? html`<div class="calibration-panel">
            ${printerPickupRolesField(settings.pickupRoles, false, (pickupRoles) => change({ pickupRoles }))}
          </div>`
        : segments(
            "printer-cash-drawer",
            "printers.drawer_question",
            settings.hasCashDrawer ? "yes" : "no",
            yesNo,
            (value) => change({ hasCashDrawer: value === "yes" }),
          )
    }
    ${
      settings.hasCashDrawer && !settings.portable
        ? html`<div class="calibration-panel">
            <div class="calibration-print">
              <span>${t("printers.drawer_test_hint")}</span>
              <wt-button data-test="test-printer-drawer" ?loading=${testing} @click=${test}
                >${t("printers.drawer_test")}</wt-button
              >
            </div>
            ${
              testSent
                ? segments(
                    "printer-drawer-result",
                    "printers.drawer_result",
                    outcome,
                    [
                      { value: "opened", label: t("printers.drawer_opened") },
                      { value: "closed", label: t("printers.drawer_closed") },
                    ],
                    answer,
                  )
                : nothing
            }
            ${
              outcome === "closed"
                ? html`<div class="calibration-checks">
                    <p>${beforeTest}<strong>${t("printers.drawer_test")}</strong>${afterTest}</p>
                    <ol>
                      <li>${t("printers.drawer_check_cable")}</li>
                      <li>${t("printers.drawer_check_lock")}</li>
                    </ol>
                    <p class="hint">${t("printers.drawer_check_save")}</p>
                  </div>`
                : nothing
            }
          </div>`
        : nothing
    }
  `;
}

export function printerCalibrationSteps(
  step: number,
  paper: Parameters<typeof paperStep>[0],
  sample: Parameters<typeof sampleStep>[0],
  use: Parameters<typeof useStep>[0],
): TemplateResult {
  return html`
    <div data-test="calibration-step-1" class="calibration" ?hidden=${step !== 1}>
      ${paperStep(paper)}
    </div>
    <div data-test="calibration-step-2" class="calibration" ?hidden=${step !== 2}>
      ${sampleStep(sample)}
    </div>
    <div data-test="calibration-step-3" class="calibration" ?hidden=${step !== 3}>
      ${useStep(use)}
    </div>
  `;
}
