import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "./theme/waitron.js";
import { renderEmail } from "./email.js";

const facts = {
  sender: "A & <B>",
  title: "Invoice F1/42",
  highlight: { label: "Total", value: "€19.69" },
};

it("keeps the sender and total readable without images or a dark style sheet", () => {
  const { html, text } = renderEmail(WAITRON_DEFAULTS, facts);
  expect(text).toBe("A & <B>\nInvoice F1/42\nTotal\n€19.69");
  expect(html).toMatch(/A &amp; &lt;B&gt;.*Invoice F1\/42.*Total.*€19.69/s);
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<span");
  expect(html).toContain("color:#231f20");
  expect(html).toContain("prefers-color-scheme: dark");
  expect(html).toContain("#eceef2");
});

it("marks a copy, keeps the full order address in text and links the notice last", () => {
  const { html, text } = renderEmail(WAITRON_DEFAULTS, {
    ...facts,
    logo: true,
    badge: "COPY",
    action: { label: "View order", url: "https://example.org/o?a=1&b=2" },
    notice: ["Contact ", { label: "me@example.org", url: "mailto:me@example.org" }, "."],
  });
  expect(html).toContain('src="cid:logo@waitron" alt=""');
  expect(html).toMatch(/Invoice F1\/42.*<span[^>]*>COPY<\/span>.*Total/s);
  expect(html).toContain('href="https://example.org/o?a=1&amp;b=2"');
  expect(html).toMatch(/View order.*Contact .*href="mailto:me@example.org"/s);
  expect(text).toBe(
    "A & <B>\nInvoice F1/42 · COPY\nTotal\n€19.69\n\nView order:\nhttps://example.org/o?a=1&b=2\n\nContact me@example.org.",
  );
});
