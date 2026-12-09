import { beforeEach } from "vitest";
import * as pageSignIn from "../src/state/page-sign-in.js";

// Each test starts as a new tab would: with no sign-in noted by an earlier test's page.
beforeEach(() => pageSignIn.clear());
