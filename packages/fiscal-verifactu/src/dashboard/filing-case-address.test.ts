import { describe, expect, it } from "vitest";
import { filingAlertCaseHref } from "./filing-case-address.js";

const singleCaseAlert = {
  code: "fiscal.filing_cases_open",
  screen: "fiscal-filing",
  params: { count: 1, registroId: "record/1" },
};

describe("filingAlertCaseHref", () => {
  it("links the only open case by its encoded record ID", () => {
    expect(filingAlertCaseHref(singleCaseAlert)).toBe("/fiscal-filing/case/record%2F1");
  });

  it("keeps a summary link only while its case remains in the supplied open list", () => {
    expect(filingAlertCaseHref(singleCaseAlert, new Set(["record/1", "record/2"]))).toBe(
      "/fiscal-filing/case/record%2F1",
    );
    expect(filingAlertCaseHref(singleCaseAlert, new Set(["record/2"]))).toBeUndefined();
  });

  it.each([
    { ...singleCaseAlert, code: "fiscal.registro_rechazado" },
    { ...singleCaseAlert, screen: "orders" },
    { ...singleCaseAlert, params: { ...singleCaseAlert.params, count: 2 } },
    { ...singleCaseAlert, params: { count: 1 } },
    { ...singleCaseAlert, params: { count: 1, registroId: "" } },
  ])("leaves an alert without an unambiguous filing case unlinked (%j)", (alert) => {
    expect(filingAlertCaseHref(alert)).toBeUndefined();
  });
});
