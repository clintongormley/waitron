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
  "payments.stripe.secret_key_required": "Enter your Stripe secret key",
  "payments.stripe.connect_failed": "That secret key was not accepted.",
  "payments.stripe.add_reader_heading": "Add a Stripe reader",
  "payments.stripe.reader_name": "Name",
  "payments.stripe.reader_id": "Reader ID",
  "payments.stripe.reader_id_hint": "Starts with tmr_",
  "payments.stripe.reader_id_unknown": "Stripe reader ID not found.",
  "payments.stripe.reader_name_required": "The reader has no name.",
  "payments.stripe.reader_id_required": "The Stripe reader ID is missing.",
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
  "payments.stripe.secret_key_required": "Introduce tu clave secreta de Stripe",
  "payments.stripe.connect_failed": "No se aceptó esa clave secreta.",
  "payments.stripe.add_reader_heading": "Añadir un lector Stripe",
  "payments.stripe.reader_name": "Nombre",
  "payments.stripe.reader_id": "ID del lector",
  "payments.stripe.reader_id_hint": "Empieza por tmr_",
  "payments.stripe.reader_id_unknown": "No se encontró el ID en Stripe.",
  "payments.stripe.reader_name_required": "El lector no tiene nombre.",
  "payments.stripe.reader_id_required": "Falta el ID del lector Stripe.",
  "payments.stripe.save": "Guardar",
  "payments.stripe.cancel": "Cancelar",
};

const gl: Record<keyof typeof en, string> = {
  "payments.stripe.name": "Stripe",
  "payments.stripe.connect_heading": "Conecta Stripe",
  "payments.stripe.secret_key": "Chave secreta",
  "payments.stripe.show_secret_key": "Amosa a chave secreta",
  "payments.stripe.hide_secret_key": "Oculta a chave secreta",
  "payments.stripe.show_webhook_secret": "Amosa o segredo de sinatura",
  "payments.stripe.hide_webhook_secret": "Oculta o segredo de sinatura",
  "payments.stripe.secret_shown": "Segredo visible",
  "payments.stripe.secret_hidden": "Segredo oculto",
  "payments.stripe.webhook_secret": "Segredo de sinatura do webhook",
  "payments.stripe.success_url": "URL de éxito",
  "payments.stripe.cancel_url": "URL de cancelación",
  "payments.stripe.connect": "Conecta",
  "payments.stripe.connected_as": "Conectado como {name}",
  "payments.stripe.secret_key_required": "Falta a chave secreta de Stripe.",
  "payments.stripe.connect_failed": "Non se aceptou esa chave secreta.",
  "payments.stripe.add_reader_heading": "Engade un lector de Stripe",
  "payments.stripe.reader_name": "Nome",
  "payments.stripe.reader_id": "ID do lector",
  "payments.stripe.reader_id_hint": "Comeza por tmr_",
  "payments.stripe.reader_id_unknown": "Non se atopou o ID do lector en Stripe.",
  "payments.stripe.reader_name_required": "O lector non ten nome.",
  "payments.stripe.reader_id_required": "Falta o ID do lector de Stripe.",
  "payments.stripe.save": "Garda",
  "payments.stripe.cancel": "Cancela",
};

const ca = {
  "payments.stripe.add_reader_heading": "Afegeix un lector Stripe",
  "payments.stripe.reader_name": "Nom",
  "payments.stripe.reader_id": "ID del lector",
  "payments.stripe.reader_id_hint": "Comença per tmr_",
  "payments.stripe.reader_id_unknown": "No s’ha trobat l’ID a Stripe.",
  "payments.stripe.reader_name_required": "El lector no té nom.",
  "payments.stripe.reader_id_required": "Falta l’ID del lector Stripe.",
  "payments.stripe.save": "Desa",
  "payments.stripe.cancel": "Cancel·la",
} satisfies Partial<Record<keyof typeof en, string>>;

const valencia = {
  "payments.stripe.add_reader_heading": "Afig un lector Stripe",
  "payments.stripe.save": "Guarda",
} satisfies Partial<Record<keyof typeof ca, string>>;

export const STRIPE_STRINGS = { en, es, "ca-ES": ca, "ca-ES-valencia": valencia, "gl-ES": gl };

registerCatalogue(STRIPE_STRINGS);

export const t = makeT<keyof typeof en>();
