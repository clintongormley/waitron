import { expect, it, onTestFinished, vi } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { contractQuery, contractTitle } from "./contract-query.js";

it("reads one person's contract without counting as activity, whatever the id holds", async () => {
  const request = vi.fn(async () => ({ revision: 1 }));
  const query = contractQuery(request as never, "ana/1");
  expect(query.key).toBe("workforce:contract:ana/1");
  expect(await query.read()).toEqual({ revision: 1 });
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana%2F1", "GET", undefined, {
    passive: true,
  });
});

it("writes a name into the contract's title as typed", () => {
  const locale = currentLocale();
  onTestFinished(() => setLocale(locale));
  setLocale("en");
  expect(contractTitle("Ana $& Co")).toBe("Contract for Ana $& Co");
  expect(contractTitle()).toBe("Contract");
});
