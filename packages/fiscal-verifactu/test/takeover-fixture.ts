import { randomUUID } from "node:crypto";
import {
  handoverActivations,
  saleVoids,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import type { NodeId, SaleId } from "@waitron/shared";
import { appendToChain } from "../src/chain.js";
import { currentSif } from "../src/registro-sif.js";
import { anulacionFor, type SeededNode } from "../src/testing/seed.js";
import { seedFixtureSif } from "./sif-fixture.js";

/** Records that `destination` took over filing from `source`, as a finished handover of that kind does. */
export async function recordTakeover(
  db: Database,
  source: NodeId,
  destination: NodeId,
  scenario: "controlled" | "emergency" = "controlled",
  activatedAt = "2026-07-20T18:00:00.000Z",
): Promise<void> {
  const personId = randomUUID();
  await seedPerson(db, { id: personId, displayName: `Handover operator ${personId}` });
  await db.insert(handoverActivations).values({
    operationId: randomUUID(),
    scenario,
    sourceNodeId: source,
    destinationNodeId: destination,
    evidence: {} as never,
    personId,
    activatedAt,
  });
}

/**
 * Opens an installation for `destination` under the same taxpayer and software as `source`'s open
 * one, as the box taking over files under; `source`'s installation and records stay as they are.
 */
export async function openSuccessorInstallation(
  tx: Transaction,
  source: NodeId,
  destination: NodeId,
): Promise<void> {
  const prior = await currentSif(tx, source);
  await seedFixtureSif(tx, {
    nodeId: destination,
    nif: prior.nif,
    idSistemaInformatico: prior.idSistemaInformatico,
  });
}

/** `box` cancels the sale's invoice `number`: the sale's mark, its reason the box's id, and the record. */
export function cancelOn(
  db: Database,
  box: Pick<SeededNode, "nodeId" | "deviceId">,
  saleId: SaleId,
  number: string,
): Promise<void> {
  return withTransaction(db, async (tx) => {
    const { nif, numeroInstalacion } = await currentSif(tx, box.nodeId);
    const pending = anulacionFor(box, saleId, 1, 40);
    pending.input.IDEmisorFacturaAnulada = nif;
    pending.input.NumSerieFacturaAnulada = number;
    pending.input.SistemaInformatico.NumeroInstalacion = numeroInstalacion;
    const voidedAt = "2026-07-20T17:20:40.000Z";
    await tx.insert(saleVoids).values({ saleId, reason: box.nodeId, voidedAt });
    await appendToChain(tx, box.nodeId, pending);
  });
}
