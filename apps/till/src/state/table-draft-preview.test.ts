import { expect, it, vi } from "vitest";
import { TillApi } from "../api/client.js";
import type { DraftLineInput, DraftPreview } from "../api/drafts-api.js";
import { partyBillOf } from "../widgets/test-helpers.js";
import {
  DRAFT_PREVIEW_RETRY_MS,
  TableDraftPreview,
  draftPreviewAuthority,
} from "./table-draft-preview.js";

const source = {
  bill: partyBillOf("party", "bill", 1, { revision: 7 }),
  linesRevision: 7,
  visit: 1,
  draftCount: 1,
  edit: { billId: "bill", editorVersion: 3, draftId: "draft", draftRevision: 4 },
  routingRevision: 4,
  others: [],
};

it("waits for bill lines at the same revision as the selected bill", () => {
  const api = new TillApi();
  expect(draftPreviewAuthority({ ...source, api, linesRevision: 6 })).toBeUndefined();
  expect(draftPreviewAuthority({ ...source, api })?.billRevision).toBe(7);
});

it("discards a returned price for a different draft revision and uses the next matching price", async () => {
  const api = new TillApi();
  const quote: DraftPreview = {
    billId: "bill",
    billRevision: 7,
    draftId: "draft",
    draftRevision: 3,
    total: "9.00",
    discounts: [],
    exact: true,
    menus: [],
    copies: [],
    lines: [],
  };
  const wrong = Promise.resolve(quote);
  const matching = Promise.resolve({ ...quote, draftRevision: 5, total: "16.00" });
  vi.spyOn(api, "getDraftPreview").mockReturnValueOnce(wrong).mockReturnValueOnce(matching);

  const seenTotals: (string | undefined)[] = [];
  const preview = new TableDraftPreview(() => seenTotals.push(preview.quote?.total));
  preview.follow(draftPreviewAuthority({ ...source, api }));
  await wrong;
  expect(preview.quote).toBeUndefined();
  expect(preview.unavailable).toBe(true);
  expect(seenTotals).toEqual([undefined]);

  const edit = { ...source.edit, draftRevision: 5 };
  preview.follow(draftPreviewAuthority({ ...source, api, edit, routingRevision: 5 }));
  await matching;
  expect(preview.quote?.total).toBe("16.00");
  expect(seenTotals).toEqual([undefined, "16.00"]);
});

const quoted: DraftPreview = {
  billId: "bill",
  billRevision: 7,
  draftId: "draft",
  draftRevision: 4,
  total: "16.00",
  discounts: [],
  exact: true,
  menus: [],
  copies: [],
  lines: [],
};

/** Each read the box is asked waits for the test to answer or refuse it, or for its abort. */
function boxReads(api: TillApi) {
  const reads: { answer: (quote?: DraftPreview) => void; refuse: () => void }[] = [];
  vi.spyOn(api, "getDraftPreview").mockImplementation(
    (_party, _bill, { signal } = {}) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")));
        reads.push({
          answer: (quote = quoted) => resolve(quote),
          refuse: () => reject(new Error("refused")),
        });
      }),
  );
  return reads;
}

function withFakeTimers(test: () => Promise<void>) {
  return async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await test();
    } finally {
      vi.useRealTimers();
    }
  };
}

it(
  "asks the box once more after the wait when it refuses, and keeps that answer",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 1);
    expect(reads).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toHaveLength(2);
    reads[1]!.answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(preview.quote?.total).toBe("16.00");
  }),
);

it(
  "reports pricing unavailable only after the retry fails and clears it when asked again",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const availabilityChanges: boolean[] = [];
    const preview = new TableDraftPreview(() => availabilityChanges.push(preview.unavailable));
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 1);
    expect(preview.unavailable).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(preview.unavailable).toBe(false);
    reads[1]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(reads).toHaveLength(2);
    expect(preview.quote).toBeUndefined();
    expect(preview.unavailable).toBe(true);
    expect(availabilityChanges).toEqual([true]);

    preview.askAgain();
    expect(preview.unavailable).toBe(false);
    expect(availabilityChanges).toEqual([true, false]);
    reads[2]!.answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(preview.quote?.total).toBe("16.00");
  }),
);

it(
  "drops a refused revision's retry when it moves to another revision",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(1000);
    const edit = { ...source.edit, draftRevision: 5 };
    preview.follow(draftPreviewAuthority({ ...source, api, edit, routingRevision: 5 }));
    expect(reads).toHaveLength(2);
    reads[1]!.refuse();

    // The first revision's retry would have been due at the wait; the second's is due a second later.
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 1);
    expect(reads).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads).toHaveLength(3);
  }),
);

it(
  "runs the retry that came due while another read was out once that read is refused",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 100);
    preview.askAgain();
    expect(reads).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(100);
    expect(reads).toHaveLength(2);
    reads[1]!.refuse();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveLength(3);
    reads[2]!.answer();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(reads).toHaveLength(3);
    expect(preview.quote?.total).toBe("16.00");
  }),
);

it(
  "runs no retry that came due while another read was out once that read answers",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 100);
    preview.askAgain();
    await vi.advanceTimersByTimeAsync(100);
    reads[1]!.answer();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(reads).toHaveLength(2);
    expect(preview.quote?.total).toBe("16.00");
  }),
);

it(
  "drops a retry that came due while a read was out when it moves to another revision",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 100);
    preview.askAgain();
    await vi.advanceTimersByTimeAsync(100);
    const edit = { ...source.edit, draftRevision: 5 };
    preview.follow(draftPreviewAuthority({ ...source, api, edit, routingRevision: 5 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveLength(3);

    reads[2]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 1);
    expect(reads).toHaveLength(3);
  }),
);

it(
  "still asks once more at the wait when the box refuses a read asked again before it",
  withFakeTimers(async () => {
    const api = new TillApi();
    const reads = boxReads(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api }));
    reads[0]!.refuse();
    await vi.advanceTimersByTimeAsync(1000);
    preview.askAgain();
    reads[1]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS - 1001);
    expect(reads).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toHaveLength(3);
    reads[2]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(reads).toHaveLength(3);
  }),
);

it("asks nothing again while a read is out or once the box has answered", async () => {
  const api = new TillApi();
  const reads = boxReads(api);
  const preview = new TableDraftPreview(() => {});
  preview.follow(draftPreviewAuthority({ ...source, api }));
  preview.askAgain();
  expect(reads).toHaveLength(1);

  reads[0]!.answer();
  await vi.waitFor(() => expect(preview.quote?.total).toBe("16.00"));
  preview.askAgain();
  expect(reads).toHaveLength(1);
});

const heldLine: DraftLineInput = {
  id: "line-1",
  menuItemId: "item-1",
  variantId: null,
  menuVersionId: null,
  options: [],
  extras: [],
  note: null,
  quantity: "2",
  courseId: null,
  noMerge: false,
  slot: 0,
  joinGroupId: null,
  afterGroupId: null,
};

/** Each priced set of lines waits for the test; an abort does not settle it, as a late answer. */
function boxQuotes(api: TillApi) {
  const quotes: {
    lines: readonly DraftLineInput[];
    answer: (quote?: DraftPreview) => void;
    refuse: () => void;
  }[] = [];
  vi.spyOn(api, "previewDraftLines").mockImplementation(
    (_party, _bill, lines) =>
      new Promise((resolve, reject) => {
        quotes.push({
          lines,
          answer: (quote = quoted) => resolve(quote),
          refuse: () => reject(new Error("refused")),
        });
      }),
  );
  return quotes;
}

it("lets a held removal stand in for the saved revision only while every line has a saved id", () => {
  const api = new TillApi();
  const unsaved = { ...source, api, routingRevision: null };
  expect(draftPreviewAuthority(unsaved)).toBeUndefined();
  expect(
    draftPreviewAuthority({ ...unsaved, held: { key: 1, lines: [heldLine] } })?.held?.lines,
  ).toEqual([heldLine]);
  const noId: DraftLineInput = { ...heldLine, id: undefined };
  expect(
    draftPreviewAuthority({ ...unsaved, held: { key: 1, lines: [heldLine, noId] } }),
  ).toBeUndefined();
  expect(
    draftPreviewAuthority({ ...unsaved, linesRevision: 6, held: { key: 1, lines: [heldLine] } }),
  ).toBeUndefined();
});

it("prices a held removal's lines and keeps that answer", async () => {
  const api = new TillApi();
  const quotes = boxQuotes(api);
  const reads = boxReads(api);
  const preview = new TableDraftPreview(() => {});
  preview.follow(draftPreviewAuthority({ ...source, api, held: { key: 1, lines: [heldLine] } }));
  expect(reads).toHaveLength(0);
  expect(quotes.map((quote) => quote.lines)).toEqual([[heldLine]]);
  quotes[0]!.answer({ ...quoted, total: "12.00" });
  await vi.waitFor(() => expect(preview.quote?.total).toBe("12.00"));
});

it("ignores the answer for an earlier removal and prices the later one's lines", async () => {
  const api = new TillApi();
  const quotes = boxQuotes(api);
  const preview = new TableDraftPreview(() => {});
  const later = { ...heldLine, quantity: "1" };
  preview.follow(draftPreviewAuthority({ ...source, api, held: { key: 1, lines: [heldLine] } }));
  preview.follow(draftPreviewAuthority({ ...source, api, held: { key: 2, lines: [later] } }));
  quotes[0]!.answer({ ...quoted, total: "12.00" });
  await vi.waitFor(() => expect(quotes).toHaveLength(2));
  expect(preview.quote).toBeUndefined();
  expect(quotes[1]!.lines).toEqual([later]);
  quotes[1]!.answer({ ...quoted, total: "6.00" });
  await vi.waitFor(() => expect(preview.quote?.total).toBe("6.00"));
});

it(
  "sends a held removal's same lines on the retry and when asked again, and ends unavailable",
  withFakeTimers(async () => {
    const api = new TillApi();
    const quotes = boxQuotes(api);
    const preview = new TableDraftPreview(() => {});
    preview.follow(draftPreviewAuthority({ ...source, api, held: { key: 1, lines: [heldLine] } }));
    quotes[0]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS);
    expect(quotes.map((quote) => quote.lines)).toEqual([[heldLine], [heldLine]]);
    quotes[1]!.refuse();
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(quotes).toHaveLength(2);
    expect(preview.unavailable).toBe(true);

    preview.askAgain();
    expect(quotes.map((quote) => quote.lines)).toEqual([[heldLine], [heldLine], [heldLine]]);
  }),
);

it("reads the saved draft when nothing is held", () => {
  const api = new TillApi();
  const quotes = boxQuotes(api);
  const reads = boxReads(api);
  new TableDraftPreview(() => {}).follow(draftPreviewAuthority({ ...source, api }));
  expect(reads).toHaveLength(1);
  expect(quotes).toHaveLength(0);
});

it("prices saved and edited drafts for the chosen service and requotes when it expires", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(quoted));
  const api = new TillApi("https://venue.test", fetcher);
  const preview = new TableDraftPreview(() => {});
  const closedOrder = { zoneId: "room", occurrenceKey: "early+coffee" };
  const url = "https://venue.test/api/parties/party/bills/bill/draft-preview";
  preview.follow(draftPreviewAuthority({ ...source, api, closedOrder }));
  await vi.waitFor(() => expect(preview.quote).toEqual(quoted));
  expect(fetcher.mock.calls[0]![0]).toBe(url + "?zoneId=room&occurrenceKey=early%2Bcoffee");
  preview.follow(draftPreviewAuthority({ ...source, api }));
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(fetcher.mock.calls[1]![0]).toBe(url);
  preview.follow(draftPreviewAuthority({ ...source, api, closedOrder, ordered: [heldLine] }));
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(JSON.parse(String(fetcher.mock.calls[2]![1]?.body))).toEqual({
    lines: [heldLine],
    closedOrder,
  });
});
