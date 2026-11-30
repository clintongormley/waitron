import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { GiveBackPurpose, GiveBackView, GiveBackWay } from "../api/give-back-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { positive, type Draft, type Field } from "./give-back-draft.js";
import { dishLines, type DishLinesOptions } from "./give-back-lines.js";
import { helpBadge } from "./help-badge.js";
import { reasonPicker, type ReasonPicker } from "./reason-picker.js";

export function refundPanel(
  heading: string,
  receipt: string,
  backLabel: string,
  body: TemplateResult,
  footer: TemplateResult | undefined,
  busy: boolean,
  back: () => void,
  onKeyDown: (event: KeyboardEvent) => void,
) {
  return html`<wt-full-screen-panel .bodyLabel=${heading} @keydown=${onKeyDown}>
    <wt-top-bar
      slot="header"
      .heading=${heading}
      .subtitle=${receipt}
      wrap-heading
      .backLabel=${backLabel}
      .backDisabled=${busy}
      @wt-back=${(event: Event) => {
        event.stopPropagation();
        back();
      }}
    >
      <span slot="action" class="help-anchor">
        ${helpBadge("help.give_money_back", t("give_back.title"), {
          guide: "table-service.give-money-back",
        })}
      </span>
    </wt-top-bar>
    <div class="body">${body}</div>
    ${
      footer === undefined
        ? nothing
        : html`<wt-foot-button-bar slot="footer">${footer}</wt-foot-button-bar>`
    }
  </wt-full-screen-panel>`;
}

export function refundDetails(
  options: {
    purpose: GiveBackPurpose;
    view: GiveBackView;
    draft: Draft;
    limit: string;
    errors: ReadonlyMap<Field, string>;
    onAmount: (amount: string) => void;
  } & Omit<DishLinesOptions, "ticked" | "portionCounts"> &
    Pick<ReasonPicker, "reasons" | "reasonsLoading" | "onReason" | "onNote" | "onRetry">,
) {
  const { purpose, view, draft, errors } = options;
  return html`<span hidden data-purpose>${t(`give_back.${purpose}`)}</span>
    ${
      purpose === "dishes"
        ? dishLines(view, { ...options, ticked: draft.lineIds, portionCounts: draft.portionCounts })
        : nothing
    }
    ${reasonPicker({
      ...options,
      every: true,
      reasonId: draft.reasonId,
      note: draft.note,
      disabled: false,
      reasonError: errors.get("reason") ?? "",
      noteError: errors.get("note") ?? "",
    })}
    <wt-price-input
      name="amount"
      fixed-unit
      .locale=${currentLocale()}
      .label=${t(purpose === "extra" ? "give_back.extra_amount" : "give_back.amount")}
      .required=${true}
      .value=${live(draft.amount)}
      .error=${errors.get("amount") ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        options.onAmount(event.detail.value);
      }}
    ></wt-price-input>
    ${
      purpose === "dishes"
        ? html`<p class="muted" data-amount-change>${t("give_back.amount_change")}</p>`
        : html`<p class="muted" data-up-to>
            ${fill(t("give_back.up_to"), { amount: options.limit })}
          </p>`
    }`;
}

export function refundTip(
  purpose: GiveBackPurpose,
  way: GiveBackWay | undefined,
  checked: boolean,
  change: (checked: boolean) => void,
) {
  if (purpose === "extra" || way === undefined || !positive(way.extraLeft)) return nothing;
  return html`<wt-switch
    name="extra"
    .label=${fill(t("give_back.extra_too"), { amount: formatMoney(way.extraLeft, currentLocale()) })}
    .checked=${checked}
    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
      event.stopPropagation();
      change(event.detail.checked);
    }}
  ></wt-switch>`;
}

export function refundDetailsActions(
  error: string,
  ready: boolean,
  disabled: boolean,
  next: () => void,
) {
  return html`<wt-form-actions .error=${error}></wt-form-actions>
    <wt-button
      data-next
      .disabled=${disabled}
      .variant=${ready ? "primary" : "secondary"}
      @click=${next}
      >${t("give_back.next")}</wt-button
    >`;
}

export function refundMethodActions(
  error: string,
  recovery: TemplateResult | typeof nothing,
  amount: string | null,
  ready: boolean,
  busy: boolean,
  disabled: boolean,
  submit: () => void,
) {
  return html`<wt-form-actions .error=${error}>${recovery}</wt-form-actions>
    <wt-button
      data-submit
      .variant=${ready ? "primary" : "secondary"}
      .loading=${busy}
      .disabled=${busy || disabled}
      @click=${submit}
      >${amount === null ? t("give_back.submit_any") : fill(t("give_back.submit"), { amount })}</wt-button
    >`;
}

export function refundPanelHeadings(
  purpose: GiveBackPurpose | null,
  choosingWay: boolean,
  underWay: boolean,
  receipt: string,
  result: StringKey | undefined,
) {
  const refund = t("give_back.title");
  if (purpose === null)
    return {
      heading: result ? t(result) : underWay ? t("give_back.under_way") : refund,
      backLabel: receipt || t("action.back"),
    };
  const details = t(`give_back.${purpose}`);
  return choosingWay
    ? { heading: t("give_back.how"), backLabel: details }
    : { heading: details, backLabel: refund };
}
