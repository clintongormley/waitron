import type { Transaction } from "@waitron/db";
import { readContentLanguages } from "./content-languages.js";
import { readReceiptLanguage } from "./operations.js";

/** The languages a guest is offered; `fallback` is the venue's receipt language. */
export async function readGuestLanguages(tx: Transaction) {
  const { locale: fallback } = await readReceiptLanguage(tx);
  return { languages: await readContentLanguages(tx, fallback), fallback };
}

export async function offersGuestLanguage(tx: Transaction, language: string) {
  return (await readGuestLanguages(tx)).languages.languages.includes(language);
}
