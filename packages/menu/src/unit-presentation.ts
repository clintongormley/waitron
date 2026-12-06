import {
  resolveContentText,
  resolveEnabledContentText,
  type ContentLanguages,
} from "@waitron/shared";
import type { Unit } from "@waitron/shared";
import type { UnitSnapshot } from "./pricing.js";
import { EACH_UNIT_ID } from "./unit-validation.js";

export function prepareUnitSnapshot(unit: UnitSnapshot, config: ContentLanguages): UnitSnapshot {
  return {
    ...unit,
    abbreviation: {
      [config.defaultLanguage]: unitPresentation(unit, config.defaultLanguage, config).abbreviation,
    },
  };
}

export function unitPresentation(
  unit: Pick<Unit, "name" | "abbreviation" | "staffName" | "staffAbbreviation">,
  language: string,
  config: ContentLanguages,
): { name: string; abbreviation: string } {
  return {
    name: resolveEnabledContentText(unit.name, language, config) || unit.staffName,
    abbreviation:
      resolveEnabledContentText(unit.abbreviation, language, config) || unit.staffAbbreviation,
  };
}

export function staffUnitPresentation(
  unit: Pick<Unit, "id" | "name" | "abbreviation" | "staffName" | "staffAbbreviation">,
  language: string,
  config: ContentLanguages,
): { name: string; abbreviation: string } {
  const presentation = unitPresentation(unit, language, config);
  if (unit.id !== EACH_UNIT_ID) return presentation;
  // The built-in unit's translations are part of the interface, even with other menu languages.
  return {
    name: resolveContentText(unit.name, language, language) || presentation.name,
    abbreviation:
      resolveContentText(unit.abbreviation, language, language) || presentation.abbreviation,
  };
}
