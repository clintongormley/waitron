import { describe, expect, it } from "vitest";
import { NODE_LOCAL_MANIFEST } from "./manifest.js";

describe("the node-local manifest", () => {
  it("lists no item twice", () => {
    const items = NODE_LOCAL_MANIFEST.map((row) => row.item);
    expect(new Set(items).size).toBe(items.length);
  });

  it("lists exactly the agreed items, each in its agreed place and class", () => {
    const decisions = [
      "box|node.db|destination-owned",
      "node_pair_link|node.db|destination-owned",
      "box.signing_key|node.db|source-only",
      "node_handover_operations|node.db|destination-owned",
      "node_handover_events|node.db|destination-owned",
      "node_handover_restriction|node.db|destination-owned",
      "join_requests|venue.db|source-only",
      "change_log|venue.db|rebuildable",
      "node_sealed_state|venue.db|source-only",
      "document_delivery_requests|venue.db|source-only",
      "document_delivery_sequences|venue.db|source-only",
      "device_invoice_save_operations|venue.db|source-only",
      "verifactu_certificates|venue.db|transferred",
      "venue_credentials|venue.db|transferred",
      "secrets.env|state|transferred",
      "trading.env|state|destination-owned",
      "tls/ca.crt|state|destination-owned",
      "tls/ca.key|state|destination-owned",
      "tls/server.pem|state|destination-owned",
      "backup.env|state|transferred",
      "settings:modules|venue.db|transferred",
      "module-records/<module>.json#prepared|state|transferred",
      "module-records/<module>.json#retained|state|source-only",
      "disk-root/|state|destination-owned",
      "stop-mark.json|state|destination-owned",
      "upgrade-stop.json|state|destination-owned",
      "replaced.json|state|destination-owned",
      "replaced-reset.json|state|destination-owned",
      "identity-change.json|state|destination-owned",
      ".venue.db-litestream/|venue-folder|rebuildable",
      "node_take_failures|node.db|destination-owned",
      "fiscal-readiness-db-*|state|source-only",
      "flows/|state|destination-owned",
      "go-live/|state|destination-owned",
      "environment-recovery-move.json|state|destination-owned",
      "spare-space|state|destination-owned",
      "spare-space.released|state|destination-owned",
      "admin-shutdown.json|state|destination-owned",
      "backup-confirmation.json|state|destination-owned",
      "backup-download.json|state|destination-owned",
      "backup-room-note.json|state|source-only",
      "backup-room-start-deleted.json|state|destination-owned",
      "reset-request.json|state|destination-owned",
      "pending-adoption.json|state|destination-owned",
      "recovery.lock|state|destination-owned",
      "scratch/|state|destination-owned",
      "setup-clock-step.json|state|destination-owned",
      "setup-box-name|state|destination-owned",
      "checked-addresses.json|state|destination-owned",
      "recovery.json|state|destination-owned",
      "safe-mode.json|state|destination-owned",
      "start-reports.json|state|destination-owned",
      "module-records/|state|source-only",
      "stream/|state|rebuildable",
      "handover/|state|destination-owned",
      "pair-store/|state|destination-owned",
      "pair-copy/|state|destination-owned",
      "tls/|state|destination-owned",
      "venue/|state|destination-owned",
      "records/|state|source-only",
      "cloud/|state|destination-owned",
      "problem-reports/|state|source-only",
      "logs/|state|source-only",
      "trading.env.replaced|state|source-only",
    ];
    const actual = NODE_LOCAL_MANIFEST.map((row) => `${row.item}|${row.where}|${row.class}`);
    expect(actual.sort()).toEqual(decisions.sort());
  });

  it("names the readiness prefix and the module history template explicitly", () => {
    const patterned = NODE_LOCAL_MANIFEST.filter((row) => /[*<]/.test(row.item)).map((r) => r.item);
    expect(patterned).toEqual([
      "module-records/<module>.json#prepared",
      "module-records/<module>.json#retained",
      "fiscal-readiness-db-*",
    ]);
  });

  it("never sends M1's private signing key, and carries the key ring and the venue's credentials", () => {
    const classOf = (item: string) => NODE_LOCAL_MANIFEST.find((row) => row.item === item)?.class;
    expect(classOf("box.signing_key")).toBe("source-only");
    expect(classOf("secrets.env")).toBe("transferred");
    expect(classOf("venue_credentials")).toBe("transferred");
    expect(classOf("trading.env")).toBe("destination-owned");
    expect(classOf("change_log")).toBe("rebuildable");
  });

  it("carries no state beyond the key ring, backup settings and retained preparations", () => {
    expect(
      NODE_LOCAL_MANIFEST.filter((row) => row.where === "state" && row.class === "transferred").map(
        (row) => row.item,
      ),
    ).toEqual(["secrets.env", "backup.env", "module-records/<module>.json#prepared"]);
  });

  it("says what M2 does with every item", () => {
    expect(NODE_LOCAL_MANIFEST.filter((row) => row.treatment.trim() === "")).toEqual([]);
  });
});
