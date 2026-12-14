import { describe, expectTypeOf, it } from "vitest";
import type { ModuleRecoveryContext } from "./setup-contract.js";

describe("createRecovery's context", () => {
  // Type checks only: `tsc --noEmit` fails on them, and on an unused `@ts-expect-error` directive.
  it("takes the page's ticks only with the page's master key", () => {
    const base = {
      locale: "en",
      selection: {
        sourceId: "source",
        country: "ES",
        fiscalTerritory: "common",
        timeZone: "Europe/Madrid",
        taxId: "B12345678",
        environment: "preproduction" as const,
        nodeId: "node-1",
        keyName: "key",
      },
      binding: {
        module: "fiscal-verifactu",
        action: "restore",
        eventId: "event",
        sourceId: "source",
        targetNodeId: "node-1",
      },
      prepare: async () => undefined,
    };
    const confirmed = { oldBoxGone: true, soleRecovery: true };
    expectTypeOf({ ...base, masterKey: "key", confirmed }).toExtend<ModuleRecoveryContext>();
    expectTypeOf({ ...base, masterKey: "key" }).toExtend<ModuleRecoveryContext>();
    expectTypeOf(base).toExtend<ModuleRecoveryContext>();
    // @ts-expect-error the ticks without the master key that authorises them
    const unkeyed: ModuleRecoveryContext = { ...base, confirmed };
    void unkeyed;
  });
});
