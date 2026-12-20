import { expect, it } from "vitest";
import { BUILT_IN_LABEL, PERSON_ROLE_NAMES, shownRoleName } from "./person-list-labels.js";

it("keeps the built-in badge visible in every translated catalogue", () => {
  for (const label of Object.values(BUILT_IN_LABEL)) expect(label).toMatch(/\S/);
});

it("qualifies only the built-in role when its displayed name matches a custom role", () => {
  const builtIn = { builtInKey: "manager", name: null } as const;
  const name = PERSON_ROLE_NAMES.manager["ca-ES"];
  const custom = { builtInKey: null, name: name.toLowerCase() };
  const roles = [builtIn, custom];
  const qualifier = BUILT_IN_LABEL["ca-ES"];
  const locale = "ca-ES-valencia";
  expect(shownRoleName(builtIn, roles, locale)).toEqual({
    name,
    qualifier,
    label: `${name} (${qualifier.toLowerCase()})`,
  });
  expect(shownRoleName(custom, roles, locale)).toEqual({ name: custom.name, label: custom.name });
  expect(shownRoleName(builtIn, [{ ...custom, name: "Chef" }], locale)).toEqual({
    name,
    label: name,
  });
});
