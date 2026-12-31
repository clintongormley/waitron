import { en, es, regionalDashboardCatalogues } from "./strings.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codeMessage, codeOf, fieldOf } from "./codes.js";
import { currentLocale, setLocale, t } from "./t.js";

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("resolves a known code to its Spanish copy", () => {
  expect(codeMessage("password.invalid", "es")).toBe("Contraseña incorrecta");
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia"])(
  "ends the unregistered passkey refusal with a full stop in %s",
  (locale) => {
    expect(codeMessage("passkey.not_registered", locale)).toMatch(/\.$/);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])(
  "explains a month file already in preparation in %s",
  (locale) => {
    expect(codeMessage("tax_office.export_running", locale)).toBe(
      "El servidor ja està preparant les factures d’un mes.",
    );
  },
);

it.each([
  ["ca-ES", "és gairebé"],
  ["ca-ES-valencia", "està quasi"],
])("gives the free and required disk space in %s", (locale, full) => {
  expect(
    codeMessage("tax_office.space_low", locale, {
      freeBytes: 2_300_000_000,
      neededBytes: 2_416_000_000,
    }),
  ).toBe(`El disc del servidor ${full} ple. Hi ha 2,3 GB lliures i el fitxer necessita 2,4 GB.`);
});

it.each([
  ["ca-ES", "aquest"],
  ["ca-ES-valencia", "este"],
])("gives the size of the file when disk space ran out in %s", (locale, file) => {
  expect(codeMessage("tax_office.space_ran_out", locale, { writtenBytes: 412_000_000 })).toBe(
    `El servidor s’ha quedat sense espai mentre preparava ${file} fitxer i l’ha esborrat. El fitxer ja ocupava 412 MB.`,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("words an invalid business-day time in %s", (locale) => {
  expect(codeMessage("venue.business_day_invalid", locale)).toBe("L’hora d’inici no és vàlida.");
});

it("explains that checking a backup needs free disk space", () => {
  expect(codeMessage("backup.staging_space_low", "en")).toContain("more free disk space");
  expect(codeMessage("backup.staging_space_low", "es")).toContain("más espacio libre en disco");
});

it("explains the size and free-space limits that can stop a backup check", () => {
  expect(codeMessage("restore.archive_resource_limit", "en")).toContain("size or disk space");
  expect(codeMessage("restore.archive_resource_limit", "es")).toContain(
    "tamaño o espacio en disco",
  );
});

it.each([
  ["en", "That device no longer exists."],
  ["es", "Ese dispositivo ya no existe."],
  ["ca-ES", "Aquest dispositiu ja no existeix."],
  ["ca-ES-valencia", "Este dispositiu ja no existix."],
])("ends the missing-device refusal with a full stop in %s", (locale, sentence) => {
  expect(codeMessage("device.not_found", locale)).toBe(sentence);
});

it("names the deleted menu in the shared Spanish refusal", () => {
  expect(codeMessage("menu.deleted", "es")).toBe("Se ha eliminado esta carta o este menú.");
});

it.each([
  ["en", "pair", "Pairing is still running. Its request expires in about 87 seconds."],
  ["es", "forget", "La desvinculación sigue en curso. La solicitud vence en unos 87 segundos."],
])(
  "names the running Bluetooth action and when its request expires in %s",
  (locale, kind, expected) => {
    expect(codeMessage("printer.bluetooth_command_busy", locale, { kind, seconds: 87 })).toBe(
      expected,
    );
  },
);

it("degrades an unknown code to the generic message, NEVER the raw code", () => {
  const message = codeMessage("totally.made.up", "en");
  expect(message).toBe("Request unsuccessful, please try again.");
  expect(message).not.toBe("totally.made.up");
});

it.each([
  ["ca-ES", "pair", "L’aparellament", "d’aquí"],
  ["ca-ES-valencia", "forget", "El desemparellament", "d’ací"],
] as const)(
  "keeps the Bluetooth request expiry in a printer refusal in %s",
  (locale, kind, action, when) => {
    expect(codeMessage("printer.bluetooth_command_busy", locale, { kind, seconds: 87 })).toBe(
      `${action} encara està en curs i la sol·licitud caduca ${when} a uns 87 segons.`,
    );
  },
);

it("degrades a prototype-chain code (toString/constructor) to GENERIC, never undefined", () => {
  for (const code of ["toString", "constructor", "valueOf", "hasOwnProperty"]) {
    expect(codeMessage(code, "en")).toBe("Request unsuccessful, please try again.");
  }
});

it("words an office printer refused as a receipt printer in both languages", () => {
  expect(codeMessage("printer.office_printer", "en")).toBe(
    "That is an office printer, not a receipt printer",
  );
  expect(codeMessage("printer.office_printer", "es")).toBe(
    "Es una impresora de oficina, no una impresora de tickets",
  );
});

// Setup admits only territories with VAT rates and later fixes the country and territory, so
// retrying never helps and the refusal names the in-place report button.
it("words a tax area with no VAT rates as a fault in Waitron, never as try again", () => {
  for (const locale of ["en", "es"] as const) {
    const message = codeMessage("vat_rate.area_unsupported", locale);
    expect(message).not.toBe(codeMessage("unknown.code", locale));
    expect(message).toContain(locale === "en" ? "fault in Waitron" : "fallo de Waitron");
    expect(message).toContain({ en, es }[locale]["problem_report.title"]);
  }
});

it("words the office-printer refusals in both languages", () => {
  for (const code of [
    "page_printer.not_found",
    "page_printer.not_printable",
    "page_printer.no_agent",
  ]) {
    for (const locale of ["en", "es"] as const) {
      expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown.code", locale));
    }
  }
  expect(codeMessage("page_printer.not_found", "en")).toBe("That office printer wasn't found.");
});

it("words a Cloud connection with nothing left to finish in both languages, naming Connect to Cloud", () => {
  expect(codeMessage("cloud.request_not_found", "en")).toBe(
    "This box has no Cloud connection request waiting to finish.",
  );
  expect(codeMessage("cloud.request_not_found", "es")).toBe(
    "Este servidor no tiene ninguna solicitud de conexión con Cloud pendiente de terminar.",
  );
});

it("resolves a known code to its English copy", () => {
  expect(codeMessage("password.invalid", "en")).toBe("Incorrect password");
});

it("falls back to English for a known code in an unknown language", () => {
  expect(codeMessage("password.invalid", "fr")).toBe("Incorrect password");
});

it("strips a region subtag before the language lookup", () => {
  expect(codeMessage("totp.invalid", "es-ES")).toBe("Código incorrecto");
});

it("defaults to the active locale when none is passed", () => {
  expect(codeMessage("passkey.registered")).toBe("Llave de acceso añadida");
  setLocale("en");
  expect(codeMessage("passkey.registered")).toBe("Passkey added");
});

it("has actionable copy for Google login failures", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of ["google.invalid", "google.already_linked", "google.second_factor_required"]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});

it("has a sentence for each roster/shift/convenio code (shift-planning slice 1)", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "roster.draft_exists",
    "roster.not_draft",
    "roster.not_found",
    "roster.already_published",
    "roster.period_already_published",
    "shift.not_found",
    "shift.invalid",
    "convenio.not_found",
    "swap.not_found",
    "swap.not_decidable",
    "absence.not_found",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});

it.each(["en", "es"])("finishes the device-profile refusal with a full stop in %s", (locale) => {
  expect(codeMessage("device_profile.in_use", locale)).toMatch(/\.$/);
});

it("has a sentence for each in-use delete code (device-profile follow-ons)", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of ["device_profile.in_use"]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(code);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
  }
});

it("words each refusal of the old main box's data download in both languages", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of [
    "handover.old_box_data_unavailable",
    "handover.old_box_data_wipe_ordered",
    "handover.old_box_unreachable",
    "handover.old_box_data_refused",
    "handover.old_box_data_too_large",
    "handover.old_box_data_busy",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
});

describe("codeOf", () => {
  it("returns the code when the rejection carries one", () => {
    expect(codeOf({ code: "x" })).toBe("x");
  });

  it("falls back to server.internal when the rejection carries no code", () => {
    expect(codeOf({})).toBe("server.internal");
  });

  it("falls back to server.internal for a plain Error (no code)", () => {
    expect(codeOf(new Error("boom"))).toBe("server.internal");
  });

  it("prefers the code over a supplied fallback", () => {
    expect(codeOf({ code: "z" }, "f")).toBe("z");
  });

  it("uses the supplied fallback when the rejection carries no code", () => {
    // The passkey flows pass this fallback so a code-less rejection reads as a verification failure.
    expect(codeOf({}, "passkey.verification_failed")).toBe("passkey.verification_failed");
  });
});

it("places a translation refusal beside its language's name, and any other by the field it names", () => {
  expect(fieldOf({ code: "menu_section.translation_required", params: { language: "en" } })).toBe(
    "names-en",
  );
  expect(fieldOf({ code: "menu_section.invalid", params: { field: "internalName" } })).toBe(
    "internalName",
  );
  // A translation refusal naming no language falls back like any other.
  expect(fieldOf({ code: "menu_section.translation_required", params: { field: "names" } })).toBe(
    "names",
  );
  expect(fieldOf({ code: "management.request_invalid" })).toBe("_form");
  expect(fieldOf(new Error("down"))).toBe("_form");
});

it("names approved time off when a manager cannot approve a swap", () => {
  expect(codeMessage("swap.on_leave", "en")).toBe("This person has approved time off that day.");
});

it("has a sentence for each staff self-service code (my-schedule portal)", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "swap.not_permitted",
    "swap.return_shift_not_owned",
    "swap.started",
    "swap.suspended",
    "swap.not_acceptable",
    "absence.overlaps",
    "absence.invalid",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});

it("says an inspection-only sign-in reaches Invoices alone, in both languages", () => {
  expect(codeMessage("authorization.inspection_only", "en")).toBe(
    "This sign-in can only see Invoices for the tax office.",
  );
  expect(codeMessage("authorization.inspection_only", "es")).toBe(
    "Esta sesión solo puede ver Facturas para Hacienda.",
  );
});

it("has a sentence for each gate and request-screen code the management routes answer", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of [
    "management_session.required",
    "management_session.expired",
    "person.suspended",
    "authorization.not_permitted",
    "authorization.inspection_only",
    "management.request_invalid",
    "shared.invalid_id",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
  }
});

it("has a sentence for each printing code (Impresoras screen)", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of ["printer.invalid_config", "printer.not_found", "agent.not_found"]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});

it("has a sentence for each purchase-invoice code (Compras screen)", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of [
    "purchase.not_found",
    "purchase.duplicate",
    "purchase.invalid",
    "shared.invalid_decimal",
    "shared.decimal_overflow",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
  }
  expect(codeMessage("shared.invalid_decimal", "en")).toBe("The value is invalid.");
  expect(codeMessage("shared.invalid_decimal", "es")).toBe("El valor no es válido.");
});

it("has a sentence for a missing menu", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  expect(codeMessage("menu.not_found", "es")).not.toBe("menu.not_found");
  expect(codeMessage("menu.not_found", "es")).not.toBe(GENERIC_ES);
  expect(codeMessage("menu.not_found", "en")).not.toBe(GENERIC_EN);
});

it("has a sentence for the allergen declaration codes", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of ["allergen.invalid_code"]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});
it("has a sentence for each options/extras list code the dashboard can be answered with", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of [
    "options.invalid",
    "options.not_found",
    "options.translation_required",
    "extras.invalid",
    "extras.not_found",
    "extras.translation_required",
  ]) {
    expect(codeMessage(code, "es")).not.toBe(code);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(code);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
  }
});

it("has English and Spanish copy for an archive Save's refusal of unreadable bucket copy settings", () => {
  const code = "backup.stream_settings_unreadable";
  expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
});

it("has English and Spanish copy for a failed archive bucket test and a key change whose record failed", () => {
  for (const code of ["backup.archive_test_failed", "backup.rotation_metadata_failed"]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for a test email with no account address and a backup change with no settings", () => {
  for (const code of ["email.test_recipient_missing", "backup.not_configured"]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for each way one backup destination's call can fail", () => {
  for (const code of [
    "backup.destination_timed_out",
    "backup.destination_cancelled",
    "backup.destination_key_invalid",
    "backup.destination_object_too_large",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for the two refusals that keep variants out of extras lists", () => {
  for (const code of ["extras.product_has_variants", "product.offered_as_extra"]) {
    expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for a menu price refused on a product with variants", () => {
  const code = "menu_item.has_variants";
  expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
});

it("has English and Spanish copy for a bucket Save refused while the venue has a standby", () => {
  const code = "backup.spare_stream_active";
  expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  expect(codeMessage(code, "en")).toContain("This venue already has a spare box.");
  expect(codeMessage(code, "es")).toContain("Este local ya tiene un servidor de reserva.");
  for (const language of ["en", "es"] as const)
    expect(codeMessage(code, language)).not.toMatch(/cannot be removed|no se puede retirar/);
});

// The bucket-copy routes' status map (`STATUS` in apps/server/src/stream-api.ts). Its fallback tag,
// `backup.stream_failed`, is a log tag only: the error boundary answers an error that is not an
// application error as `server.internal` (packages/server-kit/src/error-boundary.ts).
it("has English and Spanish copy for every code in the bucket-copy routes' status map", () => {
  for (const code of [
    "management_session.required",
    "management_session.expired",
    "person.suspended",
    "authorization.not_permitted",
    "backup.request_invalid",
    "backup.stream_config_unsafe",
    "backup.recovery_key_too_short",
    "backup.not_primary",
    "backup.reload_in_progress",
    "backup.stream_test_failed",
    "backup.stream_not_configured",
    "backup.archive_namespace_overlap",
    "backup.archive_settings_unreadable",
    "backup.recovery_key_missing",
    "backup.stream_request_failed",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it.each(["backup.not_enabled", "backup.run_in_progress"])(
  "explains the manual backup refusal %s in English and Spanish",
  (code) => {
    expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  },
);

it("has English and Spanish copy for each menu section code", () => {
  for (const code of [
    "menu_section.not_found",
    "menu_section.invalid",
    "menu_section.translation_required",
    "menu_section.member_cycle",
    "menu_section.member_duplicate",
    "menu_section.wrong_role",
    "menu_section.membership_invalid",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("words each booking profile refusal in every staff language", () => {
  for (const code of [
    "booking_profile.not_found",
    "booking_profile.name_taken",
    "booking_profile.invalid",
    "booking_profile.painted",
  ]) {
    const wordings = ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].map((locale) => {
      expect(codeMessage(code, locale), code).not.toBe(codeMessage("test.unmapped_code", locale));
      return codeMessage(code, locale);
    });
    expect(new Set(wordings).size, code).toBe(wordings.length);
  }
});

it("says which profile is painted, and where", () => {
  const params = {
    name: "$& Busy",
    seasons: ["Autumn", "Winter"],
    specialDays: ["Good Friday"],
    dates: ["2026-12-24"],
  };
  expect(codeMessage("booking_profile.painted", "en", params)).toBe(
    "$& Busy is still painted in the calendar: Autumn, Winter, Good Friday, and 24 Dec 2026.",
  );
  expect(
    codeMessage("booking_profile.painted", "es-ES", { ...params, seasons: [], specialDays: [] }),
  ).toBe("$& Busy sigue pintado en el calendario: 24 dic 2026.");
});

it("has English and Spanish copy for each theme code", () => {
  for (const code of ["theme.name_taken", "theme.not_found"]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for each Device Home Page code", () => {
  for (const code of ["menu.shortcut_unreachable"]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it.each(["en", "es"])("names the Device Home Page in a refused shortcut (%s)", (language) => {
  setLocale(language);
  const name = language === "en" ? "device home page" : "pantalla inicial";
  expect(codeMessage("menu.shortcut_unreachable", language).toLowerCase()).toContain(name);
});

it("has English and Spanish copy for each menu publication code", () => {
  for (const code of [
    "menu_publication.overtakes_queued",
    "menu_publication.not_found",
    "menu_publication.not_queued",
    "menu_publication.time_past",
    "menu_publication.unchanged",
    "menu_publication.time_skipped",
    "menu_publication.time_repeated",
    "time_zone.unreadable",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
  expect(codeMessage("menu_publication.overtakes_queued", "en")).toBe(
    "A version that is already scheduled would go live in the wrong order.",
  );
  expect(codeMessage("menu_publication.overtakes_queued", "es")).toBe(
    "Una versión ya programada se publicaría en el orden equivocado.",
  );
});

it("has English and Spanish copy for a publish refused because the menu changed", () => {
  const code = "menu.changed_since_preview";
  expect(codeMessage(code, "en")).toBe(
    "This menu changed after the preview was shown, so it was not published.",
  );
  expect(codeMessage(code, "es")).toBe(
    "Esta carta ha cambiado después de mostrar la vista previa, así que no se ha publicado.",
  );
});

it("has English and Spanish copy for each refusal of a live menu patch", () => {
  const english: Record<string, string> = {
    "menu_patch.base_changed":
      "Another version went live while you were patching. Changes that still fit can be kept.",
    "menu_patch.declarations_changed":
      "Allergens, diets or scheduled versions changed while you were reviewing. Nothing was put live.",
    "menu_patch.unchanged": "These values are already live. Nothing was saved.",
    "menu_patch.not_published":
      "This menu has never been published, so there is nothing live to patch.",
    "menu_patch.invalid": "Check this value.",
  };
  const spanish: Record<string, string> = {
    "menu_patch.base_changed":
      "Otra versión se ha publicado mientras corregías la carta. Las correcciones que todavía encajan se pueden conservar.",
    "menu_patch.declarations_changed":
      "Los alérgenos, las dietas o las versiones programadas han cambiado mientras revisabas. No se ha publicado nada.",
    "menu_patch.unchanged": "Estos valores ya están publicados. No se ha guardado nada.",
    "menu_patch.not_published":
      "Esta carta no se ha publicado nunca, así que no hay nada publicado que corregir.",
    "menu_patch.invalid": "Revisa este valor.",
  };
  for (const [code, text] of Object.entries(english)) {
    expect(codeMessage(code, "en"), code).toBe(text);
    expect(codeMessage(code, "es"), code).toBe(spanish[code]);
  }
});

it("explains the test and live key mismatch in Galician", () => {
  expect(codeMessage("payment.credential_environment_mismatch", "gl-ES")).toContain(
    "de probas ou real",
  );
});

it("distinguishes a pending payment from a locked order in Galician", () => {
  expect(codeMessage("payment.not_stuck", "gl-ES")).toContain("xa non está pendente");
  expect(codeMessage("payment.resolve_unsupported", "gl-ES")).toContain("pagamento pendente");
});

it("has a sentence of its own for each refusal of a stuck card payment's check", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "payment.not_stuck",
    "payment.resolve_unsupported",
    "payment.outcome_unknown",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
  }
});

it.each([
  ["ca-ES", "aquest proveïdor de targetes"],
  ["ca-ES-valencia", "este proveïdor de targetes"],
] as const)("names the provider that Waitron cannot query in %s", (locale, provider) => {
  expect(codeMessage("payment.resolve_unsupported", locale)).toContain(provider);
});

it("has the sentence of its own for each refusal of recording a held payment's outcome", () => {
  expect(codeMessage("payment.hold_not_found", "en")).toBe("That payment is no longer held.");
  expect(codeMessage("payment.hold_not_found", "es")).toBe("Ese pago ya no está retenido.");
  expect(codeMessage("payment.hold_already_recorded", "en")).toBe(
    "Someone has already recorded what was done with that payment.",
  );
  expect(codeMessage("payment.hold_already_recorded", "es")).toBe(
    "Alguien ya ha registrado qué se hizo con ese pago.",
  );
});

it("has a sentence in both languages for each refusal of a manager's action on a bill payment or refund", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "bill.payment_not_found",
    "bill.payment_not_stuck",
    "bill.payment_outcome_unconfirmed",
    "bill.refund_not_found",
    "bill.refund_not_stuck",
    "bill.refund_outcome_unconfirmed",
    "bill.attestation_contradicted",
    "pin.invalid",
    "pin.throttled",
    "payment.not_refundable",
    "payment.refund_exceeds_capture",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es"), code).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has a sentence in both languages for each refusal of a box's removal", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "membership.node_not_found",
    "membership.not_primary",
    "membership.node_is_primary",
    "membership.reset_statement_required",
    "membership.standby_joined",
    "membership.write_contended",
    "handover.operation_in_progress",
    "handover.return_outstanding",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
});

it("has a sentence in both languages for each refusal of Will not return", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of ["handover.return_not_outstanding"]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
});

it("names the active handover that blocks the request", () => {
  expect(codeMessage("handover.operation_in_progress", "en")).toBe(
    "This request was refused because a handover is already in progress.",
  );
  expect(codeMessage("handover.operation_in_progress", "es")).toBe(
    "La solicitud se ha rechazado porque ya hay un traspaso en curso.",
  );
});

it("has a sentence in both languages for each refusal of clearing a box", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "membership.node_not_removed",
    "membership.chart_too_large",
    "membership.cleared_list_full",
    "membership.revoked_duplicate",
    "membership.revoked_node_listed",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
  for (const language of ["en", "es"] as const) {
    expect(codeMessage("membership.cleared_list_full", language)).not.toBe(
      codeMessage("membership.chart_too_large", language),
    );
  }
});

it("words the refusals Remove and Clear share so they fit both actions", () => {
  for (const code of ["membership.not_primary", "membership.node_is_primary"]) {
    expect(codeMessage(code, "en")).toMatch(/remove.*clear|clear.*remove/i);
    expect(codeMessage(code, "es")).toMatch(/retirar.*quitar|quitar.*retirar/i);
  }
});

it("has English and Spanish copy for each unit code", () => {
  for (const code of [
    "unit.precision_invalid",
    "unit.not_found",
    "unit.in_use",
    "unit.translation_required",
    "unit.target_not_found",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it.each([
  [
    "ca-ES",
    "La unitat que heu triat ja no existeix.",
    "No es pot eliminar aquesta unitat perquè encara hi ha productes que la fan servir.",
  ],
  [
    "ca-ES-valencia",
    "La unitat que heu triat ja no existix.",
    "No es pot eliminar esta unitat perquè encara hi ha productes que la fan servir.",
  ],
])("explains unit move and deletion refusals in %s", (locale, target, inUse) => {
  expect(codeMessage("unit.target_not_found", locale)).toBe(target);
  expect(codeMessage("unit.in_use", locale)).toBe(inUse);
});

it("names the duplicate unit in English and Spanish and explains a refusal without its name", () => {
  const code = "unit.name_taken";
  const params = { name: "Crate $&" };
  expect.soft(codeMessage(code, "en", params)).toBe("Another unit is already called Crate $&.");
  expect.soft(codeMessage(code, "es", params)).toBe("Ya hay otra unidad llamada Crate $&.");
  expect(codeMessage(code, "en")).toBe("Another unit already uses that name.");
  expect(codeMessage(code, "es")).toBe("Ya hay otra unidad con ese nombre.");
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "inserts the duplicate unit name literally in %s",
  (locale) => {
    expect(codeMessage("unit.name_taken", locale, { name: "Crate $&" })).toBe(
      "Ja hi ha una altra unitat amb el nom «Crate $&».",
    );
    expect(codeMessage("unit.name_taken", locale)).toBe(
      "Ja hi ha una altra unitat amb el mateix nom.",
    );
  },
);

it("says a booking's table needs clearing in both languages", () => {
  expect(codeMessage("table.needs_clearing", "en")).toBe("That table still needs clearing.");
  expect(codeMessage("table.needs_clearing", "es")).toBe("Esa mesa está por recoger.");
});

it("says a booking's table needs moving in both languages", () => {
  expect(codeMessage("table.needs_moving", "en")).toBe("That table still needs moving.");
  expect(codeMessage("table.needs_moving", "es")).toBe("Esa mesa está por mover.");
});

it("says a booking's table is off today's plan in both languages", () => {
  expect(codeMessage("table.taken_off", "en")).toBe("That table is off today's plan.");
  expect(codeMessage("table.taken_off", "es")).toBe("Esa mesa está quitada hoy.");
});

it("says a booking's table is in an area with no table service, in both languages", () => {
  expect(codeMessage("service_zone.mode_incompatible", "en")).toBe(
    "That table's area has no table service. Edit the booking and choose a table in an area with table service",
  );
  expect(codeMessage("service_zone.mode_incompatible", "es")).toBe(
    "La zona de esa mesa no tiene servicio de mesa. Edita la reserva y elige una mesa de una zona con servicio de mesa",
  );
});

it("has a sentence of its own for an unsupported language, in both languages", () => {
  expect(codeMessage("locale.unsupported", "en")).toBe("That language isn't available.");
  expect(codeMessage("locale.unsupported", "es")).toBe("Ese idioma no está disponible.");
});

it("says a required content language cannot be removed, in both languages", () => {
  expect(codeMessage("content.language_required", "en")).toBe(
    "Waitron keeps this language enabled for venues in this region, so it cannot be removed.",
  );
  expect(codeMessage("content.language_required", "es")).toBe(
    "Waitron mantiene este idioma activado en los locales de esta región, así que no se puede quitar.",
  );
});

it("says why a receipt language cannot be changed, in both languages", () => {
  expect(codeMessage("receipt.language_fixed", "en")).toBe(
    "This venue's region fixes the receipt language, so another one cannot be chosen.",
  );
  expect(codeMessage("receipt.language_fixed", "es")).toBe(
    "La región del local fija el idioma del recibo, así que no se puede elegir otro.",
  );
  expect(codeMessage("receipt.language_orders_open", "en")).toBe(
    "Some orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
  );
  expect(codeMessage("receipt.language_orders_open", "es")).toBe(
    "Algunos pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
  );
});

it("says a category delete deleted nothing because the categories' contents changed", () => {
  expect(codeMessage("category.contents_changed", "en")).toBe(
    "What these categories hold has changed, so nothing was deleted.",
  );
  expect(codeMessage("category.contents_changed", "es")).toBe(
    "Lo que contienen estas categorías ha cambiado, así que no se ha eliminado nada.",
  );
});

it("says a printer a device cannot use may have been switched off, in the printer line's word", () => {
  expect(codeMessage("device.binding_invalid", "en")).toBe(
    "This profile cannot use that printer or card reader, or it has been switched off.",
  );
  expect(codeMessage("device.binding_invalid", "es")).toBe(
    "Este perfil no puede usar esa impresora o lector de tarjetas, o se ha desactivado.",
  );
});

it("says disabled, never deactivated, for a record that is switched off and kept", () => {
  expect(codeMessage("person.self_deactivation", "en")).toBe(
    "You cannot disable the account you are signed in with.",
  );
  expect(codeMessage("person.self_deactivation", "es")).toBe(
    "No puedes deshabilitar la cuenta con la que has iniciado sesión.",
  );
  expect(codeMessage("person.suspended", "en")).toBe(
    "The account you were signed in with is disabled.",
  );
  expect(codeMessage("person.suspended", "es")).toBe(
    "La cuenta con la que habías iniciado sesión está deshabilitada.",
  );
  expect(codeMessage("payment.provider_in_use", "es")).toBe(
    "Este proveedor todavía tiene lectores de tarjetas activados.",
  );
});

it("names an unsupported menu format in both languages", () => {
  expect(codeMessage("menu.reset_required", "en")).toBe(
    "This venue has a menu in an unsupported format.",
  );
  expect(codeMessage("menu.reset_required", "es-ES")).toBe(
    "Este local tiene una carta en un formato no compatible.",
  );
});

it("says that a variant can no longer be used here, in English and Spanish", () => {
  expect(codeMessage("product.variant_not_found", "en")).toBe(
    "This variant can no longer be used here.",
  );
  expect(codeMessage("product.variant_not_found", "es")).toBe(
    "Esta variante ya no se puede usar aquí.",
  );
});

it.each([
  ["en", "That print agent no longer exists."],
  ["es-ES", "Ese agente de impresión ya no existe."],
  ["ca-ES", "Aquest agent d’impressió ja no existeix."],
  ["ca-ES-valencia", "Este agent d’impressió ja no existix."],
] as const)("shows the missing print agent refusal as a sentence in %s", (locale, sentence) => {
  expect(codeMessage("agent.not_found", locale)).toBe(sentence);
});

it("says that a product no longer exists, in English and Spanish", () => {
  expect(codeMessage("product.not_found", "en")).toBe("This product no longer exists.");
  expect(codeMessage("product.not_found", "es")).toBe("Este producto ya no existe.");
});

it.each([
  "content.translation_stale",
  "content.translation_unavailable",
  "content.translation_batch_invalid",
  "content.translation_refused",
])("has actionable English and Spanish copy for %s", (code) => {
  for (const language of ["en", "es"]) {
    expect(codeMessage(code, language)).not.toBe(codeMessage("unmapped", language));
  }
});

it.each([
  ["en", "The translation could not be saved."],
  ["es-ES", "No se pudo guardar la traducción."],
  ["ca-ES", "No s’ha pogut desar la traducció."],
  ["ca-ES-valencia", "No s’ha pogut guardar la traducció."],
] as const)("names a refused translation in %s", (locale, sentence) => {
  expect(codeMessage("content.translation_refused", locale)).toBe(sentence);
});

it("says a card reader the provider did not remove is switched off, in English and Spanish", () => {
  expect(codeMessage("reader.unpair_failed", "en")).toBe(
    "The card provider didn't confirm the removal, so the card reader is switched off.",
  );
  expect(codeMessage("reader.unpair_failed", "es")).toBe(
    "El proveedor de pagos no confirmó la eliminación, así que el lector de tarjetas está desactivado.",
  );
});

it("says a card reader is already being removed, in English and Spanish", () => {
  expect(codeMessage("reader.unpair_in_progress", "en")).toBe(
    "That card reader is already being removed.",
  );
  expect(codeMessage("reader.unpair_in_progress", "es")).toBe(
    "Ese lector de tarjetas ya se está eliminando.",
  );
});

it("says a card reader was being removed while it was being added, in English and Spanish", () => {
  expect(codeMessage("reader.removed_while_adding", "en")).toBe(
    "That card reader was being removed while it was being added.",
  );
  expect(codeMessage("reader.removed_while_adding", "es")).toBe(
    "Ese lector de tarjetas se estaba eliminando mientras se añadía.",
  );
});

it.each(["en", "es"])("hierarchy deletion refusals have actionable %s messages", (language) => {
  for (const code of [
    "service_zone.not_found",
    "department.not_found",
    "department.last_active",
    "zone.order_in_progress",
    "zone.transfer_pending",
    "zone.profile_in_use",
    "department.order_in_progress",
    "department.transfer_pending",
    "department.profile_in_use",
    "zone.table_in_use",
    "table.delivery_in_progress",
    "table.booked",
  ]) {
    expect(codeMessage(code, language)).not.toBe(codeMessage("test.unmapped_code", language));
    expect(codeMessage(code, language)).not.toBe(code);
  }
});

it("explains why an extra cannot move independently in both languages", () => {
  expect(codeMessage("ticket.extra_not_movable", "en")).toBe("Extras cannot be moved separately");
  expect(codeMessage("ticket.extra_not_movable", "es")).toBe(
    "Los extras no se pueden pasar por separado",
  );
});

it("has its own English and Spanish copy for a reader id the provider does not know", () => {
  const code = "reader.reference_unknown";
  expect(codeMessage(code, "en")).toBe("The payment provider has no reader with this ID");
  expect(codeMessage(code, "es")).toBe("El proveedor de pagos no tiene ningún lector con este ID");
});

it("ends the already-waiting delivery refusal with a full stop, like the delivery lines beside it", () => {
  expect(codeMessage("invoice_delivery.active", "en")).toBe(
    "This invoice is already waiting for delivery.",
  );
  expect(codeMessage("invoice_delivery.active", "es")).toBe(
    "Esta factura ya está pendiente de entrega.",
  );
});

// The order detail's email routes (`STATUS` in apps/server/src/orders-api.ts, and the codes
// `requestEmailDelivery` and `retryEmailDelivery` throw).
it("says that invoice email is unavailable, in English and Spanish", () => {
  expect(codeMessage("invoice_delivery.email_unavailable", "en")).toBe(
    "Invoice email is unavailable.",
  );
  expect(codeMessage("invoice_delivery.email_unavailable", "es")).toBe(
    "No se puede enviar la factura por correo.",
  );
});

it.each([
  "invoice_delivery.active",
  "invoice_delivery.printer_invalid",
  "invoice_delivery.email_unavailable",
  "invoice_delivery.full_invoice_required",
  "invoice_delivery.not_found",
])("ends %s with a full stop in English and Spanish", (code) => {
  expect(codeMessage(code, "en")).toMatch(/[^.]\.$/);
  expect(codeMessage(code, "es")).toMatch(/[^.]\.$/);
});

// The order detail's Print invoice and Download PDF routes (`STATUS` in apps/server/src/orders-api.ts,
// and the codes `requestPrintDelivery` and `readInvoiceDocument` throw).
it("has English and Spanish copy for every refusal of Print invoice and Download PDF", () => {
  for (const code of [
    "device.forbidden_action",
    "invoice_delivery.active",
    "invoice_delivery.printer_invalid",
    "invoice_delivery.full_invoice_required",
    "invoice_delivery.not_found",
    "submission.id_reused",
    "working_order.not_found",
    "authorization.not_permitted",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it.each([
  ["ca-ES", "Aquesta factura ja està pendent de lliurament."],
  ["ca-ES-valencia", "Esta factura ja està pendent de lliurament."],
])("explains an already queued invoice delivery in %s", (locale, words) => {
  expect(codeMessage("invoice_delivery.active", locale)).toBe(words);
});

it("says the box has no backup key", () => {
  expect(codeMessage("backup.recovery_key_missing", "en")).toBe("This box holds no backup key.");
  expect(codeMessage("backup.recovery_key_missing", "es")).toBe(
    "Este servidor no tiene clave de las copias.",
  );
});

it("explains an insecure connection or an unreadable request for a recovery pack", () => {
  expect(codeMessage("recovery.pack_connection_insecure", "en")).toBe(
    "The box refused the recovery request because the connection was not secure.",
  );
  expect(codeMessage("recovery.pack_connection_insecure", "es")).toBe(
    "El servidor ha rechazado la solicitud de recuperación porque la conexión no era segura.",
  );
  expect(codeMessage("recovery.pack_invalid", "en")).toBe(
    "The box could not read the request for a recovery pack. This is a fault in Waitron.",
  );
  expect(codeMessage("recovery.pack_invalid", "es")).toBe(
    "El servidor no pudo leer la solicitud de un paquete de recuperación. Es un fallo de Waitron.",
  );
});

it("words a master key that is not the current one, the no-master-key refusal both key dialogs share, and a backup key held too short", () => {
  expect(codeMessage("promotion.break_glass_invalid", "en")).toBe(
    "That is not the current master key.",
  );
  expect(codeMessage("promotion.break_glass_invalid", "es")).toBe(
    "Esa no es la clave maestra actual.",
  );
  expect(es["master_key_refusal.no_master_key"]).toBe("Este local aún no tiene clave maestra.");
  expect(codeMessage("backup.recovery_key_too_short", "en")).toBe(
    "The backup key this box holds is too short.",
  );
  expect(codeMessage("backup.recovery_key_too_short", "es")).toBe(
    "La clave de las copias que tiene este servidor es demasiado corta.",
  );
});

it("words the backup key change's refusal of a held key number the box cannot read", () => {
  expect(codeMessage("backup.key_number_unknown", "en")).toBe(
    "This box cannot read the number of its backup key. Changing it could make a key that a removed box still holds, so nothing was changed.",
  );
  expect(codeMessage("backup.key_number_unknown", "es")).toBe(
    "Este servidor no puede leer el número de la clave de las copias. Cambiarla podría crear una clave que aún tiene un servidor retirado, así que no se ha cambiado nada.",
  );
});

it("words a module's unreadable settings generally, since a personal-data download shows it too", () => {
  expect(codeMessage("module.config_invalid", "en")).toBe(
    "A module's settings on this box could not be read, so this could not be done. Nothing was changed.",
  );
  expect(codeMessage("module.config_invalid", "es")).toBe(
    "No se han podido leer los ajustes de un módulo en este servidor, así que no se ha podido hacer. No se ha cambiado nada.",
  );
});

it("words each Translate all code in both languages", () => {
  for (const code of [
    "content.suggestion_job_running",
    "content.suggestion_consent_required",
    "content.suggestion_limit_reached",
    "content.suggestion_service_unavailable",
    "content.suggestion_expired",
    "content.suggestion_not_found",
  ])
    for (const locale of ["en", "es"] as const)
      expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown.code", locale));
  expect(codeMessage("content.suggestion_limit_reached", "en")).toBe(
    "This month's translation limit is reached.",
  );
  expect(codeMessage("content.suggestion_limit_reached", "es")).toBe(
    "Se ha alcanzado el límite de traducción de este mes.",
  );
});

it("explains each manager refusal for a post-invoice refund in both languages", () => {
  for (const code of [
    "tender.refund_not_found",
    "tender.refund_not_stuck",
    "tender.refund_outcome_unconfirmed",
    "tender.attestation_contradicted",
  ]) {
    for (const language of ["en", "es"] as const) {
      const message = codeMessage(code, language);
      expect(message, code).not.toBe(codeMessage("test.unmapped_code", language));
      expect(message.length, code).toBeGreaterThan(15);
    }
  }
});

it("words a missing or expired clock check in both languages", () => {
  expect(codeMessage("clock.check_expired", "en")).toBe("The check took too long.");
  expect(codeMessage("clock.check_expired", "es")).toBe("La comprobación ha tardado demasiado.");
});

it("words a refusal while the start's time is unconfirmed in both languages", () => {
  expect(codeMessage("clock.unconfirmed", "en")).toBe(
    "Not recorded: the box is waiting for its time to be confirmed.",
  );
  expect(codeMessage("clock.unconfirmed", "es")).toBe(
    "No se ha registrado: el servidor espera a que se confirme su hora.",
  );
});

it("says a product the box waits to date was not saved, rather than not recorded", () => {
  expect(en["editor.clock_unconfirmed"]).toBe(
    "Not saved: the box is waiting for its time to be confirmed.",
  );
  expect(es["editor.clock_unconfirmed"]).toBe(
    "No se ha guardado: el servidor espera a que se confirme su hora.",
  );
});

it("words a short name another table already uses, in English and Spanish", () => {
  const code = "table.short_name_taken";
  expect(codeMessage(code, "en")).toBe("Another table already uses that short name");
  const spanish = codeMessage(code, "es");
  expect(spanish).not.toBe(codeMessage("unknown.code", "es"));
  expect(spanish).not.toBe(codeMessage(code, "en"));
});

it("has English and Spanish copy for a recovery pack asked for insecurely or from another site", () => {
  for (const code of ["recovery.pack_connection_insecure", "recovery.pack_origin_refused"]) {
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage("test.unmapped_code", "en"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("has English and Spanish copy for a change sent from another page", () => {
  const code = "management.origin_refused";
  expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
});

it("has English and Spanish copy for a recovery pack request the box could not read", () => {
  const code = "recovery.pack_invalid";
  expect(codeMessage(code, "en")).not.toBe(codeMessage("test.unmapped_code", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("test.unmapped_code", "es"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
});

it("has a sentence in both languages for the box's refused or failed clock set", () => {
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  for (const code of ["clock.set_refused", "clock.set_failed"]) {
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
  }
});

it.each([
  ["unchecked", "venue.time_zone_wait"],
  ["missing", "venue.time_zone_confirm"],
  ["invalid", "venue.time_zone_confirm"],
  ["restart_required", "venue.time_zone_restart"],
  ["unexpected", "venue.time_zone_wait"],
] as const)("explains zone admission %s without offering the wrong action", (reason, key) => {
  expect(codeMessage("venue.time_zone_not_ready", "en-GB", { reason })).toBe(en[key]);
  expect(codeMessage("venue.time_zone_not_ready", "es-ES", { reason })).toBe(es[key]);
  for (const locale of ["ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
    const catalogue: Readonly<Record<string, string>> = regionalDashboardCatalogues[locale];
    expect(codeMessage("venue.time_zone_not_ready", locale, { reason })).toBe(
      catalogue[key] ??
        (locale === "ca-ES-valencia" ? regionalDashboardCatalogues["ca-ES"][key] : undefined),
    );
  }
  expect(codeMessage("venue.time_zone_not_ready", "en-GB", { reason })).not.toBe(
    codeMessage("unknown", "en-GB"),
  );
});

it("says why trading is stopped when the venue time zone is unconfirmed", () => {
  expect(codeMessage("venue.time_zone_not_ready", "en-GB", { reason: "missing" })).toBe(
    "Trading is stopped until the venue's time zone is confirmed.",
  );
  expect(codeMessage("venue.time_zone_not_ready", "es-ES", { reason: "missing" })).toBe(
    "El servicio está detenido hasta que se confirme la zona horaria del local.",
  );
});

describe("receipt language refusal while orders are open", () => {
  const code = "receipt.language_orders_open";

  it("names a single open order in English and Spanish", () => {
    expect(codeMessage(code, "en-GB", { count: 1 })).toBe(
      "1 order at this venue is still in progress in the current receipt language, so it cannot be changed yet.",
    );
    expect(codeMessage(code, "es-ES", { count: 1 })).toBe(
      "1 pedido de este local sigue en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
    );
  });

  it("names how many open orders in English and Spanish", () => {
    expect(codeMessage(code, "en-GB", { count: 3 })).toBe(
      "3 orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
    );
    expect(codeMessage(code, "es-ES", { count: 3 })).toBe(
      "3 pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"])("keeps the open order count in %s", (locale) => {
    expect(codeMessage(code, locale, { count: 1 })).toBe(
      "No es pot canviar l’idioma dels tiquets mentre hi ha 1 comanda oberta.",
    );
    expect(codeMessage(code, locale, { count: 3 })).toBe(
      "No es pot canviar l’idioma dels tiquets mentre hi ha 3 comandes obertes.",
    );
  });

  it("keeps the general sentence when the refusal carries no count", () => {
    for (const params of [undefined, {}, { count: "3" }]) {
      expect(codeMessage(code, "en-GB", params)).toBe(
        "Some orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
      );
      expect(codeMessage(code, "es-ES", params)).toBe(
        "Algunos pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
      );
    }
  });
});

it("has a sentence in both languages for these handover refusals", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "handover.request_invalid",
    "handover.step_out_of_order",
    "handover.promotion_running",
    "handover.superseded_during_start",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es")).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
  }
});

it("words a handover a newer list of boxes stopped as what happened, not as a fault", () => {
  expect(codeMessage("handover.superseded_during_start", "en")).toBe(
    "Another box took over or the venue’s list of boxes changed.",
  );
  expect(codeMessage("handover.superseded_during_start", "es")).toBe(
    "Otro servidor ha pasado a llevar el local o ha cambiado la lista de servidores.",
  );
});

it("keeps the fault wording for a true restriction conflict", () => {
  expect(codeMessage("handover.restriction_conflict", "en")).toContain("fault in Waitron");
  expect(codeMessage("handover.restriction_conflict", "es")).toContain("fallo de Waitron");
});

it("explains why the test inbox is unavailable", () => {
  expect(codeMessage("email.test_inbox_unavailable", "en")).toBe(
    "This box does not save account emails.",
  );
  expect(codeMessage("email.test_inbox_unavailable", "es")).toBe(
    "Este servidor no guarda los correos de las cuentas.",
  );
});

it("words a test email no longer in the inbox in both languages", () => {
  expect(codeMessage("email.message_not_found", "en")).toBe("This email is no longer available.");
  expect(codeMessage("email.message_not_found", "es")).toBe("Este correo ya no está disponible.");
});

// A deferred close's refusals (apps/server/src/deferred-close.ts).
it.each([
  [
    "deferred_close.ineligible",
    "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or owes nothing",
    "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o no debe nada",
  ],
  [
    "deferred_close.conflict",
    "This bill's total or invoice details have changed since you opened it.",
    "El total o los datos de factura de esta cuenta han cambiado desde que la abriste.",
  ],
])("explains close-deferred refusal %s in English and Spanish", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("the backup-settings refusal says this box keeps selling and to try again in a minute", () => {
  expect(codeMessage("handover.backup_settings_differ", "en")).toBe(
    "The spare does not hold this box's backup settings, so it did not accept the handover. This box keeps selling, and sends the spare its settings by itself.",
  );
  expect(codeMessage("handover.backup_settings_differ", "es")).toBe(
    "El servidor de reserva no tiene los ajustes de copia de seguridad de este servidor, así que no ha aceptado el traspaso. Este servidor sigue vendiendo y le envía sus ajustes solo.",
  );
});

it.each(["en", "es"] as const)(
  "explains the next step for retained-money refusals (%s)",
  (locale) => {
    for (const code of [
      "bill.allocation_changed",
      "bill.tip_not_allowed",
      "bill.nothing_outstanding",
      "order.payment_in_flight",
      "bill.refund_in_progress",
    ]) {
      expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown.code", locale));
    }
  },
);

it.each([
  [
    "en",
    "Saved print data is removed after a week. This receipt or invoice can no longer be reprinted here.",
    "Orders",
    "week",
    "refund receipts",
  ],
  [
    "es",
    "Los datos de impresión guardados se eliminan al cabo de una semana. Este recibo o factura ya no se puede reimprimir desde aquí.",
    "Pedidos",
    "semana",
    "recibos de devolución",
  ],
])(
  "distinguishes expired receipt and invoice print data from other expired print data in %s",
  (locale, sale, orders, week, refunds) => {
    expect(codeMessage("print_job.sale_payload_expired", locale)).toBe(sale);
    const opaque = codeMessage("print_job.payload_expired", locale);
    expect(opaque).toContain(refunds);
    expect(opaque).toContain(week);
    expect(opaque).not.toContain(orders);
  },
);

it("explains an invalid contains tag in both languages", () => {
  expect(codeMessage("diet.invalid_contains_tag", "en")).toBe(
    "Choose a valid dietary contains tag",
  );
  expect(codeMessage("diet.invalid_contains_tag", "es")).toBe(
    "Elige una etiqueta dietética válida",
  );
});

it.each([
  [
    "box.shutdown_in_progress",
    "This box is paused for shutdown.",
    "Este servidor está en pausa para apagarse.",
  ],
  [
    "box.shutdown_unavailable",
    "Checked shutdown is unavailable. It requires the main box, and that box must not send backups to Waitron Cloud. It needs saved backups switched on with at least one destination, or a numbered backup key when there are no saved backup settings. If the venue has other boxes, there can only be one, and it must be a joined spare this box can reach. Checked shutdown cannot check a spare and a live backup to your backup location together.",
    "El apagado con comprobación no está disponible. Requiere el servidor principal, y que este no envíe copias a Waitron Cloud. Necesita que las copias guardadas estén activadas y tengan al menos un destino, o una clave de copia numerada si no hay ajustes de copia guardados. Si el local tiene otros servidores, solo puede haber uno y tiene que ser un servidor de reserva vinculado y accesible desde este servidor. El apagado con comprobación no puede verificar a la vez un servidor de reserva y una copia en directo en la ubicación de la copia de seguridad.",
  ],
  [
    "box.shutdown_bucket_unchecked",
    "Waitron could not confirm that your backup location received the final update.",
    "Waitron no pudo confirmar que la ubicación de la copia de seguridad recibió la última actualización.",
  ],
])("explains the shutdown refusal %s in both languages", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it.each([
  ["ca-ES", "un servidor de reserva i una còpia en directe a la ubicació de la còpia de seguretat"],
  [
    "ca-ES-valencia",
    "un servidor de reserva i una còpia en directe a la ubicació de la còpia de seguretat",
  ],
  [
    "gl-ES",
    "un servidor de reserva e unha copia en directo na túa localización das copias de seguridade",
  ],
  ["eu-ES", "ordezko zerbitzaria eta segurtasun-kopien kokapenera bidalitako zuzeneko kopia"],
])("distinguishes the spare from the live backup location at shutdown in %s", (locale, words) => {
  expect(codeMessage("box.shutdown_unavailable", locale)).toContain(words);
});

it("uses the Galician backup location name in a shutdown refusal", () => {
  expect(codeMessage("box.shutdown_bucket_unchecked", "gl-ES")).toBe(
    "Waitron non puido confirmar que a última actualización chegase á localización das copias de seguridade.",
  );
});

it.each([
  [
    "handover.stepping_down",
    "This box is handing over or has handed over the venue, so it refused this action.",
    "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción.",
  ],
  [
    "handover.known_handover",
    "This box has already handed over the venue.",
    "Este servidor ya ha traspasado el local.",
  ],
  [
    "handover.peer_unknown",
    "The sending box is not trusted for this request.",
    "El servidor que envía la solicitud no está autorizado para hacerla.",
  ],
  [
    "handover.not_stepped_down",
    "The old box has not confirmed that it stopped for this handover.",
    "El servidor antiguo no ha confirmado que se haya detenido para este traspaso.",
  ],
  [
    "handover.operation_unknown",
    "That box has no record of this handover.",
    "Ese servidor no tiene constancia de este traspaso.",
  ],
  [
    "handover.final_copy_changed",
    "The old box’s venue data changed after its final copy was made. Another copy is being requested.",
    "Los datos del local en el servidor antiguo han cambiado después de hacer su copia final. Se está solicitando otra copia.",
  ],
  [
    "handover.source_unreachable",
    "This box could not complete this handover step. It retries by itself.",
    "Este servidor no ha podido completar este paso del traspaso. Lo reintenta solo.",
  ],
  [
    "handover.not_a_spare",
    "This box is not a spare and cannot accept this handover.",
    "Este servidor no es de reserva y no puede aceptar este traspaso.",
  ],
  [
    "handover.membership_mismatch",
    "The boxes disagree about the venue or its list of boxes, or the sender is not listed as main.",
    "Los servidores no coinciden en el local o en su lista de servidores, o el remitente no figura como principal.",
  ],
  [
    "handover.indicator_untrusted",
    "The final copy’s description could not be verified as coming from the old box.",
    "No se ha podido verificar que la descripción de la copia final venga del servidor antiguo.",
  ],
  [
    "handover.copy_damaged",
    "This copy failed its database check. A controlled handover requests another copy, but that cannot repair invalid data on the old box.",
    "Esta copia no ha superado la comprobación de su base de datos. Un traspaso controlado pide otra copia, pero eso no repara datos inválidos en el servidor antiguo.",
  ],
  [
    "handover.chain_broken",
    "The records in this copy failed their check, so this box has not taken over.",
    "Los registros de esta copia no han superado su comprobación, así que este servidor no ha tomado el relevo.",
  ],
  [
    "handover.preparation_state_too_large",
    "The saved module preparations leave too little room to accept this handover. This is a fault in Waitron; retrying the same copy will not make that file smaller.",
    "Los preparativos de módulos guardados dejan demasiado poco espacio para aceptar este traspaso. Es un fallo de Waitron; reintentar con la misma copia no reduce ese archivo.",
  ],
  [
    "handover.summary_mismatch",
    "The copy’s contents do not match the old box’s description. Repeating the check does not repair that copy.",
    "El contenido de la copia no coincide con la descripción del servidor antiguo. Repetir la comprobación no repara esa copia.",
  ],
  [
    "handover.summary_unreadable",
    "This box could not read the copy’s contents to check them.",
    "Este servidor no ha podido leer el contenido de la copia para comprobarlo.",
  ],
  [
    "handover.copy_lacks_destination",
    "This copy has no usable record of this spare. A controlled handover needs a spare that has finished joining.",
    "Esta copia no tiene un registro válido de este servidor de reserva. Un traspaso controlado requiere un servidor de reserva que haya terminado de unirse.",
  ],
  [
    "handover.authoriser_not_permitted",
    "The person who authorised this handover lacks Manage boxes permission in this copy.",
    "La persona que autorizó este traspaso no tiene permiso de Gestionar servidores en esta copia.",
  ],
  [
    "handover.preparation_state_unusable",
    "This box cannot read or add to its module preparation file, so it has not placed the accepted copy. This is a fault in Waitron or this box’s disk.",
    "Este servidor no puede leer o ampliar su archivo de preparación de módulos, así que no ha colocado la copia aceptada. Es un fallo de Waitron o del disco de este servidor.",
  ],
  [
    "handover.accepted_copy_missing",
    "The accepted copy is no longer on this box’s disk. This is a fault in Waitron or this box’s disk.",
    "La copia aceptada ya no está en el disco de este servidor. Es un fallo de Waitron o del disco de este servidor.",
  ],
  [
    "handover.indicator_mismatch",
    "The final copy’s description cannot be read or does not match this handover.",
    "La descripción de la copia final no se puede leer o no corresponde a este traspaso.",
  ],
  [
    "handover.copy_check_failed",
    "This box could not finish checking the copy, so it has not taken over. A controlled handover retries by itself.",
    "Este servidor no ha podido terminar de comprobar la copia, así que no ha tomado el relevo. Un traspaso controlado lo reintenta solo.",
  ],
  [
    "provisioning.database_ahead",
    "The database contains changes this version of Waitron does not recognise.",
    "La base de datos contiene cambios que esta versión de Waitron no reconoce.",
  ],
  [
    "handover.settings_unreadable",
    "This box could not read the settings needed for handover.",
    "Este servidor no ha podido leer los ajustes necesarios para el traspaso.",
  ],
  [
    "handover.destination_settings_unreadable",
    "The spare could not read the settings needed for handover.",
    "El servidor de reserva no ha podido leer los ajustes necesarios para el traspaso.",
  ],
])("explains handover refusals for %s in both languages", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("offer-space and key refusals keep the space, sales and key details in EN and ES", () => {
  for (const [locale, copy, reserve, stopped, key] of [
    [
      "en",
      "two whole copies",
      "space kept free so the box can start",
      "keeps selling",
      "different",
    ],
    ["es", "dos copias enteras", "espacio que se mantiene libre", "sigue vendiendo", "distinta"],
  ] as const) {
    const room = codeMessage("handover.no_room_at_offer", locale);
    expect(room).toContain(copy);
    expect(room).toContain(reserve);
    expect(room).toContain(stopped);
    const keys = codeMessage("handover.key_ring_mismatch", locale);
    expect(keys).toContain(key);
  }
});

it("a source preflight refusal says sales continue in both languages", () => {
  expect(codeMessage("handover.source_check_failed", "en")).toBe(
    "This box could not verify the venue data for handover. Sales continue here.",
  );
  expect(codeMessage("handover.source_check_failed", "es")).toBe(
    "Este servidor no ha podido verificar los datos del local para el traspaso. Las ventas continúan aquí.",
  );
});

it("says how far a month file had got when the box ran short of space, in the language's style", () => {
  const params = { writtenBytes: 1_200_000_000 };
  expect(codeMessage("tax_office.space_ran_out", "en", params)).toBe(
    "The box ran short of disk space while preparing this file, so it stopped and deleted it. The file had already reached 1.2 GB.",
  );
  expect(codeMessage("tax_office.space_ran_out", "es", params)).toBe(
    "El servidor se quedó sin espacio en disco mientras preparaba este archivo, así que lo detuvo y lo borró. El archivo ya ocupaba 1,2 GB.",
  );
});

it("explains a rounded shortfall for the invoice file", () => {
  const params = { freeBytes: 1_960_000_000, neededBytes: 2_000_000_000 };
  expect(codeMessage("tax_office.space_low", "en", params)).toBe(
    "The box has less free space than this file needs (about 2 GB).",
  );
});

it("words the tax office's month-file refusals, with the disk's sizes in the language's style", () => {
  const params = { freeBytes: 2_200_000_000, neededBytes: 2_415_919_104 };
  expect(codeMessage("tax_office.space_low", "en", params)).toBe(
    "The box's disk is nearly full: it has 2.2 GB free, and preparing this file needs 2.4 GB.",
  );
  expect(codeMessage("tax_office.space_low", "es", params)).toBe(
    "El disco del servidor está casi lleno: tiene 2,2 GB libres y preparar este archivo necesita 2,4 GB.",
  );
  expect(codeMessage("tax_office.download_missing", "en")).toBe(
    "This file is no longer on the box.",
  );
  expect(codeMessage("tax_office.download_missing", "es")).toBe(
    "Este archivo ya no está en el servidor.",
  );
});

it.each([
  ["en", "setPrice", "0.00 to 10,000.00"],
  ["es", "surcharge", "0,00 a 10.000,00"],
  ["en", "lines", "20 inclusion lines"],
  ["es", "courseId", "orden de plato que siga disponible"],
  ["ca-ES", "setPrice", "El preu del menú tancat ha d’estar entre 0,00 i 10.000,00."],
])("explains an invalid set-menu field in %s (%s)", (locale, field, expected) => {
  expect(codeMessage("set_menu.invalid", locale, { field })).toContain(expected);
});

it.each([
  ["en", 3, "Daily menu", "Daily menu has 3 problems."],
  ["es", 3, "Daily menu", "Daily menu tiene 3 problemas."],
  ["ca-ES", 1, "Daily $& {count}", "Daily $& {count} té 1 problema."],
  ["ca-ES", 3, "Daily menu", "Daily menu té 3 problemes."],
])(
  "names the set menu and its publication problems in %s (count %i)",
  (locale, count, name, expected) => {
    const message = codeMessage("set_menu.not_publishable", locale, {
      name,
      count,
    });
    expect(message).toBe(expected);
  },
);

it.each([
  ["en", "This item is no longer on the menu."],
  ["es", "Este artículo ya no está en la carta."],
])("explains a missing menu item in %s", (locale, explanation) => {
  expect(codeMessage("menu_item.not_found", locale)).toContain(explanation);
});

it("has a sentence in both languages for each refusal of a box asking to join", () => {
  const GENERIC_EN = codeMessage("test.unmapped_code", "en");
  const GENERIC_ES = codeMessage("test.unmapped_code", "es");
  for (const code of [
    "membership.held_untrusted",
    "mirror.join_not_found",
    "mirror.join_not_confirmed",
    "mirror.join_in_progress",
    "mirror.join_other_approved",
    "mirror.join_stopped_after_listing",
    "mirror.spare_already_joined",
    "mirror.bucket_stream_active",
    "mirror.clocks_apart",
    "mirror.standby_name_taken",
    "mirror.membership_full",
    "mirror.standby_removed",
    "mirror.standby_invalid",
    "mirror.not_provisioned",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(GENERIC_EN);
    expect(codeMessage(code, "es"), code).not.toBe(GENERIC_ES);
    expect(codeMessage(code, "es"), code).not.toBe(codeMessage(code, "en"));
  }
});

it("names the other spare when Add as spare is refused", () => {
  expect(codeMessage("mirror.join_other_approved", "en")).toBe(
    "Another box is being added as a spare, or was added a moment ago.",
  );
  expect(codeMessage("mirror.join_other_approved", "es")).toBe(
    "Se está añadiendo otro servidor como reserva, o se añadió hace un momento.",
  );
});

it("says the new box has yet to confirm Join", () => {
  expect(codeMessage("mirror.join_not_confirmed", "en")).toBe(
    "The new box has not chosen Join yet.",
  );
  expect(codeMessage("mirror.join_not_confirmed", "es")).toBe(
    "Aún no se ha elegido Unirse en el servidor nuevo.",
  );
});

it("words the takeaway VAT refusals without a rate or reason in both languages", () => {
  for (const locale of ["en", "es"] as const) {
    for (const code of ["product.takeaway_vat_changed", "product.takeaway_vat_history"]) {
      const message = codeMessage(code, locale);
      expect(message).not.toBe(codeMessage("unknown.code", locale));
      expect(message).not.toContain("{");
      expect(codeMessage(code, locale, { reason: "other", rate: 7 })).toBe(message);
    }
  }
});

it("writes a takeaway VAT refusal's rate in the language asked for, not the screen's", () => {
  expect(currentLocale()).toBe("es-ES");
  expect(codeMessage("product.takeaway_vat_changed", "en", { rate: "7.50" })).toBe(
    "Its takeaway VAT changed to 7.5% while you were editing.",
  );
});

it("words each takeaway VAT refusal's rate and reason in Spanish", () => {
  const history = (reason: string) => ({ reason, productRate: "10.00" });
  expect(codeMessage("product.takeaway_vat_changed", "es", { rate: "21.00" })).toBe(
    "Su IVA para llevar cambió a 21 % mientras lo editabas.",
  );
  expect(codeMessage("product.takeaway_vat_changed", "es", { rate: null })).toBe(
    "Su IVA para llevar pasó a ser el de su producto mientras lo editabas.",
  );
  expect(codeMessage("product.takeaway_vat_history", "es", history("own_rate_before_today"))).toBe(
    "Esta variante tenía un IVA para llevar propio antes de hoy, así que lo conserva. El tipo actual de su producto es del 10 %.",
  );
  expect(codeMessage("product.takeaway_vat_history", "es", history("scheduled_changes"))).toBe(
    "Esta variante tiene cambios de IVA para llevar programados, así que conserva un IVA propio.",
  );
});

it("ends the missing purchase invoice refusal with a full stop in English and Spanish", () => {
  expect(codeMessage("purchase.not_found", "en")).toBe("That purchase invoice could not be found.");
  expect(codeMessage("purchase.not_found", "es")).toBe("No se ha encontrado esa factura recibida.");
});

it.each(["device.join_mismatch", "join_request.claimed", "join_request.not_found"])(
  "ends every language's %s sentence with a full stop",
  (code) => {
    for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])
      expect(codeMessage(code, locale), locale).toMatch(/\.$/);
  },
);

it.each([
  [
    "customer_menu.style_is_default",
    "This is the venue’s default style.",
    "Este es el estilo predeterminado del local.",
  ],
  [
    "customer_menu.style_in_use",
    "Some menus still use this style.",
    "Hay cartas que aún usan este estilo.",
  ],
  [
    "customer_menu.not_published",
    "This menu has not been published yet.",
    "Esta carta aún no se ha publicado.",
  ],
  [
    "module.disabled",
    "Payments is off or waiting for restart.",
    "Pagos está desactivado o pendiente de reinicio.",
  ],
  [
    "department.last_active",
    "This is the last active department.",
    "Este es el último departamento activo.",
  ],
  ["zone.order_in_progress", "This zone has open orders.", "Hay pedidos abiertos en esta zona."],
  [
    "zone.transfer_pending",
    "There are pending transfers to this zone.",
    "Hay traslados pendientes a esta zona.",
  ],
  [
    "department.order_in_progress",
    "This department has open orders.",
    "Hay pedidos abiertos en este departamento.",
  ],
  [
    "department.transfer_pending",
    "This department has pending transfers.",
    "Hay traslados pendientes en este departamento.",
  ],
  [
    "department.profile_in_use",
    "A device profile still uses this department.",
    "Un perfil de dispositivo sigue usando este departamento.",
  ],
  [
    "zone.table_in_use",
    "Tables in this zone still have open visits.",
    "Hay visitas abiertas en las mesas de esta zona.",
  ],
  [
    "table.delivery_in_progress",
    "A delivery to this table is in progress.",
    "Hay una entrega en curso a esta mesa.",
  ],
  ["table.booked", "This table has bookings.", "Esta mesa tiene reservas."],
  ["table.merged", "That table is joined to another.", "Esa mesa está unida a otra."],
  [
    "convenio.not_found",
    "The venue’s working-time rules have not been set up.",
    "Las reglas de jornada del local no están configuradas.",
  ],
])("explains the reason for %s without instructions", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("words each refusal of a booking's no-show or cancel that files a correction, in both languages", () => {
  expect(
    [
      "sale.correction_not_admitted",
      "invoice_correction.already_open",
      "sale.correction_history_unusable",
    ].map((code) => [codeMessage(code, "en"), codeMessage(code, "es")]),
  ).toEqual([
    ["This receipt or invoice cannot be corrected.", "Este ticket o factura no se puede corregir."],
    [
      "A correction to this receipt or invoice is already under way.",
      "Ya hay una corrección en curso de este ticket o factura.",
    ],
    [
      "The earlier corrections to this receipt or invoice cannot be read.",
      "No se pueden leer las correcciones anteriores de este ticket o factura.",
    ],
  ]);
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])("uses the time zone page wording in %s", (locale) => {
  expect(codeMessage("venue.time_zone_invalid", locale)).toBe(
    t("zone_repair.invalid_zone", locale),
  );
  expect(codeMessage("venue.time_zone_conversion_failed", locale)).toBe(
    t("zone_repair.conversion_failed", locale),
  );
  expect(codeMessage("venue.time_zone_repair_not_needed", locale)).toBe(
    t("zone_repair.not_needed", locale),
  );
});

it.each([
  ["bill.not_overpaid", "nothing paid over"],
  ["copied_bill.unanswered", "whether it was paid"],
  ["bill.dish_holds_goodwill", "part of a refund"],
  ["bill.overpaid_changed", "has changed"],
  ["bill.refund_exceeds_payment", "more than can be refunded"],
  ["bill.refund_unsupported", "can't be refunded automatically"],
  ["tender.refund_in_progress", "still waiting for the card company's answer"],
])("explains the settlement refusal %s in each dashboard language", (code, reason) => {
  expect(codeMessage(code, "en")).toContain(reason);
  for (const locale of ["es", "ca-ES", "ca-ES-valencia", "gl-ES"]) {
    const message = codeMessage(code, locale);
    expect(message).not.toBe(codeMessage("unknown", locale));
    expect(message).not.toBe(codeMessage(code, "en"));
  }
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "distinguishes missing items from unreadable corrections in %s",
  (locale) => {
    const message = codeMessage("give_back.items_missing", locale);
    expect(message).not.toBe(codeMessage("unknown", locale));
    expect(message).not.toBe(codeMessage("sale.correction_history_unusable", locale));
    if (locale === "en")
      expect(message).toBe(
        "The items on this receipt or invoice are missing, so the refund cannot be recorded.",
      );
  },
);

it("distinguishes an older edit from a profile that is in use", () => {
  expect(codeMessage("rule_profile.changed", "en")).toBe("The settings have changed.");
  expect(codeMessage("rule_profile.in_use", "en")).toBe("This rule profile is in use.");
});

it("calls a limit a rule, as the window that adds one does", () => {
  expect(codeMessage("person_limit.invalid", "en")).toBe("The rule is invalid.");
  expect(codeMessage("person_limit.invalid", "es")).toBe("La regla no es válida.");
});

it("says which way a contract could not be saved", () => {
  expect(
    ["changed", "overlaps", "started", "start_closed", "invalid"].map((reason) =>
      codeMessage(`contract.${reason}`, "en"),
    ),
  ).toEqual([
    "The contract has changed.",
    "These dates overlap another contract.",
    "Contract terms that have started cannot be removed.",
    "This start date would leave out days in a closed month.",
    "The contract is invalid.",
  ]);
});
