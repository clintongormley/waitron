// Weaker than its name: it checks that the guides render and that their ids, links and twins' ids
// match, never that a guide or its twin says what the screen does or was updated with it.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { hoursText } from "@waitron/workforce/hours-strings";
import { GUIDE_LANGUAGES, GUIDE_PAGES, guideRoot, readGuide } from "./guide-catalogue.js";
import { renderGuide, type RenderedGuide } from "./guide-markdown.js";

type Language = (typeof GUIDE_LANGUAGES)[number];
type Page = (typeof GUIDE_PAGES)[number];

const root = guideRoot();

function rendered(lang: Language, page: Page): RenderedGuide | undefined {
  const markdown = readGuide(root, lang, page);
  return markdown === undefined ? undefined : renderGuide(markdown, GUIDE_PAGES);
}

function english(page: Page): RenderedGuide {
  const guide = rendered("en", page);
  if (guide === undefined) throw new Error(`no English ${page}.md`);
  return guide;
}

function isPage(name: string): name is Page {
  return (GUIDE_PAGES as readonly string[]).includes(name);
}

describe("the user guides", () => {
  it.each(GUIDE_LANGUAGES)("renders the Devices guide and its four sections in %s", (lang) => {
    expect(GUIDE_PAGES).toContain("devices");
    const markdown = readGuide(root, lang, "devices");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "add-a-device",
      "no-matching-number",
      "deleted-device",
      "device-profile",
    ]);
  });

  it.each(GUIDE_LANGUAGES)(
    "serves the purchase invoice guide and its year section in %s",
    (lang) => {
      expect(GUIDE_PAGES).toContain("purchases");
      const markdown = readGuide(root, lang, "purchases");
      expect(markdown).toBeDefined();
      expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
        "enter-invoice",
        "invoice-numbers",
        "deduction-period",
      ]);
    },
  );

  it.each(GUIDE_LANGUAGES)(
    "serves the tax office invoices guide and its sections in %s",
    (lang) => {
      expect(GUIDE_PAGES).toContain("invoices");
      const markdown = readGuide(root, lang, "invoices");
      expect(markdown).toBeDefined();
      expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
        "show-invoices",
        "inspector-sign-in",
        "vat-return",
      ]);
    },
  );

  it.each(GUIDE_LANGUAGES)(
    "the kitchen guide in %s registers its allergy and service sections",
    (lang) => {
      expect(GUIDE_PAGES).toContain("kitchen-service");
      const markdown = readGuide(root, lang, "kitchen-service");
      expect(markdown).toBeDefined();
      expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
        "device-station",
        "counter-send-retry",
        "allergy-copies",
        "corrections",
        "party-names",
        "held-work",
        "group-headings",
        "reprints",
        "service-lifetime",
        "kitchen-screen",
        "pass-screen",
        "kitchen-help",
        "identical-dishes",
        "after-period",
        "request-cooking",
        "station-waits",
        "delete-prep-station",
        "paper-language",
        "default-station",
      ]);
    },
  );

  it.each(GUIDE_LANGUAGES)("the Box status guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("box-status");
    const markdown = readGuide(root, lang, "box-status");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "open",
      "diagnostics",
      "rows",
      "automatic-upgrades",
      "box-system",
      "network",
      "retry-now",
      "invoice-conflict",
      "free-space",
      "out-of-space",
      "restart",
      "clock-own-device",
      "clock-at-start",
      "clock-waiting",
      "clock-service",
      "clock-witnesses",
      "emails",
      "card-amount-mismatch",
      "go-live",
      "shutdown",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("the About Waitron guide in %s registers its section", (lang) => {
    expect(GUIDE_PAGES).toContain("about");
    const markdown = readGuide(root, lang, "about");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "declaration",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("the Fiscal filing guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("fiscal-filing");
    const markdown = readGuide(root, lang, "fiscal-filing");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "open",
      "conflict",
      "progress",
      "cases",
      "warnings",
      "export",
      "missing-history",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("shows the steps for another box in %s", (language) => {
    const guide = rendered(language, "another-box");
    expect(guide?.sections.map(({ id }) => id)).toEqual([
      "need",
      "install",
      "recover",
      "open",
      "restore",
      "done",
    ]);
    expect(guide?.html.match(/<ol>/g)).toHaveLength(3);
  });

  const linkCases: [Page, Language][] = [
    ["servers", "gl"],
    ["products", "gl"],
    ["data-protection", "gl"],
    ["box-status", "gl"],
    ["products", "ca"],
    ["data-protection", "ca"],
    ["data-protection", "ca-ES-valencia"],
    ["products", "ca-ES-valencia"],
    ["table-service", "ca"],
    ["table-service", "ca-ES-valencia"],
    ["table-service", "gl"],
  ];
  for (const page of [
    "backups",
    "backup-recovery",
    "another-box",
    "printers",
    "kitchen-service",
    "devices",
    "card-readers",
    "modules",
    "email",
    "appearance",
    "content-and-images",
    "modifiers",
    "aeat-certificate",
    "fiscal-filing",
    "invoices",
    "sales",
    "purchases",
    "about",
    "staff",
    "opening-hours",
    "time-zone",
    "till-notices",
    "going-live",
  ] as const) {
    for (const lang of GUIDE_LANGUAGES) if (lang !== "en") linkCases.push([page, lang]);
  }

  it.each(linkCases)("the %s guide in %s keeps every English link", (page, lang) => {
    const destinations = (guide: RenderedGuide) =>
      guide.links.map(({ page, id }) => `${page}#${id ?? ""}`).sort();
    const guide = rendered(lang, page);
    expect(guide).toBeDefined();
    expect(destinations(guide!)).toEqual(destinations(english(page)));
  });

  it.each(GUIDE_LANGUAGES)("the servers guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("servers");
    const markdown = readGuide(root, lang, "servers");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "spare",
      "adding-a-spare",
      "switch-label",
      "remove-a-spare",
      "safe-mode",
      "reset-this-box",
      "emergency",
      "old-box-returns",
      "hand-over",
      "after-hand-over",
      "handed-over",
      "reconciliation",
      "waiting",
      "waiting-for-bucket",
      "carry-on",
      "setup-cloud-sign-in",
      "remote-access",
      "error-reports",
      "cloud-owner-recovery",
      "cloud-emergency",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("the going live guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("going-live");
    const markdown = readGuide(root, lang, "going-live");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "before-you-start",
      "what-stays",
      "go-live",
      "save-pack",
      "if-it-fails",
      "another-box",
      "export",
      "set-up",
      "connect-cloud",
      "switch-off",
      "before-first-sale",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("the printers guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("printers");
    const markdown = readGuide(root, lang, "printers");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "add-printer",
      "calibrate",
      "printer-details",
      "after-import",
      "venue-printers",
      "print-queue",
      "print-agents",
      "card-readers",
    ]);
    expect(renderGuide(markdown!, GUIDE_PAGES).links).toContainEqual(
      expect.objectContaining({ page: "card-readers" }),
    );
  });

  it.each(GUIDE_LANGUAGES)("the card readers guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("card-readers");
    const markdown = readGuide(root, lang, "card-readers");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "connect-provider",
      "demo-card-reader",
      "test-sumup",
      "add-reader",
      "pair-sumup",
      "offline-unknown",
      "remove",
      "other-card-machines",
    ]);
  });

  it.each(GUIDE_LANGUAGES)("the appearance guide in %s registers its sections", (lang) => {
    expect(GUIDE_PAGES).toContain("appearance");
    const markdown = readGuide(root, lang, "appearance");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "look",
      "edit",
      "text-size",
      "logo",
      "logo-screens",
      "logo-receipts",
      "advanced",
      "text-by-hand",
      "hard-to-read",
      "save",
      "themes",
      "names",
      "switch",
      "delete",
    ]);
  });

  it.each(GUIDE_PAGES)("every page renders in English: %s", (page) => {
    expect(english(page).sections.length).toBeGreaterThan(0);
  });

  it("every link names a guide page and a section that page has", () => {
    for (const lang of GUIDE_LANGUAGES) {
      for (const page of GUIDE_PAGES) {
        const guide = rendered(lang, page);
        if (guide === undefined) continue;
        for (const link of guide.links) {
          const where = `${lang}/${page}.md links to ${link.page}#${link.id ?? ""}`;
          expect(isPage(link.page), where).toBe(true);
          if (link.id === undefined || !isPage(link.page)) continue;
          const target = rendered(lang, link.page) ?? english(link.page);
          expect(
            target.sections.map(({ id }) => id),
            where,
          ).toContain(link.id);
        }
      }
    }
  });

  it.each(GUIDE_LANGUAGES.filter((lang) => lang !== "en"))(
    "a %s twin keeps the English sections in order",
    (lang) => {
      for (const page of GUIDE_PAGES) {
        const twin = rendered(lang, page);
        expect(twin, page).toBeDefined();
        expect(
          twin!.sections.map(({ id }) => id),
          page,
        ).toEqual(english(page).sections.map(({ id }) => id));
      }
    },
  );

  it("no other file sits in the guide folders", () => {
    for (const lang of GUIDE_LANGUAGES) {
      const folder = join(root, lang);
      const present = existsSync(folder) ? readdirSync(folder).sort() : [];
      const expected = GUIDE_PAGES.map((page) => `${page}.md`)
        .filter((name) => existsSync(join(folder, name)))
        .sort();
      expect(present, lang).toEqual(expected);
    }
  });
});

it.each(GUIDE_LANGUAGES)(
  "serves the staff guide in %s with account and self-service sections",
  (lang) => {
    expect(GUIDE_PAGES).toContain("staff");
    const markdown = readGuide(root, lang, "staff");
    expect(markdown).toBeDefined();
    expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
      "staff-details",
      "account-access",
      "contracts",
      "access-roles",
      "own-account",
      "own-data",
      "person-data",
      "invoice-customer-data",
      "staff-role-colour",
      "staff-role-areas",
      "delete-staff-role",
      "job-roles",
      "device-profiles",
      "device-profile-sign-in",
      "rota",
      "rota-warnings",
      "hours",
      "approve-hours",
      "hours-owed",
      "payroll-download",
      "monthly-hours-close",
    ]);
  },
);

it.each(GUIDE_LANGUAGES)("links staff to warnings, balances and payroll in %s", (lang) => {
  const html = rendered(lang, "staff")!.html;
  for (const id of ["rota-warnings", "hours-owed", "payroll-download"]) {
    expect(html).toContain(`href="staff#${id}"`);
  }
  const locale = lang === "ca" || lang === "gl" ? `${lang}-ES` : lang;
  const balance = html.split('id="hours-owed"')[1]!.split('id="payroll-download"')[0]!;
  for (const key of [
    "hours.pay_choice",
    "hours.pay_add",
    "hours.keep_time",
    "hours.pay_remove",
    "hours.correct",
  ] as const) {
    expect(balance).toContain(`<strong>${hoursText(locale, key)}</strong>`);
  }
});

it.each(GUIDE_LANGUAGES)(
  "the staff guide's own-data section in %s names adjustments.json",
  (lang) => {
    const html = rendered(lang, "staff")!.html;
    const start = html.indexOf('<section id="own-data"');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = html.slice(start, html.indexOf("</section>", start));
    expect(section).toContain("adjustments.json");
  },
);

it.each(GUIDE_LANGUAGES)(
  "the staff guide's invoice-customer-data section in %s names invoices.json",
  (lang) => {
    const html = rendered(lang, "staff")!.html;
    const start = html.indexOf('<section id="invoice-customer-data"');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = html.slice(start, html.indexOf("</section>", start));
    expect(section).toContain("invoices.json");
  },
);

it.each(GUIDE_LANGUAGES)("serves the till notices guide in %s with its sections", (lang) => {
  expect(GUIDE_PAGES).toContain("till-notices");
  const markdown = readGuide(root, lang, "till-notices");
  expect(markdown).toBeDefined();
  expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
    "cannot-open",
    "notice-line",
    "notices",
    "invoice-conflict",
    "not-main-server",
    "problem-report",
  ]);
});

it.each(GUIDE_LANGUAGES)("serves the data protection guide in %s with its sections", (lang) => {
  expect(GUIDE_PAGES).toContain("data-protection");
  const markdown = readGuide(root, lang, "data-protection");
  expect(markdown).toBeDefined();
  expect(renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id)).toEqual([
    "who-does-what",
    "staff-notice",
    "invoice-notice",
    "booking-notice",
    "full-notice",
    "privacy-settings",
    "record",
    "breach",
    "breach-records",
    "breach-losses",
  ]);
});

// Weaker than its name: it looks for specific phrases, not for every way of saying whether to notify.
it("the data protection guide marks placeholders and never says whether to notify", () => {
  const html = (lang: Language) => rendered(lang, "data-protection")?.html ?? "";
  const section = (lang: Language, id: string) => {
    const start = html(lang).indexOf(`<section id="${id}"`);
    expect(start, `${lang} #${id}`).toBeGreaterThanOrEqual(0);
    return html(lang).slice(start, html(lang).indexOf("</section>", start));
  };
  for (const id of ["staff-notice", "invoice-notice", "full-notice"]) {
    for (const lang of ["en", "ca", "ca-ES-valencia", "gl"] as const)
      expect(section(lang, id), id).toContain("<em>");
  }
  for (const lang of GUIDE_LANGUAGES) {
    const text = html(lang).toLowerCase();
    expect(text, lang).not.toBe("");
    for (const verdict of [
      "you must notify",
      "debes notificar",
      "no es necesario notificar",
      "has de notificar",
      "cal notificar",
      "no ho notifiquis",
      "no li ho notifiquis",
      "no ho comuniquis",
      "no les informis",
      "no ho notifiques",
      "no li ho notifiques",
      "has de comunicar",
      "cal comunicar",
      "cal informar",
      "no ho comuniques",
      "no les informes",
      ...(lang === "gl"
        ? [
            "tes que notificar",
            "necesario notificar",
            "non o notifiques",
            "tes que comunicar",
            "debes comunicar",
            "necesario comunicar",
            "non llo notifiques",
            "non llo comuniques",
          ]
        : []),
    ]) {
      expect(text, `${lang}: ${verdict}`).not.toContain(verdict);
    }
  }
});

it.each(GUIDE_LANGUAGES)(
  "the %s table service guide keeps its Print the bill and Full invoice sections",
  (lang) => {
    const ids = rendered(lang, "table-service")!.sections.map(({ id }) => id);
    expect(ids).toContain("print-bill");
    expect(ids).toContain("full-invoice");
  },
);

it("the table service guide offers Close without paying and Reopen bill on a full invoice", () => {
  const guide = english("table-service");
  const text = (id: string) => {
    const start = guide.html.indexOf(`<section id="${id}"`);
    expect(start, id).toBeGreaterThanOrEqual(0);
    return guide.html.slice(start, guide.html.indexOf("</section>", start)).replace(/\s+/g, " ");
  };
  expect(text("print-bill")).toContain("<strong>Close without paying</strong>");
  expect(text("print-bill")).toContain("Issue corrective receipts and invoices");
  expect(text("print-bill")).toContain(
    "the reopened bill keeps it, and each new bill you move its dishes to starts as a full invoice to the same customer",
  );
  expect(text("print-bill")).toContain(
    "its invoice type cannot change until it is reopened with <strong>Reopen bill</strong>",
  );
  expect(text("full-invoice")).toContain(
    "unless <strong>Split equally</strong> or <strong>An amount</strong> in <strong>Pay</strong> ",
  );
});

it("the table service guide offers Change customer on a full invoice", () => {
  const guide = english("table-service");
  const start = guide.html.indexOf('<section id="full-invoice"');
  expect(start).toBeGreaterThanOrEqual(0);
  const text = guide.html
    .slice(start, guide.html.indexOf("</section>", start))
    .replace(/\s+/g, " ");
  for (const words of ["Change customer", "Issue updated invoice", "Issue new invoice"])
    expect(text).toContain(`<strong>${words}</strong>`);
  expect(text).toContain("An invoice not paid yet keeps what it owes");
});
