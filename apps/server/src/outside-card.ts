import { venueCredentials } from "@waitron/credentials";
import { readSettings, type Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import { eq } from "drizzle-orm";
import type { OutsideCardDetails } from "@waitron/orders-sales/receipt-sale-types.js";
import "./errors.js";
import { invalid } from "./bill-allocation.js";
import { MODULES_SETTINGS } from "./modules.js";

export type { OutsideCardDetails } from "@waitron/orders-sales/receipt-sale-types.js";

export function readOutsideCardDetails(
  input: { externalProvider?: unknown; externalMachine?: unknown },
  manual: boolean,
): OutsideCardDetails {
  const { externalProvider, externalMachine } = input;
  if (
    externalProvider !== undefined &&
    (!manual ||
      typeof externalProvider !== "string" ||
      (externalProvider !== "connected_account" && externalProvider !== "other"))
  )
    throw invalid("externalProvider");
  if (externalMachine !== undefined && (!manual || typeof externalMachine !== "string"))
    throw invalid("externalMachine");
  return {
    ...(externalProvider === undefined ? {} : { externalProvider }),
    externalMachine:
      typeof externalMachine === "string" && externalMachine.trim() !== ""
        ? externalMachine.trim()
        : undefined,
  };
}

export async function sumUpConnectedIn(
  tx: Transaction,
  providers: Record<string, boolean>,
  paymentsEnabled: boolean | undefined,
): Promise<boolean> {
  const [credential] = await tx
    .select({ purpose: venueCredentials.purpose })
    .from(venueCredentials)
    .where(eq(venueCredentials.purpose, "payments.sumup"));
  return (
    credential !== undefined &&
    paymentsEnabled !== false &&
    (await readSettings(tx, MODULES_SETTINGS)).doc.modules.payments !== false &&
    providers.sumup !== false
  );
}

export async function resolveOtherCardMachine(
  tx: Transaction,
  id: string,
  paymentsEnabled: boolean | undefined,
): Promise<OutsideCardDetails> {
  const { doc } = await readPaymentsSettings(tx);
  const machine = doc.otherCardMachines.find((candidate) => candidate.id === id);
  if (machine === undefined) throw invalid("otherCardMachineId");
  const connected =
    machine.paysInto === "connected_account" &&
    (await sumUpConnectedIn(tx, doc.providers, paymentsEnabled));
  return {
    externalMachine: machine.name,
    externalProvider: connected ? "connected_account" : "other",
  };
}

export function outsideCardDetails(input: {
  externalProvider?: "connected_account" | "other" | null;
  externalMachine?: string | null;
}): OutsideCardDetails {
  return {
    ...(input.externalProvider == null ? {} : { externalProvider: input.externalProvider }),
    ...(input.externalMachine == null ? {} : { externalMachine: input.externalMachine }),
  };
}
