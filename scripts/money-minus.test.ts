import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { blankComments } from "../packages/shared/src/source-comments.js";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");

it("leaves the minus sign on Till and Dashboard amounts to the money formatter", () => {
  const sources = ["apps/till/src", "apps/dashboard/src"].flatMap((dir) =>
    sourceFilesIn(root, dir),
  );
  const offenders = sources
    .filter((file) => file.endsWith(".ts") && !/(?:\.test\b|\/test[-./]|\/testing\/)/.test(file))
    .filter((file) => {
      const source = blankComments(readFileSync(join(root, file), "utf8"));
      return /−(?:\$\{|\{amount\}|\\u2060\$\{)|\.replace\("-"\s*,\s*"(?:−|\\u2212)"\)/.test(source);
    });

  expect(offenders).toEqual([]);
});
