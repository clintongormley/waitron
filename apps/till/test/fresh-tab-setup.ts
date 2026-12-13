import { beforeAll, beforeEach } from "vitest";
import * as pageSignIn from "../src/state/page-sign-in.js";

// Each suite sees the till's own refusal box. Imported once the suite's modules have loaded, so a
// suite's `vi.mock` of a module the box also uses still applies.
beforeAll(async () => {
  await import("../src/widgets/foot-refusal.js");
});

// Each test starts as a new tab would: with no sign-in noted by an earlier test's page.
beforeEach(() => pageSignIn.clear());
