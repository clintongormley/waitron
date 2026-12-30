// Side-effect only: registers this package's error codes on the shared `ErrorParams` registry.
import "./errors.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import type { NodeId } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { keptCodes } from "./filed-installation.js";
import { liveSeriesBases } from "./reserved-series.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";

export interface SifRegistration {
  id: string;
  nodeId: NodeId;
  nif: string;
  idSistemaInformatico: string;
  numeroInstalacion: string;
  /**
   * The series codes kept with this installation, as JSON, or those of the node's open series when
   * the stored text cannot be read; null when none were kept.
   */
  bases: string | null;
  registradoEn: Date;
  revocadoEn: Date | null;
}

/** The id of `nodeId`'s open installation, or `undefined` when it has none. */
export async function openSifId(tx: Transaction, nodeId: NodeId): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: verifactuIdentities.id })
    .from(verifactuIdentities)
    .where(and(eq(verifactuIdentities.nodeId, nodeId), isNull(verifactuIdentities.revocadoEn)))
    .limit(1);
  return row?.id;
}

export async function currentSif(tx: Transaction, nodeId: NodeId): Promise<SifRegistration> {
  const [row] = await tx
    .select({
      id: verifactuIdentities.id,
      nif: verifactuIdentities.nif,
      idSistemaInformatico: verifactuIdentities.idSistemaInformatico,
      numeroInstalacion: verifactuIdentities.numeroInstalacion,
      bases: sql<string | null>`${verifactuIdentities.bases}`,
      registradoEn: verifactuIdentities.registradoEn,
      revocadoEn: verifactuIdentities.revocadoEn,
    })
    .from(verifactuIdentities)
    .where(and(eq(verifactuIdentities.nodeId, nodeId), isNull(verifactuIdentities.revocadoEn)))
    .limit(1);

  if (row === undefined) {
    throw new AppError("sif.not_registered", { nodeId });
  }

  if (row.bases !== null && keptCodes(row.bases) === null)
    row.bases = JSON.stringify(await liveSeriesBases(tx, { nodeId }));
  return { ...row, nodeId };
}
