import {
  ALLERGEN_CODES,
  CEREAL_KINDS,
  NUT_KINDS,
  type AllergenCode,
  type Kind,
} from "../menu-document/allergens.js";
import type { DietaryLabel } from "../menu-document/dietary-declarations.js";

export const nutritionLanguages: readonly string[] = ["en", "es", "ca", "gl"];

// Columns are EN, ES, CA and GL. The guest menu uses its own Catalan wording.
const wording = `
gluten|Cereals containing gluten|Cereales con gluten|Cereals que continguin gluten|Cereais que conteñan glute
crustaceans|Crustaceans|Crustáceos|Crustacis|Crustáceos
eggs|Eggs|Huevos|Ous|Ovos
fish|Fish|Pescado|Peix|Peixe
peanuts|Peanuts|Cacahuetes|Cacauets|Cacahuetes
soybeans|Soybeans|Soja|Soja|Soia
milk|Milk|Leche|Llet|Leite
nuts|Nuts|Frutos de cáscara|Fruita seca de clofolla|Froitos de casca
celery|Celery|Apio|Api|Apio
mustard|Mustard|Mostaza|Mostassa|Mostaza
sesame|Sesame seeds|Granos de sésamo|Grans de sèsam|Grans de sésamo
sulphites|Sulphur dioxide and sulphites|Dióxido de azufre y sulfitos|Anhídrid sulfurós i sulfits|Dióxido de xofre e sulfitos
lupin|Lupin|Altramuces|Tramussos|Altramuces
molluscs|Molluscs|Moluscos|Mol·luscs|Moluscos
wheat|Wheat|Trigo|Blat|Trigo
rye|Rye|Centeno|Sègol|Centeo
barley|Barley|Cebada|Ordi|Cebada
oats|Oats|Avena|Civada|Avea
spelt|Spelt|Espelta|Espelta|Espelta
kamut|Khorasan wheat|Trigo khorasan|Blat khorasan|Trigo khorasan
almonds|Almonds|Almendras|Ametlles|Améndoas
hazelnuts|Hazelnuts|Avellanas|Avellanes|Abelás
walnuts|Walnuts|Nueces|Nous|Noces
cashews|Cashews|Anacardos|Anacards|Anacardios
pecans|Pecans|Pacanas|Pacanes|Pacanas
brazil_nuts|Brazil nuts|Nueces de Brasil|Nous del Brasil|Castañas de Pará
pistachios|Pistachios|Pistachos|Festucs|Pistachos
macadamia|Macadamia or Queensland nuts|Nueces macadamia o nueces de Australia|Nous de macadàmia|Noces de macadamia
vegan|Vegan|Vegano|Vegà|Vegano
vegetarian|Vegetarian|Vegetariano|Vegetarià|Vexetariano
halal|Halal|Halal|Halal|Halal
kosher|Kosher|Kosher|Kosher|Kosher
no_meat|No meat|Sin carne|Sense carn|Sen carne
no_fish|No fish|Sin pescado|Sense peix|Sen peixe
`
  .trim()
  .split("\n")
  .map((row) => row.split("|"));

const namesByLanguage = nutritionLanguages.map((_, index) =>
  Object.fromEntries(wording.map((row) => [row[0]!, row[index + 1]!])),
);
const CATALAN_ALLERGENS = {
  gluten: "Cereals que continguin gluten",
  crustaceans: "Crustacis",
  eggs: "Ous",
  fish: "Peix",
  peanuts: "Cacauets",
  soybeans: "Soja",
  milk: "Llet",
  nuts: "Fruita seca de clofolla",
  celery: "Api",
  mustard: "Mostassa",
  sesame: "Grans de sèsam",
  sulphites: "Diòxid de sofre i sulfits",
  lupin: "Tramussos",
  molluscs: "Mol·luscs",
  wheat: "Blat",
  rye: "Sègol",
  barley: "Ordi",
  oats: "Civada",
  spelt: "Espelta",
  kamut: "Blat khorasan",
  almonds: "Ametlles",
  hazelnuts: "Avellanes",
  walnuts: "Nous",
  cashews: "Anacards",
  pecans: "Pacanes",
  brazil_nuts: "Nous del Brasil",
  pistachios: "Festucs",
  macadamia: "Nous de macadàmia o d’Austràlia",
} satisfies Record<AllergenCode | Kind, string>;

const VALENCIAN_ALLERGENS = {
  ...CATALAN_ALLERGENS,
  nuts: "Fruits de corfa",
  molluscs: "Mol·luscos",
  oats: "Avena",
  almonds: "Ametles",
  walnuts: "Anous",
  brazil_nuts: "Anous del Brasil",
  pistachios: "Pistatxos",
  macadamia: "Anous de macadàmia o d’Austràlia",
} satisfies Record<AllergenCode | Kind, string>;

const GALICIAN_ALLERGENS = {
  ...nutritionWords("gl"),
  gluten: "Cereais con glute",
  macadamia: "Noces de macadamia ou de Australia",
};

const BASQUE_STAFF_NAMES = {
  gluten: "Glutena duten zerealak",
  crustaceans: "Krustazeoak",
  eggs: "Arrautzak",
  fish: "Arraina",
  peanuts: "Kakahueteak",
  soybeans: "Soja",
  milk: "Esnea",
  nuts: "Oskoldun fruitu lehorrak",
  celery: "Apioa",
  mustard: "Ziapea",
  sesame: "Sesamo-haziak",
  sulphites: "Sufre dioxidoa eta sulfitoak",
  lupin: "Lupinuak",
  molluscs: "Moluskuak",
  wheat: "Garia",
  rye: "Zekalea",
  barley: "Garagarra",
  oats: "Oloa",
  spelt: "Espelta",
  kamut: "Khorasan garia",
  almonds: "Arbendolak",
  hazelnuts: "Hurrak",
  walnuts: "Intxaurrak",
  cashews: "Anakardoak",
  pecans: "Pekan-intxaurrak",
  brazil_nuts: "Brasilgo intxaurrak",
  pistachios: "Pistatxoak",
  macadamia: "Makadamia edo Queenslandeko intxaurrak",
  vegan: "Beganoa",
  vegetarian: "Begetarianoa",
  halal: "Halal",
  kosher: "Kosher",
  no_meat: "Haragirik gabe",
  no_fish: "Arrainik gabe",
} satisfies Record<AllergenCode | Kind | DietaryLabel, string>;

const allergenCodes = new Set<string>(ALLERGEN_CODES);
const allergenKinds = new Set<string>([...CEREAL_KINDS, ...NUT_KINDS]);

export function nutritionWords(language: string): Readonly<Record<string, string>> {
  return namesByLanguage[nutritionLanguages.indexOf(language)] ?? namesByLanguage[0]!;
}

function staffAllergenWords(locale: string): Readonly<Record<string, string>> {
  if (locale === "ca-ES-valencia") return VALENCIAN_ALLERGENS;
  if (locale === "ca" || locale === "ca-ES") return CATALAN_ALLERGENS;
  if (locale === "gl" || locale === "gl-ES") return GALICIAN_ALLERGENS;
  if (locale === "eu" || locale === "eu-ES") return BASQUE_STAFF_NAMES;
  const dash = locale.indexOf("-");
  const language =
    dash === -1 || /[\r\n\u2028\u2029]/.test(locale) ? locale : locale.slice(0, dash);
  return nutritionWords(language === "es" ? "es" : "en");
}

export function allergenName(code: string, locale: string): string {
  return allergenCodes.has(code) ? (staffAllergenWords(locale)[code] ?? code) : code;
}

export function allergenKindName(kind: string, locale: string): string {
  return allergenKinds.has(kind) ? (staffAllergenWords(locale)[kind] ?? kind) : kind;
}

export function allergenLabel(
  code: string,
  entry: { kinds?: readonly string[] },
  locale: string,
): string {
  const name = allergenName(code, locale);
  return entry.kinds?.length
    ? `${name} (${entry.kinds.map((kind) => allergenKindName(kind, locale)).join(", ")})`
    : name;
}

// Match the Till catalogue’s locale keys so diet names agree with its translated strings.
export function dietName(label: DietaryLabel, locale: string): string {
  if (locale === "ca" || locale === "ca-ES" || locale === "ca-ES-valencia") {
    return nutritionWords("ca")[label]!;
  }
  if (locale === "gl" || locale === "gl-ES") return nutritionWords("gl")[label]!;
  if (locale === "eu" || locale === "eu-ES") return BASQUE_STAFF_NAMES[label];
  return nutritionWords(locale === "es" || locale === "es-ES" ? "es" : "en")[label]!;
}
