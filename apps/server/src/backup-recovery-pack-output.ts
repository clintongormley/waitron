import {
  readPackRecordForSave,
  readVenue,
  withTransaction,
  type Database,
  type PackRecord,
  type Transaction,
} from "@waitron/db";
import type { MadeMasterKey } from "@waitron/provisioning";
import {
  renderPlacedRecoveryPack,
  SETUP_PACK_MODE,
  type PackCoverLocale,
  type RenderPackInput,
} from "@waitron/recovery-pack";
import { isAppError } from "@waitron/shared";
import type { CopyPlaces } from "./backup-copy-places.js";
import { loadRecoveryPackFonts } from "./invoice-font.js";
import type { Logger } from "./logger.js";

/** The next pack's number, one past the venue's record, and the revision a save of it names. A
 * new-key make does not save it until its confirm, so a Print while that key waits can print the
 * same number. */
export async function nextPackNumber(
  tx: Transaction,
): Promise<{ number: number; record: PackRecord | null; revision: number }> {
  const { record, revision } = await readPackRecordForSave(tx);
  return { number: (record?.number ?? 0) + 1, record, revision };
}

/**
 * `cloudAddress` is given only by packs that could print the Cloud QR code: `null` records that this
 * one did not. `copiesDigest` is answered only when the pack printed `places`.
 */
export async function drawRecoveryPack(
  input: Omit<RenderPackInput, "parts" | "file" | "cloudAddress" | "copies">,
  details: { masterKey: MadeMasterKey; cloudAddress?: string | null; places?: CopyPlaces },
): Promise<{ pdf: Uint8Array<ArrayBuffer>; cloudQr: boolean; copiesDigest?: string }> {
  const { number, madeAt } = input.pack;
  const { cloudAddress, places } = details;
  const { pdf, placesPrinted } = await renderPlacedRecoveryPack({
    ...input,
    ...(typeof cloudAddress === "string" ? { cloudAddress } : {}),
    copies: places?.copies,
    parts: [],
    file: {
      kind: "waitron-recovery-pack",
      version: 2,
      number,
      madeAt,
      bucketCode: null,
      masterKey: details.masterKey.masterKey,
      masterKeyName: details.masterKey.masterKeyName,
      masterKeyHeldBy: null,
    },
  });
  return {
    pdf,
    cloudQr: typeof cloudAddress === "string",
    copiesDigest: placesPrinted ? places?.digest : undefined,
  };
}

/** A drawn setup pack, and the record the master key's transaction saves under `revision`. */
export type SetupPack = { pdf: string; record: PackRecord; revision: number };

/**
 * The pack the provision route ends with: the master key's page alone. A drawing failure is
 * logged and answers no pack; the key is still shown on the screen.
 */
export async function makeMasterKeyRecoveryPack(
  db: Database,
  locale: PackCoverLocale,
  log: Logger,
  shown: { made: MadeMasterKey; madeAt: string },
  mode: "live" | "prepare" | "demo",
): Promise<SetupPack | undefined> {
  return withTransaction(db, async (tx) => {
    const { name: venueName, timeZone } = await readVenue(tx);
    const { number, revision } = await nextPackNumber(tx);
    const { madeAt } = shown;
    let output: Awaited<ReturnType<typeof drawRecoveryPack>>;
    try {
      output = await drawRecoveryPack(
        {
          locale,
          timeZone,
          loadFonts: loadRecoveryPackFonts,
          pack: { venueName: `${SETUP_PACK_MODE[locale][mode]} · ${venueName}`, madeAt, number },
        },
        { masterKey: shown.made },
      );
    } catch (error) {
      log("warn", "setup.recovery_pack_drawing_failed", {
        reason: isAppError(error) ? error.code : "unexpected",
      });
      return undefined;
    }
    return {
      pdf: Buffer.from(output.pdf).toString("base64"),
      record: { number, madeAt, madeBy: null, cloudQr: output.cloudQr, masterKeyPack: number },
      revision,
    };
  });
}
