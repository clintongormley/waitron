import type { CategoryReportMode } from "@waitron/reporting";
import type { SupportedLocale } from "@waitron/shared";
import type { RegionalOutputLanguage } from "./output-language.js";

interface CategorySalesWords {
  heading: Record<CategoryReportMode, string>;
  range: (from: string, to: string) => string;
  day: (day: string) => string;
  extrasIntoDish: string;
  gross: string;
  net: string;
  uncategorised: string;
  notRecorded: string;
  paymentsOnAccount: string;
  setMenus: string;
  customItems: string;
  /** Not recorded's own part: its lines that carry no free-text category either. */
  noCategoryRecorded: string;
  directlyIn: (name: string) => string;
  total: string;
  incomplete: (lines: number) => string;
}

const catalan: CategorySalesWords = {
  heading: {
    at_time_of_sale: "Categories en el moment de la venda",
    current: "Categories actuals",
  },
  range: (from, to) => `Des de ${from} fins a ${to}`,
  day: (day) => `Dia ${day}`,
  extrasIntoDish: "Extres sumats al seu plat",
  gross: "Brut",
  net: "Net",
  uncategorised: "Sense categoria",
  notRecorded: "No registrada",
  paymentsOnAccount: "Pagaments a compte",
  setMenus: "Menús",
  customItems: "Articles lliures",
  noCategoryRecorded: "Categoria desconeguda",
  directlyIn: (name) => `Directament a ${name}`,
  total: "Total",
  incomplete: (n) =>
    `Total brut incomplet: ${n} ${n === 1 ? "línia registrada" : "línies registrades"} abans que comencés la classificació`,
};

export const CATEGORY_SALES_WORDS: Readonly<
  Record<SupportedLocale | RegionalOutputLanguage | "gl-ES", CategorySalesWords>
> = {
  "en-GB": {
    heading: { at_time_of_sale: "Categories at time of sale", current: "Current categories" },
    range: (from, to) => `From ${from} to ${to}`,
    day: (day) => `Business day ${day}`,
    extrasIntoDish: "Extras rolled into their dish",
    gross: "Gross",
    net: "Net",
    uncategorised: "No category",
    notRecorded: "Not recorded",
    paymentsOnAccount: "Advance payments",
    setMenus: "Set menus",
    customItems: "Custom items",
    noCategoryRecorded: "Category unknown",
    directlyIn: (name) => `Directly in ${name}`,
    total: "Total",
    incomplete: (n) =>
      `Gross total incomplete: ${n} ${n === 1 ? "line" : "lines"} recorded before classification began`,
  },
  "es-ES": {
    heading: {
      at_time_of_sale: "Categorías en el momento de la venta",
      current: "Categorías actuales",
    },
    range: (from, to) => `Desde ${from} hasta ${to}`,
    day: (day) => `Día ${day}`,
    extrasIntoDish: "Extras contados con su plato",
    gross: "Bruto",
    net: "Neto",
    uncategorised: "Sin categoría",
    notRecorded: "No registrada",
    paymentsOnAccount: "Pagos a cuenta",
    setMenus: "Menús",
    customItems: "Artículos libres",
    noCategoryRecorded: "Categoría desconocida",
    directlyIn: (name) => `Directamente en ${name}`,
    total: "Total",
    incomplete: (n) =>
      `Total bruto incompleto: ${n} ${n === 1 ? "línea registrada" : "líneas registradas"} antes de que empezara la clasificación`,
  },
  "gl-ES": {
    heading: {
      at_time_of_sale: "Categorías no momento da venda",
      current: "Categorías actuais",
    },
    range: (from, to) => `Desde ${from} ata ${to}`,
    day: (day) => `Día ${day}`,
    extrasIntoDish: "Extras incluídos no prato",
    gross: "Bruto",
    net: "Neto",
    uncategorised: "Sen categoría",
    notRecorded: "Sen rexistrar",
    paymentsOnAccount: "Pagamentos a conta",
    setMenus: "Menús pechados",
    customItems: "Artigos fóra da carta",
    noCategoryRecorded: "Categoría descoñecida",
    directlyIn: (name) => `Directamente en ${name}`,
    total: "Total",
    incomplete: (n) =>
      `Total bruto incompleto: ${n} ${n === 1 ? "liña rexistrada" : "liñas rexistradas"} antes de comezar a clasificación`,
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    incomplete: (n) =>
      `Total brut incomplet: ${n} ${n === 1 ? "línia registrada" : "línies registrades"} abans que començara la classificació`,
  },
};
