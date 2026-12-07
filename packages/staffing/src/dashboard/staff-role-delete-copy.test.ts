import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { staffRoleDeleteCopy } from "./staff-role-delete-copy.js";
import { STAFFING_STRINGS } from "./strings.js";

const before = currentLocale();
afterEach(() => setLocale(before));
it.each(["en", "es"] as const)("confirms the holder count without a preview in %s", (locale) => {
  setLocale(locale);
  const copy = staffRoleDeleteCopy("Waiter", 3);
  expect(copy.note).toBe(
    STAFFING_STRINGS[locale]["staffing.role.delete_question"].replace("{count}", "3"),
  );
  expect(copy.confirm).toBe(STAFFING_STRINGS[locale]["staffing.role.delete"]);
});

it.each(["en", "es"] as const)("asks the question naming the staff role in %s", (locale) => {
  setLocale(locale);
  const copy = staffRoleDeleteCopy("Waiter", 0);
  expect(copy.heading).toBe(
    STAFFING_STRINGS[locale]["staffing.role.delete_heading"].replace("{name}", "Waiter"),
  );
  if (locale === "en") expect(copy.heading).toBe("Delete Waiter?");
  expect(copy.nameInHeading).toBe(true);
});

it.each(["en", "es"] as const)(
  "closes with the bold sentence that a deleted role cannot come back in %s",
  (locale) => {
    setLocale(locale);
    const copy = staffRoleDeleteCopy("Waiter", 2);
    expect(copy.irreversible).toBe(STAFFING_STRINGS[locale]["staffing.role.delete_irreversible"]);
    if (locale === "en") expect(copy.irreversible).toBe("This can't be undone.");
  },
);
