import { staffCatalogueText } from "@waitron/shared";

const english = {
  shared: "Another venue uses this same tax ID",
  why: "Each venue's invoices must start differently. Cannot be changed once live.",
  letters: "Invoice numbers start with",
  example: "Up to 6 letters or digits, e.g. B2",
  character: "“{character}” is not a letter from A to Z or a digit.",
  long: "This is longer than 6 characters.",
};

type SharedTaxIdWord = keyof typeof english;
type Words = Record<SharedTaxIdWord, string>;

const catalogues: Record<string, Partial<Words>> = {
  "en-GB": english,
  "es-ES": {
    shared: "Otro local usa este mismo NIF",
    why: "Las facturas de cada local deben empezar distinto. En\u00a0vivo ya no se puede cambiar.",
    letters: "Tus facturas empiezan por",
    example: "Hasta 6 letras o cifras, p. ej., B2",
    character: "«{character}» no es una letra de la A a la Z ni una cifra.",
    long: "Tiene más de 6 caracteres.",
  } satisfies Words,
  "ca-ES": {
    shared: "Un altre local fa servir aquest mateix NIF",
    why: "Les factures de cada local han de començar diferent. En\u00a0servei ja no es pot canviar.",
    letters: "Les teves factures comencen per",
    example: "Fins a 6 lletres o xifres, p. ex., B2",
    character: "«{character}» no és una lletra de la A a la Z ni una xifra.",
    long: "Té més de 6 caràcters.",
  } satisfies Words,
  "ca-ES-valencia": {
    shared: "Un altre local fa servir este mateix NIF",
    letters: "Les teues factures comencen per",
  },
  "gl-ES": {
    shared: "Outro local usa este mesmo NIF",
    why: "As facturas de cada local deben empezar distinto. En\u00a0servizo xa non se pode cambiar.",
    letters: "As túas facturas empezan por",
    example: "Ata 6 letras ou cifras, p. ex., B2",
    character: "«{character}» non é unha letra do A ao Z nin unha cifra.",
    long: "Ten máis de 6 caracteres.",
  } satisfies Words,
  "eu-ES": {
    shared: "Beste lokal batek IFZ bera erabiltzen du",
    why: "Lokal bakoitzaren fakturek hasiera desberdina behar dute. «Zerbitzuan» ezin da aldatu.",
    letters: "Zure fakturen hasiera",
    example: "Gehienez 6 letra edo zifra, adibidez, B2",
    character: "«{character}» ez da A-tik Z-rako letra bat, ezta zifra bat ere.",
    long: "6 karaktere baino gehiago ditu.",
  } satisfies Words,
};

export function sharedTaxIdWord(locale: string, key: SharedTaxIdWord): string {
  return staffCatalogueText(locale, (tag) => catalogues[tag]?.[key]) ?? english[key];
}
