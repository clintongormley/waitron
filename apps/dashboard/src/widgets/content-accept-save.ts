import {
  translationCellKey,
  type TranslationBatch,
  type TranslationCellEdit,
  type TranslationCellRef,
} from "@waitron/menu/src/content-translation-types.js";

function* parts(edits: TranslationCellEdit[]) {
  // A main-name change can invalidate the saved baseline for its other languages.
  const items = new Map<string, TranslationCellEdit[]>();
  // An inclusion's baseline includes its menu's name, which a previous part could change.
  for (const edit of [
    ...edits.filter((e) => e.kind === "included_menu"),
    ...edits.filter((e) => e.kind !== "included_menu"),
  ]) {
    const key = JSON.stringify([edit.kind, edit.id]);
    const item = items.get(key);
    if (item) item.push(edit);
    else items.set(key, [edit]);
  }
  const encoder = new TextEncoder();
  const envelope = JSON.stringify({ edits: [] }).length;
  let bytes = envelope;
  let part: TranslationCellEdit[] = [];
  for (const item of items.values()) {
    // Drop the array brackets. Adjacent groups share one comma.
    const size = encoder.encode(JSON.stringify(item)).length - 2;
    if (part.length && (part.length + item.length > 100 || bytes + 1 + size > 262144)) {
      yield part;
      part = [];
      bytes = envelope;
    }
    if (item.length > 100 || envelope + size > 262144) {
      yield null;
      return;
    }
    bytes += size + (part.length ? 1 : 0);
    part.push(...item);
  }
  if (part.length) yield part;
}

export async function saveAcceptedNames(
  edits: TranslationCellEdit[],
  save: (batch: TranslationBatch) => Promise<unknown>,
  read: (
    part: TranslationCellEdit[],
  ) => Promise<{ cells: (TranslationCellRef & { text: string | null })[] }>,
) {
  let accepted = 0;
  for (const part of parts(edits)) {
    if (!part) return { accepted, error: { code: "content.translation_batch_invalid" } };
    try {
      await save({ edits: part });
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (
        typeof code === "string" &&
        !code.startsWith("connection.") &&
        code !== "server.internal"
      ) {
        return { accepted, error };
      }
      const page = await read(part).catch(() => null);
      const values = new Map(page?.cells.map((cell) => [translationCellKey(cell), cell.text]));
      if (
        !part.every((edit) => values.get(translationCellKey(edit)) === (edit.text?.trim() ?? null))
      ) {
        return { accepted, error, uncertain: true, unconfirmed: part.length };
      }
    }
    accepted += part.length;
  }
  return { accepted };
}
