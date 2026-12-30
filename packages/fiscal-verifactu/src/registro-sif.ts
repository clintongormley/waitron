// Side-effect only: registers this package's error codes on the shared `ErrorParams` registry.
import "./errors.js";
import { and, eq, isNull } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import type { NodeId } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import type { KeptCodes } from "./filed-installation.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";

export { filedInstallation, filedInstallationOfRow } from "./filed-installation.js";

export interface SifRegistration {
  id: string;
  nodeId: NodeId;
  nif: string;
  idSistemaInformatico: string;
  numeroInstalacion: string;
  /** The series codes kept with this installation, without its number; null when none were kept. */
  bases: KeptCodes | null;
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
      bases: verifactuIdentities.bases,
      registradoEn: verifactuIdentities.registradoEn,
      revocadoEn: verifactuIdentities.revocadoEn,
    })
    .from(verifactuIdentities)
    .where(and(eq(verifactuIdentities.nodeId, nodeId), isNull(verifactuIdentities.revocadoEn)))
    .limit(1);

  if (row === undefined) {
    throw new AppError("sif.not_registered", { nodeId });
  }

  return { ...row, nodeId };
}
