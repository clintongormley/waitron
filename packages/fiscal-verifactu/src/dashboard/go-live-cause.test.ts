import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { goLiveCause } from "./go-live-cause.js";
import { ca, valencia } from "./strings-ca.js";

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
const incorrectId = "the tax agency says the tax ID {taxId} is incorrect.";

it.each([
  [tested("rejected", "4104"), unknownId, "change_details"],
  [tested("rejected", "4109"), incorrectId, "change_details"],
  [tested("rejected", "4115"), incorrectId, "change_details"],
  [tested("rejected", "4116"), incorrectId, "change_details"],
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
  const { values } = goLiveCause(certificate("other_taxpayer"), "failed")!;
  expect(values).toEqual({ nif: "A87654321" });
});

it("calls the tax agency by one name in Catalan and Valencian", () => {
  const words = [ca, valencia].flatMap((all) => Object.entries(all));
  const ours = words.filter(([key]) => key.includes("go_live"));
  expect(ours.filter(([, text]) => text.includes("Hisenda"))).toEqual([]);
});

it("leaves what is not the tax agency's to the page", () => {
  const removed = { code: "setup.provisioning_secret_required", params: {} };
  expect(goLiveCause(removed, "before")).toBeUndefined();
  const { code } = tested("rejected");
  expect(goLiveCause({ code, params: { reason: "reader_test" } }, "failed")).toBeUndefined();
});
