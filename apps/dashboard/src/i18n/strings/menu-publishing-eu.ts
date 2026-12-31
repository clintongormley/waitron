import type { StringKey } from "../strings.js";

export const basqueMenuPublishing = {
  "menu_publications.heading": "Programatutako bertsioak",
  "menu_publications.load_failed": "Ezin izan dira argitalpenak kargatu.",
  "menu_publications.version_column": "Bertsioa",
  "menu_publications.time_column": "Argitalpena",
  "menu_publications.state_column": "Egoera",
  "menu_publications.actions": "Ekintzak",
  "menu_publications.version": "{number}. bertsioa",
  "menu_publications.state_queued": "Programatuta",
  "menu_publications.state_cancelled": "Bertan behera utzita",
  "menu_publications.state_activated": "Argitaratuta",
  "menu_publications.time": "{date}, {time}",
  "menu_publications.repeated_time": "{time} (UTC{offset})",
  "menu_publications.cancel": "Utzi bertsio hau bertan behera",
  "menu_publications.cancel_dialog": "Utzi bertsio hau bertan behera…",
  "menu_publications.cancel_heading": "Utzi programatutako bertsio bat bertan behera",
  "menu_publications.cancel_question":
    "Bertan behera utzi nahi duzu {number}. bertsioa? Argitaratzeko unea: {time}. Zenbakia ez da berriro erabiliko.",
  "menu_publications.keep": "Mantendu",
  "menu_publications.schedule_heading": "Programatu {menu}",
  "menu_publications.schedule_intro":
    "Aurrebistako karta zuk aukeratutako egunean eta orduan argitaratuko da, lokaleko erlojuaren arabera ({zone}).",
  "menu_publications.schedule_action": "Programatu",
  "menu_publications.late_refusal": "Ezin izan da programazioaren aurreko aldaketa bat berretsi.",
  "menu_publications.time_skipped": "{date}: lokaleko erlojuak {time} ordua saltatuko du.",
  "menu_publications.time_repeated":
    "{date}: erlojua atzeratzean, {time} ordua bi aldiz agertuko da.",
  "menu_publications.occurrence_label": "Bi orduetatik zein ({time})",
  "menu_publications.occurrence_choose": "Aukeratu ordu bat",
  "menu_publications.preview_unavailable":
    "Ezin izan da aurrebista irakurri. Ez da argitalpenik programatu.",
  "menu_publications.occurrence_earlier": "Lehen aldia: {time} (UTC{offset})",
  "menu_publications.occurrence_later": "Bigarren aldia: {time} (UTC{offset})",
  "menu_publications.in_the_way_item": "{number} ({time})",
  "menu_publications.in_the_way_earlier":
    "{number}. bertsioa lehenago argitaratu behar da (programatutako unea: {time}).",
  "menu_publications.in_the_way_earlier_many":
    "Bertsio hauek lehenago argitaratu behar dira: {list}.",
  "menu_publications.in_the_way_later":
    "{number}. bertsioa honen ondoren argitaratu behar da (programatutako unea: {time}).",
  "menu_publications.in_the_way_later_many":
    "Bertsio hauek honen ondoren argitaratu behar dira: {list}.",
  "menu_publications.in_the_way_now":
    "{number}. bertsioa lehenago argitaratu behar da (programatutako unea: {time}).",
  "menu_publications.in_the_way_now_many": "Bertsio hauek lehenago argitaratu behar dira: {list}.",
  "menu_publications.move": "Aldatu ordua",
  "menu_publications.move_dialog": "Aldatu ordua…",
  "menu_publications.move_heading": "Aldatu {number}. bertsioaren ordua",
  "menu_publications.move_intro":
    "{menu}: {number}. bertsioa zuk aukeratutako egunean eta orduan argitaratuko da, lokaleko erlojuaren arabera ({zone}).",
  "menu_publications.move_action": "Aldatu ordua",
  "menu_patch.heading": "{menu}: zuzendu {number}. bertsioa",
  "menu_patch.search_placeholder": "Bilatu platerak, gehigarriak eta atalak",
  "menu_patch.tree": "Argitaratutako kartako elementuak",
  "menu_patch.lists": "Gehigarriak eta aukerak",
  "menu_patch.no_matches": "Ez dago bilaketarekin bat datorren elementurik.",
  "menu_patch.item_unavailable": "Elementu hau jada ez dago argitaratutako kartan.",
  "menu_patch.pick": "Aukeratu zuzendu nahi duzun elementua.",
  "menu_patch.changed": "Aldatuta",
  "menu_patch.variants": "Aldaerak",
  "menu_patch.variants_note":
    "Aldaeraka saltzen da. Salmenta-puntuko terminalak aldaera bakoitzaren prezioa aplikatzen du.",
  "menu_patch.review_one": "Berrikusi aldaketa bat",
  "menu_patch.review_many": "Berrikusi {count} aldaketa",
  "menu_patch.review_heading": "Berrikusi aldaketak argitaratu aurretik",
  "menu_patch.change_line": "{item}: {field} {from} → {to}",
  "menu_patch.empty": "(hutsik)",
  "menu_patch.folder_fixed": "Txertatutako karpetak zehazten du izena.",
  "menu_patch.no_image": "irudirik gabe",
  "menu_patch.current_image": "oraingo irudia",
  "menu_patch.new_image": "irudi berria",
  "menu_patch.image_not_found": "Irudi hau jada ez dago liburutegian.",
  "menu_patch.open_orders_note": "Irekitako eskaeren lerroek aurreko prezioari eutsiko diote.",
  "menu_patch.declarations": "Erabili produktuaren oraingo alergenoak eta dietak",
  "menu_patch.declarations_variants":
    "Erabili produktuaren oraingo alergenoak eta dietak, aldaerenak barne",
  "menu_patch.declarations_by_dish": "Platerarekin batera zuzentzen da.",
  "menu_patch.declarations_label": "Alergenoak eta dietak",
  "menu_patch.declarations_same": "{item}: {field}: aldaketarik gabe",
  "menu_patch.variants_included": "{item}, aldaerak barne",
  "menu_patch.scheduled": "Zuzendu programatutako bertsio hauek ere",
  "menu_patch.corrected_note":
    "Egun honetan argitaratuko den bertsioak alergenoen eta dieten aldaketa hauek soilik jasoko ditu: {date}.",
  "menu_patch.corrected_note_many":
    "Egun hauetan argitaratuko diren bertsioek alergenoen eta dieten aldaketa hauek soilik jasoko dituzte: {dates}.",
  "menu_patch.queued_note":
    "Egun honetan argitaratuko den bertsioak ez ditu aldaketa hauek jasoko: {date}.",
  "menu_patch.queued_note_many":
    "Egun hauetan argitaratuko diren bertsioek ez dituzte aldaketa hauek jasoko: {dates}.",
  "menu_patch.needs_correcting": "Zuzentzeko",
  "menu_patch.fix_items": "Eremu baliogabeak elementu hauetan: {items}.",
  "menu_patch.no_longer_fits":
    "Aldaketetako bat jada ezin zaio aplikatu argitaratutako kartari. Ez da aldaketarik argitaratu.",
  "menu_patch.products_note":
    "Produktuak bere horretan utziz gero, hurrengo argitalpenak aurreko balioak berreskuratuko ditu.",
  "menu_patch.products_note_declared":
    "Produktuak bere horretan utziz gero, hurrengo argitalpenak aurreko balioak berreskuratuko ditu, alergenoak eta dietak izan ezik.",
  "menu_patch.keep_editing": "Jarraitu editatzen",
  "menu_patch.put_live": "Argitaratu orain",
  "menu_patch.reload": "Kargatu berriro",
  "menu_patch.base_changed_live":
    "Zuzenketa egiten ari zinela, {liveNumber}. bertsioa argitaratu da.",
  "menu_patch.dropped_one":
    "Aldaketa bat baztertu da, jada ezin zaiolako aplikatu argitaratutako bertsioari.",
  "menu_patch.dropped_many":
    "{count} aldaketa baztertu dira, jada ezin zaizkiolako aplikatu argitaratutako bertsioari.",
  "menu_patch.trimmed_one": "Aldaketa batek kendutako hizkuntza bateko testua galdu du.",
  "menu_patch.trimmed_many": "{count} aldaketak kendutako hizkuntza bateko testua galdu dute.",
  "menu_patch.refixed_one":
    "Aldaketa batek hizkuntza bateko izena galdu du, orain txertatutako karpetak zehazten duelako izena hizkuntza horretan.",
  "menu_patch.refixed_many":
    "{count} aldaketak hizkuntza bateko izena galdu dute, orain txertatutako karpetak zehazten duelako izena hizkuntza horretan.",
  "live_declarations.live_title": "Argitaratutako kartak orain eguneratu nahi dituzu?",
  "live_declarations.scheduled_title": "Programatutako kartak orain eguneratu nahi dituzu?",
  "live_declarations.old_one":
    "Argitaratutako {name} kartak aurreko alergenoak eta dietak erakusten ditu oraindik.",
  "live_declarations.old_two":
    "Argitaratutako {names} kartek aurreko alergenoak eta dietak erakusten dituzte oraindik.",
  "live_declarations.old_many":
    "Argitaratutako {count} kartak aurreko alergenoak eta dietak erakusten dituzte oraindik.",
  "live_declarations.only": "Ez da beste ezer aldatuko karta horietan.",
  "live_declarations.editor_refused": "Karta hauek ez dira eguneratu: {menus}.",
  "live_declarations.editor_unconfirmed":
    "Waitronek ezin izan du berretsi karta hauek eguneratu direnik: {menus}.",
  "live_declarations.live_menus":
    "Argitaratutako karta hauek aurreko alergenoak eta dietak erakusten dituzte oraindik: {menus}.",
  "live_declarations.also_scheduled": "Programatutako karta hauetan ere badaude aldeak:",
  "live_declarations.scheduled": "Aukeratu eguneratu nahi dituzun bertsio programatuak",
  "live_declarations.version": "{menu}, une honetatik aurrera: {time}",
  "live_declarations.update": "Eguneratu orain",
  "live_declarations.not_now": "Orain ez",
  "live_declarations.retry": "Saiatu berriro",
  "live_declarations.refused": "Produktua gorde da, baina karta hauek ez dira eguneratu: {menus}.",
  "live_declarations.unconfirmed":
    "Produktua gorde da. Waitronek ezin izan du berretsi karta hauek eguneratu direnik: {menus}.",
} satisfies Partial<Record<StringKey, string>>;
