// Layer: the recall command over a real DraftSync and a stand-in box, before any screen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Draft, RecallAsk, RecalledLine } from "../api/drafts-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import { draftServer } from "../widgets/test-helpers.js";
import { DraftSync, SUBMIT_RETRIES, SUBMIT_RETRY_PAUSE_MS } from "./draft-sync.js";
import { recallResultOf, recallSentLine, type RecallCommandDeps } from "./recall-command.js";

const beer: TillProduct = {
  id: "beer",
  menuItemId: "offer-beer",
  name: "Beer",
  pricingUnit: "each",
  unitPrice: "3.00",
  category: null,
  allergens: null,
};
const own: Draft = {
  id: "draft-1",
  partyId: "party-1",
  billId: "bill-1",
  ownerId: "p1",
  ownerName: "Ana",
  revision: 1,
  lines: [],
  takenOverFrom: null,
};
const dish: RecallAsk["line"] = {
  menuItemId: "item-steak",
  variantId: null,
  options: [],
  extras: [],
  note: "no salt",
};

async function setup() {
  const server = draftServer();
  const sync = new DraftSync({
    api: server,
    partyId: "party-1",
    billId: "bill-1",
    personId: "p1",
    rebuild: (lines) =>
      lines.map((line) => ({ product: beer, draftLineId: line.id, quantity: "1" })),
    onRefused: vi.fn(),
    requestLimitMs: 5_000,
  });
  await sync.load();
  sync.store.addProduct(beer, "1");
  let live = true;
  const deps = {
    sync,
    api: { recallLine: vi.fn<RecallCommandDeps["api"]["recallLine"]>() },
    billRevision: () => 7,
    partyRevision: () => 3,
    live: () => live,
    noteRevisions: vi.fn(),
    reread: vi.fn(async () => undefined),
  } satisfies RecallCommandDeps;
  return { server, sync, deps, signOut: () => (live = false) };
}

const answer = (): RecalledLine => ({
  draft: { ...own, revision: 2 },
  edit: {
    billId: "bill-1",
    editorId: "p1",
    editorName: "Ana",
    editorVersion: 2,
    draftId: "draft-1",
    draftRevision: 2,
  },
  revision: 8,
  partyRevision: 4,
  recalledLineId: "fresh-1",
});

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

describe("recalling a sent dish into New order", () => {
  it("sends the row and dish at the box's bill, party and New order revisions", async () => {
    const { deps, server } = await setup();
    deps.api.recallLine.mockResolvedValue(answer());
    await recallSentLine(deps, { lineIds: ["sent-1", "sent-2"], line: dish });
    const draftId = server.drafts[0]!.id;
    expect(deps.api.recallLine).toHaveBeenCalledExactlyOnceWith(
      "party-1",
      "bill-1",
      {
        lineIds: ["sent-1", "sent-2"],
        expectedBillRevision: 7,
        expectedPartyRevision: 3,
        expectedEdit: { billId: "bill-1", editorVersion: 1, draftId, draftRevision: 1 },
        submissionId: expect.any(String),
        line: dish,
      },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("notes the answer's revisions, re-reads the bill and returns the recalled line", async () => {
    const { deps } = await setup();
    deps.api.recallLine.mockResolvedValue(answer());
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toEqual({
      recalledLineId: "fresh-1",
      reloaded: true,
    });
    expect(deps.noteRevisions).toHaveBeenCalledExactlyOnceWith({ revision: 8, partyRevision: 4 });
    expect(deps.reread).toHaveBeenCalledOnce();
    expect(deps.noteRevisions.mock.invocationCallOrder[0]).toBeLessThan(
      deps.reread.mock.invocationCallOrder[0]!,
    );
  });

  it.each([
    ["an answer", () => Promise.resolve(answer())],
    ["a refusal", () => Promise.reject({ code: "bill.payments_received" })],
  ])("reads the bill again while New order is read again after %s", async (_, reply) => {
    const { deps, server } = await setup();
    deps.api.recallLine.mockImplementation(reply);
    let readNewOrder!: () => void;
    const read = server.listDrafts.getMockImplementation()!;
    server.listDrafts.mockImplementationOnce(
      (...args) => new Promise((resolve) => (readNewOrder = () => resolve(read(...args)))),
    );
    const recalled = recallSentLine(deps, { lineIds: ["sent-1"], line: dish });
    await vi.waitFor(() => expect(readNewOrder).toBeDefined());
    await vi.waitFor(() => expect(deps.reread).toHaveBeenCalledOnce());
    readNewOrder();
    await recalled;
    expect(deps.reread).toHaveBeenCalledOnce();
  });

  it("returns a refusal's code and field, notes nothing, and re-reads the bill", async () => {
    const { deps } = await setup();
    deps.api.recallLine.mockRejectedValue({
      code: "management.request_invalid",
      field: "line.options",
    });
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toEqual({
      refused: "management.request_invalid",
      field: "line.options",
    });
    expect(deps.noteRevisions).not.toHaveBeenCalled();
    expect(deps.reread).toHaveBeenCalledOnce();
  });

  it("returns the station a refusal names", async () => {
    const { deps } = await setup();
    deps.api.recallLine.mockRejectedValue({ code: "ticket.already_fired", stationName: "Pastry" });
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toEqual({
      refused: "ticket.already_fired",
      stationName: "Pastry",
    });
  });

  it("returns a refusal with no field as its code alone", async () => {
    const { deps } = await setup();
    deps.api.recallLine.mockRejectedValue({ code: "bill.payments_received" });
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toEqual({
      refused: "bill.payments_received",
    });
  });

  it("re-reads the bill when no answer comes", async () => {
    const { deps } = await setup();
    deps.api.recallLine.mockRejectedValue(new TypeError("Failed to fetch"));
    const recalled = recallSentLine(deps, { lineIds: ["sent-1"], line: dish });
    await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * SUBMIT_RETRIES);
    expect(await recalled).toBe("failed");
    expect(deps.noteRevisions).not.toHaveBeenCalled();
    expect(deps.reread).toHaveBeenCalledOnce();
  });

  it("adopts nothing when the person signs out during the call", async () => {
    const { deps, signOut } = await setup();
    deps.api.recallLine.mockImplementation(async () => {
      signOut();
      return answer();
    });
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toBeUndefined();
    expect(deps.noteRevisions).not.toHaveBeenCalled();
    expect(deps.reread).not.toHaveBeenCalled();
  });

  it("returns nothing when the person signs out while the bill is read again", async () => {
    const { deps, signOut } = await setup();
    deps.api.recallLine.mockResolvedValue(answer());
    deps.reread.mockImplementation(async () => {
      signOut();
      return undefined;
    });
    expect(await recallSentLine(deps, { lineIds: ["sent-1"], line: dish })).toBeUndefined();
    expect(deps.reread).toHaveBeenCalledOnce();
  });
});

describe("the words for a recall that did not happen", () => {
  const choicesRefused = { refused: "management.request_invalid", field: "line.options" };

  it("names the one choice the menu no longer offers, without a next step", () => {
    expect(recallResultOf(choicesRefused, "Steak", ["Rare"])).toEqual({
      refused: "management.request_invalid",
      text: "Rare is no longer offered for Steak.",
      cancelOnly: true,
    });
  });

  it("names every choice the menu no longer offers", () => {
    expect(recallResultOf(choicesRefused, "Steak", ["Rare", "Peppercorn"])).toMatchObject({
      text: "Rare and Peppercorn are no longer offered for Steak.",
      cancelOnly: true,
    });
  });

  it("says a choice is gone when the till does not know which", () => {
    expect(recallResultOf(choicesRefused, "Steak")).toMatchObject({
      text: "A choice for Steak is no longer offered.",
      cancelOnly: true,
    });
  });

  it.each([
    [["Rare"], fill(es["table.change_choice_gone"], { choice: "Rare", dish: "Steak" })],
    [
      ["Rare", "Blue"],
      fill(es["table.change_choices_gone"], { choices: "Rare y Blue", dish: "Steak" }),
    ],
    [[], fill(es["table.change_choice_gone_unknown"], { dish: "Steak" })],
  ])("words %o as gone in Spanish", (gone, words) => {
    const locale = currentLocale();
    setLocale("es");
    try {
      expect(recallResultOf(choicesRefused, "Steak", gone)).toMatchObject({ text: words });
    } finally {
      setLocale(locale);
    }
  });

  it("words an invalid request about another field by its code alone", () => {
    const result = recallResultOf(
      { refused: "management.request_invalid", field: "line.extras" },
      "Steak",
    );
    expect(result).toEqual({
      refused: "management.request_invalid",
      text: codeMessage("management.request_invalid"),
    });
    expect(result).not.toEqual(
      recallResultOf({ refused: "management.request_invalid", field: "line.options" }, "Steak"),
    );
  });

  it.each(["working_order.out_of_date", "party.out_of_date"])(
    "says %s was changed elsewhere and has been read again",
    (code) => {
      expect(recallResultOf({ refused: code }, "Steak")).toEqual({
        refused: code,
        text: "This order was changed on another device. It has been reloaded: check it and make your change again",
      });
    },
  );

  it("names who has taken over New order", () => {
    expect(recallResultOf({ refused: "draft.taken_over", ownerName: "Ana" }, "Steak")).toEqual({
      refused: "draft.taken_over",
      text: "Ana has taken over this order. Your last change was not saved.",
    });
  });

  it("says New order was changed on another device", () => {
    expect(recallResultOf({ refused: "draft.out_of_date" }, "Steak")).toEqual({
      refused: "draft.out_of_date",
      text: "Your order on this table was changed on another device.",
    });
  });

  it("names the dish the kitchen has already served", () => {
    expect(recallResultOf({ refused: "ticket.already_served" }, "Steak")).toEqual({
      refused: "ticket.already_served",
      text: "Steak has already been served and can no longer be changed. Use Cancel… to take it off the bill.",
      cancelOnly: true,
    });
  });

  it("names the station the dish was sent to when the refusal names it", () => {
    expect(
      recallResultOf({ refused: "ticket.already_fired", stationName: "Pastry" }, "Steak"),
    ).toEqual({
      refused: "ticket.already_fired",
      text: "Steak has already been sent to Pastry and can no longer be changed. Use Cancel… to take it off the bill.",
      cancelOnly: true,
    });
  });

  it.each([
    "bill.payments_received",
    "line_recall.discounted",
    "line_recall.custom_item",
    "line_recall.set_menu_dish",
    "line_recall.cancelled_part",
  ])("marks %s as a dish only Cancel… can take off now", (code) => {
    expect(recallResultOf({ refused: code }, "Steak")).toMatchObject({
      refused: code,
      cancelOnly: true,
    });
  });

  it.each(["working_order.out_of_date", "draft.out_of_date", "draft.taken_over"])(
    "leaves Change… to try again after %s",
    (code) => {
      expect(recallResultOf({ refused: code }, "Steak")).not.toHaveProperty("cancelOnly");
    },
  );
});
