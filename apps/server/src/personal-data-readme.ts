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
    for (const { name, words } of present)
      lines.push(words === undefined ? `- ${name}` : `- ${name}: ${words.holds} ${words.use}`);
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

export interface InvoiceCustomerReadmeInput {
  readonly language: OutputLanguage;
  /** `taxpayer.legal_name`, or null when there is no taxpayer row. */
  readonly venue: string | null;
  readonly files?: readonly string[];
  readonly customer: string;
  /** YYYY-MM-DD, the venue's date. */
  readonly date: string;
  readonly privacyNoticeUrl?: string;
  /** Whether any invoice in the download has `taxRecord: true`. */
  readonly anyTaxRecord: boolean;
  /** Whether any invoice in the download has an email. */
  readonly anyEmail: boolean;
  readonly hasStaffNotes?: boolean;
}

export function invoiceCustomerReadme(input: InvoiceCustomerReadmeInput): string {
  const w = PERSONAL_DATA_README_WORDS[input.language];
  const own = INVOICE_CUSTOMER_README_WORDS[input.language];
  const venue = input.venue ?? w.unnamedVenue;
  const invoices = input.files?.includes("invoices.json") ?? true;
  const details = input.files?.includes("customer.json");
  const lines: string[] = [
    fillTemplate(w.title, { venue }),
    fillTemplate(w.prepared, { name: input.customer, date: input.date }),
    "",
    w.filesHeading,
  ];
  if (details)
    lines.push(`- customer.json: ${own.details}${input.hasStaffNotes ? " " + own.staffNotes : ""}`);
  if (invoices) lines.push(`- invoices.json: ${own.holds} ${own.use}`, `- invoices/: ${own.pdfs}`);
  lines.push(w.machineReadable, own.notFound, "", w.originHeading);
  if (invoices) lines.push(own.origin);
  if (details) lines.push(own.detailsOrigin);
  lines.push("", w.sentToHeading, `- ${w.backup}`);
  if (input.anyTaxRecord) lines.push(`- ${own.taxRecord}`);
  if (input.anyEmail) lines.push(`- ${own.email}`);
  lines.push("", w.keptHeading);
  if (invoices) lines.push(...own.kept.map((s) => `- ${s}`));
  lines.push(`- ${w.decides}`, "", w.rightsHeading, w.rights);
  lines.push(askLine(w, venue, input.privacyNoticeUrl));
  return `${lines.join("\n")}\n`;
}
