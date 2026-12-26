import { expectTypeOf, test } from "vitest";
import type * as shared from "@waitron/shared";
import type { DeleteImpact } from "./delete-impact.js";

// `delete-impact.ts` writes `@waitron/shared`'s `DeleteImpact` again because the published package's
// declarations cannot name a workspace package. The typecheck compares the two; the run itself
// compares nothing.
test("the window's impact is the one the box answers", () => {
  expectTypeOf<DeleteImpact>().toEqualTypeOf<shared.DeleteImpact>();
});
