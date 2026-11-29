import { expect, it, vi } from "vitest";
import { TillApi } from "../api/client.js";
import type { DraftPreview } from "../api/drafts-api.js";
import { partyBillOf } from "../widgets/test-helpers.js";
import { TableDraftPreview, draftPreviewAuthority } from "./table-draft-preview.js";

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
    exact: true,
    menus: [],
    copies: [],
    lines: [],
  };
  const wrong = Promise.resolve(quote);
  const matching = Promise.resolve({ ...quote, draftRevision: 5, total: "16.00" });
  vi.spyOn(api, "getDraftPreview").mockReturnValueOnce(wrong).mockReturnValueOnce(matching);

  const notified = vi.fn();
  const preview = new TableDraftPreview(notified);
  preview.follow(draftPreviewAuthority({ ...source, api }));
  await wrong;
  expect(preview.quote).toBeUndefined();
  expect(notified).not.toHaveBeenCalled();

  const edit = { ...source.edit, draftRevision: 5 };
  preview.follow(draftPreviewAuthority({ ...source, api, edit, routingRevision: 5 }));
  await matching;
  expect(preview.quote?.total).toBe("16.00");
  expect(notified).toHaveBeenCalledOnce();
});
