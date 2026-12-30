import { expect, it } from "vitest";
import { AlertArrivals, stillOpen } from "./alert-arrivals.js";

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
  const listing = (key: string, since: string) => ({
    key,
    since,
    code: "fiscal.reconcile_not_checked",
  });
  const first = "2026-12-01T09:00:00.000Z";
  const later = "2026-12-03T09:00:00.000Z";
  arrivals.next([a("one")]);
  expect(arrivals.next([a("one"), listing("incident:1", first)])).toEqual([
    listing("incident:1", first),
  ]);
  expect(arrivals.next([a("one"), listing("incident:2", first)])).toEqual([]);
  // Handled and raised again while this browser was not listening: no empty list in between.
  expect(arrivals.next([a("one"), listing("incident:3", later)])).toEqual([
    listing("incident:3", later),
  ]);
  expect(arrivals.next([a("one")])).toEqual([]);
  expect(arrivals.next([a("one"), listing("incident:3", later)])).toEqual([
    listing("incident:3", later),
  ]);
});

it("keeps an alert as it was told while it is open, and drops it once it has gone", () => {
  const one = (minutes: number) => ({ key: "one", params: { minutes } });
  const told = one(1);
  expect(stillOpen([told, { key: "two", params: {} }], [one(2)])).toEqual([told]);
  expect(stillOpen([told], [])).toEqual([]);
});

it("keeps the list of invoices not checked when it is raised again under another key", () => {
  const listing = (key: string) => ({ key, since: "s", code: "fiscal.reconcile_not_checked" });
  expect(stillOpen([listing("incident:1")], [listing("incident:2")])).toEqual([
    listing("incident:1"),
  ]);
});

it("tells of the overpaid bills that are left when some of them are settled", () => {
  const overpaid = (...billIds: string[]) => ({
    key: "bill.overpaid",
    code: "bill.overpaid",
    params: { billIds, count: billIds.length },
  });
  expect(stillOpen([overpaid("A", "B")], [overpaid("A")])).toEqual([overpaid("A")]);
  expect(stillOpen([overpaid("A")], [overpaid("C")])).toEqual([]);
});
