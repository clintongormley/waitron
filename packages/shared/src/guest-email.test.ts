import { expect, it } from "vitest";
import { guestEmailIssue } from "./guest-email.js";

it("allows 300 characters and explains longer text", () => {
  expect(guestEmailIssue("a".repeat(300), true)).toBeUndefined();
  expect(guestEmailIssue("a".repeat(301), false)).toBe("long");
});

it("allows paragraphs only in the body and rejects hidden controls", () => {
  expect(guestEmailIssue("One\nTwo\nThree", false)).toBeUndefined();
  for (const separator of ["\n", "\u2028", "\u2029"])
    expect(guestEmailIssue(`One${separator}Two`, true)).toBe("line");
  expect(guestEmailIssue("One\nTwo\tThree", false)).toBe("control");
});

it.each(["http:", "HTTPS:", "WWW.", "192.168.10.1", "bar.Com", "a.co here", "a1.er", "1a.os"])(
  "recognises the web address in %s",
  (text) => expect(guestEmailIssue(text, false)).toBe("url"),
);

it.each([
  "e.gm. at 11.er",
  "At a.bcde.",
  "AA.BB. CC.DD.",
  "2.os 3.as",
  "Ready.Now Ready.Coming",
  "Order.no2",
  "1.2.3",
])("allows ordinary wording in %s", (text) => expect(guestEmailIssue(text, true)).toBeUndefined());
