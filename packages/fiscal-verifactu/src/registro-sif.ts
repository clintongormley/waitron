// Side-effect only: registers this package's error codes on the shared `ErrorParams` registry.
import "./errors.js";
import { and, eq, isNull } from "drizzle-orm";
import { AppError, prefixOf } from "@waitron/shared";
import type { NodeId } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { verifactuIdentities } from "./schema/verifactu-identities.js";

export interface SifRegistration {
  id: string;
  nodeId: NodeId;
  nif: string;
  idSistemaInformatico: string;
  numeroInstalacion: string;
  /** The series codes kept with this installation, without its number; null when none were kept. */
  bases: readonly { readonly code: string; readonly purpose: string }[] | null;
  registradoEn: Date;
  revocadoEn: Date | null;
}

/**
 * The installation number as records file it: behind the prefix the codes kept with THAT
 * installation share, or alone when they share none.
 */
export function filedInstallation(
  sif: Pick<SifRegistration, "numeroInstalacion" | "bases">,
): string {
  const codes = new Map(sif.bases?.map(({ code, purpose }) => [purpose, code]));
  const prefix =
    sif.bases?.length === 4
      ? prefixOf({
          seriesCode: codes.get("standard") ?? "",
          fullSeriesCode: codes.get("full") ?? "",
          correctiveSeriesCode: codes.get("corrective") ?? "",
          fullCorrectiveSeriesCode: codes.get("full_corrective") ?? "",
        })
      : "";
  return prefix === "" ? sif.numeroInstalacion : `${prefix}-${sif.numeroInstalacion}`;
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
