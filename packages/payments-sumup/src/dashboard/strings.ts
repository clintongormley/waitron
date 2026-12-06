import { makeT, registerCatalogue } from "@waitron/dashboard-kit";

// The SumUp panel's OWN i18n surface: the connect-form and add-reader UI strings, English the source
// of truth. The module registers its catalogue at load — before any t()
// runs — so importing this module's `t` is enough to make the strings resolve; the panel also declares
// these strings so the screen registers them on mount.

const en = {
  "payments.sumup.name": "SumUp",
  "payments.sumup.connect_heading": "Connect SumUp",
  "payments.sumup.api_key": "API key",
  "payments.sumup.show_api_key": "Show API key",
  "payments.sumup.hide_api_key": "Hide API key",
  "payments.sumup.secret_shown": "API key shown",
  "payments.sumup.secret_hidden": "API key hidden",
  "payments.sumup.connect": "Connect",
  "payments.sumup.connected_as": "Connected as {name}",
  "payments.sumup.merchant_prompt":
    "This key covers more than one merchant. Choose which one to connect.",
  "payments.sumup.api_key_required": "Enter your SumUp API key",
  "payments.sumup.merchant_required": "Choose a merchant to connect",
  "payments.sumup.merchant": "Merchant",
  "payments.sumup.combobox_search": "Search",
  "payments.sumup.combobox_no_results": "No results",
  "payments.sumup.connect_failed": "That API key was not accepted.",
  "payments.sumup.add_reader_heading": "Pair a new SumUp reader",
  "payments.sumup.reader_name": "Name",
  "payments.sumup.pairing_code": "Pairing code",
  "payments.sumup.reader_name_required": "Give the reader a name",
  "payments.sumup.pairing_code_required": "Enter the pairing code shown on the reader",
  "payments.sumup.pairing_steps":
    "On the Solo, log out, then open Connections, then Cloud API, then Connect, and type the code it shows in Pairing code. Pairing switches off standalone use: afterwards it only takes payments sent from Waitron.",
  "payments.sumup.pair": "Pair",
  "payments.sumup.pairing_in_progress": "Waiting for the reader to confirm…",
  "payments.sumup.pairing_time_left": "Waiting for the reader to confirm… {time} left",
  "payments.sumup.pairing_expired": "The pairing code ran out before the reader confirmed.",
  "payments.sumup.pairing_failed": "Pairing did not work.",
  "payments.sumup.try_again": "Try again",
  "payments.sumup.back": "Back",
  "payments.sumup.help_label": "Help: Pair a new SumUp reader",
  "payments.sumup.guide_link": "Read more in the guide",
  "payments.sumup.pair_help":
    "Type a name and the code the Solo shows, then choose Pair. Waitron waits up to five minutes for the Solo to confirm.",
} as const;

const es: Record<keyof typeof en, string> = {
  "payments.sumup.name": "SumUp",
  "payments.sumup.connect_heading": "Conectar SumUp",
  "payments.sumup.api_key": "Clave de API",
  "payments.sumup.show_api_key": "Mostrar clave de API",
  "payments.sumup.hide_api_key": "Ocultar clave de API",
  "payments.sumup.secret_shown": "Clave de API visible",
  "payments.sumup.secret_hidden": "Clave de API oculta",
  "payments.sumup.connect": "Conectar",
  "payments.sumup.connected_as": "Conectado como {name}",
  "payments.sumup.merchant_prompt": "Esta clave abarca más de un comercio. Elige cuál conectar.",
  "payments.sumup.api_key_required": "Introduce tu clave de API de SumUp",
  "payments.sumup.merchant_required": "Elige un comercio para conectar",
  "payments.sumup.merchant": "Comercio",
  "payments.sumup.combobox_search": "Buscar",
  "payments.sumup.combobox_no_results": "Sin resultados",
  "payments.sumup.connect_failed": "No se aceptó esa clave de API.",
  "payments.sumup.add_reader_heading": "Emparejar un lector SumUp nuevo",
  "payments.sumup.reader_name": "Nombre",
  "payments.sumup.pairing_code": "Código de emparejamiento",
  "payments.sumup.reader_name_required": "Ponle un nombre al lector",
  "payments.sumup.pairing_code_required": "Introduce el código que muestra el lector",
  "payments.sumup.pairing_steps":
    "En el Solo, cierra la sesión, abre Connections, luego Cloud API y luego Connect, y escribe el código que muestra en Código de emparejamiento. El emparejamiento desactiva el uso autónomo: después solo acepta pagos enviados desde Waitron.",
  "payments.sumup.pair": "Emparejar",
  "payments.sumup.pairing_in_progress": "Esperando a que el lector confirme…",
  "payments.sumup.pairing_time_left": "Esperando a que el lector confirme… quedan {time}",
  "payments.sumup.pairing_expired":
    "El código de emparejamiento caducó antes de que el lector confirmara.",
  "payments.sumup.pairing_failed": "El emparejamiento no funcionó.",
  "payments.sumup.try_again": "Inténtalo de nuevo",
  "payments.sumup.back": "Volver",
  "payments.sumup.help_label": "Ayuda: Emparejar un lector SumUp nuevo",
  "payments.sumup.guide_link": "Más información en la guía",
  "payments.sumup.pair_help":
    "Escribe un nombre y el código que muestra el Solo, y elige Emparejar. Waitron espera hasta cinco minutos a que el Solo confirme.",
};

/** The `{ en, es }` catalogue the panel declares (the screen merges it on mount). */
export const SUMUP_STRINGS = { en, es };

registerCatalogue(SUMUP_STRINGS);

/** Translate a SumUp panel key to the active locale, typed to this panel's own key union so an unknown
 * key is a compile error. Resolution (region-strip, English-degrade) is the kit's. */
export const t = makeT<keyof typeof en>();
