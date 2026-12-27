import { formatBytes } from "../bytes-format.js";
import { pickStaffText } from "../staff-catalogue.js";

const shortfall = {
  backup: {
    en: "There is less free space than the backup needs (about {needed}).",
    es: "Hay menos espacio libre del que necesita la copia (alrededor de {needed}).",
    "ca-ES": "Hi ha menys espai lliure del que necessita la còpia (al voltant de {needed}).",
    "gl-ES": "Hai menos espazo libre do que precisa a copia de seguridade (arredor de {needed}).",
    "eu-ES": "Segurtasun-kopiak behar baino leku libre gutxiago dago ({needed} inguru).",
  },
  file: {
    en: "The box has less free space than this file needs (about {needed}).",
    es: "El servidor tiene menos espacio libre del que necesita este archivo (alrededor de {needed}).",
    "ca-ES":
      "El servidor té menys espai lliure del que necessita aquest fitxer (al voltant de {needed}).",
    "ca-ES-valencia":
      "El servidor té menys espai lliure del que necessita este fitxer (al voltant de {needed}).",
    "gl-ES":
      "O servidor ten menos espazo libre do que precisa este ficheiro (arredor de {needed}).",
    "eu-ES":
      "Waitron zerbitzariak fitxategi honek behar baino leku libre gutxiago du ({needed} inguru).",
  },
} as const;

export function roundedShortfall(
  kind: keyof typeof shortfall,
  neededBytes: unknown,
  availableBytes: unknown,
  locale: string,
): string | undefined {
  if (
    typeof neededBytes !== "number" ||
    typeof availableBytes !== "number" ||
    availableBytes >= neededBytes
  )
    return undefined;
  const needed = formatBytes(neededBytes, locale);
  if (needed !== formatBytes(availableBytes, locale)) return undefined;
  return pickStaffText(shortfall[kind], locale).replace("{needed}", needed);
}
