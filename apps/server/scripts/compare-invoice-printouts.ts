import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { previewPrintJob, type PrintJobPreview } from "../src/print-job-preview.js";

// Decode each sample with its own glyph table because the line heights differ.
const root = process.argv[2];
assert(root, "Pass the path to the checkout with 28-dot lines");
const oldSource = resolve(root, "apps/server/src");
const old = (await import(pathToFileURL(resolve(oldSource, "print-job-preview.ts")).href)) as {
  previewPrintJob: typeof previewPrintJob;
};

function lines(job: PrintJobPreview) {
  assert(!job.unsupported && !job.truncated && job.text.trim());
  return job.text.split("\n");
}

for (const [width, growth] of [
  ["58mm", 4860],
  ["80mm", 6144],
] as const) {
  const name = `full-invoice-${width}.bin`;
  const before = readFileSync(resolve(oldSource, "testing", name));
  const after = readFileSync(resolve(process.argv[3] ?? "src/testing", name));
  const expected = lines(old.previewPrintJob(before));
  assert.deepEqual(lines(previewPrintJob(after)), expected);
  assert.equal(after.length - before.length, growth);
  console.log(name, expected.length, "matching lines,", growth, "extra bytes");
}
