import { wordingLanguage } from "./content-languages.js";
import { isUuid } from "./ids.js";
import { isCustomerMenuAddress } from "./menu-document/guest-menu.js";

const words = { en: "menu", es: "carta", ca: "carta", gl: "carta" } as const;
const languages = Object.keys(words) as (keyof typeof words)[];

export function customerMenuPath(
  defaultLanguage: string,
  address?: string,
  language?: string,
): string {
  const fallback = wordingLanguage(languages, defaultLanguage, "en");
  const word = words[language ? wordingLanguage(languages, language, fallback) : fallback];
  const prefix = language ? "/" + encodeURIComponent(language) : "";
  return `${prefix}/${word}${address === undefined ? "" : "/" + encodeURIComponent(address)}`;
}

interface MenuPath {
  language?: string;
  list?: boolean;
  address?: string;
  dishId?: string;
}

export function parseCustomerMenuPath(pathname: string): MenuPath | undefined {
  if (pathname === "/") return {};
  const parts = pathname.slice(1).split("/");
  const isMenu = (part: string) => Object.values<string>(words).includes(part);
  const language = isMenu(parts[0]!) ? undefined : parts.shift();
  if (language !== undefined && !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)) return;
  if (!parts.length) return { language };
  const [word, address, detail, dishId] = parts;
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
