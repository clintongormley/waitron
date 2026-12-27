import { expect, it } from "vitest";
import { shownRoleName } from "@waitron/shared/src/i18n/person-list-labels.js";
import { ROLE_MEMBERSHIP_EMAIL_WORDS } from "../../email.js";

function names(locale: string) {
  return Object.fromEntries(
    (["staff", "supervisor", "manager", "admin"] as const).map((key) => [
      key,
      shownRoleName({ builtInKey: key, name: null }, [], locale).label,
    ]),
  );
}

it("names roles and words removals in English", () => {
  const copy = ROLE_MEMBERSHIP_EMAIL_WORDS.en;
  expect(names("en-GB")).toEqual({
    staff: "Staff",
    supervisor: "Supervisor",
    manager: "Manager",
    admin: "Admin",
  });
  expect(copy.removed.subject("Admin")).toBe("Role removed: Admin");
  expect(copy.removed.text("Editor", "Admin", "13 Nov 2026, 13:00")).toBe(
    "Editor removed you from Admin on 13 Nov 2026, 13:00.",
  );
});

it("names built-in roles in Spanish", () => {
  expect(names("es-ES")).toEqual({
    staff: "Empleado",
    supervisor: "Supervisor",
    manager: "Encargado",
    admin: "Administrador",
  });
});

it("words additions and removals in Spanish, preserving a custom role's name", () => {
  const copy = ROLE_MEMBERSHIP_EMAIL_WORDS.es;
  expect(copy.added.subject("Night service")).toBe("Rol añadido: Night service");
  expect(copy.added.text("Editor", "Night service", "13 nov 2026, 13:00")).toBe(
    "Editor te añadió al rol Night service el 13 nov 2026, 13:00.",
  );
  expect(copy.removed.subject("Administrador")).toBe("Rol quitado: Administrador");
  expect(copy.removed.text("Editor", "Administrador", "13 nov 2026, 13:00")).toBe(
    "Editor te quitó del rol Administrador el 13 nov 2026, 13:00.",
  );
});
