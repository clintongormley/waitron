import { VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

export const SERVER_BOOT_KEEPS = {
  "apps/server/src/boot.backup-recovery-pack.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/boot.clock-behind-wiring.test.ts": {
    reason: "calls the Veri*Factu record fixture with its environment option",
    findings: 3,
  },
  "apps/server/src/boot.mirror.test.ts": {
    reason: "uses Veri*Factu record fixtures, submission columns and the pending state",
    findings: 14,
  },
  "apps/server/src/boot.promote-endpoint.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/boot.promote.test.ts": {
    reason: "uses Veri*Factu submission fixtures, columns and the pending state",
    findings: 14,
  },
  "apps/server/src/boot.setup-routes.test.ts": {
    reason: "queries Veri*Factu installation and Spanish workforce agreement tables",
    findings: 5,
  },
  "apps/server/src/boot.test.ts": {
    reason:
      "checks regional content rules in each language and uses Veri*Factu submission fixtures and SQL",
    findings: 30,
  },
  "apps/server/src/boot.till-clock.test.ts": {
    reason: "uses the Spanish workforce agreement schema and checks its table name",
    findings: 3,
  },
  "apps/server/src/box-alert-email.test.ts": {
    reason: "checks Spanish alert subjects, dates, plurals and message wording",
    findings: 19,
  },
  "apps/server/src/box-host-api.join.test.ts": {
    reason: "uses a two-byte character in the wireless password",
    findings: 1,
  },
  "apps/server/src/box-host-client.requests.test.ts": {
    reason: "checks the exact ASCII escape for an accented tag name",
    findings: 1,
  },
  "apps/server/src/box-host-client.shell.test.ts": {
    reason: "uses two-byte characters at the host request length boundaries",
    findings: 5,
  },
  "apps/server/src/box-host-client.test.ts": {
    reason: "checks the exact ASCII escape for an accented requester name",
    findings: 1,
  },
  "apps/server/src/handover-activation.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 12,
  },
  "apps/server/src/handover-compare.test.ts": {
    reason: "uses Veri*Factu columns, record builder and AEAT fields",
    findings: 30,
  },
  "apps/server/src/handover-controlled.e2e.test.ts": {
    reason: "checks AEAT requests and replies and reads Veri*Factu columns and states",
    findings: 128,
  },
  "apps/server/src/handover-dormant-setup.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/src/handover-minute-history.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 14,
  },
  "apps/server/src/handover-stepdown.crash.test.ts": {
    reason: "uses the Veri*Factu pending submission fixture and its environment option",
    findings: 3,
  },
  "apps/server/src/handover-stepdown.real.test.ts": {
    reason: "uses the Veri*Factu pending submission fixture and submission batch setting",
    findings: 5,
  },
  "apps/server/src/recovery-start-again.test.ts": {
    reason: "checks Spanish recovery choices, warnings and password lockout times",
    findings: 10,
  },
  "apps/server/src/recovery-surface.test.ts": {
    reason: "checks Spanish recovery controls, failure messages and forbidden wording",
    findings: 74,
  },
  "apps/server/src/restore-command.file.test.ts": {
    reason: "seeds a Veri*Factu record and checks chain and installation fields",
    findings: 58,
  },
  "apps/server/src/restore-emergency-attempts.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 10,
  },
  "apps/server/src/restore-emergency-crash.e2e.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/restore-emergency.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/src/restore-paper-export.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/src/restore.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 14,
  },
  "apps/server/src/restored-record-warnings.test.ts": {
    reason: "changes Veri*Factu columns in a backup copy",
    findings: 2,
  },
};
