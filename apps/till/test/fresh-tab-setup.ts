import { beforeEach } from "vitest";
import * as pageSignIn from "../src/state/page-sign-in.js";

// Each test starts as a new tab would: with no sign-in noted by an earlier test's page.
beforeEach(() => pageSignIn.clear());

// These fixtures sign in to Tables and choose an order from there.
beforeEach(() => {
  for (const id of ["device", "till-dev", "d1", "h1", "till-1", "clock-device"]) {
    localStorage.setItem(
      "waitron.orderStart." + JSON.stringify([location.origin, id]),
      JSON.stringify({ start: "floor" }),
    );
  }
});
