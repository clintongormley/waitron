import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { render } from "lit";
import { EMPTY_REQUIRED, applyTokens, NavigationGuard } from "@waitron/ui";
import { rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import { page as browserPage, userEvent } from "vitest/browser";
import {
  currentLocale,
  registerCodeMessages,
  setLocale,
  type DashboardPermissionContinuation,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { FiscalFilingScreen } from "./fiscal-filing-screen.js";
import type { BoxToday, FilingCaseView, FilingOverviewAnswer } from "../filing-overview-types.js";
import { REMEDY_REFUSALS, type RemedyRefusal } from "../remedy-refusals.js";
import { REFUSAL_WORDS } from "./put-right-words.js";
import { t } from "./strings.js";
import { formatMoney, formatRecentMinute } from "@waitron/shared";
import { calendarDay as calendar } from "./dates.js";
import {
  FLAGGED_WARNING,
  IDENTITY_CHANGE,
  NOT_ISSUED_HERE,
  OURS,
  PREVIOUS,
  REPLY_MISMATCH,
  THEIRS,
  NAMES_DESCRIPTION,
  TOTALS_WARNING,
  conflictCase,
  deviceToday,
  overview,
  refusedCase,
} from "../../test/fiscal-filing-browser-fixture.js";

const hosts: HTMLElement[] = [];
let locale = "";
const initialUrl = location.href;
const minute = (iso: string) => formatRecentMinute(iso, currentLocale());

beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
  history.replaceState(null, "", initialUrl);
  setLocale(locale);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function mount(
  request: ReturnType<typeof vi.fn>,
  permissionContinuation?: DashboardPermissionContinuation,
): Promise<{ screen: FiscalFilingScreen; request: ReturnType<typeof vi.fn> }> {
  const entry = VERIFACTU_DASHBOARD.moreScreens!.find((s) => s.screen.id === "fiscal-filing")!;
  const handle = entry.create({
    request: request as unknown as DashboardRequest,
    permissionContinuation,
  });
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(handle.render(), host);
  const screen = host.querySelector("vf-fiscal-filing-screen") as FiscalFilingScreen;
  await vi.waitFor(() =>
    expect(
      screen.shadowRoot?.querySelector("[data-state]:not([data-state=loading])"),
    ).not.toBeNull(),
  );
  await screen.updateComplete;
  return { screen, request };
}

function text(screen: FiscalFilingScreen, selector: string): string {
  const el = screen.shadowRoot!.querySelector(selector);
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function counts(screen: FiscalFilingScreen): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dd of screen.shadowRoot!.querySelectorAll("[data-test=progress] dd[data-count]")) {
    out[dd.getAttribute("data-count")!] = (dd.textContent ?? "").trim();
  }
  return out;
}

function flat(el: Element | null): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The element's text with its Technical details fold taken out. */
function unfolded(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelector("wt-disclosure[data-test=technical]")!.remove();
  return flat(copy);
}

async function openDetails(screen: FiscalFilingScreen): Promise<HTMLElement> {
  const table = screen.shadowRoot!.querySelector("wt-data-table[data-test=case-table]")!;
  await vi.waitFor(() => expect(table.shadowRoot?.querySelector("tbody tr")).not.toBeNull());
  table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="rec-1"] .row-activate')!.click();
  const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
  await vi.waitFor(() => expect(details).toHaveProperty("open", true));
  return details as HTMLElement;
}

function button(screen: FiscalFilingScreen, name: string): HTMLElement {
  return screen.shadowRoot!.querySelector(`wt-button[data-test=${name}]`) as HTMLElement;
}

function expectInlineRetry(screen: FiscalFilingScreen): void {
  applyTokens(screen.parentElement!);
  const panel = screen.shadowRoot!.querySelector("[data-first-read-failed]")!;
  const actions = screen.shadowRoot!.querySelector(".actions")!;
  expect(actions.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBe(12);
}

describe("vf-fiscal-filing-screen", () => {
  it("renders the Basque preview in the dashboard", async () => {
    setLocale("eu-ES");
    const { screen } = await mount(vi.fn(async () => overview()));
    expect(text(screen, "h1")).toBe("AEATri bidaltzea");
    expect(text(screen, "[data-test=read-at]")).toContain("Azken irakurketa");
  });

  it("shows loading shapes only while the first filing overview is pending", async () => {
    let answer!: (value: FilingOverviewAnswer) => void;
    const mounted = mount(vi.fn(() => new Promise((resolve) => (answer = resolve))));
    const screen = hosts.at(-1)!.querySelector("vf-fiscal-filing-screen")!;
    try {
      await expect
        .poll(() => screen.shadowRoot!.querySelector(".read-list-shapes"), { timeout: 700 })
        .not.toBeNull();
      applyTokens(screen.parentElement!);
      const shapes = screen.shadowRoot!.querySelector(".read-list-shapes")!;
      const actions = screen.shadowRoot!.querySelector(".actions")!;
      expect(shapes.getBoundingClientRect().top - actions.getBoundingClientRect().bottom).toBe(16);
    } finally {
      answer(overview());
      await mounted;
    }
    expect(screen.shadowRoot!.querySelector(".read-list-shapes")).toBeNull();
  });

  it("shows every part's figures and when it was read, and the first read is passive", async () => {
    vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
    const answer = overview();
    const { screen, request } = await mount(vi.fn(async () => answer));
    expect(screen.shadowRoot!.querySelector("h1 + p")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/management-api/fiscal-filing", "GET", undefined, {
      passive: true,
    });
    expect(text(screen, "[data-test=read-at]")).toBe("Last read: Today 04:30");
    expect(counts(screen)).toEqual({
      pendiente: "4",
      enviando: "1",
      aceptado: "120",
      aceptado_con_errores: "2",
      rechazado: "5",
      retenido: "6",
    });
    const progress = text(screen, "[data-test=progress]");
    for (const label of [
      "Waiting",
      "Sending",
      "Accepted",
      "Accepted with errors",
      "Refused",
      "Set aside",
    ])
      expect(progress).toContain(label);
    expect(progress).not.toContain("Held");
    expect(text(screen, "[data-test=oldest-waiting]")).toContain(
      minute("2026-11-10T08:00:00.000Z"),
    );
    expect(text(screen, "[data-test=last-accepted]")).toContain(minute("2026-11-10T09:00:00.000Z"));
    expect(screen.shadowRoot!.querySelector("[data-test=filing-off]")).toBeNull();
    applyTokens(screen.parentElement!);
    const title = screen.shadowRoot!.querySelector("h1");
    expect(title).not.toBeNull();
    const size = (token: string) => {
      const probe = document.createElement("span");
      probe.style.fontSize = `var(${token})`;
      screen.shadowRoot!.append(probe);
      const value = getComputedStyle(probe).fontSize;
      probe.remove();
      return value;
    };
    expect(getComputedStyle(title!).fontSize).toBe(size("--wt-font-size-xl"));
  });

  it("says when nothing is sent", async () => {
    const { screen } = await mount(
      vi.fn(async () =>
        overview({
          progress: {
            ...overview().progress,
            oldestWaitingGeneratedAt: null,
            lastConfirmedAt: null,
          },
          awaitingCertificate: true,
        }),
      ),
    );
    expect(text(screen, "[data-test=oldest-waiting]")).toContain("None");
    expect(text(screen, "[data-test=last-accepted]")).toContain("None");
    expect(text(screen, "[data-test=filing-off]")).toBe(
      "Nothing can be sent until the tax agency's certificate is installed.",
    );
  });

  it("labels practice on refresh and in warnings and case details", async () => {
    const data = structuredClone(overview({ filing: false, practice: true }));
    data.warnings.recordWarnings[0]!.record!.estado = "pendiente";
    data.cases[0]!.submission!.estado = "enviando";
    const request = vi.fn(async () => data).mockResolvedValueOnce(overview({ filing: false }));
    const { screen } = await mount(request);
    button(screen, "refresh").click();
    await vi.waitFor(() =>
      expect(text(screen, "[data-test=filing-off]")).toBe(
        "Practice sales are never sent to the tax agency. This report shows them as accepted.",
      ),
    );
    expect(text(screen, "[data-test=record-warnings]")).toContain("Practice: shown as accepted.");
    expect(text(screen, "[data-test=reply-mismatches]")).toContain(
      "T1/50 · 9 Nov 2026 · Practice: shown as accepted.",
    );
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=state] dd"))).toBe(
      "Practice: shown as accepted.",
    );
  });

  it("says when this box does not send records at all", async () => {
    const { screen } = await mount(vi.fn(async () => overview({ filing: false })));
    expect(text(screen, "[data-test=filing-off]")).toBe(
      "This box does not send invoice records to AEAT.",
    );
  });

  it("puts the identity conflict first with the recovery link, and draws none without one", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const notice = screen.shadowRoot!.querySelector("[data-test=conflict]")!;
    expect(notice).not.toBeNull();
    const parts = [...screen.shadowRoot!.querySelectorAll("[data-test]")].map((el) =>
      el.getAttribute("data-test"),
    );
    expect(parts.indexOf("conflict")).toBeLessThan(parts.indexOf("progress"));
    const link = notice.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(flat(notice.querySelector("p"))).toBe(
      "This box has stopped issuing invoices because of an identity conflict. Open conflict recovery",
    );
    const line = text(screen, "[data-test=conflict] li");
    expect(line).toContain("T1/41");
    expect(line).toContain("Correcto");
    expect(line).toContain(THEIRS);

    const none = await mount(vi.fn(async () => overview({ activeConflicts: [] })));
    expect(none.screen.shadowRoot!.querySelector("[data-test=conflict]")).toBeNull();
  });

  it("says in plain words what AEAT holds for a conflict, with its evidence folded away", async () => {
    const [lookup] = overview().activeConflicts;
    const conflictCaseView = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
    const answer = (): Promise<FilingOverviewAnswer> =>
      Promise.resolve(
        overview({
          activeConflicts: [
            {
              ...lookup!,
              evidence: { ...lookup!.evidence!, state: "Correcto" } as typeof lookup.evidence,
            },
            {
              ...lookup!,
              source: "record",
              registroId: "unlisted",
              invoiceNumber: "T1/42",
              evidence: conflictCaseView.conflicts[0]!,
            },
          ],
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    const items = [...screen.shadowRoot!.querySelectorAll("[data-test=conflict] li")];
    const said = items.map((item) => flat(item.querySelector("[data-test=said]")));
    expect(said).toEqual([
      "AEAT holds invoice T1/41 as accepted, and its details do not match this box's record.",
      "AEAT already holds a different record for invoice T1/42, so it refused this box's record.",
    ]);
    expect(flat(items[0]!.querySelector("[data-test=seen]"))).toBe(
      `Found ${minute(lookup!.observedAt)}`,
    );
    const fold = items[0]!.querySelector("wt-disclosure[data-test=technical]") as HTMLElement & {
      open: boolean;
    };
    expect(fold.open).toBe(false);
    expect(fold.getAttribute("heading")).toBe("Technical details");
    expect(flat(fold.querySelector("q[lang=es]"))).toBe("Correcto");
    for (const raw of [THEIRS, "BOX-01", "Correcto"]) {
      expect(unfolded(items[0]!)).not.toContain(raw);
      expect(flat(fold)).toContain(raw);
    }
    expect(items[1]!.querySelector("[data-test=said] a")).toBeNull();
    expect(flat(items[1]!.querySelector("wt-disclosure q[lang=es]"))).toBe(
      "Incorrecto 3000 Registro de facturación duplicado.",
    );

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(
      flat(spanish.screen.shadowRoot!.querySelector("[data-test=conflict] [data-test=said]")),
    ).toBe(
      "La AEAT tiene la factura T1/41 como aceptada, y sus datos no coinciden con el registro de este servidor.",
    );
    expect(
      flat(spanish.screen.shadowRoot!.querySelector("[data-test=conflict] [data-test=seen]")),
    ).toBe(`Detectado: ${minute(lookup!.observedAt)}`);
  });

  it("says when AEAT holds an invoice under this box's series that this box did not issue", async () => {
    const [record] = overview().activeConflicts;
    const answer = (): Promise<FilingOverviewAnswer> =>
      Promise.resolve(
        overview({
          activeConflicts: [
            { ...record!, source: "series", registroId: null, invoiceNumber: "T1/99" },
          ],
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    const line = text(screen, "[data-test=conflict] li");
    expect(line).toContain("AEAT holds invoice T1/99; this box did not issue it.");
    expect(line).not.toContain("Correcto");
    expect(screen.shadowRoot!.querySelector("[data-test=conflict] li a")).toBeNull();

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=conflict] li")).toContain(
      "La AEAT tiene la factura T1/99; este servidor no la emitió.",
    );
  });

  it("lists invoices AEAT holds that this box did not issue, and identity changes without a handover", async () => {
    const answer = (): Promise<FilingOverviewAnswer> =>
      Promise.resolve(
        overview({
          missingHistory: {
            notIssuedHere: [
              NOT_ISSUED_HERE,
              {
                ...NOT_ISSUED_HERE,
                seriesCode: "T9",
                fingerprint: null,
                system: null,
                invoice: { ...NOT_ISSUED_HERE.invoice, NumSerieFactura: "T9/3" },
              },
            ],
            identityChanges: [IDENTITY_CHANGE],
          },
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    const notIssued = [...screen.shadowRoot!.querySelectorAll("[data-test=not-issued-here] li")];
    expect(notIssued).toHaveLength(2);
    expect(unfolded(notIssued[0]!)).toBe(
      `AEAT holds invoice T0/12 (28 Oct 2026); this box did not issue it. Found ${minute("2026-11-04T10:15:00.000Z")}`,
    );
    const evidence = flat(notIssued[0]!.querySelector("wt-disclosure[data-test=technical]"));
    for (const shown of ["Correcto", THEIRS, "B87654321", "XX", "ELSEWHERE-7"])
      expect(evidence).toContain(shown);
    expect(unfolded(notIssued[1]!)).toContain("AEAT holds invoice T9/3 (28 Oct 2026)");
    const change = text(screen, "[data-test=identity-changes] li");
    expect(change).toBe(
      "The fiscal identity changed from BOX-01 to BOX-02 without a handover. The last invoice this box holds under BOX-01 is T1/40 (2 Nov 2026). Invoices under BOX-01 that this box does not hold may exist. " +
        `Changed ${minute("2026-11-03T08:00:00.000Z")}`,
    );
    expect(
      screen.shadowRoot!.querySelector("[data-test=missing-history] [data-test=empty]"),
    ).toBeNull();

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(
      unfolded(spanish.screen.shadowRoot!.querySelector("[data-test=not-issued-here] li")!),
    ).toContain("La AEAT tiene la factura T0/12 (28 oct 2026); este servidor no la emitió.");
    expect(text(spanish.screen, "[data-test=identity-changes] li")).toContain(
      "La identidad fiscal cambió de BOX-01 a BOX-02 sin un traspaso. La última factura que este servidor tiene bajo BOX-01 es la T1/40 (2 nov 2026). Puede haber facturas bajo BOX-01 que este servidor no tiene.",
    );
  });

  it("says the box holds no invoice under the earlier identity when it holds none", async () => {
    const answer = (): Promise<FilingOverviewAnswer> =>
      Promise.resolve(
        overview({
          missingHistory: {
            notIssuedHere: [],
            identityChanges: [{ ...IDENTITY_CHANGE, lastHeldInvoice: null }],
          },
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    expect(text(screen, "[data-test=identity-changes] li")).toBe(
      "The fiscal identity changed from BOX-01 to BOX-02 without a handover. This box holds no invoice under BOX-01. Invoices under BOX-01 that this box does not hold may exist. " +
        `Changed ${minute("2026-11-03T08:00:00.000Z")}`,
    );

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=identity-changes] li")).toContain(
      "La identidad fiscal cambió de BOX-01 a BOX-02 sin un traspaso. Este servidor no tiene ninguna factura bajo BOX-01. Puede haber facturas bajo BOX-01 que este servidor no tiene.",
    );
  });

  it("says so when neither possibly-missing-history list has anything", async () => {
    const answer = (): Promise<FilingOverviewAnswer> =>
      Promise.resolve(overview({ missingHistory: { notIssuedHere: [], identityChanges: [] } }));
    const { screen } = await mount(vi.fn(answer));
    expect(screen.shadowRoot!.querySelectorAll("[data-test=missing-history] li")).toHaveLength(0);
    expect(
      screen.shadowRoot!.querySelectorAll(
        "[data-test=missing-history] wt-card .empty-read-message",
      ),
    ).toHaveLength(2);
    expect(text(screen, "[data-test=not-issued-here]")).toBe(
      "Invoices AEAT holds that this box did not issue None found.",
    );
    expect(text(screen, "[data-test=identity-changes]")).toBe(
      "Identity changes without a handover None found.",
    );

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=identity-changes]")).toBe(
      "Cambios de identidad sin traspaso No se ha encontrado ninguno.",
    );
  });

  it("lists a reply that did not match what was sent, with what happens now and AEAT's lines folded away", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const section = screen.shadowRoot!.querySelector("section[data-test=warnings]")!;
    const heading = section.querySelector("h2")!;
    expect(section.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(flat(heading)).toBe("Warnings");
    const item = section.querySelector("[data-test=reply-mismatches] > ul > li")!;
    expect(flat(section.querySelector("[data-test=reply-mismatches] h3"))).toBe(
      "AEAT answers that did not match what was sent",
    );
    expect(unfolded(item)).toBe(
      "AEAT's answer to 2 records sent together had a different number of lines (1), so Waitron applied none of them. " +
        `Seen ${minute(REPLY_MISMATCH.detectedAt)} ` +
        "What happens now When this answer arrived, Waitron put each record back to be sent again. Each record's state now is under Technical details.",
    );
    const fold = item.querySelector("wt-disclosure[data-test=technical]")!;
    expect(fold.getAttribute("heading")).toBe("Technical details");
    const evidence = flat(fold);
    for (const shown of [
      "A-YZ3K7QW2",
      "T1/50 · 9 Nov 2026 · Waiting to be sent to AEAT.",
      "T1/51 · 9 Nov 2026 · Being sent to AEAT now.",
      "T1/50 · 9 Nov 2026 · Alta Incorrecto 1100",
      "These are the lines AEAT gave the first time while this warning is open; a later answer may differ.",
    ])
      expect(evidence).toContain(shown);
    expect([...fold.querySelectorAll("q[lang=es]")].map(flat)).toEqual([
      "Alta Incorrecto 1100",
      "Valor o tipo incorrecto del campo.",
    ]);

    setLocale("es");
    const spanish = await mount(vi.fn(async () => overview()));
    expect(flat(spanish.screen.shadowRoot!.querySelector("[data-test=warnings] h2"))).toBe(
      "Advertencias",
    );
    expect(text(spanish.screen, "[data-test=reply-mismatches] h3")).toBe(
      "Respuestas de la AEAT que no cuadran con lo enviado",
    );
    expect(
      unfolded(spanish.screen.shadowRoot!.querySelector("[data-test=reply-mismatches] > ul > li")!),
    ).toContain(
      "La respuesta de la AEAT a 2 registros enviados juntos tenía otro número de líneas (1), así que Waitron no aplicó ninguna.",
    );
  });

  it("says what Waitron did when it saw a mismatched reply, not that it will send the records again", async () => {
    const settled = () =>
      Promise.resolve(
        overview({
          warnings: {
            replyMismatches: [
              {
                ...REPLY_MISMATCH,
                sent: [
                  { ...REPLY_MISMATCH.sent[0]!, estado: "aceptado" },
                  { ...REPLY_MISMATCH.sent[1]!, estado: "rechazado" },
                ],
              },
            ],
            recordWarnings: [],
            total: 1,
          },
        }),
      );
    const now = (screen: FiscalFilingScreen) =>
      flat(screen.shadowRoot!.querySelector("[data-test=reply-mismatches] > ul > li > dl"));
    const { screen } = await mount(vi.fn(settled));
    expect(now(screen)).not.toMatch(/\bsends\b|\bis tried\b|\bwill\b/);
    expect(now(screen)).toContain("put each record back to be sent again");

    setLocale("es");
    const spanish = await mount(vi.fn(settled));
    expect(now(spanish.screen)).not.toMatch(/vuelve a enviar|se vuelve a intentar/);
    expect(now(spanish.screen)).toContain("volvió a dejar cada registro pendiente de enviar");
  });

  it("says which record sent issues an invoice and which cancels one, when both share a number, date and state", async () => {
    const { screen } = await mount(
      vi.fn(async () =>
        overview({
          warnings: {
            replyMismatches: [
              {
                ...REPLY_MISMATCH,
                sent: [
                  { ...REPLY_MISMATCH.sent[0]!, tipoRegistro: "alta" },
                  { ...REPLY_MISMATCH.sent[0]!, tipoRegistro: "anulacion" },
                ],
              },
            ],
            recordWarnings: [],
            total: 1,
          },
        }),
      ),
    );
    const fold = screen.shadowRoot!.querySelector(
      "[data-test=reply-mismatches] wt-disclosure[data-test=technical]",
    )!;
    const sent = [...fold.querySelectorAll("dl > div:nth-of-type(2) li")].map(flat);
    expect(sent).toHaveLength(2);
    expect(sent[0]).not.toBe(sent[1]);
    expect(sent[1]).toContain("A cancellation of an earlier invoice.");
  });

  it("draws a warning whose stored details came back empty", async () => {
    const { screen } = await mount(
      vi.fn(async () =>
        overview({
          warnings: {
            replyMismatches: [{ ...REPLY_MISMATCH, csv: null, sent: [], lines: [] }],
            recordWarnings: [{ ...FLAGGED_WARNING, fields: [], codes: [], record: null }],
            total: 2,
          },
        }),
      ),
    );
    expect(
      screen.shadowRoot!.querySelectorAll(
        "[data-test=reply-mismatches] > ul > li, [data-test=record-warnings] > ul > li",
      ),
    ).toHaveLength(2);
    expect(text(screen, "[data-test=reply-mismatches] > ul > li > span")).toBe(
      "AEAT's answer to 0 records sent together had a different number of lines (0), so Waitron applied none of them.",
    );
  });

  it("names each invoice with a warning from Waitron's own check, with its fields and codes folded away", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    expect(text(screen, "[data-test=record-warnings] h3")).toBe(
      "Invoices with a warning from Waitron's own check",
    );
    const items = [...screen.shadowRoot!.querySelectorAll("[data-test=record-warnings] > ul > li")];
    expect(items.map(unfolded)).toEqual([
      "The totals of invoice T1/47 (8 Nov 2026) do not match its tax lines. AEAT accepted it.",
      "Invoice T1/44 (7 Nov 2026) has something AEAT accepts but may point out. AEAT accepted it.",
    ]);
    const totals = flat(items[0]!.querySelector("wt-disclosure[data-test=technical]"));
    expect(totals).toContain("CuotaTotal · CUOTA_TOTAL_MISMATCH");
    expect(totals).toContain("ImporteTotal · IMPORTE_TOTAL_MISMATCH");
    expect(flat(items[1]!.querySelector("wt-disclosure[data-test=technical]"))).toContain(
      "Desglose[0].ClaveRegimen · CLAVE_REGIMEN_REQUIRED",
    );

    setLocale("es");
    const spanish = await mount(vi.fn(async () => overview()));
    const spanishItems = [
      ...spanish.screen.shadowRoot!.querySelectorAll("[data-test=record-warnings] > ul > li"),
    ];
    expect(text(spanish.screen, "[data-test=record-warnings] h3")).toBe(
      "Facturas con una advertencia de la comprobación de Waitron",
    );
    expect(unfolded(spanishItems[0]!)).toContain(
      "Los totales de la factura T1/47 (8 nov 2026) no cuadran con sus líneas de impuestos.",
    );
    expect(unfolded(spanishItems[1]!)).toContain(
      "La factura T1/44 (7 nov 2026) tiene algo que la AEAT acepta pero puede señalar.",
    );
  });

  it("labels the record time when the warning names no invoice", async () => {
    vi.setSystemTime(new Date(TOTALS_WARNING.detectedAt));
    const answer = () =>
      Promise.resolve(
        overview({
          warnings: {
            replyMismatches: [],
            recordWarnings: [
              { ...TOTALS_WARNING, record: null },
              { ...FLAGGED_WARNING, record: null },
            ],
            total: 2,
          },
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    expect(screen.shadowRoot!.querySelector("[data-test=reply-mismatches]")).toBeNull();
    const items = [...screen.shadowRoot!.querySelectorAll("[data-test=record-warnings] > ul > li")];
    expect(items.map(unfolded)).toEqual([
      `An invoice has totals that do not match its tax lines. Recorded: ${minute(TOTALS_WARNING.detectedAt)}.`,
      `An invoice has something AEAT accepts but may point out. Recorded: ${minute(FLAGGED_WARNING.detectedAt)}.`,
    ]);

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=record-warnings] li")).toContain(
      `Registro: ${minute(TOTALS_WARNING.detectedAt)}.`,
    );
  });

  it("says there are no open warnings, and draws no list, when there are none", async () => {
    const answer = () =>
      Promise.resolve(
        overview({ warnings: { replyMismatches: [], recordWarnings: [], total: 0 } }),
      );
    const { screen } = await mount(vi.fn(answer));
    expect(text(screen, "[data-test=warnings]")).toBe("Warnings No open warnings.");
    const message = screen.shadowRoot!.querySelector("[data-test=warnings] [role=status]");
    expect(message?.parentElement?.localName).toBe("wt-card");
    expect(message?.textContent).toBe("No open warnings.");
    expect(getComputedStyle(message!).textAlign).toBe("center");
    expect(screen.shadowRoot!.querySelectorAll("[data-test=warnings] li")).toHaveLength(0);
    expect(screen.shadowRoot!.querySelector("[data-test=warnings] [data-test=bounded]")).toBeNull();

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=warnings]")).toBe(
      "Advertencias No hay advertencias abiertas.",
    );
  });

  it("says the warnings shown are the newest few when there are more", async () => {
    const answer = () =>
      Promise.resolve(
        overview({
          warnings: { replyMismatches: [REPLY_MISMATCH], recordWarnings: [], total: 201 },
        }),
      );
    const { screen } = await mount(vi.fn(answer));
    expect(text(screen, "[data-test=warnings] [data-test=bounded]")).toBe(
      "Showing the newest 1 of 201. Export them to see every one.",
    );
    const all = await mount(vi.fn(async () => overview()));
    expect(
      all.screen.shadowRoot!.querySelector("[data-test=warnings] [data-test=bounded]"),
    ).toBeNull();

    setLocale("es");
    const spanish = await mount(vi.fn(answer));
    expect(text(spanish.screen, "[data-test=warnings] [data-test=bounded]")).toBe(
      "Se muestran las 1 más recientes de 201. Expórtalas para verlas todas.",
    );
  });

  it("puts the warnings between the filing cases and the possibly missing history", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const order = [...screen.shadowRoot!.querySelectorAll("section[data-test]")].map((section) =>
      section.getAttribute("data-test"),
    );
    expect(order).toEqual(["progress", "cases", "warnings", "missing-history"]);
  });

  it("shows a connection failure above the actions until a later read succeeds", async () => {
    let refuse = true;
    const request = vi.fn(async () => {
      if (refuse) throw { code: "connection.failed" };
      return overview();
    });
    const { screen } = await mount(request);
    expect(text(screen, "[data-first-read-failed] [role=alert]")).toBe("Can't reach the box.");
    expectInlineRetry(screen);
    refuse = false;
    button(screen, "refresh").click();
    await vi.waitFor(() =>
      expect(screen.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull(),
    );
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith("/management-api/fiscal-filing", "GET", undefined, {
      passive: true,
    });
    expect(text(screen, "[data-test=read-at]")).toContain("Last read");
  });

  it("keeps the report and Export available and retries only the overview", async () => {
    const request = vi.fn(async () => overview());
    const { screen } = await mount(request);
    const root = screen.shadowRoot!;
    request
      .mockRejectedValueOnce({ code: "server.internal", status: 500 })
      .mockRejectedValueOnce({ code: "connection.failed" });
    button(screen, "refresh").click();
    await expect
      .poll(() => text(screen, "[data-first-read-failed] [role=alert]"))
      .toBe("The fiscal filing report could not be loaded.");
    expect(text(screen, "[data-test=read-at]")).toContain("Last read");
    expect(button(screen, "export")).toHaveProperty("disabled", false);
    expectInlineRetry(screen);
    const report = root.querySelector("[data-test=progress]")!;
    screen.parentElement!.style.width = "1280px";
    const readAt = root.querySelector("[data-test=read-at]")!.getBoundingClientRect();
    const refresh = button(screen, "refresh").getBoundingClientRect();
    expect(readAt.bottom).toBeGreaterThan(refresh.top);
    expect(readAt.top).toBeLessThan(refresh.bottom);
    expect(report).toBeTruthy();
    for (let part: Element | null = report; part; part = part.parentElement)
      expect(getComputedStyle(part).opacity).toBe("1");
    const retry = root.querySelector<HTMLElement>("[data-first-read-retry]")!;
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => text(screen, "[role=alert]")).toBe("Can't reach the box.");
    expect(root.activeElement).toBe(retry);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    expect(request).toHaveBeenCalledTimes(4);
    for (const call of request.mock.calls) expect(call).toEqual(request.mock.calls[0]);
  });

  it("lists each case, and opening a conflict case shows both fingerprints", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const table = screen.shadowRoot!.querySelector("wt-data-table[data-test=case-table]")!;
    await vi.waitFor(() => expect(table.shadowRoot?.querySelector("tbody tr")).not.toBeNull());
    const cells = table.shadowRoot!.querySelector("tbody tr")!;
    expect(
      [...table.shadowRoot!.querySelectorAll("thead th")].map((th) => th.getAttribute("part")),
    ).toEqual(["opened", "invoice", "reason", "code", "view"].map((key) => `column-${key}`));
    const row = (cells.textContent ?? "").replace(/\s+/g, " ");
    expect(row).toContain("T1/41 · 3 Nov 2026");
    expect(row).toContain("AEAT holds a different record");
    expect(row).toContain("3000");
    expect(screen.shadowRoot!.querySelector("[data-test=bounded]")).toBeNull();
    table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="rec-1"] .row-activate')!.click();
    await vi.waitFor(() =>
      expect(screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")).toHaveProperty(
        "open",
        true,
      ),
    );
    const details = text(screen, "wt-modal[data-test=case-details]");
    expect(details).toContain(OURS);
    expect(details).toContain(PREVIOUS);
    expect(details).toContain(THEIRS);
    expect(details).toContain("Registro de facturación duplicado.");
  });

  it("gives the case a native link and Back returns to the list", async () => {
    history.replaceState(null, "", "/fiscal-filing");
    const { screen } = await mount(vi.fn(async () => overview()));
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const link = table.shadowRoot!.querySelector<HTMLAnchorElement>("a.row-activate");
    expect(link?.getAttribute("href")).toBe("/fiscal-filing/case/rec-1");
    await userEvent.click(link!);
    expect(location.pathname).toBe("/fiscal-filing/case/rec-1");
    const details = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "wt-modal[data-test=case-details]",
    )!;
    await vi.waitFor(() => expect(details.open).toBe(true));
    history.back();
    await vi.waitFor(() => expect(details.open).toBe(false));
    expect(location.pathname).toBe("/fiscal-filing");
  });

  it("opens a case from the chevron at the row end with one keyboard link", async () => {
    history.replaceState(null, "", "/fiscal-filing");
    const { screen } = await mount(vi.fn(async () => overview()));
    applyTokens(screen);
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const row = table.shadowRoot!.querySelector('tr[data-row-key="rec-1"]')!;
    const chevron = row.querySelector("td:last-child wt-icon[name=chevron-right]");
    expect(chevron).not.toBeNull();
    const links = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href]"));
    expect(links.filter((link) => link.tabIndex >= 0).map((link) => link.ariaLabel)).toEqual([
      "View case: T1/41",
    ]);

    chevron!.scrollIntoView({ block: "center", inline: "nearest" });
    const { x, y, width, height } = chevron!.getBoundingClientRect();
    const hit = table.shadowRoot!.elementFromPoint(x + width / 2, y + height / 2);
    expect(hit?.getAttribute("href")).toBe("/fiscal-filing/case/rec-1");
    const target = hit!.getBoundingClientRect();
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await userEvent.click(hit!);
    expect(location.pathname).toBe("/fiscal-filing/case/rec-1");
    expect(screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")).toHaveProperty(
      "open",
      true,
    );
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe("/fiscal-filing"));
  });

  it("opens the exact case from the conflict notice and returns focus to its invoice number", async () => {
    history.replaceState(null, "", "/orders");
    const guard = new NavigationGuard(window, { isDirty: () => false, request: vi.fn() });
    onTestFinished(() => guard.dispose());
    await guard.write("/fiscal-filing");
    const pushed = vi.spyOn(history, "pushState");
    const cases = Array.from({ length: 50 }, (_, index) =>
      conflictCase(`earlier-${index}`, "2026-11-03T11:02:00.000Z"),
    );
    cases.push(conflictCase("later/case", "2026-11-02T11:02:00.000Z"));
    const [active] = overview().activeConflicts;
    const { screen } = await mount(
      vi.fn(async () =>
        overview({
          cases,
          totalCases: cases.length,
          activeConflicts: [{ ...active!, source: "record", registroId: "later/case" }],
        }),
      ),
    );
    const root = screen.shadowRoot!;
    const link = root.querySelector<HTMLAnchorElement>("[data-test=conflict] [data-test=said] a");
    const address = "/fiscal-filing/case/later%2Fcase";
    expect(link?.getAttribute("href")).toBe(address);
    expect(flat(link)).toBe("T1/41");
    const table = root.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('tr[data-row-key="later/case"]')).toBeNull();
    // Let the dialog open before the address handler finishes waiting for the table redraw.
    let finishRedraw!: (updated: boolean) => void;
    const redraw = new Promise<boolean>((resolve) => (finishRedraw = resolve));
    const delayedRedraw = vi.spyOn(table, "updateComplete", "get").mockReturnValue(redraw);
    onTestFinished(() => finishRedraw(true));

    const details = root.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "wt-modal[data-test=case-details]",
    )!;
    link!.click();
    await vi.waitFor(() => expect(details.open).toBe(true));
    expect(location.pathname).toBe(address);
    expect(pushed).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(details.opener).toBe(link));
    delayedRedraw.mockRestore();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('tr[data-row-key="later/case"]')).not.toBeNull();
    finishRedraw(true);
    await redraw;
    await screen.updateComplete;
    const closed = new Promise((resolve) =>
      details.addEventListener("wt-close", resolve, { once: true }),
    );
    details.querySelector<HTMLElement>("[data-test=close]")!.click();
    await closed;
    await vi.waitFor(() => expect(location.pathname).toBe("/fiscal-filing"));
    await vi.waitFor(() => expect(root.activeElement).toBe(link));

    link!.click();
    await vi.waitFor(() => expect(details.open).toBe(true));
    history.back();
    await vi.waitFor(() => expect(details.open).toBe(false));
    expect(location.pathname).toBe("/fiscal-filing");
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe("/orders"));
  });

  it("opens a pasted case on its page and Close replaces the pasted address", async () => {
    history.replaceState(null, "", "/fiscal-filing/case/later%2Fcase");
    const cases = Array.from({ length: 50 }, (_, index) =>
      conflictCase(`earlier-${index}`, "2026-11-03T11:02:00.000Z"),
    );
    cases.push(conflictCase("later/case", "2026-11-02T11:02:00.000Z"));
    const { screen } = await mount(vi.fn(async () => overview({ cases })));
    const details = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "wt-modal[data-test=case-details]",
    )!;
    expect(details.open).toBe(true);
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('tr[data-row-key="later/case"]')).not.toBeNull();
    details.querySelector<HTMLElement>("[data-test=close]")!.click();
    await vi.waitFor(() => expect(details.open).toBe(false));
    expect(location.pathname).toBe("/fiscal-filing");
  });

  it("keeps a pasted case address through a failed first read and opens it after retry", async () => {
    history.replaceState(null, "", "/fiscal-filing/case/rec-1");
    const request = vi.fn(async () => overview());
    request.mockRejectedValueOnce({ code: "connection.failed" });
    const { screen } = await mount(request);
    expect(location.pathname).toBe("/fiscal-filing/case/rec-1");
    const details = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "wt-modal[data-test=case-details]",
    )!;
    expect(details.open).toBe(false);
    button(screen, "refresh").click();
    await vi.waitFor(() => expect(details.open).toBe(true));
  });

  it("reads a newly requested case after the previous refresh failed", async () => {
    const address = "/fiscal-filing/case/rec-1";
    history.replaceState(null, "", address);
    history.pushState(null, "", "/fiscal-filing");
    const request = vi.fn(async () => overview());
    request.mockResolvedValueOnce(overview({ cases: [], totalCases: 0 }));
    request.mockRejectedValueOnce({ code: "connection.failed" });
    const { screen } = await mount(request);
    button(screen, "refresh").click();
    await vi.waitFor(() =>
      expect(text(screen, "[data-first-read-failed] [role=alert]")).not.toBe(""),
    );
    const restored = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    history.back();
    await restored;
    expect(location.pathname).toBe(address);

    const details = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "wt-modal[data-test=case-details]",
    )!;
    await vi.waitFor(() => expect(details.open).toBe(true));
  });

  it.each([
    { count: 1, list: "single-page list" },
    { count: 51, list: "paged list" },
  ])("shows the unavailable case refusal on a $list", async ({ count }) => {
    history.replaceState(null, "", "/fiscal-filing/case/missing");
    const cases = Array.from({ length: count }, (_, index) =>
      conflictCase(`case-${index}`, "2026-11-03T11:02:00.000Z"),
    );
    const { screen } = await mount(vi.fn(async () => overview({ cases, totalCases: count })));
    await screen.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    await screen.updateComplete;
    expect(location.pathname).toBe("/fiscal-filing");
    const refusal = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner',
    );
    expect(refusal?.message).toBe("This filing case is no longer available.");
    expect(
      screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "wt-modal[data-test=case-details]",
      ),
    ).toHaveProperty("open", false);
  });

  it("opens a case once from a click on a later cell's blank space, and hands focus back to that row's button on close", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const table = screen.shadowRoot!.querySelector("wt-data-table[data-test=case-table]")!;
    await vi.waitFor(() => expect(table.shadowRoot?.querySelector("tbody tr")).not.toBeNull());
    // Stands in for a browser that does not focus a clicked button: the dialog then has nothing of its own to return to.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    const cell = table.shadowRoot!.querySelector('tbody tr[data-row-key="rec-1"] td:nth-child(3)')!;
    cell.scrollIntoView({ block: "center" });
    const { button: opener, click } = await rowBlankSpot(cell);
    expect(opener.getAttribute("aria-label")).toBe(`${t("fiscal_filing.view")}: T1/41`);
    const target = table as unknown as { rowClick: (...args: unknown[]) => void };
    const opens = vi.fn(target.rowClick);
    target.rowClick = opens;
    await click();
    expect(opens).toHaveBeenCalledOnce();
    const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
    await vi.waitFor(() => expect(details).toHaveProperty("open", true));
    expect(text(screen, "wt-modal[data-test=case-details]")).toContain(OURS);
    expect(table.shadowRoot!.activeElement).not.toBe(opener);

    const closed = new Promise((resolve) =>
      details.addEventListener("wt-close", resolve, { once: true }),
    );
    await (details as unknown as { requestClose(reason: string): Promise<boolean> }).requestClose(
      "cancel",
    );
    await closed;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await screen.updateComplete;
    expect(table.shadowRoot!.activeElement).toBe(opener);
  });

  it("explains a case in plain words and folds the raw evidence under Technical details", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const details = await openDetails(screen);
    const fold = details.querySelector("wt-disclosure[data-test=technical]") as HTMLElement & {
      open: boolean;
    };
    expect(fold.getAttribute("heading")).toBe("Technical details");
    expect(fold.open).toBe(false);
    const plain = (selector: string) => flat(details.querySelector(selector));
    expect(plain("[data-test=invoice] dd")).toBe("T1/41 · 3 Nov 2026");
    expect(plain("[data-test=kind] dd")).toBe(
      "A simplified invoice: a till receipt that names no customer.",
    );
    expect(plain("[data-test=state] dd")).toBe("AEAT refused it.");
    expect(plain("[data-test=total] dd")).toBe("€12.10, including €2.10 VAT");
    expect(plain("[data-test=now] dd")).toBe(
      "This record is refused and is not sent again. While the conflict is active, this box issues no invoices.",
    );
    const reply = details.querySelector("[data-test=reply-then] q")!;
    expect(reply.getAttribute("lang")).toBe("es");
    expect(flat(reply)).toBe("Registro de facturación duplicado.");

    const outside = unfolded(details);
    const inside = flat(fold);
    expect(outside).not.toContain("Issued by");
    for (const raw of [OURS, PREVIOUS, THEIRS, "BOX-01", "B12345678", "alta", "F2", "3000"]) {
      expect(outside).not.toContain(raw);
      expect(inside).toContain(raw);
    }

    setLocale("es");
    const spanish = await openDetails((await mount(vi.fn(async () => overview()))).screen);
    expect(spanish.querySelector("wt-disclosure")!.getAttribute("heading")).toBe(
      "Detalles técnicos",
    );
    expect(flat(spanish.querySelector("[data-test=kind] dd"))).toBe(
      "Una factura simplificada: un tique que no identifica al cliente.",
    );
    expect(flat(spanish.querySelector("[data-test=total] dd"))).toBe(
      "12,10 €, IVA de 2,10 € incluido",
    );
  });

  it.each([
    ["pendiente", "Waiting to be sent to AEAT."],
    ["enviando", "Being sent to AEAT now."],
    ["aceptado", "AEAT accepted it."],
    ["aceptado_con_errores", "AEAT accepted it and pointed out an error."],
    ["rechazado", "AEAT refused it."],
    ["retenido", "Set aside: not sent."],
  ] as const)("says where a %s record stands", async (estado, line) => {
    const base = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
    const found = { ...base, submission: { ...base.submission!, estado } };
    const details = await openDetails(
      (await mount(vi.fn(async () => overview({ cases: [found] })))).screen,
    );
    expect(flat(details.querySelector("[data-test=state] dd"))).toBe(line);
  });

  it("does not call a record refused when only the check against AEAT found its conflict", async () => {
    const base = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
    const found = {
      ...base,
      evidence: { codigo: null, mensaje: null, csv: null },
      submission: { estado: "pendiente", codigoError: null, mensajeError: null, enviadoEn: null },
      conflicts: [],
      lookups: [
        {
          recordedAt: "2026-11-04T03:00:00.000Z",
          invoice: {
            IDEmisorFactura: "B12345678",
            NumSerieFactura: "T1/41",
            FechaExpedicionFactura: "03-11-2026",
          },
          state: "Correcto",
          fingerprint: THEIRS,
          system: null,
        },
      ],
    };
    const stopped = await openDetails(
      (await mount(vi.fn(async () => overview({ cases: [found] })))).screen,
    );
    expect(flat(stopped.querySelector("[data-test=state] dd"))).toBe("Waiting to be sent to AEAT.");
    expect(flat(stopped.querySelector("[data-test=now] dd"))).toBe(
      "Found by looking the invoice up at AEAT. Looking it up does not change how this record is sent. While the conflict is active, this box issues no invoices.",
    );
    expect(unfolded(stopped)).not.toContain("refused");

    const refused = { ...found, cause: "fiscal.registro_rechazado" as const };
    const later = await openDetails(
      (await mount(vi.fn(async () => overview({ cases: [refused] })))).screen,
    );
    expect(flat(later.querySelector("[data-test=now] dd"))).toMatch(
      /^Later records are still sent\./,
    );

    setLocale("es");
    const spanish = await openDetails(
      (await mount(vi.fn(async () => overview({ cases: [found] })))).screen,
    );
    expect(flat(spanish.querySelector("[data-test=now] dd"))).toBe(
      "Se detectó al consultar la factura en la AEAT. La consulta no cambia cómo se envía este registro. Mientras el conflicto siga activo, este servidor no emite facturas.",
    );
  });

  it("says this box issues no invoices only when the case's conflict is one that stops it", async () => {
    const found = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
    const [active] = overview().activeConflicts;
    const otherConflicts: FilingOverviewAnswer["activeConflicts"][] = [
      [],
      [{ ...active!, installationName: "BOX-00" }],
      [{ ...active!, invoiceNumber: "T1/40" }],
      [{ ...active!, source: "series", registroId: null }],
    ];
    for (const others of otherConflicts) {
      const details = await openDetails(
        (await mount(vi.fn(async () => overview({ cases: [found], activeConflicts: others }))))
          .screen,
      );
      expect(flat(details.querySelector("[data-test=now] dd"))).toBe(
        "This record is refused and is not sent again.",
      );
    }
  });

  it.each([
    ["alta", "F1", "A full invoice that names the customer."],
    ["alta", "F3", "A full invoice that replaces earlier simplified invoices."],
    ["alta", "R5", "A corrective receipt: it corrects an earlier receipt."],
    ["alta", "R1", "A corrective invoice: it corrects an earlier full invoice."],
    ["alta", "R4", "A corrective invoice: it corrects an earlier full invoice."],
    ["anulacion", null, "A cancellation of an earlier invoice."],
    ["alta", "X9", "An invoice record."],
  ] as const)("names the record %s %s in plain words", async (tipoRegistro, tipoFactura, line) => {
    const base = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
    const amounts =
      tipoRegistro === "anulacion"
        ? { importeTotal: null, cuotaTotal: null, descripcionOperacion: null }
        : {};
    const found = { ...base, record: { ...base.record, tipoRegistro, tipoFactura, ...amounts } };
    const { screen } = await mount(vi.fn(async () => overview({ cases: [found] })));
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=kind] dd"))).toBe(line);
    expect(details.querySelector("[data-test=total]") === null).toBe(tipoRegistro === "anulacion");
  });

  it("says the list is the newest 200 when there are more", async () => {
    const cases = Array.from({ length: 200 }, (_, i) =>
      conflictCase(`rec-${i}`, "2026-11-03T11:02:00.000Z"),
    );
    const { screen } = await mount(vi.fn(async () => overview({ cases, totalCases: 201 })));
    expect(text(screen, "[data-test=bounded]")).toBe("The newest 200 of 201");
  });

  it("keeps a refused export above its buttons through a refresh", async () => {
    const permission = "You don't have permission to do that.";
    registerCodeMessages({ "authorization.not_permitted": { en: permission, es: permission } });
    const request = vi.fn().mockResolvedValue(overview());
    const { screen } = await mount(request);
    request.mockRejectedValueOnce(refusal("authorization.not_permitted"));
    const download = button(screen, "export");
    download.click();
    const line = () => download.closest(".actions")!.previousElementSibling;
    await vi.waitFor(() => expect(line()?.classList.contains("form-message")).toBe(true));
    const refreshed = overview({ readAt: "2026-11-10T10:30:00.000Z" });
    request.mockResolvedValueOnce(refreshed);
    button(screen, "refresh").click();
    await vi.waitFor(() =>
      expect(text(screen, "[data-test=read-at]")).toContain(minute(refreshed.readAt)),
    );
    expect(line()?.textContent?.trim()).toBe(permission);
  });

  it("exports every open case, read again, as one file of that answer", async () => {
    const all = overview({
      practice: true,
      filing: false,
      readAt: "2026-11-10T02:15:00.000Z",
      totalCases: 1,
    });
    const request = vi.fn(async (path: string) => (path.endsWith("?cases=all") ? all : overview()));
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:fiscal-filing";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const { screen } = await mount(request);
    const phone = vi.fn((event: Event) => event.preventDefault());
    document.addEventListener("wt-open-on-phone", phone, { once: true });
    button(screen, "export").click();
    expect(phone).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalledWith("/management-api/fiscal-filing?cases=all", "GET");
    button(screen, "export").click();
    await vi.waitFor(() => expect(names).toHaveLength(1));
    expect(request).toHaveBeenLastCalledWith("/management-api/fiscal-filing?cases=all", "GET");
    expect(names).toEqual(["fiscal-filing-2026-11-09.json"]);
    expect(blobs).toHaveLength(1);
    expect(JSON.parse(await blobs[0]!.text())).toEqual(all);
  });
});

const REMEDY = "/management-api/fiscal-records/remedy";

function continuation(permissions: string[]) {
  let handed: { key: string; value: unknown } | undefined;
  const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async ({ handOver }) => {
    handed = handOver;
    return "signed-in";
  });
  const takeHandOver = vi.fn((key: string) => {
    if (handed?.key !== key) return undefined;
    const { value } = handed;
    handed = undefined;
    return value;
  });
  const value: DashboardPermissionContinuation = {
    snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions }),
    subscribe: () => () => {},
    signIn,
    takeHandOver,
  };
  return { value, signIn, takeHandOver };
}

const refusal = (code: string) => Object.assign(new Error(code), { code });

/** Answers the page's reads with `found`, and the remedy with `remedy`. */
function server(found: FilingCaseView, remedy: () => Promise<unknown> = async () => ({})) {
  return vi.fn(async (path: string) =>
    path === REMEDY ? remedy() : overview({ cases: [found], totalCases: 1 }),
  );
}

function field(details: HTMLElement) {
  return details.querySelector("wt-textarea[name=operationDescription]") as HTMLElement & {
    value: string;
    updateComplete: Promise<unknown>;
  };
}

async function type(screen: FiscalFilingScreen, details: HTMLElement, value: string) {
  const area = field(details).shadowRoot!.querySelector("textarea")!;
  area.value = value;
  area.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await screen.updateComplete;
}

function action(details: HTMLElement): HTMLElement & { disabled: boolean } {
  return details.querySelector("[data-test=put-right]") as HTMLElement & { disabled: boolean };
}

const remedyCalls = (request: ReturnType<typeof vi.fn>) =>
  request.mock.calls.filter(([path]) => path === REMEDY);

describe("putting a case right", () => {
  it("corrects the description beside AEAT's message, and sends it once it changed", async () => {
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-heading]"))).toBe(
      "Correct the description",
    );
    expect(field(details).value).toBe("Venta en establecimiento");
    expect(flat(details.querySelector("[data-test=aeat-message]"))).toContain(NAMES_DESCRIPTION);
    expect(action(details).disabled).toBe(true);
    expect(flat(action(details))).toBe("Send the correction");

    await type(screen, details, "Servicio de restauración");
    expect(action(details).disabled).toBe(false);
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    const [, method, body] = remedyCalls(request)[0]!;
    expect(method).toBe("POST");
    expect(body).toEqual({
      kind: "record-correction",
      registroId: "rec-1",
      actionKey: expect.stringMatching(/.+/),
      reason: expect.stringContaining("1100"),
      facts: { description: "Servicio de restauración" },
    });
    expect(body).not.toHaveProperty("caseRegistroId");
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));
    await vi.waitFor(() => expect(request.mock.calls.length).toBe(3));
  });

  it("asks for a description, and Stop sends nothing", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => browserPage.viewport(innerWidth, innerHeight));
    await browserPage.viewport(390, 900);
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    applyTokens(screen.parentElement!);
    const details = await openDetails(screen);
    await document.fonts.ready;
    await type(screen, details, "");
    action(details).click();
    await screen.updateComplete;
    expect(field(details)).toHaveProperty("error", EMPTY_REQUIRED);
    const root = field(details).shadowRoot!;
    expect(root.querySelector("[data-error]")).toBeNull();
    expect(root.querySelector("textarea")!.getAttribute("aria-invalid")).toBe("true");
    await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("textarea")));
    await vi.waitFor(() => {
      expect(field(details).getBoundingClientRect().bottom).toBeLessThanOrEqual(
        details.querySelector("wt-form-actions")!.getBoundingClientRect().top,
      );
      const fieldBox = root.querySelector(".field")!;
      const style = getComputedStyle(fieldBox);
      const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      expect(ring).toBeGreaterThan(0);
      expect(fieldBox.getBoundingClientRect().bottom + ring).toBeLessThanOrEqual(
        details.shadowRoot!.querySelector("[part=body]")!.getBoundingClientRect().bottom,
      );
    });
    expect(
      (details.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("");
    (details.querySelector("[data-test=stop]") as HTMLElement).click();
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));
    expect(remedyCalls(request)).toHaveLength(0);
  });

  it("marks a description holding a character AEAT refuses, and sends nothing", async () => {
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "Servicio\u000Bde restauración");
    action(details).click();
    await screen.updateComplete;
    expect((field(details) as unknown as { error: string }).error).toBe(
      "Remove the invisible character AEAT does not accept; it may have come with pasted text.",
    );
    expect(
      (details.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("");
    expect(remedyCalls(request)).toHaveLength(0);
  });

  it("sends a refused correction again in one press, unchanged", async () => {
    const refused = refusedCase(1153, "Valor incorrecto", "R5");
    let finish!: (value: unknown) => void;
    const answer = new Promise((resolve) => (finish = resolve));
    const request = server({ ...refused, correction: true }, () => answer);
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-heading]"))).toBe("Fix");
    expect(details.querySelector("[data-test=aeat-message], wt-textarea, wt-input")).toBeNull();
    expect(action(details).disabled).toBe(false);
    expect(action(details).getAttribute("variant")).toBe("primary");
    action(details).click();
    action(details).click();
    await screen.updateComplete;
    expect(action(details)).toMatchObject({ loading: true, disabled: false });
    expect(flat(action(details))).toBe("Send again");
    finish({});
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));
    expect(remedyCalls(request)).toHaveLength(1);
    expect(remedyCalls(request)[0]![2]).toEqual({
      kind: "record-correction",
      registroId: "rec-1",
      actionKey: expect.stringMatching(/.+/),
      reason: "AEAT refused the record with code 1153; Waitron sends it again unchanged.",
      facts: { description: "Venta en establecimiento" },
    });
  });

  it("says what will be sent, in English and Spanish", async () => {
    const request = server(refusedCase(1239, ""));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    const { numSerieFactura: number, fechaExpedicionFactura } = refusedCase(1239, "").record;
    expect(flat(details.querySelector("[data-test=resend]"))).toBe(
      `Waitron will send ${number} of ${calendar(fechaExpedicionFactura)} to AEAT again, with the same number, date and amounts.`,
    );
    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(flat(spanish.querySelector("[data-test=resend]"))).toBe(
      `Waitron volverá a enviar ${number} del ${calendar(fechaExpedicionFactura)} a la AEAT, con el mismo número, la misma fecha y los mismos importes.`,
    );
    expect(flat(action(spanish))).toBe("Enviar de nuevo");
  });

  it.each([["a duplicate", 3000, "Registro de facturación duplicado.", "F2"]])(
    "cannot put right a refusal for %s",
    async (_name, code, message, tipoFactura) => {
      const { screen } = await mount(
        server(refusedCase(code, message, tipoFactura)),
        continuation(["fiscal.remedy"]).value,
      );
      const details = await openDetails(screen);
      expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
        "Waitron cannot put this one right yet. The case stays open.",
      );
      expect(details.querySelector("wt-textarea")).toBeNull();
      expect(action(details)).toBeNull();
    },
  );

  it("says a full invoice needs a corrective Waitron cannot issue yet while full-invoice replacement is off", async () => {
    const { screen } = await mount(server(refusedCase(1112, "Fecha superior a la actual", "F1")));
    screen.fullInvoiceReplacement = false;
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      "Waitron cannot put this one right yet: a full invoice needs a corrective invoice Waitron cannot issue yet.",
    );
  });

  it("offers nothing for a refused invoice cancelled in Waitron that AEAT never held, in English and Spanish", async () => {
    const request = server({ ...refusedCase(1100, NAMES_DESCRIPTION), cancelledNeverHeld: true });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      "This invoice was cancelled in Waitron, and AEAT never held it, so there is nothing to send or correct. The case stays open.",
    );
    expect(details.querySelector("wt-textarea")).toBeNull();
    expect(action(details)).toBeNull();

    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(flat(spanish.querySelector("[data-test=put-right-none]"))).toBe(
      "Esta factura se anuló en Waitron y la AEAT nunca la tuvo, así que no hay nada que enviar ni corregir. El caso sigue abierto.",
    );
  });

  it("offers no replacement for a credit of a receipt made a full invoice refused for a future date, naming the receipt and the full invoice, in English and Spanish", async () => {
    const request = server({
      ...refusedCase(1112, "Fecha superior a la actual"),
      receiptCredit: true,
      creditOf: { receipt: "FS/123", invoice: "FF/12" },
    });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      "This is the credit that cancelled receipt FS/123 when it was made full invoice FF/12. Waitron has no confirmation that the tax agency holds both documents.",
    );
    expect(action(details)).toBeNull();

    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(flat(spanish.querySelector("[data-test=put-right-none]"))).toBe(
      "Este es el abono que anuló el tique FS/123 al pasarlo a la factura completa FF/12. Waitron no tiene confirmación de que la Agencia Tributaria tenga ambos documentos.",
    );
  });

  it("names no receipt or invoice for a credit whose full invoice is unknown, in English and Spanish", async () => {
    const request = server({
      ...refusedCase(1112, "Fecha superior a la actual"),
      receiptCredit: true,
      creditOf: null,
    });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      "This is the credit that cancelled a receipt when it was made a full invoice. Waitron has no confirmation that the tax agency holds both documents.",
    );

    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(flat(spanish.querySelector("[data-test=put-right-none]"))).toBe(
      "Este es el abono que anuló un tique al pasarlo a factura completa. Waitron no tiene confirmación de que la Agencia Tributaria tenga ambos documentos.",
    );
  });

  it("names the receipt a refused full invoice was made from, where Waitron cannot put it right, in English and Spanish", async () => {
    const refused = refusedCase(1112, "Fecha superior a la actual");
    const request = server({
      ...refused,
      record: { ...refused.record, tipoFactura: "F1", numSerieFactura: "FF/12" },
      madeFromReceipt: "FS/123",
      everyFilingRefused: false,
    });
    const words = () =>
      t("fiscal_filing.put_right.none.reissued", { invoice: "FF/12", receipt: "FS/123" });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(words()).toBe(
      "The tax agency refused full invoice FF/12, made from receipt FS/123. Waitron cannot put it right.",
    );
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(words());
    expect(action(details)).toBeNull();

    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(words()).not.toBe(
      "The tax agency refused full invoice FF/12, made from receipt FS/123. Waitron cannot put it right.",
    );
    expect(flat(spanish.querySelector("[data-test=put-right-none]"))).toBe(words());
  });

  it("keeps the usual words for a refused full invoice made from no receipt", async () => {
    const refused = refusedCase(1112, "Fecha superior a la actual", "F1");
    const request = server({ ...refused, everyFilingRefused: false });
    const details = await openDetails((await mount(request)).screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      t("fiscal_filing.put_right.none.not-yet"),
    );
  });

  it("says a cancellation set aside for an invoice AEAT never held needs nothing sent, in English and Spanish", async () => {
    const base = refusedCase(1100, NAMES_DESCRIPTION);
    const setAside: FilingCaseView = {
      ...base,
      cause: "fiscal.anulacion_retenida",
      evidence: { codigo: null, mensaje: null, csv: null },
      record: { ...base.record, tipoRegistro: "anulacion", tipoFactura: null },
      submission: { estado: "retenido", codigoError: null, mensajeError: null, enviadoEn: null },
      cancelledNeverHeld: true,
    };
    const request = server(setAside);
    const details = await openDetails((await mount(request)).screen);
    expect(flat(details.querySelector("[data-test=put-right-none]"))).toBe(
      "AEAT never held the invoice this cancels, so there is nothing to send or correct. The case stays open.",
    );
    expect(action(details)).toBeNull();
    expect(flat(details.querySelector("[data-test=now] dd"))).toBe(
      "This cancellation is not sent, because AEAT refused the invoice it cancels. While the conflict is active, this box issues no invoices.",
    );

    setLocale("es");
    const spanish = await openDetails((await mount(request)).screen);
    expect(flat(spanish.querySelector("[data-test=put-right-none]"))).toBe(
      "La AEAT nunca tuvo la factura que esta anula, así que no hay nada que enviar ni corregir. El caso sigue abierto.",
    );
  });

  it("offers an administrator's sign-in to someone without the permission", async () => {
    const { value, signIn } = continuation(["report.export"]);
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, value);
    const details = await openDetails(screen);
    expect(flat(action(details))).toBe("Sign in as an administrator to fix this");
    expect(action(details).disabled).toBe(false);
    action(details).click();
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    expect(signIn).toHaveBeenCalledWith({
      permission: "fiscal.remedy",
      title: "permission_sign_in.filing",
      signal: expect.any(AbortSignal),
      handOver: {
        key: "fiscal-filing.case",
        value: {
          registroId: "rec-1",
          kind: "record-correction",
          text: "Venta en establecimiento",
          openedFromList: false,
        },
        draft: expect.any(Object),
      },
    });
    expect(remedyCalls(request)).toHaveLength(0);
  });

  it("hands the typed text over to the sign-in, and takes it back while this page stays", async () => {
    const { value, signIn, takeHandOver } = continuation(["report.export"]);
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, value);
    const details = await openDetails(screen);
    await type(screen, details, "Servicio de restauración");
    action(details).click();
    await vi.waitFor(() => expect(takeHandOver).toHaveBeenCalledTimes(2));
    expect(takeHandOver).toHaveBeenLastCalledWith("fiscal-filing.case");
    expect(signIn.mock.calls[0]![0].handOver).toEqual({
      key: "fiscal-filing.case",
      value: {
        registroId: "rec-1",
        kind: "record-correction",
        text: "Servicio de restauración",
        openedFromList: false,
      },
      draft: expect.any(Object),
    });

    const later = await mount(request, value);
    expect(
      later.screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]"),
    ).toHaveProperty("open", false);
  });

  it("a page put back on the screen after its first read never takes a hand-over", async () => {
    const { value, signIn, takeHandOver } = continuation(["report.export"]);
    let finish!: (outcome: "signed-in") => void;
    const handOver = signIn.getMockImplementation()!;
    signIn.mockImplementationOnce(async (input) => {
      await handOver(input);
      return new Promise((resolve) => (finish = resolve));
    });
    const { screen } = await mount(server(refusedCase(1100, NAMES_DESCRIPTION)), value);
    const details = await openDetails(screen);
    await type(screen, details, "Servicio de restauración");
    action(details).click();
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    const host = screen.parentElement!;
    screen.remove();
    host.append(screen);
    expect(takeHandOver).toHaveBeenCalledOnce();

    finish("signed-in");
    await vi.waitFor(() => expect(takeHandOver).toHaveBeenCalledTimes(2));
    expect(takeHandOver).toHaveLastReturnedWith(
      expect.objectContaining({ registroId: "rec-1", text: "Servicio de restauración" }),
    );
  });

  it.each([
    ["reopens a carried case with its text", "rec-1", "record-correction", true],
    ["opens nothing for a carried case no longer listed", "rec-gone", "record-correction", false],
    [
      "opens nothing for a carried case put right another way",
      "rec-1",
      "replacement-invoice",
      false,
    ],
  ])("%s", async (_, registroId, kind, reopens) => {
    const { value, takeHandOver } = continuation(["fiscal.remedy"]);
    takeHandOver.mockImplementationOnce((key) =>
      key === "fiscal-filing.case"
        ? { registroId, page: 0, kind, text: "Servicio de restauración" }
        : undefined,
    );
    const { screen } = await mount(server(refusedCase(1100, NAMES_DESCRIPTION)), value);
    await screen.updateComplete;
    expect(takeHandOver).toHaveBeenCalledWith("fiscal-filing.case");
    const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
    expect(details).toHaveProperty("open", reopens);
    if (!reopens) return;
    expect(field(details as HTMLElement).value).toBe("Servicio de restauración");
    expect(action(details as HTMLElement).disabled).toBe(false);
  });

  it("reopens a carried case when the page is moved before its first read answers", async () => {
    const { value, takeHandOver } = continuation(["fiscal.remedy"]);
    takeHandOver.mockImplementationOnce(() => ({
      registroId: "rec-1",
      page: 0,
      kind: "record-correction",
      text: "Servicio de restauración",
    }));
    const answer = server(refusedCase(1100, NAMES_DESCRIPTION));
    let release!: () => void;
    const firstRead = new Promise<void>((resolve) => (release = resolve));
    const request = vi.fn(async (path: string) => {
      if (request.mock.calls.length === 1) await firstRead;
      return answer(path);
    });
    const mounting = mount(request, value);
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    const screen = document.querySelector<FiscalFilingScreen>("vf-fiscal-filing-screen")!;
    const host = screen.parentElement!;
    screen.remove();
    host.append(screen);
    release();
    await mounting;
    const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
    await vi.waitFor(() => expect(details).toHaveProperty("open", true));
    expect(field(details as HTMLElement).value).toBe("Servicio de restauración");
  });

  it("hands focus back to the reopened case's row button on close", async () => {
    const { value, takeHandOver } = continuation(["fiscal.remedy"]);
    takeHandOver.mockImplementationOnce(() => ({
      registroId: "rec-1",
      page: 0,
      kind: "record-correction",
      text: "Servicio de restauración",
    }));
    const { screen } = await mount(server(refusedCase(1100, NAMES_DESCRIPTION)), value);
    const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
    await vi.waitFor(() => expect(details).toHaveProperty("open", true));
    const table = screen.shadowRoot!.querySelector("wt-data-table[data-test=case-table]")!;
    const row = table.shadowRoot!.querySelector<HTMLElement>(
      'tbody tr[data-row-key="rec-1"] .row-activate',
    )!;
    expect(row.getAttribute("aria-label")).toBe(`${t("fiscal_filing.view")}: T1/41`);

    await userEvent.click(details.querySelector("[data-test=stop]")!);
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await screen.updateComplete;
    expect(table.shadowRoot!.activeElement).toBe(row);
  });

  it("leaves the administrator's sign-in running when the page is taken off the screen", async () => {
    const { value, signIn } = continuation(["report.export"]);
    signIn.mockImplementationOnce(() => new Promise(() => {}));
    const { screen } = await mount(server(refusedCase(1100, NAMES_DESCRIPTION)), value);
    action(await openDetails(screen)).click();
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce());

    screen.remove();

    expect(signIn.mock.calls[0]![0].signal.aborted).toBe(false);
  });

  it.each([
    ["venue.time_zone_not_ready", "missing", "The venue has no time zone set.", true],
    [
      "venue.time_zone_not_ready",
      "invalid",
      "The box cannot recognise the venue's saved time zone.",
      true,
    ],
    [
      "venue.time_zone_not_ready",
      "restart_required",
      "The box needs to restart to use the saved time zone.",
      false,
    ],
    [
      "venue.time_zone_not_ready",
      "unchecked",
      "The box has not checked the venue's time zone yet.",
      false,
    ],
    ["venue.time_zone_invalid", "missing", "The venue has no time zone set.", false],
    [
      "venue.time_zone_invalid",
      "invalid",
      "The box cannot recognise the venue's saved time zone.",
      false,
    ],
    [
      "venue.time_zone_target_invalid",
      "node",
      "This box is missing from the venue's list of boxes.",
      false,
    ],
  ] as const)(
    "explains %s (%s) and links only to an available repair",
    async (code, reason, message, repair) => {
      const request = server(refusedCase(1100, NAMES_DESCRIPTION), async () => {
        throw { code, params: { reason } };
      });
      const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
      applyTokens(screen);
      const details = await openDetails(screen);
      await type(screen, details, "Corrected description");
      action(details).click();
      await vi.waitFor(() => expect(bottomMessage(details)).toBe(message + " Nothing was sent."));
      const link = details.querySelector<HTMLAnchorElement>("wt-form-actions a");
      if (repair) {
        expect(link?.getAttribute("href")).toBe("/");
        expect(link?.target).toBe("_blank");
        expect(link!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        expect(link?.textContent?.trim()).toBe("Set time zone");
        const line = details.shadowRoot!.querySelector("[data-error]")!;
        const box = link!.getBoundingClientRect();
        expect(box.top - line.getBoundingClientRect().bottom).toBe(8);
        expect(action(details).getBoundingClientRect().top - box.bottom).toBe(12);
      } else expect(link).toBeNull();
    },
  );

  it("shows a refusal under the actions, keeps Send, and sends the same request again", async () => {
    const remedy = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(refusal("clock.unconfirmed"))
      .mockResolvedValueOnce({});
    const request = server(refusedCase(1100, NAMES_DESCRIPTION), remedy);
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "Servicio de restauración");
    action(details).click();
    const actions = details.querySelector("wt-form-actions") as HTMLElement & { error: string };
    await vi.waitFor(() =>
      expect(actions.error).toBe("The box is waiting for its time to be confirmed."),
    );
    expect(action(details).disabled).toBe(false);
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(2));
    expect(remedyCalls(request)[1]![2]).toEqual(remedyCalls(request)[0]![2]);
  });

  it.each([
    "filing_case.already_resolved",
    "fiscal.record_already_corrected",
    "filing_case.action_mismatch",
    "fiscal.remedy_invalid",
    "filing_case.not_found",
  ])(
    "reads the page again and closes the case when the case changed meanwhile: %s",
    async (code) => {
      const request = server(refusedCase(1100, NAMES_DESCRIPTION), async () => {
        throw refusal(code);
      });
      const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
      const details = await openDetails(screen);
      await type(screen, details, "Servicio de restauración");
      action(details).click();
      await vi.waitFor(() => expect(request.mock.calls.length).toBe(3));
      expect(request.mock.calls[2]![0]).toBe("/management-api/fiscal-filing");
      await vi.waitFor(() => expect(details).toHaveProperty("open", false));
      await screen.updateComplete;
      expect(text(screen, "[data-test=case-changed]")).toBe(
        "This case was already put right, it changed, or its invoice was cancelled in Waitron; nothing more was sent.",
      );
    },
  );

  it("reads the page again when a send succeeds after its case was closed", async () => {
    let answer!: (value: unknown) => void;
    const request = server(
      refusedCase(1100, NAMES_DESCRIPTION),
      () => new Promise((resolve) => (answer = resolve)),
    );
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "Servicio de restauración");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    const closed = new Promise((resolve) =>
      details.addEventListener("wt-close", resolve, { once: true }),
    );
    await (
      details as HTMLElement & { requestClose(reason: string): Promise<boolean> }
    ).requestClose("cancel");
    await closed;
    await screen.updateComplete;
    expect(request.mock.calls.length).toBe(2);
    answer({});
    await vi.waitFor(() => expect(request.mock.calls.length).toBe(3));
    expect(request.mock.calls[2]![0]).toBe("/management-api/fiscal-filing");
  });

  /** Closes the case dialog with the dialog's own cancel, and waits until it has closed. */
  async function closeDialog(screen: FiscalFilingScreen, details: HTMLElement) {
    const closed = new Promise((resolve) =>
      details.addEventListener("wt-close", resolve, { once: true }),
    );
    await (
      details as HTMLElement & { requestClose(reason: string): Promise<boolean> }
    ).requestClose("cancel");
    await closed;
    await screen.updateComplete;
  }

  it("keeps a reopened case's unsent description when an earlier opening's send succeeds", async () => {
    let finish!: (value: unknown) => void;
    const request = server(
      refusedCase(1100, NAMES_DESCRIPTION),
      () => new Promise((resolve) => (finish = resolve)),
    );
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "First description");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    await closeDialog(screen, details);
    const reopened = await openDetails(screen);
    await type(screen, reopened, "Second unsent description");
    finish({});
    await vi.waitFor(() => expect(request.mock.calls.length).toBe(3));
    await screen.updateComplete;
    expect(reopened).toHaveProperty("open", true);
    expect(field(reopened).value).toBe("Second unsent description");
  });

  it("keeps a reopened case's own send pending when an earlier opening's send is refused", async () => {
    let refuseFirst!: (error: Error) => void;
    let finishSecond!: (value: unknown) => void;
    let sends = 0;
    const request = server(refusedCase(1100, NAMES_DESCRIPTION), () =>
      ++sends === 1
        ? new Promise((_resolve, reject) => (refuseFirst = reject))
        : new Promise((resolve) => (finishSecond = resolve)),
    );
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "First description");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    await closeDialog(screen, details);
    const reopened = await openDetails(screen);
    await type(screen, reopened, "Second description");
    action(reopened).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(2));
    expect(action(reopened)).toHaveProperty("loading", true);
    refuseFirst(refusal("clock.unconfirmed"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await screen.updateComplete;
    expect(action(reopened)).toHaveProperty("loading", true);
    const actions = reopened.querySelector("wt-form-actions") as HTMLElement & { error: string };
    expect(actions.error).toBe("");
    finishSecond({});
    await vi.waitFor(() => expect(reopened).toHaveProperty("open", false));
  });

  it("keeps a reopened case open when an earlier opening's send finds the case changed", async () => {
    let refuseFirst!: (error: Error) => void;
    let finishSecond!: (value: unknown) => void;
    let sends = 0;
    const request = server(refusedCase(1100, NAMES_DESCRIPTION), () =>
      ++sends === 1
        ? new Promise((_resolve, reject) => (refuseFirst = reject))
        : new Promise((resolve) => (finishSecond = resolve)),
    );
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await type(screen, details, "First description");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    await closeDialog(screen, details);
    const reopened = await openDetails(screen);
    await type(screen, reopened, "Second description");
    action(reopened).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(2));
    expect(request.mock.calls.length).toBe(3);
    refuseFirst(refusal("filing_case.action_mismatch"));
    await vi.waitFor(() => expect(request.mock.calls.length).toBe(4));
    expect(request.mock.calls[3]![0]).toBe("/management-api/fiscal-filing");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await screen.updateComplete;
    expect(reopened).toHaveProperty("open", true);
    expect(field(reopened).value).toBe("Second description");
    expect(action(reopened)).toHaveProperty("loading", true);
    expect(screen.shadowRoot!.querySelector("[data-test=case-changed]")).toBeNull();
    finishSecond({});
    await vi.waitFor(() => expect(reopened).toHaveProperty("open", false));
    expect(screen.shadowRoot!.querySelector("[data-test=case-changed]")).toBeNull();
  });

  it("keeps the administrator sign-in available after a stopped sign-in", async () => {
    const auth = continuation(["report.export"]);
    auth.signIn.mockResolvedValue("stopped");
    const { screen } = await mount(server(refusedCase(1100, NAMES_DESCRIPTION)), auth.value);
    const details = await openDetails(screen);
    action(details).click();
    await vi.waitFor(() => expect(auth.signIn).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(action(details)).toHaveProperty("loading", false));
    expect(action(details).disabled).toBe(false);
    expect(flat(action(details))).toBe("Sign in as an administrator to fix this");
  });

  it("counts the description in characters, as the library does, not in UTF-16 units", async () => {
    const request = server(refusedCase(1100, NAMES_DESCRIPTION));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    const area = field(details).shadowRoot!.querySelector("textarea")!;
    expect(area.hasAttribute("maxlength")).toBe(false);
    await type(screen, details, "🍷".repeat(501));
    action(details).click();
    await screen.updateComplete;
    expect((field(details) as unknown as { error: string }).error).toBe(
      "Keep the description to 500 characters.",
    );
    expect(remedyCalls(request)).toHaveLength(0);

    const exactly = "🍷".repeat(500);
    expect(exactly.length).toBe(1000);
    await type(screen, details, exactly);
    expect((field(details) as unknown as { error: string }).error).toBe("");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    expect(remedyCalls(request)[0]![2]).toMatchObject({ facts: { description: exactly } });
  });

  it("says nothing was sent when a corrective's bases and VAT do not add up to its total", () => {
    const key = REFUSAL_WORDS["sale.correction_breakdown_invalid"];
    expect(key).toBeDefined();
    setLocale("en");
    expect(t(key)).toBe(
      "The corrective receipt's bases and VAT, rate by rate, do not add up to its total, so nothing was sent.",
    );
    setLocale("es");
    expect(t(key)).toBe(
      "Las bases y el IVA del ticket rectificativo, tipo por tipo, no suman su total, así que no se ha enviado nada.",
    );
  });

  it("words every refusal the remedy route can give, in English and in Spanish", () => {
    for (const code of Object.keys(REMEDY_REFUSALS) as RemedyRefusal[]) {
      expect(REFUSAL_WORDS[code], code).toBeDefined();
      setLocale("en");
      const english = t(REFUSAL_WORDS[code]);
      setLocale("es");
      const spanish = t(REFUSAL_WORDS[code]);
      expect(english, code).toMatch(/\.$/);
      expect(spanish, code).toMatch(/\.$/);
      expect(spanish, code).not.toBe(english);
    }
  });
});

const FUTURE = "Fecha superior a la actual";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Noon in UTC, far from midnight in this browser's zone. */
const PINNED = "2026-11-20T12:00:00.000Z";

/** This device's calendar day, `YYYY-MM-DD`, `offset` days from now. */
function deviceDay(offset = 0): string {
  const date = new Date(Date.now() + offset * DAY_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A simplified invoice AEAT refused for a future date, stamped `stamped`. */
function futureCase(stamped = "2026-11-03"): FilingCaseView {
  const found = refusedCase(1112, FUTURE);
  return { ...found, record: { ...found.record, fechaExpedicionFactura: stamped } };
}

/** As `server`, with the box's own day `today` (by default, a box whose day is this device's). */
function replacementServer(
  found: FilingCaseView,
  remedy: () => Promise<unknown> = async () => ({}),
  today: BoxToday | null = deviceToday(),
) {
  return vi.fn(async (path: string) =>
    path === REMEDY ? remedy() : overview({ cases: [found], totalCases: 1, today }),
  );
}

/** The bottom message when the box's day and the venue's day by this device's clock differ. */
const differs = (server: string, device: string) =>
  `The box's date, ${calendar(server)}, and the venue's date by this device's clock, ${calendar(device)}, differ.`;

/** The element focus is on, looking through shadow roots. */
function focused(): Element | null {
  let at: Element | null = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

function dateField(details: HTMLElement) {
  return details.querySelector("wt-input[name=operationDate]") as HTMLElement & {
    value: string;
    error: string;
    required: boolean;
  };
}

async function pick(screen: FiscalFilingScreen, details: HTMLElement, value: string) {
  const input = dateField(details).shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await screen.updateComplete;
}

const bottomMessage = (details: HTMLElement) =>
  (details.querySelector("wt-form-actions") as HTMLElement & { error: string }).error;

describe("replacing a simplified invoice AEAT refused for a future date", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(PINNED) }));
  afterEach(() => vi.useRealTimers());

  it("keeps the future-date explanation out of the filing list with or without cases", async () => {
    const { screen } = await mount(vi.fn(async () => overview()));
    const { screen: empty } = await mount(
      vi.fn(async () => overview({ cases: [], totalCases: 0 })),
    );
    for (const list of [screen, empty]) {
      const cases = text(list, "[data-test=cases]");
      expect(cases).toContain("Filing cases");
      expect(cases).not.toContain("Open a case to see");
      expect(cases).not.toContain("Waitron can put right");
    }
  });

  it("asks for the day the sale really happened, starting empty, with Send disabled", async () => {
    const { screen } = await mount(
      replacementServer(futureCase()),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-heading]"))).toBe("Fix");
    expect(dateField(details)).not.toBeNull();
    expect(dateField(details).getAttribute("type")).toBe("date");
    expect(dateField(details).required).toBe(true);
    expect(dateField(details).value).toBe("");
    expect(details.querySelector("wt-textarea")).toBeNull();
    expect(action(details).disabled).toBe(true);
    expect(flat(action(details))).toBe("Send the replacement");

    await pick(screen, details, "2026-11-02");
    expect(dateField(details).error).toBe("");
    expect(action(details).disabled).toBe(false);
  });

  it("marks a day after today once Send is chosen, moving focus to it, and sends nothing", async () => {
    const { screen, request } = await mount(
      replacementServer(futureCase(deviceDay(3))),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    await pick(screen, details, deviceDay(1));
    expect(dateField(details).error).toBe("");
    expect(bottomMessage(details)).toBe("");
    expect(action(details).disabled).toBe(false);

    await userEvent.click(action(details));
    await screen.updateComplete;
    expect(dateField(details).error).toBe("Choose a day no later than today.");
    expect(bottomMessage(details)).toBe("");
    expect(action(details).disabled).toBe(true);
    await vi.waitFor(() =>
      expect(focused()).toBe(dateField(details).shadowRoot!.querySelector("input")),
    );
    expect(remedyCalls(request)).toHaveLength(0);

    await pick(screen, details, "2026-11-02");
    expect(dateField(details).error).toBe("");
    expect(bottomMessage(details)).toBe("");
    expect(action(details).disabled).toBe(false);
  });

  it("marks a day after the refused invoice's date", async () => {
    const { screen } = await mount(
      replacementServer(futureCase("2026-11-03")),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-04");
    expect(dateField(details).error).toBe("");
    await userEvent.click(action(details));
    await screen.updateComplete;
    expect(dateField(details).error).toBe(
      `Choose a day no later than the invoice's date, ${calendar("2026-11-03")}.`,
    );
    expect(action(details).disabled).toBe(true);
  });

  it("names the invoice, its total and the replacement's date before Send, and no VAT period", async () => {
    const { screen } = await mount(
      replacementServer(futureCase("2026-11-03")),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    const confirmation = () => flat(details.querySelector("[data-test=replacement-confirmation]"));
    expect(confirmation()).toContain(
      `Waitron will issue a replacement corrective receipt for invoice T1/41 of ${calendar("2026-11-03")}, total ${formatMoney("12.10", "en")}, dated ${calendar(deviceDay())}.`,
    );
    expect(confirmation()).toContain("The refused invoice stays as it is.");
    expect(confirmation()).not.toContain("VAT belongs to");
    await pick(screen, details, "2026-10-31");
    expect(dateField(details).error).toBe("");
    expect(action(details).disabled).toBe(false);
    expect(confirmation()).toContain("The refused invoice stays as it is.");
    expect(confirmation()).not.toContain("VAT belongs to");
  });

  it("keeps Send disabled, saying so under the actions, when the box's date and this device's differ", async () => {
    const { screen, request } = await mount(
      replacementServer(futureCase("2026-11-03"), async () => ({}), deviceToday(-2)),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    expect(dateField(details).error).toBe("");
    expect(action(details).disabled).toBe(true);
    expect(details.querySelector("[data-test=day-differs]")).toBeNull();
    expect(bottomMessage(details)).toBe(differs(deviceDay(-2), deviceDay()));
    action(details).click();
    await screen.updateComplete;
    expect(remedyCalls(request)).toHaveLength(0);
  });

  it("says the dates differ when Send is chosen after this device's day moved on", async () => {
    const { screen, request } = await mount(
      replacementServer(futureCase("2026-11-03")),
      continuation(["fiscal.remedy"]).value,
    );
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    expect(action(details).disabled).toBe(false);
    const server = deviceDay();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + DAY_MS });
    try {
      await userEvent.click(action(details));
      await screen.updateComplete;
      expect(remedyCalls(request)).toHaveLength(0);
      expect(action(details).disabled).toBe(true);
      expect(bottomMessage(details)).toBe(differs(server, deviceDay()));
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the record and the day, never an amount, and Stop sends nothing", async () => {
    const request = replacementServer(futureCase("2026-11-03"));
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    expect(bottomMessage(details)).toBe("");
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    const [, method, body] = remedyCalls(request)[0]!;
    expect(method).toBe("POST");
    expect(body).toEqual({
      kind: "replacement-invoice",
      registroId: "rec-1",
      actionKey: expect.stringMatching(/.+/),
      reason: expect.stringContaining("1112"),
      operationDate: "2026-11-02",
    });
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));

    const again = await openDetails(screen);
    (again.querySelector("[data-test=stop]") as HTMLElement).click();
    await vi.waitFor(() => expect(again).toHaveProperty("open", false));
    expect(remedyCalls(request)).toHaveLength(1);
  });

  it("says after a sent replacement where to print it, in English and in Spanish", async () => {
    for (const [language, words] of [
      ["en", "Replacement issued. To print it, open it on a till in Bills."],
      ["es", "Rectificativo emitido. Para imprimirlo, ábrelo en una caja en Cuentas."],
    ] as const) {
      setLocale(language);
      const request = replacementServer(futureCase("2026-11-03"));
      const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
      const details = await openDetails(screen);
      expect(screen.shadowRoot!.querySelector("[data-test=replacement-issued]")).toBeNull();
      await pick(screen, details, "2026-11-02");
      action(details).click();
      await vi.waitFor(() => expect(details).toHaveProperty("open", false));
      await vi.waitFor(() => expect(text(screen, "[data-test=replacement-issued]")).toBe(words));
      await openDetails(screen);
      expect(screen.shadowRoot!.querySelector("[data-test=replacement-issued]")).toBeNull();
    }
  });

  it("marks the date field when the server refuses the day, keeping Send", async () => {
    const request = replacementServer(futureCase("2026-11-03"), async () => {
      throw refusal("fiscal.operation_date_invalid");
    });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() =>
      expect(dateField(details).error).toBe(t("fiscal_filing.refused.operation_date")),
    );
    expect(bottomMessage(details)).toBe("");
    expect(action(details).disabled).toBe(false);
  });

  it("clears the server's refusal of the day once the day is changed", async () => {
    const request = replacementServer(futureCase("2026-11-03"), async () => {
      throw refusal("fiscal.operation_date_invalid");
    });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() =>
      expect(dateField(details).error).toBe(t("fiscal_filing.refused.operation_date")),
    );
    await pick(screen, details, "2026-11-01");
    expect(dateField(details).error).toBe("");
    expect(dateField(details).hasAttribute("invalid")).toBe(false);
    expect(bottomMessage(details)).toBe("");
  });

  it.each([
    // 23:30 in UTC, 18:30 in New York (this browser's zone), already 1 March in Madrid.
    ["2026-02-28T23:30:00.000Z", 60, "2026-03-01", "2026-02-28"],
    ["2026-11-15T00:30:00.000Z", 60, "2026-11-15", "2026-11-14"],
    // 10:30 in UTC is already 00:30 on 1 March fourteen hours east, an offset no machine running
    // these tests has, so the device's own zone gives 28 February wherever it runs.
    ["2026-02-28T10:30:00.000Z", 840, "2026-03-01", "2026-02-28"],
  ])(
    "lets the device send when its clock gives the box's venue day, whatever its own zone, at %s",
    async (instant, offsetMinutes, boxDay, browserDay) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(instant) });
      try {
        const venue = { day: boxDay, offsetMinutes };
        const request = replacementServer(futureCase("2026-11-20"), async () => ({}), venue);
        const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
        const details = await openDetails(screen);
        await pick(screen, details, browserDay);
        expect(flat(details.querySelector("[data-test=replacement-confirmation]"))).toContain(
          `, dated ${calendar(boxDay)}.`,
        );
        expect(bottomMessage(details)).toBe("");
        expect(action(details).disabled).toBe(false);
        action(details).click();
        await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
        expect(remedyCalls(request)[0]![2]).toMatchObject({ operationDate: browserDay });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("stops a device in another zone when the box's clock is a day ahead of the venue's", async () => {
    // 22:30 in UTC is 23:30 on 28 February in Madrid, but the box's clock says 1 March there.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-28T22:30:00.000Z") });
    try {
      const ahead = { day: "2026-03-01", offsetMinutes: 60 };
      const request = replacementServer(futureCase("2026-11-20"), async () => ({}), ahead);
      const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
      const details = await openDetails(screen);
      await pick(screen, details, "2026-02-27");
      expect(bottomMessage(details)).toBe(differs("2026-03-01", "2026-02-28"));
      expect(action(details).getAttribute("variant")).toBe("secondary");
      expect(action(details).disabled).toBe(true);
      action(details).click();
      await screen.updateComplete;
      expect(remedyCalls(request)).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says in the bottom message that the box cannot date a replacement now, with Send quiet and disabled, when the page could not read the box's day", async () => {
    const request = replacementServer(futureCase("2026-11-03"), async () => ({}), null);
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    const undated = "The box cannot date a replacement now, so nothing can be sent.";
    expect(bottomMessage(details)).toBe(undated);
    expect(action(details).getAttribute("variant")).toBe("secondary");
    await pick(screen, details, "2026-11-02");
    expect(details.querySelector("[data-test=replacement-confirmation]")).toBeNull();
    expect(details.querySelector(".put-right")?.textContent).not.toContain("cannot date");
    expect(bottomMessage(details)).toBe(undated);
    expect(action(details).getAttribute("variant")).toBe("secondary");
    expect(action(details).disabled).toBe(true);
    action(details).click();
    await screen.updateComplete;
    expect(remedyCalls(request)).toHaveLength(0);
  });

  it.each([
    [
      "sale.replacement_not_first",
      "This invoice has already been replaced, so nothing was sent. The case stays open.",
    ],
    [
      "fiscal.correction_unsupported",
      "AEAT holds, or may still receive, another record of this invoice, so a replacement could count the sale twice. Nothing was sent, and nothing can be done here; the case stays open.",
    ],
    ["bill.reopened", "This invoice's bill is reopened, so nothing was sent. The case stays open."],
    [
      "series.no_corrective_for_node",
      "Waitron could not issue the corrective receipt. Nothing was sent. This is a fault in Waitron. The case stays open.",
    ],
    [
      "series.no_full_corrective_for_node",
      "Waitron could not issue the corrective invoice. Nothing was sent. This is a fault in Waitron. The case stays open.",
    ],
  ] as const)("says what %s means under the actions, keeping Send", async (code, words) => {
    const request = replacementServer(futureCase("2026-11-03"), async () => {
      throw refusal(code);
    });
    const { screen } = await mount(request, continuation(["fiscal.remedy"]).value);
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() => expect(bottomMessage(details)).toContain(words));
    expect(bottomMessage(details)).toBe(t(REFUSAL_WORDS[code]));
    expect(dateField(details).error).toBe("");
    expect(action(details).disabled).toBe(false);
  });
});

describe("replacing a full invoice AEAT refused for a future date", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(PINNED) }));
  afterEach(() => vi.useRealTimers());

  function fullInvoiceCase(): FilingCaseView {
    const found = futureCase("2026-11-03");
    return { ...found, record: { ...found.record, tipoFactura: "F1" } };
  }

  const mountFull = (request: ReturnType<typeof vi.fn>) =>
    mount(request, continuation(["fiscal.remedy"]).value);

  it("offers Fix with the full-invoice intro, and sends the record and the day, no customer and no amount", async () => {
    const request = replacementServer(fullInvoiceCase());
    const { screen } = await mountFull(request);
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-heading]"))).toBe("Fix");
    expect(flat(details.querySelector("[data-test=put-right-intro]"))).toBe(
      "AEAT refused this full invoice because its date was in the future. Give the day the sale really happened, and Waitron issues a replacement corrective invoice for it, naming the same customer.",
    );
    expect(flat(details.querySelector("[data-test=replacement-confirmation]"))).toContain(
      "Waitron will issue a replacement corrective invoice for invoice T1/41",
    );
    expect(
      [...details.querySelectorAll("wt-input, wt-textarea, wt-select")].map((el) =>
        el.getAttribute("name"),
      ),
    ).toEqual(["operationDate"]);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
    expect(remedyCalls(request)[0]![2]).toEqual({
      kind: "replacement-invoice",
      registroId: "rec-1",
      actionKey: expect.stringMatching(/.+/),
      reason: expect.stringContaining("1112"),
      operationDate: "2026-11-02",
    });
  });

  it("names an invoice on the send button for a full invoice and a ticket for a simplified one, in English and Spanish", async () => {
    const full = await openDetails((await mountFull(replacementServer(fullInvoiceCase()))).screen);
    expect(flat(action(full))).toBe("Send the replacement");
    const simplified = await openDetails(
      (await mountFull(replacementServer(futureCase("2026-11-03")))).screen,
    );
    expect(flat(action(simplified))).toBe("Send the replacement");

    setLocale("es");
    const fullEs = await openDetails(
      (await mountFull(replacementServer(fullInvoiceCase()))).screen,
    );
    expect(flat(action(fullEs))).toBe("Enviar la factura rectificativa");
    const simplifiedEs = await openDetails(
      (await mountFull(replacementServer(futureCase("2026-11-03")))).screen,
    );
    expect(flat(action(simplifiedEs))).toBe("Enviar el rectificativo");
  });

  it("names an invoice, in Spanish, when it cannot date the replacement and once it is issued", async () => {
    setLocale("es");
    const undated = await mountFull(replacementServer(fullInvoiceCase(), async () => ({}), null));
    expect(bottomMessage(await openDetails(undated.screen))).toBe(
      "El servidor no puede fechar una factura rectificativa ahora, así que no se puede enviar nada.",
    );

    const { screen } = await mountFull(
      replacementServer(fullInvoiceCase(), async () => ({ sent: null })),
    );
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() => expect(details).toHaveProperty("open", false));
    await vi.waitFor(() =>
      expect(text(screen, "[data-test=replacement-issued]")).toBe(
        "Factura rectificativa emitida, sin imprimir ni enviar por correo. Para imprimirla o enviarla por correo, ábrela en una caja en Cuentas.",
      ),
    );
  });

  it("says after a full invoice's replacement how the box sent it, in English and in Spanish", async () => {
    for (const [language, sent, words] of [
      ["en", "email", "Replacement issued. It is being emailed to the customer."],
      [
        "en",
        null,
        "Replacement issued, not printed or emailed. To print it or email it, open it on a till in Bills.",
      ],
      ["es", "email", "Factura rectificativa emitida. Se está enviando por correo al cliente."],
      ["en", "print", "Replacement issued and sent to the printer."],
      ["es", "print", "Factura rectificativa emitida y enviada a la impresora."],
    ] as const) {
      setLocale(language);
      const { screen } = await mountFull(
        replacementServer(fullInvoiceCase(), async () => ({ sent })),
      );
      const details = await openDetails(screen);
      await pick(screen, details, "2026-11-02");
      action(details).click();
      await vi.waitFor(() => expect(details).toHaveProperty("open", false));
      await vi.waitFor(() => expect(text(screen, "[data-test=replacement-issued]")).toBe(words));
    }
  });

  it("says after a receipt's replacement how the box sent it, in English and in Spanish", async () => {
    for (const [language, sent, words] of [
      ["en", "email", "Replacement issued. It is being emailed to the customer."],
      ["en", null, "Replacement issued. To print it, open it on a till in Bills."],
      ["es", "email", "Rectificativo emitido. Se está enviando por correo al cliente."],
      ["en", "print", "Replacement issued and sent to the printer."],
      ["es", "print", "Rectificativo emitido y enviado a la impresora."],
    ] as const) {
      setLocale(language);
      const { screen } = await mountFull(
        replacementServer(futureCase("2026-11-03"), async () => ({ sent })),
      );
      const details = await openDetails(screen);
      await pick(screen, details, "2026-11-02");
      action(details).click();
      await vi.waitFor(() => expect(details).toHaveProperty("open", false));
      await vi.waitFor(() => expect(text(screen, "[data-test=replacement-issued]")).toBe(words));
    }
  });

  it.each([
    ["R5", "Enviar el rectificativo", "Rectificativo emitido. Para imprimirlo, ábrelo"],
    ["R1", "Enviar la factura rectificativa", "Factura rectificativa emitida, sin imprimir ni"],
  ])(
    "asks no day and shows no amount for a refused correction (%s), and names its kind of paper",
    async (tipoFactura, button, result) => {
      setLocale("es");
      const found = futureCase("2026-11-21");
      const request = replacementServer(
        { ...found, correction: true, record: { ...found.record, tipoFactura } },
        async () => ({ sent: null }),
      );
      const { screen } = await mountFull(request);
      const details = await openDetails(screen);
      const panel = flat(details.querySelector(".put-right"));
      expect(flat(details.querySelector("[data-test=put-right-intro]"))).toBe(
        "La AEAT rechazó esta rectificación porque su fecha era futura.",
      );
      expect(panel).toContain("La rectificación rechazada se queda como está.");
      expect(panel).toContain(
        `Waitron emitirá de nuevo la rectificación T1/41 del ${calendar("2026-11-21")}, con fecha ${calendar(deviceDay())}.`,
      );
      expect(panel).not.toContain("€");
      expect(details.querySelector("wt-input")).toBeNull();
      expect(flat(action(details))).toBe(button);
      expect(action(details).disabled).toBe(false);
      expect(action(details).getAttribute("variant")).toBe("primary");

      action(details).click();
      await vi.waitFor(() => expect(remedyCalls(request)).toHaveLength(1));
      expect(remedyCalls(request)[0]![2]).toEqual({
        kind: "repeat-correction",
        registroId: "rec-1",
        actionKey: expect.stringMatching(/.+/),
        reason: "AEAT refused the correction with code 1112; Waitron issues it again.",
      });
      await vi.waitFor(() =>
        expect(text(screen, "[data-test=replacement-issued]")).toContain(result),
      );
    },
  );

  it("keeps the simplified invoice's intro for a simplified invoice", async () => {
    const { screen } = await mountFull(replacementServer(futureCase("2026-11-03")));
    const details = await openDetails(screen);
    expect(flat(details.querySelector("[data-test=put-right-intro]"))).toBe(
      "AEAT refused this simplified invoice because its date was in the future. Give the day the sale really happened, and Waitron issues a replacement corrective receipt for it.",
    );
  });

  it("says under the actions that the business needs a registered address when the server refuses for it", async () => {
    const request = replacementServer(fullInvoiceCase(), async () => {
      throw refusal("fiscal.taxpayer_domicile_missing");
    });
    const { screen } = await mountFull(request);
    const details = await openDetails(screen);
    await pick(screen, details, "2026-11-02");
    action(details).click();
    await vi.waitFor(() =>
      expect(bottomMessage(details)).toBe(
        "The business has no registered address, which a full invoice must show, so nothing was sent. The invoice was issued with one, so this is a fault in Waitron; the case stays open.",
      ),
    );
    expect(action(details).disabled).toBe(false);
  });
});

it("offers localized remembered column choices for waitron.fiscal-filing.cases.table", async () => {
  setLocale("es-ES");
  localStorage.setItem(
    "waitron.fiscal-filing.cases.table:columns",
    '{"code":false,"actions":true}',
  );
  try {
    const { screen } = await mount(vi.fn(async () => overview()));
    const table = screen.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const root = table.shadowRoot!;
    expect(root.querySelector('th[part="column-actions"]')).toBeNull();
    const chooser = root.querySelector<HTMLElement>(".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(tableDefaultWords("es-ES").customiseColumns);
    await userEvent.click(chooser!);
    expect(root.querySelector('input[data-column="code"]')).toHaveProperty("checked", false);
    expect(root.querySelector("wt-dialog")).toHaveProperty(
      "heading",
      tableDefaultWords("es-ES").customise,
    );
  } finally {
    localStorage.removeItem("waitron.fiscal-filing.cases.table:columns");
    setLocale("en");
  }
});

it("shows the Galician filing heading", async () => {
  setLocale("gl-ES");
  const { screen } = await mount(vi.fn(async () => overview()));
  expect(flat(screen.shadowRoot!.querySelector("h1"))).toBe("Envío á AEAT");
});
