import { contentLanguageChoices } from "@waitron/shared";
import { expect, it } from "vitest";
import type { TranslationCellEdit } from "@waitron/menu/src/content-translation-types.js";
import { saveAcceptedNames } from "./content-accept-save.js";

function names(count: number, language = "fr"): TranslationCellEdit[] {
  return Array.from({ length: count }, (_, i) => ({
    kind: "product",
    id: String(i),
    field: "name",
    language,
    expected: "original",
    text: "Bread",
  }));
}

it("saves whole items including one with 101 names even when languages arrive on separate pages", async () => {
  const large = contentLanguageChoices("en")
    .slice(0, 101)
    .map(({ code }) => ({ ...names(1, code)[0]!, id: "large" }));
  const edits = [...names(150), ...names(150, "de"), ...large];
  const sent: TranslationCellEdit[][] = [];
  const result = await saveAcceptedNames(
    edits,
    async (batch) => {
      sent.push(batch.edits);
    },
    async () => ({ cells: [] }),
  );
  expect(sent.map((part) => part.length)).toEqual([100, 100, 100, 101]);
  expect(sent.flat()).toEqual(expect.arrayContaining(edits));
  expect(sent[3]).toEqual(large);
  for (const part of sent.slice(0, 3)) expect(new Set(part.map((edit) => edit.id)).size).toBe(50);
  expect(result).toEqual({ accepted: 401 });
});

it("leaves room for every language of the next item and stops on a refused part", async () => {
  const edits = [...names(199), ...names(1, "de").map((edit) => ({ ...edit, id: "99" }))];
  const sent: number[] = [];
  const error = { code: "content.translation_stale" };
  const result = await saveAcceptedNames(
    edits,
    async (batch) => {
      sent.push(batch.edits.length);
      if (sent.length === 2) throw error;
    },
    async () => ({ cells: [] }),
  );
  expect(sent).toEqual([99, 100]);
  expect(result).toEqual({ accepted: 99, error });
});

it("counts bytes of the actual request including multibyte names and saved baselines", async () => {
  const edits = names(100).map((edit) => ({
    ...edit,
    text: "£".repeat(1200),
    expected: "x".repeat(500),
  }));
  const sizes: number[] = [];
  const result = await saveAcceptedNames(
    edits,
    async (batch) => {
      sizes.push(new TextEncoder().encode(JSON.stringify(batch)).length);
    },
    async () => ({ cells: [] }),
  );
  expect(sizes).toHaveLength(2);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(262144);
  expect(result).toEqual({ accepted: 100 });
});

it("continues after a lost reply only when the item and language values are confirmed", async () => {
  const edits = names(101);
  const sent: number[] = [];
  const save = async ({ edits: part }: { edits: TranslationCellEdit[] }) => {
    sent.push(part.length);
    if (sent.length === 1) throw { code: "connection.timed_out" };
  };
  edits[0]!.text = " Bread ";
  const result = await saveAcceptedNames(edits, save, async (refs) => ({
    cells: [...refs].reverse().map((cell) => ({ ...cell, text: "Bread" })),
  }));
  expect(sent).toEqual([100, 1]);
  expect(result).toEqual({ accepted: 101 });
});

it("does not count the same name in another language as confirmation", async () => {
  const error = new Error("offline");
  const result = await saveAcceptedNames(
    names(1),
    async () => {
      throw error;
    },
    async () => ({ cells: names(1, "de") }),
  );
  expect(result).toEqual({ accepted: 0, error, uncertain: true, unconfirmed: 1 });
});

it("keeps the confirmed count if the check itself fails", async () => {
  const error = { code: "server.internal" };
  const result = await saveAcceptedNames(
    names(101),
    async (batch) => {
      if (batch.edits.length === 1) throw error;
    },
    async () => {
      throw new Error("offline");
    },
  );
  expect(result).toEqual({ accepted: 100, error, uncertain: true, unconfirmed: 1 });
});

it("does not submit an oversized item or silently divide its languages", async () => {
  const edits = names(1).map((edit) => ({ ...edit, expected: "x".repeat(262144) }));
  const sent: TranslationCellEdit[][] = [];
  const result = await saveAcceptedNames(
    edits,
    async (batch) => {
      sent.push(batch.edits);
    },
    async () => ({ cells: [] }),
  );
  expect(sent).toEqual([]);
  expect(result).toEqual({ accepted: 0, error: { code: "content.translation_batch_invalid" } });
});

it("saves an inclusion before a menu name can invalidate its inherited value in a later part", async () => {
  const edits = names(101);
  edits[0]!.kind = "menu";
  edits[100]!.kind = "included_menu";
  const sent: TranslationCellEdit[][] = [];
  await saveAcceptedNames(
    edits,
    async ({ edits }) => sent.push(edits),
    async () => ({ cells: [] }),
  );
  expect(sent[0]).toContainEqual(edits[100]);
});
