import { expect, it } from "vitest";
import { bookingCalendar } from "./booking-calendar.js";

const booking = {
  venue: { name: "Casa Sol", address: "Market Street 1, Madrid", timeZone: "Europe/Madrid" },
  date: "2027-10-31",
  time: "02:30",
  until: "02:30",
  arrivesAt: "2027-10-31T00:30:00.000Z",
  untilAt: "2027-10-31T01:30:00.000Z",
  name: "Laura Vega",
  phone: "+34600000002",
  email: "laura@example.com",
  allergens: ["nuts"],
  note: "Birthday",
};

it("keeps the hour between the two 02:30s in Madrid and leaves guest details out", () => {
  const file = bookingCalendar(booking, "event");
  expect(file).toContain("DTSTART:20271031T003000Z\r\n");
  expect(file).toContain("DTEND:20271031T013000Z\r\n");
  expect(file).toContain("SUMMARY:Casa Sol\r\n");
  expect(file).toContain("LOCATION:Market Street 1\\, Madrid\r\n");
  for (const value of [
    booking.name,
    booking.phone,
    booking.email,
    ...booking.allergens,
    booking.note,
  ])
    expect(file).not.toContain(value);
});

it("leaves an open sitting without an invented end and keeps venue text inside its field", () => {
  const venue = { name: "Sol; East\r\nEND:VEVENT", address: "" };
  const file = bookingCalendar({ ...booking, venue, untilAt: null }, "event");
  expect(file).not.toContain("DTEND:");
  expect(file).toContain("SUMMARY:Sol\\; East\\nEND:VEVENT\r\n");
  expect(file).toMatch(/\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n$/);
});

it("keeps a long venue address intact across calendar lines", () => {
  const address = "Cafe ☕ ".repeat(30) + "West";
  const file = bookingCalendar({ ...booking, venue: { name: "Sol", address } }, "event");
  for (const line of file.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(file.replaceAll("\r\n ", "")).toContain("LOCATION:" + address + "\r\n");
});

it("keeps the same event across downloads and separates different bookings", () => {
  const uid = (id: string) => bookingCalendar(booking, id).match(/^UID:.+/m)![0];
  expect(uid("first")).toBe(uid("first"));
  expect(uid("second")).not.toBe(uid("first"));
});
