import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftServer, type DraftServer } from "../widgets/test-helpers.js";
import {
  DRAFT_SAVE_DELAY_MS,
  DraftSync,
  DraftStore,
  SUBMIT_RETRIES,
  SUBMIT_RETRY_PAUSE_MS,
  pause,
  resendUnanswered,
} from "./draft-sync.js";
import type { OrderLine } from "./working-order.js";
import type { BillDraftSnapshot, Draft, DraftLine, FreshDraftLine } from "../api/drafts-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { Place } from "./draft-place.js";
import { fromDraftLine } from "./draft-lines.js";

const dish = (id: string, name: string): TillProduct => ({
  id,
  menuItemId: `offer-${id}`,
  name,
  pricingUnit: "each",
  unitPrice: "3.00",
  category: null,
  allergens: null,
});
const beer = dish("beer", "Beer");
const steak = dish("steak", "Steak");
const byOffer = new Map([beer, steak].map((product) => [product.menuItemId!, product]));

/** Rebuilds a saved line as the app does from the table's offers, trimming a whole count. */
const rebuild = (lines: readonly DraftLine[]): OrderLine[] =>
  lines.map((line) => ({
    product: byOffer.get(line.menuItemId!)!,
    quantity: line.quantity.replace(/\.0+$/, ""),
    ...(line.note === null ? {} : { note: line.note }),
  }));

const rows = (sync: DraftSync) =>
  sync.store.lines.map((line) => `${line.product.name} ×${line.quantity}`);

/** Each request's own time limit in these tests. */
const LIMIT = 5_000;

/** A request that gets no answer: it rejects only when the signal among its arguments is aborted. */
const noAnswer = (...args: unknown[]) =>
  new Promise<never>((_resolve, reject) => {
    const { signal } = args.at(-1) as { signal: AbortSignal };
    signal.addEventListener("abort", () =>
      reject(new DOMException("The operation was aborted.", "AbortError")),
    );
  });

let server: DraftServer;
let refused: string[];

let replaced: number;

function sync(personId = "p1", billId = "wo-4"): DraftSync {
  return new DraftSync({
    api: server,
    partyId: "v1",
    billId,
    personId,
    rebuild,
    onRefused: (code) => refused.push(code),
    onReplaced: () => (replaced += 1),
    requestLimitMs: LIMIT,
  });
}

/** The next read stays out until `answer` is called with what it is to say. */
const holdRead = () => {
  let answer!: (value: Awaited<ReturnType<DraftServer["listDrafts"]>>) => void;
  server.listDrafts.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  return (value: Awaited<ReturnType<DraftServer["listDrafts"]>>) => answer(value);
};

/** The next save reaches the server, and its answer stays out until `release` is called. */
const holdSaveAnswer = () => {
  const save = server.saveDraft.getMockImplementation()!;
  let release!: () => void;
  server.saveDraft.mockImplementationOnce(async (...args) => {
    const answer = await save(...args);
    await new Promise<void>((resolve) => (release = resolve));
    return answer;
  });
  return () => release();
};

/** Lets the debounce fire and every answer land. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
}

/** A saved draft of another device, or another person, straight into the server. */
function seed(ownerId: string, ...products: TillProduct[]): Draft {
  const personId = server.personId;
  server.personId = ownerId;
  const draft = server.save("v1", {
    billId: "wo-4",
    draftId: null,
    revision: 0,
    lines: products.map((product) => ({
      slot: 0,
      joinGroupId: null,
      afterGroupId: null,
      menuItemId: product.menuItemId!,
      variantId: null,
      menuVersionId: null,
      options: [],
      extras: [],
      note: null,
      quantity: "1",
      courseId: null,
      noMerge: false,
    })),
  });
  server.personId = personId;
  return draft;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  server = draftServer();
  refused = [];
  replaced = 0;
});
afterEach(() => vi.useRealTimers());

describe("DraftSync: reading a party's drafts", () => {
  it("keeps saved row identities when a passive read returns the same bill revision", async () => {
    seed("p1", beer, steak);
    const draft = sync();
    await draft.load();
    const [first, second] = draft.store.lines;
    const expected = draft.expectedEdit;

    expect(await draft.load()).toBe(true);

    expect(draft.store.lines[0]).toBe(first);
    expect(draft.store.lines[1]).toBe(second);
    expect(draft.expectedEdit).toEqual(expected);
    expect(replaced).toBe(1);
    expect(rows(draft)).toEqual(["Beer ×1", "Steak ×1"]);
    expect(server.saveDraft).not.toHaveBeenCalled();
    draft.drop();
  });

  it("updates availability on the same saved rows without replacing the outbox", async () => {
    seed("p1", beer);
    const draft = sync();
    await draft.load();
    const [shown] = draft.store.lines;
    server.unavailable.add("offer-beer");

    expect(await draft.load()).toBe(true);

    expect(draft.store.lines[0]).toBe(shown);
    expect(shown!.unavailableOnServer).toBe(true);
    expect(replaced).toBe(1);
    server.unavailable.delete("offer-beer");
    expect(await draft.load()).toBe(true);
    expect(draft.store.lines[0]).toBe(shown);
    expect(shown!.unavailableOnServer).toBeUndefined();
    expect(server.saveDraft).not.toHaveBeenCalled();
    draft.drop();
  });

  it("replaces the rows when the same editor's other device saves a newer revision", async () => {
    const saved = seed("p1", beer);
    const draft = sync();
    await draft.load();
    const [shown] = draft.store.lines;
    server.save("v1", {
      billId: "wo-4",
      draftId: saved.id,
      revision: saved.revision,
      lines: saved.lines.map((line) => ({ ...line, quantity: "2" })),
    });

    expect(await draft.load()).toBe(true);

    expect(draft.store.lines[0]).not.toBe(shown);
    expect(rows(draft)).toEqual(["Beer ×2"]);
    expect(draft.revision).toBe(2);
    expect(replaced).toBe(2);
    expect(draft.candidate).toBeNull();
    expect(server.saveDraft).not.toHaveBeenCalled();
    draft.drop();
  });

  it("shows the signed-in person's own draft and keeps the others' apart", async () => {
    const theirs = seed("p2", steak);
    theirs.billId = "wo-check";
    seed("p1", beer, beer);
    const draft = sync();

    expect(await draft.load()).toBe(true);

    expect(rows(draft)).toEqual(["Beer ×2"]);
    expect(draft.others.map((other) => other.id)).toEqual([]);
    expect(draft.draftId).toBe(server.drafts[1]!.id);
    expect(server.drafts.find((row) => row.id === theirs.id)?.billId).toBe("wo-check");
    expect(draft.revision).toBe(1);
    expect(draft.store.dirty).toBe(false);
    await settle();
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("starts an empty draft with no id when the person has none, and says a failed read", async () => {
    const draft = sync();
    expect(await draft.load()).toBe(true);
    expect(draft.store.lineCount).toBe(0);
    expect(draft.draftId).toBeNull();

    server.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
    expect(await draft.load()).toBe(false);
  });
});

describe("DraftSync: bill ownership", () => {
  it("loads only this bill's own draft and colleagues", async () => {
    const ownOther = seed("p1", steak);
    const colleagueOther = seed("p2", beer);
    server.drafts = [
      { ...colleagueOther, billId: "wo-check" },
      { ...ownOther, id: "own-here", billId: "wo-4", lines: colleagueOther.lines },
    ];
    const draft = sync();

    expect(await draft.load()).toBe(true);

    expect(draft.draftId).toBe("own-here");
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(draft.others.map((other) => other.id)).toEqual([]);
  });

  it("starts empty on another bill owned by the same person", async () => {
    const other = seed("p1", steak);
    server.drafts = [{ ...other, billId: "wo-4" }];
    const draft = sync("p1", "wo-check");

    expect(await draft.load()).toBe(true);

    expect(draft.draftId).toBeNull();
    expect(rows(draft)).toEqual([]);
    expect(draft.others).toEqual([]);
  });

  it("takes over this bill's colleague without absorbing another bill's own draft", async () => {
    const elsewhere = seed("p1", beer);
    elsewhere.billId = "wo-check";
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");

    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(
      server.drafts.map((each) => [each.billId, each.ownerId, each.lines[0]!.menuItemId]),
    ).toEqual([
      ["wo-check", "p1", "offer-beer"],
      ["wo-4", "p1", "offer-steak"],
    ]);
    expect(draft.others).toEqual([]);
  });

  it("saves each edit with the sync's recorded bill", async () => {
    const draft = sync("p1", "wo-check");
    await draft.load();
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toBe("saved");

    expect(server.saveDraft).toHaveBeenCalledWith(
      "v1",
      expect.objectContaining({ billId: "wo-check" }),
      { signal: expect.any(AbortSignal) },
    );
  });
});

describe("DraftSync: saving", () => {
  it.each([false, true])(
    "forwards the adopted save result when the draft ends: %s",
    async (ended) => {
      const notifications: unknown[] = [];
      const draft = new DraftSync({
        api: server,
        partyId: "v1",
        billId: "wo-4",
        personId: "p1",
        rebuild,
        onRefused: (code) => refused.push(code),
        onSaved: (...answer) => notifications.push({ answer, rows: rows(draft) }),
        requestLimitMs: LIMIT,
      });
      await draft.load();
      draft.store.addProduct(beer, "1");
      const saved = seed("p1", beer);
      const snapshot = server.snapshot(ended ? null : saved, "wo-4");
      server.saveDraft.mockResolvedValueOnce(snapshot);

      expect(await draft.flush()).toBe("saved");

      expect(notifications).toEqual([{ answer: [snapshot], rows: ended ? [] : ["Beer ×1"] }]);
      draft.drop();
    },
  );

  it("retains saved row IDs on load, save answers and later edits", async () => {
    const initial = seed("p1", beer);
    const draft = sync();
    await draft.load();
    expect(draft.store.lines[0]).toHaveProperty("draftLineId", initial.lines[0]!.id);
    draft.store.setLineQuantity(0, "2");
    await draft.flush();
    expect(server.saveDraft.mock.calls[0]![1].lines[0]).toMatchObject({
      id: initial.lines[0]!.id,
      quantity: "2",
    });
    draft.store.addProduct(steak, "1");
    await draft.flush();
    const saved = server.drafts[0]!;
    expect(draft.store.lines[1]).toHaveProperty("draftLineId", saved.lines[1]!.id);
    draft.store.setLineQuantity(1, "3");
    await draft.flush();
    expect(server.saveDraft.mock.calls[2]![1].lines).toMatchObject([
      { id: saved.lines[0]!.id },
      { id: saved.lines[1]!.id, quantity: "3" },
    ]);
  });

  it("retains the IDs and places of split portions through moves, saves and a fresh read", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "3");
    draft.store.splitLine(0);
    expect(await draft.flush()).toBe("saved");
    const ids = draft.store.lines.map((line) => line.draftLineId);
    expect(new Set(ids).size).toBe(3);
    draft.store.setLinePlaces([1], { kind: "new", slot: 1 });
    expect(await draft.flush()).toBe("saved");
    const reread = sync();
    await reread.load();
    expect(reread.store.lines.map((line) => line.draftLineId)).toEqual(ids);
    expect(
      server.drafts[0]!.lines.map(({ id, slot, quantity, noMerge }) => [
        id,
        slot,
        Number(quantity),
        noMerge,
      ]),
    ).toEqual([
      [ids[0], 0, 1, true],
      [ids[1], 1, 1, true],
      [ids[2], 0, 1, true],
    ]);
    draft.drop();
    reread.drop();
  });

  it("attaches an answering save's IDs to the same lines after an in-flight edit", async () => {
    let answer!: () => void;
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    draft.store.addProduct(steak, "1");
    const saving = draft.flush();
    await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
    draft.store.removeLine(0);
    draft.store.setLineQuantity(0, "3");
    answer();
    await saving;
    const steakId = server.drafts[0]!.lines[1]!.id;
    expect(draft.store.lines[0]).toMatchObject({ draftLineId: steakId, quantity: "3" });
    await draft.flush();
    expect(server.saveDraft.mock.calls[1]![1].lines).toMatchObject([
      { id: steakId, menuItemId: "offer-steak", quantity: "3" },
    ]);
  });

  it("saves three taps on Beer once, as one Beer ×3, after the edits stop", async () => {
    const draft = sync();
    await draft.load();
    for (let tap = 0; tap < 3; tap += 1) {
      draft.store.addProduct(beer, "1");
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS - 1);
    }
    expect(server.saveDraft).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(rows(draft)).toEqual(["Beer ×3"]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.saveDraft).toHaveBeenCalledWith(
      "v1",
      {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        lines: [expect.objectContaining({ menuItemId: "offer-beer", quantity: "3" })],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(draft.draftId).toBe(server.drafts[0]!.id);
    expect(draft.revision).toBe(1);
  });

  it("sends the next save with the id and revision the last one answered", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    await settle();
    draft.store.addProduct(steak, "1");
    await settle();

    expect(server.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      {
        billId: "wo-4",
        draftId: server.drafts[0]!.id,
        revision: 1,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: server.drafts[0]!.id,
          draftRevision: 1,
        },
        lines: [expect.anything(), expect.anything()],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(draft.revision).toBe(2);
  });

  it("never has two saves out: edits made while one is out go in one save after it answers", async () => {
    let answer!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    draft.store.addProduct(beer, "1");
    await settle();
    draft.store.addProduct(steak, "1");
    await settle();
    draft.store.addProduct(steak, "1");
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();

    answer();
    await settle();

    expect(server.saveDraft).toHaveBeenCalledTimes(2);
    expect(server.saveDraft.mock.calls[1]![1]).toEqual({
      billId: "wo-4",
      draftId: server.drafts[0]!.id,
      revision: 1,
      expectedEdit: {
        billId: "wo-4",
        editorVersion: 1,
        draftId: server.drafts[0]!.id,
        draftRevision: 1,
      },
      lines: [
        expect.objectContaining({ menuItemId: "offer-beer", quantity: "1" }),
        expect.objectContaining({ menuItemId: "offer-steak", quantity: "2" }),
      ],
    });
  });

  it("saves at once on a flush, and answers once every save has", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toBe("saved");

    expect(server.saveDraft).toHaveBeenCalledOnce();
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(await draft.flush()).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("keeps an edit a save did not reach unsaved, and sends it at the next flush", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce(new TypeError("offline"));
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toBe("failed");
    expect(draft.candidate?.lines[0]?.product.id).toBe("beer");
    expect(await draft.flush()).toBe("failed");
    expect(server.saveDraft).toHaveBeenCalledTimes(1);
    draft.resolveCandidate(draft.candidate!.lines);
    expect(await draft.flush()).toBe("saved");

    expect(server.saveDraft).toHaveBeenCalledTimes(2);
    expect(draft.lineIds([0])).toEqual([server.drafts[0]!.lines[0]!.id]);
  });

  it("takes the server's lines when a save merged two of the till's", async () => {
    const draft = sync();
    await draft.load();
    draft.store.loadFrom(draft.store.id, [
      { product: beer, quantity: "1", note: "cold" },
      { product: beer, quantity: "1" },
    ]);
    draft.store.setLineExtras(1, { note: "cold" });

    await draft.flush();

    expect(rows(draft)).toEqual(["Beer ×2"]);
    expect(draft.lineIds([0])).toEqual([server.drafts[0]!.lines[0]!.id]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  describe("an answer naming the same answers and picks in another order", () => {
    const answered: OrderLine = {
      product: beer,
      quantity: "1",
      options: [
        { listId: "size", labelId: "pint" },
        { listId: "glass", labelId: "cold" },
      ],
      extras: [
        { listId: "snacks", productId: "olives", name: "Olives", price: "1.00", quantity: 1 },
        { listId: "snacks", productId: "nuts", name: "Nuts", price: "1.00", quantity: 1 },
      ],
    };

    async function saveAnswered(change: (line: FreshDraftLine) => void): Promise<DraftSync> {
      const draft = sync();
      await draft.load();
      draft.store.loadFrom(draft.store.id, [structuredClone(answered)]);
      draft.store.setLineExtras(0, { note: "no ice" });
      server.saveDraft.mockImplementationOnce(async (partyId, save) => {
        const saved = structuredClone(server.save(partyId, save));
        (saved.lines[0] as FreshDraftLine).options.reverse();
        (saved.lines[0] as FreshDraftLine).extras[0]!.picks.reverse();
        change(saved.lines[0] as FreshDraftLine);
        return server.snapshot(saved);
      });
      await draft.flush();
      return draft;
    }

    it("keeps the till's own line", async () => {
      const draft = await saveAnswered(() => {});
      expect(draft.store.lines[0]!.extras).toHaveLength(2);
    });

    it("takes the server's line when a pick's count differs", async () => {
      const draft = await saveAnswered((line) => (line.extras[0]!.picks[0]!.quantity = 2));
      expect(draft.store.lines[0]!.extras).toBeUndefined();
    });
  });

  it("does not send a save once dropped, nor take an answer that lands after", async () => {
    let answer!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    draft.store.addProduct(beer, "1");
    await settle();
    draft.store.addProduct(steak, "1");
    const queued = draft.flush();

    draft.drop();
    answer();
    await settle();
    draft.store.addProduct(steak, "1");
    await settle();

    expect(await queued).toBe("failed");
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(draft.draftId).toBeNull();
    expect(await draft.flush()).toBe("failed");
  });
});

describe("DraftSync: holding saves", () => {
  const sentLines = () =>
    server.saveDraft.mock.calls.map(([, save]) =>
      save.lines.map((line) => `${line.menuItemId} ${line.id ?? "new"}`),
    );

  it("sends no save while held, then one save 400 ms after the release", async () => {
    const draft = sync();
    await draft.load();
    const { release } = draft.holdSaves(() => {})!;
    draft.store.addProduct(beer, "1");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.saveDraft).not.toHaveBeenCalled();

    release();
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS - 1);
    expect(server.saveDraft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    release();
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("flush() ends the hold, telling its holder before the save is sent, and saves at once", async () => {
    const draft = sync();
    await draft.load();
    const savesWhenEnded: number[] = [];
    const { release } = draft.holdSaves(() =>
      savesWhenEnded.push(server.saveDraft.mock.calls.length),
    )!;
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(savesWhenEnded).toEqual([0]);

    const later = draft.holdSaves(() => {})!;
    release();
    draft.store.addProduct(steak, "1");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    later.release();
    await settle();
    expect(server.saveDraft).toHaveBeenCalledTimes(2);
    expect(savesWhenEnded).toEqual([0]);
  });

  it("a command ends the hold, telling its holder before the command's save is sent", async () => {
    const draft = sync();
    await draft.load();
    const savesWhenEnded: number[] = [];
    draft.holdSaves(() => savesWhenEnded.push(server.saveDraft.mock.calls.length));
    draft.store.addProduct(beer, "1");

    const outcome = await draft.runCommand(async () => "done");
    expect(outcome).toMatchObject({ applied: "done" });
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(savesWhenEnded).toEqual([0]);
  });

  it("a place correction ends the hold, telling its holder before its save is sent", async () => {
    seed("p1", beer);
    const draft = sync();
    await draft.load();
    const savesWhenEnded: number[] = [];
    draft.holdSaves(() => savesWhenEnded.push(server.saveDraft.mock.calls.length));
    const line = draft.store.lines[0]!;

    expect(
      await draft.correctPlaces(
        new Map([[0, { ...line, place: { kind: "fire" } }]]),
        new AbortController().signal,
        () => true,
      ),
    ).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(savesWhenEnded).toEqual([0]);
  });

  it("grants no hold while a flush's save waits or is out, since that save sends a removal made meanwhile", async () => {
    const seeded = seed("p1", beer, steak);
    const draft = sync();
    await draft.load();
    const answerTimed = holdSaveAnswer();
    draft.store.setLineQuantity(0, "2");
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    const answerFlushed = holdSaveAnswer();
    const flushed = draft.flush();

    expect(draft.holdSaves(() => {})).toBeUndefined();
    draft.store.removeLine(1);
    answerTimed();
    await vi.advanceTimersByTimeAsync(0);
    expect(sentLines().at(-1)).toEqual([`offer-beer ${seeded.lines[0]!.id}`]);
    expect(draft.holdSaves(() => {})).toBeUndefined();

    answerFlushed();
    expect(await flushed).toBe("saved");
    expect(draft.holdSaves(() => {})).toBeDefined();
  });

  it("a save queued behind one still out waits for the hold, so the held removal is not sent", async () => {
    const seeded = seed("p1", beer, steak);
    const steakId = seeded.lines[1]!.id;
    const draft = sync();
    await draft.load();
    const answer = holdSaveAnswer();
    draft.store.setLineQuantity(0, "2");
    await settle();
    draft.store.setLineQuantity(0, "3");
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();

    const before = draft.store.snapshotForUndo();
    const hold = draft.holdSaves(() => {})!;
    draft.store.removeLine(1);
    expect(hold.pending).toBe(true);
    answer();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sentLines()).toEqual([[`offer-beer ${seeded.lines[0]!.id}`, `offer-steak ${steakId}`]]);

    draft.store.restoreLines(before);
    hold.release();
    await settle();
    expect(sentLines().at(-1)).toEqual([
      `offer-beer ${seeded.lines[0]!.id}`,
      `offer-steak ${steakId}`,
    ]);
    expect(hold.pending).toBe(false);
  });
});

describe("DraftSync: a refused save", () => {
  it("answers failed and says nothing when a refusal for the order's person lands after the order was dropped", async () => {
    let reject!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(
      () =>
        new Promise<never>((_resolve, fail) => {
          reject = () => fail({ code: "session.person_not_signed_in", status: 409 });
        }),
    );
    draft.store.addProduct(beer, "1");
    const queued = draft.flush();
    await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());

    draft.drop();
    reject();
    await settle();

    expect(await queued).toBe("failed");
    expect(refused).toEqual([]);
    expect(server.listDrafts).toHaveBeenCalledOnce();
  });

  it("answers that the order's person is not signed in, without saying so through onRefused", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({ code: "session.person_not_signed_in", status: 409 });
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toEqual({ refused: "session.person_not_signed_in" });

    expect(refused).toEqual([]);
    expect(rows(draft)).toEqual(["Beer ×1"]);
  });

  it("still answers that the order's person is not signed in when a newer edit of the bill arrived while the save was out, and keeps their lines through a close after it", async () => {
    let reject!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(
      () =>
        new Promise<never>((_resolve, fail) => {
          reject = () => fail({ code: "session.person_not_signed_in", status: 409 });
        }),
    );
    draft.store.addProduct(beer, "1");
    const queued = draft.flush();
    await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());

    draft.applyBillSnapshot(server.snapshot(seed("p2", steak)), draft.generation);
    expect(rows(draft)).toEqual(["Steak ×1"]);
    reject();

    expect(await queued).toEqual({ refused: "session.person_not_signed_in" });
    void draft.close();
    expect(refused).toEqual([]);
    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("re-reads the draft another device changed and shows it, never saving over it", async () => {
    const draft = sync();
    await draft.load();
    seed("p1", steak);
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toEqual({ refused: "draft.out_of_date" });

    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.draftId).toBe(server.drafts[0]!.id);
    expect(refused).toEqual(["draft.out_of_date"]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual(["offer-steak"]);
  });

  it.each(["draft.taken_over", "draft.not_found", "draft.already_submitted"])(
    "re-reads the drafts after %s and says so",
    async (code) => {
      const draft = sync();
      await draft.load();
      server.saveDraft.mockRejectedValueOnce({ code, status: 409 });
      draft.store.addProduct(beer, "1");
      const theirs = seed("p2", steak);

      expect(await draft.flush()).toEqual({ refused: code });

      expect(server.listDrafts).toHaveBeenCalledTimes(2);
      expect(draft.store.lineCount).toBe(1);
      expect(draft.candidate?.lines[0]?.product.id).toBe("beer");
      expect(draft.others.map((other) => other.id)).toEqual([theirs.id]);
      expect(refused).toEqual([code]);
    },
  );

  it("keeps editing frozen after a refused save's recovery read fails until a current read succeeds", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    server.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
    server.listDrafts.mockRejectedValueOnce(new TypeError("Offline"));

    expect(await draft.flush()).toEqual({ refused: "draft.out_of_date" });
    expect(draft.store.editsLocked).toBe(true);
    const candidate = draft.candidate!;
    expect(candidate.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    draft.resolveCandidate(candidate.lines);
    expect(draft.candidate).toBe(candidate);
    draft.store.addProduct(steak, "1");
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(await draft.flush()).toBe("failed");
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();

    expect(await draft.load()).toBe(true);
    expect(draft.candidate).toBe(candidate);
    draft.resolveCandidate(candidate.lines);
    expect(draft.candidate).toBeNull();
    expect(draft.store.editsLocked).toBe(false);
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(await draft.flush()).toBe("saved");
    expect(server.drafts[0]!.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      ["offer-beer", "1"],
    ]);
    draft.drop();
  });

  it("discarding kept lines before the next read puts the server's lines back at once", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({ code: "group.not_found", status: 409 });
    draft.store.addProduct(beer, "1");
    expect(await draft.flush()).toEqual({ refused: "group.not_found" });
    seed("p2", steak);
    expect(await draft.correctPlaces(new Map(), new AbortController().signal, () => true)).toEqual({
      refused: "draft.out_of_date",
    });
    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);

    draft.resolveCandidate(null);

    expect({
      screen: rows(draft),
      waiting: draft.ownEditWaiting,
      kept: draft.candidate,
    }).toEqual({ screen: [], waiting: false, kept: null });
    expect(await draft.load()).toBe(true);
    expect(draft.candidate).toBeNull();
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("discarding a candidate after failed recovery never saves its discarded lines on the next read", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    server.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
    server.listDrafts.mockRejectedValueOnce(new TypeError("Offline"));

    expect(await draft.flush()).toEqual({ refused: "draft.out_of_date" });
    draft.resolveCandidate(null);
    expect(draft.candidate).toBeNull();
    expect(rows(draft)).toEqual([]);
    expect(draft.store.editsLocked).toBe(true);
    expect(await draft.flush()).toBe("failed");
    expect(await draft.load()).toBe(true);
    expect(draft.store.editsLocked).toBe(false);
    await settle();
    expect(rows(draft)).toEqual([]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts).toEqual([]);

    draft.store.addProduct(steak, "1");
    expect(await draft.flush()).toBe("saved");
    expect(server.drafts[0]!.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      ["offer-steak", "1"],
    ]);
    draft.drop();
  });

  it("discarding a candidate after lost-save recovery never saves its discarded lines on the next read", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    server.saveDraft.mockRejectedValueOnce(new TypeError("Lost save answer"));
    server.listDrafts.mockRejectedValueOnce(new TypeError("Offline"));

    expect(await draft.flush()).toBe("failed");
    draft.resolveCandidate(null);
    expect(draft.candidate).toBeNull();
    expect(rows(draft)).toEqual([]);
    expect(draft.store.editsLocked).toBe(true);
    expect(await draft.flush()).toBe("failed");
    expect(await draft.load()).toBe(true);
    expect(draft.store.editsLocked).toBe(false);
    await settle();
    expect(rows(draft)).toEqual([]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts).toEqual([]);

    draft.store.addProduct(steak, "1");
    expect(await draft.flush()).toBe("saved");
    expect(server.drafts[0]!.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      ["offer-steak", "1"],
    ]);
    draft.drop();
  });

  it("discard after failed recovery restores the last confirmed saved lines without discarding that order", async () => {
    seed("p1", beer);
    const draft = sync();
    await draft.load();
    const saved = structuredClone(server.drafts);
    draft.store.setLineQuantity(0, "2");
    draft.store.addProduct(steak, "1");
    server.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
    server.listDrafts.mockRejectedValueOnce(new TypeError("Offline"));

    expect(await draft.flush()).toEqual({ refused: "draft.out_of_date" });
    expect(draft.candidate?.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Beer", "2"],
      ["Steak", "1"],
    ]);
    draft.resolveCandidate(null);
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(draft.candidate).toBeNull();
    expect(draft.store.editsLocked).toBe(true);
    expect(server.drafts).toEqual(saved);
    expect(await draft.load()).toBe(true);
    expect(draft.store.editsLocked).toBe(false);
    await settle();
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts).toEqual(saved);
    draft.drop();
  });

  it("keeps the edit unsaved after a save rejected with nothing at all", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce(undefined);
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toBe("failed");
    expect(refused).toEqual([]);
    expect(await draft.flush()).toBe("failed");
    expect(server.saveDraft).toHaveBeenCalledTimes(1);
    draft.resolveCandidate(draft.candidate!.lines);
    expect(await draft.flush()).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledTimes(2);
  });

  it("says any other refusal without reading the drafts again", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({ code: "party.not_open", status: 409 });
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toEqual({ refused: "party.not_open" });

    expect(server.listDrafts).toHaveBeenCalledOnce();
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(refused).toEqual(["party.not_open"]);
  });
});

describe("DraftSync: a save or read that does not come back", () => {
  it("sends the edits again at the next flush after a refusal that is not about the draft", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({ code: "party.not_open", status: 409 });
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toEqual({ refused: "party.not_open" });
    expect(await draft.flush()).toBe("saved");

    expect(server.saveDraft).toHaveBeenCalledTimes(2);
  });

  it("gives up on a save with no answer at its limit, and keeps the edit unsaved", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(noAnswer);
    draft.store.addProduct(beer, "1");
    let outcome: unknown;
    void draft.flush().then((value) => (outcome = value));

    await vi.advanceTimersByTimeAsync(LIMIT - 1);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toBe("failed");

    expect(await draft.flush()).toBe("failed");
    expect(server.saveDraft).toHaveBeenCalledTimes(1);
    draft.resolveCandidate(draft.candidate!.lines);
    expect(await draft.flush()).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledTimes(2);
  });

  it("answers failed when the caller's signal is cut off, and cuts the save off with it", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(noAnswer);
    draft.store.addProduct(beer, "1");
    const caller = new AbortController();
    const flushed = draft.flush(caller.signal);
    await vi.advanceTimersByTimeAsync(0);

    caller.abort();

    expect(await flushed).toBe("failed");
    const [, , options] = server.saveDraft.mock.calls[0] as unknown as [
      string,
      unknown,
      { signal: AbortSignal },
    ];
    expect(options.signal.aborted).toBe(true);
  });

  it("gives up on a read with no answer at its limit", async () => {
    const draft = sync();
    server.listDrafts.mockImplementationOnce(noAnswer);
    let read: boolean | undefined;
    void draft.load().then((value) => (read = value));

    await vi.advanceTimersByTimeAsync(LIMIT - 1);
    expect(read).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toBe(false);
  });
});

describe("DraftSync: signing out", () => {
  it("retains unsaved work at sign-out and starts no further save", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");

    const closed = draft.close();
    expect(await closed).toBe("failed");
    expect(draft.candidate?.lines[0]?.product.id).toBe("beer");
    expect(server.saveDraft).not.toHaveBeenCalled();

    draft.store.addProduct(steak, "1");
    await settle();
    expect(await draft.flush()).toBe("failed");
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("sends nothing more while a save is out, since it could go out under the next session", async () => {
    let answer!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    draft.store.addProduct(beer, "1");
    await settle();
    draft.store.addProduct(steak, "1");
    const queued = draft.flush();

    const closed = draft.close();
    const onClosed = vi.fn();
    void closed.then(onClosed);
    await Promise.resolve();
    await Promise.resolve();
    expect(onClosed).not.toHaveBeenCalled();
    expect(draft.store.editsLocked).toBe(true);
    answer();
    await closed;
    expect(onClosed).toHaveBeenCalledOnce();
    await queued;
    await settle();

    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("keeps the person's own lines, not the newer edit on screen, when signing out with a save still out", async () => {
    let reject!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(
      () =>
        new Promise<never>((_resolve, fail) => {
          reject = () => fail({ code: "draft.taken_over", status: 409 });
        }),
    );
    draft.store.addProduct(beer, "1");
    const queued = draft.flush();
    await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());

    draft.applyBillSnapshot(server.snapshot(seed("p2", steak)), draft.generation);
    expect(rows(draft)).toEqual(["Steak ×1"]);
    const closed = draft.close();

    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    reject();
    await queued;
    await closed;
    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("refuses a tap once a candidate is kept, so signing out loses no dish on screen", async () => {
    const wine = dish("wine", "Wine");
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({ code: "group.not_found", status: 409 });
    draft.store.addProduct(beer, "1");
    expect(await draft.flush()).toEqual({ refused: "group.not_found" });
    seed("p2", steak);

    expect(await draft.correctPlaces(new Map(), new AbortController().signal, () => true)).toEqual({
      refused: "draft.out_of_date",
    });
    draft.store.addProduct(wine, "1");
    await draft.close();

    expect({
      screen: rows(draft),
      kept: draft.candidate?.lines.map((line) => line.product.name),
    }).toEqual({ screen: ["Beer ×1"], kept: ["Beer"] });
  });
});

describe("DraftSync: reads and saves stop passing each other", () => {
  /** Someone else's draft on the bill that is not on screen. */
  const seedOther = (ownerId: string, ...products: TillProduct[]): Draft => {
    const theirs = seed(ownerId, ...products);
    theirs.billId = "wo-check";
    return theirs;
  };

  /** Nothing the till holds says this read took the till's own save for someone else's change. */
  const notTakenForAnotherChange = (draft: DraftSync, replacedBefore: number) => {
    expect(draft.candidate).toBeNull();
    expect(draft.store.editsLocked).toBe(false);
    expect(replaced).toBe(replacedBefore);
  };

  it("a read asked for while a save is out waits for the answer, then counts", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const release = holdSaveAnswer();
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    const shown = replaced;

    const reading = draft.load();
    await vi.advanceTimersByTimeAsync(0);

    notTakenForAnotherChange(draft, shown);
    release();
    expect(await reading).toBe(true);
    notTakenForAnotherChange(draft, shown);
    expect(draft.partyDrafts.map(({ id }) => id)).toEqual([server.drafts[0]!.id]);
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("a read that waited for saves leaves nothing waiting for an abort once it answers", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const releaseFirst = holdSaveAnswer();
    await settle();
    const listening: AbortSignal[] = [];
    const add = EventTarget.prototype.addEventListener;
    const listen = vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (
      this: EventTarget,
      type,
      ...rest
    ) {
      if (this instanceof AbortSignal && type === "abort") listening.push(this);
      add.call(this, type, ...rest);
    });
    try {
      const reading = draft.load();
      await vi.advanceTimersByTimeAsync(0);
      draft.store.addProduct(steak, "1");
      const releaseSecond = holdSaveAnswer();
      void draft.flush();
      releaseFirst();
      await vi.advanceTimersByTimeAsync(0);
      releaseSecond();

      expect(await reading).toBe(true);
      expect(listening.length).toBeGreaterThan(1);
      expect(listening.filter((signal) => !signal.aborted)).toEqual([]);
    } finally {
      listen.mockRestore();
    }
  });

  it("a save starting while a read is out makes that read not count, and a new one follows the save", async () => {
    const draft = sync();
    await draft.load();
    const answerRead = holdRead();
    const reading = draft.load();
    await vi.advanceTimersByTimeAsync(0);
    draft.store.addProduct(beer, "1");
    const release = holdSaveAnswer();
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    const shown = replaced;

    answerRead(await server.listDrafts("v1"));
    await vi.advanceTimersByTimeAsync(0);

    notTakenForAnotherChange(draft, shown);
    release();
    expect(await reading).toBe(true);
    notTakenForAnotherChange(draft, shown);
    expect(draft.partyDrafts.map(({ id }) => id)).toEqual([server.drafts[0]!.id]);
    expect(rows(draft)).toEqual(["Beer ×1"]);
  });

  it("a save starting during a take-over's wait for the saves is waited for too", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const releaseFirst = holdSaveAnswer();
    await settle();
    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    draft.store.addProduct(steak, "1");
    const releaseSecond = holdSaveAnswer();
    void draft.flush();
    // A read that goes out now answers once the server has taken the second save.
    const read = server.listDrafts.getMockImplementation()!;
    server.listDrafts.mockImplementationOnce(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return read(...args);
    });
    const shown = replaced;

    releaseFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.saveDraft).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);

    notTakenForAnotherChange(draft, shown);
    releaseSecond();
    await vi.advanceTimersByTimeAsync(100);
    expect(await outcome).toEqual({ taken: true, reloaded: true });
    notTakenForAnotherChange(draft, shown);
    expect(rows(draft)).toEqual(["Beer ×1", "Steak ×1"]);
  });

  it("stops waiting for a save with no answer at the read's own limit, and sends no read", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    server.saveDraft.mockImplementationOnce(noAnswer);
    await settle();
    const reads = server.listDrafts.mock.calls.length;
    let answered = false;

    const reading = draft.load({ limitMs: LIMIT / 5 }).finally(() => (answered = true));
    await vi.advanceTimersByTimeAsync(LIMIT / 5 - 1);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await reading).toBe(false);
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
  });

  it("the limit covers the wait and the read together", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const release = holdSaveAnswer();
    await settle();
    server.listDrafts.mockImplementationOnce(noAnswer);
    let answered = false;

    const reading = draft.load({ limitMs: LIMIT / 5 }).finally(() => (answered = true));
    await vi.advanceTimersByTimeAsync(LIMIT / 5 - 100);
    release();
    await vi.advanceTimersByTimeAsync(99);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await reading).toBe(false);
  });

  describe("a limit on the wait for a save alone", () => {
    const WAIT = LIMIT / 5;

    it("answers false at that limit with no read sent, while a save has no answer", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      server.saveDraft.mockImplementationOnce(noAnswer);
      await settle();
      const reads = server.listDrafts.mock.calls.length;
      let answered = false;

      const reading = draft.load({ waitLimitMs: WAIT }).finally(() => (answered = true));
      await vi.advanceTimersByTimeAsync(WAIT - 1);
      expect(answered).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(answered).toBe(true);
      expect(await reading).toBe(false);
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);
    });

    it("leaves a slow read a request's whole limit", async () => {
      const draft = sync();
      await draft.load();
      const read = server.listDrafts.getMockImplementation()!;
      server.listDrafts.mockImplementationOnce(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, LIMIT - 1));
        return read(...args);
      });

      const reading = draft.load({ waitLimitMs: WAIT });
      await vi.advanceTimersByTimeAsync(LIMIT - 1);

      expect(await reading).toBe(true);
    });

    it("still ends a read with no answer at a request's limit", async () => {
      const draft = sync();
      await draft.load();
      server.listDrafts.mockImplementationOnce(noAnswer);
      let answered = false;

      const reading = draft.load({ waitLimitMs: WAIT }).finally(() => (answered = true));
      await vi.advanceTimersByTimeAsync(LIMIT - 1);
      expect(answered).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(await reading).toBe(false);
    });

    it("starts again for a save that starts during a slow read", async () => {
      const draft = sync();
      await draft.load();
      const answerRead = holdRead();
      const reading = draft.load({ waitLimitMs: WAIT });
      await vi.advanceTimersByTimeAsync(0);
      draft.store.addProduct(beer, "1");
      const release = holdSaveAnswer();
      await settle();

      await vi.advanceTimersByTimeAsync(WAIT);
      answerRead(await server.listDrafts("v1"));
      await vi.advanceTimersByTimeAsync(WAIT - 1);
      release();

      expect(await reading).toBe(true);
    });
  });

  it("reads nothing once signed out during the wait, since it could go out under the next session", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const release = holdSaveAnswer();
    await settle();
    const reads = server.listDrafts.mock.calls.length;

    const reading = draft.load();
    await vi.advanceTimersByTimeAsync(0);
    const closing = draft.close();
    release();

    expect(await reading).toBe(false);
    await closing;
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
  });

  describe("while the read after a refused save has no answer", () => {
    /** Each save this refuses has been answered, and its read inside the save queue is out. */
    async function refusedWithReadOut(draft: DraftSync, refusal: unknown): Promise<void> {
      await draft.load();
      server.saveDraft.mockRejectedValueOnce(refusal);
      draft.store.addProduct(beer, "1");
      server.listDrafts.mockImplementationOnce(noAnswer);
      await settle();
      expect(server.saveDraft).toHaveBeenCalledOnce();
    }

    it.each([
      ["a refusal of the draft", { code: "draft.out_of_date", status: 409 }],
      ["no answer", new TypeError("Failed to fetch")],
    ])("a later read goes out and counts, after %s", async (_name, refusal) => {
      const draft = sync();
      await refusedWithReadOut(draft, refusal);
      const reads = server.listDrafts.mock.calls.length;

      const reading = draft.load({ limitMs: LIMIT / 5 });
      await vi.advanceTimersByTimeAsync(0);

      expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
      expect(await reading).toBe(true);
    });

    it("a read already waiting for that save goes out too, once the read is out", async () => {
      const draft = sync();
      await draft.load();
      server.saveDraft.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        throw { code: "draft.out_of_date", status: 409 };
      });
      draft.store.addProduct(beer, "1");
      server.listDrafts.mockImplementationOnce(noAnswer);
      await settle();
      const reading = draft.load({ limitMs: LIMIT / 5 });
      const before = server.listDrafts.mock.calls.length;

      await vi.advanceTimersByTimeAsync(100);

      expect(server.listDrafts).toHaveBeenCalledTimes(before + 2);
      expect(await reading).toBe(true);
    });

    it("a read still waits for a save queued behind that one", async () => {
      const draft = sync();
      await draft.load();
      server.saveDraft.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        throw { code: "draft.out_of_date", status: 409 };
      });
      draft.store.addProduct(beer, "1");
      server.listDrafts.mockImplementationOnce(noAnswer);
      void draft.flush();
      await vi.advanceTimersByTimeAsync(0);
      draft.store.addProduct(steak, "1");
      void draft.flush();
      await vi.advanceTimersByTimeAsync(100);
      const reads = server.listDrafts.mock.calls.length;

      const reading = draft.load({ limitMs: LIMIT / 5 });
      await vi.advanceTimersByTimeAsync(LIMIT / 5);

      expect(await reading).toBe(false);
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);
    });
  });

  describe("a read with a save out that could never go out", () => {
    const answersAtOnce = async (reading: Promise<boolean>, reads: number) => {
      let answer: boolean | undefined;
      void reading.then((read) => (answer = read));
      await vi.advanceTimersByTimeAsync(0);
      expect(answer).toBe(false);
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);
    };

    /** A draft with one save out, whose answer stays out until `release` is called. */
    const withSaveOut = async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      const release = holdSaveAnswer();
      await settle();
      return { draft, release, reads: server.listDrafts.mock.calls.length };
    };

    const starts: [string, (draft: DraftSync) => void][] = [
      ["a command runs", (draft) => void draft.runCommand(async () => "done")],
      [
        "the places are being corrected",
        (draft) => void draft.correctPlaces(new Map(), new AbortController().signal, () => true),
      ],
      ["signed out", (draft) => void draft.close()],
      ["dropped", (draft) => draft.drop()],
    ];

    it.each(starts)("answers false at once when asked while %s", async (_name, start) => {
      const { draft, release, reads } = await withSaveOut();
      start(draft);

      await answersAtOnce(draft.load(), reads);

      release();
      await vi.advanceTimersByTimeAsync(0);
    });

    it.each(starts)("stops waiting at once when %s", async (_name, start) => {
      const { draft, release, reads } = await withSaveOut();
      const reading = draft.load();
      await vi.advanceTimersByTimeAsync(0);
      start(draft);

      await answersAtOnce(reading, reads);

      release();
      await vi.advanceTimersByTimeAsync(0);
    });
  });

  describe("an edit waiting when a read fails", () => {
    it("is still sent after a plain read fails", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      expect(await draft.load()).toBe(false);
      expect(server.saveDraft).not.toHaveBeenCalled();
      await settle();

      expect(server.saveDraft).toHaveBeenCalledOnce();
    });

    it("is still sent after a take-over on another bill whose read fails", async () => {
      const elsewhere = seedOther("p2", steak);
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision)).toEqual({
        taken: true,
        reloaded: false,
      });
      expect(server.saveDraft).not.toHaveBeenCalled();
      await settle();

      expect(server.saveDraft).toHaveBeenCalledOnce();
    });

    it("is not sent during recovery", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      server.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await draft.flush();
      expect(server.saveDraft).toHaveBeenCalledOnce();
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      expect(await draft.load()).toBe(false);
      await settle();

      expect(server.saveDraft).toHaveBeenCalledOnce();
    });

    it("is not sent while a command runs", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      const release = holdSaveAnswer();
      await settle();
      draft.store.addProduct(steak, "1");
      const stop = new AbortController();
      const reading = draft.load({ limitMs: LIMIT, stop: stop.signal });
      await vi.advanceTimersByTimeAsync(0);
      // The command's own save is still queued behind the save that is out, so the edit is unsaved.
      const command = draft.runCommand(async () => "done");
      stop.abort();
      expect(await reading).toBe(false);
      await settle();

      // Refused, the edit stays unsaved: a save the read had armed would now send it again.
      server.saveDraft.mockRejectedValueOnce({ code: "bill.presented", status: 409 });
      release();
      expect(await command).toBe("unsaved");
      await vi.advanceTimersByTimeAsync(0);

      expect(server.saveDraft).toHaveBeenCalledTimes(2);
    });

    it("is not sent while the places are being corrected", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      const stop = new AbortController();
      server.listDrafts.mockImplementationOnce(noAnswer);
      const reading = draft.load({ limitMs: LIMIT, stop: stop.signal });
      await vi.advanceTimersByTimeAsync(0);
      const cancel = new AbortController();
      server.listDrafts.mockImplementationOnce(noAnswer);
      const correcting = draft.correctPlaces(new Map(), cancel.signal, () => true);
      await vi.advanceTimersByTimeAsync(0);

      stop.abort();
      expect(await reading).toBe(false);
      await settle();

      expect(server.saveDraft).not.toHaveBeenCalled();
      cancel.abort();
      await correcting;
    });

    it("is not sent while the store is sending", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      draft.store.sending = true;
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      expect(await draft.load()).toBe(false);
      await settle();

      expect(server.saveDraft).not.toHaveBeenCalled();
    });
  });

  describe("during a send or a correction of places, no save timer starts", () => {
    it("when a read lands during a send, and the next read after it sends the edit", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      draft.store.sending = true;

      expect(await draft.load()).toBe(true);
      await settle();
      expect(server.saveDraft).not.toHaveBeenCalled();

      draft.store.sending = false;
      expect(await draft.load()).toBe(true);
      await settle();
      expect(server.saveDraft).toHaveBeenCalledOnce();
    });

    it("when a read already out lands during a correction", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      const answerRead = holdRead();
      const reading = draft.load();
      await vi.advanceTimersByTimeAsync(0);
      const cancel = new AbortController();
      server.listDrafts.mockImplementationOnce(noAnswer);
      const correcting = draft.correctPlaces(new Map(), cancel.signal, () => true);
      await vi.advanceTimersByTimeAsync(0);

      answerRead(await server.listDrafts("v1"));
      expect(await reading).toBe(true);
      await settle();

      expect(server.saveDraft).not.toHaveBeenCalled();
      cancel.abort();
      await correcting;
    });

    it("and a save the read found waiting is not sent again when the send ends", async () => {
      const draft = sync();
      await draft.load();
      server.saveDraft.mockRejectedValueOnce({ code: "group.not_found", status: 409 });
      draft.store.addProduct(beer, "1");
      draft.store.sending = true;
      expect(await draft.flush()).toEqual({ refused: "group.not_found" });
      expect(await draft.load()).toBe(true);

      draft.store.sending = false;
      await settle();

      expect(server.saveDraft).toHaveBeenCalledOnce();
    });

    it("but an edit the store took during the send is saved once the send ends", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      await draft.flush();
      expect(server.saveDraft).toHaveBeenCalledOnce();
      draft.store.sending = true;

      draft.store.adoptLines(new Map([[0, { ...draft.store.lines[0]!, note: "Adopted" }]]));
      await settle();
      expect(server.saveDraft).toHaveBeenCalledOnce();

      draft.store.sending = false;
      await settle();
      expect(server.saveDraft).toHaveBeenCalledTimes(2);
    });

    it("but an edit waiting on a bill that reopens during the send is saved once the send ends", async () => {
      const draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
      draft.billStatus = "placed";
      draft.store.sending = true;

      draft.billStatus = "open";
      await settle();
      expect(server.saveDraft).not.toHaveBeenCalled();

      draft.store.sending = false;
      await settle();
      expect(server.saveDraft).toHaveBeenCalledOnce();
    });
  });
});

describe("DraftSync: after a submission", () => {
  it("takes the sent lines out and keeps the rest as they are, when the server kept the same", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    draft.store.addProduct(steak, "1");
    await draft.flush();
    const [sentLine, kept] = draft.store.lines;
    const answered = server.apply("v1", draft.draftId!, {
      dining: "eat_in",
      expectedEdit: draft.expectedEdit!,
      submissionId: "s1",
      expectedPartyRevision: 3,
      draftRevision: draft.revision,
      groups: [{ lineIds: draft.lineIds([0])!, release: "fire" }],
    });

    draft.submitted(answered.draft, [sentLine!], answered.edit);

    expect(draft.store.lines).toEqual([kept]);
    expect(draft.store.lines[0]).toBe(kept);
    expect(draft.revision).toBe(2);
    expect(draft.lineIds([0])).toEqual([answered.draft!.lines[0]!.id]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("empties the draft and forgets its id once every line went", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    await draft.flush();

    server.drafts = [];
    draft.submitted(null, draft.store.lines, server.edit("wo-4"));

    expect(draft.store.lineCount).toBe(0);
    expect(draft.draftId).toBeNull();
    expect(draft.revision).toBe(0);
    draft.store.addProduct(steak, "1");
    await settle();
    expect(server.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: null }),
      expect.anything(),
    );
  });

  it("shows the server's rest when it differs from the till's", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    await draft.flush();
    const rest = seed("p9", steak);

    draft.submitted(rest, [], server.edit(rest.billId));

    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.lineIds([0])).toEqual([rest.lines[0]!.id]);
  });
});

describe('DraftSync: what is not the person\'s edit raises no "edited"', () => {
  function watched() {
    const draft = sync();
    const edited = vi.fn();
    draft.store.on("edited", edited);
    return { draft, edited };
  }

  it("the first read, the save giving ids, another device's newer copy, a corrected place and the send's end", async () => {
    const { draft, edited } = watched();
    await draft.load();
    draft.store.addProduct(beer, "1");
    expect(edited).toHaveBeenCalledOnce();
    edited.mockClear();

    await settle();
    expect(draft.store.lines[0]!.draftLineId).toBeDefined();
    const [saved] = server.drafts;
    server.save("v1", {
      billId: "wo-4",
      draftId: saved!.id,
      revision: saved!.revision,
      lines: saved!.lines.map((line) => ({ ...line, quantity: "2" })),
    });
    await draft.load();
    expect(rows(draft)).toEqual(["Beer ×2"]);
    const place = { kind: "new", slot: 1 } as const;
    const moved = new Map([[0, { ...draft.store.lines[0]!, place }]]);
    expect(await draft.correctPlaces(moved, new AbortController().signal, () => true)).toBe(
      "saved",
    );
    expect(draft.store.lines[0]!.place).toEqual(place);

    server.drafts = [];
    draft.submitted(null, draft.store.lines, server.edit("wo-4"));
    expect(draft.store.lineCount).toBe(0);
    expect(edited).not.toHaveBeenCalled();
  });

  it("a take-over", async () => {
    const theirs = seed("p2", steak);
    const { draft, edited } = watched();
    await draft.load();
    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(edited).not.toHaveBeenCalled();
  });
});

describe("DraftSync: a party's draft store", () => {
  it.each<Pick<FreshDraftLine, "slot" | "joinGroupId" | "afterGroupId" | "releaseOverride">>([
    { slot: 2, joinGroupId: null, afterGroupId: null },
    { slot: 0, joinGroupId: "g3", afterGroupId: null },
    { slot: 1, joinGroupId: null, afterGroupId: "g3" },
    { slot: 1, joinGroupId: null, afterGroupId: null, releaseOverride: "hold" },
  ])(
    "takes a save's changed placement %j instead of keeping a different arrangement",
    async (wire) => {
      const draft = new DraftSync({
        api: server,
        partyId: "v1",
        billId: "wo-4",
        personId: "p1",
        rebuild: (lines) => lines.map((line) => fromDraftLine(line, new Map())),
        onRefused: (code) => refused.push(code),
        requestLimitMs: LIMIT,
      });
      await draft.load();
      draft.store.placer = () => ({
        place: {
          kind: "new",
          slot: 1,
          ...(wire.releaseOverride === undefined ? {} : { releaseOverride: "fire" }),
        },
      });
      draft.store.addProduct(steak, "1");
      server.saveDraft.mockImplementationOnce(async (party, input) => {
        const result = server.save(party, input);
        return server.snapshot({
          ...result,
          lines: result.lines.map((line) => ({ ...line, ...wire })),
        });
      });
      expect(await draft.flush()).toBe("saved");
      expect(draft.store.lines[0]!.place).toEqual(
        wire.joinGroupId === null
          ? {
              kind: "new",
              slot: wire.slot,
              ...(wire.afterGroupId === null ? {} : { afterGroupId: wire.afterGroupId }),
              ...(wire.releaseOverride === undefined
                ? {}
                : { releaseOverride: wire.releaseOverride }),
            }
          : { kind: "join", groupId: "g3" },
      );
      expect(refused).toEqual([]);
      draft.drop();
    },
  );

  it("keeps line identity when the saved arrangement matches", async () => {
    const draft = sync();
    await draft.load();
    draft.store.placer = () => ({ place: { kind: "new", slot: 2, afterGroupId: "g3" } });
    draft.store.addProduct(steak, "1");
    const line = draft.store.lines[0];
    expect(await draft.flush()).toBe("saved");
    expect(draft.store.lines[0]).toBe(line);
    expect(server.drafts[0]!.lines[0]).toMatchObject({
      slot: 2,
      joinGroupId: null,
      afterGroupId: "g3",
    });
    draft.drop();
  });

  it("shifts other groups when changing a line's course inserts an earlier slot", () => {
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product: steak, quantity: "1", place: { kind: "new", slot: 1 } },
      { product: beer, quantity: "1", place: { kind: "fire" } },
    ]);
    store.placer = () => ({ place: { kind: "new", slot: 1 }, shift: { from: 1 } });
    store.setLineCourse(1, "mains");
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2 },
      { kind: "new", slot: 1 },
    ]);
  });

  it("places additions by their effective course and merges only matching places", () => {
    const store = new DraftStore();
    let place: Place = { kind: "new", slot: 1 };
    const courses: (string | null)[] = [];
    store.placer = (courseId) => {
      courses.push(courseId);
      return { place };
    };
    store.addProduct({ ...steak, courseId: "mains" }, "1");
    store.addProduct({ ...steak, courseId: "mains" }, "2");
    place = { kind: "fire" };
    store.addProduct({ ...steak, courseId: "mains" }, "1");
    expect(store.lines.map((line) => ({ quantity: line.quantity, place: line.place }))).toEqual([
      { quantity: "3", place: { kind: "new", slot: 1 } },
      { quantity: "1", place: { kind: "fire" } },
    ]);
    expect(courses).toEqual(["mains", "mains", "mains"]);
  });

  it("shifts existing slots before adding a line without merging into the displaced slot", () => {
    const store = new DraftStore();
    store.loadFrom("draft", [{ product: steak, quantity: "1", place: { kind: "new", slot: 1 } }]);
    const changed = vi.fn();
    store.subscribe(changed);
    store.placer = () => ({ place: { kind: "new", slot: 1 }, shift: { from: 1 } });
    store.addMerging(steak, "1");
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2 },
      { kind: "new", slot: 1 },
    ]);
    expect(store.lines.map((line) => line.quantity)).toEqual(["1", "1"]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("re-places only the changed course, excluding that line from the placement context", () => {
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product: { ...steak, courseId: "mains" }, quantity: "1", place: { kind: "new", slot: 1 } },
      { product: beer, quantity: "1", place: { kind: "fire" } },
    ]);
    const calls: unknown[] = [];
    store.placer = (courseId, exceptIndex) => {
      calls.push([courseId, exceptIndex]);
      return { place: { kind: "join", groupId: "g3" } };
    };
    const changed = vi.fn();
    store.subscribe(changed);
    store.setLineCourse(0, "desserts");
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "join", groupId: "g3" },
      { kind: "fire" },
    ]);
    expect(calls).toEqual([["desserts", 0]]);
    expect(changed).toHaveBeenCalledOnce();
    store.setLineCourse(0, undefined);
    expect(calls).toEqual([
      ["desserts", 0],
      ["mains", 0],
    ]);
    expect(store.lines[0]!.courseId).toBeUndefined();
  });

  it("leaves an unseated store's additions unplaced", () => {
    const store = new DraftStore();
    store.addProduct(steak, "1");
    expect(store.lines[0]).not.toHaveProperty("place");
  });

  it("adds a tap into the line ordering the same thing", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    draft.store.addProduct(steak, "1");
    draft.store.addProduct(beer, "2");
    expect(rows(draft)).toEqual(["Beer ×3", "Steak ×1"]);
  });
});

describe("DraftSync: taking over another person's draft", () => {
  it("takes the draft over as the person's own, under its id and the answered revision", async () => {
    const theirs = structuredClone(seed("p2", steak));
    const draft = sync();
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");

    expect(server.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      theirs.id,
      {
        revision: theirs.revision,
        expectedEdit: {
          billId: "wo-4",
          editorVersion: 1,
          draftId: theirs.id,
          draftRevision: theirs.revision,
        },
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.draftId).toBe(theirs.id);
    expect(draft.revision).toBe(theirs.revision + 1);
    expect(draft.others).toEqual([]);
    expect(server.saveDraft).not.toHaveBeenCalled();
    draft.store.addProduct(beer, "1");
    await settle();
    expect(server.saveDraft).toHaveBeenLastCalledWith(
      "v1",
      expect.objectContaining({ draftId: theirs.id, revision: theirs.revision + 1 }),
      expect.anything(),
    );
    expect(refused).toEqual([]);
  });

  it("takes only the saved bill outbox and retains the losing local edit separately", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const theirs = seed("p2", steak);
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");

    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    const own = server.drafts.find((each) => each.ownerId === "p1")!;
    expect(draft.draftId).toBe(own.id);
    expect(draft.draftId).toBe(theirs.id);
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.lineIds([0])).toEqual(own.lines.map((line) => line.id));
    expect(draft.others).toEqual([]);
  });

  it("keeps the other people's drafts it did not take", async () => {
    const theirs = seed("p2", steak);
    const another = seed("p3", beer);
    another.billId = "wo-check";
    const draft = sync();
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");

    expect(draft.others).toEqual([]);
    expect(server.drafts.find((row) => row.id === another.id)).toEqual(another);
  });

  it("takeover sends no preparatory save even when saving would fail", async () => {
    const draft = sync();
    await draft.load();
    server.saveDraft.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    draft.store.addProduct(beer, "1");
    const theirs = seed("p2", steak);
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toBe("taken");

    expect(server.takeOverDraft).toHaveBeenCalledOnce();
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.candidate?.lines[0]?.product.id).toBe("beer");
    expect(draft.store.editsLocked).toBe(true);
  });

  it("a refused takeover preserves the saved editor and local candidate", async () => {
    const draft = sync();
    await draft.load();
    server.takeOverDraft.mockRejectedValueOnce({ code: "party.not_open", status: 409 });
    draft.store.addProduct(beer, "1");
    const theirs = seed("p2", steak);
    await draft.load();

    expect(await draft.takeOver(theirs.id, theirs.revision)).toEqual({ refused: "party.not_open" });

    expect(server.takeOverDraft).toHaveBeenCalledOnce();
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(draft.candidate?.lines[0]?.product.id).toBe("beer");
    expect(draft.edit?.editorId).toBe("p2");
  });

  it("reads the drafts again, and sends nothing more, when the draft moved on since it was read", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;

    expect(await draft.takeOver(theirs.id, theirs.revision - 1)).toEqual({
      refused: "draft.out_of_date",
    });

    expect(server.takeOverDraft).toHaveBeenCalledOnce();
    expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
    expect(draft.others.map((other) => other.ownerId)).toEqual(["p2"]);
    expect(draft.draftId).toBe(theirs.id);
    expect(rows(draft)).toEqual(["Steak ×1"]);
    await settle();
    expect(server.takeOverDraft).toHaveBeenCalledOnce();
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("sends the confirmed edit when a newer snapshot arrives before take-over sends", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    const confirmed = draft.expectedEdit!;
    const outcome = draft.takeOver(theirs.id, theirs.revision, confirmed);
    theirs.revision++;
    draft.applyBillSnapshot(server.snapshot(theirs), draft.generation);
    expect(draft.expectedEdit?.draftRevision).toBe(theirs.revision);

    expect(await outcome).toEqual({ refused: "draft.out_of_date" });
    expect(server.takeOverDraft.mock.calls[0]?.[2]).toMatchObject({
      revision: confirmed.draftRevision,
      expectedEdit: confirmed,
    });
  });

  it("reads the drafts again when the take-over got no answer by its limit", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    server.takeOverDraft.mockImplementationOnce(noAnswer);
    const reads = server.listDrafts.mock.calls.length;

    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.advanceTimersByTimeAsync(LIMIT);

    expect(await outcome).toBe("failed");
    expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
    expect(server.takeOverDraft).toHaveBeenCalledOnce();
  });

  it("takes no answer, and reads nothing, once dropped while the take-over was out", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );
    const reads = server.listDrafts.mock.calls.length;

    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.advanceTimersByTimeAsync(0);
    draft.drop();
    answer(server.snapshot(server.takeOver("v1", theirs.id, theirs.revision)));

    expect(await outcome).toBe("failed");
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.draftId).toBe(theirs.id);
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
  });

  it("reads nothing again for a refusal answering once dropped", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    let refuse!: (error: unknown) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((_resolve, reject) => (refuse = reject)),
    );
    const reads = server.listDrafts.mock.calls.length;

    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.advanceTimersByTimeAsync(0);
    draft.drop();
    refuse({ code: "draft.out_of_date", status: 409 });

    expect(await outcome).toBe("failed");
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
  });

  it("takes no edit while the take-over is out, so none is lost to the answer", async () => {
    const theirs = structuredClone(seed("p2", steak));
    const draft = sync();
    await draft.load();
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );

    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.store.sending).toBe(true);
    draft.store.addProduct(beer, "1");
    answer(server.snapshot(server.takeOver("v1", theirs.id, theirs.revision)));

    expect(await outcome).toBe("taken");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(draft.store.sending).toBe(false);
    draft.store.addProduct(beer, "1");
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
  });

  it("leaves a send's lock in place when a take-over ends during it", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    draft.store.sending = true;

    await draft.takeOver(theirs.id, theirs.revision);

    expect(draft.store.sending).toBe(true);
  });

  it("passes the new owner's name on with a save refused as taken over", async () => {
    const names: (string | undefined)[] = [];
    const draft = new DraftSync({
      api: server,
      partyId: "v1",
      billId: "wo-4",
      personId: "p1",
      rebuild,
      onRefused: (_code, ownerName) => names.push(ownerName),
      requestLimitMs: LIMIT,
    });
    await draft.load();
    server.saveDraft.mockRejectedValueOnce({
      code: "draft.taken_over",
      status: 409,
      ownerId: "p2",
      ownerName: "Sam",
    });
    draft.store.addProduct(beer, "1");

    expect(await draft.flush()).toEqual({ refused: "draft.taken_over", ownerName: "Sam" });
    expect(names).toEqual(["Sam"]);
  });
});

describe("A803 split: taking over the unsent dishes of a bill not on screen", () => {
  /** Someone else's draft on the bill that is not on screen. */
  const seedOther = (ownerId: string, ...products: TillProduct[]): Draft => {
    const theirs = seed(ownerId, ...products);
    theirs.billId = "wo-check";
    return theirs;
  };

  /** The next take-over stays out until `answer` is called with what it is to say. */
  const holdTakeOver = () => {
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );
    return (value: BillDraftSnapshot) => answer(value);
  };

  it("A803 split: partyDrafts holds the last read's drafts of every bill and each read replaces it", async () => {
    const onScreen = seed("p1", beer);
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    expect(draft.partyDrafts).toEqual([]);

    await draft.load();
    expect(draft.partyDrafts.map(({ id, billId }) => [id, billId])).toEqual([
      [onScreen.id, "wo-4"],
      [elsewhere.id, "wo-check"],
    ]);

    server.drafts.splice(server.drafts.indexOf(elsewhere), 1);
    await draft.load();
    expect(draft.partyDrafts.map(({ id }) => id)).toEqual([onScreen.id]);
  });

  it("A803 split: takeOver writes partyDrafts, so the panel's row goes on its answer", async () => {
    const onScreen = seed("p2", steak);
    const draft = sync();
    await draft.load();
    expect(draft.partyDrafts.find(({ id }) => id === onScreen.id)?.ownerId).toBe("p2");

    expect(await draft.takeOver(onScreen.id, onScreen.revision)).toBe("taken");

    expect(draft.partyDrafts.find(({ billId }) => billId === "wo-4")?.ownerId).toBe("p1");
  });

  it("A803 split: a take-over answered while a read overlapped it answers taken and shows the taken order", async () => {
    const onScreen = seed("p2", steak);
    const draft = sync();
    await draft.load();
    const answer = holdTakeOver();

    const outcome = draft.takeOver(onScreen.id, onScreen.revision);
    await vi.advanceTimersByTimeAsync(0);
    await draft.load();
    answer(server.snapshot(server.takeOver("v1", onScreen.id, onScreen.revision)));

    expect(await outcome).toBe("taken");
    expect(draft.edit?.editorId).toBe("p1");
    expect(draft.others).toEqual([]);
  });

  it("A803 split: a take-over refused after it was dropped still answers failed, overlap or not", async () => {
    const onScreen = seed("p2", steak);
    const draft = sync();
    await draft.load();
    const answer = holdTakeOver();

    const outcome = draft.takeOver(onScreen.id, onScreen.revision);
    await vi.advanceTimersByTimeAsync(0);
    await draft.load();
    draft.drop();
    answer(server.snapshot(server.takeOver("v1", onScreen.id, onScreen.revision)));

    expect(await outcome).toBe("failed");
  });

  it("a take-over refused while a read overlapped it answers failed, locks nothing and reads no more", async () => {
    const onScreen = seed("p2", steak);
    const draft = sync();
    await draft.load();
    expect(draft.store.editsLocked).toBe(true);
    let refuse!: (error: unknown) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((_resolve, reject) => (refuse = reject)),
    );

    const outcome = draft.takeOver(onScreen.id, onScreen.revision);
    await vi.advanceTimersByTimeAsync(0);
    server.drafts.splice(server.drafts.indexOf(onScreen), 1);
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;
    refuse({ code: "draft.out_of_date", status: 409 });

    expect(await outcome).toBe("failed");
    expect(draft.store.editsLocked).toBe(false);
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
  });

  it("A803 split: a read that fails keeps the last read's drafts", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();

    server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await draft.load();

    expect(draft.partyDrafts.map(({ id }) => id)).toEqual([elsewhere.id]);
  });

  it("A803 split: sends that bill's own edit and reads, leaving the bill on screen as it was", async () => {
    const elsewhere = seedOther("p3", steak);
    const revision = elsewhere.revision;
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const onScreen = seed("p2", steak, beer);
    await draft.load();
    const candidate = structuredClone(draft.candidate);
    const others = structuredClone(draft.others);
    const lines = rows(draft);
    const edit = draft.edit;
    expect(candidate?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(others.map((other) => other.id)).toEqual([onScreen.id]);
    const reads = server.listDrafts.mock.calls.length;

    expect(await draft.takeOverOn("wo-check", elsewhere.id, revision)).toEqual({
      taken: true,
      reloaded: true,
    });

    expect(server.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v1",
      elsewhere.id,
      {
        revision,
        expectedEdit: {
          billId: "wo-check",
          editorVersion: 1,
          draftId: elsewhere.id,
          draftRevision: revision,
        },
        submissionId: expect.any(String),
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
    expect(draft.partyDrafts.find((row) => row.id === elsewhere.id)?.ownerId).toBe("p1");
    expect(draft.expectedEditFor("wo-check")?.draftRevision).toBe(revision + 1);
    expect(rows(draft)).toEqual(lines);
    expect(draft.candidate).toEqual(candidate);
    expect(draft.others).toEqual(others);
    expect(draft.edit).toEqual(edit);
    expect(server.saveDraft).not.toHaveBeenCalled();
    expect(refused).toEqual([]);
  });

  it("A803 split: each take-over carries a submission id of its own", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();

    await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision - 1);
    await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);

    const [first, second] = server.takeOverDraft.mock.calls.map((call) => call[2].submissionId);
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(first).not.toBe(second);
  });

  it("A803 split: an edit waiting on the bill on screen stays, stays editable, and is still saved", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );

    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.store.sending).toBe(false);
    expect(draft.store.editsLocked).toBe(false);
    answer(server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision)));

    expect(await outcome).toEqual({ taken: true, reloaded: true });
    expect(rows(draft)).toEqual(["Beer ×1"]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.saveDraft.mock.calls[0]![1]).toMatchObject({ billId: "wo-4" });
  });

  it("A803 split: a refusal answers its code, reads again and locks nothing on the bill on screen", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;
    // The read fails too, so a lock taken for the refusal would be left standing.
    server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision - 1)).toEqual({
      refused: "draft.out_of_date",
    });

    expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
    expect(draft.store.editsLocked).toBe(false);
    draft.store.addProduct(beer, "1");
    expect(await draft.flush()).toBe("saved");
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(rows(draft)).toEqual(["Beer ×1"]);
  });

  it("A803 split: a refused take-over shows the read it took afterwards", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    const stale = elsewhere.revision - 1;
    server.personId = "p3";
    server.takeOver("v1", elsewhere.id, elsewhere.revision);
    server.personId = "p1";

    expect(await draft.takeOverOn("wo-check", elsewhere.id, stale)).toEqual({
      refused: "draft.out_of_date",
    });

    expect(draft.partyDrafts.find((row) => row.id === elsewhere.id)?.ownerId).toBe("p3");
  });

  it("A803 split: no answer by its limit answers failed, reads again and locks nothing", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    server.takeOverDraft.mockImplementationOnce(noAnswer);
    const reads = server.listDrafts.mock.calls.length;

    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(LIMIT);

    expect(await outcome).toBe("failed");
    expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
    expect(draft.store.editsLocked).toBe(false);
  });

  it("A803 split: a bill on screen that is paid does not stop a take-over on another bill", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    draft.billStatus = "settled";

    expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision)).toEqual({
      taken: true,
      reloaded: true,
    });
  });

  /** The till holds the server's state for the bill, and pressing the row again is not refused. */
  const recordsTheTakeOver = async (draft: DraftSync, draftId: string): Promise<void> => {
    const row = draft.partyDrafts.find((row) => row.id === draftId)!;
    const recorded = draft.expectedEditFor("wo-check");
    expect(await draft.takeOverOn("wo-check", draftId, row.revision)).toMatchObject({
      taken: true,
    });
    expect(row.ownerId).toBe("p1");
    const { billId, editorVersion, draftRevision } = server.edit("wo-check");
    expect(recorded).toEqual({ billId, editorVersion, draftId, draftRevision });
  };

  describe("A803 split: taken holds whether or not the read counts", () => {
    let elsewhere: Draft;
    let draft: DraftSync;

    beforeEach(async () => {
      elsewhere = seedOther("p2", steak);
      draft = sync();
      await draft.load();
    });

    it("when the read fails", async () => {
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision)).toEqual({
        taken: true,
        reloaded: false,
      });

      await recordsTheTakeOver(draft, elsewhere.id);
    });

    it("when a command stops at its save during the read, which goes round again and counts", async () => {
      draft.store.addProduct(beer, "1");
      const answerRead = holdRead();
      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
      await vi.advanceTimersByTimeAsync(0);
      server.saveDraft.mockRejectedValueOnce({ code: "bill.presented", status: 409 });

      expect(await draft.runCommand(async () => "done")).toBe("unsaved");
      answerRead(await server.listDrafts("v1"));

      expect(await outcome).toEqual({ taken: true, reloaded: true });
      await recordsTheTakeOver(draft, elsewhere.id);
    });

    it("when the places are being corrected, which declines the read", async () => {
      const answer = holdTakeOver();
      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
      await vi.advanceTimersByTimeAsync(0);
      const cancel = new AbortController();
      server.listDrafts.mockImplementationOnce(noAnswer);
      const correcting = draft.correctPlaces(new Map(), cancel.signal, () => true);
      await vi.advanceTimersByTimeAsync(0);
      const reads = server.listDrafts.mock.calls.length;

      answer(server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision)));

      expect(await outcome).toEqual({ taken: true, reloaded: false });
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);
      cancel.abort();
      await correcting;
      await recordsTheTakeOver(draft, elsewhere.id);
    });

    it("when a save on the bill on screen starts during the read, which goes round again and counts", async () => {
      const older = await server.listDrafts("v1");
      const answerRead = holdRead();
      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
      await vi.advanceTimersByTimeAsync(0);
      draft.store.addProduct(beer, "1");
      expect(await draft.flush()).toBe("saved");

      answerRead(older);

      expect(await outcome).toEqual({ taken: true, reloaded: true });
      await recordsTheTakeOver(draft, elsewhere.id);
    });

    it("when a command's read that started earlier answers afterwards with the old owner", async () => {
      const older = await server.listDrafts("v1");
      const answer = holdTakeOver();
      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
      await vi.advanceTimersByTimeAsync(0);
      const answerRead = holdRead();
      const command = draft.runCommand(async () => "done");
      await vi.advanceTimersByTimeAsync(0);

      answer(server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision)));
      expect(await outcome).toEqual({ taken: true, reloaded: false });
      answerRead(older);
      await command;

      await recordsTheTakeOver(draft, elsewhere.id);
    });

    it("but an answer older than what a read has shown since is not recorded", async () => {
      const older = server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision));
      server.personId = "p3";
      server.takeOver("v1", elsewhere.id, elsewhere.revision);
      server.personId = "p1";
      const answer = holdTakeOver();
      const outcome = draft.takeOverOn("wo-check", elsewhere.id, older.draft!.revision);
      await vi.advanceTimersByTimeAsync(0);
      await draft.load();
      const shown = draft.expectedEditFor("wo-check");
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      answer(older);

      expect(await outcome).toEqual({ taken: true, reloaded: false });
      expect(draft.partyDrafts.find((row) => row.id === elsewhere.id)?.ownerId).toBe("p3");
      expect(draft.expectedEditFor("wo-check")).toEqual(shown);
    });

    it("and an answer holding no draft takes the row away", async () => {
      server.takeOverDraft.mockResolvedValueOnce(server.snapshot(null, "wo-check"));
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);

      expect(draft.partyDrafts.map(({ id }) => id)).not.toContain(elsewhere.id);
    });
  });

  describe("A803 split: the read waits for a save that is out", () => {
    let elsewhere: Draft;
    let draft: DraftSync;

    beforeEach(async () => {
      elsewhere = seedOther("p2", steak);
      draft = sync();
      await draft.load();
      draft.store.addProduct(beer, "1");
    });

    it.each([
      ["answered", 0, { taken: true, reloaded: true }],
      ["refused", -1, { refused: "draft.out_of_date" }],
    ])("after the take-over is %s", async (_name, behind, expected) => {
      const release = holdSaveAnswer();
      await settle();
      draft.store.addProduct(steak, "1");
      const reads = server.listDrafts.mock.calls.length;

      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision + behind);
      await vi.advanceTimersByTimeAsync(0);
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);

      release();
      expect(await outcome).toEqual(expected);
      await settle();

      expect(server.listDrafts).toHaveBeenCalledTimes(reads + 1);
      expect(draft.candidate).toBeNull();
      expect(draft.store.editsLocked).toBe(false);
      expect(rows(draft)).toEqual(["Beer ×1", "Steak ×1"]);
      expect(server.saveDraft).toHaveBeenCalledTimes(2);
      const onScreen = server.drafts.find((row) => row.billId === "wo-4");
      expect(onScreen?.lines).toHaveLength(2);
    });

    it("and reads nothing once dropped during that wait", async () => {
      const release = holdSaveAnswer();
      await settle();
      const reads = server.listDrafts.mock.calls.length;

      const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
      await vi.advanceTimersByTimeAsync(0);
      draft.drop();
      release();

      expect(await outcome).toBe("failed");
      expect(server.listDrafts).toHaveBeenCalledTimes(reads);
    });
  });

  describe("A803 split: sends nothing and answers failed", () => {
    let elsewhere: Draft;
    let draft: DraftSync;

    beforeEach(async () => {
      elsewhere = seedOther("p2", steak);
      draft = sync();
      await draft.load();
    });

    const refusedOutright = async () => {
      expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision)).toBe("failed");
      expect(server.takeOverDraft).not.toHaveBeenCalled();
    };

    it("while a send is out", async () => {
      draft.store.sending = true;
      await refusedOutright();
    });

    it("while a command is out", async () => {
      const command = draft.runCommand(noAnswer);
      await vi.advanceTimersByTimeAsync(0);
      await refusedOutright();
      draft.drop();
      await command;
    });

    it("while the places are being corrected", async () => {
      server.listDrafts.mockImplementationOnce(() => new Promise<never>(() => {}));
      void draft.correctPlaces(new Map(), new AbortController().signal, () => true);
      await vi.advanceTimersByTimeAsync(0);
      await refusedOutright();
    });

    it("while the bill on screen waits for a read to recover", async () => {
      server.takeOverDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
      server.listDrafts.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await draft.takeOver(elsewhere.id, elsewhere.revision);
      server.takeOverDraft.mockClear();
      await refusedOutright();
    });

    it("once closed", async () => {
      await draft.close();
      await refusedOutright();
    });

    it("once dropped", async () => {
      draft.drop();
      await refusedOutright();
    });

    it("for a bill the last read did not name", async () => {
      expect(await draft.takeOverOn("wo-unknown", elsewhere.id, elsewhere.revision)).toBe("failed");
      expect(server.takeOverDraft).not.toHaveBeenCalled();
    });
  });

  it("A803 split: a read answering after the sync was dropped changes nothing", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    let answer!: (value: { drafts: Draft[]; billEdits: BillDraftSnapshot["edit"][] }) => void;
    server.listDrafts.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));

    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    const before = structuredClone(draft.partyDrafts);
    const edit = draft.expectedEditFor("wo-check");
    draft.drop();
    server.personId = "p3";
    server.takeOver("v1", elsewhere.id, elsewhere.revision);
    server.personId = "p1";
    answer({
      drafts: structuredClone(server.drafts),
      billEdits: ["wo-4", "wo-check"].map((id) => server.edit(id)),
    });

    expect(await outcome).toBe("failed");
    expect(draft.partyDrafts).toEqual(before);
    expect(draft.expectedEditFor("wo-check")).toEqual(edit);
  });

  it("A803 split: reads nothing once dropped while the take-over was out, answered or refused", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );
    const reads = server.listDrafts.mock.calls.length;
    const taken = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    draft.drop();
    answer(server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision)));
    expect(await taken).toBe("failed");
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);

    const second = sync();
    await second.load();
    let refuse!: (error: unknown) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((_resolve, reject) => (refuse = reject)),
    );
    const secondReads = server.listDrafts.mock.calls.length;
    const refusedTake = second.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    second.drop();
    refuse({ code: "draft.out_of_date", status: 409 });
    expect(await refusedTake).toBe("failed");
    expect(server.listDrafts).toHaveBeenCalledTimes(secondReads);
  });

  it("A803 split: leaves the read to a command that started while the take-over was out", async () => {
    const elsewhere = seedOther("p2", steak);
    const draft = sync();
    await draft.load();
    let answer!: (value: BillDraftSnapshot) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<BillDraftSnapshot>((resolve) => (answer = resolve)),
    );
    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.advanceTimersByTimeAsync(0);
    let finishCommand!: (value: string) => void;
    const command = draft.runCommand(
      () => new Promise<string>((resolve) => (finishCommand = resolve)),
    );
    await vi.advanceTimersByTimeAsync(0);
    const reads = server.listDrafts.mock.calls.length;

    answer(server.snapshot(server.takeOver("v1", elsewhere.id, elsewhere.revision)));

    expect(await outcome).toEqual({ taken: true, reloaded: false });
    expect(server.listDrafts).toHaveBeenCalledTimes(reads);
    finishCommand("done");
    expect(await command).toEqual({ applied: "done", reloaded: true });
    expect(draft.partyDrafts.find((row) => row.id === elsewhere.id)?.ownerId).toBe("p1");
  });
});

describe("DraftSync: what the server says about each line", () => {
  const flags = (draft: DraftSync) => draft.store.lines.map((line) => line.unavailableOnServer);

  it("takes the server's flag onto the till's own lines from a save answer that matches them", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    const [tapped] = draft.store.lines;
    server.unavailable.add("offer-beer");

    await draft.flush();

    expect(draft.store.lines[0]).toBe(tapped);
    expect(flags(draft)).toEqual([true]);
    server.unavailable.clear();
    draft.store.addProduct(steak, "1");
    await draft.flush();
    expect(flags(draft)).toEqual([undefined, undefined]);
    await settle();
    expect(server.saveDraft).toHaveBeenCalledTimes(2);
  });

  it("takes the flag from a submission's answer onto the lines it keeps", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    draft.store.addProduct(steak, "1");
    await draft.flush();
    const [sentLine] = draft.store.lines;
    server.unavailable.add("offer-steak");
    const answered = server.apply("v1", draft.draftId!, {
      dining: "eat_in",
      expectedEdit: draft.expectedEdit!,
      submissionId: "s1",
      expectedPartyRevision: 3,
      draftRevision: draft.revision,
      groups: [{ lineIds: draft.lineIds([0])!, release: "fire" }],
    });

    draft.submitted(answered.draft, [sentLine!], answered.edit);

    expect(flags(draft)).toEqual([true]);
  });

  it("says when the server's draft has replaced what the store held, and not when a save matched it", async () => {
    seed("p1", beer);
    const draft = sync();
    await draft.load();
    expect(replaced).toBe(1);

    draft.store.addProduct(steak, "1");
    await draft.flush();
    expect(replaced).toBe(1);
  });

  it("shows lines re-priced by position without saving them, and keeps an unsaved edit to save", async () => {
    seed("p1", beer);
    const draft = sync();
    await draft.load();
    const [shown] = draft.store.lines;
    const repriced = (price: string) =>
      new Map([[0, { product: { ...beer, unitPrice: price }, quantity: "1" }]]);

    draft.reshow(repriced("3.50"));
    draft.reshow(new Map());
    await settle();
    expect(draft.store.lines[0]).toBe(shown);
    expect(draft.store.lines[0]!.product.unitPrice).toBe("3.50");
    expect(server.saveDraft).not.toHaveBeenCalled();

    draft.store.addProduct(steak, "1");
    draft.reshow(repriced("4.00"));
    await settle();
    expect(server.saveDraft).toHaveBeenCalledOnce();
    expect(server.drafts[0]!.lines.map((line) => line.menuItemId)).toEqual([
      "offer-beer",
      "offer-steak",
    ]);
  });

  it("says whether a save is out", async () => {
    let answer!: () => void;
    const draft = sync();
    await draft.load();
    server.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    draft.store.addProduct(beer, "1");
    expect(draft.saving).toBe(false);
    await settle();
    expect(draft.saving).toBe(true);

    answer();
    await settle();
    expect(draft.saving).toBe(false);
  });
});

describe("pause", () => {
  it("settles at once for a signal already aborted", async () => {
    const settled = vi.fn();
    void pause(AbortSignal.abort()).then(settled);
    await Promise.resolve();
    await Promise.resolve();

    expect(settled).toHaveBeenCalledOnce();
  });

  it("settles after its time, or as soon as the signal aborts", async () => {
    const timed = vi.fn();
    const cut = vi.fn();
    const abort = new AbortController();
    void pause(new AbortController().signal, 20).then(timed);
    void pause(abort.signal, 60_000).then(cut);

    abort.abort();
    await vi.advanceTimersByTimeAsync(19);
    expect(cut).toHaveBeenCalledOnce();
    expect(timed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(timed).toHaveBeenCalledOnce();
  });
});

describe("resendUnanswered", () => {
  const noAnswer = new TypeError("Failed to fetch");
  const unanswered = () =>
    vi.fn<(signal: AbortSignal) => Promise<string>>(() => Promise.reject(noAnswer));
  const outcome = (sent: Promise<string>) => sent.catch((error: unknown) => error);

  it("sends again after each pause while there is no answer, up to its retries, then gives up", async () => {
    const send = unanswered();
    const settled = outcome(resendUnanswered(send, new AbortController().signal, () => true));

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS - 1);
    expect(send).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(send).toHaveBeenCalledTimes(SUBMIT_RETRIES + 1);
    expect(await settled).toBe(noAnswer);
  });

  it("sends nothing more once the session it was sent for has ended", async () => {
    const send = unanswered();
    let live = true;
    const settled = outcome(resendUnanswered(send, new AbortController().signal, () => live));

    live = false;
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(send).toHaveBeenCalledOnce();
    expect(await settled).toBe(noAnswer);
  });

  it("sends nothing more once its signal ends the wait", async () => {
    const send = unanswered();
    const limit = new AbortController();
    const settled = outcome(resendUnanswered(send, limit.signal, () => true));

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS - 1);
    limit.abort();
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(send).toHaveBeenCalledOnce();
    expect(await settled).toBe(noAnswer);
  });

  it("returns the first answer without sending again", async () => {
    const send = vi.fn<(signal: AbortSignal) => Promise<string>>(() => Promise.resolve("answered"));

    expect(await resendUnanswered(send, new AbortController().signal, () => true)).toBe("answered");
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("A773 drafts on a bill that is no longer open", () => {
  it.each(["placed", "settled", "abandoned"] as const)(
    "%s refuses edits and saves without losing the pending dishes",
    async (status) => {
      const s = sync();
      await s.load();
      s.store.addProduct(beer, "1");
      s.billStatus = status;
      s.store.addProduct(steak, "1");
      s.store.setLineQuantity(0, "2");
      s.store.setLineDetails(0, { quantity: "1", note: "changed", selection: {} });
      s.store.setLineCourse(0, "mains");
      s.store.setLineMakeAt(0, "grill");
      s.store.setLinePlaces([0], { kind: "new", slot: 2 });
      s.store.removeLine(0);
      await settle();
      expect(
        s.store.lines.map((line) => [
          line.product.name,
          line.quantity,
          line.note,
          line.courseId,
          line.makeAt,
          line.place,
        ]),
      ).toEqual([["Beer", "1", undefined, undefined, undefined, undefined]]);
      expect(server.drafts).toEqual([]);
      expect(await s.flush()).toEqual({
        refused:
          status === "placed"
            ? "bill.presented"
            : status === "abandoned"
              ? "tab.not_open"
              : "bill.paid",
      });
      expect(server.drafts).toEqual([]);
      expect(s.store.lines[0]!.product.name).toBe("Beer");
      s.drop();
    },
  );

  it("automatically saves retained dishes when a presented bill reopens", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(beer, "1");
    draft.billStatus = "placed";
    await settle();
    expect(server.drafts).toEqual([]);
    draft.billStatus = "open";
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS - 1);
    expect(server.drafts).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.drafts).toHaveLength(1);
    expect(server.drafts[0]!.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      ["offer-beer", "1"],
    ]);
    expect(rows(draft)).toEqual(["Beer ×1"]);
    expect(draft.lineIds([0])).toEqual([server.drafts[0]!.lines[0]!.id]);
    expect(server.saveDraft).toHaveBeenCalledOnce();
    draft.drop();
  });

  it("a bill presenting before takeover starts prevents the takeover request", async () => {
    const theirs = seed("p2", steak);
    const draft = sync();
    await draft.load();
    const taking = draft.takeOver(theirs.id, theirs.revision);
    draft.billStatus = "placed";
    expect(await taking).toEqual({ refused: "bill.presented" });
    expect(server.takeOverDraft).not.toHaveBeenCalled();
    expect(rows(draft)).toEqual(["Steak ×1"]);
    expect(draft.candidate).toBeNull();
    expect(draft.store.sending).toBe(false);
    expect(draft.store.editsLocked).toBe(true);
    expect(server.drafts[0]!.ownerId).toBe("p2");
    draft.drop();
  });

  it("an authoritative read cannot clear the bill's edit restriction", async () => {
    seed("p1", beer);
    const s = sync();
    await s.load();
    s.billStatus = "settled";
    expect(await s.load()).toBe(true);
    s.store.addProduct(steak, "1");
    expect(s.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    expect(s.store.editsLocked).toBe(true);
    s.drop();
  });

  it("a bill reopening permits retained edits to save without clearing a separate read lock", async () => {
    const s = sync();
    await s.load();
    s.store.addProduct(beer, "1");
    s.billStatus = "placed";
    const unlock = s.store.lockEdits();
    s.billStatus = "open";
    s.store.addProduct(steak, "1");
    expect(s.store.lines.map((line) => line.product.name)).toEqual(["Beer"]);
    unlock();
    s.store.addProduct(steak, "1");
    expect(await s.flush()).toBe("saved");
    expect(server.drafts[0]!.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      ["offer-beer", "1"],
      ["offer-steak", "1"],
    ]);
    s.drop();
  });

  it("cannot take over a colleague's draft on a presented bill", async () => {
    const theirs = seed("p2", steak);
    const s = sync();
    await s.load();
    await s.load();
    s.billStatus = "placed";
    expect(await s.takeOver(theirs.id, theirs.revision)).toEqual({ refused: "bill.presented" });
    expect(server.drafts[0]!.ownerId).toBe("p2");
    expect(s.store.lines.map((line) => line.product.name)).toEqual(["Steak"]);
    expect(s.store.editsLocked).toBe(true);
    s.drop();
  });

  it("sign-out does not write pending dishes onto a paid bill", async () => {
    const s = sync();
    await s.load();
    s.store.addProduct(beer, "1");
    s.billStatus = "settled";
    expect(await s.close()).toBe("failed");
    expect(s.candidate?.lines[0]?.product.name).toBe("Beer");
    expect(server.drafts).toEqual([]);
    expect(s.store.lines[0]!.product.name).toBe("Beer");
    s.drop();
  });
});

describe("resendUnanswered: onUnanswered", () => {
  const noAnswer = new TypeError("Failed to fetch");

  it("is called once for each attempt that got no answer, before the answer", async () => {
    const send = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(noAnswer)
      .mockRejectedValueOnce(noAnswer)
      .mockResolvedValueOnce("answered");
    const onUnanswered = vi.fn();
    const sent = resendUnanswered(send, new AbortController().signal, () => true, onUnanswered);

    await vi.advanceTimersByTimeAsync(0);
    expect(onUnanswered).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(await sent).toBe("answered");
    expect(send).toHaveBeenCalledTimes(3);
    expect(onUnanswered).toHaveBeenCalledTimes(2);
  });

  it("is called for the last attempt too, before its failure is thrown", async () => {
    const send = vi.fn<(signal: AbortSignal) => Promise<string>>(() => Promise.reject(noAnswer));
    const onUnanswered = vi.fn();
    const settled = resendUnanswered(
      send,
      new AbortController().signal,
      () => true,
      onUnanswered,
    ).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(await settled).toBe(noAnswer);
    expect(onUnanswered).toHaveBeenCalledTimes(SUBMIT_RETRIES + 1);
  });

  it("is never called for a coded refusal", async () => {
    const refusal = { code: "reader.not_held", status: 409 };
    const send = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(noAnswer)
      .mockRejectedValueOnce(refusal);
    const onUnanswered = vi.fn();
    const settled = resendUnanswered(
      send,
      new AbortController().signal,
      () => true,
      onUnanswered,
    ).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(await settled).toBe(refusal);
    expect(send).toHaveBeenCalledTimes(2);
    expect(onUnanswered).toHaveBeenCalledOnce();
  });

  it("is called once when the caller's signal ends an attempt, which is not sent again", async () => {
    const limit = new AbortController();
    const send = vi.fn<(signal: AbortSignal) => Promise<string>>(
      (signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            {
              once: true,
            },
          ),
        ),
    );
    const onUnanswered = vi.fn();
    const settled = resendUnanswered(send, limit.signal, () => true, onUnanswered).catch(
      (error: unknown) => error,
    );

    limit.abort();
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRIES * SUBMIT_RETRY_PAUSE_MS);

    expect(await settled).toBeInstanceOf(DOMException);
    expect(send).toHaveBeenCalledOnce();
    expect(onUnanswered).toHaveBeenCalledOnce();
  });

  it("is never called when the only answer is a coded refusal", async () => {
    const refusal = { code: "bill.nothing_outstanding", status: 409 };
    const send = vi.fn<(signal: AbortSignal) => Promise<string>>(() => Promise.reject(refusal));
    const onUnanswered = vi.fn();

    await expect(
      resendUnanswered(send, new AbortController().signal, () => true, onUnanswered),
    ).rejects.toBe(refusal);
    expect(onUnanswered).not.toHaveBeenCalled();
  });
});

describe("DraftSync: a request refused because it names someone not signed in", () => {
  const refusedPerson = { code: "session.person_not_signed_in", status: 409 };
  const person = { refused: "session.person_not_signed_in" };

  const seedOther = (ownerId: string, ...products: TillProduct[]): Draft => {
    const theirs = seed(ownerId, ...products);
    theirs.billId = "wo-check";
    return theirs;
  };

  /** Someone else's saved draft on the bill on screen, known to `draft` from a read. */
  async function withTheirs(draft: DraftSync): Promise<Draft> {
    const theirs = seed("p2", beer);
    await draft.load();
    return theirs;
  }

  /** The next take-over stays out until `refuse` is called. */
  const holdTakeOver = () => {
    let refuse!: (error: unknown) => void;
    server.takeOverDraft.mockImplementationOnce(
      () => new Promise<never>((_resolve, fail) => (refuse = fail)),
    );
    return (error: unknown) => refuse(error);
  };

  it("take-over: says so, sends no read under the other person's session, and stays locked until the next read", async () => {
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;
    server.takeOverDraft.mockRejectedValueOnce(refusedPerson);

    expect(await draft.takeOver("draft-of-theirs", 1)).toEqual(person);

    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads);
    expect(draft.store.editsLocked).toBe(true);
    expect(draft.store.sending).toBe(false);
    expect(await draft.load()).toBe(true);
    expect(server.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(draft.store.editsLocked).toBe(false);
  });

  it("take-over: a read that overlapped it does not hide the refusal", async () => {
    const draft = sync();
    const theirs = await withTheirs(draft);
    const refuse = holdTakeOver();
    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.waitFor(() => expect(server.takeOverDraft).toHaveBeenCalledOnce());
    await draft.load();

    refuse(refusedPerson);

    expect(await outcome).toEqual(person);
    expect(refused).toEqual([]);
  });

  it("take-over: says nothing once the sync has ended, since the next person may be signed in", async () => {
    const draft = sync();
    const theirs = await withTheirs(draft);
    const reads = server.listDrafts.mock.calls.length;
    const refuse = holdTakeOver();
    const outcome = draft.takeOver(theirs.id, theirs.revision);
    await vi.waitFor(() => expect(server.takeOverDraft).toHaveBeenCalledOnce());
    void draft.close();

    refuse(refusedPerson);

    expect(await outcome).toBe("failed");
    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads);
  });

  it("take-over: keeps the person's unsaved lines for them", async () => {
    const draft = sync();
    await draft.load();
    draft.store.addProduct(steak, "1");
    server.takeOverDraft.mockRejectedValueOnce(refusedPerson);

    expect(await draft.takeOver("draft-of-theirs", 1)).toEqual(person);

    expect(draft.candidate?.lines.map((line) => line.product.name)).toEqual(["Steak"]);
    await settle();
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("take-over on another bill: says so and sends no read under the other person's session", async () => {
    const draft = sync();
    const elsewhere = seedOther("p2", steak);
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;
    server.takeOverDraft.mockRejectedValueOnce(refusedPerson);

    expect(await draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision)).toEqual(person);

    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads);
  });

  it("take-over on another bill: says nothing once the sync has ended", async () => {
    const draft = sync();
    const elsewhere = seedOther("p2", steak);
    await draft.load();
    const refuse = holdTakeOver();
    const outcome = draft.takeOverOn("wo-check", elsewhere.id, elsewhere.revision);
    await vi.waitFor(() => expect(server.takeOverDraft).toHaveBeenCalledOnce());
    void draft.close();

    refuse(refusedPerson);

    expect(await outcome).toBe("failed");
    expect(refused).toEqual([]);
  });

  it("command: says so, sends no read under the other person's session, and stays locked until the next read", async () => {
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;

    const outcome = await draft.runCommand(async () => {
      throw refusedPerson;
    });

    expect(outcome).toEqual(person);
    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads);
    expect(draft.store.editsLocked).toBe(true);
    expect(draft.store.sending).toBe(false);
    expect(await draft.load()).toBe(true);
    expect(server.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(draft.store.editsLocked).toBe(false);
  });

  it("command: says nothing once the sync has ended", async () => {
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;

    const outcome = await draft.runCommand(async () => {
      void draft.close();
      throw refusedPerson;
    });

    expect(outcome).toBe("failed");
    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads);
  });

  it("any other refusal of a command still reads first", async () => {
    const draft = sync();
    await draft.load();
    const reads = server.listDrafts.mock.calls.length;

    const outcome = await draft.runCommand(async () => {
      throw { code: "draft.out_of_date", status: 409 };
    });

    expect(outcome).toEqual({ refused: "draft.out_of_date" });
    expect(refused).toEqual([]);
    expect(server.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(draft.store.editsLocked).toBe(false);
  });

  it("a command's refusal keeps the field it names", async () => {
    const draft = sync();
    await draft.load();

    const outcome = await draft.runCommand(async () => {
      throw { code: "management.request_invalid", field: "line.options", status: 400 };
    });

    expect(outcome).toEqual({ refused: "management.request_invalid", field: "line.options" });
  });
});
