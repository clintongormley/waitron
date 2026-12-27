import { wordingLanguage } from "./content-languages.js";
import { isUuid } from "./ids.js";
import { isCustomerMenuAddress } from "./menu-document/guest-menu.js";

const words = { en: "menu", es: "carta", ca: "carta", gl: "carta" } as const;
const orderWords = { en: "order", es: "pedir", ca: "demanar", gl: "pedir" } as const;
const languages = Object.keys(words) as (keyof typeof words)[];

function rootPath(
  dictionary: Record<keyof typeof words, string>,
  defaultLanguage: string,
  language?: string,
) {
  const fallback = wordingLanguage(languages, defaultLanguage, "en");
  const word = dictionary[language ? wordingLanguage(languages, language, fallback) : fallback];
  return language ? "/" + encodeURIComponent(language) + "/" + word : "/" + word;
}

export function customerOrderPath(defaultLanguage: string, language?: string) {
  return rootPath(orderWords, defaultLanguage, language);
}

export function customerMenuPath(
  defaultLanguage: string,
  address?: string,
  language?: string,
): string {
  return (
    rootPath(words, defaultLanguage, language) +
    (address === undefined ? "" : "/" + encodeURIComponent(address))
  );
}

interface MenuPath {
  language?: string;
  list?: boolean;
  ordering?: boolean;
  address?: string;
  dishId?: string;
}

export function parseCustomerMenuPath(pathname: string): MenuPath | undefined {
  if (pathname === "/") return {};
  const parts = pathname.slice(1).split("/");
  const isMenu = (part: string) => Object.values<string>(words).includes(part);
  const isOrder = (part: string) => Object.values<string>(orderWords).includes(part);
  const language = isMenu(parts[0]!) || isOrder(parts[0]!) ? undefined : parts.shift();
  if (language !== undefined && !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)) return;
  if (!parts.length) return { language };
  const [word, address, detail, dishId] = parts;
  if (isOrder(word!)) return parts.length === 1 ? { language, ordering: true } : undefined;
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
