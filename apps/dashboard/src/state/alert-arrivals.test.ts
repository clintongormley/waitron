import { expect, it } from "vitest";
import { AlertArrivals } from "./alert-arrivals.js";

const a = (key: string) => ({ key });

it("raises nothing on the first read, then only keys missing from the previous read", () => {
  const arrivals = new AlertArrivals();
  expect(arrivals.next([a("one")])).toEqual([]);
  expect(arrivals.next([a("one"), a("two")])).toEqual([a("two")]);
  expect(arrivals.next([a("two")])).toEqual([]);
  // "one" cleared and came back: new again compared with the previous read.
  expect(arrivals.next([a("two"), a("one")])).toEqual([a("one")]);
});

it("starts over after reset", () => {
  const arrivals = new AlertArrivals();
  arrivals.next([a("one")]);
  arrivals.reset();
  expect(arrivals.next([a("two")])).toEqual([]);
});

it("announces the overpaid summary when a bill joins, even if another leaves", () => {
  const arrivals = new AlertArrivals();
  const summary = (...billIds: string[]) => ({
    key: "bill.overpaid",
    code: "bill.overpaid",
    params: { billIds, count: billIds.length },
  });
  expect(arrivals.next([summary("A")])).toEqual([]);
  expect(arrivals.next([summary("A", "B")])).toEqual([summary("A", "B")]);
  expect(arrivals.next([summary("B")])).toEqual([]);
  expect(arrivals.next([summary("C")])).toEqual([summary("C")]);
  expect(arrivals.next([summary("C")])).toEqual([]);
  arrivals.reset();
  expect(arrivals.next([summary("D")])).toEqual([]);
});

it("announces the alert for invoices not checked once, not when its list changes", () => {
  const arrivals = new AlertArrivals();
  const listing = (key: string) => ({ key, code: "fiscal.reconcile_not_checked" });
  arrivals.next([a("one")]);
  expect(arrivals.next([a("one"), listing("incident:1")])).toEqual([listing("incident:1")]);
  expect(arrivals.next([a("one"), listing("incident:2")])).toEqual([]);
  expect(arrivals.next([a("one")])).toEqual([]);
  expect(arrivals.next([a("one"), listing("incident:3")])).toEqual([listing("incident:3")]);
});
