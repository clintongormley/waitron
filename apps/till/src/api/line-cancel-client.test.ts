import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type { CancelItemRequest } from "./line-cancel-types.js";

const context = {
  billStatus: "open" as const,
  stage: "started" as const,
  components: [
    {
      id: "ticket-1",
      lineId: "dish-3",
      state: "preparing" as const,
      firedAt: "2026-10-17T10:00:00.000Z",
      requestedAt: null,
      stationId: "station-1",
      quantity: "2.000",
      kitchenQuantity: "2.000",
      servedQuantity: "0.000",
      cancelledQuantity: "0.000",
    },
  ],
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const expectedEdit = {
  billId: "bill-4",
  editorVersion: 7,
  draftId: null,
  draftRevision: null,
};
const command = {
  expectedEdit,
  submissionId: "cancel-1",
  expectedPartyRevision: 8,
  expectedBillRevision: 4,
  quantity: "1",
  outcome: "remove_charge" as const,
  expectedContext: context,
  reasonId: "reason-1",
  note: "Guest changed their mind",
  approver: { personId: "manager-1", pin: "1234" },
};

describe("the cancellation HTTP client", () => {
  it("targets Counter cancellation by bill and carries no party revision or editor", async () => {
    const fetcher = vi.fn().mockImplementation(async () => json({ revision: 5 }));
    const api = new TillApi("", fetcher);
    await api.getCancellation({ billId: "counter-1" }, "dish-3");
    await api.cancelItem({ billId: "counter-1" }, "dish-3", {
      ...command,
      expectedEdit: null,
      expectedPartyRevision: undefined,
    });
    expect(fetcher.mock.calls[0]![0]).toBe(
      "/api/working-orders/counter-1/lines/dish-3/cancellation",
    );
    expect(fetcher.mock.calls[1]![0]).toBe(
      "/api/working-orders/counter-1/lines/dish-3/cancel-item",
    );
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toMatchObject({ expectedEdit: null });
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).not.toHaveProperty("expectedPartyRevision");
  });
  it("declares the preparation answer on the cancellation request", () => {
    expectTypeOf<CancelItemRequest>()
      .toHaveProperty("preparationStarted")
      .toEqualTypeOf<boolean | undefined>();
  });

  it.each([true, false])(
    "submits the explicit preparation answer %j with the original consent",
    async (preparationStarted) => {
      const fetcher = vi.fn().mockResolvedValue(json({ revision: 9 }));
      const api = new TillApi("", fetcher);
      const ask: CancelItemRequest = {
        ...command,
        expectedContext: { ...context, stage: "not_started" },
        preparationStarted,
      };
      expect(await api.cancelItem("party-1", "dish-3", ask)).toEqual({ revision: 9 });
      const request = JSON.parse(fetcher.mock.calls[0]![1].body as string);
      expect(request.preparationStarted).toBe(preparationStarted);
      expect(request.expectedContext.stage).toBe("not_started");
      expect(request.submissionId).toBe("cancel-1");
    },
  );

  it("reads the full line context with its bill, revisions and abort signal", async () => {
    const answer = { billId: "bill-4", revision: 8, billRevision: 4, context };
    const fetcher = vi.fn().mockResolvedValue(json(answer));
    const signal = new AbortController().signal;
    const result = await new TillApi("https://venue.test", fetcher).getCancellation(
      "party-1",
      "dish-3",
      { signal },
    );
    expect(result).toEqual(answer);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "https://venue.test/api/parties/party-1/lines/dish-3/cancellation",
      { method: "GET", credentials: "include", signal },
    );
  });

  it("asks for the amount already refunded only for Finish", async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ alreadyRefunded: "5.00" }));
    await new TillApi("", fetcher).getCancellation("party-1", "dish-3", { finish: true });
    expect(fetcher.mock.calls[0]![0]).toBe(
      "/api/parties/party-1/lines/dish-3/cancellation?finish=true",
    );
  });

  it("submits the exact confirmed quantities, context and approval without changing its identity", async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ revision: 9 }));
    const signal = new AbortController().signal;
    const result = await new TillApi("", fetcher).cancelItem("party-1", "dish-3", command, {
      signal,
    });
    expect(result).toEqual({ revision: 9 });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "/api/parties/party-1/lines/dish-3/cancel-item",
      {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(command),
        signal,
      },
    );
  });

  it("preserves refreshed context from a confirmation race refusal", async () => {
    const changed = { ...context, billStatus: "settled" };
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        json({ error: { code: "tab.cancel_context_changed", params: { context: changed } } }, 409),
      );
    await expect(new TillApi("", fetcher).cancelItem("party-1", "dish-3", command)).rejects.toEqual(
      { code: "tab.cancel_context_changed", status: 409, context: changed },
    );
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("returns paid context and sends a reason-free keep-payment confirmation", async () => {
    const paid = { ...context, billStatus: "settled" as const };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        json({ billId: "bill-4", revision: 8, billRevision: 4, context: paid }),
      )
      .mockResolvedValueOnce(json({ revision: 9 }));
    const api = new TillApi("", fetcher);
    const read = await api.getCancellation("party-1", "dish-3");
    const keep = {
      expectedEdit,
      submissionId: "keep-1",
      expectedPartyRevision: read.revision,
      expectedBillRevision: read.billRevision,
      quantity: "2",
      outcome: "keep_charge" as const,
      expectedContext: read.context,
    };
    expect(await api.cancelItem("party-1", "dish-3", keep)).toEqual({ revision: 9 });
    expect(JSON.parse(fetcher.mock.calls[1]![1].body as string)).toEqual(keep);
  });

  it("reads the free items that come back with the last paid dish, and sends them", async () => {
    const paid = { ...context, billStatus: "settled" as const };
    const read = {
      billId: "bill-4",
      revision: 8,
      billRevision: 4,
      context: paid,
      saleId: "sale-1",
      refundValue: { quantity: "1.000", gross: "8.33" },
      withFree: [{ lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "1.67" }],
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json(read))
      .mockResolvedValueOnce(
        json({ ...read, withFree: undefined, givenFree: true, comesBackWith: ["dish-3"] }),
      )
      .mockResolvedValueOnce(json({ revision: 9 }));
    const api = new TillApi("", fetcher);
    const consent = await api.getCancellation("party-1", "dish-3");
    expect(consent.withFree).toEqual(read.withFree);
    expect(await api.getCancellation("party-1", "water-1")).toMatchObject({
      givenFree: true,
      comesBackWith: ["dish-3"],
    });
    const ask: CancelItemRequest = {
      expectedEdit,
      submissionId: "refund-1",
      expectedPartyRevision: consent.revision,
      expectedBillRevision: consent.billRevision,
      quantity: "1",
      outcome: "keep_charge",
      refundHandoff: true,
      withFree: ["water-1"],
      expectedContext: consent.context,
      reasonId: "reason-1",
    };
    await api.cancelItem("party-1", "dish-3", ask);
    expect(JSON.parse(fetcher.mock.calls[2]![1].body as string).withFree).toEqual(["water-1"]);
  });

  it("propagates a failed context read without a follow-up command", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        json({ error: { code: "service_zone.not_allowed", params: { zoneId: "zone-2" } } }, 403),
      );
    await expect(new TillApi("", fetcher).getCancellation("party-1", "dish-3")).rejects.toEqual({
      code: "service_zone.not_allowed",
      status: 403,
      zoneId: "zone-2",
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

it("posts all chosen rows to the party once without a single-line quantity", async () => {
  const fetcher = vi.fn().mockImplementation(async () => json({ revision: 9 }));
  const api = new TillApi("", fetcher);
  const dishes = [{ lineId: "dish-3", lineIds: ["dish-3", "dish-4"], expectedContext: context }];
  await api.cancelItems("party", command, dishes);
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("/api/parties/party/cancel-items");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toStrictEqual({
    expectedEdit,
    submissionId: "cancel-1",
    expectedPartyRevision: 8,
    expectedBillRevision: 4,
    outcome: "remove_charge",
    reasonId: "reason-1",
    note: "Guest changed their mind",
    approver: { personId: "manager-1", pin: "1234" },
    dishes,
  });
});
