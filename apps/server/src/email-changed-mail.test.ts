import { expected } from "./testing/i18n/account-mail-words.js";
import { CORE_MIGRATIONS, enqueueMail, outgoingMail, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { expect, it, vi } from "vitest";
import { EMAIL_CHANGED_WORDS } from "./i18n/email-changed-email.js";
import { emailChangedMail } from "./email-changed-mail.js";
import { runMailPass } from "./mail-sender.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const now = new Date("2026-11-13T12:00:00Z");
it.each([
  {
    locale: "gl-ES",
    venueLocale: "en-GB",
    cloudLocale: "en-GB",
    subject: expected.gl.addressSubject,
    text: expected.gl.address,
  },
  {
    locale: "gl-ES",
    venueLocale: "es-ES",
    subject: expected.gl.addressSubject,
    text: expected.gl.address,
  },
  {
    locale: "ca-ES-valencia",
    venueLocale: "es-ES",
    subject: expected.addressSubject,
    text: expected.address,
  },
  {
    locale: "en-GB",
    venueLocale: "es-ES",
    cloudLocale: "en-GB",
    subject: "Your sign-in email was changed",
    text: "Editor changed the email address you sign in with at Corner Bistro on 13 Nov 2026 13:00 CET. Messages for your account now go to the new address.",
  },
  {
    locale: "es-ES",
    venueLocale: "en-GB",
    subject: EMAIL_CHANGED_WORDS.es.subject,
    text: EMAIL_CHANGED_WORDS.es.text("Editor", "Corner Bistro", "13 nov 2026 13:00 CET"),
  },
  {
    locale: null,
    venueLocale: "es-ES",
    subject: EMAIL_CHANGED_WORDS.es.subject,
    text: EMAIL_CHANGED_WORDS.es.text("Editor", "Corner Bistro", "13 nov 2026 13:00 CET"),
  },
])(
  "sends to the old address using person $locale before venue $venueLocale",
  async ({ locale, venueLocale, subject, text, cloudLocale }) => {
    await seedVenue(suite.db, { name: "Corner Bistro" });
    const editor = locale === null ? "E".repeat(79) + "\u{1F37D}" : "Editor";
    const fullEditor = locale === null ? editor + "2 long name" : editor;
    const [person] = await seedPersons(suite.db, {
      displayName: "Waiter",
      email: "new@example.test",
      locale,
    });
    await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "email_changed",
        dedupeKey: "change",
        subjectId: "activity",
        personId: person!.id,
        params: { oldEmail: "old@example.test", editorName: fullEditor, at: now.toISOString() },
        now,
        notAfter: new Date(now.getTime() + 86400000),
      }),
    );
    const send = vi.fn(async () => ({ status: "sent" as const }));
    const owner = emailChangedMail({ venueLocale, readTimeZone: async () => "Europe/Madrid" });
    const compose = vi.spyOn(owner, "compose");
    await runMailPass({
      db: suite.db,
      owners: [owner],
      now: () => now,
      isPrimary: () => true,
      signal: new AbortController().signal,
      resolveDelivery: async () => ({
        mode: "smtp",
        smtp: { url: "smtp://mail.test", from: "from@example.test" },
      }),
      send,
      log: () => {},
    });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      html: expect.stringMatching(/Corner Bistro<.*<h3.*13:00 CET/s),
      to: "old@example.test",
      subject,
      text: text.replace("Editor", fullEditor),
    });
    expect((await compose.mock.results[0]!.value).staffNotice).toEqual({
      class: "email_changed",
      displayName: "Corner Bistro",
      locale: cloudLocale ?? "es-ES",
      timeZone: "Europe/Madrid",
      expiresAt: "2026-11-14T12:00:00.000Z",
      facts: { editorName: editor, at: "2026-11-13T12:00:00.000Z" },
    });
    const [mail] = await suite.db.select().from(outgoingMail);
    expect(mail).toMatchObject({ status: "sent", recipient: "old@example.test", attempts: 1 });
  },
);
