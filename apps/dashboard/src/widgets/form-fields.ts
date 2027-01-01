import { html } from "lit";
import { type FormFeedback } from "@waitron/ui";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import {
  contentLanguageCode,
  contentLanguageTag,
  formatMoney,
  isRegionalContentLanguage,
  languageDisplayName,
} from "@waitron/shared";
import { MAX_MODIFIER_INTEGER } from "@waitron/menu/src/modifier-limits.js";
import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-textarea.js";

export interface FieldContext {
  busy: boolean;
  /** Show a single-line field's fallback with the inherited value cue. */
  fallbackAsInherited?: boolean;
  wrapLabel?: boolean;
  numberFeedback?: FormFeedback;
  numberKey?: string;
  /** The content languages a translated name is entered in. */
  locales: readonly string[];
  /** The message for a field key, or "" when it is valid. */
  error: (key: string) => string;
}

export function wholeWithin(
  text: string,
  minimum: number,
  maximum: number = MAX_MODIFIER_INTEGER,
): number | null {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= minimum && value <= maximum ? value : null;
}

export const isModifierQuantity = (text: string) => wholeWithin(text, 1) !== null;

export const priceLabel = (unitLabel: string) =>
  unitLabel.trim() ? fill("editor.price_unit", { unit: unitLabel }) : t("editor.price");

/** A price in euros as the dashboard's language writes it. Text that is not a price — a draft still
 * being typed — is shown as it stands. */
export const priceText = (value: string) =>
  isProductPrice(value) ? formatMoney(value, currentLocale()) : value;

export const languageText = (value: Readonly<Record<string, string>>, locale: string) =>
  value[locale] ?? "";

export function withLanguageText(
  value: Readonly<Record<string, string>>,
  locale: string,
  text: string,
): Record<string, string> {
  const others = Object.entries(value).filter(([key]) => {
    if (key === locale) return false;
    try {
      return contentLanguageTag(key) !== locale;
    } catch {
      return !key.startsWith(`${locale}-`);
    }
  });
  return { ...Object.fromEntries(others), [locale]: text };
}

export function formLanguageName(language: string): string {
  const locale = currentLocale();
  const name = languageDisplayName(language, locale, true, installedContentLanguagePresentation());
  if (!isRegionalContentLanguage(language)) return name;
  const region = new Intl.Locale(language).region;
  if (!region) return name;
  const regionName = new Intl.DisplayNames(locale, { type: "region", style: "short" }).of(region);
  return `${name} (${regionName})`;
}

export function namesLine(
  locales: readonly string[],
  text: Record<string, string>,
): { label: string; value: string }[] {
  return locales.flatMap((locale) => {
    const value = languageText(text, locale).trim();
    return value ? [{ label: formLanguageName(locale), value }] : [];
  });
}

export function inheritedValue(value: string, inTable = false) {
  return value
    ? { value, suffix: t("inherit.suffix"), ...(inTable ? { inTable } : {}) }
    : undefined;
}

export const nonBlankNames = (value: Record<string, string>) =>
  Object.fromEntries(Object.entries(value).filter(([, text]) => text.trim()));

/** {@link nonBlankNames} as an optional translated map: null when nothing was entered at all, which
 * is the shape the menu's contracts read an optional customer name as. */
export function translations(value: Record<string, string>): Record<string, string> | null {
  const named = nonBlankNames(value);
  return Object.keys(named).length ? named : null;
}

export function textField(
  context: FieldContext,
  key: string,
  label: string,
  value: string,
  change: (value: string) => void,
  required = false,
  placeholder = "",
  hint = "",
) {
  return html`<wt-input
    name=${key}
    label=${label}
    ?wrap-label=${context.wrapLabel}
    placeholder=${context.fallbackAsInherited ? "" : placeholder}
    .inherited=${context.fallbackAsInherited ? inheritedValue(placeholder) : undefined}
    hint=${hint}
    .value=${value}
    .required=${required}
    .disabled=${context.busy}
    .error=${context.error(key)}
    .invalid=${!!context.error(key)}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      change(event.detail.value);
    }}
  ></wt-input>`;
}

/** {@link textField} for an amount in euros: the field draws the sign where the dashboard's language
 * writes it, and has no unit. */
export function priceField(
  context: FieldContext,
  key: string,
  label: string,
  value: string,
  change: (value: string) => void,
  required = false,
  placeholder = "",
  hint = "",
) {
  const numberKey = context.numberKey ?? key;
  return html`<wt-price-input
    name=${key}
    label=${label}
    fixed-unit
    locale=${currentLocale()}
    placeholder=${context.fallbackAsInherited ? "" : placeholder}
    .inherited=${context.fallbackAsInherited ? inheritedValue(placeholder) : undefined}
    hint=${hint}
    .value=${value}
    .required=${required}
    .disabled=${context.busy}
    .error=${context.error(key)}
    @focusout=${() => context.numberFeedback?.leaveNumber(numberKey)}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      context.numberFeedback?.editNumber(numberKey);
      change(event.detail.value);
    }}
  ></wt-price-input>`;
}

/** A regional field inherits its main language before the venue default. */
export function defaultLanguageHint(
  value: Record<string, string>,
  locale: string,
  defaultLanguage: string | undefined,
): string {
  const main = contentLanguageCode(locale);
  if (main !== locale && languageText(value, main).trim()) return languageText(value, main).trim();
  if (defaultLanguage === undefined || locale === defaultLanguage) return "";
  return languageText(value, defaultLanguage).trim();
}

export function descriptionHint(
  value: Record<string, string>,
  parent: Record<string, string> | null | undefined,
  main: string,
) {
  // A variant inherits the whole description only while it has none in any language.
  const source = parent && !Object.keys(nonBlankNames(value)).length ? parent : value;
  return (locale: string) => {
    if (languageText(value, locale).trim()) return "";
    const inherited = languageText(source, locale);
    return inherited.trim() ? inherited : defaultLanguageHint(source, locale, main);
  };
}

/**
 * A per-language placeholder supplies the whole fallback. A regional field otherwise tries its
 * main language before the venue default.
 */
export function optionalTextFields(
  context: FieldContext,
  key: string,
  label: string,
  value: Record<string, string>,
  change: (value: Record<string, string>) => void,
  placeholder: string | ((locale: string) => string) = "",
  defaultLanguage?: string,
  options: {
    omitLanguage?: boolean;
    languageName?: (locale: string) => string;
    textarea?: { readValue: () => Record<string, string> };
  } = {},
) {
  return context.locales.map((locale) => {
    const fieldContext = { ...context, wrapLabel: true };
    const name = `${key}-${locale}`;
    const fieldLabel = options.omitLanguage
      ? label
      : `${label} · ${(options.languageName ?? formLanguageName)(locale)}`;
    const text = languageText(value, locale);
    const fallback =
      typeof placeholder === "function"
        ? placeholder(locale)
        : defaultLanguageHint(value, locale, defaultLanguage) || placeholder;
    const edit = (next: string) =>
      change(withLanguageText(options.textarea?.readValue() ?? value, locale, next));
    return options.textarea
      ? html`<wt-textarea
          name=${name}
          label=${fieldLabel}
          wrap-label
          rows="2"
          autogrow
          .inherited=${inheritedValue(fallback)}
          .value=${text}
          .disabled=${fieldContext.busy}
          .error=${fieldContext.error(name)}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            edit(event.detail.value);
          }}
        ></wt-textarea>`
      : textField(fieldContext, name, fieldLabel, text, edit, false, fallback);
  });
}

export function switchField(
  context: FieldContext,
  key: string,
  label: string,
  checked: boolean,
  change: (checked: boolean) => void,
) {
  return html`<wt-switch
    name=${key}
    label=${label}
    .checked=${checked}
    .disabled=${context.busy}
    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
      event.stopPropagation();
      change(event.detail.checked);
    }}
  ></wt-switch>`;
}
