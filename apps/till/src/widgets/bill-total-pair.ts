import { html, type TemplateResult } from "lit";
import { decimal, formatMoney } from "@waitron/shared";
import { currentLocale } from "../i18n/t.js";

export function billTotalPair(label: string, value: string): TemplateResult {
  return html`<dt>${label}</dt>
    <dd>${formatMoney(decimal(value), currentLocale())}</dd>`;
}
