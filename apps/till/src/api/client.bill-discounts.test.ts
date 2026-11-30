import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type { AdjustmentCommand } from "./payments-api.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("TillApi: a bill's discounts", () => {
  it("removeDiscount DELETEs the discount by id with the bill's revision, editing observation and submission id", async () => {
    const answer = { revision: 8, party: { id: "v1", revision: 5 } };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const signal = new AbortController().signal;
    const expectedEdit = { billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null };

    await expect(
      new TillApi("", fetchStub).removeDiscount(
        "wo-4",
        "disc-1",
        { expectedRevision: 7, expectedEdit, submissionId: "s-1" },
        { signal },
      ),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-4/discounts/disc-1",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ expectedRevision: 7, expectedEdit, submissionId: "s-1" }),
        signal,
      }),
    );
  });

  it("removeDiscount rejects with the box's refusal code", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "working_order.out_of_date" } }, 409));

    await expect(
      new TillApi("", fetchStub).removeDiscount("wo-4", "disc-1", {
        expectedRevision: 7,
        expectedEdit: null,
        submissionId: "s-2",
      }),
    ).rejects.toMatchObject({ code: "working_order.out_of_date" });
  });

  it("applyAdjustment carries the discount a different one replaces, in the one request", async () => {
    const answer = { adjustmentIds: ["a-1"], revision: 9, party: { id: "v1", revision: 6 } };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const command: AdjustmentCommand = {
      expectedEdit: null,
      expectedRevision: 8,
      lineId: null,
      reasonId: "r-1",
      action: "discount_percent",
      percentBp: 1000,
      note: null,
      submissionId: "s-1",
      replacesDiscountId: "disc-1",
    };

    await new TillApi("", fetchStub).applyAdjustment("wo-4", command);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-4/adjustments",
      expect.objectContaining({ method: "POST", body: JSON.stringify(command) }),
    );
  });
});
