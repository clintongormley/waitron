import { expect, it } from "vitest";
import "@waitron/dashboard-modules";
import { t } from "@waitron/dashboard-kit";
import "./t.js";

it.each([
  ["suggestions.left_one", "eu-ES", "Iradokizun bat geratzen da."],
  ["suggestions.left", "eu-ES", "{count} iradokizun geratzen dira."],
  ["content_languages.remove_versions", "en", "Can't be removed with {languages} in use."],
  ["content_languages.remove_versions", "es", "No se puede eliminar con {languages} en uso."],
  ["content_languages.remove_versions", "gl-ES", "Non se pode retirar con {languages} en uso."],
  ["translations.changed", "en", "This name changed."],
  ["translations.changed", "es", "Este nombre ha cambiado."],
  ["translations.changed", "gl-ES", "Este nome cambiou."],
  ["translations.review", "en", "This name change is waiting for review."],
  ["translations.review", "es", "El cambio de nombre está pendiente de revisión."],
  ["translations.review", "gl-ES", "O cambio de nome está pendente de revisión."],
  ["translations.batch_review", "en", "The save could not be confirmed."],
  ["translations.batch_review", "es", "No se ha podido confirmar el guardado."],
  ["translations.batch_bytes", "en", "These edits exceed 256 KiB."],
  ["translations.batch_bytes", "es", "Estos cambios superan los 256 KiB."],
  ["translations.capacity", "en", "Your batch exceeds 100 fields."],
  ["translations.capacity", "es", "El lote supera los 100 campos."],
  ["suggestions.fix_capacity", "en", "Your batch already has 100 fields."],
  ["suggestions.fix_capacity", "es", "El lote ya tiene 100 campos."],
  ["suggestions.fixes_filter", "en", "Showing names with waiting fixes and notes."],
  [
    "suggestions.fixes_filter",
    "es",
    "Se muestran los nombres con correcciones y notas pendientes.",
  ],
  ["suggestions.fixes_filter", "ca-ES", "Es mostren els noms amb correccions o notes pendents."],
  ["suggestions.fixes_filter", "gl-ES", "Amósanse os nomes con correccións e notas pendentes."],
  ["permission_sign_in.unresolved", "en", "The dashboard account has not been confirmed."],
  ["permission_sign_in.unresolved", "es", "No se ha confirmado la cuenta del panel."],
  ["permission_sign_in.unresolved", "ca-ES", "No s’ha confirmat el compte del tauler."],
  ["permission_sign_in.unresolved", "ca-ES-valencia", "No s’ha confirmat el compte del tauler."],
] as const)("%s says only what failed in %s", (key, locale, line) => {
  expect(t(key, locale)).toBe(line);
});
