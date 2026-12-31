import type { OutputLanguage } from "./i18n/output-language.js";
import {
  INVOICE_CUSTOMER_README_WORDS,
  PERSONAL_DATA_README_WORDS,
  type ReadmeWords,
} from "./i18n/personal-data-readme.js";
import { fillTemplate } from "./fill-template.js";

export interface PersonalDataReadmeInput {
  readonly language: OutputLanguage;
  /** `taxpayer.legal_name`, or null when there is no taxpayer row. */
  readonly venue: string | null;
  /** The person's display name. */
  readonly person: string;
  readonly payOmitted?: boolean;
  /** YYYY-MM-DD, the venue's date. */
  readonly date: string;
  readonly privacyNoticeUrl?: string;
  /** The names in the ZIP, in ZIP order, README excluded. */
  readonly files: readonly string[];
}

export function personalDataReadme(input: PersonalDataReadmeInput): string {
  const w = PERSONAL_DATA_README_WORDS[input.language];
  const venue = input.venue ?? w.unnamedVenue;
  const present = input.files.map((name) => ({
    name,
    words: Object.hasOwn(w.files, name) ? w.files[name] : undefined,
  }));
  const lines: string[] = [
    fillTemplate(w.title, { venue }),
    fillTemplate(w.prepared, { name: input.person, date: input.date }),
    "",
  ];
  if (present.length > 0) {
    lines.push(w.filesHeading);
    for (const { name, words } of present) {
      const pay =
        name === "employment.json"
          ? (input.payOmitted ? w.employmentWithoutPay : w.employmentWithPay) + " "
          : "";
      lines.push(
        words === undefined ? `- ${name}` : `- ${name}: ${words.holds} ${pay}${words.use}`,
      );
    }
    if (present.some(({ name }) => name.endsWith(".json"))) lines.push(w.machineReadable);
    lines.push("");
  }
  lines.push(w.originHeading, w.origin, "");
  lines.push(w.sentToHeading, `- ${w.backup}`);
  for (const { words } of present) for (const s of words?.sentTo ?? []) lines.push(`- ${s}`);
  lines.push("", w.keptHeading);
  for (const { words } of present) for (const s of words?.kept ?? []) lines.push(`- ${s}`);
  lines.push(`- ${w.decides}`, "", w.rightsHeading, w.rights);
  lines.push(askLine(w, venue, input.privacyNoticeUrl));
  return `${lines.join("\n")}\n`;
}

function askLine(w: ReadmeWords, venue: string, privacyNoticeUrl: string | undefined): string {
  const ask = fillTemplate(w.ask, { venue });
  return privacyNoticeUrl === undefined
    ? ask
    : `${ask} ${fillTemplate(w.notice, { url: privacyNoticeUrl })}`;
}

export interface CustomerCopyReadmeInput extends Omit<PersonalDataReadmeInput, "person"> {
  /** How the copy names the customer. */
  readonly customer: string;
  /** Whether any invoice in the download has `taxRecord: true`. */
  readonly anyTaxRecord: boolean;
  /** Whether any invoice or receipt in the download has an email. */
  readonly anyEmail: boolean;
  readonly anyBookingNotes: boolean;
  /** Whether any booking in the download was asked about allergens. */
  readonly anyAllergens: boolean;
  /** Whether staff had to answer any booking in the download. */
  readonly anyAsks: boolean;
  /** Whether a ticked visit also holds something the copy leaves out. */
  readonly leftOut: boolean;
}

export function customerCopyReadme(input: CustomerCopyReadmeInput): string {
  const w = PERSONAL_DATA_README_WORDS[input.language];
  const own = INVOICE_CUSTOMER_README_WORDS[input.language];
  const venue = input.venue ?? w.unnamedVenue;
  const invoices = input.files.includes("invoices.json");
  const receipts = input.files.some((name) => name.startsWith("receipts/"));
  const lines = [
    fillTemplate(w.title, { venue }),
    fillTemplate(w.prepared, { name: input.customer, date: input.date }),
    "",
    w.filesHeading,
    [
      `- customer.json: ${own.details}`,
      ...(input.anyBookingNotes ? [own.notes] : []),
      ...(input.anyAllergens ? [own.allergens] : []),
      ...(input.anyAsks ? [own.asks] : []),
    ].join(" "),
    ...(receipts ? [`- receipts/: ${own.receipts}`] : []),
    ...(invoices
      ? [`- invoices.json: ${own.invoices} ${own.use}`, `- invoices/: ${own.pdfs}`]
      : []),
    w.machineReadable,
    own.covers,
    ...(input.leftOut ? [own.leftOut] : []),
    "",
    w.originHeading,
    own.origin,
    ...(invoices ? [own.invoiceOrigin] : []),
    "",
    w.sentToHeading,
    `- ${w.backup}`,
    ...(input.anyTaxRecord ? [`- ${own.taxRecord}`] : []),
    ...(input.anyEmail ? [`- ${own.email}`] : []),
    "",
    w.keptHeading,
    ...(invoices ? [`- ${own.kept}`] : []),
    ...(input.anyEmail ? [`- ${own.keptEmail}`] : []),
    `- ${w.decides}`,
    "",
    w.rightsHeading,
    w.rights,
    askLine(w, venue, input.privacyNoticeUrl),
  ];
  return `${lines.join("\n")}\n`;
}
