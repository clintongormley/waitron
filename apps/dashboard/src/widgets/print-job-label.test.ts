import { expect, it, onTestFinished } from "vitest";
import type { PrintJobRow } from "../api/printing-api.js";
import { catalogues, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { printJobLabel } from "./print-job-label.js";

const ca = catalogues["ca-ES"]!;

it.each([
  ["en-GB", "corrective_invoice", "Invoice correction · R/2"],
  ["en-GB", "corrective_receipt", "Receipt correction · R/2"],
  ["en-GB", "cancellation_invoice", "Cancellation invoice · R/2"],
  ["en-GB", "cancellation_receipt", "Cancellation receipt · R/2"],
  ["en-GB", "replacement_invoice", "Replacement invoice correction · R/2"],
  ["en-GB", "replacement_receipt", "Replacement receipt correction · R/2"],
  ["en-GB", "receipt_credit", "Credit of a receipt · R/2"],
  ["es-ES", "corrective_invoice", `${es["printers.job_corrective_invoice"]} · R/2`],
  ["es-ES", "corrective_receipt", `${es["printers.job_corrective_receipt"]} · R/2`],
  ["es-ES", "cancellation_invoice", `${es["printers.job_cancellation_invoice"]} · R/2`],
  ["es-ES", "cancellation_receipt", `${es["printers.job_cancellation_receipt"]} · R/2`],
  ["es-ES", "replacement_invoice", `${es["printers.job_replacement_invoice"]} · R/2`],
  ["es-ES", "replacement_receipt", `${es["printers.job_replacement_receipt"]} · R/2`],
  ["es-ES", "receipt_credit", `${es["printers.job_receipt_credit"]} · R/2`],
  ["ca-ES", "corrective_invoice", `${ca["printers.job_corrective_invoice"]} · R/2`],
  ["ca-ES", "corrective_receipt", `${ca["printers.job_corrective_receipt"]} · R/2`],
  ["ca-ES-valencia", "cancellation_invoice", `${ca["printers.job_cancellation_invoice"]} · R/2`],
  ["ca-ES", "cancellation_receipt", `${ca["printers.job_cancellation_receipt"]} · R/2`],
  ["ca-ES", "replacement_invoice", `${ca["printers.job_replacement_invoice"]} · R/2`],
  ["ca-ES", "replacement_receipt", `${ca["printers.job_replacement_receipt"]} · R/2`],
  ["ca-ES", "receipt_credit", `${ca["printers.job_receipt_credit"]} · R/2`],
] as const)("names a %s %s printout", (locale, kind, label) => {
  const before = currentLocale();
  setLocale(locale);
  onTestFinished(() => setLocale(before));
  expect(printJobLabel({ printout: { kind, detail: "R/2" } } as PrintJobRow)).toBe(label);
});
