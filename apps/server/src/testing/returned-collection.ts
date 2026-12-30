import { randomUUID } from "node:crypto";
import { handoverActivations, withTransaction, type Database } from "@waitron/db";
import { recordReturnBatchTx } from "../return-completion.js";
import { returnDigest } from "../return-records.js";

export async function returnedCollection(
  db: Database,
  sourceNodeId: string,
  destinationNodeId: string,
  personId: string,
  activatedAt = new Date().toISOString(),
) {
  const operationId = randomUUID();
  await db.insert(handoverActivations).values({
    operationId,
    scenario: "emergency",
    sourceNodeId,
    destinationNodeId,
    evidence: {
      purpose: "waitron.handover.declaration.v1",
      body: {},
      signerNodeId: destinationNodeId,
      signature: "signature",
    },
    personId,
    activatedAt,
  });
  const finish = () =>
    withTransaction(db, (tx) =>
      recordReturnBatchTx(tx, {
        operationId,
        inventory: returnDigest(["batch"]),
        index: 0,
        count: 1,
        digest: "batch",
      }),
    );
  return { operationId, finish };
}
