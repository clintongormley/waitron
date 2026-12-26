export interface PrinterDetailWords {
  receipt: string;
  letter: string;
  busy: string;
  switchedOff: string;
}

const ENGLISH: PrinterDetailWords = {
  receipt: "receipt paper",
  letter: "Letter",
  busy: "busy",
  switchedOff: "switched off",
};

const SPANISH: PrinterDetailWords = {
  receipt: "papel de ticket",
  letter: "Carta",
  busy: "ocupada",
  switchedOff: "desactivada",
};

const CATALAN: PrinterDetailWords = {
  receipt: "paper de tiquet",
  letter: "Carta",
  busy: "en ús",
  switchedOff: "desactivada",
};

const GALICIAN: PrinterDetailWords = {
  receipt: "papel de tícket",
  letter: "Carta",
  busy: "ocupada",
  switchedOff: "desactivada",
};

const BASQUE: PrinterDetailWords = {
  receipt: "tiket-papera",
  letter: "Letter",
  busy: "lanpetuta",
  switchedOff: "desaktibatuta",
};

/** Valencian has no forms of its own for these words, so it shares Catalan's. */
export function printerDetailWords(language: string): PrinterDetailWords {
  const primary = language.toLowerCase().split("-")[0];
  if (primary === "ca") return CATALAN;
  if (primary === "eu") return BASQUE;
  if (primary === "gl") return GALICIAN;
  return primary === "es" ? SPANISH : ENGLISH;
}
