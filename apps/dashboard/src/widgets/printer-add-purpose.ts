import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import type { WtModal } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { PagePrinterEntry } from "../api/printing-api.js";
import { codeOf } from "../i18n/codes.js";
import { refusal } from "../i18n/form-message.js";
import { fill, t } from "../i18n/t.js";
import { isSharedDisplay } from "../device-profile-types.js";
import { LocaleChangeController } from "../state/locale-controller.js";

export interface PrinterPurpose {
  profileIds: string[] | null;
  stationIds: string[] | null;
}

type PurposeField = keyof PrinterPurpose;
type PurposeOption = { value: string; label: string };
export type PurposeOptions = { options: PurposeOption[]; error?: string };

export const emptyPurpose = (): PrinterPurpose => ({ profileIds: null, stationIds: null });

export function samePurpose(a: PrinterPurpose, b: PrinterPurpose): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function validPurpose(purpose: PrinterPurpose): boolean {
  return purpose.profileIds?.length !== 0 && purpose.stationIds?.length !== 0;
}

export function submittedPurpose(purpose: PrinterPurpose): {
  profileIds?: string[];
  stationIds?: string[];
} {
  return {
    ...(purpose.profileIds !== null ? { profileIds: purpose.profileIds } : {}),
    ...(purpose.stationIds !== null ? { stationIds: purpose.stationIds } : {}),
  };
}

export async function purposeOptions(
  read: () => Promise<PurposeOption[]>,
): Promise<PurposeOptions> {
  try {
    return { options: await read() };
  } catch (error) {
    return { options: [], error: codeOf(error) };
  }
}

export function profileOptions(api: Pick<DashboardApi, "listDeviceProfiles">) {
  return purposeOptions(async () =>
    (await api.listDeviceProfiles())
      .filter(({ formFactor }) => !isSharedDisplay(formFactor))
      .map(({ id, name }) => ({ value: id, label: name })),
  );
}

export function purposeRefusal(error: unknown): PurposeField | "name" | undefined {
  const code = codeOf(error);
  if (code === "station.not_found") return "stationIds";
  if (code !== "management.request_invalid" && code !== "shared.invalid_id") return;
  const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
  if (field === "name" || field === "profileIds" || field === "stationIds") return field;
}

export const printerPurposeStyles = css`
  wt-modal[data-test="name-printer-modal"]::part(description),
  wt-modal[data-test="page-printer-add-modal"]::part(description) {
    color: var(--wt-color-text-muted);
    margin-block-start: calc(-1 * var(--wt-space-1));
  }
  wt-modal[data-test="name-printer-modal"] wt-input[name="new-printer-name"],
  wt-modal[data-test="page-printer-add-modal"] wt-input[name="name"] {
    --wt-field-max-width: none;
  }
  .printer-purpose {
    --printer-purpose-checkbox-size: calc(var(--wt-space-4) + var(--wt-space-1));
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
    display: grid;
    gap: var(--wt-space-2);
  }
  .printer-purpose legend {
    margin-block-end: var(--wt-space-2);
    font-weight: var(--wt-font-weight-bold);
  }
  .printer-purpose-choice {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding-inline: var(--wt-space-4);
  }
  .printer-purpose-choice.selected {
    border-color: var(--wt-color-primary);
    padding-block-end: var(--wt-space-3);
  }
  .printer-purpose-choice label {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-3);
    min-block-size: var(--wt-tap-min);
    cursor: pointer;
  }
  .printer-purpose-choice input {
    flex: none;
    inline-size: var(--printer-purpose-checkbox-size);
    block-size: var(--printer-purpose-checkbox-size);
    margin: 0;
  }
  @media (forced-colors: none) {
    .printer-purpose-choice input {
      appearance: none;
      display: grid;
      place-content: center;
      border: 1px solid var(--wt-color-border);
      border-radius: var(--wt-radius-sm);
    }
    .printer-purpose-choice input:checked {
      color: var(--wt-color-on-primary);
      background-color: var(--wt-color-primary);
      border-color: var(--wt-color-primary);
    }
    .printer-purpose-choice input:checked::before {
      content: "";
      inline-size: calc(var(--wt-font-size-md) * 0.6);
      block-size: calc(var(--wt-font-size-md) * 0.35);
      border: solid currentColor;
      border-width: 0 0 2px 2px;
      transform: translateY(calc(var(--wt-font-size-md) * -0.1)) rotate(-45deg);
    }
    .printer-purpose-choice input:disabled {
      opacity: 0.5;
    }
    .printer-purpose-choice input:focus-visible {
      outline: var(--pointer-focus-ring, 2px solid var(--wt-color-primary));
      outline-offset: 2px;
    }
  }
  .printer-purpose-choice small {
    display: block;
    margin-block-start: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .printer-purpose-choice wt-combobox {
    margin-inline-start: calc(var(--printer-purpose-checkbox-size) + var(--wt-space-2));
  }
  .printer-calibration-hint {
    text-wrap: balance;
  }
`;

export function renderPrinterPurpose({
  kind,
  value,
  profiles,
  stations,
  disabled,
  error,
  change,
}: {
  kind: "receipt" | "office";
  value: PrinterPurpose;
  profiles: PurposeOptions | undefined;
  stations?: PurposeOptions;
  disabled: boolean;
  error: Partial<Record<PurposeField, string>>;
  change: (field: PurposeField, ids: string[] | null) => void;
}) {
  const choice = (field: PurposeField) => {
    const kitchen = field === "stationIds";
    const title = kitchen
      ? t("printers.purpose_kitchen")
      : kind === "office"
        ? t("printers.use_invoice")
        : t("printers.purpose_receipts");
    const hint = kitchen ? t("printers.purpose_kitchen_hint") : t("printers.purpose_profiles_hint");
    const name = kitchen
      ? "print-kitchen-tickets"
      : kind === "office"
        ? "print-invoices"
        : "print-receipts";
    const ids = value[field];
    const choices = kitchen ? stations : profiles;
    const message = error[field] ?? refusal(choices?.error ?? null) ?? "";
    return html`<div class="printer-purpose-choice ${ids === null ? "" : "selected"}">
      <label>
        <input
          type="checkbox"
          name=${name}
          .checked=${ids !== null}
          ?disabled=${disabled}
          @change=${(event: Event) => change(field, (event.target as HTMLInputElement).checked ? [] : null)}
        />
        <span><strong>${title}</strong><small>${hint}</small></span>
      </label>
      ${
        ids === null
          ? nothing
          : html`<wt-combobox
              name=${field}
              label=${t(kitchen ? "printers.used_by_stations" : "device_profiles.title")}
              multiple
              required
              .options=${choices?.options ?? []}
              .values=${ids}
              .error=${message}
              .invalid=${message !== ""}
              ?disabled=${disabled || choices === undefined || choices.error !== undefined}
              @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
                event.stopPropagation();
                change(field, [...event.detail.values].sort());
              }}
            ></wt-combobox>`
      }
    </div>`;
  };
  return html`<fieldset class="printer-purpose">
    <legend>${t("printers.purpose_heading")}</legend>
    ${choice("profileIds")} ${kind === "receipt" ? choice("stationIds") : nothing}
  </fieldset>`;
}

interface OfficeDraft {
  name: string;
  purpose: PrinterPurpose;
}

@customElement("dashboard-printer-add-purpose")
export class PrinterAddPurpose extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    printerPurposeStyles,
    css`
      wt-modal::part(dialog) {
        height: fit-content;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) api?: Pick<
    DashboardApi,
    "registerPagePrinter" | "listDeviceProfiles"
  >;
  @property({ attribute: false }) entry: PagePrinterEntry | null = null;
  @property({ attribute: false }) blockStart?: number;
  /** What the dialog says it is adding: the device's name and address. */
  @property() description = "";
  @property({ type: Boolean }) canAssign = false;
  /** The name the field opens with, ready to be typed over. Add is ready at once unless it is empty. */
  @property({ attribute: false }) suggestedName = "";
  @property({ attribute: false }) draftParent?: object;
  @state() private name = "";
  @state() private purpose = emptyPurpose();
  @state() private profiles?: PurposeOptions;
  @state() private fieldErrors: Partial<Record<PurposeField | "name", string>> = {};
  readonly #feedback = new FormFeedback(this);
  @state() private sending = false;
  @state() private refusedCode: string | null = null;
  #scope?: DraftScope<OfficeDraft>;
  #leave?: LeaveCoordinator;
  #baseline: OfficeDraft = { name: "", purpose: emptyPurpose() };
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.sending &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("entry") && this.entry !== null) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.purpose = emptyPurpose();
      this.#baseline = { name: this.suggestedName.trim(), purpose: this.purpose };
      this.fieldErrors = {};
      this.profiles = undefined;
      this.name = this.suggestedName;
      this.#feedback.reset();
      this.refusedCode = null;
    }
    if (this.entry === null) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (!this.#scope && this.isConnected) {
      const { coordinator, scope } = draftScopeFor<OfficeDraft>(this, {
        id: this,
        parent: this.draftParent,
        current: () => ({ name: this.name.trim(), purpose: this.purpose }),
        snapshot: (value) => value,
        equal: (a, b) => a.name === b.name && samePurpose(a.purpose, b.purpose),
        restore: (value) => {
          this.name = value.name;
          this.purpose = value.purpose;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }

  protected override updated(changes: PropertyValues<this>): void {
    if (changes.has("entry") && this.entry !== null) void this.#selectName(this.entry);
    if ((changes.has("entry") || changes.has("canAssign")) && this.entry && this.canAssign) {
      const entry = this.entry;
      void profileOptions(this.api!).then((profiles) => {
        if (this.entry === entry && this.isConnected) this.profiles = profiles;
      });
    }
  }

  /** Once the dialog has opened and focused its field, so typing replaces the suggested name. */
  async #selectName(entry: PagePrinterEntry): Promise<void> {
    await this.shadowRoot!.querySelector<WtModal>("wt-modal")!.updateComplete;
    if (entry !== this.entry) return;
    const field =
      this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!;
    await field.updateComplete;
    field.select();
  }

  #action(): { variant: "primary" | "secondary"; unchanged: boolean } {
    return saveActionState(this.#scope, { savableAtOpen: this.suggestedName.trim() !== "" });
  }

  #nameError(): string {
    return (
      this.fieldErrors.name ??
      (this.#feedback.attempted && this.name.trim() === "" ? t("form.name_required") : "")
    );
  }

  async #add(): Promise<void> {
    const entry = this.entry;
    if (entry === null || this.sending || this.#action().unchanged || !validPurpose(this.purpose))
      return;
    this.#feedback.press();
    this.refusedCode = null;
    this.fieldErrors = {};
    const name = this.name.trim();
    if (name === "") {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const purpose = this.purpose;
    this.sending = true;
    let result: Awaited<ReturnType<DashboardApi["registerPagePrinter"]>>;
    try {
      result = await this.api!.registerPagePrinter({
        ...entry,
        name,
        ...submittedPurpose(purpose),
      });
    } catch (error) {
      if (this.entry !== entry || !this.isConnected) return;
      const field = purposeRefusal(error);
      if (field) this.fieldErrors = { [field]: refusal(codeOf(error)) ?? "" };
      else this.refusedCode = codeOf(error);
      return;
    } finally {
      this.sending = false;
    }
    if (this.entry !== entry || !this.isConnected) return;
    this.#baseline = { name, purpose };
    this.#scope?.commit(this.#baseline);
    this.dispatchEvent(new CustomEvent("page-printer-added", { detail: { ...result, name } }));
    this.shadowRoot!.querySelector<WtModal>("wt-modal")!.closeAfter("saved");
  }

  override render() {
    const nameError = this.#nameError();
    const action = this.#action();
    const valid = !!this.name.trim() && nameError === "" && validPurpose(this.purpose);
    return html`<wt-modal
      size="standard"
      data-test="page-printer-add-modal"
      .blockStart=${this.blockStart}
      heading=${fill("printers.purpose_setup", { device: this.suggestedName })}
      description=${this.description}
      .open=${this.entry !== null}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(
          event,
          this.shadowRoot!.querySelector("[data-test=confirm-add-page-printer]"),
        )}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent("page-printer-add-closed"));
      }}
    >
      <div class="fields">
        <wt-input
          required
          name="name"
          autocomplete="off"
          label=${t("printers.page_printer_new_name")}
          .value=${this.name}
          .invalid=${nameError !== ""}
          .error=${nameError}
          ?disabled=${this.sending}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.name = event.detail.value;
            this.#feedback.press();
            this.fieldErrors = { ...this.fieldErrors, name: undefined };
            this.#scope?.changed();
          }}
        ></wt-input>
        ${
          this.canAssign
            ? renderPrinterPurpose({
                kind: "office",
                value: this.purpose,
                profiles: this.profiles,
                disabled: this.sending,
                error: this.fieldErrors,
                change: (field, ids) => {
                  this.purpose = { ...this.purpose, [field]: ids };
                  this.fieldErrors = { ...this.fieldErrors, [field]: undefined };
                  this.#scope?.changed();
                },
              })
            : nothing
        }
      </div>
      <wt-form-actions slot="footer" .error=${refusal(this.refusedCode) ?? ""}>
        <wt-button
          slot="cancel"
          data-test="cancel-add-page-printer"
          ?disabled=${this.sending}
          @click=${() =>
            void this.shadowRoot!.querySelector<WtModal>("wt-modal")!.requestClose("cancel")}
          >${t("action.back")}</wt-button
        >
        <wt-button
          data-test="confirm-add-page-printer"
          variant=${valid ? action.variant : "secondary"}
          ?loading=${this.sending}
          ?disabled=${action.unchanged || !valid}
          @click=${() => void this.#add()}
          >${t("printers.add_printer")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-printer-add-purpose": PrinterAddPurpose;
  }
}
