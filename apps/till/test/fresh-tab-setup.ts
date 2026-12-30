import { beforeEach } from "vitest";
import * as pageSignIn from "../src/state/page-sign-in.js";

// Each test starts as a new tab would: with no sign-in noted by an earlier test's page.
beforeEach(() => pageSignIn.clear());

// Nor with the person an earlier test, in this file or another, last signed in: the lock screen
// would start on that person.
beforeEach(() => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith("waitron.lastOperator.")) localStorage.removeItem(key);
});

// These fixtures sign in to Tables and choose an order from there.
beforeEach(() => {
  if (!customElements.get("till-app")) return;
  const tables = (id: string, origin = location.origin) =>
    localStorage.setItem(
      "waitron.orderStart." + JSON.stringify([origin, id]),
      JSON.stringify({ start: "floor" }),
    );
  for (const id of [
    "device",
    "till-dev",
    "d1",
    "h1",
    "till-1",
    "clock-device",
    "phone",
    "nfc-till",
  ]) {
    tables(id);
  }
  tables("till-dev", "https://box.deli.test");
});
