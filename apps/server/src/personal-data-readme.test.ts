import { describe, expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import type { Database } from "@waitron/db";
import { personalDataParts } from "@waitron/module";
import {
  INVOICE_CUSTOMER_README_WORDS,
  PERSONAL_DATA_README_WORDS,
} from "./i18n/personal-data-readme.js";
import {
  customerCopyReadme,
  personalDataReadme,
  type CustomerCopyReadmeInput,
  type PersonalDataReadmeInput,
} from "./personal-data-readme.js";
import { personalDataServerParts } from "./personal-data-export-api.js";

const base: PersonalDataReadmeInput = {
  language: "en",
  venue: "Example Bar S.L.",
  person: "Martha Lewis",
  date: "2026-10-05",
  privacyNoticeUrl: "https://examplebar.example/privacy",
  files: ["profile.json", "sign-in.json"],
};

const PROFILE_LINE =
  "- profile.json: your name, contact details, language, role and account status. Used to run the venue, contact you and decide what you may do.";
const SIGN_IN_LINE =
  "- sign-in.json: how you sign in: whether you have a PIN, a password, an authenticator app or a Google login (never the secrets themselves), your passkeys, how many recovery codes you have, your sign-ins, the account emails issued to you and any setup you started but did not finish. Used to keep your account secure.";
const MACHINE = "The .json files are a machine-readable copy you can take to another service.";
const ORIGIN = `Where it came from
You, or a supervisor, manager or admin at the venue, entered your details, or they were imported when the box was set up; the rest was recorded automatically as you used Waitron.`;
const BACKUP =
  "- If the venue has set up backups, they hold a copy of the whole database, this data included, wherever the venue keeps them.";
const CONFIG_EXPORT =
  "- A manager or admin can download a configuration export that holds your name, contact details, language, role and account status, including after you leave; they protect it with a passphrase they choose.";
const EMAIL =
  "- Account emails (invitations, password resets and email-change codes) are sent through the email service the venue set up, when it has one.";
const GOOGLE =
  "- If you link a Google login, the box asks Google to confirm who you are each time you link or use it, and keeps Google's identifier for your account; this file says only whether one is linked.";
const PROFILE_KEPT =
  "- Your profile stays on the box after your account is disabled: nothing in the box deletes it.";
const DISABLE_KEPT =
  "- When your account is disabled, your PIN, password, passkeys, authenticator app, recovery codes and Google login are deleted from the box.";
const SESSIONS_KEPT =
  "- Your till sign-in sessions stay on the box after they end. When you sign out, the box deletes your current dashboard session. Dashboard sessions you leave open stay on the box, even after they time out. Dashboard sign-ins and sign-outs are recorded in activity history, which the box keeps for 30 days.";
const CLEANUP_KEPT =
  "- The record of an account email that was used or has expired is deleted when another of the same kind is issued to you; an unfinished Google link is deleted the next time anyone starts a Google sign-in or link after it has expired.";
const DECIDES = "- Ask the venue how long it keeps your data and why; its privacy notice may say.";
const RIGHTS = `Your rights
You may ask the venue to correct or delete your data, to limit its use, or to give you another copy in a form you can take to another service, and you may object to its use. It must answer within one month; if it needs longer, up to two more months, it must tell you so, and why, within that first month. You may also complain to a data-protection authority.`;
const HEAD = `Your data held by Example Bar S.L.
Prepared for Martha Lewis on 2026-10-05.`;
const ASK =
  "Contact Example Bar S.L. to ask. Its privacy notice: https://examplebar.example/privacy";

function spanishReadme(files: readonly string[]): string {
  const w = PERSONAL_DATA_README_WORDS.es;
  const words = files.map((name) => w.files[name]!);
  const venue = "Example Bar S.L.";
  const lines = [
    w.title.replace("{venue}", () => venue),
    w.prepared.replace("{name}", () => "Martha Lewis").replace("{date}", () => "2026-10-05"),
    "",
    w.filesHeading,
    ...files.map((name, index) =>
      name === "employment.json"
        ? `- ${name}: ${words[index]!.holds} ${w.employmentWithPay} ${words[index]!.use}`
        : `- ${name}: ${words[index]!.holds} ${words[index]!.use}`,
    ),
    w.machineReadable,
    "",
    w.originHeading,
    w.origin,
    "",
    w.sentToHeading,
    `- ${w.backup}`,
    ...words.flatMap((file) => file.sentTo ?? []).map((s) => `- ${s}`),
    "",
    w.keptHeading,
    ...words.flatMap((file) => file.kept ?? []).map((s) => `- ${s}`),
    `- ${w.decides}`,
    "",
    w.rightsHeading,
    w.rights,
    `${w.ask.replace("{venue}", () => venue)} ${w.notice.replace("{url}", () => "https://examplebar.example/privacy")}`,
  ];
  return `${lines.join("\n")}\n`;
}

describe("personalDataReadme", () => {
  it("writes every section in English", () => {
    expect(personalDataReadme(base)).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
${SIGN_IN_LINE}
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}
${EMAIL}
${GOOGLE}

How long it is kept
${PROFILE_KEPT}
${DISABLE_KEPT}
${SESSIONS_KEPT}
${CLEANUP_KEPT}
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("writes every section in Spanish from the Spanish words", () => {
    const w = PERSONAL_DATA_README_WORDS.es;
    const profile = w.files["profile.json"]!;
    const signIn = w.files["sign-in.json"]!;
    expect(profile.sentTo).toHaveLength(1);
    expect(signIn.sentTo).toHaveLength(2);
    expect(profile.kept).toHaveLength(1);
    expect(signIn.kept).toHaveLength(3);
    expect(personalDataReadme({ ...base, language: "es" })).toBe(
      spanishReadme(["profile.json", "sign-in.json"]),
    );
  });

  it("never prints a double full stop after a legal name ending in one", () => {
    for (const language of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
      const lines = personalDataReadme({ ...base, language }).split("\n");
      expect(
        lines.filter((line) => line.includes("..")),
        language,
      ).toEqual([]);
    }
  });

  it("leaves out the files block and every file's lines when there are no files", () => {
    expect(personalDataReadme({ ...base, files: [] })).toBe(`${HEAD}

${ORIGIN}

Who else receives it
${BACKUP}

How long it is kept
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("prints only the lines of the one file present", () => {
    expect(personalDataReadme({ ...base, files: ["profile.json"] })).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}

How long it is kept
${PROFILE_KEPT}
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("names a file with no words alone", () => {
    expect(personalDataReadme({ ...base, files: ["profile.json", "extra.json"] })).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
- extra.json
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}

How long it is kept
${PROFILE_KEPT}
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("prints no machine-readable line when no file ends .json", () => {
    expect(personalDataReadme({ ...base, files: ["notes.csv"] })).toBe(`${HEAD}

What each file holds
- notes.csv

${ORIGIN}

Who else receives it
${BACKUP}

How long it is kept
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("treats a file named after an inherited object key as a file with no words", () => {
    expect(personalDataReadme({ ...base, files: ["constructor"] })).toBe(`${HEAD}

What each file holds
- constructor

${ORIGIN}

Who else receives it
${BACKUP}

How long it is kept
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("names the venue generically and ends at the ask line with no name and no notice", () => {
    const { privacyNoticeUrl: _omitted, ...rest } = base;
    void _omitted;
    const text = personalDataReadme({ ...rest, venue: null, files: [] });
    expect(text).toBe(`Your data held by the venue
Prepared for Martha Lewis on 2026-10-05.

${ORIGIN}

Who else receives it
${BACKUP}

How long it is kept
${DECIDES}

${RIGHTS}
Contact the venue to ask.
`);
  });

  it("puts the venue and person in literally, replacement patterns included", () => {
    const text = personalDataReadme({ ...base, venue: "$& Bar", person: "$1 Anna", files: [] });
    expect(text).toBe(`Your data held by $& Bar
Prepared for $1 Anna on 2026-10-05.

${ORIGIN}

Who else receives it
${BACKUP}

How long it is kept
${DECIDES}

${RIGHTS}
Contact $& Bar to ask. Its privacy notice: https://examplebar.example/privacy
`);
  });

  // Weaker than its name: it sees module parts only, not a file the server adds itself.
  it("has words in both languages for every module file", () => {
    const names = personalDataParts(ALL_MODULES).flatMap((p) => p.part.files);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(PERSONAL_DATA_README_WORDS.en.files[name], `en ${name}`).toBeDefined();
      expect(PERSONAL_DATA_README_WORDS.es.files[name], `es ${name}`).toBeDefined();
    }
    const en = PERSONAL_DATA_README_WORDS.en.files;
    const es = PERSONAL_DATA_README_WORDS.es.files;
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
    for (const name of Object.keys(en)) {
      expect(es[name]?.sentTo?.length ?? 0, `${name} sentTo`).toBe(en[name]?.sentTo?.length ?? 0);
      expect(es[name]?.kept?.length ?? 0, `${name} kept`).toBe(en[name]?.kept?.length ?? 0);
    }
  });
  it.each([
    ["en", "draft take-overs", "station IDs", "you resolved", "department IDs"],
    [
      "es",
      "tomas de control de borradores",
      "identificadores de las estaciones",
      "resolviste",
      "identificadores de los departamentos",
    ],
  ] as const)(
    "describes service actions and resolved transfers in %s",
    (language, drafts, stationIds, resolved, departmentIds) => {
      const readme = personalDataReadme({
        language,
        venue: "Venue",
        person: "Staff",
        date: "2026-11-21",
        files: ["service-actions.json", "department-transfers.json"],
      });
      const lines = readme.split("\n");
      const service = lines.find((line) => line.startsWith("- service-actions.json:")) ?? "";
      const transfers = lines.find((line) => line.startsWith("- department-transfers.json:")) ?? "";
      expect(service).toContain(drafts);
      expect(service).toContain(stationIds);
      expect(transfers).toContain(resolved);
      expect(transfers).toContain(departmentIds);
    },
  );

  it("has words in both languages for every file the server adds itself", () => {
    const stubDb = {} as Database;
    const names = personalDataServerParts(ALL_MODULES, stubDb).flatMap((p) => p.part.files);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(PERSONAL_DATA_README_WORDS.en.files[name], `en ${name}`).toBeDefined();
      expect(PERSONAL_DATA_README_WORDS.es.files[name], `es ${name}`).toBeDefined();
    }
  });

  const WORKFORCE_FILES = [
    "profile.json",
    "sign-in.json",
    "employment.json",
    "rota.json",
    "absences.json",
    "attendance.json",
    "staff-roles.json",
    "time-record.pdf",
    "time-record.xlsx",
  ];

  it("writes every section in English with the workforce and time-record files", () => {
    expect(personalDataReadme({ ...base, files: WORKFORCE_FILES })).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
${SIGN_IN_LINE}
- employment.json: the start and end dates of your contracts, and their terms from each date they took effect: full or part time, minutes per week, the rule profile, any rules that differ for you and, if known, who recorded the terms; your figures from before Waitron, each time they were saved: the day your hours count from, the hours you had worked, the holiday you had taken and the time off owed to you, with the date to take it by; the hours and holidays added to payroll by hand, including any removed again; and corrections to your time off owed, hours to make up or holidays left, with their reason. For these figures, additions and corrections it also says who recorded them, if known, and who removed an addition. It also holds any pay recorded for you from each date it changed. The venue uses your contracted minutes to calculate extra hours.
- rota.json: your shifts (their times, when each was first published with those times and the state of its rota), the days and times you cannot work or prefer (weekday 0 is Sunday, 6 is Saturday), with who recorded them, and the shift swaps you asked for or were offered, with the other person's name and who decided them. If a manager declined a swap, you also get any reason they gave. Used to plan the rota.
- absences.json: your absences: the kind (holiday, sick leave, other leave or unpaid), the dates, whether it was approved, who decided it and any note. If a manager declined your request, you also get any reason they gave. For each change you get the previous dates, the new last day or cancellation, who changed it and when. Used to plan the rota around your time off.
- attendance.json: the questions the box asked you about missing clock-in or clock-out times or an automatic clock-out, the reminder email about a question on missing times, if the box prepared one, the answers you or a supervisor, manager or admin gave and who authorised them, and the activity (sign-ins, orders, payments, breaks) the box records to notice them. Used to keep your working-time record complete.
- staff-roles.json: the staff roles you can fill, and the area and staff role of each of your shifts that has been given one. Used to plan who covers each area.
- time-record.pdf: your working-time record at this venue: when you started and finished work, your breaks, every correction and decision, and the closed periods, as the working-time export shows it. Kept as the venue's record of the hours you worked.
- time-record.xlsx: the same working-time record as time-record.pdf, as a spreadsheet file. Kept as the venue's record of the hours you worked.
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}
${EMAIL}
${GOOGLE}
- A manager or admin can download a configuration export that holds your employment contracts and your figures from before Waitron, including after you leave. It holds your pay only if their access includes it.
- A manager or admin can download a configuration export that holds the days and times you cannot work or prefer, including after you leave.
- Reminder emails are sent through the email service the venue set up, when it has one.
- A manager or admin can download a configuration export that holds the staff roles you can fill, including after you leave.
- A manager or admin can download the working-time record, yours included; the record names who has the right to see it.

How long it is kept
${PROFILE_KEPT}
${DISABLE_KEPT}
${SESSIONS_KEPT}
${CLEANUP_KEPT}
- An employment contract can be removed only while its start date is still to come.
- A shift can be deleted only while its rota is a draft or while it is on no rota, and deleting it deletes the swaps that offer it; nothing in the box deletes your other swaps. While your account is active, a manager or admin can remove the days and times you cannot work or prefer, until they are over.
- Nothing in the box deletes an absence.
- Nothing in the box deletes these questions, emails, answers or activity records.
- A staff role is taken from you when a manager or admin changes who holds it or deletes the role; a shift's area and role are deleted with the shift.
- Nothing in the box deletes your working-time record, and the box refuses to change or delete an entry in it: a correction is added as a new entry.
- The record's "Keep until" date marks the end of the legal keeping time counted from the end of the period this copy covers, not from each entry's date.
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("writes every section in Spanish with the workforce and time-record files", () => {
    const w = PERSONAL_DATA_README_WORDS.es;
    const words = WORKFORCE_FILES.map((name) => ({ name, file: w.files[name] }));
    for (const { name, file } of words) expect(file, name).toBeDefined();
    expect(words.flatMap(({ file }) => file!.sentTo ?? [])).toHaveLength(8);
    expect(words.flatMap(({ file }) => file!.kept ?? [])).toHaveLength(11);
    expect(personalDataReadme({ ...base, language: "es", files: WORKFORCE_FILES })).toBe(
      spanishReadme(WORKFORCE_FILES),
    );
  });

  it("prints the time record's shared lines once when both its files are present", () => {
    const lines = personalDataReadme({
      ...base,
      files: ["time-record.pdf", "time-record.xlsx"],
    }).split("\n");
    expect(
      lines.filter((line) =>
        line.startsWith("- A manager or admin can download the working-time record"),
      ),
    ).toHaveLength(1);
    expect(
      lines.filter((line) => line.startsWith('- The record\'s "Keep until" date')),
    ).toHaveLength(1);
  });

  const ACTIONS_FILES_SET = ["profile.json", "sign-in.json", "actions.json"];

  it("writes every section in English with the actions file", () => {
    expect(personalDataReadme({ ...base, files: ACTIONS_FILES_SET })).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
${SIGN_IN_LINE}
- actions.json: the whole sales already recorded whose void you authorised, the refunds you asked for, authorised or recorded the outcome of, and the cash-drawer openings you made or authorised: how many of each; for each one, the invoice number where there is one, the amount where there is one and when it happened; for each refund, the tip it refunded, whether it was cash, card or outside Waitron and whether it went through, failed or is still waiting; for each opening, why the drawer opened and whether another person authorised it for the person who opened it; and for each refund and opening, your part in it. It also lists the cash you counted, added or took out, with a minus sign for cash out. A drawer close shows what went to the bank as a positive amount or zero. For each bill payment you requested or confirmed, it gives the amount, tip, method, status, when it was requested, the invoice number if the bill was invoiced and, if you confirmed the outcome, when the payment was recorded as received or failed. For each receipt reprint you requested, it gives the invoice number and request time. Kept to account for the money the venue takes and refunds.
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}
${EMAIL}
${GOOGLE}

How long it is kept
${PROFILE_KEPT}
${DISABLE_KEPT}
${SESSIONS_KEPT}
${CLEANUP_KEPT}
- Nothing in the box deletes a voided sale, a refund or a cash-drawer opening.
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("writes every section in Spanish with the actions file", () => {
    const w = PERSONAL_DATA_README_WORDS.es;
    const words = ACTIONS_FILES_SET.map((name) => ({ name, file: w.files[name] }));
    for (const { name, file } of words) expect(file, name).toBeDefined();
    const actions = w.files["actions.json"]!;
    expect(actions.sentTo).toBeUndefined();
    expect(actions.kept).toHaveLength(1);
    expect(personalDataReadme({ ...base, language: "es", files: ACTIONS_FILES_SET })).toBe(
      spanishReadme(ACTIONS_FILES_SET),
    );
  });

  it("describes the payment hold decisions in English", () => {
    expect(personalDataReadme({ ...base, files: ["payment-holds.json"] })).toContain(
      "- payment-holds.json: the order number for each payment hold you decided, what you decided and when. Kept to account for how the venue settled a payment discrepancy.",
    );
  });

  it("uses the Spanish description for a payment hold decision file", () => {
    const file = PERSONAL_DATA_README_WORDS.es.files["payment-holds.json"]!;
    expect(
      personalDataReadme({ ...base, language: "es", files: ["payment-holds.json"] }),
    ).toContain(`- payment-holds.json: ${file.holds} ${file.use}`);
  });

  const ADJUSTMENTS_FILES_SET = ["profile.json", "sign-in.json", "adjustments.json"];

  it("writes every section in English with the adjustments file", () => {
    expect(personalDataReadme({ ...base, files: ADJUSTMENTS_FILES_SET })).toBe(`${HEAD}

What each file holds
${PROFILE_LINE}
${SIGN_IN_LINE}
- adjustments.json: the item cancellations and discounts you made or approved for someone else: how many of each kind (cancel for a cancellation, comp for an item given free, discount_percent and discount_amount); for each one, when it happened, the order number, the item and how much of it (none for a discount on the whole bill), the percentage of a percentage discount, the amount it took off the bill, the list value of what it applied to (the item, or the whole bill), the reason chosen (none when no reason was given), how far the item had got (unsent, held, fired or served), whether the charge was kept, whether preparation had started, and your part in it. Kept to account for what is taken off the venue's bills, and who decided it.
${MACHINE}

${ORIGIN}

Who else receives it
${BACKUP}
${CONFIG_EXPORT}
${EMAIL}
${GOOGLE}

How long it is kept
${PROFILE_KEPT}
${DISABLE_KEPT}
${SESSIONS_KEPT}
${CLEANUP_KEPT}
- Nothing in the box deletes or changes a cancellation or discount once it is recorded.
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("writes every section in Spanish with the adjustments file", () => {
    const w = PERSONAL_DATA_README_WORDS.es;
    const words = ADJUSTMENTS_FILES_SET.map((name) => ({ name, file: w.files[name] }));
    for (const { name, file } of words) expect(file, name).toBeDefined();
    const adjustments = w.files["adjustments.json"]!;
    expect(adjustments.sentTo).toBeUndefined();
    expect(adjustments.kept).toHaveLength(1);
    expect(personalDataReadme({ ...base, language: "es", files: ADJUSTMENTS_FILES_SET })).toBe(
      spanishReadme(ADJUSTMENTS_FILES_SET),
    );
  });
});

const jordi: CustomerCopyReadmeInput = {
  language: "en",
  venue: "Example Bar S.L.",
  customer: "Jordi Puig",
  date: "2026-10-26",
  privacyNoticeUrl: "https://examplebar.example/privacy",
  files: ["customer.json", "invoices.json", "invoices/FF-1.pdf", "receipts/S-1.pdf"],
  anyBookingNotes: true,
  anyAllergens: true,
  anyAsks: true,
  anyTaxRecord: true,
  anyEmail: true,
  leftOut: true,
};

const INVOICE_TAX_RECORD =
  '- For each invoice marked "taxRecord": true in invoices.json, the venue\'s Waitron box keeps a tax record that it sends to the tax authority (in Spain, the Agencia Tributaria); that record holds the name and tax number on the invoice, not the address.';
const COPY_EMAIL =
  "- Receipts and invoices emailed to you are sent through the email service the venue set up.";
const NEVER_CHANGED =
  "- Nothing in the venue's Waitron box deletes or changes an issued invoice: the box refuses to.";

describe("customerCopyReadme", () => {
  it("writes every section in English", () => {
    expect(customerCopyReadme(jordi)).toBe(`Your data held by Example Bar S.L.
Prepared for Jordi Puig on 2026-10-26.

What each file holds
- customer.json: your bookings with their payments, your orders, your online payments, and the receipts the venue's Waitron box emailed you or tried to, with the name, phone and email held on each. The notes field holds the notes on the booking, written by you or by staff. The allergens field holds the allergens recorded on your booking; an empty list means you said you have none, and null means no answer is recorded. The asks field says why staff had to answer the request you sent: partySize, it was for more guests than the number in asksLimit; notice, it was sent fewer hours before the booking than the number in asksLimit; always, every request for that time needed an answer; null, staff did not have to answer.
- receipts/: a copy of each receipt that was emailed to you, as a PDF marked as a copy.
- invoices.json: your full invoices: for each one, its number, when it was issued, the name, tax number, country and address on it, its total, the name of its PDF, whether the venue's Waitron box keeps a tax record of it, and each time the box emailed it to an address of yours or tried to. Kept because an invoice must name its customer and the venue must keep a copy of each invoice it issues.
- invoices/: a copy of each of those invoices as a PDF, marked as a copy.
${MACHINE}
This copy covers only the visits the venue selected. The venue may hold more about you, such as other visits, details staff typed for an invoice on the bill itself, and printer records; ask the venue for those.
Some of these visits also hold details, payments, receipts or invoices that are not recorded as yours. This copy leaves them out.

Where it came from
The venue recorded these details when it took the booking or order, took the payment or sent the receipt.
Staff at the venue entered the name, tax number and address on each full invoice when it was asked for; the rest was recorded as each invoice was issued and sent.

Who else receives it
${BACKUP}
${INVOICE_TAX_RECORD}
${COPY_EMAIL}

How long it is kept
${NEVER_CHANGED}
- Nothing in the venue's Waitron box deletes the record of a receipt or invoice email.
${DECIDES}

${RIGHTS}
${ASK}
`);
  });

  it("leaves out the lines for what the copy does not hold", () => {
    for (const language of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
      const w = PERSONAL_DATA_README_WORDS[language];
      const lines = customerCopyReadme({
        ...jordi,
        language,
        files: ["customer.json"],
        anyBookingNotes: false,
        anyAllergens: false,
        anyAsks: false,
        anyTaxRecord: false,
        anyEmail: false,
        leftOut: false,
      }).split("\n");
      const sentTo = lines.indexOf(w.sentToHeading);
      expect(lines.slice(sentTo, sentTo + 3)).toEqual([w.sentToHeading, `- ${w.backup}`, ""]);
      const own = INVOICE_CUSTOMER_README_WORDS[language];
      expect(lines.slice(3, 7)).toEqual([
        w.filesHeading,
        `- customer.json: ${own.details}`,
        w.machineReadable,
        own.covers,
      ]);
      for (const line of [own.leftOut, own.invoiceOrigin, `- ${own.kept}`, `- ${own.keptEmail}`])
        expect(lines).not.toContain(line);
    }
  });

  it("prints only the tax-record line when nothing was emailed", () => {
    const text = customerCopyReadme({ ...jordi, anyEmail: false });
    expect(text).toContain(
      `${BACKUP}\n${INVOICE_TAX_RECORD}\n\nHow long it is kept\n${NEVER_CHANGED}\n${DECIDES}`,
    );
  });

  it("prints only the email line when no invoice has a tax record", () => {
    const text = customerCopyReadme({ ...jordi, anyTaxRecord: false });
    expect(text).toContain(`${BACKUP}\n${COPY_EMAIL}\n\nHow long it is kept`);
  });

  it("puts the venue and customer in literally, replacement patterns included", () => {
    const lines = customerCopyReadme({
      ...jordi,
      venue: "Bar $& $1 S.L.",
      customer: "Jordi $& Puig",
    }).split("\n");
    expect(lines[0]).toBe("Your data held by Bar $& $1 S.L.");
    expect(lines[1]).toBe("Prepared for Jordi $& Puig on 2026-10-26.");
    expect(lines.at(-2)).toBe(
      "Contact Bar $& $1 S.L. to ask. Its privacy notice: https://examplebar.example/privacy",
    );
  });

  it("names the venue generically and ends at the ask line with no name and no notice", () => {
    const lines = customerCopyReadme({
      ...jordi,
      privacyNoticeUrl: undefined,
      venue: null,
    }).split("\n");
    expect(lines[0]).toBe("Your data held by the venue");
    expect(lines.at(-2)).toBe("Contact the venue to ask.");
  });
});

describe("Regional READMEs", () => {
  const regional = ["ca-ES", "ca-ES-valencia", "gl-ES"] as const;

  it.each(regional)("gives every %s file the English file's lines", (language) => {
    const en = PERSONAL_DATA_README_WORDS.en.files;
    const words = PERSONAL_DATA_README_WORDS[language].files;
    expect(Object.keys(words).sort()).toEqual(Object.keys(en).sort());
    for (const name of Object.keys(en)) {
      expect(words[name]?.sentTo?.length ?? 0, `${name} sentTo`).toBe(
        en[name]?.sentTo?.length ?? 0,
      );
      expect(words[name]?.kept?.length ?? 0, `${name} kept`).toBe(en[name]?.kept?.length ?? 0);
    }
  });

  it.each(regional)("writes the personal-data README in %s from its own words", (language) => {
    const w = PERSONAL_DATA_README_WORDS[language];
    const lines = personalDataReadme({ ...base, language, files: ["time-record.pdf"] }).split("\n");
    const file = w.files["time-record.pdf"]!;
    expect(lines[0]).toBe(w.title.replace("{venue}", () => base.venue!));
    expect(lines).toContain(`- time-record.pdf: ${file.holds} ${file.use}`);
    for (const line of [...file.sentTo!, ...file.kept!]) expect(lines).toContain(`- ${line}`);
    expect(lines).toContain(w.rights);
    expect(w.title).not.toBe(PERSONAL_DATA_README_WORDS.es.title);
  });

  it.each(["es", ...regional] as const)(
    "writes a customer's copy README in %s from every word of its own",
    (language) => {
      const text = customerCopyReadme({ ...jordi, language });
      const own = INVOICE_CUSTOMER_README_WORDS[language];
      for (const [name, words] of Object.entries(own)) expect(text, name).toContain(words);
      if (language !== "es")
        expect(own.invoices).not.toBe(INVOICE_CUSTOMER_README_WORDS.es.invoices);
    },
  );

  it("keeps the Valencian words apart from the Catalan where they differ", () => {
    const ca = PERSONAL_DATA_README_WORDS["ca-ES"];
    const va = PERSONAL_DATA_README_WORDS["ca-ES-valencia"];
    expect(va.title).not.toBe(ca.title);
    for (const name of [
      "clock-entries.json",
      "actions.json",
      "service-actions.json",
      "menu-publications.json",
      "adjustments.json",
    ])
      expect(va.files[name]!.holds, name).not.toBe(ca.files[name]!.holds);
    expect(va.files["time-record.xlsx"]).toEqual(ca.files["time-record.xlsx"]);
  });
});
