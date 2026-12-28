import type { WaitingUiLocale } from "./waiting-page.js";
import type { RecoveryLevel } from "../recovery-state.js";

export type RecoveryDetail = readonly [label: string, value: string];

const levelsEsGl: Readonly<Record<RecoveryLevel, string>> = {
  normal: "normal",
  recovery: "recuperación",
};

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
  details: string;
  logTail: string;
  lastFailure: (at: string) => string;
  status: (level: RecoveryLevel, failures: number) => RecoveryDetail;
  stoppedStatus: (level: RecoveryLevel) => RecoveryDetail;
  uncountedStatus: (level: RecoveryLevel) => RecoveryDetail;
  refusedAtStartStatus: (level: RecoveryLevel) => RecoveryDetail;
  freeSpace: (amount: string) => RecoveryDetail;
  unknownSpace: string;
  missingTriggers: (names: string) => RecoveryDetail;
  changedTriggers: (names: string) => RecoveryDetail;
  lastError: (code: string, at: string) => RecoveryDetail;
  noCode: string;
  noTime: string;
  noLog: string;
  logHidden: string;
  reportSent: string;
}
const levelsEu = { normal: "normala", recovery: "berreskuratzea" };
const levelsCa = { normal: "normal", recovery: "recuperació" };
const pageCa: RecoveryPageWords = {
  reportSent: "S’ha enviat un informe a Waitron.",
  heading: "Waitron no s’ha iniciat",
  stoppedHeading: "Waitron s’ha aturat",
  retry: "Torna a provar l’inici normal",
  details: "Detalls",
  logTail: "Final del registre",
  lastFailure: (at) => `Per què ha fallat l’últim inici (${at})`,
  status: (level, n) => ["Nivell", `${levelsCa[level]}. Intents fallits: ${n}.`],
  stoppedStatus: (level) => ["Nivell", `${levelsCa[level]}. S’ha aturat mentre funcionava.`],
  uncountedStatus: (level) => [
    "Nivell",
    `${levelsCa[level]}. No s’ha comptat l’inici perquè el disc és ple.`,
  ],
  refusedAtStartStatus: (level) => [
    "Nivell",
    `${levelsCa[level]}. S’ha rebutjat l’inici abans de començar i no s’ha comptat.`,
  ],
  freeSpace: freeSpaceCa,
  unknownSpace: "desconegut",
  missingTriggers: (names) => ["Disparadors que falten", names],
  changedTriggers: (names) => ["Disparadors modificats", names],
  lastError: (code, at) => ["Últim error", `${code}, data: ${at}`],
  noCode: "cap",
  noTime: "mai",
  noLog: "(encara no hi ha cap registre)",
  logHidden:
    "El registre i el motiu de l’error de l’últim inici estan ocults perquè no s’ha pogut llegir un fitxer de configuració del servidor o perquè un valor secret té menys de 8 caràcters i no es pot ocultar amb seguretat.",
};
export const RECOVERY_PAGE_WORDS: Readonly<Record<WaitingUiLocale, RecoveryPageWords>> = {
  "ca-ES": pageCa,
  "ca-ES-valencia": {
    ...pageCa,
    stoppedHeading: "Waitron s’ha parat",
    stoppedStatus: (level) => ["Nivell", `${levelsCa[level]}. S’ha parat mentre funcionava.`],
  },
  "eu-ES": {
    reportSent: "Txosten bat bidali da Waitronera.",
    heading: "Waitron ez da abiarazi",
    stoppedHeading: "Waitron gelditu egin da",
    retry: "Saiatu berriro normal abiarazten",
    details: "Xehetasunak",
    logTail: "Erregistroaren azken lerroak",
    lastFailure: (at) => `Zergatik huts egin duen azken abioak (${at})`,
    status: (level, failures) => [
      "Maila",
      `${levelsEu[level]}. ${failures === 1 ? "Behin" : failures + " aldiz"} huts egin du.`,
    ],
    stoppedStatus: (level) => ["Maila", `${levelsEu[level]}. Martxan zegoela gelditu da.`],
    uncountedStatus: (level) => [
      "Maila",
      `${levelsEu[level]}. Diskoa beteta dagoenez, abio hau ez da zenbatu.`,
    ],
    refusedAtStartStatus: (level) => [
      "Maila",
      `${levelsEu[level]}. Abio hau hasi aurretik ukatu da eta ez da zenbatu.`,
    ],
    freeSpace: FREE_SPACE["eu-ES"],
    unknownSpace: "ezezaguna",
    missingTriggers: (names) => ["Falta diren abiarazleak", names],
    changedTriggers: (names) => ["Aldatutako abiarazleak", names],
    lastError: (code, at) => ["Azken errorea", `${code} (${at})`],
    noCode: "bat ere ez",
    noTime: "inoiz ez",
    noLog: "(oraindik ez dago erregistrorik)",
    logHidden:
      "Erregistroa eta azken abioaren hutsegitearen arrazoia ezkutatuta daude. Ezin izan da Waitron zerbitzariko ezarpen-fitxategi bat irakurri, edo balio sekretu batek 8 karaktere baino gutxiago ditu eta ezin da modu seguruan ezkutatu.",
  },
  "gl-ES": {
    reportSent: "Enviouse un informe a Waitron.",
    heading: "Waitron non se iniciou",
    stoppedHeading: "Waitron detívose",
    retry: "Volve tentar un arranque normal",
    details: "Detalles",
    logTail: "Final do rexistro",
    lastFailure: (at) => "Por que fallou o último inicio (" + at + ")",
    status: (level, n) => ["Nivel", levelsEsGl[level] + ". Intentos fallidos: " + n + "."],
    stoppedStatus: (level) => ["Nivel", levelsEsGl[level] + ". Detívose mentres funcionaba."],
    uncountedStatus: (level) => [
      "Nivel",
      levelsEsGl[level] + ". Non se contou este inicio porque o disco está cheo.",
    ],
    refusedAtStartStatus: (level) => [
      "Nivel",
      levelsEsGl[level] + ". Rexeitouse este inicio antes de comezar e non se contou.",
    ],
    freeSpace: FREE_SPACE["gl-ES"],
    unknownSpace: "descoñecido",
    missingTriggers: (names) => ["Disparadores que faltan", names],
    changedTriggers: (names) => ["Disparadores modificados", names],
    lastError: (code, at) => ["Último erro", code + ", data: " + at],
    noCode: "ningún",
    noTime: "nunca",
    noLog: "(aínda non hai rexistro)",
    logHidden:
      "Ocúltanse o rexistro e o motivo polo que fallou o último inicio porque non se puido ler un ficheiro de configuración do servidor ou un valor secreto ten menos de 8 caracteres e non se pode ocultar con seguridade.",
  },
  "en-GB": {
    reportSent: "A report has been sent to Waitron.",
    heading: "Waitron did not start",
    stoppedHeading: "Waitron stopped",
    retry: "Retry a normal boot",
    details: "Details",
    logTail: "Log tail",
    lastFailure: (at) => `Why the last start failed (${at})`,
    status: (level, failures) => ["Level", `${level}. Failed ${failures} times.`],
    stoppedStatus: (level) => ["Level", `${level}. Stopped while running.`],
    uncountedStatus: (level) => [
      "Level",
      `${level}. This start was not counted: the disk is full.`,
    ],
    refusedAtStartStatus: (level) => [
      "Level",
      `${level}. This start was refused before it began, and was not counted.`,
    ],
    freeSpace: FREE_SPACE["en-GB"],
    unknownSpace: "unknown",
    missingTriggers: (names) => ["Missing triggers", `${names}`],
    changedTriggers: (names) => ["Changed triggers", `${names}`],
    lastError: (code, at) => ["Last error", `${code} at ${at}`],
    noCode: "none",
    noTime: "never",
    noLog: "(no log yet)",
    logHidden:
      "The log, and why the last start failed, are hidden: a settings file on the box could not be read, or a secret value has fewer than 8 characters and cannot be hidden safely.",
  },
  "es-ES": {
    reportSent: "Se ha enviado un informe a Waitron.",
    heading: "Waitron no ha arrancado",
    stoppedHeading: "Waitron se ha detenido",
    retry: "Reintentar un arranque normal",
    details: "Detalles",
    logTail: "Final del registro",
    lastFailure: (at) => `Por qué falló el último arranque (${at})`,
    status: (level, failures) => ["Nivel", `${levelsEsGl[level]}. Intentos fallidos: ${failures}.`],
    stoppedStatus: (level) => ["Nivel", `${levelsEsGl[level]}. Se detuvo mientras funcionaba.`],
    uncountedStatus: (level) => [
      "Nivel",
      `${levelsEsGl[level]}. Este arranque no se ha contado: el disco está lleno.`,
    ],
    refusedAtStartStatus: (level) => [
      "Nivel",
      `${levelsEsGl[level]}. Este arranque se rechazó antes de empezar y no se ha contado.`,
    ],
    freeSpace: FREE_SPACE["es-ES"],
    unknownSpace: "desconocido",
    missingTriggers: (names) => ["Disparadores que faltan", `${names}`],
    changedTriggers: (names) => ["Disparadores cambiados", `${names}`],
    lastError: (code, at) => ["Último error", `${code}, fecha: ${at}`],
    noCode: "ninguno",
    noTime: "nunca",
    noLog: "(todavía no hay registro)",
    logHidden:
      "El registro y el motivo por el que falló el último arranque están ocultos: no se pudo leer un archivo de configuración del servidor, o un valor secreto tiene menos de 8 caracteres y no se puede ocultar con seguridad.",
  },
};
