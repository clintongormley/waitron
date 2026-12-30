import { held, taxWindow } from "../../test/certificate-window-fixtures.js";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import {
  currentLocale,
  setLocale,
  type DashboardRequest,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { CertificateCardView } from "./client.js";
import type { AeatCertificateCard } from "./certificate-card.js";

type Installed = NonNullable<CertificateCardView["installed"]>;
type Settle = { resolve(value: CertificateCardView): void; reject(reason: unknown): void };

const healthy: Installed = {
  kind: "representante",
  organisation: "BAR LUCÍA S.L.",
  taxId: "B12345674",
  taxIdMatches: true,
  issuer: "AC Representación (FNMT-RCM)",
  validFrom: "2025-10-03T08:00:00.000Z",
  validUntil: "2027-10-03T08:00:00.000Z",
  daysLeft: 350,
  stage: null,
  installedAt: "2025-11-14T09:12:00.000Z",
  source: "setup",
  installedByName: null,
  lastAcceptedAt: "2026-10-18T11:02:00.000Z",
};

function view(installed: Partial<Installed> | null, over: Partial<CertificateCardView> = {}) {
  return {
    filing: true,
    revision: installed === null ? null : "rev-1",
    timeZone: "Europe/Madrid",
    installed: installed === null ? null : { ...healthy, ...installed },
    ...over,
  } satisfies CertificateCardView;
}

const hosts: HTMLElement[] = [];
let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
  setLocale(locale);
});

async function mount(
  answer: () => Promise<unknown>,
  readOnly = false,
  onConnectionFailure?: VenueConnectionFailure,
): Promise<{ card: AeatCertificateCard; request: ReturnType<typeof vi.fn> }> {
  const request = vi.fn(answer);
  const handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
    taxWindow,
    request: request as unknown as DashboardRequest,
  });
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(handle.render(readOnly, onConnectionFailure), host);
  const card = host.querySelector("dashboard-aeat-certificate-card") as AeatCertificateCard;
  await vi.waitFor(() =>
    onConnectionFailure
      ? expect(onConnectionFailure).toHaveBeenCalled()
      : expect(
          card.shadowRoot?.querySelector("[data-state]:not([data-state=loading])"),
        ).not.toBeNull(),
  );
  await card.updateComplete;
  return { card, request };
}

function text(card: AeatCertificateCard, selector: string): string {
  const el = card.shadowRoot!.querySelector(selector);
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function rows(card: AeatCertificateCard): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dd of card.shadowRoot!.querySelectorAll("dd[data-test]")) {
    const label = (dd.previousElementSibling?.textContent ?? "").trim();
    out[label] = (dd.textContent ?? "").replace(/\s+/g, " ").trim();
  }
  return out;
}

function button(card: AeatCertificateCard): HTMLElement | null {
  return card.shadowRoot!.querySelector("wt-button[data-test=certificate-action]");
}

describe("dashboard-aeat-certificate-card", () => {
  it("renders the Basque preview in the dashboard", async () => {
    setLocale("eu-ES");
    const { card } = await mount(async () => view({}));
    expect(text(card, "h2")).toBe("AEATren ziurtagiria");
    expect(button(card)?.textContent?.trim()).toBe("Ordeztu ziurtagiria");
  });

  it("shows every row for a healthy certificate", async () => {
    const { card, request } = await mount(async () => view({}));

    expect(request).toHaveBeenCalledWith("/management-api/fiscal-certificate", "GET", undefined, {
      passive: true,
    });
    expect(text(card, "h2")).toBe("AEAT certificate");
    const help = card.shadowRoot!.querySelector("wt-help-tooltip")!;
    expect(help.ariaLabel).toBe("Help: AEAT certificate");
    expect(help.guideHref).toBe("/help/en/aeat-certificate#validate");
    expect(help.textContent.trim()).toBe("");
    expect(rows(card)).toEqual({
      "Issued to": "BAR LUCÍA S.L.",
      "Tax ID": "B12345674 · matches the business",
      Type: "Representative (representante)",
      "Issued by": "AC Representación (FNMT-RCM)",
      "Valid from": "3 Oct 2025",
      "Valid until": "3 Oct 2027 · 350 days left",
      Installed: "14 Nov 2025, 10:12 · during setup",
      "Last accepted filing": "18 Oct 2026, 13:02",
    });
    expect(card.shadowRoot!.querySelector("[data-test=certificate-status]")).toBeNull();
    expect(
      card.shadowRoot!.querySelector("dd[data-test=valid-until]")!.getAttribute("data-stage"),
    ).toBeNull();
    expect(button(card)?.textContent?.trim()).toBe("Replace certificate");
    expect(button(card)?.getAttribute("variant")).toBe("secondary");
  });

  it("names the installer, says when no filing has been accepted, and flags another tax ID", async () => {
    const { card } = await mount(async () =>
      view({
        kind: "sello",
        taxIdMatches: false,
        source: "dashboard",
        installedByName: "Marta Soler",
        lastAcceptedAt: null,
      }),
    );
    const r = rows(card);
    expect(r.Type).toBe("Company seal (sello)");
    expect(r["Tax ID"]).toBe("B12345674 · does not match the business");
    expect(r.Installed).toBe("14 Nov 2025, 10:12 · Marta Soler");
    expect(r["Last accepted filing"]).toBe("None since it was installed");
  });

  it("says not recorded when the dashboard install's person is gone", async () => {
    const { card } = await mount(async () => view({ source: "dashboard", installedByName: null }));
    expect(rows(card).Installed).toBe("14 Nov 2025, 10:12 · not recorded");
  });

  it("shows the amber line by type", async () => {
    const amber = {
      validUntil: "2026-12-01T08:00:00.000Z",
      daysLeft: 44,
      stage: "warning",
    } as const;
    const representative = await mount(async () => view(amber));
    expect(text(representative.card, "[data-test=certificate-status]")).toBe(
      "This certificate expires on 1 Dec 2026. Get the new one from FNMT before then.",
    );
    expect(
      representative.card
        .shadowRoot!.querySelector("[data-test=certificate-status]")!
        .getAttribute("data-stage"),
    ).toBe("warning");
    expect(rows(representative.card)["Valid until"]).toBe("1 Dec 2026 · 44 days left");
    expect(
      representative.card
        .shadowRoot!.querySelector("dd[data-test=valid-until]")!
        .getAttribute("data-stage"),
    ).toBe("warning");

    const seal = await mount(async () => view({ ...amber, kind: "sello" }));
    expect(text(seal.card, "[data-test=certificate-status]")).toBe(
      "This certificate expires on 1 Dec 2026. Ask FNMT for the new one now: a new seal can take weeks.",
    );
  });

  it("shows the red line with the days", async () => {
    const { card } = await mount(async () =>
      view({ validUntil: "2026-10-31T23:59:00.000Z", daysLeft: 14, stage: "urgent" }),
    );
    const status = card.shadowRoot!.querySelector("[data-test=certificate-status]")!;
    expect(status.getAttribute("data-stage")).toBe("urgent");
    expect(
      card.shadowRoot!.querySelector("dd[data-test=valid-until]")!.getAttribute("data-stage"),
    ).toBe("urgent");
    expect(text(card, "[data-test=certificate-status]")).toBe(
      "This certificate expires in 14 days. After that, fiscal records wait until a new one is installed. Sales are not affected.",
    );
    expect(button(card)?.getAttribute("variant")).toBe("primary");
  });

  it("says AEAT refused the certificate in place of the days-left line, in English and Spanish", async () => {
    // 00:30 Madrid on 12 Oct 2026 is 22:30 UTC on the 11th.
    const refused = view({
      validUntil: "2026-10-31T23:59:00.000Z",
      daysLeft: 14,
      stage: "urgent",
      notAcceptedAt: "2026-10-11T22:30:00.000Z",
    });
    const { card } = await mount(async () => refused);
    const status = card.shadowRoot!.querySelector("[data-test=certificate-status]")!;
    expect(status.getAttribute("data-stage")).toBe("not-accepted");
    expect(text(card, "[data-test=certificate-status]")).toBe(
      "AEAT did not accept this certificate on 12 Oct 2026.",
    );
    expect(text(card, "[data-test=valid-until]")).toBe("1 Nov 2026");
    expect(button(card)?.getAttribute("variant")).toBe("primary");

    setLocale("es");
    const spanish = await mount(async () => refused);
    expect(text(spanish.card, "[data-test=certificate-status]")).toBe(
      "La AEAT no aceptó este certificado el 12 oct 2026.",
    );
    expect(text(spanish.card, "[data-test=valid-until]")).toBe("1 nov 2026");
  });

  it("shows the refusal for a certificate with no expiry stage", async () => {
    const { card } = await mount(async () => view({ notAcceptedAt: "2026-10-11T22:30:00.000Z" }));
    expect(text(card, "[data-test=certificate-status]")).toBe(
      "AEAT did not accept this certificate on 12 Oct 2026.",
    );
    expect(button(card)?.getAttribute("variant")).toBe("primary");
  });

  it("shows the expired line", async () => {
    const { card } = await mount(async () =>
      view({ validUntil: "2026-10-24T23:30:00.000Z", daysLeft: -3, stage: "expired" }),
    );
    expect(text(card, "[data-test=certificate-status]")).toBe(
      "This certificate expired on 25 Oct 2026. Sales continue, but fiscal records wait until you install a new one.",
    );
    expect(rows(card)["Valid until"]).toBe("Expired on 25 Oct 2026");
    expect(
      card.shadowRoot!.querySelector("dd[data-test=valid-until]")!.getAttribute("data-stage"),
    ).toBe("expired");
    expect(button(card)?.getAttribute("variant")).toBe("primary");
  });

  it("says Expires tomorrow, 01:30 the day before and Expires today, 01:30 on the day", async () => {
    // E9: 01:30 Madrid on 25 Oct 2026 is 23:30 UTC on the 24th.
    const validUntil = "2026-10-24T23:30:00.000Z";
    const before = await mount(async () => view({ validUntil, daysLeft: 1, stage: "urgent" }));
    expect(rows(before.card)["Valid until"]).toBe("25 Oct 2026 · Expires tomorrow, 01:30");

    const onTheDay = await mount(async () => view({ validUntil, daysLeft: 0, stage: "urgent" }));
    expect(rows(onTheDay.card)["Valid until"]).toBe("25 Oct 2026 · Expires today, 01:30");

    const utc = await mount(async () =>
      view({ validUntil, daysLeft: 0, stage: "urgent" }, { timeZone: "UTC" }),
    );
    expect(rows(utc.card)["Valid until"]).toBe("24 Oct 2026 · Expires today, 23:30");
  });

  it("says tomorrow and today, at the venue-zone time, in the red line on the last two days", async () => {
    const validUntil = "2026-10-24T23:30:00.000Z";
    const before = await mount(async () => view({ validUntil, daysLeft: 1, stage: "urgent" }));
    expect(text(before.card, "[data-test=certificate-status]")).toBe(
      "This certificate expires tomorrow at 01:30. After that, fiscal records wait until a new one is installed. Sales are not affected.",
    );

    const onTheDay = await mount(async () => view({ validUntil, daysLeft: 0, stage: "urgent" }));
    expect(text(onTheDay.card, "[data-test=certificate-status]")).toBe(
      "This certificate expires today at 01:30. After that, fiscal records wait until a new one is installed. Sales are not affected.",
    );

    const utc = await mount(async () =>
      view({ validUntil, daysLeft: 0, stage: "urgent" }, { timeZone: "UTC" }),
    );
    expect(text(utc.card, "[data-test=certificate-status]")).toBe(
      "This certificate expires today at 23:30. After that, fiscal records wait until a new one is installed. Sales are not affected.",
    );

    setLocale("es-ES");
    const tomorrowEs = await mount(async () => view({ validUntil, daysLeft: 1, stage: "urgent" }));
    expect(text(tomorrowEs.card, "[data-test=certificate-status]")).toBe(
      "Este certificado caduca mañana a las 01:30. Después, los registros fiscales esperan hasta que se instale uno nuevo. Las ventas no se ven afectadas.",
    );
    const todayEs = await mount(async () => view({ validUntil, daysLeft: 0, stage: "urgent" }));
    expect(text(todayEs.card, "[data-test=certificate-status]")).toBe(
      "Este certificado caduca hoy a las 01:30. Después, los registros fiscales esperan hasta que se instale uno nuevo. Las ventas no se ven afectadas.",
    );
  });

  it('shows "not shown on the certificate" and "—" when the certificate carries neither', async () => {
    const { card } = await mount(async () =>
      view({ organisation: null, taxId: null, taxIdMatches: null, issuer: null }),
    );
    const r = rows(card);
    expect(r["Issued to"]).toBe("—");
    expect(r["Tax ID"]).toBe("not shown on the certificate");
    expect(r["Issued by"]).toBe("—");
  });

  it("says no certificate is installed and offers Install certificate", async () => {
    const { card } = await mount(async () => view(null));
    expect(text(card, "[data-test=certificate-message]")).toBe(
      "No certificate installed. Fiscal records wait until one is.",
    );
    expect(card.shadowRoot!.querySelector("dl")).toBeNull();
    expect(button(card)?.textContent?.trim()).toBe("Install certificate");
  });

  it("says the box needs none and offers no button when filing is false", async () => {
    const { card } = await mount(async () => view({}, { filing: false }));
    expect(text(card, "[data-test=certificate-message]")).toBe(
      "This box does not send records to AEAT, so it needs no certificate.",
    );
    expect(card.shadowRoot!.querySelector("dl")).toBeNull();
    expect(button(card)).toBeNull();
    expect(card.shadowRoot!.querySelector("[data-test=certificate-validate]")).toBeNull();
    expect(card.shadowRoot!.querySelector("wt-help-tooltip")).toBeNull();
  });

  it('shows "Installed: not recorded" with Replace certificate when the vault has one but no row', async () => {
    const { card } = await mount(async () => view(null, { revision: "rev-1" }));
    expect(rows(card)).toEqual({ Installed: "not recorded" });
    expect(text(card, "[data-test=certificate-validate]")).toBe("Validate certificate");
    expect(button(card)?.textContent?.trim()).toBe("Replace certificate");
  });

  it("offers no button when read-only", async () => {
    const healthyCard = await mount(async () => view({}), true);
    expect(rows(healthyCard.card)["Issued to"]).toBe("BAR LUCÍA S.L.");
    expect(button(healthyCard.card)).toBeNull();

    const empty = await mount(async () => view(null), true);
    expect(button(empty.card)).toBeNull();
  });

  it("shows shapes while waiting for the saved certificate", async () => {
    let answer!: (value: CertificateCardView) => void;
    const mounted = mount(() => new Promise((resolve) => (answer = resolve)));
    const root = hosts.at(-1)!.querySelector("dashboard-aeat-certificate-card")!.shadowRoot!;
    try {
      await expect
        .poll(() => root.querySelector(".read-list-shapes"), { timeout: 700 })
        .not.toBeNull();
    } finally {
      answer(view(null));
      await mounted;
    }
    expect(root.querySelector(".read-list-shapes")).toBeNull();
  });

  it.each(["pending", "failed", "unreadable", "nonfiling"])(
    "opens Business Change when the first certificate read is %s",
    async (state) => {
      const first = held();
      const request = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(view({}));
      const handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({ request, taxWindow });
      const host = document.createElement("div");
      document.body.append(host);
      hosts.push(host);
      render(handle.render(), host);
      const card = host.querySelector("dashboard-aeat-certificate-card")!;
      await card.updateComplete;
      if (state === "failed" || state === "unreadable") {
        if (state === "unreadable") request.mockRejectedValue({ code: "server.internal" });
        first.reject({ code: "server.internal" });
        await expect
          .poll(() => card.shadowRoot!.querySelector("[data-first-read-failed]"))
          .toBeTruthy();
      }
      handle.changeTaxDetails!();
      first.resolve(state === "nonfiling" ? view(null, { filing: false }) : view({}));
      await expect
        .poll(
          () =>
            card
              .shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")
              ?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>(
                "wt-input[name=legalName]",
              )?.value,
        )
        .toBe("Bar");
      expect(request).toHaveBeenCalledTimes(state === "failed" || state === "unreadable" ? 2 : 1);
      const root = card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")!.shadowRoot!;
      expect(!!root.querySelector("[data-test=choose-certificate]")).toBe(
        state === "pending" || state === "failed",
      );
      if (state === "unreadable") {
        expect(
          root.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=taxId]")!.disabled,
        ).toBe(true);
        await userEvent.fill(
          root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
          "New name",
        );
        await userEvent.click(root.querySelector("[data-test=certificate-save]")!);
        await expect
          .poll(() => card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog"))
          .toBeNull();
      }
    },
  );

  it("names a failed read and retries the certificate from the keyboard", async () => {
    const { card, request } = await mount(async () => {
      throw { code: "server.internal", status: 500 };
    });
    const heading = document.createElement("h1");
    hosts.at(-1)!.prepend(heading);
    const root = card.shadowRoot!;
    expect(text(card, "[data-first-read-failed] [role=alert]")).toBe(
      "The AEAT certificate could not be loaded.",
    );
    expect(card.shadowRoot!.querySelector("dl")).toBeNull();
    expect(card.shadowRoot!.querySelector("[data-test=certificate-message]")).toBeNull();
    expect(button(card)).toBeNull();
    request.mockResolvedValueOnce(view({}));
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(heading);
    expect(button(card)).not.toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
  });

  it("leaves a lost connection to the settings page's shared retry and reports when it reads again", async () => {
    const report = vi.fn<VenueConnectionFailure>();
    const { card, request } = await mount(
      async () => {
        throw { code: "connection.timed_out" };
      },
      false,
      report,
    );
    expect(
      card.shadowRoot!.querySelector("[data-test=first-read-notice], [role=alert]"),
    ).toBeNull();
    expect(card.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(card.shadowRoot!.textContent).not.toContain("Can't reach the box.");
    expect(card.shadowRoot!.querySelector("section")).toBeNull();
    expect(card.shadowRoot!.textContent).not.toContain("AEAT certificate");
    expect(report).toHaveBeenLastCalledWith(true, expect.any(Function));
    request.mockResolvedValueOnce(view({}));
    await report.mock.lastCall![1]();
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("[data-state]")!.getAttribute("data-state")).toBe(
      "loaded",
    );
    expect(button(card)).not.toBeNull();
    expect(report).toHaveBeenLastCalledWith(false, expect.any(Function));
    report.mockClear();
    card.remove();
    expect(report).toHaveBeenCalledExactlyOnceWith(false, expect.any(Function));
  });

  it("keeps an open certificate window when a reload loses the connection", async () => {
    const report = vi.fn<VenueConnectionFailure>();
    const { card, request } = await mount(async () => view({}), false, report);
    button(card)!.click();
    await vi.waitFor(() =>
      expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
    );
    await card.updateComplete;
    const dialog = card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")!;
    expect(dialog).not.toBeNull();
    request.mockRejectedValueOnce({ code: "connection.timed_out" });
    report.mockClear();
    dialog.dispatchEvent(
      new CustomEvent("venue-identity-changed", {
        bubbles: true,
        composed: true,
        detail: { checkedAt: "2026-12-20T10:00:00Z" },
      }),
    );
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith(true, expect.any(Function)));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("section")).toBeNull();
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBe(dialog);
  });

  it("draws its own lost-connection notice when no settings page shares a retry", async () => {
    const { card } = await mount(async () => {
      throw { code: "connection.timed_out" };
    });
    expect(card.shadowRoot!.textContent).toContain("Can't reach the box.");
    expect(card.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  });

  it.each([
    ["answers", (settle: Settle) => settle.resolve(view({}))],
    ["fails", (settle: Settle) => settle.reject({ code: "server.internal" })],
  ])("ignores a read that %s after the card left the page", async (_, finish) => {
    const settle = {} as Settle;
    const request = vi.fn(
      () =>
        new Promise<CertificateCardView>((resolve, reject) => {
          settle.resolve = resolve;
          settle.reject = reject;
        }),
    );
    const handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
      request: request as unknown as DashboardRequest,
    });
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    render(handle.render(), host);
    const card = host.querySelector("dashboard-aeat-certificate-card") as AeatCertificateCard;
    await card.updateComplete;
    card.remove();
    finish(settle);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("[data-state]")!.getAttribute("data-state")).toBe(
      "loading",
    );
  });

  it("repaints in the new language when the language changes while it is shown", async () => {
    const { card } = await mount(async () => view({}));
    setLocale("es-ES");
    await card.updateComplete;
    expect(text(card, "h2")).toBe("Certificado de la AEAT");
    expect(rows(card)["Válido hasta"]).toBe("3 oct 2027 · quedan 350 días");
    expect(card.shadowRoot!.querySelector("wt-help-tooltip")!.guideHref).toBe(
      "/help/es/aeat-certificate#validate",
    );
  });

  it("renders in Spanish", async () => {
    setLocale("es-ES");
    const { card } = await mount(async () => view({}));
    expect(text(card, "h2")).toBe("Certificado de la AEAT");
    expect(rows(card)).toEqual({
      "Emitido a": "BAR LUCÍA S.L.",
      NIF: "B12345674 · coincide con el negocio",
      Tipo: "Representante",
      "Emitido por": "AC Representación (FNMT-RCM)",
      "Válido desde": "3 oct 2025",
      "Válido hasta": "3 oct 2027 · quedan 350 días",
      Instalado: "14 nov 2025, 10:12 · durante la configuración",
      "Último envío aceptado": "18 oct 2026, 13:02",
    });
    expect(button(card)?.textContent?.trim()).toBe("Sustituir certificado");
  });
});

it("shows the Galician certificate and remaining validity", async () => {
  setLocale("gl-ES");
  const { card } = await mount(async () => view({}));
  expect(text(card, "h2")).toBe("Certificado da AEAT");
  expect(text(card, "dd[data-test=valid-until]")).toContain("quedan 350 días");
});

it("updates the match when Business details changes the tax ID", async () => {
  const { card, request } = await mount(async () => view({}));
  expect(rows(card)["Tax ID"]).toContain("matches the business");
  request.mockResolvedValue(view({ taxIdMatches: false }));
  document.dispatchEvent(new Event("venue-identity-changed"));
  await expect.poll(() => rows(card)["Tax ID"]).toContain("does not match");
});

describe("the certificate card on a Preparation box", () => {
  const practice = (installed: Partial<Installed> | null) =>
    view(
      installed === null
        ? null
        : {
            source: "dashboard",
            installedByName: "Marta Soler",
            installedAt: "2026-12-16T10:20:00.000Z",
            checkedAt: "2026-12-16T10:20:00.000Z",
            lastAcceptedAt: null,
            ...installed,
          },
      { practice: true },
    );
  const words = (card: AeatCertificateCard) => card.shadowRoot!.textContent;

  it("says none is installed, and offers Install certificate alone", async () => {
    const { card } = await mount(async () => practice(null));
    expect(text(card, "[data-test=certificate-message]")).toBe("No certificate installed.");
    expect(button(card)?.textContent?.trim()).toBe("Install certificate");
    expect(card.shadowRoot!.querySelector("[data-test=certificate-validate]")).toBeNull();
    expect(words(card)).not.toContain("iscal records");
  });

  it("ends its rows with when AEAT accepted the certificate, in English and Spanish", async () => {
    const { card } = await mount(async () => practice({}));
    expect(Object.entries(rows(card)).slice(-2)).toEqual([
      ["Installed", "16 Dec 2026, 11:20 · Marta Soler"],
      ["Accepted by AEAT", "16 Dec 2026, 11:20"],
    ]);
    expect(rows(card)).not.toHaveProperty("Last accepted filing");

    setLocale("es");
    const spanish = await mount(async () => practice({}));
    expect(Object.entries(rows(spanish.card)).at(-1)).toEqual([
      "Aceptado por la AEAT",
      "16 dic 2026, 11:20",
    ]);
    expect(rows(spanish.card)).not.toHaveProperty("Último envío aceptado");
  });

  it("leaves the last row out when the certificate was never checked", async () => {
    const { card } = await mount(async () => practice({ checkedAt: undefined }));
    expect(Object.keys(rows(card)).at(-1)).toBe("Installed");
  });

  it("says AEAT accepted a certificate this card just installed", async () => {
    const { card } = await mount(async () => practice({}));
    expect(card.shadowRoot!.querySelector("[data-test=certificate-installed]")).toBeNull();
    button(card)!.click();
    await vi.waitFor(() =>
      expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
    );
    await card.updateComplete;
    card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")!.dispatchEvent(
      new CustomEvent("venue-identity-changed", {
        bubbles: true,
        composed: true,
        detail: { replaced: true },
      }),
    );
    await expect
      .poll(() => text(card, "[data-test=certificate-installed]"))
      .toBe("Installed. AEAT accepted this certificate.");
  });

  it.each([
    [{ daysLeft: 5, stage: "urgent" }, "This certificate expires in 5 days."],
    [{ daysLeft: 1, stage: "urgent" }, "This certificate expires tomorrow at 01:30."],
    [{ daysLeft: 0, stage: "urgent" }, "This certificate expires today at 01:30."],
    [{ daysLeft: -3, stage: "expired" }, "This certificate expired on 25 Oct 2026."],
  ] as Array<[Partial<Installed>, string]>)(
    "says when the certificate expires and nothing of records that wait (%o)",
    async (state, sentence) => {
      const { card } = await mount(async () =>
        practice({ validUntil: "2026-10-24T23:30:00.000Z", ...state }),
      );
      expect(text(card, "[data-test=certificate-status]")).toBe(sentence);
      expect(button(card)?.getAttribute("variant")).toBe("primary");
      expect(words(card)).not.toContain("iscal records");
    },
  );

  const at = "2027-01-11T09:00:00.000Z";
  const refusedFor = (...rejectionCodes: (string | null)[]) => ({
    ...practice({}),
    goLiveRefusal: { taxId: "B00000000", at, rejectionCodes },
  });
  const unexplained = practice({ notAcceptedAt: at });

  it.each([
    ["en", unexplained, "AEAT did not accept this certificate on 11 Jan 2027. It gave no reason."],
    ["es", unexplained, "La AEAT no aceptó este certificado el 11 ene 2027. No dio el motivo."],
    [
      "ca-ES",
      unexplained,
      "L’AEAT no va acceptar aquest certificat el 11 de gen. 2027. No en va donar el motiu.",
    ],
    [
      "ca-ES-valencia",
      unexplained,
      "L’AEAT no va acceptar este certificat el 11 de gen. 2027. No en va donar el motiu.",
    ],
    ["gl-ES", unexplained, "A AEAT non aceptou este certificado o 11 xan. 2027. Non deu o motivo."],
    [
      "eu-ES",
      unexplained,
      "AEATk ez zuen ziurtagiri hau onartu (2027 urt. 11(a)). Ez zuen arrazoirik eman.",
    ],
    ["en", refusedFor("4112"), "AEAT refused this certificate for B00000000 on 11 Jan 2027."],
    [
      "es",
      refusedFor("4112"),
      "La AEAT rechazó este certificado para el NIF B00000000 el 11 ene 2027.",
    ],
    [
      "ca-ES",
      refusedFor("4112"),
      "L’AEAT va rebutjar aquest certificat per al NIF B00000000 el 11 de gen. 2027.",
    ],
  ])("says in %s that AEAT refused the certificate at Go live", async (locale, answer, line) => {
    setLocale(locale);
    const { card } = await mount(async () => answer);
    expect(text(card, "[data-test=certificate-status]")).toBe(line);
    expect(button(card)?.getAttribute("variant")).toBe("primary");
  });

  it.each([["4104"], [null]])(
    "says nothing when the refusal was not the certificate's (%s)",
    async (code) => {
      const { card } = await mount(async () => refusedFor(code));
      expect(card.shadowRoot!.querySelector("[data-test=certificate-status]")).toBeNull();
      expect(button(card)?.getAttribute("variant")).toBe("secondary");
    },
  );
});

it("draws no Accepted by AEAT row on a live box, though its answer carries the time", async () => {
  const { card } = await mount(async () => view({ checkedAt: "2026-12-16T10:20:00.000Z" }));
  expect(Object.keys(rows(card)).at(-1)).toBe("Last accepted filing");
  expect(rows(card)).not.toHaveProperty("Accepted by AEAT");
});
