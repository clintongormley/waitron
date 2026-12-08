import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillApi } from "./api/client.js";
import type { CancellationContext } from "./api/line-cancel-types.js";
import { setLocale } from "./i18n/t.js";
import type { BillEditConflict } from "./state/bill-edit-conflicts.js";
import { sameFinishContext, takeOverRemoteConflict } from "./till-app-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

const conflict = (draft: { draftId: string | null; draftRevision: number | null }) =>
  ({
    partyId: "party-2",
    label: "Terrace 5",
    ownerName: "Ana",
    edit: { billId: "bill-2", editorVersion: 3, ...draft },
  }) satisfies BillEditConflict;

const apiRefusing = (error: unknown) => {
  const takeOverDraft = vi.fn().mockRejectedValue(error);
  return { api: { takeOverDraft } as unknown as TillApi, takeOverDraft };
};

describe("taking over another table's open order from the conflicts dialog", () => {
  it("says the order changed, and asks nothing, when the order has no draft left to take", async () => {
    const { api, takeOverDraft } = apiRefusing(new Error("unused"));

    expect(await takeOverRemoteConflict(api, conflict({ draftId: null, draftRevision: 2 }))).toBe(
      "This order changed before you could take it over.",
    );
    expect(
      await takeOverRemoteConflict(api, conflict({ draftId: "d1", draftRevision: null })),
    ).toBe("This order changed before you could take it over.");
    expect(takeOverDraft).not.toHaveBeenCalled();
  });

  it("names the box's refusal, or the no-cause sentence when the request got no answer", async () => {
    const refused = apiRefusing({ code: "party.not_found" });
    expect(
      await takeOverRemoteConflict(refused.api, conflict({ draftId: "d1", draftRevision: 4 })),
    ).toBe("The table order could not be found.");
    expect(refused.takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "party-2",
      "d1",
      expect.objectContaining({
        revision: 4,
        expectedEdit: { billId: "bill-2", editorVersion: 3, draftId: "d1", draftRevision: 4 },
      }),
      expect.anything(),
    );

    const silent = apiRefusing(new TypeError("Failed to fetch"));
    expect(
      await takeOverRemoteConflict(silent.api, conflict({ draftId: "d1", draftRevision: 4 })),
    ).toBe("Request unsuccessful, please try again.");
  });
});

describe("whether a dish's cancel consent still matches what the kitchen has", () => {
  const component = (id: string, lineId: string) => ({
    id,
    lineId,
    state: "queued" as const,
    firedAt: null,
    requestedAt: null,
    stationId: "grill",
    quantity: "1",
    kitchenQuantity: "1",
    servedQuantity: "0",
    cancelledQuantity: "0",
  });
  const context = (components: CancellationContext["components"]): CancellationContext => ({
    billStatus: "open",
    stage: "started",
    components,
  });

  it("matches the same portions read in another order, and not a portion that moved on", () => {
    const read = [component("k2", "line-b"), component("k1", "line-a"), component("k3", "line-a")];
    const again = [component("k3", "line-a"), component("k2", "line-b"), component("k1", "line-a")];

    expect(sameFinishContext(context(read), context(again))).toBe(true);
    expect(
      sameFinishContext(
        context(read),
        context([{ ...again[0]!, state: "ready" }, again[1]!, again[2]!]),
      ),
    ).toBe(false);
  });
});
