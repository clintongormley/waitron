import { expect, it } from "vitest";
import { isLowResolution } from "./image-quality.js";

it.each([
  [799, 900, true],
  [900, 799, true],
  [800, 900, false],
  [900, 800, false],
])("classifies a stored %i × %i photo as low resolution = %s", (width, height, low) => {
  expect(isLowResolution({ width, height })).toBe(low);
});
