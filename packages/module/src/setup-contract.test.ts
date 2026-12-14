import type { SetupContribution } from "./setup-contract.js";

type RecoveryContext = Parameters<NonNullable<SetupContribution["createRecovery"]>>[0];

describe("createRecovery's context", () => {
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
        keyName: "key",
      },
      binding: { operationId: "op", sourceId: "source", challenge: "c" },
      prepare: async () => undefined,
    } as unknown as Omit<RecoveryContext, "masterKey" | "confirmed">;
    const confirmed = { oldBoxGone: true, soleRecovery: true };
    const automatic: RecoveryContext = { ...base, masterKey: "key", confirmed };
    const manual: RecoveryContext = { ...base };
    // `tsc --noEmit` fails with "Unused '@ts-expect-error' directive" if the type ever accepts it.
    // @ts-expect-error the ticks without the master key that authorises them
    const unkeyed: RecoveryContext = { ...base, confirmed };
    expect([automatic, manual, unkeyed].map((context) => context.confirmed !== undefined)).toEqual([
      true,
      false,
      true,
    ]);
  });
});
