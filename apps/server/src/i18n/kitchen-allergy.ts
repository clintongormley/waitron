import type { AllergenCode, Kind } from "@waitron/shared";
import type { KitchenLanguage } from "./kitchen-ticket.js";

const CATALAN_ALLERGY_WORDS = {
  ticketHeading: "!!! AL·LÈRGIA A LA COMANDA !!!",
  guestHeading: "*** AL·LÈRGIA: {who} ***",
  clash: "!! CONTÉ {allergens} — ENVIAT IGUALMENT",
  changed: "AL·LÈRGIA MODIFICADA",
  removed: "AL·LÈRGIA SUPRIMIDA",
  contains: "Conté: {allergens}",
  extraContains: "{extra} - conté {allergens}",
};

export const KITCHEN_ALLERGY_WORDS = {
  en: {
    ticketHeading: "!!! ALLERGY ON THIS TICKET !!!",
    guestHeading: "*** ALLERGY: {who} ***",
    clash: "!! CONTAINS {allergens} — SENT ANYWAY",
    changed: "ALLERGY CHANGED",
    removed: "ALLERGY REMOVED",
    contains: "Contains: {allergens}",
    extraContains: "{extra} - contains {allergens}",
  },
  es: {
    ticketHeading: "!!! ALERGIA EN ESTE TICKET !!!",
    guestHeading: "*** ALERGIA: {who} ***",
    clash: "!! CONTIENE {allergens} — ENVIADO IGUALMENTE",
    changed: "ALERGIA CAMBIADA",
    removed: "ALERGIA ELIMINADA",
    contains: "Contiene: {allergens}",
    extraContains: "{extra} - contiene {allergens}",
  },
  ca: CATALAN_ALLERGY_WORDS,
  "ca-ES-valencia": CATALAN_ALLERGY_WORDS,
  gl: {
    ticketHeading: "!!! ALERXIA NESTE PEDIDO !!!",
    guestHeading: "*** ALERXIA: {who} ***",
    clash: "!! CONTÉN {allergens} — ENVIADO IGUALMENTE",
    changed: "ALERXIA MODIFICADA",
    removed: "ALERXIA ELIMINADA",
    contains: "Contén: {allergens}",
    extraContains: "{extra} - contén {allergens}",
  },
  eu: {
    ticketHeading: "!!! ALERGIA DAGO ESKAERAN !!!",
    guestHeading: "*** ALERGIA: {who} ***",
    clash: "!! BADU: {allergens} — HALA ERE BIDALITA",
    changed: "ALERGIA ALDATUTA",
    removed: "ALERGIA KENDUTA",
    contains: "Baditu: {allergens}",
    extraContains: "{extra} - baditu: {allergens}",
  },
} satisfies Record<KitchenLanguage, typeof CATALAN_ALLERGY_WORDS>;

export function extraWithAllergens(
  extra: string,
  labels: readonly string[],
  language: KitchenLanguage,
): string {
  return KITCHEN_ALLERGY_WORDS[language].extraContains
    .replace("{extra}", () => extra)
    .replace("{allergens}", () => labels.join(", "));
}

type CapturedLabels = { en: string; es: string };

export const ALLERGEN_NAMES: Record<AllergenCode, CapturedLabels> = {
  gluten: { en: "Cereals containing gluten", es: "Cereales con gluten" },
  crustaceans: { en: "Crustaceans", es: "Crustáceos" },
  eggs: { en: "Eggs", es: "Huevos" },
  fish: { en: "Fish", es: "Pescado" },
  peanuts: { en: "Peanuts", es: "Cacahuetes" },
  soybeans: { en: "Soybeans", es: "Soja" },
  milk: { en: "Milk", es: "Leche" },
  nuts: { en: "Nuts", es: "Frutos de cáscara" },
  celery: { en: "Celery", es: "Apio" },
  mustard: { en: "Mustard", es: "Mostaza" },
  sesame: { en: "Sesame seeds", es: "Granos de sésamo" },
  sulphites: { en: "Sulphur dioxide and sulphites", es: "Dióxido de azufre y sulfitos" },
  lupin: { en: "Lupin", es: "Altramuces" },
  molluscs: { en: "Molluscs", es: "Moluscos" },
};

export const ALLERGEN_KIND_NAMES: Record<string, CapturedLabels> = {
  wheat: { en: "Wheat", es: "Trigo" },
  rye: { en: "Rye", es: "Centeno" },
  barley: { en: "Barley", es: "Cebada" },
  oats: { en: "Oats", es: "Avena" },
  spelt: { en: "Spelt", es: "Espelta" },
  kamut: { en: "Khorasan wheat", es: "Trigo khorasan" },
  almonds: { en: "Almonds", es: "Almendras" },
  hazelnuts: { en: "Hazelnuts", es: "Avellanas" },
  walnuts: { en: "Walnuts", es: "Nueces" },
  cashews: { en: "Cashews", es: "Anacardos" },
  pecans: { en: "Pecans", es: "Pacanas" },
  brazil_nuts: { en: "Brazil nuts", es: "Nueces de Brasil" },
  pistachios: { en: "Pistachios", es: "Pistachos" },
  macadamia: { en: "Macadamia or Queensland nuts", es: "Nueces macadamia o nueces de Australia" },
};

type AllergenWords = Readonly<Record<AllergenCode | Kind, string>>;

const CATALAN_ALLERGENS = {
  gluten: "Cereals amb gluten",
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
} satisfies AllergenWords;

const REGIONAL_ALLERGEN_NAMES = {
  ca: CATALAN_ALLERGENS,
  "ca-ES-valencia": {
    ...CATALAN_ALLERGENS,
    nuts: "Fruits de corfa",
    molluscs: "Mol·luscos",
    oats: "Avena",
    almonds: "Ametles",
    walnuts: "Anous",
    brazil_nuts: "Anous del Brasil",
    pistachios: "Pistatxos",
    macadamia: "Anous de macadàmia o d’Austràlia",
  },
  gl: {
    gluten: "Cereais con glute",
    crustaceans: "Crustáceos",
    eggs: "Ovos",
    fish: "Peixe",
    peanuts: "Cacahuetes",
    soybeans: "Soia",
    milk: "Leite",
    nuts: "Froitos de casca",
    celery: "Apio",
    mustard: "Mostaza",
    sesame: "Grans de sésamo",
    sulphites: "Dióxido de xofre e sulfitos",
    lupin: "Chícharos de raposo",
    molluscs: "Moluscos",
    wheat: "Trigo",
    rye: "Centeo",
    barley: "Orxo",
    oats: "Avea",
    spelt: "Espelta",
    kamut: "Trigo khorasan",
    almonds: "Améndoas",
    hazelnuts: "Abelás",
    walnuts: "Noces",
    cashews: "Anacardos",
    pecans: "Pacanas",
    brazil_nuts: "Noces do Brasil",
    pistachios: "Pistachos",
    macadamia: "Noces de macadamia ou de Australia",
  },
  eu: {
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
  },
} satisfies Record<Exclude<KitchenLanguage, keyof CapturedLabels>, AllergenWords>;

function allergenWord(
  key: string,
  language: KitchenLanguage,
  captured: Readonly<Record<string, CapturedLabels>>,
): string {
  if (!Object.hasOwn(captured, key)) return key;
  if (language === "en" || language === "es") return captured[key]![language];
  return REGIONAL_ALLERGEN_NAMES[language][key as AllergenCode | Kind];
}

export function kitchenAllergenLabel(
  code: string,
  entry: { kinds?: readonly string[] },
  language: KitchenLanguage,
): string {
  const name = allergenWord(code, language, ALLERGEN_NAMES);
  return entry.kinds?.length
    ? `${name} (${entry.kinds.map((kind) => allergenWord(kind, language, ALLERGEN_KIND_NAMES)).join(", ")})`
    : name;
}
