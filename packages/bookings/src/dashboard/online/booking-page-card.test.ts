import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { bookingPageCard } from "./booking-page-card.js";

const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
});

it("summarises the guest message and shares the full department URL without an address field", async () => {
  setLocale("en");
  document.body.append(host);
  const url = "https://venue.example/book/terrace";
  const edits: string[] = [];
  render(
    bookingPageCard("Dogs welcome", url, false, (value) => edits.push(value)),
    host,
  );
  const card = host.querySelector("wt-disclosure");
  expect(card?.summaryFields).toEqual([
    { label: "Message", value: "Dogs welcome" },
    { label: "Link", value: "venue.example/book/terrace" },
  ]);
  expect(host.querySelector("booking-page-share")?.getAttribute("url")).toBe(url);
  expect(host.querySelector("wt-input")).toBeNull();
  const field = host.querySelector("wt-textarea")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("textarea")!;
  expect(input.maxLength).toBe(500);
  expect(input.value).toBe("Dogs welcome");
  input.value = "";
  input.dispatchEvent(new Event("input"));
  expect(edits).toEqual([""]);
});

it("keeps the message read-only and offers no sharing without a public URL", () => {
  render(
    bookingPageCard("Welcome", undefined, true, () => {}),
    host,
  );
  expect(host.querySelector("wt-textarea")?.disabled).toBe(true);
  expect(host.querySelector("booking-page-share")).toBeNull();
});
