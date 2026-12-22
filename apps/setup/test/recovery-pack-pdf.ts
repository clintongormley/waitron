import { canonicalJson } from "@waitron/recovery-pack/src/canonical-json.js";
import monoUrl from "../../../packages/fiscal-verifactu/src/assets/register-noto-sans-mono.ttf?url";
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  PACK_ATTACHMENT,
  buildRecoveryPackFile,
  type RecoveryPackFile,
} from "@waitron/recovery-pack/src/pack-file.js";
import { renderRecoveryPack } from "@waitron/recovery-pack/src/render-pack.js";
import fontUrl from "../../../packages/fiscal-verifactu/src/assets/register-noto-sans.ttf?url";

/** A recovery pack PDF drawn by the real renderer, carrying this bucket code in its attached file. */
export async function recoveryPackPdf(bucketCode: string | null): Promise<File> {
  const file = packFile(bucketCode);
  buildRecoveryPackFile(file);
  const font = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer());
  const bytes = await renderRecoveryPack({
    locale: "en",
    timeZone: "Europe/Madrid",
    loadFonts: async () => ({
      regular: font,
      mono: new Uint8Array(await (await fetch(monoUrl)).arrayBuffer()),
    }),
    pack: { venueName: "Local", madeAt: file.madeAt, number: file.number },
    parts: [],
    file,
  });
  return new File([bytes], "waitron-recovery-pack-2.pdf", { type: "application/pdf" });
}

/** A well-formed PDF with no attached file, such as any other document the owner keeps. */
export async function plainPdf(): Promise<File> {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  return new File([new Uint8Array(await pdf.save())], "letter.pdf", { type: "application/pdf" });
}

/** The real bucket code shape, accepted by the pack file's own check. */
export const BUCKET_CODE = "WAITRON-RECOVERY-KIT-2:" + "Ab9_-".repeat(40);

/** The same pack claiming another digest for its attached file; every byte offset stays true. */
export async function damaged(pack: File): Promise<File> {
  const bytes = new Uint8Array(await pack.arrayBuffer());
  const marker = new TextEncoder().encode("(sha256-v1:");
  const at = bytes.findIndex((_, i) => marker.every((byte, j) => bytes[i + j] === byte));
  if (at < 0) throw new Error("no digest in the pack");
  bytes.fill("0".charCodeAt(0), at + marker.length, at + marker.length + 64);
  return new File([bytes], pack.name, { type: pack.type });
}

/**
 * A text file whose read waits for `release`. Once released, a text file's read does no further
 * I/O, so one timer turn afterwards has let it finish.
 */
export function heldFile(text: string): { file: File; release: () => Promise<void> } {
  let open!: (bytes: ArrayBuffer) => void;
  const held = new Promise<ArrayBuffer>((resolve) => (open = resolve));
  const file = new File([text], "kit.txt");
  Object.defineProperty(file, "arrayBuffer", { value: () => held });
  return {
    file,
    release: async () => {
      open(new TextEncoder().encode(text).buffer);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

function packFile(bucketCode: string | null): RecoveryPackFile {
  return {
    kind: "waitron-recovery-pack",
    version: 2,
    number: 2,
    madeAt: "2026-10-29T17:00:00.000Z",
    bucketCode,
    masterKey: encodeMasterKeyCode(new Uint8Array(16).fill(1)),
    masterKeyName: "2026-10-29 · QZJV",
    masterKeyHeldBy: null,
  };
}

/** The renderer requires a key, so attach the file to a blank PDF with its real digest. */
export async function packWithoutKey(obsoleteFields = false): Promise<File> {
  const file = { ...packFile(null), masterKey: null, masterKeyHeldBy: 1 };
  const bytes = obsoleteFields
    ? new TextEncoder().encode(canonicalJson({ ...file, archiveCode: null, backupKey: null }))
    : buildRecoveryPackFile(file);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const digest = "sha256-v1:" + Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await pdf.attach(bytes, PACK_ATTACHMENT, { mimeType: "application/json" });
  const info = pdf.context.lookup(pdf.context.trailerInfo.Info, PDFDict);
  info.set(PDFName.of("WaitronRecoveryDigest"), PDFString.of(digest));
  return new File([new Uint8Array(await pdf.save())], "pack.pdf", { type: "application/pdf" });
}
