import { bookingWords } from "./i18n/guest-email.js";
import { guestMenuWords } from "@waitron/shared/src/i18n/guest-menu.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WAITRON_DEFAULTS } from "../theme/waitron.js";
import { bookingEmail, type BookingEmail } from "../email.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-11T22:59:59Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const venue = { displayName: "Green House", locale: "en", timeZone: "Europe/Madrid" };
const facts = {
  businessDay: "2027-01-12",
  arrival: "2027-01-12T20:00:00Z",
  until: "2027-01-12T22:00:00Z",
  guestName: "Laura Vega",
  party: 4,
  area: "Terrace",
  venueAddress: "1 Main Street",
  venuePhone: "+34 910 000 000",
  holdMinutes: 15,
  changeUntil: "2027-01-12T18:00:00Z",
  bookingUrl: "https://venue.example/_book/b/private-booking-key",
  bookAgainUrl: "https://venue.example/_book/green",
};
const subjects = {
  booking_confirmed: "Your table is booked",
  booking_changed: "Your booking has changed",
  booking_requested: "We have your request",
  booking_declined: "We can’t take your booking",
  booking_missed: "We couldn’t confirm your table",
  booking_cancelled: "Your booking is cancelled",
  booking_reminder: "See you tomorrow",
};
const kinds = Object.keys(subjects) as (keyof typeof subjects)[];
it.each(kinds)("renders %s with only the intended guest details and link", (kind) => {
  const mail = bookingEmail(WAITRON_DEFAULTS, { ...venue, class: kind, facts });
  expect(mail.subject).toBe(subjects[kind]);
  expect(mail.html).not.toContain("<img");
  const refused = kind === "booking_declined" || kind === "booking_missed";
  const request = kind === "booking_requested";
  const again = kind === "booking_declined" || kind === "booking_cancelled";
  for (const part of [mail.html, mail.text]) {
    for (const value of [
      mail.subject,
      venue.displayName,
      "Tue 12 Jan 2027 21:00\u2060–\u206023:00",
      facts.venuePhone,
      refused ? "You\u00a0asked\u00a0for" : "When",
      "Guests",
    ])
      expect(part).toContain(value);
    expect(part.includes(facts.guestName)).toBe(!refused);
    expect(part.includes(facts.venueAddress)).toBe(!refused && !request);
    expect(part.includes(facts.area)).toBe(!refused && !request);
    expect(part.includes(facts.bookingUrl)).toBe(!again && kind !== "booking_missed");
    expect(part.includes(facts.bookAgainUrl)).toBe(again);
    if (kind !== "booking_missed")
      expect(part).toContain(again ? "Book a table" : request ? "View request" : "View booking");
    if (request)
      expect(part).toContain(
        "It has not been confirmed yet. We will get back to you as soon as possible.",
      );
    if (kind === "booking_reminder")
      expect(part).toContain(
        "If you can’t come, please cancel so somebody else can have the table.",
      );
    expect(
      part.includes(
        "You can change this booking until 19:00 on Tue 12 Jan. If you’re late, we hold your table for 15 minutes.",
      ),
    ).toBe(kind === "booking_confirmed" || kind === "booking_changed");
  }
  expect(mail.text).toContain("Guests  4");
  expect(mail.html.match(/<a /g) ?? []).toHaveLength(kind === "booking_missed" ? 0 : 1);
});

it("shows both dates for a table after midnight in the venue", () => {
  const mail = bookingEmail(WAITRON_DEFAULTS, {
    ...venue,
    class: "booking_confirmed",
    facts: {
      ...facts,
      businessDay: "2027-01-09",
      arrival: "2027-01-09T23:15:00Z",
      until: "2027-01-10T01:15:00Z",
    },
  });
  for (const part of [mail.html, mail.text])
    expect(part).toContain("Saturday night, 00:15\u2060–\u206002:15 (Sun\u00a010\u00a0Jan)");
});
it("omits missing facts and uses the singular for one minute", () => {
  const minimal: BookingEmail["facts"] = { ...facts };
  delete minimal.changeUntil;
  delete minimal.area;
  delete minimal.bookingUrl;
  delete minimal.bookAgainUrl;
  for (const kind of kinds) {
    const mail = bookingEmail(WAITRON_DEFAULTS, {
      ...venue,
      class: kind,
      facts: { ...minimal, holdMinutes: 0 },
    });
    expect(mail.html).not.toContain("<a ");
    expect(mail.text).not.toMatch(/Area|until|hold your table|https:|undefined/);
  }
  const mail = bookingEmail(WAITRON_DEFAULTS, {
    ...venue,
    class: "booking_changed",
    logo: { width: 96, height: 48 },
    facts: { ...minimal, holdMinutes: 1 },
  });
  expect(mail.text).toContain("If you’re late, we hold your table for 1 minute.");
  expect(mail.html).toContain('width="96" height="48"');
});
it("escapes the guest name and only shows the staff message on decline", () => {
  const message = "<b>&".repeat(50);
  for (const kind of kinds) {
    const mail = bookingEmail(WAITRON_DEFAULTS, {
      ...venue,
      class: kind,
      facts: { ...facts, guestName: "<Lee & Jo>", message },
    });
    expect(mail.html).not.toContain("<Lee");
    expect(mail.html).not.toContain("<b>");
    expect(mail.text.includes(message)).toBe(kind === "booking_declined");
    expect(mail.html.includes("&lt;b&gt;&amp;".repeat(50))).toBe(kind === "booking_declined");
    if (kind === "booking_confirmed") {
      expect(mail.html).toContain("&lt;Lee &amp; Jo&gt;");
      expect(mail.text).toContain("<Lee & Jo>");
    }
  }
});
it("does not reuse the previous guest’s name or put it in the subject", () => {
  const first = bookingEmail(WAITRON_DEFAULTS, { ...venue, class: "booking_confirmed", facts });
  expect(first.subject).not.toContain(facts.guestName);
  const next = bookingEmail(WAITRON_DEFAULTS, {
    ...venue,
    class: "booking_confirmed",
    facts: { ...facts, guestName: "Alex" },
  });
  expect(JSON.stringify(next)).not.toContain(facts.guestName);
});
it.each([
  ["es", "es"],
  ["ca", "ca-ES"],
  ["ca-ES-valencia", "ca-ES-valencia"],
  ["gl", "gl-ES"],
] as const)("uses %s words throughout all seven messages", (locale, key) => {
  const words = bookingWords[key];
  const headings = new Set<string>();
  for (const kind of kinds) {
    const mail = bookingEmail(WAITRON_DEFAULTS, { ...venue, locale, class: kind, facts });
    headings.add(mail.subject);
    expect(mail.subject).toBe(words[kind]);
    expect(mail.subject).not.toBe(subjects[kind]);
    for (const part of [mail.text, mail.html]) {
      expect(part).toContain(mail.subject);
      expect(part).toContain(venue.displayName);
      expect(part).toContain("21:00\u2060–\u206023:00");
      expect(part).not.toContain("..");
      expect(part).toContain(guestMenuWords(locale, "en").text.partyGuests!);
      if (kind === "booking_requested") expect(part).toContain(words.pending);
      if (kind === "booking_reminder") expect(part).toContain(words.reminder);
      if (kind === "booking_confirmed" || kind === "booking_changed") {
        expect(part).toContain(words.when);
        expect(part).toContain(words.address);
        expect(part).toContain(words.hold.replace("{minutes}", "15"));
        expect(part).toContain("19:00");
        expect(part).not.toMatch(/[{][a-z]+[}]/);
      }
      expect(part).not.toMatch(
        /Guests|You can change|View booking|View request|Book a table|undefined/,
      );
    }
  }
  expect(headings.size).toBe(7);
  const late = bookingEmail(WAITRON_DEFAULTS, {
    ...venue,
    locale,
    class: "booking_confirmed",
    facts: {
      ...facts,
      holdMinutes: 1,
      businessDay: "2027-01-09",
      arrival: "2027-01-09T23:15Z",
      until: "2027-01-10T01:15Z",
      changeUntil: "2027-01-09T21:15Z",
    },
  });
  expect(late.text).toContain(words.one);
  expect(late.text).toMatch(/00:15\u2060–\u206002:15 .*10/);
  expect(late.text).toMatch(/22:15 .*9 /);
  expect(late.text).not.toMatch(/[{}]/);
});
it("never logs guest details", () => {
  const spies = (["log", "info", "debug", "warn", "error"] as const).map((method) =>
    vi.spyOn(console, method),
  );
  try {
    for (const kind of kinds) bookingEmail(WAITRON_DEFAULTS, { ...venue, class: kind, facts });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
it("never offers a private key in place of a missing public address", () => {
  const privateOnly: BookingEmail["facts"] = { ...facts };
  delete privateOnly.bookAgainUrl;
  for (const kind of ["booking_declined", "booking_cancelled"] as const) {
    const mail = bookingEmail(WAITRON_DEFAULTS, { ...venue, class: kind, facts: privateOnly });
    expect(mail.text).not.toContain("https:");
    expect(mail.html).not.toContain("<a ");
  }
});
it.each([
  ["fr", "en"],
  ["en_GB", "en"],
  ["es_ES", "en"],
  ["es-MX", "es"],
  ["ca-valencia", "ca-ES-valencia"],
])("uses a single supported language for %s", (locale, expected) => {
  const render = (tag: string) =>
    bookingEmail(WAITRON_DEFAULTS, { ...venue, locale: tag, class: "booking_confirmed", facts });
  expect(render(locale)).toEqual(render(expected));
});
it.each(["", "  "])(
  "omits blank venue contact rows (%j) and keeps a guest name on one line",
  (blank) => {
    const mail = bookingEmail(WAITRON_DEFAULTS, {
      ...venue,
      class: "booking_confirmed",
      facts: {
        ...facts,
        guestName: " Alex\r\nPhone  123 ",
        venueAddress: blank,
        venuePhone: blank,
      },
    });
    expect(mail.text.split("\n")).toContain("Name  Alex Phone 123");
    expect(mail.text).not.toMatch(/\n(?:Address|Phone)/);
    expect(mail.html).not.toMatch(/>(?:Address|Phone)<\/th>/);
  },
);

it("shows only arrival for the last sitting", () => {
  const sitting: BookingEmail["facts"] = { ...facts };
  delete sitting.until;
  const mail = bookingEmail(WAITRON_DEFAULTS, {
    ...venue,
    class: "booking_confirmed",
    facts: sitting,
  });
  expect(mail.text.split("\n")).toContain("When  Tue 12 Jan 2027 21:00");
  expect(mail.html).toContain("Tue 12 Jan 2027 21:00</td>");
});

it.each([
  ["eu-ES", "es"],
  ["fr", "es"],
  ["ca", "ca"],
])("prefers %s when supported, then the venue language", (locale, expected) => {
  const input = { ...venue, class: "booking_confirmed", facts } as const;
  expect(bookingEmail(WAITRON_DEFAULTS, { ...input, locale, fallback: "es-ES" })).toEqual(
    bookingEmail(WAITRON_DEFAULTS, { ...input, locale: expected }),
  );
});

it("keeps the other six subjects on the booking day", () => {
  vi.setSystemTime(new Date("2027-01-12T12:00:00Z"));
  for (const kind of kinds) {
    if (kind === "booking_reminder") continue;
    expect(bookingEmail(WAITRON_DEFAULTS, { ...venue, class: kind, facts }).subject).toBe(
      subjects[kind],
    );
  }
});

it("uses different same-day wording in all five languages, including Valencian", () => {
  const headings = Object.values(bookingWords).map((words) => words.reminderToday);
  expect(new Set(headings).size).toBe(headings.length);
});

it.each([
  ["en", "America/New_York", "2027-01-12T05:00:00Z"],
  ["es", "Europe/Madrid", "2027-01-11T23:00:00Z"],
  ["ca-ES", "Europe/Madrid", "2027-01-11T23:00:00Z"],
  ["ca-ES-valencia", "Europe/Madrid", "2027-01-11T23:00:00Z"],
  ["gl-ES", "Europe/Madrid", "2027-01-11T23:00:00Z"],
] as const)(
  "changes the %s reminder at midnight in the venue's time zone",
  (locale, timeZone, midnight) => {
    vi.setSystemTime(Date.parse(midnight) - 1000);
    const reminder = () =>
      bookingEmail(WAITRON_DEFAULTS, {
        ...venue,
        timeZone,
        locale,
        class: "booking_reminder",
        facts,
      });
    const tomorrow = bookingWords[locale].booking_reminder;
    expect(reminder().subject).toBe(tomorrow);
    vi.setSystemTime(new Date(midnight));
    const mail = reminder();
    const today = bookingWords[locale].reminderToday;
    expect(today).toBeTruthy();
    expect(mail.subject).toBe(today);
    for (const part of [mail.html, mail.text]) {
      expect(part).toContain(today);
      expect(part).not.toContain(tomorrow);
    }
  },
);

it("keeps today from the booking evening through a table just after midnight", () => {
  const reminder = () =>
    bookingEmail(WAITRON_DEFAULTS, {
      ...venue,
      class: "booking_reminder",
      facts: { ...facts, arrival: "2027-01-12T23:15:00Z", until: "2027-01-13T01:15:00Z" },
    });
  expect(reminder().subject).toBe("See you tomorrow");
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  expect(reminder().subject).toBe("See you today");
  vi.setSystemTime(new Date("2027-01-12T23:05:00Z"));
  expect(reminder().subject).toBe("See you today");
});
