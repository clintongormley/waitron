import type { OutputLanguage } from "./i18n/output-language.js";
import {
  CUSTOMER_COPY_README_WORDS,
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
  /** The name on the customer's newest invoice. */
  readonly customer: string;
  /** YYYY-MM-DD, the venue's date. */
  readonly date: string;
  readonly privacyNoticeUrl?: string;
  /** Whether any invoice in the download has `taxRecord: true`. */
  readonly anyTaxRecord: boolean;
  /** Whether any invoice in the download has an email. */
  readonly anyEmail: boolean;
}

export function invoiceCustomerReadme(input: InvoiceCustomerReadmeInput): string {
  const w = PERSONAL_DATA_README_WORDS[input.language];
  const own = INVOICE_CUSTOMER_README_WORDS[input.language];
  const venue = input.venue ?? w.unnamedVenue;
  const lines: string[] = [
    fillTemplate(w.title, { venue }),
    fillTemplate(w.prepared, { name: input.customer, date: input.date }),
    "",
    w.filesHeading,
    `- invoices.json: ${own.holds} ${own.use}`,
    `- invoices/: ${own.pdfs}`,
    w.machineReadable,
    own.notFound,
    "",
    w.originHeading,
    own.origin,
    "",
    w.sentToHeading,
    `- ${w.backup}`,
  ];
  if (input.anyTaxRecord) lines.push(`- ${own.taxRecord}`);
  if (input.anyEmail) lines.push(`- ${own.email}`);
  lines.push("", w.keptHeading, ...own.kept.map((s) => `- ${s}`));
  lines.push(`- ${w.decides}`, "", w.rightsHeading, w.rights);
  lines.push(askLine(w, venue, input.privacyNoticeUrl));
  return `${lines.join("\n")}\n`;
}

export interface CustomerCopyReadmeInput extends InvoiceCustomerReadmeInput {
  /** The names in the ZIP, README excluded. */
  readonly files: readonly string[];
  readonly anyStaffNotes: boolean;
  /** Whether a ticked visit also names somebody the copy is not for. */
  readonly leftOut: boolean;
}

export function customerCopyReadme(input: CustomerCopyReadmeInput): string {
  const w = PERSONAL_DATA_README_WORDS[input.language];
  const invoice = INVOICE_CUSTOMER_README_WORDS[input.language];
  const own = CUSTOMER_COPY_README_WORDS[input.language];
  const venue = input.venue ?? w.unnamedVenue;
  const invoices = input.files.includes("invoices.json");
  const receipts = input.files.some((name) => name.startsWith("receipts/"));
  const lines = [
    fillTemplate(w.title, { venue }),
    fillTemplate(w.prepared, { name: input.customer, date: input.date }),
    "",
    w.filesHeading,
    `- customer.json: ${own.details}${input.anyStaffNotes ? ` ${own.staffNotes}` : ""}`,
    ...(receipts ? [`- receipts/: ${own.receipts}`] : []),
    ...(invoices
      ? [`- invoices.json: ${own.invoices} ${invoice.use}`, `- invoices/: ${invoice.pdfs}`]
      : []),
    w.machineReadable,
    own.covers,
    ...(input.leftOut ? [own.leftOut] : []),
    "",
    w.originHeading,
    own.origin,
    ...(invoices ? [invoice.origin] : []),
    "",
    w.sentToHeading,
    `- ${w.backup}`,
    ...(input.anyTaxRecord ? [`- ${invoice.taxRecord}`] : []),
    ...(input.anyEmail ? [`- ${own.email}`] : []),
    "",
    w.keptHeading,
    ...(invoices ? [`- ${invoice.kept[0]!}`] : []),
    ...(input.anyEmail ? [`- ${own.keptEmail}`] : []),
    `- ${w.decides}`,
    "",
    w.rightsHeading,
    w.rights,
    askLine(w, venue, input.privacyNoticeUrl),
  ];
  return `${lines.join("\n")}\n`;
}
