import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { AdjustKind, AdjustTarget } from "./adjustment-dialog.js";
import { amountEntry } from "./till-amount-entry.js";

export type CompKind = "free" | "percent" | "amount";
export type Field = "reason" | "note" | "value" | "quantity";
type ValueChange = (event: CustomEvent<{ value: string }>) => void;

interface FormFields {
  target: AdjustTarget;
  busy: boolean;
  canAct: () => boolean;
  panel: boolean;
  partial: boolean;
  note: string;
  reason: AdjustmentReason | undefined;
  offered: readonly AdjustmentReason[];
  reasonId: string;
  reasonLabel: (reason: AdjustmentReason) => string;
  discountKinds: readonly CompKind[];
  discountKind: CompKind;
  billFree: boolean;
  percent: boolean;
  compactAmount: boolean;
  wideAmount: boolean;
  value: string;
  errors: ReadonlyMap<Field, string>;
  hasErrors: boolean;
  bottom: string;
  close: TemplateResult;
  onReason: (reason: AdjustmentReason) => void;
  onDiscountKind: (kind: CompKind) => void;
  onValueChange: ValueChange;
  onNoteChange: ValueChange;
  onEnter: (event: KeyboardEvent) => void;
  onPadEnter: () => void;
  onContinue: () => void;
}

interface CompFields extends FormFields {
  dish: AdjustTarget;
  extraId: string | null;
  kinds: readonly CompKind[];
  compKind: CompKind;
  count: string;
  continueLabel: string;
  onTarget: (target: AdjustTarget) => void;
  onCompKind: (kind: CompKind) => void;
  onCountChange: ValueChange;
}

interface AdjustmentFields extends FormFields {
  kind: Exclude<AdjustKind, "comp">;
  quantity: "1" | "all";
  onQuantity: (quantity: "1" | "all") => void;
  stepActions: (
    error: string,
    secondary: TemplateResult,
    primary: TemplateResult,
  ) => TemplateResult;
}

export function renderCompForm(fields: CompFields): TemplateResult {
  const {
    target,
    dish,
    busy,
    canAct,
    compKind,
    extraId,
    kinds,
    partial,
    count,
    reason,
    note,
    errors,
    hasErrors,
    bottom,
    close,
    continueLabel,
    onTarget,
    onCompKind,
    onCountChange,
    onNoteChange,
    onEnter,
    onContinue,
  } = fields;
  const extras = dish.extras ?? [];
  return html` ${reasonChoice(fields)}
    ${
      extras.length === 0
        ? nothing
        : html`<fieldset class="choice" data-adjust-target ?disabled=${busy}>
            <legend>${t("comp.what")}</legend>
            <div class="options">
              ${[dish, ...extras].map((option) =>
                radio(
                  canAct,
                  "adjustTarget",
                  option.lineId!,
                  option === dish ? t("comp.whole_dish") : option.name,
                  (extraId ?? dish.lineId) === option.lineId,
                  () => onTarget(option),
                ),
              )}
            </div>
          </fieldset>`
    }
    ${
      kinds.length < 2
        ? nothing
        : html`<fieldset class="choice" data-discount-kind ?disabled=${busy}>
            <legend>${t("comp.how_much")}</legend>
            <div class="options">
              ${kinds.map((kind) =>
                radio(
                  canAct,
                  "discountKind",
                  kind,
                  kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€",
                  compKind === kind,
                  () => onCompKind(kind),
                ),
              )}
            </div>
          </fieldset>`
    }
    ${compKind === "free" ? nothing : discountFields(fields)}
    ${
      !partial
        ? nothing
        : html`<wt-number-stepper
            name="adjustQuantity"
            .label=${t("adjust.quantity")}
            .value=${count}
            .min=${1}
            .max=${Number(target.quantity)}
            .disabled=${busy}
            .error=${errors.get("quantity") ?? ""}
            .decreaseLabel=${(label: string) => t("action.decrease").replace("{label}", label)}
            .increaseLabel=${(label: string) => t("action.increase").replace("{label}", label)}
            @keydown=${onEnter}
            @wt-change=${onCountChange}
          ></wt-number-stepper>`
    }
    <wt-input
      name="note"
      autocomplete="off"
      .disabled=${busy}
      .maxlength=${500}
      .label=${t("adjust.note")}
      .value=${live(note)}
      .required=${reason?.noteRequired === true}
      .error=${errors.get("note") ?? ""}
      @wt-change=${onNoteChange}
      @keydown=${onEnter}
    ></wt-input>
    ${target.weighed === true ? html`<p class="detail" data-weighed-hint>${codeMessage("adjustment.weighed_partial")}</p>` : nothing}
    <wt-form-actions .error=${bottom}
      >${close}<wt-button
        variant=${reason === undefined ? "secondary" : "primary"}
        data-adjust-continue
        .loading=${busy}
        .disabled=${busy || reason === undefined || hasErrors}
        @click=${onContinue}
        >${continueLabel}</wt-button
      ></wt-form-actions
    >`;
}

export function renderAdjustmentForm(options: AdjustmentFields) {
  const {
    target,
    kind,
    panel,
    partial,
    busy,
    reason,
    note,
    errors,
    bottom,
    close,
    hasErrors,
    onNoteChange,
    onEnter,
    onContinue,
    stepActions,
  } = options;
  const cancelWording =
    kind === "cancel"
      ? html`<p class="lead">
          ${
            target.started === true
              ? t("table.cancel_started")
              : target.kitchenTold === true
                ? t("table.cancel_extra_told")
                : t("table.cancel_sent")
          }
        </p>`
      : nothing;
  const fields = html`${cancelWording} ${partial ? quantityChoice(options) : nothing}
    ${kind === "discount" ? discountKindChoice(options) : nothing} ${reasonChoice(options)}
    <wt-input
      name="note"
      autocomplete="off"
      .disabled=${busy}
      .maxlength=${500}
      .label=${t("adjust.note")}
      .value=${live(note)}
      .required=${reason?.noteRequired === true}
      .error=${errors.get("note") ?? ""}
      @wt-change=${onNoteChange}
      @keydown=${onEnter}
    ></wt-input>
    ${kind === "discount" ? amountField(options) : nothing}`;
  const actions = stepActions(
    bottom,
    close,
    html`<wt-button
      variant="primary"
      data-adjust-continue
      .loading=${busy}
      .disabled=${busy || hasErrors}
      @click=${onContinue}
    >
      ${t(!panel ? "adjust.continue" : "adjust.review_comp")}
    </wt-button>`,
  );
  return { fields, actions };
}

function radio(
  canAct: () => boolean,
  name: string,
  value: string,
  label: string,
  checked: boolean,
  pick: () => void,
  opts: { required?: boolean; errorId?: string } = {},
): TemplateResult {
  return html`<label class="option">
    <input
      type="radio"
      name=${name}
      .value=${value}
      .checked=${checked}
      ?required=${opts.required === true}
      aria-invalid=${opts.errorId === undefined ? nothing : "true"}
      aria-describedby=${opts.errorId ?? nothing}
      @change=${(event: Event) => {
        event.stopPropagation();
        if (!canAct()) return;
        pick();
      }}
    />
    <span>${label}</span>
  </label>`;
}

function fieldsetError(which: Field, message: string | undefined): TemplateResult | typeof nothing {
  return message === undefined
    ? nothing
    : html`<p class="field-error" id=${`${which}-error`} data-error-for=${which}>${message}</p>`;
}

function quantityChoice({ target, errors, busy, canAct, quantity, onQuantity }: AdjustmentFields) {
  const error = errors.get("quantity");
  const invalid = error === undefined ? {} : { errorId: "quantity-error" };
  return html`<fieldset class="choice" data-quantity ?disabled=${busy}>
    <legend>${t("adjust.quantity")}</legend>
    <div class="options">
      ${radio(
        canAct,
        "quantity",
        "1",
        t("adjust.quantity_one"),
        quantity === "1",
        () => onQuantity("1"),
        invalid,
      )}
      ${radio(
        canAct,
        "quantity",
        "all",
        t("adjust.quantity_all").replace("{n}", target.quantity ?? ""),
        quantity === "all",
        () => onQuantity("all"),
        invalid,
      )}
    </div>
    ${fieldsetError("quantity", error)}
  </fieldset>`;
}

function discountFields(fields: FormFields): TemplateResult {
  return html`${discountKindChoice(fields)}${amountField(fields)}`;
}

function amountField(fields: FormFields): TemplateResult | typeof nothing {
  return fields.billFree ? nothing : valueField(fields);
}

function discountKindChoice(fields: FormFields): TemplateResult {
  const { discountKinds: kinds, panel, busy, discountKind, canAct, onDiscountKind } = fields;
  return html`${
    kinds.length > 1
      ? panel
        ? html`<wt-segmented-control
            name="discountKind"
            equal-width
            .label=${t("comp.how_much")}
            .options=${kinds.map((kind) => ({
              value: kind,
              label: t(
                kind === "free"
                  ? "comp.free"
                  : kind === "percent"
                    ? "comp.a_percentage"
                    : "comp.an_amount",
              ),
            }))}
            .value=${discountKind}
            .disabled=${busy}
            @wt-change=${(event: CustomEvent<{ value: CompKind }>) => {
              event.stopPropagation();
              onDiscountKind(event.detail.value);
            }}
          ></wt-segmented-control>`
        : html`<fieldset class="choice" data-discount-kind ?disabled=${busy}>
            <legend>${t("comp.how_much")}</legend>
            <div class="options">
              ${kinds.map((kind) =>
                radio(
                  canAct,
                  "discountKind",
                  kind,
                  kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€",
                  discountKind === kind,
                  () => onDiscountKind(kind),
                ),
              )}
            </div>
          </fieldset>`
      : nothing
  }`;
}

function valueField({
  errors,
  percent,
  busy,
  value,
  compactAmount,
  wideAmount,
  onValueChange,
  onEnter,
  onPadEnter,
}: FormFields): TemplateResult {
  const entry = amountEntry({
    name: percent ? "percent" : "amount",
    label: t(percent ? "adjust.percent" : "adjust.amount"),
    compact: compactAmount,
    wideField: wideAmount,
    ...(percent ? { unit: "%" } : {}),
    required: true,
    value,
    error: errors.get("value") ?? "",
    disabled: busy,
    change: onValueChange,
    keydown: onEnter,
    enter: onPadEnter,
  });
  return html`${entry.field}${entry.pad}`;
}

function reasonChoice({
  panel,
  errors,
  busy,
  canAct,
  offered,
  reasonId,
  reasonLabel,
  onReason,
}: FormFields): TemplateResult {
  const error = errors.get("reason");
  const invalid = { required: true, ...(error === undefined ? {} : { errorId: "reason-error" }) };
  return html`<fieldset
    class="choice"
    data-reasons
    ?disabled=${busy}
    aria-describedby=${panel ? (invalid.errorId ?? nothing) : nothing}
  >
    <legend>
      ${t("adjust.reason")}<span class="required" data-reason-required aria-hidden="true">*</span>
    </legend>
    <div class=${panel ? "reason-tiles" : "options"}>
      ${offered.map((reason) =>
        panel
          ? html`<wt-choice-tile
              data-reason=${reason.id}
              check-position="start"
              .label=${reason.name}
              .selected=${reasonId === reason.id}
              .disabled=${busy}
              aria-invalid=${error === undefined ? nothing : "true"}
              @click=${() => onReason(reason)}
            ></wt-choice-tile>`
          : radio(
              canAct,
              "reason",
              reason.id,
              reasonLabel(reason),
              reasonId === reason.id,
              () => onReason(reason),
              invalid,
            ),
      )}
    </div>
    ${fieldsetError("reason", error)}
  </fieldset>`;
}
