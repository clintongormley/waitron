import { foldForSearch } from "./text-search.js";
import { wordingLanguage } from "./content-languages.js";
import { isUuid } from "./ids.js";
import { isCustomerMenuAddress } from "./menu-document/guest-menu.js";

const words = { en: "menu", es: "carta", ca: "carta", gl: "carta" } as const;
const orderWords = { en: "order", es: "pedir", ca: "demanar", gl: "pedir" } as const;
const bookWords = { en: "book", es: "reservar", ca: "reservar", gl: "reservar" } as const;
const languages = Object.keys(words) as (keyof typeof words)[];

function rootPath(
  dictionary: Record<keyof typeof words, string>,
  defaultLanguage: string,
  language?: string,
  address?: string,
) {
  const fallback = wordingLanguage(languages, defaultLanguage, "en");
  const word = dictionary[language ? wordingLanguage(languages, language, fallback) : fallback];
  const root = language ? "/" + encodeURIComponent(language) + "/" + word : "/" + word;
  return address === undefined ? root : root + "/" + encodeURIComponent(address);
}

export function customerBookingPath(defaultLanguage: string, language?: string, address?: string) {
  return rootPath(bookWords, defaultLanguage, language, address);
}

export function customerOrderPath(defaultLanguage: string, language?: string, address?: string) {
  return rootPath(orderWords, defaultLanguage, language, address);
}

export function customerMenuPath(
  defaultLanguage: string,
  address?: string,
  language?: string,
): string {
  return rootPath(words, defaultLanguage, language, address);
}

interface MenuPath {
  language?: string;
  list?: boolean;
  ordering?: boolean;
  booking?: boolean;
  address?: string;
  dishId?: string;
}

export function parseCustomerMenuPath(pathname: string): MenuPath | undefined {
  if (pathname === "/") return {};
  const parts = pathname.slice(1).split("/");
  const isMenu = (part: string) => Object.values<string>(words).includes(part);
  const isOrder = (part: string) => Object.values<string>(orderWords).includes(part);
  const isBook = (part: string) => Object.values<string>(bookWords).includes(part);
  const language =
    isMenu(parts[0]!) || isOrder(parts[0]!) || isBook(parts[0]!) ? undefined : parts.shift();
  if (language !== undefined && !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)) return;
  if (!parts.length) return { language };
  const [word, address, detail, dishId] = parts;
  if (isOrder(word!) || isBook(word!)) {
    const kind = isBook(word!) ? { booking: true } : { ordering: true };
    if (address === undefined) return { language, ...kind };
    return parts.length === 2 && isCustomerMenuAddress(address)
      ? { language, ...kind, address }
      : undefined;
  }
  if (!isMenu(word!)) return;
  if (address === undefined) return { language, list: true };
  if (!isCustomerMenuAddress(address)) return;
  if (parts.length === 2) return { language, address };
  if (
    parts.length === 4 &&
    language &&
    detail === "dish" &&
    dishId &&
    dishId === dishId.toLowerCase() &&
    isUuid(dishId)
  )
    return { language, address, dishId };
}

export function collectionAddressWord(name: string) {
  return foldForSearch(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63)
    .replace(/-$/, "");
}
