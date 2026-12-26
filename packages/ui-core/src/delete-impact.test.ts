import { expectTypeOf, test } from "vitest";
import type * as shared from "@waitron/shared";
import type { DeleteImpact } from "./delete-impact.js";

// Checked by the typecheck; the run itself compares nothing.
test("the window's impact is the one the box answers", () => {
  expectTypeOf<DeleteImpact>().toEqualTypeOf<shared.DeleteImpact>();
});
