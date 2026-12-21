import { ACCENTED_INPUTS, VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

const FISCAL_ERROR_CODE =
  "the fiscal error code `fiscal.registro_rechazado`, which spells its Veri*Factu term in Spanish";

export const SERVER_TILL_KEEPS = {
  "apps/server/src/alerts-api.full-disk.test.ts": {
    reason: FISCAL_ERROR_CODE,
    findings: 4,
  },
  "apps/server/src/alerts-api.test.ts": {
    reason: FISCAL_ERROR_CODE,
    findings: 5,
  },
  "apps/server/src/alerts.brake-probe.test.ts": {
    reason:
      "names Veri*Factu test helpers and keys and the fiscal error code `fiscal.registro_rechazado`",
    findings: 8,
  },
  "apps/server/src/alerts.test.ts": {
    reason: FISCAL_ERROR_CODE,
    findings: 7,
  },
  "apps/server/src/device-after-offline-restore.test.ts": { reason: VERIFACTU_NAMES, findings: 4 },
  "apps/server/src/kitchen-print.test.ts": {
    reason:
      "the kitchen ticket's Spanish order line, a unit name given per language, and an accented name the Spanish sort order is checked with",
    findings: 7,
  },
  "apps/server/src/kitchen-ticket.test.ts": {
    reason:
      "the kitchen ticket's Spanish wording, an accented dish printed to show the ticket is drawn as an image with no character table, and an accented name in its QUITAR wrap case, which fails if a line's width is counted in bytes",
    findings: 15,
  },
  "apps/server/src/kitchen.test.ts": { reason: ACCENTED_INPUTS, findings: 4 },
  "apps/server/src/station-outputs-down.test.ts": { reason: ACCENTED_INPUTS, findings: 4 },
  "apps/server/src/till-api.deliveries.test.ts": {
    reason: "the Spanish invoice's printed FACTURA heading and Cliente label",
    findings: 2,
  },
  "apps/server/src/till-attendance-api.test.ts": {
    reason: "workforce-es's `convenioConfig` table, named for the Spanish collective agreement",
    findings: 2,
  },
  "apps/server/src/till-box-clock-api.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/till-money.write-session.test.ts": { reason: VERIFACTU_NAMES, findings: 1 },
  "apps/server/src/till-sale-integrated.db.test.ts": {
    reason:
      "names Veri*Factu columns and fields and the fiscal error codes `fiscal.huella_divergente` and `fiscal.duplicado_anulado`",
    findings: 9,
  },
  "apps/server/src/till-sale-integrated.test.ts": { reason: VERIFACTU_NAMES, findings: 25 },
  "apps/server/src/till-sale-reconciliation.test.ts": { reason: VERIFACTU_NAMES, findings: 5 },
  "apps/server/src/till-sale.test.ts": { reason: VERIFACTU_NAMES, findings: 4 },
};
