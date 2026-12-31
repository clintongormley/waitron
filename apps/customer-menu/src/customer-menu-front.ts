import { bookingOwn } from "./booking/booking-own.js";
import { bookingPage } from "./booking/booking-page.js";
import type { Department } from "./booking/booking-api.js";
import { customerBookingPath, formatBusinessDate } from "@waitron/shared";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { applyMenuAppearance } from "./customer-menu-live.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { html, render, nothing } from "lit";
import { shortLanguageCode } from "@waitron/ui/src/i18n/language-chooser.js";
import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import {
  contentLanguageDisplayName,
  customerMenuPath,
  customerOrderPath,
  formatClockTime,
  guestMenuWords,
  reportContentUrl,
} from "@waitron/shared";
import { collectionOpening, type CollectionAvailability } from "./customer-menu-place.js";

type Timing = Pick<CollectionAvailability, "at" | "timeZone" | "ordering">;
type CollectionRow = Timing & {
  readyAt?: string;
  firstTime?: string;
  departmentName: string;
  departmentAddress?: string;
};
export type MenuFront = Pick<CustomerMenuSnapshot, "appearance" | "fontUrls"> &
  (Timing | { ordering?: never }) & {
    bookingDepartments?: Department[];
    departments?: CollectionRow[];
    collectionOnly?: boolean;
    name: string;
    address: string | null;
    language: string;
    languages: readonly string[];
    defaultLanguage: string;
    readyAt?: string;
    firstTime?: string;
    menus: { address: string; name: string }[];
    cloudOrigin?: string;
    reportUrl?: string;
  };

export function menuLanguages(
  doc: Document,
  menu: Pick<MenuFront, "language" | "languages">,
  defaultLanguage: string,
  languagePath: (language: string) => string,
) {
  const words = guestMenuWords(menu.language, defaultLanguage);
  const chooser = doc.createElement("nav");
  chooser.lang = words.language;
  chooser.setAttribute("aria-label", words.text.languages!);
  for (const language of menu.languages) {
    const link = doc.createElement("a");
    link.href = languagePath(language);
    link.hreflang = link.lang = language;
    link.textContent = contentLanguageDisplayName(language, language);
    if (language === menu.language) link.setAttribute("aria-current", "page");
    chooser.append(link);
  }
  const languages = doc.createElement("details");
  languages.slot = "header-actions";
  languages.className = "menu-languages";
  const summary = doc.createElement("summary");
  summary.lang = words.language;
  const label = shortLanguageCode(menu.language);
  summary.setAttribute("aria-label", `${words.text.languages!} · ${label}`);
  summary.textContent = label;
  languages.append(summary, chooser);
  return languages;
}

export function showFront(main: HTMLElement, front: MenuFront, booking?: string) {
  const key = /^\/_book\/b\/([a-zA-Z0-9._-]{16,512})$/.exec(location.pathname)?.[1];
  if (key) return bookingOwn(main, front, key);
  const choices = front.bookingDepartments;
  const only =
    choices?.length === 1 && !front.menus.length && !front.ordering
      ? choices[0]?.address
      : undefined;
  if (booking || only) return bookingPage(main, front, booking ?? only!);
  const doc = main.ownerDocument;
  const { language, defaultLanguage, languages, name, address, menus, cloudOrigin } = front;
  const words = guestMenuWords(language, defaultLanguage);
  const { text } = words;
  const root = doc.documentElement;
  if (!root.hasAttribute("data-wt-theme-root")) applyTokens(root);
  root.lang = language;
  doc.title = name;
  const appearance = applyMenuAppearance(doc, front);
  const report =
    front.reportUrl ??
    (cloudOrigin &&
      reportContentUrl(cloudOrigin, location.origin + location.pathname, words.language));
  const languagePath = (code: string) =>
    front.collectionOnly
      ? customerOrderPath(defaultLanguage, code)
      : front.ordering
        ? "/" + encodeURIComponent(code)
        : customerMenuPath(defaultLanguage, undefined, code);
  const timing = (item: MenuFront | CollectionRow) =>
    !item.ordering
      ? undefined
      : item.readyAt
        ? text.collectNow +
          " · " +
          text.readyAbout!.replace(
            "{time}",
            formatClockTime(item.readyAt, item.timeZone, words.language),
          )
        : item.firstTime
          ? text.readyAt!.replace(
              "{time}",
              formatClockTime(item.firstTime, item.timeZone, words.language),
            )
          : (collectionOpening(item, words) ??
            (item.ordering.state === "paused"
              ? text.ordersPaused
              : item.ordering.state === "closed" || item.ordering.state === "off"
                ? text.ordersClosed
                : undefined));
  const row = (path: string, label: string, lang: string, hint?: string, disabled = false) =>
    html`<wt-menu-row
      lang=${lang}
      href=${path}
      label=${label}
      description=${hint ?? ""}
      ?disabled=${disabled}
      ?chevron=${!disabled}
    ></wt-menu-row>`;
  const chooser =
    languages.length > 1 ? menuLanguages(doc, front, defaultLanguage, languagePath) : nothing;
  const view = (departments = front.departments, single: MenuFront | CollectionRow = front) =>
    html` <article class="menu-front" style=${styleMap(appearance?.tokens ?? {})}>
      <header>
        <h1>${name}</h1>
        ${chooser}
      </header>
      ${
        choices?.length
          ? html`<h2 lang=${words.language}>${text.bookTable}</h2>
              ${choices.map(({ name, address, today, nextForTwo }) => row(customerBookingPath(defaultLanguage, language, address), name, words.language, nextForTwo ? text.nextTwo!.replace("{at}", (nextForTwo.date === today ? text.today!.toLocaleLowerCase(words.language) : formatBusinessDate(nextForTwo.date, words.language)) + " " + nextForTwo.time) : undefined))}`
          : nothing
      }
      ${
        front.ordering
          ? html`<h2 lang=${words.language}>
                ${front.collectionOnly ? text.orderFrom : text.orderForCollection}
              </h2>
              ${
                departments
                  ? repeat(
                      [...departments].sort((a, b) =>
                        a.departmentName.localeCompare(b.departmentName, language),
                      ),
                      (item) => item.departmentAddress,
                      (item) =>
                        row(
                          customerOrderPath(defaultLanguage, language, item.departmentAddress),
                          item.departmentName,
                          words.language,
                          timing(item),
                          item.ordering.state !== "open",
                        ),
                    )
                  : row(
                      customerOrderPath(defaultLanguage, language),
                      text.orderToCollect!,
                      words.language,
                      timing(single),
                      single.ordering?.state !== "open",
                    )
              }`
          : nothing
      }
      ${
        menus.length
          ? html`<h2 lang=${words.language}>${text.menus}</h2>
              ${menus.map((menu) => row(customerMenuPath(defaultLanguage, menu.address, language), menu.name, language))}`
          : nothing
      }
      ${address ? html`<p><wt-icon name="map-pin" aria-hidden="true"></wt-icon>${address}</p>` : nothing}
      ${report ? html`<a lang=${words.language} target="_top" href=${report}>${text.reportContent}</a>` : nothing}
    </article>`;
  render(view(), main);
  if (!front.ordering) return;
  const list = main.querySelector(".menu-front")!;
  const poll = () => void refresh();
  const timer = window.setInterval(poll, 10_000);
  doc.addEventListener("visibilitychange", poll);
  let request: AbortController | undefined;
  async function refresh() {
    request?.abort();
    if (!list.isConnected) {
      window.clearInterval(timer);
      doc.removeEventListener("visibilitychange", poll);
      return;
    }
    if (doc.hidden) return;
    request = new AbortController();
    const { signal } = request;
    try {
      const response = await fetch("/_order/api/live/collect", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) return;
      type Choice = CollectionAvailability & { departmentAddress?: string };
      const live = (await response.json()) as Choice | Choice[];
      if (signal.aborted || !list.isConnected) return;
      const choices = (Array.isArray(live) ? live : [live]).map((item) => ({
        ...item,
        departmentName: item.departmentName ?? text.orderToCollect!,
        readyAt: item.now?.readyAt,
        firstTime: item.times[0]?.at,
      }));
      render(
        !front.departments && choices.length === 1 ? view(undefined, choices[0]) : view(choices),
        main,
      );
    } catch {
      // Keep the last times until the next successful read.
    }
  }
}
