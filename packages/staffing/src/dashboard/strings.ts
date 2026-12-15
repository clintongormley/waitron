import { makeT, registerCatalogue, registerCodeMessages } from "@waitron/dashboard-kit";
import type { RegionalStaffText } from "@waitron/shared";
import { galicianStaffing } from "./strings-gl.js";

// Registers its catalogue and code messages at load, so importing `t` is enough to resolve them.

const en = {
  "staffing.role.access_roles": "Access roles decide what people may do.",
  "staffing.rota.everyone": "Everyone",
  "staffing.rota.everyone_search": "Everyone",
  "staffing.shift.edit": "Edit shift",
  "staffing.shift.add": "Add shift",
  "staffing.shift.personId": "Person",
  "staffing.shift.area": "Area",
  "staffing.shift.staffRoleId": "Staff role",
  "staffing.shift.startsAt": "From",
  "staffing.shift.endsAt": "To",
  "staffing.shift.invalid_personId": "Choose a person",
  "staffing.shift.invalid_area": "Choose an active area",
  "staffing.shift.invalid_staffRoleId": "Choose a staff role",
  "staffing.shift.invalid_startsAt": "Choose a valid start time in 15-minute steps",
  "staffing.shift.invalid_endsAt":
    "Choose a later end time in this business day, in 15-minute steps",
  "staffing.shift.delete_question": "Delete this shift?",
  "staffing.shift.delete_irreversible": "This can't be undone.",
  "staffing.shift.swap_heading": "Open swap request",
  "staffing.shift.swap_changed": "Saving this change withdraws the open swap.",
  "staffing.shift.swap_delete": "Deleting this shift withdraws its open swaps.",

  "staffing.rota.change_week": "Change this week",
  "staffing.rota.change_error": "Could not change this week: {reason}",
  "staffing.rota.open_swap_one":
    "1 swap request is open for this week. Open swap requests pause while the rota is in draft.",
  "staffing.rota.open_swaps":
    "{count} swap requests are open for this week. Open swap requests pause while the rota is in draft.",

  "staffing.rota.labour_count": "{count} labour warnings",
  "staffing.rota.labour_one": "1 labour warning",
  "staffing.rota.no_rules": "No labour rules to check against",
  "staffing.rota.warnings_error": "Could not load labour warnings: {reason}",
  "staffing.rota.publish": "Publish week",
  "staffing.rota.publish_anyway": "Publish anyway",
  "staffing.rota.back": "Back to the rota",
  "staffing.rota.no_warnings": "No labour warnings.",
  "staffing.rota.publish_error": "Could not publish the week: {reason}",
  "staffing.breach.rest_too_short": "{restMinutes} h rest; minimum {requiredMinutes} h",
  "staffing.breach.exceeds_daily_max":
    "{workDate}: {plannedMinutes} h planned; daily maximum {maxMinutes} h",
  "staffing.breach.exceeds_weekly_max": "{plannedMinutes} h planned; weekly maximum {maxMinutes} h",
  "staffing.breach.weekly_rest_insufficient":
    "{longestRestMinutes} h weekly rest; minimum {requiredMinutes} h",
  "staffing.breach.break_owed": "{minBreakMinutes} min break owed after {thresholdMinutes} h",
  "staffing.breach.night_work": "{nightMinutes} h night work",
  "staffing.breach.split_segment_too_short":
    "Split stretch {plannedMinutes} min; minimum {limitMinutes} min",
  "staffing.breach.split_segment_too_long":
    "Split stretch {plannedMinutes} min; maximum {limitMinutes} min",
  "staffing.breach.split_gap_too_short":
    "Split gap {gapMinutes} min; minimum {requiredMinutes} min",
  "staffing.breach.split_gap_overlap":
    "Shifts overlap by {overlapMinutes} min; minimum gap {requiredMinutes} min",
  "staffing.breach.overtime_cap_exceeded": "{overtimeMinutes} h overtime; cap {capMinutes} h",

  "staffing.rota.unfilled_count": "{count} unfilled",
  "staffing.rota.tab": "Rota",
  "staffing.rota.week_view": "Week",
  "staffing.rota.month_view": "Month",
  "staffing.rota.needs": "Staffing needs",
  "staffing.rota.today": "Today",
  "staffing.rota.week_published": "This week’s rota: published",
  "staffing.rota.week_unpublished": "This week’s rota: not published yet",
  "staffing.setup.title": "Before you can fill a rota",
  "staffing.setup.intro":
    "A rota fills the staffing each area needs with people who hold the right staff role.",
  "staffing.setup.roles": "Staff roles",
  "staffing.setup.none": "None yet",
  "staffing.setup.done": "Done",
  "staffing.setup.add_roles": "Add staff roles",
  "staffing.setup.edit": "Edit",
  "staffing.setup.holders": "Give people their staff roles",
  "staffing.setup.holders_done": "People hold staff roles.",
  "staffing.setup.holders_needed":
    "Nobody holds a staff role yet. Open a person in Users and choose their staff roles.",
  "staffing.setup.users": "Open Users",
  "staffing.setup.paint": "Staffing needs for each season",
  "staffing.setup.paint_detail":
    "How many of each role each area needs, and when. Paint each season’s week once.",
  "staffing.setup.set_needs": "Set {name}’s needs",
  "staffing.setup.fill": "Fill this week",
  "staffing.setup.fill_detail": "Then put people into the slots and publish the week.",
  "staffing.rota.previous": "Previous week",
  "staffing.rota.next": "Next week",
  "staffing.rota.load_error": "Could not load the rota: {reason}",
  "staffing.rota.save_error": "Could not fill the slot: {reason}",
  "staffing.rota.staff_role": "Staff role",
  "staffing.rota.picker_sub": "{area} · holders of the staff role first",
  "staffing.rota.would_go_over": "would go over {contract} h contract",
  "staffing.rota.hours": "{planned} / {contract} h",
  "staffing.rota.hours_no_contract": "{planned} h",
  "staffing.rota.draft": "Draft",
  "staffing.rota.published": "Published",
  "staffing.rota.still_published": "Staff still see the published week",
  "staffing.rota.publish_changes": "Publish changes",
  "staffing.rota.partly_count": "{count} partly uncovered",
  "staffing.rota.partly_one": "1 partly uncovered",
  "staffing.rota.over_count": "{count} over",
  "staffing.rota.over_one": "1 over",
  "staffing.rota.all_filled": "All slots filled",
  "staffing.rota.nothing_to_fill": "Nothing to fill",
  "staffing.rota.no_shifts": "No shifts yet",
  "staffing.rota.not_in_slot": "Not in a slot",
  "staffing.rota.previous_week": "belongs to the previous week",
  "staffing.rota.next_week": "belongs to the next week",
  "staffing.rota.closed": "Closed",
  "staffing.rota.outside_role": "outside staff role",
  "staffing.rota.uncovered": "uncovered {times}",
  "staffing.rota.fill": "Fill",
  "staffing.rota.add_here": "+ Add shift",
  "staffing.rota.add_label_area": "Add shift: {role}, {day}",
  "staffing.rota.add_label_person": "Add shift: {name}, {day}",
  "staffing.rota.open_heading": "{day} · {name}",
  "staffing.rota.open_in_roles": "Open slots in {name}'s staff roles",
  "staffing.rota.open_other": "Other open slots this day",
  "staffing.rota.no_open": "No open slots this day",
  "staffing.rota.another_shift": "Another shift…",
  "staffing.rota.would_make": "would make {planned} / {contract} h",
  "staffing.rota.over": "not needed",
  "staffing.rota.free": "free",
  "staffing.rota.leave": "on leave",
  "staffing.rota.working": "working {times}",
  "staffing.rota.show_everyone": "Everyone",
  "staffing.rota.week_link": "Rota for this week",
  "staffing.rota.empty": "No active areas.",
  "staffing.rota.unpainted_title": "No staffing is painted for {area} this week",
  "staffing.rota.unpainted_season":
    "Slots come from the staffing you paint: who {area} needs, and when. Paint {season}'s standard week once and every week of the season gets its slots. You can still add shifts in Everyone.",
  "staffing.rota.unpainted_plain":
    "Slots come from the staffing you paint: who {area} needs, and when. You can still add shifts in Everyone.",
  "staffing.rota.paint_week": "Paint {season}'s standard week",
  "staffing.rota.no_shifts_hint":
    "No shifts this week yet. Click a day in someone's row to fill a slot or add a shift.",
  "staffing.rota.no_shifts_hint_phone":
    "No shifts this week yet. Tap a person to fill a slot or add a shift.",
  "staffing.rota.days": "Days",
  "staffing.rota.needs_attention": "needs attention",
  "staffing.rota.choose": "Choose a person",
  "staffing.rota.no_holders": "Nobody holds this staff role. Choose Everyone to find someone else.",

  "nav.staff_roles": "Staff roles",
  "staffing.role.title": "Staff roles",
  "staffing.role.link_unavailable": "This staff role is no longer available.",
  "staffing.role.close_notice": "Close",
  "staffing.role.intro": "The jobs your staff do, who can do each, and where.",
  "staffing.role.new": "Add staff role",
  "staffing.role.empty": "No staff roles yet.",
  "staffing.role.loading": "Loading staff roles…",
  "staffing.role.load_error": "Could not load the staff roles: {reason}",
  "staffing.role.column.name": "Name",
  "staffing.role.column.people": "People",
  "staffing.role.column.actions": "Actions",
  "staffing.role.actions": "Actions for {name}",
  "staffing.role.edit": "Edit",
  "staffing.role.edit_dialog": "Edit…",
  "staffing.role.edit_named": "Edit {name}",
  "staffing.role.edit_forbidden": "Your access does not allow you to edit that staff role.",
  "staffing.role.edit_forbidden_named": "Your access does not allow you to edit {name}.",
  "staffing.role.works_in": "Works in",
  "staffing.role.everywhere": "Everywhere",
  "staffing.role.no_places": "No places",
  "staffing.role.any_place": "Any place",
  "staffing.role.restricted": "Only in these places",
  "staffing.role.places": "Places",
  "staffing.role.places_placeholder": "Choose places",
  "staffing.role.places_selected": "{count} selected",
  "staffing.role.no_longer_available": "No longer available",
  "staffing.role.unavailable_department": "Unavailable department",
  "staffing.role.unavailable_station": "Unavailable prep station",
  "staffing.role.unavailable_place_reference": "“{name}”",
  "staffing.role.places_unavailable_one": "{places} is no longer available.",
  "staffing.role.places_unavailable_other": "{places} are no longer available.",
  "staffing.role.place_department": "{name} (department)",
  "staffing.role.place_station": "{name} (prep station)",
  "staffing.role.areas_in_use":
    "{role} still has staffing painted in {places}. Remove it there first, then take those places off.",
  "staffing.role.areas_invalid": "Choose departments or prep stations that are still available.",
  "staffing.role.areas_error": "Could not load places: {reason}",
  "staffing.role.delete": "Delete",
  "staffing.role.delete_dialog": "Delete…",
  "staffing.role.delete_question_one":
    "1 person holds this role. Deleting it removes it from them, from every device and from the staffing plan. Shifts that used it keep its name.",
  "staffing.role.delete_question":
    "{count} people hold this role. Deleting it removes it from them, from every device and from the staffing plan. Shifts that used it keep its name.",
  "staffing.role.delete_heading": "Delete {name}?",
  "staffing.role.delete_irreversible": "This can't be undone.",
  "staffing.role.empty_devices": "Deleting it leaves nobody able to sign in on: {profiles}.",
  "staffing.role.retry": "Try again",
  "staffing.role.delete_error": "Could not delete the staff role: {reason}",
  "staffing.role.holders_none": "No people",
  "staffing.role.holders_more": "{names} plus {count} more",
  "staffing.role.heading_new": "Add staff role",
  "staffing.role.heading_edit": "Edit staff role",
  "staffing.role.name": "Name",
  "staffing.role.name_required": "Enter a name",
  "staffing.role.colour": "Colour",
  "staffing.role.colour_invalid": "Choose one of the colours",
  "staffing.role.colour_used_by": "{colour}, used by {names}",
  "staffing.role.people": "People",
  "staffing.role.people_placeholder": "Choose people",
  "staffing.role.people_invalid": "Some of these people no longer exist",
  "staffing.role.people_error": "Could not load the venue's people: {reason}",
  "staffing.role.people_not_saved":
    "The staff role is saved, but not its people. Save again to retry: {reason}",
  "staffing.role.search": "Search",
  "staffing.role.no_results": "No results",
  "staffing.role.cancel": "Cancel",
  "staffing.role.save": "Save",
  "staffing.view.tab": "Staffing",
  "staffing.month.previous": "Previous month",
  "staffing.month.next": "Next month",
  "staffing.month.season": "{name} · {from} – {to}",
  "staffing.month.area": "Show",
  "staffing.month.all_areas": "All areas",
  "staffing.month.load_error": "Could not load the staffing: {reason}",
  "staffing.month.today": "Today",
  "staffing.month.closed": "Closed",
  "staffing.day.standard": "{season} standard staffing",
  "staffing.day.replaces": "Special day — replaces {season}'s standard staffing",
  "staffing.day.special": "Special day",
  "staffing.day.edit_special": "Edit {name} staffing",
  "staffing.day.show_special": "Show {name} staffing",
  "staffing.day.edit_week": "Edit {season}'s standard week",
  "staffing.day.show_week": "Show {season}'s standard week",
  "staffing.grid.label": "Staffing by day",
  "staffing.grid.follows_season": "Follows the season",
  "staffing.grid.follow_season": "Follow the season",
  "staffing.grid.staff_role": "Staff role",
  "staffing.grid.how_many": "How many",
  "staffing.grid.delete": "Delete",
  "staffing.grid.people_one": "1 person",
  "staffing.grid.people_other": "{count} people",
  "staffing.painter.crosses_start":
    "Change this block so it does not cross the {time} business-day start.",
  "staffing.painter.fix_blocks": "Staffing blocks cross the start of the working day in {areas}.",
  "staffing.painter.start_changes": "The business day starts at {time} from {date}.",
  "staffing.painter.heading": "Staffing",
  "staffing.painter.week": "{season}: standard week",
  "staffing.painter.special_day": "{name}: special day, {dates}",
  "staffing.painter.special_day_undated": "{name}: special day",
  "staffing.painter.week_covers":
    "Every week from {from} to {to} needs this staffing, except on special days.",
  "staffing.painter.guide_department": "Shaded: {department}'s opening hours, by period",
  "staffing.painter.guide_station":
    "Shaded: when {station} gets orders, one lane per department that sends it dishes",
  "staffing.grid.closed": "Closed",
  "staffing.grid.copy_crosses_start":
    "The copied blocks do not fit the business-day start on {date}. Paint that date separately.",
  "staffing.grid.no_orders": "Closed",
  "staffing.painter.previous_season": "Previous season",
  "staffing.painter.next_season": "Next season",
  "staffing.painter.area": "Department or prep station",
  "staffing.painter.no_eligible_roles": "No staff roles work here.",
  "staffing.painter.departments": "Departments",
  "staffing.painter.stations": "Prep stations",
  "staffing.painter.new_staff_role": "Add staff role",
  "staffing.painter.load_error": "Could not load the staffing: {reason}",
  "staffing.painter.refused_on": "{area}, {day}: {message}",
  "staffing.painter.refresh_error": "Saved; could not refresh: {reason}",
  "staffing.painter.removed_one": "{names} was removed; its changes were dropped.",
  "staffing.painter.removed_other": "{names} were removed; their changes were dropped.",
  "staffing.painter.no_areas": "This venue has no departments or prep stations yet.",
  "staffing.painter.dates_removed_one":
    "{dates} was removed from this special day; its changes were dropped.",
  "staffing.painter.dates_removed_other":
    "{dates} were removed from this special day; their changes were dropped.",
  "staffing.painter.no_dates": "This special day has no dates yet.",
};

const es: Record<keyof typeof en, string> = {
  "staffing.role.access_roles": "Los roles de acceso deciden lo que puede hacer cada persona.",
  "staffing.rota.everyone": "Todo el equipo",
  "staffing.rota.everyone_search": "Turnos de todo el equipo",
  "staffing.shift.edit": "Editar turno",
  "staffing.shift.add": "Añadir turno",
  "staffing.shift.personId": "Persona",
  "staffing.shift.area": "Área",
  "staffing.shift.staffRoleId": "Rol de personal",
  "staffing.shift.startsAt": "Desde",
  "staffing.shift.endsAt": "Hasta",
  "staffing.shift.invalid_personId": "Elige una persona",
  "staffing.shift.invalid_area": "Elige un área activa",
  "staffing.shift.invalid_staffRoleId": "Elige un rol de personal",
  "staffing.shift.invalid_startsAt": "Elige una hora de inicio válida en pasos de 15 minutos",
  "staffing.shift.invalid_endsAt":
    "Elige una hora de fin posterior en este día operativo, en pasos de 15 minutos",
  "staffing.shift.delete_question": "¿Eliminar este turno?",
  "staffing.shift.delete_irreversible": "Esta acción no se puede deshacer.",
  "staffing.shift.swap_heading": "Solicitud de cambio abierta",
  "staffing.shift.swap_changed": "Guardar este cambio retira el cambio de turno pendiente.",
  "staffing.shift.swap_delete": "Eliminar este turno retira sus cambios de turno pendientes.",

  "staffing.rota.change_week": "Cambiar esta semana",
  "staffing.rota.change_error": "No se pudo cambiar esta semana: {reason}",
  "staffing.rota.open_swap_one":
    "Hay 1 solicitud de cambio abierta para esta semana. Las solicitudes de cambio abiertas se pausan mientras el cuadrante está en borrador.",
  "staffing.rota.open_swaps":
    "Hay {count} solicitudes de cambio abiertas para esta semana. Las solicitudes de cambio abiertas se pausan mientras el cuadrante está en borrador.",

  "staffing.rota.labour_count": "{count} avisos laborales",
  "staffing.rota.labour_one": "1 aviso laboral",
  "staffing.rota.no_rules": "No hay reglas laborales con las que comprobar",
  "staffing.rota.warnings_error": "No se pudieron cargar los avisos laborales: {reason}",
  "staffing.rota.publish": "Publicar semana",
  "staffing.rota.publish_anyway": "Publicar de todos modos",
  "staffing.rota.back": "Volver al cuadrante",
  "staffing.rota.no_warnings": "Sin avisos laborales.",
  "staffing.rota.publish_error": "No se pudo publicar la semana: {reason}",
  "staffing.breach.rest_too_short": "{restMinutes} h de descanso; mínimo {requiredMinutes} h",
  "staffing.breach.exceeds_daily_max":
    "{workDate}: {plannedMinutes} h previstas; máximo diario {maxMinutes} h",
  "staffing.breach.exceeds_weekly_max":
    "{plannedMinutes} h previstas; máximo semanal {maxMinutes} h",
  "staffing.breach.weekly_rest_insufficient":
    "{longestRestMinutes} h de descanso semanal; mínimo {requiredMinutes} h",
  "staffing.breach.break_owed": "{minBreakMinutes} min de pausa tras {thresholdMinutes} h",
  "staffing.breach.night_work": "{nightMinutes} h de trabajo nocturno",
  "staffing.breach.split_segment_too_short":
    "Turno partido de {plannedMinutes} min; mínimo {limitMinutes} min",
  "staffing.breach.split_segment_too_long":
    "Turno partido de {plannedMinutes} min; máximo {limitMinutes} min",
  "staffing.breach.split_gap_too_short":
    "Pausa entre turnos de {gapMinutes} min; mínimo {requiredMinutes} min",
  "staffing.breach.split_gap_overlap":
    "Los turnos se solapan {overlapMinutes} min; pausa mínima de {requiredMinutes} min",
  "staffing.breach.overtime_cap_exceeded": "{overtimeMinutes} h extra; límite {capMinutes} h",

  "staffing.rota.unfilled_count": "{count} sin cubrir",
  "staffing.rota.tab": "Turnos",
  "staffing.rota.week_view": "Semana",
  "staffing.rota.month_view": "Mes",
  "staffing.rota.needs": "Personal necesario",
  "staffing.rota.today": "Hoy",
  "staffing.rota.week_published": "Turnos de esta semana: publicados",
  "staffing.rota.week_unpublished": "Turnos de esta semana: sin publicar",
  "staffing.setup.title": "Antes de poder hacer los turnos",
  "staffing.setup.intro":
    "Los turnos cubren las necesidades de cada área con personas que tienen el rol adecuado.",
  "staffing.setup.roles": "Roles de personal",
  "staffing.setup.none": "Todavía no hay roles",
  "staffing.setup.done": "Hecho",
  "staffing.setup.add_roles": "Añadir roles de personal",
  "staffing.setup.edit": "Editar",
  "staffing.setup.holders": "Asigna los roles de personal",
  "staffing.setup.holders_done": "Ya hay personas con roles de personal.",
  "staffing.setup.holders_needed":
    "Nadie tiene un rol de personal todavía. Abre una persona en Usuarios y elige sus roles de personal.",
  "staffing.setup.users": "Abrir Usuarios",
  "staffing.setup.paint": "Personal necesario en cada temporada",
  "staffing.setup.paint_detail":
    "Cuántas personas de cada rol necesita cada área y cuándo. Pinta una vez la semana de cada temporada.",
  "staffing.setup.set_needs": "Configurar el personal de {name}",
  "staffing.setup.fill": "Cubre los turnos de esta semana",
  "staffing.setup.fill_detail": "Asigna a las personas sus turnos y publica la semana.",
  "staffing.rota.previous": "Semana anterior",
  "staffing.rota.next": "Semana siguiente",
  "staffing.rota.load_error": "No se han podido cargar los turnos: {reason}",
  "staffing.rota.save_error": "No se ha podido cubrir el puesto: {reason}",
  "staffing.rota.staff_role": "Rol de personal",
  "staffing.rota.picker_sub": "{area} · primero quienes tienen el rol",
  "staffing.rota.would_go_over": "superaría su contrato de {contract} h",
  "staffing.rota.hours": "{planned} / {contract} h",
  "staffing.rota.hours_no_contract": "{planned} h",
  "staffing.rota.draft": "Borrador",
  "staffing.rota.published": "Publicado",
  "staffing.rota.still_published": "El equipo sigue viendo la semana publicada",
  "staffing.rota.publish_changes": "Publicar cambios",
  "staffing.rota.partly_count": "{count} parcialmente cubiertos",
  "staffing.rota.partly_one": "1 parcialmente cubierto",
  "staffing.rota.over_count": "{count} sobrantes",
  "staffing.rota.over_one": "1 sobrante",
  "staffing.rota.all_filled": "Todos los puestos cubiertos",
  "staffing.rota.nothing_to_fill": "Nada que cubrir",
  "staffing.rota.no_shifts": "Todavía no hay turnos",
  "staffing.rota.not_in_slot": "Sin puesto",
  "staffing.rota.previous_week": "pertenece a la semana anterior",
  "staffing.rota.next_week": "pertenece a la semana siguiente",
  "staffing.rota.closed": "Cerrado",
  "staffing.rota.outside_role": "fuera del rol de personal",
  "staffing.rota.uncovered": "sin cubrir {times}",
  "staffing.rota.fill": "Cubrir",
  "staffing.rota.add_here": "+ Añadir turno",
  "staffing.rota.add_label_area": "Añadir turno: {role}, {day}",
  "staffing.rota.add_label_person": "Añadir turno: {name}, {day}",
  "staffing.rota.open_heading": "{day} · {name}",
  "staffing.rota.open_in_roles": "Puestos libres en los roles de {name}",
  "staffing.rota.open_other": "Otros puestos libres este día",
  "staffing.rota.no_open": "No hay puestos libres este día",
  "staffing.rota.another_shift": "Otro turno…",
  "staffing.rota.would_make": "pasaría a {planned} / {contract} h",
  "staffing.rota.over": "no necesario",
  "staffing.rota.free": "libre",
  "staffing.rota.leave": "de permiso",
  "staffing.rota.working": "trabajando {times}",
  "staffing.rota.show_everyone": "Mostrar a todo el equipo",
  "staffing.rota.week_link": "Turnos de esta semana",
  "staffing.rota.empty": "No hay áreas activas.",
  "staffing.rota.unpainted_title": "No hay personal pintado para {area} esta semana",
  "staffing.rota.unpainted_season":
    "Los puestos salen del personal que pintas: a quién necesita {area} y cuándo. Pinta una vez la semana estándar de {season} y cada semana de la temporada tendrá sus puestos. Puedes seguir añadiendo turnos en Todo el equipo.",
  "staffing.rota.unpainted_plain":
    "Los puestos salen del personal que pintas: a quién necesita {area} y cuándo. Puedes seguir añadiendo turnos en Todo el equipo.",
  "staffing.rota.paint_week": "Pintar la semana estándar de {season}",
  "staffing.rota.no_shifts_hint":
    "Todavía no hay turnos esta semana. Haz clic en un día de la fila de alguien para cubrir un puesto o añadir un turno.",
  "staffing.rota.no_shifts_hint_phone":
    "Todavía no hay turnos esta semana. Toca a una persona para cubrir un puesto o añadir un turno.",
  "staffing.rota.days": "Días",
  "staffing.rota.needs_attention": "requiere atención",
  "staffing.rota.choose": "Elige una persona",
  "staffing.rota.no_holders":
    "Nadie tiene este rol de personal. Muestra a todo el equipo para elegir a otra persona.",

  "nav.staff_roles": "Roles de personal",
  "staffing.role.title": "Roles de personal",
  "staffing.role.link_unavailable": "Este rol de personal ya no está disponible.",
  "staffing.role.close_notice": "Cerrar",
  "staffing.role.intro": "Los roles de tu personal, quién puede cubrir cada uno y dónde.",
  "staffing.role.new": "Añadir rol de personal",
  "staffing.role.empty": "Todavía no hay roles de personal.",
  "staffing.role.loading": "Cargando roles de personal…",
  "staffing.role.load_error": "No se pudieron cargar los roles de personal: {reason}",
  "staffing.role.column.name": "Nombre",
  "staffing.role.column.people": "Personas",
  "staffing.role.column.actions": "Acciones",
  "staffing.role.actions": "Acciones de {name}",
  "staffing.role.edit": "Editar",
  "staffing.role.edit_dialog": "Editar…",
  "staffing.role.edit_named": "Editar {name}",
  "staffing.role.edit_forbidden": "Tus permisos no te permiten editar ese rol de personal.",
  "staffing.role.edit_forbidden_named": "Tus permisos no te permiten editar {name}.",
  "staffing.role.works_in": "Trabaja en",
  "staffing.role.everywhere": "En todas partes",
  "staffing.role.no_places": "Sin sitios",
  "staffing.role.any_place": "Cualquier sitio",
  "staffing.role.restricted": "Solo en estos sitios",
  "staffing.role.places": "Sitios",
  "staffing.role.places_placeholder": "Elige sitios",
  "staffing.role.places_selected": "{count} seleccionados",
  "staffing.role.no_longer_available": "Ya no disponible",
  "staffing.role.unavailable_department": "Departamento no disponible",
  "staffing.role.unavailable_station": "Puesto de preparación no disponible",
  "staffing.role.unavailable_place_reference": "«{name}»",
  "staffing.role.places_unavailable_one": "{places} ya no está disponible.",
  "staffing.role.places_unavailable_other": "{places} ya no están disponibles.",
  "staffing.role.place_department": "{name} (departamento)",
  "staffing.role.place_station": "{name} (estación de preparación)",
  "staffing.role.areas_in_use":
    "{role} todavía tiene personal pintado en {places}. Quítalo allí primero y luego quita esos sitios.",
  "staffing.role.areas_invalid":
    "Elige departamentos o puestos de preparación que sigan disponibles.",
  "staffing.role.areas_error": "No se pudieron cargar los sitios: {reason}",
  "staffing.role.delete": "Eliminar",
  "staffing.role.delete_dialog": "Eliminar…",
  "staffing.role.delete_question_one":
    "1 persona tiene este rol de personal. Al eliminarlo se quita de ella, de todos los dispositivos y del plan de personal. Los turnos que lo usaron conservan su nombre.",
  "staffing.role.delete_question":
    "{count} personas tienen este rol de personal. Al eliminarlo se quita de ellas, de todos los dispositivos y del plan de personal. Los turnos que lo usaron conservan su nombre.",
  "staffing.role.delete_heading": "¿Eliminar {name}?",
  "staffing.role.delete_irreversible": "Esta acción no se puede deshacer.",
  "staffing.role.empty_devices": "Al eliminarlo nadie podrá iniciar sesión en: {profiles}.",
  "staffing.role.retry": "Intentar de nuevo",
  "staffing.role.delete_error": "No se pudo eliminar el rol de personal: {reason}",
  "staffing.role.holders_none": "Sin personas",
  "staffing.role.holders_more": "{names} y {count} más",
  "staffing.role.heading_new": "Añadir rol de personal",
  "staffing.role.heading_edit": "Editar rol de personal",
  "staffing.role.name": "Nombre",
  "staffing.role.name_required": "Escribe un nombre",
  "staffing.role.colour": "Color",
  "staffing.role.colour_invalid": "Elige uno de los colores",
  "staffing.role.colour_used_by": "{colour}, en uso por {names}",
  "staffing.role.people": "Personas",
  "staffing.role.people_placeholder": "Elige personas",
  "staffing.role.people_invalid": "Algunas de estas personas ya no existen",
  "staffing.role.people_error": "No se pudieron cargar las personas del local: {reason}",
  "staffing.role.people_not_saved":
    "El rol de personal está guardado, pero no sus personas. Guarda de nuevo para reintentarlo: {reason}",
  "staffing.role.search": "Buscar",
  "staffing.role.no_results": "Sin resultados",
  "staffing.role.cancel": "Cancelar",
  "staffing.role.save": "Guardar",
  "staffing.view.tab": "Personal",
  "staffing.month.previous": "Mes anterior",
  "staffing.month.next": "Mes siguiente",
  "staffing.month.season": "{name} · {from} – {to}",
  "staffing.month.area": "Mostrar",
  "staffing.month.all_areas": "Todas las áreas",
  "staffing.month.load_error": "No se pudo cargar el personal: {reason}",
  "staffing.month.today": "Hoy",
  "staffing.month.closed": "Cerrado",
  "staffing.day.standard": "Personal habitual de {season}",
  "staffing.day.replaces": "Día especial: sustituye el personal habitual de {season}",
  "staffing.day.special": "Día especial",
  "staffing.day.edit_special": "Editar el personal de {name}",
  "staffing.day.show_special": "Ver el personal de {name}",
  "staffing.day.edit_week": "Editar la semana estándar de {season}",
  "staffing.day.show_week": "Ver la semana estándar de {season}",
  "staffing.grid.label": "Personal por día",
  "staffing.grid.follows_season": "Sigue la temporada",
  "staffing.grid.follow_season": "Seguir la temporada",
  "staffing.grid.staff_role": "Rol de personal",
  "staffing.grid.how_many": "Cuántas personas",
  "staffing.grid.delete": "Eliminar",
  "staffing.grid.people_one": "1 persona",
  "staffing.grid.people_other": "{count} personas",
  "staffing.painter.crosses_start":
    "Cambia este bloque para que no cruce el inicio del día de trabajo a las {time}.",
  "staffing.painter.fix_blocks":
    "Hay bloques de personal que cruzan el inicio del día de trabajo en {areas}.",
  "staffing.painter.start_changes": "El día de trabajo empieza a las {time} desde el {date}.",
  "staffing.painter.heading": "Personal",
  "staffing.painter.week": "{season}: semana estándar",
  "staffing.painter.special_day": "{name}: día especial, {dates}",
  "staffing.painter.special_day_undated": "{name}: día especial",
  "staffing.painter.week_covers":
    "Cada semana del {from} al {to} necesita este personal, salvo los días especiales.",
  "staffing.painter.guide_department":
    "Sombreado: horario de apertura de {department}, por periodo",
  "staffing.painter.guide_station":
    "Sombreado: cuándo recibe pedidos {station}, un carril por cada departamento que le envía platos",
  "staffing.grid.closed": "Cerrado",
  "staffing.grid.copy_crosses_start":
    "Los bloques que quieres copiar no encajan con el inicio de la jornada del {date}. Pinta ese día por separado.",
  "staffing.grid.no_orders": "Cerrada",
  "staffing.painter.previous_season": "Temporada anterior",
  "staffing.painter.next_season": "Temporada siguiente",
  "staffing.painter.area": "Departamento o estación de preparación",
  "staffing.painter.no_eligible_roles": "Ningún rol de personal trabaja aquí.",
  "staffing.painter.departments": "Departamentos",
  "staffing.painter.stations": "Estaciones de preparación",
  "staffing.painter.new_staff_role": "Añadir rol de personal",
  "staffing.painter.load_error": "No se pudo cargar el personal: {reason}",
  "staffing.painter.refused_on": "{area}, {day}: {message}",
  "staffing.painter.refresh_error": "Guardado; no se pudo actualizar: {reason}",
  "staffing.painter.removed_one": "{names} se eliminó; sus cambios se descartaron.",
  "staffing.painter.removed_other": "{names} se eliminaron; sus cambios se descartaron.",
  "staffing.painter.no_areas":
    "Este local aún no tiene departamentos ni estaciones de preparación.",
  "staffing.painter.dates_removed_one":
    "{dates} se quitó de este día especial; sus cambios se descartaron.",
  "staffing.painter.dates_removed_other":
    "{dates} se quitaron de este día especial; sus cambios se descartaron.",
  "staffing.painter.no_dates": "Este día especial aún no tiene fechas.",
};

const gl: Record<keyof typeof en, string> = galicianStaffing;
export const STAFFING_STRINGS = { en, es, "gl-ES": gl };

/** Only the codes the staff roles page can meet; the rest are the app's. */
export const STAFFING_CODE_MESSAGES: Record<
  string,
  { en: string; es: string } & RegionalStaffText
> = {
  "staff_role.places_required": {
    en: "Choose at least one place",
    es: "Elige al menos un sitio",
    "gl-ES": "Escolle polo menos un lugar",
  },
  "staff_role.name_taken": {
    en: "Another staff role has this name",
    es: "Ya hay otro rol de personal con este nombre",
    "gl-ES": "Xa hai outro rol do persoal con este nome.",
  },
  "staff_role.not_found": {
    en: "That staff role could not be found. It may have been deleted",
    es: "No se ha encontrado ese rol de personal. Puede que se haya eliminado",
    "gl-ES": "Non se atopou ese rol do persoal.",
  },
  "staffing.invalid": {
    en: "Some of the details are not valid",
    es: "Algunos de los datos no son válidos",
    "gl-ES": "Algúns datos non son válidos.",
  },
};

registerCatalogue(STAFFING_STRINGS);
registerCodeMessages(STAFFING_CODE_MESSAGES);

export type StringKey = keyof typeof en;
export const t = makeT<StringKey>();

/** `t` with each `{name}` in the text replaced by its value. */
export function tf(key: StringKey, values: Record<string, string>, locale?: string): string {
  return t(key, locale).replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/** "No people"; the names; or the first `shown` names "plus N more". */
export function holderNames(names: readonly string[], shown: number, locale?: string): string {
  if (names.length === 0) return t("staffing.role.holders_none", locale);
  const listed = names.slice(0, shown).join(", ");
  if (names.length <= shown) return listed;
  return tf(
    "staffing.role.holders_more",
    { names: listed, count: String(names.length - shown) },
    locale,
  );
}

/** How many people a staffing block needs, in words. */
export function peopleNeeded(count: number, locale?: string): string {
  if (count === 1) return t("staffing.grid.people_one", locale);
  return tf("staffing.grid.people_other", { count: String(count) }, locale);
}

/** A rota count in words: "1 over", "3 partly uncovered". */
export function countWords(
  kind: "unfilled" | "partly" | "over",
  count: number,
  locale?: string,
): string {
  if (kind !== "unfilled" && count === 1) return t(`staffing.rota.${kind}_one`, locale);
  return tf(`staffing.rota.${kind}_count`, { count: String(count) }, locale);
}

export { calendarColourName as colourName } from "@waitron/dashboard-kit";
