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
