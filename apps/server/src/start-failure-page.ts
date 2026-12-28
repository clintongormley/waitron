import type { SupportedLocale } from "@waitron/shared";
import {
  BOX_FORM_STYLE,
  BOX_LANGUAGE,
  BOX_LANGUAGES,
  boxLanguageChoices,
  languageLabel,
  messageBody,
  renderBoxPage,
  type BoxMessage,
} from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import type { OtherBoxWay } from "./start-failure-cause.js";
import { START_FAILURE_CAUSE_WORDS, START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import { GUIDE_THEME_KEY } from "./page-theme.js";
import { WAITING_HEADER } from "./waiting-page.js";

const icon = (path: string) =>
  `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path fill-rule='evenodd' d='${path}'/></svg>")`;
const LIGHT_ICON = icon(
  "M8 5a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z M7.25 .5h1.5V3h-1.5Z M7.25 13h1.5v2.5h-1.5Z M.5 7.25H3v1.5H.5Z M13 7.25h2.5v1.5H13Z M11.78 10.72 13.27 12.21 12.21 13.27 10.72 11.78Z M4.22 5.28 2.73 3.79 3.79 2.73 5.28 4.22Z M11.78 5.28 13.27 3.79 12.21 2.73 10.72 4.22Z M4.22 10.72 2.73 12.21 3.79 13.27 5.28 11.78Z",
);
const DARK_ICON = icon("M6.82 1.61A6.5 6.5 0 1 0 14.39 9.18A5.5 5.5 0 0 1 6.82 1.61Z");
const CHECK_ICON = icon(
  "M3.95 7.72 6.33 10.1 12.05 4.38a.87.87 0 1 1 1.24 1.24l-6.34 6.33a.87.87 0 0 1-1.24 0l-3-3a.87.87 0 0 1 1.24-1.23Z",
);
const DEVICE_ICON = icon(
  "M8 1a7 7 0 1 1 0 14A7 7 0 1 1 8 1Z M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11Z M8 2.5v11a5.5 5.5 0 0 1 0-11Z",
);
const ARROW_ICON = icon("M5.47 4.03 6.53 2.97 11.56 8 6.53 13.03 5.47 11.97 9.44 8Z");
const CHEVRON_ICON = icon("M2 4L8 10L14 4L14 6.8L8 12.8L2 6.8Z");

/** The card and header of setup's own pages (`apps/setup/src/setup-app.ts`), for this page alone. */
const FRAME_STYLE = `
*, *::before, *::after { box-sizing: border-box; }
body { display: flow-root; padding: 0; line-height: normal; }
main {
width: min(704px, calc(100% - 2 * clamp(var(--wt-space-1), 5vw - var(--wt-space-4), var(--wt-space-5))));
max-inline-size: none;
margin: var(--wt-space-5) auto;
padding: var(--wt-space-5) clamp(var(--wt-space-3), 3vw, var(--wt-space-5));
border-radius: var(--wt-radius-lg);
background: var(--wt-color-surface-raised);
}
h1 { margin: 15px 0; }
.box-page-header:has(.controls) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--wt-space-3); margin: 0; padding: 0; border: 0; }
.logo { flex: 1 0 160px; max-width: 216px; }
.box-page-header .logo svg { width: 100%; }
.controls { margin-inline-start: auto; display: flex; align-items: center; gap: var(--wt-space-1); }
.quiet, .menu > summary {
display: inline-flex;
align-items: center;
justify-content: center;
gap: var(--wt-space-2);
min-width: var(--wt-tap-min);
min-height: var(--wt-tap-min);
padding: var(--wt-space-2) var(--wt-space-4);
border: 1px solid transparent;
border-radius: var(--wt-radius-md);
color: var(--wt-color-text);
font-weight: var(--wt-font-weight-bold);
text-decoration: none;
cursor: pointer;
}
.quiet:hover, .menu > summary:hover { border-color: var(--wt-color-primary-text); }
.box-languages { font-size: inherit; }
.menu { position: relative; }
.menu > summary { list-style: none; border-color: var(--wt-color-border); background: var(--wt-color-surface); }
.menu > summary::-webkit-details-marker { display: none; }
.menu > summary:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
.menu > div {
position: absolute;
inset-inline-end: 0;
top: calc(100% + var(--wt-space-1));
z-index: 1;
padding: var(--wt-space-1);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-md);
background: var(--wt-color-surface);
box-shadow: var(--wt-shadow-2);
}
.menu > div > * {
display: flex;
align-items: center;
gap: var(--wt-space-3);
width: 100%;
min-height: var(--wt-tap-min);
padding: 0 var(--wt-space-4) 0 var(--wt-space-3);
border: 0;
background: transparent;
color: var(--wt-color-text);
font: inherit;
text-decoration: none;
white-space: nowrap;
cursor: pointer;
}
.menu > div > * + * { border-block-start: var(--wt-field-line-width) solid var(--wt-color-border); }
.menu > div > *::before { content: ""; visibility: hidden; --icon: ${CHECK_ICON}; }
.menu > div > :is(span, [aria-pressed="true"])::before { visibility: visible; }
.menu > div > :is(span, [aria-pressed="true"]) { background: var(--wt-color-surface-lifted); }
.menu > div > *:hover { background: var(--wt-color-field-fill); }
.menu > div > *:focus-visible { outline: var(--wt-focus-ring); outline-offset: calc(-1 * var(--wt-focus-offset)); }
.icon, .menu > div > *::before { flex: none; inline-size: 18px; block-size: 18px; background: currentColor; mask: var(--icon) center / contain no-repeat; }
.menu > div > *::before { background: var(--wt-color-primary); }
.theme-menu { --icon: ${DEVICE_ICON}; }
:root[data-theme="light"] .theme-menu summary, [data-theme-choice="light"] { --icon: ${LIGHT_ICON}; }
:root[data-theme="dark"] .theme-menu summary, [data-theme-choice="dark"] { --icon: ${DARK_ICON}; }
.menu > div .icon { inline-size: 14px; block-size: 14px; color: var(--wt-color-text-muted); }
.icon.chevron { inline-size: 12px; block-size: 12px; --icon: ${CHEVRON_ICON}; }
.rows { margin-block-start: var(--wt-space-5); }
.row { display: flex; align-items: center; gap: var(--wt-space-3); min-height: var(--wt-tap-min); padding: var(--wt-space-3) var(--wt-space-4); border: 1px solid var(--wt-color-border); border-bottom-width: 0; background: var(--wt-color-surface); color: var(--wt-color-text); text-decoration: none; }
.row:first-child { border-start-start-radius: var(--wt-radius-lg); border-start-end-radius: var(--wt-radius-lg); }
.row:last-child { border-bottom-width: 1px; border-end-start-radius: var(--wt-radius-lg); border-end-end-radius: var(--wt-radius-lg); }
.row:hover { background: var(--wt-color-surface-lifted); }
.row:focus-visible { position: relative; outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
.row > span:first-child { flex: 1; display: grid; gap: var(--wt-space-1); min-width: 0; }
.row small { color: var(--wt-color-text-muted); font-size: var(--wt-font-size-sm); }
.row .icon { color: var(--wt-color-text-muted); --icon: ${ARROW_ICON}; }
.code { display: none; }
.line { margin: var(--wt-space-3) 0 0; max-width: 65ch; }
form[action^="/recovery-api/retry"] { margin-block-start: var(--wt-space-4); }
form[action^="/recovery-api/retry"] button, .form-message + form[action^="/recovery-api/retry"] { margin: 0; }
.form-message:has(+ form[action^="/recovery-api/retry"]) { margin-block-end: var(--wt-space-3); }
.line:empty { margin: 0; }
.spinner { display: inline-block; inline-size: var(--wt-font-size-md); block-size: var(--wt-font-size-md); margin-inline-end: var(--wt-space-2); vertical-align: middle; border: calc(var(--wt-space-1) / 2) solid currentColor; border-right-color: transparent; border-radius: 50%; animation: wt-spin 0.8s linear infinite; }
@keyframes wt-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
h2 { margin: var(--wt-space-5) 0 var(--wt-space-2); }
h2 + .rows { margin-block-start: var(--wt-space-3); }
h2 + .line { margin-block-start: 0; }
.sizes { display: grid; grid-template-columns: auto max-content; justify-content: start; align-items: start; gap: var(--wt-space-2) var(--wt-space-4); margin: var(--wt-space-3) 0; }
.sizes dt { color: var(--wt-color-text-muted); }
.sizes dd { margin: 0; font-variant-numeric: tabular-nums; }
.steps { margin: var(--wt-space-3) 0 0; padding-inline-start: var(--wt-space-5); display: grid; gap: var(--wt-space-2); }
.box-form:has(.field) { max-width: none; }
.box-form .field { position: relative; margin-block-start: var(--wt-space-4); }
.box-form .field label { position: absolute; inset-inline: var(--wt-space-3); top: var(--wt-space-2); margin: 0; }
.box-form .field input[required] { min-height: var(--wt-field-height); padding: var(--wt-space-5) var(--wt-space-3) var(--wt-space-2); }
.box-form .field:has([aria-invalid]) label { color: var(--wt-color-danger); }
.foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: end; gap: var(--wt-space-2); }
.foot, .box-form .field + .recovery-actions, setup-recovery-reset wt-form-actions { margin-block-start: 25px; }
.foot, .box-form .field + .recovery-actions { margin-block-end: var(--wt-space-2); }
.foot .quiet { margin-inline-end: auto; }
@media (max-width: 640px) {
.logo { flex-grow: 0; }
.report { order: 1; flex-basis: 100%; }
.name { display: none; }
.code { display: inline; }
}
@media (forced-colors: active) {
.icon, .menu > div > *::before { forced-color-adjust: none; background: CanvasText; }
.spinner { forced-color-adjust: none; border-color: CanvasText transparent transparent; }
}`;

const hideWithoutScripts = (part: string) =>
  `<noscript><style>${part} { display: none; }</style></noscript>`;

export const REPORT_ASK_MS = 3000;
/** Names the start that answers, as the page's own `waitron-start` names the one that drew it. */
export const START_HEADER = "X-Waitron-Recovery";

// Changing the language of a form's answer stays in this document: asking for it again would send
// the form again.
const MENU_SCRIPT = `<script>(() => {
const root = document.documentElement;
const mark = () => {
  const summary = document.querySelector(".theme-menu summary");
  for (const button of document.querySelectorAll("[data-theme-choice]")) {
    const chosen = button.dataset.themeChoice === (root.dataset.theme ?? "device");
    button.setAttribute("aria-pressed", String(chosen));
    if (chosen) summary.setAttribute("aria-label", summary.dataset.name + ": " + button.textContent);
  }
};
const close = menu => {
  menu.open = false;
  menu.querySelector("summary").focus();
};
const chooseTheme = choice => {
  if (choice === "device") delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === "device") localStorage.removeItem("${GUIDE_THEME_KEY}");
    else localStorage.setItem("${GUIDE_THEME_KEY}", choice);
  } catch {}
};
const chooseLanguage = lang => {
  const answer = lang => document.getElementById("answer-" + lang).content;
  const previous = document.querySelector('.box-languages [aria-pressed="true"]').lang;
  if (lang === previous) return;
  for (const part of [".report", ".controls", "#box-answer"]) {
    const shown = document.querySelector(part);
    shown.replaceWith(answer(lang).querySelector(part));
    answer(previous).append(shown);
  }
  root.lang = lang;
  document.title = document.querySelector("h1").textContent;
  document.querySelector(".box-languages summary").focus();
};
document.addEventListener("click", ({ target }) => {
  for (const menu of document.querySelectorAll(".menu[open]"))
    if (!menu.contains(target)) menu.open = false;
  const choice = target.closest(".menu button");
  if (!choice) return;
  close(choice.closest(".menu"));
  if (choice.dataset.themeChoice) chooseTheme(choice.dataset.themeChoice);
  else chooseLanguage(choice.lang);
  mark();
});
document.addEventListener("keydown", ({ key }) => {
  const menu = key === "Escape" && document.querySelector(".menu[open]");
  if (menu) close(menu);
});
mark();
const slow = document.querySelector("[data-slow]");
if (slow) setTimeout(() => slow.append(slow.dataset.slow), 60000);
const start = document.querySelector('meta[name="waitron-start"]').content;
const ask = (path, accept) =>
  fetch(path, { cache: "no-store", headers: { accept }, signal: AbortSignal.timeout(5000) });
const held = () =>
  document.querySelector('setup-recovery-reset [role="status"]') ||
  [...document.querySelectorAll('input[type=password], wt-input')].some(({ value }) => value);
// It opens the page again only when another start answers: each visit puts off the box's next start.
const look = async () => {
  const line = document.querySelector("[data-report]");
  const language = "?${BOX_LANGUAGE}=" + root.lang;
  try {
    const answer = await ask("/recovery-api/report-sent" + language, "text/html");
    const answering = answer.headers.get("${START_HEADER}");
    if (answering === start) {
      const sentence = answer.status === 200 && line && (await answer.text());
      if (sentence) {
        delete line.dataset.report;
        line.textContent = (line.textContent + " " + sentence).trim();
      }
    } else if (answer.status < 500 || answer.headers.has("${WAITING_HEADER}")) {
      // Only the box's own browser finds its screen; the accept keeps setup from sending others on.
      const screen = !answering && (await ask("/box-screen", "*/*")).ok;
      const recover = slow && !answering && new URLSearchParams(location.search).has("recover");
      if (!held()) return location.replace(screen ? "/box-screen" : recover ? location.href : "/" + language);
    }
  } catch {}
  setTimeout(look, ${REPORT_ASK_MS});
};
setTimeout(look, ${REPORT_ASK_MS});
})();</script>`;

export const REPORT_QUERY = "report";
export const address = (locale: SupportedLocale, links?: URLSearchParams, query = {}) => {
  const asked = { [BOX_LANGUAGE]: locale, ...Object.fromEntries(links ?? []), ...query };
  return escapeHtml(`/?${new URLSearchParams(asked)}`);
};

/** A choice below Try again; `query` opens its own page. */
export type ChoiceRow = { query: string; name: string; detail: string };
export const choiceRows = (locale: SupportedLocale, rows: readonly ChoiceRow[]) =>
  rows.length === 0
    ? ""
    : `<div class="rows">${rows
        .map(
          ({ query, name, detail }) =>
            `<a class="row" href="${address(locale, undefined, { [query]: "" })}"><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(detail)}</small></span><span class="icon"></span></a>`,
        )
        .join("")}</div>\n`;

export const otherBoxSections = (ways: readonly OtherBoxWay[]) =>
  ways
    .map(({ title, line, steps, join }) => {
      const shown = (step: string) =>
        escapeHtml(step).replace("{join}", `<strong>${escapeHtml(join)}</strong>`);
      return `<h2>${escapeHtml(title)}</h2>
${line ? `<p class="line">${escapeHtml(line)}</p>\n` : ""}<ol class="steps">${steps.map((step) => `<li>${shown(step)}</li>`).join("")}</ol>\n`;
    })
    .join("");

/** The language is in each form's address, so that its answer keeps it without scripts. */
const bodyIn = (locale: SupportedLocale, message: BoxMessage) =>
  messageBody(message).replace(
    /(<form method="post" action="[^"?]+)(\?)?/g,
    (_, action: string, query: string | undefined) =>
      `${action}?${BOX_LANGUAGE}=${locale}${query ? "&amp;" : ""}`,
  );

/** `links`: the open address, when it can be asked for again in another language. */
function controls(locale: SupportedLocale, links?: URLSearchParams): string {
  const words = START_FAILURE_FRAME_WORDS[locale];
  const name = BOX_LANGUAGES.find(({ code }) => code === locale)!.label;
  const code = locale === "ca-ES-valencia" ? "VA" : locale.split("-")[0]!.toUpperCase();
  const themes = (["light", "dark", "device"] as const).map(
    (choice) =>
      `<button type="button" data-theme-choice="${choice}"><span class="icon"></span>${escapeHtml(words[choice])}</button>`,
  );
  return `<div class="report"><a class="quiet" href="${address(locale, links, { [REPORT_QUERY]: "" })}">${escapeHtml(words.report)}</a></div>
<div class="controls"><a class="quiet" href="/legal/declaration" aria-label="${escapeHtml(words.about)}"><span aria-hidden="true">ⓘ</span></a>
<details class="menu theme-menu"><summary data-name="${escapeHtml(words.theme)}"><span class="icon"></span></summary><div>${themes.join("")}</div></details>
<nav class="box-languages" aria-label="${languageLabel(locale)}"><details class="menu"><summary aria-label="${code} ${name}"><span class="name">${name}</span><span class="code">${code}</span><span class="icon chevron"></span></summary><div>${boxLanguageChoices(locale, links)}</div></details></nav></div>`;
}

function renderFrame(
  locale: SupportedLocale,
  { title, style = "" }: BoxMessage,
  body: string,
  links?: URLSearchParams,
  head = "",
): string {
  return renderBoxPage(locale, title, body, BOX_FORM_STYLE + FRAME_STYLE + style, {
    head: hideWithoutScripts(".theme-menu") + head,
    documentTitle: title,
    header: controls(locale, links),
    bodyEnd: MENU_SCRIPT,
  });
}

/** The page a box shows when Waitron did not start; `links` keeps its address across languages. */
export function renderStartFailurePage(
  locale: SupportedLocale,
  message: BoxMessage,
  links: URLSearchParams,
): string {
  return renderFrame(locale, message, bodyIn(locale, message), links);
}

/** The page the header's Report a problem opens; Back returns to the page `links` names. */
export function reportMessage(locale: SupportedLocale, links: URLSearchParams): BoxMessage {
  const words = START_FAILURE_FRAME_WORDS[locale];
  return {
    title: words.report,
    body: `<p class="line">${escapeHtml(words.reportSaved)}</p>
<div class="foot"><a class="quiet" href="${address(locale, links)}">${escapeHtml(words.back)}</a><a class="box-button" href="/recovery-api/report">${escapeHtml(words.download)}</a></div>`,
  };
}

export async function renderBoxFormAnswer(
  locale: SupportedLocale,
  message: (locale: SupportedLocale) => BoxMessage | Promise<BoxMessage>,
): Promise<string> {
  const answer = (lang: SupportedLocale, shown: BoxMessage) =>
    `<div id="box-answer">${bodyIn(lang, shown)}</div>`;
  const current = await message(locale);
  let body = answer(locale, current);
  for (const { code } of BOX_LANGUAGES) {
    const other = code === locale ? "" : controls(code) + answer(code, await message(code));
    body += `<template id="answer-${code}">${other}</template>`;
  }
  const head = hideWithoutScripts("nav.box-languages");
  return renderFrame(locale, current, body, undefined, head);
}

/** A reload must not submit the form again. */
export function restartingPage(locale: SupportedLocale, recover = false): string {
  const home = recover ? `/?recover=backup&${BOX_LANGUAGE}=${locale}` : "/";
  const ownAddress = `<script>history.replaceState(null, "", "${home}")</script>`;
  const { restartTitle: title, restartSlow } = START_FAILURE_CAUSE_WORDS[locale];
  const body = `<p class="line" role="status" data-slow="${escapeHtml(restartSlow)}"><span class="spinner"></span></p>`;
  const style = ".report, .controls > a, nav.box-languages { display: none; }";
  const message = { title, body, style };
  return renderFrame(locale, message, messageBody(message), undefined, ownAddress);
}
