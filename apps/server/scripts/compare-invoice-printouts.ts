import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { previewPrintJob, type PrintJobPreview } from "../src/print-job-preview.js";

// Each sample is read with its own checkout's letter pictures. Only the TOTAL's picture may differ.
const root = process.argv[2];
assert(root, "Pass the path to the checkout with the earlier samples");
const oldSource = resolve(root, "apps/server/src");
const old = (await import(pathToFileURL(resolve(oldSource, "print-job-preview.ts")).href)) as {
  previewPrintJob: typeof previewPrintJob;
};

function blocks(job: PrintJobPreview) {
  assert(!job.unsupported && !job.truncated && job.text.trim());
  return job.blocks;
}

for (const width of ["58mm", "80mm"]) {
  const name = `full-invoice-${width}.bin`;
  const before = readFileSync(resolve(oldSource, "testing", name));
  const after = readFileSync(resolve(process.argv[3] ?? "src/testing", name));
  const expected = old.previewPrintJob(before);
  const actual = previewPrintJob(after);
  assert.deepEqual(actual.text.split("\n"), expected.text.split("\n"));
  assert.equal(after.length, before.length);
  const earlier = blocks(expected);
  const changed = blocks(actual).filter((block, i) => !isDeepStrictEqual(block, earlier[i]));
  assert.deepEqual(
    changed.map((block) => block.kind === "image" && block.text?.split(" ")[0]),
    ["TOTAL"],
  );
  console.log(name, actual.text.split("\n").length, "matching lines, one picture changed");
}
