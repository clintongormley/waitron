import { expect, it } from "vitest";
import { isDay } from "./state.mjs";
import { TESTED_SYSTEM_DATE } from "./tested-date.mjs";

it("the tested date is a real day", () => expect(isDay(TESTED_SYSTEM_DATE)).toBe(true));
