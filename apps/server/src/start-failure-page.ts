import { guideRoot, readGuide, GUIDE_PAGES, type GUIDE_LANGUAGES } from "./guide-catalogue.js";
import { renderGuide } from "./guide-markdown.js";
import { GUIDE_FRAME_WORDS } from "./i18n/guide-pages.js";
import { startFailureDetails, type FailureReportDeps } from "./start-failure-report.js";
import { BOOT_INCOMPLETE } from "./i18n/recovery-page.js";
import {
  guideLanguage,
  formatAbsoluteDate,
  formatAbsoluteTime,
  formatBytes,
  formatDayAndMonth,
  formatRelativeDay,
  type SupportedLocale,
} from "@waitron/shared";
import {
  BOX_FORM_STYLE,
  BOX_LANGUAGE,
  BOX_LANGUAGES,
  boxLanguageChoices,
  formLine,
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
main:not(:has(#guide:not([hidden]))) > .box-page-header:has(.controls) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--wt-space-3); margin: 0; padding: 0; border: 0; }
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
.steps .box-button { margin: var(--wt-space-2) 0 0; max-width: 100%; }
.box-button .new-tab { flex: none; width: var(--wt-font-size-lg); height: var(--wt-font-size-lg); margin-inline-start: var(--wt-space-2); fill: var(--wt-color-text-muted); }
main:has(#guide:not([hidden])) > :not(header, #guide),
main:has(#guide:not([hidden])) header > :not(.logo) { display: none; }
main:has(#guide:not([hidden])) { line-height: 1.5; background: var(--wt-color-surface); }
#guide ol { padding-inline-start: var(--wt-space-5); }
#guide li + li { margin-block-start: var(--wt-space-2); }
#guide .foot { position: sticky; bottom: 0; background: var(--wt-color-surface); border-block-start: 1px solid var(--wt-color-border); padding: var(--wt-space-3); }
#guide button { background: transparent; padding-inline: var(--wt-space-2); margin-inline-start: calc(-1 * var(--wt-space-2)); font-size: inherit; }
.steps .after { display: block; margin-block-start: var(--wt-space-2); }
.steps { margin: var(--wt-space-3) 0 0; padding-inline-start: var(--wt-space-5); display: grid; gap: var(--wt-space-3); }
h2 + .sizes { margin-block-start: var(--wt-space-2); }
.box-form:has(.field) { max-width: none; }
.box-form .field { position: relative; margin-block-start: var(--wt-space-4); }
.box-form .field label { position: absolute; inset-inline: var(--wt-space-3); top: var(--wt-space-2); margin: 0; }
.box-form .field input[required] { min-height: var(--wt-field-height); padding: var(--wt-space-5) var(--wt-space-3) var(--wt-space-2); }
.box-form .field:has([aria-invalid]) label { color: var(--wt-color-danger); }
.foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: end; gap: var(--wt-space-2); }
.foot, .box-form .field + .recovery-actions, setup-recovery-reset wt-form-actions { margin-block-start: 25px; }
.foot, .box-form .field + .recovery-actions { margin-block-end: var(--wt-space-2); }
.foot button { margin-top: 0; }
.foot .quiet { margin-inline-end: auto; }
@media (max-width: 640px) {
.logo { flex-grow: 0; }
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

const DETAILS_STYLE = `:root { --wt-font-family-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.sent { color: var(--wt-color-text-muted); font-size: var(--wt-font-size-sm); }
.more { margin-block-start: var(--wt-space-5); }
:is(.more, .details .foot) .quiet { padding-inline: var(--wt-space-2); margin-inline-start: calc(-1 * var(--wt-space-2) - 1px); }
.more .icon { inline-size: 16px; block-size: 16px; color: var(--wt-color-text-muted); --icon: ${ARROW_ICON}; }
.said + .line { margin-block-start: 0; }
.said { margin: 0 0 var(--wt-space-2); font-weight: var(--wt-font-weight-bold); }
.facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--wt-space-2) var(--wt-space-4); margin: var(--wt-space-4) 0 0; }
.facts div { display: contents; }
.facts dt { color: var(--wt-color-text-muted); }
.facts dd { margin: 0; overflow-wrap: anywhere; font-weight: var(--wt-font-weight-bold); }
.facts code { padding: 0; border: 0; background: none; font-family: var(--wt-font-family-mono); font-size: var(--wt-font-size-sm); font-weight: var(--wt-font-weight-bold); }
.why { margin: 0; text-wrap: wrap; white-space: pre-wrap; overflow-wrap: anywhere; padding: var(--wt-space-3); border-radius: var(--wt-radius-md); background: var(--wt-color-surface-sunken); font-family: var(--wt-font-family-mono); font-size: var(--wt-font-size-sm); }
.log { list-style: none; margin: var(--wt-space-3) 0 0; padding: var(--wt-space-2); background: var(--wt-color-surface); border: 1px solid var(--wt-color-border); border-radius: var(--wt-radius-md); font-family: var(--wt-font-family-mono); font-size: var(--wt-font-size-sm); }
.log li { padding-block: var(--wt-space-1); overflow-wrap: anywhere; white-space: pre-wrap; }
.log li + li { border-block-start: 1px solid var(--wt-color-border); }
.log .none { display: block; text-align: center; color: var(--wt-color-text-muted); font-family: var(--wt-font-family); font-size: var(--wt-font-size-md); }
.log time, .log .level { white-space: nowrap; }
.log b { font-weight: var(--wt-font-weight-bold); }
.log :is(.debug, .trace) { color: var(--wt-color-text-muted); }
.log :is(.error, .fatal) { color: var(--wt-color-danger); }
.log .warn { color: var(--wt-color-primary-text); }
@media (min-width: 1200px) {
main:has(.halves) { width: calc(100% - 2 * var(--wt-space-5)); }
.halves { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: var(--wt-space-6, 32px); font-size: var(--wt-font-size-lg); }
.halves :is(.why, .log, code, .sent) { font-size: var(--wt-font-size-md); }
main:has(.halves) h1 { font-size: calc(var(--wt-font-size-xl) * 1.35); }
.halves h2 { font-size: var(--wt-font-size-xl); }
.halves > div:last-child > h2 { margin-block-start: 0; }
}
.details .foot { display: block; position: sticky; bottom: 0; container-type: scroll-state; margin-block: var(--wt-space-4) calc(-1 * var(--wt-space-5)); margin-inline: calc(-1 * clamp(var(--wt-space-3), 3vw, var(--wt-space-5))); }
.details .foot .bar { display: flex; justify-content: space-between; align-items: center; padding: var(--wt-space-3) clamp(var(--wt-space-3), 3vw, var(--wt-space-5)); border-block-start: 1px solid transparent; border-end-start-radius: var(--wt-radius-lg); border-end-end-radius: var(--wt-radius-lg); background: var(--wt-color-surface-raised); }
@container scroll-state(stuck: bottom) { .details .foot .bar { border-block-start-color: var(--wt-color-border); } }`;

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
  for (const part of [".controls", "#box-answer"]) {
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
const details = document.querySelector(".details");
const now = new Date();
const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
for (const el of document.querySelectorAll("time[datetime]")) {
  const at = new Date(el.dateTime);
  const log = el.closest(".log");
  const local = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  const offset = local - Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  const days = log && at.getFullYear() === now.getFullYear() ? el.dataset.short : el.dataset.days;
  const day = log && local === today ? "" :
    log && today - local === 86400000 ? log.dataset.yesterday + " " :
    days.split("|")[1 + offset / 86400000] + " ";
  el.textContent = day + at.toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit", ...(log && {second:"2-digit"})});
}
const slow = document.querySelector("[data-slow]");
if (slow) setTimeout(() => slow.append(slow.dataset.slow), 60000);
const start = document.querySelector('meta[name="waitron-start"]').content;
const ask = (path, accept) =>
  fetch(path, { cache: "no-store", headers: { accept }, signal: AbortSignal.timeout(5000) });
const how = document.querySelector("[data-how]");
const guide = document.getElementById("guide");
if (how && guide) {
  const back = guide.querySelector("button");
  how.onclick = () => {
    guide.hidden = false;
    back.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };
  back.onclick = () => {
    guide.hidden = true;
    how.focus();
  };
}
const held = () =>
  (guide && !guide.hidden) ||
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
        line.textContent = line.dataset.received || (line.textContent + " " + sentence).trim();
      }
    } else if (answer.status < 500 || answer.headers.has("${WAITING_HEADER}")) {
      // Only the box's own browser finds its screen; the accept keeps setup from sending others on.
      const setup = !answering || answering.startsWith("setup-");
      const screen = setup && (await ask("/box-screen", "*/*")).ok;
      const recover = slow && setup && new URLSearchParams(location.search).has("recover");
      if (!held()) return location.replace(screen ? "/box-screen" : recover ? location.href : "/" + language + (details && answering ? "&report" : ""));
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

const newTab = `<svg class="new-tab" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 1.5h5.5V7H13V4.06L7.53 9.53 6.47 8.47 11.94 3H9ZM2 2h5v1.5H3.5v9h9V9H14v5H2Z"/></svg>`;

export const guideButton = (label: string, secondary = false) =>
  `<br><button type="button" class="box-button${secondary ? " secondary" : ""}" data-how>${escapeHtml(label)}</button>`;

function offlineGuide(locale: SupportedLocale): string {
  const lang = guideLanguage(locale) as (typeof GUIDE_LANGUAGES)[number];
  const words = GUIDE_FRAME_WORDS[lang];
  try {
    const source = readGuide(guideRoot(), lang, "another-box");
    if (!source) return "";
    const page = renderGuide(source, GUIDE_PAGES);
    return `<article id="guide" hidden lang="${lang}"><p class="trail">${escapeHtml(words.trail)} › ${escapeHtml(page.title)}</p>
${page.html}<div class="foot"><button class="quiet" type="button" lang="${locale}">${escapeHtml(START_FAILURE_FRAME_WORDS[locale].back)}</button></div></article>`;
  } catch {
    // A missing or unreadable guide must leave recovery available.
    return "";
  }
}

export const copyFact = ([label, time]: [string, string]) =>
  `<dl class="sizes"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(time)}</dd></dl>`;

export const otherBoxSections = (ways: readonly OtherBoxWay[]) =>
  ways
    .map(({ title, refusal, fact, line, hint, howTo, steps, join, link }) => {
      const shown = (step: string) => {
        const text = escapeHtml(step).replace("{join}", `<strong>${escapeHtml(join)}</strong>`);
        if (!link || !step.includes("{name}")) return text;
        const href = new URL("/handover/emergency", link.address).href;
        return (
          text.replace("{name}", `<strong>${escapeHtml(link.address.hostname)}</strong>`) +
          `<br><a class="box-button secondary" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(link.spoken)}">${escapeHtml(link.label)}${newTab}</a><span class="after">${escapeHtml(link.fallback)}</span>`
        );
      };
      return `<h2>${escapeHtml(title)}</h2>
${refusal ? formLine(refusal) : ""}${fact ? copyFact(fact) : ""}${[line, hint].map((text) => (text ? `<p class="line">${escapeHtml(text)}</p>\n` : "")).join("")}<ol class="steps">${steps.map((step, index) => `<li>${shown(step)}${howTo && index === 0 ? guideButton(howTo) : ""}</li>`).join("")}</ol>\n`;
    })
    .join("");

/** The language is in each form's address, so that its answer keeps it without scripts. */
const bodyIn = (locale: SupportedLocale, message: BoxMessage, links?: URLSearchParams) =>
  messageBody(message).replace(
    /(<form method="post" action="[^"?]+)(\?)?/g,
    (_, action: string, query: string | undefined) =>
      `${action}?${BOX_LANGUAGE}=${locale}${query ? "&amp;" : ""}`,
  ) +
  ("red" in message
    ? `<div class="more"><a class="quiet" href="${address(locale, links, { [REPORT_QUERY]: "" })}">${START_FAILURE_FRAME_WORDS[locale].report}<span class="icon"></span></a></div>`
    : "");

/** `links`: the open address, when it can be asked for again in another language. */
function controls(locale: SupportedLocale, links?: URLSearchParams): string {
  const words = START_FAILURE_FRAME_WORDS[locale];
  const name = BOX_LANGUAGES.find(({ code }) => code === locale)!.label;
  const code = locale === "ca-ES-valencia" ? "VA" : locale.split("-")[0]!.toUpperCase();
  const themes = (["light", "dark", "device"] as const).map(
    (choice) =>
      `<button type="button" data-theme-choice="${choice}"><span class="icon"></span>${escapeHtml(words[choice])}</button>`,
  );
  return `<div class="controls"><a class="quiet" href="/legal/declaration" aria-label="${escapeHtml(words.about)}"><span aria-hidden="true">ⓘ</span></a>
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
  const guide = body.includes("data-how") ? offlineGuide(locale) : "";
  return renderBoxPage(
    locale,
    title,
    body + guide,
    BOX_FORM_STYLE + FRAME_STYLE + DETAILS_STYLE + style,
    {
      head:
        hideWithoutScripts(".theme-menu, [data-how]") +
        (guide ? "" : "<style>[data-how] { display:none }</style>") +
        head,
      documentTitle: title,
      header: controls(locale, links),
      bodyEnd: MENU_SCRIPT,
    },
  );
}

/** The page a box shows when Waitron did not start; `links` keeps its address across languages. */
export function renderStartFailurePage(
  locale: SupportedLocale,
  message: BoxMessage,
  links: URLSearchParams,
): string {
  return renderFrame(locale, message, bodyIn(locale, message, links), links);
}

export async function reportMessage(
  locale: SupportedLocale,
  links: URLSearchParams,
  deps: FailureReportDeps,
  first: { title: string; red?: string | undefined },
  onBox: boolean,
): Promise<BoxMessage> {
  const w = START_FAILURE_FRAME_WORDS[locale];
  const { log, freeBytes, code, lastFailureAt, missing, altered, holder, version, unsent, sent } =
    await startFailureDetails(deps);
  const time = (at: string, seconds = false) => {
    const ms = Date.parse(at);
    if (!Number.isFinite(ms)) return escapeHtml(at);
    // The browser knows the local day, but may lack the language's month names.
    const dates = [-1, 0, 1].map((delta) => new Date(ms + delta * 86400000));
    const days = dates.map((date) => formatAbsoluteDate(date, locale, "UTC")).join("|");
    const short = seconds
      ? dates.map((date) => formatDayAndMonth(date.toISOString().slice(0, 10), locale)).join("|")
      : "";
    return `<time datetime="${escapeHtml(at)}" data-days="${escapeHtml(days)}" data-short="${escapeHtml(short)}">${formatAbsoluteTime(at, locale, { timeZone: "UTC", seconds })} UTC</time>`;
  };
  const fact = (key: string, value: string | null | undefined) =>
    value ? `<div><dt>${key}</dt><dd>${value}</dd></div>` : "";
  const facts = [
    fact(w.code, code && `<code>${escapeHtml(code).replace(/[._]/g, "$&<wbr>")}</code>`),
    fact(w.last, lastFailureAt && time(lastFailureAt)),
    fact(
      w.fails,
      deps.state.refused || deps.refusedAtStart || deps.uncounted
        ? ""
        : String(deps.state.failures),
    ),
    fact(w.free, freeBytes == null ? "" : formatBytes(freeBytes, locale)),
    fact(w.version, version && escapeHtml(version)),
    fact(w.missing, escapeHtml(missing)),
    fact(w.altered, escapeHtml(altered)),
    fact(w.holder, holder && escapeHtml(holder)),
  ].join("");
  const why = log.lastFailure;
  let repeated = false;
  const line = (raw: string) => {
    const [record, ...more] = raw.split("\n");
    const plain = `<li>${escapeHtml(raw)}</li>`;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(record!);
    } catch {
      return plain;
    }
    if (!entry || typeof entry.event !== "string") return plain;
    const { at, level, event, ...fields } = entry;
    const show = (v: string) => escapeHtml(log.shown(v));
    const tag = typeof level === "string" ? show(level) : "";
    const extra = Object.entries(fields)
      .map(
        ([k, v]) =>
          " · " +
          show(
            k === "requestId"
              ? `${w.request} ${String(v)}`
              : `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`,
          ),
      )
      .join("");
    const detail = more.join("\n");
    const skip = !repeated && detail === why?.detail;
    if (skip) repeated = true;
    return `<li class="${tag}">${typeof at === "string" ? time(log.shown(at), true) : ""} <span class="level">${tag}</span> <b>${show(event)}</b>${extra}${detail && !skip ? "\n" + escapeHtml(detail) : ""}</li>`;
  };
  const reason = why
    ? `<h2>${w.why}${deps.olderLog && why.at !== lastFailureAt ? ` (${time(why.at)})` : ""}</h2><pre class="why">${escapeHtml(why.detail)}</pre>`
    : !log.hidden && code === BOOT_INCOMPLETE
      ? `<h2>${w.why}</h2><p class="line">${w.noWhy}</p>`
      : "";
  const tail = log.hidden
    ? `<p class="line">${log.hidden === "keys" ? w.keysHidden : onBox ? w.boxHidden : w.hidden}</p>`
    : log.tail.length
      ? `<p class="line">${w.order}</p><ol class="log" data-yesterday="${escapeHtml(formatRelativeDay(1, locale))}" role="list">${log.tail.reverse().map(line).join("")}</ol>`
      : `<p class="log"><span class="none">${w.empty}</span></p>`;
  return {
    title: w.report,
    body: `<div class="details"><div class="${onBox ? "halves" : ""}"><div><p class="said">${escapeHtml(first.title)}</p>${first.red ? `<p class="line">${escapeHtml(first.red)}</p>` : ""}
<dl class="facts">${facts}</dl><p class="line sent" role="status" ${sent ? "" : "data-report"} data-received="${escapeHtml(w.sent)}">${sent ? w.sent : unsent ? w.notSent : ""}</p>${reason}
</div><div><h2>${w.log}</h2>${tail}</div></div>
<div class="foot"><div class="bar"><a class="quiet" href="${address(locale, links)}">${w.back}</a>${onBox ? "" : `<a class="box-button" href="/recovery-api/report">${w.download}</a>`}</div></div></div>`,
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
export function restartingPage(
  locale: SupportedLocale,
  recover = false,
  restoring = false,
): string {
  const home = recover ? `/?recover=backup&${BOX_LANGUAGE}=${locale}` : "/";
  const ownAddress = `<script>history.replaceState(null, "", "${home}")</script>`;
  const words = START_FAILURE_CAUSE_WORDS[locale];
  const title = restoring ? words.restoring : words.restartTitle;
  const restartSlow = restoring ? "" : words.restartSlow;
  const body = `<p class="line" role="status" data-slow="${escapeHtml(restartSlow)}"><span class="spinner"></span></p>`;
  const style = ".controls > a, nav.box-languages { display: none; }";
  const message = { title, body, style };
  return renderFrame(locale, message, messageBody(message), undefined, ownAddress);
}
