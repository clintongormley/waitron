import type { WaitingUiLocale } from "./waiting-page.js";

type RecoveryDetail = readonly [label: string, value: string];

const freeSpaceCa = (amount: string): RecoveryDetail => [
  "Espai lliure al disc del servidor",
  `${amount}.`,
];
export const FREE_SPACE = {
  "eu-ES": (amount: string): RecoveryDetail => [
    "Waitron zerbitzariaren diskoan libre dagoen lekua",
    amount + ".",
  ],
  "en-GB": (amount: string): RecoveryDetail => ["Free space on the box's disk", `${amount}.`],
  "es-ES": (amount: string): RecoveryDetail => [
    "Espacio libre en el disco del servidor",
    `${amount}.`,
  ],
  "gl-ES": (amount: string): RecoveryDetail => ["Espazo libre no disco do servidor", amount + "."],
  "ca-ES": freeSpaceCa,
  "ca-ES-valencia": freeSpaceCa,
};

interface RecoveryPageWords {
  heading: string;
  retry: string;
  reportSent: string;
}
const pageCa: RecoveryPageWords = {
  reportSent: "S’ha enviat un informe a Waitron.",
  heading: "Waitron no s’ha iniciat",
  retry: "Torna-ho a provar",
};
export const RECOVERY_PAGE_WORDS: Readonly<Record<WaitingUiLocale, RecoveryPageWords>> = {
  "ca-ES": pageCa,
  "ca-ES-valencia": pageCa,
  "eu-ES": {
    reportSent: "Txosten bat bidali da Waitronera.",
    heading: "Waitron ez da abiarazi",
    retry: "Saiatu berriro",
  },
  "gl-ES": {
    reportSent: "Enviouse un informe a Waitron.",
    heading: "Waitron non se iniciou",
    retry: "Téntao de novo",
  },
  "en-GB": {
    reportSent: "A report has been sent to Waitron.",
    heading: "Waitron did not start",
    retry: "Try again",
  },
  "es-ES": {
    reportSent: "Se ha enviado un informe a Waitron.",
    heading: "Waitron no ha arrancado",
    retry: "Reintentar",
  },
};
