import type { StringKey } from "../strings.js";

export const galicianMenuPublishing = {
  "menu_publications.heading": "Versións programadas",
  "menu_publications.load_failed": "Non se puideron cargar as publicacións.",
  "menu_publications.version_column": "Versión",
  "menu_publications.time_column": "Publícase",
  "menu_publications.state_column": "Estado",
  "menu_publications.actions": "Accións",
  "menu_publications.version": "Versión {number}",
  "menu_publications.state_queued": "Programada",
  "menu_publications.state_cancelled": "Cancelada",
  "menu_publications.state_activated": "Publicada",
  "menu_publications.time": "{date}, {time}",
  "menu_publications.repeated_time": "{time} (UTC{offset})",
  "menu_publications.cancel": "Cancela esta versión",
  "menu_publications.cancel_dialog": "Cancela esta versión…",
  "menu_publications.cancel_heading": "Cancela unha versión programada",
  "menu_publications.cancel_question":
    "Queres cancelar a versión {number}, con publicación prevista para o día {time}? O número non se reutiliza.",
  "menu_publications.keep": "Consérvaa",
  "menu_publications.schedule_heading": "Programa {menu}",
  "menu_publications.schedule_intro":
    "A carta da vista previa publicarase o día e á hora que escollas, segundo o reloxo do local ({zone}).",
  "menu_publications.date_label": "Data",
  "menu_publications.time_label": "Hora",
  "menu_publications.schedule_action": "Programa",
  "menu_publications.late_refusal": "Non se puido confirmar un cambio anterior na programación.",
  "menu_publications.time_skipped": "O reloxo do local non marca as {time} o día {date}.",
  "menu_publications.time_repeated": "O día {date}, as {time} repítense porque o reloxo se atrasa.",
  "menu_publications.occurrence_label": "Cal das dúas horas ({time})",
  "menu_publications.occurrence_choose": "Escolle unha hora",
  "menu_publications.preview_unavailable":
    "Non se puido ler a vista previa. Non se programou ningunha publicación.",
  "menu_publications.occurrence_earlier": "Primeira vez: {time} (UTC{offset})",
  "menu_publications.occurrence_later": "Segunda vez: {time} (UTC{offset})",
  "menu_publications.in_the_way_item": "{number} ({time})",
  "menu_publications.in_the_way_earlier":
    "A versión {number}, con publicación prevista para o día {time}, debe publicarse antes.",
  "menu_publications.in_the_way_earlier_many": "As versións {list} deben publicarse antes.",
  "menu_publications.in_the_way_later":
    "A versión {number}, con publicación prevista para o día {time}, debe publicarse despois desta.",
  "menu_publications.in_the_way_later_many": "As versións {list} deben publicarse despois desta.",
  "menu_publications.in_the_way_now":
    "A versión {number}, con publicación prevista para o día {time}, debe publicarse antes.",
  "menu_publications.in_the_way_now_many": "As versións {list} deben publicarse antes.",
  "menu_publications.move": "Cambia a hora",
  "menu_publications.move_dialog": "Cambia a hora…",
  "menu_publications.move_heading": "Cambia a hora da versión {number}",
  "menu_publications.move_intro":
    "A versión {number} de {menu} publicarase o día e á hora que escollas, segundo o reloxo do local ({zone}).",
  "menu_publications.move_action": "Cambia a hora",
  "menu_patch.heading": "Corrixe a versión {number} de {menu}",
  "menu_patch.search_placeholder": "Busca pratos, extras e seccións",
  "menu_patch.tree": "Elementos da carta publicada",
  "menu_patch.lists": "Extras e opcións",
  "menu_patch.no_matches": "Ningún elemento coincide coa busca.",
  "menu_patch.item_unavailable": "Este elemento xa non está na carta publicada.",
  "menu_patch.pick": "Escolle un elemento para corrixilo.",
  "menu_patch.changed": "Modificado",
  "menu_patch.variants": "Variantes",
  "menu_patch.variants_note":
    "Véndese por variantes. O punto de venda aplica o prezo de cada variante.",
  "menu_patch.review_one": "Revisa 1 cambio",
  "menu_patch.review_many": "Revisa {count} cambios",
  "menu_patch.review_heading": "Revisa os cambios antes de publicalos",
  "menu_patch.change_line": "{item}: {field} {from} → {to}",
  "menu_patch.empty": "(baleiro)",
  "menu_patch.folder_fixed": "O cartafol incluído determina o nome.",
  "menu_patch.no_image": "sen imaxe",
  "menu_patch.current_image": "imaxe actual",
  "menu_patch.new_image": "imaxe nova",
  "menu_patch.image_not_found": "Esta imaxe xa non está na biblioteca.",
  "menu_patch.open_orders_note": "As liñas dos pedidos abertos manteñen o prezo anterior.",
  "menu_patch.declarations": "Usa os alérxenos e as dietas actuais do produto",
  "menu_patch.declarations_variants":
    "Usa os alérxenos e as dietas actuais do produto, incluídas as variantes",
  "menu_patch.declarations_by_dish": "Corríxese co prato.",
  "menu_patch.declarations_label": "Alérxenos e dietas",
  "menu_patch.declarations_same": "{item}: {field}: sen cambios",
  "menu_patch.variants_included": "{item}, variantes incluídas",
  "menu_patch.scheduled": "Corrixe tamén estas versións programadas",
  "menu_patch.corrected_note":
    "A versión que se publica o día {date} só incorpora estes cambios de alérxenos e dietas.",
  "menu_patch.corrected_note_many":
    "As versións que se publican os días {dates} só incorporan estes cambios de alérxenos e dietas.",
  "menu_patch.queued_note": "A versión que se publica o día {date} non incorpora estes cambios.",
  "menu_patch.queued_note_many":
    "As versións que se publican os días {dates} non incorporan estes cambios.",
  "menu_patch.needs_correcting": "Pendente de corrixir",
  "menu_patch.fix_items": "Campos non válidos en {items}.",
  "menu_patch.no_longer_fits":
    "Un dos cambios xa non se pode aplicar á carta publicada. Non se publicou ningún cambio.",
  "menu_patch.products_note":
    "Se os produtos seguen igual, a próxima publicación recuperará os valores anteriores.",
  "menu_patch.products_note_declared":
    "Se os produtos seguen igual, a próxima publicación recuperará os valores anteriores, agás os alérxenos e as dietas.",
  "menu_patch.keep_editing": "Segue editando",
  "menu_patch.put_live": "Publica agora",
  "menu_patch.reload": "Volve cargar",
  "menu_patch.base_changed_live": "Publicouse a versión {liveNumber} mentres facías a corrección.",
  "menu_patch.dropped_one": "Descartouse 1 cambio que xa non se pode aplicar á versión publicada.",
  "menu_patch.dropped_many":
    "Descartáronse {count} cambios que xa non se poden aplicar á versión publicada.",
  "menu_patch.trimmed_one": "1 cambio perdeu o texto dun idioma que se retirou.",
  "menu_patch.trimmed_many": "{count} cambios perderon o texto dun idioma que se retirou.",
  "menu_patch.refixed_one":
    "1 cambio perdeu o nome nun idioma no que agora o determina o cartafol incluído.",
  "menu_patch.refixed_many":
    "{count} cambios perderon o nome nun idioma no que agora o determina o cartafol incluído.",
  "live_declarations.live_title": "Queres actualizar agora as cartas publicadas?",
  "live_declarations.scheduled_title": "Queres actualizar agora as cartas programadas?",
  "live_declarations.old_one":
    "A carta publicada {name} aínda amosa os alérxenos e as dietas anteriores.",
  "live_declarations.old_two":
    "As cartas publicadas {names} aínda amosan os alérxenos e as dietas anteriores.",
  "live_declarations.old_many":
    "{count} cartas publicadas aínda amosan os alérxenos e as dietas anteriores.",
  "live_declarations.only": "Non cambia nada máis nelas.",
  "live_declarations.editor_refused": "Non se actualizaron estas cartas: {menus}.",
  "live_declarations.editor_unconfirmed": "Waitron non puido confirmar a actualización de {menus}.",
  "live_declarations.live_menus":
    "Estas cartas publicadas aínda amosan os alérxenos e as dietas anteriores: {menus}.",
  "live_declarations.also_scheduled": "Tamén hai diferenzas nestas cartas programadas:",
  "live_declarations.scheduled": "Escolle as versións programadas que queres actualizar",
  "live_declarations.version": "{menu}, a partir do día {time}",
  "live_declarations.update": "Actualiza agora",
  "live_declarations.not_now": "Agora non",
  "live_declarations.retry": "Téntao de novo",
  "live_declarations.refused":
    "Gardouse o produto, pero non se actualizaron estas cartas: {menus}.",
  "live_declarations.unconfirmed":
    "Gardouse o produto. Waitron non puido confirmar a actualización de {menus}.",
} satisfies Partial<Record<StringKey, string>>;
