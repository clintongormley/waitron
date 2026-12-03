import { makeT, registerCatalogue } from "@waitron/dashboard-kit";

// Screen strings only; error-code copy lives in `apps/dashboard/src/i18n/codes.ts`.

const en = {
  "payments.stripe.name": "Stripe",
  "payments.stripe.connect_heading": "Connect Stripe",
  "payments.stripe.secret_key": "Secret key",
  "payments.stripe.show_secret_key": "Show secret key",
  "payments.stripe.hide_secret_key": "Hide secret key",
  "payments.stripe.show_webhook_secret": "Show signing secret",
  "payments.stripe.hide_webhook_secret": "Hide signing secret",
  "payments.stripe.secret_shown": "Secret shown",
  "payments.stripe.secret_hidden": "Secret hidden",
  "payments.stripe.webhook_secret": "Webhook signing secret",
  "payments.stripe.success_url": "Success URL",
  "payments.stripe.cancel_url": "Cancel URL",
  "payments.stripe.connect": "Connect",
  "payments.stripe.connected_as": "Connected as {name}",
  "payments.stripe.fix_fields": "Correct the highlighted fields to continue.",
  "payments.stripe.secret_key_required": "Enter your Stripe secret key",
  "payments.stripe.connect_failed": "That secret key was not accepted. Check it and try again.",
  "payments.stripe.add_reader_heading": "Add a Stripe reader",
  "payments.stripe.reader_name": "Reader name",
  "payments.stripe.reader_id": "Reader ID",
  "payments.stripe.reader_id_hint": "Starts with tmr_",
  "payments.stripe.reader_id_unknown": "Stripe has no reader with this ID",
  "payments.stripe.reader_name_required": "Give the reader a name",
  "payments.stripe.reader_id_required": "Enter the reader's Stripe ID",
  "payments.stripe.save": "Save",
  "payments.stripe.cancel": "Cancel",
} as const;

const es: Record<keyof typeof en, string> = {
  "payments.stripe.name": "Stripe",
  "payments.stripe.connect_heading": "Conectar Stripe",
  "payments.stripe.secret_key": "Clave secreta",
  "payments.stripe.show_secret_key": "Mostrar clave secreta",
  "payments.stripe.hide_secret_key": "Ocultar clave secreta",
  "payments.stripe.show_webhook_secret": "Mostrar secreto de firma",
  "payments.stripe.hide_webhook_secret": "Ocultar secreto de firma",
  "payments.stripe.secret_shown": "Secreto visible",
  "payments.stripe.secret_hidden": "Secreto oculto",
  "payments.stripe.webhook_secret": "Secreto de firma de webhook",
  "payments.stripe.success_url": "URL de éxito",
  "payments.stripe.cancel_url": "URL de cancelación",
  "payments.stripe.connect": "Conectar",
  "payments.stripe.connected_as": "Conectado como {name}",
  "payments.stripe.fix_fields": "Corrige los campos marcados para continuar.",
  "payments.stripe.secret_key_required": "Introduce tu clave secreta de Stripe",
  "payments.stripe.connect_failed":
    "No se aceptó esa clave secreta. Compruébala e inténtalo de nuevo.",
  "payments.stripe.add_reader_heading": "Añadir un lector Stripe",
  "payments.stripe.reader_name": "Nombre del lector",
  "payments.stripe.reader_id": "ID del lector",
  "payments.stripe.reader_id_hint": "Empieza por tmr_",
  "payments.stripe.reader_id_unknown": "Stripe no tiene ningún lector con este ID",
  "payments.stripe.reader_name_required": "Ponle un nombre al lector",
  "payments.stripe.reader_id_required": "Introduce el ID de Stripe del lector",
  "payments.stripe.save": "Guardar",
  "payments.stripe.cancel": "Cancelar",
};

export const STRIPE_STRINGS = { en, es };

registerCatalogue(STRIPE_STRINGS);

export const t = makeT<keyof typeof en>();
