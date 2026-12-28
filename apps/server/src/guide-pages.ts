import { createHash } from "node:crypto";
import { trackPointerFocus } from "@waitron/ui-core/pointer-focus";
import { dangerIconMarkup } from "@waitron/ui-core/danger-icon-paths";
import { FORM_MESSAGE_STYLE } from "@waitron/ui-core/form-message-style";
import { PAGE_THEME_SCRIPT as THEME_SCRIPT, PAGE_THEME_STYLE } from "./page-theme.js";
import type { Context, Hono } from "hono";
import { GUIDE_LANGUAGES, GUIDE_PAGES, guideRoot, readGuide } from "./guide-catalogue.js";
import { renderGuide } from "./guide-markdown.js";
import { GUIDE_FRAME_WORDS } from "./i18n/guide-pages.js";
import { WAITING_PAGE_WORDS, type WaitingUiLocale } from "./i18n/waiting-page.js";
import type { Logger } from "./logger.js";
import { escapeHtml } from "./html-page.js";
import { TRUST_PAGE_LOGO_SVG } from "./trust-page-logo.js";
import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  type SupportedLocale,
} from "@waitron/shared";
import { resolveLoginLocale } from "./login-locale.js";

type GuideLanguage = (typeof GUIDE_LANGUAGES)[number];

export interface GuidePagesDeps {
  /** The folder holding `<language>/<page>.md`; defaults to `guideRoot()`. Injected by tests. */
  root?: string;
}

import { fixedFontValue, GUIDE_PAGE_TOKENS } from "./html-page-tokens.js";
export { GUIDE_PAGE_TOKENS } from "./html-page-tokens.js";

export { GUIDE_THEME_KEY } from "./page-theme.js";

const scriptSource = (script: string): string =>
  `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

/** What a page's inline scripts beyond the theme script need from its policy. */
export interface BoxPageScripts {
  /** Allowed by their hashes. */
  inline: readonly string[];
  /** Lets them fetch from the page's own origin. */
  connectSelf: boolean;
  /** Lets the page's forms post to its own origin. */
  formSelf?: boolean;
}

const policy = ({ inline, connectSelf, formSelf }: BoxPageScripts): string =>
  `default-src 'none'; style-src 'unsafe-inline'; script-src ${[THEME_SCRIPT, ...inline].map(scriptSource).join(" ")}; ${connectSelf ? "connect-src 'self'; " : ""}base-uri 'none'; form-action ${formSelf === true ? "'self'" : "'none'"}; frame-ancestors 'self'`;

const CSP = policy({ inline: [], connectSelf: false });
/** Every form page's script: focus rings for the keyboard alone, and a refusal's line ends at the
 * person's next change. */
const FORM_SCRIPT = `(${trackPointerFocus.toString()})();
document.addEventListener("input", () => {
  for (const line of document.querySelectorAll(".form-message")) line.remove();
});
document.addEventListener("DOMContentLoaded", () => {
  for (const form of document.querySelectorAll("form.box-form[novalidate]:has(input[type=password][required])")) {
    const fields = [...form.querySelectorAll("input[required]")];
    const email = form.elements.email;
    // A blank code belongs to the account that prompted for it.
    if (form.elements.totp) form.addEventListener("formdata", ({formData}) => {
      if (email.value !== email.defaultValue && !formData.get("totp")) formData.delete("totp");
    });
    const update = () => {
      for (const line of form.querySelectorAll('.form-message, [id$="-error"]')) line.remove();
      for (const field of fields) field.removeAttribute("aria-describedby");
      const missing = fields.filter(field => field.validity.valueMissing &&
        (field.name !== "totp" || email.value === email.defaultValue));
      for (const field of fields) {
        if (missing.includes(field)) field.ariaInvalid = "true";
        else field.removeAttribute("aria-invalid");
      }
      for (const button of form.querySelectorAll("button[type=submit]:not([formnovalidate])"))
        button.disabled = missing.length > 0;
      return missing[0];
    };
    form.addEventListener("submit", event => {
      if (event.submitter?.formNoValidate) return;
      const first = update();
      if (!first) return;
      event.preventDefault();
      first.focus();
      form.addEventListener("input", update);
    });
  }
});`;
const FORM_SCRIPT_TAG = `<script>${FORM_SCRIPT}</script>`;

function tokenDeclarations(): string {
  return Object.entries(GUIDE_PAGE_TOKENS)
    .map(([name, value]) =>
      typeof value === "string"
        ? `${name}: ${fixedFontValue(name, value)};`
        : `${name}: light-dark(${value[0]}, ${value[1]});`,
    )
    .join("\n");
}

export const BOX_PAGE_STYLE = `:root {
color-scheme: light dark;
${tokenDeclarations()}
}
${PAGE_THEME_STYLE}
body {
margin: 0;
padding: var(--wt-space-5) var(--wt-space-4);
background: var(--wt-color-bg);
color: var(--wt-color-text);
font-family: var(--wt-font-family);
font-size: var(--wt-font-size-md);
line-height: 1.5;
}
main {
box-sizing: border-box;
max-inline-size: 720px;
margin-inline: auto;
padding: var(--wt-space-5) var(--wt-space-6) var(--wt-space-6);
background: var(--wt-color-surface);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-lg);
}
.box-page-header {
margin-block-end: var(--wt-space-2);
padding-block-end: var(--wt-space-4);
border-block-end: 1px solid var(--wt-color-border);
}
.logo svg { display: block; }
.box-page-header svg { inline-size: 224px; max-inline-size: 100%; block-size: auto; }
.box-page-header:has(.box-languages) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--wt-space-2); }
.box-languages { display: flex; gap: var(--wt-space-2); font-size: var(--wt-font-size-sm); }
.box-languages button { font: inherit; color: var(--wt-color-primary-text); background: transparent; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
.box-languages a[aria-current="page"], .box-languages button[aria-pressed="true"] { color: inherit; text-decoration: none; }
.box-languages button:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
h1 { font-size: var(--wt-font-size-xl); margin: var(--wt-space-2) 0 var(--wt-space-4); }
h2 { font-size: var(--wt-font-size-lg); margin: 0 0 var(--wt-space-2); }
p, li { overflow-wrap: anywhere; }
.trail, .notice { color: var(--wt-color-text-muted); margin: 0 0 var(--wt-space-2); }
section {
margin: var(--wt-space-4) 0;
padding-block: var(--wt-space-2);
border-radius: var(--wt-radius-md);
}
section[id][aria-labelledby]:not(:target) { padding-block: 0; }
section:target {
scroll-margin-top: var(--wt-space-4);
margin-inline: calc(-1 * (var(--wt-space-1) + var(--wt-space-2))) calc(-1 * var(--wt-space-2));
padding-inline: var(--wt-space-2);
background: var(--wt-color-highlight);
color: var(--wt-color-on-highlight);
border-inline-start: var(--wt-space-1) solid var(--wt-color-primary);
}
a { color: var(--wt-color-primary-text); overflow-wrap: anywhere; }
a:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
code {
background: var(--wt-color-surface-sunken);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-md);
padding: 0 var(--wt-space-1);
overflow-wrap: anywhere;
}
ul { padding-inline-start: var(--wt-space-5); }
@media (max-width: 480px) {
body { padding: var(--wt-space-2); }
main { padding: var(--wt-space-4); border-radius: var(--wt-radius-md); }
}`;

export const BOX_BUTTON_STYLE = `
:where(.box-form button, .box-button) {
box-sizing: border-box;
min-width: var(--wt-tap-min);
min-height: var(--wt-tap-min);
max-width: 100%;
padding: var(--wt-space-2) var(--wt-space-4);
border: var(--wt-field-line-width) solid transparent;
border-radius: var(--wt-radius-md);
background: var(--box-button-fill, var(--wt-color-primary));
color: var(--box-button-ink, var(--wt-color-on-primary));
font: inherit;
font-weight: var(--wt-font-weight-bold);
text-decoration: none;
cursor: pointer;
}
a.box-button { display: inline-flex; align-items: center; color: var(--box-button-ink, var(--wt-color-on-primary)); }
:where(.box-form button, .box-button):hover:not(:disabled) {
background: var(--box-button-hover, var(--wt-color-primary-hover));
}
:where(.box-form button, .box-button):focus-visible {
outline: var(--wt-focus-ring);
outline-offset: var(--wt-focus-offset);
}
:where(.box-form button, .box-button):disabled {
background: var(--box-button-disabled, var(--wt-color-primary-disabled));
color: var(--box-button-disabled-ink, var(--wt-color-on-primary-disabled));
cursor: not-allowed;
}
:where(.box-form button, .box-button).secondary {
--box-button-fill: var(--wt-color-surface);
--box-button-ink: var(--wt-color-text);
--box-button-hover: var(--wt-color-surface);
--box-button-disabled: var(--wt-color-surface);
--box-button-disabled-ink: var(--wt-color-text);
border-color: var(--wt-color-border);
&:hover:not(:disabled) { border-color: var(--wt-color-primary); }
&:disabled { opacity: 0.5; }
}
:where(.box-form button, .box-button).danger {
--box-button-fill: var(--wt-color-danger);
--box-button-ink: var(--wt-color-on-danger);
--box-button-hover: var(--wt-color-danger-hover);
--box-button-disabled: var(--wt-color-danger-disabled);
--box-button-disabled-ink: var(--wt-color-on-danger-disabled);
}
@media (forced-colors: active) {
:where(.box-form button, .box-button) { border-color: ButtonText; }
:where(.box-form button, .box-button):disabled { color: GrayText; border-color: GrayText; }
}`;

/** The dashboard's field and button look (design-system.md → Forms) for a box page's server-drawn
 * `<form class="box-form">`, with its label above the field rather than inside it. */
export const BOX_FORM_STYLE = `${BOX_BUTTON_STYLE}
.box-form {
max-width: var(--wt-form-max-width);
font-size: var(--wt-font-size-md);
color: var(--wt-color-text);
}
@media (pointer: fine) {
.box-form { --wt-text-control-font-size: var(--wt-field-text-font-size-fine); }
}
.box-form p:where(:not(.form-message)) { margin: 0; }
.box-form label[for] {
display: block;
margin: var(--wt-space-4) 0 var(--wt-space-1);
font-size: var(--wt-font-size-sm);
color: var(--wt-color-text-muted);
}
.box-form label:has(> input[type="checkbox"][aria-invalid]),
.box-form fieldset:has(input[aria-invalid]) legend,
.box-form p:has(+ p > [aria-invalid="true"]) > label { color: var(--wt-color-danger); }
.box-form input:not([type="checkbox"], [type="hidden"], [type="radio"]) {
box-sizing: border-box;
width: 100%;
min-height: var(--wt-tap-min);
padding: var(--wt-space-2) var(--wt-space-3);
border: 0;
border-start-start-radius: var(--wt-radius-md);
border-start-end-radius: var(--wt-radius-md);
background: var(--wt-color-field-fill);
box-shadow: inset 0 calc(-1 * var(--wt-field-line-width)) 0 var(--wt-color-field-underline);
color: var(--wt-color-field-value);
font: inherit;
font-size: var(--wt-text-control-font-size);
}
.box-form input:not([type="checkbox"], [type="hidden"], [type="radio"]):focus {
outline: none;
box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-primary);
}
.box-form input[aria-invalid="true"]:not([type="checkbox"], [type="radio"]),
.box-form input[aria-invalid="true"]:not([type="checkbox"], [type="radio"]):focus {
box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-danger);
}
.box-form input[aria-invalid="true"]:not([type="checkbox"], [type="radio"]):focus-visible {
outline: var(--wt-focus-ring);
outline-offset: var(--wt-focus-offset);
}
.box-form label:has(> input[type="checkbox"]) {
position: relative;
display: block;
min-height: var(--wt-space-5);
margin-top: var(--wt-space-4);
padding-inline-start: calc(var(--wt-space-5) + var(--wt-space-2));
}
.box-form input[type="checkbox"] {
position: absolute;
inset-inline-start: 0;
top: 0;
inline-size: var(--wt-space-5);
block-size: var(--wt-space-5);
margin: 0;
accent-color: var(--wt-color-primary);
}
.box-form fieldset { margin: var(--wt-space-4) 0 0; padding: 0; border: 0; min-width: 0; }
.box-form legend { padding: 0; font-size: var(--wt-font-size-sm); color: var(--wt-color-text-muted); }
.box-form fieldset label {
display: flex;
align-items: flex-start;
gap: var(--wt-space-3);
margin-top: var(--wt-space-3);
padding: var(--wt-space-3) var(--wt-space-4);
border: var(--wt-field-line-width) solid var(--wt-color-border);
border-radius: var(--wt-radius-md);
overflow-wrap: anywhere;
cursor: pointer;
}
.box-form fieldset label:has(input[aria-invalid]) { border-color: var(--wt-color-danger); }
.box-form fieldset label:has(:checked) { border-color: var(--wt-color-primary); }
.box-form fieldset small { display: block; font-size: var(--wt-font-size-sm); }
.box-form input[type="radio"] {
flex: none;
inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
block-size: calc(var(--wt-space-4) + var(--wt-space-1));
margin: 0;
accent-color: var(--wt-color-primary);
}
@media (forced-colors: none) {
.box-form input[type="radio"] {
appearance: none;
box-sizing: border-box;
border: var(--wt-field-line-width-active) solid var(--wt-color-field-line);
border-radius: 50%;
}
.box-form input[type="radio"]:checked {
border: calc(var(--wt-space-2) - var(--wt-field-line-width-active)) solid var(--wt-color-primary);
background-color: var(--wt-color-paper);
}
}
.box-form input:is([type="checkbox"], [type="radio"]):focus-visible {
outline: var(--wt-focus-ring);
outline-offset: var(--wt-focus-offset);
}
.box-form .required { color: var(--wt-color-danger); }
.box-form [id$="-error"] {
color: var(--wt-color-danger);
font-size: var(--wt-font-size-sm);
overflow-wrap: anywhere;
}
.box-form [id$="-error"] { margin-top: var(--wt-space-1); }
.box-form button { margin-top: var(--wt-space-4); }
.box-form.recovery-actions, .box-form .recovery-actions { display: flex; flex-wrap: wrap; gap: var(--wt-space-3); margin-block-start: var(--wt-space-4); }
.recovery-actions button { margin-top: 0; }
@media (forced-colors: active) {
.box-form input:not([type="checkbox"], [type="hidden"], [type="radio"]) { border-bottom: var(--wt-field-line-width) solid CanvasText; }
.box-form input[aria-invalid="true"]:not([type="checkbox"], [type="radio"]) { border-bottom-width: var(--wt-field-line-width-active); }
.box-form input:not([type="checkbox"], [type="hidden"], [type="radio"]):focus,
.box-form input[aria-invalid="true"]:not([type="checkbox"], [type="radio"]):focus-visible { outline: var(--wt-field-line-width-active) solid Highlight; }
}
${FORM_MESSAGE_STYLE}
/* The line's own 12 px below replaces the space above a button or a row of them. */
.form-message + p > button,
.form-message + form > button,
.form-message + .recovery-actions { margin-block-start: 0; }`;

/** A form's one line about a failed request, drawn above its buttons: the sign, then `words`. */
export function formLine(words: string, id?: string): string {
  const named = id === undefined ? "" : ` id="${escapeHtml(id)}"`;
  return `<p${named} class="form-message" role="alert">${dangerIconMarkup("warning")}<span>${escapeHtml(words)}</span></p>`;
}

/** The standalone box page; `head` (escaped HTML) goes in `<head>`. */
export function renderBoxPage(
  lang: string,
  title: string,
  body: string,
  extraStyle = "",
  {
    head = "",
    documentTitle = `${title} · Waitron`,
    header = "",
    bodyAttributes = "",
    bodyEnd = "",
    savedTheme = true,
  } = {},
): string {
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
${head}<title>${escapeHtml(documentTitle)}</title>
<style>${BOX_PAGE_STYLE}${extraStyle}</style>
${savedTheme ? `<script>${THEME_SCRIPT}</script>\n` : ""}${extraStyle.includes(BOX_FORM_STYLE) ? FORM_SCRIPT_TAG : ""}</head>
<body${bodyAttributes}>
<main>
<header class="box-page-header"><div class="logo">${TRUST_PAGE_LOGO_SVG}</div>${header}</header>
${body}
</main>${bodyEnd}
</body>
</html>`;
}

export function pageLanguage<T extends object>(
  words: T,
  requested: string,
  fallback: keyof T & string,
) {
  return Object.hasOwn(words, requested) ? (requested as keyof T & string) : fallback;
}

export function boxLanguage(locale: WaitingUiLocale) {
  return locale === "en-GB" ? "en" : locale === "es-ES" ? "es" : locale;
}

/** `renderBoxPage` for a page read in a sign-in locale. */
export function renderLogoBoxPage(
  locale: WaitingUiLocale,
  title: string,
  body: string,
  extraStyle = "",
  head = "",
): string {
  const lang = boxLanguage(locale);
  return renderBoxPage(lang, title, body, extraStyle, { head });
}

export const BOX_LANGUAGE = "box-language";
export const BOX_LANGUAGES = [...SUPPORTED_LOCALES].sort((a, b) => a.code.localeCompare(b.code));

export function boxMessageLocale(c: Context): SupportedLocale {
  const choice = c.req.query(BOX_LANGUAGE);
  const requested = isSupportedLocale(choice)
    ? choice
    : resolveLoginLocale(c.req.header("Accept-Language"), FALLBACK_LOCALE);
  return messageLocale(requested);
}

function messageLocale(requested: SupportedLocale): SupportedLocale {
  return Object.hasOwn(WAITING_PAGE_WORDS, requested) ? requested : "en-GB";
}

export interface BoxMessage {
  title: string;
  body: string;
  style?: string;
}
const messageBody = ({ title, body }: BoxMessage) => `<h1>${escapeHtml(title)}</h1>\n${body}`;
export const languageLabel = (locale: WaitingUiLocale) =>
  locale === "en-GB" ? "Language" : locale === "eu-ES" ? "Hizkuntza" : "Idioma";

// Swapping a recorded answer stays in this document, since requesting it again would replay a POST.
const SWITCH_ANSWER = `<script>
const answerFor = lang => document.getElementById("answer-" + lang).content;
const nav = document.querySelector(".box-languages");
const languages = nav.querySelectorAll("button");
for (const button of languages) button.addEventListener("click", () => {
  const previous = nav.querySelector('button[aria-pressed="true"]');
  if (button === previous) return;
  const shown = document.querySelector("#box-answer");
  shown.replaceWith(answerFor(button.lang).firstElementChild);
  answerFor(previous.lang).append(shown);
  document.documentElement.lang = button.dataset.answerLang ?? button.lang;
  nav.setAttribute("aria-label", button.dataset.navLabel);
  document.title = document.querySelector("#box-answer h1").textContent;
  for (const choice of languages) choice.setAttribute("aria-pressed", String(choice === button));
});
</script>`;

// The locale travels in the action URL so the POST keeps its existing body and validation.
const POST_LANGUAGE = `<script>
document.addEventListener("submit", ({ target: form }) => {
  if (form.method !== "post") return;
  const action = new URL(form.action);
  action.searchParams.set("${BOX_LANGUAGE}", document.documentElement.lang);
  form.action = action.href;
});
</script>`;

const OWN_ADDRESS = `<script>history.replaceState(null, "", "/")</script>`;

export function boxLanguageRow(locale: WaitingUiLocale, links?: URLSearchParams): string {
  const languages = BOX_LANGUAGES.map(({ code: lang, label }) => {
    const active = lang === locale;
    if (!links) {
      const language = messageLocale(lang);
      const fallback = language === lang ? "" : ' data-answer-lang="' + language + '"';
      return `<button type="button" lang="${lang}" data-nav-label="${languageLabel(language)}"${fallback} aria-pressed="${active}">${label}</button>`;
    }
    if (active) return `<span lang="${lang}">${label}</span>`;
    const params = new URLSearchParams(links);
    params.set(BOX_LANGUAGE, lang);
    return `<a lang="${lang}" hreflang="${lang}" href="?${escapeHtml(params.toString())}">${label}</a>`;
  });
  return `<nav class="box-languages" aria-label="${languageLabel(locale)}">${languages.join("")}</nav>`;
}

export function renderBoxMessage(
  locale: WaitingUiLocale,
  message: BoxMessage,
  choice: URLSearchParams | ReadonlyMap<SupportedLocale, BoxMessage>,
  head = "",
): string {
  const links = choice instanceof URLSearchParams;
  const body = links
    ? messageBody(message)
    : `<div id="box-answer">${messageBody(message)}</div>${BOX_LANGUAGES.map(({ code }) => {
        const answer = choice.get(code);
        return `<template id="answer-${code}">${answer ? `<div id="box-answer">${messageBody(answer)}</div>` : ""}</template>`;
      }).join("")}${SWITCH_ANSWER}`;
  return renderBoxPage(locale, message.title, body, message.style, {
    head: POST_LANGUAGE + head,
    documentTitle: message.title,
    header: boxLanguageRow(locale, links ? choice : undefined),
  });
}

/** Once `finished`, a reload opens "/" instead of sending the form again. */
export async function renderBoxFormAnswer(
  locale: SupportedLocale,
  message: (locale: SupportedLocale) => BoxMessage | Promise<BoxMessage>,
  finished = false,
): Promise<string> {
  locale = messageLocale(locale);
  const current = await message(locale);
  const alternatives = new Map<SupportedLocale, BoxMessage>();
  for (const { code } of BOX_LANGUAGES) {
    if (code !== locale) alternatives.set(code, await message(messageLocale(code)));
  }
  return renderBoxMessage(locale, current, alternatives, finished ? OWN_ADDRESS : "");
}

/** The answer to a finished form, naming what was asked for and that it is done. */
export const finishedPage =
  (words: Record<SupportedLocale, { move: string; done: string }>) => (locale: SupportedLocale) =>
    renderBoxFormAnswer(
      locale,
      (lang) => ({ title: words[lang].move, body: `<p>${escapeHtml(words[lang].done)}</p>` }),
      true,
    );

export function boxPageAnswer(
  c: Context,
  html: string,
  status: 200 | 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503,
  cache: "no-cache" | "no-store" = "no-cache",
  scripts?: BoxPageScripts,
): Response {
  const pageScripts = html.includes(FORM_SCRIPT_TAG)
    ? {
        ...scripts,
        connectSelf: scripts?.connectSelf ?? false,
        inline: [...(scripts?.inline ?? []), FORM_SCRIPT],
      }
    : scripts;
  return c.html(html, status, {
    "Cache-Control": cache,
    "Content-Security-Policy": pageScripts === undefined ? CSP : policy(pageScripts),
  });
}

function notFound(c: Context, lang: GuideLanguage): Response {
  const text = GUIDE_FRAME_WORDS[lang];
  const links = GUIDE_PAGES.map(
    (name) => `<li><a href="/help/${lang}/${name}">${escapeHtml(text.names[name])}</a></li>`,
  ).join("");
  const body = `<p class="trail">${escapeHtml(text.trail)}</p>
<h1>${escapeHtml(text.notFoundTitle)}</h1>
<p>${escapeHtml(text.notFound)}</p>
<ul>${links}</ul>`;
  return boxPageAnswer(c, renderBoxPage(lang, text.notFoundTitle, body), 404);
}

function broken(c: Context, lang: GuideLanguage): Response {
  const text = GUIDE_FRAME_WORDS[lang];
  const body = `<p class="trail">${escapeHtml(text.trail)}</p>
<h1>${escapeHtml(text.brokenTitle)}</h1>
<p>${escapeHtml(text.broken)}</p>`;
  return boxPageAnswer(c, renderBoxPage(lang, text.brokenTitle, body), 500);
}

export function mountGuidePages(app: Hono, deps: GuidePagesDeps, log: Logger): void {
  const root = deps.root ?? guideRoot();

  app.get("/help/:lang/:page", (c) => {
    const requestedLang = c.req.param("lang");
    const requestedPage = c.req.param("page");
    // The file read below uses these list strings, never the request's.
    const lang = GUIDE_LANGUAGES.find((candidate) => candidate === requestedLang);
    const name = GUIDE_PAGES.find((candidate) => candidate === requestedPage);
    if (lang === undefined || name === undefined) {
      return notFound(c, lang ?? "en");
    }

    let shownLang: GuideLanguage = lang;
    let notice = "";
    let markdown;
    try {
      markdown = readGuide(root, lang, name);
      if (markdown === undefined && lang !== "en") {
        shownLang = "en";
        notice = `<p class="notice" lang="${lang}">${escapeHtml(GUIDE_FRAME_WORDS[lang].missingTwin)}</p>\n`;
        markdown = readGuide(root, "en", name);
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      log("error", "guide.read_failed", { lang: shownLang, page: name, code });
      return broken(c, lang);
    }
    if (markdown === undefined) {
      log("error", "guide.page_missing", { lang: shownLang, page: name });
      return broken(c, lang);
    }

    let rendered;
    try {
      rendered = renderGuide(markdown, GUIDE_PAGES);
    } catch {
      log("error", "guide.render_failed", { lang: shownLang, page: name });
      return broken(c, lang);
    }

    const shownText = GUIDE_FRAME_WORDS[shownLang];
    const body = `<p class="trail">${escapeHtml(shownText.trail)} › ${escapeHtml(shownText.names[name])}</p>
${notice}${rendered.html}`;
    return boxPageAnswer(c, renderBoxPage(shownLang, rendered.title, body), 200);
  });

  app.get("/help/*", (c) => {
    const first = c.req.path.split("/")[2];
    return notFound(c, GUIDE_LANGUAGES.find((candidate) => candidate === first) ?? "en");
  });
}
