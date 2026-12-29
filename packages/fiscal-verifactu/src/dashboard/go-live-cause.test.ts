import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { goLiveCause } from "./go-live-cause.js";

const opening = currentLocale();
afterEach(() => setLocale(opening));

const tested = (status: string, ...rejectionCodes: (string | null)[]) => ({
  code: "go_live.refused",
  params: { reason: "fiscal_test", status, rejectionCodes },
});
const certificate = (reason: string) => ({
  code: "setup.certificate_refused",
  params: { reason, certificateTaxId: "A87654321" },
});
const unknownId = "the tax agency does not know the tax ID {taxId} with the name {legalName}.";
const wrongFormat = "the tax ID {taxId} has the wrong format.";

it.each([
  [tested("rejected", "4104"), unknownId, "change_details"],
  [tested("rejected", "4107"), unknownId, "change_details"],
  [tested("rejected", "1109"), unknownId, "change_details"],
  [tested("rejected", "4109"), wrongFormat, "change_details"],
  [tested("rejected", "4116"), wrongFormat, "change_details"],
  [tested("rejected"), "the tax agency refused the test.", undefined],
  [tested("uncertain"), "the tax agency did not answer the test.", undefined],
  [certificate("other_taxpayer"), "the certificate is for tax ID {nif}, not {taxId}.", undefined],
  [certificate("passphrase_wrong"), "the box cannot use this certificate.", undefined],
])("words %j", (error, clause, before) => {
  setLocale("en-GB");
  expect(goLiveCause(error, "before")).toMatchObject({ clause });
  expect(goLiveCause(error, "before")?.action).toBe(before);
  expect(goLiveCause(error, "failed")?.action).toBe(before ?? "start_again");
});

it("fills in the tax ID the certificate names", () => {
  expect(goLiveCause(certificate("other_taxpayer"), "failed")?.values).toEqual({
    nif: "A87654321",
  });
});

it("leaves what is not the tax agency's to the page", () => {
  const removed = { code: "setup.provisioning_secret_required", params: {} };
  expect(goLiveCause(removed, "before")).toBeUndefined();
  const { code } = tested("rejected");
  expect(goLiveCause({ code, params: { reason: "reader_test" } }, "failed")).toBeUndefined();
});
