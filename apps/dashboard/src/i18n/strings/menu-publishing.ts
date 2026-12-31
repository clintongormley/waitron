import type { StringKey } from "../strings.js";

export const catalanMenuPublishing = {
  "menu_publications.heading": "Versions programades",
  "menu_publications.load_failed": "No s’han pogut carregar les publicacions.",
  "menu_publications.version_column": "Versió",
  "menu_publications.time_column": "Es publica",
  "menu_publications.state_column": "Estat",
  "menu_publications.actions": "Accions",
  "menu_publications.version": "Versió {number}",
  "menu_publications.state_queued": "Programada",
  "menu_publications.state_cancelled": "Cancel·lada",
  "menu_publications.state_activated": "Publicada",
  "menu_publications.time": "{date}, {time}",
  "menu_publications.repeated_time": "{time} (UTC{offset})",
  "menu_publications.cancel": "Cancel·la",
  "menu_publications.cancel_dialog": "Cancel·la aquesta versió…",
  "menu_publications.cancel_heading": "Cancel·la una versió programada",
  "menu_publications.cancel_question":
    "Vols cancel·lar la versió {number}, amb publicació prevista el dia {time}? El número no es reutilitza.",
  "menu_publications.keep": "Conserva-la",
  "menu_publications.schedule_heading": "Programa {menu}",
  "menu_publications.schedule_intro":
    "La carta de la previsualització es publicarà el dia i a l’hora que triïs, segons el rellotge del local ({zone}).",
  "menu_publications.date_label": "Data",
  "menu_publications.time_label": "Hora",
  "menu_publications.schedule_action": "Programa",
  "menu_publications.late_refusal": "No s’ha pogut confirmar un canvi anterior de programació.",
  "menu_publications.time_skipped": "El rellotge del local no marca les {time} el dia {date}.",
  "menu_publications.time_repeated":
    "El dia {date}, les {time} es repeteixen perquè el rellotge s’endarrereix.",
  "menu_publications.occurrence_label": "Quina de les dues hores ({time})",
  "menu_publications.occurrence_choose": "Tria una hora",
  "menu_publications.preview_unavailable":
    "No s’ha pogut llegir la previsualització. No s’ha programat cap publicació.",
  "menu_publications.occurrence_earlier": "Primer cop: {time} (UTC{offset})",
  "menu_publications.occurrence_later": "Segon cop: {time} (UTC{offset})",
  "menu_publications.in_the_way_item": "{number} ({time})",
  "menu_publications.in_the_way_earlier":
    "La versió {number}, amb publicació prevista el dia {time}, s’ha de publicar primer.",
  "menu_publications.in_the_way_earlier_many": "Les versions {list} s’han de publicar primer.",
  "menu_publications.in_the_way_later":
    "La versió {number}, amb publicació prevista el dia {time}, s’ha de publicar després d’aquesta.",
  "menu_publications.in_the_way_later_many":
    "Les versions {list} s’han de publicar després d’aquesta.",
  "menu_publications.in_the_way_now":
    "La versió {number}, amb publicació prevista el dia {time}, s’ha de publicar primer.",
  "menu_publications.in_the_way_now_many": "Les versions {list} s’han de publicar primer.",
  "menu_publications.move": "Canvia l’hora",
  "menu_publications.move_dialog": "Canvia l’hora…",
  "menu_publications.move_heading": "Canvia l’hora de la versió {number}",
  "menu_publications.move_intro":
    "La versió {number} de {menu} es publicarà el dia i a l’hora que triïs, segons el rellotge del local ({zone}).",
  "menu_publications.move_action": "Canvia l’hora",

  "menu_patch.heading": "Corregeix la versió {number} de {menu}",
  "menu_patch.search_placeholder": "Cerca plats, extres i seccions",
  "menu_patch.tree": "Elements de la carta publicada",
  "menu_patch.lists": "Extres i opcions",
  "menu_patch.no_matches": "Cap element coincideix amb la cerca.",
  "menu_patch.item_unavailable": "Aquest element ja no és a la carta publicada.",
  "menu_patch.pick": "Tria un element per corregir-lo.",
  "menu_patch.changed": "Modificat",
  "menu_patch.variants": "Variants",
  "menu_patch.variants_note":
    "Es ven per variants. El punt de venda aplica el preu de cada variant.",
  "menu_patch.review_one": "Revisa 1 canvi",
  "menu_patch.review_many": "Revisa {count} canvis",
  "menu_patch.review_heading": "Revisa els canvis abans de publicar-los",
  "menu_patch.change_line": "{item}: {field} {from} → {to}",
  "menu_patch.empty": "(buit)",
  "menu_patch.folder_fixed": "El nom el determina la carpeta inclosa.",
  "menu_patch.no_image": "sense imatge",
  "menu_patch.current_image": "imatge actual",
  "menu_patch.new_image": "imatge nova",
  "menu_patch.image_not_found": "Aquesta imatge ja no és a la biblioteca.",
  "menu_patch.open_orders_note": "Les línies de comandes obertes mantenen el preu anterior.",
  "menu_patch.declarations": "Fes servir els al·lèrgens i les dietes actuals del producte",
  "menu_patch.declarations_variants":
    "Fes servir els al·lèrgens i les dietes actuals del producte, incloses les variants",
  "menu_patch.declarations_by_dish": "Es corregeix amb el plat.",
  "menu_patch.declarations_label": "Al·lèrgens i dietes",
  "menu_patch.declarations_same": "{item}: {field}: sense canvis",
  "menu_patch.variants_included": "{item}, variants incloses",
  "menu_patch.scheduled": "Corregeix també aquestes versions programades",
  "menu_patch.corrected_note":
    "La versió que es publica el dia {date} només incorpora aquests canvis d’al·lèrgens i dietes.",
  "menu_patch.corrected_note_many":
    "Les versions que es publiquen els dies {dates} només incorporen aquests canvis d’al·lèrgens i dietes.",
  "menu_patch.queued_note": "La versió que es publica el dia {date} no incorpora aquests canvis.",
  "menu_patch.queued_note_many":
    "Les versions que es publiquen els dies {dates} no incorporen aquests canvis.",
  "menu_patch.needs_correcting": "Pendent de corregir",
  "menu_patch.fix_items": "Camps no vàlids a {items}.",
  "menu_patch.no_longer_fits":
    "Un dels canvis ja no es pot aplicar a la carta publicada. No s’ha publicat cap canvi.",
  "menu_patch.products_note":
    "Si els productes segueixen igual, la propera publicació recuperarà els valors anteriors.",
  "menu_patch.products_note_declared":
    "Si els productes segueixen igual, la propera publicació recuperarà els valors anteriors, tret dels al·lèrgens i les dietes.",
  "menu_patch.keep_editing": "Continua editant",
  "menu_patch.put_live": "Publica ara",
  "menu_patch.reload": "Torna a carregar",
  "menu_patch.base_changed_live": "La versió {liveNumber} s’ha publicat mentre feies la correcció.",
  "menu_patch.dropped_one":
    "S’ha descartat 1 canvi que ja no es pot aplicar a la versió publicada.",
  "menu_patch.dropped_many":
    "S’han descartat {count} canvis que ja no es poden aplicar a la versió publicada.",
  "menu_patch.trimmed_one": "1 canvi ha perdut el text d’una llengua que s’ha tret.",
  "menu_patch.trimmed_many": "{count} canvis han perdut el text d’una llengua que s’ha tret.",
  "menu_patch.refixed_one":
    "1 canvi ha perdut el nom en una llengua que ara determina la carpeta inclosa.",
  "menu_patch.refixed_many":
    "{count} canvis han perdut el nom en una llengua que ara determina la carpeta inclosa.",

  "live_declarations.live_title": "Vols actualitzar ara les cartes publicades?",
  "live_declarations.scheduled_title": "Vols actualitzar ara les cartes programades?",
  "live_declarations.old_one":
    "La carta publicada {name} encara mostra els al·lèrgens i les dietes anteriors.",
  "live_declarations.old_two":
    "Les cartes publicades {names} encara mostren els al·lèrgens i les dietes anteriors.",
  "live_declarations.old_many":
    "{count} cartes publicades encara mostren els al·lèrgens i les dietes anteriors.",
  "live_declarations.only": "No hi canvia res més.",
  "live_declarations.editor_refused": "Aquestes cartes no s’han actualitzat: {menus}.",
  "live_declarations.editor_unconfirmed":
    "Waitron no ha pogut confirmar l’actualització de {menus}.",
  "live_declarations.live_menus":
    "Aquestes cartes publicades encara mostren els al·lèrgens i les dietes anteriors: {menus}.",
  "live_declarations.also_scheduled": "També hi ha diferències en aquestes cartes programades:",
  "live_declarations.scheduled": "Tria les versions programades per actualitzar",
  "live_declarations.version": "{menu}, a partir del dia {time}",
  "live_declarations.update": "Actualitza ara",
  "live_declarations.not_now": "Ara no",
  "live_declarations.retry": "Torna-ho a provar",
  "live_declarations.refused":
    "El producte s’ha desat, però aquestes cartes no s’han actualitzat: {menus}.",
  "live_declarations.unconfirmed":
    "El producte s’ha desat. Waitron no ha pogut confirmar l’actualització de {menus}.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianMenuPublishing = {
  "menu_publications.cancel_dialog": "Cancel·la esta versió…",
  "menu_publications.schedule_intro":
    "La carta de la previsualització es publicarà el dia i a l’hora que tries, segons el rellotge del local ({zone}).",
  "menu_publications.time_repeated":
    "El dia {date}, les {time} es repetixen perquè el rellotge es retarda.",
  "menu_publications.occurrence_earlier": "Primera volta: {time} (UTC{offset})",
  "menu_publications.occurrence_later": "Segona volta: {time} (UTC{offset})",
  "menu_publications.in_the_way_later":
    "La versió {number}, amb publicació prevista el dia {time}, s’ha de publicar després d’esta.",
  "menu_publications.in_the_way_later_many":
    "Les versions {list} s’han de publicar després d’esta.",
  "menu_publications.move_intro":
    "La versió {number} de {menu} es publicarà el dia i a l’hora que tries, segons el rellotge del local ({zone}).",

  "menu_patch.heading": "Corregix la versió {number} de {menu}",
  "menu_patch.search_placeholder": "Busca plats, extres i seccions",
  "menu_patch.no_matches": "Cap element coincidix amb la busca.",
  "menu_patch.item_unavailable": "Este element ja no està en la carta publicada.",
  "menu_patch.image_not_found": "Esta imatge ja no està en la biblioteca.",
  "menu_patch.declarations": "Usa els al·lèrgens i les dietes actuals del producte",
  "menu_patch.declarations_variants":
    "Usa els al·lèrgens i les dietes actuals del producte, incloses les variants",
  "menu_patch.declarations_by_dish": "Es corregix amb el plat.",
  "menu_patch.scheduled": "Corregix també estes versions programades",
  "menu_patch.corrected_note":
    "La versió que es publica el dia {date} només incorpora estos canvis d’al·lèrgens i dietes.",
  "menu_patch.corrected_note_many":
    "Les versions que es publiquen els dies {dates} només incorporen estos canvis d’al·lèrgens i dietes.",
  "menu_patch.queued_note": "La versió que es publica el dia {date} no incorpora estos canvis.",
  "menu_patch.queued_note_many":
    "Les versions que es publiquen els dies {dates} no incorporen estos canvis.",
  "menu_patch.products_note":
    "Si els productes seguixen igual, la pròxima publicació recuperarà els valors anteriors.",
  "menu_patch.products_note_declared":
    "Si els productes seguixen igual, la pròxima publicació recuperarà els valors anteriors, tret dels al·lèrgens i les dietes.",

  "live_declarations.editor_refused": "Estes cartes no s’han actualitzat: {menus}.",
  "live_declarations.live_menus":
    "Estes cartes publicades encara mostren els al·lèrgens i les dietes anteriors: {menus}.",
  "live_declarations.also_scheduled": "També hi ha diferències en estes cartes programades:",
  "live_declarations.refused":
    "El producte s’ha guardat, però estes cartes no s’han actualitzat: {menus}.",
  "live_declarations.unconfirmed":
    "El producte s’ha guardat. Waitron no ha pogut confirmar l’actualització de {menus}.",
} satisfies Partial<Record<keyof typeof catalanMenuPublishing, string>>;
