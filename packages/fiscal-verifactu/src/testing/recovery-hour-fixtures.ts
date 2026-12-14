import { vi } from "vitest";
import type { LitElement } from "lit";
import { encodeMasterKeyCode } from "@waitron/shared";

/** What the `vf-recovery-hour` browser suites hand the entry and what their fake box answers. */
export const MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));

export const binding = {
  module: "fiscal-verifactu",
  action: "restore",
  eventId: "browser-recovery",
  sourceId: "archive-digest",
  targetNodeId: "node-1",
};
export const selection = {
  sourceId: "stream:venue:generation",
  taxId: "B12345674",
  environment: "production" as const,
  nodeId: "node-1",
  keyName: "2026-10-17 · K7QX",
  country: "ES",
  fiscalTerritory: "common",
  timeZone: "Europe/Madrid",
};
export const instant = Date.parse("2026-10-18T12:30:00Z");
export const clock = {
  usable: ["box", "browser", "internet"].map((source) => ({
    source,
    lowerMs: instant,
    upperMs: instant,
  })),
  unavailable: [] as { source: string; result: "unavailable"; reason: string }[],
  secondClock: true,
  disagreement: false,
  releaseBlocked: false,
  rangeBlocked: false,
};
export const selected = {
  status: "selected",
  identity: "0CSQW",
  binding,
  input: {
    allocation: {
      installationIdentity: "0CSQW",
      series: [
        { code: "A-0CSQW", purpose: "standard" },
        { code: "FF-0CSQW", purpose: "full" },
        { code: "R-0CSQW", purpose: "corrective" },
        { code: "RF-0CSQW", purpose: "full_corrective" },
      ],
    },
  },
};

/** The box: a challenge, a clock reading, then each queued answer to `select` in turn, the last kept. */
export function fakeBox(answers: unknown[] = [selected], decision: unknown = clock) {
  return vi.fn(async (request: { proposal: unknown; context?: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge")
      return { id: "challenge", boxInstantMs: instant, expiresInMs: 5000 };
    if (action === "compare-clocks") return { id: "comparison", clock: decision };
    if (action === "select") return answers.length > 1 ? answers.shift() : answers[0];
    throw new Error("unexpected proposal");
  });
}

/** An invoice this browser kept for `selection`'s taxpayer and environment, under its own key. */
export const observationKey = 'waitron.invoiceEvidence.v1:["B12345674","production","A-0CNNY"]';
export const observation = {
  taxpayerId: "B12345674",
  environment: "production",
  series: "A-0CNNY",
  invoiceNumber: "A-0CNNY/9007199254740993",
  issuedDate: "2026-10-16",
  recordEvidence: "A".repeat(64),
};

/** The list of invoices seen on this device inside `el`, or null when `el` draws none. */
export async function deviceInvoices(el: LitElement): Promise<HTMLElement | null> {
  const list = el.shadowRoot!.querySelector<LitElement>("vf-device-invoices");
  if (list === null) return null;
  await list.updateComplete;
  return list.shadowRoot!.querySelector<HTMLElement>("[data-test=device-invoices]");
}
