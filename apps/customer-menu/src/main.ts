import { contentLanguageDisplayName, guestMenuWords } from "@waitron/shared";
import { addMenuFont } from "./customer-menu-page.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";

export function mountCustomerMenu(doc: Document): void {
  const data = doc.getElementById("customer-menu-data")?.textContent;
  const main = doc.getElementById("customer-menu");
  if (!data || !main) return;
  const {
    address,
    defaultLanguage,
    photos,
    menu,
    photoUrls,
    logoUrl,
    fontUrls,
    appearance,
    cloudOrigin,
  } = JSON.parse(data) as CustomerMenuSnapshot;
  doc.documentElement.lang = menu.language;
  doc.title = menu.name;
  const prepared =
    appearance?.scheme === "light" || appearance?.scheme === "dark" ? appearance : undefined;
  doc.documentElement.style.colorScheme = prepared?.scheme ?? "light";
  for (const hash of prepared?.fontHashes ?? []) {
    const url = fontUrls?.[hash];
    if (url) addMenuFont(doc, hash, url);
  }

  const page = doc.createElement("customer-menu-page");
  page.standalone = true;
  const languagePath = (language: string) =>
    `/${encodeURIComponent(address)}/${encodeURIComponent(language)}`;
  page.publicMenuPath = languagePath(menu.language);
  page.cloudOrigin = cloudOrigin;
  page.menu = menu;
  page.defaultLanguage = defaultLanguage;
  page.photos = photos;
  page.appearance = prepared;
  page.photoSource = (reference, use) => (use === "logo" ? logoUrl : photoUrls[reference]?.[use]);

  if (menu.languages.length > 1) {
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
    const label = menu.language.toUpperCase();
    summary.setAttribute("aria-label", `${words.text.languages!} · ${label}`);
    summary.textContent = label;
    languages.append(summary, chooser);
    page.onDishChange = (dishId) => {
      languages.open = false;
      const suffix = dishId === undefined ? "" : `/dish/${dishId}`;
      for (const link of chooser.querySelectorAll("a")) {
        link.href = languagePath(link.hreflang) + suffix;
      }
    };
    page.append(languages);
  }
  main.replaceChildren(page);
}

mountCustomerMenu(document);
