import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "./theme/waitron.js";
import {
  accountEmail,
  shiftSwapEmail,
  certificateReminderEmail,
  dailyReportEmail,
  invoiceEmail,
  renderEmail,
  renderNotice,
} from "./email.js";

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

it("marks a copy, keeps the full order address in text and links the notice last", async () => {
  const { html, text } = renderEmail(WAITRON_DEFAULTS, {
    ...facts,
    logo: { width: 124, height: 36 },
    badge: "COPY",
    action: { label: "View order", url: "https://example.org/o?a=1&b=2" },
    noticeLanguage: "es",
    notice: ["Contact\n", { label: "me@example.org", url: "mailto:me@example.org" }, "."],
  });
  expect(html).toMatch(
    /Invoice F1\/42&nbsp; <span style="display:inline-block;(?![^"]*margin)[^"]*">COPY<\/span>/,
  );
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html));
  expect(Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("")).toBe(
    "49dd9dd20d5c177605327d5408df4d799f8bd299ca837af587661757e3e26815",
  );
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

it("keeps invoice HTML unchanged without the optional lines and escapes both lines", async () => {
  const { html } = renderEmail(WAITRON_DEFAULTS, facts);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html));
  expect(Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("")).toBe(
    "25abab702fc68d00cd341775862cadd9c2d2f314fe03dce91f64907a7c0c82ec",
  );
  const mail = renderEmail(WAITRON_DEFAULTS, {
    ...facts,
    opening: { title: "A < B", sentence: "C & D" },
    subtitle: "A & B",
    deadline: "Today & tomorrow",
  });
  expect(mail.html).toContain("A &lt; B");
  expect(mail.html).toContain("C &amp; D");
  expect(mail.html).toContain('F1/42</h3><p style="margin:8px 0 0">A &amp; B</p>');
  expect(mail.html).toContain("19.69</strong><br>Today &amp; tomorrow</p>");
  expect(mail.text).toContain("19.69\nToday & tomorrow");
  expect(mail.text).toContain("F1/42\nA & B\nTotal");
});

it("shows a warning without a total or code", () => {
  const { text, html } = renderEmail(WAITRON_DEFAULTS, {
    sender: "Bistro",
    language: "en",
    title: "Warning",
    notice: ["Before\nAfter"],
  });
  expect(text).toBe("Bistro\nWarning\n\nBefore\nAfter");
  expect(html).toContain("Before<br>After");
  expect(html).not.toContain("<strong");
});

it("puts warning details before the action in both versions", () => {
  const mail = renderEmail(WAITRON_DEFAULTS, {
    sender: "Cafe",
    title: "Warning",
    language: "en",
    body: "A & B\nC",
    action: { label: "View", url: "https://example.org" },
  });
  expect(mail.html).toMatch(/A &amp; B<br>C.*<table.*>View<\/a>/s);
  expect(mail.text).toContain("A & B\nC\n\nView:");
});

it("keeps each report label beside its escaped value between the total and the link", () => {
  const { text, html } = renderEmail(WAITRON_DEFAULTS, {
    ...facts,
    rows: [
      ["A & B", "<first>"],
      ["Tips", "€3.10"],
    ],
    action: { label: "Report", url: "https://example.org" },
  });
  expect(text).toContain("€19.69\n\nA & B  <first>\nTips  €3.10\n\nReport:");
  expect(html).toMatch(
    /€19.69.*<tr>.*A &amp; B<.*&lt;first&gt;<.*<\/tr><tr>.*Tips<.*€3.10<.*<\/tr>.*>Report</s,
  );
});

it("keeps the bank label in one piece next to a named account on a phone", () => {
  const { html } = renderEmail(WAITRON_DEFAULTS, {
    sender: "Cafe",
    language: "en",
    title: "Bank account changed",
    rows: [["Before:", "ES91 •••• •••• •••• •••• 1332 (Banco Santander, S.A.)"]],
  });
  const phone = document.createElement("iframe");
  phone.width = "390";
  document.body.append(phone);
  try {
    const doc = phone.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    const value = getComputedStyle(doc.querySelector("td")!);
    expect(value.borderTopWidth).toBe("1px");
    expect(value.fontWeight).toBe("600");
    const label = doc.createRange();
    label.selectNodeContents(doc.querySelector("th")!);
    expect(label.getClientRects()).toHaveLength(1);
    expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  } finally {
    phone.remove();
  }
});

it("shows a notice heading without the sender and keeps the action address in plain text", () => {
  const subject = "Bistro: backups stopped";
  const { html, text } = renderNotice(WAITRON_DEFAULTS, {
    sender: "Bistro",
    language: "en-GB",
    subject,
    text: "Last backup on Monday.",
    details: { body: "Backups stopped.", rows: [["Last backup", "Monday"]], notice: [] },
    action: { label: "Open Backups", url: "https://example.org/backup" },
  });
  expect(html).toMatch(
    /<h3[^>]*>Backups stopped<\/h3>.*Backups stopped\..*Last backup<\/th>.*Monday<\/td>.*>Open Backups<\/a>/s,
  );
  expect(text).toBe("Last backup on Monday.\n\nOpen Backups: https://example.org/backup");
});

it("puts missing orders and the remaining count between the daily total and rows", () => {
  const { subject, text, html } = dailyReportEmail(WAITRON_DEFAULTS, {
    sender: "Main room",
    locale: "en-GB",
    businessDay: "2026-10-12",
    salesUrl: "https://box.test/report",
    totals: {
      billsClosed: { count: 1, total: "12.00" },
      gross: "12.00",
      received: "10.00",
      tips: "1.00",
      deferredPayments: "2.00",
    },
    stuckOrders: { numbers: [1, 4, 12, 42], more: 3 },
  });
  expect(subject).toBe("Sales & takings · 12 Oct 2026");
  expect(html).toContain('lang="en-GB"');
  for (const body of [text, html]) {
    expect(body).toMatch(
      /€12\.00.*close orders 1, 4, 12, 42 and 3 more.*Bills closed.*1 · €12\.00/s,
    );
  }
});

it("says under the total and the payments received what an old box brought back that day", () => {
  const report = (locale: string, fromOldBox?: { gross: string; received: string }) =>
    dailyReportEmail(WAITRON_DEFAULTS, {
      sender: "Main room",
      locale,
      businessDay: "2026-12-24",
      salesUrl: "https://box.test/report",
      totals: {
        billsClosed: { count: 14, total: "623.45" },
        gross: "623.45",
        received: "623.45",
        tips: "0.00",
        deferredPayments: "0.00",
      },
      stuckOrders: { numbers: [42], more: 0 },
      fromOldBox,
    });
  const { text, html } = report("en-GB", { gross: "123.45", received: "-30.00" });
  const sales = "Includes older sales of €123.45 synced from the old box.";
  const changes = /Includes older changes of \S*€30\.00 synced from the old box\./;
  expect(text).toContain(`€623.45\n\n${sales}\n\nThe box could not close order 42`);
  expect(text.split("\n").find((_, i, all) => all[i - 1]?.startsWith("Payments received"))).toMatch(
    changes,
  );
  expect(html).toContain(`${sales}<br><br>The box could not close order 42`);
  expect(html).toMatch(
    /<tr><td colspan="2" style="padding:0 0 10px">Includes older changes[^<]*<\/td><\/tr>/,
  );
  expect(report("en-GB", { gross: "0.00", received: "0.00" })).toEqual(report("en-GB"));
});

it("distinguishes a certificate due today from one already expired on the same date", () => {
  const date = "2026-10-25";
  expect(certificateReminderEmail("en", { stage: "due", date, daysLeft: 0 }).subject).toBe(
    "AEAT certificate expires today (25 Oct 2026)",
  );
  expect(certificateReminderEmail("en", { stage: "expired", date }).subject).toBe(
    "AEAT certificate expired on 25 Oct 2026",
  );
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "keeps the expiry date and counts down only future days in %s",
  (language) => {
    const date = "2026-10-25";
    const due = (daysLeft: number) =>
      certificateReminderEmail(language, { stage: "due", date, daysLeft });
    const today = due(0);
    const expired = certificateReminderEmail(language, { stage: "expired", date });
    for (const days of [1, 14]) {
      const reminder = due(days);
      expect(reminder.text).toContain(" " + days + " ");
      expect(reminder.subject).not.toBe(today.subject);
      expect(reminder.subject).not.toBe(expired.subject);
    }
    expect(today.subject).not.toBe(expired.subject);
    for (const reminder of [today, expired]) {
      expect(reminder.text).toContain(reminder.subject);
      expect(reminder.subject).toMatch(/25 .+ 2026/);
      expect(reminder.text).not.toContain(" 0 ");
    }
  },
);

it("keeps waiting page links and internal helpers out of the email entry point", async () => {
  const api = await import("./email.js");
  for (const key of ["REPLACED_PAGE_WORDS", "backupEmailWords", "ATTENDANCE_EMAIL_WORDS"])
    expect(api).not.toHaveProperty(key);
});

it.each([
  ["https://example.org/a", true],
  ["http://waitron.local/a", true],
  ["javascript:open('https://example.org')", false],
])("makes %s a link only when it is safe to open", (url, linked) => {
  const { html } = renderEmail(WAITRON_DEFAULTS, { ...facts, action: { label: "View", url } });
  const button = html.match(/<a [^>]*href="([^"]*)"[^>]*>View<\/a>/);
  expect(button?.[1]).toBe(linked ? url : undefined);
  expect(html.includes("<a ")).toBe(linked);
  expect(html).toContain("View");
});

it("keeps a quote in an address inside the link", () => {
  const action = { label: "View", url: 'https://example.org/?q="tapas"' };
  expect(renderEmail(WAITRON_DEFAULTS, { ...facts, action }).html).toContain(
    'href="https://example.org/?q=&quot;tapas&quot;"',
  );
});

const account = (
  purpose: "invitation" | "email_change",
  logo?: { width: number; height: number },
) =>
  accountEmail(
    WAITRON_DEFAULTS,
    {
      purpose,
      locale: "en-GB",
      displayName: "Sam",
      actionUrl: "https://box.test/account",
      code: "012345",
      codeExpiresAt: "2026-10-12T12:00:00Z",
      roles: [{ builtInKey: "staff", name: null }],
    },
    { sender: "Bistro", timeZone: "UTC", logo },
  );

it("shows an invitation's roles without a button, and the button of an email change, in HTML", () => {
  const invitation = account("invitation").html;
  expect(invitation).toMatch(/Hello Sam<\/h3><p [^>]*>Your roles: Staff\.<\/p>/);
  expect(invitation).not.toContain('class="action" href');
  const change = account("email_change").html;
  expect(change).toMatch(
    /class="action" href="https:\/\/box.test\/account"[^>]*>Open Account settings<\/a>/,
  );
});

it("shows the venue's logo in account, report and invoice emails that have one", () => {
  const none = { count: 0, total: "0.00" };
  const render = (logo?: { width: number; height: number }) => [
    account("invitation", logo),
    dailyReportEmail(WAITRON_DEFAULTS, {
      sender: "Bistro",
      locale: "en-GB",
      businessDay: "2026-10-12",
      totals: { billsClosed: none, received: "0", deferredPayments: "0", gross: "0", tips: "0" },
      salesUrl: "https://box.test/sales",
      logo,
    }),
    invoiceEmail(WAITRON_DEFAULTS, {
      sender: "Bistro",
      locale: "en-GB",
      invoiceNumber: "FF/1",
      invoiceType: "F1",
      total: "19.69",
      logo,
    }),
  ];
  for (const { html } of render({ width: 96, height: 48 }))
    expect(html).toContain('src="cid:logo@waitron" alt="" width="96" height="48"');
  for (const { html } of render()) expect(html).not.toContain("<img");
});

it("identifies the reader's shift in the subject and shows both shifts in venue time", () => {
  const shift = {
    startsAt: "2027-01-03T18:00:00Z",
    endsAt: "2027-01-04T00:30:00Z",
    area: "Terrace · Waiter",
  };
  const returnShift = {
    startsAt: "2027-01-04T09:00:00Z",
    endsAt: "2027-01-04T15:00:00Z",
    area: null,
  };
  expect(
    shiftSwapEmail("en", "Europe/Madrid", { kind: "swap", name: "Sam", shift, returnShift }),
  ).toEqual({
    subject: "A shift swap offer · Sun 3 Jan",
    text: "Sam offers to work your shift on Sun 3 Jan 19:00–\u206001:30 (+1) · Terrace · Waiter, if you work theirs on Mon 4 Jan 10:00–\u206016:00.\n\nRespond in My schedule → My shift swaps.",
  });
});
