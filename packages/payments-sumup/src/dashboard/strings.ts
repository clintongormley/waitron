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
  "payments.sumup.reader_name_required": "The reader has no name.",
  "payments.sumup.pairing_code_required": "The pairing code is missing.",
  "payments.sumup.pairing_steps":
    "On the Solo, log out, then open Connections, then Cloud API, then Connect, and type the code it shows in Pairing code. Pairing switches off standalone use.",
  "payments.sumup.pair": "Pair",
  "payments.sumup.pairing_in_progress": "Waiting for the reader to confirm…",
  "payments.sumup.pairing_time_left": "Waiting for the reader to confirm… {time} left",
  "payments.sumup.pairing_expired": "The pairing code ran out before the reader confirmed.",
  "payments.sumup.pairing_failed": "Pairing did not work.",
  "payments.sumup.try_again": "Try again",
  "payments.sumup.back": "Back",
  "payments.sumup.help_label": "Help: Pair a new SumUp reader",
  "payments.sumup.guide_link": "Read more in the guide",
  "payments.sumup.pair_help": "Type a name and the code the Solo shows, then choose Pair.",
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
  "payments.sumup.reader_name_required": "El lector no tiene nombre.",
  "payments.sumup.pairing_code_required": "Falta el código de emparejamiento.",
  "payments.sumup.pairing_steps":
    "En el Solo, cierra la sesión, abre Connections, luego Cloud API y luego Connect, y escribe el código que muestra en Código de emparejamiento. El emparejamiento desactiva el uso autónomo.",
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
    "Escribe un nombre y el código que muestra el Solo, y elige Emparejar.",
};

const gl: Record<keyof typeof en, string> = {
  "payments.sumup.name": "SumUp",
  "payments.sumup.connect_heading": "Conecta SumUp",
  "payments.sumup.api_key": "Chave da API",
  "payments.sumup.show_api_key": "Amosa a chave da API",
  "payments.sumup.hide_api_key": "Oculta a chave da API",
  "payments.sumup.secret_shown": "Chave da API visible",
  "payments.sumup.secret_hidden": "Chave da API oculta",
  "payments.sumup.connect": "Conecta",
  "payments.sumup.connected_as": "Conectado como {name}",
  "payments.sumup.merchant_prompt":
    "Esta chave serve para varios comercios. Escolle cal queres conectar.",
  "payments.sumup.api_key_required": "Falta a chave da API de SumUp.",
  "payments.sumup.merchant_required": "Non se escolleu ningún comercio.",
  "payments.sumup.merchant": "Comercio",
  "payments.sumup.combobox_search": "Busca",
  "payments.sumup.combobox_no_results": "Sen resultados",
  "payments.sumup.connect_failed": "Non se aceptou esa chave da API.",
  "payments.sumup.add_reader_heading": "Emparella un lector novo de SumUp",
  "payments.sumup.reader_name": "Nome",
  "payments.sumup.pairing_code": "Código de emparellamento",
  "payments.sumup.reader_name_required": "O lector non ten nome.",
  "payments.sumup.pairing_code_required": "Falta o código de emparellamento.",
  "payments.sumup.pairing_steps":
    "No Solo, pecha a sesión e abre Connections, logo Cloud API e despois Connect. Escribe o código que aparece en «Código de emparellamento». Ao emparellar o lector, desactívase o uso autónomo.",
  "payments.sumup.pair": "Emparella",
  "payments.sumup.pairing_in_progress": "Á espera de que o lector confirme…",
  "payments.sumup.pairing_time_left": "Á espera de que o lector confirme… Queda {time}",
  "payments.sumup.pairing_expired":
    "O código de emparellamento caducou antes de que o lector confirmase.",
  "payments.sumup.pairing_failed": "Non se puido emparellar o lector.",
  "payments.sumup.try_again": "Téntao de novo",
  "payments.sumup.back": "Atrás",
  "payments.sumup.help_label": "Axuda: Emparella un lector novo de SumUp",
  "payments.sumup.guide_link": "Máis información na guía",
  "payments.sumup.pair_help": "Escribe un nome e o código que amosa o Solo e preme «Emparella».",
};

const ca = {
  "payments.sumup.name": "SumUp",
  "payments.sumup.connect_heading": "Connecta SumUp",
  "payments.sumup.api_key": "Clau de l’API",
  "payments.sumup.show_api_key": "Mostra la clau de l’API",
  "payments.sumup.hide_api_key": "Amaga la clau de l’API",
  "payments.sumup.secret_shown": "Clau de l’API visible",
  "payments.sumup.secret_hidden": "Clau de l’API oculta",
  "payments.sumup.connect": "Connecta",
  "payments.sumup.connected_as": "Connectat com a {name}",
  "payments.sumup.merchant_prompt":
    "Aquesta clau serveix per a diversos comerços. Tria quin vols connectar.",
  "payments.sumup.api_key_required": "Falta la clau de l’API de SumUp.",
  "payments.sumup.merchant_required": "No s’ha triat cap comerç.",
  "payments.sumup.merchant": "Comerç",
  "payments.sumup.combobox_search": "Cerca",
  "payments.sumup.combobox_no_results": "Cap resultat",
  "payments.sumup.connect_failed": "No s’ha acceptat la clau de l’API.",
  "payments.sumup.add_reader_heading": "Aparella un lector SumUp nou",
  "payments.sumup.reader_name": "Nom",
  "payments.sumup.pairing_code": "Codi d’aparellament",
  "payments.sumup.reader_name_required": "El lector no té nom.",
  "payments.sumup.pairing_code_required": "Falta el codi d’aparellament.",
  "payments.sumup.pairing_steps":
    "Al Solo, tanca la sessió, obre Connections, Cloud API i Connect, i escriu el codi que hi surt a Codi d’aparellament. En aparellar-lo, es desactiva l’ús autònom.",
  "payments.sumup.pair": "Aparella",
  "payments.sumup.pairing_in_progress": "S’està esperant que el lector confirmi…",
  "payments.sumup.pairing_time_left": "S’està esperant que el lector confirmi… Queden {time}",
  "payments.sumup.pairing_expired":
    "El codi d’aparellament ha caducat abans que el lector confirmés.",
  "payments.sumup.pairing_failed": "No s’ha pogut aparellar el lector.",
  "payments.sumup.try_again": "Torna-ho a provar",
  "payments.sumup.back": "Enrere",
  "payments.sumup.help_label": "Ajuda: Aparella un lector SumUp nou",
  "payments.sumup.guide_link": "Més informació a la guia",
  "payments.sumup.pair_help": "Escriu un nom i el codi que mostra el Solo, i prem Aparella.",
} satisfies Record<keyof typeof en, string>;

const eu: Record<keyof typeof en, string> = {
  "payments.sumup.name": "SumUp",
  "payments.sumup.connect_heading": "Konektatu SumUp",
  "payments.sumup.api_key": "API gakoa",
  "payments.sumup.show_api_key": "Erakutsi API gakoa",
  "payments.sumup.hide_api_key": "Ezkutatu API gakoa",
  "payments.sumup.secret_shown": "API gakoa ikusgai",
  "payments.sumup.secret_hidden": "API gakoa ezkutatuta",
  "payments.sumup.connect": "Konektatu",
  "payments.sumup.connected_as": "{name} gisa konektatuta",
  "payments.sumup.merchant_prompt":
    "Gako honek hainbat saltokitarako balio du. Aukeratu zein konektatu nahi duzun.",
  "payments.sumup.api_key_required": "SumUp-en API gakoa falta da.",
  "payments.sumup.merchant_required": "Ez da saltokirik aukeratu.",
  "payments.sumup.merchant": "Saltokia",
  "payments.sumup.combobox_search": "Bilatu",
  "payments.sumup.combobox_no_results": "Ez dago emaitzarik",
  "payments.sumup.connect_failed": "Ez da onartu API gako hori.",
  "payments.sumup.add_reader_heading": "Parekatu SumUp irakurgailu berri bat",
  "payments.sumup.reader_name": "Izena",
  "payments.sumup.pairing_code": "Parekatze-kodea",
  "payments.sumup.reader_name_required": "Irakurgailuak ez du izenik.",
  "payments.sumup.pairing_code_required": "Parekatze-kodea falta da.",
  "payments.sumup.pairing_steps":
    "Solo gailuan, amaitu saioa eta ireki «Connections», gero «Cloud API» eta azkenik «Connect». Idatzi agertzen den kodea «Parekatze-kodea» eremuan. Parekatzean, modu autonomoa desaktibatzen da.",
  "payments.sumup.pair": "Parekatu",
  "payments.sumup.pairing_in_progress": "Irakurgailuaren berrespenaren zain…",
  "payments.sumup.pairing_time_left": "Irakurgailuaren berrespenaren zain… {time} geratzen da",
  "payments.sumup.pairing_expired": "Parekatze-kodea iraungi da irakurgailuak berretsi aurretik.",
  "payments.sumup.pairing_failed": "Ezin izan da irakurgailua parekatu.",
  "payments.sumup.try_again": "Saiatu berriro",
  "payments.sumup.back": "Atzera",
  "payments.sumup.help_label": "Laguntza: Parekatu SumUp irakurgailu berri bat",
  "payments.sumup.guide_link": "Irakurri gehiago gidan",
  "payments.sumup.pair_help":
    "Idatzi izen bat eta Solo gailuak erakusten duen kodea, eta hautatu «Parekatu».",
};

const valencia = {
  "payments.sumup.merchant_prompt":
    "Esta clau servix per a diversos comerços. Tria quin vols connectar.",
  "payments.sumup.combobox_search": "Busca",
  "payments.sumup.pairing_steps":
    "Al Solo, tanca la sessió, obri Connections, Cloud API i Connect, i escriu el codi que hi ix en Codi d’aparellament. En aparellar-lo, es desactiva l’ús autònom.",
  "payments.sumup.pairing_in_progress": "S’està esperant que el lector confirme…",
  "payments.sumup.pairing_time_left": "S’està esperant que el lector confirme… Queden {time}",
  "payments.sumup.pairing_expired":
    "El codi d’aparellament ha caducat abans que el lector confirmara.",
  "payments.sumup.back": "Arrere",
} satisfies Partial<Record<keyof typeof ca, string>>;

export const SUMUP_STRINGS = {
  en,
  es,
  "ca-ES": ca,
  "ca-ES-valencia": valencia,
  "gl-ES": gl,
  "eu-ES": eu,
};

registerCatalogue(SUMUP_STRINGS);

/** Translate a SumUp panel key to the active locale, typed to this panel's own key union so an unknown
 * key is a compile error. Resolution (region-strip, English-degrade) is the kit's. */
export const t = makeT<keyof typeof en>();
