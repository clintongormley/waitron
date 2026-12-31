import { expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type { GiveBackRequest } from "./give-back-types.js";

const response = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

it("reads what Give money back lists on the encoded receipt", async () => {
  const body = { lines: [], ways: [], underWay: null, choices: {} };
  const fetcher = vi.fn().mockResolvedValue(response(body));
  const signal = new AbortController().signal;
  expect(await new TillApi("", fetcher).readGiveBack("sale/1", { signal })).toEqual(body);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/give-back", {
    method: "GET",
    credentials: "include",
    signal,
  });
});

it("previews a give-back on the encoded receipt with the whole request", async () => {
  const request = {
    purpose: "dishes" as const,
    lineIds: ["line-1"],
    amount: "12.00",
    extra: "1.00",
    way: "cash",
  };
  const answer = { parts: [], leftUnderWay: "0.00", needs: [], manual: false };
  const fetcher = vi.fn().mockResolvedValue(response(answer));
  expect(await new TillApi("", fetcher).previewGiveBack("sale/1", request)).toEqual(answer);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/give-back/preview", {
    method: "POST",
    signal: expect.any(AbortSignal),
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
});

it("sends a give-back on the encoded receipt with the request's fields at the top level", async () => {
  const body = {
    request: { purpose: "goodwill" as const, amount: "5.00", extra: "0.00", way: "cash" },
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "refund" as const, amount: "5.00", way: "cash" }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
    override: { personId: "boss", pin: "1234" },
  };
  const answer = { parts: [], refusal: null, underWay: null, rest: null };
  const fetcher = vi.fn().mockResolvedValue(response(answer));
  expect(await new TillApi("", fetcher).giveBack("sale/1", body)).toEqual(answer);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/give-back", {
    method: "POST",
    signal: expect.any(AbortSignal),
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      purpose: "goodwill",
      amount: "5.00",
      extra: "0.00",
      way: "cash",
      reasonId: "reason-1",
      note: null,
      expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
      refundsSeen: [],
      submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
      override: { personId: "boss", pin: "1234" },
    }),
  });
});

it("sends cash for a card with the original tender id", async () => {
  const request = {
    purpose: "goodwill" as const,
    amount: "5.00",
    extra: "0.00",
    way: "card-1",
    cashInstead: true as const,
  };
  const fetcher = vi.fn().mockResolvedValue(response({ parts: [] }));
  await new TillApi("", fetcher).giveBack("sale/1", {
    request,
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "correction", amount: "5.00", way: "card-1", lineIds: [] }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  });
  const body = JSON.parse(fetcher.mock.calls[0]![1].body as string);
  expect(body).toMatchObject({ cashInstead: true, way: "card-1" });
});

it("sends returned counts and the approved row amounts when refunding the rest", async () => {
  const allocation = { "line-1": { count: 1, cents: 500 } };
  const request = {
    purpose: "dishes" as const,
    lineIds: ["line-1"],
    portionCounts: { "line-1": 1 },
    allocation,
    amount: "5.00",
    extra: "0.00",
    way: "cash",
  };
  const expected = [
    { kind: "correction" as const, amount: "5.00", way: "cash", lineIds: ["line-1"], allocation },
  ];
  const press = {
    expected,
    reasonId: "reason-1",
    note: null,
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  };
  const fetcher = vi.fn().mockResolvedValue(response({ parts: [] }));
  await new TillApi("", fetcher).giveBack("sale/1", { request, ...press });
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toEqual({ ...request, ...press });
});

it("sends only the request's own fields, never another property found on it", async () => {
  const request = { purpose: "goodwill" as const, amount: "5.00", extra: "0.00", way: "cash" };
  const body = {
    request: { ...request, manualConfirmed: true } as GiveBackRequest,
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "refund" as const, amount: "5.00", way: "cash" }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  };
  const fetcher = vi.fn().mockResolvedValue(response({ parts: [] }));
  await new TillApi("", fetcher).giveBack("sale/1", body);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/give-back", {
    method: "POST",
    signal: expect.any(AbortSignal),
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...request,
      reasonId: "reason-1",
      note: null,
      expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
      refundsSeen: [],
      submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
    }),
  });
});

it("sends the corrective invoice's chosen way with the request's fields", async () => {
  const correctiveDelivery = { medium: "print" as const, printerId: "printer-2" };
  const request = { purpose: "goodwill" as const, amount: "5.00", extra: "0.00", way: "cash" };
  const body = {
    request: { ...request, correctiveDelivery },
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "refund" as const, amount: "5.00", way: "cash" }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  };
  const fetcher = vi.fn().mockResolvedValue(response({ parts: [] }));
  await new TillApi("", fetcher).giveBack("sale/1", body);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toEqual({
    ...request,
    correctiveDelivery,
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  });
});

it("lists the approvers holding every right a give-back needs", async () => {
  const fetcher = vi.fn().mockResolvedValue(response([]));
  await new TillApi("", fetcher).listApprovers(["sale.refund", "sale.rectify"]);
  expect(fetcher.mock.calls[0]![0]).toBe(
    "/api/adjustment-approvers?permission=sale.refund&permission=sale.rectify",
  );
});

it("keeps the collection cancellation on the confirmed card refund", async () => {
  const fetcher = vi.fn().mockResolvedValue(response({ parts: [] }));
  await new TillApi("", fetcher).giveBack("sale-1", {
    request: {
      purpose: "goodwill",
      amount: "25.00",
      extra: "3.00",
      way: "card-1",
      cancelCollectionId: "order-1",
    },
    reasonId: "reason-1",
    note: null,
    expected: [{ kind: "correction", amount: "25.00", way: "card-1", lineIds: [] }],
    refundsSeen: [],
    submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
  });
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toMatchObject({
    cancelCollectionId: "order-1",
    way: "card-1",
    amount: "25.00",
    extra: "3.00",
  });
});
