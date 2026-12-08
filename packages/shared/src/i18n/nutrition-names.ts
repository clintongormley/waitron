import { ALLERGEN_CODES, CEREAL_KINDS, NUT_KINDS } from "../menu-document/allergens.js";
import type { DietaryLabel } from "../menu-document/dietary-declarations.js";

export const nutritionLanguages: readonly string[] = ["en", "es", "ca", "gl"];

// Columns are EN, ES, CA and GL. Staff use only the first two.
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
const allergenCodes = new Set<string>(ALLERGEN_CODES);
const allergenKinds = new Set<string>([...CEREAL_KINDS, ...NUT_KINDS]);

export function nutritionWords(language: string): Readonly<Record<string, string>> {
  return namesByLanguage[nutritionLanguages.indexOf(language)] ?? namesByLanguage[0]!;
}

// Allergen names follow the language part of the Till locale.
function staffAllergenWords(locale: string): Readonly<Record<string, string>> {
  const dash = locale.indexOf("-");
  const language =
    dash === -1 || /[\r\n\u2028\u2029]/.test(locale) ? locale : locale.slice(0, dash);
  return nutritionWords(language === "es" ? "es" : "en");
}

export function allergenName(code: string, locale: string): string {
  return allergenCodes.has(code) ? (staffAllergenWords(locale)[code] ?? code) : code;
}

export function allergenLabel(
  code: string,
  entry: { kinds?: readonly string[] },
  locale: string,
): string {
  const name = allergenName(code, locale);
  const words = staffAllergenWords(locale);
  return entry.kinds?.length
    ? `${name} (${entry.kinds.map((kind) => (allergenKinds.has(kind) ? (words[kind] ?? kind) : kind)).join(", ")})`
    : name;
}

// Match the Till catalogue’s locale keys so diet names agree with its translated strings.
export function dietName(label: DietaryLabel, locale: string): string {
  return nutritionWords(locale === "es" || locale === "es-ES" ? "es" : "en")[label]!;
}
