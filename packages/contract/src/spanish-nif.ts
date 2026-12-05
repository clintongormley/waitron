export type SpanishNifKind = "personal" | "foreigner" | "tax-assigned-personal" | "entity";

export type SpanishNifResult =
  | { readonly valid: true; readonly normalized: string; readonly kind: SpanishNifKind }
  | { readonly valid: false; readonly reason: "empty" | "format" | "checksum" };

const NIF_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const ENTITY_CONTROL_LETTERS = "JABCDEFGHI";

function compact(value: string): string {
  return value.trim().toUpperCase().replace(/[\s-]/g, "");
}

function personalControl(number: string): string {
  return NIF_LETTERS[Number(number) % 23]!;
}

function entityControl(digits: string): { digit: string; letter: string } {
  let sum = 0;
  for (const [index, character] of [...digits].entries()) {
    const digit = Number(character);
    if (index % 2 === 0) {
      const doubled = digit * 2;
      sum += Math.floor(doubled / 10) + (doubled % 10);
    } else {
      sum += digit;
    }
  }
  const control = (10 - (sum % 10)) % 10;
  return { digit: String(control), letter: ENTITY_CONTROL_LETTERS[control]! };
}

export function validateSpanishNif(value: string): SpanishNifResult {
  const normalized = compact(value);
  if (normalized === "") return { valid: false, reason: "empty" };

  const dni = /^(\d{8})([A-Z])$/.exec(normalized);
  if (dni !== null) {
    return dni[2] === personalControl(dni[1]!)
      ? { valid: true, normalized, kind: "personal" }
      : { valid: false, reason: "checksum" };
  }

  const nie = /^([XYZ])(\d{7})([A-Z])$/.exec(normalized);
  if (nie !== null) {
    const prefix = { X: "0", Y: "1", Z: "2" }[nie[1] as "X" | "Y" | "Z"];
    return nie[3] === personalControl(`${prefix}${nie[2]}`)
      ? { valid: true, normalized, kind: "foreigner" }
      : { valid: false, reason: "checksum" };
  }

  const taxAssignedWithNumericBody = /^[KLM](\d{7})([A-Z])$/.exec(normalized);
  if (taxAssignedWithNumericBody !== null) {
    return taxAssignedWithNumericBody[2] === personalControl(taxAssignedWithNumericBody[1]!)
      ? { valid: true, normalized, kind: "tax-assigned-personal" }
      : { valid: false, reason: "checksum" };
  }

  if (/^[KLM][A-Z0-9]{7}[A-Z]$/.test(normalized)) {
    return { valid: true, normalized, kind: "tax-assigned-personal" };
  }

  const entity = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(normalized);
  if (entity !== null) {
    const control = entityControl(entity[2]!);
    const expected = /^[ABEH]$/.test(entity[1]!)
      ? [control.digit]
      : /^[NPQRSW]$/.test(entity[1]!)
        ? [control.letter]
        : [control.digit, control.letter];
    return expected.includes(entity[3]!)
      ? { valid: true, normalized, kind: "entity" }
      : { valid: false, reason: "checksum" };
  }

  return { valid: false, reason: "format" };
}
