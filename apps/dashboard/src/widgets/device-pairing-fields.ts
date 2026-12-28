import { type TemplateResult, css, html, nothing } from "lit";
import { EMPTY_REQUIRED, requiredMarker } from "@waitron/ui-core/field-styles";
import "@waitron/ui/src/components/wt-icon.js";
import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { pairedHeadingStyles, pairedHeadingTick } from "@waitron/ui/src/paired-heading.js";
import { conjunctionList } from "@waitron/shared/src/list.js";
import type { DeviceProfile, FormFactor, RoleEquipment } from "../api/devices-api.js";
import { isSharedDisplay } from "../device-profile-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { leftToBrowser } from "../navigation.js";
import { renderGroupError } from "./device-profile-switch-group.js";
import { radioChoiceStyles, renderRadioChoices } from "./radio-choice-row.js";

/** The window a person taps a pairing number in, its numbers and their loading shapes. The window
 * behind it takes `pairing-underlay` while it is open. */
export const pairNumberStyles = css`
  .pairing-dialog::part(dialog) {
    height: fit-content;
  }
  .pairing-underlay::part(dialog) {
    opacity: 0;
    --wt-dialog-scrim: transparent;
  }
  .choices {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-4);
  }
  .choices > * {
    flex: 0 1 calc(var(--wt-space-5) * 5);
  }
  .choices wt-placeholder {
    block-size: calc(var(--wt-space-5) * 4);
  }
  /* A sending number's spinner goes above the digits where the button is too narrow for both, so
     they must fit one above the other in the button's height. */
  .choices wt-button::part(button) {
    min-height: calc(var(--wt-space-5) * 4);
    flex-wrap: wrap;
    align-content: center;
    row-gap: 0;
    padding: 0 var(--wt-space-1);
    font-size: calc(var(--wt-font-size-xl) * 2);
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  /* The waiting notice takes the shapes' cell, so it adds no height. */
  .numbers-loading {
    display: grid;
  }
  .numbers-loading > * {
    grid-area: 1 / 1;
  }
  .numbers-loading > [data-unseen] {
    visibility: hidden;
  }
`;

export const devicePairingStyles = [
  radioChoiceStyles,
  pairedHeadingStyles,
  pairNumberStyles,
  css`
    .pair-instructions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--wt-space-3);
    }
    .pair-directions {
      flex: 1 1 calc(var(--wt-space-6) * 7);
    }
    .pair-directions p:last-child {
      margin-bottom: 0;
    }
    .number-deny {
      --wt-action-text: var(--wt-color-danger);
      --wt-action-border-color: var(--wt-color-danger);
      --wt-action-hover: var(--wt-color-notice-danger-tint);
    }
    .waiting-title {
      margin: var(--wt-space-3) 0 var(--wt-space-2);
      font-size: var(--wt-font-size-md);
    }
    .qr {
      display: block;
      width: calc(var(--wt-space-6) * 6);
      max-width: 100%;
      height: auto;
    }
    wt-placeholder.qr {
      aspect-ratio: 1;
    }
    .pair-directions wt-placeholder {
      block-size: var(--wt-font-size-md);
    }
    .pair-directions wt-placeholder + wt-placeholder {
      margin-block-start: var(--wt-space-3);
      inline-size: 70%;
    }
    .pair-directions strong {
      overflow-wrap: anywhere;
      color: var(--wt-color-text);
    }
    .pair-fields > wt-input {
      --wt-field-max-width: none;
    }
    .pair-match {
      --wt-action-native-icon-color: var(--wt-color-success);
      color: var(--wt-color-success);
      display: flex;
      align-items: center;
      gap: var(--wt-space-2);
      margin: 0;
      font-weight: var(--wt-font-weight-bold);
    }
    .paired-heading-only::part(body) {
      display: none;
    }
    .paired-printers {
      color: var(--wt-color-text-muted);
      overflow-wrap: anywhere;
    }
    .paired-printers a {
      color: var(--wt-color-primary-text);
    }
    .pair-choices {
      display: grid;
      gap: var(--wt-space-2);
      min-inline-size: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .pair-choices .error {
      margin-block-start: calc(var(--wt-space-1) - var(--wt-space-2));
    }
    .pair-choices legend {
      margin-block-end: var(--wt-space-2);
      padding: 0;
      font-weight: var(--wt-font-weight-bold);
    }
    .pair-choices:has([aria-invalid="true"]) legend {
      color: var(--wt-color-danger);
    }
    .pair-choices:has([aria-invalid="true"]):not(:has(:checked)) .radio-choice.boxed,
    .pair-choices .radio-choice.boxed:has([aria-invalid="true"]) {
      border-color: var(--wt-color-danger);
    }
  `,
];

/** The shapes keep the numbers' space from the start, so the window does not change size. */
export function renderPairNumbersLoading(view: FirstReadView): TemplateResult {
  return html`<div class="numbers-loading" data-test="join-numbers-loading">
    <div class="choices" ?data-unseen=${view !== "placeholder"}>
      <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder
      ><wt-placeholder></wt-placeholder>
    </div>
    ${firstReadNotice(view, readStateCopy(currentLocale()), undefined, true)}
  </div>`;
}

/** While `numbers` is null, the prompt stands over the loading shapes `view` asks for. */
export function renderPairNumbers(
  name: string,
  numbers: readonly string[] | null,
  view: FirstReadView,
  disabled: boolean,
  choose: (number: string) => void,
): TemplateResult {
  return html`<p id="pair-prompt">${fill("devices.join_match_prompt", { name })}</p>
    ${
      numbers === null
        ? renderPairNumbersLoading(view)
        : html`<div class="choices" role="group" aria-labelledby="pair-prompt">
            ${numbers.map(
              // Large, so the number can be matched against a device across the room.
              (number) =>
                html`<wt-button
                  variant="secondary"
                  size="lg"
                  data-choice=${number}
                  ?disabled=${disabled}
                  aria-label=${t("devices.join_choice_label").replace("{number}", number)}
                  @click=${() => choose(number)}
                  >${number}</wt-button
                >`,
            )}
          </div>`
    }`;
}

export function renderPairMatch(number: string | undefined) {
  return number === undefined
    ? nothing
    : html`<p class="pair-match" role="status" data-test="pair-match">
        <wt-icon name="check" size="lg" aria-hidden="true"></wt-icon>
        ${fill("devices.join_match_confirmed", { number })}
      </p>`;
}

export function deviceProfileKindLabel(formFactor: DeviceProfile["formFactor"]): string {
  return t(`device_profiles.kind.${formFactor}`);
}

export function renderPairProfileChoices(
  profiles: readonly DeviceProfile[],
  selected: string,
  error: string,
  disabled: boolean,
  onChoice: (value: string) => void,
): TemplateResult {
  const message = error === EMPTY_REQUIRED ? "" : error;
  return html`<fieldset class="pair-choices" data-test="pair-profile">
    <legend>${t("devices.join_profile_question")}${requiredMarker(true)}</legend>
    ${renderRadioChoices({
      name: "profileId",
      selected,
      choices: profiles.map(({ id, name, formFactor }) => ({
        value: id,
        label: name,
        hint: deviceProfileKindLabel(formFactor),
      })),
      invalid: !!error,
      errorId: message ? "pair-profile-error" : undefined,
      disabled,
      boxed: true,
      required: true,
      onChoice,
    })}
    ${renderGroupError("pair-profile", message)}
  </fieldset>`;
}

interface PairedPrinters {
  equipment: readonly RoleEquipment[];
  profile: string;
  href: string;
  open: () => void;
}

export function devicePrinters(equipment: readonly RoleEquipment[]) {
  const printers = new Map<string, string>();
  let allFromProfile = true;
  for (const { role, selection, resolved } of equipment) {
    if ((role === "receipt" || role === "payment_slip" || role === "invoice") && resolved) {
      printers.set(resolved.id, resolved.name);
      allFromProfile &&= selection === "default";
    }
  }
  return { names: [...printers.values()], allFromProfile };
}

function pairedPrinterSummary({ equipment, profile }: PairedPrinters): string {
  const { names, allFromProfile } = devicePrinters(
    equipment.filter(({ resolved }) => resolved?.available),
  );
  if (names.length === 0) return t("devices.paired_no_printer");
  return fill(allFromProfile ? "devices.paired_printers" : "devices.paired_printers_mixed", {
    printers: conjunctionList(names, currentLocale()),
    profile,
  });
}

export function renderPairConfirmation({
  added,
  opener,
  printers,
  onClose,
  onAddAnother,
}: {
  added: { name: string; formFactor: FormFactor };
  opener: HTMLElement | null;
  printers?: PairedPrinters;
  onClose: () => void;
  onAddAnother: () => void;
}): TemplateResult {
  const sharedDisplay = isSharedDisplay(added.formFactor);
  const headingOnly = sharedDisplay && printers === undefined;
  return html`<wt-modal
    size="compact"
    data-test="joined-modal"
    class=${headingOnly ? "paired-heading-only" : nothing}
    ?fixed-heading=${headingOnly}
    heading=${fill("devices.added", { name: added.name })}
    description=${sharedDisplay ? "" : t("devices.paired_sign_in")}
    .open=${true}
    .opener=${opener}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      onClose();
    }}
  >
    ${pairedHeadingTick}
    ${
      headingOnly
        ? nothing
        : html`<div class="paired-printers">
            <span role="status">${printers ? pairedPrinterSummary(printers) : nothing}</span>${
              printers
                ? html` <a
                    href=${printers.href}
                    data-own-click
                    @click=${async (event: MouseEvent) => {
                      if (leftToBrowser(event)) return;
                      event.preventDefault();
                      const modal = (event.currentTarget as HTMLAnchorElement).closest("wt-modal");
                      if (await modal?.requestClose("navigation")) printers.open();
                    }}
                    >${t("devices.change_paired_printers")}</a
                  >`
                : nothing
            }
          </div>`
    }
    <wt-form-actions slot="footer">
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="add-another-device"
        @click=${onAddAnother}
        >${t("devices.add_another")}</wt-button
      >
      <wt-button
        variant="primary"
        data-test="joined-close"
        @click=${(event: Event) =>
          void (event.currentTarget as HTMLElement).closest("wt-modal")?.requestClose("navigation")}
        >${t("action.done")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}

export function renderPairInstructionsLoading(view: FirstReadView) {
  if (view === "quiet") return nothing;
  return html`
    <div class="pair-instructions">
      <wt-placeholder class="qr"></wt-placeholder>
      <div class="pair-directions">
        <wt-placeholder></wt-placeholder>
        <wt-placeholder></wt-placeholder>
      </div>
    </div>
    ${firstReadNotice(view, readStateCopy(currentLocale()), undefined, true)}
  `;
}

export function renderPairInstructions(address: string, qr: string, held: boolean) {
  const [before, after] = t("devices.add_hint").split("{address}");
  return html`
    <div class="pair-instructions">
      ${qr === "" ? nothing : html`<img class="qr" data-test="device-qr" src=${qr} alt=${t("devices.qr_alt")} />`}
      <div class="pair-directions">
        <p class="hint">${before}<strong data-test="device-address">${address}</strong>${after}</p>
        ${held ? html`<p class="hint" data-test="pairing-open">${t("devices.window_open")}</p>` : nothing}
      </div>
    </div>
  `;
}
