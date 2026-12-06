import { CEREAL_KINDS, NUT_KINDS } from "@waitron/shared";
import { ALLERGEN_CODES, allergenName, allergenKindName } from "../i18n/domain.js";

export const ALLERGEN_CHOICES = ALLERGEN_CODES.flatMap((code) =>
  code === "gluten"
    ? CEREAL_KINDS.map((kind) => `${code}:${kind}`)
    : code === "nuts"
      ? NUT_KINDS.map((kind) => `${code}:${kind}`)
      : [code],
);

export function allergenChoiceName(choice: string): string {
  const [code, kind] = choice.split(":");
  return kind === undefined
    ? allergenName(code!)
    : `${allergenName(code!)} (${allergenKindName(kind)})`;
}
