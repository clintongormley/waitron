import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "./theme/waitron.js";
import { renderEmail } from "./email.js";

const facts = {
  language: "en-GB",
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
  expect(html).toContain("background:#ffffff;color:#231f20");
  expect(html).toContain("prefers-color-scheme: dark");
  expect(html).toContain("#eceef2");
});

it("marks a copy, keeps the full order address in text and links the notice last", () => {
  const { html, text } = renderEmail(WAITRON_DEFAULTS, {
    ...facts,
    logo: { width: 124, height: 36 },
    badge: "COPY",
    action: { label: "View order", url: "https://example.org/o?a=1&b=2" },
    noticeLanguage: "es",
    notice: ["Contact\n", { label: "me@example.org", url: "mailto:me@example.org" }, "."],
  });
  expect(html).toContain('<html lang="en-GB">');
  expect(html).toContain('cellspacing="0" cellpadding="0"');
  expect(html).toContain("Total<br>");
  expect(html).toMatch(/<td [^>]+background:#007392/);
  expect(html).toContain(".action {background:#71cfeb");
  expect(html).toContain(".contact {color:#71cfeb");
  expect(html).toContain('src="cid:logo@waitron" alt=""');
  expect(html).toMatch(/Invoice F1\/42.*<span[^>]*>COPY<\/span>.*Total/s);
  expect(html).toContain('href="https://example.org/o?a=1&amp;b=2"');
  expect(html).toMatch(
    /View order.*<div lang="es"[^>]*>Contact<br>.*href="mailto:me@example.org"/s,
  );
  expect(text).toBe(
    "A & <B>\nInvoice F1/42 · COPY\nTotal\n€19.69\n\nView order:\nhttps://example.org/o?a=1&b=2\n\nContact\nme@example.org.",
  );
});

it("leaves no gap when the reader blocks the logo", async () => {
  const { html } = renderEmail(WAITRON_DEFAULTS, { ...facts, logo: { width: 124, height: 36 } });
  const image = new DOMParser().parseFromString(
    html.replace('src="cid:logo@waitron"', ""),
    "text/html",
  ).images[0]!;
  document.body.append(image);
  try {
    await expect.poll(() => image.getBoundingClientRect().height).toBe(0);
  } finally {
    image.remove();
  }
});
