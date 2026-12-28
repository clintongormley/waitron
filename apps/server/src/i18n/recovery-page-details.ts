import type { WaitingUiLocale } from "./waiting-page.js";

export type RecoveryDetail = readonly [label: string, value: string];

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
  stoppedHeading: string;
  retry: string;
  reportSent: string;
}
const pageCa: RecoveryPageWords = {
  reportSent: "S’ha enviat un informe a Waitron.",
  heading: "Waitron no s’ha iniciat",
  stoppedHeading: "Waitron s’ha aturat",
  retry: "Torna a provar l’inici normal",
};
export const RECOVERY_PAGE_WORDS: Readonly<Record<WaitingUiLocale, RecoveryPageWords>> = {
  "ca-ES": pageCa,
  "ca-ES-valencia": {
    ...pageCa,
    stoppedHeading: "Waitron s’ha parat",
  },
  "eu-ES": {
    reportSent: "Txosten bat bidali da Waitronera.",
    heading: "Waitron ez da abiarazi",
    stoppedHeading: "Waitron gelditu egin da",
    retry: "Saiatu berriro normal abiarazten",
  },
  "gl-ES": {
    reportSent: "Enviouse un informe a Waitron.",
    heading: "Waitron non se iniciou",
    stoppedHeading: "Waitron detívose",
    retry: "Volve tentar un arranque normal",
  },
  "en-GB": {
    reportSent: "A report has been sent to Waitron.",
    heading: "Waitron did not start",
    stoppedHeading: "Waitron stopped",
    retry: "Retry a normal boot",
  },
  "es-ES": {
    reportSent: "Se ha enviado un informe a Waitron.",
    heading: "Waitron no ha arrancado",
    stoppedHeading: "Waitron se ha detenido",
    retry: "Reintentar un arranque normal",
  },
};
