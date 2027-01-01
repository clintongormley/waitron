import replies from "../../../../packages/fiscal-verifactu/src/testing/aeat-replies.json";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { VENUE_SETUP_COUNTRY_PACKS } from "@waitron/country-packs";
import { actionRefusal, cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./review-screen.js";
import type { SetupReviewScreen } from "./review-screen.js";
import type { DeepPartial } from "../setup-app.js";
import type { FiscalReadinessResult, ProvisionBody } from "../api/client.js";

const q = (el: SetupReviewScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const text = (el: SetupReviewScreen, sel: string) => q(el, sel)?.textContent?.trim();

const SAMPLE_PIN = "9137";
const SAMPLE_PASSWORD = "s3cr3t-operator-pw";
const SAMPLE_PASSPHRASE = "pfx-unlock-2026";
const SAMPLE_PFX = "AAAABBBBCCCCDDDD";

function fullDraft(): DeepPartial<ProvisionBody> {
  return {
    mode: "live",
    venue: {
      country: "ES",
      taxId: "B12345678",
      legalName: "Sunny Deli SL",
      taxpayerDomicile: "Tax Road 8, 28013 Madrid",
      name: "Main Street",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      timeZone: "Europe/Madrid",
      seriesCode: "FA",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "RF",
      fullCorrectiveSeriesCode: "FX",
      admin: {
        firstNames: "Alba",
        lastNames: "Ramos",
        displayName: "Alba",
        email: "alba@example.com",
        pin: SAMPLE_PIN,
        password: SAMPLE_PASSWORD,
      },
    },
    aeatCert: { pfxBase64: SAMPLE_PFX, passphrase: SAMPLE_PASSPHRASE },
  };
}

afterEach(cleanupWidgets);

it("keeps the Edit label together beside the Spanish tax ID on a phone", async () => {
  setLocale("es-ES");
  try {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
      fiscalResult: { status: "rejected", rejections: [replies[4107]] },
    });
    const refusal = actionRefusal(el)!;
    refusal.style.width = "340px";
    const rows = el.shadowRoot!.querySelector("wt-form-actions dl");
    expect(rows).toBeTruthy();
    const buttons = rows!.querySelectorAll("wt-button");
    const labels = rows!.querySelectorAll("dt");
    expect(getComputedStyle(labels[0]!).color).toBe(getComputedStyle(q(el, ".group dt")!).color);
    expect(getComputedStyle(rows!.querySelector("dd")!).fontWeight).toBe(
      getComputedStyle(q(el, ".group dd")!).fontWeight,
    );
    expect(buttons).toHaveLength(1);
    for (const button of buttons) {
      const label = document.createRange();
      label.selectNodeContents(button);
      expect(label.getClientRects()).toHaveLength(1);
    }
  } finally {
    setLocale("en-GB");
  }
});

it.each([4104, 4107, 1109] as const)(
  "offers only the tax ID correction for AEAT %i",
  async (code) => {
    const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
      fiscalResult: { status: "rejected", rejections: [replies[code]] },
    });
    const refusal = actionRefusal(el)!;
    expect(refusal.textContent).toContain("AEAT does not recognise the tax ID B12345678.");
    expect(refusal.querySelector("small")?.textContent).toBe(`${code}: ${replies[code].message}`);
    expect(el.shadowRoot!.querySelectorAll("wt-form-actions dt")).toHaveLength(1);
    expect(q(el, "wt-form-actions dt")!.textContent).toBe("Tax ID");
    const destinations: unknown[] = [];
    host.addEventListener("setup-goto", (event) =>
      destinations.push((event as CustomEvent).detail),
    );
    for (const button of el.shadowRoot!.querySelectorAll<HTMLElement>(
      "wt-form-actions dl wt-button",
    ))
      button.click();
    expect(destinations).toEqual([{ screen: "venue", focus: "taxId" }]);
  },
);

it.each([
  [4115, "AEAT says the tax ID B12345678 is incorrect.", "venue"],
  [4116, "The tax ID B12345678 has the wrong format.", "venue"],
  [4109, "The tax ID B12345678 has the wrong format.", "venue"],
  [4112, "This certificate cannot submit records for tax ID B12345678.", "cert"],
] as const)("explains AEAT %i and opens the correction", async (code, reason, screen) => {
  const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    draft: fullDraft(),
    fiscalResult: { status: "rejected", rejections: [replies[code]] },
  });
  const refusal = actionRefusal(el)!;
  expect(refusal.textContent).toContain(reason);
  expect(q(el, "wt-form-actions dt")!.textContent).toBe("Tax ID");
  expect(q(el, "wt-form-actions dd")!.textContent).toContain("B12345678");
  expect(refusal.querySelector("small")?.textContent).toBe(`${code}: ${replies[code].message}`);
  let destination;
  host.addEventListener("setup-goto", (event) => {
    destination = (event as CustomEvent).detail.screen;
  });
  q(el, "wt-form-actions dl wt-button")!.click();
  expect(destination).toBe(screen);
});

it.each<[FiscalReadinessResult, string, string]>([
  [
    { status: "rejected", rejections: [replies[4102]] },
    "AEAT refused the test.",
    `4102: ${replies[4102].message}`,
  ],
  [
    {
      status: "rejected",
      rejections: [{ code: "fiscal.certificate_not_accepted", message: null }],
    },
    "AEAT did not accept this certificate.",
    "",
  ],
  [
    { status: "uncertain" },
    "This box couldn't confirm whether AEAT accepted the test invoice. AEAT may be unavailable, or this box may not be connected to the internet. Check this box's internet connection, then press Provision this box again.",
    "",
  ],
])("shows the reason for %j without a reply preview", async (fiscalResult, reason, detail) => {
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    draft: fullDraft(),
    fiscalResult,
  });
  const refusal = actionRefusal(el)!;
  expect(refusal.textContent?.trim()).toBe(reason + detail);
  expect(refusal.querySelectorAll("br")).toHaveLength(detail ? 1 : 0);
  expect(q(el, "wt-text-preview")).toBeNull();
});

it("says only that the request failed when no module words the refusal", async () => {
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    contributions: [{ module: "example", create: () => document.createElement("p") }],
    draft: fullDraft(),
    fiscalResult: { status: "rejected", rejections: [{ code: null, message: null }] },
  });
  expect(actionRefusal(el)!.textContent?.trim()).toBe("Request unsuccessful, please try again.");
});

it("shows the unreadable reply literally above the refusal until retry", async () => {
  const body = "<b>Busy</b>\n  &amp;  ".repeat(100);
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    draft: fullDraft(),
    fiscalResult: {
      status: "uncertain",
      reply: { status: 503, receivedAt: "2026-12-20T14:15:16Z", body },
    },
  });
  expect(actionRefusal(el)?.textContent?.trim()).toBe(
    "AEAT replied, but the reply shown on this page doesn't confirm whether AEAT accepted the test invoice. Press Provision this box to try again.",
  );
  const preview = page.getByRole("region", { name: "AEAT's reply" });
  await expect.element(preview).toBeVisible();
  expect(preview.element().textContent?.split("\n")[0]).toMatch(/^HTTP 503.*15:15:16$/);
  expect(preview.element().textContent?.split("\n").slice(1).join("\n")).toBe(body);
  const box = q(el, "wt-text-preview")!;
  expect(box.nextElementSibling).toBe(q(el, "wt-form-actions"));
  const region = preview.element() as HTMLElement;
  expect(region.scrollHeight).toBeGreaterThan(region.clientHeight);
  region.scrollTop = 100;
  expect(region.scrollTop).toBe(100);
  expect(getComputedStyle(box).overflow).toBe("visible");
  el.fiscalResult = undefined;
  await el.updateComplete;
  expect(actionRefusal(el)).toBeNull();
  expect(q(el, "wt-text-preview")).toBeNull();
});

it.each(["prepare", "live"] as const)(
  "asks for error reporting with the box ticked in %s",
  async (mode) => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: { ...fullDraft(), mode },
    });
    const changes: unknown[] = [];
    el.addEventListener("setup-patch", (event) =>
      changes.push((event as CustomEvent).detail.patch),
    );
    const choice = page.getByRole("checkbox", {
      name: "Send automatic error reports to Waitron Cloud",
    });
    await expect.element(choice).toBeChecked();
    expect(q(el, "wt-form-actions")!.getBoundingClientRect().top).toBeGreaterThan(
      q(el, "#error-reports-detail")!.getBoundingClientRect().bottom,
    );
    await choice.click();
    expect(changes).toEqual([{ errorReportsEnabled: false }]);
  },
);

it("shows the example report beside the choice, wrapping, and nothing in demo", async () => {
  const body = JSON.stringify({
    code: "route.dish_not_sent",
    source: "device",
    version: "1.10.0",
    time: 1767225720000,
    count: 2,
    logs: [],
  });
  const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    draft: { ...fullDraft(), mode: "prepare" },
    errorReportExample: body,
  });
  const example = page.getByRole("region", { name: "Example report" });
  await expect.element(example).toBeVisible();
  expect(example.element().textContent).toBe(JSON.stringify(JSON.parse(body), null, 2));
  expect(getComputedStyle(example.element()).whiteSpace).toBe("pre-wrap");
  const label = q(el, "wt-text-preview")!.previousElementSibling!;
  expect(label.matches("p.group-help")).toBe(true);
  expect(label.textContent!.trim()).toBe("Example report");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(label).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(label).marginTop).toBe("12px");
  expect(getComputedStyle(q(el, "wt-text-preview")!).marginTop).toBe("4px");
  expect(el.shadowRoot!.querySelectorAll("h3")).toHaveLength(0);
  el.draft = { ...fullDraft(), mode: "demo" };
  await el.updateComplete;
  expect(q(el, "wt-text-preview")).toBeNull();
});

it("says there is no example report when the status carries none", async () => {
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
    draft: { ...fullDraft(), mode: "live" },
  });
  expect(el.shadowRoot!.textContent).toContain(
    "There is no example report for this version of Waitron.",
  );
  expect(q(el, "wt-text-preview")).toBeNull();
});

it.each([
  ["en", "English"],
  ["es", t("venue.staff_language.es")],
  ["ca-ES-valencia", "Valencian"],
] as const)(
  "shows the explicit %s working language separately from receipts",
  async (staffLanguage, label) => {
    const draft = fullDraft();
    draft.venue!.staffLanguage = staffLanguage;
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=summary-staffLanguage]")).toBe(label);
    expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(t("venue.locale.es_es"));
  },
);

/** `fullDraft` with every row's value filled in, so no row shows a dash in place of a value. */
function everyRowDraft(mode: "demo" | "live"): DeepPartial<ProvisionBody> {
  const draft = fullDraft();
  draft.mode = mode;
  Object.assign(draft.venue!, {
    dayCutover: "04:00",
    addressLine1: "Main Street 1",
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
  });
  return draft;
}

describe("setup-review-screen's explanations", () => {
  afterEach(() => setLocale("en-GB"));

  it.each(["demo", "live"] as const)("puts no help button anywhere (%s)", async (mode) => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: everyRowDraft(mode),
    });
    if (mode === "live") expect(q(el, "[data-test=summary-cert]")).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("wt-help-tooltip")).toHaveLength(0);
  });

  it.each(["en-GB", "es-ES"] as const)(
    "shows the details immediately below each labelled heading (%s)",
    async (locale) => {
      setLocale(locale);
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
        draft: everyRowDraft("live"),
      });
      const groups = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-group]")];
      expect(groups).toHaveLength(3);
      groups.forEach((group) => {
        const heading = group.querySelector("h2")!;
        expect(group.getAttribute("aria-labelledby")).toBe(heading.id);
        const header = heading.parentElement!;
        const details = header.nextElementSibling!;
        expect(details.tagName).toBe("DL");
        expect(details.checkVisibility()).toBe(true);
        expect(details.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          header.getBoundingClientRect().bottom - 1,
        );
      });
    },
  );

  it.each(["demo", "live"] as const)(
    "gives every row of a section the same height at 1280 px (%s)",
    async (mode) => {
      const original = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(1280, 800);
        const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
          draft: everyRowDraft(mode),
        });
        const heights: { label: string; height: number }[] = [];
        for (const dt of el.shadowRoot!.querySelectorAll<HTMLElement>("dt")) {
          const dd = dt.nextElementSibling as HTMLElement;
          const top = Math.min(dt.getBoundingClientRect().top, dd.getBoundingClientRect().top);
          const bottom = Math.max(
            dt.getBoundingClientRect().bottom,
            dd.getBoundingClientRect().bottom,
          );
          heights.push({ label: dt.textContent!.trim(), height: Math.round(bottom - top) });
        }
        expect(heights.length).toBeGreaterThanOrEqual(11);
        const shortest = Math.min(...heights.map(({ height }) => height));
        expect(heights.filter(({ height }) => height > shortest + 1)).toEqual([]);
      } finally {
        await page.viewport(original.width, original.height);
      }
    },
  );

  it("centres the certificate label beside its value and Edit button", async () => {
    const original = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(1280, 800);
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
        draft: everyRowDraft("live"),
      });
      const value = q(el, "[data-test=summary-cert]")!.closest("dd")!;
      const label = document.createRange();
      label.selectNodeContents(value.previousElementSibling!);
      const labelBox = label.getBoundingClientRect();
      const valueBox = value.getBoundingClientRect();
      expect(
        Math.abs((labelBox.top + labelBox.bottom) / 2 - (valueBox.top + valueBox.bottom) / 2),
      ).toBeLessThan(2);
    } finally {
      await page.viewport(original.width, original.height);
    }
  });
});

describe("setup-review-screen receipt language labels", () => {
  afterEach(() => setLocale("en-GB"));

  it.each(["en-GB", "es-ES"] as const)(
    "uses the selection screen's translated labels in the review (%s)",
    async (locale) => {
      setLocale(locale);
      const draft = fullDraft();
      draft.venue!.invoiceLocales = [
        "es-ES",
        "ca-ES",
        "ca-ES-valencia",
        "gl-ES",
        "eu-ES",
        "unknown-language",
      ];
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
      expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(
        [
          t("venue.locale.es_es"),
          t("venue.locale.ca_es"),
          locale === "en-GB" ? "Valencian (Valencià)" : "Valenciano (Valencià)",
          t("venue.locale.gl_es"),
          t("venue.locale.eu_es"),
          "unknown-language",
        ].join(", "),
      );
      expect(draft.venue!.invoiceLocales).toEqual([
        "es-ES",
        "ca-ES",
        "ca-ES-valencia",
        "gl-ES",
        "eu-ES",
        "unknown-language",
      ]);
    },
  );

  it.each(["constructor", "toString", "__proto__"])(
    "keeps an unknown receipt-language code that names an inherited property (%s)",
    async (code) => {
      const draft = fullDraft();
      draft.venue!.invoiceLocales = [code];
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
      expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(code);
      expect(draft.venue!.invoiceLocales).toEqual([code]);
    },
  );

  it("updates a mounted review's language names when the wizard language changes", async () => {
    setLocale("en-GB");
    const draft = fullDraft();
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(t("venue.locale.es_es", "en-GB"));
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(t("venue.locale.es_es", "es-ES"));
    expect(draft.venue!.invoiceLocales).toEqual(["es-ES"]);
  });
});

describe("setup-review-screen", () => {
  it("groups the summary by setup step and edits the collected details", async () => {
    const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    const groups = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-group]")];
    expect(groups.map((group) => group.getAttribute("data-group"))).toEqual([
      "business",
      "venue",
      "account",
    ]);
    expect(groups.map((group) => group.querySelector("h2")?.textContent?.trim())).toEqual([
      "Business",
      "Venue",
      "Your account",
    ]);
    expect(q(el, "[data-test=summary-legalName]")!.closest("[data-group]")).toBe(groups[0]);
    expect(q(el, "[data-test=summary-invoiceLocales]")!.closest("[data-group]")).toBe(groups[1]);
    expect(q(el, "[data-test=summary-admin-email]")!.closest("[data-group]")).toBe(groups[2]);
    expect(q(el, "h1 + p")).toBeNull();
    const destinations: string[] = [];
    host.addEventListener("setup-goto", (event) =>
      destinations.push((event as CustomEvent<{ screen: string }>).detail.screen),
    );
    for (const group of groups) group.querySelector<HTMLElement>("[data-test=edit]")!.click();
    expect(destinations).toEqual(["venue", "venue", "admin"]);
    expect(groups[0].querySelector<HTMLElement>("[data-test=edit-cert]")).not.toBeNull();
    groups[0].querySelector<HTMLElement>("[data-test=edit-cert]")!.click();
    expect(destinations.at(-1)).toBe("cert");
  });

  it("shows a single mode badge with demo context and uses form actions", async () => {
    const draft = fullDraft();
    draft.mode = "demo";
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(q(el, "h1 + p")).toBeNull();
    expect(q(el, "[data-group] .group-help")).toBeNull();
    expect(text(el, "[data-test=mode-badge]")).toBe("Demo");
    expect(el.shadowRoot!.querySelectorAll("[data-test=demo-defaults]")).toHaveLength(1);
    expect(q(el, "[data-test=summary-mode]")).toBeNull();
    expect(q(el, "[data-test=summary-cert]")).toBeNull();
    const actions = q(el, "wt-form-actions")!;
    expect(actions.querySelector("[data-test=back]")!.getAttribute("slot")).toBe("cancel");
    expect(actions.querySelector("[data-test=provision]")).not.toBeNull();
  });

  it("names receipt languages and hides a display name identical to the account name", async () => {
    const draft = fullDraft();
    draft.venue!.invoiceLocales = ["ca-ES", "es-ES"];
    draft.venue!.admin!.displayName = "Alba Ramos";
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=summary-invoiceLocales]")).toContain("Català");
    expect(text(el, "[data-test=summary-invoiceLocales]")).not.toContain("ca-ES");
    expect(q(el, "[data-test=summary-admin]")).toBeNull();
  });

  it("names every receipt language offered by the setup country packs", async () => {
    for (const pack of VENUE_SETUP_COUNTRY_PACKS) {
      const draft = fullDraft();
      draft.venue!.invoiceLocales = [...pack.invoiceLocales];
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
      const shown = text(el, "[data-test=summary-invoiceLocales]")!;
      for (const locale of pack.invoiceLocales) expect(shown).not.toContain(locale);
    }
  });

  it("labels the receipt language and leaves explanations off individual rows", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(
      q(el, "[data-test=summary-invoiceLocales]")!
        .closest("dd")
        ?.previousElementSibling?.textContent?.trim(),
    ).toBe("Default receipt language");
    const rowHelp = [
      ["summary-invoiceLocales", "Receipts use this language for their fixed words."],
      ["summary-dayCutover", "Sales after this time belong to the next business day."],
      [
        "summary-cert",
        "The certificate lets Waitron submit live invoice records to the tax agency.",
      ],
    ];
    for (const [field, explanation] of rowHelp) {
      const value = q(el, `[data-test=${field}]`)!;
      const label = value.closest("dd")?.previousElementSibling;
      expect(label?.querySelector("wt-help-tooltip")).toBeNull();
      expect(label?.textContent).not.toContain(explanation);
    }
  });

  it("names the country in the wizard's language", async () => {
    setLocale("es-ES");
    try {
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
        draft: fullDraft(),
      });
      expect(text(el, "[data-test=summary-country]")).toBe("España");
    } finally {
      setLocale("en-GB");
    }
  });

  it("summarises the non-secret draft fields", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(text(el, "[data-test=mode-badge]")).toBe("Live");
    expect(text(el, "[data-test=summary-country]")).toBe("Spain");
    expect(text(el, "[data-test=summary-taxId]")).toBe("B12345678");
    expect(text(el, "[data-test=summary-legalName]")).toBe("Sunny Deli SL");
    expect(text(el, "[data-test=summary-taxpayerDomicile]")).toBe("Tax Road 8, 28013 Madrid");
    expect(text(el, "[data-test=summary-name]")).toBe("Main Street");
    expect(text(el, "[data-test=summary-admin-name]")).toBe("Alba Ramos");
    expect(text(el, "[data-test=summary-admin]")).toBe("Alba");
    expect(text(el, "[data-test=summary-admin-email]")).toBe("alba@example.com");
  });

  it("keeps series off Review and ends Business with the certificate", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(el.shadowRoot!.textContent).not.toMatch(/series/i);
    expect(q(el, "[data-group=business] dd:last-child [data-test=summary-cert]")).not.toBeNull();
    expect(q(el, "[data-test=edit-cert]")?.getAttribute("aria-label")).toBe(
      "Edit AEAT certificate",
    );
  });

  it("shows the certificate as attached, and NEVER renders any secret value", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(text(el, "[data-test=summary-cert]")).toBe("attached");
    const rendered = el.shadowRoot!.textContent ?? "";
    expect(rendered).not.toContain(SAMPLE_PIN);
    expect(rendered).not.toContain(SAMPLE_PASSWORD);
    expect(rendered).not.toContain(SAMPLE_PASSPHRASE);
    expect(rendered).not.toContain(SAMPLE_PFX);
  });

  it("omits the certificate and its Edit button in Prepare", async () => {
    const draft = fullDraft();
    draft.mode = "prepare";
    delete draft.aeatCert;
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(q(el, "[data-test=summary-cert]")).toBeNull();
    expect(q(el, "[data-test=edit-cert]")).toBeNull();
  });

  it("shows the certificate as not attached when no aeatCert is present", async () => {
    const draft = fullDraft();
    delete draft.aeatCert;
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=summary-cert]")).toBe("not attached");
  });

  it("treats an aeatCert with an empty pfxBase64 as not attached", async () => {
    const draft = fullDraft();
    draft.aeatCert = { pfxBase64: "", passphrase: "" };
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=summary-cert]")).toBe("not attached");
  });

  it("renders missing fields as dashes and omits an unset display name", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft: {} });
    expect(text(el, "[data-test=mode-badge]")).toBe("—");
    expect(text(el, "[data-test=summary-country]")).toBe("—");
    expect(text(el, "[data-test=summary-name]")).toBe("—");
    expect(text(el, "[data-test=summary-admin-name]")).toBe("—");
    expect(q(el, "[data-test=summary-admin]")).toBeNull();
    expect(text(el, "[data-test=summary-admin-email]")).toBe("—");
    expect(text(el, "[data-test=summary-cert]")).toBe("not attached");
  });

  it("emits provision-requested (composed) when Provision is clicked", async () => {
    const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    const requested = new Promise<boolean>((resolve) =>
      host.addEventListener("provision-requested", () => resolve(true)),
    );
    q(el, "[data-test=provision]")!.click();
    expect(await requested).toBe(true);
  });

  it("shows a routed-back refusal above the Provision buttons only when set", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(actionRefusal(el)).toBeNull();

    const withError = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
      errorMessage: "The box rejected the details (field: taxId). Check your entries.",
    });
    const banner = actionRefusal(withError.el)!;
    expect(banner).not.toBeNull();
    expect(banner.getAttribute("role")).toBe("alert");
    expect(banner.textContent).toContain("taxId");
  });

  it("steps back via setup-goto", async () => {
    const { el, host } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    const goto = new Promise<unknown>((resolve) =>
      host.addEventListener("setup-goto", (e) => resolve((e as CustomEvent).detail)),
    );
    q(el, "[data-test=back]")!.click();
    expect(await goto).toEqual({ screen: "venue" });
  });
});

it("shows the fixed demo identity's note and full venue details for review", async () => {
  const draft = fullDraft();
  draft.mode = "demo";
  Object.assign(draft.venue!, {
    dayCutover: "04:00",
    addressLine1: "Main Street 1",
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
  });
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
  expect(text(el, "[data-test=demo-defaults]")).toBe(
    "The legal name and tax ID below are Waitron's fixed demo values. They are made up. Waitron also supplied the other business and invoice defaults below. Demo does not submit invoices to the tax agency.",
  );
  expect(q(el, "[data-test=summary-operationDescription]")).toBeNull();
  expect(q(el, "[data-test=summary-tillName]")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toMatch(/\btill\b/i);
  expect(text(el, "[data-test=summary-address]")).toBe("Main Street 1, 28013 Madrid");
  expect(text(el, "[data-test=summary-dayCutover]")).toBe("04:00");
});

it("shows the venue's address without a province the city is one of the names of", async () => {
  const draft = fullDraft();
  Object.assign(draft.venue!, {
    addressLine1: "Main Street 1",
    postalCode: "03001",
    city: "Alicante",
    province: "Alicante/Alacant",
  });
  const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
  expect(text(el, "[data-test=summary-address]")).toBe("Main Street 1, 03001 Alicante");
});

describe("setup-review-screen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("shows its heading, labels, certificate state and buttons in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(text(el, "h1")).toBe("Revisar y configurar");
    const labels = [...el.shadowRoot!.querySelectorAll("dt")].map((dt) =>
      dt.textContent?.replace(dt.querySelector("wt-help-tooltip")?.textContent ?? "", "").trim(),
    );
    expect(labels).toContain("Razón social");
    expect(labels).toContain("Certificado de la AEAT");
    expect(labels.join(" ")).not.toMatch(/serie/i);
    expect(text(el, "[data-test=summary-cert]")).toBe("adjunto");
    expect(text(el, "[data-test=provision]")).toBe("Configurar este servidor");
    expect(text(el, "[data-test=back]")).toBe("Volver");
  });

  it("says in Spanish that the demo's legal name and tax ID are Waitron's fixed demo values", async () => {
    setLocale("es-ES");
    const draft = fullDraft();
    draft.mode = "demo";
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "[data-test=demo-defaults]")).toBe(
      "La razón social y el número de identificación fiscal de abajo son los valores fijos de demostración de Waitron. Son inventados. Waitron también ha puesto los demás valores del negocio y de factura de abajo. La demostración no envía facturas a la Agencia Tributaria.",
    );
  });

  it("names each mode in Spanish, and shows an unknown mode as it came", async () => {
    setLocale("es-ES");
    const expected: Record<string, string> = {
      demo: "Demostración",
      prepare: "Preparación",
      live: "En vivo",
      someday: "someday",
    };
    for (const [mode, shown] of Object.entries(expected)) {
      const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
        draft: { ...fullDraft(), mode } as DeepPartial<ProvisionBody>,
      });
      expect(text(el, "[data-test=mode-badge]")).toBe(shown);
    }
  });

  it("redraws in Spanish when the language is switched while it is open", async () => {
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: fullDraft(),
    });
    expect(text(el, "h1")).toBe("Review and provision");
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(el, "h1")).toBe("Revisar y configurar");
    expect(text(el, "[data-test=summary-cert]")).toBe("adjunto");
  });
});

it("previews Review in Basque with the venue's chosen receipt languages", async () => {
  setLocale("eu-ES");
  try {
    const draft = fullDraft();
    draft.venue!.invoiceLocales = ["ca-ES-valencia", "es-ES"];
    const { el } = await mountWidget<SetupReviewScreen>("setup-review-screen", { draft });
    expect(text(el, "h1")).toBe("Berrikusi eta konfiguratu");
    expect(text(el, "[data-test=summary-invoiceLocales]")).toBe(
      t("venue.locale.ca_es_valencia") + ", " + t("venue.locale.es_es"),
    );
    expect(draft.venue!.invoiceLocales).toEqual(["ca-ES-valencia", "es-ES"]);
  } finally {
    setLocale("en-GB");
  }
});
